import type { Vec3 } from '../types.ts';
import { ByteReader, ByteWriter, VxbError } from './bytes.ts';
import {
	CHUNK,
	CHUNK_MASK,
	CHUNK_SHIFT,
	CHUNK_VOLUME,
	chunkIndex,
	DETAIL,
	KIND_SOLID,
	KIND_TAKEN,
	PAD,
	padIndex,
} from './constants.ts';
import { meshChunk } from './mesher.ts';
import { type PaletteLUT, TAKEN } from './palette.ts';
import { joinMeshes, type MeshPart, meshParts } from './parts.ts';
import { type ChunkData, VoxelWorld } from './world.ts';

/** Сторона куска мира в чанках: меньше вызовов отрисовки, но отсечение ещё работает. */
const REGION = 2;
/** Она же в вокселях. */
export const REGION_SIZE = REGION * CHUNK;

/**
 * Кусок мира, которого хватает, чтобы построить его поверхность, ничего не зная о соседях: свои
 * чанки и кайма в один воксель вокруг. Начало куска лежит в чанке 1 (у мелкой сетки — в чанке
 * `DETAIL`), перед ним — место под кайму.
 */
export interface Region {
	/** Номер куска в мире. */
	coord: Vec3;
	near: VoxelWorld;
	/** Мелкие воксели. */
	fine: VoxelWorld | null;
}

export interface RegionMesh {
	/** Начало куска в мире. */
	start: Vec3;
	/** Чанки обычных вокселей на своих местах в мире: их читают клики, прогулка и частицы. */
	chunks: ChunkData[];
	/**
	 * Меши: размер вокселя и части, координаты — от начала куска. `level` — уровень упрощения
	 * мелких вокселей: 0 — как есть, дальше — вдвое крупнее, для взгляда издали.
	 */
	bodies: Array<{ scale: number; level: number; parts: MeshPart[] }>;
}

/** В мире меньше этого до мелких вокселей всегда близко: упрощать нечего. */
const COARSE_FROM = 320;
/** Сколько раз мелкие воксели укрупняются вдвое: до размера обычных. */
const COARSE_LEVELS = Math.log2(DETAIL);

/** Нужны ли миру упрощённые мелкие воксели. */
export const coarseLevels = (size: Vec3): number =>
	Math.max(...size) > COARSE_FROM ? COARSE_LEVELS : 0;

const emptyGrid = (scale: number): VoxelWorld => {
	const side = (REGION_SIZE + 2 * CHUNK) * scale;
	return new VoxelWorld([side, side, side]);
};

const STEP = [1, CHUNK, CHUNK * CHUNK] as const;

/**
 * Обходит квадрат `side`×`side` в плоскости `axis = at` чанками: `visit` получает чанк, номер
 * вокселя в нём и место в квадрате. Без поиска чанка на каждый воксель.
 */
function eachInLayer(
	axis: number,
	at: number,
	from: number,
	side: number,
	chunkAt: (coord: Vec3) => Uint8Array | null,
	visit: (data: Uint8Array, voxel: number, cell: number) => void,
): void {
	const u = (axis + 1) % 3;
	const v = (axis + 2) % 3;
	const coord: Vec3 = [0, 0, 0];
	coord[axis] = Math.floor(at / CHUNK);
	const depth = (at - coord[axis] * CHUNK) * STEP[axis];
	const last = from + side;
	for (let cv = Math.floor(from / CHUNK); cv * CHUNK < last; cv++)
		for (let cu = Math.floor(from / CHUNK); cu * CHUNK < last; cu++) {
			coord[u] = cu;
			coord[v] = cv;
			const data = chunkAt(coord);
			if (!data) continue;
			for (let b = Math.max(from, cv * CHUNK); b < Math.min(last, (cv + 1) * CHUNK); b++)
				for (let a = Math.max(from, cu * CHUNK); a < Math.min(last, (cu + 1) * CHUNK); a++)
					visit(
						data,
						depth + (a - cu * CHUNK) * STEP[u] + (b - cv * CHUNK) * STEP[v],
						a - from + (b - from) * side,
					);
		}
}

const chunkOf = (world: VoxelWorld, [x, y, z]: Vec3): Uint8Array | null =>
	world.chunks.get(VoxelWorld.key(x, y, z))?.data ?? null;

/** Шесть граней каймы: ось и координата снаружи, рядом — ближайшая внутри. */
function* skin(scale: number): Generator<{ axis: number; at: number; inner: number }> {
	const low = CHUNK * scale;
	const high = low + REGION_SIZE * scale;
	for (let axis = 0; axis < 3; axis++) {
		yield { axis, at: low - 1, inner: low };
		yield { axis, at: high, inner: high - 1 };
	}
}

/**
 * Отмечает в чанке мелкой сетки места, занятые непрозрачными вокселями мира: грани мелочи,
 * прижатые к стене или утопленные в землю, никто не увидит (у травы и лепнины их до четверти).
 */
export function markTaken(
	padded: Uint8Array,
	origin: Vec3,
	big: VoxelWorld,
	kinds: Uint8Array,
	/** Во сколько раз воксели этой сетки мельче обычных. */
	scale: number = DETAIL,
): void {
	if (kinds[TAKEN] !== KIND_TAKEN) return;
	const low = origin.map((o) => Math.floor((o - 1) / scale));
	const high = origin.map((o) => Math.floor((o + CHUNK) / scale));
	const span = (cell: number, axis: number): [number, number] => [
		Math.max(-1, cell * scale - origin[axis]),
		Math.min(CHUNK, cell * scale + scale - 1 - origin[axis]),
	];
	let chunk: Uint8Array | null = null;
	for (let cz = low[2]; cz <= high[2]; cz++)
		for (let cy = low[1]; cy <= high[1]; cy++)
			for (let cx = low[0]; cx <= high[0]; cx++) {
				// Чанк ищем раз на ряд, а не на каждый воксель.
				if (cx === low[0] || (cx & CHUNK_MASK) === 0)
					chunk = chunkOf(big, [cx >> CHUNK_SHIFT, cy >> CHUNK_SHIFT, cz >> CHUNK_SHIFT]);
				if (!chunk) continue;
				const id = chunk[chunkIndex(cx & CHUNK_MASK, cy & CHUNK_MASK, cz & CHUNK_MASK)];
				if (kinds[id] !== KIND_SOLID) continue;
				const [x0, x1] = span(cx, 0);
				const [y0, y1] = span(cy, 1);
				const [z0, z1] = span(cz, 2);
				for (let z = z0; z <= z1; z++)
					for (let y = y0; y <= y1; y++)
						for (let x = x0; x <= x1; x++) {
							const i = padIndex(x, y, z);
							if (padded[i] === 0) padded[i] = TAKEN;
						}
			}
}

/** Номера кусков, в которых что-то есть, от середины мира к краям: так они и грузятся. */
export function regionCoords(world: VoxelWorld, detail: VoxelWorld | null): Vec3[] {
	const found = new Map<string, Vec3>();
	const collect = (grid: VoxelWorld, side: number): void => {
		for (const { coord } of grid.chunks.values()) {
			const region = coord.map((c) => Math.floor(c / side)) as Vec3;
			found.set(region.join(','), region);
		}
	};
	collect(world, REGION);
	if (detail) collect(detail, REGION * DETAIL);
	const distance = ([x, , z]: Vec3): number =>
		((x + 0.5) * REGION_SIZE - world.size[0] / 2) ** 2 +
		((z + 0.5) * REGION_SIZE - world.size[2] / 2) ** 2;
	return [...found.values()].sort(
		(a, b) => distance(a) - distance(b) || a[2] - b[2] || a[1] - b[1] || a[0] - b[0],
	);
}

/**
 * Замуровывает невидимое: воксель, закрытый со всех шести сторон, получает материал предыдущего.
 * Его цвета никто не увидит, а ряды одинаковых вокселей сжимаются в разы лучше.
 */
function conceal(data: Uint8Array, padded: Uint8Array, kinds: Uint8Array): Uint8Array {
	const out = data.slice();
	const wall = (i: number): boolean => {
		const kind = kinds[padded[i]];
		return kind === KIND_SOLID || kind === KIND_TAKEN;
	};
	for (let i = 1; i < CHUNK_VOLUME; i++) {
		if (kinds[data[i]] !== KIND_SOLID || kinds[out[i - 1]] !== KIND_SOLID) continue;
		const p = padIndex(i % CHUNK, Math.floor(i / CHUNK) % CHUNK, Math.floor(i / STEP[2]));
		if (
			wall(p - 1) &&
			wall(p + 1) &&
			wall(p - PAD) &&
			wall(p + PAD) &&
			wall(p - PAD * PAD) &&
			wall(p + PAD * PAD)
		)
			out[i] = out[i - 1];
	}
	return out;
}

/** Вырезает кусок из мира вместе с каймой. */
export function cutRegion(
	world: VoxelWorld,
	detail: VoxelWorld | null,
	coord: Vec3,
	kinds: Uint8Array,
): Region {
	// Из соседей важно только то, что закрывает обзор: чем именно — всё равно.
	const wall = kinds.indexOf(KIND_SOLID);
	const cut = (source: VoxelWorld, scale: number): VoxelWorld => {
		const grid = emptyGrid(scale);
		const side = REGION * scale;
		const first = coord.map((c) => c * side) as Vec3;
		for (let z = 0; z < side; z++)
			for (let y = 0; y < side; y++)
				for (let x = 0; x < side; x++) {
					const at: Vec3 = [first[0] + x, first[1] + y, first[2] + z];
					const data = chunkOf(source, at);
					if (!data?.some((id) => id !== 0)) continue;
					const padded = source.extractPadded(...at);
					if (scale > 1) markTaken(padded, at.map((c) => c * CHUNK) as Vec3, world, kinds);
					grid.setChunk([x + scale, y + scale, z + scale], conceal(data, padded, kinds));
				}
		if (grid.chunks.size === 0 && scale > 1) return grid;
		const width = REGION_SIZE * scale + 2;
		const from = CHUNK * scale - 1;
		const shift = first.map((c) => c - scale) as Vec3;
		const outside = (c: Vec3): Uint8Array | null =>
			chunkOf(source, [c[0] + shift[0], c[1] + shift[1], c[2] + shift[2]]);
		for (const { axis, at, inner } of skin(scale)) {
			// Соседа, рядом с которым своих вокселей нет, никто не спросит. Обычные воксели нужны все:
			// по ним проверяются ещё и мелкие.
			let touched: Uint8Array | null = null;
			if (scale > 1) {
				touched = new Uint8Array(width * width);
				eachInLayer(
					axis,
					inner,
					from,
					width,
					(c) => chunkOf(grid, c),
					(data, voxel, cell) => {
						if (data[voxel] === 0) return;
						for (let dv = -width; dv <= width; dv += width)
							for (let du = -1; du <= 1; du++) {
								const near = cell + dv + du;
								if (near >= 0 && near < width * width) (touched as Uint8Array)[near] = 1;
							}
					},
				);
			}
			const cells = new Uint8Array(width * width);
			eachInLayer(axis, at, from, width, outside, (data, voxel, cell) => {
				const id = data[voxel];
				if (id === 0 || (touched && touched[cell] === 0)) return;
				cells[cell] = kinds[id] === KIND_SOLID ? wall : id;
			});
			putLayer(grid, axis, at, from, width, cells);
		}
		return grid;
	};
	const near = cut(world, 1);
	const fine = detail ? cut(detail, DETAIL) : null;
	return { coord, near, fine: fine && fine.chunks.size > 0 ? fine : null };
}

function takeLayer(
	grid: VoxelWorld,
	axis: number,
	at: number,
	from: number,
	side: number,
): Uint8Array {
	const cells = new Uint8Array(side * side);
	eachInLayer(
		axis,
		at,
		from,
		side,
		(c) => chunkOf(grid, c),
		(data, voxel, cell) => {
			cells[cell] = data[voxel];
		},
	);
	return cells;
}

function putLayer(
	grid: VoxelWorld,
	axis: number,
	at: number,
	from: number,
	side: number,
	cells: Uint8Array,
): void {
	const make = (c: Vec3): Uint8Array => {
		const known = chunkOf(grid, c);
		if (known) return known;
		const data = new Uint8Array(CHUNK_VOLUME);
		grid.setChunk(c, data);
		return data;
	};
	if (!cells.some((id) => id !== 0)) return;
	eachInLayer(axis, at, from, side, make, (data, voxel, cell) => {
		if (cells[cell] !== 0) data[voxel] = cells[cell];
	});
}

/** Свои чанки куска по порядку, без каймы. */
function* ownChunks(
	grid: VoxelWorld,
	scale: number,
): Generator<{ index: number; at: Vec3; data: Uint8Array }> {
	const side = REGION * scale;
	for (let index = 0; index < side ** 3; index++) {
		const at: Vec3 = [index % side, Math.floor(index / side) % side, Math.floor(index / side ** 2)];
		const data = chunkOf(grid, [at[0] + scale, at[1] + scale, at[2] + scale]);
		if (data) yield { index, at, data };
	}
}

/** Повторы одного материала: длины и сами материалы — отдельно, так они лучше сжимаются. */
class RunWriter {
	private readonly lengths = new ByteWriter();
	private readonly ids = new ByteWriter();
	private id = 0;
	private length = 0;

	put(cells: Uint8Array): void {
		for (let i = 0; i < cells.length; i++) {
			if (cells[i] !== this.id) {
				this.flush();
				this.id = cells[i];
			}
			this.length++;
		}
	}

	private flush(): void {
		if (this.length === 0) return;
		this.lengths.varint(this.length);
		this.ids.u8(this.id);
		this.length = 0;
	}

	save(w: ByteWriter): void {
		this.flush();
		w.u32(this.ids.length);
		w.u32(this.lengths.length);
		w.raw(this.lengths.bytes());
		w.raw(this.ids.bytes());
	}
}

class RunReader {
	private readonly lengths: ByteReader;
	private readonly ids: Uint8Array;
	private next = 0;
	private id = 0;
	private left = 0;

	constructor(
		r: ByteReader,
		private readonly materials: number,
	) {
		const count = r.u32();
		this.lengths = new ByteReader(r.raw(r.u32()));
		this.ids = r.raw(count);
	}

	take(count: number): Uint8Array {
		const cells = new Uint8Array(count);
		for (let at = 0; at < count;) {
			if (this.left === 0) {
				if (this.next >= this.ids.length) throw new VxbError('повреждённый чанк в .vxb');
				this.id = this.ids[this.next++];
				this.left = this.lengths.varint();
				if (this.id > this.materials) throw new VxbError('повреждённый чанк в .vxb');
			}
			const n = Math.min(this.left, count - at);
			if (this.id !== 0) cells.fill(this.id, at, at + n);
			at += n;
			this.left -= n;
		}
		return cells;
	}

	end(): void {
		if (this.left > 0 || this.next < this.ids.length)
			throw new VxbError('повреждённый чанк в .vxb');
	}
}

const gridsOf = ({ near, fine }: Region): Array<[VoxelWorld, number]> =>
	fine
		? [
				[near, 1],
				[fine, DETAIL],
			]
		: [[near, 1]];

export function packRegion(region: Region): Uint8Array {
	const w = new ByteWriter();
	for (const c of region.coord) w.u16(c);
	const grids = gridsOf(region);
	w.u8(grids.length);
	const runs = new RunWriter();
	for (const [grid, scale] of grids) {
		const chunks = [...ownChunks(grid, scale)];
		w.u16(chunks.length);
		for (const { index, data } of chunks) {
			w.u16(index);
			runs.put(data);
		}
		const from = CHUNK * scale - 1;
		for (const { axis, at } of skin(scale))
			runs.put(takeLayer(grid, axis, at, from, REGION_SIZE * scale + 2));
	}
	runs.save(w);
	return w.bytes();
}

export function unpackRegion(bytes: Uint8Array, materials: number): Region {
	const r = new ByteReader(bytes);
	const coord: Vec3 = [r.u16(), r.u16(), r.u16()];
	const lists = Array.from({ length: r.u8() }, () =>
		Array.from({ length: r.u16() }, () => r.u16()),
	);
	if (lists.length < 1 || lists.length > 2) throw new VxbError('повреждённый кусок мира в .vxb');
	const runs = new RunReader(r, materials);
	const grids = lists.map((list, i) => {
		const scale = i === 0 ? 1 : DETAIL;
		const side = REGION * scale;
		const grid = emptyGrid(scale);
		for (const index of list) {
			if (index >= side ** 3) throw new VxbError('повреждённый чанк в .vxb');
			grid.setChunk(
				[
					(index % side) + scale,
					(Math.floor(index / side) % side) + scale,
					Math.floor(index / side ** 2) + scale,
				],
				runs.take(CHUNK_VOLUME),
			);
		}
		const from = CHUNK * scale - 1;
		const width = REGION_SIZE * scale + 2;
		for (const { axis, at } of skin(scale))
			putLayer(grid, axis, at, from, width, runs.take(width * width));
		return grid;
	});
	runs.end();
	return { coord, near: grids[0], fine: grids[1] ?? null };
}

/** Возвращает свои чанки куска на их места в мире. */
export function regionChunks(region: Region, grid: 'near' | 'fine' = 'near'): ChunkData[] {
	const source = region[grid];
	if (!source) return [];
	const scale = grid === 'near' ? 1 : DETAIL;
	const first = region.coord.map((c) => c * REGION * scale);
	return Array.from(ownChunks(source, scale), ({ at, data }) => ({
		coord: [first[0] + at[0], first[1] + at[1], first[2] + at[2]],
		data,
	}));
}

/**
 * Вдвое более крупные воксели: занят тот, где заполнено хотя бы три из восьми, материал — самый
 * частый. Кайма не нужна: на стыке с куском другой детализации грани должны быть у обоих.
 */
function halve(grid: VoxelWorld, scale: number): VoxelWorld {
	const next = scale / 2;
	const out = emptyGrid(next);
	const tally = new Uint8Array(256);
	const found = new Uint8Array(8);
	for (const { at, data } of ownChunks(grid, scale)) {
		const to: Vec3 = [(at[0] >> 1) + next, (at[1] >> 1) + next, (at[2] >> 1) + next];
		// Чанк укрупнённой сетки собирается из восьми.
		let half = chunkOf(out, to);
		if (!half) {
			half = new Uint8Array(CHUNK_VOLUME);
			out.setChunk(to, half);
		}
		const shift = chunkIndex(
			((at[0] & 1) * CHUNK) / 2,
			((at[1] & 1) * CHUNK) / 2,
			((at[2] & 1) * CHUNK) / 2,
		);
		for (let z = 0; z < CHUNK; z += 2)
			for (let y = 0; y < CHUNK; y += 2)
				for (let x = 0; x < CHUNK; x += 2) {
					const from = chunkIndex(x, y, z);
					let filled = 0;
					let best = 0;
					for (let c = 0; c < 8; c++) {
						const id = data[from + (c & 1) + ((c >> 1) & 1) * STEP[1] + (c >> 2) * STEP[2]];
						if (id === 0) continue;
						found[filled++] = id;
						if (++tally[id] > tally[best]) best = id;
					}
					if (filled >= 3) half[shift + chunkIndex(x >> 1, y >> 1, z >> 1)] = best;
					for (let c = 0; c < filled; c++) tally[found[c]] = 0;
				}
	}
	return out;
}

/** Строит поверхность куска; `coarse` — сколько уровней упрощения добавить (`coarseLevels`). */
export function meshRegion(region: Region, lut: PaletteLUT, coarse = 0): RegionMesh {
	const grids = gridsOf(region).map(([grid, scale]) => ({ grid, scale, level: 0 }));
	if (region.fine)
		for (let level = 1; level <= coarse; level++) {
			const { grid, scale } = grids[grids.length - 1];
			grids.push({ grid: halve(grid, scale), scale: scale / 2, level });
		}
	const bodies = grids.flatMap(({ grid, scale, level }) => {
		const meshes = Array.from(ownChunks(grid, scale), ({ at }) => {
			const inGrid: Vec3 = [at[0] + scale, at[1] + scale, at[2] + scale];
			const padded = grid.extractPadded(...inGrid);
			if (grid !== region.near)
				markTaken(padded, inGrid.map((c) => c * CHUNK) as Vec3, region.near, lut.kinds, scale);
			return meshChunk(padded, lut, at.map((c) => c * CHUNK) as Vec3);
		});
		const parts = meshParts(joinMeshes(meshes));
		return parts.length > 0 ? [{ scale: 1 / scale, level, parts }] : [];
	});
	return {
		start: region.coord.map((c) => c * REGION_SIZE) as Vec3,
		chunks: regionChunks(region),
		bodies,
	};
}

/** Буферы куска для передачи из воркера без копирования. */
export function regionTransferables({ chunks, bodies }: RegionMesh): ArrayBuffer[] {
	const buffers = new Set<ArrayBuffer>();
	for (const { data } of chunks) buffers.add(data.buffer as ArrayBuffer);
	for (const { parts } of bodies)
		for (const { quads, clusters } of parts) {
			buffers.add(quads.buffer as ArrayBuffer);
			if (!clusters) continue;
			buffers.add(clusters.spans.buffer as ArrayBuffer);
			buffers.add(clusters.boxes.buffer as ArrayBuffer);
		}
	return [...buffers];
}
