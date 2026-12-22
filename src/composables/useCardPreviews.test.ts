import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { driveApi } from '../api/drive';
import { useCardPreviews } from './useCardPreviews';

describe('useCardPreviews', () => {
  let scope: EffectScope;
  const start = () => scope.run(() => useCardPreviews())!;
  beforeEach(() => { vi.useFakeTimers(); scope = effectScope(); });
  afterEach(() => { scope.stop(); vi.restoreAllMocks(); vi.useRealTimers(); });

  it('asks signed links for Drive files instead of the unauthenticated /thumb route', async () => {
    const links = vi.spyOn(driveApi, 'getThumbLinks').mockResolvedValue({ links: { f1: { status: 'ready', url: '/api/drive/thumbs/f1?t=x' } } });
    const p = start();
    await p.load([{ key: 'file:f1', fileId: 'f1', previewUrl: '/api/drive/files/f1/thumb' }]);
    expect(links).toHaveBeenCalledWith(['f1']);
    expect(p.previewOf('file:f1')).toContain('/api/drive/thumbs/f1?t=x');
    await p.load([{ key: 'file:f1', fileId: 'f1' }]);
    expect(links).toHaveBeenCalledTimes(1);
  });

  it('uses share-token previews as they are', async () => {
    const links = vi.spyOn(driveApi, 'getThumbLinks').mockResolvedValue({ links: {} });
    const p = start();
    await p.load([{ key: 'y', fileId: null, previewUrl: '/api/s/tok/yandex/preview' }]);
    expect(links).not.toHaveBeenCalled();
    expect(p.previewOf('y')).toContain('/api/s/tok/yandex/preview');
  });

  it('asks again while a picture is being made', async () => {
    vi.spyOn(driveApi, 'getThumbLinks')
      .mockResolvedValueOnce({ links: { f1: { status: 'pending' } } })
      .mockResolvedValueOnce({ links: { f1: { status: 'ready', url: '/api/drive/thumbs/f1?t=y' } } });
    const p = start();
    await p.load([{ key: 'k', fileId: 'f1' }]);
    expect(p.previewOf('k')).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(p.previewOf('k')).toContain('t=y');
  });

  it('renews a failed link once, then keeps the icon', async () => {
    vi.spyOn(driveApi, 'getThumbLinks').mockResolvedValue({ links: { f1: { status: 'ready', url: '/api/drive/thumbs/f1?t=z' } } });
    const p = start();
    const source = { key: 'k', fileId: 'f1' };
    await p.load([source]);
    p.onError(source);
    await vi.advanceTimersByTimeAsync(0);
    expect(p.previewOf('k')).not.toBeNull();
    p.onError(source);
    expect(p.previewOf('k')).toBeNull();
  });
});
