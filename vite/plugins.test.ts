import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { affectsBake, parseBakedPath, slugFromChangedFile, sourceStamp } from './diorama-dev.ts';
import { hasThumbHeader, isWebp, parseShotName, parseThumbPath } from './thumbnail.ts';

test('parseBakedPath', () => {
	expect(parseBakedPath('/quiet-valley.vxb')).toBe('quiet-valley');
	expect(parseBakedPath('/quiet-valley.vxb?t=123')).toBe('quiet-valley');
	expect(parseBakedPath('/../etc.vxb')).toBeNull();
	expect(parseBakedPath('/Bad.vxb')).toBeNull();
	expect(parseBakedPath('/x.png')).toBeNull();
});

test('slugFromChangedFile', () => {
	expect(slugFromChangedFile('/p', '/p/src/dioramas/quiet-valley/index.ts')).toBe('quiet-valley');
	expect(slugFromChangedFile('/p', '/p/src/dioramas/quiet-valley/models.ts')).toBe('quiet-valley');
	expect(slugFromChangedFile('/p', '/p/src/sdk/prefabs/tree.ts')).toBe('*');
	expect(slugFromChangedFile('/p', '/p/src/routes/+page.svelte')).toBeNull();
});

test('affectsBake', () => {
	expect(affectsBake('/p', '/p/src/sdk/prefabs/tree.ts')).toBe(true);
	expect(affectsBake('/p', '/p/src/engine/voxel/vxb.ts')).toBe(true);
	expect(affectsBake('/p', '/p/src/dioramas/quiet-valley/index.ts')).toBe(true);
	expect(affectsBake('/p', '/p/src/routes/+page.svelte')).toBe(false);
	expect(affectsBake('/p', '/p/src/lib/components/Viewer.svelte')).toBe(false);
});

test('parseThumbPath', () => {
	expect(parseThumbPath('/quiet-valley')).toBe('quiet-valley');
	expect(parseThumbPath('/quiet-valley/')).toBe('quiet-valley');
	expect(parseThumbPath('/../../etc/passwd')).toBeNull();
	expect(parseThumbPath('/a/b')).toBeNull();
});

test('isWebp', () => {
	const webp = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56]);
	expect(isWebp(webp)).toBe(true);
	expect(isWebp(new TextEncoder().encode('<html>not an image</html>'))).toBe(false);
});

test('hasThumbHeader', () => {
	expect(hasThumbHeader('1')).toBe(true);
	expect(hasThumbHeader(['1'])).toBe(true);
	expect(hasThumbHeader('0')).toBe(false);
	expect(hasThumbHeader(undefined)).toBe(false);
});

test('parseShotName: только безопасное имя', () => {
	expect(parseShotName('/cave?shot=night-2')).toBe('night-2');
	expect(parseShotName('/cave')).toBeNull();
	expect(parseShotName('/cave?shot=../../etc')).toBeNull();
	expect(parseShotName('/cave?shot=')).toBeNull();
});

test('sourceStamp меняется от правки, добавления и удаления файла', () => {
	const root = mkdtempSync(join(tmpdir(), 'stamp-'));
	try {
		const dir = join(root, 'src/dioramas/a');
		mkdirSync(dir, { recursive: true });
		const file = join(dir, 'index.ts');
		writeFileSync(file, '1');
		utimesSync(file, 1000, 1000);
		const first = sourceStamp(root);
		expect(sourceStamp(root)).toBe(first);
		utimesSync(file, 2000, 2000);
		const edited = sourceStamp(root);
		expect(edited).not.toBe(first);
		writeFileSync(join(dir, 'b.ts'), '2');
		utimesSync(join(dir, 'b.ts'), 1500, 1500);
		expect(sourceStamp(root)).not.toBe(edited);
		rmSync(join(dir, 'b.ts'));
		expect(sourceStamp(root)).toBe(edited);
		// Отпечаток одной диорамы не замечает правок соседней.
		const single = sourceStamp(root, 'a');
		mkdirSync(join(root, 'src/dioramas/b'));
		writeFileSync(join(root, 'src/dioramas/b/index.ts'), '3');
		expect(sourceStamp(root, 'a')).toBe(single);
		expect(sourceStamp(root)).not.toBe(edited);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
