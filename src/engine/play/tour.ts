import type { SceneConfig, TourShot, Vec3 } from '../types.ts';

export interface CameraPose {
	position: Vec3;
	target: Vec3;
	fov: number;
}

const ease = (k: number): number => k * k * k * (k * (k * 6 - 15) + 10);
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const mix = (a: Vec3, b: Vec3, k: number): Vec3 => [
	lerp(a[0], b[0], k),
	lerp(a[1], b[1], k),
	lerp(a[2], b[2], k),
];

export const DEFAULT_SHOT_SECONDS = 7;
export const DEFAULT_FOV = 40;

/**
 * Облёт для диорамы без своего `camera.tour`: четыре кадра от ракурса автора — низкий проезд,
 * подъём, крупный план и общий вид с отъездом.
 */
export function autoTour(config: Pick<SceneConfig, 'size' | 'camera'>): TourShot[] {
	const { position, target } = config.camera;
	const [sx, sy, sz] = config.size;
	const dx = position[0] - target[0];
	const dy = position[1] - target[1];
	const dz = position[2] - target[2];
	const distance = Math.hypot(dx, dy, dz);
	const azimuth = Math.atan2(dx, dz);
	const elevation = Math.asin(dy / distance);
	const at = (turn: number, lift: number, zoom: number, aim: Vec3 = target): Vec3 => {
		const a = azimuth + turn;
		const e = Math.min(1.45, Math.max(0.03, elevation + lift));
		const d = distance * zoom;
		return [
			aim[0] + d * Math.cos(e) * Math.sin(a),
			aim[1] + d * Math.sin(e),
			aim[2] + d * Math.cos(e) * Math.cos(a),
		];
	};
	const low: Vec3 = [target[0], Math.min(sy, target[1] + sy * 0.05), target[2]];
	const high: Vec3 = [sx / 2, target[1] + sy * 0.12, sz / 2];
	return [
		{
			from: { position: at(-0.55, -0.32, 0.72, low), target: low },
			to: { position: at(-0.1, -0.24, 0.6, low), target: low },
		},
		{
			from: { position: at(0.9, -0.3, 0.8), target },
			to: { position: at(0.45, 0.25, 0.9), target: high },
		},
		{
			from: { position: at(2.3, -0.18, 0.55), target: high },
			to: { position: at(2.9, -0.1, 0.5), target },
		},
		{ from: { position: at(-0.35, 0.08, 0.8), target }, to: { position: at(0, 0, 1.08), target } },
	].map((shot) => ({ ...shot, seconds: DEFAULT_SHOT_SECONDS }));
}

/** Расстояние до ближайшего вокселя по лучу (Infinity — пусто). */
export type Look = (origin: Vec3, direction: Vec3) => number;

/** Доля кадра, где что-то стоит вплотную к камере: ближе трети пути до цели. */
function blockedShare(position: Vec3, target: Vec3, look: Look): number {
	const f: Vec3 = [target[0] - position[0], target[1] - position[1], target[2] - position[2]];
	const distance = Math.hypot(f[0], f[1], f[2]);
	const flat = Math.hypot(f[0], f[2]) || 1e-6;
	const right: Vec3 = [-f[2] / flat, 0, f[0] / flat];
	const up: Vec3 = [
		(-right[2] * f[1]) / distance,
		(right[2] * f[0] - right[0] * f[2]) / distance,
		(right[0] * f[1]) / distance,
	];
	let blocked = 0;
	let rays = 0;
	for (let j = -2; j <= 2; j++) {
		for (let i = -3; i <= 3; i++) {
			const u = i * 0.15;
			const v = j * 0.14;
			const d: Vec3 = [
				f[0] / distance + right[0] * u + up[0] * v,
				f[1] / distance + up[1] * v,
				f[2] / distance + right[2] * u + up[2] * v,
			];
			const n = Math.hypot(d[0], d[1], d[2]);
			rays++;
			if (look(position, [d[0] / n, d[1] / n, d[2] / n]) < distance * 0.33) blocked++;
		}
	}
	return blocked / rays;
}

/** Поднимает камеру в тех кадрах, где обзор закрывают деревья и стены. */
export function clearTour(shots: readonly TourShot[], look: Look): TourShot[] {
	return shots.map((shot) => {
		const reach = Math.hypot(...shot.from.position.map((v, k) => v - shot.from.target[k]));
		let best = shot;
		let least = Infinity;
		for (let step = 0; step <= 6; step++) {
			const lift = step * 0.13 * reach;
			const raise = ([x, y, z]: Vec3): Vec3 => [x, y + lift, z];
			const from = { ...shot.from, position: raise(shot.from.position) };
			const to = { ...shot.to, position: raise(shot.to.position) };
			let worst = 0;
			for (const k of [0, 0.5, 1]) {
				const position = mix(from.position, to.position, k);
				worst = Math.max(worst, blockedShare(position, mix(from.target, to.target, k), look));
			}
			if (worst < least) {
				least = worst;
				best = { ...shot, from, to };
			}
			if (worst <= 0.12) break;
		}
		return best;
	});
}

export const tourLength = (shots: readonly TourShot[]): number =>
	shots.reduce((n, s) => n + s.seconds, 0);

/** Поза камеры через `t` секунд от начала облёта; по кругу. */
export function tourPose(shots: readonly TourShot[], t: number): CameraPose {
	const total = tourLength(shots);
	let left = ((t % total) + total) % total;
	for (const shot of shots) {
		if (left < shot.seconds) {
			const k = left / shot.seconds;
			// Середина движения ровная, края мягкие: склейки не дёргаются.
			const e = lerp(k, ease(k), 0.5);
			const from = shot.from.fov ?? DEFAULT_FOV;
			return {
				position: mix(shot.from.position, shot.to.position, e),
				target: mix(shot.from.target, shot.to.target, e),
				fov: lerp(from, shot.to.fov ?? from, e),
			};
		}
		left -= shot.seconds;
	}
	throw new Error('облёт камеры пуст');
}
