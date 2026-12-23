import {
	abs,
	Break,
	clamp,
	float,
	Fn,
	If,
	Loop,
	max,
	min,
	type rtt,
	select,
	smoothstep,
	step,
	textureSize,
	uniformArray,
	uv,
	vec2,
	vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';

type Float = Node<'float'>;
type Vec2 = Node<'vec2'>;

/** Перепад яркости, с которого точка считается краем: доля самой яркой соседки и нижняя граница. */
const RELATIVE = 0.063;
const LOWEST = 0.0312;
/** Шаги поиска конца ступеньки, в точках экрана; за последним считаем, что до конца ещё `BEYOND`. */
const WALK = [1, 1.5, 2, 2, 2, 4];
const BEYOND = 8;

/**
 * Сглаживание ступенек (FXAA 3.11). Картинка та же, что у `FXAANode` из three, но яркость точки уже
 * лежит в альфе кадра: девять соседок читаются за две с половиной выборки, а ровные места на этом
 * и кончаются.
 */
export function smoothEdges(frame: ReturnType<typeof rtt>): Node<'vec4'> {
	const walk = uniformArray(WALK, 'float');
	return Fn(() => {
		const at = uv().toConst() as unknown as Vec2;
		const texel = vec2(1)
			.div(vec2(textureSize(frame)))
			.toConst() as unknown as Vec2;
		const shift = (x: number, y: number): Vec2 => at.add(texel.mul(vec2(x, y))) as unknown as Vec2;
		const luma = (point: Vec2): Float => frame.sample(point).a as unknown as Float;
		// Четвёрка по порядку: слева снизу, справа снизу, справа сверху, слева сверху.
		const four = (x: number, y: number) =>
			frame.sample(shift(x, y)).gather(3).toConst() as unknown as Node<'vec4'>;
		const upper = four(-0.5, -0.5);
		const lower = four(0.5, 0.5);
		const [w, m, n, nw] = [upper.x, upper.y, upper.z, upper.w];
		const [s, se, e] = [lower.x, lower.y, lower.z];

		const highest = max(max(max(s, e), max(n, w)), m).toConst();
		const contrast = highest.sub(min(min(min(s, e), min(n, w)), m)).toConst();
		const point = at.toVar();
		If(contrast.greaterThanEqual(max(LOWEST, highest.mul(RELATIVE))), () => {
			const ne = luma(shift(1, -1)).toConst();
			const sw = luma(shift(-1, 1)).toConst();
			const around = s.add(e).add(n).add(w).mul(2).add(se).add(sw).add(ne).add(nw).div(12);
			const lone = smoothstep(0, 1, clamp(abs(around.sub(m)).div(contrast), 0, 1)).toConst();

			const bend = (a: Float, b: Float, c: Float): Float =>
				abs(a.add(b).sub(c.mul(2))) as unknown as Float;
			const flat = bend(s, n, m)
				.mul(2)
				.add(bend(se, ne, e))
				.add(bend(sw, nw, w))
				.greaterThanEqual(
					bend(e, w, m)
						.mul(2)
						.add(bend(se, sw, s))
						.add(bend(ne, nw, n)),
				)
				.toConst();
			const ahead = select(flat, s, e).toConst() as unknown as Float;
			const behind = select(flat, n, w).toConst() as unknown as Float;
			const back = abs(ahead.sub(m))
				.lessThan(abs(behind.sub(m)))
				.toConst();
			const other = select(back, behind, ahead).toConst() as unknown as Float;
			const across = select(flat, vec2(0, texel.y), vec2(texel.x, 0))
				.mul(select(back, float(-1), float(1)))
				.toConst();
			const along = select(flat, vec2(texel.x, 0), vec2(0, texel.y)).toConst();
			const middle = m.add(other).mul(0.5).toConst();
			const enough = abs(other.sub(m)).mul(0.25).toConst();
			const edge = at.add(across.mul(0.5)).toConst();

			/** Сколько точек до конца ступеньки в одну сторону и какой там перепад. */
			const search = (sign: 1 | -1) => {
				const far = float(0).toVar();
				const delta = float(0).toVar();
				const found = float(0).toVar();
				Loop({ start: 0, end: WALK.length }, ({ i }) => {
					far.addAssign(walk.element(i) as unknown as Float);
					delta.assign(luma(edge.add(along.mul(far.mul(sign))) as unknown as Vec2).sub(middle));
					found.assign(step(enough, abs(delta)));
					If(found.greaterThan(0.5), () => {
						Break();
					});
				});
				far.addAssign(float(1).sub(found).mul(BEYOND));
				return { far, delta };
			};
			const [one, two] = [search(1), search(-1)];
			const nearest = select(one.far.lessThanEqual(two.far), one.delta, two.delta);
			const share = float(0.5).sub(min(one.far, two.far).div(one.far.add(two.far)));
			// Точка по ту же сторону от середины, что и конец ступеньки, — сдвигать нечего.
			const same = step(0, nearest).equal(step(middle, m));
			const long = select(same, float(0), share);
			point.addAssign(across.mul(max(lone.mul(lone), long)));
		});
		return vec4(frame.sample(point as unknown as Vec2).rgb, 1);
	})() as unknown as Node<'vec4'>;
}
