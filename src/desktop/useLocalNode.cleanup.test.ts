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
  driveApi: { listDevices: mocks.listDevices },
}));

import { API_BASE, setToken } from '../api/client';
import { hubUrlFromApiBase } from '../composables/usePhoneNode';
import type { AgentEventMessage, AgentStatusPayload } from './types';
import { __resetLocalNodeForTests, useLocalNode } from './useLocalNode';

function info() {
  return {
    version: '0.6.0', shell_version: '2.2.0', configured: true, signed_in: true, autostart: true,
    running: true, socket: '/s', root: '/r', node_id: 'node-1', name: 'L',
    hub_url: hubUrlFromApiBase(API_BASE), email: 'u@e', default_root: '/r',
  };
}

function status(over: Partial<AgentStatusPayload> = {}): AgentStatusPayload {
  return {
    ok: true, protocol: 1, features: ['pause', 'cleanup'], paused: false, pause: null,
    running_cycle: false, last_cycle: { failed: false, offline: false }, root: '/r', node_id: 'node-1',
    cleanup_until: null, ...over,
  };
}

function mountConsumer() {
  let api!: ReturnType<typeof useLocalNode>;
  const wrapper = mount(defineComponent({
    setup() {
      api = useLocalNode();
      return () => h('div');
    },
  }));
  return { wrapper, api };
}

describe('useLocalNode cleanupUntil', () => {
  let handler: ((m: AgentEventMessage) => void) | null = null;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.clear();
    setToken('token-a');
    __resetLocalNodeForTests();
    handler = null;
    mocks.isDesktop.mockReturnValue(true);
    mocks.info.mockResolvedValue(info());
    mocks.request.mockResolvedValue(status());
    mocks.disk.mockResolvedValue({ total: 1, free: 1 });
    mocks.listDevices.mockResolvedValue([{ id: 'node-1' }]);
    mocks.onAgentEvent.mockImplementation(async (cb: (m: AgentEventMessage) => void) => {
      handler = cb;
      return () => {};
    });
  });
  afterEach(() => {
    __resetLocalNodeForTests();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('is null when the status has no cleanup_until', async () => {
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.cleanupUntil.value).toBeNull();
    wrapper.unmount();
  });

  it('reads cleanup_until from the status as epoch ms', async () => {
    mocks.request.mockResolvedValue(status({ cleanup_until: '2026-12-22T10:00:00Z' }));
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    expect(api.cleanupUntil.value).toBe(Date.parse('2026-12-22T10:00:00Z'));
    wrapper.unmount();
  });

  it('follows cleanup_changed events on and off, ignoring garbage', async () => {
    const { wrapper, api } = mountConsumer();
    await flushPromises();
    handler!({ type: 'event', event: { event: 'cleanup_changed', cleanup_until: '2026-12-22T11:00:00Z' } });
    expect(api.cleanupUntil.value).toBe(Date.parse('2026-12-22T11:00:00Z'));
    handler!({ type: 'event', event: { event: 'cleanup_changed', cleanup_until: null } });
    expect(api.cleanupUntil.value).toBeNull();
    handler!({ type: 'event', event: { event: 'cleanup_changed', cleanup_until: 'not a date' } });
    expect(api.cleanupUntil.value).toBeNull();
    wrapper.unmount();
  });

  it('keeps the new pause codes instead of folding them into other', async () => {
    for (const code of ['folder_missing', 'local_files_changed', 'root_older'] as const) {
      mocks.request.mockResolvedValue(status({ paused: true, pause: { id: 'p1', code, restorable: true } }));
      const { wrapper, api } = mountConsumer();
      await flushPromises();
      expect(api.pause.value?.code).toBe(code);
      wrapper.unmount();
      __resetLocalNodeForTests();
    }
  });
});
