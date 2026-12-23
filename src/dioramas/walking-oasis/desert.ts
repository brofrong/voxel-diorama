import { custom, type EntityInput, type Model, model, type ModelBuilder } from '#sdk';

/**
 * Камера идёт вместе с шагоходом: он стоит в сетке мира, а пустыня плывёт ему навстречу.
 * Песок — плитки-сущности, периодические вдоль x, поэтому дорога бесконечна.
 */
export const CX = 128;
export const CZ = 96;
/** Уровень песка на тропе. */
export const GROUND = 4;
/** Длина шага (расстояние между следами одной ноги) и его период, с. */
export const STRIDE = 96;
export const STEP_TIME = 15;
export const SPEED = STRIDE / STEP_TIME;
/** Полразмаха ноги и половина расстояния между передними и задними бёдрами. */
export const REACH = STRIDE * 0.375;
export const HIP = { x: 36, y: 74, z: 30 };

const NEAR = 768;
const FAR = NEAR * 3;
/** Какой кусок пустыни в кадре карточки. */
const START = 1010;
/** Секунда кадра карточки: видны все четыре ноги, левая группа оазисов целиком в кадре. */
export const CAPTURE = 6.5;

export const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, v: number): number => {
	const t = clamp01((v - a) / (b - a));
	return t * t * (3 - 2 * t);
};

/** Хеш целой точки → [0, 1): модели сущностей собираются вне `build`, где есть `w.rng`. */
export const hash = (x: number, y: number, seed = 0): number => {
	let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Сглаженный шум, периодический по x (период — в клетках). */
const noise = (x: number, z: number, period: number, seed: number): number => {
	const [ix, iz] = [Math.floor(x), Math.floor(z)];
	const [u, v] = [smooth(0, 1, x - ix), smooth(0, 1, z - iz)];
	const at = (a: number, b: number): number => hash(mod(ix + a, period), iz + b, seed);
	const top = at(0, 0) + (at(1, 0) - at(0, 0)) * u;
	const low = at(0, 1) + (at(1, 1) - at(0, 1)) * u;
	return top + (low - top) * v;
};

/** Столовые горы на горизонте: [x в пустыне, z, радиус, высота]. */
const MESAS = [
	[560, -640, 150, 205],
	[760, -520, 80, 120],
	[1590, -800, 170, 175],
	[1810, -620, 90, 120],
	[60, -760, 170, 210],
	[2010, -700, 130, 180],
] as const;

interface Sand {
	height: number;
	/** 0..1 вдоль волны дюны: до гребня — наветренный склон, после — осыпь. */
	wave: number;
	rock: boolean;
}

const CREST = 0.7;

/** Серповидная дюна: пологий подъём, острый гребень, крутая осыпь в тени. */
const dune = (p: number): number =>
	p < CREST ? (p / CREST) ** 1.45 : (1 - (p - CREST) / (1 - CREST)) ** 1.25;

export function sand(x: number, z: number): Sand {
	const d = z - CZ;
	const wander = 30 * Math.sin(z / 47 + 0.6) + 26 * (noise(x / 64, z / 64, NEAR / 64, 5) - 0.5);
	const wave = mod((x + 0.55 * Math.abs(d) + wander) / 256, 1);
	const lane = d > 0 ? smooth(46, 190, d) : smooth(70, 250, -d);
	const swell = 0.55 + 0.9 * noise(x / 128, z / 110, NEAR / 128, 9);
	let height = GROUND + lane * swell * dune(wave) * (d > 0 ? 4 : 42);
	height += lane * 3 * noise(x / 32, z / 32, NEAR / 32, 3);
	let rock = false;
	if (d < -330) {
		const away = smooth(-330, -620, d);
		const big = mod((x + 0.4 * d + 90 * Math.sin(z / 170)) / NEAR, 1);
		height += away * 74 * dune(big) * (0.5 + noise(x / 256, z / 256, FAR / 256, 21));
		for (const [mx, mz, r, h] of MESAS) {
			const dx = mod(x - mx + FAR / 2, FAR) - FAR / 2;
			// Рваный край: крупные мысы, промоины, бороздки.
			const edge =
				r *
				(0.62 +
					0.5 * noise(x / 96, z / 96, FAR / 96, 31) +
					0.24 * noise(x / 36, z / 36, FAR / 36, 33) +
					0.1 * noise(x / 12, z / 12, FAR / 12, 35));
			const k = 1 - Math.hypot(dx, (z - mz) * 1.15) / edge;
			if (k <= -0.35) continue;
			// Осыпь у подножия и две отвесные ступени.
			const wall =
				0.3 * smooth(-0.35, 0, k) +
				0.32 * smooth(0, 0.08, k) +
				0.1 * smooth(0.1, 0.3, k) +
				0.28 * smooth(0.3, 0.4, k + 0.12 * noise(x / 48, z / 48, FAR / 48, 37));
			if (h * wall > height - GROUND) {
				height = GROUND + h * wall;
				rock = k > -0.12;
			}
		}
	}
	return { height, wave, rock };
}

/** Высота песка под точкой мира в момент t. */
export const sandAt = (x: number, z: number, t: number): number =>
	sand(x + SPEED * t + START, z).height;

const SAND = {
	sand: { color: '#dba66c', vary: 0.07 },
	sandLight: { color: '#eabd85', vary: 0.06 },
	sandDark: { color: '#c98f5a', vary: 0.07 },
	sandRed: { color: '#b57a55', vary: 0.08 },
	rock: { color: '#ad6448', vary: 0.08 },
	rockLight: { color: '#cf8f66', vary: 0.08 },
	rockDark: { color: '#874a40', vary: 0.08 },
};

const paint = (x: number, z: number, { wave, height }: Sand): string => {
	// Ближние осыпи светлее: тёмное пятно у нижней кромки кадра спорило бы с шагоходом.
	const shade = z > CZ + 40 ? 'sandDark' : 'sandRed';
	const n = noise(x / 16, z / 16, NEAR / 16, 14);
	if (wave > CREST + 0.015 && height > GROUND + 4) return n > 0.6 ? 'sandDark' : shade;
	if (wave > CREST - 0.05 && height > GROUND + 4) return 'sandLight';
	// Ветровая рябь поперёк хода.
	const ripple = Math.sin((x * 0.92 + z * 0.3 + 9 * noise(x / 24, z / 24, NEAR / 24, 8)) * 0.785);
	if (ripple > 0.62) return 'sandLight';
	return ripple < -0.72 && n > 0.35 ? 'sandDark' : 'sand';
};

/** Плитка пустыни 64×64 вокселя масштаба `scale` с углом в (x0, z0). */
function tile(x0: number, z0: number, scale: number): Model {
	const rows: Sand[] = [];
	let top = 1;
	for (let k = 0; k < 64 * 64; k++) {
		const s = sand(x0 + ((k % 64) + 0.5) * scale, z0 + (Math.floor(k / 64) + 0.5) * scale);
		rows.push(s);
		top = Math.max(top, Math.round(s.height / scale));
	}
	top = Math.min(64, top);
	return model({ size: [64, top, 64], palette: SAND, scale, pivot: [0, 0, 0] }, (m) => {
		rows.forEach((s, k) => {
			const [i, j] = [k % 64, Math.floor(k / 64)];
			const h = Math.min(top, Math.max(1, Math.round(s.height / scale)));
			if (!s.rock) {
				m.box([i, 0, j], [i, h - 1, j], paint(x0 + i * scale, z0 + j * scale, s));
				return;
			}
			for (let y = 0; y < h; y++) {
				const band = mod(y + Math.round(2 * noise((x0 + i * scale) / 96, y, FAR / 96, 40)), 9);
				m.set([i, y, j], band < 2 ? 'rockLight' : band === 5 ? 'rockDark' : 'rock');
			}
		});
	});
}

/** Полоса плиток, которая плывёт навстречу и заворачивается за краем кадра. */
function band(options: {
	scale: number;
	period: number;
	count: number;
	left: number;
	z0: number;
	rows: number;
	/** На сколько утопить: грубая подложка прячется под мелкими плитками. */
	sink?: number;
}): EntityInput[] {
	const { scale, period, count, left, z0, rows, sink = 0 } = options;
	const size = 64 * scale;
	const unique = period / size;
	const out: EntityInput[] = [];
	for (let r = 0; r < rows; r++) {
		const z = z0 + r * size;
		const tiles = Array.from({ length: unique }, (_, i) => tile(i * size, z, scale));
		for (let i = 0; i < count; i++) {
			out.push({
				model: tiles[i % unique],
				at: [0, -sink, z],
				onClick: 'none',
				animate: custom((pose, t) => {
					pose.position[0] = left + mod(i * size - SPEED * t - START - left, count * size);
				}),
			});
		}
	}
	return out;
}

export const dunes = (): EntityInput[] => [
	...band({ scale: 1, period: NEAR, count: 12, left: CX - 440, z0: 32, rows: 4 }),
	...band({ scale: 2, period: NEAR, count: 12, left: CX - 1010, z0: -224, rows: 2 }),
	...band({ scale: 4, period: FAR, count: 9, left: CX - 1620, z0: -992, rows: 3 }),
	...band({ scale: 4, period: FAR, count: 9, left: CX - 1850, z0: -224, rows: 3, sink: 4 }),
];

// --- Следы-оазисы -----------------------------------------------------------------------------

const GREEN = {
	print: { color: '#c08653', vary: 0.09 },
	printLight: { color: '#e3b27a', vary: 0.07 },
	wet: { color: '#7c4a30', vary: 0.08 },
	shallow: { color: '#3fe0cf', emissive: 0.45, vary: 0.05 },
	deep: { color: '#12a5b0', emissive: 0.4, vary: 0.05 },
	water: { color: '#2fc9c4', kind: 'water' as const },
	grass: { color: '#5fa046', vary: 0.14 },
	grassDark: { color: '#3d7a3c', vary: 0.14 },
	grassLight: { color: '#96c455', vary: 0.12 },
	bloom: '#ef5a78',
	bloomGold: '#ffd257',
	bark: { color: '#80583a', vary: 0.1 },
	barkDark: { color: '#5d3d2b', vary: 0.1 },
	date: { color: '#d9742a', vary: 0.1 },
};

const C = 32;
const PRINT = 0.7;

/** Контур следа: овал подошвы и четыре пальца спереди (+x). Меньше нуля — внутри. */
const outline = (x: number, z: number): number => {
	const [dx, dz] = [x + 0.5 - C + 3, z + 0.5 - C];
	const a = Math.atan2(dz, dx);
	let d = Math.hypot(dx / 1.06, dz) - 18.5 - 1.6 * (noise(a * 1.9 + 9, 3, 99, 2) - 0.5);
	for (const toe of [-0.86, -0.29, 0.29, 0.86])
		d = Math.min(d, Math.hypot(dx - 21.5 * Math.cos(toe), dz - 21.5 * Math.sin(toe)) - 4.6);
	return d;
};

/** Вмятина от ступни: мокрое дно и невысокий валик выдавленного песка. */
const footprint = model({ size: [64, 5, 64], palette: GREEN, scale: PRINT }, (m) => {
	for (let x = 0; x < 64; x++) {
		for (let z = 0; z < 64; z++) {
			const d = outline(x, z);
			if (d > 8) continue;
			if (d < 0) m.set([x, 0, z], 'wet');
			else {
				const h =
					3.6 * Math.sin((Math.PI * (d + 1.6)) / 9.6) * (0.6 + 0.8 * noise(x / 6, z / 6, 99, 12));
				if (h >= 0.4)
					m.box([x, 0, z], [x, Math.min(4, Math.round(h)), z], d < 2 ? 'print' : 'printLight');
			}
		}
	}
});

const pond = model({ size: [64, 3, 64], palette: GREEN, scale: PRINT }, (m) => {
	for (let x = 0; x < 64; x++) {
		for (let z = 0; z < 64; z++) {
			const d = outline(x, z);
			if (d > 0.6) continue;
			m.box([x, 0, z], [x, 1, z], d > -5 + 3 * noise(x / 5, z / 5, 99, 4) ? 'shallow' : 'deep');
			m.set([x, 2, z], 'water');
		}
	}
});

/** Трава, камыш и цветы по кромке следа. */
const verdure = (seed: number): Model =>
	model({ size: [64, 22, 64], palette: GREEN, scale: PRINT }, (m) => {
		for (let x = 0; x < 64; x++) {
			for (let z = 0; z < 64; z++) {
				const d = outline(x, z);
				const lush = noise(x / 7, z / 7, 99, seed);
				if (d < 0.6 || d > 11 || Math.hypot(x - 32, z - 32) > 31.5) continue;
				if (lush < 0.26 + Math.abs(d - 3) * 0.045) continue;
				const h = d < 8 ? Math.round(2.6 * Math.sin((Math.PI * (d + 1.6)) / 9.6)) : 0;
				const k = hash(x, z, seed);
				const tall = k > 0.94 ? 5 : k > 0.62 ? 2 : 1;
				const tone = k > 0.7 ? 'grassLight' : k > 0.3 ? 'grass' : 'grassDark';
				m.box([x, 0, z], [x, h + tall, z], tone);
				if (hash(z, x, seed) > 0.94) m.set([x, h + tall + 1, z], k > 0.5 ? 'bloom' : 'bloomGold');
			}
		}
		// Пышные кусты и камыш.
		for (let i = 0; i < 8; i++) {
			const a = 1.5 + i * 0.62 + 0.5 * hash(i, 1, seed);
			const [x, z] = [C - 3 + 25 * Math.cos(a), C + 24 * Math.sin(a)];
			if (i % 2)
				m.blob([x, 4, z], [4.6, 3.8, 4.6], i % 4 === 1 ? 'grass' : 'grassDark', { roughness: 0.5 });
			else
				for (let k = 0; k < 6; k++) {
					const [px, pz] = [x + k - 2, z + ((k * 7) % 5) - 2];
					m.box([px, 0, pz], [px, 9 + ((k * 5) % 7), pz], 'grassLight');
				}
		}
	});

type Leaves = 'grass' | 'grassLight' | 'grassDark';

/** Крона пальмы: вайи дугой, листочки свисают с обеих сторон черешка. */
export function fronds(
	m: ModelBuilder,
	[x, y, z]: [number, number, number],
	reach: number,
	count: number,
	seed: number,
): void {
	for (let i = 0; i < count; i++) {
		const tier = i % 3;
		const a = (i / count) * Math.PI * 2 + 0.5 * hash(i, 2, seed);
		const [cx, cz] = [Math.cos(a), Math.sin(a)];
		const len = reach * (0.82 + 0.18 * hash(i, 3, seed)) * (tier === 0 ? 0.8 : 1);
		const lift = tier === 0 ? 0.75 : tier === 1 ? 0.42 : 0.12;
		const tone: Leaves = tier === 0 ? 'grassLight' : tier === 1 ? 'grass' : 'grassDark';
		for (let s = 0; s <= len; s += 0.5) {
			const k = s / len;
			const py = y + reach * (lift * Math.sin(k * 2.2) - 0.62 * k ** 2.4);
			const [px, pz] = [x + cx * s, z + cz * s];
			m.set([px, py, pz], tone);
			const side = reach * 0.24 * Math.sin(Math.PI * Math.min(1, k * 0.95 + 0.08)) ** 0.7;
			for (let q = 1; q <= side; q++) {
				for (const e of [-1, 1]) {
					m.set(
						[px - cz * q * e + cx * q * 0.5, py - q * 0.45, pz + cx * q * e + cz * q * 0.5],
						tone,
					);
				}
			}
		}
	}
}

/** Финиковая пальма: изогнутый кольчатый ствол, крона, гроздья. */
export const palm = (height: number, reach: number, seed: number, scale: number): Model => {
	const size = Math.min(64, Math.ceil(reach * 2) + 8);
	const c = size / 2;
	return model(
		{ size: [size, Math.min(64, height + Math.ceil(reach * 0.75)), size], palette: GREEN, scale },
		(m) => {
			const lean = 6.28 * hash(seed, 5);
			const tip = height * 0.1;
			const at = (k: number): [number, number, number] => [
				c + Math.cos(lean) * tip * k ** 2,
				k * height,
				c + Math.sin(lean) * tip * k ** 2,
			];
			for (let y = 0; y <= height; y++) {
				const [x, , z] = at(y / height);
				const r = Math.max(
					0.75,
					(height / 22) * (1 - 0.35 * (y / height)) + (y % 3 === 0 ? 0.45 : 0),
				);
				m.cylinder([x, y, z], r, 1, y % 3 === 0 ? 'barkDark' : 'bark');
			}
			const top = at(1);
			for (let i = 0; i < 4; i++) {
				const a = i * 1.7 + lean;
				m.blob(
					[top[0] + 2.2 * Math.cos(a), top[1] - 2, top[2] + 2.2 * Math.sin(a)],
					[1.4, 2.2, 1.4],
					'date',
				);
			}
			fronds(m, top, reach, 13, seed);
		},
	);
};

const POOLS = 5;
/** Где передняя ступня касается песка и где задняя его отпускает. */
const LAND = CX + HIP.x + REACH;
const LEAVE = CX - HIP.x - REACH;

/** Цепочка следов одной стороны: вмятина → вода → трава → пальмы. */
function trail(side: 1 | -1, phase: number): EntityInput[] {
	const z = CZ + side * HIP.z;
	const edge = CX - (side > 0 ? 332 : 376);
	const greens = [verdure(11 + side), verdure(17 + side)];
	const palms = [
		palm(46, 24, 3 + side, 0.5),
		palm(36, 22, 8 + side, 0.5),
		palm(52, 25, 21 + side, 0.5),
	];
	const place =
		(n: number, rise: (x: number) => number, dx = 0, dz = 0) =>
		(pose: { position: number[]; hidden?: boolean }, t: number): void => {
			// Ступня ставится, когда t/T + phase целое: туда же через четверть шага встаёт задняя.
			const x = LAND + 6 - mod(SPEED * t + STRIDE * phase + 6 + n * STRIDE, POOLS * STRIDE);
			// У самого края кадра старый оазис уходит обратно в песок.
			const y = rise(x) - 48 * (1 - smooth(edge, edge + 30, x));
			pose.position[0] = x + dx;
			pose.position[1] = GROUND + y;
			pose.position[2] = z + dz;
			if (y < -47 || x > LAND + 2) pose.hidden = true;
		};
	const grow = (x: number, from: number, to: number): number => smooth(LEAVE - from, LEAVE - to, x);
	return Array.from({ length: POOLS }, (_, n): EntityInput[] => [
		{
			model: footprint,
			at: [0, 0, 0],
			onClick: 'none',
			animate: custom(place(n, (x) => -4 * smooth(LAND - 7, LAND, x) - 0.5)),
		},
		{
			model: pond,
			at: [0, 0, 0],
			onClick: 'none',
			animate: custom(place(n, (x) => -2.4 + 2 * grow(x, -4, 14))),
		},
		{
			model: greens[n % 2],
			at: [0, 0, 0],
			onClick: 'none',
			animate: custom(place(n, (x) => -12 + 12 * grow(x, 6, 52))),
		},
		{
			model: palms[n % 3],
			at: [0, 0, 0],
			onClick: 'none',
			animate: custom(place(n, (x) => -40 + 41 * grow(x, 8, 80), -10 + (n % 3) * 6, -18)),
		},
		{
			model: palms[(n + 1) % 3],
			at: [0, 0, 0],
			onClick: 'none',
			animate: custom(
				place(n, (x) => -41 + 41 * grow(x, 30, 140), 9 - (n % 2) * 28, 16 - (n % 2) * 12),
			),
		},
		{
			model: palms[(n + 2) % 3],
			at: [0, 0, 0],
			onClick: 'none',
			animate: custom(
				place(n, (x) => -42 + 42 * grow(x, 70, 210), -17 + (n % 2) * 26, 7 + (n % 2) * 10),
			),
		},
	]).flat();
}

export const oases = (): EntityInput[] => [...trail(1, 0.75), ...trail(-1, 0.25)];

/** Огромное солнце у горизонта: воксельный диск из четырёх четвертей. */
const SUN_CELLS = 47;
const quarter = (sx: number, sy: number): Model =>
	model(
		{
			size: [64, 64, 1],
			scale: 4,
			pivot: [sx ? 0 : 64, sy ? 0 : 64, 0.5],
			palette: {
				hot: { color: '#ffce58', emissive: 1.7, vary: 0 },
				warm: { color: '#ffb038', emissive: 1.6, vary: 0 },
				low: { color: '#ff8f28', emissive: 1.5, vary: 0 },
				deep: { color: '#ff6c20', emissive: 1.4, vary: 0 },
			},
		},
		(m) => {
			for (let i = 0; i < 64; i++) {
				for (let j = 0; j < 64; j++) {
					if (Math.hypot(i + 0.5, j + 0.5) > SUN_CELLS) continue;
					const y = sy ? j : -1 - j;
					m.set(
						[sx ? i : 63 - i, sy ? j : 63 - j, 0],
						y > 14 ? 'hot' : y > -8 ? 'warm' : y > -24 ? 'low' : 'deep',
					);
				}
			}
		},
	);

export const sunDisc = (at: [number, number, number], rotate: number): EntityInput[] =>
	[
		[0, 0],
		[1, 0],
		[0, 1],
		[1, 1],
	].map(([sx, sy]) => ({ model: quarter(sx, sy), at, rotate, onClick: 'none' }));

const RUIN = {
	block: { color: '#d8b98c', vary: 0.1 },
	blockLight: { color: '#efd9b0', vary: 0.08 },
	blockDark: { color: '#a98560', vary: 0.1 },
	inlay: { color: '#1fa39d', vary: 0.12 },
	drift: { color: '#dba66c', vary: 0.07 },
	driftLight: { color: '#eabd85', vary: 0.06 },
};

/** Полузасыпанные колонны старого города: через них шагоход уже проходил. */
const ruins = model({ size: [64, 52, 44], palette: RUIN, scale: 0.6 }, (m) => {
	const column = (x: number, z: number, h: number, broken: boolean): void => {
		m.box([x - 5, 0, z - 5], [x + 5, 4, z + 5], 'blockDark');
		for (let y = 5; y < h; y++) {
			for (let i = -5; i <= 5; i++) {
				for (let j = -5; j <= 5; j++) {
					const flute = Math.sin(Math.atan2(j, i) * 8) > 0.55 ? 0.8 : 0;
					if (Math.hypot(i, j) > 4.3 - flute + (y % 9 === 0 ? 0.6 : 0)) continue;
					if (broken && y > h - 6 && y - (h - 6) > 3 + i * 0.7 - j * 0.4) continue;
					m.set(
						[x + i, y, z + j],
						y % 9 === 0
							? 'blockDark'
							: y > h - 13 && y < h - 9 && !broken
								? 'inlay'
								: hash(x + (y >> 2), z, 3) > 0.6
									? 'blockLight'
									: 'block',
					);
				}
			}
		}
		if (!broken) m.box([x - 6, h, z - 6], [x + 6, h + 2, z + 6], 'blockLight');
	};
	column(12, 14, 40, false);
	column(34, 14, 40, false);
	column(54, 16, 23, true);
	column(24, 34, 13, true);
	// Антаблемент на двух уцелевших.
	m.box([4, 43, 8], [42, 47, 20], 'block');
	m.box([3, 48, 7], [43, 49, 21], 'blockLight');
	for (let x = 5; x < 42; x += 3) m.box([x, 44, 21], [x + 1, 46, 21], 'inlay');
	m.box([37, 46, 7], [43, 49, 21], 'air');
	// Упавший барабан и сугробы песка.
	for (let x = 38; x < 54; x++)
		for (let j = -5; j <= 5; j++)
			for (let y = -5; y <= 5; y++)
				if (Math.hypot(j, y) < 4.8)
					m.set([x, y + 5, 34 + j], x % 7 === 0 ? 'blockDark' : 'blockLight');
	for (let x = 0; x < 64; x++)
		for (let z = 0; z < 44; z++) {
			const h = Math.round(
				11 *
					noise(x / 11, z / 11, 99, 6) *
					Math.sin((Math.PI * (x + 0.5)) / 64) *
					Math.sin((Math.PI * (z + 0.5)) / 44) -
					0.5,
			);
			for (let y = 0; y < h; y++)
				if (m.get([x, y, z]) === null) m.set([x, y, z], y % 3 ? 'drift' : 'driftLight');
		}
});

/** Предмет, стоящий на песке: плывёт вместе с ним и возвращается через `span`. `x` — в кадре карточки. */
export const landmark = (
	model: Model,
	x: number,
	z: number,
	rotate = 0,
	sink = 1,
	span = 1152,
): EntityInput => ({
	model,
	at: [0, 0, 0],
	rotate,
	onClick: 'none',
	animate: custom((pose, t) => {
		const left = CX - 620;
		pose.position[0] = left + mod(x - SPEED * (t - CAPTURE) - left, span);
		pose.position[1] = sandAt(pose.position[0], z, t) - sink;
		pose.position[2] = z;
	}),
});

/** Дальняя столовая гора: закрывает край пустыни на западе. */
const butte = model({ size: [64, 40, 64], palette: SAND, scale: 4 }, (m) => {
	for (let x = 0; x < 64; x++)
		for (let z = 0; z < 64; z++) {
			const [dx, dz] = [x - 31.5, z - 31.5];
			const k =
				1 -
				Math.hypot(dx, dz) /
					(20 + 14 * noise(x / 13, z / 13, 99, 51) + 5 * noise(x / 4, z / 4, 99, 52));
			const h = 14 * smooth(-0.6, 0.05, k) + 13 * smooth(0, 0.08, k) + 11 * smooth(0.3, 0.38, k);
			for (let y = 0; y < Math.min(40, h); y++)
				m.set(
					[x, y, z],
					k < -0.05 ? 'sandDark' : y % 7 < 2 ? 'rockLight' : y % 7 === 4 ? 'rockDark' : 'rock',
				);
		}
});

export const relics = (): EntityInput[] => [
	landmark(ruins, CX + 156, CZ - 100, 8, 2),
	landmark(ruins, CX - 215, CZ - 100, -24, 3),
	landmark(ruins, CX + 420, CZ - 90, 40, 3),
	...[
		[-1180, -40, 0],
		[-1330, 230, 90],
		[-900, 520, 40],
	].map(([x, z, turn]): EntityInput => ({
		model: butte,
		at: [0, 0, z],
		rotate: turn,
		onClick: 'none',
		animate: custom((pose, t) => {
			pose.position[0] = CX - 1700 + mod(x + 1700 - SPEED * t, 3200);
		}),
	})),
];

/** Слоистые облака у горизонта: плоские гряды, подсвеченные снизу. */
const cloud = (seed: number): Model =>
	model(
		{
			size: [64, 7, 14],
			scale: 4,
			palette: {
				low: { color: '#ffb27a', emissive: 0.42, vary: 0.03 },
				mid: { color: '#f78f7c', emissive: 0.3, vary: 0.03 },
				top: { color: '#c9708e', emissive: 0.22, vary: 0.03 },
			},
		},
		(m) => {
			for (let x = 0; x < 64; x++)
				for (let z = 0; z < 14; z++) {
					const k =
						Math.sin((Math.PI * (x + 0.5)) / 64) * Math.sin((Math.PI * (z + 0.5)) / 14) ** 0.5;
					const h = 6.6 * k * (0.25 + noise(x / 9, z / 9, 99, seed)) - 0.8;
					const dip = Math.floor(2 * noise(x / 13, z / 6, 99, seed + 5));
					for (let y = dip; y < h; y++)
						m.set([x, y, z], y - dip < 1 ? 'low' : y < 4 ? 'mid' : 'top');
				}
		},
	);

export const clouds = (): EntityInput[] => {
	const shapes = [cloud(3), cloud(41), cloud(27)];
	return (
		[
			[-760, 226, -960],
			[-520, 372, -1010],
			[-330, 196, -940],
			[40, 330, -1000],
			[250, 246, -900],
			[470, 392, -860],
			[-1050, 330, -760],
		] as const
	).map(([x, y, z], i) => ({
		model: shapes[i % 3],
		at: [CX + x, y, CZ + z],
		rotate: 10 - i * 4,
		onClick: 'none',
		animate: custom((pose, t) => {
			pose.position[0] = CX - 1300 + mod(x + 1300 - t * 0.8, 2400);
		}),
	}));
};

/** Пыль из-под ступни: кольцо полупрозрачных клубов, выше — с наветренной стороны. */
export const dustRing = model(
	{
		size: [64, 18, 60],
		scale: 0.9,
		palette: {
			dust: { color: '#eedcaa', kind: 'glass', vary: 0.03 },
			dustLight: { color: '#fdf0cc', kind: 'glass', vary: 0.03 },
		},
	},
	(m) => {
		for (let i = 0; i < 30; i++) {
			const a = i * 2.4;
			const r = 18 + 7 * hash(i, 1, 60);
			const size = 2 + 3.4 * hash(i, 2, 60);
			m.blob(
				[
					32 + r * Math.cos(a),
					size * 0.6 + 5 * hash(i, 3, 60) * hash(i, 4, 60),
					30 + r * Math.sin(a),
				],
				[size * 1.25, size, size * 1.1],
				i % 3 ? 'dust' : 'dustLight',
				{ roughness: 0.55, seed: i },
			);
		}
	},
);
