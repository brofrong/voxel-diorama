import { describe, expect, test } from 'bun:test';

import { stillScene } from '../../scripts/lib/still.ts';
import { defineDiorama, prefabs, spin } from '../sdk/index.ts';
import type { DioramaInput } from '../sdk/schema.ts';
import { buildBvh } from './bvh.ts';
import { createFilm, pasteTile, TILE } from './film.ts';
import { pack, unpack } from './pack.ts';
import { type RenderOptions, renderScene, tileOrder } from './render.ts';
import type { TraceScene } from './scene.ts';

const scene = (extra: Partial<DioramaInput> = {}): TraceScene =>
	stillScene(
		defineDiorama({
			meta: {
				title: 'T',
				createdAt: '2026-12-23',
				author: { model: 'Test' },
				launchedBy: { name: 'T', url: 'https://example.com' },
			},
			size: [32, 24, 32],
			palette: { grass: '#5fae3f', red: '#d03020', lamp: { color: '#ffcc66', emissive: 2 } },
			atmosphere: { time: { start: 12, speed: 0 }, sky: 'gradient' },
			build(w) {
				w.box([0, 0, 0], [31, 1, 31], 'grass');
				w.box([12, 2, 12], [18, 9, 18], 'red');
				w.set([6, 2, 6], 'lamp');
			},
			...extra,
		}),
	);

const render = (s: TraceScene, options: Partial<RenderOptions> = {}): Promise<Uint8Array> =>
	renderScene(s, {
		width: 144,
		height: 96,
		spp: 2,
		threads: 2,
		shared: true,
		spawn: () => new Worker(new URL('./worker.ts', import.meta.url).href),
		...options,
	});

const pixel = (rgba: Uint8Array, x: number, y: number): number[] => [
	...rgba.subarray((y * 144 + x) * 4, (y * 144 + x) * 4 + 3),
];

describe('renderScene', () => {
	test('потоки и способ обмена памятью на картинку не влияют', async () => {
		const [one, three, messages] = await Promise.all([
			render(scene(), { threads: 1 }),
			render(scene(), { threads: 3 }),
			render(scene(), { threads: 2, shared: false }),
		]);
		expect(Buffer.from(one).equals(Buffer.from(three))).toBe(true);
		expect(Buffer.from(one).equals(Buffer.from(messages))).toBe(true);
	});

	// Без сущностей и деталей дерево предметов пустое: раньше обход зацикливался.
	test('сцена без единого предмета; красный куб — в центре кадра', async () => {
		const empty = scene();
		expect(empty.solids.bvh.order).toHaveLength(0);
		const rgba = await render(empty);
		const [r, g, b] = pixel(rgba, 72, 44);
		expect(r).toBeGreaterThan(g * 1.5);
		expect(r).toBeGreaterThan(b * 1.5);
		const [, , sky] = pixel(rgba, 2, 2);
		expect(sky).toBeGreaterThan(60);
	}, 10_000);

	test('сущности и детали видны', async () => {
		const plain = await render(scene());
		const busy = await render(
			scene({
				entities: [{ model: prefabs.windmillBlades(), at: [16, 16, 16], animate: spin({}) }],
			}),
		);
		expect(Buffer.from(plain).equals(Buffer.from(busy))).toBe(false);
	});

	test('отмена останавливает рендер', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(render(scene(), { signal: controller.signal })).rejects.toThrow();
	});
});

test('buildBvh: каждый предмет ровно в одном листе и внутри коробок', () => {
	const count = 200;
	const bounds = new Float32Array(count * 6);
	for (let i = 0; i < count; i++) {
		const p = [(i * 37) % 101, (i * 53) % 67, (i * 71) % 89];
		bounds.set([...p, p[0] + 1 + (i % 5), p[1] + 1, p[2] + (i % 3)], i * 6);
	}
	const { nodes, order } = buildBvh(bounds);
	const seen: number[] = [];
	const visit = (node: number): void => {
		const [x0, y0, z0, x1, y1, z1, first, n] = nodes.subarray(node * 8, node * 8 + 8);
		if (n === 0) {
			visit(first);
			visit(first + 1);
			return;
		}
		for (const i of order.subarray(first, first + n)) {
			seen.push(i);
			const b = bounds.subarray(i * 6, i * 6 + 6);
			expect(b[0] >= x0 && b[1] >= y0 && b[2] >= z0).toBe(true);
			expect(b[3] <= x1 && b[4] <= y1 && b[5] <= z1).toBe(true);
		}
	};
	visit(0);
	expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i));
});

test('pack/unpack: сцена переживает запись в файл, даже со сдвинутым буфером', () => {
	const value = {
		name: 'сцена',
		none: null,
		bytes: Uint8Array.of(1, 2, 3),
		list: [Float32Array.of(0.5, -2), { deep: Int16Array.of(-7) }],
	};
	const packed = pack(value);
	expect(unpack<typeof value>(packed)).toEqual(value);
	const shifted = new Uint8Array(packed.length + 1);
	shifted.set(packed, 1);
	expect(unpack<typeof value>(shifted.subarray(1))).toEqual(value);
});

test('tileOrder: плитки покрывают кадр по разу, первая — у центра', () => {
	const tiles = tileOrder(200, 130);
	expect(tiles).toHaveLength(Math.ceil(200 / TILE) * Math.ceil(130 / TILE));
	expect(new Set(tiles.map(String)).size).toBe(tiles.length);
	expect(tiles[0]).toEqual([64, 64]);
});

test('pasteTile: край кадра уже плитки', () => {
	const film = createFilm(100, 70, false, 2);
	const tile = createFilm(TILE, TILE, false, 2);
	tile.depth.fill(5);
	tile.light.fill(2);
	pasteTile(film, tile, 64, 64, 36, 6);
	expect(film.depth.filter((v) => v === 5)).toHaveLength(36 * 6);
	expect(film.depth[69 * 100 + 99]).toBe(5);
	expect(film.depth[63 * 100 + 99]).toBe(0);
	expect(film.light.filter((v) => v === 2)).toHaveLength(36 * 6 * 3);
});
