// @vitest-environment jsdom
//
// The canvas sync badge: one of Synced / Saving… / Offline / Sync failed,
// no pending-ops count on screen (it used to tick on every drawn op). The
// timing (show delay, settle, minimum visible time) is unit-tested in
// useCalmSyncStatus.test.ts; this checks the canvas wires it to its socket
// state, saving flag and conflict handling.

import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Populated with REAL refs by the async mock factory below - a plain
// { value } object's mutation is invisible to Vue's reactivity, so a real
// ref is required for a post-mount state change to actually retrigger
// syncStatus (a computed reading these through .value).
const state = vi.hoisted(() => ({
  connected: null as any,
  pendingOpsCount: null as any,
  realtimeOpsUnavailable: null as any,
  rejectHandler: null as null | ((reject: unknown) => void),
  receiveChat: null as null | ((message: { id: string; userId: string }) => void),
  applyRemoteData: null as any,
  resync: null as any,
}));

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useRoute: () => ({ params: { id: 'canvas-1' }, query: {}, fullPath: '/canvas/canvas-1' }),
}));

vi.mock('../components/CanvasLoader.vue', () => ({
  default: defineComponent({
    name: 'CanvasLoaderStub',
    setup(_props, { expose, slots }) {
      expose({
        applyRemoteData: (...args: unknown[]) => state.applyRemoteData?.(...args),
        addDocumentEmbed: vi.fn(),
        getCanvasData: () => ({ nodes: [], edges: [], drawings: [] }),
        selectedNodeId: null,
        selectedNodeIds: [],
        fontColors: ['#000', '#fff'],
        borderStyles: [{ value: 'solid', label: 'Solid', svg: '' }],
        drawTool: 'select',
      });
      return () => slots.background?.() ?? null;
    },
  }),
}));

vi.mock('../components/ChatPanel.vue', () => ({
  default: defineComponent({ name: 'ChatPanelStub', props: ['canPost', 'messages'], setup: () => () => null }),
}));

vi.mock('../api/client', () => ({
  ApiError: class ApiError extends Error {},
  accessRequests: { create: vi.fn() },
  auth: { resourcePasswordLogin: vi.fn() },
  canvas: {
    get: vi.fn().mockResolvedValue({
      canvas: {
        id: 'canvas-1',
        title: 'My Canvas',
        data: JSON.stringify({ nodes: [], edges: [], drawings: [] }),
        revision: 7,
        visibility: 'private',
        folderId: null,
      },
      role: 'owner',
    }),
    update: vi.fn().mockResolvedValue({ revision: 8 }),
    resync: (...args: unknown[]) => state.resync(...args),
    listPermissions: vi.fn().mockResolvedValue([]),
    permissions: vi.fn().mockResolvedValue([]),
    getMessages: vi.fn().mockResolvedValue([]),
  },
  getCurrentUser: vi.fn(() => ({ id: 'u1', email: 'u1@example.com', name: 'U' })),
  htmlDocuments: { list: vi.fn().mockResolvedValue({ documents: [] }) },
  textDocuments: { list: vi.fn().mockResolvedValue({ documents: [] }), create: vi.fn() },
  interactiveTemplates: { list: vi.fn().mockResolvedValue({ templates: [] }) },
  isAuthenticated: vi.fn(() => true),
  isAdmin: vi.fn(() => false),
  setToken: vi.fn(),
}));

vi.mock('../composables/useCanvasSocket', async () => {
  const vue = await vi.importActual<typeof import('vue')>('vue');
  state.connected = vue.ref(true);
  state.pendingOpsCount = vue.ref(0);
  state.realtimeOpsUnavailable = vue.ref(false);
  return {
    useCanvasSocket: () => ({
      connected: state.connected,
      onlineUsers: vue.ref([]),
      remoteCursors: vue.ref(new Map()),
      connect: vi.fn(),
      disconnect: vi.fn(),
      sendUpdate: vi.fn(),
      sendOp: vi.fn(() => 'op-1'),
      sendCursor: vi.fn(),
      onRemoteCanvasUpdate: vi.fn(),
      onRemoteOp: vi.fn(),
      onReject: (cb: (reject: unknown) => void) => { state.rejectHandler = cb; },
      onAck: vi.fn(),
      setRevision: vi.fn(),
      pendingOpsCount: state.pendingOpsCount,
      realtimeOpsUnavailable: state.realtimeOpsUnavailable,
      clearPendingOps: vi.fn(),
      sendChat: vi.fn(),
      sendRoll: vi.fn(),
      onChatMessage: (cb: typeof state.receiveChat) => { state.receiveChat = cb; },
      onChatError: vi.fn(),
      sendRulerUpdate:vi.fn(),sendRulerClear:vi.fn(),getRulerActor:()=>({socketId:'self',userId:'u1',userName:'U',color:'#a882ff'}),
      onRulerState:vi.fn(),onRulerUpdate:vi.fn(),onRulerClear:vi.fn(),onRulerSettings:vi.fn(),onRulerError:vi.fn(),
    }),
  };
});

vi.mock('../composables/usePlugins', () => ({
  usePlugins: () => ({
    isEnabled: () => false,
    ensureLoaded: vi.fn(),
    pluginItems: ref([]),
    setEnabled: vi.fn(),
  }),
}));

vi.mock('../composables/useChatNodeAttach', () => ({
  useChatNodeAttach: () => ({
    picking: ref(false),
    attachedNode: ref(null),
    startPicking: vi.fn(),
    stopPicking: vi.fn(),
    attach: vi.fn(),
    clear: vi.fn(),
  }),
}));

vi.mock('../composables/useToast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../composables/useReadOnlyNotice', () => ({
  useReadOnlyNotice: () => ({ notifyReadOnlyEditAttempt: vi.fn() }),
}));
vi.mock('../composables/useNativeResourceCache', () => ({
  readNativeResourceCache: () => null,
  writeNativeResourceCache: vi.fn(),
}));

import CanvasView from './CanvasView.vue';
import { canvas } from '../api/client';
import { useI18n } from '../composables/useI18n';
import { useWinterTheme } from '../composables/useWinterTheme';
import WinterSnowfall from '../components/dashboard/WinterSnowfall.vue';

async function mountCanvas(): Promise<any> {
  const wrapper = mount(CanvasView, {
    global: { stubs: { ToastContainer: true, LanguageToggle: true } },
  });
  await flushPromises();
  await wrapper.vm.$nextTick();
  return wrapper;
}

beforeEach(() => {
  useI18n().setLocale('en');
  vi.clearAllMocks();
  state.applyRemoteData = vi.fn();
  state.receiveChat = null;
  // Default: the resync request fails, leaving the conflict showing.
  state.resync = vi.fn().mockRejectedValue(new Error('resync unavailable'));
  state.connected.value = true;
  state.pendingOpsCount.value = 0;
  state.realtimeOpsUnavailable.value = false;
});

afterEach(() => {
  vi.useRealTimers();
});

it('shows editor snowfall only on a loaded canvas while the winter theme is enabled', async () => {
  const { winterEnabled } = useWinterTheme();
  const previous = winterEnabled.value;
  winterEnabled.value = true;
  const wrapper = mount(CanvasView, {
    global: { stubs: { ToastContainer: true, LanguageToggle: true, RouterLink: true } },
  });
  try {
    expect(wrapper.find('.resource-loader').exists()).toBe(true);
    expect(wrapper.findComponent(WinterSnowfall).exists()).toBe(false);
    await flushPromises();
    expect(wrapper.getComponent(WinterSnowfall).props('editor')).toBe(true);
    expect(wrapper.find('.winter-snowfall.is-editor').exists()).toBe(true);

    winterEnabled.value = false;
    await wrapper.vm.$nextTick();
    expect(wrapper.findComponent(WinterSnowfall).exists()).toBe(false);
    winterEnabled.value = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.findComponent(WinterSnowfall).exists()).toBe(true);

    wrapper.vm.error = 'Canvas unavailable';
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.canvas-error').exists()).toBe(true);
    expect(wrapper.findComponent(WinterSnowfall).exists()).toBe(false);
  } finally {
    wrapper.unmount();
    winterEnabled.value = previous;
  }
});

describe('canvas header and side tools', () => {
  it('keeps search and secondary actions collapsed and shows sync details on request', async () => {
    const wrapper = await mountCanvas();
    try {
      const bar = wrapper.get('.canvas-topbar');
      expect(bar.get('.topbar-title').element.value).toBe('My Canvas');
      expect(bar.find('.canvas-side-chat').exists()).toBe(false);
      expect(bar.find('.header-access').exists()).toBe(true);
      expect(bar.find('.canvas-search-input').exists()).toBe(false);
      await bar.get('.find-trigger').trigger('click');
      expect(bar.get('.canvas-search-input').attributes('type')).toBe('search');
      await bar.get('.find-trigger').trigger('click');
      expect(bar.find('.canvas-search-input').exists()).toBe(false);
      expect(bar.get('.topbar-sync').attributes('aria-expanded')).toBe('false');
      await bar.get('.topbar-sync').trigger('click');
      expect(bar.get('.sync-events-popover').text()).toContain('r7');
      await bar.get('.topbar-sync').trigger('click');
      expect(bar.get('.topbar-menu-btn').attributes('aria-expanded')).toBe('false');
      await bar.get('.topbar-menu-btn').trigger('click');
      const menu = bar.get('#canvas-action-menu.open');
      const { t } = useI18n();
      for (const key of ['owner', 'history', 'plugins', 'exportCanvas', 'resetView', 'copyLink'] as const) {
        expect(menu.text()).toContain(t(key));
      }
      await menu.get('.canvas-shortcuts-button').trigger('click');
      expect(wrapper.vm.showShortcuts).toBe(true);
      expect(wrapper.vm.menuOpen).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('opens the live participant stack from the header and hides access for readers', async () => {
    const wrapper = await mountCanvas();
    try {
      wrapper.vm.role = 'read';
      wrapper.vm.onlineUsers = ['Alex', 'Sam'].map(name => ({ name, socketId: name, userId: name, color: '#345678' }));
      await wrapper.vm.$nextTick();
      expect(wrapper.find('.header-access').exists()).toBe(false);
      const people = wrapper.get('.canvas-topbar .people-trigger');
      await people.trigger('click');
      expect(people.attributes('aria-expanded')).toBe('true');
      expect(wrapper.get('.people-popover').text()).toContain('Sam');
      await people.trigger('keydown', { key: 'Escape' });
      expect(people.attributes('aria-expanded')).toBe('false');
    } finally { wrapper.unmount(); }
  });

  it('counts distinct incoming messages while closed and keeps live arrivals during history loading', async () => {
    const wrapper = await mountCanvas();
    try {
      wrapper.vm.role = 'read';
      const receive = state.receiveChat!;
      receive({ id: 'own', userId: 'u1' });
      receive({ id: 'other', userId: 'u2' });
      receive({ id: 'other', userId: 'u2' });
      await wrapper.vm.$nextTick();
      expect(wrapper.get('.canvas-side-chat .canvas-chat-count').text()).toBe('1');
      let resolveHistory!: () => void;
      vi.mocked(canvas.getMessages).mockImplementationOnce(() => new Promise(resolve => {
        resolveHistory = () => resolve([]);
      }));
      await wrapper.get('.canvas-side-chat').trigger('click');
      expect(wrapper.find('.canvas-side-chat').exists()).toBe(false);
      expect(wrapper.getComponent({ name: 'ChatPanelStub' }).props('canPost')).toBe(false);
      receive({ id: 'during', userId: 'u2' });
      resolveHistory();
      await flushPromises();
      expect(wrapper.vm.chatMessages.map((m: { id: string }) => m.id)).toEqual(['own', 'other', 'during']);
      await wrapper.get('.chat-drawer-close').trigger('click');
      expect(wrapper.find('.canvas-side-chat').exists()).toBe(true);
      expect(wrapper.find('.canvas-chat-count').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });
});

describe('canvas sync badge', () => {
  it('does not claim text is saved when the server cannot acknowledge granular operations', async () => {
    const wrapper = await mountCanvas();
    state.realtimeOpsUnavailable.value = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.editorSyncStatus.kind).not.toBe('synced');
    expect(wrapper.vm.editorSyncStatus.label).not.toBe('Saved');
    wrapper.unmount();
  });
  it('text status shows pending operations immediately and saved only after acknowledgement', async () => {
    const wrapper = await mountCanvas();
    expect(wrapper.vm.editorSyncStatus).toEqual({ kind: 'synced', label: 'Saved' });
    state.pendingOpsCount.value = 1;
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.editorSyncStatus.kind).toBe('saving');
    state.pendingOpsCount.value = 0;
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.editorSyncStatus).toEqual({ kind: 'synced', label: 'Saved' });
    state.connected.value = false;
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.editorSyncStatus.kind).toBe('offline');
    wrapper.unmount();
  });
  it('starts Synced when connected with nothing pending', async () => {
    const wrapper = await mountCanvas();
    expect(wrapper.vm.syncStatus.kind).toBe('synced');
    wrapper.unmount();
  });

  it('does NOT show Saving immediately when an op starts - stays Synced through a fast round-trip (the fix for the reported flicker)', async () => {
    vi.useFakeTimers();
    const wrapper = await mountCanvas();

    state.pendingOpsCount.value = 1;
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.syncStatus.kind).toBe('synced');

    // Resolves well before the delay elapses - exactly what a burst of fast
    // typing/drawing ops looks like: each one comes and goes in milliseconds.
    state.pendingOpsCount.value = 0;
    await wrapper.vm.$nextTick();
    vi.advanceTimersByTime(1000);
    await flushPromises();

    expect(wrapper.vm.syncStatus.kind).toBe('synced');

    wrapper.unmount();
  });

  it('shows Saving once the pending op outlasts the delay', async () => {
    vi.useFakeTimers();
    const wrapper = await mountCanvas();

    state.pendingOpsCount.value = 1;
    await wrapper.vm.$nextTick();
    vi.advanceTimersByTime(500);
    await flushPromises();

    expect(wrapper.vm.syncStatus.kind).toBe('saving');

    wrapper.unmount();
  });

  it('returns to Synced once the slow op resolves', async () => {
    vi.useFakeTimers();
    const wrapper = await mountCanvas();

    state.pendingOpsCount.value = 1;
    await wrapper.vm.$nextTick();
    vi.advanceTimersByTime(500);
    await flushPromises();
    expect(wrapper.vm.syncStatus.kind).toBe('saving');

    // Not instantly: Synced only once the queue stayed empty for the settle
    // time (and Saving… was up for its minimum time).
    state.pendingOpsCount.value = 0;
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.syncStatus.kind).toBe('saving');
    vi.advanceTimersByTime(1000);
    await flushPromises();
    expect(wrapper.vm.syncStatus.kind).toBe('synced');

    wrapper.unmount();
  });

  it('never puts the pending count in the badge text (tooltip only)', async () => {
    vi.useFakeTimers();
    const wrapper = await mountCanvas();
    state.pendingOpsCount.value = 9;
    vi.advanceTimersByTime(500);
    await flushPromises();
    const badge = wrapper.find('.topbar-sync');
    expect(badge.text()).toBe('Saving…');
    expect(badge.attributes('title')).toContain('9 changes pending');
    wrapper.unmount();
  });

  it('shows Offline immediately, even over pending ops', async () => {
    const wrapper = await mountCanvas();
    state.pendingOpsCount.value = 3;
    state.connected.value = false;
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.syncStatus.kind).toBe('offline');
    wrapper.unmount();
  });

  it('shows Offline when disconnected with nothing pending', async () => {
    const wrapper = await mountCanvas();
    state.connected.value = false;
    await wrapper.vm.$nextTick();

    expect(wrapper.vm.syncStatus.kind).toBe('offline');

    wrapper.unmount();
  });

  it('shows Sync failed on a rejected op immediately - not gated by the delay', async () => {
    const wrapper = await mountCanvas();
    expect(state.rejectHandler).toBeTruthy();

    // No `pending` field: skips the retry branch, landing directly on the
    // `syncIssue.value = 'conflict'` path - see CanvasView.vue's own onReject.
    state.rejectHandler!({ reason: 'stale-revision', clientOpId: 'op-1', serverRevision: 9 });
    await flushPromises();

    expect(wrapper.vm.syncStatus.kind).toBe('failed');
    expect(wrapper.vm.syncStatus.label).toBe('Sync failed');

    wrapper.unmount();
  });

  it('a conflict resync applies the fresh state in place - no second pass through initial-data', async () => {
    const wrapper = await mountCanvas();
    const initialData = wrapper.vm.canvasData;
    const fresh = { nodes: [{ id: 'n1', type: 'text', text: 'x', x: 0, y: 0, width: 10, height: 10 }], edges: [], drawings: [] };
    state.resync.mockResolvedValueOnce({ canvas: { data: JSON.stringify(fresh), revision: 12 } });

    state.rejectHandler!({ reason: 'stale-revision', clientOpId: 'op-1', serverRevision: 11 });
    await flushPromises();

    expect(state.applyRemoteData).toHaveBeenCalledWith(fresh);
    // Re-assigning canvasData re-fired CanvasLoader's initial-data watcher:
    // the same data applied again in the server's node order (every image
    // moved and repainted) plus a camera re-fit.
    expect(wrapper.vm.canvasData).toBe(initialData);
    expect(wrapper.vm.revision).toBe(12);
    expect(wrapper.vm.syncStatus.kind).toBe('synced');

    wrapper.unmount();
  });
});
