import {
	custom,
	type EntityInput,
	limbs,
	type Model,
	model,
	type Rig,
	rig,
	sdf,
	type Vec3,
	type WorldBuilder,
} from '#sdk';

import { CX, CZ, dustRing, GROUND, HIP, mod, REACH, smooth, SPEED, STEP_TIME } from './desert.ts';

/** Панцирь: центр на y = RIM, под ним — бронзовое брюхо. */
export const RIM = 80;
export const SHELL = { x: 74, y: 31, z: 50 };

const HIDE = {
	stone: { color: '#a39a7c', vary: 0.1 },
	stoneLight: { color: '#c9bd97', vary: 0.09 },
	stoneDark: { color: '#6f6a56', vary: 0.1 },
	brass: { color: '#d9a441', vary: 0.09 },
	brassDark: { color: '#9a6a2b', vary: 0.1 },
	tile: { color: '#1fa9a3', vary: 0.1 },
	tileDark: { color: '#14707c', vary: 0.1 },
	ivory: { color: '#e6d3a8', vary: 0.05 },
	eye: { color: '#ff8c1a', emissive: 0.75, vary: 0.04 },
	iris: { color: '#ffd05a', emissive: 1.1 },
	pupil: '#2a1710',
	cloth: { color: '#c23a3a', vary: 0.06 },
	lamp: { color: '#ffc061', emissive: 2.6 },
};

/** Высота купола панциря над RIM. */
export const shellTop = (x: number, z: number): number => {
	const k = 1 - ((x - CX) / SHELL.x) ** 2 - ((z - CZ) / SHELL.z) ** 2;
	return RIM + (k > 0 ? SHELL.y * k ** 0.55 : 0);
};

/** Роговые щитки: ряд вдоль хребта, два ряда по бокам. */
const SCUTES: Array<[number, number]> = [];
for (const row of [-2, -1, 0, 1, 2]) {
	for (let i = -3; i <= 3; i++) {
		SCUTES.push([CX + (i + (row % 2 === 0 ? 0 : 0.5)) * 31, CZ + row * 23.5]);
	}
}

export const scute = (x: number, z: number): { near: number; seam: number } => {
	let [a, b] = [Infinity, Infinity];
	for (const [sx, sz] of SCUTES) {
		const d = Math.hypot(x - sx, z - sz);
		if (d < a) [a, b] = [d, a];
		else if (d < b) b = d;
	}
	return { near: a, seam: b - a };
};

export function carapace(w: WorldBuilder): void {
	const { x: rx, z: rz } = SHELL;
	const oval = (x: number, z: number, grow = 0): number =>
		Math.hypot((x - CX) / (rx + grow), (z - CZ) / (rz + grow));
	const field = (x: number, y: number, z: number): number => {
		const o = oval(x, z);
		if (y < RIM) {
			// Брюхо и нависающая кромка с выкружкой.
			const lip = 1.06 - 0.0085 * (RIM - y) ** 1.55;
			return o > lip ? 1 : y < RIM - 15 ? 1 : -1;
		}
		if (y <= RIM + 3) return o - 1.075;
		if (o > 1) return 1;
		const { near, seam } = scute(x, z);
		const bump = seam < 2.6 ? 1.6 : 5 * Math.max(0, 1 - near / 18) + 1;
		return y - shellTop(x, z) - bump;
	};
	w.sdf(
		[CX - rx - 7, RIM - 15, CZ - rz - 6],
		[CX + rx + 7, RIM + SHELL.y + 4, CZ + rz + 6],
		field,
		(_, [x, y, z]) => {
			const a = Math.atan2((z - CZ) / rz, (x - CX) / rx);
			const u = mod((a / Math.PI) * 60, 1);
			if (y < RIM - 9) return u < 0.14 ? 'brassDark' : 'hullDark';
			if (y < RIM - 2) {
				// Фриз: бирюзовый зигзаг в латунных поясах.
				if (y === RIM - 9 || y === RIM - 3) return 'brass';
				return Math.abs(u - 0.5) * 2 * 5 > y - (RIM - 8) ? 'tile' : 'hullLight';
			}
			if (y <= RIM + 3) {
				// Дощатый настил кромки: доски трёх оттенков, латунные заклёпки и окантовка.
				if (y === RIM + 3) return u < 0.12 ? 'hull' : 'hullLight';
				if (y < RIM) return 'brassDark';
				if (y === RIM + 1 && Math.abs(u - 0.5) < 0.16) return 'brass';
				return ['hull', 'hullLight', 'hullMid'][mod(Math.floor((a / Math.PI) * 60) * 7, 3)];
			}
			const { near, seam } = scute(x, z);
			if (seam < 2.6) return 'brass';
			if (seam < 4) return 'scuteDark';
			// Кольца роста: светлая макушка, тёмный край.
			const ring = mod(near, 4.6) < 1.1;
			return near < 6 ? (ring ? 'scute' : 'scuteLight') : ring ? 'scuteDark' : 'scute';
		},
	);

	// Тазобедренные щиты: латунные диски с бирюзой прячут верх ног.
	for (const sx of [-1, 1]) {
		for (const sz of [-1, 1]) {
			const [hx, hz] = [CX + sx * HIP.x, CZ + sz * (HIP.z + 13)];
			for (let i = -12; i <= 12; i++) {
				for (let j = -12; j <= 12; j++) {
					const r = Math.hypot(i, j);
					if (r > 11.5) continue;
					const m =
						r > 9.8
							? 'brass'
							: r > 7
								? 'tile'
								: r > 5.8
									? 'brassDark'
									: r > 2.6
										? 'hullLight'
										: 'brass';
					const y = HIP.y - 5 + j;
					w.box([hx + i, y, CZ + sz * 34], [hx + i, y, hz + sz * (r < 9.8 ? 2 : 3)], m);
				}
			}
		}
	}

	// Шарнир шеи и хвоста.
	w.sdf(
		[CX + 48, 60, CZ - 20],
		[CX + 82, 92, CZ + 20],
		sdf.capsule([CX + 50, 76, CZ], [CX + 72, 77, CZ], 15, 13),
		(_, [x]) => (x % 6 < 2 ? 'brassDark' : 'hull'),
	);
}

const L1 = 38;
const L2 = 37;
/** Лодыжка над песком. */
const ANKLE = 9;

const thigh = model({ size: [32, 54, 30], palette: HIDE, pivot: [16, 46, 15] }, (m) => {
	const f = sdf.smoothUnion(
		4,
		sdf.capsule([16, 42, 15], [16, 10, 15], 13, 9),
		sdf.sphere([16, 8, 15], 9.5),
	);
	m.sdf([0, 0, 0], [31, 53, 29], f, (_, [x, y, z]) => {
		if (y > 16 && y < 21) return y === 16 || y === 20 ? 'brass' : 'tile';
		if (y > 30 && y < 33) return 'brass';
		// Морщины и чешуя.
		return (y + Math.round(1.6 * Math.sin((x + z) * 0.7))) % 6 === 0
			? 'stoneDark'
			: y % 11 < 3
				? 'stoneLight'
				: 'stone';
	});
	// Коленный диск.
	for (const z of [4, 25])
		for (let i = -7; i <= 7; i++)
			for (let j = -7; j <= 7; j++) {
				const r = Math.hypot(i, j);
				if (r < 7.3)
					m.box(
						[16 + i, 8 + j, z],
						[16 + i, 8 + j, z + (z > 15 ? 1 : -1)],
						r > 5.5 ? 'brass' : r > 2.5 ? 'tileDark' : 'brass',
					);
			}
});

const shin = model({ size: [28, 50, 28], palette: HIDE, pivot: [14, 43, 14] }, (m) => {
	const f = sdf.smoothUnion(
		3,
		sdf.capsule([14, 42, 14], [14, 22, 14], 8.4, 8.6),
		sdf.capsule([14, 22, 14], [14, 7, 14], 8.6, 11),
	);
	m.sdf([0, 0, 0], [27, 49, 27], f, (_, [x, y, z]) => {
		if (y > 9 && y < 13) return y === 10 || y === 12 ? 'brass' : 'tile';
		return (y + Math.round(1.6 * Math.sin((x - z) * 0.7))) % 6 === 0
			? 'stoneDark'
			: y % 13 < 3
				? 'stoneLight'
				: 'stone';
	});
	// Латунный наголенник спереди и сзади.
	for (const x of [4, 23]) m.box([x, 18, 11], [x + (x > 14 ? 1 : 0), 36, 16], 'brass');
});

const foot = model({ size: [34, 14, 34], palette: HIDE, pivot: [17, ANKLE, 17] }, (m) => {
	m.sdf(
		[0, 0, 0],
		[33, 13, 33],
		sdf.lathe(
			[17, 0, 17],
			[
				[15, 0],
				[15.4, 2],
				[13.5, 7],
				[11, 13],
			],
		),
		(_, [, y]) => (y < 2 ? 'stoneDark' : y === 6 ? 'brassDark' : 'stone'),
	);
	for (const a of [-0.95, -0.32, 0.32, 0.95]) {
		m.sdf(
			[0, 0, 0],
			[33, 7, 33],
			sdf.ellipsoid([17 + 14.4 * Math.cos(a), 1.5, 17 + 14.4 * Math.sin(a)], [3.4, 4.4, 3.2]),
			'ivory',
		);
	}
});

const leg: Rig = rig({
	skeleton: 'custom',
	scale: 1,
	parts: {
		thigh: { model: thigh },
		shin: { model: shin, parent: 'thigh', at: [16, 46 - L1, 15] },
		foot: { model: foot, parent: 'shin', at: [14, 43 - L2, 14] },
	},
});

/** Где ступня относительно бедра в фазе шага: три четверти стоит на песке, четверть — перенос. */
function step(phase: number): { x: number; lift: number; toe: number } {
	const p = mod(phase, 1);
	if (p < 0.75) return { x: REACH - (p / 0.75) * 2 * REACH, lift: 0, toe: 0 };
	const u = (p - 0.75) / 0.25;
	return {
		x: -REACH + 2 * REACH * smooth(0, 1, u),
		lift: 25 * Math.sin(Math.PI * u) ** 0.85,
		toe: 24 * Math.sin(Math.PI * 2 * Math.min(1, u * 1.02)) * (u < 0.5 ? -1 : -0.7),
	};
}

/** Две кости до ступни, колено выгнуто по ходу (`bend` 1). */
function solve(phase: number, bend: 1 | -1): [number, number, number] {
	const { x, lift, toe } = step(phase);
	const down = HIP.y - (GROUND + ANKLE + lift);
	const d = Math.min(L1 + L2 - 0.2, Math.hypot(x, down));
	const inner = Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d));
	const a = Math.atan2(x, down) + bend * inner;
	const b = Math.atan2(x - L1 * Math.sin(a), down - L1 * Math.cos(a));
	const deg = 180 / Math.PI;
	return [a * deg, (b - a) * deg, -b * deg + toe];
}

const legAt = (front: boolean, side: 1 | -1, phase: number): EntityInput => {
	const bend = 1;
	const angles = (t: number): [number, number, number] => solve(t / STEP_TIME + phase, bend);
	return {
		id: `leg${front ? 'Front' : 'Hind'}${side > 0 ? 'Near' : 'Off'}`,
		rig: leg,
		at: [CX + (front ? HIP.x : -HIP.x), HIP.y - leg.rootLift, CZ + side * HIP.z],
		onClick: 'none',
		animate: limbs({
			thigh: ({ t }) => [0, 0, angles(t)[0]],
			shin: ({ t }) => [0, 0, angles(t)[1]],
			foot: ({ t }) => [0, 0, angles(t)[2]],
		}),
	};
};

/** Черепаший шаг: задняя, та же передняя, вторая задняя, вторая передняя. */
export const legs = (): EntityInput[] => [
	legAt(false, 1, 0),
	legAt(true, 1, 0.75),
	legAt(false, -1, 0.5),
	legAt(true, -1, 0.25),
];

/** Песок из-под ступней: клубы поднимаются в миг касания и оседают; к ним привязаны частицы. */
export const STEPS = ['stepHindNear', 'stepFrontNear', 'stepHindOff', 'stepFrontOff'] as const;
export const footfalls = (): EntityInput[] =>
	STEPS.map((id, i) => ({
		id,
		model: dustRing,
		at: [0, 0, 0],
		onClick: 'none',
		animate: custom((pose, t) => {
			const since = mod(t / STEP_TIME + (4 - i) * 0.25, 1) * STEP_TIME;
			pose.position[0] = CX + (i % 2 ? HIP.x : -HIP.x) + REACH - since * SPEED;
			pose.position[1] = GROUND - 14 + 14 * smooth(0, 0.7, since) - 16 * smooth(2, 5.5, since);
			pose.position[2] = CZ + (i < 2 ? 1 : -1) * HIP.z;
			if (since > 5.5) pose.hidden = true;
		}),
	}));

const neck = (r0: number, r1: number, length: number): Model => {
	const size = Math.ceil(r0 * 2) + 4;
	const c = size / 2;
	return model({ size: [length + 12, size, size], palette: HIDE, pivot: [6, c, c] }, (m) => {
		for (let x = 0; x < length + 10; x++) {
			// Кольца-пластины внахлёст, как у латной перчатки.
			const k = x / (length + 10);
			const r = r0 + (r1 - r0) * k + 1.4 * (1 - (x % 7) / 7);
			for (let y = 0; y < size; y++) {
				for (let z = 0; z < size; z++) {
					const d = Math.hypot(y + 0.5 - c, z + 0.5 - c);
					if (d > r) continue;
					const low = y + 0.5 - c < -r * 0.45;
					m.set(
						[x, y, z],
						x % 7 === 0 ? 'brass' : low ? 'stoneLight' : x % 7 > 4 ? 'stoneDark' : 'stone',
					);
				}
			}
		}
	});
};

/** Голова: клюв, латунная бровь с бирюзой, янтарный глаз, на макушке рубка лоцмана. */
const head = model({ size: [52, 50, 36], palette: HIDE, pivot: [7, 17, 18] }, (m) => {
	const f = sdf.smoothUnion(
		5,
		sdf.ellipsoid([17, 19, 18], [15, 12.5, 14]),
		sdf.ellipsoid([32, 16.5, 18], [14, 9.5, 10.5]),
		sdf.capsule([4, 16, 18], [12, 18, 18], 10, 11),
	);
	m.sdf([0, 6, 0], [51, 49, 35], f, (_, [x, y, z]) => {
		if (y < 13) return 'stoneLight';
		const cell = mod(x + (Math.floor(y / 5) % 2) * 3, 6) === 0 || y % 5 === 0;
		return cell && x < 27 ? 'stoneDark' : (x + y + z) % 9 === 0 ? 'stoneLight' : 'stone';
	});
	// Клюв с крючком.
	m.sdf(
		[33, 4, 0],
		[51, 30, 35],
		sdf.smoothUnion(
			2,
			sdf.ellipsoid([37, 16, 18], [11, 7.5, 9]),
			sdf.capsule([44, 14, 18], [46.5, 7.5, 18], 3.6, 1.2),
		),
		(_, [x, y]) => (y > 19 || x > 46 ? 'brass' : y % 4 === 0 ? 'brassDark' : 'ivory'),
	);
	// Рот — тёмная складка.
	for (let x = 22; x < 44; x++) {
		for (const z of [0, 1]) {
			for (let q = 0; q < 18; q++) {
				const p: Vec3 = [x, 12 - Math.round(2 * Math.sin((x - 22) / 7)), z ? 35 - q : q];
				if (m.get(p) !== null) {
					m.set(p, 'pupil');
					break;
				}
			}
		}
	}
	for (const s of [-1, 1]) {
		const z = 18 + s * 11.2;
		m.sdf([0, 0, 0], [51, 49, 35], sdf.sphere([25, 21, z], 5.4), 'brassDark');
		m.sdf([0, 0, 0], [51, 49, 35], sdf.sphere([25.6, 20.6, z + s * 1.7], 4.5), 'eye');
		// Радужка, вертикальный зрачок и блик.
		for (let i = -3; i <= 3; i++)
			for (let j = -3; j <= 3; j++) {
				if (Math.hypot(i, j) > 3.2) continue;
				const tone =
					i === 0 || (i === 1 && Math.abs(j) < 3) ? 'pupil' : i < 0 && j > 1 ? 'ivory' : 'iris';
				for (let q = 9; q > 3; q--) {
					const at: Vec3 = [26 + i, 20 + j, z + s * q];
					if (m.get(at) === null) continue;
					m.set(at, tone);
					break;
				}
			}
		// Тяжёлое веко-бровь.
		m.sdf([0, 0, 0], [51, 49, 35], sdf.capsule([17, 26, z], [33, 24, z - s], 3.2, 2), (_, [x]) =>
			x % 5 < 2 ? 'tile' : 'brass',
		);
	}
	// Налобник из изразцов.
	for (let x = 8; x < 36; x++) {
		for (let z = 11; z < 25; z++) {
			const r = Math.abs(z + 0.5 - 18);
			if (r > 7 - Math.max(0, x - 26) * 0.6) continue;
			for (let y = 34; y > 18; y--) {
				if (m.get([x, y, z]) === null) continue;
				m.set(
					[x, y + 1, z],
					r > 5.4 - Math.max(0, x - 26) * 0.6
						? 'brass'
						: (x + Math.floor(r)) % 4 < 2
							? 'tile'
							: 'tileDark',
				);
				break;
			}
		}
	}
	// Рубка: помост, четыре столба, шатёр с флагом, лоцман.
	m.box([9, 32, 11], [24, 33, 24], 'stoneDark');
	for (const [x, z] of [
		[9, 11],
		[24, 11],
		[9, 24],
		[24, 24],
	])
		m.box([x, 34, z], [x, 41, z], 'brassDark');
	for (const z of [11, 24]) m.box([9, 35, z], [24, 35, z], 'brass');
	for (let k = 0; k < 5; k++)
		m.box(
			[7 + k * 2, 41 + k, 9 + k * 2],
			[26 - k * 2, 41 + k, 26 - k * 2],
			k % 2 ? 'ivory' : 'cloth',
		);
	m.box([16, 46, 17], [17, 49, 18], 'brass');
	m.box([18, 34, 17], [19, 38, 18], 'tileDark');
	m.box([18, 39, 17], [19, 40, 18], 'ivory');
	m.box([11, 37, 15], [12, 39, 16], 'lamp');
});

/** Цепь с большим фонарём под подбородком. */
const lantern = model({ size: [9, 26, 9], palette: HIDE, pivot: [4.5, 25, 4.5] }, (m) => {
	for (let y = 13; y < 26; y++) m.set([4, y, 4], y % 2 ? 'brass' : 'brassDark');
	m.cone([4.5, 10, 4.5], 4, 4, 'brass');
	m.cylinder([4.5, 3, 4.5], 3, 7, 'lamp');
	for (const [x, z] of [
		[1, 4],
		[7, 4],
		[4, 1],
		[4, 7],
	])
		m.box([x, 2, z], [x, 10, z], 'brass');
	m.cylinder([4.5, 1, 4.5], 3.6, 1, 'brass');
	m.set([4, 0, 4], 'brass');
});

const neckRig: Rig = rig({
	skeleton: 'custom',
	scale: 1,
	parts: {
		a: { model: neck(13.5, 11.5, 22) },
		b: { model: neck(11.8, 10, 20), parent: 'a', at: [28, 15.5, 15.5] },
		head: { model: head, parent: 'b', at: [26, 13.8, 13.8] },
		lantern: { model: lantern, parent: 'head', at: [39, 9, 18] },
	},
});

export const neckAndHead = (): EntityInput => ({
	id: 'head',
	rig: neckRig,
	at: [CX + 66, 77 - neckRig.rootLift, CZ],
	onClick: 'none',
	animate: limbs({
		a: ({ t }) => [0, 3 * Math.sin(t * 0.42), 34 + 2 * Math.sin(t * 0.84)],
		b: ({ t }) => [0, 5 * Math.sin(t * 0.42 - 0.5), -2 + 2 * Math.sin(t * 0.84 - 0.6)],
		head: ({ t }) => [0, -9 + 7 * Math.sin(t * 0.42 - 1), -38 + 3 * Math.sin(t * 0.84 - 1.2)],
		lantern: ({ t }) => [6 * Math.sin(t * 1.3), 0, 6 + 7 * Math.sin(t * 0.84 - 2)],
	}),
});

const tailPart = (r0: number, r1: number, length: number): Model => {
	const size = Math.ceil(r0 * 2) + 3;
	const c = size / 2;
	return model(
		{ size: [length + 4, size, size], palette: HIDE, pivot: [length + 1, c, c] },
		(m) => {
			for (let x = 0; x < length + 4; x++) {
				const r = r1 + (r0 - r1) * (x / (length + 3)) + (x % 6 === 5 ? 1 : 0);
				for (let y = 0; y < size; y++)
					for (let z = 0; z < size; z++)
						if (Math.hypot(y + 0.5 - c, z + 0.5 - c) <= r)
							m.set([x, y, z], x % 6 === 5 ? 'brass' : y > c ? 'stone' : 'stoneLight');
			}
		},
	);
};

const tailRig: Rig = rig({
	skeleton: 'custom',
	scale: 1,
	parts: {
		a: { model: tailPart(9, 6.5, 18) },
		b: { model: tailPart(6.5, 4, 16), parent: 'a', at: [2, 10.5, 10.5] },
		c: { model: tailPart(4, 1.4, 16), parent: 'b', at: [2, 8, 8] },
	},
});

export const tail = (): EntityInput => ({
	id: 'tail',
	rig: tailRig,
	at: [CX - 66, 74 - tailRig.rootLift, CZ],
	onClick: 'none',
	animate: limbs({
		a: ({ t }) => [0, 6 * Math.sin(t * 0.42), 34],
		b: ({ t }) => [0, 9 * Math.sin(t * 0.42 - 0.8), 12],
		c: ({ t }) => [0, 12 * Math.sin(t * 0.42 - 1.6), -26],
	}),
});
