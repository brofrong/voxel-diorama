import { describe, expect, test } from 'bun:test';

import { CHUNK, PAD_VOLUME, padIndex } from './constants.ts';
import { meshChunk, type Quad, quadCount as quads, type QuadData, unpackQuad } from './mesher.ts';
import { buildPaletteLUT } from './palette.ts';

const lut = buildPaletteLUT([
	{ color: '#ff0000', emissive: 0, kind: 'solid', vary: 0 }, // 1
	{ color: '#00ff00', emissive: 0, kind: 'solid', vary: 0 }, // 2
	{ color: '#0000ff', emissive: 0, kind: 'water', vary: 0 }, // 3
	{ color: '#ffffff', emissive: 2, kind: 'solid', vary: 0 }, // 4
]);

function padded(voxels: Array<[number, number, number, number]>): Uint8Array {
	const out = new Uint8Array(PAD_VOLUME);
	for (const [x, y, z, m] of voxels) out[padIndex(x, y, z)] = m;
	return out;
}

const all = (m: QuadData | null): Quad[] =>
	Array.from({ length: quads(m) }, (_, i) => unpackQuad(m as QuadData, i));

describe('meshChunk', () => {
	test('один воксель — 6 квадов по 8 байт', () => {
		const mesh = meshChunk(padded([[0, 0, 0, 1]]), lut, [0, 0, 0]);
		expect(quads(mesh.opaque)).toBe(6);
		expect(mesh.opaque?.byteLength).toBe(48);
		expect(mesh.water).toBeNull();
		expect(mesh.glass).toBeNull();
	});

	test('ряд одинаковых вокселей сливается в 6 квадов', () => {
		const mesh = meshChunk(
			padded([
				[0, 0, 0, 1],
				[1, 0, 0, 1],
				[2, 0, 0, 1],
			]),
			lut,
			[0, 0, 0],
		);
		expect(quads(mesh.opaque)).toBe(6);
	});

	test('разные материалы не сливаются', () => {
		const mesh = meshChunk(
			padded([
				[0, 0, 0, 1],
				[1, 0, 0, 2],
			]),
			lut,
			[0, 0, 0],
		);
		expect(quads(mesh.opaque)).toBe(10);
	});

	test('сплошной чанк — 6 квадов', () => {
		const voxels: Array<[number, number, number, number]> = [];
		for (let x = 0; x < CHUNK; x++)
			for (let y = 0; y < CHUNK; y++) for (let z = 0; z < CHUNK; z++) voxels.push([x, y, z, 1]);
		const mesh = meshChunk(padded(voxels), lut, [0, 0, 0]);
		expect(quads(mesh.opaque)).toBe(6);
		expect(Math.max(...all(mesh.opaque).flatMap((q) => q.corners.flat()))).toBe(CHUNK);
	});

	test('сосед из рамки скрывает грань', () => {
		const mesh = meshChunk(
			padded([
				[CHUNK - 1, 0, 0, 1],
				[CHUNK, 0, 0, 1],
			]),
			lut,
			[0, 0, 0],
		);
		expect(quads(mesh.opaque)).toBe(5);
	});

	test('origin сдвигает позиции в мировые координаты', () => {
		const mesh = meshChunk(padded([[0, 0, 0, 1]]), lut, [32, 0, 64]);
		const corners = all(mesh.opaque).flatMap((q) => q.corners);
		const xs = corners.map((c) => c[0]);
		const zs = corners.map((c) => c[2]);
		expect(Math.min(...xs)).toBe(32);
		expect(Math.min(...zs)).toBe(64);
	});

	test('треугольники смотрят наружу (обход против часовой)', () => {
		const list = all(meshChunk(padded([[0, 0, 0, 1]]), lut, [0, 0, 0]).opaque);
		expect(list).toHaveLength(6);
		for (const { corners, normal } of list) {
			for (const [a, b, c] of [
				[corners[0], corners[1], corners[2]],
				[corners[0], corners[2], corners[3]],
			]) {
				const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
				const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
				const n = [
					e1[1] * e2[2] - e1[2] * e2[1],
					e1[2] * e2[0] - e1[0] * e2[2],
					e1[0] * e2[1] - e1[1] * e2[0],
				];
				expect(n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2]).toBeGreaterThan(0);
			}
		}
	});

	test('граница твёрдого и воды: твёрдая грань рисуется, водная — нет', () => {
		const mesh = meshChunk(
			padded([
				[0, 0, 0, 1],
				[1, 0, 0, 3],
			]),
			lut,
			[0, 0, 0],
		);
		expect(quads(mesh.opaque)).toBe(6);
		expect(quads(mesh.water)).toBe(5);
	});

	test('AO: верх куба на плите освещён полностью, плита у куба затенена', () => {
		const voxels: Array<[number, number, number, number]> = [[1, 1, 1, 1]];
		for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) voxels.push([x, 0, z, 1]);
		const tops = all(meshChunk(padded(voxels), lut, [0, 0, 0]).opaque).filter(
			(q) => q.normal[1] === 1,
		);
		const at = (y: number) => tops.filter((q) => q.corners[0][1] === y).flatMap((q) => q.ao);
		expect(at(2)).toEqual([3, 3, 3, 3]);
		expect(at(1).some((level) => level < 3)).toBe(true);
	});

	test('материал — в каждом прямоугольнике; крайние координаты и размеры не портят соседние поля', () => {
		const far = meshChunk(padded([[31, 31, 31, 4]]), lut, [992, 992, 992]).opaque;
		for (const q of all(far)) {
			expect(q.material).toBe(4);
			for (const c of q.corners.flat()) expect(c === 1023 || c === 1024).toBe(true);
			expect(q.ao).toEqual([3, 3, 3, 3]);
		}
	});
});
