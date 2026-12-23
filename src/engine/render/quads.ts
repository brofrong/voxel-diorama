import {
	dot,
	float,
	floor,
	int,
	ivec2,
	mix,
	modelWorldMatrix,
	normalize,
	step,
	uint,
	uniform,
	varying,
	vec2,
	vec3,
	vec4,
	vertexIndex,
} from 'three/tsl';
import {
	BufferAttribute,
	BufferGeometry,
	InterpolationSamplingType,
	type Mesh,
	type Node,
	Sphere,
	Vector3,
	Vector4,
} from 'three/webgpu';

import type { Vec3 } from '../types.ts';
import { AO_CURVE, type QuadData } from '../voxel/mesher.ts';
import { type MeshPart, QUADS_PER_MESH } from '../voxel/parts.ts';
import { type QuadStore, STORE_SHIFT, STORE_WIDTH } from './quad-store.ts';

let corners: BufferAttribute | null = null;
let order: BufferAttribute | null = null;

/** Индексы у всех мешей одни и те же: углы грани n — вершины 4n…4n + 3. */
function sharedBuffers(): { corners: BufferAttribute; order: BufferAttribute } {
	if (!corners || !order) {
		const index = new Uint32Array(QUADS_PER_MESH * 6);
		for (let i = 0; i < QUADS_PER_MESH; i++) {
			const v = i * 4;
			index.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
		}
		order = new BufferAttribute(index, 1);
		// Без атрибута position three не собирает шейдер; само место вершины считает `quadNodes`.
		corners = new BufferAttribute(new Float32Array(QUADS_PER_MESH * 4), 1);
	}
	return { corners, order };
}

/** Начало куска мира кратно этому числу вокселей. */
export const PLACE_STEP = 64;
/** Кусков по каждой оси: три номера вместе ещё помещаются в float без потерь. */
const PLACE_RANGE = 256;

/**
 * Начало куска мира (в вокселях меша) одним числом. Координаты граней — от начала своего куска,
 * поэтому размер мира не ограничен их 11 битами, а шуму и сборке нужен номер вокселя в мире.
 */
export function packPlace(origin: Vec3): number {
	const cell = origin.map((o) => o / PLACE_STEP);
	if (cell.some((c) => !Number.isInteger(c) || c < 0 || c >= PLACE_RANGE))
		throw new Error(`кусок мира стоит не на месте: ${origin.join(', ')}`);
	return cell[0] + PLACE_RANGE * (cell[1] + PLACE_RANGE * cell[2]);
}

/** Обратное к `packPlace` в шейдере. */
export const unpackPlace = (place: Node<'float'>): Node<'vec3'> =>
	floor(vec3(place, place.div(PLACE_RANGE), place.div(PLACE_RANGE ** 2)))
		.mod(PLACE_RANGE)
		.mul(PLACE_STEP) as unknown as Node<'vec3'>;

/**
 * Геометрия из упакованных граней: сами грани лежат в общем хранилище, меш знает только, где его
 * отрезок. `worldScale` — размер вокселя: 1 — мир, 1/4 — мелкие детали. У сущностей он со знаком
 * минус: на них не ложится снег. `place` — где в мире стоит кусок (см. `packPlace`).
 */
export function quadGeometry(
	store: QuadStore,
	quads: QuadData,
	[x, y, z, radius]: MeshPart['sphere'],
	paletteRow: number,
	worldScale: number,
	place = 0,
): BufferGeometry {
	const count = quads.length / 2;
	if (count > QUADS_PER_MESH) throw new Error(`граней в меше ${count} из ${QUADS_PER_MESH}`);
	const shared = sharedBuffers();
	const base = store.add(quads);
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', shared.corners);
	geometry.setIndex(shared.order);
	geometry.setDrawRange(0, count * 6);
	// Без сферы отсечение по кадру не работает: вершин в буфере нет.
	geometry.boundingSphere = new Sphere(new Vector3(x, y, z), radius);
	geometry.userData.quads = new Vector4(base, paletteRow, worldScale, place);
	geometry.addEventListener('dispose', () => store.remove(base, count));
	return geometry;
}

type UintNode = Node<'uint'>;

const bits = (value: UintNode, shift: number, mask: number): UintNode =>
	value.shiftRight(uint(shift)).bitAnd(uint(mask));

/** `AO_CURVE` многочленом (точно в 0..3): четыре угла сразу и без ветвлений. */
function aoCurve(level: Node<'vec4'>): Node<'vec4'> {
	const [a, b, c, d] = AO_CURVE;
	const second = c - 2 * b + a;
	const third = d - 3 * c + 3 * b - a;
	const l1 = level.sub(1);
	return level
		.sub(2)
		.mul(third / 6)
		.add(second / 2)
		.mul(l1)
		.add(b - a)
		.mul(level)
		.add(a);
}

/** Поля двух слов грани (зеркало `unpackQuad`). Годится и для вершин, и для пикселей. */
function fields(a: UintNode, b: UintNode) {
	const face = bits(b, 11, 7);
	const axis = face.shiftRight(uint(1));
	const positive = face.bitAnd(uint(1)).equal(uint(1));
	const level = (corner: number) => float(bits(b, 22 + corner * 2, 3));
	/** Единичный вектор оси грани. */
	const n = vec3(
		float(axis.equal(uint(0))),
		float(axis.equal(uint(1))),
		float(axis.equal(uint(2))),
	).toConst();
	return {
		positive,
		ao: aoCurve(vec4(level(0), level(1), level(2), level(3))),
		origin: vec3(float(bits(a, 0, 2047)), float(bits(a, 11, 2047)), float(bits(b, 0, 2047))),
		width: float(bits(a, 22, 31)).add(1),
		height: float(bits(a, 27, 31)).add(1),
		material: int(bits(b, 14, 255)),
		normal: n.mul(positive.select(float(1), float(-1))),
		// Стороны грани — следующие две оси по кругу. Перестановка вместо выбора по условию:
		// вершин и пикселей миллионы, а ветвления у видеокарты дороги.
		u: n.zxy,
		v: n.yzx,
	};
}

/** Слова грани из хранилища по её номеру. */
export const loadQuad = (store: QuadStore, index: Node<'int'>): Node<'uvec2'> =>
	store.node.load(ivec2(index.bitAnd(int(STORE_WIDTH - 1)), index.shiftRight(int(STORE_SHIFT))))
		.xy as unknown as Node<'uvec2'>;

type Fields = ReturnType<typeof fields>;

const spread = (f: Fields, u: Node<'float'>, v: Node<'float'>) => f.u.mul(u).add(f.v.mul(v));

const quadCenter = (f: Fields) => f.origin.add(spread(f, f.width.mul(0.5), f.height.mul(0.5)));

/** Вершина грани: её место и центр грани в вокселях меша. */
export function quadVertex(quad: Node<'uvec2'>, vertex: Node<'int'>) {
	const v = fields(quad.x, quad.y);
	const turn = vertex.bitAnd(int(3));
	const corner = v.positive.select(turn, int(4).sub(turn).bitAnd(int(3)));
	const du = corner
		.equal(int(1))
		.or(corner.equal(int(2)))
		.select(v.width, float(0));
	const dv = corner.greaterThan(int(1)).select(v.height, float(0));
	return { position: v.origin.add(spread(v, du, dv)), center: quadCenter(v) };
}

/** Свойства грани в точке `local` (в вокселях меша). */
export function quadSurface(quad: Node<'uvec2'>, local: Node<'vec3'>, known?: Fields) {
	const f = known ?? fields(quad.x, quad.y);
	const at = local.sub(f.origin);
	const across = vec2(dot(at, f.u), dot(at, f.v)).div(vec2(f.width, f.height)).toConst();
	return {
		material: f.material,
		normal: f.normal,
		ao: mix(mix(f.ao.x, f.ao.y, across.x), mix(f.ao.w, f.ao.z, across.x), across.y),
	};
}

/** Плоскость грани, её центр и половины сторон — чтобы найти точку на ней лучом. */
export function quadPlane(quad: Node<'uvec2'>) {
	const f = fields(quad.x, quad.y);
	return {
		fields: f,
		normal: f.normal,
		origin: f.origin,
		center: quadCenter(f),
		half: spread(f, f.width.mul(0.5), f.height.mul(0.5)),
	};
}

/** Всё, что материалу нужно знать о пикселе воксельной поверхности. */
export interface QuadPixel {
	/** Место в вокселях меша. */
	local: Node<'vec3'>;
	/** Начало меша в мире, в его же вокселях; у сущностей — ноль. */
	start: Node<'vec3'>;
	/** Место в мире. */
	world: Node<'vec3'>;
	worldNormal: Node<'vec3'>;
	normal: Node<'vec3'>;
	material: Node<'int'>;
	/** Строка палитры. */
	row: Node<'int'>;
	/** 1 — мир, 0 — сущность. */
	isWorld: Node<'float'>;
	ao: Node<'float'>;
}

/**
 * Распаковка грани в шейдере меша. Вершин в кадре миллионы, поэтому каждая несёт минимум:
 * упакованную грань и своё место. Нормаль, материал и AO восстанавливает уже пиксель.
 */
export function quadNodes(store: QuadStore) {
	// Меняется от меша к мешу: начало отрезка, строка палитры, размер вокселя мира.
	const mesh = uniform(new Vector4()).onObjectUpdate(
		({ object }) => (object as Mesh).geometry.userData.quads as Vector4,
	);
	const quad = loadQuad(
		store,
		int(vertexIndex).shiftRight(int(2)).add(int(mesh.x)),
	).toVar() as unknown as Node<'uvec2'>;
	const { position, center } = quadVertex(quad, int(vertexIndex));
	const local = varying(position);
	const words = varying(quad).setInterpolation(InterpolationSamplingType.FLAT);
	const surface = quadSurface(words as unknown as Node<'uvec2'>, local);
	const start = unpackPlace(mesh.w);
	const pixel: QuadPixel = {
		...surface,
		local,
		start,
		world: modelWorldMatrix.mul(vec4(local, 1)).xyz,
		worldNormal: normalize(modelWorldMatrix.mul(vec4(surface.normal, 0)).xyz),
		row: int(mesh.y),
		isWorld: step(0.01, mesh.z),
	};
	/** `worldScale` — размер вокселя, у сущностей со знаком минус. */
	return { position, center, start, worldScale: mesh.z, pixel };
}
