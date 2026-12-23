import type { Vec3 } from '../types.ts';
import { gather } from './clusters.ts';
import { CHUNK, KIND_SOLID, KIND_TAKEN, KIND_WATER, PAD, PAD_VOLUME } from './constants.ts';
import type { PaletteLUT } from './palette.ts';

/**
 * Грани слоя, по два u32 на прямоугольник (8 байт вместо 216 у обычных вершин). Вершины
 * разворачивает шейдер (`render/quads.ts`), цвет и свойства он берёт из палитры.
 *
 * - слово 0: x (11 бит) · y (11) · ширина − 1 (5) · высота − 1 (5);
 * - слово 1: z (11) · грань (3: ось × 2 + (нормаль > 0)) · материал (8) · AO углов (4 × 2).
 *
 * (x, y, z) — угол с наименьшими координатами в плоскости грани, от начала меша; ширина — вдоль оси
 * (d + 1) % 3, высота — вдоль (d + 2) % 3.
 */
export type QuadData = Uint32Array;

export interface ChunkMesh {
	opaque: QuadData | null;
	water: QuadData | null;
	glass: QuadData | null;
}

/** Яркость вершины по уровню AO (0 — сильнее всего закрыта соседями, 3 — открыта). */
export const AO_CURVE = [0.45, 0.65, 0.82, 1] as const;

export const quadCount = (quads: QuadData | null): number => (quads ? quads.length / 2 : 0);

export interface Quad {
	/** Углы в порядке обхода против часовой, если смотреть снаружи. */
	corners: Vec3[];
	normal: Vec3;
	material: number;
	/** Уровень AO 0..3 для каждого угла. */
	ao: number[];
}

/** Распаковывает прямоугольник — то же, что делает вершинный шейдер. */
export function unpackQuad(quads: QuadData, index: number): Quad {
	const a = quads[index * 2];
	const b = quads[index * 2 + 1];
	const at: Vec3 = [a & 2047, (a >>> 11) & 2047, b & 2047];
	const w = ((a >>> 22) & 31) + 1;
	const h = ((a >>> 27) & 31) + 1;
	const face = (b >>> 11) & 7;
	const d = face >> 1;
	const positive = (face & 1) === 1;
	const levels = (b >>> 22) & 255;
	const normal: Vec3 = [0, 0, 0];
	normal[d] = positive ? 1 : -1;
	const corners: Vec3[] = [];
	const ao: number[] = [];
	for (let j = 0; j < 4; j++) {
		const c = positive ? j : (4 - j) & 3;
		const p: Vec3 = [at[0], at[1], at[2]];
		if (c === 1 || c === 2) p[(d + 1) % 3] += w;
		if (c >= 2) p[(d + 2) % 3] += h;
		corners.push(p);
		ao.push((levels >> (2 * c)) & 3);
	}
	return { corners, normal, material: (b >>> 14) & 255, ao };
}

/** Растущий буфер u32: без промежуточных массивов чисел. */
class QuadBuilder {
	private data = new Uint32Array(1024);
	private length = 0;

	push(a: number, b: number): void {
		if (this.length + 2 > this.data.length) {
			const next = new Uint32Array(this.data.length * 2);
			next.set(this.data);
			this.data = next;
		}
		this.data[this.length] = a;
		this.data[this.length + 1] = b;
		this.length += 2;
	}

	build(): QuadData | null {
		return this.length === 0 ? null : this.data.slice(0, this.length);
	}
}

const vertexAO = (side1: number, side2: number, corner: number): number =>
	side1 && side2 ? 0 : 3 - (side1 + side2 + corner);

/**
 * AO четырёх углов грани по восьми соседям перед ней. Биты номера: 0 — u−, 1 — u+, 2 — v−,
 * 3 — v+, 4 — u−v−, 5 — u+v−, 6 — u+v+, 7 — u−v+.
 */
const AO_OF = ((): Uint8Array => {
	const out = new Uint8Array(256);
	for (let n = 0; n < 256; n++) {
		const bit = (i: number): number => (n >> i) & 1;
		out[n] =
			vertexAO(bit(0), bit(2), bit(4)) |
			(vertexAO(bit(1), bit(2), bit(5)) << 2) |
			(vertexAO(bit(1), bit(3), bit(6)) << 4) |
			(vertexAO(bit(0), bit(3), bit(7)) << 6);
	}
	return out;
})();

/** Шаг по каждой оси в чанке с рамкой. */
const STRIDE = [1, PAD, PAD * PAD] as const;

/** Рядов вокселей в чанке с рамкой вдоль одной оси. */
const ROWS = PAD * PAD;

/**
 * Greedy meshing чанка 32³ с рамкой 34³.
 * Для каждой оси d и направления dir строим маску видимых граней слоя,
 * затем жадно сливаем одинаковые (материал + AO) клетки в прямоугольники.
 *
 * Горячий код: вызывается тысячи раз на мир. Ряды вокселей — это биты одного числа, поэтому
 * пустота и закрытые соседями воксели отсеиваются сразу по 32.
 */
export function meshChunk(padded: Uint8Array, lut: PaletteLUT, origin: Vec3): ChunkMesh {
	const kinds = lut.kinds;
	const opaque = new QuadBuilder();
	const water = new QuadBuilder();
	const glass = new QuadBuilder();
	/** Что видно в клетках слоя; какие из клеток заняты, помнит `open`. */
	const mask = new Int32Array(CHUNK * CHUNK);
	const open = new Int32Array(CHUNK);
	const solid = new Uint8Array(PAD_VOLUME);
	// По набору рядов вдоль каждой оси. Ряд вдоль u: номер — место по d (быстрее) и по v.
	const filled = new Int32Array(ROWS * 3);
	const closed = new Int32Array(ROWS * 3);
	for (let z = 0, i = 0; z < PAD; z++)
		for (let y = 0; y < PAD; y++)
			for (let x = 0; x < PAD; x++, i++) {
				const id = padded[i];
				if (id === 0) continue;
				const kind = kinds[id];
				const wall = kind === KIND_SOLID;
				if (wall) solid[i] = 1;
				// Сдвиг берёт номер бита по модулю 32, поэтому рамку вдоль ряда пропускаем явно.
				if (y > 0 && y <= CHUNK) {
					const row = x + PAD * z;
					if (kind !== KIND_TAKEN) filled[row] |= 1 << (y - 1);
					if (wall || kind === KIND_TAKEN) closed[row] |= 1 << (y - 1);
				}
				if (z > 0 && z <= CHUNK) {
					const row = ROWS + y + PAD * x;
					if (kind !== KIND_TAKEN) filled[row] |= 1 << (z - 1);
					if (wall || kind === KIND_TAKEN) closed[row] |= 1 << (z - 1);
				}
				if (x > 0 && x <= CHUNK) {
					const row = ROWS * 2 + z + PAD * y;
					if (kind !== KIND_TAKEN) filled[row] |= 1 << (x - 1);
					if (wall || kind === KIND_TAKEN) closed[row] |= 1 << (x - 1);
				}
			}
	const first = STRIDE[0] + STRIDE[1] + STRIDE[2];

	for (let d = 0; d < 3; d++) {
		const u = (d + 1) % 3;
		const v = (d + 2) % 3;
		const sd = STRIDE[d];
		const su = STRIDE[u];
		const sv = STRIDE[v];
		for (let dir = 1; dir >= -1; dir -= 2) {
			const face = d * 2 + (dir > 0 ? 1 : 0);
			const ahead = dir * sd;
			for (let i = 0; i < CHUNK; i++) {
				// 1. Маска видимых граней слоя i.
				let any = 0;
				for (let b = 0; b < CHUNK; b++) {
					const row = d * ROWS + i + 1 + PAD * (b + 1);
					let left = filled[row] & ~closed[row + dir];
					let seen = left;
					const start = first + i * sd + b * sv;
					while (left !== 0) {
						const bit = left & -left;
						left ^= bit;
						const a = 31 - Math.clz32(bit);
						const at = start + a * su;
						const A = padded[at];
						const q = at + ahead;
						// Между двумя вокселями одной воды или стекла границы нет.
						if (padded[q] === A) {
							seen ^= bit;
							continue;
						}
						const around =
							solid[q - su] |
							(solid[q + su] << 1) |
							(solid[q - sv] << 2) |
							(solid[q + sv] << 3) |
							(solid[q - su - sv] << 4) |
							(solid[q + su - sv] << 5) |
							(solid[q + su + sv] << 6) |
							(solid[q - su + sv] << 7);
						mask[a + b * CHUNK] = A | (AO_OF[around] << 8);
					}
					open[b] = seen;
					any |= seen;
				}
				if (any === 0) continue;

				// 2. Жадное слияние прямоугольников.
				const plane = origin[d] + i + (dir > 0 ? 1 : 0);
				for (let b = 0; b < CHUNK; b++) {
					const row = b * CHUNK;
					while (open[b] !== 0) {
						const a = 31 - Math.clz32(open[b] & -open[b]);
						const key = mask[row + a];
						let w = 1;
						while (a + w < CHUNK && (open[b] >>> (a + w)) & 1 && mask[row + a + w] === key) w++;
						const span = (w === CHUNK ? -1 : (1 << w) - 1) << a;
						let h = 1;
						grow: while (b + h < CHUNK && (open[b + h] & span) === span) {
							const next = row + h * CHUNK + a;
							for (let x = 0; x < w; x++) if (mask[next + x] !== key) break grow;
							h++;
						}
						for (let y = 0; y < h; y++) open[b + y] &= ~span;

						const material = key & 255;
						const pu = origin[u] + a;
						const pv = origin[v] + b;
						const px = d === 0 ? plane : u === 0 ? pu : pv;
						const py = d === 1 ? plane : u === 1 ? pu : pv;
						const pz = d === 2 ? plane : u === 2 ? pu : pv;
						const kind = kinds[material];
						(kind === KIND_SOLID ? opaque : kind === KIND_WATER ? water : glass).push(
							(px | (py << 11) | ((w - 1) << 22) | ((h - 1) << 27)) >>> 0,
							(pz | (face << 11) | (material << 14) | ((key >> 8) << 22)) >>> 0,
						);
					}
				}
			}
		}
	}

	const quads = opaque.build();
	if (quads) gather(quads);
	return { opaque: quads, water: water.build(), glass: glass.build() };
}
