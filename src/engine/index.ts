import { DayClock, TIME_SYNONYMS } from './atmosphere/daycycle.ts';
import { foliageWeight, type Season, seasonWeights, snowfall } from './atmosphere/seasons.ts';
import { EntityLayer } from './entities/layer.ts';
import { LightLayer } from './lights.ts';
import { openWorld } from './open-world.ts';
import { type GroundField, ParticleLayer } from './particles/layer.ts';
import { pickVoxel } from './play/pick.ts';
import { findSounds, Soundscape } from './play/soundscape.ts';
import { autoTour, clearTour, tourLength, tourPose } from './play/tour.ts';
import { WalkView } from './play/walk-view.ts';
import { type Cell, findSpawn } from './play/walk.ts';
import { FlyInput, flyVelocity } from './render/fly.ts';
import { FpsMeter } from './render/fps.ts';
import { createWorldMaterials } from './render/materials.ts';
import { PaletteAtlas } from './render/palette-atlas.ts';
import { QuadStore } from './render/quad-store.ts';
import {
	type DeviceCaps,
	lowerQuality,
	resolveQuality,
	shouldDowngrade,
} from './render/quality.ts';
import { backendName, createRenderer } from './render/renderer.ts';
import { Stage } from './render/stage.ts';
import { createAtmosphereUniforms } from './render/uniforms.ts';
import { VolumeLight } from './render/volume-light.ts';
import { VoxelGroup } from './render/voxel-group.ts';
import type {
	AtmosphereFactory,
	AtmosphereSpec,
	EntityFactory,
	EntityInstance,
	Material,
	QualityLevel,
	QualitySetting,
	SceneConfig,
	SkyConfig,
	TimeOfDay,
	Vec3,
	WorldContext,
} from './types.ts';
import { buildHeightmap, surfaceBelow } from './voxel/heightmap.ts';
import type { LightVolume } from './voxel/light-volume.ts';
import type { RegionMesh } from './voxel/region.ts';
import { decodeVxb } from './voxel/vxb.ts';
import type { VoxelWorld } from './voxel/world.ts';
import { addRegion } from './world-mesh.ts';

export { SEASONS, type Season } from './atmosphere/seasons.ts';
export { LoadError } from './load.ts';
export { NoGraphicsError } from './render/renderer.ts';
export type {
	AtmosphereFactory,
	AtmosphereSpec,
	BaseStyle,
	CameraConfig,
	EmitterSpec,
	EntityFactory,
	EntityInstance,
	LightSpec,
	QualityLevel,
	QualitySetting,
	SceneConfig,
	SkyConfig,
	SkyKind,
	TimeConfig,
	TimeOfDay,
	TourShot,
	Vec3,
	WorldContext,
} from './types.ts';
export { VxbError } from './voxel/vxb.ts';

export interface MountOptions {
	/** URL запечённого мира (.vxb). */
	url: string;
	/** 0..1: скачивание — первая половина, мешинг — вторая. */
	onProgress?: (progress: number) => void;
	/** Фабрика сущностей; вызывается после загрузки мира (якоря и земля известны). */
	entities?: EntityFactory;
	/** Зафиксировать время анимации (режим скриншота). */
	fixedTime?: number;
	/** Качество картинки; по умолчанию 'auto'. В режиме скриншота всегда high. */
	quality?: QualitySetting;
	/** Фабрика частиц и света; вызывается после сущностей (известны их id). */
	atmosphere?: AtmosphereFactory;
	/** Показывать частицы (по умолчанию да). */
	particles?: boolean;
	/** Множитель скорости полёта WASD (по умолчанию 1). */
	flySpeed?: number;
	/** Мир собирается из кусочков при открытии. */
	assemble?: boolean;
	season?: Season;
	/** Режим камеры сменился сам (Esc из прогулки, негде встать). */
	onModeChange?: (mode: CameraMode) => void;
	/** Зритель щёлкнул по светящемуся вокселю — свет погас или зажёгся. */
	onLampsChange?: (on: boolean) => void;
}

/** orbit — вращение вокруг диорамы, walk — прогулка от первого лица, tour — облёт. */
export type CameraMode = 'orbit' | 'walk' | 'tour';

export interface CaptureOptions {
	width?: number;
	height?: number;
	quality?: number;
	/** По умолчанию webp; png — без потерь, для обоев. */
	type?: 'image/webp' | 'image/png';
}

export interface DioramaController {
	readonly backend: 'webgpu' | 'webgl2';
	readonly paused: boolean;
	/** Синоним для `setHour` (dawn 6.5, day 13, sunset 18.5, night 23). */
	setTime(time: TimeOfDay): void;
	setHour(hour: number): void;
	getHour(): number;
	setTimeSpeed(speed: number): void;
	getTimeSpeed(): number;
	setSky(sky: SkyConfig): void;
	getSky(): SkyConfig;
	setQuality(setting: QualitySetting): void;
	getQuality(): { setting: QualitySetting; effective: QualityLevel };
	pause(): void;
	resume(): void;
	/** Перезагрузить мир (и сущности) без перезагрузки страницы; камера сохраняется. */
	reloadWorld(url: string, entities?: EntityFactory, atmosphere?: AtmosphereFactory): Promise<void>;
	setParticles(on: boolean): void;
	setAutoRotate(on: boolean): void;
	/** Множитель скорости полёта WASD (1 — базовая). */
	setFlySpeed(multiplier: number): void;
	/** Ракурс: азимут и наклон в градусах, zoom — множитель расстояния (1 — как в диораме). */
	setView(view: { azimuth: number; elevation: number; zoom?: number; target?: Vec3 }): void;
	/** Пересоздать сущности на текущем мире. */
	setEntities(factory: EntityFactory | undefined): void;
	/** Кадров в секунду (0 — на паузе или до первого замера). */
	getFps(): number;
	/** Сменить сезон (плавно; в режиме скриншота — сразу). */
	setSeason(season: Season): void;
	getSeason(): Season;
	/** Выключить или зажечь все лампы диорамы. */
	setLamps(on: boolean): void;
	getLamps(): boolean;
	/** false — в этот режим перейти нельзя (негде встать). */
	setMode(mode: CameraMode): boolean;
	getMode(): CameraMode;
	/** Длина облёта, секунд; setMode('tour') начинает его сначала. */
	readonly tourSeconds: number;
	/** Собрать мир заново на глазах у зрителя. */
	playAssembly(): void;
	/** Включать — по жесту пользователя (политика автозапуска браузеров). */
	setSound(on: boolean): void;
	/** Всё, что нужно трассировщику для снимка того, что сейчас на экране. */
	still(): Promise<StillInput | null>;
	/** Рисовать в фиксированном разрешении (запись видео); null — снова по размеру холста. */
	setOutputSize(size: { width: number; height: number } | null): void;
	/** Сдвинуть время на dt секунд и нарисовать кадр сразу: покадровая запись видео на паузе. */
	advance(dt: number): void;
	/** Кадр в заданном разрешении. PNG (обои) снимается в качестве high. */
	captureThumbnail(options?: CaptureOptions): Promise<Blob>;
	dispose(): void;
}

/** Состояние сцены на этот момент — вход `buildScene` из `src/tracer`. */
export interface StillInput {
	config: SceneConfig;
	world: VoxelWorld;
	detail: VoxelWorld | null;
	materials: readonly Material[];
	light: LightVolume;
	entities: readonly EntityInstance[];
	atmosphere: AtmosphereSpec;
	surface: Int16Array;
	hour: number;
	time: number;
	season: Season;
	lamps: number;
	camera: { position: Vec3; target: Vec3; fov: number };
}

/** За сколько секунд мир собирается из кусочков. */
const ASSEMBLY_SECONDS = 3.2;

/** Монтирует диораму в canvas. Резолвится, когда весь мир загружен и смеширован. */
export async function mountDiorama(
	canvas: HTMLCanvasElement,
	config: SceneConfig,
	options: MountOptions,
): Promise<DioramaController> {
	const renderer = await createRenderer(canvas);
	const uniforms = createAtmosphereUniforms();
	const palette = new PaletteAtlas();
	const volume = new VolumeLight(uniforms);
	const quads = new QuadStore();
	const shading = { uniforms, palette, volume, quads };
	const stage = new Stage(renderer, config, shading);
	const materials = createWorldMaterials(shading);
	const capture = options.fixedTime !== undefined;
	const clock = new DayClock(config.time);
	// В режиме скриншота часы не идут (advance не вызывается) — час стоит на time.start,
	// пока его явно не сменят через setHour (ревью ночного кадра).
	const currentHour = (): number => clock.hour;
	const caps: DeviceCaps = {
		backend: backendName(renderer),
		cores: navigator.hardwareConcurrency || 4,
		coarsePointer: window.matchMedia('(pointer: coarse)').matches,
	};
	let qualitySetting: QualitySetting = options.quality ?? 'auto';
	let frameSamples: number[] | null = null;
	let particles: ParticleLayer | null = null;
	let seasonSnow: ParticleLayer | null = null;
	let lights: LightLayer | null = null;
	/** Заданный размер кадра (запись видео) или null — по холсту. */
	let output: { width: number; height: number } | null = null;
	const setLevel = (level: QualityLevel): void => {
		stage.setQuality(level);
		particles?.setDensity(stage.preset.particles);
		seasonSnow?.setDensity(stage.preset.particles);
		// Качество меняет плотность пикселей; при записи размер кадра задан жёстко.
		if (output) resize();
	};
	const applyQuality = (): void => {
		setLevel(resolveQuality(qualitySetting, caps, capture));
		// Наблюдаем первые 3 с только в «Авто» и не в режиме скриншота.
		frameSamples = qualitySetting === 'auto' && !capture ? [] : null;
	};
	applyQuality();
	let loading: AbortController | null = null;
	let userPaused = false;
	let disposed = false;

	let entityFactory = options.entities;
	let worldContext: WorldContext | null = null;
	let layer: EntityLayer | null = null;
	let atmosphereFactory = options.atmosphere;
	let field: GroundField | null = null;
	let particlesEnabled = options.particles ?? true;
	const positionOf = (index: number) => layer?.positionOf(index) ?? null;
	let animTime = options.fixedTime ?? 0;
	let lastFrame = performance.now();
	// Кадр карточки не двигается с клавиатуры.
	const fly = capture ? null : new FlyInput(window);
	let flyMultiplier = options.flySpeed ?? 1;
	const fps = new FpsMeter();

	let voxels: {
		world: VoxelWorld;
		materials: readonly Material[];
		light: LightVolume | null;
		/** Скачанный файл: мелкие воксели остаются в нём. */
		file: Uint8Array;
		hasDetail: boolean;
	} | null = null;
	let spec: AtmosphereSpec = { emitters: [], lights: [] };
	let instances: readonly EntityInstance[] = [];
	let season: Season = options.season ?? 'default';
	const applySeason = (k: number): void => {
		const goal = seasonWeights(season);
		for (const name of ['spring', 'autumn', 'winter'] as const) {
			const u = uniforms[name];
			const next = u.value + (goal[name] - u.value) * k;
			u.value = Math.abs(goal[name] - next) < 0.002 ? goal[name] : next;
		}
	};
	applySeason(1);
	let lampsOn = true;
	/** Секунды с начала сборки мира; null — мир собран. */
	let assembling: number | null = null;
	if (options.assemble && !capture) uniforms.assembly.value = 0;
	let mode: CameraMode = 'orbit';
	let walk: WalkView | null = null;
	let tourTime = 0;
	const ownTour = (config.camera.tour?.length ?? 0) > 0;
	let shots = ownTour ? (config.camera.tour ?? []) : autoTour(config);
	let sound: Soundscape | null = null;
	// В режиме скриншота сцена статична: кадр рисуется, только когда что-то поменялось
	// (камера, настройки, мир). Иначе слабая (программная) графика захлёбывается.
	let dirty = true;
	const invalidate = (): void => {
		dirty = true;
	};
	stage.controls.addEventListener('change', invalidate);

	/** Сущности собираются вместе с миром, а дым и искры идут уже из готового. */
	const showLife = (): void => {
		if (particles) particles.group.visible = uniforms.assembly.value > 0.92 && particlesEnabled;
	};

	const frame = (): void => {
		renderer.updateFrame();
		uniforms.time.value = animTime;
		showLife();
		stage.setHour(currentHour());
		layer?.update(animTime);
		particles?.update(positionOf, uniforms.night.value);
		if (seasonSnow) {
			seasonSnow.group.visible = particlesEnabled && uniforms.winter.value > 0.05;
			seasonSnow.update(positionOf, 0, uniforms.winter.value);
		}
		lights?.update(animTime, uniforms.night.value, positionOf);
		stage.render();
	};

	// Когда анимационный цикл не крутится (пауза/скрытая вкладка), setSize и
	// изменение времени суток сами по себе не перерисовывают кадр — дорисовываем вручную.
	const redrawIfIdle = (): void => {
		invalidate();
		if (!disposed && (userPaused || document.hidden)) frame();
	};

	const resize = (): void => {
		if (output) {
			renderer.setPixelRatio(1);
			stage.resize(output.width, output.height);
		} else stage.resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
		redrawIfIdle();
	};
	const observer = new ResizeObserver(resize);
	observer.observe(canvas);
	resize();

	/** Сдвигает всё живое на dt секунд: камеру, анимацию, часы, сезон, сборку мира. */
	const tick = (dt: number): void => {
		if (walk && fly) {
			stage.setPose(walk.update(dt, fly.keys));
		} else if (mode === 'tour') {
			tourTime += dt;
			stage.setPose(tourPose(shots, tourTime));
		} else if (fly && fly.keys.size > 0) {
			const v = flyVelocity(fly.keys, stage.yaw, stage.flySpeed * flyMultiplier);
			stage.pan([v[0] * dt, v[1] * dt, v[2] * dt]);
		}
		animTime += dt;
		clock.advance(dt);
		applySeason(1 - Math.exp(-dt * 2.2));
		stage.lamps += ((lampsOn ? 1 : 0) - stage.lamps) * (1 - Math.exp(-dt * 7));
		if (assembling !== null) {
			assembling += dt;
			uniforms.assembly.value = Math.min(1, assembling / ASSEMBLY_SECONDS);
			if (uniforms.assembly.value === 1) assembling = null;
		}
	};

	const loop = (): void => {
		if (capture) {
			if (!dirty) return;
			dirty = false;
			frame();
			return;
		}
		const now = performance.now();
		const raw = Math.max(0, (now - lastFrame) / 1000);
		const dt = Math.min(0.1, raw);
		fps.sample(raw);
		tick(dt);
		const eye = stage.camera.position;
		sound?.update({
			position: [eye.x, eye.y, eye.z],
			span: Math.max(config.size[0], config.size[2]),
			night: uniforms.night.value,
			winter: uniforms.winter.value,
		});
		if (frameSamples) {
			frameSamples.push(dt * 1000);
			const verdict = shouldDowngrade(frameSamples);
			if (verdict !== null) {
				frameSamples = null;
				if (verdict) setLevel(lowerQuality(stage.quality));
			}
		}
		lastFrame = now;
		frame();
	};
	const syncLoop = (): void => {
		const running = !userPaused && !document.hidden && !disposed;
		if (running) lastFrame = performance.now();
		else fps.reset();
		if (running) sound?.resume();
		else sound?.suspend();
		void renderer.setAnimationLoop(running ? loop : null);
	};
	document.addEventListener('visibilitychange', syncLoop);
	syncLoop();

	const rebuildAtmosphere = (): void => {
		particles?.dispose();
		particles = null;
		lights?.dispose();
		lights = null;
		if (disposed || !atmosphereFactory || !worldContext || !field) return;
		try {
			spec = atmosphereFactory({
				...worldContext,
				size: config.size,
				entityIds: layer?.ids ?? [],
			});
			particles = new ParticleLayer(spec.emitters, field, uniforms);
			particles.setDensity(stage.preset.particles);
			particles.setEnabled(particlesEnabled);
			stage.scene.add(particles.group);
			lights = new LightLayer(spec.lights);
			stage.scene.add(lights.group);
		} catch (error) {
			console.error('[diorama] не удалось создать атмосферу:', error);
		}
	};

	const rebuildEntities = (): void => {
		if (disposed) return;
		layer?.dispose();
		layer = null;
		// Новый слой сущностей — свежий FlockSim; без сброса долгая сессия пересимулировала бы
		// стаю с t=0 до текущего animTime на каждый reload (фриз главного потока).
		animTime = options.fixedTime ?? 0;
		if (entityFactory && worldContext) {
			try {
				instances = entityFactory(worldContext);
				layer = new EntityLayer([...instances], materials, palette, quads);
				stage.scene.add(layer.group);
				layer.update(animTime);
			} catch (error) {
				console.error('[diorama] не удалось создать сущности:', error);
			}
		}
		rebuildAtmosphere();
		redrawIfIdle();
	};

	const loadWorld = async (url: string, progressive: boolean): Promise<void> => {
		loading?.abort();
		const attempt = new AbortController();
		loading = attempt;
		const target = progressive ? stage.world : new VoxelGroup();
		// Палитру и свет меняем вместе с мешем: иначе старый мир мигнёт чужими цветами.
		const dress = (list: readonly Material[], light: LightVolume | null): void => {
			palette.setWorld(list);
			volume.set(light);
		};
		let first: RegionMesh | null = null;
		const { head, world, light, regions, file } = await openWorld(url, {
			signal: attempt.signal,
			onProgress: options.onProgress,
			// Один кусок ставим сразу: пока качаются остальные, видеокарта успеет собрать шейдеры.
			// Зритель его не видит — без анимации сборки мир скрыт, а с ней ещё не начал расти.
			onFirst: progressive
				? (about, lit, region) => {
						if (disposed) return;
						first = region;
						dress(about.materials, lit);
						stage.expectWorld(about);
						target.visible = uniforms.assembly.value < 1;
						addRegion(region, target, materials, quads);
						invalidate();
					}
				: undefined,
		});
		if (disposed || attempt.signal.aborted) return;
		const { materials: list, anchors } = head;
		stage.expectWorld(head);
		quads.reserve(quads.end + head.quads);
		for (const region of regions) if (region !== first) addRegion(region, target, materials, quads);
		const heightmap = buildHeightmap(world, list);
		const context: WorldContext = { anchors, groundAt: heightmap.groundAt };
		if (!progressive) {
			dress(list, light);
			stage.replaceWorld(target);
		} else {
			if (regions.length === 0) dress(list, light);
			if (options.assemble && !capture) assembling = 0;
		}
		voxels = { world, materials: list, light, file, hasDetail: head.hasDetail };
		worldContext = context;
		field = { ...heightmap, below: (y) => surfaceBelow(world, y) };
		if (!ownTour) {
			shots = clearTour(
				autoTour(config),
				(origin, direction) => pickVoxel(world, origin, direction, 1e4)?.distance ?? Infinity,
			);
		}
		seasonSnow?.dispose();
		seasonSnow = new ParticleLayer([snowfall(config.size, config.seed)], heightmap, uniforms);
		seasonSnow.setDensity(stage.preset.particles);
		stage.scene.add(seasonSnow.group);
		target.visible = true;
		rebuildEntities();
	};

	const cellAt = (x: number, y: number, z: number): Cell => {
		const id = voxels?.world.get(x, y, z) ?? 0;
		if (!voxels || id === 0) return 'empty';
		return voxels.materials[id - 1].kind === 'water' ? 'water' : 'solid';
	};

	const setLamps = (on: boolean): void => {
		lampsOn = on;
		if (capture || userPaused) stage.lamps = on ? 1 : 0;
		redrawIfIdle();
	};

	/** Ракурс зрителя до прогулки или облёта — туда и вернёмся. */
	let orbitView: Vec3 | null = null;
	const setMode = (next: CameraMode): boolean => {
		if (capture || next === mode) {
			if (next === 'tour') tourTime = 0;
			return !capture;
		}
		if (next === 'walk') {
			const t = stage.controls.target;
			const spawn = findSpawn(config.size, [t.x, t.y, t.z], cellAt);
			if (!spawn) return false;
			if (mode === 'orbit') orbitView = stage.camera.position.toArray() as Vec3;
			walk = new WalkView(canvas, spawn, stage.yaw, cellAt);
		} else {
			walk?.dispose();
			walk = null;
			if (next === 'tour') {
				if (mode === 'orbit') orbitView = stage.camera.position.toArray() as Vec3;
				tourTime = 0;
			} else {
				if (orbitView) stage.camera.position.set(...orbitView);
				stage.setPose(null);
			}
		}
		mode = next;
		redrawIfIdle();
		return true;
	};
	const onLockChange = (): void => {
		// Esc снимает захват указателя — заодно выходим из прогулки.
		if (mode === 'walk' && document.pointerLockElement === null && walk) {
			setMode('orbit');
			options.onModeChange?.('orbit');
		}
	};
	document.addEventListener('pointerlockchange', onLockChange);

	// Клик (не перетаскивание): сущность под курсором реагирует, светящийся воксель — выключатель.
	let press: { x: number; y: number; at: number } | null = null;
	const onPress = (e: PointerEvent): void => {
		press = { x: e.clientX, y: e.clientY, at: performance.now() };
	};
	const onRelease = (e: PointerEvent): void => {
		const p = press;
		press = null;
		if (!p || mode === 'walk' || performance.now() - p.at > 350) return;
		if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) return;
		const rect = canvas.getBoundingClientRect();
		const ray = stage.rayAt(
			((e.clientX - rect.left) / rect.width) * 2 - 1,
			1 - ((e.clientY - rect.top) / rect.height) * 2,
		);
		const wall = voxels
			? pickVoxel(voxels.world, ray.origin, ray.direction, stage.camera.far)
			: null;
		const target = layer?.pick(ray.origin, ray.direction);
		// Небольшой запас: ноги персонажа утоплены в землю, а сфера грубая.
		if (target && (!wall || target.distance < wall.distance + 1.5)) {
			layer?.react(target.index, animTime);
			return;
		}
		if (wall && voxels && voxels.materials[wall.material - 1].emissive > 0) {
			setLamps(!lampsOn);
			options.onLampsChange?.(lampsOn);
		}
	};
	if (!capture) {
		canvas.addEventListener('pointerdown', onPress);
		canvas.addEventListener('pointerup', onRelease);
	}

	const dispose = (): void => {
		if (disposed) return;
		disposed = true;
		canvas.removeEventListener('pointerdown', onPress);
		canvas.removeEventListener('pointerup', onRelease);
		document.removeEventListener('pointerlockchange', onLockChange);
		walk?.dispose();
		walk = null;
		sound?.dispose();
		sound = null;
		seasonSnow?.dispose();
		seasonSnow = null;
		void renderer.setAnimationLoop(null);
		stage.controls.removeEventListener('change', invalidate);
		fly?.dispose();
		observer.disconnect();
		document.removeEventListener('visibilitychange', syncLoop);
		loading?.abort();
		layer?.dispose();
		layer = null;
		particles?.dispose();
		particles = null;
		lights?.dispose();
		lights = null;
		stage.dispose();
		for (const material of Object.values(materials)) material.dispose();
		palette.dispose();
		volume.dispose();
		quads.dispose();
		void renderer.dispose();
	};

	try {
		await loadWorld(options.url, true);
	} catch (error) {
		dispose();
		throw error;
	}

	return {
		backend: backendName(renderer),
		get paused() {
			return userPaused;
		},
		setTime(time) {
			if (!(time in TIME_SYNONYMS))
				throw new Error(`setTime: ${Object.keys(TIME_SYNONYMS).join(', ')}; час — setHour`);
			clock.setHour(TIME_SYNONYMS[time]);
			redrawIfIdle();
		},
		setHour(hour) {
			clock.setHour(hour);
			redrawIfIdle();
		},
		getHour: currentHour,
		setTimeSpeed(speed) {
			clock.setSpeed(speed);
		},
		getTimeSpeed: () => (capture ? 0 : clock.speed),
		setSky(sky) {
			stage.setSky(sky);
			redrawIfIdle();
		},
		getSky: () => stage.sky,
		setQuality(setting) {
			qualitySetting = setting;
			applyQuality();
			redrawIfIdle();
		},
		getQuality: () => ({ setting: qualitySetting, effective: stage.quality }),
		setAutoRotate(on) {
			stage.setAutoRotate(on);
		},
		setFlySpeed(multiplier) {
			flyMultiplier = Math.max(0, multiplier);
		},
		setView({ azimuth, elevation, zoom, target }) {
			stage.setView(azimuth, elevation, zoom, target);
			redrawIfIdle();
		},
		setParticles(on) {
			particlesEnabled = on;
			particles?.setEnabled(on);
			redrawIfIdle();
		},
		pause() {
			userPaused = true;
			syncLoop();
		},
		resume() {
			userPaused = false;
			syncLoop();
		},
		reloadWorld: (url, entities, atmosphere) => {
			if (entities !== undefined) entityFactory = entities;
			if (atmosphere !== undefined) atmosphereFactory = atmosphere;
			return loadWorld(url, false);
		},
		setSeason(next) {
			season = next;
			if (capture || userPaused) applySeason(1);
			redrawIfIdle();
		},
		getSeason: () => season,
		setLamps,
		getLamps: () => lampsOn,
		setMode,
		getMode: () => mode,
		tourSeconds: tourLength(shots),
		playAssembly() {
			if (capture) return;
			uniforms.assembly.value = 0;
			assembling = 0;
		},
		setSound(on) {
			sound?.dispose();
			sound = null;
			if (!on || !voxels) return;
			sound = new Soundscape(
				findSounds(voxels.world, voxels.materials, spec.emitters, foliageWeight),
			);
			sound.resume();
		},
		getFps: () => fps.value,
		setEntities(factory) {
			entityFactory = factory;
			rebuildEntities();
		},
		async still() {
			if (!voxels?.light || !field) return null;
			const { world, materials: list, light, file, hasDetail } = voxels;
			const surface = field.surface;
			const { position, target, fov } = stage.pose;
			const shot = {
				config: { ...config, sky: stage.sky },
				world,
				materials: list,
				light,
				entities: instances,
				atmosphere: particlesEnabled ? spec : { ...spec, emitters: [] },
				surface,
				hour: currentHour(),
				time: animTime,
				season,
				lamps: lampsOn ? 1 : 0,
				camera: { position, target, fov },
			};
			return { ...shot, detail: hasDetail ? (await decodeVxb(file)).detail : null };
		},
		setOutputSize(size) {
			output = size;
			if (!size) stage.applyPixelRatio();
			resize();
		},
		advance(dt) {
			tick(dt);
			frame();
		},
		async captureThumbnail({
			width = 1200,
			height = 800,
			quality = 0.9,
			type = 'image/webp',
		} = {}) {
			const previousLevel = stage.quality;
			if (type === 'image/png' && previousLevel !== 'high') setLevel('high');
			// Снимок посреди сборки показал бы пустоту — на кадр собираем мир целиком.
			const assembly = uniforms.assembly.value;
			uniforms.assembly.value = 1;
			renderer.setPixelRatio(1);
			stage.resize(width, height);
			try {
				// render и toBlob в одной задаче — буфер кадра ещё не сброшен.
				return await new Promise<Blob>((resolve, reject) => {
					frame();
					canvas.toBlob(
						(blob) => (blob ? resolve(blob) : reject(new Error('canvas.toBlob вернул null'))),
						type,
						quality,
					);
				});
			} finally {
				uniforms.assembly.value = assembly;
				if (stage.quality !== previousLevel) setLevel(previousLevel);
				stage.applyPixelRatio();
				resize();
			}
		},
		dispose,
	};
}
