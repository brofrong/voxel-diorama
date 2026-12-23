import { sdf, type Vec3, type WorldBuilder } from '#sdk';

const CORALS = [
	['coral', 'coralTip'],
	['rose', 'roseTip'],
	['ochreCoral', 'ochreTip'],
	['plum', 'plumTip'],
] as const;

/** Коралл-куст: ветви делятся и светлеют к кончикам. */
export function branchCoral(w: WorldBuilder, [x, y, z]: Vec3, size: number, tone: number): void {
	const [body, tip] = CORALS[tone % CORALS.length];
	const grow = (p: Vec3, dir: Vec3, length: number, r: number, depth: number): void => {
		const q: Vec3 = [p[0] + dir[0] * length, p[1] + dir[1] * length, p[2] + dir[2] * length];
		w.curve([p, q], depth === 0 ? tip : body, { radius: r, endRadius: r * 0.78 });
		if (depth === 0) return;
		const count = depth > 1 ? 3 : 2;
		const turn = w.rng.float(0, Math.PI * 2);
		for (let i = 0; i < count; i++) {
			const a = turn + (i / count) * Math.PI * 2;
			const d: Vec3 = [dir[0] * 0.7 + Math.cos(a) * 0.62, 0.72, dir[2] * 0.7 + Math.sin(a) * 0.62];
			const n = Math.hypot(...d);
			grow(
				q,
				[d[0] / n, d[1] / n, d[2] / n],
				length * w.rng.float(0.68, 0.86),
				r * 0.74,
				depth - 1,
			);
		}
	};
	grow([x, y - 1, z], [0, 1, 0], size * 0.34, Math.max(0.8, size * 0.075), size > 12 ? 3 : 2);
}

/** Веер-горгонария: ветви в одной плоскости, повёрнутой к зрителю. */
export function fanCoral(
	w: WorldBuilder,
	[x, y, z]: Vec3,
	r: number,
	tone: number,
	yaw = 0.2,
): void {
	const [body, tip] = CORALS[tone % CORALS.length];
	const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
	const grow = (u: number, v: number, a: number, length: number, depth: number): void => {
		const [u1, v1] = [u + Math.sin(a) * length, v + Math.cos(a) * length];
		w.curve(
			[
				[x + u * c, y + v, z + u * s],
				[x + u1 * c, y + v1, z + u1 * s],
			],
			depth === 0 ? tip : body,
			{ radius: depth > 2 ? 1.2 : 0.5 },
		);
		if (depth === 0) return;
		for (const d of depth > 2 ? [-0.62, 0, 0.62] : [-0.36, 0.36])
			grow(u1, v1, a + d * w.rng.float(0.8, 1.15), length * w.rng.float(0.74, 0.92), depth - 1);
	};
	grow(0, -2, 0, r * 0.42, r > 8 ? 4 : 2);
}

/** Трубчатые губки: пучок труб с тлеющим жерлом. */
export function tubes(w: WorldBuilder, [x, y, z]: Vec3, size: number, tone: number): void {
	const [body, tip] = CORALS[tone % CORALS.length];
	for (let i = 0; i < 6; i++) {
		const a = i * 2.4;
		const d = 1.1 * Math.sqrt(i) * size * 0.16;
		const h = size * w.rng.float(0.5, 1);
		const r = Math.max(1.3, size * 0.1);
		const [px, pz] = [x + Math.cos(a) * d, z + Math.sin(a) * d];
		w.cone([px, y - 1, pz], r * 0.8, h, body, { top: r * 1.25 });
		w.cylinder([px, y - 1 + h, pz], r * 1.3, 1, tip);
		w.cylinder([px, y - 1 + h, pz], r * 0.6, 1, 'ventGlow');
	}
}

/** Мозговик: полусфера в извилинах. */
export function brain(w: WorldBuilder, [x, y, z]: Vec3, r: number, tone: number): void {
	const [body, tip] = CORALS[tone % CORALS.length];
	w.sdf(
		[x - r, y - 2, z - r],
		[x + r, y + r, z + r],
		sdf.ellipsoid([x, y - 1, z], [r, r * 0.8, r]),
		(_, p) =>
			Math.abs(w.noise.fbm(p[0] / 3.4 + p[1] / 5, p[2] / 3.4, 2) - 0.5) < 0.05 ? body : tip,
	);
}
