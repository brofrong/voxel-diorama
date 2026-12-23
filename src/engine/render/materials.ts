import {
	color,
	cos,
	dot,
	float,
	floor,
	fract,
	hash,
	int,
	ivec2,
	max,
	mix,
	modelWorldMatrix,
	mx_noise_float,
	normalize,
	normalView,
	oneMinus,
	positionViewDirection,
	pow,
	saturate,
	smoothstep,
	step,
	textureLoad,
	transformNormalToView,
	varying,
	vec3,
	vec4,
} from 'three/tsl';
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu';

import type { BaseStyle } from '../types.ts';
import type { PaletteAtlas } from './palette-atlas.ts';
import { quadNodes } from './quads.ts';
import type { AtmosphereUniforms } from './uniforms.ts';
import type { VolumeLight } from './volume-light.ts';

export type VoxelLayer = 'opaque' | 'water' | 'glass';

const WAVE_AMPLITUDE = 0.08;

/** Френель: 0 при взгляде в лоб, 1 по касательной. */
const fresnel = () => pow(oneMinus(saturate(dot(normalView, positionViewDirection))), 3);

const SNOW = '#eef4ff';
const ICE = '#cfe6f5';

/** Случайные числа вокселя: одинаковы на всех его гранях. */
function voxelNoise(cell: Node<'vec3'>) {
	const h1 = hash(cell.x.add(hash(cell.y.add(hash(cell.z).mul(65536))).mul(65536)));
	const h2 = hash(h1.mul(65536).add(17));
	// Крупные пятна (~10 вокселей), чтобы большие поля не выглядели ровной «рябью».
	const patch = mx_noise_float(cell.mul(0.09));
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

export interface WorldShading {
	uniforms: AtmosphereUniforms;
	palette: PaletteAtlas;
	volume: VolumeLight;
}

export function createVoxelMaterial(
	layer: VoxelLayer,
	{ uniforms: u, palette, volume }: WorldShading,
): MeshStandardNodeMaterial {
	const material = new MeshStandardNodeMaterial({
		metalness: 0,
		roughness: layer === 'opaque' ? 0.9 : layer === 'water' ? 0.15 : 0.05,
	});
	const quad = quadNodes();
	const texel = (offset: number) =>
		textureLoad(palette.texture, ivec2(quad.material.mul(int(2)).add(int(offset)), quad.row));
	const look = varying(texel(0));
	const traits = varying(texel(1));
	const emission = look.w;
	const albedo = look.xyz;

	// Сборка мира: кусочки падают на свои места снизу вверх, каждый со своей задержкой.
	const place = quad.center.mul(quad.worldScale);
	const order = place.y
		.div(u.worldHeight)
		.mul(0.6)
		.add(hash(floor(place.x.div(6)).add(floor(place.z.div(6)).mul(57))).mul(0.25));
	const settle = saturate(u.assembly.mul(1.15).sub(order).div(0.3));
	const away = pow(oneMinus(settle), 3);
	const assembled = quad.center
		.add(quad.position.sub(quad.center).mul(smoothstep(0, 0.6, settle)))
		.add(vec3(0, away.mul(u.worldHeight).mul(0.6).div(max(quad.worldScale, 0.01)), 0));
	material.positionNode = quad.worldScale
		.greaterThan(0)
		.and(u.assembly.lessThan(1))
		.select(assembled, quad.position);

	const normal = normalize(quad.normal);
	const local = varying(quad.position);
	const world = varying(modelWorldMatrix.mul(vec4(quad.position, 1)).xyz);
	const worldNormal = normalize(varying(modelWorldMatrix.mul(vec4(quad.normal, 0)).xyz));
	const lit = volume.at(world, worldNormal);
	material.lightMapNode = lit.light;

	// Центр грани сдвигаем на полшага внутрь — попадаем ровно в свой воксель; +4096 — чтобы
	// отрицательные координаты не ломали беззнаковый хеш. Координаты — воксели меша: у мира
	// это мировые воксели, у сущностей — воксели модели (шум «приклеен» к модели).
	const cell = floor(local.sub(normal.mul(0.5))).add(4096);
	const noise = voxelNoise(cell);
	const base = shadeVariation(albedo, traits.x, noise).mul(quad.ao);
	material.emissiveNode = albedo.mul(emission).mul(u.emissiveScale);

	if (layer === 'opaque') {
		const seasonal = seasonFoliage(base, traits.y, noise, u);
		// Снег ложится сверху и только туда, откуда видно небо: под крышами и в пещерах сухо.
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
		material.colorNode = mix(seasonal, color(SNOW).mul(quad.ao.mul(0.4).add(0.6)), snow);
		material.normalNode = transformNormalToView(normal);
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
	material.normalNode = transformNormalToView(normal);
	material.colorNode = base;
	material.opacityNode = float(0.35).add(fresnel().mul(0.4));
	return material;
}

export function createWorldMaterials(
	shading: WorldShading,
): Record<VoxelLayer, MeshStandardNodeMaterial> {
	return {
		opaque: createVoxelMaterial('opaque', shading),
		water: createVoxelMaterial('water', shading),
		glass: createVoxelMaterial('glass', shading),
	};
}

export function createBaseMaterial(style: Exclude<BaseStyle, 'none'>): MeshStandardNodeMaterial {
	return new MeshStandardNodeMaterial({
		color: style === 'wood' ? '#6b4a2f' : '#5d5f66',
		roughness: 0.85,
		metalness: 0,
	});
}
