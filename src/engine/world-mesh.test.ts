import { expect, test } from 'bun:test';

import { DETAIL, PAD_VOLUME, padIndex } from './voxel/constants.ts';
import { meshChunk, quadCount } from './voxel/mesher.ts';
import { buildPaletteLUT, TAKEN } from './voxel/palette.ts';
import { VoxelWorld } from './voxel/world.ts';
import { markTaken, regions } from './world-mesh.ts';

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

test('markTaken: грань мелочи, прижатая к вокселю мира, не рисуется, а сам он — не рисуется дважды', () => {
	const lut = buildPaletteLUT([
		{ color: '#808080', emissive: 0, kind: 'solid', vary: 0 },
		{ color: '#4060ff', emissive: 0, kind: 'water', vary: 0 },
	]);
	const world = new VoxelWorld([16, 16, 16]);
	world.set(1, 0, 1, 1);
	world.set(3, 0, 1, 2);
	const small = new Uint8Array(PAD_VOLUME);
	// Мелкий воксель стоит на верхней грани большого.
	small[padIndex(DETAIL, DETAIL, DETAIL)] = 1;
	expect(quadCount(meshChunk(small, lut, [0, 0, 0]).opaque)).toBe(6);
	markTaken(small, [0, 0, 0], world, lut.kinds);
	expect(small[padIndex(DETAIL, DETAIL - 1, DETAIL)]).toBe(TAKEN);
	expect(small[padIndex(DETAIL, DETAIL, DETAIL)]).toBe(1);
	// Сквозь воду видно: её место свободно.
	expect(small[padIndex(DETAIL * 3, 0, DETAIL)]).toBe(0);
	const mesh = meshChunk(small, lut, [0, 0, 0]);
	expect(quadCount(mesh.opaque)).toBe(5);
	expect(mesh.water).toBeNull();
});

test('markTaken: рамка чанка тоже знает о соседних вокселях мира', () => {
	const lut = buildPaletteLUT([{ color: '#808080', emissive: 0, kind: 'solid', vary: 0 }]);
	const world = new VoxelWorld([32, 16, 16]);
	world.set(7, 0, 0, 1);
	const small = new Uint8Array(PAD_VOLUME);
	markTaken(small, [32, 0, 0], world, lut.kinds);
	expect(small[padIndex(-1, 0, 0)]).toBe(TAKEN);
	expect(small[padIndex(0, 0, 0)]).toBe(0);
});
