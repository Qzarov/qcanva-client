// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { useI18n } from '../composables/useI18n';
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

  it('is «nothing» when the hub lists no device: all kept-off files have their copies', async () => {
    vi.spyOn(driveApi, 'getStorageMap').mockRejectedValue(new Error('no map'));
    vi.spyOn(driveApi, 'getSafety').mockResolvedValue(safety(2));
    expect(await readOnlyHere('n1')).toBeNull();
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

  it('keeps the map count, without the split, when the summary fails', async () => {
    mapped(nested);
    vi.spyOn(driveApi, 'getSafety').mockRejectedValue(new Error('500'));
    expect(await readOnlyHere('n1')).toEqual({ files: 8, bytes: null, offHub: 0 });
  });

  it('keeps the map count when the summary does not answer in time', async () => {
    mapped(nested);
    vi.spyOn(driveApi, 'getSafety').mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers();
    const answer = readOnlyHere('n1');
    await vi.advanceTimersByTimeAsync(ONLY_HERE_TIMEOUT_MS);
    vi.useRealTimers();
    expect(await answer).toEqual({ files: 8, bytes: null, offHub: 0 });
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
