import type { Vec3 } from '../types.ts';

/** Рост и глаза — как у жителя (`prefabs.villager` ≈ 2.75 ед.). */
export const WALKER = {
	halfWidth: 0.35,
	height: 2.7,
	eye: 2.4,
	speed: 7,
	sprint: 2,
	/** На ступеньку в воксель шагает сам, выше — прыжок. */
	step: 1.01,
	jump: 9.5,
	gravity: 26,
	/** В воде тяжесть слабее, а пробел — плыть вверх. */
	swim: 4,
} as const;

export type Cell = 'empty' | 'solid' | 'water';
export type CellAt = (x: number, y: number, z: number) => Cell;

export interface WalkInput {
	/** Горизонтальное направление (длина ≤ 1). */
	x: number;
	z: number;
	jump: boolean;
	sprint: boolean;
}

/** Пешеход от первого лица: коробка против вокселей, без зависимостей от three и DOM. */
export class Walker {
	/** Точка под ногами. */
	readonly position: Vec3;
	velocityY = 0;
	grounded = false;
	/** Сглаженная высота глаз: ступеньки не дёргают кадр. */
	private eyeY: number;

	constructor(
		start: Vec3,
		private readonly cellAt: CellAt,
	) {
		this.position = [start[0], start[1], start[2]];
		this.eyeY = start[1] + WALKER.eye;
	}

	get eye(): Vec3 {
		return [this.position[0], this.eyeY, this.position[2]];
	}

	private blocked(x: number, y: number, z: number): boolean {
		const w = WALKER.halfWidth;
		const e = 1e-4;
		for (let cy = Math.floor(y + e); cy <= Math.floor(y + WALKER.height - e); cy++)
			for (let cz = Math.floor(z - w); cz <= Math.floor(z + w); cz++)
				for (let cx = Math.floor(x - w); cx <= Math.floor(x + w); cx++)
					if (this.cellAt(cx, cy, cz) === 'solid') return true;
		return false;
	}

	update(dt: number, input: WalkInput): void {
		// Мелкие шаги: на медленном кадре пешеход не пролетает сквозь стену.
		const steps = Math.max(1, Math.ceil(dt / 0.02));
		for (let i = 0; i < steps; i++) this.tick(dt / steps, input);
		const target = this.position[1] + WALKER.eye;
		this.eyeY += (target - this.eyeY) * Math.min(1, dt * 14);
	}

	private tick(dt: number, input: WalkInput): void {
		const p = this.position;
		const wet = this.cellAt(Math.floor(p[0]), Math.floor(p[1] + 1), Math.floor(p[2])) === 'water';
		const speed = WALKER.speed * (input.sprint ? WALKER.sprint : 1) * (wet ? 0.6 : 1);
		this.slide(0, input.x * speed * dt);
		this.slide(2, input.z * speed * dt);

		if (wet) {
			const goal = input.jump ? WALKER.swim : -WALKER.swim * 0.5;
			this.velocityY += (goal - this.velocityY) * Math.min(1, dt * 6);
		} else {
			if (input.jump && this.grounded) this.velocityY = WALKER.jump;
			this.velocityY = Math.max(-40, this.velocityY - WALKER.gravity * dt);
		}
		const dy = this.velocityY * dt;
		this.grounded = false;
		if (!this.blocked(p[0], p[1] + dy, p[2])) {
			p[1] += dy;
		} else {
			if (dy < 0) {
				p[1] = Math.ceil(p[1] + dy - 1e-6);
				// Застряли (мир перезагрузился под ногами) — выталкиваем вверх.
				while (this.blocked(p[0], p[1], p[2])) p[1]++;
				this.grounded = true;
			}
			this.velocityY = 0;
		}
	}

	/** Сдвиг по одной оси: скользим вдоль стен, на низкую ступеньку поднимаемся. */
	private slide(axis: 0 | 2, delta: number): void {
		if (delta === 0) return;
		const p = this.position;
		const x = p[0] + (axis === 0 ? delta : 0);
		const z = p[2] + (axis === 2 ? delta : 0);
		if (!this.blocked(x, p[1], z)) {
			p[axis] += delta;
			return;
		}
		const y = Math.floor(p[1] + WALKER.step);
		if (this.grounded && y > p[1] && !this.blocked(x, y, z) && !this.blocked(p[0], y, p[2])) {
			p[1] = y;
			p[axis] += delta;
		}
	}
}

/**
 * Где поставить пешехода: ближайшая к `target` колонка с твёрдой опорой и местом над ней.
 * null — встать негде (мир пуст).
 */
export function findSpawn(size: Vec3, target: Vec3, cellAt: CellAt): Vec3 | null {
	const cx = Math.floor(target[0]);
	const cz = Math.floor(target[2]);
	const reach = Math.max(size[0], size[2]);
	const room = Math.ceil(WALKER.height);
	for (let r = 0; r <= reach; r++) {
		for (let dz = -r; dz <= r; dz++) {
			for (let dx = -r; dx <= r; dx++) {
				if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
				const x = cx + dx;
				const z = cz + dz;
				if (x < 1 || z < 1 || x >= size[0] - 1 || z >= size[2] - 1) continue;
				// Сверху вниз, но не на крышу: первая опора не выше цели взгляда + запас.
				for (let y = Math.min(size[1], Math.ceil(target[1]) + 6); y > 0; y--) {
					if (cellAt(x, y - 1, z) !== 'solid') continue;
					let free = true;
					for (let k = 0; k < room && free; k++)
						for (let a = -1; a <= 1 && free; a++)
							for (let b = -1; b <= 1 && free; b++)
								if (cellAt(x + a, y + k, z + b) !== 'empty') free = false;
					if (free) return [x + 0.5, y, z + 0.5];
				}
			}
		}
	}
	return null;
}
