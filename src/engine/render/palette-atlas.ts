import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three/webgpu';

import { foliageWeight } from '../atmosphere/seasons.ts';
import type { Material } from '../types.ts';
import { buildPaletteLUT } from '../voxel/palette.ts';

const ROWS = 256;
const WIDTH = 512;

/**
 * Палитры всех моделей в одной текстуре: строка — набор материалов, два текселя на материал:
 * (r, g, b, свечение) и (разброс оттенка, «листва» 0..1, —, —). Строка 0 — мир.
 */
export class PaletteAtlas {
	readonly texture: DataTexture;
	/** Растёт со сменой цветов — см. `VoxelMaterial`. */
	version = 0;
	private readonly data = new Float32Array(WIDTH * ROWS * 4);
	private readonly rows = new Map<string, number>();
	private next = 1;

	constructor() {
		this.texture = new DataTexture(this.data, WIDTH, ROWS, RGBAFormat, FloatType);
		this.texture.magFilter = NearestFilter;
		this.texture.minFilter = NearestFilter;
		this.texture.needsUpdate = true;
		this.version++;
	}

	setWorld(materials: readonly Material[]): void {
		this.write(0, materials);
	}

	/** Строка палитры модели; одинаковые палитры делят одну строку. */
	rowFor(materials: readonly Material[]): number {
		const key = JSON.stringify(materials);
		const known = this.rows.get(key);
		if (known !== undefined) return known;
		if (this.next >= ROWS) throw new Error(`разных палитр моделей больше ${ROWS - 1}`);
		const row = this.next++;
		this.rows.set(key, row);
		this.write(row, materials);
		return row;
	}

	/** Сущности пересозданы — их строки больше не нужны. */
	resetModels(): void {
		this.rows.clear();
		this.next = 1;
	}

	private write(row: number, materials: readonly Material[]): void {
		const lut = buildPaletteLUT(materials);
		const from = row * WIDTH * 4;
		this.data.fill(0, from, from + WIDTH * 4);
		materials.forEach((material, i) => {
			const id = i + 1;
			const at = from + id * 8;
			this.data.set(lut.colors.subarray(id * 3, id * 3 + 3), at);
			this.data[at + 3] = lut.emissive[id];
			this.data[at + 4] = lut.vary[id];
			this.data[at + 5] = foliageWeight(material);
		});
		this.texture.needsUpdate = true;
		this.version++;
	}

	dispose(): void {
		this.texture.dispose();
	}
}
