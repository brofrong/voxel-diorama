import type { VoxelLayer, VoxelMaterial } from './render/materials.ts';
import type { QuadStore } from './render/quad-store.ts';
import { VoxelBody, type VoxelGroup, voxelParts } from './render/voxel-group.ts';
import type { Vec3 } from './types.ts';
import { CHUNK, DETAIL, KIND_SOLID, KIND_TAKEN, padIndex } from './voxel/constants.ts';
import type { MesherPool } from './voxel/mesher-pool.ts';
import type { QuadData } from './voxel/mesher.ts';
import { TAKEN } from './voxel/palette.ts';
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
 * Отмечает в чанке мелкой сетки места, занятые непрозрачными вокселями мира: грани мелочи,
 * прижатые к стене или утопленные в землю, никто не увидит (у травы и лепнины их до четверти).
 */
export function markTaken(
	padded: Uint8Array,
	origin: Vec3,
	big: VoxelWorld,
	kinds: Uint8Array,
): void {
	if (kinds[TAKEN] !== KIND_TAKEN) return;
	const low = origin.map((o) => Math.floor((o - 1) / DETAIL));
	const high = origin.map((o) => Math.floor((o + CHUNK) / DETAIL));
	const span = (cell: number, axis: number): [number, number] => [
		Math.max(-1, cell * DETAIL - origin[axis]),
		Math.min(CHUNK, cell * DETAIL + DETAIL - 1 - origin[axis]),
	];
	for (let cz = low[2]; cz <= high[2]; cz++)
		for (let cy = low[1]; cy <= high[1]; cy++)
			for (let cx = low[0]; cx <= high[0]; cx++) {
				if (kinds[big.get(cx, cy, cz)] !== KIND_SOLID) continue;
				const [x0, x1] = span(cx, 0);
				const [y0, y1] = span(cy, 1);
				const [z0, z1] = span(cz, 2);
				for (let z = z0; z <= z1; z++)
					for (let y = y0; y <= y1; y++)
						for (let x = x0; x <= x1; x++) {
							const i = padIndex(x, y, z);
							if (padded[i] === 0) padded[i] = TAKEN;
						}
			}
}

/**
 * Мешит мир и добавляет меши в group по мере готовности. `around` — это сетка мелких
 * деталей, а вокруг неё — мир.
 */
export async function meshWorld(
	world: VoxelWorld,
	pool: MesherPool,
	group: VoxelGroup,
	materials: Record<VoxelLayer, VoxelMaterial>,
	store: QuadStore,
	onProgress?: (fraction: number) => void,
	/** Мир, внутри которого лежит мелкая сетка. */
	around?: VoxelWorld,
): Promise<void> {
	const scale = around ? 1 / DETAIL : 1;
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
					const origin: Vec3 = [c[0] * CHUNK, c[1] * CHUNK, c[2] * CHUNK];
					const padded = world.extractPadded(c[0], c[1], c[2]);
					if (around) markTaken(padded, origin, around, pool.kinds);
					const mesh = await pool.mesh(padded, origin);
					done++;
					onProgress?.(done / total);
					return mesh;
				}),
			);
			const parts = LAYERS.flatMap((layer) => {
				const quads = meshes.map((m) => m[layer]).filter((q) => q !== null);
				return quads.length > 0 ? voxelParts(store, concat(quads), layer, 0, scale) : [];
			});
			const body = new VoxelBody(parts, materials, true);
			for (const mesh of body.meshes) {
				mesh.scale.setScalar(scale);
				mesh.updateMatrix();
				mesh.matrixAutoUpdate = false;
				group.add(mesh);
			}
			group.addBody(body);
		}),
	);
}
