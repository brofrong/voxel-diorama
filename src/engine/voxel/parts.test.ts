import { describe, expect, test } from 'bun:test';

import { PAD_VOLUME, padIndex } from './constants.ts';
import { meshChunk, type QuadData, unpackQuad } from './mesher.ts';
import { buildPaletteLUT } from './palette.ts';
import { meshParts, QUADS_PER_MESH, splitFaces } from './parts.ts';

const lut = buildPaletteLUT([{ color: '#ff0000', emissive: 0, kind: 'solid', vary: 0 }]);
/** Два отдельных вокселя: (2, 3, 4) и (6, 3, 4). */
const quads = (() => {
	const padded = new Uint8Array(PAD_VOLUME);
	padded[padIndex(2, 3, 4)] = padded[padIndex(6, 3, 4)] = 1;
	return meshChunk(padded, lut, [0, 0, 0]).opaque as QuadData;
})();

describe('грани по направлениям', () => {
	test('мелкий меш не режется', () => {
		expect(splitFaces(quads)).toEqual([{ face: -1, plane: 0, quads }]);
	});

	test('плоскость набора — самая далёкая от взгляда: за ней не видно ни одной грани', () => {
		const sets = splitFaces(quads, 0);
		expect(sets.map(({ face, plane }) => [face, plane])).toEqual([
			[0, 6],
			[1, 3],
			[2, 3],
			[3, 4],
			[4, 4],
			[5, 5],
		]);
		expect(sets.reduce((sum, set) => sum + set.quads.length, 0)).toBe(quads.length);
	});

	test('сфера меша вмещает все углы; у воды пучков нет', () => {
		const [solid, water] = meshParts({ opaque: quads, water: quads, glass: null });
		const [x, y, z, radius] = solid.sphere;
		for (let i = 0; i < quads.length / 2; i++)
			for (const c of unpackQuad(quads, i).corners)
				expect(Math.hypot(c[0] - x, c[1] - y, c[2] - z)).toBeLessThanOrEqual(radius + 1e-6);
		expect(solid.clusters?.quads).toBe(quads.length / 2);
		expect(water.clusters).toBeNull();
	});

	test('меш длиннее общего индексного буфера режется на куски', () => {
		const many = new Uint32Array((QUADS_PER_MESH + 5) * 2);
		const parts = meshParts({ opaque: null, water: many, glass: null });
		expect(parts.map((p) => p.quads.length / 2)).toEqual([QUADS_PER_MESH, 5]);
	});
});
