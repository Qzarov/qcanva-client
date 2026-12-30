import { ref } from 'vue';
import { isAuthenticated } from '../api/client';
import { spacesApi, type SpaceSummary } from '../api/spaces';

/**
 * The shared spaces the user is in, one list for the whole app: the
 * sidebar's Spaces block and the space section read the same ref.
 */
const spaces = ref<SpaceSummary[]>([]);
const loaded = ref(false);
let loading: Promise<SpaceSummary[]> | null = null;
let revision = 0;

async function load(force = false): Promise<SpaceSummary[]> {
  if (!isAuthenticated()) return (spaces.value = []);
  if (loading && !force) return loading;
  if (loaded.value && !force) return spaces.value;
  // Through a resolved promise: a call that throws at once is caught below too.
  const current = ++revision;
  loading = Promise.resolve()
    .then(() => spacesApi.list())
    .then(({ spaces: list }) => {
      if (current !== revision) return spaces.value;
      spaces.value = Array.isArray(list) ? list.filter((s) => !s.unlisted) : [];
      loaded.value = true;
      return spaces.value;
    })
    // An older hub without spaces: none.
    .catch(() => spaces.value)
    .finally(() => { if (current === revision) loading = null; });
  return loading;
}

export function useSpaces() {
  return { spaces, loaded, load, refresh: () => load(true) };
}

/** Clear cached memberships when permissions change or the session ends. */
export function resetSpaces() {
  revision++;
  spaces.value = [];
  loaded.value = false;
  loading = null;
}
