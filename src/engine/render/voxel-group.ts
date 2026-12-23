import { type BufferGeometry, Group, Matrix4, Mesh, type Object3D, Vector3 } from 'three/webgpu';

import { buildClusters, type Clusters } from '../voxel/clusters.ts';
import type { QuadData } from '../voxel/mesher.ts';
import type { VoxelLayer, VoxelMaterial } from './materials.ts';
import type { QuadStore } from './quad-store.ts';
import { quadGeometry, QUADS_PER_MESH } from './quads.ts';

/** Слой three.js: что видит камера зрителя, а что — карты теней (см. `sun-shadow.ts`). */
export const VIEW_LAYER = 0;
export const STILL_CASTER = 1;
export const MOVING_CASTER = 2;

/**
 * Меши мельче не режем: лишний вызов отрисовки дороже, чем их отвёрнутые грани. Порог подобран
 * замерами: ниже — растёт работа процессора, выше — работа видеокарты.
 */
const SPLIT_QUADS = 15_000;

/** Грани одного направления: `face` — ось × 2 + (нормаль > 0), −1 — все направления сразу. */
export interface FaceSet {
	face: number;
	/** Крайняя плоскость навстречу нормали: камера за ней не видит ни одной грани набора. */
	plane: number;
	quads: QuadData;
}

/** Делит грани по шести направлениям: отвёрнутые от камеры не дойдут даже до видеокарты. */
export function splitFaces(quads: QuadData, least = SPLIT_QUADS): FaceSet[] {
	if (quads.length / 2 < least) return [{ face: -1, plane: 0, quads }];
	const counts = [0, 0, 0, 0, 0, 0];
	for (let i = 1; i < quads.length; i += 2) counts[(quads[i] >>> 11) & 7]++;
	const sets: FaceSet[] = counts.map((n, face) => ({
		face,
		plane: face & 1 ? Infinity : -Infinity,
		quads: new Uint32Array(n * 2),
	}));
	const at = [0, 0, 0, 0, 0, 0];
	for (let i = 0; i < quads.length; i += 2) {
		const a = quads[i];
		const b = quads[i + 1];
		const face = (b >>> 11) & 7;
		const set = sets[face];
		set.quads[at[face]++] = a;
		set.quads[at[face]++] = b;
		const plane = face < 2 ? a & 2047 : face < 4 ? (a >>> 11) & 2047 : b & 2047;
		set.plane = face & 1 ? Math.min(set.plane, plane) : Math.max(set.plane, plane);
	}
	return sets.filter((set) => set.quads.length > 0);
}

/** Видна ли из точки (координата вдоль оси набора) хоть одна его грань. */
export const facesEye = (face: number, plane: number, eye: number): boolean =>
	face & 1 ? eye > plane : eye < plane;

/** Отвёрнут ли набор от солнца: тени three рисует обратными к свету гранями. */
export const facesShade = (face: number, toSun: number): boolean =>
	face & 1 ? toSun < 0 : toSun > 0;

export interface VoxelPart {
	layer: VoxelLayer;
	face: number;
	plane: number;
	geometry: BufferGeometry;
	/** Пучки граней для растеризатора (см. `raster.ts`); у воды и стекла их нет. */
	clusters: Clusters | null;
}

/** Геометрия одного слоя, разрезанная по направлениям. Воду и стекло не режем: их мало. */
export function voxelParts(
	store: QuadStore,
	quads: QuadData,
	layer: VoxelLayer,
	paletteRow: number,
	worldScale: number,
): VoxelPart[] {
	const sets = splitFaces(quads, layer === 'opaque' ? undefined : Infinity);
	return sets.flatMap(({ face, plane, quads: list }) => {
		const parts: VoxelPart[] = [];
		for (let at = 0; at < list.length; at += QUADS_PER_MESH * 2) {
			const piece = list.subarray(at, at + QUADS_PER_MESH * 2);
			parts.push({
				layer,
				face,
				plane,
				geometry: quadGeometry(store, piece, paletteRow, worldScale),
				clusters: layer === 'opaque' ? buildClusters(piece) : null,
			});
		}
		return parts;
	});
}

const setLayer = (mesh: Mesh, layer: number, on: boolean): void => {
	if (on) mesh.layers.enable(layer);
	else mesh.layers.disable(layer);
};

const eyeLocal = new Vector3();
const sunLocal = new Vector3();

/** Меши с общим преобразованием: кусок мира или одна часть сущности. */
export class VoxelBody {
	readonly meshes: Mesh[] = [];
	/** Непрозрачные грани: начало отрезка в хранилище и пучки. */
	readonly solid: Array<{ base: number; clusters: Clusters }> = [];
	/** Меш, по которому известно место тела. */
	readonly frame: Mesh | null = null;
	private readonly sided: Array<{ mesh: Mesh; axis: 0 | 1 | 2; face: number; plane: number }> = [];
	private readonly inverse = new Matrix4();
	private known = false;

	constructor(
		parts: readonly VoxelPart[],
		materials: Record<VoxelLayer, VoxelMaterial>,
		private still: boolean,
	) {
		for (const { layer, face, plane, geometry, clusters } of parts) {
			const mesh = new Mesh(geometry, materials[layer]);
			mesh.receiveShadow = layer !== 'glass';
			mesh.castShadow = layer === 'opaque';
			mesh.static = still;
			if (mesh.castShadow) mesh.layers.enable(this.casterLayer);
			if (face >= 0) this.sided.push({ mesh, axis: (face >> 1) as 0 | 1 | 2, face, plane });
			this.meshes.push(mesh);
			if (clusters) {
				this.frame ??= mesh;
				this.solid.push({ base: geometry.userData.quads.x, clusters });
			}
		}
	}

	/** Не скрыто ли тело вместе со своей сущностью или слоем. */
	get shown(): boolean {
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
		for (const mesh of this.meshes) if (mesh.castShadow) mesh.layers.disable(VIEW_LAYER);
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
			if (eye) setLayer(mesh, VIEW_LAYER, facesEye(face, plane, eyeLocal.getComponent(axis)));
			if (shade) setLayer(mesh, this.casterLayer, facesShade(face, sunLocal.getComponent(axis)));
		}
	}
}

/** Группа воксельных тел: мир или сущности. */
export class VoxelGroup extends Group {
	readonly bodies: VoxelBody[] = [];
	/** Растёт, когда меняется неподвижная часть: по нему карта теней узнаёт, что устарела. */
	version = 0;

	private handed = 0;

	addBody(body: VoxelBody): void {
		this.bodies.push(body);
		this.version++;
	}

	/** См. `VoxelBody.handOver`: новые тела появляются, пока мир ещё грузится. */
	handOver(): void {
		while (this.handed < this.bodies.length) this.bodies[this.handed++].handOver();
	}
}
