// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from '../api/drive';
import { checkChange, refusalText } from './changeMode';
import { buildMatrix } from './model';
import { readYandexFolders, readYandexOnDevice, yandexParts } from './yandexFolders';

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
    expect(parts.get('top')).toMatchObject({ inside: false, files: 4, unsafeFiles: 4, belowRequiredFiles: 4 });
    expect(parts.get('top')!.onlyHere.get('n1')).toBe(4);
  });
});

describe('the table with a Yandex Disk folder', () => {
  it('claims nothing about its copies: no «one copy», no «below required», Yandex instead of «not on the server»', () => {
    const { ya, deep, top } = byId(new Set(['ya']));
    for (const r of [ya!, deep!]) {
      expect(r).toMatchObject({ yandex: 'inside', unsafe: null, belowRequiredFiles: 0, noDeviceFiles: 0 });
      expect(r.places.hub).toMatchObject({ yandex: 'only', onlyHereFiles: null });
      expect(r.places.n1!.onlyHereYandex).toBe(true);
    }
    // The other files of `top` are on the server: what is missing there is on Yandex.
    expect(top).toMatchObject({ yandex: 'holds', unsafe: false, belowRequiredFiles: 0 });
    expect(top!.places.hub!.yandex).toBe('mixed');
  });

  it('keeps every warning while it is not known which folders are on Yandex', () => {
    const { ya } = byId(null);
    expect(ya).toMatchObject({ unsafe: true, belowRequiredFiles: 4 });
    expect(ya!.yandex).toBeUndefined();
    expect(ya!.places.hub!.yandex).toBeUndefined();
  });

  it('still does not let the device copy go, and says why without «the only copy»', () => {
    const row = byId(new Set(['ya'])).ya!;
    row.places.n1!.mode = 'full';
    expect(checkChange(row, 'n1', 'on_demand')).toEqual({ go: false, refuse: 'last_copy' });
    const t = (k: string) => k;
    expect(refusalText('last_copy', t as never, true)).toBe('qcErrLastYandex');
    expect(refusalText('last_copy', t as never)).toBe('qcErrLast');
  });
});

describe('a hub that sends the two numbers', () => {
  const sent = (confirmed: number, unconfirmed: number, over: object = {}) => folder('ya', null, {
    externalProvider: 'yandex', yandexConfirmedFiles: confirmed, yandexUnconfirmedFiles: unconfirmed,
    unsafeFiles: unconfirmed, belowRequiredFiles: unconfirmed, ...over,
  });
  const table = (row: object) => buildMatrix({
    storageMap: { folders: [row], features: { rules: true } } as never, devices: [device], yandexFolderIds: null,
  })[0]!;

  it('takes its counts as they are and needs no list of connected folders', () => {
    const row = table(sent(3, 1));
    expect(row).toMatchObject({ yandex: 'inside', yandexUnsent: true, unsafe: true, belowRequiredFiles: 1 });
    expect(row.places.n1!.onlyHereYandex).toBeUndefined();
    expect(row.places.hub!.yandex).toBeUndefined();
  });

  it('says «on Yandex» only when nothing is left to reach it', () => {
    const row = table(sent(4, 0));
    expect(row).toMatchObject({ unsafe: false, belowRequiredFiles: 0 });
    expect(row.yandexUnsent).toBeUndefined();
    expect(row.places.hub!.yandex).toBe('only');
  });

  it('tells whether Q Hub still has bytes of the Yandex files', () => {
    expect(byId(new Set(['ya'])).ya!.yandexOnHub).toBeUndefined();
    expect(table(sent(4, 0, { onHubFiles: 2 })).yandexOnHub).toBe(true);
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
    expect(found).toEqual({ notes: [{ name: null, files: null }], overlap: 0, overlapRuled: 0 });
  });
});
