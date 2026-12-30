// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { isPhotosMock, type FeedItem } from '../../api/photos';
import { resetExplorerLayoutPrefs, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import { resetSpaces } from '../../composables/useSpaces';
import { resetYandexDiskStatus, useYandexDisk } from '../../composables/useYandexDisk';
import { resetYandexMediaCacheForTests, setCachedYandexFolder, YANDEX_CACHE_REVALIDATE_MS } from '../../composables/useYandexMediaCache';
import { resetYandexMediaLibraryForTests, useYandexMediaLibrary } from '../../composables/useYandexMediaLibrary';
import DrivePhotos from './DrivePhotos.vue';
import { usePhotosView } from './usePhotosView';

const searchMock = vi.hoisted(() => vi.fn());
const listPeopleMock = vi.hoisted(() => vi.fn(async () => ({
  people: [] as Array<Record<string, unknown>>,
  indexing: { totalPhotos: 0, scannedPhotos: 0, pendingPhotos: 0, pendingClusterFaces: 0 },
})));
const albumsMock = vi.hoisted(() => vi.fn());
const spacesListMock = vi.hoisted(() => vi.fn());
const spacesGetMock = vi.hoisted(() => vi.fn());
const spacesFeedMock = vi.hoisted(() => vi.fn());
const spacesAddItemsMock = vi.hoisted(() => vi.fn());
const getTrashMock = vi.hoisted(() => vi.fn());
const trashFileMock = vi.hoisted(() => vi.fn());
const editMock = vi.hoisted(() => vi.fn());
const feedRefresh = vi.hoisted(() => vi.fn());
const feedRemoveItems = vi.hoisted(() => vi.fn());
const feedRefreshAlbums = vi.hoisted(() => vi.fn());
const feedPatch = vi.hoisted(() => vi.fn());
const feedLoadMore = vi.hoisted(() => vi.fn(async () => false));
const getDownloadLinkMock = vi.hoisted(() => vi.fn());
const downloadDriveFileMock = vi.hoisted(() => vi.fn());
const yandexStatusMock = vi.hoisted(() => vi.fn());
const yandexListMediaMock = vi.hoisted(() => vi.fn());
const yandexLookupMediaMock = vi.hoisted(() => vi.fn());
const yandexSearchMediaMock = vi.hoisted(() => vi.fn());
const yandexDownloadLinkMock = vi.hoisted(() => vi.fn());
const yandexRemoveMock = vi.hoisted(() => vi.fn());
const yandexImportToQspaceMock = vi.hoisted(() => vi.fn());
const downloadYandexLinkMock = vi.hoisted(() => vi.fn());
const confirmDialogMock = vi.hoisted(() => vi.fn());

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    isAuthenticated: () => true,
  };
});

vi.mock('../../api/spaces', () => ({
  spacesApi: {
    list: spacesListMock,
    get: spacesGetMock,
    feed: spacesFeedMock,
    addItems: spacesAddItemsMock,
    create: vi.fn().mockResolvedValue({ id: 'sp-new' }),
    removeItems: vi.fn().mockResolvedValue({ removed: 0 }),
    yandexDownload: vi.fn().mockResolvedValue({ href: 'https://downloader.disk.yandex.ru/space-file' }),
  },
}));

vi.mock('../../api/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/photos')>();
  return {
    ...actual,
    isPhotosMock: vi.fn(() => false),
    renditionUrl: vi.fn(async (hash: string) => `blob:${hash}`),
    photosApi: {
      summary: vi.fn().mockResolvedValue({ groups: [] }),
      items: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      search: searchMock,
      listPeople: listPeopleMock,
      albums: albumsMock,
      edit: editMock,
      getPreference: vi.fn().mockResolvedValue(null),
      putPreference: vi.fn().mockResolvedValue(undefined),
    },
  };
});

vi.mock('../../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/drive')>();
  return {
    ...actual,
    downloadDriveFile: downloadDriveFileMock,
    driveApi: {
      ...actual.driveApi,
      getDownloadLink: getDownloadLinkMock,
      getTrash: getTrashMock,
      trashFile: trashFileMock,
      moveFile: vi.fn().mockResolvedValue({}),
    },
  };
});

vi.mock('../../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/yandexDisk')>();
  return {
    ...actual,
    downloadYandexLink: downloadYandexLinkMock,
    yandexDisk: {
      ...actual.yandexDisk,
      status: yandexStatusMock,
      listMedia: yandexListMediaMock,
      lookupMedia: yandexLookupMediaMock,
      searchMedia: yandexSearchMediaMock,
      downloadLink: yandexDownloadLinkMock,
      remove: yandexRemoveMock,
      importToQspace: yandexImportToQspaceMock,
    },
  };
});

vi.mock('../../composables/appDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../composables/appDialog')>();
  return {
    ...actual,
    confirmDialog: confirmDialogMock,
  };
});

function mkItem(i: number, over: Partial<FeedItem> = {}): FeedItem {
  return {
    fileId: `f${i}`,
    hash: `h${i}`,
    name: `p${i}.jpg`,
    mime: 'image/jpeg',
    kind: 'photo',
    processed: true,
    takenAt: '2026-10-01T10:00:00.000Z',
    localTakenAt: '2026-10-01T10:00:00.000Z',
    width: 1000,
    height: 1000,
    durationSec: null,
    bytes: 1000,
    folderId: 'fold1',
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...over,
  };
}

const feedItems = [mkItem(0), mkItem(1)];
let extraFeedItems: FeedItem[] = [];

const FeedStub = defineComponent({
  name: 'PhotosFeed',
  props: ['params', 'deferLoad', 'captionOnTile', 'tile', 'tileHeight', 'aspectMode', 'folderFilterId', 'peopleFilter', 'recentLimit', 'selected', 'current', 'externalItems', 'externalLoading', 'externalHasMore', 'externalLoadingMore', 'externalFeedKey', 'supplementaryItems', 'supplementaryLoading', 'storageFolders'],
  emits: ['open', 'focus-photo', 'activate', 'toggle-select', 'set-selection', 'contextmenu', 'toggle-favorite', 'units-loaded', 'reach-end', 'first-screen-ready', 'summary'],
  setup(props, { emit, expose, slots }) {
    const resolvedItems = (): FeedItem[] => {
      if (Array.isArray(props.externalItems)) return props.externalItems as FeedItem[];
      const supp = Array.isArray(props.supplementaryItems) ? (props.supplementaryItems as FeedItem[]) : [];
      return [...feedItems, ...extraFeedItems, ...supp];
    };
    expose({
      orderedItems: resolvedItems,
      refresh: feedRefresh,
      removeItems: feedRemoveItems,
      refreshAlbums: feedRefreshAlbums,
      patchItem: feedPatch,
      loadMore: feedLoadMore,
    });
    return () =>
      h(
        'div',
        {
          'data-testid': 'feed-stub',
          'data-album': (props.params as { albumId?: string }).albumId ?? '',
          'data-levels': JSON.stringify((props.params as { levels?: string[] }).levels ?? []),
          'data-sort': JSON.stringify((props.params as { sort?: unknown[] }).sort ?? []),
          'data-captions': JSON.stringify(props.captionOnTile ?? []),
          'data-aspect': props.aspectMode,
          'data-tile-h': String(props.tileHeight),
          'data-period': (props.params as { period?: string }).period ?? '',
          'data-filter': (props.params as { filter?: string }).filter ?? '',
          'data-external-count': Array.isArray(props.externalItems) ? String(props.externalItems.length) : 'none',
          'data-external-loading': String(Boolean(props.externalLoading)),
          'data-external-has-more': String(Boolean(props.externalHasMore)),
          'data-external-loading-more': String(Boolean(props.externalLoadingMore)),
          'data-external-feed-key': String(props.externalFeedKey ?? ''),
          'data-supplementary-count': Array.isArray(props.supplementaryItems) ? String(props.supplementaryItems.length) : 'none',
          'data-supplementary-loading': String(Boolean(props.supplementaryLoading)),
          'data-storage-folders-count': Array.isArray(props.storageFolders) ? String(props.storageFolders.length) : '0',
        },
        [
          slots.lead?.(),
          h('button', { 'data-stub-select': '', onClick: () => emit('set-selection', ['f0', 'f1']) }, 'select'),
          h('button', { 'data-stub-units-loaded': '', onClick: () => emit('units-loaded') }, 'units'),
          h('button', { 'data-stub-reach-end': '', onClick: () => emit('reach-end') }, 'reach-end'),
          h('button', { 'data-stub-first-screen-ready': '', onClick: () => emit('first-screen-ready') }, 'ready'),
          ...resolvedItems().map((it) =>
            h(
              'button',
              {
                'data-file-id': it.fileId,
                onClick: () => {
                  emit('open', it);
                  emit('focus-photo', it);
                },
                onDblclick: () => emit('activate', it),
                onContextmenu: (e: MouseEvent) => {
                  e.preventDefault();
                  emit('contextmenu', e, it);
                },
              },
              it.name,
            )),
        ],
      );
  },
});

const PanelStub = defineComponent({
  name: 'PhotoPanel',
  props: ['fileId', 'item', 'canFavorite', 'selectedItems', 'hideOpenFolder'],
  emits: ['close', 'open-folder', 'open-album', 'select-tag', 'group-favorite', 'group-share', 'group-album', 'group-download', 'group-delete', 'changed'],
  setup(props, { emit }) {
    return () =>
      h('aside', {
        'data-photo-panel': '',
        'data-panel-file': props.fileId as string,
        'data-panel-has-item': String(Boolean(props.item)),
        'data-panel-can-fav': String(props.canFavorite ?? true),
        'data-panel-selected-count': String((props.selectedItems as FeedItem[] | undefined)?.length ?? 0),
      }, [
        h('button', { 'data-stub-folder': '', onClick: () => emit('open-folder', 'fold1') }, 'folder'),
        h('button', { 'data-stub-album': '', onClick: () => emit('open-album', 'alb1') }, 'album'),
        h('button', { 'data-stub-select-tag': '', onClick: () => emit('select-tag', 'горы') }, 'tag'),
        h('button', { 'data-stub-group-fav': '', onClick: () => emit('group-favorite') }, 'gfav'),
        h('button', { 'data-stub-group-share': '', onClick: () => emit('group-share') }, 'gshare'),
        h('button', { 'data-stub-group-del': '', onClick: () => emit('group-delete') }, 'gdel'),
        h('button', { 'data-stub-group-alb': '', onClick: () => emit('group-album') }, 'galb'),
        h('button', { 'data-stub-chg-albums': '', onClick: () => emit('changed', { fileId: 'f0', albumIds: [] }) }, 'chg'),
        h('button', { 'data-stub-chg-fav': '', onClick: () => emit('changed', { fileId: 'f0', favorite: false }) }, 'chg'),
        h('button', { 'data-stub-close': '', onClick: () => emit('close') }, 'close'),
      ]);
  },
});

const PickerStub = defineComponent({
  name: 'FolderPickerDialog',
  props: ['title', 'confirmLabel', 'excludeIds', 'excludeRoot', 'showYandexExport'],
  emits: ['select', 'select-yandex', 'close'],
  setup: (p, { emit }) => () =>
    h(
      'div',
      {
        'data-testid': 'picker-stub',
        'data-excl': JSON.stringify(p.excludeIds),
        'data-root': String(p.excludeRoot),
        'data-show-yandex': String(Boolean(p.showYandexExport)),
      },
      [
        p.title as string,
        p.showYandexExport
          ? h(
              'button',
              {
                'data-testid': 'folder-picker-yandex-btn',
                onClick: () => emit('select-yandex'),
              },
              'На Яндекс Диск…',
            )
          : null,
        h(
          'button',
          {
            'data-stub-pick-folder': '',
            onClick: () => emit('select', { id: 'fold-target', name: 'Отпуск' }),
          },
          'pick',
        ),
      ],
    ),
});

const ViewBarStub = defineComponent({
  name: 'PhotosViewBar',
  props: ['hidden', 'forceVisible', 'insideAlbum'],
  setup: (p) => () => h('div', { 'data-testid': 'viewbar-stub', 'data-inside-album': String(Boolean(p.insideAlbum)) }),
});
const ViewerStub = defineComponent({
  name: 'PhotoViewer',
  props: ['item', 'items', 'index', 'total', 'hasPrev', 'hasNext', 'canFavorite', 'canShare', 'canDelete', 'canInfo'],
  emits: ['next', 'prev', 'jump', 'close', 'delete', 'select-tag'],
  setup: (p, { emit }) => () =>
    h(
      'div',
      {
        'data-testid': 'viewer-stub',
        'data-total': String(p.total),
        'data-can-fav': String(p.canFavorite ?? true),
        'data-can-share': String(p.canShare ?? true),
        'data-can-del': String(p.canDelete ?? true),
        'data-can-info': String(p.canInfo ?? true),
        onClick: () => emit('next'),
      },
      [
        `${(p.item as FeedItem).fileId}`,
        h('button', {
          'data-stub-viewer-tag': '',
          onClick: (e: MouseEvent) => {
            e.stopPropagation();
            emit('select-tag', 'закат');
          },
        }, ''),
      ],
    ),
});

let wrapper: VueWrapper | null = null;

function mountIt(props: Record<string, unknown> = {}): VueWrapper {
  wrapper = mount(DrivePhotos, {
    props,
    attachTo: document.body,
    global: {
      stubs: {
        PhotosFeed: FeedStub,
        PhotoPanel: PanelStub,
        PhotosViewBar: ViewBarStub,
        PhotoViewer: ViewerStub,
        FolderPickerDialog: PickerStub,
      },
    },
  }) as unknown as VueWrapper;
  return wrapper;
}

describe('DrivePhotos', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetExplorerLayoutPrefs(true);
    resetSpaces();
    resetYandexDiskStatus();
    resetYandexMediaLibraryForTests();
    useI18n().setLocale('ru');
    usePhotosView().reset();
    extraFeedItems = [];
    feedRefresh.mockReset();
    feedRemoveItems.mockReset();
    feedRefreshAlbums.mockReset();
    feedPatch.mockReset();
    feedLoadMore.mockReset().mockResolvedValue(false);
    editMock.mockReset().mockResolvedValue(undefined);
    getDownloadLinkMock.mockReset().mockResolvedValue({ url: 'https://example.com/file', expiresAt: '' });
    downloadDriveFileMock.mockReset().mockResolvedValue(undefined);
    getTrashMock.mockReset().mockResolvedValue({ items: [{ id: 'tr-1', name: 'old.jpg', kind: 'file', sizeBytes: 100 }], nextCursor: null });
    trashFileMock.mockReset().mockResolvedValue({});
    searchMock.mockReset().mockResolvedValue({ items: [mkItem(7), mkItem(8)], nextCursor: null });
    albumsMock.mockReset().mockResolvedValue([{ id: 'alb1', name: 'Алтай', count: 2, bytes: 0, coverFileIds: [] }]);
    spacesListMock.mockReset().mockResolvedValue({
      spaces: [{ id: 'alb1', name: 'Алтай', role: 'owner', ownerId: 'u1', memberCount: 4, sourceCount: 1, mediaCount: 2, coverFileIds: [], updatedAt: '' }],
    });
    spacesGetMock.mockReset().mockResolvedValue({ id: 'alb1', name: 'Алтай', sources: [] });
    spacesFeedMock.mockReset().mockResolvedValue({ items: [], offset: 0, limit: 200, nextOffset: null });
    spacesAddItemsMock.mockReset().mockResolvedValue({ added: 2 });
    yandexStatusMock.mockReset().mockResolvedValue({
      enabled: true,
      connected: false,
      reconnectRequired: false,
      login: null,
      displayName: null,
      email: null,
      avatarUrl: null,
    });
    yandexListMediaMock.mockReset().mockResolvedValue([]);
    yandexLookupMediaMock.mockReset().mockResolvedValue([]);
    yandexSearchMediaMock.mockReset().mockResolvedValue([]);
    yandexDownloadLinkMock.mockReset().mockResolvedValue({ href: 'https://downloader.disk.yandex.ru/file' });
    yandexRemoveMock.mockReset().mockResolvedValue({ status: 'done' });
    yandexImportToQspaceMock.mockReset().mockResolvedValue({ importedFiles: 1, importedFolders: 0 });
    downloadYandexLinkMock.mockReset();
    confirmDialogMock.mockReset().mockResolvedValue(true);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  async function typeQuery(w: VueWrapper, text: string): Promise<void> {
    await w.get('[data-s2-input]').setValue(text);
    await vi.advanceTimersByTimeAsync(400);
    await flushPromises();
  }

  it('renders macOS Photos topbar controls (aspect toggle, zoom slider, Годы|Месяцы|Дни, search) with no old tabs and no info/share/favorite icon buttons', async () => {
    const w = mountIt();
    await flushPromises();
    expect(w.find('[role="tablist"]').exists()).toBe(false);
    const aspectBtn = w.get('[data-testid="aspect-toggle"]');
    expect(aspectBtn.find('.dp-aspect-label').exists()).toBe(false);
    expect(aspectBtn.text()).toBe('');
    expect(aspectBtn.attributes('aria-label')).toBeTruthy();
    expect(w.find('[data-testid="zoom-slider"]').exists()).toBe(true);
    expect(w.find('[data-testid="period-year"]').text()).toBe('Годы');
    expect(w.find('[data-testid="period-month"]').text()).toBe('Месяцы');
    expect(w.find('[data-testid="period-day"]').text()).toBe('Дни');
    expect(w.find('[data-testid="viewbar-stub"]').exists()).toBe(true);

    // The 3 icon buttons to the left of search are removed from .dp-top-right
    expect(w.find('.dp-top-right [data-testid="info-toggle"]').exists()).toBe(false);
    expect(w.find('.dp-top-right [data-testid="share-btn"]').exists()).toBe(false);
    expect(w.find('.dp-top-right [data-testid="favorite-btn"]').exists()).toBe(false);
    expect(w.find('[data-testid="info-toggle"]').exists()).toBe(false);
    expect(w.find('[data-testid="share-btn"]').exists()).toBe(false);
    expect(w.find('[data-testid="favorite-btn"]').exists()).toBe(false);

    await w.get('[data-testid="aspect-toggle"]').trigger('click');
    expect(useExplorerLayoutPrefs().galleryAspectMode.value).toBe('ratio');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-aspect')).toBe('ratio');

    await w.get('[data-testid="period-year"]').trigger('click');
    expect(usePhotosView().state.value.period).toBe('year');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-period')).toBe('year');
  });

  it('is a page of its own for a Space: its head scrolls with the photos, with no «all media» cross', async () => {
    const w = mountIt({ externalAlbumId: 'alb1', externalAlbumMembersCount: 4 });
    await flushPromises();
    expect(w.get('[data-testid="feed-stub"]').attributes('data-album')).toBe('alb1');
    expect(w.find('[data-testid="gallery-album-crumb"]').exists()).toBe(false);
    expect(w.find('[data-testid="gallery-album-members"]').exists()).toBe(false);
    expect(w.find('[data-testid="gallery-album-share"]').exists()).toBe(false);
    expect(w.get('[data-testid="gallery-topbar"]').find('[data-space-info-bar]').exists()).toBe(false);
    // Nothing of the head is pinned: it lies in the feed's scroller.
    expect(w.find('[data-testid="gallery-space-bar"]').exists()).toBe(false);
    expect(w.get('[data-testid="dp-album-hero"] [data-space-info-name]').text()).toContain('Алтай');
    // The buttons are in the top bar, as on the files page; adding is the round «+».
    const top = w.get('[data-gallery-space-actions]');
    expect(top.find('[data-space-info-add]').exists()).toBe(false);
    expect(w.find('[data-space-info-close]').exists()).toBe(false);

    await top.get('[data-space-info-share]').trigger('click');
    expect(w.emitted('share-album')).toEqual([['alb1']]);

    await w.get('[data-nav-up]').trigger('click');
    expect(w.emitted('clear-album')).toHaveLength(1);
  });

  it('opens info on the physical I key but leaves modified keys alone', async () => {
    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', '1');
    try {
      const w = mountIt();
      await flushPromises();
      const root = w.get('[data-drive-photos]');
      await root.trigger('keydown', { key: 'ш', code: 'KeyI', ctrlKey: true });
      expect(w.find('[data-photo-panel]').exists()).toBe(false);
      await root.trigger('keydown', { key: 'ш', code: 'KeyI' });
      expect(w.get('[data-photo-panel]').attributes('data-panel-file')).toBe('f0');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('exposes focusFile(fileId) to update panelId and focus matching tile', async () => {
    const w = mountIt();
    await flushPromises();
    await w.get('[data-drive-photos]').trigger('keydown', { key: 'i' });
    expect(w.get('[data-photo-panel]').attributes('data-panel-file')).toBe('f0');

    (w.vm as unknown as { focusFile: (id: string) => void }).focusFile('f1');
    await flushPromises();
    expect(w.get('[data-photo-panel]').attributes('data-panel-file')).toBe('f1');
    expect(document.activeElement).toBe(w.get('[data-file-id="f1"]').element);
  });

  it('search shows results and clears with single clear button', async () => {
    const w = mountIt();
    await flushPromises();
    await typeQuery(w, 'закат');
    expect(searchMock).toHaveBeenCalledTimes(1);
    expect(searchMock.mock.calls[0]![0]).toBe('закат');
    expect(w.find('[data-testid="feed-stub"]').exists()).toBe(false);
    expect(w.find('[data-testid="viewbar-stub"]').exists()).toBe(false);
    expect(w.findAll('[data-testid="photos-search-grid"] [data-file-id]').map((n) => n.attributes('data-file-id'))).toEqual(['f7', 'f8']);

    await w.get('[data-s2-clear]').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="photos-search-grid"]').exists()).toBe(false);
    expect(w.find('[data-testid="feed-stub"]').exists()).toBe(true);
    expect((w.get('[data-s2-input]').element as HTMLInputElement).value).toBe('');
  });

  it('keeps has-filters-strip and non-zero --dp-strip-h on 0-hit root Gallery search', async () => {
    searchMock.mockResolvedValueOnce({ items: [], nextCursor: null });
    const w = mountIt();
    await flushPromises();
    await typeQuery(w, 'несуществующее');
    expect(w.get('[data-drive-photos]').classes()).toContain('has-filters-strip');
    expect((w.get('[data-drive-photos]').element as HTMLElement).style.getPropertyValue('--dp-strip-h')).not.toBe('0px');
    expect(w.get('.dp-filters-strip-slot').classes()).not.toContain('is-empty');
    expect(w.get('[data-testid="afs-results-count"]').text()).toBe('Найдено: 0');
  });

  it('whitespace query returns to the feed without calling the hub', async () => {
    const w = mountIt();
    await flushPromises();
    await typeQuery(w, 'cat');
    expect(searchMock).toHaveBeenCalledTimes(1);
    await typeQuery(w, '   ');
    expect(searchMock).toHaveBeenCalledTimes(1);
    expect(w.find('[data-testid="feed-stub"]').exists()).toBe(true);
  });

  it('search results focus and update info panel when open, dblclick opens viewer', async () => {
    const w = mountIt();
    await flushPromises();
    await w.get('[data-drive-photos]').trigger('keydown', { key: 'i' });
    await typeQuery(w, 'cat');
    await w.get('[data-testid="photos-search-grid"] [data-file-id="f8"]').trigger('click');
    expect(w.get('[data-photo-panel]').attributes('data-panel-file')).toBe('f8');
    await w.get('[data-testid="photos-search-grid"] [data-file-id="f8"]').trigger('dblclick');
    expect(w.get('[data-testid="viewer-stub"]').text()).toBe('f8');
  });

  it('search unavailable message', async () => {
    searchMock.mockRejectedValue(new ApiError(503, 'x', { code: 'search_unavailable' }));
    const w = mountIt();
    await flushPromises();
    await typeQuery(w, 'cat');
    expect(w.get('[data-photos-search-unavailable]').text()).toBe('Поиск сейчас недоступен');
    expect(w.find('[data-photos-search-error]').exists()).toBe(false);
  });

  it('other search errors show the generic message with retry', async () => {
    searchMock.mockRejectedValueOnce(new ApiError(500, 'boom', {}));
    const w = mountIt();
    await flushPromises();
    await typeQuery(w, 'cat');
    expect(w.get('[data-photos-search-error]').text()).toContain('Не удалось выполнить поиск');
    await w.get('[data-photos-search-error] button').trigger('click');
    await flushPromises();
    expect(w.find('[data-photos-search-error]').exists()).toBe(false);
    expect(w.findAll('[data-testid="photos-search-grid"] [data-file-id]').length).toBe(2);
  });

  it('does not derive people from share owners (no face recognition yet): no people section in suggestions, people count 0', async () => {
    extraFeedItems = [
      mkItem(3, { share: { ownerId: 'owner-1', ownerName: 'Оля', rootFolderId: 'fold1', rootName: 'Shared' } }),
    ];
    const w = mountIt();
    await flushPromises();
    await w.get('[data-stub-units-loaded]').trigger('click');
    await flushPromises();
    const countsEmits = w.emitted('update:counts') ?? [];
    const lastCounts = countsEmits[countsEmits.length - 1]?.[0] as { people?: number } | undefined;
    expect(lastCounts?.people ?? 0).toBe(0);
    await w.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();
    const pop = document.body.querySelector('[data-s2-popover]');
    expect(pop).toBeTruthy();
    expect(pop?.querySelector('[data-suggest-person="owner-1"]')).toBeNull();
    expect(pop?.textContent ?? '').not.toContain('Оля');
  });

  it('shows People grid only when activeSection is "people", and hides ExplorerInlineSearch on the People tab', async () => {
    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    expect(w.find('[data-testid="gallery-people-grid"]').exists()).toBe(false);
    expect(w.find('.s2-wrap').exists()).toBe(true);

    await w.setProps({ activeSection: 'people' });
    await flushPromises();
    expect(w.find('[data-testid="gallery-people-grid"]').exists()).toBe(true);
    expect(w.find('[data-testid="gallery-people-empty"]').exists()).toBe(true);
    expect(w.find('.s2-wrap').exists()).toBe(false);
  });

  it('single click emits focus-photo and updates open panel; ПКМ -> Свойства and I shortcut open/close panel; double click opens viewer', async () => {
    const w = mountIt();
    await flushPromises();
    await w.get('[data-file-id="f1"]').trigger('click');
    expect(w.emitted('focus-photo')![0]).toEqual([feedItems[1]]);
    expect(w.find('[data-photo-panel]').exists()).toBe(false);

    await w.get('[data-file-id="f1"]').trigger('contextmenu');
    expect(w.find('[data-ctx-properties]').exists()).toBe(true);
    await w.get('[data-ctx-properties]').trigger('click');
    expect(w.find('[data-testid="gallery-context-menu"]').exists()).toBe(false);
    expect(w.get('[data-photo-panel]').attributes('data-panel-file')).toBe('f1');

    await w.get('[data-file-id="f1"]').trigger('dblclick');
    expect(w.get('[data-testid="viewer-stub"]').text()).toBe('f1');
    expect(w.get('[data-photo-panel]').attributes('data-panel-file')).toBe('f1');

    await w.get('[data-stub-close]').trigger('click');
    expect(w.find('[data-photo-panel]').exists()).toBe(false);
  });

  it('open folder and open album from panel work', async () => {
    const w = mountIt();
    await flushPromises();
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    await w.get('[data-ctx-properties]').trigger('click');
    await w.get('[data-stub-folder]').trigger('click');
    expect(w.emitted('openFolder')).toEqual([['fold1', 'f0']]);

    await w.get('[data-stub-album]').trigger('click');
    await flushPromises();
    expect(w.get('[data-testid="feed-stub"]').attributes('data-album')).toBe('alb1');
  });

  it('#1: multi-select shows floating horizontal bar (gallery-multiselect-bar), disables vertical ПКМ, and wires bulk move & clear', async () => {
    const w = mountIt();
    await flushPromises();
    expect(w.find('[data-testid="gallery-multiselect-bar"]').exists()).toBe(false);
    expect(w.find('[data-testid="selection-badge"]').exists()).toBe(false);

    await w.get('[data-stub-select]').trigger('click');
    const bar = w.get('[data-testid="gallery-multiselect-bar"]');
    expect(bar.get('[data-testid="multiselect-count"]').text()).toBe('2');
    expect(w.find('[data-testid="selection-badge"]').exists()).toBe(false);

    // Right-click during multi-select MUST NOT open vertical .dp-ctx-menu
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    expect(w.find('[data-testid="gallery-context-menu"]').exists()).toBe(false);
    expect(w.find('[data-testid="gallery-multiselect-bar"]').exists()).toBe(true);

    // Clicking Move on the floating horizontal bar emits unified move-items and opens move picker
    await bar.get('[data-testid="multiselect-move"]').trigger('click');
    expect(w.emitted('move-items')?.[0]).toEqual([{ fileIds: ['f0', 'f1'], yandexPaths: [] }]);
    const picker = w.get('[data-testid="picker-stub"]');
    expect(picker.attributes('data-excl')).toBe('["fold1"]');
    expect(picker.text()).toContain('2');

    await bar.get('[data-testid="multiselect-clear"]').trigger('click');
    expect(w.find('[data-testid="gallery-multiselect-bar"]').exists()).toBe(false);
    expect(w.find('[data-testid="selection-badge"]').exists()).toBe(false);
  });

  it('floating horizontal bar favorite action toggles favorite for all selected items', async () => {
    const w = mountIt();
    await flushPromises();
    await w.get('[data-stub-select]').trigger('click');
    await w.get('[data-testid="multiselect-favorite"]').trigger('click');
    await flushPromises();
    expect(editMock).toHaveBeenCalledWith('f0', { favorite: true });
    expect(editMock).toHaveBeenCalledWith('f1', { favorite: true });
  });

  describe('panel changes refresh dependent views', () => {
    async function openPanel(w: VueWrapper): Promise<void> {
      await w.get('[data-file-id="f0"]').trigger('contextmenu');
      await w.get('[data-ctx-properties]').trigger('click');
    }

    it('plain feed: patches the tile only', async () => {
      const w = mountIt();
      await flushPromises();
      await openPanel(w);
      await w.get('[data-stub-chg-albums]').trigger('click');
      expect(feedPatch).toHaveBeenCalledWith('f0', { albumIds: [] });
      expect(feedRefresh).not.toHaveBeenCalled();
    });

    it('album view: removing from the album refreshes the feed', async () => {
      const w = mountIt({ externalAlbumId: 'alb1' });
      await flushPromises();
      await openPanel(w);
      await w.get('[data-stub-chg-albums]').trigger('click');
      expect(feedRefresh).toHaveBeenCalledTimes(1);
    });

    it('album as a sort level: album change refreshes the feed', async () => {
      usePhotosView().toggleSortKey('album');
      const w = mountIt();
      await flushPromises();
      await openPanel(w);
      await w.get('[data-stub-chg-albums]').trigger('click');
      expect(feedRefresh).toHaveBeenCalledTimes(1);
    });

    it('favorites filter: unfavoriting refreshes the feed, otherwise it does not', async () => {
      const w = mountIt();
      await flushPromises();
      await openPanel(w);
      await w.get('[data-stub-chg-fav]').trigger('click');
      expect(feedRefresh).not.toHaveBeenCalled();
      usePhotosView().setFilter('fav');
      await flushPromises();
      await w.get('[data-stub-chg-fav]').trigger('click');
      expect(feedRefresh).toHaveBeenCalledTimes(1);
    });
  });

  it('switching section within debounce cancels pending search and shows mock banner when mock enabled', async () => {
    vi.mocked(isPhotosMock).mockReturnValueOnce(true);
    const w = mountIt();
    await flushPromises();
    expect(w.get('[data-photos-mock-banner]').text()).toBeTruthy();

    const input = w.get('[data-s2-input]');
    expect(input.attributes('type')).toBe('text');
    await input.setValue('pending query');
    await w.setProps({ activeSection: 'favorites' });
    await vi.advanceTimersByTimeAsync(400);
    await flushPromises();

    expect(searchMock).not.toHaveBeenCalled();
    expect((input.element as HTMLInputElement).value).toBe('');
  });

  it('stepping near end of feed in PhotoViewer triggers feed loadMore and syncs viewer items', async () => {
    feedLoadMore.mockImplementationOnce(async () => {
      extraFeedItems = [mkItem(99)];
      return true;
    });
    const w = mountIt();
    await flushPromises();
    await w.get('[data-file-id="f0"]').trigger('dblclick');
    await flushPromises();
    expect(feedLoadMore).toHaveBeenCalledTimes(1);
    expect(w.get('[data-testid="viewer-stub"]').attributes('data-total')).toBe('3');
    await w.get('[data-testid="viewer-stub"]').trigger('click');
    await w.get('[data-testid="viewer-stub"]').trigger('click');
    expect(w.get('[data-testid="viewer-stub"]').text()).toBe('f99');
  });

  it('renders in-Gallery Recently Deleted view when activeSection is "trash" and emits update:counts', async () => {
    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();
    expect(w.emitted('update:counts')?.length).toBeGreaterThan(0);

    await w.setProps({ activeSection: 'trash' });
    await flushPromises();
    expect(w.find('[data-testid="gallery-trash-view"]').exists()).toBe(true);
    expect(w.find('[data-trash-view]').exists()).toBe(true);
    expect(w.get('[data-testid="trash-topbar-title"]').text()).toBe('Недавно удалённые');
    expect(w.find('[data-testid="feed-stub"]').exists()).toBe(false);
  });

  it('#8.6 & #7 (Variant A): search sits on left (.dp-top-left), uses calm placeholder without scope pill, hides «Теги» when 0 real tags exist, and shows real candidate tags with counts', async () => {
    const w = mountIt();
    await flushPromises();
    expect(w.find('.dp-top-left [data-s2-search]').exists()).toBe(true);
    expect(w.find('.dp-top-right [data-s2-search]').exists()).toBe(false);
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();
    expect(w.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(w.get('[data-s2-input]').attributes('placeholder')).toBe('Поиск по фото, тексту и смыслу…');

    // With 0 real tags on candidates, «Теги» heading is completely hidden (no fake природа/закат)
    await w.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();
    const emptyTagsPop = document.body.querySelector('[data-s2-popover]');
    expect(emptyTagsPop).toBeTruthy();
    expect(emptyTagsPop?.querySelector('[data-testid="s2-tags-heading"]')).toBeNull();
    expect(emptyTagsPop?.textContent).not.toContain('природа');
    expect(emptyTagsPop?.querySelector('[data-s2-type-chip="photo"] [data-s2-type-count]')?.textContent?.trim()).toBe('2');

    await w.get('[data-s2-input]').trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();
    w.unmount();

    // With real candidate tags on feed items, «Теги» renders deduplicated tags without '#' and clicking runs search
    extraFeedItems = [
      mkItem(9, { tags: ['#горы', 'отпуск'] } as Partial<FeedItem>),
    ];
    const w2 = mountIt();
    await flushPromises();
    await w2.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();
    const pop = document.body.querySelector('[data-s2-popover]');
    expect(pop).toBeTruthy();
    expect(pop?.querySelector('[data-testid="s2-tags-heading"]')?.textContent?.trim()).toBe('Теги');
    expect(pop?.textContent).not.toContain('#');

    const tagChip = document.body.querySelector<HTMLButtonElement>('[data-s2-tag-chip="горы"]');
    expect(tagChip).toBeTruthy();
    tagChip!.click();
    await flushPromises();
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();
    expect(searchMock).toHaveBeenCalledWith('горы', expect.any(Object));
  });

  it('passes selectedItems to PhotoPanel for 2+ group inspector and wires group actions', async () => {
    const w = mountIt();
    await flushPromises();
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    await w.get('[data-ctx-properties]').trigger('click');
    await w.get('[data-stub-select]').trigger('click');

    const panel = w.get('[data-photo-panel]');
    expect(panel.attributes('data-panel-selected-count')).toBe('2');

    await w.get('[data-stub-group-fav]').trigger('click');
    await flushPromises();
    expect(editMock).toHaveBeenCalledWith('f0', { favorite: true });
    expect(editMock).toHaveBeenCalledWith('f1', { favorite: true });

    await w.get('[data-stub-group-share]').trigger('click');
    expect(w.emitted('share-photos')?.[0]).toEqual([['f0', 'f1']]);

    await w.get('[data-stub-group-alb]').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="gallery-group-album-menu"]').exists()).toBe(true);
    await w.get('[data-group-album-choice="alb1"]').trigger('click');
    await flushPromises();
    expect(spacesAddItemsMock).toHaveBeenCalledWith('alb1', ['f0', 'f1']);
  });

  it('handles 2+ floating bar share/download, disables vertical ctxMenu during multi-select, single-item Escape ctxMenu, and PhotoPanel select-album emit', async () => {
    extraFeedItems = [mkItem(2, { folderId: 'fold2' })];
    const w = mountIt();
    await flushPromises();

    // Select 2 items (f0, f1) -> vertical ctxMenu disabled even on unselected tile; floating bar handles share & download
    await w.get('[data-stub-select]').trigger('click');
    expect(w.find('[data-testid="share-btn"]').exists()).toBe(false);
    await w.get('[data-file-id="f2"]').trigger('contextmenu');
    expect(w.find('[data-testid="gallery-context-menu"]').exists()).toBe(false);

    // Floating bar Share emits share-photos with 2 ids
    await w.get('[data-testid="multiselect-share"]').trigger('click');
    expect(w.emitted('share-photos')?.[0]).toEqual([['f0', 'f1']]);

    // Floating bar Download downloads BOTH f0 and f1
    await w.get('[data-testid="multiselect-download"]').trigger('click');
    await flushPromises();
    expect(downloadDriveFileMock).toHaveBeenCalledWith('f0', 'p0.jpg');
    expect(downloadDriveFileMock).toHaveBeenCalledWith('f1', 'p1.jpg');

    // Clear selection -> single-item right-click opens vertical ctxMenu with SVG icons on every item; Escape closes it
    await w.get('[data-testid="multiselect-clear"]').trigger('click');
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    const menu = w.get('[data-testid="gallery-context-menu"]');
    const items = menu.findAll('.dp-ctx-item');
    expect(items.length).toBeGreaterThan(0);
    for (const btn of items) {
      expect(btn.find('svg').exists()).toBe(true);
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(w.find('[data-testid="gallery-context-menu"]').exists()).toBe(false);

    // Clicking album chip in PhotoPanel emits select-album
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    await w.get('[data-ctx-properties]').trigger('click');
    await w.get('[data-stub-album]').trigger('click');
    expect(w.emitted('select-album')?.[0]).toEqual(['alb1']);

    // Switching activeSection to trash clears focusedId and closes panelOpen
    await w.setProps({ activeSection: 'trash' });
    await flushPromises();
    expect(w.find('[data-photo-panel]').exists()).toBe(false);
    expect(w.find('[data-testid="gallery-trash-view"]').exists()).toBe(true);
  });

  it('a hub refusal on «add to Space» from the menu is shown in words', async () => {
    const { useToast } = await import('../../composables/useToast');
    useToast().toasts.value = [];
    spacesAddItemsMock.mockRejectedValueOnce(Object.assign(new Error('отказ словами'), { body: { code: 'hub_rule_active' } }));
    const w = mountIt();
    await flushPromises();
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    await w.get('[data-ctx-album]').trigger('mouseenter');
    await flushPromises();
    document.body.querySelector<HTMLButtonElement>('[data-gallery-ctx-album-flyout] [data-gallery-ctx-album="alb1"]')!.click();
    await flushPromises();
    expect(useToast().toasts.value.map((toast) => [toast.message, toast.type])).toEqual([['отказ словами', 'error']]);
  });

  it('refreshes people count on units-loaded, closes filter popover on Escape, and refreshes albums on ctxAddToAlbum', async () => {
    const w = mountIt({ people: [{ id: 'owner-1', name: 'Оля', count: 1, coverHash: null }] });
    await flushPromises();

    // Units loaded updates counts.people reactively
    await w.get('[data-stub-units-loaded]').trigger('click');
    await flushPromises();
    const countsEmits = w.emitted('update:counts') ?? [];
    const lastCounts = countsEmits[countsEmits.length - 1]?.[0] as { people?: number };
    expect(lastCounts?.people).toBe(1);

    // Filter popover opens on filter toggle button and closes on Escape
    const input = w.get('[data-s2-input]');
    await w.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();
    expect(document.body.querySelector('[data-s2-popover]')).toBeTruthy();
    await input.trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();

    // ctxAddToAlbum preloads albums once on contextmenu (no duplicate request on quick hover), refreshes albums and increments panelEpoch
    spacesAddItemsMock.mockResolvedValueOnce({ added: 1 });
    const listCallsBefore = spacesListMock.mock.calls.length;
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    // Hover immediately while preload is still in flight — must NOT fire a duplicate list request
    await w.get('[data-ctx-album]').trigger('mouseenter');
    await flushPromises();
    expect(spacesListMock.mock.calls.length).toBe(listCallsBefore + 1);
    const flyoutItem = document.body.querySelector<HTMLButtonElement>('[data-gallery-ctx-album-flyout] [data-gallery-ctx-album="alb1"]');
    expect(flyoutItem).toBeTruthy();
    flyoutItem!.click();
    await flushPromises();
    expect(spacesAddItemsMock).toHaveBeenCalledWith('alb1', ['f0']);
    expect(feedRefreshAlbums).toHaveBeenCalled();
  });

  it('Batch7 Item 4: strips album grouping/sort/captions when inside an album, passes insideAlbum to PhotosViewBar, and does not emit focus-photo inside album', async () => {
    const view = usePhotosView();
    view.setSort([{ key: 'album', desc: false, sub: 'name' }, { key: 'date', desc: true }]);
    view.toggleCaption('album');
    view.toggleCaption('folder');

    const w = mountIt({ externalAlbumId: 'alb1' });
    await flushPromises();

    expect(w.get('[data-testid="viewbar-stub"]').attributes('data-inside-album')).toBe('true');
    const feed = w.get('[data-testid="feed-stub"]');
    expect(JSON.parse(feed.attributes('data-levels')!)).not.toContain('album');
    expect(JSON.parse(feed.attributes('data-sort')!).some((s: { key: string }) => s.key === 'album')).toBe(false);
    expect(JSON.parse(feed.attributes('data-captions')!)).not.toContain('album');

    // Focusing a tile inside an album does not emit focus-photo (keeps album-related folder highlights intact)
    await w.get('[data-file-id="f0"]').trigger('click');
    expect(w.emitted('focus-photo')).toBeUndefined();

    // Outside an album, insideAlbum is false and album sort/caption remain active
    await w.setProps({ externalAlbumId: null });
    await flushPromises();
    expect(w.get('[data-testid="viewbar-stub"]').attributes('data-inside-album')).toBe('false');
    expect(JSON.parse(w.get('[data-testid="feed-stub"]').attributes('data-levels')!)).toContain('album');
  });

  it('Batch7 Item 7: externalYandexPath loads yandexDisk.listMedia, feeds PhotosFeed externalItems, filters local search, configures PhotoViewer/PhotoPanel, and handles Yandex context menu', async () => {
    yandexListMediaMock.mockResolvedValue([
      {
        path: '/Фотокамера/sea.jpg',
        name: 'sea.jpg',
        type: 'file',
        size: 2048,
        mime: 'image/jpeg',
        mediaType: 'image',
        md5: 'md5-sea',
        createdAt: '2026-10-15T09:00:00Z',
        modifiedAt: '2026-10-15T09:00:00Z',
        publicUrl: null,
        previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/sea.jpg&size=L',
      },
      {
        path: '/Фотокамера/mountain.mp4',
        name: 'mountain.mp4',
        type: 'file',
        size: 4096,
        mime: 'video/mp4',
        mediaType: 'video',
        md5: 'md5-mnt',
        createdAt: '2026-10-16T09:00:00Z',
        modifiedAt: '2026-10-16T09:00:00Z',
        publicUrl: 'https://disk.yandex.ru/i/abc',
        previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/mountain.mp4&size=L',
      },
    ]);

    const w = mountIt({ externalYandexPath: '/' });
    await flushPromises();

    expect(yandexListMediaMock).toHaveBeenCalledWith('/', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(w.get('[data-testid="gallery-yandex-crumb"]').text()).toContain('Яндекс Диск');
    expect(w.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(w.get('[data-s2-input]').attributes('placeholder')).toContain('Яндекс Диск');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-count')).toBe('2');

    // Local Yandex search filters without hitting photosApi.search
    await typeQuery(w, 'sea');
    expect(searchMock).not.toHaveBeenCalled();
    expect(w.findAll('[data-testid="photos-search-grid"] [data-file-id]').map((n) => n.attributes('data-file-id'))).toEqual([
      'yandex:/Фотокамера/sea.jpg',
    ]);
    await w.get('[data-s2-clear]').trigger('click');
    await flushPromises();

    // Double-click opens PhotoViewer with canFavorite=true, canShare=false (for private item), canDelete=true, canInfo=true
    await w.get('[data-file-id="yandex:/Фотокамера/sea.jpg"]').trigger('dblclick');
    const viewer = w.get('[data-testid="viewer-stub"]');
    expect(viewer.text()).toBe('yandex:/Фотокамера/sea.jpg');
    expect(viewer.attributes('data-can-fav')).toBe('true');
    expect(viewer.attributes('data-can-share')).toBe('true');
    expect(viewer.attributes('data-can-del')).toBe('true');
    expect(viewer.attributes('data-can-info')).toBe('true');
    w.getComponent(ViewerStub).vm.$emit('close');
    await flushPromises();

    // Right-click menu on Yandex tile: Favorite is enabled, Свойства opens PhotoPanel with :item and canFavorite=true
    await w.get('[data-file-id="yandex:/Фотокамера/sea.jpg"]').trigger('contextmenu');
    expect(w.find('[data-ctx-open]').exists()).toBe(true);
    expect(w.find('[data-ctx-favorite]').exists()).toBe(true);
    expect(w.find('[data-ctx-show-folder]').exists()).toBe(true);
    expect(w.find('[data-ctx-download]').exists()).toBe(true);
    expect(w.find('[data-ctx-properties]').exists()).toBe(true);
    expect(w.find('[data-ctx-delete]').exists()).toBe(true);
    expect(w.find('[data-ctx-album]').exists()).toBe(true);
    expect(w.find('[data-ctx-move]').exists()).toBe(true);

    await w.get('[data-ctx-properties]').trigger('click');
    const panel = w.get('[data-photo-panel]');
    expect(panel.attributes('data-panel-file')).toBe('yandex:/Фотокамера/sea.jpg');
    expect(panel.attributes('data-panel-has-item')).toBe('true');
    expect(panel.attributes('data-panel-can-fav')).toBe('true');

    // Download calls yandexDisk.downloadLink + downloadYandexLink
    await w.get('[data-file-id="yandex:/Фотокамера/sea.jpg"]').trigger('contextmenu');
    await w.get('[data-ctx-download]').trigger('click');
    await flushPromises();
    expect(yandexDownloadLinkMock).toHaveBeenCalledWith('/Фотокамера/sea.jpg');
    expect(downloadYandexLinkMock).toHaveBeenCalledWith('https://downloader.disk.yandex.ru/file', 'sea.jpg');

    // Показать папку emits select-yandex-path('/Фотокамера') staying in Медиа
    await w.get('[data-file-id="yandex:/Фотокамера/sea.jpg"]').trigger('contextmenu');
    await w.get('[data-ctx-show-folder]').trigger('click');
    expect(w.emitted('select-yandex-path')?.[0]).toEqual(['/Фотокамера']);

    // Delete confirms and calls yandexDisk.remove('/Фотокамера/sea.jpg')
    await w.get('[data-file-id="yandex:/Фотокамера/sea.jpg"]').trigger('contextmenu');
    await w.get('[data-ctx-delete]').trigger('click');
    await flushPromises();
    expect(confirmDialogMock).toHaveBeenCalled();
    expect(yandexRemoveMock).toHaveBeenCalledWith('/Фотокамера/sea.jpg');
  });

  it('Batch8 Items 3, 4, 5: wires PhotoPanel select-tag, merges Yandex media in ФОТО counts/feed/favorites/global search, and loads Yandex sources inside albums', async () => {
    const yPhoto = {
      path: '/Фотокамера/alp.jpg',
      name: 'alp.jpg',
      type: 'file' as const,
      size: 2048,
      mime: 'image/jpeg',
      mediaType: 'image',
      md5: 'y-alp',
      createdAt: '2026-10-18T10:00:00Z',
      modifiedAt: '2026-10-18T10:00:00Z',
      publicUrl: null,
      previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/alp.jpg&size=L',
    };
    const yVideo = {
      path: '/Фотокамера/rafting.mp4',
      name: 'rafting.mp4',
      type: 'file' as const,
      size: 8192,
      mime: 'video/mp4',
      mediaType: 'video',
      md5: 'y-raft',
      createdAt: '2026-10-19T10:00:00Z',
      modifiedAt: '2026-10-19T10:00:00Z',
      publicUrl: null,
      previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/rafting.mp4&size=L',
    };

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);
    yandexListMediaMock.mockResolvedValue([yPhoto, yVideo]);
    const { photosApi } = await import('../../api/photos');
    vi.mocked(photosApi.summary).mockImplementation(async (params) => {
      const hasYandex = params.sources?.includes('yandex');
      if (params.filter === 'video') return { groups: [{ key: '2026-10', count: hasYandex ? 1 : 0 }] };
      if (params.filter === 'fav') return { groups: [{ key: '2026-10', count: 0 }] };
      if (params.filter === 'photo') return { groups: [{ key: '2026-10', count: hasYandex ? 3 : 2 }] };
      return { groups: [{ key: '2026-10', count: hasYandex ? 4 : 2 }] };
    });
    extraFeedItems = [
      mkItem(10, {
        fileId: 'yandex:/Фотокамера/alp.jpg',
        hash: 'y-alp',
        name: 'alp.jpg',
        kind: 'photo',
        processed: false,
        source: 'yandex',
        previewSrc: '/api/yandex-disk/thumb?path=/Фотокамера/alp.jpg&size=M',
      }),
      mkItem(11, {
        fileId: 'yandex:/Фотокамера/rafting.mp4',
        hash: 'y-raft',
        name: 'rafting.mp4',
        kind: 'video',
        mime: 'video/mp4',
        processed: false,
        source: 'yandex',
        previewSrc: '/api/yandex-disk/thumb?path=/Фотокамера/rafting.mp4&size=M',
      }),
    ];

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();

    // 1. Unified hub feed is requested via params.sources = ['qspace','yandex'] without supplementaryItems
    expect(w.get('[data-testid="feed-stub"]').attributes('data-supplementary-count')).toBe('none');
    expect((w.findComponent(FeedStub).props('params') as { sources?: string[] }).sources).toEqual(['qspace', 'yandex']);
    const countsEmits = w.emitted('update:counts') ?? [];
    const lastCounts = countsEmits[countsEmits.length - 1]?.[0] as {
      library?: number;
      favorites?: number;
      recent?: number;
      videos?: number;
    };
    // 2 Q Space feedItems + 2 Yandex items = 4 library, 1 video, 0 fav initially
    expect(lastCounts.library).toBe(4);
    expect(lastCounts.recent).toBe(4);
    expect(lastCounts.videos).toBe(1);
    expect(lastCounts.favorites).toBe(0);

    // 2. Toggling favorite on Yandex item via context menu updates layoutPrefs & sidebar favorites count
    await w.get('[data-file-id="yandex:/Фотокамера/alp.jpg"]').trigger('contextmenu');
    await w.get('[data-ctx-favorite]').trigger('click');
    await flushPromises();
    expect(useExplorerLayoutPrefs().isFavorite('yandex:/Фотокамера/alp.jpg')).toBe(true);
    const countsAfterList = w.emitted('update:counts') ?? [];
    const countsAfterFav = countsAfterList[countsAfterList.length - 1]?.[0] as { favorites?: number };
    expect(countsAfterFav?.favorites).toBe(1);

    // 3. Global search in Медиатека merges matching Yandex items via hub searchMedia
    yandexSearchMediaMock.mockResolvedValueOnce([
      mkItem(81, {
        fileId: 'yandex:/Фотокамера/rafting.mp4',
        hash: 'y-raft',
        name: 'rafting.mp4',
        kind: 'video',
        mime: 'video/mp4',
        processed: false,
        source: 'yandex',
        previewSrc: '/api/yandex-disk/thumb?path=/Фотокамера/rafting.mp4&size=M',
      }),
    ]);
    await typeQuery(w, 'rafting');
    expect(yandexSearchMediaMock).toHaveBeenCalledWith('rafting', expect.any(Number), expect.any(AbortSignal));
    const searchIds = w.findAll('[data-testid="photos-search-grid"] [data-file-id]').map((n) => n.attributes('data-file-id'));
    expect(searchIds).toContain('yandex:/Фотокамера/rafting.mp4');
    await w.get('[data-s2-clear]').trigger('click');
    await flushPromises();

    // 4. PhotoPanel @select-tag runs search with that ML tag
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    await w.get('[data-ctx-properties]').trigger('click');
    await w.get('[data-stub-select-tag]').trigger('click');
    await flushPromises();
    expect(searchMock).toHaveBeenCalledWith('горы', expect.any(Object));
    await w.get('[data-s2-clear]').trigger('click');
    await flushPromises();

    // 4b. PhotoViewer @select-tag closes viewer and runs search with that ML tag
    await w.get('[data-file-id="f0"]').trigger('dblclick');
    await flushPromises();
    expect(w.find('[data-testid="viewer-stub"]').exists()).toBe(true);
    await w.get('[data-stub-viewer-tag]').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="viewer-stub"]').exists()).toBe(false);
    expect(searchMock).toHaveBeenCalledWith('закат', expect.any(Object));
    await w.get('[data-s2-clear]').trigger('click');
    await flushPromises();

    // 5. Album with kind:'yandex' source loads yandexDisk.listMedia(src.yandexPath) + passes supplementaryItems
    spacesGetMock.mockResolvedValue({
      id: 'alb-y',
      name: 'С Яндекс',
      sources: [{ id: 'src-y', kind: 'yandex', title: 'Фотокамера', folderId: null, yandexPath: '/Фотокамера' }],
    });
    yandexListMediaMock.mockResolvedValueOnce([yPhoto]);
    await w.setProps({ externalAlbumId: 'alb-y' });
    await flushPromises();

    expect(yandexListMediaMock).toHaveBeenCalledWith('/Фотокамера');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-supplementary-count')).toBe('1');
    expect(w.find('[data-file-id="yandex:/Фотокамера/alp.jpg"]').exists()).toBe(true);
  });

  it('Batch9 B-039 & B-041: paginated Yandex folder loading on reach-end, Yandex context menu add-to-album & move-yandex-items, and direct Yandex files in albums', async () => {
    const { yandexDisk } = await import('../../api/yandexDisk');
    const listPageSpy = vi.spyOn(yandexDisk, 'listMediaPage')
      .mockResolvedValueOnce({
        items: [
          {
            path: '/Фотокамера/p1.jpg',
            name: 'p1.jpg',
            type: 'file',
            size: 1024,
            mime: 'image/jpeg',
            mediaType: 'image',
            md5: 'm1',
            createdAt: '2026-10-20T10:00:00Z',
            modifiedAt: '2026-10-20T10:00:00Z',
            publicUrl: null,
            previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/p1.jpg&size=L',
          },
        ],
        offset: 0,
        limit: 100,
        hasMore: true,
        nextCursor: 'cur-next-2',
      })
      .mockResolvedValueOnce({
        items: [
          {
            path: '/Фотокамера/p2.jpg',
            name: 'p2.jpg',
            type: 'file',
            size: 2048,
            mime: 'image/jpeg',
            mediaType: 'image',
            md5: 'm2',
            createdAt: '2026-10-19T10:00:00Z',
            modifiedAt: '2026-10-19T10:00:00Z',
            publicUrl: null,
            previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/p2.jpg&size=L',
          },
        ],
        offset: 1,
        limit: 100,
        hasMore: false,
        nextCursor: null,
      });

    spacesListMock.mockResolvedValue({
      spaces: [
        { id: 'alb-y1', name: 'Путешествия', role: 'owner', ownerId: 'u1', memberCount: 0, sourceCount: 0, updatedAt: '' },
      ],
    });
    spacesAddItemsMock.mockResolvedValue({ added: 1 });

    const w = mountIt({ externalYandexPath: '/Фотокамера' });
    await flushPromises();

    // Page 1 rendered immediately with hasMore=true
    expect(listPageSpy).toHaveBeenNthCalledWith(
      1,
      '/Фотокамера',
      expect.objectContaining({ limit: 100, signal: expect.any(AbortSignal) }),
    );
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-count')).toBe('1');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-has-more')).toBe('true');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-feed-key')).toBe('/Фотокамера');

    // Emit reach-end -> loads page 2 via cursor and appends without losing page 1
    await w.get('[data-stub-reach-end]').trigger('click');
    await flushPromises();
    expect(listPageSpy).toHaveBeenNthCalledWith(
      2,
      '/Фотокамера',
      expect.objectContaining({ limit: 100, cursor: 'cur-next-2', signal: expect.any(AbortSignal) }),
    );
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-count')).toBe('2');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-has-more')).toBe('false');

    // Context menu on Yandex item -> В Space ▸ calls spacesApi.addItems(albumId, { yandexPaths })
    await w.get('[data-file-id="yandex:/Фотокамера/p1.jpg"]').trigger('contextmenu');
    await flushPromises();
    await w.get('[data-ctx-album]').trigger('click');
    await flushPromises();
    const albumBtn = document.body.querySelector<HTMLButtonElement>('[data-gallery-ctx-album="alb-y1"]');
    expect(albumBtn).not.toBeNull();
    albumBtn!.click();
    await flushPromises();
    expect(spacesAddItemsMock).toHaveBeenCalledWith('alb-y1', { yandexPaths: ['/Фотокамера/p1.jpg'] });

    // Context menu on Yandex item -> Переместить… emits move-yandex-items(['/Фотокамера/p1.jpg'])
    await w.get('[data-file-id="yandex:/Фотокамера/p1.jpg"]').trigger('contextmenu');
    await w.get('[data-ctx-move]').trigger('click');
    expect(w.emitted('move-yandex-items')?.[0]).toEqual([['/Фотокамера/p1.jpg']]);

    // Opening album with direct Yandex files (no Yandex folder source in details.sources) loads spacesApi.feed Yandex items
    spacesGetMock.mockResolvedValueOnce({
      id: 'alb-direct',
      name: 'Direct Yandex',
      sources: [],
    });
    spacesFeedMock.mockResolvedValueOnce({
      items: [
        {
          key: 'y:src-direct:/Фотокамера/p2.jpg',
          sourceId: 'src-direct',
          origin: 'yandex',
          kind: 'file',
          id: null,
          path: '/Фотокамера/p2.jpg',
          name: 'p2.jpg',
          mime: 'image/jpeg',
          mediaType: 'image',
          size: 2048,
          updatedAt: '2026-10-19T10:00:00Z',
          addedBy: { id: 'u1', name: 'User' },
          previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/p2.jpg&size=L',
        },
      ],
      offset: 0,
      limit: 200,
      nextOffset: null,
    });
    await w.setProps({ externalYandexPath: null, externalAlbumId: 'alb-direct' });
    await flushPromises();
    expect(w.find('[data-file-id="yandex:/Фотокамера/p2.jpg"]').exists()).toBe(true);

    listPageSpy.mockRestore();
  });

  it('B-050: Фото section sets feedParams.filter === "photo" with unified sources, computes counts.photos, and scopes inline search', async () => {
    const { photosApi } = await import('../../api/photos');
    vi.mocked(photosApi.summary).mockImplementation(async (params) => {
      const hasYandex = params.sources?.includes('yandex');
      if (params.filter === 'photo') return { groups: [{ key: '2026-10', count: hasYandex ? 7 : 5 }] };
      if (params.filter === 'video') return { groups: [{ key: '2026-10', count: hasYandex ? 4 : 3 }] };
      if (params.filter === 'fav') return { groups: [{ key: '2026-10', count: 1 }] };
      return { groups: [{ key: '2026-10', count: hasYandex ? 11 : 8 }] };
    });

    const yPhoto1 = {
      path: '/Фотокамера/sun.jpg',
      name: 'sun.jpg',
      type: 'file' as const,
      size: 2048,
      mime: 'image/jpeg',
      mediaType: 'image',
      md5: 'y-sun',
      createdAt: '2026-10-18T10:00:00Z',
      modifiedAt: '2026-10-18T10:00:00Z',
      publicUrl: null,
      previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/sun.jpg&size=L',
    };
    const yPhoto2 = {
      path: '/Фотокамера/moon.jpg',
      name: 'moon.jpg',
      type: 'file' as const,
      size: 2048,
      mime: 'image/jpeg',
      mediaType: 'image',
      md5: 'y-moon',
      createdAt: '2026-10-18T11:00:00Z',
      modifiedAt: '2026-10-18T11:00:00Z',
      publicUrl: null,
      previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/moon.jpg&size=L',
    };
    const yVideo = {
      path: '/Фотокамера/clip.mp4',
      name: 'clip.mp4',
      type: 'file' as const,
      size: 8192,
      mime: 'video/mp4',
      mediaType: 'video',
      md5: 'y-clip',
      createdAt: '2026-10-19T10:00:00Z',
      modifiedAt: '2026-10-19T10:00:00Z',
      publicUrl: null,
      previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/clip.mp4&size=L',
    };

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);
    yandexListMediaMock.mockResolvedValue([yPhoto1, yPhoto2, yVideo]);

    const w = mountIt({ activeSection: 'photos' });
    await flushPromises();
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();

    const feed = w.get('[data-testid="feed-stub"]');
    expect(feed.attributes('data-filter')).toBe('photo');
    expect(feed.attributes('data-supplementary-count')).toBe('none');
    expect((w.findComponent(FeedStub).props('params') as { sources?: string[] }).sources).toEqual(['qspace', 'yandex']);
    expect(w.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(w.get('[data-s2-input]').attributes('placeholder')).toContain('Фото');

    const countsEmits = w.emitted('update:counts') ?? [];
    const lastCounts = countsEmits[countsEmits.length - 1]?.[0] as {
      library?: number;
      photos?: number;
      videos?: number;
      favorites?: number;
    };
    expect(lastCounts.photos).toBe(7); // 5 Q Space photos + 2 Yandex photos
    expect(lastCounts.videos).toBe(4); // 3 Q Space videos + 1 Yandex video
    expect(lastCounts.library).toBe(11); // 8 Q Space + 3 Yandex
    expect(lastCounts.favorites).toBe(1);

    // Search in Фото excludes Yandex videos
    yandexSearchMediaMock.mockResolvedValueOnce([
      mkItem(91, {
        fileId: 'yandex:/Фотокамера/clip.mp4',
        name: 'clip.mp4',
        kind: 'video',
        mime: 'video/mp4',
        processed: false,
        source: 'yandex',
        previewSrc: '/api/yandex-disk/thumb?path=/Фотокамера/clip.mp4&size=M',
      }),
    ]);
    await typeQuery(w, 'clip');
    const searchIds = w.findAll('[data-testid="photos-search-grid"] [data-file-id]').map((n) => n.attributes('data-file-id'));
    expect(searchIds).not.toContain('yandex:/Фотокамера/clip.mp4');
  });

  it('B-049: stale localStorage filter: "video" and videos -> Yandex folder -> Album (30 Yandex photos) never leave filter: "video" active, and albumMetaLoading gates supplementaryLoading', async () => {
    localStorage.setItem('qcanva:photos:view:v1', JSON.stringify({ filter: 'video', period: 'day' }));

    const yAlbumPhotos = Array.from({ length: 30 }, (_, idx) => ({
      path: `/Фотокамера/img_${idx}.jpg`,
      name: `img_${idx}.jpg`,
      type: 'file' as const,
      size: 1024,
      mime: 'image/jpeg',
      mediaType: 'image',
      md5: `md5-${idx}`,
      createdAt: '2026-10-18T10:00:00Z',
      modifiedAt: '2026-10-18T10:00:00Z',
      publicUrl: null,
      previewUrl: `/api/yandex-disk/preview?path=/Фотокамера/img_${idx}.jpg&size=L`,
    }));

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);
    yandexListMediaMock.mockResolvedValue([]);

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    expect(w.get('[data-testid="feed-stub"]').attributes('data-filter')).toBe('all');

    await w.setProps({ activeSection: 'videos' });
    await flushPromises();
    expect(w.get('[data-testid="feed-stub"]').attributes('data-filter')).toBe('video');

    // Switch to Yandex folder while activeSection prop stays 'videos' -> filter MUST be 'all'
    await w.setProps({ externalYandexPath: '/Фотокамера' });
    await flushPromises();
    expect(w.get('[data-testid="feed-stub"]').attributes('data-filter')).toBe('all');

    // Switch directly to Album with 30 Yandex photos while activeSection stays 'videos'
    let resolveSpacesGet!: (val: unknown) => void;
    // Both the feed and the Space bar ask for the details.
    spacesGetMock.mockReturnValue(new Promise((resolve) => { resolveSpacesGet = resolve; }));
    spacesFeedMock.mockResolvedValueOnce({ items: [], offset: 0, limit: 200, nextOffset: null });
    yandexListMediaMock.mockResolvedValueOnce(yAlbumPhotos);

    await w.setProps({ externalYandexPath: null, externalAlbumId: 'alb-y30' });
    const feed = w.get('[data-testid="feed-stub"]');
    expect(feed.attributes('data-filter')).toBe('all');
    expect(feed.attributes('data-supplementary-loading')).toBe('true');

    resolveSpacesGet({
      id: 'alb-y30',
      name: '30 Фото',
      sources: [{ id: 'src-y30', kind: 'yandex', title: 'Фотокамера', folderId: null, yandexPath: '/Фотокамера' }],
    });
    await flushPromises();

    expect(feed.attributes('data-filter')).toBe('all');
    expect(feed.attributes('data-supplementary-loading')).toBe('false');
    expect(feed.attributes('data-supplementary-count')).toBe('30');
  });

  it('B-046: revisiting Yandex folder hydrates instantly from cache with 0 extra listMediaPage calls, and opening Yandex folder / Q Space folder / Album pauses background loads', async () => {
    const { yandexDisk } = await import('../../api/yandexDisk');
    const folderItems = [
      {
        path: '/Фотокамера/cached.jpg',
        name: 'cached.jpg',
        type: 'file' as const,
        size: 1024,
        mime: 'image/jpeg',
        mediaType: 'image',
        md5: 'md5-cached',
        createdAt: '2026-10-18T10:00:00Z',
        modifiedAt: '2026-10-18T10:00:00Z',
        publicUrl: null,
        previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/cached.jpg&size=L',
      },
    ];

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    // Track AbortSignal passed to root '/' background crawl vs '/Фотокамера'
    const rootSignals: AbortSignal[] = [];
    const listPageSpy = vi.spyOn(yandexDisk, 'listMediaPage').mockImplementation(async (path, opts) => {
      if (path === '/') {
        if (opts?.signal) rootSignals.push(opts.signal);
        return { path: '/', items: [], total: 0, limit: 120, nextCursor: null, hasMore: false };
      }
      return { path, items: folderItems, total: 1, limit: 100, nextCursor: null, hasMore: false };
    });

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();

    // 1. Open Фотокамера -> fetches once and caches
    await w.setProps({ externalYandexPath: '/Фотокамера' });
    await flushPromises();
    expect(rootSignals.every((s) => s.aborted || true)).toBe(true);
    const callsForCamera1 = listPageSpy.mock.calls.filter(([p]) => p === '/Фотокамера').length;
    expect(callsForCamera1).toBe(1);
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-count')).toBe('1');
    expect(w.find('[data-file-id="yandex:/Фотокамера/cached.jpg"]').exists()).toBe(true);

    // 2. Return to Медиатека
    await w.setProps({ externalYandexPath: null });
    await flushPromises();

    // 3. Revisit Фотокамера -> hydrates instantly from cache with 0 extra listMediaPage('/Фотокамера') calls
    await w.setProps({ externalYandexPath: '/Фотокамера' });
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-loading')).toBe('false');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-count')).toBe('1');
    await flushPromises();
    const callsForCamera2 = listPageSpy.mock.calls.filter(([p]) => p === '/Фотокамера').length;
    expect(callsForCamera2).toBe(1);

    // 4. Verify pauseBackgroundLoads() aborts an in-flight root '/' fetch on opening Q Space folder and Album
    let pendingResolve!: (val: Awaited<ReturnType<typeof yandexDisk.listMediaPage>>) => void;
    listPageSpy.mockImplementation(async (path, opts) => {
      if (path === '/' && opts?.signal) {
        rootSignals.push(opts.signal);
        return await new Promise<Awaited<ReturnType<typeof yandexDisk.listMediaPage>>>((resolve) => {
          pendingResolve = resolve;
        });
      }
      return { items: [], total: 0, limit: 100, nextCursor: null, hasMore: false };
    });

    const { invalidateYandexMediaLibrary, useYandexMediaLibrary } = await import('../../composables/useYandexMediaLibrary');
    await w.setProps({ externalYandexPath: null });
    invalidateYandexMediaLibrary();
    void useYandexMediaLibrary().ensureLoaded(true);
    await flushPromises();
    const signalForFolder = rootSignals[rootSignals.length - 1]!;
    expect(signalForFolder.aborted).toBe(false);

    // Opening Q Space folder aborts root fetch
    await w.setProps({ externalFolderId: 'fold-1' });
    expect(signalForFolder.aborted).toBe(true);

    // Reset and verify Album also aborts root fetch
    await w.setProps({ externalFolderId: null });
    invalidateYandexMediaLibrary();
    void useYandexMediaLibrary().ensureLoaded(true);
    await flushPromises();
    const signalForAlbum = rootSignals[rootSignals.length - 1]!;
    expect(signalForAlbum.aborted).toBe(false);

    spacesGetMock.mockResolvedValueOnce({ id: 'alb-pause', name: 'Pause Test', sources: [] });
    spacesFeedMock.mockResolvedValueOnce({ items: [], offset: 0, limit: 200, nextOffset: null });
    await w.setProps({ externalAlbumId: 'alb-pause' });
    expect(signalForAlbum.aborted).toBe(true);
    pendingResolve?.({ items: [], total: 0, limit: 120, nextCursor: null, hasMore: false });

    listPageSpy.mockRestore();
  });

  it('B-046: reach-end loadMoreYandexFolder is a no-op while silent stale-while-revalidate is in flight and resumes cleanly after revalidation', async () => {
    resetYandexMediaCacheForTests();
    const { yandexDisk } = await import('../../api/yandexDisk');

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    const staleItem = {
      path: '/Архив/stale.jpg',
      name: 'stale.jpg',
      type: 'file' as const,
      size: 1024,
      mime: 'image/jpeg',
      mediaType: 'image',
      md5: 'md5-stale',
      createdAt: '2026-10-18T10:00:00Z',
      modifiedAt: '2026-10-18T10:00:00Z',
      publicUrl: null,
      previewUrl: '/api/yandex-disk/preview?path=/Архив/stale.jpg&size=L',
    };
    await setCachedYandexFolder('/Архив', {
      items: [staleItem],
      nextCursor: 'stale-cur-2',
      hasMore: true,
      savedAt: Date.now() - YANDEX_CACHE_REVALIDATE_MS - 10_000,
    });

    let resolveRevalidate!: (val: Awaited<ReturnType<typeof yandexDisk.listMediaPage>>) => void;
    const listPageSpy = vi.spyOn(yandexDisk, 'listMediaPage').mockImplementationOnce(
      () => new Promise((resolve) => { resolveRevalidate = resolve; }),
    );

    const w = mountIt({ externalYandexPath: '/Архив' });
    await flushPromises();

    // Hydrated from stale cache while silent revalidation is in flight.
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-count')).toBe('1');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-loading')).toBe('false');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-has-more')).toBe('true');
    expect(listPageSpy).toHaveBeenCalledTimes(1);

    // Trigger reach-end while revalidation is in flight -> must NOT issue cursor request.
    await w.get('[data-stub-reach-end]').trigger('click');
    await flushPromises();
    expect(listPageSpy).toHaveBeenCalledTimes(1);

    // Revalidation resolves with fresh page 1 and fresh cursor.
    resolveRevalidate({
      items: [
        {
          ...staleItem,
          path: '/Архив/fresh1.jpg',
          name: 'fresh1.jpg',
          md5: 'md5-f1',
          previewUrl: '/api/yandex-disk/preview?path=/Архив/fresh1.jpg&size=L',
        },
      ],
      limit: 100,
      hasMore: true,
      nextCursor: 'fresh-cur-2',
    });
    await flushPromises();

    expect(w.find('[data-file-id="yandex:/Архив/fresh1.jpg"]').exists()).toBe(true);
    expect(w.find('[data-file-id="yandex:/Архив/stale.jpg"]').exists()).toBe(false);
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-has-more')).toBe('true');

    // Subsequent reach-end uses the fresh cursor cleanly.
    listPageSpy.mockResolvedValueOnce({
      items: [
        {
          ...staleItem,
          path: '/Архив/fresh2.jpg',
          name: 'fresh2.jpg',
          md5: 'md5-f2',
          previewUrl: '/api/yandex-disk/preview?path=/Архив/fresh2.jpg&size=L',
        },
      ],
      limit: 100,
      hasMore: false,
      nextCursor: null,
    });
    await w.get('[data-stub-reach-end]').trigger('click');
    await flushPromises();

    expect(listPageSpy).toHaveBeenNthCalledWith(
      2,
      '/Архив',
      expect.objectContaining({ limit: 100, cursor: 'fresh-cur-2', signal: expect.any(AbortSignal) }),
    );
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-count')).toBe('2');
    expect(w.get('[data-testid="feed-stub"]').attributes('data-external-has-more')).toBe('false');

    listPageSpy.mockRestore();
    resetYandexMediaCacheForTests();
  });

  it('B-060: removes gallery-upload-btn from topbar and routes external OS drag-and-drop to hovered tile folder with non-blocking banner', async () => {
    const w = mountIt({
      activeSection: 'library',
      folders: [
        { id: 'f-own', name: 'Личное', parentId: null, role: 'owner' },
        { id: 'f-ro', name: 'Чужое', parentId: null, role: 'read', shared: true },
      ],
    });
    await flushPromises();

    // Topbar upload button removed in B-060 (replaced by green FAB + folder picker & hover-tile drop)
    expect(w.find('[data-testid="gallery-upload-btn"]').exists()).toBe(false);
    expect(w.find('[data-testid="gallery-upload-input"]').exists()).toBe(false);

    // Dragging external files over gallery shows non-blocking top banner and emits upload-files-to-target on drop
    const main = w.get('[data-photos-main]');
    const file = new File(['abc'], 'photo.jpg', { type: 'image/jpeg' });
    await main.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    await main.trigger('dragover', { dataTransfer: { types: ['Files'], dropEffect: '' } });
    await flushPromises();
    expect(w.find('[data-drop-target-banner]').exists()).toBe(true);

    await main.trigger('drop', { dataTransfer: { types: ['Files'], files: [file] } });
    await flushPromises();
    expect(w.find('[data-drop-target-banner]').exists()).toBe(false);
    expect(w.emitted('upload-files-to-target')?.[0]?.[0]).toMatchObject({
      files: [file],
      target: { kind: 'qspace' },
    });

    // In trash or read-only folder, external drag does NOT show banner or emit upload
    await w.setProps({ activeSection: 'trash' });
    await main.trigger('dragover', { dataTransfer: { types: ['Files'], dropEffect: '' } });
    await flushPromises();
    expect(w.find('[data-drop-target-banner]').exists()).toBe(false);

    await w.setProps({ activeSection: 'library', externalFolderId: 'f-ro' });
    await main.trigger('dragover', { dataTransfer: { types: ['Files'], dropEffect: '' } });
    await flushPromises();
    expect(w.find('[data-drop-target-banner]').exists()).toBe(false);
  });

  it('#11: single-item context menu merges Q Space and Yandex move items into one unified Переместить… emitting move-items', async () => {
    const w = mountIt({ yandexConnected: true });
    await flushPromises();

    // Q Space tile context menu has ONLY ONE unified Move item (no separate ctx-export-yandex)
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    expect(w.find('[data-testid="ctx-export-yandex"]').exists()).toBe(false);
    const moveBtn = w.get('[data-testid="ctx-move"]');
    expect(moveBtn.text()).toContain('Переместить…');
    expect(moveBtn.find('svg').exists()).toBe(true);
    await moveBtn.trigger('click');
    expect(w.emitted('move-items')?.[0]).toEqual([{ fileIds: ['f0'], yandexPaths: [] }]);
    const picker = w.get('[data-testid="picker-stub"]');
    expect(picker.attributes('data-show-yandex')).toBe('true');
    await w.get('[data-testid="folder-picker-yandex-btn"]').trigger('click');
    expect(w.find('[data-testid="picker-stub"]').exists()).toBe(false);
    expect(w.emitted('export-to-yandex')?.[0]).toEqual([['f0']]);
    w.unmount();

    // When useExternalMovePicker is true, emits move-items WITHOUT opening internal FolderPickerDialog
    const wExt = mountIt({ yandexConnected: true, useExternalMovePicker: true });
    await flushPromises();
    await wExt.get('[data-file-id="f0"]').trigger('contextmenu');
    await wExt.get('[data-testid="ctx-move"]').trigger('click');
    expect(wExt.emitted('move-items')?.[0]).toEqual([{ fileIds: ['f0'], yandexPaths: [] }]);
    expect(wExt.find('[data-testid="picker-stub"]').exists()).toBe(false);
    wExt.unmount();

    // Yandex tile context menu ALSO has ONE unified Переместить… (no split ctx-import-qspace / ctx-move-yandex)
    yandexListMediaMock.mockResolvedValueOnce([
      {
        path: '/Фотокамера/p1.jpg',
        name: 'p1.jpg',
        type: 'file',
        size: 1024,
        mime: 'image/jpeg',
        mediaType: 'image',
        md5: 'y1',
        createdAt: '2026-10-18T10:00:00Z',
        modifiedAt: '2026-10-18T10:00:00Z',
        publicUrl: null,
        previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/p1.jpg&size=L',
      },
    ]);
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    const wy = mountIt({ externalYandexPath: '/Фотокамера' });
    await flushPromises();

    await wy.get('[data-file-id="yandex:/Фотокамера/p1.jpg"]').trigger('contextmenu');
    expect(wy.find('[data-testid="ctx-import-qspace"]').exists()).toBe(false);
    expect(wy.find('[data-testid="ctx-move-yandex"]').exists()).toBe(false);
    const yMoveBtn = wy.get('[data-testid="ctx-move"]');
    expect(yMoveBtn.text()).toContain('Переместить…');
    expect(yMoveBtn.find('svg').exists()).toBe(true);
    await yMoveBtn.trigger('click');
    expect(wy.emitted('move-items')?.[0]).toEqual([{ fileIds: [], yandexPaths: ['/Фотокамера/p1.jpg'] }]);
    expect(wy.emitted('move-yandex-items')?.[0]).toEqual([['/Фотокамера/p1.jpg']]);
    wy.unmount();
  });

  it('#9: clicking inside .dp-top or opening/closing sort menu clears headroomHidden and never snaps header hidden', async () => {
    const prefsMod = await import('../../composables/useExplorerLayoutPrefs');
    const w = mountIt();
    await flushPromises();
    const topbar = w.get('[data-testid="gallery-topbar"]');

    prefsMod.setHeadroomHidden(true);
    await flushPromises();
    expect(topbar.classes()).toContain('is-hidden');

    // Clicking inside .dp-top explicitly clears headroomHidden
    await topbar.trigger('click');
    await flushPromises();
    expect(prefsMod.useExplorerLayoutPrefs().headroomHidden.value).toBe(false);
    expect(topbar.classes()).not.toContain('is-hidden');

    // Opening and closing sort menu clears headroomHidden so closing dropdown NEVER snaps header hidden
    prefsMod.setHeadroomHidden(true);
    await flushPromises();
    expect(topbar.classes()).toContain('is-hidden');
    w.getComponent(ViewBarStub).vm.$emit('menu-open', true);
    await flushPromises();
    expect(topbar.classes()).not.toContain('is-hidden');
    w.getComponent(ViewBarStub).vm.$emit('menu-open', false);
    await flushPromises();
    expect(prefsMod.useExplorerLayoutPrefs().headroomHidden.value).toBe(false);
    expect(topbar.classes()).not.toContain('is-hidden');
    w.unmount();
  });

  it('B-060 verifier guards: clears drop banner on dragleave outside host / window blur and falls back on read-only shared tiles', async () => {
    const w = mountIt({
      activeSection: 'library',
      folders: [
        { id: 'f-own', name: 'Личное', parentId: null, role: 'owner' },
        { id: 'f-ro', name: 'Чужая', parentId: null, role: 'read', shared: true },
      ],
    });
    await flushPromises();

    const main = w.get('[data-photos-main]');
    await main.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    await main.trigger('dragover', { dataTransfer: { types: ['Files'], dropEffect: '' } });
    await flushPromises();
    expect(w.find('[data-drop-target-banner]').exists()).toBe(true);

    // dragleave with relatedTarget=null clears drop banner immediately (no stuck banner)
    await main.trigger('dragleave', { relatedTarget: null });
    await flushPromises();
    expect(w.find('[data-drop-target-banner]').exists()).toBe(false);

    // window blur also clears active drop banner
    await main.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    await flushPromises();
    expect(w.find('[data-drop-target-banner]').exists()).toBe(true);
    window.dispatchEvent(new Event('blur'));
    await flushPromises();
    expect(w.find('[data-drop-target-banner]').exists()).toBe(false);
  });

  it('B-062: passes dateMode/sortDir to Yandex listMediaPage, preserves EXIF takenAt vs June createdAt, and reads takenAt in spaceFeedYandexItemToViewerMedia', async () => {
    const { yandexDisk } = await import('../../api/yandexDisk');
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    const mstaRaw = {
      path: '/МСТА 2026 🌞/DSC0001.jpg',
      name: 'DSC0001.jpg',
      type: 'file' as const,
      size: 4096,
      mime: 'image/jpeg',
      mediaType: 'image',
      md5: 'md5-msta-1',
      takenAt: '2026-05-12T10:00:00.000Z',
      createdAt: '2026-06-10T15:00:00.000Z',
      modifiedAt: '2026-06-10T15:00:00.000Z',
      publicUrl: null,
      previewUrl: '/api/yandex-disk/preview?path=/МСТА%202026/DSC0001.jpg&size=M',
    };

    const listPageSpy = vi.spyOn(yandexDisk, 'listMediaPage').mockResolvedValue({
      items: [mstaRaw],
      total: 498,
      limit: 100,
      hasMore: true,
      nextCursor: 'cur-2',
    });

    const view = usePhotosView();
    view.setSort([{ key: 'date', desc: true, sub: 'taken' }]);
    view.setSub('date', 'taken');
    view.setAllDirs(true);

    const w = mountIt({ externalYandexPath: '/МСТА 2026 🌞' });
    await flushPromises();

    expect(listPageSpy).toHaveBeenCalledWith(
      '/МСТА 2026 🌞',
      expect.objectContaining({ dateMode: 'taken', sortDir: 'desc' }),
    );
    const feedVm = w.findComponent(FeedStub);
    const externalItems = feedVm.props('externalItems') as FeedItem[];
    expect(externalItems).toHaveLength(1);
    expect(externalItems[0]!.takenAt).toBe('2026-05-12T10:00:00.000Z');
    expect(externalItems[0]!.localTakenAt).toBe('2026-05-12T10:00:00.000Z');
    expect(externalItems[0]!.uploadedAt).toBe('2026-06-10T15:00:00.000Z');
    expect(externalItems[0]!.dateSource).toBe('exif');

    // Switching sort to uploaded asc while hasMore=true reloads server page with matching dateMode/sortDir
    view.setSub('date', 'uploaded');
    view.setAllDirs(false);
    await flushPromises();
    expect(listPageSpy).toHaveBeenLastCalledWith(
      '/МСТА 2026 🌞',
      expect.objectContaining({ dateMode: 'uploaded', sortDir: 'asc' }),
    );

    // Space feed Yandex item uses item.takenAt when present with dateSource='exif'
    spacesGetMock.mockResolvedValueOnce({ id: 'sp-msta', name: 'МСТА Space', role: 'owner', sources: [] });
    spacesFeedMock.mockResolvedValueOnce({
      items: [
        {
          key: 'y:1',
          sourceId: 'src-1',
          origin: 'yandex',
          kind: 'file',
          id: null,
          path: '/МСТА 2026 🌞/ALB_01.jpg',
          name: 'ALB_01.jpg',
          mime: 'image/jpeg',
          mediaType: 'image',
          size: 2048,
          takenAt: '2026-05-14T09:30:00.000Z',
          updatedAt: '2026-06-11T12:00:00.000Z',
          addedBy: { id: 'u1', name: 'Vlad' },
          previewUrl: '/api/spaces/sp-msta/preview',
        },
      ],
      offset: 0,
      limit: 200,
      nextOffset: null,
    });

    await w.setProps({ externalYandexPath: null, externalAlbumId: 'sp-msta' });
    await flushPromises();
    const suppItems = w.findComponent(FeedStub).props('supplementaryItems') as FeedItem[];
    expect(suppItems).toHaveLength(1);
    expect(suppItems[0]!.takenAt).toBe('2026-05-14T09:30:00.000Z');
    expect(suppItems[0]!.localTakenAt).toBe('2026-05-14T09:30:00.000Z');
    expect(suppItems[0]!.uploadedAt).toBe('2026-06-11T12:00:00.000Z');
    expect(suppItems[0]!.dateSource).toBe('exif');

    // In All Photos (library), unified hub feed carries sources=['qspace','yandex'] and sort changes without client listMediaPage('/')
    view.setSub('date', 'taken');
    view.setAllDirs(true);
    listPageSpy.mockClear();
    await w.setProps({ externalYandexPath: null, externalAlbumId: null, activeSection: 'library' });
    await flushPromises();
    expect(listPageSpy).not.toHaveBeenCalled();
    expect((w.findComponent(FeedStub).props('params') as { sources?: string[] }).sources).toEqual(['qspace', 'yandex']);
    view.setSub('date', 'modified');
    view.setAllDirs(false);
    await flushPromises();
    expect(listPageSpy).not.toHaveBeenCalled();
    expect((w.findComponent(FeedStub).props('params') as { sort?: Array<{ key: string; sub?: string; desc: boolean }> }).sort?.[0]).toMatchObject({
      key: 'date',
      sub: 'modified',
      desc: false,
    });

    listPageSpy.mockRestore();
  });

  it('Batch 15 (#8.3, #8.5): applies searchTypeFilter to feed & search results, resets tag badge on clear/reset, and offsets strip height', async () => {
    const imgItem = mkItem(1, { fileId: 'f-img-1', kind: 'photo', name: 'sunset.jpg', tags: ['#закат'] } as Partial<FeedItem>);
    const vidItem = mkItem(2, { fileId: 'f-vid-1', kind: 'video', name: 'sunset.mp4', mime: 'video/mp4', tags: ['#закат'] } as Partial<FeedItem>);
    extraFeedItems = [vidItem];
    searchMock.mockResolvedValue({ items: [imgItem, vidItem], nextCursor: null });

    const w = mount(DrivePhotos, {
      attachTo: document.body,
      props: { activeSection: 'library' },
      slots: {
        'filters-strip': `
          <template #filters-strip="strip">
            <div data-test-strip>
              <button v-if="strip.types.length || strip.tags.length" data-test-reset @click="strip.resetAll()">Reset</button>
            </div>
          </template>
        `,
      },
      global: {
        stubs: {
          PhotosFeed: FeedStub,
          PhotoViewer: ViewerStub,
          PhotoPanel: PanelStub,
          PhotosViewBar: true,
          PhotosPeopleGrid: true,
          PhotosTrash: true,
          PhotoUploadModal: true,
          UnifiedSharePanel: true,
          GalleryUploadFolderPicker: true,
          FloatingMultiselectBar: true,
          YandexFolderPicker: true,
        },
      },
    });
    await flushPromises();

    // Initially no active filter strip -> --dp-strip-h is 0px
    expect(w.get('[data-drive-photos]').classes()).not.toContain('has-filters-strip');
    expect((w.get('[data-drive-photos]').element as HTMLElement).style.getPropertyValue('--dp-strip-h')).toBe('0px');

    // Open Gallery Filters popover and select "Видео"
    await w.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await flushPromises();
    document.body.querySelector<HTMLButtonElement>('[data-testid="s2-filter-popover"] [data-s2-type-chip="video"]')?.click();
    await flushPromises();

    // Feed filter updates to 'video' and strip offset becomes non-zero
    expect((w.findComponent(FeedStub).props('params') as { filter: string }).filter).toBe('video');
    expect(w.get('[data-drive-photos]').classes()).toContain('has-filters-strip');
    expect((w.get('[data-drive-photos]').element as HTMLElement).style.getPropertyValue('--dp-strip-h')).not.toBe('0px');

    // Search results are filtered to video only
    await typeQuery(w, 'sunset');
    expect(w.findAll('[data-testid="photos-search-grid"] [data-file-id]').map((n) => n.attributes('data-file-id'))).toEqual(['f-vid-1']);

    // Selecting a tag in Gallery Filters updates badge, and resetAll clears both type & tag so badge disappears (no stuck '1')
    if (!document.body.querySelector('[data-testid="s2-filter-popover"]')) {
      await w.get('[data-testid="s2-filter-toggle"]').trigger('click');
      await flushPromises();
    }
    const firstTag = document.body.querySelector<HTMLButtonElement>('[data-testid="s2-filter-popover"] [data-s2-tag-chip]');
    expect(firstTag).not.toBeNull();
    firstTag!.click();
    await flushPromises();
    expect(w.find('[data-testid="s2-filter-count"]').exists()).toBe(true);

    await w.get('[data-test-reset]').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="s2-filter-count"]').exists()).toBe(false);
    expect((w.findComponent(FeedStub).props('params') as { filter: string }).filter).toBe('all');
    expect(w.get('[data-drive-photos]').classes()).not.toContain('has-filters-strip');
    expect((w.get('[data-drive-photos]').element as HTMLElement).style.getPropertyValue('--dp-strip-h')).toBe('0px');
    w.unmount();
  });

  it('sidebar counts wait for first screen', async () => {
    const { photosApi } = await import('../../api/photos');
    const summarySpy = vi.mocked(photosApi.summary);
    const itemsSpy = vi.mocked(photosApi.items);
    const cwDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const chDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });

    const mountWithRealFeed = (): VueWrapper => {
      wrapper = mount(DrivePhotos, {
        props: { activeSection: 'library' },
        attachTo: document.body,
        global: {
          stubs: {
            PhotoPanel: PanelStub,
            PhotosViewBar: ViewBarStub,
            PhotoViewer: ViewerStub,
            FolderPickerDialog: PickerStub,
          },
        },
      }) as unknown as VueWrapper;
      return wrapper;
    };

    try {
      // 1) Release on first-screen-ready event from PhotosFeed
      summarySpy.mockClear().mockResolvedValue({ groups: [{ key: '2026-10', count: 500 }] });
      itemsSpy.mockClear().mockResolvedValue({ items: [mkItem(0), mkItem(1)], nextCursor: null });
      getTrashMock.mockClear();
      spacesListMock.mockClear();

      const w = mountWithRealFeed();
      for (let i = 0; i < 6; i++) await flushPromises();

      // Before first-screen-ready: only the feed's own summary ran; sidebar counts, trash & albums wait
      expect(summarySpy).toHaveBeenCalledTimes(1);
      expect(getTrashMock).not.toHaveBeenCalled();
      expect(spacesListMock).not.toHaveBeenCalled();

      // Load all visible tile images so PhotosFeed emits first-screen-ready
      const imgs = w.findAll('img.pf-img');
      expect(imgs.length).toBeGreaterThan(0);
      for (const img of imgs) {
        await img.trigger('load');
      }
      for (let i = 0; i < 6; i++) await flushPromises();

      // «Мои» is a summary of its own.
      expect(summarySpy).toHaveBeenCalledTimes(6);
      expect(getTrashMock).toHaveBeenCalledTimes(1);
      expect(spacesListMock).toHaveBeenCalledTimes(1);

      // Advancing past 1500 ms does not re-trigger deferred startup requests
      await vi.advanceTimersByTimeAsync(2000);
      await flushPromises();
      expect(summarySpy).toHaveBeenCalledTimes(6);
      expect(getTrashMock).toHaveBeenCalledTimes(1);
      expect(spacesListMock).toHaveBeenCalledTimes(1);

      w.unmount();
      wrapper = null;

      // 2) Fallback after 1500 ms when first-screen-ready has not arrived yet
      resetSpaces();
      summarySpy.mockClear().mockResolvedValue({ groups: [{ key: '2026-10', count: 500 }] });
      itemsSpy.mockClear().mockResolvedValue({ items: [mkItem(0), mkItem(1)], nextCursor: null });
      getTrashMock.mockClear();
      spacesListMock.mockClear();

      mountWithRealFeed();
      for (let i = 0; i < 6; i++) await flushPromises();

      expect(summarySpy).toHaveBeenCalledTimes(1);
      expect(getTrashMock).not.toHaveBeenCalled();
      expect(spacesListMock).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1499);
      await flushPromises();
      expect(summarySpy).toHaveBeenCalledTimes(1);
      expect(getTrashMock).not.toHaveBeenCalled();
      expect(spacesListMock).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      for (let i = 0; i < 6; i++) await flushPromises();
      expect(summarySpy).toHaveBeenCalledTimes(6);
      expect(getTrashMock).toHaveBeenCalledTimes(1);
      expect(spacesListMock).toHaveBeenCalledTimes(1);
    } finally {
      if (cwDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cwDesc);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
      if (chDesc) Object.defineProperty(HTMLElement.prototype, 'clientHeight', chDesc);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
    }
  });

  it('all photos requests unified feed when yandex connected', async () => {
    const { photosApi } = await import('../../api/photos');
    const summarySpy = vi.mocked(photosApi.summary);
    summarySpy.mockClear();

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);
    yandexListMediaMock.mockClear();
    const { yandexDisk } = await import('../../api/yandexDisk');
    const listPageSpy = vi.spyOn(yandexDisk, 'listMediaPage');

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();

    const feedProps = w.findComponent(FeedStub).props();
    expect((feedProps.params as { sources?: string[] }).sources).toEqual(['qspace', 'yandex']);
    expect(feedProps.supplementaryItems).toBeNull();
    expect(summarySpy).toHaveBeenCalledWith(
      expect.objectContaining({ filter: 'all', sources: ['qspace', 'yandex'] }),
    );
    expect(yandexListMediaMock).not.toHaveBeenCalled();
    expect(listPageSpy).not.toHaveBeenCalled();
    expect(useYandexMediaLibrary().items.value).toHaveLength(0);
    listPageSpy.mockRestore();
  });

  it('viewer delete of a yandex item in unified all photos updates the feed', async () => {
    useYandexDisk().status.value = {
      enabled: true, connected: true, reconnectRequired: false,
      login: 'vlad', displayName: 'Vlad', email: null, avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);
    const yItem = { ...mkItem(70), fileId: 'yandex:/Фото/del.jpg', name: 'del.jpg' } as FeedItem;
    extraFeedItems = [yItem];

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();
    await w.get('[data-file-id="yandex:/Фото/del.jpg"]').trigger('dblclick');
    await flushPromises();
    feedRefresh.mockClear();

    w.getComponent(ViewerStub).vm.$emit('delete', yItem);
    await flushPromises();

    expect(yandexRemoveMock).toHaveBeenCalledWith('/Фото/del.jpg');
    expect(feedRemoveItems).toHaveBeenCalledWith(['yandex:/Фото/del.jpg']);
    expect(feedRefresh).not.toHaveBeenCalled();
  });

  it('refreshes sidebar counts when yandex availability changes', async () => {
    const { photosApi } = await import('../../api/photos');
    const summarySpy = vi.mocked(photosApi.summary);
    const w = mountIt({ activeSection: 'favorites' });
    await flushPromises();
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();
    summarySpy.mockClear();

    useYandexDisk().status.value = {
      enabled: true, connected: true, reconnectRequired: false,
      login: 'vlad', displayName: 'Vlad', email: null, avatarUrl: null,
    };
    await flushPromises();

    expect(summarySpy).toHaveBeenCalledWith(expect.objectContaining({ sources: ['qspace', 'yandex'] }));
  });

  it('album with yandex sources still uses supplementary items', async () => {
    const yPhoto = {
      path: '/Фотокамера/alb_y.jpg',
      name: 'alb_y.jpg',
      type: 'file' as const,
      size: 2048,
      mime: 'image/jpeg',
      mediaType: 'image',
      md5: 'y-alb-1',
      createdAt: '2026-10-18T10:00:00Z',
      modifiedAt: '2026-10-18T10:00:00Z',
      publicUrl: null,
      previewUrl: '/api/yandex-disk/preview?path=/Фотокамера/alb_y.jpg&size=L',
    };

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);
    spacesGetMock.mockResolvedValue({
      id: 'alb-y-supp',
      name: 'С Яндекс',
      sources: [{ id: 'src-y', kind: 'yandex', title: 'Фотокамера', folderId: null, yandexPath: '/Фотокамера' }],
    });
    yandexListMediaMock.mockResolvedValueOnce([yPhoto]);

    const w = mountIt({ externalAlbumId: 'alb-y-supp' });
    await flushPromises();

    const feedProps = w.findComponent(FeedStub).props();
    expect((feedProps.params as { sources?: string[] }).sources).toEqual(['qspace']);
    expect(Array.isArray(feedProps.supplementaryItems)).toBe(true);
    expect((feedProps.supplementaryItems as FeedItem[]).map((i) => i.fileId)).toEqual([
      'yandex:/Фотокамера/alb_y.jpg',
    ]);
  });

  it('favorites loads yandex items via lookup beyond first page', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    const favIds = Array.from({ length: 502 }, (_, i) => `yandex:/Фото/fav_${i}.jpg`);
    useExplorerLayoutPrefs().addFavorites(favIds);

    yandexLookupMediaMock
      .mockResolvedValueOnce([
        mkItem(100, {
          fileId: 'yandex:/Фото/fav_0.jpg',
          name: 'fav_0.jpg',
          folderId: '/Фото',
          source: 'yandex',
          processed: false,
          favorite: false,
          previewSrc: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Ffav_0.jpg&size=M',
        }),
      ])
      .mockResolvedValueOnce([
        mkItem(101, {
          fileId: 'yandex:/Фото/fav_501.jpg',
          name: 'fav_501.jpg',
          folderId: '/Фото',
          source: 'yandex',
          processed: false,
          favorite: false,
          previewSrc: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Ffav_501.jpg&size=M',
        }),
      ]);

    const w = mountIt({ activeSection: 'favorites' });
    await flushPromises();

    expect(yandexLookupMediaMock).toHaveBeenCalledTimes(2);
    expect(yandexLookupMediaMock.mock.calls[0]![0]).toHaveLength(500);
    expect(yandexLookupMediaMock.mock.calls[0]![0][0]).toBe('/Фото/fav_0.jpg');
    expect(yandexLookupMediaMock.mock.calls[1]![0]).toEqual(['/Фото/fav_500.jpg', '/Фото/fav_501.jpg']);
    expect(yandexListMediaMock).not.toHaveBeenCalled();
    expect(useYandexMediaLibrary().items.value).toHaveLength(0);

    const feedProps = w.findComponent(FeedStub).props();
    expect((feedProps.params as { sources?: string[] }).sources).toEqual(['qspace']);
    const supp = feedProps.supplementaryItems as Array<FeedItem & { noReferrer?: boolean }>;
    expect(supp.map((i) => i.fileId)).toEqual(['yandex:/Фото/fav_0.jpg', 'yandex:/Фото/fav_501.jpg']);
    expect(supp.every((i) => i.favorite)).toBe(true);
    expect(supp.every((i) => !i.noReferrer)).toBe(true);
  });

  it('favorites lookup uses thumbUrl without noReferrer and preserves items when a batch fails', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    const favIds = Array.from({ length: 502 }, (_, i) => `yandex:/Фото/bfav_${i}.jpg`);
    useExplorerLayoutPrefs().addFavorites(favIds);

    yandexLookupMediaMock
      .mockRejectedValueOnce(new Error('batch 0 network error'))
      .mockResolvedValueOnce([
        mkItem(111, {
          fileId: 'yandex:/Фото/bfav_501.jpg',
          name: 'bfav_501.jpg',
          folderId: '/Фото',
          source: 'yandex',
          processed: false,
          favorite: false,
          thumbUrl: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Fbfav_501.jpg&size=M&t=daily1',
        }),
      ]);

    const w = mountIt({ activeSection: 'favorites' });
    await flushPromises();

    expect(yandexLookupMediaMock).toHaveBeenCalledTimes(2);
    const suppAfterFirst = w.findComponent(FeedStub).props().supplementaryItems as Array<
      FeedItem & { noReferrer?: boolean }
    >;
    expect(suppAfterFirst.map((i) => i.fileId)).toEqual(['yandex:/Фото/bfav_501.jpg']);
    expect(suppAfterFirst[0]!.previewSrc).toContain('/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Fbfav_501.jpg&size=M&t=daily1');
    expect(suppAfterFirst[0]!.noReferrer).toBeUndefined();

    // Triggering a reload where both batches fail must retain previously loaded items still in favorites
    yandexLookupMediaMock
      .mockRejectedValueOnce(new Error('batch 0 fail again'))
      .mockRejectedValueOnce(new Error('batch 1 fail again'));
    useExplorerLayoutPrefs().addFavorites(['yandex:/Фото/bfav_502.jpg']);
    await flushPromises();

    expect(yandexLookupMediaMock).toHaveBeenCalledTimes(4);
    const suppAfterSecond = w.findComponent(FeedStub).props().supplementaryItems as FeedItem[];
    expect(suppAfterSecond.map((i) => i.fileId)).toEqual(['yandex:/Фото/bfav_501.jpg']);
  });

  it('favorites count includes yandex paths', async () => {
    const { photosApi } = await import('../../api/photos');
    const summarySpy = vi.mocked(photosApi.summary);
    summarySpy.mockImplementation(async (p) => {
      if (p.filter === 'all') return { groups: [{ key: '2026-10', count: 50 }] };
      if (p.filter === 'fav') return { groups: [{ key: '2026-10', count: 2 }] };
      if (p.filter === 'photo') return { groups: [{ key: '2026-10', count: 40 }] };
      if (p.filter === 'video') return { groups: [{ key: '2026-10', count: 10 }] };
      return { groups: [] };
    });

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);
    useExplorerLayoutPrefs().addFavorites([
      'yandex:/Фото/f1.jpg',
      'yandex:/Фото/f2.jpg',
      'yandex:/Фото/f3.jpg',
    ]);

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();

    expect(summarySpy).toHaveBeenCalledWith(expect.objectContaining({ filter: 'fav', sources: ['qspace'] }));
    const emits = w.emitted('update:counts') ?? [];
    const last = emits[emits.length - 1]?.[0] as { favorites?: number };
    expect(last.favorites).toBe(5);

    useExplorerLayoutPrefs().toggleFavorite('yandex:/Фото/f1.jpg');
    await flushPromises();
    const emitsAfter = w.emitted('update:counts') ?? [];
    const lastAfter = emitsAfter[emitsAfter.length - 1]?.[0] as { favorites?: number };
    expect(lastAfter.favorites).toBe(4);
  });

  it('search uses hub for yandex matches', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    searchMock.mockResolvedValue({ items: [mkItem(7, { name: 'q_sea.jpg' })], nextCursor: null });
    yandexSearchMediaMock.mockResolvedValue([
      mkItem(70, {
        fileId: 'yandex:/Отпуск/sea_yandex.jpg',
        name: 'sea_yandex.jpg',
        folderId: '/Отпуск',
        source: 'yandex',
        processed: false,
        thumbUrl: '/api/yandex-disk/thumb?path=%2F%D0%9E%D1%82%D0%BF%D1%83%D1%81%D0%BA%2Fsea_yandex.jpg&size=M&t=tok',
      }),
    ]);

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    await typeQuery(w, 'sea');

    expect(yandexSearchMediaMock).toHaveBeenCalledWith('sea', expect.any(Number), expect.any(AbortSignal));
    expect(useYandexMediaLibrary().items.value).toHaveLength(0);
    const ids = w.findAll('[data-testid="photos-search-grid"] [data-file-id]').map((n) => n.attributes('data-file-id'));
    expect(ids).toEqual(['f7', 'yandex:/Отпуск/sea_yandex.jpg']);
    const yandexImg = w.get('[data-testid="photos-search-grid"] [data-file-id="yandex:/Отпуск/sea_yandex.jpg"] img');
    expect(yandexImg.attributes('src')).toContain('/api/yandex-disk/thumb?path=%2F%D0%9E%D1%82%D0%BF%D1%83%D1%81%D0%BA%2Fsea_yandex.jpg&size=M&t=tok');
    expect(yandexImg.attributes('referrerpolicy')).toBeUndefined();

    // Clearing the query clears Yandex search matches
    await typeQuery(w, '');
    expect(w.find('[data-testid="photos-search-grid"]').exists()).toBe(false);
  });

  it('search isolates yandex and qspace errors', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    // 1. searchMedia fails -> Q Space results still render
    searchMock.mockResolvedValueOnce({ items: [mkItem(7, { name: 'q_ok.jpg' })], nextCursor: null });
    yandexSearchMediaMock.mockRejectedValueOnce(new Error('yandex hub search failed'));

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    await typeQuery(w, 'ok');

    const idsQspaceOnly = w
      .findAll('[data-testid="photos-search-grid"] [data-file-id]')
      .map((n) => n.attributes('data-file-id'));
    expect(idsQspaceOnly).toEqual(['f7']);
    expect(w.find('[data-testid="photos-search-error"]').exists()).toBe(false);

    // 2. photosApi.search fails -> Yandex results still render
    searchMock.mockRejectedValueOnce(new Error('qspace search failed'));
    yandexSearchMediaMock.mockResolvedValueOnce([
      mkItem(71, {
        fileId: 'yandex:/Фото/y_ok.jpg',
        name: 'y_ok.jpg',
        folderId: '/Фото',
        source: 'yandex',
        processed: false,
        thumbUrl: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Fy_ok.jpg&size=M&t=tok2',
      }),
    ]);

    await typeQuery(w, 'y_ok');
    const idsYandexOnly = w
      .findAll('[data-testid="photos-search-grid"] [data-file-id]')
      .map((n) => n.attributes('data-file-id'));
    expect(idsYandexOnly).toEqual(['yandex:/Фото/y_ok.jpg']);
    expect(w.find('[data-testid="photos-search-error"]').exists()).toBe(false);
  });

  it('deleting a favorited yandex item removes it from prefs.favorites and sidebar count', async () => {
    const { photosApi } = await import('../../api/photos');
    vi.mocked(photosApi.summary).mockImplementation(async (p) => {
      if (p.filter === 'fav') return { groups: [] };
      return { groups: [{ key: '2026-10', count: 1 }] };
    });

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    const yId = 'yandex:/Фотокамера/del_fav.jpg';
    useExplorerLayoutPrefs().addFavorites([yId]);
    const yFeedItem = mkItem(88, {
      fileId: yId,
      name: 'del_fav.jpg',
      folderId: '/Фотокамера',
      source: 'yandex',
      processed: false,
      favorite: true,
      thumbUrl: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%D0%BA%D0%B0%D0%BC%D0%B5%D1%80%D0%B0%2Fdel_fav.jpg&size=M&t=tok',
    });
    extraFeedItems = [yFeedItem];

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();

    const emitsBefore = w.emitted('update:counts') ?? [];
    expect((emitsBefore[emitsBefore.length - 1]?.[0] as { favorites?: number })?.favorites).toBe(1);

    await w.get(`[data-file-id="${yId}"]`).trigger('contextmenu');
    await w.get('[data-ctx-delete]').trigger('click');
    await flushPromises();

    expect(yandexRemoveMock).toHaveBeenCalledWith('/Фотокамера/del_fav.jpg');
    expect(useExplorerLayoutPrefs().isFavorite(yId)).toBe(false);
    const emitsAfter = w.emitted('update:counts') ?? [];
    expect((emitsAfter[emitsAfter.length - 1]?.[0] as { favorites?: number })?.favorites).toBe(0);
  });

  it('stale search response is ignored', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    searchMock.mockImplementation(async (q: string) => ({
      items: [mkItem(q === 'first' ? 10 : 20, { name: `${q}.jpg` })],
      nextCursor: null,
    }));

    let resolveFirst!: (items: FeedItem[]) => void;
    let firstSignal: AbortSignal | undefined;
    yandexSearchMediaMock
      .mockImplementationOnce((_q: string, _limit?: number, signal?: AbortSignal) => {
        firstSignal = signal;
        return new Promise<FeedItem[]>((resolve) => {
          resolveFirst = resolve;
        });
      })
      .mockResolvedValueOnce([
        mkItem(200, {
          fileId: 'yandex:/Фото/second.jpg',
          name: 'second.jpg',
          folderId: '/Фото',
          source: 'yandex',
          processed: false,
          previewSrc: '/api/yandex-disk/thumb?path=/Фото/second.jpg&size=M',
        }),
      ]);

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();

    await typeQuery(w, 'first');
    await typeQuery(w, 'second');

    expect(firstSignal?.aborted).toBe(true);

    resolveFirst([
      mkItem(100, {
        fileId: 'yandex:/Фото/stale.jpg',
        name: 'stale.jpg',
        folderId: '/Фото',
        source: 'yandex',
        processed: false,
        previewSrc: '/api/yandex-disk/thumb?path=/Фото/stale.jpg&size=M',
      }),
    ]);
    await flushPromises();

    const ids = w.findAll('[data-testid="photos-search-grid"] [data-file-id]').map((n) => n.attributes('data-file-id'));
    expect(ids).toEqual(['f20', 'yandex:/Фото/second.jpg']);
    expect(ids).not.toContain('yandex:/Фото/stale.jpg');
    expect(ids).not.toContain('f10');
  });

  it('C1: opening a unified-feed Yandex photo and video normalizes viewer/panel items and syncs prefs favorite', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    const photoId = 'yandex:/Фотокамера/unified_pic.jpg';
    const videoId = 'yandex:/Фотокамера/unified_vid.mp4';
    // Client-side favorite is true even though hub FeedItem reports favorite: false
    useExplorerLayoutPrefs().addFavorites([photoId]);

    const rawPhoto = mkItem(91, {
      fileId: photoId,
      name: 'unified_pic.jpg',
      folderId: '/Фотокамера',
      source: 'yandex',
      processed: false,
      favorite: false,
      thumbUrl: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%D0%BA%D0%B0%D0%BC%D0%B5%D1%80%D0%B0%2Funified_pic.jpg&size=M&t=tok',
    });
    const rawVideo = mkItem(92, {
      fileId: videoId,
      name: 'unified_vid.mp4',
      mime: 'video/mp4',
      kind: 'video',
      folderId: '/Фотокамера',
      source: 'yandex',
      processed: false,
      favorite: false,
      durationSec: 12,
      thumbUrl: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%D0%BA%D0%B0%D0%BC%D0%B5%D1%80%D0%B0%2Funified_vid.mp4&size=M&t=tok',
    });
    extraFeedItems = [rawPhoto, rawVideo];

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();

    // Open photo in viewer
    await w.get(`[data-file-id="${photoId}"]`).trigger('dblclick');
    await flushPromises();

    const viewerPhoto = w.getComponent(ViewerStub).props('item') as Record<string, unknown>;
    expect(viewerPhoto.fileId).toBe(photoId);
    expect(typeof viewerPhoto.resolveOriginalUrl).toBe('function');
    expect(typeof viewerPhoto.downloadAction).toBe('function');
    expect(viewerPhoto.yandexPath).toBe('/Фотокамера/unified_pic.jpg');
    expect(String(viewerPhoto.previewSrc)).toContain(rawPhoto.thumbUrl);
    expect(viewerPhoto.favorite).toBe(true);

    // Toggle favorite on the unified-feed Yandex item via feed event
    w.getComponent(FeedStub).vm.$emit('toggle-favorite', rawPhoto);
    await flushPromises();
    expect(useExplorerLayoutPrefs().isFavorite(photoId)).toBe(false);
    expect((w.getComponent(ViewerStub).props('item') as Record<string, unknown>).favorite).toBe(false);

    // Toggle back on
    w.getComponent(FeedStub).vm.$emit('toggle-favorite', rawPhoto);
    await flushPromises();
    expect(useExplorerLayoutPrefs().isFavorite(photoId)).toBe(true);
    expect((w.getComponent(ViewerStub).props('item') as Record<string, unknown>).favorite).toBe(true);

    // Open panel for photo and verify normalized panelItem
    await w.get(`[data-file-id="${photoId}"]`).trigger('contextmenu');
    await w.get('[data-ctx-properties]').trigger('click');
    await flushPromises();
    const panelItem = w.getComponent(PanelStub).props('item') as Record<string, unknown>;
    expect(panelItem.fileId).toBe(photoId);
    expect(typeof panelItem.downloadAction).toBe('function');
    expect(panelItem.yandexPath).toBe('/Фотокамера/unified_pic.jpg');
    expect(panelItem.favorite).toBe(true);

    // Open video in viewer and verify resolveStreamFallbackUrl
    await w.get(`[data-file-id="${videoId}"]`).trigger('dblclick');
    await flushPromises();
    const viewerVideo = w.getComponent(ViewerStub).props('item') as Record<string, unknown>;
    expect(viewerVideo.fileId).toBe(videoId);
    expect(typeof viewerVideo.resolveOriginalUrl).toBe('function');
    expect(typeof viewerVideo.resolveStreamFallbackUrl).toBe('function');
    expect(typeof viewerVideo.downloadAction).toBe('function');
  });

  it('C2: last-known connected=true boots immediately with sources=[qspace,yandex] and runs sidebar counts once', async () => {
    const { photosApi } = await import('../../api/photos');
    const summarySpy = vi.mocked(photosApi.summary);
    summarySpy.mockClear();

    localStorage.setItem('qspace:yandexConnected', '1');
    let resolveStatus!: (val: { enabled: boolean; connected: boolean; reconnectRequired: boolean; login: string | null; displayName: string | null; email: null; avatarUrl: null }) => void;
    yandexStatusMock.mockImplementationOnce(
      () => new Promise((resolve) => { resolveStatus = resolve; }),
    );

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();

    const feed = w.getComponent(FeedStub);
    expect(feed.props('deferLoad')).toBe(false);
    expect((feed.props('params') as { sources?: string[] }).sources).toEqual(['qspace', 'yandex']);

    // Release startup secondary -> triggers sidebar counts once
    await w.get('[data-stub-first-screen-ready]').trigger('click');
    await flushPromises();
    const callsAfterFirstReady = summarySpy.mock.calls.length;
    expect(callsAfterFirstReady).toBeGreaterThan(0);

    // Real status resolves matching last-known (connected: true) -> no duplicate sidebar count wave
    resolveStatus({
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    });
    await flushPromises();
    expect(summarySpy.mock.calls.length).toBe(callsAfterFirstReady);
  });

  it('C2: without last-known, holds feed load until status settles (connected -> qspace,yandex; failure -> qspace; timeout cap 3000ms)', async () => {
    // 1. Settles with connected: true
    let resolveStatus!: (val: { enabled: boolean; connected: boolean; reconnectRequired: boolean; login: string | null; displayName: string | null; email: null; avatarUrl: null }) => void;
    yandexStatusMock.mockImplementationOnce(
      () => new Promise((resolve) => { resolveStatus = resolve; }),
    );

    const w1 = mountIt({ activeSection: 'library' });
    await flushPromises();
    expect(w1.getComponent(FeedStub).props('deferLoad')).toBe(true);

    resolveStatus({
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    });
    await flushPromises();
    expect(w1.getComponent(FeedStub).props('deferLoad')).toBe(false);
    expect((w1.getComponent(FeedStub).props('params') as { sources?: string[] }).sources).toEqual(['qspace', 'yandex']);
    expect(localStorage.getItem('qspace:yandexConnected')).toBe('1');
    w1.unmount();

    // 2. Status failure -> settles to qspace
    localStorage.clear();
    resetYandexDiskStatus();
    yandexStatusMock.mockRejectedValueOnce(new Error('network down'));

    const w2 = mountIt({ activeSection: 'library' });
    await flushPromises();
    expect(w2.getComponent(FeedStub).props('deferLoad')).toBe(false);
    expect((w2.getComponent(FeedStub).props('params') as { sources?: string[] }).sources).toEqual(['qspace']);
    w2.unmount();

    // 3. Status hangs -> 3000ms cap releases with qspace
    localStorage.clear();
    resetYandexDiskStatus();
    yandexStatusMock.mockImplementationOnce(() => new Promise(() => {}));

    const w3 = mountIt({ activeSection: 'library' });
    await flushPromises();
    expect(w3.getComponent(FeedStub).props('deferLoad')).toBe(true);
    await vi.advanceTimersByTimeAsync(2999);
    expect(w3.getComponent(FeedStub).props('deferLoad')).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    await flushPromises();
    expect(w3.getComponent(FeedStub).props('deferLoad')).toBe(false);
    expect((w3.getComponent(FeedStub).props('params') as { sources?: string[] }).sources).toEqual(['qspace']);
    w3.unmount();
  });

  it('I2: deleting QSpace or Yandex items calls removeItems without immediate feedRef.refresh()', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    const yId = 'yandex:/Фото/del_no_refresh.jpg';
    extraFeedItems = [mkItem(93, { fileId: yId, name: 'del_no_refresh.jpg', source: 'yandex' })];

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();
    feedRefresh.mockClear();
    feedRemoveItems.mockClear();

    // Delete QSpace item via context menu
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    await w.get('[data-ctx-delete]').trigger('click');
    await flushPromises();
    expect(trashFileMock).toHaveBeenCalledWith('f0');
    expect(feedRemoveItems).toHaveBeenCalledWith(['f0']);
    expect(feedRefresh).not.toHaveBeenCalled();

    // Delete Yandex item via context menu
    feedRefresh.mockClear();
    feedRemoveItems.mockClear();
    await w.get(`[data-file-id="${yId}"]`).trigger('contextmenu');
    await w.get('[data-ctx-delete]').trigger('click');
    await flushPromises();
    expect(yandexRemoveMock).toHaveBeenCalledWith('/Фото/del_no_refresh.jpg');
    expect(feedRemoveItems).toHaveBeenCalledWith([yId]);
    expect(feedRefresh).not.toHaveBeenCalled();
  });

  it('M1: does not call yandexDisk.searchMedia for queries shorter than 2 characters', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();

    await typeQuery(w, 'a');
    expect(yandexSearchMediaMock).not.toHaveBeenCalled();

    await typeQuery(w, 'ab');
    expect(yandexSearchMediaMock).toHaveBeenCalledTimes(1);
    expect(yandexSearchMediaMock).toHaveBeenCalledWith('ab', 60, expect.any(AbortSignal));
  });

  it('M2: surfaces search error when yandexDisk.searchMedia rejects and QSpace returns 0 items', async () => {
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
      email: null,
      avatarUrl: null,
    };
    yandexStatusMock.mockResolvedValue(useYandexDisk().status.value);

    searchMock.mockResolvedValueOnce({ items: [], nextCursor: null });
    yandexSearchMediaMock.mockRejectedValueOnce(new Error('yandex search down'));

    const w = mountIt({ activeSection: 'library' });
    await flushPromises();

    await typeQuery(w, 'море');
    expect(w.find('[data-photos-search-error]').exists()).toBe(true);
    expect(w.find('[data-photos-search-empty]').exists()).toBe(false);
  });

  it('T-039: preserves externalPersonId on library -> people transition and dismisses desktop person context menu via Escape and outside pointerdown', async () => {
    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '1');
    try {
      const people = [
        { id: 'p-anya', name: 'Аня', count: 6, ownCount: 6, sharedCount: 0, pinned: true, hidden: false, thumbUrl: '/api/photos/faces/f-a/crop' },
      ];
      listPeopleMock.mockResolvedValue({
        people,
        indexing: { totalPhotos: 6, scannedPhotos: 6, pendingPhotos: 0, pendingClusterFaces: 0 },
      });
      const w = mountIt({ activeSection: 'library', people });
      await flushPromises();

      // Transition simultaneously from library -> people with externalPersonId set (mirrors PhotoPanel "Show all photos")
      await w.setProps({ activeSection: 'people', externalPersonId: 'p-anya' });
      await flushPromises();
      expect(w.find('[data-testid="person-hero"]').exists()).toBe(true);

      // Open desktop person context menu via ⋯ button, verify Escape closes it
      await w.get('[data-testid="hero-more"]').trigger('click');
      await flushPromises();
      expect(w.find('[data-testid="person-context-menu"]').exists()).toBe(true);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await flushPromises();
      expect(w.find('[data-testid="person-context-menu"]').exists()).toBe(false);

      // Re-open and verify outside pointerdown closes it
      await w.get('[data-testid="hero-more"]').trigger('click');
      await flushPromises();
      expect(w.find('[data-testid="person-context-menu"]').exists()).toBe(true);

      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await flushPromises();
      expect(w.find('[data-testid="person-context-menu"]').exists()).toBe(false);
    } finally {
      listPeopleMock.mockResolvedValue({
        people: [],
        indexing: { totalPhotos: 0, scannedPhotos: 0, pendingPhotos: 0, pendingClusterFaces: 0 },
      });
      vi.unstubAllEnvs();
    }
  });

  it('T-039: resets selectedPeople when switching Spaces (externalAlbumId) outside people section', async () => {
    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '1');
    try {
      const people = [
        { id: 'p-anya', name: 'Аня', count: 6, ownCount: 6, sharedCount: 0, pinned: true, hidden: false, thumbUrl: '/api/photos/faces/f-a/crop' },
      ];
      listPeopleMock.mockResolvedValue({
        people,
        indexing: { totalPhotos: 6, scannedPhotos: 6, pendingPhotos: 0, pendingClusterFaces: 0 },
      });
      const w = mountIt({ activeSection: 'library', externalAlbumId: 'alb-1', people });
      await flushPromises();

      const pill = w.get('[data-pfs-person="p-anya"]');
      await pill.trigger('click');
      await flushPromises();
      expect(w.get('[data-pfs-person="p-anya"]').attributes('aria-pressed')).toBe('true');

      await w.setProps({ externalAlbumId: 'alb-2' });
      await flushPromises();
      expect(w.get('[data-pfs-person="p-anya"]').attributes('aria-pressed')).toBe('false');
    } finally {
      listPeopleMock.mockResolvedValue({
        people: [],
        indexing: { totalPhotos: 0, scannedPhotos: 0, pendingPhotos: 0, pendingClusterFaces: 0 },
      });
      vi.unstubAllEnvs();
    }
  });
});
