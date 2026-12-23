import type { DioramaController } from '#engine';

export interface PhotoSize {
	label: string;
	width: number;
	height: number;
}

/** Размеры обоев; первый — экран зрителя. */
export function photoSizes(screen: { width: number; height: number; ratio: number }): PhotoSize[] {
	const own = {
		label: 'This screen',
		width: Math.round(screen.width * screen.ratio),
		height: Math.round(screen.height * screen.ratio),
	};
	const common: PhotoSize[] = [
		{ label: '4K', width: 3840, height: 2160 },
		{ label: 'Ultrawide', width: 3440, height: 1440 },
		{ label: 'Phone', width: 1290, height: 2796 },
	];
	return [own, ...common.filter((s) => s.width !== own.width || s.height !== own.height)];
}

export function download(blob: Blob, name: string): void {
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Кадр трассировкой лучей в рабочих потоках страницы. */
export async function tracePhoto(
	controller: DioramaController,
	size: PhotoSize,
	options: { onProgress: (fraction: number) => void; signal: AbortSignal },
): Promise<Blob> {
	const input = await controller.still();
	if (!input) throw new Error('The diorama has no baked light');
	const { buildScene, lens, renderScene } = await import('#tracer');
	const { width, height } = size;
	const scene = buildScene({
		...input,
		camera: {
			...input.camera,
			aperture: lens({ ...input.camera, tiltShift: input.config.camera.tiltShift }),
		},
	});
	const pixels = await renderScene(scene, {
		width,
		height,
		spp: 32,
		// Одно ядро оставляем странице.
		threads: Math.max(1, (navigator.hardwareConcurrency || 4) - 2),
		shared: globalThis.crossOriginIsolated === true,
		spawn: () => new Worker(new URL('../../tracer/worker.ts', import.meta.url), { type: 'module' }),
		...options,
	});
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext('2d');
	if (!context) throw new Error('2D canvas is unavailable');
	context.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
	return await canvas.convertToBlob({ type: 'image/png' });
}

const FPS = 60;

/** Умеет ли браузер кодировать видео сам (WebCodecs). */
export const canFilm = (): boolean => typeof VideoEncoder !== 'undefined';

/** Размер видео: чётные стороны и не больше 4K по площади — больше кодеки не берут. */
export function videoSize(size: { width: number; height: number }): {
	width: number;
	height: number;
} {
	const k = Math.min(1, Math.sqrt((3840 * 2160) / (size.width * size.height)));
	return {
		width: Math.round((size.width * k) / 2) * 2,
		height: Math.round((size.height * k) / 2) * 2,
	};
}

/**
 * Записывает облёт целиком, 60 кадров/с. Кадры рисуются по одному и сразу кодируются, поэтому
 * видео ровное на любой видеокарте и не портится, если вкладку свернули.
 */
export async function recordTour(
	controller: DioramaController,
	canvas: HTMLCanvasElement,
	size: { width: number; height: number },
	options: { onProgress: (fraction: number) => void; signal: AbortSignal },
): Promise<{ blob: Blob; extension: string }> {
	const { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } =
		await import('mediabunny');
	const wanted = videoSize(size);
	const bitrate = Math.round(wanted.width * wanted.height * FPS * 0.1);
	const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], {
		...wanted,
		bitrate,
	});
	if (!codec) throw new Error('This browser cannot encode video of this size');

	const target = new BufferTarget();
	const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
	const source = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
	output.addVideoTrack(source, { frameRate: FPS });

	const wasPaused = controller.paused;
	const quality = controller.getQuality().setting;
	controller.pause();
	controller.setOutputSize(wanted);
	controller.setQuality('high');
	controller.setMode('tour');
	// Ролик начинается с того, что мир собирается из вокселей.
	controller.playAssembly();
	try {
		await output.start();
		const frames = Math.round(controller.tourSeconds * FPS);
		let breath = performance.now();
		for (let i = 0; i < frames; i++) {
			options.signal.throwIfAborted();
			controller.advance(i === 0 ? 0 : 1 / FPS);
			// Холст читается сразу, а ждём здесь только кодировщик.
			await source.add(i / FPS, 1 / FPS);
			if (performance.now() - breath < 50) continue;
			options.onProgress(i / frames);
			// Уступаем странице: полоска прогресса и кнопка отмены должны жить.
			await new Promise((resolve) => setTimeout(resolve, 0));
			breath = performance.now();
		}
		await output.finalize();
		if (!target.buffer) throw new Error('Recording failed');
		return { blob: new Blob([target.buffer], { type: 'video/mp4' }), extension: 'mp4' };
	} catch (error) {
		await output.cancel();
		throw error;
	} finally {
		controller.setMode('orbit');
		controller.setQuality(quality);
		controller.setOutputSize(null);
		if (!wasPaused) controller.resume();
	}
}
