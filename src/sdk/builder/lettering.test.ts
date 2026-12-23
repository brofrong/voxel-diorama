import { describe, expect, test } from 'bun:test';

import { lettering } from './lettering.ts';
import { type Model, modelIndex } from './model.ts';

/** Вид надписи с +z: строки сверху вниз. */
const face = (m: Model): string[] => {
	const [sx, sy, sz] = m.size;
	const rows: string[] = [];
	for (let y = sy - 1; y >= 0; y--) {
		let row = '';
		for (let x = 0; x < sx; x++) row += m.data[modelIndex(m.size, x, y, sz - 1)] ? '#' : '.';
		rows.push(row);
	}
	return rows;
};

describe('lettering', () => {
	test('читается с +z слева направо, регистр не важен', () => {
		const rows = face(lettering('l1', { material: '#ffffff' }));
		expect(rows).toEqual([
			'#......#.',
			'#.....##.',
			'#......#.',
			'#......#.',
			'#......#.',
			'#......#.',
			'#####.###',
		]);
	});

	test('строки, точка и доска задают размер', () => {
		const m = lettering('AB\nC', {
			material: '#ffffff',
			board: '#000000',
			pixel: 2,
			margin: 3,
			depth: 2,
		});
		expect(m.size).toEqual([(11 + 6) * 2, (16 + 6) * 2, 3]);
		expect(m.data[modelIndex(m.size, 0, 0, 0)]).toBeGreaterThan(0);
		expect(m.data[modelIndex(m.size, 0, 0, 1)]).toBe(0);
	});

	test('незнакомый знак и пустая строка — понятная ошибка', () => {
		expect(() => lettering('Ж', { material: '#ffffff' })).toThrow('нет знака "Ж"');
		expect(() => lettering('', { material: '#ffffff' })).toThrow('пустая');
	});
});
