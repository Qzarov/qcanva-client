// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { resetFolderCovers, useFolderCovers } from './useFolderCovers';

const api = vi.hoisted(() => ({ getFolderItems: vi.fn(), getThumbLinks: vi.fn() }));
vi.mock('../api/drive', () => ({ driveApi: api, resolveDownloadUrl: (url: string) => url }));

const run = () => effectScope().run(() => useFolderCovers())!;

describe('useFolderCovers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetFolderCovers();
    api.getThumbLinks.mockImplementation(async (ids: string[]) => ({
      links: Object.fromEntries(ids.map((id) => [id, { status: 'ready', url: `/t/${id}` }])),
    }));
  });

  it('takes the first pictures of a folder and asks once', async () => {
    api.getFolderItems.mockResolvedValue({ items: [{ id: 'a' }, { id: 'b' }] });
    const covers = run();
    covers.load(['f', 'f']);
    covers.load(['f']);
    await flushPromises();
    expect(api.getFolderItems).toHaveBeenCalledTimes(1);
    expect(api.getFolderItems).toHaveBeenCalledWith('f', { slice: 'media', limit: 4 });
    expect(covers.coversOf('f')).toEqual(['/t/a', '/t/b']);
    expect(covers.coversOf(null)).toEqual([]);
  });

  it('asks a few folders at a time', async () => {
    api.getFolderItems.mockReturnValue(new Promise(() => {}));
    run().load(['1', '2', '3', '4', '5', '6']);
    await flushPromises();
    expect(api.getFolderItems).toHaveBeenCalledTimes(4);
  });

  it('a failed folder keeps its icon and can be asked again', async () => {
    api.getFolderItems.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ items: [{ id: 'a' }] });
    const covers = run();
    covers.load(['f']);
    await flushPromises();
    expect(covers.coversOf('f')).toEqual([]);
    covers.load(['f']);
    await flushPromises();
    expect(covers.coversOf('f')).toEqual(['/t/a']);
  });
});
