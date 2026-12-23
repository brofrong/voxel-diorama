import { ACESFilmicToneMapping, PCFShadowMap, WebGPURenderer } from 'three/webgpu';

export class NoGraphicsError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'NoGraphicsError';
	}
}

/**
 * Без просьбы WebGPU ограничивает буферы 128 МБ, а стороны текстур — 8192, даже если видеокарта
 * умеет больше. Большому миру этого не хватает.
 */
async function bestLimits(): Promise<Record<string, number>> {
	const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
	if (!adapter) return {};
	const { maxStorageBufferBindingSize, maxBufferSize, maxTextureDimension2D } = adapter.limits;
	return { maxStorageBufferBindingSize, maxBufferSize, maxTextureDimension2D };
}

/** WebGPU, а где его нет — автоматически WebGL2. Если нет ничего — NoGraphicsError. */
export async function createRenderer(canvas: HTMLCanvasElement): Promise<WebGPURenderer> {
	let renderer: WebGPURenderer | null = null;
	try {
		// На холст попадает уже готовый кадр: ни сглаживания, ни глубины ему не нужно.
		renderer = new WebGPURenderer({
			canvas,
			antialias: false,
			depth: false,
			requiredLimits: await bestLimits(),
		});
		await renderer.init();
	} catch (error) {
		void renderer?.dispose();
		const reason = error instanceof Error ? error.message : String(error);
		throw new NoGraphicsError(`браузер не поддерживает ни WebGPU, ни WebGL2 (${reason})`);
	}
	// three рисует сцену один раз на номер кадра, а сам считает только кадры rAF. Мы рисуем и вне
	// цикла (пауза, скрытая вкладка, снимок), поэтому номер двигаем сами — см. frame() в index.ts.
	renderer.frameAutoUpdate = false;
	renderer.toneMapping = ACESFilmicToneMapping;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = PCFShadowMap;
	return renderer;
}

export function backendName(renderer: WebGPURenderer): 'webgpu' | 'webgl2' {
	return (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
}
