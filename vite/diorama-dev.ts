import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import type { Plugin } from 'vite';

import { SLUG_RE } from '../src/sdk/slug.ts';

/** `/<slug>.vxb[?…]` → slug (после того как middleware срезал префикс /baked). */
export function parseBakedPath(url: string): string | null {
	const match = /^\/([^/?]+)\.vxb(?:\?.*)?$/.exec(url);
	const slug = match?.[1];
	return slug && SLUG_RE.test(slug) ? slug : null;
}

/** Какую диораму затронуло изменение файла: slug, '*' (всё SDK) или null. */
export function slugFromChangedFile(root: string, file: string): string | null {
	const rel = relative(root, file).split(sep).join('/');
	const match = /^src\/dioramas\/([^/]+)\//.exec(rel);
	if (match?.[1]) return match[1];
	if (rel.startsWith('src/sdk/')) return '*';
	return null;
}

/** Затрагивает ли изменение файла результат запекания (SDK, движок или сама диорама). */
export function affectsBake(root: string, file: string): boolean {
	const rel = relative(root, file).split(sep).join('/');
	return /^src\/(sdk|engine|dioramas|tracer)\//.test(rel);
}

/**
 * Отпечаток исходников, от которых зависит запекание: меняется при любой правке файлов.
 * Со `slug` — только то, от чего зависит её файл: соседние диорамы и рендер движка его не меняют.
 */
export function sourceStamp(root: string, slug?: string): string {
	let files = 0;
	let latest = 0;
	const engine = slug ? 'engine/voxel' : 'engine';
	for (const dir of ['sdk', engine, 'tracer', slug ? `dioramas/${slug}` : 'dioramas']) {
		const base = join(root, 'src', dir);
		if (!existsSync(base)) continue;
		for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
			if (!entry.isFile()) continue;
			files++;
			latest = Math.max(latest, statSync(join(entry.parentPath, entry.name)).mtimeMs);
		}
	}
	return `${files}:${latest}`;
}

/**
 * Запекает в отдельном процессе Bun. Через `ssrLoadModule` нельзя: после серии быстрых правок
 * Vite изредка отдаёт старую версию модуля, а запекание на секунды занимает поток сервера.
 */
function bakeInProcess(root: string, slug: string): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const child = spawn('bun', ['run', 'scripts/bake-one.ts', slug], { cwd: root });
		const out: Buffer[] = [];
		let errors = '';
		child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
		child.stderr.on('data', (chunk: Buffer) => {
			errors += chunk.toString();
		});
		child.on('error', reject);
		child.on('close', (code) => {
			if (code === 0) resolve(Buffer.concat(out));
			else reject(new Error(errors.trim() || `запекание завершилось с кодом ${code}`));
		});
	});
}

/** Dev: запекание диорам на лету и HMR-событие `diorama:update`. */
export function dioramaDev(): Plugin {
	return {
		name: 'diorama-dev',
		apply: 'serve',
		configureServer(server) {
			const { root } = server.config;
			const cache = new Map<string, { stamp: string; bytes: Promise<Buffer> }>();
			let pageStamp = sourceStamp(root);

			// События файловой системы запаздывают и теряются: страница, открытая сразу после правки,
			// взяла бы старый модуль диорамы. Поэтому сверяем время изменения файлов сами.
			server.middlewares.use((req, _res, next) => {
				if ((req.url ?? '').startsWith('/d/')) {
					const now = sourceStamp(root);
					if (now !== pageStamp) {
						pageStamp = now;
						server.environments.ssr.moduleGraph.invalidateAll();
						server.environments.client.moduleGraph.invalidateAll();
					}
				}
				next();
			});

			server.middlewares.use('/baked', async (req, res, next) => {
				const slug = parseBakedPath(req.url ?? '');
				if (!slug) return next();
				if (!existsSync(join(root, `src/dioramas/${slug}/index.ts`))) {
					res.statusCode = 404;
					res.end(`диорама "${slug}" не найдена`);
					return;
				}
				try {
					const stamp = sourceStamp(root, slug);
					let hit = cache.get(slug);
					if (hit?.stamp !== stamp) {
						hit = { stamp, bytes: bakeInProcess(root, slug) };
						cache.set(slug, hit);
					}
					const bytes = await hit.bytes;
					res.setHeader('Content-Type', 'application/octet-stream');
					res.setHeader('Content-Length', String(bytes.length));
					res.setHeader('Cache-Control', 'no-store');
					res.end(bytes);
				} catch (error) {
					cache.delete(slug);
					const message = error instanceof Error ? error.message : String(error);
					server.config.logger.error(`[diorama-dev] ${slug}: ${message}`);
					res.statusCode = 500;
					res.setHeader('Content-Type', 'text/plain; charset=utf-8');
					res.end(message);
				}
			});

			// SDK и движок диорама импортирует не напрямую — страницу о новом мире извещаем сами.
			const invalidate = (file: string): void => {
				if (affectsBake(root, file)) server.environments.ssr.moduleGraph.invalidateAll();
			};
			server.watcher.on('add', invalidate);
			server.watcher.on('unlink', invalidate);
			server.watcher.on('change', (file) => {
				invalidate(file);
				const slug = slugFromChangedFile(root, file);
				if (slug) server.ws.send({ type: 'custom', event: 'diorama:update', data: { slug } });
			});
		},
	};
}
