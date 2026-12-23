import { type Model, model } from '../builder/model.ts';
import type { MaterialInput } from '../materials.ts';
import { createRng, type Rng } from '../rng.ts';

export interface TowerOptions {
	rng?: Rng;
	/** Радиус ствола и высота до крыши, воксели. */
	radius?: number;
	height?: number;
	/** `cone` — шатёр со шпилем и флагом, `battlements` — зубцы. */
	top?: 'cone' | 'battlements';
	/** Расширение ствола к низу (по умолчанию 1). */
	flare?: number;
	/** Доля горящих окон 0..1. */
	lit?: number;
	colors?: Partial<Record<TowerMaterial, MaterialInput>>;
}

type TowerMaterial =
	'stone' | 'stoneDark' | 'trim' | 'roof' | 'roofDark' | 'window' | 'lit' | 'flag';

/**
 * Круглая крепостная башня: ствол с расширением книзу, пояса, окна по спирали, нависающая
 * площадка на консолях, шатёр или зубцы. Якоря: `top` (кончик), `gallery` (площадка).
 */
export function tower(options: TowerOptions = {}): Model {
	const rng = options.rng ?? createRng(1);
	const r = options.radius ?? rng.int(4, 6);
	const height = options.height ?? rng.int(22, 34);
	const top = options.top ?? 'cone';
	const flare = options.flare ?? 1;
	const lit = options.lit ?? 0.7;
	if (r < 2 || height < 8) throw new Error('tower: radius от 2, height от 8');
	const wide = r + 2;
	const reach = Math.ceil(Math.max(wide, r + flare)) + 1;
	const size = reach * 2 + 1;
	const c = reach + 0.5;
	const roofHeight = top === 'cone' ? Math.round(wide * 2.4) : 4;
	const total = height + roofHeight + (top === 'cone' ? 6 : 0);
	const bands = Math.max(6, Math.round(height / 3));
	const twist = rng.float(0, Math.PI * 2);

	return model(
		{
			size: [size, total, size],
			palette: {
				stone: { color: '#a39f98', vary: 0.12 },
				stoneDark: { color: '#7d7a78', vary: 0.12 },
				trim: '#c9c3b6',
				roof: { color: '#3f5f86', vary: 0.1 },
				roofDark: { color: '#334d6e', vary: 0.1 },
				window: '#2b3442',
				lit: { color: '#ffc46b', emissive: 1.8 },
				flag: '#c8453a',
				...options.colors,
			},
			anchors: { top: [c, total, c], gallery: [c, height, c] },
		},
		(m) => {
			const disc = (y: number, radius: number, name: string): void => {
				for (let z = 0; z < size; z++) {
					for (let x = 0; x < size; x++) {
						if (Math.hypot(x + 0.5 - c, z + 0.5 - c) <= radius + 0.25) m.set([x, y, z], name);
					}
				}
			};
			for (let y = 0; y < height; y++) {
				const radius = r + flare * Math.max(0, 1 - y / (height * 0.35)) ** 2;
				const band = y > 0 && y % bands === 0;
				disc(y, radius, y < 2 ? 'stoneDark' : band ? 'trim' : 'stone');
			}
			// Окна по спирали — по одному-два на пояс.
			for (let y = 4, i = 0; y < height - 5; y += 4, i++) {
				const a = twist + i * 2.1;
				const x = Math.cos(a);
				const z = Math.sin(a);
				const glass = rng.chance(lit) ? 'lit' : 'window';
				for (let d = r - 1; d <= r + flare + 0.5; d += 0.5) {
					for (let k = 0; k < 2; k++) {
						const p: [number, number, number] = [
							Math.floor(c + x * d),
							y + k,
							Math.floor(c + z * d),
						];
						if (m.get(p) !== null) m.set(p, glass);
					}
				}
			}
			// Площадка на консолях.
			disc(height - 2, r + 1, 'stoneDark');
			disc(height - 1, wide, 'trim');
			if (top === 'battlements') {
				for (let z = 0; z < size; z++) {
					for (let x = 0; x < size; x++) {
						const d = Math.hypot(x + 0.5 - c, z + 0.5 - c);
						if (d > wide + 0.25 || d <= wide - 0.75) continue;
						const a = (Math.atan2(z + 0.5 - c, x + 0.5 - c) / (Math.PI * 2) + 1) % 1;
						const tooth = Math.floor(a * Math.max(6, Math.round(wide * 1.6)) * 2) % 2 === 0;
						m.box([x, height, z], [x, height + (tooth ? 2 : 0), z], 'stone');
					}
				}
				return;
			}
			for (let k = 0; k < roofHeight; k++) {
				const t = k / roofHeight;
				// Чуть вогнутый профиль — шатёр выглядит легче конуса.
				disc(height + k, (wide + 0.4) * (1 - t) ** 1.15, k % 4 === 3 ? 'roofDark' : 'roof');
			}
			const tip = Math.floor(c);
			m.box([tip, height + roofHeight - 1, tip], [tip, total - 1, tip], 'trim');
			m.box([tip + 1, total - 4, tip], [Math.min(size - 1, tip + 4), total - 2, tip], 'flag');
			if (tip + 4 < size) m.set([tip + 4, total - 3, tip], 'air');
		},
	);
}
