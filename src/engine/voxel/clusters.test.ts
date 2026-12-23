import { describe, expect, test } from 'bun:test';

import { buildClusters, CLUSTER_QUADS, gather } from './clusters.ts';
import { CHUNK, PAD_VOLUME, padIndex } from './constants.ts';
import { meshChunk, type QuadData, unpackQuad } from './mesher.ts';
import { buildPaletteLUT } from './palette.ts';

const lut = buildPaletteLUT([{ color: '#ff0000', emissive: 0, kind: 'solid', vary: 0 }]);

/** Чанк с вокселями в шахматном порядке: у каждого видны все шесть граней. */
function checkers(): QuadData {
	const padded = new Uint8Array(PAD_VOLUME);
	for (let z = 0; z < CHUNK; z++)
		for (let y = 0; y < 8; y++)
			for (let x = 0; x < CHUNK; x++) if ((x + y + z) % 2 === 0) padded[padIndex(x, y, z)] = 1;
	return meshChunk(padded, lut, [32, 0, 64]).opaque as QuadData;
}

const keys = (quads: QuadData): string[] =>
	Array.from({ length: quads.length / 2 }, (_, i) => `${quads[i * 2]}:${quads[i * 2 + 1]}`);

describe('пучки граней', () => {
	test('gather переставляет грани, но ни одной не теряет', () => {
		const quads = checkers();
		const shuffled = new Uint32Array(quads.length);
		const count = quads.length / 2;
		for (let i = 0; i < count; i++) {
			const from = (i * 7919) % count;
			shuffled.set(quads.subarray(from * 2, from * 2 + 2), i * 2);
		}
		const before = keys(shuffled).sort();
		gather(shuffled);
		expect(keys(shuffled).sort()).toEqual(before);
		const faces = Array.from({ length: count }, (_, i) => (shuffled[i * 2 + 1] >>> 11) & 7);
		expect(faces).toEqual(faces.toSorted((a, b) => a - b));
	});

	test('пучки покрывают все грани подряд, каждый — одного направления и не больше предела', () => {
		const quads = checkers();
		const { count, quads: total, spans } = buildClusters(quads);
		expect(total).toBe(quads.length / 2);
		let next = 0;
		for (let i = 0; i < count; i++) {
			const size = spans[i * 2 + 1] & 255;
			expect(spans[i * 2]).toBe(next);
			expect(size).toBeGreaterThan(0);
			expect(size).toBeLessThanOrEqual(CLUSTER_QUADS);
			for (let q = next; q < next + size; q++)
				expect((quads[q * 2 + 1] >>> 11) & 7).toBe(spans[i * 2 + 1] >>> 8);
			next += size;
		}
		expect(next).toBe(total);
	});

	test('коробка пучка вмещает углы всех его граней: иначе видимое пропало бы с экрана', () => {
		const quads = checkers();
		const { count, spans, boxes } = buildClusters(quads);
		for (let i = 0; i < count; i++)
			for (let q = spans[i * 2]; q < spans[i * 2] + (spans[i * 2 + 1] & 255); q++)
				for (const corner of unpackQuad(quads, q).corners)
					for (let axis = 0; axis < 3; axis++) {
						expect(corner[axis]).toBeGreaterThanOrEqual(boxes[i * 6 + axis]);
						expect(corner[axis]).toBeLessThanOrEqual(boxes[i * 6 + 3 + axis]);
					}
	});

	test('пустой список — ни одного пучка', () => {
		expect(buildClusters(new Uint32Array(0))).toMatchObject({ count: 0, quads: 0 });
	});
});
