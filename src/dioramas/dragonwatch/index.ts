import {
	bob,
	custom,
	defineDiorama,
	fire,
	fireflies,
	flock,
	pointLight,
	pour,
	prefabs,
	sparks,
	spin,
	type WorldBuilder,
} from '#sdk';

import { buildBeacon, buildCitadel, buildViaduct, flame } from './citadel.ts';
import { dragon, dragonFlight } from './dragon.ts';
import {
	BEACON,
	cascade,
	cliffHomes,
	type Crag,
	GATE,
	growTurf,
	HERMIT,
	KEEP,
	LOW,
	lowClouds,
	NEEDLES,
	raiseCrags,
	REAR,
	road,
	TOWN,
} from './land.ts';

/** Город из мелких вокселей: дома по террасе, фасадами наружу, без наложений. */
function settle(w: WorldBuilder, crag: Crag, count: number): void {
	const taken: Array<[number, number]> = [];
	for (let i = 0; i < count * 40 && taken.length < count; i++) {
		const angle = w.rng.float(0, Math.PI * 2);
		const d = Math.sqrt(w.rng.float(0, 1)) * (crag.r - 4);
		const x = Math.round(crag.x + Math.cos(angle) * d);
		const z = Math.round(crag.z + Math.sin(angle) * d);
		if (taken.some(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - z)) < 10)) continue;
		// Под домом ровно и никакой дороги.
		let flat = true;
		for (let a = -4; a <= 4 && flat; a++) {
			for (let b = -4; b <= 4 && flat; b++) {
				const h = w.heightAt(x + a, z + b);
				flat = Math.abs(h - crag.top) <= 1 && w.get([x + a, h, z + b])?.startsWith('turf') === true;
			}
		}
		if (!flat) continue;
		taken.push([x, z]);
		const house = prefabs.building({
			rng: w.rng.fork(),
			width: w.rng.int(22, 28),
			depth: w.rng.int(20, 26),
			floors: w.rng.int(2, 4),
			floorHeight: 8,
			roof: w.rng.pick(['gable', 'gable', 'hip']),
			timber: w.rng.chance(0.6),
			lit: 0.7,
			colors: { lit: { color: '#ffb84f', emissive: 1.7 } },
		});
		// Мостовая под домом — заодно ровное основание.
		w.box([x - 4, crag.top, z - 4], [x + 4, crag.top, z + 4], 'path');
		// Двор со стороны зрителя: ели не встают перед окнами.
		for (let a = -9; a < -4; a++) {
			for (let b = -4; b <= 4; b++) {
				const h = w.heightAt(x + a, z + b);
				if (w.get([x + a, h, z + b])?.startsWith('turf')) w.set([x + a, h, z + b], 'path');
			}
		}
		w.clear([x - 4, crag.top + 1, z - 4], [x + 4, crag.top + 1, z + 4]);
		const facing = Math.abs(x - crag.x) > Math.abs(z - crag.z);
		w.detail.place(house, [x + 0.5, crag.top + 1, z + 0.5], {
			rotate: facing ? (x < crag.x ? 90 : 270) : z < crag.z ? 0 : 180,
		});
	}
}

export default defineDiorama({
	meta: {
		title: 'Dragonwatch',
		createdAt: '2026-12-23',
		author: { model: 'Claude Opus 5.6', effort: 'high' },
		launchedBy: { name: 'Brofrong', url: 'https://github.com/brofrong' },
		description:
			'A citadel on the last cliffs above the clouds. The beacon is lit, the moon is rising, and something very large is flying past it.',
		tags: ['fantasy', 'castle', 'dragon', 'night'],
	},
	seed: 90210,
	size: [240, 216, 240],
	palette: {
		rock: { color: '#8b90a8', vary: 0.12 },
		rockDark: { color: '#6c708a', vary: 0.12 },
		rockLight: { color: '#c6c8d8', vary: 0.12 },
		turf: { color: '#6a9c55', vary: 0.16 },
		turfLight: { color: '#90bd5c', vary: 0.16 },
		path: { color: '#c9b596', vary: 0.14 },
		ashlar: { color: '#d6ccb9', vary: 0.12 },
		ashlarDark: { color: '#aba294', vary: 0.12 },
		ashlarLight: { color: '#efe5cf', vary: 0.08 },
		slate: { color: '#5b97bd', vary: 0.14 },
		slateDark: { color: '#467c9f', vary: 0.12 },
		window: { color: '#ffbf5e', emissive: 2.6 },
		windowBar: '#4a3b34',
		timber: { color: '#7a553a', vary: 0.12 },
		rose: { color: '#ff7a4a', emissive: 2.4 },
		glow: { color: '#ffc46b', emissive: 3 },
		ember: { color: '#ff7a2a', emissive: 4 },
		iron: '#34323c',
		banner: { color: '#c22f35', vary: 0.05 },
		gold: '#f0c04a',
		falls: { color: '#a9d2ee', emissive: 0.03, vary: 0.12 },
		fallsLight: { color: '#c6e2f5', emissive: 0.03, vary: 0.08 },
		fallsDark: { color: '#92c0e6', emissive: 0.03, vary: 0.08 },
		foam: { color: '#e4f2ff', emissive: 0.05, vary: 0.05 },
		cloud: { color: '#f4f0fb', vary: 0.03 },
	},
	build(w) {
		raiseCrags(w);
		growTurf(w);
		buildViaduct(w);
		buildCitadel(w);
		buildBeacon(w);

		const gate = GATE.top;
		road(w, [
			[GATE.x - 6, gate, GATE.z - 12],
			[GATE.x + 2, gate, GATE.z + 2],
			[GATE.x + 2, gate + 6, GATE.z + 12],
			[KEEP.x - 36, KEEP.top, KEEP.z],
			[KEEP.x - 26, KEEP.top, KEEP.z],
		]);
		road(w, [
			[GATE.x, gate, GATE.z + 4],
			[LOW.x + 6, 64, LOW.z],
			[TOWN.x - 4, TOWN.top, TOWN.z - 14],
			[TOWN.x, TOWN.top, TOWN.z + 16],
		]);
		settle(w, TOWN, 9);
		settle(w, GATE, 4);
		settle(w, REAR, 7);

		cascade(w, { x: KEEP.x - 26, z: KEEP.z + 14, width: 7, top: KEEP.top - 2, name: 'fallA' });
		cascade(w, { x: GATE.x - 8, z: GATE.z + 4, width: 4, top: GATE.top - 3, name: 'fallB' });

		cliffHomes(w, { z: [92, 170], y: [18, 66] }, 20);
		cliffHomes(w, { z: [26, 46], y: [24, 58] }, 5);

		// Деревья: ели по уступам, алые клёны — акцент у воды и на утёсе отшельника.
		for (const c of [KEEP, TOWN, GATE, REAR, LOW, BEACON, ...NEEDLES]) {
			w.scatter(({ rng }) => prefabs.pine({ rng }), {
				count: c === GATE ? 4 : c === LOW || c === TOWN ? 6 : 9,
				on: ['turf', 'turfLight'],
				minDistance: 5,
				area: [c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r],
			});
		}
		w.place(
			prefabs.campfire(),
			[HERMIT.x - 5, w.heightAt(HERMIT.x - 5, HERMIT.z - 3) + 1, HERMIT.z - 3],
			{ name: 'camp' },
		);
		w.place(
			prefabs.maple({
				rng: w.rng.fork(),
				height: 15,
				colors: ['#d8432b', '#f0702e', '#ffae45'],
			}),
			[HERMIT.x + 5, HERMIT.top + 1, HERMIT.z + 5],
		);
		w.place(prefabs.stoneLantern(), [HERMIT.x + 2, HERMIT.top + 1, HERMIT.z - 10], {
			name: 'lamp',
		});

		w.grass(['turf', 'turfLight'], { on: ['turf', 'turfLight'], density: 0.25, height: [1, 2] });
		w.flowers(['banner', 'gold'], { on: ['turf', 'turfLight'], density: 0.03 });
		w.vines(['turf', 'turfLight'], {
			from: ['ashlarDark', 'rockDark'],
			density: 0.05,
			length: [3, 9],
		});
		lowClouds(w);
	},
	entities: [
		{
			id: 'dragon',
			rig: dragon,
			at: [150, 150, 60],
			onClick: 'spin',
			animate: [
				custom((pose, t) => {
					// Широкий круг вокруг цитадели с креном внутрь виража; в кадре карточки — профиль на луне.
					const a = 0.51 - (t - 2) * 0.13;
					pose.position = [
						118 + 88 * Math.cos(a),
						122 + 20 * Math.cos(a - 0.51),
						162 + 88 * Math.sin(a),
					];
					pose.rotation = [0, Math.PI - a, 0.22];
				}),
				dragonFlight,
			],
		},
		{
			id: 'ravens',
			rig: prefabs.bird(),
			count: 14,
			animate: flock({ center: [130, 128, 90], radius: 34 }),
		},
		// Пламя маяка и костра: два языка крутятся навстречу и подрагивают.
		...(
			[
				['fire', 5, 13, 0.3],
				['fire', 3, 17, -0.45],
				['camp.fire', 2, 6, 0.35],
				['camp.fire', 1, 8, -0.5],
			] as const
		).map(([at, radius, height, speed]) => ({
			model: flame(radius, height),
			at,
			onClick: 'none' as const,
			animate: [spin({ speed }), bob({ amp: 0.35, period: 0.7 + radius * 0.1 })],
		})),
		{
			rig: prefabs.villager(),
			at: [HERMIT.x - 5, HERMIT.top + 1, HERMIT.z + 4],
			rotate: 180,
			animate: bob({ amp: 0.05 }),
		},
	],
	particles: [
		fire({ at: 'fire', size: 'large' }),
		sparks({ at: 'fire' }),
		fire({ at: 'camp.fire', size: 'small' }),
		pour({ at: 'fallATop', rate: 26 }),
		pour({ at: 'fallBTop', rate: 20 }),
		fireflies({ area: [100, 90, 150, 170], count: 50, onlyAtNight: true }),
	],
	lights: [
		pointLight({ at: 'fire', color: '#ff8a3a', intensity: 14, distance: 40, flicker: true }),
		pointLight({ at: 'gate', color: '#ffb060', intensity: 22, distance: 26 }),
		pointLight({ at: 'hall', color: '#ffb45e', intensity: 12, distance: 30 }),
		pointLight({
			at: [HERMIT.x - 8, HERMIT.top + 6, HERMIT.z - 1],
			color: '#ff9a3c',
			intensity: 40,
			distance: 34,
			flicker: true,
		}),
		pointLight({
			at: [HERMIT.x - 21, HERMIT.top + 11, HERMIT.z - 4],
			color: '#ff9a50',
			intensity: 50,
			distance: 70,
			flicker: true,
		}),
		pointLight({
			at: [GATE.x - 22, 46, GATE.z + 14],
			color: '#ffb469',
			intensity: 16,
			distance: 44,
		}),
		pointLight({
			at: [TOWN.x - 34, 40, TOWN.z - 4],
			color: '#ffb469',
			intensity: 14,
			distance: 40,
		}),
		pointLight({ at: 'viaduct', color: '#ffc070', intensity: 8, distance: 26 }),
	],
	atmosphere: {
		time: { start: 19.86, speed: 0 },
		sky: { kind: 'stylized', moon: 6.2 },
		haze: 0.6,
		fill: 1.8,
		backdrop: { clouds: 0, mountains: 0.45, cloudSea: true, mountainColor: '#4a4a72' },
	},
	camera: {
		position: [-142, 92, 58],
		target: [132, 90, 120],
		autoRotate: false,
		captureTime: 2,
		tiltShift: 0.15,
		tour: [
			{
				from: { position: [20, 60, -40], target: [98, 84, 40] },
				to: { position: [40, 92, -8], target: [120, 84, 90] },
				seconds: 8,
			},
			{
				from: { position: [30, 84, 128], target: [122, 74, 128], fov: 46 },
				to: { position: [84, 100, 136], target: [150, 104, 122], fov: 46 },
				seconds: 8,
			},
			{
				from: { position: [250, 118, 236], target: [158, 112, 130] },
				to: { position: [270, 176, 90], target: [150, 120, 122] },
				seconds: 8,
			},
			{
				from: { position: [-50, 40, 120], target: [140, 120, 124] },
				to: { position: [-142, 92, 58], target: [132, 90, 120] },
				seconds: 10,
			},
		],
	},
	base: 'none',
});
