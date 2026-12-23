import { existsSync, readdirSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { ROOT } from '../lib/dioramas.ts';

/** Из чего собран трассировщик: по хешу этих файлов понимаем, что программа устарела. */
async function sourceHash(): Promise<string> {
	const hash = new Bun.CryptoHasher('sha256').update(Bun.version);
	const files = ['src/tracer', 'src/engine', 'scripts/tracer'].flatMap((dir) =>
		readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
			.filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
			.map((f) => join(dir, f)),
	);
	for (const f of files.sort()) hash.update(f).update(await Bun.file(join(ROOT, f)).bytes());
	return hash.digest('hex').slice(0, 12);
}

/**
 * Собирает трассировщик в машинный код (`bun build --compile --aot`) и кладёт в `.cache`.
 * null — собрать не вышло: тогда рендер идёт обычным Bun, результат тот же.
 */
export async function compileTracer(): Promise<string | null> {
	const dir = join(ROOT, '.cache');
	const program = join(dir, `tracer-${await sourceHash()}`);
	if (existsSync(program)) return program;
	await mkdir(dir, { recursive: true });
	const started = performance.now();
	const draft = `${program}.${process.pid}`;
	const result = Bun.spawnSync(
		[
			process.execPath,
			'build',
			'--compile',
			'--aot',
			// Свой tsconfig: общий требует запуска плагина Svelte при проверке типов.
			`--tsconfig-override=${join(ROOT, 'scripts/tracer/tsconfig.aot.json')}`,
			join(ROOT, 'scripts/tracer/main.ts'),
			join(ROOT, 'src/tracer/worker.ts'),
			'--outfile',
			draft,
		],
		{ cwd: ROOT, stdout: 'pipe', stderr: 'pipe' },
	);
	if (result.exitCode !== 0 || !existsSync(draft)) {
		console.warn(`  ⚠ AOT-сборка не удалась, рендерю обычным Bun:\n${result.stderr.toString()}`);
		return null;
	}
	await rename(draft, program);
	// Прошлые сборки по 60 МБ каждая больше не пригодятся.
	for (const f of readdirSync(dir)) {
		if (/^tracer-[0-9a-f]{12}$/.test(f) && join(dir, f) !== program) await rm(join(dir, f));
	}
	console.log(
		`  трассировщик собран в машинный код — ${((performance.now() - started) / 1000).toFixed(1)} с`,
	);
	return program;
}
