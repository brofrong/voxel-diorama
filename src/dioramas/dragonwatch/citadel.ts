import { type Model, model, prefabs, type Vec3, type WorldBuilder } from '#sdk';

import { BEACON, GATE, KEEP } from './land.ts';

const STONE = {
	stone: { color: '#dad0bd', vary: 0.12 },
	stoneDark: { color: '#aea596', vary: 0.12 },
	trim: { color: '#f0e6d0', vary: 0.06 },
	roof: { color: '#5b97bd', vary: 0.12 },
	roofDark: { color: '#467c9f', vary: 0.12 },
	lit: { color: '#ffbf5e', emissive: 2.4 },
	flag: '#c93b34',
};

const spire = (
	w: WorldBuilder,
	x: number,
	z: number,
	y: number,
	radius: number,
	height: number,
	top: 'cone' | 'battlements' = 'cone',
	name?: string,
): void => {
	w.place(
		prefabs.tower({ rng: w.rng.fork(), radius, height, top, flare: 1, lit: 0.85, colors: STONE }),
		[x + 0.5, y, z + 0.5],
		name ? { name } : {},
	);
};

/** Стена между точками: кладка, пояс, зубцы и боевой ход. */
function wall(w: WorldBuilder, a: Vec3, b: Vec3, height: number): void {
	const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) * 2);
	for (let s = 0; s <= steps; s++) {
		const k = s / steps;
		const x = Math.round(a[0] + (b[0] - a[0]) * k);
		const z = Math.round(a[2] + (b[2] - a[2]) * k);
		const y = a[1];
		w.box([x - 1, y - 8, z - 1], [x + 1, y + height, z + 1], 'ashlar');
	}
	for (let s = 0; s <= steps; s++) {
		const k = s / steps;
		const x = Math.round(a[0] + (b[0] - a[0]) * k);
		const z = Math.round(a[2] + (b[2] - a[2]) * k);
		const y = a[1] + height;
		w.box([x - 2, y - 1, z - 2], [x + 2, y - 1, z + 2], 'ashlarLight');
		if (Math.floor(s / 4) % 2 === 0) w.box([x - 2, y, z - 2], [x + 2, y + 1, z + 2], 'ashlar');
		w.clear([x - 1, y, z - 1], [x + 1, y + 1, z + 1]);
	}
}

/** Стрельчатое окно на стене, обращённой к зрителю (−x). */
function lancet(w: WorldBuilder, x: number, y: number, z: number, height: number): void {
	w.box([x, y - 1, z - 2], [x, y + height + 1, z + 2], 'ashlarLight');
	w.box([x - 1, y, z - 1], [x, y + height - 1, z + 1], 'window');
	w.set([x - 1, y + height, z], 'window');
	w.box([x - 1, y, z], [x - 1, y + height - 2, z], 'windowBar');
	w.set([x - 1, y + Math.floor(height / 2), z - 1], 'windowBar');
	w.set([x - 1, y + Math.floor(height / 2), z + 1], 'windowBar');
}

export function buildCitadel(w: WorldBuilder): void {
	const { x: cx, z: cz, top } = KEEP;
	const y = top + 1;
	const ring = 29;
	const corners: Vec3[] = [];
	for (let i = 0; i < 8; i++) {
		const a = ((i + 0.5) / 8) * Math.PI * 2;
		corners.push([Math.round(cx + ring * Math.cos(a)), y, Math.round(cz + ring * Math.sin(a))]);
	}
	corners.forEach((c, i) => wall(w, c, corners[(i + 1) % 8], 11));
	corners.forEach(([x, , z], i) => {
		// Передние башни ниже задних: ярусы поднимаются к донжону.
		const front = x < cx;
		w.cylinder([x, y - 10, z], 5, 10, 'ashlarDark');
		spire(w, x, z, y, 4, front ? 19 : 25 + (i % 2) * 5, i % 2 === 0 ? 'cone' : 'battlements');
	});

	// Внутренний холм ступенями.
	w.cylinder([cx + 2, y, cz], 20, 5, 'ashlarDark');
	w.cylinder([cx + 2, y + 5, cz], 20, 1, 'ashlarLight');
	w.cylinder([cx + 4, y + 6, cz], 15, 6, 'ashlar');
	w.cylinder([cx + 4, y + 12, cz], 15, 1, 'ashlarLight');

	// Большой зал фасадом к мосту.
	const hx = cx - 14;
	const hy = y + 6;
	w.box([hx, hy, cz - 9], [cx, hy + 20, cz + 9], 'ashlar');
	for (const z of [cz - 9, cz + 9]) {
		for (let x = hx; x <= cx; x += 5) w.box([x - 1, hy, z - 1], [x, hy + 15, z + 1], 'ashlarDark');
	}
	for (let k = 0; k <= 12; k++) {
		if (k <= 10) w.box([hx, hy + 20 + k, cz - 10 + k], [cx, hy + 20 + k, cz + 10 - k], 'ashlar');
		for (const z of [cz - 11 + k, cz + 11 - k]) {
			if (k > 11) continue;
			w.box(
				[hx - 1, hy + 19 + k, z],
				[cx + 2, hy + 21 + k, z],
				k % 3 === 2 ? 'slateDark' : 'slate',
			);
		}
	}
	w.box([hx - 1, hy + 31, cz], [cx + 2, hy + 32, cz], 'ashlarLight');
	for (const dz of [-6, 0, 6]) lancet(w, hx, hy + 6, cz + dz, dz === 0 ? 11 : 8);
	// Роза над окнами.
	for (let a = -3; a <= 3; a++) {
		for (let b = -3; b <= 3; b++) {
			const d = Math.hypot(a, b);
			if (d < 3.4)
				w.set(
					[hx - 1, hy + 23 + a, cz + b],
					d > 2.6 ? 'ashlarLight' : (a + b) % 2 === 0 ? 'window' : 'rose',
				);
		}
	}

	// Донжон и свита шпилей.
	spire(w, cx + 8, cz, y + 6, 9, 62, 'cone', 'keep');
	spire(w, cx - 1, cz - 14, y + 5, 5, 44, 'cone');
	spire(w, cx + 2, cz + 15, y + 5, 5, 52, 'cone');
	spire(w, cx + 20, cz - 11, y + 5, 5, 58);
	spire(w, cx + 20, cz + 11, y + 5, 4, 40, 'battlements');
	// Переходы между башнями.
	const bridge = (x: number, by: number, z0: number, z1: number): void => {
		w.box([x - 1, by, z0], [x + 1, by, z1], 'ashlarLight');
		w.box([x - 1, by + 1, z0], [x - 1, by + 1, z1], 'ashlar');
		w.box([x + 1, by + 1, z0], [x + 1, by + 1, z1], 'ashlar');
		for (let z = z0; z <= z1; z++) {
			const k = Math.abs((z - z0) / (z1 - z0) - 0.5) * 2;
			w.box([x - 1, by - 1 - Math.round(k * k * 3), z], [x + 1, by - 1, z], 'ashlar');
		}
	};
	bridge(cx + 2, y + 40, cz - 12, cz - 5);
	bridge(cx + 4, y + 47, cz + 5, cz + 13);

	// Ворота: две башни, арка с решёткой, знамёна.
	const gx = Math.round(cx - ring * Math.cos(Math.PI / 8)) - 1;
	w.box([gx - 3, y - 8, cz - 7], [gx + 3, y + 15, cz + 7], 'ashlar');
	w.box([gx - 4, y + 14, cz - 8], [gx + 4, y + 15, cz + 8], 'ashlarLight');
	for (let z = cz - 8; z <= cz + 8; z += 3)
		w.box([gx - 4, y + 16, z], [gx - 4, y + 17, z + 1], 'ashlar');
	for (let dz = -3; dz <= 3; dz++) {
		const h = 9 - Math.round(Math.abs(dz) ** 1.6 * 0.6);
		w.clear([gx - 4, y, cz + dz], [gx + 4, y + h, cz + dz]);
		// Дубовые створки в глубине проезда, над ними — поднятая решётка.
		w.box([gx + 2, y, cz + dz], [gx + 2, y + h, cz + dz], dz === 0 ? 'iron' : 'timber');
		if (dz % 2 === 0) w.box([gx, y + h - 1, cz + dz], [gx, y + h, cz + dz], 'iron');
	}
	for (const dz of [-6, 6]) {
		w.box([gx - 4, y + 3, cz + dz - 1], [gx - 4, y + 12, cz + dz + 1], 'banner');
		w.set([gx - 4, y + 2, cz + dz], 'banner');
		w.box([gx - 4, y + 7, cz + dz], [gx - 4, y + 9, cz + dz], 'gold');
	}
	// Площадь перед воротами: мостовая, на которой не растут ели.
	for (let x = gx - 14; x < gx - 3; x++) {
		for (let z = cz - 8; z <= cz + 8; z++) {
			const h = w.heightAt(x, z);
			if (w.get([x, h, z])?.startsWith('turf')) w.set([x, h, z], 'path');
		}
	}
	// Фонари в глубине проезда: арка читается тёплым проёмом.
	for (const dz of [-3, 3]) w.box([gx, y + 4, cz + dz], [gx, y + 5, cz + dz], 'glow');
	w.anchor('gate', [gx - 2, y + 5, cz]);
	w.anchor('hall', [hx - 4, hy + 10, cz]);
}

/** Виадук от утёса с маяком: высокие арки уходят опорами в облака. */
export function buildViaduct(w: WorldBuilder): void {
	const from: Vec3 = [BEACON.x + 4, BEACON.top, BEACON.z + 11];
	const to: Vec3 = [GATE.x - 4, GATE.top, GATE.z - 13];
	const dx = to[0] - from[0];
	const dz = to[2] - from[2];
	const length = Math.hypot(dx, dz);
	const [ux, uz] = [dx / length, dz / length];
	const arches = 3;
	const span = length / arches;
	const half = 3;
	const [x0, x1] = [Math.min(from[0], to[0]) - 6, Math.max(from[0], to[0]) + 6];
	const [z0, z1] = [Math.min(from[2], to[2]) - 6, Math.max(from[2], to[2]) + 6];
	for (let x = x0; x <= x1; x++) {
		for (let z = z0; z <= z1; z++) {
			const along = (x - from[0]) * ux + (z - from[2]) * uz;
			const side = Math.abs((x - from[0]) * -uz + (z - from[2]) * ux);
			if (along < -3 || along > length + 3 || side > half + 0.8) continue;
			const deck = Math.round(from[1] + ((to[1] - from[1]) * along) / length);
			const pier = Math.abs(along / span - Math.round(along / span)) * span;
			// Полуциркульная арка между опорами.
			const reach = span / 2 - 3.5;
			const mid = Math.abs((((along % span) + span) % span) - span / 2);
			const rise = mid < reach ? Math.sqrt(reach * reach - mid * mid) * 1.25 : -1;
			const bottom = rise < 0 ? 0 : deck - 4 - Math.round(reach * 1.25 - rise);
			const wide = pier < 3.6 ? half + 0.8 : half + 0.3;
			if (side <= wide) {
				for (let y = bottom; y < deck; y++) {
					if (w.get([x, y, z]) !== null) continue;
					const edge = rise >= 0 && y <= bottom + 1;
					w.set(
						[x, y, z],
						edge || y === deck - 2 ? 'ashlarLight' : y < deck - 16 ? 'ashlarDark' : 'ashlar',
					);
				}
			}
			if (side <= half + 0.8) {
				w.clear([x, deck + 1, z], [x, deck + 5, z]);
				w.set([x, deck, z], side > half - 0.4 ? 'ashlarLight' : 'path');
				if (side > half - 0.2)
					w.box(
						[x, deck + 1, z],
						[x, deck + (Math.floor(along / 2) % 2 === 0 ? 2 : 1), z],
						'ashlar',
					);
			}
		}
	}
	for (let i = 0; i <= arches; i++) {
		for (const s of [-1, 1]) {
			const along = Math.min(length - 1, Math.max(1, i * span));
			const x = Math.round(from[0] + ux * along - uz * s * half);
			const z = Math.round(from[2] + uz * along + ux * s * half);
			const y = Math.round(from[1] + ((to[1] - from[1]) * along) / length);
			w.box([x, y + 1, z], [x, y + 4, z], 'iron');
			w.set([x, y + 5, z], 'glow');
		}
	}
	w.anchor('viaduct', [from[0] + dx / 2, (from[1] + to[1]) / 2 + 6, from[2] + dz / 2]);
}

const FLAME = {
	core: { color: '#ffd98a', emissive: 3.4 },
	flame: { color: '#ff9433', emissive: 2.8 },
	tip: { color: '#f2501e', emissive: 2 },
};

/** Язык пламени: светлая сердцевина, рваный красный край. */
export function flame(radius: number, height: number): Model {
	const n = radius * 2 + 1;
	return model(
		{ size: [n, height, n], palette: FLAME, pivot: [radius + 0.5, 0, radius + 0.5] },
		(m) => {
			for (let y = 0; y < height; y++) {
				const k = y / height;
				// Внизу поуже, у четверти высоты шире всего, дальше — острый язык со сдвигом.
				const r = (radius + 0.4) * Math.min(1, 0.7 + k * 1.4) * (1 - k) ** 0.75;
				const shift = Math.sin(k * 5) * radius * 0.3;
				for (let x = 0; x < n; x++) {
					for (let z = 0; z < n; z++) {
						const d = Math.hypot(x - radius - shift, z - radius) / Math.max(0.6, r);
						if (d > 1) continue;
						const heat = d * 0.6 + k * 0.7;
						m.set([x, y, z], heat < 0.4 ? 'core' : heat < 0.8 ? 'flame' : 'tip');
					}
				}
			}
		},
	);
}

/** Сторожевая башня с сигнальным огнём. */
export function buildBeacon(w: WorldBuilder): void {
	const { x, z, top } = BEACON;
	spire(w, x, z - 3, top + 1, 5, 34, 'battlements', 'beacon');
	const y = top + 35;
	w.box([x - 1, y, z - 4], [x + 1, y, z - 2], 'ashlarDark');
	w.box([x - 1, y + 1, z - 4], [x + 1, y + 1, z - 2], 'ember');
	w.anchor('fire', [x + 0.5, y + 2, z - 2.5]);
}
