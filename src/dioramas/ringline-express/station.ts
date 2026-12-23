import {
	custom,
	type EntityInput,
	lettering,
	limbs,
	model,
	prefabs,
	type Rig,
	rig,
	sdf,
	type Vec3,
	type WorldBuilder,
} from '#sdk';

import { PORTAL, rock, route } from './track.ts';

/** Уровень полотна, фасад вокзала (плоскость, к зрителю) и плато сада на макушке астероида. */
export const DECK = 91;
const FRONT = 128;
const HALL = { x: 72, half: 26, top: 140 };
export const DOME = { x: 24, z: 112, y: 98, r: 21 };

/** Точка у полотна: `off` > 0 — со стороны зрителя. */
const beside = (s: number, off: number, y: number): Vec3 => {
	const { p, yaw } = route(s);
	return [p[0] + Math.cos(yaw) * off, y, p[2] - Math.sin(yaw) * off];
};

/** Главный астероид: на нём вокзал, под ним — корни с кристаллами. */
export function asteroid(w: WorldBuilder): void {
	rock(w, [50, 70, 92], [43, 42, 40], 5, 2);
	rock(w, [26, 70, 106], [25, 32, 28], 9, 1);
	rock(w, [92, 66, 96], [22, 28, 28], 15, 0);
	// Плато под сад и уступ под вокзал.
	w.box([0, DOME.y - 1, 78], [48, w.size[1] - 1, 150], 'air');
	w.box([0, 126, 0], [140, w.size[1] - 1, 135], 'air');
	w.box([HALL.x - HALL.half - 2, DECK, FRONT - 26], [HALL.x + HALL.half + 2, 175, 160], 'air');
	// Скала за вокзалом прячет тоннель.
	rock(w, [HALL.x + 1, 100, 76], [25, 25, 25], 33, 0);
	w.box([HALL.x - 34, DECK, FRONT - 24], [HALL.x + 34, 175, 160], 'air');
	w.sdf(
		[HALL.x - 34, DECK - 30, FRONT - 34],
		[HALL.x + 34, DECK - 1, FRONT + 8],
		sdf.rough(
			sdf.lathe([HALL.x, DECK - 30, FRONT - 14], (y) => 12 + 20 * (y / 30) ** 0.7, 30),
			2.5,
			7,
			77,
		),
		(_, [x, y, z]) => (w.noise.fbm(x / 8, z / 8 + y / 6, 2) > 0.52 ? 'rockLight' : 'rock'),
	);
}

/** Вокзал: портал, большие часы, мансардная крыша, башни по краям. */
export function hall(w: WorldBuilder): void {
	const { x: cx, half, top } = HALL;
	const [z0, z1] = [FRONT - 24, FRONT];
	const wall = (x: number, y: number): string => {
		if ((y - DECK) % 5 === 0 || (x + Math.floor((y - DECK) / 5) * 3) % 7 === 0) return 'facadeDark';
		return w.noise.fbm(x / 7, y / 7, 2) > 0.56 ? 'facadeLight' : 'facade';
	};
	for (let x = cx - half; x <= cx + half; x++)
		for (let y = DECK; y <= top; y++)
			for (let z = z0; z <= z1; z++) w.set([x, y, z], wall(x + z, y));
	// Пилястры, карнизы.
	for (const dx of [-half, -18, -11, 11, 18, half])
		w.box([cx + dx - 1, DECK, z1 + 1], [cx + dx + 1, top, z1 + 2], 'facadeLight');
	for (const [y, m] of [
		[DECK + 17, 'facadeLight'],
		[DECK + 37, 'gold'],
		[top - 1, 'facadeLight'],
		[top, 'gold'],
	] as const)
		w.box([cx - half - 2, y, z0], [cx + half + 2, y, z1 + 3], m);
	// Окна в два яруса: арочные, тёплые.
	for (const dx of [-23, -14.5, 14.5, 23]) {
		for (const [y, h] of [
			[DECK + 3, 11],
			[DECK + 39, 8],
		]) {
			const x = Math.round(cx + dx);
			w.box([x - 2, y, z1 - 1], [x + 2, y + h - 2, z1], 'windowWarm');
			w.box([x - 1, y + h - 1, z1 - 1], [x + 1, y + h - 1, z1], 'windowWarm');
			w.box([x, y, z1 + 1], [x, y + h - 1, z1 + 1], 'goldDim');
			w.box([x - 2, y + 5, z1 + 1], [x + 2, y + 5, z1 + 1], 'goldDim');
			w.box([x - 3, y - 1, z1 + 1], [x + 3, y - 1, z1 + 2], 'facadeLight');
		}
	}
	// Мансарда: медь, позеленевшая до бирюзы.
	for (let i = 0; i < 13; i++) {
		const inset = Math.round(i < 9 ? i * 0.55 : 5 + (i - 9) * 2.6);
		w.box(
			[cx - half - 1 + inset, top + 1 + i, z0 + inset],
			[cx + half + 1 - inset, top + 1 + i, z1 + 1 - inset],
			i === 8 ? 'gold' : i % 3 === 0 ? 'copperDark' : 'copper',
		);
	}
	for (const dx of [-20, 20]) {
		w.box([cx + dx - 3, top + 1, z1 - 3], [cx + dx + 3, top + 7, z1 + 1], 'facadeLight');
		w.box([cx + dx - 1, top + 2, z1 + 2], [cx + dx + 1, top + 6, z1 + 2], 'windowWarm');
		w.cone([cx + dx, top + 8, z1 - 1], 4.6, 5, 'copperDark');
	}
	// Средний фронтон с часами поднят над крышей.
	w.box([cx - 12, top, z1 - 8], [cx + 12, top + 17, z1 + 3], 'facade');
	w.shade(
		[cx - 12, top, z1 - 8],
		[cx + 12, top + 17, z1 + 3],
		['facadeDark', 'facade', 'facadeLight'],
		{
			scale: 5,
		},
	);
	for (let i = 0; i < 7; i++)
		w.box(
			[cx - 13 + i * 2, top + 18 + i, z1 - 9],
			[cx + 13 - i * 2, top + 18 + i, z1 + 4],
			i === 0 ? 'gold' : 'copper',
		);
	const face: Vec3 = [cx + 0.5, top + 7, z1 + 4];
	for (let x = cx - 11; x <= cx + 11; x++)
		for (let y = top - 5; y <= top + 19; y++) {
			const d = Math.hypot(x - cx, y - face[1]);
			if (d <= 10.6)
				w.box([x, y, z1 + 3], [x, y, z1 + (d > 8.8 ? 5 : 4)], d > 8.8 ? 'gold' : 'clock');
		}
	const c = w.detail.at([cx + 0.5, face[1] + 0.5, z1 + 5]);
	for (let h = 0; h < 12; h++) {
		const a = (h / 12) * Math.PI * 2;
		const at = (r: number): Vec3 => [c[0] + Math.sin(a) * r, c[1] + Math.cos(a) * r, c[2]];
		w.detail.curve([at(h % 3 ? 28 : 25), at(32)], 'ink', { radius: h % 3 ? 0.8 : 1.5 });
	}
	// Без пяти двенадцать.
	w.detail.curve([c, [c[0] - 12, c[1] + 22, c[2] + 1]], 'ink', { radius: 1.4 });
	w.detail.curve([c, [c[0] - 1, c[1] + 17, c[2] + 1]], 'ink', { radius: 2 });
	w.detail.sphere([c[0], c[1], c[2] + 1], 3, 'gold');
	w.anchor('clock', [cx + 0.5, face[1], z1 + 12]);
	// Башенки по краям и шпиль.
	for (const dx of [-half - 1, half + 1]) {
		w.cylinder([cx + dx, DECK - 1, z1 - 2], 5.2, top + 11 - DECK, 'facade');
		// Башня врастает в скалу: каменный выступ до поверхности астероида.
		w.sdf(
			[cx + dx - 12, DECK - 34, z1 - 14],
			[cx + dx + 12, DECK - 2, z1 + 8],
			sdf.rough(
				sdf.capsule([cx + dx, DECK - 6, z1 - 3], [cx + dx * 0.8, DECK - 30, z1 - 12], 7.4, 5),
				1.6,
				5,
				3,
			),
			(_, [x, y, z]) => (w.noise.fbm(x / 6, y / 6 + z / 5, 2) > 0.5 ? 'rockLight' : 'rock'),
		);
		w.shade(
			[cx + dx - 6, DECK - 6, z1 - 8],
			[cx + dx + 6, top + 9, z1 + 4],
			['facadeDark', 'facade', 'facadeLight'],
			{
				only: ['facade'],
				scale: 4,
			},
		);
		w.cylinder([cx + dx, top + 10, z1 - 2], 6.2, 1, 'gold');
		w.cylinder([cx + dx, top + 11, z1 - 2], 4.4, 5, 'windowWarm');
		for (let a = 0; a < 8; a++) {
			const [ox, oz] = [Math.cos(a * 0.785 + 0.39) * 5, Math.sin(a * 0.785 + 0.39) * 5];
			w.box(
				[cx + dx + ox, top + 11, z1 - 2 + oz],
				[cx + dx + ox, top + 15, z1 - 2 + oz],
				'facadeLight',
			);
		}
		w.cone([cx + dx, top + 16, z1 - 2], 7, 15, 'copper');
		w.box([cx + dx, top + 30, z1 - 2], [cx + dx, top + 37, z1 - 2], 'gold');
		w.sphere([cx + dx, top + 33, z1 - 2], 1.5, 'gold');
	}
	portal(w);
	const sign = lettering('RINGLINE', {
		material: { color: '#e8a850', emissive: 0.28 },
		board: { color: '#1b1f48', vary: 0.04 },
		margin: 1,
	});
	w.place(sign, [cx, DECK + 27, z1 + 3]);
}

/** Тоннель сквозь вокзал: арка по ходу поезда с золотым ободом. */
function portal(w: WorldBuilder): void {
	const cx = HALL.x + 1;
	const R = 10;
	for (let x = cx - 14; x <= cx + 14; x++)
		for (let y = DECK; y < DECK + 28; y++) {
			const up = Math.max(0, y - DECK - 14);
			const d = Math.hypot(x - cx, up);
			if (d <= R) {
				w.box([x, y, 62], [x, y, FRONT + 3], 'air');
				w.set([x, y, 61], 'ink');
			} else if (d <= R + 2.6)
				w.box([x, y, FRONT - 1], [x, y, FRONT + 3], d > R + 1.4 ? 'gold' : 'facadeLight');
		}
	for (let z = FRONT - 6; z > 64; z -= 9)
		for (const dx of [-R, R])
			w.box([cx + dx, DECK + 9, z], [cx + dx, DECK + 11, z + 1], 'windowWarm');
	w.box([cx - R, DECK - 1, 62], [cx + R, DECK - 1, FRONT + 3], 'ballast');
}

/** Сад под стеклянным куполом: золотые рёбра, цветущее дерево и пруд. */
export function garden(w: WorldBuilder): void {
	const { x: cx, z: cz, y, r } = DOME;
	w.cylinder([cx, y - 5, cz], r + 3, 4, 'facade');
	w.shade(
		[cx - 30, y - 5, cz - 30],
		[cx + 30, y - 2, cz + 30],
		['facadeDark', 'facade', 'facadeLight'],
		{
			only: ['facade'],
			scale: 4,
		},
	);
	w.cylinder([cx, y - 1, cz], r + 4, 1, 'gold');
	w.cylinder([cx, y, cz], r, 1, 'moss');
	for (let a = 0; a < 40; a++) {
		const [ox, oz] = [Math.cos((a / 40) * 6.283) * (r + 2), Math.sin((a / 40) * 6.283) * (r + 2)];
		if (a % 2 === 0) w.box([cx + ox, y - 4, cz + oz], [cx + ox, y - 3, cz + oz], 'windowWarm');
	}
	w.shade([cx - r, y, cz - r], [cx + r, y, cz + r], ['mossDark', 'moss', 'mossLight'], {
		scale: 5,
	});
	const tree = prefabs.sakura({
		rng: w.rng.fork(),
		height: 12,
		colors: ['#c0508c', '#f08abc', '#ffd0e4'],
		bark: '#5a4050',
	});
	w.place(tree, [cx + 2, y + 1, cz - 2]);
	for (const [dx, dz, s] of [
		[-14, 6, 4],
		[13, 9, 3],
		[-9, 14, 3],
		[4, 17, 3],
		[16, -6, 4],
		[-17, -5, 3],
	])
		w.place(
			prefabs.bush({
				rng: w.rng.fork(),
				size: s,
				colors: ['#1f7a6c', '#38b392', '#8ff0c0'],
				flowers: '#ffd98a',
			}),
			[cx + dx, y + 1, cz + dz],
		);
	for (const [dx, dz] of [
		[-8, 8],
		[10, 14],
		[-4, 19],
	]) {
		w.box([cx + dx, y + 1, cz + dz], [cx + dx, y + 5, cz + dz], 'goldDim');
		w.sphere([cx + dx, y + 7, cz + dz], 1.4, 'windowWarm');
	}
	// Рёбра и кольца купола; стекло угадывается по переплёту и бликам — кроны видно насквозь.
	const d = w.detail;
	const at = (a: number, h: number): Vec3 =>
		d.at([
			cx + 0.5 + Math.cos(a) * Math.cos(h) * r,
			y + 1 + Math.sin(h) * r * 1.08,
			cz + 0.5 + Math.sin(a) * Math.cos(h) * r,
		]);
	for (let i = 0; i < 12; i++) {
		const a = (i / 12) * Math.PI * 2 + 0.13;
		d.curve(
			Array.from({ length: 9 }, (_, k) => at(a, (k / 8) * (Math.PI / 2))),
			'gold',
			{ radius: 1.7 },
		);
	}
	for (const h of [0.02, 0.42, 0.82, 1.18])
		d.curve(
			Array.from({ length: 49 }, (_, k) => at((k / 48) * Math.PI * 2, h)),
			'goldDim',
			{ radius: 1.1 },
		);
	const crown = y + Math.round(r * 1.08);
	w.cylinder([cx, crown + 1, cz], 3.4, 2, 'gold');
	w.cylinder([cx, crown + 3, cz], 2.2, 3, 'lampTeal');
	w.cone([cx, crown + 6, cz], 3.4, 4, 'gold');
	w.box([cx, crown + 10, cz], [cx, crown + 15, cz], 'gold');
	// Родник сада переливается через край плато и рассыпается звёздами в пустоту.
	const lip: Vec3 = [cx - 6, y, cz + r + 3];
	w.box([lip[0] - 2, y - 1, cz + 12], [lip[0] + 2, y - 1, lip[2]], 'spring');
	for (let k = 0; k < 66; k++)
		for (let dx = -3; dx <= 3; dx++) {
			const wide = 2.2 + 0.8 * Math.sin(k / 6);
			if (Math.abs(dx) > wide || w.rng.chance(Math.max(0, (k - 22) / 46))) continue;
			const z = Math.round(lip[2] + 1 + 3 * Math.sqrt(k / 20));
			w.set(
				[lip[0] + dx, y - 1 - k, z],
				Math.abs(dx) > wide - 1 || w.rng.chance(0.2) ? 'springFoam' : 'spring',
			);
		}
	w.anchor('spring', [lip[0], y - 30, lip[2] + 5]);
	w.anchor('garden', [cx, y + 13, cz + 6]);
}

const PLATFORM = { from: PORTAL - 84, to: PORTAL - 16, near: 9.4, far: 23 };
const FLOOR = DECK + 2;

/** Перрон со стороны зрителя: плитка, золотая кромка, фонари, скамья, багаж. */
export function platform(w: WorldBuilder): void {
	const mid = beside((PLATFORM.from + PLATFORM.to) / 2, 16, 0);
	rock(w, [mid[0] - 3, FLOOR - 21, mid[2] + 1], [30, 15, 13], 61, 1);
	for (let s = PLATFORM.from; s <= PLATFORM.to; s += 0.3)
		for (let o = PLATFORM.near; o <= PLATFORM.far; o += 0.4) {
			const e = Math.min(s - PLATFORM.from, PLATFORM.to - s);
			// Торец перрона — полукруг, а не прямой угол.
			const width = PLATFORM.far - PLATFORM.near;
			const round = e < 12 ? Math.sqrt(1 - ((12 - e) / 12) ** 2) : 1;
			const outer = PLATFORM.near + width * (0.12 + 0.88 * round);
			if (o > outer) continue;
			const [x, , z] = beside(s, o, 0);
			const edge = o < PLATFORM.near + 1 || o > outer - 1.1 || e < 1;
			const tile = (Math.floor(x / 3) + Math.floor(z / 3)) % 2 === 0;
			w.set([x, FLOOR - 1, z], edge ? 'gold' : tile ? 'tile' : 'tileLight');
			for (let y = FLOOR - 4; y < FLOOR - 1; y++) w.set([x, y, z], edge ? 'stoneLight' : 'stone');
			const under = (o - PLATFORM.near) / (PLATFORM.far - PLATFORM.near);
			// Кронштейны под плитой.
			if (s < PLATFORM.to - 24 && Math.abs(((s - PLATFORM.from) % 12) - 6) < 1.5)
				for (let y = FLOOR - 5; y > FLOOR - 11 + under * 6; y--) w.set([x, y, z], 'stoneLight');
		}
	const d = w.detail;
	for (const s of [PLATFORM.from + 16, PLATFORM.from + 36, PLATFORM.from + 56]) {
		const [x, y, z] = d.at(beside(s, 20.5, FLOOR));
		d.box([x - 1, y, z - 1], [x + 1, y + 58, z + 1], 'ink');
		d.cylinder([x, y, z], 4, 4, 'gold');
		d.box([x - 12, y + 52, z], [x + 12, y + 53, z + 1], 'gold');
		for (const dx of [-12, 12]) {
			d.sphere([x + dx, y + 46, z], 4.6, 'windowWarm');
			d.box([x + dx, y + 50, z], [x + dx, y + 52, z], 'gold');
		}
		d.cone([x, y + 58, z], 3, 6, 'gold');
	}
	// Скамья и гора чемоданов.
	const [bx, by, bz] = d.at(beside(PLATFORM.from + 40, 19, FLOOR));
	d.box([bx - 16, by + 7, bz - 3], [bx + 16, by + 8, bz + 5], 'sleeper');
	d.box([bx - 16, by + 9, bz + 5], [bx + 16, by + 17, bz + 6], 'sleeper');
	for (const dx of [-14, 14])
		d.box([bx + dx, by, bz - 2], [bx + dx + 1, by + 8, bz + 5], 'goldDim');
	const [lx, ly, lz] = d.at(beside(PLATFORM.from + 26, 18, FLOOR));
	for (const [dx, dy, dz, sx, sy, sz, m] of [
		[0, 0, 0, 18, 10, 10, 'leather'],
		[3, 10, 1, 13, 8, 8, 'leatherTeal'],
		[-11, 0, 2, 9, 14, 8, 'leatherRed'],
		[5, 18, 2, 8, 5, 6, 'gold'],
	] as const) {
		d.box([lx + dx, ly + dy, lz + dz], [lx + dx + sx, ly + dy + sy, lz + dz + sz], m);
		if (m !== 'gold')
			d.box(
				[lx + dx + 3, ly + dy, lz + dz + sz + 1],
				[lx + dx + 4, ly + dy + sy, lz + dz + sz + 1],
				'goldDim',
			);
	}
}

// ── Люди ───────────────────────────────────────────────────────────────────────────────────

interface Look {
	coat: string;
	legs: string;
	hat?: string;
	skin?: string;
	/** Скафандр: шлем со стеклом вместо головы. */
	helmet?: boolean;
	lamp?: boolean;
}

/** Человек ростом около 6 единиц — по нему читается масштаб поезда. */
const person = (o: Look): Rig => {
	const palette = {
		coat: { color: o.coat, vary: 0.05 },
		legs: o.legs,
		skin: o.skin ?? '#e8b98a',
		hat: o.hat ?? '#2a2238',
		belt: o.helmet ? '#f08a3c' : '#e0a848',
		visor: { color: '#ffcf70', emissive: 0.9 },
		lamp: { color: '#ffe2a0', emissive: 6 },
	};
	const leg = model({ size: [2, 5, 2], pivot: [1, 5, 1], palette }, (m) =>
		m.box([0, 0, 0], [1, 4, 1], 'legs'),
	);
	const arm = model({ size: [2, 9, 2], pivot: [1, 6, 1], palette }, (m) => {
		m.box([0, 1, 0], [1, 8, 1], 'coat');
		m.box([0, 3, 0], [1, 3, 1], 'skin');
		m.box([0, 1, 0], [1, 2, 1], 'air');
		if (o.lamp) m.box([0, 0, 0], [1, 2, 1], 'lamp');
	});
	const body = model({ size: [6, 7, 4], pivot: [3, 0, 2], palette }, (m) => {
		m.box([0, 0, 0], [5, 6, 3], 'coat');
		m.box([0, 1, 0], [5, 1, 3], 'belt');
		if (o.helmet) {
			m.box([1, 3, 0], [4, 6, 0], 'legs');
			m.box([1, 4, 3], [4, 5, 3], 'belt');
		}
	});
	const head = model({ size: [7, 8, 7], pivot: [3.5, 0, 3.5], palette }, (m) => {
		if (o.helmet) {
			m.sphere([3, 3, 3], 3.3, 'coat');
			m.box([1, 2, 5], [5, 4, 6], 'visor');
			return;
		}
		m.box([1, 0, 1], [5, 4, 5], 'skin');
		m.box([1, 3, 1], [5, 4, 4], 'hat');
		if (!o.hat) return;
		m.box([0, 5, 0], [6, 5, 6], 'hat');
		m.box([1, 6, 1], [5, 7, 5], 'hat');
	});
	return rig({
		skeleton: 'biped',
		scale: 0.36,
		parts: {
			body: { model: body },
			head: { model: head, parent: 'body', at: [3, 7, 2] },
			armL: { model: arm, parent: 'body', at: [-1, 5, 2] },
			armR: { model: arm, parent: 'body', at: [7, 5, 2] },
			legL: { model: leg, parent: 'body', at: [1.5, 0, 2] },
			legR: { model: leg, parent: 'body', at: [4.5, 0, 2] },
		},
	});
};

const stand = (s: number, off: number, face: number): { at: Vec3; rotate: number } => ({
	at: beside(PLATFORM.from + s, off, FLOOR),
	rotate: face,
});

export function people(): EntityInput[] {
	const wave = (hz: number) =>
		limbs({
			parts: { armR: ({ t }) => [0, 0, 150 + 22 * Math.sin(t * hz)] },
			replace: true,
		});
	const breathe = custom((pose, t) => {
		pose.rotation[1] += 0.18 * Math.sin(t * 0.6 + pose.position[0]);
	});
	return [
		// Дежурный с фонарём встречает поезд.
		{
			rig: person({ coat: '#24346e', legs: '#1b1f38', hat: '#b8323c', lamp: true }),
			...stand(7, 12, 70),
			animate: wave(4),
		},
		// Астронавт с чемоданом, девушка в алом, старик, семья.
		{
			rig: person({ coat: '#d4dcea', legs: '#4a6a9c', helmet: true }),
			...stand(20, 14, 75),
			animate: breathe,
		},
		{
			rig: person({ coat: '#c23a4a', legs: '#4a2434', hat: '#7a1f34' }),
			...stand(13, 13, 80),
			animate: wave(6),
		},
		{
			rig: person({ coat: '#c99a4a', legs: '#4a3a30', hat: '#5a4030' }),
			...stand(32, 12.5, 100),
			animate: breathe,
		},
		{ rig: person({ coat: '#3a9a94', legs: '#23344a' }), ...stand(36, 14, 110), animate: breathe },
		{
			rig: person({ coat: '#6e4aa8', legs: '#2c2348', hat: '#40286c' }),
			...stand(56, 13, 90),
			animate: breathe,
		},
	];
}
