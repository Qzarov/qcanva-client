// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const { overviewMock, pushMock, routeQuery, toastShowMock, writeTextMock, addItemsMock, removeItemsMock, thumbLinksMock, treeViews, spaceChildrenMock } = vi.hoisted(() => ({
  addItemsMock: vi.fn(),
  removeItemsMock: vi.fn(),
  thumbLinksMock: vi.fn(),
  spaceChildrenMock: vi.fn(),
  treeViews: [] as Array<{ nodes: any[] }>,
  overviewMock: vi.fn(),
  pushMock: vi.fn(),
  routeQuery: { value: {} as Record<string, unknown> },
  toastShowMock: vi.fn(),
  writeTextMock: vi.fn(),
}));

const { listMock, getMock, feedMock, addFolderMock, createMock, promptMock } = vi.hoisted(() => ({ listMock: vi.fn(), getMock: vi.fn(), feedMock: vi.fn(), addFolderMock: vi.fn(), createMock: vi.fn(), promptMock: vi.fn() }));
vi.mock('../../composables/appDialog', async (original) => ({
  ...(await original<typeof import('../../composables/appDialog')>()),
  promptDialog: promptMock,
}));
vi.mock('../../api/spaces', () => ({ spacesApi: { overview: overviewMock, addItems: addItemsMock, addQspaceFolder: addFolderMock, create: createMock, removeItems: removeItemsMock, list: listMock, get: getMock, feed: feedMock } }));
vi.mock('../../api/drive', async (original) => ({
  ...(await original<typeof import('../../api/drive')>()),
  driveApi: { getThumbLinks: thumbLinksMock },
}));
vi.mock('../../dashboard/thumbnails', async (original) => ({
  ...(await original<typeof import('../../dashboard/thumbnails')>()),
  loadThumbnail: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../desktop/DesktopStorageMenuItem.vue', () => ({ default: { render: () => null } }));
vi.mock('../../composables/useFeedTree', () => ({
  useFeedTree: () => ({ spaceChildren: spaceChildrenMock, qspaceFolderChildren: vi.fn(), yandexSourceChildren: vi.fn() }),
}));
vi.mock('./FeedTreeView.vue', () => ({
  default: {
    props: ['nodes', 'selectedKeys', 'previewOf', 'emptyText'],
    setup(props: { nodes: any[] }) { treeViews.push(props); return () => null; },
  },
}));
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
import { resetExplorerLayoutPrefs, setSpacesLayout, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { resetForeignSpaces, resetSpacesOverviewState, useSpacesOverview } from '../../composables/useSpacesOverview';
import { resetSpaces } from '../../composables/useSpaces';
import { useSpacesMineOnly } from '../../composables/useSpacesMineOnly';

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
  resetSpaces();
  resetForeignSpaces();
  listMock.mockReset().mockResolvedValue({ spaces: [] });
  getMock.mockReset();
  feedMock.mockReset();
  resetSpacesOverviewState();
  overviewMock.mockReset();
  pushMock.mockReset();
  toastShowMock.mockReset();
  writeTextMock.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: writeTextMock } });
  routeQuery.value = {};
  addItemsMock.mockReset().mockResolvedValue({ added: 1 });
  removeItemsMock.mockReset().mockResolvedValue({ removed: 1 });
  thumbLinksMock.mockReset().mockResolvedValue({ links: {} });
  spaceChildrenMock.mockReset().mockResolvedValue([]);
  treeViews.length = 0;
  resetExplorerLayoutPrefs(true);
  useExplorerLayoutPrefs().setViewMode('grid');
});

const headButtons = (group: { findAll: (selector: string) => Array<{ attributes: () => Record<string, string> }> }) => group
  .findAll('.spov-head-actions > button.spov-act')
  .map((button) => Object.keys(button.attributes()).find((name) => name.startsWith('data-spaces-')));

describe('DashboardSpacesOverview', () => {
  it('adds «open in a new tab» on a phone and keeps the heart in the shared favourites', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const openMock = vi.fn();
    vi.stubGlobal('open', openMock);
    overviewMock.mockResolvedValue({ spaces: [space('z', 'Зима')], items: [], truncated: false });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();

    const head = wrapper.get('[data-spaces-group="z"]');
    expect(headButtons(head)).toEqual(['data-spaces-share-space', 'data-spaces-copy-space-link', 'data-spaces-favorite-space', 'data-spaces-tab-space']);
    const heart = head.get('[data-spaces-favorite-space]');
    await heart.trigger('click');
    expect(useExplorerLayoutPrefs().favorites.value).toContain('space:z');
    expect(heart.attributes('aria-pressed')).toBe('true');
    await head.get('[data-spaces-tab-space]').trigger('click');
    expect(openMock).toHaveBeenCalledWith(expect.stringContaining('z'), '_blank', 'noopener');
    wrapper.unmount();
    vi.unstubAllGlobals();
  });

  it('groups by Space including empty personal Spaces, pins «Вне Space» last and emits open-space', async () => {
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
    await groups[1]!.get('[data-spaces-open-space]').trigger('click');
    expect(wrapper.emitted('open-space')).toEqual([['z'], ['e']]);

    // Creating a Space lives in the top bar (DashboardView), not on the title line.
    expect(wrapper.find('[data-testid="spaces-create"]').exists()).toBe(false);
    // Every Space has the same three actions, in the same order; the name opens it.
    for (const group of groups.slice(0, 2)) {
      expect(headButtons(group)).toEqual(['data-spaces-share-space', 'data-spaces-copy-space-link', 'data-spaces-favorite-space']);
    }
    // The rest (rename, delete, leave) is the app's own menu of a Space.
    await groups[0]!.get('[data-spaces-group-head]').trigger('contextmenu');
    expect(wrapper.emitted('space-menu')![0]![1]).toEqual({ id: 'z', name: 'Зима' });

    const card = wrapper.get('[data-spaces-item="a"]');
    await card.trigger('click');
    expect(pushMock).not.toHaveBeenCalled();
    expect(card.attributes('data-selected')).toBe('true');
    await card.trigger('dblclick');
    expect(pushMock).toHaveBeenCalledWith('/open/a');
    expect(wrapper.get('h2').text()).toBe('Spaces');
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
    // Spaces, recipients, types and dates cannot narrow anything here, so only access is offered.
    expect(latestBinding().groups.map((g: { key: string }) => g.key)).toEqual(['access']);
    expect(latestBinding().groups[0]!.options.map((o) => [o.key, o.count])).toEqual([['link', 2], ['accounts', 2], ['private', 1]]);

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

    // Cards carry no action row of their own: everything is in the menu.
    expect(wrapper.find('.spov-actions').exists()).toBe(false);
    expect(wrapper.find('[data-spaces-share-item]').exists()).toBe(false);
    const menu = async (key: string) => wrapper.get(`[data-spaces-item="${key}"] [data-feed-card-menu]`).trigger('click');

    await menu('priv');
    expect(wrapper.find('[data-ctx-action="copy-link"]').exists()).toBe(false);
    await wrapper.get('[data-ctx-action="share"]').trigger('click');

    await menu('pub');
    await wrapper.get('[data-ctx-action="copy-link"]').trigger('click');
    await flushPromises();
    expect(writeTextMock).toHaveBeenCalledWith('https://canvas.example/s/note');
    expect(toastShowMock).toHaveBeenCalledWith('Ссылка скопирована', 'success', 2500, { key: 'spaces-copy-link' });

    await menu('pub');
    await wrapper.get('[data-ctx-action="share"]').trigger('click');
    await wrapper.get('[data-spaces-share-space]').trigger('click');
    expect(wrapper.emitted('share')).toEqual([
      [{ targetType: 'yandex_ref', targetId: '/Work/Doc.pdf', title: 'Doc.pdf', path: '/Work/Doc.pdf' }],
      [{ targetType: 'text-document', targetId: 'pub', title: 'Заметка' }],
      [{ targetType: 'space', targetId: 's1', title: 'Проект' }],
    ]);

    // Taking it out of the Space it was clicked in removes the link only.
    await menu('pub');
    await wrapper.get('[data-ctx-action="remove-from-album"]').trigger('click');
    await flushPromises();
    expect(removeItemsMock).toHaveBeenCalledWith('s1', { resources: [{ kind: 'text-document', id: 'pub' }] });
    overviewMock.mockClear();

    // Exposed reload() re-fetches overview.
    await (wrapper.vm as unknown as { reload: () => Promise<void> }).reload();
    expect(overviewMock).toHaveBeenCalledTimes(1);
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

  it('asks a signed link for a Drive file picture instead of the hub thumb route', async () => {
    thumbLinksMock.mockResolvedValue({ links: { f1: { status: 'ready', url: 'https://cdn.example/f1.webp' } } });
    overviewMock.mockResolvedValue({
      spaces: [],
      items: [item('p', { targetType: 'file', targetId: 'f1', kind: 'file', title: 'p.png', mime: 'image/png', previewUrl: '/api/drive/files/f1/thumb' })],
      truncated: false,
    });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(thumbLinksMock).toHaveBeenCalledWith(['f1']);
    expect(wrapper.get('[data-spaces-item="p"] img').attributes('src')).toBe('https://cdn.example/f1.webp');
  });

  it('selects like storage tiles, shows the bulk bar for two and keeps the menu closed on it', async () => {
    overviewMock.mockResolvedValue({
      spaces: [space('s1', 'Проект', { itemCount: 3 })],
      items: ['a', 'b', 'c'].map((key) => item(key, { spaces: [{ id: 's1', name: 'Проект' }] })),
      truncated: false,
    });
    const wrapper = mount(DashboardSpacesOverview, { global: { stubs: { teleport: true } } });
    await flushPromises();
    const card = (key: string) => wrapper.get(`[data-spaces-item="${key}"]`);
    const selected = () => wrapper.findAll('[data-selected]').map((el) => el.attributes('data-spaces-item'));
    await card('a').trigger('click');
    await card('c').trigger('click', { shiftKey: true });
    expect(selected()).toEqual(['a', 'b', 'c']);
    await card('b').trigger('click', { ctrlKey: true });
    expect(selected()).toEqual(['a', 'c']);
    expect(wrapper.find('[data-feed-card-menu]').exists()).toBe(false);
    await card('a').trigger('contextmenu');
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(false);
    wrapper.findComponent({ name: 'FloatingMultiselectBar' }).vm.$emit('add-to-album', 's2');
    await flushPromises();
    expect(addItemsMock).toHaveBeenCalledWith('s2', { resources: [{ kind: 'canvas', id: 'a' }, { kind: 'canvas', id: 'c' }] });
    await wrapper.get('[data-spaces-overview]').trigger('click');
    expect(selected()).toEqual([]);
  });

  it('follows the parent selection and leaves chips out of it', async () => {
    overviewMock.mockResolvedValue({
      spaces: [],
      items: [item('a', { recipients: [{ id: 'u2', name: 'Борис', email: null, handle: null, telegramUsername: null, role: 'viewer' }] })],
      truncated: false,
    });
    const wrapper = mount(DashboardSpacesOverview, { props: { selectedKeys: ['feed:a'] } });
    await flushPromises();
    expect(wrapper.get('[data-spaces-item="a"]').attributes('data-selected')).toBe('true');
    await wrapper.setProps({ selectedKeys: [] });
    await wrapper.get('[data-spaces-recipient]').trigger('click');
    expect(wrapper.emitted('update:selectedKeys')).toBeUndefined();
  });

  it('shows own Spaces and «Вне Space» as branches in tree mode, and matching leaves while searching', async () => {
    setSpacesLayout('tree');
    useExplorerLayoutPrefs().setViewMode('table');
    overviewMock.mockResolvedValue({
      spaces: [space('s1', 'Проект', { itemCount: 5 }), space('s2', 'Пусто')],
      items: [item('a', { title: 'Альфа', spaces: [{ id: 's1', name: 'Проект' }] }), item('n', { title: 'Свободный' })],
      truncated: false,
    });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(wrapper.find('[data-testid="sort-pill"]').exists()).toBe(false);
    let nodes = treeViews[treeViews.length - 1]!.nodes;
    expect(nodes.map((n: any) => [n.name, n.isBranch, n.count])).toEqual([['Проект', true, 5], ['Пусто', true, 0], ['Вне Space', true, 1]]);
    await nodes[0].loadChildren();
    expect(spaceChildrenMock).toHaveBeenCalledWith('s1');
    expect(nodes[2].children.map((n: any) => n.selectKey)).toEqual(['feed:n']);

    await wrapper.setProps({ query: 'альфа' });
    nodes = treeViews[treeViews.length - 1]!.nodes;
    expect(nodes.map((n: any) => n.name)).toEqual(['Проект']);
    expect(nodes[0].children.map((n: any) => n.name)).toEqual(['Альфа']);
  });

  it('shows the objects of «Вне Space» at once when narrowed to it, and opens a saved link as a link', async () => {
    setSpacesLayout('tree');
    useExplorerLayoutPrefs().setViewMode('table');
    overviewMock.mockResolvedValue({
      spaces: [space('s1', 'Проект')],
      items: [
        item('in', { spaces: [{ id: 's1', name: 'Проект' }] }),
        item('own', { targetType: 'folder', kind: 'folder' }),
        item('saved', { targetType: 'folder', kind: 'folder', openUrl: '/s/tok' }),
      ],
      truncated: false,
    });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    useSpacesOverview().filters.spaces = ['__none__'];
    await flushPromises();
    const { nodes } = treeViews[treeViews.length - 1]!;
    expect(nodes.map((n: any) => [n.selectKey, n.isBranch])).toEqual([['feed:own', true], ['feed:saved', false]]);
    wrapper.unmount();
  });

  it('selects a table row on click, opens it on double click and opens the menu on right click', async () => {
    useExplorerLayoutPrefs().setViewMode('table');
    overviewMock.mockResolvedValue({
      spaces: [space('s1', 'Проект'), space('s2', 'Второй')],
      items: [item('a', { spaces: [{ id: 's1', name: 'Проект' }, { id: 's2', name: 'Второй' }] })],
      truncated: false,
    });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(wrapper.find('[data-feed-group="s1"]').exists()).toBe(true);
    const rows = () => wrapper.findAll('[data-row-key]');
    await rows()[0]!.trigger('click');
    expect(pushMock).not.toHaveBeenCalled();
    // One object with a row in two groups is one selected object.
    expect(wrapper.emitted('update:selectedKeys')!.slice(-1)[0]).toEqual([['feed:a']]);
    await rows()[1]!.trigger('contextmenu');
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(true);
    await rows()[0]!.trigger('click', { ctrlKey: true });
    expect(wrapper.emitted('update:selectedKeys')!.slice(-1)[0]).toEqual([[]]);
    await rows()[0]!.trigger('dblclick');
    expect(pushMock).toHaveBeenCalledWith('/open/a');
  });
  it('says on a tile who it is out to, else the link, else the date, never «Личный»', async () => {
    const person = (id: string, name: string) => ({ id, name, email: null, handle: null, telegramUsername: null, role: 'viewer' });
    overviewMock.mockResolvedValue({
      spaces: [],
      items: [
        item('people', { recipients: [person('u1', 'Аня'), person('u2', 'Борис'), person('u3', 'Вера')], hasPublicLink: true, hasAccountShares: true }),
        item('link', { hasPublicLink: true }),
        item('own', { updatedAt: '2020-05-03T10:00:00Z' }),
      ],
      truncated: false,
    });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    const meta = (key: string) => wrapper.get(`[data-spaces-item="${key}"] [data-tile-meta]`);
    expect(meta('people').findAll('[data-spaces-recipient]').map((p) => p.text())).toEqual(['Аня', 'Борис']);
    expect(meta('people').text()).toContain('+1');
    expect(meta('people').get('[role="img"]').attributes('aria-label')).toBe('По ссылке');
    expect(meta('link').text()).toContain('По ссылке');
    expect(meta('own').text()).toContain('2020');
    expect(meta('own').text()).not.toContain('Личный');
  });

  it('shows folder tiles in the «Папки» view when the objects are tiles', async () => {
    setSpacesLayout('tree');
    overviewMock.mockResolvedValue({
      spaces: [space('s1', 'Проект', { itemCount: 5, hasPublicLink: true })],
      items: [item('n', { title: 'Свободный' })],
      truncated: false,
    });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(wrapper.findAll('[data-feed-tree-tiles] [data-tree-node]').map((t) => t.attributes('data-tree-node'))).toEqual(['space:s1', '__none__']);
    expect(wrapper.get('[data-tree-node="space:s1"] [data-tile-meta]').text()).toBe('По ссылке');
  });

});

describe('other people\'s Spaces', () => {
  const member = (id: string, name: string, over: Record<string, unknown> = {}) => ({
    id, name, kind: 'album', role: 'viewer', ownerId: 'u2', memberCount: 1, sourceCount: 0, itemCount: 1, updatedAt: '2026-12-20T10:00:00Z', ...over,
  });

  it('stand beside the own ones with their owner, without sharing, and a failed one keeps the rest', async () => {
    localStorage.setItem('token', 't');
    overviewMock.mockResolvedValue({ spaces: [space('s1', 'Альбом')], items: [], truncated: false });
    listMock.mockResolvedValue({ spaces: [member('s1', 'Альбом', { role: 'owner' }), member('f1', 'Дача', { itemCount: 540 }), member('f2', 'Клуб')] });
    getMock.mockImplementation(async (id: string) => {
      if (id === 'f2') throw new Error('no');
      return { owner: { id: 'u2', name: 'Аня', email: 'a@x' } };
    });
    feedMock.mockResolvedValue({
      offset: 0, limit: 200, nextOffset: 200,
      items: [{ key: 'q:file:p', sourceId: null, origin: 'qspace', kind: 'file', id: 'p', path: null, name: 'p.jpg', mime: 'image/jpeg', size: 1, updatedAt: '2026-12-20T10:00:00Z', addedBy: { id: 'u2', name: 'Аня' }, previewUrl: null }],
    });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();

    const group = (id: string) => wrapper.get(`[data-spaces-group="${id}"]`);
    expect(group('f1').get('[data-spaces-space-access]').text()).toContain('Аня');
    expect(group('f1').text()).toContain('1 из 540');
    expect(group('f1').find('[data-spaces-share-space]').exists()).toBe(false);
    expect(group('s1').find('[data-spaces-share-space]').exists()).toBe(true);
    expect(group('f2').find('[data-spaces-group-retry]').exists()).toBe(true);
    wrapper.unmount();
  });
});

describe('DashboardSpacesOverview, «Мои»', () => {
  afterEach(() => { useSpacesMineOnly().value = false; });

  const two = () => overviewMock.mockResolvedValue({
    spaces: [space('z', 'Зима'), space('e', 'Чужой', { isOwner: false, role: 'editor' })],
    items: [
      item('both', { spaces: [{ id: 'z', name: 'Зима' }, { id: 'e', name: 'Чужой' }] }),
      item('theirs', { spaces: [{ id: 'e', name: 'Чужой' }] }),
      item('loose'),
    ],
    truncated: false,
  });
  const groupKeys = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('[data-spaces-group]').map((g) => g.attributes('data-spaces-group'));

  it('keeps only the own Spaces and what is in none, says so, and remembers it', async () => {
    two();
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(groupKeys(wrapper)).toContain('e');

    useSpacesMineOnly().value = true;
    await flushPromises();
    expect(groupKeys(wrapper)).toEqual(['z', '__none__']);
    expect(wrapper.find('[data-spaces-item="theirs"]').exists()).toBe(false);
    expect(localStorage.getItem('qcanva:spaces:mine-only:v1')).toBe('1');

    await wrapper.get('[data-spaces-filter-chip="mine"]').trigger('click');
    expect(groupKeys(wrapper)).toContain('e');
    expect(localStorage.getItem('qcanva:spaces:mine-only:v1')).toBe('0');
    wrapper.unmount();
  });

  it('with nothing of one’s own says that and offers to show everything', async () => {
    useSpacesMineOnly().value = true;
    overviewMock.mockResolvedValue({ spaces: [space('e', 'Чужой', { isOwner: false, role: 'editor' })], items: [], truncated: false });
    const wrapper = mount(DashboardSpacesOverview);
    await flushPromises();
    expect(wrapper.get('[data-spaces-empty]').text()).toContain('У вас пока нет своих Spaces');
    await wrapper.get('[data-spaces-show-all]').trigger('click');
    expect(groupKeys(wrapper)).toEqual(['e']);
    wrapper.unmount();
  });

  const RULE = 'Q Hub rule';
  async function selectAndAdd(spaceId: string | undefined, targets: ReturnType<typeof item>[]) {
    overviewMock.mockResolvedValue({ spaces: [space('s1', 'Проект', { itemCount: targets.length })], items: targets, truncated: false });
    const wrapper = mount(DashboardSpacesOverview, { global: { stubs: { teleport: true } } });
    await flushPromises();
    await wrapper.get(`[data-spaces-item="${targets[0]!.key}"]`).trigger('click');
    if (targets.length > 1) await wrapper.get(`[data-spaces-item="${targets[targets.length - 1]!.key}"]`).trigger('click', { shiftKey: true });
    overviewMock.mockClear();
    wrapper.findComponent({ name: 'FloatingMultiselectBar' }).vm.$emit('add-to-album', spaceId);
    await flushPromises();
    return wrapper;
  }
  const inS1 = { spaces: [{ id: 's1', name: 'Проект' }] };
  const refusal = async () => new (await import('../../api/client')).ApiError(409, RULE, { code: 'hub_rule_active' });

  it('says why the hub refused to add to a Space, once', async () => {
    addItemsMock.mockRejectedValue(await refusal());
    const wrapper = await selectAndAdd('s2', [item('a', inS1)]);
    expect(toastShowMock.mock.calls.map((call) => [call[0], call[1]])).toEqual([[RULE, 'error']]);
    expect(wrapper.emitted('feedback')).toBeUndefined();
  });

  it('tells what was added and what was refused, and reloads', async () => {
    addFolderMock.mockRejectedValue(await refusal());
    const wrapper = await selectAndAdd('s2', [item('a', inS1), item('f', { ...inS1, targetType: 'folder', kind: 'folder' })]);
    expect(addItemsMock).toHaveBeenCalled();
    expect(addFolderMock).toHaveBeenCalledWith('s2', 'f');
    expect(toastShowMock.mock.calls.map((call) => [call[0], call[1]])).toEqual([[`Добавлено в Space: 1, не добавлено: 1. ${RULE}`, 'error']]);
    expect(overviewMock).toHaveBeenCalled();
    expect(wrapper.emitted('feedback')).toBeUndefined();
  });

  it('says that the new Space was created but is empty', async () => {
    promptMock.mockResolvedValue('Новый');
    createMock.mockResolvedValue({ id: 'n1', name: 'Новый' });
    addItemsMock.mockRejectedValue(await refusal());
    await selectAndAdd(undefined, [item('a', inS1)]);
    expect(toastShowMock.mock.calls.map((call) => call[0])).toEqual([`Space создан, но он пуст. ${RULE}`]);
    expect(overviewMock).toHaveBeenCalled();
  });
});
