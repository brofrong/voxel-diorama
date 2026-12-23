import { PATCH_SCALE, patchNoise } from '../engine/voxel/patches.ts';
import type { LiveMaterials, LiveScene } from './live.ts';
import { voxelHash } from './noise.ts';
import { linear } from './scene.ts';

const RUST = linear('#c23a12');
const ORANGE = linear('#e8801a');
const GOLD = linear('#f2bd35');
const PINK = linear('#ffd3e2');
const CREAM = linear('#fff4c2');
const SNOW = linear('#eef4ff');

const smoothstep = (a: number, b: number, x: number): number => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/**
 * Цвет вокселя: оттенок из палитры, разброс `vary`, сезонная листва и снег — зеркало
 * материалов движка (render/materials.ts). `sky` — видимость неба над гранью.
 */
export function surfaceColor(
	s: LiveScene,
	m: LiveMaterials,
	material: number,
	x: number,
	y: number,
	z: number,
	up: boolean,
	onWorld: boolean,
	sky: number,
	out: Float64Array,
): void {
	const cx = x + 4096;
	const cy = y + 4096;
	const cz = z + 4096;
	let r = m.color[material * 3];
	let g = m.color[material * 3 + 1];
	let b = m.color[material * 3 + 2];
	const vary = m.vary[material];
	const foliage = m.foliage[material];
	const snowy = s.winter > 0 && up && onWorld && m.emissive[material] <= 0.01;
	if (vary === 0 && !snowy && (foliage === 0 || s.spring + s.autumn + s.winter === 0)) {
		out[0] = r;
		out[1] = g;
		out[2] = b;
		return;
	}
	const h1 = voxelHash(cx, cy, cz);
	const h2 = (h1 * 4096) % 1;
	const patch = patchNoise(cx * PATCH_SCALE, cy * PATCH_SCALE, cz * PATCH_SCALE);
	const shade = Math.max(0, 1 + vary * ((h1 - 0.5) * 1.6 + patch * 0.9));
	const warm = vary * (h2 - 0.5 + patch * 0.4) * 0.5;
	r *= shade * (1 + warm);
	g *= shade;
	b *= shade * (1 - warm);

	if (foliage > 0) {
		const luma = (r * 0.3 + g * 0.6 + b * 0.1) * 1.5 + 0.03;
		if (s.spring > 0) {
			const petal = h2 >= 0.965;
			const tint = (h1 * 37) % 1 >= 0.5 ? CREAM : PINK;
			const k = foliage * s.spring;
			r += ((petal ? tint[0] : r * 1.12) - r) * k;
			g += ((petal ? tint[1] : g * 1.25) - g) * k;
			b += ((petal ? tint[2] : b * 0.8) - b) * k;
		}
		if (s.autumn > 0) {
			const k = Math.min(1, Math.max(0, patch * 0.9 + 0.5 + (h1 - 0.5) * 0.5));
			const a = smoothstep(0.1, 0.5, k);
			const c = smoothstep(0.5, 0.95, k);
			const power = luma * 1.9 + 0.15;
			const w = foliage * s.autumn;
			const tone = (n: number): number => {
				const warmTone = RUST[n] + (ORANGE[n] - RUST[n]) * a;
				return (warmTone + (GOLD[n] - warmTone) * c) * power;
			};
			r += (tone(0) - r) * w;
			g += (tone(1) - g) * w;
			b += (tone(2) - b) * w;
		}
		if (s.winter > 0) {
			const w = foliage * s.winter;
			const grey = luma * 0.5;
			r += ((grey + (r - grey) * 0.45) * 1.05 - r) * w;
			g += ((grey + (g - grey) * 0.45) * 0.98 - g) * w;
			b += ((grey + (b - grey) * 0.45) * 0.85 - b) * w;
		}
	}
	if (snowy) {
		const drift = sky * 1.25 - 0.35 + (h1 - 0.5) * 0.35 + patch * 0.25;
		const k = s.winter * smoothstep(0.05, 0.25, drift - (1 - s.winter) * 0.8);
		r += (SNOW[0] - r) * k;
		g += (SNOW[1] - g) * k;
		b += (SNOW[2] - b) * k;
	}
	out[0] = r;
	out[1] = g;
	out[2] = b;
}
