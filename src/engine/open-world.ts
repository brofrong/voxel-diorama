import { fetchBytes } from './load.ts';
import type { LightVolume } from './voxel/light-volume.ts';
import { MesherPool } from './voxel/mesher-pool.ts';
import type { RegionMesh } from './voxel/region.ts';
import { BlockReader, readHead, readLight, VxbError, type VxbHead } from './voxel/vxb.ts';
import { VoxelWorld } from './voxel/world.ts';

/** Доля полоски загрузки, которая приходится на скачивание. */
const DOWNLOAD = 0.6;

export interface OpenedWorld {
	head: VxbHead;
	/** Обычные воксели. Мелкие остаются сжатыми в `file`: на странице они нужны только снимку. */
	world: VoxelWorld;
	light: LightVolume | null;
	regions: RegionMesh[];
	file: Uint8Array;
}

export interface OpenOptions {
	onProgress?: (progress: number) => void;
	/** Первый готовый кусок: по нему видеокарта заранее собирает шейдеры. */
	onFirst?: (head: VxbHead, light: LightVolume | null, region: RegionMesh) => void;
	signal?: AbortSignal;
}

/**
 * Скачивает мир и строит его поверхность в воркерах, не дожидаясь конца файла. Отдаёт всё сразу:
 * середина не должна появляться раньше краёв.
 */
export async function openWorld(url: string, options: OpenOptions = {}): Promise<OpenedWorld> {
	const { onProgress, onFirst, signal } = options;
	const reader = new BlockReader();
	const jobs: Array<Promise<RegionMesh>> = [];
	const opening: {
		head?: Promise<VxbHead>;
		light?: Promise<LightVolume | null>;
		pool?: Promise<MesherPool>;
	} = {};
	let downloaded = 0;
	let built = 0;
	let total = 0;
	const report = (): void =>
		onProgress?.(downloaded * DOWNLOAD + (total > 0 ? built / total : 0) * (1 - DOWNLOAD));

	const build = async (
		block: Uint8Array,
		about: Promise<VxbHead>,
		lit: Promise<LightVolume | null>,
		workers: Promise<MesherPool>,
	): Promise<RegionMesh> => {
		const mesh = await (await workers).mesh(block);
		if (built === 0 && onFirst) {
			built++;
			onFirst(await about, await lit, mesh);
		} else built++;
		report();
		return mesh;
	};
	const accept = (block: Uint8Array): void => {
		const { head, light, pool } = opening;
		if (!head || !pool) {
			const about = readHead(block);
			opening.head = about;
			opening.pool = about.then((h) => {
				signal?.throwIfAborted();
				total = h.regions;
				return new MesherPool(h);
			});
			// Ошибку увидит тот, кто ждёт результат; без этого она всплыла бы и как необработанная.
			opening.pool.catch(() => {});
		} else if (!light) {
			opening.light = readLight(block);
			opening.light.catch(() => {});
		} else {
			const job = build(block, head, light, pool);
			job.catch(() => {});
			jobs.push(job);
		}
	};
	const stop = (): void => {
		void opening.pool?.then(
			(p) => p.dispose(),
			() => {},
		);
	};
	signal?.addEventListener('abort', stop);
	try {
		const file = await fetchBytes(
			url,
			(p) => {
				downloaded = p;
				report();
			},
			undefined,
			(part) => {
				for (const block of reader.push(part)) accept(block);
			},
		);
		reader.end();
		if (!opening.head || !opening.light) throw new VxbError('файл .vxb обрезан');
		const [head, light] = await Promise.all([opening.head, opening.light]);
		if (jobs.length !== head.regions) throw new VxbError('файл .vxb обрезан');
		const regions = await Promise.all(jobs);
		const world = new VoxelWorld(head.size);
		for (const { chunks } of regions)
			for (const { coord, data } of chunks) world.setChunk(coord, data);
		return { head, world, light, regions, file };
	} finally {
		signal?.removeEventListener('abort', stop);
		// Воркеры нужны только на время загрузки.
		stop();
	}
}
