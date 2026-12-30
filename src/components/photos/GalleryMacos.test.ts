// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { FeedItem } from '../../api/photos';
import { resetExplorerGroupDnd, useExplorerGroupDnd } from '../../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import { resetSpaces } from '../../composables/useSpaces';
import drivePhotosSource from './DrivePhotos.vue?raw';
import { computeLayout, unitFromList } from './photoGridLayout';

const albumsMock = vi.hoisted(() => vi.fn());
const detailsMock = vi.hoisted(() => vi.fn());
const renditionMock = vi.hoisted(() => vi.fn());
const resourceFoldersListMock = vi.hoisted(() => vi.fn());
const getFolderItemsMock = vi.hoisted(() => vi.fn());
const spacesListMock = vi.hoisted(() => vi.fn());
const spacesAddItemsMock = vi.hoisted(() => vi.fn());
const spacesAddYandexFolderMock = vi.hoisted(() => vi.fn());
const yandexStatusMock = vi.hoisted(() => vi.fn());
const yandexListMock = vi.hoisted(() => vi.fn());

vi.mock('../../api/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/photos')>();
  return {
    ...actual,
    isPhotosMock: () => false,
    renditionUrl: renditionMock,
    photosApi: {
      ...actual.photosApi,
      albums: albumsMock,
      details: detailsMock,
      summary: vi.fn().mockResolvedValue({ groups: [] }),
      items: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      edit: vi.fn().mockResolvedValue(undefined),
      getPreference: vi.fn().mockResolvedValue(null),
      putPreference: vi.fn().mockResolvedValue(undefined),
    },
  };
});

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    isAuthenticated: () => true,
    resourceFolders: {
      ...actual.resourceFolders,
      list: resourceFoldersListMock,
    },
  };
});

vi.mock('../../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFolderItems: getFolderItemsMock,
      getFolder: vi.fn().mockResolvedValue({ folder: { name: 'Altay' }, path: [] }),
    },
  };
});

vi.mock('../../api/spaces', () => ({
  spacesApi: {
    list: spacesListMock,
    addItems: spacesAddItemsMock,
    addYandexFolder: spacesAddYandexFolderMock,
  },
}));

vi.mock('../../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/yandexDisk')>();
  return {
    ...actual,
    yandexDisk: {
      ...actual.yandexDisk,
      status: yandexStatusMock,
      list: yandexListMock,
    },
  };
});

function mkItem(i: number, over: Partial<FeedItem> = {}): FeedItem {
  return {
    fileId: `f${i}`,
    hash: `h${i}`,
    name: `photo_${i}.jpg`,
    mime: 'image/jpeg',
    kind: 'photo',
    processed: true,
    takenAt: '2026-10-10T10:00:00.000Z',
    localTakenAt: '2026-10-10T10:00:00.000Z',
    width: 1200,
    height: 800,
    durationSec: null,
    bytes: 2048,
    folderId: 'fold-a',
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...over,
  };
}

let wrapper: VueWrapper | null = null;

describe('macOS Photos Gallery (T-021)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetExplorerLayoutPrefs(true);
    resetExplorerGroupDnd();
    resetSpaces();
    useI18n().setLocale('ru');

    albumsMock.mockReset().mockResolvedValue([]);
    detailsMock.mockReset().mockResolvedValue({
      item: mkItem(1, { fileId: 'cov-1', hash: 'hash-cov-1' }),
      meta: null,
      folderPath: [],
      albums: [],
      edit: { description: null, rating: null, favorite: false },
      storage: { hubCopy: 'present', replicas: [] },
    });
    renditionMock.mockReset().mockImplementation(async (hash: string) => `blob:${hash}`);
    resourceFoldersListMock.mockReset().mockResolvedValue({
      own: [
        { id: 'fold-root', name: 'Поездки', parentId: null, role: 'owner', canvasCount: 0, htmlDocumentCount: 0 },
        { id: 'fold-a', name: 'Алтай', parentId: 'fold-root', role: 'owner', canvasCount: 0, htmlDocumentCount: 0 },
        { id: 'fold-b', name: 'Море', parentId: null, role: 'owner', canvasCount: 0, htmlDocumentCount: 0 },
        { id: 'fold-b-sub', name: 'Сочи', parentId: 'fold-b', role: 'owner', canvasCount: 0, htmlDocumentCount: 0 },
      ],
      shared: [],
    });
    getFolderItemsMock.mockReset().mockResolvedValue({
      items: [
        { id: 'f1', name: 'sunset.jpg', kind: 'photo', deletedAt: null },
        { id: 'f-empty', name: '', kind: 'photo', deletedAt: null },
      ],
      nextCursor: null,
    });
    spacesListMock.mockReset().mockResolvedValue({
      spaces: [
        {
          id: 'sp-1',
          name: 'Семья',
          role: 'owner',
          ownerId: 'u1',
          memberCount: 4,
          sourceCount: 2,
          mediaCount: 12,
          coverFileIds: ['cov-1'],
          updatedAt: '',
        },
        {
          id: 'sp-2',
          name: 'Походы',
          role: 'editor',
          ownerId: 'u2',
          memberCount: 2,
          sourceCount: 3,
          updatedAt: '',
        },
      ],
    });
    yandexStatusMock.mockReset().mockResolvedValue({
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'user',
      displayName: 'User',
    });
    yandexListMock.mockReset().mockResolvedValue({ items: [], total: 0 });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = '';
  });

  it('starts the media tree closed, expands branches independently and reveals a targeted folder', async () => {
    vi.stubEnv('VITE_QSPACE_SIDEBAR_MOTION_ENABLED', '1');
    try {
      const { default: GallerySidebar } = await import('./GallerySidebar.vue');
      wrapper = mount(GallerySidebar, { props: { activeSection: 'library' } });
      await flushPromises();
      const qspace = wrapper.get('[data-gallery-tree-group="qspace"] .gs-caret-btn');
      const clouds = wrapper.get('[data-gallery-tree-group="clouds"] .gs-caret-btn');
      expect(qspace.attributes('aria-expanded')).toBe('false');
      expect(clouds.attributes('aria-expanded')).toBe('false');
      expect(wrapper.find('[data-gallery-tree-root="home"]').exists()).toBe(false);
      await qspace.trigger('click');
      const home = wrapper.get('[data-gallery-tree-root="home"] .gs-caret-btn');
      expect(home.attributes('aria-expanded')).toBe('false');
      await home.trigger('click');
      expect(wrapper.find('[data-gallery-folder="fold-root"]').exists()).toBe(true);
      expect(wrapper.find('[data-gallery-folder="fold-a"]').exists()).toBe(false);
      await clouds.trigger('click');
      await qspace.trigger('click');
      expect(wrapper.find('[data-gallery-yandex-root]').exists()).toBe(true);
      expect(wrapper.find('[data-gallery-folder="fold-root"]').exists()).toBe(false);
      await wrapper.setProps({ highlightedFolderId: 'fold-a' });
      await flushPromises();
      expect(wrapper.get('[data-gallery-folder="fold-a"]').classes()).toContain('is-highlighted');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('GallerySidebar renders Фото with counts, ONE unified Spaces (spaces with mini covers and owner marks), Q Space/Clouds hierarchy with auto-collapse & Group DnD', async () => {
    const { default: GallerySidebar } = await import('./GallerySidebar.vue');
    wrapper = mount(GallerySidebar, {
      props: {
        activeSection: 'library',
        highlightedFolderId: 'fold-a',
        highlightedFileId: 'f1',
        counts: { library: 42, photos: 39, people: 2, favorites: 5, recent: 24, videos: 3, trash: 1 },
      },
      attachTo: document.body,
    });
    await flushPromises();
    await flushPromises();

    // Section Фото + live counts
    expect(wrapper.get('[data-gallery-section="library"]').text()).toContain('Медиатека');
    expect(wrapper.get('[data-gallery-section="library"] .gs-meta').text()).toBe('42');
    expect(wrapper.get('[data-gallery-section="photos"]').text()).toContain('Фото');
    expect(wrapper.get('[data-gallery-section="photos"] .gs-meta').text()).toBe('39');
    const peopleRow = wrapper.get('[data-gallery-section="people"]');
    expect(peopleRow.text()).toContain('Люди');
    expect(peopleRow.attributes('aria-disabled')).toBe('true');
    expect(peopleRow.attributes('disabled')).toBeDefined();
    expect(peopleRow.find('.gs-soon-pill').text()).toBe('скоро');
    expect(peopleRow.find('.gs-meta').exists()).toBe(false);
    await peopleRow.trigger('click');
    expect(wrapper.emitted('select-section')).toBeUndefined();
    expect(wrapper.get('[data-gallery-section="favorites"]').text()).toContain('Избранное');
    expect(wrapper.get('[data-gallery-section="recent"]').text()).toContain('Недавние');
    expect(wrapper.get('[data-gallery-section="videos"]').text()).toContain('Видео');
    expect(wrapper.get('[data-gallery-section="trash"]').text()).toContain('Недавно удалённые');
    expect(wrapper.get('[data-gallery-section="trash"] .gs-meta').text()).toBe('1');

    // ONE unified Spaces list backed by useSpaces() (no duplicate data-gallery-space list)
    expect(wrapper.findAll('[data-gallery-space]')).toHaveLength(0);
    expect(wrapper.findAll('[data-gallery-album]')).toHaveLength(2);
    expect(wrapper.get('[data-gallery-album="sp-1"] .gs-meta').text()).toBe('12');
    expect(wrapper.get('[data-gallery-album="sp-2"] .gs-meta').text()).toBe('3');
    const albImg = wrapper.get('[data-gallery-album="sp-1"] .gs-cover img');
    expect(albImg.attributes('src')).toBe('blob:hash-cov-1');

    // No button on the row: sharing is in its right-click menu.
    expect(wrapper.find('[data-share-album="sp-1"]').exists()).toBe(false);

    // Real hierarchy: Q Space -> Доступные мне, Публичные, Домашняя; Clouds -> Yandex Disk, Telegram (soon)
    expect(wrapper.get('[data-gallery-tree-root="shared"]').text()).toContain('Доступные мне');
    expect(wrapper.get('[data-gallery-tree-root="public"]').text()).toContain('Публичные');
    expect(wrapper.get('[data-gallery-tree-root="home"]').text()).toContain('Домашняя');
    expect(wrapper.get('[data-gallery-yandex="/"]').text()).toContain('Яндекс Диск');
    expect(wrapper.get('[data-gallery-cloud="telegram"]').text()).toContain('Telegram');
    expect(wrapper.get('[data-gallery-cloud="telegram"]').text()).toContain('скоро');

    // Auto-highlight of fold-a & ancestor fold-root expanded while fold-b-sub is collapsed
    expect(wrapper.get('[data-gallery-folder="fold-a"]').classes()).toContain('is-highlighted');
    expect(wrapper.find('[data-gallery-folder="fold-b-sub"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('В проводнике');

    // Enabling showFilesInTree renders highlighted file exclusively (suppressing folder highlight) AND never renders empty filename rows
    useExplorerLayoutPrefs().setShowFilesInTree(true);
    await flushPromises();
    await flushPromises();
    expect(wrapper.get('[data-gallery-folder="fold-a"]').classes()).not.toContain('is-highlighted');
    expect(wrapper.get('[data-gallery-tree-file="f1"]').classes()).toContain('is-highlighted');
    expect(wrapper.get('[data-gallery-tree-file="f-empty"] .gs-name').text()).toBe('Без названия');

    // Auto-collapse accordion when switching to fold-b-sub (clearing file highlight)
    await wrapper.setProps({ highlightedFolderId: 'fold-b-sub', highlightedFileId: null });
    await flushPromises();
    expect(wrapper.find('[data-gallery-folder="fold-a"]').exists()).toBe(false);
    expect(wrapper.get('[data-gallery-folder="fold-b-sub"]').classes()).toContain('is-highlighted');

    // Auto-collapse on exit: activeFolderId -> null collapses open folder branches
    await wrapper.setProps({ highlightedFolderId: null, activeFolderId: 'fold-b-sub' });
    await flushPromises();
    expect(wrapper.find('[data-gallery-folder="fold-b-sub"]').exists()).toBe(true);
    await wrapper.setProps({ activeFolderId: null });
    await flushPromises();
    expect(wrapper.find('[data-gallery-folder="fold-b-sub"]').exists()).toBe(false);

    // Selecting album & trash emits expected events
    await wrapper.get('[data-gallery-album="sp-1"] .gs-row-main').trigger('click');
    expect(wrapper.emitted('select-album')![0]).toEqual(['sp-1']);

    await wrapper.get('[data-gallery-section="trash"]').trigger('click');
    expect(wrapper.emitted('select-section')![0]).toEqual(['trash']);
    expect(wrapper.emitted('open-trash')).toHaveLength(1);
    await wrapper.setProps({ activeSection: 'trash' });
    expect(wrapper.get('[data-gallery-section="trash"]').classes()).toContain('active');

    // Group DnD drops onto Favorites, Album, and Folder
    const dnd = useExplorerGroupDnd();
    dnd.startGroupDrag({
      source: 'gallery',
      items: [
        { key: 'photo:f1', id: 'f1', kind: 'photo' },
        { key: 'photo:f2', id: 'f2', kind: 'photo' },
      ],
    });
    await wrapper.get('[data-gallery-section="favorites"]').trigger('drop');
    expect(wrapper.emitted('drop-favorites')![0]).toEqual([['f1', 'f2']]);

    dnd.startGroupDrag({
      source: 'gallery',
      items: [{ key: 'photo:f3', id: 'f3', kind: 'photo' }],
    });
    await wrapper.get('[data-gallery-album="sp-1"]').trigger('drop');
    expect(wrapper.emitted('drop-album')![0]).toEqual(['sp-1', ['f3'], []]);

    dnd.startGroupDrag({
      source: 'gallery',
      items: [{ key: 'photo:f4', id: 'f4', kind: 'photo' }],
    });
    await wrapper.get('[data-gallery-folder="fold-b"]').trigger('drop');
    expect(wrapper.emitted('drop-folder')![0]).toEqual(['fold-b', ['f4'], []]);
  });

  it('GalleryPeopleGrid renders empty state and supports Click vs Ctrl+Click selection', async () => {
    const { default: GalleryPeopleGrid } = await import('./GalleryPeopleGrid.vue');
    wrapper = mount(GalleryPeopleGrid, {
      props: { people: [], selectedIds: [] },
      attachTo: document.body,
    });
    expect(wrapper.get('[data-testid="gallery-people-empty"]').text()).toContain('Люди появятся здесь');

    await wrapper.setProps({
      people: [
        { id: 'p1', name: 'Анна', count: 5, coverHash: 'hp1' },
        { id: 'p2', name: 'Борис', count: 1, coverHash: 'hp2' },
      ],
    });
    await flushPromises();

    expect(wrapper.get('[data-person-id="p1"] .gpg-count').text()).toBe('5 фото');
    expect(wrapper.get('[data-person-id="p2"] .gpg-count').text()).toBe('1 фото');
    useI18n().setLocale('en');
    await nextTick();
    expect(wrapper.get('[data-person-id="p1"] .gpg-count').text()).toBe('5 photos');
    expect(wrapper.get('[data-person-id="p2"] .gpg-count').text()).toBe('1 photo');
    useI18n().setLocale('ru');
    await nextTick();

    await wrapper.get('[data-person-id="p1"]').trigger('click');
    expect(wrapper.emitted('select')![0]).toEqual([['p1']]);

    await wrapper.setProps({ selectedIds: ['p1'] });
    await wrapper.get('[data-person-id="p2"]').trigger('click', { ctrlKey: true });
    expect(wrapper.emitted('select')![1]).toEqual([['p1', 'p2']]);
  });

  it('computeLayout supports square aspectMode with uniform 1:1 grid tiles', () => {
    const items = [
      mkItem(1, { width: 2000, height: 1000 }),
      mkItem(2, { width: 800, height: 1600 }),
      mkItem(3, { width: 1200, height: 900 }),
      mkItem(4, { width: 1000, height: 1000 }),
      mkItem(5, { width: 1600, height: 900 }),
    ];
    const layout = computeLayout({
      groups: [{ key: '2026-10', title: 'Октябрь 2026', count: 5 }],
      units: new Map([['2026-10', unitFromList(items)]]),
      width: 606,
      rowHeight: 150,
      gap: 2,
      collapsedShares: new Set(),
      aspectMode: 'square',
    });
    const tileRows = layout.rows.filter((r) => r.kind === 'tiles');
    expect(tileRows).toHaveLength(2);
    expect(tileRows[0]!.tiles).toHaveLength(4);
    expect(tileRows[1]!.tiles).toHaveLength(1);
    for (const row of tileRows) {
      for (const tl of row.tiles ?? []) {
        expect(Math.abs(tl.width - row.height)).toBeLessThan(0.01);
      }
    }
  });

  it('PhotosFeed supports Ctrl+wheel zoom and Group DnD dragstart', async () => {
    const origW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const origH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });

    try {
      const { default: PhotosFeed } = await import('./PhotosFeed.vue');
      const photosMod = await import('../../api/photos');
      const items = [mkItem(1), mkItem(2), mkItem(3)];
      vi.mocked(photosMod.photosApi.summary).mockResolvedValue({ groups: [{ key: '2026-10', count: 3 }] });
      vi.mocked(photosMod.photosApi.items).mockResolvedValue({ items, nextCursor: null });

      wrapper = mount(PhotosFeed, {
        props: {
          params: { sort: [], levels: ['date'], period: 'month', filter: 'all', shared: true },
          captionOnTile: ['access'],
          selected: new Set(['f1', 'f2']),
          current: 'f1',
        },
        attachTo: document.body,
      });
      await flushPromises();
      await flushPromises();

      const prefs = useExplorerLayoutPrefs();
      const startH = prefs.photoTileH.value;
      wrapper.get('.pf-scroller').element.dispatchEvent(
        new WheelEvent('wheel', { ctrlKey: true, deltaY: -10, bubbles: true, cancelable: true }),
      );
      await nextTick();
      expect(prefs.photoTileH.value).toBeGreaterThan(startH);
      expect(wrapper.emitted('zoom')).toBeTruthy();

      await wrapper.get('[data-file-id="f1"]').trigger('dragstart');
      const dnd = useExplorerGroupDnd();
      expect(dnd.activeDrag.value?.source).toBe('gallery');
      expect(dnd.activeDrag.value?.count).toBe(2);
      expect(dnd.activeDrag.value?.items.map((x) => x.id)).toEqual(['f1', 'f2']);
      await wrapper.get('[data-file-id="f1"]').trigger('dragend');
      expect(dnd.activeDrag.value).toBeNull();
    } finally {
      if (origW) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origW);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
      if (origH) Object.defineProperty(HTMLElement.prototype, 'clientHeight', origH);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
    }
  });

  it('DrivePhotos supports resizable ⓘ panel sash (collapse <160px), shortcut I, and single × clear CSS', async () => {
    const origW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const origH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });

    try {
      const { default: DrivePhotos } = await import('./DrivePhotos.vue');
      const items = [mkItem(1), mkItem(2)];
      const photosMod = await import('../../api/photos');
      vi.mocked(photosMod.photosApi.summary).mockResolvedValue({ groups: [{ key: '2026-10', count: 2 }] });
      vi.mocked(photosMod.photosApi.items).mockResolvedValue({ items, nextCursor: null });

      wrapper = mount(DrivePhotos, {
        attachTo: document.body,
        global: {
          stubs: {
            PhotoPanel: {
              props: ['fileId', 'hideOpenFolder'],
              template: '<aside data-photo-panel :data-file="fileId"></aside>',
            },
          },
        },
      });
      await flushPromises();
      await flushPromises();

      // Unified ExplorerInlineSearch uses type="text" with a single [data-s2-clear] button (no native search cancel button)
      expect(drivePhotosSource).toContain('<ExplorerInlineSearch');
      const searchInput = wrapper.get('[data-s2-input]');
      expect(searchInput.attributes('type')).toBe('text');
      expect(wrapper.findAll('[data-s2-clear]')).toHaveLength(0);
      await searchInput.setValue('закат');
      await nextTick();
      expect(wrapper.findAll('[data-s2-clear]')).toHaveLength(1);
      await wrapper.get('[data-s2-clear]').trigger('click');
      await nextTick();
      expect((searchInput.element as HTMLInputElement).value).toBe('');

      // Toggle info panel with shortcut "I"
      await wrapper.get('[data-drive-photos]').trigger('keydown', { key: 'i' });
      await nextTick();
      expect(wrapper.find('[data-photo-panel]').exists()).toBe(true);
      const panelWrap = wrapper.get('[data-photos-panel-wrap]').element as HTMLElement;
      expect(panelWrap.style.width).toBe('320px');

      // Drag sash wider (leftward dx = +80 -> 400px)
      const sash = wrapper.get('[data-testid="panel-sash"]');
      sash.element.dispatchEvent(new PointerEvent('pointerdown', { clientX: 500, bubbles: true, cancelable: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 420 }));
      await nextTick();
      expect(panelWrap.style.width).toBe('400px');

      // Drag sash narrow (<160px) -> collapses panel
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 700 }));
      window.dispatchEvent(new PointerEvent('pointerup'));
      await nextTick();
      expect(wrapper.find('[data-photo-panel]').exists()).toBe(false);
    } finally {
      if (origW) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origW);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
      if (origH) Object.defineProperty(HTMLElement.prototype, 'clientHeight', origH);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
    }
  });

  it('Batch9 B-041: GallerySidebar supports draggable Yandex files, dropping Yandex files/folders onto Q Space folders & Albums, and refreshYandex()', async () => {
    const { default: GallerySidebar } = await import('./GallerySidebar.vue');
    const { resetYandexDiskStatus, useYandexDisk } = await import('../../composables/useYandexDisk');
    resetYandexDiskStatus();
    spacesAddItemsMock.mockReset().mockResolvedValue({ added: 1 });
    spacesAddYandexFolderMock.mockReset().mockResolvedValue({});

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
    yandexListMock.mockImplementation(async (path: string) => {
      if (path === '/') {
        return {
          path: '/',
          total: 2,
          items: [
            { path: '/Фотокамера', name: 'Фотокамера', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
            { path: '/root.jpg', name: 'root.jpg', type: 'file', size: 1000, mime: 'image/jpeg', mediaType: 'image', md5: 'm1', createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
          ],
        };
      }
      return { path, total: 0, items: [] };
    });

    useExplorerLayoutPrefs().setShowFilesInTree(true);

    wrapper = mount(GallerySidebar, {
      attachTo: document.body,
      props: {
        activeSection: 'library',
        folders: [
          { id: 'f-own', name: 'Личное', parentId: null, role: 'owner' },
          { id: 'f-ro', name: 'Чужое', parentId: null, role: 'read', shared: true },
        ],
        albums: [
          { id: 'alb-1', name: 'Отпуск', count: 1, bytes: 0, createdAt: '', addedAt: '', coverFileIds: [] },
        ],
      },
    });
    await flushPromises();

    // Expand Yandex root to show folder and draggable Yandex file row
    await wrapper.get('[data-gallery-yandex-toggle="/"]').trigger('click');
    await flushPromises();
    const yFileRow = wrapper.get('[data-gallery-yandex-file="/root.jpg"]');
    expect(yFileRow.attributes('draggable')).toBe('true');

    // 1. Drag Yandex file onto Q Space writable folder -> emits drop-folder('f-own', [], [], ['/root.jpg'])
    await yFileRow.trigger('dragstart');
    expect(useExplorerGroupDnd().activeDrag.value?.items[0]).toMatchObject({
      kind: 'yandex-file',
      path: '/root.jpg',
    });
    await wrapper.get('[data-gallery-folder="f-own"]').trigger('drop');
    expect(wrapper.emitted('drop-folder')?.[0]).toEqual(['f-own', [], [], ['/root.jpg']]);

    // 2. Drag Yandex folder onto Q Space Домашняя -> emits drop-folder(null, [], [], ['/Фотокамера'])
    await wrapper.get('[data-gallery-yandex="/Фотокамера"]').trigger('dragstart');
    await wrapper.get('[data-gallery-tree-root="home"]').trigger('drop');
    expect(wrapper.emitted('drop-folder')?.[1]).toEqual([null, [], [], ['/Фотокамера']]);

    // 3. Drag Yandex file onto read-only Q Space folder -> blocked (no emit)
    await wrapper.get('[data-gallery-tree-root="shared"] .gs-caret-btn').trigger('click');
    await nextTick();
    await yFileRow.trigger('dragstart');
    await wrapper.get('[data-gallery-folder="f-ro"]').trigger('drop');
    expect(wrapper.emitted('drop-folder')).toHaveLength(2);

    // 4. Drag Yandex file onto Album -> calls spacesApi.addItems('alb-1', { yandexPaths: ['/root.jpg'] }) & emits album-sources-changed
    await yFileRow.trigger('dragstart');
    await wrapper.get('[data-gallery-album="alb-1"]').trigger('drop');
    await flushPromises();
    expect(spacesAddItemsMock).toHaveBeenCalledWith('alb-1', { yandexPaths: ['/root.jpg'] });
    expect(wrapper.emitted('album-sources-changed')?.[0]).toEqual(['alb-1']);

    // 5. Exposed refreshYandex('/Фотокамера') refreshes node and parent via yandexDisk.list
    const callsBefore = yandexListMock.mock.calls.length;
    await (wrapper.vm as unknown as { refreshYandex: (p?: string) => Promise<void> }).refreshYandex('/Фотокамера');
    expect(yandexListMock.mock.calls.length).toBeGreaterThan(callsBefore);

    resetYandexDiskStatus();
  });

  it('GallerySidebar says why the hub refused a drop onto a Space', async () => {
    const { default: GallerySidebar } = await import('./GallerySidebar.vue');
    const { ApiError } = await import('../../api/client');
    const { useToast } = await import('../../composables/useToast');
    spacesAddItemsMock.mockReset().mockRejectedValue(new ApiError(409, 'Q Hub rule', { code: 'hub_rule_active' }));
    wrapper = mount(GallerySidebar, {
      attachTo: document.body,
      props: {
        activeSection: 'library',
        albums: [{ id: 'alb-1', name: 'Отпуск', count: 1, bytes: 0, createdAt: '', addedAt: '', coverFileIds: [] }],
      },
    });
    await flushPromises();
    await wrapper.get('[data-gallery-album="alb-1"]').trigger('drop', {
      dataTransfer: {
        types: ['application/x-qspace-group'],
        getData: () => JSON.stringify({ source: 'feed', items: [{ key: 'y:/root.jpg', kind: 'yandex-file', path: '/root.jpg', id: '/root.jpg' }], keys: ['y:/root.jpg'], count: 1 }),
      },
    });
    await flushPromises();
    expect(spacesAddItemsMock).toHaveBeenCalled();
    expect(useToast().toasts.value.map((toast) => [toast.type, toast.message])).toContainEqual(['error', 'Q Hub rule']);
  });
});
