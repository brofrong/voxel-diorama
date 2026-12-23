/** Шум поверхностей — тот же хеш, что `hash()` в TSL: оттенки вокселей совпадают с движком. */
export function hash(seed: number): number {
	const state = (Math.imul(seed >>> 0, 747796405) + 2891336453) >>> 0;
	const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
	return (((word >>> 22) ^ word) >>> 0) / 4294967296;
}

/** Случайное число вокселя — зеркало `voxelNoise` из `engine/render/materials.ts`. */
export function voxelHash(x: number, y: number, z: number): number {
	return hash(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791));
}
