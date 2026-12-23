import { custom, defineDiorama, dust, leaves, pointLight, pour, smoke } from '#sdk';

import { buildColossus, HEAD, PALM, stranglerFig } from './colossus.ts';
import {
	camp,
	cascade,
	fronds,
	jungleTree,
	leafCloud,
	palm,
	raiseGorge,
	river,
	ropeBridge,
	ruins,
	temple,
	trails,
} from './gorge.ts';
import { clouds, crew, distance, eyeball, macaws, sun } from './life.ts';

export default defineDiorama({
	meta: {
		title: 'The Colossus Wakes',
		createdAt: '2026-12-23',
		author: { model: 'Claude Opus 5.6', effort: 'high' },
		launchedBy: { name: 'Brofrong', url: 'https://github.com/brofrong' },
		description:
			'The map called it a hill. Halfway across the rope bridge, lanterns in hand, the expedition learns otherwise: the rain has stopped, the mist has parted, and one golden eye is open.',
		tags: ['jungle', 'ruins', 'colossus', 'waterfall', 'expedition'],
	},
	seed: 4711,
	size: [256, 232, 224],
	palette: {
		stone: { color: '#b3ab98', vary: 0.09 },
		stoneGreen: { color: '#a3a78c', vary: 0.09 },
		stoneLight: { color: '#dccfac', vary: 0.08 },
		stoneDark: { color: '#958e7e', vary: 0.09 },
		stoneDeep: { color: '#6b6c65', vary: 0.1 },
		stoneSeam: { color: '#675f54', vary: 0.08 },
		stoneInk: { color: '#2c332d', vary: 0.05 },
		moss: { color: '#5f8f38', vary: 0.14 },
		lichen: { color: '#6d9440', vary: 0.13 },
		lichenLight: { color: '#94b552', vary: 0.13 },
		lichenDark: { color: '#4b733c', vary: 0.13 },
		mossLight: { color: '#8bb548', vary: 0.14 },
		mossDark: { color: '#3d6b34', vary: 0.14 },
		gold: { color: '#e8a52c', vary: 0.08 },
		goldDark: { color: '#b07f2c', vary: 0.1 },
		jewel: { color: '#ff4a36', emissive: 1.4, vary: 0.1 },
		bark: { color: '#6d5a45', vary: 0.12 },
		barkLight: { color: '#8b765a', vary: 0.12 },
		rock: { color: '#51626a', vary: 0.12 },
		rockDark: { color: '#3b4a53', vary: 0.12 },
		rockLight: { color: '#6d8088', vary: 0.12 },
		path: { color: '#a58a5e', vary: 0.14 },
		leaf: { color: '#3f8240', vary: 0.14 },
		leafDark: { color: '#265c38', vary: 0.14 },
		leafLight: { color: '#66a443', vary: 0.14 },
		leafSun: { color: '#a2c950', vary: 0.12 },
		falls: { color: '#a2d6d6', emissive: 0.05, vary: 0.1 },
		fallsLight: { color: '#d3f0ea', emissive: 0.06, vary: 0.08 },
		fallsDark: { color: '#6fb6bd', emissive: 0.04, vary: 0.1 },
		foam: { color: '#f2fbf5', emissive: 0.08, vary: 0.04 },
		fogbank: { color: '#f8e9cd', emissive: 0.4, vary: 0.03 },
		fogShade: { color: '#d6e6e1', emissive: 0.4, vary: 0.03 },
		fogLow: { color: '#a0c6ce', emissive: 0.36, vary: 0.04 },
		spray: { color: '#f8fcf6', emissive: 0.35, vary: 0.03 },
		sand: { color: '#a97e45', vary: 0.09 },
		sandLight: { color: '#cfa765', vary: 0.08 },
		plank: { color: '#8f6a43', vary: 0.14 },
		plankLight: { color: '#b08a59', vary: 0.14 },
		plankDark: { color: '#5e432c', vary: 0.12 },
		rope: { color: '#d3b981', vary: 0.1 },
		ropeDark: { color: '#a48a58', vary: 0.1 },
		canvas: { color: '#e6d6ae', vary: 0.05 },
		canvasDark: { color: '#b9a478', vary: 0.06 },
		lamp: { color: '#ffa638', emissive: 2.2 },
		orchid: { color: '#e2447a', vary: 0.1 },
		orchidLight: { color: '#ffd1dc', vary: 0.06 },
	},
	build(w) {
		buildColossus(w);
		stranglerFig(w);
		raiseGorge(w);
		river(w);

		temple(w);
		cascade(w, {
			x: PALM.x - 30,
			z: PALM.z + 6,
			width: 6,
			top: 60,
			name: 'palmA',
			spill: 57,
			splash: 36,
		});
		cascade(w, { x: 36, z: 44, width: 6, top: 150, name: 'cliffA', brook: true, stop: true });
		// Ниже уступа та же вода выбивается из-под кулака.
		cascade(w, { x: 48, z: 100, width: 6, top: 97, name: 'cliffC', spill: 90 });
		cascade(w, { x: 221, z: 38, width: 7, top: 156, name: 'cliffB', brook: true, stop: true });

		ruins(w);
		camp(w);
		ropeBridge(w);

		for (const [x, z, h, s] of [
			[36, 176, 14, 7],
			[228, 202, 13, 7],
			[10, 118, 12, 7],
			[52, 78, 10, 6],
			[222, 124, 12, 6],
		])
			palm(w, [x, w.heightAt(x, z), z], h, s);

		// Деревья: рамка кадра слева и справа, фикус на короне, лес на утёсах.
		jungleTree(w, [21, 82, 176], { height: 60, spread: 19, radius: 3.4, lean: [-2, 2], vines: 14 });
		jungleTree(w, [225, 56, 172], { height: 84, spread: 19, radius: 3.6, lean: [2, 2], vines: 12 });
		jungleTree(w, [34, 160, 38], { height: 26, spread: 22, radius: 2.4 });
		jungleTree(w, [228, 164, 32], { height: 24, spread: 24, radius: 2.6 });
		jungleTree(w, [230, 105, 114], { height: 26, spread: 16, radius: 2 });
		jungleTree(w, [142, 58, 14], { height: 60, spread: 26, radius: 3 });
		jungleTree(w, [80, 92, 12], { height: 40, spread: 24, radius: 2.4 });
		jungleTree(w, [192, 70, 14], { height: 40, spread: 24, radius: 2.4 });

		// Тёмная зелень за шеей: на её фоне золотые серьги читаются кольцами.
		leafCloud(w, [107, 84, 34], [16, 17, 9], ['leafDark', 'leafDark', 'leaf', 'leaf']);
		leafCloud(w, [189, 82, 42], [15, 17, 9], ['leafDark', 'leafDark', 'leaf', 'leaf']);

		// Фикус на короне: его корни оплели спящую половину лица.
		jungleTree(w, [167, 170, 90], { height: 24, spread: 14, radius: 2.2, lean: [9, 0], vines: 8 });

		w.grass(['moss', 'mossLight', 'leafLight'], {
			on: ['moss', 'mossLight', 'mossDark'],
			density: 0.22,
			height: [1, 1],
		});
		w.flowers(['orchid', 'orchidLight', 'orchid'], {
			on: ['moss', 'mossLight', 'mossDark'],
			density: 0.012,
		});
		const cliffs = ['rock', 'rockDark', 'rockLight', 'moss', 'mossDark', 'mossLight'];
		const statue = [
			'stone',
			'stoneDark',
			'stoneLight',
			'stoneSeam',
			'lichen',
			'lichenDark',
			'lichenLight',
		];
		trails(w, { from: statue, area: [78, 118, 200, 182], y: [30, 66], count: 34, length: [6, 26] });
		trails(w, { from: statue, area: [28, 116, 84, 146], y: [90, 122], count: 12, length: [6, 22] });
		trails(w, {
			from: ['stoneDark', 'stoneGreen', 'stoneSeam', 'moss', 'stone'],
			area: [192, 199, 218, 204],
			y: [58, 86],
			count: 7,
			length: [4, 11],
		});
		trails(w, { from: cliffs, area: [0, 60, 70, 223], y: [20, 112], count: 130, length: [6, 24] });
		trails(w, {
			from: cliffs,
			area: [196, 60, 255, 223],
			y: [16, 112],
			count: 130,
			length: [6, 24],
		});
		trails(w, { from: cliffs, area: [0, 196, 48, 223], y: [24, 74], count: 40, length: [8, 24] });
		trails(w, { from: cliffs, area: [0, 40, 255, 84], y: [70, 178], count: 70, length: [8, 26] });
		// Папоротники мелкими вокселями на ближних утёсах.
		let ferns = 0;
		for (let i = 0; i < 400 && ferns < 60; i++) {
			const near = w.rng.chance(0.7);
			const x = near ? w.rng.pick([w.rng.int(2, 50), w.rng.int(206, 252)]) : w.rng.int(20, 236);
			const z = near ? w.rng.int(160, 220) : w.rng.int(50, 160);
			const h = w.heightAt(x, z);
			if (h < 40 || h > 130 || !w.get([x, h, z])?.startsWith('moss')) continue;
			if (x > 14 && x < 44 && z > 188 && z < 212) continue;
			fronds(w, [x + 0.5, h + 1, z + 0.5], w.rng.float(2.4, 4.4), 7);
			ferns++;
		}
	},
	entities: [
		{
			model: eyeball,
			at: 'eye',
			onClick: 'none',
			animate: custom((pose, t) => {
				// Взгляд прикован к мосту, но зрачок живой: вздрагивает и скользит вдоль цепочки.
				pose.rotation = [
					0.44 + 0.04 * Math.sin(t * 0.7),
					-0.74 + 0.08 * Math.sin(t * 0.35) + 0.03 * Math.sin(t * 2.3),
					0,
				];
			}),
		},
		...crew,
		...macaws,
		...distance,
		...clouds,
		sun,
	],
	particles: [
		pour({ at: 'palmATop', rate: 40, lifetime: 3 }),
		smoke({ at: 'palmAFoot', rate: 12, size: 'large', color: '#f1f8f3' }),
		dust({ area: [84, 118, 176, 172], count: 160, color: '#ffe9b0', scale: 2.5 }),
		dust({ area: [2, 172, 50, 216], count: 90, color: '#ffe9b0', scale: 2.5 }),
		leaves({ area: [0, 90, 255, 215], count: 90, top: 170, scale: 3, color: '#b7d05a' }),
	],
	lights: [
		pointLight({ at: 'gaze', color: '#ff9c28', intensity: 2600, distance: 84 }),
		// Пятно солнца: лицо, кулак и ладонь теплее и ярче, чем края ущелья.
		pointLight({ at: [64, 178, 190], color: '#ffc878', intensity: 7000, distance: 210 }),
		// Отсвет тумана на ближнем левом утёсе.
		pointLight({ at: [46, 48, 246], color: '#b5dccf', intensity: 2200, distance: 100 }),
		pointLight({ at: 'shrine', color: '#ffa840', intensity: 70, distance: 40 }),
		pointLight({
			attachTo: 'crew0',
			offset: [1, 6, 1],
			color: '#ffb450',
			intensity: 40,
			distance: 22,
			flicker: true,
		}),
		pointLight({
			attachTo: 'crew2',
			offset: [1, 3, 1],
			color: '#ffb450',
			intensity: 30,
			distance: 20,
			flicker: true,
		}),
		pointLight({ at: 'post0', color: '#ffb450', intensity: 40, distance: 24, flicker: true }),
	],
	atmosphere: {
		time: { start: 10, speed: 0 },
		sky: 'gradient',
		haze: 0.75,
		fog: 0.0009,
		backdrop: { clouds: 0, mountains: 0.4, mountainColor: '#7fa593' },
		look: {
			key: { from: [-0.5, 0.62, 0.62], color: '#ffe5b4', intensity: 4.4 },
			ambient: { sky: '#84c8d4', ground: '#456e5c', intensity: 0.85 },
			zenith: '#0088bc',
			horizon: '#bfebd8',
			exposure: 1,
		},
	},
	camera: {
		position: [95, 117, 386],
		target: [125, 109, HEAD.z],
		autoRotate: false,
		captureTime: 5,
		tour: [
			// Над лагерем и вдоль моста, к ладони.
			{
				from: { position: [20, 104, 250], target: [70, 80, 160] },
				to: { position: [60, 92, 232], target: [112, 88, 120] },
				seconds: 8,
			},
			// От ступеней храма вверх, к открытому глазу.
			{
				from: { position: [150, 84, 222], target: [138, 82, 140] },
				to: { position: [104, 112, 226], target: [134, 126, 90] },
				seconds: 8,
			},
			// Отъезд: всё ущелье и солнце за короной.
			{
				from: { position: [214, 140, 290], target: [140, 112, 90] },
				to: { position: [95, 117, 386], target: [125, 109, HEAD.z] },
				seconds: 9,
			},
		],
	},
	base: 'none',
});
