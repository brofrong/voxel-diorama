import { describe, expect, test } from 'bun:test';

import { PATCH_PERIOD, patchNoise, patchTexels } from './patches.ts';

describe('пятна оттенка', () => {
	test('рисунок повторяется без шва', () => {
		for (const [x, y, z] of [
			[0.3, 5.7, 9.2],
			[15.9, 0.1, 15.5],
		]) {
			const n = patchNoise(x, y, z);
			expect(patchNoise(x + PATCH_PERIOD, y, z)).toBeCloseTo(n, 9);
			expect(patchNoise(x, y + PATCH_PERIOD, z - PATCH_PERIOD)).toBeCloseTo(n, 9);
		}
	});

	test('текстура хранит те же значения, что и формула', () => {
		const { data, size } = patchTexels();
		const step = PATCH_PERIOD / size;
		const at = (x: number, y: number, z: number) => (data[x + size * (y + size * z)] / 255) * 2 - 1;
		for (const [x, y, z] of [
			[0, 0, 0],
			[17, 42, 63],
			[33, 8, 25],
		])
			expect(at(x, y, z)).toBeCloseTo(
				patchNoise((x + 0.5) * step, (y + 0.5) * step, (z + 0.5) * step),
				1,
			);
		expect(Math.max(...data)).toBeGreaterThan(200);
		expect(Math.min(...data)).toBeLessThan(55);
	});
});
