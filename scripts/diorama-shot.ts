import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { SLUG_RE } from '#sdk';

import { type Season, SEASONS } from '../src/engine/atmosphere/seasons.ts';
/**
 * Снимки диорамы без браузера: трассировка лучей на процессоре.
 *   bun run diorama:shot <slug>            — четыре черновых ракурса и общий лист
 *   bun run diorama:render <slug>          — обои 3840×2160
 */
import { tourPose } from '../src/engine/play/tour.ts';
import type { Vec3 } from '../src/engine/types.ts';
import { pack } from '../src/tracer/pack.ts';
import type { TraceCamera } from '../src/tracer/scene.ts';
import { loadDiorama, ROOT } from './lib/dioramas.ts';
import { stillWorld, viewFrom } from './lib/still.ts';
import { compileTracer } from './tracer/compile.ts';
import type { Frame, Job } from './tracer/job.ts';
import { runJob } from './tracer/run.ts';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		wallpaper: { type: 'boolean', default: false },
		size: { type: 'string' },
		spp: { type: 'string' },
		view: { type: 'string', multiple: true },
		at: { type: 'string' },
		zoom: { type: 'string' },
		help: { type: 'boolean', default: false },
		hour: { type: 'string' },
		season: { type: 'string' },
		time: { type: 'string' },
		out: { type: 'string' },
		sharp: { type: 'boolean', default: false },
		'no-aot': { type: 'boolean', default: false },
	},
});

const USAGE =
	'  bun run diorama:shot <slug> [--view author|tour|азимут,наклон[,zoom]]… [--at x,y,z|якорь] [--zoom 0.3]\n' +
	'                       [--hour 21] [--season winter] [--time 4.5] [--size 960x640] [--spp 16]\n' +
	'                       [--out файл.png] [--sharp] [--no-aot]\n' +
	'  --view tour — начало, середина и конец каждого кадра облёта; отрицательный азимут: --view=-20,15\n' +
	'  --at — крупный план точки или якоря: смотрим туда с авторского ракурса или из --view';

function fail(message: string): never {
	console.error(`✗ ${message}\n${USAGE}`);
	process.exit(1);
}

if (values.help) {
	console.log(USAGE);
	process.exit(0);
}

const slug = positionals[0];
if (!slug || !SLUG_RE.test(slug)) fail('укажи slug диорамы');
const number = (name: 'hour' | 'spp' | 'time' | 'zoom'): number | undefined => {
	const raw = values[name];
	if (raw === undefined) return undefined;
	const n = Number(raw);
	if (!Number.isFinite(n)) fail(`--${name}: нужно число, а не «${raw}»`);
	return n;
};
const size = /^(\d{2,5})x(\d{2,5})$/.exec(
	values.size ?? (values.wallpaper ? '3840x2160' : '960x640'),
);
if (!size) fail(`--size: ожидается ШИРИНАxВЫСОТА, а не «${values.size}»`);
const width = Number(size[1]);
const height = Number(size[2]);
if (values.season && !(SEASONS as readonly string[]).includes(values.season))
	fail(`--season: ${SEASONS.join(', ')}`);

const diorama = await loadDiorama(slug);
let started = performance.now();
const { scene, anchors } = stillWorld(diorama, {
	hour: number('hour'),
	time: number('time'),
	season: values.season as Season | undefined,
});
console.log(`▸ ${slug}: мир и свет — ${((performance.now() - started) / 1000).toFixed(1)} с`);
if (values.sharp) scene.camera.aperture = 0;

/** Точка крупного плана: координаты или имя якоря. */
function aim(raw: string): Vec3 {
	const point = raw.split(',').map(Number);
	if (point.length === 3 && point.every(Number.isFinite)) return point as Vec3;
	const anchor = anchors[raw];
	if (!anchor)
		fail(`--at: нужны x,y,z или якорь. Есть: ${Object.keys(anchors).join(', ') || '(нет)'}`);
	return [...anchor];
}

const author = scene.camera;
if (values.at) {
	const target = aim(values.at);
	const shift = target.map((v, k) => v - author.target[k]);
	author.position = author.position.map((v, k) => v + shift[k]) as Vec3;
	author.target = target;
}
const baseZoom = number('zoom') ?? (values.at ? 0.3 : 1);
const [dx, , dz] = author.position.map((v, k) => v - author.target[k]);
const azimuth = (Math.atan2(dx, dz) * 180) / Math.PI;
const elevation =
	(Math.atan2(author.position[1] - author.target[1], Math.hypot(dx, dz)) * 180) / Math.PI;
const views: Array<[name: string, camera: TraceCamera]> = [];
if (values.view) {
	for (const raw of values.view) {
		if (raw === 'author') {
			views.push(['author', viewFrom(author, azimuth, elevation, baseZoom)]);
			continue;
		}
		if (raw === 'tour') {
			(diorama.camera.tour ?? []).forEach((shot, i) => {
				// Середина тоже нужна: сквозь препятствие камера чаще проходит посреди пути.
				for (const [end, part] of [
					['from', 0],
					['mid', 0.5],
					['to', 0.9999],
				] as const) {
					const { position, target, fov } = tourPose([shot], shot.seconds * part);
					const focus = Math.hypot(...position.map((v, k) => v - target[k]));
					const camera: TraceCamera = { ...author, fov: fov ?? author.fov, focus };
					camera.position = [...position] as Vec3;
					camera.target = [...target] as Vec3;
					views.push([`tour${i + 1}-${end}`, camera]);
				}
			});
			continue;
		}
		const [a, e, zoom = baseZoom] = raw.split(',').map(Number);
		if (![a, e, zoom].every(Number.isFinite))
			fail(`--view: ожидается азимут,наклон[,zoom], а не «${raw}»`);
		views.push([`${a}-${e}`.replaceAll('.', '_'), viewFrom(author, a, e, zoom)]);
	}
} else if (values.at || values.zoom) {
	views.push(['at', viewFrom(author, azimuth, elevation, baseZoom)]);
} else {
	views.push(['author', author]);
	if (!values.wallpaper)
		views.push(
			['side', viewFrom(author, azimuth + 100, 22, 1)],
			['back', viewFrom(author, azimuth + 180, 35, 1)],
			['close', viewFrom(author, azimuth - 25, 12, 0.5)],
		);
}

const file = (name: string): string => join(ROOT, '.shots', `${slug}-${name}.png`);
const frames: Frame[] = views.map(([name, camera]) => ({
	camera,
	width,
	height,
	spp: number('spp') ?? (values.wallpaper ? 64 : 16),
	out: views.length === 1 && values.out ? values.out : file(values.wallpaper ? 'wallpaper' : name),
}));
// Пара ядер остаётся системе: рендер не должен вешать машину. Когда диорамы делают сразу
// несколько агентов, каждый берёт свою долю: TRACE_THREADS=3.
const job: Job = {
	scene,
	frames,
	sheet: frames.length > 1 ? file('sheet') : undefined,
	threads: Number(process.env.TRACE_THREADS) || Math.max(1, availableParallelism() - 2),
};

started = performance.now();
const program = values['no-aot'] ? null : await compileTracer();
if (program) {
	const input = join(ROOT, '.cache', `job-${process.pid}.bin`);
	await Bun.write(input, pack(job));
	try {
		const result = Bun.spawnSync([program, input], { stdout: 'inherit', stderr: 'inherit' });
		if (result.exitCode !== 0) fail(`трассировщик завершился с кодом ${result.exitCode}`);
	} finally {
		await Bun.file(input).delete();
	}
} else await runJob(job);
console.log(`✓ ${((performance.now() - started) / 1000).toFixed(1)} с`);
