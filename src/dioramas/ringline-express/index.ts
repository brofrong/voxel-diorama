import { defineDiorama, dust, pointLight } from '#sdk';

import { heavens, SUN } from './sky.ts';
import { asteroid, garden, hall, people, platform } from './station.ts';
import { farTrack, viaduct } from './track.ts';
import { CAPTURE, lagFor, train } from './train.ts';

export default defineDiorama({
	meta: {
		title: 'Ringline Express',
		createdAt: '2026-12-23',
		author: { model: 'Claude Opus 5.6', effort: 'high' },
		launchedBy: { name: 'Brofrong', url: 'https://github.com/brofrong' },
		description:
			"The planet's ring is a railway, and this is where it comes loose. Five minutes to midnight, a star-fired engine rides the last strand of gold down to an asteroid station with a garden under glass.",
		tags: ['space', 'train', 'planet', 'viaduct', 'night'],
	},
	seed: 1957,
	size: [256, 190, 224],
	palette: {
		rock: { color: '#7a66a8', emissive: 0.07, vary: 0.1 },
		rockDark: { color: '#574688', emissive: 0.07, vary: 0.1 },
		rockLight: { color: '#a08cc8', emissive: 0.07, vary: 0.1 },
		ore: { color: '#3fd8cc', emissive: 1.3, vary: 0.1 },
		crystalDark: { color: '#14707e', emissive: 0.25, vary: 0.1 },
		crystal: { color: '#2aa8ac', emissive: 0.3, vary: 0.1 },
		crystalBright: { color: '#7ff0dc', emissive: 0.6, vary: 0.05 },
		stone: { color: '#a995b8', vary: 0.09 },
		stoneDark: { color: '#80709c', vary: 0.09 },
		stoneLight: { color: '#d8c4cc', vary: 0.07 },
		ballast: { color: '#4e4464', vary: 0.14 },
		sleeper: { color: '#6a4638', vary: 0.12 },
		rail: { color: '#ffce6e', emissive: 0.35 },
		fence: { color: '#6a4c58', vary: 0.06 },
		gold: { color: '#f2b84c', emissive: 0.12, vary: 0.05 },
		goldDim: { color: '#c08a3e', vary: 0.07 },
		lampTeal: { color: '#6ff5e6', emissive: 1.4 },
		facade: { color: '#c9a6a0', vary: 0.07 },
		facadeDark: { color: '#a68490', vary: 0.07 },
		facadeLight: { color: '#ead0b8', vary: 0.05 },
		copper: { color: '#2f8f8c', vary: 0.1 },
		copperDark: { color: '#226a72', vary: 0.1 },
		windowWarm: { color: '#ffb650', emissive: 1.2, vary: 0.06 },
		clock: { color: '#e8aa50', emissive: 0.22, vary: 0.02 },
		ink: '#221a30',
		moss: { color: '#2f9478', vary: 0.12 },
		mossDark: { color: '#1f6e64', vary: 0.12 },
		mossLight: { color: '#6cd6a0', vary: 0.12 },
		spring: { color: '#2fb0b8', emissive: 0.25, vary: 0.12 },
		springFoam: { color: '#8ff0e4', emissive: 0.4, vary: 0.06 },
		tile: { color: '#8a6a86', vary: 0.06 },
		tileLight: { color: '#c0a0a8', vary: 0.06 },
		leather: { color: '#8a5230', vary: 0.06 },
		leatherTeal: { color: '#2c7f80', vary: 0.06 },
		leatherRed: { color: '#a8303c', vary: 0.06 },
	},
	build(w) {
		asteroid(w);
		viaduct(w);
		hall(w);
		garden(w);
		platform(w);
	},
	entities: [
		...heavens(),
		...farTrack(),
		...train('express', 0),
		...train('local', lagFor(560), 3, 12),
		...people(),
	],
	particles: [dust({ area: [0, 0, 255, 223], count: 300, height: 90, color: '#ffe2a8', scale: 4 })],
	lights: [
		pointLight({
			attachTo: 'express',
			offset: [-38, 12, 16],
			color: '#ffc878',
			intensity: 2400,
			distance: 90,
		}),
		pointLight({
			attachTo: 'express-tender',
			offset: [0, 16, 10],
			color: '#ffc860',
			intensity: 900,
			distance: 60,
		}),
		pointLight({ at: 'clock', color: '#ffc070', intensity: 420, distance: 70 }),
		pointLight({ at: 'garden', color: '#9ff5d8', intensity: 1400, distance: 60 }),
		pointLight({ at: [112, 112, 196], color: '#ffb860', intensity: 1600, distance: 80 }),
		// Отсвет планеты: бирюзовый контровой по аркам и крышам.
		// Свечение кристаллов снизу: опоры и корни астероидов не тонут в черноте.
		pointLight({ at: [150, 14, 214], color: '#b49cff', intensity: 7000, distance: 210 }),
		pointLight({ at: [30, 40, 196], color: '#7ad8ec', intensity: 7500, distance: 190 }),
		pointLight({ at: [190, 110, 20], color: '#58e0dc', intensity: 9000, distance: 300 }),
	],
	atmosphere: {
		time: { start: 22, speed: 0 },
		sky: 'gradient',
		haze: 0,
		fill: 1.9,
		look: {
			key: { from: [SUN[0], SUN[1], -0.45], color: '#ffd490', intensity: 3.8 },
			ambient: { sky: '#8a78d0', ground: '#4c48a0', intensity: 1 },
			zenith: '#0a0820',
			horizon: '#0d0a24',
			exposure: 1.1,
		},
	},
	camera: {
		position: [158, 92, 398],
		target: [144, 99, 120],
		autoRotate: false,
		captureTime: CAPTURE,
		minDistance: 60,
		maxDistance: 520,
		tour: [
			// С перрона: пассажиры, навстречу выходит паровоз.
			{
				from: { position: [104, 102, 232], target: [150, 104, 150] },
				to: { position: [136, 106, 250], target: [160, 106, 140] },
				seconds: 8,
			},
			// Вдоль состава: окна, сад в вагоне, за ними кольцо.
			{
				from: { position: [252, 124, 210], target: [196, 100, 120] },
				to: { position: [176, 112, 246], target: [172, 100, 130] },
				seconds: 8,
			},
			// Из-под арок к общему плану с планетой.
			{
				from: { position: [150, 52, 270], target: [142, 84, 120] },
				to: { position: [158, 92, 398], target: [144, 99, 120] },
				seconds: 9,
			},
		],
	},
	base: 'none',
});
