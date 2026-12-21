// @vitest-environment jsdom

import { defineComponent, h } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isDesktop: vi.fn(() => true),
  info: vi.fn(),
  request: vi.fn(),
  disk: vi.fn(),
  onAgentEvent: vi.fn(),
  listDevices: vi.fn(),
}));

vi.mock('./bridge', () => ({
  isDesktop: mocks.isDesktop,
  bridge: {
    info: mocks.info,
    request: mocks.request,
    disk: mocks.disk,
    onAgentEvent: mocks.onAgentEvent,
  },
}));

vi.mock('../api/drive', () => ({
  driveApi: {
    listDevices: mocks.listDevices,
  },
}));

import { API_BASE, clearToken, setToken } from '../api/client';
import { hubUrlFromApiBase } from '../composables/usePhoneNode';
import { DesktopError, type AgentEventMessage, type AgentStatusPayload, type DesktopInfo } from './types';
import { __resetLocalNodeForTests, normalizeHubUrl, useLocalNode } from './useLocalNode';

function makeInfo(overrides: Partial<DesktopInfo> = {}): DesktopInfo {
  return {
    version: '0.6.0',
    shell_version: '2.2.0',
    configured: true,
    signed_in: true,
    autostart: true,
    running: true,
    socket: '/run/user/1000/qspace-agent/control-node-1.sock',
    root: '/home/u/QSpace',
    node_id: 'node-1',
    name: 'Laptop',
    hub_url: hubUrlFromApiBase(API_BASE),
    email: 'u@example.com',
    default_root: '/home/u/QSpace',
    ...overrides,
  };
}

function makeStatus(overrides: Partial<AgentStatusPayload> = {}): AgentStatusPayload {
  return {
    ok: true,
    protocol: 1,
    agent_version: '0.6.0',
    features: ['subscriptions', 'snapshot', 'pause'],
    paused: false,
    reason: null,
    pause: null,
    running_cycle: false,
    last_error: null,
    last_cycle: { failed: false, offline: false },
    pending_download_files: 0,
    pending_upload_files: 0,
    materialized_bytes: 1024,
    root: '/home/u/QSpace',
    node_id: 'node-1',
    ...overrides,
  };
}

function mountConsumer() {
  let api!: ReturnType<typeof useLocalNode>;
  const Comp = defineComponent({
    setup() {
      api = useLocalNode();
      return () => h('div', api.state.value);
    },
  });
  const wrapper = mount(Comp);
  return { wrapper, api };
}

describe('useLocalNode', () => {
  let eventHandler: ((msg: AgentEventMessage) => void) | null = null;
  let unlistenSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.clear();
    setToken('token-account-a');
    __resetLocalNodeForTests();

    eventHandler = null;
    unlistenSpy = vi.fn();
    mocks.isDesktop.mockReturnValue(true);
    mocks.info.mockResolvedValue(makeInfo());
    mocks.request.mockResolvedValue(makeStatus());
    mocks.disk.mockResolvedValue({ total: 100_000, free: 40_000 });
    mocks.listDevices.mockResolvedValue([{ id: 'node-1', name: 'Laptop' }]);
    mocks.onAgentEvent.mockImplementation(async (cb: (msg: AgentEventMessage) => void) => {
      eventHandler = cb;
      return unlistenSpy;
    });
  });

  afterEach(() => {
    __resetLocalNodeForTests();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('does nothing and stays unavailable outside Tauri', async () => {
    mocks.isDesktop.mockReturnValue(false);
    const { wrapper, api } = mountConsumer();
    await flushPromises();

    expect(api.state.value).toBe('unavailable');
    await api.refresh();
    expect(mocks.info).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.disk).not.toHaveBeenCalled();
    expect(mocks.onAgentEvent).not.toHaveBeenCalled();
    expect(mocks.listDevices).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('normalizes hub URLs consistently', () => {
    expect(normalizeHubUrl('https://QCanva.Qzarov.Pro/api/')).toBe('https://qcanva.qzarov.pro');
    expect(normalizeHubUrl('https://qcanva.qzarov.pro/')).toBe('https://qcanva.qzarov.pro');
  });

  it('covers every state in priority order', async () => {
    // 1. agent_missing
    mocks.info.mockRejectedValueOnce(new DesktopError('agent_missing', 'not found'));
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.state.value).toBe('agent_missing');

    // 2. agent_too_old
    mocks.info.mockRejectedValueOnce(new DesktopError('agent_too_old', 'too old'));
    await api.refresh();
    expect(api.state.value).toBe('agent_too_old');

    // 3. not_connected (unconfigured)
    mocks.info.mockResolvedValueOnce(makeInfo({ configured: false, signed_in: false, running: false, node_id: null }));
    await api.refresh();
    expect(api.state.value).toBe('not_connected');
    expect(api.nodeId.value).toBeNull();

    // 3b. not_connected (configured but signed out)
    mocks.info.mockResolvedValueOnce(makeInfo({ configured: true, signed_in: false, running: false }));
    await api.refresh();
    expect(api.state.value).toBe('not_connected');
    expect(api.nodeId.value).toBeNull();

    // 4. wrong_account (even if service_stopped — wrong_account has higher priority!)
    mocks.info.mockResolvedValueOnce(makeInfo({ running: false, node_id: 'other-node' }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    await api.refresh();
    expect(api.state.value).toBe('wrong_account');

    // 4b. wrong_account by hub_url mismatch
    mocks.info.mockResolvedValueOnce(makeInfo({ hub_url: 'https://other-hub.example', node_id: 'node-1' }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    await api.refresh();
    expect(api.state.value).toBe('wrong_account');

    // 5. service_stopped
    mocks.info.mockResolvedValueOnce(makeInfo({ running: false }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    await api.refresh();
    expect(api.state.value).toBe('service_stopped');

    // 6. guard_stop (higher priority than offline & syncing)
    mocks.info.mockResolvedValueOnce(makeInfo({ running: true }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    mocks.request.mockResolvedValueOnce(makeStatus({
      paused: true,
      pause: { id: 'p-1', code: 'hub_deletes_many', restorable: true, files: 15, of: 20 },
      last_cycle: { failed: false, offline: true },
      running_cycle: true,
    }));
    await api.refresh();
    expect(api.state.value).toBe('guard_stop');
    expect(api.pause.value).toEqual({
      id: 'p-1',
      code: 'hub_deletes_many',
      restorable: true,
      files: 15,
      of: 20,
    });

    // 7. paused (higher priority than offline & syncing)
    mocks.info.mockResolvedValueOnce(makeInfo({ running: true }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    mocks.request.mockResolvedValueOnce(makeStatus({
      paused: true,
      pause: { id: 'p-2', code: 'user', restorable: false },
      last_cycle: { failed: false, offline: true },
      running_cycle: true,
    }));
    await api.refresh();
    expect(api.state.value).toBe('paused');
    expect(api.pause.value).toEqual({ id: 'p-2', code: 'user', restorable: false });

    // 8. offline (higher priority than syncing)
    mocks.info.mockResolvedValueOnce(makeInfo({ running: true }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    mocks.request.mockResolvedValueOnce(makeStatus({
      paused: false,
      pause: null,
      last_cycle: { failed: false, offline: true },
      running_cycle: true,
    }));
    await api.refresh();
    expect(api.state.value).toBe('offline');
    expect(api.pause.value).toBeNull();

    // 9. syncing
    mocks.info.mockResolvedValueOnce(makeInfo({ running: true }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    mocks.request.mockResolvedValueOnce(makeStatus({
      paused: false,
      pause: null,
      last_cycle: { failed: false, offline: false },
      running_cycle: true,
    }));
    await api.refresh();
    expect(api.state.value).toBe('syncing');

    // 10. synced
    mocks.info.mockResolvedValueOnce(makeInfo({ running: true }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    mocks.request.mockResolvedValueOnce(makeStatus({
      paused: false,
      pause: null,
      last_cycle: { failed: false, offline: false },
      running_cycle: false,
      materialized_bytes: 4096,
    }));
    await api.refresh();
    expect(api.state.value).toBe('synced');
    expect(api.features.value).toEqual(['subscriptions', 'snapshot', 'pause']);
    expect(api.nodeId.value).toBe('node-1');
    expect(api.disk.value).toEqual({ total: 100_000, free: 40_000 });
    expect(api.progress.value.materializedBytes).toBe(4096);

    wrapper.unmount();
  });

  it('handles older service without pause field in status', async () => {
    mocks.request.mockResolvedValueOnce(makeStatus({
      paused: true,
      pause: undefined,
      reason: 'paused by user',
      features: ['subscriptions'],
    }));
    const { wrapper, api } = mountConsumer();
    await flushPromises();

    expect(api.state.value).toBe('paused');
    expect(api.pause.value).toEqual({ id: null, code: 'user', restorable: false });

    mocks.request.mockResolvedValueOnce(makeStatus({
      paused: true,
      pause: undefined,
      reason: 'mass deletion guard: 18 files',
      features: ['subscriptions'],
    }));
    await api.refresh();

    expect(api.state.value).toBe('guard_stop');
    expect(api.pause.value).toEqual({ id: null, code: 'other', restorable: false });

    mocks.request.mockResolvedValueOnce(makeStatus({
      paused: true,
      pause: undefined,
      reason: null,
      features: ['subscriptions'],
    }));
    await api.refresh();

    expect(api.state.value).toBe('guard_stop');
    expect(api.pause.value).toEqual({ id: null, code: 'other', restorable: false });

    wrapper.unmount();
  });

  it('treats failed device list as unknown, never wrong_account', async () => {
    mocks.listDevices.mockRejectedValueOnce(new Error('network down'));
    mocks.info.mockResolvedValueOnce(makeInfo({ node_id: 'some-other-node' }));

    const { wrapper, api } = mountConsumer();
    await flushPromises();

    expect(api.state.value).toBe('synced');
    wrapper.unmount();
  });

  it('recomputes account match on sign-out and ignores a late answer from a previous account', async () => {
    let resolveAccountA!: (devices: Array<{ id: string }>) => void;
    const accountAPromise = new Promise<Array<{ id: string }>>((resolve) => {
      resolveAccountA = resolve;
    });

    mocks.listDevices.mockImplementationOnce(() => accountAPromise);

    const { wrapper, api } = mountConsumer();
    await flushPromises();
    // Devices for account A still loading -> unknown, not wrong_account
    expect(api.state.value).toBe('synced');

    // Switch to account B before account A's listDevices resolves
    clearToken();
    setToken('token-account-b');
    mocks.listDevices.mockResolvedValueOnce([]); // node-1 does NOT belong to account B
    await api.refresh();
    expect(api.state.value).toBe('wrong_account');

    // Now the stale response for account A arrives containing node-1
    resolveAccountA([{ id: 'node-1' }]);
    await flushPromises();

    // Must NOT overwrite account B's wrong_account state
    expect(api.state.value).toBe('wrong_account');

    // Signing out clears account devices -> unknown, no longer wrong_account
    clearToken();
    await flushPromises();
    expect(api.state.value).toBe('synced');

    wrapper.unmount();
  });

  it('shares one subscription and disk poll across two components and cleans up when the last unmounts', async () => {
    const c1 = mountConsumer();
    await flushPromises();
    const c2 = mountConsumer();
    await flushPromises();

    expect(mocks.onAgentEvent).toHaveBeenCalledTimes(1);
    const initialDiskCalls = mocks.disk.mock.calls.length;

    // Unmount first component: subscription stays alive
    c1.wrapper.unmount();
    expect(unlistenSpy).not.toHaveBeenCalled();

    // Disk poll still ticks once per interval (shared single timer)
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mocks.disk.mock.calls.length).toBe(initialDiskCalls + 1);

    // Unmount last component: subscription and disk poll stop
    c2.wrapper.unmount();
    expect(unlistenSpy).toHaveBeenCalledTimes(1);

    const diskCallsAfterStop = mocks.disk.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.disk.mock.calls.length).toBe(diskCallsAfterStop);

    // Mounting a new component restarts the subscription
    const c3 = mountConsumer();
    await flushPromises();
    expect(mocks.onAgentEvent).toHaveBeenCalledTimes(2);
    c3.wrapper.unmount();
  });

  it('updates state from events, coalesces a burst of 50 events to at most 1 follow-up request, and re-reads status after disconnect', async () => {
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.state.value).toBe('synced');

    // Reset request counter after initial refresh
    mocks.request.mockClear();

    // Live paused event changes state immediately
    eventHandler!({
      type: 'event',
      event: {
        event: 'paused',
        reason: 'paused by user',
        pause: { id: 'p-live', code: 'user', restorable: false },
      },
    });
    expect(api.state.value).toBe('paused');
    expect(api.pause.value).toEqual({ id: 'p-live', code: 'user', restorable: false });

    // Resumed + burst of 50 progress events
    eventHandler!({ type: 'event', event: { event: 'resumed' } });
    for (let i = 0; i < 50; i += 1) {
      eventHandler!({
        type: 'event',
        event: {
          event: 'download_progress',
          hash: 'h1',
          path: 'docs/report.pdf',
          done_bytes: i * 100,
          total_bytes: 5000,
        },
      });
    }
    expect(api.state.value).toBe('syncing');
    expect(api.progress.value.doneBytes).toBe(4900);
    expect(api.progress.value.totalBytes).toBe(5000);
    expect(api.progress.value.activePaths).toEqual(['docs/report.pdf']);

    // Advance past debounce window -> at most 1 follow-up status request!
    mocks.request.mockResolvedValueOnce(makeStatus({ running_cycle: false }));
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    expect(mocks.request).toHaveBeenCalledTimes(1);
    expect(mocks.request).toHaveBeenCalledWith('status');

    // Disconnected clears stale status and re-reads from status
    mocks.request.mockClear();
    let resolveStatusAfterDisconnect!: (s: AgentStatusPayload) => void;
    mocks.request.mockImplementationOnce(
      () => new Promise<AgentStatusPayload>((resolve) => { resolveStatusAfterDisconnect = resolve; }),
    );

    eventHandler!({ type: 'disconnected' });
    // Immediately does NOT show stale synced state as live
    expect(api.state.value).toBe('service_stopped');
    expect(mocks.request).toHaveBeenCalledWith('status');

    resolveStatusAfterDisconnect(makeStatus({
      paused: true,
      pause: { id: 'p-after', code: 'root_empty', restorable: true },
    }));
    await flushPromises();
    expect(api.state.value).toBe('guard_stop');
    expect(api.pause.value?.code).toBe('root_empty');

    wrapper.unmount();
  });
});
