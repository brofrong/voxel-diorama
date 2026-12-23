import { type Model, model, type ModelBuilder } from '../builder/model.ts';
import type { MaterialInput } from '../materials.ts';
import { createRng, type Rng } from '../rng.ts';

export type BuildingRoof = 'gable' | 'hip' | 'mansard' | 'flat';

export interface BuildingOptions {
	/** Разнообразие: без явных параметров ниже каждый дом получается своим. */
	rng?: Rng;
	/** Корпус в вокселях: ширина фасада, глубина и число этажей. */
	width?: number;
	depth?: number;
	floors?: number;
	/** Высота этажа (по умолчанию 6). */
	floorHeight?: number;
	roof?: BuildingRoof;
	/** Фахверк: деревянный каркас по стенам. */
	timber?: boolean;
	/** Витрина и навес на первом этаже. */
	shop?: boolean;
	/** Верхние этажи нависают над первым на воксель. */
	jetty?: boolean;
	balconies?: boolean;
	/** Доля горящих окон 0..1 (по умолчанию 0.6). */
	lit?: number;
	/** Переопределение цветов: wall, wallDark, trim, timber, roof, roofDark, window, lit, door, stone, awning. */
	colors?: Partial<Record<BuildingMaterial, MaterialInput>>;
}

type BuildingMaterial =
	| 'wall'
	| 'wallDark'
	| 'trim'
	| 'timber'
	| 'roof'
	| 'roofDark'
	| 'window'
	| 'lit'
	| 'door'
	| 'stone'
	| 'awning';

const WALLS = [
	['#e9dcc3', '#d6c5a5'],
	['#d9a577', '#c38d60'],
	['#c9d3cf', '#b1bdb9'],
	['#dfb8a4', '#cba08b'],
	['#e6cf8f', '#d1b872'],
	['#a9bccb', '#91a6b7'],
] as const;
const ROOFS = [
	['#a8452f', '#8c3725'],
	['#5b6470', '#484f5a'],
	['#7a4b34', '#633b28'],
	['#3f6b62', '#33574f'],
] as const;
const AWNINGS = ['#c8503c', '#3d7a5a', '#d8a13a', '#3c6392'] as const;

/** Равномерные оси окон вдоль стены длины `length`: [начало окна, ширина, левая граница доли]. */
function bays(length: number, min: number): Array<[number, number, number]> {
	const inner = length - 2;
	const count = Math.max(1, Math.floor(inner / min));
	const step = inner / count;
	const size = Math.max(1, Math.min(3, Math.floor(step) - 2));
	return Array.from({ length: count }, (_, i): [number, number, number] => [
		1 + Math.round(step * i + (step - size) / 2),
		size,
		Math.round(step * i),
	]);
}

/**
 * Дом по правилам: цоколь, этажи с ритмом окон, карнизы, фахверк, балконы, витрина, крыша с
 * трубами и слуховыми окнами. Фасад смотрит в −z. Крупный дом (width 24+) хорошо ставить мелкими
 * вокселями: `w.detail.place(prefabs.building({ width: 32, … }), at)`.
 * Якоря: `door`, `chimney`, `roof`.
 */
export function building(options: BuildingOptions = {}): Model {
	const rng = options.rng ?? createRng(1);
	const width = options.width ?? rng.int(8, 13);
	const depth = options.depth ?? rng.int(8, 11);
	const floors = options.floors ?? rng.int(2, 4);
	const fh = options.floorHeight ?? 6;
	const roof = options.roof ?? rng.pick<BuildingRoof>(['gable', 'gable', 'hip', 'mansard']);
	const timber = options.timber ?? rng.chance(0.35);
	const shop = options.shop ?? rng.chance(0.4);
	const jetty = (options.jetty ?? timber) && floors > 1;
	const balconies = options.balconies ?? (!timber && rng.chance(0.4));
	const lit = options.lit ?? 0.6;
	for (const [name, value, min] of [
		['width', width, 5],
		['depth', depth, 5],
		['floors', floors, 1],
		['floorHeight', fh, 4],
	] as const) {
		if (!Number.isInteger(value) || value < min) {
			throw new Error(`building: ${name} — целое от ${min}, получено ${value}`);
		}
	}

	const [wall, wallDark] = rng.pick(WALLS);
	const [roofColor, roofDark] = rng.pick(ROOFS);
	// Поля вокруг корпуса: свес крыши, навес и балконы спереди.
	const pad = 3;
	const x0 = pad;
	const z0 = pad;
	const x1 = x0 + width - 1;
	const z1 = z0 + depth - 1;
	const wallTop = floors * fh;
	const over = jetty ? 1 : 0;
	const half = Math.ceil((Math.min(width, depth) + 2 * over) / 2) + 1;
	const roofHeight = roof === 'flat' ? 2 : roof === 'mansard' ? 6 : half + 1;
	const height = wallTop + roofHeight + 3;
	const doorX = shop ? x1 - 2 : x0 + Math.floor(width / 2);

	const paint = (m: ModelBuilder): void => {
		const window = (): string => (rng.chance(lit) ? 'lit' : 'window');

		// Корпус: этаж за этажом, верхние могут нависать.
		for (let f = 0; f < floors; f++) {
			const o = f > 0 ? over : 0;
			const y = f * fh;
			const [ax, az, bx, bz] = [x0 - o, z0 - o, x1 + o, z1 + o];
			m.box([ax, y, az], [bx, y + fh - 1, bz], 'wall');
			// Пояс между этажами.
			if (f > 0) {
				for (const z of [az, bz]) m.box([ax, y, z], [bx, y, z], timber ? 'timber' : 'trim');
				for (const x of [ax, bx]) m.box([x, y, az], [x, y, bz], timber ? 'timber' : 'trim');
			}
			for (const x of [ax, bx]) {
				for (const z of [az, bz]) {
					m.box([x, y, z], [x, y + fh - 1, z], timber ? 'timber' : f === 0 ? 'stone' : 'trim');
				}
			}
			const sill = y + 2;
			const top = Math.min(y + fh - 2, sill + 1 + Math.floor((fh - 4) / 2));
			const along = (length: number, put: (i: number, y: number, name: string) => void): void => {
				for (const [start, size, edge] of bays(length, 5)) {
					const glass = window();
					for (let i = start; i < start + size; i++) {
						for (let k = sill; k <= top; k++) put(i, k, glass);
						put(i, sill - 1, 'trim');
						if (!timber) put(i, top + 1, 'wallDark');
					}
					// Стойка каркаса — на границе долей, окна остаются в светлой стене.
					if (timber && edge > 0) for (let k = y; k < y + fh; k++) put(edge, k, 'timber');
				}
			};
			if (f > 0 || !shop) along(bx - ax + 1, (i, k, name) => m.set([ax + i, k, az], name));
			along(bx - ax + 1, (i, k, name) => m.set([ax + i, k, bz], name));
			along(bz - az + 1, (i, k, name) => m.set([ax, k, az + i], name));
			along(bz - az + 1, (i, k, name) => m.set([bx, k, az + i], name));
			if (balconies && f > 0) {
				const mid = Math.floor((ax + bx) / 2);
				m.box([mid - 2, y, az - 2], [mid + 2, y, az - 1], 'stone');
				m.box([mid - 2, y + 1, az - 2], [mid + 2, y + 1, az - 2], 'timber');
				for (const x of [mid - 2, mid + 2]) m.set([x, y + 1, az - 1], 'timber');
			}
		}

		// Цоколь и вход.
		for (const z of [z0, z1]) m.box([x0, 0, z], [x1, 0, z], 'stone');
		for (const x of [x0, x1]) m.box([x, 0, z0], [x, 0, z1], 'stone');
		if (shop) {
			m.box([x0 + 1, 1, z0], [doorX - 2, fh - 3, z0], 'lit');
			for (let x = x0 + 1; x <= doorX - 2; x += 3) m.box([x, 1, z0], [x, fh - 3, z0], 'trim');
			for (let x = x0; x <= x1; x++) {
				const stripe = (x - x0) % 2 === 0 ? 'awning' : 'trim';
				m.set([x, fh - 2, z0 - 1], stripe);
				m.set([x, fh - 3, z0 - 2], stripe);
			}
		}
		m.box([doorX - 1, 0, z0], [doorX + 1, 4, z0], 'trim');
		m.box([doorX, 0, z0], [doorX, 3, z0], 'door');
		m.set([doorX, 0, z0 - 1], 'stone');

		// Крыша.
		const [ax, az, bx, bz] = [x0 - over - 1, z0 - over - 1, x1 + over + 1, z1 + over + 1];
		const tile = (k: number): string => (k % 3 === 2 ? 'roofDark' : 'roof');
		if (roof === 'flat') {
			m.box([ax, wallTop, az], [bx, wallTop, bz], 'trim');
			m.box([ax + 1, wallTop + 1, az + 1], [bx - 1, wallTop + 1, bz - 1], 'trim');
			m.box([ax + 2, wallTop + 1, az + 2], [bx - 2, wallTop + 1, bz - 2], AIR_NAME);
			m.box([ax + 2, wallTop, az + 2], [bx - 2, wallTop, bz - 2], 'roofDark');
		} else if (roof === 'mansard') {
			for (let k = 0; k < roofHeight; k++) {
				const inset = k < 4 ? Math.floor(k / 2) : k - 2;
				if (ax + inset > bx - inset || az + inset > bz - inset) break;
				m.box(
					[ax + inset, wallTop + k, az + inset],
					[bx - inset, wallTop + k, bz - inset],
					tile(k),
				);
			}
			for (const [start, size] of bays(bx - ax - 1, 5)) {
				m.box(
					[ax + 1 + start, wallTop + 1, az],
					[ax + start + size, wallTop + 2, az + 1],
					window(),
				);
				m.box([ax + start, wallTop + 3, az], [ax + 1 + start + size, wallTop + 3, az + 1], 'trim');
			}
		} else {
			const alongX = width > depth;
			for (let k = 0; k <= half; k++) {
				const hip = roof === 'hip';
				const ix = alongX && !hip ? 0 : k;
				const iz = alongX || hip ? k : 0;
				if (ax + ix > bx - ix || az + iz > bz - iz) break;
				m.box([ax + ix, wallTop + k, az + iz], [bx - ix, wallTop + k, bz - iz], tile(k));
				if (hip) continue;
				// Фронтон — цвета стены, утоплен под свес.
				if (alongX) {
					if (az + iz + 1 > bz - iz - 1) continue;
					for (const x of [ax, bx]) {
						m.box([x, wallTop + k, az + iz + 1], [x, wallTop + k, bz - iz - 1], AIR_NAME);
					}
					for (const x of [ax + 1, bx - 1]) {
						m.box([x, wallTop + k, az + iz + 1], [x, wallTop + k, bz - iz - 1], 'wall');
					}
				} else {
					if (ax + ix + 1 > bx - ix - 1) continue;
					for (const z of [az, bz]) {
						m.box([ax + ix + 1, wallTop + k, z], [bx - ix - 1, wallTop + k, z], AIR_NAME);
					}
					for (const z of [az + 1, bz - 1]) {
						m.box([ax + ix + 1, wallTop + k, z], [bx - ix - 1, wallTop + k, z], 'wall');
					}
				}
			}
			if (roof === 'gable' && half > 4) {
				const mid = Math.floor((alongX ? az + bz : ax + bx) / 2);
				const put = (e: number): void => {
					const p = alongX ? ([e, wallTop + 2, mid] as const) : ([mid, wallTop + 2, e] as const);
					m.set([p[0], p[1], p[2]], window());
				};
				put(alongX ? ax + 1 : az + 1);
				put(alongX ? bx - 1 : bz - 1);
			}
		}
		// Труба стоит на скате и поднимается над коньком.
		m.box([x1 - 2, wallTop, z1 - 2], [x1 - 1, height - 2, z1 - 2], 'stone');
		m.box([x1 - 2, height - 1, z1 - 2], [x1 - 1, height - 1, z1 - 2], 'wallDark');
	};

	return model(
		{
			size: [width + pad * 2, height, depth + pad * 2],
			palette: {
				wall: { color: wall, vary: 0.05 },
				wallDark: wallDark,
				trim: '#f1eadb',
				timber: '#553a28',
				roof: { color: roofColor, vary: 0.12 },
				roofDark: { color: roofDark, vary: 0.1 },
				window: '#33475a',
				lit: { color: '#ffce7a', emissive: 1.4 },
				door: '#5b3524',
				stone: { color: '#8b8880', vary: 0.1 },
				awning: rng.pick(AWNINGS),
				...options.colors,
			},
			anchors: {
				door: [doorX + 0.5, 0, z0 - 0.5],
				chimney: [x1 - 1, height, z1 - 1.5],
				roof: [x0 + width / 2, wallTop + roofHeight, z0 + depth / 2],
			},
		},
		paint,
	);
}

const AIR_NAME = 'air';
