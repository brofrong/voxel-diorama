import { defineDiorama, dust, fireflies, pointLight, smoke } from '#sdk';

import { divers, jellies, mantas, shoals, submarine } from './creatures.ts';
import { at, leviathan } from './leviathan.ts';
import { EYE, farSea, reef, seabed, WATER } from './sea.ts';
import { STAIR, stairAt, town } from './town.ts';

export default defineDiorama({
	meta: {
		title: 'Whalefall',
		createdAt: '2026-12-23',
		author: { model: 'Claude Opus 5.6', effort: 'high' },
		launchedBy: { name: 'Brofrong', url: 'https://github.com/brofrong' },
		description:
			'A leviathan came to rest on the sea floor, and a city moved in. Shell houses climb between its ribs, manta trams cross the spine, and every night the townsfolk keep its great heart burning.',
		tags: ['underwater', 'city', 'whale', 'fantasy', 'ocean'],
	},
	seed: 20077,
	size: [256, 176, 256],
	palette: {
		bone: { color: '#dccfae', vary: 0.045 },
		boneLight: { color: '#e9dec0', vary: 0.035 },
		boneDark: { color: '#c9bc99', vary: 0.045 },
		boneAlgae: { color: '#8fae8c', vary: 0.14 },
		algaeDark: { color: '#4f8570', vary: 0.14 },
		baleen: { color: '#8f5f2c', vary: 0.12 },
		baleenDark: { color: '#5f3d22', vary: 0.1 },
		baleenLight: { color: '#bd8440', vary: 0.1 },
		vein: { color: '#d8392c', emissive: 0.12, vary: 0.08 },
		veinDark: { color: '#9a1f24', emissive: 0.06, vary: 0.08 },
		heartGlow: { color: '#f4581c', emissive: 0.62, vary: 0.05 },
		heartHot: { color: '#ff8a24', emissive: 0.8, vary: 0.05 },
		heartCore: { color: '#ffae3c', emissive: 0.95, vary: 0.04 },
		heartVein: { color: '#b03a18', emissive: 0.4, vary: 0.06 },
		sand: { color: '#587f84', vary: 0.09 },
		sandPale: { color: '#709793', vary: 0.08 },
		sandDark: { color: '#446c78', vary: 0.1 },
		sandLit: { color: '#a3cfc0', emissive: 0.06, vary: 0.05 },
		pave: { color: '#c9b792', vary: 0.12 },
		paveLight: { color: '#e4d5b0', vary: 0.1 },
		wall: { color: '#8c8272', vary: 0.12 },
		wallDark: { color: '#5f625f', vary: 0.12 },
		wallLight: { color: '#a8a48f', vary: 0.1 },
		rock: { color: '#4d7480', vary: 0.12 },
		rockDark: { color: '#365864', vary: 0.12 },
		rockLight: { color: '#739a9c', vary: 0.12 },
		coral: { color: '#e8503c', vary: 0.09 },
		coralTip: { color: '#ffa07a', emissive: 0.1, vary: 0.07 },
		rose: { color: '#c2465f', vary: 0.09 },
		roseTip: { color: '#f59a92', emissive: 0.1, vary: 0.07 },
		ochreCoral: { color: '#e08a2c', vary: 0.09 },
		ochreTip: { color: '#ffd27a', emissive: 0.12, vary: 0.07 },
		plum: { color: '#5f4585', vary: 0.09 },
		plumTip: { color: '#8f78b4', emissive: 0.1, vary: 0.07 },
		ventGlow: { color: '#ffb35a', emissive: 1.4 },
		carpet: { color: '#a83c34', vary: 0.12 },
		kelp: { color: '#4a8f86', vary: 0.14 },
		kelpDark: { color: '#2b6468', vary: 0.14 },
		window: { color: '#ffae3e', emissive: 1.5 },
		timber: { color: '#6b4334', vary: 0.08 },
		lamp: { color: '#ffb244', emissive: 1.8 },
		lampDim: { color: '#ffb85a', emissive: 0.75 },
		lampCoral: { color: '#ff7a55', emissive: 1.6 },
	},
	build(w) {
		seabed(w);
		leviathan(w);
		town(w);
		reef(w);
	},
	entities: [
		...farSea,
		...mantas,
		...jellies,
		submarine,
		...shoals,
		// Горожане в медных шлемах: на лестнице, на дороге и у ворот.
		...divers([
			...[
				[16, 30, -2],
				[34, 22, 2],
				[44, 58, -2],
				[60, 40, 2.5],
				[52, 68, 1],
				[26, 46, 0],
				[12, 14, -1],
				[50, 38, -3],
			].map(([from, to, q]) => [from, to].map((l) => at(STAIR.s + q, stairAt(l) + 1, l))),
			[
				[195, 226],
				[190, 204],
				[190, 184],
			],
			[
				[150, 214],
				[188, 206],
				[190, 182],
			],
			[
				[96, 214],
				[60, 209],
			],
			[
				[120, 214],
				[84, 213],
			],
			[
				[70, 212],
				[52, 205],
			],
		]),
	],
	particles: [
		dust({ area: [20, 120, 236, 240], count: 260, color: '#bff2e6' }),
		fireflies({ area: [96, 70, 196, 170], count: 90, color: '#ffc46a' }),
		smoke({
			attachTo: 'sub',
			offset: [6, 9, 6],
			rate: 1.3,
			size: 'small',
			color: '#dffcf4',
			lifetime: 9,
		}),
	],
	lights: [
		pointLight({ at: 'heart', color: '#ff9a3c', intensity: 2300, distance: 160, flicker: true }),
		// Отсвет сердца на лестнице и фасадах со стороны зрителя.
		pointLight({ at: at(-8, 74, 40), color: '#ffa04c', intensity: 240, distance: 90 }),
		pointLight({ at: at(-46, 60, 44), color: '#ffa65a', intensity: 150, distance: 70 }),
		pointLight({ at: at(34, 52, 50), color: '#ffa65a', intensity: 80, distance: 70 }),
		// Пасть изнутри.
		pointLight({ at: at(102, 20, 0), color: '#ffa04c', intensity: 1100, distance: 70 }),
		pointLight({ at: at(86, 46, 16), color: '#ffb060', intensity: 50, distance: 30 }),
		pointLight({
			attachTo: 'sub',
			offset: [-14, -8, -16],
			color: '#ffe2a8',
			intensity: 350,
			distance: 60,
		}),
	],
	atmosphere: {
		time: { start: 21, speed: 0 },
		sky: 'gradient',
		haze: 0.35,
		fog: 0.0017,
		look: {
			key: { from: [-0.35, 1, 0.66], color: '#e2fff0', intensity: 3.7 },
			ambient: { sky: '#3f9fb8', ground: '#173f5c', intensity: 0.52 },
			zenith: WATER.zenith,
			horizon: WATER.horizon,
			exposure: 0.82,
		},
	},
	camera: {
		position: EYE,
		target: [131, 74, 120],
		autoRotate: false,
		captureTime: 2,
		tour: [
			// Вдоль лестницы — к сердцу; батискаф остаётся справа.
			{
				from: { position: [172, 34, 268], target: [156, 46, 140] },
				to: { position: [166, 70, 200], target: [146, 82, 108] },
				seconds: 9,
			},
			// Мимо пасти, вдоль уса, к глазнице.
			{
				from: { position: [18, 26, 262], target: [84, 34, 160] },
				to: { position: [60, 62, 238], target: [112, 56, 138] },
				seconds: 8,
			},
			// Со скатами над хребтом и отъезд на весь город.
			{
				from: { position: [250, 176, 250], target: [150, 90, 108] },
				to: { position: EYE, target: [131, 74, 120] },
				seconds: 11,
			},
		],
	},
	base: 'none',
});
