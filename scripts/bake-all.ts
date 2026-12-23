import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { bakeToVxb } from '#sdk';

import { checkBuildEnv } from './lib/build-env.ts';
import { listSlugs, loadDiorama, ROOT } from './lib/dioramas.ts';

const env = checkBuildEnv(process.env);
console.log(`сборка для ${env.origin}${env.base}/`);

const outDir = join(ROOT, 'static/baked');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

for (const slug of listSlugs()) {
	const { bytes, stats } = await bakeToVxb(await loadDiorama(slug));
	writeFileSync(join(outDir, `${slug}.vxb`), bytes);
	console.log(`baked ${slug}.vxb (${(stats.bytes / 1024).toFixed(1)} КБ)`);
}
