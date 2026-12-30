import { describe, expect, it } from 'vitest';
import { largerPictureUrl } from './larger-picture';

describe('largerPictureUrl', () => {
  it('asks each kind of link for its larger picture and keeps what it is signed with', () => {
    expect(largerPictureUrl('https://hub/api/media/abc/rendition?size=thumbnail&t=a%2Bb')).toBe('https://hub/api/media/abc/rendition?size=preview&t=a%2Bb');
    expect(largerPictureUrl('/api/drive/thumbs/f-1?t=x')).toBe('/api/drive/thumbs/f-1?t=x&size=preview');
    expect(largerPictureUrl('/api/yandex-disk/thumb?path=%2FA+b.jpg&size=M&t=x')).toBe('/api/yandex-disk/thumb?path=%2FA+b.jpg&size=M&t=x&large=1');
    expect(largerPictureUrl('/api/yandex-disk/preview?path=%2Fa&size=L&t=x')).toContain('size=L&t=x&large=1');
    expect(largerPictureUrl('/api/s/tok/yandex/preview')).toBe('/api/s/tok/yandex/preview?size=XXL');
  });

  it('has nothing larger for a large picture, a local one or an unknown link', () => {
    for (const url of [
      '/api/media/abc/rendition?size=preview&t=x',
      '/api/drive/thumbs/f-1?t=x&size=preview',
      '/api/yandex-disk/thumb?path=%2Fa.jpg&size=M&t=x&large=1',
      'blob:https://app/1',
      'data:image/png;base64,AA',
      '/api/s/tok/file/f?size=thumbnail',
      'https://elsewhere/a.jpg?size=thumbnail',
    ]) {
      expect(largerPictureUrl(url)).toBeNull();
    }
  });
});
