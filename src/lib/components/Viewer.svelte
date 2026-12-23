<script lang="ts">
	import { dev } from '$app/env';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount, untrack } from 'svelte';

	import type {
		AtmosphereFactory,
		CameraMode,
		DioramaController,
		EntityFactory,
		QualityLevel,
		QualitySetting,
		SceneConfig,
		Season,
		SkyKind,
	} from '#engine';
	import { loadDioramaModule } from '#lib/client/diorama-loader.ts';
	import {
		FLY_SPEED,
		loadSettings,
		resolveSettings,
		saveSettings,
		type ViewerSettings,
	} from '#lib/client/settings.ts';
	import Icon from '#lib/components/Icon.svelte';
	import PhotoPanel from '#lib/components/PhotoPanel.svelte';
	import SettingsPanel from '#lib/components/SettingsPanel.svelte';
	import { withBase } from '#lib/paths.ts';
	import type { CardData } from '#lib/types.ts';
	import type { Diorama } from '#sdk';

	let { card, scene }: { card: CardData; scene: SceneConfig } = $props();

	type Status = 'loading' | 'ready' | 'error' | 'unsupported';

	let canvas: HTMLCanvasElement | undefined = $state();
	let status = $state<Status>('loading');
	let progress = $state(0);
	let errorMessage = $state('');
	let paused = $state(false);
	let capture = $state(false);
	let canFullscreen = $state(false);
	let controller = $state.raw<DioramaController | null>(null);
	let mountedSceneFingerprint = '';

	// Начальные значения из диорамы выставляются в onMount (пропсы здесь не захватываем).
	let menuOpen = $state(false);
	let hour = $state(13);
	let speed = $state(0);
	let skyKind = $state<SkyKind>('gradient');
	let settings = $state<ViewerSettings>({
		quality: 'auto',
		particles: true,
		autoRotate: false,
		showFps: false,
		flySpeed: FLY_SPEED.default,
	});
	let fps = $state(0);
	let effectiveQuality = $state<QualityLevel>('high');
	let dragging = false;
	let season = $state<Season>('default');
	let lamps = $state(true);
	let mode = $state<CameraMode>('orbit');
	let sound = $state(false);
	let photoOpen = $state(false);
	/** Идёт запись видео: интерфейс спрятан, чтобы не мешать. */
	let recording = $state(false);
	/** `?wallpaper` — чистая живая сцена без интерфейса: для «живых обоев» и заставок. */
	let bare = $state(false);
	let notice = $state('');

	// В dev мир печётся на лету (свежий на каждый запрос); в сборке — версия по содержимому.
	const worldUrl = (): string =>
		dev ? `/baked/${card.slug}.vxb?t=${Date.now()}` : withBase(card.world);

	// Старт и скорость времени и небо применяются без перезагрузки страницы; остальное — см. reload().
	const sceneFingerprint = (s: SceneConfig): string =>
		JSON.stringify({ ...s, time: { cycle: s.time.cycle }, sky: undefined });

	// Эффект срабатывает от правок диорамы при HMR, а не от выбора скорости в меню —
	// скорость зрителя сохраняется.
	$effect(() => {
		if (!controller) return;
		controller.setHour(scene.time.start);
		controller.setTimeSpeed(untrack(() => speed));
		controller.setSky(scene.sky);
		skyKind = scene.sky.kind;
	});

	async function atmosphereFor(diorama: Diorama): Promise<AtmosphereFactory> {
		const { createAtmosphereRuntime } = await import('#sdk');
		return (ctx) => createAtmosphereRuntime(diorama, ctx);
	}

	async function entitiesFor(diorama: Diorama): Promise<EntityFactory> {
		const { createEntityRuntime } = await import('#sdk');
		return (ctx) => createEntityRuntime(diorama.entities, { seed: diorama.seed, ...ctx });
	}

	function exposeDevApi(ctl: DioramaController): void {
		const upload = async (width: number, height: number, query = '') => {
			const blob = await ctl.captureThumbnail({ width, height });
			const response = await fetch(`/__dev/thumb/${card.slug}${query}`, {
				method: 'POST',
				body: blob,
				headers: { 'Content-Type': 'image/webp', 'X-Diorama-Thumb': '1' },
			});
			return await response.json();
		};
		window.__diorama = {
			slug: card.slug,
			setTime: (time) => ctl.setTime(time),
			setHour: (h) => ctl.setHour(h),
			advance: (seconds) => ctl.advance(seconds),
			setSky: (kind) => ctl.setSky({ kind }),
			setQuality: (q) => ctl.setQuality(q),
			setView(azimuth, elevation, zoom, target) {
				// Иначе автоповорот сразу уведёт камеру с выбранного ракурса.
				ctl.setAutoRotate(false);
				ctl.setView({ azimuth, elevation, zoom, target });
			},
			setSeason: (season) => ctl.setSeason(season),
			setMode: (mode) => ctl.setMode(mode),
			setLamps: (on) => ctl.setLamps(on),
			saveThumbnail: () => upload(1200, 800),
			shot: (name, width = 1200, height = 800) => upload(width, height, `?shot=${name}`),
		};
	}

	async function reload(): Promise<void> {
		// Контроллер берём до await: компонент может размонтироваться посреди HMR.
		const ctl = controller;
		if (!ctl) return;
		try {
			const diorama = await loadDioramaModule(card.slug, true);
			const entities = await entitiesFor(diorama);
			const atmosphere = await atmosphereFor(diorama);
			if (ctl !== controller) return;
			await ctl.reloadWorld(worldUrl(), entities, atmosphere);
			await invalidateAll();
			// Камера/туман/размер/подставка не применяются вживую — проще перезагрузить страницу.
			if (mountedSceneFingerprint && sceneFingerprint(scene) !== mountedSceneFingerprint) {
				location.reload();
			}
		} catch (error) {
			console.error('[diorama] не удалось перезагрузить мир', error);
		}
	}

	onMount(() => {
		let disposed = false;
		capture = new URLSearchParams(location.search).has('capture');
		bare = new URLSearchParams(location.search).has('wallpaper');
		canFullscreen = document.fullscreenEnabled === true;
		const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		hour = scene.time.start;
		speed = reducedMotion ? 0 : scene.time.speed;
		skyKind = scene.sky.kind;
		settings = resolveSettings(capture ? {} : loadSettings(() => localStorage), {
			autoRotate: scene.camera.autoRotate,
			reducedMotion,
			capture,
		});
		const config: SceneConfig = capture
			? { ...scene, camera: { ...scene.camera, autoRotate: false } }
			: {
					...scene,
					time: { ...scene.time, speed },
					camera: { ...scene.camera, autoRotate: settings.autoRotate },
				};
		const cleanups: Array<() => void> = [];
		mountedSceneFingerprint = sceneFingerprint(scene);

		(async () => {
			if (!canvas) return;
			try {
				const [engine, diorama] = await Promise.all([
					import('#engine'),
					loadDioramaModule(card.slug, dev),
				]);
				const ctl = await engine.mountDiorama(canvas, config, {
					url: worldUrl(),
					onProgress: (p) => {
						progress = p;
					},
					entities: await entitiesFor(diorama),
					atmosphere: await atmosphereFor(diorama),
					fixedTime: capture ? scene.captureTime : undefined,
					quality: settings.quality,
					particles: settings.particles,
					flySpeed: settings.flySpeed,
					assemble: !reducedMotion && !bare,
					onModeChange: (m) => {
						mode = m;
					},
					onLampsChange: (on) => {
						lamps = on;
					},
				});
				if (disposed) {
					ctl.dispose();
					return;
				}
				controller = ctl;
				status = 'ready';
				effectiveQuality = ctl.getQuality().effective;
				const poll = setInterval(() => {
					if (!dragging) hour = ctl.getHour();
					effectiveQuality = ctl.getQuality().effective;
					fps = ctl.getFps();
				}, 200);
				cleanups.push(() => clearInterval(poll));
				if (dev) exposeDevApi(ctl);
			} catch (error) {
				if (disposed) return;
				console.error(error);
				errorMessage = error instanceof Error ? error.message : String(error);
				status =
					error instanceof Error && error.name === 'NoGraphicsError' ? 'unsupported' : 'error';
			}
		})();

		const onUpdate = (data: { slug: string }) => {
			if (data.slug === card.slug || data.slug === '*') void reload();
		};
		import.meta.hot?.on('diorama:update', onUpdate);

		return () => {
			disposed = true;
			for (const cleanup of cleanups) cleanup();
			import.meta.hot?.off('diorama:update', onUpdate);
			controller?.dispose();
			controller = null;
			window.__diorama = undefined;
		};
	});

	function togglePause(): void {
		if (!controller) return;
		if (paused) controller.resume();
		else controller.pause();
		paused = !paused;
	}

	function persist(next: Partial<ViewerSettings>): void {
		settings = { ...settings, ...next };
		saveSettings(() => localStorage, settings);
	}

	const handlers = {
		onHourInput(h: number) {
			hour = h;
			controller?.setHour(h);
		},
		onDrag(d: boolean) {
			dragging = d;
		},
		onSpeed(s: number) {
			speed = s;
			controller?.setTimeSpeed(s);
		},
		onSky(kind: SkyKind) {
			skyKind = kind;
			controller?.setSky({
				kind,
				color: kind === 'solid' ? scene.sky.color : undefined,
				moon: kind === 'stylized' ? scene.sky.moon : undefined,
			});
		},
		onSeason(next: Season) {
			season = next;
			controller?.setSeason(next);
		},
		onLamps(on: boolean) {
			lamps = on;
			controller?.setLamps(on);
		},
		onAssemble() {
			menuOpen = false;
			controller?.playAssembly();
		},
		onQuality(q: QualitySetting) {
			persist({ quality: q });
			controller?.setQuality(q);
		},
		onParticles(on: boolean) {
			persist({ particles: on });
			controller?.setParticles(on);
		},
		onAutoRotate(on: boolean) {
			persist({ autoRotate: on });
			controller?.setAutoRotate(on);
		},
		onShowFps(on: boolean) {
			persist({ showFps: on });
		},
		onFlySpeed(multiplier: number) {
			persist({ flySpeed: multiplier });
			controller?.setFlySpeed(multiplier);
		},
		onReset() {
			hour = scene.time.start;
			speed = scene.time.speed;
			skyKind = scene.sky.kind;
			controller?.setHour(hour);
			controller?.setTimeSpeed(speed);
			controller?.setSky(scene.sky);
			handlers.onSeason('default');
			handlers.onLamps(true);
		},
	};

	function switchMode(next: CameraMode): void {
		if (!controller) return;
		const target = mode === next ? 'orbit' : next;
		if (controller.setMode(target)) mode = target;
		else say('There is nowhere to stand in this diorama.');
	}

	let noticeTimer: ReturnType<typeof setTimeout> | undefined;
	function say(text: string): void {
		notice = text;
		clearTimeout(noticeTimer);
		noticeTimer = setTimeout(() => (notice = ''), 3000);
	}

	function toggleSound(): void {
		sound = !sound;
		controller?.setSound(sound);
	}

	function onWindowKey(e: KeyboardEvent): void {
		if (e.key !== 'Escape') return;
		menuOpen = false;
		photoOpen = false;
		// Захват указателя браузер снимает сам; без захвата (перетаскивание, облёт) выходим здесь.
		if (mode !== 'orbit' && !recording) switchMode(mode);
	}

	function onWindowPointer(e: PointerEvent): void {
		const target = e.target as HTMLElement | null;
		if (menuOpen && !target?.closest('.panel, .settings-button')) menuOpen = false;
		if (photoOpen && !recording && !target?.closest('.photo, .photo-button')) photoOpen = false;
		// Клик по сцене снимает фокус с кнопок: иначе пробел нажимал бы их, а не поднимал камеру.
		if (target === canvas && document.activeElement instanceof HTMLElement)
			document.activeElement.blur();
	}

	function toggleFullscreen(): void {
		if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
		else void document.documentElement.requestFullscreen().catch(() => {});
	}
</script>

<svelte:window onkeydown={onWindowKey} onpointerdown={onWindowPointer} />

<div class={['viewer', { capture }]} data-status={status}>
	<canvas bind:this={canvas}></canvas>

	{#if status === 'loading'}
		<div class="overlay">
			{#if card.thumb}<img
					class="backdrop"
					src={withBase(card.thumb)}
					alt=""
					aria-hidden="true"
				/>{/if}
			<div class="panel">
				<span>Loading… {Math.round(progress * 100)}%</span>
				<div class="bar"><div style:width="{progress * 100}%"></div></div>
			</div>
		</div>
	{:else if status === 'unsupported'}
		<div class="overlay">
			{#if card.thumb}<img
					class="backdrop sharp"
					src={withBase(card.thumb)}
					alt={card.title}
				/>{/if}
			<div class="panel">
				<p>
					Your browser supports neither WebGPU nor WebGL2, so here is a snapshot of the diorama
					instead.
				</p>
			</div>
		</div>
	{:else if status === 'error'}
		<div class="overlay">
			<div class="panel">
				<p>Couldn’t load the diorama.</p>
				<p class="detail">{errorMessage}</p>
				<button type="button" onclick={() => location.reload()}>Retry</button>
			</div>
		</div>
	{/if}

	{#if notice}<div class="hud notice" role="status">{notice}</div>{/if}

	{#if !capture && !bare && status === 'ready' && controller && canvas && photoOpen}
		<PhotoPanel {controller} {canvas} slug={card.slug} bind:recording onMode={(m) => (mode = m)} />
	{/if}

	{#if !capture && !bare && !recording}
		<header class="hud top">
			<a class="back" href={resolve('/')}>← All dioramas</a>
			<h1>{card.title}</h1>
		</header>
		{#if status === 'ready'}
			{#if settings.showFps}
				<div class="hud fps">{fps > 0 ? fps : '—'} FPS</div>
			{/if}
			{#if mode === 'walk'}
				<div class="hud hint">
					<span><kbd>WASD</kbd> walk</span>
					<span><kbd>Space</kbd> jump</span>
					<span><kbd>Shift</kbd> run</span>
					<span>mouse to look · <kbd>Esc</kbd> to leave</span>
				</div>
			{/if}
			<div class="hud bottom">
				<button type="button" onclick={togglePause} aria-label={paused ? 'Resume' : 'Pause'}>
					<Icon name={paused ? 'play' : 'pause'} />
				</button>
				<button
					type="button"
					class={{ active: mode === 'walk' }}
					aria-pressed={mode === 'walk'}
					title="Walk inside"
					aria-label="Walk inside"
					onclick={() => switchMode('walk')}><Icon name="walk" /></button
				>
				<button
					type="button"
					class={{ active: mode === 'tour' }}
					aria-pressed={mode === 'tour'}
					title="Fly-through"
					aria-label="Fly-through"
					onclick={() => switchMode('tour')}><Icon name="tour" /></button
				>
				<button
					type="button"
					class={{ active: sound }}
					aria-pressed={sound}
					title="Sound"
					aria-label="Sound"
					onclick={toggleSound}><Icon name={sound ? 'sound' : 'mute'} /></button
				>
				<button
					type="button"
					class={['photo-button', { active: photoOpen }]}
					aria-expanded={photoOpen}
					title="Wallpaper and video"
					aria-label="Wallpaper and video"
					onclick={() => (photoOpen = !photoOpen)}><Icon name="photo" /></button
				>
				{#if canFullscreen}
					<button type="button" onclick={toggleFullscreen} aria-label="Fullscreen"
						><Icon name="fullscreen" /></button
					>
				{/if}
			</div>
			<button
				type="button"
				class="settings-button"
				aria-expanded={menuOpen}
				aria-label="Settings"
				onclick={() => (menuOpen = !menuOpen)}>⚙ <span class="label">Settings</span></button
			>
			{#if menuOpen}
				<SettingsPanel
					{hour}
					{speed}
					sky={skyKind}
					{season}
					{lamps}
					quality={settings.quality}
					{effectiveQuality}
					particles={settings.particles}
					autoRotate={settings.autoRotate}
					showFps={settings.showFps}
					flySpeed={settings.flySpeed}
					{...handlers}
				/>
			{/if}
		{/if}
	{/if}
</div>

<style>
	.viewer {
		position: fixed;
		inset: 0;
		background: var(--bg);
		overscroll-behavior: none;
	}
	canvas {
		width: 100%;
		height: 100%;
		display: block;
		touch-action: none;
	}
	.overlay {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		overflow: hidden;
	}
	.backdrop {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		filter: blur(18px) brightness(0.6);
		transform: scale(1.1);
	}
	.backdrop.sharp {
		filter: none;
		transform: none;
	}
	.panel {
		position: relative;
		max-width: min(90vw, 420px);
		padding: 18px 22px;
		border-radius: var(--radius);
		background: rgb(14 15 19 / 0.75);
		backdrop-filter: blur(8px);
		text-align: center;
	}
	.panel p {
		margin: 0 0 8px;
	}
	.detail {
		color: var(--muted);
		font-size: 13px;
	}
	.bar {
		margin-top: 10px;
		width: 240px;
		height: 4px;
		border-radius: 2px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.bar div {
		height: 100%;
		background: var(--accent);
		transition: width 0.15s linear;
	}
	.hud {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 14px;
		border-radius: var(--radius);
		background: rgb(14 15 19 / 0.55);
		backdrop-filter: blur(8px);
	}
	.top {
		top: 16px;
		left: 16px;
	}
	.top h1 {
		font-size: 16px;
		margin: 0;
	}
	.back {
		color: var(--muted);
		font-size: 14px;
	}
	.back:hover {
		color: var(--text);
	}
	.fps {
		bottom: 16px;
		left: 16px;
		padding: 6px 10px;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	.bottom {
		bottom: 16px;
		left: 50%;
		transform: translateX(-50%);
	}
	.bottom {
		gap: 6px;
		padding: 8px;
	}
	.bottom button {
		display: grid;
		place-items: center;
	}
	.bottom button.active {
		background: var(--accent);
		color: #1a1206;
	}
	.hint {
		bottom: 84px;
		left: 50%;
		transform: translateX(-50%);
		font-size: 13px;
		color: var(--muted);
		white-space: nowrap;
	}
	.hint kbd {
		padding: 1px 6px;
		border-radius: 5px;
		background: var(--surface-2);
		color: var(--text);
		font: inherit;
	}
	.notice {
		top: 76px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 11;
	}
	@media (pointer: coarse) {
		.hint {
			display: none;
		}
	}
	button {
		min-width: 40px;
		height: 40px;
		border: 0;
		border-radius: 10px;
		background: var(--surface-2);
		color: var(--text);
		font-size: 15px;
		cursor: pointer;
	}
	button:hover {
		background: #2a2e39;
	}
	.settings-button {
		position: absolute;
		top: 16px;
		right: 16px;
		padding: 0 14px;
		background: rgb(14 15 19 / 0.55);
		backdrop-filter: blur(8px);
	}
	@media (max-width: 600px) {
		.settings-button .label {
			display: none;
		}
	}
</style>
