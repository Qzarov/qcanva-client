// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

const {
  ensureYandexRefMock,
  getStateMock,
  upsertLinkMock,
  reissueLinkMock,
  revokeLinkMock,
  publishYandexNativeMock,
  unpublishYandexNativeMock,
  addGrantMock,
  updateGrantMock,
  removeGrantMock,
  spacesUpdateMock,
} = vi.hoisted(() => ({
  ensureYandexRefMock: vi.fn(),
  getStateMock: vi.fn(),
  upsertLinkMock: vi.fn(),
  reissueLinkMock: vi.fn(),
  revokeLinkMock: vi.fn(),
  publishYandexNativeMock: vi.fn(),
  unpublishYandexNativeMock: vi.fn(),
  addGrantMock: vi.fn(),
  updateGrantMock: vi.fn(),
  removeGrantMock: vi.fn(),
  spacesUpdateMock: vi.fn(),
}));

vi.mock('../api/shares', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/shares')>();
  return {
    ...actual,
    sharesApi: {
      ...actual.sharesApi,
      ensureYandexRef: ensureYandexRefMock,
      getState: getStateMock,
      upsertLink: upsertLinkMock,
      reissueLink: reissueLinkMock,
      revokeLink: revokeLinkMock,
      publishYandexNative: publishYandexNativeMock,
      unpublishYandexNative: unpublishYandexNativeMock,
      addGrant: addGrantMock,
      updateGrant: updateGrantMock,
      removeGrant: removeGrantMock,
    },
  };
});

vi.mock('../api/spaces', () => ({
  spacesApi: {
    update: spacesUpdateMock,
  },
}));

vi.mock('../composables/useContacts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../composables/useContacts')>();
  return {
    ...actual,
    useContacts: () => ({
      contacts: { value: [] },
      suggestions: { value: [] },
      ensureLoaded: vi.fn(),
    }),
  };
});

import UnifiedSharePanel from './UnifiedSharePanel.vue';
import type { ShareStateDto } from '../api/shares';
import { useI18n } from '../composables/useI18n';

let wrapper: VueWrapper | null = null;

function makeLink(overrides: Partial<NonNullable<ShareStateDto['link']>> = {}): NonNullable<ShareStateDto['link']> {
  return {
    id: 'link-1',
    token: 'tok-abc123',
    url: '/s/tok-abc123',
    slug: null,
    slugPrefix: '/canvas/',
    targetType: 'canvas',
    targetId: 'target-1',
    authRequired: false,
    role: 'viewer',
    passwordEnabled: false,
    expiresAt: null,
    listedInPublic: false,
    publicHidden: false,
    label: null,
    createdAt: '2026-12-04T10:00:00.000Z',
    ...overrides,
  };
}

function mountPanel(props: Record<string, unknown>) {
  wrapper = mount(UnifiedSharePanel, {
    props: {
      open: true,
      targetType: 'canvas',
      targetId: 'target-1',
      title: 'Demo',
      ...props,
    },
    global: {
      stubs: {
        Teleport: true,
      },
    },
    attachTo: document.body,
  });
  return wrapper;
}

describe('UnifiedSharePanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('shows full resource controls for canvas (role, public listing, collapsed custom slug, expiry, password, reissue, independent grants)', async () => {
    const state: ShareStateDto = {
      targetType: 'canvas',
      targetId: 'cv-1',
      title: 'Архитектура Q Space',
      link: makeLink({ targetType: 'canvas', targetId: 'cv-1', slugPrefix: '/canvas/' }),
      grants: [
        { id: 'g-1', userId: 'u-2', email: 'anna@example.com', name: 'Анна', role: 'viewer' },
      ],
      capabilities: {
        canEditLink: true,
        canListInPublic: true,
        canCustomSlug: true,
        canNativeYandex: false,
        canSaveAsAlbum: false,
        grantRoles: ['viewer', 'editor'],
      },
    };
    getStateMock.mockResolvedValue(state);
    upsertLinkMock.mockImplementation(async (body) => ({ ...state.link!, ...body, passwordEnabled: Boolean(body.password) }));
    reissueLinkMock.mockResolvedValue(makeLink({ id: 'link-2', token: 'tok-reissued', url: '/s/tok-reissued' }));
    addGrantMock.mockResolvedValue({ id: 'g-2', userId: 'u-3', email: 'ivan@example.com', name: null, role: 'editor' });

    const w = mountPanel({ targetType: 'canvas', targetId: 'cv-1', title: 'Архитектура Q Space' });
    await flushPromises();

    expect(w.find('[data-testid="unified-share-panel"]').exists()).toBe(true);
    expect(w.find('[data-testid="usp-link-role-select"]').exists()).toBe(true);
    expect(w.find('[data-testid="usp-public-listing"]').exists()).toBe(true);
    expect(w.find('[data-testid="usp-custom-slug-section"]').exists()).toBe(true);
    // Custom slug collapsed by default
    expect(w.find('[data-testid="usp-slug-body"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-yandex-native-card"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-save-album-footer"]').exists()).toBe(false);

    // Expand custom slug & save
    await w.find('[data-testid="usp-slug-toggle"]').trigger('click');
    expect(w.find('[data-testid="usp-slug-body"]').exists()).toBe(true);
    await w.find('[data-testid="usp-slug-input"]').setValue('q-arch');
    await w.find('[data-testid="usp-slug-save-btn"]').trigger('click');
    await flushPromises();
    expect(upsertLinkMock).toHaveBeenCalledWith(expect.objectContaining({ targetType: 'canvas', targetId: 'cv-1', slug: 'q-arch' }));

    // Expiry selector
    await w.find('[data-testid="usp-expiry-select"]').setValue('7d');
    await flushPromises();
    expect(upsertLinkMock).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: expect.any(String) }));

    // Password toggle + save
    await w.find('[data-testid="usp-password-toggle"]').setValue(true);
    await w.find('[data-testid="usp-password-input"]').setValue('secret123');
    await w.find('[data-testid="usp-password-save-btn"]').trigger('click');
    await flushPromises();
    expect(upsertLinkMock).toHaveBeenCalledWith(expect.objectContaining({ password: 'secret123' }));

    // Reissue with inline confirmation
    await w.find('[data-testid="usp-reissue-btn"]').trigger('click');
    expect(w.find('[data-testid="usp-reissue-confirm"]').exists()).toBe(true);
    await w.find('[data-testid="usp-reissue-confirm-btn"]').trigger('click');
    await flushPromises();
    expect(reissueLinkMock).toHaveBeenCalledWith('link-1');
    expect(w.find('[data-testid="usp-copy-link-btn"]').text()).toContain('/s/tok-reissued');

    // Invite by email
    await w.find('#usp-grant-email').setValue('ivan@example.com');
    await w.find('[data-testid="usp-grant-role"]').setValue('editor');
    await w.find('.usp-grant-form').trigger('submit');
    await flushPromises();
    expect(addGrantMock).toHaveBeenCalledWith(expect.objectContaining({
      targetType: 'canvas',
      targetId: 'cv-1',
      email: 'ivan@example.com',
      role: 'editor',
    }));
  });

  it('hides public listing, edit link role, and custom slug for file and folder', async () => {
    for (const targetType of ['file', 'folder'] as const) {
      getStateMock.mockResolvedValue({
        targetType,
        targetId: `${targetType}-1`,
        title: `My ${targetType}`,
        link: makeLink({ targetType, targetId: `${targetType}-1`, slugPrefix: null }),
        grants: [],
        capabilities: {
          canEditLink: false,
          canListInPublic: false,
          canCustomSlug: false,
          canNativeYandex: false,
          canSaveAsAlbum: false,
          grantRoles: ['viewer', 'editor'],
        },
      } satisfies ShareStateDto);

      const w = mountPanel({ targetType, targetId: `${targetType}-1` });
      await flushPromises();

      expect(w.find('[data-testid="usp-public-listing"]').exists()).toBe(false);
      expect(w.find('[data-testid="usp-link-role-select"]').exists()).toBe(false);
      expect(w.find('[data-testid="usp-custom-slug-section"]').exists()).toBe(false);
      expect(w.find('[data-testid="usp-expiry-select"]').exists()).toBe(true);
      expect(w.find('[data-testid="usp-grants-section"]').exists()).toBe(true);

      w.unmount();
      wrapper = null;
    }
  });

  it('renders dual yadi.sk + unpublish + Q Space notice for yandex_ref without public listing or link edit role', async () => {
    ensureYandexRefMock.mockResolvedValue({
      id: 'yref-1',
      yandexPath: '/Photos/Sochi.jpg',
      isDir: false,
      nativePubUrl: 'https://yadi.sk/i/demo123',
    });
    getStateMock.mockResolvedValue({
      targetType: 'yandex_ref',
      targetId: 'yref-1',
      title: 'Sochi.jpg',
      yandexPath: '/Photos/Sochi.jpg',
      isDir: false,
      nativePubUrl: 'https://yadi.sk/i/demo123',
      link: null,
      grants: [],
      capabilities: {
        canEditLink: false,
        canListInPublic: false,
        canCustomSlug: false,
        canNativeYandex: true,
        canSaveAsAlbum: false,
        grantRoles: ['viewer'],
      },
    } satisfies ShareStateDto);
    unpublishYandexNativeMock.mockResolvedValue({
      refId: 'yref-1',
      yandexPath: '/Photos/Sochi.jpg',
      nativePubUrl: null,
    });
    publishYandexNativeMock.mockResolvedValue({
      refId: 'yref-1',
      yandexPath: '/Photos/Sochi.jpg',
      nativePubUrl: 'https://yadi.sk/i/repub456',
    });

    const w = mountPanel({
      targetType: 'yandex_ref',
      targetId: '',
      path: '/Photos/Sochi.jpg',
      isDir: false,
      title: 'Sochi.jpg',
    });
    await flushPromises();

    expect(ensureYandexRefMock).toHaveBeenCalledWith('/Photos/Sochi.jpg', false);
    expect(w.find('[data-testid="usp-yandex-native-card"]').exists()).toBe(true);
    expect(w.find('[data-testid="usp-yandex-native-status"]').text()).toContain('Открыто на Яндекс.Диске');
    expect(w.find('[data-testid="usp-yandex-copy-btn"]').text()).toContain('https://yadi.sk/i/demo123');
    expect(w.find('[data-testid="usp-yandex-qspace-notice"]').text()).toContain('аккаунта Яндекс.Диска');
    expect(w.find('[data-testid="usp-public-listing"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-link-role-select"]').exists()).toBe(false);

    // Unpublish on Yandex Disk
    await w.find('[data-testid="usp-yandex-unpublish-btn"]').trigger('click');
    await flushPromises();
    expect(unpublishYandexNativeMock).toHaveBeenCalledWith('/Photos/Sochi.jpg');
    expect(w.find('[data-testid="usp-yandex-publish-btn"]').exists()).toBe(true);

    // Re-publish on Yandex Disk
    await w.find('[data-testid="usp-yandex-publish-btn"]').trigger('click');
    await flushPromises();
    expect(publishYandexNativeMock).toHaveBeenCalledWith('/Photos/Sochi.jpg', false);
    expect(w.find('[data-testid="usp-yandex-copy-btn"]').text()).toContain('https://yadi.sk/i/repub456');
  });

  it('converts share_bundle to album via «Сохранить как альбом» and hides public listing', async () => {
    getStateMock.mockResolvedValue({
      targetType: 'space',
      targetId: 'sp-bundle-1',
      title: 'Общие фото (4 дек.)',
      spaceKind: 'share_bundle',
      link: makeLink({ targetType: 'space', targetId: 'sp-bundle-1', slugPrefix: null }),
      grants: [],
      capabilities: {
        canEditLink: false,
        canListInPublic: false,
        canCustomSlug: false,
        canNativeYandex: false,
        canSaveAsAlbum: true,
        grantRoles: ['viewer', 'editor'],
      },
    } satisfies ShareStateDto);
    spacesUpdateMock.mockResolvedValue({
      id: 'sp-bundle-1',
      name: 'Поездка в Сочи',
      kind: 'album',
      role: 'owner',
      owner: { id: 'u-1', name: 'Me', email: 'me@example.com' },
      members: [],
      sources: [],
      createdAt: '',
      updatedAt: '',
    });

    const w = mountPanel({ targetType: 'space', targetId: 'sp-bundle-1', title: 'Общие фото (4 дек.)' });
    await flushPromises();

    expect(w.find('[data-testid="usp-public-listing"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-save-as-album-btn"]').exists()).toBe(true);

    await w.find('[data-testid="usp-save-as-album-btn"]').trigger('click');
    await w.find('[data-testid="usp-album-name-input"]').setValue('Поездка в Сочи');
    await w.find('[data-testid="usp-save-album-form"]').trigger('submit');
    await flushPromises();

    expect(spacesUpdateMock).toHaveBeenCalledWith('sp-bundle-1', { kind: 'album', name: 'Поездка в Сочи' });
    expect(w.emitted('saved-as-album')?.[0]?.[0]).toMatchObject({ id: 'sp-bundle-1', kind: 'album', name: 'Поездка в Сочи' });
    expect(w.find('[data-testid="usp-save-album-footer"]').exists()).toBe(false);
  });

  it('keeps email grants independent when link is revoked and reports close summary on Escape', async () => {
    getStateMock.mockResolvedValue({
      targetType: 'space',
      targetId: 'sp-alb-1',
      title: 'Семья',
      spaceKind: 'album',
      link: makeLink({ id: 'link-9', targetType: 'space', targetId: 'sp-alb-1' }),
      grants: [{ id: 'g-1', userId: 'u-2', email: 'mom@example.com', name: 'Мама', role: 'viewer' }],
      capabilities: {
        canEditLink: true,
        canListInPublic: false,
        canCustomSlug: false,
        canNativeYandex: false,
        canSaveAsAlbum: false,
        grantRoles: ['viewer', 'editor'],
      },
    } satisfies ShareStateDto);
    revokeLinkMock.mockResolvedValue({ ok: true });

    const w = mountPanel({ targetType: 'space', targetId: 'sp-alb-1', title: 'Семья', autoSyncBadge: true });
    await flushPromises();

    expect(w.find('[data-testid="usp-auto-sync-badge"]').exists()).toBe(true);
    // Switch link mode to "Invited by email only" -> revokes link, grants remain intact
    await w.find('[data-testid="usp-mode-off"] input').trigger('change');
    await flushPromises();
    expect(revokeLinkMock).toHaveBeenCalledWith('link-9');
    expect(w.find('[data-testid="usp-grants-list"]').text()).toContain('Мама');

    // Escape closes and reports { hasLink: false, grantCount: 1 }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    const closePayload = w.emitted('close')?.[0]?.[0];
    expect(closePayload).toEqual({
      hasLink: false,
      grantCount: 1,
      convertedToAlbum: false,
      targetId: 'sp-alb-1',
    });
  });

  it('renders readable select dropdowns for role, expiry, and grants with explicit option styling (#12)', async () => {
    getStateMock.mockResolvedValue({
      targetType: 'canvas',
      targetId: 'cv-2',
      title: 'Select Test',
      link: makeLink({ targetType: 'canvas', targetId: 'cv-2' }),
      grants: [{ id: 'g-1', userId: 'u-2', email: 'anna@example.com', name: 'Анна', role: 'viewer' }],
      capabilities: {
        canEditLink: true,
        canListInPublic: false,
        canCustomSlug: false,
        canNativeYandex: false,
        canSaveAsAlbum: false,
        grantRoles: ['viewer', 'editor'],
      },
    } satisfies ShareStateDto);

    const w = mountPanel({ targetType: 'canvas', targetId: 'cv-2', title: 'Select Test' });
    await flushPromises();

    const selects = w.findAll('select.usp-select');
    expect(selects.length).toBeGreaterThanOrEqual(3);
    for (const sel of selects) {
      expect(sel.findAll('option').length).toBeGreaterThanOrEqual(2);
    }
  });
});
