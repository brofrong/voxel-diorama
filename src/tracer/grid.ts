import { CHUNK } from '../engine/voxel/constants.ts';
import type { VoxelWorld } from '../engine/voxel/world.ts';

/** Сторона «кирпича» ускоряющей сетки (степень двойки). */
const BRICK_SHIFT = 2;
const BRICK = 1 << BRICK_SHIFT;
const MAX_SKIP = 32;

export const PASS_NONE = 0;

/**
 * Плотная воксельная сетка для трассировки лучей. `skip` — на кирпич 4³: расстояние Чебышёва
 * (в кирпичах) до ближайшего непустого; 0 — в самом кирпиче что-то есть. По нему луч
 * перепрыгивает пустоту, не шагая по вокселям.
 */
export class TraceGrid {
	readonly sx: number;
	readonly sy: number;
	readonly sz: number;
	readonly data: Uint8Array;
	readonly skip: Uint8Array;
	readonly bx: number;
	readonly by: number;
	readonly bz: number;

	constructor(sx: number, sy: number, sz: number, data: Uint8Array, skip?: Uint8Array) {
		this.sx = sx;
		this.sy = sy;
		this.sz = sz;
		this.data = data;
		this.bx = (sx + BRICK - 1) >> BRICK_SHIFT;
		this.by = (sy + BRICK - 1) >> BRICK_SHIFT;
		this.bz = (sz + BRICK - 1) >> BRICK_SHIFT;
		this.skip = skip ?? buildSkip(sx, sy, sz, this.bx, this.by, this.bz, data);
	}

	get(x: number, y: number, z: number): number {
		if (x < 0 || y < 0 || z < 0 || x >= this.sx || y >= this.sy || z >= this.sz) return 0;
		return this.data[x + this.sx * (y + this.sy * z)];
	}
}

function buildSkip(
	sx: number,
	sy: number,
	sz: number,
	bx: number,
	by: number,
	bz: number,
	data: Uint8Array,
): Uint8Array {
	const skip = new Uint8Array(bx * by * bz).fill(MAX_SKIP);
	for (let z = 0; z < sz; z++) {
		for (let y = 0; y < sy; y++) {
			const row = sx * (y + sy * z);
			const brow = bx * ((y >> BRICK_SHIFT) + by * (z >> BRICK_SHIFT));
			for (let x = 0; x < sx; x++) if (data[row + x] !== 0) skip[brow + (x >> BRICK_SHIFT)] = 0;
		}
	}
	// Двухпроходное преобразование с весом 1 для всех 26 соседей точно для метрики Чебышёва.
	const relax = (x: number, y: number, z: number, sign: 1 | -1): void => {
		const i = x + bx * (y + by * z);
		let d = skip[i];
		if (d === 0) return;
		for (let k = 0; k < 13; k++) {
			const nx = x + sign * OFFSETS[k * 3];
			const ny = y + sign * OFFSETS[k * 3 + 1];
			const nz = z + sign * OFFSETS[k * 3 + 2];
			if (nx < 0 || ny < 0 || nz < 0 || nx >= bx || ny >= by || nz >= bz) continue;
			const n = skip[nx + bx * (ny + by * nz)] + 1;
			if (n < d) d = n;
		}
		skip[i] = d;
	};
	for (let z = 0; z < bz; z++)
		for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) relax(x, y, z, 1);
	for (let z = bz - 1; z >= 0; z--)
		for (let y = by - 1; y >= 0; y--) for (let x = bx - 1; x >= 0; x--) relax(x, y, z, -1);
	return skip;
}

/** Уже пройденные соседи при обходе z → y → x (вторая половина — с обратным знаком). */
const OFFSETS = ((): Int8Array => {
	const out: number[] = [];
	for (let z = -1; z <= 0; z++)
		for (let y = -1; y <= 1; y++)
			for (let x = -1; x <= 1; x++) {
				if (z === 0 && (y > 0 || (y === 0 && x >= 0))) continue;
				out.push(x, y, z);
			}
	return Int8Array.from(out);
})();

export function gridFromWorld(world: VoxelWorld): TraceGrid {
	const [sx, sy, sz] = world.size;
	const data = new Uint8Array(sx * sy * sz);
	for (const { coord, data: chunk } of world.chunks.values()) {
		const ox = coord[0] * CHUNK;
		const oy = coord[1] * CHUNK;
		const oz = coord[2] * CHUNK;
		const nx = Math.min(CHUNK, sx - ox);
		const ny = Math.min(CHUNK, sy - oy);
		const nz = Math.min(CHUNK, sz - oz);
		for (let z = 0; z < nz; z++) {
			for (let y = 0; y < ny; y++) {
				const from = CHUNK * (y + CHUNK * z);
				data.set(chunk.subarray(from, from + nx), ox + sx * (oy + y + sy * (oz + z)));
			}
		}
	}
	return new TraceGrid(sx, sy, sz, data);
}

/** Результат луча. Один изменяемый объект на поток — без мусора в горячем цикле. */
export class GridHit {
	t = 0;
	material = 0;
	x = 0;
	y = 0;
	z = 0;
	/** Ось грани 0..2 (−1 — луч начался внутри вокселя) и знак нормали. */
	axis = -1;
	sign = 0;
}

/**
 * Первый воксель на луче. `pass` — материал, внутри которого луч уже идёт (вода, стекло):
 * он пропускается до первого выхода в пустоту. Координаты и `t` — в вокселях сетки.
 */
export function traceGrid(
	g: TraceGrid,
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	tMax: number,
	pass: number,
	hit: GridHit,
): boolean {
	const { sx, sy, sz, data, skip, bx, by } = g;
	const ix = dx === 0 ? 1e30 : 1 / dx;
	const iy = dy === 0 ? 1e30 : 1 / dy;
	const iz = dz === 0 ? 1e30 : 1 / dz;

	// Вход в коробку сетки.
	let t = 0;
	let end = tMax;
	let axis = -1;
	{
		const x0 = -ox * ix;
		const x1 = (sx - ox) * ix;
		const y0 = -oy * iy;
		const y1 = (sy - oy) * iy;
		const z0 = -oz * iz;
		const z1 = (sz - oz) * iz;
		const nx = x0 < x1 ? x0 : x1;
		const ny = y0 < y1 ? y0 : y1;
		const nz = z0 < z1 ? z0 : z1;
		const fx = x0 > x1 ? x0 : x1;
		const fy = y0 > y1 ? y0 : y1;
		const fz = z0 > z1 ? z0 : z1;
		if (nx > t) {
			t = nx;
			axis = 0;
		}
		if (ny > t) {
			t = ny;
			axis = 1;
		}
		if (nz > t) {
			t = nz;
			axis = 2;
		}
		if (fx < end) end = fx;
		if (fy < end) end = fy;
		if (fz < end) end = fz;
		if (t >= end) return false;
	}

	const stepX = dx >= 0 ? 1 : -1;
	const stepY = dy >= 0 ? 1 : -1;
	const stepZ = dz >= 0 ? 1 : -1;
	const deltaX = Math.abs(ix);
	const deltaY = Math.abs(iy);
	const deltaZ = Math.abs(iz);
	let ignore = pass;

	for (;;) {
		// Целые координаты по t; чуть сдвигаемся внутрь, чтобы не застрять на грани.
		const e = t + 1e-7 * (1 + t);
		let x = Math.floor(ox + dx * e) | 0;
		let y = Math.floor(oy + dy * e) | 0;
		let z = Math.floor(oz + dz * e) | 0;
		if (x < 0) x = 0;
		else if (x >= sx) x = (sx - 1) | 0;
		if (y < 0) y = 0;
		else if (y >= sy) y = (sy - 1) | 0;
		if (z < 0) z = 0;
		else if (z >= sz) z = (sz - 1) | 0;

		let tx = (x + (stepX > 0 ? 1 : 0) - ox) * ix;
		let ty = (y + (stepY > 0 ? 1 : 0) - oy) * iy;
		let tz = (z + (stepZ > 0 ? 1 : 0) - oz) * iz;
		if (dx === 0) tx = 1e30;
		if (dy === 0) ty = 1e30;
		if (dz === 0) tz = 1e30;

		for (;;) {
			const free = skip[(x >> 2) + bx * ((y >> 2) + by * (z >> 2))];
			if (free > 1) {
				// Кирпичи в радиусе free − 1 пусты: прыгаем к границе этого куба.
				ignore = 0;
				const r = (free - 1) << 2;
				const px = (x & ~3) + (stepX > 0 ? r + 4 : -r);
				const py = (y & ~3) + (stepY > 0 ? r + 4 : -r);
				const pz = (z & ~3) + (stepZ > 0 ? r + 4 : -r);
				const jx = dx === 0 ? 1e30 : (px - ox) * ix;
				const jy = dy === 0 ? 1e30 : (py - oy) * iy;
				const jz = dz === 0 ? 1e30 : (pz - oz) * iz;
				if (jx <= jy && jx <= jz) {
					t = jx;
					axis = 0;
				} else if (jy <= jz) {
					t = jy;
					axis = 1;
				} else {
					t = jz;
					axis = 2;
				}
				if (t >= end) return false;
				break;
			}
			const v = data[x + sx * (y + sy * z)];
			if (v === 0) ignore = 0;
			else if (v !== ignore) {
				hit.t = t;
				hit.material = v;
				hit.x = x;
				hit.y = y;
				hit.z = z;
				hit.axis = axis;
				hit.sign = axis === 0 ? -stepX : axis === 1 ? -stepY : axis === 2 ? -stepZ : 0;
				return true;
			}
			if (tx < ty && tx < tz) {
				t = tx;
				x = (x + stepX) | 0;
				tx += deltaX;
				axis = 0;
				if (x < 0 || x >= sx) return false;
			} else if (ty < tz) {
				t = ty;
				y = (y + stepY) | 0;
				ty += deltaY;
				axis = 1;
				if (y < 0 || y >= sy) return false;
			} else {
				t = tz;
				z = (z + stepZ) | 0;
				tz += deltaZ;
				axis = 2;
				if (z < 0 || z >= sz) return false;
			}
			if (t >= end) return false;
		}
	}
}
