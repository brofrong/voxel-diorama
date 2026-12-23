import type { Material, Vec3 } from '../types.ts';
import { ByteReader, ByteWriter, deflate, inflate, VxbError } from './bytes.ts';
import { DETAIL, MAX_MATERIALS } from './constants.ts';
import { type LightVolume, packedLightSize, packLight, unpackLight } from './light-volume.ts';
import { buildPaletteLUT, hexToRgb8, KIND_CODE, KIND_NAME, rgb8ToHex } from './palette.ts';
import {
	coarseLevels,
	cutRegion,
	meshRegion,
	packRegion,
	REGION_SIZE,
	regionChunks,
	regionCoords,
	unpackRegion,
} from './region.ts';
import { VoxelWorld } from './world.ts';

export { VxbError } from './bytes.ts';

/**
 * Файл — подпись и независимо сжатые блоки, перед каждым его длина: описание мира, карта света,
 * дальше куски мира от середины к краям. Кусок распаковывается и превращается в поверхность, не
 * дожидаясь остальных, поэтому мир строится, пока файл ещё качается.
 */
export const VXB_VERSION = 5;
const MAGIC = [0x56, 0x58, 0x42]; // "VXB"
const SIGNATURE = 4;
/** Блоки до кусков мира: описание и свет. */
const FIRST_REGION = 2;

export interface VxbData {
	world: VoxelWorld;
	/** Материал `i` хранится в вокселях как индекс `i + 1`. */
	materials: Material[];
	/** Именованные точки мира (якоря). */
	anchors?: Record<string, Vec3>;
	/** Мелкие воксели (`w.detail`): тот же мир на сетке в DETAIL раз чаще; палитра общая. */
	detail?: VoxelWorld | null;
	/** Запечённый свет. */
	light?: LightVolume | null;
}

/** Сколько граней у мира, считая упрощённые: от этого зависят скорость и память. */
export interface Surface {
	quads: number;
	/** Пучков непрозрачных граней. */
	clusters: number;
}

export interface VxbHead extends Surface {
	size: Vec3;
	materials: Material[];
	anchors: Record<string, Vec3>;
	/** Сколько кусков мира в файле. */
	regions: number;
	hasDetail: boolean;
}

function packHead(head: VxbHead): Uint8Array {
	const w = new ByteWriter();
	for (const n of head.size) w.u16(n);
	w.u8(head.materials.length);
	for (const m of head.materials) {
		for (const channel of hexToRgb8(m.color)) w.u8(channel);
		w.u8(KIND_CODE[m.kind]);
		w.f32(m.emissive);
		w.f32(m.vary);
	}
	const anchors = Object.entries(head.anchors).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	if (anchors.length > 65535) throw new VxbError('слишком много якорей');
	w.u16(anchors.length);
	const encoder = new TextEncoder();
	for (const [name, p] of anchors) {
		const bytes = encoder.encode(name);
		if (bytes.length > 255) throw new VxbError(`слишком длинное имя якоря "${name}"`);
		w.u8(bytes.length);
		w.raw(bytes);
		for (const n of p) w.f32(n);
	}
	w.u32(head.regions);
	w.u8(head.hasDetail ? 1 : 0);
	w.u32(head.quads);
	w.u32(head.clusters);
	return w.bytes();
}

export async function readHead(block: Uint8Array): Promise<VxbHead> {
	const r = new ByteReader(await inflate(block));
	const size: Vec3 = [r.u16(), r.u16(), r.u16()];
	const materials = Array.from({ length: r.u8() }, (_, i): Material => {
		const color = rgb8ToHex(r.u8(), r.u8(), r.u8());
		const kind = KIND_NAME[r.u8()];
		if (!kind) throw new VxbError(`неизвестный вид материала #${i + 1}`);
		const emissive = Math.round(r.f32() * 1000) / 1000;
		const vary = Math.round(r.f32() * 1000) / 1000;
		return { color, emissive, kind, vary };
	});
	const anchors: Record<string, Vec3> = {};
	const decoder = new TextDecoder();
	const count = r.u16();
	for (let i = 0; i < count; i++) {
		const name = decoder.decode(r.raw(r.u8()));
		anchors[name] = [r.f32(), r.f32(), r.f32()];
	}
	return {
		size,
		materials,
		anchors,
		regions: r.u32(),
		hasDetail: r.u8() === 1,
		quads: r.u32(),
		clusters: r.u32(),
	};
}

function packLightBlock(light: LightVolume | null): Uint8Array {
	const w = new ByteWriter();
	w.u8(light ? 1 : 0);
	if (light) {
		w.u8(light.cell);
		for (const n of light.dims) w.u16(n);
		w.f32(light.glowScale);
		w.raw(packLight(light));
	}
	return w.bytes();
}

export async function readLight(block: Uint8Array): Promise<LightVolume | null> {
	const r = new ByteReader(await inflate(block));
	if (r.u8() === 0) return null;
	const cell = r.u8();
	const dims: Vec3 = [r.u16(), r.u16(), r.u16()];
	const glowScale = r.f32();
	return unpackLight(cell, dims, glowScale, r.raw(packedLightSize(dims)));
}

/** Кусок мира из сжатого блока. `size` — размер мира: чужого куска в нём быть не может. */
export async function readRegion(block: Uint8Array, materials: number, size: Vec3) {
	const region = unpackRegion(await inflate(block), materials);
	if (region.coord.some((c, k) => c * REGION_SIZE >= size[k]))
		throw new VxbError('повреждённый кусок мира в .vxb');
	return region;
}

export async function encodeVxb(data: VxbData): Promise<Uint8Array> {
	return (await encodeWorld(data)).bytes;
}

/** Кодирует мир и заодно считает его грани. */
export async function encodeWorld({
	world,
	materials,
	anchors = {},
	detail = null,
	light = null,
}: VxbData): Promise<{ bytes: Uint8Array; surface: Surface }> {
	if (materials.length > MAX_MATERIALS) {
		throw new VxbError(`слишком много материалов: ${materials.length} (максимум ${MAX_MATERIALS})`);
	}
	const lut = buildPaletteLUT(materials);
	const surface: Surface = { quads: 0, clusters: 0 };
	const regions: Uint8Array[] = [];
	for (const coord of regionCoords(world, detail)) {
		const region = cutRegion(world, detail, coord, lut.kinds);
		const { chunks, bodies } = meshRegion(region, lut, coarseLevels(world.size));
		if (chunks.length === 0 && !region.fine) continue;
		for (const { parts } of bodies)
			for (const { quads, clusters } of parts) {
				surface.quads += quads.length / 2;
				surface.clusters += clusters?.count ?? 0;
			}
		regions.push(await deflate(packRegion(region)));
	}
	const head = packHead({
		size: world.size,
		materials,
		anchors,
		regions: regions.length,
		hasDetail: detail !== null && detail.chunks.size > 0,
		...surface,
	});
	const w = new ByteWriter();
	for (const byte of MAGIC) w.u8(byte);
	w.u8(VXB_VERSION);
	for (const block of [await deflate(head), await deflate(packLightBlock(light)), ...regions]) {
		w.u32(block.length);
		w.raw(block);
	}
	return { bytes: w.bytes(), surface };
}

/** Режет поток байтов на блоки по мере скачивания. */
export class BlockReader {
	private rest = new Uint8Array(0);
	private started = false;

	/** Блоки, которые пришли целиком. */
	push(bytes: Uint8Array): Uint8Array[] {
		const all = new Uint8Array(this.rest.length + bytes.length);
		all.set(this.rest);
		all.set(bytes, this.rest.length);
		let at = 0;
		if (!this.started) {
			if (all.length < SIGNATURE) {
				this.rest = all;
				return [];
			}
			if (MAGIC.some((byte, i) => all[i] !== byte)) throw new VxbError('это не файл .vxb');
			if (all[3] !== VXB_VERSION) {
				throw new VxbError(
					`неподдерживаемая версия .vxb: ${all[3]} (ожидается ${VXB_VERSION}) — перезапеките диораму`,
				);
			}
			this.started = true;
			at = SIGNATURE;
		}
		const view = new DataView(all.buffer);
		const blocks: Uint8Array[] = [];
		while (at + 4 <= all.length) {
			const end = at + 4 + view.getUint32(at, true);
			if (end > all.length) break;
			blocks.push(all.slice(at + 4, end));
			at = end;
		}
		this.rest = all.slice(at);
		return blocks;
	}

	/** Файл кончился: всё ли в нём было. */
	end(): void {
		if (!this.started) throw new VxbError('это не файл .vxb');
		if (this.rest.length > 0) throw new VxbError('файл .vxb обрезан');
	}
}

/** Читает файл целиком: проверки, трассировщик, тесты. Сайт грузит мир кусками. */
export async function decodeVxb(input: ArrayBuffer | Uint8Array): Promise<Required<VxbData>> {
	const reader = new BlockReader();
	const blocks = reader.push(input instanceof Uint8Array ? input : new Uint8Array(input));
	reader.end();
	if (blocks.length < FIRST_REGION) throw new VxbError('файл .vxb обрезан');
	const { size, materials, anchors, regions, hasDetail } = await readHead(blocks[0]);
	if (blocks.length !== FIRST_REGION + regions) throw new VxbError('файл .vxb обрезан');
	const light = await readLight(blocks[1]);
	const world = new VoxelWorld(size);
	const detail = hasDetail
		? new VoxelWorld([size[0] * DETAIL, size[1] * DETAIL, size[2] * DETAIL])
		: null;
	for (const block of blocks.slice(FIRST_REGION)) {
		const region = await readRegion(block, materials.length, size);
		for (const { coord, data } of regionChunks(region)) world.setChunk(coord, data);
		for (const { coord, data } of regionChunks(region, 'fine')) detail?.setChunk(coord, data);
	}
	return { world, materials, anchors, detail, light };
}
