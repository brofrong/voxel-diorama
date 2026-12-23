import { custom, type EntityInput, type MaterialInput, type Model, model, type Vec3 } from '#sdk';

import { PLANET, RING, RING_N, RING_U, RING_V } from './track.ts';

/** Небольшой собственный шум: модели строятся до `build`, где ещё нет `w.noise`. */
const hash = (x: number, y: number, z: number, seed: number): number => {
	let h = seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x1b873593) ^ Math.imul(z, 0x165667b1);
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const smooth = (t: number): number => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
function value(x: number, y: number, z: number, seed: number): number {
	const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
	const [u, v, w] = [smooth(x - i), smooth(y - j), smooth(z - k)];
	const c = (a: number, b: number, d: number): number => hash(i + a, j + b, k + d, seed);
	return lerp(
		lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
		lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
		w,
	);
}
function fbm(x: number, y: number, z: number, seed: number, octaves = 4): number {
	let [sum, amp, total] = [0, 1, 0];
	for (let o = 0; o < octaves; o++) {
		sum += amp * value(x * 2 ** o, y * 2 ** o, z * 2 ** o, seed + o * 101);
		total += amp;
		amp *= 0.5;
	}
	return sum / total;
}
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vec3): Vec3 => {
	const l = Math.hypot(...v);
	return [v[0] / l, v[1] / l, v[2] / l];
};
const mix = (a: string, b: string, k: number): string => {
	const ch = (h: string, i: number): number => Number.parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
	return `#${[0, 1, 2]
		.map((i) =>
			Math.round(lerp(ch(a, i), ch(b, i), k))
				.toString(16)
				.padStart(2, '0'),
		)
		.join('')}`;
};

/** Откуда светит звезда: сзади справа сверху — планета видна широким серпом. */
export const SUN: Vec3 = unit([0.44, 0.8, 0.28]);

// ── Планета ────────────────────────────────────────────────────────────────────────────────

const LEVELS = 7;
const BANDS = {
	deep: '#177f93',
	teal: '#2fb5b8',
	mint: '#9be8d2',
	sand: '#f2c878',
	storm: '#ffdf9a',
};
type Band = keyof typeof BANDS;
const planetPalette: Record<string, MaterialInput> = {
	rim: { color: '#ffe9c0', emissive: 0.9, vary: 0.03 },
	halo: { color: '#46c0c8', emissive: 0.5, vary: 0.05 },
};
for (const [name, color] of Object.entries(BANDS))
	for (let i = 0; i < LEVELS; i++) {
		const k = i / (LEVELS - 1);
		// Тень уходит в фиолетовый, а не в чёрный.
		planetPalette[`${name}${i}`] = {
			color: mix(mix('#2b1c5e', '#4a3490', k), color, k ** 0.85),
			emissive: 0.26 + 0.32 * k ** 1.5,
			vary: 0.05,
		};
	}

const P_SCALE = 3.05;
const P_R = PLANET.r / P_SCALE;

function planetColor(n: Vec3, x: number, y: number, z: number): string {
	// Широта — вдоль оси кольца, поэтому полосы лежат в одной плоскости с ним.
	const lat = dot(n, RING_N);
	const lon = Math.atan2(dot(n, RING_V), dot(n, RING_U));
	const swirl = 0.16 * (fbm(lon * 2.2 + 9, lat * 9, n[2] * 2, 7) - 0.5);
	const b = Math.sin((lat + swirl) * 15) + 0.7 * Math.sin((lat + swirl) * 34 + 1);
	// Великое пятно на освещённой стороне.
	const spot = Math.hypot((lon - 2.1) * 2.1, (lat - 0.3) * 4.6);
	let band: Band = b > 0.85 ? 'sand' : b > 0.25 ? 'mint' : b > -0.65 ? 'teal' : 'deep';
	if (spot < 0.62) band = Math.sin(spot * 24 - lon * 2) > -0.1 ? 'storm' : 'sand';
	else if (spot < 0.8) band = 'deep';
	const light = dot(n, SUN);
	const k = Math.min(1, Math.max(0.09, light * 1.15 + 0.37)) ** 0.85;
	const level = k * (LEVELS - 1) + (hash(x, y, z, 5) - 0.5) * 0.9;
	return `${band}${Math.min(LEVELS - 1, Math.max(0, Math.round(level)))}`;
}

/** Восьмая часть шара: модель не больше 64³. */
const octant = (sx: number, sy: number, sz: number): Model => {
	const size = Math.ceil(P_R) + 2;
	const at = (v: number, s: number): number => (s > 0 ? v + 0.5 : v + 0.5 - size);
	return model(
		{
			size: [size, size, size],
			palette: planetPalette,
			scale: P_SCALE,
			pivot: [sx > 0 ? 0 : size, sy > 0 ? 0 : size, sz > 0 ? 0 : size],
		},
		(m) => {
			for (let z = 0; z < size; z++)
				for (let y = 0; y < size; y++)
					for (let x = 0; x < size; x++) {
						const p: Vec3 = [at(x, sx), at(y, sy), at(z, sz)];
						const d = Math.hypot(...p);
						if (d > P_R || d < P_R - 2.5) continue;
						m.set([x, y, z], planetColor(unit(p), x * sx, y * sy, z * sz));
					}
		},
	);
};

/** Атмосфера: тонкий светящийся серп за освещённым краем, лицом к зрителю. */
const glowTile = (sx: number, sy: number): Model => {
	const size = 64;
	return model(
		{
			size: [size, size, 1],
			palette: planetPalette,
			scale: P_SCALE,
			pivot: [sx > 0 ? 0 : size, sy > 0 ? 0 : size, 0],
		},
		(m) => {
			for (let y = 0; y < size; y++)
				for (let x = 0; x < size; x++) {
					const [u, v] = [sx > 0 ? x + 0.5 : x + 0.5 - size, sy > 0 ? y + 0.5 : y + 0.5 - size];
					const d = Math.hypot(u, v) - P_R * 0.968;
					const lit = (u * SUN[0] + v * SUN[1]) / Math.hypot(u, v);
					// Ярче всего у самой звезды, к краям дуга сходит на нет.
					const thick = 7 * (lit / Math.hypot(SUN[0], SUN[1]) - 0.74);
					if (thick < 0.9 || d > thick || d < -1) continue;
					m.set([x, y, 0], d < thick * 0.45 ? 'rim' : 'halo');
				}
		},
	);
};

// ── Кольцо ─────────────────────────────────────────────────────────────────────────────────

const RING_PALETTE: Record<string, MaterialInput> = {
	bright: { color: '#ffd07a', emissive: 0.62, vary: 0.08 },
	gold: { color: '#e0a044', emissive: 0.45, vary: 0.1 },
	amber: { color: '#a8693c', emissive: 0.4, vary: 0.12 },
	plum: { color: '#6a3f86', emissive: 0.4, vary: 0.12 },
	dusk: { color: '#33235c', emissive: 0.3, vary: 0.1 },
	ice: { color: '#d8a05a', emissive: 0.5, vary: 0.08 },
	rail: { color: '#ffc65e', emissive: 0.8, vary: 0.04 },
};
const R_SCALE = 2.5;
const TILES = 4;
const TILE = Math.ceil((RING.outer * 2) / R_SCALE / TILES) + 1;

const ringTile = (i: number, j: number): Model =>
	model(
		{
			size: [TILE, 1, TILE],
			palette: RING_PALETTE,
			scale: R_SCALE,
			pivot: [(TILES / 2 - i) * TILE, 0.5, (TILES / 2 - j) * TILE],
		},
		(m) => {
			for (let z = 0; z < TILE; z++)
				for (let x = 0; x < TILE; x++) {
					const [gx, gz] = [x + 0.5 + (i - TILES / 2) * TILE, z + 0.5 + (j - TILES / 2) * TILE];
					const r = Math.hypot(gx, gz) * R_SCALE;
					if (r < RING.inner || r > RING.outer) continue;
					const h = hash(x + i * 97, 3, z + j * 97, 11);
					if (r > RING.rail - 8 && r < RING.rail + 5) {
						// Внешняя нить — та самая железная дорога.
						const a = (Math.atan2(gz, gx) * r) / R_SCALE;
						const side = Math.abs(r - RING.rail + 1.5);
						m.set([x, 0, z], side > 3 ? 'rail' : Math.abs(a % 3) < 1.4 ? 'ice' : 'amber');
						continue;
					}
					if (r > RING.rail - 14) continue;
					const k = (r - RING.inner) / (RING.rail - 14 - RING.inner);
					const b = fbm(k * 13, 1, 2, 21, 3) + 0.12 * (h - 0.5);
					const gap = Math.abs(k - 0.56) < 0.035 || (Math.abs(k - 0.22) < 0.02 && h > 0.2);
					if (gap || h > 1.32 - b * 0.75) continue;
					// Тень планеты на кольце.
					const p: Vec3 = [0, 1, 2].map(
						(c) => (RING_U[c] * gx + RING_V[c] * gz) * R_SCALE,
					) as unknown as Vec3;
					const along = dot(p, SUN);
					const off = Math.hypot(...p.map((v, c) => v - SUN[c] * along));
					if (along < 0 && off < PLANET.r + (h - 0.5) * 12) {
						m.set([x, 0, z], h > 0.5 ? 'dusk' : 'plum');
						continue;
					}
					m.set(
						[x, 0, z],
						b > 0.62 ? 'bright' : b > 0.5 ? 'gold' : b > 0.4 ? 'amber' : b > 0.3 ? 'plum' : 'dusk',
					);
				}
		},
	);

/** Поворот из осей кольца в углы Эйлера YXZ. */
const ringTurn: Vec3 = [
	-Math.asin(RING_V[1]),
	Math.atan2(RING_V[0], RING_V[2]),
	Math.atan2(RING_U[1], RING_N[1]),
];

// ── Туманность и звёзды ────────────────────────────────────────────────────────────────────

const NEBULA: Record<string, MaterialInput> = {
	ink: { color: '#0b0920', emissive: 0.4, vary: 0.05 },
	night: { color: '#130e32', emissive: 0.45, vary: 0.06 },
	violet: { color: '#21164a', emissive: 0.5, vary: 0.07 },
	purple: { color: '#361f66', emissive: 0.5, vary: 0.08 },
	magenta: { color: '#582c7a', emissive: 0.5, vary: 0.08 },
	rose: { color: '#7a3a80', emissive: 0.5, vary: 0.08 },
	ember: { color: '#a45c86', emissive: 0.5, vary: 0.08 },
	sea: { color: '#122c4a', emissive: 0.5, vary: 0.07 },
	aqua: { color: '#184a66', emissive: 0.5, vary: 0.08 },
	starDim: { color: '#9aa4e0', emissive: 1.4 },
	starWarm: { color: '#ffd9a0', emissive: 3.2 },
	starBright: { color: '#f2f6ff', emissive: 4.5 },
};
const DOME = { radius: 760, sides: 19, rows: 4, scale: 4 };

function nebulaColor(p: Vec3, h: number): string | null {
	// Верхний и нижний край купола тают крапом, иначе снизу видна граница панелей.
	const fade = Math.min(1, (p[1] + 420) / 200, (604 - p[1]) / 120);
	if (hash(Math.round(p[0]), Math.round(p[1]), Math.round(p[2]), 91) > fade * 1.3) return null;
	const q = unit([p[0], p[1] * 1.15, p[2]]);
	// Облачный рукав тянется наискось: слева снизу вправо вверх.
	const warp = fbm(q[0] * 2.4 + 5, q[1] * 2.4, q[2] * 2.4, 31) - 0.5;
	const arm = Math.exp(-(((q[1] - 0.12 - q[0] * 0.42 + warp * 0.7) / 0.24) ** 2));
	const n = fbm(q[0] * 5 + warp * 3, q[1] * 6, q[2] * 5, 47, 5);
	const dust = fbm(q[0] * 7 - 3, q[1] * 9 + warp * 4, q[2] * 7, 59, 4);
	// Звёзды гуще у рукава туманности и скоплениями, в стороне почти пусто.
	const crowd = 0.12 + 1.1 * arm * n + 1.6 * Math.max(0, dust - 0.56) * 4;
	const star =
		h > 1 - 0.0011 * crowd
			? 'starBright'
			: h > 1 - 0.0024 * crowd
				? 'starWarm'
				: h > 1 - 0.0085 * crowd
					? 'starDim'
					: null;
	if (star) return star;
	const j = (h - 0.5) * 0.13;
	const glow = arm * (0.35 + n * 1.2) - Math.max(0, dust - 0.52) * 2.6 * arm + j;
	const cold = fbm(q[0] * 2 + 20, q[1] * 2.6, q[2] * 2, 71, 4) + j;
	if (glow > 1.02) return 'ember';
	if (glow > 0.88) return 'rose';
	if (glow > 0.7) return 'magenta';
	if (glow > 0.52) return 'purple';
	if (cold > 0.7) return 'aqua';
	if (cold > 0.61) return 'sea';
	if (glow > 0.34 || cold > 0.56) return 'violet';
	return cold > 0.44 ? 'night' : 'ink';
}

function nebula(): EntityInput[] {
	const out: EntityInput[] = [];
	const { radius, sides, rows, scale } = DOME;
	const span = 64 * scale;
	for (let i = 0; i < sides; i++) {
		const a = (i / sides) * Math.PI * 2;
		const [ca, sa] = [Math.cos(a), Math.sin(a)];
		for (let j = 0; j < rows; j++) {
			const y0 = -420 + j * span;
			const panel = model(
				{ size: [64, 64, 1], palette: NEBULA, scale, pivot: [32, 0, 0.5] },
				(m) => {
					for (let y = 0; y < 64; y++)
						for (let x = 0; x < 64; x++) {
							const [u, v] = [(x - 31.5) * scale, y0 + (y + 0.5) * scale];
							const name = nebulaColor(
								[sa * radius + ca * u, v, ca * radius - sa * u],
								hash(x + i * 131, y + j * 77, 9, 13),
							);
							if (name) m.set([x, y, 0], name);
						}
				},
			);
			out.push({
				model: panel,
				at: [128 + sa * radius, y0, 128 + ca * radius],
				rotate: (a * 180) / Math.PI,
				onClick: 'none',
			});
		}
	}
	return out;
}

/** Звезда, выглядывающая из-за края планеты: ядро и корона. */
const sunburst = model(
	{
		size: [63, 63, 3],
		palette: {
			core: { color: '#fff0c0', emissive: 8 },
			ray: { color: '#ffcf78', emissive: 2.4 },
			far: { color: '#f0a04c', emissive: 1 },
			haloIn: { color: '#c8785c', emissive: 0.6, vary: 0.05 },
			haloOut: { color: '#7a3c70', emissive: 0.45, vary: 0.05 },
		},
		scale: 2.2,
		pivot: [31.5, 31.5, 1.5],
	},
	(m) => {
		for (let y = 0; y < 63; y++)
			for (let x = 0; x < 63; x++) {
				const [u, v] = [x - 31, y - 31];
				const r = Math.hypot(u, v);
				// Граница колец размыта крапом в один воксель.
				const d = r < 6 ? r : r + (hash(x, y, 1, 77) - 0.5) * 2;
				// Корона ровными кольцами: лучи за краем планеты выглядели бы обломанными.
				const name =
					d < 6 ? 'core' : d < 8 ? 'ray' : d < 10.5 ? 'far' : d < 13.5 ? 'haloIn' : 'haloOut';
				if (d < 17) m.set([x, y, 1], name);
			}
	},
);

/** Обломок пояса астероидов. */
const boulder = (seed: number, size: number, scale: number): Model =>
	model(
		{
			size: [size, size, size],
			scale,
			pivot: [size / 2, size / 2, size / 2],
			palette: {
				stone: { color: '#7462a4', vary: 0.1 },
				stoneDark: { color: '#544580', vary: 0.1 },
				stoneLight: { color: '#9a86c4', vary: 0.1 },
				vein: { color: '#48e6d6', emissive: 1.4 },
			},
		},
		(m) => {
			const c = size / 2;
			for (let z = 0; z < size; z++)
				for (let y = 0; y < size; y++)
					for (let x = 0; x < size; x++) {
						const [u, v, w] = [(x + 0.5 - c) / c, ((y + 0.5 - c) / c) * 1.25, (z + 0.5 - c) / c];
						const n = fbm(u * 1.7 + seed, v * 1.7, w * 1.7, seed, 4);
						if (Math.hypot(u, v, w) > 0.42 + n * 0.75) continue;
						const k = fbm(u * 4, v * 4, w * 4 + seed, seed + 3, 3);
						const vein = Math.abs(fbm(u * 2 + 7, v * 2, w * 2, seed + 9, 3) - 0.5) < 0.004;
						m.set(
							[x, y, z],
							vein ? 'vein' : k > 0.56 ? 'stoneLight' : k < 0.43 ? 'stoneDark' : 'stone',
						);
					}
		},
	);

const BELT: Array<[at: Vec3, seed: number, size: number, scale: number, turn: number]> = [
	[[-60, 150, -60], 3, 26, 1, 0.05],
	[[-96, 40, 40], 8, 40, 1.1, 0.03],
	[[-150, 190, -140], 13, 30, 1.2, -0.04],
	[[330, 40, 70], 21, 44, 1.1, -0.03],
	[[372, 214, -120], 34, 26, 1.3, 0.05],
	[[250, 22, 0], 55, 24, 1, 0.06],
	[[20, 8, 30], 89, 28, 1, -0.05],
	[[300, 170, -30], 5, 12, 1, 0.09],
	[[-30, 186, 40], 7, 12, 1, 0.08],
	[[-190, 90, -240], 17, 36, 1.8, 0.02],
];

export function heavens(): EntityInput[] {
	const [px, py, pz] = PLANET.c;
	const out: EntityInput[] = [...nebula()];
	for (const sx of [-1, 1])
		for (const sy of [-1, 1]) {
			for (const sz of [-1, 1])
				out.push({ model: octant(sx, sy, sz), at: [px, py, pz], onClick: 'none' });
			out.push({ model: glowTile(sx, sy), at: [px, py, pz + 47], onClick: 'none' });
		}
	for (let i = 0; i < TILES; i++)
		for (let j = 0; j < TILES; j++)
			out.push({
				model: ringTile(i, j),
				at: [px, py, pz],
				onClick: 'none',
				animate: custom((pose) => {
					pose.rotation = [ringTurn[0], ringTurn[1], ringTurn[2]];
				}),
			});
	out.push({
		model: sunburst,
		at: [px + PLANET.r * 0.5, py + PLANET.r * 1.02, pz - 40],
		onClick: 'none',
	});
	for (const [at, seed, size, scale, turn] of BELT)
		out.push({
			model: boulder(seed, size, scale),
			at,
			onClick: 'none',
			animate: custom((pose, t) => {
				pose.rotation = [turn * 0.6 * t + seed, turn * t, 0];
				pose.position[1] += 1.5 * Math.sin(t * 0.4 + seed);
			}),
		});
	return out;
}
