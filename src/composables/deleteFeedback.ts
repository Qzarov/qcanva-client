import { captureCrumple, STACK_MS } from './paperCrumple';
import { playPaperSound, preparePaperSound } from './paperSound';

function visibleCard(key?: string): Element | undefined {
  if (!key) return;
  const selectors = [`[data-select-key="${CSS.escape(key)}"]`];
  if (key.startsWith('drive-file:')) {
    const id = CSS.escape(key.slice('drive-file:'.length));
    selectors.push(`[data-file-id="${id}"]`, `[data-folder-file="${id}"]`);
  }
  // Yandex uses a shared key in the grid and distinct folder keys in the table.
  if (/^yandex(?:-folder|-file)?:/.test(key)) {
    const path = CSS.escape(key.slice(key.indexOf(':') + 1));
    selectors.push(`[data-select-key="yandex:${path}"]`, `[data-select-key="yandex-folder:${path}"]`);
  }
  for (const node of document.querySelectorAll(selectors.join(','))) {
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth) continue;
    const style = getComputedStyle(node);
    if (style.visibility !== 'hidden' && style.opacity !== '0') return node;
  }
}

// Capture the target before the request can remove it from the grid.
// The caller invokes the returned callback only on successful deletion.
export function prepareDeleteFeedback(keys?: string | readonly string[]): (successful?: readonly string[]) => void {
  if (import.meta.env.VITE_QSPACE_DELETE_FEEDBACK_ENABLED !== '1' || typeof window === 'undefined') return () => {};
  const targets = new Map<string, Element>();
  let animate: ReturnType<typeof captureCrumple> | undefined;
  try {
    for (const key of new Set(typeof keys === 'string' ? [keys] : keys)) {
      const card = visibleCard(key);
      if (card) targets.set(key, card);
    }
    const cards = [...new Set(targets.values())];
    if (cards.length) animate = captureCrumple(cards.length === 1 ? cards[0]! : cards);
  } catch { /* Optional animation must never block deletion. */ }
  try { preparePaperSound(); } catch { /* Audio is optional. */ }
  return (successful) => {
    if (successful?.length === 0) return;
    const removed = successful ? new Set(successful) : undefined;
    const cards = [...new Set([...targets].filter(([key]) => !removed || removed.has(key)).map(([, card]) => card))];
    const sound = () => {
      try { playPaperSound(); } catch { /* Browser audio policy. */ }
    };
    try {
      if (cards.length && animate) {
        animate(cards);
        if (cards.length > 1 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          window.setTimeout(sound, STACK_MS);
          return;
        }
      }
    } catch { /* Animation is optional. */ }
    sound();
  };
}
