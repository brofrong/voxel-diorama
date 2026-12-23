/** RGBA8 → BMP 32 бита: единственный несжатый формат, который понимает Bun.Image. */
export function toBmp(rgba: Uint8Array, width: number, height: number): Uint8Array {
	const head = 14 + 40;
	const out = new Uint8Array(head + width * height * 4);
	const view = new DataView(out.buffer);
	view.setUint16(0, 0x4d42, true);
	view.setUint32(2, out.length, true);
	view.setUint32(10, head, true);
	view.setUint32(14, 40, true);
	view.setInt32(18, width, true);
	// Отрицательная высота — строки сверху вниз.
	view.setInt32(22, -height, true);
	view.setUint16(26, 1, true);
	view.setUint16(28, 32, true);
	for (let i = 0, o = head; i < rgba.length; i += 4, o += 4) {
		out[o] = rgba[i + 2];
		out[o + 1] = rgba[i + 1];
		out[o + 2] = rgba[i];
		out[o + 3] = 255;
	}
	return out;
}

/** Кодирует кадр в формат по расширению файла. */
export async function encodeImage(
	rgba: Uint8Array,
	width: number,
	height: number,
	path: string,
): Promise<Uint8Array> {
	const image = new Bun.Image(toBmp(rgba, width, height));
	if (path.endsWith('.webp')) return await image.webp({ quality: 92 }).bytes();
	if (/\.jpe?g$/.test(path)) return await image.jpeg({ quality: 94 }).bytes();
	return await image.png().bytes();
}
