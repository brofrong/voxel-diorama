import type { TraceCamera, TraceScene } from '../../src/tracer/scene.ts';

export interface Frame {
	camera: TraceCamera;
	width: number;
	height: number;
	spp: number;
	/** Куда положить картинку: .png, .webp или .jpg. */
	out: string;
}

export interface Job {
	scene: TraceScene;
	frames: Frame[];
	/** Общий лист всех кадров (одного размера) в два столбца. */
	sheet?: string;
	threads: number;
}
