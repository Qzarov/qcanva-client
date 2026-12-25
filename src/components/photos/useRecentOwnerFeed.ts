import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { photosApi, type FeedItem, type FeedParams } from '../../api/photos';

/**
 * The newest `limit` files of the feed, whoever owns them: the list «Недавние» shows while
 * grouped by owner. The hub's owner groups cannot be cut to the newest, so the selection is
 * asked for by date and the feed groups it itself.
 */
export function useRecentOwnerFeed(opts: {
  active: Ref<boolean>;
  params: Ref<FeedParams>;
  limit: number;
  onError: () => void;
}) {
  const items = shallowRef<FeedItem[]>([]);
  const loading = ref(false);
  let seq = 0;

  const request = computed(() => {
    if (!opts.active.value) return null;
    const p = opts.params.value;
    return JSON.stringify({ filter: p.filter, shared: p.shared, sources: p.sources });
  });

  async function load(): Promise<void> {
    const ticket = ++seq;
    if (!opts.active.value) return;
    loading.value = true;
    const params: FeedParams = { ...opts.params.value, sort: [{ key: 'date', desc: true }], levels: ['date'] };
    try {
      const out: FeedItem[] = [];
      const { groups } = await photosApi.summary(params);
      for (const group of groups) {
        if (ticket !== seq || out.length >= opts.limit) break;
        const page = await photosApi.items(params, group.key, null, null, opts.limit - out.length);
        out.push(...page.items);
      }
      if (ticket === seq) items.value = out;
    } catch {
      if (ticket === seq) opts.onError();
    } finally {
      if (ticket === seq) loading.value = false;
    }
  }

  watch(request, (next) => {
    seq += 1;
    items.value = [];
    loading.value = next !== null;
    if (next !== null) void load();
  }, { immediate: true });
  onBeforeUnmount(() => { seq += 1; });

  return {
    items,
    loading,
    reload: load,
    patch(fileId: string, change: Partial<FeedItem>) {
      items.value = items.value.map((item) => (item.fileId === fileId ? { ...item, ...change } : item));
    },
    remove(fileIds: readonly string[]) {
      const gone = new Set(fileIds);
      items.value = items.value.filter((item) => !gone.has(item.fileId));
    },
  };
}
