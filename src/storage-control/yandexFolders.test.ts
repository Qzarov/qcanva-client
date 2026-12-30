// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from '../api/drive';
import { checkChange } from './changeMode';
import { buildMatrix } from './model';
import { readYandexFolders, readYandexMounts, readYandexOnDevice, ruledYandex, yandexOnDevice, yandexParts } from './yandexFolders';

const dev = (onlyHereFiles: number) => ({ nodeId: 'n1', files: onlyHereFiles, bytes: onlyHereFiles, onlyHereFiles });
/** Counts cover the whole subtree, as the hub sends them. */
const folder = (folderId: string, parentId: string | null, over: Record<string, unknown> = {}) => ({
  folderId, parentId, name: folderId, files: 4, bytes: 4, onHubFiles: 0, onHubBytes: 0, singleCopyFiles: 4, unsafeFiles: 4,
  belowRequiredFiles: 4, noDeviceFiles: 0, hubRule: null, effectiveHubRule: { mode: 'device_only', allowSingleCopy: false }, devices: [dev(4)], ...over,
});
/** `top` holds `ya` (a connected Yandex folder, with `deep` below) and 3 files of its own. */
const folders = [
  folder('top', null, { files: 7, bytes: 7, onHubFiles: 3, onHubBytes: 3, unsafeFiles: 4, belowRequiredFiles: 4, devices: [dev(4)] }),
  folder('ya', 'top'),
  folder('deep', 'ya', { files: 1, unsafeFiles: 1, belowRequiredFiles: 1, devices: [dev(1)] }),
];
const device = { id: 'n1', name: 'PC', kind: 'pc', lastSeenAt: null, folders: [] } as never;
const rows = (ids: ReadonlySet<string> | null) => buildMatrix({
  storageMap: { folders, features: { rules: true } } as never, devices: [device], yandexFolderIds: ids,
});
const byId = (ids: ReadonlySet<string> | null) => Object.fromEntries(rows(ids).map((r) => [r.id.replace('folder:', ''), r]));

describe('which folders are on Yandex Disk', () => {
  afterEach(() => vi.restoreAllMocks());

  it('takes the connected Yandex folders from the hub', async () => {
    vi.spyOn(driveApi, 'listExternalMounts').mockResolvedValue({ mounts: [{ provider: 'yandex', folderId: 'ya' }, { provider: 'gdrive', folderId: 'g' }] } as never);
    expect([...(await readYandexFolders())!]).toEqual(['ya']);
  });

  it.each([[() => Promise.reject(new Error('x'))], [() => Promise.resolve({} as never)], [() => new Promise<never>(() => {})]])(
    'is «not known» without an answer', async (answer) => {
      vi.useFakeTimers();
      vi.spyOn(driveApi, 'listExternalMounts').mockImplementation(answer);
      const asked = readYandexFolders();
      await vi.advanceTimersByTimeAsync(5000);
      expect(await asked).toBeNull();
      vi.useRealTimers();
    });

  it('covers the folder, what is below it, and counts its share in the folders above', () => {
    const parts = yandexParts(folders, new Set(['ya']));
    expect(parts.get('ya')).toMatchObject({ inside: true, files: 4 });
    expect(parts.get('deep')).toMatchObject({ inside: true, files: 1 });
    expect(parts.get('top')).toMatchObject({ inside: false, files: 4, onHubFiles: 0 });
  });

  it('knows which of them are connected for reading only', async () => {
    vi.spyOn(driveApi, 'listExternalMounts').mockResolvedValue({ mounts: [
      { provider: 'yandex', folderId: 'ya', syncMode: 'read_only' }, { provider: 'yandex', folderId: 'b', syncMode: 'bidirectional' },
    ] } as never);
    expect([...(await readYandexMounts())!.readOnly]).toEqual(['ya']);
    const parts = yandexParts(folders, new Set(['ya']), new Set(['ya']));
    expect(parts.get('deep')!.readOnly).toBe(true);
    expect(parts.get('top')!.readOnly).toBe(true);
    expect(yandexParts(folders, new Set(['ya'])).get('ya')!.readOnly).toBeUndefined();
  });
});

describe('the table with a Yandex Disk folder', () => {
  it('keeps every label and number while the hub does not say what has reached Yandex', () => {
    const before = byId(null);
    const after = byId(new Set(['ya']));
    for (const id of ['top', 'ya', 'deep']) {
      const { yandex, yandexOnHub, ...rest } = after[id]!;
      expect(rest).toEqual(before[id]);
      expect(yandex).toBeDefined();
    }
  });

  const sent = (confirmed: number, unconfirmed: number, over: object = {}) => folder('ya', null, {
    externalProvider: 'yandex', yandexConfirmedFiles: confirmed, yandexUnconfirmedFiles: unconfirmed,
    unsafeFiles: unconfirmed, belowRequiredFiles: unconfirmed, ...over,
  });
  const table = (row: object) => buildMatrix({
    storageMap: { folders: [row], features: { rules: true } } as never, devices: [device], yandexFolderIds: null,
  })[0]!;

  it('says «on Yandex» under the rule when nothing is left to reach it', () => {
    const row = table(sent(4, 0));
    expect(row).toMatchObject({ yandex: 'inside', yandexArrived: true, unsafe: false, belowRequiredFiles: 0 });
    expect(row.places.hub!.yandex).toBe('only');
  });

  it('keeps the old labels without the rule, and while something is left', () => {
    for (const row of [table(sent(4, 0, { effectiveHubRule: null })), table(sent(3, 1))]) {
      expect(row.yandexArrived).toBeUndefined();
      expect(row.places.hub!.yandex).toBeUndefined();
    }
  });

  it('asks for device copies under the rule unless all is known to be on Yandex', () => {
    const last = (row: ReturnType<typeof table>) => {
      row.places.n1 = { ...row.places.n1!, mode: 'full', onlyHereFiles: 0, haveFiles: 4 };
      row.places.n2 = { ...row.places.n1!, online: true };
      return checkChange(row, 'n1', 'on_demand');
    };
    expect(last(table(sent(3, 1)))).toMatchObject({ go: false, refuse: 'below_required' });
    expect(last(table(sent(4, 0)))).not.toMatchObject({ refuse: 'below_required' });
  });

  it('tells whether Q Hub still has bytes of the Yandex files', () => {
    expect(byId(new Set(['ya'])).ya!.yandexOnHub).toBeUndefined();
    expect(table(sent(4, 0, { onHubFiles: 2 })).yandexOnHub).toBe(true);
  });
});

describe('what a device holds of the connected folders', () => {
  const unsent = (n: number, over: object = {}) => ({
    externalProvider: 'yandex', yandexUnconfirmedFiles: n, yandexUnconfirmedBytes: n,
    devices: [{ ...dev(n), yandexUnconfirmedFiles: n, yandexUnconfirmedBytes: n }], ...over,
  });

  it('is named only under the rule', () => {
    expect(yandexOnDevice([folder('ya', null, unsent(3, { effectiveHubRule: null }))], null, 'n1')).toEqual({ notes: [], overlap: 0 });
    expect(yandexOnDevice([folder('ya', null, unsent(3))], null, 'n1')).toEqual({ notes: [{ name: 'ya', files: 3, unsent: true }], overlap: 3 });
  });

  it('counts a ruled folder inside an unruled connected one, under the connected folder\'s name', () => {
    const map = [
      folder('ya', null, unsent(5, { effectiveHubRule: null })),
      folder('in', 'ya', unsent(2, { externalProvider: null })),
    ];
    expect(yandexOnDevice(map, null, 'n1')).toEqual({ notes: [{ name: 'ya', files: 2, unsent: true }], overlap: 2 });
    expect(ruledYandex(map)).toMatchObject({ files: 2, bytes: 2, devices: [{ nodeId: 'n1', files: 2, bytes: 2 }] });
    expect([...ruledYandex(map).folderIds]).toEqual(['in']);
  });

  it('takes nothing off the ordinary count for files moved out of a connected folder', () => {
    // A ruled ordinary folder: 3 ordinary files only here and 2 moved out of a Yandex folder, also elsewhere.
    const top = folder('top', null, {
      externalProvider: null, yandexUnconfirmedFiles: 2,
      devices: [{ ...dev(3), yandexUnconfirmedFiles: 2 }],
    });
    expect(yandexOnDevice([top], null, 'n1')).toEqual({ notes: [{ name: 'top', files: 2, unsent: true }], overlap: 0 });
  });

  it('without the numbers is «not checked», with the ordinary counts left whole', () => {
    expect(yandexOnDevice([folder('ya', null)], new Set(['ya']), 'n1')).toEqual({ notes: [{ name: 'ya', files: 4 }], overlap: 0 });
    expect(yandexOnDevice([folder('ya', null, { effectiveHubRule: null })], new Set(['ya']), 'n1').notes).toEqual([]);
  });
});

describe('a storage map that never answers', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it('ends as «not checked», so that removing a device is not blocked', async () => {
    vi.useFakeTimers();
    vi.spyOn(driveApi, 'listExternalMounts').mockResolvedValue({ mounts: [{ provider: 'yandex', folderId: 'ya' }] } as never);
    vi.spyOn(driveApi, 'getStorageMap').mockReturnValue(new Promise(() => {}));
    let found: unknown;
    void readYandexOnDevice('n1').then((r) => { found = r; });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(found).toEqual({ notes: [{ name: null, files: null }], overlap: 0 });
  });
});
