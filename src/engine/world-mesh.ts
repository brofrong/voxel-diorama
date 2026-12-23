import { type Group, Mesh, type MeshStandardNodeMaterial } from 'three/webgpu';

import type { VoxelLayer } from './render/materials.ts';
import { quadGeometry } from './render/quads.ts';
import type { Vec3 } from './types.ts';
import { CHUNK } from './voxel/constants.ts';
import type { MesherPool } from './voxel/mesher-pool.ts';
import type { QuadData } from './voxel/mesher.ts';
import type { VoxelWorld } from './voxel/world.ts';

export const LAYERS = ['opaque', 'water', 'glass'] as const;

/**
 * Сторона одного меша в чанках мира: меньше вызовов отрисовки, но отсечение ещё работает.
 * У мелких деталей чанки вчетверо меньше, поэтому их в меш идёт вчетверо больше по каждой оси.
 */
const REGION = 2;

function concat(parts: readonly QuadData[]): QuadData {
	const out = new Uint32Array(parts.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

/** Группы соседних чанков, от центра мира к краям. */
export function regions(world: VoxelWorld, scale = 1): Vec3[][] {
	const region = REGION / scale;
	const cx = world.size[0] / 2 / CHUNK;
	const cz = world.size[2] / 2 / CHUNK;
	const map = new Map<string, Vec3[]>();
	for (const { coord } of world.chunks.values()) {
		const key = coord.map((c) => Math.floor(c / region)).join(',');
		const list = map.get(key);
		if (list) list.push(coord);
		else map.set(key, [coord]);
	}
	const distance = ([c]: Vec3[]): number => (c[0] + 0.5 - cx) ** 2 + (c[2] + 0.5 - cz) ** 2;
	return [...map.values()].sort((a, b) => distance(a) - distance(b));
}

/**
 * Мешит мир и добавляет меши в group по мере готовности. `scale` — размер вокселя: 1 у мира,
 * 1/DETAIL у мелких деталей.
 */
export async function meshWorld(
	world: VoxelWorld,
	pool: MesherPool,
	group: Group,
	materials: Record<VoxelLayer, MeshStandardNodeMaterial>,
	onProgress?: (fraction: number) => void,
	scale = 1,
): Promise<void> {
	const list = regions(world, scale);
	const total = world.chunks.size;
	if (total === 0) {
		onProgress?.(1);
		return;
	}
	let done = 0;
	onProgress?.(0);
	await Promise.all(
		list.map(async (coords) => {
			const meshes = await Promise.all(
				coords.map(async (c) => {
					const mesh = await pool.mesh(world.extractPadded(c[0], c[1], c[2]), [
						c[0] * CHUNK,
						c[1] * CHUNK,
						c[2] * CHUNK,
					]);
					done++;
					onProgress?.(done / total);
					return mesh;
				}),
			);
			for (const layer of LAYERS) {
				const parts = meshes.map((m) => m[layer]).filter((q) => q !== null);
				if (parts.length === 0) continue;
				const object = new Mesh(quadGeometry(concat(parts), 0, scale), materials[layer]);
				object.scale.setScalar(scale);
				object.castShadow = layer === 'opaque';
				object.receiveShadow = layer !== 'glass';
				group.add(object);
			}
		}),
	);
}
