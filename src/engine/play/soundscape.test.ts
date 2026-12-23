import { expect, test } from 'bun:test';

import { foliageWeight } from '../atmosphere/seasons.ts';
import type { Material } from '../types.ts';
import { VoxelWorld } from '../voxel/world.ts';
import { findSounds, soundLevels, type SoundSources } from './soundscape.ts';

const listener = {
	position: [32, 10, 32] as [number, number, number],
	span: 64,
	night: 0,
	winter: 0,
};

test('источники берутся из мира: вода по чанкам, зелень — доля природы', () => {
	const materials: Material[] = [
		{ color: '#3a7bd5', emissive: 0, kind: 'water', vary: 0 },
		{ color: '#6aa84f', emissive: 0, kind: 'solid', vary: 0 },
	];
	const world = new VoxelWorld([64, 32, 64]);
	for (let x = 0; x < 64; x++)
		for (let z = 0; z < 64; z++) world.set(x, 0, z, x < 32 && z < 32 ? 1 : 2);
	const s = findSounds(world, materials, [], foliageWeight);
	expect(s.water).toEqual([[16, 16, 16]]);
	expect(s.nature).toBe(1);
	expect(s.fire).toEqual([]);
});

test('громкости: у костра громче, ночью сверчки вместо птиц, зимой природа молчит', () => {
	const s: SoundSources = { water: [], fire: [[32, 10, 32]], rain: false, nature: 1 };
	expect(soundLevels(s, listener).fire).toBeGreaterThan(
		soundLevels(s, { ...listener, position: [32, 60, 200] }).fire * 10,
	);
	expect(soundLevels(s, listener).water).toBe(0);
	const night = soundLevels(s, { ...listener, night: 1 });
	expect(night.birds).toBe(0);
	expect(night.crickets).toBeGreaterThan(0);
	const winter = soundLevels(s, { ...listener, winter: 1 });
	expect([winter.birds, winter.crickets]).toEqual([0, 0]);
});
