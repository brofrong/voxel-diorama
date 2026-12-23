import { type Field, sdf, type Vec3, type WorldBuilder } from '#sdk';

/** Утёс: круглый столб с плоской вершиной, книзу шире. */
export interface Crag {
	x: number;
	z: number;
	/** Радиус у вершины и высота вершины. */
	r: number;
	top: number;
	/** Насколько столб шире у подножия (доля радиуса). */
	flare?: number;
	/** Насколько вершина скруглена к краям, воксели. */
	dome?: number;
}

export const KEEP: Crag = { x: 158, z: 122, r: 35, top: 90, flare: 0.3 };
export const TOWN: Crag = { x: 122, z: 150, r: 24, top: 60, flare: 0.35 };
export const GATE: Crag = { x: 124, z: 104, r: 17, top: 72, flare: 0.35 };
export const REAR: Crag = { x: 182, z: 168, r: 22, top: 72, flare: 0.3 };
export const LOW: Crag = { x: 106, z: 128, r: 13, top: 40, flare: 0.4 };
export const BEACON: Crag = { x: 98, z: 36, r: 15, top: 70, flare: 0.45 };
export const HERMIT: Crag = { x: 46, z: 158, r: 16, top: 38, flare: 0.5 };
export const NEEDLES: Crag[] = [
	{ x: 200, z: 70, r: 11, top: 96, flare: 0.6, dome: 14 },
	{ x: 216, z: 96, r: 8, top: 62, flare: 0.6, dome: 10 },
	{ x: 70, z: 74, r: 6, top: 44, flare: 0.8, dome: 9 },
	{ x: 178, z: 36, r: 9, top: 58, flare: 0.7, dome: 10 },
	{ x: 86, z: 196, r: 8, top: 46, flare: 0.7, dome: 10 },
	{ x: 140, z: 206, r: 10, top: 56, flare: 0.7, dome: 11 },
];

/** Стены с вертикальными рёбрами: шум растянут по высоте, как у настоящих скальных столбов. */
function cragField(w: WorldBuilder, c: Crag): Field {
	const flare = c.flare ?? 0.3;
	return (x, y, z) => {
		const low = Math.max(0, 1 - y / c.top);
		const ribs =
			(w.noise.fbm(x / 9 + y / 70, z / 9 - y / 90, 3) - 0.5) * 9 +
			(w.noise.fbm(x / 30 + 50, z / 30 + y / 45, 2) - 0.5) * 12;
		const r = c.r * (1 + flare * low * low) + ribs * Math.min(1, 0.35 + low * 1.6);
		const d = Math.hypot(x - c.x, z - c.z);
		const crown = (c.dome ?? 0) * (d / c.r) ** 2;
		return Math.max(d - r, y - c.top + crown);
	};
}

export function raiseCrags(w: WorldBuilder): void {
	const strata = (depth: number, p: Vec3): string => {
		const band = p[1] + 7 * w.noise.fbm(p[0] / 26, p[2] / 26, 2);
		if (depth > 5) return 'rock';
		const k = ((band % 19) + 19) % 19;
		return k < 3 ? 'rockDark' : k < 5 ? 'rockLight' : k > 13 && k < 15 ? 'rockDark' : 'rock';
	};
	const main = sdf.smoothUnion(6, ...[KEEP, TOWN, GATE, REAR, LOW].map((c) => cragField(w, c)));
	w.sdf([60, 0, 60], [222, 91, 206], main, strata);
	for (const c of [BEACON, HERMIT, ...NEEDLES]) {
		const reach = c.r * (1 + (c.flare ?? 0.3)) + 10;
		w.sdf(
			[c.x - reach, 0, c.z - reach],
			[c.x + reach, c.top, c.z + reach],
			cragField(w, c),
			strata,
		);
	}
}

/** Уступы и вершины зарастают травой там, где сверху открыто небо. */
export function growTurf(w: WorldBuilder): void {
	for (let x = 0; x < w.size[0]; x++) {
		for (let z = 0; z < w.size[2]; z++) {
			const h = w.heightAt(x, z);
			if (h < 12 || !w.get([x, h, z])?.startsWith('rock')) continue;
			// Крутой склон остаётся голым.
			const steep = Math.max(
				Math.abs(h - w.heightAt(x + 1, z)),
				Math.abs(h - w.heightAt(x, z + 1)),
				Math.abs(h - w.heightAt(x - 1, z)),
			);
			if (steep > 3) continue;
			w.set([x, h, z], w.noise.value(x / 5, z / 5) > 0.55 ? 'turfLight' : 'turf');
			if (h > 1) w.set([x, h - 1, z], 'turf');
		}
	}
}

/** Дорога-лестница по точкам: насыпь снизу, свободный проход сверху. */
export function road(w: WorldBuilder, points: readonly Vec3[], half = 1.6): void {
	for (let i = 1; i < points.length; i++) {
		const [a, b] = [points[i - 1], points[i]];
		const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) * 2);
		for (let s = 0; s <= steps; s++) {
			const k = s / steps;
			const [px, py, pz] = [0, 1, 2].map((n) => a[n] + (b[n] - a[n]) * k);
			const y = Math.round(py);
			for (let x = Math.floor(px - half); x <= Math.ceil(px + half); x++) {
				for (let z = Math.floor(pz - half); z <= Math.ceil(pz + half); z++) {
					const d = Math.hypot(x - px, z - pz);
					if (d > half + 0.3) continue;
					w.clear([x, y + 1, z], [x, y + 6, z]);
					w.set([x, y, z], 'path');
					for (let k2 = y - 1; k2 > y - 14 && w.get([x, k2, z]) === null; k2--) {
						w.set([x, k2, z], 'ashlarDark');
					}
				}
			}
		}
	}
}

/** Водопад, который стекает по скале: в каждой строке вода лежит на поверхности камня. */
export function cascade(
	w: WorldBuilder,
	options: { x: number; z: number; width: number; top: number; name: string },
): void {
	const { z, width, top, name } = options;
	let lowest = options.x;
	// Русло, из которого вода переливается через край.
	w.box([options.x, top + 1, z - 1], [options.x + 5, top + 1, z + width], 'ashlarDark');
	w.box([options.x, top + 1, z], [options.x + 5, top + 1, z + width - 1], 'falls');
	for (let dz = -1; dz <= width; dz++) {
		let x = options.x;
		// Струи: у каждой свой оттенок сверху донизу, края то шире, то уже.
		const strand = ['falls', 'fallsLight', 'fallsDark'][w.rng.int(0, 2)];
		for (let y = top; y >= 0; y--) {
			const before = x;
			while (x > 2 && w.get([x, y, z + dz]) !== null) x--;
			const rim = dz < 0 || dz >= width;
			if (rim && w.noise.value(y / 5 + dz * 7, options.x) < 0.5) continue;
			const splash = before - x > 1 || y < 9 + w.rng.int(0, 5);
			for (let k = x; k <= Math.max(x, before); k++) {
				// Плёс на уступе: пена только под струёй и у кромки, дальше — рябь трёх оттенков.
				const pool = before - x > 2 && k < before - 1;
				const ripple = w.noise.value(k / 2.5, (z + dz) / 1.5);
				const calm = ripple > 0.6 ? 'fallsLight' : ripple < 0.4 ? 'fallsDark' : 'falls';
				const foamy = rim ? w.rng.chance(0.6) : splash && !pool;
				w.set([k, y, z + dz], foamy ? 'foam' : pool ? calm : strand);
			}
		}
		lowest = Math.min(lowest, x);
	}
	w.anchor(`${name}Top`, [options.x - 1, top + 1, z + width / 2]);
	w.anchor(`${name}Foot`, [lowest - 1, 12, z + width / 2]);
}

/** Облака у подножия: столбы вырастают из них, а не из ровного среза. */
export function lowClouds(w: WorldBuilder): void {
	const spots: Array<[number, number, number]> = [];
	for (let a = 0; a < 34; a++) {
		const angle = (a / 34) * Math.PI * 2;
		const d = w.rng.float(70, 108);
		spots.push([120 + Math.cos(angle) * d, w.rng.float(4, 9), 120 + Math.sin(angle) * d]);
	}
	for (const c of [KEEP, TOWN, GATE, REAR, BEACON, HERMIT, ...NEEDLES]) {
		for (let i = 0; i < 5; i++) {
			const angle = w.rng.float(0, Math.PI * 2);
			const d = c.r * 1.35 + w.rng.float(2, 9);
			spots.push([c.x + Math.cos(angle) * d, w.rng.float(4, 11), c.z + Math.sin(angle) * d]);
		}
	}
	for (const [x, y, z] of spots) {
		const r = w.rng.float(10, 19);
		w.blob([x, y, z], [r, r * 0.42, r * 0.85], 'cloud', { roughness: 0.35, scale: 7 });
	}
}

/** Жильё в скале: окна, балконы на подкосах и фонари на лицевой стороне утёсов. */
export function cliffHomes(
	w: WorldBuilder,
	area: { z: [number, number]; y: [number, number] },
	count: number,
): void {
	const taken: Array<[number, number]> = [];
	for (let i = 0; i < count * 60 && taken.length < count; i++) {
		const y = w.rng.int(area.y[0], area.y[1]);
		const z = w.rng.int(area.z[0], area.z[1]);
		if (taken.some(([a, b]) => Math.abs(a - y) < 7 && Math.abs(b - z) < 7)) continue;
		// Первый воксель со стороны зрителя.
		const front = (yy: number, zz: number): number => {
			for (let x = 60; x < 170; x++) if (w.get([x, yy, zz]) !== null) return x;
			return -1;
		};
		const x = front(y, z);
		if (x < 0 || !w.get([x, y, z])?.startsWith('rock')) continue;
		if (
			[-5, 0, 5].some(
				(d) =>
					w.get([front(y, z + d), y, z + d])?.startsWith('fall') ||
					w.get([front(y, z + d), y, z + d]) === 'foam',
			)
		)
			continue;
		const around = [front(y, z - 2), front(y, z + 2), front(y + 3, z), front(y - 2, z)];
		if (around.some((v) => v < 0 || Math.abs(v - x) > 2)) continue;
		taken.push([y, z]);
		const face = Math.min(x, ...around);
		w.box([face, y - 1, z - 1], [x + 1, y + 2, z + 1], 'ashlarDark');
		w.box([face - 1, y + 2, z - 2], [face, y + 2, z + 2], 'slate');
		w.box([face, y, z], [face, y + 1, z + (w.rng.chance(0.4) ? 1 : 0)], 'window');
		if (!w.rng.chance(0.55)) continue;
		// Балкон с фонарём.
		w.box([face - 4, y - 2, z - 3], [face, y - 2, z + 3], 'timber');
		w.box([face - 4, y - 1, z - 3], [face - 4, y - 1, z + 3], 'timber');
		for (const s of [-3, 3]) {
			w.line([face - 3, y - 3, z + s], [face, y - 6, z + s], 'timber');
			w.set([face - 4, y, z + s], 'timber');
		}
		w.set([face - 4, y + 1, z + (w.rng.chance(0.5) ? 3 : -3)], 'glow');
	}
}
