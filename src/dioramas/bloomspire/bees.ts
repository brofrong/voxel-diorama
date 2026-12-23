import {
	type Behaviour,
	custom,
	limbs,
	type Model,
	model,
	type Rig,
	rig,
	sdf,
	type Vec3,
} from '#sdk';

import { slices } from './shapes.ts';

const COAT = {
	black: { color: '#2b2028', vary: 0.12 },
	soot: { color: '#46333a', vary: 0.12 },
	amber: { color: '#ffb81f', emissive: 0.08, vary: 0.1 },
	honeyFur: { color: '#ffd65c', emissive: 0.08, vary: 0.1 },
	cream: { color: '#fff3d8', vary: 0.06 },
	eye: { color: '#17131c', vary: 0 },
	glint: { color: '#ffffff', emissive: 1 },
	strap: { color: '#8a3fd0', vary: 0.06 },
	brass: { color: '#ffcb45', emissive: 0.25, vary: 0.05 },
	rope: { color: '#c79a58', vary: 0.08 },
	jar: { color: '#ee7a0c', emissive: 0.25, vary: 0.1 },
	jarLight: { color: '#ffa31e', emissive: 0.4, vary: 0.08 },
	leather: { color: '#8c4a2c', vary: 0.08 },
	scarf: { color: '#ff4f8f', vary: 0.05 },
};

const WING = {
	film: { color: '#e6f6ff', kind: 'glass' as const },
	vein: { color: '#b98a4e', vary: 0.05 },
};

/** Крыло плашмя: передняя кромка — жилка, внутри сетка жилок. side: +1 — левое (+x). */
const wing = (span: number, chord: number, side: 1 | -1): Model => {
	const hx = Math.ceil(span);
	const hz = Math.ceil(chord);
	return model(
		{
			size: [hx, 2, hz],
			palette: WING,
			pivot: [side > 0 ? 0 : hx, 1, hz * 0.7],
		},
		(m) => {
			for (let i = 0; i < hx; i++) {
				const k = (i + 0.5) / hx;
				const front = hz * (0.72 + 0.27 * Math.sin(k * 2.2)) * (k > 0.9 ? 1 - (k - 0.9) * 1.6 : 1);
				const back =
					hz *
					(0.66 -
						0.66 * Math.sin(Math.min(1, k * 1.25) * 1.57) ** 0.8 +
						(k > 0.72 ? ((k - 0.72) / 0.28) ** 2 * 0.72 : 0));
				for (let z = 0; z < hz; z++) {
					if (z < back || z > front) continue;
					const x = side > 0 ? i : hx - 1 - i;
					const t = (z - back) / Math.max(1, front - back);
					const line =
						front - z < 1.6 + (1 - k) * 1.5 ||
						(hx > 20 && Math.abs(t - 0.62 + 0.1 * k) < 0.03) ||
						(hx > 20 && Math.abs(t - 0.32 - 0.12 * Math.sin(k * 5)) < 0.03) ||
						(hx > 20 && k > 0.25 && Math.abs(((k * 5 + t * 0.6) % 1) - 0.5) < 0.05);
					m.set([x, 0, z], line ? 'vein' : 'film');
					if (front - z < 1.6 && hx > 20) m.set([x, 1, z], 'vein');
				}
			}
		},
	);
};

/** Шмель-грузовик: мохнатое тело, упряжь, штурман в седле. Лицом к +z, воксель 0.5. */
const hauler = model({ size: [72, 84, 128], palette: COAT, pivot: [36, 40, 66] }, (m) => {
	const c = 36;
	const fur = (f: ReturnType<typeof sdf.ellipsoid>, seed: number) => sdf.rough(f, 3, 2.4, seed);
	// Брюшко: полосы тёмные, медовые, белый хвост.
	m.sdf([4, 4, 0], [68, 72, 72], fur(sdf.ellipsoid([c, 34, 36], [27, 25, 35]), 3), (_, p) => {
		const z = p[2] + (p[1] - 34) * 0.12;
		if (z < 13) return 'cream';
		if (z < 25) return p[1] % 5 === 0 ? 'soot' : 'black';
		if (z < 38) return p[1] > 38 ? 'honeyFur' : 'amber';
		if (z < 51) return p[1] % 5 === 0 ? 'soot' : 'black';
		return p[1] > 38 ? 'honeyFur' : 'amber';
	});
	// Грудь.
	m.sdf([8, 8, 54], [64, 74, 104], fur(sdf.ellipsoid([c, 40, 78], [23, 22, 21]), 8), (_, p) => {
		if (p[2] > 88) return p[1] > 44 ? 'honeyFur' : 'amber';
		if (p[2] < 64) return 'amber';
		return p[1] % 5 === 0 ? 'soot' : 'black';
	});
	// Голова, большие глаза, хоботок, усики.
	m.sdf(
		[14, 14, 90],
		[58, 60, 124],
		sdf.rough(sdf.ellipsoid([c, 36, 104], [15, 14.5, 12]), 1.4, 2, 4),
		(_, p) => (p[2] > 110 && Math.abs(p[0] - c) < 6 && p[1] < 44 ? 'honeyFur' : 'black'),
	);
	for (const s of [-1, 1]) {
		m.ellipsoid([c + s * 12.5, 38, 108], [5.5, 9.5, 7.5], 'eye');
		m.sphere([c + s * 15.5, 42.5, 112], 2, 'glint');
		m.sphere([c + s * 16, 37, 113], 1, 'glint');
		m.curve(
			[
				[c + s * 5, 48, 110],
				[c + s * 9, 60, 116],
				[c + s * 17, 62, 126],
			],
			'black',
			{ radius: 1.4 },
		);
		// Лапы держат стропы.
		for (const [z, reach] of [
			[90, 10],
			[78, 2],
			[64, -8],
		])
			m.curve(
				[
					[c + s * 14, 24, z],
					[c + s * 27, 17, z + reach * 0.5],
					[c + s * 22, 5, z + reach],
					[c + s * 15, 1, z + reach],
				],
				'soot',
				{ radius: 2.4, endRadius: 1.4 },
			);
	}
	m.curve(
		[
			[c, 26, 112],
			[c, 18, 116],
			[c, 12, 114],
		],
		'leather',
		{ radius: 1.6 },
	);
	// Упряжь: пурпурные ремни с золотыми пряжками, шарф.
	const band = (z: number, r: number, y: number, mat: string, t: number): void => {
		for (let a = 0; a < 6.283; a += 0.012)
			for (let k = 0; k < t; k++)
				for (let q = 0; q < 3; q++)
					m.set([c + Math.cos(a) * (r + q), y + Math.sin(a) * (r * 0.96 + q), z + k], mat);
	};
	band(69, 23.5, 37, 'strap', 6);
	band(68, 23.8, 37, 'brass', 1);
	band(75, 23.8, 37, 'brass', 1);
	band(92, 18, 39, 'scarf', 5);
	// Седло и штурман с фонарём.
	m.ellipsoid([c, 61, 74], [9, 4, 12], 'leather');
	m.box([c - 9, 62, 60], [c + 8, 68, 62], 'leather');
	m.ellipsoid([c, 69, 74], [5, 7, 5], 'amber');
	m.box([c - 5, 67, 69], [c + 4, 68, 78], 'black');
	m.box([c - 5, 71, 69], [c + 4, 72, 78], 'black');
	m.ellipsoid([c, 79, 76], [4.6, 4.6, 4.6], 'honeyFur');
	m.box([c - 5, 79, 79], [c + 4, 81, 81], 'brass');
	for (const s of [-1, 1]) m.sphere([c + s * 2.4, 80, 80.5], 1.6, 'eye');
});

/** Груз: связка шестигранных бочек мёда в золотых обручах. */
const cargo = model({ size: [64, 62, 72], palette: COAT, pivot: [32, 60, 36] }, (m) => {
	const barrel = (x: number, y: number): void => {
		for (let z = 6; z < 66; z++) {
			const lid = Math.min(z - 6, 65 - z);
			const hoop = lid < 3 || (z > 24 && z < 28) || (z > 43 && z < 47);
			const R = hoop ? 13.4 : 12.4;
			for (let dy = -15; dy <= 15; dy++)
				for (let dx = -15; dx <= 15; dx++) {
					const [a, b] = [Math.abs(dx), Math.abs(dy)];
					const hex = Math.max(a, a / 2 + b * 0.866);
					if (hex > R) continue;
					// Донце утоплено, посередине — восковая печать.
					if (lid < 2 && hex < 10.6 && !(hex < 4.4 && lid > 0)) continue;
					m.set(
						[x + dx, y + dy, z],
						lid < 3 && hex < 4.4
							? 'cream'
							: hoop && hex > 10.6
								? 'brass'
								: lid < 4 || dy > 5
									? 'jarLight'
									: 'jar',
					);
				}
		}
	};
	barrel(18, 36);
	barrel(45, 36);
	barrel(32, 14);
	for (const z of [12, 58]) {
		m.curve(
			[
				[32, 61, 36],
				[10, 50, z],
				[3, 36, z],
				[16, 6, z],
				[32, -1, z],
			],
			'rope',
			{ radius: 1.2 },
		);
		m.curve(
			[
				[32, 61, 36],
				[54, 50, z],
				[61, 36, z],
				[48, 6, z],
				[32, -1, z],
			],
			'rope',
			{ radius: 1.2 },
		);
	}
});

type Parts = Parameters<typeof rig>[0]['parts'];

/** Крупная часть rig'а из кусков: первый носит имя части, остальные держатся за него. */
const chunky = (name: string, source: Model, joint?: { parent: string; at: Vec3 }): Parts => {
	const [first, ...rest] = slices(source);
	return {
		[name]: { model: first, ...joint },
		...Object.fromEntries(
			rest.map((part, i) => [`${name}${i + 2}`, { model: part, parent: name, at: first.pivot }]),
		),
	};
};

export const freighter: Rig = rig({
	skeleton: 'custom',
	scale: 0.5,
	parts: {
		...chunky('body', hauler),
		...chunky('cargo', cargo, { parent: 'body', at: [36, 6, 72] }),
		...chunky('foreL', wing(84, 38, 1), { parent: 'body', at: [50, 58, 80] }),
		...chunky('foreR', wing(84, 38, -1), { parent: 'body', at: [22, 58, 80] }),
		...chunky('hindL', wing(54, 28, 1), { parent: 'body', at: [50, 55, 64] }),
		...chunky('hindR', wing(54, 28, -1), { parent: 'body', at: [22, 55, 64] }),
	},
});

/** Рабочая пчела: мелкая, полосатая, с корзинками пыльцы. */
const worker = (coat: 'amber' | 'honeyFur'): Rig => {
	const body = model({ size: [14, 16, 30], palette: COAT, pivot: [7, 8, 17] }, (m) => {
		m.sdf([0, 0, 0], [13, 15, 17], sdf.ellipsoid([7, 7, 8.5], [5.2, 5, 8.5]), (_, p) =>
			p[2] < 2 ? 'black' : p[2] % 5 < 2 ? 'black' : coat,
		);
		m.sdf(
			[0, 0, 12],
			[13, 15, 24],
			sdf.rough(sdf.ellipsoid([7, 8.5, 18], [4.8, 4.8, 4.8]), 0.7, 2),
			'honeyFur',
		);
		m.ellipsoid([7, 8, 24.5], [3.8, 3.6, 3.2], 'black');
		for (const x of [3, 10]) {
			m.box([x, 8, 24], [x, 10, 26], 'eye');
			m.set([x, 10, 26], 'glint');
			m.line([x === 3 ? 5 : 8, 11, 26], [x === 3 ? 3 : 10, 14, 29], 'black');
			for (const z of [15, 18, 21]) m.line([x, 5, z], [x === 3 ? 2 : 11, 2, z - 1], 'black');
			m.sphere([x === 3 ? 2.5 : 11.5, 3, 14], 1.8, 'jar');
		}
	});
	return rig({
		skeleton: 'custom',
		scale: 0.22,
		parts: {
			body: { model: body },
			foreL: { model: wing(18, 9, 1), parent: 'body', at: [9, 13, 18] },
			foreR: { model: wing(18, 9, -1), parent: 'body', at: [5, 13, 18] },
		},
	});
};

export const workers = [worker('amber'), worker('honeyFur')];

/** Взмахи: быстрая дрожь вокруг поднятого положения. */
export const buzz = (lift: number, amp: number, speed: number): Behaviour =>
	limbs({
		foreL: ({ t, index }) => [0, 12, lift + amp * Math.sin(t * speed + index)],
		foreR: ({ t, index }) => [0, -12, -lift - amp * Math.sin(t * speed + index)],
	});

export const haul: Behaviour = limbs({
	foreL: ({ t }) => [-6, 14, 34 + 16 * Math.sin(t * 24)],
	foreR: ({ t }) => [-6, -14, -34 - 16 * Math.sin(t * 24)],
	hindL: ({ t }) => [-6, 34, 22 + 15 * Math.sin(t * 24 - 0.6)],
	hindR: ({ t }) => [-6, -34, -22 - 15 * Math.sin(t * 24 - 0.6)],
	cargo: ({ t }) => [7 * Math.sin(t * 1.1), 0, 4 * Math.sin(t * 0.8)],
});

/** Полёт рабочих пчёл по эллипсу с рыскающей высотой. */
export const errand = (
	c: Vec3,
	rx: number,
	rz: number,
	rise: number,
	speed: number,
	shift: number,
): Behaviour => ({
	...custom((pose, t, ctx) => {
		const a = shift + (ctx.index / ctx.count) * 6.283 + t * speed;
		const wob = 0.5 * Math.sin(t * 1.7 + ctx.index * 2.1);
		pose.position[0] = c[0] + rx * Math.cos(a);
		pose.position[1] = c[1] + rise * Math.sin(a * 2 + ctx.index) + wob * 2;
		pose.position[2] = c[2] + rz * Math.sin(a);
		pose.rotation[1] = Math.atan2(
			-Math.sin(a) * rx * Math.sign(speed),
			Math.cos(a) * rz * Math.sign(speed),
		);
	}),
	positional: true,
});

interface Dress {
	/** Высота в вокселях модели. */
	crown?: boolean;
	cape?: string;
	pike?: boolean;
	horn?: boolean;
}

const FINERY = {
	...COAT,
	royal: { color: '#8a3fd0', vary: 0.06 },
	royalDark: { color: '#5f2a9c', vary: 0.06 },
	rose: { color: '#ff5f9e', vary: 0.06 },
	scarlet: { color: '#f02f4d', emissive: 0.1, vary: 0.05 },
	silk: { color: '#fff4ee', emissive: 0.18, vary: 0.02 },
	ermine: { color: '#fff8ea', vary: 0.03 },
	gem: { color: '#ff3f86', emissive: 1.5 },
	steel: { color: '#e9e2cf', vary: 0.04 },
	film: { color: '#eaf7ff', kind: 'glass' as const },
};

/** Пчела, стоящая прямо: страж с пикой, трубач или королева. */
const courtier = (dress: Dress): Model =>
	model({ size: [64, 64, 34], palette: FINERY, scale: 0.24, pivot: [32, 0, 17] }, (m) => {
		const c = 32;
		const queen = dress.crown === true;
		// Плащ за спиной.
		if (dress.cape) {
			for (let y = 0; y < 40; y++) {
				// Плащ расходится книзу.
				const half = 8 + (queen ? 21 : 9) * (1 - y / 40) ** 0.9;
				for (let x = -half; x <= half; x += 0.5) {
					const z = 9 - (1 - (x / half) ** 2) * 5 + (40 - y) * -0.06 + Math.sin(x * 1.1) * 0.8;
					const edge = half - Math.abs(x) < 2.2 || y < 3;
					m.box(
						[c + x, y, z],
						[c + x, y, z + 1],
						edge
							? 'ermine'
							: dress.cape === 'royal' && Math.sin(x * 1.1) > 0.3
								? 'royalDark'
								: dress.cape,
					);
				}
			}
		}
		m.sdf([c - 11, 3, 6], [c + 11, 28, 30], sdf.ellipsoid([c, 15, 17], [8.6, 13, 8]), (_, p) =>
			p[1] % 7 < 3 ? 'black' : p[2] > 20 ? 'honeyFur' : 'amber',
		);
		if (queen) {
			// Белое платье колоколом с золотой каймой и пурпурной лентой.
			m.sdf(
				[c - 16, 0, 2],
				[c + 16, 30, 33],
				sdf.lathe(
					[c, 0, 17],
					[
						[14.5, 0],
						[12.5, 8],
						[9, 20],
						[7, 29],
					],
				),
				(_, p) => (p[1] < 3 ? 'brass' : 'silk'),
			);
		}
		m.sdf(
			[c - 11, 22, 6],
			[c + 11, 42, 30],
			sdf.rough(sdf.ellipsoid([c, 32, 17], [8, 7.6, 7]), queen ? 1 : 0, 2),
			queen ? 'honeyFur' : 'brass',
		);
		m.ellipsoid([c, 45, 18], [7.4, 7, 6.6], queen ? 'amber' : 'honeyFur');
		for (const s of [-1, 1]) {
			m.ellipsoid([c + s * 4.6, 46, 22.5], [2.4, 3.4, 2.4], 'eye');
			m.set([c + s * 5, 48, 24], 'glint');
			m.box([c + s * 4 - 1, 0, 15], [c + s * 4 + 1, 5, 19], 'black');
			m.curve(
				[
					[c + s * 3, 51, 20],
					[c + s * 6, 57, 23],
					[c + s * 10, 58, 26],
				],
				'black',
				{ radius: 0.7 },
			);
			m.curve(
				[
					[c + s * 7, 34, 18],
					[c + s * 13, 29, 22],
					[c + s * 15, 33, 25],
				],
				'black',
				{ radius: 1.5 },
			);
			// Сложенные крылья.
			if (!dress.cape)
				for (let y = 8; y < 38; y++)
					for (let k = 0; k < 7 * Math.sin(((y - 6) / 33) * 3); k++)
						m.set([c + s * (4 + k), y, 7 - Math.floor(k / 4)], 'film');
		}
		if (queen) {
			for (let a = 0; a < 6.283; a += 0.05) {
				const h = 4 + 5 * Math.abs(Math.cos(a * 3));
				m.box(
					[c + Math.cos(a) * 6, 50, 18 + Math.sin(a) * 6],
					[c + Math.cos(a) * 6, 50 + h, 18 + Math.sin(a) * 6],
					'brass',
				);
			}
			m.sphere([c, 54, 24], 1.6, 'gem');
			m.box([c + 15, 12, 25], [c + 16, 54, 26], 'brass');
			m.sphere([c + 15.5, 57, 25.5], 3, 'gem');
			m.sdf([c - 12, 34, 6], [c + 12, 42, 28], sdf.torus([c, 38, 17], 7.5, 2.4), 'ermine');
		} else {
			// Шлем с гребнем.
			m.sdf([c - 9, 46, 8], [c + 9, 56, 28], sdf.ellipsoid([c, 46, 17], [8, 8, 7.4]), (_, p) =>
				p[1] < 49 && p[2] > 19 ? null : 'brass',
			);
			for (let z = 9; z < 25; z++)
				m.box([c - 2, 52, z], [c + 1, 63 - Math.abs(z - 17) * 0.7, z], 'scarlet');
		}
		if (dress.pike) {
			m.box([c + 14, 0, 25], [c + 15, 58, 26], 'brass');
			m.box([c + 13, 54, 25], [c + 17, 55, 25], 'brass');
			for (let k = 0; k < 15; k++)
				m.box([c + 16 + k, 42 + k * 0.42, 25], [c + 16 + k, 55 - k * 0.42, 25], 'scarlet');
			for (let k = 0; k < 8; k++)
				m.box([c + 15 - (2 - k / 4), 56 + k, 25], [c + 15 + (2 - k / 4), 56 + k, 25], 'steel');
		}
		if (dress.horn) {
			m.curve(
				[
					[c, 42, 24],
					[c, 46, 29],
					[c, 54, 33],
				],
				'brass',
				{ radius: 1, endRadius: 2.6 },
			);
		}
	});

export const guard = courtier({ pike: true, cape: 'scarlet' });
export const trumpeter = courtier({ horn: true, cape: 'scarlet' });
export const queen: Model = { ...courtier({ crown: true, cape: 'royal' }), scale: 0.44 };
