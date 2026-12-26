// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessRequests, canvas, htmlDocuments, interactiveTemplates, recentResources, resourceFolders, textDocuments } from '../api/client';
import { driveApi } from '../api/drive';
import { spacesApi } from '../api/spaces';
import { currentAppDialog } from '../composables/appDialog';
import { LAYOUT } from '../composables/layoutMedia';
import { resetExplorerGroupDnd } from '../composables/useExplorerGroupDnd';
import { PREF_KEYS, resetExplorerLayoutPrefs, useExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { buildExplorerPath, buildFolderExplorerTableRows, resolveExplorerPath } from '../composables/useExplorerWorkspaceHelpers';
import { useI18n } from '../composables/useI18n';
import { resetSpaces, useSpaces } from '../composables/useSpaces';
import { resetYandexDiskStatus, useYandexDisk } from '../composables/useYandexDisk';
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
      renameFile: vi.fn().mockResolvedValue({ id: 'df-1', name: 'renamed.pdf' }),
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
    rename: vi.fn(async (id: string, name: string) => ({ id, name })),
    create: vi.fn(async (name: string) => ({
      id: 'alb-shared-new',
      name,
      role: 'owner',
      owner: { id: 'user-1', name: 'Vlad', email: 'vlad@example.com' },
      members: [],
      sources: [],
      createdAt: '2026-11-26T10:00:00Z',
      updatedAt: '2026-11-26T10:00:00Z',
    })),
    addItems: vi.fn(async () => ({ added: 1 })),
    remove: vi.fn(async () => undefined),
    addQspaceFolder: vi.fn(async () => ({})),
    feed: vi.fn(async () => ({ items: [], total: 0 })),
    feedTypes: vi.fn(async () => ({ types: [] })),
    overview: vi.fn(async () => ({ spaces: [], items: [], truncated: false })),
  },
}));

vi.mock('../api/photos', () => ({
  photosApi: {
    albums: vi.fn(async () => []),
    feed: vi.fn(async () => ({ items: [], nextCursor: null })),
    search: vi.fn(async () => ({ items: [] })),
    people: vi.fn(async () => []),
  },
}));

enableAutoUnmount(afterEach);

function mountDashboard() {
  return mount(DashboardView, {
    attachTo: document.body,
    global: {
      stubs: {
        RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : \'\'"><slot /></a>' },
        DrivePhotos: {
          props: ['activeSection', 'externalAlbumId', 'externalAlbumMembersCount', 'externalFolderId', 'showSidebarExpand'],
          emits: ['expand-sidebar', 'clear-album', 'select-album', 'share-album', 'share-photos', 'open-trash', 'update:counts', 'show-folder-in-gallery', 'focus-photo'],
          template: '<div data-drive-photos-stub :data-album="externalAlbumId ?? \'\'" :data-folder="externalFolderId ?? \'\'" :data-section="activeSection"><button v-if="showSidebarExpand" type="button" data-sidebar-expand-btn @click="$emit(\'expand-sidebar\')">Expand</button><button type="button" data-stub-clear-album @click="$emit(\'clear-album\')">Clear</button><button type="button" data-stub-select-album @click="$emit(\'select-album\', \'alb-1\')">SelectAlbum</button><button type="button" data-stub-share-photos @click="$emit(\'share-photos\', [\'f0\', \'f1\'])">SharePhotos</button><button type="button" data-stub-open-trash @click="$emit(\'open-trash\')">Trash</button><button type="button" data-stub-show-folder @click="$emit(\'show-folder-in-gallery\', \'folder-child\', \'df-photo-1\')">ShowFolder</button><button type="button" data-stub-show-root @click="$emit(\'show-folder-in-gallery\', \'root\', \'df-root-1\')">ShowRoot</button>Gallery</div>',
        },
        DashboardTrash: { template: '<div data-dashboard-view="trash">Trash</div>' },
        DashboardYandexDisk: { template: '<div data-dashboard-view="yandex">Yandex</div>' },
      },
    },
  });
}

describe('DashboardView T-021 + T-018 Explorer Redesign Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isNativePlatform.mockReturnValue(false);
    dashboardRoute.query = {};
    localStorage.clear();
    resetExplorerLayoutPrefs(true);
    resetExplorerGroupDnd();
    resetSpaces();
    resetYandexDiskStatus();
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  describe('selection toolbar placement', () => {
    it.each([false, true])('mounts unified workspace-contained bottom dock inside .dashboard-central-shell without shifting main (mobile %s)', async mobile => {
      if (mobile) isNativePlatform.mockReturnValue(true);
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      vm.selectedKeys = ['folder:folder-home'];
      await nextTick();
      if (!mobile) {
        expect(wrapper.find('[data-floating-multiselect-bar]').exists()).toBe(false);
        vm.selectedKeys = [...vm.selectedKeys, 'folder:folder-child'];
        await nextTick();
      }

      const bar = wrapper.get('[data-floating-multiselect-bar]');
      const main = wrapper.get('main.dashboard').element;
      const shell = wrapper.get('.dashboard-central-shell').element;
      expect(shell.contains(bar.element)).toBe(true);
      expect(main.contains(bar.element)).toBe(false);
      expect(bar.classes()).toContain('is-contained');
      expect(bar.classes()).toContain('is-docked');
      if (mobile) {
        expect(bar.attributes('data-selection-bar')).toBeDefined();
      }
      expect(document.body.querySelectorAll('[data-floating-multiselect-bar]')).toHaveLength(1);

      await bar.get('[data-multiselect-clear]').trigger('click');
      expect(vm.selectedKeys).toEqual([]);
      expect(wrapper.find('[data-floating-multiselect-bar]').exists()).toBe(false);
    });
  });

  it('persists unified qspace:viewMode across Home and Explorer folders and survives remount', async () => {
    vi.mocked(recentResources.list).mockResolvedValue([
      { resourceId: 'c1', resourceType: 'canvas', updatedAt: '2026-11-20T10:00:00Z' },
    ] as never);
    vi.mocked(canvas.list).mockResolvedValue({
      own: [{ id: 'c1', title: 'Маршрут', folderId: 'folder-home', updatedAt: '2026-11-20T10:00:00Z' }],
      shared: [],
      public: [],
      welcome: null,
    } as never);

    const w1 = mountDashboard();
    await flushPromises();

    // Switch Home to table view via Headroom toggle
    await w1.get('[data-view-toggle="table"]').trigger('click');
    await nextTick();
    expect(localStorage.getItem(PREF_KEYS.viewMode)).toBe('table');
    expect(w1.find('[data-explorer-table]').exists()).toBe(true);

    // Navigate to a folder -> stays in table view
    await w1.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    expect(w1.find('[data-dashboard-view="folder"] [data-explorer-table]').exists()).toBe(true);
    w1.unmount();

    // Remount -> simulates page reload, table mode restored!
    resetExplorerLayoutPrefs(false);
    const w2 = mountDashboard();
    await flushPromises();
    expect(useExplorerLayoutPrefs().viewMode.value).toBe('table');
    expect(w2.get('[data-explorer-view-toggle]').classes()).not.toContain('active');
    expect(w2.get('[data-current-view-mode]').attributes('data-current-view-mode')).toBe('table');
    expect(w2.find('[data-explorer-table]').exists()).toBe(true);
  });

  it('never force-opens a collapsed sidebar when switching between Files and Media or Home', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    // Collapse sidebar via header collapse button
    await wrapper.get('[data-sidebar-collapse-btn]').trigger('click');
    await nextTick();
    expect(useExplorerLayoutPrefs().sidebarCollapsed.value).toBe(true);
    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('collapsed');
    expect(wrapper.find('[data-sidebar-expand-btn]').exists()).toBe(true);

    // Switch to Media (Gallery) -> sidebar MUST stay collapsed
    await wrapper.get('[data-mode-btn="media"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });
    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('collapsed');
    expect(wrapper.find('[data-drive-photos-stub]').exists()).toBe(true);

    // Switch back to Files -> sidebar MUST still stay collapsed
    await wrapper.get('[data-mode-btn="files"]').trigger('click');
    await nextTick();
    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('collapsed');

    // Switch to Home -> sidebar MUST still stay collapsed
    await wrapper.get('[data-sidebar-home-btn]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('collapsed');
  });

  it('restores lastExplorerRoute when switching from Home or Media back to Files instead of resetting to home', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    await wrapper.get('[data-folder-toggle="folder-home"]').trigger('click');
    await nextTick();
    await wrapper.get('[data-dashboard-folder="folder-child"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-child' });

    // Switch to Home, then click Files mode switcher -> restores folder-child!
    await wrapper.get('[data-sidebar-home-btn]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });

    await wrapper.get('[data-mode-btn="files"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-child' });

    // Switch to Media and back to Files -> still restores folder-child!
    await wrapper.get('[data-mode-btn="media"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });
    await wrapper.get('[data-mode-btn="files"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-child' });
  });

  it('focuses inline search on Ctrl+K and navigates to folders & albums via teleported popover (no .path-frame or ActivityBar)', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.find('[data-activity-bar]').exists()).toBe(false);
    expect(wrapper.find('[data-explorer-search]').exists()).toBe(false);
    expect(wrapper.find('.path-frame').exists()).toBe(false);

    // Ctrl+K focuses ExplorerInlineSearch input without opening a results dropdown (#8.1)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    await nextTick();
    const s2Input = wrapper.get('[data-s2-input]');
    expect(document.activeElement).toBe(s2Input.element);
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();

    // Typing filters inline in the workspace (NO floating dropdown overlay)
    await s2Input.setValue('Поездки');
    await nextTick();
    expect(document.body.querySelector('[data-s2-popover]')).toBeNull();
    expect(wrapper.text()).toContain('Поездки');
    await wrapper.get('[data-s2-clear]').trigger('click');
    await nextTick();

    // Opening unified filter popover via filter button inside search bar works cleanly (#8.3)
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).not.toBeNull();
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
  });

  it('shows the round + FAB on Главная (recent), Q Space/home, and concrete Q Space folders (hidden on Yandex, Album, Trash, Gallery)', async () => {
    useYandexDisk().status.value = { enabled: true, connected: true, reconnectRequired: false, login: 'vlad', displayName: 'Vlad', email: null, avatarUrl: null };
    useSpaces().spaces.value = [{ id: 'alb-1', name: 'Семья', role: 'owner', ownerId: 'user-1', memberCount: 2, sourceCount: 1, itemCount: 5, updatedAt: '2026-11-20T10:00:00Z' }];
    useSpaces().loaded.value = true;

    const wrapper = mountDashboard();
    await flushPromises();

    // Главная (recent) -> visible in UX v2
    expect(wrapper.find('[data-explorer-fab]').exists()).toBe(true);

    // Real Q Space/home root -> visible
    await wrapper.get('[data-home-link]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });
    expect(wrapper.find('[data-explorer-fab]').exists()).toBe(true);

    // Concrete Q Space folder -> visible
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-explorer-fab]').exists()).toBe(true);

    // Yandex Disk -> visible in Batch 13 (B-060)
    (wrapper.vm as any).openYandexPath('/');
    await nextTick();
    expect(wrapper.find('[data-explorer-fab]').exists()).toBe(true);

    // Album -> hidden
    (wrapper.vm as any).selectDashboardSection({ kind: 'space', spaceId: 'alb-1' });
    await nextTick();
    expect(wrapper.find('[data-explorer-fab]').exists()).toBe(false);

    // Trash -> hidden
    await wrapper.get('[data-sidebar-trash-btn]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-explorer-fab]').exists()).toBe(false);

    // Gallery (Медиа) -> visible in Batch 13 (B-060), hidden in Gallery Trash
    await wrapper.get('[data-mode-btn="media"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-explorer-fab]').exists()).toBe(true);

    (wrapper.vm as any).onGallerySelectSection('trash');
    await nextTick();
    expect(wrapper.find('[data-explorer-fab]').exists()).toBe(false);
  });

  it('preserves all Home sections (Access Requests, Favorites, Recent, Interactive, Shared, Public Mine/Others)', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    useExplorerLayoutPrefs().toggleFavorite('folder:folder-home');
    vi.mocked(accessRequests.incoming).mockResolvedValueOnce([
      { id: 'req-1', resourceType: 'canvas', resourceId: 'c1', resourceTitle: 'Маршрут', requesterEmail: 'friend@example.com', requestedRole: 'read' },
    ] as never);
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [{ id: 'tpl-1', title: 'D&D Sheet', templateType: 'dnd-character', data: {}, createdAt: '', updatedAt: '' }],
    } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValueOnce({
      documents: [
        { id: 'pub-mine', title: 'Мой публичный', ownerId: 'user-1', visibility: 'public' },
        { id: 'pub-other', title: 'Чужой публичный', ownerId: 'user-2', visibility: 'public' },
      ],
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.find('[data-home-favorites]').text()).toContain('Поездки');
    expect(wrapper.find('[data-favorite-tile="folder:folder-home"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('friend@example.com');
    expect(wrapper.find('[data-feed-section="recent"]').exists()).toBe(true);
    expect(wrapper.find('[data-feed-section="interactive"]').text()).toContain('D&D Sheet');
    expect(wrapper.find('[data-feed-section="shared"]').exists()).toBe(true);
    expect(wrapper.find('[data-feed-section="public"]').exists()).toBe(true);

    // Public Mine/Others filter works
    await wrapper.get('[data-public-owner-filter="mine"]').trigger('click');
    expect(wrapper.get('[data-section="public"]').text()).toContain('Мой публичный');
    expect(wrapper.get('[data-section="public"]').text()).not.toContain('Чужой публичный');
    await wrapper.get('[data-public-owner-filter="others"]').trigger('click');
    expect(wrapper.get('[data-section="public"]').text()).toContain('Чужой публичный');
    expect(wrapper.get('[data-section="public"]').text()).not.toContain('Мой публичный');
  });

  it('builds & resolves paths and folder table rows cleanly via useExplorerWorkspaceHelpers', () => {
    const { t } = useI18n();
    const ctx = {
      folders: [
        { id: 'f1', name: 'Поездки', parentId: null, role: 'owner' },
        { id: 'f2', name: 'Грузия', parentId: 'f1', role: 'owner' },
      ],
      spaces: [
        { id: 'alb-1', name: 'Семья', role: 'owner' as const, ownerId: 'u1', memberCount: 2, sourceCount: 1, updatedAt: '' },
      ],
      t,
    };

    const builtFolder = buildExplorerPath({ kind: 'folder', folderId: 'f2' }, ctx);
    expect(builtFolder.editablePath).toBe('Q Space/home/Поездки/Грузия');
    expect(resolveExplorerPath('Q Space/home/Поездки/Грузия', ctx)).toEqual({ kind: 'folder', folderId: 'f2' });

    const builtYandex = buildExplorerPath({ kind: 'yandex', path: '/Photos/2026' }, ctx);
    expect(builtYandex.editablePath).toBe('Облака/Yandex Disk/Photos/2026');
    expect(resolveExplorerPath('Clouds/Yandex Disk/Photos/2026', ctx)).toEqual({ kind: 'yandex', path: '/Photos/2026' });

    const builtAlbum = buildExplorerPath({ kind: 'space', spaceId: 'alb-1' }, ctx);
    expect(builtAlbum.editablePath).toBe('Spaces/Семья');
    expect(resolveExplorerPath('Spaces/Семья', ctx)).toEqual({ kind: 'space', spaceId: 'alb-1' });

    const rows = buildFolderExplorerTableRows(
      [{ id: 'f2', name: 'Грузия', updatedAt: '2026-11-20T00:00:00Z' }],
      [{ id: 'c1', type: 'canvas', title: 'Маршрут', folderId: 'f1', updatedAt: '2026-11-21T00:00:00Z' }],
      [{ id: 'df1', name: 'photo.jpg', mime: 'image/jpeg', sizeBytes: 2048, folderId: 'f1', updatedAt: '2026-11-22T00:00:00Z' } as any],
      { sourceLabel: 'Q Space', t, selectionKey: (it) => `${it.type}:${it.id}` },
    );
    expect(rows.map((r) => ({ key: r.key, isFolder: r.isFolder, sizeBytes: r.sizeBytes }))).toEqual([
      { key: 'folder:f2', isFolder: true, sizeBytes: null },
      { key: 'canvas:c1', isFolder: false, sizeBytes: null },
      { key: 'drive-file:df1', isFolder: false, sizeBytes: 2048 },
    ]);
  });

  it('opens Q Space/shared and Q Space/public directly from the tree, updates path and lastExplorerRoute, and keeps zero duplicate view toggles', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    const wrapper = mountDashboard();
    await flushPromises();

    // Home has only the single Headroom view toggle (no legacy DashboardViewToggle duplicates)
    expect(wrapper.findAll('[data-current-view-mode]')).toHaveLength(1);
    expect(wrapper.findAll('[data-explorer-view-toggle]')).toHaveLength(1);

    await wrapper.get('[data-dashboard-section="shared"]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'shared' });
    expect(wrapper.find('[data-dashboard-view="shared"]').exists()).toBe(true);
    expect(useExplorerLayoutPrefs().lastExplorerRoute.value).toEqual({ kind: 'shared' });

    await wrapper.get('[data-dashboard-section="public"]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'public' });
    expect(wrapper.find('[data-dashboard-view="public"]').exists()).toBe(true);
    expect(useExplorerLayoutPrefs().lastExplorerRoute.value).toEqual({ kind: 'public' });

    // Open folder -> still zero duplicate view toggles or folder header back/+ controls
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    expect(wrapper.findAll('[data-current-view-mode]')).toHaveLength(1);
    expect(wrapper.findAll('.folder-back-button')).toHaveLength(0);
    expect(wrapper.findAll('[data-folder-create-menu]')).toHaveLength(0);
    expect(wrapper.findAll('[data-explorer-view-toggle]')).toHaveLength(1);
  });

  it('selects folder:* and resource rows in ExplorerTableView without capture-click interference', async () => {
    useExplorerLayoutPrefs().setViewMode('table');
    const wrapper = mountDashboard();
    await flushPromises();

    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();

    const folderRow = wrapper.get('[data-row-key="folder:folder-child"]');
    const canvasRow = wrapper.get('[data-row-key="canvas:c1"]');

    await folderRow.trigger('click');
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toEqual(['folder:folder-child']);

    await canvasRow.trigger('click', { shiftKey: true });
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toEqual(['folder:folder-child', 'canvas:c1']);
  });

  it('honors ?activity=gallery query param and clears galleryAlbumId on DrivePhotos clear-album', async () => {
    dashboardRoute.query = { activity: 'gallery' };
    const wrapper = mountDashboard();
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });
    expect(wrapper.find('[data-drive-photos-stub]').exists()).toBe(true);

    (wrapper.vm as any).galleryAlbumId = 'alb-1';
    await nextTick();
    expect(wrapper.get('[data-drive-photos-stub]').attributes('data-album')).toBe('alb-1');

    await wrapper.get('[data-stub-clear-album]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).galleryAlbumId).toBeNull();

    // Clicking trash inside Gallery stays in Gallery mode
    await wrapper.get('[data-stub-open-trash]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });
    expect((wrapper.vm as any).gallerySection).toBe('trash');
    expect(wrapper.get('[data-drive-photos-stub]').attributes('data-section')).toBe('trash');
  });

  it('distinguishes Главная (recent) from real Q Space/home root folder and renders root items & subfolders in table and grid', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [{ id: 'c-unfiled', title: 'Корневой канвас', folderId: null, updatedAt: '2026-11-22T10:00:00Z' }],
      shared: [],
      public: [],
      welcome: null,
    } as never);

    const { t } = useI18n();
    const wrapper = mountDashboard();
    await flushPromises();

    // On Главная (recent)
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    expect(wrapper.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(resolveExplorerPath('Главная', { folders: [], spaces: [], t })).toEqual({ kind: 'recent' });
    expect(resolveExplorerPath('Home', { folders: [], spaces: [], t })).toEqual({ kind: 'recent' });
    expect(resolveExplorerPath('Q Space', { folders: [], spaces: [], t })).toEqual({ kind: 'home' });
    expect(resolveExplorerPath('Q Space/home', { folders: [], spaces: [], t })).toEqual({ kind: 'home' });

    // Clicking qspace:home opens real { kind: 'home' } with global search (no 'Q disk' scope pill)
    await wrapper.get('[data-home-link]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });
    expect((wrapper.vm as any).s2ScopeLabel).toBeNull();
    expect(wrapper.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(wrapper.get('[data-s2-input]').attributes('placeholder')).toBe('Поиск в Q Space…');
    const homeView = wrapper.get('[data-dashboard-view="home"]');
    expect(homeView.text()).toContain('Поездки');
    expect(homeView.text()).toContain('Корневой канвас');

    // Table mode also works in Q Space/home
    await wrapper.get('[data-view-toggle="table"]').trigger('click');
    await nextTick();
    expect(homeView.find('[data-explorer-table]').exists()).toBe(true);
    expect(homeView.find('[data-row-key="folder:folder-home"]').exists()).toBe(true);
    expect(homeView.find('[data-row-key="canvas:c-unfiled"]').exists()).toBe(true);
  });

  it('removes Yandex Disk from #feed-spaces, unifies album sharing/dropping, and shows itemCount on tiles', async () => {
    useYandexDisk().status.value = { enabled: true, connected: true, reconnectRequired: false, login: 'vlad', displayName: 'Vlad', email: null, avatarUrl: null };
    const wrapper = mountDashboard();
    await flushPromises();

    // Yandex Disk must NEVER appear under #feed-spaces (Spaces on Главная)
    expect(wrapper.find('[data-recent-space-tile="yandex"]').exists()).toBe(false);
    const spaceTile = wrapper.get('[data-recent-space-tile="alb-1"]');
    expect(spaceTile.text()).toContain('Семья');
    expect(spaceTile.text()).toContain('5');

    // Unified album share always opens UnifiedSharePanel via spacesApi.get
    await (wrapper.vm as any).openAlbumShareById('alb-1');
    await flushPromises();
    expect(spacesApi.get).toHaveBeenCalledWith('alb-1');
    expect((wrapper.vm as any).unifiedShare?.targetId).toBe('alb-1');
    expect((wrapper.vm as any).unifiedShare?.targetType).toBe('space');

    // Dropping drive files adds via spacesApi.addItems and refreshes spaces
    await (wrapper.vm as any).onGalleryDropAlbum('alb-1', ['df-1', 'df-2']);
    expect(spacesApi.addItems).toHaveBeenCalledWith('alb-1', ['df-1', 'df-2']);
    await (wrapper.vm as any).onDropGroupToAlbum('alb-1', {
      source: 'explorer',
      items: [{ key: 'drive-file:df-3', id: 'df-3', kind: 'drive-file', folderId: 'folder-home' }],
      keys: ['drive-file:df-3'],
      count: 1,
    });
    expect(spacesApi.addItems).toHaveBeenCalledWith('alb-1', ['df-3']);
  });

  it('removes DashboardSelectionBar, renders (N ✕) headroom chip, handles multi-select right-click without ID duplication, empty-area ctx menu, real Share & Rename', async () => {
    useExplorerLayoutPrefs().setViewMode('table');
    vi.mocked(recentResources.list).mockResolvedValue([
      { resourceId: 'c1', resourceType: 'canvas', updatedAt: '2026-11-20T10:00:00Z' },
      { resourceId: 't1', resourceType: 'text-document', updatedAt: '2026-11-21T10:00:00Z' },
    ] as never);
    vi.mocked(canvas.list).mockResolvedValue({
      own: [{ id: 'c1', title: 'Маршрут', folderId: 'folder-home', updatedAt: '2026-11-20T10:00:00Z' }],
      shared: [],
      public: [],
      welcome: null,
    } as never);
    vi.mocked(textDocuments.list).mockResolvedValue({
      documents: [{ id: 't1', title: 'Заметка', ownerId: 'user-1', folderId: 'folder-home', updatedAt: '2026-11-21T10:00:00Z' }],
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();

    // DashboardSelectionBar is NEVER rendered
    expect(wrapper.find('[data-selection-bar]').exists()).toBe(false);

    // Multi-select in recentTableRows -> FloatingMultiselectBar owns selection clear (no redundant topbar badge #12)
    const r1 = wrapper.get('[data-row-key="canvas:c1"]');
    const r2 = wrapper.get('[data-row-key="text-document:t1"]');
    await r1.trigger('click');
    await r2.trigger('click', { ctrlKey: true });
    await nextTick();
    expect(wrapper.find('[data-selection-bar]').exists()).toBe(false);
    expect(wrapper.find('[data-explorer-sel-badge]').exists()).toBe(false);
    expect((wrapper.vm as any).selectedKeys).toEqual(['canvas:c1', 'text-document:t1']);

    // Right-click already-selected row in multi-selection (> 1) suppresses vertical menu (#1) and anchors FloatingMultiselectBar
    await r2.trigger('contextmenu', { clientX: 160, clientY: 220 });
    await nextTick();
    expect((wrapper.vm as any).explorerCtxMenu.open).toBe(false);
    expect(document.body.querySelector('[data-floating-multiselect-bar]')).not.toBeNull();
    expect((wrapper.vm as any).selectedKeys).toEqual(['canvas:c1', 'text-document:t1']);

    // Clicking clear on FloatingMultiselectBar clears selection
    (document.body.querySelector('[data-floating-multiselect-bar] [data-testid="multiselect-clear"]') as HTMLButtonElement).click();
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toEqual([]);

    // Real UnifiedSharePanel on canvas (NOT fake toast)
    await (wrapper.vm as any).onCtxMenuShare([{ key: 'canvas:c1', id: 'c1', kind: 'canvas', name: 'Маршрут' }]);
    await flushPromises();
    expect((wrapper.vm as any).unifiedShare).toMatchObject({ targetType: 'canvas', targetId: 'c1' });
    expect(document.body.querySelector('[data-testid="unified-share-panel"]')).not.toBeNull();
    (wrapper.vm as any).onCloseUnifiedShare();

    // Real Rename for canvas, text-doc, html-doc, drive-file, and space
    const renameAndCommit = async (item: any, nextVal: string) => {
      const p = (wrapper.vm as any).onCtxMenuRename(item);
      await nextTick();
      currentAppDialog.value?.settle(nextVal);
      await p;
    };
    await renameAndCommit({ key: 'canvas:c1', id: 'c1', kind: 'canvas', name: 'Маршрут' }, 'Новый маршрут');
    expect(canvas.update).toHaveBeenCalledWith('c1', { title: 'Новый маршрут' });

    await renameAndCommit({ key: 'text-document:t1', id: 't1', kind: 'text-document', name: 'Заметка' }, 'План');
    expect(textDocuments.update).toHaveBeenCalledWith('t1', { title: 'План' });

    await renameAndCommit({ key: 'html-document:h1', id: 'h1', kind: 'html-document', name: 'Билеты' }, 'Брони');
    expect(htmlDocuments.update).toHaveBeenCalledWith('h1', { title: 'Брони' });

    await renameAndCommit({ key: 'drive-file:df-1', id: 'df-1', kind: 'drive-file', name: 'old.pdf' }, 'new.pdf');
    expect(driveApi.renameFile).toHaveBeenCalledWith('df-1', 'new.pdf');

    await renameAndCommit({ key: 'space:alb-1', id: 'alb-1', kind: 'space', name: 'Семья' }, 'Путешествия');
    expect(spacesApi.rename).toHaveBeenCalledWith('alb-1', 'Путешествия');

    // Empty area right-click in folder opens emptyArea context menu (Grid and Table modes)
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    await wrapper.get('[data-dashboard-view="folder"] .folder-manager-body').trigger('contextmenu');
    await nextTick();
    expect((wrapper.vm as any).explorerCtxMenu.emptyArea).toBe(true);
    expect(wrapper.find('[data-ctx-action="create-folder"]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="add"]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="refresh"]').exists()).toBe(true);

    // Table mode empty area right-click (on both [data-explorer-table] empty space and .folder-manager-body below rows)
    if (wrapper.find('[data-view-toggle="table"]').exists()) {
      await wrapper.get('[data-view-toggle="table"]').trigger('click');
      await nextTick();
    }
    (wrapper.vm as any).explorerCtxMenu.open = false;
    await nextTick();
    await wrapper.get('[data-dashboard-view="folder"] [data-explorer-table]').trigger('contextmenu');
    await nextTick();
    expect((wrapper.vm as any).explorerCtxMenu.open).toBe(true);
    expect((wrapper.vm as any).explorerCtxMenu.emptyArea).toBe(true);
    expect(wrapper.find('[data-ctx-action="create-folder"]').exists()).toBe(true);

    (wrapper.vm as any).explorerCtxMenu.open = false;
    await nextTick();
    await wrapper.get('[data-dashboard-view="folder"] .folder-manager-body').trigger('contextmenu');
    await nextTick();
    expect((wrapper.vm as any).explorerCtxMenu.open).toBe(true);
    expect((wrapper.vm as any).explorerCtxMenu.emptyArea).toBe(true);

    // Single Headroom header: DashboardFolderHeader removed, and folder ⋯ menu moved to sidebar tree (#4)
    expect(wrapper.find('.folder-manager-top').exists()).toBe(false);
    expect(wrapper.find('[data-headroom-folder-menu]').exists()).toBe(false);
  });

  it('populates sidebarFolders titles with untitled fallback and fetches drive files when showFilesInTree turns ON', async () => {
    vi.mocked(driveApi.getFolderItems).mockResolvedValue({
      items: [{ id: 'df-tree', name: '', kind: 'file', folderId: 'folder-home', sizeBytes: 100 } as any],
      nextCursor: null,
    });
    const wrapper = mountDashboard();
    await flushPromises();

    await wrapper.get('[data-folder-toggle="folder-home"]').trigger('click');
    await nextTick();
    useExplorerLayoutPrefs().setShowFilesInTree(true);
    await flushPromises();

    const fileRows = (wrapper.vm as any).sidebarFolders.filter((r: any) => r.kind === 'file');
    expect(fileRows.length).toBeGreaterThan(0);
    expect(fileRows.every((r: any) => typeof r.title === 'string' && r.title.length > 0)).toBe(true);
  });

  it('syncs Избранное reactively on Главная for folders, albums, and resources', async () => {
    vi.mocked(canvas.list).mockResolvedValue({
      own: [{ id: 'c1', title: 'Маршрут', folderId: 'folder-home', updatedAt: '2026-11-20T10:00:00Z' }],
      shared: [],
      public: [],
      welcome: null,
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();

    (wrapper.vm as any).onCtxMenuToggleFavorite([
      { key: 'folder:folder-home', id: 'folder-home', kind: 'folder', name: 'Поездки' },
      { key: 'album:alb-1', id: 'alb-1', kind: 'space', name: 'Семья' },
      { key: 'canvas:c1', id: 'c1', kind: 'canvas', name: 'Маршрут' },
    ]);
    await nextTick();

    const favBox = wrapper.get('[data-home-favorites]');
    expect(favBox.find('[data-favorite-tile="folder:folder-home"]').exists()).toBe(true);
    expect(favBox.find('[data-favorite-tile="album:alb-1"]').exists()).toBe(true);
    expect(favBox.find('[data-favorite-tile="canvas:c1"]').exists()).toBe(true);
    expect(favBox.text()).toContain('Маршрут');
  });

  it('renders 3-tab mobile bottom bar without Меню/Поиск, opens mobile drawer via top-left button in Home/Files/Media, and preserves sidebarCollapsed across modes', async () => {
    isNativePlatform.mockReturnValue(true);
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === LAYOUT.dashboardDrawer,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.findAll('.m-tab')).toHaveLength(3);
    expect(wrapper.find('[data-mobile-tab="search"]').exists()).toBe(false);
    expect(wrapper.find('[data-mobile-tab="menu"]').exists()).toBe(false);
    expect(wrapper.find('.m-tab-menu').exists()).toBe(false);

    // Top-left sidebar button is visible in Home even when sidebarCollapsed is false
    expect(useExplorerLayoutPrefs().sidebarCollapsed.value).toBe(false);
    expect(wrapper.find('[data-sidebar-expand-btn]').exists()).toBe(true);
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).mobileSidebarOpen).toBe(true);
    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('mobile-open');

    // Close drawer, switch to Files, verify top-left button opens drawer
    await wrapper.get('[data-sidebar-close]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).mobileSidebarOpen).toBe(false);

    await wrapper.get('[data-mobile-tab="explorer"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-sidebar-expand-btn]').exists()).toBe(true);
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).mobileSidebarOpen).toBe(true);
    await wrapper.get('[data-sidebar-close]').trigger('click');
    await nextTick();

    // Collapse desktop pref and enter Gallery mode
    useExplorerLayoutPrefs().setSidebarCollapsed(true);
    await nextTick();
    await wrapper.get('[data-mobile-tab="gallery"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });
    expect((wrapper.vm as any).sidebarMode).toBe('media');
    expect(useExplorerLayoutPrefs().sidebarCollapsed.value).toBe(true);

    // Top-left button inside DrivePhotos opens mobile drawer without losing mode
    expect(wrapper.find('[data-sidebar-expand-btn]').exists()).toBe(true);
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).mobileSidebarOpen).toBe(true);
    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('mobile-open');

    // Switching back to Файлы preserves sidebarCollapsed
    await wrapper.get('[data-mode-btn="files"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).sidebarMode).toBe('files');
    expect(useExplorerLayoutPrefs().sidebarCollapsed.value).toBe(true);
  });

  it('supports 2-finger pinch-to-zoom column density (1..4) in Files grid mode without affecting table mode or triggering accidental clicks', async () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === LAYOUT.dashboardDrawer,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
    const wrapper = mountDashboard();
    await flushPromises();

    const mainEl = wrapper.get('main.app-main.dashboard').element as HTMLElement;
    const shellEl = wrapper.get('.dashboard-shell');
    expect(shellEl.attributes('data-mobile-tile-cols')).toBe('2');

    const fireTouch = (type: 'touchstart' | 'touchmove' | 'touchend', pts: Array<{ x: number; y: number }>) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'touches', {
        value: pts.map((p, idx) => ({ identifier: idx, clientX: p.x, clientY: p.y, target: mainEl })),
        configurable: true,
      });
      mainEl.dispatchEvent(ev);
      return ev;
    };

    // Pinch together (ratio <= 0.82): 2 -> 3 -> 4 cols & HUD pill displays density
    fireTouch('touchstart', [{ x: 100, y: 200 }, { x: 260, y: 200 }]);
    const move1 = fireTouch('touchmove', [{ x: 100, y: 200 }, { x: 220, y: 200 }]); // 120/160 = 0.75
    expect(move1.defaultPrevented).toBe(true);
    await nextTick();
    expect(shellEl.attributes('data-mobile-tile-cols')).toBe('3');
    expect(wrapper.get('[data-testid="pinch-density-hud"]').text()).toBe('3 в ряд');

    fireTouch('touchmove', [{ x: 100, y: 200 }, { x: 190, y: 200 }]); // 90/120 = 0.75
    await nextTick();
    expect(shellEl.attributes('data-mobile-tile-cols')).toBe('4');
    expect(wrapper.get('[data-testid="pinch-density-hud"]').text()).toBe('4 в ряд');
    expect(localStorage.getItem('qspace:mobileTileCols')).toBe('4');

    // Spread apart (one continuous gesture, cumulative log2 ratio vs the initial 160px distance): 4 -> 3 -> 2 -> 1 col
    fireTouch('touchmove', [{ x: 100, y: 200 }, { x: 240, y: 200 }]); // 140/160 = 0.875
    await nextTick();
    expect(shellEl.attributes('data-mobile-tile-cols')).toBe('3');
    fireTouch('touchmove', [{ x: 100, y: 200 }, { x: 265, y: 200 }]); // 165/160 = 1.03
    await nextTick();
    expect(shellEl.attributes('data-mobile-tile-cols')).toBe('2');
    fireTouch('touchmove', [{ x: 100, y: 200 }, { x: 300, y: 200 }]); // 200/160 = 1.25
    await nextTick();
    expect(shellEl.attributes('data-mobile-tile-cols')).toBe('1');
    fireTouch('touchend', []);

    // Switch to table view -> data-mobile-tile-cols removed and pinch does not affect table mode
    useExplorerLayoutPrefs().setViewMode('table');
    await nextTick();
    expect(shellEl.attributes('data-mobile-tile-cols')).toBeUndefined();
    fireTouch('touchstart', [{ x: 100, y: 200 }, { x: 260, y: 200 }]);
    const tableMove = fireTouch('touchmove', [{ x: 100, y: 200 }, { x: 180, y: 200 }]);
    expect(tableMove.defaultPrevented).toBe(false);
    expect(useExplorerLayoutPrefs().mobileTileCols.value).toBe(1);
    fireTouch('touchend', []);
  });

  it('highlights Files mode on Q Space/home, persists home in lastExplorerRoute, avoids stale FAB folderId, and navigates ↑ correctly', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    // Select a subfolder first (so selectedFolderId was set), then navigate to Q Space/home
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-home' });

    await wrapper.get('[data-home-link]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });

    // Mode switch & Mobile Tab Bar highlight 'files'/'explorer' and canGoUp is false
    expect((wrapper.vm as any).sidebarMode).toBe('files');
    expect((wrapper.vm as any).mobileTabActivity).toBe('explorer');
    expect(wrapper.get('[data-mode-btn="files"]').classes()).toContain('active');
    expect(wrapper.get('[data-sidebar-home-btn]').classes()).not.toContain('active');
    expect(wrapper.get('[data-nav-up]').attributes('disabled')).toBeDefined();

    // Clicking + FAB on Q Space/home opens AddDialog with empty folderId (not stale 'folder-home')
    await wrapper.get('[data-explorer-fab]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).addDialog.open).toBe(true);
    expect((wrapper.vm as any).addDialog.folderId).toBe('');
    (wrapper.vm as any).closeAddDialog();

    // lastExplorerRoute saves { kind: 'home' } across Главная -> Файлы switch
    expect(useExplorerLayoutPrefs().lastExplorerRoute.value).toEqual({ kind: 'home' });
    await wrapper.get('[data-sidebar-home-btn]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    await wrapper.get('[data-mode-btn="files"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });

    // ↑ Up from top-level folder navigates to Q Space/home (not recent)
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    await wrapper.get('[data-nav-up]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });

    // ↑ Up from Yandex nested path /a/b goes to /a, and from / goes to Q Space/home
    (wrapper.vm as any).openYandexPath('/a/b');
    await nextTick();
    expect(wrapper.get('[data-nav-up]').attributes('disabled')).toBeUndefined();
    await wrapper.get('[data-nav-up]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'yandex', path: '/a' });
    await wrapper.get('[data-nav-up]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'yandex', path: '/' });
    await wrapper.get('[data-nav-up]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });

    // ↑ Up from Space is enabled and navigates back to Spaces overview
    (wrapper.vm as any).selectDashboardSection({ kind: 'space', spaceId: 'alb-1' });
    await nextTick();
    expect(wrapper.get('[data-nav-up]').attributes('disabled')).toBeUndefined();
    await wrapper.get('[data-nav-up]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'spaces' });
  });

  it('T-057: renders empty Home Spaces add tile as a standard card (no .dashboard-add-tile-folder) and deduplicates Sort/Filter on /spaces & /shared', async () => {
    vi.stubEnv('VITE_QSPACE_SHARED_MOUNTS_ENABLED', '1');
    vi.mocked(spacesApi.list).mockResolvedValueOnce({ spaces: [] });
    resetSpaces();
    try {
      const wrapper = mountDashboard();
      await flushPromises();

      // Home empty Spaces block uses standard .dash-grid + .dashboard-add-tile (not horizontal bar)
      const emptySpacesWrap = wrapper.find('[data-recent-spaces-empty]');
      expect(emptySpacesWrap.exists()).toBe(true);
      expect(emptySpacesWrap.classes()).toContain('dash-grid');
      expect(emptySpacesWrap.classes()).not.toContain('subfolder-grid');
      const addSpaceTile = emptySpacesWrap.get('[data-feed-add="spaces"]');
      expect(addSpaceTile.classes()).toContain('dashboard-add-tile');
      expect(addSpaceTile.classes()).not.toContain('dashboard-add-tile-folder');

      // On /spaces: DashboardSortMenu is hidden and DashboardSpacesOverview is shown (single filter button in search bar)
      (wrapper.vm as any).selectDashboardSection({ kind: 'spaces' });
      await flushPromises();
      expect(wrapper.find('[data-sort-menu-trigger]').exists()).toBe(false);
      expect(wrapper.find('[data-dashboard-view="spaces"]').exists()).toBe(true);
      expect(wrapper.findAll('[data-testid="s2-filter-toggle"]')).toHaveLength(1);
      // «Создать Space» is in the top bar, once.
      expect(wrapper.findAll('[data-testid="spaces-create"]')).toHaveLength(1);
      expect(wrapper.get('[data-headroom-bar] [data-testid="spaces-create"]').text()).toContain('Создать Space');

      // On /shared (with shared mounts enabled): DashboardSortMenu is hidden (single filter button in search bar)
      (wrapper.vm as any).selectDashboardSection({ kind: 'shared' });
      await flushPromises();
      expect(wrapper.find('[data-sort-menu-trigger]').exists()).toBe(false);
      expect(wrapper.findAll('[data-testid="s2-filter-toggle"]')).toHaveLength(1);
      expect(wrapper.find('[data-testid="spaces-create"]').exists()).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('creates share_bundle + opens UnifiedSharePanel on DrivePhotos share-photos and syncs album on select-album', async () => {
    dashboardRoute.query = { activity: 'gallery' };
    const wrapper = mountDashboard();
    await flushPromises();

    await wrapper.get('[data-stub-select-album]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).galleryAlbumId).toBe('alb-1');
    expect(wrapper.get('[data-drive-photos-stub]').attributes('data-album')).toBe('alb-1');

    const listCallsBefore = vi.mocked(spacesApi.list).mock.calls.length;
    await wrapper.get('[data-stub-share-photos]').trigger('click');
    await flushPromises();
    expect(spacesApi.create).toHaveBeenCalledWith(expect.any(String), { kind: 'share_bundle', unlisted: true });
    expect(spacesApi.addItems).toHaveBeenCalledWith('alb-shared-new', ['f0', 'f1']);
    expect((wrapper.vm as any).unifiedShare?.targetId).toBe('alb-shared-new');
    expect((wrapper.vm as any).unifiedShare?.tempBundleId).toBe('alb-shared-new');
    expect(vi.mocked(spacesApi.list).mock.calls.length).toBe(listCallsBefore);

    // Closing without enabling a link or inviting deletes the empty share_bundle
    (wrapper.vm as any).onCloseUnifiedShare({
      hasLink: false,
      grantCount: 0,
      convertedToAlbum: false,
      targetId: 'alb-shared-new',
    });
    await flushPromises();
    expect(spacesApi.remove).toHaveBeenCalledWith('alb-shared-new');
    expect((wrapper.vm as any).unifiedShare).toBeNull();
  });

  it('keeps album creation in Media and opens the new gallery album', async () => {
    dashboardRoute.query = { activity: 'gallery' };
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    const creating = vm.createSpace();
    await vi.waitFor(() => expect(currentAppDialog.value).not.toBeNull());
    currentAppDialog.value!.settle('Новый альбом');
    await creating;
    await flushPromises();

    expect(spacesApi.create).toHaveBeenCalledWith('Новый альбом');
    expect(vm.activeSection).toEqual({ kind: 'gallery' });
    expect(vm.galleryAlbumId).toBe('alb-shared-new');
    expect(wrapper.get('[data-drive-photos-stub]').attributes('data-album')).toBe('alb-shared-new');
  });

  it('restores DashboardSortMenu in ExplorerHeadroomBar and syncs sort order across both Grid tiles and ExplorerTableView rows', async () => {
    vi.mocked(driveApi.getFolderItems).mockResolvedValue({ items: [], nextCursor: null });
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        {
          id: 'folder-home',
          name: 'Поездки',
          role: 'owner',
          parentId: null,
          canvases: [
            { id: 'c-old', title: 'Alpha план', folderId: 'folder-home', updatedAt: '2026-11-01T10:00:00Z' },
            { id: 'c-new', title: 'Zeta билеты', folderId: 'folder-home', updatedAt: '2026-11-25T10:00:00Z' },
          ],
          htmlDocuments: [],
        },
      ],
      shared: [],
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();

    // Sort trigger sits inside ExplorerHeadroomBar while unified filter button sits inside ExplorerInlineSearch (#8.3)
    const headroom = wrapper.get('[data-headroom-bar]');
    expect(headroom.find('[data-testid="s2-filter-toggle"]').exists()).toBe(true);
    expect(headroom.find('[data-filter-menu-trigger]').exists()).toBe(false);
    expect(headroom.find('[data-sort-menu-trigger]').exists()).toBe(true);

    // Open folder in Grid mode: default updated-desc puts Zeta before Alpha
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    let gridKeys = wrapper.findAll('[data-dashboard-view="folder"] .canvas-card[data-select-key]').map((el) => el.attributes('data-select-key'));
    expect(gridKeys).toEqual(['canvas:c-new', 'canvas:c-old']);

    // Switch to title-asc via Headroom DashboardSortMenu
    await headroom.get('[data-sort-menu-trigger]').trigger('click');
    await nextTick();
    await wrapper.get('[data-sort-option="title-asc"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).sortMode).toBe('title-asc');
    gridKeys = wrapper.findAll('[data-dashboard-view="folder"] .canvas-card[data-select-key]').map((el) => el.attributes('data-select-key'));
    expect(gridKeys).toEqual(['canvas:c-old', 'canvas:c-new']);

    // Switch to Table mode -> inherits title-asc (Alpha before Zeta)
    await wrapper.get('[data-view-toggle="table"]').trigger('click');
    await nextTick();
    let tableKeys = wrapper.findAll('[data-dashboard-view="folder"] [data-row-key]').map((el) => el.attributes('data-row-key'));
    expect(tableKeys).toEqual(['canvas:c-old', 'canvas:c-new']);

    // Switch to title-desc via Headroom DashboardSortMenu -> Table updates immediately (Zeta before Alpha)
    await headroom.get('[data-sort-menu-trigger]').trigger('click');
    await nextTick();
    await wrapper.get('[data-sort-option="title-desc"]').trigger('click');
    await nextTick();
    tableKeys = wrapper.findAll('[data-dashboard-view="folder"] [data-row-key]').map((el) => el.attributes('data-row-key'));
    expect(tableKeys).toEqual(['canvas:c-new', 'canvas:c-old']);

    // Switch to updated-asc -> Table sorts oldest first (Alpha before Zeta)
    await headroom.get('[data-sort-menu-trigger]').trigger('click');
    await nextTick();
    await wrapper.get('[data-sort-option="updated-asc"]').trigger('click');
    await nextTick();
    tableKeys = wrapper.findAll('[data-dashboard-view="folder"] [data-row-key]').map((el) => el.attributes('data-row-key'));
    expect(tableKeys).toEqual(['canvas:c-old', 'canvas:c-new']);

    // #8.3: Album view keeps the unified inline search filter toggle (no separate space filter button)
    (wrapper.vm as any).selectDashboardSection({ kind: 'space', spaceId: 'alb-1' });
    await nextTick();
    // A Space sorts with its own PrioritySortBar.
    expect(headroom.find('[data-sort-menu-trigger]').exists()).toBe(false);
    expect(headroom.find('[data-testid="s2-filter-toggle"]').exists()).toBe(true);
    expect(headroom.find('[data-headroom-space-filter]').exists()).toBe(false);
    expect(headroom.find('[data-filter-menu-trigger]').exists()).toBe(false);
  });

  it('renders contextual ExplorerInlineSearch with scope pills in ExplorerHeadroomBar, filters Grid & Table in home and folders, and clears on ×', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'c-unfiled-1', title: 'Корневой бюджет', folderId: null, updatedAt: '2026-11-22T10:00:00Z' },
        { id: 'c-unfiled-2', title: 'План ремонта', folderId: null, updatedAt: '2026-11-23T10:00:00Z' },
      ],
      shared: [],
      public: [],
      welcome: null,
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();

    const searchInput = wrapper.get('[data-s2-input]');
    expect(wrapper.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(searchInput.attributes('placeholder')).toBe('Поиск в Q Space…');

    // Q Space/home has global placeholder (never 'Q disk') and filters in both Grid and Table
    await wrapper.get('[data-home-link]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).s2ScopeLabel).toBeNull();
    expect(wrapper.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(searchInput.attributes('placeholder')).toBe('Поиск в Q Space…');

    await searchInput.setValue('бюджет');
    await nextTick();
    let homeText = wrapper.get('[data-dashboard-view="home"]').text();
    expect(homeText).toContain('Корневой бюджет');
    expect(homeText).not.toContain('План ремонта');
    expect(homeText).not.toContain('Поездки');

    await wrapper.get('[data-view-toggle="table"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-dashboard-view="home"] [data-row-key="canvas:c-unfiled-1"]').exists()).toBe(true);
    expect(wrapper.find('[data-dashboard-view="home"] [data-row-key="canvas:c-unfiled-2"]').exists()).toBe(false);
    expect(wrapper.find('[data-dashboard-view="home"] [data-row-key="folder:folder-home"]').exists()).toBe(false);

    // Clear on × restores home items & subfolder
    await wrapper.get('[data-s2-clear]').trigger('click');
    await nextTick();
    expect((searchInput.element as HTMLInputElement).value).toBe('');
    expect(wrapper.find('[data-dashboard-view="home"] [data-row-key="canvas:c-unfiled-2"]').exists()).toBe(true);
    expect(wrapper.find('[data-dashboard-view="home"] [data-row-key="folder:folder-home"]').exists()).toBe(true);

    // Folder contextual placeholder and recursive filtering (subfolders + items in both Table and Grid)
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-s2-scope-pill]').exists()).toBe(false);
    expect(searchInput.attributes('placeholder')).toBe('Поиск в «Поездки»…');

    await searchInput.setValue('Грузия');
    await nextTick();
    expect(wrapper.find('[data-dashboard-view="folder"] [data-row-key="folder:folder-child"]').exists()).toBe(true);
    expect(wrapper.find('[data-dashboard-view="folder"] [data-row-key="canvas:c1"]').exists()).toBe(false);
    // Inline 2-segment scope toggle appears in ActiveFiltersStrip while searching inside folder
    expect(wrapper.find('[data-testid="afs-scope-toggle"]').exists()).toBe(true);
    await wrapper.get('[data-s2-inline-scope="global"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).s2ScopeMode).toBe('global');

    await wrapper.get('[data-view-toggle="grid"]').trigger('click');
    await nextTick();
    const folderGrid = wrapper.get('[data-dashboard-view="folder"]');
    expect(folderGrid.text()).toContain('Грузия');
    expect(folderGrid.text()).not.toContain('Маршрут');
    expect(folderGrid.find('[data-folder-empty]').exists()).toBe(false);

    // Navigating to another folder resets s2ScopeMode back to 'current'
    (wrapper.vm as any).selectFolder('folder-child');
    await nextTick();
    expect((wrapper.vm as any).s2ScopeMode).toBe('current');
    expect(searchInput.attributes('placeholder')).toBe('Поиск в «Грузия»…');

    await wrapper.get('[data-s2-clear]').trigger('click');
    await nextTick();

    // Album & Yandex Disk contextual placeholders
    (wrapper.vm as any).selectDashboardSection({ kind: 'space', spaceId: 'alb-1' });
    await flushPromises();
    expect(searchInput.attributes('placeholder')).toBe('Поиск в «Семья»…');

    (wrapper.vm as any).openYandexPath('/');
    await nextTick();
    expect(searchInput.attributes('placeholder')).toBe('Поиск в «Яндекс Диск»…');

    (wrapper.vm as any).openYandexPath('/Фото/Отпуск');
    await nextTick();
    expect(searchInput.attributes('placeholder')).toBe('Поиск в «Отпуск»…');
  });

  it('a phone-wide browser window has the bottom bar even with a mouse', async () => {
    isNativePlatform.mockReturnValue(false);
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === LAYOUT.dashboardDrawer || query === LAYOUT.phoneOnly,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    const wrapper = mountDashboard();
    await flushPromises();
    expect(wrapper.find('[data-mobile-tabbar]').exists()).toBe(true);
    expect(wrapper.get('.dashboard-view').classes()).toContain('is-phone-web');
    wrapper.unmount();
  });

  it('B-008: never enables Android mode in a narrow web browser (<= 768px), keeps desktop popovers + expand-sidebar drawer trigger, and enables Android mode only when Capacitor.isNativePlatform() === true', async () => {
    const stubNarrowMatchMedia = () => {
      vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
        matches: query === LAYOUT.dashboardDrawer,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })));
    };

    // 1. Narrow web browser (Capacitor.isNativePlatform() === false, viewport <= 768px)
    isNativePlatform.mockReturnValue(false);
    stubNarrowMatchMedia();
    const webWrapper = mountDashboard();
    await flushPromises();

    expect(webWrapper.get('.dashboard-view').classes()).not.toContain('is-android-app');
    expect(webWrapper.find('[data-mobile-tabbar]').exists()).toBe(false);
    expect(webWrapper.find('[data-activity-bar]').exists()).toBe(false);
    expect(webWrapper.find('[data-sidebar-expand-btn]').exists()).toBe(true);

    // Compact mobile search trigger expands search & opens Filter sheet + Sort bottom sheet on narrow web (#2, #14)
    await webWrapper.get('[data-testid="s2-mobile-trigger"]').trigger('click');
    await nextTick();
    await webWrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).not.toBeNull();
    await webWrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    await webWrapper.get('[data-testid="s2-mobile-back"]').trigger('click');
    await nextTick();

    await webWrapper.get('[data-sort-menu-trigger]').trigger('click');
    await nextTick();
    expect(document.body.querySelector('[data-sort-menu]')?.classList.contains('dashboard-menu-sheet')).toBe(true);
    await webWrapper.get('[data-sort-menu-trigger]').trigger('click');
    await nextTick();

    // Expand button in Headroom opens the slide-out overlay drawer, and close button closes it
    await webWrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();
    expect((webWrapper.vm as any).mobileSidebarOpen).toBe(true);
    expect(webWrapper.get('.dashboard-sidebar').classes()).toContain('mobile-open');

    await webWrapper.get('[data-sidebar-close]').trigger('click');
    await nextTick();
    expect((webWrapper.vm as any).mobileSidebarOpen).toBe(false);

    await webWrapper.get('[data-mode-btn="media"]').trigger('click');
    await nextTick();
    expect((webWrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });

    webWrapper.unmount();

    // 2. Native Android app (Capacitor.isNativePlatform() === true, viewport <= 768px)
    isNativePlatform.mockReturnValue(true);
    stubNarrowMatchMedia();
    const androidWrapper = mountDashboard();
    await flushPromises();

    expect(androidWrapper.get('.dashboard-view').classes()).toContain('is-android-app');
    expect(androidWrapper.find('[data-mobile-tabbar]').exists()).toBe(true);
    expect(androidWrapper.findAll('.m-tab')).toHaveLength(3);
    expect(androidWrapper.find('[data-mobile-tab="search"]').exists()).toBe(false);
    expect(androidWrapper.find('[data-mobile-tab="menu"]').exists()).toBe(false);
    expect(androidWrapper.find('[data-sidebar-expand-btn]').exists()).toBe(true);

    // Sort menu opens as phone bottom sheet teleported to body
    await androidWrapper.get('[data-sort-menu-trigger]').trigger('click');
    await nextTick();
    expect(document.body.querySelector('[data-sort-menu]')?.classList.contains('dashboard-menu-sheet')).toBe(true);
  });

  it('Esc hierarchy in Files: closes Create Folder modal, two-stage Esc on S2 search, then clears selectedKeys and sidebar treeSelectedKeys; guards virtual Inbox', async () => {
    vi.mocked(canvas.list).mockResolvedValue({
      own: [
        { id: 'c-unfiled', title: 'Входящий канвас', folderId: null, updatedAt: '2026-11-21T10:00:00Z' },
        { id: 'c1', title: 'Маршрут', folderId: 'folder-home', updatedAt: '2026-11-20T10:00:00Z' },
      ],
      shared: [],
      public: [],
      welcome: null,
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();

    // Synthetic Inbox folder is removed: unfiled items live directly in Home (Домашняя) without any legacy-resource-inbox entry.
    expect((wrapper.vm as any).folderSummaries.some((f: any) => f.id === 'legacy-resource-inbox' || f.name === 'Inbox')).toBe(false);
    vi.mocked(driveApi.getFolderItems).mockClear();
    (wrapper.vm as any).selectDashboardSection({ kind: 'home' });
    await flushPromises();
    expect(wrapper.text()).toContain('Входящий канвас');
    const calledWithInbox = vi.mocked(driveApi.getFolderItems).mock.calls.some(([id]) => id === 'legacy-resource-inbox');
    expect(calledWithInbox).toBe(false);

    // Open folder-home & select folder in sidebar (sets treeSelectedKeys) + select an item in selectedKeys
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-dashboard-folder="folder-home"]').classes()).toContain('tree-selected');
    (wrapper.vm as any).selectedKeys = ['canvas:c1'];
    await nextTick();

    // 1. Create Folder modal closes on Escape even when focus is outside modal
    (wrapper.vm as any).openCreateGroupModal();
    await nextTick();
    expect((wrapper.vm as any).folderModal.open).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect((wrapper.vm as any).folderModal.open).toBe(false);
    // Selection remains intact while closing modal
    expect((wrapper.vm as any).selectedKeys).toEqual(['canvas:c1']);

    // 2. Two-stage Esc on S2 search & unified filter popover (#8.1 & #8.3)
    const searchInput = wrapper.get('[data-s2-input]');
    await searchInput.trigger('focus');
    await searchInput.setValue('Марш');
    await nextTick();
    await wrapper.get('[data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).not.toBeNull();

    // 1st Esc collapses filter popover, keeps query and selection
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).toBeNull();
    expect((wrapper.vm as any).searchQuery).toBe('Марш');
    expect((wrapper.vm as any).selectedKeys).toEqual(['canvas:c1']);

    // 2nd Esc clears query without re-opening popover, keeps selection
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await nextTick();
    expect((wrapper.vm as any).searchQuery).toBe('');
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).toBeNull();
    expect((wrapper.vm as any).selectedKeys).toEqual(['canvas:c1']);

    // DashboardView's own card menu (openMenuCanvasId with .card-menu[data-card-menu] in DOM) closes on Esc without clearing selection
    (wrapper.vm as any).openMenuCanvasId = 'canvas:c1';
    const ownCardMenu = document.createElement('div');
    ownCardMenu.className = 'card-menu';
    ownCardMenu.setAttribute('data-card-menu', 'canvas:c1');
    document.body.appendChild(ownCardMenu);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await nextTick();
    expect((wrapper.vm as any).openMenuCanvasId).toBe('');
    expect((wrapper.vm as any).selectedKeys).toEqual(['canvas:c1']);
    ownCardMenu.remove();

    // Child menu in DOM (.card-menu from Space/Yandex) prevents DashboardView from clearing selection on Esc
    const childMenu = document.createElement('div');
    childMenu.className = 'card-menu';
    document.body.appendChild(childMenu);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toEqual(['canvas:c1']);
    childMenu.remove();

    // Already defaultPrevented Esc is ignored by DashboardView
    const preventedEsc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    preventedEsc.preventDefault();
    window.dispatchEvent(preventedEsc);
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toEqual(['canvas:c1']);

    // 3rd Esc clears both workspace selectedKeys and sidebar treeSelectedKeys
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await nextTick();
    expect((wrapper.vm as any).selectedKeys).toEqual([]);
    expect(wrapper.get('[data-dashboard-folder="folder-home"]').classes()).not.toContain('tree-selected');
  });

  it('right-click Properties on a Drive file opens DriveFileProperties dialog', async () => {
    vi.mocked(driveApi.getFolderItems).mockResolvedValue({
      items: [
        {
          kind: 'file',
          id: 'df-prop-1',
          name: 'Passport.pdf',
          mime: 'application/pdf',
          sizeBytes: 2048,
          sortDate: '2026-11-22T10:00:00Z',
          updatedAt: '2026-11-22T10:00:00Z',
          ownerId: 'user-1',
          folderId: 'folder-home',
        },
      ],
      nextCursor: null,
    });

    const wrapper = mountDashboard();
    await flushPromises();

    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await flushPromises();

    // Right-click the drive file in table or grid via handler
    (wrapper.vm as any).onGridDriveFileContextMenu(
      new MouseEvent('contextmenu', { clientX: 120, clientY: 160 }),
      {
        kind: 'file',
        id: 'df-prop-1',
        name: 'Passport.pdf',
        mime: 'application/pdf',
        sizeBytes: 2048,
        sortDate: '2026-11-22T10:00:00Z',
        updatedAt: '2026-11-22T10:00:00Z',
        ownerId: 'user-1',
        folderId: 'folder-home',
      },
    );
    await nextTick();

    const propsBtn = wrapper.get('[data-explorer-context-menu] [data-ctx-action="properties"]');
    expect(propsBtn.text()).toContain('Свойства');
    await propsBtn.trigger('click');
    await nextTick();

    expect((wrapper.vm as any).propertiesFile).toEqual({ id: 'df-prop-1', name: 'Passport.pdf' });
    await vi.waitFor(() => {
      expect(wrapper.find('[data-properties-backdrop]').exists()).toBe(true);
    });
  });

  it('keeps Gallery mode on show-folder-in-gallery and expands GallerySidebar branch for nested folder and root', async () => {
    dashboardRoute.query = { activity: 'gallery' };
    const wrapper = mountDashboard();
    await flushPromises();

    // Start in an album inside Gallery
    (wrapper.vm as any).galleryAlbumId = 'alb-1';
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });

    // Collapse Q Space tree group in GallerySidebar
    await wrapper.get('[data-gallery-tree-group="qspace"] .gs-group-btn').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-gallery-folder="folder-child"]').exists()).toBe(false);

    // Emit show-folder-in-gallery for nested folder-child
    await wrapper.get('[data-stub-show-folder]').trigger('click');
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });
    expect((wrapper.vm as any).gallerySection).toBe('library');
    expect((wrapper.vm as any).galleryAlbumId).toBeNull();
    expect((wrapper.vm as any).galleryFolderId).toBe('folder-child');
    expect(wrapper.get('[data-drive-photos-stub]').attributes('data-folder')).toBe('folder-child');
    expect(wrapper.find('[data-gallery-folder="folder-child"]').exists()).toBe(true);
    expect(wrapper.get('[data-gallery-folder="folder-child"]').classes()).toContain('active');

    // Emit show-folder-in-gallery for root
    await wrapper.get('[data-stub-show-root]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'gallery' });
    expect((wrapper.vm as any).galleryFolderId).toBe('root');
    expect(wrapper.get('[data-gallery-tree-root="home"]').classes()).toContain('active');
  });

  it('transfers Gallery photo focus to Файлы in both Grid and Table modes and ignores cleared focus after Esc', async () => {
    vi.mocked(driveApi.getFolderItems).mockImplementation(async (folderId: string, opts?: { slice?: string }) => {
      if (folderId === 'folder-child' && opts?.slice === 'media') {
        return {
          items: [
            {
              kind: 'photo',
              id: 'df-photo-1',
              name: 'georgia.jpg',
              mime: 'image/jpeg',
              sizeBytes: 4096,
              sortDate: '2026-11-22T10:00:00Z',
              updatedAt: '2026-11-22T10:00:00Z',
              ownerId: 'user-1',
              folderId: 'folder-child',
            },
          ],
          nextCursor: null,
        };
      }
      if (folderId === 'root' && opts?.slice === 'media') {
        return {
          items: [
            {
              kind: 'photo',
              id: 'df-root-1',
              name: 'home-pic.jpg',
              mime: 'image/jpeg',
              sizeBytes: 2048,
              sortDate: '2026-11-22T10:00:00Z',
              updatedAt: '2026-11-22T10:00:00Z',
              ownerId: 'user-1',
              folderId: null,
            },
          ],
          nextCursor: null,
        };
      }
      return { items: [], nextCursor: null };
    });

    let activeTransfer: { fileId: string; folderId: string | null; shared: boolean; selectedIds: string[] } | null = null;
    dashboardRoute.query = { activity: 'gallery' };

    const wrapper = mount(DashboardView, {
      attachTo: document.body,
      global: {
        stubs: {
          RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : \'\'"><slot /></a>' },
          DrivePhotos: {
            props: ['activeSection', 'externalAlbumId', 'externalAlbumMembersCount', 'externalFolderId'],
            methods: {
              getActiveFocusTransfer() {
                return activeTransfer;
              },
            },
            template: '<div data-drive-photos-stub>Gallery</div>',
          },
          DashboardTrash: { template: '<div />' },
          DashboardYandexDisk: { template: '<div />' },
        },
      },
    });
    await flushPromises();

    // 1. Folder photo transfer in Grid mode
    activeTransfer = { fileId: 'df-photo-1', folderId: 'folder-child', shared: false, selectedIds: ['df-photo-1'] };
    await wrapper.get('[data-mode-btn="files"]').trigger('click');
    await flushPromises();
    await nextTick();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-child' });
    expect((wrapper.vm as any).selectedKeys).toEqual(['drive-file:df-photo-1']);
    expect(wrapper.get('[data-dashboard-view="folder"] [data-select-key="drive-file:df-photo-1"]').attributes('data-selected')).toBe('true');

    // 2. Root photo transfer in Table mode
    useExplorerLayoutPrefs().setViewMode('table');
    await wrapper.get('[data-mode-btn="media"]').trigger('click');
    await nextTick();
    activeTransfer = { fileId: 'df-root-1', folderId: null, shared: false, selectedIds: ['df-root-1'] };
    await wrapper.get('[data-mode-btn="files"]').trigger('click');
    await flushPromises();
    await nextTick();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });
    expect((wrapper.vm as any).selectedKeys).toEqual(['drive-file:df-root-1']);
    expect(wrapper.get('[data-dashboard-view="home"] [data-explorer-table] [data-select-key="drive-file:df-root-1"]').attributes('data-selected')).toBe('true');

    // 3. Cleared focus (e.g. after Esc in Gallery) -> switching to Files does NOT select stale photo
    await wrapper.get('[data-mode-btn="media"]').trigger('click');
    await nextTick();
    activeTransfer = null;
    await wrapper.get('[data-mode-btn="files"]').trigger('click');
    await flushPromises();
    await nextTick();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });
    expect((wrapper.vm as any).selectedKeys).toEqual([]);
  });

  it('B-020: unifies Grid/Table toggle without .dashboard-list-view corruption, cleans album header/menu, navigates in-album 2nd-level subfolders with ↑/←, and reloads on drop into open album', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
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
          htmlDocuments: [],
        },
        {
          id: 'folder-grandchild',
          name: 'Тбилиси',
          role: 'owner',
          parentId: 'folder-child',
          canvases: [],
          htmlDocuments: [],
        },
      ],
      shared: [],
    } as never);
    vi.mocked(spacesApi.get).mockResolvedValue({
      id: 'alb-1',
      name: 'Семья',
      role: 'owner',
      owner: { id: 'user-1', name: 'Vlad', email: 'vlad@example.com' },
      members: [],
      sources: [
        {
          id: 'src-home',
          kind: 'qspace',
          title: 'Поездки',
          folderId: 'folder-home',
          yandexPath: null,
          addedBy: { id: 'user-1', name: 'Vlad' },
          syncedAt: null,
          syncError: null,
          itemCount: 2,
        },
      ],
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
    });
    vi.mocked(spacesApi.feed).mockResolvedValue({
      items: [
        {
          key: 'q:file:direct-pic',
          sourceId: null,
          origin: 'qspace',
          kind: 'file',
          id: 'direct-pic',
          path: null,
          name: 'cover.jpg',
          mime: 'image/jpeg',
          mediaType: 'image',
          size: 1024,
          updatedAt: '2026-11-22T10:00:00Z',
          addedBy: { id: 'user-1', name: 'Vlad' },
          previewUrl: null,
        },
      ],
      offset: 0,
      limit: 60,
      nextOffset: null,
    } as never);
    vi.mocked(driveApi.getFolderItems).mockImplementation(async (fid: string) => {
      if (fid === 'folder-home') {
        return {
          items: [
            { kind: 'folder', id: 'folder-child', name: 'Грузия', mime: null, sizeBytes: null, sortDate: '2026-11-21T10:00:00Z', updatedAt: '2026-11-21T10:00:00Z', ownerId: 'user-1', folderId: 'folder-home' },
          ],
          nextCursor: null,
        };
      }
      if (fid === 'folder-child') {
        return {
          items: [
            { kind: 'file', id: 'df-g1', name: 'tbilisi.pdf', mime: 'application/pdf', sizeBytes: 512, sortDate: '2026-11-22T10:00:00Z', updatedAt: '2026-11-22T10:00:00Z', ownerId: 'user-1', folderId: 'folder-child' },
          ],
          nextCursor: null,
        };
      }
      return { items: [], nextCursor: null };
    });

    const wrapper = mountDashboard();
    await flushPromises();

    // Switch to Table mode in Explorer folder -> NO .dashboard-list-view class on .dashboard-shell!
    await wrapper.get('[data-view-toggle="table"]').trigger('click');
    await nextTick();
    expect(wrapper.get('.dashboard-shell').classes()).not.toContain('dashboard-list-view');

    // Open Album -> stays in Table mode via unified [data-explorer-view-toggle] (no [data-album-view-toggle])
    await wrapper.get('[data-album-id="alb-1"]').trigger('click');
    await flushPromises();
    await nextTick();
    expect(wrapper.find('[data-explorer-view-toggle]').exists()).toBe(true);
    expect(wrapper.find('[data-album-view-toggle]').exists()).toBe(false);
    expect(wrapper.find('[data-dashboard-view="space"] [data-explorer-table]').exists()).toBe(true);
    expect(wrapper.get('.dashboard-shell').classes()).not.toContain('dashboard-list-view');

    // B-038 header: single clickable Участников: 1 pill (no duplicate Share button, NO ⋯ menu)
    expect(wrapper.find('[data-headroom-space-count]').exists()).toBe(false);
    expect(wrapper.find('[data-headroom-space-menu]').exists()).toBe(false);
    expect(wrapper.find('[data-headroom-space-actions]').exists()).toBe(false);
    expect(wrapper.get('[data-space-info-members-count]').text()).toContain('1');
    expect(wrapper.find('[data-headroom-space-share]').exists()).toBe(false);
    await wrapper.get('[data-space-info-invite]').trigger('click');
    await flushPromises();
    expect(document.body.querySelector('[data-testid="unified-share-panel"]')).not.toBeNull();
    (wrapper.vm as any).onCloseUnifiedShare();
    await nextTick();

    // Even while Q Space -> home folders are collapsed, expanding Spaces -> alb-1 reveals > on own attached folder and expands 2nd & 3rd-level subfolders!
    await wrapper.get('[data-album-toggle="alb-1"]').trigger('click');
    await flushPromises();
    await nextTick();
    expect(wrapper.find('[data-album-folder-toggle="alb-1:folder-home"]').exists()).toBe(true);
    await wrapper.get('[data-album-folder-toggle="alb-1:folder-home"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-album-folder="folder-child"]').exists()).toBe(true);
    expect(wrapper.find('[data-album-folder-toggle="alb-1:folder-child"]').exists()).toBe(true);
    await wrapper.get('[data-album-folder-toggle="alb-1:folder-child"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-album-folder="folder-grandchild"]').exists()).toBe(true);
    await wrapper.get('[data-album-folder="folder-grandchild"]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'alb-1', folderId: 'folder-grandchild' });

    // Clicking parent album row returns cleanly to Album root
    await wrapper.get('[data-album-id="alb-1"]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'alb-1' });

    // Switch to Grid mode -> tiles render cleanly without .dashboard-list-view corruption
    await wrapper.get('[data-view-toggle="grid"]').trigger('click');
    await nextTick();
    expect(wrapper.get('.dashboard-shell').classes()).not.toContain('dashboard-list-view');
    expect(wrapper.find('[data-dashboard-view="space"] [data-space-folder="folder-home"]').exists()).toBe(true);

    // Enter 1st-level folder inside Album, then 2nd-level subfolder "Грузия" — 1st click selects, dblclick enters and stays in { kind: 'space' }
    await wrapper.get('[data-space-folder="folder-home"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'alb-1' });
    await wrapper.get('[data-space-folder="folder-home"]').trigger('dblclick');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'alb-1', folderId: 'folder-home' });
    expect((wrapper.vm as any).s2ScopeLabel).toBe('Семья / Поездки');

    await wrapper.get('[data-space-folder="folder-child"]').trigger('dblclick');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'alb-1', folderId: 'folder-child' });
    expect((wrapper.vm as any).s2ScopeLabel).toBe('Семья / Грузия');
    expect(wrapper.find('[data-space-item="q:file:df-g1"]').exists()).toBe(true);

    // ↑ / ← steps up inside the album: folder-child -> folder-home -> Album root -> spaces
    await wrapper.get('[data-nav-up]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'alb-1', folderId: 'folder-home' });

    // No screen before this one: «Back» has nowhere to go, «Up» still does.
    expect(wrapper.get('[data-nav-back]').attributes('disabled')).toBeDefined();
    await wrapper.get('[data-nav-up]').trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'space', spaceId: 'alb-1' });

    // Dropping a file into the currently open album reloads spaceView immediately
    const feedCallsBefore = vi.mocked(spacesApi.feed).mock.calls.length;
    await (wrapper.vm as any).onDropGroupToAlbum('alb-1', {
      source: 'explorer',
      keys: ['drive-file:df-99'],
      count: 1,
      items: [{ key: 'drive-file:df-99', id: 'df-99', kind: 'drive-file', name: 'new.jpg' }],
    });
    await flushPromises();
    expect(spacesApi.addItems).toHaveBeenCalledWith('alb-1', ['df-99']);
    expect(vi.mocked(spacesApi.feed).mock.calls.length).toBeGreaterThan(feedCallsBefore);
  });

  it('T-053: resetFilters restores s2ScopeMode to current in Explorer, and Gallery #filters-strip forwards Variant A scope/count props', async () => {
    const setScopeMode = vi.fn();
    const wrapper = mount(DashboardView, {
      attachTo: document.body,
      global: {
        stubs: {
          RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : \'\'"><slot /></a>' },
          DrivePhotos: {
            setup(_, { slots }) {
              return () =>
                slots['filters-strip']?.({
                  types: [],
                  tags: [],
                  scopeLabel: 'Семья',
                  scopeMode: 'global',
                  canScopeCurrent: true,
                  searchActive: true,
                  globalScopeLabel: 'Медиатека',
                  resultsCount: 3,
                  favorites: false,
                  removeType: vi.fn(),
                  removeTag: vi.fn(),
                  setScopeMode,
                  removeScope: vi.fn(),
                  removeFavorites: vi.fn(),
                  resetAll: vi.fn(),
                });
            },
          },
          DashboardTrash: { template: '<div data-dashboard-view="trash">Trash</div>' },
          DashboardYandexDisk: { template: '<div data-dashboard-view="yandex">Yandex</div>' },
        },
      },
    });
    await flushPromises();

    // 1. Inside folder -> search -> switch scope to global -> click Сбросить всё -> s2ScopeMode resets to 'current' and strip hides
    await wrapper.get('[data-dashboard-folder="folder-home"]').trigger('click');
    await nextTick();
    await wrapper.get('[data-s2-input]').setValue('Грузия');
    await nextTick();
    await wrapper.get('[data-s2-inline-scope="global"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).s2ScopeMode).toBe('global');

    await wrapper.get('[data-testid="active-filters-reset"]').trigger('click');
    await nextTick();
    expect((wrapper.vm as any).searchQuery).toBe('');
    expect((wrapper.vm as any).s2ScopeMode).toBe('current');
    expect(wrapper.find('[data-testid="afs-scope-toggle"]').exists()).toBe(false);

    // 2. In Gallery -> #filters-strip forwards canScopeCurrent, searchActive, globalScopeLabel, resultsCount, and setScopeMode
    (wrapper.vm as any).selectDashboardSection({ kind: 'gallery' });
    await nextTick();
    const galleryToggle = wrapper.get('[data-testid="afs-scope-toggle"]');
    expect(galleryToggle.get('[data-s2-inline-scope="global"]').text()).toContain('Медиатека');
    expect(wrapper.get('[data-testid="afs-results-count"]').text()).toContain('3');
    await galleryToggle.get('[data-s2-inline-scope="current"]').trigger('click');
    expect(setScopeMode).toHaveBeenCalledWith('current');
  });
});
