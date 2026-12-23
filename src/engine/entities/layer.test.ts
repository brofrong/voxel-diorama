import { expect, test } from 'bun:test';

import { createWorldMaterials } from '../render/materials.ts';
import { PaletteAtlas } from '../render/palette-atlas.ts';
import { QuadStore } from '../render/quad-store.ts';
import { createAtmosphereUniforms } from '../render/uniforms.ts';
import { VolumeLight } from '../render/volume-light.ts';
import type { EntityInstance } from '../types.ts';
import { EntityLayer } from './layer.ts';

test('сущности знают размер своего вокселя: по нему они собираются вместе с миром', () => {
	const uniforms = createAtmosphereUniforms();
	const palette = new PaletteAtlas();
	const quads = new QuadStore();
	const materials = createWorldMaterials({
		uniforms,
		palette,
		quads,
		volume: new VolumeLight(uniforms),
	});
	const hill = (scale: number): EntityInstance => ({
		id: `hill-${scale}`,
		still: true,
		parts: [
			{
				name: 'body',
				parent: -1,
				attach: [0, 0, 0],
				model: {
					size: [1, 1, 1],
					data: new Uint8Array([1]),
					materials: [{ color: '#ffffff', emissive: 0, kind: 'solid', vary: 0 }],
					scale,
					pivot: [0.5, 0, 0.5],
				},
			},
		],
		pose: () => ({ position: [0, 0, 0], rotation: [0, 0, 0], lift: 0, parts: [[0, 0, 0]] }),
	});
	const layer = new EntityLayer([hill(9), hill(0.25)], materials, palette, quads);
	const sizes = layer.group.bodies.map(({ frame }) => frame?.geometry.userData.quads.z);
	// Минус отличает сущность от мира: на неё не ложится снег.
	expect(sizes).toEqual([-9, -0.25]);
});
