// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { COARSE_POINTER } from '../../composables/layoutMedia';
import { runBackHandlers } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';
import { resetExplorerGroupDnd } from '../../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { driveApi, type DriveItem } from '../../api/drive';
import { spacesApi, type SpaceDetails } from '../../api/spaces';
import { yandexDisk, type YandexItem } from '../../api/yandexDisk';
import DriveFileProperties from '../DriveFileProperties.vue';
import DashboardActiveSubfolders from './DashboardActiveSubfolders.vue';
import DashboardFolderFiles from './DashboardFolderFiles.vue';
import DashboardRecentResources from './DashboardRecentResources.vue';
import DashboardResourceCard from './DashboardResourceCard.vue';
import DashboardSpace from './DashboardSpace.vue';
import DashboardYandexDisk from './DashboardYandexDisk.vue';
import ExplorerContextMenu, { type ExplorerContextMenuCreateOption } from './ExplorerContextMenu.vue';
import ExplorerTableView, { type ExplorerTableRow } from './ExplorerTableView.vue';

vi.mock('../../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/drive')>();
  return {
    ...actual,
    downloadDriveFile: vi.fn(),
    driveApi: {
      ...actual.driveApi,
      getFolder: vi.fn().mockResolvedValue(null),
      getFolderItems: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      getThumbLinks: vi.fn().mockResolvedValue({ links: {} }),
      getDownloadLink: vi.fn().mockResolvedValue({ url: '/api/drive/files/f-1?token=t', expiresAt: '' }),
      getFileMeta: vi.fn().mockResolvedValue({
        id: 'f-1',
        name: 'Report.pdf',
        mime: 'application/pdf',
        sizeBytes: 2048,
        createdAt: '2026-11-01T10:00:00Z',
        updatedAt: '2026-11-10T10:00:00Z',
        replicas: [],
        hubCopy: true,
      }),
      listDevices: vi.fn().mockResolvedValue([]),
    },
  };
});

vi.mock('../../api/spaces', () => ({
  spacesApi: {
    get: vi.fn(),
    feed: vi.fn(),
    feedTypes: vi.fn().mockResolvedValue({ types: [] }),
    yandexDownload: vi.fn(),
  },
}));

vi.mock('../../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/yandexDisk')>();
  return {
    ...actual,
    downloadYandexLink: vi.fn(),
    yandexDisk: {
      ...actual.yandexDisk,
      list: vi.fn(),
      downloadLink: vi.fn().mockResolvedValue({ href: 'https://disk.yandex.ru/d/test' }),
    },
  };
});

vi.mock('../../composables/useYandexDisk', () => ({
  useYandexDisk: () => ({
    status: ref({ enabled: true, connected: true, reconnectRequired: false, displayName: 'Vlad', login: 'vlad', email: null, avatarUrl: null }),
    load: vi.fn().mockResolvedValue(null),
    noteError: vi.fn(),
  }),
}));

vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({
    spaces: ref([]),
    loaded: ref(true),
    load: vi.fn().mockResolvedValue([]),
  }),
}));

enableAutoUnmount(afterEach);

function stubMatchMedia(matching: Set<string>) {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: matching.has(query),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
}

function makeSpaceDetails(overrides: Partial<SpaceDetails> = {}): SpaceDetails {
  return {
    id: 'space-1',
    name: 'Алтай',
    role: 'owner',
    owner: { id: 'u-1', name: 'Влад', email: 'vlad@example.com' },
    members: [],
    sources: [
      {
        id: 'src-1',
        kind: 'qspace',
        title: 'Горы',
        folderId: 'folder-1',
        yandexPath: null,
        addedBy: { id: 'u-1', name: 'Влад' },
        syncedAt: null,
        syncError: null,
        itemCount: 1,
      },
    ],
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-10T10:00:00Z',
    ...overrides,
  };
}

describe('Mobile touch explorer interactions & bottom sheets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetExplorerGroupDnd();
    resetExplorerLayoutPrefs(true);
    useI18n().setLocale('ru');
    stubMatchMedia(new Set());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('DashboardActiveSubfolders: 1-tap opens on coarse touch, disables draggable, exposes ⋯ trigger, and keeps desktop 2-click', async () => {
    // Desktop
    stubMatchMedia(new Set());
    const desktopWrapper = mount(DashboardActiveSubfolders, {
      props: {
        subfolders: [{ id: 'sub-1', name: 'Photos', count: 3 }],
        activeFolderEmpty: false,
        hasActiveFilter: false,
        isOwner: true,
        formatDate: () => '10 нояб.',
      },
    });
    const desktopTile = desktopWrapper.get('.subfolder-card');
    expect(desktopTile.attributes('draggable')).toBe('true');
    await desktopTile.trigger('click');
    expect(desktopWrapper.emitted('select')).toBeUndefined();
    expect(desktopWrapper.emitted('select-item')).toHaveLength(1);
    await desktopTile.trigger('dblclick');
    expect(desktopWrapper.emitted('select')).toEqual([['sub-1']]);

    // Coarse touch
    stubMatchMedia(new Set([COARSE_POINTER]));
    const touchWrapper = mount(DashboardActiveSubfolders, {
      props: {
        subfolders: [{ id: 'sub-1', name: 'Photos', count: 3 }],
        activeFolderEmpty: false,
        hasActiveFilter: false,
        isOwner: true,
        formatDate: () => '10 нояб.',
        selectedKeys: [],
      },
    });
    const touchTile = touchWrapper.get('.subfolder-card');
    expect(touchTile.attributes('draggable')).toBeUndefined();

    await touchTile.trigger('click');
    expect(touchWrapper.emitted('select')).toEqual([['sub-1']]);

    await touchWrapper.setProps({ selectedKeys: ['folder:sub-1'] });
    await touchTile.trigger('click');
    expect(touchWrapper.emitted('select-item')).toHaveLength(1);

    await touchWrapper.get('[data-subfolder-menu="sub-1"]').trigger('click');
    expect(touchWrapper.emitted('contextmenu')).toHaveLength(1);
    expect(touchWrapper.emitted('select')).toHaveLength(1);
  });

  it('DashboardRecentResources: 1-tap opens on coarse touch, toggles when hasSelection, disables draggable, and opens ⋯ menu', async () => {
    stubMatchMedia(new Set([COARSE_POINTER]));
    const item = { id: 'c-1', type: 'canvas', title: 'План', openedAt: Date.now() };
    const wrapper = mount(DashboardRecentResources, {
      props: {
        items: [item],
        recentViewMode: 'grid',
        isLoggedIn: true,
        hasSelection: false,
        selectionKey: (it: any) => `${it.type}:${it.id}`,
        isSelected: () => false,
        folderPath: () => null,
        formatOpenedAt: () => 'сегодня',
        formatMobileDate: () => '10.11',
      },
    });

    const card = wrapper.get('[data-select-key="canvas:c-1"]');
    expect(card.attributes('draggable')).toBeUndefined();

    await card.trigger('click');
    expect(wrapper.emitted('open')).toEqual([[item]]);

    await wrapper.setProps({ hasSelection: true });
    await card.trigger('click');
    expect(wrapper.emitted('toggle')).toEqual([[item]]);

    await card.get('.card-manage').trigger('click');
    expect(wrapper.emitted('contextmenu')).toHaveLength(1);
  });

  it('DashboardFolderFiles: 1-tap opens on coarse touch, disables draggable, and renders ⋯ on all file kinds', async () => {
    const imgFile: DriveItem = {
      kind: 'photo',
      id: 'f-img',
      name: 'photo.jpg',
      mime: 'image/jpeg',
      sizeBytes: 1000,
      sortDate: '2026-11-10T10:00:00Z',
      updatedAt: '2026-11-10T10:00:00Z',
      ownerId: 'u-1',
      folderId: 'folder-1',
    };
    const mdFile: DriveItem = {
      kind: 'file',
      id: 'f-md',
      name: 'notes.md',
      mime: 'text/markdown',
      sizeBytes: 300,
      sortDate: '2026-11-10T10:00:00Z',
      updatedAt: '2026-11-10T10:00:00Z',
      ownerId: 'u-1',
      folderId: 'folder-1',
    };
    vi.mocked(driveApi.getFolderItems).mockImplementation(async (_folderId, params) => {
      if (params?.slice === 'media') return { items: [imgFile], nextCursor: null };
      return { items: [mdFile], nextCursor: null };
    });

    // Desktop B-030 check
    stubMatchMedia(new Set());
    const desktopWrapper = mount(DashboardFolderFiles, {
      props: { folderId: 'folder-1', selectable: true, selectedKeys: [] },
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();
    const desktopImg = desktopWrapper.get('[data-folder-file="f-img"]');
    expect(desktopImg.attributes('draggable')).toBe('true');
    expect(desktopImg.find('[data-folder-file-menu="f-img"]').exists()).toBe(true);
    await desktopImg.trigger('click');
    expect(desktopWrapper.emitted('open-image')).toBeUndefined();
    expect(desktopWrapper.emitted('select-item')).toHaveLength(1);

    // Coarse touch check
    stubMatchMedia(new Set([COARSE_POINTER]));
    const touchWrapper = mount(DashboardFolderFiles, {
      props: { folderId: 'folder-1', selectable: true, selectedKeys: [] },
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();
    const touchImg = touchWrapper.get('[data-folder-file="f-img"]');
    const touchMd = touchWrapper.get('[data-folder-file="f-md"]');
    expect(touchImg.attributes('draggable')).toBeUndefined();

    await touchImg.trigger('click');
    expect(touchWrapper.emitted('open-image')).toEqual([[imgFile]]);

    await touchMd.get('[data-folder-file-menu="f-md"]').trigger('click');
    expect(touchWrapper.emitted('contextmenu')?.[0]?.[1]).toEqual(mdFile);

    await touchWrapper.setProps({ selectedKeys: ['drive-file:f-img'] });
    await touchMd.trigger('click');
    expect(touchWrapper.emitted('toggle-select')).toEqual([['drive-file:f-md']]);
  });

  it('DashboardResourceCard: 1-tap opens on coarse touch, toggles selection when selectedKeys non-empty, disables draggable, preserves desktop B-030', async () => {
    const baseProps = {
      resource: { id: 'c-1', title: 'Roadmap', updatedAt: '2026-11-10T10:00:00Z' },
      kind: 'canvas',
      titleFallback: 'Untitled',
      iconLabel: 'Canvas',
      selectLabel: 'Select',
      dateLabel: '10 нояб.',
      mobileDateLabel: '10.11',
      selectKey: 'canvas:c-1',
      selectable: true,
      draggable: true,
      menuId: 'c-1',
    };

    stubMatchMedia(new Set());
    const desktop = mount(DashboardResourceCard, { props: baseProps });
    expect(desktop.get('[data-select-key="canvas:c-1"]').attributes('draggable')).toBe('true');
    await desktop.get('[data-select-key="canvas:c-1"]').trigger('click');
    expect(desktop.emitted('select')).toHaveLength(1);
    expect(desktop.emitted('open')).toBeUndefined();

    stubMatchMedia(new Set([COARSE_POINTER]));
    const touch = mount(DashboardResourceCard, { props: { ...baseProps, selectedKeys: [] } });
    expect(touch.get('[data-select-key="canvas:c-1"]').attributes('draggable')).toBe('false');
    await touch.get('[data-select-key="canvas:c-1"]').trigger('click');
    expect(touch.emitted('open')).toHaveLength(1);

    await touch.setProps({ selectedKeys: ['canvas:other'] });
    await touch.get('[data-select-key="canvas:c-1"]').trigger('click');
    expect(touch.emitted('toggle-select')).toHaveLength(1);
  });

  it('ExplorerTableView: 1-tap opens on coarse touch, supports long-press selection + ⋯ button, disables draggable, preserves desktop B-030', async () => {
    const rows: ExplorerTableRow[] = [
      { key: 'dir:f1', id: 'f1', kind: 'folder', name: 'Folder', isFolder: true, raw: {} },
      { key: 'file:a', id: 'a', kind: 'file', name: 'Alpha.pdf', sizeBytes: 1024, isFolder: false, raw: {} },
    ];

    stubMatchMedia(new Set());
    const desktop = mount(ExplorerTableView, { props: { rows } });
    expect(desktop.get('[data-row-key="file:a"]').attributes('draggable')).toBe('true');
    await desktop.get('[data-row-key="file:a"]').trigger('click');
    expect(desktop.emitted('open')).toBeUndefined();
    expect(desktop.emitted('update:selectedKeys')?.[0]).toEqual([['file:a']]);

    vi.useFakeTimers();
    stubMatchMedia(new Set([COARSE_POINTER]));
    const touch = mount(ExplorerTableView, { props: { rows, selectedKeys: [] } });
    const rowEl = touch.get('[data-row-key="file:a"]');
    expect(rowEl.attributes('draggable')).toBe('false');

    // 1-tap opens when nothing is selected
    await rowEl.trigger('click');
    expect(touch.emitted('open')?.[0]?.[0]).toMatchObject({ key: 'file:a' });

    // Long-press enters multi-select and swallows trailing click
    const lpEv = new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 });
    Object.defineProperty(lpEv, 'pointerType', { value: 'touch' });
    rowEl.element.dispatchEvent(lpEv);
    vi.advanceTimersByTime(430);
    await nextTick();
    expect(touch.emitted('update:selectedKeys')?.[0]).toEqual([['file:a']]);
    await rowEl.trigger('click');
    expect(touch.emitted('open')).toHaveLength(1);

    // Clicking ⋯ row button emits contextmenu
    await touch.get('[data-row-menu="dir:f1"]').trigger('click');
    expect(touch.emitted('contextmenu')?.[0]?.[1]).toMatchObject({ key: 'dir:f1' });

    // Touch tap while selection active toggles item
    await touch.setProps({ selectedKeys: ['file:a'] });
    await touch.get('[data-row-key="dir:f1"]').trigger('click');
    expect(touch.emitted('update:selectedKeys')?.[2]).toEqual([['file:a', 'dir:f1']]);
  });

  it('ExplorerContextMenu: renders mobile bottom sheet with inline Создать/В Space drill-down, ← Назад, and LIFO Back', async () => {
    stubMatchMedia(new Set([COARSE_POINTER]));
    const createOptions: ExplorerContextMenuCreateOption[] = [
      { id: 'folder', label: 'Папка', icon: 'folder' },
      { id: 'markdown', label: 'Markdown', icon: 'markdown' },
    ];
    const wrapper = mount(ExplorerContextMenu, {
      attachTo: document.body,
      props: {
        open: true,
        x: 120,
        y: 160,
        items: [{ key: 'drive-file:f-1', id: 'f-1', name: 'Photo.jpg', kind: 'drive-file' }],
        canCreate: true,
        createOptions,
        canAlbum: true,
        albums: [{ id: 'alb-1', name: 'Отпуск', active: true }],
      },
    });
    await nextTick();

    const menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.attributes('data-ctx-sheet')).toBe('true');
    expect(menu.classes()).toContain('is-sheet');
    expect(wrapper.find('[data-ctx-backdrop]').exists()).toBe(true);
    expect((menu.element as HTMLElement).style.left).toBe('');

    // Inline drill-down into Создать (NO teleported flyout in body)
    await menu.get('[data-ctx-action="create-submenu"]').trigger('click');
    await nextTick();
    expect(document.body.querySelector('.explorer-ctx-flyout')).toBeNull();
    expect(menu.find('[data-ctx-create-list]').exists()).toBe(true);
    expect(menu.find('[data-ctx-create-option="folder"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-back]').exists()).toBe(true);

    // LIFO Back step 1: exits submenu back to root sheet
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect(menu.find('[data-ctx-create-list]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="add-to-album"]').exists()).toBe(true);
    expect(wrapper.emitted('close')).toBeUndefined();

    // Inline drill-down into В Space, then ← Назад button returns to root
    await menu.get('[data-ctx-action="add-to-album"]').trigger('click');
    await nextTick();
    expect(document.body.querySelector('.explorer-ctx-flyout')).toBeNull();
    expect(menu.find('[data-ctx-album-list]').exists()).toBe(true);
    expect(menu.find('[data-ctx-album="alb-1"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-new-album]').exists()).toBe(true);

    await menu.get('[data-ctx-back]').trigger('click');
    await nextTick();
    expect(menu.find('[data-ctx-album-list]').exists()).toBe(false);

    // LIFO Back step 2 on root sheet closes the menu
    expect(runBackHandlers()).toBe(true);
    expect(wrapper.emitted('close')).toHaveLength(1);

    // Backdrop click also closes menu
    await wrapper.get('[data-ctx-backdrop]').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('DashboardSpace: 1-tap opens folders/items on coarse touch, wires :drive-path to DriveFileProperties, and registers LIFO Back', async () => {
    stubMatchMedia(new Set([COARSE_POINTER]));
    vi.mocked(spacesApi.get).mockResolvedValue(makeSpaceDetails());
    vi.mocked(spacesApi.feed).mockResolvedValue({
      items: [
        {
          key: 'q:file:f-1',
          sourceId: 'src-1',
          origin: 'qspace',
          kind: 'file',
          id: 'f-1',
          path: null,
          name: 'Отчёт.pdf',
          mime: 'application/pdf',
          mediaType: null,
          size: 2048,
          updatedAt: '2026-11-08T10:00:00Z',
          addedBy: { id: 'u-1', name: 'Влад' },
          previewUrl: null,
        },
        {
          key: 'q:canvas:c-1',
          sourceId: null,
          origin: 'qspace',
          kind: 'canvas',
          id: 'c-1',
          path: null,
          name: 'Схема',
          mime: null,
          mediaType: null,
          size: null,
          updatedAt: '2026-11-09T10:00:00Z',
          addedBy: { id: 'u-1', name: 'Влад' },
          previewUrl: null,
        },
      ],
      offset: 0,
      limit: 60,
      nextOffset: null,
    });

    const wrapper = mount(DashboardSpace, {
      attachTo: document.body,
      props: {
        spaceId: 'space-1',
        meId: 'u-1',
        hierarchical: true,
        viewMode: 'grid',
        folderOptions: [{ id: 'folder-1', name: 'Горы', depth: 0, path: 'Походы' }],
        selectedKeys: [],
      },
    });
    await flushPromises();

    // Folder tile: draggable disabled on coarse, 1-tap emits navigate-space-folder
    const folderCard = wrapper.get('[data-space-folder="folder-1"]');
    expect(folderCard.attributes('draggable')).toBeUndefined();
    await folderCard.trigger('click');
    expect(wrapper.emitted('navigate-space-folder')).toEqual([[{ folderId: 'folder-1', yandexSourceId: null, yandexSubpath: null }]]);

    // Document card: draggable disabled on coarse, 1-tap emits open
    const docCard = wrapper.get('[data-space-item="q:canvas:c-1"]');
    expect(docCard.attributes('draggable')).toBe('false');
    await docCard.trigger('click');
    expect(wrapper.emitted('open')).toEqual([['canvas', 'c-1']]);

    // Open file context menu via ⋯ button -> Properties -> passes :drive-path="Походы/Горы/Отчёт.pdf"
    await wrapper.setProps({ hierarchical: false });
    await nextTick();
    await wrapper.get('[data-space-file-menu="q:file:f-1"]').trigger('click');
    await nextTick();
    await wrapper.get('[data-explorer-context-menu] [data-ctx-action="properties"]').trigger('click');
    expect(wrapper.findComponent(ExplorerContextMenu).emitted('properties')).toEqual([
      [expect.objectContaining({ id: 'f-1', kind: 'file' })],
    ]);
    await flushPromises();
    await vi.waitFor(() => {
      expect(wrapper.find('[data-properties-backdrop]').exists()).toBe(true);
    }, { timeout: 5000 });

    const propsModal = wrapper.findComponent(DriveFileProperties);
    expect(propsModal.exists()).toBe(true);
    expect(propsModal.props('drivePath')).toBe('Походы/Горы/Отчёт.pdf');

    // Back handler closes DriveFileProperties
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect(wrapper.find('[data-properties-backdrop]').exists()).toBe(false);
  });

  it('DashboardYandexDisk: 1-tap opens folders/files on coarse touch, ⋯ opens bottom sheet on touch vs card-menu on desktop, and disables draggable', async () => {
    const yDir: YandexItem = {
      path: '/Trips',
      name: 'Trips',
      type: 'dir',
      size: null,
      mime: null,
      mediaType: null,
      md5: null,
      createdAt: '2026-11-10T10:00:00Z',
      modifiedAt: '2026-11-10T10:00:00Z',
      publicUrl: null,
      previewUrl: null,
    };
    const yFile: YandexItem = {
      path: '/notes.md',
      name: 'notes.md',
      type: 'file',
      size: 256,
      mime: 'text/markdown',
      mediaType: 'document',
      md5: null,
      createdAt: '2026-11-10T10:00:00Z',
      modifiedAt: '2026-11-10T10:00:00Z',
      publicUrl: null,
      previewUrl: null,
    };
    vi.mocked(yandexDisk.list).mockResolvedValue({
      item: { ...yDir, path: '/', name: 'Disk' },
      items: [yDir, yFile],
      total: 2,
      offset: 0,
      limit: 50,
    });

    stubMatchMedia(new Set([COARSE_POINTER]));
    const wrapper = mount(DashboardYandexDisk, {
      attachTo: document.body,
      props: { path: '/', viewMode: 'grid', selectedKeys: [] },
    });
    await flushPromises();

    const dirCard = wrapper.get('[data-yandex-subfolder="/Trips"]');
    const fileCard = wrapper.get('[data-yandex-file="/notes.md"]');
    expect(dirCard.attributes('draggable')).toBe('false');
    expect(fileCard.attributes('draggable')).toBe('false');

    await dirCard.trigger('click');
    expect(wrapper.emitted('navigate')?.[0]).toEqual(['/Trips']);

    await fileCard.trigger('click');
    expect(wrapper.emitted('open-markdown')?.[0]).toEqual([yFile]);

    // ⋯ on file opens ExplorerContextMenu bottom sheet on touch (not inline .card-menu)
    await fileCard.get('[data-yandex-file-menu="/notes.md"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-explorer-context-menu][data-ctx-sheet="true"]').exists()).toBe(true);
    expect(fileCard.find('.card-menu').exists()).toBe(false);
  });
});
