import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { exp, Fn, fog, max, oneMinus, positionView, positionWorld, smoothstep } from 'three/tsl';
import {
	BoxGeometry,
	Color,
	DirectionalLight,
	Group,
	HemisphereLight,
	Mesh,
	type NodeBuilder,
	PerspectiveCamera,
	Scene,
	Vector2,
	Vector3,
	type WebGPURenderer,
} from 'three/webgpu';

import {
	emissiveScale,
	lightingAt,
	moonDirection,
	nightFactor,
	sunDirection,
} from '../atmosphere/daycycle.ts';
import { createSkyView, type SkyView } from '../atmosphere/skies.ts';
import type { CameraPose } from '../play/tour.ts';
import type { LookConfig, QualityLevel, SceneConfig, SkyConfig, Vec3 } from '../types.ts';
import { SUN_BOUNCE } from '../voxel/light-volume.ts';
import type { VxbHead } from '../voxel/vxb.ts';
import { type BackdropView, createBackdropView } from './backdrop-view.ts';
import { type Box, clampPan } from './fly.ts';
import { createBaseMaterial, type PixelPlace, type WorldShading } from './materials.ts';
import { createPipeline, type Pipeline } from './pipeline.ts';
import { QUALITY_PRESETS, type QualityPreset } from './quality.ts';
import { VoxelRaster } from './raster.ts';
import { SunShadow } from './sun-shadow.ts';
import { type AtmosphereUniforms, colorUniform, floatUniform } from './uniforms.ts';
import { VoxelGroup } from './voxel-group.ts';

const BASE_FOV = 40;

function disposeGroup(group: Group): void {
	group.traverse((object) => {
		if (object instanceof Mesh) object.geometry.dispose();
	});
}

/** Сцена диорамы: камера с orbit-управлением, небо, солнце с тенью, подставка, группа мира. */
export class Stage {
	readonly scene = new Scene();
	readonly camera: PerspectiveCamera;
	readonly controls: OrbitControls;
	world = new VoxelGroup();

	private readonly sun = new DirectionalLight();
	private readonly sunShadow: SunShadow;
	private readonly toSun = new Vector3();
	private readonly hemi = new HemisphereLight();
	private skyView: SkyView;
	sky: SkyConfig;
	private readonly skyRadius: number;
	private readonly seed: number;
	private lastHour = 13;
	/** 0 — все лампы выключены, 1 — горят. */
	lamps = 1;
	/** Камерой управляют снаружи (прогулка, облёт) — OrbitControls молчит. */
	private external = false;
	private readonly hazeColor = colorUniform(new Color('#ffffff'));
	/** Глубина (от камеры), с которой начинается дымка: передний край диорамы. */
	private readonly hazeNear = floatUniform(0);
	private readonly backdrop: BackdropView | null;
	private readonly fill: number;
	private readonly look: LookConfig | undefined;
	private readonly tiltShift: number;
	private readonly center: Vector3;
	private readonly radius: number;
	/** Полудиагональ диорамы в плане. */
	private readonly radiusXZ: number;
	private base: Mesh | null = null;
	quality: QualityLevel = 'high';
	preset: QualityPreset = QUALITY_PRESETS.high;
	private pipeline: Pipeline | null = null;
	/** Быстрый путь для непрозрачных вокселей; без WebGPU его нет. */
	private readonly raster: VoxelRaster | null = null;
	private readonly frameSize = new Vector2();
	private readonly uniforms: AtmosphereUniforms;
	private readonly span: number;
	/** Расстояние камеры до цели из конфига диорамы — «zoom 1» для setView. */
	private readonly baseDistance: number;
	/** Куда может улететь цель камеры при полёте с клавиатуры. */
	private readonly flyBox: Box;

	constructor(
		private readonly renderer: WebGPURenderer,
		config: SceneConfig,
		shading: WorldShading,
	) {
		const { uniforms } = shading;
		this.uniforms = uniforms;
		const [sx, sy, sz] = config.size;
		this.center = new Vector3(sx / 2, sy / 2, sz / 2);
		this.radius = Math.hypot(sx, sy, sz) / 2;
		this.span = Math.max(sx, sz);
		this.radiusXZ = Math.hypot(sx, sz) / 2;
		this.tiltShift = config.camera.tiltShift;
		const margin = this.span * 0.1;
		// Ниже земли — на высоту четверти диорамы: можно заглянуть под край и рассмотреть основание.
		this.flyBox = {
			min: [-margin, -this.span * 0.25, -margin],
			max: [sx + margin, sy + margin, sz + margin],
		};

		const far = config.camera.maxDistance * 2 + this.radius * 4;
		uniforms.worldHeight.value = sy;
		this.camera = new PerspectiveCamera(BASE_FOV, 1, 0.5, far);
		this.camera.position.set(...config.camera.position);
		this.baseDistance = Math.hypot(
			config.camera.position[0] - config.camera.target[0],
			config.camera.position[1] - config.camera.target[1],
			config.camera.position[2] - config.camera.target[2],
		);

		this.controls = new OrbitControls(this.camera, renderer.domElement);
		this.controls.target.set(...config.camera.target);
		this.controls.enableDamping = true;
		this.controls.autoRotate = config.camera.autoRotate;
		this.controls.autoRotateSpeed = 0.5;
		this.controls.minDistance = config.camera.minDistance;
		this.controls.maxDistance = config.camera.maxDistance;
		// Чуть ниже горизонта цели: можно посмотреть снизу вверх.
		this.controls.maxPolarAngle = Math.PI * 0.6;
		this.controls.update();

		this.skyRadius = far * 0.9;
		this.seed = config.seed;
		this.sky = config.sky;
		this.skyView = createSkyView(config.sky, this.scene, this.skyRadius, config.seed);
		this.scene.fogNode = this.createHaze(config.haze, config.fog);
		this.fill = config.fill ?? 1;
		this.look = config.look;
		this.backdrop = createBackdropView(config.backdrop, config.size, config.seed, this.scene);

		this.sunShadow = new SunShadow(this.sun, this.radius);

		this.scene.matrixWorldAutoUpdate = false;
		this.scene.add(this.sun, this.sun.target, this.hemi, this.world);

		if (VoxelRaster.supported(renderer)) {
			this.raster = new VoxelRaster(renderer, shading);
			this.scene.add(this.raster.surface);
		}

		if (config.base !== 'none') {
			this.base = new Mesh(new BoxGeometry(sx + 4, 3, sz + 4), createBaseMaterial(config.base));
			this.base.position.set(sx / 2, -1.5, sz / 2);
			this.base.receiveShadow = true;
			this.scene.add(this.base);
		}

		this.setQuality('high');
		this.setHour(config.time.start);
	}

	/**
	 * Дымка в цвет неба. Три слагаемых, берётся наибольшее:
	 * - воздушная перспектива: от переднего края диорамы вглубь (передний план чистый,
	 *   задник — облака и горы — тонет в горизонте);
	 * - под диорамой (y < 0): облачное море и низ парящего острова растворяются;
	 * - `fog` диорамы — прежний равномерный туман от камеры.
	 */
	private createHaze(haze: number, density: number) {
		const amount = Fn((_: unknown, builder: NodeBuilder) => {
			// Воксельный материал знает место пикселя сам — см. `createVoxelMaterial`.
			const known = builder.context as { place?: PixelPlace };
			const place = known.place ?? { view: positionView, world: positionWorld };
			const viewZ = place.view.z.negate();
			const k = (haze * 0.25) / this.radiusXZ;
			const depth = max(viewZ.sub(this.hazeNear), 0).mul(k);
			const aerial = oneMinus(exp(depth.mul(depth).negate())).mul(0.85);
			const below = smoothstep(0, -this.radiusXZ, place.world.y).mul(Math.min(1, haze * 1.7));
			const dense = oneMinus(
				exp(
					viewZ
						.mul(viewZ)
						.mul(density * density)
						.negate(),
				),
			);
			return max(max(aerial, below), dense);
		})({});
		return fog(this.hazeColor, amount);
	}

	setHour(hour: number): void {
		const light = lightingAt(hour, this.look);
		const p = light.palette;
		const night = nightFactor(hour);
		const direction = new Vector3(...light.direction);
		this.sun.position.copy(this.center).addScaledVector(direction, this.radius * 2);
		this.sun.target.position.copy(this.center);
		this.sun.color.set(p.sunColor);
		this.sun.intensity = p.sunIntensity * light.intensityFactor;
		this.hemi.color.set(p.hemiSky);
		this.hemi.groundColor.set(p.hemiGround);
		this.hemi.intensity = p.hemiIntensity * this.fill;
		this.lastHour = hour;
		this.skyView.update({
			palette: p,
			sunDirection: sunDirection(hour),
			moonDirection: moonDirection(hour),
			night,
			time: this.uniforms.time.value,
		});
		this.hazeColor.value.set(this.sky.kind === 'solid' ? (this.sky.color ?? p.horizon) : p.horizon);
		this.backdrop?.update(this.uniforms.time.value, night, p.horizon);
		this.renderer.toneMappingExposure = p.exposure;
		this.pipeline?.setNight(night);
		this.uniforms.night.value = night;
		this.uniforms.emissiveScale.value = emissiveScale(night) * this.lamps;
		this.uniforms.hemiSky.value.copy(this.hemi.color).multiplyScalar(this.hemi.intensity);
		this.uniforms.hemiGround.value.copy(this.hemi.groundColor).multiplyScalar(this.hemi.intensity);
		// Отражённый свет поверхностей: небо целиком и та часть солнца, что падает сверху.
		this.uniforms.bounceLight.value
			.copy(this.sun.color)
			.multiplyScalar(this.sun.intensity * SUN_BOUNCE * Math.max(0, direction.y))
			.add(this.uniforms.hemiSky.value);
		this.uniforms.horizon.value.set(p.horizon);
	}

	/** Скорость полёта (ед./с): диорама из края в край — примерно за 6.7 с. */
	get flySpeed(): number {
		return (this.span / 8) * 1.2;
	}

	/** Азимут камеры вокруг цели (для направления WASD). */
	get yaw(): number {
		return this.controls.getAzimuthalAngle();
	}

	/** Сдвиг камеры вместе с целью: вращение мышью продолжается вокруг новой точки. */
	pan(delta: Vec3): void {
		const t = this.controls.target;
		const [dx, dy, dz] = clampPan([t.x, t.y, t.z], delta, this.flyBox);
		t.set(t.x + dx, t.y + dy, t.z + dz);
		this.camera.position.set(
			this.camera.position.x + dx,
			this.camera.position.y + dy,
			this.camera.position.z + dz,
		);
	}

	/**
	 * Ракурс вокруг текущей цели: азимут и наклон в градусах (0° азимута — камера на +z,
	 * 90° — на +x), zoom — множитель расстояния из конфига, target — новая цель камеры.
	 */
	setView(azimuth: number, elevation: number, zoom = 1, target?: Vec3): void {
		if (target) this.controls.target.set(...target);
		const a = (azimuth * Math.PI) / 180;
		const e = (Math.max(-10, Math.min(89, elevation)) * Math.PI) / 180;
		const d = this.baseDistance * zoom;
		const t = this.controls.target;
		this.camera.position.set(
			t.x + d * Math.cos(e) * Math.sin(a),
			t.y + d * Math.sin(e),
			t.z + d * Math.cos(e) * Math.cos(a),
		);
		this.controls.update();
	}

	/** Отдать камеру внешнему управлению (поза) или вернуть (null). */
	setPose(pose: CameraPose | null): void {
		if (!pose) {
			if (!this.external) return;
			this.external = false;
			this.controls.enabled = true;
			this.setFov(BASE_FOV);
			return;
		}
		this.external = true;
		this.controls.enabled = false;
		this.camera.position.set(...pose.position);
		this.camera.lookAt(...pose.target);
		this.setFov(pose.fov);
	}

	private setFov(fov: number): void {
		if (this.camera.fov === fov) return;
		this.camera.fov = fov;
		this.camera.updateProjectionMatrix();
	}

	/** Где камера, куда смотрит и с каким углом обзора — для снимка трассировщиком. */
	get pose(): CameraPose {
		const d = this.camera.getWorldDirection(new Vector3());
		const p = this.camera.position;
		// Резкость — на цели вращения; в прогулке и облёте — на середине диорамы.
		const aim = this.external ? this.center : this.controls.target;
		const k = Math.max(1, d.dot(new Vector3().subVectors(aim, p)));
		return {
			position: [p.x, p.y, p.z],
			target: [p.x + d.x * k, p.y + d.y * k, p.z + d.z * k],
			fov: this.camera.fov,
		};
	}

	/** Луч из камеры через точку экрана (−1..1). */
	rayAt(x: number, y: number): { origin: Vec3; direction: Vec3 } {
		this.camera.updateMatrixWorld();
		const o = this.camera.position;
		const d = new Vector3(x, y, 0.5).unproject(this.camera).sub(o).normalize();
		return { origin: [o.x, o.y, o.z], direction: [d.x, d.y, d.z] };
	}

	setAutoRotate(on: boolean): void {
		this.controls.autoRotate = on;
	}

	setSky(sky: SkyConfig): void {
		if (sky.kind === this.sky.kind && sky.color === this.sky.color) return;
		this.skyView.dispose();
		this.sky = sky;
		this.skyView = createSkyView(sky, this.scene, this.skyRadius, this.seed);
		this.setHour(this.lastHour);
	}

	/** Вернуть холсту полную плотность пикселей: её задают экран и качество. */
	applyPixelRatio(): void {
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.preset.dpr));
	}

	setQuality(level: QualityLevel): void {
		this.quality = level;
		this.preset = QUALITY_PRESETS[level];
		this.applyPixelRatio();
		this.sunShadow.setSize(this.preset.shadowMapSize);
		this.uniforms.waves.value = this.preset.waves ? 1 : 0;
		this.pipeline?.dispose();
		this.raster?.forget();
		// Растеризатор рисует по одной точке на пиксель: сглаживать рёбра MSAA нечему.
		const preset: QualityPreset = this.raster ? { ...this.preset, aa: 'fxaa' } : this.preset;
		this.pipeline = createPipeline(this.renderer, this.scene, this.camera, preset, {
			tiltShift: this.tiltShift,
			depth: this.raster?.depth,
		});
	}

	resize(width: number, height: number): void {
		this.renderer.setSize(width, height, false);
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
	}

	render(): void {
		if (!this.external) this.controls.update();
		this.hazeNear.value = Math.max(0, this.camera.position.distanceTo(this.center) - this.radiusXZ);
		this.skyView.follow(this.camera.position);
		const groups = this.scene.children.filter((g): g is VoxelGroup => g instanceof VoxelGroup);
		this.aimFaces(groups);
		this.pipeline?.fit();
		this.raster?.render(this.camera, groups);
		this.pipeline?.render();
	}

	/** Отсекает грани, отвёрнутые от камеры и солнца, и решает, не устарела ли карта теней. */
	private aimFaces(groups: readonly VoxelGroup[]): void {
		// Матрицы нужны до отрисовки, поэтому считаем их сами, а не внутри renderer.render.
		this.scene.updateMatrixWorld();
		const key = [
			this.uniforms.assembly.value,
			this.preset.shadowMapSize,
			...groups.map((g) => `${g.id}:${g.version}:${g.visible}`),
		].join('|');
		this.toSun.subVectors(this.sun.position, this.sun.target.position).normalize();
		const refresh = this.sunShadow.refresh(this.toSun, key);
		const eye = this.raster ? null : this.camera.position;
		const { y: height } = this.renderer.getDrawingBufferSize(this.frameSize);
		const focal = (this.camera.projectionMatrix.elements[5] * height) / 2;
		for (const group of groups) {
			if (this.raster) group.handOver();
			group.chooseLevels(this.camera.position, focal);
			for (const body of group.bodies) body.aim(eye, this.toSun, refresh);
		}
	}

	/** Готовит место под мир, который ещё грузится; запас — под сущности. */
	expectWorld({ clusters, quads, regions }: VxbHead): void {
		this.raster?.expect({
			clusters: Math.ceil(clusters * 1.1),
			quads: Math.ceil(quads * 1.1),
			bodies: regions * 4 + 512,
		});
	}

	/** Подменяет мир целиком (HMR): новая группа уже полностью смеширована. */
	replaceWorld(next: VoxelGroup): void {
		this.scene.remove(this.world);
		disposeGroup(this.world);
		this.world = next;
		this.scene.add(next);
	}

	dispose(): void {
		disposeGroup(this.world);
		this.controls.dispose();
		this.skyView.dispose();
		this.backdrop?.dispose();
		this.pipeline?.dispose();
		this.raster?.dispose();
		this.sunShadow.dispose();
		if (this.base) {
			this.base.geometry.dispose();
			(this.base.material as { dispose(): void }).dispose();
		}
	}
}
