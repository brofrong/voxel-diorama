import { describe, expect, test } from 'bun:test';

import { mulberry32 } from '../engine/atmosphere/random.ts';
import { GridHit, TraceGrid, traceGrid } from './grid.ts';

/** Эталон: наивный проход по всем граням вокселей (пересечение луча с каждой коробкой). */
function brute(
	g: TraceGrid,
	o: readonly number[],
	d: readonly number[],
): { t: number; material: number } | null {
	let best: { t: number; material: number } | null = null;
	for (let z = 0; z < g.sz; z++)
		for (let y = 0; y < g.sy; y++)
			for (let x = 0; x < g.sx; x++) {
				const material = g.get(x, y, z);
				if (material === 0) continue;
				let t0 = 0;
				let t1 = Infinity;
				const lo = [x, y, z];
				for (let k = 0; k < 3; k++) {
					const a = (lo[k] - o[k]) / d[k];
					const b = (lo[k] + 1 - o[k]) / d[k];
					t0 = Math.max(t0, Math.min(a, b));
					t1 = Math.min(t1, Math.max(a, b));
				}
				if (t0 < t1 && (!best || t0 < best.t)) best = { t: t0, material };
			}
	return best;
}

function randomGrid(seed: number, density: number): TraceGrid {
	const rnd = mulberry32(seed);
	const [sx, sy, sz] = [21, 18, 25];
	const data = new Uint8Array(sx * sy * sz);
	for (let i = 0; i < data.length; i++) if (rnd() < density) data[i] = 1 + Math.floor(rnd() * 5);
	return new TraceGrid(sx, sy, sz, data);
}

describe('traceGrid', () => {
	test('совпадает с полным перебором на случайных лучах (густо, редко, снаружи и изнутри)', () => {
		const hit = new GridHit();
		for (const [seed, density] of [
			[1, 0.2],
			[2, 0.003],
			[3, 0.0008],
		] as const) {
			const g = randomGrid(seed, density);
			const rnd = mulberry32(seed + 100);
			for (let i = 0; i < 400; i++) {
				const o = [rnd() * 50 - 14, rnd() * 50 - 14, rnd() * 50 - 14];
				const d = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
				const len = Math.hypot(d[0], d[1], d[2]);
				const [dx, dy, dz] = d.map((v) => v / len);
				const expected = brute(g, o, [dx, dy, dz]);
				const got = traceGrid(g, o[0], o[1], o[2], dx, dy, dz, 1e9, 0, hit);
				expect(got).toBe(expected !== null);
				if (expected) {
					expect(hit.t).toBeCloseTo(expected.t, 4);
					expect(hit.material).toBe(expected.material);
				}
			}
		}
	});

	test('осевой луч: грань и нормаль навстречу лучу', () => {
		const data = new Uint8Array(16 ** 3);
		data[8 + 16 * (4 + 16 * 4)] = 3;
		const g = new TraceGrid(16, 16, 16, data);
		const hit = new GridHit();
		expect(traceGrid(g, 0.5, 4.5, 4.5, 1, 0, 0, 100, 0, hit)).toBe(true);
		expect([hit.t, hit.axis, hit.sign, hit.material]).toEqual([7.5, 0, -1, 3]);
		expect(traceGrid(g, 0.5, 4.5, 4.5, 1, 0, 0, 7, 0, hit)).toBe(false);
	});

	test('pass: луч идёт сквозь свою воду, но видит её снова после воздуха', () => {
		const data = new Uint8Array(16);
		for (const x of [0, 1, 2, 6, 7]) data[x] = 2;
		const g = new TraceGrid(16, 1, 1, data);
		const hit = new GridHit();
		expect(traceGrid(g, 0.5, 0.5, 0.5, 1, 0, 0, 100, 2, hit)).toBe(true);
		expect(hit.x).toBe(6);
	});
});
