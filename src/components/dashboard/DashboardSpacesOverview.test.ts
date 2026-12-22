// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const { overviewMock, pushMock, routeQuery, toastShowMock, writeTextMock } = vi.hoisted(() => ({
  overviewMock: vi.fn(),
  pushMock: vi.fn(),
  routeQuery: { value: {} as Record<string, unknown> },
  toastShowMock: vi.fn(),
  writeTextMock: vi.fn(),
}));

vi.mock('../../api/spaces', () => ({ spacesApi: { overview: overviewMock } }));
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock }),
  useRoute: () => ({ query: routeQuery.value }),
}));
vi.mock('../../composables/useToast', () => ({
  useToast: () => ({ show: toastShowMock }),
}));
vi.mock('../../api/public-origin', () => ({
  getPublicOrigin: () => 'https://canvas.example',
}));

import DashboardSpacesOverview from './DashboardSpacesOverview.vue';
import type { FeedFacetsBinding } from './feedFacets';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { resetSpacesOverviewState } from '../../composables/useSpacesOverview';

function space(id: string, name: string, over: Record<string, unknown> = {}) {
  return {
    id, name, isOwner: true, role: 'owner', itemCount: 0, memberCount: 0,
    isShared: false, hasPublicLink: false, publicUrl: null, hasAccountShares: false,
    recipients: [], updatedAt: '2026-12-20T10:00:00Z', ...over,
  };
}

function item(key: string, over: Record<string, unknown> = {}) {
  return {
    key, targetType: 'resource', targetId: key, kind: 'canvas', templateType: null,
    mime: null, sizeBytes: 1024, title: `Title ${key}`, previewUrl: null, openUrl: `/open/${key}`,
    updatedAt: '2026-12-20T10:00:00Z', addedAt: '2026-12-20T10:00:00Z', spaces: [],
    isShared: false, hasPublicLink: false, publicUrl: null, hasAccountShares: false,
    grantCount: 0, topRole: 'private', recipients: [], ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
  resetSpacesOverviewState();
  overviewMock.mockReset();
  pushMock.mockReset();
  toastShowMock.mockReset();
  writeTextMock.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: writeTextMock } });
  routeQuery.value = {};
  useExplorerLayoutPrefs().setViewMode('grid');
});

describe('DashboardSpacesOverview', () => {
  it('groups by Space including empty personal Spaces, pins «Без Space» last and emits open-space', async () => {
    overviewMock.mockResolvedValue({
      spaces: [
        space('z', 'Зима', { itemCount: 1, hasPublicLink: true, publicUrl: '/s/z' }),
        space('e', 'Пустой', { itemCount: 0 }),
      ],
      items: [
        item('a', { spaces: [{ id: 'z', name: 'Зима' }], isShared: true, hasPublicLink: true, publicUrl: '/s/a' }),
        item('n', { title: 'Свободный' }),
      ],
      truncated: false,
    });

    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();

    const groups = wrapper.findAll('[data-spaces-group]');
    expect(groups.map((g) => g.attributes('data-spaces-group'))).toEqual(['z', 'e', '__none__']);
    expect(groups[1]!.find('[data-spaces-group-empty]').exists()).toBe(true);
    expect(groups[1]!.find('[data-spaces-space-access]').text()).toBe('Личный');
    expect(groups[0]!.find('[data-spaces-space-access]').text()).toBe('По ссылке');
    expect(groups[2]!.find('[data-spaces-item="n"]').exists()).toBe(true);

    // Exactly one sort pill and no duplicate filter trigger in the feed header.
    expect(wrapper.findAll('[data-testid="sort-pill"]')).toHaveLength(1);
    expect(wrapper.findAll('[data-space-filter-trigger]')).toHaveLength(0);

    await groups[0]!.get('[data-spaces-open-space]').trigger('click');
    await groups[1]!.get('[data-spaces-open-link]').trigger('click');
    expect(wrapper.emitted('open-space')).toEqual([['z'], ['e']]);

    await wrapper.get('[data-testid="spaces-create"]').trigger('click');
    expect(wrapper.emitted('create-space')).toHaveLength(1);

    await wrapper.get('[data-spaces-item="a"]').trigger('click');
    expect(pushMock).toHaveBeenCalledWith('/open/a');
  });

  it('applies ?access=link preset and filters by each access mode via facets', async () => {
    routeQuery.value = { access: 'link' };
    const bob = { id: 'u2', name: 'Борис', email: null, handle: 'boris', telegramUsername: null, role: 'viewer' };
    overviewMock.mockResolvedValue({
      spaces: [],
      items: [
        item('lnk', { isShared: true, hasPublicLink: true, publicUrl: '/s/lnk' }),
        item('acc', { isShared: true, hasAccountShares: true, recipients: [bob] }),
        item('both', { isShared: true, hasPublicLink: true, publicUrl: '/s/both', hasAccountShares: true, recipients: [bob] }),
        item('priv'),
      ],
      truncated: false,
    });

    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();

    // ?access=link preset narrows to items with a public link immediately.
    expect(wrapper.findAll('[data-spaces-item]').map((el) => el.attributes('data-spaces-item')).sort()).toEqual(['both', 'lnk']);
    expect(wrapper.find('[data-spaces-active-filters]').exists()).toBe(true);

    const emittedFacets = wrapper.emitted('facets') as Array<[FeedFacetsBinding | null]>;
    const latestBinding = () => emittedFacets[emittedFacets.length - 1]![0]!;
    expect(latestBinding().groups.map((g: { key: string }) => g.key)).toEqual(['access', 'spaces', 'recipients', 'types']);

    // Switch through accounts, shared, private via the emitted facets binding.
    latestBinding().reset();
    await flushPromises();
    expect(wrapper.findAll('[data-spaces-item]')).toHaveLength(4);

    latestBinding().toggle('access', 'accounts');
    await flushPromises();
    expect(wrapper.findAll('[data-spaces-item]').map((el) => el.attributes('data-spaces-item')).sort()).toEqual(['acc', 'both']);

    latestBinding().toggle('access', 'accounts');
    latestBinding().toggle('access', 'shared');
    await flushPromises();
    expect(wrapper.findAll('[data-spaces-item]').map((el) => el.attributes('data-spaces-item')).sort()).toEqual(['acc', 'both', 'lnk']);

    latestBinding().toggle('access', 'shared');
    latestBinding().toggle('access', 'private');
    await flushPromises();
    expect(wrapper.findAll('[data-spaces-item]').map((el) => el.attributes('data-spaces-item'))).toEqual(['priv']);

    // Unmount clears the topbar facets binding.
    wrapper.unmount();
    const afterUnmount = (wrapper.emitted('facets') ?? []) as Array<[FeedFacetsBinding | null]>;
    expect(afterUnmount[afterUnmount.length - 1]).toEqual([null]);
  });

  it('clears the ?access=link preset when unmounting and remounting on plain /spaces', async () => {
    routeQuery.value = { access: 'link' };
    overviewMock.mockResolvedValue({
      spaces: [],
      items: [
        item('lnk', { isShared: true, hasPublicLink: true, publicUrl: '/s/lnk' }),
        item('priv'),
      ],
      truncated: false,
    });

    const first = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(first.findAll('[data-spaces-item]').map((el) => el.attributes('data-spaces-item'))).toEqual(['lnk']);
    first.unmount();

    // Navigate away (/home) and back to plain /spaces without ?access=link.
    routeQuery.value = {};
    const second = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(second.findAll('[data-spaces-item]').map((el) => el.attributes('data-spaces-item')).sort()).toEqual(['lnk', 'priv']);
    expect(second.find('[data-spaces-active-filters]').exists()).toBe(false);
  });

  it('toggles badges in both tiles and table views and renders empty Spaces + Доступ heading in table mode', async () => {
    overviewMock.mockResolvedValue({
      spaces: [
        space('s1', 'Проект', { itemCount: 1 }),
        space('s-empty', 'Личный черновик', { itemCount: 0 }),
      ],
      items: [item('a', { spaces: [{ id: 's1', name: 'Проект' }], sizeBytes: 2048, isShared: true, hasPublicLink: true, publicUrl: '/s/a' })],
      truncated: false,
    });

    const grid = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(grid.find('[data-spaces-badge="access"]').exists()).toBe(true);
    expect(grid.find('[data-spaces-badge="size"]').exists()).toBe(false);

    // Enable `size` badge via PrioritySortBar.
    await grid.get('[data-testid="sort-pill"]').trigger('click');
    await grid.get('[data-testid="badge-size"]').trigger('click');
    await flushPromises();
    expect(grid.find('[data-spaces-badge="size"]').exists()).toBe(true);
    grid.unmount();

    // Table view reads the same badge state, labels access column «Доступ», and keeps empty own Spaces visible.
    useExplorerLayoutPrefs().setViewMode('table');
    const table = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(table.find('[data-col="role"]').exists()).toBe(true);
    expect(table.get('[data-sort-col="role"]').text()).toContain('Доступ');
    expect(table.find('[data-group-key="s-empty"]').exists()).toBe(true);
    expect(table.find('[data-group-empty="s-empty"]').exists()).toBe(true);
    expect(table.find('[data-col="size"]').exists()).toBe(true);
    expect(table.find('[data-col="type"]').exists()).toBe(false);

    await table.get('[data-testid="sort-pill"]').trigger('click');
    await table.get('[data-testid="badge-size"]').trigger('click');
    await flushPromises();
    expect(table.find('[data-col="size"]').exists()).toBe(false);
  });

  it('copies public link with absolute origin + toast, and emits share payload + reloads on demand', async () => {
    overviewMock.mockResolvedValue({
      spaces: [space('s1', 'Проект', { itemCount: 1 })],
      items: [
        item('pub', { spaces: [{ id: 's1', name: 'Проект' }], targetType: 'resource', kind: 'text-document', title: 'Заметка', isShared: true, hasPublicLink: true, publicUrl: '/s/note' }),
        item('priv', { spaces: [{ id: 's1', name: 'Проект' }], targetType: 'yandex', targetId: '/Work/Doc.pdf', kind: 'file', title: 'Doc.pdf' }),
      ],
      truncated: false,
    });

    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();

    // Only the item with a public link renders a copy button.
    const pubCard = wrapper.get('[data-spaces-item="pub"]');
    const privCard = wrapper.get('[data-spaces-item="priv"]');
    expect(pubCard.find('[data-spaces-copy-link]').exists()).toBe(true);
    expect(privCard.find('[data-spaces-copy-link]').exists()).toBe(false);

    await pubCard.get('[data-spaces-copy-link]').trigger('click');
    await flushPromises();
    expect(writeTextMock).toHaveBeenCalledWith('https://canvas.example/s/note');
    expect(toastShowMock).toHaveBeenCalledWith('Ссылка скопирована', 'success', 2500, { key: 'spaces-copy-link' });

    // `Поделиться` emits share payloads for Space headers and items.
    await wrapper.get('[data-spaces-share-space]').trigger('click');
    await pubCard.get('[data-spaces-share-item]').trigger('click');
    await privCard.get('[data-spaces-share-item]').trigger('click');
    expect(wrapper.emitted('share')).toEqual([
      [{ targetType: 'space', targetId: 's1', title: 'Проект' }],
      [{ targetType: 'text-document', targetId: 'pub', title: 'Заметка' }],
      [{ targetType: 'yandex_ref', targetId: '/Work/Doc.pdf', title: 'Doc.pdf', path: '/Work/Doc.pdf' }],
    ]);

    // Exposed reload() re-fetches overview.
    await (wrapper.vm as unknown as { reload: () => Promise<void> }).reload();
    expect(overviewMock).toHaveBeenCalledTimes(2);
  });

  it('shows empty states for empty account and unmatched filters', async () => {
    overviewMock.mockResolvedValueOnce({ spaces: [], items: [], truncated: false });
    const emptyWrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(emptyWrapper.find('[data-spaces-empty]').exists()).toBe(true);
    await emptyWrapper.get('[data-spaces-empty-create]').trigger('click');
    expect(emptyWrapper.emitted('create-space')).toHaveLength(1);
    emptyWrapper.unmount();

    overviewMock.mockResolvedValueOnce({
      spaces: [space('s1', 'Проект', { itemCount: 1 })],
      items: [item('a', { spaces: [{ id: 's1', name: 'Проект' }] })],
      truncated: false,
    });
    const filteredWrapper = mount(DashboardSpacesOverview, { props: { query: 'нет-такого' } });
    await flushPromises();
    expect(filteredWrapper.find('[data-spaces-empty-filter]').exists()).toBe(true);
  });
});
