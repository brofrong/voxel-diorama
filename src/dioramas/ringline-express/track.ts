import {
	custom,
	type EntityInput,
	type Model,
	model,
	sdf,
	type Vec3,
	type WorldBuilder,
} from '#sdk';

const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Планета с кольцом стоит далеко за сеткой мира; кольцо — часть железной дороги. */
export const PLANET = { c: [146, 121, -330] as Vec3, r: 185 };
export const RING = { inner: 222, outer: 304, rail: 298, tilt: rad(15), roll: rad(11) };

const [CT, ST, CR, SR] = [
	Math.cos(RING.tilt),
	Math.sin(RING.tilt),
	Math.cos(RING.roll),
	Math.sin(RING.roll),
];
/** Оси плоскости кольца: U — вправо, V — к зрителю и вниз. */
export const RING_U: Vec3 = [CR, SR, 0];
export const RING_V: Vec3 = [ST * SR, -ST * CR, CT];
export const RING_N: Vec3 = [-CT * SR, CT * CR, ST];

export const ringPoint = (deg: number, r: number): Vec3 => {
	const [u, v] = [Math.cos(rad(deg)) * r, Math.sin(rad(deg)) * r];
	return [0, 1, 2].map((k) => PLANET.c[k] + RING_U[k] * u + RING_V[k] * v) as unknown as Vec3;
};

/** Маршрут: из-за планеты по кольцу, прочь от него к зрителю, по виадуку и в тоннель станции. */
const CONTROL: Vec3[] = [
	...[-100, -80, -60, -45, -30, -15, -4].map((a) => ringPoint(a, RING.rail)),
	[436, 160, -262],
	[414, 146, -188],
	[370, 132, -112],
	[322, 118, -44],
	[284, 108, 14],
	[256, 99, 66],
	[230, 94, 112],
	[196, 92, 148],
	[156, 91, 168],
	[118, 91, 170],
	[88, 91, 158],
	[73, 91, 136],
	[70, 91, 112],
	[70, 91, 60],
];

function spline(points: readonly Vec3[], t: number): Vec3 {
	const n = points.length - 1;
	const f = Math.min(n - 1e-9, Math.max(0, t * n));
	const i = Math.floor(f);
	const u = f - i;
	const [a, b, c, d] = [
		points[Math.max(0, i - 1)],
		points[i],
		points[i + 1],
		points[Math.min(n, i + 2)],
	];
	return [0, 1, 2].map(
		(k) =>
			0.5 *
			(2 * b[k] +
				(c[k] - a[k]) * u +
				(2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u +
				(3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3),
	) as unknown as Vec3;
}

/** Точки маршрута через равные промежутки (1 единица мира). */
const ROUTE: Vec3[] = (() => {
	const out: Vec3[] = [CONTROL[0]];
	let last = CONTROL[0];
	let rest = 1;
	const steps = 12000;
	for (let i = 1; i <= steps; i++) {
		const p = spline(CONTROL, i / steps);
		const d = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]);
		rest -= d;
		if (rest <= 0) {
			out.push(p);
			rest += 1;
		}
		last = p;
	}
	return out;
})();

export const LENGTH = ROUTE.length - 1;

export interface Spot {
	p: Vec3;
	yaw: number;
	pitch: number;
}

/** Место на маршруте: точка полотна и направление хода. */
export function route(s: number): Spot {
	const at = (v: number): Vec3 => {
		const f = Math.min(LENGTH - 1e-6, Math.max(0, v));
		const i = Math.floor(f);
		const u = f - i;
		const [a, b] = [ROUTE[i], ROUTE[i + 1]];
		return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
	};
	const [a, b] = [at(s - 4), at(s + 4)];
	const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
	return { p: at(s), yaw: Math.atan2(dx, dz), pitch: -Math.atan2(dy, Math.hypot(dx, dz)) };
}

const nearestS = (x: number, z: number, from = 0): number => {
	let best = from;
	let d = Infinity;
	for (let i = from; i <= LENGTH; i++) {
		const q = (ROUTE[i][0] - x) ** 2 + (ROUTE[i][2] - z) ** 2;
		if (q < d) [best, d] = [i, q];
	}
	return best;
};

/** Начало каменной кладки, портал тоннеля и место, где паровоз стоит на главном кадре. */
export const MASONRY = nearestS(236, 102, 800);
export const PORTAL = nearestS(73, 135, 800);
export const HERO = nearestS(172, 162, 800);

const PERIOD = 32;
const PIER = 3;
const GAUGE = 4.6;

interface Pier {
	s: number;
	bottom: number;
	x: number;
	z: number;
}

/** Опоры: у каждой свой осколок астероида и своя глубина. */
export const PIERS: Pier[] = (() => {
	const depth = [50, 41, 46, 42, 52, 44];
	const out: Pier[] = [];
	// Два ближних к порталу пролёта держит сам астероид.
	for (let i = 2; PORTAL - 12 - i * PERIOD > MASONRY + 30; i++) {
		const s = PORTAL - 12 - i * PERIOD;
		const { p } = route(s);
		out.push({ s, bottom: depth[i % depth.length], x: p[0], z: p[2] });
	}
	return out;
})();

/** Астероид: бугристый камень с ударными кратерами и бирюзовой рудой в трещинах. */
export function rock(w: WorldBuilder, c: Vec3, r: Vec3, seed: number, crystals = 0): void {
	const body = sdf.rough(sdf.ellipsoid(c, r), Math.max(2.4, r[0] * 0.22), r[0] * 0.55, seed);
	const pits = Array.from({ length: 7 }, (): [Vec3, number] => {
		const [a, b] = [w.rng.float(0, 6.28), w.rng.float(-0.9, 0.9)];
		const h = Math.sqrt(1 - b * b);
		return [
			[c[0] + Math.cos(a) * h * r[0], c[1] + b * r[1], c[2] + Math.sin(a) * h * r[2]],
			w.rng.float(0.14, 0.3) * r[0],
		];
	});
	let field = body;
	for (const [p, pr] of pits) field = sdf.subtract(field, sdf.sphere(p, pr), 2);
	const m = 1.35;
	w.sdf(
		[c[0] - r[0] * m, Math.max(0, c[1] - r[1] * m), c[2] - r[2] * m],
		[c[0] + r[0] * m, c[1] + r[1] * m, c[2] + r[2] * m],
		field,
		(_, [x, y, z]) => {
			const n = w.noise.fbm(x / 9 + seed, z / 9 + y / 6, 3);
			const vein = Math.abs(w.noise.fbm(x / 15 + y / 13, z / 15 - y / 17 + seed, 3) - 0.5);
			if (vein < 0.004 && n > 0.52) return 'ore';
			// Сверху светлее, к подошве темнее: форма читается и без прямого света.
			const tone = n + (0.14 * (y - c[1])) / r[1];
			return tone > 0.57 ? 'rockLight' : tone < 0.44 ? 'rockDark' : 'rock';
		},
	);
	// Друзы на стороне зрителя: ищем поверхность лучом снаружи внутрь и ставим пучок по нормали.
	for (let i = 0; i < crystals; i++) {
		const [a, b] = [w.rng.float(0.35, 2.8), w.rng.float(-0.7, 0.1)];
		const h = Math.sqrt(1 - b * b);
		const n: Vec3 = [Math.cos(a) * h, b, Math.sin(a) * h];
		const on = (k: number): Vec3 => [
			c[0] + n[0] * r[0] * k,
			c[1] + n[1] * r[1] * k,
			c[2] + n[2] * r[2] * k,
		];
		let k = 1.4;
		while (k > 0.4 && !w.get(on(k).map(Math.round) as unknown as Vec3)?.startsWith('rock'))
			k -= 0.02;
		druse(w, on(k), n, 4 + r[0] * 0.13);
	}
}

/** Друза: главный кристалл и спутники веером из одной точки. */
function druse(w: WorldBuilder, base: Vec3, n: Vec3, size: number): void {
	for (let k = 0; k < 6; k++) {
		const len = size * (k === 0 ? 1.5 : w.rng.float(0.6, 1.05));
		const tip = base.map(
			(v, i) => v + n[i] * len + (k === 0 ? 0 : w.rng.float(-0.55, 0.55) * len),
		) as unknown as Vec3;
		const root = base.map((v, i) => v - n[i] * 3) as unknown as Vec3;
		const reach = size * 2.4;
		w.sdf(
			base.map((v) => v - reach) as unknown as Vec3,
			base.map((v) => v + reach) as unknown as Vec3,
			sdf.capsule(root, tip, 2.3, 0.5),
			// Тёмное основание, бирюзовая грань, светлый кончик.
			(_, [x, y, z]) => {
				const t = ((x - base[0]) * n[0] + (y - base[1]) * n[1] + (z - base[2]) * n[2]) / len;
				return t > 0.72 ? 'crystalBright' : t > 0.3 ? 'crystal' : 'crystalDark';
			},
		);
	}
}

/** Опора: квадратный столб с поясами, капителью и ступенчатой подошвой. */
function column(w: WorldBuilder, p: Pier): void {
	const top = Math.round(route(p.s).p[1]) - 4;
	const [cx, cz] = [Math.round(p.x), Math.round(p.z)];
	for (let y = Math.max(0, p.bottom - 1); y < top; y++) {
		const foot = Math.max(0, 5 - (y - p.bottom)) * 0.4;
		// Импост: массивный блок закрывает стык столба с аркой.
		const cap = y > top - 17 ? 1 : 0;
		const band = top - y === 23;
		const h = Math.round(3.6 + (top - y) * 0.016 + foot + cap + (band ? 1 : 0));
		for (let x = cx - h; x <= cx + h; x++)
			for (let z = cz - h; z <= cz + h; z++) {
				const course = y % 4 === 0 || (x + z + (Math.floor(y / 4) % 2) * 4) % 8 === 0;
				const n = w.noise.fbm(x / 6 + z / 7, y / 6, 2);
				w.set(
					[x, y, z],
					band ? 'goldDim' : course ? 'stoneDark' : n > 0.55 ? 'stoneLight' : 'stone',
				);
			}
	}
}

/** Виадук: полотно, арки, опоры на осколках астероидов. */
export function viaduct(w: WorldBuilder): void {
	for (const [i, p] of PIERS.entries()) {
		const r = [11, 13, 11, 12, 11, 12][i % 6];
		rock(w, [p.x, p.bottom - r * 0.55 + 4, p.z], [r + 3, r * 0.8, r], 40 + i * 7, i % 2);
	}
	const spots = Array.from({ length: PORTAL + 50 - MASONRY }, (_, i) => ({
		s: MASONRY + i,
		...route(MASONRY + i),
	}));
	for (const p of PIERS) column(w, p);
	const [sx, , sz] = w.size;
	for (let x = 0; x < sx; x++) {
		for (let z = 40; z < Math.min(sz, 200); z++) {
			let best = spots[0];
			let d2 = Infinity;
			for (const q of spots) {
				const v = (q.p[0] - x - 0.5) ** 2 + (q.p[2] - z - 0.5) ** 2;
				if (v < d2) [best, d2] = [q, v];
			}
			if (d2 > 14 * 14) continue;
			const [dx, dz] = [x + 0.5 - best.p[0], z + 0.5 - best.p[2]];
			const [fx, fz] = [Math.sin(best.yaw), Math.cos(best.yaw)];
			// d > 0 — слева по ходу, со стороны зрителя.
			const d = dx * fz - dz * fx;
			const along = dx * fx + dz * fz;
			if (Math.abs(along) > 1.2) continue;
			const s = best.s + along;
			const top = Math.round(best.p[1]) - 1;
			const a = Math.abs(d);
			// Рваный край там, где камень превращается в кольцо.
			const torn = MASONRY + 6 + 14 * w.noise.fbm(x / 5, z / 5, 2);
			if (s < torn) continue;
			if (a <= 8.6) {
				for (let y = top - 2; y <= top; y++)
					w.set([x, y, z], a > 7.6 ? (y === top - 2 ? 'goldDim' : 'stoneLight') : 'stone');
				if (a < 6.4) w.set([x, top, z], 'ballast');
			}
			if (s > PORTAL + 2) continue;
			const k = Math.round((PORTAL - 12 - s) / PERIOD);
			const u = s - (PORTAL - 12 - k * PERIOD);
			const half = PERIOD / 2;
			const edge = half - Math.abs(u);
			const R = half - PIER;
			const tone = (y: number, joint: boolean): string => {
				const n = w.noise.fbm(x / 6 + z / 7, y / 5, 2);
				return joint || n < 0.4 ? 'stoneDark' : n > 0.6 ? 'stoneLight' : 'stone';
			};
			const arch = (crown: number, thick: number, wall: number): void => {
				if (a > wall) return;
				const spring = crown - R;
				const v = Math.min(R, edge);
				// edge — расстояние от середины пролёта; считаем высоту свода над ней.
				const rise =
					Math.abs(u) <= PIER ? -Infinity : spring + Math.sqrt(Math.max(0, R * R - v * v));
				for (let y = Math.max(0, Math.floor(crown - R)); y <= crown + thick; y++) {
					if (y < rise) continue;
					// Излом: чем ниже ряд, тем раньше он осыпался.
					if (s < torn + (top - y) * 0.75) continue;
					const ring = y - rise < 1.8 && rise > -Infinity;
					w.set([x, y, z], ring ? 'stoneLight' : tone(y, y % 4 === 0));
				}
			};
			arch(top - 6, 3, 6.2);
		}
	}
	fittings(w);
}

/** Мелкие детали полотна: рельсы, шпалы, ограда и фонари — мелкими вокселями. */
function fittings(w: WorldBuilder): void {
	const d = w.detail;
	const side = (s: number, off: number, y: number): Vec3 => {
		const { p, yaw } = route(s);
		return d.at([p[0] + Math.cos(yaw) * off, Math.round(p[1]) + y, p[2] - Math.sin(yaw) * off]);
	};
	const from = MASONRY + 14;
	for (let s = from; s < PORTAL + 40; s += 2.5)
		d.curve([side(s, -6, 0.12), side(s, 6, 0.12)], 'sleeper', { radius: 1 });
	for (let s = from; s < PORTAL + 40; s += 0.25)
		for (const off of [-GAUGE, GAUGE]) {
			const [x, y, z] = side(s, off, 0.25);
			d.box([x, y, z], [x + 1, y + 2, z + 1], 'rail');
		}
	for (let s = from + 6; s < PORTAL - 1; s += 0.25)
		for (const off of [-8.1, 8.1]) {
			// Перед платформой ограда прерывается.
			if (off > 0 && s > PORTAL - 90) continue;
			d.set(side(s, off, 3), 'fence');
			if (s % 6 === 0) {
				const [x, y, z] = side(s, off, 0);
				d.box([x, y, z], [x, y + 13, z], 'fence');
			}
		}
	for (const p of PIERS)
		for (const off of [-8.1, 8.1]) {
			if ((off > 0 && p.s > PORTAL - 90) || p.s > PORTAL - 14 || p.s < from + 8) continue;
			const [x, y, z] = side(p.s, off, 0);
			d.box([x - 1, y, z - 1], [x + 1, y + 26, z + 1], 'goldDim');
			d.box([x - 2, y + 26, z - 2], [x + 2, y + 32, z + 2], 'windowWarm');
			d.box([x - 3, y + 33, z - 3], [x + 3, y + 33, z + 3], 'gold');
			d.box([x, y + 34, z], [x, y + 37, z], 'gold');
		}
}

const RIBBON = {
	rail: { color: '#ffce6e', emissive: 0.8, vary: 0.04 },
	beam: { color: '#8a6a4c', emissive: 0.1, vary: 0.1 },
	sleeper: { color: '#c98a48', emissive: 0.4, vary: 0.08 },
	dust: { color: '#d8a860', emissive: 0.35, vary: 0.12 },
};

/** Полотно без опор: от кольца до каменной кладки рельсы держатся ни на чём. */
const ribbon = model({ size: [18, 5, 21], palette: RIBBON, pivot: [9, 3, 10.5] }, (m) => {
	m.box([3, 1, 0], [14, 1, 20], 'beam');
	for (let z = 1; z < 21; z += 3) m.box([2, 2, z], [15, 2, z], 'sleeper');
	for (const x of [4, 13]) m.box([x, 3, 0], [x, 3, 20], 'rail');
	for (const [x, z] of [
		[1, 3],
		[16, 6],
		[2, 11],
		[17, 15],
		[0, 18],
		[15, 12],
	])
		m.set([x, 1 + (z % 3), z], 'dust');
	m.box([7, 0, 0], [10, 0, 20], 'dust');
});

/** Обломки кладки: виадук осыпается там, где переходит в кольцо. */
const rubble = (seed: number, scale: number): Model =>
	model(
		{
			size: [9, 8, 9],
			scale,
			pivot: [4.5, 4, 4.5],
			palette: {
				stone: { color: '#8b76ac', emissive: 0.1, vary: 0.1 },
				stoneDark: { color: '#64528a', emissive: 0.08, vary: 0.1 },
				trim: { color: '#d89a44', emissive: 0.15, vary: 0.07 },
			},
		},
		(m) => {
			const h = 1.7 + (seed % 3) * 0.6;
			const f = sdf.rough(sdf.box([4.5, 4, 4.5], [h + 0.8, h, h + 0.3], 1), 1.5, 2.6, seed);
			m.sdf([0, 0, 0], [8, 7, 8], f, (_, p) =>
				p[1] === 5 && seed % 2 ? 'trim' : p[1] % 3 === 0 ? 'stoneDark' : 'stone',
			);
		},
	);

function debris(): EntityInput[] {
	return Array.from({ length: 14 }, (_, i): EntityInput => {
		const { p, yaw } = route(MASONRY + 26 - i * 6);
		const off = Math.sin(i * 2.4) * 9;
		return {
			// Крупные куски у торца, дальше всё мельче.
			model: rubble(i + 2, 1.5 * 0.84 ** i),
			at: [
				p[0] + Math.cos(yaw) * off,
				p[1] - 9 - 13 * Math.sin((i / 13) * Math.PI) - (i % 3) * 4,
				p[2] - Math.sin(yaw) * off,
			],
			onClick: 'spin',
			animate: custom((pose, t) => {
				pose.rotation = [i + t * 0.11, i * 2 + t * 0.16, i * 0.7];
				pose.position[1] += 1.2 * Math.sin(t * 0.7 + i);
			}),
		};
	});
}

export function farTrack(): EntityInput[] {
	const out: EntityInput[] = debris();
	const start = nearestS(...([ringPoint(-6, RING.rail)[0], ringPoint(-6, RING.rail)[2]] as const));
	for (let s = start; s < MASONRY + 22; s += 20) {
		const { p, yaw, pitch } = route(s);
		out.push({
			model: ribbon,
			at: [p[0], p[1], p[2]],
			onClick: 'none',
			animate: custom((pose) => {
				pose.rotation[1] = yaw;
				pose.rotation[0] = pitch;
			}),
		});
	}
	return out;
}
