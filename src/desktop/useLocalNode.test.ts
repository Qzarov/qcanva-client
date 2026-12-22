// @vitest-environment jsdom

import { defineComponent, h, watch } from 'vue';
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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
    expect(api.ownership.value).toBe('unknown');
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

  it('a transient info error is not «not connected»: not loaded, retried with backoff, no offer flag', async () => {
    mocks.info.mockRejectedValueOnce(new DesktopError('timeout', 'slow')).mockRejectedValueOnce(new DesktopError('io_error', 'x'));
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(mocks.info).toHaveBeenCalledTimes(1);
    expect(api.infoLoaded.value).toBe(false);
    // 1 s, then 2 s
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.info).toHaveBeenCalledTimes(2);
    expect(api.infoLoaded.value).toBe(false);
    await vi.advanceTimersByTimeAsync(1999);
    expect(mocks.info).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.info).toHaveBeenCalledTimes(3);
    await flushPromises();
    expect(api.infoLoaded.value).toBe(true);
    expect(api.state.value).not.toBe('not_connected');
    expect(Object.keys(localStorage).some((x) => x.startsWith('qspace.desktop.connectOfferShown'))).toBe(false);
    wrapper.unmount();
  });

  it('agent_missing is a definitive answer and is not retried', async () => {
    mocks.info.mockRejectedValue(new DesktopError('agent_missing', 'none'));
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.info).toHaveBeenCalledTimes(1);
    expect(api.infoLoaded.value).toBe(true);
    wrapper.unmount();
  });

  it('covers every state in priority order and exposes ownership', async () => {
    // 1. agent_missing
    mocks.info.mockRejectedValueOnce(new DesktopError('agent_missing', 'not found'));
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.state.value).toBe('agent_missing');
    expect(api.ownership.value).toBe('unknown');

    // 2. agent_too_old
    mocks.info.mockRejectedValueOnce(new DesktopError('agent_too_old', 'too old'));
    await api.refresh();
    expect(api.state.value).toBe('agent_too_old');
    expect(api.ownership.value).toBe('unknown');

    // 3. not_connected (unconfigured)
    mocks.info.mockResolvedValueOnce(makeInfo({ configured: false, signed_in: false, running: false, node_id: null }));
    await api.refresh();
    expect(api.state.value).toBe('not_connected');
    expect(api.ownership.value).toBe('unknown');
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
    expect(api.ownership.value).toBe('other');

    // 4b. wrong_account by hub_url mismatch
    mocks.info.mockResolvedValueOnce(makeInfo({ hub_url: 'https://other-hub.example', node_id: 'node-1' }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    await api.refresh();
    expect(api.state.value).toBe('wrong_account');
    expect(api.ownership.value).toBe('other');

    // 5. service_stopped
    mocks.info.mockResolvedValueOnce(makeInfo({ running: false }));
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1', name: 'Laptop' }]);
    await api.refresh();
    expect(api.state.value).toBe('service_stopped');
    expect(api.ownership.value).toBe('own');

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
    expect(api.ownership.value).toBe('own');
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
    expect(api.ownership.value).toBe('own');
    expect(api.features.value).toEqual(['subscriptions', 'snapshot', 'pause']);
    expect(api.nodeId.value).toBe('node-1');
    expect(api.disk.value).toEqual({ total: 100_000, free: 40_000 });
    expect(api.progress.value.materializedBytes).toBe(4096);

    wrapper.unmount();
  });

  it('reports syncing with zero progress before first real status and never fabricates synced on incremental events', async () => {
    const statusDef = deferred<AgentStatusPayload>();
    mocks.request.mockImplementationOnce(() => statusDef.promise);

    const { wrapper, api } = mountConsumer();
    await flushPromises();

    // info succeeded with running=true, status still pending -> syncing with zero progress
    expect(api.state.value).toBe('syncing');
    expect(api.progress.value).toEqual({
      doneBytes: 0,
      totalBytes: 0,
      materializedBytes: 0,
      activePaths: [],
    });

    // Incremental non-snapshot events before first status must not fabricate {} -> synced
    eventHandler!({ type: 'event', event: { event: 'resumed' } });
    eventHandler!({ type: 'event', event: { event: 'cycle_finished', offline: false, failed: false } });
    eventHandler!({ type: 'event', event: { event: 'error', message: 'blip' } });
    expect(api.state.value).toBe('syncing');

    // Stale status requested before `resumed` is dropped; debounced fresh status transitions to synced
    statusDef.resolve(makeStatus({ running_cycle: false }));
    await flushPromises();
    expect(api.state.value).toBe('syncing');

    mocks.request.mockResolvedValueOnce(makeStatus({ running_cycle: false }));
    await vi.advanceTimersByTimeAsync(250);
    await flushPromises();
    expect(api.state.value).toBe('synced');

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

  it('proves wrong_account on hub mismatch even when listDevices fails, is in flight, or page is signed out', async () => {
    // 1. listDevices rejects
    mocks.info.mockResolvedValueOnce(makeInfo({ hub_url: 'https://foreign-hub.example', node_id: 'node-1' }));
    mocks.listDevices.mockRejectedValueOnce(new Error('network down'));
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.ownership.value).toBe('other');
    expect(api.state.value).toBe('wrong_account');

    // 2. listDevices still in flight
    const pendingDevices = deferred<Array<{ id: string }>>();
    mocks.info.mockResolvedValueOnce(makeInfo({ hub_url: 'https://foreign-hub.example', node_id: 'node-1' }));
    mocks.listDevices.mockImplementationOnce(() => pendingDevices.promise);
    const refreshP = api.refresh();
    await flushPromises();
    expect(api.ownership.value).toBe('other');
    expect(api.state.value).toBe('wrong_account');
    pendingDevices.resolve([{ id: 'node-1' }]);
    await refreshP;

    // 3. page signed out
    clearToken();
    await flushPromises();
    expect(api.ownership.value).toBe('other');
    expect(api.state.value).toBe('wrong_account');

    wrapper.unmount();
  });

  it('treats failed device list on matching hub as ownership unknown, never wrong_account or own', async () => {
    mocks.listDevices.mockRejectedValueOnce(new Error('network down'));
    mocks.info.mockResolvedValueOnce(makeInfo({ node_id: 'some-other-node' }));

    const { wrapper, api } = mountConsumer();
    await flushPromises();

    expect(api.ownership.value).toBe('unknown');
    expect(api.state.value).toBe('synced');
    wrapper.unmount();
  });

  it('recomputes ownership on same-tab setToken without manual refresh and drops late answer from previous account', async () => {
    const accountADevices = deferred<Array<{ id: string }>>();
    mocks.listDevices.mockImplementationOnce(() => accountADevices.promise);

    const { wrapper, api } = mountConsumer();
    await flushPromises();
    // Devices for account A still loading -> ownership unknown (not own, not other)
    expect(api.ownership.value).toBe('unknown');
    expect(api.state.value).toBe('synced');

    // Same-tab account switch WITHOUT calling api.refresh() manually (and without clearToken)
    mocks.listDevices.mockResolvedValueOnce([]); // node-1 does NOT belong to account B
    setToken('token-account-b');
    await flushPromises();

    expect(api.ownership.value).toBe('other');
    expect(api.state.value).toBe('wrong_account');

    // Now the stale response for account A arrives containing node-1 -> must be dropped
    accountADevices.resolve([{ id: 'node-1' }]);
    await flushPromises();

    expect(api.ownership.value).toBe('other');
    expect(api.state.value).toBe('wrong_account');

    // Sign out -> ownership unknown (not wrong_account on same hub)
    clearToken();
    await flushPromises();
    expect(api.ownership.value).toBe('unknown');
    expect(api.state.value).toBe('synced');

    // Same-tab sign-in into account A (which owns node-1) without manual refresh
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1' }]);
    setToken('token-account-a-2');
    await flushPromises();
    expect(api.ownership.value).toBe('own');
    expect(api.state.value).toBe('synced');

    wrapper.unmount();
  });

  it('drops pre-pause and pre-disconnect in-flight status replies', async () => {
    const firstStatus = deferred<AgentStatusPayload>();
    mocks.request.mockImplementationOnce(() => firstStatus.promise);

    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.state.value).toBe('syncing');

    // Guard stop arrives BEFORE firstStatus resolves
    eventHandler!({
      type: 'event',
      event: {
        event: 'paused',
        pause: { id: 'p-guard', code: 'hub_deletes_many', restorable: true },
      },
    });
    expect(api.state.value).toBe('guard_stop');

    // Pre-pause status reply arrives saying paused: false -> must be dropped!
    firstStatus.resolve(makeStatus({ paused: false, running_cycle: false }));
    await flushPromises();
    expect(api.state.value).toBe('guard_stop');

    // Now let debounce trigger a fresh status request, keep it in flight, and emit disconnected
    const preDisconnectStatus = deferred<AgentStatusPayload>();
    const postDisconnectStatus = deferred<AgentStatusPayload>();
    mocks.request
      .mockImplementationOnce(() => preDisconnectStatus.promise)
      .mockImplementationOnce(() => postDisconnectStatus.promise);

    await vi.advanceTimersByTimeAsync(250);
    await flushPromises();
    expect(mocks.request).toHaveBeenCalledTimes(2);

    eventHandler!({ type: 'disconnected' });
    expect(api.state.value).toBe('service_stopped');

    // Resolve the pre-disconnect status -> must be dropped, and single-in-flight runner starts postDisconnectStatus
    preDisconnectStatus.resolve(makeStatus({ paused: false, running_cycle: false }));
    await flushPromises();
    expect(api.state.value).toBe('service_stopped');
    expect(mocks.request).toHaveBeenCalledTimes(3);

    // Resolve post-disconnect status -> now applied
    postDisconnectStatus.resolve(makeStatus({ paused: true, pause: { id: 'p-new', code: 'root_empty', restorable: true } }));
    await flushPromises();
    expect(api.state.value).toBe('guard_stop');
    expect(api.pause.value?.code).toBe('root_empty');

    wrapper.unmount();
  });

  it('drops pre-connected in-flight info reply and re-reads info on connected when unconfigured or node_id changed', async () => {
    const staleInfo = deferred<DesktopInfo>();
    const freshInfo = deferred<DesktopInfo>();
    mocks.info
      .mockImplementationOnce(() => staleInfo.promise)
      .mockImplementationOnce(() => freshInfo.promise);

    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(mocks.info).toHaveBeenCalledTimes(1);

    // `connected` arrives while initial info is still in flight
    eventHandler!({
      type: 'connected',
      status: makeStatus({ node_id: 'node-1', paused: false, running_cycle: false }),
    });

    // Old info resolves with running: false -> MUST be dropped; fresh info starts immediately
    staleInfo.resolve(makeInfo({ running: false }));
    await flushPromises();
    expect(mocks.info).toHaveBeenCalledTimes(2);

    freshInfo.resolve(makeInfo({ running: true, node_id: 'node-1' }));
    await flushPromises();
    expect(api.state.value).toBe('synced');
    expect(api.ownership.value).toBe('own');

    // Now agent rebinds to a different node_id and emits `connected`
    const reboundInfo = deferred<DesktopInfo>();
    mocks.info.mockImplementationOnce(() => reboundInfo.promise);
    mocks.request.mockResolvedValueOnce(makeStatus({ node_id: 'node-foreign', paused: false, running_cycle: false }));
    eventHandler!({
      type: 'connected',
      status: makeStatus({ node_id: 'node-foreign', paused: false, running_cycle: false }),
    });

    // Immediately not 'own' and triggers fresh info read
    expect(api.ownership.value).not.toBe('own');
    expect(api.state.value).toBe('wrong_account');
    expect(mocks.info).toHaveBeenCalledTimes(3);

    reboundInfo.resolve(makeInfo({ node_id: 'node-foreign', running: true }));
    await flushPromises();
    expect(api.ownership.value).toBe('other');
    expect(api.state.value).toBe('wrong_account');

    wrapper.unmount();
  });

  it('connected during in-flight refresh always re-fetches info so ownership does not stay stuck at unknown', async () => {
    mocks.info.mockResolvedValueOnce(makeInfo({ running: false }));
    mocks.listDevices.mockRejectedValueOnce(new Error('temporary offline'));

    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.state.value).toBe('service_stopped');
    expect(api.ownership.value).toBe('unknown');

    // Start manual refresh: info #1 is in flight
    const refreshInfo = deferred<DesktopInfo>();
    const replacementInfo = deferred<DesktopInfo>();
    mocks.info
      .mockImplementationOnce(() => refreshInfo.promise)
      .mockImplementationOnce(() => replacementInfo.promise);
    mocks.listDevices.mockResolvedValueOnce([{ id: 'node-1' }]);

    const refreshP = api.refresh();
    await flushPromises();

    // `connected` arrives for the SAME node while refreshInfo is in flight
    eventHandler!({
      type: 'connected',
      status: makeStatus({ node_id: 'node-1', paused: false, running_cycle: false }),
    });
    expect(api.state.value).toBe('synced');
    expect(api.ownership.value).toBe('unknown');

    // Old refreshInfo resolves (dropped), replacementInfo runs immediately and triggers listDevices
    refreshInfo.resolve(makeInfo({ running: false }));
    await flushPromises();
    expect(mocks.info).toHaveBeenCalledTimes(3);

    replacementInfo.resolve(makeInfo({ running: true }));
    await refreshP;
    expect(api.ownership.value).toBe('own');
    expect(api.state.value).toBe('synced');

    wrapper.unmount();
  });

  it('detached devicesRunner does not steal pending request from the new account run', async () => {
    const devA = deferred<Array<{ id: string }>>();
    const devB1 = deferred<Array<{ id: string }>>();
    const devB2 = deferred<Array<{ id: string }>>();
    mocks.listDevices
      .mockImplementationOnce(() => devA.promise)
      .mockImplementationOnce(() => devB1.promise)
      .mockImplementationOnce(() => devB2.promise);

    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(mocks.listDevices).toHaveBeenCalledTimes(1);

    // Same-tab switch to Account B detaches devA and starts devB1
    setToken('token-account-b');
    await flushPromises();
    expect(mocks.listDevices).toHaveBeenCalledTimes(2);

    // Trigger refresh while devA and devB1 are both in flight -> queues devB2 as pending on B's runner
    const refreshP = api.refresh();
    await flushPromises();
    expect(mocks.listDevices).toHaveBeenCalledTimes(2);

    // Now detached devA finishes: MUST NOT steal devB2 while devB1 is still running!
    devA.resolve([{ id: 'node-1' }]);
    await flushPromises();
    expect(mocks.listDevices).toHaveBeenCalledTimes(2);

    // Only after devB1 finishes does devB2 start sequentially
    devB1.resolve([]);
    await flushPromises();
    expect(mocks.listDevices).toHaveBeenCalledTimes(3);

    devB2.resolve([]);
    await refreshP;
    expect(api.ownership.value).toBe('other');
    expect(api.state.value).toBe('wrong_account');

    wrapper.unmount();
  });

  it('skips stale effects when a sync watcher unmounts the consumer mid-transition', async () => {
    let api!: ReturnType<typeof useLocalNode>;
    const Comp = defineComponent({
      setup() {
        api = useLocalNode();
        return () => h('div', api.state.value);
      },
    });
    const wrapper = mount(Comp);
    await flushPromises();
    expect(api.state.value).toBe('synced');
    mocks.request.mockClear();

    const stopWatch = watch(
      api.state,
      (next) => {
        if (next === 'paused') {
          wrapper.unmount();
        }
      },
      { flush: 'sync' },
    );

    eventHandler!({
      type: 'event',
      event: {
        event: 'paused',
        reason: 'paused by user',
        pause: { id: 'p-sync', code: 'user', restorable: false },
      },
    });

    stopWatch();
    // scheduleStatusRefresh from the stopped session must NOT have armed a timer
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('skips stale fetchInfo when a flush:sync watcher calls refresh() mid-dispatch', async () => {
    mocks.info.mockResolvedValueOnce(makeInfo({ running: false, name: 'Old' }));
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.state.value).toBe('service_stopped');

    // Keep an initial refresh's bridge.info() in flight so runner uses `pending`
    const inFlightInfo = deferred<DesktopInfo>();
    const newestInfo = deferred<DesktopInfo>();
    mocks.info
      .mockImplementationOnce(() => inFlightInfo.promise)
      .mockImplementationOnce(() => newestInfo.promise);

    const firstRefresh = api.refresh();
    await flushPromises();
    expect(mocks.info).toHaveBeenCalledTimes(2);

    // When `connected` synchronously flips state to 'synced', watcher calls refresh()
    let triggered = false;
    const stopWatch = watch(
      api.state,
      (next) => {
        if (next === 'synced' && !triggered) {
          triggered = true;
          void api.refresh();
        }
      },
      { flush: 'sync' },
    );

    eventHandler!({
      type: 'connected',
      status: makeStatus({ node_id: 'node-1', paused: false, running_cycle: false }),
    });
    stopWatch();

    // Resolving inFlightInfo must run ONLY the newest refresh()'s info request (not connected's stale gen)
    inFlightInfo.resolve(makeInfo({ running: false, name: 'Stale' }));
    await flushPromises();
    expect(mocks.info).toHaveBeenCalledTimes(3);

    newestInfo.resolve(makeInfo({ running: true, name: 'Newest' }));
    await firstRefresh;
    await flushPromises();
    expect(api.info.value?.name).toBe('Newest');
    expect(mocks.info).toHaveBeenCalledTimes(3);

    wrapper.unmount();
  });

  it('skips stale fetchDevices when a flush:sync watcher calls setToken() mid-dispatch', async () => {
    const devA = deferred<Array<{ id: string }>>();
    const devB = deferred<Array<{ id: string }>>();
    mocks.info.mockResolvedValueOnce(makeInfo({ running: false }));
    mocks.listDevices
      .mockImplementationOnce(() => devA.promise)
      .mockImplementationOnce(() => devB.promise);

    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.state.value).toBe('service_stopped');
    expect(mocks.listDevices).toHaveBeenCalledTimes(1);

    // When next infoOk flips state to 'syncing', sync watcher switches account via setToken()
    const nextInfo = deferred<DesktopInfo>();
    const nextStatus = deferred<AgentStatusPayload>();
    mocks.info.mockImplementationOnce(() => nextInfo.promise);
    mocks.request.mockImplementationOnce(() => nextStatus.promise);

    let switched = false;
    const stopWatch = watch(
      api.state,
      (next) => {
        if (next === 'syncing' && !switched) {
          switched = true;
          setToken('token-account-b');
        }
      },
      { flush: 'sync' },
    );

    const refreshP = api.refresh();
    nextInfo.resolve(makeInfo({ running: true }));
    await flushPromises();
    stopWatch();

    // Account B's listDevices ran; infoOk's older fetchDevices was skipped (no 3rd call queued)
    expect(mocks.listDevices).toHaveBeenCalledTimes(2);

    devA.resolve([{ id: 'node-1' }]);
    devB.resolve([]);
    nextStatus.resolve(makeStatus({ running_cycle: false }));
    await refreshP;
    await flushPromises();

    expect(mocks.listDevices).toHaveBeenCalledTimes(2);
    expect(api.ownership.value).toBe('other');
    expect(api.state.value).toBe('wrong_account');

    wrapper.unmount();
  });

  it('deduplicates overlapping refresh calls and drops stale same-account listDevices reply', async () => {
    const dev1 = deferred<Array<{ id: string }>>();
    const dev2 = deferred<Array<{ id: string }>>();
    mocks.listDevices
      .mockImplementationOnce(() => dev1.promise)
      .mockImplementationOnce(() => dev2.promise);

    const { wrapper, api } = mountConsumer();
    await flushPromises();
    // Initial start kicked off dev1
    expect(mocks.listDevices).toHaveBeenCalledTimes(1);

    // Trigger two overlapping refreshes while dev1 is still pending
    const info1 = deferred<DesktopInfo>();
    const info2 = deferred<DesktopInfo>();
    mocks.info
      .mockImplementationOnce(() => info1.promise)
      .mockImplementationOnce(() => info2.promise);

    const r1 = api.refresh();
    const r2 = api.refresh();
    // Single-in-flight: only 1 new bridge.info call is in flight (call #2 total)
    expect(mocks.info).toHaveBeenCalledTimes(2);

    // Resolve info1 -> dropped because r2 bumped infoGen; info2 starts automatically
    info1.resolve(makeInfo({ running: true }));
    await flushPromises();
    expect(mocks.info).toHaveBeenCalledTimes(3);

    // Resolve info2 -> queues dev2 behind dev1 (still single-in-flight for same account)
    info2.resolve(makeInfo({ running: true }));
    await flushPromises();
    expect(mocks.listDevices).toHaveBeenCalledTimes(1);

    // Now dev1 resolves with stale [] -> MUST be dropped (does not flip to wrong_account!), and dev2 starts
    dev1.resolve([]);
    await flushPromises();
    expect(api.state.value).not.toBe('wrong_account');
    expect(mocks.listDevices).toHaveBeenCalledTimes(2);

    dev2.resolve([{ id: 'node-1' }]);
    await Promise.all([r1, r2]);
    expect(api.ownership.value).toBe('own');
    expect(api.state.value).toBe('synced');

    wrapper.unmount();
  });

  it('cleans up without listener leak or post-unmount writes when unmounted before async onAgentEvent/info resolve', async () => {
    const listenDef = deferred<() => void>();
    const infoDef = deferred<DesktopInfo>();
    mocks.onAgentEvent.mockImplementationOnce(() => listenDef.promise);
    mocks.info.mockImplementationOnce(() => infoDef.promise);

    const { wrapper, api } = mountConsumer();
    expect(mocks.onAgentEvent).toHaveBeenCalledTimes(1);
    expect(mocks.info).toHaveBeenCalledTimes(1);

    // Unmount BEFORE either promise resolves
    wrapper.unmount();

    const lateUnlisten = vi.fn();
    listenDef.resolve(lateUnlisten);
    infoDef.resolve(makeInfo({ running: true }));
    await flushPromises();

    // Unlisten must be called immediately when listenDef resolves after unmount
    expect(lateUnlisten).toHaveBeenCalledTimes(1);
    // Late infoDef must be dropped: no follow-up disk, listDevices, or status calls, no state write
    expect(api.info.value).toBeNull();
    expect(mocks.disk).not.toHaveBeenCalled();
    expect(mocks.listDevices).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();

    // No disk poll timer left behind
    await vi.advanceTimersByTimeAsync(90_000);
    expect(mocks.disk).not.toHaveBeenCalled();
  });

  it('handles real Rust error codes from status (agent_missing, agent_too_old, not_running after logout, io_error)', async () => {
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.state.value).toBe('synced');

    // Disconnected followed by not_running due to `qspace-agent logout` -> re-reads info -> not_connected
    mocks.request.mockRejectedValueOnce(new DesktopError('not_running', 'qspace-agent service is not running'));
    mocks.info.mockResolvedValueOnce(makeInfo({ configured: true, signed_in: false, running: false }));
    eventHandler!({ type: 'disconnected' });
    await flushPromises();
    expect(api.state.value).toBe('not_connected');

    // Back to running, then status fails with agent_missing
    mocks.info.mockResolvedValueOnce(makeInfo({ running: true }));
    mocks.request.mockRejectedValueOnce(new DesktopError('agent_missing', 'binary not found'));
    await api.refresh();
    expect(api.state.value).toBe('agent_missing');

    // Status fails with agent_too_old
    mocks.info.mockResolvedValueOnce(makeInfo({ running: true }));
    mocks.request.mockRejectedValueOnce(new DesktopError('agent_too_old', 'old version'));
    await api.refresh();
    expect(api.state.value).toBe('agent_too_old');

    // Status fails with io_error -> service_stopped
    mocks.info.mockResolvedValueOnce(makeInfo({ running: true }));
    mocks.request.mockRejectedValueOnce(new DesktopError('io_error', 'broken pipe'));
    await api.refresh();
    expect(api.state.value).toBe('service_stopped');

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
    const afterDisconnect = deferred<AgentStatusPayload>();
    mocks.request.mockImplementationOnce(() => afterDisconnect.promise);

    eventHandler!({ type: 'disconnected' });
    // Immediately does NOT show stale synced state as live
    expect(api.state.value).toBe('service_stopped');
    expect(mocks.request).toHaveBeenCalledWith('status');

    afterDisconnect.resolve(makeStatus({
      paused: true,
      pause: { id: 'p-after', code: 'root_empty', restorable: true },
    }));
    await flushPromises();
    expect(api.state.value).toBe('guard_stop');
    expect(api.pause.value?.code).toBe('root_empty');

    wrapper.unmount();
  });
});
