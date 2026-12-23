import type { Vec3 } from '../../engine/types.ts';
import { rotateFootprint } from '../anchors.ts';
import { type Model, modelIndex } from './model.ts';
import type { Rotation } from './world-builder.ts';

export const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

/**
 * Переносит непустые воксели модели так, что `at` — её нижний центр. ids — индексы материалов
 * модели в палитре мира. Возвращает якоря модели в координатах сетки, куда она поставлена.
 */
export function stampModel(
	source: Model,
	at: Vec3,
	rotate: Rotation,
	ids: readonly number[],
	write: (x: number, y: number, z: number, id: number) => void,
): Record<string, Vec3> {
	const [sx, sy, sz] = source.size;
	const sideways = rotate === 90 || rotate === 270;
	const footX = sideways ? sz : sx;
	const footZ = sideways ? sx : sz;
	const ox = Math.floor(at[0]) - Math.floor(footX / 2);
	const oy = Math.floor(at[1]);
	const oz = Math.floor(at[2]) - Math.floor(footZ / 2);
	for (let z = 0; z < sz; z++) {
		for (let x = 0; x < sx; x++) {
			// Поворачиваем центр вокселя — получаем центр целевого.
			const [rx, rz] = rotateFootprint(x + 0.5, z + 0.5, sx, sz, rotate);
			const tx = ox + Math.floor(rx);
			const tz = oz + Math.floor(rz);
			for (let y = 0; y < sy; y++) {
				const local = source.data[modelIndex(source.size, x, y, z)];
				if (local !== 0) write(tx, oy + y, tz, ids[local - 1]);
			}
		}
	}
	const anchors: Record<string, Vec3> = {};
	for (const [key, p] of Object.entries(source.anchors)) {
		const [rx, rz] = rotateFootprint(p[0], p[2], sx, sz, rotate);
		anchors[key] = [ox + rx, oy + p[1], oz + rz];
	}
	return anchors;
}
