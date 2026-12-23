import { describe, expect, test } from 'bun:test';

import { PAD_VOLUME, padIndex } from '../voxel/constants.ts';
import { meshChunk, type QuadData } from '../voxel/mesher.ts';
import { buildPaletteLUT } from '../voxel/palette.ts';
import { facesEye, facesShade, splitFaces } from './voxel-group.ts';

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

	test('камера между вокселями видит и правую грань левого, и левую — правого', () => {
		expect(facesEye(1, 3, 4)).toBe(true);
		expect(facesEye(0, 6, 4)).toBe(true);
		expect(facesEye(1, 3, 1)).toBe(false);
		expect(facesEye(0, 6, 9)).toBe(false);
	});

	test('тени рисуют отвёрнутые от солнца грани', () => {
		expect(facesShade(3, 0.8)).toBe(false);
		expect(facesShade(2, 0.8)).toBe(true);
	});
});
