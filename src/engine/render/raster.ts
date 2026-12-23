import {
	atomicAdd,
	atomicLoad,
	atomicStore,
	atomicXor,
	cameraPosition,
	cameraWorldMatrix,
	ceil,
	clamp,
	countOneBits,
	dot,
	float,
	Fn,
	If,
	instanceIndex,
	int,
	ivec2,
	log2,
	Loop,
	mat4,
	max,
	min,
	normalize,
	packUnorm4x8,
	positionGeometry,
	screenCoordinate,
	step,
	storage,
	texture,
	textureLoad,
	uint,
	uniform,
	uniformArray,
	unpackUnorm4x8,
	varying,
	vec2,
	vec3,
	vec4,
	vertexIndex,
} from 'three/tsl';
import {
	BufferAttribute,
	BufferGeometry,
	DepthTexture,
	FloatType,
	Frustum,
	GreaterDepth,
	IndirectStorageBufferAttribute,
	InterpolationSamplingType,
	Matrix4,
	Mesh,
	NearestFilter,
	NoBlending,
	type Node,
	NodeMaterial,
	type PerspectiveCamera,
	RendererUtils,
	RenderTarget,
	Scene,
	Sphere,
	StorageBufferAttribute,
	Vector2,
	Vector4,
	WebGPUCoordinateSystem,
	type WebGPURenderer,
} from 'three/webgpu';

import { CLUSTER_QUADS } from '../voxel/clusters.ts';
import {
	assembledVertex,
	assembling,
	createVoxelMaterial,
	type VoxelMaterial,
	type WorldShading,
} from './materials.ts';
import { loadQuad, quadPlane, quadSurface, quadVertex, unpackPlace } from './quads.ts';
import { facesEye, type SolidPart, type VoxelGroup } from './voxel-group.ts';

/** Разрядов под номер грани внутри пучка. */
const QUAD_BITS = Math.log2(CLUSTER_QUADS);

/**
 * Пучки лежат блоками: каждый блок — одна группа потоков и целиком из одного меша. Процессор
 * отсеивает меши за кадром и отвёрнутые от камеры, видеокарта перебирает только оставшиеся блоки.
 */
const BLOCK_BITS = 6;
const BLOCK = 1 << BLOCK_BITS;

/** vec4 на тело: четыре столбца матрицы «воксели → экран», свойства, три строки обратной. */
const BODY_ROWS = 8;
const BODY_FLOATS = BODY_ROWS * 4;

/** Сторона плитки в нижнем уровне карты глубины, точек экрана. */
const TILE = 4;
/** Мест под все уровни: хватает на кадр 8192×8192, больше видеокарты не умеют. */
const PYRAMID = 4_500_000;
const LEVELS = 8;
/** Потоков в группе при проверке граней. */
const GROUP = 128;
/**
 * Групп в одном ряду. Больше 65535 по одной оси видеокарта не принимает и молча пропускает весь
 * вызов, поэтому большая работа раскладывается в несколько рядов.
 */
const GROUPS_IN_ROW = 32_768;

/** Запас на округление, когда сравниваем глубину грани с её же следом в карте глубины. */
const DEPTH_SLACK = 5e-7;
/** Запас на округление вершин до долей пикселя. */
const PIXEL_SLACK = 1 / 64;

const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

type Float = Node<'float'>;
type Uint = Node<'uint'>;
type Vec4 = Node<'vec4'>;

interface Buffers {
	clusters: number;
	bodies: number;
	quads: number;
	boxes: StorageBufferAttribute;
	spans: StorageBufferAttribute;
	seen: StorageBufferAttribute;
	body: StorageBufferAttribute;
	/** Номера блоков, которые нужно проверить в этом кадре. */
	blocks: StorageBufferAttribute;
}

/** Где в буферах пучки одного меша. */
interface Placed {
	part: SolidPart;
	first: number;
	blocks: number;
}

interface Program {
	buffers: Buffers;
	/** Перед первым рисованием: то, что было видно в прошлом кадре. */
	early: unknown[];
	/** После него: карта глубины и всё, что открылось в этом кадре. */
	late: unknown[];
	/** Счётчики вызовов, зависящие от сцены и размера кадра. */
	culls: Array<{ count: number | number[] | null }>;
	levels: Array<{ count: number | number[] | null }>;
	/** По сцене на заход. */
	scenes: Scene[];
	material: VoxelMaterial;
	dispose(): void;
}

/** Геометрия вызова: 32 четырёхугольника, лишние в последнем вершинный шейдер схлопывает. */
function clusterGeometry(args: IndirectStorageBufferAttribute, offset: number): BufferGeometry {
	const index = new Uint16Array(CLUSTER_QUADS * 6);
	for (let i = 0; i < CLUSTER_QUADS; i++) {
		const v = i * 4;
		index.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(new Float32Array(CLUSTER_QUADS * 4), 1));
	geometry.setIndex(new BufferAttribute(index, 1));
	geometry.setIndirect(args, offset);
	geometry.boundingSphere = new Sphere();
	return geometry;
}

function screenTriangle(): BufferGeometry {
	const geometry = new BufferGeometry();
	const corners = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
	geometry.setAttribute('position', new BufferAttribute(corners, 3));
	return geometry;
}

/**
 * Растеризатор непрозрачных вокселей для WebGPU. Сначала видеокарта сама отбирает видимые грани и
 * рисует только их номера, потом каждый пиксель один раз закрашивается по номеру. Обычный путь
 * (меши с материалом) закрашивал бы мелкие грани по два-три раза и гонял через вершинный шейдер
 * всё, что спрятано за стенами и листвой: в густой траве видна одна грань из пяти.
 *
 * Отбор в два захода, поэтому при повороте камеры ничего не мигает: сперва рисуем видимое в
 * прошлом кадре, по его глубине проверяем остальное и дорисовываем открывшееся. Что было видно,
 * помнит `seen`: по биту на грань.
 */
export class VoxelRaster {
	/** Закрашивает видимые воксели; место — в сцене диорамы. */
	readonly surface: Mesh;
	private readonly target: RenderTarget;
	/** Глубина вокселей; с неё же начинает проход сцены. */
	readonly depth: DepthTexture;
	private readonly size = uniform(new Vector2(1, 1));
	/** Тангенсы половин угла обзора. */
	private readonly lens = uniform(new Vector2(1, 1));
	/** 1 — мир собирается: место граней знает только шейдер, отсекаем лишь отвёрнутые. */
	private readonly everything = uniform(0, 'float');
	/** Уровни карты глубины: плиток по x и y, начало в буфере, сторона плитки. */
	private readonly levels = Array.from({ length: LEVELS }, () => new Vector4(1, 1, 0, TILE));
	private readonly grids = uniformArray(this.levels, 'vec4');
	private program: Program;
	private structure = '';
	/** Меши каждого тела по порядку. */
	private placed: Placed[][] = [];
	/** Номер блока без пучков: он идёт в работу, когда в кадре нет ни одного меша. */
	private vacant = 0;
	private readonly frustum = new Frustum();
	private readonly sphere = new Sphere();
	private expected = { clusters: 0, quads: 0, bodies: 0 };
	private readonly state = {} as RendererUtils.RendererState;
	private readonly drawing = new Vector2();
	private readonly toClip = new Matrix4();
	private readonly matrix = new Matrix4();

	constructor(
		private readonly renderer: WebGPURenderer,
		private readonly shading: WorldShading,
	) {
		this.depth = new DepthTexture(1, 1, FloatType);
		this.target = new RenderTarget(1, 1, { depthTexture: this.depth, generateMipmaps: false });
		this.target.texture.minFilter = this.target.texture.magFilter = NearestFilter;
		this.program = this.build(131_072, 1024, 4_194_304);
		this.surface = new Mesh(screenTriangle(), this.program.material);
		this.surface.frustumCulled = false;
		this.surface.renderOrder = -1;
		this.surface.receiveShadow = true;
	}

	/** WebGL2 не умеет ни считать на видеокарте, ни читать буферы в вершинном шейдере. */
	static supported(renderer: WebGPURenderer): boolean {
		const { device } = renderer.backend as { device?: { limits: Record<string, number> } };
		// В режиме совместимости буферов в вершинном шейдере может не быть совсем.
		return device !== undefined && (device.limits.maxStorageBuffersInVertexStage ?? 8) >= 3;
	}

	private build(clusters: number, bodies: number, quads: number): Program {
		const { uniforms: u, quads: store } = this.shading;
		const buffers: Buffers = {
			clusters,
			bodies,
			quads,
			boxes: new StorageBufferAttribute(clusters * 2, 4),
			spans: new StorageBufferAttribute(new Uint32Array(clusters * 4), 4),
			seen: new StorageBufferAttribute(new Uint32Array(clusters), 1),
			body: new StorageBufferAttribute(bodies * BODY_ROWS, 4),
			blocks: new StorageBufferAttribute(new Uint32Array(clusters / BLOCK), 1),
		};
		// Список не длиннее, чем видеокарта даёт в одном буфере: лишнее она молча отбросит.
		const longest = Math.min(quads + 2 * CLUSTER_QUADS, storageLimit(this.renderer) / 4);
		const listed = new StorageBufferAttribute(new Uint32Array(longest), 1);
		/** Сколько граней отобрано в каждый заход и сколько пучков открыто. */
		const counted = new StorageBufferAttribute(new Uint32Array(3), 1);
		const opened = new StorageBufferAttribute(new Uint32Array(clusters), 1);
		/** Групп потоков на проверку граней. */
		const groups = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1);
		/** Где в списке начинается второй заход. */
		const second = new StorageBufferAttribute(new Uint32Array(1), 1);
		const args = new IndirectStorageBufferAttribute(
			new Uint32Array([CLUSTER_QUADS * 6, 0, 0, 0, 0, CLUSTER_QUADS * 6, 0, 0, 0, 0]),
			1,
		);
		const pyramid = new StorageBufferAttribute(PYRAMID, 1);

		const boxes = storage(buffers.boxes, 'vec4').toReadOnly();
		const spans = storage(buffers.spans, 'uvec4').toReadOnly();
		const body = storage(buffers.body, 'vec4').toReadOnly();
		const blocks = storage(buffers.blocks, 'uint').toReadOnly();
		/** Номер пучка для потока. */
		const clusterId = (): Uint =>
			(blocks.element(instanceIndex.shiftRight(uint(BLOCK_BITS))) as unknown as Uint)
				.shiftLeft(uint(BLOCK_BITS))
				.bitOr(instanceIndex.bitAnd(uint(BLOCK - 1)))
				.toConst() as unknown as Uint;
		const seen = storage(buffers.seen, 'uint').toAtomic();
		const open = storage(opened, 'uint');
		const groupCount = storage(groups, 'uint');
		const list = storage(listed, 'uint');
		const listRead = storage(listed, 'uint').toReadOnly();
		const counts = storage(counted, 'uint').toAtomic();
		const draws = storage(args, 'uint');
		const middle = storage(second, 'uint');
		const middleRead = storage(second, 'uint').toReadOnly();
		const tiles = storage(pyramid, 'float');

		/** Строка `row` данных тела. */
		const bodyRow = (index: Uint, row: number): Vec4 =>
			body.element(index.mul(uint(BODY_ROWS)).add(uint(row))) as unknown as Vec4;
		const clipOf = (index: Uint) =>
			mat4(bodyRow(index, 0), bodyRow(index, 1), bodyRow(index, 2), bodyRow(index, 3));

		const reset = Fn(() => {
			atomicStore(counts.element(uint(0)), uint(0));
			atomicStore(counts.element(uint(1)), uint(0));
			atomicStore(counts.element(uint(2)), uint(0));
		})().compute(1, [1]);

		/** Дополняет список захода до целого вызова пустыми гранями и считает вызовы. */
		const finish = (late: boolean) =>
			Fn(() => {
				const start = late ? middle.element(uint(0)) : uint(0);
				const count = atomicLoad(counts.element(uint(late ? 1 : 0))) as unknown as Uint;
				const calls = count
					.add(uint(CLUSTER_QUADS - 1))
					.div(uint(CLUSTER_QUADS))
					.toConst();
				const end = calls.mul(uint(CLUSTER_QUADS)).toConst();
				Loop({ start: count, end, type: 'uint', condition: '<' }, ({ i }) => {
					list.element((start as Uint).add(i)).assign(uint(0));
				});
				draws.element(uint(late ? 6 : 1)).assign(calls);
				if (!late) middle.element(uint(0)).assign(end);
			})().compute(1, [1]);

		/** Закрыта ли рамка `low…high` (в долях кадра) с ближней глубиной `near` тем, что уже есть. */
		const covered = (low: Node<'vec2'>, high: Node<'vec2'>, near: Float): Node<'bool'> => {
			const from = clamp(low, 0, 1).mul(this.size);
			const to = clamp(high, 0, 1).mul(this.size);
			const extent = max(to.x.sub(from.x), to.y.sub(from.y));
			// На уровне, где плитка не меньше рамки, та задевает самое большее 2×2 плитки.
			const level = max(ceil(log2(max(extent, 1).div(TILE))), 0).toConst();
			const grid = this.gridAt(int(min(level, LEVELS - 1))).toConst() as unknown as Vec4;
			const last = grid.xy.sub(1);
			const a = min(from.div(grid.w).floor(), last).toConst();
			const b = min(to.div(grid.w).floor(), last).toConst();
			const tile = (x: Float, y: Float): Float =>
				tiles.element(uint(grid.z.add(y.mul(grid.x)).add(x))) as unknown as Float;
			const far = max(max(tile(a.x, a.y), tile(b.x, a.y)), max(tile(a.x, b.y), tile(b.x, b.y)));
			return level.lessThan(LEVELS).and(near.sub(DEPTH_SLACK).greaterThan(far));
		};

		/** Место прямоугольника на экране: рамка в долях кадра и ближняя глубина. */
		const frame = (points: readonly Vec4[]) => {
			const flat = points.map((p) => p.xyz.div(max(p.w, 1e-4)).toConst());
			const low = flat.reduce<Node<'vec3'>>((a, b) => min(a, b), vec3(1e9));
			const high = flat.reduce<Node<'vec3'>>((a, b) => max(a, b), vec3(-1e9));
			const lo = low.toConst();
			const hi = high.toConst();
			return {
				from: vec2(lo.x.mul(0.5).add(0.5), hi.y.mul(-0.5).add(0.5)).toConst(),
				to: vec2(hi.x.mul(0.5).add(0.5), lo.y.mul(-0.5).add(0.5)).toConst(),
				near: lo.z,
				nearest: points.reduce<Float>((a, p) => min(a, p.w), float(1e9)).toConst(),
				farthest: points.reduce<Float>((a, p) => max(a, p.w), float(-1e9)).toConst(),
			};
		};
		const onScreen = (from: Node<'vec2'>, to: Node<'vec2'>) =>
			from.x.lessThan(1).and(from.y.lessThan(1)).and(to.x.greaterThan(0)).and(to.y.greaterThan(0));

		/** Смотрит ли пучок на камеру: иначе она позади всех его плоскостей. */
		const facing = (span: Node<'uvec4'>, low: Node<'vec3'>, high: Node<'vec3'>): Node<'bool'> => {
			const owner = span.z;
			const face = span.y.shiftRight(uint(8));
			const eye = vec3(bodyRow(owner, 5).w, bodyRow(owner, 6).w, bodyRow(owner, 7).w);
			const axis = face.shiftRight(uint(1));
			const along = (v: Node<'vec3'>): Float =>
				axis.equal(uint(0)).select(v.x, axis.equal(uint(1)).select(v.y, v.z));
			return face
				.bitAnd(uint(1))
				.equal(uint(1))
				.select(along(eye).greaterThan(along(low)), along(eye).lessThan(along(high)));
		};
		const boxOf = (id: Uint) => ({
			low: boxes.element(id.mul(uint(2))).xyz.toConst(),
			high: boxes.element(id.mul(uint(2)).add(uint(1))).xyz.toConst(),
		});

		/** Виден ли пучок хоть краем: 1 или 0. */
		const clusterVisible = (id: Uint, span: Node<'uvec4'>, late: boolean): Uint => {
			const owner = span.z;
			const visible = uint(0).toVar();
			const { low, high } = boxOf(id);
			If(facing(span, low, high), () => {
				const size = high.sub(low);
				const base = clipOf(owner).mul(vec4(low, 1)).toConst();
				const dx = bodyRow(owner, 0).mul(size.x).toConst();
				const dy = bodyRow(owner, 1).mul(size.y).toConst();
				const dz = bodyRow(owner, 2).mul(size.z).toConst();
				const box = frame(
					CORNERS.map(
						(c) =>
							base
								.add(dx.mul(c & 1))
								.add(dy.mul((c >> 1) & 1))
								.add(dz.mul(c >> 2))
								.toConst() as unknown as Vec4,
					),
				);
				If(box.nearest.lessThan(0.1), () => {
					// Пучок у самой камеры или вокруг неё: рамка на экране не определена.
					visible.assign(box.farthest.greaterThan(0.1).select(uint(1), uint(0)));
				}).ElseIf(onScreen(box.from, box.to), () => {
					visible.assign(uint(1));
					if (late)
						If(covered(box.from, box.to, box.near), () => {
							visible.assign(uint(0));
						});
				});
			});
			return visible;
		};

		/** Видна ли грань: смотрит на камеру, накрывает хоть один пиксель и ничем не закрыта. */
		const quadVisible = (span: Node<'uvec4'>, index: Uint): Uint => {
			const owner = span.z;
			const visible = uint(0).toVar();
			const quad = loadQuad(store, int(span.x.add(index))).toConst() as unknown as Node<'uvec2'>;
			const { origin, u: across, v: up, width, height, normal } = quadPlane(quad).fields;
			const eye = vec3(bodyRow(owner, 5).w, bodyRow(owner, 6).w, bodyRow(owner, 7).w);
			If(dot(eye.sub(origin), normal).greaterThan(0), () => {
				const clip = clipOf(owner);
				const a = clip.mul(vec4(origin, 1)).toConst() as unknown as Vec4;
				const du = clip.mul(vec4(across.mul(width), 0)).toConst() as unknown as Vec4;
				const dv = clip.mul(vec4(up.mul(height), 0)).toConst() as unknown as Vec4;
				const b = a.add(du).toConst() as unknown as Vec4;
				const { from, to, near, nearest, farthest } = frame([
					a,
					b,
					a.add(dv).toConst() as unknown as Vec4,
					b.add(dv).toConst() as unknown as Vec4,
				]);
				If(nearest.lessThan(0.1), () => {
					visible.assign(farthest.greaterThan(0.1).select(uint(1), uint(0)));
				}).ElseIf(onScreen(from, to), () => {
					// Центры пикселей лежат на половинках: между ними грань не оставит следа.
					const first = from
						.mul(this.size)
						.sub(0.5 + PIXEL_SLACK)
						.ceil();
					const last = to
						.mul(this.size)
						.sub(0.5 - PIXEL_SLACK)
						.floor();
					If(first.x.lessThanEqual(last.x).and(first.y.lessThanEqual(last.y)), () => {
						visible.assign(covered(from, to, near).select(uint(0), uint(1)));
					});
				});
			});
			return visible;
		};

		const spanAt = (id: Uint) => spans.element(id).toConst() as unknown as Node<'uvec4'>;
		/** Все грани пучка. */
		const everyQuad = (count: Uint) => uint(0xffffffff).shiftRight(uint(CLUSTER_QUADS).sub(count));

		/** Первый заход: грани, которые были видны в прошлом кадре. */
		const recall = Fn(() => {
			const id = clusterId();
			const span = spanAt(id);
			const count = span.y.bitAnd(uint(255)).toConst() as unknown as Uint;
			const bits = this.everything
				.greaterThan(0)
				.select(everyQuad(count), atomicLoad(seen.element(id)) as unknown as Uint)
				.toVar() as unknown as Uint;
			// Хвост блока, где пучков уже нет.
			If(count.equal(uint(0)), () => {
				bits.assign(uint(0));
			});
			If(bits.notEqual(uint(0)).and(this.everything.equal(0)), () => {
				If(clusterVisible(id, span, false).equal(uint(0)), () => {
					bits.assign(uint(0));
				});
			}).ElseIf(bits.notEqual(uint(0)), () => {
				// Мир собирается: кусочки ещё в воздухе, выше своих мест. Боковые грани при этом остаются
				// в своих плоскостях, а вот низ летящего кусочка виден и тогда, когда потом будет скрыт.
				const { low, high } = boxOf(id);
				const bottom = span.y.shiftRight(uint(8)).equal(uint(2));
				If(bottom.or(facing(span, low, high)).not(), () => {
					bits.assign(uint(0));
				});
			});
			If(bits.notEqual(uint(0)), () => {
				const slot = (
					atomicAdd(counts.element(uint(0)), countOneBits(bits) as never) as unknown as Uint
				).toVar();
				Loop({ start: uint(0), end: count, type: 'uint', condition: '<' }, ({ i }) => {
					If(bits.shiftRight(i).bitAnd(uint(1)).equal(uint(1)), () => {
						list.element(slot).assign(id.add(uint(1)).shiftLeft(uint(QUAD_BITS)).bitOr(i));
						slot.addAssign(uint(1));
					});
				});
			});
		})().compute(clusters, [BLOCK]);

		/** Второй заход, пучки: какие из них не закрыты целиком. */
		const sift = Fn(() => {
			const id = clusterId();
			const span = spanAt(id);
			const count = span.y.bitAnd(uint(255));
			If(count.equal(uint(0)), () => {})
				.ElseIf(this.everything.greaterThan(0), () => {
					atomicStore(seen.element(id), everyQuad(count) as never);
				})
				.Else(() => {
					If(clusterVisible(id, span, true).equal(uint(1)), () => {
						const slot = atomicAdd(counts.element(uint(2)), uint(1)) as unknown as Uint;
						open.element(slot).assign(id);
					}).Else(() => {
						atomicStore(seen.element(id), uint(0));
					});
				});
		})().compute(clusters, [BLOCK]);

		/** Второй заход, грани открытых пучков: поток на грань, чтобы работа делилась поровну. */
		const inspect = Fn(() => {
			const place = instanceIndex.shiftRight(uint(QUAD_BITS));
			const index = instanceIndex.bitAnd(uint(CLUSTER_QUADS - 1));
			If(place.lessThan(atomicLoad(counts.element(uint(2))) as unknown as Uint), () => {
				const id = (open.element(place) as unknown as Uint).toConst() as unknown as Uint;
				const span = spanAt(id);
				If(index.lessThan(span.y.bitAnd(uint(255))), () => {
					const now = quadVisible(span, index).toConst() as unknown as Uint;
					const mask = atomicLoad(seen.element(id)) as unknown as Uint;
					const was = mask.shiftRight(index).bitAnd(uint(1));
					If(now.notEqual(was), () => {
						atomicXor(seen.element(id), uint(1).shiftLeft(index) as never);
						If(now.equal(uint(1)), () => {
							const slot = atomicAdd(counts.element(uint(1)), uint(1)) as unknown as Uint;
							list
								.element(slot.add(middle.element(uint(0)) as unknown as Uint))
								.assign(id.add(uint(1)).shiftLeft(uint(QUAD_BITS)).bitOr(index));
						});
					});
				});
			});
		})().compute(groups, [GROUP]);
		const share = Fn(() => {
			const total = atomicLoad(counts.element(uint(2))) as unknown as Uint;
			const threads = total.mul(uint(CLUSTER_QUADS));
			const needed = threads
				.add(uint(GROUP - 1))
				.div(uint(GROUP))
				.toConst();
			const rows = needed.add(uint(GROUPS_IN_ROW - 1)).div(uint(GROUPS_IN_ROW));
			groupCount
				.element(uint(0))
				.assign(rows.greaterThan(uint(1)).select(uint(GROUPS_IN_ROW), needed));
			// Лишние группы последнего ряда увидят, что пучков для них нет.
			groupCount.element(uint(1)).assign(rows);
		})().compute(1, [1]);

		const depth = this.depth;
		const levels = this.levels.map((_, i) => this.gridAt(int(i)));
		/** Самая дальняя глубина в каждой плитке кадра. */
		const ground = Fn(() => {
			const width = uint(levels[0].x);
			const at = vec2(float(instanceIndex.mod(width)), float(instanceIndex.div(width)));
			const corner = at.mul(TILE).toConst();
			const far = vec4(0).toVar();
			// За одно обращение видеокарта отдаёт четыре соседние точки.
			for (let y = 1; y < TILE; y += 2)
				for (let x = 1; x < TILE; x += 2) {
					const uv = corner.add(vec2(x, y)).div(this.size);
					far.assign(max(far, texture(depth, uv).gather() as unknown as Vec4));
				}
			tiles.element(instanceIndex).assign(max(max(far.x, far.y), max(far.z, far.w)));
		})().compute(1);
		const upper = levels.slice(1).map((to, i) =>
			Fn(() => {
				const from = levels[i];
				const width = uint(to.x);
				const at = vec2(float(instanceIndex.mod(width)), float(instanceIndex.div(width)));
				const last = from.xy.sub(1);
				const cell = (x: number, y: number): Float => {
					const p = min(at.mul(2).add(vec2(x, y)), last);
					return tiles.element(uint(from.z.add(p.y.mul(from.x)).add(p.x))) as unknown as Float;
				};
				const far = max(max(cell(0, 0), cell(1, 0)), max(cell(0, 1), cell(1, 1)));
				tiles.element(uint(to.z).add(instanceIndex)).assign(far);
			})().compute(1),
		);

		/** Рисует грани, отобранные в один из заходов: цвет пикселя — номер грани. */
		const draw = (late: boolean): Scene => {
			const start = late ? (middleRead.element(uint(0)) as unknown as Uint) : uint(0);
			const at = instanceIndex.mul(uint(CLUSTER_QUADS)).add(uint(vertexIndex).shiftRight(uint(2)));
			const code = (listRead.element(at.add(start)) as unknown as Uint).toVar();
			const cluster = code.shiftRight(uint(QUAD_BITS)).sub(uint(1));
			const span = spans.element(code.equal(uint(0)).select(uint(0), cluster)).toVar();
			const { x: base, z: owner } = span as unknown as Node<'uvec4'>;
			const quad = loadQuad(
				store,
				int(base.add(code.bitAnd(uint(CLUSTER_QUADS - 1)))),
			).toVar() as unknown as Node<'uvec2'>;
			const v = quadVertex(quad, int(vertexIndex));
			const traits = bodyRow(owner, 4).toConst() as unknown as Vec4;
			const place = assembledVertex(v.position, v.center, unpackPlace(traits.w), traits.y, u);
			const material = new NodeMaterial();
			material.fog = false;
			material.lights = false;
			material.blending = NoBlending;
			material.vertexNode = code
				.notEqual(uint(0))
				.select(clipOf(owner).mul(vec4(place, 1)), vec4(2, 2, 2, 1));
			material.fragmentNode = unpackUnorm4x8(
				varying(code).setInterpolation(InterpolationSamplingType.FLAT) as unknown as Uint,
			);
			const mesh = new Mesh(clusterGeometry(args, late ? 20 : 0), material);
			mesh.frustumCulled = false;
			const scene = new Scene();
			scene.matrixWorldAutoUpdate = false;
			scene.add(mesh);
			return scene;
		};
		const scenes = [draw(false), draw(true)];
		const ends = [finish(false), finish(true)];

		const culls = [recall, sift];
		const material = this.createSurface(spans as never, bodyRow);
		return {
			buffers,
			early: [reset, recall, ends[0]],
			late: [ground, ...upper, sift, share, inspect, ends[1]],
			culls,
			levels: [ground, ...upper],
			scenes,
			material,
			dispose() {
				for (const node of [reset, ...culls, share, inspect, ...ends, ground, ...upper])
					node.dispose();
				for (const scene of scenes) {
					const mesh = scene.children[0] as Mesh;
					mesh.geometry.dispose();
					(mesh.material as NodeMaterial).dispose();
				}
				material.dispose();
			},
		};
	}

	/** Материал вокселей, который узнаёт грань под пикселем из номера, а место — лучом из камеры. */
	private createSurface(
		spans: { element(index: Uint): Node<'uvec4'> },
		bodyRow: (index: Uint, row: number) => Vec4,
	): VoxelMaterial {
		const { uniforms: u, quads: store } = this.shading;
		const pixel = ivec2(screenCoordinate.xy);
		const code = uint(
			packUnorm4x8(textureLoad(this.target.texture, pixel)) as unknown as Uint,
		).toVar() as unknown as Uint;
		const cluster = code.shiftRight(uint(QUAD_BITS)).sub(uint(1));
		const span = spans.element(cluster).toVar() as unknown as Node<'uvec4'>;
		const quad = loadQuad(
			store,
			int(span.x.add(code.bitAnd(uint(CLUSTER_QUADS - 1)))),
		).toVar() as unknown as Node<'uvec2'>;
		const traits = bodyRow(span.z, 4).toVar() as unknown as Vec4;
		const rows = [5, 6, 7].map((r) => bodyRow(span.z, r).toVar() as unknown as Vec4);
		const worldScale = traits.y;

		const plane = quadPlane(quad);
		const start = unpackPlace(traits.w).toVar() as unknown as Node<'vec3'>;
		const { grow, lift } = assembling(plane.center, start, worldScale, u);
		const ndc = screenCoordinate.xy.div(this.size).mul(vec2(2, -2)).add(vec2(-1, 1));
		const toView = vec3(ndc.mul(this.lens), -1);
		const toWorld = cameraWorldMatrix.mul(vec4(toView, 0)).xyz.toVar();
		const direction = vec3(
			dot(rows[0].xyz, toWorld),
			dot(rows[1].xyz, toWorld),
			dot(rows[2].xyz, toWorld),
		).toVar();
		const eye = vec3(rows[0].w, rows[1].w, rows[2].w).sub(vec3(0, lift, 0));
		const t = dot(plane.origin.sub(eye), plane.normal).div(dot(direction, plane.normal)).toVar();
		const hit = eye.add(direction.mul(t)).sub(plane.center).div(max(grow, 1e-3));
		const local = plane.center
			.add(clamp(hit, plane.half.negate(), plane.half))
			.toVar() as unknown as Node<'vec3'>;
		const surface = quadSurface(quad, local, plane.fields);
		// Обратная матрица поворота — транспонированная, поэтому нормаль берём прямо из её строк.
		const worldNormal = normalize(
			rows[0].xyz
				.mul(plane.normal.x)
				.add(rows[1].xyz.mul(plane.normal.y))
				.add(rows[2].xyz.mul(plane.normal.z)),
		);
		const world = cameraPosition.add(toWorld.mul(t)).toVar() as unknown as Node<'vec3'>;
		const view = toView.mul(t).toVar() as unknown as Node<'vec3'>;
		const material = createVoxelMaterial('opaque', this.shading, {
			...surface,
			local,
			start,
			world,
			view,
			worldNormal,
			row: int(traits.x),
			isWorld: step(0.01, worldScale),
		});
		// Переменную three объявляет там, где она понадобилась впервые, а это может оказаться внутри
		// ветвления. Поэтому всё общее считаем в самом начале.
		const shared = [
			code,
			span,
			quad,
			traits,
			...rows,
			start,
			toWorld,
			direction,
			t,
			local,
			world,
			view,
		];
		const setupClipping = material.setupClipping.bind(material);
		material.setupClipping = (builder) => {
			const { stack } = builder as unknown as { stack: { addToStack(node: Node): void } };
			for (const node of shared) stack.addToStack(node as unknown as Node);
			return setupClipping(builder);
		};
		// Глубина в проходе сцены уже готова (см. `createPipeline`). Треугольник стоит на дальней
		// плоскости и виден лишь там, где есть что-то ближе, то есть воксель: пустое небо не
		// закрашиваем.
		material.vertexNode = vec4(positionGeometry.xy, 1, 1);
		material.depthFunc = GreaterDepth;
		material.depthWrite = false;
		return material;
	}

	/** Рисует номера видимых граней; закрасит их `surface` вместе со сценой. */
	render(camera: PerspectiveCamera, groups: readonly VoxelGroup[]): void {
		const { renderer } = this;
		const { x: width, y: height } = renderer.getDrawingBufferSize(this.drawing);
		this.resize(width, height);
		if (camera.coordinateSystem !== WebGPUCoordinateSystem) {
			camera.coordinateSystem = WebGPUCoordinateSystem;
			camera.updateProjectionMatrix();
		}
		camera.updateMatrixWorld();
		this.everything.value = this.shading.uniforms.assembly.value < 1 ? 1 : 0;
		this.collect(groups);
		this.pose(camera, groups);
		this.surface.visible = this.placed.length > 0;
		if (!this.surface.visible) return;

		const { early, late, scenes } = this.program;
		void renderer.compute(early as never);
		const state = RendererUtils.resetRendererState(renderer, this.state);
		renderer.setClearColor(0x000000, 0);
		renderer.setRenderTarget(this.target);
		renderer.render(scenes[0], camera);
		void renderer.compute(late as never);
		renderer.autoClear = false;
		renderer.render(scenes[1], camera);
		RendererUtils.restoreRendererState(renderer, state);
	}

	/** Сколько всего будет в мире, который ещё грузится: программы не придётся собирать дважды. */
	expect(most: { clusters: number; quads: number; bodies: number }): void {
		this.expected = most;
	}

	/** Прежний проход сцены освободил и общую глубину: следующий кадр заведёт её заново. */
	forget(): void {
		this.target.dispose();
	}

	private resize(width: number, height: number): void {
		// Проход сцены, получив глубину, считает её своей, а размер у неё меняется здесь.
		this.depth.renderTarget = this.target;
		if (this.target.width === width && this.target.height === height && this.structure) return;
		this.target.setSize(width, height);
		this.size.value.set(width, height);
		let start = 0;
		this.levels.forEach((grid, level) => {
			const side = TILE * 2 ** level;
			grid.set(Math.ceil(width / side), Math.ceil(height / side), start, side);
			start += grid.x * grid.y;
		});
		this.countTiles();
	}

	private gridAt(level: Node<'int'>): Vec4 {
		return this.grids.element(level) as unknown as Vec4;
	}

	private countTiles(): void {
		this.program.levels.forEach((node, level) => {
			const { x, y } = this.levels[level];
			node.count = x * y;
		});
	}

	/** Собирает пучки всех тел, если состав сцены изменился. */
	private collect(groups: readonly VoxelGroup[]): void {
		const structure = groups.map((g) => `${g.id}:${g.bodies.length}`).join('|');
		if (structure === this.structure) return;
		this.structure = structure;
		let clusters = BLOCK;
		let bodies = 0;
		let quads = 0;
		for (const group of groups)
			for (const body of group.bodies) {
				bodies++;
				for (const part of body.solid) {
					clusters += Math.ceil(part.clusters.count / BLOCK) * BLOCK;
					quads += part.clusters.quads;
				}
			}
		const { buffers } = this.program;
		const most = {
			clusters: Math.max(clusters, this.expected.clusters),
			bodies: Math.max(bodies, this.expected.bodies),
			quads: Math.max(quads, this.expected.quads),
		};
		if (
			most.clusters > buffers.clusters ||
			most.bodies > buffers.bodies ||
			most.quads > buffers.quads
		) {
			const old = this.program;
			this.program = this.build(
				room(buffers.clusters, most.clusters),
				room(buffers.bodies, most.bodies),
				room(buffers.quads, most.quads),
			);
			this.surface.material = this.program.material;
			old.dispose();
			this.countTiles();
		}
		const { boxes, spans, seen } = this.program.buffers;
		let at = 0;
		let index = 0;
		this.placed = [];
		for (const group of groups)
			for (const body of group.bodies) {
				const placed: Placed[] = [];
				this.placed.push(placed);
				for (const part of body.solid) {
					const { base, clusters: list } = part;
					const blocks = Math.ceil(list.count / BLOCK);
					placed.push({ part, first: at / BLOCK, blocks });
					for (let i = 0; i < list.count; i++, at++) {
						for (let k = 0; k < 3; k++) {
							boxes.array[at * 8 + k] = list.boxes[i * 6 + k];
							boxes.array[at * 8 + 4 + k] = list.boxes[i * 6 + 3 + k];
						}
						spans.array[at * 4] = base + list.spans[i * 2];
						spans.array[at * 4 + 1] = list.spans[i * 2 + 1];
						spans.array[at * 4 + 2] = index;
					}
					for (; at % BLOCK !== 0; at++) spans.array[at * 4 + 1] = 0;
				}
				index++;
			}
		this.vacant = at / BLOCK;
		for (let i = 0; i < BLOCK; i++, at++) spans.array[at * 4 + 1] = 0;
		upload(boxes, at * 8);
		upload(spans, at * 4);
		// Кто виден, пока неизвестно: первый кадр целиком нарисует второй заход.
		upload(seen, at);
	}

	/** Матрицы тел на этот кадр и список блоков, которые могут быть видны. */
	private pose(camera: PerspectiveCamera, groups: readonly VoxelGroup[]): void {
		const { body: attribute, blocks } = this.program.buffers;
		const list = blocks.array as Uint32Array;
		let listed = 0;
		let index = 0;
		const data = attribute.array as Float32Array;
		const eye = camera.position;
		const projection = camera.projectionMatrix.elements;
		this.lens.value.set(1 / projection[0], 1 / projection[5]);
		this.toClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
		this.frustum.setFromProjectionMatrix(this.toClip, camera.coordinateSystem);
		let at = 0;
		for (const group of groups)
			for (const { frame, shown } of group.bodies) {
				const placed = this.placed[index++];
				if (frame && shown) {
					this.matrix.multiplyMatrices(this.toClip, frame.matrixWorld).toArray(data, at);
					const { y: row, z: worldScale, w: place } = frame.geometry.userData.quads;
					data[at + 16] = row;
					data[at + 17] = worldScale;
					data[at + 19] = place;
					const e = this.matrix.copy(frame.matrixWorld).invert().elements;
					for (let r = 0; r < 3; r++) {
						const to = at + 20 + r * 4;
						data[to] = e[r];
						data[to + 1] = e[r + 4];
						data[to + 2] = e[r + 8];
						data[to + 3] = e[r] * eye.x + e[r + 4] * eye.y + e[r + 8] * eye.z + e[r + 12];
					}
					for (const { part, first, blocks: count } of placed) {
						const { face, plane, sphere } = part;
						// Пока мир собирается, кусочки летят мимо своих мест: берём всё.
						if (this.everything.value === 0) {
							if (face >= 0 && !facesEye(face, plane, data[at + 23 + (face >> 1) * 4])) continue;
							this.sphere.copy(sphere).applyMatrix4(frame.matrixWorld);
							if (!this.frustum.intersectsSphere(this.sphere)) continue;
						}
						for (let i = 0; i < count; i++) list[listed++] = first + i;
					}
				}
				at += BODY_FLOATS;
			}
		if (at > 0) upload(attribute, at);
		if (listed === 0) list[listed++] = this.vacant;
		upload(blocks, listed);
		for (const node of this.program.culls) node.count = listed * BLOCK;
	}

	dispose(): void {
		this.program.dispose();
		this.surface.removeFromParent();
		this.surface.geometry.dispose();
		this.target.dispose();
		this.depth.dispose();
	}
}

/** Самый большой буфер, который отдаёт видеокарта, байт. */
function storageLimit(renderer: WebGPURenderer): number {
	const { device } = renderer.backend as { device?: { limits: Record<string, number> } };
	return device?.limits.maxStorageBufferBindingSize ?? 2 ** 27;
}

/** Место с запасом: растёт вдвое. */
const room = (had: number, need: number): number =>
	need <= had ? had : 2 ** Math.ceil(Math.log2(need));

/** Отправляет на видеокарту только занятое начало буфера. */
function upload(attribute: StorageBufferAttribute, count: number): void {
	attribute.clearUpdateRanges();
	attribute.addUpdateRange(0, count);
	attribute.needsUpdate = true;
}
