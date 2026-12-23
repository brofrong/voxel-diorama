import type { Vec3 } from '../types.ts';
import type { VoxelWorld } from '../voxel/world.ts';

export interface VoxelHit {
	voxel: Vec3;
	material: number;
	distance: number;
}

/** Первый непустой воксель на луче (направление нормировано). */
export function pickVoxel(
	world: VoxelWorld,
	origin: Vec3,
	direction: Vec3,
	maxDistance: number,
): VoxelHit | null {
	// До входа в коробку мира шагать незачем.
	let t0 = 0;
	let t1 = maxDistance;
	for (let k = 0; k < 3; k++) {
		if (direction[k] === 0) {
			if (origin[k] < 0 || origin[k] >= world.size[k]) return null;
			continue;
		}
		const a = -origin[k] / direction[k];
		const b = (world.size[k] - origin[k]) / direction[k];
		t0 = Math.max(t0, Math.min(a, b));
		t1 = Math.min(t1, Math.max(a, b));
	}
	if (t0 >= t1) return null;
	const cell: Vec3 = [0, 0, 0];
	const next: Vec3 = [0, 0, 0];
	for (let k = 0; k < 3; k++) {
		const p = origin[k] + direction[k] * (t0 + 1e-6);
		cell[k] = Math.min(world.size[k] - 1, Math.max(0, Math.floor(p)));
		next[k] =
			direction[k] === 0
				? Infinity
				: (cell[k] + (direction[k] > 0 ? 1 : 0) - origin[k]) / direction[k];
	}
	let t = t0;
	while (t < t1) {
		const material = world.get(cell[0], cell[1], cell[2]);
		if (material !== 0) return { voxel: cell, material, distance: t };
		const k = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
		t = next[k];
		cell[k] += direction[k] > 0 ? 1 : -1;
		next[k] += Math.abs(1 / direction[k]);
	}
	return null;
}

/** Расстояние по лучу до сферы или null. */
export function pickSphere(
	origin: Vec3,
	direction: Vec3,
	center: Vec3,
	radius: number,
): number | null {
	const o = [origin[0] - center[0], origin[1] - center[1], origin[2] - center[2]];
	const b = o[0] * direction[0] + o[1] * direction[1] + o[2] * direction[2];
	const c = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - radius * radius;
	const d = b * b - c;
	if (d < 0) return null;
	const t = -b - Math.sqrt(d);
	if (t >= 0) return t;
	return c < 0 ? 0 : null;
}
