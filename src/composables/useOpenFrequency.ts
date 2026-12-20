import { onScopeDispose, shallowRef, watch } from 'vue';

const limit = 500;
const windowMs = 14 * 24 * 60 * 60 * 1000;
type History = Map<string, number[]>;

function recentVisits(entries: unknown, now: number): History {
  const saved: History = new Map();
  if (!Array.isArray(entries)) return saved;
  for (const pair of entries.slice(-limit)) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string' || !Array.isArray(pair[1])) continue;
    const times = pair[1].filter((time): time is number =>
      Number.isSafeInteger(time) && time > now - windowMs && time <= now);
    if (times.length) saved.set(pair[0], times);
  }
  return saved;
}

export function useOpenFrequency(userId: () => string | undefined, kind: 'folder' | 'file', enabled: boolean) {
  const visits = shallowRef<History>(new Map());
  let key = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let memoryOnly = false;

  function refresh(openedId?: string) {
    clearTimeout(timer);
    if (!key) return;
    const now = Date.now();
    let entries: unknown = [...visits.value];
    let raw = '[]';
    if (!memoryOnly) {
      try {
        raw = localStorage.getItem(key) || '[]';
        entries = JSON.parse(raw);
      } catch { /* Blocked storage or invalid JSON. Keep known visits. */ }
    }
    const next = recentVisits(entries, now);
    if (openedId) {
      const times = next.get(openedId) ?? [];
      times.push(now);
      next.delete(openedId);
      next.set(openedId, times);
      if (next.size > limit) next.delete(next.keys().next().value!);
    }
    visits.value = next;
    const serialized = JSON.stringify([...next]);
    if (openedId || serialized !== raw || memoryOnly) {
      try {
        if (next.size) localStorage.setItem(key, serialized);
        else localStorage.removeItem(key);
        memoryOnly = false;
      } catch { memoryOnly = true; }
    }
    let oldest = Infinity;
    for (const times of next.values()) {
      for (const time of times) oldest = Math.min(oldest, time);
    }
    if (oldest !== Infinity) {
      timer = setTimeout(() => refresh(), Math.max(0, oldest + windowMs - Date.now()));
    }
  }

  if (enabled) {
    watch(userId, user => {
      key = user ? `qspace:${kind}-opens:v2:${user}` : '';
      memoryOnly = false;
      visits.value = new Map();
      refresh();
    }, { immediate: true, flush: 'sync' });
    const onReturn = () => refresh();
    const onVisibility = () => {
      if (!document.hidden) refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) refresh();
    };
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibility);
    onScopeDispose(() => {
      key = '';
      clearTimeout(timer);
      window.removeEventListener('pageshow', onReturn);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  function record(id: string) {
    if (id) refresh(id);
  }

  function frequency(id: string) {
    const count = visits.value.get(id)?.length;
    if (!count) return null;
    const fill = Math.min(Math.floor(count / 2), 5) * 20;
    const steps = Math.floor(Math.max(0, count - 10) / 3);
    const heat = fill === 0 ? 0 : Math.min(80, 20 + steps * 5);
    return { count, fill: fill + '%', heat: heat + '%' };
  }

  return { record, frequency };
}
