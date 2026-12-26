// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { reactive, ref, watch } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardActiveSubfolders from '../components/dashboard/DashboardActiveSubfolders.vue';
import ExplorerTableView, { type ExplorerTableRow } from '../components/dashboard/ExplorerTableView.vue';
import { resetDashboardReturnOriginForTests } from '../composables/useDashboardReturnOrigin';
import { resetExplorerGroupDnd } from '../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { useI18n } from '../composables/useI18n';
import { resetSpaces } from '../composables/useSpaces';
import { resetYandexDiskStatus } from '../composables/useYandexDisk';
import DashboardView from './DashboardView.vue';
import SettingsView from './SettingsView.vue';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
  registerPlugin: vi.fn(() => ({})),
}));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })),
  },
}));

const routeState = ref<{ path: string; fullPath: string; query: Record<string, unknown> }>({
  path: '/home',
  fullPath: '/home',
  query: {},
});
const settingsRoute = reactive({ query: {} as Record<string, string | undefined> });
const routerPush = vi.fn((to: string | { path?: string; query?: Record<string, unknown> }) => {
  if (typeof to === 'string') {
    routeState.value = { path: to, fullPath: to, query: {} };
  } else {
    const nextPath = to.path ?? routeState.value.path;
    routeState.value = { path: nextPath, fullPath: nextPath, query: to.query ?? {} };
  }
  return Promise.resolve();
});
const routerReplace = vi.fn((to: string | { path?: string; query?: Record<string, string | undefined> }) => {
  if (typeof to === 'string') {
    routeState.value = { path: to, fullPath: to, query: {} };
  } else {
    if (to.query) settingsRoute.query = to.query;
    if (to.path) routeState.value = { path: to.path, fullPath: to.path, query: to.query ?? {} };
  }
  return Promise.resolve();
});

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace, currentRoute: routeState }),
  useRoute: () => settingsRoute,
  onBeforeRouteLeave: vi.fn(),
}));

const deferredList = {
  resolve: null as ((value: unknown) => void) | null,
};
let holdCanvasList = false;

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
    list: vi.fn(() => {
      if (holdCanvasList) {
        return new Promise((resolve) => {
          deferredList.resolve = resolve;
        });
      }
      return Promise.resolve({ own: [], shared: [], public: [], welcome: null });
    }),
    get: vi.fn(),
    permissions: vi.fn().mockResolvedValue([]),
  },
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'u1', email: 'vlad@example.com', name: 'Vlad' })),
  htmlDocuments: {
    list: vi.fn().mockResolvedValue({ documents: [] }),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
    settings: vi.fn().mockResolvedValue({ model: 'openai/gpt-4.1-mini', hasOpenRouterKey: true }),
    updateSettings: vi.fn().mockResolvedValue({}),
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
        { id: 'f-a', name: 'Alpha', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'f-b', name: 'Beta', role: 'owner', parentId: 'f-a', canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'f-c', name: 'Gamma', role: 'owner', parentId: 'f-b', canvases: [], htmlDocuments: [], textDocuments: [] },
      ],
      shared: [],
    }),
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
    },
  };
});

vi.mock('../api/photos', () => ({
  photosApi: {
    list: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    details: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../api/spaces', () => ({
  spacesApi: {
    list: vi.fn().mockResolvedValue({ own: [], shared: [] }),
    get: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../api/yandexDisk', () => ({
  yandexDisk: {
    status: vi.fn().mockResolvedValue({ connected: false }),
    list: vi.fn().mockResolvedValue({ items: [] }),
  },
}));

vi.mock('../api/plans', () => ({
  plansApi: {
    mine: vi.fn().mockResolvedValue({ plan: { canCreateSpaces: true } }),
  },
}));

enableAutoUnmount(afterEach);

function dispatchTouch(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend',
  clientX: number,
  clientY: number,
  timeStamp: number,
) {
  const touch = { clientX, clientY } as Touch;
  const touches = type === 'touchend' ? [] : [touch];
  const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
  Object.defineProperty(event, 'touches', { value: touches });
  Object.defineProperty(event, 'changedTouches', { value: [touch] });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  target.dispatchEvent(event);
}

describe('Wave 4 Workstream B: Settings swipe, multi-select guard, deep-folder Back & bottom updating pill', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holdCanvasList = false;
    deferredList.resolve = null;
    sessionStorage.clear();
    localStorage.clear();
    settingsRoute.query = {};
    routeState.value = { path: '/home', fullPath: '/home', query: {} };
    useI18n().setLocale('ru');
    resetDashboardReturnOriginForTests();
    resetExplorerGroupDnd();
    resetExplorerLayoutPrefs();
    resetSpaces();
    resetYandexDiskStatus();
  });

  it('SettingsView switches tabs on horizontal swipe and scrolls active pill into center view', async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    const wrapper = mount(SettingsView, {
      global: {
        stubs: {
          RouterLink: { template: '<a><slot /></a>' },
          AccountMenu: true,
          NotificationBell: true,
          ThemeSelector: true,
          ThemePalettePicker: true,
          TelegramAuth: true,
          HubOverrideField: true,
          PlanSettingsPanel: true,
          TagsSettingsPanel: true,
          ContactsSettingsPanel: true,
          DriveDevicesView: true,
          McpTokensPanel: true,
        },
      },
    });
    await flushPromises();
    scrollIntoViewMock.mockClear();

    const content = wrapper.find('.settings-content').element;
    dispatchTouch(content, 'touchstart', 260, 120, 1000);
    dispatchTouch(content, 'touchmove', 230, 122, 1030);
    dispatchTouch(content, 'touchmove', 170, 124, 1100);
    dispatchTouch(content, 'touchend', 170, 124, 1140);
    await flushPromises();

    expect(settingsRoute.query.section).toBe('plan');
    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  });

  it('DashboardActiveSubfolders blocks folder navigation on tap/dblclick when selectedKeys.length >= 1', async () => {
    const wrapper = mount(DashboardActiveSubfolders, {
      props: {
        subfolders: [
          { id: 'f1', name: 'One', count: 1 },
          { id: 'f2', name: 'Two', count: 2 },
        ],
        activeFolderEmpty: false,
        hasActiveFilter: false,
        isOwner: true,
        formatDate: () => '',
        selectedKeys: ['folder:f1'],
      },
    });

    const secondCard = wrapper.findAll('.subfolder-card')[1]!;
    // Touch tap while 1 item is already selected -> toggles selection, never navigates
    const touchClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    Object.defineProperty(touchClick, 'pointerType', { value: 'touch' });
    secondCard.element.dispatchEvent(touchClick);
    expect(wrapper.emitted('select')).toBeUndefined();
    expect(wrapper.emitted('select-item')?.[0]?.[0]).toBe('f2');

    // Touch dblclick while 1 item is selected -> never navigates
    const touchDbl = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
    Object.defineProperty(touchDbl, 'pointerType', { value: 'touch' });
    secondCard.element.dispatchEvent(touchDbl);
    expect(wrapper.emitted('select')).toBeUndefined();

    // Desktop dblclick while 2 items are selected -> never navigates
    await wrapper.setProps({ selectedKeys: ['folder:f1', 'folder:f2'] });
    const mouseDbl = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
    Object.defineProperty(mouseDbl, 'pointerType', { value: 'mouse' });
    secondCard.element.dispatchEvent(mouseDbl);
    expect(wrapper.emitted('select')).toBeUndefined();
  });

  it('ExplorerTableView toggles selection and blocks dblclick navigation when multiple objects are selected', async () => {
    const rows: ExplorerTableRow[] = [
      { key: 'folder:f1', id: 'f1', kind: 'folder', name: 'Folder 1', updatedAt: '2026-01-01T00:00:00Z', raw: { id: 'f1' } },
      { key: 'folder:f2', id: 'f2', kind: 'folder', name: 'Folder 2', updatedAt: '2026-01-01T00:00:00Z', raw: { id: 'f2' } },
      { key: 'folder:f3', id: 'f3', kind: 'folder', name: 'Folder 3', updatedAt: '2026-01-01T00:00:00Z', raw: { id: 'f3' } },
    ];
    const wrapper = mount(ExplorerTableView, {
      props: {
        rows,
        selectedKeys: ['folder:f1', 'folder:f2'],
      },
    });

    const thirdRow = wrapper.find('[data-row-key="folder:f3"]');
    await thirdRow.trigger('click');
    const emitted = wrapper.emitted('update:selectedKeys') ?? [];
    const updated = emitted[emitted.length - 1]?.[0] as string[];
    expect(updated).toEqual(['folder:f1', 'folder:f2', 'folder:f3']);

    await thirdRow.trigger('dblclick');
    expect(wrapper.emitted('open')).toBeUndefined();
  });

  it('DashboardView deep-folder Back (C -> B) resolves synchronously with zero intermediate Главная (recent) transitions', async () => {
    const wrapper = mount(DashboardView, {
      global: {
        stubs: {
          RouterLink: { template: '<a><slot /></a>' },
          DashboardSidebar: true,
          ExplorerHeadroomBar: true,
          ExplorerMobileTabBar: true,
          DashboardFolderResourceGrid: true,
          DashboardModals: true,
          FloatingMultiselectBar: true,
          ExplorerContextMenu: true,
          DrivePhotos: true,
          WinterSnowfall: true,
          WinterGarland: true,
          TeamBanners: true,
        },
      },
    });
    await flushPromises();

    const vm = wrapper.vm as unknown as {
      activeSection: { kind: string; folderId?: string };
      selectFolder: (id: string) => void;
    };

    // Navigate deep: A -> B -> C
    vm.selectFolder('f-a');
    vm.selectFolder('f-b');
    vm.selectFolder('f-c');
    await flushPromises();
    expect(vm.activeSection).toEqual({ kind: 'folder', folderId: 'f-c' });

    // Record every activeSection transition synchronously during Back (C -> B)
    const observedKinds: string[] = [];
    const stop = watch(
      () => vm.activeSection.kind,
      (kind) => observedKinds.push(kind),
      { flush: 'sync' },
    );

    // Simulate browser Back / popstate from /files/Alpha/Beta/Gamma -> /files/Alpha/Beta
    routeState.value = { path: '/files/Alpha/Beta', fullPath: '/files/Alpha/Beta', query: {} };

    // Must resolve synchronously in the exact same tick!
    expect(vm.activeSection).toEqual({ kind: 'folder', folderId: 'f-b' });
    expect(observedKinds).not.toContain('recent');
    expect(wrapper.find('[data-dashboard-view="recent"]').exists()).toBe(false);
    stop();
  });

  it('DashboardView renders bottom .q-bottom-updating-pill above mode tabbar instead of top refresh status', async () => {
    routeState.value = { path: '/files/Alpha', fullPath: '/files/Alpha', query: {} };

    const wrapper = mount(DashboardView, {
      global: {
        stubs: {
          RouterLink: { template: '<a><slot /></a>' },
          DashboardSidebar: true,
          ExplorerHeadroomBar: true,
          ExplorerMobileTabBar: true,
          DashboardFolderResourceGrid: true,
          DashboardModals: true,
          FloatingMultiselectBar: true,
          ExplorerContextMenu: true,
          DrivePhotos: true,
          WinterSnowfall: true,
          WinterGarland: true,
          TeamBanners: true,
        },
      },
    });
    // Even before load() resolves on /files/Alpha, initial setup must never render Главная!
    expect(wrapper.find('[data-dashboard-view="recent"]').exists()).toBe(false);
    await flushPromises();

    const vm = wrapper.vm as unknown as {
      load: (opts?: { showLoading?: boolean }) => Promise<void>;
      selectedKeys: string[];
    };
    holdCanvasList = true;
    const refreshPromise = vm.load({ showLoading: false });
    await flushPromises();

    expect(wrapper.find('.dashboard-refresh-status').exists()).toBe(false);
    const pill = wrapper.find('.q-bottom-updating-pill');
    expect(pill.exists()).toBe(true);
    expect(pill.text()).toContain('Обновляем список');
    expect(pill.classes()).not.toContain('is-above-selection');

    vm.selectedKeys = ['folder:f-a'];
    await flushPromises();
    expect(wrapper.find('.q-bottom-updating-pill').classes()).toContain('is-above-selection');

    deferredList.resolve?.({ own: [], shared: [], public: [], welcome: null });
    await refreshPromise;
    await flushPromises();
    expect(wrapper.find('.q-bottom-updating-pill').exists()).toBe(false);
  });
});
