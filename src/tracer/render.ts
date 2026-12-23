import { BLOOM, GRADE } from '../engine/render/look.ts';
import { createFilm, filmOver, glowScaleFor, pasteTile, TILE } from './film.ts';
import { bloom, DENOISE_PASSES, denoiseRows, developRows, type GradeOptions } from './post.ts';
import type { FrameSize, FromWorker, ToWorker } from './protocol.ts';
import type { TraceScene } from './scene.ts';

export interface RenderOptions {
	width: number;
	height: number;
	/** Лучей на пиксель; округляется вверх до степени двойки. */
	spp: number;
	threads: number;
	/** Создаёт рабочий поток с `worker.ts`: в Bun и в браузере это делается по-разному. */
	spawn: () => Worker;
	/** Общая память между потоками; в браузере она есть только на изолированных страницах. */
	shared: boolean;
	onProgress?: (fraction: number) => void;
	signal?: AbortSignal;
}

/** Плитки от середины кадра к краям: главное появляется первым. */
export function tileOrder(width: number, height: number): Array<[number, number]> {
	const out: Array<[number, number]> = [];
	for (let y = 0; y < height; y += TILE) for (let x = 0; x < width; x += TILE) out.push([x, y]);
	const d = ([x, y]: [number, number]): number =>
		Math.hypot(x + TILE / 2 - width / 2, y + TILE / 2 - height / 2);
	return out.sort((a, b) => d(a) - d(b));
}

/** Копирует массивы сцены в общую память: потоки читают один экземпляр. */
function share<T>(value: T): T {
	if (ArrayBuffer.isView(value)) {
		const view = value as unknown as Uint8Array;
		const buffer = new SharedArrayBuffer(Math.max(4, view.byteLength));
		new Uint8Array(buffer).set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
		const Type = value.constructor as new (b: SharedArrayBuffer, o: number, n: number) => T;
		return new Type(buffer, 0, (view as { length: number }).length);
	}
	if (Array.isArray(value)) return value.map(share) as T;
	if (typeof value === 'object' && value !== null)
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, share(v)])) as T;
	return value;
}

const nextPower = (n: number): number => 2 ** Math.ceil(Math.log2(Math.max(1, n)));
const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Считает кадр и возвращает RGBA8. Порядок и число потоков на результат не влияют. */
export async function renderScene(
	scene: TraceScene,
	options: RenderOptions,
): Promise<Uint8Array<ArrayBufferLike>> {
	const { width, height, signal } = options;
	const size: FrameSize = {
		width,
		height,
		spp: nextPower(options.spp),
		glowScale: glowScaleFor(width),
	};
	const film = createFilm(width, height, options.shared, size.glowScale);
	const pixelBytes = width * height * 4;
	const pixels = new Uint8Array(
		options.shared ? new SharedArrayBuffer(pixelBytes) : new ArrayBuffer(pixelBytes),
	);
	const counter = options.shared ? new Int32Array(new SharedArrayBuffer(4)) : null;
	const tiles = tileOrder(width, height);
	const workers = Array.from({ length: Math.max(1, options.threads) }, options.spawn);
	const grade: GradeOptions = {
		exposure: scene.exposure,
		sun: scene.sun,
		vibrance: GRADE.vibrance,
		shadowTint: GRADE.shadowTint,
		vignette: GRADE.vignette,
	};
	let ready = 0;
	const report = (): void => options.onProgress?.((ready / tiles.length) * 0.97);

	/** Шлёт сообщение и ждёт ответов; `on` решает, закончил ли поток. */
	const ask = (
		worker: Worker,
		message: ToWorker,
		on: (reply: FromWorker) => boolean,
	): Promise<void> =>
		new Promise((resolve, reject) => {
			const abort = (): void => reject(new DOMException('Отменено', 'AbortError'));
			if (signal?.aborted) return abort();
			signal?.addEventListener('abort', abort, { once: true });
			worker.onerror = (e) => reject(new Error(e.message || 'рабочий поток упал'));
			worker.onmessage = (e: MessageEvent<FromWorker>) => {
				if (e.data.type === 'error') reject(new Error(e.data.message));
				else if (on(e.data)) {
					signal?.removeEventListener('abort', abort);
					resolve();
				}
			};
			worker.postMessage(message);
		});
	const all = async (message: ToWorker): Promise<void> => {
		if (counter) counter[0] = 0;
		await Promise.all(
			workers.map((w) =>
				ask(w, message, (reply) => {
					if (reply.type === 'tile') {
						ready++;
						report();
					}
					return reply.type === 'done';
				}),
			),
		);
	};

	try {
		const sent = options.shared ? share(scene) : scene;
		await all({
			type: 'scene',
			scene: sent,
			size,
			shared: counter
				? {
						film: film.rest.buffer as SharedArrayBuffer,
						pixels: pixels.buffer as unknown as SharedArrayBuffer,
						counter: counter.buffer as SharedArrayBuffer,
					}
				: null,
		});
		if (options.shared) {
			await all({ type: 'trace', tiles });
			for (let pass = 0; pass < DENOISE_PASSES; pass++) await all({ type: 'denoise', pass });
			await all({ type: 'develop', glow: bloom(film, bloomFor(scene)), grade });
		} else {
			let next = 0;
			await Promise.all(
				workers.map(async (worker) => {
					while (next < tiles.length) {
						const [x, y] = tiles[next++];
						await ask(worker, { type: 'tile', x, y }, (reply) => {
							if (reply.type !== 'tile' || !reply.film) return false;
							const w = Math.min(TILE, width - x);
							const h = Math.min(TILE, height - y);
							pasteTile(film, filmOver(reply.film, TILE, TILE, size.glowScale), x, y, w, h);
							ready++;
							report();
							return true;
						});
					}
				}),
			);
			// Главный поток страницы: отдаём ему управление между полосами.
			const strip = async (work: (from: number, to: number) => void): Promise<void> => {
				for (let y = 0; y < height; y += 32) {
					signal?.throwIfAborted();
					work(y, Math.min(height, y + 32));
					await pause();
				}
			};
			for (let pass = 0; pass < DENOISE_PASSES; pass++)
				await strip((from, to) => denoiseRows(film, pass, from, to));
			const glow = bloom(film, bloomFor(scene));
			await strip((from, to) => developRows(film, glow, grade, pixels, from, to));
		}
		options.onProgress?.(1);
		return pixels;
	} finally {
		for (const worker of workers) worker.terminate();
	}
}

const bloomFor = (scene: TraceScene) => ({
	strength: BLOOM.strength + BLOOM.night * scene.sky.night,
	radius: BLOOM.radius,
	threshold: BLOOM.threshold,
});
