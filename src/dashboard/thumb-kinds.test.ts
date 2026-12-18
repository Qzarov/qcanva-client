import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasCardPicture, isBrowserImage, isPictureFile, isVideoFile } from './thumb-kinds';

describe('extended Q Disk pictures', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('is opt-in and never requests extra previews on Yandex', () => {
    vi.stubEnv('VITE_QSPACE_EXTENDED_THUMBS_ENABLED', undefined);
    expect(hasCardPicture({ name: 'book.py' })).toBe(false);
    expect(hasCardPicture({ name: 'book.pdf' })).toBe(true);
    vi.stubEnv('VITE_QSPACE_EXTENDED_THUMBS_ENABLED', '1');
    expect(hasCardPicture({ name: 'book.py' }, false)).toBe(false);
    expect(hasCardPicture({ name: 'file.unknown' })).toBe(false);
  });

  it.each('doc docx odt rtf xls xlsx ods ppt pptx odp csv tsv zip rar 7z tar gz tgz bz2 xz tbz tbz2 txz tar.gz tar.xz'.split(' '))('does not request .%s previews', ext => {
    vi.stubEnv('VITE_QSPACE_EXTENDED_THUMBS_ENABLED', '1');
    expect(hasCardPicture({ name: 'file.' + ext.toUpperCase(), mime: 'application/octet-stream' })).toBe(false);
  });

  it.each(['svg', 'TS', 'vue', 'py', 'json', 'wav', 'mp3', 'PSD'])('requests .%s previews', ext => {
    vi.stubEnv('VITE_QSPACE_EXTENDED_THUMBS_ENABLED', '1');
    expect(hasCardPicture({ name: 'file.' + ext, mime: 'application/octet-stream' })).toBe(true);
  });

  it('keeps SVG out of browser fallbacks and video TS in video playback', () => {
    vi.stubEnv('VITE_QSPACE_EXTENDED_THUMBS_ENABLED', '1');
    const logo = { name: 'logo', mime: 'image/svg+xml' };
    expect(hasCardPicture(logo)).toBe(true);
    expect(isBrowserImage(logo)).toBe(false);
    for (const mime of ['image/jpeg', 'image/svg+xml', 'image/unknown']) {
      const file = { name: 'logo.SVG', kind: 'photo', mime };
      expect(hasCardPicture(file)).toBe(true);
      expect(isPictureFile(file)).toBe(false);
      expect(isBrowserImage(file)).toBe(false);
    }
    expect(isVideoFile({ name: 'movie.ts', mime: 'video/mp2t' })).toBe(true);
  });
});
