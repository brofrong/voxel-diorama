import {
	bakeDiorama,
	createAtmosphereRuntime,
	createEntityRuntime,
	type Diorama,
	toSceneConfig,
} from '#sdk';

import type { Season } from '../../src/engine/atmosphere/seasons.ts';
import type { Vec3 } from '../../src/engine/types.ts';
import { buildHeightmap } from '../../src/engine/voxel/heightmap.ts';
import { gridFromWorld } from '../../src/tracer/grid.ts';
import { lens } from '../../src/tracer/lens.ts';
import { bakeLight } from '../../src/tracer/light-bake.ts';
import { buildScene, type TraceCamera, type TraceScene } from '../../src/tracer/scene.ts';

export interface StillOptions {
	hour?: number;
	season?: Season;
	time?: number;
}

/** Диорама → сцена трассировщика, на том же времени анимации, что и снимок `?capture`. */
export const stillScene = (d: Diorama, options?: StillOptions): TraceScene =>
	stillWorld(d, options).scene;

/** То же и якоря мира — чтобы навести камеру на `ship` или `door`. */
export function stillWorld(
	d: Diorama,
	options: StillOptions = {},
): { scene: TraceScene; anchors: Readonly<Record<string, Vec3>> } {
	const config = toSceneConfig(d);
	const baked = bakeDiorama(d);
	const heightmap = buildHeightmap(baked.world, baked.materials);
	const context = { anchors: baked.anchors, groundAt: heightmap.groundAt };
	const entities = createEntityRuntime(d.entities, { seed: d.seed, ...context });
	const scene = buildScene({
		config,
		world: baked.world,
		detail: baked.detail,
		materials: baked.materials,
		light: bakeLight(gridFromWorld(baked.world), baked.materials, baked.detail),
		entities,
		atmosphere: createAtmosphereRuntime(d, {
			...context,
			size: config.size,
			entityIds: entities.map((e) => e.id),
		}),
		surface: heightmap.surface,
		hour: options.hour ?? config.time.start,
		time: options.time ?? config.captureTime,
		season: options.season,
		camera: { aperture: lens(config.camera) },
	});
	return { scene, anchors: baked.anchors };
}

/** Ракурс вокруг цели камеры — те же углы, что у `setView` движка. */
export function viewFrom(
	camera: TraceCamera,
	azimuth: number,
	elevation: number,
	zoom: number,
): TraceCamera {
	const a = (azimuth * Math.PI) / 180;
	const e = (elevation * Math.PI) / 180;
	const d = Math.hypot(...camera.position.map((v, k) => v - camera.target[k])) * zoom;
	const [x, y, z] = camera.target;
	return {
		...camera,
		focus: d,
		aperture: camera.aperture * zoom,
		position: [
			x + d * Math.cos(e) * Math.sin(a),
			y + d * Math.sin(e),
			z + d * Math.cos(e) * Math.cos(a),
		],
	};
}
