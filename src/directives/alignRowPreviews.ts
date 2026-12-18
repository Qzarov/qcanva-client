import type { ObjectDirective } from 'vue';

const cleanups = new WeakMap<HTMLElement, () => void>();

function alignRows(grid: HTMLElement) {
  const cards = Array.from(grid.querySelectorAll<HTMLElement>(':scope > .canvas-card'));
  const squareRows = new Set<number>();
  if (grid.offsetWidth && !grid.closest('.dashboard-list-view')) {
    // offsetTop ignores the hover transform. All cards share an offset parent.
    for (const card of cards) {
      if (card.matches('.folder-file-card.has-preview') && card.offsetWidth) {
        squareRows.add(card.offsetTop);
      }
    }
  }

  // Finish layout reads before applying any changes to the grid.
  const aligned = cards.filter(card =>
    squareRows.size && card.querySelector(':scope > .resource-thumb') &&
    card.offsetWidth && squareRows.has(card.offsetTop),
  );
  const targets = new Set(aligned);
  for (const card of cards) {
    card.toggleAttribute('data-align-row-preview', targets.has(card));
  }
}

export const vAlignRowPreviews: ObjectDirective<HTMLElement> = {
  mounted(grid) {
    if (import.meta.env.VITE_QSPACE_ALIGN_ROW_PREVIEWS_ENABLED !== '1') return;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        alignRows(grid);
      });
    };

    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    if (resize) resize.observe(grid);
    else window.addEventListener('resize', schedule);
    const changes = new MutationObserver(schedule);
    changes.observe(grid, { childList: true, subtree: true, attributeFilter: ['class', 'style'] });
    const shell = grid.closest('.dashboard-shell');
    if (shell) changes.observe(shell, { attributeFilter: ['class', 'data-mobile-tile-cols'] });
    schedule();

    cleanups.set(grid, () => {
      if (resize) resize.disconnect();
      else window.removeEventListener('resize', schedule);
      changes.disconnect();
      cancelAnimationFrame(frame);
    });
  },
  unmounted(grid) {
    cleanups.get(grid)?.();
    cleanups.delete(grid);
  },
};
