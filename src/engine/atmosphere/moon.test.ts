import { describe, expect, test } from 'bun:test';

import { cloudGlow, cloudTint } from './backdrop.ts';
import { paletteAt } from './daycycle.ts';
import { MOON_CELLS, MOON_HALO, moonHalo, moonMap } from './moon.ts';
import { DUSK, LIGHTING } from './presets.ts';
import { foliageWeight } from './seasons.ts';

describe('большая луна', () => {
	test('карта — круг: углы пусты, центр яркий, площадь как у диска', () => {
		const map = moonMap(7);
		expect(map).toHaveLength(MOON_CELLS ** 2);
		expect(map[0]).toBe(0);
		expect(map[MOON_CELLS ** 2 - 1]).toBe(0);
		const disc = map.filter((v) => v > 0);
		expect(disc.length / map.length).toBeCloseTo(Math.PI / 4, 1);
		expect(Math.min(...disc)).toBeGreaterThan(80);
		expect(moonMap(7)).toEqual(map);
		expect(moonMap(8)).not.toEqual(map);
	});

	test('ореол гаснет от края диска до границы квадрата', () => {
		expect(moonHalo(1)).toBeGreaterThan(moonHalo(2));
		expect(moonHalo(MOON_HALO)).toBe(0);
	});
});

test('сумерки — своя палитра между закатом и ночью', () => {
	expect(paletteAt(18.5).horizon).toBe(LIGHTING.sunset.horizon);
	expect(paletteAt(19.6).horizon).toBe(DUSK.horizon);
	expect(paletteAt(20.5).horizon).toBe(LIGHTING.night.horizon);
});

test('облака задника: днём белые, ночью — оттенка горизонта и светятся слабее', () => {
	expect(cloudTint('#c97478', 0)).toBe('#ffffff');
	expect(cloudTint('#c97478', 1)).not.toBe('#ffffff');
	expect(cloudGlow(1)).toBeLessThan(cloudGlow(0));
});

test('foliageWeight: трава меняется по сезонам, хвоя, камень и лампы — нет', () => {
	const m = (color: string, emissive = 0) => ({ color, emissive, kind: 'solid' as const, vary: 0 });
	expect(foliageWeight(m('#6aa84f'))).toBeGreaterThan(0.8);
	expect(foliageWeight(m('#1f6b5c'))).toBeLessThan(0.1);
	expect(foliageWeight(m('#888888'))).toBe(0);
	expect(foliageWeight(m('#6aa84f', 1))).toBe(0);
});
