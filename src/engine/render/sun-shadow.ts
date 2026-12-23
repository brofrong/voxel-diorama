import {
	cos,
	float,
	Fn,
	interleavedGradientNoise,
	screenCoordinate,
	shadow,
	sin,
	texture,
	vec2,
} from 'three/tsl';
import {
	type DepthTexture,
	type DirectionalLight,
	type DirectionalLightShadow,
	type Light,
	Matrix4,
	type Node,
	Object3D,
	Vector3,
} from 'three/webgpu';

import { MOVING_CASTER, STILL_CASTER } from './voxel-group.ts';

/** Карта теней шире диорамы: рядом с ней стоят декорации, и тени на них тоже нужны. */
const SHADOW_REACH = 1.35;

/** Полуширина края тени, доля карты: мягкий, как при рассеянном свете. */
const SOFT_EDGE = 3 / 2048;

/** Поворот солнца (рад), при котором тени сдвигаются примерно на тексель карты. */
const SUN_STEP = 0.003;

/**
 * Мягкий край тени: четыре выборки, повёрнутые своим углом в каждом пикселе. Как PCF у three, но
 * с одной парой sin/cos на обе карты вместо пяти на каждую: на Retina это заметно.
 */
const softShadow = (maps: readonly DepthTexture[], place: Node<'vec3'>): Node<'float'> =>
	Fn(() => {
		const angle = interleavedGradientNoise(screenCoordinate.xy).mul(Math.PI * 2);
		const turn = vec2(cos(angle), sin(angle)).mul(SOFT_EDGE).toConst();
		const side = vec2(turn.y.negate(), turn.x);
		const at = place.toConst() as unknown as Node<'vec3'>;
		const taps = [turn.mul(0.4), turn.mul(-0.65), side.mul(0.85), side.mul(-0.95)].map((o) =>
			at.xy.add(o).toConst(),
		);
		const light = maps.map((map) =>
			taps
				.map((uv) => texture(map, uv).compare(at.z) as unknown as Node<'float'>)
				.reduce((sum, tap) => sum.add(tap))
				.mul(0.25),
		);
		return light.reduce((all, one) => all.mul(one));
	})() as unknown as Node<'float'>;

/**
 * Двойник солнца со своей картой теней: матрицу тени three берёт из `light.shadow`, поэтому двум
 * картам одного света нужны два источника. Сам ничего не освещает и в сцену не входит.
 */
class ShadowSource extends Object3D {
	readonly castShadow = true;
	readonly target: Object3D;

	constructor(
		sun: DirectionalLight,
		readonly shadow: DirectionalLightShadow,
		place: Matrix4,
	) {
		super();
		this.target = sun.target;
		this.matrixWorld = place;
	}

	node(): Node<'float'> {
		return shadow(this as unknown as Light, this.shadow) as unknown as Node<'float'>;
	}
}

/**
 * Тени солнца из двух карт. Мир и неподвижные декорации попадают в первую, и она живёт, пока не
 * сдвинется солнце или не изменится мир; вторая — только движущиеся сущности — рисуется каждый
 * кадр. Каскадов нет: камера орбитальная, мир целиком попадал бы в каждый из них.
 */
export class SunShadow {
	private readonly still: DirectionalLightShadow;
	private readonly moving: DirectionalLightShadow;
	private readonly lastSun = new Vector3();
	private lastKey = '';
	/** Место солнца, с которого снята карта неподвижного: движущееся снимаем оттуда же. */
	private readonly place = new Matrix4();

	constructor(
		private readonly sun: DirectionalLight,
		radius: number,
	) {
		const setup = (layer: number): DirectionalLightShadow => {
			const map = sun.shadow.clone();
			map.bias = -0.0005;
			map.normalBias = 0.05;
			const reach = radius * SHADOW_REACH;
			const camera = map.camera;
			camera.left = -reach;
			camera.right = reach;
			camera.top = reach;
			camera.bottom = -reach;
			camera.near = 0.5;
			camera.far = radius * 6;
			camera.updateProjectionMatrix();
			camera.layers.set(layer);
			return map;
		};
		this.still = setup(STILL_CASTER);
		this.moving = setup(MOVING_CASTER);
		this.still.autoUpdate = false;
		// Обе карты сняты из одного места, поэтому и точка в них общая: первая только отдаёт свою
		// текстуру, а читает обе вторая.
		type Filter = (input: { depthTexture: DepthTexture; shadowCoord: Node<'vec3'> }) => Node;
		const filter = (map: DirectionalLightShadow, read: Filter): void => {
			map.filterNode = read as unknown as typeof map.filterNode;
		};
		let first: DepthTexture;
		filter(this.still, ({ depthTexture }) => {
			first = depthTexture;
			return float(1);
		});
		filter(this.moving, ({ depthTexture, shadowCoord }) =>
			softShadow([first, depthTexture], shadowCoord),
		);
		sun.castShadow = true;
		sun.shadow.shadowNode = new ShadowSource(sun, this.still, this.place)
			.node()
			.mul(new ShadowSource(sun, this.moving, this.place).node());
	}

	setSize(size: number): void {
		for (const map of [this.still, this.moving]) map.mapSize.set(size, size);
	}

	/**
	 * Пора ли перерисовать карту неподвижного. `key` описывает всё, от чего она зависит, кроме
	 * солнца; `toSun` — единичный вектор к солнцу.
	 */
	refresh(toSun: Vector3, key: string): boolean {
		if (key === this.lastKey && toSun.distanceTo(this.lastSun) < SUN_STEP) return false;
		this.lastKey = key;
		this.lastSun.copy(toSun);
		this.place.copy(this.sun.matrixWorld);
		this.still.needsUpdate = true;
		return true;
	}

	dispose(): void {
		this.still.dispose();
		this.moving.dispose();
	}
}
