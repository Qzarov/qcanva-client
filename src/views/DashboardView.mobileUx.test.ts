// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from '../api/drive';
import { COARSE_POINTER, LAYOUT } from '../composables/layoutMedia';
import { runBackHandlers } from '../composables/useBackHandler';
import { resetExplorerGroupDnd } from '../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { resetSpaces } from '../composables/useSpaces';
import { resetYandexDiskStatus } from '../composables/useYandexDisk';
import DashboardView from './DashboardView.vue';

const isNativePlatform = vi.hoisted(() => vi.fn(() => false));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform, getPlatform: () => 'web' },
  registerPlugin: vi.fn(() => ({})),
}));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })),
  },
}));

const push = vi.fn();
const replace = vi.fn();
const dashboardRoute = { query: {} as Record<string, unknown> };

vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace, currentRoute: { value: dashboardRoute } }),
  useRoute: () => dashboardRoute,
}));

vi.mock('../api/client', () => ({
  API_BASE: '',
  onAuthCleared: vi.fn(),
  accessRequests: { incoming: vi.fn().mockResolvedValue([]) },
  canvas: {
    create: vi.fn().mockResolvedValue({ id: 'canvas-new' }),
    get: vi.fn().mockResolvedValue({ canvas: { id: 'c1', title: 'Маршрут', visibility: 'private' }, role: 'owner' }),
    list: vi.fn().mockResolvedValue({ own: [], shared: [], public: [], welcome: null }),
    permissions: vi.fn().mockResolvedValue([]),
    revoke: vi.fn().mockResolvedValue({}),
    share: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({ id: 'canvas-1' }),
  },
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'vlad@example.com', name: 'Vlad' })),
  htmlDocuments: {
    create: vi.fn(),
    delete: vi.fn(),
    duplicate: vi.fn(),
    get: vi.fn().mockResolvedValue({ document: { id: 'h1', title: 'Билеты', visibility: 'private' }, role: 'owner' }),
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
    get: vi.fn().mockResolvedValue({ id: 'tpl-1', title: 'Template' }),
    permissions: vi.fn().mockResolvedValue([]),
    revoke: vi.fn().mockResolvedValue({}),
    share: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({ id: 'tpl-1' }),
  },
  recentResources: {
    list: vi.fn().mockResolvedValue([]),
    markOpened: vi.fn().mockResolvedValue({}),
  },
  textDocuments: {
    create: vi.fn(),
    delete: vi.fn(),
    duplicate: vi.fn(),
    get: vi.fn().mockResolvedValue({ document: { id: 't1', title: 'Заметка', visibility: 'private' }, role: 'owner' }),
    list: vi.fn().mockResolvedValue({ documents: [] }),
    permissions: vi.fn().mockResolvedValue([]),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
    revoke: vi.fn().mockResolvedValue({}),
    share: vi.fn().mockResolvedValue({}),
    transferOwnership: vi.fn(),
    update: vi.fn().mockResolvedValue({ id: 't1' }),
  },
  isAdmin: vi.fn(() => false),
  refreshCurrentUserRole: vi.fn().mockResolvedValue(false),
  isAuthenticated: vi.fn(() => true),
  MAX_DESCRIPTION_LENGTH: 2000,
  resourceFolders: {
    create: vi.fn(),
    moveFolder: vi.fn(),
    delete: vi.fn(),
    list: vi.fn().mockResolvedValue({
      own: [
        {
          id: 'folder-home',
          name: 'Поездки',
          role: 'owner',
          parentId: null,
          canvases: [{ id: 'c1', title: 'Маршрут', folderId: 'folder-home', updatedAt: '2026-11-20T10:00:00Z' }],
          htmlDocuments: [],
        },
        {
          id: 'folder-child',
          name: 'Грузия',
          role: 'owner',
          parentId: 'folder-home',
          canvases: [],
          htmlDocuments: [{ id: 'h1', title: 'Билеты', folderId: 'folder-child', updatedAt: '2026-11-21T10:00:00Z' }],
        },
      ],
      shared: [],
    }),
    move: vi.fn(),
    permissions: vi.fn().mockResolvedValue([]),
    rename: vi.fn(),
    reorder: vi.fn(),
    revoke: vi.fn(),
    share: vi.fn(),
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
      getFileMeta: vi.fn().mockResolvedValue({
        id: 'df-prop-1',
        name: 'Passport.pdf',
        mime: 'application/pdf',
        sizeBytes: 2048,
        createdAt: '2026-11-22T10:00:00Z',
        updatedAt: '2026-11-22T10:00:00Z',
        replicas: [],
        hubCopy: true,
      }),
      listDevices: vi.fn().mockResolvedValue([]),
    },
  };
});

vi.mock('../api/spaces', () => ({
  spacesApi: {
    list: vi.fn(async () => ({
      spaces: [
        { id: 'alb-1', name: 'Семья', role: 'owner', ownerId: 'user-1', memberCount: 2, sourceCount: 1, itemCount: 5, updatedAt: '2026-11-20T10:00:00Z' },
      ],
    })),
    get: vi.fn(async (id: string) => ({
      id,
      name: 'Семья',
      role: 'owner',
      owner: { id: 'user-1', name: 'Vlad', email: 'vlad@example.com' },
      members: [],
      sources: [],
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
    })),
    feed: vi.fn(async () => ({ items: [], total: 0 })),
    feedTypes: vi.fn(async () => ({ types: [] })),
  },
}));

vi.mock('../api/yandexDisk', () => ({
  yandexDisk: {
    status: vi.fn(async () => ({ enabled: false, connected: false })),
    list: vi.fn(async () => ({ items: [], total: 0 })),
  },
  yandexParentPath: (p: string) => {
    const clean = p.replace(/\/+$/, '');
    const idx = clean.lastIndexOf('/');
    return idx <= 0 ? '/' : clean.slice(0, idx);
  },
  downloadYandexLink: vi.fn(),
  isYandexMediaItem: () => false,
  isYandexReconnectError: () => false,
  isYandexVideoItem: () => false,
  joinYandexPath: (a: string, b: string) => `${a.replace(/\/$/, '')}/${b}`,
  settleYandexOutcome: async <T>(x: T) => x,
  uploadYandexFile: vi.fn(),
  yandexPreviewUrl: () => null,
}));

vi.mock('../api/photos', () => ({
  photosApi: {
    counts: vi.fn(async () => ({ all: 0, photo: 0, video: 0, favorite: 0 })),
    list: vi.fn(async () => ({ items: [], nextCursor: null })),
  },
  invalidateRenditionToken: vi.fn(),
  renditionUrl: vi.fn(async () => null),
}));

vi.mock('../api/plans', () => ({
  plansApi: {
    myPlan: vi.fn(async () => ({ plan: 'free', usedBytes: 0, quotaBytes: 1024 })),
  },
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

async function mountDashboard() {
  const wrapper = mount(DashboardView, {
    attachTo: document.body,
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        AccountMenu: { template: '<div />' },
        ActivityJournal: { template: '<div />' },
        DrivePhotos: { template: '<div data-stub-gallery />' },
        DriveFileProperties: {
          name: 'DriveFileProperties',
          props: ['fileId', 'fileName', 'drivePath'],
          emits: ['close'],
          template: '<div data-stub-file-props :data-drive-path="drivePath" />',
        },
      },
    },
  });
  await flushPromises();
  await nextTick();
  return wrapper;
}

describe('DashboardView mobile UX, touch 1-tap, bottom selection bar, LIFO back & drive-path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    dashboardRoute.query = {};
    isNativePlatform.mockReturnValue(false);
    resetExplorerGroupDnd();
    resetExplorerLayoutPrefs();
    resetSpaces();
    resetYandexDiskStatus();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('index.html declares viewport-fit=cover for Android edge-to-edge safe areas', () => {
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
    expect(html).toMatch(/<meta\s+name="viewport"[^>]*viewport-fit=cover/);
  });

  it('preserves desktop B-030: single click selects folder tile without opening or showing selection bar', async () => {
    stubMatchMedia(new Set());
    const wrapper = await mountDashboard();

    const tile = wrapper.get('[data-recent-folder-tile="folder-home"]');
    await tile.trigger('click');
    await nextTick();

    expect(wrapper.find('[data-dashboard-view="folder"]').exists()).toBe(false);
    expect(wrapper.find('[data-selection-bar]').exists()).toBe(false);
    expect(tile.attributes('data-selected')).toBe('true');
  });

  it('opens folder tile in 1 tap on touch (pointer: coarse) and exposes ⋯ trigger', async () => {
    stubMatchMedia(new Set([COARSE_POINTER, LAYOUT.canvasCompact]));
    const wrapper = await mountDashboard();

    expect(wrapper.find('[data-recent-folder-menu="folder-home"]').exists()).toBe(true);

    const tile = wrapper.get('[data-recent-folder-tile="folder-home"]');
    await tile.trigger('click');
    await flushPromises();
    await nextTick();

    expect(wrapper.find('[data-dashboard-view="folder"]').exists()).toBe(true);
  });

  it('mounts mobile selection bar on touch when selection is non-empty and clears on Back', async () => {
    stubMatchMedia(new Set([COARSE_POINTER, LAYOUT.canvasCompact]));
    const wrapper = await mountDashboard();

    expect(wrapper.find('[data-selection-bar]').exists()).toBe(false);
    (wrapper.vm as any).toggleSelected('folder:folder-home');
    await nextTick();

    expect(wrapper.find('[data-selection-bar]').exists()).toBe(true);
    expect(wrapper.find('[data-selection-share]').exists()).toBe(true);
    expect(wrapper.find('[data-selection-move]').exists()).toBe(true);

    // Tapping another tile while in selection mode toggles selection instead of opening
    const childOrSpace = wrapper.get('[data-recent-space-tile="alb-1"]');
    await childOrSpace.trigger('click');
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toContain('space:alb-1');
    expect(wrapper.find('[data-dashboard-view="space"]').exists()).toBe(false);

    // Back clears selection first
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toEqual([]);
    expect(wrapper.find('[data-selection-bar]').exists()).toBe(false);
  });

  it('passes :drive-path to DriveFileProperties for nested folder files', async () => {
    stubMatchMedia(new Set([COARSE_POINTER]));
    vi.mocked(driveApi.getFolderItems).mockImplementation(async (_folderId, opts) => {
      if (opts?.slice === 'files') {
        return {
          items: [
            {
              id: 'df-prop-1',
              kind: 'file',
              name: 'Passport.pdf',
              folderId: 'folder-child',
              sizeBytes: 2048,
              mime: 'application/pdf',
              updatedAt: '2026-11-22T10:00:00Z',
            } as any,
          ],
          nextCursor: null,
        };
      }
      return { items: [], nextCursor: null };
    });

    const wrapper = await mountDashboard();
    (wrapper.vm as any).selectFolder('folder-child');
    await flushPromises();
    await nextTick();

    (wrapper.vm as any).onCtxMenuProperties({
      key: 'drive-file:df-prop-1',
      id: 'df-prop-1',
      kind: 'drive-file',
      name: 'Passport.pdf',
    });
    await flushPromises();
    await nextTick();

    const propsStub = wrapper.get('[data-stub-file-props]');
    expect(propsStub.attributes('data-drive-path')).toBe('Поездки/Грузия/Passport.pdf');
  });

  it('handles Android Back in strict LIFO order: modal -> drawer -> selection -> search -> parent folder', async () => {
    stubMatchMedia(new Set([COARSE_POINTER, LAYOUT.canvasCompact, LAYOUT.dashboardDrawer]));
    const wrapper = await mountDashboard();

    // Navigate into nested child folder
    (wrapper.vm as any).selectFolder('folder-child');
    await flushPromises();
    await nextTick();
    expect((wrapper.vm as any).selectedFolderId).toBe('folder-child');

    // Layer 1: active search
    (wrapper.vm as any).searchQuery = 'билеты';
    // Layer 2: selection
    (wrapper.vm as any).toggleSelected('html-document:h1');
    // Layer 3: mobile sidebar drawer
    (wrapper.vm as any).openMobileSidebar();
    // Layer 4: add dialog modal
    (wrapper.vm as any).openAddDialog();
    await nextTick();

    // 1st Back -> closes add dialog
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect((wrapper.vm as any).addDialog.open).toBe(false);
    expect((wrapper.vm as any).mobileSidebarOpen).toBe(true);

    // 2nd Back -> closes mobile sidebar
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect((wrapper.vm as any).mobileSidebarOpen).toBe(false);
    expect((wrapper.vm as any).selectedKeys).toEqual(['html-document:h1']);

    // 3rd Back -> clears selection (BEFORE leaving folder!)
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toEqual([]);
    expect((wrapper.vm as any).searchQuery).toBe('билеты');

    // 4th Back -> clears search query
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect((wrapper.vm as any).searchQuery).toBe('');
    expect((wrapper.vm as any).selectedFolderId).toBe('folder-child');

    // 5th Back -> navigates up to parent folder
    expect(runBackHandlers()).toBe(true);
    await nextTick();
    expect((wrapper.vm as any).selectedFolderId).toBe('folder-home');
  });
});
