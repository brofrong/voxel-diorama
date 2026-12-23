import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { Plugin } from 'vite';

import { SLUG_RE } from '../src/sdk/slug.ts';

export const THUMB_MAX_BYTES = 8 * 1024 * 1024;

/** `/<slug>[/]` → slug (после среза префикса /__dev/thumb). */
export function parseThumbPath(url: string): string | null {
	const match = /^\/([^/?]+)\/?(?:\?.*)?$/.exec(url);
	const slug = match?.[1];
	return slug && SLUG_RE.test(slug) ? slug : null;
}

export function isWebp(bytes: Uint8Array): boolean {
	const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
	return bytes.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
}

/** Требуем кастомный заголовок, чтобы cross-site simple POST (без preflight) не прошёл. */
export function hasThumbHeader(value: string | string[] | undefined): boolean {
	return value === '1' || (Array.isArray(value) && value.includes('1'));
}

/** Имя рабочего снимка из `?shot=<имя>`: только безопасные символы, без путей. */
export function parseShotName(url: string): string | null {
	const name = new URL(url, 'http://localhost').searchParams.get('shot');
	return name && /^[a-z0-9][a-z0-9-]{0,63}$/.test(name) ? name : null;
}

/**
 * Dev: принимает скриншот диорамы и кладёт его в static/thumbs/<slug>.webp.
 * С `?shot=<имя>` это рабочий снимок для ревью: .shots/<slug>-<имя>.webp (не в git).
 */
export function thumbnailDev(): Plugin {
	return {
		name: 'thumbnail-dev',
		apply: 'serve',
		configureServer(server) {
			server.middlewares.use('/__dev/thumb', async (req, res, next) => {
				if (req.method !== 'POST') return next();
				const reply = (status: number, body: object) => {
					res.statusCode = status;
					res.setHeader('Content-Type', 'application/json; charset=utf-8');
					res.end(JSON.stringify(body));
				};
				if (!hasThumbHeader(req.headers['x-diorama-thumb'])) {
					return reply(403, { ok: false, error: 'нужен заголовок X-Diorama-Thumb' });
				}
				const slug = parseThumbPath(req.url ?? '');
				if (!slug) return reply(400, { ok: false, error: 'некорректный slug' });
				// Опечатка в имени рабочего снимка не должна затирать карточку.
				const shot = parseShotName(req.url ?? '');
				if (!shot && (req.url ?? '').includes('shot='))
					return reply(400, { ok: false, error: 'имя снимка: латиница, цифры и дефис, строчные' });
				const root = server.config.root;
				if (!existsSync(join(root, 'src/dioramas', slug, 'index.ts'))) {
					return reply(404, { ok: false, error: `диорама "${slug}" не найдена` });
				}
				const chunks: Buffer[] = [];
				let size = 0;
				for await (const chunk of req) {
					const buffer = Buffer.from(chunk as Uint8Array);
					size += buffer.length;
					if (size > THUMB_MAX_BYTES)
						return reply(413, { ok: false, error: 'слишком большой файл' });
					chunks.push(buffer);
				}
				const bytes = new Uint8Array(Buffer.concat(chunks));
				if (!isWebp(bytes)) return reply(415, { ok: false, error: 'ожидается image/webp' });
				const path = shot ? `.shots/${slug}-${shot}.webp` : `static/thumbs/${slug}.webp`;
				await mkdir(dirname(join(root, path)), { recursive: true });
				await writeFile(join(root, path), bytes);
				reply(200, { ok: true, path, bytes: bytes.length });
			});
		},
	};
}
