import type { VoxelMaterial } from './render/materials.ts';
import type { QuadStore } from './render/quad-store.ts';
import { packPlace } from './render/quads.ts';
import { VoxelBody, type VoxelGroup, voxelParts } from './render/voxel-group.ts';
import type { Vec3 } from './types.ts';
import type { VoxelLayer } from './voxel/parts.ts';
import { REGION_SIZE, type RegionMesh } from './voxel/region.ts';

/** Ставит в группу поверхность куска мира. */
export function addRegion(
	{ start, bodies }: RegionMesh,
	group: VoxelGroup,
	materials: Record<VoxelLayer, VoxelMaterial>,
	store: QuadStore,
): void {
	const levels: Array<{ body: VoxelBody; scale: number }> = [];
	for (const { scale, level, parts } of bodies) {
		const place = packPlace(start.map((s) => s / scale) as Vec3);
		const body = new VoxelBody(
			voxelParts(store, parts, 0, scale, place),
			materials,
			true,
			level === 0,
		);
		for (const mesh of body.meshes) {
			mesh.scale.setScalar(scale);
			mesh.position.set(...start);
			mesh.updateMatrix();
			mesh.matrixAutoUpdate = false;
			group.add(mesh);
		}
		group.addBody(body);
		if (level > 0 || scale < 1) levels.push({ body, scale });
	}
	if (levels.length > 1) group.addLevels(start, REGION_SIZE, levels);
}
