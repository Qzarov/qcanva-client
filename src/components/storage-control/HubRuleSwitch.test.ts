// @vitest-environment jsdom

import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  setMode: vi.fn(),
  refresh: vi.fn(),
  toast: vi.fn(),
  preview: vi.fn(),
  put: vi.fn(),
}));
const sc = vi.hoisted(() => ({ rows: null as any, places: null as any, quota: null as any, loading: null as any, error: null as any, features: undefined as any }));
const node = vi.hoisted(() => ({ current: null as any }));

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }));
vi.mock('../../desktop/bridge', () => ({
  isDesktop: () => false,
  bridge: { setCleanup: vi.fn(), resumeConfirmed: vi.fn(), restoreMissing: vi.fn(), openFolder: vi.fn(), autostartGet: vi.fn(async () => true), autostartSet: vi.fn(), logout: vi.fn(), service: vi.fn(), request: vi.fn() },
}));
vi.mock('../../desktop/useLocalNode', () => ({ useLocalNode: () => node.current }));
vi.mock('../../composables/useToast', () => ({ useToast: () => ({ show: h.toast }) }));
vi.mock('../../api/drive', async (orig) => {
  const actual = await orig<typeof import('../../api/drive')>();
  return { ...actual, driveApi: { ...actual.driveApi, previewHubRule: h.preview, putHubRule: h.put } };
});
vi.mock('../../storage-control/useStorageControl', async (orig) => {
  const actual = await orig<typeof import('../../storage-control/useStorageControl')>();
  return {
    ...actual,
    useStorageControl: () => ({
      rows: sc.rows, places: sc.places, quota: sc.quota, loading: sc.loading, error: sc.error, features: sc.features,
      setMode: h.setMode, refresh: h.refresh,
    }),
  };
});

import { ApiError } from '../../api/client';
import type { DriveHubRuleEffective, DriveHubRulePreview } from '../../api/drive';
import { useI18n, messages } from '../../composables/useI18n';
import type { Place, StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';
import { devicesWithoutProof, hubRuleErrorKey } from '../../storage-control/hubRuleUi';
import HubRuleSwitch from './HubRuleSwitch.vue';
import StorageControl from './StorageControl.vue';

const GB = 1024 ** 3;
function place(over: Partial<Place> = {}): Place {
  return { mode: 'full', haveFiles: 10, haveBytes: 2 * GB, onlyHereFiles: 0, state: 'stored', percent: 100, online: true, known: true, ...over };
}
function row(over: Partial<StorageRow> = {}): StorageRow {
  return { id: 'folder:docs', kind: 'folder', name: 'Documents', ownerName: null, files: 10, bytes: 2 * GB, unsafe: false, places: { hub: place({ mode: null }), pc: place() }, ...over };
}
function sp(id: string, name: string, over: Partial<StoragePlace> = {}): StoragePlace {
  return { id, kind: 'pc', name, online: true, isThisDevice: false, policyKnown: true, supportsSubscriptions: true, materializedBytes: null, progress: null, device: null, ...over };
}
const PREVIEW: DriveHubRulePreview = { totalFiles: 10, onHubFiles: 10, onHubBytes: 2 * GB, readyFiles: 7, readyBytes: GB, waitingFiles: 3, waitingBytes: GB, exemptFiles: 2, requiredCopies: 2, devicesCounted: 2 };
const OFF: DriveHubRuleEffective = { mode: 'device_only', allowSingleCopy: false, fromFolderId: 'docs', requiredCopies: 2 };

const UiModalStub = { template: '<div data-modal><slot /></div>' };
const stubs = { UiModal: UiModalStub, RouterLink: { template: '<a><slot /></a>' } };

describe('HubRuleSwitch', () => {
  const { setLocale } = useI18n();
  beforeEach(() => { setLocale('ru'); document.body.innerHTML = ''; });

  function mountSwitch(props: Record<string, unknown> = {}) {
    return mount(HubRuleSwitch, { props: { row: row(), rule: null, preview: null, ...props }, attachTo: document.body, global: { stubs } });
  }

  const EXPLAIN = 'Папка подключена к Яндекс Диску. Q Hub не хранит копии файлов этой папки. Изменения по-прежнему уходят в Яндекс. Пока правило включено, загрузить в эту папку через веб нельзя.';

  it('a Yandex Disk folder is allowed, with the explanation and no promise about device copies', async () => {
    const w = mountSwitch({ row: row({ yandex: 'inside', yandexReadOnly: false, belowRequiredFiles: 0 }) });
    expect(w.find('#hrs-hint').text()).toBe(EXPLAIN);
    await w.find('[data-hub-switch]').trigger('click');
    await w.setProps({ preview: { ...PREVIEW, onHubFiles: 0, onHubBytes: 0 } });
    expect(w.find('[data-hub-preview]').exists()).toBe(false);
    expect(w.find('[data-hub-noweb]').exists()).toBe(false);
    expect(w.find('[data-hub-single]').exists()).toBe(false);
    await w.find('[data-hub-apply]').trigger('click');
    expect(w.find('[data-hub-confirm-text]').text()).toBe('Папка «Documents» подключена к Яндекс Диску. Q Hub не хранит копии файлов этой папки. Изменения по-прежнему уходят в Яндекс. Пока правило включено, загрузить в эту папку через веб нельзя.');
    expect(w.find('[data-hub-confirm-waiting]').exists()).toBe(false);
  });

  it('the way back for a Yandex Disk folder promises no upload to Q Hub', async () => {
    const w = mountSwitch({ row: row({ yandex: 'inside', yandexReadOnly: false }), rule: OFF });
    await w.find('[data-hub-switch]').trigger('click');
    expect(w.find('[data-hub-keep-note]').text()).toBe('Папка останется подключённой к Яндекс Диску. Q Hub не хранит копии файлов этой папки.');
    await w.find('[data-hub-apply]').trigger('click');
    expect(w.find('[data-hub-confirm-text]').text()).toBe('Папка «Documents» подключена к Яндекс Диску. Q Hub не хранит копии файлов этой папки. Без правила в эту папку снова можно загружать через веб.');
  });

  it('does not treat an unconfirmed cloud copy as evidence that Q Hub has none', async () => {
    for (const [yandex, yandexOnHub] of [['inside', false], ['holds', true]] as const) {
      const w = mountSwitch({ row: row({ yandex, yandexOnHub }) });
      await w.get('[data-hub-switch]').trigger('click');
      await w.setProps({ preview: { ...PREVIEW, cloudOnHubFiles: 0 } });
      const inside = yandex === 'inside';
      expect(w.get(inside ? '#hrs-hint' : '[data-hub-yandex]').text()).toContain('пока оста');
      await w.get('[data-hub-apply]').trigger('click');
      const message = w.get(inside ? '[data-hub-confirm-text]' : '[data-hub-confirm-yandex]').text();
      expect(message).toContain('пока оста');
      expect(message).not.toContain('файлы лежат на Яндекс Диске');
      w.unmount();
    }
  });

  it('uses a newer cloud copy count from the preview for the hint and confirmation', async () => {
    const w = mountSwitch({ row: row({ yandex: 'inside', yandexReadOnly: false }) });
    await w.get('[data-hub-switch]').trigger('click');
    await w.setProps({ preview: { ...PREVIEW, cloudOnHubFiles: 1 } });
    expect(w.get('#hrs-hint').text()).toContain('Копии некоторых файлов пока остаются на Q Hub');
    await w.get('[data-hub-apply]').trigger('click');
    expect(w.get('[data-hub-confirm-text]').text()).toContain('Копии некоторых файлов пока остаются на Q Hub');
  });

  it('does not say Q Hub keeps no copy while it still has one', async () => {
    const w = mountSwitch({ row: row({ yandex: 'inside', yandexReadOnly: false, yandexOnHub: true }) });
    expect(w.find('#hrs-hint').text()).toBe('Папка подключена к Яндекс Диску. Копии некоторых файлов пока остаются на Q Hub. Изменения по-прежнему уходят в Яндекс. Пока правило включено, загрузить в эту папку через веб нельзя.');
    await w.find('[data-hub-switch]').trigger('click');
    await w.setProps({ preview: PREVIEW });
    await w.find('[data-hub-apply]').trigger('click');
    expect(w.find('[data-hub-confirm-text]').text()).toBe('Папка «Documents» подключена к Яндекс Диску. Копии некоторых файлов пока остаются на Q Hub. Изменения по-прежнему уходят в Яндекс. Пока правило включено, загрузить в эту папку через веб нельзя.');
    const back = mountSwitch({ row: row({ yandex: 'inside', yandexReadOnly: false, yandexOnHub: true }), rule: OFF });
    await back.find('[data-hub-switch]').trigger('click');
    expect(back.find('[data-hub-keep-note]').text()).toBe('Папка останется подключённой к Яндекс Диску. На Q Hub пока есть копии некоторых файлов.');
    await back.find('[data-hub-apply]').trigger('click');
    expect(back.find('[data-hub-confirm-text]').text()).toBe('Папка «Documents» подключена к Яндекс Диску. На Q Hub пока есть копии некоторых файлов. Без правила в эту папку снова можно загружать через веб.');
    const holds = mountSwitch({ row: row({ yandexReadOnly: false, yandex: 'holds', yandexOnHub: true }) });
    await holds.find('[data-hub-switch]').trigger('click');
    expect(holds.find('[data-hub-yandex]').text()).toBe('Внутри есть папка с Яндекс Диска. Копия части её файлов пока остаётся на Q Hub. Изменения по-прежнему уходят в Яндекс. Пока правило включено, загрузить в неё через веб нельзя.');
  });

  it('hides the one-copy box and its warning on a Yandex Disk folder only, keeping the saved value', async () => {
    const saved: DriveHubRuleEffective = { ...OFF, allowSingleCopy: true, requiredCopies: 1 };
    const w = mountSwitch({ row: row({ yandex: 'inside', yandexReadOnly: false }), rule: saved });
    expect(w.find('[data-hub-single]').exists()).toBe(false);
    expect(w.find('[data-hub-single-warn]').exists()).toBe(false);
    // Off and on again in the draft: nothing to apply, the saved value stands.
    await w.find('[data-hub-switch]').trigger('click');
    await w.find('[data-hub-switch]').trigger('click');
    expect(w.find('[data-hub-apply]').exists()).toBe(false);
    expect(w.emitted('preview')).toBeUndefined();
    expect(w.emitted('apply')).toBeUndefined();
    for (const yandex of ['holds', undefined] as const) {
      const other = mountSwitch({ row: row({ yandex }), rule: saved });
      expect(other.find('[data-hub-single]').exists()).toBe(true);
      expect(other.find('[data-hub-single-warn]').exists()).toBe(true);
    }
  });

  it('a folder that holds a Yandex Disk folder keeps its texts and adds what is true for that one', async () => {
    const w = mountSwitch({ row: row({ yandexReadOnly: false, yandex: 'holds' }) });
    expect(w.find('[data-hub-yandex]').exists()).toBe(false);
    await w.find('[data-hub-switch]').trigger('click');
    await w.setProps({ preview: PREVIEW });
    const note = 'Внутри есть папка с Яндекс Диска. Q Hub не хранит копию её файлов. Изменения по-прежнему уходят в Яндекс. Пока правило включено, загрузить в неё через веб нельзя.';
    expect(w.find('[data-hub-yandex]').text()).toBe(note);
    expect(w.find('[data-hub-preview]').exists()).toBe(true);
    await w.find('[data-hub-apply]').trigger('click');
    expect(w.find('[data-hub-confirm-yandex]').text()).toBe(note);
  });

  it('for a read-only connection says so, not that changes go to Yandex; says neither when not known', async () => {
    const w = mountSwitch({ row: row({ yandex: 'inside', yandexReadOnly: true }) });
    expect(w.find('#hrs-hint').text()).toContain('Эта папка подключена только для чтения.');
    expect(w.text()).not.toContain('уходят в Яндекс');
    await w.find('[data-hub-switch]').trigger('click');
    await w.setProps({ preview: PREVIEW });
    await w.find('[data-hub-apply]').trigger('click');
    expect(w.find('[data-hub-confirm-text]').text()).toContain('только для чтения');
    expect(w.find('[data-hub-confirm-text]').text()).not.toContain('уходят в Яндекс');
    const unknown = mountSwitch({ row: row({ yandex: 'inside' }) });
    expect(unknown.find('#hrs-hint').text()).toBe('Папка подключена к Яндекс Диску. Q Hub не хранит копии файлов этой папки. Пока правило включено, загрузить в эту папку через веб нельзя.');
  });

  it('is a real switch with a label, off by default, unchecked single-copy box', async () => {
    const w = mountSwitch();
    const sw = w.find('[data-hub-switch]');
    expect(sw.element.tagName).toBe('BUTTON');
    expect(sw.attributes('role')).toBe('switch');
    expect(sw.attributes('aria-checked')).toBe('false');
    expect(sw.text()).toBe('Не хранить на Q Hub');
    expect(w.find('[data-hub-single]').exists()).toBe(false);
    await sw.trigger('click');
    expect((w.find('[data-hub-single-box]').element as HTMLInputElement).checked).toBe(false);
    expect(w.find('[data-hub-single-warn]').exists()).toBe(false);
  });

  it('turning on asks for the preview first; apply is blocked until it comes, then needs a confirmation', async () => {
    const w = mountSwitch();
    await w.find('[data-hub-switch]').trigger('click');
    expect(w.emitted('preview')).toEqual([[{ mode: 'device_only', allowSingleCopy: false }]]);
    expect(w.emitted('apply')).toBeUndefined();
    expect(w.find('[data-hub-apply]').attributes('disabled')).toBeDefined();

    await w.setProps({ preview: PREVIEW });
    expect(w.find('[data-hub-preview]').text()).toMatch(/^освободится .*GB на Q Hub, ждёт копий: 3$/);
    expect(w.find('[data-hub-preview]').text()).toContain('ждёт копий: 3');
    expect(w.find('[data-hub-exempt]').text()).toContain('2');
    expect(w.find('[data-hub-noweb]').exists()).toBe(true);

    await w.find('[data-hub-apply]').trigger('click');
    expect(w.emitted('apply')).toBeUndefined();
    const dlg = w.find('[data-hub-confirm]');
    expect(dlg.exists()).toBe(true);
    expect(dlg.text()).toContain('Documents');
    expect(dlg.text()).toContain('на Q Hub ещё останется: 3 файла');
    await w.find('[data-hub-confirm-go]').trigger('click');
    expect(w.emitted('apply')).toEqual([[{ mode: 'device_only', allowSingleCopy: false }]]);
  });

  it('cancel in the confirmation sends nothing; cancel has the focus', async () => {
    const w = mountSwitch({ preview: PREVIEW });
    await w.find('[data-hub-switch]').trigger('click');
    await w.setProps({ preview: PREVIEW });
    await w.find('[data-hub-apply]').trigger('click');
    await new Promise((r) => setTimeout(r, 0));
    await w.vm.$nextTick();
    expect(document.activeElement).toBe(w.find('[data-hub-confirm-cancel]').element);
    await w.find('[data-hub-confirm-cancel]').trigger('click');
    expect(w.find('[data-hub-confirm]').exists()).toBe(false);
    expect(w.emitted('apply')).toBeUndefined();
  });

  it('«one copy is enough» shows the loss warning, asks the preview again and applies with allowSingleCopy:true', async () => {
    const w = mountSwitch();
    await w.find('[data-hub-switch]').trigger('click');
    await w.setProps({ preview: PREVIEW });
    await w.find('[data-hub-single-box]').setValue(true);
    expect(w.find('[data-hub-single-warn]').text()).toBe('Если диск этого устройства сломается, файл будет потерян');
    expect(w.emitted('preview')!.slice(-1)[0]).toEqual([{ mode: 'device_only', allowSingleCopy: true }]);
    await w.setProps({ preview: { ...PREVIEW, requiredCopies: 1 } });
    await w.find('[data-hub-apply]').trigger('click');
    expect(w.find('[data-hub-confirm-warn]').exists()).toBe(true);
    await w.find('[data-hub-confirm-go]').trigger('click');
    expect(w.emitted('apply')).toEqual([[{ mode: 'device_only', allowSingleCopy: true }]]);
  });

  it('turning the rule off again says the devices will upload the files, and needs no preview', async () => {
    const w = mountSwitch({ rule: OFF });
    expect(w.find('[data-hub-switch]').attributes('aria-checked')).toBe('true');
    await w.find('[data-hub-switch]').trigger('click');
    expect(w.emitted('preview')).toBeUndefined();
    expect(w.find('[data-hub-keep-note]').text()).toBe('Устройства заново загрузят файлы на Q Hub');
    await w.find('[data-hub-apply]').trigger('click');
    expect(w.find('[data-hub-confirm]').text()).toContain('заново загрузят');
    await w.find('[data-hub-confirm-go]').trigger('click');
    expect(w.emitted('apply')).toEqual([[{ mode: 'keep', allowSingleCopy: false }]]);
  });

  it('with the rule on, shows below-required and no-device files in words', () => {
    const w = mountSwitch({ rule: OFF, row: row({ belowRequiredFiles: 4, noDeviceFiles: 1 }) });
    expect(w.find('[data-hub-below]').text()).toBe('Файлов, которых на устройствах меньше нужного: 4');
    expect(w.find('[data-hub-nodevice]').text()).toBe('Файлов, которых нет ни на одном устройстве: 1');
    const keep = mountSwitch({ row: row({ belowRequiredFiles: 4 }) });
    expect(keep.find('[data-hub-below]').exists()).toBe(false);
  });

  it('marks devices whose service cannot prove a copy', () => {
    const w = mountSwitch({ oldDevices: ['Старый ноут'] });
    expect(w.find('[data-hub-old-device]').text()).toBe('Старый ноут: служба устарела и не сможет подтвердить копию — обновите');
  });

  it('an error key resets the draft and shows its text', async () => {
    const w = mountSwitch();
    await w.find('[data-hub-switch]').trigger('click');
    expect(w.find('[data-hub-switch]').attributes('aria-checked')).toBe('true');
    await w.setProps({ errorKey: 'qcHubShared' });
    expect(w.find('[data-hub-switch]').attributes('aria-checked')).toBe('false');
    expect(w.find('[data-hub-error]').text()).toBe('Нельзя: к папке открыт доступ другим людям. Сначала закройте доступ');
  });
});

describe('hubRuleUi', () => {
  it('maps every hub code to a text key; unknown codes get the generic text, never the raw code', () => {
    expect(hubRuleErrorKey(new ApiError(409, 'x', { code: 'folder_shared' }))).toBe('qcHubShared');
    expect(hubRuleErrorKey(new ApiError(409, 'x', { code: 'hub_rule_active' }))).toBe('qcHubRuleBlocksShare');
    expect(hubRuleErrorKey(new ApiError(409, 'x', { code: 'root_not_allowed' }))).toBe('qcHubRootNotAllowed');
    expect(hubRuleErrorKey(new ApiError(500, 'boom', { code: 'weird_code' }))).toBe('qcHubErrGeneric');
    expect(hubRuleErrorKey(new Error('net'))).toBe('qcHubErrGeneric');
  });

  const dev = (hubProof?: boolean) => ({ capabilities: hubProof === undefined ? undefined : { hubProof } }) as any;

  it('no_device_reports_hubProof_no_warning: the hub may not pass the key, so nobody is called old', () => {
    const places = [sp('hub', 'Q Hub', { kind: 'hub' }), sp('a', 'A', { device: dev() }), sp('b', 'B', { device: null }), sp('c', 'C', { device: dev(false) })];
    expect(devicesWithoutProof(places)).toEqual([]);
  });

  it('one_device_reports_hubProof_other_warned: the hub passes the key, so the rest are old; the hub is never listed', () => {
    const places = [sp('hub', 'Q Hub', { kind: 'hub' }), sp('a', 'New', { device: dev(true) }), sp('b', 'Old', { device: dev() }), sp('c', 'Unknown', { device: null })];
    expect(devicesWithoutProof(places)).toEqual(['Old', 'Unknown']);
  });

  it('every hub text exists in both locales', () => {
    const keys = Object.keys(messages.ru).filter((k) => k.startsWith('qcHub'));
    expect(keys.length).toBeGreaterThanOrEqual(25);
    for (const k of keys) expect((messages.en as Record<string, string>)[k]).toBeTruthy();
  });
});

describe('StorageControl with the hub rule switch', () => {
  const { setLocale } = useI18n();
  function setData(rules: boolean | undefined) {
    sc.places = ref<StoragePlace[]>([sp('hub', 'Q Hub', { kind: 'hub' }), sp('pc', 'Laptop', { device: { capabilities: { hubProof: true } } as any })]);
    sc.rows = ref<StorageRow[]>([
      row(),
      row({ id: 'album:a', kind: 'album', name: 'Album' }),
      row({ id: 'root_files', kind: 'root_files', name: 'x' }),
    ]);
    sc.quota = ref(null);
    sc.loading = ref(false);
    sc.error = ref(null);
    sc.features = rules === undefined ? undefined : ref({ rules, move: false, drop: true, bytesQuota: false, downloadSource: false });
  }
  const mountSc = () => mount(StorageControl, { attachTo: document.body, global: { stubs } });

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    setLocale('ru');
    node.current = { state: ref('synced'), ownership: ref('own'), nodeId: ref('pc'), info: ref({ root: '/r', autostart: true }), disk: ref(null), pause: ref(null), features: ref([]), progress: ref({ doneBytes: 0, totalBytes: 0, materializedBytes: 0, activePaths: [] }), cleanupUntil: ref(null), refresh: vi.fn(async () => undefined) };
    h.refresh.mockResolvedValue(undefined);
    h.preview.mockResolvedValue(PREVIEW);
    h.put.mockResolvedValue({});
  });

  it('an old hub (no features, or rules off) has no switch, and the hub cell stays read-only', async () => {
    for (const rules of [undefined, false]) {
      setData(rules);
      const w = mountSc();
      expect(w.find('[data-cell-btn="folder:docs|hub"]').exists()).toBe(false);
      expect(w.find('[data-hub-cell]').element.tagName).toBe('SPAN');
      expect(w.text()).not.toContain('Не хранить на Q Hub');
      w.unmount();
    }
  });

  it('rules on: only a folder opens the switch; preview is asked before anything is applied', async () => {
    setData(true);
    const w = mountSc();
    expect(w.find('[data-cell-btn="album:a|hub"]').exists()).toBe(false);
    expect(w.find('[data-cell-btn="root_files|hub"]').exists()).toBe(false);
    await w.find('[data-cell-btn="folder:docs|hub"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-hub-switch]').exists()).toBe(true);
    await w.find('[data-hub-switch]').trigger('click');
    await flushPromises();
    expect(h.preview).toHaveBeenCalledWith('docs', { mode: 'device_only', allowSingleCopy: false });
    expect(h.put).not.toHaveBeenCalled();
    expect(w.find('[data-hub-preview]').text()).toContain('ждёт копий: 3');
    await w.find('[data-hub-apply]').trigger('click');
    expect(h.put).not.toHaveBeenCalled();
    await w.find('[data-hub-confirm-go]').trigger('click');
    await flushPromises();
    expect(h.put).toHaveBeenCalledWith('docs', { mode: 'device_only', allowSingleCopy: false });
    expect(h.refresh).toHaveBeenCalled();
  });

  it('409 folder_shared shows the sharing text and the rule is not shown on; no raw code anywhere', async () => {
    setData(true);
    h.put.mockRejectedValue(new ApiError(409, 'folder_shared', { code: 'folder_shared' }));
    const w = mountSc();
    await w.find('[data-cell-btn="folder:docs|hub"]').trigger('click');
    await w.find('[data-hub-switch]').trigger('click');
    await flushPromises();
    await w.find('[data-hub-apply]').trigger('click');
    await w.find('[data-hub-confirm-go]').trigger('click');
    await flushPromises();
    expect(w.find('[data-hub-error]').text()).toBe('Нельзя: к папке открыт доступ другим людям. Сначала закройте доступ');
    expect(w.find('[data-hub-switch]').attributes('aria-checked')).toBe('false');
    expect(w.text()).not.toContain('folder_shared');
  });

  it('503 while Q Hub frees space says so, and applying can be repeated', async () => {
    setData(true);
    h.put.mockRejectedValue(new ApiError(503, 'x', { code: 'hub_drop_in_progress' }));
    const w = mountSc();
    await w.find('[data-cell-btn="folder:docs|hub"]').trigger('click');
    // The draft goes back to the current rule after a failure (as for any other): switch, then apply again.
    for (let i = 0; i < 2; i += 1) {
      await w.find('[data-hub-switch]').trigger('click');
      await flushPromises();
      await w.find('[data-hub-apply]').trigger('click');
      await w.find('[data-hub-confirm-go]').trigger('click');
      await flushPromises();
      expect(w.find('[data-hub-error]').text()).toBe('Настройка не изменена: Q Hub сейчас освобождает место. Повторите через минуту');
    }
    expect(h.put).toHaveBeenCalledTimes(2);
  });

  it('a folder with the rule shows the tag, and a not-proving device is listed', async () => {
    setData(true);
    sc.places.value = [sp('hub', 'Q Hub', { kind: 'hub' }), sp('pc', 'Laptop', { device: { capabilities: {} } as any }), sp('new', 'Fresh', { device: { capabilities: { hubProof: true } } as any })];
    sc.rows.value = [row({ hubRule: OFF, belowRequiredFiles: 2 }), ...sc.rows.value.slice(1)];
    const w = mountSc();
    expect(w.find('[data-row="folder:docs"] [data-hub-off-tag]').text()).toContain('Не на Q Hub');
    await w.find('[data-cell-btn="folder:docs|hub"]').trigger('click');
    expect(w.findAll('[data-hub-old-device]').map((e) => e.text())).toEqual(['Laptop: служба устарела и не сможет подтвердить копию — обновите']);
    expect(w.find('[data-hub-below]').exists()).toBe(true);
  });
});

describe('HubRuleSwitch: which folder', () => {
  it('names the folder above the switch', () => {
    useI18n().setLocale('ru');
    const w = mount(HubRuleSwitch, {
      props: { row: { id: 'folder:d', kind: 'folder', name: 'Документы', ownerName: null, files: 1, bytes: 1, unsafe: false, places: {} }, rule: null, preview: null },
    });
    expect(w.get('[data-hub-folder]').text()).toBe('Документы');
  });
});

describe('HubRuleSwitch: numbers in words', () => {
  const mountWith = (preview: DriveHubRulePreview) => {
    useI18n().setLocale('ru');
    const w = mount(HubRuleSwitch, { props: { row: row(), rule: null, preview: null }, global: { stubs } });
    return w.get('[data-hub-switch]').trigger('click').then(async () => { await w.setProps({ preview }); return w; });
  };

  it.each<[number, string]>([
    [3, 'Сразу на Q Hub ничего не освободится: копии удалятся, когда устройства подтвердят свои. Ждёт копий: 3'],
    [0, 'На Q Hub пока освобождать нечего'],
  ])('never says «освободится 0 B» (waiting %i)', async (waitingFiles, text) => {
    const w = await mountWith({ ...PREVIEW, readyFiles: 0, readyBytes: 0, waitingFiles });
    expect(w.get('[data-hub-preview]').text()).toBe(text);
    await w.get('[data-hub-apply]').trigger('click');
    const question = w.get('[data-hub-confirm-text]').text();
    expect(question).not.toContain('0 B');
    expect(question).toContain('«Documents»');
  });

  it('the count of files still waiting needs no plural agreement', async () => {
    const w = await mountWith({ ...PREVIEW, waitingFiles: 1 });
    await w.get('[data-hub-apply]').trigger('click');
    expect(w.get('[data-hub-confirm-waiting]').text()).toBe('Пока устройства не подтвердят копии, на Q Hub ещё останется: 1 файл.');
  });
});

describe('a device that never connected', () => {
  it('is not called outdated', () => {
    const places = [
      sp('a', 'New', { device: { capabilities: { hubProof: true }, lastSeenAt: '2026-12-27' } as never }),
      sp('b', 'Never', { device: { lastSeenAt: null } as never }),
      sp('c', 'Old', { device: { lastSeenAt: '2026-12-27' } as never }),
    ];
    expect(devicesWithoutProof(places)).toEqual(['Old']);
  });
});

describe('HubRuleSwitch on a hub that does not drop its copies (no features.drop)', () => {
  beforeEach(() => { useI18n().setLocale('ru'); document.body.innerHTML = ''; });

  it('promises no deletion: not in the hint, the preview or the confirmation', async () => {
    const w = mount(HubRuleSwitch, { props: { row: row(), rule: null, preview: null, drop: false }, attachTo: document.body });
    expect(w.text()).not.toContain('удалит свою копию');
    await w.get('[data-hub-switch]').trigger('click');
    await w.setProps({ preview: PREVIEW });
    expect(w.text()).not.toContain('освободится');
    expect(w.text()).not.toContain('удалит');
    await w.get('[data-hub-apply]').trigger('click');
    await flushPromises();
    const dialog = document.body.querySelector('[data-hub-confirm]')!.textContent!;
    expect(dialog).toContain('То, что уже на Q Hub, там останется.');
    expect(dialog).not.toContain('удалит свою копию');
    expect(dialog).not.toContain('освободится');
    w.unmount();
  });
});
