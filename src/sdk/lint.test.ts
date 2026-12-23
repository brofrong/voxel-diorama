import { describe, expect, test } from 'bun:test';

import { gridFromWorld } from '../tracer/grid.ts';
import { bakeDiorama } from './bake.ts';
import type { WorldBuilder } from './builder/world-builder.ts';
import { findFloating, findFlooded, lintWarnings, measureFraming } from './lint.ts';
import { defineDiorama, toSceneConfig } from './schema.ts';

const make = (build: (w: WorldBuilder) => void, camera = {}) =>
	defineDiorama({
		meta: {
			title: 'T',
			createdAt: '2026-12-23',
			author: { model: 'Test' },
			launchedBy: { name: 'T', url: 'https://example.com' },
		},
		size: [32, 32, 32],
		palette: { stone: '#888888', leaf: '#4f9a3a', water: { color: '#3a7bd5', kind: 'water' } },
		camera,
		build,
	});

const ground = (w: WorldBuilder): void => w.box([0, 0, 0], [31, 2, 31], 'stone');
const grid = (build: (w: WorldBuilder) => void) => {
	const result = bakeDiorama(make(build));
	return { result, grid: gridFromWorld(result.world) };
};

describe('findFloating', () => {
	test('находит оторванный кусочек и его место', () => {
		const { grid: g } = grid((w) => {
			ground(w);
			w.set([10, 12, 14], 'leaf');
			w.set([11, 13, 14], 'leaf');
		});
		const found = findFloating(g, null);
		expect(found).toMatchObject({ pieces: 1, voxels: 2, samples: [[10, 12, 14]] });
	});

	test('касание углом, вода и мелкие воксели держат', () => {
		const { grid: g, result } = grid((w) => {
			ground(w);
			w.set([5, 3, 5], 'stone');
			w.set([6, 4, 6], 'stone');
			w.box([20, 3, 20], [20, 6, 20], 'water');
			w.set([20, 7, 20], 'leaf');
			w.set([12, 8, 12], 'stone');
			w.detail.box([49, 12, 49], [49, 31, 49], 'stone');
		});
		expect(findFloating(g, result.detail).pieces).toBe(0);
		expect(findFloating(g, null).pieces).toBe(1);
	});

	test('крупный летающий остров — замысел', () => {
		const { grid: g } = grid((w) => {
			ground(w);
			w.box([8, 12, 8], [12, 15, 12], 'stone');
		});
		expect(findFloating(g, null).pieces).toBe(0);
	});
});

test('findFlooded: куст на воде — ошибка, кувшинка — нет', () => {
	const { grid: g, result } = grid((w) => {
		ground(w);
		w.box([0, 3, 0], [31, 3, 31], 'water');
		w.box([8, 4, 8], [8, 7, 8], 'leaf');
		w.set([20, 4, 20], 'leaf');
	});
	expect(findFlooded(g, result.materials)).toEqual({ columns: 1, samples: [[8, 4, 8]] });
});

describe('кадр', () => {
	const scene = grid((w) => w.box([8, 0, 8], [23, 15, 23], 'stone')).grid;

	test('центр кадра симметричен, сдвиг цели виден по знаку', () => {
		const centred = measureFraming(scene, { position: [16, 8, 70], target: [16, 8, 16] });
		expect(Math.abs(centred.shift[0])).toBeLessThan(0.02);
		expect(centred.fill).toBeGreaterThan(0.05);
		// Цель левее диорамы — диорама уезжает вправо; ниже — вверх.
		const left = measureFraming(scene, { position: [6, 8, 70], target: [6, 8, 16] });
		expect(left.shift[0]).toBeGreaterThan(0.15);
		const low = measureFraming(scene, { position: [16, -2, 70], target: [16, -2, 16] });
		expect(low.shift[1]).toBeGreaterThan(0.15);
	});

	test.each([
		['внутри', { position: [16, 1, 16], target: [30, 1, 30] }, 'внутри вокселей'],
		['мимо', { position: [16, 8, 90], target: [16, 8, 200] }, 'мимо диорамы'],
		['далеко', { position: [16, 60, 300], target: [16, 2, 16] }, 'подведи камеру ближе'],
	] as const)('%s — предупреждение', (_, camera, text) => {
		const d = make(ground, {
			position: [...camera.position],
			target: [...camera.target],
		});
		const warnings = lintWarnings(bakeDiorama(d), toSceneConfig(d).camera);
		expect(warnings.join('\n')).toContain(text);
	});

	test('нормальная сцена с камерой по умолчанию — без замечаний', () => {
		const d = make(ground);
		expect(lintWarnings(bakeDiorama(d), toSceneConfig(d).camera)).toEqual([]);
	});
});
