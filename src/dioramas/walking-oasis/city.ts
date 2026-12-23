import { type Model, model, type Rng, sdf, type Vec3, type WorldBuilder } from '#sdk';

import { CX, CZ, GROUND, mod, palm, smooth } from './desert.ts';
import { RIM, scute, SHELL, shellTop } from './walker.ts';

/** Террасы города: центр x, полуоси, верх. */
const TIERS = [
	{ x: CX - 2, rx: 51, rz: 35, top: 109 },
	{ x: CX - 4, rx: 37, rz: 25, top: 122 },
	{ x: CX - 7, rx: 23, rz: 16, top: 136 },
] as const;

const PLASTER = [
	['#f1dfba', '#dfc597'],
	['#f0dcb4', '#dcc08e'],
	['#e8c08c', '#d3a56f'],
	['#d99468', '#bf7a51'],
	['#f3e6c8', '#dfcca4'],
	['#c97b56', '#ae6543'],
] as const;
const CLOTHS = ['#1fb0a8', '#c93b3b', '#f0a92f', '#2f6fae', '#8b3f78'] as const;

const DOME = {
	glaze: { color: '#23b5ac', vary: 0.12 },
	glazeDark: { color: '#13818c', vary: 0.12 },
	glazeLight: { color: '#6fdccb', vary: 0.08 },
	gilt: { color: '#f0bb4a', vary: 0.07 },
};

/** Глинобитный дом: зубчатый парапет, балки, арочные окна, навес или купол. Фасад — в +z. */
function house(rng: Rng, w: number, h: number, d: number): Model {
	const [wall, wallDark] = rng.pick(PLASTER);
	const crown = rng.pick(['dome', 'canopy', 'canopy', 'loft', 'plain'] as const);
	const extra = crown === 'dome' ? Math.ceil(w * 0.62) + 6 : crown === 'plain' ? 6 : 13;
	const p = 3;
	return model(
		{
			size: [w + p * 2, h + extra, d + p * 2],
			palette: {
				wall: { color: wall, vary: 0.07 },
				wallDark: { color: wallDark, vary: 0.07 },
				beam: { color: '#6b4429', vary: 0.08 },
				lit: { color: '#ffbf5c', emissive: 2 },
				dark: '#4a3028',
				door: { color: '#1f8f92', vary: 0.08 },
				cloth: { color: rng.pick(CLOTHS), vary: 0.05 },
				cream: { color: '#f5e8cb', vary: 0.04 },
				...DOME,
			},
		},
		(m) => {
			const [x1, z1] = [p + w - 1, p + d - 1];
			m.box([p, 0, p], [x1, h - 1, z1], 'wall');
			m.box([p, 0, p], [x1, 1, z1], 'wallDark');
			// Парапет с зубцами по углам.
			m.box([p, h, p], [x1, h + 1, z1], 'wall');
			m.box([p + 1, h, p + 1], [x1 - 1, h + 1, z1 - 1], 'air');
			m.shade([p + 1, h - 1, p + 1], [x1 - 1, h - 1, z1 - 1], ['wallDark', 'wall'], { scale: 5 });
			for (const x of [p, x1])
				for (const z of [p, z1]) m.box([x, h + 2, z], [x, h + 3, z], 'cream');
			const floors = Math.max(1, Math.floor(h / 11));
			const fh = h / floors;
			const put = (face: number, i: number, y: number, out: number, name: string): void => {
				if (face === 0) m.set([p + i, y, z1 + out], name);
				if (face === 1) m.set([p + i, y, p - out], name);
				if (face === 2) m.set([x1 + out, y, p + i], name);
				if (face === 3) m.set([p - out, y, p + i], name);
			};
			for (let f = 0; f < floors; f++) {
				const y0 = Math.round(f * fh);
				for (let face = 0; face < 4; face++) {
					const len = face < 2 ? w : d;
					// Концы балок перекрытия.
					for (let i = 2; i < len - 1; i += 4)
						for (const o of [1, 2]) put(face, i, y0 + Math.round(fh) - 1, o, 'beam');
					const bays = Math.max(1, Math.floor((len - 2) / 7));
					for (let b = 0; b < bays; b++) {
						const c = Math.round(((b + 0.5) / bays) * len) - 1;
						if (f === 0 && face === 0 && b === Math.floor(bays / 2)) {
							for (let i = -2; i <= 3; i++)
								for (let y = 0; y < 8; y++)
									put(0, c + i, y, 0, i < -1 || i > 2 || y === 7 ? 'cream' : 'door');
							continue;
						}
						const glass = rng.chance(0.55) ? 'lit' : 'dark';
						for (let y = 3; y < 8; y++)
							for (let i = 0; i < 3; i++) if (y < 7 || i === 1) put(face, c + i, y0 + y, 0, glass);
						for (let i = -1; i < 4; i++) put(face, c + i, y0 + 2, 1, 'cream');
						// Полосатая маркиза или ковёр на подоконнике.
						if (rng.chance(0.3))
							for (let i = -1; i < 4; i++)
								for (const o of [1, 2, 3])
									put(face, c + i, y0 + 10 - o, o, i % 2 ? 'cream' : 'cloth');
						else if (f > 0 && rng.chance(0.35))
							for (let i = 0; i < 3; i++)
								for (let y = -3; y < 3; y++)
									put(face, c + i, y0 + y, 1, y === -2 || y === 1 ? 'cream' : 'cloth');
					}
				}
			}
			const [cx, cz] = [p + w / 2, p + d / 2];
			if (crown === 'dome') {
				const r = Math.min(w, d) * 0.4;
				m.cylinder([cx, h, cz], r + 0.6, 3, 'cream');
				m.sdf(
					[0, h + 3, 0],
					[x1 + p, h + extra - 1, z1 + p],
					onion([cx, h + 3, cz], r, r * 1.35),
					(_, [x, , z]) =>
						mod((Math.atan2(z + 0.5 - cz, x + 0.5 - cx) / Math.PI) * 6, 1) < 0.25
							? 'glazeDark'
							: 'glaze',
				);
				m.box([cx, h + 3 + r * 1.2, cz], [cx, h + extra - 1, cz], 'gilt');
			} else if (crown === 'canopy') {
				for (const x of [p + 1, x1 - 1])
					for (const z of [p + 1, z1 - 1]) m.box([x, h, z], [x, h + 8, z], 'beam');
				for (let x = p; x <= x1; x++)
					for (let z = p; z <= z1; z++) {
						const sag = Math.round(1.8 * Math.sin((Math.PI * (x - p)) / (w - 1)));
						m.set([x, h + 10 - sag, z], Math.floor((x - p) / 3) % 2 ? 'cream' : 'cloth');
					}
			} else if (crown === 'loft') {
				m.box([p + 2, h, p + 2], [p + w * 0.6, h + 9, z1 - 2], 'wallDark');
				m.box([p + 1, h + 10, p + 1], [p + w * 0.6 + 1, h + 10, z1 - 1], 'cream');
				m.box([p + 5, h + 3, z1 - 2], [p + 7, h + 7, z1 - 2], 'lit');
			}
		},
	);
}

/** Луковичный купол: пузатый низ, вогнутый острый верх. */
const onion = (base: Vec3, r: number, height: number) =>
	sdf.lathe(
		base,
		(y) => {
			const k = y / height;
			return k < 0.36
				? r * (0.9 + 0.13 * Math.sin((Math.PI * k) / 0.72))
				: r *
						1.03 *
						Math.max(
							0.03,
							Math.cos(((k - 0.36) / 0.64) * (Math.PI / 2)) ** 0.8 *
								(1 - 0.24 * ((k - 0.36) / 0.64)),
						);
		},
		height,
	);

/** Глазурованный узор: рёбра и ромбы. */
const glaze =
	(cx: number, cz: number, base: number, ribs: number) =>
	(_: number, [x, y, z]: Vec3): string => {
		const a = mod((Math.atan2(z + 0.5 - cz, x + 0.5 - cx) / Math.PI) * ribs, 1);
		if (a < 0.1) return 'gilt';
		const v = mod((y - base) / 14, 1);
		const rhomb = Math.abs(a - 0.55) * 1.1 + Math.abs(v - 0.5);
		return rhomb < 0.16 ? 'glazeLight' : rhomb < 0.36 ? 'glazeDark' : 'glaze';
	};

/** Стройная башня мелкими вокселями: изразцовые пояса, два балкона, луковка. */
function tower(w: WorldBuilder, at: Vec3, radius: number, height: number): Vec3 {
	const D = w.detail;
	const [x, y, z] = D.at(at);
	const [r, h] = [radius * 4, height * 4];
	const balconies = [0.58, 0.86];
	const width = (v: number): number => {
		const k = v / h;
		let s = r * (1 - 0.26 * k);
		for (const b of balconies) {
			const d = v - b * h;
			if (d > -10 && d <= 0) s += (10 + d) * 0.42;
			if (d > 0 && d < 5) s += 4.2;
		}
		if (v > h - 3) s += 2;
		return s;
	};
	const R = Math.ceil(r + 6);
	D.sdf([x - R, y, z - R], [x + R, y + h, z + R], sdf.lathe([x, y, z], width, h), (_, p) => {
		const v = p[1] - y;
		const a = (Math.atan2(p[2] + 0.5 - z, p[0] + 0.5 - x) / Math.PI + 1) * 6;
		for (const b of balconies) {
			const d = v - b * h;
			if (d > 2 && d < 5) return Math.floor(a * 3) % 2 ? 'cream' : 'gilt';
			if (d > -10 && d <= 2)
				return d > -1 ? 'gilt' : Math.floor(a * 2) % 2 ? 'adobeLight' : 'adobeDark';
			// Освещённая арочная галерея над балконом.
			if (d >= 5 && d < 15)
				return mod(a, 1) > 0.35 && d < 14 - 4 * Math.abs(mod(a, 1) - 0.67) ? 'lit' : 'cream';
		}
		if (v > h - 3) return 'gilt';
		const belt = mod(v, 44);
		if (belt < 9) {
			const zig = Math.abs(mod(a * 1, 1) - 0.5) * 16;
			return belt < 1 || belt > 8 ? 'gilt' : zig > belt ? 'glaze' : 'glazeDark';
		}
		if (belt > 20 && belt < 27 && mod(a, 3) < 0.55) return 'lit';
		return Math.floor(v / 3) % 5 === 0 ? 'adobeDark' : 'adobeLight';
	});
	const cap = r * 1.12;
	const H = cap * 2.5;
	D.sdf(
		[x - R, y + h, z - R],
		[x + R, y + h + H, z + R],
		onion([x, y + h, z], cap, H),
		glaze(x, z, y + h, 5),
	);
	D.box([x - 1, y + h + H - 4, z - 1], [x, y + h + H + 14, z], 'gilt');
	D.sphere([x - 0.5, y + h + H + 4, z - 0.5], 2.6, 'gilt');
	return [at[0], at[1] + height + (H + 14) / 4, at[2]];
}

/** Подпорная стена террасы: слепые арки с огнями, карниз, зубцы. */
function terrace(w: WorldBuilder, i: number): void {
	const { x: cx, rx, rz, top } = TIERS[i];
	const bottom = i === 0 ? RIM + 4 : TIERS[i - 1].top - 1;
	const bays = [52, 38, 24][i];
	for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
		for (let z = CZ - rz - 1; z <= CZ + rz + 1; z++) {
			const o = Math.hypot((x + 0.5 - cx) / rx, (z + 0.5 - CZ) / rz);
			const lip = Math.hypot((x + 0.5 - cx) / (rx + 1), (z + 0.5 - CZ) / (rz + 1));
			if (lip > 1) continue;
			const a = mod(
				(Math.atan2((z + 0.5 - CZ) / rz, (x + 0.5 - cx) / rx) / (2 * Math.PI)) * bays,
				1,
			);
			const edge = Math.hypot((x + 0.5 - cx) / (rx - 1.3), (z + 0.5 - CZ) / (rz - 1.3)) > 1;
			if (o <= 1) {
				for (let y = bottom; y < top; y++) {
					const v = top - y;
					let m = v % 4 === 0 ? 'adobeDark' : 'adobe';
					if (edge) {
						if (v === 2) m = 'glaze';
						else if (v > 3 && v < 9 && a > 0.3 && a < 0.8)
							m =
								v === 4 && (a < 0.42 || a > 0.68)
									? 'adobeLight'
									: Math.floor(mod(x * 7 + z * 3, 5)) < 2
										? 'dark'
										: 'lit';
						else if (a < 0.12) m = 'adobeLight';
					}
					w.set([x, y, z], m);
				}
				w.set([x, top, z], (x * 3 + z * 5) % 7 < 2 ? 'paveDark' : 'pave');
			}
			if (o > 1) w.box([x, top - 1, z], [x, top, z], 'adobeLight');
			if (edge)
				w.box([x, top + 1, z], [x, top + (a < 0.5 ? 2 : 1), z], a < 0.5 ? 'adobeLight' : 'adobe');
		}
	}
}

/** Дома кольцом по террасе, фасадами наружу; каждый занимает свой сектор. */
function ring(
	w: WorldBuilder,
	o: {
		cx: number;
		rx: number;
		rz: number;
		y: number;
		heights: [number, number];
		skip?: (a: number) => boolean;
	},
): void {
	let s = w.rng.float(0, 0.3);
	while (s < Math.PI * 2 - 0.12) {
		const [x, z] = [o.cx + o.rx * Math.cos(s), CZ + o.rz * Math.sin(s)];
		const [width, depth] = [w.rng.int(20, 30), w.rng.int(20, 26)];
		// Шаг по дуге — по ширине дома.
		const speed = Math.hypot(o.rx * Math.sin(s), o.rz * Math.cos(s));
		const next = s + (width / 4 + 1.6) / Math.max(6, speed);
		if (!o.skip?.(s)) {
			const sideways = Math.abs(Math.cos(s)) * 0.8 > Math.abs(Math.sin(s));
			const rotate = sideways ? (Math.cos(s) > 0 ? 90 : 270) : Math.sin(s) > 0 ? 0 : 180;
			const h = w.rng.int(o.heights[0] * 4, o.heights[1] * 4);
			w.detail.place(house(w.rng.fork(), width, h, depth), [x, o.y, z], { rotate });
		}
		s = next;
	}
}

/** Прилавок: четыре жерди, полосатый полог, товар. */
function stall(rng: Rng): Model {
	const [w, d] = [rng.int(18, 26), 15];
	return model(
		{
			size: [w, 20, d + 5],
			palette: {
				pole: '#6b4429',
				a: { color: rng.pick(CLOTHS), vary: 0.05 },
				b: { color: '#f7ead0', vary: 0.04 },
				goodsRed: { color: '#d2452f', vary: 0.2 },
				goodsGold: { color: '#f2b33a', vary: 0.2 },
				goodsGreen: { color: '#6aa548', vary: 0.2 },
				lamp: { color: '#ffc46a', emissive: 2.4 },
			},
		},
		(m) => {
			for (const x of [1, w - 2]) for (const z of [1, d]) m.box([x, 0, z], [x, 13, z], 'pole');
			for (let x = 0; x < w; x++)
				for (let z = 0; z < d + 5; z++) {
					const y = 17 - Math.round((z / (d + 4)) * 5) + (z > d + 3 ? -1 : 0);
					m.set([x, y, z], Math.floor(x / 3) % 2 ? 'b' : 'a');
				}
			m.box([2, 0, d - 4], [w - 3, 4, d - 1], 'pole');
			for (let x = 2; x < w - 3; x += 4)
				m.box([x, 5, d - 4], [x + 2, 6, d - 1], rng.pick(['goodsRed', 'goodsGold', 'goodsGreen']));
			m.box([w / 2, 9, d], [w / 2 + 1, 11, d + 1], 'lamp');
		},
	);
}

const ROBES = ['#c23b3b', '#1f9d9a', '#efe3c6', '#e8a02f', '#33588f', '#7d3c6d'] as const;

/** Горожанин в накидке, 7 мелких вокселей ростом. */
const citizen = (robe: string): Model =>
	model(
		{
			size: [3, 8, 3],
			palette: { robe: { color: robe, vary: 0.05 }, skin: '#8a5637', wrap: '#f4ead2' },
		},
		(m) => {
			m.box([0, 0, 0], [2, 4, 2], 'robe');
			m.box([0, 5, 0], [2, 6, 2], 'skin');
			m.box([0, 7, 0], [2, 7, 2], 'wrap');
			m.set([1, 6, 0], 'wrap');
		},
	);

/** Гирлянда: провисающая верёвка с флажками или фонариками. */
function garland(w: WorldBuilder, a: Vec3, b: Vec3, sag: number, lamps: boolean): void {
	const D = w.detail;
	const [p, q] = [D.at(a), D.at(b)];
	const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]));
	const flags = ['glaze', 'flagRed', 'flagGold', 'cream'];
	for (let i = 0; i <= n; i++) {
		const k = i / n;
		const at: Vec3 = [
			p[0] + (q[0] - p[0]) * k,
			p[1] + (q[1] - p[1]) * k - sag * 16 * k * (1 - k),
			p[2] + (q[2] - p[2]) * k,
		];
		D.set(at, 'beam');
		if (lamps ? i % 14 === 7 : i % 7 < 4) {
			const m = lamps ? 'lit' : flags[Math.floor(i / 7) % flags.length];
			const drop = lamps ? 3 : 4 - (i % 7);
			for (let y = 1; y <= drop; y++) D.set([at[0], at[1] - y, at[2]], m);
			if (lamps) D.box([at[0] - 1, at[1] - 3, at[2] - 1], [at[0] + 1, at[1] - 2, at[2] + 1], m);
		}
	}
}

/** Водопад с террасы: каскад по щиткам, широкий перелив с кромки прямо в готовый след. */
function spring(w: WorldBuilder): void {
	const { x: cx, rx, rz } = TIERS[0];
	for (const side of [-1, 1]) {
		// Дальняя завеса ближе к хвосту — не задевает дальнюю заднюю ступню.
		const from = side > 0 ? 2.36 : 2.54;
		const to = side > 0 ? 2.84 : 2.94;
		const mid = (from + to) / 2;
		for (let a = from; a <= to; a += 0.004) {
			const [c, s] = [Math.cos(a), side * Math.sin(a)];
			const k = (a - from) / (to - from);
			// Каскад: от подпорной стены вниз по панцирю, вода закрывает и ступени, и перепады.
			for (let q = 0; q <= 1; q += 0.012) {
				const x = cx + rx * c + (CX + SHELL.x * 1.07 * c - cx - rx * c) * q;
				const z = CZ + rz * s + (CZ + SHELL.z * 1.07 * s - CZ - rz * s) * q;
				// Берега петляют, пороги рваные: русло, а не лестница.
				const shore = 0.05 + 0.13 * w.noise.fbm(q * 5, side * 9 + (k < 0.5 ? 0 : 40), 2);
				const dry = q < 0.9 && (k < shore || k > 1 - shore);
				const jag = 3.4 * (w.noise.fbm(k * 7, q * 3 + 60, 2) - 0.5);
				const level = (r: number): number =>
					Math.max(
						RIM + 4,
						Math.round((shellTop(CX + (x - CX) * r, CZ + (z - CZ) * r) + 3 + jag) / 3) * 3,
					);
				const y = level(1);
				if (dry) {
					const stone = w.noise.fbm(k * 30, q * 8, 2);
					w.box([x, RIM, z], [x, y - 1, z], 'hullLight');
					if (stone > 0.5) w.set([x, y, z], stone > 0.6 ? 'moss' : 'adobeLight');
					continue;
				}
				// Продольные струи держат цвет сверху донизу, пена — только клочьями на перепадах.
				const streak = w.noise.fbm(k * 17, q * 1.4, 2);
				const tone = streak > 0.56 ? 'springLight' : streak < 0.43 ? 'springDeep' : 'spring';
				w.box([x, RIM, z], [x, y, z], tone);
				if (level(1.03) < y && w.noise.value(k * 22, q * 40) > 0.62) w.set([x, y, z], 'foam');
			}
			if (k < 0.07 || k > 0.93) continue;
			// Завеса: перегиб через кромку, шесть прядей с просветами, книзу шире и рваная.
			const strand =
				Math.sin(k * Math.PI * 12 + 0.9) * 0.5 + 0.5 * (w.noise.fbm(k * 9, 3 + side, 2) - 0.5);
			for (let y = RIM + 4; y > GROUND; y -= 0.5) {
				const drop = (RIM + 4 - y) / 80;
				const fan = mid + (a - mid) * (0.94 + 0.55 * drop ** 1.6);
				const out = 1.07 + 0.045 * smooth(0, 0.09, drop) + 0.02 * drop;
				const [x, z] = [
					CX + SHELL.x * out * Math.cos(fan),
					CZ + side * SHELL.z * out * Math.sin(fan),
				];
				const torn = w.noise.fbm(k * 30, y / 12, 2);
				if (drop > 0.05 && strand + (torn - 0.5) * 0.9 < -0.32 + 0.3 * drop) continue;
				const tone = w.noise.fbm(k * 52, y / 7 + 30, 2);
				w.set(
					[x, y, z],
					tone > 0.7
						? 'foam'
						: tone > 0.56
							? 'fallPale'
							: strand > 0.2 || tone > 0.46
								? 'fall'
								: 'fallDeep',
				);
			}
		}
		// Лужа под струёй; ручеёк и мокрый песок тянутся назад, к только что оставленному следу.
		const D = w.detail;
		const [px, pz] = [
			CX + SHELL.x * 1.13 * Math.cos(mid),
			CZ + side * SHELL.z * 1.13 * Math.sin(mid),
		];
		for (let i = -200; i < 64; i++) {
			for (let j = -64; j < 64; j++) {
				const [dx, dz] = [i / 4, j / 4 - (i < 0 ? (i / 200) * -side * 3 : 0)];
				const n = 3.4 * (w.noise.fbm((px + dx) / 5, (pz + dz) / 5, 3) - 0.5);
				const tail = dx < 0 ? 1 + dx / 50 : 0;
				const reach =
					dx < 0
						? Math.max(13 * Math.sqrt(Math.max(0, 1 - (dx / 13) ** 2)), 6.5 * tail)
						: 13 * Math.sqrt(Math.max(0, 1 - (dx / 13) ** 2));
				const d = Math.abs(dz) + n * 1.3 - reach;
				if (d > 0) continue;
				const wet = dx < -13 ? -3.4 * tail - 0.8 : -4;
				const at: Vec3 = [(px + dx) * 4, GROUND * 4, (pz + dz) * 4];
				D.set(
					at,
					d < wet ? (d < wet - 3 ? 'spring' : 'springLight') : d < -1.4 ? 'wetSand' : 'dampSand',
				);
			}
		}
		// Всплески: невысокие гребни пены вокруг струй.
		for (let i = 0; i < 90; i++) {
			const a = w.rng.float(from, to);
			const out = w.rng.float(1.05, 1.2);
			const h = w.rng.float(1, 5) * (1 - Math.abs(out - 1.12) * 8);
			const at = D.at([
				CX + SHELL.x * out * Math.cos(a),
				GROUND,
				CZ + side * SHELL.z * out * Math.sin(a),
			]);
			D.blob(
				[at[0], at[1] + h * 2, at[2]],
				[w.rng.float(2, 5), Math.max(2, h * 2.4), w.rng.float(2, 5)],
				w.rng.pick(['foam', 'foam', 'springLight']),
				{ roughness: 0.5 },
			);
		}
		const [x, z] = [CX + SHELL.x * 1.1 * Math.cos(mid), CZ + side * SHELL.z * 1.1 * Math.sin(mid)];
		w.anchor(side > 0 ? 'spoutNear' : 'spoutOff', [x, RIM + 4, z]);
		w.anchor(side > 0 ? 'splashNear' : 'splashOff', [x, GROUND + 1, z]);
	}
}

export const TOWERS: Vec3[] = [];

export function city(w: WorldBuilder): void {
	for (let i = 0; i < 3; i++) terrace(w, i);
	const [a, b, c] = TIERS;

	// Дворец: восьмигранный барабан с галереей и большой купол.
	const D = w.detail;
	const base: Vec3 = [c.x, c.top + 1, CZ];
	const [dx, dy, dz] = D.at(base);
	D.sdf(
		[dx - 60, dy, dz - 60],
		[dx + 60, dy + 60, dz + 60],
		sdf.lathe([dx, dy, dz], (v) => (v > 54 ? 54 : v > 50 ? 56 : v < 6 ? 53 : 49), 60),
		(_, [x, y, z]) => {
			const v = y - dy;
			const k = mod((Math.atan2(z + 0.5 - dz, x + 0.5 - dx) / Math.PI) * 9, 1);
			if (v > 54) return k < 0.5 ? 'cream' : 'gilt';
			if (v > 50 || v === 6) return 'gilt';
			if (v > 40) return Math.abs(k - 0.5) * 18 > v - 41 ? 'glaze' : 'cobalt';
			if (v < 6) return 'adobeDark';
			const arch = Math.abs(k - 0.5);
			if (arch < 0.24 && v < 34 - arch * arch * 170) return arch > 0.18 ? 'cream' : 'lit';
			return arch > 0.42 ? 'gilt' : 'adobeLight';
		},
	);
	const dome = onion([dx, dy + 60, dz], 53, 104);
	D.sdf(
		[dx - 58, dy + 60, dz - 58],
		[dx + 58, dy + 164, dz + 58],
		sdf.intersect(dome, sdf.subtract(dome, sdf.move(dome, [0, -6, 0]))),
		glaze(dx, dz, dy + 60, 9),
	);
	D.sdf([dx - 58, dy + 60, dz - 58], [dx + 58, dy + 164, dz + 58], dome, glaze(dx, dz, dy + 60, 9));
	D.cylinder([dx, dy + 160, dz], 2, 34, 'gilt');
	for (const [v, r] of [
		[168, 6],
		[179, 4.4],
		[188, 3],
	])
		D.sphere([dx, dy + v, dz], r, 'gilt');

	TOWERS.length = 0;
	TOWERS.push(
		tower(w, [b.x + 29, b.top, CZ + 6], 4, 62),
		tower(w, [b.x - 29, b.top, CZ + 6], 3.5, 42),
		tower(w, [b.x + 9, b.top, CZ - 19], 3.4, 54),
		tower(w, [a.x + 42, a.top, CZ + 14], 3.1, 34),
		tower(w, [a.x - 42, a.top, CZ + 15], 3.2, 30),
	);

	const clear =
		(x: number, z: number, r: number) => (s: number, t: (typeof TIERS)[number], k: number) =>
			Math.hypot(t.x + t.rx * k * Math.cos(s) - x, CZ + t.rz * k * Math.sin(s) - z) < r;
	const spots = [
		clear(b.x + 29, CZ + 6, 7),
		clear(b.x - 29, CZ + 6, 7),
		clear(a.x + 42, CZ + 14, 6.5),
		clear(a.x - 42, CZ + 15, 6.5),
	];
	const busy = (t: (typeof TIERS)[number], k: number) => (s: number) =>
		spots.some((f) => f(s, t, k));
	ring(w, { cx: b.x, rx: 41, rz: 28.4, y: a.top + 1, heights: [7, 15], skip: busy(a, 0.8) });
	ring(w, { cx: c.x, rx: 28, rz: 19.6, y: b.top + 1, heights: [6, 14], skip: busy(b, 0.75) });

	// Базар по кромке первой террасы и на самом панцире.
	for (let i = 0; i < 30; i++) {
		const s = (i / 30) * Math.PI * 2 + 0.1;
		const [x, z] = [a.x + 47.6 * Math.cos(s), CZ + 32.2 * Math.sin(s)];
		if (busy(a, 0.93)(s)) continue;
		const side = Math.abs(Math.cos(s)) * 0.8 > Math.abs(Math.sin(s));
		D.place(stall(w.rng.fork()), [x, a.top + 1, z], {
			rotate: side ? (Math.cos(s) > 0 ? 90 : 270) : Math.sin(s) > 0 ? 0 : 180,
		});
	}
	// Предместье на кромке панциря: дома в два ряда вперемежку с лавками; шея, хвост и вода свободны.
	const outside = (s: number): boolean =>
		Math.abs(Math.sin(s)) < 0.3 || (Math.cos(s) < -0.66 && Math.cos(s) > -0.985);
	// Дома стоят кучками у швов, выпуклые щитки остаются открытыми.
	const gap = (s: number): boolean =>
		scute(CX + (SHELL.x - 12) * Math.cos(s), CZ + (SHELL.z - 9) * Math.sin(s)).seam > 11;
	ring(w, {
		cx: CX,
		rx: SHELL.x - 7,
		rz: SHELL.z - 5.5,
		y: RIM + 6,
		heights: [5, 13],
		skip: (s) => outside(s) || gap(s),
	});
	for (let i = 0; i < 44; i++) {
		const s = (i / 44) * Math.PI * 2 + 0.06;
		if (outside(s) || i % 3 === 0) continue;
		const side = Math.abs(Math.cos(s)) * 0.8 > Math.abs(Math.sin(s));
		const rotate = side ? (Math.cos(s) > 0 ? 90 : 270) : Math.sin(s) > 0 ? 0 : 180;
		D.place(
			stall(w.rng.fork()),
			[CX + (SHELL.x + 2) * Math.cos(s), RIM + 4, CZ + (SHELL.z + 1) * Math.sin(s)],
			{ rotate },
		);
	}

	// Пальмы в садах, люди на парапетах.
	for (let i = 0; i < 9; i++) {
		const s = i * 0.72 + 0.35;
		const t = i % 3 ? a : b;
		const k = t === a ? 0.84 : 0.9;
		if (busy(t, k)(s)) continue;
		D.place(palm(w.rng.int(30, 46), 17, 40 + i, 0.25), [
			t.x + t.rx * k * Math.cos(s),
			t.top + 1,
			CZ + t.rz * k * Math.sin(s),
		]);
	}
	// Перила по кромке панциря.
	for (let i = 0; i < 1500; i++) {
		const s = (i / 1500) * Math.PI * 2;
		if (Math.cos(s) < -0.66 && Math.cos(s) > -0.98) continue;
		const p = D.at([
			CX + SHELL.x * 1.062 * Math.cos(s),
			RIM + 4,
			CZ + SHELL.z * 1.062 * Math.sin(s),
		]);
		D.set([p[0], p[1] + 5, p[2]], 'brass');
		D.set([p[0], p[1] + 2, p[2]], 'beam');
		if (i % 14 === 0) D.box(p, [p[0], p[1] + 6, p[2]], 'beam');
	}
	const folk = ROBES.map(citizen);
	for (let i = 0; i < 40; i++) {
		const s = w.rng.float(0.35, 2.3) * w.rng.pick([1, -1]);
		D.place(w.rng.pick(folk), [
			CX + (SHELL.x + 4) * Math.cos(s),
			RIM + 4,
			CZ + (SHELL.z + 2.8) * Math.sin(s),
		]);
	}
	for (let i = 0; i < 90; i++) {
		const s = w.rng.float(0, Math.PI * 2);
		const t = w.rng.pick(TIERS);
		const k = 0.93 - w.rng.float(0, 0.04);
		D.place(w.rng.pick(folk), [
			t.x + t.rx * k * Math.cos(s),
			t.top + 1,
			CZ + t.rz * k * Math.sin(s),
		]);
	}

	// Гирлянды между башнями.
	const at = (x: number, y: number, z: number): Vec3 => [x, y, z];
	garland(w, at(b.x + 29, 174, CZ + 6), at(c.x + 12, 160, CZ + 7), 5, false);
	garland(w, at(b.x + 29, 158, CZ + 6), at(a.x + 42, 137, CZ + 14), 4, false);
	garland(w, at(b.x - 29, 157, CZ + 6), at(c.x - 12, 160, CZ + 7), 5, false);
	garland(w, at(b.x - 29, 150, CZ + 6), at(a.x - 42, 134, CZ + 15), 4, false);
	garland(w, at(a.x + 42, 130, CZ + 15), at(a.x + 14, 123, CZ + 33), 5, true);
	garland(w, at(a.x - 42, 127, CZ + 16), at(a.x - 12, 123, CZ + 33), 5, true);
	garland(w, at(a.x + 14, 123, CZ + 33), at(a.x - 12, 123, CZ + 33), 5, true);
	for (const x of [a.x + 14, a.x - 12])
		w.detail.box(w.detail.at([x, a.top, CZ + 33]), w.detail.at([x, 123.5, CZ + 33]), 'beam');

	// Под кромкой: фонари на цепях, верёвочные лестницы, корзины.
	for (let i = 0; i < 40; i++) {
		const s = (i / 40) * Math.PI * 2 + 0.04;
		const [x, z] = [CX + (SHELL.x + 3) * Math.cos(s), CZ + (SHELL.z + 2) * Math.sin(s)];
		if (Math.abs(Math.sin(s)) < 0.26 || (Math.cos(s) < -0.68 && Math.cos(s) > -0.97)) continue;
		const p = D.at([x, RIM - 1, z]);
		const len = w.rng.int(10, 34);
		D.box([p[0], p[1] - len, p[2]], [p[0], p[1], p[2]], 'beam');
		if (i % 4 === 1) {
			D.box([p[0] - 5, p[1] - len - 7, p[2] - 5], [p[0] + 5, p[1] - len, p[2] + 5], 'basket');
			D.box(
				[p[0] - 4, p[1] - len, p[2] - 4],
				[p[0] + 4, p[1] - len + 1, p[2] + 4],
				w.rng.pick(['flagRed', 'flagGold', 'glaze']),
			);
		} else {
			D.box([p[0] - 2, p[1] - len - 6, p[2] - 2], [p[0] + 2, p[1] - len - 1, p[2] + 2], 'lit');
			D.box([p[0] - 3, p[1] - len, p[2] - 3], [p[0] + 3, p[1] - len, p[2] + 3], 'brass');
		}
	}
	spring(w);
}
