import type { Vec3 } from '../../engine/types.ts';
import { DETAIL } from '../../engine/voxel/constants.ts';
import { VoxelWorld } from '../../engine/voxel/world.ts';
import { VoxelCanvas } from './canvas.ts';
import type { Model } from './model.ts';
import { ROTATIONS, stampModel } from './stamp.ts';
import type { Rotation } from './world-builder.ts';

/**
 * Холст мелких вокселей (`w.detail`): 1 обычный воксель = 4×4×4 мелких. Кисти (`box`, `curve`,
 * `cone`, `sdf`…) работают в мелких координатах, `place` и `at` — в мировых.
 */
export class DetailBuilder extends VoxelCanvas {
	readonly world: VoxelWorld;
	outOfBounds = 0;

	constructor(
		size: Vec3,
		private readonly resolveName: (name: string) => number,
		private readonly modelIds: (source: Model) => number[],
	) {
		super();
		this.world = new VoxelWorld([size[0] * DETAIL, size[1] * DETAIL, size[2] * DETAIL]);
	}

	/** Мировая точка → координаты мелких вокселей. */
	at(p: Vec3): Vec3 {
		return [p[0] * DETAIL, p[1] * DETAIL, p[2] * DETAIL];
	}

	/** Ставит модель мелкими вокселями: `at` — нижний центр в мировых координатах (можно дробных). */
	place(source: Model, at: Vec3, options: { rotate?: Rotation } = {}): void {
		const rotate = options.rotate ?? 0;
		if (!ROTATIONS.includes(rotate)) {
			throw new Error(`rotate должен быть 0, 90, 180 или 270, получено ${String(rotate)}`);
		}
		stampModel(source, this.at(at), rotate, this.modelIds(source), (x, y, z, id) =>
			this.write(x, y, z, id),
		);
	}

	protected write(x: number, y: number, z: number, index: number): void {
		if (!this.world.set(x, y, z, index)) this.outOfBounds++;
	}

	protected read(x: number, y: number, z: number): number {
		return this.world.get(x, y, z);
	}

	protected resolve(material: string): number {
		return this.resolveName(material);
	}
}
