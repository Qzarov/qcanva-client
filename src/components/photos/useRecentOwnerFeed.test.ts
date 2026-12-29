import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { photosApi, type FeedItem, type FeedParams } from '../../api/photos';
import { useRecentOwnerFeed } from './useRecentOwnerFeed';

const item = (fileId: string) => ({ fileId }) as unknown as FeedItem;

describe('useRecentOwnerFeed', () => {
  afterEach(() => vi.restoreAllMocks());

  it('takes the newest by date, whoever owns them, and no more than asked', async () => {
    vi.spyOn(photosApi, 'summary').mockResolvedValue({ groups: [{ key: 'new', count: 2 }, { key: 'old', count: 9 }] });
    const items = vi.spyOn(photosApi, 'items').mockImplementation(async (_p, group, _s, _c, limit) => ({
      items: group === 'new' ? [item('a'), item('b')] : [item('c'), item('d')].slice(0, limit),
      nextCursor: null,
    }));
    const scope = effectScope();
    const feed = scope.run(() => useRecentOwnerFeed({
      active: ref(true),
      params: ref({ levels: ['owner'], sort: [{ key: 'owner', desc: true }], shared: true } as FeedParams),
      limit: 3,
      onError: () => {},
    }))!;
    await flushPromises();
    expect(feed.items.value.map((it) => it.fileId)).toEqual(['a', 'b', 'c']);
    expect(items.mock.calls[1]![0]).toMatchObject({ levels: ['date'], sort: [{ key: 'date', desc: true }] });
    expect(items.mock.calls[1]![4]).toBe(1);
    scope.stop();
  });
});
