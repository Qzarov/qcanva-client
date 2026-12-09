import { beforeEach, describe, expect, it, vi } from 'vitest';

const decodeSpy = vi.hoisted(() => vi.fn());

vi.mock('thumbhash', async (importOriginal) => {
  const actual = await importOriginal<typeof import('thumbhash')>();
  decodeSpy.mockImplementation(actual.thumbHashToDataURL);
  return {
    ...actual,
    thumbHashToDataURL: decodeSpy,
  };
});

import {
  clearThumbhashCache,
  THUMBHASH_CACHE_MAX,
  thumbhashDataUrl,
} from './thumbhashPlaceholder';

const SAMPLE_THUMBHASH = '1QcSHQRnh493V4dIh4eXh1h4kJUI';

function makeValidThumbhash(seed: number): string {
  const bytes = new Uint8Array(18);
  // First 3 bytes: l_dc, p_dc, q_dc, l_scale, hasAlpha=0
  bytes[0] = seed & 0xff;
  bytes[1] = (seed >> 8) & 0xff;
  bytes[2] = (seed >> 16) & 0x7f; // keep hasAlpha=0
  // Byte 3: low 3 bits (lx or ly) must be non-zero (1..7)
  bytes[3] = ((seed & 0x1f) << 3) | ((seed % 7) + 1);
  bytes[4] = 0x80; // landscape
  for (let i = 5; i < bytes.length; i++) {
    bytes[i] = (seed + i * 31) & 0xff;
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

describe('thumbhashDataUrl', () => {
  beforeEach(() => {
    clearThumbhashCache();
    decodeSpy.mockClear();
  });

  it('decodes valid thumbhash to data url', () => {
    const url = thumbhashDataUrl(SAMPLE_THUMBHASH);
    expect(url).toBeTypeOf('string');
    expect(url?.startsWith('data:image/png;base64,')).toBe(true);
    expect(decodeSpy).toHaveBeenCalledTimes(1);
  });

  it('returns null for null/empty', () => {
    expect(thumbhashDataUrl(null)).toBeNull();
    expect(thumbhashDataUrl(undefined)).toBeNull();
    expect(thumbhashDataUrl('')).toBeNull();
    expect(decodeSpy).not.toHaveBeenCalled();
  });

  it('returns null for garbage string without throwing', () => {
    expect(() => thumbhashDataUrl('!!!not-base64!!!')).not.toThrow();
    expect(thumbhashDataUrl('!!!not-base64!!!')).toBeNull();
    expect(thumbhashDataUrl('not-valid-base64')).toBeNull();
    // Valid base64 but too short for a 5-byte ThumbHash header
    expect(thumbhashDataUrl('AAAA')).toBeNull();
    // Valid base64 length >= 5 but degenerate zero dimension bits (byte[3] & 7 === 0)
    expect(thumbhashDataUrl('AAAAAAAA')).toBeNull();
  });

  it('caches by hash (second call does not decode again)', () => {
    const first = thumbhashDataUrl(SAMPLE_THUMBHASH);
    const second = thumbhashDataUrl(SAMPLE_THUMBHASH);
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(decodeSpy).toHaveBeenCalledTimes(1);
  });

  it('evicts least-recently-used entry when cache exceeds 2000 entries', () => {
    expect(THUMBHASH_CACHE_MAX).toBe(2000);
    const h0 = makeValidThumbhash(1);
    const h1 = makeValidThumbhash(2);

    thumbhashDataUrl(h0);
    thumbhashDataUrl(h1);
    for (let i = 3; i <= THUMBHASH_CACHE_MAX; i++) {
      thumbhashDataUrl(makeValidThumbhash(i));
    }
    expect(decodeSpy).toHaveBeenCalledTimes(THUMBHASH_CACHE_MAX);

    // Touch h0 so h1 becomes the least-recently-used entry
    thumbhashDataUrl(h0);
    expect(decodeSpy).toHaveBeenCalledTimes(THUMBHASH_CACHE_MAX);

    // Adding one more entry should evict h1, keeping h0
    thumbhashDataUrl(makeValidThumbhash(THUMBHASH_CACHE_MAX + 1));
    expect(decodeSpy).toHaveBeenCalledTimes(THUMBHASH_CACHE_MAX + 1);

    // h0 is still cached
    thumbhashDataUrl(h0);
    expect(decodeSpy).toHaveBeenCalledTimes(THUMBHASH_CACHE_MAX + 1);

    // h1 was evicted and must be decoded again
    thumbhashDataUrl(h1);
    expect(decodeSpy).toHaveBeenCalledTimes(THUMBHASH_CACHE_MAX + 2);
  });
});
