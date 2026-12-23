import {
	type Behaviour,
	custom,
	type EntityInput,
	limbs,
	type Model,
	model,
	type Rig,
	rig,
	sdf,
	type Vec3,
} from '#sdk';

import { HERO, LENGTH, PORTAL, route } from './track.ts';

/** Воксель поезда и его ход: на главном кадре (`CAPTURE` секунд) паровоз ровно в точке HERO. */
const SCALE = 0.5;
const SPEED = 15;
/** У перрона состав сбавляет ход до `CRAWL` на `SLOW` секунд, разгон и торможение — по `EASE`. */
const CRAWL = 2.6;
const SLOW = 10;
const EASE = 5;
export const CAPTURE = 4;

const TRAIN = {
	navy: { color: '#2a3a7e', vary: 0.07 },
	navyDark: { color: '#1a2250', vary: 0.07 },
	navyLight: { color: '#5570c4', vary: 0.07 },
	iron: { color: '#23222e', vary: 0.08 },
	ironLight: { color: '#4b4a5e', vary: 0.08 },
	gold: { color: '#f0b64a', emissive: 0.12, vary: 0.05 },
	goldDark: { color: '#b27a2c', vary: 0.07 },
	ember: { color: '#ff7a2c', emissive: 3 },
	red: { color: '#b8323c', vary: 0.05 },
	cream: { color: '#f3dcae', emissive: 0.05, vary: 0.04 },
	window: { color: '#ffb045', emissive: 1.5, vary: 0.05 },
	windowHot: { color: '#ffcf7a', emissive: 1.8, vary: 0.04 },
	shade: { color: '#6b3a1c', emissive: 0.5 },
	teal: { color: '#48e6d6', emissive: 2.2 },
	lamp: { color: '#ffd27a', emissive: 1.7 },
	star: { color: '#ffd873', emissive: 5 },
	starHot: { color: '#fff6d8', emissive: 7 },
	glass: { color: '#a8f0ea', kind: 'glass' as const },
	leaf: { color: '#3fa67a', emissive: 0.3, vary: 0.14 },
	leafLight: { color: '#7fe0a4', emissive: 0.5, vary: 0.12 },
	petal: { color: '#ff9ac4', emissive: 0.7, vary: 0.1 },
	tail: { color: '#ff4a3c', emissive: 4 },
};
type Paint = (x: number, y: number, z: number) => keyof typeof TRAIN | null;

/** Модель сущности не больше 64³, поэтому длинный корпус режется на куски вдоль z. */
function hull(width: number, height: number, length: number, paint: Paint): Model[] {
	const step = 50;
	return Array.from({ length: Math.ceil(length / step) }, (_, i) => {
		const from = i * step;
		const size: Vec3 = [width, height, Math.min(step, length - from)];
		return model({ size, palette: TRAIN, pivot: [width / 2, 0, length / 2 - from] }, (m) => {
			for (let z = 0; z < size[2]; z++)
				for (let y = 0; y < height; y++)
					for (let x = 0; x < width; x++) {
						const name = paint(x + 0.5 - width / 2, y, z + from);
						if (name) m.set([x, y, z], name);
					}
		});
	});
}

/** Колёсная пара: два диска со спицами на оси, вращается вокруг x. */
const axle = (r: number, half: number, spokes: number, crank = 0): Model => {
	const size = Math.ceil(r * 2);
	const c = size / 2;
	return model({ size: [half * 2, size, size], palette: TRAIN, pivot: [half, c, c] }, (m) => {
		for (let y = 0; y < size; y++)
			for (let z = 0; z < size; z++) {
				const [v, u] = [y + 0.5 - c, z + 0.5 - c];
				const d = Math.hypot(u, v);
				if (d > r) continue;
				const a = Math.atan2(v, u);
				const spoke = Math.abs(Math.sin((a * spokes) / 2)) * d < 1;
				const name =
					d > r - 1.2 ? 'gold' : d < 1.6 ? 'gold' : r < 6 || spoke || d > r - 2.2 ? 'red' : null;
				if (name) for (const x of [0, 1, half * 2 - 2, half * 2 - 1]) m.set([x, y, z], name);
			}
		m.box([0, c - 1, c - 1], [half * 2 - 1, c, c], 'ironLight');
		if (crank)
			for (const x of [0, half * 2 - 1])
				m.box([x, c - 1, c + crank - 1], [x, c, c + crank], 'gold');
	});
};

const sphereAt = (x: number, y: number, z: number, c: Vec3, r: number): boolean =>
	Math.hypot(x - c[0], y - c[1], z - c[2]) <= r;

const LOCO = 104;
/** Паровоз: ночная синь, латунь, топка на звёздном огне. Нос в +z. */
const locoBody = hull(30, 50, LOCO, (x, y, z) => {
	const ax = Math.abs(x);
	const ring = Math.hypot(x, y + 0.5 - 26);
	// Фара и её обод.
	if (sphereAt(x, y + 0.5, z, [0, 40, 98], 3.4))
		return z < 99 || Math.hypot(x, y - 39.5) > 2.6 ? 'gold' : 'lamp';
	if (ax < 2 && y >= 35 && y < 38 && z > 95 && z < 101) return 'goldDark';
	// Труба с раструбом.
	const chimney = Math.hypot(x, z - 88);
	if (y >= 36 && y < 47) {
		const r = y > 42 ? 3.6 + (y - 42) * 0.8 : 3.4;
		if (chimney <= r) {
			if (y > 43 && chimney < r - 1.6) return 'star';
			return y === 42 || y >= 45 ? 'gold' : 'iron';
		}
	}
	// Сухопарник и песочница.
	for (const [cz, r] of [
		[74, 5.4],
		[56, 6.2],
	]) {
		const d = Math.hypot(x, z - cz);
		if (y >= 35 && d <= (y < 38 ? r : Math.sqrt(Math.max(0, r * r - (y - 38) ** 2))))
			return y === 37 ? 'goldDark' : 'gold';
	}
	// Свисток и клапаны.
	if (ax < 1 && Math.abs(z - 46) < 1 && y >= 36 && y < 43) return 'gold';
	// Котёл.
	if (z >= 30 && z < 98) {
		const smoke = z >= 82;
		const r = smoke ? 11.4 : 10.6;
		const band = [31, 32, 43, 44, 65, 66, 82, 83].includes(z) || z === 96;
		if (ring <= r + (band ? 0.8 : 0)) {
			if (z === 97) {
				if (ring < 2.2) return 'gold';
				if (ring < 7.4 && ring > 6) return 'gold';
				if (ring > 10) return 'goldDark';
				return Math.abs(Math.sin(Math.atan2(y - 26, x) * 2)) < 0.12 ? 'goldDark' : 'iron';
			}
			if (band) return 'gold';
			if (smoke) return 'iron';
			// Стёкла котла: звёздная пыль светится бирюзой.
			if (ring > r - 1.6 && Math.abs(y - 27) < 2.6 && ax > 8) {
				const k = (z - 48) % 11;
				if (z >= 48 && z < 80 && k > 2 && k < 8) return 'teal';
			}
			return y > 32 ? 'navyLight' : y < 19 ? 'navyDark' : 'navy';
		}
	}
	// Поручень вдоль котла.
	if (z >= 30 && z < 94 && Math.abs(ax - 12.2) < 0.8 && y === 32) return 'gold';
	// Площадка и золотая кромка.
	if (z >= 28 && z < 96 && ax <= 14 && (y === 17 || y === 18)) return ax > 13 ? 'gold' : 'iron';
	// Будка.
	if (z >= 4 && z < 30 && y >= 10 && y < 40 && ax <= 13) {
		const wall = ax > 11.6 || z < 6 || z >= 28;
		if (y < 13) return 'iron';
		if (wall) {
			const win = y >= 26 && y < 35;
			if (win && ax > 11.6 && z >= 8 && z < 26 && Math.abs(z - 17) > 1) return 'window';
			if (win && z >= 28 && ax > 5 && ax < 11) return 'windowHot';
			if (y === 24 || y === 36) return 'gold';
			return y > 24 ? 'navy' : 'navyDark';
		}
		return y < 30 && z < 24 ? 'shade' : null;
	}
	if (z >= 1 && z < 33 && y >= 40 && y < 45) {
		const h = 44.4 - (ax / 14.6) ** 2 * 4.4;
		if (ax <= 14.6 && y <= h) return y === 40 ? 'gold' : 'navyDark';
	}
	// Зольник: топка светит из-под будки.
	if (z >= 20 && z < 38 && ax <= 9 && y >= 7 && y < 13) return ax > 7 ? 'ember' : 'iron';
	// Рама, цилиндры, дышло поршня.
	if (z >= 4 && z < 97 && ax <= 6.5 && y >= 8 && y < 18) return 'iron';
	if (z >= 78 && z < 94 && ax > 6 && ax <= 14 && y >= 7 && y < 16) {
		if (Math.hypot(ax - 10.4, y - 11.2) > 4.8) return null;
		return z < 80 || z > 91 ? 'gold' : 'navy';
	}
	if (z >= 64 && z < 78 && Math.abs(ax - 11) < 1 && (y === 11 || y === 12)) return 'ironLight';
	// Метельник.
	if (z >= 94 && y >= 2 && y < 13) {
		const reach = 94 + (13 - y) * 0.95;
		if (z <= reach && ax <= 12 - (z - 94) * 0.75) return Math.floor(ax) % 3 === 0 ? 'gold' : 'red';
	}
	if (z >= 94 && z < 97 && ax <= 13 && y >= 12 && y < 15) return y === 14 ? 'gold' : 'red';
	// Буферные фонари.
	if (z >= 97 && z < 99 && Math.hypot(ax - 9.5, y - 16.5) < 2) return 'windowHot';
	return null;
});

const TENDER = 46;
/** Тендер: вместо угля — пойманная звёздочка в латунной клети. */
const tenderBody = hull(28, 38, TENDER, (x, y, z) => {
	const ax = Math.abs(x);
	const c: Vec3 = [0, 28, 23];
	const d = Math.hypot(x, y + 0.5 - c[1], z + 0.5 - c[2]);
	if (d < 4.6) return 'starHot';
	if (d < 7.2) return 'star';
	if (d >= 8.6 && d < 9.8) {
		const a = Math.atan2(x, z - 22.5);
		if (Math.abs(Math.sin(a * 3)) < 0.17 || Math.abs(y - 28) < 1) return 'gold';
	}
	if (y >= 8 && y < 24 && ax <= 12 && z >= 2 && z < 44) {
		if (y === 23 || y === 10) return 'gold';
		if (ax > 11 && y > 13 && y < 21 && (z === 6 || z === 39)) return 'goldDark';
		if (ax > 11 && y >= 15 && y < 19 && Math.abs(z - 22.5) < 11)
			return Math.abs(z - 22.5) % 5 < 2.5 ? 'teal' : 'navyDark';
		return y < 12 ? 'iron' : 'navy';
	}
	if (y >= 23 && y < 27 && ax <= 12 && z >= 2 && z < 44 && (ax > 11 || z < 3 || z > 42))
		return 'navyLight';
	if (y >= 9 && y < 11 && ax < 2) return 'iron';
	return null;
});

const CAR = 76;
type Kind = 'saloon' | 'garden' | 'lounge';
const HEADS = [1, 0, 1, 1, 0, 1, 1, 1, 0, 1];

/** Вагон: синий низ, кремовый пояс, тёплые окна с силуэтами пассажиров. */
const carBody = (kind: Kind, seed: number): Model[] =>
	hull(28, 42, CAR, (x, y, z) => {
		const ax = Math.abs(x);
		const end = Math.min(z, CAR - 1 - z);
		if (y >= 7 && y < 10 && ax <= 9 && end >= 0) return 'iron';
		if (end < 1) return ax < 5 && y >= 10 && y < 28 ? 'iron' : null;
		const w = 12.4;
		if (y >= 10 && y < 30 && ax <= w) {
			if (ax <= w - 1.4 && end > 2) return y === 10 ? 'iron' : null;
			if (y === 10 || y === 18 || y === 28) return 'gold';
			if (y >= 20 && y < 27 && end > 4) {
				const k = (z - 5) % 11;
				if (k < 8) {
					// Силуэт: голова и плечи на нижней половине окна.
					const who = HEADS[(Math.floor((z - 5) / 11) + seed) % HEADS.length];
					const px = Math.abs(k - 3.5);
					if (who && ((y < 22 && px < 2.6) || (y < 25 && px < 1.6))) return 'shade';
					return y > 24 ? 'windowHot' : 'window';
				}
				return 'cream';
			}
			if (y > 18) return 'cream';
			return y < 13 ? 'navyDark' : 'navy';
		}
		if (kind === 'garden' && y >= 30) {
			// Стеклянная крыша, под ней сад.
			const h = 30 + 10.5 * Math.sqrt(Math.max(0, 1 - (ax / 12.6) ** 2));
			if (y > h) return null;
			if (end < 3) return 'gold';
			if (y > h - 1.3) return z % 12 < 1 || ax < 0.6 ? 'gold' : 'glass';
			const crown = 34.5 + 3 * Math.sin(z / 4.2) + 1.6 * Math.sin(z * 1.7 + x);
			if (y > crown - ax * 0.35) return null;
			const n = Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * 43758.5;
			const r = n - Math.floor(n);
			return r > 0.86 ? 'petal' : r > 0.45 ? 'leafLight' : 'leaf';
		}
		if (y >= 30 && y < 35) {
			const h = 34.6 - (ax / 13.4) ** 2 * 4.6;
			if (ax <= 13.4 && y <= h) return y === 30 && ax > 12 ? 'gold' : 'navyDark';
		}
		// Фонарь крыши: ряд светящихся окошек.
		if (y >= 34 && y < 39 && ax <= 5.4 && end > 5)
			return y === 38 ? 'navyDark' : ax > 4.4 && z % 6 < 4 && y > 34 && y < 37 ? 'window' : 'navy';
		if (kind === 'lounge' && z < 5 && y >= 30 && y < 33 && ax < 2) return 'tail';
		return null;
	});

const smallAxle = axle(4.6, 10, 6);
const drive = axle(8.6, 11, 8, 5);
const pony = axle(5, 10, 8);
/** Спарник: висит на пальце средней оси и всегда горизонтален. */
const rod = model({ size: [1, 3, 42], palette: TRAIN, pivot: [0.5, 1.5, 21] }, (m) => {
	m.box([0, 1, 1], [0, 1, 40], 'gold');
	for (const z of [2, 21, 39]) m.box([0, 0, z - 1], [0, 2, z + 1], 'goldDark');
});

const pieces = (body: Model[]) =>
	Object.fromEntries(
		body.slice(1).map((m, i) => [`hull${i}`, { model: m, parent: 'body', at: m0(body) }]),
	);
/** Точка привязки кусков корпуса: все делят один pivot — середину корпуса. */
const m0 = (body: Model[]): Vec3 => [body[0].pivot[0], body[0].pivot[1], body[0].pivot[2]];
const on = (body: Model[], y: number, z: number, x = 0): Vec3 => [body[0].size[0] / 2 + x, y, z];

const locoRig = rig({
	skeleton: 'custom',
	scale: SCALE,
	parts: {
		body: { model: locoBody[0] },
		...pieces(locoBody),
		d1: { model: drive, parent: 'body', at: on(locoBody, 8.6, 30) },
		d2: { model: drive, parent: 'body', at: on(locoBody, 8.6, 49) },
		d3: { model: drive, parent: 'body', at: on(locoBody, 8.6, 68) },
		p1: { model: pony, parent: 'body', at: on(locoBody, 5, 83) },
		p2: { model: pony, parent: 'body', at: on(locoBody, 5, 94) },
		p0: { model: pony, parent: 'body', at: on(locoBody, 5, 12) },
		rodL: { model: rod, parent: 'd2', at: [-0.6, 9, 14] },
		rodR: { model: rod, parent: 'd2', at: [22.6, 9, 14] },
	},
});
const wagon = (body: Model[], axles: number[]): Rig =>
	rig({
		skeleton: 'custom',
		scale: SCALE,
		parts: {
			body: { model: body[0] },
			...pieces(body),
			...Object.fromEntries(
				axles.map((z, i) => [`a${i}`, { model: smallAxle, parent: 'body', at: on(body, 4.6, z) }]),
			),
		},
	});

const tenderRig = wagon(tenderBody, [9, 23, 37]);
const cars = (['saloon', 'garden', 'saloon', 'saloon', 'lounge'] as Kind[]).map((k, i) =>
	wagon(carBody(k, i * 3), [9, 20, 56, 67]),
);

/** Время круга: тихий ход у перрона, разгон, ход, торможение. */
const EASED = ((SPEED + CRAWL) / 2) * EASE;
const CRUISE = LENGTH - CRAWL * SLOW - 2 * EASED;
const LAP = SLOW + 2 * EASE + CRUISE / SPEED;

/** Путь от точки HERO за время после главного кадра (он на 6-й секунде тихого хода). */
function travelled(t: number): number {
	const from = t - CAPTURE + 6;
	const lap = Math.floor(from / LAP);
	const u = from - lap * LAP;
	const gain = (SPEED - CRAWL) / (2 * EASE);
	let d: number;
	if (u < SLOW) d = CRAWL * u;
	else if (u < SLOW + EASE) d = CRAWL * u + gain * (u - SLOW) ** 2;
	else if (u < LAP - EASE) d = CRAWL * SLOW + EASED + SPEED * (u - SLOW - EASE);
	else {
		const left = LAP - u;
		d = LENGTH - CRAWL * left - gain * left ** 2;
	}
	return lap * LENGTH + d - CRAWL * 6;
}

/** На сколько секунд отстаёт поезд, который на главном кадре на `distance` позади. */
export function lagFor(distance: number): number {
	let lag = 0;
	while (travelled(CAPTURE - lag) > -distance) lag += 0.25;
	return lag;
}

const wrap = (s: number): number => ((s % LENGTH) + LENGTH) % LENGTH;
/** Путь, пройденный головой поезда; `shift` — отставание состава или вагона. */
const run = (t: number, lag: number, shift: number): number =>
	wrap(HERO + travelled(t - lag) - shift);

const ride = (lag: number, shift: number): Behaviour =>
	custom((pose, t) => {
		const s = run(t, lag, shift);
		const { p, yaw, pitch } = route(s);
		pose.position = [p[0], p[1] + 0.8 + 0.06 * Math.sin(t * 9 + shift), p[2]];
		pose.rotation = [pitch, yaw, 0.008 * Math.sin(t * 5 + shift)];
		pose.hidden = s > PORTAL + 44 || s < 24;
	});

/** Угол колеса радиуса `r` вокселей, градусы. */
const turn = (t: number, r: number, lag: number): number =>
	((travelled(t - lag) / (r * SCALE)) * 180) / Math.PI;
const roll = (names: string[], r: number, lag: number) =>
	Object.fromEntries(
		names.map((n) => [n, ({ t }: { t: number }): Vec3 => [turn(t, r, lag), 0, 0]]),
	);

/** Клубы: чем дальше от трубы, тем шире и прозрачнее, золото остывает до бирюзы и звёзд. */
const DUST = {
	hot: { color: '#ffd988', emissive: 0.8, vary: 0.05 },
	amber: { color: '#f0a040', emissive: 0.4, vary: 0.1 },
	rose: { color: '#cf5f8c', emissive: 0.22, vary: 0.12 },
	violet: { color: '#7450c8', emissive: 0.25, vary: 0.12 },
	teal: { color: '#38b4b4', emissive: 0.3, vary: 0.12 },
	spark: { color: '#f4fbff', emissive: 3 },
};
const HUES = ['hot', 'amber', 'rose', 'violet', 'teal', 'teal'] as const;
const PUFFS = 34;
const puffRadius = (i: number): number =>
	2.8 + 5.2 * (i / PUFFS) ** 0.7 + 4 * Math.max(0, i / PUFFS - 0.55);

const puff = (i: number): Model => {
	const k = i / PUFFS;
	const r = puffRadius(i) / 0.7;
	const size = Math.ceil(r * 2) + 4;
	const c = size / 2;
	return model({ size: [size, size, size], palette: DUST, scale: 0.7, pivot: [c, c, c] }, (m) => {
		const lumps = Array.from({ length: 5 }, (_, j): [Vec3, number] => {
			const a = j * 2.4 + i * 1.7;
			const o = r * 0.42;
			return [
				[c + Math.cos(a) * o, c + Math.sin(a * 1.3) * o * 0.8, c + Math.sin(a) * o],
				r * (0.46 + 0.1 * Math.sin(i + j * 3)),
			];
		});
		const f = sdf.smoothUnion(2, ...lumps.map(([p, q]) => sdf.sphere(p, q)));
		for (let z = 0; z < size; z++)
			for (let y = 0; y < size; y++)
				for (let x = 0; x < size; x++) {
					const d = f(x + 0.5, y + 0.5, z + 0.5);
					const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + i * 5.1) * 43758.5453;
					const h = n - Math.floor(n);
					// Дальние клубы редеют до отдельных искр.
					const keep = k < 0.4 ? 1 : (1 - (k - 0.4) / 0.62) ** 1.5;
					if (d > 0) {
						if (d < 2.4 && h > 0.996) m.set([x, y, z], 'spark');
						continue;
					}
					if (d < -2.2 || h > keep) continue;
					const tone = k * 7.5 - 0.2 + (h - 0.5) * 1.1 + ((c - y) / r) * 0.35;
					const name = HUES[Math.min(5, Math.max(0, Math.floor(tone)))];
					m.set([x, y, z], k > 0.3 && h > keep * 0.992 ? 'spark' : name);
				}
	});
};
const puffs = Array.from({ length: PUFFS }, (_, i) => puff(i));

/** Состав целиком: паровоз, тендер, вагоны и шлейф звёздной пыли. */
export function train(
	name: string,
	lag: number,
	count = cars.length,
	plume = PUFFS,
): EntityInput[] {
	const half = (LOCO * SCALE) / 2;
	const out: EntityInput[] = [
		{
			id: name,
			rig: locoRig,
			at: [0, 0, 0],
			animate: [
				ride(lag, 0),
				limbs({
					...roll(['d1', 'd2', 'd3'], 8.6, lag),
					...roll(['p0', 'p1', 'p2'], 5, lag),
					rodL: ({ t }) => [-turn(t, 8.6, lag), 0, 0],
					rodR: ({ t }) => [-turn(t, 8.6, lag), 0, 0],
				}),
			],
		},
	];
	let back = half + 1 + (TENDER * SCALE) / 2;
	out.push({
		id: `${name}-tender`,
		rig: tenderRig,
		at: [0, 0, 0],
		animate: [ride(lag, back), limbs(roll(['a0', 'a1', 'a2'], 4.6, lag))],
	});
	back += (TENDER * SCALE) / 2;
	for (let i = 0; i < count; i++) {
		const at = back + 1 + (CAR * SCALE) / 2;
		out.push({
			id: `${name}-car${i}`,
			rig: cars[count === cars.length ? i : i * 2],
			at: [0, 0, 0],
			animate: [ride(lag, at), limbs(roll(['a0', 'a1', 'a2', 'a3'], 4.6, lag))],
		});
		back += 1 + CAR * SCALE;
	}
	for (let i = 0; i < plume; i++) {
		const k = i / PUFFS;
		const shift = 1.5 - (88 - LOCO / 2) * SCALE + i * 4.9;
		out.push({
			model: puffs[i],
			at: [0, 0, 0],
			onClick: 'none',
			animate: custom((pose, t) => {
				const s = run(t, lag, shift);
				const { p, yaw } = route(s);
				const rise = 25 + 34 * (1 - Math.exp(-i / 13)) + 2.4 * Math.sin(i * 0.55 - t * 1.6) * k;
				const off = -20 * k ** 1.4 + 4 * Math.sin(i * 0.4 - t * 1.1) * k;
				pose.position = [p[0] + Math.cos(yaw) * off, p[1] + rise, p[2] - Math.sin(yaw) * off];
				pose.rotation = [0, i * 1.3 + t * 0.5, 0];
				pose.hidden = s > PORTAL - 6 || s < 24;
			}),
		});
	}
	return out;
}
