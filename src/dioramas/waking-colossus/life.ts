import { custom, type EntityInput, limbs, model, type Rig, rig, sdf, type Vec3 } from '#sdk';

import { EYE_RADIUS, HEAD } from './colossus.ts';
import { BRIDGE_YAW, bridgeAt } from './gorge.ts';

const C = 20;
/** Глаз колосса: янтарная радужка с кольцами и зрачок. Вдвое мельче мира. */
export const eyeball = model(
	{
		size: [40, 40, 40],
		scale: (EYE_RADIUS * HEAD.scale) / 19,
		pivot: [C, C, C],
		palette: {
			white: { color: '#4a3a1e', vary: 0.08 },
			rim: { color: '#8a4a12', emissive: 0.6 },
			iris: { color: '#ff8f14', emissive: 1.7, vary: 0.1 },
			irisLight: { color: '#ffc340', emissive: 2.3, vary: 0.05 },
			irisDark: { color: '#d9650c', emissive: 1.1, vary: 0.1 },
			glint: { color: '#fff6dc', emissive: 3 },
			pupil: '#120c08',
		},
	},
	(m) => {
		m.sdf([0, 0, 0], [39, 39, 39], sdf.sphere([C, C, C], 19), (_, [x, y, z]: Vec3) => {
			const r = Math.hypot(x + 0.5 - C, y + 0.5 - C);
			if (z < C + 6) return 'white';
			if (r < 5) return 'pupil';
			// Блик от неба и неровные прожилки радужки.
			if (Math.hypot(x - C - 4, y - C - 6) < 2.4) return 'glint';
			const a = Math.atan2(y + 0.5 - C, x + 0.5 - C);
			const vein = Math.sin(a * 7 + 1.3 * Math.sin(a * 3) + r * 0.35) + Math.sin(a * 17 + r) * 0.5;
			if (r < 8 + vein) return 'irisLight';
			if (r < 13.4) return vein > 0.75 ? 'irisLight' : r > 11.4 + vein * 0.6 ? 'irisDark' : 'iris';
			return r < 15 ? 'rim' : 'white';
		});
	},
);

interface Look {
	shirt: string;
	pants: string;
	hat: string;
	pack?: string;
	lantern?: boolean;
}

/** Участник экспедиции: пробковый шлем, рюкзак, фонарь в поднятой руке. */
function explorer(o: Look): Rig {
	const leg = model(
		{ size: [2, 4, 2], pivot: [1, 4, 1], palette: { pants: o.pants, boot: '#3a2a20' } },
		(m) => {
			m.box([0, 0, 0], [1, 3, 1], 'pants');
			m.box([0, 0, 0], [1, 0, 1], 'boot');
		},
	);
	const body = model(
		{
			size: [5, 5, 6],
			pivot: [2.5, 0, 4],
			palette: { shirt: o.shirt, strap: '#5a3c26', pack: o.pack ?? '#8a5a34', roll: '#c8553a' },
		},
		(m) => {
			m.box([0, 0, 3], [4, 4, 5], 'shirt');
			m.box([0, 1, 5], [4, 1, 5], 'strap');
			if (!o.pack) return;
			m.box([0, 0, 0], [4, 4, 2], 'pack');
			m.box([0, 4, 1], [4, 4, 2], 'roll');
		},
	);
	const arm = model(
		{ size: [1, 5, 2], pivot: [0.5, 5, 1], palette: { shirt: o.shirt, skin: '#d9a273' } },
		(m) => {
			m.box([0, 1, 0], [0, 4, 1], 'shirt');
			m.box([0, 0, 0], [0, 0, 1], 'skin');
		},
	);
	const lampArm = model(
		{
			size: [3, 9, 3],
			pivot: [1.5, 9, 1.5],
			palette: {
				shirt: o.shirt,
				skin: '#d9a273',
				iron: '#2b2622',
				lamp: { color: '#ffa532', emissive: 3 },
			},
		},
		(m) => {
			m.box([1, 5, 1], [1, 8, 2], 'shirt');
			m.box([1, 4, 1], [1, 4, 2], 'skin');
			m.box([0, 0, 0], [2, 0, 2], 'iron');
			m.box([0, 1, 0], [2, 2, 2], 'lamp');
			m.box([0, 3, 0], [2, 3, 2], 'iron');
		},
	);
	const head = model(
		{
			size: [6, 5, 6],
			pivot: [3, 0, 3],
			palette: { skin: '#e0ad7d', hat: o.hat, eye: '#1b1b1b', band: '#6b4a2c' },
		},
		(m) => {
			m.box([1, 0, 1], [4, 2, 4], 'skin');
			m.box([0, 3, 1], [5, 3, 4], 'hat');
			m.box([1, 3, 0], [4, 3, 5], 'hat');
			m.box([1, 4, 1], [4, 4, 4], 'hat');
			m.set([2, 1, 4], 'eye');
			m.set([3, 1, 4], 'eye');
		},
	);
	return rig({
		skeleton: 'biped',
		scale: 0.5,
		parts: {
			body: { model: body },
			head: { model: head, parent: 'body', at: [2.5, 5, 4.5] },
			armL: { model: arm, parent: 'body', at: [-0.5, 5, 4.5] },
			armR: { model: o.lantern ? lampArm : arm, parent: 'body', at: [5.5, 5, 4.5] },
			legL: { model: leg, parent: 'body', at: [1.5, 0, 4.5] },
			legR: { model: leg, parent: 'body', at: [3.5, 0, 4.5] },
		},
	});
}

const CREW: Array<Look & { t: number; side: number; raise?: number; walk?: boolean }> = [
	{
		t: 0.84,
		side: 0.4,
		shirt: '#c43a2c',
		pants: '#4b4438',
		hat: '#ead9ac',
		pack: '#7d4e2b',
		lantern: true,
		raise: 150,
	},
	{ t: 0.7, side: -0.7, shirt: '#e8dcc0', pants: '#6b5a3e', hat: '#d9c48e', pack: '#5d6b3a' },
	{
		t: 0.35,
		side: 0.6,
		shirt: '#3f7f8a',
		pants: '#3d3a34',
		hat: '#ead9ac',
		pack: '#8a5a34',
		lantern: true,
		raise: 70,
		walk: true,
	},
	{
		t: 0.21,
		side: -0.2,
		shirt: '#d8a13a',
		pants: '#54462f',
		hat: '#cdb67c',
		pack: '#7d4e2b',
		walk: true,
	},
	{
		t: 0.05,
		side: 0.5,
		shirt: '#e8dcc0',
		pants: '#4b4438',
		hat: '#ead9ac',
		pack: '#9a3f2c',
		lantern: true,
		raise: 45,
		walk: true,
	},
];

/** Экспедиция застыла на мосту: головной поднимает фонарь к открывшемуся глазу. */
export const crew: EntityInput[] = CREW.map((o, i) => ({
	id: `crew${i}`,
	rig: explorer(o),
	at: bridgeAt(o.t, o.side, 0.4),
	animate: [
		custom((pose, t) => {
			// Мост дышит под ногами. Задние подходят к головному, поворачивают и идут за следующими.
			const leg = 11;
			const phase = ((t + 1) / leg) % 2;
			const back = phase > 1;
			const step = o.walk ? 0.28 * (back ? 2 - phase : phase) : 0;
			pose.position = bridgeAt(o.t + step, o.side, 0.45 + 0.12 * Math.sin(t * 1.4 + o.t * 6));
			pose.rotation = [0, BRIDGE_YAW + (o.walk && back ? Math.PI : 0), 0];
			if (o.walk) {
				pose.gait = 'walk';
				pose.stride = t * 2;
			}
		}),
		limbs({
			parts: {
				...(o.lantern
					? {
							armR: ({ t }) => [
								-(o.raise ?? 60) + 5 * Math.sin(t * 1.7 + i),
								0,
								6 * Math.sin(t * 1.1),
							],
						}
					: {}),
				...(o.walk
					? {}
					: { head: ({ t }) => [-24 + 3 * Math.sin(t * 0.8 + i), 12 * Math.sin(t * 0.4 + i), 0] }),
			},
			replace: true,
		}),
	],
}));

const FEATHERS = {
	red: { color: '#d8261c', vary: 0.08 },
	redDark: { color: '#a81a1a', vary: 0.08 },
	yellow: { color: '#f5b920', vary: 0.06 },
	blue: { color: '#1f62c4', vary: 0.08 },
	blueDark: { color: '#17408c', vary: 0.08 },
	face: '#f3ead8',
	beak: '#eadbb8',
	beakTip: '#2a2422',
	eye: '#151515',
};

/** Крыло из двух звеньев: плечо и кисть с пальцами-перьями. */
const wing = (side: 1 | -1, outer: boolean) => {
	const width = outer ? 9 : 7;
	return model(
		{ size: [width, 1, 10], palette: FEATHERS, pivot: [side > 0 ? 0 : width, 0.5, 6] },
		(m) => {
			for (let x = 0; x < width; x++) {
				const front = outer ? 9 - Math.round((x / 8) ** 2 * 5) : 9;
				const back = outer ? Math.round(x * 0.35) + (x % 2) : 1 - Math.min(1, x % 3);
				for (let z = back; z <= front; z++) {
					const k = (front - z) / 9 + (outer ? 0.16 : 0);
					m.set(
						[side > 0 ? x : width - 1 - x, 0, z],
						k < 0.46 ? 'red' : k < 0.64 ? 'yellow' : outer && x > 3 ? 'blueDark' : 'blue',
					);
				}
			}
		},
	);
};

/** Алый ара: длинный тонкий хвост, жёлто-синие крылья. */
const macaw = (scale: number): Rig =>
	rig({
		skeleton: 'custom',
		scale,
		parts: {
			body: {
				model: model({ size: [4, 4, 14], palette: FEATHERS, pivot: [2, 2, 6] }, (m) => {
					m.box([0, 0, 2], [3, 2, 7], 'red');
					m.box([1, 0, 0], [2, 2, 2], 'red');
					m.box([1, 3, 2], [2, 3, 7], 'red');
					m.box([0, 0, 8], [3, 3, 11], 'red');
					m.box([0, 0, 10], [3, 2, 11], 'face');
					m.set([0, 2, 10], 'eye');
					m.set([3, 2, 10], 'eye');
					m.box([1, 1, 12], [2, 2, 12], 'beak');
					m.box([1, 1, 13], [2, 1, 13], 'beak');
					m.box([1, 0, 13], [2, 0, 13], 'beakTip');
				}),
			},
			wingL: { model: wing(-1, false), parent: 'body', at: [0, 3, 5] },
			wingR: { model: wing(1, false), parent: 'body', at: [4, 3, 5] },
			tipL: { model: wing(-1, true), parent: 'wingL', at: [0, 0.5, 6] },
			tipR: { model: wing(1, true), parent: 'wingR', at: [7, 0.5, 6] },
			tail: {
				model: model({ size: [2, 1, 17], palette: FEATHERS, pivot: [1, 0.5, 17] }, (m) => {
					m.box([0, 0, 9], [1, 0, 16], 'red');
					m.box([0, 0, 4], [1, 0, 9], 'redDark');
					m.box([0, 0, 0], [0, 0, 5], 'blue');
				}),
				parent: 'body',
				at: [2, 1.5, 1],
			},
		},
	});

/** Стая спускается дугой между лицом и правым деревом — навстречу зрителю, спинами к свету. */
export const macaws: EntityInput[] = (
	[
		[0, 0, 0.98],
		[0.74, 5, 0.84],
		[1.3, -4, 0.78],
		[1.82, 5, 0.7],
		[2.34, -2, 0.64],
	] as const
).map(([behind, drift, scale], i) => {
	const beat = 6.2 + (i % 3) * 0.6;
	const flap = (t: number, lag: number): number => Math.sin(t * beat + i * 2.4 - lag);
	return {
		id: `macaw${i}`,
		rig: macaw(scale),
		at: [200, 120, 170] as Vec3,
		animate: [
			custom((pose, t) => {
				const a = -1.1 - (t - 5) * 0.2 + behind;
				const [c, s] = [Math.cos(a), Math.sin(a)];
				// Левая сторона петли спрямлена: птицы не заходят на лицо.
				const arc = (c + Math.sqrt(c * c + 0.12)) / 2;
				const across = 28 * s * (0.5 + c / (2 * Math.sqrt(c * c + 0.12)));
				pose.position = [
					166 + (28 + drift) * arc,
					135 + 34 * s + 2 * Math.sin(t * 0.8 + i * 1.7),
					170 - 34 * s,
				];
				// Нос вдоль пути, спина чуть развёрнута к зрителю.
				pose.rotation = [
					0.62 * c,
					Math.atan2(across, 34 * c),
					0.3 * s + 0.14 * Math.sin(t * 0.7 + i * 2.6),
				];
			}),
			limbs({
				wingL: ({ t }) => [0, 0, -6 - 26 * flap(t, 0)],
				wingR: ({ t }) => [0, 0, 6 + 26 * flap(t, 0)],
				tipL: ({ t }) => [0, 0, 10 - 24 * flap(t, 0.9)],
				tipR: ({ t }) => [0, 0, -10 + 24 * flap(t, 0.9)],
				tail: ({ t }) => [-4 + 5 * flap(t, 1.6), 0, 0],
			}),
		],
	};
});

/** Карстовые столбы вдали: заполняют края кадра 16:9 и тонут в дымке. */
const karst = (seed: number, waterfall: boolean) =>
	model(
		{
			size: [30, 64, 26],
			scale: 4,
			palette: {
				far: { color: '#6f7f6c', vary: 0.1 },
				farDark: { color: '#5a6b5c', vary: 0.1 },
				green: { color: '#5b8548', vary: 0.12 },
				greenLight: { color: '#7ba355', vary: 0.12 },
				water: { color: '#e4f2ea', emissive: 0.2 },
			},
		},
		(m) => {
			const f = sdf.rough(
				sdf.lathe(
					[15, 0, 13],
					[
						[11, 0],
						[9.5, 24],
						[9, 46],
						[7, 56],
						[3, 62],
					],
				),
				2.2,
				6,
				seed,
			);
			m.sdf([0, 0, 0], [29, 63, 25], f, (_, [x, y, z]) => {
				if (f(x + 0.5, y + 1.6, z + 0.5) > 0 || y > 55)
					return (x * 7 + z * 3) % 5 < 2 ? 'greenLight' : 'green';
				return (x * 5 + Math.floor(y / 6) * 3) % 7 < 2 ? 'farDark' : 'far';
			});
			if (!waterfall) return;
			for (let y = 48; y > 0; y--)
				for (const x of [14, 15]) {
					let z = 25;
					while (z > 0 && m.get([x, y, z]) === null) z--;
					m.set([x, y, Math.min(25, z + 1)], 'water');
				}
		},
	);

export const distance: EntityInput[] = (
	[
		[-70, -60, -90, 1, false],
		[-190, -90, -30, 2, false],
		[40, -110, -330, 3, false],
		[-60, -90, -430, 4, true],
		[290, -70, -110, 5, false],
		[400, -110, -40, 6, false],
		[250, -90, -390, 7, false],
		[360, -60, -500, 8, true],
		[-250, -40, -480, 9, false],
		[150, -60, -620, 10, false],
	] as const
).map(([x, y, z, seed, falls]) => ({
	model: karst(seed, falls),
	at: [x, y, z] as Vec3,
	rotate: 0,
	onClick: 'none' as const,
}));

/** Кучевые облака за ущельем и светлый пар за плечами колосса. */
const cumulus = (seed: number) =>
	model(
		{
			size: [64, 26, 24],
			scale: 3,
			palette: { cloud: { color: '#ffecd2', emissive: 0.3, vary: 0.02 } },
		},
		(m) => {
			const puffs = Array.from({ length: 7 }, (_, i) => {
				const h = Math.abs(Math.sin(seed * 9.1 + i * 4.7));
				return sdf.ellipsoid([10 + i * 7.3, 6 + h * 5, 12], [8 + h * 3, 5 + h * 8, 8 + h * 2]);
			});
			m.sdf(
				[0, 0, 0],
				[63, 25, 23],
				sdf.rough(sdf.smoothUnion(3, ...puffs), 1.4, 5, seed),
				'cloud',
			);
		},
	);

export const clouds: EntityInput[] = (
	[
		[236, 20, -130, 3],
		[-60, 150, -420, 4],
		[-230, 210, -560, 6],
		[420, 150, -460, 7],
		[250, 196, -260, 8],
		[330, 236, -330, 9],
	] as const
).map(([x, y, z, seed]) => ({
	model: cumulus(seed),
	at: [x, y, z] as Vec3,
	onClick: 'none' as const,
	animate: custom((pose, t) => {
		pose.position[0] = x + 0.5 * t;
	}),
}));

/** Кольца ореола от янтаря к цвету неба: граница растворяется, а не обрывается. */
const HALO = [
	'#ffd062',
	'#ffc052',
	'#fbb75e',
	'#f3b873',
	'#e5bb8a',
	'#c3bba8',
	'#a5b8b4',
	'#8fb3ba',
];
const HALO_GLOW = [2, 1.5, 1.15, 0.95, 0.85, 0.74, 0.65, 0.57];
/** Солнце в мареве за короной: диск и мягкий лучистый ореол. */
const sunDisc = model(
	{
		size: [64, 64, 1],
		scale: 2.9,
		pivot: [32, 32, 0.5],
		palette: {
			core: { color: '#fff1c4', emissive: 3.4 },
			...Object.fromEntries(
				HALO.map((color, i) => [`halo${i}`, { color, emissive: HALO_GLOW[i] }]),
			),
		},
	},
	(m) => {
		for (let x = 0; x < 64; x++)
			for (let y = 0; y < 64; y++) {
				const [dx, dy] = [x - 31.5, y - 31.5];
				const r = Math.hypot(dx, dy);
				const a = Math.atan2(dy, dx);
				// Лучи еле заметны: чем дальше от диска, тем сильнее кольца вытянуты.
				const ray = 1 + 0.022 * Math.min(1, r / 24) * (Math.sin(a * 16) + Math.sin(a * 27 + 1));
				const k = (r / ray - 8.5) / 2.1;
				if (k < 0) m.set([x, y, 0], 'core');
				else if (k < HALO.length) m.set([x, y, 0], `halo${Math.floor(k)}`);
			}
	},
);
export const sun: EntityInput = { model: sunDisc, at: [112, 242, -222], onClick: 'none' };
