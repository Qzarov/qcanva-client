// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TextDocumentView from './TextDocumentView.vue';
import { useWinterTheme } from '../composables/useWinterTheme';
import { useI18n } from '../composables/useI18n';

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'doc-1' }, fullPath: '/docs/doc-1', query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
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
    get: vi.fn().mockResolvedValue({
      document: { id: 'doc-1', title: 'Long Document', revision: 0, visibility: 'private', listedInPublic: false },
      role: 'owner',
    }),
    permissions: vi.fn().mockResolvedValue([]),
    history: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../composables/useTextDocumentSocket', async () => {
  const vue = await vi.importActual<typeof import('vue')>('vue');
  return {
    useTextDocumentSocket: () => ({
      connected: vue.ref(true),
      currentRevision: vue.ref(0),
      pendingUpdatesCount: vue.ref(0),
      connect: () => undefined,
      disconnect: () => undefined,
      sendUpdate: () => undefined,
      sendAwareness: () => undefined,
      onRemoteUpdate: () => undefined,
      onRoomState: () => undefined,
      resync: () => undefined,
      halt: () => undefined,
      onReject: () => undefined,
      onAck: () => undefined,
      setRevision: () => undefined,
      clearPendingUpdates: () => undefined,
    }),
  };
});

vi.mock('../composables/useToast', () => ({ useToast: () => ({ show: vi.fn() }) }));

let wrapper: ReturnType<typeof mount> | null = null;

async function scrollPage(el: HTMLElement, top: number) {
  Object.defineProperty(el, 'scrollTop', { value: top, configurable: true, writable: true });
  el.dispatchEvent(new Event('scroll'));
  await flushPromises();
}

describe('TextDocumentView headroom topbar (#5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('keeps winter decoration outside document content and follows the shared setting', async () => {
    const { winterEnabled } = useWinterTheme();
    const initial = winterEnabled.value;
    wrapper = mount(TextDocumentView, {
      global: { stubs: { RouterLink: true, UnifiedSharePanel: true } },
    });
    await flushPromises();
    try {
      winterEnabled.value = true;
      await flushPromises();
      const background = wrapper.get('.text-doc-page > .document-winter-background');
      expect(background.attributes('aria-hidden')).toBe('true');
      expect(background.classes()).toContain('winter-snowfall');
      expect(wrapper.find('.text-doc-paper .winter-snowfall').exists()).toBe(false);
      await scrollPage(wrapper.get('.text-doc-page').element as HTMLElement, 120);
      expect(wrapper.get('.document-winter-background').element).toBe(background.element);
      winterEnabled.value = false;
      await flushPromises();
      expect(wrapper.find('.document-winter-background').exists()).toBe(false);
    } finally {
      winterEnabled.value = initial;
    }
  });

  it('hides topbar on scroll down (>64, delta >12), reveals on scroll up (delta <-8 or <=24) and top-edge hover', async () => {
    wrapper = mount(TextDocumentView, {
      global: {
        stubs: {
          RouterLink: { template: '<a><slot /></a>' },
          UnifiedSharePanel: { template: '<div data-stub-share />' },
        },
      },
    });
    await flushPromises();

    const pageEl = wrapper.get('.text-doc-page').element as HTMLElement;
    const topbar = wrapper.get('.text-doc-topbar');

    expect(topbar.classes()).not.toContain('is-hidden');

    // Scroll down past threshold -> hides
    await scrollPage(pageEl, 120);
    expect(topbar.classes()).toContain('is-hidden');
    expect(wrapper.get('.text-doc-page').classes()).toContain('is-topbar-hidden');
    expect(wrapper.find('[data-text-doc-headroom-sensor]').exists()).toBe(true);

    // Scroll up by > 8px -> reveals
    await scrollPage(pageEl, 100);
    expect(topbar.classes()).not.toContain('is-hidden');

    // Scroll down again -> hides, then hovering top edge reveals
    await scrollPage(pageEl, 160);
    expect(topbar.classes()).toContain('is-hidden');
    await wrapper.get('[data-text-doc-headroom-sensor]').trigger('mouseenter');
    expect(topbar.classes()).not.toContain('is-hidden');
    await topbar.trigger('mouseleave');

    // Scroll down again, then jump back near top (<= 24) -> reveals
    await scrollPage(pageEl, 220);
    expect(topbar.classes()).toContain('is-hidden');
    await scrollPage(pageEl, 16);
    expect(topbar.classes()).not.toContain('is-hidden');
  });

  it('never hides topbar while Share or History panel is open', async () => {
    wrapper = mount(TextDocumentView, {
      global: {
        stubs: {
          RouterLink: { template: '<a><slot /></a>' },
          UnifiedSharePanel: { template: '<div data-stub-share />' },
        },
      },
    });
    await flushPromises();

    const pageEl = wrapper.get('.text-doc-page').element as HTMLElement;
    const topbar = wrapper.get('.text-doc-topbar');

    // Open Share panel
    await wrapper.get('.text-doc-access-btn').trigger('click');
    await flushPromises();

    // Scrolling down must NOT hide topbar while Share is open
    await scrollPage(pageEl, 180);
    expect(topbar.classes()).not.toContain('is-hidden');

    // Closing Share must NOT suddenly snap topbar hidden either
    await wrapper.get('.text-doc-access-btn').trigger('click');
    await flushPromises();
    expect(topbar.classes()).not.toContain('is-hidden');
  });
});
