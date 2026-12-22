// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resourceFolders } from '../api/client';
import { yandexDisk, uploadYandexFile } from '../api/yandexDisk';
import { resetDashboardReturnOriginForTests } from '../composables/useDashboardReturnOrigin';
import { resetExplorerGroupDnd } from '../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { useI18n } from '../composables/useI18n';
import { resetSpaces } from '../composables/useSpaces';
import { resetYandexDiskStatus } from '../composables/useYandexDisk';
import { SHOW_PUBLIC_SECTION } from '../navigation/publicSectionFlag';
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

const dashboardRoute = ref<{ path: string; fullPath: string; query: Record<string, unknown> }>({
  path: '/home',
  fullPath: '/home',
  query: {},
});

const push = vi.fn((loc: string | { path?: string; query?: Record<string, unknown> }) => {
  const nextPath = typeof loc === 'string' ? loc : (loc.path || dashboardRoute.value.path);
  dashboardRoute.value = {
    path: nextPath,
    fullPath: nextPath,
    query: typeof loc === 'string' ? {} : (loc.query ?? {}),
  };
  return Promise.resolve();
});

const replace = vi.fn((loc: string | { path?: string; query?: Record<string, unknown> }) => {
  const nextPath = typeof loc === 'string' ? loc : (loc.path || dashboardRoute.value.path);
  dashboardRoute.value = {
    path: nextPath,
    fullPath: nextPath,
    query: typeof loc === 'string' ? {} : (loc.query ?? {}),
  };
  return Promise.resolve();
});

vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace, currentRoute: dashboardRoute }),
  useRoute: () => dashboardRoute.value,
  onBeforeRouteLeave: vi.fn(),
}));

vi.mock('../api/client', () => ({
  API_BASE: '',
  onAuthCleared: vi.fn(),
  accessRequests: { incoming: vi.fn().mockResolvedValue([]) },
  canvas: {
    list: vi.fn().mockResolvedValue({ own: [], shared: [], public: [], welcome: null }),
    get: vi.fn(),
    permissions: vi.fn().mockResolvedValue([]),
  },
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'vlad@example.com', name: 'Vlad' })),
  htmlDocuments: {
    list: vi.fn().mockResolvedValue({ documents: [] }),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
  },
  interactiveTemplates: {
    list: vi.fn().mockResolvedValue({ templates: [], own: [], shared: [] }),
  },
  recentResources: {
    list: vi.fn().mockResolvedValue([]),
    markOpened: vi.fn().mockResolvedValue({}),
  },
  textDocuments: {
    create: vi.fn().mockResolvedValue({ id: 'doc-1', title: 'Doc' }),
    list: vi.fn().mockResolvedValue({ documents: [] }),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
  },
  isAdmin: vi.fn(() => false),
  refreshCurrentUserRole: vi.fn().mockResolvedValue(false),
  resolveDrivePath: vi.fn().mockResolvedValue(null),
  isAuthenticated: vi.fn(() => true),
  MAX_DESCRIPTION_LENGTH: 2000,
  resourceFolders: {
    create: vi.fn().mockResolvedValue({ id: 'f-new', name: 'New', role: 'owner' }),
    list: vi.fn().mockResolvedValue({
      own: [
        {
          id: 'f1',
          name: 'folder1',
          role: 'owner',
          parentId: null,
          canvases: [],
          htmlDocuments: [],
          textDocuments: [],
        },
        {
          id: 'f2',
          name: 'folder2',
          role: 'owner',
          parentId: 'f1',
          canvases: [],
          htmlDocuments: [],
          textDocuments: [],
        },
      ],
      shared: [],
    }),
    move: vi.fn(),
    rename: vi.fn(),
    delete: vi.fn(),
  },
  tags: { list: vi.fn().mockResolvedValue({ tags: [] }) },
}));

vi.mock('../api/drive', async () => {
  const actual = await vi.importActual<typeof import('../api/drive')>('../api/drive');
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFolderFileCounts: vi.fn().mockResolvedValue({ counts: {} }),
      getFolder: vi.fn().mockResolvedValue(null),
      getFolderItems: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      getThumbLinks: vi.fn().mockResolvedValue({ links: {} }),
      listDevices: vi.fn().mockResolvedValue([]),
      resolvePath: vi.fn().mockResolvedValue({ found: false }),
    },
  };
});

vi.mock('../api/yandexDisk', async () => {
  const actual = await vi.importActual<typeof import('../api/yandexDisk')>('../api/yandexDisk');
  return {
    ...actual,
    uploadYandexFile: vi.fn(() => ({
      abort: vi.fn(),
      promise: Promise.resolve({ path: '/Фото/Заметка.md' }),
    })),
    yandexDisk: {
      ...actual.yandexDisk,
      status: vi.fn().mockResolvedValue({
        enabled: true,
        connected: true,
        displayName: 'Vlad',
        login: 'vlad',
      }),
      list: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      createFolder: vi.fn().mockResolvedValue({ path: '/Фото/Новое', name: 'Новое', type: 'dir' }),
    },
  };
});

vi.mock('../api/spaces', () => ({
  spacesApi: {
    list: vi.fn().mockResolvedValue({ spaces: [] }),
    memberships: vi.fn().mockResolvedValue({ albums: [] }),
    get: vi.fn(),
    feed: vi.fn().mockResolvedValue({ items: [], offset: 0, limit: 50, nextOffset: null }),
    feedTypes: vi.fn().mockResolvedValue({ types: [] }),
  },
}));

vi.mock('../api/photos', () => ({
  photosApi: {
    albums: vi.fn(async () => []),
    details: vi.fn(async () => null),
    summary: vi.fn(async () => ({ groups: [] })),
    items: vi.fn(async () => ({ items: [], nextCursor: null })),
    search: vi.fn(async () => ({ items: [], nextCursor: null })),
  },
  isPhotosEnabled: () => false,
  isPhotosMock: () => false,
  photosMockDrive: () => null,
}));

enableAutoUnmount(afterEach);

function mountDashboard(initialPath = '/home') {
  dashboardRoute.value = { path: initialPath, fullPath: initialPath, query: {} };
  return mount(DashboardView, {
    attachTo: document.body,
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        DrivePhotos: true,
        DashboardSpace: true,
        DashboardTrash: true,
        DashboardSpacesOverview: true,
        UnifiedSharePanel: true,
        WishlistShareModal: true,
      },
    },
  });
}

describe('DashboardView Wave 2 (B-074, T-050, T-051)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    useI18n().setLocale('ru');
    resetDashboardReturnOriginForTests();
    resetExplorerGroupDnd();
    resetExplorerLayoutPrefs(true);
    resetSpaces();
    resetYandexDiskStatus();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    document.body.innerHTML = '';
  });

  it('B-074: Yandex Disk + FAB opens DashboardAddDialog with disabled Q Space items and creates folder & .md in current Yandex path', async () => {
    const wrapper = mountDashboard('/clouds/yandex/%D0%A4%D0%BE%D1%82%D0%BE');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'yandex', path: '/Фото' });

    await wrapper.get('[data-explorer-fab]').trigger('click');
    await nextTick();

    const dialog = wrapper.find('[data-add-dialog]');
    expect(dialog.exists()).toBe(true);

    // Disabled Q Space-only tiles carry exact reason; folder/doc/upload remain enabled
    for (const kind of ['canvas', 'html-document', 'interactive-template', 'album']) {
      const btn = dialog.get(`[data-add-create="${kind}"]`);
      expect(btn.attributes('disabled')).toBeDefined();
      expect(btn.get('[data-add-disabled-reason]').text()).toBe('Доступно в папках Q Space');
    }
    expect(dialog.get('[data-add-create="folder"]').attributes('disabled')).toBeUndefined();
    expect(dialog.get('[data-add-create="text-document"]').attributes('disabled')).toBeUndefined();
    expect(dialog.get('[data-add-drop]').attributes('aria-disabled')).toBeUndefined();

    // Create folder inside /Фото
    await dialog.get('[data-add-create="folder"]').trigger('click');
    await nextTick();
    await dialog.get('[data-add-name]').setValue('Новое');
    await dialog.get('form.dashboard-add-folder-form').trigger('submit');
    await flushPromises();
    expect(yandexDisk.createFolder).toHaveBeenCalledWith('/Фото/Новое');

    // Reopen dialog and create .md document inside /Фото
    await wrapper.get('[data-explorer-fab]').trigger('click');
    await nextTick();
    const dialog2 = wrapper.get('[data-add-dialog]');
    await dialog2.get('[data-add-create="text-document"]').trigger('click');
    await nextTick();
    await dialog2.get('[data-add-name]').setValue('Заметка');
    await dialog2.get('form.dashboard-add-folder-form').trigger('submit');
    await flushPromises();

    expect(uploadYandexFile).toHaveBeenCalledTimes(1);
    const [targetPath, file] = vi.mocked(uploadYandexFile).mock.calls[0]!;
    expect(targetPath).toBe('/Фото/Заметка.md');
    expect(file.name).toBe('Заметка.md');
  });

  it('T-050: hides legacy Public section in DashboardView and DashboardSidebar by default and falls back to recent', async () => {
    expect(SHOW_PUBLIC_SECTION).toBe(false);
    const wrapper = mountDashboard('/home');
    await flushPromises();

    expect(wrapper.find('[data-section="public"]').exists()).toBe(false);
    expect(wrapper.find('#feed-public').exists()).toBe(false);
    expect(wrapper.find('[data-dashboard-section="public"]').exists()).toBe(false);

    (wrapper.vm as any).selectDashboardSection({ kind: 'public' });
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
  });

  it('T-051: syncs folder clicks to /files/..., restores deep hierarchical paths on cold load, and handles Back without router.push loops', async () => {
    // 1) Clicking folder1 -> folder2 pushes canonical URLs
    const w1 = mountDashboard('/home');
    await flushPromises();
    push.mockClear();

    await w1.get('[data-dashboard-folder="f1"]').trigger('click');
    await flushPromises();
    expect(push).toHaveBeenCalledWith('/files/folder1');
    expect((w1.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'f1' });

    const f1Toggle = w1.find('[data-folder-toggle="f1"]');
    if (f1Toggle.exists() && f1Toggle.attributes('aria-expanded') === 'false') {
      await f1Toggle.trigger('click');
      await nextTick();
    }
    await w1.get('[data-dashboard-folder="f2"]').trigger('click');
    await flushPromises();
    expect(push).toHaveBeenCalledWith('/files/folder1/folder2');
    expect((w1.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'f2' });
    w1.unmount();

    // 2) Cold load on /files/folder1/folder2 waits for resourceFolders.list() and restores f2
    push.mockClear();
    let resolveFolders!: (value: unknown) => void;
    vi.mocked(resourceFolders.list).mockImplementationOnce(
      () => new Promise((resolve) => { resolveFolders = resolve; }) as any,
    );
    const w2 = mountDashboard('/files/folder1/folder2');
    await nextTick();
    resolveFolders({
      own: [
        { id: 'f1', name: 'folder1', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'f2', name: 'folder2', role: 'owner', parentId: 'f1', canvases: [], htmlDocuments: [], textDocuments: [] },
      ],
      shared: [],
    });
    await flushPromises();
    expect((w2.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'f2' });
    expect(push).not.toHaveBeenCalled();

    // 3) Simulate browser Back: /files/folder1 -> /home without extra router.push calls
    dashboardRoute.value = { path: '/files/folder1', fullPath: '/files/folder1', query: {} };
    await flushPromises();
    expect((w2.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'f1' });
    expect(push).not.toHaveBeenCalled();

    dashboardRoute.value = { path: '/home', fullPath: '/home', query: {} };
    await flushPromises();
    expect((w2.vm as any).activeSection).toEqual({ kind: 'recent' });
    expect(push).not.toHaveBeenCalled();
    w2.unmount();

    // 4) Cold load on Yandex hierarchical URL restores Yandex path
    const w3 = mountDashboard('/clouds/yandex/%D0%A4%D0%BE%D1%82%D0%BE');
    await flushPromises();
    expect((w3.vm as any).activeSection).toEqual({ kind: 'yandex', path: '/Фото' });
  });
});
