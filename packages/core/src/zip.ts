/**
 * A small ZIP writer and reader for project files. Files are stored as they are, without compression (video, pictures
 * and sound are already compressed), and the format switches to ZIP64 when a file or the archive passes 4 GB.
 * Works on Blobs, so large media are streamed through, never copied whole into memory.
 */

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 of some bytes, carrying on from an earlier value (start with 0). */
export function crc32(bytes: Uint8Array, prev = 0): number {
  let c = ~prev >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

async function blobCrc(b: Blob): Promise<number> {
  let c = 0;
  const reader = b.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return c;
    c = crc32(value, c);
  }
}

export interface ZipInput {
  /** Path inside the archive, with forward slashes. */
  name: string;
  data: Blob | Uint8Array | string;
}

export interface ZipOptions {
  /** Write ZIP64 records even for small archives (for testing). */
  zip64?: boolean;
  /** Called with the share of files whose checksums are done. */
  onProgress?: (f: number) => void;
}

const LIMIT = 0xffffffff;
const enc = new TextEncoder();

class Bytes {
  private b: Uint8Array;
  private v: DataView;
  private i = 0;
  constructor(n: number) {
    this.b = new Uint8Array(n);
    this.v = new DataView(this.b.buffer);
  }
  u16(x: number) {
    this.v.setUint16(this.i, x, true);
    this.i += 2;
    return this;
  }
  u32(x: number) {
    this.v.setUint32(this.i, x >>> 0, true);
    this.i += 4;
    return this;
  }
  u64(x: number) {
    this.v.setUint32(this.i, x % 0x100000000, true);
    this.v.setUint32(this.i + 4, Math.floor(x / 0x100000000), true);
    this.i += 8;
    return this;
  }
  bytes(x: Uint8Array) {
    this.b.set(x, this.i);
    this.i += x.length;
    return this;
  }
  done(): Uint8Array {
    return this.b.subarray(0, this.i);
  }
}

function asBlob(d: ZipInput['data']): Blob {
  return d instanceof Blob ? d : new Blob([typeof d === 'string' ? enc.encode(d) : d]);
}

/** Packs the files into one ZIP archive. */
export async function buildZip(files: ZipInput[], o: ZipOptions = {}): Promise<Blob> {
  const parts: (Blob | Uint8Array)[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // DOS date for 1 Jan 2025 00:00, so the same project always packs to the same bytes.
  const time = 0, date = ((2025 - 1980) << 9) | (1 << 5) | 1;
  for (let k = 0; k < files.length; k++) {
    const f = files[k]!;
    const blob = asBlob(f.data);
    const size = blob.size;
    const crc = await blobCrc(blob);
    o.onProgress?.((k + 1) / files.length);
    const name = enc.encode(f.name);
    const big = !!o.zip64 || size >= LIMIT || offset >= LIMIT;
    // Local header: with ZIP64 the sizes live in an extra field.
    const local = new Bytes(30 + name.length + 20)
      .u32(0x04034b50).u16(big ? 45 : 20).u16(0x0800).u16(0).u16(time).u16(date).u32(crc)
      .u32(big ? LIMIT : size).u32(big ? LIMIT : size).u16(name.length).u16(big ? 20 : 0).bytes(name);
    if (big) local.u16(0x0001).u16(16).u64(size).u64(size);
    const head = local.done();
    parts.push(head, blob);
    const extra = big ? new Bytes(28).u16(0x0001).u16(24).u64(size).u64(size).u64(offset).done() : new Uint8Array(0);
    central.push(
      new Bytes(46 + name.length + extra.length)
        .u32(0x02014b50).u16(big ? 45 : 20).u16(big ? 45 : 20).u16(0x0800).u16(0).u16(time).u16(date).u32(crc)
        .u32(big ? LIMIT : size).u32(big ? LIMIT : size).u16(name.length).u16(extra.length).u16(0).u16(0).u16(0).u32(0)
        .u32(big ? LIMIT : offset).bytes(name).bytes(extra).done(),
    );
    offset += head.length + size;
  }
  const cdStart = offset;
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  parts.push(...central);
  const big = !!o.zip64 || cdStart >= LIMIT || files.length >= 0xffff;
  if (big) {
    parts.push(
      new Bytes(56).u32(0x06064b50).u64(44).u16(45).u16(45).u32(0).u32(0).u64(files.length).u64(files.length).u64(cdSize).u64(cdStart).done(),
      new Bytes(20).u32(0x07064b50).u32(0).u64(cdStart + cdSize).u32(1).done(),
    );
  }
  parts.push(
    new Bytes(22).u32(0x06054b50).u16(0).u16(0).u16(big ? 0xffff : files.length).u16(big ? 0xffff : files.length)
      .u32(big ? LIMIT : cdSize).u32(big ? LIMIT : cdStart).u16(0).done(),
  );
  return new Blob(parts, { type: 'application/zip' });
}

export interface ZipEntry {
  name: string;
  size: number;
  crc: number;
  /** The file's bytes, as a slice of the archive. */
  blob: Blob;
}

async function view(b: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await b.slice(start, end).arrayBuffer());
}
const u64 = (v: DataView, i: number) => v.getUint32(i, true) + v.getUint32(i + 4, true) * 0x100000000;

/** Reads the list of files in a ZIP archive made without compression. Throws a plain message if it can't. */
export async function readZip(zip: Blob): Promise<ZipEntry[]> {
  const tailLen = Math.min(zip.size, 22 + 0xffff + 20);
  const tail = await view(zip, zip.size - tailLen, zip.size);
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This isn’t a Clipora project file.');
  let count = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdStart = tail.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === LIMIT || cdStart === LIMIT) {
    const loc = eocd - 20;
    if (loc < 0 || tail.getUint32(loc, true) !== 0x07064b50) throw new Error('This project file is damaged.');
    const at = u64(tail, loc + 8);
    const z = await view(zip, at, at + 56);
    if (z.getUint32(0, true) !== 0x06064b50) throw new Error('This project file is damaged.');
    count = u64(z, 32);
    cdSize = u64(z, 40);
    cdStart = u64(z, 48);
  }
  const cd = await view(zip, cdStart, cdStart + cdSize);
  const dec = new TextDecoder();
  const out: ZipEntry[] = [];
  let i = 0;
  for (let n = 0; n < count; n++) {
    if (cd.getUint32(i, true) !== 0x02014b50) throw new Error('This project file is damaged.');
    const method = cd.getUint16(i + 10, true);
    const crc = cd.getUint32(i + 16, true);
    let size = cd.getUint32(i + 24, true);
    const nameLen = cd.getUint16(i + 28, true), extraLen = cd.getUint16(i + 30, true), commentLen = cd.getUint16(i + 32, true);
    let localAt = cd.getUint32(i + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + i + 46, nameLen));
    // ZIP64 extra: the fields that read as 0xFFFFFFFF follow in order.
    let e = i + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = cd.getUint16(e, true), len = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let p = e + 4;
        if (cd.getUint32(i + 24, true) === LIMIT) (size = u64(cd, p)), (p += 8);
        if (cd.getUint32(i + 20, true) === LIMIT) p += 8;
        if (cd.getUint32(i + 42, true) === LIMIT) localAt = u64(cd, p);
      }
      e += 4 + len;
    }
    if (method !== 0) throw new Error(`"${name}" is compressed; Clipora project files are stored without compression.`);
    const lh = await view(zip, localAt, localAt + 30);
    if (lh.getUint32(0, true) !== 0x04034b50) throw new Error('This project file is damaged.');
    const start = localAt + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    if (start + size > zip.size) throw new Error('This project file is cut short. Copy it again and try once more.');
    out.push({ name, size, crc, blob: zip.slice(start, start + size) });
    i += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** True when a file's bytes match the checksum the archive recorded. */
export async function zipEntryOk(e: ZipEntry): Promise<boolean> {
  return (await blobCrc(e.blob)) === e.crc;
}
