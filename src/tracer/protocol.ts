import type { GradeOptions } from './post.ts';
import type { TraceScene } from './scene.ts';

export interface FrameSize {
	width: number;
	height: number;
	/** Лучей на пиксель — степень двойки. */
	spp: number;
	glowScale: number;
}

export type ToWorker =
	| {
			type: 'scene';
			scene: TraceScene;
			size: FrameSize;
			/** Общая память (Bun). Без неё поток возвращает плитки сообщениями (браузер). */
			shared: {
				film: SharedArrayBuffer;
				pixels: SharedArrayBuffer;
				counter: SharedArrayBuffer;
			} | null;
	  }
	| { type: 'trace'; tiles: Array<[x: number, y: number]> }
	| { type: 'tile'; x: number; y: number }
	| { type: 'denoise'; pass: number }
	| {
			type: 'develop';
			glow: { data: Float32Array; width: number; height: number };
			grade: GradeOptions;
	  };

export type FromWorker =
	| { type: 'done' }
	| { type: 'tile'; x: number; y: number; film?: ArrayBuffer }
	| { type: 'error'; message: string };
