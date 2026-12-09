import { thumbHashToDataURL } from 'thumbhash';

export const THUMBHASH_CACHE_MAX = 2000;

const cache = new Map<string, string | null>();

export function clearThumbhashCache(): void {
  cache.clear();
}

function decodeBase64(input: string): Uint8Array {
  const binary = atob(input);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeThumbhash(hash: string): string | null {
  try {
    const bytes = decodeBase64(hash);
    if (bytes.length < 5) return null;
    const hasAlpha = (bytes[2]! & 0x80) !== 0;
    if (hasAlpha && bytes.length < 6) return null;
    if ((bytes[3]! & 7) === 0) return null;
    return thumbHashToDataURL(bytes);
  } catch {
    return null;
  }
}

export function thumbhashDataUrl(hash: string | null | undefined): string | null {
  if (typeof hash !== 'string' || hash.length === 0) return null;

  if (cache.has(hash)) {
    const cached = cache.get(hash) ?? null;
    cache.delete(hash);
    cache.set(hash, cached);
    return cached;
  }

  const result = decodeThumbhash(hash);
  cache.set(hash, result);
  if (cache.size > THUMBHASH_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return result;
}
