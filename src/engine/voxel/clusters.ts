import type { QuadData } from './mesher.ts';

/** Граней в пучке: столько же четырёхугольников в общей геометрии растеризатора. */
export const CLUSTER_QUADS = 32;

/** С этого размера пучок не тянем в соседний чанк: он стал бы рыхлым и хуже отсекался. */
const FULL_ENOUGH = 12;

/** Сторона ячейки, внутри которой порядок граней неважен. */
const CELL_SHIFT = 2;

/**
 * Пучки соседних граней одного направления: видеокарта сама решает, какие из них видны
 * (см. `raster.ts`).
 */
export interface Clusters {
	readonly count: number;
	/** Граней во всех пучках. */
	readonly quads: number;
	/** По два числа: номер первой грани и количество | направление << 8. */
	readonly spans: Uint32Array;
	/** По шесть чисел: наименьший и наибольший углы в вокселях меша. */
	readonly boxes: Float32Array;
}

/** Больше граней в одном чанке или модели не бывает. */
const ORDER = 2 ** 20;

/** Биты числа через два: чередуя три таких, получаем порядок Мортона. */
function spread(v: number): number {
	let x = v & 511;
	x = (x | (x << 16)) & 0x030000ff;
	x = (x | (x << 8)) & 0x0300f00f;
	x = (x | (x << 4)) & 0x030c30c3;
	return (x | (x << 2)) & 0x09249249;
}

/**
 * Переставляет грани на месте: сначала по направлению, внутри него — соседи к соседям. Чем теснее
 * пучки, тем больше их прячется за стенами целиком.
 */
export function gather(quads: QuadData): void {
	const count = quads.length / 2;
	// Ключ ячейки в старших битах, номер грани — в младших: сортировка типизированного массива
	// чисел на порядок быстрее, чем функцией сравнения.
	const keys = new Float64Array(count);
	for (let i = 0; i < count; i++) {
		const a = quads[i * 2];
		const x = (a & 2047) >> CELL_SHIFT;
		const y = ((a >>> 11) & 2047) >> CELL_SHIFT;
		const b = quads[i * 2 + 1];
		const z = (b & 2047) >> CELL_SHIFT;
		const cell = spread(x) | (spread(y) << 1) | (spread(z) << 2);
		keys[i] = (((b >>> 11) & 7) * 0x8000000 + cell) * ORDER + i;
	}
	keys.sort();
	const source = quads.slice();
	for (let i = 0; i < count; i++) {
		const from = keys[i] % ORDER;
		quads[i * 2] = source[from * 2];
		quads[i * 2 + 1] = source[from * 2 + 1];
	}
}

/** Режет список граней на пучки. Грани одного направления должны идти подряд. */
export function buildClusters(quads: QuadData): Clusters {
	const total = quads.length / 2;
	const spans: number[] = [];
	const boxes: number[] = [];
	const min = [0, 0, 0];
	const max = [0, 0, 0];
	let from = 0;
	let face = -1;
	let place = -1;
	const close = (to: number): void => {
		if (to === from) return;
		spans.push(from, (to - from) | (face << 8));
		boxes.push(...min, ...max);
		from = to;
	};
	for (let i = 0; i < total; i++) {
		const a = quads[i * 2];
		const b = quads[i * 2 + 1];
		const p = [a & 2047, (a >>> 11) & 2047, b & 2047];
		const side = (b >>> 11) & 7;
		const chunk = (p[0] >> 5) | ((p[1] >> 5) << 6) | ((p[2] >> 5) << 12);
		const size = i - from;
		if (side !== face || size === CLUSTER_QUADS || (chunk !== place && size >= FULL_ENOUGH))
			close(i);
		if (from === i) {
			min.fill(Infinity);
			max.fill(-Infinity);
		}
		face = side;
		place = chunk;
		const axis = side >> 1;
		const far = [p[0], p[1], p[2]];
		far[(axis + 1) % 3] += ((a >>> 22) & 31) + 1;
		far[(axis + 2) % 3] += ((a >>> 27) & 31) + 1;
		for (let k = 0; k < 3; k++) {
			min[k] = Math.min(min[k], p[k]);
			max[k] = Math.max(max[k], far[k]);
		}
	}
	close(total);
	return {
		count: spans.length / 2,
		quads: total,
		spans: new Uint32Array(spans),
		boxes: new Float32Array(boxes),
	};
}
