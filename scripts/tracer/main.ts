/**
 * Трассировщик отдельной программой: `main.ts <задание>`. Задание собирает diorama-shot.ts.
 * Компилируется `bun build --compile --aot` — запускается без прогрева JIT.
 */
import { unpack } from '../../src/tracer/pack.ts';
import type { Job } from './job.ts';
import { runJob } from './run.ts';

const file = process.argv[2];
if (!file) throw new Error('нужен путь к файлу задания');
await runJob(unpack<Job>(await Bun.file(file).bytes()));
