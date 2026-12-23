import { type FlyKey, flyVelocity } from '../render/fly.ts';
import type { Vec3 } from '../types.ts';
import type { CameraPose } from './tour.ts';
import { type CellAt, Walker } from './walk.ts';

const FOV = 68;
const SENSITIVITY = 0.0022;

/** Прогулка от первого лица: взгляд мышью (захват указателя или перетаскивание) + пешеход. */
export class WalkView {
	private readonly walker: Walker;
	private yaw: number;
	private pitch = 0;
	private dragging = false;

	constructor(
		private readonly canvas: HTMLCanvasElement,
		start: Vec3,
		yaw: number,
		cellAt: CellAt,
	) {
		this.walker = new Walker(start, cellAt);
		this.yaw = yaw;
		canvas.addEventListener('pointerdown', this.down);
		canvas.addEventListener('pointermove', this.move);
		window.addEventListener('pointerup', this.up);
	}

	private readonly down = (e: PointerEvent): void => {
		this.dragging = true;
		// Захват может быть запрещён (iframe, политика) — тогда остаётся перетаскивание.
		if (e.pointerType === 'mouse' && document.pointerLockElement !== this.canvas) {
			void Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {});
		}
	};

	private readonly up = (): void => {
		this.dragging = false;
	};

	private readonly move = (e: PointerEvent): void => {
		const locked = document.pointerLockElement === this.canvas;
		if (!locked && !this.dragging) return;
		const k = locked ? SENSITIVITY : SENSITIVITY * 1.6;
		this.yaw -= e.movementX * k;
		this.pitch = Math.min(1.5, Math.max(-1.5, this.pitch - e.movementY * k));
	};

	update(dt: number, keys: ReadonlySet<FlyKey>): CameraPose {
		const [x, , z] = flyVelocity(keys, this.yaw, 1);
		this.walker.update(dt, { x, z, jump: keys.has('up'), sprint: keys.has('down') });
		const eye = this.walker.eye;
		const c = Math.cos(this.pitch);
		return {
			position: eye,
			target: [
				eye[0] - Math.sin(this.yaw) * c,
				eye[1] + Math.sin(this.pitch),
				eye[2] - Math.cos(this.yaw) * c,
			],
			fov: FOV,
		};
	}

	dispose(): void {
		this.canvas.removeEventListener('pointerdown', this.down);
		this.canvas.removeEventListener('pointermove', this.move);
		window.removeEventListener('pointerup', this.up);
		if (document.pointerLockElement === this.canvas) document.exitPointerLock();
	}
}
