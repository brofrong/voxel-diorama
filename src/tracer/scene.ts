import {
	type BackdropBox,
	backdropLayout,
	cloudGlow,
	cloudTint,
} from '../engine/atmosphere/backdrop.ts';
import {
	emissiveScale,
	lightingAt,
	mixHex,
	moonDirection,
	nightFactor,
	sunDirection,
} from '../engine/atmosphere/daycycle.ts';
import { cloudLayout, starLayout } from '../engine/atmosphere/layout.ts';
import { MOON_TINT, moonMap } from '../engine/atmosphere/moon.ts';
import {
	foliageWeight,
	type Season,
	seasonWeights,
	snowfall,
} from '../engine/atmosphere/seasons.ts';
import { lightIntensity } from '../engine/light-math.ts';
import {
	applyGround,
	instanceCount,
	particleAge,
	particlePath,
	particleScale,
} from '../engine/particles/math.ts';
import type {
	AtmosphereSpec,
	EmitterSpec,
	EntityInstance,
	Material,
	SceneConfig,
	SkyKind,
	Vec3,
	VoxelModelData,
} from '../engine/types.ts';
import { CHUNK, DETAIL } from '../engine/voxel/constants.ts';
import { surfaceBelow } from '../engine/voxel/heightmap.ts';
import { type LightVolume, SUN_BOUNCE } from '../engine/voxel/light-volume.ts';
import { hexToRgb8, KIND_CODE, srgbToLinear } from '../engine/voxel/palette.ts';
import type { VoxelWorld } from '../engine/voxel/world.ts';
import { buildBvh, type Bvh } from './bvh.ts';
import { gridFromWorld, TraceGrid } from './grid.ts';
import { collectEmitters, materialTable } from './light-bake.ts';
import { hash } from './noise.ts';

/** Камера снимка: `aperture` — радиус линзы в единицах мира (0 — всё резко). */
export interface TraceCamera {
	position: Vec3;
	target: Vec3;
	/** Вертикальный угол обзора, градусы. */
	fov: number;
	aperture: number;
	/** Расстояние до плоскости резкости. */
	focus: number;
}

export interface TraceInput {
	config: SceneConfig;
	world: VoxelWorld;
	detail: VoxelWorld | null;
	materials: readonly Material[];
	light: LightVolume;
	entities: readonly EntityInstance[];
	atmosphere: AtmosphereSpec;
	/** Высота поверхности по колонкам — для частиц (см. buildHeightmap). */
	surface: Int16Array;
	hour: number;
	/** Часы анимации, секунды. */
	time: number;
	season?: Season;
	/** 0 — лампы выключены, 1 — горят. */
	lamps?: number;
	camera?: Partial<TraceCamera>;
}

/** Материалы сцены подряд: сначала мир (номер = материал вокселя), затем модели и кубы. */
export interface MaterialPool {
	color: Float32Array;
	emissive: Float32Array;
	vary: Float32Array;
	foliage: Float32Array;
	kind: Uint8Array;
	opacity: Float32Array;
}

/** Предметы одного дерева. Сетка: `matrix` переводит мир в воксели; куб: `box` — min/max. */
export interface PropSet {
	bvh: Bvh;
	/** Номер сетки; −1 — куб. */
	grid: Int32Array;
	/** Куб — его материал; сетка — сдвиг материалов модели. */
	material: Int32Array;
	/** 3×4 построчно: мир → воксели сетки. У куба — min xyz, max xyz. */
	matrix: Float32Array;
	/** 1 — сетка мира (мелкие детали): на неё ложится снег. */
	world: Uint8Array;
}

export interface TraceSky {
	kind: SkyKind;
	zenith: Vec3;
	horizon: Vec3;
	solid: Vec3;
	night: number;
	sunDirection: Vec3;
	/** Звёзды: направление и угловой размер (по 4 числа), разложены по ячейкам куба направлений. */
	stars: Float32Array;
	starStart: Int32Array;
	starList: Int32Array;
	/** Диски: направление, угловой радиус, цвет, видимость — по 8 чисел. */
	discs: Float32Array;
	/** Большая луна: направление, угловой радиус, цвет, видимость (пусто — нет) и её лик. */
	moon: Float32Array;
	moonMap: Uint8Array;
}

export interface TraceScene {
	size: Vec3;
	camera: TraceCamera;
	time: number;
	materials: MaterialPool;
	world: TraceGrid;
	grids: TraceGrid[];
	/** То, что отбрасывает тень: детали, существа, подставка. */
	solids: PropSet;
	/** Только для взгляда: частицы, облака, горы. */
	extras: PropSet;
	light: LightVolume;
	/** Лампы: x y z r g b reach, первая точка, число точек. */
	emitters: Float32Array;
	emitterPoints: Float32Array;
	/** Какие лампы достают до ячейки 8³. */
	emitterStart: Int32Array;
	emitterList: Int32Array;
	/** Точечные источники: x y z r g b distance. */
	pointLights: Float32Array;
	sunDirection: Vec3;
	/** Освещённость от солнца или луны, линейный RGB. */
	sun: Vec3;
	hemiSky: Vec3;
	hemiGround: Vec3;
	bounce: Vec3;
	emissiveScale: number;
	exposure: number;
	spring: number;
	autumn: number;
	winter: number;
	sky: TraceSky;
	hazeColor: Vec3;
	haze: number;
	fog: number;
	/** Плотность света в воздухе: видимые лучи солнца. */
	shafts: number;
}

export const EMITTER_CELL = 8;
export const STAR_CELLS = 24;
/** Небо движка: дальность = maxDistance × 2 + радиус × 4. */
const SKY_FAR = 0.9;

export function linear(hex: string, k = 1): Vec3 {
	const [r, g, b] = hexToRgb8(hex);
	return [srgbToLinear(r / 255) * k, srgbToLinear(g / 255) * k, srgbToLinear(b / 255) * k];
}

class PoolBuilder {
	private readonly rows: Array<{
		color: Vec3;
		emissive: number;
		vary: number;
		foliage: number;
		kind: number;
		opacity: number;
	}> = [];

	get length(): number {
		return this.rows.length;
	}

	addBox(color: Vec3, emissive = 0, opacity = 1): number {
		this.rows.push({ color, emissive, vary: 0, foliage: 0, kind: KIND_CODE.solid, opacity });
		return this.rows.length - 1;
	}

	/** Возвращает сдвиг: материал вокселя `v` лежит в строке `сдвиг + v`. */
	addPalette(list: readonly Material[]): number {
		const base = this.rows.length - 1;
		for (const m of list)
			this.rows.push({
				color: linear(m.color),
				emissive: m.emissive,
				vary: m.vary,
				foliage: foliageWeight(m),
				kind: KIND_CODE[m.kind],
				opacity: 1,
			});
		return base;
	}

	build(): MaterialPool {
		const pick = (f: (r: (typeof this.rows)[number]) => number): Float32Array =>
			Float32Array.from(this.rows, f);
		return {
			color: Float32Array.from(this.rows.flatMap((r) => r.color)),
			emissive: pick((r) => r.emissive),
			vary: pick((r) => r.vary),
			foliage: pick((r) => r.foliage),
			kind: Uint8Array.from(this.rows, (r) => r.kind),
			opacity: pick((r) => r.opacity),
		};
	}
}

class PropBuilder {
	private readonly bounds: number[] = [];
	private readonly grid: number[] = [];
	private readonly material: number[] = [];
	private readonly matrix: number[] = [];
	private readonly world: number[] = [];

	addBox(center: Vec3, size: Vec3, material: number): void {
		const lo = center.map((c, k) => c - size[k] / 2);
		const hi = center.map((c, k) => c + size[k] / 2);
		this.bounds.push(...lo, ...hi);
		this.grid.push(-1);
		this.material.push(material);
		this.matrix.push(...lo, ...hi, 0, 0, 0, 0, 0, 0);
		this.world.push(0);
	}

	/** `rotation` — столбцы осей модели в мире, `origin` — где в мире угол сетки. */
	addGrid(
		index: number,
		g: TraceGrid,
		material: number,
		rotation: Mat3,
		origin: Vec3,
		scale: number,
		world: boolean,
	): void {
		const lo = [Infinity, Infinity, Infinity];
		const hi = [-Infinity, -Infinity, -Infinity];
		for (let c = 0; c < 8; c++) {
			const p: Vec3 = [
				(c & 1 ? g.sx : 0) * scale,
				(c & 2 ? g.sy : 0) * scale,
				(c & 4 ? g.sz : 0) * scale,
			];
			const q = apply(rotation, p);
			for (let k = 0; k < 3; k++) {
				lo[k] = Math.min(lo[k], origin[k] + q[k]);
				hi[k] = Math.max(hi[k], origin[k] + q[k]);
			}
		}
		this.bounds.push(...lo, ...hi);
		this.grid.push(index);
		this.material.push(material);
		// Обратное к «поворот × масштаб + сдвиг»: транспонированный поворот, делённый на масштаб.
		for (let row = 0; row < 3; row++) {
			const r = [rotation[row * 3], rotation[row * 3 + 1], rotation[row * 3 + 2]].map(
				(v) => v / scale,
			);
			this.matrix.push(...r, -(r[0] * origin[0] + r[1] * origin[1] + r[2] * origin[2]));
		}
		this.world.push(world ? 1 : 0);
	}

	build(): PropSet {
		return {
			bvh: buildBvh(Float32Array.from(this.bounds)),
			grid: Int32Array.from(this.grid),
			material: Int32Array.from(this.material),
			matrix: Float32Array.from(this.matrix),
			world: Uint8Array.from(this.world),
		};
	}
}

/** Поворот по столбцам: x-ось, y-ось, z-ось. */
type Mat3 = [number, number, number, number, number, number, number, number, number];
const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const apply = (m: Mat3, p: Vec3): Vec3 => [
	m[0] * p[0] + m[3] * p[1] + m[6] * p[2],
	m[1] * p[0] + m[4] * p[1] + m[7] * p[2],
	m[2] * p[0] + m[5] * p[1] + m[8] * p[2],
];

function multiply(a: Mat3, b: Mat3): Mat3 {
	return [
		...apply(a, [b[0], b[1], b[2]]),
		...apply(a, [b[3], b[4], b[5]]),
		...apply(a, [b[6], b[7], b[8]]),
	];
}

const rotX = (a: number): Mat3 => [
	1,
	0,
	0,
	0,
	Math.cos(a),
	Math.sin(a),
	0,
	-Math.sin(a),
	Math.cos(a),
];
const rotY = (a: number): Mat3 => [
	Math.cos(a),
	0,
	-Math.sin(a),
	0,
	1,
	0,
	Math.sin(a),
	0,
	Math.cos(a),
];
const rotZ = (a: number): Mat3 => [
	Math.cos(a),
	Math.sin(a),
	0,
	-Math.sin(a),
	Math.cos(a),
	0,
	0,
	0,
	1,
];

/** Раскладывает сущности так же, как EntityLayer: корень YXZ, суставы XYZ. */
function placeEntities(
	entities: readonly EntityInstance[],
	time: number,
	pool: PoolBuilder,
	grids: TraceGrid[],
	out: PropBuilder,
): Array<Vec3 | null> {
	const known = new Map<VoxelModelData, { grid: number; material: number }>();
	return entities.map((instance) => {
		let pose: ReturnType<EntityInstance['pose']>;
		try {
			pose = instance.pose(time);
		} catch (error) {
			console.error(`[tracer] сущность ${instance.id} пропущена:`, error);
			return null;
		}
		if (pose.hidden) return null;
		const root: Vec3 = [pose.position[0], pose.position[1] + pose.lift, pose.position[2]];
		const [rx, ry, rz] = pose.rotation;
		const joints: Array<{ m: Mat3; p: Vec3 }> = [];
		instance.parts.forEach((part, i) => {
			const parent =
				part.parent < 0
					? { m: multiply(multiply(rotY(ry), rotX(rx)), rotZ(rz)), p: root }
					: joints[part.parent];
			const shift = apply(parent.m, part.attach);
			const [ax, ay, az] = pose.parts[i] ?? [0, 0, 0];
			const m = multiply(parent.m, multiply(multiply(rotX(ax), rotY(ay)), rotZ(az)));
			const p: Vec3 = [parent.p[0] + shift[0], parent.p[1] + shift[1], parent.p[2] + shift[2]];
			joints.push({ m, p });
			const { model } = part;
			let entry = known.get(model);
			if (!entry) {
				const [sx, sy, sz] = model.size;
				grids.push(new TraceGrid(sx, sy, sz, model.data));
				entry = { grid: grids.length - 1, material: pool.addPalette(model.materials) };
				known.set(model, entry);
			}
			const s = model.scale;
			const corner = apply(m, [-model.pivot[0] * s, -model.pivot[1] * s, -model.pivot[2] * s]);
			out.addGrid(
				entry.grid,
				grids[entry.grid],
				entry.material,
				m,
				[p[0] + corner[0], p[1] + corner[1], p[2] + corner[2]],
				s,
				false,
			);
		});
		return root;
	});
}

/** Частицы в момент времени — теми же формулами, что в шейдере ParticleLayer. */
function placeParticles(
	e: EmitterSpec,
	input: TraceInput,
	night: number,
	positions: ReadonlyArray<Vec3 | null>,
	pool: PoolBuilder,
	out: PropBuilder,
	strength = 1,
): void {
	let origin = e.origin;
	if (e.attach !== null) {
		const p = positions[e.attach];
		if (!p) return;
		origin = [p[0] + e.offset[0], p[1] + e.offset[1], p[2] + e.offset[2]];
	}
	const visibility = (e.nightOnly ? night : 1) * strength;
	if (visibility < 0.02) return;
	const [sx, , sz] = input.config.size;
	const surface = e.ceiling === undefined ? input.surface : surfaceBelow(input.world, e.ceiling);
	const count = instanceCount(e.count, 1);
	const from = linear(e.color[0]);
	const to = linear(e.color[1]);
	for (let i = 0; i < count; i++) {
		const { age, cycle, k } = particleAge(input.time, i, count, e.lifetime);
		const size = particleScale(e.size, k, visibility);
		if (size < 1e-3) continue;
		const s = i * 7.13 + cycle * 13.7 + e.seed;
		const r1: Vec3 = [hash(s), hash(s + 1.1), hash(s + 2.3)];
		const r2: Vec3 = [hash(s + 3.7), hash(s + 4.9), hash(s + 6.1)];
		const path = particlePath(e, origin, age, r1, r2);
		const x = Math.min(sx - 1, Math.max(0, Math.floor(path[0])));
		const z = Math.min(sz - 1, Math.max(0, Math.floor(path[2])));
		const { position, visible } = applyGround(e, path, surface[x + z * sx]);
		if (!visible) continue;
		const blink = e.blink ? Math.sin(input.time * 3 + r1[1] * Math.PI * 2) * 0.5 + 0.5 : 1;
		const color = from.map((c, n) => c + (to[n] - c) * k) as Vec3;
		out.addBox(
			position,
			[size, size * e.stretch, size],
			pool.addBox(color, e.emissive * blink, e.opacity),
		);
	}
}

function buildSky(
	config: SceneConfig,
	hour: number,
	night: number,
	time: number,
	camera: Vec3,
	pool: PoolBuilder,
	extras: PropBuilder,
): TraceSky {
	const p = lightingAt(hour, config.look).palette;
	const { kind } = config.sky;
	const starry = kind === 'realistic' || kind === 'stylized';
	const placements = starry && night > 0.01 ? starLayout(config.seed) : [];
	const stars = new Float32Array(placements.length * 4);
	const cells = new Map<number, number[]>();
	placements.forEach((s, i) => {
		// Половина стороны куба 0.0025 × size на расстоянии 0.92 радиуса; чуть крупнее — круг.
		stars.set([...s.direction, (0.0025 / 0.92) * 0.62 * s.size], i * 4);
		const seen = new Set<number>();
		for (let c = 0; c < 8; c++) {
			const d = s.direction.map((v, k) => v + (c & (1 << k) ? 0.006 : -0.006));
			seen.add(starCell(d[0], d[1], d[2]));
		}
		for (const c of seen) {
			const list = cells.get(c);
			if (list) list.push(i);
			else cells.set(c, [i]);
		}
	});
	const starStart = new Int32Array(STAR_CELLS ** 3 + 1);
	const starList: number[] = [];
	for (let c = 0; c < STAR_CELLS ** 3; c++) {
		starStart[c] = starList.length;
		starList.push(...(cells.get(c) ?? []));
	}
	starStart[STAR_CELLS ** 3] = starList.length;

	const discs: number[] = [];
	let bigMoon: number[] = [];
	if (kind === 'stylized') {
		const sun = sunDirection(hour);
		const moon = moonDirection(hour);
		const add = (d: Vec3, size: number, color: Vec3, visibility: number): void => {
			if (visibility > 0) discs.push(...d, (size / 2 / 0.85) * 0.92, ...color, visibility);
		};
		const tint = linear(mixHex(p.sunColor, '#ffffff', 0.3));
		add(sun, 0.06, tint, sun[1] > -0.05 ? 1 - night * 0.8 : 0);
		const glow = moon[1] > -0.05 ? night : 0;
		if (config.sky.moon === undefined) add(moon, 0.04, linear('#e8ecff'), glow);
		else if (glow > 0) {
			bigMoon = [...moon, (0.04 * config.sky.moon) / 2 / 0.85, ...linear(MOON_TINT), glow];
		}

		const [sx, sy, sz] = config.size;
		const radius = (config.camera.maxDistance * 2 + Math.hypot(sx, sy, sz) * 2) * SKY_FAR;
		const material = pool.addBox(
			linear(mixHex(mixHex(p.horizon, '#ffffff', 0.85), p.zenith, night * 0.7)),
			-1,
		);
		const unit = radius * 0.18;
		const flat = config.sky.moon === undefined ? cloudLayout(config.seed) : [];
		for (const c of flat) {
			const angle = c.angle - time * 0.01;
			for (const b of c.boxes)
				extras.addBox(
					[
						camera[0] + Math.cos(angle) * c.distance * radius + b.offset[0] * unit,
						camera[1] + c.height * radius + b.offset[1] * unit,
						camera[2] + Math.sin(angle) * c.distance * radius + b.offset[2] * unit,
					],
					[b.size[0] * unit, b.size[1] * unit, b.size[2] * unit],
					material,
				);
		}
	}
	return {
		kind,
		zenith: linear(p.zenith),
		horizon: linear(p.horizon),
		solid: linear(config.sky.color ?? p.horizon),
		night,
		sunDirection: sunDirection(hour),
		stars,
		starStart,
		starList: Int32Array.from(starList),
		discs: Float32Array.from(discs),
		moon: Float32Array.from(bigMoon),
		moonMap: bigMoon.length > 0 ? moonMap(config.seed) : new Uint8Array(0),
	};
}

/** Ячейка куба направлений, в которой лежит (почти) единичный вектор. */
export function starCell(x: number, y: number, z: number): number {
	const n = STAR_CELLS;
	const i = Math.min(n - 1, Math.max(0, Math.floor((x * 0.499 + 0.5) * n)));
	const j = Math.min(n - 1, Math.max(0, Math.floor((y * 0.499 + 0.5) * n)));
	const k = Math.min(n - 1, Math.max(0, Math.floor((z * 0.499 + 0.5) * n)));
	return i + n * (j + n * k);
}

/** Собирает всё, что видно в кадре, в плоские массивы — их можно раздать потокам. */
export function buildScene(input: TraceInput): TraceScene {
	const { config, world, materials, detail, hour, time } = input;
	const [sx, sy, sz] = config.size;
	const pool = new PoolBuilder();
	// Строка 0 — «пусто»: номера материалов мира совпадают со строками.
	pool.addBox([0, 0, 0]);
	pool.addPalette(materials);

	const key = lightingAt(hour, config.look);
	const palette = key.palette;
	const night = nightFactor(hour);
	const weights = seasonWeights(input.season ?? 'default');
	const grid = gridFromWorld(world);
	const grids: TraceGrid[] = [];
	const solids = new PropBuilder();
	const extras = new PropBuilder();

	for (const { coord, data } of detail?.chunks.values() ?? []) {
		grids.push(new TraceGrid(CHUNK, CHUNK, CHUNK, data));
		const origin = coord.map((c) => (c * CHUNK) / DETAIL) as Vec3;
		solids.addGrid(
			grids.length - 1,
			grids[grids.length - 1],
			0,
			IDENTITY,
			origin,
			1 / DETAIL,
			true,
		);
	}
	if (config.base !== 'none')
		solids.addBox(
			[sx / 2, -1.5, sz / 2],
			[sx + 4, 3, sz + 4],
			pool.addBox(linear(config.base === 'wood' ? '#6b4a2f' : '#5d5f66')),
		);
	const positions = placeEntities(input.entities, time, pool, grids, solids);
	for (const e of input.atmosphere.emitters)
		placeParticles(e, input, night, positions, pool, extras);
	if (weights.winter > 0)
		placeParticles(snowfall(config.size, config.seed), input, 0, positions, pool, extras);

	const layout = backdropLayout(config.backdrop, config.size, config.seed);
	const shades = new Map<string, number>();
	const place = (list: BackdropBox[], color: string, glow: number): void => {
		for (const b of list) {
			// Оттенков немного: округляем, чтобы не плодить материалы.
			const shade = Math.round(b.shade * 50) / 50;
			const id = `${color}:${shade}:${glow}`;
			let material = shades.get(id);
			if (material === undefined) {
				material = pool.addBox(linear(color, shade), glow / shade);
				shades.set(id, material);
			}
			extras.addBox([b.center[0] + sx / 2, b.center[1], b.center[2] + sz / 2], b.size, material);
		}
	};
	// Свечение облаков задника не зависит от ламп — делим на их общий множитель.
	const lampScale = Math.max(1e-3, emissiveScale(night) * (input.lamps ?? 1));
	const glow = cloudGlow(night) / lampScale;
	const cloud = cloudTint(palette.horizon, night);
	place(layout.clouds, cloud, glow);
	place(layout.cloudSea, cloud, glow);
	place(layout.mountains, config.backdrop.mountainColor ?? '#7d8ca6', 0);
	place(layout.snow, '#f4f6fb', 0);

	const camera: TraceCamera = {
		position: config.camera.position,
		target: config.camera.target,
		fov: 40,
		aperture: 0,
		focus: 1,
		...input.camera,
	};
	if (input.camera?.focus === undefined)
		camera.focus = Math.hypot(...camera.position.map((v, k) => v - camera.target[k]));

	const sky = buildSky(config, hour, night, time, camera.position, pool, extras);
	const table = materialTable(materials);
	const lamps = collectEmitters(grid, table, detail);
	const emitters = new Float32Array(lamps.length * 9);
	const points: number[] = [];
	const nx = Math.ceil(sx / EMITTER_CELL);
	const ny = Math.ceil(sy / EMITTER_CELL);
	const nz = Math.ceil(sz / EMITTER_CELL);
	const near: number[][] = Array.from({ length: nx * ny * nz }, () => []);
	lamps.forEach((e, i) => {
		emitters.set(
			[e.x, e.y, e.z, e.r, e.g, e.b, e.reach, points.length / 3, e.points.length / 3],
			i * 9,
		);
		points.push(...e.points);
		const range = (c: number, n: number): [number, number] => [
			Math.max(0, Math.floor((c - e.reach) / EMITTER_CELL)),
			Math.min(n - 1, Math.floor((c + e.reach) / EMITTER_CELL)),
		];
		const [i0, i1] = range(e.x, nx);
		const [j0, j1] = range(e.y, ny);
		const [k0, k1] = range(e.z, nz);
		for (let c = k0; c <= k1; c++)
			for (let b = j0; b <= j1; b++)
				for (let a = i0; a <= i1; a++) near[a + nx * (b + ny * c)].push(i);
	});
	const emitterStart = new Int32Array(near.length + 1);
	near.forEach((list, i) => {
		emitterStart[i + 1] = emitterStart[i] + list.length;
	});
	const emitterList = new Int32Array(emitterStart[near.length]);
	near.forEach((list, i) => {
		emitterList.set(list, emitterStart[i]);
	});

	const pointLights: number[] = [];
	for (const spec of input.atmosphere.lights) {
		let at: Vec3 | null = spec.position;
		if (spec.attach !== null) {
			const p = positions[spec.attach];
			at = p ? [p[0] + spec.offset[0], p[1] + spec.offset[1], p[2] + spec.offset[2]] : null;
		}
		const power = lightIntensity(spec, time, night);
		if (at && power > 0)
			pointLights.push(...at, ...linear(spec.color, power), spec.distance || 1e4);
	}

	const sunPower = palette.sunIntensity * key.intensityFactor;
	const sun = linear(palette.sunColor, sunPower);
	const fill = config.fill ?? 1;
	const hemiSky = linear(palette.hemiSky, palette.hemiIntensity * fill);
	const up = Math.max(0, key.direction[1]) * SUN_BOUNCE;
	return {
		size: config.size,
		camera,
		time,
		materials: pool.build(),
		world: grid,
		grids,
		solids: solids.build(),
		extras: extras.build(),
		light: input.light,
		emitters,
		emitterPoints: Float32Array.from(points),
		emitterStart,
		emitterList,
		pointLights: Float32Array.from(pointLights),
		sunDirection: key.direction,
		sun,
		hemiSky,
		hemiGround: linear(palette.hemiGround, palette.hemiIntensity * fill),
		bounce: [sun[0] * up + hemiSky[0], sun[1] * up + hemiSky[1], sun[2] * up + hemiSky[2]],
		emissiveScale: emissiveScale(night) * (input.lamps ?? 1),
		exposure: palette.exposure,
		...weights,
		sky,
		hazeColor:
			config.sky.kind === 'solid'
				? linear(config.sky.color ?? palette.horizon)
				: linear(palette.horizon),
		haze: config.haze,
		fog: config.fog,
		shafts: (0.05 + config.haze * 0.35) / Math.max(sx, sz),
	};
}
