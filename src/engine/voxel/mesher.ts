import type { Vec3 } from '../types.ts';
import { gather } from './clusters.ts';
import { CHUNK, KIND_SOLID, KIND_TAKEN, padIndex } from './constants.ts';
import type { PaletteLUT } from './palette.ts';

/**
 * Грани слоя, по два u32 на прямоугольник (8 байт вместо 216 у обычных вершин). Вершины
 * разворачивает шейдер (`render/quads.ts`), цвет и свойства он берёт из палитры.
 *
 * - слово 0: x (11 бит) · y (11) · ширина − 1 (5) · высота − 1 (5);
 * - слово 1: z (11) · грань (3: ось × 2 + (нормаль > 0)) · материал (8) · AO углов (4 × 2).
 *
 * (x, y, z) — угол с наименьшими координатами в плоскости грани; ширина — вдоль оси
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
 * Greedy meshing чанка 32³ с рамкой 34³.
 * Для каждой оси d и направления dir строим маску видимых граней слоя,
 * затем жадно сливаем одинаковые (материал + AO) клетки в прямоугольники.
 */
export function meshChunk(padded: Uint8Array, lut: PaletteLUT, origin: Vec3): ChunkMesh {
	const kinds = lut.kinds;
	const builders: Record<number, QuadBuilder> = {
		1: new QuadBuilder(),
		2: new QuadBuilder(),
		3: new QuadBuilder(),
	};
	const mask = new Int32Array(CHUNK * CHUNK);
	const p: Vec3 = [0, 0, 0];
	const q: Vec3 = [0, 0, 0];
	const t: Vec3 = [0, 0, 0];

	const solidAt = (u: number, v: number, du: number, dv: number): number => {
		t[0] = q[0];
		t[1] = q[1];
		t[2] = q[2];
		t[u] += du;
		t[v] += dv;
		return kinds[padded[padIndex(t[0], t[1], t[2])]] === KIND_SOLID ? 1 : 0;
	};

	for (let d = 0; d < 3; d++) {
		const u = (d + 1) % 3;
		const v = (d + 2) % 3;
		for (const dir of [1, -1]) {
			for (let i = 0; i < CHUNK; i++) {
				// 1. Маска видимых граней слоя i.
				for (let b = 0; b < CHUNK; b++) {
					for (let a = 0; a < CHUNK; a++) {
						p[d] = i;
						p[u] = a;
						p[v] = b;
						const A = padded[padIndex(p[0], p[1], p[2])];
						let key = 0;
						if (A !== 0 && kinds[A] !== KIND_TAKEN) {
							q[0] = p[0];
							q[1] = p[1];
							q[2] = p[2];
							q[d] += dir;
							const B = padded[padIndex(q[0], q[1], q[2])];
							const visible =
								B === 0 || (kinds[B] < KIND_TAKEN && kinds[B] !== KIND_SOLID && B !== A);
							if (visible) {
								const su0 = solidAt(u, v, -1, 0);
								const su1 = solidAt(u, v, 1, 0);
								const sv0 = solidAt(u, v, 0, -1);
								const sv1 = solidAt(u, v, 0, 1);
								const c0 = vertexAO(su0, sv0, solidAt(u, v, -1, -1));
								const c1 = vertexAO(su1, sv0, solidAt(u, v, 1, -1));
								const c2 = vertexAO(su1, sv1, solidAt(u, v, 1, 1));
								const c3 = vertexAO(su0, sv1, solidAt(u, v, -1, 1));
								key = A | ((c0 | (c1 << 2) | (c2 << 4) | (c3 << 6)) << 8);
							}
						}
						mask[a + b * CHUNK] = key;
					}
				}

				// 2. Жадное слияние прямоугольников.
				for (let b = 0; b < CHUNK; b++) {
					for (let a = 0; a < CHUNK;) {
						const key = mask[a + b * CHUNK];
						if (key === 0) {
							a++;
							continue;
						}
						let w = 1;
						while (a + w < CHUNK && mask[a + w + b * CHUNK] === key) w++;
						let h = 1;
						grow: while (b + h < CHUNK) {
							for (let x = 0; x < w; x++) {
								if (mask[a + x + (b + h) * CHUNK] !== key) break grow;
							}
							h++;
						}

						const material = key & 255;
						p[d] = origin[d] + i + (dir > 0 ? 1 : 0);
						p[u] = origin[u] + a;
						p[v] = origin[v] + b;
						const face = d * 2 + (dir > 0 ? 1 : 0);
						builders[kinds[material]].push(
							(p[0] | (p[1] << 11) | ((w - 1) << 22) | ((h - 1) << 27)) >>> 0,
							(p[2] | (face << 11) | (material << 14) | ((key >> 8) << 22)) >>> 0,
						);

						for (let y = 0; y < h; y++) {
							for (let x = 0; x < w; x++) mask[a + x + (b + y) * CHUNK] = 0;
						}
						a += w;
					}
				}
			}
		}
	}

	const opaque = builders[1].build();
	if (opaque) gather(opaque);
	return { opaque, water: builders[2].build(), glass: builders[3].build() };
}

/** Буферы меша для передачи из воркера без копирования. */
export function meshTransferables(mesh: ChunkMesh): ArrayBuffer[] {
	return [mesh.opaque, mesh.water, mesh.glass]
		.filter((data) => data !== null)
		.map((data) => data.buffer as ArrayBuffer);
}
