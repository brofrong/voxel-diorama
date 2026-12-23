import { expect, test } from 'bun:test';

import type { VoxelModelData } from '../types.ts';
import { quadCount } from '../voxel/mesher.ts';
import { meshModel } from './model-mesh.ts';

const solid = [{ color: '#ffffff', emissive: 0, kind: 'solid' as const, vary: 0 }];

const quads = (mesh: ReturnType<typeof meshModel>): number => quadCount(mesh.opaque);

test('один воксель — 6 квадов', () => {
	const model: VoxelModelData = {
		size: [1, 1, 1],
		data: new Uint8Array([1]),
		materials: solid,
		scale: 0.25,
		pivot: [0.5, 0, 0.5],
	};
	expect(quads(meshModel(model))).toBe(6);
});

test('модель длиннее чанка — одна геометрия без внутренних граней', () => {
	const model: VoxelModelData = {
		size: [40, 1, 1],
		data: new Uint8Array(40).fill(1),
		materials: solid,
		scale: 1,
		pivot: [20, 0, 0.5],
	};
	const mesh = meshModel(model);
	expect(quads(mesh)).toBe(10);
	expect(mesh.water).toBeNull();
});
