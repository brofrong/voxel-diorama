import { srgbToLinear } from '../engine/voxel/palette.ts';
import type { Film } from './film.ts';

/** Проходов сглаживания: каждый следующий берёт соседей вдвое дальше. */
export const DENOISE_PASSES = 5;

/**
 * Один проход à-trous по строкам [from, to): свет усредняется по соседям на той же грани и
 * глубине, и только в пределах собственного шума пикселя — чёткие тени остаются чёткими.
 * Чётные проходы читают `light`, нечётные — `scratch`.
 */
export function denoiseRows(film: Film, pass: number, from: number, to: number): void {
	const { width, height, normal, depth, albedo } = film;
	const even = pass % 2 === 0;
	const src = even ? film.light : film.scratch;
	const dst = even ? film.scratch : film.light;
	const srcVar = even ? film.variance : film.scratchVariance;
	const dstVar = even ? film.scratchVariance : film.variance;
	const srcAir = even ? film.shafts : film.scratchShafts;
	const dstAir = even ? film.scratchShafts : film.shafts;
	const step = 1 << pass;
	for (let y = from; y < to; y++) {
		for (let x = 0; x < width; x++) {
			const i = y * width + x;
			const i3 = i * 3;
			const d = depth[i];
			const nx = normal[i3];
			const ny = normal[i3 + 1];
			const nz = normal[i3 + 2];
			let r = src[i3];
			let g = src[i3 + 1];
			let b = src[i3 + 2];
			let luma = r * 0.3 + g * 0.6 + b * 0.1;
			if (pass === 0) {
				// «Светлячок» — одиночный пиксель ярче всех соседей по грани: это шум, а не свет.
				const top = brightest(film, x, y);
				if (top > 0 && luma > top) {
					const k = top / luma;
					r *= k;
					g *= k;
					b *= k;
					luma = top;
				}
			}
			// Собственная дисперсия пикселя шумит — берём её среднюю по кресту.
			let v = srcVar[i] * 2;
			let vw = 2;
			if (x > 0) {
				v += srcVar[i - 1];
				vw++;
			}
			if (x + 1 < width) {
				v += srcVar[i + 1];
				vw++;
			}
			if (y > 0) {
				v += srcVar[i - width];
				vw++;
			}
			if (y + 1 < height) {
				v += srcVar[i + width];
				vw++;
			}
			const noise = 1 / (Math.sqrt(v / vw) * 4 + luma * 0.004 + 1e-5);
			const solid = albedo[i3] + albedo[i3 + 1] + albedo[i3 + 2] > 1e-6;
			let sr = r * 4;
			let sg = g * 4;
			let sb = b * 4;
			let sv = srcVar[i] * 16;
			let sum = 4;
			let air = srcAir[i] * 4;
			let airSum = 4;
			for (let k = 0; k < 8; k++) {
				const px = x + KX[k] * step;
				const py = y + KY[k] * step;
				if (px < 0 || py < 0 || px >= width || py >= height) continue;
				const j = py * width + px;
				const j3 = j * 3;
				const dd = Math.abs(depth[j] - d);
				// Лучи в воздухе гладкие: держим только крупные перепады глубины.
				const wa = KW[k] * Math.exp(-dd * 0.08);
				air += srcAir[j] * wa;
				airSum += wa;
				if (!solid) continue;
				const dot = (normal[j3] * nx + normal[j3 + 1] * ny + normal[j3 + 2] * nz) / 16129;
				if (dot < 0.6) continue;
				const lj = src[j3] * 0.3 + src[j3 + 1] * 0.6 + src[j3 + 2] * 0.1;
				const w =
					KW[k] *
					dot *
					dot *
					dot *
					dot *
					Math.exp(-Math.abs(lj - luma) * noise - dd / (0.6 * step + d * 0.004 * step));
				if (w < 1e-4 || albedo[j3] + albedo[j3 + 1] + albedo[j3 + 2] <= 1e-6) continue;
				sr += src[j3] * w;
				sg += src[j3 + 1] * w;
				sb += src[j3 + 2] * w;
				sv += srcVar[j] * w * w;
				sum += w;
			}
			dst[i3] = sr / sum;
			dst[i3 + 1] = sg / sum;
			dst[i3 + 2] = sb / sum;
			dstVar[i] = sv / (sum * sum);
			dstAir[i] = air / airSum;
		}
	}
}

/** Самый яркий из восьми соседей на той же грани (0 — таких нет). */
function brightest(film: Film, x: number, y: number): number {
	const { width, height, light, normal } = film;
	const o = (y * width + x) * 3;
	let top = 0;
	for (let k = 0; k < 8; k++) {
		const px = x + KX[k];
		const py = y + KY[k];
		if (px < 0 || py < 0 || px >= width || py >= height) continue;
		const j = (py * width + px) * 3;
		const dot =
			normal[o] * normal[j] + normal[o + 1] * normal[j + 1] + normal[o + 2] * normal[j + 2];
		if (dot < 9000) continue;
		const luma = light[j] * 0.3 + light[j + 1] * 0.6 + light[j + 2] * 0.1;
		if (luma > top) top = luma;
	}
	return top;
}

const KX = [-1, 0, 1, -1, 1, -1, 0, 1];
const KY = [-1, -1, -1, 0, 0, 1, 1, 1];
const KW = [1, 2, 1, 2, 2, 1, 2, 1];

/** Настройки ореола — те же числа, что у BloomNode в конвейере движка. */
export interface BloomOptions {
	strength: number;
	radius: number;
	threshold: number;
}

/** Ореол светящегося: пять размытий вдвое меньшего размера каждое. Возвращает плоскость RGB. */
export function bloom(
	film: Film,
	options: BloomOptions,
): { data: Float32Array; width: number; height: number } {
	const width = Math.ceil(film.width / film.glowScale);
	const height = Math.ceil(film.height / film.glowScale);
	const base = new Float32Array(width * height * 3);
	for (let i = 0; i < base.length; i += 3) {
		const r = film.glow[i] / (1 + film.glow[i]);
		const g = film.glow[i + 1] / (1 + film.glow[i + 1]);
		const b = film.glow[i + 2] / (1 + film.glow[i + 2]);
		const luma = r * 0.2126 + g * 0.7152 + b * 0.0722;
		const t = Math.min(1, Math.max(0, (luma - options.threshold) / 0.01));
		const k = t * t * (3 - 2 * t);
		base[i] = r * k;
		base[i + 1] = g * k;
		base[i + 2] = b * k;
	}
	const out = new Float32Array(base.length);
	let level: Plane = { data: base, width, height };
	[1, 0.8, 0.6, 0.4, 0.2].forEach((factor, n) => {
		const blurred = blur(level, [6, 10, 14, 18, 22][n]);
		const weight = (factor + (1.2 - factor * 2) * options.radius) * options.strength;
		addScaled(out, width, height, blurred, weight);
		level = halve(blurred);
	});
	return { data: out, width, height };
}

interface Plane {
	data: Float32Array;
	width: number;
	height: number;
}

function blur(p: Plane, radius: number): Plane {
	const sigma = radius / 3;
	const kernel = Array.from({ length: radius }, (_, i) =>
		Math.exp((-0.5 * i * i) / (sigma * sigma)),
	);
	const total = kernel.reduce((n, k, i) => n + (i === 0 ? k : k * 2), 0);
	const pass = (src: Float32Array, dx: number, dy: number): Float32Array => {
		const dst = new Float32Array(src.length);
		for (let y = 0; y < p.height; y++)
			for (let x = 0; x < p.width; x++) {
				const o = (y * p.width + x) * 3;
				for (let i = 1 - radius; i < radius; i++) {
					const sx = Math.min(p.width - 1, Math.max(0, x + i * dx));
					const sy = Math.min(p.height - 1, Math.max(0, y + i * dy));
					const w = kernel[Math.abs(i)] / total;
					const s = (sy * p.width + sx) * 3;
					dst[o] += src[s] * w;
					dst[o + 1] += src[s + 1] * w;
					dst[o + 2] += src[s + 2] * w;
				}
			}
		return dst;
	};
	return { data: pass(pass(p.data, 1, 0), 0, 1), width: p.width, height: p.height };
}

function halve(p: Plane): Plane {
	const width = Math.max(1, Math.ceil(p.width / 2));
	const height = Math.max(1, Math.ceil(p.height / 2));
	const data = new Float32Array(width * height * 3);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++)
			for (let c = 0; c < 3; c++) {
				const x1 = Math.min(p.width - 1, x * 2 + 1);
				const y1 = Math.min(p.height - 1, y * 2 + 1);
				const at = (i: number, j: number): number => p.data[(j * p.width + i) * 3 + c];
				data[(y * width + x) * 3 + c] =
					(at(x * 2, y * 2) + at(x1, y * 2) + at(x * 2, y1) + at(x1, y1)) / 4;
			}
	return { data, width, height };
}

/** Билинейная выборка плоскости в точке 0..1. */
function bilinear(p: Plane, u: number, v: number, c: number): number {
	const x = Math.min(p.width - 1, Math.max(0, u * p.width - 0.5));
	const y = Math.min(p.height - 1, Math.max(0, v * p.height - 0.5));
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	const x1 = Math.min(p.width - 1, x0 + 1);
	const y1 = Math.min(p.height - 1, y0 + 1);
	const fx = x - x0;
	const fy = y - y0;
	const at = (i: number, j: number): number => p.data[(j * p.width + i) * 3 + c];
	return (
		(at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) +
		(at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy
	);
}

function addScaled(
	out: Float32Array,
	width: number,
	height: number,
	p: Plane,
	weight: number,
): void {
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++)
			for (let c = 0; c < 3; c++)
				out[(y * width + x) * 3 + c] +=
					bilinear(p, (x + 0.5) / width, (y + 0.5) / height, c) * weight;
}

export interface GradeOptions {
	exposure: number;
	sun: readonly [number, number, number];
	vibrance: number;
	shadowTint: readonly [number, number, number];
	vignette: number;
}

/** Линейное → sRGB по таблице: степень на каждый пиксель 4K слишком дорога. */
const GAMMA = ((): Float32Array => {
	const out = new Float32Array(4097);
	for (let i = 0; i <= 4096; i++) {
		// Шкала квадратичная: в тенях точек больше.
		const v = (i / 4096) ** 2;
		out[i] = v <= srgbToLinear(0.04045) ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
	}
	return out;
})();

function encode(v: number): number {
	const x = Math.sqrt(Math.min(1, Math.max(0, v))) * 4096;
	const i = Math.min(4095, Math.floor(x));
	return GAMMA[i] + (GAMMA[i + 1] - GAMMA[i]) * (x - i);
}

const fit = (v: number): number =>
	(v * (v + 0.0245786) - 0.000090537) / (v * (v * 0.983729 + 0.432951) + 0.238081);

/** Собирает строки кадра: свет × цвет + остальное + ореол → ACES → цветокоррекция → RGBA8. */
export function developRows(
	film: Film,
	glow: Plane,
	options: GradeOptions,
	out: Uint8Array | Uint8ClampedArray,
	from: number,
	to: number,
): void {
	const { width, height } = film;
	const light = DENOISE_PASSES % 2 === 0 ? film.light : film.scratch;
	const air = DENOISE_PASSES % 2 === 0 ? film.shafts : film.scratchShafts;
	const k = options.exposure / 0.6;
	for (let y = from; y < to; y++) {
		for (let x = 0; x < width; x++) {
			const i = y * width + x;
			const i3 = i * 3;
			const u = (x + 0.5) / width;
			const v = (y + 0.5) / height;
			const beam = air[i];
			const r =
				(light[i3] * film.albedo[i3] +
					film.rest[i3] +
					beam * options.sun[0] +
					bilinear(glow, u, v, 0)) *
				k;
			const g =
				(light[i3 + 1] * film.albedo[i3 + 1] +
					film.rest[i3 + 1] +
					beam * options.sun[1] +
					bilinear(glow, u, v, 1)) *
				k;
			const b =
				(light[i3 + 2] * film.albedo[i3 + 2] +
					film.rest[i3 + 2] +
					beam * options.sun[2] +
					bilinear(glow, u, v, 2)) *
				k;
			const a0 = fit(0.59719 * r + 0.35458 * g + 0.04823 * b);
			const a1 = fit(0.076 * r + 0.90834 * g + 0.01566 * b);
			const a2 = fit(0.0284 * r + 0.13383 * g + 0.83777 * b);
			let cr = encode(1.60475 * a0 - 0.53108 * a1 - 0.07367 * a2);
			let cg = encode(-0.10208 * a0 + 1.10813 * a1 - 0.00605 * a2);
			let cb = encode(-0.00327 * a0 - 0.07276 * a1 + 1.07602 * a2);

			const max = Math.max(cr, cg, cb);
			const amount = (max - (cr + cg + cb) / 3) * -3 * options.vibrance;
			cr = Math.max(0, cr + (max - cr) * amount);
			cg = Math.max(0, cg + (max - cg) * amount);
			cb = Math.max(0, cb + (max - cb) * amount);
			const dark = Math.max(0, 1 - (cr * 0.2126 + cg * 0.7152 + cb * 0.0722)) ** 3;
			const edge = Math.min(1, Math.max(0, (Math.hypot(u - 0.5, v - 0.5) - 0.35) / 0.5));
			const vignette = (1 - edge * edge * (3 - 2 * edge) * options.vignette) * 255;
			// Дизеринг в пол-ступени: на градиенте неба не видно полос.
			const dither = ((x * 0.06711056 + y * 0.00583715) * 52.9829189) % 1;
			const o = i * 4;
			out[o] = Math.min(255, (cr + options.shadowTint[0] * dark) * vignette + dither);
			out[o + 1] = Math.min(255, (cg + options.shadowTint[1] * dark) * vignette + dither);
			out[o + 2] = Math.min(255, (cb + options.shadowTint[2] * dark) * vignette + dither);
			out[o + 3] = 255;
		}
	}
}
