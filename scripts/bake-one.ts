/** Запекает одну диораму и пишет .vxb в stdout — для dev-сервера (vite/diorama-dev.ts). */
import { bakeToVxb } from '#sdk';

import { loadDiorama } from './lib/dioramas.ts';

try {
	const { bytes } = await bakeToVxb(await loadDiorama(process.argv[2] ?? ''));
	await Bun.write(Bun.stdout, bytes);
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exit(1);
}
