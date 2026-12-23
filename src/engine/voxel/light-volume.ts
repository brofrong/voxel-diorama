import type { Vec3 } from '../types.ts';

/**
 * Запечённый свет мира: регулярная сетка проб с шагом `cell` вокселей. Проба (i, j, k) стоит в
 * центре своей ячейки. Три объёмные текстуры RGBA8 (фильтруются линейно):
 * - `glow`: rgb — свет от светящихся вокселей (корень из значения, делённого на `glowScale`),
 *   a — видимость неба 0..1;
 * - `flow`: rgb — откуда приходит свет `glow` (вектор × направленность, 0.5 = ноль);
 * - `bounce`: rgb — отражённый поверхностями свет неба и солнца (корень). Сетка вдвое реже.
 */
export interface LightVolume {
	cell: number;
	dims: Vec3;
	glowScale: number;
	glow: Uint8Array;
	flow: Uint8Array;
	bounce: Uint8Array;
}

/**
 * Во сколько раз светящийся воксель освещает соседей сильнее, чем светится сам. Цвет на экране
 * ограничен единицей, а настоящая лампа на порядок ярче освещённой ею стены.
 */
export const GLOW_GAIN = 5;

/** Доля солнца, которая участвует в отражённом свете `bounce`. */
export const SUN_BOUNCE = 0.35;

export const volumeCells = (dims: Vec3): number => dims[0] * dims[1] * dims[2];

export function volumeDims(size: Vec3, cell: number): Vec3 {
	return [Math.ceil(size[0] / cell), Math.ceil(size[1] / cell), Math.ceil(size[2] / cell)];
}

/** Сетка отражённого света: вдвое реже основной по каждой оси. */
export const bounceDims = (dims: Vec3): Vec3 => [
	Math.ceil(dims[0] / 2),
	Math.ceil(dims[1] / 2),
	Math.ceil(dims[2] / 2),
];

/** Точность каналов в файле. Линейная фильтрация текстуры сглаживает ступеньки. */
export const LIGHT_BITS = { sky: 6, glow: 6, flow: 4, bounce: 5 } as const;

/** 0..1 → байт с точностью `bits` бит. */
export function quantize(value: number, bits: number): number {
	const max = (1 << bits) - 1;
	return Math.round((Math.round(Math.max(0, Math.min(1, value)) * max) * 255) / max);
}

/** Плоскости карты света в порядке хранения: массив, канал, точность, сетка. */
function planes(
	v: LightVolume,
): Array<{ data: Uint8Array; channel: number; bits: number; dims: Vec3 }> {
	const half = bounceDims(v.dims);
	const rgb = [0, 1, 2];
	return [
		{ data: v.glow, channel: 3, bits: LIGHT_BITS.sky, dims: v.dims },
		...rgb.map((channel) => ({ data: v.glow, channel, bits: LIGHT_BITS.glow, dims: v.dims })),
		...rgb.map((channel) => ({ data: v.flow, channel, bits: LIGHT_BITS.flow, dims: v.dims })),
		...rgb.map((channel) => ({ data: v.bounce, channel, bits: LIGHT_BITS.bounce, dims: half })),
	];
}

const median = (a: number, b: number, c: number): number =>
	Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

/** Предсказание по трём соседям: остатки почти нулевые и хорошо сжимаются. */
function predict(
	q: Uint8Array,
	i: number,
	x: number,
	y: number,
	z: number,
	row: number,
	slice: number,
): number {
	const a = x > 0 ? q[i - 1] : 0;
	const b = y > 0 ? q[i - row] : 0;
	const c = z > 0 ? q[i - slice] : 0;
	return median(a, b, c);
}

export function packLight(v: LightVolume): Uint8Array {
	const list = planes(v);
	const out = new Uint8Array(list.reduce((n, p) => n + volumeCells(p.dims), 0));
	let at = 0;
	for (const { data, channel, bits, dims } of list) {
		const [nx, ny, nz] = dims;
		const max = (1 << bits) - 1;
		const q = new Uint8Array(nx * ny * nz);
		for (let i = 0; i < q.length; i++) q[i] = Math.round((data[i * 4 + channel] * max) / 255);
		for (let z = 0, i = 0; z < nz; z++)
			for (let y = 0; y < ny; y++)
				for (let x = 0; x < nx; x++, i++)
					out[at++] = (q[i] - predict(q, i, x, y, z, nx, nx * ny)) & 255;
	}
	return out;
}

export const packedLightSize = (dims: Vec3): number =>
	volumeCells(dims) * 7 + volumeCells(bounceDims(dims)) * 3;

export function unpackLight(
	cell: number,
	dims: Vec3,
	glowScale: number,
	bytes: Uint8Array,
): LightVolume {
	const total = volumeCells(dims);
	const v: LightVolume = {
		cell,
		dims,
		glowScale,
		glow: new Uint8Array(total * 4),
		flow: new Uint8Array(total * 4).fill(255),
		bounce: new Uint8Array(volumeCells(bounceDims(dims)) * 4).fill(255),
	};
	let at = 0;
	for (const { data, channel, bits, dims: d } of planes(v)) {
		const [nx, ny, nz] = d;
		const max = (1 << bits) - 1;
		const q = new Uint8Array(nx * ny * nz);
		for (let z = 0, i = 0; z < nz; z++)
			for (let y = 0; y < ny; y++)
				for (let x = 0; x < nx; x++, i++) {
					q[i] = (bytes[at++] + predict(q, i, x, y, z, nx, nx * ny)) & 255;
					data[i * 4 + channel] = Math.round((q[i] * 255) / max);
				}
	}
	return v;
}
