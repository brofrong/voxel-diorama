import { bob, custom, defineDiorama, dust, type EntityInput, pointLight, pour } from '#sdk';

import { buzz, errand, freighter, guard, haul, queen, trumpeter, workers } from './bees.ts';
import { cathedral } from './cathedral.ts';
import { flower, HEART, onPath, PATH_ANGLE } from './flower.ts';
import { dew, lawn, leaves, meadow } from './garden.ts';

const FACE = (PATH_ANGLE * 180) / Math.PI;

/** Почётный караул вдоль медовой реки. */
const court = [0.3, 0.5, 0.7, 0.9].flatMap((u): EntityInput[] =>
	[-1, 1].map((s) => {
		const [x, y, z] = onPath(u, s * (18 + u * 7));
		return {
			model: guard,
			at: [x, y + 1, z],
			rotate: FACE - s * 24,
			animate: bob({ amp: 0.12, period: 2 }),
		};
	}),
);

export default defineDiorama({
	meta: {
		title: 'Coronation at Bloomspire',
		createdAt: '2026-12-23',
		author: { model: 'Claude Opus 5.6', effort: 'high' },
		launchedBy: { name: 'Brofrong', url: 'https://github.com/brofrong' },
		description:
			'At the heart of a colossal peony stands a cathedral of living honeycomb. The morning sun lights every cell, a river of honey runs down the petal road, and the last bumblebee freighter arrives just in time to crown a queen.',
		tags: ['bees', 'flowers', 'cathedral', 'honey', 'morning'],
	},
	seed: 77,
	size: [256, 256, 256],
	palette: {
		wax: { color: '#bb7820', vary: 0.09 },
		waxLight: { color: '#e2a546', vary: 0.07 },
		waxDark: { color: '#7d4716', vary: 0.1 },
		spire: { color: '#ffe3a0', emissive: 0.06, vary: 0.05 },
		spireShade: { color: '#e0a23c', vary: 0.07 },
		waxCap: { color: '#ffe2a6', emissive: 0.07, vary: 0.06 },
		cell: { color: '#ff8f12', emissive: 0.36, vary: 0.1 },
		cellBright: { color: '#ffb02a', emissive: 0.72, vary: 0.08 },
		cellDim: { color: '#cf6a12', emissive: 0.16, vary: 0.1 },
		cellDark: { color: '#8a4414', vary: 0.12 },
		altar: { color: '#fff0b4', emissive: 1.44 },
		gold: { color: '#e39a1c', emissive: 0.04, vary: 0.08 },
		goldLight: { color: '#ffd75e', emissive: 0.11, vary: 0.06 },
		honey: { color: '#ff9a12', emissive: 0.36, vary: 0.08 },
		honeyLight: { color: '#ffb52c', emissive: 0.54, vary: 0.08 },
		honeyShine: { color: '#ffe08a', emissive: 0.79, vary: 0.05 },
		honeyDeep: { color: '#d96f0a', emissive: 0.25, vary: 0.08 },
		glassRose: { color: '#ff3d84', emissive: 0.79 },
		glassPink: { color: '#ff8fbe', emissive: 0.79 },
		glassLilac: { color: '#a46bff', emissive: 0.79 },
		glassTeal: { color: '#38cfd8', emissive: 0.72 },
		glassGold: { color: '#ffd24a', emissive: 1.08 },
		royal: { color: '#8a3fd0', emissive: 0.07, vary: 0.04 },
		rose: { color: '#ff4f8f', emissive: 0.07, vary: 0.04 },
		velvet: { color: '#64203a', vary: 0.05 },
		velvetDark: { color: '#3a1226', vary: 0.05 },
		turf: { color: '#62ad42', vary: 0.12 },
		turfDark: { color: '#45903e', vary: 0.12 },
		turfLight: { color: '#93d052', vary: 0.12 },
		soil: { color: '#a58a4c', vary: 0.12 },
		royalCloth: { color: '#7a35b8', vary: 0.06 },
		pinkDeep: { color: '#c22c72', emissive: 0.14, vary: 0.07 },
		pinkRich: { color: '#ea4f93', emissive: 0.17, vary: 0.07 },
		pink: { color: '#ff7fb2', emissive: 0.19, vary: 0.06 },
		pinkLight: { color: '#ffa9cb', emissive: 0.22, vary: 0.05 },
		pinkPale: { color: '#ffd3e3', emissive: 0.26, vary: 0.04 },
		lilacDeep: { color: '#7440bd', emissive: 0.12, vary: 0.07 },
		lilacRich: { color: '#9562de', emissive: 0.14, vary: 0.07 },
		lilac: { color: '#b48af2', emissive: 0.16, vary: 0.06 },
		lilacLight: { color: '#d0b2ff', emissive: 0.19, vary: 0.05 },
		lilacPale: { color: '#ecdcff', emissive: 0.24, vary: 0.04 },
		pollen: { color: '#f0a92a', vary: 0.14 },
		pollenLight: { color: '#ffd057', vary: 0.12 },
		pollenDark: { color: '#c97e1c', vary: 0.12 },
		stalk: { color: '#ffe9a8', emissive: 0.07, vary: 0.05 },
		anther: { color: '#ff9f1e', emissive: 0.36, vary: 0.12 },
		antherLight: { color: '#ffd04a', emissive: 0.58, vary: 0.1 },
		leafDark: { color: '#45953c', vary: 0.1 },
		leaf: { color: '#62b344', vary: 0.1 },
		leafLight: { color: '#8bcd50', vary: 0.09 },
		leafSun: { color: '#b2e067', emissive: 0.06, vary: 0.07 },
		dew: { color: '#9fd8ff', kind: 'glass' },
		dewFocus: { color: '#fff6c8', emissive: 0.86 },
		dewGlint: { color: '#ffffff', emissive: 1.8 },
	},
	build(w) {
		lawn(w);
		leaves(w);
		flower(w);
		cathedral(w);
		dew(w, onPath(0.6, -25), 4.6);
		dew(w, onPath(0.86, 19), 3.4);
		// Роса на лепестках и листьях: [x, z, радиус].
		for (const [x, z, r] of [
			[54, 176, 5.5],
			[70, 152, 3],
			[196, 168, 4.5],
			[214, 150, 3],
			[92, 210, 3.6],
			[172, 206, 5],
			[42, 196, 6],
			[66, 190, 3],
			[208, 196, 4],
		])
			dew(w, [x, w.heightAt(x, z), z], r);
	},
	entities: [
		...meadow(),
		...court,
		{
			id: 'queen',
			model: queen,
			at: 'throne',
			rotate: FACE,
			animate: bob({ amp: 0.15, period: 3 }),
		},
		{ model: trumpeter, at: [HEART[0] - 13, HEART[1] + 1, HEART[2] + 50], rotate: 20 },
		{ model: trumpeter, at: [HEART[0] + 13, HEART[1] + 1, HEART[2] + 50], rotate: -10 },
		{
			id: 'freighter',
			rig: freighter,
			at: [226, 138, 186],
			animate: [
				custom((pose, t) => {
					pose.position[0] += 5 * Math.sin(t * 0.35);
					pose.position[1] += 3 * Math.sin(t * 0.9);
					pose.rotation[0] = 0.08 + 0.05 * Math.sin(t * 0.9 + 1);
					pose.rotation[1] = -0.85 + 0.06 * Math.sin(t * 0.4);
					pose.rotation[2] = 0.06 * Math.sin(t * 0.7);
				}),
				haul,
			],
		},
		{
			rig: workers[0],
			count: 9,
			animate: [errand([128, 150, 112], 74, 62, 16, 0.22, 0.4), buzz(28, 34, 42)],
		},
		{
			rig: workers[1],
			count: 8,
			animate: [errand([124, 190, 112], 46, 44, 12, -0.3, 1), buzz(28, 34, 42)],
		},
		// Караван из-за солнца: длинная цепочка сборщиков.
		{
			rig: workers[1],
			count: 15,
			animate: [errand([-60, 176, 20], 150, 90, 14, 0.09, 0.2), buzz(28, 34, 42)],
		},
		{
			rig: workers[0],
			count: 7,
			animate: [errand([120, 104, 176], 66, 26, 9, 0.26, 2), buzz(28, 34, 42)],
		},
	],
	particles: [
		pour({ at: 'spill', rate: 60, color: '#ffc04a', lifetime: 2.4 }),
		dust({ area: [10, 20, 246, 250], count: 160, color: '#fff0b0' }),
	],
	lights: [
		pointLight({ at: 'portal', color: '#ffc861', intensity: 260, distance: 45 }),
		pointLight({
			attachTo: 'freighter',
			offset: [0, -26, 6],
			color: '#ffa630',
			intensity: 600,
			distance: 60,
		}),
	],
	atmosphere: {
		time: { start: 8.5, speed: 0 },
		sky: 'gradient',
		haze: 0.4,
		look: {
			key: { from: [-0.85, 0.52, 0.14], color: '#ffdf9e', intensity: 2.9 },
			ambient: { sky: '#bcd8ff', ground: '#d99a8a', intensity: 0.68 },
			zenith: '#0c63e6',
			horizon: '#6fc8ff',
			exposure: 1.55,
		},
	},
	camera: {
		position: [186, 154, 512],
		target: [139, 120, 112],
		autoRotate: false,
		tour: [
			// С высоты солнца вниз к цветку.
			{
				from: { position: [-60, 236, 470], target: [128, 140, 112] },
				to: { position: [186, 154, 512], target: [139, 120, 112] },
				seconds: 9,
			},
			// Над медовой рекой к королеве.
			{
				from: { position: [150, 104, 300], target: [130, 100, 150] },
				to: { position: [136, 106, 238], target: [128, 104, 150] },
				seconds: 8,
			},
			// Вокруг башен вслед за грузовиком.
			{
				from: { position: [330, 170, 330], target: [190, 140, 150] },
				to: { position: [40, 210, 300], target: [130, 160, 112] },
				seconds: 10,
			},
		],
	},
	base: 'none',
});
