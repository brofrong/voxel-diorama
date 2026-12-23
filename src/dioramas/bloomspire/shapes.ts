import type { Model, Vec3 } from '#sdk';

/** Холст, на котором рисуют лепестки и листья: и мир, и модель. */
export interface Canvas {
	set(p: Vec3, material: string): void;
}

/** Точка осевой линии: расстояние от центра цветка и высота. */
export type Reach = readonly [r: number, y: number];

const spline = (points: readonly Reach[], u: number): [number, number] => {
	const n = points.length - 1;
	const f = Math.min(n - 1e-6, Math.max(0, u * n));
	const i = Math.floor(f);
	const t = f - i;
	const at = (k: number): Reach => points[Math.min(n, Math.max(0, k))];
	const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
	const mix = (k: 0 | 1): number =>
		0.5 *
		(2 * b[k] +
			(c[k] - a[k]) * t +
			(2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
			(3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
	return [mix(0), mix(1)];
};

export interface SheetPoint {
	/** 0 у основания, 1 на кончике. */
	u: number;
	/** −1..1 поперёк. */
	v: number;
	/** Поперёк в вокселях. */
	side: number;
	p: Vec3;
}

export interface SheetOptions {
	center: Vec3;
	/** Направление от центра, радианы: 0 — к зрителю (+z), дальше к +x. */
	angle: number;
	/** Осевая линия от основания к кончику. */
	line: readonly Reach[];
	/** Полуширина в вокселях на доле длины u. */
	width: (u: number) => number;
	/** Чаша: на сколько края выше середины. */
	cup?: number;
	/** Волна по краю: высота и число гребней. */
	ruffle?: readonly [amp: number, waves: number];
	thickness?: number;
	paint: (s: SheetPoint) => string | null;
}

/** Изогнутый лист: лепесток, зелёный лист, травинка. */
export function sheet(c: Canvas, o: SheetOptions): void {
	const [cx, cy, cz] = o.center;
	const { cup = 0, ruffle = [0, 0], thickness = 2 } = o;
	const [dx, dz] = [Math.sin(o.angle), Math.cos(o.angle)];
	let length = 0;
	for (let i = 1; i < o.line.length; i++)
		length += Math.hypot(o.line[i][0] - o.line[i - 1][0], o.line[i][1] - o.line[i - 1][1]);
	const steps = Math.ceil(length * 2.2);
	for (let i = 0; i <= steps; i++) {
		const u = i / steps;
		const half = o.width(u);
		if (half < 0.3) continue;
		const [r, y] = spline(o.line, u);
		const [r1, y1] = spline(o.line, Math.min(1, u + 0.01));
		const [r0, y0] = spline(o.line, Math.max(0, u - 0.01));
		const len = Math.hypot(r1 - r0, y1 - y0) || 1;
		// Нормаль к листу в вертикальной плоскости: смотрит к центру цветка и вверх.
		const nr = -(y1 - y0) / len;
		const ny = (r1 - r0) / len;
		const across = Math.ceil(half * 2.2);
		for (let j = -across; j <= across; j++) {
			const v = j / across;
			const side = v * half;
			const wave = ruffle[0] * v * v * u * Math.sin(u * ruffle[1] * 6.28 + (v > 0 ? 0 : 2));
			const lift = cup * v * v * Math.sin(Math.min(1, u * 1.15) * 2.4) + wave;
			for (let k = 0; k < thickness; k++) {
				const h = lift - k * 0.8;
				const p: Vec3 = [
					cx + dx * (r + nr * h) + dz * side,
					cy + y + ny * h,
					cz + dz * (r + nr * h) - dx * side,
				];
				const m = o.paint({ u, v, side, p });
				if (m !== null) c.set(p, m);
			}
		}
	}
}

/** Соты с шагом 1: расстояние до стенки (0..0.5) и номер ячейки. */
export function honeycomb(u: number, v: number): { edge: number; i: number; j: number } {
	const R3 = Math.sqrt(3);
	const i0 = Math.round(u);
	const j0 = Math.round(v / R3);
	const i1 = Math.round(u - 0.5);
	const j1 = Math.round(v / R3 - 0.5);
	const [ax, ay] = [u - i0, v - j0 * R3];
	const [bx, by] = [u - i1 - 0.5, v - (j1 + 0.5) * R3];
	const first = ax * ax + ay * ay < bx * bx + by * by;
	const [x, y] = first ? [Math.abs(ax), Math.abs(ay)] : [Math.abs(bx), Math.abs(by)];
	return {
		edge: 0.5 - Math.max(x, x / 2 + (y * R3) / 2),
		i: first ? i0 : i1,
		j: first ? j0 * 2 : j1 * 2 + 1,
	};
}

/** Детерминированный «жребий» 0..1 для ячейки. */
export function lot(i: number, j: number, salt = 0): number {
	let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt + 1, 1274126177);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

const LIMIT = 64;

/**
 * Режет большую модель на куски не крупнее 64³ (предел сущности). У всех кусков общий pivot,
 * поэтому, поставленные в одну точку, они складываются обратно.
 */
export function slices(source: Model): Model[] {
	const [sx, sy, sz] = source.size;
	const out: Model[] = [];
	for (let z0 = 0; z0 < sz; z0 += LIMIT)
		for (let y0 = 0; y0 < sy; y0 += LIMIT)
			for (let x0 = 0; x0 < sx; x0 += LIMIT) {
				const size: Vec3 = [
					Math.min(LIMIT, sx - x0),
					Math.min(LIMIT, sy - y0),
					Math.min(LIMIT, sz - z0),
				];
				const data = new Uint8Array(size[0] * size[1] * size[2]);
				let filled = false;
				for (let z = 0; z < size[2]; z++)
					for (let y = 0; y < size[1]; y++)
						for (let x = 0; x < size[0]; x++) {
							const id = source.data[x0 + x + sx * (y0 + y + sy * (z0 + z))];
							if (id === 0) continue;
							data[x + size[0] * (y + size[1] * z)] = id;
							filled = true;
						}
				if (!filled) continue;
				const [px, py, pz] = source.pivot;
				out.push({ ...source, size, data, pivot: [px - x0, py - y0, pz - z0], anchors: {} });
			}
	return out;
}
