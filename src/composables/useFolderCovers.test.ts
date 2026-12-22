// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { resetFolderCovers, useFolderCovers } from './useFolderCovers';

const api = vi.hoisted(() => ({ getFolderItems: vi.fn(), getThumbLinks: vi.fn() }));
vi.mock('../api/drive', () => ({ driveApi: api, resolveDownloadUrl: (url: string) => url }));

const run = () => effectScope().run(() => useFolderCovers())!;
const failure = (status: number) => Object.assign(new Error('no'), { status });

describe('useFolderCovers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    resetFolderCovers();
    api.getThumbLinks.mockImplementation(async (ids: string[]) => ({
      links: Object.fromEntries(ids.map((id) => [id, { status: 'ready', url: `/t/${id}` }])),
    }));
  });
  afterEach(() => vi.useRealTimers());

  it('asks once per folder and signs the links of all folders together', async () => {
    api.getFolderItems.mockImplementation(async (id: string) => ({ items: [{ id: `${id}-1` }, { id: `${id}-2` }] }));
    const covers = run();
    covers.load(['a', 'b', 'a']);
    covers.load(['a']);
    await vi.advanceTimersByTimeAsync(100);
    expect(api.getFolderItems).toHaveBeenCalledTimes(2);
    expect(api.getFolderItems).toHaveBeenCalledWith('a', { slice: 'media', limit: 4 });
    expect(api.getThumbLinks).toHaveBeenCalledTimes(1);
    expect(covers.coversOf('a')).toEqual(['/t/a-1', '/t/a-2']);
    expect(covers.coversOf(null)).toEqual([]);
  });

  it('asks a few folders at a time', async () => {
    api.getFolderItems.mockReturnValue(new Promise(() => {}));
    run().load(['1', '2', '3', '4', '5', '6']);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getFolderItems).toHaveBeenCalledTimes(4);
  });

  it('a closed folder is not asked about again', async () => {
    api.getFolderItems.mockRejectedValue(failure(403));
    const covers = run();
    covers.load(['f']);
    await vi.advanceTimersByTimeAsync(60_000);
    covers.load(['f']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.getFolderItems).toHaveBeenCalledTimes(1);
  });

  it('a busy hub gets a pause, then the rest of the folders and the failed one', async () => {
    api.getFolderItems.mockRejectedValueOnce(failure(429)).mockResolvedValue({ items: [{ id: 'x' }] });
    const covers = run();
    covers.load(['a', 'b', 'c', 'd', 'e', 'f']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.getFolderItems).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.getFolderItems).toHaveBeenCalledTimes(7);
    expect(covers.coversOf('a')).toEqual(['/t/x']);
  });

  it('stops after three failures in a row for one folder', async () => {
    api.getFolderItems.mockRejectedValue(new TypeError('offline'));
    run().load(['f']);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(api.getFolderItems).toHaveBeenCalledTimes(3);
  });
});
