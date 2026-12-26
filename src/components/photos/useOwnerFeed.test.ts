import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { photosApi, type FeedItem, type FeedParams } from '../../api/photos';
import { OWNER_GROUP_LIMIT, useOwnerFeed } from './useOwnerFeed';

const item = (fileId: string, ownerName?: string) =>
  ({ fileId, takenAt: '2026-10-01T00:00:00Z', share: ownerName ? { ownerId: 'u2', ownerName } : null }) as unknown as FeedItem;

function run(total?: number) {
  const all = [item('mine'), item('theirs', 'Аня'), item('nobody')];
  vi.spyOn(photosApi, 'summary').mockImplementation(async (params: FeedParams) => ({
    groups: [{ key: 'g', count: total ?? (params.shared === false ? 1 : all.length) }],
  }) as never);
  vi.spyOn(photosApi, 'items').mockImplementation(async (params: FeedParams) => ({
    items: params.shared === false ? [all[0]!] : all,
    nextCursor: null,
  }) as never);
  const scope = effectScope();
  const feed = scope.run(() => useOwnerFeed({
    active: ref(true),
    params: ref({ shared: true } as FeedParams),
    spaceIds: ref([]),
    extra: ref(null),
    limit: ref(null),
    onError: () => {},
  }))!;
  return { feed, scope };
}

describe('useOwnerFeed', () => {
  afterEach(() => vi.restoreAllMocks());

  it('puts own files under «me», names the rest by their share and admits it does not know', async () => {
    const { feed, scope } = run();
    await flushPromises();
    expect(feed.items.value.map((it) => [it.fileId, it.owner.key, it.owner.me])).toEqual([
      ['mine', 'me', true],
      ['theirs', 'u2', false],
      ['nobody', 'unknown', false],
    ]);
    scope.stop();
  });

  it('does not group a selection it cannot read in full', async () => {
    const { feed, scope } = run(OWNER_GROUP_LIMIT + 1);
    await flushPromises();
    expect(feed.over.value).toBe(OWNER_GROUP_LIMIT + 1);
    expect(feed.items.value).toEqual([]);
    expect(photosApi.items).not.toHaveBeenCalled();
    scope.stop();
  });
});
