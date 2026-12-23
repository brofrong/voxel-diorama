import { expect, test } from 'bun:test';

import { bakeDiorama, bakeToVxb, checkAtmosphere, checkEntities } from '#sdk';

import { listSlugs, loadDiorama } from '../../scripts/lib/dioramas.ts';
import type { VoxelWorld } from '../engine/voxel/world.ts';

/** Отпечаток мира: чанки по порядку ключей. */
function digest(world: VoxelWorld): string {
	const hash = new Bun.CryptoHasher('sha1');
	for (const [key, chunk] of [...world.chunks].sort(([a], [b]) => (a < b ? -1 : 1))) {
		hash.update(key).update(chunk.data);
	}
	return hash.digest('hex');
}

/**
 * Каждая `total`-я диорама, начиная с `part`: запекание всех подряд долгое, поэтому доли лежат
 * в отдельных файлах content-N.test.ts и идут параллельно (`bun test --parallel`).
 */
export function checkDioramas(part: number, total: number): void {
	for (const slug of listSlugs().filter((_, i) => i % total === part)) {
		test(`${slug}: валидна и запекается детерминированно`, async () => {
			const diorama = await loadDiorama(slug);
			const a = await bakeToVxb(diorama);
			// Свет — чистая функция мира (light-bake.test.ts), поэтому второй раз собираем только мир.
			const b = bakeDiorama(diorama);
			expect(a.stats.voxels).toBeGreaterThan(0);
			expect(a.stats.quads).toBeGreaterThan(0);
			expect(b.materials).toEqual(a.result.materials);
			expect(b.anchors).toEqual(a.result.anchors);
			expect(digest(b.world)).toBe(digest(a.result.world));
			if (b.detail && a.result.detail) expect(digest(b.detail)).toBe(digest(a.result.detail));
			expect(() => checkEntities(diorama, a.result)).not.toThrow();
			expect(() => checkAtmosphere(diorama, a.result)).not.toThrow();
		}, 120_000);
	}
}
