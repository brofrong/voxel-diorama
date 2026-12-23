import { mulberry32 } from '../atmosphere/random.ts';
import type { EmitterSpec, Material, Vec3 } from '../types.ts';
import { CHUNK } from '../voxel/constants.ts';
import type { VoxelWorld } from '../voxel/world.ts';

/** Из чего состоит звук диорамы. Собирается из мира — автору ничего описывать не нужно. */
export interface SoundSources {
	/** Центры чанков с водой. */
	water: Vec3[];
	/** Костры и очаги. */
	fire: Vec3[];
	rain: boolean;
	/** Доля «живой» зелени: птицы и сверчки поют только там, где есть лес или трава. */
	nature: number;
}

export function findSounds(
	world: VoxelWorld,
	materials: readonly Material[],
	emitters: readonly EmitterSpec[],
	foliage: (m: Material) => number,
): SoundSources {
	const isWater = materials.map((m) => m.kind === 'water');
	const green = materials.map((m) => foliage(m) > 0.5);
	const water: Vec3[] = [];
	let greens = 0;
	for (const { coord, data } of world.chunks.values()) {
		let n = 0;
		for (let i = 0; i < data.length; i++) {
			const v = data[i];
			if (v === 0) continue;
			if (isWater[v - 1]) n++;
			else if (green[v - 1]) greens++;
		}
		if (n > 40)
			water.push([(coord[0] + 0.5) * CHUNK, (coord[1] + 0.5) * CHUNK, (coord[2] + 0.5) * CHUNK]);
	}
	return {
		water,
		fire: emitters.filter((e) => e.id.startsWith('fire#')).map((e) => e.origin),
		rain: emitters.some((e) => e.id.startsWith('rain#')),
		nature: Math.min(1, greens / Math.max(1, world.size[0] * world.size[2] * 0.15)),
	};
}

export interface Listener {
	position: Vec3;
	/** Размер диорамы — от него зависит, что считать «близко». */
	span: number;
	night: number;
	winter: number;
}

export interface SoundLevels {
	wind: number;
	water: number;
	fire: number;
	rain: number;
	birds: number;
	crickets: number;
}

const nearest = (points: readonly Vec3[], p: Vec3): number =>
	points.reduce((d, q) => Math.min(d, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])), Infinity);

/** Громкости слоёв (0..1) для слушателя. Чистая функция — вся «режиссура» звука здесь. */
export function soundLevels(s: SoundSources, l: Listener): SoundLevels {
	const near = (points: readonly Vec3[], reach: number): number =>
		points.length === 0 ? 0 : 1 / (1 + (nearest(points, l.position) / reach) ** 2);
	const height = Math.min(1, Math.max(0, l.position[1] / l.span));
	return {
		wind: 0.12 + 0.3 * height + 0.15 * l.winter,
		water: 0.5 * near(s.water, l.span * 0.35) * (1 - 0.9 * l.winter),
		fire: 0.6 * near(s.fire, l.span * 0.15),
		rain: s.rain ? 0.4 * (1 - l.winter) : 0,
		birds: 0.35 * s.nature * (1 - l.night) * (1 - l.winter),
		crickets: 0.12 * s.nature * l.night * (1 - l.winter),
	};
}

/** Синтезированный звук диорамы: ни одного аудиофайла. Создавать — по жесту пользователя. */
export class Soundscape {
	private readonly ctx = new AudioContext();
	private readonly master: GainNode;
	private readonly gains: Record<keyof SoundLevels, GainNode>;
	private readonly rnd = mulberry32(20261222);
	private readonly nodes: AudioScheduledSourceNode[] = [];
	private nextChirp = 0;
	private nextCrackle = 0;

	constructor(private readonly sources: SoundSources) {
		this.master = this.ctx.createGain();
		this.master.gain.value = 0;
		this.master.connect(this.ctx.destination);
		const gain = (): GainNode => {
			const node = this.ctx.createGain();
			node.gain.value = 0;
			node.connect(this.master);
			return node;
		};
		this.gains = {
			wind: gain(),
			water: gain(),
			fire: gain(),
			rain: gain(),
			birds: gain(),
			crickets: gain(),
		};
		const noise = this.noiseBuffer();
		this.loop(noise, 'lowpass', 420, 0.6, this.gains.wind, { rate: 0.09, depth: 220 });
		this.loop(noise, 'bandpass', 900, 0.7, this.gains.water, { rate: 0.31, depth: 260 });
		this.loop(noise, 'lowpass', 240, 0.8, this.gains.fire);
		this.loop(noise, 'highpass', 2600, 0.4, this.gains.rain);
		this.master.gain.setTargetAtTime(0.8, this.ctx.currentTime, 0.6);
	}

	/** 4 секунды розоватого шума; концы сведены, чтобы петля не щёлкала. */
	private noiseBuffer(): AudioBuffer {
		const rate = this.ctx.sampleRate;
		const length = rate * 4;
		const fade = Math.floor(rate * 0.1);
		const raw = new Float32Array(length + fade);
		let low = 0;
		for (let i = 0; i < raw.length; i++) {
			const white = this.rnd() * 2 - 1;
			low = 0.96 * low + 0.04 * white;
			raw[i] = low * 3 + white * 0.25;
		}
		const buffer = this.ctx.createBuffer(1, length, rate);
		const out = buffer.getChannelData(0);
		for (let i = 0; i < length; i++) {
			const k = Math.min(1, i / fade);
			out[i] = raw[i] * k + (i < fade ? raw[length + i] * (1 - k) : 0);
		}
		return buffer;
	}

	private loop(
		buffer: AudioBuffer,
		type: BiquadFilterType,
		frequency: number,
		q: number,
		out: GainNode,
		sway?: { rate: number; depth: number },
	): void {
		const source = this.ctx.createBufferSource();
		source.buffer = buffer;
		source.loop = true;
		const filter = this.ctx.createBiquadFilter();
		filter.type = type;
		filter.frequency.value = frequency;
		filter.Q.value = q;
		source.connect(filter).connect(out);
		// Слои стартуют с разных мест буфера — иначе ветер и вода «дышат» в унисон.
		source.start(0, this.rnd() * 4);
		this.nodes.push(source);
		if (!sway) return;
		const lfo = this.ctx.createOscillator();
		const depth = this.ctx.createGain();
		lfo.frequency.value = sway.rate;
		depth.gain.value = sway.depth;
		lfo.connect(depth).connect(filter.frequency);
		lfo.start();
		this.nodes.push(lfo);
	}

	private tone(
		at: number,
		from: number,
		to: number,
		seconds: number,
		volume: number,
		out: GainNode,
	): void {
		const osc = this.ctx.createOscillator();
		const env = this.ctx.createGain();
		osc.frequency.setValueAtTime(from, at);
		osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
		env.gain.setValueAtTime(0, at);
		env.gain.linearRampToValueAtTime(volume, at + seconds * 0.2);
		env.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
		osc.connect(env).connect(out);
		osc.start(at);
		osc.stop(at + seconds + 0.02);
	}

	/** Вызывать каждый кадр (или реже): подстраивает громкости и подбрасывает редкие звуки. */
	update(listener: Listener): void {
		const now = this.ctx.currentTime;
		const levels = soundLevels(this.sources, listener);
		for (const key of Object.keys(levels) as Array<keyof SoundLevels>) {
			this.gains[key].gain.setTargetAtTime(levels[key], now, 0.4);
		}
		if (now >= this.nextChirp) {
			this.nextChirp = now + 1.2 + this.rnd() * 4;
			if (levels.birds > 0.02) {
				const base = 2200 + this.rnd() * 1800;
				const notes = 2 + Math.floor(this.rnd() * 4);
				for (let i = 0; i < notes; i++) {
					const f = base * (1 + (this.rnd() - 0.5) * 0.3);
					this.tone(
						now + 0.05 + i * 0.13,
						f,
						f * (0.75 + this.rnd() * 0.6),
						0.1,
						0.35,
						this.gains.birds,
					);
				}
			}
			if (levels.crickets > 0.01) {
				for (let i = 0; i < 8; i++)
					this.tone(now + 0.05 + i * 0.055, 4300, 4350, 0.04, 0.5, this.gains.crickets);
			}
		}
		if (now >= this.nextCrackle && levels.fire > 0.02) {
			this.nextCrackle = now + 0.05 + this.rnd() * 0.35;
			this.tone(now + 0.01, 900 + this.rnd() * 2500, 200, 0.02, 0.5 * this.rnd(), this.gains.fire);
		}
	}

	suspend(): void {
		void this.ctx.suspend();
	}

	resume(): void {
		void this.ctx.resume();
	}

	dispose(): void {
		for (const node of this.nodes) node.stop();
		void this.ctx.close();
	}
}
