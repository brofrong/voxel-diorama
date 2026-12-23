import { model, sdf, type Vec3, type WorldBuilder } from '#sdk';

import { HEART, honeyTone } from './flower.ts';
import { clamp, honeycomb, lerp, lot } from './shapes.ts';

type Profile = ReadonlyArray<readonly [r: number, y: number]>;

const radiusAt = (profile: Profile, h: number): number => {
	let i = 1;
	while (i < profile.length - 1 && h > profile[i][1]) i++;
	const [r0, y0] = profile[i - 1];
	const [r1, y1] = profile[i];
	const k = clamp((h - y0) / (y1 - y0));
	return lerp(r0, r1, k * k * (3 - 2 * k));
};

/** Чем залита ячейка: мёд светится насквозь, часть запечатана воском, часть пуста. */
function fill(w: WorldBuilder, i: number, j: number, salt: number, core = false): string {
	const n = lot(i, j, salt);
	if (n > 0.95) return 'waxCap';
	// Свет собирается пятнами: соседние ячейки похожи, башня не рябит.
	const k = w.noise.fbm(i / 2.6 + salt * 9, j / 3.4, 2) + (n - 0.5) * 0.22;
	const tone = (k > 0.57 ? 3 : k > 0.49 ? 2 : k > 0.39 ? 1 : 0) + (core ? 1 : 0);
	return ['cellDark', 'cellDim', 'cell', 'cellBright', 'cellBright'][tone];
}

/**
 * Башня из сот. Ячейки мельчают вместе с радиусом (сетка растянута по логарифму), поэтому
 * остаются правильными шестиугольниками до самого шпиля.
 */
function combTower(
	w: WorldBuilder,
	[x, y, z]: Vec3,
	profile: Profile,
	cells: number,
	salt: number,
): void {
	const height = profile[profile.length - 1][1];
	const decks = profile.filter(
		([r], i) => i > 0 && i < profile.length - 1 && r <= profile[i - 1][0] && r <= profile[i + 1][0],
	);
	const d = w.detail;
	const [ax, ay, az] = [x * 4 + 2, y * 4, z * 4 + 2];
	const full = Math.PI * 2;
	let v = salt * 0.37;
	for (let q = 0; q <= height * 4; q++) {
		const h = q / 4;
		const R = radiusAt(profile, h);
		const slope = (R - radiusAt(profile, h + 0.25)) * 4;
		v += ((Math.hypot(1, slope) / Math.max(1, R)) * (cells / full)) / 4;
		const pitch = (R * full) / cells;
		const ribbed = pitch < 2.1;
		// Восковая решётка — мелкими вокселями: стенки в две трети вокселя, глубина два.
		const turn = Math.max(8, Math.ceil(R * 4 * full * 1.25));
		for (let k = 0; k < turn; k++) {
			const angle = (k / turn) * full - Math.PI;
			const [sx, cz] = [Math.sin(angle), Math.cos(angle)];
			const u = (angle / full) * cells;
			if (ribbed) {
				const rib = Math.abs(u + v * 0.5 - Math.round(u + v * 0.5)) < 0.22;
				for (let t = 0; t < 5; t++) {
					const r = R * 4 - t + (rib ? 1.6 : 0);
					if (r > 0) d.set([ax + sx * r, ay + q, az + cz * r], rib ? 'spire' : 'spireShade');
				}
				continue;
			}
			const c = honeycomb(u, v);
			const thick = c.edge * pitch;
			if (thick > Math.min(0.85, pitch * 0.13)) continue;
			for (let t = 0; t < 6; t++) {
				const r = R * 4 - t;
				d.set([ax + sx * r, ay + q, az + cz * r], t < 2 ? 'waxLight' : t < 5 ? 'wax' : 'waxDark');
			}
		}
		// Подложка — обычными: дно ячеек, ярче к середине.
		if (q % 4 !== 2) continue;
		const inner = R - (ribbed ? 0.8 : 1.4);
		const reach = Math.ceil(R + 1);
		for (let dz = -reach; dz <= reach; dz++) {
			for (let dx = -reach; dx <= reach; dx++) {
				const r = Math.hypot(dx, dz);
				if (r > inner || r < inner - 3.5) continue;
				const p: Vec3 = [x + dx, y + Math.floor(h), z + dz];
				if (ribbed) {
					w.set(p, 'wax');
					continue;
				}
				const c = honeycomb((Math.atan2(dx, dz) / full) * cells, v);
				w.set(p, fill(w, ((c.i % cells) + cells) % cells, c.j, salt, c.edge * pitch > 2.6));
			}
		}
	}
	for (const [r, py] of decks) if (r > 5) gallery(w, [x, y + py - 1, z], r);
}

/** Галерея на перехвате башни: выступ, столбики с огоньками и перила. */
function gallery(w: WorldBuilder, [x, y, z]: Vec3, r: number): void {
	const d = w.detail;
	const [a, b, c] = [x * 4 + 2, y * 4, z * 4 + 2];
	const R = (r + 3.4) * 4;
	for (let dz = -R; dz <= R; dz++)
		for (let dx = -R; dx <= R; dx++) {
			const q = Math.hypot(dx, dz);
			if (q > R || q < R - 16) continue;
			d.box([a + dx, b - 2, c + dz], [a + dx, b + 2, c + dz], q > R - 2 ? 'spire' : 'waxDark');
			if (q > R - 2.4 && q < R - 0.6)
				d.box([a + dx, b + 11, c + dz], [a + dx, b + 12, c + dz], 'gold');
		}
	const posts = Math.round(R * 0.55);
	for (let i = 0; i < posts; i++) {
		const t = (i / posts) * Math.PI * 2;
		const [px, pz] = [a + Math.cos(t) * (R - 1.6), c + Math.sin(t) * (R - 1.6)];
		d.box([px, b + 3, pz], [px, b + 11, pz], 'gold');
		if (i % 5 === 0) {
			d.box([px - 1, b + 3, pz - 1], [px + 1, b + 14, pz + 1], 'waxDark');
			d.sphere([px, b + 17, pz], 2.6, 'altar');
		}
	}
}

/** Флажок на шпиле. */
function pennant(w: WorldBuilder, [x, y, z]: Vec3, cloth: string): void {
	const d = w.detail;
	const [a, b, c] = d.at([x + 0.5, y, z + 0.5]);
	d.box([a, b, c], [a, b + 34, c], 'gold');
	d.sphere([a, b + 36, c], 2.6, 'goldLight');
	for (let i = 1; i < 30; i++) {
		const half = 7 * (1 - i / 34);
		const wave = Math.sin(i * 0.3) * 2.4;
		d.box(
			[a + i, b + 24 - half + wave * 0.5, c + wave],
			[a + i, b + 24 + half + wave * 0.5, c + wave],
			cloth,
		);
	}
}

export const FACADE_Z = HEART[2] + 40;

/** Западный фасад: стрельчатый щит из мелких сот, портал и окно-роза. */
function facade(w: WorldBuilder): void {
	const d = w.detail;
	const [x, y] = HEART;
	const half = 23;
	const top = 78;
	const cx = x * 4;
	const y0 = (y - 1) * 4;
	const z1 = FACADE_Z * 4;
	// Контур: прямые стены, затем стрельчатая арка.
	const edge = (h: number): number => {
		if (h < 34) return half;
		const k = (h - 34) / (top - 34);
		return half * (1 - k ** 1.75) * (1 - 0.05 * Math.sin(k * 6.28));
	};
	const door = (h: number): number =>
		h < 20 ? 12 : h < 35 ? 12 * Math.sqrt(1 - ((h - 20) / 15) ** 1.7) : 0;
	for (let j = 0; j < top * 4; j++) {
		const h = j / 4;
		const e = edge(h);
		for (let i = -half * 4 - 4; i <= half * 4 + 4; i++) {
			const s = i / 4;
			const gap = e - Math.abs(s);
			if (gap < 0) continue;
			const X = cx + i;
			const Y = y0 + j;
			const frame = gap < 2.2 || (h > 34.5 && h < 36);
			const portal = door(h * 1);
			const outside = Math.abs(s) - portal;
			// Роза: шестиугольник из шестиугольных стёкол.
			const [rs, rh] = [Math.abs(s), Math.abs(h - 49)];
			const rose = 10.5 - Math.max(rh, rh / 2 + rs * 0.866);
			if (portal > 0 && outside < 0) {
				// Нутро портала: свет сгущается к полу.
				// Тёмный бархатный занавес в складках: на нём читается королева.
				const fold = Math.sin(s * 2.2) * 2;
				d.box([X, Y, z1 - 44], [X, Y, z1 - 38 + fold], fold > 0.6 ? 'velvet' : 'velvetDark');
				continue;
			}
			if (h < 37 && Math.abs(s) < 18) {
				// Архивольты: четыре уступа.
				const o = h < 20 ? outside : Math.hypot(s, (h - 20) * 0.8) - 12;
				if (o >= 0 && o < 5.2) {
					const step = Math.floor(o / 1.3);
					const depth = z1 - 22 + Math.max(0, step) * 7;
					const stud = step % 2 === 1 && Math.floor((h * 4) / 5) % 2 === 0;
					d.box(
						[X, Y, z1 - 40],
						[X, Y, depth + (stud ? 2 : 0)],
						stud ? 'goldLight' : step % 2 ? 'gold' : 'wax',
					);
					continue;
				}
			}
			if (frame) {
				d.box([X, Y, z1 - 34], [X, Y, z1 + 6], Math.floor(j / 6) % 3 === 0 ? 'goldLight' : 'gold');
				continue;
			}
			if (rose > -2.6 && h > 36) {
				if (rose < 0) {
					d.box([X, Y, z1 - 30], [X, Y, z1 + 5], rose > -1.3 ? 'gold' : 'waxLight');
					continue;
				}
				const c = honeycomb((h - 49) / 3.9, s / 3.9);
				if (c.edge * 3.9 < 0.32) {
					d.box([X, Y, z1 - 24], [X, Y, z1 - 6], 'gold');
					continue;
				}
				const ring = Math.max(Math.abs(rh), rh / 2 + rs * 0.866);
				const n = lot(c.i, c.j, 5);
				const glass =
					ring < 2.2
						? 'glassGold'
						: ring < 6
							? n < 0.5
								? 'glassRose'
								: 'glassPink'
							: n < 0.45
								? 'glassLilac'
								: n < 0.75
									? 'glassTeal'
									: 'glassGold';
				d.box([X, Y, z1 - 24], [X, Y, z1 - 12], glass);
				continue;
			}
			// Стена из мелких сот.
			const pitch = 5.4;
			const c = honeycomb(s / pitch, h / pitch);
			if (c.edge * pitch < 0.62) {
				const tone = w.noise.fbm(s / 5 + 40, h / 5, 2);
				d.box(
					[X, Y, z1 - 30],
					[X, Y, z1],
					tone > 0.56 ? 'waxLight' : tone < 0.42 ? 'waxDark' : 'wax',
				);
			} else d.box([X, Y, z1 - 30], [X, Y, z1 - 6], fill(w, c.i, c.j, 11));
		}
	}
	// Крабы по кромке щита.
	for (let h = 38; h < top - 3; h += 4.6) {
		for (const s of [-1, 1]) {
			const X = cx + s * (edge(h) * 4 + 2);
			d.sphere([X, y0 + h * 4, z1 - 6], 4.2, 'goldLight');
		}
	}
	d.sphere([cx, y0 + top * 4 + 4, z1 - 10], 7, 'goldLight');
	d.cone([cx, y0 + top * 4 + 8, z1 - 10], 4, 30, 'gold');
	// Тело нефа за щитом.
	w.box([x - half + 3, y - 2, HEART[2] + 14], [x + half - 3, y + 40, FACADE_Z - 11], 'waxDark');
	w.anchor('portal', [x, y + 14, FACADE_Z + 4]);
}

/** Медопад из водомёта на башне в чашу у её подножия. */
function fall(w: WorldBuilder, [x, y, z]: Vec3, to: number, half: number, name: string): void {
	for (let h = y; h >= to; h--) {
		for (let s = -half; s <= half; s++)
			for (let d = 0; d < 2; d++) {
				const p: Vec3 = [x + s, h, z + d];
				w.set(p, honeyTone(w, s * 0.8, h * 0.12, p));
			}
	}
	w.box([x - half - 1, y + 1, z - 4], [x + half + 1, y + 1, z + 1], 'gold');
	w.box([x - half - 1, y, z - 4], [x - half - 1, y + 2, z + 2], 'goldLight');
	w.box([x + half + 1, y, z - 4], [x + half + 1, y + 2, z + 2], 'goldLight');
	w.anchor(`${name}Top`, [x + 0.5, y, z + 2]);
	w.anchor(`${name}Foot`, [x + 0.5, to + 1, z + 3]);
}

export const TOP = 158;

export function cathedral(w: WorldBuilder): void {
	const [x, y, z] = HEART;
	const base = y - 2;
	// Большая башня-улей.
	combTower(
		w,
		[x, base, z],
		[
			[31, 0],
			[34, 16],
			[28, 38],
			[30, 52],
			[22.5, 74],
			[24, 86],
			[15, 106],
			[16, 115],
			[7, 132],
			[3, 146],
			[1, TOP],
		],
		24,
		1,
	);
	const flank: Array<[number, number, number, number, string]> = [
		[-36, 26, 84, 11.5, 'royal'],
		[36, 26, 84, 11.5, 'royal'],
		[-46, -4, 104, 12.5, 'rose'],
		[46, -4, 104, 12.5, 'rose'],
		[-26, -28, 128, 12, 'royal'],
		[27, -28, 128, 12, 'royal'],
	];
	flank.forEach(([dx, dz, h, r, cloth], i) => {
		combTower(
			w,
			[x + dx, base, z + dz],
			[
				[r + 1, 0],
				[r + 2, h * 0.12],
				[r - 1.5, h * 0.36],
				[r + 1, h * 0.5],
				[r * 0.62, h * 0.7],
				[r * 0.7, h * 0.76],
				[r * 0.25, h * 0.92],
				[0.8, h],
			],
			12,
			i + 2,
		);
		pennant(w, [x + dx, base + h, z + dz], cloth);
	});
	// Аркбутаны: двойные восковые дуги от малых башен к большой.
	for (const [dx, dz, h] of flank.slice(0, 4)) {
		for (const lift of [0, 16]) {
			const from: Vec3 = [x + dx * 0.88, base + h * 0.42 + lift * 0.7, z + dz * 0.8];
			const to: Vec3 = [x + dx * 0.44, base + h * 0.62 + lift, z + dz * 0.3];
			w.curve(
				[
					from,
					[lerp(from[0], to[0], 0.45), lerp(from[1], to[1], 0.75), lerp(from[2], to[2], 0.45)],
					to,
				],
				lift ? 'waxLight' : 'gold',
				{ radius: 1.5 },
			);
		}
	}
	facade(w);
	fall(w, [x - 36, base + 40, z + 38], y - 6, 2, 'fallL');
	fall(w, [x + 36, base + 40, z + 38], y - 6, 2, 'fallR');

	// Корона на вершине — в мелких вокселях.
	w.detail.place(crown, [x + 0.5, base + TOP - 11, z + 0.5]);

	// Помост королевы: шестиугольные ступени, из-под них бьёт река.
	for (let k = 0; k < 6; k++) {
		const r = 15.5 - k * 1.9;
		for (let dz = -16; dz <= 16; dz++)
			for (let dx = -16; dx <= 16; dx++) {
				const [a, b] = [Math.abs(dx), Math.abs(dz)];
				const hex = Math.max(a, a / 2 + b * 0.866);
				if (hex > r) continue;
				w.set(
					[x + dx, y - 1 + k, FACADE_Z + 6 + dz],
					hex > r - 1.2 ? 'goldLight' : k === 5 ? 'royalCloth' : 'waxLight',
				);
			}
	}
	w.anchor('throne', [x + 0.5, y + 5, FACADE_Z + 7]);
	stamens(w);
}

/** Тычинки вокруг площади — фонарные столбы с пыльниками. */
function stamens(w: WorldBuilder): void {
	const [x, y, z] = HEART;
	for (let i = 0; i < 44; i++) {
		const a = (i / 44) * Math.PI * 2 + w.rng.float(-0.04, 0.04);
		// Перед порталом столбов нет — там дорога.
		if (Math.cos(a) > 0.86) continue;
		const r = w.rng.float(53, 60);
		const h = w.rng.float(12, 26);
		const [s, c] = [Math.sin(a), Math.cos(a)];
		const bend = r + h * 0.4;
		const tip: Vec3 = [x + s * bend, y + h, z + c * bend];
		const d = w.detail;
		d.curve(
			[
				d.at([x + s * r, y - 3, z + c * r]),
				d.at([x + s * (r - 1), y + h * 0.55, z + c * (r - 1)]),
				d.at(tip),
			],
			'stalk',
			{ radius: 2.6, endRadius: 1.6 },
		);
		// Пыльник — вытянутая «фасолина» поперёк нити.
		const [tx, ty, tz] = d.at(tip);
		d.sdf(
			[tx - 14, ty - 10, tz - 14],
			[tx + 14, ty + 10, tz + 14],
			sdf.capsule([tx - c * 7, ty - 1, tz + s * 7], [tx + c * 7, ty + 2, tz - s * 7], 5, 5),
			(_, p) => ((p[0] * 3 + p[1] * 5 + p[2] * 7) % 11 < 3 ? 'antherLight' : 'anther'),
		);
	}
}

/** Королевская корона: зубцы, самоцветы, пурпурная подушка. */
const crown = model(
	{
		size: [96, 84, 96],
		palette: {
			rim: { color: '#f7ab16', emissive: 0.3, vary: 0.05 },
			bright: { color: '#ffd44e', emissive: 0.6 },
			gem: { color: '#ff3f86', emissive: 1.4 },
			sky: { color: '#4fd6e8', emissive: 1.2 },
			cushion: { color: '#7a35b8', vary: 0.06 },
		},
	},
	(m) => {
		const c = 48;
		m.sdf([0, 0, 0], [95, 54, 95], sdf.ellipsoid([c, 16, c], [32, 27, 32]), 'cushion');
		for (let k = 0; k < 960; k++) {
			const a = (k / 960) * Math.PI * 2;
			const tooth = Math.abs(((k / 120) % 1) - 0.5) * 2;
			const h = 18 + 28 * tooth ** 1.6;
			for (let y = 0; y < h; y++) {
				const r = 36 + y * 0.16;
				for (let t = 0; t < 4; t++)
					m.set(
						[c + Math.cos(a) * (r + t), y, c + Math.sin(a) * (r + t)],
						y < 4 || (y > 11 && y < 15) ? 'bright' : 'rim',
					);
			}
		}
		for (let k = 0; k < 8; k++) {
			const a = (k / 8) * Math.PI * 2;
			const at = (r: number, y: number): Vec3 => [c + Math.cos(a) * r, y, c + Math.sin(a) * r];
			m.sphere(at(43, 49), 4.2, 'bright');
			m.sphere(
				[c + Math.cos(a + 0.39) * 41, 8, c + Math.sin(a + 0.39) * 41],
				4,
				k % 2 ? 'gem' : 'sky',
			);
			m.curve([at(39, 18), at(35, 48), at(16, 65), [c, 65, c]], 'rim', { radius: 2.8 });
		}
		m.sphere([c, 73, c], 8, 'gem');
	},
);
