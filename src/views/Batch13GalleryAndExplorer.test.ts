// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from '../api/drive';
import { spacesApi } from '../api/spaces';
import { uploadYandexFile, yandexDisk } from '../api/yandexDisk';
import { resetExplorerGroupDnd } from '../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { useI18n } from '../composables/useI18n';
import { resetSpaces } from '../composables/useSpaces';
import { resetYandexDiskStatus, useYandexDisk } from '../composables/useYandexDisk';
import DashboardYandexDisk from '../components/dashboard/DashboardYandexDisk.vue';
import DashboardMediaViewer from '../components/dashboard/DashboardMediaViewer.vue';
import DashboardSpace from '../components/dashboard/DashboardSpace.vue';
import ExplorerContextMenu from '../components/dashboard/ExplorerContextMenu.vue';
import GalleryUploadFolderPicker from '../components/photos/GalleryUploadFolderPicker.vue';
import TabsButton from '../components/tabs/TabsButton.vue';
import DashboardView from './DashboardView.vue';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
  registerPlugin: vi.fn(() => ({})),
}));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })),
  },
}));
vi.mock('../tabs/flag', () => ({
  tabsEnabled: () => true,
}));
vi.mock('../dashboard/archive', () => ({
  buildZip: vi.fn(async () => new Blob()),
  canvasFileContent: vi.fn(() => '{}'),
  safeFileName: vi.fn((s: string) => s || 'untitled'),
  saveBlob: vi.fn(),
  splitFileName: vi.fn((name: string) => ({ base: name, ext: '' })),
  textDocumentFileContent: vi.fn(() => ''),
  uniqueFileName: vi.fn((base: string, ext: string) => `${base}.${ext}`),
}));
vi.mock('../documents/markdown-viewer', () => ({
  fetchMarkdownTextFromUrl: vi.fn(async () => ''),
  renderMarkdownSafeHtml: vi.fn((md: string) => md),
}));

const push = vi.fn();
const replace = vi.fn();
const dashboardRoute = { query: {} as Record<string, unknown> };

vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace, currentRoute: { value: dashboardRoute } }),
  useRoute: () => dashboardRoute,
  onBeforeRouteLeave: vi.fn(),
}));

vi.mock('../api/client', () => ({
  API_BASE: '',
  onAuthCleared: vi.fn(),
  accessRequests: { incoming: vi.fn().mockResolvedValue([]) },
  canvas: {
    create: vi.fn(),
    get: vi.fn().mockResolvedValue({ canvas: { id: 'c1', title: 'Canvas 1', visibility: 'private' }, role: 'owner' }),
    list: vi.fn().mockResolvedValue({
      own: [{ id: 'c1', title: 'Canvas 1', folderId: 'folder-home', updatedAt: '2026-11-20T10:00:00Z' }],
      shared: [],
      public: [],
      welcome: null,
    }),
    permissions: vi.fn().mockResolvedValue([]),
    revoke: vi.fn().mockResolvedValue({}),
    share: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({ id: 'c1' }),
  },
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'vlad@example.com', name: 'Vlad' })),
  htmlDocuments: {
    create: vi.fn(),
    delete: vi.fn(),
    duplicate: vi.fn(),
    get: vi.fn(),
    list: vi.fn().mockResolvedValue({ documents: [] }),
    permissions: vi.fn().mockResolvedValue([]),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
    revoke: vi.fn().mockResolvedValue({}),
    share: vi.fn().mockResolvedValue({}),
    transferOwnership: vi.fn(),
    update: vi.fn().mockResolvedValue({ id: 'h1' }),
  },
  interactiveTemplates: {
    list: vi.fn().mockResolvedValue({ templates: [] }),
    create: vi.fn(),
    delete: vi.fn(),
    get: vi.fn(),
    permissions: vi.fn().mockResolvedValue([]),
    revoke: vi.fn().mockResolvedValue({}),
    share: vi.fn().mockResolvedValue({}),
    update: vi.fn(),
  },
  recentResources: {
    list: vi.fn().mockResolvedValue([]),
    markOpened: vi.fn().mockResolvedValue({}),
  },
  textDocuments: {
    create: vi.fn(),
    replaceContent: vi.fn(),
    delete: vi.fn(),
    duplicate: vi.fn(),
    get: vi.fn(),
    list: vi.fn().mockResolvedValue({ documents: [] }),
    permissions: vi.fn().mockResolvedValue([]),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
    revoke: vi.fn().mockResolvedValue({}),
    share: vi.fn().mockResolvedValue({}),
    transferOwnership: vi.fn(),
    update: vi.fn().mockResolvedValue({ id: 'td1' }),
  },
  isAdmin: vi.fn(() => false),
  refreshCurrentUserRole: vi.fn().mockResolvedValue(false),
  isAuthenticated: vi.fn(() => true),
  MAX_DESCRIPTION_LENGTH: 2000,
  resourceFolders: {
    create: vi.fn().mockResolvedValue({ id: 'folder-created', name: 'Created' }),
    moveFolder: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
    list: vi.fn().mockResolvedValue({
      own: [
        {
          id: 'folder-home',
          name: 'Q Disk',
          role: 'owner',
          parentId: null,
          canvases: [{ id: 'c1', title: 'Canvas 1', folderId: 'folder-home', updatedAt: '2026-11-20T10:00:00Z' }],
          htmlDocuments: [],
          textDocuments: [],
          interactiveTemplates: [],
        },
        {
          id: 'folder-photos',
          name: 'Отпуск',
          role: 'owner',
          parentId: null,
          canvases: [],
          htmlDocuments: [],
          textDocuments: [],
        },
      ],
      shared: [
        {
          id: 'folder-ro',
          name: 'Чужая',
          role: 'read',
          parentId: null,
          canvases: [],
          htmlDocuments: [],
          textDocuments: [],
        },
      ],
    }),
    move: vi.fn().mockResolvedValue({}),
    permissions: vi.fn().mockResolvedValue([]),
    rename: vi.fn().mockResolvedValue({}),
    reorder: vi.fn().mockResolvedValue({}),
    revoke: vi.fn().mockResolvedValue({}),
    share: vi.fn().mockResolvedValue({}),
  },
  tags: { list: vi.fn().mockResolvedValue({ tags: [] }) },
}));

vi.mock('../api/drive', async () => {
  const actual = await vi.importActual<typeof import('../api/drive')>('../api/drive');
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFolderFileCounts: vi.fn().mockResolvedValue({ counts: { 'folder-home': 1 } }),
      getFolder: vi.fn().mockResolvedValue(null),
      getFolderItems: vi.fn().mockResolvedValue({
        items: [
          {
            kind: 'file',
            id: 'df-1',
            name: 'plan.pdf',
            mime: 'application/pdf',
            sizeBytes: 2048,
            folderId: 'folder-home',
            parentId: 'folder-home',
            updatedAt: '2026-11-20T12:00:00Z',
          },
          {
            kind: 'file',
            id: 'df-img',
            name: 'sunset.jpg',
            mime: 'image/jpeg',
            sizeBytes: 4096,
            folderId: 'folder-home',
            parentId: 'folder-home',
            updatedAt: '2026-11-20T12:05:00Z',
          },
        ],
        nextCursor: null,
      }),
      moveFile: vi.fn().mockResolvedValue({}),
      getThumbLinks: vi.fn().mockResolvedValue({ links: {} }),
      getDownloadLink: vi.fn().mockResolvedValue({ url: '/download/df-1' }),
      listDevices: vi.fn().mockResolvedValue([]),
      uploadFile: vi.fn((_folderId, file, onProgress) => {
        if (typeof onProgress === 'function') onProgress(100);
        return {
          promise: Promise.resolve({ items: [{ id: `uploaded-${file.name}`, name: file.name, kind: 'file' }] }),
          abort: vi.fn(),
        };
      }),
    },
  };
});

vi.mock('../api/spaces', () => ({
  spacesApi: {
    list: vi.fn().mockResolvedValue({
      spaces: [
        { id: 'alb-1', name: 'Семья', role: 'owner', ownerId: 'user-1', memberCount: 1, sourceCount: 0, updatedAt: '' },
      ],
    }),
    get: vi.fn(async (id: string) => ({
      id,
      name: id === 'alb-1' ? 'Семья' : 'Поделиться',
      role: 'owner',
      owner: { id: 'user-1', name: 'Vlad', email: 'vlad@example.com' },
      members: [],
      sources: [],
      createdAt: '',
      updatedAt: '',
    })),
    rename: vi.fn(),
    create: vi.fn().mockResolvedValue({
      id: 'share-unlisted-1',
      name: 'Поделиться',
      role: 'owner',
      ownerId: 'user-1',
      memberCount: 1,
      sourceCount: 0,
      updatedAt: '',
    }),
    addItems: vi.fn().mockResolvedValue({ added: 1 }),
    removeItems: vi.fn().mockResolvedValue({ removed: 1 }),
    remove: vi.fn(),
    removeMember: vi.fn(),
    addQspaceFolder: vi.fn().mockResolvedValue({}),
    addYandexFolder: vi.fn().mockResolvedValue({}),
    removeSource: vi.fn(),
    feed: vi.fn().mockResolvedValue({ items: [], offset: 0, limit: 200, nextOffset: null }),
    feedTypes: vi.fn().mockResolvedValue({ types: [] }),
    yandexDownload: vi.fn(),
  },
}));

vi.mock('../api/photos', async () => {
  const actual = await vi.importActual<typeof import('../api/photos')>('../api/photos');
  return {
    ...actual,
    photosApi: {
      ...actual.photosApi,
      feed: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      summary: vi.fn().mockResolvedValue({ groups: [] }),
      edit: vi.fn().mockResolvedValue({}),
      details: vi.fn().mockResolvedValue({
        item: {
          fileId: 'p-99',
          hash: 'h-99',
          name: 'deep.jpg',
          mime: 'image/jpeg',
          kind: 'image',
          width: 1920,
          height: 1080,
          durationMs: null,
          takenAt: '2026-10-10T10:00:00Z',
          localTakenAt: '2026-10-10T10:00:00',
          folderId: 'folder-home',
          albumIds: [],
          favorite: false,
          processed: true,
        },
        meta: null,
        folderPath: [],
        albums: [],
        edit: { description: null, rating: null, favorite: false },
        storage: { hubCopy: 'present', replicas: [] },
      }),
    },
  };
});

vi.mock('../api/yandexDisk', async () => {
  const actual = await vi.importActual<typeof import('../api/yandexDisk')>('../api/yandexDisk');
  return {
    ...actual,
    downloadYandexLink: vi.fn(),
    uploadYandexFile: vi.fn((path: string, file: File, onProgress?: (p: number) => void) => {
      if (typeof onProgress === 'function') onProgress(100);
      return {
        promise: Promise.resolve({
          path,
          name: file.name,
          type: 'file',
          size: file.size,
          mime: file.type || 'application/octet-stream',
          mediaType: 'image',
          md5: null,
          createdAt: null,
          modifiedAt: null,
          publicUrl: null,
          previewUrl: null,
        }),
        abort: vi.fn(),
      };
    }),
    yandexDisk: {
      ...actual.yandexDisk,
      status: vi.fn().mockResolvedValue({
        enabled: true,
        connected: true,
        reconnectRequired: false,
        login: 'vlad',
        displayName: 'Vlad',
      }),
      list: vi.fn().mockResolvedValue({
        path: '/',
        items: [
          {
            path: '/Фото',
            name: 'Фото',
            type: 'dir',
            size: null,
            mime: null,
            mediaType: null,
            md5: null,
            createdAt: null,
            modifiedAt: null,
            publicUrl: null,
            previewUrl: null,
          },
          {
            path: '/a.jpg',
            name: 'a.jpg',
            type: 'file',
            size: 1200,
            mime: 'image/jpeg',
            mediaType: 'image',
            md5: 'm1',
            createdAt: '2026-08-01T10:00:00Z',
            modifiedAt: '2026-08-01T10:00:00Z',
            publicUrl: null,
            previewUrl: null,
          },
          {
            path: '/b.jpg',
            name: 'b.jpg',
            type: 'file',
            size: 2400,
            mime: 'image/jpeg',
            mediaType: 'image',
            md5: 'm2',
            createdAt: '2026-08-02T10:00:00Z',
            modifiedAt: '2026-08-02T10:00:00Z',
            publicUrl: null,
            previewUrl: null,
          },
        ],
        total: 3,
      }),
      listMedia: vi.fn().mockResolvedValue([]),
      listMediaPage: vi.fn().mockResolvedValue({ items: [], offset: 0, limit: 120, hasMore: false, nextCursor: null }),
      publish: vi.fn().mockResolvedValue({ publicUrl: 'https://disk.yandex.ru/i/abc' }),
      unpublish: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue({}),
      mkdir: vi.fn().mockResolvedValue({}),
      move: vi.fn().mockResolvedValue({}),
      importToQspace: vi.fn().mockResolvedValue({ imported: [] }),
      exportFromQspace: vi.fn().mockResolvedValue({ exported: [] }),
    },
  };
});

enableAutoUnmount(afterEach);

function mountDashboard() {
  return mount(DashboardView, {
    attachTo: document.body,
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        Teleport: true,
        AuthModal: true,
        CreateFolderModal: true,
        DriveFilePropertiesModal: true,
        FolderPropertiesModal: true,
        ItemShareModal: true,
        AlbumShareModal: true,
        DashboardMediaViewer: true,
        MarkdownPreviewModal: true,
        WorkspaceAddDialog: true,
        WorkspaceToolbar: true,
        DriveTrashView: true,
        YandexFolderPickerModal: true,
      },
    },
  });
}

describe('Batch 13 — B-059, B-060, B-061 Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    dashboardRoute.query = {};
    resetExplorerGroupDnd();
    resetExplorerLayoutPrefs(true);
    resetSpaces();
    resetYandexDiskStatus();
    useI18n().setLocale('ru');
    if (typeof window.ResizeObserver === 'undefined') {
      (window as unknown as Record<string, unknown>).ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it('B-060: GalleryUploadFolderPicker filters out read-only Q Space folders, expands Yandex folders, and confirms destination', async () => {
    vi.mocked(yandexDisk.list).mockResolvedValueOnce({
      item: {
        path: '/',
        name: '/',
        type: 'dir',
        size: null,
        mime: null,
        mediaType: null,
        md5: null,
        createdAt: null,
        modifiedAt: null,
        publicUrl: null,
        previewUrl: null,
      },
      offset: 0,
      limit: 100,
      items: [
        {
          path: '/Камера',
          name: 'Камера',
          type: 'dir',
          size: null,
          mime: null,
          mediaType: null,
          md5: null,
          createdAt: null,
          modifiedAt: null,
          publicUrl: null,
          previewUrl: null,
        },
      ],
      total: 1,
    });

    const w = mount(GalleryUploadFolderPicker, {
      props: {
        folders: [
          { id: 'f-own', name: 'Мои фото', parentId: null, role: 'owner' },
          { id: 'f-ro', name: 'Только чтение', parentId: null, role: 'read', shared: true },
        ],
        yandexConnected: true,
        initialFolderId: 'f-own',
      },
    });
    await flushPromises();

    // Writable folder visible, read-only folder excluded
    expect(w.text()).toContain('Мои фото');
    expect(w.text()).not.toContain('Только чтение');

    // Confirm initial Q Space folder
    await w.get('[data-confirm-upload-folder]').trigger('click');
    expect(w.emitted('confirm')?.[0]).toEqual([{ kind: 'qspace', folderId: 'f-own', label: 'Мои фото' }]);

    // Expand Yandex root and pick /Камера
    await w.get('[data-gufp-yandex-expand="/"]').trigger('click');
    await flushPromises();
    await w.get('[data-upload-folder-option="yandex:/Камера"]').trigger('click');
    await w.get('[data-confirm-upload-folder]').trigger('click');
    expect(w.emitted('confirm')?.[1]).toEqual([{ kind: 'yandex', path: '/Камера', label: 'Яндекс Диск / Камера' }]);
  });

  it('B-059 & B-061: ExplorerContextMenu emits open-new-tab and share; DashboardYandexDisk supports multi-share and open-new-tab', async () => {
    const ctxW = mount(ExplorerContextMenu, {
      props: {
        open: true,
        x: 20,
        y: 20,
        items: [{ key: 'drive-file:df-1', kind: 'drive-file', id: 'df-1', name: 'plan.pdf' }],
        canOpen: true,
        canOpenNewTab: true,
        canShare: true,
      },
      global: { stubs: { Teleport: true } },
    });
    await ctxW.get('[data-ctx-action="open-new-tab"]').trigger('click');
    expect(ctxW.emitted('open-new-tab')).toHaveLength(1);
    await ctxW.get('[data-ctx-share]').trigger('click');
    expect(ctxW.emitted('share')).toHaveLength(1);

    // DashboardYandexDisk multi-select share emits share-items; open-new-tab calls window.open
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
    };
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const ydW = mount(DashboardYandexDisk, {
      props: { path: '/', viewMode: 'grid' },
      global: { stubs: { Teleport: true } },
    });
    await flushPromises();

    // Right-click first file -> open-new-tab opens deep-link URL
    const cards = ydW.findAll('[data-yandex-file]');
    expect(cards.length).toBeGreaterThanOrEqual(2);
    await cards[0]!.trigger('contextmenu');
    await nextTick();
    await ydW.get('[data-yandex-ctx-open-new-tab]').trigger('click');
    expect(openSpy).toHaveBeenCalledWith(expect.stringContaining('yandexPhoto='), '_blank', 'noopener');

    // Single-file right-click Share emits share-items with that item
    await cards[0]!.trigger('contextmenu');
    await nextTick();
    await ydW.get('[data-yandex-ctx-share]').trigger('click');
    const singleShareEmit = ydW.emitted('share-items')?.[0]?.[0] as Array<{ path: string }>;
    expect(singleShareEmit.map((i) => i.path)).toEqual(['/a.jpg']);

    // Multi-select (> 1) suppresses vertical context menu and emits show-multiselect-bar with both keys
    await cards[0]!.trigger('click');
    await cards[1]!.trigger('click', { ctrlKey: true });
    await cards[1]!.trigger('contextmenu', { clientX: 120, clientY: 140 });
    await nextTick();
    expect(ydW.find('[data-explorer-context-menu]').exists()).toBe(false);
    expect(ydW.emitted('show-multiselect-bar')?.[0]?.[0]).toMatchObject({
      keys: ['yandex:/a.jpg', 'yandex:/b.jpg'],
    });

    openSpy.mockRestore();
  });

  it('B-059: DashboardView opens UnifiedSharePanel for single drive-file, creates share_bundle for multi-selection, and handles Yandex multi-share', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as unknown as Record<string, any>;

    // Navigate into folder-home so drive files are loaded
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await flushPromises();

    // Single drive-file right-click Share -> opens UnifiedSharePanel directly for targetType 'file'
    await vm.onCtxMenuShare([
      { key: 'drive-file:df-1', kind: 'drive-file', id: 'df-1', name: 'plan.pdf' },
    ]);
    await flushPromises();
    expect(spacesApi.create).not.toHaveBeenCalled();
    expect(vm.unifiedShare).toMatchObject({ targetType: 'file', targetId: 'df-1', title: 'plan.pdf' });

    // Multi-selection (folder + drive-file + canvas) -> creates share_bundle Space & attaches all
    vi.mocked(spacesApi.create).mockClear();
    vi.mocked(spacesApi.addItems).mockClear();
    vi.mocked(spacesApi.addQspaceFolder).mockClear();
    await vm.onCtxMenuShare([
      { key: 'folder:folder-photos', kind: 'folder', id: 'folder-photos', name: 'Отпуск' },
      { key: 'drive-file:df-1', kind: 'drive-file', id: 'df-1', name: 'plan.pdf' },
      { key: 'canvas:c1', kind: 'canvas', id: 'c1', name: 'Canvas 1' },
    ]);
    await flushPromises();
    expect(spacesApi.create).toHaveBeenCalledWith(expect.any(String), { kind: 'share_bundle', unlisted: true });
    expect(spacesApi.addQspaceFolder).toHaveBeenCalledWith('share-unlisted-1', 'folder-photos');
    expect(spacesApi.addItems).toHaveBeenCalledWith('share-unlisted-1', {
      fileIds: ['df-1'],
      resources: [{ kind: 'canvas', id: 'c1' }],
    });

    // Yandex multi-share creates unlisted Space with yandexPaths
    vi.mocked(spacesApi.create).mockClear();
    vi.mocked(spacesApi.addItems).mockClear();
    await vm.onYandexShareItems([
      { path: '/a.jpg', name: 'a.jpg', type: 'file' },
      { path: '/b.jpg', name: 'b.jpg', type: 'file' },
    ]);
    await flushPromises();
    expect(spacesApi.create).toHaveBeenCalledWith(expect.any(String), { kind: 'share_bundle', unlisted: true });
    expect(spacesApi.addItems).toHaveBeenCalledWith('share-unlisted-1', { yandexPaths: ['/a.jpg', '/b.jpg'] });
  });

  it('B-060: clicking green + FAB in Медиа opens GalleryUploadFolderPicker and uploads selected files to chosen Q Space or Yandex folder', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as unknown as Record<string, any>;

    // Switch to Медиа
    await wrapper.get('[data-mode-btn="media"]').trigger('click');
    await flushPromises();

    // Click green + FAB -> opens folder picker
    await wrapper.get('[data-explorer-fab]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-gallery-upload-folder-picker]').exists()).toBe(true);

    // Confirm Q Space folder 'folder-photos' -> clicks hidden file input and uploads there
    const input = wrapper.get<HTMLInputElement>('[data-gallery-fab-upload-input]');
    const clickSpy = vi.spyOn(input.element, 'click').mockImplementation(() => {});
    vm.onGalleryUploadFolderConfirmed({ kind: 'qspace', folderId: 'folder-photos', label: 'Отпуск' });
    await nextTick();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();

    const fileQ = new File(['q'], 'q.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input.element, 'files', { value: [fileQ], configurable: true });
    await input.trigger('change');
    await flushPromises();
    expect(driveApi.uploadFile).toHaveBeenCalledWith('folder-photos', fileQ, expect.any(Function));

    // Smart hover-tile drop target to Yandex folder uploads directly via uploadYandexFile
    const fileY = new File(['y'], 'y.jpg', { type: 'image/jpeg' });
    await vm.onGalleryUploadFilesToTarget({
      files: [fileY],
      target: { kind: 'yandex', path: '/Фото', label: 'Фото', folderId: null, fileId: null },
    });
    await flushPromises();
    expect(uploadYandexFile).toHaveBeenCalledWith('/Фото/y.jpg', fileY, expect.any(Function));
  });

  it('B-061: renders desktop TabsButton when tabsEnabled() is true and opens deep-link query params on boot', async () => {
    // Deep-link ?space=yandex&path=/Фото
    dashboardRoute.query = { space: 'yandex', path: '/Фото' };
    const wYandex = mountDashboard();
    await flushPromises();
    expect(wYandex.findComponent(TabsButton).exists()).toBe(true);
    expect((wYandex.vm as any).activeSection).toEqual({ kind: 'yandex', path: '/Фото' });
    wYandex.unmount();

    // Deep-link ?album=alb-1
    dashboardRoute.query = { album: 'alb-1' };
    const wAlb = mountDashboard();
    await flushPromises();
    expect((wAlb.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'alb-1' });
    wAlb.unmount();

    // Deep-link ?folder=folder-home&file=df-img opens folder + previews file
    dashboardRoute.query = { folder: 'folder-home', file: 'df-img' };
    const wFile = mountDashboard();
    await flushPromises();
    expect((wFile.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-home' });
    expect((wFile.vm as any).mediaViewer?.items?.[0]?.fileId).toBe('df-img');
    wFile.unmount();

    // Deep-link ?photo=p-99&mode=media switches to gallery mode and opens viewer
    dashboardRoute.query = { photo: 'p-99', mode: 'media' };
    const wPhoto = mountDashboard();
    await flushPromises();
    expect((wPhoto.vm as any).activeSection.kind).toBe('gallery');
    expect((wPhoto.vm as any).mediaViewer?.items?.[0]?.fileId).toBe('p-99');
    wPhoto.unmount();
  });

  it('Verifier fixes: DashboardSpace group Share & open-new-tab, DashboardMediaViewer album popover + Esc, GalleryUploadFolderPicker Esc focus, and multi-album canShare guard', async () => {
    // 1. GalleryUploadFolderPicker closes on window Escape even without clicking inside dialog
    const pickerW = mount(GalleryUploadFolderPicker, {
      attachTo: document.body,
      props: {
        folders: [{ id: 'f-own', name: 'Мои фото', parentId: null, role: 'owner' }],
        yandexConnected: false,
        initialFolderId: 'f-own',
      },
    });
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(pickerW.emitted('close')).toHaveLength(1);
    pickerW.unmount();

    // 2. DashboardMediaViewer renders [data-viewer-album], toggles membership, and Esc closes menu BEFORE viewer
    const viewerW = mount(DashboardMediaViewer, {
      attachTo: document.body,
      props: {
        start: 0,
        items: [
          {
            key: 'drive:df-img',
            fileId: 'df-img',
            name: 'sunset.jpg',
            kind: 'image',
            width: 1920,
            height: 1080,
            sizeBytes: 1_500_000,
            preview: '/preview.jpg',
            loadFull: async () => '/full.jpg',
            download: vi.fn(),
            share: vi.fn(),
          },
        ],
      },
    });
    await flushPromises();
    await viewerW.get('[data-viewer-album]').trigger('click');
    await flushPromises();
    expect(viewerW.find('[data-viewer-album-menu]').exists()).toBe(true);
    await viewerW.get('[data-viewer-album-choice="alb-1"]').trigger('click');
    await flushPromises();
    expect(spacesApi.addItems).toHaveBeenCalledWith('alb-1', ['df-img']);
    // Esc closes album menu first without emitting close on viewer
    await viewerW.get('[data-media-viewer]').trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(viewerW.find('[data-viewer-album-menu]').exists()).toBe(false);
    expect(viewerW.emitted('close')).toBeUndefined();
    viewerW.unmount();

    // 3. DashboardSpace right-click group Share creates unlisted Space & open-new-tab opens deep-link URL
    vi.mocked(spacesApi.create).mockClear();
    vi.mocked(spacesApi.addItems).mockClear();
    vi.mocked(spacesApi.feed).mockResolvedValueOnce({
      items: [
        {
          key: 'q:file:f1',
          origin: 'qspace',
          kind: 'file',
          id: 'f1',
          name: 'one.jpg',
          mime: 'image/jpeg',
          sizeBytes: 1000,
          updatedAt: '2026-10-01T10:00:00Z',
          sourceId: null,
          sourceLabel: 'Q Space',
          addedBy: { id: 'user-1', name: 'Vlad' },
        },
        {
          key: 'q:file:f2',
          origin: 'qspace',
          kind: 'file',
          id: 'f2',
          name: 'two.jpg',
          mime: 'image/jpeg',
          sizeBytes: 2000,
          updatedAt: '2026-10-02T10:00:00Z',
          sourceId: null,
          sourceLabel: 'Q Space',
          addedBy: { id: 'user-1', name: 'Vlad' },
        },
      ] as never,
      offset: 0,
      limit: 200,
      nextOffset: null,
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const spaceW = mount(DashboardSpace, {
      attachTo: document.body,
      props: {
        spaceId: 'alb-1',
        viewMode: 'grid',
        meId: 'user-1',
        folderOptions: [],
        selectedKeys: ['q:file:f1', 'q:file:f2'],
      },
      global: { stubs: { Teleport: true, UnifiedSharePanel: true } },
    });
    await flushPromises();
    const ctxMenu = spaceW.findComponent(ExplorerContextMenu);
    // Multi-select (> 1) right-click suppresses vertical ctx menu and emits show-multiselect-bar
    const tiles = spaceW.findAll('[data-space-item]');
    expect(tiles.length).toBe(2);
    await tiles[0]!.trigger('contextmenu', { clientX: 80, clientY: 90 });
    await flushPromises();
    expect(spaceW.find('[data-explorer-context-menu]').exists()).toBe(false);
    expect(spaceW.emitted('show-multiselect-bar')?.[0]?.[0]).toMatchObject({
      keys: ['q:file:f1', 'q:file:f2'],
    });
    // Single-item right-click opens ctxMenu; open-new-tab & share work cleanly
    await spaceW.setProps({ selectedKeys: ['q:file:f1'] });
    await tiles[0]!.trigger('contextmenu');
    await flushPromises();
    ctxMenu.vm.$emit('open-new-tab', { key: 'q:file:f1', kind: 'file', id: 'f1', name: 'one.jpg' });
    expect(openSpy).toHaveBeenCalledWith(expect.stringContaining('photo=f1'), '_blank', 'noopener');
    ctxMenu.vm.$emit('share');
    await flushPromises();
    expect(spacesApi.create).toHaveBeenCalledWith(expect.any(String), { kind: 'share_bundle', unlisted: true });
    expect(spacesApi.addItems).toHaveBeenCalledWith('share-unlisted-1', { fileIds: ['f1'] });
    openSpy.mockRestore();
    spaceW.unmount();

    // 4. DashboardView hides canShare when 2+ albums are multi-selected
    resetSpaces();
    vi.mocked(spacesApi.list).mockResolvedValueOnce({
      spaces: [
        { id: 'alb-1', name: 'Семья', role: 'owner', ownerId: 'user-1', memberCount: 1, sourceCount: 0, updatedAt: '' },
        { id: 'alb-2', name: 'Работа', role: 'owner', ownerId: 'user-1', memberCount: 1, sourceCount: 0, updatedAt: '' },
      ],
    });
    const dashW = mountDashboard();
    await flushPromises();
    const dvm = dashW.vm as unknown as Record<string, any>;
    dvm.selectedKeys = ['space:alb-1', 'space:alb-2'];
    dvm.onTableRowContextMenu(new MouseEvent('contextmenu', { clientX: 10, clientY: 10 }), {
      key: 'space:alb-1',
      id: 'alb-1',
      kind: 'space',
      name: 'Семья',
    });
    await nextTick();
    expect(document.body.querySelector('[data-floating-multiselect-bar]')).not.toBeNull();
    expect(document.body.querySelector('[data-floating-multiselect-bar] [data-multiselect-action="share"]')).toBeNull();
    dashW.unmount();
  });
});
