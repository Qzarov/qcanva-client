// @vitest-environment jsdom

import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runBackHandlers } from '../../composables/useBackHandler';
import PrioritySortBar from './PrioritySortBar.vue';
import { useI18n } from '../../composables/useI18n';
import { resetExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';

let wrapper: VueWrapper | null = null;
const last = (w: VueWrapper, ev: string) => {
  const all = w.emitted(ev)!;
  return all[all.length - 1];
};

const KEYS = [
  { key: 'name', label: 'Name', ascHint: 'A→Z', descHint: 'Z→A' },
  { key: 'date', label: 'Date', ascHint: 'Old first', descHint: 'New first' },
  { key: 'size', label: 'Size', ascHint: 'Small first', descHint: 'Large first' },
];

function setup(props: Record<string, unknown> = {}, slots: Record<string, unknown> = {}) {
  useI18n().setLocale('en');
  resetExplorerLayoutPrefs(true);
  wrapper = mount(PrioritySortBar, {
    props: { keys: KEYS, sort: [], defaultLabel: 'default', pillPrefix: 'Sort', ...props },
    slots: slots as never,
    attachTo: document.body,
  });
  return wrapper;
}

async function openMenu(w: VueWrapper) {
  await w.get('[data-testid="sort-pill"]').trigger('click');
  await nextTick();
}

describe('PrioritySortBar', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('shows the default label, then #1 label with +N for multi-key sorts', async () => {
    const w = setup();
    expect(w.get('[data-testid="sort-pill"]').text()).toContain('default');
    await w.setProps({ sort: ['size', 'name', 'date'] });
    const text = w.get('[data-testid="sort-pill"]').text();
    expect(text).toContain('Size');
    expect(text).toContain('+2');
  });

  it('emits update:sort with the toggled key appended or removed, and orders active rows first', async () => {
    const w = setup({ sort: ['size'] });
    await openMenu(w);
    const order = () => w.findAll('[data-testid^="sort-key-"]').map((b) => b.attributes('data-key'));
    expect(order()).toEqual(['size', 'name', 'date']);

    await w.get('[data-testid="sort-key-date"]').trigger('click');
    expect(last(w, 'update:sort')).toEqual([['size', 'date']]);
    await w.setProps({ sort: ['size', 'date'] });
    expect(w.get('[data-testid="sort-key-date"] .pvb-ord-badge').text()).toBe('2');

    await w.get('[data-testid="sort-key-size"]').trigger('click');
    expect(last(w, 'update:sort')).toEqual([['date']]);
  });

  it('emits the new order after a simulated drag and swallows the following click', async () => {
    const w = setup({ sort: ['name', 'date', 'size'] });
    await openMenu(w);
    const row = w.get('[data-testid="sort-row-size"]').element;
    row.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientY: 100, bubbles: true, cancelable: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientY: 30, bubbles: true, cancelable: true }));
    await nextTick();
    expect(last(w, 'update:sort')).toEqual([['size', 'name', 'date']]);
    expect(w.get('[data-testid="sort-row-size"]').classes()).toContain('is-dragging');

    window.dispatchEvent(new MouseEvent('pointerup', { clientY: 30, bubbles: true }));
    await nextTick();
    expect(w.get('[data-testid="sort-row-size"]').classes()).not.toContain('is-dragging');

    const before = w.emitted('update:sort')!.length;
    await w.get('[data-testid="sort-key-size"]').trigger('click');
    expect(w.emitted('update:sort')!.length).toBe(before);
  });

  it('shows per-row direction pills only when dirs is given and emits toggle-dir', async () => {
    const w = setup({ sort: ['name', 'date'] });
    await openMenu(w);
    expect(w.find('[data-testid="sort-dir-name"]').exists()).toBe(false);

    await w.setProps({ dirs: { name: 'asc', date: 'desc' } });
    const nameDir = w.get('[data-testid="sort-dir-name"]');
    expect(nameDir.text()).toBe('A→Z');
    expect(w.get('[data-testid="sort-dir-date"]').text()).toBe('New first');
    expect(w.find('[data-testid="sort-dir-size"]').exists()).toBe(false);

    await nameDir.trigger('click');
    expect(w.emitted('toggle-dir')).toEqual([['name']]);
    expect(w.emitted('update:sort')).toBeUndefined();
  });

  it('marks suppressed badges with an in-group hint and still emits toggle-badge', async () => {
    const w = setup({
      badges: [{ key: 'folder', label: 'Folder' }, { key: 'album', label: 'Album' }],
      activeBadges: ['folder'],
      suppressedBadges: ['folder'],
      badgesHeading: 'On tiles',
    });
    await openMenu(w);
    const folder = w.get('[data-testid="badge-folder"]');
    expect(folder.text()).toContain('in group');
    expect(folder.attributes('aria-pressed')).toBe('true');
    expect(w.get('[data-testid="badge-album"]').text()).not.toContain('in group');

    await w.get('[data-testid="badge-album"]').trigger('click');
    expect(w.emitted('toggle-badge')).toEqual([['album']]);
  });

  it('renders head-extra and row-extra slots', async () => {
    const w = setup(
      { sort: ['name'] },
      {
        'head-extra': '<button data-testid="extra-head">H</button>',
        'row-extra': '<template #row-extra="{ key, on }"><i :data-testid="`extra-${key}`">{{ on }}</i></template>',
      },
    );
    await openMenu(w);
    expect(w.find('[data-testid="extra-head"]').exists()).toBe(true);
  });

  it('emits reset and menu-open, and Esc closes the menu returning focus to the pill', async () => {
    const w = setup();
    await openMenu(w);
    expect(last(w, 'menu-open')).toEqual([true]);
    await w.get('[data-testid="sort-reset"]').trigger('click');
    expect(w.emitted('reset')).toHaveLength(1);

    (w.get('[data-testid="sort-key-size"]').element as HTMLElement).focus();
    await w.get('[data-testid="sort-key-size"]').trigger('keydown', { key: 'Escape' });
    await nextTick();
    expect(w.find('[data-testid="sort-menu"]').exists()).toBe(false);
    expect(last(w, 'menu-open')).toEqual([false]);
    expect(document.activeElement).toBe(w.get('[data-testid="sort-pill"]').element);
  });

  it('disabled keys do not toggle', async () => {
    const w = setup({ keys: [...KEYS, { key: 'album', label: 'Album', disabled: true, disabledTitle: 'nope' }] });
    await openMenu(w);
    expect(w.get('[data-testid="sort-row-album"]').attributes('title')).toBe('nope');
    await w.get('[data-testid="sort-key-album"]').trigger('click');
    expect(w.emitted('update:sort')).toBeUndefined();
  });

  it('teleports sort menu as a Liquid Glass bottom sheet on mobile/touch and closes on Android Back (#14)', async () => {
    const original = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('768px') || query.includes('coarse'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    try {
      const w = setup({ iconOnly: true, sort: ['name', 'date'] });
      const pill = w.get('[data-testid="sort-pill"]');
      expect(pill.classes()).toContain('is-icon-only');

      await openMenu(w);
      const sheet = document.body.querySelector('[data-testid="sort-menu"]') as HTMLElement | null;
      expect(sheet).not.toBeNull();
      expect(sheet!.classList.contains('is-sheet')).toBe(true);
      expect(sheet!.querySelector('[data-sheet-handle]')).not.toBeNull();
      expect(document.body.querySelector('[data-testid="sort-sheet-backdrop"]')).not.toBeNull();
      // Active reorderable rows disable sheet drag-to-dismiss so downward reorder never fights sheet close
      expect(sheet!.querySelector('[data-testid="sort-row-name"]')?.hasAttribute('data-no-sheet-drag')).toBe(true);
      expect(sheet!.querySelector('[data-testid="sort-row-size"]')?.hasAttribute('data-no-sheet-drag')).toBe(false);
      // Touch-friendly hint (no desktop LMB wording)
      expect(sheet!.textContent).toContain('Drag rows to reorder');
      expect(sheet!.textContent).not.toContain('ЛКМ');

      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(document.body.querySelector('[data-testid="sort-menu"]')).toBeNull();
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: original,
      });
    }
  });
});
