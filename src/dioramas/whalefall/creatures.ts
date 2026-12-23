import {
	bob,
	custom,
	type EntityInput,
	limbs,
	type Model,
	model,
	rig,
	sdf,
	type Vec3,
	walkPath,
} from '#sdk';

// ─── Скаты ──────────────────────────────────────────────────────────────────

const MANTA = {
	back: { color: '#1b5a94', vary: 0.1 },
	backLight: { color: '#4c9ccb', vary: 0.1 },
	belly: { color: '#f2fbf2', emissive: 0.1, vary: 0.04 },
	wood: { color: '#9a5a34', vary: 0.1 },
	roof: { color: '#f2664a', vary: 0.06 },
	brass: { color: '#d9a042', vary: 0.06 },
	lamp: { color: '#ffb648', emissive: 3 },
};

/** Тело ската с рожками и станционным вагончиком на спине; нос — в +z. */
const mantaBody = model({ size: [16, 20, 40], palette: MANTA, pivot: [8, 5, 20] }, (m) => {
	const f = sdf.smoothUnion(
		3,
		sdf.ellipsoid([8, 5, 21], [6.5, 3.6, 15]),
		sdf.capsule([4, 4.6, 32], [3.4, 3.6, 38], 1.8, 1.1),
		sdf.capsule([12, 4.6, 32], [12.6, 3.6, 38], 1.8, 1.1),
	);
	m.sdf([0, 0, 0], [15, 10, 39], f, (_, [x, y, z]) =>
		y < 4
			? Math.sin(x * 2.1) * Math.sin(z * 0.9) > 0.55
				? 'back'
				: 'belly'
			: Math.abs(x - 7.5) < 1.2 || (z > 29 && y > 5)
				? 'backLight'
				: 'back',
	);
	// Вагончик: борта, окна в два ряда, коралловая крыша, фонарь на носу.
	m.box([4, 8, 11], [11, 9, 26], 'wood');
	m.box([4, 10, 11], [11, 14, 26], 'wood');
	m.clear([5, 10, 12], [10, 14, 25]);
	for (const x of [4, 11])
		for (let z = 13; z < 25; z += 3) m.box([x, 11, z], [x, 13, z + 1], 'lamp');
	for (const x of [6, 9]) for (const z of [11, 26]) m.box([x, 11, z], [x, 13, z], 'lamp');
	for (let z = 10; z < 28; z++)
		for (let x = 3; x <= 12; x++)
			m.box(
				[x, 15, z],
				[x, 15 + Math.round(2.2 * Math.sin((Math.PI * (x - 2.5)) / 10)), z],
				z % 4 === 0 ? 'brass' : 'roof',
			);
	m.box([7, 9, 28], [8, 12, 29], 'brass');
	m.box([7, 13, 28], [8, 14, 29], 'lamp');
});

/** Крыло: внутренняя половина или загнутый кончик. side: +1 — в +x. */
const mantaWing = (side: 1 | -1, tip: boolean): Model => {
	const w = tip ? 17 : 14;
	const X = (x: number): number => (side > 0 ? x : w - 1 - x);
	return model({ size: [w, 4, 36], palette: MANTA, pivot: [side > 0 ? 0 : w, 1.5, 20] }, (m) => {
		for (let x = 0; x < w; x++) {
			const k = (tip ? 14 + x : x) / 31;
			const front = 33 - 21 * k ** 1.7;
			const back = 6 + 6 * Math.sin(Math.PI * k * 0.9) * k + 3 * k;
			for (let z = Math.ceil(back); z <= front; z++) {
				const thick = k < 0.35 && z > back + 4 && z < front - 3 ? 1 : 0;
				m.set([X(x), 1, z], z > front - 1.6 || Math.hypot(x - 7, z - 14) < 2.2 ? 'back' : 'belly');
				m.box(
					[X(x), 2, z],
					[X(x), 2 + thick, z],
					z > front - 2 || z < back + 1.6 ? 'backLight' : 'back',
				);
			}
		}
	});
};
const mantaTail = model({ size: [3, 3, 26], palette: MANTA, pivot: [1.5, 1.5, 25] }, (m) => {
	m.box([1, 1, 0], [1, 1, 25], 'back');
	m.box([0, 1, 16], [2, 1, 25], 'back');
	m.box([1, 1, 0], [1, 1, 1], 'lamp');
});

const manta = rig({
	skeleton: 'custom',
	scale: 0.86,
	parts: {
		body: { model: mantaBody },
		wingL: { model: mantaWing(1, false), parent: 'body', at: [13, 5, 20] },
		wingR: { model: mantaWing(-1, false), parent: 'body', at: [3, 5, 20] },
		tipL: { model: mantaWing(1, true), parent: 'wingL', at: [14, 1.5, 20] },
		tipR: { model: mantaWing(-1, true), parent: 'wingR', at: [0, 1.5, 20] },
		tail: { model: mantaTail, parent: 'body', at: [8, 5, 7] },
	},
});

/** Поезд скатов: вагоны идут друг за другом по дуге над хребтом. */
export const mantas: EntityInput[] = [0, 1, 2].map((i) => ({
	id: `manta${i}`,
	rig: manta,
	at: [140, 160, 60] as Vec3,
	onClick: 'spin',
	animate: [
		custom((pose, t) => {
			const a = MANTA_START - (t - 2) * 0.07 + i * 1.08;
			const [x, z] = [150 + 92 * Math.cos(a), 92 + 74 * Math.sin(a)];
			pose.position = [x, 150 - 19 * Math.sin(a) + 1.6 * Math.sin(t * 1.1 + i), z];
			// Нос — по ходу, крен внутрь дуги.
			const yaw = Math.atan2(92 * Math.sin(a), -74 * Math.cos(a));
			// Средний заложил вираж: видна синяя спина с вагончиком.
			pose.rotation = [
				0.08 * Math.sin(t * 0.8 + i),
				yaw + (i === 1 ? 0.5 : 0),
				i === 1 ? -0.6 : -0.24,
			];
		}),
		limbs({
			wingL: ({ t }) => [0, 0, 6 + 20 * Math.sin(t * 1.5 - i)],
			wingR: ({ t }) => [0, 0, -6 - 20 * Math.sin(t * 1.5 - i)],
			tipL: ({ t }) => [0, 0, 4 + 24 * Math.sin(t * 1.5 - i - 0.8)],
			tipR: ({ t }) => [0, 0, -4 - 24 * Math.sin(t * 1.5 - i - 0.8)],
			tail: ({ t }) => [5 * Math.sin(t * 1.5 - i - 1), 8 * Math.sin(t * 0.9 + i), 0],
		}),
	],
}));
const MANTA_START = -2.05;

// ─── Медузы-фонари ──────────────────────────────────────────────────────────

const jelly = (r: number, body: string, glow: string): { bell: Model; arms: Model } => {
	const s = r * 2 + 4;
	const c = s / 2;
	const palette = {
		bell: { color: body, emissive: 0.22, vary: 0.05 },
		glow: { color: glow, emissive: 0.75, vary: 0.05 },
		arm: { color: body, emissive: 0.14, vary: 0.1 },
	};
	return {
		bell: model({ size: [s, r + 4, s], palette, pivot: [c, 1, c] }, (m) => {
			const f = sdf.subtract(
				sdf.ellipsoid([c, 1, c], [r, r * 1.05, r]),
				sdf.ellipsoid([c, -1, c], [r - 1.6, r * 0.8, r - 1.6]),
			);
			m.sdf([0, 0, 0], [s - 1, r + 3, s - 1], f, (_, [x, y, z]) => {
				const a = Math.atan2(z + 0.5 - c, x + 0.5 - c);
				return y < 2 || Math.abs(Math.sin(a * 4)) < 0.24 ? 'glow' : 'bell';
			});
			m.sphere([c, r * 0.35, c], r * 0.34, 'glow');
		}),
		arms: model({ size: [s, r * 3, s], palette, pivot: [c, r * 3, c] }, (m) => {
			for (let i = 0; i < 9; i++) {
				const a = i * 2.4;
				const d = r * (i < 3 ? 0.24 : 0.74);
				const len = r * (i < 3 ? 2.9 : 1.5 + (i % 3) * 0.5);
				const p = (k: number): Vec3 => [
					c + Math.cos(a + k) * d * (1 - 0.25 * k),
					r * 3 - len * k,
					c + Math.sin(a + k) * d * (1 - 0.25 * k),
				];
				m.curve([p(0), p(0.33), p(0.66), p(1)], i < 3 ? 'glow' : 'arm', {
					radius: i < 3 ? 0.5 : 0,
				});
			}
		}),
	};
};
const jellyRig = (r: number, scale: number, body: string, glow: string) => {
	const { bell, arms } = jelly(r, body, glow);
	const c = (r * 2 + 4) / 2;
	return rig({
		skeleton: 'custom',
		scale,
		parts: { bell: { model: bell }, arms: { model: arms, parent: 'bell', at: [c, 2, c] } },
	});
};
const JELLIES = [
	jellyRig(9, 0.42, '#ff9a6a', '#ffd08a'),
	jellyRig(9, 0.34, '#6fe0d6', '#c8fff0'),
	jellyRig(9, 0.6, '#ff8f7a', '#ffd9a0'),
];

export const jellies: EntityInput[] = (
	[
		// Крупные — на переднем плане по краям кадра.
		[52, 92, 176, 2],
		[228, 84, 176, 2],
		[70, 118, 150, 0],
		[96, 104, 176, 1],
		[212, 108, 166, 1],
		[40, 116, 120, 1],
		[30, 82, 130, 0],
		[246, 92, 90, 1],
	] as const
).map(([x, y, z, kind], i) => ({
	rig: JELLIES[kind],
	at: [x, y, z] as Vec3,
	animate: [
		bob({ amp: 6, period: 6 + (i % 4), phase: i * 1.7 }),
		custom((pose, t) => {
			pose.position[0] += 6 * Math.sin(t * 0.4 + i * 2.1);
			pose.rotation[2] += 0.16 * Math.sin(t * 0.5 + i);
			pose.rotation[0] += 0.12 * Math.sin(t * 0.4 + i * 1.3);
		}),
		limbs({ arms: ({ t }) => [10 * Math.sin(t * 0.9 + i), 0, 12 * Math.sin(t * 0.8 + i * 1.4)] }),
	],
}));

// ─── Батискаф ───────────────────────────────────────────────────────────────

const SUB = {
	hull: { color: '#f0a92e', vary: 0.06 },
	hullDark: { color: '#c9781f', vary: 0.07 },
	brass: { color: '#8a5a2c', vary: 0.08 },
	glassLit: { color: '#ffd58a', emissive: 1 },
	beamLamp: { color: '#fff2cc', emissive: 2.2 },
};

/** Корпус-бочонок с латунными обручами, рубкой и круглым окном; нос — в +z. */
const subHull = model({ size: [24, 28, 38], palette: SUB, pivot: [12, 11, 18] }, (m) => {
	const f = sdf.smoothUnion(
		2,
		sdf.ellipsoid([12, 11, 20], [9, 9, 15]),
		sdf.capsule([12, 11, 10], [12, 11, 3], 5, 2.4),
		sdf.capsule([12, 18, 17], [12, 22, 17], 4.2, 4),
	);
	m.sdf([0, 0, 0], [23, 27, 37], f, (_, [, y, z]) =>
		z % 8 === 0 && y < 20 ? 'brass' : y < 7 ? 'hullDark' : 'hull',
	);
	m.sdf([0, 0, 0], [23, 27, 37], sdf.ellipsoid([12, 11.5, 31], [5.6, 5.6, 4.6]), 'glassLit');
	m.sdf(
		[0, 0, 0],
		[23, 27, 37],
		(x, y, z) => Math.hypot(Math.hypot(x - 12, y - 11.5) - 6.4, z - 31) - 1.3,
		'brass',
	);
	for (const x of [2, 20]) for (const z of [14, 21]) m.sphere([x + 0.5, 12, z], 2, 'glassLit');
	m.cylinder([12, 25, 17], 3, 2, 'brass');
	m.box([11, 1, 9], [12, 3, 28], 'brass');
	// Рули и фары.
	m.box([4, 11, 2], [19, 11, 6], 'hullDark');
	m.box([12, 5, 1], [12, 18, 5], 'hullDark');
	for (const x of [4, 18]) {
		m.box([x, 3, 28], [x + 1, 5, 32], 'brass');
		m.box([x, 3, 33], [x + 1, 5, 33], 'beamLamp');
	}
});
const screw = model({ size: [11, 11, 2], palette: SUB, pivot: [5.5, 5.5, 1] }, (m) => {
	for (let i = 0; i < 3; i++) {
		const a = (i / 3) * Math.PI * 2;
		m.line([5, 5, 0], [5 + 4.6 * Math.cos(a), 5 + 4.6 * Math.sin(a), 0], 'brass');
		m.line([5, 5, 1], [5 + 4.6 * Math.cos(a + 0.3), 5 + 4.6 * Math.sin(a + 0.3), 1], 'brass');
	}
});
export const SUB_AT: Vec3 = [199, 58, 211];
export const submarine: EntityInput = {
	id: 'sub',
	rig: rig({
		skeleton: 'custom',
		scale: 0.62,
		parts: {
			hull: { model: subHull },
			screw: { model: screw, parent: 'hull', at: [12, 11, 0] },
		},
	}),
	at: SUB_AT,
	animate: [
		custom((pose, t) => {
			// Медленно подходит к городу и отступает, покачиваясь.
			const k = 5 * Math.sin(t * 0.13 - 0.26);
			pose.position[0] -= k * 0.7;
			pose.position[2] -= k * 0.7;
			pose.position[1] += 1.4 * Math.sin(t * 0.8);
			pose.rotation = [
				0.12 + 0.03 * Math.sin(t * 0.7),
				-2.42 + 0.05 * Math.sin(t * 0.3),
				0.05 * Math.sin(t * 0.6),
			];
		}),
		limbs({ screw: ({ t }) => [0, 0, t * 300] }),
	],
};

// ─── Рыбы и водолазы ────────────────────────────────────────────────────────

/** Рыбка: вытянутое тело, светлое брюшко, хвост-вилка; нос — в +z. */
const fish = (back: string, belly: string, scale: number): Model =>
	model(
		{
			size: [3, 6, 15],
			palette: {
				back: { color: back, emissive: 0.1, vary: 0.05 },
				belly: { color: belly, emissive: 0.1, vary: 0.04 },
			},
			scale,
			pivot: [1.5, 3, 7.5],
		},
		(m) => {
			m.sdf([0, 0, 3], [2, 5, 14], sdf.ellipsoid([1.5, 3, 9], [1.4, 2.3, 5.6]), (_, p) =>
				p[1] < 3 ? 'belly' : 'back',
			);
			for (const [y, z] of [
				[3, 3],
				[2, 3],
				[4, 2],
				[1, 2],
				[5, 1],
				[0, 1],
				[5, 0],
				[0, 0],
			])
				m.set([1, y, z], 'back');
		},
	);

/** Косяк-лента кружит слева над черепом: рыбы плывут друг за другом, лента вьётся. */
const river = (m: Model, count: number, offset: number): EntityInput => ({
	model: m,
	count,
	at: [60, 100, 130],
	animate: custom((pose, t, { index }) => {
		const jitter = (k: number): number => {
			const v = Math.sin((index + offset * 10) * 12.9898 + k * 78.233) * 43758.5453;
			return v - Math.floor(v) - 0.5;
		};
		const place = (time: number): Vec3 => {
			const a = offset + time * 0.24 + index * 0.075 + jitter(1) * 0.12;
			const r = 1 + 0.12 * Math.sin(a * 3) + jitter(2) * 0.26;
			return [
				74 + 32 * r * Math.cos(a),
				115 + 10 * Math.sin(a + 2.4) + 4 * Math.sin(a * 3 + time * 0.3) + jitter(3) * 9,
				112 + 30 * r * Math.sin(a),
			];
		};
		const [p, q] = [place(t), place(t + 0.1)];
		pose.position = p;
		pose.rotation = [0, Math.atan2(q[0] - p[0], q[2] - p[2]) + 0.12 * Math.sin(t * 7 + index), 0];
	}),
});
export const shoals: EntityInput[] = [
	river(fish('#ff9d3c', '#ffe9c2', 0.42), 34, 1.2),
	river(fish('#ffb75e', '#fff2d6', 0.28), 40, 4.1),
];

const SUITS = ['#f6f0dc', '#36b6cf', '#d9553f'] as const;
const DIVERS = SUITS.map((suit) =>
	model(
		{
			size: [7, 14, 7],
			palette: {
				suit: { color: suit, vary: 0.05 },
				helmet: { color: '#e0a13c', vary: 0.04 },
				visor: { color: '#ffd078', emissive: 0.9 },
				boot: { color: '#3b2a2a', vary: 0.05 },
			},
			scale: 0.5,
			pivot: [3.5, 0, 3.5],
		},
		(m) => {
			for (const x of [1, 4]) {
				m.box([x, 0, 2], [x + 1, 1, 5], 'boot');
				m.box([x, 2, 2], [x + 1, 4, 4], 'suit');
			}
			m.box([1, 5, 2], [5, 8, 4], 'suit');
			m.box([0, 5, 2], [0, 8, 4], 'suit');
			m.box([6, 5, 2], [6, 8, 4], 'suit');
			m.box([1, 9, 1], [5, 13, 5], 'helmet');
			m.box([2, 10, 6], [4, 12, 6], 'visor');
			m.box([2, 5, 0], [4, 8, 1], 'helmet');
		},
	),
);
export const divers = (
	paths: ReadonlyArray<ReadonlyArray<Vec3 | readonly [number, number]>>,
): EntityInput[] =>
	paths.map((path, i) => ({
		model: DIVERS[i % DIVERS.length],
		animate: [
			walkPath([...path], { loop: 'pingpong', speed: 1.8 + 0.4 * (i % 3), pause: 1 }),
			bob({ amp: 0.25, period: 0.9 }),
		],
	}));
