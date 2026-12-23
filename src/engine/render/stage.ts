import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import {
	exp,
	fog,
	max,
	oneMinus,
	positionView,
	positionWorld,
	smoothstep,
	uniform,
} from 'three/tsl';
import {
	BoxGeometry,
	Color,
	DirectionalLight,
	Group,
	HemisphereLight,
	Mesh,
	PerspectiveCamera,
	Scene,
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
import { type BackdropView, createBackdropView } from './backdrop-view.ts';
import { type Box, clampPan } from './fly.ts';
import { createBaseMaterial } from './materials.ts';
import { createPipeline, type Pipeline } from './pipeline.ts';
import { CSM_MIN_SPAN, QUALITY_PRESETS, type QualityPreset } from './quality.ts';
import type { AtmosphereUniforms } from './uniforms.ts';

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
	world = new Group();

	private readonly sun = new DirectionalLight();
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
	private readonly hazeColor = uniform(new Color('#ffffff'));
	/** Глубина (от камеры), с которой начинается дымка: передний край диорамы. */
	private readonly hazeNear = uniform(0);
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
	private readonly span: number;
	/** Расстояние камеры до цели из конфига диорамы — «zoom 1» для setView. */
	private readonly baseDistance: number;
	/** Куда может улететь цель камеры при полёте с клавиатуры. */
	private readonly flyBox: Box;
	/** CSM подключается при сборке шейдера света — решается один раз, до первого кадра. */
	private shadowsFrozen = false;

	constructor(
		private readonly renderer: WebGPURenderer,
		config: SceneConfig,
		private readonly uniforms: AtmosphereUniforms,
	) {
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

		this.sun.castShadow = true;
		this.sun.shadow.mapSize.set(2048, 2048);
		this.sun.shadow.bias = -0.0005;
		this.sun.shadow.normalBias = 0.05;
		// Радиус PCF в текселях карты теней: край тени мягкий, как при рассеянном свете.
		this.sun.shadow.radius = 3;
		const shadowCamera = this.sun.shadow.camera;
		shadowCamera.left = -this.radius;
		shadowCamera.right = this.radius;
		shadowCamera.top = this.radius;
		shadowCamera.bottom = -this.radius;
		shadowCamera.near = 0.5;
		shadowCamera.far = this.radius * 6;
		shadowCamera.updateProjectionMatrix();

		this.scene.add(this.sun, this.sun.target, this.hemi, this.world);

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
		const viewZ = positionView.z.negate();
		const k = (haze * 0.25) / this.radiusXZ;
		const depth = max(viewZ.sub(this.hazeNear), 0).mul(k);
		const aerial = oneMinus(exp(depth.mul(depth).negate())).mul(0.85);
		const below = smoothstep(0, -this.radiusXZ, positionWorld.y).mul(Math.min(1, haze * 1.7));
		const dense = oneMinus(
			exp(
				viewZ
					.mul(viewZ)
					.mul(density * density)
					.negate(),
			),
		);
		return fog(this.hazeColor, max(max(aerial, below), dense));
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

	setQuality(level: QualityLevel): void {
		this.quality = level;
		this.preset = QUALITY_PRESETS[level];
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.preset.dpr));
		this.sun.shadow.mapSize.set(this.preset.shadowMapSize, this.preset.shadowMapSize);
		if (!this.shadowsFrozen) {
			const shadow = this.sun.shadow;
			const wantCsm = this.preset.csm && this.span > CSM_MIN_SPAN;
			if (wantCsm && !shadow.shadowNode) {
				shadow.shadowNode = new CSMShadowNode(this.sun, {
					cascades: 3,
					maxFar: this.camera.far,
					mode: 'practical',
					// Запас в сторону солнца: на закате высокие башни иначе не дают длинной тени.
					lightMargin: this.radius * 2.5,
				});
			} else if (!wantCsm && shadow.shadowNode) {
				shadow.shadowNode.dispose();
				// Именно null: с three r188 AnalyticLightNode проверяет `!== null`.
				shadow.shadowNode = null;
			}
		}
		this.uniforms.waves.value = this.preset.waves ? 1 : 0;
		this.pipeline?.dispose();
		this.pipeline = createPipeline(this.renderer, this.scene, this.camera, this.preset, {
			tiltShift: this.tiltShift,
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
		this.shadowsFrozen = true;
		this.pipeline?.render();
	}

	/** Подменяет мир целиком (HMR): новая группа уже полностью смеширована. */
	replaceWorld(next: Group): void {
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
		if (this.base) {
			this.base.geometry.dispose();
			(this.base.material as { dispose(): void }).dispose();
		}
	}
}
