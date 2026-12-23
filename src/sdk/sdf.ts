import type { Vec3 } from '../engine/types.ts';
import { createNoise3D } from './noise.ts';

/**
 * Поле расстояний: отрицательное — внутри, ноль — поверхность. Формы складываются плавно —
 * тела драконов, корни, арки, скалы без стыков. Рисует их кисть `sdf(a, b, field, material)`.
 */
export type Field = (x: number, y: number, z: number) => number;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export const sphere =
	(c: Vec3, r: number): Field =>
	(x, y, z) =>
		Math.hypot(x - c[0], y - c[1], z - c[2]) - r;

/** Эллипсоид (расстояние приближённое — для смешивания хватает). */
export const ellipsoid =
	(c: Vec3, r: Vec3): Field =>
	(x, y, z) => {
		const k0 = Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]);
		const k1 = Math.hypot(
			(x - c[0]) / (r[0] * r[0]),
			(y - c[1]) / (r[1] * r[1]),
			(z - c[2]) / (r[2] * r[2]),
		);
		return k1 === 0 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
	};

/** Коробка по центру и полуразмерам, со скруглением рёбер. */
export const box =
	(c: Vec3, half: Vec3, round = 0): Field =>
	(x, y, z) => {
		const qx = Math.abs(x - c[0]) - half[0] + round;
		const qy = Math.abs(y - c[1]) - half[1] + round;
		const qz = Math.abs(z - c[2]) - half[2] + round;
		return (
			Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
			Math.min(Math.max(qx, qy, qz), 0) -
			round
		);
	};

/** Капсула от a до b; r1 — радиус у b (для сужающихся шей, хвостов, веток). */
export const capsule =
	(a: Vec3, b: Vec3, r0: number, r1 = r0): Field =>
	(x, y, z) => {
		const bx = b[0] - a[0];
		const by = b[1] - a[1];
		const bz = b[2] - a[2];
		const len = bx * bx + by * by + bz * bz;
		const t = clamp01(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / len);
		return (
			Math.hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t) - (r0 + (r1 - r0) * t)
		);
	};

/** Тор, лежащий горизонтально. */
export const torus =
	(c: Vec3, major: number, minor: number): Field =>
	(x, y, z) =>
		Math.hypot(Math.hypot(x - c[0], z - c[2]) - major, y - c[1]) - minor;

export const union =
	(...fields: Field[]): Field =>
	(x, y, z) => {
		let d = Infinity;
		for (const f of fields) d = Math.min(d, f(x, y, z));
		return d;
	};

/** Плавное объединение: k — ширина «спайки» в вокселях. */
export const smoothUnion =
	(k: number, ...fields: Field[]): Field =>
	(x, y, z) => {
		let d = Infinity;
		for (const f of fields) {
			const v = f(x, y, z);
			if (d === Infinity) {
				d = v;
				continue;
			}
			const h = Math.max(k - Math.abs(d - v), 0) / k;
			d = Math.min(d, v) - (h * h * k) / 4;
		}
		return d;
	};

/** a без b; k > 0 — со скруглённой кромкой. */
export const subtract =
	(a: Field, b: Field, k = 0): Field =>
	(x, y, z) => {
		const p = a(x, y, z);
		const q = -b(x, y, z);
		if (k <= 0) return Math.max(p, q);
		const h = Math.max(k - Math.abs(p - q), 0) / k;
		return Math.max(p, q) + (h * h * k) / 4;
	};

export const intersect =
	(a: Field, b: Field): Field =>
	(x, y, z) =>
		Math.max(a(x, y, z), b(x, y, z));

/** Шумовая неровность поверхности: amount — вокселей, scale — размер бугров. */
export const rough = (f: Field, amount: number, scale: number, seed = 1): Field => {
	const noise = createNoise3D(seed);
	return (x, y, z) => {
		const d = f(x, y, z);
		// Далеко от поверхности шум ничего не решает — не считаем.
		if (Math.abs(d) > amount * 2 + 1) return d;
		return d + (noise.fbm(x / scale, y / scale, z / scale, 3) - 0.5) * 2 * amount;
	};
};

/** Выдавливает оболочку толщиной t. */
export const shell =
	(f: Field, t: number): Field =>
	(x, y, z) =>
		Math.abs(f(x, y, z)) - t / 2;

/**
 * Тело вращения вокруг вертикали: чашки, вазы, шахматные фигуры, купола, колёса (с `rotate`).
 * `profile` — точки [радиус, высота над `base`] снизу вверх, между ними плавная линия;
 * либо функция «высота → радиус» и `height`.
 */
export function lathe(
	base: Vec3,
	profile: ReadonlyArray<readonly [radius: number, y: number]> | ((y: number) => number),
	height?: number,
): Field {
	let radius: (y: number) => number;
	let top: number;
	if (typeof profile === 'function') {
		if (height === undefined) throw new Error('lathe: у функции-профиля нужен height');
		radius = profile;
		top = height;
	} else {
		if (profile.length < 2) throw new Error('lathe: нужно минимум 2 точки профиля');
		for (let i = 1; i < profile.length; i++)
			if (!(profile[i][1] >= profile[i - 1][1]))
				throw new Error('lathe: точки профиля идут снизу вверх');
		top = profile[profile.length - 1][1];
		radius = (y) => {
			let i = 1;
			while (i < profile.length - 1 && y > profile[i][1]) i++;
			const [r0, y0] = profile[i - 1];
			const [r1, y1] = profile[i];
			const k = y1 === y0 ? 1 : clamp01((y - y0) / (y1 - y0));
			return r0 + (r1 - r0) * k;
		};
	}
	return (x, y, z) => {
		const h = y - base[1];
		const r = radius(Math.min(top, Math.max(0, h)));
		return Math.max(Math.hypot(x - base[0], z - base[2]) - r, -h, h - top);
	};
}

/** Труба по точкам с радиусом в каждой: ручки, щупальца, корни, рельсы. k — плавность стыков. */
export function tube(
	points: ReadonlyArray<readonly [x: number, y: number, z: number, radius: number]>,
	k = 0,
): Field {
	if (points.length < 2) throw new Error('tube: нужно минимум 2 точки');
	const parts = points.slice(1).map((p, i) => {
		const a = points[i];
		return capsule([a[0], a[1], a[2]], [p[0], p[1], p[2]], a[3], p[3]);
	});
	return k > 0 ? smoothUnion(k, ...parts) : union(...parts);
}

/** Сдвигает поле на вектор. */
export const move =
	(f: Field, [dx, dy, dz]: Vec3): Field =>
	(x, y, z) =>
		f(x - dx, y - dy, z - dz);

/** Поворачивает поле вокруг оси через точку `pivot`, градусы (против часовой с конца оси). */
export function rotate(
	f: Field,
	axis: 'x' | 'y' | 'z',
	degrees: number,
	pivot: Vec3 = [0, 0, 0],
): Field {
	const a = (degrees * Math.PI) / 180;
	const c = Math.cos(a);
	const s = Math.sin(a);
	const [px, py, pz] = pivot;
	return (x, y, z) => {
		const u = x - px;
		const v = y - py;
		const w = z - pz;
		// Точку крутим в обратную сторону — форма поворачивается в прямую.
		if (axis === 'x') return f(x, py + v * c + w * s, pz - v * s + w * c);
		if (axis === 'y') return f(px + u * c - w * s, y, pz + u * s + w * c);
		return f(px + u * c + v * s, py - u * s + v * c, z);
	};
}

/** Масштабирует поле относительно `pivot`. */
export const scale =
	(f: Field, k: number, [px, py, pz]: Vec3 = [0, 0, 0]): Field =>
	(x, y, z) =>
		f(px + (x - px) / k, py + (y - py) / k, pz + (z - pz) / k) * k;
