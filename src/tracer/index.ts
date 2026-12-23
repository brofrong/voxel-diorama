/** Публичное API трассировщика: сцена → картинка. Не зависит от three и Svelte. */
export { lens } from './lens.ts';
export { renderScene, type RenderOptions } from './render.ts';
export { buildScene, type TraceCamera, type TraceInput, type TraceScene } from './scene.ts';
