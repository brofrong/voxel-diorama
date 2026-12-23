import { renderScene } from '../../src/tracer/render.ts';
import { encodeImage } from './image.ts';
import type { Job } from './job.ts';

/** Считает кадры задания и пишет их на диск. */
export async function runJob(job: Job): Promise<void> {
	const done: Uint8Array[] = [];
	for (const frame of job.frames) {
		const started = performance.now();
		let shown = 0;
		job.scene.camera = frame.camera;
		const pixels = await renderScene(job.scene, {
			width: frame.width,
			height: frame.height,
			spp: frame.spp,
			threads: job.threads,
			shared: true,
			spawn: () => new Worker(new URL('../../src/tracer/worker.ts', import.meta.url).href),
			onProgress(k) {
				// Долгий рендер (обои) отчитывается каждые 10 %.
				if (performance.now() - started < 8000 || k < shown + 0.1) return;
				shown = k;
				console.log(`  … ${Math.round(k * 100)} %`);
			},
		});
		if (job.sheet) done.push(pixels);
		const traced = performance.now();
		await Bun.write(frame.out, await encodeImage(pixels, frame.width, frame.height, frame.out));
		const seconds = ((traced - started) / 1000).toFixed(1);
		console.log(
			`  ${frame.out} · ${frame.width}×${frame.height} · ${frame.spp} лучей · ${seconds} с`,
		);
	}
	if (job.sheet && done.length > 1) {
		const { width, height } = job.frames[0];
		const rows = Math.ceil(done.length / 2);
		const sheet = new Uint8Array(width * 2 * height * rows * 4);
		done.forEach((pixels, i) => {
			for (let y = 0; y < height; y++)
				sheet.set(
					pixels.subarray(y * width * 4, (y + 1) * width * 4),
					((Math.floor(i / 2) * height + y) * width * 2 + (i % 2) * width) * 4,
				);
		});
		await Bun.write(job.sheet, await encodeImage(sheet, width * 2, height * rows, job.sheet));
		console.log(`  общий лист: ${job.sheet}`);
	}
}
