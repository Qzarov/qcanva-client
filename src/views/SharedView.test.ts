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

import { ApiError } from '../api/client';
import SharedView from './SharedView.vue';
import { useI18n } from '../composables/useI18n';

let wrapper: VueWrapper | null = null;

function mountSharedView() {
  wrapper = mount(SharedView, {
    global: {
      stubs: {
        ThemeMenu: true,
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

  it('opens media gallery for a guest without auth, supports click-to-play lightbox (no autoplay), and switches to files', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-tok-1',
      targetType: 'space',
      targetId: 'sp-1',
      title: 'Поездка в Сочи',
      role: 'viewer',
      viewHint: 'media',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-tok-1/download',
      items: [
        { id: 'f-1', name: 'beach.bin', mediaKind: 'image', isMedia: true, size: 120000, previewUrl: '/api/s/share-tok-1/file/f-1?size=preview' },
        { id: 'f-2', name: 'clip.bin', mediaKind: 'video', isMedia: true, size: 4200000, previewUrl: '/api/s/share-tok-1/file/f-2?size=thumbnail', streamUrl: '/api/s/share-tok-1/file/f-2?size=video' },
      ],
    });

    const w = mountSharedView();
    expect(w.find('.resource-loader').exists()).toBe(true);
    await flushPromises();
    expect(w.find('.resource-loader').exists()).toBe(false);

    expect(getPublicMock).toHaveBeenCalledWith('share-tok-1', { subFolderId: undefined, subPath: undefined });
    expect(w.find('[data-testid="shared-media-grid"]').exists()).toBe(true);
    expect(w.findAll('[data-testid="shared-media-item"]')).toHaveLength(2);
    expect(w.find('[data-testid="shared-download-btn"]').attributes('href')).toContain('/s/share-tok-1/download');

    // Click video tile -> opens lightbox with click-to-play video (no autoplay!) and localized Russian Next aria-label
    await w.findAll('[data-testid="shared-media-item"]')[1]!.trigger('click');
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(true);
    expect(w.find('.sv-lightbox-next').attributes('aria-label')).toBe('Следующий');
    const videoEl = w.find('video');
    expect(videoEl.exists()).toBe(true);
    expect(videoEl.attributes('autoplay')).toBeUndefined();
    expect(videoEl.attributes('controls')).toBeDefined();

    // Close lightbox and switch to Files list
    await w.find('[data-testid="shared-lightbox-close"]').trigger('click');
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
    await w.find('[data-testid="shared-toggle-files"]').trigger('click');
    expect(w.find('[data-testid="shared-files-view"]').exists()).toBe(true);
    expect(w.findAll('[data-testid="shared-file-row"]')).toHaveLength(2);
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
    w1.unmount();
    wrapper = null;

    getPublicMock.mockRejectedValueOnce(new ApiError(410, 'Expired', { code: 'share_expired' }));
    const w2 = mountSharedView();
    await flushPromises();
    expect(w2.find('[data-testid="shared-expired"]').exists()).toBe(true);
  });

  it('renders resource card with ?st=<token> link and navigates folder breadcrumbs', async () => {
    getPublicMock.mockResolvedValueOnce({
      locked: null,
      token: 'share-tok-1',
      targetType: 'canvas',
      targetId: 'cv-42',
      title: 'Карта проекта',
      role: 'viewer',
      viewHint: 'resource',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '',
      resource: { id: 'cv-42', type: 'canvas', title: 'Карта проекта' },
    });

    const w1 = mountSharedView();
    await flushPromises();
    expect(w1.find('[data-testid="shared-resource-card"]').exists()).toBe(true);
    expect(w1.find('[data-testid="shared-open-resource-link"]').attributes('href')).toBe('/canvas/cv-42?st=share-tok-1');
    w1.unmount();
    wrapper = null;

    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-tok-1',
      targetType: 'folder',
      targetId: 'fld-root',
      title: 'Документы',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-tok-1/download',
      breadcrumbs: [{ id: null, name: 'Документы' }],
      folders: [{ id: 'fld-sub', kind: 'folder', name: 'Договоры' }],
      items: [{ id: 'h-1', kind: 'html-document', name: 'Отчёт', openPath: '/html/h-1?st=share-tok-1' }],
    });

    const w2 = mountSharedView();
    await flushPromises();
    expect(w2.find('[data-testid="shared-breadcrumbs"]').attributes('aria-label')).toBe('Навигация по папкам');
    expect(w2.find('[data-testid="shared-file-row"] a.sv-row-action').attributes('href')).toBe('/edit/html/h-1?st=share-tok-1');
    await w2.find('[data-testid="shared-folder-row"]').trigger('click');
    await flushPromises();
    expect(getPublicMock).toHaveBeenLastCalledWith('share-tok-1', { subFolderId: 'fld-sub', subPath: undefined });
  });

  it('routes wishlist items inside a shared folder to /templates/:id?st=...', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-tok-1',
      targetType: 'folder',
      targetId: 'fld-wl',
      title: 'Праздники',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-tok-1/download',
      breadcrumbs: [{ id: null, name: 'Праздники' }],
      folders: [],
      items: [
        { id: 'wl-9', name: 'День рождения', kind: 'wishlist' },
      ],
    });

    const w = mountSharedView();
    await flushPromises();
    expect(w.find('[data-testid="shared-file-row"] a.sv-row-action').attributes('href')).toBe('/templates/wl-9?st=share-tok-1');
  });
});
