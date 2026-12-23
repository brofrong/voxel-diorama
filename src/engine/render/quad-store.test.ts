import { expect, test } from 'bun:test';

import { QuadStore, STORE_WIDTH } from './quad-store.ts';

const quads = (count: number, value: number) => new Uint32Array(count * 2).fill(value);
const read = (store: QuadStore, at: number): number =>
	(store.node.value as unknown as { image: { data: Uint32Array } }).image.data[at * 2];

test('отрезки ложатся друг за другом с номеров, кратных четырём, версия растёт', () => {
	const store = new QuadStore();
	expect(store.add(quads(10, 1))).toBe(0);
	expect(store.add(quads(5, 2))).toBe(12);
	expect(store.version).toBe(2);
	expect([read(store, 9), read(store, 12)]).toEqual([1, 2]);
});

test('освобождённый отрезок занимают следующие грани', () => {
	const store = new QuadStore();
	const first = store.add(quads(10, 1));
	store.add(quads(10, 2));
	store.remove(first, 10);
	expect(store.add(quads(6, 3))).toBe(0);
	expect(store.add(quads(4, 4))).toBe(8);
	expect(store.add(quads(1, 5))).toBe(24);
	expect(store.end).toBe(28);
});

test('хранилище растёт и не теряет прежнее', () => {
	const store = new QuadStore();
	store.add(quads(3, 7));
	const big = STORE_WIDTH * 100;
	expect(store.add(quads(big, 9))).toBe(4);
	expect(read(store, 2)).toBe(7);
	expect(read(store, 4 + big - 1)).toBe(9);
});

test('номер начала точно передаётся дробным числом даже после 16 млн граней', () => {
	const store = new QuadStore();
	for (const count of [1, 2, 3, 5, 6, 7]) {
		const far = store.add(quads(count, 1)) + 2 ** 26 - 64;
		expect(Math.fround(far)).toBe(far);
	}
});
