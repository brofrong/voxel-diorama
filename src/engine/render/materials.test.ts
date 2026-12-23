import { describe, expect, test } from 'bun:test';

import type { Node } from 'three/webgpu';

import { createVoxelMaterial } from './materials.ts';
import { PaletteAtlas } from './palette-atlas.ts';
import { QuadStore } from './quad-store.ts';
import { createAtmosphereUniforms } from './uniforms.ts';
import { VolumeLight } from './volume-light.ts';

const shading = () => {
	const uniforms = createAtmosphereUniforms();
	return {
		uniforms,
		palette: new PaletteAtlas(),
		volume: new VolumeLight(uniforms),
		quads: new QuadStore(),
	};
};

const uses = (root: Node | null, target: unknown): boolean => {
	let found = false;
	root?.traverse((node: unknown) => {
		if (node === target) found = true;
	});
	return found;
};

test('вода не сдвигает вершины по волне: у жадных квадов Т-стыки, сдвиг открывает щели', () => {
	const s = shading();
	const water = createVoxelMaterial('water', s);
	expect(uses(water.positionNode, s.uniforms.time)).toBe(false);
	// Рябь остаётся — в нормалях.
	expect(uses(water.normalNode, s.uniforms.time)).toBe(true);
});

describe('PaletteAtlas', () => {
	const red = { color: '#ff0000', emissive: 0.5, kind: 'solid', vary: 0.1 } as const;
	const green = { color: '#4caf3a', emissive: 0, kind: 'solid', vary: 0 } as const;

	test('одинаковые палитры моделей делят строку, мир всегда в строке 0', () => {
		const atlas = new PaletteAtlas();
		atlas.setWorld([green]);
		expect(atlas.rowFor([red])).toBe(1);
		expect(atlas.rowFor([green, red])).toBe(2);
		expect(atlas.rowFor([{ ...red }])).toBe(1);
		atlas.resetModels();
		expect(atlas.rowFor([green])).toBe(1);
	});

	test('тексели: цвет и свечение, затем разброс и листва', () => {
		const atlas = new PaletteAtlas();
		atlas.setWorld([red, green]);
		const data = atlas.texture.image.data as Float32Array;
		const texels = (id: number) => [...data.subarray(id * 8, id * 8 + 8)];
		expect(texels(1).slice(0, 4)).toEqual([1, 0, 0, 0.5]);
		expect(texels(1)[4]).toBeCloseTo(0.1);
		expect(texels(1)[5]).toBe(0);
		expect(texels(2)[5]).toBeGreaterThan(0.8);
	});
});
