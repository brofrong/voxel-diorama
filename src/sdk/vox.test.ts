import { describe, expect, test } from 'bun:test';

import { modelIndex } from './builder/model.ts';
import { packVoxels, parseVox, voxelModel } from './vox.ts';

const int = (...v: number[]): number[] => [...new Uint8Array(Int32Array.from(v).buffer)];
const text = (s: string): number[] => [...int(s.length), ...new TextEncoder().encode(s)];
const dict = (o: Record<string, string>): number[] => [
	...int(Object.keys(o).length),
	...Object.entries(o).flatMap(([k, v]) => [...text(k), ...text(v)]),
];
const chunk = (id: string, body: number[]): number[] => [
	...new TextEncoder().encode(id),
	...int(body.length, 0),
	...body,
];
const vox = (...chunks: number[][]): Uint8Array =>
	Uint8Array.from([
		...new TextEncoder().encode('VOX '),
		...int(150),
		...new TextEncoder().encode('MAIN'),
		...int(0, chunks.flat().length),
		...chunks.flat(),
	]);
const shape = (size: number[], ...voxels: number[][]): number[] => [
	...chunk('SIZE', int(...size)),
	...chunk('XYZI', [...int(voxels.length), ...voxels.flat()]),
];
const rgba = ((): number[] => {
	const colors = Array.from({ length: 1024 }, () => 0);
	colors.splice(0, 8, 255, 0, 0, 255, 0, 255, 0, 255);
	return chunk('RGBA', colors);
})();
const node = (id: number, child: number, frame: Record<string, string>): number[] =>
	chunk('nTRN', [...int(id), ...dict({}), ...int(child, -1, -1, 1), ...dict(frame)]);

describe('parseVox', () => {
	test('оси: z вверх → y вверх, перед модели (−y) → +z; лишнее обрезано', () => {
		const s = parseVox(vox(shape([4, 4, 4], [0, 0, 0, 1], [0, 1, 2, 2]), rgba));
		expect(s.size).toEqual([1, 3, 2]);
		expect(s.colors.map((c) => c.color)).toEqual(['#ff0000', '#00ff00']);
		expect(s.data[modelIndex(s.size, 0, 0, 1)]).toBe(1);
		expect(s.data[modelIndex(s.size, 0, 2, 0)]).toBe(2);
	});

	test('сцена: сдвиги, повороты и скрытые части', () => {
		// Палка вдоль x; вторая копия повёрнута вокруг z и поднята, третья скрыта.
		const stick = shape([3, 1, 1], [0, 0, 0, 1], [1, 0, 0, 1], [2, 0, 0, 1]);
		const turned = String(1 | (0 << 2) | (1 << 4));
		const s = parseVox(
			vox(
				stick,
				rgba,
				node(0, 1, {}),
				chunk('nGRP', [...int(1), ...dict({}), ...int(3, 2, 4, 6)]),
				node(2, 3, {}),
				node(4, 5, { _t: '0 0 1', _r: turned }),
				chunk('nTRN', [
					...int(6),
					...dict({ _hidden: '1' }),
					...int(7, -1, -1, 1),
					...dict({ _t: '0 0 9' }),
				]),
				...[3, 5, 7].map((id) =>
					chunk('nSHP', [...int(id), ...dict({}), ...int(1, 0), ...dict({})]),
				),
			),
		);
		expect(s.size).toEqual([3, 2, 3]);
		expect(s.data.filter((v) => v !== 0)).toHaveLength(6);
		for (const k of [0, 1, 2]) {
			expect(s.data[modelIndex(s.size, k, 0, 1)]).toBe(1);
			// x' = −y: клетка y ∈ [0, 1) переходит в x ∈ [−1, 0) — как в самом MagicaVoxel.
			expect(s.data[modelIndex(s.size, 0, 1, k)]).toBe(1);
		}
	});

	test('светящийся и стеклянный материалы', () => {
		const s = parseVox(
			vox(
				shape([2, 1, 1], [0, 0, 0, 1], [1, 0, 0, 2]),
				rgba,
				chunk('MATL', [...int(1), ...dict({ _type: '_emit', _emit: '0.5', _flux: '1' })]),
				chunk('MATL', [...int(2), ...dict({ _type: '_glass' })]),
			),
		);
		expect(s.colors).toEqual([
			{ color: '#ff0000', emissive: 2, glass: false },
			{ color: '#00ff00', emissive: 0, glass: true },
		]);
	});

	test('чужой и обрезанный файл — понятные ошибки', () => {
		expect(() => parseVox(new Uint8Array(64))).toThrow('не файл MagicaVoxel');
		const whole = vox(shape([4, 4, 4], [0, 0, 0, 1], [1, 1, 1, 1]), rgba);
		expect(() => parseVox(whole.subarray(0, 60))).toThrow('обрывается');
	});
});

describe('voxelModel', () => {
	test('упаковка туда и обратно, в том числе длинные серии', () => {
		const data = new Uint8Array(40 * 20 * 10);
		data.fill(1, 3, 5000);
		data[7000] = 2;
		const m = voxelModel({
			size: [40, 20, 10],
			palette: { a: '#ff0000', b: '#00ff00' },
			voxels: packVoxels(data),
		});
		expect(m.data).toEqual(data);
	});

	test('не те размеры — ошибка', () => {
		expect(() =>
			voxelModel({
				size: [1, 1, 1],
				palette: { a: '#ff0000' },
				voxels: packVoxels(new Uint8Array(9)),
			}),
		).toThrow('не подходят');
	});
});
