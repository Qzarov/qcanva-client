// @vitest-environment jsdom
import { ref } from 'vue';
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { driveApi, type DriveMove } from '../../api/drive';
import { runBackHandlers } from '../../composables/useBackHandler';

const sc = vi.hoisted(() => ({ rows: null as any, places: null as any, quota: null as any, loading: null as any, error: null as any, features: null as any, refresh: vi.fn() }));
const node = vi.hoisted(() => ({ current: null as any }));
const toast = vi.hoisted(() => vi.fn());

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }));
vi.mock('../../desktop/bridge', () => ({
  isDesktop: () => false,
  bridge: { setCleanup: vi.fn(), request: vi.fn(), service: vi.fn() },
}));
vi.mock('../../desktop/useLocalNode', () => ({ useLocalNode: () => node.current }));
vi.mock('../../composables/useToast', () => ({ useToast: () => ({ show: toast }) }));
vi.mock('../../storage-control/useStorageControl', async (orig) => {
  const actual = await orig<typeof import('../../storage-control/useStorageControl')>();
  return { ...actual, useStorageControl: () => ({ ...sc, setMode: vi.fn() }) };
});

import { useI18n } from '../../composables/useI18n';
import type { Place, StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';
import StorageControl from './StorageControl.vue';
import MoveDialog from './MoveDialog.vue';

const GB = 1024 ** 3;
const place = (over: Partial<Place> = {}): Place => ({ mode: 'full', haveFiles: 10, haveBytes: 2 * GB, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over });
const empty = (): Place => place({ mode: 'on_demand', haveFiles: 0, haveBytes: 0, state: 'on_demand', percent: 0 });
const row = (id: string, name: string, over: Partial<StorageRow> = {}): StorageRow => ({
  id, kind: 'folder', name, ownerName: null, files: 10, bytes: 2 * GB, unsafe: false,
  places: { hub: place({ mode: null }), pc: place(), home: empty() }, ...over,
});
const sp = (id: string, name: string, over: Partial<StoragePlace> = {}): StoragePlace => ({ id, kind: 'pc', name, online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null, ...over });

const mv = (over: Partial<DriveMove> = {}): DriveMove => ({
  id: 'm1', folderId: 'docs', state: 'copying', from: { kind: 'device', nodeId: 'pc' }, to: { kind: 'device', nodeId: 'home' },
  progress: { files: 10, bytes: 2 * GB, verifiedFiles: 3, verifiedBytes: GB }, ...over,
});

let wrappers: Array<ReturnType<typeof mount>> = [];
async function mountSc(features: Record<string, boolean> = { move: true }) {
  sc.places = ref([sp('hub', 'Q Hub', { kind: 'hub' }), sp('pc', 'Laptop'), sp('home', 'Home PC', { kind: 'home', online: false })]);
  sc.rows = ref([
    row('folder:docs', 'Documents'),
    row('folder:sub', 'Sub', { parentId: 'docs', depth: 1 }),
    row('folder:photo', 'Photos'),
    row('album:a', 'Album', { kind: 'album' }),
  ]);
  sc.quota = ref(null);
  sc.loading = ref(false);
  sc.error = ref(null);
  sc.features = ref({ rules: false, move: false, drop: false, bytesQuota: false, downloadSource: false, ...features });
  const w = mount(StorageControl, { attachTo: document.body, global: { stubs: { RouterLink: true } } });
  wrappers.push(w);
  await flushPromises();
  return w;
}
const body = () => new DOMWrapper(document.body);
async function openCell(w: Awaited<ReturnType<typeof mountSc>>, rowId: string, placeId = 'pc') {
  await w.get(`[data-cell-btn="${rowId}|${placeId}"]`).trigger('click');
  await flushPromises();
}
async function openDialog(w: Awaited<ReturnType<typeof mountSc>>, rowId = 'folder:photo') {
  await openCell(w, rowId);
  await w.get('[data-move]').trigger('click');
  await flushPromises();
}
async function chooseAndGo(target = 'home') {
  await body().get(`[data-move-target="${target}"]`).setValue(true);
  await body().get('[data-move-go]').trigger('click');
  await flushPromises();
}

beforeEach(() => {
  localStorage.clear();
  useI18n().setLocale('ru');
  node.current = { ownership: ref('own'), nodeId: ref(null), info: ref(null), disk: ref(null), features: ref([]) };
  vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([]);
});
afterEach(() => {
  wrappers.forEach((w) => w.unmount());
  wrappers = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('«Перенести…»: the menu item', () => {
  it('is not there without features.move, and the hub is not asked for moves', async () => {
    const w = await mountSc({ move: false });
    await openCell(w, 'folder:photo');
    expect(w.find('[data-move]').exists()).toBe(false);
    expect(driveApi.listRecentMoves).not.toHaveBeenCalled();
  });

  it('is a native button for a folder on a place that holds it; not for an album or an empty place', async () => {
    const w = await mountSc();
    await openCell(w, 'folder:photo');
    const item = w.get('[data-move]');
    expect(item.element.tagName).toBe('BUTTON');
    expect(item.attributes('type')).toBe('button');
    expect(item.text()).toBe('Перенести…');
    await openCell(w, 'folder:photo', 'home');
    expect(w.find('[data-move]').exists()).toBe(false);
    await openCell(w, 'album:a');
    expect(w.find('[data-move]').exists()).toBe(false);
  });

  it('is not offered for a folder, its parent or its child with an active move; a nested row works', async () => {
    vi.mocked(driveApi.listRecentMoves).mockResolvedValue([mv()]);
    const w = await mountSc();
    for (const id of ['folder:docs', 'folder:sub']) {
      await openCell(w, id);
      expect(w.find('[data-move]').exists()).toBe(false);
      await openCell(w, id);
    }
    await openCell(w, 'folder:photo');
    expect(w.find('[data-move]').exists()).toBe(true);
    expect(w.get('[data-row="folder:docs"] [data-moving]').text()).toContain('Переносится');
  });

  it('Q Hub as a source: under the hub rule switch', async () => {
    const w = await mountSc({ move: true, rules: true, drop: true });
    await openCell(w, 'folder:photo', 'hub');
    await w.get('[data-move]').trigger('click');
    await flushPromises();
    expect(body().get('[data-move-summary]').text()).toContain('Q Hub');
    expect(body().find('[data-move-single]').exists()).toBe(true);
  });
});

describe('«Перенести…»: the dialog', () => {
  it('has no preselected target, is teleported, and names folder, source, target and sizes', async () => {
    const w = await mountSc({ move: true, rules: true });
    await openDialog(w);
    const dlg = body().get('[data-move-dialog]');
    expect(w.element.contains(dlg.element)).toBe(false);
    expect(dlg.findAll('[data-move-target]').map((i) => (i.element as HTMLInputElement).checked)).toEqual([false, false]);
    expect((body().get('[data-move-go]').element as HTMLButtonElement).disabled).toBe(true);
    await body().get('[data-move-target="home"]').setValue(true);
    const text = body().get('[data-move-summary]').text();
    for (const part of ['Photos', 'Laptop', 'Home PC', '2 GB', '10']) expect(text).toContain(part);
    expect((body().get('[data-move-go]').element as HTMLButtonElement).disabled).toBe(false);
  });

  it('a device as a target is not offered for Q Hub without features.rules', async () => {
    const w = await mountSc();
    await openDialog(w);
    expect(body().find('[data-move-target="hub"]').exists()).toBe(false);
  });

  it('cancel returns the focus to the menu item; nothing is sent', async () => {
    const create = vi.spyOn(driveApi, 'createMove');
    const w = await mountSc();
    await openDialog(w);
    await body().get('[data-move-cancel]').trigger('click');
    await flushPromises();
    expect(body().find('[data-move-dialog]').exists()).toBe(false);
    expect(document.activeElement).toBe(w.get('[data-move]').element);
    expect(create).not.toHaveBeenCalled();
  });

  it('sends the chosen pair, closes and returns the focus to the cell', async () => {
    const create = vi.spyOn(driveApi, 'createMove').mockResolvedValue(mv({ folderId: 'photo' }));
    const w = await mountSc();
    await openDialog(w);
    await chooseAndGo();
    expect(create).toHaveBeenCalledWith({ folderId: 'photo', from: { kind: 'device', nodeId: 'pc' }, to: { kind: 'device', nodeId: 'home' } });
    expect(body().find('[data-move-dialog]').exists()).toBe(false);
    expect(document.activeElement).toBe(w.get('[data-cell-btn="folder:photo|pc"]').element);
    expect(w.find('[data-move-progress="m1"]').exists()).toBe(true);
  });

  it('409 quota_would_exceed shows needBytes and freeBytes', async () => {
    vi.spyOn(driveApi, 'createMove').mockRejectedValue(new ApiError(409, 'quota_would_exceed', { code: 'quota_would_exceed', needBytes: 30 * GB, freeBytes: 20 * GB }));
    const w = await mountSc({ move: true, rules: true });
    await openDialog(w);
    await chooseAndGo('hub');
    const err = body().get('[data-move-error]').text();
    expect(err).toContain('30 GB');
    expect(err).toContain('20 GB');
    expect(err).not.toContain('quota_would_exceed');
  });

  it('other refusals are words, never codes', async () => {
    const create = vi.spyOn(driveApi, 'createMove');
    const w = await mountSc();
    await openDialog(w);
    for (const code of ['move_active', 'folder_shared', 'target_unavailable', 'same_place', 'something_new']) {
      create.mockRejectedValueOnce(new ApiError(409, code, { code }));
      await chooseAndGo();
      const text = body().get('[data-move-error]').text();
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toContain(code);
    }
  });

  it('409 prerequisite_flag_off hides the item', async () => {
    vi.spyOn(driveApi, 'createMove').mockRejectedValue(new ApiError(409, 'x', { code: 'prerequisite_flag_off', need: ['proof'] }));
    const w = await mountSc();
    await openDialog(w);
    await chooseAndGo();
    expect(body().find('[data-move-dialog]').exists()).toBe(false);
    expect(w.find('[data-move]').exists()).toBe(false);
    await openCell(w, 'folder:docs');
    expect(w.find('[data-move]').exists()).toBe(false);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Перенос'), 'error', expect.anything(), expect.anything());
  });

  it('need: ["drop"] hides the item only for Q Hub as a source', async () => {
    vi.spyOn(driveApi, 'createMove').mockRejectedValue(new ApiError(409, 'x', { code: 'prerequisite_flag_off', need: ['drop'] }));
    const w = await mountSc({ move: true, rules: true, drop: true });
    await openCell(w, 'folder:photo', 'hub');
    await w.get('[data-move]').trigger('click');
    await flushPromises();
    await chooseAndGo('pc');
    // Moving between devices still works, so the words are about Q Hub as a source only.
    expect(toast).toHaveBeenCalledWith('Перенести папку с Q Hub сейчас нельзя: на Q Hub выключено удаление его копий. Перенос между устройствами и на Q Hub работает', 'error', expect.anything(), expect.anything());
    await openCell(w, 'folder:docs', 'hub');
    expect(w.find('[data-move]').exists()).toBe(false);
    await openCell(w, 'folder:docs', 'pc');
    expect(w.find('[data-move]').exists()).toBe(true);
  });

  it('single copy is off by default for Q Hub as a source, warns when on, and is sent', async () => {
    const create = vi.spyOn(driveApi, 'createMove').mockResolvedValue(mv());
    const w = mount(MoveDialog, {
      props: { folder: 'Photos', files: 10, bytes: GB, from: { id: 'hub', name: 'Q Hub' }, targets: [{ id: 'pc', name: 'Laptop', online: true, freeBytes: null }], busy: false, error: null },
      attachTo: document.body,
    });
    wrappers.push(w);
    const box = body().get('[data-move-single]');
    expect((box.element as HTMLInputElement).checked).toBe(false);
    await box.setValue(true);
    expect(body().text()).toContain('файл будет потерян');
    await body().get('[data-move-target="pc"]').setValue(true);
    await body().get('[data-move-go]').trigger('click');
    expect(w.emitted('go')).toEqual([[{ to: 'pc', allowSingleCopy: true }]]);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('«Перенести…»: what the dialog promises about the source', () => {
  async function summary(over: Partial<Place>, extra?: (rows: StorageRow[]) => void) {
    const w = await mountSc();
    Object.assign(sc.rows.value[2].places.pc, over);
    extra?.(sc.rows.value);
    await openDialog(w);
    await body().get('[data-move-target="home"]').setValue(true);
    return body().get('[data-move-summary]').text();
  }

  it('freeing, for a source that keeps the folder in full', async () => {
    expect(await summary({})).toContain('«Laptop» освободится только после того');
  });

  it('nothing freed, for a source that keeps it on demand', async () => {
    const text = await summary({ mode: 'on_demand' });
    expect(text).toContain('перенос ничего там не освободит: уже скачанные файлы останутся');
    expect(text).not.toContain('освободится только после');
  });

  it('a Q Hub source never speaks of downloaded files, even with differing subfolders', async () => {
    const w = await mountSc({ move: true, rules: true, drop: true });
    sc.rows.value[1].hubRule = { mode: 'device_only', allowSingleCopy: false };
    await openCell(w, 'folder:docs', 'hub');
    await w.get('[data-move]').trigger('click');
    await flushPromises();
    await body().get('[data-move-target="pc"]').setValue(true);
    const text = body().get('[data-move-summary]').text();
    expect(text).toContain('«Q Hub» освободится только после того');
    expect(text).not.toContain('скачанн');
  });

  it('neutral words when subfolders differ or the setting is not known', async () => {
    for (const over of [{ hasExcludedNested: true }, { known: false }, { mode: 'none' as const }]) {
      const text = await summary(over);
      expect(text).toContain('освободится только то, что хранится там целиком');
      wrappers.forEach((w) => w.unmount());
      wrappers = [];
      document.body.innerHTML = '';
    }
  });
});

describe('«Перенести…»: progress from the hub', () => {
  async function withMove(over: Partial<DriveMove>) {
    vi.mocked(driveApi.listRecentMoves).mockResolvedValue([mv(over)]);
    return mountSc();
  }

  it('shows the operation on a fresh page with folder, places and verified counts', async () => {
    const w = await withMove({});
    const card = w.get('[data-move-progress="m1"]').text();
    for (const part of ['Documents', 'Laptop', 'Home PC', '3', '10', '1 GB', '2 GB']) expect(card).toContain(part);
  });

  it('blockedBy in words', async () => {
    for (const [code, words] of [['waiting_copies', 'проверенных копий пока не хватает'], ['target_offline', 'устройство не в сети'], ['quota', 'не хватает места'], ['source_last_copy', 'последнюю копию'], ['brand_new', 'ждёт']]) {
      const w = await withMove({ blockedBy: code as DriveMove['blockedBy'] });
      const text = w.get('[data-move-blocked]').text().toLowerCase();
      expect(text).toContain(words);
      expect(text).not.toContain(code!);
    }
  });

  it('cancel in copying and verified at once, in releasing after a question', async () => {
    const cancel = vi.spyOn(driveApi, 'cancelMove').mockResolvedValue(mv({ state: 'cancelled' }));
    for (const state of ['copying', 'verified', 'releasing'] as const) {
      const w = await withMove({ state });
      await w.get('[data-move-stop]').trigger('click');
      if (state === 'releasing') await w.get('[data-move-stop-yes]').trigger('click');
      await flushPromises();
      expect(w.get('[data-move-progress="m1"]').text()).toContain('отменён');
    }
    expect(cancel).toHaveBeenCalledTimes(3);
  });

  it('a cancel that came too late says so in words', async () => {
    vi.spyOn(driveApi, 'cancelMove').mockRejectedValue(new ApiError(409, 'already_finished', { code: 'already_finished' }));
    const w = await withMove({});
    await w.get('[data-move-stop]').trigger('click');
    await flushPromises();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('уже закончился'), 'error', expect.anything(), expect.anything());
  });

  it('a stop refused while Q Hub frees space says so and can be pressed again', async () => {
    const cancel = vi.spyOn(driveApi, 'cancelMove').mockRejectedValue(new ApiError(503, 'x', { code: 'hub_drop_in_progress' }));
    const w = await withMove({});
    await w.get('[data-move-stop]').trigger('click');
    await flushPromises();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('пока не остановлен'), 'error', expect.anything(), expect.anything());
    expect(w.get('[data-move-stop]').attributes('disabled')).toBeUndefined();
    await w.get('[data-move-stop]').trigger('click');
    await flushPromises();
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('a cancel that got no answer is «unknown», and says nothing once the move is seen cancelled', async () => {
    vi.spyOn(driveApi, 'cancelMove').mockRejectedValue(new ApiError(503, 'x'));
    const w = await withMove({});
    await w.get('[data-move-stop]').trigger('click');
    await flushPromises();
    expect(w.get('[data-sc-message]').text()).toContain('неизвестно, остановлен ли перенос');

    toast.mockClear();
    vi.mocked(driveApi.listRecentMoves).mockResolvedValue([mv()]);
    const again = await mountSc();
    vi.mocked(driveApi.listRecentMoves).mockResolvedValue([mv({ state: 'cancelled' })]);
    await again.get('[data-move-stop]').trigger('click');
    await flushPromises();
    expect(again.get('[data-move-progress="m1"]').text()).toContain('отменён');
    expect(toast).not.toHaveBeenCalled();
    expect(again.find('[data-sc-message]').exists()).toBe(false);
  });

  it.each(['done', 'failed'] as const)('drops «unknown whether it stopped» once the move ends %s', async (state) => {
    vi.spyOn(driveApi, 'cancelMove').mockRejectedValue(new ApiError(503, 'x'));
    const w = await withMove({});
    await w.get('[data-move-stop]').trigger('click');
    await flushPromises();
    expect(w.find('[data-sc-message]').exists()).toBe(true);
    vi.mocked(driveApi.listRecentMoves).mockResolvedValue([mv({ state })]);
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(w.find('[data-sc-message]').exists()).toBe(false);
  });

  it('a second stop is sent while the first is still on its way', async () => {
    const cancel = vi.spyOn(driveApi, 'cancelMove').mockReturnValue(new Promise(() => {}));
    vi.mocked(driveApi.listRecentMoves).mockResolvedValue([mv(), mv({ id: 'm2', folderId: 'photo', state: 'releasing' })]);
    const w = await mountSc();
    await w.get('[data-move-progress="m1"] [data-move-stop]').trigger('click');
    await w.get('[data-move-progress="m2"] [data-move-stop]').trigger('click');
    await w.get('[data-move-progress="m2"] [data-move-stop-yes]').trigger('click');
    expect(cancel.mock.calls.map((c) => c[0])).toEqual(['m1', 'm2']);
  });

  it('stuckFiles: the count in words and no action', async () => {
    const w = await withMove({ state: 'releasing', stuckFiles: 2 });
    const stuck = w.get('[data-move-stuck]');
    expect(stuck.text()).toContain('2');
    expect(stuck.findAll('button')).toHaveLength(0);
  });

  it('C1: «Источник не тронут» only when the hub says nothing was freed', async () => {
    for (const state of ['failed', 'cancelled'] as const) {
      for (const [releaseStarted, has, hasNot] of [
        [false, 'Источник не тронут', 'могла освободиться'],
        [true, 'могла освободиться', 'не тронут'],
        [undefined, 'Проверьте папку', 'не тронут'],
      ] as const) {
        const w = await withMove({ state, releaseStarted, error: state === 'failed' ? { code: 'target_lost' } : null });
        // An ended move that needs nothing is behind «Ещё».
        if (state === 'cancelled') await w.get('[data-moves-more]').trigger('click');
        const text = w.get('[data-move-progress="m1"]').text();
        expect(text).toContain(has);
        expect(text).not.toContain(hasNot);
        if (state === 'cancelled') expect(text).not.toContain(releaseStarted === undefined ? 'могла' : 'Проверьте папку на «Laptop» и');
      }
    }
  });

  it('I2: error.code picks the words; an unknown code is the generic text', async () => {
    for (const [code, words] of [['target_lost', 'вышел из аккаунта'], ['target_unavailable', 'недоступен'], ['brand_new', 'Перенос не удался']] as const) {
      const w = await withMove({ state: 'failed', releaseStarted: false, error: { code } });
      const text = w.get('[data-move-progress="m1"]').text();
      expect(text).toContain(words);
      expect(text).not.toContain(code);
    }
  });

  it('I1: a finished move from the hub is a card that can be hidden for good; the map refreshes once', async () => {
    sc.refresh.mockClear();
    const w = await withMove({ state: 'done' });
    expect(sc.refresh).toHaveBeenCalledTimes(1);
    await w.get('[data-moves-more]').trigger('click');
    await w.get('[data-move-dismiss]').trigger('click');
    expect(w.find('[data-move-progress="m1"]').exists()).toBe(false);
    const again = await mountSc();
    expect(again.find('[data-move-progress="m1"]').exists()).toBe(false);
  });
});

describe('«Перенести…»: I3, features.drop', () => {
  it('Q Hub is not offered as a source when drop is false or absent', async () => {
    for (const features of [{ move: true, rules: true, drop: false }, { move: true, rules: true }] as Record<string, boolean>[]) {
      const w = await mountSc(features);
      await openCell(w, 'folder:photo', 'hub');
      expect(w.find('[data-move]').exists()).toBe(false);
      w.unmount();
      wrappers.pop();
    }
  });
});

describe('«Перенести…»: I5, the request in flight', () => {
  function pending() {
    let resolve: (m: DriveMove) => void = () => {};
    let reject: (e: unknown) => void = () => {};
    vi.spyOn(driveApi, 'createMove').mockImplementation(() => new Promise((a, b) => { resolve = a; reject = b; }));
    return { resolve: (m: DriveMove) => resolve(m), reject: (e: unknown) => reject(e) };
  }

  it('cannot be closed by «Отмена», Escape or Back, and says it is sending', async () => {
    const req = pending();
    const w = await mountSc();
    await openDialog(w);
    await chooseAndGo();
    expect(body().get('[data-move-sending]').text()).toContain('Отправляем');
    await body().get('[data-move-cancel]').trigger('click');
    await body().get('[role="dialog"][aria-modal="true"]').trigger('keydown', { key: 'Escape' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(runBackHandlers()).toBe(true);
    await flushPromises();
    expect(body().find('[data-move-dialog]').exists()).toBe(true);
    expect(body().get('[data-move-cancel]').attributes('aria-disabled')).toBe('true');
    req.resolve(mv({ folderId: 'photo' }));
    await flushPromises();
    expect(body().find('[data-move-dialog]').exists()).toBe(false);
  });

  it('after 15 s: the outcome is unknown, the moves are read again, nothing claims failure', async () => {
    vi.useFakeTimers();
    try {
      pending();
      const w = await mountSc();
      await openDialog(w);
      await chooseAndGo();
      vi.mocked(driveApi.listRecentMoves).mockClear();
      await vi.advanceTimersByTimeAsync(15_000);
      await flushPromises();
      expect(body().find('[data-move-dialog]').exists()).toBe(false);
      const text = w.get('[data-sc-message]').text();
      expect(text).toContain('неизвестно');
      expect(text).not.toContain('Не удалось начать');
      expect(driveApi.listRecentMoves).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a lost answer (no HTTP status) is unknown too', async () => {
    vi.spyOn(driveApi, 'createMove').mockRejectedValue(new TypeError('Failed to fetch'));
    const w = await mountSc();
    await openDialog(w);
    await chooseAndGo();
    expect(w.get('[data-sc-message]').text()).toContain('неизвестно');
  });

  it('a late answer does not touch another dialog', async () => {
    const req = pending();
    const w = await mountSc();
    await openDialog(w);
    await chooseAndGo();
    const rows = sc.rows.value;
    sc.rows.value = rows.filter((r: StorageRow) => r.id !== 'folder:photo');
    await flushPromises();
    expect(body().find('[data-move-dialog]').exists()).toBe(false);
    sc.rows.value = rows;
    await openDialog(w, 'folder:docs');
    req.reject(new ApiError(409, 'folder_shared', { code: 'folder_shared' }));
    await flushPromises();
    expect(body().get('[data-move-dialog]').text()).toContain('Documents');
    expect(body().find('[data-move-error]').exists()).toBe(false);
    expect(body().find('[data-move-sending]').exists()).toBe(false);
    expect(w.get('[data-sc-message]').text()).toContain('Photos');
  });
});

describe('«Перенести…»: Q Hub is freeing space', () => {
  it('the dialog says the move did not start and lets the person repeat it', async () => {
    const create = vi.spyOn(driveApi, 'createMove').mockRejectedValue(new ApiError(503, 'x', { code: 'hub_drop_in_progress' }));
    const w = await mountSc();
    await openDialog(w);
    await chooseAndGo();
    expect(body().text()).toContain('Перенос не начат: Q Hub сейчас освобождает место');
    await chooseAndGo();
    expect(create).toHaveBeenCalledTimes(2);
  });
});
