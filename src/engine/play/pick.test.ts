import { expect, test } from 'bun:test';

import { VoxelWorld } from '../voxel/world.ts';
import { pickSphere, pickVoxel } from './pick.ts';

test('pickVoxel: первый воксель на пути, расстояние до грани, мимо — null', () => {
	const world = new VoxelWorld([40, 40, 40]);
	world.set(20, 10, 10, 3);
	world.set(30, 10, 10, 4);
	expect(pickVoxel(world, [-10, 10.5, 10.5], [1, 0, 0], 100)).toEqual({
		voxel: [20, 10, 10],
		material: 3,
		distance: 30,
	});
	expect(pickVoxel(world, [-10, 12.5, 10.5], [1, 0, 0], 100)).toBeNull();
	expect(pickVoxel(world, [-10, 10.5, 10.5], [1, 0, 0], 25)).toBeNull();
	const s = Math.SQRT1_2;
	expect(pickVoxel(world, [15.5, 5.5, 10.5], [s, s, 0], 100)?.material).toBe(3);
});

test('pickSphere: спереди, изнутри, позади', () => {
	expect(pickSphere([0, 0, 0], [0, 0, 1], [0, 0, 10], 2)).toBeCloseTo(8);
	expect(pickSphere([0, 0, 0], [0, 0, 1], [0, 0, 1], 2)).toBe(0);
	expect(pickSphere([0, 0, 0], [0, 0, 1], [0, 0, -10], 2)).toBeNull();
});
