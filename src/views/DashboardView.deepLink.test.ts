// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resourceFolders } from '../api/client';
import { driveApi } from '../api/drive';
import { photosApi } from '../api/photos';
import { isResourceEditorRoute, resetDashboardReturnOriginForTests } from '../composables/useDashboardReturnOrigin';
import { resetExplorerGroupDnd } from '../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { useI18n } from '../composables/useI18n';
import { resetSpaces } from '../composables/useSpaces';
import { resetYandexDiskStatus } from '../composables/useYandexDisk';
import { learnSpaceSources, resetSpaceSources } from '../dashboard/space-sources';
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

const push = vi.fn();
const replace = vi.fn();
const dashboardRoute = ref<{ query: Record<string, unknown>; fullPath: string }>({
  query: {},
  fullPath: '/dashboard',
});

vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace, currentRoute: dashboardRoute }),
  useRoute: () => dashboardRoute.value,
  onBeforeRouteLeave: vi.fn(),
}));

vi.mock('../api/client', () => ({
  API_BASE: '',
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message = 'API error') {
      super(message);
      this.status = status;
    }
  },
  onAuthCleared: vi.fn(),
  accessRequests: { incoming: vi.fn().mockResolvedValue([]) },
  canvas: {
    list: vi.fn().mockResolvedValue({ own: [], shared: [], public: [], welcome: null }),
    get: vi.fn(),
    permissions: vi.fn().mockResolvedValue([]),
  },
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'grantee-1', email: 'guest@example.com', name: 'Guest' })),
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
    list: vi.fn().mockResolvedValue({ documents: [] }),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
  },
  isAdmin: vi.fn(() => false),
  refreshCurrentUserRole: vi.fn().mockResolvedValue(false),
  isAuthenticated: vi.fn(() => true),
  MAX_DESCRIPTION_LENGTH: 2000,
  resourceFolders: {
    list: vi.fn().mockResolvedValue({
      own: [
        {
          id: 'own-folder-1',
          name: 'Моё',
          role: 'owner',
          parentId: null,
          canvases: [],
          htmlDocuments: [],
          textDocuments: [],
        },
      ],
      shared: [
        {
          id: 'shared-folder-1',
          name: 'От Анны',
          role: 'read',
          parentId: null,
          ownerId: 'owner-9',
          canvases: [],
          htmlDocuments: [],
          textDocuments: [],
        },
      ],
    }),
  },
  tags: { list: vi.fn().mockResolvedValue({ tags: [] }) },
}));

const downloadDriveFileMock = vi.hoisted(() => vi.fn().mockResolvedValue('https://q.test/api/drive/files/f-1'));

vi.mock('../api/drive', async () => {
  const actual = await vi.importActual<typeof import('../api/drive')>('../api/drive');
  return {
    ...actual,
    downloadDriveFile: downloadDriveFileMock,
    driveApi: {
      ...actual.driveApi,
      getFolderFileCounts: vi.fn().mockResolvedValue({ counts: {} }),
      getFolder: vi.fn().mockResolvedValue(null),
      getFolderItems: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      getFileMeta: vi.fn(),
      getThumbLinks: vi.fn().mockResolvedValue({ links: {} }),
      getDownloadLink: vi.fn().mockResolvedValue({ url: '/api/drive/files/f-1' }),
      listDevices: vi.fn().mockResolvedValue([]),
    },
  };
});

vi.mock('../api/spaces', () => ({
  spacesApi: {
    list: vi.fn().mockResolvedValue({
      spaces: [
        {
          id: 'shared-album-1',
          name: 'Общий Space',
          role: 'viewer',
          ownerId: 'owner-9',
          memberCount: 2,
          sourceCount: 1,
          itemCount: 3,
          updatedAt: '2026-12-10T10:00:00Z',
        },
      ],
    }),
    memberships: vi.fn().mockResolvedValue({ albums: [] }),
    get: vi.fn().mockResolvedValue({
      id: 'shared-album-1',
      name: 'Общий Space',
      kind: 'album',
      role: 'viewer',
      owner: { id: 'owner-9', name: 'Анна', email: 'anna@example.com' },
      members: [{ id: 'grantee-1', name: 'Guest', email: 'guest@example.com', role: 'viewer' }],
      sources: [],
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
    }),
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

function mountDashboard(query: Record<string, string>, fullPath = '/dashboard') {
  dashboardRoute.value = { query, fullPath };
  return mount(DashboardView, {
    global: {
      stubs: {
        PhotoViewer: {
          name: 'PhotoViewer',
          props: ['item', 'items', 'index'],
          template: '<div data-testid="photo-viewer-stub">{{ item?.name }}</div>',
        },
        DashboardSpace: {
          name: 'DashboardSpace',
          props: ['spaceId'],
          template: '<div data-testid="dashboard-space-stub">{{ spaceId }}</div>',
        },
        DashboardDriveFiles: true,
        DashboardYandexDisk: true,
        DashboardTrash: true,
        DashboardSpacesOverview: true,
        DrivePhotos: true,
        UnifiedSharePanel: true,
        WishlistShareModal: true,
        RouterLink: { template: '<a><slot /></a>' },
      },
    },
  });
}

describe('DashboardView private direct-link deep-linking', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    useI18n().setLocale('ru');
    resetDashboardReturnOriginForTests();
    resetExplorerGroupDnd();
    resetExplorerLayoutPrefs();
    resetSpaceSources();
    resetSpaces();
    resetYandexDiskStatus();
  });

  it('downloads non-media file (?file=<pdf-id>) for invited grantee via getFileMeta and NEVER opens PhotoViewer', async () => {
    vi.mocked(driveApi.getFileMeta).mockResolvedValue({
      id: 'pdf-shared-1',
      ownerId: 'owner-9',
      folderId: 'owner-private-folder',
      name: 'Contract.pdf',
      hash: 'h1',
      mime: 'application/pdf',
      sizeBytes: 102400,
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
      deletedAt: null,
      hubCopy: true,
      availableFrom: ['hub'],
      replicas: [],
    });

    const wrapper = mountDashboard({ file: 'pdf-shared-1' });
    await flushPromises();

    expect(driveApi.getFileMeta).toHaveBeenCalledWith('pdf-shared-1');
    expect(downloadDriveFileMock).toHaveBeenCalledWith('pdf-shared-1', 'Contract.pdf');
    expect(wrapper.find('[data-testid="photo-viewer-stub"]').exists()).toBe(false);
  });

  it.each([undefined, '1'])('uses the authorized .canvas preview only when enabled (%s)', async flag => {
    vi.stubEnv('VITE_JSON_CANVAS_PREVIEW_ENABLED', flag);
    vi.mocked(driveApi.getFileMeta).mockResolvedValue({
      id: 'canvas-file', ownerId: 'owner', folderId: 'folder', name: 'Plan.canvas',
      hash: 'h', mime: 'application/json', sizeBytes: 512, createdAt: '', updatedAt: '',
      deletedAt: null, hubCopy: true, availableFrom: ['hub'], replicas: [],
    });
    const wrapper = mountDashboard({ file: 'canvas-file' });
    await flushPromises();
    expect(isResourceEditorRoute({ name: 'canvas-file', path: '/preview/canvas/canvas-file' })).toBe(flag === '1');
    if (flag === '1') {
      expect(push).toHaveBeenCalledWith('/preview/canvas/canvas-file');
      expect(downloadDriveFileMock).not.toHaveBeenCalled();
    } else {
      expect(push).not.toHaveBeenCalledWith('/preview/canvas/canvas-file');
      expect(downloadDriveFileMock).toHaveBeenCalledWith('canvas-file', 'Plan.canvas');
    }
    wrapper.unmount();
  });

  it.each(['leave', 'second', 'unmount', 'cleanup'])('guards late canvas navigation after %s', async action => {
    vi.stubEnv('VITE_JSON_CANVAS_PREVIEW_ENABLED', '1');
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(driveApi.getFileMeta).mockImplementation(async id => {
      if (id === 'A') await pending;
      return {
        id, ownerId: 'owner', folderId: null, name: 'Plan.canvas',
        hash: 'h', mime: 'application/json', sizeBytes: 512, createdAt: '', updatedAt: '',
        deletedAt: null, hubCopy: true, availableFrom: ['hub'], replicas: [],
      };
    });
    const wrapper = mountDashboard({ file: 'A' }, '/home?file=A');
    await flushPromises();
    expect(driveApi.getFileMeta).toHaveBeenCalledWith('A');

    if (action === 'unmount') wrapper.unmount();
    else if (action === 'leave') dashboardRoute.value = { query: {}, fullPath: '/settings' };
    else if (action === 'second') dashboardRoute.value = { query: { file: 'B' }, fullPath: '/home?file=B' };
    else dashboardRoute.value = { query: {}, fullPath: '/home' };
    await flushPromises();
    if (action === 'second') {
      expect(push).toHaveBeenCalledWith('/preview/canvas/B');
      dashboardRoute.value = { query: {}, fullPath: '/home' };
      await flushPromises();
    }

    release();
    await flushPromises();
    if (action === 'cleanup') expect(push).toHaveBeenCalledWith('/preview/canvas/A');
    else expect(push).not.toHaveBeenCalledWith('/preview/canvas/A');
  });

  it('opens shared markdown file (?file=<md-id>) in TextDocumentView instead of PhotoViewer', async () => {
    vi.mocked(driveApi.getFileMeta).mockResolvedValue({
      id: 'md-shared-1',
      ownerId: 'owner-9',
      folderId: 'owner-private-folder',
      name: 'Spec.md',
      hash: 'h2',
      mime: 'text/markdown',
      sizeBytes: 2048,
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
      deletedAt: null,
      hubCopy: true,
      availableFrom: ['hub'],
      replicas: [],
    });

    const wrapper = mountDashboard({ file: 'md-shared-1' });
    await flushPromises();

    expect(driveApi.getFileMeta).toHaveBeenCalledWith('md-shared-1');
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ name: 'markdown-file' }));
    expect(wrapper.find('[data-testid="photo-viewer-stub"]').exists()).toBe(false);
    expect(downloadDriveFileMock).not.toHaveBeenCalled();
  });

  it('opens shared media file (?file=<photo-id>) in PhotoViewer with real filename', async () => {
    vi.mocked(driveApi.getFileMeta).mockResolvedValue({
      id: 'photo-shared-1',
      ownerId: 'owner-9',
      folderId: 'owner-private-folder',
      name: 'Sunset.jpg',
      hash: 'h3',
      mime: 'image/jpeg',
      sizeBytes: 512000,
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
      deletedAt: null,
      hubCopy: true,
      availableFrom: ['hub'],
      replicas: [],
    });

    const wrapper = mountDashboard({ file: 'photo-shared-1' });
    await flushPromises();

    expect(driveApi.getFileMeta).toHaveBeenCalledWith('photo-shared-1');
    expect(wrapper.get('[data-testid="photo-viewer-stub"]').text()).toBe('Sunset.jpg');
    expect(downloadDriveFileMock).not.toHaveBeenCalled();
  });

  it('does NOT fall back to PhotoViewer when getFileMeta rejects with 403', async () => {
    vi.mocked(driveApi.getFileMeta).mockRejectedValue(Object.assign(new Error('No access to file'), { status: 403 }));

    const wrapper = mountDashboard({ file: 'secret-1' });
    await flushPromises();

    expect(wrapper.find('[data-testid="photo-viewer-stub"]').exists()).toBe(false);
    expect(photosApi.details).not.toHaveBeenCalled();
    expect(downloadDriveFileMock).not.toHaveBeenCalled();
  });

  it('opens a shared folder via ?folder=<shared-folder-id>', async () => {
    const wrapper = mountDashboard({ folder: 'shared-folder-1' });
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'shared-folder-1' });
    expect((wrapper.vm as any).activeFolder?.id).toBe('shared-folder-1');
  });

  it('opens a shared album/space via ?album=<shared-space-id>', async () => {
    const wrapper = mountDashboard({ album: 'shared-album-1' });
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'shared-album-1' });
    expect(wrapper.get('[data-testid="dashboard-space-stub"]').text()).toBe('shared-album-1');
  });

  // «Доступные мне» и колокольчик открывают адрес, который дал хаб.
  const BUNDLE_ID = '7a1f0c52-4a1e-4a3a-9b8e-0c2d8a4c1f10';
  const NEW_FOLDER_ID = '2f6d3f0e-9b0c-4f43-8a55-6b1c7f9a2e01';

  it('opens a shared bundle at /spaces/<id>, though the list of Spaces leaves bundles out', async () => {
    const wrapper = mountDashboard({}, `/spaces/${BUNDLE_ID}`);
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: BUNDLE_ID });
    expect(wrapper.get('[data-testid="dashboard-space-stub"]').text()).toBe(BUNDLE_ID);
  });

  it('opens the folder of /spaces/<Space>/<folder>, though the folders arrive after the Spaces', async () => {
    const lists = await resourceFolders.list();
    let arrive!: () => void;
    vi.mocked(resourceFolders.list).mockReturnValueOnce(new Promise((resolve) => { arrive = () => resolve(lists); }));
    const wrapper = mountDashboard({}, '/spaces/shared-album-1/shared-folder-1');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'shared-album-1' });

    arrive();
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'shared-album-1', folderId: 'shared-folder-1' });
  });

  it('opens a Yandex folder of a Space by its address as soon as the Space itself is read (B-116)', async () => {
    const source = { id: '3f2a1b00-0000-4000-8000-000000000001', kind: 'yandex', title: 'Лето' };
    const wrapper = mountDashboard({}, `/spaces/shared-album-1/${encodeURIComponent('Лето~3f2a1b')}/${encodeURIComponent('День 1')}`);
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'shared-album-1' });

    learnSpaceSources({ id: 'shared-album-1', sources: [source] });
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({
      kind: 'space', spaceId: 'shared-album-1', yandexSourceId: source.id, yandexSubpath: 'День 1',
    });
    expect(replace).not.toHaveBeenCalled();
  });

  it('leaves the user where they went while the Space was being read (B-116)', async () => {
    const wrapper = mountDashboard({}, `/spaces/shared-album-1/${encodeURIComponent('Лето~3f2a1b')}`);
    await flushPromises();
    dashboardRoute.value = { query: {}, fullPath: '/trash' };
    await flushPromises();
    learnSpaceSources({ id: 'shared-album-1', sources: [{ id: '3f2a1b00-0000-4000-8000-000000000001', kind: 'yandex', title: 'Лето' }] });
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'trash' });
  });

  it('opens /files/<id> of a folder shared after the page had loaded', async () => {
    const wrapper = mountDashboard({}, '/shared');
    await flushPromises();
    const before = await vi.mocked(resourceFolders.list).mock.results[0]!.value;
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      ...before,
      shared: [...before.shared, { ...before.shared[0], id: NEW_FOLDER_ID, name: 'Поездка' }],
    });

    dashboardRoute.value = { query: {}, fullPath: `/files/${NEW_FOLDER_ID}` };
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: NEW_FOLDER_ID });
  });

  it('asks for the folders again only once when /files/<id> is not among them', async () => {
    mountDashboard({}, '/shared');
    await flushPromises();
    vi.mocked(resourceFolders.list).mockClear();

    dashboardRoute.value = { query: {}, fullPath: `/files/${NEW_FOLDER_ID}` };
    await flushPromises();

    expect(resourceFolders.list).toHaveBeenCalledTimes(1);
  });

  it('opens Shared section via ?section=shared (yandex_ref direct link)', async () => {
    const wrapper = mountDashboard({ section: 'shared' });
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'shared' });
  });

  afterEach(() => { vi.unstubAllEnvs(); });

  it('keeps public materials on Home without the public page flag when public section is enabled', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    vi.stubEnv('VITE_QSPACE_PUBLIC_PAGE_ENABLED', undefined);
    const wrapper = mountDashboard({});
    await flushPromises();
    expect(wrapper.find('#feed-public').exists()).toBe(true);
  });

  it('opens a persistent public page and returns to Home on browser back when public section is enabled', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    vi.stubEnv('VITE_QSPACE_PUBLIC_PAGE_ENABLED', '1');
    const wrapper = mountDashboard({ section: 'public' });
    await flushPromises();
    expect(wrapper.find('[data-dashboard-view="public"]').exists()).toBe(true);
    expect(replace).not.toHaveBeenCalled();
    dashboardRoute.value = { query: {}, fullPath: '/dashboard' };
    await flushPromises();
    expect((wrapper.vm as any).activeSection.kind).toBe('recent');
    expect(wrapper.find('[data-section="public"]').exists()).toBe(false);
    await (wrapper.vm as any).onSidebarSelect({ kind: 'public' });
    await flushPromises();
    expect(push).toHaveBeenCalledWith({ query: { section: 'public' } });
    expect(wrapper.find('[data-dashboard-view="public"]').exists()).toBe(true);
  });
});
