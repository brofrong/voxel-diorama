import type { Vec3 } from '../engine/types.ts';

/** Размытие миниатюры `tiltShift` → настоящая линза: чем ближе камера, тем заметнее. */
export function lens(camera: { position: Vec3; target: Vec3; tiltShift: number }): number {
	const distance = Math.hypot(...camera.position.map((v, k) => v - camera.target[k]));
	return camera.tiltShift * distance * 0.008;
}
