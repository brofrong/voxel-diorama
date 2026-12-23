import type { Material, Vec3 } from '../engine/types.ts';
import { encodeWorld, type Surface } from '../engine/voxel/vxb.ts';
import type { VoxelWorld } from '../engine/voxel/world.ts';
import { gridFromWorld } from '../tracer/grid.ts';
import { bakeLight } from '../tracer/light-bake.ts';
import { WorldBuilder } from './builder/world-builder.ts';
import type { Diorama } from './schema.ts';

/**
 * Жёсткого предела нет: мир грузится кусками, а даль рисуется упрощённо. Но с этих отметок зритель
 * уже заметит, что диорама тяжёлая: файл — по загрузке, грани — по видеокарте и памяти.
 */
export const HEAVY_BYTES = 4 * 1024 * 1024;
export const HEAVY_QUADS = 12_000_000;

export interface BakeStats {
	voxels: number;
	chunks: number;
	/** Сколько разных материалов реально стоит в мире. */
	materials: number;
	/** Материалы палитры диорамы, которые не использованы. */
	unusedPalette: string[];
	outOfBounds: number;
	anchors: number;
	/** Мелких вокселей (`w.detail`). */
	detailVoxels: number;
}

export interface BakeResult {
	world: VoxelWorld;
	materials: Material[];
	/** Имена материалов, индексы как в `materials`. */
	names: string[];
	stats: BakeStats;
	anchors: Record<string, Vec3>;
	detail: VoxelWorld | null;
}

export function bakeDiorama(d: Diorama): BakeResult {
	const w = new WorldBuilder(d.size, d.palette, d.seed);
	try {
		d.build(w);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`ошибка в build() диорамы «${d.meta.title}»: ${message}`, { cause: error });
	}
	w.world.pruneEmpty();
	const detail = w.detailWorld;
	detail?.pruneEmpty();
	const used = w.world.usedMaterials();
	for (const id of detail?.usedMaterials() ?? []) used.add(id);
	return {
		world: w.world,
		materials: [...w.materialList],
		names: [...w.materialNames],
		anchors: w.anchors,
		detail,
		stats: {
			voxels: w.world.countVoxels(),
			chunks: w.world.chunks.size,
			materials: used.size,
			// Палитра диорамы регистрируется первой: её материал i имеет индекс i + 1.
			unusedPalette: Object.keys(d.palette).filter((_, i) => !used.has(i + 1)),
			outOfBounds: w.outOfBounds + w.detailOutOfBounds,
			detailVoxels: detail?.countVoxels() ?? 0,
			anchors: Object.keys(w.anchors).length,
		},
	};
}

/** Чего мир стоит зрителю: размер файла и грани на видеокарте. */
export interface Weight extends Surface {
	bytes: number;
}

export async function bakeToVxb(
	d: Diorama,
): Promise<{ bytes: Uint8Array; stats: BakeStats & Weight; result: BakeResult }> {
	const result = bakeDiorama(d);
	const light = bakeLight(gridFromWorld(result.world), result.materials, result.detail);
	const { bytes, surface } = await encodeWorld({ ...result, light });
	return { bytes, stats: { ...result.stats, ...surface, bytes: bytes.length }, result };
}

export function bakeWarnings(stats: BakeStats & Weight): string[] {
	const warnings: string[] = [];
	if (stats.voxels === 0) warnings.push('мир пустой — build() не поставил ни одного вокселя');
	if (stats.outOfBounds > 0) {
		warnings.push(`${stats.outOfBounds} вокселей за границами size отброшено`);
	}
	if (stats.unusedPalette.length > 0) {
		warnings.push(`неиспользуемые материалы палитры: ${stats.unusedPalette.join(', ')}`);
	}
	if (stats.bytes > HEAVY_BYTES) {
		const mb = stats.bytes / 1024 / 1024;
		const seconds = Math.ceil((mb * 8) / 20);
		warnings.push(
			`.vxb весит ${mb.toFixed(1)} МБ — на мобильном интернете (20 Мбит/с) это ${seconds} с загрузки`,
		);
	}
	if (stats.quads > HEAVY_QUADS) {
		const millions = (stats.quads / 1e6).toFixed(1);
		warnings.push(
			`${millions} млн граней — телефонам и слабым видеокартам будет тяжело; больше всего их дают мелкие воксели (w.detail) в траве и листве`,
		);
	}
	return warnings;
}
