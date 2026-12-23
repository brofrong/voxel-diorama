import type { Material, Vec3 } from '../engine/types.ts';
import { CHUNK, DETAIL } from '../engine/voxel/constants.ts';
import {
	bounceDims,
	GLOW_GAIN,
	LIGHT_BITS,
	type LightVolume,
	quantize,
	volumeCells,
	volumeDims,
} from '../engine/voxel/light-volume.ts';
import { hexToRgb8, srgbToLinear } from '../engine/voxel/palette.ts';
import type { VoxelWorld } from '../engine/voxel/world.ts';
import { GridHit, type TraceGrid, traceGrid } from './grid.ts';

/** Сторона ячейки растёт с миром: карта света остаётся в пределах этого числа проб. */
const MAX_CELLS = 1_500_000;
const RAYS = 64;
const BOUNCES = 3;
/** Освещённость, ниже которой вклад лампы не виден. */
const CUTOFF = 0.01;
const MAX_REACH = 36;
/** Больше групп ламп не берём: светящиеся воксели объединяются крупнее. */
const MAX_EMITTERS = 1500;

export interface Emitter {
	/** Центр яркости группы. */
	x: number;
	y: number;
	z: number;
	/** Мощность (линейный RGB × светящаяся площадь). */
	r: number;
	g: number;
	b: number;
	reach: number;
	/** Точки для проверки видимости (по 3 числа): центры вокселей группы. */
	points: Float32Array;
}

export interface MaterialTable {
	/** 1 — непрозрачный. */
	opaque: Uint8Array;
	/** Линейный RGB × 256 материалов. */
	color: Float32Array;
	emissive: Float32Array;
}

export function materialTable(materials: readonly Material[]): MaterialTable {
	const opaque = new Uint8Array(256);
	const color = new Float32Array(256 * 3);
	const emissive = new Float32Array(256);
	materials.forEach((m, i) => {
		const id = i + 1;
		opaque[id] = m.kind === 'solid' ? 1 : 0;
		const rgb = hexToRgb8(m.color);
		for (let k = 0; k < 3; k++) color[id * 3 + k] = srgbToLinear(rgb[k] / 255);
		emissive[id] = m.emissive;
	});
	return { opaque, color, emissive };
}

export function chooseCell(size: Vec3): number {
	let cell = 2;
	while (volumeCells(volumeDims(size, cell)) > MAX_CELLS) cell++;
	return cell;
}

/** Равномерные направления по сфере (спираль Фибоначчи), по 3 числа. */
export function sphereDirections(n: number): Float32Array {
	const out = new Float32Array(n * 3);
	for (let i = 0; i < n; i++) {
		const y = 1 - (2 * (i + 0.5)) / n;
		const r = Math.sqrt(1 - y * y);
		const a = i * 2.399963229728653;
		out[i * 3] = r * Math.cos(a);
		out[i * 3 + 1] = y;
		out[i * 3 + 2] = r * Math.sin(a);
	}
	return out;
}

/** Собирает светящиеся воксели с открытой гранью в группы — по одной лампе на блок. */
export function collectEmitters(
	g: TraceGrid,
	m: MaterialTable,
	detail: VoxelWorld | null = null,
): Emitter[] {
	// Светящиеся воксели: центр (мировые координаты), материал, светящаяся площадь.
	const lamps: number[] = [];
	for (let z = 0, i = 0; z < g.sz; z++) {
		for (let y = 0; y < g.sy; y++) {
			for (let x = 0; x < g.sx; x++, i++) {
				const v = g.data[i];
				if (v === 0 || m.emissive[v] === 0) continue;
				let open = 0;
				if (m.opaque[g.get(x - 1, y, z)] === 0) open++;
				if (m.opaque[g.get(x + 1, y, z)] === 0) open++;
				if (m.opaque[g.get(x, y - 1, z)] === 0) open++;
				if (m.opaque[g.get(x, y + 1, z)] === 0) open++;
				if (m.opaque[g.get(x, y, z - 1)] === 0) open++;
				if (m.opaque[g.get(x, y, z + 1)] === 0) open++;
				// Средняя площадь проекции открытых граней (у отдельного куба — 1.5).
				if (open > 0) lamps.push(x + 0.5, y + 0.5, z + 0.5, v, open / 4);
			}
		}
	}
	for (const { coord, data } of detail?.chunks.values() ?? []) {
		for (let i = 0; i < data.length; i++) {
			const v = data[i];
			if (v === 0 || m.emissive[v] === 0) continue;
			const x = coord[0] * CHUNK + (i % CHUNK) + 0.5;
			const y = coord[1] * CHUNK + (Math.floor(i / CHUNK) % CHUNK) + 0.5;
			const z = coord[2] * CHUNK + Math.floor(i / (CHUNK * CHUNK)) + 0.5;
			// Мелкие лампы сидят кучкой: в среднем открыта половина граней.
			lamps.push(x / DETAIL, y / DETAIL, z / DETAIL, v, 0.75 / (DETAIL * DETAIL));
		}
	}

	for (let block = 2; ; block *= 2) {
		const groups = new Map<number, number[]>();
		const bx = Math.ceil(g.sx / block) + 1;
		const by = Math.ceil(g.sy / block) + 1;
		for (let i = 0; i < lamps.length; i += 5) {
			const key =
				Math.floor(lamps[i] / block) +
				bx * (Math.floor(lamps[i + 1] / block) + by * Math.floor(lamps[i + 2] / block));
			const list = groups.get(key);
			if (list) list.push(i);
			else groups.set(key, [i]);
		}
		if (groups.size > MAX_EMITTERS && block < 32) continue;
		const out: Emitter[] = [];
		for (const list of groups.values()) {
			const e = { x: 0, y: 0, z: 0, r: 0, g: 0, b: 0 };
			const n = list.length;
			for (const i of list) {
				const v = lamps[i + 3];
				const power = m.emissive[v] * GLOW_GAIN * lamps[i + 4];
				e.x += lamps[i] / n;
				e.y += lamps[i + 1] / n;
				e.z += lamps[i + 2] / n;
				e.r += m.color[v * 3] * power;
				e.g += m.color[v * 3 + 1] * power;
				e.b += m.color[v * 3 + 2] * power;
			}
			const count = Math.min(n, 4);
			const points = new Float32Array(count * 3);
			for (let k = 0; k < count; k++) {
				const at = list[Math.floor(((k + 0.5) * n) / count)];
				for (let j = 0; j < 3; j++) points[k * 3 + j] = lamps[at + j];
			}
			const peak = Math.max(e.r, e.g, e.b);
			out.push({ ...e, reach: Math.min(MAX_REACH, Math.sqrt(peak / CUTOFF)), points });
		}
		return out;
	}
}

/** Доля света, дошедшего от точки до цели: твёрдое — 0, каждая вода/стекло — ослабляет. */
export function visibility(
	g: TraceGrid,
	m: MaterialTable,
	ox: number,
	oy: number,
	oz: number,
	tx: number,
	ty: number,
	tz: number,
	/** Последние столько вокселей перед целью не проверяются (сама лампа). */
	margin: number,
	hit: GridHit,
): number {
	let dx = tx - ox;
	let dy = ty - oy;
	let dz = tz - oz;
	const distance = Math.hypot(dx, dy, dz);
	if (distance <= margin) return 1;
	dx /= distance;
	dy /= distance;
	dz /= distance;
	let light = 1;
	let start = 0;
	let pass = 0;
	const limit = distance - margin;
	for (let i = 0; i < 6; i++) {
		const found = traceGrid(
			g,
			ox + dx * start,
			oy + dy * start,
			oz + dz * start,
			dx,
			dy,
			dz,
			limit - start,
			pass,
			hit,
		);
		if (!found) return light;
		if (m.opaque[hit.material] === 1) return 0;
		light *= 0.75;
		pass = hit.material;
		start += hit.t + 1e-4;
		if (start >= limit) return light;
	}
	return light;
}

/** Печёт карту света мира. Детерминированно: ни случайности, ни зависимости от машины. */
export function bakeLight(
	g: TraceGrid,
	materials: readonly Material[],
	detail: VoxelWorld | null = null,
): LightVolume {
	const m = materialTable(materials);
	const size: Vec3 = [g.sx, g.sy, g.sz];
	const cell = chooseCell(size);
	const dims = volumeDims(size, cell);
	const [nx, ny, nz] = dims;
	const total = volumeCells(dims);
	const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k);

	// 1. Где считать: 0 — ячейка внутри твёрдого, 1 — пустота вдали от поверхностей, 2 — у поверхности.
	const kind = new Uint8Array(total);
	const probe = new Float32Array(total * 3);
	for (let k = 0; k < nz; k++) {
		for (let j = 0; j < ny; j++) {
			for (let i = 0; i < nx; i++) {
				const c = at(i, j, k);
				let open = 0;
				let solid = 0;
				let mx = 0;
				let my = 0;
				let mz = 0;
				for (let z = k * cell; z < (k + 1) * cell && z < g.sz; z++)
					for (let y = j * cell; y < (j + 1) * cell && y < g.sy; y++)
						for (let x = i * cell; x < (i + 1) * cell && x < g.sx; x++) {
							if (m.opaque[g.data[x + g.sx * (y + g.sy * z)]] === 1) solid++;
							else {
								open++;
								mx += x + 0.5;
								my += y + 0.5;
								mz += z + 0.5;
							}
						}
				if (open === 0) continue;
				kind[c] = solid > 0 ? 2 : 1;
				mx /= open;
				my /= open;
				mz /= open;
				// Проба — в центре открытого вокселя, ближайшего к середине пустоты.
				let best = Infinity;
				for (let z = k * cell; z < (k + 1) * cell && z < g.sz; z++)
					for (let y = j * cell; y < (j + 1) * cell && y < g.sy; y++)
						for (let x = i * cell; x < (i + 1) * cell && x < g.sx; x++) {
							if (m.opaque[g.data[x + g.sx * (y + g.sy * z)]] === 1) continue;
							const d = (x + 0.5 - mx) ** 2 + (y + 0.5 - my) ** 2 + (z + 0.5 - mz) ** 2;
							if (d < best - 1e-9) {
								best = d;
								probe[c * 3] = x + 0.5;
								probe[c * 3 + 1] = y + 0.5;
								probe[c * 3 + 2] = z + 0.5;
							}
						}
			}
		}
	}
	// Соседи твёрдых ячеек — тоже «у поверхности»: по ним интерполируется свет на гранях.
	const near: number[] = [];
	for (let k = 0; k < nz; k++)
		for (let j = 0; j < ny; j++)
			for (let i = 0; i < nx; i++) {
				const c = at(i, j, k);
				if (kind[c] === 0) continue;
				let touch = kind[c] === 2;
				if (i > 0 && kind[c - 1] !== 1) touch = true;
				else if (i < nx - 1 && kind[c + 1] !== 1) touch = true;
				else if (j > 0 && kind[c - nx] !== 1) touch = true;
				else if (j < ny - 1 && kind[c + nx] !== 1) touch = true;
				else if (k > 0 && kind[c - nx * ny] !== 1) touch = true;
				else if (k < nz - 1 && kind[c + nx * ny] !== 1) touch = true;
				// Вдали от поверхностей свет меняется медленно — хватает каждой второй пробы.
				if (touch || (i % 2 === 0 && j % 2 === 0 && k % 2 === 0)) near.push(c);
			}
	const probes = Int32Array.from(near);
	const count = probes.length;
	const slot = new Int32Array(total).fill(-1);
	for (let p = 0; p < count; p++) slot[probes[p]] = p;

	// 2. Небо: куда уходят лучи и во что попадают (попадания нужны для отражений).
	const dirs = sphereDirections(RAYS);
	const sky = new Float32Array(count);
	const hitCell = new Int32Array(count * RAYS).fill(-1);
	const hitMaterial = new Uint8Array(count * RAYS);
	const hit = new GridHit();
	let upTotal = 0;
	let downTotal = 0;
	for (let r = 0; r < RAYS; r++) {
		const dy = dirs[r * 3 + 1];
		if (dy > 0) upTotal += 0.25 + dy;
		else downTotal += 1;
	}
	for (let p = 0; p < count; p++) {
		const c = probes[p];
		const ox = probe[c * 3];
		const oy = probe[c * 3 + 1];
		const oz = probe[c * 3 + 2];
		let up = 0;
		let down = 0;
		for (let r = 0; r < RAYS; r++) {
			const dx = dirs[r * 3];
			const dy = dirs[r * 3 + 1];
			const dz = dirs[r * 3 + 2];
			let start = 0;
			let pass = g.data[Math.floor(ox) + g.sx * (Math.floor(oy) + g.sy * Math.floor(oz))] as number;
			let through = 1;
			for (let k = 0; k < 4; k++) {
				const found = traceGrid(
					g,
					ox + dx * start,
					oy + dy * start,
					oz + dz * start,
					dx,
					dy,
					dz,
					1e9,
					pass,
					hit,
				);
				if (!found) {
					if (dy > 0) up += (0.25 + dy) * through;
					else down += through;
					break;
				}
				if (m.opaque[hit.material] === 0) {
					through *= 0.8;
					pass = hit.material;
					start += hit.t + 1e-4;
					continue;
				}
				// Ячейка воздуха перед гранью: из неё берётся свет, упавший на поверхность.
				const hx = hit.x + (hit.axis === 0 ? hit.sign : 0);
				const hy = hit.y + (hit.axis === 1 ? hit.sign : 0);
				const hz = hit.z + (hit.axis === 2 ? hit.sign : 0);
				if (hx >= 0 && hy >= 0 && hz >= 0 && hx < g.sx && hy < g.sy && hz < g.sz) {
					const cellIndex = at(Math.floor(hx / cell), Math.floor(hy / cell), Math.floor(hz / cell));
					hitCell[p * RAYS + r] = slot[cellIndex];
				}
				hitMaterial[p * RAYS + r] = hit.material;
				break;
			}
		}
		// Низ парящего острова неба над собой не видит, но светлеет от горизонта вокруг.
		sky[p] = Math.min(1, Math.max((up / upTotal) * 1.12, (down / downTotal) * 0.6));
	}

	// 3. Светящиеся воксели: каждая лампа раздаёт свет пробам в радиусе, с проверкой видимости.
	const glow = new Float32Array(count * 3);
	const flow = new Float32Array(count * 3);
	const weight = new Float32Array(count);
	for (const e of collectEmitters(g, m, detail)) {
		const i0 = Math.max(0, Math.floor((e.x - e.reach) / cell));
		const i1 = Math.min(nx - 1, Math.floor((e.x + e.reach) / cell));
		const j0 = Math.max(0, Math.floor((e.y - e.reach) / cell));
		const j1 = Math.min(ny - 1, Math.floor((e.y + e.reach) / cell));
		const k0 = Math.max(0, Math.floor((e.z - e.reach) / cell));
		const k1 = Math.min(nz - 1, Math.floor((e.z + e.reach) / cell));
		const n = e.points.length / 3;
		const peak = Math.max(e.r, e.g, e.b);
		const luma = e.r * 0.3 + e.g * 0.6 + e.b * 0.1;
		for (let k = k0; k <= k1; k++) {
			for (let j = j0; j <= j1; j++) {
				for (let i = i0; i <= i1; i++) {
					const c = at(i, j, k);
					const p = slot[c];
					if (p < 0) continue;
					const ox = probe[c * 3];
					const oy = probe[c * 3 + 1];
					const oz = probe[c * 3 + 2];
					const dx = e.x - ox;
					const dy = e.y - oy;
					const dz = e.z - oz;
					const d2 = dx * dx + dy * dy + dz * dz;
					const edge = 1 - d2 / (e.reach * e.reach);
					if (edge <= 0) continue;
					if ((peak * edge * edge) / (d2 + 1) < CUTOFF * 0.25) continue;
					// Мягкая тень от нескольких точек лампы заметна только вблизи.
					const samples = d2 > 100 ? 1 : n;
					let seen = 0;
					for (let q = 0; q < samples; q++) {
						seen += visibility(
							g,
							m,
							ox,
							oy,
							oz,
							e.points[q * 3],
							e.points[q * 3 + 1],
							e.points[q * 3 + 2],
							0.9,
							hit,
						);
					}
					if (seen === 0) continue;
					const f = ((seen / samples) * edge * edge) / (d2 + 1);
					glow[p * 3] += e.r * f;
					glow[p * 3 + 1] += e.g * f;
					glow[p * 3 + 2] += e.b * f;
					const w = luma * f;
					const len = Math.sqrt(d2) + 1e-6;
					flow[p * 3] += (dx / len) * w;
					flow[p * 3 + 1] += (dy / len) * w;
					flow[p * 3 + 2] += (dz / len) * w;
					weight[p] += w;
				}
			}
		}
	}

	// 4. Отражения: свет, упавший на поверхности, окрашивается ими и летит дальше.
	const bounce = new Float32Array(count * 3);
	let inGlow = glow.slice();
	let inBounce: Float32Array = new Float32Array(count * 3);
	for (let step = 0; step < BOUNCES; step++) {
		const outGlow = new Float32Array(count * 3);
		const outBounce = new Float32Array(count * 3);
		for (let p = 0; p < count; p++) {
			for (let r = 0; r < RAYS; r++) {
				const q = hitCell[p * RAYS + r];
				if (q < 0) continue;
				const v = hitMaterial[p * RAYS + r];
				const skyLight = step === 0 ? sky[q] : 0;
				for (let k = 0; k < 3; k++) {
					const albedo = m.color[v * 3 + k] * 0.85;
					// Поток через пробу → освещённость грани: в среднем четверть.
					outGlow[p * 3 + k] += albedo * inGlow[q * 3 + k];
					outBounce[p * 3 + k] += albedo * (skyLight + inBounce[q * 3 + k]);
				}
			}
			for (let k = 0; k < 3; k++) {
				outGlow[p * 3 + k] /= RAYS;
				outBounce[p * 3 + k] /= RAYS;
				glow[p * 3 + k] += outGlow[p * 3 + k];
				bounce[p * 3 + k] += outBounce[p * 3 + k];
			}
		}
		inGlow = outGlow;
		inBounce = outBounce;
	}

	// 5. В полную сетку; пустоты (твёрдое, пропущенный воздух) заполняются средним соседей.
	const channels = 10;
	const full = new Float32Array(total * channels);
	const filled = new Uint8Array(total);
	for (let p = 0; p < count; p++) {
		const o = probes[p] * channels;
		filled[probes[p]] = 1;
		full[o] = sky[p];
		for (let k = 0; k < 3; k++) {
			full[o + 1 + k] = glow[p * 3 + k];
			full[o + 4 + k] = bounce[p * 3 + k];
			full[o + 7 + k] = weight[p] > 0 ? flow[p * 3 + k] / weight[p] : 0;
		}
	}
	for (let pass = 0; pass < 2; pass++) {
		const added: number[] = [];
		for (let k = 0; k < nz; k++) {
			for (let j = 0; j < ny; j++) {
				for (let i = 0; i < nx; i++) {
					const c = at(i, j, k);
					if (filled[c] !== 0) continue;
					const o = c * channels;
					let n = 0;
					for (let dz = -1; dz <= 1; dz++)
						for (let dy = -1; dy <= 1; dy++)
							for (let dx = -1; dx <= 1; dx++) {
								const [a, b, d] = [i + dx, j + dy, k + dz];
								if (a < 0 || b < 0 || d < 0 || a >= nx || b >= ny || d >= nz) continue;
								const s = at(a, b, d);
								if (filled[s] !== 1) continue;
								n++;
								for (let q = 0; q < channels; q++) full[o + q] += full[s * channels + q];
							}
					if (n === 0) continue;
					for (let q = 0; q < channels; q++) full[o + q] /= n;
					added.push(c);
					filled[c] = 2;
				}
			}
		}
		for (const c of added) filled[c] = 1;
	}

	// 6. Отражённый свет меняется плавно — его сетка вдвое реже (и файл заметно меньше).
	const half = bounceDims(dims);
	const [hx, hy, hz] = half;
	const soft = new Float32Array(volumeCells(half) * 3);
	const softWeight = new Float32Array(volumeCells(half));
	for (let k = 0; k < nz; k++) {
		for (let j = 0; j < ny; j++) {
			for (let i = 0; i < nx; i++) {
				const c = at(i, j, k);
				if (filled[c] === 0) continue;
				const h = (i >> 1) + hx * ((j >> 1) + hy * (k >> 1));
				// Настоящие пробы важнее заполненных соседями.
				const w = slot[c] >= 0 ? 1 : 0.05;
				softWeight[h] += w;
				for (let q = 0; q < 3; q++) soft[h * 3 + q] += full[c * channels + 4 + q] * w;
			}
		}
	}

	// 7. Упаковка. Корень — чтобы в темноте не было ступенек.
	let glowScale = 0;
	for (let c = 0; c < total; c++) {
		const o = c * channels;
		glowScale = Math.max(glowScale, full[o + 1], full[o + 2], full[o + 3]);
	}
	// Редкие пики у самой лампы не должны съедать точность всей карты.
	glowScale = Math.min(glowScale, 24);
	const volume: LightVolume = {
		cell,
		dims,
		glowScale,
		glow: new Uint8Array(total * 4),
		flow: new Uint8Array(total * 4),
		bounce: new Uint8Array(hx * hy * hz * 4),
	};
	for (let c = 0; c < total; c++) {
		const o = c * channels;
		// Там, где ламп почти не видно, направление не важно, а ноль сжимается в ничто.
		const lit = Math.max(full[o + 1], full[o + 2], full[o + 3]) > CUTOFF;
		for (let k = 0; k < 3; k++) {
			volume.glow[c * 4 + k] =
				glowScale > 0 ? quantize(Math.sqrt(full[o + 1 + k] / glowScale), LIGHT_BITS.glow) : 0;
			volume.flow[c * 4 + k] = quantize(lit ? full[o + 7 + k] * 0.5 + 0.5 : 0.5, LIGHT_BITS.flow);
		}
		volume.glow[c * 4 + 3] = quantize(full[o], LIGHT_BITS.sky);
		volume.flow[c * 4 + 3] = 255;
	}
	for (let h = 0; h < softWeight.length; h++) {
		const w = softWeight[h];
		for (let k = 0; k < 3; k++) {
			volume.bounce[h * 4 + k] =
				w > 0 ? quantize(Math.sqrt(soft[h * 3 + k] / w), LIGHT_BITS.bounce) : 0;
		}
		volume.bounce[h * 4 + 3] = 255;
	}
	return volume;
}
