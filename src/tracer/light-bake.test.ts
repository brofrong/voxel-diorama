import { describe, expect, test } from 'bun:test';

import type { Material } from '../engine/types.ts';
import { type LightVolume, packLight, unpackLight } from '../engine/voxel/light-volume.ts';
import { VoxelWorld } from '../engine/voxel/world.ts';
import { gridFromWorld } from './grid.ts';
import { bakeLight } from './light-bake.ts';

const materials: Material[] = [
	{ color: '#808080', emissive: 0, kind: 'solid', vary: 0 },
	{ color: '#ff8020', emissive: 1.5, kind: 'solid', vary: 0 },
	{ color: '#ff0000', emissive: 0, kind: 'solid', vary: 0 },
];

function room(fill: (w: VoxelWorld) => void): LightVolume {
	const w = new VoxelWorld([32, 32, 32]);
	for (let x = 0; x < 32; x++)
		for (let z = 0; z < 32; z++) for (let y = 0; y < 4; y++) w.set(x, y, z, 1);
	fill(w);
	return bakeLight(gridFromWorld(w), materials);
}

const box = (w: VoxelWorld, a: number[], b: number[], m: number) => {
	for (let x = a[0]; x <= b[0]; x++)
		for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) w.set(x, y, z, m);
};

/** Каналы пробы в мировой точке: небо и яркость ламп (0..1). */
function at(v: LightVolume, x: number, y: number, z: number) {
	const c = v.cell;
	const i = Math.floor(x / c) + v.dims[0] * (Math.floor(y / c) + v.dims[1] * Math.floor(z / c));
	return {
		sky: v.glow[i * 4 + 3] / 255,
		glow: (v.glow[i * 4] / 255) ** 2 * v.glowScale,
		blue: (v.glow[i * 4 + 2] / 255) ** 2 * v.glowScale,
		flowX: (v.flow[i * 4] / 255) * 2 - 1,
	};
}

describe('bakeLight', () => {
	test('небо: на открытом месте светло, в закрытой комнате темно', () => {
		const v = room((w) => {
			box(w, [4, 4, 4], [20, 20, 20], 1);
			box(w, [7, 7, 7], [17, 17, 17], 0);
		});
		expect(at(v, 28, 5, 28).sky).toBeGreaterThan(0.75);
		expect(at(v, 12, 12, 12).sky).toBe(0);
	});

	test('лампа освещает своим цветом, гаснет с расстоянием и не светит сквозь стену', () => {
		const v = room((w) => {
			w.set(10, 6, 16, 2);
			box(w, [16, 4, 0], [17, 31, 31], 1);
		});
		const near = at(v, 7, 6, 16);
		const far = at(v, 1, 6, 16);
		expect(near.glow).toBeGreaterThan(far.glow * 2);
		expect(near.glow).toBeGreaterThan(near.blue * 5);
		// Лампа справа (+x) — свет приходит оттуда.
		expect(near.flowX).toBeGreaterThan(0.6);
		expect(at(v, 22, 6, 16).glow).toBeLessThan(far.glow * 0.25);
	});

	test('красная стена окрашивает воздух рядом', () => {
		const v = room((w) => box(w, [14, 4, 4], [15, 24, 28], 3));
		const half = [Math.ceil(v.dims[0] / 2), Math.ceil(v.dims[1] / 2)];
		const c = v.cell * 2;
		const i = Math.floor(12 / c) + half[0] * (Math.floor(12 / c) + half[1] * Math.floor(16 / c));
		expect(v.bounce[i * 4]).toBeGreaterThan(v.bounce[i * 4 + 2] + 15);
	});

	test('детерминирован и переживает упаковку без потерь', () => {
		const make = () => room((w) => w.set(10, 6, 16, 2));
		const v = make();
		expect(make()).toEqual(v);
		expect(unpackLight(v.cell, v.dims, v.glowScale, packLight(v))).toEqual(v);
	});
});
