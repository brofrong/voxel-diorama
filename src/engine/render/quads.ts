import { attribute, float, int, positionGeometry, step, uint, varying, vec3 } from 'three/tsl';
import {
	BufferAttribute,
	type BufferGeometry,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Sphere,
	Vector3,
} from 'three/webgpu';

import { AO_CURVE, type QuadData } from '../voxel/mesher.ts';

/**
 * Геометрия из упакованных граней: один экземпляр = один прямоугольник, 8 байт. «Вершина»
 * хранит номер угла (x), строку палитры (y) и размер вокселя мира (z: 1 — мир, 1/4 — мелкие
 * детали, 0 — сущность: на неё не действуют снег и сборка мира).
 */
export function quadGeometry(
	quads: QuadData,
	paletteRow: number,
	worldScale: number,
): BufferGeometry {
	const geometry = new InstancedBufferGeometry();
	const base = new Float32Array(12);
	for (let k = 0; k < 4; k++) base.set([k, paletteRow, worldScale], k * 3);
	geometry.setAttribute('position', new BufferAttribute(base, 3));
	geometry.setIndex([0, 1, 2, 0, 2, 3]);
	geometry.setAttribute('quad', new InstancedBufferAttribute(quads, 2));
	geometry.instanceCount = quads.length / 2;
	geometry.boundingSphere = quadBounds(quads);
	return geometry;
}

/** Охватывающая сфера граней: без неё отсечение по кадру не работает (вершин в буфере нет). */
export function quadBounds(quads: QuadData): Sphere {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < quads.length; i += 2) {
		const a = quads[i];
		const b = quads[i + 1];
		const p = [a & 2047, (a >>> 11) & 2047, b & 2047];
		const d = ((b >>> 11) & 7) >> 1;
		const size = [0, 0, 0];
		size[(d + 1) % 3] = ((a >>> 22) & 31) + 1;
		size[(d + 2) % 3] = ((a >>> 27) & 31) + 1;
		for (let k = 0; k < 3; k++) {
			min[k] = Math.min(min[k], p[k]);
			max[k] = Math.max(max[k], p[k] + size[k]);
		}
	}
	const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
	return new Sphere(center, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
}

/** Вершинная распаковка грани (зеркало `unpackQuad`). Все узлы — для вершинного шейдера. */
export function quadNodes() {
	const quad = attribute('quad', 'uvec2');
	const a = quad.x;
	const b = quad.y;
	const bits = (value: typeof a, shift: number, mask: number) =>
		value.shiftRight(uint(shift)).bitAnd(uint(mask));

	const face = bits(b, 11, 7);
	const axis = face.shiftRight(uint(1));
	const positive = face.bitAnd(uint(1)).equal(uint(1));
	const levels = bits(b, 22, 255);
	const levelAt = (corner: number) => float(bits(levels, corner * 2, 3));
	const curve = (level: ReturnType<typeof levelAt>) =>
		level
			.lessThan(0.5)
			.select(
				AO_CURVE[0],
				level
					.lessThan(1.5)
					.select(AO_CURVE[1], level.lessThan(2.5).select(AO_CURVE[2], AO_CURVE[3])),
			);
	const c0 = curve(levelAt(0));
	const c1 = curve(levelAt(1));
	const c2 = curve(levelAt(2));
	const c3 = curve(levelAt(3));
	// Диагональ через более светлые углы — иначе AO даёт заметную анизотропию.
	const flip = c0.add(c2).lessThan(c1.add(c3)).select(int(1), int(0));
	const order = int(positionGeometry.x).add(flip).bitAnd(int(3));
	const corner = positive.select(order, int(4).sub(order).bitAnd(int(3)));

	const width = float(bits(a, 22, 31)).add(1);
	const height = float(bits(a, 27, 31)).add(1);
	const du = corner
		.equal(int(1))
		.or(corner.equal(int(2)))
		.select(width, float(0));
	const dv = corner.greaterThan(int(1)).select(height, float(0));
	// Ось грани 0 → (u, v) = (y, z); 1 → (z, x); 2 → (x, y).
	const spread = (u: typeof du, v: typeof du) =>
		axis
			.equal(uint(0))
			.select(vec3(0, u, v), axis.equal(uint(1)).select(vec3(v, 0, u), vec3(u, v, 0)));
	const origin = vec3(float(bits(a, 0, 2047)), float(bits(a, 11, 2047)), float(bits(b, 0, 2047)));
	const sign = positive.select(float(1), float(-1));
	const normal = axis
		.equal(uint(0))
		.select(vec3(sign, 0, 0), axis.equal(uint(1)).select(vec3(0, sign, 0), vec3(0, 0, sign)));
	const ao = corner
		.equal(int(0))
		.select(c0, corner.equal(int(1)).select(c1, corner.equal(int(2)).select(c2, c3)));

	return {
		/** Положение вершины в вокселях меша. */
		position: origin.add(spread(du, dv)),
		center: origin.add(spread(width.mul(0.5), height.mul(0.5))),
		material: int(bits(b, 14, 255)),
		row: int(positionGeometry.y),
		/** Размер вокселя мира; 0 — сущность. */
		worldScale: positionGeometry.z,
		isWorld: varying(step(0.01, positionGeometry.z)),
		normal: varying(normal),
		ao: varying(ao),
	};
}
