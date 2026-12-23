import { renderGroup, uniform } from 'three/tsl';
import { Color, type UniformNode, type Vector3 } from 'three/webgpu';

// Общая на кадр группа: иначе three держит копию каждого значения у каждого меша.
export const floatUniform = (value: number) => uniform(value).setGroup(renderGroup);
export const colorUniform = (value: Color) => uniform(value).setGroup(renderGroup);
export const vec3Uniform = (value: Vector3) => uniform(value).setGroup(renderGroup);

export type FloatUniform = ReturnType<typeof floatUniform>;
export type ColorUniform = ReturnType<typeof colorUniform>;
export type Vec3Uniform = UniformNode<'vec3', Vector3>;

/** Общие для материалов, неба и частиц параметры атмосферы; обновляются раз в кадр. */
export interface AtmosphereUniforms {
	/** Часы анимации, секунды. */
	time: FloatUniform;
	/** Ночной коэффициент 0..1. */
	night: FloatUniform;
	/** Множитель свечения материалов. */
	emissiveScale: FloatUniform;
	/** Цвет горизонта (для френеля воды). */
	horizon: ColorUniform;
	/** 1 — волны на воде, 0 — плоская вода (качество low). */
	waves: FloatUniform;
	/** Рассеянный свет неба и земли (цвет × яркость) — как у HemisphereLight сцены. */
	hemiSky: ColorUniform;
	hemiGround: ColorUniform;
	/** Свет, который поверхности отражают друг на друга: небо + доля солнца. */
	bounceLight: ColorUniform;
	/** Сезоны: 0..1. */
	spring: FloatUniform;
	autumn: FloatUniform;
	winter: FloatUniform;
	/** Сборка мира из кусочков: 0 — пусто, 1 — собран. */
	assembly: FloatUniform;
	/** Высота мира — для порядка сборки. */
	worldHeight: FloatUniform;
}

export function createAtmosphereUniforms(): AtmosphereUniforms {
	return {
		time: floatUniform(0),
		night: floatUniform(0),
		emissiveScale: floatUniform(1),
		horizon: colorUniform(new Color('#bcd8f5')),
		waves: floatUniform(1),
		hemiSky: colorUniform(new Color('#ffffff')),
		hemiGround: colorUniform(new Color('#808080')),
		bounceLight: colorUniform(new Color('#ffffff')),
		spring: floatUniform(0),
		autumn: floatUniform(0),
		winter: floatUniform(0),
		assembly: floatUniform(1),
		worldHeight: floatUniform(64),
	};
}
