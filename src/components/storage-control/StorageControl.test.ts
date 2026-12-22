// @vitest-environment jsdom

import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  setMode: vi.fn(),
  refresh: vi.fn(),
  isDesktop: vi.fn(() => true),
  toast: vi.fn(),
}));
const sc = vi.hoisted(() => ({ rows: null as any, places: null as any, quota: null as any, loading: null as any, error: null as any }));
const node = vi.hoisted(() => ({ current: null as any }));
const route = vi.hoisted(() => ({ query: {} as Record<string, unknown> }));

vi.mock('vue-router', () => ({ useRoute: () => route }));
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
function place(over: Partial<Place> = {}): Place {
  return { mode: 'full', haveFiles: 10, haveBytes: 2 * GB, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over };
}
function row(id: string, name: string, places: Record<string, Place>, over: Partial<StorageRow> = {}): StorageRow {
  return { id, kind: 'folder', name, ownerName: null, files: 10, bytes: 2 * GB, unsafe: false, places, ...over };
}
function sp(id: string, name: string, over: Partial<StoragePlace> = {}): StoragePlace {
  return { id, kind: 'pc', name, online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null, ...over };
}

function setData() {
  sc.places = ref<StoragePlace[]>([
    sp('hub', 'Q Hub', { kind: 'hub' }),
    sp('pc', 'Laptop', { isThisDevice: true }),
    sp('home', 'Home PC', { kind: 'home', online: false }),
  ]);
  sc.rows = ref<StorageRow[]>([
    row('folder:docs', 'Documents', {
      hub: place({ mode: null }),
      pc: place(),
      home: place({ online: false }),
    }),
    row('folder:photo', 'Photos', {
      hub: place({ mode: null }),
      pc: place({ mode: 'full', haveFiles: 10, onlyHereFiles: 3 }),
      home: place({ mode: 'on_demand', haveFiles: 0, haveBytes: 0, state: 'on_demand', percent: 0, onlyHereFiles: 0 }),
    }, { unsafe: true }),
    row('root_files', 'x', { hub: place({ mode: null }), pc: place({ mode: 'on_demand', state: 'on_demand', haveFiles: 0, haveBytes: 0 }), home: place() }, { kind: 'root_files' }),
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
function mountSc(props: Record<string, unknown> = {}) {
  return mount(StorageControl, {
    props,
    attachTo: document.body,
    global: { stubs: { UiModal: UiModalStub, RouterLink: { template: '<a><slot /></a>' } } },
  });
}
const cell = (w: ReturnType<typeof mountSc>, r: string, p: string) => w.find(`[data-cell-btn="${r}|${p}"]`);

describe('StorageControl', () => {
  const { setLocale } = useI18n();
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    setLocale('ru');
    h.isDesktop.mockReturnValue(true);
    route.query = {};
    node.current = makeNode();
    setData();
    h.setMode.mockResolvedValue({ undo: vi.fn(async () => undefined) });
    h.refresh.mockResolvedValue(undefined);
  });

  it('this computer is «На паузе» or «Не на связи» in words in the table', () => {
    sc.places.value = sc.places.value.map((p: StoragePlace) => (p.id === 'pc' ? { ...p, paused: true } : p));
    expect(mountSc().find('[data-col="pc"] [data-this-device-status]').text()).toBe('На паузе');
    sc.places.value = sc.places.value.map((p: StoragePlace) => (p.id === 'pc' ? { ...p, paused: undefined, online: false } : p));
    const w = mountSc();
    expect(w.find('[data-col="pc"] [data-this-device-status]').text()).toBe('Не на связи');
    expect(w.find('[data-col="pc"] [data-this-device-tag]').text()).toBe('Это устройство');
  });

  it('renders the table: rows, places, state words, and no struck-out features', () => {
    const w = mountSc();
    expect(w.findAll('[data-row]').map((r) => r.attributes('data-row'))).toEqual(['folder:docs', 'folder:photo', 'root_files']);
    expect(cell(w, 'folder:docs', 'pc').text()).toContain('Хранится');
    expect(cell(w, 'folder:photo', 'home').text()).toContain('По запросу');
    expect(w.find('[data-row="root_files"] [data-row-name]').text()).toContain('Файлы в корне диска');
    expect(w.find('[data-quota]').text()).toBe('Занято 5 GB из 50 GB');
    expect(w.find('[data-this-device-tag]').text()).toBe('Это устройство');
    // D7: the status of this computer is in words, «Это устройство» is the second line
    expect(w.find('[data-col="pc"] [data-this-device-status]').text()).toBe('На связи');
    expect(w.find('[data-col="home"] [data-this-device-status]').exists()).toBe(false);
    const text = w.text();
    // An old hub (no `features`) shows none of the P5b features: they appear only by the hub's flags (HubRuleSwitch.test.ts).
    for (const struck of ['Перенести', 'Освободить место', 'Не хранить на Q Hub', 'Доступно мне', 'Переименовать']) {
      expect(text).not.toContain(struck);
    }
    expect(w.find('[data-only-one]').exists()).toBe(true);
  });

  it('the hub column is read-only: no button, only a state word', () => {
    const w = mountSc();
    expect(w.find('[data-cell-btn="folder:docs|hub"]').exists()).toBe(false);
    expect(w.find('[data-hub-cell]').exists()).toBe(true);
  });

  it('has a device chip row for narrow screens', () => {
    const w = mountSc();
    expect(w.findAll('[data-chip]').map((c) => c.attributes('data-chip'))).toEqual(['hub', 'pc', 'home']);
    expect(w.find('[data-chip="pc"]').attributes('aria-pressed')).toBe('true');
  });

  it('shows loading, error and empty states', async () => {
    sc.rows.value = []; sc.loading.value = true;
    expect(mountSc().find('[data-sc-loading]').exists()).toBe(true);
    sc.loading.value = false; sc.error.value = 'boom';
    expect(mountSc().find('[data-sc-error]').text()).toContain('boom');
    sc.error.value = null;
    expect(mountSc().find('[data-sc-empty]').exists()).toBe(true);
  });

  describe('popover', () => {
    it('opens as a floating popup (not aria-modal) with the three modes, current one checked', async () => {
      const w = mountSc();
      await cell(w, 'folder:docs', 'pc').trigger('click');
      await flushPromises();
      const pop = w.find('[data-sc-popover]');
      expect(pop.attributes('data-floating-popup')).toBeDefined();
      expect(pop.attributes('aria-modal')).toBeUndefined();
      expect(w.findAll('[role="radio"]').map((o) => o.attributes('data-opt'))).toEqual(['full', 'on_demand', 'none']);
      expect(w.find('[data-opt="full"]').attributes('aria-checked')).toBe('true');
    });

    it('Escape closes it and returns focus to the cell', async () => {
      const w = mountSc();
      const btn = cell(w, 'folder:docs', 'pc');
      await btn.trigger('click');
      await flushPromises();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await flushPromises();
      expect(w.find('[data-sc-popover]').exists()).toBe(false);
      expect(document.activeElement).toBe(btn.element);
    });

    it('the hub column header opens a read-only device card', async () => {
      const w = mountSc();
      await w.find('[data-device-btn="hub"]').trigger('click');
      await flushPromises();
      expect(w.find('[data-dp-hub-note]').exists()).toBe(true);
      expect(w.find('[role="radio"]').exists()).toBe(false);
    });

    it('a device header shows online state', async () => {
      const w = mountSc();
      await w.find('[data-device-btn="home"]').trigger('click');
      await flushPromises();
      expect(w.find('[data-dp-online]').text()).toBe('Не на связи');
    });
  });

  describe('releasing a copy goes through canRelease', () => {
    async function choose(w: ReturnType<typeof mountSc>, r: string, p: string, mode: string) {
      await cell(w, r, p).trigger('click');
      await flushPromises();
      await w.find(`[data-opt="${mode}"]`).trigger('click');
      await flushPromises();
    }

    it('ok: applies at once, without the confirmed flag, and offers undo', async () => {
      // Photos on pc has files only here => not ok; use Documents: hub holds every file.
      const w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'on_demand');
      expect(h.setMode).toHaveBeenCalledWith('folder:docs', 'pc', 'on_demand', undefined);
      const calls = h.toast.mock.calls;
      const [, , , opts] = calls[calls.length - 1]!;
      expect(opts.action.label).toBe('Отменить');
    });

    it('raising a mode needs no check and no dialog', async () => {
      const w = mountSc();
      await choose(w, 'folder:photo', 'home', 'full');
      expect(h.setMode).toHaveBeenCalledWith('folder:photo', 'home', 'full', undefined);
      expect(w.find('[data-sc-confirm]').exists()).toBe(false);
    });

    it('last_copy: the options are disabled with the reason, nothing is sent', async () => {
      const w = mountSc();
      await cell(w, 'folder:photo', 'pc').trigger('click');
      await flushPromises();
      for (const mode of ['on_demand', 'none']) {
        const o = w.find(`[data-opt="${mode}"]`);
        expect(o.attributes('disabled')).toBeDefined();
        expect(w.find(`[data-opt-hint="${mode}"]`).text()).toBe('Это единственная копия, сначала сохраните её в другом месте');
      }
      await w.find('[data-opt="none"]').trigger('click');
      expect(h.setMode).not.toHaveBeenCalled();
    });

    it('warn: asks with the names of the offline places, then sends without the confirmed flag', async () => {
      // Only the offline Home PC holds the other full copy; the hub holds nothing.
      sc.rows.value = [row('folder:docs', 'Documents', {
        hub: place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' }),
        pc: place({ onlyHereFiles: 0 }),
        home: place({ online: false, name: 'Home PC' }),
      })];
      const w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'none');
      expect(h.setMode).not.toHaveBeenCalled();
      expect(w.find('[data-sc-confirm-text]').text()).toContain('Home PC');
      await w.find('[data-sc-confirm-go]').trigger('click');
      await flushPromises();
      expect(h.setMode).toHaveBeenCalledWith('folder:docs', 'pc', 'none', undefined);
    });

    it('undo of an upgrade asks like any release when the other full copy is offline', async () => {
      // pc is on_demand; the hub holds nothing; the only other full copy is on the offline Home PC.
      sc.rows.value = [row('folder:docs', 'Documents', {
        hub: place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' }),
        pc: place({ mode: 'on_demand', haveFiles: 0, haveBytes: 0, state: 'on_demand', percent: 0 }),
        home: place({ online: false, name: 'Home PC' }),
      })];
      const undo = vi.fn(async () => undefined);
      h.setMode.mockResolvedValue({ undo });
      const w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'full');
      expect(h.setMode).toHaveBeenCalledWith('folder:docs', 'pc', 'full', undefined);
      // the upgrade landed: pc now holds everything
      sc.rows.value = [row('folder:docs', 'Documents', {
        hub: place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' }),
        pc: place(),
        home: place({ online: false, name: 'Home PC' }),
      })];
      const calls = h.toast.mock.calls;
      await calls[calls.length - 1]![3].action.onClick();
      await flushPromises();
      expect(undo).not.toHaveBeenCalled();
      expect(w.find('[data-sc-confirm-text]').text()).toContain('Home PC');
      await w.find('[data-sc-confirm-go]').trigger('click');
      await flushPromises();
      expect(undo).toHaveBeenCalledTimes(1);
    });

    it('warn: cancel sends nothing', async () => {
      sc.rows.value = [row('folder:docs', 'Documents', {
        hub: place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' }),
        pc: place(),
        home: place({ online: false, name: 'Home PC' }),
      })];
      const w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'none');
      await w.find('[data-sc-confirm-cancel]').trigger('click');
      await flushPromises();
      expect(h.setMode).not.toHaveBeenCalled();
      expect(w.find('[data-sc-confirm]').exists()).toBe(false);
    });

    it('unknown: asks «Не удаётся проверить…» and sends confirmed: true', async () => {
      sc.rows.value = [row('folder:docs', 'Documents', {
        hub: place({ mode: null, haveFiles: null, haveBytes: null, state: 'hidden' }),
        pc: place({ haveFiles: null, haveBytes: null, onlyHereFiles: null }),
      })];
      const w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'on_demand');
      expect(w.find('[data-sc-confirm-text]').text()).toBe('Не удаётся проверить, есть ли другие копии. Всё равно убрать?');
      expect(h.setMode).not.toHaveBeenCalled();
      await w.find('[data-sc-confirm-go]').trigger('click');
      await flushPromises();
      expect(h.setMode).toHaveBeenCalledWith('folder:docs', 'pc', 'on_demand', { confirmed: true });
    });

    it('the hook answering unknown_copies after an ok check still asks first', async () => {
      h.setMode.mockRejectedValueOnce(new StorageControlError('unknown_copies', 'no fresh map'));
      const w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'on_demand');
      expect(w.find('[data-sc-confirm]').attributes('data-confirm-kind')).toBe('unknown');
      await w.find('[data-sc-confirm-go]').trigger('click');
      await flushPromises();
      expect(h.setMode).toHaveBeenLastCalledWith('folder:docs', 'pc', 'on_demand', { confirmed: true });
    });

    it('changed_elsewhere: says so, refreshes the table', async () => {
      h.setMode.mockRejectedValueOnce(new StorageControlError('changed_elsewhere', 'x'));
      const w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'on_demand');
      expect(w.find('[data-sc-message]').text()).toContain('Это уже изменили на другом устройстве');
      expect(h.refresh).toHaveBeenCalled();
    });

    it('policy_unknown and last_copy from the hook have their own messages', async () => {
      h.setMode.mockRejectedValueOnce(new StorageControlError('policy_unknown', 'x'));
      let w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'on_demand');
      expect(w.find('[data-sc-message]').text()).toContain('Не удалось прочитать настройки устройства');
      h.setMode.mockRejectedValueOnce(new StorageControlError('last_copy', 'x'));
      w = mountSc();
      await choose(w, 'folder:docs', 'pc', 'none');
      expect(w.find('[data-sc-message]').text()).toContain('Это единственная копия, убрать её нельзя');
    });

    for (const own of ['unknown', 'other'] as const) {
      it(`ownership ${own}: this computer (by node id, not isThisDevice) shows its state but offers no lower mode`, async () => {
        // The hook marks isThisDevice only for an own service, so here the computer looks like any device.
        sc.places.value = sc.places.value.map((p: StoragePlace) => ({ ...p, isThisDevice: false }));
        node.current = makeNode({ ownership: ref(own), nodeId: ref('pc') });
        const w = mountSc();
        expect(w.find('[data-this-device-tag]').exists()).toBe(true);
        expect(cell(w, 'folder:docs', 'pc').text()).toContain('Хранится');
        await cell(w, 'folder:docs', 'pc').trigger('click');
        await flushPromises();
        for (const mode of ['on_demand', 'none']) {
          expect(w.find(`[data-opt="${mode}"]`).attributes('disabled')).toBeDefined();
          expect(w.find(`[data-opt-hint="${mode}"]`).text()).toContain('Недоступно');
        }
        await w.find('[data-opt="none"]').trigger('click');
        expect(h.setMode).not.toHaveBeenCalled();
        // another device is not affected
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flushPromises();
        await cell(w, 'folder:docs', 'home').trigger('click');
        await flushPromises();
        expect(w.find('[data-opt="on_demand"]').attributes('disabled')).toBeUndefined();
      });
    }

    it('own: this computer found by node id offers the lower modes', async () => {
      sc.places.value = sc.places.value.map((p: StoragePlace) => ({ ...p, isThisDevice: false }));
      const w = mountSc();
      await cell(w, 'folder:docs', 'pc').trigger('click');
      await flushPromises();
      expect(w.find('[data-opt="on_demand"]').attributes('disabled')).toBeUndefined();
    });

    it('the confirm dialog puts the focus on «Отмена», and closing returns it to the cell', async () => {
      sc.rows.value = [row('folder:docs', 'Documents', {
        hub: place({ mode: null, haveFiles: 0, haveBytes: 0, state: 'hidden' }),
        pc: place(),
        home: place({ online: false, name: 'Home PC' }),
      })];
      const w = mountSc();
      const btn = cell(w, 'folder:docs', 'pc');
      await btn.trigger('click');
      await flushPromises();
      await w.find('[data-opt="none"]').trigger('click');
      await flushPromises();
      expect(document.activeElement).toBe(w.find('[data-sc-confirm-cancel]').element);
      await w.find('[data-sc-confirm-cancel]').trigger('click');
      await flushPromises();
      expect(document.activeElement).toBe(cell(w, 'folder:docs', 'pc').element);
    });

    it('the unknown dialog is focused on «Отмена» too', async () => {
      sc.rows.value = [row('folder:docs', 'Documents', {
        hub: place({ mode: null, haveFiles: null, haveBytes: null, state: 'hidden' }),
        pc: place({ haveFiles: null, haveBytes: null, onlyHereFiles: null }),
      })];
      const w = mountSc();
      await cell(w, 'folder:docs', 'pc').trigger('click');
      await flushPromises();
      await w.find('[data-opt="on_demand"]').trigger('click');
      await flushPromises();
      expect(document.activeElement).toBe(w.find('[data-sc-confirm-cancel]').element);
    });
  });

  describe('this computer: free space and capacity preview', () => {
    it('disables «Хранить» when it does not fit, with the numbers', async () => {
      node.current = makeNode({ disk: ref({ total: 500 * GB, free: 1 * GB }) });
      const w = mountSc();
      await cell(w, 'root_files', 'pc').trigger('click');
      await flushPromises();
      expect(w.find('[data-opt="full"]').attributes('disabled')).toBeDefined();
      expect(w.find('[data-opt-hint="full"]').text()).toBe('Не хватает места: нужно 2 GB, свободно 1 GB');
    });

    it('previews an option on the capacity bar before the click, and clears on close', async () => {
      const w = mountSc();
      const base = w.find('[data-pc-cap-label]').text();
      await cell(w, 'root_files', 'pc').trigger('click');
      await flushPromises();
      await w.find('[data-opt="full"]').trigger('pointerenter');
      expect(w.find('[data-pc-cap-label]').text()).toMatch(/^Q Space займёт/);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await flushPromises();
      expect(w.find('[data-pc-cap-label]').text()).toBe(base);
    });
  });

  describe('cleanup and the this-computer panel', () => {
    it('the red bar is on top while cleanup is on', () => {
      node.current = makeNode({ features: ref(['cleanup']), cleanupUntil: ref(Date.now() + 600_000) });
      const w = mountSc();
      const html = w.html();
      expect(w.find('[data-cleanup-bar]').exists()).toBe(true);
      expect(html.indexOf('data-cleanup-bar')).toBeLessThan(html.indexOf('data-this-computer'));
    });

    it('outside the desktop app there is no panel and no cleanup', () => {
      h.isDesktop.mockReturnValue(false);
      const w = mountSc();
      expect(w.find('[data-this-computer]').exists()).toBe(false);
      expect(w.find('[data-cleanup-bar]').exists()).toBe(false);
      expect(w.find('[data-storage-table]').exists()).toBe(true);
    });
  });

  describe('empty rows', () => {
    it('hides «Файлы в корне диска» when it has no files, mutes other empty rows', () => {
      sc.rows.value = [
        row('root_files', 'x', { hub: place(), pc: place(), home: place() }, { kind: 'root_files', files: 0, bytes: 0 }),
        row('folder:empty', 'Empty', { hub: place(), pc: place(), home: place() }, { files: 0, bytes: 0 }),
        row('folder:docs', 'Documents', { hub: place(), pc: place(), home: place() }),
      ];
      const w = mountSc();
      expect(w.find('[data-row="root_files"]').exists()).toBe(false);
      expect(w.find('[data-row="folder:empty"]').attributes('data-empty')).toBe('true');
      expect(w.find('[data-row="folder:docs"]').attributes('data-empty')).toBeUndefined();
    });
    it('keeps the root files row when it has files', () => {
      expect(mountSc().find('[data-row="root_files"]').exists()).toBe(true);
    });
  });

  describe('?focus=', () => {
    it('scrolls to the row and focuses it (prop)', async () => {
      const scroll = vi.fn();
      (HTMLElement.prototype as any).scrollIntoView = scroll;
      const w = mountSc({ focus: 'folder:photo' });
      await flushPromises();
      expect(scroll).toHaveBeenCalled();
      expect(document.activeElement).toBe(w.find('[data-row-name="folder:photo"]').element);
    });

    it('reads ?focus= from the route', async () => {
      (HTMLElement.prototype as any).scrollIntoView = vi.fn();
      route.query = { focus: 'folder:docs' };
      const w = mountSc();
      await flushPromises();
      expect(document.activeElement).toBe(w.find('[data-row-name="folder:docs"]').element);
    });

    it('an unknown id is ignored without errors', async () => {
      const w = mountSc({ focus: 'folder:nope' });
      await flushPromises();
      expect(w.find('[data-storage-table]').exists()).toBe(true);
    });
  });

  describe('focus survives data refreshes', () => {
    it('replacing the rows with fresh objects keeps the focused cell element', async () => {
      const w = mountSc();
      const btn = cell(w, 'folder:docs', 'pc');
      (btn.element as HTMLElement).focus();
      sc.rows.value = sc.rows.value.map((r: StorageRow) => ({ ...r, places: { ...r.places, pc: { ...r.places.pc!, haveBytes: 1 } } }));
      await flushPromises();
      expect(cell(w, 'folder:docs', 'pc').element).toBe(btn.element);
      expect(document.activeElement).toBe(btn.element);
    });

    it('an open popover survives a refresh', async () => {
      const w = mountSc();
      await cell(w, 'folder:docs', 'pc').trigger('click');
      await flushPromises();
      const opt = w.find('[data-opt="full"]').element as HTMLElement;
      opt.focus();
      sc.rows.value = sc.rows.value.map((r: StorageRow) => ({ ...r }));
      await flushPromises();
      expect(w.find('[data-sc-popover]').exists()).toBe(true);
      expect(document.activeElement).toBe(w.find('[data-opt="full"]').element);
    });
  });
});
