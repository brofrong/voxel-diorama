import { afterEach, describe, expect, test } from 'bun:test';

import { openWorld } from './open-world.ts';
import type { Material } from './types.ts';
import { encodeVxb } from './voxel/vxb.ts';
import { VoxelWorld } from './voxel/world.ts';

const materials: Material[] = [{ color: '#ff0000', emissive: 0, kind: 'solid', vary: 0 }];

const urls: string[] = [];
afterEach(() => {
	for (const url of urls.splice(0)) URL.revokeObjectURL(url);
});
const serve = (bytes: Uint8Array): string => {
	const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
	urls.push(url);
	return url;
};

async function file(): Promise<Uint8Array> {
	const world = new VoxelWorld([200, 32, 200]);
	for (let z = 0; z < 200; z += 8) for (let x = 0; x < 200; x += 8) world.set(x, 1, z, 1);
	return encodeVxb({ world, materials, anchors: { well: [1, 2, 3] } });
}

describe('openWorld', () => {
	test('отдаёт весь мир сразу, а первый кусок — заранее и один раз', async () => {
		const progress: number[] = [];
		let early = 0;
		const opened = await openWorld(serve(await file()), {
			onProgress: (p) => progress.push(p),
			onFirst: (head, light, region) => {
				early++;
				expect(head.anchors).toEqual({ well: [1, 2, 3] });
				expect(light).toBeNull();
				expect(region.bodies).toHaveLength(1);
			},
		});
		expect(early).toBe(1);
		expect(opened.regions).toHaveLength(opened.head.regions);
		expect(opened.world.countVoxels()).toBe(625);
		expect(opened.head.quads).toBe(625 * 6);
		expect(progress.at(-1)).toBeCloseTo(1);
		expect(progress.every((p, i) => i === 0 || p >= progress[i - 1])).toBe(true);
	});

	test('обрезанный файл — ошибка, даже если обрезан ровно между кусками', async () => {
		const bytes = await file();
		await expect(openWorld(serve(bytes.subarray(0, bytes.length - 5)))).rejects.toThrow('обрезан');
		const view = new DataView(bytes.buffer);
		let at = 4;
		let last = 4;
		while (at < bytes.length) {
			last = at;
			at += 4 + view.getUint32(at, true);
		}
		await expect(openWorld(serve(bytes.subarray(0, last)))).rejects.toThrow('обрезан');
	});

	test('отмена останавливает воркеров, и загрузка завершается ошибкой', async () => {
		const control = new AbortController();
		const run = openWorld(serve(await file()), {
			signal: control.signal,
			onFirst: () => control.abort(),
		});
		await expect(run).rejects.toThrow();
	});
});
