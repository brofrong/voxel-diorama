import { expect, test } from 'bun:test';

import { QuadStore, STORE_WIDTH } from './quad-store.ts';

const quads = (count: number, value: number) => new Uint32Array(count * 2).fill(value);
const read = (store: QuadStore, at: number): number =>
	(store.node.value as unknown as { image: { data: Uint32Array } }).image.data[at * 2];

test('грани ложатся подряд, версия растёт', () => {
	const store = new QuadStore();
	expect(store.add(quads(10, 1))).toBe(0);
	expect(store.add(quads(5, 2))).toBe(10);
	expect(store.version).toBe(2);
	expect([read(store, 9), read(store, 10)]).toEqual([1, 2]);
});

test('освобождённый отрезок занимают следующие грани', () => {
	const store = new QuadStore();
	const first = store.add(quads(10, 1));
	store.add(quads(10, 2));
	store.remove(first, 10);
	expect(store.add(quads(6, 3))).toBe(0);
	expect(store.add(quads(4, 4))).toBe(6);
	expect(store.add(quads(1, 5))).toBe(20);
	expect(store.end).toBe(21);
});

test('хранилище растёт и не теряет прежнее', () => {
	const store = new QuadStore();
	store.add(quads(3, 7));
	const big = STORE_WIDTH * 100;
	expect(store.add(quads(big, 9))).toBe(3);
	expect(read(store, 2)).toBe(7);
	expect(read(store, 3 + big - 1)).toBe(9);
});
