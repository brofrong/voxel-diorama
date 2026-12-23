import { Group } from 'three/webgpu';

import { pickSphere } from '../play/pick.ts';
import { applyReaction, groupOf, Reaction, type ReactionOffset } from '../play/reactions.ts';
import type { VoxelLayer, VoxelMaterial } from '../render/materials.ts';
import type { PaletteAtlas } from '../render/palette-atlas.ts';
import type { QuadStore } from '../render/quad-store.ts';
import { VoxelBody, VoxelGroup, type VoxelPart, voxelParts } from '../render/voxel-group.ts';
import type { EntityInstance, Vec3, VoxelModelData } from '../types.ts';
import { LAYERS } from '../world-mesh.ts';
import { meshModel } from './model-mesh.ts';

interface LiveInstance {
	instance: EntityInstance;
	root: Group;
	joints: Group[];
	bodies: VoxelBody[];
	frozen: boolean;
	/** Декорация уже стоит на месте: позу больше не считаем. */
	settled: boolean;
	released: boolean;
	/** Мировая точка привязки на последней успешной позе (с учётом lift). */
	position: Vec3 | null;
	reaction: Reaction | null;
	/** Охватывающая сфера для клика: высота центра над привязкой и радиус. */
	reach: { lift: number; radius: number };
}

/** Грубая сфера вокруг сущности: по размаху частей в исходной позе. */
export function entityReach(instance: EntityInstance): { lift: number; radius: number } {
	let bottom = Infinity;
	let top = -Infinity;
	let side = 0;
	const origins: Vec3[] = [];
	for (const part of instance.parts) {
		const parent = part.parent < 0 ? [0, 0, 0] : origins[part.parent];
		const at: Vec3 = [0, 1, 2].map((k) => parent[k] + part.attach[k]) as Vec3;
		origins.push(at);
		const { size, pivot, scale } = part.model;
		bottom = Math.min(bottom, at[1] - pivot[1] * scale);
		top = Math.max(top, at[1] + (size[1] - pivot[1]) * scale);
		for (const k of [0, 2])
			side = Math.max(side, Math.abs(at[k]) + Math.max(pivot[k], size[k] - pivot[k]) * scale);
	}
	return { lift: (bottom + top) / 2, radius: Math.max(side, (top - bottom) / 2, 0.6) };
}

/** Сущности сцены: граф объектов и раскладка поз каждый кадр. */
export class EntityLayer {
	readonly group = new VoxelGroup();
	private readonly live: LiveInstance[] = [];
	private readonly offset: ReactionOffset = { position: [0, 0, 0], rotation: [0, 0, 0] };
	private readonly parts = new Map<VoxelModelData, VoxelPart[]>();

	constructor(
		instances: EntityInstance[],
		private readonly materials: Record<VoxelLayer, VoxelMaterial>,
		private readonly palette: PaletteAtlas,
		private readonly quads: QuadStore,
	) {
		palette.resetModels();
		for (const instance of instances) {
			const root = new Group();
			root.rotation.order = 'YXZ';
			// Скрыт, пока не придёт первая успешная поза (чтобы не мигнуть T-pose в начале координат).
			root.visible = false;
			const joints: Group[] = [];
			const bodies: VoxelBody[] = [];
			instance.parts.forEach((spec) => {
				const joint = new Group();
				joint.position.set(spec.attach[0], spec.attach[1], spec.attach[2]);
				const { scale, pivot } = spec.model;
				const body = new VoxelBody(
					this.partsFor(spec.model),
					this.materials,
					instance.still === true,
				);
				for (const mesh of body.meshes) {
					mesh.scale.setScalar(scale);
					mesh.position.set(-pivot[0] * scale, -pivot[1] * scale, -pivot[2] * scale);
					joint.add(mesh);
				}
				bodies.push(body);
				this.group.addBody(body);
				(spec.parent < 0 ? root : joints[spec.parent]).add(joint);
				joints.push(joint);
			});
			this.group.add(root);
			const kind = instance.onClick ?? 'hop';
			this.live.push({
				instance,
				root,
				joints,
				bodies,
				frozen: false,
				settled: false,
				released: false,
				position: null,
				reaction: kind === 'none' ? null : new Reaction(kind, this.live.length),
				reach: entityReach(instance),
			});
		}
	}

	private partsFor(model: VoxelModelData): VoxelPart[] {
		const cached = this.parts.get(model);
		if (cached) return cached;
		const row = this.palette.rowFor(model.materials);
		const mesh = meshModel(model);
		const list = LAYERS.flatMap((layer) => {
			const quads = mesh[layer];
			return quads ? voxelParts(this.quads, quads, layer, row, 0) : [];
		});
		this.parts.set(model, list);
		return list;
	}

	update(t: number): void {
		for (const item of this.live) {
			if (item.frozen || item.settled) continue;
			try {
				const pose = item.instance.pose(t);
				if (item.reaction?.at(t, this.offset)) applyReaction(pose, this.offset);
				item.root.position.set(pose.position[0], pose.position[1] + pose.lift, pose.position[2]);
				item.root.rotation.set(pose.rotation[0], pose.rotation[1], pose.rotation[2]);
				pose.parts.forEach((r, i) => {
					item.joints[i]?.rotation.set(r[0], r[1], r[2]);
				});
				item.root.visible = !pose.hidden;
				item.position = pose.hidden
					? null
					: [pose.position[0], pose.position[1] + pose.lift, pose.position[2]];
				if (item.instance.still && !item.released) {
					item.settled = true;
					this.group.version++;
				}
			} catch (error) {
				item.frozen = true;
				console.error(`[diorama] сущность ${item.instance.id} остановлена:`, error);
			}
		}
	}

	/** Ближайшая сущность на луче. */
	pick(origin: Vec3, direction: Vec3): { index: number; distance: number } | null {
		let best: { index: number; distance: number } | null = null;
		this.live.forEach((item, index) => {
			if (!item.position || !item.reaction) return;
			const [x, y, z] = item.position;
			const d = pickSphere(origin, direction, [x, y + item.reach.lift, z], item.reach.radius);
			if (d !== null && (!best || d < best.distance)) best = { index, distance: d };
		});
		return best;
	}

	/** Клик: реагирует экземпляр, а стая — целиком. Возвращает id. */
	react(index: number, t: number): string | null {
		const item = this.live[index];
		if (!item?.reaction) return null;
		const group = groupOf(item.instance.id);
		for (const other of this.live) {
			if (
				other === item ||
				(item.reaction.kind === 'scatter' && groupOf(other.instance.id) === group)
			) {
				other.reaction?.trigger(t);
				this.release(other);
			}
		}
		return item.instance.id;
	}

	/** Декорация ожила от клика: дальше считаем её позу и тень каждый кадр. */
	private release(item: LiveInstance): void {
		if (!item.settled) return;
		item.settled = false;
		item.released = true;
		for (const body of item.bodies) body.release();
		this.group.version++;
	}

	get ids(): string[] {
		return this.live.map((item) => item.instance.id);
	}

	/** Мировая точка привязки экземпляра на последней успешной позе. */
	positionOf(index: number): Vec3 | null {
		return this.live[index]?.position ?? null;
	}

	dispose(): void {
		this.group.removeFromParent();
		for (const list of this.parts.values()) {
			for (const { geometry } of list) geometry.dispose();
		}
		this.parts.clear();
	}
}
