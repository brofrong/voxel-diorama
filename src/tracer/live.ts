import type { SkyKind } from '../engine/types.ts';
import type { LightVolume } from '../engine/voxel/light-volume.ts';
import { TraceGrid } from './grid.ts';
import type { MaterialPool, PropSet, TraceScene, TraceSky } from './scene.ts';

/**
 * Сцена рабочего потока. То же содержимое, что у `TraceScene`, но собрано заново из классов с
 * известными полями и своих представлений массивов: данные из `postMessage` для AOT-компилятора —
 * «неизвестно что», и каждое чтение поля в горячем цикле шло бы с проверкой.
 */
const f32 = (v: Float32Array): Float32Array => new Float32Array(v.buffer, v.byteOffset, v.length);
const i32 = (v: Int32Array): Int32Array => new Int32Array(v.buffer, v.byteOffset, v.length);
const u8 = (v: Uint8Array): Uint8Array => new Uint8Array(v.buffer, v.byteOffset, v.length);
const vec = (v: ArrayLike<number>): Float64Array => {
	const out = new Float64Array(3);
	for (let k = 0; k < 3; k++) out[k] = Number(v[k]);
	return out;
};
const grid = (g: TraceGrid): TraceGrid =>
	new TraceGrid(Number(g.sx), Number(g.sy), Number(g.sz), u8(g.data), u8(g.skip));

export class LiveMaterials {
	readonly color: Float32Array;
	readonly emissive: Float32Array;
	readonly vary: Float32Array;
	readonly foliage: Float32Array;
	readonly kind: Uint8Array;
	readonly opacity: Float32Array;

	constructor(m: MaterialPool) {
		this.color = f32(m.color);
		this.emissive = f32(m.emissive);
		this.vary = f32(m.vary);
		this.foliage = f32(m.foliage);
		this.kind = u8(m.kind);
		this.opacity = f32(m.opacity);
	}
}

export class LiveProps {
	readonly nodes: Float32Array;
	readonly order: Int32Array;
	readonly grid: Int32Array;
	readonly material: Int32Array;
	readonly matrix: Float32Array;
	readonly world: Uint8Array;

	constructor(p: PropSet) {
		this.nodes = f32(p.bvh.nodes);
		this.order = i32(p.bvh.order);
		this.grid = i32(p.grid);
		this.material = i32(p.material);
		this.matrix = f32(p.matrix);
		this.world = u8(p.world);
	}
}

export class LiveSky {
	readonly kind: SkyKind;
	readonly zenith: Float64Array;
	readonly horizon: Float64Array;
	readonly solid: Float64Array;
	readonly night: number;
	readonly sunDirection: Float64Array;
	readonly stars: Float32Array;
	readonly starStart: Int32Array;
	readonly starList: Int32Array;
	readonly discs: Float32Array;
	readonly moon: Float32Array;
	readonly moonMap: Uint8Array;

	constructor(s: TraceSky) {
		this.kind = String(s.kind) as SkyKind;
		this.zenith = vec(s.zenith);
		this.horizon = vec(s.horizon);
		this.solid = vec(s.solid);
		this.night = Number(s.night);
		this.sunDirection = vec(s.sunDirection);
		this.stars = f32(s.stars);
		this.starStart = i32(s.starStart);
		this.starList = i32(s.starList);
		this.discs = f32(s.discs);
		this.moon = f32(s.moon);
		this.moonMap = u8(s.moonMap);
	}
}

export class LiveLight {
	readonly cell: number;
	readonly nx: number;
	readonly ny: number;
	readonly nz: number;
	readonly glowScale: number;
	readonly glow: Uint8Array;
	readonly flow: Uint8Array;
	readonly bounce: Uint8Array;

	constructor(v: LightVolume) {
		this.cell = Number(v.cell);
		this.nx = Number(v.dims[0]);
		this.ny = Number(v.dims[1]);
		this.nz = Number(v.dims[2]);
		this.glowScale = Number(v.glowScale);
		this.glow = u8(v.glow);
		this.flow = u8(v.flow);
		this.bounce = u8(v.bounce);
	}
}

export class LiveScene {
	readonly sizeX: number;
	readonly sizeY: number;
	readonly sizeZ: number;
	readonly eye: Float64Array;
	readonly target: Float64Array;
	readonly fov: number;
	readonly aperture: number;
	readonly focus: number;
	readonly time: number;
	readonly materials: LiveMaterials;
	readonly world: TraceGrid;
	readonly grids: TraceGrid[];
	readonly solids: LiveProps;
	readonly extras: LiveProps;
	readonly light: LiveLight;
	readonly emitters: Float32Array;
	readonly emitterPoints: Float32Array;
	readonly emitterStart: Int32Array;
	readonly emitterList: Int32Array;
	readonly pointLights: Float32Array;
	readonly sunDirection: Float64Array;
	readonly sun: Float64Array;
	readonly hemiSky: Float64Array;
	readonly hemiGround: Float64Array;
	readonly bounce: Float64Array;
	readonly emissiveScale: number;
	readonly spring: number;
	readonly autumn: number;
	readonly winter: number;
	readonly sky: LiveSky;
	readonly hazeColor: Float64Array;
	readonly haze: number;
	readonly fog: number;
	readonly shafts: number;

	constructor(s: TraceScene) {
		this.sizeX = Number(s.size[0]);
		this.sizeY = Number(s.size[1]);
		this.sizeZ = Number(s.size[2]);
		this.eye = vec(s.camera.position);
		this.target = vec(s.camera.target);
		this.fov = Number(s.camera.fov);
		this.aperture = Number(s.camera.aperture);
		this.focus = Number(s.camera.focus);
		this.time = Number(s.time);
		this.materials = new LiveMaterials(s.materials);
		this.world = grid(s.world);
		const grids: TraceGrid[] = [];
		for (const g of s.grids) grids.push(grid(g));
		this.grids = grids;
		this.solids = new LiveProps(s.solids);
		this.extras = new LiveProps(s.extras);
		this.light = new LiveLight(s.light);
		this.emitters = f32(s.emitters);
		this.emitterPoints = f32(s.emitterPoints);
		this.emitterStart = i32(s.emitterStart);
		this.emitterList = i32(s.emitterList);
		this.pointLights = f32(s.pointLights);
		this.sunDirection = vec(s.sunDirection);
		this.sun = vec(s.sun);
		this.hemiSky = vec(s.hemiSky);
		this.hemiGround = vec(s.hemiGround);
		this.bounce = vec(s.bounce);
		this.emissiveScale = Number(s.emissiveScale);
		this.spring = Number(s.spring);
		this.autumn = Number(s.autumn);
		this.winter = Number(s.winter);
		this.sky = new LiveSky(s.sky);
		this.hazeColor = vec(s.hazeColor);
		this.haze = Number(s.haze);
		this.fog = Number(s.fog);
		this.shafts = Number(s.shafts);
	}
}
