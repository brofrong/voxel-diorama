import { expect, test } from 'bun:test';

import { SLUG_RE, toSceneConfig } from '#sdk';

import { listDioramaDirs, listSlugs, loadDiorama } from '../../scripts/lib/dioramas.ts';

test('папки диорам названы в kebab-case', () => {
	for (const dir of listDioramaDirs()) expect(dir).toMatch(SLUG_RE);
});

test('в каждой папке диорамы есть index.ts', () => {
	expect(listSlugs()).toEqual(listDioramaDirs());
});

test('quiet-valley: старое time.fixed = закат, время стоит, небо градиент', async () => {
	const scene = toSceneConfig(await loadDiorama('quiet-valley'));
	expect(scene.time).toEqual({ start: 18.5, speed: 0, cycle: 120 });
	expect(scene.sky).toEqual({ kind: 'gradient' });
});
