// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import type { Place, StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';
import StorageHive from './StorageHive.vue';

/** Subfolders are chips like any folder, above the honeycomb and inside the cells (as before nested rows). */
const GB = 1024 ** 3;
const place = (over: Partial<Place> = {}): Place => ({ mode: 'full', haveFiles: 10, haveBytes: GB, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over });
const row = (id: string, name: string, over: Partial<StorageRow> = {}): StorageRow =>
  ({ id, kind: 'folder', name, ownerName: null, files: 10, bytes: GB, unsafe: false, places: { hub: place({ mode: null }), pc: place() }, ...over });
const sp = (id: string, name: string, over: Partial<StoragePlace> = {}): StoragePlace =>
  ({ id, kind: 'pc', name, online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null, ...over });
const places = [sp('hub', 'Q Hub', { kind: 'hub' }), sp('pc', 'Laptop', { isThisDevice: true })];

/** Tree order, as the row model gives it. */
const rows = (): StorageRow[] => [
  row('root_files', 'x', { kind: 'root_files' }),
  row('folder:docs', 'Documents', { bytes: 4 * GB }),
  row('folder:deals', 'Deals', { parentId: 'docs', depth: 1, mapParentId: 'docs', unsafe: true }),
  row('folder:2025', '2025', { parentId: 'deals', depth: 2, mapParentId: 'deals', hubRule: { mode: 'device_only', allowSingleCopy: false } }),
  row('folder:video', 'Video'),
  row('album:a', 'Album', { kind: 'album' }),
];

const mounted: Array<ReturnType<typeof mount>> = [];
function mountHive() {
  const w = mount(StorageHive, {
    props: { rows: rows(), places, quota: null, thisId: 'pc', ownership: 'own', freeBytes: 400 * GB, hubRules: true },
    attachTo: document.body,
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  });
  mounted.push(w as unknown as ReturnType<typeof mount>);
  return w;
}

describe('subfolders in the hive', () => {
  beforeEach(() => useI18n().setLocale('ru'));
  afterEach(() => { mounted.splice(0).forEach((w) => w.unmount()); document.body.innerHTML = ''; });

  it('are chips above the honeycomb, in one alphabetical list with the other folders', () => {
    expect(mountHive().findAll('[data-tray-token]').map((b) => b.attributes('data-tray-token')))
      .toEqual(['root_files', 'folder:2025', 'folder:deals', 'folder:docs', 'folder:video', 'album:a']);
  });

  it('are chips inside the cells, with the «one copy» mark and the rule badge', () => {
    const w = mountHive();
    const pc = w.get('[data-hive-cell="pc"]');
    expect(pc.text()).toContain('Deals');
    expect(pc.find('[data-cell-btn="folder:deals|pc"] [data-only-one]').exists()).toBe(true);
    expect(w.find('[data-hive-cell="hub"] [data-hub-off-icon]').exists()).toBe(true);
    expect(w.get('[data-hive-cell="hub"]').text()).toContain('ещё');
  });

  it('open the folder menu from the keyboard and the cell from a click, and highlight on hover', async () => {
    const w = mountHive();
    await w.get('[data-tray-token="folder:deals"]').trigger('keydown.enter');
    expect(document.querySelector('[data-hive-menu]')).not.toBeNull();
    await w.get('[data-cell-btn="folder:deals|pc"]').trigger('click');
    expect(w.emitted('cell')).toEqual([[{ rowId: 'folder:deals', placeId: 'pc' }]]);
    await w.get('[data-tray-token="folder:deals"]').trigger('pointerenter', { pointerType: 'mouse' });
    expect(w.get('[data-cell-btn="folder:deals|pc"]').classes()).toContain('on');
    await w.get('[data-tray-token="folder:deals"]').trigger('pointerleave');
    expect(w.get('[data-cell-btn="folder:deals|pc"]').classes()).not.toContain('on');
    await w.get('[data-tray-token="folder:deals"]').trigger('focus');
    expect(w.get('[data-cell-btn="folder:deals|pc"]').classes()).toContain('on');
    expect(w.get('[data-tray-token="folder:deals"]').attributes('data-drag-token')).toBe('folder:deals');
  });

  it('the badge of «не на Q Hub» is an icon, not one more dot', () => {
    const w = mount(StorageHive, {
      props: { rows: rows().filter((r) => r.id === 'folder:2025').map((r) => ({ ...r, parentId: null })), places, quota: null, thisId: 'pc', ownership: 'own', freeBytes: null, hubRules: true },
      attachTo: document.body,
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    mounted.push(w as unknown as ReturnType<typeof mount>);
    expect(w.find('[data-hive-cell="hub"] [data-hub-off-icon]').exists()).toBe(true);
    expect(w.findAll('.dot.off')).toHaveLength(0);
  });

  it('the download line in a cell is short, with the whole sentence as its title', () => {
    const tower = { device: { id: 'pc2', syncStatusAt: new Date().toISOString(), syncStatus: { state: 'syncing', download: { activeFiles: 2, fromHub: 2, fromPeers: 0 } } } as never };
    const w = mount(StorageHive, {
      props: { rows: rows(), quota: null, thisId: 'pc', ownership: 'own', freeBytes: null, places: [...places, sp('pc2', 'Tower', tower)] },
      attachTo: document.body,
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    mounted.push(w as unknown as ReturnType<typeof mount>);
    const line = w.get('[data-hive-cell="pc2"] [data-cell-download]');
    expect(line.get('[aria-hidden="true"]').text()).toBe('↓ 2 файла · с Q Hub');
    expect(line.attributes('title')).toBe('Скачивается · 2 файла · с Q Hub');
    expect(line.get('.sr').text()).toBe('Скачивается · 2 файла · с Q Hub');
  });
});

describe('StorageHive: dragging a subfolder', () => {
  it('a subfolder token dropped on a device stores that subfolder there', async () => {
    // Reduced motion: the token lands at once.
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
    const tab = sp('tab', 'Tablet');
    const list = rows().map((r) => ({ ...r, places: { ...r.places, tab: place({ mode: 'on_demand', state: 'on_demand', percent: 0, haveFiles: 0, haveBytes: 0 }) } }));
    const w = mount(StorageHive, {
      props: { rows: list, places: [...places, tab], quota: null, thisId: 'pc', ownership: 'own', freeBytes: 400 * GB },
      attachTo: document.body,
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    mounted.push(w as unknown as ReturnType<typeof mount>);
    const at: Record<string, number> = { hub: 700, pc: 100, tab: 400 };
    for (const el of w.findAll('[data-hive-cell]')) {
      const x = at[el.attributes('data-hive-cell')!]!;
      (el.element as HTMLElement).getBoundingClientRect = () => ({ left: x - 60, right: x + 60, top: 50, bottom: 150, width: 120, height: 100, x: x - 60, y: 50, toJSON: () => ({}) }) as DOMRect;
    }
    const fire = (target: EventTarget, type: string, x: number, y: number) => {
      const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(e, 'pointerId', { value: 1 });
      target.dispatchEvent(e);
    };
    fire(w.get('[data-tray-token="folder:deals"]').element, 'pointerdown', 100, 400);
    fire(window, 'pointermove', 110, 380);
    fire(window, 'pointermove', 400, 100);
    await flushPromises();
    fire(window, 'pointerup', 400, 100);
    expect(w.emitted('store')).toEqual([[{ rowId: 'folder:deals', placeId: 'tab', from: null }]]);
  });
});
