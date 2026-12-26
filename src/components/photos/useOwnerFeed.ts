import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { photosApi, type FeedItem, type FeedParams } from '../../api/photos';
import { spacesApi, type SpaceFeedItem } from '../../api/spaces';

/**
 * «Сортировка → Владелец». The hub cannot group the feed by owner and its items carry no
 * owner id, so the whole selection is read here and grouped on the client. Own files are
 * exactly what `shared=0` answers; other people's are named by their share or by the Space
 * they came through. A selection too big to read in full is not grouped at all: partial
 * groups would show wrong counts.
 */
export const OWNER_GROUP_LIMIT = 5000;
const PAGE = 500;

export type FeedOwner = { key: string; name: string; me: boolean };
export type OwnedFeedItem<T extends FeedItem = FeedItem> = T & { owner: FeedOwner };

const ME: FeedOwner = { key: 'me', name: '', me: true };
const UNKNOWN: FeedOwner = { key: 'unknown', name: '', me: false };

type Named = { id: string; name: string | null };

async function readAll(params: FeedParams, stale: () => boolean): Promise<FeedItem[]> {
  const { groups } = await photosApi.summary(params);
  const out: FeedItem[] = [];
  for (const group of groups) {
    let cursor: string | null = null;
    do {
      if (stale()) return out;
      const page: { items: FeedItem[]; nextCursor: string | null } = await photosApi.items(params, group.key, null, cursor, PAGE);
      out.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
  }
  return out;
}

/** file id (or `yandex:/path`) → who owns it, as the Spaces' own feeds say. */
async function ownersFromSpaces(spaceIds: readonly string[], stale: () => boolean): Promise<Map<string, Named>> {
  const map = new Map<string, Named>();
  if (typeof spacesApi?.feed !== 'function') return map;
  for (const spaceId of spaceIds) {
    let offset: number | null = 0;
    try {
      while (offset !== null && !stale()) {
        const page: { items: SpaceFeedItem[]; nextOffset: number | null } = await spacesApi.feed(spaceId, { types: ['image', 'video'], offset, limit: 200 });
        for (const item of page.items) {
          if (!item.owner) continue;
          const key = item.origin === 'yandex' ? `yandex:${item.path}` : item.id;
          if (key) map.set(key, item.owner);
        }
        offset = page.nextOffset;
      }
    } catch {
      // Whose these are stays unknown.
    }
  }
  return map;
}

export function useOwnerFeed(opts: {
  /** The «Владелец» key is on and the screen is a plain feed. */
  active: Ref<boolean>;
  /** The feed's params as the hub takes them (without `owner`). */
  params: Ref<FeedParams>;
  /** Spaces that may name the people behind other users' files. */
  spaceIds: Ref<readonly string[]>;
  /** Items the feed gets beside the hub's (Yandex files of a Space, Yandex favourites). */
  extra: Ref<readonly FeedItem[] | null>;
  /** «Недавние» shows only so many of the newest. */
  limit: Ref<number | null>;
  onError: () => void;
}) {
  const base = shallowRef<OwnedFeedItem[]>([]);
  const names = shallowRef(new Map<string, Named>());
  /** How many there are, when too many to group. */
  const over = ref(0);
  const loading = ref(false);
  let seq = 0;

  const request = computed(() => {
    if (!opts.active.value) return null;
    const p = opts.params.value;
    return JSON.stringify({ filter: p.filter, shared: p.shared, albumId: p.albumId, sources: p.sources });
  });

  async function load(): Promise<void> {
    const ticket = ++seq;
    const stale = () => ticket !== seq;
    if (!opts.active.value) return;
    loading.value = true;
    const params: FeedParams = { ...opts.params.value, sort: [{ key: 'date', desc: true }], levels: ['date'] };
    try {
      const { groups } = await photosApi.summary(params);
      const total = groups.reduce((sum, group) => sum + group.count, 0);
      if (stale()) return;
      over.value = total > OWNER_GROUP_LIMIT ? total : 0;
      if (over.value) {
        base.value = [];
        return;
      }
      const all = await readAll(params, stale);
      const mine = new Set((params.shared ? await readAll({ ...params, shared: false }, stale) : all).map((item) => item.fileId));
      const unnamed = all.some((item) => !mine.has(item.fileId) && !item.share?.ownerName) || Boolean(opts.extra.value?.length);
      const fromSpaces = unnamed ? await ownersFromSpaces(opts.spaceIds.value, stale) : new Map<string, Named>();
      if (stale()) return;
      names.value = fromSpaces;
      base.value = all.map((item) => ({ ...item, owner: mine.has(item.fileId) ? ME : ownerOf(item, fromSpaces) }));
    } catch {
      if (!stale()) opts.onError();
    } finally {
      if (!stale()) loading.value = false;
    }
  }

  let myId = '';
  function ownerOf(item: FeedItem, fromSpaces: ReadonlyMap<string, Named>): FeedOwner {
    if (item.share?.ownerName) return { key: item.share.ownerId || item.share.ownerName, name: item.share.ownerName, me: false };
    const named = fromSpaces.get(item.fileId);
    if (!named) return UNKNOWN;
    if (named.id === myId) return ME;
    return { key: named.id, name: named.name ?? '', me: false };
  }

  const items = computed<OwnedFeedItem[]>(() => {
    const seen = new Set(base.value.map((item) => item.fileId));
    const more = (opts.extra.value ?? [])
      .filter((item) => !seen.has(item.fileId))
      .map((item) => ({ ...item, owner: ownerOf(item, names.value) }));
    const all = more.length ? [...base.value, ...more] : base.value;
    const limit = opts.limit.value;
    if (!limit) return all;
    const stamp = (item: FeedItem) => item.localTakenAt ?? item.takenAt ?? item.uploadedAt ?? '';
    return [...all].sort((a, b) => stamp(b).localeCompare(stamp(a))).slice(0, limit);
  });

  watch(request, (next) => {
    seq += 1;
    base.value = [];
    over.value = 0;
    loading.value = next !== null;
    if (next !== null) void load();
  }, { immediate: true });
  onBeforeUnmount(() => { seq += 1; });

  return {
    items,
    loading,
    over,
    reload: load,
    setMe(id: string) { myId = id; },
    patch(fileId: string, change: Partial<FeedItem>) {
      base.value = base.value.map((item) => (item.fileId === fileId ? { ...item, ...change } : item));
    },
    remove(fileIds: readonly string[]) {
      const gone = new Set(fileIds);
      base.value = base.value.filter((item) => !gone.has(item.fileId));
    },
  };
}
