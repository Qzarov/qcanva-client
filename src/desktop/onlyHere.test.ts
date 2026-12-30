// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { useI18n } from '../composables/useI18n';
import { heldNames, heldOnlyHereText } from './heldFolders';
import { driveApi } from '../api/drive';
import { ONLY_HERE_TIMEOUT_MS, readOnlyHere, useOnlyHereWarning } from './onlyHere';

/** The fallback when the storage map cannot be read: the safety summary. */
const safety = (deviceOnlyFiles: number | undefined) => ({ notOnHub: { devices: [] }, deviceOnlyFiles }) as never;

describe('«only on this computer» from the safety summary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is «could not check» when an older hub lists devices but does not count kept-off files by device', async () => {
    vi.spyOn(driveApi, 'getStorageMap').mockRejectedValue(new Error('no map'));
    vi.spyOn(driveApi, 'getSafety').mockResolvedValue({ notOnHub: { devices: [{ nodeId: 'n2', files: 1, bytes: 1 }] }, deviceOnlyFiles: 2 } as never);
    expect(await readOnlyHere('n1')).toBe('unknown');
  });

  it('is «could not check» for an empty list too: nothing tells whether kept-off files are counted', async () => {
    vi.spyOn(driveApi, 'getStorageMap').mockRejectedValue(new Error('no map'));
    vi.spyOn(driveApi, 'getSafety').mockResolvedValue(safety(2));
    expect(await readOnlyHere('n1')).toBe('unknown');
  });

  it.each([0, undefined])('stays «nothing» without such files (%s)', async (n) => {
    vi.spyOn(driveApi, 'getStorageMap').mockRejectedValue(new Error('no map'));
    vi.spyOn(driveApi, 'getSafety').mockResolvedValue(safety(n));
    expect(await readOnlyHere('n1')).toBeNull();
  });
});

describe('«only on this computer» and files under «не на Q Hub» that exist nowhere else', () => {
  afterEach(() => vi.restoreAllMocks());

  const entry = (nodeId: string, patch: object) => ({ nodeId, name: 'x', kind: 'pc', lastSeenAt: null, files: 0, bytes: 0, ...patch });
  const fallback = (devices: object[], deviceOnlyFiles = 3) => {
    vi.spyOn(driveApi, 'getStorageMap').mockRejectedValue(new Error('no map'));
    vi.spyOn(driveApi, 'getSafety').mockResolvedValue({ notOnHub: { devices }, deviceOnlyFiles } as never);
  };

  it('counts them next to the ordinary ones', async () => {
    fallback([entry('n1', { files: 2, bytes: 10, offHubOnlyHereFiles: 3, offHubOnlyHereBytes: 5 })]);
    expect(await readOnlyHere('n1')).toEqual({ files: 5, bytes: 15, offHub: 3 });
  });

  it('counts an entry that exists only because of them', async () => {
    fallback([entry('n1', { offHubOnlyHereFiles: 3, offHubOnlyHereBytes: 5 })]);
    expect(await readOnlyHere('n1')).toEqual({ files: 3, bytes: 5, offHub: 3 });
  });

  it('is «nothing» when the hub counts them by device and this one has none', async () => {
    fallback([entry('n2', { offHubOnlyHereFiles: 3, offHubOnlyHereBytes: 5 })]);
    expect(await readOnlyHere('n1')).toBeNull();
  });

  // Every row counts its whole subtree: A holds B (kept off Q Hub), which holds C (kept on Q Hub again).
  const row = (folderId: string | null, parentId: string | null, onlyHereFiles: number, mode?: string) => ({
    folderId, parentId, effectiveHubRule: mode ? { mode } : null, devices: [{ nodeId: 'n1', onlyHereFiles }],
  });
  const nested = [row('a', null, 7), row('b', 'a', 5, 'device_only'), row('c', 'b', 2, 'keep'), row(null, null, 1)];
  const mapped = (folders: object[], more: object = {}) =>
    vi.spyOn(driveApi, 'getStorageMap').mockResolvedValue({ folders, ...more } as never);
  const summary = (offHubOnlyHereFiles: number) => vi.spyOn(driveApi, 'getSafety')
    .mockResolvedValue({ notOnHub: { devices: [entry('n1', { files: 6, offHubOnlyHereFiles })] } } as never);

  it('counts a storage map with nested rows once; the summary says how many are never uploaded', async () => {
    mapped(nested);
    summary(2); // one of the three files under the rule is of an exempt kind: it is uploaded
    expect(await readOnlyHere('n1')).toEqual({ files: 8, bytes: null, offHub: 2 });
  });

  it('asks the summary when the map was cut: a rule may be among the missing rows', async () => {
    mapped([row('a', null, 4)], { foldersTruncated: true });
    summary(1);
    expect(await readOnlyHere('n1')).toEqual({ files: 4, bytes: null, offHub: 1 });
  });

  it('does not stay silent when the map says 0 and the summary has files only here', async () => {
    mapped([row('a', null, 0, 'device_only')]);
    summary(2);
    expect(await readOnlyHere('n1')).toEqual({ files: 2, bytes: null, offHub: 2 });
  });

  const never = () => new Promise<never>(() => {});
  const noAnswers: Array<[string, () => Promise<unknown>]> = [
    ['fails', () => Promise.reject(new Error('500'))],
    ['does not answer in time', never],
    ['has no per-device counts', () => Promise.resolve({ notOnHub: { devices: [entry('n1', { files: 6 })] }, deviceOnlyFiles: 3 })],
  ];
  async function answered(folders: object[], answer: () => Promise<unknown>) {
    mapped(folders);
    vi.spyOn(driveApi, 'getSafety').mockImplementation(answer as never);
    vi.useFakeTimers();
    const r = readOnlyHere('n1');
    await vi.advanceTimersByTimeAsync(ONLY_HERE_TIMEOUT_MS);
    vi.useRealTimers();
    return r;
  }

  it.each(noAnswers)('keeps the map count, the split unknown, when the summary %s', async (_why, answer) => {
    expect(await answered(nested, answer)).toEqual({ files: 8, bytes: null, offHub: null });
  });

  it.each(noAnswers)('is «could not check», never silent, with a map of 0 when the summary %s', async (_why, answer) => {
    expect(await answered([row('a', null, 0, 'device_only')], answer)).toBe('unknown');
  });

  it('shows the larger number when the sources disagree, and claims nothing it cannot prove', async () => {
    mapped([row('a', null, 2, 'device_only')]);
    summary(3);
    expect(await readOnlyHere('n1')).toEqual({ files: 3, bytes: null, offHub: null });
  });
});

describe('the warning text when the split is not known', () => {
  afterEach(() => vi.restoreAllMocks());

  it('promises no upload', async () => {
    vi.spyOn(driveApi, 'listExternalMounts').mockResolvedValue({ mounts: [] } as never);
    vi.spyOn(driveApi, 'getStorageMap').mockResolvedValue({ folders: [{ folderId: 'a', effectiveHubRule: { mode: 'device_only' }, devices: [{ nodeId: 'n1', onlyHereFiles: 5 }] }] } as never);
    vi.spyOn(driveApi, 'getSafety').mockRejectedValue(new Error('500'));
    useI18n().setLocale('ru');
    let warn!: ReturnType<typeof useOnlyHereWarning>;
    const w = mount(defineComponent({ setup() { warn = useOnlyHereWarning(() => 'n1'); return () => null; } }));
    await flushPromises();
    expect(warn.text()).toBe('5 файлов есть только на этом компьютере. После отключения они не попадут на сервер.');
    w.unmount();
    useI18n().setLocale('en');
  });
});

describe('the sign-out and disconnect warning on a computer with a held folder', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is risky and says so even with nothing counted', async () => {
    vi.spyOn(driveApi, 'getStorageMap').mockResolvedValue({ folders: [] } as never);
    useI18n().setLocale('ru');
    let warn!: ReturnType<typeof useOnlyHereWarning>;
    const w = mount(defineComponent({ setup() { warn = useOnlyHereWarning(() => 'n1', () => [{ name: 'Счета', path: '', owner: 'own' }]); return () => null; } }));
    await flushPromises();
    expect(warn.risky()).toBe(true);
    expect(warn.heldText()).toBe('Служба не отправляет на сервер «Счета»: эти файлы могут быть только на этом компьютере.');
    expect(warn.text()).toBe('');
    w.unmount();
    useI18n().setLocale('en');
  });
});

describe('the sign-out and disconnect warning does not promise an upload for them', () => {
  afterEach(() => vi.restoreAllMocks());

  async function textFor(files: number, offHub: number) {
    vi.spyOn(driveApi, 'listExternalMounts').mockResolvedValue({ mounts: [] } as never);
    vi.spyOn(driveApi, 'getStorageMap').mockRejectedValue(new Error('no map'));
    vi.spyOn(driveApi, 'getSafety').mockResolvedValue({ notOnHub: { devices: [
      { nodeId: 'n1', files: files - offHub, bytes: 0, offHubOnlyHereFiles: offHub, offHubOnlyHereBytes: 0 },
    ] } } as never);
    useI18n().setLocale('ru');
    let warn!: ReturnType<typeof useOnlyHereWarning>;
    const w = mount(defineComponent({ setup() { warn = useOnlyHereWarning(() => 'n1'); return () => null; } }));
    await flushPromises();
    const text = warn.text();
    w.unmount();
    useI18n().setLocale('en');
    return text;
  }

  it('keeps the old sentence without them', async () => {
    expect(await textFor(2, 0)).toContain('Лучше дождаться, пока загрузка закончится.');
  });

  it('says they will not upload however long one waits', async () => {
    const mixed = await textFor(5, 3);
    expect(mixed).toContain('Лучше дождаться');
    expect(mixed).toContain('Из них под «не на Q Hub»: 3 файла — они не загрузятся, сколько ни ждать.');
  });

  it('does not advise waiting when all of them are such', async () => {
    const all = await textFor(3, 3);
    expect(all).not.toContain('дождаться');
    expect(all).toContain('не загружаются на сервер по выбору «не на Q Hub»');
  });
});

describe('the held sentence names folders and files', () => {
  it('in the dialogs and in the banner', () => {
    const { t, setLocale } = useI18n();
    setLocale('ru');
    const list = [{ name: 'A', path: '', owner: null, kind: 'folder' as const }, { name: 'B', path: '', owner: null, kind: 'file' as const }];
    expect(heldOnlyHereText(list, t)).toBe('Служба не отправляет на сервер папку «A», файл «B»: эти файлы могут быть только на этом компьютере.');
    expect(heldNames(list, t, 'nom')).toBe('папка «A», файл «B»');
    setLocale('en');
  });
});

describe('«only on this computer» and a connected Yandex Disk folder', () => {
  afterEach(() => vi.restoreAllMocks());

  const row = (folderId: string, parentId: string | null, onlyHereFiles: number, mode: string | null) => ({
    folderId, parentId, effectiveHubRule: mode ? { mode } : null, devices: [{ nodeId: 'n1', onlyHereFiles }],
  });
  const mapped = (folders: object[]) => vi.spyOn(driveApi, 'getStorageMap').mockResolvedValue({ folders } as never);
  const yandex = () => vi.spyOn(driveApi, 'listExternalMounts')
    .mockResolvedValue({ mounts: [{ provider: 'yandex', folderId: 'ya' }] } as never);

  const noneKeptOff = () => vi.spyOn(driveApi, 'getSafety').mockResolvedValue(safety(0));
  const kept = (offHubOnlyHereFiles: number, more: object = {}) => vi.spyOn(driveApi, 'getSafety').mockResolvedValue({
    notOnHub: { devices: [{ nodeId: 'n1', files: 0, bytes: 0, offHubOnlyHereFiles }] }, deviceOnlyFiles: offHubOnlyHereFiles, ...more,
  } as never);

  const named = (folderId: string, parentId: string | null, onlyHereFiles: number, more: object = {}, mode: string | null = 'device_only') => ({
    ...row(folderId, parentId, onlyHereFiles, mode), name: folderId, devices: [{ nodeId: 'n1', onlyHereFiles, ...more }],
  });
  /** A row of a hub that sends the numbers: the folder's own and this device's. */
  const sent = (folderId: string | null, parentId: string | null, onlyHere: number, unconfirmed: number, yandexFolder = true, mode: string | null = 'device_only') => ({
    ...row(folderId as string, parentId, onlyHere, mode), name: folderId,
    externalProvider: yandexFolder ? 'yandex' : null, yandexConfirmedFiles: 0, yandexUnconfirmedFiles: unconfirmed,
    devices: [{ nodeId: 'n1', onlyHereFiles: onlyHere, yandexConfirmedFiles: 0, yandexUnconfirmedFiles: unconfirmed }],
  });

  it('says what has not reached Yandex and does not count it again as «only here»', async () => {
    yandex();
    noneKeptOff();
    mapped([sent('top', null, 3, 4, false), sent('ya', 'top', 1, 4)]);
    expect(await readOnlyHere('n1')).toEqual({ files: 2, bytes: null, offHub: 0, yandex: [{ name: 'ya', files: 4, unsent: true }] });
  });

  it('names the outer folder for a file that left the connected one', async () => {
    yandex();
    noneKeptOff();
    mapped([sent('top', null, 0, 6, false), sent('ya', 'top', 0, 4)]);
    expect((await readOnlyHere('n1') as { yandex: unknown }).yandex).toEqual([{ name: 'top', files: 2, unsent: true }, { name: 'ya', files: 4, unsent: true }]);
  });

  it('is «nothing» when all have reached Yandex', async () => {
    yandex();
    noneKeptOff();
    mapped([sent('ya', null, 0, 0)]);
    expect(await readOnlyHere('n1')).toBeNull();
  });

  it('writes that sentence without «only on this computer»', async () => {
    useI18n().setLocale('ru');
    yandex();
    noneKeptOff();
    mapped([sent('ya', null, 4, 4)]);
    let warn!: ReturnType<typeof useOnlyHereWarning>;
    mount(defineComponent({ setup() { warn = useOnlyHereWarning(() => 'n1'); return () => null; } }));
    await flushPromises();
    expect(warn.yandexText()).toBe('В папке «ya» ещё не дошли до Яндекс Диска: 4 файла. Копии на Q Hub у них нет.');
    expect(warn.text()).toBe('');
    expect(warn.risky()).toBe(true);
  });

  it('adds the summary\'s number for this device when the map cannot be read, taking nothing off the ordinary one', async () => {
    yandex();
    vi.spyOn(driveApi, 'getStorageMap').mockRejectedValue(new Error('no map'));
    // 3 unsent Yandex files, also on a laptop, and 3 ordinary files under the rule only here.
    kept(3, { yandexDevices: [{ nodeId: 'n1', yandexUnconfirmedFiles: 3 }] });
    expect(await readOnlyHere('n1')).toEqual({ files: 3, bytes: 0, offHub: 3, yandex: [{ name: null, files: 3, unsent: true }] });
  });

  it('says Yandex folders were not checked when there is no map to name them, only with something kept off', async () => {
    yandex();
    vi.spyOn(driveApi, 'getStorageMap').mockRejectedValue(new Error('no map'));
    kept(2);
    expect(await readOnlyHere('n1')).toEqual({ files: 2, bytes: 0, offHub: 2, yandex: [{ name: null, files: null }] });
    noneKeptOff();
    expect(await readOnlyHere('n1')).toBeNull();
  });

  it('says nothing apart without the rule, and asks for no list of connected folders', async () => {
    const list = yandex();
    mapped([sent('ya', null, 4, 4, true, null)]);
    expect(await readOnlyHere('n1')).toEqual({ files: 4, bytes: null, offHub: 0 });
    expect(list).not.toHaveBeenCalled();
  });

  it('writes the sentence, asks «anyway», and keeps the ordinary warning', async () => {
    useI18n().setLocale('ru');
    yandex();
    noneKeptOff();
    mapped([named('ya', null, 4)]);
    let warn!: ReturnType<typeof useOnlyHereWarning>;
    mount(defineComponent({ setup() { warn = useOnlyHereWarning(() => 'n1'); return () => null; } }));
    await flushPromises();
    expect(warn.yandexText()).toBe('В папке «ya» 4 файла: не удалось проверить, все ли дошли до Яндекс Диска.');
    expect(warn.text()).toContain('4 файла');
    expect(warn.risky()).toBe(true);
  });

  it('counts everything while it is not known which folders are on Yandex', async () => {
    vi.spyOn(driveApi, 'listExternalMounts').mockRejectedValue(new Error('x'));
    mapped([row('ya', null, 4, null)]);
    expect(await readOnlyHere('n1')).toEqual({ files: 4, bytes: null, offHub: 0 });
  });
});
