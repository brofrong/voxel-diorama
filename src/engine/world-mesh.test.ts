import { expect, test } from 'bun:test';

import { VoxelWorld } from './voxel/world.ts';
import { regions } from './world-mesh.ts';

test('regions: меш мелких деталей занимает столько же места, сколько меш мира', () => {
	// 128 вокселей мира = 4 чанка по оси; тот же объём в мелких вокселях — 16 чанков.
	const fill = (side: number): VoxelWorld => {
		const world = new VoxelWorld([side, 32, side]);
		for (let z = 0; z < side; z += 32) for (let x = 0; x < side; x += 32) world.set(x, 0, z, 1);
		return world;
	};
	expect(regions(fill(128))).toHaveLength(4);
	const detail = regions(fill(512), 1 / 4);
	expect(detail).toHaveLength(4);
	expect(detail.flat()).toHaveLength(256);
});
