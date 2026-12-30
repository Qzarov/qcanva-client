// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import type { Place, StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';
import StorageHive from './StorageHive.vue';

const GB = 1024 ** 3;
const place = (over: Partial<Place> = {}): Place => ({ mode: 'full', haveFiles: 10, haveBytes: 2 * GB, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over });
const away = (): Place => place({ mode: 'on_demand', haveFiles: 0, haveBytes: 0, state: 'on_demand', percent: 0 });
const row = (id: string, name: string, places: Record<string, Place>, over: Partial<StorageRow> = {}): StorageRow =>
  ({ id, kind: 'folder', name, ownerName: null, files: 10, bytes: 2 * GB, unsafe: false, places, ...over });
const sp = (id: string, name: string, over: Partial<StoragePlace> = {}): StoragePlace =>
  ({ id, kind: 'pc', name, online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null, ...over });

const places = [
  sp('hub', 'Q Hub', { kind: 'hub' }),
  sp('pc', 'Laptop', { isThisDevice: true }),
  sp('phone', 'Phone', { kind: 'phone', online: false }),
];
function baseRows(): StorageRow[] {
  return [
    row('folder:docs', 'Documents', { hub: place({ mode: null }), pc: place(), phone: away() }),
    row('folder:photo', 'Photos', { hub: place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' }), pc: place(), phone: away() }, { unsafe: true }),
  ];
}

const RouterLinkStub = { props: ['to'], template: '<a :href="to"><slot /></a>' };
const mounted: Array<ReturnType<typeof mount>> = [];
function mountHive(over: Record<string, unknown> = {}) {
  const w = mount(StorageHive, {
    props: { rows: baseRows(), places, quota: { hubBytes: 5 * GB, limitBytes: 50 * GB, totalBytes: null, planName: 'Free', onHub: false }, thisId: 'pc', ownership: 'own', freeBytes: 400 * GB, ...over },
    attachTo: document.body,
    global: { stubs: { RouterLink: RouterLinkStub } },
  });
  mounted.push(w as unknown as ReturnType<typeof mount>);
  return w;
}
function rects(w: ReturnType<typeof mountHive>, at: Record<string, [number, number]>) {
  for (const el of w.findAll('[data-hive-cell]')) {
    const c = at[el.attributes('data-hive-cell')!];
    if (!c) continue;
    (el.element as HTMLElement).getBoundingClientRect = () => ({ left: c[0] - 60, right: c[0] + 60, top: c[1] - 50, bottom: c[1] + 50, width: 120, height: 100, x: c[0] - 60, y: c[1] - 50, toJSON: () => ({}) }) as DOMRect;
  }
}
function down(el: Element, x: number, y: number) {
  const e = new MouseEvent('pointerdown', { clientX: x, clientY: y, bubbles: true });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  el.dispatchEvent(e);
}
function pointer(type: string, x: number, y: number) {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  window.dispatchEvent(e);
}

const flat = () => document.documentElement.hasAttribute('data-storage-dragging');
function asDesktop(on: boolean) {
  if (on) (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  else delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
}

describe('StorageHive hub label', () => {
  it('hub_cell_says_na_q_hub_when_the_bytes_quota_is_on', () => {
    useI18n().setLocale('ru');
    const w = mountHive({ quota: { hubBytes: 5 * GB, limitBytes: 50 * GB, totalBytes: null, planName: 'Free', onHub: true } });
    expect(w.find('[data-hive-cell="hub"] [data-cell-sub]').text()).toBe('На Q Hub занято 5 GB из 50 GB');
  });
});

describe('StorageHive', () => {
  const { setLocale } = useI18n();
  afterEach(() => {
    for (const w of mounted.splice(0)) w.unmount();
    asDesktop(false);
    vi.useRealTimers();
  });
  beforeEach(() => {
    asDesktop(true);
    document.body.innerHTML = '';
    setLocale('ru');
    // Reduced motion: tokens do not fly, so a drop is reported at once.
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  });

  it('draws a cell for every place, each folder in the places that keep it, with the share of confirmed bytes', () => {
    const w = mountHive();
    expect(w.findAll('[data-hive-cell]').map((c) => c.attributes('data-hive-cell'))).toEqual(['hub', 'pc', 'phone']);
    expect(w.find('[data-hive-cell="pc"]').findAll('[data-cell-btn]').map((b) => b.attributes('data-cell-btn'))).toEqual(['folder:photo|pc', 'folder:docs|pc']);
    expect(w.find('[data-hive-cell="phone"]').findAll('[data-cell-btn]')).toHaveLength(0);
    expect(w.find('[data-hive-cell="phone"]').text()).toContain('Перетащите сюда папку');
    // The hub keeps only Documents (Photos has no files there).
    expect(w.find('[data-hive-cell="hub"]').findAll('[data-hub-chip]').map((b) => b.attributes('data-hub-chip'))).toEqual(['folder:docs']);
    expect(w.find('[data-hive-cell="pc"]').attributes('data-fill')).toBe('100');
    expect(w.find('[data-hive-cell="hub"]').attributes('data-fill')).toBe('50');
    // D7: this computer says in words whether it is online; «Это устройство» is the second line
    expect(w.find('[data-hive-cell="pc"] [data-cell-sub]').text()).toBe('На связи');
    expect(w.find('[data-hive-cell="pc"] [data-cell-this]').text()).toBe('Это устройство');
    expect(w.find('[data-hive-cell="hub"] [data-cell-sub]').text()).toBe('Занято 5 GB из 50 GB');
    expect(w.find('[data-hive-cell="phone"]').classes()).toContain('off');
  });

  it('marks a folder with one copy, and strikes nothing out of the brief into the hive', () => {
    const w = mountHive();
    expect(w.find('[data-hive-cell="pc"] [data-only-one]').text()).toBe('одна копия');
    for (const struck of ['Перенести', 'Освободить место', 'Не хранить на Q Hub', 'Доступно мне', 'Переименовать']) {
      expect(w.text()).not.toContain(struck);
    }
  });

  it('shows up to 4 folders in a cell, then «ещё N» that opens the full list', async () => {
    const rows = Array.from({ length: 8 }, (_, i) => row(`folder:f${i}`, `F${i}`, { hub: place({ mode: null }), pc: place(), phone: away() }, { bytes: (10 - i) * GB }));
    const w = mountHive({ rows });
    const cell = w.find('[data-hive-cell="pc"]');
    expect(cell.findAll('[data-cell-btn]')).toHaveLength(4);
    const more = cell.find('[data-more]');
    expect(more.text()).toBe('ещё 4');
    await more.trigger('click');
    await flushPromises();
    const list = document.body.querySelector('[data-hive-more]')!;
    expect(list.querySelectorAll('[data-more-item]')).toHaveLength(8);
    (list.querySelector('[data-more-row="folder:f7"]') as HTMLElement).click();
    expect(w.emitted('cell')).toEqual([[{ rowId: 'folder:f7', placeId: 'pc' }]]);
  });

  it('highlights the same folder in every cell on hover or focus of a tray token', async () => {
    const w = mountHive();
    const tok = w.find('[data-tray-token="folder:docs"]');
    await tok.trigger('pointerenter');
    const on = w.findAll('.chip.on');
    expect(on.map((c) => c.attributes('data-cell-btn') ?? c.attributes('data-hub-chip'))).toEqual(['folder:docs', 'folder:docs|pc']);
    expect(w.find('[data-hive-cell="phone"]').classes()).toContain('dim');
    await tok.trigger('pointerleave');
    expect(w.findAll('.chip.on')).toHaveLength(0);
    await w.find('[data-tray-token="folder:photo"]').trigger('focus');
    expect(w.findAll('.chip.on').map((c) => c.attributes('data-cell-btn'))).toEqual(['folder:photo|pc']);
  });

  describe('the tray of folders (D6)', () => {
    const many = (n: number, per = 5) => {
      // jsdom has no layout: every `per` tokens start a new visual row, 40 px apart
      Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
        configurable: true,
        get(this: HTMLElement) {
          const p = this.parentElement;
          if (!p?.hasAttribute('data-hive-tray')) return 0;
          return Math.floor(Array.from(p.children).indexOf(this) / per) * 40;
        },
      });
      return Array.from({ length: n }, (_, i) => row(`folder:f${i}`, i === 4 ? 'Holiday' : `F${i}`, { hub: place({ mode: null }), pc: place(), phone: away() }));
    };
    afterEach(() => { delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetTop; });

    it('shows at most two rows, then «ещё N»', async () => {
      const w = mountHive({ rows: many(13) });
      await flushPromises();
      const shown = w.findAll('[data-hive-tray] [data-tray-token]');
      // 10 fit in two rows of 5, but «ещё N» needs a place too, so it stays in row two: 9 tokens
      expect(shown).toHaveLength(9);
      expect(w.find('[data-tray-more]').text()).toBe('ещё 4');
      expect(w.find('[data-tray-search]').exists()).toBe(false);
    });

    it('shows everything, with no button, when two rows are enough', async () => {
      const w = mountHive({ rows: many(8) });
      await flushPromises();
      expect(w.findAll('[data-hive-tray] [data-tray-token]')).toHaveLength(8);
      expect(w.find('[data-tray-more]').exists()).toBe(false);
    });

    it('«ещё N» opens the full list with the search field; a choice opens «Хранить на …»', async () => {
      const w = mountHive({ rows: many(13) });
      await flushPromises();
      await w.find('[data-tray-more]').trigger('click');
      await flushPromises();
      const all = document.body.querySelector('[data-tray-all]')!;
      expect(all).not.toBeNull();
      expect(all.querySelectorAll('[data-more-item]')).toHaveLength(13);
      const search = all.querySelector<HTMLInputElement>('[data-tray-search]')!;
      search.value = 'holi';
      search.dispatchEvent(new Event('input'));
      await flushPromises();
      expect(Array.from(all.querySelectorAll('[data-more-item]')).map((b) => b.getAttribute('data-more-row'))).toEqual(['folder:f4']);
      (all.querySelector('[data-more-item]') as HTMLElement).click();
      await flushPromises();
      expect(document.body.querySelector('[data-hive-menu]')).not.toBeNull();
    });

    it('a short list has no search field and no button', async () => {
      const w = mountHive();
      await flushPromises();
      expect(w.find('[data-tray-search]').exists()).toBe(false);
      expect(w.find('[data-tray-more]').exists()).toBe(false);
    });
  });

  it('Enter on a token opens «Хранить на …»; Q Hub is not offered; a choice stores there', async () => {
    const w = mountHive();
    const tok = w.find('[data-tray-token="folder:docs"]');
    await tok.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    const menu = document.body.querySelector('[data-hive-menu]')!;
    expect(menu.getAttribute('role')).toBe('menu');
    expect(Array.from(menu.querySelectorAll('[data-store-on]')).map((b) => b.getAttribute('data-store-on'))).toEqual(['pc', 'phone']);
    // Already stored on this computer: offered but not enabled.
    expect((menu.querySelector('[data-store-on="pc"]') as HTMLButtonElement).disabled).toBe(true);
    expect(menu.textContent).toContain('Уже хранится на этом устройстве');
    expect(document.activeElement).toBe(menu.querySelector('[data-store-on="phone"]'));
    (menu.querySelector('[data-store-on="phone"]') as HTMLElement).click();
    await flushPromises();
    expect(w.emitted('store')).toEqual([[{ rowId: 'folder:docs', placeId: 'phone', from: null }]]);
    expect(document.body.querySelector('[data-hive-menu]')).toBeNull();
  });

  it('Escape closes the menu and gives the focus back to the token', async () => {
    const w = mountHive();
    const tok = w.find('[data-tray-token="folder:docs"]');
    (tok.element as HTMLElement).focus();
    await tok.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    const menu = document.body.querySelector('[data-hive-menu]') as HTMLElement;
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(document.body.querySelector('[data-hive-menu]')).toBeNull();
    expect(document.activeElement).toBe(tok.element);
  });

  it('the menu explains each place that will not take the folder', async () => {
    const w = mountHive({ ownership: 'other', freeBytes: 1 * GB, places: [places[0], places[1], sp('tab', 'Tablet', { policyKnown: false })] });
    await w.find('[data-tray-token="folder:docs"]').trigger('keydown', { key: 'Enter' });
    await flushPromises();
    const menu = document.body.querySelector('[data-hive-menu]')!;
    expect((menu.querySelector('[data-store-on="tab"]') as HTMLButtonElement).disabled).toBe(true);
    expect(menu.querySelector('[data-store-on="tab"]')!.textContent).toContain('Не удалось прочитать настройки');
    expect(menu.querySelector('[data-store-on="pc"]')!.textContent).toContain('служба этого компьютера не подтверждена');
  });

  it('a drop on a device stores there; Q Hub and the source cell are not drops', async () => {
    const w = mountHive();
    rects(w, { hub: [600, 100], pc: [100, 100], phone: [350, 100] });
    const tok = w.find('[data-tray-token="folder:docs"]');
    down(tok.element, 100, 400);
    pointer('pointermove', 110, 380);
    pointer('pointermove', 340, 110);
    await flushPromises();
    expect(document.body.querySelector('[data-hive-ghost]')).not.toBeNull();
    // the blurred glass bars go flat while the token is on screen (desktop shell)
    expect(flat()).toBe(true);
    expect(w.find('[data-hive-cell="phone"]').classes()).toContain('hot');
    pointer('pointerup', 340, 110);
    expect(w.emitted('store')).toEqual([[{ rowId: 'folder:docs', placeId: 'phone', from: null }]]);

    // Hub: rejected, nothing stored.
    down(w.find('[data-tray-token="folder:photo"]').element, 100, 400);
    pointer('pointermove', 110, 380);
    pointer('pointermove', 600, 100);
    pointer('pointerup', 600, 100);
    expect(w.emitted('store')).toHaveLength(1);
    expect(w.emitted('reject')).toEqual([[{ rowId: 'folder:photo', placeId: 'hub', verdict: { ok: false, why: 'read_only' } }]]);
  });

  it('dragging a folder from one device onto another stores a copy there and never touches the source', async () => {
    const w = mountHive();
    rects(w, { hub: [600, 100], pc: [100, 100], phone: [350, 100] });
    const chip = w.find('[data-cell-btn="folder:docs|pc"]');
    down(chip.element, 100, 100);
    pointer('pointermove', 120, 100);
    pointer('pointermove', 340, 100);
    pointer('pointerup', 340, 100);
    expect(w.emitted('store')).toEqual([[{ rowId: 'folder:docs', placeId: 'phone', from: 'pc' }]]);
    // The drag ended a click: it must not also open the mode popover.
    await chip.trigger('click');
    expect(w.emitted('cell')).toBeUndefined();
  });

  it('a click on a folder in a cell asks for its mode, as in the table; the hub folder does nothing', async () => {
    const w = mountHive();
    await w.find('[data-cell-btn="folder:docs|pc"]').trigger('click');
    expect(w.emitted('cell')).toEqual([[{ rowId: 'folder:docs', placeId: 'pc' }]]);
    await w.find('[data-hub-chip="folder:docs"]').trigger('click');
    expect(w.emitted('cell')).toHaveLength(1);
  });

  it('a device name opens the device popover', async () => {
    const w = mountHive();
    await w.find('[data-device-btn="phone"]').trigger('click');
    expect(w.emitted('device')).toEqual([[{ placeId: 'phone' }]]);
  });

  it('with only Q Hub it is a compact card that offers connecting a device', () => {
    const w = mountHive({ places: [places[0]] });
    expect(w.find('[data-hive-single]').exists()).toBe(true);
    expect(w.find('[data-hive-cell]').exists()).toBe(false);
    expect(w.find('[data-hive-add]').attributes('href')).toBe('/downloads');
    expect(w.find('[data-hive-add]').text()).toContain('Добавить устройство');
  });

  it('speaks English too', () => {
    setLocale('en');
    const w = mountHive();
    expect(w.find('[data-tray-token="folder:docs"]').attributes('aria-haspopup')).toBe('menu');
    expect(w.find('[data-hive-cell="pc"] [data-only-one]').text()).toBe('one copy');
    expect(w.find('[data-hive-cell="phone"]').text()).toContain('Drop a folder here');
    setLocale('ru');
  });

  describe('flat glass while a token is on screen', () => {
    async function grab(w: ReturnType<typeof mountHive>) {
      rects(w, { pc: [100, 100], phone: [350, 100] });
      down(w.find('[data-tray-token="folder:docs"]').element, 100, 400);
      pointer('pointermove', 110, 380);
      pointer('pointermove', 340, 110);
      await flushPromises();
    }

    it('is not applied outside the desktop shell (browser, Android WebView)', async () => {
      asDesktop(false);
      const w = mountHive();
      await grab(w);
      expect(document.body.querySelector('[data-hive-ghost]')).not.toBeNull();
      expect(flat()).toBe(false);
    });

    it('is cleared after a drop once the token has faded', async () => {
      vi.useFakeTimers();
      const w = mountHive();
      await grab(w);
      expect(flat()).toBe(true);
      pointer('pointerup', 340, 110);
      await flushPromises();
      vi.advanceTimersByTime(400);
      await flushPromises();
      expect(document.body.querySelector('[data-hive-ghost]')).toBeNull();
      expect(flat()).toBe(false);
    });

    it('is cleared after Escape', async () => {
      vi.useFakeTimers();
      const w = mountHive();
      await grab(w);
      expect(flat()).toBe(true);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await flushPromises();
      vi.advanceTimersByTime(2000);
      await flushPromises();
      expect(document.body.querySelector('[data-hive-ghost]')).toBeNull();
      expect(flat()).toBe(false);
    });

    it('two hives: one unmounting does not flatten-release the other that is still dragging', async () => {
      const a = mountHive();
      const b = mountHive();
      await grab(a);
      expect(flat()).toBe(true);
      b.unmount();
      expect(flat()).toBe(true);
      a.unmount();
      expect(flat()).toBe(false);
    });
  });

  it('cleans up: no ghost and no listeners left after unmount mid-drag', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const w = mountHive();
    rects(w, { pc: [100, 100], phone: [350, 100] });
    down(w.find('[data-tray-token="folder:docs"]').element, 100, 400);
    pointer('pointermove', 120, 380);
    await flushPromises();
    expect(document.body.querySelector('[data-hive-ghost]')).not.toBeNull();
    expect(flat()).toBe(true);
    w.unmount();
    expect(document.body.querySelector('[data-hive-ghost]')).toBeNull();
    expect(flat()).toBe(false);
    // Every window listener the drag added is gone again.
    for (const type of ['pointermove', 'pointerup', 'pointercancel', 'keydown', 'blur']) {
      const added = add.mock.calls.filter((c) => c[0] === type).length;
      const removed = remove.mock.calls.filter((c) => c[0] === type).length;
      expect(removed, type).toBeGreaterThanOrEqual(added);
    }
    pointer('pointerup', 340, 110);
    expect(document.body.querySelector('[data-hive-ghost]')).toBeNull();
    add.mockRestore();
    remove.mockRestore();
  });

  it('a chip stays on one line: its status is a dot, and the only-one-copy label is for readers', () => {
    const rows = [
      row('folder:a', 'Alpha', { hub: place({ mode: null }), pc: place({ mode: 'full', haveFiles: 3, state: 'loading', percent: 30 }), phone: away() }),
      row('folder:b', 'Beta', { hub: place({ mode: null }), pc: place(), phone: away() }, { unsafe: true }),
    ];
    const w = mountHive({ rows });
    const a = w.find('[data-cell-btn="folder:a|pc"]');
    expect(a.text()).toBe('Alpha');
    expect(a.find('.dot.load').exists()).toBe(true);
    expect(a.attributes('title')).toContain('30 %');
    const b = w.find('[data-cell-btn="folder:b|pc"]');
    expect(b.find('.dot.one').exists()).toBe(true);
    expect(b.find('[data-only-one]').classes()).toContain('sr');
    expect(b.attributes('title')).toContain('одна копия');
    expect(b.attributes('aria-label')).toContain('Beta');
  });

  it('«ещё N» on Q Hub shows a list but never asks for a mode (the hub is read-only)', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(`folder:f${i}`, `F${i}`, { hub: place({ mode: null }), pc: away(), phone: away() }));
    const w = mountHive({ rows });
    const more = w.find('[data-hive-cell="hub"] [data-more]');
    expect(more.text()).toBe('ещё 3');
    await more.trigger('click');
    await flushPromises();
    const list = document.body.querySelector('[data-hive-more]')!;
    expect(list.querySelectorAll('[data-more-item]')).toHaveLength(7);
    (list.querySelector('[data-more-row="folder:f5"]') as HTMLElement).click();
    await flushPromises();
    expect(w.emitted('cell')).toBeUndefined();
    expect(document.body.querySelector('[data-hive-more]')).toBeNull();
  });

  it('a paused computer is labelled as paused, not as offline', () => {
    const paused = [places[0], sp('pc', 'Laptop', { isThisDevice: true, online: false, paused: true }), places[2]];
    const w = mountHive({ places: paused });
    expect(w.find('[data-hive-cell="pc"] [data-cell-sub]').text()).toBe('На паузе');
    expect(w.find('[data-hive-cell="pc"] [data-cell-this]').text()).toBe('Это устройство');
  });

  it('an offline computer says «Не на связи», and only the other places have no «Это устройство» line', () => {
    const off = [places[0], sp('pc', 'Laptop', { isThisDevice: true, online: false }), places[2]];
    const w = mountHive({ places: off });
    expect(w.find('[data-hive-cell="pc"] [data-cell-sub]').text()).toBe('Не на связи');
    expect(w.find('[data-hive-cell="pc"] [data-cell-this]').text()).toBe('Это устройство');
    expect(w.find('[data-hive-cell="phone"] [data-cell-this]').exists()).toBe(false);
  });

  it('the board is laid out as a real grid: every cell gets a point and the board has a height', () => {
    const w = mountHive();
    const canvas = w.find('[data-hive-board] .canvas');
    expect(parseInt((canvas.element as HTMLElement).style.height, 10)).toBeGreaterThan(200);
    const t = (id: string) => (w.find(`[data-hive-cell="${id}"]`).element as HTMLElement).style.transform;
    expect(new Set([t('hub'), t('pc'), t('phone')]).size).toBe(3);
  });

  describe('hub rule switch entry', () => {
    const off = { mode: 'device_only' as const, allowSingleCopy: false };
    const rows = () => [
      row('folder:docs', 'Documents', { hub: place({ mode: null }), pc: place(), phone: away() }),
      row('folder:gone', 'Gone', { hub: place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' }), pc: place(), phone: away() }, { hubRule: off }),
    ];

    it('rules on: the hub chip of a folder opens the same cell event, and a folder off Q Hub is still listed there with its tag', async () => {
      const w = mountHive({ rows: rows(), hubRules: true });
      const hub = w.find('[data-hive-cell="hub"]');
      expect(hub.findAll('[data-hub-chip]').map((b) => b.attributes('data-hub-chip'))).toEqual(['folder:docs', 'folder:gone']);
      expect(hub.find('[data-hub-chip="folder:gone"] [data-hub-off-tag]').text()).toBe('Не на Q Hub');
      expect(hub.find('[data-hub-chip="folder:docs"] [data-hub-off-tag]').exists()).toBe(false);
      await hub.find('[data-hub-chip="folder:gone"]').trigger('click');
      expect(w.emitted('cell')).toEqual([[{ rowId: 'folder:gone', placeId: 'hub' }]]);
    });

    it('rules off: the hub chip does nothing and has no button hook, exactly as before', async () => {
      const w = mountHive({ rows: rows(), hubRules: false });
      const hub = w.find('[data-hive-cell="hub"]');
      expect(hub.findAll('[data-hub-chip]').map((b) => b.attributes('data-hub-chip'))).toEqual(['folder:docs']);
      expect(hub.find('[data-cell-btn]').exists()).toBe(false);
      await hub.find('[data-hub-chip="folder:docs"]').trigger('click');
      expect(w.emitted('cell')).toBeUndefined();
    });
  });
});

describe('download source', () => {
  const downloading = (activeFiles: number, fromHub: number) => sp('pc2', 'Tower', {
    device: { id: 'pc2', syncStatusAt: new Date().toISOString(), syncStatus: { state: 'syncing', download: { activeFiles, fromHub, fromPeers: 0 } } } as never,
  });

  it('is one line in the cell of the downloading device and nowhere else', () => {
    useI18n().setLocale('ru');
    const w = mountHive({ places: [...places, downloading(2, 2)] });
    expect(w.get('[data-hive-cell="pc2"] [data-cell-download] .sr').text()).toBe('Скачивается · 2 файла · с Q Hub');
    expect(w.findAll('[data-cell-download]')).toHaveLength(1);
  });
});
