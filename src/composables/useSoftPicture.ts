import { onBeforeUnmount, readonly, ref, watch, type Ref } from 'vue';

/** Below this many picture pixels per screen pixel the picture is visibly soft. */
export const SOFT_BELOW = 0.6;

/** Picture pixels per screen pixel of a picture drawn with `object-fit: cover` or `contain`. */
export function pictureDensity(
  natural: { width: number; height: number },
  box: { width: number; height: number },
  fit: string,
  pixelRatio: number,
): number {
  if (!natural.width || !natural.height || !box.width || !box.height) return Infinity;
  const kx = box.width / natural.width;
  const ky = box.height / natural.height;
  return 1 / ((fit === 'cover' ? Math.max(kx, ky) : Math.min(kx, ky)) * (pixelRatio || 1));
}

/** One observer for the pictures of all tiles. */
const checks = new WeakMap<Element, () => void>();
let observer: ResizeObserver | null = null;
const sizes = () => (observer ??= typeof ResizeObserver === 'function'
  ? new ResizeObserver((entries) => { for (const { target } of entries) checks.get(target)?.(); })
  : null);

/**
 * Tells when a picture has too few pixels for the size it is shown at: after it has loaded (call
 * `check`) and whenever its tile grows. Stays true, so a tile that shrinks back keeps its picture.
 */
export function useSoftPicture(
  img: Ref<HTMLImageElement | null>,
  fitOverride?: () => string | undefined,
): { soft: Readonly<Ref<boolean>>; check: () => void } {
  const soft = ref(false);
  function check(): void {
    const el = img.value;
    if (!el || soft.value || !el.naturalWidth) return;
    // The layout size: a tile on its way to a new place is scaled, not resized.
    const box = { width: el.offsetWidth, height: el.offsetHeight };
    const natural = { width: el.naturalWidth, height: el.naturalHeight };
    const fit = getComputedStyle(el).objectFit || fitOverride?.() || '';
    if (pictureDensity(natural, box, fit, window.devicePixelRatio) < SOFT_BELOW) soft.value = true;
  }
  watch(img, (el, previous) => {
    if (previous) sizes()?.unobserve(previous);
    if (!el) return;
    checks.set(el, check);
    sizes()?.observe(el);
  }, { flush: 'post', immediate: true });
  onBeforeUnmount(() => { if (img.value) sizes()?.unobserve(img.value); });
  return { soft: readonly(soft), check };
}
