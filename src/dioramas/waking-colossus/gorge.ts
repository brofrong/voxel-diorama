import { type Field, sdf, type Vec3, type WorldBuilder } from '#sdk';

import { cloudy, PALM } from './colossus.ts';

interface Crag {
	x: number;
	z: number;
	r: number;
	top: number;
	/** Насколько вершина скруглена к краям. */
	dome?: number;
}

/** Утёсы ущелья: левый ближний — лагерь и начало моста, на среднем держится рука. */
export const CAMP: Crag = { x: 18, z: 194, r: 29, top: 82 };
const LEDGE: Crag = { x: 37, z: 92, r: 29, top: 112 };
export const RUIN: Crag = { x: 217, z: 188, r: 25, top: 56 };
const CRAGS: Crag[] = [
	CAMP,
	LEDGE,
	RUIN,
	{ x: 34, z: 36, r: 27, top: 168, dome: 9 },
	{ x: 228, z: 112, r: 20, top: 108, dome: 5 },
	{ x: 226, z: 30, r: 25, top: 172, dome: 9 },
	{ x: 142, z: 12, r: 40, top: 62, dome: 10 },
	{ x: 74, z: 10, r: 24, top: 96, dome: 8 },
	{ x: 190, z: 12, r: 20, top: 74, dome: 8 },
];

function cragField(w: WorldBuilder, c: Crag): Field {
	return (x, y, z) => {
		const low = Math.max(0, 1 - y / c.top);
		const ribs =
			(w.noise.fbm(x / 10 + y / 60, z / 10 - y / 80, 3) - 0.5) * 11 +
			(w.noise.fbm(x / 28 + 50, z / 28 + y / 40, 2) - 0.5) * 13;
		// Полки: каждые ~24 вокселя стена отступает — на них растёт зелень.
		const shelf = 2.6 * Math.abs((((y + 9 * w.noise.value(x / 30, z / 30)) / 24) % 1) - 0.5) * 2;
		const r = c.r * (1 + 0.22 * low * low) + ribs * Math.min(1, 0.35 + low * 1.6) - shelf;
		const d = Math.hypot(x - c.x, z - c.z);
		return Math.max(d - r, y - c.top + (c.dome ?? 2) * (d / c.r) ** 2);
	};
}

export function raiseGorge(w: WorldBuilder): void {
	for (const c of CRAGS) {
		const reach = c.r * 1.22 + 14;
		const field = cragField(w, c);
		w.sdf(
			[Math.max(0, c.x - reach), 0, Math.max(0, c.z - reach)],
			[Math.min(255, c.x + reach), c.top + 1, Math.min(223, c.z + reach)],
			field,
			(depth, [x, y, z]) => {
				// Колосс важнее скалы: его камень не перекрываем.
				if (w.get([x, y, z]) !== null) return null;
				if (depth > 3) return 'rock';
				const n = cloudy(w, x, y, z, 10);
				const up = (field(x + 0.5, y + 2, z + 0.5) - field(x + 0.5, y - 1, z + 0.5)) / 3;
				const fine = w.noise.value(x / 1.6 + y * 0.7, z / 1.6 + y * 0.4);
				if (up > 0.42 + (n - 0.5) * 1.3)
					return fine > 0.64 ? 'mossLight' : fine < 0.32 ? 'mossDark' : 'moss';
				const band = (((y + 8 * n) % 17) + 17) % 17;
				return band < 2.5 || n < 0.36 ? 'rockDark' : band < 4.5 || n > 0.66 ? 'rockLight' : 'rock';
			},
		);
	}
}

/** Река на дне и клубы тумана: дна не видно, ущелье кажется бездонным. */
export function river(w: WorldBuilder): void {
	for (let x = 0; x < 256; x++) {
		for (let z = 60; z < 224; z++) {
			const d = Math.abs(x - 140 + 18 * Math.sin(z / 40)) - 66 + 8 * w.noise.fbm(x / 9, z / 9, 2);
			if (d > 0 || w.get([x, 3, z]) !== null) continue;
			const n = w.noise.fbm(x / 5, z / 14, 2);
			w.box([x, 0, z], [x, 3, z], n > 0.6 ? 'foam' : n > 0.5 ? 'fallsLight' : 'fallsDark');
		}
	}
	for (let i = 0; i < 120; i++) {
		const [x, z] = [w.rng.float(46, 214), w.rng.float(62, 206)];
		const r = w.rng.float(7, 17);
		// К колоссу туман поднимается выше, к зрителю стелется.
		fogPuff(w, [x, w.rng.float(4, 40 - Math.max(0, z - 90) * 0.17), z], r);
	}
}

/** Клуб тумана: тёплая макушка, голубое брюхо. */
function fogPuff(w: WorldBuilder, [x, y, z]: Vec3, r: number): void {
	const ry = r * 0.42;
	w.sdf(
		[x - r - 2, Math.max(0, y - ry - 2), z - r - 2],
		[x + r + 2, y + ry + 2, z + r + 2],
		sdf.rough(sdf.ellipsoid([x, y, z], [r, ry, r * 0.8]), 1.8, 6, w.rng.int(1, 9999)),
		(_, p) => {
			if (w.get(p)?.startsWith('fall') || w.get(p) === 'foam') return null;
			const k = (p[1] - y) / ry + w.rng.float(-0.25, 0.25);
			return k > 0.62 ? 'fogbank' : k > 0 ? 'fogShade' : 'fogLow';
		},
	);
}

/**
 * Водопад к зрителю. Со скалы (`brook`) начинается ручьём на вершине: русло идёт по поверхности
 * до обрыва. Дальше струя скользит по камню, книзу расширяется и рвётся на пряди.
 */
export function cascade(
	w: WorldBuilder,
	o: {
		x: number;
		z: number;
		width: number;
		top: number;
		name: string;
		brook?: boolean;
		spill?: number;
		stop?: boolean;
		splash?: number;
	},
): void {
	const foot = 3;
	let front = o.z;
	// Струя с кромки: ищем самый передний камень на высоте spill, вся вода падает с одной линии.
	let lip = 0;
	if (o.spill !== undefined)
		for (let dx = 0; dx < o.width; dx++) {
			let z = 188;
			while (z > o.z && w.get([o.x + dx, o.spill, z]) === null) z--;
			lip = Math.max(lip, z + 1);
		}
	const tone = (dx: number, y: number): string => {
		const n = w.noise.value((o.x + dx) * 1.37 + o.z, y / 30 + dx * 5.1);
		return n > 0.72 ? 'foam' : n > 0.5 ? 'fallsLight' : n > 0.25 ? 'falls' : 'fallsDark';
	};
	for (let dx = -3; dx <= o.width + 2; dx++) {
		const outside = Math.max(0, -dx, dx - o.width + 1);
		let z = o.z;
		let top = o.top;
		if (lip > 0) {
			// Русло прорезано в камне и доходит до самой кромки.
			for (; outside === 0 && z < lip; z++) {
				w.clear([o.x + dx, top + 1, z], [o.x + dx, top + 8, z]);
				w.set([o.x + dx, top, z], w.rng.chance(0.3) ? 'fallsLight' : 'falls');
				if (w.get([o.x + dx, top - 1, z]) === null) w.set([o.x + dx, top - 1, z], 'stoneDark');
			}
			z = lip;
		} else if (o.brook) {
			if (outside > 0) continue;
			// Русло по вершине, пока склон не станет обрывом.
			for (top = w.heightAt(o.x + dx, z); z < 222; z++) {
				const h = w.heightAt(o.x + dx, z + 1);
				w.set([o.x + dx, top, z], w.rng.chance(0.25) ? 'fallsLight' : 'falls');
				// Ступень русла: вода закрывает и её переднюю грань.
				if (top - h > 4) break;
				for (let y = h + 1; y < top; y++) w.set([o.x + dx, y, z], tone(dx, y));
				top = h;
			}
		}
		// Каждая прядь кончается на своей высоте, крайние — раньше и живут только внизу.
		const gap = w.rng.float(0.35, 0.95);
		for (let y = top; y >= foot; y--) {
			const before = z;
			while (z < 222 && w.get([o.x + dx, y, z]) !== null) z++;
			// Упёрлась в уступ ниже — там и кончается, а не вылезает посреди скалы.
			if (o.stop && z - before > 8) break;
			const fall = (top - y) / (top - foot);
			if (outside > fall * 3.6 + 1.2 * (w.noise.value(dx * 3.3, y / 6) - 0.5)) continue;
			const ragged = w.noise.value((o.x + dx) * 1.7 + 9, y / 8);
			if (ragged < 0.3 * fall + (fall > gap ? 0.16 : -0.06)) continue;
			for (let k = before; k <= z; k++) {
				const foamy = (outside > 0 && w.rng.chance(0.5)) || y < 14 + w.rng.int(0, 8);
				w.set([o.x + dx, y, k], foamy ? 'foam' : tone(dx, y));
			}
		}
		front = Math.max(front, z);
	}
	// Брызги у подножия.
	for (let i = 0; i < (o.splash ? 34 : 12); i++)
		w.blob(
			[
				o.x + w.rng.float(-9, o.width + 9),
				w.rng.float(6, o.splash ?? 20),
				front + w.rng.float(-4, 6),
			],
			w.rng.float(2, 5.5),
			'spray',
			{ roughness: 0.5, scale: 3 },
		);
	w.anchor(`${o.name}Top`, [o.x + o.width / 2, o.top, front + 1]);
	w.anchor(`${o.name}Foot`, [o.x + o.width / 2, 12, front + 3]);
}

/** Облако листвы: светлая макушка, тёмное брюхо, рваный край. */
export function leafCloud(
	w: WorldBuilder,
	[x, y, z]: Vec3,
	[rx, ry, rz]: Vec3,
	tones: readonly string[] = ['leafDark', 'leaf', 'leafLight', 'leafSun'],
): void {
	const body = sdf.rough(sdf.ellipsoid([x, y, z], [rx, ry, rz]), 2.1, 5, w.rng.int(1, 9999));
	w.sdf(
		[x - rx - 3, y - ry - 3, z - rz - 3],
		[x + rx + 3, y + ry + 3, z + rz + 3],
		body,
		(depth, p) => {
			if (depth < 1.2 && w.rng.chance(0.14)) return null;
			const k =
				(p[1] - y) / ry + 1.5 * (cloudy(w, p[0], p[1], p[2], 6) - 0.5) + w.rng.float(-0.35, 0.35);
			return tones[k < -0.35 ? 0 : k < 0.3 ? 1 : k < 0.85 ? 2 : 3];
		},
	);
}

/** Дерево джунглей: досковидные корни, высокий ствол, зонтик из облаков листвы, лианы. */
export function jungleTree(
	w: WorldBuilder,
	[x, y, z]: Vec3,
	o: { height: number; spread: number; radius: number; lean?: [number, number]; vines?: number },
): void {
	const [lx, lz] = o.lean ?? [w.rng.float(-4, 4), w.rng.float(-4, 4)];
	const top: Vec3 = [x + lx, y + o.height, z + lz];
	const mid: Vec3 = [x + lx * 0.2 + w.rng.float(-1.5, 1.5), y + o.height * 0.5, z + lz * 0.2];
	w.curve([[x, y - 3, z], mid, top], 'bark', { radius: o.radius, endRadius: o.radius * 0.6 });
	for (let i = 0; i < 5; i++) {
		const a = (i / 5) * Math.PI * 2 + w.rng.float(-0.4, 0.4);
		const r = o.radius * 2.6;
		w.curve(
			[
				[x, y + o.radius * 3, z],
				[x + Math.cos(a) * r * 0.6, y + o.radius, z + Math.sin(a) * r * 0.6],
				[x + Math.cos(a) * r, y - 2, z + Math.sin(a) * r],
			],
			'barkLight',
			{ radius: o.radius * 0.5, endRadius: 0.8 },
		);
	}
	const count = Math.max(4, Math.round(o.spread / 2.6));
	const s = o.spread;
	const crowns: Vec3[] = [[top[0], top[1] + s * 0.2, top[2]]];
	for (let i = 0; i < count; i++) {
		const a = (i / count) * Math.PI * 2 + w.rng.float(-0.4, 0.4);
		const d = s * w.rng.float(0.5, 0.85);
		crowns.push([
			top[0] + Math.cos(a) * d,
			top[1] - s * 0.05 + w.rng.float(-0.15, 0.2) * s,
			top[2] + Math.sin(a) * d,
		]);
	}
	for (const [i, c] of crowns.entries()) {
		w.curve(
			[
				[mid[0], y + o.height * 0.72, mid[2]],
				[c[0], c[1] - 1, c[2]],
			],
			'bark',
			{
				radius: o.radius * 0.45,
				endRadius: 0.6,
			},
		);
		const r = s * (i === 0 ? 0.52 : w.rng.float(0.32, 0.46));
		leafCloud(w, c, [r, r * 0.52, r]);
	}
	for (let i = 0; i < (o.vines ?? 6); i++) {
		const c = w.rng.pick(crowns);
		const [vx, vz] = [
			Math.round(c[0] + w.rng.float(-0.3, 0.3) * s),
			Math.round(c[2] + w.rng.float(-0.3, 0.3) * s),
		];
		const length = w.rng.int(8, Math.round(o.height * 0.7));
		let start = Math.round(c[1]);
		while (start > 0 && w.get([vx, start, vz]) !== null) start--;
		for (let k = 0; k < length && w.get([vx, start - k, vz]) === null; k++) {
			w.set([vx, start - k, vz], k % 5 === 4 ? 'mossLight' : 'leaf');
			if (k % 3 === 1) w.set([vx + (k % 2 ? 1 : -1), start - k, vz], 'leafLight');
		}
	}
}

/** Пальма мелкими вокселями: перистые вайи дугой. */
export function palm(w: WorldBuilder, base: Vec3, height: number, size: number): void {
	const d = w.detail;
	const lean: Vec3 = [w.rng.float(-4, 4), 0, w.rng.float(-2, 4)];
	const top: Vec3 = [base[0] + lean[0], base[1] + height, base[2] + lean[2]];
	d.curve(
		[
			d.at(base),
			d.at([base[0] + lean[0] * 0.25, base[1] + height * 0.55, base[2] + lean[2] * 0.25]),
			d.at(top),
		],
		'barkLight',
		{ radius: 2.8, endRadius: 1.8 },
	);
	fronds(w, top, size, 11);
}

/** Розетка вай: пальмовая крона или папоротник (height ~ 0). */
export function fronds(w: WorldBuilder, top: Vec3, size: number, count: number): void {
	const d = w.detail;
	const start = w.rng.float(0, Math.PI * 2);
	for (let i = 0; i < count; i++) {
		const a = start + (i / count) * Math.PI * 2 + w.rng.float(-0.2, 0.2);
		const reach = size * w.rng.float(0.8, 1.1);
		const lift = size * w.rng.float(0.25, 0.6);
		const [c, s] = [Math.cos(a), Math.sin(a)];
		const steps = Math.round(reach * 4);
		const leaf = w.rng.pick(['leaf', 'leafLight', 'leafLight', 'leafSun']);
		for (let k = 0; k <= steps; k++) {
			const t = k / steps;
			const p: Vec3 = d.at([
				top[0] + c * reach * t,
				top[1] + lift * 4 * t * (1 - t) * 0.9 - reach * 0.55 * t ** 2.2,
				top[2] + s * reach * t,
			]);
			d.sphere(p, 0.7, 'leafDark');
			if (k % 2 === 1) continue;
			const half = size * 1.25 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.1)) ** 0.7;
			for (const side of [-1, 1]) {
				d.line(
					p,
					[
						p[0] - s * side * half + c * half * 0.5,
						p[1] - half * 0.55,
						p[2] + c * side * half + s * half * 0.5,
					],
					leaf,
				);
			}
		}
	}
}

/** Верёвочный мост: от лагеря к кончикам пальцев. t — доля пути, side — поперёк. */
const FROM: Vec3 = [42, 82.5, 190];
const TO: Vec3 = [PALM.x - 55, 65.5, PALM.z + 9];
const SAG = 7;
export function bridgeAt(t: number, side = 0, lift = 0): Vec3 {
	const [dx, dz] = [TO[0] - FROM[0], TO[2] - FROM[2]];
	const n = Math.hypot(dx, dz);
	return [
		FROM[0] + dx * t - (dz / n) * side,
		FROM[1] + (TO[1] - FROM[1]) * t - SAG * 4 * t * (1 - t) + lift,
		FROM[2] + dz * t + (dx / n) * side,
	];
}
/** Куда смотрит идущий по мосту. */
export const BRIDGE_YAW = Math.atan2(TO[0] - FROM[0], TO[2] - FROM[2]);

export function ropeBridge(w: WorldBuilder): void {
	const d = w.detail;
	const length = Math.hypot(TO[0] - FROM[0], TO[1] - FROM[1], TO[2] - FROM[2]) * 1.05;
	const planks = Math.round(length / 1.25);
	for (let i = 0; i <= planks; i++) {
		if (i > 3 && w.rng.chance(0.09)) continue;
		const t = i / planks;
		const tilt = w.rng.float(-0.25, 0.25);
		const m = w.rng.pick(['plank', 'plank', 'plankLight', 'plankDark']);
		for (const o of [-0.35, -0.1, 0.15, 0.4]) {
			const at = t + o / length;
			d.line(d.at(bridgeAt(at, -2.3 + tilt)), d.at(bridgeAt(at, 2.3 + tilt)), m);
		}
	}
	for (const side of [-2.5, 2.5]) {
		const steps = Math.round(length * 6);
		for (let i = 0; i <= steps; i++) {
			const t = i / steps;
			d.sphere(d.at(bridgeAt(t, side, -0.2)), 1, 'rope');
			d.sphere(d.at(bridgeAt(t, side * 1.12, 3 - 0.5 * Math.sin(t * Math.PI))), 0.9, 'rope');
		}
		for (let i = 1; i < 20; i++) {
			const t = i / 20;
			d.line(d.at(bridgeAt(t, side)), d.at(bridgeAt(t, side * 1.12, 2.8)), 'ropeDark');
		}
		// Столбы у лагеря.
		const post = bridgeAt(-0.01, side * 1.15);
		d.box(
			d.at([post[0] - 0.4, post[1] - 3, post[2] - 0.4]),
			d.at([post[0] + 0.4, post[1] + 5, post[2] + 0.4]),
			'plankDark',
		);
	}
	// Верёвки обмотаны вокруг кончиков пальцев.
	for (const [fz, fx, fy] of [
		[PALM.z + 15.6, PALM.x - 57, 62],
		[PALM.z + 5.2, PALM.x - 58, 62],
	]) {
		for (let ring = 0; ring < 3; ring++) {
			for (let a = 0; a < 64; a++) {
				const k = (a / 64) * Math.PI * 2;
				d.sphere(
					d.at([
						fx + 1.5 - ring * 1.1 + Math.cos(k) * 1.1,
						fy + Math.cos(k) * 4.7,
						fz + Math.sin(k) * 4.8,
					]),
					1,
					'rope',
				);
			}
		}
	}
}

/** Лагерь экспедиции: палатка, ящики, знамя, фонари на шестах. */
export function camp(w: WorldBuilder): void {
	const d = w.detail;
	const ground = (x: number, z: number): number => w.heightAt(x, z) + 1;
	const [tx, tz] = [24, 200];
	w.box([tx - 9, 79, tz - 9], [tx + 18, 82, tz + 9], 'rock');
	for (let x = tx - 9; x <= tx + 18; x++)
		for (let z = tz - 9; z <= tz + 9; z++) {
			w.clear([x, 83, z], [x, 92, z]);
			w.set([x, 82, z], w.noise.value(x / 3, z / 3) > 0.45 ? 'path' : 'moss');
		}
	// Палатка: двускатная, вход к зрителю.
	const y = 83 * 4;
	for (let k = 0; k < 40; k++) {
		const half = Math.round(18 * (1 - k / 40)) + 1;
		for (const s of [-1, 1])
			d.box(
				[tx * 4 + s * half - 1, y + k * 0.62, tz * 4 - 18],
				[tx * 4 + s * half, y + k * 0.62, tz * 4 + 18],
				k % 9 < 2 ? 'canvasDark' : 'canvas',
			);
		if (k < 38)
			d.box(
				[tx * 4 - half + 1, y + k * 0.62, tz * 4 - 17],
				[tx * 4 + half - 2, y + k * 0.62, tz * 4 - 16],
				'canvasDark',
			);
	}
	d.box([tx * 4 - 6, y, tz * 4 - 4], [tx * 4 + 5, y + 5, tz * 4 + 2], 'lamp');
	for (const [x, z, s] of [
		[34, 204, 9],
		[36.5, 201.5, 7],
		[34.4, 204, 6],
	]) {
		const by = x === 34.4 ? y + 9 : y;
		d.box([x * 4 - s / 2, by, z * 4 - s / 2], [x * 4 + s / 2, by + s, z * 4 + s / 2], 'plank');
		d.box(
			[x * 4 - s / 2, by + s / 2, z * 4 - s / 2],
			[x * 4 + s / 2, by + s / 2, z * 4 + s / 2],
			'plankDark',
		);
	}
	// Фонари на шестах вдоль тропы к мосту.
	for (const [i, [x, z]] of (
		[
			[40, 196],
			[32, 188],
		] as const
	).entries()) {
		const g = ground(x, z);
		d.box(d.at([x, g - 1, z]), [x * 4 + 1, (g + 7) * 4, z * 4 + 1], 'plankDark');
		d.box([x * 4, (g + 7) * 4, z * 4], [x * 4 + 5, (g + 7) * 4 + 1, z * 4 + 1], 'plankDark');
		d.box([x * 4 + 3, (g + 5) * 4 + 1, z * 4 - 1], [x * 4 + 6, (g + 6) * 4 + 2, z * 4 + 2], 'lamp');
		w.anchor(`post${i}`, [x + 1.2, g + 6, z]);
	}
}

/** Храм в ладони: ступенчатый прасат из мелких вокселей с позолотой и огнём внутри. */
export function temple(w: WorldBuilder): void {
	const d = w.detail;
	// Пруд в чаше ладони и островок под храмом.
	for (let x = PALM.x - 26; x <= PALM.x + 14; x++) {
		for (let z = PALM.z - 18; z <= PALM.z + 16; z++) {
			const k = Math.hypot((x - PALM.x + 6) / 20, (z - PALM.z + 1) / 15.5);
			if (k > 1) continue;
			for (let y = 56; y <= 60; y++)
				if (w.get([x, y, z]) === null) w.set([x, y, z], w.rng.chance(0.2) ? 'fallsLight' : 'falls');
		}
	}
	const at: Vec3 = [PALM.x - 3, 63, PALM.z - 3];
	w.sdf(
		[at[0] - 13, 54, at[2] - 12],
		[at[0] + 13, 64, at[2] + 12],
		sdf.rough(sdf.ellipsoid([at[0], 57, at[2]], [12.5, 7, 11]), 0.8, 4),
		(_, p) => (p[1] > 60 ? w.rng.pick(['moss', 'mossLight', 'moss']) : 'rock'),
	);
	const [cx, by, cz] = [at[0] * 4 + 2, 64 * 4, at[2] * 4 + 2];
	const square = (half: number, y: number, h: number, m: string): void =>
		d.box([cx - half, y, cz - half], [cx + half, y + h - 1, cz + half], m);
	let y = by - 3;
	for (const [half, h] of [
		[34, 5],
		[29, 4],
		[25, 4],
	]) {
		square(half, y, h, 'sand');
		square(half + 1, y + h - 1, 1, 'sandLight');
		y += h;
	}
	// Лестница к зрителю.
	for (let i = 0; i < 14; i++)
		d.box([cx - 5, by - 3, cz + 24 + i], [cx + 5, y - 1 - i, cz + 24 + i], 'sandLight');
	// Святилище с четырьмя портиками.
	const body = 17;
	square(body, y, 22, 'sand');
	for (const [dx, dz] of [
		[0, 1],
		[1, 0],
		[-1, 0],
		[0, -1],
	]) {
		const c: Vec3 = [cx + dx * (body + 2), y, cz + dz * (body + 2)];
		const wide: Vec3 = [dx === 0 ? 8 : 4, 0, dz === 0 ? 8 : 4];
		d.box(
			[c[0] - wide[0], y, c[2] - wide[2]],
			[c[0] + wide[0], y + 17, c[2] + wide[2]],
			'sandLight',
		);
		// Фронтон-пламя и горящий проём.
		for (let k = 0; k < 9; k++) {
			const half = 8 - k * 0.9;
			d.box(
				[c[0] - (dx === 0 ? half : 4), y + 18 + k, c[2] - (dz === 0 ? half : 4)],
				[c[0] + (dx === 0 ? half : 4), y + 18 + k, c[2] + (dz === 0 ? half : 4)],
				k % 3 === 0 ? 'gold' : 'sand',
			);
		}
		d.box(
			[c[0] - (dx === 0 ? 4 : 5), y, c[2] - (dz === 0 ? 4 : 5)],
			[c[0] + (dx === 0 ? 4 : 5), y + 12, c[2] + (dz === 0 ? 4 : 5)],
			'lamp',
		);
	}
	y += 22;
	// Ярусы башни: карниз, тело, угловые пламена, выгнутый силуэт.
	for (let i = 0; i < 7; i++) {
		const half = Math.round(18 * (1 - (i / 7.6) ** 1.8));
		square(half + 2, y, 2, 'gold');
		square(half, y + 2, 9 - Math.floor(i / 2), i % 2 ? 'sandLight' : 'sand');
		for (const [sx, sz] of [
			[-1, -1],
			[1, -1],
			[-1, 1],
			[1, 1],
			[0, 1],
			[0, -1],
			[1, 0],
			[-1, 0],
		])
			d.cone(
				[cx + sx * (half + 1), y + 2, cz + sz * (half + 1)],
				2.4,
				7,
				sx * sz === 0 ? 'gold' : 'sandLight',
			);
		y += 11 - Math.floor(i / 2);
	}
	d.sphere([cx, y + 1, cz], 5, 'gold');
	d.cone([cx, y + 4, cz], 3, 16, 'gold');
	w.anchor('shrine', [at[0] + 0.5, 70, at[2] + 9]);
	palm(w, [at[0] - 14, 60, at[2] + 2], 9, 5);
	palm(w, [at[0] + 12, 61, at[2] + 6], 11, 5.5);
	palm(w, [at[0] + 13, 61, at[2] - 6], 13, 6);
}

/** Руины на правом утёсе: ворота-башня в корнях. */
export function ruins(w: WorldBuilder): void {
	const [x, z] = [205, 196];
	const y = RUIN.top;
	const block = (a: Vec3, b: Vec3): void => {
		for (let i = a[0]; i <= b[0]; i++)
			for (let j = a[1]; j <= b[1]; j++)
				for (let k = a[2]; k <= b[2]; k++) {
					const seam = j % 4 === 0 || (i + k + (Math.floor(j / 4) % 2) * 3) % 6 === 0;
					w.set(
						[i, j, k],
						seam && w.rng.chance(0.75)
							? 'stoneSeam'
							: w.rng.chance(0.25)
								? 'stone'
								: w.rng.chance(0.5)
									? 'stoneDark'
									: 'stoneGreen',
					);
				}
	};
	block([x - 10, y - 4, z - 5], [x - 5, y + 20, z + 5]);
	block([x + 5, y - 4, z - 5], [x + 10, y + 16, z + 5]);
	block([x - 10, y + 15, z - 4], [x + 6, y + 21, z + 5]);
	for (let i = 0; i < 5; i++)
		block([x - 8 + i * 1.5, y + 22 + i * 3, z - 3], [x + 4 - i * 1.5, y + 24 + i * 3, z + 3]);
	// Проём: ступенчатая арка, глухая стена с плющом в глубине.
	block([x + 5, y + 15, z - 5], [x + 10, y + 21, z + 5]);
	w.box([x - 5, y - 2, z - 5], [x + 5, y + 15, z - 4], 'stoneSeam');
	w.box([x - 5, y + 13, z - 3], [x - 3, y + 14, z + 4], 'stoneDark');
	w.box([x + 3, y + 13, z - 3], [x + 5, y + 14, z + 4], 'stoneDark');
	for (let i = -4; i <= 4; i++)
		for (let j = 0; j < 13; j++)
			if (w.noise.fbm(i / 3 + 7, j / 5, 2) > 0.52)
				w.set([x + i, y + j, z - 3], w.rng.chance(0.4) ? 'moss' : 'mossDark');
	// Резной карниз мелкими вокселями: зубцы и золотые розетки.
	const d = w.detail;
	const front = (z + 6) * 4;
	d.box(
		[(x - 11) * 4, (y + 16) * 4, front],
		[(x + 11) * 4, (y + 16) * 4 + 2, front + 3],
		'stoneLight',
	);
	d.box(
		[(x - 11) * 4, (y + 20) * 4, front],
		[(x + 11) * 4, (y + 20) * 4 + 2, front + 3],
		'stoneLight',
	);
	for (let i = 0; i < 11; i++) {
		const cx = (x - 10 + i * 2) * 4 + 2;
		d.sphere([cx, (y + 18) * 4 + 2, front], 2.6, i % 2 ? 'goldDark' : 'gold');
		d.box([cx - 1, (y + 15) * 4 + 1, front], [cx + 1, (y + 16) * 4, front + 2], 'stoneLight');
	}
	w.moss('moss', {
		on: ['stoneDark', 'stoneGreen', 'stone'],
		area: [x - 11, z - 6, x + 11, z + 5],
		amount: 0.3,
		scale: 4,
	});
}

/** Свисающие лианы мелкими вокселями: тонкий стебель и листья парами. */
export function trails(
	w: WorldBuilder,
	o: {
		from: readonly string[];
		area: [number, number, number, number];
		y: [number, number];
		count: number;
		length: [number, number];
	},
): void {
	const d = w.detail;
	const from = new Set(o.from);
	let placed = 0;
	for (let i = 0; i < o.count * 60 && placed < o.count; i++) {
		const x = w.rng.int(o.area[0], o.area[2]);
		const z = w.rng.int(o.area[1], o.area[3]);
		let y = w.rng.int(o.y[0], o.y[1]);
		if (w.get([x, y, z]) !== null) continue;
		while (y < o.y[1] && w.get([x, y + 1, z]) === null) y++;
		if (y >= o.y[1] || !from.has(w.get([x, y + 1, z]) ?? '')) continue;
		placed++;
		let length = w.rng.int(o.length[0], o.length[1]);
		for (let k = 1; k < length; k++) if (w.get([x, y - k, z]) !== null) length = k;
		const [bx, bz, phase] = [x * 4 + 1, z * 4 + 2, w.rng.float(0, 6)];
		const leaf = w.rng.pick(['leaf', 'leafLight', 'lichenLight', 'leaf']);
		for (let k = 0; k < length * 4; k++) {
			const px = bx + Math.round(1.3 * Math.sin(k / 9 + phase));
			d.box([px, y * 4 + 3 - k, bz], [px + 1, y * 4 + 3 - k, bz], 'leafDark');
			if (k % 4 !== 2) continue;
			const s = (k / 4) % 2 < 1 ? -1 : 1;
			const reach = 1 + Math.round(2.2 * (1 - k / (length * 4)));
			d.box([px + s, y * 4 + 2 - k, bz], [px + s * (1 + reach), y * 4 + 3 - k, bz + 1], leaf);
		}
	}
}
