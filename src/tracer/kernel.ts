import { KIND_GLASS, KIND_SOLID, KIND_WATER } from '../engine/voxel/constants.ts';
import type { Film } from './film.ts';
import { GridHit, traceGrid } from './grid.ts';
import { type LiveProps, LiveScene } from './live.ts';
import { hash } from './noise.ts';
import { EMITTER_CELL, type TraceScene } from './scene.ts';
import { skyColor } from './sky.ts';
import { surfaceColor } from './surface.ts';

const PI = Math.PI;
const TAU = PI * 2;
/** Поглощение воды на воксель глубины: в один воксель видно дно, в шесть — уже нет. */
const WATER_DENSITY = 0.34;
/** Угловой радиус солнца, радианы: чуть больше настоящего — край тени мягкий. */
const SUN_RADIUS = 0.013;
const MAX_LIGHT = 24;
const ICE = [0.624, 0.791, 0.913];

/** Дополнительные размерности последовательности: у каждой пары свой порядок и сдвиг. */
const DIM = {
	pixel: 0,
	lens: 1,
	sun: 2,
	bounce: 3,
	bounceSun: 4,
	lamp: 5,
	lamp2: 7,
	air: 9,
	path: 10,
};

const smoothstep = (a: number, b: number, x: number): number => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/**
 * Трассировщик одного потока. Луч из камеры → первая поверхность; её свет: солнце с мягкой
 * тенью, лампы (светящиеся воксели и точечные источники) с тенью и один настоящий отскок, дальше
 * которого свет берётся из запечённой карты. Поля вместо локальных объектов — чтобы не мусорить.
 */
export class Tracer {
	private readonly hit = new GridHit();
	private readonly probe = new GridHit();
	private readonly s: LiveScene;

	// Ближайшая поверхность последнего луча.
	private t = 0;
	private nx = 0;
	private ny = 0;
	private nz = 0;
	private material = 0;
	private vx = 0;
	private vy = 0;
	private vz = 0;
	private onWorld = false;
	/** Луч попал в сетку мира (не в деталь и не в сущность). */
	private inWorldGrid = false;

	private readonly rgb = new Float64Array(3);
	/** Освещённость, которую насчитал `shade`. */
	private readonly light = new Float64Array(3);
	private readonly volume = new Float64Array(3);
	private volumeSky = 1;

	private pixelSeed = 0;
	private sample = 0;
	private samples = 1;
	private u = 0;
	private v = 0;

	constructor(scene: TraceScene) {
		this.s = new LiveScene(scene);
	}

	/** Пара равномерных чисел: решётка R2, для каждой размерности свой сдвиг и порядок. */
	private next(dim: number): void {
		const mask = this.samples - 1;
		const step = hash(this.pixelSeed + dim * 977 + 11) * 4294967295;
		const i = (Math.imul(this.sample, (step >>> 0) | 1) + dim * 7) & mask;
		const u = hash(this.pixelSeed + dim * 131 + 3) + i * 0.7548776662466927;
		const v = hash(this.pixelSeed + dim * 257 + 5) + i * 0.5698402909980532;
		this.u = u - Math.floor(u);
		this.v = v - Math.floor(v);
	}

	// ─── Пересечения ────────────────────────────────────────────────────────────────────────

	/** Предметы одного дерева. `shadow` — хватит любого непрозрачного попадания. */
	private props(
		set: LiveProps,
		ox: number,
		oy: number,
		oz: number,
		dx: number,
		dy: number,
		dz: number,
		shadow: boolean,
	): boolean {
		const { nodes, order, grid, matrix, material } = set;
		// Пустое дерево обходить нельзя: у его корня нет ни детей, ни предметов.
		if (order.length === 0) return false;
		const kind = this.s.materials.kind;
		const ix = dx === 0 ? 1e30 : 1 / dx;
		const iy = dy === 0 ? 1e30 : 1 / dy;
		const iz = dz === 0 ? 1e30 : 1 / dz;
		const stack = STACK;
		let depth = 0;
		let node = 0;
		let found = false;
		for (;;) {
			const o = node * 8;
			let a = (nodes[o] - ox) * ix;
			let b = (nodes[o + 3] - ox) * ix;
			let near = a < b ? a : b;
			let far = a < b ? b : a;
			a = (nodes[o + 1] - oy) * iy;
			b = (nodes[o + 4] - oy) * iy;
			if (a > b) {
				const c = a;
				a = b;
				b = c;
			}
			if (a > near) near = a;
			if (b < far) far = b;
			a = (nodes[o + 2] - oz) * iz;
			b = (nodes[o + 5] - oz) * iz;
			if (a > b) {
				const c = a;
				a = b;
				b = c;
			}
			if (a > near) near = a;
			if (b < far) far = b;
			if (far >= near && far >= 0 && near < this.t) {
				const n = nodes[o + 7];
				const first = nodes[o + 6];
				if (n === 0) {
					stack[depth++] = first + 1;
					node = first;
					continue;
				}
				for (let i = 0; i < n; i++) {
					const p = order[first + i];
					const m = p * 12;
					if (grid[p] < 0) {
						if (this.box(matrix, m, ox, oy, oz, ix, iy, iz)) {
							if (shadow) return true;
							found = true;
							this.material = material[p];
							this.onWorld = false;
							this.inWorldGrid = false;
						}
						continue;
					}
					const g = this.s.grids[grid[p]];
					const gx = matrix[m] * ox + matrix[m + 1] * oy + matrix[m + 2] * oz + matrix[m + 3];
					const gy = matrix[m + 4] * ox + matrix[m + 5] * oy + matrix[m + 6] * oz + matrix[m + 7];
					const gz = matrix[m + 8] * ox + matrix[m + 9] * oy + matrix[m + 10] * oz + matrix[m + 11];
					const ax = matrix[m] * dx + matrix[m + 1] * dy + matrix[m + 2] * dz;
					const ay = matrix[m + 4] * dx + matrix[m + 5] * dy + matrix[m + 6] * dz;
					const az = matrix[m + 8] * dx + matrix[m + 9] * dy + matrix[m + 10] * dz;
					const h = this.hit;
					let start = 0;
					let pass = 0;
					for (let k = 0; k < 4; k++) {
						if (
							!traceGrid(
								g,
								gx + ax * start,
								gy + ay * start,
								gz + az * start,
								ax,
								ay,
								az,
								this.t - start,
								pass,
								h,
							)
						)
							break;
						const id = material[p] + h.material;
						if (shadow) {
							// Стекло фонаря тени не даёт — ищем за ним твёрдое.
							if (kind[id] === KIND_SOLID) return true;
							start += h.t + 1e-4;
							pass = h.material;
							continue;
						}
						found = true;
						this.t = start + h.t;
						this.material = id;
						this.vx = h.x;
						this.vy = h.y;
						this.vz = h.z;
						this.onWorld = set.world[p] === 1;
						this.inWorldGrid = false;
						// Нормаль модели → мир: строка матрицы × масштаб.
						const row = m + (h.axis < 0 ? 1 : h.axis) * 4;
						const len = Math.hypot(matrix[row], matrix[row + 1], matrix[row + 2]);
						const sign = (h.sign === 0 ? 1 : h.sign) / len;
						this.nx = matrix[row] * sign;
						this.ny = matrix[row + 1] * sign;
						this.nz = matrix[row + 2] * sign;
						break;
					}
				}
			}
			if (depth === 0) return found;
			node = stack[--depth];
		}
	}

	private box(
		m: Float32Array,
		at: number,
		ox: number,
		oy: number,
		oz: number,
		ix: number,
		iy: number,
		iz: number,
	): boolean {
		const x0 = (m[at] - ox) * ix;
		const x1 = (m[at + 3] - ox) * ix;
		const y0 = (m[at + 1] - oy) * iy;
		const y1 = (m[at + 4] - oy) * iy;
		const z0 = (m[at + 2] - oz) * iz;
		const z1 = (m[at + 5] - oz) * iz;
		const nx = x0 < x1 ? x0 : x1;
		const ny = y0 < y1 ? y0 : y1;
		const nz = z0 < z1 ? z0 : z1;
		const near = nx > ny ? (nx > nz ? nx : nz) : ny > nz ? ny : nz;
		// Изнутри куба его не видно — так луч проходит сквозь полупрозрачную частицу.
		if (near <= 1e-5 || near >= this.t) return false;
		if (near > (x0 > x1 ? x0 : x1) || near > (y0 > y1 ? y0 : y1) || near > (z0 > z1 ? z0 : z1))
			return false;
		this.t = near;
		this.nx = near === nx ? (ix > 0 ? -1 : 1) : 0;
		this.ny = this.nx === 0 && near === ny ? (iy > 0 ? -1 : 1) : 0;
		this.nz = this.nx === 0 && this.ny === 0 ? (iz > 0 ? -1 : 1) : 0;
		return true;
	}

	/** Ближайшая поверхность. `pass` — материал мира, внутри которого идёт луч. */
	private intersect(
		ox: number,
		oy: number,
		oz: number,
		dx: number,
		dy: number,
		dz: number,
		tMax: number,
		pass: number,
		everything: boolean,
	): boolean {
		this.t = tMax;
		let found = false;
		const h = this.hit;
		if (traceGrid(this.s.world, ox, oy, oz, dx, dy, dz, tMax, pass, h)) {
			found = true;
			this.t = h.t;
			this.material = h.material;
			this.vx = h.x;
			this.vy = h.y;
			this.vz = h.z;
			this.onWorld = true;
			this.inWorldGrid = true;
			const axis = h.axis < 0 ? 1 : h.axis;
			const sign = h.sign === 0 ? 1 : h.sign;
			this.nx = axis === 0 ? sign : 0;
			this.ny = axis === 1 ? sign : 0;
			this.nz = axis === 2 ? sign : 0;
		}
		if (this.props(this.s.solids, ox, oy, oz, dx, dy, dz, false)) found = true;
		if (everything && this.props(this.s.extras, ox, oy, oz, dx, dy, dz, false)) found = true;
		return found;
	}

	/** Доля света, прошедшего по отрезку: твёрдое — 0, вода и стекло ослабляют. */
	private clear(
		ox: number,
		oy: number,
		oz: number,
		dx: number,
		dy: number,
		dz: number,
		distance: number,
		pass: number,
	): number {
		const kind = this.s.materials.kind;
		const h = this.probe;
		let start = 0;
		let light = 1;
		let inside = pass;
		for (let i = 0; i < 6; i++) {
			if (
				!traceGrid(
					this.s.world,
					ox + dx * start,
					oy + dy * start,
					oz + dz * start,
					dx,
					dy,
					dz,
					distance - start,
					inside,
					h,
				)
			)
				break;
			if (kind[h.material] === KIND_SOLID) return 0;
			light *= 0.8;
			inside = h.material;
			start += h.t + 1e-4;
		}
		this.t = distance;
		return this.props(this.s.solids, ox, oy, oz, dx, dy, dz, true) ? 0 : light;
	}

	/** Сколько вокселей луч идёт внутри материала, начиная с точки у самой границы. */
	private span(
		ox: number,
		oy: number,
		oz: number,
		dx: number,
		dy: number,
		dz: number,
		material: number,
		limit: number,
	): number {
		const g = this.s.world;
		let x = Math.floor(ox);
		let y = Math.floor(oy);
		let z = Math.floor(oz);
		const sx = dx > 0 ? 1 : -1;
		const sy = dy > 0 ? 1 : -1;
		const sz = dz > 0 ? 1 : -1;
		const ax = dx === 0 ? 1e30 : Math.abs(1 / dx);
		const ay = dy === 0 ? 1e30 : Math.abs(1 / dy);
		const az = dz === 0 ? 1e30 : Math.abs(1 / dz);
		let tx = dx === 0 ? 1e30 : (dx > 0 ? x + 1 - ox : ox - x) * ax;
		let ty = dy === 0 ? 1e30 : (dy > 0 ? y + 1 - oy : oy - y) * ay;
		let tz = dz === 0 ? 1e30 : (dz > 0 ? z + 1 - oz : oz - z) * az;
		for (let i = 0; i < 48; i++) {
			let t: number;
			if (tx < ty && tx < tz) {
				t = tx;
				x += sx;
				tx += ax;
			} else if (ty < tz) {
				t = ty;
				y += sy;
				ty += ay;
			} else {
				t = tz;
				z += sz;
				tz += az;
			}
			if (t >= limit) return limit;
			if (g.get(x, y, z) !== material) return t;
		}
		return limit;
	}

	// ─── Свет ───────────────────────────────────────────────────────────────────────────────

	/** Запечённый свет в точке — зеркало VolumeLight.at; результат в `volume` и `volumeSky`. */
	private sampleVolume(
		x: number,
		y: number,
		z: number,
		nx: number,
		ny: number,
		nz: number,
		lamps: boolean,
	): void {
		const s = this.s;
		const { light } = s;
		const dx = light.nx;
		const dy = light.ny;
		const dz = light.nz;
		const { cell } = light;
		const px = x + nx * cell * 0.5;
		const py = y + ny * cell * 0.5;
		const pz = z + nz * cell * 0.5;
		const ex = dx * cell;
		const ey = dy * cell;
		const ez = dz * cell;
		const outX = px < 0 ? -px : px > ex ? px - ex : 0;
		const outY = py < 0 ? -py : py > ey ? py - ey : 0;
		const outZ = pz < 0 ? -pz : pz > ez ? pz - ez : 0;
		const out = this.volume;
		const up = ny * 0.5 + 0.5;
		const outside = outX + outY + outZ;
		if (outside >= 12) {
			for (let k = 0; k < 3; k++) out[k] = s.hemiGround[k] + (s.hemiSky[k] - s.hemiGround[k]) * up;
			this.volumeSky = 1;
			return;
		}
		const inside = outside === 0 ? 1 : smoothstep(12, 1, outside);
		fetch3(light.glow, dx, dy, dz, px / cell, py / cell, pz / cell, TEXEL);
		const sky = 1 + (TEXEL[3] - 1) * inside;
		this.volumeSky = sky;
		let facing = 0;
		if (lamps && light.glowScale > 0) {
			fetch3(light.flow, dx, dy, dz, px / cell, py / cell, pz / cell, FLOW);
			const fx = FLOW[0] * 2 - 1;
			const fy = FLOW[1] * 2 - 1;
			const fz = FLOW[2] * 2 - 1;
			const length = Math.sqrt(fx * fx + fy * fy + fz * fz);
			const focus = Math.min(1, length);
			const cos = (nx * fx + ny * fy + nz * fz) / Math.max(length, 1e-3);
			facing = 0.3 + (Math.max(0, cos * 0.8 + 0.2) - 0.3) * focus;
			facing *= light.glowScale * inside * s.emissiveScale;
		}
		const g0 = TEXEL[0];
		const g1 = TEXEL[1];
		const g2 = TEXEL[2];
		// Сетка отражённого света вдвое реже (bounceDims).
		const hx = Math.ceil(dx / 2);
		const hy = Math.ceil(dy / 2);
		const hz = Math.ceil(dz / 2);
		fetch3(light.bounce, hx, hy, hz, px / cell / 2, py / cell / 2, pz / cell / 2, FLOW);
		for (let k = 0; k < 3; k++) {
			const g = k === 0 ? g0 : k === 1 ? g1 : g2;
			out[k] =
				(s.hemiGround[k] + (s.hemiSky[k] - s.hemiGround[k]) * up) * sky +
				g * g * facing +
				FLOW[k] * FLOW[k] * inside * s.bounce[k];
		}
	}

	/** Солнце (или луна): мягкая тень от диска. */
	private sunlight(
		x: number,
		y: number,
		z: number,
		nx: number,
		ny: number,
		nz: number,
		dim: number,
		pass: number,
	): number {
		const sx = this.s.sunDirection[0];
		const sy = this.s.sunDirection[1];
		const sz = this.s.sunDirection[2];
		const cos = nx * sx + ny * sy + nz * sz;
		if (cos <= 0 || this.s.sun[1] <= 0) return 0;
		this.next(dim);
		const r = Math.sqrt(this.u) * SUN_RADIUS;
		const a = this.v * TAU;
		// Базис вокруг солнца: оно никогда не смотрит строго вдоль z.
		const inv = 1 / Math.hypot(sx, sy);
		const tx = -sy * inv;
		const ty = sx * inv;
		const c = Math.cos(a) * r;
		const e = Math.sin(a) * r;
		const dx = sx + tx * c - sz * ty * e;
		const dy = sy + ty * c + sz * tx * e;
		const dz = sz + (sx * ty - sy * tx) * e;
		return cos * this.clear(x, y, z, dx, dy, dz, 1e6, pass);
	}

	/** Свет светящихся вокселей: из ближайших ламп выбирается одна — по её вкладу. */
	private lamps(
		x: number,
		y: number,
		z: number,
		nx: number,
		ny: number,
		nz: number,
		dim: number,
		/** Доля в общей сумме: свет ламп считается несколькими попытками. */
		share: number,
	): void {
		const s = this.s;
		if (s.emissiveScale <= 0) return;
		const bx = Math.ceil(s.sizeX / EMITTER_CELL);
		const by = Math.ceil(s.sizeY / EMITTER_CELL);
		const bz = Math.ceil(s.sizeZ / EMITTER_CELL);
		const i = Math.floor((x + nx * 0.01) / EMITTER_CELL);
		const j = Math.floor((y + ny * 0.01) / EMITTER_CELL);
		const k = Math.floor((z + nz * 0.01) / EMITTER_CELL);
		if (i < 0 || j < 0 || k < 0 || i >= bx || j >= by || k >= bz) return;
		const cell = i + bx * (j + by * k);
		const from = s.emitterStart[cell];
		const count = s.emitterStart[cell + 1] - from;
		if (count === 0) return;
		const e = s.emitters;
		const tries = count < 12 ? count : 12;
		this.next(dim);
		let total = 0;
		let chosen = -1;
		let weight = 0;
		let pick = this.v;
		const stride = count / tries;
		for (let q = 0; q < tries; q++) {
			// При малом числе ламп перебираем все, иначе — по одной из каждой доли списка.
			const at = s.emitterList[from + Math.min(count - 1, Math.floor((q + this.u) * stride))] * 9;
			const dx = e[at] - x;
			const dy = e[at + 1] - y;
			const dz = e[at + 2] - z;
			const d2 = dx * dx + dy * dy + dz * dz;
			const edge = 1 - d2 / (e[at + 6] * e[at + 6]);
			if (edge <= 0) continue;
			const cos = (dx * nx + dy * ny + dz * nz) / Math.sqrt(d2 + 1e-6);
			// Лампа — не точка: у самой поверхности она светит и чуть «из-за» плоскости.
			const facing = Math.max(0, cos + 0.6 / (1 + d2));
			const w =
				((e[at + 3] * 0.3 + e[at + 4] * 0.6 + e[at + 5] * 0.1) * edge * edge * facing) / (d2 + 1);
			if (w <= 0) continue;
			total += w;
			const keep = w / total;
			if (pick < keep) {
				chosen = at;
				weight = w;
				pick /= keep;
			} else pick = (pick - keep) / (1 - keep);
		}
		if (chosen < 0) return;
		this.next(dim + 1);
		const n = e[chosen + 8];
		const p = (e[chosen + 7] + Math.min(n - 1, Math.floor(this.u * n))) * 3;
		const j1 = this.v - 0.5;
		const j2 = this.u * n - Math.floor(this.u * n) - 0.5;
		const lx = s.emitterPoints[p] + j1 * 0.8 - x;
		const ly = s.emitterPoints[p + 1] + j2 * 0.8 - y;
		const lz = s.emitterPoints[p + 2] + (j1 + j2) * 0.5 - z;
		const distance = Math.sqrt(lx * lx + ly * ly + lz * lz);
		// Последний воксель — сама лампа.
		const reach = distance - 1;
		const seen =
			reach <= 0.05
				? 1
				: this.clear(x, y, z, lx / distance, ly / distance, lz / distance, reach, 0);
		if (seen === 0) return;
		const k2 = (total / weight) * stride * seen * s.emissiveScale * share;
		const dx = e[chosen] - x;
		const dy = e[chosen + 1] - y;
		const dz = e[chosen + 2] - z;
		const d2 = dx * dx + dy * dy + dz * dz;
		const edge = 1 - d2 / (e[chosen + 6] * e[chosen + 6]);
		const cos = (dx * nx + dy * ny + dz * nz) / Math.sqrt(d2 + 1e-6);
		const f = ((edge * edge * Math.max(0, cos + 0.6 / (1 + d2))) / (d2 + 1)) * k2;
		this.light[0] += e[chosen + 3] * f;
		this.light[1] += e[chosen + 4] * f;
		this.light[2] += e[chosen + 5] * f;
	}

	/** Точечные источники диорамы (`lights`) — в отличие от движка, с тенями. */
	private points(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
		const p = this.s.pointLights;
		for (let i = 0; i < p.length; i += 7) {
			const dx = p[i] - x;
			const dy = p[i + 1] - y;
			const dz = p[i + 2] - z;
			const d2 = dx * dx + dy * dy + dz * dz;
			const d = Math.sqrt(d2);
			const cut = p[i + 6];
			if (d >= cut) continue;
			const cos = (dx * nx + dy * ny + dz * nz) / d;
			if (cos <= 0) continue;
			const window = 1 - (d / cut) ** 4;
			const f = (cos * window * window) / Math.max(d2, 0.01);
			if (f * (p[i + 3] + p[i + 4] + p[i + 5]) < 0.003) continue;
			// Источник стоит внутри фонаря: ближние полтора вокселя тени не дают.
			const seen = this.clear(x, y, z, dx / d, dy / d, dz / d, Math.max(0, d - 1.5), 0);
			this.light[0] += p[i + 3] * f * seen;
			this.light[1] += p[i + 4] * f * seen;
			this.light[2] += p[i + 5] * f * seen;
		}
	}

	/** Полная освещённость точки — в `light`. `pass` — вода, под которой лежит поверхность. */
	private shade(
		x: number,
		y: number,
		z: number,
		nx: number,
		ny: number,
		nz: number,
		pass: number,
	): void {
		const s = this.s;
		const L = this.light;
		const sun = this.sunlight(x, y, z, nx, ny, nz, DIM.sun, pass);
		L[0] = s.sun[0] * sun;
		L[1] = s.sun[1] * sun;
		L[2] = s.sun[2] * sun;
		this.lamps(x, y, z, nx, ny, nz, DIM.lamp, 0.5);
		this.lamps(x, y, z, nx, ny, nz, DIM.lamp2, 0.5);
		this.points(x, y, z, nx, ny, nz);

		// Отскок: направление по косинусу, дальше — солнце с тенью и запечённая карта.
		this.next(DIM.bounce);
		const r = Math.sqrt(this.u);
		const a = this.v * TAU;
		const c = Math.cos(a) * r;
		const e = Math.sin(a) * r;
		const h = Math.sqrt(Math.max(0, 1 - this.u));
		// Базис без ветвлений (Duff).
		const sign = nz >= 0 ? 1 : -1;
		const q = -1 / (sign + nz);
		const b = nx * ny * q;
		const dx = (1 + sign * nx * nx * q) * c + b * e + nx * h;
		const dy = sign * b * c + (sign + ny * ny * q) * e + ny * h;
		const dz = -sign * nx * c - ny * e + nz * h;
		if (!this.intersect(x, y, z, dx, dy, dz, 1e5, pass, false)) {
			const env = dy > 0 ? s.hemiSky : s.hemiGround;
			L[0] += env[0];
			L[1] += env[1];
			L[2] += env[2];
			return;
		}
		const m = this.material;
		const px = x + dx * this.t;
		const py = y + dy * this.t;
		const pz = z + dz * this.t;
		const mx = this.nx;
		const my = this.ny;
		const mz = this.nz;
		const glowing = this.inWorldGrid
			? 0
			: Math.max(0, s.materials.emissive[m]) * s.emissiveScale * PI;
		this.sampleVolume(px, py, pz, mx, my, mz, true);
		surfaceColor(
			s,
			s.materials,
			m,
			this.vx,
			this.vy,
			this.vz,
			my > 0.5,
			this.onWorld,
			this.volumeSky,
			this.rgb,
		);
		const r0 = this.rgb[0];
		const g0 = this.rgb[1];
		const b0 = this.rgb[2];
		const v0 = this.volume[0];
		const v1 = this.volume[1];
		const v2 = this.volume[2];
		const far = this.sunlight(
			px + mx * 1e-3,
			py + my * 1e-3,
			pz + mz * 1e-3,
			mx,
			my,
			mz,
			DIM.bounceSun,
			0,
		);
		L[0] += r0 * (v0 + s.sun[0] * far + glowing);
		L[1] += g0 * (v1 + s.sun[1] * far + glowing);
		L[2] += b0 * (v2 + s.sun[2] * far + glowing);
	}

	// ─── Кадр ───────────────────────────────────────────────────────────────────────────────

	/** Считает плитку кадра. `spp` — степень двойки. */
	render(
		film: Film,
		x0: number,
		y0: number,
		x1: number,
		y1: number,
		spp: number,
		/** Сдвиг плёнки: плитка может писать в собственный маленький буфер. */
		fx = 0,
		fy = 0,
		/** Полный размер кадра. */
		width = film.width,
		height = film.height,
	): void {
		const s = this.s;
		this.samples = spp;
		const cx = s.eye[0];
		const cy = s.eye[1];
		const cz = s.eye[2];
		let wx = s.target[0] - cx;
		let wy = s.target[1] - cy;
		let wz = s.target[2] - cz;
		const wl = 1 / Math.hypot(wx, wy, wz);
		wx *= wl;
		wy *= wl;
		wz *= wl;
		const ul = 1 / Math.max(1e-9, Math.hypot(wx, wz));
		const ux = -wz * ul;
		const uz = wx * ul;
		const vx = -uz * wy;
		const vy = uz * wx - ux * wz;
		const vz = ux * wy;
		const tan = Math.tan((s.fov * PI) / 360);
		const aspect = width / height;
		const sx = s.sizeX;
		const sy = s.sizeY;
		const sz = s.sizeZ;
		const radiusXZ = Math.hypot(sx, sz) / 2;
		const hazeNear = Math.max(0, Math.hypot(cx - sx / 2, cy - sy / 2, cz - sz / 2) - radiusXZ);
		const hazeK = (s.haze * 0.25) / radiusXZ;
		const M = s.materials;
		const sunny = s.sun[0] + s.sun[1] + s.sun[2] > 0.05 && s.shafts > 0;
		const glowWidth = Math.ceil(film.width / film.glowScale);
		const glowShare = 1 / (film.glowScale * film.glowScale);

		for (let y = y0; y < y1; y++) {
			for (let x = x0; x < x1; x++) {
				this.pixelSeed = Math.floor(hash(x + hash(y) * 16777216) * 4294967295);
				let restR = 0;
				let restG = 0;
				let restB = 0;
				let albR = 0;
				let albG = 0;
				let albB = 0;
				let litR = 0;
				let litG = 0;
				let litB = 0;
				let sum = 0;
				let square = 0;
				let lit = 0;
				let normalX = 0;
				let normalY = 0;
				let normalZ = 0;
				let depth = 0;
				let shafts = 0;
				let glowR = 0;
				let glowG = 0;
				let glowB = 0;
				let taken = 0;
				let onlySky = true;

				for (let i = 0; i < spp; i++) {
					// Чистое небо не шумит: четырёх лучей хватает.
					if (i === 4 && onlySky && s.sky.starList.length === 0) break;
					taken++;
					this.sample = i;
					this.next(DIM.pixel);
					// Фильтр-шатёр шириной в полтора пикселя: край гладкий, но не мыльный.
					const jx = tent(this.u) * 0.75;
					const jy = tent(this.v) * 0.75;
					const px = (((x + 0.5 + jx) / width) * 2 - 1) * tan * aspect;
					const py = (1 - ((y + 0.5 + jy) / height) * 2) * tan;
					let dx = wx + ux * px + vx * py;
					let dy = wy + vy * py;
					let dz = wz + uz * px + vz * py;
					let ox = cx;
					let oy = cy;
					let oz = cz;
					if (s.aperture > 0) {
						this.next(DIM.lens);
						const r = Math.sqrt(this.u) * s.aperture;
						const a = this.v * TAU;
						const lx = Math.cos(a) * r;
						const ly = Math.sin(a) * r;
						const px2 = ux * lx + vx * ly;
						const py2 = vy * ly;
						const pz2 = uz * lx + vz * ly;
						dx = dx * s.focus - px2;
						dy = dy * s.focus - py2;
						dz = dz * s.focus - pz2;
						ox += px2;
						oy += py2;
						oz += pz2;
					}
					const dl = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
					dx *= dl;
					dy *= dl;
					dz *= dl;

					let tr = 1;
					let tg = 1;
					let tb = 1;
					let inside = 0;
					let travelled = 0;
					let mirrored = false;
					this.next(DIM.path);
					let dice = this.u;
					let end = 0;
					for (let bounce = 0; bounce < 10; bounce++) {
						const found = this.intersect(ox, oy, oz, dx, dy, dz, 1e6, inside, true);
						const t = this.t;
						if (inside !== 0 && M.kind[inside] === KIND_WATER) {
							// Вода: чем дольше луч внутри, тем больше её собственного цвета.
							const long = this.span(ox, oy, oz, dx, dy, dz, inside, found ? t : 1e6);
							const m = this.material;
							const nx = this.nx;
							const ny = this.ny;
							const nz = this.nz;
							const { vx: gx, vy: gy, vz: gz, onWorld, inWorldGrid } = this;
							const T = Math.exp(-WATER_DENSITY * long);
							this.sampleVolume(ox, oy, oz, 0, 1, 0, true);
							const sun = this.sunlight(ox, oy, oz, 0, 1, 0, DIM.sun, inside);
							const k = 1 - T;
							const own = M.emissive[inside] * s.emissiveScale;
							const w = inside * 3;
							const cr = M.color[w] * ((this.volume[0] + s.sun[0] * sun) / PI + own);
							const cg = M.color[w + 1] * ((this.volume[1] + s.sun[1] * sun) / PI + own);
							const cb = M.color[w + 2] * ((this.volume[2] + s.sun[2] * sun) / PI + own);
							restR += tr * k * cr;
							restG += tg * k * cg;
							restB += tb * k * cb;
							if (own > 0) {
								glowR += tr * k * M.color[w] * own;
								glowG += tg * k * M.color[w + 1] * own;
								glowB += tb * k * M.color[w + 2] * own;
							}
							// Красный гаснет в воде первым — глубина уходит в синеву.
							tr *= T * Math.exp(-0.06 * long);
							tg *= T;
							tb *= T;
							this.t = t;
							this.material = m;
							this.nx = nx;
							this.ny = ny;
							this.nz = nz;
							this.vx = gx;
							this.vy = gy;
							this.vz = gz;
							this.onWorld = onWorld;
							this.inWorldGrid = inWorldGrid;
						}
						if (!found) {
							skyColor(s.sky, dx, dy, dz, true, this.rgb);
							restR += tr * this.rgb[0];
							restG += tg * this.rgb[1];
							restB += tb * this.rgb[2];
							end = travelled + 1e5;
							break;
						}
						onlySky = false;
						const m = this.material;
						const nx = this.nx;
						const ny = this.ny;
						const nz = this.nz;
						const hx = ox + dx * t;
						const hy = oy + dy * t;
						const hz = oz + dz * t;
						const emissive = M.emissive[m];
						if (emissive < 0) {
							// Облака неба: ровный цвет без света и дымки.
							restR += tr * M.color[m * 3];
							restG += tg * M.color[m * 3 + 1];
							restB += tb * M.color[m * 3 + 2];
							end = travelled + t;
							break;
						}
						const kind = M.kind[m];
						const opacity = M.opacity[m];
						if (opacity < 1 && bounce < 8) {
							// Дым, пар, снег — полупрозрачные слои: складываем их точно, а не жребием,
							// иначе каждый клуб рябит, как телевизор без антенны.
							this.sampleVolume(hx, hy, hz, 0, 1, 0, true);
							const v0 = this.volume[0];
							const v1 = this.volume[1];
							const v2 = this.volume[2];
							const sun = this.sunlight(hx, hy, hz, 0, 1, 0, DIM.sun, 0);
							const own = emissive * s.emissiveScale;
							const c = m * 3;
							restR += tr * opacity * M.color[c] * ((v0 + s.sun[0] * sun) / PI + own);
							restG += tg * opacity * M.color[c + 1] * ((v1 + s.sun[1] * sun) / PI + own);
							restB += tb * opacity * M.color[c + 2] * ((v2 + s.sun[2] * sun) / PI + own);
							if (own > 0) {
								glowR += tr * opacity * M.color[c] * own;
								glowG += tg * opacity * M.color[c + 1] * own;
								glowB += tb * opacity * M.color[c + 2] * own;
							}
							tr *= 1 - opacity;
							tg *= 1 - opacity;
							tb *= 1 - opacity;
							travelled += t + 1e-3;
							ox = hx + dx * 1e-3;
							oy = hy + dy * 1e-3;
							oz = hz + dz * 1e-3;
							continue;
						}
						if (kind !== KIND_SOLID && bounce < 8) {
							let mx = nx;
							let my = ny;
							let mz = nz;
							let frozen = 0;
							if (kind === KIND_WATER && ny > 0.5) {
								const calm = 1 - s.winter;
								const a1 = hx * 0.45 + s.time * 1.3;
								const a2 = hz * 0.6 - s.time * 1.1 + hx * 0.2;
								const a3 = (hx + hz) * 0.9 + s.time * 2.1;
								const amp = 0.16 * calm;
								mx = -(Math.cos(a1) * 0.225 + Math.cos(a2) * 0.07 + Math.cos(a3) * 0.135) * amp;
								mz = -(Math.cos(a2) * 0.21 + Math.cos(a3) * 0.135) * amp;
								const l = 1 / Math.sqrt(mx * mx + 1 + mz * mz);
								mx *= l;
								my = l;
								mz *= l;
								if (s.winter > 0) {
									this.sampleVolume(hx, hy, hz, 0, 1, 0, false);
									frozen = s.winter * this.volumeSky * 0.8;
								}
							}
							const cos = Math.min(1, Math.max(0, -(dx * mx + dy * my + dz * mz)));
							const base = kind === KIND_WATER ? 0.02 : 0.04;
							const fresnel = base + (1 - base) * (1 - cos) ** 5;
							if (dice < fresnel) {
								dice /= fresnel;
								const d = 2 * (dx * mx + dy * my + dz * mz);
								dx -= d * mx;
								dy -= d * my;
								dz -= d * mz;
								// Волна не должна отражать луч внутрь воды.
								const side = dx * nx + dy * ny + dz * nz;
								if (side < 0.01) {
									dx += nx * (0.01 - side);
									dy += ny * (0.01 - side);
									dz += nz * (0.01 - side);
								}
								ox = hx + nx * 1e-3;
								oy = hy + ny * 1e-3;
								oz = hz + nz * 1e-3;
								inside = 0;
								mirrored = true;
								travelled += t;
								continue;
							}
							dice = (dice - fresnel) / (1 - fresnel);
							if (frozen === 0 || dice > frozen) {
								if (frozen > 0) dice = (dice - frozen) / (1 - frozen);
								if (kind === KIND_GLASS) {
									const c = m * 3;
									const own = emissive * s.emissiveScale * 0.6;
									restR += tr * M.color[c] * own;
									restG += tg * M.color[c + 1] * own;
									restB += tb * M.color[c + 2] * own;
									glowR += tr * M.color[c] * own;
									glowG += tg * M.color[c + 1] * own;
									glowB += tb * M.color[c + 2] * own;
									// Блик и лёгкая муть стекла на свету.
									this.sampleVolume(hx, hy, hz, nx, ny, nz, true);
									restR += (tr * 0.12 * M.color[c] * this.volume[0]) / PI;
									restG += (tg * 0.12 * M.color[c + 1] * this.volume[1]) / PI;
									restB += (tb * 0.12 * M.color[c + 2] * this.volume[2]) / PI;
									tr *= 0.5 + 0.5 * M.color[c];
									tg *= 0.5 + 0.5 * M.color[c + 1];
									tb *= 0.5 + 0.5 * M.color[c + 2];
								}
								// Преломление слабое: сильное у воксельной воды читается как ошибка.
								if (kind === KIND_WATER && ny > 0.5) {
									dx = dx * 0.86 - mx * 0.1;
									dy = dy * 0.86 - my * 0.1;
									dz = dz * 0.86 - mz * 0.1;
									const l = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
									dx *= l;
									dy *= l;
									dz *= l;
								}
								const entered = this.inWorldGrid;
								ox = hx - nx * 1e-3;
								oy = hy - ny * 1e-3;
								oz = hz - nz * 1e-3;
								if (entered) inside = m;
								else {
									// Стекло сущности или детали — проходим насквозь на толщину вокселя.
									ox += dx * 0.3;
									oy += dy * 0.3;
									oz += dz * 0.3;
								}
								travelled += t;
								continue;
							}
						}

						// Непрозрачная поверхность: дымка, свечение и отражённый свет.
						travelled += t;
						end = travelled;
						const viewZ =
							((hx - cx) * wx + (hy - cy) * wy + (hz - cz) * wz) * (mirrored ? 0 : 1) +
							(mirrored ? travelled : 0);
						let h = 0;
						if (s.haze > 0 || s.fog > 0) {
							const d = Math.max(0, viewZ - hazeNear) * hazeK;
							const aerial = (1 - Math.exp(-d * d)) * 0.85;
							const below = hy >= 0 ? 0 : smoothstep(0, -radiusXZ, hy) * Math.min(1, s.haze * 1.7);
							const dense = 1 - Math.exp(-viewZ * viewZ * s.fog * s.fog);
							h = Math.max(aerial, below, dense);
						}
						const clearAir = 1 - h;
						if (!mirrored) {
							normalX += nx;
							normalY += ny;
							normalZ += nz;
							depth += end;
						}
						const { vx: gx, vy: gy, vz: gz, onWorld } = this;
						const backdrop = !onWorld && this.isFar(hx, hy, hz);
						this.sampleVolume(hx, hy, hz, nx, ny, nz, mirrored);
						surfaceColor(s, M, m, gx, gy, gz, ny > 0.5, onWorld, this.volumeSky, this.rgb);
						let cr = this.rgb[0];
						let cg = this.rgb[1];
						let cb = this.rgb[2];
						if (kind === KIND_WATER) {
							cr = ICE[0];
							cg = ICE[1];
							cb = ICE[2];
						}
						const own = emissive * s.emissiveScale;
						const eR = M.color[m * 3] * own * clearAir;
						const eG = M.color[m * 3 + 1] * own * clearAir;
						const eB = M.color[m * 3 + 2] * own * clearAir;
						restR += tr * (h * s.hazeColor[0] + eR);
						restG += tg * (h * s.hazeColor[1] + eG);
						restB += tb * (h * s.hazeColor[2] + eB);
						if (own > 0 && !backdrop) {
							glowR += tr * eR;
							glowG += tg * eG;
							glowB += tb * eB;
						}
						tr *= (cr * clearAir) / PI;
						tg *= (cg * clearAir) / PI;
						tb *= (cb * clearAir) / PI;
						const ex = hx + nx * 1e-3;
						const ey = hy + ny * 1e-3;
						const ez = hz + nz * 1e-3;
						if (mirrored || backdrop) {
							// Отражения и задник: без отскока, свет из карты — ему не нужен denoise.
							const v0 = this.volume[0];
							const v1 = this.volume[1];
							const v2 = this.volume[2];
							const sun = this.sunlight(ex, ey, ez, nx, ny, nz, DIM.sun, 0);
							restR += tr * (v0 + s.sun[0] * sun);
							restG += tg * (v1 + s.sun[1] * sun);
							restB += tb * (v2 + s.sun[2] * sun);
							break;
						}
						this.shade(ex, ey, ez, nx, ny, nz, inside);
						const L = this.light;
						const l0 = Math.min(MAX_LIGHT, L[0]);
						const l1 = Math.min(MAX_LIGHT, L[1]);
						const l2 = Math.min(MAX_LIGHT, L[2]);
						albR += tr;
						albG += tg;
						albB += tb;
						litR += tr * l0;
						litG += tg * l1;
						litB += tb * l2;
						const luma = l0 * 0.3 + l1 * 0.6 + l2 * 0.1;
						sum += luma;
						square += luma * luma;
						lit++;
						break;
					}
					if (sunny && end > 0) {
						const ax = wx + ux * px + vx * py;
						const ay = wy + vy * py;
						const az = wz + uz * px + vz * py;
						const al = 1 / Math.sqrt(ax * ax + ay * ay + az * az);
						shafts += this.air(cx, cy, cz, ax * al, ay * al, az * al, end);
					}
				}

				const k = 1 / taken;
				const at = (y - fy) * film.width + (x - fx);
				const at3 = at * 3;
				film.rest[at3] = restR * k;
				film.rest[at3 + 1] = restG * k;
				film.rest[at3 + 2] = restB * k;
				film.albedo[at3] = albR * k;
				film.albedo[at3 + 1] = albG * k;
				film.albedo[at3 + 2] = albB * k;
				film.light[at3] = albR > 1e-9 ? litR / albR : 0;
				film.light[at3 + 1] = albG > 1e-9 ? litG / albG : 0;
				film.light[at3 + 2] = albB > 1e-9 ? litB / albB : 0;
				const mean = lit > 0 ? sum / lit : 0;
				film.variance[at] = lit > 1 ? Math.max(0, square / lit - mean * mean) / lit : mean * mean;
				const share = 127 / taken;
				film.normal[at3] = normalX * share;
				film.normal[at3 + 1] = normalY * share;
				film.normal[at3 + 2] = normalZ * share;
				film.depth[at] = depth * k;
				film.shafts[at] = shafts * k;
				const g =
					(Math.floor((y - fy) / film.glowScale) * glowWidth +
						Math.floor((x - fx) / film.glowScale)) *
					3;
				film.glow[g] += glowR * k * glowShare;
				film.glow[g + 1] += glowG * k * glowShare;
				film.glow[g + 2] += glowB * k * glowShare;
			}
		}
	}

	/** Задник и дальние облака: свет для них считаем без отскоков. */
	private isFar(x: number, y: number, z: number): boolean {
		const sx = this.s.sizeX;
		const sy = this.s.sizeY;
		const sz = this.s.sizeZ;
		const m = Math.max(sx, sz) * 0.3;
		return x < -m || z < -m || x > sx + m || z > sz + m || y > sy + m || y < -m;
	}

	/** Лучи солнца в воздухе: одна случайная точка на отрезке внутри коробки мира. */
	private air(
		cx: number,
		cy: number,
		cz: number,
		dx: number,
		dy: number,
		dz: number,
		end: number,
	): number {
		const s = this.s;
		const sx = s.sizeX;
		const sy = s.sizeY;
		const sz = s.sizeZ;
		const ix = dx === 0 ? 1e30 : 1 / dx;
		const iy = dy === 0 ? 1e30 : 1 / dy;
		const iz = dz === 0 ? 1e30 : 1 / dz;
		const x0 = -cx * ix;
		const x1 = (sx - cx) * ix;
		const y0 = -cy * iy;
		const y1 = (sy - cy) * iy;
		const z0 = -cz * iz;
		const z1 = (sz - cz) * iz;
		const from = Math.max(0, Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1));
		const to = Math.min(end, Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
		if (to <= from) return 0;
		this.next(DIM.air);
		const t = from + (to - from) * this.u;
		const lx = s.sunDirection[0];
		const ly = s.sunDirection[1];
		const lz = s.sunDirection[2];
		const x = cx + dx * t;
		const y = cy + dy * t;
		const z = cz + dz * t;
		const g = 0.55;
		const cos = dx * lx + dy * ly + dz * lz;
		const phase = (1 - g * g) / (1 + g * g - 2 * g * cos) ** 1.5 / (4 * PI);
		return (to - from) * s.shafts * phase * this.clear(x, y, z, lx, ly, lz, 1e6, 0);
	}
}

/** Равномерное число → треугольное распределение −1..1. */
const tent = (u: number): number => (u < 0.5 ? Math.sqrt(2 * u) - 1 : 1 - Math.sqrt(2 - 2 * u));

const STACK = new Int32Array(128);
const TEXEL = new Float64Array(4);
const FLOW = new Float64Array(4);

/** Трилинейная выборка RGBA8 (0..1), координаты — в ячейках. */
function fetch3(
	data: Uint8Array,
	nx: number,
	ny: number,
	nz: number,
	x: number,
	y: number,
	z: number,
	out: Float64Array,
): void {
	const fx = Math.min(nx - 1, Math.max(0, x - 0.5));
	const fy = Math.min(ny - 1, Math.max(0, y - 0.5));
	const fz = Math.min(nz - 1, Math.max(0, z - 0.5));
	const x0 = Math.floor(fx);
	const y0 = Math.floor(fy);
	const z0 = Math.floor(fz);
	const x1 = x0 + 1 < nx ? 4 : 0;
	const y1 = y0 + 1 < ny ? nx * 4 : 0;
	const z1 = z0 + 1 < nz ? nx * ny * 4 : 0;
	const u = fx - x0;
	const v = fy - y0;
	const w = fz - z0;
	const o = (x0 + nx * (y0 + ny * z0)) * 4;
	const k000 = (1 - u) * (1 - v) * (1 - w);
	const k100 = u * (1 - v) * (1 - w);
	const k010 = (1 - u) * v * (1 - w);
	const k110 = u * v * (1 - w);
	const k001 = (1 - u) * (1 - v) * w;
	const k101 = u * (1 - v) * w;
	const k011 = (1 - u) * v * w;
	const k111 = u * v * w;
	for (let c = 0; c < 4; c++) {
		const i = o + c;
		out[c] =
			(data[i] * k000 +
				data[i + x1] * k100 +
				data[i + y1] * k010 +
				data[i + x1 + y1] * k110 +
				data[i + z1] * k001 +
				data[i + x1 + z1] * k101 +
				data[i + y1 + z1] * k011 +
				data[i + x1 + y1 + z1] * k111) /
			255;
	}
}
