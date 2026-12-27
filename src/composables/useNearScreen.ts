import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

const MARGIN = '800px';
const waiting = new WeakMap<Element, () => void>();
let shared: IntersectionObserver | null = null;

/** One observer for every tile of the page: a Space can show thousands. */
function observer(): IntersectionObserver {
  // `scrollMargin` widens scrolling containers the way `rootMargin` widens the window.
  const options: IntersectionObserverInit & { scrollMargin?: string } = { rootMargin: MARGIN, scrollMargin: MARGIN };
  shared ??= new IntersectionObserver((entries, self) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      self.unobserve(entry.target);
      waiting.get(entry.target)?.();
      waiting.delete(entry.target);
    }
  }, options);
  return shared;
}

/** Turns true once `el` comes near the screen and stays so. True from the start when not `lazy`. */
export function useNearScreen(el: Ref<HTMLElement | null>, lazy: boolean): Ref<boolean> {
  const near = ref(!lazy || typeof IntersectionObserver === 'undefined');
  if (near.value) return near;
  let target: HTMLElement | null = null;
  onMounted(() => {
    target = el.value;
    if (!target) {
      near.value = true;
      return;
    }
    waiting.set(target, () => { near.value = true; });
    observer().observe(target);
  });
  onBeforeUnmount(() => {
    if (!target) return;
    shared?.unobserve(target);
    waiting.delete(target);
  });
  return near;
}
