/** Шум поверхностей — тот же хеш, что `hash()` в TSL: оттенки вокселей совпадают с движком. */
export function hash(seed: number): number {
	const state = (Math.imul(seed >>> 0, 747796405) + 2891336453) >>> 0;
	const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
	return (((word >>> 22) ^ word) >>> 0) / 4294967296;
}

function corner(x: number, y: number, z: number, fx: number, fy: number, fz: number): number {
	let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
	h = Math.imul(h ^ (h >>> 13), 1103515245);
	const g = (h >>> 16) & 15;
	const u = g < 8 ? fx : fy;
	const v = g < 4 ? fy : g === 12 || g === 14 ? fx : fz;
	return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v);
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Шум Перлина, примерно −1..1. */
export function perlin(x: number, y: number, z: number): number {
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
