// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from '../api/drive';
import { spacesApi } from '../api/spaces';
import { treeNodePath } from './feedItemActions';
import { useFeedTree } from './useFeedTree';

vi.mock('../api/drive', async (original) => ({
  ...(await original<typeof import('../api/drive')>()),
  driveApi: { getFolderItems: vi.fn() },
}));
vi.mock('../api/spaces', () => ({ spacesApi: { get: vi.fn(), feed: vi.fn() } }));

const item = (key: string, extra: Record<string, unknown> = {}) => (
  { key, sourceId: null, name: key, kind: 'file', mime: null, size: 1, updatedAt: null, previewUrl: null, path: null, ...extra }
);
const drive = (id: string, name: string, kind = 'file') => ({ id, name, kind, ownerId: 'u', sizeBytes: 3, updatedAt: null });
const get = vi.mocked(spacesApi.get);
const feed = vi.mocked(spacesApi.feed);
const folderItems = vi.mocked(driveApi.getFolderItems);

beforeEach(() => {
  vi.resetAllMocks();
  get.mockResolvedValue({
    sources: [
      { id: 'q1', kind: 'qspace', title: 'Docs', folderId: 'F', itemCount: 2, syncedAt: null },
      { id: 'y1', kind: 'yandex', title: 'Disk', folderId: null, yandexPath: 'disk:/Trip', itemCount: 3, syncedAt: null },
    ],
  } as never);
});

describe('useFeedTree', () => {
  it('lists the sources, then the objects added one by one from every page of the feed', async () => {
    feed.mockResolvedValueOnce({ items: [item('q:file:1'), item('in-source', { sourceId: 'q1' })], nextOffset: 200 } as never)
      .mockResolvedValueOnce({ items: [item('q:file:2', { sourceId: 'gone' })], nextOffset: null } as never);
    const nodes = await useFeedTree().spaceChildren('S');
    // Only the objects added one by one are asked for, every page of them.
    expect(feed).toHaveBeenLastCalledWith('S', { sourceIds: undefined, limit: 1000, offset: 200, direct: true });
    expect(nodes.map((n) => n.selectKey)).toEqual(['source:y1', 'source:q1', 'q:file:1', 'q:file:2']);
    expect(nodes.map((n) => n.isBranch)).toEqual([true, true, false, false]);
    expect(nodes[1]!.raw).toEqual({ folderId: 'F', spaceId: 'S', sourceId: 'q1' });
    expect(new Set(nodes.map((n) => n.key)).size).toBe(4);
  });

  it('follows the folder cursor and puts folders first in natural order', async () => {
    folderItems.mockResolvedValueOnce({ items: [drive('1', 'file10'), drive('d', 'zz', 'folder')], nextCursor: 'c' } as never)
      .mockResolvedValueOnce({ items: [drive('2', 'file2', 'photo')], nextCursor: null } as never);
    const nodes = await useFeedTree().qspaceFolderChildren('F');
    expect(folderItems).toHaveBeenLastCalledWith('F', { slice: 'all', limit: 200, cursor: 'c' });
    expect(nodes.map((n) => n.name)).toEqual(['zz', 'file2', 'file10']);
    expect(nodes[0]!.selectKey).toBe('folder:d');
    expect(nodes[1]!.raw.item).toMatchObject({ key: 'q:file:2', mediaType: 'image' });
    expect(nodes[1]!.key).toBe('folder:F/q:file:2');
  });

  it('opens an object saved by link through its link, and walks into one shared with the account', async () => {
    feed.mockResolvedValueOnce({
      items: [
        item('m:link', { kind: 'folder', id: 'F1', origin: 'qspace', mountId: 'm1', via: 'link', status: 'active', openUrl: '/s/tok' }),
        item('m:grant', { kind: 'folder', id: 'F2', origin: 'qspace', mountId: 'm2', via: 'grant', status: 'active', openUrl: '/files/F2' }),
        item('m:file', { id: 'f3', origin: 'qspace', mime: 'image/png', mountId: 'm3', via: 'link', status: 'active', openUrl: '/s/pic' }),
        item('m:gone', { kind: 'folder', id: 'F4', origin: 'qspace', mountId: 'm4', via: 'link', status: 'revoked', openUrl: null }),
      ],
      nextOffset: null,
    } as never);
    const nodes = await useFeedTree().spaceChildren('S');
    const by = (key: string) => nodes.find((n) => n.selectKey === key)!;
    expect(by('m:link').isBranch).toBe(false);
    expect(treeNodePath(by('m:link'))).toBe('/s/tok');
    expect(treeNodePath(by('m:file'))).toBe('/s/pic');
    expect(treeNodePath(by('m:gone'))).toBeNull();
    expect(by('m:gone').disabled).toBe(true);
    folderItems.mockResolvedValueOnce({ items: [drive('1', 'a')], nextCursor: null } as never);
    expect((await by('m:grant').loadChildren!()).map((n) => n.name)).toEqual(['a']);
    expect(folderItems).toHaveBeenLastCalledWith('F2', expect.anything());
  });

  it('builds the levels of a Yandex folder from paths, fetching the source once', async () => {
    feed.mockResolvedValueOnce({
      items: [item('a', { path: 'disk:/Trip/a.jpg' }), item('b', { path: 'disk:/Trip/day/b.jpg' })], nextOffset: 200,
    } as never).mockResolvedValueOnce({
      items: [item('c', { path: 'disk:/Trip/day/two/c.jpg' }), item('x', { path: 'disk:/Other/x' })], nextOffset: null,
    } as never);
    const tree = useFeedTree();
    const top = await tree.yandexSourceChildren('S', 'y1');
    expect(top.map((n) => n.selectKey)).toEqual(['y-dir:y1:day', 'a']);
    expect(top[0]!.count).toBe(2);
    const day = await top[0]!.loadChildren!();
    expect(day.map((n) => n.selectKey)).toEqual(['y-dir:y1:day/two', 'b']);
    expect(day[0]!.raw).toEqual({ yandexSourceId: 'y1', yandexSubpath: 'day/two', spaceId: 'S' });
    expect(feed).toHaveBeenCalledTimes(2);
  });

  it('asks again after a failed request', async () => {
    feed.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ items: [], nextOffset: null } as never);
    const tree = useFeedTree();
    await expect(tree.yandexSourceChildren('S', 'y1')).rejects.toThrow('down');
    await expect(tree.yandexSourceChildren('S', 'y1')).resolves.toEqual([]);
  });
});
