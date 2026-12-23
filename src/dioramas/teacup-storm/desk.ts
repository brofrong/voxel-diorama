import { lettering, model, sdf, type Vec3, type WorldBuilder } from '#sdk';

/** Чашка стоит чуть левее и дальше середины стола: справа остаётся место свече. */
export const CUP = { x: 134, z: 114, foot: 13, rim: 80, sea: 72 };

/** Наружный радиус чашки на высоте y. */
export const cupRadius = (y: number): number => {
	const t = Math.min(1, Math.max(0, (y - CUP.foot) / (CUP.rim - CUP.foot)));
	return 28 + 38 * t ** 0.5 + 2 * t ** 6;
};

/** Дубовая столешница: доски разной длины, прожилки вдоль волокна, скруглённый край. */
export function table(w: WorldBuilder): void {
	const [sx, , sz] = w.size;
	for (let x = 0; x < sx; x++) {
		for (let z = 0; z < sz; z++) {
			const edge = Math.min(x, z, sx - 1 - x, sz - 1 - z);
			const plank = Math.floor(z / 24);
			const seam = z % 24 === 0 || (x + plank * 97) % 170 === 0;
			const grain = w.noise.fbm(x / 38, z / 3.2 + plank * 9, 3);
			const m = seam ? 'oakDark' : grain > 0.56 ? 'oakLight' : grain < 0.42 ? 'oakDark' : 'oak';
			const top = 6 - (edge < 1 ? 2 : edge < 3 ? 1 : 0);
			w.box([x, edge < 2 ? 1 : 0, z], [x, top, z], m);
		}
	}
}

/** Блюдце и чашка: кобальтовая роспись, золотая кромка, ручка справа. */
export function porcelain(w: WorldBuilder): void {
	const { x, z, foot, rim } = CUP;
	const saucer = (y: number): number => 40 + 44 * Math.min(1, Math.max(0, (y - 6) / 7)) ** 0.6;
	const dish = sdf.subtract(
		sdf.lathe([x, 7, z], (y) => saucer(y + 7), 7),
		sdf.lathe([x, 11, z], (y) => saucer(y + 8) - 2, 4),
	);
	w.sdf([x - 86, 7, z - 86], [x + 86, 14, z + 86], dish, (_, [px, py, pz]) => {
		const d = Math.hypot(px - x, pz - z);
		if (d > 81.5) return 'gold';
		const a = Math.atan2(pz - z, px - x);
		return (d > 66 && d < 69) || (d > 71 && d < 78 && Math.sin(a * 36) * Math.cos(d) > 0.35)
			? 'cobalt'
			: py < 8
				? 'chinaShade'
				: 'china';
	});

	const wall = sdf.subtract(
		sdf.lathe([x, foot, z], (y) => cupRadius(y + foot), rim - foot),
		sdf.lathe([x, foot + 5, z], (y) => cupRadius(y + foot + 5) - 4, rim),
	);
	// Роспись: чешуя-волны «сэйгайха» по брюшку, полосы у кромки и ножки.
	const paint = (_: number, [px, py, pz]: Vec3): string => {
		const d = Math.hypot(px - x, pz - z);
		if (py >= rim - 1) return 'gold';
		if (d < cupRadius(py) - 2) return 'china';
		if (py === rim - 4 || py === foot + 2) return 'cobalt';
		if (py < 26 || py > 62) return 'china';
		const a = ((Math.atan2(pz - z, px - x) / Math.PI + 1) / 2) * 32;
		const row = Math.floor((py - 26) / 6);
		const u = (((a + (row % 2) * 0.5) % 1) - 0.5) * 12;
		const v = (py - 26) % 6;
		const ring = Math.hypot(u, v);
		return ring > 5.2 || (ring > 2.4 && ring < 3.6) ? 'cobalt' : 'china';
	};
	w.sdf([x - 70, foot, z - 70], [x + 70, rim, z + 70], wall, paint);
	w.cylinder([x, foot - 4, z], 25, 4, 'china');

	// Ручка: петля из капсул в вертикальной плоскости под углом к зрителю.
	const turn = 0.42;
	const at = (r: number, y: number, radius: number): [number, number, number, number] => [
		x + Math.cos(turn) * r,
		y,
		z + Math.sin(turn) * r,
		radius,
	];
	const handle = sdf.tube(
		[
			at(60, 69, 5.5),
			at(76, 72, 4.2),
			at(88, 68, 4),
			at(94, 58, 4),
			at(91, 47, 4),
			at(80, 39, 4),
			at(66, 35, 4.2),
			at(50, 33, 5.5),
		],
		2,
	);
	const inside = sdf.lathe([x, foot, z], (y) => cupRadius(y + foot) - 1, rim);
	w.sdf([x + 40, 24, z], [x + 98, 80, z + 48], sdf.subtract(handle, inside), 'china');
}

/** Свеча в латунном подсвечнике. */
export function candle(w: WorldBuilder, [x, y, z]: Vec3): void {
	const holder = sdf.lathe(
		[x, y, z],
		[
			[21, 0],
			[23, 2],
			[23, 4],
			[13, 4],
			[11, 8],
			[13, 14],
		],
	);
	w.sdf([x - 25, y, z - 25], [x + 25, y + 15, z + 25], holder, 'brass');
	const wax = sdf.rough(
		sdf.lathe([x, y + 12, z], () => 9.4, 58),
		1.1,
		7,
		4,
	);
	w.sdf([x - 12, y + 12, z - 12], [x + 12, y + 70, z + 12], wax, (_, p) => {
		const k = (p[1] - y - 34) / 34 + 0.5 * (w.noise.value(p[0] / 2 + p[2], p[1] / 2) - 0.5);
		return k > 0.66 ? 'waxLit' : k > 0.3 ? 'waxWarm' : 'wax';
	});
	// Потёки.
	for (let i = 0; i < 11; i++) {
		const a = w.rng.float(0, Math.PI * 2);
		const len = w.rng.int(8, 40);
		const [dx, dz] = [Math.cos(a) * 9.6, Math.sin(a) * 9.6];
		w.curve(
			[
				[x + dx, y + 70, z + dz],
				[x + dx * 1.04, y + 70 - len, z + dz * 1.04],
			],
			'wax',
			{ radius: 1.4, endRadius: 2.1 },
		);
	}
	w.box([x, y + 70, z], [x, y + 74, z], 'ink');
	w.anchor('wick', [x + 0.5, y + 74, z + 0.5]);
	// Ушко подсвечника.
	w.sdf(
		[x - 10, y, z + 18],
		[x + 10, y + 20, z + 30],
		(px, py, pz) => Math.hypot(Math.hypot(px - x, py - y - 8) - 7, pz - z - 24) - 2,
		'brass',
	);
}

/** Книга плашмя: переплёт, обрез из страниц, золотые бинты на корешке (к зрителю, +z). */
function book(
	w: WorldBuilder,
	at: Vec3,
	size: Vec3,
	cover: string,
	coverDark: string,
	title: string,
): void {
	const [x, y, z] = at;
	const [sx, sy, sz] = size;
	w.box([x + 2, y + 2, z + 2], [x + sx - 3, y + sy - 3, z + sz - 2], 'paper');
	for (let k = y + 3; k < y + sy - 2; k += 2)
		w.shade([x + 1, k, z], [x + sx, k, z + sz], ['paperDark'], { only: ['paper'] });
	w.box([x, y, z], [x + sx - 1, y + 1, z + sz - 1], cover);
	w.box([x, y + sy - 2, z], [x + sx - 1, y + sy - 1, z + sz - 1], cover);
	// Корешок скруглён.
	w.box([x, y + 1, z + sz - 2], [x + sx - 1, y + sy - 2, z + sz], cover);
	w.box([x, y + 2, z + sz + 1], [x + sx - 1, y + sy - 3, z + sz + 1], coverDark);
	for (const k of [0.03, 0.86, 0.93]) {
		const bx = Math.round(x + sx * k);
		w.box([bx, y + 1, z + sz + 1], [bx + 1, y + sy - 2, z + sz + 2], 'gold');
	}
	const label = lettering(title, { material: '#f0c665' });
	w.place(label, [x + 5 + Math.round(label.size[0] / 2), y + Math.round((sy - 7) / 2), z + sz + 2]);
}

export function books(w: WorldBuilder): void {
	book(w, [2, 7, 17], [68, 18, 42], 'leatherRed', 'leatherRedDark', 'TEMPESTS');
	book(w, [8, 25, 18], [56, 15, 38], 'leatherGreen', 'leatherGreenDark', 'ON TEA');
	book(w, [4, 40, 17], [60, 20, 40], 'leatherBlue', 'leatherBlueDark', 'MOBY D.');
}

/** Ложка на столе, печенье, кубики сахара. */
export function trifles(w: WorldBuilder): void {
	const bowl = sdf.subtract(
		sdf.ellipsoid([190, 11, 218], [15, 4.4, 10]),
		sdf.ellipsoid([190, 14.5, 218], [13, 5, 8.2]),
	);
	const stem = sdf.union(
		sdf.capsule([176, 11, 220], [110, 9, 230], 2.2, 2),
		sdf.ellipsoid([106, 9, 231], [9, 2, 4.4]),
	);
	w.sdf([94, 7, 206], [208, 16, 238], sdf.smoothUnion(3, bowl, stem), 'silver');

	for (const [cx, cz, r] of [
		[34, 128, 19],
		[26, 156, 18],
	]) {
		const y = cz > 140 ? 7 : 8;
		w.sdf(
			[cx - r, 7, cz - r],
			[cx + r, 14, cz + r],
			sdf.rough(sdf.ellipsoid([cx, y + 1, cz], [r, 5.2, r]), 0.9, 5, cx),
			(d) => (d < 1.5 ? 'biscuit' : 'biscuitDark'),
		);
		for (let i = 0; i < 12; i++) {
			const a = w.rng.float(0, 6.28);
			const d = w.rng.float(2, r - 5);
			const [px, pz] = [Math.round(cx + Math.cos(a) * d), Math.round(cz + Math.sin(a) * d)];
			const h = w.heightAt(px, pz);
			w.box([px, h, pz], [px + 2, h + 1, pz + 1], 'chocolate');
		}
	}
	const cube = (x: number, y: number, z: number, s: number, turn: number): void => {
		const body = sdf.rotate(sdf.box([x, y + s, z], [s, s, s], 1.4), 'y', turn, [x, y, z]);
		// Сколотый угол.
		const chip = sdf.sphere([x - s, y + 2 * s, z + s], 5);
		w.sdf(
			[x - s - 3, y, z - s - 3],
			[x + s + 3, y + 2 * s, z + s + 3],
			sdf.rough(sdf.subtract(body, chip), 0.9, 3, x),
			(_, p) => (w.noise.fbm(p[0] / 4 + p[1] / 3, p[2] / 4, 2) > 0.56 ? 'sugarWarm' : 'sugar'),
		);
	};
	cube(243, 7, 122, 8, 0);
	cube(246, 7, 102, 7, 8);
	cube(243, 23, 118, 7, 14);
	for (let i = 0; i < 14; i++) {
		const p = w.detail.at([w.rng.float(222, 252), 7, w.rng.float(134, 156)]);
		w.detail.box(
			p,
			[p[0] + w.rng.int(1, 3), p[1] + w.rng.int(1, 3), p[2] + w.rng.int(1, 3)],
			'sugar',
		);
	}
}

const FLAME = {
	core: { color: '#fff0c4', emissive: 3.2 },
	flame: { color: '#ffb03c', emissive: 2 },
	tip: { color: '#ff6a18', emissive: 1.5 },
};

export const candleFlame = model(
	{ size: [11, 26, 11], palette: FLAME, pivot: [5.5, 0, 5.5] },
	(m) => {
		for (let y = 0; y < 26; y++) {
			const k = y / 26;
			const r = 5.2 * Math.sin(Math.PI * Math.min(1, 0.12 + k * 0.88) ** 0.6);
			for (let x = 0; x < 11; x++) {
				for (let z = 0; z < 11; z++) {
					const d = Math.hypot(x - 5, z - 5) / Math.max(0.5, r);
					if (d > 1) continue;
					m.set(
						[x, y, z],
						k > 0.8 || d > 0.8 ? 'tip' : d < 0.5 && k > 0.1 && k < 0.55 ? 'core' : 'flame',
					);
				}
			}
		}
	},
);

/** Ярлычок чайного пакетика: нитка через край и бумажка на стенке чашки. */
export function teaTag(w: WorldBuilder): void {
	const angle = 1.92;
	const at = (r: number, y: number): Vec3 =>
		w.detail.at([CUP.x + Math.cos(angle) * r, y, CUP.z + Math.sin(angle) * r]);
	w.detail.curve(
		[at(56, CUP.sea + 1), at(63, CUP.rim + 1.5), at(68, CUP.rim + 1), at(67, 66), at(64, 52)],
		'paper',
		{ radius: 1 },
	);
	const tag = lettering('STORM\nNO. 5', {
		material: '#2b4fa8',
		board: { color: '#f4e3b8', vary: 0.03 },
		pixel: 2,
		margin: 4,
	});
	const [x, , z] = [CUP.x + Math.cos(angle) * 66, 0, CUP.z + Math.sin(angle) * 66];
	w.detail.place(tag, [x, 41, z + 1]);
}

/** Ночное окно за столом: луна над холмами в стёклах, рама и тяжёлые шторы. */
export function nightWindow(w: WorldBuilder): void {
	const [sx, sy] = w.size;
	const [left, right, bottom, top] = [20, sx - 21, 16, sy - 8];
	const moon = { x: 201, y: 132, r: 21 };
	for (let x = left; x <= right; x++) {
		const hill = 44 + 26 * w.noise.fbm(x / 46, 3, 3) + 8 * Math.sin(x / 31);
		const near = 26 + 22 * w.noise.fbm(x / 30, 8, 3);
		for (let y = bottom; y <= top; y++) {
			const d = Math.hypot(x - moon.x, y - moon.y);
			const n = w.noise.fbm(x / 26, y / 7, 3);
			let m =
				y + 30 * (n - 0.5) > 140 ? 'nightHigh' : y + 24 * (n - 0.5) > 88 ? 'nightMid' : 'nightLow';
			if (d < moon.r) m = w.noise.fbm(x / 9, y / 9, 2) > 0.58 ? 'moonDark' : 'moon';
			else if (d < moon.r + 3 || (d < moon.r + 11 && w.rng.chance(1 - (d - moon.r) / 11)))
				m = 'moonHalo';
			else if (y > 96 && w.rng.chance(0.004)) m = 'moon';
			if (y < hill) m = 'hillFar';
			if (y < near) m = 'hillNear';
			w.set([x, y, 1], m);
		}
	}
	// Огоньки деревни на ближнем холме.
	for (let i = 0; i < 26; i++) {
		const x = w.rng.int(left + 6, right - 6);
		const y = Math.round(24 + 18 * w.noise.fbm(x / 30, 8, 3) * w.rng.float(0.4, 1));
		w.box([x, y, 1], [x + 1, y, 1], 'glow');
	}
	const beam = (a: Vec3, b: Vec3): void => w.box(a, b, 'frame');
	for (let i = 0; i <= 4; i++) {
		const x = Math.round(left + ((right - left) * i) / 4);
		const t = i % 4 === 0 ? 4 : i === 2 ? 3 : 1;
		beam([x - t, bottom, 1], [x + t, top, i % 2 === 0 ? 6 : 4]);
	}
	for (const [k, t] of [
		[0, 4],
		[0.36, 1],
		[0.7, 2],
		[1, 4],
	]) {
		const y = Math.round(bottom + (top - bottom) * k);
		beam([left - 4, y - t, 1], [right + 4, y + t, t > 1 ? 6 : 4]);
	}
	w.box([left - 10, 7, 0], [right + 10, bottom - 4, 9], 'frame');
	w.box([left - 12, bottom - 4, 0], [right + 12, bottom - 2, 12], 'frameLight');
	// Шторы: складки — волна по ширине, внизу подхвачены.
	for (const side of [0, 1]) {
		for (let y = 7; y < sy; y++) {
			const k = (y - 7) / (sy - 7);
			const wide = 30 - 13 * Math.exp(-(((k - 0.34) / 0.16) ** 2)) + 12 * k ** 3;
			for (let i = 0; i < wide; i++) {
				const fold = Math.sin((i / wide) * 19 + 0.6 * Math.sin(y / 40));
				const z = Math.round(12 + 3 * fold);
				const x = side ? sx - 1 - i : i;
				const m =
					Math.abs(k - 0.34) < 0.012
						? 'gold'
						: fold > 0.35
							? 'velvetLight'
							: fold < -0.4
								? 'velvetDark'
								: 'velvet';
				w.box([x, y, z - 3], [x, y, z], m);
			}
		}
	}
}

/** Стена с обоями по бокам от окна — вне сетки мира, поэтому сущность покрупнее. */
export const wallPanel = model(
	{
		size: [64, 64, 4],
		palette: {
			paperBase: { color: '#4a3340', vary: 0.05 },
			paperStripe: { color: '#583c48', vary: 0.05 },
			motif: { color: '#6d4c4e', vary: 0.06 },
		},
		scale: 2,
		pivot: [0, 0, 0],
	},
	(m) => {
		for (let x = 0; x < 64; x++) {
			for (let y = 0; y < 64; y++) {
				const stripe = Math.floor(x / 8) % 2 === 0;
				const [u, v] = [(x % 16) - 11.5, ((y + (Math.floor(x / 16) % 2) * 8) % 16) - 7.5];
				// Узор: ромб с пустой серединой и точки между рядами.
				const rhomb = Math.abs(u) + Math.abs(v) * 0.6;
				const motif = (rhomb > 1.6 && rhomb < 3.4) || (Math.abs(u) < 1 && Math.abs(v) > 7);
				m.set([x, y, 1], motif ? 'motif' : stripe ? 'paperStripe' : 'paperBase');
			}
		}
	},
);

/** Деревянные панели под обоями. */
export const wainscot = model(
	{
		size: [64, 30, 6],
		palette: {
			panel: { color: '#4b2f22', vary: 0.1 },
			panelDark: { color: '#38221a', vary: 0.1 },
			panelLight: { color: '#6b4630', vary: 0.1 },
		},
		scale: 2,
		pivot: [0, 0, 0],
	},
	(m) => {
		m.box([0, 0, 0], [63, 29, 1], 'panel');
		for (let x = 0; x < 64; x += 16) {
			m.box([x + 3, 4, 2], [x + 12, 23, 2], 'panelDark');
			m.box([x + 4, 5, 2], [x + 11, 22, 2], 'panel');
		}
		m.box([0, 26, 0], [63, 29, 4], 'panelLight');
	},
);

/** Продолжение столешницы за сеткой мира. */
export const tableLeaf = model(
	{
		size: [64, 4, 64],
		palette: {
			board: { color: '#8a5836', vary: 0.12 },
			boardLight: { color: '#a56f45', vary: 0.12 },
			boardDark: { color: '#633d27', vary: 0.12 },
		},
		scale: 2,
		pivot: [0, 0, 0],
	},
	(m) => {
		for (let x = 0; x < 64; x++) {
			for (let z = 0; z < 64; z++) {
				const grain = Math.sin(z * 2.4 + 2 * Math.sin(x / 13 + Math.floor(z / 12) * 2));
				m.box(
					[x, 0, z],
					[x, 2, z],
					z % 12 === 0
						? 'boardDark'
						: grain > 0.72
							? 'boardLight'
							: grain < -0.8
								? 'boardDark'
								: 'board',
				);
			}
		}
	},
);
