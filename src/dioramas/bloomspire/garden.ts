import { type EntityInput, type Model, model, type Vec3, type WorldBuilder } from '#sdk';

import { HEART } from './flower.ts';
import { clamp, type Reach, sheet, slices } from './shapes.ts';

const LEAVES = ['leafDark', 'leaf', 'leafLight', 'leafSun'];

/** Зелёный лист с жилками: средняя жилка светлая, боковые — ёлочкой. */
function leaf(
	w: WorldBuilder,
	center: Vec3,
	angle: number,
	line: Reach[],
	half: number,
	cup = 6,
): void {
	sheet(w, {
		center,
		angle,
		line,
		width: (u) => half * Math.sin(clamp(u * 0.96 + 0.04) * 3.14) ** 0.75 * (1.15 - 0.4 * u),
		cup,
		ruffle: [2.5, 4],
		thickness: 2,
		paint: ({ u, v, side, p }) => {
			if (Math.abs(side) < 1.3) return 'leafSun';
			const rib = (u * 11 - Math.abs(v) * 1.6) % 1;
			const n = w.noise.fbm(p[0] / 7, p[2] / 7, 2) - 0.5;
			const k = 1 + n * 2.4 + u * 0.8 + (Math.abs(rib) < 0.14 ? 1.2 : 0);
			return LEAVES[Math.round(clamp(k, 0, 3))];
		},
	});
}

/** Капля росы: стеклянная линза, блик сверху, тёплый фокус света под ней. */
export function dew(w: WorldBuilder, [x, y, z]: Vec3, r: number): void {
	const d = w.detail;
	const [a, b, c] = d.at([x, y + r * 0.8, z]);
	const R = r * 4;
	d.ellipsoid([a, b, c], [R, R * 0.92, R], 'dew');
	d.ellipsoid([a + R * 0.25, b - R * 0.72, c + R * 0.2], [R * 0.5, 1.6, R * 0.5], 'dewFocus');
	d.ellipsoid([a - R * 0.42, b + R * 0.5, c + R * 0.62], [R * 0.17, R * 0.2, R * 0.17], 'dewGlint');
}

export function leaves(w: WorldBuilder): void {
	const [x, , z] = HEART;
	leaf(
		w,
		[x, 18, z],
		-0.75,
		[
			[8, 0],
			[44, 18],
			[84, 24],
			[118, 12],
			[140, -8],
		],
		30,
	);
	leaf(
		w,
		[x, 12, z],
		0.95,
		[
			[8, 0],
			[40, 16],
			[80, 20],
			[112, 8],
			[134, -10],
		],
		30,
	);
	leaf(
		w,
		[x, 8, z],
		2.4,
		[
			[8, 0],
			[50, 22],
			[90, 30],
			[130, 20],
		],
		30,
	);
	leaf(
		w,
		[x, 8, z],
		-2.3,
		[
			[8, 0],
			[50, 22],
			[90, 30],
			[130, 20],
		],
		30,
	);
	leaf(
		w,
		[x, 4, z],
		0.1,
		[
			[8, 0],
			[40, 16],
			[84, 21],
			[112, 19],
			[140, 30],
		],
		44,
		9,
	);
}

const PETALS = {
	stem: { color: '#5f9a3c', vary: 0.1 },
	stemDark: { color: '#47802f', vary: 0.1 },
	core: { color: '#ffc42e', emissive: 0.15, vary: 0.14 },
	coreDark: { color: '#d98a1c', vary: 0.12 },
};

type Tones = [string, string, string];

/** Цветок-небоскрёб для заднего плана: венчик на длинном стебле. */
function bloom(
	tones: Tones,
	R: number,
	height: number,
	petals: number,
	open: number,
	tilt: number,
): Model {
	const w = Math.ceil(R * 2 + 6);
	const c = w / 2;
	const size: Vec3 = [w, height + Math.ceil(R), w];
	return model(
		{
			size,
			palette: {
				...PETALS,
				a: { color: tones[0], emissive: 0.15, vary: 0.08 },
				b: { color: tones[1], emissive: 0.18, vary: 0.07 },
				c: { color: tones[2], emissive: 0.25, vary: 0.05 },
			},
		},
		(m) => {
			const head: Vec3 = [c, height, c];
			m.curve([[c - R * 0.15, 0, c - 4], [c + R * 0.1, height * 0.5, c - 3], head], 'stem', {
				radius: Math.max(1.4, R / 14),
			});
			for (const s of [-1, 1])
				sheet(m, {
					center: [c, height * (s > 0 ? 0.42 : 0.6), c],
					angle: s * 1.4,
					line: [
						[0, 0],
						[R * 0.45, R * 0.4],
						[R * 0.95, R * 0.35],
					],
					width: (u) => R * 0.2 * Math.sin(u * 3.1),
					paint: ({ side }) => (Math.abs(side) < 0.7 ? 'stem' : 'stemDark'),
				});
			for (const layer of [0, 1])
				for (let i = 0; i < petals; i++) {
					const a = ((i + layer * 0.5) / petals) * Math.PI * 2;
					const up = R * (open + layer * 0.18) + Math.cos(a) * -tilt * R;
					const len = R * (1 - layer * 0.16);
					sheet(m, {
						center: head,
						angle: a,
						line: [
							[R * 0.1, 0],
							[len * 0.55, up * 0.35],
							[len, up],
						],
						width: (u) =>
							((R * 2.6) / petals) * Math.sqrt(clamp(Math.sin(clamp(u * 0.86 + 0.1) * 3.14))),
						cup: 2,
						thickness: 2,
						paint: ({ u, v }) => (u < 0.34 ? 'a' : u > 0.8 || Math.abs(v) > 0.8 ? 'c' : 'b'),
					});
				}
			m.ellipsoid([c, height + 2, c + tilt * 3], [R * 0.24, R * 0.16, R * 0.24], 'core');
		},
	);
}

/** Колос лаванды: кольца мелких цветков. */
const lavender = model(
	{
		size: [18, 120, 18],
		palette: {
			stem: PETALS.stem,
			deep: { color: '#7b52c9', vary: 0.1 },
			mid: { color: '#a07be6', vary: 0.1 },
			pale: { color: '#cdb2ff', emissive: 0.1, vary: 0.06 },
		},
	},
	(m) => {
		m.box([8, 0, 8], [9, 114, 9], 'stem');
		for (let y = 54; y < 116; y += 6) {
			const r = 7.4 * (1 - ((y - 54) / 66) ** 2 * 0.7);
			for (let i = 0; i < 7; i++) {
				const a = (i / 7) * 6.283 + y;
				m.sphere(
					[9 + Math.cos(a) * r * 0.6, y, 9 + Math.sin(a) * r * 0.6],
					r * 0.42,
					i % 3 ? 'mid' : 'deep',
				);
				m.sphere([9 + Math.cos(a) * r * 0.8, y + 1.6, 9 + Math.sin(a) * r * 0.8], r * 0.24, 'pale');
			}
		}
	},
);

/** Полоса луга: частые травинки разной высоты, светлые кончики, искры мелких цветов. */
const turf = (seed: number): Model => {
	const lot = (n: number): number => Math.abs((Math.sin(seed * 12.9 + n * 78.233) * 43758.5) % 1);
	return model(
		{
			size: [64, 64, 14],
			palette: {
				g0: { color: '#1f6a34', vary: 0.1 },
				g1: { color: '#3f9a35', emissive: 0.04, vary: 0.1 },
				g2: { color: '#79c53f', emissive: 0.08, vary: 0.08 },
				g3: { color: '#c4ea62', emissive: 0.14, vary: 0.06 },
				pinkDot: { color: '#ff86b8', emissive: 0.3 },
				whiteDot: { color: '#ffffff', emissive: 0.3 },
				lilacDot: { color: '#b795ff', emissive: 0.3 },
			},
		},
		(m) => {
			// Пучки: травинки расходятся веером от общего корня, сужаются и гнутся к кончику.
			for (let i = 0; i < 84; i++) {
				const clump = Math.floor(i / 7);
				const x = 3 + ((clump + lot(clump)) / 12) * 58 + (lot(i + 100) - 0.5) * 4;
				const z = 2 + lot(clump + 500) * 9 + (lot(i + 600) - 0.5) * 3;
				const h = (26 + 26 * lot(clump + 900)) * (0.6 + 0.45 * lot(i + 1000));
				const lean = ((i % 7) - 3) * (2 + 2.4 * lot(i + 1300));
				const tone = lot(i + 1700);
				for (let y = 0; y < h; y++) {
					const k = y / h;
					const cx = x + lean * k ** 2.2;
					const wide = k < 0.62 ? 1 : 0;
					const shade = k * 3.3 + tone - 0.6;
					const m1 = shade > 2.8 ? 'g3' : shade > 1.9 ? 'g2' : shade > 0.8 ? 'g1' : 'g0';
					m.box([cx, y, z], [cx + wide, y, z + (k < 0.35 ? 1 : 0)], m1);
				}
				if (i % 12 === 5) {
					const [px, pz] = [x + lean, z];
					const dot = ['pinkDot', 'whiteDot', 'lilacDot'][clump % 3];
					m.box([px - 1, h, pz], [px + 1, h, pz], dot);
					m.box([px, h - 1, pz], [px, h + 1, pz], dot);
					m.box([px, h, pz - 1], [px, h, pz + 1], dot);
				}
			}
		},
	);
};

/** Плитка земли: рядом тёмный мох и клевер, вдали — залитый солнцем луг. */
const ground = (sunny: boolean): Model =>
	model(
		{
			size: [64, 2, 64],
			scale: 4,
			palette: {
				moss: { color: sunny ? '#7cc04a' : '#4f9c40', vary: 0.12 },
				clover: { color: sunny ? '#9ad653' : '#6ab648', vary: 0.12 },
				sprout: { color: sunny ? '#c8ec70' : '#9bd758', vary: 0.12 },
			},
		},
		(m) => {
			m.box([0, 0, 0], [63, 1, 63], 'moss');
			m.shade([0, 0, 0], [63, 1, 63], ['moss', 'clover', 'clover', 'sprout'], {
				scale: 9,
				seed: 4,
			});
		},
	);

/** Кучевое облако с плоским дном. */
const cloud = (seed: number, warm = false): Model =>
	model(
		{
			size: [64, 48, 30],
			palette: {
				top: { color: warm ? '#ffe7bd' : '#ffffff', emissive: 0.6, vary: 0.02 },
				low: { color: warm ? '#ffb48c' : '#dcecff', emissive: 0.55, vary: 0.02 },
			},
		},
		(m) => {
			for (let i = 0; i < 9; i++) {
				const k = Math.abs((Math.sin(seed * 31.7 + i * 17.3) * 9173.7) % 1);
				const x = 10 + i * 5.5;
				const r = 6 + 11 * Math.sin(((i + 0.8) / 9.6) * 3.14) * (0.6 + 0.5 * k);
				m.blob([x, 8 + r * 0.7, 15 + (k - 0.5) * 6], [r, r * 1.05, Math.min(12, r)], 'top', {
					roughness: 0.22,
					scale: 5,
					seed: seed * 100 + i,
				});
			}
			m.clear([0, 0, 0], [63, 6, 29]);
			m.shade([0, 7, 0], [63, 14, 29], ['low', 'low', 'top'], { scale: 9, speckle: 0.05, seed });
		},
	);

/** Ромашка-аэродром: лепестки плашмя, разметка-соты, огни по кругу, бочки у края. */
const pad = model(
	{
		size: [84, 124, 84],
		palette: {
			...PETALS,
			white: { color: '#ffffff', emissive: 0.1, vary: 0.03 },
			cream: { color: '#ffeccb', emissive: 0.08, vary: 0.05 },
			lamp: { color: '#ff5fa8', emissive: 2 },
			mark: { color: '#fff4cf', emissive: 0.6 },
			barrel: { color: '#ff9a1a', emissive: 0.6, vary: 0.08 },
			hoop: { color: '#e8a62a', vary: 0.06 },
		},
	},
	(m) => {
		const c = 42;
		const top = 108;
		m.curve(
			[
				[c + 5, 0, c],
				[c - 3, 55, c - 2],
				[c, top - 4, c],
			],
			'stem',
			{ radius: 3.4 },
		);
		for (const s of [-1, 1])
			sheet(m, {
				center: [c, 52 + s * 14, c],
				angle: s * 1.2,
				line: [
					[2, 0],
					[18, 14],
					[38, 12],
				],
				width: (u) => 7 * Math.sin(u * 3.1),
				paint: ({ side }) => (Math.abs(side) < 0.7 ? 'stem' : 'stemDark'),
			});
		for (const layer of [0, 1])
			for (let i = 0; i < 15; i++)
				sheet(m, {
					center: [c, top - layer * 2, c],
					angle: ((i + layer * 0.5) / 15) * 6.283,
					line: [
						[12, 0],
						[28, 3],
						[40.5, layer ? -4 : 1],
					],
					width: (u) => 6.6 * Math.sqrt(clamp(Math.sin(clamp(u * 0.86 + 0.1) * 3.14))),
					cup: 1.5,
					paint: ({ u, side }) => (u < 0.3 || Math.abs(side) < 0.6 ? 'cream' : 'white'),
				});
		m.ellipsoid([c, top - 1, c], [17, 4.5, 17], 'core');
		m.cylinder([c, top + 1, c], 15, 2, 'core');
		m.shade([c - 18, top - 6, c - 18], [c + 18, top + 4, c + 18], ['coreDark', 'core', 'core'], {
			scale: 3,
			only: 'core',
		});
		for (let z = -15; z <= 15; z++)
			for (let x = -15; x <= 15; x++) {
				const [a, b] = [Math.abs(x), Math.abs(z)];
				const hex = Math.max(a, a / 2 + b * 0.866);
				if (hex > 8 && hex < 10) m.set([c + x, top + 3, c + z], 'mark');
			}
		for (let i = 0; i < 10; i++) {
			const a = (i / 10) * 6.283;
			m.box(
				[c + Math.cos(a) * 14, top + 3, c + Math.sin(a) * 14],
				[c + Math.cos(a) * 14, top + 5, c + Math.sin(a) * 14],
				'stem',
			);
			m.set([c + Math.cos(a) * 14, top + 6, c + Math.sin(a) * 14], 'lamp');
		}
		for (const [x, z, h] of [
			[-7, -8, 0],
			[-3, -10, 0],
			[-5, -9, 5],
			[7, -9, 0],
		]) {
			m.cylinder([c + x, top + 3 + h, c + z], 2, 5, 'barrel');
			m.cylinder([c + x, top + 5 + h, c + z], 2.3, 1, 'hoop');
		}
	},
);

/** Солнце — шар из тёплых колец, за ним ступенчатое сияние, тающее в небе. */
const sun = model(
	{
		size: [64, 64, 42],
		pivot: [32, 32, 21],
		palette: {
			core: { color: '#fff3c4', emissive: 2 },
			butter: { color: '#ffe07a', emissive: 1.8 },
			peach: { color: '#ffbe6a', emissive: 1.6 },
			glow1: { color: '#ffe3ae', emissive: 1.35 },
			glow2: { color: '#ecdfc4', emissive: 1.25 },
			glow3: { color: '#bfdce0', emissive: 1.2 },
		},
	},
	(m) => {
		for (let y = 0; y < 64; y++)
			for (let x = 0; x < 64; x++) {
				const r = Math.hypot(x - 31.5, y - 31.5);
				if (r < 31.5) m.set([x, y, 21], r < 24 ? 'glow1' : r < 27.6 ? 'glow2' : 'glow3');
				for (let z = 0; z < 42; z++)
					if (Math.hypot(r, z - 21) < 20.5)
						m.set([x, y, z], r < 14 ? 'core' : r < 18 ? 'butter' : 'peach');
			}
	},
);

const scaled = (m: Model, scale: number): Model => ({ ...m, scale });

/** Заросли за краем мира: слои цветов, чем дальше — тем крупнее и туманнее. */
export function meadow(): EntityInput[] {
	const daisy = bloom(['#fff2d6', '#ffffff', '#ffffff'], 26, 96, 13, 0.1, 0.45);
	const rose = bloom(['#ee5c98', '#ff7fb0', '#ffc2d8'], 24, 100, 7, 0.55, 0.2);
	const violet = bloom(['#8264dc', '#9a7cf0', '#d3c1ff'], 24, 92, 8, 0.4, 0.3);
	const poppy = bloom(['#f0603e', '#ff7a4e', '#ffb487'], 24, 104, 6, 0.5, 0.25);
	const sky = bloom(['#5c98ea', '#77b4ff', '#c6e2ff'], 22, 90, 9, 0.35, 0.35);
	const turfs = [turf(1), turf(2), turf(3)];
	const out: EntityInput[] = [];
	const put = (m: Model, at: Vec3, scale: number, rotate = 0): void => {
		for (const part of slices(scaled(m, scale)))
			out.push({ model: part, at, rotate, onClick: 'none' });
	};
	out.push({ model: scaled(sun, 3.7), at: [-112, 206, -430], rotate: 20, onClick: 'none' });
	// Ряды по глубине: [z, шаг, масштаб, высота венчика].
	const blush = bloom(['#ffc6d6', '#ffdbe6', '#ffeef3'], 26, 96, 13, 0.1, 0.45);
	const kinds = [daisy, violet, rose, sky, blush, poppy, violet];
	const rows = [
		[-70, 118, 1.5, 58],
		[-190, 128, 2.1, 84],
		[-330, 150, 2.9, 112],
	];
	rows.forEach(([z, step, s, head], r) => {
		for (let i = -4; i <= 4; i++) {
			const jitter = Math.sin(i * 7.3 + r * 3.1);
			const x = HEART[0] + 34 * jitter + i * step + (r % 2) * step * 0.5;
			// За собором просвет: силуэт читается на чистом небе.
			if (r < 2 && Math.abs(x - HEART[0]) < 110) continue;
			const m = kinds[(i + 9 + r * 2) % kinds.length];
			put(
				m,
				[x, head + 22 * Math.sin(i * 4.1 + r) - m.size[1] * 0.8 * s, z + 30 * jitter],
				s,
				(i * 47 + 360) % 60,
			);
		}
	});
	for (const [x, y, z, s] of [
		[-34, -40, 10, 1.3],
		[-58, -50, 44, 1.4],
		[-16, -58, -20, 1.2],
		[286, -40, 0, 1.35],
		[306, -52, 40, 1.4],
		[268, -62, -34, 1.2],
	])
		put(lavender, [x, y, z], s);
	// Земля до горизонта и кольца травы вокруг цветка.
	const [near, far] = [ground(false), ground(true)];
	for (let i = 0; i < 6; i++)
		for (let j = 0; j < 5; j++)
			out.push({
				model: j > 1 && j < 4 && i > 0 && i < 5 ? near : far,
				at: [HEART[0] - 640 + i * 256, -9, HEART[2] - 760 + j * 256],
				rotate: ((i * 3 + j) % 4) * 90,
				onClick: 'none',
			});
	for (const [r, count, s] of [
		[172, 21, 0.85],
		[236, 23, 1.1],
		[330, 25, 1.6],
	])
		for (let i = 0; i < count; i++) {
			const a = ((i + r / 7) / count) * Math.PI * 2;
			const q = r + 27 * Math.sin(i * 7.7 + r);
			const size = s * (1 + 0.25 * Math.sin(i * 3.3 + r));
			put(
				turfs[i % 3],
				[HEART[0] + Math.sin(a) * q, -3, HEART[2] + Math.cos(a) * q],
				size,
				(a * 180) / Math.PI + 30 * Math.sin(i * 5.1),
			);
		}
	// Низкие кустики у стеблей аэродромов.
	for (const [x, z, s] of [
		[236, 214, 0.42],
		[284, 204, 0.5],
		[262, 232, 0.36],
		[214, 236, 0.34],
		[18, 224, 0.42],
	])
		put(turfs[Math.round(x) % 3], [x, -2, z], s, x % 60);
	// Цветы за спиной зрителя — для облёта и боковых ракурсов.
	for (let i = 0; i < 9; i++) {
		const a = -1.75 + i * 0.44;
		const m = kinds[i % kinds.length];
		const r = 500 + 60 * Math.sin(i * 5);
		put(
			m,
			[HEART[0] + Math.sin(a) * r, 70 - m.size[1] * 1.9, HEART[2] + Math.cos(a) * r],
			2.4,
			i * 40,
		);
	}
	// Облака: кучевые башни у горизонта.
	const puffs = [cloud(1, true), cloud(2), cloud(3), cloud(4, true)];
	for (const [k, x, y, z, s] of [
		[0, -330, -70, -600, 4],
		[3, -90, -84, -660, 4],
		[0, 190, -90, -660, 4],
		[3, 470, -76, -600, 4],
		[0, 720, -80, -520, 4],
		[3, -620, -80, -500, 4],
	])
		put(puffs[k], [x, y, z], s);
	// Ромашки-аэродромы по бокам.
	put(pad, [262, -28, 172], 0.9);
	put(pad, [-12, -36, 178], 0.75, 30);
	return out;
}

/** Поляна под цветком: моховая земля пятнами, клевер, низкая трава и мелкие цветы. */
export function lawn(w: WorldBuilder): void {
	const [x, , z] = HEART;
	for (let dz = -126; dz <= 126; dz++)
		for (let dx = -126; dx <= 126; dx++) {
			const edge = 112 + 16 * w.noise.fbm(dx / 14, dz / 14, 2);
			if (Math.hypot(dx, dz) > edge) continue;
			const bump = w.noise.fbm(dx / 17 + 9, dz / 17, 2);
			w.box([x + dx, 0, z + dz], [x + dx, Math.round(clamp(bump * 6 - 1.6, 0, 3)), z + dz], 'turf');
		}
	const area: [number, number, number, number] = [0, 0, 255, 255];
	w.shade([0, 0, 0], [255, 4, 255], ['turfDark', 'turf', 'turf', 'turfLight', 'soil'], {
		only: 'turf',
		scale: 7,
		speckle: 0.05,
	});
	const soil = ['turfDark', 'turf', 'turfLight', 'soil'];
	w.grass(['turfLight', 'leafLight', 'leafSun'], { on: soil, density: 0.05, height: [2, 5], area });
	w.flowers(['pinkLight', 'waxCap', 'lilacLight', 'antherLight'], {
		on: soil,
		density: 0.02,
		stem: 'leafLight',
		area,
	});
}
