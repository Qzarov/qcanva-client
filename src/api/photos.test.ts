// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildFeedQuery,
  clearRenditionTokenCache,
  hubPhotosApi,
  isPhotosEnabled,
  isPhotosMock,
  isSearchUnavailable,
  photosApi,
  renditionUrl,
  RENDITION_TOKENS_BATCH,
  serializeFeedParams,
  serializeSort,
  setPhotosMock,
  thumbSrcFor,
  type FeedItem,
  type FeedParams,
} from './photos';
import { API_BASE, ApiError, clearToken, request } from './client';
import { resolveDownloadUrl } from './drive';
import { usePhotosView } from '../components/photos/usePhotosView';

vi.mock('./client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./client')>();
  return {
    ...actual,
    request: vi.fn(),
  };
});

describe('photos API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setPhotosMock(null);
    clearRenditionTokenCache();
  });

  afterEach(() => {
    setPhotosMock(null);
  });

  it('serializes sort and levels into query', () => {
    const baseParams: FeedParams = {
      sort: [
        { key: 'date', desc: true },
        { key: 'folder', desc: false, sub: 'name' },
      ],
      levels: ['date', 'folder'],
      period: 'month',
      filter: 'all',
      shared: true,
    };

    expect(serializeSort(baseParams.sort)).toBe('date:desc,folder:asc:name');

    const summaryQuery = serializeFeedParams(baseParams);
    expect(summaryQuery).toBe(
      'sort=date:desc,folder:asc:name&levels=date,folder&period=month&filter=all&shared=true',
    );
    expect(buildFeedQuery(baseParams)).toBe(
      '?sort=date:desc,folder:asc:name&levels=date,folder&period=month&filter=all&shared=true',
    );

    // Omitted when absent: albumId, group, sub, cursor, limit omitted
    expect(summaryQuery).not.toContain('albumId');
    expect(summaryQuery).not.toContain('group');
    expect(summaryQuery).not.toContain('sub');
    expect(summaryQuery).not.toContain('cursor');
    expect(summaryQuery).not.toContain('limit');

    // Items query with all parameters present
    const itemsQuery = serializeFeedParams({
      ...baseParams,
      albumId: '123e4567-e89b-12d3-a456-426614174000',
      group: '2026-10',
      sub: 'root',
      cursor: '100',
      limit: 50,
    });
    expect(itemsQuery).toBe(
      'sort=date:desc,folder:asc:name&levels=date,folder&period=month&filter=all&shared=true&albumId=123e4567-e89b-12d3-a456-426614174000&group=2026-10&sub=root&cursor=100&limit=50',
    );

    // Sub, cursor, limit omitted when null or undefined
    const itemsQueryOmitted = serializeFeedParams({
      ...baseParams,
      group: '2026-10',
      sub: null,
      cursor: null,
      limit: undefined,
    });
    expect(itemsQueryOmitted).toBe(
      'sort=date:desc,folder:asc:name&levels=date,folder&period=month&filter=all&shared=true&group=2026-10',
    );
    expect(itemsQueryOmitted).not.toContain('sub');
    expect(itemsQueryOmitted).not.toContain('cursor');
    expect(itemsQueryOmitted).not.toContain('limit');
  });

  it('summary/items call new endpoints', async () => {
    const p: FeedParams = {
      sort: [{ key: 'date', desc: true }],
      levels: ['date'],
      period: 'month',
      filter: 'all',
      shared: true,
    };

    // Summary endpoint
    vi.mocked(request).mockResolvedValueOnce({ groups: [] });
    await hubPhotosApi.summary(p);
    expect(request).toHaveBeenCalledWith(
      '/photos/feed/summary?sort=date:desc&levels=date&period=month&filter=all&shared=true',
    );

    // Items endpoint
    vi.mocked(request).mockResolvedValueOnce({ items: [], nextCursor: null });
    await hubPhotosApi.items(p, '2026-10', null);
    expect(request).toHaveBeenCalledWith(
      '/photos/feed/items?sort=date:desc&levels=date&period=month&filter=all&shared=true&group=2026-10',
    );

    // Details (GET /photos/files/:id, id URL-encoded)
    vi.mocked(request).mockResolvedValueOnce({
      item: { fileId: 'f-1' },
      meta: null,
      folderPath: [],
      albums: [],
      edit: { description: null, rating: null, favorite: false },
      storage: { hubCopy: 'present', replicas: [] },
    });
    await hubPhotosApi.details('file id/with spaces');
    expect(request).toHaveBeenCalledWith('/photos/files/file%20id%2Fwith%20spaces');

    // Edit (PATCH body, id URL-encoded)
    vi.mocked(request).mockResolvedValueOnce({
      description: 'Sunset',
      rating: 5,
      favorite: true,
    });
    await hubPhotosApi.edit('file id/with spaces', {
      description: 'Sunset',
      rating: 5,
      favorite: true,
    });
    expect(request).toHaveBeenCalledWith('/photos/files/file%20id%2Fwith%20spaces', {
      method: 'PATCH',
      body: JSON.stringify({ description: 'Sunset', rating: 5, favorite: true }),
    });

    // Search (POST /photos/search)
    vi.mocked(request).mockResolvedValueOnce({ items: [], nextCursor: null });
    await hubPhotosApi.search('mountain', { shared: true, cursor: 'c-1', limit: 30 });
    expect(request).toHaveBeenCalledWith('/photos/search', {
      method: 'POST',
      body: JSON.stringify({ query: 'mountain', shared: true, cursor: 'c-1', limit: 30 }),
    });

    // Albums list
    vi.mocked(request).mockResolvedValueOnce({ albums: [{ id: 'alb-1', name: 'Trips' }] });
    const albums = await hubPhotosApi.albums();
    expect(request).toHaveBeenCalledWith('/photos/albums');
    expect(albums).toEqual([{ id: 'alb-1', name: 'Trips' }]);

    // Create album
    vi.mocked(request).mockResolvedValueOnce({ id: 'alb-new' });
    const created = await hubPhotosApi.createAlbum('New Album');
    expect(request).toHaveBeenCalledWith('/photos/albums', {
      method: 'POST',
      body: JSON.stringify({ name: 'New Album' }),
    });
    expect(created).toEqual({ id: 'alb-new' });

    // Rename album
    vi.mocked(request).mockResolvedValueOnce({ id: 'alb 1', name: 'Renamed Album' });
    await hubPhotosApi.renameAlbum('alb 1', 'Renamed Album');
    expect(request).toHaveBeenCalledWith('/photos/albums/alb%201', {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Renamed Album' }),
    });

    // Delete album
    vi.mocked(request).mockResolvedValueOnce(undefined);
    await hubPhotosApi.deleteAlbum('alb 1');
    expect(request).toHaveBeenCalledWith('/photos/albums/alb%201', {
      method: 'DELETE',
    });

    // Add items to album
    vi.mocked(request).mockResolvedValueOnce({ added: 2 });
    const addedCount = await hubPhotosApi.addToAlbum('alb 1', ['f-1', 'f-2']);
    expect(request).toHaveBeenCalledWith('/photos/albums/alb%201/items', {
      method: 'PUT',
      body: JSON.stringify({ fileIds: ['f-1', 'f-2'] }),
    });
    expect(addedCount).toBe(2);

    // Remove items from album
    vi.mocked(request).mockResolvedValueOnce({ removed: 1 });
    const removedCount = await hubPhotosApi.removeFromAlbum('alb 1', ['f-1']);
    expect(request).toHaveBeenCalledWith('/photos/albums/alb%201/items', {
      method: 'DELETE',
      body: JSON.stringify({ fileIds: ['f-1'] }),
    });
    expect(removedCount).toBe(1);

    // Preferences: get (key URL-encoded)
    vi.mocked(request).mockResolvedValueOnce({ value: { view: 'grid' } });
    const pref = await hubPhotosApi.getPreference<{ view: string }>('photos.view');
    expect(request).toHaveBeenCalledWith('/me/preferences/photos.view');
    expect(pref).toEqual({ view: 'grid' });

    // Preferences: put (key URL-encoded)
    vi.mocked(request).mockResolvedValueOnce(undefined);
    await hubPhotosApi.putPreference('photos.view', { view: 'grid' });
    expect(request).toHaveBeenCalledWith('/me/preferences/photos.view', {
      method: 'PUT',
      body: JSON.stringify({ value: { view: 'grid' } }),
      keepalive: true,
    });
  });

  it('tokens are batched by 500 and cached until 60s before expiry', async () => {
    vi.useFakeTimers();
    try {
      const baseTime = new Date('2026-10-20T10:00:00.000Z').getTime();
      vi.setSystemTime(baseTime);

      const limit = RENDITION_TOKENS_BATCH; // 500
      const totalHashes = limit + 100; // 600 hashes > 500 limit
      const hashes = Array.from({ length: totalHashes }, (_, i) => `hash-${i}`);

      const tokenMap1: Record<string, string> = {};
      const tokenMap2: Record<string, string> = {};
      for (let i = 0; i < limit; i += 1) tokenMap1[`hash-${i}`] = `tok-${i}`;
      for (let i = limit; i < totalHashes; i += 1) tokenMap2[`hash-${i}`] = `tok-${i}`;

      const expiresAt = new Date(baseTime + 300_000).toISOString(); // 300 seconds

      vi.mocked(request)
        .mockResolvedValueOnce({ tokens: tokenMap1, expiresAt })
        .mockResolvedValueOnce({ tokens: tokenMap2, expiresAt });

      const urls = await Promise.all(hashes.map((h) => renditionUrl(h, 'thumbnail')));
      expect(request).toHaveBeenCalledTimes(2);
      expect(request).toHaveBeenNthCalledWith(1, '/media/tokens', {
        method: 'POST',
        body: JSON.stringify({ hashes: hashes.slice(0, 500) }),
      });
      expect(request).toHaveBeenNthCalledWith(2, '/media/tokens', {
        method: 'POST',
        body: JSON.stringify({ hashes: hashes.slice(500, 600) }),
      });
      expect(urls[0]).toContain('/api/media/hash-0/rendition?size=thumbnail&t=tok-0');

      // Repeat call before expiry - 60s (at baseTime + 100s, which is 200s before expiry)
      vi.setSystemTime(baseTime + 100_000);
      vi.mocked(request).mockClear();

      const cachedUrls = await Promise.all(hashes.map((h) => renditionUrl(h, 'thumbnail')));
      expect(request).not.toHaveBeenCalled();
      expect(cachedUrls).toEqual(urls);

      // Advance time past expiry - 60s (at baseTime + 241s, only 59s remain before expiry: expired)
      vi.setSystemTime(baseTime + 241_000);

      const newExpiresAt = new Date(baseTime + 600_000).toISOString();
      vi.mocked(request)
        .mockResolvedValueOnce({ tokens: tokenMap1, expiresAt: newExpiresAt })
        .mockResolvedValueOnce({ tokens: tokenMap2, expiresAt: newExpiresAt });

      await Promise.all(hashes.map((h) => renditionUrl(h, 'thumbnail')));
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('isPhotosEnabled', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('is on only when VITE_PHOTOS_ENABLED=1', () => {
      vi.stubEnv('VITE_PHOTOS_ENABLED', '');
      expect(isPhotosEnabled()).toBe(false);
      vi.stubEnv('VITE_PHOTOS_ENABLED', 'true');
      expect(isPhotosEnabled()).toBe(false);
      vi.stubEnv('VITE_PHOTOS_ENABLED', '1');
      expect(isPhotosEnabled()).toBe(true);
    });
  });

  it('photosApi uses the mock when setPhotosMock(true) and passes hub errors through (ApiError) when false', async () => {
    // When false: passes hub errors through
    setPhotosMock(false);
    expect(isPhotosMock()).toBe(false);

    vi.mocked(request).mockRejectedValueOnce(new ApiError(404, 'Not Found'));
    await expect(photosApi.details('non-existent')).rejects.toThrow('Not Found');

    vi.mocked(request).mockRejectedValueOnce(new ApiError(500, 'Internal Server Error'));
    await expect(photosApi.albums()).rejects.toThrow('Internal Server Error');

    // When true: switches to mock without calling hub request
    setPhotosMock(true);
    expect(isPhotosMock()).toBe(true);
    vi.mocked(request).mockClear();

    const albums = await photosApi.albums();
    expect(request).not.toHaveBeenCalled();
    expect(albums.length).toBeGreaterThan(0);
  });

  it('renditionUrl rejects when token missing', async () => {
    setPhotosMock(false);
    vi.mocked(request).mockResolvedValueOnce({
      tokens: {},
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    });

    await expect(renditionUrl('missing-hash', 'thumbnail')).rejects.toThrow(
      'Token missing for hash: missing-hash',
    );
  });

  it('recognizes the search_unavailable error and nothing else', () => {
    expect(isSearchUnavailable(new ApiError(503, 'x', { code: 'search_unavailable' }))).toBe(true);
    expect(isSearchUnavailable(new ApiError(503, 'x', { code: 'other' }))).toBe(false);
    expect(isSearchUnavailable(new ApiError(500, 'x', { code: 'search_unavailable' }))).toBe(false);
    expect(isSearchUnavailable(new Error('search_unavailable'))).toBe(false);
    expect(isSearchUnavailable(null)).toBe(false);
  });

  it('chunks addToAlbum and removeFromAlbum requests at 1000 items', async () => {
    setPhotosMock(false);
    const ids = Array.from({ length: 2050 }, (_, i) => `f-${i}`);
    vi.mocked(request)
      .mockResolvedValueOnce({ added: 1000 })
      .mockResolvedValueOnce({ added: 1000 })
      .mockResolvedValueOnce({ added: 50 });

    const added = await hubPhotosApi.addToAlbum('alb-1', ids);
    expect(added).toBe(2050);
    expect(request).toHaveBeenCalledTimes(3);
    expect(JSON.parse((vi.mocked(request).mock.calls[0]![1] as RequestInit).body as string).fileIds).toHaveLength(1000);
    expect(JSON.parse((vi.mocked(request).mock.calls[2]![1] as RequestInit).body as string).fileIds).toHaveLength(50);

    vi.mocked(request).mockClear();
    vi.mocked(request)
      .mockResolvedValueOnce({ removed: 600 })
      .mockResolvedValueOnce({ removed: 200 });
    const removed = await hubPhotosApi.removeFromAlbum('alb-1', ids.slice(0, 1200));
    expect(removed).toBe(800);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('clearToken clears rendition token cache, drops stale in-flight tokens, and resets photos view state', async () => {
    setPhotosMock(false);
    let resolveTokens!: (v: { tokens: Record<string, string>; expiresAt: string }) => void;
    vi.mocked(request)
      .mockResolvedValueOnce({ value: { sort: [{ key: 'size', desc: false }], tile: 'l' } })
      .mockImplementationOnce(() => new Promise((r) => { resolveTokens = r; }));

    const view = usePhotosView();
    await Promise.resolve();
    view.cycleTile();
    expect(view.state.value.tile).toBe('l');
    expect(localStorage.getItem('qcanva:photos:view:v1')).toBeTruthy();

    const staleReq = renditionUrl('stale-hash', 'thumbnail');
    await Promise.resolve();
    clearToken();

    resolveTokens({
      tokens: { 'stale-hash': 'tok-user-a' },
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
    await expect(staleReq).rejects.toThrow(/reset|cleared/i);

    vi.mocked(request).mockResolvedValueOnce({
      tokens: { 'stale-hash': 'tok-user-b' },
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
    const freshUrl = await renditionUrl('stale-hash', 'thumbnail');
    expect(freshUrl).toContain('tok-user-b');
    expect(localStorage.getItem('qcanva:photos:view:v1')).toBeNull();
    expect(view.state.value.tile).toBe('m');
  });

  it('serializes sources', async () => {
    const base: FeedParams = {
      sort: [{ key: 'date', desc: true }],
      levels: ['date'],
      period: 'month',
      filter: 'all',
      shared: true,
    };

    expect(serializeFeedParams(base)).not.toContain('sources=');
    expect(serializeFeedParams({ ...base, sources: ['qspace', 'yandex'] })).toContain('sources=qspace,yandex');
    expect(serializeFeedParams({ ...base, sources: ['qspace'] })).toContain('sources=qspace');

    vi.mocked(request).mockResolvedValueOnce({ groups: [] });
    await hubPhotosApi.summary({ ...base, sources: ['qspace', 'yandex'] });
    expect(request).toHaveBeenCalledWith(
      '/photos/feed/summary?sort=date:desc&levels=date&period=month&filter=all&shared=true&sources=qspace,yandex',
    );

    vi.mocked(request).mockResolvedValueOnce({ items: [], nextCursor: null });
    await hubPhotosApi.items({ ...base, sources: ['qspace', 'yandex'] }, '2026-10', null);
    expect(request).toHaveBeenCalledWith(
      '/photos/feed/items?sort=date:desc&levels=date&period=month&filter=all&shared=true&sources=qspace,yandex&group=2026-10',
    );
  });

  it('summary exposes yandex state', async () => {
    const p: FeedParams = {
      sort: [{ key: 'date', desc: true }],
      levels: ['date'],
      period: 'month',
      filter: 'all',
      shared: true,
      sources: ['qspace', 'yandex'],
    };

    vi.mocked(request).mockResolvedValueOnce({
      groups: [
        {
          key: '2026-10',
          count: 15,
          segments: [
            { key: 'own', count: 12 },
            {
              key: 'root-1',
              count: 3,
              share: {
                rootFolderId: 'root-1',
                rootName: 'Trip',
                ownerId: 'u-2',
                ownerName: 'Alex',
              },
            },
          ],
        },
      ],
      yandex: {
        state: 'indexing',
        indexed: 42,
        lastFullAt: null,
      },
    });

    const res = await hubPhotosApi.summary(p);
    expect(res.yandex).toEqual({
      state: 'indexing',
      indexed: 42,
      lastFullAt: null,
    });
    expect(res.groups[0]?.segments).toHaveLength(2);
    expect(res.groups[0]?.segments?.[0]).toEqual({ key: 'own', count: 12 });
    expect(res.groups[0]?.segments?.[1]?.share?.rootFolderId).toBe('root-1');

    // Mock also supports sources + segments + Yandex previewSrc items
    setPhotosMock(true);
    const mockSummary = await photosApi.summary(p);
    expect(mockSummary.yandex?.state).toBe('ready');
    expect(mockSummary.yandex?.indexed).toBeGreaterThan(0);
    expect(mockSummary.groups.some((g) => Array.isArray(g.segments) && g.segments.length > 0)).toBe(true);
    const firstGroup = mockSummary.groups[0]!;
    const mockItems = await photosApi.items(p, firstGroup.key, null, null, 200);
    const hasYandexWithPreview = mockItems.items.some((i) => i.source === 'yandex' && Boolean(i.previewSrc));
    expect(hasYandexWithPreview).toBe(true);
  });

  it('thumbSrcFor prefers thumbUrl and skips token request', () => {
    const baseItem: FeedItem = {
      fileId: 'f-1',
      hash: 'hash-1',
      name: 'photo.jpg',
      mime: 'image/jpeg',
      kind: 'photo',
      processed: true,
      takenAt: null,
      localTakenAt: null,
      width: 800,
      height: 600,
      durationSec: null,
      bytes: 1234,
      folderId: null,
      favorite: false,
      albumIds: [],
      thumbhash: null,
      share: null,
    };

    const ownItem: FeedItem = {
      ...baseItem,
      source: 'qspace',
      thumbUrl: '/api/media/hash-1/rendition?size=thumbnail&t=daily-tok',
    };
    const ownUrl = thumbSrcFor(ownItem);
    expect(ownUrl).toBe(
      resolveDownloadUrl('/api/media/hash-1/rendition?size=thumbnail&t=daily-tok', API_BASE),
    );
    expect(ownUrl).toMatch(/^https?:\/\//);
    expect(request).not.toHaveBeenCalled();

    const yandexItem: FeedItem = {
      ...baseItem,
      fileId: 'yandex:/Фото/a.jpg',
      source: 'yandex',
      processed: false,
      previewSrc: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Fa.jpg&size=M&t=ytok',
    };
    const yandexUrl = thumbSrcFor(yandexItem);
    expect(yandexUrl).toBe(
      resolveDownloadUrl(
        '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Fa.jpg&size=M&t=ytok',
        API_BASE,
      ),
    );
    expect(yandexUrl).toMatch(/^https?:\/\//);
    expect(request).not.toHaveBeenCalled();

    const dataUrl = thumbSrcFor({
      ...baseItem,
      previewSrc: 'data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E',
    });
    expect(dataUrl).toBe('data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E');

    expect(thumbSrcFor(baseItem)).toBeNull();
  });
});
