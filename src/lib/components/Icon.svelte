<script lang="ts" module>
	/** Контуры 24×24, линия 2: одинаковые во всех системах, в отличие от эмодзи. */
	const PATHS = {
		play: 'M7 4v16l13-8z',
		pause: 'M8 5v14M16 5v14',
		walk: 'M13 4.5a1.5 1.5 0 1 0 0-.01M7 21l3-6 1-5 4 3 3 1M10 10 7 12v3M11 15l3 2 1 4',
		tour: 'M3 7h12v10H3zM15 11l6-3v8l-6-3z',
		sound: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
		mute: 'M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6',
		photo: 'M3 7h4l2-3h6l2 3h4v13H3zM12 9a4 4 0 1 0 .01 0',
		fullscreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
	} as const;
</script>

<script lang="ts">
	let { name }: { name: keyof typeof PATHS } = $props();
</script>

<svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>

<style>
	svg {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
