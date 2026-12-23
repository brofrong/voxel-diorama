import { describe, expect, test } from 'bun:test';

import type { Material, Vec3 } from '../types.ts';
import { CHUNK, DETAIL, PAD_VOLUME, padIndex } from './constants.ts';
import { meshChunk, quadCount, type QuadData, unpackQuad } from './mesher.ts';
import { buildPaletteLUT, TAKEN } from './palette.ts';
import {
	coarseLevels,
	cutRegion,
	markTaken,
	meshRegion,
	packRegion,
	regionChunks,
	regionCoords,
	unpackRegion,
} from './region.ts';
import { VoxelWorld } from './world.ts';

const materials: Material[] = [
	{ color: '#808080', emissive: 0, kind: 'solid', vary: 0 },
	{ color: '#4060ff', emissive: 0, kind: 'water', vary: 0 },
	{ color: '#c08040', emissive: 0, kind: 'solid', vary: 0 },
	{ color: '#ffffff', emissive: 0, kind: 'glass', vary: 0 },
];
const lut = buildPaletteLUT(materials);

/** Повторяемый случайный мир с переходом через границу кусков (x = 64). */
function sample(): { world: VoxelWorld; detail: VoxelWorld } {
	let state = 11;
	const next = (): number => {
		state = (Math.imul(state, 1103515245) + 12345) >>> 0;
		return (state >>> 16) & 255;
	};
	const world = new VoxelWorld([96, 32, 80]);
	for (let z = 40; z < 80; z++)
		for (let y = 0; y < 10; y++)
			for (let x = 50; x < 80; x++) if (y < 3 || next() < 90) world.set(x, y, z, 1 + (next() % 4));
	const detail = new VoxelWorld([96 * DETAIL, 32 * DETAIL, 80 * DETAIL]);
	for (let z = 60 * DETAIL; z < 68 * DETAIL; z++)
		for (let y = 9 * DETAIL; y < 12 * DETAIL; y++)
			for (let x = 62 * DETAIL; x < 66 * DETAIL; x++)
				if (next() < 120) detail.set(x, y, z, 1 + (next() % 4));
	return { world, detail };
}

/** Единичные грани мира: место, направление, материал и AO — независимо от того, как их слили. */
function faces(quads: QuadData | null, start: Vec3, into: Map<string, string>): void {
	for (let i = 0; i < quadCount(quads); i++) {
		const { corners, normal, material, ao } = unpackQuad(quads as QuadData, i);
		const d = normal.findIndex((n) => n !== 0);
		const low = [0, 1, 2].map((k) => Math.min(...corners.map((c) => c[k])) + start[k]);
		const high = [0, 1, 2].map((k) => Math.max(...corners.map((c) => c[k])) + start[k]);
		high[d] = low[d] + 1;
		for (let z = low[2]; z < high[2]; z++)
			for (let y = low[1]; y < high[1]; y++)
				for (let x = low[0]; x < high[0]; x++) {
					const key = `${d}:${normal[d]}:${x},${y},${z}`;
					expect(into.has(key)).toBe(false);
					into.set(key, `${material}:${ao.join('')}`);
				}
	}
}

describe('куски мира', () => {
	test('поверхность по кускам — та же, что у мира целиком, в том числе на стыках', () => {
		const { world, detail } = sample();
		const whole = [new Map<string, string>(), new Map<string, string>()];
		[world, detail].forEach((grid, i) => {
			for (const { coord } of grid.chunks.values()) {
				const padded = grid.extractPadded(...coord);
				const start = coord.map((c) => c * CHUNK) as Vec3;
				if (i === 1) markTaken(padded, start, world, lut.kinds);
				const mesh = meshChunk(padded, lut, [0, 0, 0]);
				for (const quads of [mesh.opaque, mesh.water, mesh.glass]) faces(quads, start, whole[i]);
			}
		});
		const pieces = [new Map<string, string>(), new Map<string, string>()];
		const coords = regionCoords(world, detail);
		expect(coords.length).toBe(4);
		for (const coord of coords) {
			const packed = packRegion(cutRegion(world, detail, coord, lut.kinds));
			const { start, bodies } = meshRegion(unpackRegion(packed, materials.length), lut);
			for (const { scale, parts } of bodies)
				for (const { quads } of parts)
					faces(quads, start.map((s) => s / scale) as Vec3, pieces[scale === 1 ? 0 : 1]);
		}
		expect(whole[1].size).toBeGreaterThan(1000);
		expect(pieces).toEqual(whole);
	});

	test('упаковка туда-обратно: свои воксели на местах, у спрятанных может быть другой цвет', () => {
		const { world } = sample();
		for (const coord of regionCoords(world, null)) {
			const region = unpackRegion(packRegion(cutRegion(world, null, coord, lut.kinds)), 4);
			expect(region.fine).toBeNull();
			for (const chunk of regionChunks(region)) {
				const source = world.chunks.get(VoxelWorld.key(...chunk.coord))?.data;
				for (let i = 0; i < chunk.data.length; i++)
					expect(lut.kinds[chunk.data[i]]).toBe(lut.kinds[source?.[i] ?? 0]);
			}
		}
	});

	test('цвета внутри сплошного камня не хранятся: он сжимается, как одноцветный', () => {
		const world = new VoxelWorld([64, 64, 64]);
		for (let z = 0; z < 64; z++)
			for (let y = 0; y < 64; y++)
				for (let x = 0; x < 64; x++) {
					const edge = [x, y, z].some((c) => c === 0 || c === 63);
					world.set(x, y, z, edge || (x * 7 + y * 5 + z * 3) % 4 < 2 ? 1 : 3);
				}
		expect(packRegion(cutRegion(world, null, [0, 0, 0], lut.kinds)).length).toBeLessThan(2000);
	});

	test('упрощённые воксели: вдвое и вчетверо крупнее, на том же месте, тонкое исчезает', () => {
		const world = new VoxelWorld([64, 64, 64]);
		const detail = new VoxelWorld([256, 256, 256]);
		for (let z = 0; z < 8; z++)
			for (let y = 0; y < 8; y++) for (let x = 60; x < 68; x++) detail.set(x, y, z, x < 64 ? 1 : 3);
		detail.set(200, 200, 200, 1);
		const region = cutRegion(world, detail, [0, 0, 0], lut.kinds);
		expect(meshRegion(region, lut).bodies.map((b) => b.level)).toEqual([0]);
		const { bodies } = meshRegion(region, lut, 2);
		expect(bodies.map(({ level, scale }) => [level, scale])).toEqual([
			[0, 0.25],
			[1, 0.5],
			[2, 1],
		]);
		const box = (i: number): number[][] => {
			const corners = bodies[i].parts.flatMap(({ quads }) =>
				Array.from({ length: quads.length / 2 }, (_, q) => unpackQuad(quads, q).corners).flat(),
			);
			return [Math.min, Math.max].map((edge) =>
				[0, 1, 2].map((k) => edge(...corners.map((c) => c[k])) * bodies[i].scale),
			);
		};
		expect(box(0)[1]).toEqual([50.25, 50.25, 50.25]);
		for (const i of [1, 2]) {
			expect(box(i)).toEqual([
				[15, 0, 0],
				[17, 2, 2],
			]);
			const used = new Set(
				bodies[i].parts.flatMap(({ quads }) =>
					Array.from({ length: quads.length / 2 }, (_, q) => unpackQuad(quads, q).material),
				),
			);
			expect(used).toEqual(new Set([1, 3]));
		}
	});

	test('упрощение нужно только большим мирам', () => {
		expect(coarseLevels([256, 256, 256])).toBe(0);
		expect(coarseLevels([1024, 64, 256])).toBe(2);
	});

	test('куски идут от середины мира к краям', () => {
		const world = new VoxelWorld([320, 32, 64]);
		for (let x = 0; x < 320; x += 32) world.set(x, 0, 0, 1);
		expect(regionCoords(world, null).map(([x]) => x)).toEqual([2, 1, 3, 0, 4]);
	});
});

describe('markTaken', () => {
	test('грань мелочи, прижатая к вокселю мира, не рисуется, а сам он — не рисуется дважды', () => {
		const world = new VoxelWorld([16, 16, 16]);
		world.set(1, 0, 1, 1);
		world.set(3, 0, 1, 2);
		const small = new Uint8Array(PAD_VOLUME);
		// Мелкий воксель стоит на верхней грани большого.
		small[padIndex(DETAIL, DETAIL, DETAIL)] = 1;
		expect(quadCount(meshChunk(small, lut, [0, 0, 0]).opaque)).toBe(6);
		markTaken(small, [0, 0, 0], world, lut.kinds);
		expect(small[padIndex(DETAIL, DETAIL - 1, DETAIL)]).toBe(TAKEN);
		expect(small[padIndex(DETAIL, DETAIL, DETAIL)]).toBe(1);
		// Сквозь воду видно: её место свободно.
		expect(small[padIndex(DETAIL * 3, 0, DETAIL)]).toBe(0);
		const mesh = meshChunk(small, lut, [0, 0, 0]);
		expect(quadCount(mesh.opaque)).toBe(5);
		expect(mesh.water).toBeNull();
	});

	test('рамка чанка тоже знает о соседних вокселях мира', () => {
		const world = new VoxelWorld([32, 16, 16]);
		world.set(7, 0, 0, 1);
		const small = new Uint8Array(PAD_VOLUME);
		markTaken(small, [32, 0, 0], world, lut.kinds);
		expect(small[padIndex(-1, 0, 0)]).toBe(TAKEN);
		expect(small[padIndex(0, 0, 0)]).toBe(0);
	});
});
