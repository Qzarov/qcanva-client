// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedItem } from '../../api/photos';

const renditionMock = vi.fn<(hash: string, size: string) => Promise<string>>();
const linkMock = vi.fn<(id: string) => Promise<{ url: string; expiresAt: string }>>();

function mkItem(over: Partial<FeedItem> = {}): FeedItem {
  return {
    fileId: 'f1',
    hash: 'h1',
    name: 'photo.jpg',
    mime: 'image/jpeg',
    kind: 'photo',
    processed: true,
    takenAt: '2026-10-15T12:00:00.000Z',
    localTakenAt: '2026-10-15T12:00:00.000Z',
    width: 4000,
    height: 3000,
    durationSec: null,
    bytes: 1000,
    folderId: null,
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...over,
  };
}

let wrapper: VueWrapper | null = null;

async function setup(item: FeedItem, props: Record<string, unknown> = {}) {
  const i18n = await import('../../composables/useI18n');
  i18n.useI18n().setLocale('ru');
  const { default: PhotoViewer } = await import('./PhotoViewer.vue');
  wrapper = mount(PhotoViewer, {
    props: { item, index: 1, total: 5, hasPrev: true, hasNext: true, ...props },
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}

describe('PhotoViewer', () => {
  beforeEach(() => {
    vi.resetModules();
    renditionMock.mockReset().mockImplementation(async (hash, size) => `blob:${hash}:${size}`);
    linkMock.mockReset().mockResolvedValue({ url: '/api/drive/files/v1/download?token=t', expiresAt: '' });
    vi.doMock('../../api/photos', () => ({ renditionUrl: renditionMock, isPhotosMock: () => false }));
    vi.doMock('../../api/drive', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/drive')>();
      return { ...actual, driveApi: { ...actual.driveApi, getDownloadLink: linkMock } };
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    vi.doUnmock('../../api/photos');
    vi.doUnmock('../../api/drive');
    document.body.innerHTML = '';
  });

  it('is a modal dialog with a labelled close button, counter and focus inside', async () => {
    const w = await setup(mkItem());
    const dialog = w.get('[role="dialog"]');
    expect(dialog.attributes('aria-modal')).toBe('true');
    expect(dialog.attributes('aria-label')).toBe('Просмотр фото');
    expect(w.get('[data-viewer-close]').attributes('aria-label')).toBe('Закрыть');
    expect(w.get('[data-viewer-prev]').attributes('aria-label')).toBe('Предыдущее');
    expect(w.get('[data-viewer-pos]').text()).toContain('2 из 5');
    expect(w.get('[data-viewer-name]').text()).toBe('photo.jpg');
    expect(document.activeElement).toBe(dialog.element);
  });

  it('restores focus to the opener when it closes', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const w = await setup(mkItem());
    expect(document.activeElement).not.toBe(opener);
    w.unmount();
    wrapper = null;
    expect(document.activeElement).toBe(opener);
  });

  it('shows the preview rendition', async () => {
    const w = await setup(mkItem());
    expect(w.get('[data-viewer-image]').attributes('src')).toBe('blob:h1:preview');
  });

  it('viewer falls back preview→thumbnail', async () => {
    const w = await setup(mkItem());
    await w.get('[data-viewer-image]').trigger('error');
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('src')).toBe('blob:h1:thumbnail');
    await w.get('[data-viewer-image]').trigger('error');
    await flushPromises();
    expect(w.find('[data-viewer-image]').exists()).toBe(false);
    expect(w.get('[data-viewer-not-processed]').text()).toBe('Превью недоступно');
  });

  it('falls back to the thumbnail when the preview cannot be tokenized', async () => {
    renditionMock.mockImplementation(async (hash, size) => {
      if (size === 'preview') throw new Error('no token');
      return `blob:${hash}:${size}`;
    });
    const w = await setup(mkItem());
    expect(w.get('[data-viewer-image]').attributes('src')).toBe('blob:h1:thumbnail');
  });

  it('explains an unprocessed undecodable photo', async () => {
    renditionMock.mockRejectedValue(new Error('no token'));
    const w = await setup(mkItem({ name: 'IMG_001.CR2', mime: 'image/x-canon-cr2', processed: false }));
    expect(w.get('[data-viewer-not-processed]').text()).toContain('Файл ещё не обработан');
  });

  it('plays the video rendition when there is one', async () => {
    const w = await setup(mkItem({ kind: 'video', mime: 'video/mp4', name: 'clip.mp4' }));
    expect(w.get('video[data-viewer-video]').attributes('src')).toBe('blob:h1:video');
    expect(linkMock).not.toHaveBeenCalled();
  });

  it('video without rendition uses download link', async () => {
    renditionMock.mockImplementation(async (hash, size) => {
      if (size === 'video') throw new Error('no token');
      return `blob:${hash}:${size}`;
    });
    const w = await setup(mkItem({ fileId: 'v1', kind: 'video', mime: 'video/mp4', name: 'clip.mp4' }));
    expect(linkMock).toHaveBeenCalledWith('v1');
    expect(w.get('video[data-viewer-video]').attributes('src')).toContain('/api/drive/files/v1/download');
  });

  it('a rendition that fails to play falls back to the original, then to the preview frame', async () => {
    const w = await setup(mkItem({ fileId: 'v1', kind: 'video', mime: 'video/mp4', name: 'clip.mp4' }));
    expect(w.get('video').attributes('src')).toBe('blob:h1:video');
    await w.get('video').trigger('error');
    await flushPromises();
    expect(linkMock).toHaveBeenCalledWith('v1');
    expect(w.get('video').attributes('src')).toContain('/api/drive/files/v1/download');

    await w.get('video').trigger('error');
    await flushPromises();
    expect(w.find('video').exists()).toBe(false);
    const ph = w.get('[data-viewer-video-unavailable]');
    expect(ph.find('img').attributes('src')).toBe('blob:h1:preview');
    expect(ph.get('[role="status"]').text()).toBe('Видео доступно, когда домашний компьютер в сети');
    expect(ph.find('[data-viewer-download-fallback]').exists()).toBe(true);
  });

  it('shows the same message when no link can be made', async () => {
    renditionMock.mockImplementation(async (hash, size) => {
      if (size === 'video') throw new Error('x');
      return `blob:${hash}:${size}`;
    });
    linkMock.mockRejectedValue(new Error('offline'));
    const w = await setup(mkItem({ kind: 'video', mime: 'video/mp4' }));
    const ph = w.get('[data-viewer-video-unavailable]');
    expect(ph.get('[role="status"]').text()).toBe('Видео доступно, когда домашний компьютер в сети');
    expect(ph.find('[data-viewer-download-fallback]').exists()).toBe(true);
  });

  it('skips renditionUrl("video") when videoRendition is false and loads inline original directly without 404 fallback', async () => {
    const w = await setup(
      mkItem({ fileId: 'v-pending', hash: 'h-pending', kind: 'video', mime: 'video/mp4', name: 'fresh.mp4', processed: true, videoRendition: false }),
    );
    expect(renditionMock).not.toHaveBeenCalledWith('h-pending', 'video');
    expect(linkMock).toHaveBeenCalledWith('v-pending');
    const video = w.get('video[data-viewer-video]');
    expect(video.attributes('src')).toContain('/api/drive/files/v1/download');
    expect(video.attributes('src')).toContain('inline=1');
    expect(video.attributes('preload')).toBe('metadata');
    expect(video.attributes('referrerpolicy')).toBeUndefined();
  });

  it('loads renditionUrl("video") when videoRendition is true', async () => {
    const w = await setup(
      mkItem({ fileId: 'v-ready', hash: 'h-ready', kind: 'video', mime: 'video/mp4', name: 'ready.mp4', processed: true, videoRendition: true }),
    );
    expect(renditionMock).toHaveBeenCalledWith('h-ready', 'video');
    expect(linkMock).not.toHaveBeenCalled();
    const video = w.get('video[data-viewer-video]');
    expect(video.attributes('src')).toBe('blob:h-ready:video');
    expect(video.attributes('preload')).toBe('metadata');
  });

  it('Yandex video tries direct CDN first, falls back to resolveStreamFallbackUrl, and shows unsupported-codec UX + transfer-to-qspace on second error', async () => {
    const resolveOriginalUrl = vi.fn().mockResolvedValue('https://downloader.disk.yandex.ru/disk/direct.mkv');
    const resolveStreamFallbackUrl = vi.fn().mockResolvedValue('http://localhost/api/yandex-disk/stream?path=%2FMovies%2Fclip.mkv&t=sig');
    const yandexVideo = {
      ...mkItem({
        fileId: 'yandex:/Movies/clip.mkv',
        hash: '',
        kind: 'video',
        mime: 'video/x-matroska',
        name: 'clip.mkv',
        processed: false,
      }),
      noReferrer: true,
      yandexPath: '/Movies/clip.mkv',
      resolveOriginalUrl,
      resolveStreamFallbackUrl,
    };

    const w = await setup(yandexVideo);
    expect(renditionMock).not.toHaveBeenCalled();
    expect(resolveOriginalUrl).toHaveBeenCalledTimes(1);
    expect(resolveStreamFallbackUrl).not.toHaveBeenCalled();
    const firstVideo = w.get('video[data-viewer-video]');
    expect(firstVideo.attributes('src')).toBe('https://downloader.disk.yandex.ru/disk/direct.mkv');
    expect(firstVideo.attributes('referrerpolicy')).toBeUndefined();
    expect(firstVideo.attributes('preload')).toBe('metadata');

    // First error -> tries signed hub Range stream fallback
    await firstVideo.trigger('error');
    await flushPromises();
    expect(resolveStreamFallbackUrl).toHaveBeenCalledTimes(1);
    const fallbackVideo = w.get('video[data-viewer-video]');
    expect(fallbackVideo.attributes('src')).toBe('http://localhost/api/yandex-disk/stream?path=%2FMovies%2Fclip.mkv&t=sig');

    // Second error (unsupported codec) -> honest UX with Transfer to Q Space + Download original
    await fallbackVideo.trigger('error');
    await flushPromises();
    expect(w.find('video[data-viewer-video]').exists()).toBe(false);
    const codecPlaceholder = w.get('[data-viewer-video-codec-unsupported]');
    expect(codecPlaceholder.get('[role="status"]').text()).toBe(
      'Неподдерживаемый кодек — воспроизвести получится только при переносе в Q Space',
    );
    expect(codecPlaceholder.get('[data-viewer-transfer-qspace]').text()).toBe('Перенести в Q Space');
    expect(codecPlaceholder.get('[data-viewer-download-fallback]').text()).toBe('Скачать оригинал');

    await codecPlaceholder.get('[data-viewer-transfer-qspace]').trigger('click');
    expect(w.emitted('transfer-to-qspace')).toEqual([[yandexVideo]]);
  });

  it('hides transfer-to-qspace button for shared Yandex video owned by another user while keeping download fallback', async () => {
    const resolveOriginalUrl = vi.fn().mockResolvedValue('https://downloader.disk.yandex.ru/disk/shared.mkv');
    const resolveStreamFallbackUrl = vi.fn().mockResolvedValue('http://localhost/api/yandex-disk/stream?path=%2FShared%2Fshared.mkv&t=sig');
    const sharedYandexVideo = {
      ...mkItem({
        fileId: 'yandex:/Shared/shared.mkv',
        hash: '',
        kind: 'video',
        mime: 'video/x-matroska',
        name: 'shared.mkv',
        processed: false,
        share: { rootFolderId: 'src-1', rootName: 'Shared', ownerId: 'other-user', ownerName: 'Other' },
      }),
      noReferrer: true,
      yandexPath: '/Shared/shared.mkv',
      resolveOriginalUrl,
      resolveStreamFallbackUrl,
    };

    const w = await setup(sharedYandexVideo);
    await w.get('video[data-viewer-video]').trigger('error');
    await flushPromises();
    await w.get('video[data-viewer-video]').trigger('error');
    await flushPromises();

    const codecPlaceholder = w.get('[data-viewer-video-codec-unsupported]');
    expect(codecPlaceholder.find('[data-viewer-transfer-qspace]').exists()).toBe(false);
    expect(codecPlaceholder.find('[data-viewer-download-fallback]').exists()).toBe(true);
  });

  it('emits next/prev on arrows only when available, close on Escape', async () => {
    const w = await setup(mkItem(), { hasPrev: false, hasNext: true });
    const dialog = w.get('[data-photo-viewer]');
    await dialog.trigger('keydown', { key: 'ArrowLeft' });
    expect(w.emitted('prev')).toBeUndefined();
    await dialog.trigger('keydown', { key: 'ArrowRight' });
    expect(w.emitted('next')).toHaveLength(1);
    await w.setProps({ hasPrev: true, hasNext: false });
    await dialog.trigger('keydown', { key: 'ArrowRight' });
    expect(w.emitted('next')).toHaveLength(1);
    await dialog.trigger('keydown', { key: 'ArrowLeft' });
    expect(w.emitted('prev')).toHaveLength(1);
    await dialog.trigger('keydown', { key: 'Escape' });
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('keeps keyboard focus in the dialog when the focused next button disappears', async () => {
    const w = await setup(mkItem(), { index: 3, total: 5, hasPrev: true, hasNext: true });
    const next = w.get('[data-viewer-next]').element as HTMLElement;
    next.focus();

    await w.setProps({ item: mkItem({ fileId: 'f5', hash: 'h5' }), index: 4, hasNext: false });
    await flushPromises();

    expect(document.activeElement).toBe(w.get('[data-photo-viewer]').element);
  });

  it('keeps Tab inside the dialog', async () => {
    const w = await setup(mkItem());
    const buttons = w.findAll('button');
    const last = buttons[buttons.length - 1]!.element as HTMLElement;
    last.focus();
    const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    last.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(w.get('[data-viewer-close]').element);
  });

  it('ⓘ toggles independent side panel without closing viewer, and filmstrip/backdrop work', async () => {
    const item = mkItem();
    const item2 = mkItem({ fileId: 'f2', hash: 'h2', name: 'second.jpg' });
    const w = await setup(item, { items: [item, item2], index: 0, total: 2, hasPrev: false, hasNext: true });
    expect(w.get('[data-viewer-info]').attributes('aria-label')).toBe('Сведения');
    await w.get('[data-viewer-info]').trigger('click');
    expect(w.emitted('info')![0]).toEqual([item]);
    expect(w.find('[data-viewer-side-panel]').exists()).toBe(true);
    expect(w.emitted('close')).toBeUndefined();

    // Filmstrip shows items and emits jump on click
    const thumbs = w.findAll('[data-viewer-filmstrip] [data-filmstrip-id]');
    expect(thumbs).toHaveLength(2);
    expect(thumbs[0]!.classes()).toContain('active');
    await thumbs[1]!.trigger('click');
    expect(w.emitted('jump')![0]).toEqual([1, item2]);

    // Clicking translucent backdrop closes viewer
    await w.get('.pv-stage').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('reloads the image when stepping to another photo', async () => {
    const w = await setup(mkItem());
    await w.setProps({ item: mkItem({ fileId: 'f2', hash: 'h2', name: 'second.jpg' }), index: 2 });
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('src')).toBe('blob:h2:preview');
    expect(w.get('[data-viewer-pos]').text()).toContain('3 из 5');
  });

  it('zooms with Ctrl+wheel, clamps out to 1.00, resets on fileId change, and upgrades to full-res', async () => {
    const w = await setup(mkItem());
    const stage = w.get('.pv-stage');
    const img = w.get('[data-viewer-image]');

    expect(img.attributes('data-viewer-zoom')).toBe('1.00');
    expect(img.classes()).not.toContain('is-zoomed');

    // Plain wheel without Ctrl/Meta does not zoom
    stage.element.dispatchEvent(
      new WheelEvent('wheel', { deltaY: -100, ctrlKey: false, metaKey: false, clientX: 200, clientY: 200, bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('1.00');

    // Ctrl + wheel zooms in
    const wheelIn = new WheelEvent('wheel', {
      deltaY: -100,
      ctrlKey: true,
      clientX: 200,
      clientY: 200,
      bubbles: true,
      cancelable: true,
    });
    stage.element.dispatchEvent(wheelIn);
    await flushPromises();
    expect(wheelIn.defaultPrevented).toBe(true);

    const zoomedAttr = Number(w.get('[data-viewer-image]').attributes('data-viewer-zoom'));
    expect(zoomedAttr).toBeGreaterThan(1);
    expect(w.get('[data-viewer-image]').classes()).toContain('is-zoomed');
    expect(w.get('[data-viewer-image]').attributes('style')).toContain('scale(');
    expect(linkMock).toHaveBeenCalledTimes(1);
    expect(linkMock).toHaveBeenCalledWith('f1');

    // Preload image finishes loading -> swaps imgSrc to full-res download URL
    const preload = w.get('.pv-full-preload');
    await preload.trigger('load');
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('src')).toContain('/api/drive/files/v1/download');

    // Ctrl + wheel zooms back out clamped to 1.00
    stage.element.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 200, ctrlKey: true, clientX: 200, clientY: 200, bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('1.00');
    expect(w.get('[data-viewer-image]').classes()).not.toContain('is-zoomed');

    // Zoom in again via Ctrl+wheel (line deltaMode=1) then switch item.fileId -> resets to 1.00
    stage.element.dispatchEvent(
      new WheelEvent('wheel', { deltaY: -3, deltaMode: 1, ctrlKey: true, clientX: 200, clientY: 200, bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(Number(w.get('[data-viewer-image]').attributes('data-viewer-zoom'))).toBeGreaterThan(1);

    // Switch to f2 then back to f1 -> zooming f1 again must still request full-res preload
    await w.setProps({ item: mkItem({ fileId: 'f2', hash: 'h2', name: 'second.jpg' }), index: 2 });
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('1.00');
    expect(w.get('[data-viewer-image]').classes()).not.toContain('is-zoomed');

    await w.setProps({ item: mkItem({ fileId: 'f1', hash: 'h1', name: 'photo.jpg' }), index: 1 });
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('src')).toBe('blob:h1:preview');
    stage.element.dispatchEvent(
      new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: 200, clientY: 200, bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(linkMock).toHaveBeenCalledTimes(2);
    expect(w.find('.pv-full-preload').exists()).toBe(true);
  });

  it('cleans up zoomed drag-pan when pointer is released outside stage or buttons=0 arrives', async () => {
    const w = await setup(mkItem());
    const stage = w.get('.pv-stage');
    const img = w.get('[data-viewer-image]');

    const captureSpy = vi.fn();
    (stage.element as HTMLElement).setPointerCapture = captureSpy;
    (stage.element as HTMLElement).releasePointerCapture = vi.fn();

    vi.spyOn(stage.element, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 700,
      width: 1000,
      height: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(img.element, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 50,
      right: 900,
      bottom: 650,
      width: 800,
      height: 600,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    });

    const dispatchStagePointer = (type: string, init: MouseEventInit & { pointerId?: number; pointerType?: string }) => {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
      Object.defineProperty(ev, 'pointerId', { value: init.pointerId ?? 1 });
      Object.defineProperty(ev, 'pointerType', { value: init.pointerType ?? 'mouse' });
      stage.element.dispatchEvent(ev);
    };

    // Zoom in
    img.element.dispatchEvent(new MouseEvent('dblclick', { clientX: 500, clientY: 350, bubbles: true, cancelable: true }));
    await flushPromises();

    // Pointerdown alone does NOT capture pointer (prevents retargeting single-click to stage -> backdrop close)
    dispatchStagePointer('pointerdown', { pointerId: 7, pointerType: 'mouse', button: 0, buttons: 1, clientX: 500, clientY: 350 });
    await flushPromises();
    expect(captureSpy).not.toHaveBeenCalled();

    // Moving > 3px starts actual drag-pan, captures pointer and sets gesturing
    dispatchStagePointer('pointermove', { pointerId: 7, pointerType: 'mouse', buttons: 1, clientX: 510, clientY: 356 });
    await flushPromises();
    expect(captureSpy).toHaveBeenCalledWith(7);
    expect(w.get('[data-viewer-image]').classes()).toContain('is-gesturing');

    // Move with buttons: 0 (mouse released outside stage) -> cleans up and does NOT pan further
    const styleBeforeLostRelease = w.get('[data-viewer-image]').attributes('style');
    dispatchStagePointer('pointermove', { pointerId: 7, pointerType: 'mouse', buttons: 0, clientX: 620, clientY: 420 });
    await flushPromises();
    expect(w.get('[data-viewer-image]').classes()).not.toContain('is-gesturing');
    expect(w.get('[data-viewer-image]').attributes('style')).toBe(styleBeforeLostRelease);

    // Start another drag and release via window pointerup (e.g. over top bar / outside stage)
    dispatchStagePointer('pointerdown', { pointerId: 8, pointerType: 'mouse', button: 0, buttons: 1, clientX: 500, clientY: 350 });
    dispatchStagePointer('pointermove', { pointerId: 8, pointerType: 'mouse', buttons: 1, clientX: 512, clientY: 358 });
    await flushPromises();
    expect(w.get('[data-viewer-image]').classes()).toContain('is-gesturing');

    const styleAfterSecondDrag = w.get('[data-viewer-image]').attributes('style');
    const winUp = new MouseEvent('pointerup', { bubbles: true, cancelable: true });
    Object.defineProperty(winUp, 'pointerId', { value: 8 });
    Object.defineProperty(winUp, 'pointerType', { value: 'mouse' });
    window.dispatchEvent(winUp);
    await flushPromises();
    expect(w.get('[data-viewer-image]').classes()).not.toContain('is-gesturing');

    // Subsequent hover over stage must NOT pan
    dispatchStagePointer('pointermove', { pointerId: 8, pointerType: 'mouse', buttons: 0, clientX: 650, clientY: 450 });
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('style')).toBe(styleAfterSecondDrag);
  });

  it('pans zoomed image via pointer drag without closing on backdrop click, and supports dblclick + keyboard zoom', async () => {
    const w = await setup(mkItem());
    const stage = w.get('.pv-stage');
    const img = w.get('[data-viewer-image]');

    const dispatchPointer = (type: string, init: MouseEventInit & { pointerId?: number; pointerType?: string }) => {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
      Object.defineProperty(ev, 'pointerId', { value: init.pointerId ?? 1 });
      Object.defineProperty(ev, 'pointerType', { value: init.pointerType ?? 'mouse' });
      stage.element.dispatchEvent(ev);
    };

    // Mock bounding boxes so pan limits are non-zero in jsdom
    vi.spyOn(stage.element, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 700,
      width: 1000,
      height: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(img.element, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 50,
      right: 900,
      bottom: 650,
      width: 800,
      height: 600,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    });

    // Double-click toggles 1x -> 2.5x
    img.element.dispatchEvent(new MouseEvent('dblclick', { clientX: 500, clientY: 350, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('2.50');

    // Drag > 3px pans the image and suppresses backdrop close click
    dispatchPointer('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 500, clientY: 350 });
    dispatchPointer('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 560, clientY: 390 });
    dispatchPointer('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 560, clientY: 390 });
    await flushPromises();

    const styleAfterDrag = w.get('[data-viewer-image]').attributes('style') ?? '';
    expect(styleAfterDrag).toContain('translate(60px, 40px)');

    // Backdrop click right after drag must NOT emit close
    await stage.trigger('click');
    expect(w.emitted('close')).toBeUndefined();

    // Double-click again resets to 1.00
    w.get('[data-viewer-image]').element.dispatchEvent(
      new MouseEvent('dblclick', { clientX: 500, clientY: 350, bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('1.00');

    // Keyboard Ctrl+'+' / Ctrl+'-' / Ctrl+'0'
    const dialog = w.get('[data-photo-viewer]');
    dialog.element.dispatchEvent(new KeyboardEvent('keydown', { key: '+', ctrlKey: true, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('1.25');
    dialog.element.dispatchEvent(new KeyboardEvent('keydown', { key: '=', ctrlKey: true, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(Number(w.get('[data-viewer-image]').attributes('data-viewer-zoom'))).toBeCloseTo(1.56, 2);
    dialog.element.dispatchEvent(new KeyboardEvent('keydown', { key: '-', ctrlKey: true, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('1.25');
    dialog.element.dispatchEvent(new KeyboardEvent('keydown', { key: '0', ctrlKey: true, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('1.00');
  });

  it('scrolls filmstrip horizontally on wheel with decaying requestAnimationFrame inertia', async () => {
    const items = Array.from({ length: 12 }, (_, i) =>
      mkItem({ fileId: `f${i + 1}`, hash: `h${i + 1}`, name: `photo-${i + 1}.jpg` }),
    );
    const rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextRafId = 1;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    });

    try {
      const w = await setup(items[0]!, { items, index: 0, total: items.length, hasPrev: false, hasNext: true });
      const filmstrip = w.get('[data-viewer-filmstrip]');
      const el = filmstrip.element as HTMLElement;
      Object.defineProperty(el, 'scrollWidth', { value: 2000, configurable: true });
      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = 0;

      // Ctrl + wheel over filmstrip should not scroll the strip
      const ctrlEv = new WheelEvent('wheel', { deltaY: 120, ctrlKey: true, bubbles: true, cancelable: true });
      el.dispatchEvent(ctrlEv);
      expect(ctrlEv.defaultPrevented).toBe(true);
      expect(el.scrollLeft).toBe(0);
      expect(rafQueue).toHaveLength(0);

      // Plain vertical wheel advances scrollLeft immediately (frame 0) and schedules inertia ticks
      const wheelEv = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
      el.dispatchEvent(wheelEv);
      expect(wheelEv.defaultPrevented).toBe(true);

      const afterImmediate = el.scrollLeft;
      expect(afterImmediate).toBeGreaterThan(0);
      expect(rafQueue).toHaveLength(1);

      // Run rAF ticks at ~16.67ms intervals and verify decaying positive deltas until rest
      const stepDeltas: number[] = [];
      let ts = 16.67;
      let guard = 0;
      while (rafQueue.length > 0 && guard < 120) {
        const prevScroll = el.scrollLeft;
        const job = rafQueue.shift()!;
        job.cb(ts);
        stepDeltas.push(el.scrollLeft - prevScroll);
        ts += 16.67;
        guard++;
      }

      expect(stepDeltas.length).toBeGreaterThan(5);
      expect(stepDeltas[0]).toBeGreaterThan(0);
      expect(stepDeltas[1]).toBeLessThan(stepDeltas[0]!);
      expect(stepDeltas[stepDeltas.length - 1]).toBeLessThan(stepDeltas[0]!);
      expect(el.scrollLeft).toBeGreaterThan(afterImmediate);
      expect(rafQueue).toHaveLength(0);

      // Pointer down interrupts active inertia
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
      expect(rafQueue).toHaveLength(1);
      await filmstrip.trigger('pointerdown');
      expect(cafSpy).toHaveBeenCalled();
      expect(rafQueue).toHaveLength(0);
    } finally {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    }
  });

  it('forwards select-tag emitted by embedded PhotoPanel in fullscreen info drawer', async () => {
    const detailsMock = vi.fn().mockResolvedValue({
      item: mkItem(),
      meta: null,
      folderPath: [],
      albums: [],
      edit: { description: null, rating: null, favorite: false },
      storage: { hubCopy: 'present', replicas: [] },
      ai: {
        status: 'ready',
        caption: 'Горы на закате',
        tags: ['закат', 'горы'],
        ocrText: null,
        model: 'gemini-2.5-flash',
        source: 'provider',
      },
    });
    vi.doMock('../../api/photos', () => ({
      renditionUrl: renditionMock,
      isPhotosMock: () => false,
      photosApi: { details: detailsMock, edit: vi.fn() },
    }));

    const w = await setup(mkItem());
    await w.get('[data-viewer-info]').trigger('click');
    await flushPromises();

    const tags = w.findAll('[data-testid="photo-ml-tag"]');
    expect(tags.map((t) => t.text())).toEqual(['закат', 'горы']);
    await tags[0]!.trigger('click');
    expect(w.emitted('select-tag')).toEqual([['закат']]);
  });

  it('B-056 1.1: centers active filmstrip thumb via horizontal scrollTo (never scrollIntoView) and windows >300 items', async () => {
    const scrollIntoViewSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    const manyItems = Array.from({ length: 420 }, (_, i) => mkItem({
      fileId: `f-${i}`,
      hash: `h-${i}`,
      name: `img-${i}.jpg`,
    }));

    const w = await setup(manyItems[210]!, {
      items: manyItems,
      total: manyItems.length,
      index: 210,
    });
    const stripEl = w.get('[data-viewer-filmstrip]').element as HTMLElement;
    const scrollToSpy = vi.fn();
    stripEl.scrollTo = scrollToSpy;

    // Windowed to ~301 items (never renders all 420 at once)
    const renderedThumbs = w.findAll('.pv-thumb');
    expect(renderedThumbs.length).toBeLessThanOrEqual(305);
    expect(renderedThumbs.length).toBeGreaterThan(100);
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    // Navigating to another item calls strip.scrollTo horizontally and never scrollIntoView
    await w.setProps({ item: manyItems[215]!, index: 215 });
    await flushPromises();
    expect(scrollToSpy).toHaveBeenCalled();
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
  });

  it('B-056 1.2: double-LMB zooms in 2.5x, subsequent single clicks on zoomed photo NEVER close viewer, second double-LMB zooms out to 1x', async () => {
    const w = await setup(mkItem());
    const stage = w.get('.pv-stage');
    const img = w.get('[data-viewer-image]');

    vi.spyOn(stage.element, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, x: 0, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(img.element, 'getBoundingClientRect').mockReturnValue({
      left: 100, top: 50, right: 900, bottom: 650, width: 800, height: 600, x: 100, y: 50, toJSON: () => ({}),
    });

    // 1st double-click zooms to 2.5x
    img.element.dispatchEvent(new MouseEvent('dblclick', { clientX: 500, clientY: 350, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(img.attributes('style')).toContain('scale(2.5)');

    // Subsequent single LMB click (pointerdown -> pointerup -> click on img or bubbling to stage) NEVER closes viewer
    const pd = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 500, clientY: 350 });
    Object.defineProperty(pd, 'pointerId', { value: 11 });
    Object.defineProperty(pd, 'pointerType', { value: 'mouse' });
    img.element.dispatchEvent(pd);
    const pu = new MouseEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: 500, clientY: 350 });
    Object.defineProperty(pu, 'pointerId', { value: 11 });
    Object.defineProperty(pu, 'pointerType', { value: 'mouse' });
    img.element.dispatchEvent(pu);
    await stage.trigger('click');
    await flushPromises();
    expect(w.emitted('close')).toBeUndefined();

    // 2nd double-click zooms back out to 1x
    img.element.dispatchEvent(new MouseEvent('dblclick', { clientX: 500, clientY: 350, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(img.attributes('style')).not.toContain('scale(2.5)');
    expect(w.emitted('close')).toBeUndefined();
  });

  it('B-056 1.3 & 1.4: fits thumbnail to exact aspect-ratio px box and shows resolution + RU file size in header', async () => {
    const w = await setup({
      ...mkItem({ width: 4032, height: 3024 }),
      sizeBytes: 4_404_019,
    } as never);
    await flushPromises();

    // Header resolution and RU file size
    expect(w.get('[data-viewer-dimensions]').text()).toBe('4032 × 3024');
    expect(w.get('[data-viewer-size]').text()).toBe('4,2 МБ');

    // Exact fitted width/height px box so thumbnail -> original swap has 0px jump
    const imgStyle = w.get('[data-viewer-image]').attributes('style') ?? '';
    expect(imgStyle).toMatch(/width:\s*\d+px/);
    expect(imgStyle).toMatch(/height:\s*\d+px/);
    expect(imgStyle).toContain('object-fit: contain');
  });

  it('T-044: labels a Yandex photo without hub dimensions by its original, never by the preview', async () => {
    const setNatural = (el: Element, width: number, height: number) => {
      Object.defineProperty(el, 'naturalWidth', { configurable: true, value: width });
      Object.defineProperty(el, 'naturalHeight', { configurable: true, value: height });
    };
    const w = await setup(
      mkItem({
        fileId: 'yandex:/Фото/sea.jpg',
        hash: 'md5-sea',
        processed: false,
        width: null,
        height: null,
        previewSrc: 'https://hub.test/api/yandex-disk/thumb?path=%2Fsea.jpg&size=M',
        resolveOriginalUrl: async () => 'https://downloader.disk.yandex.ru/disk/sea.jpg',
      } as never),
    );
    await flushPromises();

    // The 320 × 240 preview arrives first: it is not the photo's size.
    const img = w.get('[data-viewer-image]');
    setNatural(img.element, 320, 240);
    await img.trigger('load');
    expect(w.find('[data-viewer-dimensions]').exists()).toBe(false);

    // The original preloads and replaces the preview: now the size is real.
    const preload = w.get('.pv-full-preload');
    await preload.trigger('load');
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('src')).toContain('downloader.disk.yandex.ru');
    setNatural(w.get('[data-viewer-image]').element, 1440, 1080);
    await w.get('[data-viewer-image]').trigger('load');
    expect(w.get('[data-viewer-dimensions]').text()).toBe('1440 × 1080');
  });

  it('B-056 1.5: enables Share for Yandex items and provides working Add-to-Album glass popover with toggle, create, and Esc priority', async () => {
    const spacesListMock = vi.fn().mockResolvedValue({
      spaces: [
        { id: 'alb-1', name: 'Отпуск', role: 'owner', ownerId: 'u1', memberCount: 1, sourceCount: 0, updatedAt: '' },
        { id: 'alb-ro', name: 'Чужой', role: 'viewer', ownerId: 'u2', memberCount: 1, sourceCount: 0, updatedAt: '' },
      ],
    });
    const spacesAddItemsMock = vi.fn().mockResolvedValue({ added: 1 });
    const spacesRemoveItemsMock = vi.fn().mockResolvedValue({ removed: 1 });
    const spacesCreateMock = vi.fn().mockResolvedValue({
      id: 'alb-new',
      name: 'Лето',
      role: 'owner',
      ownerId: 'u1',
      memberCount: 1,
      sourceCount: 0,
      updatedAt: '',
    });
    vi.doMock('../../api/spaces', () => ({
      spacesApi: {
        list: spacesListMock,
        addItems: spacesAddItemsMock,
        removeItems: spacesRemoveItemsMock,
        create: spacesCreateMock,
      },
    }));

    const yandexItem = mkItem({
      fileId: 'yandex:/Фото/sea.jpg',
      name: 'sea.jpg',
      albumIds: [],
    });
    const w = await setup(yandexItem, { canShare: true, canAlbum: true });

    // Share button is enabled even for Yandex without publicUrl
    const shareBtn = w.get('[data-viewer-share]');
    expect(shareBtn.attributes('disabled')).toBeUndefined();
    await shareBtn.trigger('click');
    expect(w.emitted('share')).toEqual([[yandexItem]]);

    // Add to album popover opens, excludes read-only spaces, toggles Yandex item membership
    await w.get('[data-viewer-album]').trigger('click');
    await flushPromises();
    const menu = w.get('[data-viewer-album-menu]');
    expect(menu.text()).toContain('Отпуск');
    expect(menu.text()).not.toContain('Чужой');

    await w.get('[data-viewer-album-choice="alb-1"]').trigger('click');
    await flushPromises();
    expect(spacesAddItemsMock).toHaveBeenCalledWith('alb-1', { yandexPaths: ['/Фото/sea.jpg'] });
    expect(w.emitted('albums-changed')?.length).toBeGreaterThanOrEqual(1);

    // Updating item.albumIds from parent keeps album popover open (never snaps shut on checkbox toggle)
    await w.setProps({ item: { ...yandexItem, albumIds: ['alb-1'] } });
    await flushPromises();
    expect(w.find('[data-viewer-album-menu]').exists()).toBe(true);

    // Toggle again removes from album
    await w.get('[data-viewer-album-choice="alb-1"]').trigger('click');
    await flushPromises();
    expect(spacesRemoveItemsMock).toHaveBeenCalledWith('alb-1', { yandexPaths: ['/Фото/sea.jpg'] });

    // Somebody else's photo: the hub refuses, the viewer says why and keeps the check mark
    const { ApiError } = await import('../../api/client');
    const { useToast } = await import('../../composables/useToast');
    await w.get('[data-viewer-album-choice="alb-1"]').trigger('click');
    await flushPromises();
    spacesRemoveItemsMock.mockRejectedValueOnce(new ApiError(403, 'Forbidden', { code: 'space_not_your_item' }));
    await w.get('[data-viewer-album-choice="alb-1"]').trigger('click');
    await flushPromises();
    expect(useToast().toasts.value[0]).toMatchObject({
      type: 'error', message: 'Чужие файлы из Space убирает тот, кто добавил, или владелец',
    });
    expect(w.get('[data-viewer-album-choice="alb-1"]').attributes('aria-checked')
      ?? w.get('[data-viewer-album-choice="alb-1"]').attributes('aria-pressed')).toBe('true');

    // Create new album inline and auto-add current item
    await w.get('[data-viewer-new-album-trigger]').trigger('click');
    await w.get('[data-viewer-new-album-input]').setValue('Лето');
    await w.get('.pv-album-new-form').trigger('submit');
    await flushPromises();
    expect(spacesCreateMock).toHaveBeenCalledWith('Лето');
    expect(spacesAddItemsMock).toHaveBeenCalledWith('alb-new', { yandexPaths: ['/Фото/sea.jpg'] });

    // Esc closes album popover FIRST without closing PhotoViewer
    await w.get('[role="dialog"]').trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(w.find('[data-viewer-album-menu]').exists()).toBe(false);
    expect(w.emitted('close')).toBeUndefined();
  });

  it.each(['choice', 'create'])('a hub refusal on add to Space (%s) is shown in words', async (how) => {
    const refusal = Object.assign(new Error('отказ словами'), { body: { code: 'hub_rule_active' } });
    vi.doMock('../../api/spaces', () => ({
      spacesApi: {
        list: vi.fn().mockResolvedValue({
          spaces: [{ id: 'alb-1', name: 'Отпуск', role: 'owner', ownerId: 'u1', memberCount: 1, sourceCount: 0, updatedAt: '' }],
        }),
        addItems: vi.fn().mockRejectedValue(refusal),
        removeItems: vi.fn(),
        create: vi.fn().mockRejectedValue(refusal),
      },
    }));
    const w = await setup(mkItem({ fileId: 'yandex:/Фото/sea.jpg', name: 'sea.jpg', albumIds: [] }), { canAlbum: true });
    const { useToast } = await import('../../composables/useToast');
    useToast().toasts.value = [];
    await w.get('[data-viewer-album]').trigger('click');
    await flushPromises();
    if (how === 'choice') {
      await w.get('[data-viewer-album-choice="alb-1"]').trigger('click');
    } else {
      await w.get('[data-viewer-new-album-trigger]').trigger('click');
      await w.get('[data-viewer-new-album-input]').setValue('Лето');
      await w.get('.pv-album-new-form').trigger('submit');
    }
    await flushPromises();
    expect(useToast().toasts.value.map((toast) => [toast.message, toast.type])).toEqual([['отказ словами', 'error']]);
  });

  it('a second submit after a refusal fills the same new Space; a reopened input makes another', async () => {
    const refusal = Object.assign(new Error('отказ словами'), { body: { code: 'hub_rule_active' } });
    const create = vi.fn().mockResolvedValue({ id: 'alb-new', name: 'Лето' });
    const addItems = vi.fn().mockRejectedValue(refusal);
    vi.doMock('../../api/spaces', () => ({
      spacesApi: { list: vi.fn().mockResolvedValue({ spaces: [] }), addItems, removeItems: vi.fn(), create },
    }));
    const w = await setup(mkItem({ fileId: 'yandex:/Фото/sea.jpg', name: 'sea.jpg', albumIds: [] }), { canAlbum: true });
    const submit = async () => {
      await w.get('.pv-album-new-form').trigger('submit');
      await flushPromises();
    };
    const openInput = async () => {
      await w.get('[data-viewer-album]').trigger('click');
      await flushPromises();
      await w.get('[data-viewer-new-album-trigger]').trigger('click');
      await w.get('[data-viewer-new-album-input]').setValue('Лето');
    };
    await openInput();
    await submit();
    await submit();
    expect(create).toHaveBeenCalledTimes(1);
    expect(addItems).toHaveBeenCalledTimes(2);
    await w.get('[data-viewer-album]').trigger('click');
    await openInput();
    await submit();
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('B-061 hydration & windowed filmstrip thumbs: reloads video when deep-linked stub upgrades on same fileId and requests only windowed thumbs', async () => {
    const stub = mkItem({
      fileId: 'deep-vid-1',
      hash: '',
      kind: 'photo',
      processed: false,
      name: 'Загрузка…',
    });
    const w = await setup(stub);
    await flushPromises();
    expect(w.find('[data-viewer-video]').exists()).toBe(false);

    // Hydrate same fileId into a processed video (as openDeepLinkedPhoto does after photosApi.details)
    await w.setProps({
      item: mkItem({
        fileId: 'deep-vid-1',
        hash: 'hv-deep-1',
        kind: 'video',
        mime: 'video/mp4',
        processed: true,
        videoRendition: true,
        name: 'clip.mp4',
      }),
    });
    await flushPromises();
    expect(renditionMock).toHaveBeenCalledWith('hv-deep-1', 'video');
    expect(w.find('[data-viewer-video]').exists()).toBe(true);
    w.unmount();

    // Windowed filmstrip (>300 items) requests thumbnail tokens only for windowed items, not all 420
    renditionMock.mockClear();
    const many = Array.from({ length: 420 }, (_, i) => mkItem({
      fileId: `win-${i}`,
      hash: `hwin-${i}`,
      name: `w-${i}.jpg`,
      processed: true,
    }));
    const wMany = await setup(many[210]!, { items: many, total: 420, index: 210 });
    await flushPromises();
    const thumbCalls = renditionMock.mock.calls.filter((c) => c[1] === 'thumbnail');
    expect(thumbCalls.length).toBeLessThanOrEqual(302);
    wMany.unmount();
  });

  it('B-063: 498-item filmstrip keeps invariant virtual track geometry across window shifts, allows scrubbing past #150 from #0, and glides monotonically with zero backwards rewind', async () => {
    const scrollIntoViewSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    const rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextRafId = 1;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      const idx = rafQueue.findIndex((entry) => entry.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    });

    try {
      const total = 498;
      const items = Array.from({ length: total }, (_, i) =>
        mkItem({ fileId: `msta-${i}`, hash: `hm-${i}`, name: `msta-${i}.jpg`, processed: true }),
      );

      const w = await setup(items[0]!, { items, index: 0, total, hasPrev: false, hasNext: true });
      const stripEl = w.get('[data-viewer-filmstrip]').element as HTMLElement;
      const trackEl = w.get('[data-viewer-filmstrip-track]').element as HTMLElement;

      const PITCH = 52;
      const THUMB_W = 46;
      const EDGE_PAD = 24;
      const VIRTUAL_TOTAL_W = EDGE_PAD * 2 + total * PITCH - 6;

      Object.defineProperty(stripEl, 'clientWidth', { value: 800, configurable: true });
      Object.defineProperty(stripEl, 'scrollWidth', { value: VIRTUAL_TOTAL_W, configurable: true });
      const scrollToSpy = vi.fn((arg: ScrollToOptions | number) => {
        const left = typeof arg === 'number' ? arg : (arg.left ?? 0);
        stripEl.scrollLeft = left;
      });
      stripEl.scrollTo = scrollToSpy as unknown as typeof stripEl.scrollTo;

      const measureVirtualTrackWidth = () => {
        const pl = parseFloat(trackEl.style.paddingLeft || '0');
        const pr = parseFloat(trackEl.style.paddingRight || '0');
        const rendered = w.findAll('.pv-thumb').length;
        return pl + (rendered * PITCH - 6) + pr;
      };

      // Initially anchored at #0: rendered [0..150], virtual width invariant
      expect(w.findAll('.pv-thumb').length).toBeLessThanOrEqual(305);
      expect(parseFloat(trackEl.style.paddingLeft)).toBe(EDGE_PAD);
      expect(measureVirtualTrackWidth()).toBe(VIRTUAL_TOTAL_W);

      // Scrubbing past #150 via passive scroll shifts the window so #240 is rendered without clicking first
      stripEl.scrollLeft = 240 * PITCH - 400;
      stripEl.dispatchEvent(new Event('scroll'));
      await flushPromises();

      expect(w.find('[data-filmstrip-id="msta-240"]').exists()).toBe(true);
      expect(w.findAll('.pv-thumb').length).toBeLessThanOrEqual(305);
      expect(measureVirtualTrackWidth()).toBe(VIRTUAL_TOTAL_W);

      // Now simulate user at active #100, scrolled rightward so #240 is visible near the right side of the 800px strip
      await w.setProps({ item: items[100]!, index: 100 });
      await flushPromises();
      rafQueue.length = 0;

      // Position scrollLeft so #240 (x = 24 + 240*52 = 12504) sits near the right edge of viewport
      const targetFor240 = EDGE_PAD + 240 * PITCH - (800 - THUMB_W) / 2; // 12127
      const startScrollLeft = targetFor240 - 260; // 11867 -> #240 is 260px to the right of center
      stripEl.scrollLeft = startScrollLeft;
      stripEl.dispatchEvent(new Event('scroll'));
      await flushPromises();

      const thumb240 = w.get('[data-filmstrip-id="msta-240"]');
      // Provide realistic layout metrics matching virtual track coordinates
      Object.defineProperty(thumb240.element, 'offsetLeft', { value: EDGE_PAD + 240 * PITCH, configurable: true });
      Object.defineProperty(thumb240.element, 'offsetWidth', { value: THUMB_W, configurable: true });

      await thumb240.trigger('click');
      const jumpEvents = w.emitted('jump') ?? [];
      expect(jumpEvents[jumpEvents.length - 1]).toEqual([240, items[240]]);

      // Parent updates active item to #240
      await w.setProps({ item: items[240]!, index: 240 });
      await flushPromises();

      // Virtual width stayed strictly invariant; rAF center-glide is scheduled
      expect(measureVirtualTrackWidth()).toBe(VIRTUAL_TOTAL_W);
      expect(rafQueue).toHaveLength(1);

      // Step through rAF frames: scrollLeft MUST advance monotonically from startScrollLeft -> targetFor240 (ZERO backwards jump!)
      const positions: number[] = [stripEl.scrollLeft];
      let ts = 16.67;
      let guard = 0;
      while (rafQueue.length > 0 && guard < 40) {
        const job = rafQueue.shift()!;
        job.cb(ts);
        positions.push(stripEl.scrollLeft);
        ts += 16.67;
        guard++;
      }

      expect(positions.length).toBeGreaterThan(5);
      for (let i = 1; i < positions.length; i++) {
        expect(positions[i]!).toBeGreaterThanOrEqual(positions[i - 1]!);
      }
      expect(Math.abs(positions[positions.length - 1]! - targetFor240)).toBeLessThan(1);
      expect(scrollToSpy).toHaveBeenCalled();
      expect(scrollIntoViewSpy).not.toHaveBeenCalled();

      // Interrupting an in-flight center-glide via wheel cancels the glide rAF cleanly
      stripEl.scrollLeft = targetFor240 - 300;
      await w.setProps({ item: items[241]!, index: 241 });
      await flushPromises();
      expect(rafQueue).toHaveLength(1);

      stripEl.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, bubbles: true, cancelable: true }));
      expect(cafSpy).toHaveBeenCalled();
      // Pointerdown interrupts both glide and wheel inertia
      await w.get('[data-viewer-filmstrip]').trigger('pointerdown');
      expect(rafQueue).toHaveLength(0);

      w.unmount();
    } finally {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    }
  });

  it('B-063 CSS invariants: .pv-filmstrip-track disables flex shrink and .pv-thumb:focus-visible uses high-contrast brand token', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const source = fs.readFileSync(path.resolve(__dirname, 'PhotoViewer.vue'), 'utf8');
    const styleBlock = source.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';

    const trackMatch = styleBlock.match(/(?:^|\n)\s*\.pv-filmstrip-track\s*\{([^}]*)\}/);
    expect(trackMatch).not.toBeNull();
    const trackRule = trackMatch![1]!;
    expect(trackRule).toMatch(/flex:\s*0\s+0\s+auto|flex-shrink:\s*0/);
    expect(trackRule).toMatch(/width:\s*max-content/);
    expect(trackRule).toMatch(/min-width:\s*100%/);

    const focusMatch = styleBlock.match(/(?:^|\n)\s*\.pv-thumb:focus-visible\s*\{([^}]*)\}/);
    expect(focusMatch).not.toBeNull();
    const focusRule = focusMatch![1]!;
    expect(focusRule).toMatch(/outline:\s*2px\s+solid\s+var\(--ui-brand/);
    expect(focusRule).not.toMatch(/var\(--ui-focus/);
  });

  it('#19: fullscreen video receives stage-fitted mediaStyle (16/9 fallback before metadata, live videoWidth/videoHeight after loadedmetadata)', async () => {
    vi.doMock('../../api/photos', () => ({
      renditionUrl: renditionMock,
      isPhotosMock: () => false,
      photosApi: { details: vi.fn(), edit: vi.fn() },
    }));
    const w = await setup({
      ...mkItem({
        fileId: 'vid-1',
        kind: 'video',
        mime: 'video/mp4',
        name: 'clip.mp4',
        width: null,
        height: null,
        videoRendition: true,
      }),
      originalSrc: 'https://cdn.example/clip.mp4',
    } as never);
    await flushPromises();

    const video = w.get('[data-viewer-video]');
    const videoEl = video.element as HTMLVideoElement;
    // Before metadata loads: immediately fills stage using 16/9 fallback (never tiny intrinsic width: auto)
    const initW = Number.parseFloat(videoEl.style.width);
    const initH = Number.parseFloat(videoEl.style.height);
    expect(initW).toBeGreaterThan(200);
    expect(initH).toBeGreaterThan(100);
    expect(initW / initH).toBeCloseTo(16 / 9, 1);
    expect(videoEl.style.objectFit).toBe('contain');

    // After loadedmetadata with portrait 720x1280 dimensions: updates liveNaturalAspect & fitted box cleanly
    Object.defineProperty(videoEl, 'videoWidth', { configurable: true, value: 720 });
    Object.defineProperty(videoEl, 'videoHeight', { configurable: true, value: 1280 });
    await video.trigger('loadedmetadata');
    await flushPromises();

    const portraitW = Number.parseFloat(videoEl.style.width);
    const portraitH = Number.parseFloat(videoEl.style.height);
    expect(portraitH).toBeGreaterThan(portraitW);
    expect(portraitW / portraitH).toBeCloseTo(720 / 1280, 1);
    expect(videoEl.style.objectFit).toBe('contain');
  });
});
