import { defineDiorama, dust, flock, pointLight, pour, prefabs, smoke } from '#sdk';

import { city } from './city.ts';
import { CAPTURE, clouds, CX, CZ, dunes, oases, relics, sunDisc } from './desert.ts';
import { caravan, streamer } from './life.ts';
import { carapace, footfalls, legs, neckAndHead, RIM, STEPS, tail } from './walker.ts';

export default defineDiorama({
	meta: {
		title: 'The Walking Oasis',
		createdAt: '2026-12-23',
		author: { model: 'Claude Opus 5.6', effort: 'high' },
		launchedBy: { name: 'Brofrong', url: 'https://github.com/brofrong' },
		description:
			'The last spring in the desert does not stay put. It rides on the shell of a colossal tortoise, under a whole bazaar, and every footprint it fills grows into an oasis for the caravans that follow.',
		tags: ['desert', 'tortoise', 'bazaar', 'caravan', 'sunset'],
	},
	seed: 77,
	size: [256, 216, 192],
	palette: {
		hull: { color: '#96714a', vary: 0.09 },
		hullLight: { color: '#d6a066', vary: 0.08 },
		hullDark: { color: '#5f4a38', vary: 0.09 },
		hullMid: { color: '#b58754', vary: 0.09 },
		moss: { color: '#6f9a48', vary: 0.14 },
		wetSand: { color: '#8a5a3a', vary: 0.07 },
		dampSand: { color: '#b5804f', vary: 0.07 },
		scute: { color: '#a19a5c', vary: 0.1 },
		scuteLight: { color: '#cbbf7c', vary: 0.1 },
		scuteDark: { color: '#6f6f48', vary: 0.1 },
		brass: { color: '#e6b356', vary: 0.08 },
		brassDark: { color: '#96682c', vary: 0.09 },
		tile: { color: '#1fa9a3', vary: 0.1 },
		adobe: { color: '#d9a26a', vary: 0.08 },
		adobeLight: { color: '#efd3a0', vary: 0.07 },
		adobeDark: { color: '#bb7c4d', vary: 0.08 },
		pave: { color: '#dcb27c', vary: 0.08 },
		paveDark: { color: '#c1925f', vary: 0.08 },
		cream: { color: '#f8ead0', vary: 0.04 },
		glaze: { color: '#23b5ac', vary: 0.12 },
		glazeDark: { color: '#13818c', vary: 0.12 },
		glazeLight: { color: '#7fe3d0', vary: 0.08 },
		cobalt: { color: '#255e9e', vary: 0.1 },
		gilt: { color: '#f2bd4c', vary: 0.07 },
		lit: { color: '#ffbf5c', emissive: 2 },
		dark: '#4a3028',
		beam: { color: '#6b4429', vary: 0.08 },
		basket: { color: '#a8743f', vary: 0.14 },
		flagRed: { color: '#d2403a', vary: 0.05 },
		flagGold: { color: '#f4b23c', vary: 0.05 },
		spring: { color: '#37c4c0', emissive: 0.1, vary: 0.08 },
		springLight: { color: '#7fe0d8', emissive: 0.1, vary: 0.07 },
		springDeep: { color: '#1f9fa8', emissive: 0.1, vary: 0.08 },
		fall: { color: '#62d2d0', kind: 'water', emissive: 0.08 },
		fallPale: { color: '#a5ebe4', kind: 'water', emissive: 0.08 },
		fallDeep: { color: '#31b3ba', kind: 'water', emissive: 0.08 },
		foam: { color: '#dff7f2', emissive: 0.06, vary: 0.04 },
	},
	build(w) {
		carapace(w);
		city(w);
	},
	entities: [
		...sunDisc([CX - 520, 290, CZ - 995], 24),
		...clouds(),
		...dunes(),
		...oases(),
		...relics(),
		...legs(),
		...footfalls(),
		neckAndHead(),
		tail(),
		...caravan([
			[40, 167],
			[22, 172],
			[9, 165],
			[-9, 173],
			[-23, 168],
			[-42, 176],
			[-54, 169],
		]),
		streamer([153, 201, 102], '#c93b3b', 9, 9, 0),
		streamer([95, 178, 102], '#f0a92f', 7, 7, 1),
		streamer([168, 156, 110], '#1fb0a8', 7, 7, 2),
		{
			id: 'birds',
			rig: prefabs.bird(),
			count: 12,
			animate: flock({ center: [70, 172, 120], radius: 40 }),
		},
	],
	particles: [
		pour({ at: 'spoutNear', rate: 40, lifetime: 4, size: 'large' }),
		pour({ at: 'spoutOff', rate: 30, lifetime: 4, size: 'large' }),
		smoke({ at: 'splashNear', rate: 40, color: '#eafffa', size: 'large', lifetime: 3 }),
		...STEPS.flatMap((attachTo) =>
			[-9, 0, 9].map((dx) =>
				smoke({
					attachTo,
					offset: [dx, 0, dx ? 3 : 12],
					rate: 30,
					size: 'large',
					color: '#f0c896',
					lifetime: 4,
					velocity: [dx * 0.25, 0.6, dx ? 0.6 : 2.4],
				}),
			),
		),
		dust({ area: [-60, 40, 255, 191], count: 260, color: '#ffdf9e', scale: 5 }),
	],
	lights: [
		pointLight({ at: [CX - 2, 118, CZ + 44], color: '#ffa850', intensity: 300, distance: 60 }),
		pointLight({ at: [CX + 40, 118, CZ + 34], color: '#ffa850', intensity: 200, distance: 50 }),
		pointLight({ at: [CX, RIM - 26, CZ + 6], color: '#ff9a48', intensity: 260, distance: 70 }),
	],
	atmosphere: {
		time: { start: 18.9, speed: 0 },
		sky: 'gradient',
		haze: 0.5,
		look: {
			key: { from: [-0.8, 0.4, 0.42], color: '#ffc78e', intensity: 4.2 },
			ambient: { sky: '#8fa4ea', ground: '#b98a86', intensity: 1.35 },
			zenith: '#5a2f92',
			horizon: '#ffb679',
			exposure: 1,
		},
	},
	camera: {
		position: [CX, 106, CZ + 412],
		target: [CX - 56, 98, CZ],
		autoRotate: false,
		captureTime: CAPTURE,
		maxDistance: 760,
		tour: [
			// Из-за каравана: оазисы в следах, над ними город.
			{
				from: { position: [-92, 34, 236], target: [96, 74, 108] },
				to: { position: [-20, 58, 300], target: [116, 96, 100] },
				seconds: 9,
			},
			// Вдоль террас мимо башен и куполов.
			{
				from: { position: [236, 176, 214], target: [132, 134, 98] },
				to: { position: [52, 146, 226], target: [118, 126, 98] },
				seconds: 9,
			},
			// Навстречу шагоходу, снизу вверх, и отъезд на общий план.
			{
				from: { position: [330, 48, 190], target: [196, 92, 100] },
				to: { position: [CX, 106, CZ + 412], target: [CX - 56, 98, CZ] },
				seconds: 10,
			},
		],
	},
	base: 'none',
});
