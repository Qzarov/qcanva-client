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

vi.mock('../api/public-origin', () => ({
  getPublicOrigin: () => 'https://q.test',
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
import { currentAppDialog } from '../composables/appDialog';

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
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('renders two independent sections with a single centered Copy-Link hub and NO authRequired radio group', async () => {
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
    // Removed legacy radio group and authRequired option
    expect(w.find('[role="radiogroup"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-mode-auth"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-mode-off"]').exists()).toBe(false);
    expect(w.text()).not.toContain('Только для вошедших');

    // Tactile switch in left section & aligned section titles
    const sw = w.get('[data-testid="usp-public-switch"]');
    expect(sw.attributes('role')).toBe('switch');
    expect(sw.attributes('aria-checked')).toBe('true');
    expect(w.get('[data-testid="usp-link-section"] .usp-section-title').text()).toBe('Публичный доступ');
    expect(w.get('[data-testid="usp-grants-section"] .usp-section-title').text()).toBe('Прямой доступ');

    // Exactly ONE Q Space copy-link button, inside the centered hub
    expect(w.findAll('[data-testid="usp-copy-link-btn"]')).toHaveLength(1);
    expect(w.find('[data-testid="usp-link-section"] [data-testid="usp-copy-link-btn"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-copy-hub"] [data-testid="usp-copy-link-btn"]').exists()).toBe(true);
    expect(w.get('[data-testid="usp-copy-status-pill"]').text()).toContain('Публичная ссылка');

    // Clicking copy hub copies public link
    await w.get('[data-testid="usp-copy-link-btn"]').trigger('click');
    expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('/s/tok-abc123'));

    // Resource controls present & custom slug collapsed by default
    expect(w.find('[data-testid="usp-link-role-select"]').exists()).toBe(true);
    expect(w.find('[data-testid="usp-public-listing"]').exists()).toBe(true);
    expect(w.find('[data-testid="usp-custom-slug-section"]').exists()).toBe(true);
    expect(w.find('[data-testid="usp-slug-body"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-yandex-native-card"]').exists()).toBe(false);
    expect(w.find('[data-testid="usp-save-album-footer"]').exists()).toBe(false);

    // Expand custom slug & save
    await w.find('[data-testid="usp-slug-toggle"]').trigger('click');
    expect(w.find('[data-testid="usp-slug-body"]').exists()).toBe(true);
    await w.find('[data-testid="usp-slug-input"]').setValue('q-arch');
    await w.find('[data-testid="usp-slug-save-btn"]').trigger('click');
    await flushPromises();
    expect(upsertLinkMock).toHaveBeenCalledWith(
      expect.objectContaining({ targetType: 'canvas', targetId: 'cv-1', slug: 'q-arch', authRequired: false }),
    );

    // Expiry selector
    await w.find('[data-testid="usp-expiry-select"]').setValue('7d');
    await flushPromises();
    expect(upsertLinkMock).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: expect.any(String), authRequired: false }),
    );

    // Password toggle + save
    await w.find('[data-testid="usp-password-toggle"]').setValue(true);
    await w.find('[data-testid="usp-password-input"]').setValue('secret123');
    await w.find('[data-testid="usp-password-save-btn"]').trigger('click');
    await flushPromises();
    expect(upsertLinkMock).toHaveBeenCalledWith(expect.objectContaining({ password: 'secret123', authRequired: false }));

    // Reissue with inline confirmation
    await w.find('[data-testid="usp-reissue-btn"]').trigger('click');
    expect(w.find('[data-testid="usp-reissue-confirm"]').exists()).toBe(true);
    await w.find('[data-testid="usp-reissue-confirm-btn"]').trigger('click');
    await flushPromises();
    expect(reissueLinkMock).toHaveBeenCalledWith('link-1');
    expect(w.get('[data-testid="usp-copy-link-btn"]').attributes('title')).toContain('/s/tok-reissued');
    expect(w.get('[data-testid="usp-copy-link-btn"]').text()).toContain('/s/tok-reissued');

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

  it('copies private direct resource URL when public link is OFF and toggles public link ON with authRequired: false', async () => {
    getStateMock.mockResolvedValue({
      targetType: 'text-document',
      targetId: 'doc-42',
      title: 'План Q3',
      link: null,
      grants: [{ id: 'g-1', userId: 'u-2', email: 'colleague@example.com', name: 'Олег', role: 'editor' }],
      capabilities: {
        canEditLink: true,
        canListInPublic: true,
        canCustomSlug: true,
        canNativeYandex: false,
        canSaveAsAlbum: false,
        grantRoles: ['viewer', 'editor'],
      },
    } satisfies ShareStateDto);
    upsertLinkMock.mockResolvedValue(
      makeLink({ id: 'link-new', token: 'tok-pub', url: '/s/tok-pub', targetType: 'text-document', targetId: 'doc-42' }),
    );

    const w = mountPanel({ targetType: 'text-document', targetId: 'doc-42', title: 'План Q3' });
    await flushPromises();

    // Switch is OFF, calm private state shown, copy hub copies direct private URL
    const sw = w.get('[data-testid="usp-public-switch"]');
    expect(sw.attributes('aria-checked')).toBe('false');
    expect(w.find('[data-testid="usp-public-off-state"]').exists()).toBe(true);
    expect(w.get('[data-testid="usp-copy-status-pill"]').text()).toContain('Адрес объекта');

    await w.get('[data-testid="usp-copy-link-btn"]').trigger('click');
    expect(writeTextMock).toHaveBeenCalledWith('https://q.test/docs/doc-42');

    // Toggle switch ON -> calls upsertLink with authRequired: false, hub switches to Public link
    await sw.setValue(true);
    await flushPromises();
    expect(upsertLinkMock).toHaveBeenCalledWith({
      targetType: 'text-document',
      targetId: 'doc-42',
      authRequired: false,
    });
    expect(w.get('[data-testid="usp-copy-status-pill"]').text()).toContain('Публичная ссылка');

    await w.get('[data-testid="usp-copy-link-btn"]').trigger('click');
    expect(writeTextMock).toHaveBeenLastCalledWith(expect.stringContaining('/s/tok-pub'));
  });

  it('keeps the sign-in requirement and targets the same link when editing its role', async () => {
    const legacyLink = makeLink({ targetType: 'canvas', targetId: 'cv-legacy', authRequired: true, role: 'viewer' });
    getStateMock.mockResolvedValue({
      targetType: 'canvas',
      targetId: 'cv-legacy',
      title: 'Legacy',
      link: legacyLink,
      grants: [],
      capabilities: {
        canEditLink: true,
        canListInPublic: true,
        canCustomSlug: false,
        canNativeYandex: false,
        canSaveAsAlbum: false,
        grantRoles: ['viewer', 'editor'],
      },
    } satisfies ShareStateDto);
    upsertLinkMock.mockResolvedValue({ ...legacyLink, role: 'editor' });

    const w = mountPanel({ targetType: 'canvas', targetId: 'cv-legacy', title: 'Legacy' });
    await flushPromises();

    expect(w.get('[data-testid="usp-public-switch"]').attributes('aria-checked')).toBe('true');
    expect(w.get('[data-testid="usp-copy-status-pill"]').text()).toContain('После входа');
    await w.get('[data-testid="usp-link-role-select"]').setValue('editor');
    await flushPromises();
    expect(upsertLinkMock).toHaveBeenCalledWith(expect.objectContaining({
      targetType: 'canvas',
      targetId: 'cv-legacy',
      expectedLinkId: legacyLink.id,
      authRequired: true,
      role: 'editor',
    }));
  });

  it('hides public listing, edit link role, and custom slug for file and folder and copies direct URL when link is off', async () => {
    for (const targetType of ['file', 'folder'] as const) {
      getStateMock.mockResolvedValue({
        targetType,
        targetId: `${targetType}-1`,
        title: `My ${targetType}`,
        link: null,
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
      expect(w.find('[data-testid="usp-grants-section"]').exists()).toBe(true);

      await w.get('[data-testid="usp-copy-link-btn"]').trigger('click');
      expect(writeTextMock).toHaveBeenLastCalledWith(`https://q.test/dashboard?${targetType}=${targetType}-1`);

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

  it('converts share_bundle to album via «Сохранить как Space» and hides public listing', async () => {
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

  describe('a regular Space', () => {
    const spaceState = {
      targetType: 'space',
      targetId: 'sp-1',
      title: 'Семья',
      spaceKind: 'album',
      link: null,
      grants: [{ id: 'g-1', userId: 'u-2', email: 'anna@example.com', name: 'Анна', role: 'viewer' }],
      capabilities: {
        canEditLink: false,
        canPublicLink: false,
        canListInPublic: false,
        canCustomSlug: false,
        canNativeYandex: false,
        canSaveAsAlbum: false,
        grantRoles: ['viewer', 'editor'],
      },
    } satisfies ShareStateDto;

    it('restores a cancelled role change and confirms removal of contributions before sending', async () => {
      const editor = { ...spaceState.grants[0]!, role: 'editor' };
      getStateMock.mockResolvedValue({ ...spaceState, grants: [editor] });
      const w = mountPanel({ targetType: 'space', targetId: 'sp-1' });
      await flushPromises();
      const select = w.get<HTMLSelectElement>('[data-testid="usp-grant-item-role"]');
      await select.setValue('viewer');
      expect(currentAppDialog.value?.message).toContain('Оригиналы сохранятся');
      currentAppDialog.value?.settle(false);
      await flushPromises();
      expect(select.element.value).toBe('editor');
      expect(updateGrantMock).not.toHaveBeenCalled();
      await w.get('[data-testid="usp-grant-remove"]').trigger('click');
      expect(currentAppDialog.value?.message).toContain('у всех');
      expect(removeGrantMock).not.toHaveBeenCalled();
      currentAppDialog.value?.settle(true);
      await flushPromises();
      expect(removeGrantMock).toHaveBeenCalledWith({ targetType: 'space', targetId: 'sp-1', userId: 'u-2' });
    });

    it('directs conflicting Space invites to the confirmed member action and lets the owner refresh', async () => {
      getStateMock.mockResolvedValue(spaceState);
      addGrantMock.mockRejectedValueOnce({ status: 409, body: { code: 'space_member_role_confirmation_required' } });
      const w = mountPanel({ targetType: 'space', targetId: 'sp-1' });
      await flushPromises();
      await w.get('#usp-grant-email').setValue('anna@example.com');
      await w.get('.usp-grant-form').trigger('submit');
      await flushPromises();
      expect(w.get('[data-testid="usp-action-error"]').text()).toContain('Измените роль в списке участников Space');
      expect(updateGrantMock).not.toHaveBeenCalled();
      await w.get('[data-refresh-access]').trigger('click');
      await flushPromises();
      expect(getStateMock).toHaveBeenCalledTimes(2);
    });

    it('does not send an unguarded cancellation for an old invitation response', async () => {
      getStateMock.mockResolvedValue({ ...spaceState, grants: [{ ...spaceState.grants[0], pending: true }] });
      const w = mountPanel({ targetType: 'space', targetId: 'sp-1' });
      await flushPromises();
      await w.get('[data-testid="usp-grant-remove"]').trigger('click');
      await flushPromises();
      expect(removeGrantMock).not.toHaveBeenCalled();
      expect(w.get('[data-refresh-access]').text()).toBe('Обновить');
    });

    it('keeps invitations visible without counting them as active Space members', async () => {
      getStateMock.mockResolvedValue({ ...spaceState, grants: [{ ...spaceState.grants[0], pending: true, invitationId: 'invite-2' }] });
      const w = mountPanel({ targetType: 'space', targetId: 'sp-1' });
      await flushPromises();
      expect(w.get('[data-grant-pending]').text()).toContain('Ждём ответа');
      expect(w.find('[data-testid="usp-grants-count"]').exists()).toBe(false);
      await w.get('[data-testid="usp-grant-remove"]').trigger('click');
      await flushPromises();
      expect(removeGrantMock).toHaveBeenCalledWith({ targetType: 'space', targetId: 'sp-1', userId: 'u-2', pendingOnly: true, expectedInvitationId: 'invite-2' });
      expect(currentAppDialog.value).toBeNull();
    });

    for (const phone of [false, true]) {
      it(`has people and its address, no public access (${phone ? 'phone' : 'desktop'})`, async () => {
        vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
          matches: phone && query.includes('759px'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
        })));
        try {
          getStateMock.mockResolvedValue(spaceState);
          const w = mountPanel({ targetType: 'space', targetId: 'sp-1', title: 'Семья' });
          await flushPromises();

          expect(w.find('[data-testid="usp-link-section"]').exists()).toBe(false);
          expect(w.find('[data-testid="usp-public-switch"]').exists()).toBe(false);
          expect(w.find('[data-testid="usp-mobile-tabs"]').exists()).toBe(false);
          const people = w.get('[data-testid="usp-grants-section"]');
          expect(people.attributes('inert')).toBeUndefined();
          expect(people.attributes('aria-hidden')).toBeUndefined();
          expect(w.get('[data-testid="usp-grants-list"]').text()).toContain('Анна');

          const address = w.get('[data-testid="usp-space-address"]');
          expect(address.text()).toContain('Адрес сам по себе не даёт доступа');
          await address.get('[data-testid="usp-copy-link-btn"]').trigger('click');
          expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('sp-1'));
        } finally {
          vi.unstubAllGlobals();
        }
      });
    }

    it('takes the link away from a bundle saved as a Space and says so first', async () => {
      getStateMock.mockResolvedValue({
        ...spaceState,
        spaceKind: 'share_bundle',
        link: makeLink({ targetType: 'space', targetId: 'sp-1', slugPrefix: null }),
        capabilities: { ...spaceState.capabilities, canPublicLink: true, canSaveAsAlbum: true },
      });
      spacesUpdateMock.mockResolvedValue({ id: 'sp-1', name: 'Семья', kind: 'album', role: 'owner', members: [], sources: [] });
      const w = mountPanel({ targetType: 'space', targetId: 'sp-1', title: 'Семья' });
      await flushPromises();
      expect(w.find('[data-testid="usp-public-switch"]').exists()).toBe(true);

      await w.get('[data-testid="usp-save-as-album-btn"]').trigger('click');
      expect(w.get('[data-testid="usp-save-album-form"]').text()).toContain('Ссылка перестанет открываться');
      await w.get('[data-testid="usp-save-album-form"]').trigger('submit');
      await flushPromises();

      expect(w.find('[data-testid="usp-link-section"]').exists()).toBe(false);
      expect(w.find('[data-testid="usp-space-address"]').exists()).toBe(true);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await flushPromises();
      expect(w.emitted('close')?.[0]?.[0]).toMatchObject({ hasLink: false, convertedToAlbum: true });
    });
  });

  it('keeps email grants independent when link is revoked via switch and reports close summary on Escape', async () => {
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
    // Turn off public link via tactile switch -> revokes link, grants remain intact, copy hub falls back to album direct link
    await w.get('[data-testid="usp-public-switch"]').setValue(false);
    await flushPromises();
    expect(revokeLinkMock).toHaveBeenCalledWith('link-9');
    expect(w.find('[data-testid="usp-grants-list"]').text()).toContain('Мама');
    expect(w.get('[data-testid="usp-copy-status-pill"]').text()).toContain('Адрес объекта');

    await w.get('[data-testid="usp-copy-link-btn"]').trigger('click');
    expect(writeTextMock).toHaveBeenCalledWith('https://q.test/dashboard?album=sp-alb-1');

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
    // Desktop (>= 760px): both panes remain visible & interactive (no inert / aria-hidden)
    expect(w.get('[data-testid="usp-link-section"]').attributes('aria-hidden')).toBeUndefined();
    expect(w.get('[data-testid="usp-grants-section"]').attributes('aria-hidden')).toBeUndefined();
  });

  it('renders mobile segmented control, switches tabs with inert isolation, collapses secondary settings, and keeps one Copy-Link button', async () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query.includes('759px'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    try {
      getStateMock.mockResolvedValue({
        targetType: 'canvas',
        targetId: 'cv-mob',
        title: 'Мобильный шеринг',
        link: makeLink({ targetType: 'canvas', targetId: 'cv-mob', passwordEnabled: true }),
        grants: [
          { id: 'g-1', userId: 'u-2', email: 'anna@example.com', name: 'Анна', role: 'viewer' },
          { id: 'g-2', userId: 'u-3', email: 'oleg@example.com', name: 'Олег', role: 'editor' },
        ],
        capabilities: {
          canEditLink: true,
          canListInPublic: true,
          canCustomSlug: true,
          canNativeYandex: false,
          canSaveAsAlbum: false,
          grantRoles: ['viewer', 'editor'],
        },
      } satisfies ShareStateDto);

      const w = mountPanel({ targetType: 'canvas', targetId: 'cv-mob', title: 'Мобильный шеринг' });
      await flushPromises();

      // Segmented control label, tabs + indicators (green dot for Public ON, count badge "2" for Accounts)
      expect(w.get('[data-testid="usp-tabs-label"]').text()).toBe('Доступ');
      expect(w.get('[role="tablist"]').attributes('aria-labelledby')).toBe('usp-tabs-label');
      expect(w.get('[data-testid="usp-tab-link"]').attributes('role')).toBe('tab');
      expect(w.get('[data-testid="usp-tab-link"]').text()).toContain('Ссылка');
      expect(w.get('[data-testid="usp-tab-link"]').attributes('aria-selected')).toBe('true');
      expect(w.get('[data-testid="usp-tab-email"]').text()).toContain('Аккаунты');
      expect(w.get('[data-testid="usp-tab-email"]').attributes('aria-selected')).toBe('false');
      expect(w.find('[data-testid="usp-tab-link-dot"]').exists()).toBe(true);
      expect(w.get('[data-testid="usp-tab-email-badge"]').text()).toBe('2');

      // Inactive Email pane is aria-hidden + inert on mobile; active Link pane is interactive
      expect(w.get('[data-testid="usp-link-section"]').attributes('aria-hidden')).toBeUndefined();
      expect(w.get('[data-testid="usp-grants-section"]').attributes('aria-hidden')).toBe('true');

      // Secondary settings collapsed by default on mobile, password badge still visible on trigger
      expect(w.get('[data-testid="usp-more-settings-toggle"]').attributes('aria-expanded')).toBe('false');
      expect(w.find('[data-testid="usp-more-password-badge"]').exists()).toBe(true);
      expect((w.get('[data-testid="usp-more-settings-body"]').element as HTMLElement).style.display).toBe('none');
      await w.get('[data-testid="usp-more-settings-toggle"]').trigger('click');
      expect(w.get('[data-testid="usp-more-settings-toggle"]').attributes('aria-expanded')).toBe('true');
      expect((w.get('[data-testid="usp-more-settings-body"]').element as HTMLElement).style.display).not.toBe('none');

      // Exactly ONE Copy-Link button with compact mobile status chip
      expect(w.findAll('[data-testid="usp-copy-link-btn"]')).toHaveLength(1);
      expect(w.get('[data-testid="usp-copy-status-pill"]').text()).toContain('Публичная');

      // Switch to Email tab -> Link pane becomes aria-hidden, Email pane becomes active, Copy-Link stays single
      await w.get('[data-testid="usp-tab-email"]').trigger('click');
      expect(w.get('[data-testid="usp-tab-email"]').attributes('aria-selected')).toBe('true');
      expect(w.get('[data-testid="usp-tab-link"]').attributes('aria-selected')).toBe('false');
      expect(w.get('[data-testid="usp-link-section"]').attributes('aria-hidden')).toBe('true');
      expect(w.get('[data-testid="usp-grants-section"]').attributes('aria-hidden')).toBeUndefined();
      expect(w.findAll('[data-testid="usp-copy-link-btn"]')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('opens on the people when asked to, with their list unfolded', async () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query.includes('759px'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    try {
      getStateMock.mockResolvedValue({
        targetType: 'space',
        targetId: 's-1',
        title: 'Сплав',
        link: null,
        grants: [{ id: 'g-1', userId: 'u-2', email: 'anna@example.com', name: 'Анна', role: 'viewer' }],
        capabilities: { canEditLink: true, canListInPublic: false, canCustomSlug: false, canNativeYandex: false, canSaveAsAlbum: false, grantRoles: ['viewer', 'editor'] },
      });
      const w = mountPanel({ open: true, targetType: 'space', targetId: 's-1', title: 'Сплав', startWith: 'people' });
      await flushPromises();
      expect(w.get('[data-testid="usp-tab-email"]').attributes('aria-selected')).toBe('true');
      expect(w.get('[data-testid="usp-grants-disclosure"]').attributes('aria-expanded')).toBe('true');
      expect(w.get('[data-testid="usp-grants-section"]').text()).toContain('anna@example.com');
      w.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('mobile Accounts tab: renders top compose row with inline role + circular [→] button, collapses invited list by default, adapts to visualViewport keyboard, and invites end-to-end', async () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query.includes('759px'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));

    const vvListeners = new Map<string, Set<() => void>>();
    const mockVV = {
      height: 800,
      offsetTop: 0,
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        if (!vvListeners.has(ev)) vvListeners.set(ev, new Set());
        vvListeners.get(ev)!.add(fn);
      }),
      removeEventListener: vi.fn((ev: string, fn: () => void) => {
        vvListeners.get(ev)?.delete(fn);
      }),
    };
    const origInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: mockVV });

    try {
      getStateMock.mockResolvedValue({
        targetType: 'canvas',
        targetId: 'cv-kb',
        title: 'Очень длинное название доски для мобильного экрана',
        link: makeLink({ targetType: 'canvas', targetId: 'cv-kb', role: 'viewer' }),
        grants: [
          { id: 'g-1', userId: 'u-2', email: 'anna@example.com', name: 'Анна', role: 'viewer' },
          { id: 'g-2', userId: 'u-3', email: 'oleg@example.com', name: 'Олег', role: 'editor' },
        ],
        capabilities: {
          canEditLink: true,
          canListInPublic: true,
          canCustomSlug: false,
          canNativeYandex: false,
          canSaveAsAlbum: false,
          grantRoles: ['viewer', 'editor'],
        },
      } satisfies ShareStateDto);
      addGrantMock.mockResolvedValue({
        id: 'g-3',
        userId: 'u-4',
        email: 'dima@example.com',
        name: 'Дима',
        role: 'editor',
      });
      upsertLinkMock.mockResolvedValue(makeLink({ targetType: 'canvas', targetId: 'cv-kb', role: 'editor' }));
      revokeLinkMock.mockResolvedValue({ ok: true });

      const w = mountPanel({ targetType: 'canvas', targetId: 'cv-kb', title: 'Доска' });
      await flushPromises();

      // Simplified Link tab: oval permission chips update link role
      expect(w.find('[data-testid="usp-mobile-link-role-chips"]').exists()).toBe(true);
      await w.get('[data-testid="usp-link-role-chip-editor"]').trigger('click');
      await flushPromises();
      expect(upsertLinkMock).toHaveBeenCalledWith(expect.objectContaining({ role: 'editor', authRequired: false }));

      // Switch to Accounts tab
      await w.get('[data-testid="usp-tab-email"]').trigger('click');

      // Compose bar with input + inline role + circular [→] button is FIRST inside grants section (before disclosure)
      const grantsSection = w.get('[data-testid="usp-grants-section"]');
      const composeEl = grantsSection.get('[data-testid="usp-grant-compose"]').element;
      const disclosureEl = grantsSection.get('[data-testid="usp-grants-disclosure"]').element;
      expect(composeEl.compareDocumentPosition(disclosureEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      const submitBtn = w.get('[data-testid="usp-grant-submit"]');
      expect(submitBtn.classes()).toContain('usp-grant-submit--circle');
      expect(submitBtn.attributes('aria-label')).toBe('Пригласить');
      expect(submitBtn.attributes('disabled')).toBeDefined();

      // Invited list is collapsed by default on mobile with overlapping mini-avatars
      const disclosure = w.get('[data-testid="usp-grants-disclosure"]');
      expect(disclosure.attributes('aria-expanded')).toBe('false');
      expect(disclosure.text()).toContain('Прямой доступ · 2');
      expect(disclosure.findAll('.usp-mini-avatar')).toHaveLength(2);
      expect(w.find('[data-testid="usp-grants-list"]').exists()).toBe(false);

      // Click disclosure -> expands invited list
      await w.get('[data-testid="usp-grants-disclosure"]').trigger('click');
      expect(w.get('[data-testid="usp-grants-disclosure"]').attributes('aria-expanded')).toBe('true');
      expect(w.find('[data-testid="usp-grants-list"]').exists()).toBe(true);
      expect(w.get('[data-testid="usp-grants-list"]').text()).toContain('Анна');
      expect(w.get('[data-testid="usp-grants-list"]').text()).toContain('Олег');

      // Simulate on-screen keyboard opening (360x340 visible area -> keyboardInset = 460 > 80)
      const onWindowResize = vi.fn();
      window.addEventListener('resize', onWindowResize);
      try {
        mockVV.height = 340;
        mockVV.offsetTop = 0;
        vvListeners.get('resize')?.forEach((fn) => fn());
        await flushPromises();

        const panel = w.get('[data-testid="unified-share-panel"]');
        expect(panel.attributes('data-keyboard-open')).toBe('true');
        expect(panel.classes()).toContain('usp-panel--keyboard-open');
        expect((panel.element as HTMLElement).style.marginBottom).toBe('460px');
        expect((panel.element as HTMLElement).style.maxHeight).toBe('332px');
        expect(document.documentElement.classList.contains('usp-kb-active')).toBe(true);
        expect(document.documentElement.style.getPropertyValue('--usp-vv-dropdown-max-h')).toBe('144px');
        expect(onWindowResize).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener('resize', onWindowResize);
      }

      // Submit invite end-to-end while keyboard is open
      await w.get('#usp-grant-email').setValue('dima@example.com');
      await w.get('[data-testid="usp-grant-role"]').setValue('editor');
      expect(w.get('[data-testid="usp-grant-submit"]').attributes('disabled')).toBeUndefined();
      await w.get('.usp-grant-form').trigger('submit');
      await flushPromises();

      expect(addGrantMock).toHaveBeenCalledWith(expect.objectContaining({
        targetType: 'canvas',
        targetId: 'cv-kb',
        email: 'dima@example.com',
        role: 'editor',
      }));
      expect(w.get('[data-testid="usp-grants-disclosure"]').text()).toContain('Прямой доступ · 3');
      expect(w.get('[data-testid="usp-tab-email-badge"]').text()).toBe('3');

      // Keyboard closes -> resets keyboard-open state
      mockVV.height = 800;
      vvListeners.get('resize')?.forEach((fn) => fn());
      await flushPromises();
      expect(w.get('[data-testid="unified-share-panel"]').attributes('data-keyboard-open')).toBeUndefined();
      expect(document.documentElement.classList.contains('usp-kb-active')).toBe(false);

      // Mobile revoke pill disables public link cleanly
      await w.get('[data-testid="usp-tab-link"]').trigger('click');
      await w.get('[data-testid="usp-mobile-revoke-link-btn"]').trigger('click');
      await flushPromises();
      expect(revokeLinkMock).toHaveBeenCalledWith('link-1');
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
      Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
      vi.unstubAllGlobals();
    }
  });
});
