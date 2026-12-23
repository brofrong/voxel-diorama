/// <reference types="vite/client" />
// See https://svelte.dev/docs/kit/types#app.d.ts
import type { CameraMode, QualitySetting, Season, SkyKind, TimeOfDay } from '#engine';

interface SavedShot {
	ok: boolean;
	path?: string;
	bytes?: number;
	error?: string;
}

declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}

	interface Window {
		/** Только в dev: хуки агента для скриншотов и проверки сцены. */
		__diorama?: {
			slug: string;
			setTime(time: TimeOfDay): void;
			setHour(hour: number): void;
			/** Сдвинуть анимацию на столько секунд (для пары кадров). */
			advance(seconds: number): void;
			setSky(kind: SkyKind): void;
			setQuality(quality: QualitySetting): void;
			/** Ракурс для ревью: азимут/наклон в градусах, zoom — множитель расстояния. */
			setView(
				azimuth: number,
				elevation: number,
				zoom?: number,
				target?: [number, number, number],
			): void;
			setSeason(season: Season): void;
			setMode(mode: CameraMode): boolean;
			setLamps(on: boolean): void;
			saveThumbnail(): Promise<SavedShot>;
			/** Рабочий снимок в .shots/<slug>-<name>.webp — работает и в свёрнутом окне. */
			shot(name: string, width?: number, height?: number): Promise<SavedShot>;
		};
	}
}
