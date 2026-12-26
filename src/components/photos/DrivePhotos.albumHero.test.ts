// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedItem } from '../../api/photos';
import { resetExplorerLayoutPrefs, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import { resetSpaces } from '../../composables/useSpaces';
import { resetYandexDiskStatus } from '../../composables/useYandexDisk';
import { resetYandexMediaLibraryForTests } from '../../composables/useYandexMediaLibrary';
import DrivePhotos from './DrivePhotos.vue';
import { usePhotosView } from './usePhotosView';

const spacesListMock = vi.hoisted(() => vi.fn());
const spacesGetMock = vi.hoisted(() => vi.fn());
const spacesFeedMock = vi.hoisted(() => vi.fn());
const spacesAddItemsMock = vi.hoisted(() => vi.fn());
const spacesCreateMock = vi.hoisted(() => vi.fn());
const albumsMock = vi.hoisted(() => vi.fn());
const feedRefresh = vi.hoisted(() => vi.fn());
const promptDialogMock = vi.hoisted(() => vi.fn());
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
    create: spacesCreateMock,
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
      search: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      albums: albumsMock,
      edit: vi.fn().mockResolvedValue(undefined),
      getPreference: vi.fn().mockResolvedValue(null),
      putPreference: vi.fn().mockResolvedValue(undefined),
    },
  };
});

vi.mock('../../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/drive')>();
  return {
    ...actual,
    downloadDriveFile: vi.fn().mockResolvedValue(undefined),
    driveApi: {
      ...actual.driveApi,
      getDownloadLink: vi.fn().mockResolvedValue({ url: 'https://example.com/file', expiresAt: '' }),
      getTrash: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      trashFile: vi.fn().mockResolvedValue({}),
      moveFile: vi.fn().mockResolvedValue({}),
    },
  };
});

vi.mock('../../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/yandexDisk')>();
  return {
    ...actual,
    downloadYandexLink: vi.fn(),
    yandexDisk: {
      ...actual.yandexDisk,
      status: vi.fn().mockResolvedValue({
        enabled: true,
        connected: true,
        reconnectRequired: false,
        login: 'user',
        displayName: 'User',
        email: null,
        avatarUrl: null,
      }),
      listMedia: vi.fn().mockResolvedValue([]),
      listMediaPage: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      lookupMedia: vi.fn().mockResolvedValue([]),
      searchMedia: vi.fn().mockResolvedValue([]),
      downloadLink: vi.fn().mockResolvedValue({ href: 'https://downloader.disk.yandex.ru/file' }),
      remove: vi.fn().mockResolvedValue({ status: 'done' }),
      importToQspace: vi.fn().mockResolvedValue({ importedFiles: 1, importedFolders: 0 }),
    },
  };
});

vi.mock('../../composables/appDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../composables/appDialog')>();
  return {
    ...actual,
    confirmDialog: confirmDialogMock,
    promptDialog: promptDialogMock,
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

let stubItems: FeedItem[] = [mkItem(0), mkItem(1)];

const FeedStub = defineComponent({
  name: 'PhotosFeed',
  props: ['params', 'selected', 'externalItems', 'supplementaryItems'],
  emits: ['open', 'focus-photo', 'activate', 'toggle-select', 'set-selection', 'contextmenu', 'summary'],
  setup(props, { emit, expose, slots }) {
    const resolvedItems = (): FeedItem[] => {
      if (Array.isArray(props.externalItems)) return props.externalItems as FeedItem[];
      return stubItems;
    };
    expose({
      orderedItems: resolvedItems,
      refresh: feedRefresh,
      removeItems: vi.fn(),
      refreshAlbums: vi.fn(),
      patchItem: vi.fn(),
      loadMore: vi.fn(async () => false),
      getScrollTop: () => 0,
      isPinching: false,
    });
    return () =>
      h('div', { 'data-testid': 'feed-stub', 'data-album': (props.params as { albumId?: string }).albumId ?? '' }, [
        h('div', { class: 'pf-scroller', 'data-testid': 'stub-scroller' }, slots.lead?.()),
        h('button', { 'data-stub-summary': '', onClick: () => emit('summary', 12) }, 'summary'),
        h('button', { 'data-stub-select-one': '', onClick: () => emit('set-selection', ['f0']) }, 'select-one'),
        h('button', { 'data-stub-select-two': '', onClick: () => emit('set-selection', ['f0', 'f1']) }, 'select-two'),
        ...resolvedItems().map((it) =>
          h(
            'button',
            {
              'data-file-id': it.fileId,
              onContextmenu: (e: MouseEvent) => {
                e.preventDefault();
                emit('contextmenu', e, it);
              },
            },
            it.name,
          )),
      ]);
  },
});

const PanelStub = defineComponent({
  name: 'PhotoPanel',
  props: ['fileId'],
  emits: ['close', 'open-folder', 'open-album'],
  setup(_props, { emit }) {
    return () =>
      h('aside', { 'data-photo-panel': '' }, [
        h('button', { 'data-stub-open-album': '', onClick: () => emit('open-album', 'alb-2') }, 'album'),
        h('button', { 'data-stub-open-folder': '', onClick: () => emit('open-folder', 'fold-2') }, 'folder'),
      ]);
  },
});

const ViewBarStub = defineComponent({
  name: 'PhotosViewBar',
  props: ['hidden', 'forceVisible', 'insideAlbum', 'iconOnly'],
  setup: () => () => h('button', { type: 'button', class: 'pvb-btn', 'data-testid': 'viewbar-stub' }, 'sort'),
});

const originalMatchMedia = window.matchMedia;
let wrapper: VueWrapper | null = null;

function setMobileViewport(mobile: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: mobile && (query.includes('768px') || query.includes('720px') || query.includes('coarse')),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function mountIt(props: Record<string, unknown> = {}): VueWrapper {
  wrapper = mount(DrivePhotos, {
    props,
    attachTo: document.body,
    global: {
      stubs: {
        PhotosFeed: FeedStub,
        PhotoPanel: PanelStub,
        PhotosViewBar: ViewBarStub,
        PhotoViewer: true,
        FolderPickerDialog: true,
      },
    },
  }) as unknown as VueWrapper;
  return wrapper;
}

describe('DrivePhotos mobile album hero, bottom refresh pill, selection guards & promptDialog labels', () => {
  beforeEach(() => {
    localStorage.clear();
    resetExplorerLayoutPrefs(true);
    resetSpaces();
    resetYandexDiskStatus();
    resetYandexMediaLibraryForTests();
    useI18n().setLocale('ru');
    usePhotosView().reset();
    stubItems = [mkItem(0), mkItem(1)];
    feedRefresh.mockReset();
    promptDialogMock.mockReset().mockResolvedValue('Новый альбом');
    confirmDialogMock.mockReset().mockResolvedValue(true);
    albumsMock.mockReset().mockResolvedValue([{ id: 'alb1', name: 'Алтай 2026', count: 12, bytes: 0, coverFileIds: [] }]);
    spacesListMock.mockReset().mockResolvedValue({
      spaces: [{ id: 'alb1', name: 'Алтай 2026', role: 'owner', ownerId: 'u1', memberCount: 3, sourceCount: 1, mediaCount: 12, coverFileIds: [], updatedAt: '' }],
    });
    spacesGetMock.mockReset().mockResolvedValue({
      id: 'alb1',
      name: 'Алтай 2026',
      role: 'owner',
      mediaCount: 12,
      owner: { id: 'u1', name: 'Влад', email: 'vlad@example.com' },
      members: [
        { id: 'u2', name: 'Анна', email: 'anna@example.com', role: 'editor' },
        { id: 'u3', name: 'Борис', email: 'boris@example.com', role: 'viewer' },
      ],
      sources: [],
    });
    spacesFeedMock.mockReset().mockResolvedValue({ items: [], offset: 0, limit: 200, nextOffset: null });
    spacesAddItemsMock.mockReset().mockResolvedValue({ added: 1 });
    spacesCreateMock.mockReset().mockResolvedValue({ id: 'sp-created' });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = '';
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
  });

  it('keeps .dp-top clean on mobile (<=768px) inside an album and renders the dedicated Album Hero', async () => {
    setMobileViewport(true);
    const w = mountIt({ externalAlbumId: 'alb1', externalAlbumMembersCount: 4, showSidebarExpand: true });
    await flushPromises();

    const topbar = w.get('[data-testid="gallery-topbar"]');
    expect(topbar.classes()).toContain('is-mobile-album-top');
    expect(topbar.find('[data-testid="gallery-album-back"]').exists()).toBe(true);
    expect(topbar.find('[data-sidebar-expand-btn]').exists()).toBe(true);
    expect(topbar.find('[data-testid="gallery-album-crumb"]').exists()).toBe(false);
    expect(topbar.find('[data-testid="gallery-album-members"]').exists()).toBe(false);
    expect(topbar.find('[data-testid="period-segmented"]').exists()).toBe(false);
    // Proportions moved into «⋯».
    expect(topbar.find('[data-testid="aspect-toggle"]').exists()).toBe(false);
    // Sorting is a button on the curtain, under the bar, as in Spaces.
    expect(topbar.find('[data-testid="viewbar-stub"]').exists()).toBe(false);
    expect(w.find('.dp-float-sort [data-testid="viewbar-stub"]').exists()).toBe(true);

    // The Space's head is the files page's one; it lies in the feed's scroller.
    const hero = w.get('.pf-scroller [data-testid="dp-album-hero"]');
    expect(hero.get('[data-space-info-name]').text()).toBe('Алтай 2026');
    expect(hero.findAll('[data-space-person]')).toHaveLength(3);
    // Its buttons are in the top bar: share, link, then «⋯»; adding is the dashboard's round «+».
    const buttons = topbar.findAll('.dp-top-right button:not(.dp-zoom-step)');
    expect(buttons.map((el) => el.attributes('aria-label'))).toEqual(['Поделиться', 'Скопировать ссылку', 'Действия со Space']);

    await topbar.get('[data-space-info-share]').trigger('click');
    expect(w.emitted('share-album')).toEqual([['alb1']]);

    await topbar.get('[data-gallery-space-more]').trigger('click');
    await flushPromises();
    expect(document.querySelector('[data-ctx-view-group="leave"]')).toBeNull();
    document.querySelector<HTMLElement>('[data-ctx-view-group="aspect"]')!.click();
    expect(useExplorerLayoutPrefs().galleryAspectMode.value).toBe('ratio');

    const fileInput = w.get('[data-testid="dp-album-hero-file-input"]').element as HTMLInputElement;
    const file = new File(['abc'], 'trip.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    await w.get('[data-testid="dp-album-hero-file-input"]').trigger('change');
    expect(w.emitted('upload-files-to-target')?.[0]?.[0]).toMatchObject({ files: [file] });

    // Back button clears album
    await w.get('[data-testid="gallery-album-back"]').trigger('click');
    expect(w.emitted('clear-album')).toHaveLength(1);
  });

  it('a viewer of somebody else’s Space gets no add and no sharing, and may leave from «⋯»', async () => {
    setMobileViewport(true);
    spacesListMock.mockResolvedValueOnce({
      spaces: [{ id: 'alb-ro', name: 'Только чтение', role: 'viewer', ownerId: 'u2', memberCount: 2, sourceCount: 1, mediaCount: 5, coverFileIds: [], updatedAt: '' }],
    });
    spacesGetMock.mockResolvedValueOnce({
      id: 'alb-ro',
      name: 'Только чтение',
      role: 'viewer',
      mediaCount: 5,
      sources: [],
    });
    const w = mountIt({ externalAlbumId: 'alb-ro', externalAlbumMembersCount: 2 });
    await flushPromises();

    expect(w.find('[data-testid="dp-album-hero-file-input"]').exists()).toBe(false);
    expect(w.find('[data-space-top-add]').exists()).toBe(false);
    expect(w.find('[data-space-info-share]').exists()).toBe(false);
    expect(w.find('[data-space-info-copy-link]').exists()).toBe(true);

    await w.get('[data-gallery-space-more]').trigger('click');
    await flushPromises();
    expect(document.querySelector('[data-ctx-view-group="leave"]')?.textContent).toContain('Покинуть Space');
  });

  it('renders updatingList pill at bottom and shifts up when multiselect bar is visible', async () => {
    setMobileViewport(true);
    const w = mountIt();
    await flushPromises();

    const main = w.get('[data-photos-main]');
    await main.trigger('touchstart', { touches: [{ clientX: 120, clientY: 100 }] });
    await main.trigger('touchmove', { touches: [{ clientX: 120, clientY: 360 }] });
    await main.trigger('touchend');
    await flushPromises();

    const pill = w.get('[data-testid="gallery-pull-indicator"]');
    expect(pill.classes()).toContain('is-refreshing');
    expect(pill.text()).toContain('Обновляем список');
    expect(pill.classes()).not.toContain('has-multiselect-bar');

    await w.get('[data-stub-select-two]').trigger('click');
    await flushPromises();
    expect(w.get('[data-testid="gallery-pull-indicator"]').classes()).toContain('has-multiselect-bar');
  });

  it('guards album and folder taps when selectedIds.size >= 1 by toggling selection instead of opening', async () => {
    setMobileViewport(false);
    const w = mountIt();
    await flushPromises();

    // Open PhotoPanel so we can trigger open-album / open-folder while 1+ item is selected
    await w.get('[data-file-id="f0"]').trigger('contextmenu');
    await w.get('[data-ctx-properties]').trigger('click');
    await w.get('[data-stub-select-one]').trigger('click');
    await flushPromises();

    await w.get('[data-stub-open-album]').trigger('click');
    await flushPromises();
    expect(w.emitted('select-album')).toBeUndefined();
    expect(w.get('[data-testid="feed-stub"]').attributes('data-album')).toBe('');

    await w.get('[data-stub-open-folder]').trigger('click');
    await flushPromises();
    expect(w.emitted('openFolder')).toBeUndefined();
  });

  it('passes explicit confirmLabel ("Создать и добавить") to promptDialog in DrivePhotos.vue', async () => {
    setMobileViewport(false);
    const yandexItem = mkItem(10, { fileId: 'yandex:/Photo/a.jpg', name: 'a.jpg' });
    stubItems = [yandexItem];
    const w = mountIt();
    await flushPromises();

    await w.get('[data-file-id="yandex:/Photo/a.jpg"]').trigger('contextmenu');
    await flushPromises();
    await w.get('[data-ctx-album]').trigger('click');
    await flushPromises();

    const newAlbumBtn = document.body.querySelector<HTMLButtonElement>('[data-gallery-ctx-new-album]');
    expect(newAlbumBtn).toBeTruthy();
    newAlbumBtn!.click();
    await flushPromises();

    expect(promptDialogMock).toHaveBeenCalledTimes(1);
    expect(promptDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        confirmLabel: 'Создать и добавить',
      }),
    );
  });
});
