// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canvas, interactiveTemplates, resourceFolders, textDocuments } from '../api/client';
import { driveApi } from '../api/drive';
import { yandexDisk } from '../api/yandexDisk';
import { resetDashboardReturnOriginForTests } from '../composables/useDashboardReturnOrigin';
import { resetExplorerGroupDnd } from '../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { useI18n } from '../composables/useI18n';
import { resetSpaces } from '../composables/useSpaces';
import { resetYandexDiskStatus } from '../composables/useYandexDisk';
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
  path: '/files',
  fullPath: '/files',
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
  request: vi.fn().mockResolvedValue({
    audience: 'recipient', owner: { id: 'user-2', name: 'Owner' },
    self: { id: 'user-1', name: 'Me', maxEffectiveRole: 'viewer', paths: [{ sourceId: 'd', role: 'viewer', applies: true, canManage: false }] },
    sources: [{ id: 'd', kind: 'direct', title: 'Direct', canManage: false }], sharedSpaces: [],
  }),
  onAuthCleared: vi.fn(),
  accessRequests: { incoming: vi.fn().mockResolvedValue([]) },
  canvas: {
    list: vi.fn().mockResolvedValue({
      own: [{ id: 'c-own', title: 'Own Canvas', ownerId: 'user-1', folderId: 'f-own', tags: [] }],
      shared: [
        { id: 'c-ro', title: 'RO Canvas', ownerId: 'user-2', role: 'read', folderId: 'f-ro', tags: [] },
        { id: 'c-edit', title: 'Edit Canvas', ownerId: 'user-2', role: 'edit', folderId: 'f-edit', tags: [] },
      ],
      public: [],
      welcome: null,
    }),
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
    list: vi.fn().mockResolvedValue({
      templates: [
        { id: 'tpl-ro', title: 'RO Board', templateType: 'trello-board', data: {}, role: 'read', createdAt: '', updatedAt: '' },
        { id: 'tpl-edit', title: 'Edit Board', templateType: 'trello-board', data: {}, role: 'edit', createdAt: '', updatedAt: '' },
        { id: 'tpl-own', title: 'Own Board', templateType: 'trello-board', data: {}, role: 'owner', createdAt: '', updatedAt: '' },
      ],
      own: [],
      shared: [],
    }),
  },
  recentResources: {
    list: vi.fn().mockResolvedValue([]),
    markOpened: vi.fn().mockResolvedValue({}),
  },
  textDocuments: {
    create: vi.fn().mockResolvedValue({ id: 'doc-1', title: 'Doc' }),
    list: vi.fn().mockResolvedValue({
      documents: [
        { id: 'doc-ro', title: 'RO Doc', ownerId: 'user-2', role: 'read', folderId: 'f-ro' },
        { id: 'doc-own', title: 'Own Doc', ownerId: 'user-1', folderId: 'f-own' },
      ],
    }),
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
          id: 'f-own',
          name: 'My Folder',
          role: 'owner',
          ownerId: 'user-1',
          parentId: null,
          canvases: [{ id: 'c-own', title: 'Own Canvas', ownerId: 'user-1', folderId: 'f-own' }],
          htmlDocuments: [],
          textDocuments: [{ id: 'doc-own', title: 'Own Doc', ownerId: 'user-1', folderId: 'f-own' }],
        },
      ],
      shared: [
        {
          id: 'f-ro',
          name: 'ReadOnly Folder',
          role: 'read',
          ownerId: 'user-2',
          parentId: null,
          canvases: [{ id: 'c-ro', title: 'RO Canvas', ownerId: 'user-2', role: 'read', folderId: 'f-ro' }],
          htmlDocuments: [],
          textDocuments: [{ id: 'doc-ro', title: 'RO Doc', ownerId: 'user-2', role: 'read', folderId: 'f-ro' }],
        },
        {
          id: 'f-edit',
          name: 'Editor Folder',
          role: 'edit',
          ownerId: 'user-2',
          parentId: null,
          canvases: [{ id: 'c-edit', title: 'Edit Canvas', ownerId: 'user-2', role: 'edit', folderId: 'f-edit' }],
          htmlDocuments: [],
          textDocuments: [],
        },
      ],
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
      getFolderItems: vi.fn().mockImplementation(async (folderId: string) => {
        if (folderId === 'f-ro') {
          return {
            items: [
              { id: 'file-ro', name: 'ReadOnly.pdf', folderId: 'f-ro', ownerId: 'user-2', sizeBytes: 1200, mimeType: 'application/pdf' },
            ],
            nextCursor: null,
          };
        }
        if (folderId === 'f-own') {
          return {
            items: [
              { id: 'file-own', name: 'Mine.pdf', folderId: 'f-own', ownerId: 'user-1', sizeBytes: 1200, mimeType: 'application/pdf' },
            ],
            nextCursor: null,
          };
        }
        if (folderId === 'root') {
          return {
            items: [
              { id: 'file-own-root', name: 'OwnRoot.pdf', folderId: 'root', ownerId: 'user-1', sizeBytes: 1200, mimeType: 'application/pdf' },
              { id: 'file-foreign-root', name: 'ForeignRoot.pdf', folderId: 'root', ownerId: 'user-2', sizeBytes: 1200, mimeType: 'application/pdf' },
            ],
            nextCursor: null,
          };
        }
        return { items: [], nextCursor: null };
      }),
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
    yandexDisk: {
      ...actual.yandexDisk,
      status: vi.fn().mockResolvedValue({ enabled: false, connected: false }),
      list: vi.fn().mockResolvedValue({ items: [], total: 0 }),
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

function mountDashboard(initialPath = '/files') {
  dashboardRoute.value = { path: initialPath, fullPath: initialPath, query: {} };
  return mount(DashboardView, {
    attachTo: document.body,
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        AccountMenu: true,
        WinterSnowfall: true,
        NotificationBell: true,
        ActivityJournal: true,
      },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetDashboardReturnOriginForTests();
  resetExplorerGroupDnd();
  resetExplorerLayoutPrefs(true);
  resetSpaces();
  resetYandexDiskStatus();
  useI18n().setLocale('ru');
});

describe('DashboardView read-only context menu permissions (T-022)', () => {
  it('hides empty-area create/add actions in a read-only folder while preserving them in owner, editor, and home sections', async () => {
    const wrapper = mountDashboard('/files');
    await flushPromises();
    const vm = wrapper.vm as any;

    // 1. Read-only folder empty area: no create submenu, no create-folder, no add.
    vm.selectDashboardSection({ kind: 'folder', folderId: 'f-ro' });
    await flushPromises();
    await nextTick();
    vm.onEmptyAreaContextMenu(new MouseEvent('contextmenu', { clientX: 120, clientY: 120 }));
    await nextTick();

    let menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="create-submenu"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="create-folder"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="add"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="refresh"]').exists()).toBe(true);

    // 2. Editor folder empty area: create/add actions stay available.
    vm.selectDashboardSection({ kind: 'folder', folderId: 'f-edit' });
    await flushPromises();
    await nextTick();
    vm.onEmptyAreaContextMenu(new MouseEvent('contextmenu', { clientX: 120, clientY: 120 }));
    await nextTick();

    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="create-submenu"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="create-folder"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="add"]').exists()).toBe(true);

    // 3. Owner folder & Home (Q хранилище) empty area: create/add actions stay available.
    for (const section of [{ kind: 'folder', folderId: 'f-own' }, { kind: 'home' }]) {
      vm.selectDashboardSection(section);
      await flushPromises();
      await nextTick();
      vm.onEmptyAreaContextMenu(new MouseEvent('contextmenu', { clientX: 120, clientY: 120 }));
      await nextTick();

      menu = wrapper.get('[data-explorer-context-menu]');
      expect(menu.find('[data-ctx-action="create-submenu"]').exists()).toBe(true);
      expect(menu.find('[data-ctx-action="create-folder"]').exists()).toBe(true);
      expect(menu.find('[data-ctx-action="add"]').exists()).toBe(true);
    }
  });

  it.each(['f-ro', 'f-edit'])('keeps properties and uses the recipient overview for a foreign folder %s', async id => {
    const wrapper = mountDashboard('/files');
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.onTreeContextMenu({
      event: new MouseEvent('contextmenu', { clientX: 50, clientY: 50 }),
      nodeKey: 'folder:' + id, kind: 'folder', targetId: id, selectedKeys: [],
    });
    await nextTick();
    const menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="properties"]').exists()).toBe(true);
    await menu.get('[data-ctx-action="share"]').trigger('click');
    await flushPromises();
    expect(vm.unifiedShare).toMatchObject({ targetType: 'folder', targetId: id, showAccess: true });
    expect(document.body.querySelector('[data-testid="access-overview"]')?.textContent).toContain('Owner');
    expect(document.body.querySelector('[data-info-share]')).toBeNull();
  });

  it('hides rename, move, and delete on single-item context menu for read-only folders, files, and resources while preserving owner/edit permissions', async () => {
    const wrapper = mountDashboard('/files');
    await flushPromises();
    const vm = wrapper.vm as any;

    // --- Folders ---
    vm.onTreeContextMenu({
      event: new MouseEvent('contextmenu', { clientX: 50, clientY: 50 }),
      nodeKey: 'folder:f-ro',
      kind: 'folder',
      targetId: 'f-ro',
      selectedKeys: [],
    });
    await nextTick();
    let menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="create-submenu"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);

    for (const writableFolderId of ['f-own', 'f-edit']) {
      vm.onTreeContextMenu({
        event: new MouseEvent('contextmenu', { clientX: 50, clientY: 50 }),
        nodeKey: `folder:${writableFolderId}`,
        kind: 'folder',
        targetId: writableFolderId,
        selectedKeys: [],
      });
      await nextTick();
      menu = wrapper.get('[data-explorer-context-menu]');
      expect(menu.find('[data-ctx-action="create-submenu"]').exists()).toBe(true);
      expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(true);
      expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
      expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(true);
    }

    // --- Drive files inside read-only vs own folder ---
    const ctxEv = () => new MouseEvent('contextmenu', { clientX: 80, clientY: 80 });
    vm.selectDashboardSection({ kind: 'folder', folderId: 'f-ro' });
    await flushPromises();
    await nextTick();
    vm.onGridDriveFileContextMenu(ctxEv(), {
      id: 'file-ro',
      name: 'ReadOnly.pdf',
      folderId: 'f-ro',
      ownerId: 'user-2',
    });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="download"]').exists()).toBe(true);

    vm.selectDashboardSection({ kind: 'folder', folderId: 'f-own' });
    await flushPromises();
    await nextTick();
    vm.onGridDriveFileContextMenu(ctxEv(), {
      id: 'file-own',
      name: 'Mine.pdf',
      folderId: 'f-own',
      ownerId: 'user-1',
    });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(true);

    // --- Resources with role: 'read' vs 'edit' vs 'owner' vs missing role ---
    vm.onGridItemContextMenu(ctxEv(), { type: 'canvas', id: 'c-ro', title: 'RO Canvas' });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);

    vm.onGridItemContextMenu(ctxEv(), { type: 'canvas', id: 'c-edit', title: 'Edit Canvas' });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(true);

    vm.onGridItemContextMenu(ctxEv(), { type: 'canvas', id: 'c-own', title: 'Own Canvas' });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(true);

    vm.onGridItemContextMenu(ctxEv(), { type: 'interactive-template', id: 'tpl-ro', title: 'RO Board' });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);

    vm.onGridItemContextMenu(ctxEv(), { type: 'interactive-template', id: 'tpl-edit', title: 'Edit Board' });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);

    vm.onGridItemContextMenu(ctxEv(), { type: 'interactive-template', id: 'tpl-own', title: 'Own Board' });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(true);

    // Silence unused mocked-import warnings while keeping mocks referenced.
    expect(canvas.list).toHaveBeenCalled();
    expect(textDocuments.list).toHaveBeenCalled();
    expect(interactiveTemplates.list).toHaveBeenCalled();
    expect(resourceFolders.list).toHaveBeenCalled();
    expect(driveApi.getFolderItems).toHaveBeenCalled();
  });

  it('hides move-unified for read-only folders, files, and resources even when Yandex Disk is connected', async () => {
    vi.mocked(yandexDisk.status).mockResolvedValueOnce({
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'vlad',
      displayName: 'Vlad',
    });
    const wrapper = mountDashboard('/files');
    await flushPromises();
    const vm = wrapper.vm as any;
    const ctxEv = () => new MouseEvent('contextmenu', { clientX: 80, clientY: 80 });

    // Read-only folder: move-unified stays hidden despite Yandex Disk being connected.
    vm.onTreeContextMenu({
      event: ctxEv(),
      nodeKey: 'folder:f-ro',
      kind: 'folder',
      targetId: 'f-ro',
      selectedKeys: [],
    });
    await nextTick();
    let menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);

    // Read-only file inside f-ro: move-unified stays hidden.
    vm.selectDashboardSection({ kind: 'folder', folderId: 'f-ro' });
    await flushPromises();
    await nextTick();
    vm.onGridDriveFileContextMenu(ctxEv(), {
      id: 'file-ro',
      name: 'ReadOnly.pdf',
      folderId: 'f-ro',
      ownerId: 'user-2',
    });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="download"]').exists()).toBe(true);

    // Read-only canvas & interactive template: move-unified stays hidden.
    for (const target of [
      { type: 'canvas', id: 'c-ro', title: 'RO Canvas' },
      { type: 'interactive-template', id: 'tpl-ro', title: 'RO Board' },
    ]) {
      vm.onGridItemContextMenu(ctxEv(), target);
      await nextTick();
      menu = wrapper.get('[data-explorer-context-menu]');
      expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(false);
    }

    // Writable own folder and own file keep move-unified (including Yandex export).
    vm.onTreeContextMenu({
      event: ctxEv(),
      nodeKey: 'folder:f-own',
      kind: 'folder',
      targetId: 'f-own',
      selectedKeys: [],
    });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);

    vm.selectDashboardSection({ kind: 'folder', folderId: 'f-own' });
    await flushPromises();
    await nextTick();
    vm.onGridDriveFileContextMenu(ctxEv(), {
      id: 'file-own',
      name: 'Mine.pdf',
      folderId: 'f-own',
      ownerId: 'user-1',
    });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
  });

  it('treats a foreign file with folderId="root" as read-only while keeping own root files writable', async () => {
    const wrapper = mountDashboard('/files');
    await flushPromises();
    const vm = wrapper.vm as any;
    const ctxEv = () => new MouseEvent('contextmenu', { clientX: 80, clientY: 80 });

    vm.selectDashboardSection({ kind: 'home' });
    await flushPromises();
    await nextTick();

    // Foreign file from another user's root is read-only.
    vm.onGridDriveFileContextMenu(ctxEv(), {
      id: 'file-foreign-root',
      name: 'ForeignRoot.pdf',
      folderId: 'root',
      ownerId: 'user-2',
    });
    await nextTick();
    let menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);
    expect(menu.find('[data-ctx-action="download"]').exists()).toBe(true);

    // Own file in own root stays writable.
    vm.onGridDriveFileContextMenu(ctxEv(), {
      id: 'file-own-root',
      name: 'OwnRoot.pdf',
      folderId: 'root',
      ownerId: 'user-1',
    });
    await nextTick();
    menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="rename"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(true);
  });
});
