// @vitest-environment jsdom
import { computed, defineComponent, h as vh, onScopeDispose, ref } from 'vue';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ desktop: true, flag: true, push: vi.fn(), setMode: vi.fn(), refresh: vi.fn(), scCalls: vi.fn(), consumers: 0, starts: 0 }));
const node = vi.hoisted(() => ({ current: null as any }));
const store = vi.hoisted(() => ({ rows: null as any, places: null as any }));

vi.mock('./bridge', () => ({
  isDesktop: () => h.desktop,
  isStorageControlEnabled: () => h.flag,
  bridge: {},
}));
vi.mock('./useLocalNode', () => ({ useLocalNode: () => node.current }));
vi.mock('vue-router', () => ({ useRoute: () => ({ name: 'home', path: '/home' }), useRouter: () => ({ push: h.push }) }));
vi.mock('../storage-control/useStorageControl', async (orig) => {
  const actual = await orig<typeof import('../storage-control/useStorageControl')>();
  return {
    ...actual,
    useStorageControl: () => (h.scCalls(), (() => {
      // as the real hook: the shared runtime starts with its first consumer and stops with its last
      if (++h.consumers === 1) h.starts += 1;
      onScopeDispose(() => { h.consumers -= 1; });
    })(), {
      rows: computed(() => store.rows.value),
      places: computed(() => store.places.value),
      quota: ref(null), loading: ref(false), error: ref(null),
      setMode: h.setMode, refresh: h.refresh,
    }),
  };
});

import { useI18n } from '../composables/useI18n';
import { useToast } from '../composables/useToast';
import { HUB_PLACE_ID, type Place, type StorageRow } from '../storage-control/model';
import { StorageControlError } from '../storage-control/useStorageControl';
import DesktopShellHost from './DesktopShellHost.vue';
import DesktopStorageMenuItem from './DesktopStorageMenuItem.vue';
import { __resetStorageFlowForTests } from './storageFlow';

enableAutoUnmount(afterEach);
const GB = 1024 ** 3;
const UiModalStub = { template: '<div data-modal><slot /></div>' };

function place(over: Partial<Place> = {}): Place {
  return { mode: 'on_demand', haveFiles: 0, haveBytes: 0, onlyHereFiles: 0, state: 'on_demand', percent: null, online: true, known: true, ...over };
}
function row(id: string, kind: 'folder' | 'album', thisPlace: Place, others: Record<string, Place> = {}): StorageRow {
  return {
    id, kind, name: id, ownerName: null, files: 10, bytes: 10 * GB, unsafe: false,
    places: { [HUB_PLACE_ID]: place({ mode: null, haveFiles: 10, haveBytes: 10 * GB, state: 'stored' }), n1: thisPlace, ...others },
  };
}
const storedHere = () => place({ mode: 'full', haveFiles: 10, haveBytes: 10 * GB, state: 'stored', onlyHereFiles: 0 });

function setRows(rows: StorageRow[]) { store.rows = ref(rows); }

async function mountItem(props: Record<string, unknown>, withHost = true) {
  const done = vi.fn();
  const Parent = defineComponent({
    setup: () => () => vh('div', [
      vh(DesktopStorageMenuItem, { ...props, onDone: done }),
      withHost ? vh(DesktopShellHost) : null,
    ]),
  });
  const w = mount(Parent, {
    attachTo: document.body,
    global: { stubs: { UiModal: UiModalStub } },
  });
  await vi.dynamicImportSettled();
  await flushPromises();
  return { w, done };
}
const folder = (id = 'f1') => ({ items: [{ key: `folder:${id}`, id, kind: 'folder', name: id }] });
const box = (w: Awaited<ReturnType<typeof mountItem>>['w']) => w.find('[role="menuitemcheckbox"]');

describe('DesktopStorageMenuItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    useToast().toasts.value = [];
    localStorage.clear();
    localStorage.setItem('token', 't');
    localStorage.setItem('accessMode', 'user');
    localStorage.setItem('currentUser', JSON.stringify({ id: 'u1' }));
    localStorage.setItem('qspace.desktop.connectOfferShown.u1', '1');
    document.body.innerHTML = '';
    __resetStorageFlowForTests();
    h.desktop = true;
    h.flag = true;
    h.setMode.mockResolvedValue({ undo: vi.fn() });
    node.current = {
      state: ref('synced'), infoLoaded: ref(true), ownership: ref('own'), nodeId: ref('n1'), features: ref(['subscriptions']),
      info: ref({ node_id: 'n1' }), disk: ref({ total: 500 * GB, free: 100 * GB }), refresh: h.refresh,
    };
    store.places = ref([
      { id: 'n1', name: 'Ноут', isThisDevice: true, supportsSubscriptions: true, policyKnown: true, online: true, kind: 'computer' },
      { id: 'd2', name: 'Телефон', isThisDevice: false, supportsSubscriptions: true, policyKnown: true, online: false, kind: 'phone' },
    ]);
    setRows([row('folder:f1', 'folder', place())]);
  });

  describe('where it is shown', () => {
    it('shows for a Q Space folder, with the menu item class and role', async () => {
      const { w } = await mountItem(folder());
      const b = box(w);
      expect(b.exists()).toBe(true);
      expect(b.classes()).toContain('explorer-ctx-item');
      expect(b.text()).toContain('Хранить на компьютере');
      expect(b.get('[data-dsmi-meta]').text()).toBe('10 GB');
    });

    it('shows for an album of the sidebar when the service has subscriptions', async () => {
      setRows([row('album:a1', 'album', place())]);
      expect(box((await mountItem({ albumId: 'a1' })).w).exists()).toBe(true);
    });

    it('shows for an album entry of the explorer menu', async () => {
      setRows([row('album:a1', 'album', place())]);
      expect(box((await mountItem({ items: [{ key: 'album:a1', id: 'a1', kind: 'album' }] })).w).exists()).toBe(true);
    });

    it('hides an album when the service has no subscriptions feature', async () => {
      setRows([row('album:a1', 'album', place())]);
      node.current.features.value = [];
      expect(box((await mountItem({ albumId: 'a1' })).w).exists()).toBe(false);
    });

    it('hides an album when this computer does not take albums', async () => {
      setRows([row('album:a1', 'album', place())]);
      store.places.value[0].supportsSubscriptions = false;
      expect(box((await mountItem({ albumId: 'a1' })).w).exists()).toBe(false);
    });

    it.each([
      ['a Yandex Disk folder', { key: 'yandex-folder:/Docs', id: '/Docs', kind: 'yandex-dir' }],
      ['the Yandex Disk root', { key: 'clouds:yandex', kind: 'yandex-root' }],
      ['a Yandex Disk file', { key: 'yandex-file:/a.pdf', kind: 'yandex-file' }],
      ['a file', { key: 'drive-file:x1', id: 'x1', kind: 'drive-file' }],
      ['a photo', { key: 'photo:x1', id: 'x1', kind: 'photo' }],
      ['a canvas', { key: 'canvas:c1', id: 'c1', kind: 'canvas' }],
      ['the home root', { key: 'qspace:home', kind: 'home' }],
      ['a section', { key: 'section:x', kind: 'section' }],
    ])('is hidden for %s', async (_n, entry) => {
      expect(box((await mountItem({ items: [entry] })).w).exists()).toBe(false);
    });

    it('is hidden when there is more than one entry', async () => {
      const items = [...folder('f1').items, ...folder('f2').items];
      expect(box((await mountItem({ items })).w).exists()).toBe(false);
    });

    it('is hidden for a folder the map does not know', async () => {
      expect(box((await mountItem(folder('nope'))).w).exists()).toBe(false);
    });

    it.each([
      ['a file', { items: [{ key: 'drive-file:x1', id: 'x1', kind: 'drive-file' }] }],
      ['a Yandex Disk folder', { items: [{ key: 'yandex-folder:/D', id: '/D', kind: 'yandex-dir' }] }],
      ['an empty place', { items: [] }],
      ['no items at all', {}],
      ['a multiple selection', { items: [{ key: 'folder:f1', id: 'f1', kind: 'folder' }, { key: 'folder:f2', id: 'f2', kind: 'folder' }] }],
    ])('does not even load the item or ask for storage data for %s', async (_n, props) => {
      const { w } = await mountItem(props);
      expect(box(w).exists()).toBe(false);
      expect(h.scCalls).not.toHaveBeenCalled();
      expect(h.refresh).not.toHaveBeenCalled();
    });

    it('is hidden outside the desktop shell', async () => {
      h.desktop = false;
      expect(box((await mountItem(folder())).w).exists()).toBe(false);
    });

    it('is hidden when the storage control flag is off', async () => {
      h.flag = false;
      expect(box((await mountItem(folder())).w).exists()).toBe(false);
    });

    it.each(['other', 'unknown'])('is hidden when the service ownership is %s', async (o) => {
      node.current.ownership.value = o;
      expect(box((await mountItem(folder())).w).exists()).toBe(false);
    });
  });

  describe('what it says', () => {
    it('is checked when stored here', async () => {
      setRows([row('folder:f1', 'folder', storedHere())]);
      expect(box((await mountItem(folder())).w).attributes('aria-checked')).toBe('true');
    });

    it('is unchecked when not stored', async () => {
      expect(box((await mountItem(folder())).w).attributes('aria-checked')).toBe('false');
    });

    it('is «mixed» with «Частично» when only part is stored', async () => {
      setRows([row('folder:f1', 'folder', place({ state: 'partial', haveFiles: 3, haveBytes: 3 * GB }))]);
      const b = box((await mountItem(folder())).w);
      expect(b.attributes('aria-checked')).toBe('mixed');
      expect(b.get('[data-dsmi-meta]').text()).toBe('Частично');
    });

    it('is disabled with a reason when there is not enough space, and a click does nothing', async () => {
      node.current.disk.value = { total: 500 * GB, free: 4 * GB };
      const { w, done } = await mountItem(folder());
      const b = box(w);
      expect(b.attributes('aria-disabled')).toBe('true');
      expect(w.get('[data-dsmi-why]').text()).toBe('Не хватает места: нужно 10 GB, свободно 4 GB');
      expect(b.attributes('aria-describedby')).toBe(w.get('[data-dsmi-why]').attributes('id'));
      await b.trigger('click');
      await flushPromises();
      expect(h.setMode).not.toHaveBeenCalled();
      expect(done).not.toHaveBeenCalled();
    });

    it('counts only what is still missing when part is already here', async () => {
      node.current.disk.value = { total: 500 * GB, free: 4 * GB };
      setRows([row('folder:f1', 'folder', place({ state: 'partial', haveFiles: 7, haveBytes: 7 * GB }))]);
      expect(box((await mountItem(folder())).w).attributes('aria-disabled')).toBeUndefined();
    });

    it('does not block turning off for lack of space', async () => {
      node.current.disk.value = { total: 500 * GB, free: 0 };
      setRows([row('folder:f1', 'folder', storedHere())]);
      expect(box((await mountItem(folder())).w).attributes('aria-disabled')).toBeUndefined();
    });

    it('is disabled with a reason while this computer\'s settings are unknown', async () => {
      setRows([row('folder:f1', 'folder', place({ known: false, mode: null }))]);
      const { w } = await mountItem(folder());
      expect(box(w).attributes('aria-disabled')).toBe('true');
      expect(w.get('[data-dsmi-why]').text()).toContain('ещё не загружены');
    });
  });

  describe('turning it on and off', () => {
    it('on: sets this computer\'s own rule for the folder to «Хранится» and closes the menu', async () => {
      const { w, done } = await mountItem(folder());
      await box(w).trigger('click');
      await flushPromises();
      expect(h.setMode).toHaveBeenCalledWith('folder:f1', 'n1', 'full', undefined);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('works for a nested folder through its own row', async () => {
      setRows([row('folder:f1', 'folder', storedHere()), row('folder:child', 'folder', place())]);
      const { w } = await mountItem(folder('child'));
      await box(w).trigger('click');
      await flushPromises();
      expect(h.setMode).toHaveBeenCalledTimes(1);
      expect(h.setMode).toHaveBeenCalledWith('folder:child', 'n1', 'full', undefined);
    });

    it('off: another full copy is online, so it is released at once', async () => {
      setRows([row('folder:f1', 'folder', storedHere())]);
      const { w } = await mountItem(folder());
      await box(w).trigger('click');
      await flushPromises();
      expect(h.setMode).toHaveBeenCalledWith('folder:f1', 'n1', 'on_demand', undefined);
      expect(w.find('[data-sc-confirm]').exists()).toBe(false);
    });

    it('off with warn: the other copies are on switched-off devices, so it asks first', async () => {
      const r = row('folder:f1', 'folder', storedHere(), {
        d2: place({ mode: 'full', haveFiles: 10, haveBytes: 10 * GB, state: 'stored', online: false, name: 'Телефон' }),
      });
      r.places[HUB_PLACE_ID] = place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' });
      setRows([r]);
      const { w } = await mountItem(folder());
      await box(w).trigger('click');
      await flushPromises();
      expect(h.setMode).not.toHaveBeenCalled();
      const dlg = w.get('[data-sc-confirm]');
      expect(dlg.attributes('data-confirm-kind')).toBe('warn');
      expect(dlg.get('[data-sc-confirm-text]').text()).toContain('Телефон');
      await dlg.get('[data-sc-confirm-go]').trigger('click');
      await flushPromises();
      // `warn` is asked in the dialog and sent plain
      expect(h.setMode).toHaveBeenCalledWith('folder:f1', 'n1', 'on_demand', undefined);
      expect(w.find('[data-sc-confirm]').exists()).toBe(false);
    });

    it('off with warn: «Отмена» changes nothing', async () => {
      const r = row('folder:f1', 'folder', storedHere(), {
        d2: place({ mode: 'full', haveFiles: 10, haveBytes: 10 * GB, state: 'stored', online: false, name: 'Телефон' }),
      });
      r.places[HUB_PLACE_ID] = place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' });
      setRows([r]);
      const { w } = await mountItem(folder());
      await box(w).trigger('click');
      await flushPromises();
      await w.get('[data-sc-confirm-cancel]').trigger('click');
      await flushPromises();
      expect(h.setMode).not.toHaveBeenCalled();
      expect(w.find('[data-sc-confirm]').exists()).toBe(false);
    });

    it('off with unknown copies: asks, and sends the confirmed path', async () => {
      setRows([row('folder:f1', 'folder', { ...storedHere(), onlyHereFiles: null })]);
      const { w } = await mountItem(folder());
      await box(w).trigger('click');
      await flushPromises();
      expect(h.setMode).not.toHaveBeenCalled();
      expect(w.get('[data-sc-confirm]').attributes('data-confirm-kind')).toBe('unknown');
      await w.get('[data-sc-confirm-go]').trigger('click');
      await flushPromises();
      expect(h.setMode).toHaveBeenCalledWith('folder:f1', 'n1', 'on_demand', { confirmed: true });
    });

    it('off with the last copy: says so and does not call setMode', async () => {
      setRows([row('folder:f1', 'folder', { ...storedHere(), onlyHereFiles: 2 })]);
      const { w } = await mountItem(folder());
      await box(w).trigger('click');
      await flushPromises();
      expect(h.setMode).not.toHaveBeenCalled();
      expect(useToast().toasts.value.map((x) => x.message)).toContain('Это единственная копия, убрать её нельзя');
    });

    it('asks when the service answers unknown_copies to a plain release', async () => {
      setRows([row('folder:f1', 'folder', storedHere())]);
      h.setMode.mockRejectedValueOnce(new StorageControlError('unknown_copies', 'x'));
      const { w } = await mountItem(folder());
      await box(w).trigger('click');
      await flushPromises();
      expect(w.get('[data-sc-confirm]').attributes('data-confirm-kind')).toBe('unknown');
      await w.get('[data-sc-confirm-go]').trigger('click');
      await flushPromises();
      expect(h.setMode).toHaveBeenLastCalledWith('folder:f1', 'n1', 'on_demand', { confirmed: true });
    });

    it('shows the hub\'s refusal as a plain sentence', async () => {
      h.setMode.mockRejectedValueOnce(new StorageControlError('last_copy', 'x'));
      const { w } = await mountItem(folder());
      await box(w).trigger('click');
      await flushPromises();
      expect(useToast().toasts.value.map((x) => x.message)).toContain('Это единственная копия, убрать её нельзя');
    });
  });

  it('keeps working after the menu is gone: the question still appears and the change still lands', async () => {
    setRows([row('folder:f1', 'folder', { ...storedHere(), onlyHereFiles: null })]);
    const show = ref(true);
    const Parent = defineComponent({
      setup: () => () => vh('div', [
        show.value ? vh(DesktopStorageMenuItem, { ...folder(), onDone: () => { show.value = false; } }) : null,
        vh(DesktopShellHost),
      ]),
    });
    const w = mount(Parent, { attachTo: document.body, global: { stubs: { UiModal: UiModalStub } } });
    await vi.dynamicImportSettled();
    await flushPromises();
    await w.get('[role="menuitemcheckbox"]').trigger('click');
    await flushPromises();
    expect(w.find('[role="menuitemcheckbox"]').exists()).toBe(false);
    await w.get('[data-sc-confirm-go]').trigger('click');
    await flushPromises();
    expect(h.setMode).toHaveBeenCalledWith('folder:f1', 'n1', 'on_demand', { confirmed: true });
  });

  describe('keyboard', () => {
    it('arrows walk through the menu items through ours, and Enter and Space toggle', async () => {
      const Menu = defineComponent({
        setup: () => () => vh('div', { role: 'menu' }, [
          vh('button', { role: 'menuitem', id: 'before' }, 'a'),
          vh(DesktopStorageMenuItem, { ...folder() }),
          vh('button', { role: 'menuitem', id: 'after' }, 'z'),
        ]),
      });
      const w = mount(Menu, { attachTo: document.body });
      await vi.dynamicImportSettled();
      await flushPromises();
      const key = async (el: Element, k: string, type = 'keydown') => { el.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true })); await flushPromises(); };
      const box1 = w.get('[role="menuitemcheckbox"]').element as HTMLElement;
      const where = w.get('[data-ctx-action="store-where"]').element as HTMLElement;
      (w.get('#before').element as HTMLElement).focus();
      await key(document.activeElement!, 'ArrowDown');
      expect(document.activeElement).toBe(box1);
      await key(box1, 'ArrowDown');
      expect(document.activeElement).toBe(where);
      await key(where, 'ArrowDown');
      expect(document.activeElement).toBe(w.get('#after').element);
      await key(w.get('#after').element, 'ArrowUp');
      expect(document.activeElement).toBe(where);
      await key(where, 'ArrowUp');
      expect(document.activeElement).toBe(box1);

      await key(box1, 'Enter');
      expect(h.setMode).toHaveBeenCalledTimes(1);
      expect(h.setMode).toHaveBeenLastCalledWith('folder:f1', 'n1', 'full', undefined);
      await key(box1, ' ', 'keydown');
      expect(h.setMode).toHaveBeenCalledTimes(1);
      await key(box1, ' ', 'keyup');
      expect(h.setMode).toHaveBeenCalledTimes(2);
    });
  });

  describe('safety checks at the moment of the action', () => {
    it('does not change anything when the service stopped being the person\'s own after the menu opened', async () => {
      const { w } = await mountItem(folder());
      node.current.ownership.value = 'other';
      await w.get('[role="menuitemcheckbox"]').trigger('click');
      await flushPromises();
      expect(h.setMode).not.toHaveBeenCalled();
      expect(useToast().toasts.value.map((x) => x.message)).toContain('Недоступно: служба этого компьютера не подтверждена как ваша');
    });

    it('does not apply a confirmed release when ownership changed while the question was open', async () => {
      setRows([row('folder:f1', 'folder', { ...storedHere(), onlyHereFiles: null })]);
      const { w } = await mountItem(folder());
      await w.get('[role="menuitemcheckbox"]').trigger('click');
      await flushPromises();
      node.current.ownership.value = 'unknown';
      await w.get('[data-sc-confirm-go]').trigger('click');
      await flushPromises();
      expect(h.setMode).not.toHaveBeenCalled();
    });

    it('closes the question when its folder disappears', async () => {
      setRows([row('folder:f1', 'folder', { ...storedHere(), onlyHereFiles: null })]);
      const { w } = await mountItem(folder());
      await w.get('[role="menuitemcheckbox"]').trigger('click');
      await flushPromises();
      expect(w.find('[data-sc-confirm]').exists()).toBe(true);
      store.rows.value = [];
      await flushPromises();
      expect(w.find('[data-sc-confirm]').exists()).toBe(false);
      expect(h.setMode).not.toHaveBeenCalled();
    });
  });

  describe('how long the storage data is kept', () => {
    afterEach(() => vi.useRealTimers());

    it('two openings within 30 s start it once; 60 s after the last one it is dropped', async () => {
      h.consumers = 0;
      h.starts = 0;
      const first = await mountItem(folder(), false);
      vi.useFakeTimers();
      first.w.unmount();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(h.consumers).toBe(1);
      vi.useRealTimers();
      const second = await mountItem(folder(), false);
      expect(h.starts).toBe(1);
      vi.useFakeTimers();
      second.w.unmount();
      await vi.advanceTimersByTimeAsync(59_000);
      expect(h.consumers).toBe(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(h.consumers).toBe(0);
      expect(h.starts).toBe(1);
    });

    it('is not dropped while a menu stays open longer than that', async () => {
      h.consumers = 0;
      const open = await mountItem(folder(), false);
      vi.useFakeTimers();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(h.consumers).toBeGreaterThan(0);
      open.w.unmount();
      await vi.advanceTimersByTimeAsync(61_000);
      expect(h.consumers).toBe(0);
    });
  });

  describe('«Где ещё хранится»', () => {
    it('opens Q Control with the row in focus and closes the menu', async () => {
      const { w, done } = await mountItem(folder('f1'));
      await w.get('[data-ctx-action="store-where"]').trigger('click');
      expect(h.push).toHaveBeenCalledWith({ path: '/settings', query: { section: 'devices', focus: 'folder:f1' } });
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('does the same for an album', async () => {
      setRows([row('album:a1', 'album', place())]);
      const { w } = await mountItem({ albumId: 'a1' });
      await w.get('[data-ctx-action="store-where"]').trigger('click');
      expect(h.push).toHaveBeenCalledWith({ path: '/settings', query: { section: 'devices', focus: 'album:a1' } });
    });

  });
});
