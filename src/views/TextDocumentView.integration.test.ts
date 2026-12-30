// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TextDocumentView from './TextDocumentView.vue';

const push = vi.fn();
const replace = vi.fn();
const presence = vi.hoisted(() => ({
  sendAwareness: vi.fn(),
  onAwareness: vi.fn(),
  onRoomState: vi.fn(),
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'doc-1' }, fullPath: '/docs/doc-1' }),
  useRouter: () => ({ push, replace }),
}));

vi.mock('../api/client', () => ({
  accessRequests: { create: vi.fn() },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message = 'API error') {
      super(message);
      this.status = status;
    }
  },
  auth: { resourcePasswordLogin: vi.fn() },
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'owner@example.com' })),
  isAuthenticated: vi.fn(() => true),
  setToken: vi.fn(),
  textDocuments: {
    get: vi.fn().mockResolvedValue({
      document: {
        id: 'doc-1',
        title: 'Editable doc',
        revision: 0,
        visibility: 'private',
        listedInPublic: true,
      },
      role: 'owner',
    }),
    permissions: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../composables/useTextDocumentSocket', () => ({
  useTextDocumentSocket: () => ({
    connected: { value: true },
    currentRevision: { value: 0 },
    pendingUpdatesCount: { value: 0 },
    connect: vi.fn(),
    disconnect: vi.fn(),
    sendUpdate: vi.fn(),
    ...presence,
    onRemoteUpdate: vi.fn(),
    resync: vi.fn(),
    halt: vi.fn(),
    onReject: vi.fn(),
    onAck: vi.fn(),
    setRevision: vi.fn(),
    clearPendingUpdates: vi.fn(),
  }),
}));

vi.mock('../composables/useToast', () => ({
  useToast: () => ({ show: vi.fn() }),
}));

describe('TextDocumentView real editor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it.each([undefined, '0', '1'])('enables relative presence only for the explicit flag (%s)', async flag => {
    vi.stubEnv('VITE_DOCUMENT_CURSORS_ENABLED', flag);
    const wrapper = mount(TextDocumentView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
      attachTo: document.body,
    });
    try {
      await flushPromises();
      presence.onRoomState.mock.lastCall![0]({ documentId: 'doc-1', revision: 0 });
      if (flag === '1') {
        expect(presence.onAwareness).toHaveBeenCalledOnce();
        expect(presence.sendAwareness).toHaveBeenCalledWith(expect.objectContaining({
          v: 1, documentId: 'doc-1', request: true, cursor: null,
        }));
      } else {
        expect(presence.onAwareness).not.toHaveBeenCalled();
        expect(presence.sendAwareness).not.toHaveBeenCalled();
      }
    } finally {
      wrapper.unmount();
    }
  });

  it('renders a real editable ProseMirror surface for owners', async () => {
    const wrapper = mount(TextDocumentView, {
      global: {
        stubs: {
          RouterLink: { template: '<a><slot /></a>' },
        },
      },
      attachTo: document.body,
    });
    await flushPromises();
    await wrapper.vm.$nextTick();

    const pm = wrapper.find('.ProseMirror');
    expect(pm.exists()).toBe(true);
    expect(pm.attributes('contenteditable')).toBe('true');
    wrapper.unmount();
  });
});
