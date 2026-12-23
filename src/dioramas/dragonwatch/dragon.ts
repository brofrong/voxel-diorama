import { type Behaviour, limbs, type Model, model, type Rig, rig, sdf } from '#sdk';

const HIDE = {
	hide: { color: '#7a2230', vary: 0.12 },
	back: { color: '#4b1524', vary: 0.12 },
	belly: { color: '#d9a066', vary: 0.08 },
	membrane: { color: '#c24a2e', emissive: 0.12, vary: 0.1 },
	bone: '#e7d3b0',
	eye: { color: '#ffd23c', emissive: 3 },
	fire: { color: '#ff8a2a', emissive: 4 },
};

/** Шкура по высоте: светлое брюхо, тёмный хребет. */
const skin =
	(belly: number, back: number) =>
	(_: number, p: readonly number[]): string =>
		p[1] < belly ? 'belly' : p[1] >= back ? 'back' : 'hide';

/** Туловище вдоль z: грудь впереди (+z), таз сзади. */
const body = model({ size: [20, 20, 40], palette: HIDE, pivot: [10, 10, 22] }, (m) => {
	const f = sdf.smoothUnion(
		5,
		sdf.ellipsoid([10, 10, 25], [7.5, 7.5, 11]),
		sdf.ellipsoid([10, 9.5, 12], [5.5, 5.5, 10]),
		sdf.capsule([10, 11, 30], [10, 14, 38], 5, 3.6),
		// Поджатые лапы.
		sdf.capsule([4.5, 7, 28], [3.5, 2.5, 23], 2.2, 1.3),
		sdf.capsule([15.5, 7, 28], [16.5, 2.5, 23], 2.2, 1.3),
		sdf.capsule([5.5, 7, 11], [4.5, 2.5, 5], 2.6, 1.4),
		sdf.capsule([14.5, 7, 11], [15.5, 2.5, 5], 2.6, 1.4),
	);
	m.sdf([0, 0, 0], [19, 19, 39], f, skin(6.5, 14));
	for (let z = 4; z < 38; z += 4) m.box([9, 15, z], [10, 17, z + 1], 'bone');
});

/** Шея с головой: выгнута дугой, пасть приоткрыта, внутри жар. */
const head = model({ size: [18, 26, 40], palette: HIDE, pivot: [9, 5, 2] }, (m) => {
	const f = sdf.smoothUnion(
		3,
		sdf.capsule([9, 5, 1], [9, 11, 9], 4, 3.3),
		sdf.capsule([9, 11, 9], [9, 16, 18], 3.3, 2.8),
		sdf.ellipsoid([9, 17, 24], [4.6, 3.8, 5.5]),
		sdf.box([9, 17, 32], [2.8, 1.7, 5.5], 1),
	);
	const jaw = sdf.capsule([9, 14, 24], [9, 11.5, 34], 2.4, 1.3);
	m.sdf([0, 0, 0], [17, 25, 39], f, skin(8, 18));
	m.sdf([0, 0, 0], [17, 25, 39], jaw, 'hide');
	m.box([8, 14, 27], [9, 14, 33], 'fire');
	m.sdf([0, 0, 0], [17, 25, 39], sdf.capsule([5.5, 20, 22], [3, 24, 12], 1.3, 0.6), 'bone');
	m.sdf([0, 0, 0], [17, 25, 39], sdf.capsule([12.5, 20, 22], [15, 24, 12], 1.3, 0.6), 'bone');
	for (const x of [4, 13]) m.box([x, 18, 26], [x, 18, 27], 'eye');
	for (const x of [7, 10]) for (const z of [30, 33, 36]) m.set([x, 14, z], 'bone');
	for (let i = 0; i < 4; i++) m.box([8, 10 + i * 3, 4 + i * 4], [9, 12 + i * 3, 4 + i * 4], 'bone');
});

/** Звено хвоста: конус назад (−z), pivot у толстого конца. */
const tail = (length: number, r0: number, r1: number, tip = false): Model => {
	const size = Math.ceil(r0 * 2) + (tip ? 6 : 2);
	const c = size / 2;
	return model({ size: [size, size, length], palette: HIDE, pivot: [c, c, length - 1] }, (m) => {
		const end: [number, number, number] = [size - 1, size - 1, length - 1];
		m.sdf(
			[0, 0, 0],
			end,
			sdf.capsule([c, c, length - r0], [c, c, tip ? 6 : r1], r0, r1),
			skin(c - r0 * 0.4, c + r0 * 0.55),
		);
		// Стреловидный кончик.
		if (tip) {
			for (let z = 0; z < 8; z++) {
				const w = z < 5 ? z * 0.9 : (8 - z) * 1.4;
				m.box(
					[Math.round(c - w), Math.floor(c), z],
					[Math.round(c + w) - 1, Math.floor(c), z],
					'back',
				);
			}
		}
	});
};

/** Половина крыла: кости-пальцы и перепонка с вырезанным фестонами краем. side: +1 — левое (+x). */
const wing = (side: 1 | -1, outer: boolean): Model => {
	const [w, d] = outer ? [38, 40] : [26, 36];
	const X = (x: number): number => (side > 0 ? x : w - 1 - x);
	return model({ size: [w, 5, d], palette: HIDE, pivot: [side > 0 ? 0 : w, 2, d - 6] }, (m) => {
		const front = (x: number): number =>
			outer ? d - 6 - (x / w) ** 1.6 * 20 : d - 6 + (x / w) * 3;
		const rays = outer ? [0, 0.42, 0.78, 1] : [0, 1];
		const rear = (x: number): number => {
			const k = x / (w - 1);
			if (!outer) return 4 + 4 * Math.sin(Math.PI * k);
			// Между пальцами край подбирается дугой.
			const i = Math.min(
				2,
				rays.findLastIndex((r) => k >= r),
			);
			const local = (k - rays[i]) / (rays[i + 1] - rays[i]);
			return 4 + k * k * 12 + 6 * Math.sin(Math.PI * local);
		};
		for (let x = 0; x < w; x++) {
			for (let z = 0; z < d; z++) {
				if (z >= rear(x) && z <= front(x)) m.set([X(x), 2, z], 'membrane');
			}
			const z = Math.round(front(x));
			m.box([X(x), 2, z], [X(x), 3, Math.min(d - 1, z + 1)], 'back');
		}
		for (const k of rays) {
			const x = k * (w - 1);
			m.curve(
				[
					[X(outer ? 0 : x), 2, outer ? front(0) : front(x)],
					[X((outer ? 0.55 : 1) * x), 2, (front(x) + rear(x)) / 2 + (outer ? 6 : 0)],
					[X(x), 2, rear(x) + 1],
				],
				'hide',
			);
		}
		if (!outer) return;
		m.box([X(0), 3, d - 5], [X(1), 4, d - 2], 'bone');
	});
};

export const dragon: Rig = rig({
	skeleton: 'custom',
	scale: 1,
	parts: {
		body: { model: body },
		head: { model: head, parent: 'body', at: [10, 14, 36] },
		tail1: { model: tail(20, 4.6, 3.4), parent: 'body', at: [10, 9.5, 5] },
		tail2: { model: tail(20, 3.6, 2.2), parent: 'tail1', at: [6, 6, 2] },
		tail3: { model: tail(24, 2.4, 0.9, true), parent: 'tail2', at: [5, 5, 2] },
		wingL: { model: wing(1, false), parent: 'body', at: [15, 14, 30] },
		wingR: { model: wing(-1, false), parent: 'body', at: [5, 14, 30] },
		tipL: { model: wing(1, true), parent: 'wingL', at: [25, 2, 30] },
		tipR: { model: wing(-1, true), parent: 'wingR', at: [1, 2, 30] },
	},
});

/** Тяжёлые взмахи: плечо ведёт, кисть отстаёт; хвост и шея идут волной. */
export const dragonFlight: Behaviour = limbs({
	body: ({ t }) => [-4 + 3 * Math.sin(t * 2.2 + 3.4), 0, 0],
	wingL: ({ t }) => [0, 0, 10 + 26 * Math.sin(t * 2.2 + 2.5)],
	wingR: ({ t }) => [0, 0, -10 - 26 * Math.sin(t * 2.2 + 2.5)],
	tipL: ({ t }) => [0, 0, -12 + 26 * Math.sin(t * 2.2 + 1.7)],
	tipR: ({ t }) => [0, 0, 12 - 26 * Math.sin(t * 2.2 + 1.7)],
	head: ({ t }) => [-6 + 5 * Math.sin(t * 1.1), 9 * Math.sin(t * 0.7), 0],
	tail1: ({ t }) => [5 * Math.sin(t * 2.2 - 1), 10 * Math.sin(t * 1.3), 0],
	tail2: ({ t }) => [6 * Math.sin(t * 2.2 - 1.8), 12 * Math.sin(t * 1.3 - 0.8), 0],
	tail3: ({ t }) => [7 * Math.sin(t * 2.2 - 2.6), 14 * Math.sin(t * 1.3 - 1.6), 0],
});
