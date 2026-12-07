// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

const {
  outgoingMock,
  outgoingItemsMock,
  revokeLinkMock,
  unpublishYandexNativeMock,
  confirmDialogMock,
} = vi.hoisted(() => ({
  outgoingMock: vi.fn(),
  outgoingItemsMock: vi.fn(),
  revokeLinkMock: vi.fn(),
  unpublishYandexNativeMock: vi.fn(),
  confirmDialogMock: vi.fn(),
}));

vi.mock('../../api/shares', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/shares')>();
  return {
    ...actual,
    sharesApi: {
      ...actual.sharesApi,
      outgoing: outgoingMock,
      outgoingItems: outgoingItemsMock,
      revokeLink: revokeLinkMock,
      unpublishYandexNative: unpublishYandexNativeMock,
    },
  };
});

vi.mock('../../composables/appDialog', () => ({
  confirmDialog: confirmDialogMock,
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
    createdAt: '2026-12-01T10:00:00Z',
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
    createdAt: '2026-12-04T14:30:00Z',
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
  {
    id: 'out-album-hidden',
    kind: 'link',
    targetType: 'space',
    targetId: 'sp-album-1',
    title: 'Семья 2026',
    linkId: 'link-album',
    token: 'tok-album',
    url: '/s/tok-album',
    spaceKind: 'album',
  },
];

describe('DashboardMyLinks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    outgoingMock.mockResolvedValue({ items: sampleItems });
    outgoingItemsMock.mockResolvedValue({
      targetType: 'space',
      targetId: 'sp-bundle-1',
      title: 'Подборка фото (4 дек.)',
      totalCount: 2,
      items: [
        {
          id: 'file-1',
          name: 'sunset.jpg',
          kind: 'file',
          origin: 'qspace',
          mime: 'image/jpeg',
          sizeBytes: 204800,
          path: null,
        },
        {
          id: 'yd-1',
          name: 'beach.mp4',
          kind: 'file',
          origin: 'yandex',
          mime: 'video/mp4',
          sizeBytes: 10485760,
          path: '/Photos/beach.mp4',
        },
      ],
    });
    confirmDialogMock.mockResolvedValue(true);
    revokeLinkMock.mockResolvedValue({ ok: true });
    unpublishYandexNativeMock.mockResolvedValue({ refId: 'yref-1', yandexPath: '/Photos/Sochi.jpg', nativePubUrl: null });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = '';
  });

  it('filters out regular albums (#20.1), removes top search bar (#20.4), supports external searchQuery & category tabs, and copies links', async () => {
    wrapper = mount(DashboardMyLinks, {
      attachTo: document.body,
    });
    await flushPromises();

    // #20.1: regular album (spaceKind === 'album') is excluded client-side
    expect(wrapper.findAll('.ml-card')).toHaveLength(3);
    expect(wrapper.text()).not.toContain('Семья 2026');

    // #20.4: top search bar is removed completely
    expect(wrapper.find('[data-testid="my-links-search"]').exists()).toBe(false);
    expect(wrapper.find('.ml-search-wrap').exists()).toBe(false);

    // Filter: Bundles
    await wrapper.find('[data-testid="my-links-filter-bundles"]').trigger('click');
    expect(wrapper.findAll('.ml-card')).toHaveLength(1);
    expect(wrapper.text()).toContain('Подборка фото (4 дек.)');

    // Filter: Yandex
    await wrapper.find('[data-testid="my-links-filter-yandex"]').trigger('click');
    expect(wrapper.findAll('.ml-card')).toHaveLength(1);
    expect(wrapper.text()).toContain('Sochi.jpg');

    // Filter: All + external searchQuery prop
    await wrapper.find('[data-testid="my-links-filter-all"]').trigger('click');
    await wrapper.setProps({ searchQuery: 'Дорожная' });
    expect(wrapper.findAll('.ml-card')).toHaveLength(1);
    expect(wrapper.text()).toContain('Дорожная карта');

    // Copy link
    await wrapper.find('[data-testid="my-link-copy-btn"]').trigger('click');
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('/s/tok-1'));
  });

  it('renders strictly 3 actions (Copy, Properties, Revoke) and supports both Grid and Table view modes (#20.2, #20.3)', async () => {
    wrapper = mount(DashboardMyLinks, {
      attachTo: document.body,
      props: { viewMode: 'grid' },
    });
    await flushPromises();

    // Default grid view
    expect(wrapper.find('[data-testid="my-links-grid"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="my-links-table"]').exists()).toBe(false);

    // Removed legacy buttons must not exist
    expect(wrapper.find('[data-testid="my-link-configure-btn"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="my-link-reissue-btn"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="my-link-save-album-btn"]').exists()).toBe(false);

    // Exactly 3 action buttons on a regular share bundle item
    const bundleCard = wrapper.get('[data-testid="my-link-row-out-2"]');
    expect(bundleCard.findAll('.ml-actions button')).toHaveLength(3);
    expect(bundleCard.find('[data-testid="my-link-copy-btn"]').exists()).toBe(true);
    expect(bundleCard.find('[data-testid="my-link-properties-btn"]').exists()).toBe(true);
    expect(bundleCard.find('[data-testid="my-link-revoke-btn"]').exists()).toBe(true);

    // Switch to Table view (#20.3)
    await wrapper.setProps({ viewMode: 'table' });
    expect(wrapper.find('[data-testid="my-links-table"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="my-links-grid"]').exists()).toBe(false);
    expect(wrapper.findAll('.ml-table-row')).toHaveLength(3);
    const tableBundleRow = wrapper.get('[data-testid="my-link-row-out-2"]');
    expect(tableBundleRow.findAll('.ml-td-actions button')).toHaveLength(3);

    // Revoke regular link
    await wrapper.get('[data-testid="my-link-row-out-1"] [data-testid="my-link-revoke-btn"]').trigger('click');
    await flushPromises();
    expect(revokeLinkMock).toHaveBeenCalledWith('link-1');

    // Unpublish Yandex native link
    await wrapper.get('[data-testid="my-link-row-out-3"] [data-testid="my-link-revoke-btn"]').trigger('click');
    await flushPromises();
    expect(unpublishYandexNativeMock).toHaveBeenCalledWith('/Photos/Sochi.jpg');
  });

  it('opens read-only Properties modal listing metadata and shared objects from sharesApi.outgoingItems (#20.2)', async () => {
    wrapper = mount(DashboardMyLinks, {
      attachTo: document.body,
      global: { stubs: { Teleport: true } },
    });
    await flushPromises();

    await wrapper.get('[data-testid="my-link-row-out-2"] [data-testid="my-link-properties-btn"]').trigger('click');
    await flushPromises();

    expect(outgoingItemsMock).toHaveBeenCalledWith('space', 'sp-bundle-1');

    const modal = wrapper.get('[data-testid="my-link-properties-modal"]');
    expect(modal.text()).toContain('Свойства ссылки');
    expect(modal.text()).toContain('Подборка фото (4 дек.)');
    expect(modal.get('[data-testid="my-link-properties-url"]').text()).toContain('/s/tok-2');

    // Strictly read-only: zero inputs/selects or reissue/save buttons inside modal
    expect(modal.find('input, select, textarea').exists()).toBe(false);
    expect(modal.findAll('.ml-prop-foot button')).toHaveLength(1);
    expect(modal.get('[data-testid="my-link-properties-close-btn"]').text()).toBe('Закрыть');

    // Shared objects list rendered
    const objItems = modal.findAll('[data-testid="my-link-properties-item"]');
    expect(objItems).toHaveLength(2);
    expect(objItems[0]!.text()).toContain('sunset.jpg');
    expect(objItems[1]!.text()).toContain('beach.mp4');
    expect(objItems[1]!.text()).toContain('/Photos/beach.mp4');

    // Close modal via footer button
    await modal.get('[data-testid="my-link-properties-close-btn"]').trigger('click');
    expect(wrapper.find('[data-testid="my-link-properties-modal"]').exists()).toBe(false);
  });
});
