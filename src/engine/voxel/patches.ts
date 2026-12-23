/**
 * Крупные пятна оттенка на воксельных поверхностях. Один и тот же шум видят движок (объёмная
 * текстура) и трассировщик (формула), поэтому пятна на сайте и на снимках совпадают.
 */

/** Пятно — примерно 11 вокселей. */
export const PATCH_SCALE = 0.09;
/** Через столько пятен рисунок повторяется (степень двойки): ~178 вокселей. */
export const PATCH_PERIOD = 16;
/** Сторона куба текстуры: 4 отсчёта на пятно, между ними — линейная интерполяция. */
const PATCH_TEXELS = 64;

function corner(x: number, y: number, z: number, fx: number, fy: number, fz: number): number {
	const wrap = PATCH_PERIOD - 1;
	let h =
		Math.imul(x & wrap, 374761393) ^
		Math.imul(y & wrap, 668265263) ^
		Math.imul(z & wrap, 1274126177);
	h = Math.imul(h ^ (h >>> 13), 1103515245);
	const g = (h >>> 16) & 15;
	const u = g < 8 ? fx : fy;
	const v = g < 4 ? fy : g === 12 || g === 14 ? fx : fz;
	return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v);
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Шум Перлина с периодом `PATCH_PERIOD`, примерно −1..1. Координаты — в пятнах. */
export function patchNoise(x: number, y: number, z: number): number {
	const ix = Math.floor(x);
	const iy = Math.floor(y);
	const iz = Math.floor(z);
	const fx = x - ix;
	const fy = y - iy;
	const fz = z - iz;
	const u = fade(fx);
	const v = fade(fy);
	const w = fade(fz);
	const a = lerp(
		lerp(corner(ix, iy, iz, fx, fy, fz), corner(ix + 1, iy, iz, fx - 1, fy, fz), u),
		lerp(corner(ix, iy + 1, iz, fx, fy - 1, fz), corner(ix + 1, iy + 1, iz, fx - 1, fy - 1, fz), u),
		v,
	);
	const b = lerp(
		lerp(corner(ix, iy, iz + 1, fx, fy, fz - 1), corner(ix + 1, iy, iz + 1, fx - 1, fy, fz - 1), u),
		lerp(
			corner(ix, iy + 1, iz + 1, fx, fy - 1, fz - 1),
			corner(ix + 1, iy + 1, iz + 1, fx - 1, fy - 1, fz - 1),
			u,
		),
		v,
	);
	return lerp(a, b, w) * 0.982;
}

/** Куб шума для видеокарты: байт на отсчёт, 0..255 ↔ −1..1. */
export function patchTexels(): { data: Uint8Array<ArrayBuffer>; size: number } {
	const size = PATCH_TEXELS;
	const step = PATCH_PERIOD / size;
	const data = new Uint8Array(size ** 3);
	let i = 0;
	for (let z = 0; z < size; z++)
		for (let y = 0; y < size; y++)
			for (let x = 0; x < size; x++) {
				const n = patchNoise((x + 0.5) * step, (y + 0.5) * step, (z + 0.5) * step);
				data[i++] = Math.round(Math.min(1, Math.max(0, n * 0.5 + 0.5)) * 255);
			}
	return { data, size };
}
