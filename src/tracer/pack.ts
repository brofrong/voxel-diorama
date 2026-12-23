/**
 * Сцена ↔ байты: JSON с описанием и массивы следом. Через такой файл сборка мира (обычный Bun)
 * передаёт сцену скомпилированному трассировщику.
 */
const TYPES = { Uint8Array, Int8Array, Int16Array, Int32Array, Float32Array } as const;
type TypeName = keyof typeof TYPES;

interface Ref {
	$: TypeName;
	at: number;
	n: number;
}

const isRef = (v: object): v is Ref => '$' in v;

export function pack(value: unknown): Uint8Array {
	const parts: Uint8Array[] = [];
	let at = 0;
	const json = JSON.stringify(value, (_key, v: unknown) => {
		if (!ArrayBuffer.isView(v)) return v;
		const name = v.constructor.name as TypeName;
		if (!(name in TYPES)) throw new Error(`pack: неизвестный тип ${name}`);
		const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
		const ref: Ref = { $: name, at, n: bytes.length / TYPES[name].BYTES_PER_ELEMENT };
		parts.push(bytes);
		at += Math.ceil(bytes.length / 4) * 4;
		return ref;
	});
	const head = new TextEncoder().encode(json);
	const start = 8 + Math.ceil(head.length / 4) * 4;
	const out = new Uint8Array(start + at);
	new DataView(out.buffer).setUint32(0, head.length, true);
	new DataView(out.buffer).setUint32(4, start, true);
	out.set(head, 8);
	let to = start;
	for (const bytes of parts) {
		out.set(bytes, to);
		to += Math.ceil(bytes.length / 4) * 4;
	}
	return out;
}

export function unpack<T>(bytes: Uint8Array): T {
	// Массивам нужна выровненная память.
	const data = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
	const view = new DataView(data.buffer, data.byteOffset);
	const length = view.getUint32(0, true);
	const start = view.getUint32(4, true);
	return JSON.parse(new TextDecoder().decode(data.subarray(8, 8 + length)), (_key, v: unknown) => {
		if (typeof v !== 'object' || v === null || !isRef(v)) return v;
		return new TYPES[v.$](data.buffer as ArrayBuffer, data.byteOffset + start + v.at, v.n);
	}) as T;
}
