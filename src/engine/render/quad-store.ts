import { texture } from 'three/tsl';
import { DataTexture, NearestFilter, RGIntegerFormat, UnsignedIntType } from 'three/webgpu';

import type { QuadData } from '../voxel/mesher.ts';

/** Граней в строке текстуры: степень двойки, её знает и шейдер. */
export const STORE_SHIFT = 12;
export const STORE_WIDTH = 1 << STORE_SHIFT;
const FIRST_ROWS = 32;

/**
 * Отрезки начинаются с номеров, кратных четырём: номер уходит в шейдер дробным числом, а подряд оно
 * различает только первые 16 млн граней. С шагом 4 точности хватает на всю текстуру.
 */
const ALIGN = 4;
const aligned = (count: number): number => Math.ceil(count / ALIGN) * ALIGN;

/**
 * Грани всех мешей в одной текстуре: тексель — одна грань (8 байт). Вершины берут их по номеру,
 * поэтому меш — это просто отрезок текстуры, и видеокарта получает его одним сплошным куском.
 * Прежний способ, «экземпляр на каждую грань», на Apple GPU вдвое медленнее.
 */
export class QuadStore {
	/** Узел шейдера: текстура под ним меняется, когда хранилище растёт. */
	readonly node;
	private texture: DataTexture;
	/** Растёт, когда содержимое изменилось: см. `VoxelMaterial`. */
	version = 0;
	private data = new Uint32Array(STORE_WIDTH * FIRST_ROWS * 2);
	/** Занято граней, считая дыры. */
	end = 0;
	private readonly free: Array<{ at: number; count: number }> = [];

	constructor() {
		this.texture = this.createTexture();
		this.node = texture(this.texture);
	}

	/** Кладёт грани и возвращает номер первой. */
	add(quads: QuadData): number {
		const count = aligned(quads.length / 2);
		const hole = this.free.findIndex((h) => h.count >= count);
		let at: number;
		if (hole >= 0) {
			const range = this.free[hole];
			at = range.at;
			range.at += count;
			range.count -= count;
			if (range.count === 0) this.free.splice(hole, 1);
		} else {
			at = this.end;
			this.end += count;
			this.reserve(this.end);
		}
		this.data.set(quads, at * 2);
		this.texture.needsUpdate = true;
		this.version++;
		return at;
	}

	/** Отрезок больше не нужен: его займут следующие грани. */
	remove(at: number, count: number): void {
		if (count > 0) this.free.push({ at, count: aligned(count) });
	}

	/** Готовит место под столько граней, чтобы не расти по пути. */
	reserve(count: number): void {
		const had = this.data.length / 2 / STORE_WIDTH;
		if (count <= had * STORE_WIDTH) return;
		// С запасом под сущности, но не вдвое: у больших миров это сотня мегабайт.
		const rows = Math.ceil(Math.max(count / STORE_WIDTH, had) * 1.25);
		const next = new Uint32Array(rows * STORE_WIDTH * 2);
		next.set(this.data);
		this.data = next;
		this.texture.dispose();
		this.texture = this.createTexture();
		this.node.value = this.texture;
	}

	private createTexture(): DataTexture {
		const rows = this.data.length / 2 / STORE_WIDTH;
		const grid = new DataTexture(this.data, STORE_WIDTH, rows, RGIntegerFormat, UnsignedIntType);
		grid.minFilter = NearestFilter;
		grid.magFilter = NearestFilter;
		grid.unpackAlignment = 4;
		grid.needsUpdate = true;
		return grid;
	}

	dispose(): void {
		this.texture.dispose();
	}
}
