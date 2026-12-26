/** Just enough zip: read entries out of an export, and pack a few small files uncompressed. */
export interface Entry { name: string; data: Uint8Array<ArrayBuffer> }
const MAX_ENTRY = 60 * 1024 * 1024;

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > MAX_ENTRY) { await reader.cancel(); throw new Error("That zip unpacks to more than 60 MB."); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

export async function unzip(buffer: ArrayBuffer, wanted: (name: string) => boolean): Promise<Entry[]> {
  const bad = new Error("That zip file is damaged.");
  const v = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw bad;
  const out: Entry[] = [];
  try {
    let at = v.getUint32(end + 16, true);
    for (let i = v.getUint16(end + 10, true); i > 0; i--) {
      if (v.getUint32(at, true) !== 0x02014b50) throw bad;
      const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameLength = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
      if (wanted(name)) {
        const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const data = new Uint8Array(buffer, from, size);
        out.push({ name, data: method === 0 ? data : await inflate(data) });
      }
      at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
  } catch (e) {
    throw e instanceof RangeError || e instanceof TypeError ? bad : e;
  }
  return out;
}

function crc32(data: Uint8Array) {
  let c = ~0;
  for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c >>> 0;
}

export function zip(entries: Entry[]): Blob {
  const parts: Uint8Array<ArrayBuffer>[] = [], index: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0, indexSize = 0;
  const record = (signature: number, central: boolean, name: Uint8Array, e: Entry) => {
    const b = new Uint8Array((central ? 46 : 30) + name.length), v = new DataView(b.buffer), o = central ? 2 : 0;
    v.setUint32(0, signature, true);
    if (central) v.setUint16(4, 20, true);
    v.setUint16(4 + o, 20, true);
    v.setUint16(6 + o, 0x800, true); // Names are UTF-8.
    v.setUint16(12 + o, 0x21, true); // 1 January 1980: the earliest date a zip can hold.
    v.setUint32(14 + o, crc32(e.data), true);
    v.setUint32(18 + o, e.data.length, true);
    v.setUint32(22 + o, e.data.length, true);
    v.setUint16(26 + o, name.length, true);
    if (central) v.setUint32(42, offset, true);
    b.set(name, central ? 46 : 30);
    return b;
  };
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const head = record(0x04034b50, false, name, e), entry = record(0x02014b50, true, name, e);
    parts.push(head, e.data);
    index.push(entry);
    offset += head.length + e.data.length;
    indexSize += entry.length;
  }
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, entries.length, true);
  v.setUint16(10, entries.length, true);
  v.setUint32(12, indexSize, true);
  v.setUint32(16, offset, true);
  return new Blob([...parts, ...index, end], { type: "application/zip" });
}
