/** The element a feed scrolls in: the nearest scrolling ancestor, or the page itself. */
export function findFeedScroller(from: HTMLElement): HTMLElement {
  for (let el = from.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) return el;
  }
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
}
