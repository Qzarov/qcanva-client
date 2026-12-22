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
    bytes: 1024,
    folderId: null,
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...over,
  };
}

function mkTouch(target: EventTarget, x: number, y: number, identifier = 1): Touch {
  return {
    identifier,
    target,
    clientX: x,
    clientY: y,
    pageX: x,
    pageY: y,
    screenX: x,
    screenY: y,
    radiusX: 1,
    radiusY: 1,
    rotationAngle: 0,
    force: 1,
  } as Touch;
}

function fireTouch(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  touches: Touch[],
  changedTouches: Touch[] = touches,
): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'touches', { value: touches });
  Object.defineProperty(ev, 'changedTouches', { value: changedTouches });
  Object.defineProperty(ev, 'targetTouches', { value: touches });
  target.dispatchEvent(ev);
  return ev;
}

let wrapper: VueWrapper | null = null;

describe('PhotoViewer Wave 4: instant preview, 3-slot carousel, mobile topbar & bottom capsule', () => {
  let clock = 5000;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    clock = 5000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);

    renditionMock.mockReset().mockImplementation(async (hash, size) => `blob:${hash}:${size}`);
    linkMock.mockReset().mockImplementation(async (id) => ({
      url: `/api/drive/files/${id}/download?token=t`,
      expiresAt: '',
    }));
    vi.doMock('../../api/photos', () => ({ renditionUrl: renditionMock, isPhotosMock: () => false }));
    vi.doMock('../../api/drive', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/drive')>();
      return { ...actual, driveApi: { ...actual.driveApi, getDownloadLink: linkMock } };
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.doUnmock('../../api/photos');
    vi.doUnmock('../../api/drive');
    document.body.innerHTML = '';
  });

  async function mountViewer(props: Record<string, unknown> = {}) {
    const i18n = await import('../../composables/useI18n');
    i18n.useI18n().setLocale('ru');
    const { default: PhotoViewer } = await import('./PhotoViewer.vue');
    wrapper = mount(PhotoViewer, {
      props: { item: mkItem(), index: 1, total: 3, hasPrev: true, hasNext: true, ...props },
      attachTo: document.body,
    });
    await flushPromises();
    return wrapper;
  }

  it('opens unprocessed browser-decodable JPEG immediately via local preview cache without blocking', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:instant-upload-1');
    const cacheMod = await import('../../composables/useLocalImagePreviewCache');
    cacheMod.__resetLocalImagePreviewCacheForTests();
    const file = new File([new Uint8Array([1, 2, 3])], 'fresh.jpg', { type: 'image/jpeg' });
    cacheMod.registerUploadedFilePreview(file, { fileId: 'fresh-1' });

    const w = await mountViewer({
      item: mkItem({ fileId: 'fresh-1', hash: 'h-fresh', name: 'fresh.jpg', processed: false, bytes: 3 }),
      index: 0,
      total: 1,
      hasPrev: false,
      hasNext: false,
    });

    expect(w.find('[data-viewer-not-processed]').exists()).toBe(false);
    expect(w.get('[data-viewer-image]').attributes('src')).toBe('blob:instant-upload-1');
  });

  it('opens unprocessed JPEG from another device via raw downloadLink and only shows fallback on @error', async () => {
    const w = await mountViewer({
      item: mkItem({ fileId: 'remote-1', hash: 'h-remote', name: 'remote.jpg', processed: false }),
      index: 0,
      total: 1,
      hasPrev: false,
      hasNext: false,
    });

    expect(w.find('[data-viewer-not-processed]').exists()).toBe(false);
    expect(w.get('[data-viewer-image]').attributes('src')).toContain('/api/drive/files/remote-1/download');

    // If <img> actually fails to decode (e.g. corrupt/unsupported), fallback appears
    await w.get('[data-viewer-image]').trigger('error');
    await flushPromises();
    expect(w.find('[data-viewer-not-processed]').exists()).toBe(true);
  });

  it('shows unprocessed fallback for undecodable camera RAW (.CR2) when processed=false', async () => {
    const w = await mountViewer({
      item: mkItem({
        fileId: 'raw-1',
        hash: 'h-raw',
        name: 'IMG_999.CR2',
        mime: 'image/x-canon-cr2',
        processed: false,
      }),
      index: 0,
      total: 1,
      hasPrev: false,
      hasNext: false,
    });

    expect(w.find('[data-viewer-image]').exists()).toBe(false);
    expect(w.find('[data-viewer-not-processed]').exists()).toBe(true);
  });

  it('renders 3-slot carousel (prev/current/next), slides 1:1 on drag, and commits on transitionend', async () => {
    const items = [
      mkItem({ fileId: 'f0', hash: 'h0', name: 'zero.jpg' }),
      mkItem({ fileId: 'f1', hash: 'h1', name: 'one.jpg' }),
      mkItem({ fileId: 'f2', hash: 'h2', name: 'two.jpg' }),
    ];
    const w = await mountViewer({ item: items[1], items, index: 1, total: 3, hasPrev: true, hasNext: true });
    const stage = w.get('.pv-stage').element as HTMLElement;
    const track = w.get('[data-viewer-carousel-track]').element as HTMLElement;
    Object.defineProperty(stage, 'clientWidth', { configurable: true, value: 390 });

    // Adjacent prev and next slots are mounted with preloaded images
    expect(w.find('[data-viewer-slide="prev"] img').attributes('src')).toBe('blob:h0:preview');
    expect(w.find('[data-viewer-slide="next"] img').attributes('src')).toBe('blob:h2:preview');

    // 1:1 horizontal drag left by 100px
    fireTouch(stage, 'touchstart', [mkTouch(stage, 300, 350, 1)]);
    clock += 20;
    fireTouch(stage, 'touchmove', [mkTouch(stage, 200, 352, 1)]);
    await flushPromises();

    expect(track.style.transform).toBe('translate3d(-100px, 0px, 0)');

    // Release triggers smooth 230ms slide to -(390 + 16) = -406px
    clock += 16;
    fireTouch(stage, 'touchend', [], [mkTouch(stage, 200, 352, 1)]);
    await flushPromises();

    expect(track.style.transform).toBe('translate3d(-406px, 0px, 0)');
    expect(track.style.transition).toContain('230ms');
    expect(w.emitted('next')).toBeUndefined();

    // transitionend on track emits next and resets synchronously
    const te = new Event('transitionend', { bubbles: true });
    Object.defineProperty(te, 'propertyName', { value: 'transform' });
    track.dispatchEvent(te);
    await flushPromises();

    expect(w.emitted('next')).toHaveLength(1);
    expect(track.style.transform).toBe('translate3d(0px, 0px, 0)');
    expect(track.style.transition).toBe('none');
  });

  it('renders single-row mobile top bar controls, overflow sheet, floating bottom capsule, and single-tap chrome toggle', async () => {
    const w = await mountViewer({ index: 11, total: 84 });

    expect(w.get('[data-viewer-mobile-counter]').text()).toContain('12');
    expect(w.get('[data-viewer-mobile-counter]').text()).toContain('84');
    expect(w.find('[data-viewer-mobile-more]').exists()).toBe(true);
    expect(w.find('[data-viewer-mobile-capsule]').exists()).toBe(true);
    expect(w.find('[data-viewer-mobile-fav]').exists()).toBe(true);
    expect(w.find('[data-viewer-mobile-share]').exists()).toBe(true);
    expect(w.find('[data-viewer-mobile-info]').exists()).toBe(true);
    expect(w.find('[data-viewer-mobile-delete]').exists()).toBe(true);

    // Overflow sheet opens from top-right [⋯] button
    await w.get('[data-viewer-mobile-more]').trigger('click');
    expect(w.find('[data-viewer-more-sheet]').exists()).toBe(true);
    await w.get('[data-viewer-more-backdrop]').trigger('click');
    expect(w.find('[data-viewer-more-sheet]').exists()).toBe(false);

    // Single tap on image toggles immersive chrome visibility
    await w.get('[data-viewer-image]').trigger('click');
    expect(w.get('.pv-top').classes()).toContain('is-chrome-hidden');
    expect(w.get('.pv-mobile-capsule-wrap').classes()).toContain('is-chrome-hidden');
    await w.get('[data-viewer-image]').trigger('click');
    expect(w.get('.pv-top').classes()).not.toContain('is-chrome-hidden');
  });

  it('guards mobile capsule delete button with confirmDialog (confirmLabel: Удалить)', async () => {
    const confirmMock = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    vi.doMock('../../composables/appDialog', () => ({ confirmDialog: confirmMock }));
    const w = await mountViewer();

    await w.get('[data-viewer-mobile-delete]').trigger('click');
    await flushPromises();
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: 'Удалить', danger: true }),
    );
    expect(w.emitted('delete')).toBeUndefined();

    await w.get('[data-viewer-mobile-delete]').trigger('click');
    await flushPromises();
    expect(w.emitted('delete')).toHaveLength(1);
    expect(w.emitted('delete')![0]![1]).toBe(true);
    vi.doUnmock('../../composables/appDialog');
  });

  it('passes alreadyConfirmed=true for yandex mobile delete so parent skips duplicate confirmDialog', async () => {
    const confirmMock = vi.fn().mockResolvedValueOnce(true);
    vi.doMock('../../composables/appDialog', () => ({ confirmDialog: confirmMock }));
    const yandexItem = mkItem({ fileId: 'yandex:/Photos/trip.jpg', name: 'trip.jpg' });
    const w = await mountViewer({ item: yandexItem });

    await w.get('[data-viewer-mobile-delete]').trigger('click');
    await flushPromises();
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(w.emitted('delete')).toEqual([[yandexItem, true]]);
    vi.doUnmock('../../composables/appDialog');
  });
});
