import type { Vec3 } from '../engine/types.ts';
import type { Model, ModelOptions } from './builder/model.ts';
import { model } from './builder/model.ts';
import type { MaterialInput } from './materials.ts';

/** Модель, прочитанная из файла MagicaVoxel: оси уже наши (y вверх, лицо в +z). */
export interface VoxScene {
	size: Vec3;
	/** Индексы 1..n в `colors`, 0 — пустота; порядок x → y → z, как у моделей SDK. */
	data: Uint8Array;
	colors: VoxColor[];
}

export interface VoxColor {
	color: string;
	emissive: number;
	glass: boolean;
}

/** Поворот из `.vox`: строка i результата — ось `axis[i]` источника со знаком `sign[i]`. */
interface Turn {
	axis: Vec3;
	sign: Vec3;
}

interface Placement {
	turn: Turn;
	shift: Vec3;
}

const IDENTITY: Placement = { turn: { axis: [0, 1, 2], sign: [1, 1, 1] }, shift: [0, 0, 0] };

function parseTurn(code: number): Turn {
	const a = code & 3;
	const b = (code >> 2) & 3;
	if (a > 2 || b > 2 || a === b) throw new Error(`.vox: непонятный поворот ${code}`);
	const s = (bit: number): number => ((code >> bit) & 1 ? -1 : 1);
	return { axis: [a, b, 3 - a - b], sign: [s(4), s(5), s(6)] };
}

const applyTurn = (t: Turn, v: Vec3): Vec3 => [
	v[t.axis[0]] * t.sign[0],
	v[t.axis[1]] * t.sign[1],
	v[t.axis[2]] * t.sign[2],
];

const compose = (outer: Placement, inner: Placement): Placement => {
	const shift = applyTurn(outer.turn, inner.shift);
	return {
		turn: {
			axis: outer.turn.axis.map((k) => inner.turn.axis[k]) as Vec3,
			sign: outer.turn.sign.map((s, i) => s * inner.turn.sign[outer.turn.axis[i]]) as Vec3,
		},
		shift: [shift[0] + outer.shift[0], shift[1] + outer.shift[1], shift[2] + outer.shift[2]],
	};
};

class Reader {
	at = 0;
	private readonly view: DataView;

	constructor(private readonly bytes: Uint8Array) {
		this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	}

	int(): number {
		if (this.at + 4 > this.bytes.length) throw new Error('.vox обрывается на середине');
		const v = this.view.getInt32(this.at, true);
		this.at += 4;
		return v;
	}

	text(length: number): string {
		if (length < 0 || this.at + length > this.bytes.length) {
			throw new Error('.vox обрывается на середине');
		}
		const s = new TextDecoder().decode(this.bytes.subarray(this.at, this.at + length));
		this.at += length;
		return s;
	}

	dict(): Map<string, string> {
		const out = new Map<string, string>();
		for (let n = this.int(); n > 0; n--) {
			const key = this.text(this.int());
			out.set(key, this.text(this.int()));
		}
		return out;
	}
}

type Node =
	| { kind: 'transform'; child: number; place: Placement; hidden: boolean }
	| { kind: 'group'; children: number[] }
	| { kind: 'shape'; models: number[] };

interface Shape {
	size: Vec3;
	voxels: Uint8Array;
}

/** Разбирает `.vox` (MagicaVoxel 150/200): все модели сцены с их поворотами — в одну сетку. */
export function parseVox(bytes: Uint8Array): VoxScene {
	const r = new Reader(bytes);
	if (bytes.length < 20 || r.text(4) !== 'VOX ') throw new Error('это не файл MagicaVoxel (.vox)');
	r.int();
	const shapes: Shape[] = [];
	const nodes = new Map<number, Node>();
	const emit = new Map<number, number>();
	const glass = new Set<number>();
	const hiddenLayers = new Set<number>();
	const layers = new Map<number, number>();
	let palette: Uint8Array | null = null;
	let size: Vec3 = [0, 0, 0];

	while (r.at + 12 <= bytes.length) {
		const id = r.text(4);
		const content = r.int();
		r.int();
		const next = r.at + content;
		// MAIN — контейнер: его дети идут следом, просто читаем дальше.
		if (id === 'SIZE') size = [r.int(), r.int(), r.int()];
		else if (id === 'XYZI') {
			const count = r.int();
			if (r.at + count * 4 > bytes.length) throw new Error('.vox обрывается на середине');
			shapes.push({ size, voxels: bytes.subarray(r.at, r.at + count * 4) });
		} else if (id === 'RGBA') palette = bytes.subarray(r.at, r.at + 1024);
		else if (id === 'MATL') {
			const material = r.int();
			const props = r.dict();
			const type = props.get('_type');
			if (type === '_emit') {
				const power = Number(props.get('_emit') ?? 0) * (1 + Number(props.get('_flux') ?? 0));
				emit.set(material, Math.min(4, Math.max(0.2, power * 2)));
			}
			if (type === '_glass') glass.add(material);
		} else if (id === 'LAYR') {
			const layer = r.int();
			if (r.dict().get('_hidden') === '1') hiddenLayers.add(layer);
		} else if (id === 'nTRN') {
			const node = r.int();
			const hidden = r.dict().get('_hidden') === '1';
			const child = r.int();
			r.int();
			layers.set(node, r.int());
			const frame = r.int() > 0 ? r.dict() : new Map<string, string>();
			const shift = (frame.get('_t') ?? '0 0 0').split(' ').map(Number) as Vec3;
			const turn = frame.has('_r') ? parseTurn(Number(frame.get('_r'))) : IDENTITY.turn;
			nodes.set(node, { kind: 'transform', child, hidden, place: { turn, shift } });
		} else if (id === 'nGRP') {
			const node = r.int();
			r.dict();
			nodes.set(node, {
				kind: 'group',
				children: Array.from({ length: r.int() }, () => r.int()),
			});
		} else if (id === 'nSHP') {
			const node = r.int();
			r.dict();
			const models = Array.from({ length: r.int() }, () => {
				const index = r.int();
				r.dict();
				return index;
			});
			// Несколько моделей в одной фигуре — кадры анимации: берём первый.
			nodes.set(node, { kind: 'shape', models: models.slice(0, 1) });
		}
		r.at = next;
	}
	if (shapes.length === 0) throw new Error('.vox: ни одной модели');

	const placed: Array<{ shape: Shape; place: Placement }> = [];
	const visit = (id: number, place: Placement, depth: number): void => {
		const node = nodes.get(id);
		if (!node || depth > 64) return;
		if (node.kind === 'transform') {
			if (node.hidden || hiddenLayers.has(layers.get(id) ?? -1)) return;
			visit(node.child, compose(place, node.place), depth + 1);
		} else if (node.kind === 'group') {
			for (const child of node.children) visit(child, place, depth + 1);
		} else {
			for (const index of node.models) {
				const shape = shapes[index];
				if (shape) placed.push({ shape, place });
			}
		}
	};
	if (nodes.size > 0) visit(0, IDENTITY, 0);
	else placed.push({ shape: shapes[0], place: IDENTITY });

	// Мировые воксели (z вверх): модель вращается вокруг своего центра floor(size / 2).
	const points: number[] = [];
	const low: Vec3 = [Infinity, Infinity, Infinity];
	const high: Vec3 = [-Infinity, -Infinity, -Infinity];
	for (const { shape, place } of placed) {
		const [cx, cy, cz] = shape.size.map((n) => Math.floor(n / 2));
		for (let i = 0; i < shape.voxels.length; i += 4) {
			// Вращаем центр вокселя — при отражении оси клетка не съезжает на единицу.
			const p = applyTurn(place.turn, [
				shape.voxels[i] - cx + 0.5,
				shape.voxels[i + 1] - cy + 0.5,
				shape.voxels[i + 2] - cz + 0.5,
			]);
			for (let k = 0; k < 3; k++) {
				const v = Math.floor(p[k] + place.shift[k]);
				points.push(v);
				low[k] = Math.min(low[k], v);
				high[k] = Math.max(high[k], v);
			}
			points.push(shape.voxels[i + 3]);
		}
	}
	if (points.length === 0) throw new Error('.vox: модели пустые');

	const sx = high[0] - low[0] + 1;
	const sy = high[2] - low[2] + 1;
	const sz = high[1] - low[1] + 1;
	if (Math.max(sx, sy, sz) > 256) {
		throw new Error(`.vox: сцена ${sx}×${sy}×${sz} — больше 256 вокселей по оси`);
	}
	const data = new Uint8Array(sx * sy * sz);
	const slots = new Map<number, number>();
	const colors: VoxColor[] = [];
	for (let i = 0; i < points.length; i += 4) {
		const index = points[i + 3];
		let slot = slots.get(index);
		if (slot === undefined) {
			const at = (index - 1) * 4;
			const rgb = palette ? [palette[at], palette[at + 1], palette[at + 2]] : [160, 160, 160];
			colors.push({
				color: `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`,
				emissive: Math.round((emit.get(index) ?? 0) * 100) / 100,
				glass: glass.has(index),
			});
			slot = colors.length;
			slots.set(index, slot);
		}
		const x = points[i] - low[0];
		const y = points[i + 2] - low[2];
		const z = high[1] - points[i + 1];
		data[x + sx * (y + sy * z)] = slot;
	}
	return { size: [sx, sy, sz], data, colors };
}

/** Серии одинаковых вокселей: материал, затем длина varint'ом; всё в base64. */
export function packVoxels(data: Uint8Array): string {
	const out: number[] = [];
	for (let i = 0; i < data.length;) {
		let end = i + 1;
		while (end < data.length && data[end] === data[i]) end++;
		out.push(data[i]);
		let run = end - i;
		while (run > 127) {
			out.push((run & 127) | 128);
			run = Math.floor(run / 128);
		}
		out.push(run);
		i = end;
	}
	let binary = '';
	for (const v of out) binary += String.fromCharCode(v);
	return btoa(binary);
}

export interface VoxelModelOptions extends Omit<ModelOptions, 'palette'> {
	/** Порядок ключей — номера материалов в `voxels`. */
	palette: Record<string, MaterialInput>;
	/** Упакованные воксели — пишет `bun run vox:import`. */
	voxels: string;
}

/** Модель из упакованных вокселей (`bun run vox:import файл.vox <slug>`). */
export function voxelModel({ voxels, ...options }: VoxelModelOptions): Model {
	const names = Object.keys(options.palette);
	const [sx, sy, sz] = options.size;
	const bytes = Uint8Array.from(atob(voxels), (c) => c.charCodeAt(0));
	return model(options, (m) => {
		let i = 0;
		for (let at = 0; at < bytes.length;) {
			const id = bytes[at++];
			let run = 0;
			for (let scale = 1; ; scale *= 128) {
				const byte = bytes[at++];
				if (byte === undefined) throw new Error('voxelModel: воксели обрезаны');
				run += (byte & 127) * scale;
				if (byte < 128) break;
			}
			if (id > names.length || i + run > sx * sy * sz) {
				throw new Error('voxelModel: воксели не подходят к size или palette');
			}
			if (id !== 0) {
				const name = names[id - 1];
				for (let k = i; k < i + run; k++) {
					m.set([k % sx, Math.floor(k / sx) % sy, Math.floor(k / (sx * sy))], name);
				}
			}
			i += run;
		}
	});
}
