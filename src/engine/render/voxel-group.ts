import {
	type BufferGeometry,
	Group,
	Matrix4,
	Mesh,
	type Object3D,
	type Sphere,
	Vector3,
} from 'three/webgpu';

import type { Vec3 } from '../types.ts';
import type { Clusters } from '../voxel/clusters.ts';
import type { MeshPart, VoxelLayer } from '../voxel/parts.ts';
import type { VoxelMaterial } from './materials.ts';
import type { QuadStore } from './quad-store.ts';
import { quadGeometry } from './quads.ts';

/** Слой three.js: что видит камера зрителя, а что — карты теней (см. `sun-shadow.ts`). */
export const VIEW_LAYER = 0;
export const STILL_CASTER = 1;
export const MOVING_CASTER = 2;

/** Видна ли из точки (координата вдоль оси набора) хоть одна его грань. */
export const facesEye = (face: number, plane: number, eye: number): boolean =>
	face & 1 ? eye > plane : eye < plane;

/** Отвёрнут ли набор от солнца: тени three рисует обратными к свету гранями. */
export const facesShade = (face: number, toSun: number): boolean =>
	face & 1 ? toSun < 0 : toSun > 0;

/** Меш, грани которого уже лежат в хранилище. */
export interface VoxelPart {
	layer: VoxelLayer;
	face: number;
	plane: number;
	geometry: BufferGeometry;
	/** Пучки граней для растеризатора (см. `raster.ts`); у воды и стекла их нет. */
	clusters: Clusters | null;
}

/** Кладёт грани мешей в хранилище. `place` — начало куска мира, см. `packPlace`. */
export function voxelParts(
	store: QuadStore,
	parts: readonly MeshPart[],
	paletteRow: number,
	worldScale: number,
	place = 0,
): VoxelPart[] {
	return parts.map(({ layer, face, plane, quads, clusters, sphere }) => ({
		layer,
		face,
		plane,
		geometry: quadGeometry(store, quads, sphere, paletteRow, worldScale, place),
		clusters,
	}));
}

const setLayer = (mesh: Mesh, layer: number, on: boolean): void => {
	if (on) mesh.layers.enable(layer);
	else mesh.layers.disable(layer);
};

const eyeLocal = new Vector3();
const sunLocal = new Vector3();

/** Непрозрачные грани одного меша: начало отрезка в хранилище, пучки и место в вокселях меша. */
export interface SolidPart {
	base: number;
	clusters: Clusters;
	face: number;
	plane: number;
	sphere: Sphere;
}

/** Меши с общим преобразованием: кусок мира или одна часть сущности. */
export class VoxelBody {
	readonly meshes: Mesh[] = [];
	/** Непрозрачные грани для растеризатора. */
	readonly solid: SolidPart[] = [];
	/** Меш, по которому известно место тела. */
	readonly frame: Mesh | null = null;
	private readonly sided: Array<{ mesh: Mesh; axis: 0 | 1 | 2; face: number; plane: number }> = [];
	private readonly inverse = new Matrix4();
	private known = false;
	/** Непрозрачные меши рисует растеризатор. */
	private handed = false;
	private active = true;

	constructor(
		parts: readonly VoxelPart[],
		materials: Record<VoxelLayer, VoxelMaterial>,
		private still: boolean,
		/** Упрощённые воксели тени не отбрасывают: в карте теней уже есть настоящие. */
		casts = true,
	) {
		for (const { layer, face, plane, geometry, clusters } of parts) {
			const mesh = new Mesh(geometry, materials[layer]);
			mesh.receiveShadow = layer !== 'glass';
			mesh.castShadow = casts && layer === 'opaque';
			mesh.userData.opaque = layer === 'opaque';
			mesh.static = still;
			if (mesh.castShadow) mesh.layers.enable(this.casterLayer);
			if (face >= 0) this.sided.push({ mesh, axis: (face >> 1) as 0 | 1 | 2, face, plane });
			this.meshes.push(mesh);
			if (clusters) {
				this.frame ??= mesh;
				this.solid.push({
					base: geometry.userData.quads.x,
					clusters,
					face,
					plane,
					sphere: geometry.boundingSphere as Sphere,
				});
			}
		}
	}

	/** Не скрыто ли тело вместе со своей сущностью или слоем. */
	get shown(): boolean {
		if (!this.active) return false;
		for (let node: Object3D | null = this.frame; node; node = node.parent)
			if (!node.visible) return false;
		return true;
	}

	private get casterLayer(): number {
		return this.still ? STILL_CASTER : MOVING_CASTER;
	}

	/** Неподвижное тело сдвинулось (клик зрителя): дальше его тень считается каждый кадр. */
	release(): void {
		if (!this.still) return;
		for (const mesh of this.meshes) {
			mesh.layers.disable(STILL_CASTER);
			mesh.static = false;
		}
		this.still = false;
		for (const mesh of this.meshes) if (mesh.castShadow) mesh.layers.enable(MOVING_CASTER);
	}

	/** Отдаёт непрозрачные грани растеризатору: сами меши остаются только для теней. */
	handOver(): void {
		this.handed = true;
		for (const mesh of this.meshes) if (mesh.userData.opaque) mesh.layers.disable(VIEW_LAYER);
	}

	/** Показывает тело камере или прячет его: теней это не касается. */
	setActive(on: boolean): void {
		if (on === this.active) return;
		this.active = on;
		for (const mesh of this.meshes)
			if (!this.handed || !mesh.userData.opaque) setLayer(mesh, VIEW_LAYER, on);
	}

	/**
	 * Оставляет камере и карте теней только обращённые к ним грани. `eye` не нужен, когда для
	 * камеры их отбирает растеризатор.
	 */
	aim(eye: Vector3 | null, toSun: Vector3, stillShadow: boolean): void {
		if (this.sided.length === 0) return;
		if (!this.still || !this.known) {
			this.inverse.copy(this.sided[0].mesh.matrixWorld).invert();
			this.known = true;
		}
		if (eye) eyeLocal.copy(eye).applyMatrix4(this.inverse);
		const shade = !this.still || stillShadow;
		if (shade) sunLocal.copy(toSun).transformDirection(this.inverse);
		for (const { mesh, axis, face, plane } of this.sided) {
			if (eye)
				setLayer(
					mesh,
					VIEW_LAYER,
					this.active && facesEye(face, plane, eyeLocal.getComponent(axis)),
				);
			if (shade && mesh.castShadow)
				setLayer(mesh, this.casterLayer, facesShade(face, sunLocal.getComponent(axis)));
		}
	}
}

/** Воксель мельче пикселя экрана упрощение не портит: его и так не разглядеть. */
const COARSE_PIXELS = 1;
/** Запас, чтобы на границе уровни не мелькали туда-сюда. */
const COARSE_SLACK = 1.1;

/** Какой уровень рисовать: самый грубый из тех, чьи предшественники уже мельче пикселя. */
export function pickLevel(
	scales: readonly number[],
	pixelsPerUnit: number,
	current: number,
): number {
	let level = 0;
	while (level + 1 < scales.length) {
		const limit = level < current ? COARSE_PIXELS * COARSE_SLACK : COARSE_PIXELS;
		if (scales[level] * pixelsPerUnit >= limit) break;
		level++;
	}
	return level;
}

/** Один и тот же кусок с разной детализацией. */
interface Levels {
	low: Vec3;
	side: number;
	bodies: VoxelBody[];
	scales: number[];
	current: number;
}

/** Группа воксельных тел: мир или сущности. */
export class VoxelGroup extends Group {
	readonly bodies: VoxelBody[] = [];
	/** Растёт, когда меняется неподвижная часть: по нему карта теней узнаёт, что устарела. */
	version = 0;

	private handed = 0;
	private readonly levels: Levels[] = [];

	addBody(body: VoxelBody): void {
		this.bodies.push(body);
		this.version++;
	}

	/** Тела — один кусок от подробного к грубому, видно всегда только одно. */
	addLevels(
		low: Vec3,
		side: number,
		list: ReadonlyArray<{ body: VoxelBody; scale: number }>,
	): void {
		const bodies = list.map(({ body }) => body);
		bodies.forEach((body, i) => body.setActive(i === 0));
		this.levels.push({ low, side, bodies, scales: list.map(({ scale }) => scale), current: 0 });
	}

	/** Выбирает детализацию кусков. `focal` — пикселей в единице на расстоянии 1. */
	chooseLevels(eye: Vector3, focal: number): void {
		for (const item of this.levels) {
			const { low, side, bodies } = item;
			// До ближайшей точки куска: упрощать можно, только если мелко уже и там.
			const away = Math.hypot(
				...[eye.x, eye.y, eye.z].map((e, k) => Math.max(low[k] - e, e - low[k] - side, 0)),
			);
			const next = pickLevel(item.scales, focal / Math.max(away, 0.1), item.current);
			if (next === item.current) continue;
			bodies[item.current].setActive(false);
			bodies[next].setActive(true);
			item.current = next;
		}
	}

	/** См. `VoxelBody.handOver`: новые тела появляются, пока мир ещё грузится. */
	handOver(): void {
		while (this.handed < this.bodies.length) this.bodies[this.handed++].handOver();
	}
}
