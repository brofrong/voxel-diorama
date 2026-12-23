import {
	blink,
	bob,
	custom,
	defineDiorama,
	dust,
	type EntityInput,
	pointLight,
	rain,
	spin,
	sway,
} from '#sdk';

import {
	books,
	candle,
	candleFlame,
	CUP,
	nightWindow,
	porcelain,
	table,
	tableLeaf,
	teaTag,
	trifles,
	wainscot,
	wallPanel,
} from './desk.ts';
import { bolt, cloud, lighthouse, sea, ship, spill } from './storm.ts';

/** Комната за сеткой мира: стены по бокам окна и продолжение стола заполняют кадр 16:9. */
const room = [
	...[-256, -128, 256, 384].flatMap((x): EntityInput[] => [
		{ model: wainscot, at: [x, -24, 0], onClick: 'none' },
		{ model: wallPanel, at: [x, 36, 0], onClick: 'none' },
		{ model: wallPanel, at: [x, 164, 0], onClick: 'none' },
		{ model: tableLeaf, at: [x, 1, 0], onClick: 'none' },
		{ model: tableLeaf, at: [x, 1, 128], onClick: 'none' },
	]),
	// Левая стена — для вида сбоку.
	...[128, 256, 384].flatMap((z): EntityInput[] => [
		{ model: wainscot, at: [-256, -24, z], rotate: 90, onClick: 'none' },
		{ model: wallPanel, at: [-256, 36, z], rotate: 90, onClick: 'none' },
		{ model: wallPanel, at: [-256, 164, z], rotate: 90, onClick: 'none' },
	]),
];

export default defineDiorama({
	meta: {
		title: 'Storm in a Teacup',
		createdAt: '2026-12-23',
		author: { model: 'Claude Opus 5.6', effort: 'high' },
		launchedBy: { name: 'Brofrong', url: 'https://github.com/brofrong' },
		description:
			'Past midnight on a quiet writing desk, the tea has opinions. A tiny brig climbs a great wave, a lighthouse holds out on a sugar cube, and the candle pretends not to notice.',
		tags: ['ocean', 'storm', 'tea', 'miniature', 'night'],
	},
	seed: 1831,
	size: [256, 216, 240],
	palette: {
		oak: { color: '#8a5836', vary: 0.12 },
		oakLight: { color: '#a56f45', vary: 0.12 },
		oakDark: { color: '#633d27', vary: 0.12 },
		china: { color: '#f1ece2', vary: 0.02 },
		chinaShade: { color: '#d9d2c6', vary: 0.02 },
		chinaBright: { color: '#fbf7ee', vary: 0.02 },
		cobalt: { color: '#2b4fa8', vary: 0.08 },
		gold: { color: '#e2b04c', vary: 0.06 },
		seaDeep: { color: '#123a66', vary: 0.1 },
		seaMid: { color: '#1f629c', vary: 0.1 },
		seaPale: { color: '#7fc0dd', vary: 0.08 },
		foamBlue: { color: '#bfe0ee', vary: 0.05 },
		foam: { color: '#f3f8f7', vary: 0.04 },
		cloudLow: { color: '#4f4f74', vary: 0.06 },
		cloudDark: { color: '#33324f', vary: 0.06 },
		cloudMid: { color: '#74759c', vary: 0.06 },
		cloudTop: { color: '#b3b4d6', vary: 0.05 },
		sugar: { color: '#f8f4ea', vary: 0.13 },
		sugarWarm: { color: '#efe2c8', vary: 0.12 },
		lampRed: { color: '#cf3a32', vary: 0.05 },
		glow: { color: '#ffd27a', emissive: 3 },
		beacon: { color: '#fff0b8', emissive: 6 },
		brass: { color: '#c08a3c', vary: 0.08 },
		wax: { color: '#f2cf96', emissive: 0.07, vary: 0.03 },
		waxWarm: { color: '#f8dcae', emissive: 0.2, vary: 0.03 },
		waxLit: { color: '#ffd9a0', emissive: 0.5, vary: 0.03 },
		ink: '#24212b',
		silver: { color: '#c3c9d4', vary: 0.05 },
		biscuit: { color: '#d99f58', vary: 0.14 },
		biscuitDark: { color: '#b3783c', vary: 0.12 },
		chocolate: { color: '#4a2a1e', vary: 0.08 },
		paper: { color: '#efe0bd', vary: 0.05 },
		paperDark: { color: '#d3bf95', vary: 0.05 },
		leatherRed: { color: '#8f2f33', vary: 0.08 },
		leatherRedDark: { color: '#6d2229', vary: 0.08 },
		leatherGreen: { color: '#2f6650', vary: 0.08 },
		leatherGreenDark: { color: '#234c3d', vary: 0.08 },
		leatherBlue: { color: '#35497d', vary: 0.08 },
		leatherBlueDark: { color: '#27365f', vary: 0.08 },
		nightHigh: { color: '#1b2350', emissive: 0.35, vary: 0.05 },
		nightMid: { color: '#2b3a76', emissive: 0.45, vary: 0.05 },
		nightLow: { color: '#4d5a9c', emissive: 0.5, vary: 0.05 },
		moonHalo: { color: '#6675b8', emissive: 0.55, vary: 0.04 },
		moon: { color: '#ffeec4', emissive: 1.25, vary: 0.02 },
		moonDark: { color: '#dcc698', emissive: 0.95, vary: 0.03 },
		hillFar: { color: '#27315f', emissive: 0.25, vary: 0.05 },
		hillNear: { color: '#141a38', emissive: 0.1, vary: 0.05 },
		frame: { color: '#5a3a2a', vary: 0.09 },
		frameLight: { color: '#7a5038', vary: 0.09 },
		velvet: { color: '#7d2338', vary: 0.05 },
		velvetLight: { color: '#9c3046', vary: 0.05 },
		velvetDark: { color: '#54182b', vary: 0.05 },
	},
	build(w) {
		table(w);
		nightWindow(w);
		books(w);
		porcelain(w);
		sea(w);
		spill(w);
		lighthouse(w);
		cloud(w);
		candle(w, [226, 7, 66]);
		trifles(w);
		teaTag(w);
	},
	entities: [
		...room,
		{
			id: 'ship',
			model: ship,
			at: [CUP.x + 14, CUP.sea + 3, CUP.z + 24],
			animate: [
				custom((pose, t) => {
					pose.position[1] += 1.6 * Math.sin(t * 1.3);
					pose.rotation[2] = -0.3 + 0.12 * Math.sin(t * 1.3 + 0.8);
					pose.rotation[0] = 0.1 * Math.sin(t * 0.9);
					pose.rotation[1] = -0.6;
				}),
			],
		},
		{
			id: 'bolt',
			rig: bolt,
			at: 'bolt',
			onClick: 'none',
			animate: blink({ on: 1.2, every: 7, at: 1.3, stutter: true }),
		},
		{
			model: candleFlame,
			at: 'wick',
			onClick: 'none',
			animate: [sway({}), bob({ amp: 0.3, period: 0.9 }), spin({ speed: 0.2 })],
		},
	],
	particles: [
		rain({
			area: [CUP.x - 50, CUP.z - 46, CUP.x + 56, CUP.z + 42],
			intensity: 2,
			top: 160,
			scale: 10,
			color: '#cfe0ff',
		}),
		dust({ area: [150, 30, 255, 200], count: 90, color: '#ffc987' }),
	],
	lights: [
		pointLight({
			at: [226, 100, 70],
			color: '#ffa04c',
			intensity: 20000,
			distance: 420,
			flicker: true,
		}),
		pointLight({
			attachTo: 'bolt',
			offset: [-4, -34, 10],
			color: '#a9bcff',
			intensity: 3500,
			distance: 220,
		}),
		// Настольная лампа за кадром: тёплый свет спереди справа.
		pointLight({ at: [262, 120, 214], color: '#ff8c3a', intensity: 11000, distance: 400 }),
		// Отсвет свечи на ручке и правом боку чашки.
		pointLight({ at: [244, 92, 206], color: '#ff8c20', intensity: 12000, distance: 170 }),
		pointLight({ at: 'beacon', color: '#ffe7a0', intensity: 420, distance: 90 }),
	],
	atmosphere: {
		time: { start: 21, speed: 0 },
		sky: 'gradient',
		haze: 0.2,
		look: {
			// Луна из окна: холодный свет сзади слева рисует кромку волны и тучи.
			key: { from: [-0.24, 0.75, 0.6], color: '#a9bcff', intensity: 1.1 },
			ambient: { sky: '#7d84c4', ground: '#7a5140', intensity: 0.9 },
			zenith: '#0b1030',
			horizon: '#2c2036',
			exposure: 1.15,
		},
	},
	camera: {
		position: [184, 160, 390],
		target: [134, 97, 104],
		autoRotate: false,
		tour: [
			// Над столом: свеча, книги, вся чашка целиком.
			{
				from: { position: [70, 140, 390], target: [118, 92, 104] },
				to: { position: [184, 160, 390], target: [134, 97, 104] },
				seconds: 8,
			},
			// На уровне моря, под гребень.
			{
				from: { position: [212, 104, 208], target: [144, 92, 120] },
				to: { position: [160, 98, 208], target: [134, 96, 112] },
				seconds: 8,
			},
			// Из-за свечи на маяк и вогнутую стену волны.
			{
				from: { position: [300, 150, 60], target: [172, 98, 106] },
				to: { position: [262, 122, 108], target: [150, 98, 112] },
				seconds: 8,
			},
		],
	},
	base: 'none',
});
