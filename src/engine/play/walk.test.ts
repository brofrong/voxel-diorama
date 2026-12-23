import { describe, expect, test } from 'bun:test';

import { type Cell, findSpawn, WALKER, Walker } from './walk.ts';

/** Пол на y < 10; список коробок поверх. */
const scene =
	(boxes: Array<[number, number, number, number, number, number]> = [], floor = 10) =>
	(x: number, y: number, z: number): Cell =>
		y < floor ||
		boxes.some(
			([x0, y0, z0, x1, y1, z1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1,
		)
			? 'solid'
			: 'empty';

const still = { x: 0, z: 0, jump: false, sprint: false };
const east = { ...still, x: 1 };
const run = (w: Walker, seconds: number, input = still) => {
	for (let t = 0; t < seconds; t += 1 / 60) w.update(1 / 60, input);
};

describe('Walker', () => {
	test('падает и встаёт ровно на пол', () => {
		const w = new Walker([5, 20, 5], scene());
		run(w, 3);
		expect(w.position[1]).toBe(10);
		expect(w.grounded).toBe(true);
	});

	test('на ступеньку в один воксель поднимается, в стену — упирается', () => {
		const stairs = new Walker([5, 10, 5], scene([[8, 10, 0, 20, 10, 20]]));
		run(stairs, 0.2);
		run(stairs, 1, east);
		expect(stairs.position[1]).toBe(11);
		expect(stairs.position[0]).toBeGreaterThan(9);
		const wall = new Walker([5, 10, 5], scene([[8, 10, 0, 20, 14, 20]]));
		run(wall, 0.2);
		run(wall, 2, east);
		expect(wall.position[0]).toBeLessThanOrEqual(8 - WALKER.halfWidth);
		expect(wall.position[0]).toBeGreaterThan(7.3);
	});

	test('прыжок выше вокселя, но не сквозь потолок', () => {
		const w = new Walker([5, 10, 5], scene());
		run(w, 0.2);
		let top = 0;
		for (let i = 0; i < 60; i++) {
			w.update(1 / 60, { ...still, jump: i < 5 });
			top = Math.max(top, w.position[1]);
		}
		expect(top).toBeGreaterThan(11.2);
		const low = new Walker([5, 10, 5], scene([[0, 13, 0, 20, 13, 20]]));
		run(low, 0.2);
		run(low, 0.5, { ...still, jump: true });
		expect(low.position[1] + WALKER.height).toBeLessThanOrEqual(13);
	});

	test('медленный кадр не проносит сквозь тонкую стену', () => {
		const w = new Walker([5, 10, 5], scene([[8, 10, 0, 8, 14, 20]]));
		run(w, 0.2);
		w.update(0.5, { ...east, sprint: true });
		expect(w.position[0]).toBeLessThan(8);
	});
});

describe('findSpawn', () => {
	test('ближайшее место, где помещается человек; занятое пропускает', () => {
		expect(findSpawn([32, 32, 32], [16, 10, 16], scene())).toEqual([16.5, 10, 16.5]);
		const busy = findSpawn([32, 32, 32], [16, 10, 16], scene([[12, 10, 12, 20, 31, 20]]));
		expect(busy).not.toBeNull();
		expect(
			Math.max(Math.abs((busy?.[0] ?? 0) - 16), Math.abs((busy?.[2] ?? 0) - 16)),
		).toBeGreaterThan(4);
	});

	test('пустой мир — null', () => {
		expect(findSpawn([8, 8, 8], [4, 4, 4], () => 'empty')).toBeNull();
	});
});
