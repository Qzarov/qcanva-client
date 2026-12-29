// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api/drive', async (original) => ({
  ...(await original<typeof import('../../api/drive')>()),
  driveApi: {
    getFolderItems: vi.fn().mockResolvedValue({ items: [{ id: 'p1' }] }),
    getThumbLinks: vi.fn().mockResolvedValue({ links: { p1: { status: 'ready', url: 'https://cdn.example/p1.webp' } } }),
  },
}));

import FeedTreeTiles from './FeedTreeTiles.vue';
import { runBackHandlers } from '../../composables/useBackHandler';
import { resetFolderCovers } from '../../composables/useFolderCovers';
import type { FeedTreeNode } from '../../dashboard/feed-tree';

enableAutoUnmount(afterEach);
afterEach(resetFolderCovers);

const leaf = (name: string, extra: Partial<FeedTreeNode> = {}): FeedTreeNode => (
  { key: name, selectKey: `s:${name}`, kind: 'canvas', name, isBranch: false, raw: null, ...extra }
);
const folder = (name: string, extra: Partial<FeedTreeNode> = {}): FeedTreeNode => (
  { key: name, selectKey: `folder:${name}`, kind: 'folder', name, isBranch: true, raw: null, ...extra }
);

function mountTiles(nodes: FeedTreeNode[], extra: Record<string, unknown> = {}) {
  const w = mount(FeedTreeTiles, {
    attachTo: document.body,
    props: {
      nodes,
      selectedKeys: [] as string[],
      rootLabel: 'Root',
      'onUpdate:selectedKeys': (keys: string[]) => { void w.setProps({ selectedKeys: keys }); },
      ...extra,
    },
  });
  return w;
}
type Wrapper = ReturnType<typeof mountTiles>;
const tile = (w: Wrapper, key: string) => w.get(`[data-tree-node="${key}"]`);
const keys = (w: Wrapper) => w.findAll('[data-tree-node]').map((t) => t.attributes('data-tree-node'));
const crumbs = (w: Wrapper) => w.findAll('[data-tiles-crumb]').map((c) => c.text());

// «Папки» remember the open folder per history entry, and a test file shares one entry.
afterEach(() => { window.history.replaceState(null, ''); window.sessionStorage.clear(); });

describe('FeedTreeTiles', () => {
  it('opens the same folder when its history entry is shown again, and the root in a new one', async () => {
    const nodes = () => [folder('dir', { loadChildren: vi.fn().mockResolvedValue([leaf('in')]) })];
    const first = mountTiles(nodes());
    await tile(first, 'dir').trigger('keydown', { key: 'Enter' });
    await flushPromises();
    first.unmount();

    // The list of the way down arrives after the view: the way is not cut short meanwhile.
    const back = mountTiles([]);
    await flushPromises();
    await back.setProps({ nodes: nodes() });
    await flushPromises();
    expect(keys(back)).toEqual(['in']);
    expect(crumbs(back)).toEqual(['Root', 'dir']);
    back.unmount();

    window.history.pushState({}, '');
    expect(keys(mountTiles(nodes()))).toEqual(['dir']);
  });

  it('shows one level: folders first, then objects in the given order', () => {
    const w = mountTiles([leaf('a'), folder('dir', { children: [], count: 2 }), leaf('b')], {
      compare: (x: FeedTreeNode, y: FeedTreeNode) => y.name.localeCompare(x.name),
    });
    expect(keys(w)).toEqual(['dir', 'b', 'a']);
    expect(tile(w, 'dir').get('[data-tile-meta]').text()).toBe('2 объекта');
    expect(crumbs(w)).toEqual(['Root']);
  });

  it('Enter puts the focus on the first tile inside, and Back clears a selection before it goes up', async () => {
    const w = mountTiles([folder('dir', { children: [leaf('in')] })]);
    await tile(w, 'dir').trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(document.activeElement?.getAttribute('data-tree-node')).toBe('in');
    await w.setProps({ selectedKeys: ['s:in'] });
    runBackHandlers();
    await flushPromises();
    expect(w.props('selectedKeys')).toEqual([]);
    expect(keys(w)).toEqual(['in']);
    runBackHandlers();
    await flushPromises();
    expect(keys(w)).toEqual(['dir']);
  });

  it('walks into a folder on double click, back by the crumbs and by Backspace', async () => {
    const load = vi.fn().mockResolvedValue([leaf('inside')]);
    const w = mountTiles([folder('dir', { loadChildren: load }), leaf('a')]);
    await tile(w, 'dir').trigger('click');
    expect(tile(w, 'dir').attributes('data-selected')).toBe('true');
    expect(load).not.toHaveBeenCalled();
    await tile(w, 'dir').trigger('dblclick');
    await flushPromises();
    expect(keys(w)).toEqual(['inside']);
    expect(crumbs(w)).toEqual(['Root', 'dir']);
    // Nothing hidden stays selected.
    expect(w.props('selectedKeys')).toEqual([]);
    expect(w.emitted('children-loaded')).toHaveLength(1);
    await w.get('button[data-tiles-crumb]').trigger('click');
    await flushPromises();
    expect(keys(w)).toEqual(['dir', 'a']);
    await tile(w, 'dir').trigger('keydown', { key: 'Enter' });
    await flushPromises();
    await tile(w, 'inside').trigger('keydown', { key: 'Backspace' });
    await flushPromises();
    expect(keys(w)).toEqual(['dir', 'a']);
  });

  it('answers the system Back only while a folder is open', async () => {
    const w = mountTiles([folder('dir', { children: [leaf('inside')] })]);
    expect(runBackHandlers()).toBe(false);
    await tile(w, 'dir').trigger('dblclick');
    await flushPromises();
    expect(runBackHandlers()).toBe(true);
    await flushPromises();
    expect(keys(w)).toEqual(['dir']);
    expect(runBackHandlers()).toBe(false);
  });

  it('shows loading, an error with retry, and an empty folder', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue([]);
    const w = mountTiles([folder('dir', { loadChildren: load })]);
    await tile(w, 'dir').trigger('dblclick');
    await flushPromises();
    expect(w.find('[data-tiles-status="error"]').exists()).toBe(true);
    await w.get('[data-tree-retry]').trigger('click');
    await flushPromises();
    expect(w.find('[data-tiles-status="empty"]').exists()).toBe(true);
  });

  it('falls back to the nearest level when the open folder is gone after a reload', async () => {
    const inner = folder('inner', { children: [leaf('deep')] });
    const w = mountTiles([folder('dir', { children: [inner] })]);
    await tile(w, 'dir').trigger('dblclick');
    await flushPromises();
    await tile(w, 'inner').trigger('dblclick');
    await flushPromises();
    await w.setProps({ nodes: [folder('dir', { children: [leaf('other')] })] });
    await flushPromises();
    expect(crumbs(w)).toEqual(['Root', 'dir']);
    expect(keys(w)).toEqual(['other']);
  });

  it('lists matches flat with where they lie while searching', async () => {
    const w = mountTiles([folder('dir', { children: [leaf('found')] })], { expandMatches: true });
    expect(keys(w)).toEqual(['found']);
    expect(tile(w, 'found').get('[data-tile-path]').text()).toBe('dir');
    await w.setProps({ expandMatches: false });
    expect(keys(w)).toEqual(['dir']);
  });

  it('opens an object, asks for the menu by ⋯ and picks up folder covers', async () => {
    const w = mountTiles([folder('dir', { children: [] }), leaf('a')]);
    await flushPromises();
    await vi.waitFor(() => expect(w.find('.q-tile-covers img').exists()).toBe(true));
    expect(tile(w, 'dir').get('img').attributes('src')).toBe('https://cdn.example/p1.webp');
    await tile(w, 'a').trigger('dblclick');
    expect(w.emitted('open')![0]![0]).toMatchObject({ key: 'a' });
    await tile(w, 'a').get('[data-feed-card-menu]').trigger('click');
    expect(w.emitted('node-contextmenu')![0]![0]).toMatchObject({ key: 'a' });
    expect(w.props('selectedKeys')).toEqual(['s:a']);
  });
});

describe('FeedTreeTiles groups', () => {
  const grouper = (leaves: readonly FeedTreeNode[]) => [
    { key: 'g2', title: 'Вторые', nodes: leaves.filter((n) => n.name === 'b') },
    { key: 'g1', title: 'Первые', nodes: leaves.filter((n) => n.name !== 'b') },
  ];

  it('heads the groups of the section, folders inside them, and selects across them in that order', async () => {
    const w = mountTiles([folder('dir', { children: [] }), leaf('a'), leaf('b')], { grouper });
    expect(w.findAll('.tiles-group-head').map((h) => h.text())).toEqual(['Вторые1', 'Первые2']);
    expect(keys(w)).toEqual(['b', 'dir', 'a']);
    expect(w.findAll('[data-feed-group]').map((s) => s.attributes('data-feed-group'))).toEqual(['g2', 'g1']);
    expect((w.emitted('groups')!.slice(-1)[0]![0] as unknown[]).length).toBe(2);
    await tile(w, 'b').trigger('click', { ctrlKey: true });
    await tile(w, 'a').trigger('click', { shiftKey: true });
    expect(w.props('selectedKeys')).toEqual(['s:b', 'folder:dir', 's:a']);
  });
});
