// @vitest-environment jsdom

import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSafety: vi.fn(), getStorageMap: vi.fn(), getLogoutImpact: vi.fn(),
  service: vi.fn(), request: vi.fn(), openFolder: vi.fn(), autostartGet: vi.fn(), autostartSet: vi.fn(),
  logout: vi.fn(), refresh: vi.fn(), resumeConfirmed: vi.fn(), restoreMissing: vi.fn(), setCleanup: vi.fn(),
}));
const node = vi.hoisted(() => ({ current: null as any }));

vi.mock('../../desktop/bridge', () => ({
  bridge: {
    service: h.service, request: h.request, openFolder: h.openFolder, autostartGet: h.autostartGet,
    autostartSet: h.autostartSet, logout: h.logout, resumeConfirmed: h.resumeConfirmed,
    restoreMissing: h.restoreMissing, setCleanup: h.setCleanup,
  },
}));
vi.mock('../../api/drive', async (orig) => ({ ...(await orig<typeof import('../../api/drive')>()), driveApi: { getSafety: h.getSafety, getStorageMap: h.getStorageMap, getLogoutImpact: h.getLogoutImpact } }));
vi.mock('../../desktop/useLocalNode', () => ({ useLocalNode: () => node.current }));
vi.mock('../../desktop/ConnectComputerDialog.vue', () => ({ default: { emits: ['close'], template: '<div data-connect-dialog-stub />' } }));

import { ApiError } from '../../api/client';
import { useI18n } from '../../composables/useI18n';
import ThisComputerPanel from './ThisComputerPanel.vue';

function makeNode(over: Record<string, unknown> = {}) {
  return {
    state: ref('synced'),
    ownership: ref('own'),
    nodeId: ref('pc'),
    info: ref({ root: '/home/u/Q Space', autostart: true }),
    disk: ref({ total: 500e9, free: 200e9 }),
    pause: ref(null),
    features: ref(['pause']),
    progress: ref({ doneBytes: 0, totalBytes: 0, materializedBytes: 100e9, activePaths: [] }),
    cleanupUntil: ref(null),
    refresh: h.refresh,
    ...over,
  };
}

const UiModalStub = { template: '<div data-modal><slot /></div>' };
function mountPanel(props: Record<string, unknown> = {}) {
  return mount(ThisComputerPanel, {
    props,
    attachTo: document.body,
    global: { stubs: { UiModal: UiModalStub, RouterLink: { template: '<a><slot /></a>' } } },
  });
}

describe('ThisComputerPanel: connecting this computer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.getSafety.mockResolvedValue({ notOnHub: { devices: [] } });
    h.getStorageMap.mockRejectedValue(new Error('no map'));
    useI18n().setLocale('ru');
    document.body.innerHTML = '';
    h.autostartGet.mockResolvedValue(true);
    h.refresh.mockResolvedValue(undefined);
  });

  it('offers «Подключить этот компьютер» for not_connected and opens the same dialog', async () => {
    node.current = makeNode({ state: ref('not_connected'), infoLoaded: ref(true) });
    const w = mountPanel();
    const b = w.get('[data-pc-connect]');
    expect(b.text()).toBe('Подключить этот компьютер');
    await b.trigger('click');
    expect(w.find('[data-connect-dialog-stub]').exists()).toBe(true);
  });

  it('shows no connect button, and no «not connected» text, before the service has answered', () => {
    node.current = makeNode({ state: ref('not_connected'), infoLoaded: ref(false) });
    const w = mountPanel();
    expect(w.find('[data-pc-connect]').exists()).toBe(false);
    expect(w.get('[data-pc-line]').text().trim()).toBe('');
  });

  it.each(['synced', 'wrong_account', 'service_stopped'])('has no connect button in state %s', (st) => {
    node.current = makeNode({ state: ref(st), infoLoaded: ref(true) });
    expect(mountPanel().find('[data-pc-connect]').exists()).toBe(false);
  });
});

describe('ThisComputerPanel', () => {
  const { setLocale } = useI18n();
  beforeEach(() => {
    vi.clearAllMocks();
    h.getLogoutImpact.mockResolvedValue({ toZero: { files: 0, bytes: 0, sample: [] }, belowRequired: { files: 0, bytes: 0, sample: [] } });
    setLocale('ru');
    node.current = makeNode();
    h.autostartGet.mockResolvedValue(true);
    h.autostartSet.mockImplementation(async (v: boolean) => v);
    h.refresh.mockResolvedValue(undefined);
    for (const f of [h.service, h.request, h.openFolder, h.logout]) f.mockResolvedValue({});
    document.body.innerHTML = '';
  });

  const line = (w: ReturnType<typeof mountPanel>) => w.find('[data-pc-line]').text();

  it('renders nothing outside the desktop app (state unavailable)', () => {
    node.current = makeNode({ state: ref('unavailable') });
    expect(mountPanel().find('[data-this-computer]').exists()).toBe(false);
  });

  const texts: Array<[string, string]> = [
    ['agent_missing', 'Служба Q Space не найдена. Переустановите приложение.'],
    ['agent_too_old', 'Служба Q Space устарела. Обновите приложение.'],
    ['not_connected', 'Подключите его, чтобы папки и альбомы открывались без интернета'],
    ['wrong_account', 'Этот компьютер не входит в таблицу'],
    ['service_stopped', 'Служба Q Space не запущена'],
    ['offline', 'Нет связи с Q Hub. Изменения отправятся, когда связь появится'],
    ['guard_stop', 'Синхронизация остановлена'],
    ['paused', 'Синхронизация на паузе'],
    ['syncing', 'Синхронизируется'],
    ['synced', 'Всё синхронизировано'],
  ];
  for (const [state, text] of texts) {
    it(`state ${state} has its own plain text`, () => {
      node.current = makeNode({
        state: ref(state),
        pause: ref(state === 'guard_stop' ? { id: 'p', code: 'other', restorable: false } : null),
      });
      const w = mountPanel();
      expect(w.find('[data-pc-state]').attributes('data-pc-state')).toBe(state);
      expect(line(w)).toContain(text);
    });
  }

  it('syncing shows what is left to download', () => {
    node.current = makeNode({
      state: ref('syncing'),
      progress: ref({ doneBytes: 1 * 1024 ** 3, totalBytes: 3 * 1024 ** 3, materializedBytes: 0, activePaths: [] }),
    });
    expect(line(mountPanel())).toBe('Скачивается, осталось 2 GB');
  });

  it('service_stopped offers "Запустить службу" and starts it', async () => {
    node.current = makeNode({ state: ref('service_stopped') });
    const w = mountPanel();
    await w.find('[data-pc-start]').trigger('click');
    await flushPromises();
    expect(h.service).toHaveBeenCalledWith('start');
    expect(h.refresh).toHaveBeenCalled();
  });

  it('agent_* and not_connected offer no controls', () => {
    for (const s of ['agent_missing', 'agent_too_old', 'not_connected']) {
      node.current = makeNode({ state: ref(s) });
      const w = mountPanel();
      expect(w.find('[data-pc-pause]').exists()).toBe(false);
      expect(w.find('[data-pc-menu-btn]').exists()).toBe(false);
    }
  });

  it('pause and resume go through the service', async () => {
    let w = mountPanel();
    await w.find('[data-pc-pause]').trigger('click');
    await flushPromises();
    expect(h.request).toHaveBeenCalledWith('pause');
    node.current = makeNode({ state: ref('paused') });
    w = mountPanel();
    await w.find('[data-pc-resume]').trigger('click');
    await flushPromises();
    expect(h.request).toHaveBeenCalledWith('resume');
  });

  it('a guard stop shows the notice and no pause button', () => {
    node.current = makeNode({
      state: ref('guard_stop'),
      pause: ref({ id: 'p1', code: 'local_files_missing', restorable: true, files: 3, of: 9 }),
    });
    const w = mountPanel();
    expect(w.find('[data-guard-stop="local_files_missing"]').exists()).toBe(true);
    expect(w.find('[data-pc-pause]').exists()).toBe(false);
  });

  it('opens the folder', async () => {
    const w = mountPanel();
    await w.find('[data-pc-open]').trigger('click');
    expect(h.openFolder).toHaveBeenCalledWith('/home/u/Q Space');
  });

  it('wrong account: only disconnect, nothing else', async () => {
    node.current = makeNode({ state: ref('wrong_account'), ownership: ref('other') });
    const w = mountPanel();
    expect(w.find('[data-pc-pause]').exists()).toBe(false);
    expect(w.find('[data-pc-open]').exists()).toBe(false);
    await w.find('[data-pc-menu-btn]').trigger('click');
    expect(w.find('[data-pc-autostart]').exists()).toBe(false);
    expect(w.find('[data-pc-disconnect]').exists()).toBe(true);
  });

  it('autostart toggles through the bridge', async () => {
    const w = mountPanel();
    await flushPromises();
    await w.find('[data-pc-menu-btn]').trigger('click');
    const item = w.find('[data-pc-autostart]');
    expect(item.attributes('aria-checked')).toBe('true');
    await item.trigger('click');
    await flushPromises();
    expect(h.autostartSet).toHaveBeenCalledWith(false);
    expect(w.find('[data-pc-autostart]').attributes('aria-checked')).toBe('false');
  });

  it('menu is a floating popup without aria-modal, closes on Escape', async () => {
    const w = mountPanel();
    await w.find('[data-pc-menu-btn]').trigger('click');
    const menu = w.find('[data-pc-menu]');
    expect(menu.attributes('data-floating-popup')).toBeDefined();
    expect(menu.attributes('aria-modal')).toBeUndefined();
    await menu.trigger('keydown', { key: 'Escape' });
    expect(w.find('[data-pc-menu]').exists()).toBe(false);
  });

  it('disconnect asks first, then calls logout', async () => {
    const w = mountPanel();
    await w.find('[data-pc-menu-btn]').trigger('click');
    await w.find('[data-pc-disconnect]').trigger('click');
    expect(h.logout).not.toHaveBeenCalled();
    expect(w.find('[data-pc-disconnect-dialog]').text()).toContain('Файлы в /home/u/Q Space останутся на диске');
    await flushPromises();
    await w.find('[data-pc-disconnect-go]').trigger('click');
    await flushPromises();
    expect(h.logout).toHaveBeenCalledTimes(1);
  });

  it('disconnect: files only on this computer are warned about, the button says «Отключить всё равно»; the text does not promise that nothing changes elsewhere', async () => {
    h.getSafety.mockResolvedValue({ notOnHub: { devices: [{ nodeId: 'pc', files: 1, bytes: 10 }] } });
    const w = mountPanel();
    await w.find('[data-pc-menu-btn]').trigger('click');
    await w.find('[data-pc-disconnect]').trigger('click');
    await flushPromises();
    const dlg = w.get('[data-pc-disconnect-dialog]');
    expect(dlg.get('[data-pc-disconnect-only-here]').text()).toContain('1 файл (10 B) есть только на этом компьютере');
    expect(dlg.text()).not.toContain('ничего не изменится');
    expect(dlg.text()).toContain('пустой папкой');
    expect(dlg.get('[data-pc-disconnect-go]').text()).toBe('Отключить всё равно');
    await dlg.get('[data-pc-disconnect-go]').trigger('click');
    await flushPromises();
    expect(h.logout).toHaveBeenCalledTimes(1);
  });

  it('disconnect: both sources failed: «Не удалось проверить…» and «Отключить всё равно»', async () => {
    h.getSafety.mockRejectedValue(new Error('500'));
    const w = mountPanel();
    await w.find('[data-pc-menu-btn]').trigger('click');
    await w.find('[data-pc-disconnect]').trigger('click');
    await flushPromises();
    expect(w.get('[data-pc-disconnect-only-here]').text()).toContain('Не удалось проверить, есть ли файлы только на этом компьютере');
    expect(w.get('[data-pc-disconnect-go]').text()).toBe('Отключить всё равно');
    expect(w.get('[data-pc-disconnect-go]').attributes('disabled')).toBeUndefined();
  });

  it('disconnect: nothing only-here (map says 0): no warning, normal button', async () => {
    h.getStorageMap.mockResolvedValue({ folders: [{ folderId: 'a', devices: [{ nodeId: 'pc', files: 1, bytes: 1, onlyHereFiles: 0 }] }], albums: [] });
    const w = mountPanel();
    await w.find('[data-pc-menu-btn]').trigger('click');
    await w.find('[data-pc-disconnect]').trigger('click');
    await flushPromises();
    expect(w.find('[data-pc-disconnect-only-here]').exists()).toBe(false);
    expect(w.get('[data-pc-disconnect-go]').text()).toBe('Отключить');
  });

  it('the disconnect dialog focuses «Отмена», and closing returns the focus to the menu button', async () => {
    const w = mountPanel();
    await w.find('[data-pc-menu-btn]').trigger('click');
    await w.find('[data-pc-disconnect]').trigger('click');
    await flushPromises();
    expect(document.activeElement).toBe(w.find('[data-pc-disconnect-cancel]').element);
    await w.find('[data-pc-disconnect-cancel]').trigger('click');
    await flushPromises();
    expect(document.activeElement).toBe(w.find('[data-pc-menu-btn]').element);
  });

  it('a guard stop that is replaced by another one remounts the notice', async () => {
    const pause = ref({ id: 'A', code: 'local_files_missing', restorable: true, files: 1, of: 2 });
    node.current = makeNode({ state: ref('guard_stop'), pause });
    const w = mountPanel();
    const first = w.find('[data-guard-stop]').element;
    pause.value = { id: 'B', code: 'local_files_missing', restorable: true, files: 1, of: 2 };
    await flushPromises();
    expect(w.find('[data-guard-stop]').element).not.toBe(first);
  });

  it('failure of an action is shown', async () => {
    h.request.mockRejectedValueOnce(new Error('boom'));
    const w = mountPanel();
    await w.find('[data-pc-pause]').trigger('click');
    await flushPromises();
    expect(w.find('[data-pc-error]').text()).toContain('boom');
  });

  describe('capacity bar', () => {
    it('shows how much Q Space takes and what is free', () => {
      const w = mountPanel({ wantBytes: 100 * 1024 ** 3 });
      expect(w.find('[data-pc-cap-label]').text()).toBe('Q Space занимает 100 GB');
      expect(w.find('[data-pc-cap-free]').text()).toContain('Свободно');
    });
    it('D5: counts what the service reports on disk (materialized_bytes) when no folder is set to «Хранится»', () => {
      node.current = makeNode({ progress: ref({ doneBytes: 0, totalBytes: 0, materializedBytes: 348, activePaths: [] }) });
      const w = mountPanel({ wantBytes: 0 });
      expect(w.find('[data-pc-cap-label]').text()).toBe('Q Space занимает 348 B');
    });
    it('previews an option before the click', () => {
      const w = mountPanel({ wantBytes: 10 * 1024 ** 3, previewBytes: 5 * 1024 ** 3 });
      expect(w.find('[data-pc-cap-label]').text()).toBe('Q Space займёт 15 GB');
    });
    it('says how much is short when it does not fit', () => {
      node.current = makeNode({
        disk: ref({ total: 100 * 1024 ** 3, free: 10 * 1024 ** 3 }),
        progress: ref({ doneBytes: 0, totalBytes: 0, materializedBytes: 0, activePaths: [] }),
      });
      const w = mountPanel({ wantBytes: 50 * 1024 ** 3, previewBytes: 0 });
      expect(w.find('[data-pc-capacity]').classes()).toContain('over');
      expect(w.find('[data-pc-cap-label]').text()).toMatch(/^Не хватит /);
    });
    it('is hidden without disk data or when not connected', () => {
      node.current = makeNode({ disk: ref(null) });
      expect(mountPanel().find('[data-pc-capacity]').exists()).toBe(false);
      node.current = makeNode({ state: ref('service_stopped') });
      expect(mountPanel().find('[data-pc-capacity]').exists()).toBe(false);
    });
  });

  it('cleanup switch appears only with the "cleanup" feature', () => {
    expect(mountPanel().find('[data-cleanup-switch]').exists()).toBe(false);
    node.current = makeNode({ features: ref(['pause', 'cleanup']) });
    expect(mountPanel().find('[data-cleanup-switch]').exists()).toBe(true);
  });
});

describe('ThisComputerPanel: files at risk on disconnect', () => {
  const empty = { files: 0, bytes: 0, sample: [] };
  const risk = {
    nodeId: 'pc', belowRequired: empty, truncated: false,
    toZero: { files: 1, bytes: 10, sample: [{ fileId: 'i', name: 'a.jpg', path: '/a.jpg', copiesAfter: 0, required: 2 }] },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    h.getSafety.mockResolvedValue({ notOnHub: { devices: [] } });
    h.getStorageMap.mockResolvedValue({ folders: [] });
    h.getLogoutImpact.mockResolvedValue(risk);
    h.logout.mockResolvedValue({});
    h.autostartGet.mockResolvedValue(true);
    h.refresh.mockResolvedValue(undefined);
    useI18n().setLocale('ru');
    document.body.innerHTML = '';
    node.current = makeNode();
  });

  async function openDialog() {
    const w = mountPanel();
    await w.find('[data-pc-menu-btn]').trigger('click');
    await w.find('[data-pc-disconnect]').trigger('click');
    await flushPromises();
    return w;
  }

  it('lists the files, keeps «Отмена» focused and cancels without disconnecting', async () => {
    const w = await openDialog();
    expect(h.getLogoutImpact).toHaveBeenCalledWith('pc');
    expect(w.findAll('[data-impact-file]')).toHaveLength(1);
    expect(document.activeElement).toBe(w.get('[data-pc-disconnect-cancel]').element);
    const text = w.get('[data-pc-disconnect-dialog] .dlg-t');
    expect(text.text()).toContain('Синхронизация остановится');
    expect(text.element.compareDocumentPosition(w.get('[data-logout-impact]').element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await w.get('[data-pc-disconnect-cancel]').trigger('click');
    expect(h.logout).not.toHaveBeenCalled();
  });

  it('«Отключить всё равно» disconnects exactly once on a double click', async () => {
    const w = await openDialog();
    const go = w.get('[data-pc-disconnect-go]');
    expect(go.text()).toBe('Отключить всё равно');
    const el = go.element as HTMLButtonElement;
    el.click();
    el.click();
    await flushPromises();
    expect(h.logout).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['404', () => Promise.reject(new ApiError(404, 'x', { code: 'feature_disabled' }))],
    ['409 prerequisite_flag_off', () => Promise.reject(new ApiError(409, 'x', { code: 'prerequisite_flag_off' }))],
  ])('%s: the dialog is as before', async (_name, answer) => {
    h.getLogoutImpact.mockImplementation(answer);
    const w = await openDialog();
    expect(w.find('[data-logout-impact]').exists()).toBe(false);
    expect(w.find('[data-impact-unknown]').exists()).toBe(false);
    expect(w.get('[data-pc-disconnect-dialog]').text()).toContain('останутся на диске');
    expect(w.get('[data-pc-disconnect-go]').text()).toBe('Отключить');
    expect(w.get('[data-pc-disconnect-go]').attributes('disabled')).toBeUndefined();
  });

  it('a failed check is said plainly, can be repeated and never blocks', async () => {
    h.getLogoutImpact.mockRejectedValue(new TypeError('Failed to fetch'));
    const w = await openDialog();
    expect(w.get('[data-impact-unknown]').text()).toContain('Не удалось проверить');
    expect(document.activeElement).toBe(w.get('[data-pc-disconnect-cancel]').element);
    expect(w.get('[data-pc-disconnect-go]').text()).toBe('Отключить всё равно');
    await w.get('[data-impact-recheck]').trigger('click');
    await flushPromises();
    expect(h.getLogoutImpact).toHaveBeenCalledTimes(2);
    await w.get('[data-pc-disconnect-go]').trigger('click');
    expect(h.logout).toHaveBeenCalledTimes(1);
  });

  it('both checks failed: one «Не удалось проверить», the button stays and is described by it', async () => {
    h.getStorageMap.mockRejectedValue(new Error('offline'));
    h.getSafety.mockRejectedValue(new Error('offline'));
    h.getLogoutImpact.mockRejectedValue(new TypeError('Failed to fetch'));
    const w = await openDialog();
    const warn = w.get('[data-pc-disconnect-only-here]');
    expect(warn.text()).toBe(useI18n().t('dskDisconnectUnknown'));
    expect(warn.attributes('role')).toBe('alert');
    expect(w.get('[data-impact-unknown]').text()).toBe('Проверить снова');
    expect(w.get('[data-impact-recheck]').attributes('aria-describedby')).toBe(warn.attributes('id'));
    expect(warn.attributes('id')).toBeTruthy();
  });

  it('a hub that hangs holds the button for 8 s at most; «Отмена» works meanwhile', async () => {
    vi.useFakeTimers();
    try {
      h.getLogoutImpact.mockReturnValue(new Promise(() => undefined));
      const w = await openDialog();
      expect(w.get('[data-pc-disconnect-go]').attributes('disabled')).toBeDefined();
      expect(w.get('[data-pc-disconnect-cancel]').attributes('disabled')).toBeUndefined();
      await vi.advanceTimersByTimeAsync(8000);
      await flushPromises();
      expect(w.get('[data-pc-disconnect-go]').attributes('disabled')).toBeUndefined();
      expect(w.find('[data-impact-unknown]').exists()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ThisComputerPanel: folders the service holds back', () => {
  const { setLocale } = useI18n();
  const entry = (name: string, owner: string | null = 'other') => ({ name, path: `Общее/${name}`, owner });
  const show = (n: number, over: Record<string, unknown> = {}) => {
    node.current = makeNode({ held: ref(Array.from({ length: n }, (_, i) => ({ ...entry(`П${i}`), kind: 'folder' }))), ...over });
    return mountPanel();
  };
  beforeEach(() => {
    vi.clearAllMocks();
    setLocale('ru');
    h.autostartGet.mockResolvedValue(true);
    document.body.innerHTML = '';
  });

  it.each([
    [1, 'Синхронизировано, кроме 1 папки'], [2, 'Синхронизировано, кроме 2 папок'],
    [5, 'Синхронизировано, кроме 5 папок'], [21, 'Синхронизировано, кроме 21 папки'],
  ])('does not say «всё» while %i are held', (n, text) => {
    const w = show(n);
    expect(w.get('[data-pc-line]').text()).toBe(text);
    expect(w.get('[data-pc-line]').classes()).toContain('st-pause');
  });

  it.each([
    [1, 'Синхронизировано, кроме 1 папки или файла'], [2, 'Синхронизировано, кроме 2 папок и файлов'],
    [21, 'Синхронизировано, кроме 21 папки или файла'],
  ])('does not call a held item a folder when it may be a file (%i)', (n, text) => {
    node.current = makeNode({ held: ref(Array.from({ length: n }, (_, i) => entry(`П${i}`))) });
    expect(mountPanel().get('[data-pc-line]').text()).toBe(text);
  });

  it('in English', () => {
    setLocale('en');
    expect(show(1).get('[data-pc-line]').text()).toBe('In sync, except 1 folder');
    expect(show(2).get('[data-pc-line]').text()).toBe('In sync, except 2 folders');
  });

  it('lists one entry per folder: why, what to do, where', () => {
    node.current = makeNode({ held: ref([entry('Счета'), entry('Фото', 'own'), entry('Разное', null)]) });
    const w = mountPanel();
    const items = w.findAll('[data-held-folder]');
    expect(items).toHaveLength(3);
    expect(items[0]!.text()).toContain('Папка «Счета» не отправляется на сервер: она под «не на Q Hub», а её перенесли в общую папку другого человека. Файлы остаются на этом компьютере.');
    expect(items[0]!.text()).toContain('Верните папку на прежнее место или снимите «не на Q Hub».');
    expect(items[0]!.text()).toContain('Общее/Счета');
    expect(items[1]!.text()).toContain('«Фото» не отправляется на сервер: перенос не принят, правило «не на Q Hub» и общий доступ несовместимы. Файлы остаются на этом компьютере.');
    expect(items[1]!.text()).toContain('Верните на прежнее место или снимите «не на Q Hub».');
    expect(items[1]!.text()).not.toContain('вашу общую папку');
    expect(items[2]!.text()).toContain('«Разное» не отправляется на сервер. Файлы остаются на этом компьютере.');
    expect(items[2]!.text()).not.toContain('Папка «Разное»');
    expect(w.get('[data-held]').attributes('aria-label')).toBe('Папки, которые не отправляются на сервер');
  });

  it('keeps the other states word for word, with the block under them', () => {
    const w = show(1, { state: ref('paused') });
    expect(w.get('[data-pc-line]').text()).toBe('Синхронизация на паузе');
    expect(w.find('[data-held]').exists()).toBe(true);
  });

  it('says nothing new without held folders, or for a computer of another account', () => {
    const plain = show(0);
    expect(plain.get('[data-pc-line]').text()).toBe('Всё синхронизировано');
    expect(plain.find('[data-held]').exists()).toBe(false);
    expect(show(1, { state: ref('wrong_account'), ownership: ref('other') }).find('[data-held]').exists()).toBe(false);
  });
});

describe('ThisComputerPanel: disconnecting with a held folder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    h.autostartGet.mockResolvedValue(true);
    h.getStorageMap.mockResolvedValue({ folders: [] });
    h.getLogoutImpact.mockResolvedValue({ toZero: { files: 0, bytes: 0, sample: [] }, belowRequired: { files: 0, bytes: 0, sample: [] } });
    document.body.innerHTML = '';
  });

  it('says that its files may be only on this computer, and the button is «всё равно»', async () => {
    node.current = makeNode({ held: ref([{ name: 'Счета', path: 'Счета', owner: 'own' }]) });
    const w = mountPanel();
    await w.get('[data-pc-menu-btn]').trigger('click');
    await w.get('[data-pc-disconnect]').trigger('click');
    await flushPromises();
    expect(w.get('[data-pc-disconnect-held]').text()).toContain('«Счета»');
    expect(w.get('[data-pc-disconnect-go]').text()).toBe('Отключить всё равно');
  });
});

describe('ThisComputerPanel: the disconnect warning while checking again', () => {
  it('stays on screen', async () => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    document.body.innerHTML = '';
    h.autostartGet.mockResolvedValue(true);
    h.getStorageMap.mockRejectedValue(new Error('no map'));
    h.getSafety.mockRejectedValue(new Error('500'));
    h.getLogoutImpact.mockRejectedValue(new Error('500'));
    node.current = makeNode();
    const w = mountPanel();
    await w.get('[data-pc-menu-btn]').trigger('click');
    await w.get('[data-pc-disconnect]').trigger('click');
    await flushPromises();
    expect(w.find('[data-pc-disconnect-only-here]').exists()).toBe(true);
    h.getStorageMap.mockReturnValue(new Promise(() => {}));
    await w.get('[data-impact-recheck]').trigger('click');
    await flushPromises();
    expect(w.find('[data-pc-disconnect-only-here]').exists()).toBe(true);
  });
});

describe('ThisComputerPanel: a held file and content that left its folder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    h.autostartGet.mockResolvedValue(true);
    document.body.innerHTML = '';
  });
  const items = (...held: Array<Record<string, unknown>>) => {
    node.current = makeNode({ held: ref(held.map((e) => ({ path: '', ...e }))) });
    return mountPanel();
  };
  const text = (e: Record<string, unknown>) => items(e).get('[data-held-folder]').text();

  it.each([
    ['other', 'file', 'Файл «a» не отправляется на сервер: он под «не на Q Hub», а его перенесли в общую папку другого человека. Файл остаётся на этом компьютере.', 'Верните файл на прежнее место'],
    ['other', 'folder', 'Папка «a» не отправляется на сервер: она под', 'Верните папку на прежнее место'],
    ['own', 'file', 'Файл «a» не отправляется на сервер: перенос не принят, правило «не на Q Hub» и общий доступ несовместимы. Файл остаётся на этом компьютере.', 'Верните на прежнее место'],
    ['own', 'folder', 'Папка «a» не отправляется на сервер: перенос не принят', 'Верните на прежнее место'],
    [null, 'file', 'Файл «a» не отправляется на сервер. Файл остаётся на этом компьютере.', 'Верните на прежнее место'],
  ])('names what it is (%s, %s)', (owner, kind, sentence, action) => {
    const got = text({ name: 'a', owner, kind });
    expect(got).toContain(sentence);
    expect(got).toContain(action);
  });

  it('distinguishes unavailable rules and shows where content was found', () => {
    const notice = text({ name: 'Фото', owner: 'moved', kind: 'folder', rulesUnavailable: true, foundAt: 'Общие/Фото' });
    expect(notice).toContain('Не удалось проверить правила Q Hub');
    expect(notice).toContain('Общие/Фото');
    expect(notice).not.toContain('удалите');
  });

  it('says why content that left a «не на Q Hub» folder is held, and the ways out', () => {
    const w = items({ name: 'a', owner: 'moved', kind: 'folder' });
    expect(w.get('[data-held-folder]').text()).toBe('Папка «a» не отправляется на сервер: то же содержимое было в папке «не на Q Hub» и оттуда пропало, и непонятно, переместили это или скопировали. Файлы остаются на этом компьютере.Верните на место папку с «не на Q Hub», снимите с неё «не на Q Hub» или удалите на Q Hub файлы той папки.');
    useI18n().setLocale('en');
    expect(text({ name: 'a', owner: 'moved', kind: 'file' })).toContain('or delete on Q Hub the files of that folder.');
    expect(text({ name: 'a', owner: 'moved', kind: 'file' })).toContain('The file “a” is not being sent to the server: the same content was in a “not on Q Hub” folder and disappeared from there, and it is not clear whether this was moved or copied. The file stays on this computer.');
  });

  it('names the folder that is the reason and what waits, once the service says which', () => {
    const got = text({ name: 'Новые', owner: 'moved', kind: 'folder', source: 'Фото' });
    expect(got).toContain('Папка «Новые» ждёт: папка «Фото» с «не на Q Hub» не на своём месте. Пока это так, новые и перемещённые папки не отправляются на сервер.');
    expect(got).toContain('Верните папку «Фото» на место, снимите с неё «не на Q Hub» или удалите на Q Hub файлы папки «Фото».');
    useI18n().setLocale('en');
    expect(text({ name: 'a', owner: 'moved', kind: 'folder', source: 'Photos' })).toContain('or delete on Q Hub the files of the folder “Photos”.');
  });

  it('names the block after what is in it', () => {
    expect(items({ name: 'a', owner: 'own', kind: 'file' }).get('[data-held]').attributes('aria-label')).toBe('Папки и файлы, которые не отправляются на сервер');
  });
});
