import { describe, expect, test } from 'bun:test';

import { sdf } from './index.ts';

describe('sdf.lathe', () => {
	test('радиус идёт по профилю, сверху и снизу — плоские торцы', () => {
		const vase = sdf.lathe(
			[10, 5, 10],
			[
				[4, 0],
				[8, 10],
				[2, 20],
			],
		);
		expect(vase(14, 5, 10)).toBeCloseTo(0, 6);
		expect(vase(10, 15, 18)).toBeCloseTo(0, 6);
		expect(vase(16, 10, 10)).toBeCloseTo(0, 6);
		expect(vase(10, 26, 10)).toBeCloseTo(1, 6);
		expect(vase(10, 4, 10)).toBeCloseTo(1, 6);
		expect(vase(10, 15, 10)).toBeLessThan(0);
	});

	test('профиль-функция требует height, точки — снизу вверх', () => {
		expect(sdf.lathe([0, 0, 0], () => 3, 8)(3, 4, 0)).toBeCloseTo(0, 6);
		expect(() => sdf.lathe([0, 0, 0], () => 3)).toThrow('height');
		expect(() => sdf.lathe([0, 0, 0], [[1, 0]])).toThrow('2 точки');
		expect(() =>
			sdf.lathe(
				[0, 0, 0],
				[
					[1, 5],
					[1, 0],
				],
			),
		).toThrow('снизу вверх');
	});
});

test('sdf.tube: труба по точкам с переменным радиусом', () => {
	const f = sdf.tube([
		[0, 0, 0, 2],
		[10, 0, 0, 2],
		[10, 10, 0, 1],
	]);
	expect(f(5, 2, 0)).toBeCloseTo(0, 6);
	expect(f(10, 11, 0)).toBeCloseTo(0, 6);
	expect(f(5, 6, 0)).toBeGreaterThan(0);
	expect(() => sdf.tube([[0, 0, 0, 1]])).toThrow('2 точки');
});

describe('sdf: положение', () => {
	const bar = sdf.box([5, 0, 0], [5, 1, 1]);

	test('move сдвигает', () => {
		const f = sdf.move(bar, [0, 7, 0]);
		expect(f(5, 7, 0)).toBeLessThan(0);
		expect(f(5, 0, 0)).toBeGreaterThan(0);
	});

	test('rotate: против часовой с конца оси, вокруг pivot', () => {
		// Брус вдоль +x: вокруг z уходит в +y, вокруг y — в −z.
		expect(sdf.rotate(bar, 'z', 90)(0, 8, 0)).toBeLessThan(0);
		expect(sdf.rotate(bar, 'z', 90)(8, 0, 0)).toBeGreaterThan(0);
		expect(sdf.rotate(bar, 'y', 90)(0, 0, -8)).toBeLessThan(0);
		const beam = sdf.box([0, 5, 0], [1, 5, 1]);
		expect(sdf.rotate(beam, 'x', 90)(0, 0, 8)).toBeLessThan(0);
		// Точка опоры остаётся на месте.
		expect(sdf.rotate(bar, 'z', 180, [10, 0, 0])(18, 0, 0)).toBeLessThan(0);
	});

	test('scale увеличивает от pivot и остаётся расстоянием', () => {
		const f = sdf.scale(sdf.sphere([0, 0, 0], 2), 3);
		expect(f(6, 0, 0)).toBeCloseTo(0, 6);
		expect(f(8, 0, 0)).toBeCloseTo(2, 6);
	});
});
