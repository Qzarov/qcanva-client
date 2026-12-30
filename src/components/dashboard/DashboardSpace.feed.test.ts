// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardSpace from './DashboardSpace.vue';
import FeedTreeView from './FeedTreeView.vue';
import type { FeedFacetsBinding } from './feedFacets';
import { driveApi } from '../../api/drive';
import { spacesApi, type SpaceFeedItem } from '../../api/spaces';
import { resetSpaceFeedViewState } from '../../composables/useSpaceFeedView';

const tree = vi.hoisted(() => ({ spaceChildren: vi.fn(), allSpaceItems: vi.fn() }));

vi.mock('../../composables/useFeedTree', () => ({
  allSpaceItems: tree.allSpaceItems,
  useFeedTree: () => ({ spaceChildren: tree.spaceChildren }),
}));
vi.mock('../../api/spaces', () => ({
  spacesApi: { get: vi.fn(), feed: vi.fn(), feedTypes: vi.fn().mockResolvedValue({ types: [] }) },
}));
vi.mock('../../api/drive', async () => {
  const actual = await vi.importActual<typeof import('../../api/drive')>('../../api/drive');
  return { ...actual, driveApi: { ...actual.driveApi, getThumbLinks: vi.fn().mockResolvedValue({ links: {} }) } };
});
vi.mock('../../composables/useYandexDisk', () => ({
  useYandexDisk: () => ({ status: { value: null }, load: vi.fn().mockResolvedValue(null) }),
}));
vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({ spaces: { value: [] }, loaded: { value: true }, load: vi.fn().mockResolvedValue([]) }),
}));

const access = vi.hoisted(() => ({ listeners: new Set<() => void>() }));
vi.mock('../../notifications/useNotifications', () => ({
  onAccessChanged: (cb: () => void) => { access.listeners.add(cb); return () => access.listeners.delete(cb); },
}));
const accessChanged = () => [...access.listeners].forEach((cb) => cb());

enableAutoUnmount(afterEach);

const me = { id: 'u1', name: 'Me' };
const item = (key: string, over: Partial<SpaceFeedItem> = {}): SpaceFeedItem => ({
  key: `q:canvas:${key}`, sourceId: null, origin: 'qspace', kind: 'canvas', id: key, path: null, name: key, mime: null,
  mediaType: null, size: null, updatedAt: '2026-11-05T10:00:00Z', addedBy: me, owner: me, previewUrl: null, ...over,
});
const inSource = item('inside', { sourceId: 'src-q' });
const direct = item('loose');

function setup(pages: SpaceFeedItem[][] = [[inSource, direct]]) {
  vi.mocked(spacesApi.get).mockResolvedValue({
    id: 'space-1', name: 'Team', role: 'owner', owner: { ...me, email: '' }, members: [],
    sources: [{ id: 'src-q', kind: 'qspace', title: 'Work', folderId: 'folder-a', yandexPath: null, addedBy: me, syncedAt: null, syncError: null, itemCount: 1 }],
    createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-07T10:00:00Z',
  });
  vi.mocked(spacesApi.feed).mockImplementation(async (_id, opts = {}) => {
    const page = opts.offset ?? 0;
    return { items: pages[page] ?? [], offset: page, limit: 200, nextOffset: page + 1 < pages.length ? page + 1 : null };
  });
}

async function mountSpace(props: Record<string, unknown> = {}) {
  const wrapper = mount(DashboardSpace, {
    props: {
      spaceId: 'space-1', viewMode: 'grid', meId: 'u1', folderOptions: [], hierarchical: true, hideHeader: true, layout: 'feed', ...props,
    },
  });
  await flushPromises();
  return wrapper;
}
type Wrapper = Awaited<ReturnType<typeof mountSpace>>;
const last = (w: Wrapper, event: string) => {
  const all = w.emitted(event)!;
  return all[all.length - 1] as unknown[] | undefined;
};
const binding = (w: Wrapper) => last(w, 'facets')![0] as FeedFacetsBinding;
const facet = (w: Wrapper, key: string) => binding(w).groups.find((g) => g.key === key);
const cards = (w: Wrapper) => w.findAll('[data-space-item]').map((c) => c.attributes('data-space-item'));
const tags = new Map([['canvas:inside', ['Alpha']]]);

describe('DashboardSpace feed', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetSpaceFeedViewState();
    tree.spaceChildren.mockResolvedValue([]);
  });

  it.each([true, false])('shows loading on source change only when the folder is filtered out (%s)', async (hideFolder) => {
    setup([[]]);
    const wrapper = await mountSpace({ query: hideFolder ? 'unmatched' : '' });
    vi.mocked(spacesApi.feed).mockReturnValueOnce(new Promise(() => {}));
    await wrapper.setProps({ sourceFilterId: 'src-q' });
    expect(wrapper.find('.space-feed-root [role="status"]').exists()).toBe(hideFolder);
  });

  it('leaves the Space with a word when access is taken away, on opening and on an open page', async () => {
    setup();
    const w = await mountSpace();
    accessChanged();
    await flushPromises();
    expect(w.emitted('gone')).toBeUndefined();
    vi.mocked(spacesApi.get).mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    accessChanged();
    await flushPromises();
    expect(w.emitted('gone')).toHaveLength(1);
    expect(last(w, 'feedback')).toEqual(['error', 'Этот Space закрыт для вас или удалён']);

    const opened = await mountSpace();
    expect(opened.emitted('gone')).toHaveLength(1);
    expect(last(opened, 'feedback')).toEqual(['error', 'Этот Space закрыт для вас или удалён']);
  });

  it('says nothing about a Space the person has already left for another screen', async () => {
    setup();
    const w = await mountSpace();
    let refuse!: (err: unknown) => void;
    vi.mocked(spacesApi.get).mockReturnValue(new Promise((_, reject) => { refuse = reject; }));
    accessChanged();
    w.unmount();
    refuse(Object.assign(new Error('Not found'), { status: 404 }));
    await flushPromises();
    expect(w.emitted('gone')).toBeUndefined();
  });

  it('keeps the open page when the check itself fails', async () => {
    setup();
    const w = await mountSpace();
    vi.mocked(spacesApi.get).mockRejectedValue(new Error('Failed to fetch'));
    accessChanged();
    await flushPromises();
    expect(w.emitted('gone')).toBeUndefined();
    expect(w.emitted('feedback')).toBeUndefined();
  });

  it('keeps folder tiles on top and lists every object, attached folders included', async () => {
    setup();
    const w = await mountSpace();
    expect(cards(w).sort()).toEqual(['q:canvas:inside', 'q:canvas:loose']);
    expect(w.find('[data-feed-group]').exists()).toBe(true);
    await w.get('[data-space-folder="folder-a"]').trigger('dblclick');
    expect(w.emitted('navigate-space-folder')![0]).toEqual([{ folderId: 'folder-a', yandexSourceId: null, yandexSubpath: null }]);
  });

  it('narrows by tag chosen in the search bar, hiding folder tiles; a chip resets it', async () => {
    setup();
    const w = await mountSpace({ resourceTags: tags });
    expect(facet(w, 'tags')!.options).toEqual([{ key: 'alpha', label: 'Alpha', count: 1, active: false }]);
    binding(w).toggle('tags', 'alpha');
    await flushPromises();
    expect(cards(w)).toEqual(['q:canvas:inside']);
    expect(w.find('[data-space-folder]').exists()).toBe(false);
    expect(facet(w, 'tags')!.options[0]!.active).toBe(true);
    await w.get('[data-space-filter-chip="tags:alpha"]').trigger('click');
    expect(cards(w)).toHaveLength(2);
  });

  it('adds a person asked for to the ones already chosen, leaving the other filters alone', async () => {
    const bob = { id: 'u2', name: 'Bob' };
    setup([[inSource, direct, item('bobs', { addedBy: bob, owner: bob })]]);
    const w = await mountSpace({ resourceTags: tags });
    const view = w.vm as unknown as { showPerson: (id: string) => void };
    view.showPerson('u2');
    await flushPromises();
    expect(cards(w)).toEqual(['q:canvas:bobs']);
    view.showPerson('u1');
    view.showPerson('u2');
    await flushPromises();
    expect(cards(w)).toHaveLength(3);
    expect(w.findAll('[data-space-filter-chip]').map((chip) => chip.attributes('data-space-filter-chip'))).toEqual(['addedBy:u2', 'addedBy:u1']);
    await w.get('[data-space-filter-chip="addedBy:u2"]').trigger('click');
    expect(cards(w).sort()).toEqual(['q:canvas:inside', 'q:canvas:loose']);
    binding(w).toggle('tags', 'alpha');
    view.showPerson('u2');
    await flushPromises();
    expect(w.findAll('[data-space-filter-chip]').map((chip) => chip.attributes('data-space-filter-chip'))).toEqual(['tags:alpha', 'addedBy:u1', 'addedBy:u2']);
  });

  it('reads tags of boards stored as interactive-template', async () => {
    setup([[item('b1', { key: 'q:board:b1', kind: 'board' }), direct]]);
    const w = await mountSpace({ resourceTags: new Map([['interactive-template:b1', ['Plan']]]) });
    binding(w).toggle('tags', 'plan');
    await flushPromises();
    expect(cards(w)).toEqual(['q:board:b1']);
  });

  it('emits facets with counts, drops groups that cannot narrow, and null on unmount', async () => {
    setup([[inSource, direct, item('pic.png', { key: 'q:file:p', kind: 'file', mime: 'image/png' })]]);
    const w = await mountSpace();
    expect(facet(w, 'types')!.options.map((o) => [o.key, o.count])).toEqual([['canva', 2], ['image', 1]]);
    expect(facet(w, 'source')!.options.map((o) => [o.key, o.count])).toEqual([['src-q', 1], ['direct', 2]]);
    expect(facet(w, 'addedBy')).toBeUndefined();
    expect(facet(w, 'owner')).toBeUndefined();
    w.unmount();
    expect(last(w, 'facets')).toEqual([null]);
  });

  it('reads an attached Yandex folder once while going through its subfolders, and again after a reload', async () => {
    setup([[]]);
    const details = await spacesApi.get('space-1');
    vi.mocked(spacesApi.get).mockResolvedValue({
      ...details,
      sources: [{ ...details.sources[0]!, id: 'src-y', kind: 'yandex', title: 'Trip', folderId: null, yandexPath: '/Trip', syncedAt: '2026-12-27T08:00:00Z', itemCount: 2 }],
    });
    const file = (path: string) => item(path, { key: `y:src-y:${path}`, sourceId: 'src-y', origin: 'yandex', kind: 'file', id: null, path });
    tree.allSpaceItems.mockResolvedValue([file('/Trip/a.txt'), file('/Trip/Day/b.txt')]);

    const w = await mountSpace({ activeYandexSourceId: 'src-y', activeYandexSubpath: '' });
    expect(cards(w)).toEqual(['y:src-y:/Trip/a.txt']);
    await w.setProps({ activeYandexSubpath: 'Day' });
    await flushPromises();
    expect(cards(w)).toEqual(['y:src-y:/Trip/Day/b.txt']);
    expect(tree.allSpaceItems).toHaveBeenCalledTimes(1);

    await (w.vm as unknown as { reload: () => Promise<void> }).reload();
    await flushPromises();
    expect(tree.allSpaceItems).toHaveBeenCalledTimes(2);

    // Links in the list expire, and only a new request makes the hub look at the Disk again.
    const later = Date.now() + 4 * 60_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
    await w.setProps({ activeYandexSubpath: '' });
    await flushPromises();
    clock.mockRestore();
    expect(tree.allSpaceItems).toHaveBeenCalledTimes(3);
  });

  it('stops loading by itself at 2060 objects, as many as before the pages grew', async () => {
    setup();
    let loaded = 0;
    vi.mocked(spacesApi.feed).mockImplementation(async (_id, opts = {}) => {
      const limit = opts.limit ?? 60;
      loaded = (opts.offset ?? 0) + limit;
      return { items: Array.from({ length: limit }, (_, i) => item(`n${(opts.offset ?? 0) + i}`)), offset: opts.offset ?? 0, limit, nextOffset: loaded };
    });
    await mountSpace({ viewMode: 'table' });
    await vi.waitFor(() => expect(loaded).toBe(2060), { timeout: 15_000 });
    await flushPromises();
    expect(vi.mocked(spacesApi.feed).mock.calls.map(([, opts]) => opts?.limit)).toEqual([undefined, 1000, 1000]);
  }, 30_000);

  it('asks for pictures in portions the hub accepts', async () => {
    const pictures = Array.from({ length: 520 }, (_, i) => item(`p${i}.png`, { key: `q:file:p${i}`, kind: 'file', mime: 'image/png' }));
    setup([[direct], pictures]);
    await mountSpace();
    const asked = vi.mocked(driveApi.getThumbLinks).mock.calls.map(([ids]) => ids);
    expect(Math.max(...asked.map((ids) => ids.length))).toBeLessThanOrEqual(500);
    expect(new Set(asked.flat()).size).toBe(520);
  }, 20_000);

  it('loads further pages so a tag filter reaches them', async () => {
    setup([[direct], [inSource]]);
    const w = await mountSpace({ resourceTags: tags });
    expect(spacesApi.feed).toHaveBeenCalledWith('space-1', expect.objectContaining({ offset: 1, limit: 1000 }));
    binding(w).toggle('tags', 'alpha');
    await flushPromises();
    expect(cards(w)).toEqual(['q:canvas:inside']);
  });

  it('keeps tree selection keys equal to the dashboard ones and reports opened branches', async () => {
    setup([[direct]]);
    tree.spaceChildren.mockResolvedValue([
      { key: 'src', kind: 'folder', name: 'Work', isBranch: true, raw: { folderId: 'folder-a', spaceId: 'space-1' }, loadChildren: async () => [] },
      { key: 'leaf', selectKey: 'x', kind: 'canvas', name: 'loose', isBranch: false, raw: { item: direct } },
    ]);
    const w = await mountSpace({ layout: 'tree', viewMode: 'table' });
    const view = w.getComponent(FeedTreeView);
    const nodes = view.props('nodes');
    expect(nodes.map((n) => n.selectKey)).toEqual(['source:src-q', 'q:canvas:loose']);
    expect(w.find('[data-testid="sort-pill"]').exists()).toBe(false);
    view.vm.$emit('update:selectedKeys', ['q:canvas:inside']);
    view.vm.$emit('children-loaded', [{ key: 'c', kind: 'canvas', name: 'inside', isBranch: false, raw: { item: inSource } }]);
    await flushPromises();
    expect(last(w, 'update:selectedKeys')).toEqual([['q:canvas:inside']]);
    expect((last(w, 'items')![0] as SpaceFeedItem[]).map((i) => i.key).sort()).toEqual(['q:canvas:inside', 'q:canvas:loose']);
    view.vm.$emit('open', nodes[0]!);
    expect(w.emitted('navigate-space-folder')![0]).toEqual([{ folderId: 'folder-a', yandexSourceId: null, yandexSubpath: null }]);
  });

  it('shows folder tiles in the «Папки» view when the objects are tiles, with no layout toggle of its own', async () => {
    tree.spaceChildren.mockResolvedValue([
      { key: 'src', selectKey: 'source:src-q', kind: 'folder', name: 'Work', isBranch: true, count: 1, children: [], raw: { folderId: 'folder-a' } },
    ]);
    setup();
    const w = await mountSpace({ layout: 'tree' });
    expect(w.find('[data-feed-tree-tiles] [data-tree-node="src"]').exists()).toBe(true);
    expect(w.findComponent(FeedTreeView).exists()).toBe(false);
    expect(w.find('[data-feed-layout]').exists()).toBe(false);
    expect(w.find('[data-testid="sort-pill"]').exists()).toBe(true);
  });

  it('opens an object saved from a link where the hub says, not as a document of its own', async () => {
    const saved = (key: string, over: Partial<SpaceFeedItem>) => item(key, { key, mountId: key, via: 'link', status: 'active', ...over });
    setup([[
      saved('folder', { kind: 'folder', openUrl: '/s/tok' }),
      saved('photo', { kind: 'file', mime: 'image/png', mediaType: 'image', openUrl: '/s/pic' }),
      saved('gone', { kind: 'folder', status: 'revoked', openUrl: null }),
      saved('granted', { kind: 'file', via: 'grant', mime: 'image/png', mediaType: 'image', openUrl: '/dashboard?file=granted' }),
    ]]);
    const w = await mountSpace();
    for (const key of ['folder', 'photo', 'gone', 'granted']) await w.get(`[data-space-item="${key}"]`).trigger('dblclick');
    expect(w.emitted('open-path')).toEqual([['/s/tok'], ['/s/pic']]);
    expect(w.emitted('open')).toBeUndefined();
    expect(last(w, 'feedback')![0]).toBe('error');
    // A picture shared with the account opens in the viewer, as before.
    expect((last(w, 'open-media')![0] as unknown[])).toHaveLength(1);
  });

  it('offers for an object open by link only what the link allows', async () => {
    setup([[item('doc', { key: 'doc', mountId: 'doc', via: 'link', status: 'active', openUrl: '/s/tok' })]]);
    const w = await mountSpace();
    await w.get('[data-space-item="doc"]').trigger('contextmenu');
    const menu = w.getComponent({ name: 'ExplorerContextMenu' }).props() as Record<string, unknown>;
    expect([menu.canShare, menu.canAlbum, menu.canDownload]).toEqual([false, false, false]);
  });

  it('puts who added an object and when on its tile, and counts a folder', async () => {
    setup();
    const w = await mountSpace();
    expect(w.get('[data-space-item="q:canvas:loose"] [data-tile-meta]').text()).toMatch(/^Me · 5 /);
    expect(w.get('[data-space-folder="folder-a"] [data-tile-meta]').text()).toContain('1 объект');
  });
});
