// @vitest-environment jsdom

import { fileInfoOf } from '../directives/fileInfo';
import { nextTick } from 'vue';
import { enableAutoUnmount, mount, flushPromises, type MountingOptions } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WinterSnowfall from '../components/dashboard/WinterSnowfall.vue';
import DashboardView from './DashboardView.vue';
import { canvas, htmlDocuments, interactiveTemplates, recentResources, resourceFolders, textDocuments } from '../api/client';
import { runBackHandlers } from '../composables/useBackHandler';
import { currentAppDialog } from '../composables/appDialog';
import { resetDashboardReturnOriginForTests } from '../composables/useDashboardReturnOrigin';
import { resetExplorerGroupDnd } from '../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { useI18n } from '../composables/useI18n';

const push = vi.fn();
const SIDEBAR_DESKTOP_QUERY = '(min-width: 769px)';
const dashboardRoute = { query: {} as Record<string, unknown> };

vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
  useRoute: () => dashboardRoute,
}));

vi.mock('../api/client', () => ({
  onAuthCleared: vi.fn(),
  accessRequests: {
    incoming: vi.fn().mockResolvedValue([]),
  },
  canvas: {
    create: vi.fn().mockResolvedValue({ id: 'canvas-new' }),
    list: vi.fn().mockResolvedValue({ own: [], shared: [], public: [], welcome: null }),
    update: vi.fn().mockResolvedValue({ id: 'canvas-1' }),
  },
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'admin@example.com', name: 'Admin' })),
  htmlDocuments: {
    create: vi.fn(),
    delete: vi.fn(),
    duplicate: vi.fn().mockResolvedValue({ id: 'doc-copy' }),
    list: vi.fn().mockResolvedValue({ documents: [] }),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
    transferOwnership: vi.fn().mockResolvedValue({ document: { id: 'doc-1' }, role: 'owner' }),
    update: vi.fn().mockResolvedValue({ id: 'doc-1', pinned: true }),
  },
  interactiveTemplates: {
    list: vi.fn().mockResolvedValue({ templates: [] }),
    get: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    permissions: vi.fn().mockResolvedValue([]),
    share: vi.fn(),
    revoke: vi.fn(),
  },
  wishlists: {
    get: vi.fn().mockResolvedValue({ publicEnabled: false, publicToken: null }),
    setPublicLink: vi.fn(),
  },
  contactsApi: {
    list: vi.fn().mockResolvedValue({ contacts: [] }),
    suggestions: vi.fn().mockResolvedValue({ suggestions: [] }),
  },
  recentResources: {
    list: vi.fn().mockResolvedValue([]),
    markOpened: vi.fn().mockResolvedValue({}),
  },
  textDocuments: {
    create: vi.fn().mockResolvedValue({ id: 'text-doc-new' }),
    delete: vi.fn(),
    duplicate: vi.fn().mockResolvedValue({ id: 'text-doc-copy' }),
    list: vi.fn().mockResolvedValue({ documents: [] }),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
    transferOwnership: vi.fn().mockResolvedValue({ document: { id: 'doc-1' }, role: 'owner' }),
    update: vi.fn().mockResolvedValue({ id: 'doc-1', pinned: true }),
  },
  isAdmin: vi.fn(() => false),
  refreshCurrentUserRole: vi.fn().mockResolvedValue(false),
  isAuthenticated: vi.fn(() => true),
  MAX_DESCRIPTION_LENGTH: 2000,
  resourceFolders: {
    create: vi.fn().mockResolvedValue({ id: 'folder-new', name: 'Work', role: 'owner', items: { canvases: [], htmlDocuments: [] } }),
    moveFolder: vi.fn().mockResolvedValue({ id: 'folder-c', parentId: 'folder-b' }),
    delete: vi.fn(),
    list: vi.fn().mockResolvedValue({
      own: [
        { id: 'folder-a', name: 'Unsorted', role: 'owner', canvases: [{ id: 'canvas-1', title: 'Canvas 1', folderId: 'folder-a' }], htmlDocuments: [] },
        { id: 'folder-b', name: 'Target', role: 'owner', canvases: [], htmlDocuments: [{ id: 'doc-1', title: 'Doc 1', folderId: 'folder-b' }] },
        { id: 'folder-c', name: 'Archive', role: 'owner', canvases: [], htmlDocuments: [] },
      ],
      shared: [],
    }),
    move: vi.fn().mockResolvedValue({ id: 'canvas-1', folderId: 'folder-b' }),
    permissions: vi.fn().mockResolvedValue([{ id: 'perm-1', userId: 'user-2', role: 'read', user: { email: 'reader@example.com' } }]),
    rename: vi.fn(),
    reorder: vi.fn().mockResolvedValue({ updated: 3 }),
    revoke: vi.fn().mockResolvedValue({ revoked: true }),
    share: vi.fn().mockResolvedValue({ id: 'perm-2' }),
  },
  tags: {
    list: vi.fn().mockResolvedValue({ tags: [] }),
  },
}));

// Unmount every dashboard after its test: a mounted one keeps its Android
// Back handler registered (module-level registry), which would otherwise
// answer Back presses in later tests.
enableAutoUnmount(afterEach);

/** In the Add dialog: a tile, then the name it asks for, then Create. */
async function createNamed(wrapper: any, kind: string, name: string) {
  await wrapper.get(`[data-add-create="${kind}"]`).trigger('click');
  await nextTick();
  await wrapper.get('[data-add-name]').setValue(name);
  await wrapper.get('[data-add-name-create]').trigger('submit');
  await flushPromises();
}

function mountDashboard(options: MountingOptions<any> = {}) {
  return mount(DashboardView, {
    ...options,
    global: {
      ...options.global,
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        ...options.global?.stubs,
      },
    },
  } as any);
}

function stubSidebarDesktopMedia(initialMatches = false) {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const drawerListeners = new Set<(event: MediaQueryListEvent) => void>();
  const drawerQuery = '(max-width: 768px)';
  const media = {
    get matches() {
      return matches;
    },
    media: SIDEBAR_DESKTOP_QUERY,
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      if (type === 'change') listeners.add(listener as (event: MediaQueryListEvent) => void);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      if (type === 'change') listeners.delete(listener as (event: MediaQueryListEvent) => void);
    }),
    addListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => listeners.add(listener)),
    removeListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener)),
    dispatch(nextMatches: boolean) {
      matches = nextMatches;
      listeners.forEach((listener) => listener({ matches: nextMatches, media: SIDEBAR_DESKTOP_QUERY } as MediaQueryListEvent));
      drawerListeners.forEach((listener) => listener({ matches: !nextMatches, media: drawerQuery } as MediaQueryListEvent));
      window.dispatchEvent(new Event('resize'));
    },
  } as unknown as MediaQueryList & { dispatch(nextMatches: boolean): void };

  const drawerMedia = {
    get matches() {
      return !matches;
    },
    media: drawerQuery,
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      if (type === 'change') drawerListeners.add(listener as (event: MediaQueryListEvent) => void);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      if (type === 'change') drawerListeners.delete(listener as (event: MediaQueryListEvent) => void);
    }),
    addListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => drawerListeners.add(listener)),
    removeListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => drawerListeners.delete(listener)),
  } as unknown as MediaQueryList;

  vi.stubGlobal('matchMedia', vi.fn((query: string) => {
    if (query === SIDEBAR_DESKTOP_QUERY) return media;
    if (query === drawerQuery) return drawerMedia;
    return {
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    };
  }));

  return media;
}

function withDefaultFolders() {
  vi.mocked(resourceFolders.list).mockResolvedValue({
    own: [
      { id: 'folder-a', name: 'Unsorted', role: 'owner', parentId: null, canvases: [{ id: 'canvas-1', title: 'Canvas 1', folderId: 'folder-a' }], htmlDocuments: [] },
      { id: 'folder-b', name: 'Target', role: 'owner', parentId: null, canvases: [], htmlDocuments: [{ id: 'doc-1', title: 'Doc 1', folderId: 'folder-b' }] },
      { id: 'folder-c', name: 'Archive', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
    ],
    shared: [],
  } as never);
}

/** What the hover card (on a phone, the action sheet) says about a tile. */
const factsOf = (tile: { element: Element }): string[] =>
  (fileInfoOf(tile.element)?.rows ?? []).map(([, value]) => value ?? '');

describe('browser tab title', () => {
  it('shows "Home" (localized) as the tab title', async () => {
    resetExplorerLayoutPrefs(true);
    useI18n().setLocale('en');
    const wrapper = mountDashboard();
    await flushPromises();

    expect(document.title).toBe(`${useI18n().t('home')} · QCanva`);
    wrapper.unmount();
  });
});

describe('dashboard sidebar navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dashboardRoute.query = {};
    localStorage.clear();
    resetDashboardReturnOriginForTests();
    resetExplorerLayoutPrefs(true);
    resetExplorerGroupDnd();
    useI18n().setLocale('en');
    withDefaultFolders();
    vi.mocked(interactiveTemplates.list).mockResolvedValue({ templates: [] });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    document.body.style.overflow = '';
    document.body.innerHTML = '';
  });

  it('keeps the authenticated QCanva brand in the unified sidebar instead of duplicating it in the dashboard header', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.find('.app-header .dashboard-brand').exists()).toBe(false);
    expect(wrapper.find('[data-sidebar-brand-home] svg.sb-brand-logo').exists()).toBe(true);
    expect(wrapper.get('[data-sidebar-brand-home]').text().trim()).toBe('');
  });

  it('keeps background snow active across all sections and open dialogs while winter is enabled', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const hasHomeSnow = () => wrapper.findAllComponents(WinterSnowfall).some((snow) => snow.props('home'));
    const openAdd = () => wrapper.get('[data-feed-empty="shared"]').trigger('click');
    const closeAdd = () => wrapper.get('[data-add-dialog]').trigger('keydown.esc');

    expect(hasHomeSnow()).toBe(true);
    await openAdd();
    expect(hasHomeSnow()).toBe(true);
    expect(wrapper.findAllComponents(WinterSnowfall).length).toBeGreaterThanOrEqual(2);
    await wrapper.get('.winter-toggle').trigger('click');
    expect(wrapper.get('.dashboard-view').classes()).not.toContain('winter-dashboard');
    expect(wrapper.findComponent(WinterSnowfall).exists()).toBe(false);
    await closeAdd();
    expect(hasHomeSnow()).toBe(false);

    await openAdd();
    await wrapper.get('.winter-toggle').trigger('click');
    expect(wrapper.get('.dashboard-view').classes()).toContain('winter-dashboard');
    expect(hasHomeSnow()).toBe(true);
    await closeAdd();
    expect(hasHomeSnow()).toBe(true);
    await wrapper.get('[data-dashboard-section="shared"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('.dashboard-view').classes()).toContain('winter-dashboard');
    expect(hasHomeSnow()).toBe(true);
    await wrapper.get('[data-dashboard-section="trash"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('.dashboard-view').classes()).toContain('winter-dashboard');
    expect(hasHomeSnow()).toBe(true);
    localStorage.removeItem('qcanva.winterTheme');
  });

  it('starts on the feed with Q Space home expanded, and clicking shared opens the dedicated Q Space/shared view', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.get('[data-dashboard-view="recent"]').isVisible()).toBe(true);
    expect(wrapper.get('[data-home-disclosure]').attributes('aria-expanded')).toBe('true');
    // An empty section on Home offers just "+ Add" in its grid, no caption saying it is empty.
    expect(wrapper.get('[data-feed-empty="shared"]').text()).toBe('Add');
    expect(wrapper.get('[data-feed-section="shared"]').text()).not.toContain('Nothing has been shared with you yet.');

    // Clicking Q Space -> shared in the unified tree opens the dedicated shared explorer view.
    await wrapper.get('[data-dashboard-section="shared"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-dashboard-view="shared"]').exists()).toBe(true);
    expect(wrapper.find('[data-dashboard-view="recent"]').exists()).toBe(false);
    expect(wrapper.get('[data-dashboard-section="shared"]').classes()).toContain('active');
  });

  it('opens Q Space/shared directly from the unified tree when shared has content', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [],
      shared: [{ id: 'shared-1', title: 'From a teammate', tags: [], ownerId: 'someone-else' }],
      public: [],
      welcome: null,
    } as never);
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();

    await wrapper.get('[data-dashboard-section="shared"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-dashboard-view="shared"]').exists()).toBe(true);
    expect(wrapper.find('[data-dashboard-view="recent"]').exists()).toBe(false);
    expect(wrapper.get('[data-dashboard-view="shared"]').text()).toContain('From a teammate');
    expect(wrapper.get('[data-dashboard-section="shared"]').classes()).toContain('active');
    wrapper.unmount();
  });

  it('takes Recents from the sidebar back to the top of the feed', async () => {
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();
    const vm = wrapper.vm as any;

    await vm.onSidebarSelect({ kind: 'recent' });
    await flushPromises();

    expect(vm.activeSection).toEqual({ kind: 'recent' });
    expect(scrollIntoView.mock.contexts.some((el) => (el as Element).id === 'feed-recent')).toBe(true);
    scrollIntoView.mockRestore();
    wrapper.unmount();
  });

  it('renders Recent as a grid by default and remembers the list view', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [{ id: 'template-1', title: 'MVP board', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '' }],
    });
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'template-1', resourceType: 'interactive-template', updatedAt: '2026-09-04T08:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.get('[data-recent-layout]').classes()).toContain('dashboard-recents-grid');
    expect(wrapper.get('[data-headroom-bar] [data-current-view-mode]').attributes('data-current-view-mode')).toBe('grid');
    expect(wrapper.get('.dashboard-recent-card').text()).toContain('MVP board');

    await wrapper.get('[data-headroom-bar] [data-view-toggle="table"]').trigger('click');

    expect(wrapper.find('[data-explorer-table]').exists()).toBe(true);
    expect(wrapper.get('[data-headroom-bar] [data-current-view-mode]').attributes('data-current-view-mode')).toBe('table');
    expect(wrapper.get('[data-headroom-bar] [data-view-mode="table"]').attributes('aria-pressed')).toBe('true');
    expect(localStorage.getItem('qcanva:dashboard-recents-view:v1')).toBe('list');
    expect(localStorage.getItem('qspace:viewMode')).toBe('table');

    await wrapper.get('[data-row-key="interactive-template:template-1"]').trigger('dblclick');
    expect(push).toHaveBeenCalledWith({ name: 'interactive-template', params: { id: 'template-1' } });
  });

  it('restores the remembered Recent layout', async () => {
    localStorage.setItem('qcanva:dashboard-recents-view:v1', 'list');

    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.get('[data-headroom-bar] [data-current-view-mode]').attributes('data-current-view-mode')).toBe('table');
    expect(wrapper.get('[data-headroom-bar] [data-view-mode="table"]').attributes('aria-pressed')).toBe('true');
    expect((wrapper.vm as any).recentViewMode).toBe('list');
  });

  it('orders folder tiles naturally, respects explicit sorting and counts each visit once', async () => {
    vi.stubEnv('VITE_QSPACE_FOLDER_FREQUENCY_ENABLED', '1');
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: ['Folder 10', 'Folder 2', 'Child 10', 'Child 2'].map((name, i) => ({
        id: 'f' + i, name, role: 'owner', parentId: i < 2 ? null : 'f1', canvases: [], htmlDocuments: [],
      })),
      shared: [],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const names = (rows: { name: string }[]) => rows.map(row => row.name);
    expect(names(vm.recentFolderTiles)).toEqual(['Folder 2', 'Folder 10']);
    expect(names(vm.homeRootSubfolders)).toEqual(['Folder 2', 'Folder 10']);
    expect(vm.sortMode).toBe('updated-desc');
    vm.selectFolder('f1');
    await nextTick();
    expect(names(vm.activeSubfolders)).toEqual(['Child 2', 'Child 10']);
    vm.selectFolder('f1');
    await nextTick();
    expect(vm.folderAccent('f1')['data-folder-opens']).toBe(1);
    vm.selectFolder('f2');
    await nextTick();
    vm.selectFolder('f1');
    await nextTick();
    expect(vm.folderAccent('f1')['data-folder-opens']).toBe(2);
    expect(wrapper.get('[data-select-key="folder:f2"]').attributes('data-folder-opens')).toBe('1');
    vm.selectSortMode('title-desc');
    expect(names(vm.activeSubfolders)).toEqual(['Child 10', 'Child 2']);
    expect(names(vm.recentFolderTiles)).toEqual(['Folder 10', 'Folder 2']);
  });

  it('expires folder and file opens individually after 14 days when returning to the dashboard', async () => {
    vi.stubEnv('VITE_QSPACE_FOLDER_FREQUENCY_ENABLED', '1');
    vi.stubEnv('VITE_QSPACE_FILE_FREQUENCY_ENABLED', '1');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const now = Date.now();
      vi.setSystemTime(now);
      const cutoff = now - 14 * 86_400_000;
      const visits = [cutoff, cutoff + 60_000, now];
      localStorage.setItem('qspace:folder-opens:v2:user-1', JSON.stringify([['folder-a', visits]]));
      localStorage.setItem('qspace:file-opens:v2:user-1', JSON.stringify([['canvas:canvas-1', visits]]));
      vi.mocked(recentResources.list).mockResolvedValueOnce([
        { resourceId: 'canvas-1', resourceType: 'canvas', updatedAt: new Date(now).toISOString() },
      ] as never);
      const wrapper = mountDashboard();
      await flushPromises();
      const expectCounts = (count: string) => {
        expect(wrapper.get('[data-select-key="folder:folder-a"]').attributes('data-folder-opens')).toBe(count);
        expect(wrapper.get('.dashboard-recent-card[data-select-key="canvas:canvas-1"]').attributes('data-file-opens')).toBe(count);
      };
      expectCounts('2');
      vi.setSystemTime(now + 60_000);
      window.dispatchEvent(new Event('pageshow'));
      await nextTick();
      expectCounts('1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts slug-based Recent opens against the document ID and ignores selection', async () => {
    vi.stubEnv('VITE_QSPACE_FILE_FREQUENCY_ENABLED', '1');
    const doc = { id: 'doc-freq', slug: 'trip-notes', title: 'Trip notes', folderId: 'folder-a', role: 'owner' };
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: [{ id: 'folder-a', name: 'Work', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [doc] }],
      shared: [],
    } as never);
    vi.mocked(textDocuments.list).mockResolvedValueOnce({ documents: [doc] } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: doc.id, resourceType: 'text-document', updatedAt: '2026-09-04T08:00:00.000Z' },
    ] as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const key = 'text-document:' + doc.id;
    const selector = `[data-select-key="${key}"]`;
    const recent = () => wrapper.get('.dashboard-recent-card' + selector);
    vm.toggleSelected(key);
    await nextTick();
    expect(recent().attributes('data-selected')).toBe('true');
    expect(Number(recent().attributes('data-file-opens') ?? 0)).toBe(0);
    vm.toggleSelected(key);
    await nextTick();
    await recent().trigger('dblclick');
    expect(push).toHaveBeenCalledWith({ name: 'text-document', params: { id: doc.slug } });
    expect(recent().attributes('data-file-opens')).toBe('1');
    await recent().trigger('keydown.enter');
    expect(recent().attributes('data-file-opens')).toBe('2');
    vm.selectFolder(doc.folderId);
    await flushPromises();
    expect(wrapper.get('.canvas-card' + selector).attributes('data-file-opens')).toBe('2');
  });

  it('counts only the opened drive image among media viewer siblings', async () => {
    vi.stubEnv('VITE_QSPACE_FILE_FREQUENCY_ENABLED', '1');
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const { driveApi } = await import('../api/drive');
    const images = ['first', 'second'].map(id => ({
      id, name: id + '.png', kind: 'file', mime: 'image/png', folderId: 'folder-a', sizeBytes: 100,
    }));
    const list = vi.spyOn(driveApi, 'getFolderItems').mockImplementation(async (_, options) => (
      { items: options?.slice === 'media' ? images : [] } as never
    ));
    const thumbs = vi.spyOn(driveApi, 'getThumbLinks').mockResolvedValue({ links: {} });
    try {
      vm.selectFolder('folder-a');
      await flushPromises();
    } finally {
      list.mockRestore();
      thumbs.mockRestore();
    }
    const card = (id: string) => wrapper.get(`[data-select-key="drive-file:${id}"]`);
    await card('second').trigger('dblclick');
    expect(vm.mediaViewer.start).toBe(1);
    expect(card('second').attributes('data-file-opens')).toBe('1');
    expect(Number(card('first').attributes('data-file-opens') ?? 0)).toBe(0);
  });

  it('shows every top-level folder as a tile below Recent, including Unsorted', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    const tileNames = wrapper.findAll('[data-recent-folder-tile]').map((tile) => tile.text());
    expect(tileNames.some((text) => text.includes('Target'))).toBe(true);
    expect(tileNames.some((text) => text.includes('Archive'))).toBe(true);
    // "Unsorted" is where new documents land by default, so it must be
    // reachable from the Recent page tiles too, not sidebar-only.
    expect(tileNames.some((text) => text.includes('Unsorted'))).toBe(true);
  });

  it('keeps a folder shared with me under «Доступные мне» on Home, not among my folders (B-075)', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: [{ id: 'folder-mine', name: 'Моя', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] }],
      shared: [{ id: 'folder-theirs', name: 'Чужая', role: 'edit', parentId: null, canvases: [], htmlDocuments: [] }],
    } as never);
    const where = (wrapper: ReturnType<typeof mountDashboard>) => ({
      mine: wrapper.findAll('[data-recent-folders] [data-recent-folder-tile]').map((tile) => tile.attributes('data-recent-folder-tile')),
      shared: wrapper.findAll('[data-section="shared"] [data-recent-folder-tile]').map((tile) => tile.attributes('data-recent-folder-tile')),
    });

    vi.stubEnv('VITE_QSPACE_SHARED_MOUNTS_ENABLED', '1');
    try {
      const wrapper = mountDashboard();
      await flushPromises();
      expect(where(wrapper)).toEqual({ mine: ['folder-mine'], shared: ['folder-theirs'] });
      expect(wrapper.find('[data-feed-add="shared"]').exists()).toBe(false);
      const vm = wrapper.vm as any;
      expect(vm.sharedTableRows.map((row: { id: string }) => row.id)).toEqual(['folder-theirs']);
      vm.searchQuery = 'нет такого';
      await nextTick();
      expect(vm.sharedTableRows).toEqual([]);
      vm.searchQuery = '';
      await nextTick();
      await wrapper.get('[data-section="shared"] [data-recent-folder-tile="folder-theirs"]').trigger('dblclick');
      expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-theirs' });
      wrapper.unmount();
    } finally {
      vi.unstubAllEnvs();
    }
    // Without the section there is nowhere else to find it, so it stays among the folders.
    const plain = mountDashboard();
    await flushPromises();
    expect(where(plain)).toEqual({ mine: ['folder-mine', 'folder-theirs'], shared: [] });
  });

  it('a card in a subfolder shows only its date; the tags are in its facts, no folder, no badge for my own', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: [
        { id: 'folder-w', name: 'Work', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
        { id: 'folder-p', name: 'Plans', role: 'owner', parentId: 'folder-w', canvases: [{ id: 'canvas-9', title: 'Roadmap', folderId: 'folder-p', role: 'owner', updatedAt: '2026-11-01T00:00:00Z', tags: [{ name: 'plan', color: '#50d1b2' }] }], htmlDocuments: [] },
      ],
      shared: [],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    (wrapper.vm as any).selectFolder('folder-p');
    await nextTick();

    const card = wrapper.findAll('.canvas-card').find((el) => el.find('.q-tile-text').exists() && el.get('.q-tile-text').text() === 'Roadmap')!;
    expect(card).toBeTruthy();
    expect(card.get('[data-tile-meta]').text()).not.toContain('plan');
    expect(factsOf(card)).toContain('plan');
    expect(card.find('[data-card-folder]').exists()).toBe(false);
    expect(card.find('.badge').exists()).toBe(false);
    expect(card.find('.badge-owner').exists()).toBe(false);
  });

  it('selects a folder tile on 1st click and opens it on dblclick on the Recent page', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const tile = wrapper.get('[data-recent-folder-tile="folder-b"]');
    await tile.trigger('click');
    expect((wrapper.vm as any).selectedKeys).toEqual(['folder:folder-b']);
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });

    await tile.trigger('dblclick');

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-b' });
  });

  it('opens a selected folder in the central pane', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    await wrapper.get('[data-dashboard-folder="folder-b"]').trigger('click');

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-b' });
    expect(wrapper.get('[data-headroom-bar] [data-s2-input]').attributes('placeholder')).toContain('Target');
    expect(wrapper.get('[data-dashboard-view="folder"]').text()).toContain('Doc 1');
  });

  it('returns to Home from a folder view via the Up button', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    await wrapper.get('[data-dashboard-folder="folder-b"]').trigger('click');
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'folder', folderId: 'folder-b' });

    await wrapper.get('[data-headroom-bar] [data-nav-up]').trigger('click');

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'home' });
  });

  it('ignores a legacy folder back-link query param and shows Recent instead', async () => {
    // A document's "back" button used to send the user into its own folder
    // via ?folder=<id> instead of Recent. That query param is no longer
    // produced or honored, so a stale/bookmarked link with it must still
    // land on Recent, not silently redirect into the folder.
    dashboardRoute.query = { folder: 'folder-b' };
    const wrapper = mountDashboard();
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    expect(wrapper.find('[data-dashboard-view="recent"]').exists()).toBe(true);
  });

  it('keeps a nested folder open when its parent is collapsed in the sidebar', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        { id: 'folder-a', name: 'Unsorted', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
        { id: 'folder-b', name: 'Target', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
        { id: 'folder-c', name: 'Archive', role: 'owner', parentId: 'folder-b', canvases: [], htmlDocuments: [] },
      ],
      shared: [],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.selectFolder('folder-c');
    await nextTick();
    vm.toggleTreeExpanded('folder-b');
    await nextTick();

    expect(wrapper.find('[data-dashboard-folder="folder-c"]').exists()).toBe(false);
    expect(vm.activeSection).toEqual({ kind: 'folder', folderId: 'folder-c' });
    expect(vm.selectedFolderId).toBe('folder-c');
    expect(wrapper.get('[data-headroom-bar] [data-s2-input]').attributes('placeholder')).toContain('Archive');
  });

  it('home is one feed: Recent, Folders, Shared, Interactive (with Public hidden by default), each capped with "Show all"', async () => {
    withDefaultFolders();
    const doc = (i: number, owner = 'user-9', extra: Record<string, unknown> = {}) => ({
      id: `s-${owner}-${i}`, title: `Doc ${owner} ${i}`, ownerId: owner, visibility: 'private', ...extra,
    });
    vi.mocked(textDocuments.list).mockResolvedValueOnce({ documents: Array.from({ length: 6 }, (_, i) => doc(i)) } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValueOnce({
      documents: Array.from({ length: 2 }, (_, i) => doc(i, 'user-7', { visibility: 'public' })),
    } as never);
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({ templates: [] } as never);
    const wrapper = mountDashboard();
    await flushPromises();

    const order = wrapper.findAll('[data-feed-section]').map((el) => el.attributes('data-feed-section'));
    // Interactive is empty, yet stays in the feed with its "+ Add" tile; Public is hidden by default (T-050).
    expect(order).toEqual(['recent', 'shared', 'interactive']);
    expect(wrapper.find('[data-feed-section="public"]').exists()).toBe(false);
    expect(wrapper.get('[data-feed-empty="interactive"]').text()).toBe('Add');
    const shared = wrapper.get('[data-feed-section="shared"]');
    const cards = (el: any) => el.findAll('.dash-grid > *').length;
    expect(cards(shared)).toBe(4);

    const showAll = shared.get('[data-feed-show-all]');
    expect(showAll.text()).toContain('6');
    await showAll.trigger('click');
    // Unfolds in place: still the feed, not a page of Shared.
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    expect(wrapper.findAll('[data-feed-section="shared"] .dash-grid > *').length).toBe(6);
    expect(showAll.text()).toContain('Show less');
    await showAll.trigger('click');
    expect(cards(wrapper.get('[data-feed-section="shared"]'))).toBe(4);
  });

  it('a Public card shows "edit" by its date, its folder in its facts, and no author', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    withDefaultFolders();
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [],
      shared: [],
      public: [
        { id: 'pub-1', title: 'Open board', folder: 'Team', allowPublicEdit: true, ownerName: 'Someone Else', updatedAt: '2026-11-01T00:00:00Z', tags: [] },
        { id: 'pub-2', title: 'Read-only board', allowPublicEdit: false, updatedAt: '2026-10-01T00:00:00Z', tags: [] },
      ],
      welcome: null,
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();

    const cards = wrapper.findAll('[data-feed-section="public"] .canvas-card');
    const card = cards[0]!;
    // "edit" sits at the right of the title; a read-only public one has no tag at all.
    expect(card.get('[data-tile-meta] .badge-public').text()).toBe('edit');
    expect(cards[1]!.find('.badge').exists()).toBe(false);
    expect(factsOf(card)).toContain('Team');
    expect(card.text()).not.toContain('Someone Else');
    expect(card.find('.card-owner').exists()).toBe(false);
  });

  it('a Shared card shows the access by its date, and its folder in its facts', async () => {
    withDefaultFolders();
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [],
      shared: [{ id: 'sh-1', title: 'Team board', folder: 'Team', role: 'edit', updatedAt: '2026-11-01T00:00:00Z', tags: [], ownerId: 'someone-else' }],
      public: [],
      welcome: null,
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();

    const card = wrapper.get('[data-feed-section="shared"] .canvas-card');
    expect(card.get('.q-tile-text').text()).toBe('Team board');
    expect(card.get('[data-tile-meta] .badge-shared').text()).toBe('edit');
    expect(factsOf(card)).toContain('Team');
  });

  it('an interactive template card says which folder it is in', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: [{ id: 'folder-g', name: 'Games', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], interactiveTemplates: [{ id: 'hero', title: 'Лира' }] }],
      shared: [],
    } as never);
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({ templates: [
      { id: 'hero', title: 'Лира', templateType: 'dnd-character', folderId: 'folder-g', data: {}, createdAt: '', updatedAt: '2026-11-01T00:00:00Z' },
    ] } as never);
    const wrapper = mountDashboard();
    await flushPromises();

    expect(factsOf(wrapper.get('[data-template-resource="hero"]'))).toContain('Games');
  });

  it('shows one row of cards per feed section and four rows of Public, sized to the grid', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    withDefaultFolders();
    const doc = (i: number, owner: string, extra: Record<string, unknown> = {}) => ({
      id: `r-${owner}-${i}`, title: `Doc ${owner} ${i}`, ownerId: owner, visibility: 'private', ...extra,
    });
    vi.mocked(textDocuments.list).mockResolvedValueOnce({ documents: Array.from({ length: 7 }, (_, i) => doc(i, 'user-9')) } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValueOnce({
      documents: Array.from({ length: 12 }, (_, i) => doc(i, 'user-7', { visibility: 'public' })),
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const cards = (section: string) => wrapper.findAll(`[data-feed-section="${section}"] .dash-grid > *`).length;

    vm.feedColumns = 5;
    await nextTick();
    expect(cards('shared')).toBe(5);
    expect(wrapper.find('[data-feed-show-all="shared"]').text()).toContain('7');
    // Four rows of five: all 12 fit, so no "Show all".
    expect(cards('public')).toBe(12);
    expect(wrapper.find('[data-feed-show-all="public"]').exists()).toBe(false);

    vm.feedColumns = 2;
    await nextTick();
    expect(cards('shared')).toBe(2);
    expect(cards('public')).toBe(8);
    expect(wrapper.find('[data-feed-show-all="public"]').text()).toContain('12');
  });

  it('has no horizontal section bar on the home feed (web and mobile)', async () => {
    withDefaultFolders();
    vi.mocked(textDocuments.list).mockResolvedValueOnce({
      documents: [{ id: 's-1', title: 'Shared doc', ownerId: 'user-9', visibility: 'private' }],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.find('[data-feed-section="shared"]').exists()).toBe(true);
    expect(wrapper.find('.dashboard-feed-nav').exists()).toBe(false);
    expect(wrapper.findAll('[data-feed-nav]')).toHaveLength(0);
  });

  it('creates items in a folder from its "+" menu, not from "⋯"', async () => {
    withDefaultFolders();
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.selectFolder('folder-b');
    await nextTick();

    vm.toggleFolderMenu('folder-b');
    await nextTick();
    // «⋯» — только управление папкой: пункты создания переехали в «+».
    expect(wrapper.find('[data-folder-create]').exists()).toBe(false);

    // «+» FAB папки — окно «Добавить», эта папка уже выбрана (без выпадающего списка «Куда»).
    await wrapper.get('[data-explorer-fab]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-add-folder]').exists()).toBe(false);
    expect(wrapper.find('[data-add-target-folder]').exists()).toBe(false);
    await createNamed(wrapper, 'text-document', 'Notes');
    expect(wrapper.find('[data-add-dialog]').exists()).toBe(false);
    expect(textDocuments.create).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Notes', folderId: 'folder-b' }));
    await wrapper.get('[data-explorer-fab]').trigger('click');
    await nextTick();
    await createNamed(wrapper, 'canvas', 'Board');
    expect(canvas.create).toHaveBeenLastCalledWith('Board', undefined, 'folder-b');
  });

  it('targets the open folder directly from the Add dialog without a destination dropdown', async () => {
    withDefaultFolders();
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.selectFolder('folder-c');
    await nextTick();

    vm.openAddDialog();
    await nextTick();
    expect(wrapper.find('[data-add-folder]').exists()).toBe(false);
    expect(wrapper.find('[data-add-target-folder]').exists()).toBe(false);

    await createNamed(wrapper, 'text-document', 'Plan');
    expect(textDocuments.create).toHaveBeenLastCalledWith(expect.objectContaining({ folderId: 'folder-c' }));
  });

  it('keeps creating into Unsorted from the Add dialog when you are not inside a folder', async () => {
    withDefaultFolders();
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.openAddDialog();
    await nextTick();
    expect(wrapper.find('[data-add-folder]').exists()).toBe(false);
    expect(wrapper.find('[data-add-target-folder]').exists()).toBe(false);
    await createNamed(wrapper, 'text-document', 'Plan');
    // folder-a is the mocked "Unsorted".
    expect(textDocuments.create).toHaveBeenLastCalledWith(expect.objectContaining({ folderId: 'folder-a' }));
  });

  it('moves a root folder into another folder from its menu, never into itself or its own subtree', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: [
        { id: 'folder-a', name: 'Unsorted', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
        { id: 'folder-w', name: 'Work', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
        { id: 'folder-w1', name: 'Plans', role: 'owner', parentId: 'folder-w', canvases: [], htmlDocuments: [] },
        { id: 'folder-h', name: 'Home', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
      ],
      shared: [],
    } as never);
    vi.mocked(resourceFolders.moveFolder).mockResolvedValue({ id: 'folder-w', parentId: 'folder-h' });
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.selectFolder('folder-w');
    await nextTick();

    vm.openFolderParentModal(vm.activeFolder);
    await nextTick();
    // UnifiedMovePickerModal disables itself and its own subtree, leaving folder-h selectable (#11)
    expect(document.body.querySelector('[data-move-folder-option="qspace:folder-w"]')?.getAttribute('aria-disabled')).toBe('true');
    expect(document.body.querySelector('[data-move-folder-option="qspace:folder-h"]')?.getAttribute('aria-disabled')).toBeNull();

    document.body.querySelector<HTMLElement>('[data-move-folder-option="qspace:folder-h"]')?.click();
    await nextTick();
    document.body.querySelector<HTMLButtonElement>('[data-ump-confirm]')?.click();
    await flushPromises();
    expect(resourceFolders.moveFolder).toHaveBeenCalledWith('folder-w', 'folder-h');

    // A nested folder can go back to the root.
    vm.openFolderParentModal({ id: 'folder-w1', name: 'Plans', parentId: 'folder-w' });
    await nextTick();
    expect(document.body.querySelector('[data-move-folder-option="qspace:root"]')).not.toBeNull();
    document.body.querySelector<HTMLElement>('[data-move-folder-option="qspace:root"]')?.click();
    await nextTick();
    document.body.querySelector<HTMLButtonElement>('[data-ump-confirm]')?.click();
    await flushPromises();
    expect(resourceFolders.moveFolder).toHaveBeenLastCalledWith('folder-w1', null);
    withDefaultFolders();
  });

  it('steps up one folder level on the Android Back button instead of offering to exit', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        { id: 'folder-b', name: 'Target', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
        { id: 'folder-c', name: 'Archive', role: 'owner', parentId: 'folder-b', canvases: [], htmlDocuments: [] },
      ],
      shared: [],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.selectFolder('folder-c');
    await nextTick();

    expect(runBackHandlers()).toBe(true);
    expect(vm.activeSection).toEqual({ kind: 'folder', folderId: 'folder-b' });
    expect(runBackHandlers()).toBe(true);
    expect(vm.activeSection).toEqual({ kind: 'home' });
    // Home: nothing left to step back to - main.ts may now offer to exit.
    expect(runBackHandlers()).toBe(false);

    wrapper.unmount();
    expect(runBackHandlers()).toBe(false);
  });

  it('keeps a searched-out active folder mounted with filtered contents', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.selectFolder('folder-b');
    vm.searchQuery = 'missing title';
    await nextTick();

    // The sidebar tree is navigation: search doesn't hide folders from it.
    expect(wrapper.find('[data-dashboard-folder="folder-b"]').exists()).toBe(true);
    expect(vm.activeSection).toEqual({ kind: 'folder', folderId: 'folder-b' });
    expect(vm.selectedFolderId).toBe('folder-b');
    expect(vm.activeFolder.items).toEqual([]);
    expect(wrapper.get('[data-headroom-bar]').text()).toContain('Target');
    expect(wrapper.get('[data-folder-empty]').text()).toContain('Nothing matches the current filters.');
    await wrapper.get('[data-folder-empty] [data-reset-filters]').trigger('click');
    expect(vm.searchQuery).toBe('');
  });

  it('reconciles the active folder destination after the selected folder is deleted', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.selectFolder('folder-b');
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        { id: 'folder-c', name: 'Archive', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
      ],
      shared: [],
    } as never);

    await vm.load({ showLoading: false });
    await nextTick();

    expect(vm.selectedFolderId).toBe('folder-c');
    expect(vm.activeSection).toEqual({ kind: 'folder', folderId: 'folder-c' });
    expect(wrapper.get('[data-headroom-bar] [data-s2-input]').attributes('placeholder')).toContain('Archive');
  });

  it('does not render the old in-content folder navigation', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.find('.dashboard-folder-nav').exists()).toBe(false);
  });

  it('scrolls to Interactive templates on the feed when selected', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [{
        id: 'template-1',
        title: 'MVP board',
        templateType: 'trello-board',
        data: {},
        role: 'owner',
        createdAt: '',
        updatedAt: '',
      }],
    });
    const wrapper = mountDashboard();
    await flushPromises();

    await (wrapper.vm as any).onSidebarSelect({ kind: 'interactive' });
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    expect(wrapper.get('[data-section="interactive-templates"]').text()).toContain('MVP board');
  });

  it('uses the character name in dashboard cards and search without renaming kanban boards', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({ templates: [
      { id: 'hero', title: 'Старое название', templateType: 'dnd-character', data: { identity: { name: 'Лира' } }, createdAt: '', updatedAt: '' },
      { id: 'board', title: 'Планы', templateType: 'trello-board', data: { identity: { name: 'Не название доски' } }, createdAt: '', updatedAt: '' },
    ] });
    const wrapper = mountDashboard();
    await flushPromises();
    await (wrapper.vm as any).onSidebarSelect({ kind: 'interactive' });
    // Each kind wears its own icon (a sheet, a board) in place of a plate naming it.
    expect(wrapper.get('[data-template-resource="hero"] .q-tile-text').text()).toBe('Лира');
    expect(wrapper.get('[data-template-resource="hero"] .resource-icon').attributes('data-resource-kind')).toBe('sheet');
    expect(wrapper.get('[data-template-resource="board"] .q-tile-text').text()).toBe('Планы');
    expect(wrapper.get('[data-template-resource="board"] .resource-icon').attributes('data-resource-kind')).toBe('board');
    expect(wrapper.find('[data-template-resource="hero"] .badge').exists()).toBe(false);
    (wrapper.vm as any).searchQuery = 'Лира';
    await nextTick();
    expect(wrapper.find('[data-template-resource="hero"]').exists()).toBe(true);
    expect(wrapper.find('[data-template-resource="board"]').exists()).toBe(false);
  });

  it('keeps a filed interactive template and a filed shared resource in their own sections', async () => {
    const template = {
      id: 'template-1', title: 'Board in folder', templateType: 'trello-board', data: {},
      role: 'owner', createdAt: '', updatedAt: '',
    };
    vi.mocked(interactiveTemplates.list).mockResolvedValue({ templates: [template] } as never);
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [], public: [], welcome: null,
      shared: [{ id: 'shared-in-folder', title: 'Shared canvas', tags: [], ownerId: 'user-9' }],
    } as never);
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: [{
        id: 'folder-a', name: 'Work', role: 'owner', parentId: null, htmlDocuments: [],
        canvases: [{ id: 'shared-in-folder', title: 'Shared canvas', folderId: 'folder-a' }],
        interactiveTemplates: [{ id: 'template-1', title: 'Board in folder', folderId: 'folder-a' }],
      }],
      shared: [],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    expect(vm.visibleInteractiveTemplateItems.map((item: any) => item.id)).toEqual(['template-1']);
    expect(vm.sharedFiltered.map((item: any) => item.id)).toEqual(['shared-in-folder']);
  });

  it('creates an interactive template straight into the folder from its "+" menu', async () => {
    withDefaultFolders();
    vi.mocked(interactiveTemplates.create).mockResolvedValueOnce({
      id: 'template-new', title: '', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '',
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.selectFolder('folder-b');
    await nextTick();

    await wrapper.get('[data-explorer-fab]').trigger('click');
    await nextTick();
    await wrapper.get('[data-add-create="interactive-template"]').trigger('click');
    await nextTick();
    await wrapper.get('[data-template-type="trello-board"]').trigger('click');
    await flushPromises();

    expect(resourceFolders.move).toHaveBeenCalledWith('folder-b', 'interactive-template', 'template-new');
  });

  it('lists my public doc in Public even though it sits in one of my folders, and filters Mine/Others', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: [
        { id: 'folder-a', name: 'Work', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [{ id: 'doc-mine', title: 'My public doc', folderId: 'folder-a' }] },
      ],
      shared: [],
    } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValue({
      documents: [
        { id: 'doc-mine', title: 'My public doc', ownerId: 'user-1', visibility: 'public', folderId: 'folder-a' },
        { id: 'doc-theirs', title: 'Their public doc', ownerId: 'user-9', visibility: 'public' },
      ],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    await wrapper.get('[data-dashboard-section="public"]').trigger('click');
    await flushPromises();

    const section = () => wrapper.get('[data-section="public"]');
    expect(section().text()).toContain('My public doc');
    expect(section().text()).toContain('Their public doc');

    await wrapper.get('[data-public-owner-filter="mine"]').trigger('click');
    expect(section().text()).toContain('My public doc');
    expect(section().text()).not.toContain('Their public doc');

    await wrapper.get('[data-public-owner-filter="others"]').trigger('click');
    expect(section().text()).not.toContain('My public doc');
    expect(section().text()).toContain('Their public doc');

    await wrapper.get('[data-public-owner-filter="all"]').trigger('click');
    expect(section().text()).toContain('My public doc');
    expect(section().text()).toContain('Their public doc');
    vi.mocked(textDocuments.publicList).mockResolvedValue({ documents: [] } as never);
  });

  it('never leaves the feed for a section page, whatever the filters, from the sidebar or "Show all"', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    const doc = (i: number, owner: string, extra: Record<string, unknown> = {}) => ({
      id: `d-${owner}-${i}`, title: `Doc ${owner} ${i}`, ownerId: owner, visibility: 'private', tags: [{ name: 'work', color: '#888' }], ...extra,
    });
    vi.mocked(textDocuments.list).mockResolvedValue({ documents: Array.from({ length: 6 }, (_, i) => doc(i, 'user-9')) } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValue({
      documents: Array.from({ length: 6 }, (_, i) => doc(i, 'user-7', { visibility: 'public' })),
    } as never);
    vi.mocked(interactiveTemplates.list).mockResolvedValue({
      templates: Array.from({ length: 6 }, (_, i) => ({ id: `tpl-${i}`, title: `Board ${i}`, templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '' })),
    } as never);
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();
    const vm = wrapper.vm as any;

    const filters: Array<() => void> = [
      () => { vm.contentFilter = 'canvas'; },
      () => { vm.contentFilter = 'interactive-template'; },
      () => { vm.contentFilter = 'text-document'; },
      () => { vm.selectedTags = ['work']; },
      () => { vm.searchQuery = 'no such title'; },
    ];
    for (const apply of filters) {
      vm.resetFilters();
      apply();
      await nextTick();
      // Feed-only sections (interactive) scroll within Home; shared/public open their dedicated Q Space explorer sections.
      scrollIntoView.mockClear();
      await vm.onSidebarSelect({ kind: 'interactive' });
      await flushPromises();
      expect(vm.activeSection).toEqual({ kind: 'recent' });
      expect(scrollIntoView.mock.contexts.some((el) => (el as Element).id === 'feed-interactive')).toBe(true);
      for (const button of wrapper.findAll('[data-feed-show-all]')) {
        await button.trigger('click');
        expect(vm.activeSection).toEqual({ kind: 'recent' });
      }
      for (const explorerSection of ['shared', 'public'] as const) {
        await vm.onSidebarSelect({ kind: explorerSection });
        await flushPromises();
        expect(vm.activeSection).toEqual({ kind: explorerSection });
      }
      await vm.onSidebarSelect({ kind: 'recent' });
      await flushPromises();
    }
    vm.resetFilters();
    vi.mocked(textDocuments.list).mockResolvedValue({ documents: [] } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValue({ documents: [] } as never);
    scrollIntoView.mockRestore();
    wrapper.unmount();
  });

  it('says a section is empty because of the filters, and resets them from there', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [{ id: 'tpl-1', title: 'MVP board', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '' }],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.contentFilter = 'canvas';
    await nextTick();
    const empty = wrapper.get('[data-feed-empty="interactive"]');
    expect(empty.text()).toContain('Nothing matches the current filters.');
    // Emptied by the filters, not empty: no "+ Add" there.
    expect(wrapper.find('[data-feed-add="interactive"]').exists()).toBe(false);

    await empty.get('[data-reset-filters]').trigger('click');
    expect(vm.contentFilter).toBe('all');
    expect(wrapper.get('[data-section="interactive-templates"]').text()).toContain('MVP board');
  });

  it('searches Shared by what the items are called, not by the word "Public"', async () => {
    vi.mocked(textDocuments.list).mockResolvedValueOnce({
      documents: [{ id: 'notes', title: 'Notes', ownerId: 'user-9', visibility: 'private' }],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.searchQuery = 'public';
    await nextTick();
    expect(wrapper.get('[data-section="shared"]').text()).not.toContain('Notes');
    vm.searchQuery = 'note';
    await nextTick();
    expect(wrapper.get('[data-section="shared"]').text()).toContain('Notes');
  });

  it('keeps the sidebar folder tree the same under any filter', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const folderIds = () => wrapper.findAll('[data-dashboard-folder]').map((el) => el.attributes('data-dashboard-folder'));
    const before = folderIds();
    expect(before.length).toBeGreaterThan(0);

    vm.selectedTags = ['no-such-tag'];
    await nextTick();
    expect(folderIds()).toEqual(before);
    vm.searchQuery = 'no such title';
    vm.contentFilter = 'html-document';
    await nextTick();
    expect(folderIds()).toEqual(before);
  });

  it('opens the Headroom filter menu and keeps Public heading clean without per-section sort triggers', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    expect(wrapper.findAll('.dash-sort-button-mobile')).toHaveLength(0);
    expect(wrapper.find('.dash-sort-select').exists()).toBe(false);

    const headroomFilter = wrapper.get('[data-headroom-bar] [data-testid="s2-filter-toggle"]');
    await headroomFilter.trigger('click');
    await nextTick();
    expect(document.body.querySelector('[data-testid="s2-filter-popover"]')).not.toBeNull();
    await headroomFilter.trigger('click');
    vm.sortMode = 'title-asc';
    expect(vm.sortMode).toBe('title-asc');
  });

  it('keeps Public and its Mine/Others switch in the feed when "Mine" has nothing', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    vi.mocked(textDocuments.publicList).mockResolvedValueOnce({
      documents: [{ id: 'doc-theirs', title: 'Their public doc', ownerId: 'user-9', visibility: 'public' }],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    expect(wrapper.get('[data-section="public"]').text()).toContain('Their public doc');

    await wrapper.get('[data-public-owner-filter="mine"]').trigger('click');

    // Still the feed, still a Public section with its switch - only empty.
    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'recent' });
    expect(wrapper.get('[data-section="public"]').text()).not.toContain('Their public doc');
    expect(wrapper.get('[data-public-empty]').text()).toBe('Add');
    expect((wrapper.vm as any).feedNavSections).toContain('public');

    await wrapper.get('[data-public-owner-filter="all"]').trigger('click');
    expect(wrapper.get('[data-section="public"]').text()).toContain('Their public doc');
  });

  it('lays out the whole dashboard, folders included, as the grid/list switch says', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [],
      shared: [{ id: 'shared-1', title: 'From a teammate', tags: [], ownerId: 'someone-else' }],
      public: [],
      welcome: null,
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const shell = () => wrapper.get('.dashboard-shell');

    expect(shell().classes()).not.toContain('dashboard-list-view');
    expect(wrapper.find('[data-section="shared"]').exists()).toBe(true);

    // B-020: Logged-in table mode renders ExplorerTableView and never applies legacy .dashboard-list-view to .dashboard-shell
    await wrapper.get('[data-headroom-bar] [data-view-toggle="table"]').trigger('click');
    expect(shell().classes()).not.toContain('dashboard-list-view');
    expect(wrapper.find('[data-explorer-table]').exists()).toBe(true);

    // A folder follows the same choice via the single Headroom view toggle (no duplicate toggle in folder heading).
    await wrapper.get('[data-recent-folder-tile="folder-b"]').trigger('dblclick');
    expect(shell().classes()).not.toContain('dashboard-list-view');
    expect(wrapper.find('[data-dashboard-view="folder"] [data-explorer-table]').exists()).toBe(true);
    expect(wrapper.find('[data-dashboard-view="folder"] .folder-view-toggle').exists()).toBe(false);
    expect(wrapper.get('[data-headroom-bar] [data-current-view-mode]').attributes('data-current-view-mode')).toBe('table');
    expect(wrapper.get('[data-headroom-bar] [data-view-mode="table"]').attributes('aria-pressed')).toBe('true');
    await wrapper.get('[data-headroom-bar] [data-view-toggle="grid"]').trigger('click');
    expect(shell().classes()).not.toContain('dashboard-list-view');
    expect(localStorage.getItem('qcanva:dashboard-recents-view:v1')).toBe('grid');
    expect(localStorage.getItem('qspace:viewMode')).toBe('grid');
  });

  it('adds my own public resources to Public even when the server list (latest 100) left them out', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    vi.mocked(textDocuments.list).mockResolvedValue({
      documents: [
        { id: 'doc-old-public', title: 'Old public doc', ownerId: 'user-1', visibility: 'public' },
        { id: 'doc-unlisted', title: 'Unlisted doc', ownerId: 'user-1', visibility: 'public', listedInPublic: false },
        { id: 'doc-private', title: 'Private doc', ownerId: 'user-1', visibility: 'private' },
        { id: 'doc-theirs', title: 'Their shared doc', ownerId: 'user-9', visibility: 'public' },
      ],
    } as never);
    vi.mocked(htmlDocuments.list).mockResolvedValue({
      groups: [],
      documents: [{ id: 'html-legacy', title: 'Legacy shared html', ownerId: 'user-1', shared: true }],
    } as never);
    vi.mocked(canvas.list).mockResolvedValue({
      own: [
        { id: 'canvas-legacy', title: 'Legacy public canvas', ownerId: 'user-1', isPublic: true },
        { id: 'canvas-private', title: 'Private canvas', ownerId: 'user-1', isPublic: false, visibility: 'private' },
      ],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValue({ documents: [] } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    await wrapper.get('[data-dashboard-section="public"]').trigger('click');
    await flushPromises();

    const text = wrapper.get('[data-section="public"]').text();
    expect(text).toContain('Old public doc');
    expect(text).toContain('Legacy shared html');
    expect(text).toContain('Legacy public canvas');
    expect(text).not.toContain('Unlisted doc');
    expect(text).not.toContain('Private doc');
    expect(text).not.toContain('Private canvas');
    // Only MY resources are added this way: someone else's comes from the server list.
    expect(text).not.toContain('Their shared doc');

    vi.mocked(textDocuments.list).mockResolvedValue({ documents: [] } as never);
    vi.mocked(htmlDocuments.list).mockResolvedValue({ groups: [], documents: [] } as never);
    vi.mocked(canvas.list).mockResolvedValue({ own: [], shared: [], public: [], welcome: null } as never);
  });

  it('does not list a resource twice when the server list already has my public doc', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    const mine = { id: 'doc-both', title: 'Listed twice?', ownerId: 'user-1', visibility: 'public' };
    vi.mocked(textDocuments.list).mockResolvedValue({ documents: [mine] } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValue({ documents: [mine] } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    await wrapper.get('[data-dashboard-section="public"]').trigger('click');
    await flushPromises();

    const occurrences = wrapper.get('[data-section="public"]').text().split('Listed twice?').length - 1;
    expect(occurrences).toBe(1);
    vi.mocked(textDocuments.list).mockResolvedValue({ documents: [] } as never);
    vi.mocked(textDocuments.publicList).mockResolvedValue({ documents: [] } as never);
  });

  it('keeps the Public heading to its title and switch without inline sort controls', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    const wrapper = mountDashboard();
    await flushPromises();
    await wrapper.get('[data-dashboard-section="public"]').trigger('click');
    await flushPromises();
    const head = wrapper.get('[data-section="public"] .dash-section-head');
    expect(head.find('h2').exists()).toBe(true);
    expect(head.find('[data-sort-menu-trigger]').exists()).toBe(false);
    expect(wrapper.findAll('[data-headroom-bar] [data-testid="s2-filter-toggle"]')).toHaveLength(1);
  });

  it('filters interactive templates by search and resource type', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [
        { id: 'template-alpha', title: 'Alpha board', templateType: 'trello-board', data: {}, role: 'owner', createdAt: '', updatedAt: '2026-01-01T00:00:00.000Z' },
        { id: 'template-beta', title: 'Beta roadmap', templateType: 'trello-board', data: {}, role: 'owner', createdAt: '', updatedAt: '2026-01-02T00:00:00.000Z' },
      ],
    });
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.selectDashboardSection({ kind: 'interactive' });
    vm.searchQuery = 'beta';
    await nextTick();

    expect(wrapper.find('[data-template-resource="template-alpha"]').exists()).toBe(false);
    expect(wrapper.find('[data-template-resource="template-beta"]').exists()).toBe(true);

    vm.contentFilter = 'canvas';
    await nextTick();

    expect(wrapper.find('[data-template-resource="template-beta"]').exists()).toBe(false);
  });

  it('filters and sorts interactive templates by the shared toolbar state', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [
        { id: 'template-alpha', title: 'Alpha board', templateType: 'trello-board', data: {}, role: 'owner', createdAt: '', updatedAt: '2026-01-01T00:00:00.000Z', tags: [{ name: 'mvp', color: '#50d1b2' }] } as any,
        { id: 'template-beta', title: 'Beta roadmap', templateType: 'trello-board', data: {}, role: 'owner', createdAt: '', updatedAt: '2026-01-02T00:00:00.000Z', tags: [{ name: 'mvp', color: '#50d1b2' }] } as any,
        { id: 'template-gamma', title: 'Gamma chores', templateType: 'trello-board', data: {}, role: 'owner', createdAt: '', updatedAt: '2026-01-03T00:00:00.000Z', tags: [{ name: 'ops', color: '#94a3b8' }] } as any,
      ],
    });
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.selectDashboardSection({ kind: 'interactive' });
    vm.selectedTags = ['mvp'];
    vm.sortMode = 'title-desc';
    await nextTick();

    expect(wrapper.findAll('[data-template-resource]').map((card: any) => card.attributes('data-template-resource'))).toEqual([
      'template-beta',
      'template-alpha',
    ]);
  });

  it('maps a collapsed parent as expandable even while its children are hidden', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        { id: 'parent', name: 'Parent', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
        { id: 'child', name: 'Child', role: 'owner', parentId: 'parent', canvases: [], htmlDocuments: [] },
      ],
      shared: [],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.find('[data-dashboard-folder="child"]').exists()).toBe(false);
    expect(wrapper.find('[data-folder-toggle="parent"]').exists()).toBe(true);
  });

  it('restores and persists the desktop sidebar collapsed state', async () => {
    localStorage.setItem('qspace:sidebarCollapsed', '1');
    resetExplorerLayoutPrefs(false);
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('collapsed');
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    expect(localStorage.getItem('qspace:sidebarCollapsed')).toBe('0');
  });

  it('opens the drawer with focus inside and closes it from the explicit close button', async () => {
    stubSidebarDesktopMedia(false);
    document.body.style.overflow = 'clip';
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();
    const opener = wrapper.get('[data-sidebar-expand-btn]').element as HTMLButtonElement;

    opener.focus();
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();

    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement).toBe(wrapper.get('[data-sidebar-close]').element);

    await wrapper.get('[data-sidebar-close]').trigger('click');
    await nextTick();

    expect(document.body.style.overflow).toBe('clip');
    expect(document.activeElement).toBe(wrapper.get('[data-sidebar-home-btn]').element);
    wrapper.unmount();
  });

  it.each([
    ['backdrop', async (wrapper: ReturnType<typeof mountDashboard>) => {
      await wrapper.get('[data-sidebar-backdrop]').trigger('click');
      return wrapper.get('[data-sidebar-home-btn]').element;
    }],
    ['Escape', async (wrapper: ReturnType<typeof mountDashboard>) => {
      await wrapper.get('.dashboard-sidebar').trigger('keydown', { key: 'Escape' });
      return wrapper.get('[data-sidebar-home-btn]').element;
    }],
    ['destination selection', async (wrapper: ReturnType<typeof mountDashboard>) => {
      await wrapper.get('[data-dashboard-section="shared"]').trigger('click');
      return wrapper.get('[data-dashboard-section="shared"]').element;
    }],
  ])('restores scroll and focus after closing from %s', async (_label, closeDrawer) => {
    stubSidebarDesktopMedia(false);
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();
    const opener = wrapper.get('[data-sidebar-expand-btn]').element as HTMLButtonElement;

    opener.focus();
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();
    const expectedFocus = await closeDrawer(wrapper);
    await nextTick();

    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(expectedFocus);
    wrapper.unmount();
  });

  it('restores body scroll if the dashboard unmounts with the drawer open', async () => {
    stubSidebarDesktopMedia(false);
    document.body.style.overflow = 'clip';
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();

    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();
    expect(document.body.style.overflow).toBe('hidden');

    wrapper.unmount();

    expect(document.body.style.overflow).toBe('clip');
  });

  it('keeps the remembered desktop collapsed state while opening and selecting in the mobile drawer', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    stubSidebarDesktopMedia(false);
    localStorage.setItem('qspace:sidebarCollapsed', '1');
    resetExplorerLayoutPrefs(false);
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();

    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();
    await wrapper.get('[data-dashboard-section="public"]').trigger('click');
    await nextTick();

    expect(localStorage.getItem('qspace:sidebarCollapsed')).toBe('1');
    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('collapsed');
    wrapper.unmount();
  });

  it('closes the mobile drawer through the cleanup path when the viewport becomes desktop', async () => {
    const media = stubSidebarDesktopMedia(false);
    localStorage.setItem('qspace:sidebarCollapsed', '1');
    resetExplorerLayoutPrefs(false);
    document.body.style.overflow = 'clip';
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();
    const opener = wrapper.get('[data-sidebar-expand-btn]').element as HTMLButtonElement;

    opener.focus();
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();
    expect(document.body.style.overflow).toBe('hidden');

    media.dispatch(true);
    await nextTick();
    await nextTick();

    expect((wrapper.vm as any).mobileSidebarOpen).toBe(false);
    expect(document.body.style.overflow).toBe('clip');
    expect(wrapper.find('[data-sidebar-backdrop]').exists()).toBe(false);
    expect(wrapper.get('.dashboard-sidebar').attributes('aria-modal')).toBeUndefined();
    expect(document.activeElement).toBe(wrapper.get('[data-sidebar-home-btn]').element);
    wrapper.unmount();
  });

  it('moves focus to a visible desktop control when the mobile opener is hidden during breakpoint cleanup', async () => {
    const media = stubSidebarDesktopMedia(false);
    const wrapper = mountDashboard({ attachTo: document.body });
    await flushPromises();
    const opener = wrapper.get('[data-sidebar-expand-btn]').element as HTMLButtonElement;
    const desktopFallback = wrapper.get('[data-sidebar-home-btn]').element as HTMLElement;

    opener.focus();
    await wrapper.get('[data-sidebar-expand-btn]').trigger('click');
    await nextTick();

    opener.style.display = 'none';
    media.dispatch(true);
    await nextTick();
    await nextTick();

    expect((wrapper.vm as any).mobileSidebarOpen).toBe(false);
    expect(desktopFallback.contains(document.activeElement)).toBe(true);
    expect(getComputedStyle(document.activeElement as HTMLElement).display).not.toBe('none');
    wrapper.unmount();
  });

  it('nests a single dragged sidebar folder inside the target folder via moveFolder', async () => {
    const moveFolder = vi.mocked(resourceFolders.moveFolder);
    const transfer = {
      types: [] as string[],
      effectAllowed: '',
      setData(type: string) {
        this.types.push(type);
      },
      getData: () => '',
    };
    const wrapper = mountDashboard();
    await flushPromises();

    await wrapper.get('[data-dashboard-folder="folder-c"]').trigger('dragstart', { dataTransfer: transfer });
    await wrapper.get('[data-dashboard-folder="folder-b"]').trigger('drop', { dataTransfer: transfer });
    await flushPromises();

    expect(moveFolder).toHaveBeenCalledWith('folder-c', 'folder-b');
  });
});

describe('DashboardView groups', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetExplorerLayoutPrefs(true);
    resetExplorerGroupDnd();
    useI18n().setLocale('en');
    withDefaultFolders();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('opens the Add dialog from folder FAB/button, closes account menu, and renders 6 create tiles plus dropzone', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    vm.selectFolder('folder-b');
    await nextTick();

    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    expect(wrapper.find('[data-account-menu]').exists()).toBe(true);

    expect(wrapper.get('[data-explorer-fab]').attributes('data-winter-snowdrift')).toBe('round');
    await wrapper.get('[data-explorer-fab]').trigger('click');
    expect(wrapper.find('[data-add-dialog]').exists()).toBe(true);
    expect(wrapper.find('[data-account-menu]').exists()).toBe(false);
    expect(wrapper.findAll('[data-add-create]').map((tile) => tile.text())).toEqual(['Canvas', 'Document', 'HTML', 'Template', 'Folder', 'Space']);
    await wrapper.get('[data-add-create="html-document"]').trigger('click');
    await nextTick();
    expect(wrapper.get('[data-add-name-create]').attributes('disabled')).toBeDefined();
    expect(htmlDocuments.create).not.toHaveBeenCalled();
    expect(wrapper.find('[data-add-tab="upload"]').exists()).toBe(false);
    expect(wrapper.find('[data-add-drop]').exists()).toBe(true);
    expect(wrapper.find('.dashboard-new-menu .control-popover').exists()).toBe(false);
  });

  it('lists every own folder in folderOptions, one whose parent is missing too, and refreshes on openAddDialog', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValue({
      own: [
        { id: 'root-folder', name: 'Projects', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'stray', name: 'Models', role: 'owner', parentId: 'gone-parent', canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'stray-child', name: 'Prints', role: 'owner', parentId: 'stray', canvases: [], htmlDocuments: [], textDocuments: [] },
      ],
      shared: [],
    } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    expect(vm.folderOptions.map((option: any) => option.name)).toEqual(['Models', 'Prints', 'Projects']);

    const calls = vi.mocked(resourceFolders.list).mock.calls.length;
    vm.openAddDialog();
    await flushPromises();
    expect(vi.mocked(resourceFolders.list).mock.calls.length).toBeGreaterThan(calls);
    expect(vm.folderOptions.map((option: any) => option.name)).toEqual(['Models', 'Prints', 'Projects']);
  });

  it('creates a group without creating or opening a canvas', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.openCreateGroupModal();
    await wrapper.vm.$nextTick();
    vm.folderModal.value = 'Work';
    await vm.saveFolderModal();

    expect(resourceFolders.create).toHaveBeenCalledWith('Work');
    expect(canvas.create).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('creates a board from the template picker and opens it', async () => {
    const boardTemplate = {
      id: 'board-1',
      title: 'Новая доска',
      templateType: 'trello-board' as const,
      data: {},
      createdAt: '',
      updatedAt: '',
    };
    vi.mocked(interactiveTemplates.create).mockResolvedValueOnce(boardTemplate);
    const wrapper = mountDashboard();
    await flushPromises();

    (wrapper.vm as any).openInteractiveTemplatePicker();
    await wrapper.vm.$nextTick();
    await wrapper.find('[data-template-type="trello-board"]').trigger('click');
    await flushPromises();

    expect(interactiveTemplates.create).toHaveBeenCalledWith({ templateType: 'trello-board', title: '' });
    expect(push).toHaveBeenCalledWith({ name: 'interactive-template', params: { id: 'board-1' } });
  });

  it('offers move but never delete for a shared interactive template', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [{
        id: 'board-shared',
        title: 'Тест канбан',
        templateType: 'trello-board',
        data: {},
        role: 'edit',
        createdAt: '',
        updatedAt: '',
      }],
    });
    const wrapper = mountDashboard();
    await flushPromises();
    (wrapper.vm as any).selectDashboardSection({ kind: 'interactive' });
    await nextTick();

    await wrapper.find('[data-menu-trigger="interactive-template:board-shared"]').trigger('click');
    await nextTick();

    const menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);
  });

  it('offers move and delete for an owned interactive template', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [{
        id: 'board-owned',
        title: 'Моя доска',
        templateType: 'trello-board',
        data: {},
        role: 'owner',
        createdAt: '',
        updatedAt: '',
      }],
    });
    const wrapper = mountDashboard();
    await flushPromises();
    (wrapper.vm as any).selectDashboardSection({ kind: 'interactive' });
    await nextTick();

    await wrapper.find('[data-menu-trigger="interactive-template:board-owned"]').trigger('click');
    await nextTick();

    const menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(true);
  });

  it('refreshes folders after deleting an owned interactive template', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    vi.mocked(resourceFolders.list).mockClear();

    const deleting = (wrapper.vm as any).deleteInteractiveTemplate({
      id: 'board-owned',
      title: 'Моя доска',
      templateType: 'trello-board',
      role: 'owner',
    });
    // Nothing is deleted until the question is answered.
    expect(currentAppDialog.value).toMatchObject({ kind: 'confirm', danger: true });
    expect(currentAppDialog.value!.title).toContain('Моя доска');
    expect(interactiveTemplates.delete).not.toHaveBeenCalled();
    currentAppDialog.value!.settle(true);
    await deleting;

    expect(interactiveTemplates.delete).toHaveBeenCalledWith('board-owned');
    expect(resourceFolders.list).toHaveBeenCalledTimes(1);
  });

  it('moves public resources from their three-dot menu', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [],
      shared: [],
      public: [{ id: 'canvas-public', title: 'Public canvas', tags: [] }],
      welcome: null,
    });
    const wrapper = mountDashboard();
    await flushPromises();
    (wrapper.vm as any).selectDashboardSection({ kind: 'public' });
    await nextTick();

    await wrapper.find('[data-menu-trigger="public:canvas:canvas-public"]').trigger('click');
    await nextTick();
    await wrapper.get('[data-explorer-context-menu] [data-ctx-action="move-unified"]').trigger('click');
    await nextTick();
    await (wrapper.vm as any).confirmUnifiedMoveToQspace('folder-b');

    expect(resourceFolders.move).toHaveBeenCalledWith('folder-b', 'canvas', 'canvas-public');
  });

  it('shows a filed interactive template inside its folder and not in the template section', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [{
        id: 'folder-board',
        name: 'Boards',
        role: 'owner',
        canvasCount: 0,
        htmlDocumentCount: 0,
        canvases: [],
        htmlDocuments: [],
        textDocuments: [],
        interactiveTemplates: [{
          id: 'board-filed',
          type: 'interactive-template',
          title: 'Фарма доска',
          templateType: 'trello-board',
          data: {},
          role: 'edit',
          ownerId: 'owner-2',
          folderId: 'folder-board',
          createdAt: '',
          updatedAt: '',
        }],
      }],
      shared: [],
    });
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [{
        id: 'board-filed',
        title: 'Фарма доска',
        templateType: 'trello-board',
        data: {},
        role: 'edit',
        createdAt: '',
        updatedAt: '',
      }],
    });
    const wrapper = mountDashboard();
    await flushPromises();
    (wrapper.vm as any).selectFolder('folder-board');
    await nextTick();

    expect(wrapper.find('[data-folder-resource="interactive-template:board-filed"]').exists()).toBe(true);
    expect(wrapper.find('[data-template-resource="board-filed"]').exists()).toBe(false);
  });

  it('moves dragged canvas by stored source folder instead of old own canvas list', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    vi.mocked(resourceFolders.list).mockClear();

    const vm = wrapper.vm as any;
    vm.startCanvasDrag(
      {
        dataTransfer: { setData: vi.fn(), effectAllowed: '' },
      } as unknown as DragEvent,
      { id: 'canvas-1', folderId: 'folder-a' },
    );
    await vm.dropResourceToFolder({ id: 'folder-b', role: 'owner', name: 'Target', items: [] });

    expect(resourceFolders.move).toHaveBeenCalledWith('folder-b', 'canvas', 'canvas-1');
    expect(resourceFolders.list).not.toHaveBeenCalled();
  });

  it('moves dragged HTML documents without reloading folders', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    vi.mocked(resourceFolders.list).mockClear();

    const vm = wrapper.vm as any;
    vm.startResourceMouseDrag(
      {
        button: 0,
        clientX: 0,
        clientY: 0,
        target: document.createElement('div'),
      } as unknown as MouseEvent,
      { id: 'doc-1', type: 'html-document', folderId: 'folder-b', title: 'Doc 1', tags: [] },
      { id: 'folder-b', role: 'owner', name: 'Target', items: [] },
    );
    vm.draggingResourceId = 'doc-1';
    vm.draggingResourceType = 'html-document';
    vm.draggingResourceFolderId = 'folder-b';

    await vm.dropResourceToFolder({ id: 'folder-c', role: 'owner', name: 'Archive', items: [] });

    expect(resourceFolders.move).toHaveBeenCalledWith('folder-c', 'html-document', 'doc-1');
    expect(resourceFolders.list).not.toHaveBeenCalled();
  });

  it('moves HTML documents through the explicit move modal', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.openMoveHtmlFolderModal({ id: 'doc-1', type: 'html-document', folderId: 'folder-b', title: 'Doc 1', tags: [] });
    await nextTick();
    await vm.confirmUnifiedMoveToQspace('folder-c');

    expect(resourceFolders.move).toHaveBeenCalledWith('folder-c', 'html-document', 'doc-1');
  });

  it('moves dragged text documents without reloading folders', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    vi.mocked(resourceFolders.list).mockClear();

    const vm = wrapper.vm as any;
    vm.startResourceMouseDrag(
      {
        button: 0,
        clientX: 0,
        clientY: 0,
        target: document.createElement('div'),
      } as unknown as MouseEvent,
      { id: 'doc-1', type: 'text-document', folderId: 'folder-a', title: 'Doc', tags: [] },
      { id: 'folder-a', role: 'owner', name: 'Source', items: [] },
    );
    vm.draggingResourceId = 'doc-1';
    vm.draggingResourceType = 'text-document';
    vm.draggingResourceFolderId = 'folder-a';

    await vm.dropResourceToFolder({ id: 'folder-b', role: 'owner', name: 'Target', items: [] });

    expect(resourceFolders.move).toHaveBeenCalledWith('folder-b', 'text-document', 'doc-1');
    expect(resourceFolders.list).not.toHaveBeenCalled();
  });

  it('moves text documents through the explicit move modal', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.openMoveTextDocumentFolderModal({ id: 'doc-1', type: 'text-document', folderId: 'folder-a', title: 'Doc', tags: [] });
    await nextTick();
    await vm.confirmUnifiedMoveToQspace('folder-b');

    expect(resourceFolders.move).toHaveBeenCalledWith('folder-b', 'text-document', 'doc-1');
  });

  it('opens text document cards', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.openTextDocument('doc-1');

    expect(push).toHaveBeenCalledWith({ name: 'text-document', params: { id: 'doc-1' } });
  });

  it('adds interactive templates to recent resources when opened', async () => {
    vi.mocked(interactiveTemplates.list).mockResolvedValueOnce({
      templates: [{ id: 'template-1', title: 'Лира', templateType: 'dnd-character', data: {}, createdAt: '', updatedAt: '' }],
    });
    const wrapper = mountDashboard();
    await flushPromises();

    await (wrapper.vm as any).openInteractiveTemplate('template-1');

    expect(recentResources.markOpened).toHaveBeenCalledWith('interactive-template', 'template-1');
    expect(push).toHaveBeenCalledWith({ name: 'interactive-template', params: { id: 'template-1' } });
  });

  it('shows resource type icons before card titles instead of type badges', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [],
      shared: [],
      public: [{ id: 'canvas-icon', title: 'Canvas Icon', tags: [] }],
      welcome: null,
    });
    vi.mocked(htmlDocuments.publicList).mockResolvedValueOnce({ documents: [{ id: 'html-icon', title: 'HTML Icon', tags: [] }] });
    vi.mocked(textDocuments.list).mockResolvedValueOnce({
      documents: [
        {
          id: 'text-doc-icon',
          ownerId: 'user-1',
          title: 'Doc Icon',
          visibility: 'private',
          folderId: null,
          tags: [],
        },
      ],
    });
    const wrapper = mountDashboard();
    await flushPromises();

    // Each destination shows one collection at a time. Verify icons stay on
    // the cards as the user moves between destinations and groups.
    (wrapper.vm as any).selectDashboardSection({ kind: 'public' });
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-resource-icon="canvas"]').exists()).toBe(true);
    (wrapper.vm as any).selectFolder('folder-b');
    await wrapper.vm.$nextTick();
    expect((wrapper.vm as any).activeFolder?.id).toBe('folder-b');
    expect((wrapper.vm as any).activeFolder?.items.map((item: any) => item.type)).toContain('html-document');
    expect(wrapper.find('[data-resource-icon="html-document"]').exists()).toBe(true);
    // Unfiled personal documents appear directly in Home (no synthetic Inbox folder).
    expect((wrapper.vm as any).folderSummaries.some((folder: any) => folder.id === 'legacy-resource-inbox')).toBe(false);
    (wrapper.vm as any).selectDashboardSection({ kind: 'home' });
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-resource-icon="text-document"]').exists()).toBe(true);
    expect(wrapper.findAll('.badge').map((badge) => badge.text())).not.toContain('HTML');
    expect(wrapper.findAll('.badge').map((badge) => badge.text())).not.toContain('Document');
  });

  it('filters public and shared resources by the selected file type', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [],
      shared: [{ id: 'shared-canvas', title: 'Shared canvas', tags: [] }],
      public: [{ id: 'public-canvas', title: 'Public canvas', tags: [] }],
      welcome: null,
    });
    vi.mocked(htmlDocuments.publicList).mockResolvedValueOnce({
      documents: [{ id: 'public-html', title: 'Public HTML', tags: [] }],
    });
    vi.mocked(textDocuments.publicList).mockResolvedValueOnce({
      documents: [{ id: 'public-doc', title: 'Public doc', tags: [] }],
    });
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.contentFilter = 'html-document';
    await wrapper.vm.$nextTick();

    expect(vm.sharedFiltered).toEqual([]);
    expect(vm.publicFiltered.map((item: any) => item.type)).toEqual(['html-document']);
  });

  it('keeps another users public documents out of the personal Inbox', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({ own: [], shared: [] });
    vi.mocked(htmlDocuments.list).mockResolvedValueOnce({
      groups: [],
      documents: [
        {
          id: 'public-html',
          ownerId: 'other-user',
          title: 'Public HTML',
          visibility: 'public',
          folderId: 'other-folder',
          tags: [],
        },
      ],
    });
    vi.mocked(htmlDocuments.publicList).mockResolvedValueOnce({
      documents: [
        {
          id: 'public-html',
          ownerId: 'other-user',
          title: 'Public HTML',
          visibility: 'public',
          folderId: 'other-folder',
          tags: [],
        },
      ],
    });
    vi.mocked(textDocuments.list).mockResolvedValueOnce({
      documents: [
        {
          id: 'public-text',
          ownerId: 'other-user',
          title: 'Public document',
          visibility: 'public',
          folderId: 'other-folder',
          tags: [],
        },
      ],
    });
    vi.mocked(textDocuments.publicList).mockResolvedValueOnce({
      documents: [
        {
          id: 'public-text',
          ownerId: 'other-user',
          title: 'Public document',
          visibility: 'public',
          folderId: 'other-folder',
          tags: [],
        },
      ],
    });

    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    expect(vm.folderSummaries.some((folder: any) => folder.id === 'legacy-resource-inbox')).toBe(false);
    expect(vm.publicFiltered.map((item: any) => item.id).sort()).toEqual(['public-html', 'public-text']);
  });

  it('keeps explicitly shared private documents in Shared instead of the personal Inbox', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({ own: [], shared: [] });
    vi.mocked(htmlDocuments.list).mockResolvedValueOnce({
      groups: [],
      documents: [
        {
          id: 'shared-html',
          ownerId: 'other-user',
          title: 'Shared HTML',
          visibility: 'private',
          folderId: null,
          tags: [],
        },
      ],
    });
    vi.mocked(textDocuments.list).mockResolvedValueOnce({
      documents: [
        {
          id: 'shared-text',
          ownerId: 'other-user',
          title: 'Shared document',
          visibility: 'private',
          folderId: null,
          role: 'read',
          tags: [],
        },
      ],
    });

    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    expect(vm.folderSummaries.some((folder: any) => folder.id === 'legacy-resource-inbox')).toBe(false);
    expect(vm.sharedFiltered.map((item: any) => item.id).sort()).toEqual(['shared-html', 'shared-text']);
    vm.selectDashboardSection({ kind: 'shared' });
    await nextTick();
    expect(wrapper.find('[data-resource-icon="html-document"]').exists()).toBe(true);
    expect(wrapper.find('[data-resource-icon="text-document"]').exists()).toBe(true);
  });

  it('opens UnifiedSharePanel when sharing a folder', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    await vm.openFolderShareModal({ id: 'folder-b', role: 'owner', name: 'Target', items: [] });

    expect(vm.unifiedShare).toMatchObject({
      targetType: 'folder',
      targetId: 'folder-b',
      title: 'Target',
    });
  });

  it('pins HTML documents through the unified action menu handler', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    await vm.togglePinned({ id: 'doc-1', type: 'html-document', title: 'Doc 1', pinned: false, tags: [] });

    expect(htmlDocuments.update).toHaveBeenCalledWith('doc-1', { pinned: true });
  });

  it('duplicates HTML documents from dashboard actions', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    await vm.duplicateHtmlDocument({ id: 'doc-1', type: 'html-document', title: 'Doc 1', tags: [] });

    expect(htmlDocuments.duplicate).toHaveBeenCalledWith('doc-1');
  });

  it('transfers HTML document ownership through the shared transfer modal', async () => {
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.openTransferModal({ id: 'doc-1', type: 'html-document', title: 'Doc 1', tags: [] });
    vm.transferModal.email = 'next@example.com';
    await vm.saveTransferModal();

    expect(htmlDocuments.transferOwnership).toHaveBeenCalledWith('doc-1', 'next@example.com');
  });

  describe('nested folders', () => {
    // The component reads folders from resourceFolders.list, so nesting is set up there.
    function withNestedFolders() {
      vi.mocked(resourceFolders.list).mockResolvedValue({
        own: [
          { id: 'folder-a', name: 'Unsorted', role: 'owner', parentId: null, canvases: [{ id: 'canvas-1', title: 'Canvas 1', folderId: 'folder-a' }], htmlDocuments: [] },
          { id: 'folder-b', name: 'Target', role: 'owner', parentId: null, canvases: [], htmlDocuments: [{ id: 'doc-1', title: 'Doc 1', folderId: 'folder-b' }] },
          { id: 'folder-c', name: 'Archive', role: 'owner', parentId: 'folder-b', canvases: [], htmlDocuments: [] },
          { id: 'folder-d', name: 'Deep', role: 'owner', parentId: 'folder-c', canvases: [], htmlDocuments: [] },
        ],
        shared: [],
      } as never);
    }

    it('keeps subtrees folded until they are opened', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      const ids = () => vm.folderSummaries.map((folder: any) => folder.id);
      // A child folder is hidden by default.
      expect(ids()).toContain('folder-b');
      expect(ids()).not.toContain('folder-c');

      vm.toggleTreeExpanded('folder-b');
      await nextTick();
      expect(ids()).toContain('folder-c');
      // Its own child stays folded: expanding is one level at a time.
      expect(ids()).not.toContain('folder-d');

      vm.toggleTreeExpanded('folder-b');
      await nextTick();
      expect(ids()).not.toContain('folder-c');
    });

    it('expands a collapsed sidebar folder while a resource is dragged over it', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      expect(vm.expandedTreeIds).not.toContain('folder-b');
      vm.startCanvasDrag(
        {
          dataTransfer: { setData: vi.fn(), effectAllowed: '', types: [] },
        } as unknown as DragEvent,
        { id: 'canvas-1', folderId: 'folder-a' },
      );
      vm.onSidebarFolderDragOver(
        { dataTransfer: { types: [] } } as unknown as DragEvent,
        'folder-b',
      );

      expect(vm.dragTargetFolder).toBe('folder-b');
      expect(vm.expandedTreeIds).toContain('folder-b');
    });

    it('orders an opened subtree as parent then child, tagged with depth', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      vm.toggleTreeExpanded('folder-b');
      await nextTick();

      const rows = vm.folderSummaries.map((folder: any) => [folder.id, folder.depth]);
      const b = rows.findIndex(([id]: [string]) => id === 'folder-b');
      const c = rows.findIndex(([id]: [string]) => id === 'folder-c');
      expect(c).toBe(b + 1);
      expect(rows[b][1]).toBe(0);
      expect(rows[c][1]).toBe(1);
      expect(vm.folderSummaries[b].hasChildren).toBe(true);
    });

    it('reveals the whole chain when a nested folder is opened', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      // Jumping straight to a grandchild must expand both ancestors.
      vm.selectFolder('folder-d');
      await nextTick();

      expect(vm.expandedTreeIds).toContain('folder-b');
      expect(vm.expandedTreeIds).toContain('folder-c');
      const ids = vm.folderSummaries.map((folder: any) => folder.id);
      expect(ids).toContain('folder-d');
    });

    it('lists the subfolders of the folder that is open', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.selectFolder('folder-b');
      await nextTick();
      expect(vm.activeSubfolders.map((child: any) => child.id)).toEqual(['folder-c']);

      const cards = wrapper.findAll('.subfolder-card');
      expect(cards).toHaveLength(1);
      expect(cards[0]?.text()).toContain('Archive');

      // Rendered ahead of the folder's own items, not merely present.
      const html = wrapper.get('[data-dashboard-view="folder"]').html();
      const subfolderAt = html.indexOf('subfolder-card');
      const itemAt = html.indexOf('Doc 1');
      expect(subfolderAt).toBeGreaterThan(-1);
      expect(itemAt).toBeGreaterThan(-1);
      expect(subfolderAt).toBeLessThan(itemAt);
    });

    it('selects a subfolder on 1st click and opens it on dblclick', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      vm.selectFolder('folder-b');
      await nextTick();

      const card = wrapper.find('.subfolder-card');
      await card.trigger('click');
      await nextTick();
      expect(vm.selectedKeys).toEqual(['folder:folder-c']);
      expect(vm.selectedFolderId).toBe('folder-b');

      await card.trigger('dblclick');
      await nextTick();

      expect(vm.selectedFolderId).toBe('folder-c');
    });

    it('shows the open subfolder name and counts cleanly without duplicating the Headroom back arrow', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.selectFolder('folder-c');
      await nextTick();

      expect(wrapper.find('.folder-manager-top').exists()).toBe(false);
      expect(wrapper.find('.folder-back-button').exists()).toBe(false);
      expect(wrapper.find('[data-headroom-bar] [data-nav-back]').exists()).toBe(true);
      expect(wrapper.get('[data-headroom-bar] [data-s2-input]').attributes('placeholder')).toContain('Archive');
      expect(wrapper.find('[data-headroom-folder-menu]').exists()).toBe(false);
    });

    it('has one back and one up arrow in the Headroom bar; up leads to the parent folder when nested, to Home at the root', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.selectFolder('folder-b');
      await nextTick();
      expect(wrapper.findAll('.folder-back-button')).toHaveLength(0);
      expect(wrapper.findAll('[data-headroom-bar] [data-nav-back]')).toHaveLength(1);
      await wrapper.get('[data-headroom-bar] [data-nav-up]').trigger('click');
      await nextTick();
      expect(vm.activeSection).toEqual({ kind: 'home' });

      vm.selectFolder('folder-c');
      await nextTick();
      expect(wrapper.findAll('.folder-back-button')).toHaveLength(0);
      expect(wrapper.findAll('[data-headroom-bar] [data-nav-back]')).toHaveLength(1);
      await wrapper.get('[data-headroom-bar] [data-nav-up]').trigger('click');
      await nextTick();
      expect(vm.selectedFolderId).toBe('folder-b');
    });

    it('creates a subfolder inside the folder it was opened from', async () => {
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openSubfolderModal({ id: 'folder-b', name: 'Target' });
      expect(vm.subfolderModal).toMatchObject({ open: true, parentId: 'folder-b', parentName: 'Target' });

      vm.subfolderModal.value = '  Specs  ';
      await vm.saveSubfolderModal();

      expect(resourceFolders.create).toHaveBeenCalledWith('Specs', 'folder-b');
      expect(vm.subfolderModal.open).toBe(false);
    });

    it('unfolds the parent so a freshly created subfolder is visible', async () => {
      withNestedFolders();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      expect(vm.expandedTreeIds).not.toContain('folder-b');

      vm.openSubfolderModal({ id: 'folder-b', name: 'Target' });
      vm.subfolderModal.value = 'Specs';
      await vm.saveSubfolderModal();

      expect(vm.expandedTreeIds).toContain('folder-b');
    });

    it('does not create a folder without a name', async () => {
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      vi.mocked(resourceFolders.create).mockClear();

      vm.openSubfolderModal({ id: 'folder-b', name: 'Target' });
      vm.subfolderModal.value = '   ';
      await vm.saveSubfolderModal();

      expect(resourceFolders.create).not.toHaveBeenCalled();
      expect(vm.subfolderModal.open).toBe(false);
    });
  });

  describe('resource descriptions', () => {
    it('opens an editable description for the user\'s own resource', async () => {
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openDescriptionModal({
        id: 'canvas-1',
        type: 'canvas',
        title: 'Canvas 1',
        description: 'Existing note',
        isOwn: true,
      });
      await nextTick();

      expect(vm.descriptionModal).toMatchObject({
        open: true,
        resourceId: 'canvas-1',
        resourceType: 'canvas',
        value: 'Existing note',
        canEdit: true,
      });
    });

    it('opens a read-only description for a resource owned by somebody else', async () => {
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openDescriptionModal({
        id: 'canvas-9',
        type: 'canvas',
        title: 'Shared canvas',
        description: 'Their note',
        ownerId: 'someone-else',
      });
      await nextTick();

      expect(vm.descriptionModal.canEdit).toBe(false);
    });

    it('saves a canvas description', async () => {
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openDescriptionModal({ id: 'canvas-1', type: 'canvas', title: 'Canvas 1', isOwn: true });
      vm.descriptionModal.value = '  About this canvas  ';
      await vm.saveDescriptionModal();

      expect(canvas.update).toHaveBeenCalledWith('canvas-1', {
        description: 'About this canvas',
      });
      expect(vm.descriptionModal.open).toBe(false);
    });

    it('saves a text document description through the text document API', async () => {
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openDescriptionModal({ id: 'text-1', type: 'text-document', title: 'Doc', isOwn: true });
      vm.descriptionModal.value = 'Notes';
      await vm.saveDescriptionModal();

      expect(textDocuments.update).toHaveBeenCalledWith('text-1', { description: 'Notes' });
    });

    it('clears a description to null rather than an empty string', async () => {
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openDescriptionModal({
        id: 'doc-1',
        type: 'html-document',
        title: 'Doc 1',
        description: 'was set',
        isOwn: true,
      });
      vm.descriptionModal.value = '   ';
      await vm.saveDescriptionModal();

      expect(htmlDocuments.update).toHaveBeenCalledWith('doc-1', { description: null });
    });

    it('does not save when the viewer cannot edit', async () => {
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openDescriptionModal({
        id: 'canvas-9',
        type: 'canvas',
        title: 'Shared',
        ownerId: 'someone-else',
      });
      vm.descriptionModal.value = 'sneaky edit';
      await vm.saveDescriptionModal();

      expect(canvas.update).not.toHaveBeenCalled();
      expect(vm.descriptionModal.open).toBe(false);
    });
  });

  describe('menu localisation', () => {
    // These menus used to mix hardcoded Russian and English. Rather than checking
    // one label, sweep every card and folder menu for text from the other
    // language, which is what a hardcoded string looks like from the outside.
    const CYRILLIC = /[\u0400-\u04ff]/;

    function withEveryResourceType() {
      vi.mocked(resourceFolders.list).mockResolvedValue({
        own: [
          {
            id: 'folder-a',
            name: 'Everything',
            role: 'owner',
            parentId: null,
            canvases: [{ id: 'canvas-1', title: 'Canvas 1', folderId: 'folder-a' }],
            htmlDocuments: [{ id: 'doc-1', title: 'Doc 1', folderId: 'folder-a' }],
            textDocuments: [{ id: 'text-1', title: 'Text 1', folderId: 'folder-a' }],
          },
        ],
        shared: [],
      } as never);
    }

    async function menuLabelsFor(vm: any, wrapper: any, cardId: string) {
      vm.toggleCardMenu(cardId);
      await nextTick();
      const labels = wrapper.findAll('.card-menu-item').map((node: any) => node.text());
      vm.toggleCardMenu(cardId);
      await nextTick();
      return labels;
    }

    it('shows no Russian anywhere in the card menus under the English locale', async () => {
      const { setLocale } = useI18n();
      setLocale('en');
      withEveryResourceType();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      vm.selectFolder('folder-a');
      await nextTick();

      const seen: string[] = [];
      for (const cardId of ['canvas-1', 'doc-1', 'text-1']) {
        const labels = await menuLabelsFor(vm, wrapper, cardId);
        expect(labels.length).toBeGreaterThan(0);
        seen.push(...labels);
      }

      const russian = seen.filter((label) => CYRILLIC.test(label));
      expect(russian).toEqual([]);
      // Sanity: the description entry really is present in all three menus.
      expect(seen.filter((label) => label === 'Description')).toHaveLength(3);
    });

    it('shows no English left in the card menus under the Russian locale', async () => {
      const { setLocale } = useI18n();
      setLocale('ru');
      withEveryResourceType();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      vm.selectFolder('folder-a');
      await nextTick();

      const seen: string[] = [];
      for (const cardId of ['canvas-1', 'doc-1', 'text-1']) {
        seen.push(...(await menuLabelsFor(vm, wrapper, cardId)));
      }

      for (const stale of ['Move to group', 'Edit tags', 'Transfer ownership', 'Duplicate', 'Delete', 'Pin', 'Unpin', 'Description']) {
        expect(seen).not.toContain(stale);
      }
      expect(seen.filter((label) => label === 'Описание')).toHaveLength(3);
    });

    it('localises the folder menu, including the create action', async () => {
      const { setLocale } = useI18n();
      setLocale('en');
      withEveryResourceType();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      vm.onTreeContextMenu({
        event: new MouseEvent('contextmenu', { clientX: 40, clientY: 40 }),
        nodeKey: 'folder:folder-a',
        kind: 'folder',
        targetId: 'folder-a',
        selectedKeys: [],
      });
      await nextTick();

      let labels = wrapper.findAll('[data-explorer-context-menu] [data-ctx-action]').map((node: any) => node.text().trim());
      expect(labels.some((l: string) => l.includes('Create'))).toBe(true);
      expect(labels.filter((label: string) => CYRILLIC.test(label))).toEqual([]);

      setLocale('ru');
      await nextTick();
      labels = wrapper.findAll('[data-explorer-context-menu] [data-ctx-action]').map((node: any) => node.text().trim());
      expect(labels.some((l: string) => l.includes('Создать'))).toBe(true);
      expect(labels.some((l: string) => l.includes('Create'))).toBe(false);
    });
  });

  describe('remembering the open folder', () => {
    const KEY = 'qcanva:dashboard:folder:v1:user-1';

    function withNesting() {
      vi.mocked(resourceFolders.list).mockResolvedValue({
        own: [
          { id: 'folder-a', name: 'Alpha', role: 'owner', parentId: null, canvases: [{ id: 'canvas-1', title: 'Canvas 1', folderId: 'folder-a' }], htmlDocuments: [] },
          { id: 'folder-b', name: 'Beta', role: 'owner', parentId: null, canvases: [], htmlDocuments: [{ id: 'doc-1', title: 'Doc 1', folderId: 'folder-b' }] },
          { id: 'folder-c', name: 'Nested', role: 'owner', parentId: 'folder-b', canvases: [], htmlDocuments: [] },
        ],
        shared: [],
      } as never);
    }

    beforeEach(() => {
      localStorage.clear();
      resetExplorerLayoutPrefs(true);
    });

    it('stores the folder that was opened', async () => {
      withNesting();
      const wrapper = mountDashboard();
      await flushPromises();

      (wrapper.vm as any).selectFolder('folder-b');

      expect(localStorage.getItem(KEY)).toBe('folder-b');
    });

    it('opens the remembered folder on the next load', async () => {
      localStorage.setItem(KEY, 'folder-b');
      withNesting();
      const wrapper = mountDashboard();
      await flushPromises();

      expect((wrapper.vm as any).selectedFolderId).toBe('folder-b');
    });

    it('opens a remembered nested folder and unfolds the way to it', async () => {
      localStorage.setItem(KEY, 'folder-c');
      withNesting();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      // A nested folder is hidden until its ancestors are expanded, so restoring
      // it has to expand them rather than give up and fall back.
      expect(vm.selectedFolderId).toBe('folder-c');
      expect(vm.expandedTreeIds).toContain('folder-b');
      expect(vm.folderSummaries.map((folder: any) => folder.id)).toContain('folder-c');
    });

    it('falls back to the first folder when the remembered one is gone', async () => {
      localStorage.setItem(KEY, 'folder-deleted');
      withNesting();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      expect(vm.selectedFolderId).toBe(vm.folderSummaries[0]?.id);
      expect(vm.selectedFolderId).not.toBe('folder-deleted');
      // The stale pointer is cleared so it stops losing to the fallback each load.
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('keeps the remembered folder per user', async () => {
      localStorage.setItem('qcanva:dashboard:folder:v1:someone-else', 'folder-b');
      withNesting();
      const wrapper = mountDashboard();
      await flushPromises();

      // Another account's pointer must not be picked up.
      expect((wrapper.vm as any).selectedFolderId).toBe('folder-a');
    });

    it('survives storage being unavailable', async () => {
      const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('denied');
      });
      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('denied');
      });
      try {
        withNesting();
        const wrapper = mountDashboard();
        await flushPromises();
        const vm = wrapper.vm as any;

        // The dashboard still picks a folder rather than throwing.
        expect(vm.selectedFolderId).toBe('folder-a');
        expect(() => vm.selectFolder('folder-b')).not.toThrow();
        expect(vm.selectedFolderId).toBe('folder-b');
      } finally {
        getItem.mockRestore();
        setItem.mockRestore();
      }
    });
  });

  describe('move destination picker', () => {
    function withTree() {
      vi.mocked(resourceFolders.list).mockResolvedValue({
        own: [
          { id: 'root-b', name: 'Beta', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
          { id: 'root-a', name: 'Alpha', role: 'owner', parentId: null, canvases: [{ id: 'canvas-1', title: 'Canvas 1', folderId: 'root-a' }], htmlDocuments: [] },
          { id: 'child', name: 'Nested', role: 'owner', parentId: 'root-b', canvases: [], htmlDocuments: [] },
          { id: 'grandchild', name: 'Deeper', role: 'owner', parentId: 'child', canvases: [], htmlDocuments: [] },
        ],
        shared: [],
      } as never);
    }

    it('lists destinations in tree order with depth and the path to the parent', async () => {
      withTree();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      expect(vm.folderOptions).toEqual([
        { id: 'root-a', name: 'Alpha', depth: 0, path: '' },
        { id: 'root-b', name: 'Beta', depth: 0, path: '' },
        // A child follows its parent, and its path names the way in.
        { id: 'child', name: 'Nested', depth: 1, path: 'Beta' },
        { id: 'grandchild', name: 'Deeper', depth: 2, path: 'Beta / Nested' },
      ]);
    });

    it('renders each destination indented in UnifiedMovePickerModal tree', async () => {
      withTree();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openMoveFolderModal({ id: 'canvas-1', title: 'Canvas 1', folderId: 'root-a', folder: 'Alpha' });
      await nextTick();

      const modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement | null;
      expect(modal).not.toBeNull();
      // Expand Beta and Nested to reveal full hierarchy
      modal!.querySelector<HTMLButtonElement>('[data-move-folder-option="qspace:root-b"] .ump-chev')?.click();
      await nextTick();
      modal!.querySelector<HTMLButtonElement>('[data-move-folder-option="qspace:child"] .ump-chev')?.click();
      await nextTick();

      const alpha = modal!.querySelector<HTMLElement>('[data-move-folder-option="qspace:root-a"]');
      const nested = modal!.querySelector<HTMLElement>('[data-move-folder-option="qspace:child"]');
      const deeper = modal!.querySelector<HTMLElement>('[data-move-folder-option="qspace:grandchild"]');
      expect(alpha?.textContent).toContain('Alpha');
      expect(nested?.style.paddingLeft).toBe('44px');
      expect(deeper?.style.paddingLeft).toBe('62px');
      vm.closeUnifiedMoveModal();
    });

    it('renders Q Space root node and root-level folders inside UnifiedMovePickerModal', async () => {
      withTree();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;
      const { setLocale } = useI18n();
      setLocale('en');

      vm.openMoveFolderModal({ id: 'canvas-1', title: 'Canvas 1', folderId: 'root-a', folder: 'Alpha' });
      await nextTick();

      const rootRow = document.body.querySelector<HTMLElement>('[data-move-folder-option="qspace:root"]');
      const alphaRow = document.body.querySelector<HTMLElement>('[data-move-folder-option="qspace:root-a"]');
      expect(rootRow).not.toBeNull();
      expect(alphaRow?.textContent).toContain('Alpha');
      vm.closeUnifiedMoveModal();
    });

    it('moves the resource into the nested folder that was picked', async () => {
      withTree();
      const wrapper = mountDashboard();
      await flushPromises();
      const vm = wrapper.vm as any;

      vm.openMoveFolderModal({ id: 'canvas-1', title: 'Canvas 1', folderId: 'root-a', folder: 'Alpha' });
      await nextTick();

      const modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
      modal.querySelector<HTMLButtonElement>('[data-move-folder-option="qspace:root-b"] .ump-chev')?.click();
      await nextTick();
      modal.querySelector<HTMLElement>('[data-move-folder-option="qspace:child"]')?.click();
      await nextTick();
      modal.querySelector<HTMLButtonElement>('[data-ump-confirm]')?.click();
      await flushPromises();

      expect(resourceFolders.move).toHaveBeenCalledWith('child', 'canvas', 'canvas-1');
    });
  });
});

function tagFixture(name: string) {
  return { name, color: '#7c8aff' };
}

describe('mobile Dashboard filters: Recent, folder counters, tag sheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dashboardRoute.query = {};
    localStorage.clear();
    resetDashboardReturnOriginForTests();
    resetExplorerLayoutPrefs(true);
    useI18n().setLocale('en');
    withDefaultFolders();
    vi.mocked(interactiveTemplates.list).mockResolvedValue({ templates: [] });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    document.body.style.overflow = '';
    document.body.innerHTML = '';
  });

  it('filters Recent by content type', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [{ id: 'r-canvas-1', title: 'Canvas Item' }],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(htmlDocuments.list).mockResolvedValueOnce({
      documents: [{ id: 'r-doc-1', title: 'HTML Item', ownerId: 'user-1' }],
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'r-canvas-1', resourceType: 'canvas', updatedAt: '2026-01-02T00:00:00.000Z' },
      { resourceId: 'r-doc-1', resourceType: 'html-document', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const titles = () => wrapper.findAll('.dashboard-recent-title').map((el) => el.text());

    expect(titles()).toEqual(['Canvas Item', 'HTML Item']);

    vm.contentFilter = 'canvas';
    await nextTick();

    expect(titles()).toEqual(['Canvas Item']);
  });

  it('shows where each Recent resource lives (its folder path), nothing for unfiled ones', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        { id: 'folder-w', name: 'Work', role: 'owner', parentId: null, canvases: [], htmlDocuments: [] },
        { id: 'folder-p', name: 'Plans', role: 'owner', parentId: 'folder-w', canvases: [], htmlDocuments: [{ id: 'r-doc-9', title: 'Q3 plan', folderId: 'folder-p' }] },
      ],
      shared: [],
    } as never);
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [{ id: 'r-canvas-9', title: 'Loose canvas' }],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(htmlDocuments.list).mockResolvedValueOnce({
      documents: [{ id: 'r-doc-9', title: 'Q3 plan', ownerId: 'user-1', folderId: 'folder-p' }],
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'r-doc-9', resourceType: 'html-document', updatedAt: '2026-01-02T00:00:00.000Z' },
      { resourceId: 'r-canvas-9', resourceType: 'canvas', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();

    const cards = wrapper.findAll('.dashboard-recent-card');
    expect(cards.map((c) => c.find('.dashboard-recent-title').text())).toEqual(['Q3 plan', 'Loose canvas']);
    expect(factsOf(cards[0]!)).toContain('Work / Plans');
    expect(factsOf(cards[1]!)).toEqual(expect.not.arrayContaining(['Work / Plans']));
  });

  it('filters Recent by search query', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'r-canvas-2', title: 'Roadmap Draft' },
        { id: 'r-canvas-3', title: 'Budget Sheet' },
      ],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'r-canvas-2', resourceType: 'canvas', updatedAt: '2026-01-02T00:00:00.000Z' },
      { resourceId: 'r-canvas-3', resourceType: 'canvas', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.searchQuery = 'roadmap';
    await nextTick();

    expect(wrapper.findAll('.dashboard-recent-title').map((el) => el.text())).toEqual(['Roadmap Draft']);
  });

  it('filters Recent by a single selected tag', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'r-canvas-4', title: 'Tagged Item', tags: [tagFixture('architecture')] },
        { id: 'r-canvas-5', title: 'Untagged Item', tags: [] },
      ],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'r-canvas-4', resourceType: 'canvas', updatedAt: '2026-01-02T00:00:00.000Z' },
      { resourceId: 'r-canvas-5', resourceType: 'canvas', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.selectedTags = ['architecture'];
    await nextTick();

    expect(wrapper.findAll('.dashboard-recent-title').map((el) => el.text())).toEqual(['Tagged Item']);
  });

  it('applies AND semantics across multiple selected tags in Recent', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'r-canvas-both', title: 'Both Tags', tags: [tagFixture('architecture'), tagFixture('dev')] },
        { id: 'r-canvas-one', title: 'One Tag', tags: [tagFixture('architecture')] },
        { id: 'r-canvas-neither', title: 'Neither Tag', tags: [tagFixture('other')] },
      ],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'r-canvas-both', resourceType: 'canvas', updatedAt: '2026-01-03T00:00:00.000Z' },
      { resourceId: 'r-canvas-one', resourceType: 'canvas', updatedAt: '2026-01-02T00:00:00.000Z' },
      { resourceId: 'r-canvas-neither', resourceType: 'canvas', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.selectedTags = ['architecture', 'dev'];
    await nextTick();

    // Matches on ALL selected tags (AND narrowing) - only "Both Tags" matches.
    expect(wrapper.findAll('.dashboard-recent-title').map((el) => el.text())).toEqual(['Both Tags']);
  });

  it('lists candidate tags with live counts in the filter menu and narrows them on selection', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'r-canvas-a', title: 'A', tags: [tagFixture('architecture')] },
        { id: 'r-canvas-b', title: 'B', tags: [tagFixture('dev')] },
      ],
      shared: [], public: [], welcome: null,
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    // No row of tag chips on the page itself any more.
    expect(wrapper.find('.tag-filter-list-desktop').exists()).toBe(false);
    expect(wrapper.find('.tag-filter-list-mobile').exists()).toBe(false);

    await wrapper.get('[data-headroom-bar] [data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    const chips = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[data-testid="s2-filter-popover"] [data-s2-tag-chip]'));
    expect(chips().map((el) => el.getAttribute('data-s2-tag-chip'))).toEqual(['architecture', 'dev']);
    expect(chips().map((el) => el.querySelector('[data-s2-tag-count]')?.textContent?.trim())).toEqual(['1', '1']);
    document.body.querySelector<HTMLButtonElement>('[data-s2-tag-chip="dev"]')?.click();
    await nextTick();
    expect(vm.selectedTags).toEqual(['dev']);
    expect(document.body.querySelector('[data-s2-tag-chip="dev"]')?.getAttribute('aria-pressed')).toBe('true');
    // Strict candidate-scoped AND narrowing keeps the selected tag (plus any co-occurring tags).
    expect(chips().map((el) => el.getAttribute('data-s2-tag-chip'))).toEqual(['dev']);
    expect(wrapper.get('[data-headroom-bar] [data-testid="s2-filter-count"]').text()).toBe('1');
    await wrapper.get('[data-headroom-bar] [data-testid="s2-filter-toggle"]').trigger('click');
  });

  it('filters by several candidate types at once from the filter menu, with Files only in a folder, and resets', async () => {
    const { driveApi } = await import('../api/drive');
    const itemsSpy = vi.spyOn(driveApi, 'getFolderItems').mockResolvedValue({
      items: [
        { id: 'df-zip', name: 'bundle.zip', kind: 'file', mime: 'application/zip', folderId: 'folder-a', sizeBytes: 100 } as any,
      ],
      nextCursor: null,
    });
    const thumbsSpy = vi.spyOn(driveApi, 'getThumbLinks').mockResolvedValue({ links: {} });

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    expect(wrapper.find('.content-type-tabs').exists()).toBe(false);

    const trigger = () => wrapper.get('[data-headroom-bar] [data-testid="s2-filter-toggle"]');
    await trigger().trigger('click');
    await nextTick();
    const types = () => Array.from(document.body.querySelectorAll('[data-testid="s2-filter-popover"] [data-s2-type-chip]')).map((el) => el.getAttribute('data-s2-type-chip'));
    expect(types()).toEqual(expect.arrayContaining(['folder', 'canvas', 'html']));

    document.body.querySelector<HTMLButtonElement>('[data-s2-type-chip="canvas"]')?.click();
    await nextTick();
    document.body.querySelector<HTMLButtonElement>('[data-s2-type-chip="html"]')?.click();
    await nextTick();
    expect(vm.contentTypes).toEqual(['canvas', 'html-document']);
    expect(vm.contentFilter).toBe('mixed');
    expect(vm.hasActiveFilter).toBe(true);

    document.body.querySelector<HTMLButtonElement>('[data-testid="s2-filter-reset"]')?.click();
    await nextTick();
    expect(vm.contentTypes).toEqual([]);
    expect(vm.contentFilter).toBe('all');

    // The single-value view still sets one type, as older callers do.
    vm.contentFilter = 'html-document';
    expect(vm.contentTypes).toEqual(['html-document']);

    // In a folder the menu offers its candidate Drive files too.
    vm.selectFolder('folder-a');
    await flushPromises();
    if (!document.body.querySelector('[data-testid="s2-filter-popover"]')) {
      await trigger().trigger('click');
      await nextTick();
    }
    expect(types()).toContain('file');
    await trigger().trigger('click');
    itemsSpy.mockRestore();
    thumbsSpy.mockRestore();
  });

  it('sorts Recent by the shared sortMode - title and updated, both directions', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 's-canvas-1', title: 'Mango' },
        { id: 's-canvas-2', title: 'Zebra' },
        { id: 's-canvas-3', title: 'Apple' },
      ],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 's-canvas-1', resourceType: 'canvas', updatedAt: '2026-01-03T00:00:00.000Z' },
      { resourceId: 's-canvas-2', resourceType: 'canvas', updatedAt: '2026-01-02T00:00:00.000Z' },
      { resourceId: 's-canvas-3', resourceType: 'canvas', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const titles = () => wrapper.findAll('.dashboard-recent-title').map((el) => el.text());

    expect(titles()).toEqual(['Mango', 'Zebra', 'Apple']);

    vm.sortMode = 'updated-asc';
    await nextTick();
    expect(titles()).toEqual(['Apple', 'Zebra', 'Mango']);

    vm.sortMode = 'title-asc';
    await nextTick();
    expect(titles()).toEqual(['Apple', 'Mango', 'Zebra']);

    vm.sortMode = 'title-desc';
    await nextTick();
    expect(titles()).toEqual(['Zebra', 'Mango', 'Apple']);
  });

  it('combines type, tag, and search filters on Recent', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'c-canvas-match', title: 'Roadmap Draft', tags: [tagFixture('planning')] },
        { id: 'c-canvas-wrong-tag', title: 'Roadmap Extra', tags: [tagFixture('other')] },
        { id: 'c-canvas-wrong-search', title: 'Budget Sheet', tags: [tagFixture('planning')] },
      ],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(htmlDocuments.list).mockResolvedValueOnce({
      documents: [{ id: 'c-doc-match', title: 'Roadmap HTML', tags: [tagFixture('planning')], ownerId: 'user-1' }],
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'c-canvas-match', resourceType: 'canvas', updatedAt: '2026-01-03T00:00:00.000Z' },
      { resourceId: 'c-canvas-wrong-tag', resourceType: 'canvas', updatedAt: '2026-01-02T00:00:00.000Z' },
      { resourceId: 'c-canvas-wrong-search', resourceType: 'canvas', updatedAt: '2026-01-01T00:00:00.000Z' },
      { resourceId: 'c-doc-match', resourceType: 'html-document', updatedAt: '2026-01-04T00:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.contentFilter = 'canvas';
    vm.selectedTags = ['planning'];
    vm.searchQuery = 'roadmap';
    await nextTick();

    expect(wrapper.findAll('.dashboard-recent-title').map((el) => el.text())).toEqual(['Roadmap Draft']);
  });

  it('says Recent could not be refreshed instead of showing it as empty', async () => {
    vi.mocked(recentResources.list).mockRejectedValueOnce(new Error('offline'));
    const wrapper = mountDashboard();
    await flushPromises();
    const { t } = useI18n();

    expect(wrapper.get('[data-recent-error]').text()).toContain(t('recentLoadFailed'));
    expect(wrapper.find('[data-feed-add="recent"]').exists()).toBe(false);

    // Retry: this time it answers, with nothing opened yet.
    await wrapper.get('[data-recent-retry]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-recent-error]').exists()).toBe(false);
    expect(wrapper.find('[data-feed-add="recent"]').exists()).toBe(true);
  });

  it('keeps the last Recent when a refresh fails, and says it may be out of date', async () => {
    vi.mocked(canvas.list).mockResolvedValue({
      own: [{ id: 'kept', title: 'Kept Canvas', ownerId: 'someone-else' }], shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'kept', resourceType: 'canvas', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vi.mocked(recentResources.list).mockRejectedValueOnce(new Error('offline'));
    await vm.retryRecent();
    await flushPromises();
    expect(wrapper.findAll('.dashboard-recent-title').map((el) => el.text())).toEqual(['Kept Canvas']);
    expect(wrapper.find('[data-recent-stale]').exists()).toBe(true);
    vi.mocked(canvas.list).mockResolvedValue({ own: [], shared: [], public: [], welcome: null } as never);
  });

  it('counts what the user created: Recent shows it when nothing has been opened', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'older', title: 'Older Canvas', ownerId: 'user-1', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'newer', title: 'Newer Canvas', ownerId: 'user-1', createdAt: '2026-02-01T00:00:00.000Z' },
        // Someone else's: recent for this user only once opened.
        { id: 'theirs', title: 'Their Canvas', ownerId: 'user-9', createdAt: '2026-03-01T00:00:00.000Z' },
      ],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([] as never);
    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.findAll('.dashboard-recent-title').map((el) => el.text())).toEqual(['Newer Canvas', 'Older Canvas']);
  });

  it('puts a file into Recent the moment it is created', async () => {
    vi.mocked(textDocuments.create).mockResolvedValueOnce({ id: 'fresh-doc', title: 'Untitled document' } as never);
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    await vm.createTextDocument('folder-1');
    await flushPromises();
    expect(vm.recentResourceHistory[0]).toMatchObject({ id: 'fresh-doc', type: 'text-document' });
    expect(recentResources.markOpened).toHaveBeenCalledWith('text-document', 'fresh-doc');
  });

  it('distinguishes "no recent items at all" from "filters matched nothing"', async () => {
    vi.mocked(recentResources.list).mockResolvedValueOnce([] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const { t } = useI18n();

    expect(wrapper.get('.dashboard-recents-empty').text()).toBe(t('add'));

    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [{ id: 'z-canvas-1', title: 'Only Canvas' }],
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'z-canvas-1', resourceType: 'canvas', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);

    const wrapper2 = mountDashboard();
    await flushPromises();
    const vm2 = wrapper2.vm as any;
    vm2.contentFilter = 'html-document';
    await nextTick();

    expect(wrapper2.get('.dashboard-recents-empty').text()).toContain(t('noRecentMatches'));
  });

  it('collapses Recent to 4 items with a Show all/Show less toggle', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: Array.from({ length: 5 }, (_, i) => ({ id: `col-canvas-${i}`, title: `Item ${i}` })),
      shared: [], public: [], welcome: null,
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce(
      Array.from({ length: 5 }, (_, i) => ({
        resourceId: `col-canvas-${i}`,
        resourceType: 'canvas',
        updatedAt: `2026-01-0${i + 1}T00:00:00.000Z`,
      })) as never,
    );

    const wrapper = mountDashboard();
    await flushPromises();
    const { t } = useI18n();

    expect(wrapper.findAll('.dashboard-recent-card')).toHaveLength(4);
    expect(wrapper.get('.dashboard-recent-show-all').text()).toContain(t('showAll'));
    expect(wrapper.get('.dashboard-recent-show-all').text()).toContain('5');

    await wrapper.get('.dashboard-recent-show-all').trigger('click');

    expect(wrapper.findAll('.dashboard-recent-card')).toHaveLength(5);
    expect(wrapper.get('.dashboard-recent-show-all').text()).toBe(t('showLess'));
  });

  it('multi-select tag sheet: draft toggles stage until Apply, Reset only clears the draft', async () => {
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 't-canvas-1', title: 'Alpha Item', tags: [tagFixture('alpha')] },
        { id: 't-canvas-2', title: 'Beta Item', tags: [tagFixture('beta')] },
      ],
      shared: [], public: [], welcome: null,
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.openTagSheet();
    await nextTick();
    expect(wrapper.find('.dashboard-tag-sheet').exists()).toBe(true);

    const alphaOption = wrapper.findAll('.dashboard-tag-sheet-item').find((el) => el.text().includes('alpha'));
    await alphaOption!.trigger('click');
    await nextTick();

    // Staged in the draft only - not committed to selectedTags yet.
    expect(vm.selectedTags).toEqual([]);
    expect(wrapper.get('.dashboard-tag-sheet-actions .btn-primary').text()).toContain('1');

    await wrapper.get('.dashboard-tag-sheet-actions .btn-primary').trigger('click');
    await nextTick();

    expect(vm.selectedTags).toEqual(['alpha']);
    expect(wrapper.find('.dashboard-tag-sheet').exists()).toBe(false);

    // Reopening seeds the draft from the applied selection; Reset clears
    // only the draft (sheet stays open, filter still applied) until Apply.
    vm.openTagSheet();
    await nextTick();
    expect(wrapper.get('.dashboard-tag-sheet-actions .btn-primary').text()).toContain('1');

    await wrapper.get('.dashboard-tag-sheet-actions .btn-ghost').trigger('click');
    await nextTick();

    expect(vm.selectedTags).toEqual(['alpha']);
    expect(wrapper.find('.dashboard-tag-sheet').exists()).toBe(true);
    expect(wrapper.get('.dashboard-tag-sheet-actions .btn-primary').text()).toContain('0');

    await wrapper.get('.dashboard-tag-sheet-actions .btn-primary').trigger('click');
    await nextTick();

    expect(vm.selectedTags).toEqual([]);
  });

  it('folder tile counters reflect the active tag filter, including zero-match styling', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        {
          id: 'folder-cnt', name: 'Counted', role: 'owner', parentId: null,
          canvases: [
            { id: 'cnt-canvas-1', title: 'Counted One', folderId: 'folder-cnt', tags: [tagFixture('architecture')] },
            { id: 'cnt-canvas-2', title: 'Counted Two', folderId: 'folder-cnt', tags: [tagFixture('dev')] },
          ],
          htmlDocuments: [],
        },
      ],
      shared: [],
    } as never);
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'cnt-canvas-1', title: 'Counted One', folderId: 'folder-cnt', folder: 'Counted', tags: [tagFixture('architecture')] },
        { id: 'cnt-canvas-2', title: 'Counted Two', folderId: 'folder-cnt', folder: 'Counted', tags: [tagFixture('dev')] },
      ],
      shared: [], public: [], welcome: null,
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    expect(wrapper.get('[data-recent-folder-tile="folder-cnt"] [data-tile-meta]').text().split(' ')[0]).toBe('2');

    vm.selectedTags = ['architecture'];
    await nextTick();

    expect(wrapper.get('[data-recent-folder-tile="folder-cnt"] [data-tile-meta]').text().split(' ')[0]).toBe('1');
    expect(wrapper.get('[data-recent-folder-tile="folder-cnt"]').classes()).not.toContain('subfolder-card-zero-match');

    vm.selectedTags = ['nonexistent'];
    await nextTick();

    expect(wrapper.get('[data-recent-folder-tile="folder-cnt"] [data-tile-meta]').text().split(' ')[0]).toBe('0');
    expect(wrapper.get('[data-recent-folder-tile="folder-cnt"]').classes()).toContain('subfolder-card-zero-match');
  });

  it('regression guard: folder tag counters stay correct via client-side enrichment even when /resource-folders omits tags on nested canvases, and independently of Recent history', async () => {
    // Nested shape WITHOUT tags - the exact pre-fix /resource-folders
    // response shape (and what a future backend regression could reproduce).
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        {
          id: 'folder-g', name: 'Guarded', role: 'owner', parentId: null,
          canvases: [
            { id: 'g-canvas-1', title: 'Guarded One', folderId: 'folder-g' },
            { id: 'g-canvas-2', title: 'Guarded Two', folderId: 'folder-g' },
          ],
          htmlDocuments: [],
        },
      ],
      shared: [],
    } as never);
    // The complete tag data lives only in the full canvas list (own/shared),
    // exactly as production's /canvas endpoint returns it regardless of
    // folder membership - this is what dashboardItemsByKey resolves against.
    vi.mocked(canvas.list).mockResolvedValueOnce({
      own: [
        { id: 'g-canvas-1', title: 'Guarded One', folderId: 'folder-g', folder: 'Guarded', tags: [tagFixture('architecture')] },
        { id: 'g-canvas-2', title: 'Guarded Two', folderId: 'folder-g', folder: 'Guarded', tags: [tagFixture('dev')] },
      ],
      shared: [], public: [], welcome: null,
    } as never);
    // Neither canvas has ever been opened - folder counters must not depend
    // on Recent history for their tag data.
    vi.mocked(recentResources.list).mockResolvedValueOnce([] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    expect(wrapper.get('[data-recent-folder-tile="folder-g"] [data-tile-meta]').text().split(' ')[0]).toBe('2');

    vm.selectedTags = ['architecture'];
    await nextTick();

    expect(wrapper.get('[data-recent-folder-tile="folder-g"] [data-tile-meta]').text().split(' ')[0]).toBe('1');
    expect(wrapper.get('[data-recent-folder-tile="folder-g"]').classes()).not.toContain('subfolder-card-zero-match');
  });

  it('surfaces a tag that exists only on a foldered resource in the Tag Filter, and filters Recent/folder counters by it', async () => {
    // Uses an HTML document, not a canvas: own/shared canvases are already
    // folder-inclusive (own.value covers every owned canvas regardless of
    // folder), so a canvas fixture wouldn't actually exercise the bug this
    // guards - unfiledHtmlDocuments/sharedHtmlDocuments, by contrast,
    // explicitly filter OUT anything in a folder, which is exactly the gap
    // that hid this document's tag from allTagNames.
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        {
          id: 'folder-niche', name: 'TagOnly', role: 'owner', parentId: null,
          canvases: [],
          htmlDocuments: [
            { id: 'niche-doc-1', title: 'Folder Only Item', folderId: 'folder-niche', tags: [tagFixture('nicheTag')] },
          ],
        },
      ],
      shared: [],
    } as never);
    vi.mocked(htmlDocuments.list).mockResolvedValueOnce({
      documents: [
        // Inside a folder, owned by the current user; its tag ("nicheTag")
        // appears nowhere else - not on any unfiled/shared resource, and
        // it's never been opened (see recentResources.list below), so it
        // has no other route into allTagNames or into Recent.
        { id: 'niche-doc-1', title: 'Folder Only Item', ownerId: 'user-1', folderId: 'folder-niche', tags: [tagFixture('nicheTag')] },
        // Unfiled and in Recent, but with a different tag - lets us prove
        // the tag filter actually discriminates rather than matching everything.
        { id: 'other-doc-1', title: 'Other Item', ownerId: 'user-1', tags: [tagFixture('commonTag')] },
      ],
    } as never);
    vi.mocked(recentResources.list).mockResolvedValueOnce([
      { resourceId: 'other-doc-1', resourceType: 'html-document', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never);

    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    // The tag exists (allTagNames), and is rendered as a selectable chip -
    // this is the bug: it used to be silently dropped.
    expect(vm.allTagNames).toContain('nicheTag');
    await wrapper.get('[data-headroom-bar] [data-testid="s2-filter-toggle"]').trigger('click');
    await nextTick();
    expect(
      Array.from(document.body.querySelectorAll('[data-testid="s2-filter-popover"] [data-s2-tag-chip]'))
        .some((el) => el.getAttribute('data-s2-tag-chip') === 'nicheTag'),
    ).toBe(true);
    await wrapper.get('[data-headroom-bar] [data-testid="s2-filter-toggle"]').trigger('click');

    // Baseline: Recent shows the one item that's actually in its history.
    expect(wrapper.findAll('.dashboard-recent-title').map((el) => el.text())).toEqual(['Other Item']);
    expect(wrapper.get('[data-recent-folder-tile="folder-niche"] [data-tile-meta]').text().split(' ')[0]).toBe('1');

    vm.selectedTags = ['nicheTag'];
    await nextTick();

    // Folder counter reacts: the one canvas in the folder does carry the tag.
    expect(wrapper.get('[data-recent-folder-tile="folder-niche"] [data-tile-meta]').text().split(' ')[0]).toBe('1');
    expect(wrapper.get('[data-recent-folder-tile="folder-niche"]').classes()).not.toContain('subfolder-card-zero-match');

    // Recent reacts too: its only history entry doesn't carry this tag, so
    // it correctly drops to the "no matches" state rather than showing
    // everything or crashing on an unknown tag.
    const { t } = useI18n();
    expect(wrapper.find('.dashboard-recent-title').exists()).toBe(false);
    expect(wrapper.get('.dashboard-recents-empty').text()).toContain(t('noRecentMatches'));
  });
});

describe('Home/Spaces Yandex Disk display', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    dashboardRoute.query = {};
    localStorage.clear();
    resetDashboardReturnOriginForTests();
    resetExplorerLayoutPrefs(true);
    useI18n().setLocale('en');
    withDefaultFolders();
    vi.mocked(interactiveTemplates.list).mockResolvedValue({ templates: [] });
    const { resetYandexDiskStatus } = await import('../composables/useYandexDisk');
    const { resetSpaces } = await import('../composables/useSpaces');
    resetYandexDiskStatus();
    resetSpaces();
  });

  afterEach(async () => {
    const { resetYandexDiskStatus } = await import('../composables/useYandexDisk');
    const { resetSpaces } = await import('../composables/useSpaces');
    resetYandexDiskStatus();
    resetSpaces();
    document.body.style.overflow = '';
    document.body.innerHTML = '';
  });

  it('shows Yandex Disk only under Clouds in the sidebar (never under Spaces on Home) and opens Yandex Disk on click', async () => {
    const { yandexDisk } = await import('../api/yandexDisk');
    const { useYandexDisk } = await import('../composables/useYandexDisk');
    const { useSpaces } = await import('../composables/useSpaces');

    const listSpy = vi.spyOn(yandexDisk, 'list').mockResolvedValue({
      item: { path: '/', name: 'disk', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
      items: [],
      total: 12,
      offset: 0,
      limit: 1,
    });

    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'ivan',
      displayName: 'Ivan Petrov',
      email: 'ivan@yandex.ru',
      avatarUrl: null,
    };
    useSpaces().spaces.value = [
      { id: 'space-1', name: 'Family', role: 'owner', ownerId: 'user-1', memberCount: 2, sourceCount: 3, updatedAt: '2026-11-07T10:00:00Z' },
    ];
    useSpaces().loaded.value = true;

    const wrapper = mountDashboard();
    await flushPromises();

    // Yandex Disk must NOT appear in #feed-spaces on Home; only real spaces appear there
    expect(wrapper.find('[data-recent-space-tile="yandex"]').exists()).toBe(false);
    expect(wrapper.get('[data-recent-space-tile="space-1"] .q-tile-text').text()).toBe('Family');

    // Yandex Disk lives under Clouds in the sidebar
    const yandexRow = wrapper.get('[data-space="yandex"]');
    expect(yandexRow.text()).toContain('Yandex Disk');
    await yandexRow.trigger('click');
    await flushPromises();

    expect((wrapper.vm as any).activeSection).toEqual({ kind: 'yandex', path: '/' });
    expect(wrapper.find('[data-dashboard-view="yandex"]').exists()).toBe(true);
    listSpy.mockRestore();
  });

  it('filters Home/Spaces tiles by searchQuery without showing Yandex Disk', async () => {
    const { useYandexDisk } = await import('../composables/useYandexDisk');
    const { useSpaces } = await import('../composables/useSpaces');

    useYandexDisk().status.value = {
      enabled: true,
      connected: false,
      reconnectRequired: true,
      login: null,
      displayName: null,
    };
    useSpaces().spaces.value = [
      { id: 'space-1', name: 'Family', role: 'owner', ownerId: 'user-1', memberCount: 2, sourceCount: 3, updatedAt: '2026-11-07T10:00:00Z' },
    ];
    useSpaces().loaded.value = true;

    const wrapper = mountDashboard();
    await flushPromises();

    expect(wrapper.find('[data-recent-space-tile="yandex"]').exists()).toBe(false);
    expect(wrapper.find('[data-recent-space-tile="space-1"]').exists()).toBe(true);

    const vm = wrapper.vm as any;
    vm.searchQuery = 'family';
    await nextTick();
    expect(wrapper.find('[data-recent-space-tile="space-1"]').exists()).toBe(true);

    vm.searchQuery = 'unmatched-space-query';
    await nextTick();
    expect(wrapper.find('[data-recent-space-tile="space-1"]').exists()).toBe(false);
  });

  it('opens WishlistShareModal with dashboard-modal-backdrop when sharing a wishlist not yet in interactiveTemplateItems and never falls back to ResourceSharePanel', async () => {
    vi.mocked(interactiveTemplates.get).mockResolvedValueOnce({
      id: 'wl-cold',
      title: 'ДР Влада',
      templateType: 'wishlist',
      role: 'owner',
      data: {},
      createdAt: '',
      updatedAt: '',
    });
    const wrapper = mountDashboard();
    await flushPromises();

    const vm = wrapper.vm as any;
    await vm.openResourceShareModal('interactive-template', 'wl-cold');
    await flushPromises();

    expect(interactiveTemplates.get).toHaveBeenCalledWith('wl-cold');
    expect(vm.wishlistShare).toEqual({ id: 'wl-cold', title: 'ДР Влада', role: 'owner' });
    expect(wrapper.find('.dashboard-modal-backdrop [data-testid="share-public-switch"]').exists()).toBe(true);
    expect(wrapper.find('[data-share-panel]').exists()).toBe(false);

    // If template metadata fetch fails, still never falls back to ResourceSharePanel
    vm.wishlistShare = null;
    await flushPromises();
    vi.mocked(interactiveTemplates.get).mockRejectedValueOnce(new Error('network error'));
    await vm.openResourceShareModal('interactive-template', 'wl-broken');
    await flushPromises();
    expect(vm.wishlistShare).toBeNull();
    expect(wrapper.find('[data-share-panel]').exists()).toBe(false);
  });
});
