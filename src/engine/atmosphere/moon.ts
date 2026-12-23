import { mulberry32 } from './random.ts';

/** Сторона карты луны в «вокселях» — у большой луны видны и край ступеньками, и кратеры. */
export const MOON_CELLS = 40;
/** Большая луна у горизонта — тёплая, как в жизни. */
export const MOON_TINT = '#f7dfb2';
/** До скольких радиусов от центра луны звёзд не видно: их забивает ореол. */
export const MOON_CLEAR = 1.7;
/** Во сколько раз карта с ореолом шире самого диска. */
export const MOON_HALO = 3;

/**
 * Лик большой луны: яркость 1..255 по клеткам, 0 — вне диска. Одна карта на движок и трассировщик.
 */
export function moonMap(seed: number): Uint8Array {
	const rnd = mulberry32(seed ^ 0x3d00_1007);
	const n = MOON_CELLS;
	const c = n / 2;
	const craters = Array.from({ length: 9 }, () => {
		const a = rnd() * Math.PI * 2;
		const d = Math.sqrt(rnd()) * c * 0.86;
		return { x: c + Math.cos(a) * d, y: c + Math.sin(a) * d, r: 1.2 + rnd() ** 2 * 6 };
	});
	// Моря — большие мягкие пятна потемнее.
	const seas = Array.from({ length: 4 }, () => ({
		x: c + (rnd() - 0.5) * n * 0.7,
		y: c + (rnd() - 0.5) * n * 0.7,
		r: 6 + rnd() * 6,
	}));
	const map = new Uint8Array(n * n);
	for (let y = 0; y < n; y++) {
		for (let x = 0; x < n; x++) {
			const px = x + 0.5;
			const py = y + 0.5;
			const r = Math.hypot(px - c, py - c) / c;
			if (r > 1) continue;
			let v = 0.97 - 0.1 * r ** 4;
			for (const s of seas) if (Math.hypot(px - s.x, py - s.y) < s.r) v -= 0.12;
			for (const k of craters) {
				const d = Math.hypot(px - k.x, py - k.y) / k.r;
				if (d < 0.8) v -= 0.13;
				else if (d < 1.1) v += 0.05;
			}
			v += (rnd() - 0.5) * 0.045;
			map[y * n + x] = Math.max(1, Math.min(255, Math.round(v * 255)));
		}
	}
	return map;
}

/** Яркость ореола на расстоянии r от центра, в радиусах луны. */
export const moonHalo = (r: number): number => {
	const t = Math.min(1, Math.max(0, (r - 0.9) / (MOON_HALO - 0.9)));
	return 0.3 * (1 - t) ** 3;
};
