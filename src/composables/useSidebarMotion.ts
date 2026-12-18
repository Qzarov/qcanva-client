import './sidebar-motion.css';

function rowKey(row: Element) {
  const treeKey = row.getAttribute('data-tree-key');
  if (treeKey) return treeKey;
  const attr = Array.from(row.attributes).find(a => a.name.startsWith('data-gallery-') || a.name.startsWith('data-gs-show-more-'));
  return attr ? attr.name + ':' + attr.value : row;
}

export function useSidebarMotion() {
  const sidebarMotion = import.meta.env.VITE_QSPACE_SIDEBAR_MOTION_ENABLED === '1';
  // Vue can replace the leaving element on rapid re-entry. Retain progress by
  // logical row, so reversing a toggle doesn't restart from a collapsed row.
  const animations = new Map<string | Element, { animation: Animation; from: number; to: number }>();

  function play(row: Element, entering: boolean, done: () => void) {
    if (!sidebarMotion || !row.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      done();
      return;
    }
    const key = rowKey(row);
    const previous = animations.get(key);
    const elapsed = previous?.animation.effect?.getComputedTiming().progress ?? 1;
    const from = previous ? previous.from + (previous.to - previous.from) * elapsed : entering ? 0 : 1;
    const to = entering ? 1 : 0;
    previous?.animation.cancel();

    // Collapse the row and the 1px tree gap without scaling its text or icons.
    const slot = row.getBoundingClientRect().height + 1;
    const frame = (amount: number) => ({
      opacity: amount,
      marginBottom: -(1 - amount) * slot + 'px',
      clipPath: 'inset(0 0 ' + (1 - amount) * 100 + '% 0)',
    });
    row.toggleAttribute('inert', !entering);
    const animation = row.animate([frame(from), frame(to)], {
      duration: 200 * Math.abs(to - from), easing: 'cubic-bezier(.2,.7,.25,1)',
    });
    animations.set(key, { animation, from, to });
    animation.onfinish = () => {
      if (animations.get(key)?.animation === animation) animations.delete(key);
      done();
    };
  }

  const rowMotion = {
    css: false,
    onEnter: (row: Element, done: () => void) => play(row, true, done),
    onLeave: (row: Element, done: () => void) => play(row, false, done),
  };
  return { sidebarMotion, rowMotion };
}
