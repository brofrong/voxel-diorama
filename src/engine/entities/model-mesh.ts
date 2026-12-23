import type { VoxelModelData } from '../types.ts';
import { CHUNK } from '../voxel/constants.ts';
import { type ChunkMesh, meshChunk, type QuadData } from '../voxel/mesher.ts';
import { buildPaletteLUT } from '../voxel/palette.ts';
import { VoxelWorld } from '../voxel/world.ts';

/**
 * Мешит модель сущности тем же greedy-мешером, что и мир. Координаты — в вокселях модели,
 * поэтому куски по 32³ склеиваем: одна модель — один вызов отрисовки на слой, а не до восьми.
 */
export function meshModel(model: VoxelModelData): ChunkMesh {
	const [sx, sy, sz] = model.size;
	const world = new VoxelWorld([sx, sy, sz]);
	for (let z = 0; z < sz; z++) {
		for (let y = 0; y < sy; y++) {
			for (let x = 0; x < sx; x++) {
				const v = model.data[x + sx * (y + sy * z)];
				if (v !== 0) world.set(x, y, z, v);
			}
		}
	}
	const lut = buildPaletteLUT(model.materials);
	const chunks = [...world.chunks.values()].map(({ coord }) =>
		meshChunk(world.extractPadded(coord[0], coord[1], coord[2]), lut, [
			coord[0] * CHUNK,
			coord[1] * CHUNK,
			coord[2] * CHUNK,
		]),
	);
	return {
		opaque: concat(chunks.map((c) => c.opaque)),
		water: concat(chunks.map((c) => c.water)),
		glass: concat(chunks.map((c) => c.glass)),
	};
}

function concat(parts: Array<QuadData | null>): QuadData | null {
	const filled = parts.filter((p) => p !== null);
	if (filled.length <= 1) return filled[0] ?? null;
	const out = new Uint32Array(filled.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const part of filled) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}
