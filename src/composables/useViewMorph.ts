import { nextTick } from 'vue';

/** More named elements than this make the browser's snapshot slower than the change itself. */
const MAX_MOVING = 48;

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function onScreen(root: ParentNode): Map<string, HTMLElement> {
  const found = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-select-key], [data-row-key]')) {
    if (found.size >= MAX_MOVING) break;
    const key = el.dataset.selectKey ?? el.dataset.rowKey ?? '';
    const box = el.getBoundingClientRect();
    if (!key || found.has(key) || !box.width || box.bottom < 0 || box.top > window.innerHeight) continue;
    found.set(key, el);
  }
  return found;
}

let running: ViewTransition | null = null;

/**
 * Applies a change of layout so that every object on the screen travels to its new place: tiles to
 * rows, the feed to folders. Without browser support, or with reduced motion, just applies it.
 * A second change during the first finishes the first at once.
 */
export async function morphView(root: ParentNode | null | undefined, change: () => void): Promise<void> {
  if (!root || typeof document.startViewTransition !== 'function' || reducedMotion()) {
    change();
    await nextTick();
    return;
  }
  running?.skipTransition();
  const names = new Map<string, string>();
  const named: HTMLElement[] = [];
  const name = (elements: Map<string, HTMLElement>) => {
    for (const [key, el] of elements) {
      if (!names.has(key)) names.set(key, `q-item-${names.size}`);
      el.style.viewTransitionName = names.get(key)!;
      named.push(el);
    }
  };
  const release = () => {
    for (const el of named.splice(0)) el.style.viewTransitionName = '';
  };
  name(onScreen(root));
  const transition = document.startViewTransition(async () => {
    change();
    await nextTick();
    release();
    name(onScreen(root));
  });
  running = transition;
  try {
    await transition.finished;
  } catch {
    // Skipped by the next change: the layout is already in place.
  } finally {
    release();
    if (running === transition) running = null;
  }
}
