import {
	custom,
	type EntityInput,
	limbs,
	type Model,
	model,
	rig,
	sdf,
	type Vec3,
	type WorldBuilder,
} from '#sdk';

import { brain, branchCoral, fanCoral, tubes } from './corals.ts';
import { acrossOf, alongOf, at, spineAt, TAIL_FROM } from './leviathan.ts';
import { STAIR } from './town.ts';

const smooth = (a: number, b: number, v: number): number => {
	const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** Дорога по дну: от правого нижнего угла к лестнице и от неё к пасти. */
const ROAD: ReadonlyArray<readonly [number, number]> = [
	[196, 255],
	[196, 226],
	[190, 204],
	[190, 184],
	[193, 162],
	[196, 156],
];
const JAW_ROAD: ReadonlyArray<readonly [number, number]> = [
	[190, 204],
	[150, 214],
	[96, 214],
	[50, 206],
	[34, 192],
	[62, 168],
];

function distanceTo(path: ReadonlyArray<readonly [number, number]>, x: number, z: number): number {
	let best = Infinity;
	for (let i = 1; i < path.length; i++) {
		const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
		const [dx, dz] = [bx - ax, bz - az];
		const k = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
		best = Math.min(best, Math.hypot(x - ax - dx * k, z - az - dz * k));
	}
	return best;
}
const roadAt = (x: number, z: number): number =>
	Math.min(distanceTo(ROAD, x, z), distanceTo(JAW_ROAD, x, z));

/** Сетка солнечных бликов на дне. */
const caustic = (w: WorldBuilder, x: number, z: number): number => {
	const a = Math.abs(w.noise.fbm(x / 13, z / 13, 2) - 0.5);
	const b = Math.abs(w.noise.fbm(x / 11 + 50, z / 11 + 9, 2) - 0.5);
	return Math.min(a, b);
};

export function seabed(w: WorldBuilder): void {
	const [sx, , sz] = w.size;
	for (let x = 0; x < sx; x++) {
		for (let z = 0; z < sz; z++) {
			// К краям мира дно ровное: там его подхватывают плиты за сеткой.
			const inner = smooth(0, 26, Math.min(x, z, sx - 1 - x, sz - 1 - z));
			const road = roadAt(x, z) + 2 * (w.noise.fbm(x / 6, z / 6, 2) - 0.5);
			const dune = 7 * (w.noise.fbm(x / 46, z / 34, 3) - 0.42);
			const ripple = 0.65 * Math.sin((z + 0.35 * x + 16 * w.noise.fbm(x / 30, z / 30, 2)) / 2.6);
			const h = Math.round(8 + inner * (road < 7 ? 1 : dune + ripple));
			const n = w.noise.fbm(x / 12, z / 9, 3);
			w.box([x, Math.max(0, h - 5), z], [x, h, z], 'sandDark');
			const web = caustic(w, x, z);
			const paved = road < 5 && (x * 3 + z * 5) % 11 !== 0;
			const m = paved
				? n > 0.52
					? 'pave'
					: 'paveLight'
				: web < 0.013
					? 'sandLit'
					: ripple > 0.4
						? 'sandPale'
						: n < 0.42
							? 'sandDark'
							: 'sand';
			w.set([x, h, z], m);
		}
	}
	// Фонари вдоль дороги.
	for (const path of [ROAD, JAW_ROAD]) {
		for (let i = 1; i < path.length; i++) {
			const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
			const length = Math.hypot(bx - ax, bz - az);
			for (let d = 6; d < length; d += 40) {
				const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
				const side = Math.floor(d / 40) % 2 === 0 ? 1 : -1;
				const x = Math.round(ax + ux * d - uz * 7 * side);
				const z = Math.round(az + uz * d + ux * 7 * side);
				if (roadAt(x, z) < 5.5) continue;
				const y = w.heightAt(x, z);
				if (y > 20 || y < 2) continue;
				w.curve(
					[
						[x, y, z],
						[x, y + 6, z],
						[x + uz * 2 * side, y + 9, z - ux * 2 * side],
					],
					'bone',
				);
				w.detail.sphere(
					w.detail.at([x + 0.5 + uz * 2 * side, y + 7.6, z + 0.5 - ux * 2 * side]),
					3.6,
					'lampDim',
				);
			}
		}
	}
}

/** Скалы: бугристые глыбы со слоями, сверху водоросли. */
export function rock(w: WorldBuilder, [x, y, z]: Vec3, [rx, ry, rz]: Vec3): void {
	const f = sdf.rough(
		sdf.smoothUnion(
			5,
			sdf.ellipsoid([x, y, z], [rx, ry, rz]),
			sdf.ellipsoid([x + rx * 0.5, y - ry * 0.3, z + rz * 0.3], [rx * 0.7, ry * 0.7, rz * 0.7]),
		),
		3.4,
		11,
		Math.round(x * 3 + z),
	);
	w.sdf([x - rx * 1.6, 0, z - rz * 1.6], [x + rx * 1.6, y + ry + 5, z + rz * 1.6], f, (_, p) => {
		const n = w.noise.fbm(p[0] / 8, p[2] / 8 + p[1] / 5, 3);
		return (p[1] + Math.floor(6 * n)) % 8 < 2 ? 'rockDark' : n > 0.56 ? 'rockLight' : 'rock';
	});
}

/** Коралловый сад: по краям кадра крупно, у подножия города мельче. */
export function reef(w: WorldBuilder): void {
	const ground = (x: number, z: number): number => w.heightAt(Math.round(x), Math.round(z));
	rock(w, [226, 12, 196], [17, 19, 15]);
	rock(w, [246, 8, 170], [16, 30, 14]);
	rock(w, [8, 8, 232], [16, 20, 16]);
	rock(w, [10, 8, 128], [15, 20, 17]);
	rock(w, [30, 8, 104], [14, 20, 13]);
	rock(w, [120, 8, 20], [26, 30, 14]);
	rock(w, [70, 8, 40], [22, 44, 18]);
	rock(w, [44, 8, 60], [14, 26, 14]);
	rock(w, [200, 8, 14], [22, 20, 12]);
	rock(w, [136, 9, 236], [15, 8, 10]);

	const put = (
		draw: (w: WorldBuilder, at: Vec3, size: number, tone: number) => void,
		list: ReadonlyArray<readonly [number, number, number, number]>,
	): void => {
		for (const [x, z, size, tone] of list) draw(w, [x, ground(x, z) + 1, z], size, tone);
	};
	put(fanCoral, [
		[232, 204, 11, 1],
		[238, 186, 13, 1],
		[12, 238, 15, 1],
		[14, 134, 10, 0],
		[74, 48, 13, 3],
	]);
	put(branchCoral, [
		[212, 200, 17, 2],
		[232, 212, 15, 1],
		[28, 226, 17, 0],
		[4, 224, 20, 2],
		[26, 116, 14, 1],
		[148, 232, 13, 1],
		[122, 236, 11, 2],
		[212, 172, 12, 0],
	]);
	put(tubes, [
		[206, 212, 13, 1],
		[216, 188, 12, 3],
		[22, 240, 15, 3],
		[38, 112, 13, 2],
		[140, 228, 9, 3],
		[222, 160, 12, 2],
	]);
	put(brain, [
		[204, 196, 7, 2],
		[36, 234, 8, 1],
		[126, 226, 6, 1],
		[230, 176, 8, 0],
	]);
	// Мелочь по всему дну: кусты, губки, мозговики — гуще у подножия холма и дороги.
	for (let i = 0; i < 260; i++) {
		const [x, z] = [w.rng.int(6, 249), w.rng.int(20, 249)];
		const [s, l] = [alongOf(x, z), acrossOf(x, z)];
		if (roadAt(x, z) < 8 || (Math.abs(s - STAIR.s) < 12 && l > 40 && l < 86)) continue;
		const y = ground(x, z);
		const m = w.get([x, y, z]);
		if (y > 22 || !m?.startsWith('sand')) continue;
		const tone = w.rng.int(0, 3);
		const size = w.rng.float(4, 9);
		const kind = w.rng.int(0, 4);
		if (kind < 2) branchCoral(w, [x, y + 1, z], size, tone);
		else if (kind === 2) tubes(w, [x, y + 1, z], size, tone);
		else if (kind === 3) brain(w, [x, y + 1, z], size * 0.5, tone);
		else fanCoral(w, [x, y + 1, z], size * 0.7, tone);
	}
}

// ─── За сеткой мира ─────────────────────────────────────────────────────────

const DEEP = {
	sand: { color: '#537c84', vary: 0.1 },
	sandPale: { color: '#688f92', vary: 0.1 },
	sandDark: { color: '#4a737e', vary: 0.1 },
};

/** Плита морского дна: у краёв ровная, так что плиты стыкуются без шва. */
const dunes = (seed: number): Model =>
	model({ size: [64, 14, 64], palette: DEEP, scale: 4, pivot: [0, 0, 0] }, (m) => {
		for (let x = 0; x < 64; x++) {
			for (let z = 0; z < 64; z++) {
				const inner = Math.min(1, Math.min(x, z, 63 - x, 63 - z) / 16);
				const wave =
					Math.sin(x / 7 + seed * 2 + Math.sin(z / 11 + seed)) * Math.sin(z / 9 + seed * 3) + 0.35;
				const h = Math.round(2 + inner * Math.max(-0.4, 1.3 * wave));
				const patch = Math.sin(x / 5 + seed) * Math.sin(z / 6 + 2 * Math.sin(x / 11));
				const r = Math.sin((z + x * 0.4) / 1.4 + 2 * Math.sin(x / 9));
				m.box(
					[x, 0, z],
					[x, h - 1, z],
					r + 1.4 * patch > 0.6 ? 'sandPale' : r + 1.4 * patch < -0.7 ? 'sandDark' : 'sand',
				);
			}
		}
	});
const DUNES = [dunes(1), dunes(2.7), dunes(4.1)];

/** Дальний силуэт: ещё один скелет, и на нём тоже горят огни. */
const farBones = model(
	{
		size: [64, 34, 34],
		palette: {
			bone: { color: '#b9c7b8', vary: 0.08 },
			lamp: { color: '#ffb04a', emissive: 3 },
		},
		scale: 4,
		pivot: [32, 0, 17],
	},
	(m) => {
		const y = (x: number): number => 3 + 27 * Math.sin((Math.PI * Math.min(x, 63)) / 66) ** 0.9;
		for (let x = 13; x < 62; x += 2.5) m.sphere([x, y(x), 17], x > 48 ? 0.9 : 1.5, 'bone');
		for (let x = 18; x < 50; x += 6) {
			const [h, half] = [y(x), 13 * Math.sin((Math.PI * (x - 6)) / 54)];
			for (const side of [-1, 1])
				m.curve(
					[
						[x, h, 17],
						[x + 0.5, h * 0.95, 17 + side * half * 0.7],
						[x + 2, h * 0.6, 17 + side * half * 1.15],
						[x + 4, h * 0.25, 17 + side * half * 1.05],
						[x + 5, 0, 17 + side * half * 0.7],
					],
					'bone',
					{ radius: 0.8 },
				);
			// Огни сидят на рёбрах.
			m.sphere([x + 2, h * 0.6, 18 + half * 1.15], 0.8, 'lamp');
			m.set([x + 3, h * 0.38, 18 + half * 1.12], 'lamp');
		}
		// Череп клином и нижняя челюсть.
		m.sdf(
			[0, 0, 8],
			[18, 20, 26],
			sdf.union(
				sdf.smoothUnion(
					3,
					sdf.ellipsoid([13, 10, 17], [5, 5, 6]),
					sdf.capsule([11, 10, 17], [1, 3, 17], 3, 1.2),
				),
				sdf.capsule([13, 4, 22], [2, 1, 18], 1.2, 1),
			),
			'bone',
		);
		m.box([12, 10, 22], [14, 11, 23], 'lamp');
	},
);

/** Затонувший галеон: корпус накренился, мачты держат обрывки рей. */
const wreck = model(
	{
		size: [64, 46, 26],
		palette: {
			hull: { color: '#a9c6bb', vary: 0.12 },
			sail: { color: '#cfe2d0', emissive: 0.16, vary: 0.08 },
			hullDark: { color: '#7da0a0', vary: 0.12 },
			lamp: { color: '#ff9c3c', emissive: 1.3 },
		},
		scale: 4,
		pivot: [32, 2, 13],
	},
	(m) => {
		for (let x = 2; x < 58; x++) {
			const k = (x - 2) / 56;
			const half = 10 * Math.min(1, ((1 - k) * 3) ** 0.6) * (k < 0.1 ? 0.75 + k * 2.5 : 1);
			const rail = Math.round(12 + 6 * Math.max(0, 0.35 - k) * 3 + 6 * k ** 5);
			const keel = Math.round(6 * k ** 7);
			for (let y = keel; y <= rail; y++) {
				const r = half * Math.min(1, 0.3 + ((y - keel) / 9) ** 0.7);
				for (const side of [-1, 1]) {
					// Пробоины в борту.
					if (Math.sin(x * 0.5) * Math.cos(y * 0.7 + side) > 0.82) continue;
					m.box(
						[x, y, 13 + side * r],
						[x, y, 13 + side * (r - 1)],
						y % 3 === 0 ? 'hullDark' : 'hull',
					);
				}
				if (y === keel || y === rail - 2) m.box([x, y, 13 - r], [x, y, 13 + r], 'hullDark');
			}
		}
		// Корма с галереей окон.
		m.box([2, 2, 5], [2, 17, 21], 'hull');
		for (const y of [8, 13])
			for (const z of [7, 11, 15, 19]) m.box([1, y, z], [1, y + 1, z + 1], 'lamp');
		for (const [x, h] of [
			[14, 36],
			[30, 45],
			[44, 29],
		]) {
			m.box([x, 6, 13], [x, h, 13], 'hullDark');
			m.box([x, h * 0.9, 2], [x, h * 0.9, 24], 'hullDark');
			m.box([x, h * 0.52, 1], [x, h * 0.52, 25], 'hullDark');
		}
		m.line([57, 17, 13], [63, 23, 13], 'hullDark');
		// Обрывки парусов.
		for (const [x, y0, y1, half] of [
			[14, 19, 32, 11],
			[30, 23, 40, 12],
			[44, 16, 26, 10],
		])
			for (let y = y0; y <= y1; y++)
				for (let z = 13 - half; z <= 13 + half; z++)
					// Низ паруса изодран.
					if (
						y - y0 > 2.5 + 2.6 * Math.sin(z * 1.1 + x) &&
						Math.sin(z * 0.7 + x) * Math.sin(y * 0.6 + z * 0.3) < 0.72
					)
						m.set([x + 1, y, z], 'sail');
		for (const x of [5, 8, 11, 24, 29, 34, 39]) m.box([x, 10, 21], [x, 10, 24], 'lamp');
		for (const x of [5, 8]) m.box([x, 14, 21], [x, 14, 24], 'lamp');
	},
);

/** Россыпь валунов с водорослями — чтобы дно за городом не было голым. */
/** Дальний коралловый садик у полузасыпанных костей. */
const GARDEN = model(
	{
		size: [48, 26, 40],
		palette: {
			bone: { color: '#c9cdb4', vary: 0.08 },
			rose: { color: '#b8566c', vary: 0.1 },
			ochre: { color: '#d49a4c', vary: 0.1 },
			plum: { color: '#6f5a98', vary: 0.1 },
			teal: { color: '#3f9a92', vary: 0.1 },
			stone: { color: '#5f8a90', vary: 0.12 },
			lamp: { color: '#ffb04a', emissive: 2.4 },
		},
		scale: 1.4,
		pivot: [24, 1, 20],
	},
	(m) => {
		m.sdf(
			[0, 0, 0],
			[47, 8, 39],
			sdf.rough(
				sdf.union(sdf.ellipsoid([14, 0, 22], [12, 5, 9]), sdf.ellipsoid([34, 0, 14], [9, 6, 8])),
				1.5,
				5,
				9,
			),
			'stone',
		);
		for (const [i, x] of [18, 26, 34].entries())
			m.curve(
				[
					[x, 0, 34],
					[x + 1, 17 - i * 3, 33],
					[x + 2, 22 - i * 4, 24],
					[x + 3, 16 - i * 3, 17],
				],
				'bone',
				{ radius: 1.3, endRadius: 0.6 },
			);
		const tones = ['rose', 'ochre', 'plum', 'teal'];
		for (let i = 0; i < 14; i++) {
			const [x, z] = [5 + ((i * 17) % 38), 5 + ((i * 11) % 30)];
			const h = 5 + ((i * 5) % 8);
			const tone = tones[i % 4];
			for (let b = 0; b < 5; b++) {
				const a = b * 1.26 + i;
				m.curve(
					[
						[x, 0, z],
						[x + Math.cos(a), h * 0.5, z + Math.sin(a)],
						[x + 3.4 * Math.cos(a), h, z + 3.4 * Math.sin(a)],
					],
					tone,
					{ radius: 0.9 },
				);
				m.sphere([x + 3.4 * Math.cos(a), h, z + 3.4 * Math.sin(a)], 1.3, tone);
			}
		}
		m.sphere([22, 9, 24], 1.2, 'lamp');
	},
);
const BOULDER = model(
	{
		size: [40, 26, 34],
		palette: {
			stone: { color: '#4d7480', vary: 0.12 },
			stoneDark: { color: '#365864', vary: 0.12 },
			kelp: { color: '#3f8f78', vary: 0.12 },
			coral: { color: '#c9483a', vary: 0.08 },
		},
		scale: 1.6,
		pivot: [20, 1, 17],
	},
	(m) => {
		const f = sdf.rough(
			sdf.union(
				sdf.ellipsoid([14, 2, 16], [11, 13, 11]),
				sdf.ellipsoid([28, 1, 20], [8, 8, 8]),
				sdf.ellipsoid([23, 1, 7], [6, 5, 5]),
			),
			2,
			6,
			5,
		);
		m.sdf([0, 0, 0], [39, 25, 33], f, (_, p) => (p[1] % 5 < 2 ? 'stoneDark' : 'stone'));
		for (let i = 0; i < 9; i++) {
			const [x, z] = [6 + ((i * 11) % 29), 6 + ((i * 7) % 23)];
			const h = 10 + ((i * 5) % 9);
			m.curve(
				[
					[x, 0, z],
					[x + 1, h * 0.6, z],
					[x - 1, h + 6, z + 1],
				],
				i % 3 ? 'kelp' : 'coral',
				{
					radius: 0.8,
				},
			);
		}
	},
);

/** Подводная гора: ступенчатая глыба, растворяется в синеве. */
const seamount = (seed: number): Model =>
	model(
		{
			size: [64, 60, 40],
			palette: {
				stone: { color: '#5f8f97', vary: 0.1 },
				stoneDark: { color: '#47747f', vary: 0.1 },
			},
			scale: 4,
			pivot: [32, 0, 20],
		},
		(m) => {
			const f = sdf.rough(
				sdf.smoothUnion(
					8,
					sdf.capsule([28, -4, 20], [26 + seed * 2, 40, 20], 19, 5),
					sdf.capsule([46, -4, 18], [48, 22 + seed * 3, 20], 14, 5),
					sdf.capsule([12, -4, 22], [11, 14 + seed * 4, 20], 11, 4),
				),
				4,
				9,
				seed,
			);
			m.sdf([0, 0, 0], [63, 59, 39], f, (_, p) =>
				(p[1] + Math.floor(2 * Math.sin(p[0] / 5))) % 6 < 2 ? 'stoneDark' : 'stone',
			);
		},
	);

type Rgb = readonly [number, number, number];
const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v: number): string =>
	Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
		.toString(16)
		.padStart(2, '0');
const rgb = (color: string): Rgb =>
	[1, 3, 5].map((i) => linear(Number.parseInt(color.slice(i, i + 2), 16) / 255)) as unknown as Rgb;

/** Цвета воды у дна и у поверхности — те же, что в `atmosphere.look`. */
export const WATER = { zenith: '#2c9dba', horizon: '#08385c' } as const;
const LOW = rgb(WATER.horizon);
const HIGH = rgb(WATER.zenith);
/** Главная камера: из неё подобран цвет воды за лучом. */
export const EYE: Vec3 = [115.5, 56.4, 380];

/** Насколько светла вода (0 — у дна, 1 — у поверхности) в этой точке, если смотреть из EYE. */
const waterAt = ([x, y, z]: Vec3): number => {
	const [dx, dy, dz] = [x - EYE[0], y - EYE[1], z - EYE[2]];
	const k = Math.min(1, Math.max(0, (dy / Math.hypot(dx, dy, dz) + 0.05) / 0.65));
	return k * k * (3 - 2 * k);
};

const RAY = { top: 296, scale: 3, tones: 20, levels: 12, glow: 3 };

/**
 * Луч света — стеклянная ширма. Прозрачность стекла постоянная, оно съедает половину фона,
 * поэтому каждый воксель сам светится ровно на съеденное: у кромок и внизу ширмы не видно вовсе,
 * а к середине и поверхности добавляется свет.
 */
const ray = (x: number, z: number, tilt: number, width: number, power: number): EntityInput => {
	const angle = (tilt * Math.PI) / 180;
	const at: Vec3 = [x, RAY.top, z];
	const palette: Record<string, { color: string; emissive: number; kind: 'glass'; vary: number }> =
		{};
	const tone = (water: number, level: number): string => {
		const key = `w${water}l${level}`;
		if (!palette[key]) {
			const light = (level / (RAY.levels - 1)) * power;
			const c = [0.08, 0.27, 0.25].map((extra, i) => {
				const behind = LOW[i] + ((HIGH[i] - LOW[i]) * water) / (RAY.tones - 1);
				return (0.61 * behind + extra * light) / (0.9 * RAY.glow + 0.5 * behind);
			});
			palette[key] = {
				color: `#${c.map(encoded).join('')}`,
				emissive: RAY.glow,
				kind: 'glass',
				vary: 0,
			};
		}
		return key;
	};
	const cells: [number, number, string][] = [];
	for (let i = 0; i < width; i++) {
		const across = Math.sin((Math.PI * (i + 0.5)) / width) ** 1.6;
		const streak = 0.85 + 0.15 * Math.sin(i * 1.3 + x);
		for (let j = 0; j < 64; j++) {
			const side = (i + 0.5 - width / 2) * RAY.scale;
			const down = (j + 0.5 - 64) * RAY.scale;
			const water = waterAt([
				x + side * Math.cos(angle) - down * Math.sin(angle),
				RAY.top + side * Math.sin(angle) + down * Math.cos(angle),
				z,
			]);
			const along = Math.max(0, (j - 12) / 52) ** 2.1;
			const level = Math.round(across * streak * along * (RAY.levels - 1));
			// Где света нет, нет и стекла: сбоку не видно краёв ширмы.
			if (level > 0) cells.push([i, j, tone(Math.round(water * (RAY.tones - 1)), level)]);
		}
	}
	return {
		model: model(
			{ size: [width, 64, 1], palette, scale: RAY.scale, pivot: [width / 2, 64, 0.5] },
			(m) => {
				for (const [i, j, name] of cells) m.set([i, j, 0], name);
			},
		),
		at,
		onClick: 'none',
		// Едва покачиваются вместе с волнами наверху.
		animate: custom((pose, t) => {
			pose.rotation[2] = angle + 0.008 * Math.sin(t * 0.35 + x);
		}),
	};
};

/** Водоросль-ламинария: четыре звена, качаются волной. */
const kelpPart = (length: number, seed: number): Model =>
	model(
		{
			size: [15, length, 15],
			palette: {
				kelp: { color: '#2f7a5e', vary: 0.12 },
				kelpLight: { color: '#5ea766', vary: 0.12 },
			},
			pivot: [7.5, 0, 7.5],
		},
		(m) => {
			m.box([7, 0, 7], [7, length - 1, 7], 'kelp');
			for (let y = 2; y < length - 3; y += 3) {
				const a = y * 1.9 + seed;
				const [dx, dz] = [Math.cos(a), Math.sin(a)];
				m.curve(
					[
						[7, y, 7],
						[7 + dx * 4, y + 2.6, 7 + dz * 4],
						[7 + dx * 6.4, y + 1.6, 7 + dz * 6.4],
					],
					y % 2 ? 'kelp' : 'kelpLight',
					{ radius: 0.9, endRadius: 0.5 },
				);
			}
		},
	);
const KELP = [0, 1].map((seed) =>
	rig({
		skeleton: 'custom',
		scale: 1,
		parts: {
			a: { model: kelpPart(22, seed) },
			b: { model: kelpPart(20, seed + 1), parent: 'a', at: [7.5, 21, 7.5] },
			c: { model: kelpPart(18, seed + 2), parent: 'b', at: [7.5, 19, 7.5] },
			d: { model: kelpPart(15, seed + 3), parent: 'c', at: [7.5, 17, 7.5] },
		},
	}),
);
const kelp = (x: number, y: number, z: number, i: number): EntityInput => ({
	rig: KELP[i % 2],
	at: [x, y, z],
	rotate: i * 67,
	onClick: 'none',
	animate: limbs({
		a: ({ t }) => [3 * Math.sin(t * 0.7 + i), 0, 4 * Math.sin(t * 0.6 + i * 1.7)],
		b: ({ t }) => [4 * Math.sin(t * 0.7 + i - 0.8), 0, 6 * Math.sin(t * 0.6 + i * 1.7 - 0.8)],
		c: ({ t }) => [5 * Math.sin(t * 0.7 + i - 1.6), 0, 8 * Math.sin(t * 0.6 + i * 1.7 - 1.6)],
		d: ({ t }) => [6 * Math.sin(t * 0.7 + i - 2.4), 0, 10 * Math.sin(t * 0.6 + i * 1.7 - 2.4)],
	}),
});

const still = (m: Model, at: Vec3, rotate = 0): EntityInput => ({
	model: m,
	at,
	rotate,
	onClick: 'none',
});

/** Хвост: позвонки за сеткой мира, дугой вправо и вниз, в песок. */
const vertebra = (scale: number, lit: boolean): Model =>
	model(
		{
			size: [30, 34, 14],
			palette: {
				bone: { color: '#dccfae', vary: 0.05 },
				boneDark: { color: '#c2b591', vary: 0.05 },
				lamp: { color: '#ffb244', emissive: 1.8 },
			},
			scale,
			pivot: [15, 8, 7],
		},
		(m) => {
			const f = sdf.smoothUnion(
				2.5,
				sdf.capsule([15, 8, 3], [15, 8, 11], 6.4, 6),
				sdf.capsule([15, 13, 8], [15, 30, 3], 3, 1.6),
				sdf.capsule([15, 9, 8], [28, 12, 4], 2.4, 1.4),
				sdf.capsule([15, 9, 8], [2, 12, 4], 2.4, 1.4),
			);
			m.sdf([0, 0, 0], [29, 33, 13], f, (_, p) => (p[1] < 6 ? 'boneDark' : 'bone'));
			if (lit) m.sphere([15, 31, 3], 2.4, 'lamp');
		},
	);
const TAIL: ReadonlyArray<Vec3> = [
	at(TAIL_FROM, spineAt(TAIL_FROM), 0),
	[234, 37, 50],
	[250, 23, 44],
	[266, 16, 42],
	[280, 17, 42],
	[291, 24, 42],
	[298, 34, 44],
];
const tail: EntityInput[] = Array.from({ length: 21 }, (_, i): EntityInput => {
	const k = i / 20.5;
	const point = (v: number): Vec3 => {
		const f = Math.min(TAIL.length - 1.001, v * (TAIL.length - 1));
		const j = Math.floor(f);
		return TAIL[j].map((c, n) => c + (TAIL[j + 1][n] - c) * (f - j)) as Vec3;
	};
	const [p, q] = [point(k), point(k + 0.05)];
	return still(
		vertebra(0.78 - 0.4 * k, i % 3 === 1),
		p,
		(Math.atan2(p[0] - q[0], p[2] - q[2]) * 180) / Math.PI,
	);
});

/** Хвостовой плавник: две лопасти полумесяцем, поднят над дном. */
const fluke = model(
	{
		size: [58, 26, 5],
		palette: { bone: { color: '#e6dabb', vary: 0.05 }, boneDark: { color: '#c2b591', vary: 0.05 } },
		scale: 0.8,
		pivot: [29, 2, 2.5],
	},
	(m) => {
		for (let x = 0; x < 58; x++) {
			const k = Math.abs(x + 0.5 - 29) / 29;
			const low = 3 + 15 * k ** 1.3;
			const high = 9 + 15 * k ** 0.8 - 5 * Math.max(0, 0.12 - k) * 8;
			for (let y = Math.ceil(low); y <= high * (1 - 0.06 * k); y++)
				m.box([x, y, 1], [x, y, k < 0.5 ? 3 : 2], (x * 2 + y) % 9 === 0 ? 'boneDark' : 'bone');
		}
		m.sphere([29, 4, 2], 3, 'bone');
	},
);

/** Открытое море вокруг: дно до горизонта, дальние скелеты, горы, ламинарии и лучи. */
export const farSea: EntityInput[] = [
	...[-512, -256, 0, 256, 512].flatMap((x, i) =>
		[-768, -512, -256, 0, 256].flatMap((z, j): EntityInput[] =>
			x === 0 && z === 0 ? [] : [still(DUNES[(i * 2 + j) % 3], [x, 0, z])],
		),
	),
	still(farBones, [700, 4, -240], -40),
	{
		model: wreck,
		at: [-26, 12, -226],
		onClick: 'none',
		animate: custom((pose) => {
			// Лёг на борт и зарылся носом в ил, корма задрана.
			pose.rotation = [0, 0.62, -0.2];
		}),
	},
	...(
		[
			[60, -110, 90],
			[-150, 160, 220],
			// Вал у борта галеона.
			[-118, -170, 20],
			[-78, -176, 200],
			[-36, -172, 90],
			[6, -178, 310],
			[20, 330, 70],
			[-60, 120, 310],
			[300, 40, 150],
			[150, -90, 20],
			[250, -90, 200],
			[330, 150, 40],
			[-90, 230, 130],
			[340, 250, 300],
			[-190, 60, 10],
			[190, -210, 250],
		] as const
	).map(([x, z, yaw]) => still(BOULDER, [x, 4, z], yaw)),
	...(
		[
			[-24, 60, 20],
			[-70, 10, 100],
			[-34, -40, 250],
			[-110, -60, 40],
			[-10, -90, 170],
			[40, -60, 300],
			[272, -20, 70],
			[310, 10, 200],
			[350, 80, 130],
			[262, -110, 0],
			// Пустое дно слева, если смотреть сбоку.
			[-60, 190, 60],
			[-96, 130, 190],
			[-40, 250, 320],
			[-150, 90, 240],
			[-190, 200, 120],
		] as const
	).map(([x, z, yaw]) => still(GARDEN, [x, 5, z], yaw)),
	still(seamount(1), [-330, 0, -420]),
	still(seamount(4), [120, 0, -620]),
	still(seamount(2), [520, 0, -330], 90),
	still(seamount(3), [-420, 0, -60], 90),
	...(
		[
			[-14, 176],
			[-26, 160],
			[-8, 150],
			[-34, 190],
			[-22, 140],
			[300, 140],
			[290, 128],
			[306, 112],
			[292, 158],
			[318, 120],
		] as const
	).map(([x, z], i) => kelp(x, 7, z, i)),
	// Лучи веером: сходятся наверху, к невидимому солнцу. Широкие и узкие, яркие и слабые.
	ray(150, -118, 1, 30, 0.7),
	ray(118, -124, -7, 12, 1),
	ray(84, -120, -13, 40, 1),
	ray(52, -130, -20, 12, 0.7),
	ray(20, -126, -27, 20, 0.9),
	ray(192, -126, 8, 14, 0.8),
	ray(226, -120, 15, 38, 0.95),
	ray(268, -130, 23, 16, 0.7),
	...tail,
	still(fluke, [299, 36, 44], -12),
];
