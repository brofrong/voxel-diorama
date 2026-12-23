import type { EmitterSpec, Material, Vec3 } from '../types.ts';
import { hexToRgb8 } from '../voxel/palette.ts';

export type Season = 'default' | 'spring' | 'autumn' | 'winter';
export const SEASONS: readonly Season[] = ['default', 'spring', 'autumn', 'winter'];

export interface SeasonWeights {
	spring: number;
	autumn: number;
	winter: number;
}

export const seasonWeights = (season: Season): SeasonWeights => ({
	spring: season === 'spring' ? 1 : 0,
	autumn: season === 'autumn' ? 1 : 0,
	winter: season === 'winter' ? 1 : 0,
});

const ramp = (a: number, b: number, x: number): number =>
	Math.min(1, Math.max(0, (x - a) / (b - a)));

/**
 * Насколько материал — трава или листва (0..1): насыщенный жёлто-зелёный. Холодная тёмная
 * зелень (хвоя, бирюза) почти не меняется — ели осенью остаются зелёными.
 */
export function foliageWeight(m: Material): number {
	if (m.kind !== 'solid' || m.emissive > 0) return 0;
	const [r, g, b] = hexToRgb8(m.color).map((v) => v / 255);
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const chroma = max - min;
	if (max !== g || chroma < 0.06) return 0;
	const hue = 60 * (2 + (b - r) / chroma);
	const saturation = chroma / max;
	return ramp(62, 78, hue) * (1 - ramp(128, 150, hue)) * ramp(0.15, 0.35, saturation);
}

/** Снегопад зимнего сезона над всей диорамой. */
export function snowfall(size: Vec3, seed: number): EmitterSpec {
	const [sx, sy, sz] = size;
	const speed = 2.2;
	return {
		id: 'season-snow',
		seed,
		count: Math.min(5000, Math.round(sx * sz * 0.09)),
		lifetime: (sy * 1.1) / speed,
		origin: [sx / 2, sy * 1.05, sz / 2],
		extent: [sx / 2, 0, sz / 2],
		velocity: [0, -speed, 0],
		jitter: [0.4, 0.5, 0.4],
		gravity: 0,
		wind: { amp: 0.9, freq: 0.6 },
		size: [0.2, 0.2],
		color: ['#ffffff', '#ffffff'],
		emissive: 0.1,
		opacity: 1,
		stretch: 1,
		blink: false,
		groundRelative: false,
		groundCull: true,
		nightOnly: false,
		attach: null,
		offset: [0, 0, 0],
	};
}
