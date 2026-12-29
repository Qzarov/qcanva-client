// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import FeedTreeView from './FeedTreeView.vue';
import type { FeedTreeNode } from '../../dashboard/feed-tree';

const leaf = (name: string, extra: Partial<FeedTreeNode> = {}): FeedTreeNode => (
  { key: name, selectKey: `s:${name}`, kind: 'file', name, isBranch: false, raw: null, ...extra }
);
const branch = (name: string, loadChildren: () => Promise<FeedTreeNode[]>, extra: Partial<FeedTreeNode> = {}): FeedTreeNode => (
  { key: name, selectKey: `s:${name}`, kind: 'folder', name, isBranch: true, loadChildren, raw: null, ...extra }
);

let wrapper: VueWrapper | null = null;
afterEach(() => { wrapper?.unmount(); wrapper = null; vi.useRealTimers(); });

/** Selection is kept by the parent, as in the app. */
function mountTree(nodes: FeedTreeNode[], extra: Record<string, unknown> = {}) {
  const w = mount(FeedTreeView, {
    attachTo: document.body,
    props: {
      nodes,
      selectedKeys: [] as string[],
      'onUpdate:selectedKeys': (keys: string[]) => { void w.setProps({ selectedKeys: keys }); },
      ...extra,
    },
  });
  wrapper = w;
  return w;
}
const row = (w: VueWrapper, key: string) => w.get(`[data-tree-node="${key}"]`);
const chevron = (w: VueWrapper, key: string) => row(w, key).get('button.tree-chevron');
const names = (w: VueWrapper) => w.findAll('[role="treeitem"] .tree-label').map((n) => n.text());
const selected = (w: VueWrapper) => w.findAll('[role="treeitem"][data-selected="true"]').map((r) => r.attributes('data-tree-node'));
const press = async (w: VueWrapper, key: string, pressed: string, init: Record<string, unknown> = {}) => {
  await row(w, key).trigger('keydown', { key: pressed, ...init });
  await flushPromises();
};

// «Папки» remember the open folder per history entry, and a test file shares one entry.
afterEach(() => { window.history.replaceState(null, ''); window.sessionStorage.clear(); });

describe('FeedTreeView', () => {
  it('loads a folder once, keeps it cached and shows the loading row meanwhile', async () => {
    let resolve!: (nodes: FeedTreeNode[]) => void;
    const load = vi.fn(() => new Promise<FeedTreeNode[]>((r) => { resolve = r; }));
    const w = mountTree([branch('dir', load)]);
    await chevron(w, 'dir').trigger('click');
    expect(w.find('[data-tree-status="loading"]').exists()).toBe(true);
    // Closing and opening again while it loads must not start a second request.
    await chevron(w, 'dir').trigger('click');
    await chevron(w, 'dir').trigger('click');
    expect(load).toHaveBeenCalledTimes(1);
    resolve([leaf('a')]);
    await flushPromises();
    expect(names(w)).toEqual(['dir', 'a']);
    expect(row(w, 'a').attributes('aria-level')).toBe('2');
    expect(w.emitted('children-loaded')).toHaveLength(1);
    await chevron(w, 'dir').trigger('click');
    await chevron(w, 'dir').trigger('click');
    expect(load).toHaveBeenCalledTimes(1);
    expect(names(w)).toEqual(['dir', 'a']);
  });

  it('offers a retry after a failure and says when a folder is empty', async () => {
    const load = vi.fn<() => Promise<FeedTreeNode[]>>().mockRejectedValueOnce(new Error('no')).mockResolvedValue([]);
    const w = mountTree([branch('dir', load)]);
    await chevron(w, 'dir').trigger('click');
    await flushPromises();
    await w.get('[data-tree-retry]').trigger('click');
    await flushPromises();
    expect(load).toHaveBeenCalledTimes(2);
    expect(w.find('[data-tree-status="empty"]').exists()).toBe(true);
  });

  it('keeps a branch open across a reload of the list and refreshes its rows', async () => {
    const w = mountTree([branch('dir', async () => [leaf('old')])]);
    await chevron(w, 'dir').trigger('click');
    await flushPromises();
    let resolve!: (nodes: FeedTreeNode[]) => void;
    await w.setProps({ nodes: [branch('dir', () => new Promise<FeedTreeNode[]>((r) => { resolve = r; }))] });
    expect(names(w)).toEqual(['dir', 'old']);
    resolve([leaf('new')]);
    await flushPromises();
    expect(names(w)).toEqual(['dir', 'new']);

    w.findComponent(FeedTreeView).vm.collapseAll();
    await flushPromises();
    expect(names(w)).toEqual(['dir']);
  });

  it('selects with click, Ctrl and Shift, and marks every occurrence of one object', async () => {
    const w = mountTree([leaf('a'), leaf('b'), leaf('c'), leaf('a2', { selectKey: 's:a' })]);
    await row(w, 'a').trigger('click');
    expect(selected(w)).toEqual(['a', 'a2']);
    await row(w, 'c').trigger('click', { shiftKey: true });
    expect(selected(w)).toEqual(['a', 'a2', 'b', 'c']);
    await row(w, 'b').trigger('click', { ctrlKey: true });
    expect(selected(w)).toEqual(['a', 'a2', 'c']);
  });

  it('opens a file and toggles a folder by double click, never a disabled one', async () => {
    const w = mountTree([branch('dir', async () => [leaf('in')]), leaf('a'), leaf('closed', { disabled: true })]);
    await row(w, 'a').trigger('dblclick');
    await row(w, 'closed').trigger('dblclick');
    expect(w.emitted('open')).toHaveLength(1);
    await row(w, 'dir').trigger('dblclick');
    await flushPromises();
    expect(names(w)).toContain('in');
  });

  it('selects only the right-clicked row unless it is already selected', async () => {
    const w = mountTree([leaf('a'), leaf('b'), leaf('c')]);
    await row(w, 'a').trigger('click');
    await row(w, 'b').trigger('click', { ctrlKey: true });
    await row(w, 'a').trigger('contextmenu');
    expect(selected(w)).toEqual(['a', 'b']);
    await row(w, 'c').trigger('contextmenu');
    expect(selected(w)).toEqual(['c']);
    const events = w.emitted('node-contextmenu')!;
    expect(events).toHaveLength(2);
    expect((events[1]![1] as MouseEvent).defaultPrevented).toBe(true);
  });

  it('opens on a touch tap, selects on a long press, then taps toggle', async () => {
    vi.useFakeTimers();
    const w = mountTree([leaf('a'), leaf('b')]);
    const fire = async (key: string, type: string) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'pointerType', { value: 'touch' });
      row(w, key).element.dispatchEvent(event);
      await w.vm.$nextTick();
    };
    await fire('a', 'click');
    expect(w.emitted('open')).toHaveLength(1);
    await fire('a', 'pointerdown');
    vi.advanceTimersByTime(500);
    await fire('a', 'pointerup');
    await fire('a', 'click');
    expect(selected(w)).toEqual(['a']);
    await fire('b', 'click');
    expect(selected(w)).toEqual(['a', 'b']);
    expect(w.emitted('open')).toHaveLength(1);
  });

  it('is driven by the keyboard with a single tab stop', async () => {
    const w = mountTree([branch('dir', async () => [leaf('in')]), leaf('zed')]);
    expect(w.findAll('[tabindex="0"]')).toHaveLength(1);
    await press(w, 'dir', 'ArrowRight');
    expect(row(w, 'dir').attributes('aria-expanded')).toBe('true');
    expect(row(w, 'in').classes()).not.toContain('is-reveal');
    await press(w, 'dir', 'ArrowRight');
    expect(document.activeElement).toBe(row(w, 'in').element);
    await press(w, 'in', ' ');
    expect(selected(w)).toEqual(['in']);
    await press(w, 'in', 'ArrowLeft');
    expect(document.activeElement).toBe(row(w, 'dir').element);
    await press(w, 'dir', 'ArrowLeft');
    expect(names(w)).toEqual(['dir', 'zed']);
    await press(w, 'dir', 'z');
    expect(document.activeElement).toBe(row(w, 'zed').element);
    await press(w, 'zed', 'Enter');
    expect(w.emitted('open')).toHaveLength(1);
    await press(w, 'zed', 'Home');
    expect(document.activeElement).toBe(row(w, 'dir').element);
    expect(w.findAll('[tabindex="0"]')).toHaveLength(1);
  });

  it('draws about two thousand rows', async () => {
    const children = Array.from({ length: 2000 }, (_, i) => leaf(`f${i}`));
    const w = mountTree([branch('dir', async () => children)]);
    await chevron(w, 'dir').trigger('click');
    await flushPromises();
    expect(w.findAll('[role="treeitem"]')).toHaveLength(2001);
  }, 20000);
});

describe('FeedTreeView order inside folders', () => {
  beforeEach(() => localStorage.clear());

  it('sorts by a click on a heading, folders among the objects, and remembers the choice', async () => {
    const nodes = () => [leaf('a', { sizeBytes: 5 }), leaf('b', { sizeBytes: 50 }), branch('dir', async () => [])];
    const w = mountTree(nodes());
    expect(names(w)).toEqual(['a', 'b', 'dir']);
    await w.get('[data-sort-col="size"]').trigger('click');
    expect(names(w)).toEqual(['b', 'a', 'dir']);
    await w.get('[data-sort-col="size"]').trigger('click');
    expect(names(w)).toEqual(['a', 'b', 'dir']);
    await w.get('[data-sort-col="name"]').trigger('click');
    await w.get('[data-sort-col="name"]').trigger('click');
    expect(names(mountTree(nodes()))).toEqual(['dir', 'b', 'a']);
  });

  it('shows and sorts the section\'s own columns, empty cells last', async () => {
    const w = mountTree([leaf('a'), leaf('b'), leaf('c')], {
      columns: [{ key: 'who', label: 'Кто' }],
      cellOf: (node: FeedTreeNode) => ({ a: '', b: 'Яна', c: 'Аня' })[node.name] ?? '',
    });
    await w.get('[data-sort-col="who"]').trigger('click');
    expect(names(w)).toEqual(['c', 'b', 'a']);
    await w.get('[data-sort-col="who"]').trigger('click');
    expect(names(w)).toEqual(['b', 'c', 'a']);
  });
});

describe('FeedTreeView groups', () => {
  const titles = (w: VueWrapper) => w.findAll('[data-tree-group]').map((g) => g.text());

  it('splits a level, folders and files alike, by the sorted column and tells the section about them', async () => {
    localStorage.clear();
    const w = mountTree([leaf('beta'), leaf('alpha'), leaf('axe'), branch('dir', async () => [])]);
    expect(titles(w)).toEqual(['A2', 'B1', 'D1']);
    expect(names(w)).toEqual(['alpha', 'axe', 'beta', 'dir']);
    const groups = w.emitted('groups')!.slice(-1)[0]![0] as Array<{ key: string }>;
    expect(w.findAll('[data-feed-group]').map((g) => g.attributes('data-feed-group'))).toEqual(groups.map((g) => g.key));
    await w.get('[data-sort-col="size"]').trigger('click');
    expect(titles(w)).toEqual(['Без размера4']);
    // Arrows walk the objects only, a Shift range crosses the headings.
    await w.get('[data-sort-col="name"]').trigger('click');
    await press(w, 'axe', 'ArrowDown');
    expect(document.activeElement?.getAttribute('data-tree-node')).toBe('beta');
    localStorage.clear();
  });

  it('gives no headings to a level of Spaces or owners', () => {
    const w = mountTree([branch('one', async () => [], { heap: true }), branch('two', async () => [], { heap: true })]);
    expect(titles(w)).toEqual([]);
  });
});
