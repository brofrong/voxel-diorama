/**
 * Модель из MagicaVoxel → TypeScript рядом с диорамой.
 *
 *   bun run vox:import ~/dragon.vox my-diorama [имя]
 *
 * Создаёт `src/dioramas/<slug>/models/<имя>.ts`; дальше `w.place(dragon, …)`,
 * `w.detail.place(dragon, …)` (вчетверо мельче) или `entities: [{ model: dragon, … }]`.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { packVoxels, parseVox, SLUG_RE } from '#sdk';

import { listDioramaDirs, ROOT } from './lib/dioramas.ts';

const args = process.argv.slice(2);
const force = args.includes('--force');
const [file, slug, rawName] = args.filter((a) => !a.startsWith('--'));

function fail(message: string): never {
	console.error(`✗ ${message}`);
	process.exit(1);
}

if (!file || !slug) fail('как вызвать: bun run vox:import <файл.vox> <slug> [имя] [--force]');
if (!existsSync(file)) fail(`нет файла ${file}`);
if (!SLUG_RE.test(slug) || !listDioramaDirs().includes(slug)) fail(`нет диорамы "${slug}"`);

const words = (rawName ?? basename(file).replace(/\.vox$/i, ''))
	.split(/[^a-zA-Z0-9]+/)
	.filter(Boolean);
const camel = words
	.map((w, i) => (i === 0 ? w[0].toLowerCase() : w[0].toUpperCase()) + w.slice(1))
	.join('');
const name = /^[a-z]/.test(camel) ? camel : `model${camel}`;

try {
	const scene = parseVox(await Bun.file(file).bytes());
	const target = join(ROOT, 'src/dioramas', slug, 'models', `${name}.ts`);
	if (existsSync(target) && !force) fail(`${target} уже есть — добавь --force, чтобы заменить`);
	mkdirSync(dirname(target), { recursive: true });
	const palette = scene.colors.map((c, i) => {
		const extra = [
			c.emissive > 0 ? `emissive: ${c.emissive}` : '',
			c.glass ? "kind: 'glass'" : '',
		].filter(Boolean);
		const value =
			extra.length > 0 ? `{ color: '${c.color}', ${extra.join(', ')} }` : `'${c.color}'`;
		return `\t\t${name}${i + 1}: ${value},`;
	});
	await Bun.write(
		target,
		[
			`// Сгенерировано: bun run vox:import ${basename(file)} ${slug}. Руками не правь.`,
			"import { voxelModel } from '#sdk';",
			'',
			`export const ${name} = voxelModel({`,
			`\tsize: [${scene.size.join(', ')}],`,
			'\tpalette: {',
			...palette,
			'\t},',
			`\tvoxels:\n\t\t'${packVoxels(scene.data)}',`,
			'});',
			'',
		].join('\n'),
	);
	const voxels = scene.data.reduce((n, v) => n + (v === 0 ? 0 : 1), 0);
	console.log(
		`✓ ${target}\n  ${scene.size.join('×')} · вокселей ${voxels.toLocaleString('ru-RU')} · цветов ${scene.colors.length}\n  import { ${name} } from './models/${name}.ts';`,
	);
} catch (error) {
	fail(error instanceof Error ? error.message : String(error));
}
