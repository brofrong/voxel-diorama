import {
	abs,
	clamp,
	cos,
	cross,
	dot,
	float,
	floor,
	Fn,
	If,
	ivec2,
	length,
	max,
	min,
	mix,
	normalize,
	pow,
	rtt,
	screenCoordinate,
	select,
	sin,
	sqrt,
	textureSize,
	uniform,
	vec2,
	vec3,
} from 'three/tsl';
import {
	FloatType,
	NearestFilter,
	type Node,
	type PerspectiveCamera,
	RedFormat,
	UnsignedByteType,
	Vector2,
} from 'three/webgpu';

/** Радиус поиска соседей, в вокселях: мягкая «грязь» в углах и под свесами, как у миниатюр. */
const RADIUS = 1.6;
const STRENGTH = 1.15;
/** Предмет, который ближе к камере больше чем на это, — передний план, а не угол. */
const THICKNESS = 1;
const STEPS = 3;
/** Дальше ничего нет: так помечено небо. */
const NOTHING = 1e6;
/** Одно направление бывает светлее единицы: храним с запасом, обрезаем уже среднее. */
const HEADROOM = 0.5;

type Vec2 = Node<'vec2'>;
type Vec3 = Node<'vec3'>;
type Float = Node<'float'>;

/** Арккосинус с точностью до половины градуса — затенению большего не нужно. */
const acos = (x: Float): Float => {
	const a = abs(x);
	const arc = sqrt(float(1).sub(a)).mul(float(1.5708).sub(a.mul(0.1565)));
	return select(x.lessThan(0), float(Math.PI).sub(arc), arc) as unknown as Float;
};

/** Среднее по 5×5 точкам `cornerShade` → доля открытого света. */
export const openness = (average: Float): Float =>
	pow(clamp(average.div(HEADROOM), 0, 1), STRENGTH) as unknown as Float;

/**
 * Затенение углов (GTAO, Activision 2016) в половинном разрешении. Формулы те же, что у `GTAONode`
 * из three, но место каждой выборки он находит двумя умножениями на матрицу 4×4, а перспективной
 * камере хватает деления.
 *
 * Точка смотрит всего в одну сторону. Стороны не повторяются внутри квадрата 5×5, поэтому среднее
 * по нему — это двадцать пять направлений, и шума в нём не остаётся.
 */
export function cornerShade(
	depth: { gather(): unknown },
	camera: PerspectiveCamera,
): { shade: ReturnType<typeof rtt>; update(): void; dispose(): void } {
	/** Тангенсы половин угла обзора. */
	const lens = uniform(new Vector2(1, 1));
	const near = uniform(0.1);
	const far = uniform(1000);
	const half = { depthBuffer: false, resolutionScale: 0.5, minFilter: NearestFilter } as const;

	const four = depth.gather() as Node<'vec4'>;
	const closest = min(min(four.x, four.y), min(four.z, four.w));
	const distance = select(
		closest.lessThan(1),
		near.mul(far).div(far.sub(closest.mul(far.sub(near)))),
		float(NOTHING),
	);
	/** Расстояние вдоль взгляда до ближайшей из четырёх точек кадра. */
	const distances = rtt(distance, null, null, {
		...half,
		type: FloatType,
		format: RedFormat,
		magFilter: NearestFilter,
	});

	const shade = Fn(() => {
		const size = vec2(textureSize(distances)).toConst() as unknown as Vec2;
		const read = (at: Vec2): Float => distances.load(ivec2(at)).r as unknown as Float;
		const place = (at: Vec2, z: Float): Vec3 =>
			vec3(at.add(0.5).div(size).mul(vec2(2, -2)).add(vec2(-1, 1)).mul(lens).mul(z), z.negate());

		const texel = floor(screenCoordinate.xy).toConst() as unknown as Vec2;
		const z = read(texel).toConst() as unknown as Float;
		const result = float(HEADROOM).toVar();
		If(z.lessThan(NOTHING), () => {
			const center = place(texel, z).toConst() as unknown as Vec3;
			const eye = normalize(center.negate()).toConst() as unknown as Vec3;
			const normal = faceNormal(texel, z, center, read, place).toConst() as unknown as Vec3;
			// Чуть ближе к камере: иначе плоскость под острым углом затеняла бы сама себя.
			const from = center.add(eye.mul(z.mul(0.0005))).toConst();

			const cell = texel.mod(5);
			const a = cell.x.add(cell.y.mul(2)).mod(5).toConst();
			const b = cell.x.add(cell.y.mul(3)).mod(5).toConst();
			const turn = a
				.mul(5)
				.add(b)
				.mul((2 * Math.PI) / 25)
				.toConst();
			const jitter = b.mul(5).add(a).add(0.5).div(25).toConst();

			const along = vec3(cos(turn), sin(turn), 0).toConst();
			const side = normalize(cross(along, eye)).toConst();
			const tangent = cross(side, eye);
			const flat = normal.sub(side.mul(dot(normal, side))).toConst();
			const weight = length(flat).toConst();
			const n = flat.div(max(weight, 0.0001)).toConst();
			const nSin = dot(n, tangent).toConst();
			const nCos = clamp(dot(n, eye), 0, 1).toConst();
			const tilt = select(nSin.lessThan(0), acos(nCos).negate(), acos(nCos)).toConst();
			const start = dot(eye, cross(n, side)).toConst();
			const horizon = vec2(start, start.negate()).toVar();

			for (let j = 0; j < STEPS; j++) {
				const t = jitter.add(j).div(STEPS);
				const reach = along.xy.mul(t.mul(t).mul(RADIUS)).div(lens.mul(z)).toConst();
				const look = (sign: 1 | -1): Float => {
					// Точка выборки: сдвиг в плоскости экрана, расстояние то же, что у центра.
					const shift = reach.mul(vec2(0.5 * sign, -0.5 * sign)).mul(size);
					const at = floor(screenCoordinate.xy.add(shift)).toConst() as unknown as Vec2;
					const delta = place(at, read(at)).sub(from).toConst();
					const long = length(delta).toConst();
					const rise = dot(eye, delta).div(max(long, 0.0001));
					const fade = min(long.div(RADIUS), 1);
					const old = sign > 0 ? horizon.x : horizon.y;
					const inside = at.x
						.greaterThanEqual(0)
						.and(at.y.greaterThanEqual(0))
						.and(at.x.lessThan(size.x))
						.and(at.y.lessThan(size.y));
					const other = at.x.notEqual(texel.x).or(at.y.notEqual(texel.y));
					const useful = inside.and(other).and(abs(delta.z).lessThan(THICKNESS));
					return select(useful, mix(max(old, rise), old, fade.mul(fade)), old) as unknown as Float;
				};
				horizon.assign(vec2(look(1), look(-1)));
			}

			const up = acos(clamp(horizon.y, -1, 1))
				.mul(2)
				.toConst();
			const down = acos(clamp(horizon.x, -1, 1))
				.mul(-2)
				.toConst();
			const integral = nCos
				.mul(2)
				.add(up.add(down).mul(nSin))
				.sub(cos(up.sub(tilt)))
				.sub(cos(down.sub(tilt)));
			result.assign(weight.mul(integral).mul(0.25 * HEADROOM));
		});
		return result;
	})();

	const map = rtt(shade, null, null, { ...half, type: UnsignedByteType, format: RedFormat });
	return {
		shade: map,
		update() {
			const e = camera.projectionMatrix.elements;
			lens.value.set(1 / e[0], 1 / e[5]);
			near.value = camera.near;
			far.value = camera.far;
		},
		dispose() {
			distances.dispose();
			map.dispose();
		},
	};
}

/**
 * Нормаль по соседним расстояниям. С каждой стороны берём того соседа, чья прямая точнее приходит
 * в центр: другой лежит уже за ребром. Прямой на экране остаётся обратное расстояние.
 */
function faceNormal(
	texel: Vec2,
	z: Float,
	center: Vec3,
	read: (at: Vec2) => Float,
	place: (at: Vec2, z: Float) => Vec3,
): Vec3 {
	const edge = (dx: number, dy: number): Vec3 => {
		const at = (k: number) => texel.add(vec2(dx * k, dy * k)) as unknown as Vec2;
		const near = (k: number): Float => read(at(k)).toConst() as unknown as Float;
		const [back, front] = [near(-1), near(1)];
		const miss = (one: Float, two: Float): Float =>
			abs(float(2).div(one).sub(float(1).div(two)).sub(float(1).div(z)));
		return select(
			miss(back, near(-2)).lessThan(miss(front, near(2))),
			center.sub(place(at(-1), back)),
			place(at(1), front).sub(center),
		) as unknown as Vec3;
	};
	return normalize(cross(edge(0, 1), edge(1, 0)));
}
