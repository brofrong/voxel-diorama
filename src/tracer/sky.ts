import { MOON_CELLS, MOON_CLEAR, MOON_HALO, moonHalo } from '../engine/atmosphere/moon.ts';
import type { LiveSky } from './live.ts';
import { STAR_CELLS, starCell } from './scene.ts';

const smoothstep = (a: number, b: number, x: number): number => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

const RAYLEIGH = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
const MIE_COLOR = [0.451084, 0.681483, 1];
const OZONE = [0.3125, 1, 0.04375];

/** Цвет «настоящего» неба: та же модель рассеяния, что в SkyMesh движка (без его облаков). */
function realistic(
	sky: LiveSky,
	x: number,
	y: number,
	z: number,
	disc: boolean,
	out: Float64Array,
): void {
	const sx = sky.sunDirection[0];
	const sy = sky.sunDirection[1];
	const sz = sky.sunDirection[2];
	const angle = Math.min(1, Math.max(-1, sy));
	const energy = 1000 * Math.max(0, 1 - Math.exp(-(1.6110731556870734 - Math.acos(angle)) / 1.5));
	const sunCos = Math.max(0, angle);
	const airMass = 1 / Math.sqrt(sunCos * sunCos + 0.004);
	const fade = 1 - Math.min(1, Math.max(0, 1 - Math.exp(sy)));
	const rayleigh = Math.max(0, 1.2 - (1 - fade));
	const mie = 0.434 * 0.2 * 2.5 * 10e-18 * 4.0790479543861094e14 * 0.005;
	const cosZenith = Math.max(0, y);
	const inverse = 1 / (cosZenith + 0.02739 / (cosZenith * (cosZenith * 26 + 18.6) + 1));
	const cosTheta = x * sx + y * sy + z * sz;
	const c = cosTheta * smoothstep(-0.15, 0, y) * 0.5 + 0.5;
	const rPhase = 0.05968310365946075 * (1 + c * c);
	const g = 0.8;
	const inv = 1 / Math.sqrt(Math.max(1e-4, 1 - 2 * g * cosTheta + g * g));
	const mPhase = 0.07957747154594767 * (1 - g * g) * inv * inv * inv * smoothstep(-0.06, 0, y);
	const low = Math.min(1, Math.max(0, 1 - sy)) ** 5;
	const mu2 = Math.min(1, Math.max(0, 1 - ((1 - cosTheta) * 2) / 0.0093 ** 2));
	const sun = disc && y > 0 ? smoothstep(0, 0.1, mu2) : 0;
	for (let k = 0; k < 3; k++) {
		const e = Math.exp(-OZONE[k] * 0.016 * airMass) * energy;
		const br = RAYLEIGH[k] * rayleigh;
		const bm = mie * MIE_COLOR[k];
		const fex = Math.exp(-(br * 8400 * inverse + bm * 1250 * inverse));
		const ratio = (br * rPhase + bm * mPhase) / (br + bm);
		const base = Math.max(0, e * ratio * (1 - fex));
		const glow = 1 + (Math.sqrt(Math.max(0, e * ratio * fex)) - 1) * low;
		const lin = base * Math.sqrt(base) * glow;
		out[k] =
			lin * 0.04 +
			(k === 1 ? 0.0003 : k === 2 ? 0.00075 : 0) +
			0.004 * fex +
			// Яркость диска ограничена: тонмаппинг всё равно сделает его белым.
			Math.min(40, e * fex) * sun;
	}
}

/** Что видит луч, ушедший в небо. `sharp` — со звёздами и диском (прямой взгляд). */
export function skyColor(
	sky: LiveSky,
	x: number,
	y: number,
	z: number,
	sharp: boolean,
	out: Float64Array,
): void {
	if (sky.kind === 'solid') {
		out[0] = sky.solid[0];
		out[1] = sky.solid[1];
		out[2] = sky.solid[2];
		return;
	}
	if (sky.kind === 'realistic') realistic(sky, x, y, z, sharp, out);
	else {
		const k = smoothstep(-0.05, 0.6, y);
		out[0] = sky.horizon[0] + (sky.zenith[0] - sky.horizon[0]) * k;
		out[1] = sky.horizon[1] + (sky.zenith[1] - sky.horizon[1]) * k;
		out[2] = sky.horizon[2] + (sky.zenith[2] - sky.horizon[2]) * k;
	}
	const m = sky.moon;
	const nearMoon = m.length > 0 && x * m[0] + y * m[1] + z * m[2] > Math.cos(m[3] * MOON_CLEAR);
	if (sharp && !nearMoon && sky.starList.length > 0 && y > 0) {
		const cell = starCell(x, y, z);
		if (cell < STAR_CELLS ** 3) {
			for (let i = sky.starStart[cell]; i < sky.starStart[cell + 1]; i++) {
				const s = sky.starList[i] * 4;
				const dx = x - sky.stars[s];
				const dy = y - sky.stars[s + 1];
				const dz = z - sky.stars[s + 2];
				const r = sky.stars[s + 3];
				if (dx * dx + dy * dy + dz * dz < r * r) {
					out[0] += (1 - out[0]) * sky.night;
					out[1] += (1 - out[1]) * sky.night;
					out[2] += (1 - out[2]) * sky.night;
				}
			}
		}
	}
	for (let i = 0; i < sky.discs.length; i += 8) {
		const cos = x * sky.discs[i] + y * sky.discs[i + 1] + z * sky.discs[i + 2];
		if (cos <= 0) continue;
		const r = Math.sqrt(Math.max(0, 2 - 2 * cos)) / sky.discs[i + 3];
		const a = (1 - smoothstep(0.92, 1.08, r)) * sky.discs[i + 7];
		if (a <= 0) continue;
		for (let k = 0; k < 3; k++) out[k] += (sky.discs[i + 4 + k] - out[k]) * a;
	}
	if (sky.moon.length > 0) moonColor(sky, x, y, z, out);
}

/** Большая луна: тот же квадрат, повёрнутый к камере, что и в движке. */
function moonColor(sky: LiveSky, x: number, y: number, z: number, out: Float64Array): void {
	const m = sky.moon;
	const cos = x * m[0] + y * m[1] + z * m[2];
	if (cos <= 0) return;
	// Точка на плоскости луны: вправо и вверх от её центра, в радиусах диска.
	const flat = Math.sqrt(m[0] * m[0] + m[2] * m[2]);
	const rx = -m[2] / flat;
	const rz = m[0] / flat;
	const u = (x * rx + z * rz) / cos / m[3];
	const v = (y * flat - (m[1] * (x * m[0] + z * m[2])) / flat) / cos / m[3];
	const r = Math.sqrt(u * u + v * v);
	if (r >= MOON_HALO) return;
	const cx = Math.floor((u * 0.5 + 0.5) * MOON_CELLS);
	const cy = Math.floor((v * 0.5 + 0.5) * MOON_CELLS);
	const inside = cx >= 0 && cy >= 0 && cx < MOON_CELLS && cy < MOON_CELLS;
	const face = inside ? sky.moonMap[cy * MOON_CELLS + cx] / 255 : 0;
	const a = (face > 0 ? 1 : moonHalo(r)) * m[7];
	const shade = face > 0 ? face * face : 1;
	for (let k = 0; k < 3; k++) out[k] += (m[4 + k] * shade - out[k]) * a;
}
