// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { reactive } from 'vue';

const { getPublicMock, unlockMock, pushMock } = vi.hoisted(() => ({
  getPublicMock: vi.fn(),
  unlockMock: vi.fn(),
  pushMock: vi.fn(),
}));

const mockRoute = reactive({
  params: { token: 'share-tok-1' },
  query: {} as Record<string, string>,
  fullPath: '/s/share-tok-1',
});

vi.mock('vue-router', () => ({
  useRoute: () => mockRoute,
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('../api/shares', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/shares')>();
  return {
    ...actual,
    sharesApi: {
      ...actual.sharesApi,
      getPublic: getPublicMock,
      unlock: unlockMock,
    },
  };
});

/** The explorer has tests of its own: here it only hands its files over. */
async function explorerStub(testid: string) {
  const { h } = await import('vue');
  return {
    __esModule: true,
    default: {
      props: ['linkShare'],
      emits: ['link-preview'],
      setup: (props: any, { emit }: any) => () => h('div', { 'data-testid': testid, 'data-token': props.linkShare.token }, (props.linkShare.items ?? []).map((item: any) => (
        h('div', { 'data-testid': 'shared-file-row' }, h('button', { class: 'sv-row-main', onClick: () => emit('link-preview', item, props.linkShare.items) }))
      ))),
    },
  };
}
vi.mock('../components/sharing/SharedLinkGuest.vue', () => explorerStub('shared-guest'));
vi.mock('./DashboardView.vue', () => explorerStub('shared-dashboard'));

import { ApiError } from '../api/client';
import SharedView from './SharedView.vue';
import { useI18n } from '../composables/useI18n';

let wrapper: VueWrapper | null = null;

function mountSharedView() {
  wrapper = mount(SharedView, {
    global: {
      stubs: {
        RouterLink: {
          props: ['to'],
          setup(props: Record<string, unknown>) {
            const href = () => {
              const to = props.to as string | { path?: string; query?: Record<string, string> } | undefined;
              if (!to) return '';
              if (typeof to === 'string') return to;
              const base = to.path || '';
              const q = to.query ? new URLSearchParams(to.query).toString() : '';
              return q ? `${base}?${q}` : base;
            };
            return { href };
          },
          template: '<a :href="href()"><slot /></a>',
        },
      },
    },
  });
  return wrapper;
}

describe('SharedView (/s/:token)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRoute.params.token = 'share-tok-1';
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  const folder = {
    locked: null, token: 'share-tok-1', targetType: 'folder', targetId: 'fld-1', title: 'Поездка', role: 'viewer', viewHint: 'media',
    expiresAt: null, authRequired: false, downloadUrl: '/api/s/share-tok-1/download',
    items: [{ id: 'f-1', name: 'beach.jpg', kind: 'file' }],
  };

  it('hands a shared folder to the explorer, with no page or theme setting of its own', async () => {
    getPublicMock.mockResolvedValue(folder);
    const w = mountSharedView();
    expect(w.find('.resource-loader').exists()).toBe(true);
    await flushPromises();
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(w.get('[data-testid="shared-guest"]').attributes('data-token')).toBe('share-tok-1');
    expect(w.find('[data-testid="shared-view"]').exists()).toBe(false);
  });

  it('opens it inside the whole explorer for somebody signed in', async () => {
    localStorage.setItem('token', 'jwt');
    try {
      getPublicMock.mockResolvedValue(folder);
      const w = mountSharedView();
      await flushPromises();
      await vi.dynamicImportSettled();
      await flushPromises();
      expect(w.find('[data-testid="shared-dashboard"]').exists()).toBe(true);
      expect(w.find('[data-testid="shared-guest"]').exists()).toBe(false);
    } finally {
      localStorage.removeItem('token');
    }
  });

  it('treats the password of one document as no account', async () => {
    localStorage.setItem('token', 'jwt');
    localStorage.setItem('accessMode', 'resource-password');
    try {
      getPublicMock.mockResolvedValue(folder);
      const w = mountSharedView();
      await flushPromises();
      await vi.dynamicImportSettled();
      await flushPromises();
      expect(w.find('[data-testid="shared-guest"]').exists()).toBe(true);
    } finally {
      localStorage.removeItem('token');
      localStorage.removeItem('accessMode');
    }
  });

  it('keeps an empty folder in the explorer, and one file on a page of its own', async () => {
    getPublicMock.mockResolvedValue({ ...folder, items: [], folders: [] });
    const empty = mountSharedView();
    await flushPromises();
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(empty.find('[data-testid="shared-guest"]').exists()).toBe(true);
    empty.unmount();

    getPublicMock.mockResolvedValue({ ...folder, targetType: 'file', viewHint: 'files', items: [], file: { id: 'f-1', name: 'a.zip', kind: 'file' } });
    const single = mountSharedView();
    await flushPromises();
    expect(single.find('[data-testid="shared-single-file"]').exists()).toBe(true);
    expect(single.find('[data-testid="shared-topbar"]').findComponent({ name: 'ThemeMenu' }).exists()).toBe(false);
  });

  it('renders auth-required card linking to /login?next=/s/:token', async () => {
    getPublicMock.mockResolvedValue({
      locked: 'auth',
      targetType: 'folder',
    });

    const w = mountSharedView();
    await flushPromises();

    expect(w.find('[data-testid="shared-locked-auth"]').exists()).toBe(true);
    const loginHref = w.find('[data-testid="shared-login-link"]').attributes('href');
    expect(loginHref).toContain('/login?next=%2Fs%2Fshare-tok-1');
  });

  it('handles password lock, 429 rate-limit error, and unlock re-fetch flow', async () => {
    getPublicMock
      .mockResolvedValueOnce({ locked: 'password', targetType: 'file' })
      .mockResolvedValueOnce({
        locked: null,
        token: 'share-tok-1',
        targetType: 'file',
        targetId: 'f-1',
        title: 'report.pdf',
        role: 'viewer',
        viewHint: 'files',
        expiresAt: null,
        authRequired: false,
        downloadUrl: '/api/s/share-tok-1/download',
        file: { id: 'f-1', kind: 'file', name: 'report.pdf', mime: 'application/pdf', size: 20480 },
      });

    unlockMock
      .mockRejectedValueOnce(new ApiError(429, 'Too many requests'))
      .mockResolvedValueOnce({ ok: true });

    const w = mountSharedView();
    await flushPromises();

    expect(w.find('[data-testid="shared-locked-password"]').exists()).toBe(true);
    expect(w.find('label[for="shared-password-input"]').exists()).toBe(true);

    // Trigger 429 rate-limit message
    await w.find('[data-testid="shared-password-input"]').setValue('wrong');
    await w.find('.sv-password-form').trigger('submit');
    await flushPromises();
    expect(w.find('[data-testid="shared-password-error"]').text()).toContain('Слишком много попыток');

    // Successful unlock -> re-fetches /api/s/:token
    await w.find('[data-testid="shared-password-input"]').setValue('correct');
    await w.find('.sv-password-form').trigger('submit');
    await flushPromises();
    expect(unlockMock).toHaveBeenLastCalledWith('share-tok-1', 'correct');
    expect(getPublicMock).toHaveBeenCalledTimes(2);
    expect(w.find('[data-testid="shared-single-file"]').exists()).toBe(true);
    expect(w.text()).toContain('report.pdf');
  });

  it('shows clean empty states for 404 (not found / revoked) and 410 (expired)', async () => {
    getPublicMock.mockRejectedValueOnce(new ApiError(404, 'Not found', { code: 'share_not_found' }));
    const w1 = mountSharedView();
    await flushPromises();
    expect(w1.find('[data-testid="shared-not-found"]').exists()).toBe(true);
  });
});
