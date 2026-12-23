import { createFilm, type Film, filmOver, TILE } from './film.ts';
import { Tracer } from './kernel.ts';
import { denoiseRows, developRows } from './post.ts';
import type { FromWorker, ToWorker } from './protocol.ts';

/** Сколько строк берёт поток за раз на проходах по кадру. */
const ROWS = 16;

const port = globalThis as unknown as {
	postMessage(message: FromWorker, transfer?: Transferable[]): void;
	onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

let tracer: Tracer | null = null;
let film: Film | null = null;
let pixels: Uint8Array | null = null;
let counter: Int32Array | null = null;
let size = { width: 0, height: 0, spp: 1, glowScale: 1 };

/** Раздаёт номера кусков работы: потоки сами разбирают их по мере готовности. */
function* claim(total: number): Generator<number> {
	if (!counter) return;
	for (let i = Atomics.add(counter, 0, 1); i < total; i = Atomics.add(counter, 0, 1)) yield i;
}

function rows(height: number, work: (from: number, to: number) => void): void {
	for (const i of claim(Math.ceil(height / ROWS))) work(i * ROWS, Math.min(height, (i + 1) * ROWS));
}

port.onmessage = ({ data: m }) => {
	try {
		switch (m.type) {
			case 'scene': {
				tracer = new Tracer(m.scene);
				size = {
					width: Number(m.size.width),
					height: Number(m.size.height),
					spp: Number(m.size.spp),
					glowScale: Number(m.size.glowScale),
				};
				if (m.shared) {
					film = filmOver(m.shared.film, size.width, size.height, size.glowScale);
					pixels = new Uint8Array(m.shared.pixels);
					counter = new Int32Array(m.shared.counter);
				}
				port.postMessage({ type: 'done' });
				break;
			}
			case 'trace': {
				if (!tracer || !film) break;
				for (const i of claim(m.tiles.length)) {
					const [x, y] = m.tiles[i];
					const x1 = Math.min(size.width, x + TILE);
					const y1 = Math.min(size.height, y + TILE);
					tracer.render(film, x, y, x1, y1, size.spp);
					port.postMessage({ type: 'tile', x, y });
				}
				port.postMessage({ type: 'done' });
				break;
			}
			case 'tile': {
				if (!tracer) break;
				const own = createFilm(TILE, TILE, false, size.glowScale);
				const x1 = Math.min(size.width, m.x + TILE);
				const y1 = Math.min(size.height, m.y + TILE);
				tracer.render(own, m.x, m.y, x1, y1, size.spp, m.x, m.y, size.width, size.height);
				const buffer = own.rest.buffer as ArrayBuffer;
				port.postMessage({ type: 'tile', x: m.x, y: m.y, film: buffer }, [buffer]);
				break;
			}
			case 'denoise': {
				const f = film;
				if (f) rows(f.height, (from, to) => denoiseRows(f, m.pass, from, to));
				port.postMessage({ type: 'done' });
				break;
			}
			case 'develop': {
				const f = film;
				const out = pixels;
				if (f && out) rows(f.height, (from, to) => developRows(f, m.glow, m.grade, out, from, to));
				port.postMessage({ type: 'done' });
				break;
			}
		}
	} catch (error) {
		port.postMessage({
			type: 'error',
			message: error instanceof Error ? (error.stack ?? error.message) : String(error),
		});
	}
};
