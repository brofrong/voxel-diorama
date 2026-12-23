import { clamp, dot, float, length, max, mix, saturate, smoothstep, texture3D } from 'three/tsl';
import {
	ClampToEdgeWrapping,
	Data3DTexture,
	LinearFilter,
	type Node,
	RGBAFormat,
	UnsignedByteType,
	Vector3,
} from 'three/webgpu';

import type { Vec3 } from '../types.ts';
import { bounceDims, type LightVolume } from '../voxel/light-volume.ts';
import { type AtmosphereUniforms, floatUniform, vec3Uniform } from './uniforms.ts';

function volumeTexture(data: Uint8Array, dims: Vec3): Data3DTexture {
	const texture = new Data3DTexture(data, dims[0], dims[1], dims[2]);
	texture.format = RGBAFormat;
	texture.type = UnsignedByteType;
	texture.minFilter = LinearFilter;
	texture.magFilter = LinearFilter;
	texture.wrapS = ClampToEdgeWrapping;
	texture.wrapT = ClampToEdgeWrapping;
	texture.wrapR = ClampToEdgeWrapping;
	texture.unpackAlignment = 1;
	texture.needsUpdate = true;
	return texture;
}

/** Открытое место без ламп: так светит мир, у которого карты света нет. */
const EMPTY: LightVolume = {
	cell: 1,
	dims: [1, 1, 1],
	glowScale: 0,
	glow: new Uint8Array([0, 0, 0, 255]),
	flow: new Uint8Array([128, 128, 128, 255]),
	bounce: new Uint8Array([0, 0, 0, 255]),
};

/** Запечённый свет на GPU: материалы берут отсюда рассеянный свет в точке мира. */
export class VolumeLight {
	private textures = [
		volumeTexture(EMPTY.glow, [1, 1, 1]),
		volumeTexture(EMPTY.flow, [1, 1, 1]),
		volumeTexture(EMPTY.bounce, [1, 1, 1]),
	];
	private readonly glow = texture3D(this.textures[0]);
	private readonly flow = texture3D(this.textures[1]);
	private readonly bounce = texture3D(this.textures[2]);
	private readonly extent = vec3Uniform(new Vector3(1, 1, 1));
	private readonly bounceExtent = vec3Uniform(new Vector3(1, 1, 1));
	private readonly glowScale = floatUniform(0);
	/** Отступ от грани в сторону воздуха, вокселей. */
	private readonly offset = floatUniform(1);
	private readonly present = floatUniform(0);
	/** Растёт со сменой текстур — см. `VoxelMaterial`. */
	version = 0;

	constructor(private readonly u: AtmosphereUniforms) {}

	set(volume: LightVolume | null): void {
		const v = volume ?? EMPTY;
		const half = bounceDims(v.dims);
		const next = [
			volumeTexture(v.glow, v.dims),
			volumeTexture(v.flow, v.dims),
			volumeTexture(v.bounce, half),
		];
		this.glow.value = next[0];
		this.flow.value = next[1];
		this.bounce.value = next[2];
		for (const texture of this.textures) texture.dispose();
		this.textures = next;
		this.extent.value.set(...v.dims).multiplyScalar(v.cell);
		this.bounceExtent.value.set(...half).multiplyScalar(v.cell * 2);
		this.glowScale.value = v.glowScale;
		this.offset.value = v.cell * 0.5;
		this.present.value = volume ? 1 : 0;
		this.version++;
	}

	/** Свет в точке: `sky` — видимость неба, `light` — поправка к рассеянному свету сцены. */
	at(world: Node<'vec3'>, normal: Node<'vec3'>): { sky: Node<'float'>; light: Node<'vec3'> } {
		const p = world.add(normal.mul(this.offset));
		// За краем мира карта кончается: плавно возвращаемся к открытому небу без ламп.
		const outside = length(p.sub(clamp(p, 0, this.extent)));
		const inside = this.present.mul(smoothstep(12, 1, outside));
		const g = this.glow.sample(p.div(this.extent));
		const sky = mix(float(1), g.a, inside);
		const fluence = g.rgb.mul(g.rgb).mul(this.glowScale).mul(inside);
		const flow = this.flow.sample(p.div(this.extent)).rgb.mul(2).sub(1);
		const focus = saturate(length(flow));
		const facing = max(
			0,
			dot(normal, flow.div(max(focus, 0.001)))
				.mul(0.8)
				.add(0.2),
		);
		const lamps = fluence.mul(mix(float(0.3), facing, focus)).mul(this.u.emissiveScale);
		const b = this.bounce.sample(p.div(this.bounceExtent)).rgb;
		const bounce = b.mul(b).mul(inside).mul(this.u.bounceLight);
		// HemisphereLight сцены светит всюду одинаково — вычитаем то, что закрыто от неба.
		const hemi = mix(this.u.hemiGround, this.u.hemiSky, normal.y.mul(0.5).add(0.5));
		return { sky, light: lamps.add(bounce).add(hemi.mul(sky.sub(1))) };
	}

	dispose(): void {
		for (const texture of this.textures) texture.dispose();
	}
}
