import { mulberry32 } from '../atmosphere/random.ts';
import type { ClickReaction, EntityPose, Vec3 } from '../types.ts';

const HOP_SECONDS = 0.9;
const SPIN_SECONDS = 1.1;
const SCATTER_SECONDS = 5;
const OPEN_SECONDS = 0.6;

const ease = (k: number): number => k * k * (3 - 2 * k);

/** Поправка к позе сущности после клика. */
export interface ReactionOffset {
	position: Vec3;
	rotation: Vec3;
}

/** Реакция одного экземпляра: функция времени с момента клика. */
export class Reaction {
	private startedAt = Number.NEGATIVE_INFINITY;
	private opened = false;
	private readonly direction: Vec3;

	constructor(
		readonly kind: Exclude<ClickReaction, 'none'>,
		index: number,
	) {
		const rnd = mulberry32(index * 7919 + 13);
		const a = rnd() * Math.PI * 2;
		this.direction = [Math.cos(a), 0.5 + 0.5 * rnd(), Math.sin(a)];
	}

	trigger(t: number): void {
		if (typeof this.kind === 'object') this.opened = !this.opened;
		// Пока птицы не вернулись, повторный испуг не телепортирует их к началу.
		else if (t - this.startedAt < this.seconds) return;
		this.startedAt = t;
	}

	private get seconds(): number {
		if (this.kind === 'hop') return HOP_SECONDS;
		if (this.kind === 'spin') return SPIN_SECONDS;
		return SCATTER_SECONDS;
	}

	at(t: number, out: ReactionOffset): boolean {
		out.position.fill(0);
		out.rotation.fill(0);
		const age = t - this.startedAt;
		if (typeof this.kind === 'object') {
			const k = ease(Math.min(1, Math.max(0, age / OPEN_SECONDS)));
			const open = this.opened ? k : 1 - k;
			if (this.startedAt === Number.NEGATIVE_INFINITY || open === 0) return false;
			for (let i = 0; i < 3; i++) out.rotation[i] = (this.kind.open[i] * open * Math.PI) / 180;
			return true;
		}
		if (!(age >= 0 && age < this.seconds)) return false;
		const k = age / this.seconds;
		if (this.kind === 'hop') {
			// Два прыжка: высокий и пониже.
			out.position[1] = Math.abs(Math.sin(k * Math.PI * 2)) * (k < 0.5 ? 1.1 : 0.5);
		} else if (this.kind === 'spin') {
			out.rotation[1] = ease(k) * Math.PI * 2;
			out.position[1] = Math.sin(k * Math.PI) * 0.4;
		} else {
			// Стая разлетается быстро, возвращается не спеша.
			const away = Math.sin(Math.PI * k ** 0.6) * 12;
			for (let i = 0; i < 3; i++) out.position[i] = this.direction[i] * away;
		}
		return true;
	}
}

export function applyReaction(pose: EntityPose, offset: ReactionOffset): void {
	for (let i = 0; i < 3; i++) {
		pose.position[i] += offset.position[i];
		pose.rotation[i] += offset.rotation[i];
	}
}

/** `birds[2]` → `birds`: пугается вся стая, а не одна птица. */
export const groupOf = (id: string): string => id.replace(/\[\d+\]$/, '');
