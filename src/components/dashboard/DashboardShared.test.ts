// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

const { incomingMock, removeMock, flagMock, pushMock, updateAlbumsMock, createMountMock, thumbLinksMock, downloadMock, treeViews } = vi.hoisted(() => ({
  updateAlbumsMock: vi.fn(),
  createMountMock: vi.fn(),
  thumbLinksMock: vi.fn(),
  downloadMock: vi.fn(),
  treeViews: [] as Array<{ nodes: any[] }>,
  incomingMock: vi.fn(),
  removeMock: vi.fn(),
  flagMock: vi.fn(),
  pushMock: vi.fn(),
}));

vi.mock('../../api/sharedMounts', () => ({ sharedMountsApi: { incoming: incomingMock, remove: removeMock, updateAlbums: updateAlbumsMock, create: createMountMock } }));
vi.mock('../../api/drive', async (original) => ({
  ...(await original<typeof import('../../api/drive')>()),
  driveApi: { getThumbLinks: thumbLinksMock },
  downloadDriveFile: downloadMock,
}));
vi.mock('../../dashboard/thumbnails', async (original) => ({
  ...(await original<typeof import('../../dashboard/thumbnails')>()),
  loadThumbnail: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../desktop/DesktopStorageMenuItem.vue', () => ({ default: { render: () => null } }));
vi.mock('./FeedTreeView.vue', () => ({
  default: {
    props: ['nodes', 'selectedKeys', 'previewOf', 'emptyText'],
    setup(props: { nodes: any[] }) { treeViews.push(props); return () => null; },
  },
}));
vi.mock('../../sharing/sharedMountsFlag', () => ({ isSharedMountsEnabled: flagMock }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: pushMock }) }));
vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({ spaces: ref([{ id: 'z', name: 'Зима' }, { id: 'b', name: 'Берег' }]), load: vi.fn() }),
}));
vi.mock('../../api/spaces', () => ({ spacesApi: { feedTypes: vi.fn().mockResolvedValue({ types: [] }) } }));

import DashboardShared from './DashboardShared.vue';
import { resetExplorerLayoutPrefs, setSpacesLayout, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { resetSharedViewState } from '../../composables/useSharedView';

function item(key: string, over: Record<string, unknown> = {}) {
  return {
    key, mountId: `m-${key}`, targetType: 'canvas', targetId: key, kind: 'canvas', title: `Title ${key}`,
    owner: { id: 'o1', name: 'Анна' }, role: 'viewer', via: 'link', status: 'active', openUrl: `/open/${key}`,
    albums: [], addedAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', previewUrl: null,
    canRemoveMount: true, canLeaveGrant: false, ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
  resetSharedViewState();
  incomingMock.mockReset();
  removeMock.mockReset().mockResolvedValue(undefined);
  pushMock.mockReset();
  flagMock.mockReset().mockReturnValue(true);
  updateAlbumsMock.mockReset().mockResolvedValue({});
  createMountMock.mockReset().mockResolvedValue({});
  thumbLinksMock.mockReset().mockResolvedValue({ links: {} });
  downloadMock.mockReset();
  treeViews.length = 0;
  resetExplorerLayoutPrefs(true);
});

describe('DashboardShared', () => {
  it('does not call the hub when the flag is off', async () => {
    flagMock.mockReturnValue(false);
    mount(DashboardShared);
    await flushPromises();
    expect(incomingMock).not.toHaveBeenCalled();
  });

  it('fans an item out into every album and puts «Вне Space» last', async () => {
    incomingMock.mockResolvedValue({
      items: [
        item('a', { albums: [{ id: 'z', name: 'Зима' }, { id: 'b', name: 'Берег' }] }),
        item('n'),
      ],
      total: 2, truncated: false,
    });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    const groups = wrapper.findAll('[data-shared-group]');
    expect(groups.map((g) => g.attributes('data-shared-group'))).toEqual(['b', 'z', '__none__']);
    expect(wrapper.findAll('[data-shared-item="a"]')).toHaveLength(2);
    expect(groups[2]!.find('[data-shared-item="n"]').exists()).toBe(true);
  });

  it('selects on click and opens by the server path on double click or Enter', async () => {
    incomingMock.mockResolvedValue({ items: [item('a')], total: 1, truncated: false });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    const card = wrapper.get('[data-shared-item="a"]');
    expect(card.attributes('data-select-key')).toBe('feed:a');
    await card.trigger('click');
    expect(pushMock).not.toHaveBeenCalled();
    expect(card.attributes('data-selected')).toBe('true');
    expect(wrapper.emitted('update:selectedKeys')!.slice(-1)[0]).toEqual([['feed:a']]);
    await card.trigger('dblclick');
    await card.trigger('keydown', { key: 'Enter' });
    expect(pushMock.mock.calls).toEqual([['/open/a'], ['/open/a']]);
  });

  it('asks a signed link for a Drive file picture instead of the hub thumb route', async () => {
    thumbLinksMock.mockResolvedValue({ links: { f1: { status: 'ready', url: 'https://cdn.example/f1.webp' } } });
    incomingMock.mockResolvedValue({
      items: [item('a', { targetType: 'file', targetId: 'f1', kind: 'file', title: 'p.png', mime: 'image/png', previewUrl: '/api/drive/files/f1/thumb' })],
      total: 1, truncated: false,
    });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    expect(thumbLinksMock).toHaveBeenCalledWith(['f1']);
    expect(wrapper.get('[data-shared-item="a"] img').attributes('src')).toBe('https://cdn.example/f1.webp');
  });

  it('offers download, «add to Space» and removal from the list in the menu', async () => {
    incomingMock.mockResolvedValue({
      items: [item('a', { targetType: 'file', targetId: 'f1', kind: 'file', title: 'a.pdf', albums: [{ id: 'z', name: 'Зима' }] })],
      total: 1, truncated: false,
    });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    const open = () => wrapper.get('[data-shared-item="a"]').trigger('contextmenu');
    await open();
    const actions = () => wrapper.findAll('[data-ctx-action]').map((el) => el.attributes('data-ctx-action'));
    expect(actions()).toEqual(['open', 'open-new-tab', 'add-to-album', 'download', 'delete']);
    await wrapper.get('[data-ctx-action="download"]').trigger('click');
    await flushPromises();
    expect(downloadMock).toHaveBeenCalledWith('f1', 'a.pdf');
    await open();
    wrapper.findComponent({ name: 'ExplorerContextMenu' }).vm.$emit('add-to-album', 'b', []);
    await flushPromises();
    expect(updateAlbumsMock).toHaveBeenCalledWith('m-a', { albumIds: ['z', 'b'], inSharedWithMe: true });
    await open();
    await wrapper.get('[data-ctx-action="delete"]').trigger('click');
    await flushPromises();
    expect(removeMock).toHaveBeenCalledWith('m-a');
  });

  it('counts date and status facets against the other filters', async () => {
    incomingMock.mockResolvedValue({
      items: [
        item('new', { updatedAt: new Date().toISOString() }),
        item('old', { updatedAt: '2020-01-01T00:00:00Z', status: 'revoked' }),
      ],
      total: 2, truncated: false,
    });
    const onFacets = vi.fn();
    mount(DashboardShared, { props: { onFacets } });
    await flushPromises();
    const binding = () => onFacets.mock.calls[onFacets.mock.calls.length - 1]![0] as any;
    const options = (key: string) => binding().groups.find((g: any) => g.key === key)?.options.map((o: any) => [o.key, o.count]);
    expect(options('dates')).toEqual([['week', 1], ['earlier', 1]]);
    expect(options('status')).toEqual([['active', 1], ['closed', 1]]);
    binding().toggle('status', 'closed');
    await flushPromises();
    // Only one date is left to choose from, so that group is gone.
    expect(options('dates')).toBeUndefined();
    expect(options('status')).toEqual([['active', 1], ['closed', 1]]);
  });

  it('builds a tree by owner: folders are branches, closed items are disabled', async () => {
    setSpacesLayout('tree');
    useExplorerLayoutPrefs().setViewMode('table');
    incomingMock.mockResolvedValue({
      items: [
        item('dir', { targetType: 'folder', kind: 'folder', via: 'grant' }),
        item('x', { status: 'revoked', owner: { id: 'o2', name: 'Борис' } }),
      ],
      total: 2, truncated: false,
    });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    // The folder table is sorted by its own headings: no sort pill over it.
    expect(wrapper.find('[data-testid="sort-pill"]').exists()).toBe(false);
    const nodes = treeViews[treeViews.length - 1]!.nodes;
    expect(nodes.map((n: any) => [n.name, n.isBranch])).toEqual([['Анна', true], ['Борис', true]]);
    expect(nodes[0].children[0]).toMatchObject({ selectKey: 'feed:dir', isBranch: true });
    expect(nodes[1].children[0]).toMatchObject({ selectKey: 'feed:x', disabled: true, isBranch: false });
  });

  it('opens a folder shared by link through the link: the Drive has nothing to list for it', async () => {
    setSpacesLayout('tree');
    useExplorerLayoutPrefs().setViewMode('table');
    incomingMock.mockResolvedValue({
      items: [
        item('byLink', { targetType: 'folder', kind: 'folder', openUrl: '/s/tok' }),
        item('byGrant', { targetType: 'folder', kind: 'folder', via: 'grant', openUrl: '/files/byGrant' }),
      ],
      total: 2, truncated: false,
    });
    mount(DashboardShared);
    await flushPromises();
    const children = treeViews[treeViews.length - 1]!.nodes[0].children;
    const by = (name: string) => children.find((n: any) => n.name === `Title ${name}`);
    expect([by('byLink').isBranch, by('byLink').loadChildren]).toEqual([false, undefined]);
    expect(by('byGrant').isBranch).toBe(true);
  });

  it('shows a closed item with its reason and removes it with «Убрать»', async () => {
    incomingMock.mockResolvedValue({ items: [item('x', { status: 'revoked' })], total: 1, truncated: false });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    expect(wrapper.find('[data-shared-reason]').text()).toBe('Доступ закрыт владельцем');
    await wrapper.find('[data-shared-item="x"]').trigger('click');
    expect(pushMock).not.toHaveBeenCalled();
    await wrapper.find('[data-shared-remove]').trigger('click');
    await flushPromises();
    expect(removeMock).toHaveBeenCalledWith('m-x');
    expect(wrapper.find('[data-shared-item="x"]').exists()).toBe(false);
  });

  it('explains an empty feed without an add tile', async () => {
    incomingMock.mockResolvedValue({ items: [], total: 0, truncated: false });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    expect(wrapper.find('[data-shared-empty]').exists()).toBe(true);
    expect(wrapper.find('.dashboard-add-tile').exists()).toBe(false);
  });

  it('shows resolved A->Z sort direction pill and removable active filter chips', async () => {
    // Space chips are opt-in in «Отображать».
    localStorage.setItem('qspace:sharedView', JSON.stringify({ badges: ['owner', 'album'] }));
    incomingMock.mockResolvedValue({
      items: [
        item('a', { albums: [{ id: 'z', name: 'Зима' }, { id: 'b', name: 'Берег' }] }),
        item('n'),
      ],
      total: 2, truncated: false,
    });
    const wrapper = mount(DashboardShared);
    await flushPromises();

    // Open sort popover and verify album direction defaults to asc (А → Я), matching A-Z group order
    await wrapper.get('[data-testid="sort-pill"]').trigger('click');
    const dirBtn = wrapper.get('[data-testid="sort-dir-album"]');
    expect(dirBtn.classes()).toContain('is-asc');

    // Quick-filtering by album chip shows removable active filter strip
    await wrapper.get('[data-shared-album-chip]').trigger('click');
    expect(wrapper.find('[data-shared-active-filters]').exists()).toBe(true);
    expect(wrapper.findAll('[data-shared-filter-chip]').length).toBe(1);
    await wrapper.get('[data-shared-filter-chip]').trigger('click');
    expect(wrapper.find('[data-shared-active-filters]').exists()).toBe(false);
  });

  it('says on a tile who it is from, and why instead when it is shut', async () => {
    incomingMock.mockResolvedValue({ items: [item('a'), item('x', { status: 'expired' })], total: 2, truncated: false });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    const meta = (key: string) => wrapper.get(`[data-shared-item="${key}"] [data-tile-meta]`).text();
    expect(meta('a')).toContain('Анна');
    expect(meta('x')).not.toContain('Анна');
    expect(wrapper.get('[data-shared-item="x"]').classes()).toContain('is-unavailable');
  });

  it('keeps «Убрать» on a shut tile in the «Папки» view', async () => {
    setSpacesLayout('tree');
    incomingMock.mockResolvedValue({ items: [item('x', { status: 'revoked' })], total: 1, truncated: false });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    await wrapper.get('[data-tree-node="owner:o1"]').trigger('dblclick');
    await flushPromises();
    await wrapper.get('[data-shared-remove]').trigger('click');
    await flushPromises();
    expect(removeMock).toHaveBeenCalledWith('m-x');
  });

  describe('single filter button: search-bar facets', () => {
    async function mountWithFacets() {
      incomingMock.mockResolvedValue({
        items: [
          item('a', { albums: [{ id: 'z', name: 'Зима' }], role: 'editor', owner: { id: 'o1', name: 'Анна' } }),
          item('b', { role: 'viewer', owner: { id: 'o2', name: 'Борис' }, targetType: 'text-document', kind: 'text-document' }),
          item('c', { role: 'viewer', owner: { id: 'o2', name: 'Борис' } }),
        ],
        total: 3, truncated: false,
      });
      const onFacets = vi.fn();
      const wrapper = mount(DashboardShared, { props: { query: '', onFacets } });
      await flushPromises();
      const binding = () => onFacets.mock.calls[onFacets.mock.calls.length - 1]![0] as { groups: Array<{ key: string; options: Array<{ key: string; label: string; count?: number; active: boolean }> }>; toggle: (g: string, o: string) => void; reset: () => void };
      return { wrapper, binding };
    }

    it('renders exactly one sort button and no own filter button', async () => {
      const { wrapper } = await mountWithFacets();
      expect(wrapper.findAll('[data-testid="sort-pill"]')).toHaveLength(1);
      expect(wrapper.find('[data-space-filter-trigger]').exists()).toBe(false);
    });

    it('publishes Spaces / Owner / Rights / Type facets with counts', async () => {
      const { binding } = await mountWithFacets();
      const groups = binding().groups;
      expect(groups.map((g) => g.key)).toEqual(['spaces', 'owners', 'roles', 'types']);
      const spaces = groups[0]!.options;
      expect(spaces.find((o) => o.key === '__none__')).toMatchObject({ label: 'Вне Space', count: 2 });
      expect(spaces.find((o) => o.key === 'z')).toMatchObject({ label: 'Зима', count: 1 });
      expect(groups[1]!.options.map((o) => [o.label, o.count])).toEqual([['Анна', 1], ['Борис', 2]]);
      expect(groups[2]!.options.map((o) => [o.key, o.count])).toEqual([['editor', 1], ['viewer', 2]]);
      expect(groups[3]!.options.map((o) => [o.key, o.count])).toEqual([['canva', 2], ['document', 1]]);
    });

    it('toggling a facet narrows the feed and reset restores it', async () => {
      const { wrapper, binding } = await mountWithFacets();
      binding().toggle('roles', 'editor');
      await flushPromises();
      expect(wrapper.findAll('[data-shared-item]').map((el) => el.attributes('data-shared-item'))).toEqual(['a']);
      expect(binding().groups.find((g) => g.key === 'roles')!.options.find((o) => o.key === 'editor')!.active).toBe(true);
      binding().reset();
      await flushPromises();
      expect(wrapper.findAll('[data-shared-item]')).toHaveLength(3);
    });

    it('filters live by the search-bar query', async () => {
      const { wrapper } = await mountWithFacets();
      await wrapper.setProps({ query: 'title b' });
      expect(wrapper.findAll('[data-shared-item]').map((el) => el.attributes('data-shared-item'))).toEqual(['b']);
    });

    it('withdraws its facets on unmount', async () => {
      const onFacets = vi.fn();
      incomingMock.mockResolvedValue({ items: [], total: 0, truncated: false });
      const wrapper = mount(DashboardShared, { props: { onFacets } });
      await flushPromises();
      wrapper.unmount();
      expect(onFacets).toHaveBeenLastCalledWith(null);
    });
  });
});
