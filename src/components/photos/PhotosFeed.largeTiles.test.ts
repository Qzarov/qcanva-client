// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedItem } from '../../api/photos';

const renditionUrlMock = vi.fn(async (hash: string, size: string) => `/api/media/${hash}/rendition?size=${size}&t=x`);

const savedProto: Record<string, PropertyDescriptor | undefined> = {};

beforeAll(() => {
  for (const [k, v] of [
    ['clientWidth', 390],
    ['clientHeight', 700],
  ] as const) {
    savedProto[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
  }
});

afterAll(() => {
  for (const [k, d] of Object.entries(savedProto)) {
    if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
  }
});

function mkItem(over: Partial<FeedItem> = {}): FeedItem {
  return {
    fileId: 'f-1',
    hash: 'h-1',
    name: 'camera.jpg',
    mime: 'image/jpeg',
    kind: 'photo',
    processed: true,
    takenAt: '2026-10-15T12:00:00.000Z',
    localTakenAt: '2026-10-15T12:00:00.000Z',
    width: 1200,
    height: 900,
    durationSec: null,
    bytes: 4096,
    folderId: null,
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...over,
  };
}

describe('the wall of large photos', () => {
  beforeEach(() => {
    vi.resetModules();
    renditionUrlMock.mockClear();
    vi.doMock('../../api/photos', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/photos')>();
      return { ...actual, isPhotosMock: () => false, renditionUrl: renditionUrlMock };
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock('../../api/photos');
    document.body.innerHTML = '';
  });

  async function wall(item: FeedItem, tileHeight: number, triggerLoad = true) {
    vi.stubGlobal('devicePixelRatio', 3);
    const { default: PhotosFeed } = await import('./PhotosFeed.vue');
    const wrapper = mount(PhotosFeed, {
      props: {
        params: { sort: [{ key: 'date', desc: true }], levels: ['date'], period: 'month', filter: 'all', shared: true },
        captionOnTile: [], tileHeight, selected: new Set<string>(), current: null, externalItems: [item],
      },
      attachTo: document.body,
    });
    for (let i = 0; i < 5; i++) await flushPromises();
    expect(wrapper.find('.pf-larger').exists()).toBe(false);
    if (triggerLoad && wrapper.find('img.pf-img').exists()) {
      await wrapper.get('img.pf-img').trigger('load');
      for (let i = 0; i < 3; i++) await flushPromises();
    }
    return wrapper;
  }

  it('lays the larger picture over the loaded small one, and drops it when there is none', async () => {
    const wrapper = await wall(mkItem(), 300);
    expect(wrapper.get('img.pf-img').attributes('src')).toContain('size=thumbnail');
    expect(wrapper.get('.pf-larger').attributes('src')).toContain('size=preview');
    await wrapper.get('.pf-larger').trigger('error');
    expect(wrapper.find('.pf-larger').exists()).toBe(false);
    expect(wrapper.find('img.pf-img').exists()).toBe(true);
    wrapper.unmount();
  });

  it('asks Yandex Disk for the larger one by the same link', async () => {
    const wrapper = await wall(mkItem({ fileId: 'yandex:/a.jpg', source: 'yandex', previewSrc: '/api/yandex-disk/thumb?path=%2Fa.jpg&size=M&t=x' }), 300);
    expect(wrapper.get('.pf-larger').attributes('src')).toContain('size=M&t=x&large=1');
    wrapper.unmount();
  });

  it('downloads nothing more for a wall of ordinary size', async () => {
    const wrapper = await wall(mkItem(), 148);
    expect(wrapper.find('.pf-larger').exists()).toBe(false);
    expect(renditionUrlMock.mock.calls.every(([, size]) => size === 'thumbnail')).toBe(true);
    wrapper.unmount();
  });

  it('renders FormatPreview placeholder for unprocessed RAW/video items instead of blank gray box (T-045)', async () => {
    const wrapper = await wall(
      mkItem({ fileId: 'f-raw', hash: 'h-raw', name: 'IMG_4021.CR3', mime: 'image/x-canon-cr3', processed: false }),
      200,
      false,
    );
    expect(wrapper.find('[data-format-preview]').exists()).toBe(true);
    expect(wrapper.get('[data-file-placeholder-text]').text()).toBe('CR3');
    wrapper.unmount();
  });

  it('retries preview fetch after a feed reset clears failed largerThumbs entries', async () => {
    const item = mkItem();
    const wrapper = await wall(item, 300);
    expect(wrapper.get('.pf-larger').attributes('src')).toContain('size=preview');
    await wrapper.get('.pf-larger').trigger('error');
    expect(wrapper.find('.pf-larger').exists()).toBe(false);

    // Changing externalFeedKey resets largerThumbs so a subsequent refresh/load can request preview again.
    renditionUrlMock.mockClear();
    await wrapper.setProps({ externalFeedKey: 'feed-2', externalItems: [item] });
    for (let i = 0; i < 5; i++) await flushPromises();
    await wrapper.get('img.pf-img').trigger('load');
    for (let i = 0; i < 3; i++) await flushPromises();

    expect(wrapper.find('.pf-larger').exists()).toBe(true);
    expect(renditionUrlMock).toHaveBeenCalledWith('h-1', 'preview');
    wrapper.unmount();
  });

  it('requests larger preview when syncCompletedTileImgs detects an already-cached img without @load', async () => {
    const item = mkItem();
    const wrapper = await wall(item, 300, false);
    const imgEl = wrapper.get('img.pf-img').element as HTMLImageElement;
    Object.defineProperty(imgEl, 'complete', { configurable: true, value: true });
    Object.defineProperty(imgEl, 'naturalWidth', { configurable: true, value: 250 });

    // Re-trigger syncCompletedTileImgs via a benign externalItems update while img is already complete.
    await wrapper.setProps({ externalItems: [item] });
    for (let i = 0; i < 4; i++) await flushPromises();

    expect(wrapper.find('.pf-larger').exists()).toBe(true);
    expect(wrapper.get('.pf-larger').attributes('src')).toContain('size=preview');
    wrapper.unmount();
  });
});
