import {
	abs,
	cameraViewMatrix,
	color,
	context,
	cos,
	dot,
	float,
	floor,
	Fn,
	fract,
	hash,
	If,
	int,
	ivec2,
	max,
	mix,
	modelWorldMatrix,
	normalize,
	normalView,
	oneMinus,
	positionLocal,
	positionViewDirection,
	pow,
	saturate,
	smoothstep,
	step,
	texture3D,
	textureLoad,
	transformNormalToView,
	uint,
	vec2,
	vec3,
	vec4,
} from 'three/tsl';
import {
	Data3DTexture,
	LinearFilter,
	MeshLambertNodeMaterial,
	MeshStandardNodeMaterial,
	type Node,
	type NodeMaterial,
	RedFormat,
	RepeatWrapping,
} from 'three/webgpu';

import type { BaseStyle } from '../types.ts';
import type { VoxelLayer } from '../voxel/parts.ts';
import { PATCH_PERIOD, PATCH_SCALE, patchTexels } from '../voxel/patches.ts';
import type { PaletteAtlas } from './palette-atlas.ts';
import type { QuadStore } from './quad-store.ts';
import { quadNodes, type QuadPixel } from './quads.ts';
import type { AtmosphereUniforms } from './uniforms.ts';
import type { VolumeLight } from './volume-light.ts';

export type VoxelMaterial = MeshLambertNodeMaterial | MeshStandardNodeMaterial;

const WAVE_AMPLITUDE = 0.08;

/** Френель: 0 при взгляде в лоб, 1 по касательной. */
const fresnel = () => pow(oneMinus(saturate(dot(normalView, positionViewDirection))), 3);

const SNOW = '#eef4ff';
const ICE = '#cfe6f5';

let patchTexture: Data3DTexture | null = null;

/** Куб шума — один на страницу. */
function patches(): Data3DTexture {
	if (patchTexture) return patchTexture;
	const { data, size } = patchTexels();
	const texture = new Data3DTexture(data, size, size, size);
	texture.format = RedFormat;
	texture.minFilter = texture.magFilter = LinearFilter;
	texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
	texture.unpackAlignment = 1;
	texture.needsUpdate = true;
	patchTexture = texture;
	return texture;
}

/** Случайные числа вокселя: одинаковы на всех его гранях. */
function voxelNoise(cell: Node<'vec3'>) {
	const h1 = hash(
		uint(cell.x)
			.mul(uint(73856093))
			.bitXor(uint(cell.y).mul(uint(19349663)))
			.bitXor(uint(cell.z).mul(uint(83492791))),
	).toConst();
	// Второе число — младшие разряды того же хеша: считать ещё один незачем.
	const h2 = fract(h1.mul(4096)).toConst();
	// Крупные пятна (~10 вокселей), чтобы большие поля не выглядели ровной «рябью».
	const patch = texture3D(patches(), cell.mul(PATCH_SCALE / PATCH_PERIOD))
		.r.mul(2)
		.sub(1);
	return { h1, h2, patch };
}

/**
 * Разброс оттенка между вокселями (`Material.vary`). Шум считается по номеру вокселя под
 * фрагментом, поэтому жадное слияние граней его не ломает и палитра не тратится на оттенки.
 */
function shadeVariation(
	tone: Node<'vec3'>,
	vary: Node<'float'>,
	{ h1, h2, patch }: ReturnType<typeof voxelNoise>,
) {
	const shade = max(float(0), float(1).add(vary.mul(h1.sub(0.5).mul(1.6).add(patch.mul(0.9)))));
	// Тёплый/холодный сдвиг: оттенок «дышит», а не только яркость.
	const warm = vary.mul(h2.sub(0.5).add(patch.mul(0.4))).mul(0.5);
	return tone.mul(shade).mul(vec3(float(1).add(warm), 1, float(1).sub(warm)));
}

/** Сезонная листва: осенью — охра, рыжий и багрянец пятнами, весной — сочная с цветами. */
function seasonFoliage(
	base: Node<'vec3'>,
	foliage: Node<'float'>,
	{ h1, h2, patch }: ReturnType<typeof voxelNoise>,
	u: AtmosphereUniforms,
) {
	const luma = dot(base, vec3(0.3, 0.6, 0.1))
		.mul(1.5)
		.add(0.03);
	const k = saturate(patch.mul(0.9).add(0.5).add(h1.sub(0.5).mul(0.5)));
	const fall = mix(
		mix(color('#c23a12'), color('#e8801a'), smoothstep(0.1, 0.5, k)),
		color('#f2bd35'),
		smoothstep(0.5, 0.95, k),
	).mul(luma.mul(1.9).add(0.15));
	const fresh = base.mul(vec3(1.12, 1.25, 0.8));
	const petal = mix(color('#ffd3e2'), color('#fff4c2'), step(0.5, fract(h1.mul(37))));
	const bloomed = mix(fresh, petal, step(0.965, h2));
	const faded = mix(vec3(luma.mul(0.5)), base, 0.45).mul(vec3(1.05, 0.98, 0.85));
	return mix(
		mix(mix(base, bloomed, foliage.mul(u.spring)), fall, foliage.mul(u.autumn)),
		faded,
		foliage.mul(u.winter),
	);
}

/** Решение three, пересобирать ли данные меша перед отрисовкой: в типах three его нет. */
interface RefreshCheck {
	hasNode: boolean;
	needsRefresh(renderObject: { object: { static: boolean } }, frame: unknown): number;
}

/**
 * Делает неподвижные меши (`object.static`) дешёвыми для процессора. Обычно three каждый кадр
 * заново собирает данные любого меша с TSL-узлами. У неподвижных своего меняется только
 * содержимое текстур, а его отмечает `texturesVersion`; всё остальное — общее на кадр.
 */
function refreshOnlyMoving(material: NodeMaterial, texturesVersion: () => number): void {
	const setup = material.setupObserver.bind(material);
	material.setupObserver = (builder) => {
		const observer = setup(builder) as ReturnType<typeof setup> & RefreshCheck;
		const needsRefresh = observer.needsRefresh.bind(observer);
		const seen = new WeakMap<object, number>();
		observer.needsRefresh = (renderObject, frame) => {
			const version = texturesVersion();
			const fresh = renderObject.object.static && seen.get(renderObject) === version;
			seen.set(renderObject, version);
			// Без этого признака three проверяет только общие данные кадра и цель отрисовки.
			observer.hasNode = !fresh;
			return needsRefresh(renderObject, frame);
		};
		return observer;
	};
}

/** Место пикселя в мире и относительно камеры. */
export interface PixelPlace {
	world: Node<'vec3'>;
	view: Node<'vec3'>;
}

export interface WorldShading {
	uniforms: AtmosphereUniforms;
	palette: PaletteAtlas;
	volume: VolumeLight;
	quads: QuadStore;
}

/**
 * Сборка мира: кусочки падают на свои места снизу вверх, каждый со своей задержкой. `grow` —
 * размер кусочка вокруг своего центра, `lift` — насколько он ещё высоко (в вокселях меша),
 * `start` — где начинается меш.
 * Сущности собираются вместе с миром, каждая от своего низа: окружение диорамы стоит вокруг неё
 * отдельными моделями и появляться должно так же.
 * Ветвление настоящее: у собранного мира это почти ничего не стоит.
 */
export function assembling(
	center: Node<'vec3'>,
	start: Node<'vec3'>,
	worldScale: Node<'float'>,
	u: AtmosphereUniforms,
): { grow: Node<'float'>; lift: Node<'float'> } {
	const state = Fn(() => {
		const result = vec2(1, 0).toVar();
		If(u.assembly.lessThan(1), () => {
			const size = abs(worldScale);
			const place = center.add(start).mul(size);
			// Декорация вокруг мира бывает вдвое выше него — собирается она за то же время.
			const order = saturate(place.y.div(u.worldHeight))
				.mul(0.6)
				.add(hash(floor(place.x.div(6)).add(floor(place.z.div(6)).mul(57))).mul(0.25));
			const settle = saturate(u.assembly.mul(1.15).sub(order).div(0.3));
			const away = pow(oneMinus(settle), 3);
			result.assign(vec2(smoothstep(0, 0.6, settle), away.mul(u.worldHeight).mul(0.6).div(size)));
		});
		return result;
	})().toVar();
	return { grow: state.x, lift: state.y };
}

/** Вершина с учётом сборки мира. */
export function assembledVertex(
	position: Node<'vec3'>,
	center: Node<'vec3'>,
	start: Node<'vec3'>,
	worldScale: Node<'float'>,
	u: AtmosphereUniforms,
): Node<'vec3'> {
	const { grow, lift } = assembling(center, start, worldScale, u);
	return center.add(position.sub(center).mul(grow)).add(vec3(0, lift, 0));
}

/**
 * Материал слоя. Обычно пиксель узнаёт о себе от вершин меша; `known` — когда это уже посчитано
 * заранее (см. `raster.ts`), тогда и вершин у материала нет.
 */
export function createVoxelMaterial(
	layer: VoxelLayer,
	{ uniforms: u, palette, volume, quads }: WorldShading,
	known?: QuadPixel & { view: Node<'vec3'> },
): VoxelMaterial {
	// Матовым вокселям хватает закона Ламберта: блик при шероховатости 0.9 не виден, а стоит
	// четверть кадра. Воде и стеклу он нужен.
	const material =
		layer === 'opaque'
			? new MeshLambertNodeMaterial()
			: new MeshStandardNodeMaterial({ metalness: 0, roughness: layer === 'water' ? 0.15 : 0.05 });
	refreshOnlyMoving(material, () => palette.version + volume.version + quads.version);
	const mesh = known ? null : quadNodes(quads);
	const quad = known ?? (mesh as NonNullable<typeof mesh>).pixel;
	const texel = (offset: number) =>
		textureLoad(palette.texture, ivec2(quad.material.mul(int(2)).add(int(offset)), quad.row));
	const look = texel(0);
	const traits = texel(1);
	const emission = look.w;
	const albedo = look.xyz;

	if (mesh) {
		material.positionNode = assembledVertex(
			mesh.position,
			mesh.center,
			mesh.start,
			mesh.worldScale,
			u,
		);
		// three перемножал бы матрицы вида и меша для каждой вершины; две проекции подряд дешевле.
		material.setupPositionView = () =>
			cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(positionLocal, 1))).xyz;
	}

	const { normal, local, start, world, worldNormal } = quad;
	const viewNormal = cameraViewMatrix.mul(vec4(worldNormal, 0)).xyz;
	const lit = volume.at(world, worldNormal);
	material.lightMapNode = lit.light;

	// Центр грани сдвигаем на полшага внутрь — попадаем ровно в свой воксель; +4096 — чтобы
	// отрицательные координаты не ломали беззнаковый хеш. Координаты — воксели меша: у мира
	// это мировые воксели, у сущностей — воксели модели (шум «приклеен» к модели).
	const cell = floor(local.sub(normal.mul(0.5)))
		.add(start)
		.add(4096);
	const noise = voxelNoise(cell);
	const base = shadeVariation(albedo, traits.x, noise).mul(quad.ao);
	material.emissiveNode = albedo.mul(emission).mul(u.emissiveScale);

	if (layer === 'opaque') {
		// Место пикселя восстанавливаем из `local`: каждая лишняя величина от вершины к пикселю —
		// это десятки мегабайт на кадр. Пока мир собирается, тени — как у собранного.
		material.receivedShadowPositionNode = world;
		const place: PixelPlace = {
			world,
			view: known?.view ?? cameraViewMatrix.mul(vec4(world, 1)).xyz,
		};
		material.contextNode = context({ positionView: place.view, place });
		const seasonal = Fn(() => {
			const tone = base.toVar();
			If(traits.y.mul(u.spring.add(u.autumn).add(u.winter)).greaterThan(0), () => {
				tone.assign(seasonFoliage(tone.toConst(), traits.y, noise, u));
			});
			return tone;
		})();
		// Снег ложится сверху и только туда, откуда видно небо: под крышами и в пещерах сухо.
		material.colorNode = Fn(() => {
			const tone = seasonal.toVar();
			If(u.winter.greaterThan(0), () => {
				const drift = lit.sky
					.mul(1.25)
					.sub(0.35)
					.add(noise.h1.sub(0.5).mul(0.35))
					.add(noise.patch.mul(0.25));
				const snow = u.winter
					.mul(step(0.5, worldNormal.y))
					.mul(quad.isWorld)
					.mul(step(emission, 0.01))
					.mul(smoothstep(0.05, 0.25, drift.sub(oneMinus(u.winter).mul(0.8))));
				tone.assign(mix(tone, color(SNOW).mul(quad.ao.mul(0.4).add(0.6)), snow));
			});
			return tone;
		})();
		material.normalNode = viewNormal;
		return material;
	}

	material.transparent = true;
	material.depthWrite = false;

	if (layer === 'water') {
		const isTop = step(0.5, normal.y);
		const p = world;
		const a1 = p.x.mul(0.45).add(u.time.mul(1.3));
		const a2 = p.z.mul(0.6).sub(u.time.mul(1.1)).add(p.x.mul(0.2));
		const a3 = p.x.add(p.z).mul(0.9).add(u.time.mul(2.1));
		const calm = oneMinus(u.winter);
		const amp = float(WAVE_AMPLITUDE).mul(u.waves).mul(isTop).mul(calm);
		// Волны только в нормалях: вершины не сдвигаем — у жадных квадов Т-стыки,
		// и сдвиг по синусу раскрывает между ними щели.
		const dx = cos(a1)
			.mul(0.45 * 0.5)
			.add(cos(a2).mul(0.2 * 0.35))
			.add(cos(a3).mul(0.9 * 0.15))
			.mul(amp);
		const dz = cos(a2)
			.mul(0.6 * 0.35)
			.add(cos(a3).mul(0.9 * 0.15))
			.mul(amp);
		const waveNormal = normalize(vec3(dx.negate(), 1, dz.negate()));
		material.normalNode = transformNormalToView(mix(normal, waveNormal, isTop));
		// Горизонт отражается только там, где видно небо: пещерное озеро остаётся тёмным.
		const reflective = mix(base, u.horizon, fresnel().mul(0.6).mul(lit.sky));
		const frozen = u.winter.mul(isTop).mul(lit.sky);
		material.colorNode = mix(reflective, color(ICE), frozen.mul(0.75));
		material.opacityNode = mix(float(0.78), float(0.95), frozen);
		return material;
	}

	// glass
	material.normalNode = viewNormal;
	material.colorNode = base;
	material.opacityNode = float(0.35).add(fresnel().mul(0.4));
	return material;
}

export function createWorldMaterials(shading: WorldShading): Record<VoxelLayer, VoxelMaterial> {
	return {
		opaque: createVoxelMaterial('opaque', shading),
		water: createVoxelMaterial('water', shading),
		glass: createVoxelMaterial('glass', shading),
	};
}

export function createBaseMaterial(style: Exclude<BaseStyle, 'none'>): MeshLambertNodeMaterial {
	return new MeshLambertNodeMaterial({ color: style === 'wood' ? '#6b4a2f' : '#5d5f66' });
}
