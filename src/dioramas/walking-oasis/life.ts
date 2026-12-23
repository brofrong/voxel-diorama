import { custom, type EntityInput, limbs, type Model, model, type Rig, rig, sdf } from '#sdk';

import { sandAt, SPEED } from './desert.ts';

const CLOTHS = ['#1fb0a8', '#c93b3b', '#f0a92f', '#33588f'] as const;
const camelSkin = (i: number) => ({
	fur: { color: ['#c08a52', '#d6a567', '#a87443'][i % 3], vary: 0.08 },
	dark: { color: '#6b4429', vary: 0.08 },
	rug: { color: CLOTHS[i % 4], vary: 0.05 },
	trim: '#f3dca6',
	pack: { color: CLOTHS[(i + 2) % 4], vary: 0.08 },
	robe: { color: CLOTHS[(i + 1) % 4], vary: 0.05 },
	skin: '#8a5637',
	lamp: { color: '#ffc46a', emissive: 2.6 },
});

/** Верблюд с тюками или всадником; морда — в +z. */
const camel = (i: number): Rig => {
	const palette = camelSkin(i);
	const leg = model({ size: [3, 14, 3], palette, pivot: [1.5, 13, 1.5] }, (m) => {
		m.box([0, 7, 0], [2, 13, 2], 'fur');
		m.box([1, 1, 1], [1, 7, 1], 'fur');
		m.box([0, 0, 0], [2, 1, 2], 'dark');
	});
	const body = model({ size: [15, 26, 24], palette, pivot: [7.5, 4, 12] }, (m) => {
		m.sdf(
			[3, 0, 0],
			[11, 16, 23],
			sdf.smoothUnion(
				3,
				sdf.ellipsoid([7.5, 5, 12], [4, 4.6, 10.5]),
				sdf.ellipsoid([7.5, 10, 11], [2.8, 4.6, 4.4]),
			),
			'fur',
		);
		// Попона с кистями и поклажа.
		for (let z = 6; z < 18; z++)
			for (const x of [3, 11]) m.box([x, 3, z], [x, 8, z], z % 3 === 0 || z === 6 ? 'trim' : 'rug');
		m.box([4, 9, 7], [10, 10, 16], 'rug');
		if (i % 3 === 1) {
			m.box([5, 11, 9], [9, 17, 13], 'robe');
			m.box([6, 18, 10], [8, 20, 12], 'skin');
			m.box([5, 21, 9], [9, 22, 13], 'trim');
			m.set([7, 23, 11], 'trim');
		} else {
			for (const x of [0, 11]) m.box([x, 4, 7], [x + 3, 9, 15], 'pack');
			m.box([4, 12, 7], [10, 16, 15], i % 3 ? 'pack' : 'trim');
			m.box([4, 14, 7], [10, 14, 15], 'dark');
		}
		if (i % 3 === 0) m.box([11, 10, 5], [12, 12, 6], 'lamp');
	});
	const head = model({ size: [5, 20, 16], palette, pivot: [2.5, 3, 2] }, (m) => {
		m.curve(
			[
				[2, 3, 1],
				[2, 5, 6],
				[2, 15, 8],
			],
			'fur',
			{ radius: 1.6, endRadius: 1.2 },
		);
		m.box([1, 14, 7], [3, 17, 11], 'fur');
		m.box([1, 14, 12], [3, 15, 14], 'fur');
		m.box([1, 13, 9], [3, 13, 10], 'rug');
		for (const x of [1, 3]) m.set([x, 18, 7], 'dark');
	});
	return rig({
		skeleton: 'custom',
		scale: 0.38,
		stride: 7.6,
		parts: {
			body: { model: body },
			head: { model: head, parent: 'body', at: [7.5, 6, 21] },
			fl: { model: leg, parent: 'body', at: [5, 4, 18] },
			fr: { model: leg, parent: 'body', at: [10, 4, 18] },
			bl: { model: leg, parent: 'body', at: [5, 4, 6] },
			br: { model: leg, parent: 'body', at: [10, 4, 6] },
		},
	});
};

const camels = [0, 1, 2, 3, 4, 5].map(camel);

/** Караван идёт с той же скоростью, что и шагоход, поэтому в кадре он почти стоит. */
export const caravan = (route: ReadonlyArray<readonly [number, number]>): EntityInput[] =>
	route.map(([x, z], i): EntityInput => ({
		id: `camel${i}`,
		rig: camels[i % camels.length],
		at: [x, 0, z],
		rotate: 90,
		animate: [
			custom((pose, t) => {
				const px = x + 1.6 * Math.sin(t * 0.3 + i * 1.7);
				pose.position[0] = px;
				pose.position[1] = sandAt(px, z, t) - 0.3 + 0.12 * Math.sin(t * 6.2 + i);
				pose.rotation[0] = -Math.atan2(sandAt(px + 3, z, t) - sandAt(px - 3, z, t), 6);
				pose.gait = 'walk';
				pose.stride = SPEED * t + i * 1.9;
			}),
			limbs({
				fl: ({ phase }) => [26 * Math.sin(phase * 6.283), 0, 0],
				bl: ({ phase }) => [26 * Math.sin(phase * 6.283 + 0.6), 0, 0],
				fr: ({ phase }) => [-26 * Math.sin(phase * 6.283), 0, 0],
				br: ({ phase }) => [-26 * Math.sin(phase * 6.283 + 0.6), 0, 0],
				head: ({ phase }) => [5 * Math.sin(phase * 12.566), 0, 0],
			}),
		],
	}));

const ribbon = (color: string, w: number, first: boolean): Model =>
	model(
		{
			size: [12, w, 1],
			scale: 0.5,
			pivot: [12, w / 2, 0.5],
			palette: { a: { color, vary: 0.05 }, b: { color: '#f8e8c4', vary: 0.03 } },
		},
		(m) => {
			m.box([0, 0, 0], [11, w - 1, 0], 'a');
			m.box([0, 0, 0], [11, 0, 0], 'b');
			m.box([0, w - 1, 0], [11, w - 1, 0], 'b');
			if (first) m.box([11, 0, 0], [11, w - 1, 0], 'b');
		},
	);

/** Длинный вымпел с башни: волна бежит от древка к хвосту. */
export function streamer(
	at: readonly [number, number, number],
	color: string,
	links: number,
	width: number,
	i: number,
): EntityInput {
	const parts: Record<string, { model: Model; parent?: string; at?: [number, number, number] }> =
		{};
	let last = width;
	for (let k = 0; k < links; k++) {
		const w = Math.max(3, Math.round(width * (1 - (0.65 * k) / links)));
		parts[`s${k}`] = {
			model: ribbon(color, w, k === 0),
			...(k > 0 ? { parent: `s${k - 1}`, at: [0, last / 2, 0.5] as [number, number, number] } : {}),
		};
		last = w;
	}
	const r = rig({ skeleton: 'custom', scale: 0.5, parts });
	return {
		rig: r,
		at: [at[0], at[1] - r.rootLift, at[2]],
		onClick: 'none',
		animate: limbs(
			Object.fromEntries(
				Object.keys(parts).map((name, k) => [
					name,
					({ t }: { t: number }) =>
						[
							0,
							(k ? 17 : 9) * Math.sin(t * 2.4 - k * 0.85 + i),
							(k ? 5 : 8) + 5 * Math.sin(t * 1.7 - k * 0.7 + i * 2),
						] as const,
				]),
			),
		),
	};
}
