// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { reactive, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ExplorerContextMenu from '../components/dashboard/ExplorerContextMenu.vue';
import { registerBackHandler } from '../composables/useBackHandler';
import { useI18n } from '../composables/useI18n';
import SettingsView from './SettingsView.vue';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
  registerPlugin: vi.fn(() => ({})),
}));

const settingsRoute = reactive({ query: {} as Record<string, string | undefined> });
const routerReplace = vi.fn((to: { query?: Record<string, string | undefined> }) => {
  if (to.query) settingsRoute.query = to.query;
  return Promise.resolve();
});

vi.mock('vue-router', () => ({
  useRoute: () => settingsRoute,
  useRouter: () => ({ replace: routerReplace }),
}));

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  return {
    ...actual,
    getCurrentUser: vi.fn(() => ({ id: 'u1', name: 'Vlad', email: 'vlad@example.com' })),
    htmlDocuments: {
      settings: vi.fn().mockResolvedValue({ model: 'openai/gpt-4.1-mini', hasOpenRouterKey: true }),
      updateSettings: vi.fn().mockResolvedValue({}),
    },
  };
});

enableAutoUnmount(afterEach);

const readRepoFile = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), 'utf8');

function setMobileMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'innerWidth', { value: matches ? 390 : 1280, configurable: true, writable: true });
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: matches && (query.includes('max-width') || query.includes('coarse')),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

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

describe('Wave 4 Round 2: Context Sheet stability, Mobile Web popstate LIFO, Settings full-page swipe & 44px hit boxes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    settingsRoute.query = {};
    useI18n().setLocale('ru');
    setMobileMatchMedia(true);
  });

  it('ExplorerContextMenu in compact mobile sheet mode does NOT close on background window scroll or focusin', async () => {
    const wrapper = mount(ExplorerContextMenu, {
      attachTo: document.body,
      props: {
        open: true,
        x: 100,
        y: 200,
        items: [{ key: 'folder:f1', id: 'f1', kind: 'folder', name: 'Folder 1' }],
      },
      global: {
        stubs: {
          Teleport: true,
        },
      },
    });
    await flushPromises();

    // Background scroll (e.g. off-screen sidebar scrollTo) must NOT close compact bottom sheet
    window.dispatchEvent(new Event('scroll', { bubbles: true }));
    document.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await flushPromises();

    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('useBackHandler on Mobile Web uses single sentinel for nested overlays, ignores delayed programmatic popstate, and skips base handlers', async () => {
    let currentState: Record<string, unknown> | null = { current: '/files/Alpha' };
    const pushSpy = vi.spyOn(window.history, 'pushState').mockImplementation((state) => {
      currentState = (state ?? null) as Record<string, unknown> | null;
    });
    const stateGetter = vi.spyOn(window.history, 'state', 'get').mockImplementation(() => currentState);
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {
      currentState = { current: '/files/Alpha' };
    });

    // Base handler with mobileWebHistory: false must NOT push synthetic state
    const baseHandler = vi.fn(() => false);
    const unregBase = registerBackHandler(baseHandler, { mobileWebHistory: false });
    expect(pushSpy).not.toHaveBeenCalled();

    // Open drawer A + nested modal B -> single sentinel pushed (no orphan entries on non-LIFO close)
    const drawerOpen = ref(true);
    const modalOpen = ref(true);
    const unregDrawer = registerBackHandler(() => {
      if (!drawerOpen.value) return false;
      drawerOpen.value = false;
      return true;
    });
    const unregModal = registerBackHandler(() => {
      if (!modalOpen.value) return false;
      modalOpen.value = false;
      return true;
    });
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(typeof currentState?.__qspaceBackTop).toBe('number');
    expect(currentState?.current).toBe('/files/Alpha');

    // Simulate browser Back -> pops sentinel, closes modal B (LIFO), and re-arms sentinel for drawer A
    currentState = { current: '/files/Alpha' };
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(modalOpen.value).toBe(false);
    expect(drawerOpen.value).toBe(true);
    unregModal();
    expect(backSpy).not.toHaveBeenCalled();
    expect(pushSpy).toHaveBeenCalledTimes(2);

    // Programmatic close of drawer A pops sentinel in deferred macrotask; delayed popstate must NOT invoke baseHandler
    drawerOpen.value = false;
    unregDrawer();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(backSpy).toHaveBeenCalledTimes(1);

    // Delayed async popstate arrives after programmatic close -> must be completely ignored
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(baseHandler).not.toHaveBeenCalled();

    unregBase();
    pushSpy.mockRestore();
    stateGetter.mockRestore();
    backSpy.mockRestore();
  });

  it('SettingsView switches tabs when swiping anywhere on .settings-page (including below short tab content) and ignores .settings-nav', async () => {
    Element.prototype.scrollIntoView = vi.fn();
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

    // Swipe on .settings-page outer container (simulating y=450px below short tab content)
    const pageEl = wrapper.find('.settings-page').element;
    dispatchTouch(pageEl, 'touchstart', 260, 450, 1000);
    dispatchTouch(pageEl, 'touchmove', 170, 452, 1080);
    dispatchTouch(pageEl, 'touchend', 170, 452, 1120);
    await flushPromises();
    expect(settingsRoute.query.section).toBe('plan');

    // Swipe starting on .settings-nav (has data-no-tab-swipe) must NOT switch tabs
    const navEl = wrapper.find('.settings-nav').element;
    dispatchTouch(navEl, 'touchstart', 260, 80, 2000);
    dispatchTouch(navEl, 'touchmove', 160, 82, 2080);
    dispatchTouch(navEl, 'touchend', 160, 82, 2120);
    await flushPromises();
    expect(settingsRoute.query.section).toBe('plan');
  });

  it('enforces 44x44px circular mobile targets across Trash, Markdown sync dot, Kanban, Settings topbar & bottom pull-status', () => {
    const trashSfc = readRepoFile('src/components/dashboard/DashboardTrash.vue');
    expect(trashSfc).toMatch(/\.trash-action\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);

    const docsCss = readRepoFile('src/styles/06-documents.css');
    expect(docsCss).toMatch(/\.text-doc-sync\s*\{[^}]*min-width:\s*44px;[^}]*height:\s*44px;[^}]*min-height:\s*44px;[^}]*border-radius:\s*999px;/s);

    const boardTpl = readRepoFile('src/views/BoardTemplateView.vue');
    expect(boardTpl).toMatch(/\.board-template-back\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;[^}]*border-radius:\s*999px;/s);

    const boardEditor = readRepoFile('src/components/board/BoardEditor.vue');
    expect(boardEditor).toMatch(/\.board-editor__access,\s*\.board-label-manager summary\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;[^}]*border-radius:\s*999px;/s);

    const boardCol = readRepoFile('src/components/board/BoardColumn.vue');
    expect(boardCol).toMatch(/\.board-column__drag,\s*\.board-column__delete\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);

    const shellCss = readRepoFile('src/styles/03-dashboard-shell.css');
    expect(shellCss).toMatch(/\.dashboard-pull-status\s*\{[^}]*bottom:\s*calc\(68px \+ env\(safe-area-inset-bottom, 0px\)\);/s);

    const settingsSfc = readRepoFile('src/views/SettingsView.vue');
    expect(settingsSfc).toContain('var(--sat, 0px)');
    expect(settingsSfc).toMatch(/\.settings-account :deep\(\.account-menu-trigger\)\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);
  });
});
