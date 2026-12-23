import type { Vec3 } from '../types.ts';
import type { PaletteLUT } from './palette.ts';
import { coarseLevels, meshRegion, type RegionMesh, regionTransferables } from './region.ts';
import { readRegion } from './vxb.ts';

export type WorkerRequest =
	| { type: 'init'; lut: PaletteLUT; materials: number; size: Vec3 }
	| { type: 'mesh'; id: number; block: Uint8Array };

export type WorkerResponse = { id: number; mesh: RegionMesh } | { id: number; error: string };

let world: { lut: PaletteLUT; materials: number; size: Vec3 } | null = null;

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
	const msg = event.data;
	if (msg.type === 'init') {
		world = msg;
		return;
	}
	try {
		if (!world) throw new Error('mesh worker: палитра не инициализирована');
		const region = await readRegion(msg.block, world.materials, world.size);
		const mesh = meshRegion(region, world.lut, coarseLevels(world.size));
		const response: WorkerResponse = { id: msg.id, mesh };
		postMessage(response, { transfer: regionTransferables(mesh) });
	} catch (error) {
		const response: WorkerResponse = {
			id: msg.id,
			error: error instanceof Error ? error.message : String(error),
		};
		postMessage(response);
	}
};
