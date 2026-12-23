import { type Field, sdf, type Vec3, type WorldBuilder } from '#sdk';

/** Голова: центр в мире, масштаб и поворот — колосс смотрит вниз и влево, на мост. */
export const HEAD = { x: 142, y: 130, z: 74, scale: 1.22 };
const YAW = -0.3;
const PITCH = 0.12;
const ROLL = -0.05;

const [cy, sy] = [Math.cos(YAW), Math.sin(YAW)];
const [cp, sp] = [Math.cos(PITCH), Math.sin(PITCH)];
const [cr, sr] = [Math.cos(ROLL), Math.sin(ROLL)];

/** Точка головы (x вправо, y вверх, z к зрителю) → мир. */
export function headToWorld([x, y, z]: Vec3): Vec3 {
	const [x1, y1] = [x * cr - y * sr, x * sr + y * cr];
	const [y2, z2] = [y1 * cp - z * sp, y1 * sp + z * cp];
	const k = HEAD.scale;
	return [HEAD.x + (x1 * cy + z2 * sy) * k, HEAD.y + y2 * k, HEAD.z + (z2 * cy - x1 * sy) * k];
}

export function worldToHead(wx: number, wy: number, wz: number): Vec3 {
	const k = HEAD.scale;
	const [dx, dy, dz] = [(wx - HEAD.x) / k, (wy - HEAD.y) / k, (wz - HEAD.z) / k];
	const [x1, z2] = [dx * cy - dz * sy, dx * sy + dz * cy];
	const [y1, z] = [dy * cp + z2 * sp, z2 * cp - dy * sp];
	return [x1 * cr + y1 * sr, y1 * cr - x1 * sr, z];
}

/** Глаза: открытый — слева от зрителя (ближе к мосту), второй ещё спит. */
export const EYE: Vec3 = [-13.5, 3.5, 20];
const SLEEPY: Vec3 = [13.5, 3.5, 20];
export const EYE_RADIUS = 9.6;

/** Миндалевидный разрез глаза: пересечение двух кругов, w — полуширина, h — полувысота. */
const almond = (x: number, y: number, w: number, h: number): number => {
	const r = (w * w + h * h) / (2 * h);
	return Math.max(Math.hypot(x, y + r - h), Math.hypot(x, y - r + h)) - r;
};

/** Зеркально повторяет форму слева и справа. */
const mirror =
	(f: Field): Field =>
	(x, y, z) =>
		f(Math.abs(x), y, z);

const TIERS: Array<[r: number, y0: number, y1: number]> = [
	[27, 31, 38],
	[22, 38, 45],
	[16.5, 45, 51],
	[10.5, 51, 57],
	[5, 57, 63],
];

const skull = sdf.smoothUnion(
	7,
	sdf.ellipsoid([0, 5, -2], [31, 36, 31]),
	sdf.ellipsoid([0, -17, 3], [26.5, 23, 25]),
	sdf.ellipsoid([0, -34, 17], [11, 7, 8]),
	// Скулы.
	mirror(sdf.ellipsoid([17, -9, 17], [9, 8, 9])),
);
const brows = mirror(
	sdf.tube(
		[
			[3, 11.5, 29.5, 2.6],
			[11, 15, 28.5, 3],
			[20, 14, 23.5, 2.8],
			[27, 8, 15, 2],
		],
		2,
	),
);
const nose = sdf.smoothUnion(
	3,
	sdf.capsule([0, 13, 28], [0, -8, 35.5], 3.2, 4.6),
	mirror(sdf.ellipsoid([5.8, -9.5, 31], [4, 3.4, 4.4])),
);
const upperLip = sdf.tube(
	[
		[-13.5, -20, 23.5, 1.2],
		[-7, -20, 29, 2.6],
		[0, -21, 31, 2.7],
		[7, -20, 29, 2.6],
		[13.5, -20, 23.5, 1.2],
	],
	2,
);
const lowerLip = sdf.tube(
	[
		[-12, -21.4, 24, 1],
		[-6, -25, 28.5, 2.9],
		[0, -25.8, 30, 3.2],
		[6, -25, 28.5, 2.9],
		[12, -21.4, 24, 1],
	],
	2,
);
const ears = mirror(
	sdf.smoothUnion(
		3,
		sdf.subtract(
			sdf.ellipsoid([32, 0, -2], [4.5, 12, 7.5]),
			sdf.ellipsoid([36.5, 1, 0], [3, 8, 4.6]),
			1,
		),
		sdf.capsule([32, -10, 0], [32.5, -28, 2], 3.4, 4),
	),
);
/** Корона: золотой обруч и ступенчатый лотос. */
const band: Field = (x, y, z) =>
	Math.max(
		Math.hypot(x, (z + 1) * 1.01) - 30.5 - 1.4 * Math.cos((y - 25.5) * 0.6),
		Math.abs(y - 25.5) - 5.5,
	);
const lotus: Field = (x, y, z) => {
	const a = Math.atan2(z, x);
	const r = Math.hypot(x, z + 2);
	let d = Infinity;
	TIERS.forEach(([radius, y0, y1], i) => {
		const k = (y - y0) / (y1 - y0);
		const petals = 1.1 * Math.abs(Math.cos(a * (7 - i) + i));
		d = Math.min(
			d,
			Math.max(
				r - radius - petals * (0.5 + k) - 1.6 * k + 1,
				y0 - 1 - y,
				y - y1 + 1.2 - petals * 0.8,
			),
		);
	});
	return d;
};
/** Налобная пластина короны: пламевидный лист. */
const crest: Field = (x, y, z) =>
	Math.max(
		Math.abs(x) - 8 * Math.max(0, 1 - ((y - 27) / 19) ** 2) ** 0.8,
		20 - y,
		y - 46,
		Math.abs(z - 30.5 + (y - 24) * 0.12) - 2,
	);

const dome = (c: Vec3, r: number): Field => sdf.sphere(c, r);
const openCut: Field = (x, y, z) =>
	Math.max(almond(x - EYE[0], y - EYE[1] + 1.8, 11.4, 5.7), 12 - z);
const lidRim =
	(c: Vec3, h: number, w = 11.4): Field =>
	(x, y, z) =>
		Math.max(
			Math.abs(almond(x - c[0], y - c[1], w, h)) - 1.5,
			Math.hypot(x - c[0], y - c[1], z - c[2]) - 12,
			14 - z,
		);

const face: Field = (() => {
	const flesh = sdf.smoothUnion(2.4, skull, brows, nose, ears);
	const sockets = mirror(sdf.ellipsoid([13.5, 3.5, 33], [12, 8, 7.5]));
	const carved = sdf.subtract(flesh, sockets, 3);
	const lids = sdf.smoothUnion(1.2, carved, dome(EYE, 10.3), dome(SLEEPY, 10.3));
	const withEye = sdf.union(
		sdf.subtract(lids, openCut),
		sdf.subtract(lidRim([EYE[0], EYE[1] - 1.8, EYE[2]], 6.3), sdf.sphere(EYE, EYE_RADIUS + 0.2)),
	);
	const mouth = sdf.union(sdf.smoothUnion(0.8, withEye, upperLip), lowerLip);
	return mouth;
})();
const headgear = sdf.union(band, lotus, crest);

const nearHead = (l: Vec3): boolean => Math.hypot(l[0], l[1] - 8, l[2]) < 80;

export const headField: Field = (x, y, z) => {
	const l = worldToHead(x, y, z);
	if (!nearHead(l)) return Math.hypot(x - HEAD.x, y - HEAD.y - 10, z - HEAD.z) - 60;
	return Math.min(face(...l), headgear(...l)) * HEAD.scale;
};

/** Правая от зрителя рука протянута вдоль груди: раскрытая ладонь держит храм. */
export const PALM = { x: 142, y: 61, z: 143 };

const [BX, BZ] = [142, 60];
type Node = [x: number, y: number, z: number, r: number];

/** Палец: фаланги с утолщёнными суставами. */
const finger = (...points: Node[]): Field =>
	sdf.smoothUnion(
		1.2,
		sdf.tube(points, 1),
		...points.slice(1, -1).map(([x, y, z, r]) => sdf.sphere([x, y, z], r + 0.55)),
	);

/** Раскрытая ладонь: пальцы смотрят влево, к мосту, и чуть загнуты. */
const openHand = sdf.smoothUnion(
	2.6,
	sdf.subtract(
		sdf.smoothUnion(
			7,
			sdf.box([PALM.x - 1, 54.5, PALM.z - 1], [25, 6.5, 20], 6),
			// Холмы ладони: у запястья и под большим пальцем.
			sdf.ellipsoid([PALM.x + 17, 59, PALM.z - 10], [10, 6, 11]),
			sdf.ellipsoid([PALM.x + 12, 58.5, PALM.z + 13], [14, 6.5, 8]),
		),
		sdf.ellipsoid([PALM.x - 6, 66, PALM.z - 1], [20, 9, 15]),
		3,
	),
	finger(
		[PALM.x + 12, 57, PALM.z + 17, 6.6],
		[PALM.x - 3, 57.5, PALM.z + 27, 5.6],
		[PALM.x - 18, 60, PALM.z + 31, 4.2],
	),
);
/** Пальцы от ближнего к дальнему: отступ, длина, подъём и высота последней фаланги. */
const F: Array<[z: number, k: number, curl: number, tip: number]> = [
	[16.5, 1, 0, 3],
	[5.5, 1.08, 3, 6],
	[-6, 1, 7, 8],
	[-17, 0.9, 8, 5],
];
const palmFingers = sdf.union(
	...F.map(([dz, k, curl, tip]) =>
		finger(
			[PALM.x - 20, 55, PALM.z + dz * 0.94, 5.4],
			[PALM.x - 20 - 19 * k, 55 + curl * 0.3, PALM.z + dz * 1.06, 4.9],
			[PALM.x - 20 - 33 * k, 58.5 + curl, PALM.z + dz * 1.08, 4.4],
			[PALM.x - 20 - 42 * k + curl * 0.6, 65 + curl * 1.6, PALM.z + dz * 1.06, 3.9],
			// Кончик загнут внутрь, к храму.
			[PALM.x - 20 - 42 * k + curl * 0.6 + tip * 0.5, 65 + curl * 1.6 + tip, PALM.z + dz * 1.02, 3],
		),
	),
);

/** Швы между фалангами раскрытой ладони. */
const knuckle = ([x, y, z]: Vec3): boolean => {
	if (x > PALM.x - 34 || y < 48 || z < 120) return false;
	return F.some(([dz, k, curl]) => {
		if (Math.abs(z - PALM.z - dz * 1.06) > 5.6) return false;
		return (
			(y < 62 + curl &&
				(Math.abs(x - PALM.x + 20 + 19 * k) < 0.7 || Math.abs(x - PALM.x + 20 + 33 * k) < 0.7)) ||
			Math.abs(y - Math.round(66 + curl * 1.6)) < 0.6
		);
	});
};

/** Вторая рука вцепилась в край утёса: колосс собирается встать. */
export const GRIP: Vec3 = [50, 120, 108];
const grip = sdf.smoothUnion(
	3,
	sdf.ellipsoid([GRIP[0] - 1, GRIP[1] + 1, GRIP[2]], [20, 6.5, 13]),
	finger(
		[GRIP[0] + 14, 121, GRIP[2] - 6, 5.6],
		[GRIP[0] + 26, 119, GRIP[2] + 2, 5],
		[GRIP[0] + 29, 106, GRIP[2] + 6, 4],
	),
);
const gripFingers = sdf.union(
	...[-17, -6, 5, 16].map((dx, i) => {
		const k = [0.8, 1, 1.05, 0.95][i];
		const x = GRIP[0] + dx;
		return finger(
			[x, 121, GRIP[2] + 7, 5.2],
			[x + dx * 0.06, 123.5, GRIP[2] + 7 + 14 * k, 5],
			[x + dx * 0.12, 114, GRIP[2] + 10 + 20 * k, 4.6],
			[x + dx * 0.12, 114 - 16 * k, GRIP[2] + 9 + 20 * k, 3.7],
		);
	}),
);

const torso = sdf.smoothUnion(
	12,
	sdf.capsule([BX - 48, 58, BZ], [BX + 48, 58, BZ], 22),
	sdf.ellipsoid([BX, 24, BZ - 4], [62, 52, 32]),
	sdf.capsule([BX, 62, BZ + 2], [HEAD.x, 104, HEAD.z - 6], 27, 25),
	// Рука с храмом: плечо вниз, предплечье поперёк груди.
	sdf.capsule([BX + 58, 56, BZ], [BX + 80, 26, 92], 21, 15.5),
	sdf.capsule([BX + 80, 26, 94], [PALM.x + 32, 53, PALM.z - 2], 15.5, 10.5),
	// Рука на утёсе.
	sdf.capsule([BX - 58, 58, BZ], [66, 92, 52], 21, 15),
	sdf.capsule([66, 94, 54], [GRIP[0] + 1, GRIP[1] + 1, GRIP[2] - 8], 14.5, 10),
);
/** Далёкие от кисти точки не считают её форму: заметно ускоряет запекание. */
const within =
	(c: Vec3, r: number, f: Field): Field =>
	(x, y, z) => {
		const d = Math.hypot(x - c[0], y - c[1], z - c[2]) - r;
		return d > 9 ? d : f(x, y, z);
	};
const hands = sdf.union(
	within([PALM.x - 16, PALM.y, PALM.z + 2], 56, sdf.union(openHand, palmFingers)),
	within([GRIP[0] + 4, GRIP[1] - 6, GRIP[2] + 10], 42, sdf.union(grip, gripFingers)),
);

export const bodyField: Field = sdf.smoothUnion(3, torso, hands);

/** Изотропный шум из трёх плоских: без диагональных полос на камне. */
export const cloudy = (w: WorldBuilder, x: number, y: number, z: number, scale: number): number =>
	0.5 +
	((w.noise.fbm(x / scale, y / scale, 3) +
		w.noise.fbm(z / scale + 40, y / scale, 3) +
		w.noise.fbm(x / scale + 80, z / scale, 3)) /
		3 -
		0.5) *
		1.6;

/** Каменная кладка: ряды блоков, тёмные швы, потёки и мох на всём, что смотрит вверх. */
export function masonry(w: WorldBuilder, field: Field, mossAt: (x: number, z: number) => number) {
	return (depth: number, [x, y, z]: Vec3): string => {
		if (depth > 2.2) return 'stone';
		const n = cloudy(w, x, y, z, 11);
		const up = (field(x + 0.5, y + 2, z + 0.5) - field(x + 0.5, y - 1, z + 0.5)) / 3;
		const fine = w.noise.value(x / 1.7 + y * 0.7, z / 1.7 + y * 0.4);
		if (up > 0.52 - mossAt(x, z) + (n - 0.5) * 1.5 + w.rng.float(-0.14, 0.14)) {
			return fine > 0.66 ? 'lichenLight' : fine < 0.3 ? 'lichenDark' : 'lichen';
		}
		const row = Math.floor(y / 9);
		const along = Math.abs(x - HEAD.x) > Math.abs(z - HEAD.z) * 1.6 ? z : x;
		const joint = (((along + (row % 2) * 8 + ((row * 37) % 5)) % 16) + 16) % 16;
		if (y % 9 === 0 || joint < 1) return fine > 0.22 ? 'stoneSeam' : 'stoneDark';
		// Потёки: шум вытянут по вертикали.
		const streak = w.noise.fbm(x / 3.2 + z / 4.1, y / 46, 2);
		if (streak < 0.37) return 'stoneDark';
		const block = w.noise.value(
			row * 5.3 + 0.5,
			Math.floor((along + (row % 2) * 8) / 16) * 3.7 + 0.5,
		);
		return block > 0.62 || n > 0.62
			? 'stoneLight'
			: block < 0.24
				? 'stoneDark'
				: n < 0.4
					? 'stoneGreen'
					: 'stone';
	};
}

export function buildColossus(w: WorldBuilder): void {
	// Кисти почти голые: пальцы должны читаться издалека; плечи зарастают сильнее.
	const body = masonry(w, bodyField, (x, z) => (z > 96 && x < 176 ? -0.42 : 0.24));
	const LIGHTER: Record<string, string> = {
		stone: 'stoneLight',
		stoneGreen: 'stone',
		stoneDark: 'stoneGreen',
	};
	// Грудь и плечи темнее: светлая ладонь с храмом отделяется от них.
	const DARKER: Record<string, string> = {
		stoneLight: 'stoneDeep',
		stone: 'stoneDeep',
		stoneGreen: 'stoneDeep',
		stoneDark: 'stoneSeam',
		lichenLight: 'lichen',
		lichen: 'lichenDark',
	};
	w.sdf([20, 0, 20], [254, 128, 186], sdf.rough(bodyField, 0.5, 5), (d, p) => {
		// Золотые браслеты на запястье и предплечье.
		const [x, , z] = p;
		if (z > 88 && x > 168) {
			const k = x - (z - 116) * 0.5;
			if ((k > 170 && k < 174) || (k > 176 && k < 178))
				return w.rng.chance(0.2) ? 'goldDark' : 'gold';
		}
		const m = body(d, p);
		if (knuckle(p)) return 'stoneSeam';
		if (z < 98) return x > 74 ? (DARKER[m] ?? m) : m;
		return LIGHTER[m] ?? m;
	});

	const stone = masonry(w, headField, () => 0.08);
	const [x0, y0, z0]: Vec3 = [HEAD.x - 56, HEAD.y - 58, HEAD.z - 50];
	w.sdf([x0, y0, z0], [HEAD.x + 56, 214, HEAD.z + 56], headField, (d, p) => {
		const l = worldToHead(p[0] + 0.5, p[1] + 0.5, p[2] + 0.5);
		if (headgear(...l) < face(...l) - 0.2 && d < 3) {
			const worn = cloudy(w, p[0], p[1], p[2], 7);
			const crown = crest(...l) < 0.4 || band(...l) < 0.4;
			const base = stone(d, p);
			if (base.startsWith('lichen')) return base;
			// Камень силы в налобной пластине и чеканка вокруг него.
			const gem = Math.hypot(l[0], (l[1] - 32) * 0.8);
			if (crest(...l) < 0.4 && gem < 3.4) return 'jewel';
			if (crest(...l) < 0.4 && ((gem > 4.6 && gem < 5.8) || Math.abs(l[0]) < 0.6))
				return 'goldDark';
			if (crown) return worn < 0.4 ? 'goldDark' : worn > 0.68 ? 'stoneLight' : 'gold';
			// На ступенях лотоса позолота осталась только по кромкам.
			const edge = TIERS.some(([, , top]) => l[1] > top - 2.4 && l[1] <= top + 0.4);
			return edge ? (worn > 0.36 ? 'gold' : 'goldDark') : base;
		}
		const base = stone(d, p);
		// Чистые глаза и губы: швы и мох их не дробят.
		const [ex, ey] = [Math.abs(l[0]) - 13.5, l[1] - 3.5];
		if (l[2] > 10 && Math.hypot(ex, ey * 1.3) < 12) {
			// Сомкнутые веки: тёмная дуга, провисшая к скуле.
			if (l[0] > 0 && Math.abs(ex) < 10.4 && Math.abs(ey + 4.6 - 3 * (ex / 10.4) ** 2) < 0.8)
				return 'stoneInk';
			return base === 'stoneSeam' || base.startsWith('lichen') ? 'stone' : base;
		}
		if (l[2] > 18 && Math.abs(l[0]) < 14 && l[1] < -17 && l[1] > -29) {
			const line = -22.6 + Math.abs(l[0]) * 0.13;
			if (Math.abs(l[1] - line) < 0.65) return 'stoneInk';
			return base.startsWith('lichen') || base === 'stoneSeam' ? 'stone' : base;
		}
		return base;
	});
	// Золотые серьги-кольца.
	for (const s of [-1, 1]) {
		const c = headToWorld([32.5 * s, -36, 2]);
		w.sdf(
			[c[0] - 10, c[1] - 10, c[2] - 10],
			[c[0] + 10, c[1] + 10, c[2] + 10],
			(x, y, z) => Math.hypot(Math.hypot(x - c[0], y - c[1]) - 6.4, z - c[2]) - 2.4,
			(_, p) => (p[1] < c[1] - 6 || w.rng.chance(0.12) ? 'goldDark' : 'gold'),
		);
	}
	const eye = headToWorld(EYE);
	w.anchor('eye', eye);
	w.anchor('gaze', headToWorld([EYE[0], EYE[1], EYE[2] + 24]));
}

/** Корень или лиана по поверхности головы: идёт вниз, обходя рельеф лица. */
function drape(
	w: WorldBuilder,
	from: { azimuth: number; y: number; to: number },
	material: string,
	radius: number,
	wander: number,
): void {
	const seed = w.rng.float(0, 100);
	for (let y = from.y; y > from.to; y -= 0.5) {
		const a = from.azimuth + wander * (w.noise.fbm(y / 13, seed, 2) - 0.5);
		let r = 62;
		while (r > 4) {
			const l: Vec3 = [Math.sin(a) * r, y, Math.cos(a) * r];
			if (Math.min(face(...l), headgear(...l)) < 0) break;
			r -= 0.6;
		}
		const p = headToWorld([Math.sin(a) * r, y, Math.cos(a) * r]);
		const k = (y - from.to) / (from.y - from.to);
		const size = radius * (0.35 + 0.65 * k);
		if (size < 0.8) w.set(p, material);
		else w.sphere(p, size, material);
	}
}

/** Фикус-душитель на короне: корни стекают по виску и щеке спящей стороны. */
export function stranglerFig(w: WorldBuilder): void {
	for (const [azimuth, to, radius] of [
		[0.92, -30, 2.7],
		[1.2, -44, 3.2],
		[1.75, -38, 3],
		[2.4, -40, 2.6],
	])
		drape(w, { azimuth, y: 54, to }, w.rng.chance(0.4) ? 'barkLight' : 'bark', radius, 0.7);
	for (let i = 0; i < 16; i++) {
		const side = w.rng.chance(0.75) ? w.rng.float(0.75, 2.6) : w.rng.float(-2.6, -1.25);
		drape(
			w,
			{ azimuth: side, y: w.rng.float(20, 44), to: w.rng.float(-46, 4) },
			w.rng.pick(['lichenDark', 'lichen', 'lichenLight']),
			0.7,
			0.4,
		);
	}
}
