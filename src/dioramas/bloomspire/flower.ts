import { sdf, type Vec3, type WorldBuilder } from '#sdk';

import { clamp, lerp, type Reach, sheet } from './shapes.ts';

/** Сердцевина цветка — площадь, на которой стоит собор. */
export const HEART: Vec3 = [128, 80, 112];
export const PATH_ANGLE = 0.1;

const PINK = ['pinkDeep', 'pinkRich', 'pink', 'pinkLight', 'pinkPale'];
const LILAC = ['lilacDeep', 'lilacRich', 'lilac', 'lilacLight', 'lilacPale'];

/** Осевая линия между «задним», «боковым» и «передним» лепестком: open 0..1. */
function between(back: Reach[], side: Reach[], front: Reach[], open: number): Reach[] {
	const [a, b, k] = open < 0.5 ? [back, side, open * 2] : [side, front, open * 2 - 1];
	return a.map((p, i): Reach => [lerp(p[0], b[i][0], k), lerp(p[1], b[i][1], k)]);
}

const petalWidth =
	(half: number, root: number) =>
	(u: number): number =>
		lerp(root, half, clamp(Math.sin(Math.min(1, u * 1.35) * 1.571))) *
		Math.sqrt(clamp(1 - clamp((u - 0.62) / 0.38) ** 2.4));

/** Лепесток: тёмное горло, светлый прозрачный край, жилки вдоль. */
function petal(
	w: WorldBuilder,
	angle: number,
	line: Reach[],
	half: number,
	tones: readonly string[],
	cup: number,
	seed: number,
): void {
	sheet(w, {
		center: HEART,
		angle,
		line,
		width: petalWidth(half, half * 0.55),
		cup,
		ruffle: [3.2, 3 + (seed % 2)],
		thickness: 3,
		paint: ({ u, v, side, p }) => {
			const fan = v * (9 + 5 * u);
			const vein = Math.abs(fan - Math.round(fan)) < 0.13 && u < 0.93;
			const rim = Math.max(Math.abs(v) ** 5, clamp((u - 0.8) / 0.2) ** 2);
			const cloudy = w.noise.fbm(p[0] / 9 + seed, (p[1] + p[2]) / 9, 2) - 0.5;
			const grain = w.noise.value(side * 1.7, u * 90 + seed) - 0.5;
			const k = 0.2 + u * 2.7 + rim * 1.5 + cloudy * 1.3 + grain * 0.2 - (vein ? 0.9 : 0);
			return tones[Math.round(clamp(k, 0, 4))];
		},
	});
}

/** Осевая линия лепестка-дороги — по ней же ставим мёд, стражу и знамёна. */
export const PATH_LINE: Reach[] = [
	[42, 0],
	[60, -1],
	[78, -5],
	[92, -11],
	[102, -22],
];

/** Точка на дороге: доля длины и сдвиг вбок. */
export function onPath(u: number, side: number): Vec3 {
	const n = PATH_LINE.length - 1;
	const i = Math.min(n - 1, Math.floor(u * n));
	const k = u * n - i;
	const r = lerp(PATH_LINE[i][0], PATH_LINE[i + 1][0], k);
	const y = lerp(PATH_LINE[i][1], PATH_LINE[i + 1][1], k);
	const [s, c] = [Math.sin(PATH_ANGLE), Math.cos(PATH_ANGLE)];
	return [HEART[0] + s * r + c * side, HEART[1] + y, HEART[2] + c * r - s * side];
}

export function flower(w: WorldBuilder): void {
	const [x, y, z] = HEART;
	// Стебель и чашелистики.
	const stem = sdf.tube(
		[
			[x + 6, -4, z - 14, 10],
			[x + 2, 24, z - 6, 9],
			[x, 50, z, 11],
			[x, 70, z, 34],
		],
		8,
	);
	w.sdf([x - 50, 0, z - 50], [x + 50, y - 4, z + 50], stem, (_, p) => {
		const rib = Math.sin(Math.atan2(p[2] - z, p[0] - x) * 14 + p[1] * 0.05);
		return rib > 0.55 ? 'leafLight' : rib < -0.5 ? 'leafDark' : 'leaf';
	});

	// Внешний венец — сиреневый, ниже и шире.
	for (let i = 0; i < 9; i++) {
		const angle = (i / 9) * Math.PI * 2 + PATH_ANGLE;
		const open = (1 + Math.cos(angle)) / 2;
		const line = between(
			[
				[46, -12],
				[74, -4],
				[96, 22],
				[106, 54],
				[104, 80],
			],
			[
				[46, -12],
				[74, -10],
				[98, -4],
				[114, -4],
				[122, -14],
			],
			[
				[42, -14],
				[62, -16],
				[80, -23],
				[93, -32],
				[99, -43],
			],
			open,
		);
		petal(w, angle, line, 40, LILAC, 9, i * 3 + 1);
	}
	// Внутренний венец — розовый: сзади стоит стеной за собором, спереди раскрыт дорогой.
	for (let i = 0; i < 8; i++) {
		if (i === 0) continue;
		const angle = (i / 8) * Math.PI * 2;
		const open = (1 + Math.cos(angle)) / 2;
		const line = between(
			[
				[48, -6],
				[66, 8],
				[80, 38],
				[84, 70],
				[74, 96],
			],
			[
				[48, -6],
				[68, 0],
				[88, 16],
				[102, 34],
				[108, 50],
			],
			[
				[46, -4],
				[62, -4],
				[80, -8],
				[94, -18],
				[100, -32],
			],
			open,
		);
		petal(w, angle, line, 36, PINK, 12, i * 5);
	}
	road(w);

	// Сердцевина: бархатный диск в мелкую шишечку.
	w.sdf(
		[x - 58, y - 14, z - 58],
		[x + 58, y, z + 58],
		sdf.ellipsoid([x, y - 6, z], [55, 6.5, 55]),
		(_, p) => {
			const n = w.noise.value(p[0] * 1.3, p[2] * 1.3);
			return n > 0.7 ? 'pollenLight' : n < 0.3 ? 'pollenDark' : 'pollen';
		},
	);
}

/** Лепесток-дорога: по середине течёт медовая река в золотых берегах. */
function road(w: WorldBuilder): void {
	const ease = petalWidth(34, 22);
	sheet(w, {
		center: HEART,
		angle: PATH_ANGLE,
		line: PATH_LINE,
		width: ease,
		thickness: 4,
		ruffle: [2, 4],
		paint: ({ u, v, side, p }) => {
			const s = Math.abs(side + 1.2 * Math.sin(u * 9));
			const river = 5.5 + 3 * clamp((u - 0.8) / 0.2);
			if (s < river) return null;
			if (s < river + 1.7) return 'gold';
			const fan = v * 12;
			const vein = Math.abs(fan - Math.round(fan)) < 0.13;
			const n = w.noise.fbm(p[0] / 8, p[2] / 8, 2) - 0.5;
			const k = 1.4 + u * 1.8 + Math.abs(v) ** 6 * 1.5 + n * 1.4 - (vein ? 0.8 : 0);
			return PINK[Math.round(clamp(k, 0, 4))];
		},
	});
	sheet(w, {
		center: [HEART[0], HEART[1] - 1, HEART[2]],
		angle: PATH_ANGLE,
		line: PATH_LINE,
		width: (u) => 6.4 + 3 * clamp((u - 0.8) / 0.2),
		thickness: 3,
		paint: ({ u, side, p }) => {
			return honeyTone(w, side * 0.9, u * 22, p);
		},
	});
	// Медопад с кончика лепестка.
	const lip = onPath(0.985, 0);
	// Широкая кромка, ниже поток рвётся на три пряди и капли.
	const drop = Math.round(lip[1] - 26);
	for (let k = 0; k < drop; k++) {
		const fallen = k / drop;
		const half = 8.6 - fallen * 2;
		for (let s = -half; s <= half; s += 0.5) {
			const strand = Math.sin(((s + half) / (half * 2)) * Math.PI * 3 + 0.25 * Math.sin(k * 0.3));
			if (fallen > 0.3 && Math.abs(strand) < (fallen - 0.3) * 0.95) continue;
			for (let d = 0; d < 3; d++) {
				const p: Vec3 = [lip[0] + s, lip[1] - k, lip[2] + Math.min(4, k * 0.5) + d * 0.8];
				w.set(p, honeyTone(w, s * 0.9, k * 0.16, p));
			}
		}
	}
	// Чаша из листа внизу: сюда падает мёд.
	const [px, pz] = [lip[0], lip[2] + 7];
	for (let dz = -23; dz <= 23; dz++)
		for (let dx = -25; dx <= 25; dx++) {
			if (Math.hypot(dx * 0.85, dz) > 17 + 4 * w.noise.fbm(dx / 6, dz / 6, 2)) continue;
			const p: Vec3 = [px + dx, 27, pz + dz];
			const leafAt = (y: number): boolean => w.get([p[0], y, p[2]])?.startsWith('leaf') ?? false;
			// Только внутри чаши: под мёдом лист, над ним — воздух.
			if (leafAt(28) || !(leafAt(24) || leafAt(23) || leafAt(22) || leafAt(21))) continue;
			w.box([p[0], 25, p[2]], p, honeyTone(w, dx * 0.4, dz * 0.4, p));
		}
	w.anchor('spill', [lip[0], lip[1] - 1, lip[2] + 5]);
}

/** Мёд со светлыми струями вдоль потока. */
export function honeyTone(w: WorldBuilder, across: number, along: number, p: Vec3): string {
	const n =
		w.noise.fbm(across * 0.7, along * 0.35, 2) +
		0.05 * (w.noise.value(p[0] * 2, p[1] * 2 + p[2]) - 0.5);
	return n > 0.66 ? 'honeyShine' : n > 0.52 ? 'honeyLight' : n > 0.36 ? 'honey' : 'honeyDeep';
}
