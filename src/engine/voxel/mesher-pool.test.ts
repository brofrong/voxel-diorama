import { afterEach, describe, expect, test } from 'bun:test';

import type { Material, Vec3 } from '../types.ts';
import { createMeshWorker, MesherPool } from './mesher-pool.ts';
import { BlockReader, encodeVxb } from './vxb.ts';
import { VoxelWorld } from './world.ts';

const materials: Material[] = [{ color: '#ff0000', emissive: 0, kind: 'solid', vary: 0 }];
const size: Vec3 = [16, 16, 16];

/** Сжатый кусок мира с одним вокселем. */
async function block(): Promise<Uint8Array> {
	const world = new VoxelWorld(size);
	world.set(3, 4, 5, 1);
	return new BlockReader().push(await encodeVxb({ world, materials }))[2];
}

describe('MesherPool', () => {
	let pool: MesherPool | null = null;
	afterEach(() => pool?.dispose());

	test('распаковывает и мешит кусок мира в воркере', async () => {
		pool = new MesherPool({ materials, size }, 2);
		const { start, chunks, bodies } = await pool.mesh(await block());
		expect(start).toEqual([0, 0, 0]);
		expect(chunks[0].data[3 + 32 * (4 + 32 * 5)]).toBe(1);
		expect(bodies.map(({ scale, parts }) => [scale, parts[0].quads.length])).toEqual([[1, 12]]);
	});

	test('выполняет много задач параллельно', async () => {
		const mesher = new MesherPool({ materials, size }, 2);
		pool = mesher;
		const blocks = await Promise.all(Array.from({ length: 10 }, block));
		const meshes = await Promise.all(blocks.map((b) => mesher.mesh(b)));
		expect(meshes.every((m) => m.bodies.length === 1)).toBe(true);
	});

	test('повреждённый кусок — ошибка, а воркер жив', async () => {
		pool = new MesherPool({ materials, size }, 1);
		await expect(pool.mesh(new Uint8Array([1, 2, 3]))).rejects.toThrow('повреждён');
		expect((await pool.mesh(await block())).bodies).toHaveLength(1);
	});

	test('dispose отклоняет ожидающие задачи', async () => {
		const one = await block();
		pool = new MesherPool({ materials, size }, 1);
		const pending = pool.mesh(one);
		pool.dispose();
		await expect(pending).rejects.toThrow('уничтожен');
		await expect(pool.mesh(await block())).rejects.toThrow('уничтожен');
	});

	test('заменяет упавший воркер', async () => {
		let callCount = 0;
		const factory = () => {
			callCount++;
			if (callCount === 1) {
				return new Worker(new URL('./crash.worker.fixture.ts', import.meta.url), {
					type: 'module',
				});
			}
			return createMeshWorker();
		};
		pool = new MesherPool({ materials, size }, 1, factory);
		await expect(pool.mesh(await block())).rejects.toThrow('упал');
		expect((await pool.mesh(await block())).bodies).toHaveLength(1);
	});
});
