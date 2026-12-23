// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedItem } from '../../api/photos';

const getDownloadLinkMock = vi.fn<(id: string) => Promise<{ url: string; expiresAt: string }>>();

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
    fileId: 'f-unproc-1',
    hash: 'h-unproc-1',
    name: 'camera.jpg',
    mime: 'image/jpeg',
    kind: 'photo',
    processed: false,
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

describe('PhotosFeed local preview cache & unprocessed raw fallback', () => {
  beforeEach(() => {
    vi.resetModules();
    getDownloadLinkMock.mockReset().mockImplementation(async (id) => ({
      url: `/api/drive/files/${id}/download?token=abc`,
      expiresAt: '',
    }));
    vi.doMock('../../api/drive', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/drive')>();
      return { ...actual, driveApi: { ...actual.driveApi, getDownloadLink: getDownloadLinkMock } };
    });
    vi.doMock('../../api/photos', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/photos')>();
      return {
        ...actual,
        isPhotosMock: () => false,
        renditionUrl: vi.fn().mockRejectedValue(new Error('not processed')),
        photosApi: {
          ...actual.photosApi,
          summary: vi.fn().mockResolvedValue({ groups: [] }),
          feed: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
        },
      };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.doUnmock('../../api/drive');
    vi.doUnmock('../../api/photos');
    document.body.innerHTML = '';
  });

  async function mountWithItems(items: FeedItem[]) {
    const { default: PhotosFeed } = await import('./PhotosFeed.vue');
    const wrapper = mount(PhotosFeed, {
      props: {
        params: {
          sort: [{ key: 'date', desc: true }],
          levels: ['date'],
          period: 'month',
          filter: 'all',
          shared: true,
        },
        captionOnTile: [],
        tile: 'm',
        selected: new Set<string>(),
        current: null,
        externalItems: items,
      },
      attachTo: document.body,
    });
    for (let i = 0; i < 5; i++) await flushPromises();
    return wrapper;
  }

  it('renders local preview blob immediately for unprocessed photo in PhotosFeed', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local-grid-thumb-1');
    const cacheMod = await import('../../composables/useLocalImagePreviewCache');
    cacheMod.__resetLocalImagePreviewCacheForTests();
    const file = new File([new Uint8Array(16)], 'fresh_grid.jpg', { type: 'image/jpeg' });
    cacheMod.registerUploadedFilePreview(file, { fileId: 'local-1' });

    const item = mkItem({ fileId: 'local-1', hash: 'h-local-1', name: 'fresh_grid.jpg', bytes: 16, processed: false });
    const wrapper = await mountWithItems([item]);

    const img = wrapper.find('[data-file-id="local-1"] img.pf-img');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toBe('blob:local-grid-thumb-1');
    wrapper.unmount();
  });

  it('falls back to authenticated raw downloadLink for unprocessed browser-decodable JPEG without local cache', async () => {
    const item = mkItem({ fileId: 'remote-grid-1', hash: 'h-rg-1', name: 'remote_grid.png', mime: 'image/png', processed: false });
    const wrapper = await mountWithItems([item]);

    expect(getDownloadLinkMock).toHaveBeenCalledWith('remote-grid-1');
    const img = wrapper.find('[data-file-id="remote-grid-1"] img.pf-img');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toContain('/api/drive/files/remote-grid-1/download');
    expect(img.attributes('loading')).toBe('lazy');
    wrapper.unmount();
  });
});
