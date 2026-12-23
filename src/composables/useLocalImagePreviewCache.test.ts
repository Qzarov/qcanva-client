// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetLocalImagePreviewCacheForTests,
  aliasUploadedFilePreview,
  getLocalPreview,
  isBrowserDecodableImage,
  registerUploadedFilePreview,
} from './useLocalImagePreviewCache';

describe('useLocalImagePreviewCache', () => {
  let blobSeq = 0;
  const revoked: string[] = [];

  beforeEach(() => {
    blobSeq = 0;
    revoked.length = 0;
    __resetLocalImagePreviewCacheForTests();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:local-${++blobSeq}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revoked.push(url);
    });
  });

  afterEach(() => {
    __resetLocalImagePreviewCacheForTests();
    vi.restoreAllMocks();
  });

  it('classifies browser-decodable images vs RAW and videos accurately', () => {
    expect(isBrowserDecodableImage({ name: 'IMG_001.JPG', mime: 'image/jpeg' })).toBe(true);
    expect(isBrowserDecodableImage({ name: 'shot.png', mime: '' })).toBe(true);
    expect(isBrowserDecodableImage({ name: 'pic.webp' })).toBe(true);
    expect(isBrowserDecodableImage({ name: 'clip.avif' })).toBe(true);
    expect(isBrowserDecodableImage({ name: 'raw.CR2', mime: 'image/x-canon-cr2' })).toBe(false);
    expect(isBrowserDecodableImage({ name: 'raw.ARW' })).toBe(false);
    expect(isBrowserDecodableImage({ name: 'raw.dng' })).toBe(false);
    expect(isBrowserDecodableImage({ name: 'movie.jpg', kind: 'video' })).toBe(false);
  });

  it('registers immediate blob URL keyed by tempId, name:size, and later bound server fileId', async () => {
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'vacation.jpg', { type: 'image/jpeg' });
    const handle = registerUploadedFilePreview(file, { tempId: 'tmp-1' });

    expect(handle.fullUrl).toBe('blob:local-1');
    expect(getLocalPreview({ tempId: 'tmp-1' })?.fullUrl).toBe('blob:local-1');
    expect(getLocalPreview({ name: 'vacation.jpg', bytes: 4 })?.fullUrl).toBe('blob:local-1');

    handle.bindIds({ fileId: 'srv-42' });
    expect(getLocalPreview({ fileId: 'srv-42' })?.fullUrl).toBe('blob:local-1');

    aliasUploadedFilePreview({ fileId: 'srv-42' }, { photoId: 'photo-99' });
    expect(getLocalPreview({ photoId: 'photo-99' })?.fullUrl).toBe('blob:local-1');
  });

  it('generates scaled <= 420px WebP thumbnail via createImageBitmap + OffscreenCanvas', async () => {
    const thumbBlob = new Blob(['webp-data'], { type: 'image/webp' });
    const drawImage = vi.fn();
    const close = vi.fn();

    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 1680, height: 840, close }),
    );
    class FakeOffscreenCanvas {
      width: number;
      height: number;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return { drawImage };
      }
      convertToBlob() {
        return Promise.resolve(thumbBlob);
      }
    }
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);

    const file = new File([new Uint8Array(10)], 'wide.png', { type: 'image/png' });
    const handle = registerUploadedFilePreview(file, { fileId: 'f-wide' });
    const thumbUrl = await handle.thumbReady;

    expect(thumbUrl).toBe('blob:local-2');
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 420, 210);
    expect(close).toHaveBeenCalledTimes(1);
    expect(getLocalPreview({ fileId: 'f-wide' })?.thumbUrl).toBe('blob:local-2');
    expect(getLocalPreview({ fileId: 'f-wide' })?.fullUrl).toBe('blob:local-1');

    vi.unstubAllGlobals();
  });

  it('evicts oldest object URLs when exceeding 120-entry LRU bound', () => {
    for (let i = 0; i < 125; i++) {
      const f = new File([new Uint8Array([i % 255])], `p-${i}.jpg`, { type: 'image/jpeg' });
      registerUploadedFilePreview(f, { fileId: `id-${i}` });
    }
    expect(getLocalPreview({ fileId: 'id-0' })).toBeNull();
    expect(getLocalPreview({ fileId: 'id-4' })).toBeNull();
    expect(getLocalPreview({ fileId: 'id-5' })?.fullUrl).toBeTruthy();
    expect(getLocalPreview({ fileId: 'id-124' })?.fullUrl).toBeTruthy();
    expect(revoked.length).toBeGreaterThanOrEqual(5);
  });
});
