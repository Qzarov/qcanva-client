// @vitest-environment jsdom

import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  setMode: vi.fn(),
  refresh: vi.fn(),
  isDesktop: vi.fn(() => true),
  toast: vi.fn(),
}));
const sc = vi.hoisted(() => ({ rows: null as any, places: null as any, quota: null as any, loading: null as any, error: null as any }));
const node = vi.hoisted(() => ({ current: null as any }));
const route = vi.hoisted(() => ({ query: {} as Record<string, unknown> }));

vi.mock('vue-router', () => ({ useRoute: () => route, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } }));
vi.mock('../../desktop/bridge', () => ({
  isDesktop: h.isDesktop,
  bridge: { setCleanup: vi.fn(), resumeConfirmed: vi.fn(), restoreMissing: vi.fn(), openFolder: vi.fn(), autostartGet: vi.fn(async () => true), autostartSet: vi.fn(), logout: vi.fn(), service: vi.fn(), request: vi.fn() },
}));
vi.mock('../../desktop/useLocalNode', () => ({ useLocalNode: () => node.current }));
vi.mock('../../composables/useToast', () => ({ useToast: () => ({ show: h.toast }) }));
vi.mock('../../storage-control/useStorageControl', async (orig) => {
  const actual = await orig<typeof import('../../storage-control/useStorageControl')>();
  return {
    ...actual,
    useStorageControl: () => ({
      rows: sc.rows, places: sc.places, quota: sc.quota, loading: sc.loading, error: sc.error,
      setMode: h.setMode, refresh: h.refresh,
    }),
  };
});

import { useI18n } from '../../composables/useI18n';
import type { Place, StorageRow } from '../../storage-control/model';
import { StorageControlError, type StoragePlace } from '../../storage-control/useStorageControl';
import StorageControl from './StorageControl.vue';

const GB = 1024 ** 3;
const place = (over: Partial<Place> = {}): Place => ({ mode: 'full', haveFiles: 10, haveBytes: 2 * GB, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over });
const away = (over: Partial<Place> = {}): Place => place({ mode: 'on_demand', haveFiles: 0, haveBytes: 0, state: 'on_demand', percent: 0, ...over });
const row = (id: string, name: string, places: Record<string, Place>, over: Partial<StorageRow> = {}): StorageRow =>
  ({ id, kind: 'folder', name, ownerName: null, files: 10, bytes: 2 * GB, unsafe: false, places, ...over });
const sp = (id: string, name: string, over: Partial<StoragePlace> = {}): StoragePlace =>
  ({ id, kind: 'pc', name, online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null, ...over });

function setData(extraDevices = 0) {
  const extra = Array.from({ length: extraDevices }, (_, i) => sp(`x${i}`, `Extra ${i}`));
  sc.places = ref<StoragePlace[]>([
    sp('hub', 'Q Hub', { kind: 'hub' }),
    sp('pc', 'Laptop', { isThisDevice: true }),
    sp('home', 'Home PC', { kind: 'home', online: false }),
    sp('phone', 'Phone', { kind: 'phone' }),
    ...extra,
  ]);
  const others = Object.fromEntries(extra.map((p) => [p.id, away()]));
  sc.rows = ref<StorageRow[]>([
    row('folder:docs', 'Documents', { hub: place({ mode: null }), pc: place(), home: away(), phone: away(), ...others }),
    row('folder:photo', 'Photos', { hub: place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' }), pc: place({ onlyHereFiles: 10 }), home: away(), phone: away(), ...others }, { unsafe: true }),
    row('album:trip', 'Trip', { hub: place({ mode: null }), pc: away(), home: away(), phone: away(), ...others }, { kind: 'album', bytes: 8 * GB }),
  ]);
  sc.quota = ref({ hubBytes: 5 * GB, limitBytes: 50 * GB, totalBytes: null, planName: 'Free', onHub: false });
  sc.loading = ref(false);
  sc.error = ref(null);
}
function makeNode(over: Record<string, unknown> = {}) {
  return {
    state: ref('synced'), ownership: ref('own'), nodeId: ref('pc'), info: ref({ root: '/r', autostart: true }),
    disk: ref({ total: 500 * GB, free: 400 * GB }), pause: ref(null), features: ref(['pause']),
    progress: ref({ doneBytes: 0, totalBytes: 0, materializedBytes: 0, activePaths: [] }),
    cleanupUntil: ref(null), refresh: vi.fn(async () => undefined), ...over,
  };
}

const UiModalStub = { template: '<div data-modal><slot /></div>' };
const mounted: Array<{ unmount: () => void }> = [];
function mountSc() {
  const w = mount(StorageControl, { attachTo: document.body, global: { stubs: { UiModal: UiModalStub, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } });
  mounted.push(w);
  return w;
}
async function showHive(w: ReturnType<typeof mountSc>) {
  await w.find('[data-view="hive"]').trigger('click');
  await flushPromises();
}
function setWidth(px: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: px });
  window.dispatchEvent(new Event('resize'));
}
async function storeVia(w: ReturnType<typeof mountSc>, rowId: string, placeId: string) {
  await w.find(`[data-tray-token="${rowId}"]`).trigger('keydown', { key: 'Enter' });
  await flushPromises();
  (document.body.querySelector(`[data-hive-menu] [data-store-on="${placeId}"]`) as HTMLElement).click();
  await flushPromises();
}

describe('StorageControl: «Соты» and «Таблица»', () => {
  const { setLocale } = useI18n();
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    localStorage.clear();
    setWidth(1280);
    setLocale('ru');
    h.isDesktop.mockReturnValue(true);
    route.query = {};
    node.current = makeNode();
    setData();
    h.setMode.mockResolvedValue({ undo: vi.fn(async () => undefined) });
    h.refresh.mockResolvedValue(undefined);
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  });
  afterEach(() => {
    for (const w of mounted.splice(0)) w.unmount();
  });

  it('has the switch next to the table, the table first, and remembers the choice', async () => {
    const w = mountSc();
    expect(w.find('[data-view-switch]').text()).toContain('Соты');
    expect(w.find('[data-view-switch]').text()).toContain('Таблица');
    expect(w.find('[data-storage-table]').exists()).toBe(true);
    expect(w.find('[data-view="table"]').attributes('aria-pressed')).toBe('true');
    await showHive(w);
    expect(w.find('[data-storage-hive]').exists()).toBe(true);
    expect(w.find('[data-storage-table]').exists()).toBe(false);
    expect(w.find('[data-view="hive"]').attributes('aria-pressed')).toBe('true');
    w.unmount();
    expect(mountSc().find('[data-storage-hive]').exists()).toBe(true);
  });

  it('more than 7 places: the table only, and the switch is gone', async () => {
    localStorage.setItem('qspace.storageControl.view', 'hive');
    setData(5); // hub + 3 + 5 = 9 places
    const w = mountSc();
    expect(w.find('[data-view-switch]').exists()).toBe(false);
    expect(w.find('[data-storage-hive]').exists()).toBe(false);
    expect(w.find('[data-storage-table]').exists()).toBe(true);
  });

  it('exactly 7 places still offers the hive', () => {
    setData(3);
    expect(mountSc().find('[data-view-switch]').exists()).toBe(true);
  });

  it('a narrow screen (below 640 px): the table only, even when the hive was chosen', async () => {
    localStorage.setItem('qspace.storageControl.view', 'hive');
    const w = mountSc();
    expect(w.find('[data-storage-hive]').exists()).toBe(true);
    setWidth(500);
    await flushPromises();
    expect(w.find('[data-view-switch]').exists()).toBe(false);
    expect(w.find('[data-storage-hive]').exists()).toBe(false);
    expect(w.find('[data-storage-table]').exists()).toBe(true);
    setWidth(1280);
    await flushPromises();
    expect(w.find('[data-storage-hive]').exists()).toBe(true);
  });

  it('one place: a compact card above the table, no switch', () => {
    sc.places = ref<StoragePlace[]>([sp('hub', 'Q Hub', { kind: 'hub' })]);
    const w = mountSc();
    expect(w.find('[data-view-switch]').exists()).toBe(false);
    expect(w.find('[data-hive-single]').exists()).toBe(true);
    expect(w.find('[data-hive-add]').attributes('href')).toBe('/downloads');
  });

  it('a menu choice stores «Хранится» there through setMode, with the undo toast', async () => {
    const undo = vi.fn(async () => undefined);
    h.setMode.mockResolvedValue({ undo });
    const w = mountSc();
    await showHive(w);
    await storeVia(w, 'folder:docs', 'phone');
    expect(h.setMode).toHaveBeenCalledTimes(1);
    expect(h.setMode).toHaveBeenCalledWith('folder:docs', 'phone', 'full', undefined);
    const [text, kind, , opts] = h.toast.mock.calls[0]!;
    expect(kind).toBe('success');
    expect(text).toBe('«Documents»: Phone — Хранится');
    await opts.action.onClick();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('a pointer drop does the same', async () => {
    const w = mountSc();
    await showHive(w);
    const at: Record<string, [number, number]> = { hub: [600, 100], pc: [100, 100], home: [350, 100], phone: [350, 300] };
    for (const el of w.findAll('[data-hive-cell]')) {
      const c = at[el.attributes('data-hive-cell')!]!;
      (el.element as HTMLElement).getBoundingClientRect = () => ({ left: c[0] - 60, right: c[0] + 60, top: c[1] - 50, bottom: c[1] + 50, width: 120, height: 100, x: c[0] - 60, y: c[1] - 50, toJSON: () => ({}) }) as DOMRect;
    }
    const down = new MouseEvent('pointerdown', { clientX: 100, clientY: 500, bubbles: true });
    Object.defineProperty(down, 'pointerId', { value: 7 });
    w.find('[data-tray-token="folder:docs"]').element.dispatchEvent(down);
    for (const [x, y] of [[120, 480], [340, 310]] as const) {
      const m = new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(m, 'pointerId', { value: 7 });
      window.dispatchEvent(m);
    }
    const up = new MouseEvent('pointerup', { clientX: 340, clientY: 310, bubbles: true });
    Object.defineProperty(up, 'pointerId', { value: 7 });
    window.dispatchEvent(up);
    await flushPromises();
    expect(h.setMode).toHaveBeenCalledWith('folder:docs', 'phone', 'full', undefined);
  });

  it('a rejected place does not call setMode and says why', async () => {
    node.current = makeNode({ ownership: ref('other') });
    const w = mountSc();
    await showHive(w);
    await w.find('[data-tray-token="folder:docs"]').trigger('keydown', { key: 'Enter' });
    await flushPromises();
    const item = document.body.querySelector('[data-store-on="home"]') as HTMLButtonElement;
    expect(item.disabled).toBe(false);
    expect((document.body.querySelector('[data-store-on="pc"]') as HTMLButtonElement).disabled).toBe(true);
    expect(h.setMode).not.toHaveBeenCalled();
  });

  it('not enough room on this computer: the album is refused, nothing is sent', async () => {
    node.current = makeNode({ disk: ref({ total: 500 * GB, free: 3 * GB }) });
    const w = mountSc();
    await showHive(w);
    await w.find('[data-tray-token="album:trip"]').trigger('keydown', { key: 'Enter' });
    await flushPromises();
    const item = document.body.querySelector('[data-store-on="pc"]') as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    expect(item.textContent).toContain('не поместится');
    expect(h.setMode).not.toHaveBeenCalled();
  });

  it('errors keep their codes: the only copy, a change made elsewhere, an unknown policy', async () => {
    const w = mountSc();
    await showHive(w);
    h.setMode.mockRejectedValueOnce(new StorageControlError('policy_unknown', 'x'));
    await storeVia(w, 'folder:docs', 'phone');
    expect(w.find('[data-sc-message]').text()).toBe('Не удалось прочитать настройки устройства. Попробуйте позже');
    h.setMode.mockRejectedValueOnce(new StorageControlError('changed_elsewhere', 'x'));
    await storeVia(w, 'folder:docs', 'phone');
    expect(w.find('[data-sc-message]').text()).toContain('уже изменили на другом устройстве');
    expect(h.refresh).toHaveBeenCalled();
  });

  it('no drop and no menu choice ever asks setMode for a mode below «Хранится»', async () => {
    const w = mountSc();
    await showHive(w);
    const rows = sc.rows.value as StorageRow[];
    const placesNow = sc.places.value as StoragePlace[];
    for (const r of rows) {
      for (const p of placesNow) {
        await w.find(`[data-tray-token="${r.id}"]`).trigger('keydown', { key: 'Enter' });
        await flushPromises();
        const item = document.body.querySelector(`[data-hive-menu] [data-store-on="${p.id}"]`) as HTMLButtonElement | null;
        if (item && !item.disabled) item.click();
        else document.body.querySelector('[data-hive-menu]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flushPromises();
      }
    }
    expect(h.setMode.mock.calls.length).toBeGreaterThan(0);
    for (const call of h.setMode.mock.calls) {
      expect(call[2]).toBe('full');
      expect(call[1]).not.toBe('hub');
    }
    // Exactly the places that did not already hold the row were asked, and each once.
    const asked = h.setMode.mock.calls.map((c) => `${c[0]}|${c[1]}`).sort();
    expect(new Set(asked).size).toBe(asked.length);
    expect(asked).not.toContain('folder:docs|pc'); // already stored there
  });

  it('dragging a folder from this computer to the phone changes only the phone', async () => {
    const w = mountSc();
    await showHive(w);
    const at: Record<string, [number, number]> = { hub: [600, 100], pc: [100, 100], home: [350, 100], phone: [350, 300] };
    for (const el of w.findAll('[data-hive-cell]')) {
      const c = at[el.attributes('data-hive-cell')!]!;
      (el.element as HTMLElement).getBoundingClientRect = () => ({ left: c[0] - 60, right: c[0] + 60, top: c[1] - 50, bottom: c[1] + 50, width: 120, height: 100, x: c[0] - 60, y: c[1] - 50, toJSON: () => ({}) }) as DOMRect;
    }
    const send = (type: string, x: number, y: number, target: EventTarget = window) => {
      const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(e, 'pointerId', { value: 3 });
      target.dispatchEvent(e);
    };
    send('pointerdown', 100, 100, w.find('[data-cell-btn="folder:docs|pc"]').element);
    send('pointermove', 130, 120);
    send('pointermove', 340, 310);
    send('pointerup', 340, 310);
    await flushPromises();
    expect(h.setMode).toHaveBeenCalledTimes(1);
    expect(h.setMode).toHaveBeenCalledWith('folder:docs', 'phone', 'full', undefined);
  });

  it('a drop that arrives while a change is in flight waits its turn; a newer one replaces it and says so', async () => {
    let finish!: (v: { undo: () => Promise<void> }) => void;
    h.setMode.mockImplementationOnce(() => new Promise((res) => { finish = res; }));
    const w = mountSc();
    await showHive(w);
    await storeVia(w, 'folder:docs', 'phone'); // goes out, waits
    await storeVia(w, 'folder:docs', 'home'); // queued
    await storeVia(w, 'folder:photo', 'home'); // replaces the queued one
    expect(h.setMode).toHaveBeenCalledTimes(1);
    expect(w.find('[data-sc-message]').text()).toContain('Не применено: «Documents» на «Home PC»');
    finish({ undo: async () => undefined });
    await flushPromises();
    expect(h.setMode).toHaveBeenCalledTimes(2);
    expect(h.setMode).toHaveBeenLastCalledWith('folder:photo', 'home', 'full', undefined);
  });

  it('a click on a folder in a cell opens the same mode popover as in the table', async () => {
    const w = mountSc();
    await showHive(w);
    await w.find('[data-cell-btn="folder:docs|pc"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-sc-popover] [data-place-popover]').exists()).toBe(true);
    expect(w.find('[data-opt="on_demand"]').exists()).toBe(true);
  });
});
