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

describe('PhotoViewer touch physics & fullscreen status bar dataset', () => {
  let clock = 5000;
  let haptics: string[] = [];
  const onHaptic = (e: Event) => {
    haptics.push((e as CustomEvent<{ kind: string }>).detail?.kind ?? '');
  };

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    clock = 5000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    haptics = [];
    window.addEventListener('qspace:haptic', onHaptic);
    delete document.documentElement.dataset.viewerFullscreen;

    renditionMock.mockReset().mockImplementation(async (hash, size) => `blob:${hash}:${size}`);
    linkMock.mockReset().mockResolvedValue({ url: '/api/drive/files/f1/download?token=t', expiresAt: '' });
    vi.doMock('../../api/photos', () => ({ renditionUrl: renditionMock, isPhotosMock: () => false }));
    vi.doMock('../../api/drive', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/drive')>();
      return { ...actual, driveApi: { ...actual.driveApi, getDownloadLink: linkMock } };
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    window.removeEventListener('qspace:haptic', onHaptic);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.doUnmock('../../api/photos');
    vi.doUnmock('../../api/drive');
    delete document.documentElement.dataset.viewerFullscreen;
    document.body.innerHTML = '';
  });

  async function mountViewer(props: Record<string, unknown> = {}) {
    const i18n = await import('../../composables/useI18n');
    i18n.useI18n().setLocale('ru');
    const { default: PhotoViewer } = await import('./PhotoViewer.vue');
    wrapper = mount(PhotoViewer, {
      props: { item: mkItem(), index: 1, total: 5, hasPrev: true, hasNext: true, ...props },
      attachTo: document.body,
    });
    await flushPromises();
    return wrapper;
  }

  it('sets document.documentElement.dataset.viewerFullscreen = "1" on mount and clears it on unmount', async () => {
    expect(document.documentElement.dataset.viewerFullscreen).toBeUndefined();
    const w = await mountViewer();
    expect(document.documentElement.dataset.viewerFullscreen).toBe('1');
    w.unmount();
    wrapper = null;
    expect(document.documentElement.dataset.viewerFullscreen).toBeUndefined();
  });

  it('supports vertical swipe-to-dismiss with scrim fade, confirm haptic, and close emit', async () => {
    const w = await mountViewer();
    const stage = w.get('.pv-stage').element as HTMLElement;
    const overlay = w.get('.pv-overlay').element as HTMLElement;

    fireTouch(stage, 'touchstart', [mkTouch(stage, 200, 260, 1)]);
    clock += 20;
    fireTouch(stage, 'touchmove', [mkTouch(stage, 200, 380, 1)]); // dy = +120
    await flushPromises();

    expect(overlay.style.getPropertyValue('--pv-scrim-alpha')).not.toBe('');
    expect(Number(overlay.style.getPropertyValue('--pv-scrim-alpha'))).toBeLessThan(1);
    expect(w.get('[data-viewer-image]').attributes('style')).toContain('translate3d(');

    clock += 16;
    fireTouch(stage, 'touchend', [], [mkTouch(stage, 200, 380, 1)]);
    expect(haptics).toEqual(['confirm']);

    vi.advanceTimersByTime(200);
    await flushPromises();
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('supports horizontal swipe between photos with tick haptic and ignores touches on filmstrip', async () => {
    const items = [
      mkItem({ fileId: 'f0', hash: 'h0' }),
      mkItem({ fileId: 'f1', hash: 'h1' }),
      mkItem({ fileId: 'f2', hash: 'h2' }),
    ];
    const w = await mountViewer({ item: items[1], items, index: 1, total: 3, hasPrev: true, hasNext: true });
    const stage = w.get('.pv-stage').element as HTMLElement;
    const filmstrip = w.get('[data-viewer-filmstrip]').element as HTMLElement;

    // Swiping on filmstrip must NOT trigger prev/next
    fireTouch(filmstrip, 'touchstart', [mkTouch(filmstrip, 260, 760, 1)]);
    clock += 20;
    fireTouch(filmstrip, 'touchmove', [mkTouch(filmstrip, 140, 760, 1)]);
    clock += 16;
    fireTouch(filmstrip, 'touchend', [], [mkTouch(filmstrip, 140, 760, 1)]);
    expect(w.emitted('next')).toBeUndefined();

    // Swiping left on stage emits next with tick haptic
    fireTouch(stage, 'touchstart', [mkTouch(stage, 260, 350, 1)]);
    clock += 24;
    fireTouch(stage, 'touchmove', [mkTouch(stage, 180, 352, 1)]);
    clock += 16;
    fireTouch(stage, 'touchend', [], [mkTouch(stage, 180, 352, 1)]);

    expect(haptics).toEqual(['tick']);
    expect(w.emitted('next')).toHaveLength(1);
  });

  it('supports touch pinch zoom and touch double-tap (ignoring trailing synthetic dblclick)', async () => {
    const w = await mountViewer();
    const stage = w.get('.pv-stage').element as HTMLElement;
    const img = w.get('[data-viewer-image]').element as HTMLElement;

    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 400, bottom: 700, width: 400, height: 700, x: 0, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 200, right: 400, bottom: 500, width: 400, height: 300, x: 0, y: 200, toJSON: () => ({}),
    });

    // Touch double-tap zooms to 2.50 with selection haptic
    fireTouch(img, 'touchstart', [mkTouch(img, 200, 350, 1)]);
    clock += 40;
    fireTouch(img, 'touchend', [], [mkTouch(img, 200, 350, 1)]);
    clock += 100;
    fireTouch(img, 'touchstart', [mkTouch(img, 200, 350, 1)]);
    clock += 40;
    fireTouch(img, 'touchend', [], [mkTouch(img, 200, 350, 1)]);
    await flushPromises();

    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('2.50');
    expect(haptics).toEqual(['selection']);

    // Trailing synthetic dblclick within 400ms must NOT immediately undo touch double-tap zoom
    img.dispatchEvent(new MouseEvent('dblclick', { clientX: 200, clientY: 350, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(w.get('[data-viewer-image]').attributes('data-viewer-zoom')).toBe('2.50');
  });
});
