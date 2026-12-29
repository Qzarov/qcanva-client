import { onBeforeUnmount, onMounted, type Ref } from 'vue';
import { findFeedScroller } from '../dashboard/feed-scroller';

/**
 * Where the user was in a view of folders, for coming back to the same history entry: after
 * a document, the browser's or the phone's «Back», a reload. The entry carries only an id in
 * `history.state` (vue-router keeps it), the place itself lives beside it in `sessionStorage`.
 * A new entry (a press in the side panel) has no id, so it starts from the top.
 */
type Place = { open: string[]; top: number };

const STORAGE_KEY = 'qspace:returnPlaces:v1';
const KEPT = 50;
const RESTORE_MS = 3000;

function read(): Record<string, Place> {
  try {
    return JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) || '{}') as Record<string, Place>;
  } catch {
    return {};
  }
}

function write(key: string, place: Place): void {
  const all = read();
  delete all[key];
  const entries = [...Object.entries(all), [key, place] as const].slice(-KEPT);
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Without storage the view simply starts from the top.
  }
}

const entryId = (): string | null => (window.history.state as { qsPlace?: string } | null)?.qsPlace ?? null;

function markEntry(): string {
  const known = entryId();
  if (known) return known;
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  window.history.replaceState({ ...(window.history.state as object | null), qsPlace: id }, '');
  return id;
}

/**
 * `view` names the section as well as the layout: a section opens before the router has written
 * the new history entry, and would otherwise read the place of the one just left.
 */
export function useReturnPlace(view: string, root: Ref<HTMLElement | null>) {
  const keyOf = (id: string) => `${id}:${view}:${window.location.pathname}`;
  const id = entryId();
  const saved = id ? read()[keyOf(id)] ?? null : null;
  /** What is shown now; written out when it changes and when the view goes away. */
  const place: Place = { open: saved?.open ?? [], top: saved?.top ?? 0 };
  let key: string | null = saved && id ? keyOf(id) : null;
  let scroller: HTMLElement | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const listened = () => (scroller === document.documentElement || scroller === document.scrollingElement ? window : scroller);
  const INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

  function stopRestoring(): void {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
    for (const type of INPUT) window.removeEventListener(type, stopRestoring, true);
  }

  // The entry is named while it is the current one: at unmount the history has already moved on.
  function onScroll(): void {
    if (timer !== null || !scroller) return;
    key = keyOf(markEntry());
    place.top = scroller.scrollTop;
  }

  // A reload does not unmount anything.
  const keep = () => { if (key) write(key, place); };

  onMounted(() => {
    window.addEventListener('pagehide', keep);
    if (!root.value) return;
    scroller = findFeedScroller(root.value);
    listened()?.addEventListener('scroll', onScroll, { passive: true });
    const top = saved?.top ?? 0;
    if (top <= 0) return;
    // The folders and pictures arrive one by one: try until the page is tall enough.
    const until = Date.now() + RESTORE_MS;
    let held = 0;
    timer = setInterval(() => {
      if (!scroller) return;
      if (Math.abs(scroller.scrollTop - top) > 2) {
        scroller.scrollTop = top;
        held = 0;
      } else held += 1;
      if (held > 5 || Date.now() > until) stopRestoring();
    }, 50);
    for (const type of INPUT) window.addEventListener(type, stopRestoring, true);
  });

  onBeforeUnmount(() => {
    stopRestoring();
    listened()?.removeEventListener('scroll', onScroll);
    window.removeEventListener('pagehide', keep);
    keep();
  });

  return {
    /** The folders that were open here, if the user is coming back. */
    saved: saved?.open ?? null,
    save(open: readonly string[]): void {
      key = keyOf(markEntry());
      place.open = [...open];
      if (scroller) place.top = scroller.scrollTop;
      write(key, place);
    },
  };
}
