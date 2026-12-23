import { describe, expect, test } from 'bun:test';

import { decodeVxb } from '../../engine/voxel/vxb.ts';
import { bakeToVxb } from '../bake.ts';
import { normalizeMaterial } from '../materials.ts';
import { defineDiorama } from '../schema.ts';
import * as sdf from '../sdf.ts';
import { model } from './model.ts';
import { WorldBuilder } from './world-builder.ts';

const palette = { stone: normalizeMaterial('#888888'), gold: normalizeMaterial('#ffcc00') };
const meta = {
	title: 'T',
	createdAt: '2026-12-22',
	author: { model: 'Test' },
	launchedBy: { name: 'T', url: 'https://example.com' },
};

describe('w.detail', () => {
	test('place ставит модель в мировой точке, вчетверо мельче', () => {
		const w = new WorldBuilder([16, 16, 16], palette, 1);
		const cube = model({ size: [2, 2, 2], palette: { gold: '#ffcc00' } }, (m) =>
			m.box([0, 0, 0], [1, 1, 1], 'gold'),
		);
		w.detail.place(cube, [3.5, 2, 5]);
		expect(w.detailWorld?.countVoxels()).toBe(8);
		expect(w.detailWorld?.get(13, 8, 19)).toBe(2);
		expect(w.world.countVoxels()).toBe(0);
	});

	test('не использовали — деталей нет; размер мира их не ограничивает', () => {
		expect(new WorldBuilder([16, 16, 16], palette, 1).detailWorld).toBeNull();
		const big = new WorldBuilder([1000, 16, 16], palette, 1);
		big.detail.set([3999, 0, 0], 'stone');
		expect(big.detailWorld?.get(3999, 0, 0)).toBeGreaterThan(0);
	});

	test('детали и свет доезжают до вьюера через .vxb; материал деталей считается использованным', async () => {
		const d = defineDiorama({
			meta,
			size: [16, 16, 16],
			palette: { stone: '#888888', gold: '#ffcc00' },
			build(w) {
				w.box([0, 0, 0], [15, 1, 15], 'stone');
				w.detail.box([8, 8, 8], [11, 9, 11], 'gold');
			},
		});
		const { bytes, stats } = await bakeToVxb(d);
		expect(stats.unusedPalette).toEqual([]);
		expect(stats.detailVoxels).toBe(32);
		const decoded = await decodeVxb(bytes);
		expect(decoded.detail?.size).toEqual([64, 64, 64]);
		expect(decoded.detail?.get(8, 8, 8)).toBe(2);
		expect(decoded.light?.dims).toEqual([8, 8, 8]);
	});
});

describe('кисть sdf', () => {
	test('шар совпадает с проверкой расстояния в каждом вокселе; слои по глубине', () => {
		const w = new WorldBuilder([24, 24, 24], palette, 1);
		w.sdf([0, 0, 0], [23, 23, 23], sdf.sphere([12, 12, 12], 8), (d) => (d > 3 ? 'gold' : 'stone'));
		for (let x = 0; x < 24; x++)
			for (let y = 0; y < 24; y++)
				for (let z = 0; z < 24; z++) {
					const r = Math.hypot(x - 11.5, y - 11.5, z - 11.5);
					expect(w.get([x, y, z])).toBe(r > 8 ? null : r < 5 ? 'gold' : 'stone');
				}
	});

	test('smoothUnion заполняет стык, subtract вырезает', () => {
		const a = sdf.sphere([0, 0, 0], 4);
		const b = sdf.sphere([9, 0, 0], 4);
		expect(sdf.union(a, b)(4.5, 0, 0)).toBeGreaterThan(0);
		expect(sdf.smoothUnion(4, a, b)(4.5, 0, 0)).toBeLessThan(0);
		expect(sdf.subtract(a, sdf.sphere([0, 0, 0], 2))(0, 0, 0)).toBeGreaterThan(0);
	});
});
