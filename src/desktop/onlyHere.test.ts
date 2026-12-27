// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from '../api/drive';
import { readOnlyHere } from './onlyHere';

/** The fallback when the storage map cannot be read: the safety summary. */
const safety = (deviceOnlyFiles: number | undefined) => ({ notOnHub: { devices: [] }, deviceOnlyFiles }) as never;

describe('«only on this computer» from the safety summary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is «could not check» when files are kept off Q Hub: the summary no longer lists them by device', async () => {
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
