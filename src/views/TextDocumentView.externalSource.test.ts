// @vitest-environment jsdom
//
// The owner's notice about a problem with the Yandex Disk .md a document is
// bound to (`document.externalSource`).

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TextDocumentView from './TextDocumentView.vue';
import { useI18n } from '../composables/useI18n';

const mocks = vi.hoisted(() => ({
  push: vi.fn().mockResolvedValue(undefined),
  replace: vi.fn().mockResolvedValue(undefined),
  showToast: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'doc-1' }, fullPath: '/docs/doc-1', query: {} }),
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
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
  uploadImage: vi.fn(),
  textDocuments: {
    get: mocks.get,
    update: mocks.update,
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
    sendAwareness: vi.fn(),
    onRemoteUpdate: vi.fn(),
    onRoomState: vi.fn(),
    resync: vi.fn(),
    halt: vi.fn(),
    onReject: vi.fn(),
    onAck: vi.fn(),
    setRevision: vi.fn(),
    clearPendingUpdates: vi.fn(),
  }),
}));

vi.mock('../composables/useToast', () => ({ useToast: () => ({ show: mocks.showToast }) }));

function docPayload(overrides: Record<string, unknown> = {}) {
  return {
    document: {
      id: 'doc-1',
      title: 'Original Title',
      revision: 0,
      visibility: 'private',
      listedInPublic: true,
      slug: null,
      ...overrides,
    },
    role: 'owner',
  };
}

const source = (status: string) => ({
  externalSource: { kind: 'yandex', path: '/Notes/Plan.md', status, lastError: null },
});

async function mountDoc(): Promise<any> {
  const wrapper = mount(TextDocumentView, {
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  });
  await flushPromises();
  return wrapper;
}
const NOTICE = '[data-external-source-notice]';

beforeEach(() => {
  useI18n().setLocale('en');
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the notice about a bound Yandex Disk file', () => {
  it.each([
    ['missing', 'not found on Yandex Disk'],
    ['disconnected', 'Yandex Disk is disconnected'],
    ['error', 'Could not write to Yandex Disk'],
  ])('tells the owner about the "%s" state above the page', async (status, text) => {
    mocks.get.mockResolvedValue(docPayload(source(status)));
    const wrapper = await mountDoc();
    expect(wrapper.get(`.text-doc-editor-shell > ${NOTICE}`).text()).toContain(text);
    wrapper.unmount();
  });

  it.each([['ok'], ['pending']])('says nothing in the "%s" state', async (status) => {
    mocks.get.mockResolvedValue(docPayload(source(status)));
    const wrapper = await mountDoc();
    expect(wrapper.find(NOTICE).exists()).toBe(false);
    wrapper.unmount();
  });

  it('says nothing for an ordinary document and does not ask again', async () => {
    vi.useFakeTimers();
    mocks.get.mockResolvedValue(docPayload());
    const wrapper = await mountDoc();
    expect(wrapper.find(NOTICE).exists()).toBe(false);
    const calls = mocks.get.mock.calls.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(mocks.get).toHaveBeenCalledTimes(calls);
    wrapper.unmount();
  });

  it('asks once more and goes away when the hub has recovered the file', async () => {
    vi.useFakeTimers();
    mocks.get.mockResolvedValueOnce(docPayload(source('disconnected'))).mockResolvedValue(docPayload(source('ok')));
    const wrapper = await mountDoc();
    expect(wrapper.find(NOTICE).exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(8_000);
    await flushPromises();
    expect(wrapper.find(NOTICE).exists()).toBe(false);
    expect(mocks.get).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it('does not ask again after the page is closed', async () => {
    vi.useFakeTimers();
    mocks.get.mockResolvedValue(docPayload(source('missing')));
    const wrapper = await mountDoc();
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(mocks.get).toHaveBeenCalledTimes(1);
  });
});
