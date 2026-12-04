// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

const {
  outgoingMock,
  reissueLinkMock,
  revokeLinkMock,
  unpublishYandexNativeMock,
  spacesUpdateMock,
  confirmDialogMock,
  promptDialogMock,
} = vi.hoisted(() => ({
  outgoingMock: vi.fn(),
  reissueLinkMock: vi.fn(),
  revokeLinkMock: vi.fn(),
  unpublishYandexNativeMock: vi.fn(),
  spacesUpdateMock: vi.fn(),
  confirmDialogMock: vi.fn(),
  promptDialogMock: vi.fn(),
}));

vi.mock('../../api/shares', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/shares')>();
  return {
    ...actual,
    sharesApi: {
      ...actual.sharesApi,
      outgoing: outgoingMock,
      reissueLink: reissueLinkMock,
      revokeLink: revokeLinkMock,
      unpublishYandexNative: unpublishYandexNativeMock,
    },
  };
});

vi.mock('../../api/spaces', () => ({
  spacesApi: {
    update: spacesUpdateMock,
  },
}));

vi.mock('../../composables/appDialog', () => ({
  confirmDialog: confirmDialogMock,
  promptDialog: promptDialogMock,
}));

import DashboardMyLinks from './DashboardMyLinks.vue';
import type { OutgoingShareItemDto } from '../../api/shares';
import { useI18n } from '../../composables/useI18n';

let wrapper: VueWrapper | null = null;

const sampleItems: OutgoingShareItemDto[] = [
  {
    id: 'out-1',
    kind: 'link',
    targetType: 'canvas',
    targetId: 'cv-1',
    title: 'Дорожная карта',
    linkId: 'link-1',
    token: 'tok-1',
    url: '/s/tok-1',
    authRequired: false,
    passwordEnabled: true,
    grantCount: 2,
  },
  {
    id: 'out-2',
    kind: 'share_bundle',
    targetType: 'space',
    targetId: 'sp-bundle-1',
    title: 'Подборка фото (4 дек.)',
    linkId: 'link-2',
    token: 'tok-2',
    url: '/s/tok-2',
    spaceKind: 'share_bundle',
    authRequired: true,
    itemCount: 14,
    grantCount: 1,
  },
  {
    id: 'out-3',
    kind: 'yandex_native',
    targetType: 'yandex_ref',
    targetId: 'yref-1',
    title: 'Sochi.jpg',
    yandexPath: '/Photos/Sochi.jpg',
    nativePubUrl: 'https://yadi.sk/i/demo123',
    url: 'https://yadi.sk/i/demo123',
  },
];

describe('DashboardMyLinks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    outgoingMock.mockResolvedValue({ items: sampleItems });
    confirmDialogMock.mockResolvedValue(true);
    promptDialogMock.mockResolvedValue('Отпуск в Сочи');
    reissueLinkMock.mockResolvedValue({ id: 'link-1-new', token: 'tok-1-new' });
    revokeLinkMock.mockResolvedValue({ ok: true });
    unpublishYandexNativeMock.mockResolvedValue({ refId: 'yref-1', yandexPath: '/Photos/Sochi.jpg', nativePubUrl: null });
    spacesUpdateMock.mockResolvedValue({ id: 'sp-bundle-1', name: 'Отпуск в Сочи', kind: 'album' });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('lists outgoing shares, filters by category and search, and copies links', async () => {
    wrapper = mount(DashboardMyLinks);
    await flushPromises();

    expect(wrapper.findAll('.ml-card')).toHaveLength(3);

    // Filter: Bundles
    await wrapper.find('[data-testid="my-links-filter-bundles"]').trigger('click');
    expect(wrapper.findAll('.ml-card')).toHaveLength(1);
    expect(wrapper.text()).toContain('Подборка фото (4 дек.)');

    // Filter: Yandex
    await wrapper.find('[data-testid="my-links-filter-yandex"]').trigger('click');
    expect(wrapper.findAll('.ml-card')).toHaveLength(1);
    expect(wrapper.text()).toContain('Sochi.jpg');

    // Filter: All + search
    await wrapper.find('[data-testid="my-links-filter-all"]').trigger('click');
    await wrapper.find('[data-testid="my-links-search"]').setValue('Дорожная');
    expect(wrapper.findAll('.ml-card')).toHaveLength(1);

    // Copy link
    await wrapper.find('[data-testid="my-link-copy-btn"]').trigger('click');
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('/s/tok-1'));
  });

  it('supports reissue, revoke, Yandex unpublish, configure, and save-as-album', async () => {
    wrapper = mount(DashboardMyLinks);
    await flushPromises();

    // Configure emits item
    await wrapper.find('[data-testid="my-link-row-out-1"] [data-testid="my-link-configure-btn"]').trigger('click');
    expect(wrapper.emitted('configure')?.[0]?.[0]).toMatchObject({ id: 'out-1', targetId: 'cv-1' });

    // Reissue
    await wrapper.find('[data-testid="my-link-row-out-1"] [data-testid="my-link-reissue-btn"]').trigger('click');
    await flushPromises();
    expect(reissueLinkMock).toHaveBeenCalledWith('link-1');

    // Revoke regular link
    await wrapper.find('[data-testid="my-link-row-out-1"] [data-testid="my-link-revoke-btn"]').trigger('click');
    await flushPromises();
    expect(revokeLinkMock).toHaveBeenCalledWith('link-1');

    // Save share_bundle as album
    await wrapper.find('[data-testid="my-link-row-out-2"] [data-testid="my-link-save-album-btn"]').trigger('click');
    await flushPromises();
    expect(spacesUpdateMock).toHaveBeenCalledWith('sp-bundle-1', { kind: 'album', name: 'Отпуск в Сочи' });
    expect(wrapper.emitted('saved-as-album')?.[0]?.[0]).toMatchObject({ id: 'sp-bundle-1', kind: 'album' });

    // Unpublish Yandex native
    await wrapper.find('[data-testid="my-link-row-out-3"] [data-testid="my-link-revoke-btn"]').trigger('click');
    await flushPromises();
    expect(unpublishYandexNativeMock).toHaveBeenCalledWith('/Photos/Sochi.jpg');
  });
});
