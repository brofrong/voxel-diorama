import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import {
	abs,
	dot,
	emissive,
	float,
	Fn,
	length,
	luminance,
	mix,
	mrt,
	oneMinus,
	output,
	pass,
	pow,
	renderOutput,
	rtt,
	screenSize,
	screenUV,
	smoothstep,
	textureSize,
	vec2,
	vec3,
	vec4,
	vibrance,
} from 'three/tsl';
import {
	type DepthTexture,
	type Node,
	type PerspectiveCamera,
	RedFormat,
	RenderPipeline,
	type RenderTarget,
	type Scene,
	UnsignedByteType,
	Vector2,
	type WebGPURenderer,
} from 'three/webgpu';

import { cornerShade, openness } from './corner-shade.ts';
import { smoothEdges } from './edge-smooth.ts';
import { BLOOM, GRADE } from './look.ts';
import type { QualityPreset } from './quality.ts';

export interface PipelineOptions {
	/** 0..1 — размытие верха и низа кадра (эффект миниатюры); 0 — выключено. */
	tiltShift: number;
	/** Глубина, с которой начинается проход сцены: в ней уже есть воксели. */
	depth?: DepthTexture;
}

export interface Pipeline {
	/** Готовит проход сцены к общей глубине. Звать до того, как в неё рисовать. */
	fit(): void;
	render(): void;
	/** Ночью bloom чуть сильнее. */
	setNight(night: number): void;
	dispose(): void;
}

/** sRGB-кадр → лёгкая насыщенность, тёплые/сиреневые тени, виньетка. */
function grade(color: Node<'vec4'>): Node<'vec4'> {
	const rgb = vibrance(color.rgb, float(GRADE.vibrance));
	const shadows = pow(oneMinus(luminance(rgb)), 3);
	const tinted = rgb.add(vec3(...GRADE.shadowTint).mul(shadows));
	const edge = smoothstep(0.35, 0.85, length(screenUV.sub(0.5)));
	return vec4(tinted.mul(oneMinus(edge.mul(GRADE.vignette))), color.a);
}

/** Кадр с яркостью в альфе — вход сглаживания. */
const withLuma = Fn(([color]: [Node<'vec4'>]) => {
	const rgb = color.rgb.toConst();
	return vec4(rgb, dot(rgb, vec3(0.3, 0.59, 0.11)));
});

/**
 * Высота, в которой считаются ореолы и размытие. Она не зависит от экрана: иначе на Retina ореол
 * вдвое уже, чем на обычном мониторе.
 */
const EFFECT_ROWS = 600;

const CORNERS = [
	[-1, -1],
	[1, -1],
	[-1, 1],
	[1, 1],
] as const;

/**
 * Среднее 5×5 соседних точек: рисунок шума `cornerShade` повторяется через пять. Линейная выборка берёт по
 * две точки сразу, поэтому обращений 9, а не 25.
 */
function smooth(map: ReturnType<typeof rtt>): Node<'float'> {
	const step = vec2(1).div(vec2(textureSize(map)));
	const taps = [
		[-1.5, 0.4],
		[0, 0.2],
		[1.5, 0.4],
	] as const;
	let sum: Node<'float'> = float(0);
	for (const [x, wx] of taps)
		for (const [y, wy] of taps)
			sum = sum.add(map.sample(screenUV.add(step.mul(vec2(x, y)))).r.mul(wx * wy));
	return sum;
}

/**
 * Первый кадр в новую цель three начинает с очистки глубины, даже когда `autoClearDepth` выключен.
 * У нас там уже лежат воксели, поэтому отмечаем глубину готовой. Открытого способа нет.
 */
function keepDepth(renderer: WebGPURenderer, target: RenderTarget): void {
	const { _textures: textures } = renderer as unknown as {
		_textures?: { get(target: RenderTarget): { depthInitialized?: boolean } };
	};
	if (textures) textures.get(target).depthInitialized = true;
}

/**
 * Сцена → GTAO (high) → bloom по эмиссии → tilt-shift (medium+, если задан) →
 * тонмаппинг → цветокоррекция → FXAA (low/high).
 */
export function createPipeline(
	renderer: WebGPURenderer,
	scene: Scene,
	camera: PerspectiveCamera,
	preset: QualityPreset,
	options: PipelineOptions = { tiltShift: 0 },
): Pipeline {
	const samples = preset.aa === 'msaa2' ? 2 : 0;
	const { depth } = options;
	const scenePass = pass(
		scene,
		camera,
		depth ? { samples, depthTexture: depth, autoClearDepth: false } : { samples },
	);
	// Bloom светит только излучающее (окна, фонари, огонь, неон). Если подать весь кадр,
	// яркое небо и освещённые стены (выше порога) заливают картинку белой дымкой.
	if (preset.bloom) scenePass.setMRT(mrt({ output, emissive }));
	const sceneColor = scenePass.getTextureNode('output');
	let color: Node<'vec4'> = sceneColor;
	// Проход сцены владеет полноразмерным рендер-таргетом — освобождаем вместе с конвейером.
	const extra: Array<{ dispose(): void }> = [scenePass];

	let corners: ReturnType<typeof cornerShade> | null = null;
	if (preset.gtao) {
		corners = cornerShade(scenePass.getTextureNode('depth'), camera);
		// Среднее считаем в том же половинном размере: в полном хватает одной линейной выборки.
		const shade = rtt(openness(smooth(corners.shade)), null, null, {
			depthBuffer: false,
			resolutionScale: 0.5,
			type: UnsignedByteType,
			format: RedFormat,
		});
		color = vec4(sceneColor.rgb.mul(shade.r), sceneColor.a);
		extra.push(corners, shade);
	}

	let bloomPass: ReturnType<typeof bloom> | null = null;
	if (preset.bloom) {
		// Мягкое сжатие входа x / (1 + x): большие яркие площади (стены неона) не «выгорают».
		const glow = scenePass.getTextureNode('emissive');
		const sum = CORNERS.reduce<Node<'vec4'>>(
			(total, [x, y]) => total.add(glow.sample(screenUV.add(vec2(x, y).div(screenSize)))),
			vec4(0),
		);
		const light = sum.rgb.mul(1 / CORNERS.length);
		const soft = vec4(light.div(light.add(1)), 1);
		bloomPass = bloom(soft, BLOOM.strength, BLOOM.radius, BLOOM.threshold);
		color = color.add(bloomPass);
		extra.push(bloomPass);
	}

	// Tilt-shift: резкая полоса по центру, к верху и низу кадра — размытие. Только medium+.
	let blurSource: ReturnType<typeof rtt> | null = null;
	if (options.tiltShift > 0 && preset.bloom) {
		// Кадр для размытия сразу считаем мелким: полный понадобился бы только ради уменьшения.
		blurSource = rtt(color, null, null, { depthBuffer: false });
		const blurred = gaussianBlur(blurSource, null as unknown as Node, 4, { resolutionScale: 1 });
		const band = smoothstep(0.12, 0.5, abs(screenUV.y.sub(0.55))).mul(options.tiltShift);
		color = mix(color, blurred, band);
		extra.push(blurSource, blurred);
	}

	const size = new Vector2();
	const pipeline = new RenderPipeline(renderer);
	pipeline.outputColorTransform = false;
	const graded = grade(renderOutput(color));
	if (preset.aa === 'fxaa') {
		// Кадр уже в цветах экрана: восьми бит на канал хватает, а читать его FXAA будет много раз.
		const ready = rtt(withLuma(graded), null, null, { depthBuffer: false, type: UnsignedByteType });
		pipeline.outputNode = smoothEdges(ready);
		extra.push(ready);
	} else pipeline.outputNode = graded;

	return {
		fit() {
			const { x, y } = renderer.getDrawingBufferSize(size);
			scenePass.setSize(x, y);
			if (depth) keepDepth(renderer, scenePass.renderTarget);
		},
		render() {
			const effect = Math.min(0.5, EFFECT_ROWS / renderer.getDrawingBufferSize(size).y);
			corners?.update();
			bloomPass?.setResolutionScale(effect);
			blurSource?.setResolutionScale(effect);
			pipeline.render();
		},
		setNight(night) {
			if (bloomPass) bloomPass.strength.value = BLOOM.strength + BLOOM.night * night;
		},
		dispose() {
			for (const node of extra) node.dispose();
			pipeline.dispose();
		},
	};
}
