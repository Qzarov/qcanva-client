import { Inflate } from 'fflate/browser';

const MiB = 1024 ** 2;
const limits = new Map([
  ['manifest.json', 64 * 1024], ['content.json', 64 * MiB],
  ['changes.bin', 64 * MiB], ['preview.webp', 2 * MiB],
]);
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Архив QCanvas повреждён или превышает допустимый размер.');
}

// Never pass a whole untrusted compressed stream to an unbounded inflater.
// A fixed output buffer alone can silently truncate data in fflate.
function inflate(body: Uint8Array, size: number) {
  const result = new Uint8Array(size);
  let written = 0;
  const stream = new Inflate(chunk => {
    check(written + chunk.length <= size);
    result.set(chunk, written);
    written += chunk.length;
  });
  const step = 2048;
  check(body.length > 0);
  for (let i = 0; i < body.length; i += step) {
    stream.push(body.subarray(i, i + step), i + step >= body.length);
    check(written < size || i + step * 2 >= body.length);
  }
  check(written === size);
  return result;
}

/** Only the flat, single-disk ZIP subset emitted by the qspace-doc v1 writer. */
export function readArchive(bytes: Uint8Array) {
  const end = bytes.length - 22;
  check(end >= 0 && bytes.length <= 64 * MiB);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const nameAt = (start: number, length: number) => decoder.decode(bytes.subarray(start, start + length));

  check(u32(end) === 0x06054b50 && u32(end + 4) === 0 && u16(end + 20) === 0);
  const count = u16(end + 10);
  const central = u32(end + 16);
  check(count <= 16 && u16(end + 8) === count && central + u32(end + 12) === end);
  const entries = new Map<string, { body: Uint8Array; size: number; method: number; crc: number }>();
  let offset = central;
  let local = 0;
  let total = 0;
  for (let i = 0; i < count; i++) {
    check(offset + 46 <= end && u32(offset) === 0x02014b50);
    const flags = u16(offset + 8);
    const method = u16(offset + 10);
    const crc = u32(offset + 16);
    const compressed = u32(offset + 20);
    const size = u32(offset + 24);
    const length = u16(offset + 28);
    const next = offset + 46 + length + u16(offset + 30) + u16(offset + 32);
    check(next <= end && u16(offset + 34) === 0 && u32(offset + 42) === local);
    const name = nameAt(offset + 46, length);
    const limit = limits.get(name);
    total += size;
    check(limit && !entries.has(name) && size <= limit && total <= 128 * MiB);
    check((flags & ~0x0806) === 0 && (method === 8 || (method === 0 && compressed === size)));

    check(local + 30 <= central && u32(local) === 0x04034b50);
    check(u16(local + 6) === flags && u16(local + 8) === method && u32(local + 14) === crc);
    check(u32(local + 18) === compressed && u32(local + 22) === size && u16(local + 26) === length);
    const start = local + 30 + length + u16(local + 28);
    check(start + compressed <= central && nameAt(local + 30, length) === name);
    entries.set(name, { body: bytes.subarray(start, start + compressed), size, method, crc });
    offset = next;
    local = start + compressed;
  }
  check(offset === end && local === central && entries.has('manifest.json') && entries.has('content.json'));

  const files = new Map<string, Uint8Array>();
  for (const [name, entry] of entries) {
    const data = entry.method === 0 ? entry.body : inflate(entry.body, entry.size);
    check(crc32(data) === entry.crc);
    if (name === 'preview.webp') {
      check(decoder.decode(data.subarray(0, 4)) === 'RIFF' && decoder.decode(data.subarray(8, 12)) === 'WEBP');
    }
    files.set(name, data);
  }
  return files;
}
