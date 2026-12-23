import type { MaterialInput } from '../materials.ts';
import { type Model, model } from './model.ts';

/** Шрифт 5×7: столбцы слева направо, младший бит — верхняя точка. Знаки с пробела по Z. */
const FONT =
	'0000000000 00005f0000 0007000700 147f147f14 242a7f2a12 2313086462 3649562050 0008070300 ' +
	'001c224100 0041221c00 2a1c7f1c2a 08083e0808 0040300000 0808080808 0000606000 2010080402 ' +
	'3e5149453e 00427f4000 7249494946 2141494d33 1814127f10 2745454539 3c4a494931 4121110907 ' +
	'3649494936 464949291e 0000140000 0040340000 0008142241 1414141414 0041221408 0201590906 ' +
	'3e415d594e 7c1211127c 7f49494936 3e41414122 7f4141413e 7f49494941 7f09090901 3e41415173 ' +
	'7f0808087f 00417f4100 2040413f01 7f08142241 7f40404040 7f021c027f 7f0408107f 3e4141413e ' +
	'7f09090906 3e4151215e 7f09192946 2649494932 03017f0103 3f4040403f 1f2040201f 3f4038403f ' +
	'6314080c63 0304780403 6159494d43';
const GLYPHS = FONT.split(' ').map((g) => g.match(/../g)?.map((c) => Number.parseInt(c, 16)) ?? []);

/** Столбцы знака без пустых полей; пробел — три пустых. */
function columnsOf(char: string): number[] {
	if (char === ' ') return [0, 0, 0];
	const glyph = GLYPHS[char.charCodeAt(0) - 32];
	if (!glyph) throw new Error(`lettering: нет знака "${char}" (есть латиница, цифры, знаки ASCII)`);
	const from = glyph.findIndex((c) => c > 0);
	const to = glyph.findLastIndex((c) => c > 0);
	return glyph.slice(from, to + 1);
}

export interface LetteringOptions {
	material: MaterialInput;
	/** Толщина букв, воксели. */
	depth?: number;
	/** Размер точки шрифта в вокселях (высота строки — 7 точек). */
	pixel?: number;
	/** Доска под буквами: материал и поля вокруг в точках. */
	board?: MaterialInput;
	margin?: number;
}

/**
 * Надпись-модель: вывеска, корешок книги, номер поезда. Читается с +z (поворот — `rotate` у
 * `place`). Строки — через `\n`, регистр не важен. Ставится и в мир, и мелкими вокселями.
 */
export function lettering(text: string, options: LetteringOptions): Model {
	const { depth = 1, pixel = 1, board } = options;
	const margin = board ? (options.margin ?? 2) : 0;
	const lines = text
		.toUpperCase()
		.split('\n')
		.map((line) =>
			[...line].flatMap((char, i) => (i === 0 ? columnsOf(char) : [0, ...columnsOf(char)])),
		);
	const width = Math.max(...lines.map((l) => l.length));
	if (!(width > 0)) throw new Error('lettering: пустая надпись');
	const height = lines.length * 9 - 2;
	const back = board ? 1 : 0;
	return model(
		{
			size: [(width + margin * 2) * pixel, (height + margin * 2) * pixel, depth + back],
			palette: { letters: options.material, ...(board ? { 'letters-board': board } : {}) },
		},
		(m) => {
			const [sx, sy, sz] = m.size;
			if (board) m.box([0, 0, 0], [sx - 1, sy - 1, 0], 'letters-board');
			lines.forEach((columns, row) => {
				const left = margin + Math.floor((width - columns.length) / 2);
				const top = margin + height - 1 - row * 9;
				columns.forEach((bits, c) => {
					for (let y = 0; y < 7; y++) {
						if (!(bits & (1 << y))) continue;
						const [x0, y0] = [(left + c) * pixel, (top - y) * pixel];
						m.box([x0, y0, back], [x0 + pixel - 1, y0 + pixel - 1, sz - 1], 'letters');
					}
				});
			});
		},
	);
}
