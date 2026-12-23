import { foliageWeight } from '../engine/atmosphere/seasons.ts';
import type { CameraConfig, Material, Vec3 } from '../engine/types.ts';
import { CHUNK, DETAIL } from '../engine/voxel/constants.ts';
import type { VoxelWorld } from '../engine/voxel/world.ts';
import { gridFromWorld, GridHit, PASS_NONE, type TraceGrid, traceGrid } from '../tracer/grid.ts';
import type { BakeResult } from './bake.ts';

/** Оторванный кусок крупнее — скорее замысел (облако, летающий остров), чем забытый воксель. */
const FLOATING_MAX = 60;
/** Кадр карточки 1200×800 и угол обзора вьюера. */
const ASPECT = 1.5;
const TAN = Math.tan((20 * Math.PI) / 180);
const RAYS_X = 60;
const RAYS_Y = 40;

export interface Floating {
	/** Сколько кусков и вокселей в них. */
	pieces: number;
	voxels: number;
	/** По вокселю от нескольких первых кусков — где искать. */
	samples: Vec3[];
	/** Материалы кусков, от частого к редкому. */
	materials: number[];
}

/**
 * Мелкие куски, которые ни к чему не прикасаются (даже углом). Вода и мелкие воксели держат:
 * кувшинка на пруду и фонарь на цепочке из `w.detail` — не ошибка.
 */
export function findFloating(grid: TraceGrid, detail: VoxelWorld | null): Floating {
	const { sx, sy, sz, data } = grid;
	const cells = new Uint8Array(data);
	const LINK = 255;
	if (detail) {
		// Мир деталей бывает в 64 раза больше обычного — идём только по занятым чанкам.
		for (const { coord, data: chunk } of detail.chunks.values()) {
			for (let i = 0; i < chunk.length; i++) {
				if (chunk[i] === 0) continue;
				const x = Math.floor((coord[0] * CHUNK + (i % CHUNK)) / DETAIL);
				const y = Math.floor((coord[1] * CHUNK + (Math.floor(i / CHUNK) % CHUNK)) / DETAIL);
				const z = Math.floor((coord[2] * CHUNK + Math.floor(i / (CHUNK * CHUNK))) / DETAIL);
				const at = x + sx * (y + sy * z);
				if (cells[at] === 0) cells[at] = LINK;
			}
		}
	}
	const seen = new Uint8Array(cells.length);
	const queue = new Int32Array(cells.length);
	const tally = new Map<number, number>();
	const pieces: { voxels: number; start: number }[] = [];
	let largest = 0;
	for (let start = 0; start < cells.length; start++) {
		if (cells[start] === 0 || seen[start] === 1) continue;
		let tail = 1;
		queue[0] = start;
		seen[start] = 1;
		for (let head = 0; head < tail; head++) {
			const i = queue[head];
			const x = i % sx;
			const y = Math.floor(i / sx) % sy;
			const z = Math.floor(i / (sx * sy));
			for (let nz = Math.max(0, z - 1); nz <= Math.min(sz - 1, z + 1); nz++) {
				for (let ny = Math.max(0, y - 1); ny <= Math.min(sy - 1, y + 1); ny++) {
					for (let nx = Math.max(0, x - 1); nx <= Math.min(sx - 1, x + 1); nx++) {
						const n = nx + sx * (ny + sy * nz);
						if (cells[n] === 0 || seen[n] === 1) continue;
						seen[n] = 1;
						queue[tail++] = n;
					}
				}
			}
		}
		largest = Math.max(largest, tail);
		if (tail >= FLOATING_MAX) continue;
		let voxels = 0;
		let first = -1;
		for (let k = 0; k < tail; k++) {
			const id = data[queue[k]];
			if (id === 0) continue;
			voxels++;
			if (first < 0) first = queue[k];
			tally.set(id, (tally.get(id) ?? 0) + 1);
		}
		if (first >= 0) pieces.push({ voxels, start: first });
	}
	// Весь мир — один маленький предмет: ему не от чего отрываться.
	if (largest < FLOATING_MAX) return { pieces: 0, voxels: 0, samples: [], materials: [] };
	return {
		pieces: pieces.length,
		voxels: pieces.reduce((sum, p) => sum + p.voxels, 0),
		samples: pieces
			.slice(0, 3)
			.map(({ start }) => [start % sx, Math.floor(start / sx) % sy, Math.floor(start / (sx * sy))]),
		materials: [...tally].sort((a, b) => b[1] - a[1]).map(([id]) => id),
	};
}

/** Стволы и зелень, стоящие прямо на воде: колонка, где над водой сразу растение. */
export function findFlooded(
	grid: TraceGrid,
	materials: readonly Material[],
): { columns: number; samples: Vec3[] } {
	const { sx, sy, sz } = grid;
	const water = materials.map((m) => m.kind === 'water');
	const plant = materials.map((m) => foliageWeight(m) > 0.5);
	let columns = 0;
	const samples: Vec3[] = [];
	for (let z = 0; z < sz; z++) {
		for (let x = 0; x < sx; x++) {
			for (let y = 0; y + 3 < sy; y++) {
				const here = grid.get(x, y, z);
				if (here === 0 || !water[here - 1]) continue;
				// Кувшинки и ряска — один-два слоя; куст или трава на воде выше.
				let height = 0;
				while (height < 3) {
					const above = grid.get(x, y + 1 + height, z);
					if (above === 0 || !plant[above - 1]) break;
					height++;
				}
				if (height < 3) continue;
				columns++;
				if (samples.length < 3) samples.push([x, y + 1, z]);
				break;
			}
		}
	}
	return { columns, samples };
}

export interface Framing {
	/** Доля кадра, занятая диорамой. */
	fill: number;
	/** Доля кадра, закрытая чем-то вплотную к камере. */
	blocked: number;
	/** Смещение центра масс кадра: −1..1 по горизонтали и вертикали (вверх — плюс). */
	shift: [number, number];
	inside: boolean;
}

/** Что видит камера автора: редкая сетка лучей через кадр карточки. */
export function measureFraming(
	grid: TraceGrid,
	camera: Pick<CameraConfig, 'position' | 'target'>,
): Framing {
	const { position: p, target: t } = camera;
	const distance = Math.hypot(t[0] - p[0], t[1] - p[1], t[2] - p[2]) || 1;
	const fx = (t[0] - p[0]) / distance;
	const fy = (t[1] - p[1]) / distance;
	const fz = (t[2] - p[2]) / distance;
	const flat = Math.hypot(fx, fz) || 1e-6;
	const rx = -fz / flat;
	const rz = fx / flat;
	const ux = -rz * fy;
	const uy = rz * fx - rx * fz;
	const uz = rx * fy;
	const hit = new GridHit();
	let hits = 0;
	let near = 0;
	let sumX = 0;
	let sumY = 0;
	for (let j = 0; j < RAYS_Y; j++) {
		for (let i = 0; i < RAYS_X; i++) {
			const u = ((i + 0.5) / RAYS_X) * 2 - 1;
			const v = 1 - ((j + 0.5) / RAYS_Y) * 2;
			const a = u * TAN * ASPECT;
			const b = v * TAN;
			const dx = fx + rx * a + ux * b;
			const dy = fy + uy * b;
			const dz = fz + rz * a + uz * b;
			if (!traceGrid(grid, p[0], p[1], p[2], dx, dy, dz, 1e5, PASS_NONE, hit)) continue;
			hits++;
			sumX += u;
			sumY += v;
			if (hit.t < distance * 0.15) near++;
		}
	}
	const total = RAYS_X * RAYS_Y;
	return {
		fill: hits / total,
		blocked: near / total,
		shift: hits === 0 ? [0, 0] : [sumX / hits, sumY / hits],
		inside: grid.get(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])) !== 0,
	};
}

const percent = (v: number): string => `${Math.round(v * 100)}%`;
const points = (list: readonly Vec3[]): string => list.map((p) => `[${p.join(', ')}]`).join(', ');

/** Замечания к композиции: то, что обычно видно только на скриншоте. */
export function lintWarnings(result: BakeResult, camera: CameraConfig): string[] {
	const warnings: string[] = [];
	if (result.stats.voxels === 0) return warnings;
	const grid = gridFromWorld(result.world);

	const floating = findFloating(grid, result.detail);
	if (floating.pieces > 0) {
		const colors = floating.materials
			.slice(0, 3)
			.map((id) => result.names[id - 1] ?? `#${id}`)
			.join(', ');
		warnings.push(
			`висят в воздухе ${floating.pieces} кусочков (${floating.voxels} вокс.: ${colors}), например ${points(floating.samples)}`,
		);
	}

	const flooded = findFlooded(grid, result.materials);
	if (flooded.columns > 0) {
		warnings.push(
			`растения стоят прямо на воде: ${flooded.columns} колонок, например ${points(flooded.samples)}`,
		);
	}

	const framing = measureFraming(grid, camera);
	if (framing.inside) warnings.push('камера внутри вокселей — отодвинь camera.position');
	else if (framing.fill === 0) warnings.push('камера смотрит мимо диорамы — проверь camera.target');
	else {
		if (framing.fill < 0.22) {
			warnings.push(`диорама занимает ${percent(framing.fill)} кадра — подведи камеру ближе`);
		}
		if (framing.blocked > 0.15) {
			warnings.push(`${percent(framing.blocked)} кадра закрыто чем-то вплотную к камере`);
		}
		const [x, y] = framing.shift;
		if (Math.abs(x) > 0.3) {
			warnings.push(`кадр перекошен ${x > 0 ? 'вправо' : 'влево'} — сдвинь camera.target`);
		}
		if (Math.abs(y) > 0.45) {
			warnings.push(`диорама прижата к ${y > 0 ? 'верху' : 'низу'} кадра — сдвинь camera.target`);
		}
	}
	return warnings;
}
