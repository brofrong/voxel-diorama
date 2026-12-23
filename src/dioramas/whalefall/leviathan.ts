import { type Field, sdf, type Vec3, type WorldBuilder } from '#sdk';

/** Середина грудной клетки. Ось скелета повёрнута: череп — ближе к зрителю и слева, хвост — вдаль. */
export const HOLD = { x: 150, z: 106 };
const [DX, DZ] = [-0.8, 0.6];

/** Скелет живёт в своих координатах: s — вдоль хребта к черепу, y — вверх, l — вбок к зрителю. */
export const at = (s: number, y: number, l: number): Vec3 => [
	HOLD.x + s * DX + l * DZ,
	y,
	HOLD.z + s * DZ - l * DX,
];
export const alongOf = (x: number, z: number): number => (x - HOLD.x) * DX + (z - HOLD.z) * DZ;
export const acrossOf = (x: number, z: number): number => (x - HOLD.x) * DZ - (z - HOLD.z) * DX;

/** Поле в координатах скелета → поле мира. */
const local =
	(f: Field): Field =>
	(x, y, z) =>
		f(alongOf(x, z), y, acrossOf(x, z));

/** Хребет: [s, высота]. Дуга над городом, шея ныряет к черепу, хвост уходит в песок. */
const SPINE: ReadonlyArray<readonly [number, number]> = [
	[70, 48],
	[58, 66],
	[42, 94],
	[24, 114],
	[4, 122],
	[-18, 120],
	[-40, 108],
	[-60, 88],
	[-80, 62],
	[-98, 40],
	[-114, 25],
	[-128, 16],
];

export function spineAt(s: number): number {
	for (let i = 1; i < SPINE.length; i++) {
		const [s0, y0] = SPINE[i - 1];
		const [s1, y1] = SPINE[i];
		if (s >= s1) {
			const k = (s0 - s) / (s0 - s1);
			const m = (j: number): number => {
				const [a, b] = [SPINE[Math.max(0, j - 1)], SPINE[Math.min(SPINE.length - 1, j + 1)]];
				return ((b[1] - a[1]) / (b[0] - a[0])) * (s1 - s0);
			};
			const [k2, k3] = [k * k, k * k * k];
			return (
				(2 * k3 - 3 * k2 + 1) * y0 +
				(k3 - 2 * k2 + k) * m(i - 1) +
				(3 * k2 - 2 * k3) * y1 +
				(k3 - k2) * m(i)
			);
		}
	}
	return SPINE[SPINE.length - 1][1];
}

/** Кость: светлая сверху, у песка зеленеет, по ней идут трещины и блики воды. */
function bonePaint(w: WorldBuilder): (depth: number, p: Vec3) => string {
	return (_, [x, y, z]) => {
		const n = w.noise.fbm(x / 22 + y / 25, z / 22 - y / 27, 2);
		const crack = Math.abs(w.noise.fbm(x / 6 + 40, z / 6 + y / 5, 2) - 0.5);
		if (crack < 0.007) return 'boneDark';
		if (y < 20 + 30 * (n - 0.46) && n > 0.44) return y < 16 ? 'algaeDark' : 'boneAlgae';
		if (n > 0.58) return 'boneLight';
		return n < 0.33 ? 'boneDark' : 'bone';
	};
}

export interface RibSpec {
	s: number;
	width: number;
	/** Обломана на этой высоте (ближняя сторона). */
	broken?: number;
}

export const RIBS: readonly RibSpec[] = [
	{ s: 46, width: 36, broken: 66 },
	{ s: 21, width: 49, broken: 103 },
	{ s: -10, width: 55, broken: 96 },
	{ s: -31, width: 51 },
	{ s: -57, width: 36 },
];

/** Точки ребра в координатах скелета; side: +1 — к зрителю. */
export function ribPath({ s, width }: RibSpec, side: 1 | -1): Vec3[] {
	const top = spineAt(s);
	const g = 6;
	const rows: Array<[number, number, number]> = [
		[0.05, 1, 0],
		[0.42, 1.03, 0],
		[0.8, 0.93, -2],
		[1.02, 0.72, -5],
		[1.06, 0.48, -8],
		[0.97, 0.24, -10],
		[0.8, 0, -11],
	];
	return rows.map(([k, h, back]) => [s + back, g + (top - g) * h, side * width * k]);
}

/** Точка на ребре: k = 0 у хребта, 1 — в песке (в мировых координатах). */
export function onRib(rib: RibSpec, side: 1 | -1, k: number): Vec3 {
	const path = ribPath(rib, side);
	const f = Math.min(path.length - 1.001, Math.max(0, k * (path.length - 1)));
	const i = Math.floor(f);
	const [a, b] = [path[i], path[i + 1]];
	const u = f - i;
	return at(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
}

const bounds = (points: Vec3[], pad: number): [Vec3, Vec3] => [
	[0, 1, 2].map((i) => Math.max(0, Math.min(...points.map((p) => p[i])) - pad)) as Vec3,
	[0, 1, 2].map((i) => Math.max(...points.map((p) => p[i])) + pad) as Vec3,
];

function ribs(w: WorldBuilder): void {
	const paint = bonePaint(w);
	for (const rib of RIBS) {
		for (const side of [1, -1] as const) {
			// Точек больше, чем в пути: дуга без изломов.
			const path = Array.from({ length: 15 }, (_, i): Vec3 => {
				const p = ribPath(rib, side);
				const f = (i / 14) * (p.length - 1);
				const j = Math.min(p.length - 2, Math.floor(f));
				const u = f - j;
				const [p0, p1, p2, p3] = [
					p[Math.max(0, j - 1)],
					p[j],
					p[j + 1],
					p[Math.min(p.length - 1, j + 2)],
				];
				return [0, 1, 2].map(
					(c) =>
						0.5 *
						(2 * p1[c] +
							(p2[c] - p0[c]) * u +
							(2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u * u +
							(3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * u * u * u),
				) as Vec3;
			});
			const points = path.map(([s, y, l], i): [number, number, number, number] => {
				const k = i / 14;
				return [...at(s, y, l), 3.7 - 1.7 * k + 0.7 * Math.exp(-(((k - 0.5) / 0.2) ** 2))];
			});
			let field: Field = sdf.tube(points, 2);
			if (side > 0 && rib.broken) {
				// Пролом: середина ребра выпала, остались клык у хребта и пень у песка.
				const [high, low] = [rib.broken, rib.s > 30 ? 21 : 4];
				const jag = (x: number, z: number): number => 7 * (w.noise.fbm(x / 3, z / 3, 2) - 0.5);
				const whole = field;
				field = (x, y, z) =>
					Math.max(whole(x, y, z), Math.min(high - y + jag(x, z), y - low + jag(z, x)));
			}
			const [a, b] = bounds(
				points.map(([x, y, z]): Vec3 => [x, y, z]),
				8,
			);
			w.sdf(a, b, sdf.rough(field, 0.5, 7, rib.s + 200), paint);
		}
	}
}

/** Отсюда хвост уходит за сетку мира — дальше его ведут сущности (`tail`). */
export const TAIL_FROM = -84;

function vertebrae(w: WorldBuilder): void {
	const paint = bonePaint(w);
	for (let s = 64; s > TAIL_FROM;) {
		const y = spineAt(s);
		const slope = (spineAt(s - 2) - spineAt(s + 2)) / 4;
		const run = 1 / Math.hypot(1, slope);
		// К хвосту позвонки мельче и чаще.
		const k = s > -40 ? 1 : Math.max(0.42, 1 - (-40 - s) / 130);
		const r = 6.4 * k;
		// Касательная хребта назад, к хвосту.
		const [ts, ty] = [-run, slope * run];
		const point = (along: number, up: number, side: number): Vec3 => [
			s + ts * along + ty * up,
			y + ty * along + run * up,
			side,
		];
		const body = sdf.capsule(point(-3.1 * k, 0, 0), point(3.1 * k, 0, 0), r, r * 0.92);
		const rim = sdf.union(
			sdf.capsule(point(-3.6 * k, 0, 0), point(-3 * k, 0, 0), r * 1.14),
			sdf.capsule(point(3 * k, 0, 0), point(3.6 * k, 0, 0), r * 1.14),
		);
		const tall = (s > 40 ? 11 : 17) * k;
		const blade = sdf.capsule(point(0, r * 0.7, 0), point(6 * k, r + tall, 0), 3 * k, 1.5 * k);
		const wings = sdf.union(
			sdf.capsule(point(0, 1, 0), point(4 * k, 4, 15 * k), 2.6 * k, 1.4 * k),
			sdf.capsule(point(0, 1, 0), point(4 * k, 4, -15 * k), 2.6 * k, 1.4 * k),
		);
		const f = local(sdf.smoothUnion(2.5 * k, sdf.union(body, rim), blade, wings));
		const c = at(s, y, 0);
		w.sdf(
			[c[0] - 24, Math.max(0, y - 14), c[2] - 24],
			[c[0] + 24, y + 30, c[2] + 24],
			sdf.rough(f, 0.7, 4, Math.round(s) + 400),
			paint,
		);
		s -= (12.4 * k + 1.2) * (0.35 + 0.65 * run);
	}
}

/** Череп кита: лоб с глазницей, рыло дугой, бахрома уса — занавес над воротами города. */
export const SKULL = { s: 78, y: 34 };
/** Рыло: дуга сверху вниз к песку, [вдоль, высота, полуширина]. */
export const snout = (k: number): Vec3 => [
	SKULL.s + 8 + 44 * k,
	SKULL.y + 15 - 5 * k - 17 * k ** 2.4,
	17 - 12 * k ** 1.5,
];

function skull(w: WorldBuilder): void {
	const { s: o, y: h } = SKULL;
	const paint = bonePaint(w);
	const mirror =
		(f: Field): Field =>
		(s, y, l) =>
			f(s, y, Math.abs(l));
	const beak: Field = (s, y, l) => {
		const k = Math.min(1, Math.max(0, (s - o - 8) / 44));
		const [cs, cy, half] = snout(k);
		const side = Math.max(0, Math.abs(l) - half + 4);
		return (
			Math.hypot(s < o + 8 ? s - o - 8 : s > o + 52 ? s - cs : 0, (y - cy) * 1.1, side) - 5.2 + k
		);
	};
	const crown = sdf.smoothUnion(
		8,
		sdf.ellipsoid([o - 6, h + 14, 0], [21, 19, 23]),
		beak,
		// Скуловая дуга и надбровье.
		mirror(sdf.capsule([o - 14, h + 1, 23], [o + 13, h + 3, 22], 4.4, 3.8)),
		mirror(sdf.capsule([o - 6, h + 20, 20], [o + 14, h + 15, 19], 4.4, 3.4)),
		mirror(sdf.capsule([o - 15, h + 12, 18], [o - 9, h - 5, 22], 5.5, 4.4)),
	);
	const holes = sdf.union(
		mirror(sdf.ellipsoid([o + 4, h + 10.5, 25], [9, 7.2, 12])),
		// Дыхало на темени и желоб вдоль рыла.
		sdf.ellipsoid([o + 9, h + 27, 0], [7, 9, 4.5]),
		sdf.capsule([o + 18, h + 20, 0], [o + 44, h + 11, 0], 3, 2),
		sdf.ellipsoid([o + 4, h - 8, 0], [40, 14, 14]),
		// Череп полый: в глазнице темно и горит один огонь.
		sdf.ellipsoid([o - 3, h + 11, 0], [15, 11, 18]),
	);
	const jaw = mirror(
		sdf.tube(
			[
				[o - 12, h - 5, 23, 5.2],
				[o - 5, h - 17, 26, 5.8],
				[o + 16, h - 26, 25, 5.4],
				[o + 36, h - 26, 17, 5],
				[o + 51, h - 25, 3, 4.6],
			],
			4,
		),
	);
	const f = local(sdf.union(sdf.subtract(crown, holes, 3), jaw));
	const c = at(o + 18, h, 0);
	w.sdf([c[0] - 66, 0, c[2] - 62], [c[0] + 66, h + 44, c[2] + 62], sdf.rough(f, 0.35, 9, 7), paint);

	// Китовый ус: тонкие пластины висят с края рыла, между ними пробивается свет города.
	for (const side of [1, -1] as const) {
		for (let i = 0; i <= 66; i++) {
			const k = 0.1 + (0.86 * i) / 66;
			const [s, y, half] = snout(k);
			const length = (25 - 13 * k) * (0.88 + 0.12 * Math.sin(i * 2.7));
			const [a, b, q] = [
				at(s, y - 3, side * (half - 0.6)),
				at(s + 0.6, y - 3 - length * 0.6, side * (half - 0.2)),
				at(s + 0.2, y - 3 - length, side * (half - 2)),
			].map((p) => w.detail.at(p));
			w.detail.curve([a, b, q], (['baleen', 'baleenDark', 'baleenLight'] as const)[(i * 7) % 3], {
				radius: 2.2,
				endRadius: 0.8,
			});
		}
	}
}

export const HEART = { s: -5, y: 89, l: 5 };

/** Сердце левиафана: янтарь в сетке красного коралла, сосуды держат его за хребет. */
function heart(w: WorldBuilder): void {
	const [cx, cy, cz] = at(HEART.s, HEART.y, HEART.l);
	// Две доли сверху, острый низ чуть вбок: читается с первого взгляда, но не открытка.
	const flesh = sdf.smoothUnion(
		7,
		sdf.ellipsoid([cx - 9, cy + 5, cz], [12, 12.5, 11]),
		sdf.ellipsoid([cx + 10, cy + 6, cz + 1], [10.5, 11, 10]),
		sdf.capsule([cx - 0.5, cy - 3, cz], [cx + 4, cy - 21, cz + 2], 12, 2.2),
	);
	const up = (s: number, l: number): Vec3 => at(s, spineAt(s) - 4, l);
	const [v1, v2, v3, v4] = [up(16, 3), up(2, -2), up(-16, 2), up(-32, -3)];
	const vessels = sdf.union(
		sdf.tube(
			[
				[cx - 6, cy + 14, cz, 5],
				[cx - 10, cy + 23, cz - 1, 4.2],
				[...v2, 3.4],
			],
			3,
		),
		sdf.tube(
			[
				[cx + 7, cy + 14, cz, 4.6],
				[cx + 12, cy + 22, cz, 3.8],
				[...v3, 3],
			],
			3,
		),
		sdf.tube(
			[
				[cx - 16, cy + 12, cz, 3.4],
				[cx - 24, cy + 18, cz, 3],
				[...v1, 2.4],
			],
			3,
		),
		sdf.tube(
			[
				[cx + 17, cy + 12, cz, 3.2],
				[cx + 25, cy + 17, cz, 2.6],
				[...v4, 2],
			],
			3,
		),
	);
	const box: [Vec3, Vec3] = [
		[cx - 48, cy - 26, cz - 40],
		[cx + 48, 126, cz + 40],
	];
	w.sdf(...box, vessels, (_, [x, y, z]) =>
		w.noise.fbm(x / 3 + y / 4, z / 3, 2) > 0.52 ? 'vein' : 'veinDark',
	);
	w.sdf(...box, sdf.rough(flesh, 0.9, 5, 3), (depth, [x, y, z]) => {
		if (depth > 2.4) return 'heartCore';
		// Редкие тёмные жилы; чем ближе к середине и низу, тем жарче.
		const a = Math.atan2(z - cz, x - cx);
		const net = Math.min(
			Math.abs(w.noise.fbm(a * 1.3 + 7, y / 13, 2) - 0.5),
			Math.abs(w.noise.fbm(x / 13 + 31, y / 11 + z / 12, 2) - 0.5),
		);
		if (net < 0.013) return 'heartVein';
		const far =
			Math.hypot((x - cx) / 19, (y - cy + 1) / 20) + (0.7 * (0.12 - Math.min(0.12, net))) / 0.12;
		return far < 0.42 ? 'heartCore' : far < 0.95 ? 'heartHot' : 'heartGlow';
	});
	w.anchor('heart', [cx, cy, cz]);
}

export function leviathan(w: WorldBuilder): void {
	ribs(w);
	vertebrae(w);
	skull(w);
	heart(w);
}
