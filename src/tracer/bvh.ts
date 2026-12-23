/**
 * Дерево коробок над «предметами» сцены: чанками мелких деталей, частями сущностей, частицами,
 * кубами задника. Узел — 8 чисел: min xyz, max xyz, ссылка, количество.
 * Лист: количество > 0, ссылка — первый предмет в `order`. Ветка: ссылка — левый ребёнок, правый — следующий.
 */
export interface Bvh {
	nodes: Float32Array;
	order: Int32Array;
}

const LEAF = 2;

/** `bounds` — по 6 чисел на предмет: min xyz, max xyz. */
export function buildBvh(bounds: Float32Array): Bvh {
	const count = bounds.length / 6;
	const order = new Int32Array(count);
	for (let i = 0; i < count; i++) order[i] = i;
	const nodes = new Float32Array(Math.max(1, count * 2) * 8);
	// Пустое дерево узнают по `order.length === 0` — обход до него не доходит.
	if (count === 0) return { nodes, order };
	let used = 1;
	const stack: Array<[node: number, from: number, to: number]> = [[0, 0, count]];
	for (let job = stack.pop(); job; job = stack.pop()) {
		const [node, from, to] = job;
		const lo = [Infinity, Infinity, Infinity];
		const hi = [-Infinity, -Infinity, -Infinity];
		const cLo = [Infinity, Infinity, Infinity];
		const cHi = [-Infinity, -Infinity, -Infinity];
		for (let i = from; i < to; i++) {
			const at = order[i] * 6;
			for (let k = 0; k < 3; k++) {
				const a = bounds[at + k];
				const b = bounds[at + 3 + k];
				lo[k] = Math.min(lo[k], a);
				hi[k] = Math.max(hi[k], b);
				cLo[k] = Math.min(cLo[k], a + b);
				cHi[k] = Math.max(cHi[k], a + b);
			}
		}
		const o = node * 8;
		for (let k = 0; k < 3; k++) {
			// Запас: плоские коробки и округление до Float32.
			nodes[o + k] = lo[k] - 1e-3 - Math.abs(lo[k]) * 1e-6;
			nodes[o + 3 + k] = hi[k] + 1e-3 + Math.abs(hi[k]) * 1e-6;
		}
		const n = to - from;
		let axis = 0;
		for (let k = 1; k < 3; k++) if (cHi[k] - cLo[k] > cHi[axis] - cLo[axis]) axis = k;
		if (n <= LEAF || cHi[axis] - cLo[axis] <= 0) {
			nodes[o + 6] = from;
			nodes[o + 7] = n;
			continue;
		}
		const key = (i: number): number => bounds[i * 6 + axis] + bounds[i * 6 + 3 + axis];
		order.subarray(from, to).sort((a, b) => key(a) - key(b));
		const mid = from + (n >> 1);
		nodes[o + 6] = used;
		nodes[o + 7] = 0;
		stack.push([used, from, mid], [used + 1, mid, to]);
		used += 2;
	}
	return { nodes: nodes.slice(0, used * 8), order };
}
