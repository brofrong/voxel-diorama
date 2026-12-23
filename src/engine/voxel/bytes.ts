/** Файл `.vxb` не читается: чужой, обрезан или другой версии. */
export class VxbError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'VxbError';
	}
}

/** Растущий буфер для записи; числа — little-endian. */
export class ByteWriter {
	private buf = new Uint8Array(4096);
	private view = new DataView(this.buf.buffer);
	length = 0;

	private ensure(extra: number): void {
		if (this.length + extra <= this.buf.length) return;
		let capacity = this.buf.length * 2;
		while (capacity < this.length + extra) capacity *= 2;
		const next = new Uint8Array(capacity);
		next.set(this.buf.subarray(0, this.length));
		this.buf = next;
		this.view = new DataView(next.buffer);
	}

	u8(v: number): void {
		this.ensure(1);
		this.view.setUint8(this.length, v);
		this.length += 1;
	}

	u16(v: number): void {
		this.ensure(2);
		this.view.setUint16(this.length, v, true);
		this.length += 2;
	}

	u32(v: number): void {
		this.ensure(4);
		this.view.setUint32(this.length, v, true);
		this.length += 4;
	}

	f32(v: number): void {
		this.ensure(4);
		this.view.setFloat32(this.length, v, true);
		this.length += 4;
	}

	/** Целое переменной длины: по 7 бит в байте, младшие первыми. */
	varint(v: number): void {
		let rest = v;
		while (rest > 127) {
			this.u8((rest & 127) | 128);
			rest = Math.floor(rest / 128);
		}
		this.u8(rest);
	}

	raw(bytes: Uint8Array): void {
		this.ensure(bytes.length);
		this.buf.set(bytes, this.length);
		this.length += bytes.length;
	}

	bytes(): Uint8Array {
		return this.buf.slice(0, this.length);
	}
}

export class ByteReader {
	private readonly view: DataView;
	private offset = 0;

	constructor(private readonly source: Uint8Array) {
		this.view = new DataView(source.buffer, source.byteOffset, source.byteLength);
	}

	private take(n: number): number {
		if (this.offset + n > this.source.length) throw new VxbError('файл .vxb обрезан');
		const at = this.offset;
		this.offset += n;
		return at;
	}

	u8(): number {
		return this.source[this.take(1)];
	}

	u16(): number {
		return this.view.getUint16(this.take(2), true);
	}

	u32(): number {
		return this.view.getUint32(this.take(4), true);
	}

	f32(): number {
		return this.view.getFloat32(this.take(4), true);
	}

	varint(): number {
		let value = 0;
		for (let scale = 1; ; scale *= 128) {
			const byte = this.u8();
			value += (byte & 127) * scale;
			if (byte < 128) return value;
			if (scale > 2 ** 28) throw new VxbError('повреждённое число в .vxb');
		}
	}

	/** Вид на байты без копирования. */
	raw(n: number): Uint8Array {
		const at = this.take(n);
		return this.source.subarray(at, at + n);
	}
}

export async function deflate(data: Uint8Array): Promise<Uint8Array> {
	// Под Bun сжимаем синхронно: CompressionStream там даёт разные байты для одного и того же
	// входа от вызова к вызову (зависит от нарезки потока), а запекание должно быть детерминированным.
	if (typeof Bun !== 'undefined') return new Uint8Array(Bun.deflateSync(new Uint8Array(data)));
	return through(data, new CompressionStream('deflate-raw'));
}

export async function inflate(data: Uint8Array): Promise<Uint8Array> {
	try {
		return await through(data, new DecompressionStream('deflate-raw'));
	} catch {
		throw new VxbError('не удалось распаковать .vxb — файл повреждён');
	}
}

async function through(
	data: Uint8Array,
	stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
	const response = new Response(new Blob([new Uint8Array(data)]).stream().pipeThrough(stream));
	return new Uint8Array(await response.arrayBuffer());
}
