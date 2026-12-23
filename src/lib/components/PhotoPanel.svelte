<script lang="ts">
	import { onDestroy } from 'svelte';

	import type { DioramaController } from '#engine';
	import {
		canFilm,
		download,
		type PhotoSize,
		photoSizes,
		recordTour,
		tracePhoto,
	} from '#lib/client/photo.ts';

	interface Props {
		controller: DioramaController;
		canvas: HTMLCanvasElement;
		slug: string;
		/** Идёт запись: вьюер прячет остальной интерфейс. */
		recording: boolean;
		onMode: (mode: 'orbit' | 'tour') => void;
	}

	let { controller, canvas, slug, recording = $bindable(), onMode }: Props = $props();

	const sizes = photoSizes({
		width: screen.width,
		height: screen.height,
		ratio: window.devicePixelRatio,
	});
	const canRecord = canFilm();
	let picked = $state(0);
	let job = $state<{ label: string; progress: number } | null>(null);
	let message = $state('');
	let abort: AbortController | null = null;

	async function run(
		label: string,
		work: (options: { onProgress: (k: number) => void; signal: AbortSignal }) => Promise<void>,
	): Promise<void> {
		if (job) return;
		message = '';
		abort = new AbortController();
		job = { label, progress: 0 };
		try {
			await work({
				signal: abort.signal,
				onProgress: (progress) => {
					if (job) job.progress = progress;
				},
			});
			message = 'Saved to your downloads.';
		} catch (error) {
			if (!abort.signal.aborted) {
				console.error(error);
				message = error instanceof Error ? error.message : String(error);
			}
		} finally {
			job = null;
			abort = null;
		}
	}

	const name = (size: PhotoSize): string => `${slug}-${size.width}x${size.height}.png`;

	const snap = () =>
		run('Rendering', async () => {
			const size = sizes[picked];
			download(await controller.captureThumbnail({ ...size, type: 'image/png' }), name(size));
		});

	const trace = () =>
		run('Tracing rays', async (options) => {
			const size = sizes[picked];
			download(await tracePhoto(controller, size, options), name(size));
		});

	const film = () =>
		run('Recording', async (options) => {
			recording = true;
			onMode('tour');
			try {
				const { blob, extension } = await recordTour(controller, canvas, sizes[picked], options);
				download(blob, `${slug}.${extension}`);
			} finally {
				recording = false;
				onMode('orbit');
			}
		});

	onDestroy(() => abort?.abort());
</script>

<div class="photo" role="dialog" aria-label="Wallpaper and video">
	{#if job}
		<span class="title">{job.label}… {Math.round(job.progress * 100)}%</span>
		<div class="bar"><div style:width="{job.progress * 100}%"></div></div>
		<button type="button" onclick={() => abort?.abort()}>Cancel</button>
	{:else}
		<span class="title" id="photo-size">Wallpaper size</span>
		<fieldset aria-labelledby="photo-size">
			{#each sizes as size, i (size.label)}
				<button
					type="button"
					aria-pressed={picked === i}
					class={{ active: picked === i }}
					onclick={() => (picked = i)}
				>
					{size.label}<small>{size.width}×{size.height}</small>
				</button>
			{/each}
		</fieldset>
		<button type="button" class="primary" onclick={trace}>
			Ray-traced<small>real light and reflections, takes minutes</small>
		</button>
		<button type="button" onclick={snap}>As on screen<small>instant</small></button>
		{#if canRecord}
			<button type="button" onclick={film}
				>Fly-through video<small>{Math.round(controller.tourSeconds)} s, 60 fps, up to 4K</small
				></button
			>
		{/if}
		{#if message}<p role="status">{message}</p>{/if}
	{/if}
</div>

<style>
	.photo {
		position: absolute;
		bottom: 84px;
		left: 50%;
		transform: translateX(-50%);
		width: min(340px, calc(100vw - 32px));
		padding: 14px;
		border-radius: var(--radius);
		background: rgb(14 15 19 / 0.82);
		backdrop-filter: blur(10px);
		display: grid;
		gap: 8px;
		z-index: 12;
	}
	.title {
		font-size: 13px;
		color: var(--muted);
	}
	fieldset {
		margin: 0 0 6px;
		padding: 0;
		border: 0;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}
	button {
		display: grid;
		gap: 2px;
		place-items: center;
		align-content: center;
		min-height: 48px;
		padding: 6px 10px;
		border: 0;
		border-radius: 10px;
		background: var(--surface-2);
		color: var(--text);
		font-size: 14px;
		cursor: pointer;
	}
	small {
		font-size: 12px;
		opacity: 0.7;
	}
	button.active {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	button.primary {
		background: var(--accent);
		color: #1a1206;
	}
	p {
		margin: 0;
		font-size: 13px;
		color: var(--muted);
	}
	.bar {
		height: 4px;
		border-radius: 2px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.bar div {
		height: 100%;
		background: var(--accent);
	}
</style>
