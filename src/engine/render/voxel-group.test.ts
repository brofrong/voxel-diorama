import { describe, expect, test } from 'bun:test';

import { facesEye, facesShade, pickLevel } from './voxel-group.ts';

describe('грани по направлениям', () => {
	test('камера между вокселями видит и правую грань левого, и левую — правого', () => {
		expect(facesEye(1, 3, 4)).toBe(true);
		expect(facesEye(0, 6, 4)).toBe(true);
		expect(facesEye(1, 3, 1)).toBe(false);
		expect(facesEye(0, 6, 9)).toBe(false);
	});

	test('тени рисуют отвёрнутые от солнца грани', () => {
		expect(facesShade(3, 0.8)).toBe(false);
		expect(facesShade(2, 0.8)).toBe(true);
	});
});

describe('pickLevel', () => {
	const scales = [0.25, 0.5, 1];

	test('вблизи — как есть, вдали — всё грубее', () => {
		expect(pickLevel(scales, 10, 0)).toBe(0);
		expect(pickLevel(scales, 3, 0)).toBe(1);
		expect(pickLevel(scales, 1.5, 0)).toBe(2);
		expect(pickLevel(scales, 0.1, 0)).toBe(2);
	});

	test('на самой границе уровень не мелькает', () => {
		// 0.25 × 4.2 = 1.05 пикселя: подробный уже можно, но грубый ещё не меняем.
		expect(pickLevel(scales, 4.2, 0)).toBe(0);
		expect(pickLevel(scales, 4.2, 1)).toBe(1);
		expect(pickLevel(scales, 4.5, 1)).toBe(0);
	});
});
