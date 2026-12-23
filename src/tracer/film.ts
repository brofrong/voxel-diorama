/**
 * Плёнка: всё, что лучи накопили по пикселям. Свет поверхностей хранится отдельно от их цвета
 * (`light` × `albedo` + `rest`): шумит только свет, его и сглаживает denoise, а рисунок вокселей
 * остаётся резким.
 */
export interface Film {
	width: number;
	height: number;
	/** Небо, свечение, дымка, отражения. */
	rest: Float32Array;
	albedo: Float32Array;
	light: Float32Array;
	/** Дисперсия яркости среднего `light`. */
	variance: Float32Array;
	/** Нормаль первой поверхности. */
	normal: Int8Array;
	/** Глубина первой поверхности (0 — небо). */
	depth: Float32Array;
	/** Видимые лучи солнца в воздухе (множитель цвета солнца). */
	shafts: Float32Array;
	/** Свечение для ореола — в `glowScale` раз меньше кадра по каждой стороне. */
	glow: Float32Array;
	glowScale: number;
	/** Второй экземпляр света и дисперсии для проходов сглаживания. */
	scratch: Float32Array;
	scratchVariance: Float32Array;
	scratchShafts: Float32Array;
}

export const TILE = 64;

export const glowScaleFor = (width: number): number => {
	let scale = 2;
	while (width / scale > 1000 && scale < 8) scale *= 2;
	return scale;
};

/** Плёнка в одном буфере: так её можно целиком отдать потоку или разделить между всеми. */
export function createFilm(
	width: number,
	height: number,
	shared: boolean,
	glowScale = glowScaleFor(width),
): Film {
	const n = width * height;
	const glowCount = Math.ceil(width / glowScale) * Math.ceil(height / glowScale);
	const bytes = (n * 17 + glowCount * 3) * 4 + n * 3;
	const buffer = shared ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes);
	return filmOver(buffer, width, height, glowScale);
}

/** Плёнка поверх готового буфера (в рабочем потоке). */
export function filmOver(
	buffer: ArrayBufferLike,
	width: number,
	height: number,
	glowScale: number,
): Film {
	const n = width * height;
	const glowCount = Math.ceil(width / glowScale) * Math.ceil(height / glowScale);
	let at = 0;
	const take = (count: number): Float32Array => {
		const view = new Float32Array(buffer, at, count);
		at += count * 4;
		return view;
	};
	return {
		width,
		height,
		glowScale,
		rest: take(n * 3),
		albedo: take(n * 3),
		light: take(n * 3),
		variance: take(n),
		depth: take(n),
		shafts: take(n),
		scratch: take(n * 3),
		scratchVariance: take(n),
		scratchShafts: take(n),
		glow: take(glowCount * 3),
		normal: new Int8Array(buffer, at, n * 3),
	};
}

/** Переносит готовую плитку на общую плёнку. */
export function pasteTile(
	film: Film,
	tile: Film,
	x0: number,
	y0: number,
	w: number,
	h: number,
): void {
	for (let y = 0; y < h; y++) {
		const from = y * tile.width;
		const to = (y0 + y) * film.width + x0;
		for (const name of ['rest', 'albedo', 'light', 'normal'] as const)
			film[name].set(tile[name].subarray(from * 3, (from + w) * 3), to * 3);
		for (const name of ['variance', 'depth', 'shafts'] as const)
			film[name].set(tile[name].subarray(from, from + w), to);
	}
	const s = film.glowScale;
	const width = Math.ceil(film.width / s);
	const tileWidth = Math.ceil(tile.width / s);
	const gw = Math.ceil(w / s);
	for (let y = 0; y < Math.ceil(h / s); y++) {
		const from = y * tileWidth * 3;
		film.glow.set(tile.glow.subarray(from, from + gw * 3), ((y0 / s + y) * width + x0 / s) * 3);
	}
}
