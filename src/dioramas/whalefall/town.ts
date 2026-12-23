import { type Field, type Model, model, type Rng, type Vec3, type WorldBuilder } from '#sdk';

import { branchCoral } from './corals.ts';
import { acrossOf, alongOf, at, HEART, onRib, RIBS, SKULL, snout } from './leviathan.ts';

const TAU = Math.PI * 2;

const SHELL = {
	cream: { color: '#e6d0ae', vary: 0.05 },
	creamDark: { color: '#c6a982', vary: 0.07 },
	coral: { color: '#f2664a', vary: 0.06 },
	coralDark: { color: '#c8432f', vary: 0.07 },
	blush: { color: '#f6a78e', vary: 0.05 },
	ochre: { color: '#e9a23b', vary: 0.07 },
	ochreDark: { color: '#bd7424', vary: 0.07 },
	jade: { color: '#3aa9bd', vary: 0.07 },
	jadeDark: { color: '#226f8c', vary: 0.07 },
	lit: { color: '#ffa634', emissive: 1.15 },
	door: { color: '#ffb04a', emissive: 0.6 },
	frame: { color: '#7a4632', vary: 0.06 },
};
type Tone = readonly [keyof typeof SHELL, keyof typeof SHELL];
const TONES: readonly Tone[] = [
	['cream', 'coral'],
	['cream', 'ochre'],
	['blush', 'coralDark'],
	['cream', 'jade'],
	['ochre', 'ochreDark'],
	['coral', 'cream'],
	['jade', 'cream'],
];

/** Башням — тёплые тона с полосой: зелёный с красным превратил бы их в ёлки. */
const SPIRE_TONES: readonly Tone[] = [
	['cream', 'ochre'],
	['cream', 'coral'],
	['blush', 'cream'],
	['ochre', 'cream'],
	['jade', 'cream'],
	['cream', 'jadeDark'],
];

/** Дверь-арка на фасаде −z и окошко над ней. */
function doorway(
	m: { box(a: Vec3, b: Vec3, k: string): void },
	x: number,
	z: number,
	h = 12,
): void {
	m.box([x - 5, 0, z - 1], [x + 5, h + 1, z + 3], 'frame');
	m.box([x - 3, h + 2, z - 1], [x + 3, h + 2, z + 3], 'frame');
	m.box([x - 3, 0, z - 1], [x + 3, h - 1, z + 3], 'door');
	m.box([x - 2, h, z - 1], [x + 2, h, z + 3], 'door');
}

/** Башня-рожок: раковина-турителла, виток за витком окна поднимаются к шпилю. */
function spire(rng: Rng, height: number, r: number, [main, band]: Tone): Model {
	const size = Math.ceil(r * 2 + 10);
	const c = size / 2;
	const pitch = rng.float(12, 15);
	const phase = rng.float(0, 1);
	return model({ size: [size, height + 8, size], palette: SHELL }, (m) => {
		const turn = (x: number, y: number, z: number): number => {
			const v = y / pitch + Math.atan2(z - c, x - c) / TAU + phase;
			return v - Math.floor(v);
		};
		const f: Field = (x, y, z) => {
			const k = Math.min(1, y / height);
			const body = r * (1 - k ** 1.7) ** 0.95;
			return Math.max(
				(Math.hypot(x - c, z - c) - body - 3 * Math.sin(Math.PI * turn(x, y, z)) * (1 - 0.6 * k)) *
					0.8,
				y - height,
			);
		};
		m.sdf([0, 0, 0], [size - 1, height + 7, size - 1], f, (_, [x, y, z]) => {
			const t = turn(x + 0.5, y + 0.5, z + 0.5);
			if (t < 0.12) return band;
			if (t > 0.36 && t < 0.7 && y > 12 && y < height * 0.8) {
				const a = (Math.atan2(z + 0.5 - c, x + 0.5 - c) / TAU + 1) * (y < height * 0.45 ? 9 : 6);
				if (a % 1 < 0.42 && Math.floor(a * 1.7 + y / pitch) % 3 !== 0) return 'lit';
			}
			return t > 0.8 ? 'creamDark' : main;
		});
		m.box([c - 1, height - 3, c - 1], [c, height + 4, c], band);
		doorway(m, Math.floor(c), Math.floor(c - r - 2));
	});
}

/** Дом-наутилус: стоит ребром, полосы бегут по завитку, в середине круглое окно. */
function nautilus(rng: Rng, R: number, [main, band]: Tone): Model {
	const [sx, sy, sz] = [Math.ceil(R * 2.5), Math.ceil(R * 2.2), Math.ceil(R * 1.15)];
	const [cx, cy, cz] = [R * 1.15, R * 1.02, sz / 2];
	const flip = rng.chance(0.5) ? -1 : 1;
	return model({ size: [sx, sy, sz], palette: SHELL }, (m) => {
		const balls: Array<[number, number, number]> = [];
		for (let a = 0; a < TAU * 1.7; a += 0.16) {
			const c = R * 0.58 * Math.exp(-0.2 * a);
			const angle = -0.5 + a;
			balls.push([cx + flip * Math.cos(angle) * c, cy + Math.sin(angle) * c, c * 0.72]);
		}
		const f: Field = (x, y, z) => {
			let d = Infinity;
			for (const [bx, by, r] of balls)
				d = Math.min(d, Math.hypot(x - bx, y - by, (z - cz) * 1.35) - r);
			return d;
		};
		m.sdf([0, 0, 0], [sx - 1, sy - 1, sz - 1], f, (_, [x, y, z]) => {
			const [dx, dy] = [(x + 0.5 - cx) * flip, y + 0.5 - cy];
			const [a, d] = [Math.atan2(dy, dx), Math.hypot(dx, dy)];
			if (d < R * 0.17) return Math.abs(z - cz) > R * 0.14 ? 'lit' : main;
			if (d < R * 0.24) return 'frame';
			const wave = Math.sin(a * 8 + d * 0.22);
			return wave > 0.35 && d > R * 0.36 ? band : d < R * 0.4 ? 'creamDark' : main;
		});
		// Цоколь и дверь под устьем раковины.
		m.box([cx - R * 0.6, 0, cz - R * 0.34], [cx + R * 0.6, 3, cz + R * 0.34], 'creamDark');
		doorway(m, Math.round(cx + flip * R * 0.34), Math.round(cz - R * 0.42), 10);
		for (const k of [-0.36, -0.05])
			m.box(
				[cx + flip * R * k - 1, 8, cz - R * 0.5],
				[cx + flip * R * k + 1, 11, cz + R * 0.5],
				'lit',
			);
	});
}

/** Дом-гребешок: веер раковины вместо фронтона, под ним лавка с навесом. */
function scallop(rng: Rng, R: number, [main, band]: Tone): Model {
	const [sx, sy, sz] = [R * 2 + 4, Math.ceil(R * 1.9) + 6, Math.ceil(R * 1.2) + 6];
	const c = sx / 2;
	const base = rng.int(10, 14);
	return model({ size: [sx, sy, sz], palette: SHELL }, (m) => {
		m.box(
			[c - R * 0.74, 0, 5],
			[c + R * 0.74, base + R * 0.5, sz - 4],
			main === 'cream' ? 'creamDark' : 'cream',
		);
		for (const [z0, z1, k] of [
			[2, 6, 1],
			[sz - 6, sz - 2, 0.86],
		]) {
			m.sdf(
				[0, base - 4, z0],
				[sx - 1, sy - 1, z1],
				(x, y) => {
					const [dx, dy] = [x - c, y - base + 2];
					const a = Math.atan2(dy, dx);
					return Math.hypot(dx, dy) - (R * k - 1.6 + 1.6 * Math.abs(Math.sin(a * 5.5)));
				},
				(_, [x, y]) => {
					const [dx, dy] = [x + 0.5 - c, y - base + 2.5];
					const [a, d] = [Math.atan2(dy, dx), Math.hypot(dx, dy)];
					if (d > R * 0.42 && d < R * 0.58 && Math.abs(Math.sin(a * 5.5)) > 0.75 && y > base + 2)
						return 'lit';
					return Math.abs(Math.sin(a * 5.5)) < 0.42 || (d > R * 0.78 && d < R * 0.86) ? band : main;
				},
			);
		}
		// Крыша между двумя веерами.
		for (let z = 6; z < sz - 5; z++)
			for (let a = 0; a <= 60; a++) {
				const t = (Math.PI * a) / 60;
				const r = R * 0.84 - (z % 6 === 0 ? 1 : 0);
				m.box(
					[c + Math.cos(t) * (r - 2), base - 2 + Math.sin(t) * (r - 2), z],
					[c + Math.cos(t) * r, base - 2 + Math.sin(t) * r, z],
					z % 6 < 2 ? band : main,
				);
			}
		doorway(m, Math.floor(c), 3, 11);
		for (const x of [c - R * 0.52, c + R * 0.52]) m.box([x - 2, 3, 3], [x + 2, 8, 5], 'lit');
	});
}

/** Дом-ёж: купол в рёбрах с шишечками, кольцо окон и дверь. */
function urchin(rng: Rng, R: number, [main, band]: Tone): Model {
	const [s, h] = [R * 2 + 6, Math.ceil(R * 1.35) + 8];
	const c = s / 2;
	const ribs = rng.int(9, 12);
	return model({ size: [s, h, s], palette: SHELL }, (m) => {
		const f: Field = (x, y, z) => {
			const a = Math.atan2(z - c, x - c);
			const r = R * (0.94 + 0.06 * Math.abs(Math.sin((a * ribs) / 2)));
			return (Math.hypot((x - c) / r, (y - R * 0.35) / R, (z - c) / r) - 1) * R;
		};
		m.sdf([0, 0, 0], [s - 1, h - 1, s - 1], f, (_, [x, y, z]) => {
			const a = Math.atan2(z + 0.5 - c, x + 0.5 - c);
			const v = Math.abs(Math.sin((a * ribs) / 2));
			if (v < 0.22) return band;
			if (y > R * 0.42 && y < R * 0.62 && v > 0.8) return 'lit';
			return y % 5 === 0 && v > 0.4 && v < 0.6 ? band : main;
		});
		m.cylinder([c, R * 1.3, c], R * 0.22, 5, 'frame');
		m.cylinder([c, R * 1.3 + 2, c], R * 0.18, 4, 'lit');
		doorway(m, Math.floor(c), Math.floor(c - R - 1), 10);
	});
}

function house(rng: Rng, big: number): Model {
	const tone = rng.pick(TONES);
	const k = rng.float(0.9, 1.2) * big * 1.12;
	const kind = rng.float(0, 1);
	if (kind < 0.34)
		return spire(rng, Math.round(62 * k * rng.float(0.9, 1.3)), 13 * k, rng.pick(SPIRE_TONES));
	if (kind < 0.62) return nautilus(rng, Math.round(23 * k), tone);
	if (kind < 0.84) return scallop(rng, Math.round(19 * k), tone);
	return urchin(rng, Math.round(17 * k), tone);
}

/** Уступы холма под рёбрами: [граница, высота]. */
const STEPS = [
	[0.3, 54],
	[0.52, 44],
	[0.74, 33],
	[0.95, 23],
	[1.17, 15],
] as const;
export const PLAZA = STEPS[0][1];

const hill = (w: WorldBuilder, x: number, z: number): number => {
	const [s, l] = [alongOf(x, z), acrossOf(x, z)];
	const n = w.noise.fbm(x / 17, z / 17, 2) - 0.5;
	return Math.hypot((s + 6) / 62, (l - 2) / 45) + 0.22 * n;
};
const levelOf = (e: number): number => STEPS.find(([edge]) => e < edge)?.[1] ?? 0;

/** Лестница сквозь пролом рёбер: снизу, от дороги, прямо к сердцу. */
export const STAIR = { s: -5, half: 5, from: 66, to: 11 };
export const stairAt = (l: number): number => {
	const k = (STAIR.from - l) / (STAIR.from - STAIR.to);
	return Math.round(10 + (PLAZA - 10) * Math.min(1, Math.max(0, k)));
};

export function terraces(w: WorldBuilder): void {
	const drapes: Array<[Vec3, number, string]> = [];
	for (let x = 60; x < 226; x++) {
		for (let z = 30; z < 190; z++) {
			const e = hill(w, x, z);
			const top = levelOf(e);
			if (top === 0) continue;
			for (let y = 0; y <= top; y++) {
				const n = w.noise.fbm(x / 7 + y / 9, z / 7 - y / 5, 2);
				const band = (y + Math.floor(n * 5)) % 7;
				w.set(
					[x, y, z],
					y === top
						? n > 0.56
							? 'paveLight'
							: 'pave'
						: band < 2
							? 'wallDark'
							: n > 0.55
								? 'wallLight'
								: 'wall',
				);
			}
			// Парапет по кромке уступа.
			const edge = [1, -1].some(
				(d) => levelOf(hill(w, x + d, z)) < top || levelOf(hill(w, x, z + d)) < top,
			);
			if (!edge) continue;
			w.set([x, top + 1, z], (x + z) % 5 === 0 ? 'boneLight' : 'wallLight');
			// Водоросли и кораллы свисают с кромки куртинами.
			if (w.noise.fbm(x / 6 + 70, z / 6, 2) < 0.52 || !w.rng.chance(0.6)) continue;
			for (const [dx, dz] of [
				[0, 1],
				[-1, 0],
				[1, 0],
			]) {
				const low = levelOf(hill(w, x + dx, z + dz));
				if (low >= top) continue;
				for (let i = 0; i < 3; i++) {
					const m = w.rng.pick(['kelp', 'kelpDark', 'kelpDark', 'coralTip']);
					const u = w.rng.float(0, 0.9);
					drapes.push([
						[x + (dx < 0 ? -0.1 : dx || u), top + 1.8, z + (dz || u)],
						w.rng.float(3, Math.max(3.5, Math.min(9, top - low - 1))),
						m,
					]);
				}
				break;
			}
		}
	}
	for (const [p, length, m] of drapes) {
		const [x, y, z] = w.detail.at(p);
		w.detail.box([x, y, z], [x + 1, y - length * 4, z], m);
		for (let d = 3; d < length * 4; d += 3) w.detail.box([x - 1, y - d, z], [x + 2, y - d, z], m);
	}
	// Лестница: по середине коралловая дорожка к сердцу.
	for (let l = STAIR.to; l <= STAIR.from; l += 0.5) {
		for (let q = -STAIR.half; q <= STAIR.half; q += 0.5) {
			const [x, , z] = at(STAIR.s + q, 0, l);
			const y = stairAt(l);
			w.box([x, 4, z], [x, y - 1, z], 'wallDark');
			w.set(
				[x, y, z],
				Math.abs(q) > STAIR.half - 1 ? 'boneLight' : Math.abs(q) < 2.8 ? 'carpet' : 'pave',
			);
			w.clear([x, y + 1, z], [x, y + 16, z]);
		}
	}
}

/** Окна жилищ в стенах уступов. */
function cliffWindows(w: WorldBuilder): void {
	for (let i = 0; i < 520; i++) {
		const [s, l] = [w.rng.float(-78, 60), w.rng.float(-4, 56)];
		const [x, , z] = at(s, 0, l).map(Math.round) as Vec3;
		const top = levelOf(hill(w, x, z));
		if (top < 20 || Math.abs(s - STAIR.s) < 9) continue;
		// Идём к зрителю до обрыва.
		for (let d = 1; d < 8; d++) {
			const low = levelOf(hill(w, x, z + d));
			if (low >= top) continue;
			const y = top - w.rng.pick([4, 4, 5, 8]);
			if (
				y > low + 1 &&
				w.get([x, y, z + d - 1]) &&
				!w.get([x, y, z + d]) &&
				!w.get([x + 1, y, z + d])
			) {
				const [dx, dy, dz] = w.detail.at([x, y, z + d]);
				w.detail.box([dx - 1, dy - 1, dz], [dx + 4, dy + 6, dz], 'timber');
				w.detail.box([dx, dy, dz], [dx + 3, dy + 4, dz + 1], 'window');
				w.detail.box([dx - 2, dy - 2, dz], [dx + 5, dy - 2, dz + 3], 'boneLight');
			}
			break;
		}
	}
}

function settle(w: WorldBuilder): void {
	const taken: Array<[number, number, number]> = [];
	const place = (s: number, l: number, big: number): boolean => {
		const [x, , z] = at(s, 0, l).map(Math.round) as Vec3;
		const r = 6.4 * big;
		if (l > 6 && Math.abs(s - STAIR.s) < STAIR.half + r) return false;
		if (taken.some(([a, b, q]) => Math.hypot(a - x, b - z) < (q + r) * 0.94)) return false;
		const top = levelOf(hill(w, x, z));
		// Под сердцем только низкие дома.
		if (top === 0 || (top === PLAZA && big > 0.7)) return false;
		for (const [a, b] of [
			[r, 0],
			[-r, 0],
			[0, r],
			[0, -r],
		])
			if (levelOf(hill(w, x + a * 0.8, z + b * 0.8)) !== top) return false;
		for (let y = top + 2; y < top + 14; y += 3) if (w.get([x, y, z])) return false;
		taken.push([x, z, r]);
		// Фасад — к зрителю; у крайних домов — вбок, вдоль улицы.
		w.detail.place(house(w.rng.fork(), big), [x + 0.5, top + 1, z + 0.5], {
			rotate: w.rng.chance(0.8) ? 180 : w.rng.pick([90, 270]),
		});
		return true;
	};
	for (let i = 0; i < 2600 && taken.length < 74; i++)
		place(w.rng.float(-80, 62), w.rng.float(-46, 58), w.rng.float(0.8, 1.1));
	// Домишки в промежутках: город живой и тесный.
	for (let i = 0; i < 5000 && taken.length < 150; i++)
		place(w.rng.float(-80, 62), w.rng.float(-20, 60), w.rng.float(0.48, 0.66));
}

/** Гирлянда: провисшая нить с фонариками. */
function garland(w: WorldBuilder, a: Vec3, b: Vec3, sag: number, step = 3.4): void {
	const length = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
	const point = (k: number): Vec3 => [
		a[0] + (b[0] - a[0]) * k,
		a[1] + (b[1] - a[1]) * k - sag * 4 * k * (1 - k),
		a[2] + (b[2] - a[2]) * k,
	];
	w.detail.curve(
		Array.from({ length: 9 }, (_, i) => w.detail.at(point(i / 8))),
		'timber',
		{ radius: 0.6 },
	);
	const count = Math.floor(length / step);
	for (let i = 1; i < count; i++) {
		const [x, y, z] = w.detail.at(point(i / count));
		const big = i % 4 === 0;
		w.detail.sphere([x, y - (big ? 5 : 3), z], big ? 3.4 : 2.1, i % 4 === 2 ? 'lampCoral' : 'lamp');
	}
}

function lights(w: WorldBuilder): void {
	const near = (i: number, k: number): Vec3 => onRib(RIBS[i], 1, k);
	const far = (i: number, k: number): Vec3 => onRib(RIBS[i], -1, k);
	garland(w, near(3, 0.24), near(4, 0.38), 8);
	garland(w, near(2, 0.46), near(3, 0.5), 8);
	garland(w, near(3, 0.62), near(4, 0.6), 6);
	for (let i = 0; i < 4; i++) garland(w, far(i, 0.45), far(i + 1, 0.45), 8, 4);
	garland(w, near(4, 0.42), far(4, 0.4), 16, 4);
	// Фонари вдоль лестницы: костяные столбики с янтарём.
	for (let l = STAIR.to + 4; l <= STAIR.from; l += 13) {
		for (const q of [-1, 1]) {
			const [x, , z] = at(STAIR.s + q * (STAIR.half + 1), 0, l).map(Math.round) as Vec3;
			const y = stairAt(l);
			w.box([x, 6, z], [x, y + 3, z], 'bone');
			w.detail.sphere(w.detail.at([x + 0.5, y + 4.8, z + 0.5]), 3.6, 'lamp');
		}
	}
}

/** Предместье на черепе: домики на темени и рыле, гирлянда по кромке, фонари в пасти. */
function outpost(w: WorldBuilder): void {
	const roof = (s: number, l: number): Vec3 => {
		const [x, , z] = at(s, 0, l).map(Math.round) as Vec3;
		return [x, w.heightAt(x, z), z];
	};
	for (const [ds, l, big] of [
		[-8, 7, 0.95],
		[-1, 13, 0.7],
		[-16, 12, 0.75],
		[22, 6, 0.62],
		[29, 5, 0.5],
	]) {
		const [x, y, z] = roof(SKULL.s + ds, l);
		w.cylinder([x, y - 3, z], 6 * big, 4, 'wallLight');
		w.detail.place(house(w.rng.fork(), big), [x + 0.5, y + 1, z + 0.5], { rotate: 180 });
	}
	// Кораллы на затылке прикрывают стык черепа с уступами.
	for (const [ds, l, size, tone] of [
		[-22, 15, 9, 0],
		[-24, 20, 7, 2],
		[-19, 21, 6, 1],
		[-25, 10, 8, 2],
	]) {
		const [x, y, z] = roof(SKULL.s + ds, l);
		branchCoral(w, [x, y, z], size, tone);
	}
	// Коралловая куртина у скулы: скругляет стык челюсти, черепа и нижнего уступа.
	for (const [ds, l, size, tone] of [
		[-9, 34, 13, 1],
		[-15, 36, 10, 2],
		[-13, 30, 17, 0],
		[-20, 37, 8, 3],
		[-5, 38, 7, 3],
	]) {
		const [x, , z] = at(SKULL.s + ds, 0, l).map(Math.round) as Vec3;
		let y = 1;
		while (w.get([x, y, z])) y++;
		branchCoral(w, [x, y, z], size, tone);
	}
	// Плющ из водорослей стекает по затылку и скуле, местами с коралловыми звёздами.
	for (let s = SKULL.s - 27; s < SKULL.s - 5; s += 1.1) {
		const clump = w.noise.fbm(s / 4 + 11, 3.5, 2);
		const length = Math.round((s < SKULL.s - 15 ? 30 : 15) * w.rng.float(0.4, 1) * (0.5 + clump));
		const m = w.rng.pick(['kelp', 'kelpDark', 'algaeDark', 'kelp']);
		let from = 0;
		for (let y = SKULL.y + 32; y > SKULL.y - 8 && from < length; y -= 0.5) {
			let l = 36;
			while (l > 12 && !w.get(at(s, y, l).map(Math.round) as Vec3)?.startsWith('bone')) l -= 0.5;
			if (l <= 12) continue;
			from += 0.5;
			const [x, dy, z] = w.detail.at(at(s + 0.5 * Math.sin(y * 0.5 + s), y, l + 0.9));
			w.detail.box([x - 1, dy - 1, z], [x + 1, dy + 1, z + 1], m);
			if (from % 3 === 0) w.detail.box([x - 3, dy, z], [x + 3, dy + 1, z + 1], m);
			if (w.rng.chance(0.035))
				w.detail.sphere([x, dy, z + 1], 2.4, w.rng.pick(['roseTip', 'coralTip', 'ochreTip']));
		}
	}
	const brim = (k: number): Vec3 => {
		const [s, y, half] = snout(k);
		return at(s, y - 1, half + 2.6);
	};
	garland(w, brim(0), brim(0.33), 2.5, 2.6);
	garland(w, brim(0.33), brim(0.66), 2.5, 2.6);
	garland(w, brim(0.66), brim(0.96), 2, 2.6);
	garland(w, at(SKULL.s + 6, SKULL.y + 22, 23), brim(0), 3, 2.6);
	garland(w, at(SKULL.s - 24, SKULL.y + 22, 22), at(SKULL.s + 6, SKULL.y + 22, 23), 4, 2.8);
	// Огонь в глазнице.
	w.detail.sphere(w.detail.at(at(SKULL.s + 3, SKULL.y + 9, 16)), 5, 'lamp');
	// Фонари на цепях под сводом пасти.
	for (const [ds, l] of [
		[10, 4],
		[24, -3],
		[36, 3],
		[0, -8],
	]) {
		const top = w.detail.at(at(SKULL.s + ds, SKULL.y + 2, l));
		w.detail.curve([top, [top[0], top[1] - 40, top[2]]], 'timber', { radius: 0.6 });
		w.detail.sphere([top[0], top[1] - 46, top[2]], 7, 'lamp');
	}
}

export function town(w: WorldBuilder): void {
	terraces(w);
	settle(w);
	cliffWindows(w);
	lights(w);
	outpost(w);
	w.anchor('plaza', at(HEART.s, PLAZA + 1, 6));
}
