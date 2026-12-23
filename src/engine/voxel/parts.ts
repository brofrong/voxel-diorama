import { buildClusters, type Clusters } from './clusters.ts';
import type { ChunkMesh, QuadData } from './mesher.ts';

export const LAYERS = ['opaque', 'water', 'glass'] as const;
export type VoxelLayer = (typeof LAYERS)[number];

/** Больше граней в одном меше не бывает: на столько рассчитан общий индексный буфер. */
export const QUADS_PER_MESH = 65536;

/**
 * Меши мельче не режем: лишний вызов отрисовки дороже, чем их отвёрнутые грани. Порог подобран
 * замерами: ниже — растёт работа процессора, выше — работа видеокарты.
 */
const SPLIT_QUADS = 15_000;

/** Грани одного направления: `face` — ось × 2 + (нормаль > 0), −1 — все направления сразу. */
export interface FaceSet {
	face: number;
	/** Крайняя плоскость навстречу нормали: камера за ней не видит ни одной грани набора. */
	plane: number;
	quads: QuadData;
}

/** Всё для одного меша, что можно посчитать без видеокарты: в воркере. */
export interface MeshPart extends FaceSet {
	layer: VoxelLayer;
	/** Пучки граней для растеризатора; у воды и стекла их нет. */
	clusters: Clusters | null;
	/** Охватывающая сфера: центр и радиус в вокселях меша. */
	sphere: [number, number, number, number];
}

/** Делит грани по шести направлениям: отвёрнутые от камеры не дойдут даже до видеокарты. */
export function splitFaces(quads: QuadData, least = SPLIT_QUADS): FaceSet[] {
	if (quads.length / 2 < least) return [{ face: -1, plane: 0, quads }];
	const counts = [0, 0, 0, 0, 0, 0];
	for (let i = 1; i < quads.length; i += 2) counts[(quads[i] >>> 11) & 7]++;
	const sets: FaceSet[] = counts.map((n, face) => ({
		face,
		plane: face & 1 ? Infinity : -Infinity,
		quads: new Uint32Array(n * 2),
	}));
	const at = [0, 0, 0, 0, 0, 0];
	for (let i = 0; i < quads.length; i += 2) {
		const a = quads[i];
		const b = quads[i + 1];
		const face = (b >>> 11) & 7;
		const set = sets[face];
		set.quads[at[face]++] = a;
		set.quads[at[face]++] = b;
		const plane = face < 2 ? a & 2047 : face < 4 ? (a >>> 11) & 2047 : b & 2047;
		set.plane = face & 1 ? Math.min(set.plane, plane) : Math.max(set.plane, plane);
	}
	return sets.filter((set) => set.quads.length > 0);
}

function sphereOf(quads: QuadData): MeshPart['sphere'] {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	const far = [0, 0, 0];
	for (let i = 0; i < quads.length; i += 2) {
		const a = quads[i];
		const b = quads[i + 1];
		const d = ((b >>> 11) & 7) >> 1;
		far[0] = a & 2047;
		far[1] = (a >>> 11) & 2047;
		far[2] = b & 2047;
		for (let k = 0; k < 3; k++) if (far[k] < min[k]) min[k] = far[k];
		far[(d + 1) % 3] += ((a >>> 22) & 31) + 1;
		far[(d + 2) % 3] += ((a >>> 27) & 31) + 1;
		for (let k = 0; k < 3; k++) if (far[k] > max[k]) max[k] = far[k];
	}
	return [
		(min[0] + max[0]) / 2,
		(min[1] + max[1]) / 2,
		(min[2] + max[2]) / 2,
		Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2,
	];
}

/** Режет слои на меши по направлениям. Воду и стекло не режем: их мало. */
export function meshParts(mesh: ChunkMesh): MeshPart[] {
	return LAYERS.flatMap((layer) => {
		const all = mesh[layer];
		if (!all) return [];
		const solid = layer === 'opaque';
		return splitFaces(all, solid ? undefined : Infinity).flatMap(({ face, plane, quads }) => {
			const parts: MeshPart[] = [];
			for (let at = 0; at < quads.length; at += QUADS_PER_MESH * 2) {
				const piece = quads.subarray(at, at + QUADS_PER_MESH * 2);
				const clusters = solid ? buildClusters(piece) : null;
				parts.push({ layer, face, plane, quads: piece, clusters, sphere: sphereOf(piece) });
			}
			return parts;
		});
	});
}

/** Склеивает куски одного меша послойно. */
export function joinMeshes(meshes: readonly ChunkMesh[]): ChunkMesh {
	const join = (layer: VoxelLayer): QuadData | null => {
		const parts = meshes.map((m) => m[layer]).filter((quads) => quads !== null);
		if (parts.length <= 1) return parts[0] ?? null;
		const out = new Uint32Array(parts.reduce((n, p) => n + p.length, 0));
		let at = 0;
		for (const part of parts) {
			out.set(part, at);
			at += part.length;
		}
		return out;
	};
	return { opaque: join('opaque'), water: join('water'), glass: join('glass') };
}
