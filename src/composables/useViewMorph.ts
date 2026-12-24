import { nextTick } from 'vue';

/** More named elements than this make the browser's snapshot slower than the change itself. */
const MAX_MOVING = 48;

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A feed's tile is `feed:<object>`, its table row `<object>::<group>`: both are the one object. */
const objectOf = (el: HTMLElement) => (el.dataset.selectKey ?? el.dataset.rowKey ?? '').replace(/^feed:/, '').replace(/::.*$/s, '');

function onScreen(root: ParentNode): Map<string, HTMLElement> {
  const found = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-select-key], [data-row-key]')) {
    if (found.size >= MAX_MOVING) break;
    const key = objectOf(el);
    const box = el.getBoundingClientRect();
    if (!key || found.has(key) || !box.width || box.bottom < 0 || box.top > window.innerHeight) continue;
    found.set(key, el);
  }
  return found;
}

let running: ViewTransition | null = null;
let runs = 0;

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
  const run = (runs += 1);
  const names = new Map<string, string>();
  const named = new Map<HTMLElement, string>();
  const name = (elements: Map<string, HTMLElement>) => {
    for (const [key, el] of elements) {
      if (!names.has(key)) names.set(key, `q-item-${run}-${names.size}`);
      const own = names.get(key)!;
      el.style.viewTransitionName = own;
      named.set(el, own);
    }
  };
  // The next run may already have given these elements names of its own.
  const release = () => {
    for (const [el, own] of named) if (el.style.viewTransitionName === own) el.style.viewTransitionName = '';
    named.clear();
  };
  name(onScreen(root));
  let failed: { error: unknown } | null = null;
  const transition = document.startViewTransition(async () => {
    try {
      change();
    } catch (error) {
      failed = { error };
      return;
    }
    await nextTick();
    release();
    name(onScreen(root));
  });
  running = transition;
  // A skipped transition rejects `ready`; the layout is in place all the same.
  transition.ready?.catch(() => undefined);
  await transition.finished.catch(() => undefined);
  release();
  if (running === transition) running = null;
  if (failed) throw (failed as { error: unknown }).error;
}
