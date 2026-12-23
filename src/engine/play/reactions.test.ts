import { expect, test } from 'bun:test';

import { groupOf, Reaction, type ReactionOffset } from './reactions.ts';

const offset = (): ReactionOffset => ({ position: [0, 0, 0], rotation: [0, 0, 0] });

test('hop: до клика покоя, после — вверх, и снова на месте', () => {
	const r = new Reaction('hop', 0);
	const o = offset();
	expect(r.at(5, o)).toBe(false);
	r.trigger(5);
	expect(r.at(5.2, o)).toBe(true);
	expect(o.position[1]).toBeGreaterThan(0.5);
	expect(r.at(7, o)).toBe(false);
	expect(o.position).toEqual([0, 0, 0]);
});

test('open: первый клик открывает и держит, второй закрывает', () => {
	const r = new Reaction({ open: [0, 90, 0] }, 0);
	const o = offset();
	r.trigger(1);
	r.at(10, o);
	expect(o.rotation[1]).toBeCloseTo(Math.PI / 2);
	r.trigger(11);
	r.at(11.01, o);
	expect(o.rotation[1]).toBeGreaterThan(1.5);
	expect(r.at(20, o)).toBe(false);
});

test('scatter: разлёт непрерывный, повторный клик в полёте не сбрасывает', () => {
	const r = new Reaction('scatter', 3);
	const [a, b] = [offset(), offset()];
	r.trigger(0);
	r.at(1, a);
	r.trigger(1);
	r.at(1.001, b);
	expect(Math.abs(a.position[1] - b.position[1])).toBeLessThan(0.1);
	expect(groupOf('birds[12]')).toBe('birds');
	expect(groupOf('cat')).toBe('cat');
});
