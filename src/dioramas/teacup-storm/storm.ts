import { type Field, model, rig, sdf, type Vec3, type WorldBuilder } from '#sdk';

import { CUP, cupRadius } from './desk.ts';

/** Ось волны: гребень тянется вдоль z, завиток смотрит в +x. Точки — от подошвы к кончику. */
const SPINE: Array<[x: number, y: number, r: number]> = [
	[-32, -12, 24],
	[-42, 14, 14],
	[-42, 36, 9.5],
	[-31, 54, 7],
	[-12, 63, 5.6],
	[8, 60, 4.4],
	[23, 48, 3],
];
const REACH = 47;
/** Завиток развёрнут к зрителю: видно его вогнутую сторону. */
const TURN = 0.42;
const [COS, SIN] = [Math.cos(TURN), Math.sin(TURN)];

/** Сечение волны: расстояние до сужающейся ломаной и место вдоль неё (0 — подошва, 1 — кончик). */
function section(px: number, py: number): { d: number; t: number } {
	let best = { d: Infinity, t: 0 };
	for (let i = 1; i < SPINE.length; i++) {
		const [ax, ay, ar] = SPINE[i - 1];
		const [bx, by, br] = SPINE[i];
		const [dx, dy] = [bx - ax, by - ay];
		const k = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
		const d = Math.hypot(px - ax - dx * k, py - ay - dy * k) - (ar + (br - ar) * k);
		if (d < best.d) best = { d, t: (i - 1 + k) / (SPINE.length - 1) };
	}
	return best;
}

/** Мировая точка → координаты сечения: к краям волна ниже и отстаёт. */
function local(x: number, y: number, z: number): { px: number; py: number; s: number; v: number } {
	const [u, v] = [(x - CUP.x) * COS + (z - CUP.z) * SIN, (z - CUP.z) * COS - (x - CUP.x) * SIN];
	const k = v / REACH;
	const s = Math.max(0.02, 1 - k ** 4) ** 0.62;
	return { px: (u + 14 * k * k + 33) / s - 33, py: (y - CUP.sea) / s, s, v };
}

const inCup = (x: number, y: number, z: number): number =>
	Math.hypot(x - CUP.x, z - CUP.z) - (cupRadius(Math.min(CUP.rim, y)) - 4);

export function sea(w: WorldBuilder): void {
	const swell = (x: number, z: number): number => {
		const dx = (x - CUP.x) * COS + (z - CUP.z) * SIN;
		return (
			CUP.sea +
			// Острые гребни: |sin| вместо синуса, фронт ломается шумом.
			5.6 * (1 - 1.7 * Math.abs(Math.sin(dx / 11 + 3.2 * w.noise.fbm(x / 26, z / 26, 2)))) +
			4 * (w.noise.fbm(x / 13 + 9, z / 9, 3) - 0.5) +
			0.05 * Math.max(0, dx) -
			3.5 * Math.exp(-(((dx + 4) / 16) ** 2))
		);
	};
	const surface: Field = (x, y, z) => (y - swell(x, z)) * 0.7;
	const wave: Field = (x, y, z) => {
		const { px, py, s } = local(x, y, z);
		return section(px, py).d * s;
	};
	const water = sdf.smoothUnion(9, surface, wave);
	const paint = (depth: number, [x, y, z]: Vec3): string => {
		const { px, py, s, v } = local(x, y, z);
		const { d, t } = section(px, py);
		if (d * s < 3 && y > CUP.sea + 5) {
			// Полосы Хокусая: бегут вверх по волне, к гребню светлеют и рвутся в пену.
			const n = w.noise.fbm(t * 5, v / 11 + 9, 2);
			const k = ((((v + 4 * n + 4 * t) / 5.5) % 1) + 1) % 1;
			const lip = t - 0.93 + 0.22 * (w.noise.fbm(v / 4.5, 3, 2) - 0.5);
			if (lip > 0) return lip > 0.05 ? 'foam' : 'foamBlue';
			if (t > 0.55 && k < 0.14) return 'foamBlue';
			if (k < 0.3) return 'seaPale';
			return k > 0.7 ? 'seaDeep' : 'seaMid';
		}
		if (depth > 2) return 'seaDeep';
		const crest = y - CUP.sea - 1.5 + 3 * (w.noise.fbm(x / 5, z / 5, 2) - 0.5);
		return crest > 3.4
			? 'foam'
			: crest > 2.5
				? 'foamBlue'
				: crest > 1.7
					? 'seaPale'
					: crest > -1.6
						? 'seaMid'
						: 'seaDeep';
	};
	const field: Field = (x, y, z) =>
		Math.max(
			water(x, y, z),
			y <= CUP.rim + 1 ? inCup(x, y, z) : inCup(x, y, z) - Math.min(4, (y - CUP.rim) * 0.4),
		);
	w.sdf(
		[CUP.x - 68, CUP.sea - 20, CUP.z - 68],
		[CUP.x + 68, CUP.sea + 64, CUP.z + 68],
		field,
		paint,
	);

	// Когти пены: крючья разной длины по переднему краю гребня, загнуты вниз, к бригу.
	const [tipX, tipY, tipR] = SPINE[SPINE.length - 1];
	const point = (px: number, py: number, along: number): Vec3 => {
		const k = along / REACH;
		const s = Math.max(0.02, 1 - k ** 4) ** 0.62;
		const across = (px + 33) * s - 33 - 14 * k * k;
		return w.detail.at([
			CUP.x + across * COS - along * SIN,
			py * s + CUP.sea,
			CUP.z + across * SIN + along * COS,
		]);
	};
	for (let i = 0; i < 46; i++) {
		const along = (i / 45 - 0.5) * 1.8 * REACH + w.rng.float(-1, 1);
		const back = w.rng.chance(0.35) ? w.rng.float(6, 15) : w.rng.float(-1, 4);
		const [x, y] = [tipX - back * 0.8, tipY + back * 0.72 + tipR * 0.4];
		const size = w.rng.float(0.75, 1.5) * (back > 5 ? 0.8 : 1);
		const lean = w.rng.float(-1.6, 1.6);
		w.detail.curve(
			[
				point(x - 3, y + 1, along),
				point(x + 3.2 * size, y + 2 * size, along + lean * 0.4),
				point(x + 6 * size, y - 2 * size, along + lean),
				point(x + 4.6 * size, y - 6.4 * size, along + lean * 1.3),
			],
			w.rng.chance(0.3) ? 'foamBlue' : 'foam',
			{ radius: 6.4 * size, endRadius: 0.8 },
		);
	}
	// Брызги: капли летят впереди гребня и над левым краем чашки.
	for (let i = 0; i < 90; i++) {
		const along = w.rng.float(-0.8, 0.8) * REACH;
		const far = w.rng.float(4, 22);
		const p = point(tipX + far * 0.7, tipY + 8 - far * w.rng.float(-0.4, 1.1), along);
		w.detail.sphere(p, w.rng.pick([0, 0, 1, 1, 2]), w.rng.chance(0.4) ? 'foamBlue' : 'foam');
	}
}

/** Через левый край переливается: струя по стенке и лужа на блюдце. */
export function spill(w: WorldBuilder): void {
	for (const [angle, width] of [
		[2.5, 4],
		[2.86, 2],
	]) {
		// Горб воды на кромке: соединяет море внутри со струёй снаружи.
		const rim = cupRadius(CUP.rim);
		const arm = (r: number, y: number, k: number): [number, number, number, number] => [
			CUP.x + Math.cos(angle) * r,
			y,
			CUP.z + Math.sin(angle) * r,
			width * k,
		];
		w.sdf(
			[CUP.x - 90, CUP.sea - 6, CUP.z - 10],
			[CUP.x, CUP.rim + 12, CUP.z + 80],
			sdf.rough(
				sdf.tube(
					[arm(rim - 14, CUP.sea, 1.3), arm(rim - 3, CUP.rim, 1), arm(rim + 1, CUP.rim - 5, 0.8)],
					3,
				),
				1.2,
				4,
			),
			(_, [x, y, z]) => (w.noise.fbm(x / 4 + y / 3, z / 4, 2) > 0.55 ? 'foam' : 'seaMid'),
		);
		for (let y = CUP.rim + 1; y > 13; y--) {
			const r = cupRadius(Math.min(CUP.rim, y));
			const half = width * (0.7 + 0.5 * w.noise.value(y / 7, angle * 20));
			for (let o = -half; o <= half; o++) {
				const a = angle + o / r + 0.05 * Math.sin(y / 9);
				const p: Vec3 = [
					Math.round(CUP.x + Math.cos(a) * (r + 0.6)),
					y,
					Math.round(CUP.z + Math.sin(a) * (r + 0.6)),
				];
				w.set(p, Math.abs(o) > half - 1.2 ? 'foam' : w.rng.chance(0.3) ? 'seaPale' : 'seaMid');
			}
		}
	}
	const [px, pz] = [CUP.x + Math.cos(2.65) * 54, CUP.z + Math.sin(2.65) * 54];
	for (let x = px - 24; x < px + 24; x++) {
		for (let z = pz - 24; z < pz + 24; z++) {
			const d = Math.hypot(x - px, z - pz) + 9 * (w.noise.fbm(x / 9, z / 9, 2) - 0.5);
			if (d > 17) continue;
			const [ix, iz] = [Math.round(x), Math.round(z)];
			const h = w.heightAt(ix, iz);
			if (h > 6 && h < 16) w.set([ix, h + 1, iz], d > 15 ? 'foam' : 'seaMid');
		}
	}
}

/** Маяк на кубике сахара. */
export function lighthouse(w: WorldBuilder): void {
	const [x, z] = [CUP.x + 47, CUP.z - 6];
	const s = 9;
	w.sdf(
		[x - s - 4, CUP.sea - 8, z - s - 4],
		[x + s + 4, CUP.sea + 11, z + s + 4],
		sdf.rough(
			sdf.rotate(sdf.box([x, CUP.sea + 2, z], [s, s, s], 1.4), 'y', 24, [x, CUP.sea, z]),
			1.2,
			4,
			3,
		),
		'sugar',
	);
	const base = CUP.sea + 11;
	const d = w.detail;
	const [cx, by, cz] = d.at([x + 0.5, base + 0.5, z + 0.5]);
	for (let y = 0; y < 92; y++) {
		const r = 17 - 6 * (y / 92);
		const m = Math.floor(y / 18) % 2 === 0 ? 'chinaBright' : 'lampRed';
		d.cylinder([cx, by + y, cz], r, 1, m);
	}
	for (const [y, a] of [
		[22, 1.4],
		[46, 1.9],
		[68, 1.2],
	])
		d.box(
			[cx + Math.cos(a) * 14 - 2, by + y, cz + Math.sin(a) * 14 - 2],
			[cx + Math.cos(a) * 14 + 2, by + y + 6, cz + Math.sin(a) * 14 + 2],
			'glow',
		);
	d.cylinder([cx, by + 92, cz], 16, 2, 'ink');
	for (let a = 0; a < 16; a++) {
		const [px, pz] = [cx + Math.cos(a * 0.3927) * 15, cz + Math.sin(a * 0.3927) * 15];
		d.box([px, by + 94, pz], [px, by + 99, pz], 'ink');
	}
	d.cylinder([cx, by + 94, cz], 8, 14, 'beacon');
	d.cone([cx, by + 108, cz], 12, 12, 'lampRed');
	d.box([cx, by + 120, cz], [cx, by + 128, cz], 'ink');
	w.anchor('beacon', [x + 0.5, base + 25.5, z + 0.5]);
}

/** Грозовая туча и молния. */
export function cloud(w: WorldBuilder): void {
	const [cx, cy, cz] = [CUP.x + 8, 169, CUP.z - 18];
	const puffs: Array<[number, number, number, number]> = [[0, 0, 0, 20]];
	for (let i = 0; i < 26; i++) {
		const a = w.rng.float(0, Math.PI * 2);
		const d = Math.sqrt(w.rng.float(0, 1)) * 44;
		puffs.push([
			Math.cos(a) * d * 1.45,
			w.rng.float(-3, 8) * (1 - d / 70),
			Math.sin(a) * d * 0.95,
			w.rng.float(12, 18) * (1 - d / 120),
		]);
	}
	const body = sdf.smoothUnion(
		5,
		...puffs.map(([x, y, z, r]) => sdf.sphere([cx + x, cy + y, cz + z], r)),
	);
	// Клочья под брюхом.
	const rags = Array.from({ length: 6 }, (_, i) => {
		const x = cx - 58 + i * 19 + w.rng.float(-5, 5);
		const z = cz + w.rng.float(-6, 26);
		return sdf.capsule([x, cy - 6, z], [x + 4, cy - 14 - w.rng.float(3, 9), z], 6, 1.2);
	});
	const flat: Field = (x, y, z) =>
		Math.max(body(x, y, z), cy - 7 - 9 * w.noise.fbm(x / 10, z / 10, 2) - y);
	w.sdf(
		[cx - 84, cy - 34, cz - 70],
		[cx + 84, 215, cz + 70],
		sdf.rough(sdf.smoothUnion(4, flat, ...rags), 1.8, 7, 11),
		(_, [x, y, z]) => {
			// Четыре тона снизу вверх, граница размыта шумом и крапом.
			const n = w.noise.fbm(x / 13 + y / 9, z / 13, 2) - 0.5;
			const k = y - cy + 12 * n + w.rng.float(-2.5, 2.5);
			return k > 15 ? 'cloudTop' : k > 7 ? 'cloudMid' : k > -1 ? 'cloudLow' : 'cloudDark';
		},
	);
	w.anchor('bolt', [CUP.x + 40, CUP.sea + 2, CUP.z - 26]);
}

/** Молния из двух кусков (модель не больше 64³): ломаная вниз и ветви. */
const boltPart = (lines: Array<[Vec3, Vec3, number]>, height: number) =>
	model(
		{
			size: [64, height, 24],
			palette: { bolt: { color: '#e6ecff', emissive: 7 } },
			pivot: [32, height, 12],
		},
		(m) => {
			for (const [a, b, r] of lines) m.curve([a, b], 'bolt', { radius: r, endRadius: r * 0.85 });
		},
	);

export const bolt = rig({
	skeleton: 'custom',
	scale: 0.78,
	parts: {
		high: {
			at: [0, 0, 0],
			model: boltPart(
				[
					[[32, 59, 12], [24, 45, 10], 2.4],
					[[24, 45, 10], [35, 34, 13], 2.1],
					[[35, 34, 13], [27, 17, 12], 1.9],
					[[27, 17, 12], [33, 0, 12], 1.7],
				],
				60,
			),
		},
		low: {
			parent: 'high',
			at: [33, 0, 12],
			model: boltPart(
				[
					[[32, 59, 12], [22, 45, 13], 1.7],
					[[22, 45, 13], [30, 29, 12], 1.5],
					[[30, 29, 12], [25, 14, 11], 1.3],
					[[25, 14, 11], [31, 0, 12], 1.2],
					[[22, 45, 13], [10, 34, 9], 0.9],
				],
				60,
			),
		},
	},
});

const SHIP = {
	hull: { color: '#7a4a2c', vary: 0.12 },
	hullDark: { color: '#4d2e1f', vary: 0.1 },
	trim: '#e0b255',
	deck: { color: '#b98a58', vary: 0.12 },
	sail: { color: '#f6ead0', vary: 0.05 },
	sailShade: { color: '#dcc7a0', vary: 0.05 },
	mast: '#5a3a28',
	flag: '#d8392f',
	lamp: { color: '#ffcf6a', emissive: 3 },
};

/** Парусник: нос в −x (навстречу волне), 60 вокселей длиной. */
export const ship = model(
	{ size: [64, 60, 24], palette: SHIP, scale: 0.74, pivot: [32, 5, 12] },
	(m) => {
		for (let x = 4; x < 60; x++) {
			const k = (x - 4) / 55;
			// Острый нос, полная корма; борта поднимаются к концам.
			const half = 8.5 * Math.min(1, (k * 2.6) ** 0.6) * (k > 0.85 ? 1 - (k - 0.85) * 1.2 : 1);
			const keel = Math.round(6 * (1 - Math.min(1, k * 3)) ** 2);
			const rail = Math.round(14 + 7 * (1 - k) ** 4 + 6 * Math.max(0, k - 0.7) * 3);
			for (let y = keel; y <= rail; y++) {
				const r = half * Math.min(1, 0.35 + ((y - keel) / 9) ** 0.7);
				for (let z = 0; z < 24; z++) {
					const d = Math.abs(z - 11.5);
					if (d > r) continue;
					const side = d > r - 1.3;
					if (y > rail - 4 && !side) continue;
					m.set(
						[x, y, z],
						!side ? 'deck' : y === rail ? 'trim' : y < keel + 6 ? 'hullDark' : 'hull',
					);
				}
			}
		}
		// Бушприт и мачты с парусами, надутыми к корме.
		m.line([5, 20, 12], [0, 26, 12], 'mast');
		for (const [mx, top, width] of [
			[20, 52, 9],
			[37, 58, 10],
			[52, 44, 7],
		]) {
			m.box([mx, 12, 11], [mx + 1, top, 12], 'mast');
			// Два цельных полотнища на мачту: нижнее широкое, верхнее уже; оба надуты.
			let y = 19;
			for (const [h, half] of [
				[Math.round((top - 22) * 0.56), width],
				[Math.round((top - 22) * 0.36), width - 3],
			]) {
				for (let dy = 0; dy < h; dy++) {
					const lift = Math.sin((Math.PI * (dy + 0.6)) / (h + 0.4));
					const w2 = half - Math.round(1.2 * lift);
					for (let dz = -w2; dz <= w2; dz++) {
						const bend = Math.round(3 * lift * (1 - (dz / (half + 1)) ** 2));
						const seam = (dz + 40) % 5 === 0 || dy === 0;
						m.box(
							[mx + 2, y + dy, 11 + dz],
							[mx + 2 + bend, y + dy, 11 + dz],
							seam ? 'sailShade' : 'sail',
						);
					}
				}
				m.box([mx + 1, y + h, 11 - half], [mx + 2, y + h, 11 + half], 'mast');
				y += h + 1;
			}
			m.box([mx + 2, top - 2, 11], [mx + 7, top, 11], 'flag');
		}
		m.box([59, 24, 11], [60, 27, 12], 'lamp');
		m.box([58, 20, 11], [59, 23, 12], 'mast');
	},
);
