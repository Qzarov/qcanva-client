import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

export type HorizontalTabSwipeDirection = 'next' | 'prev';

export interface UseHorizontalTabSwipeOptions<T extends string = string> {
  /** Scroll/content container element ref to listen for horizontal touch swipes. */
  container: Ref<HTMLElement | null>;
  /** Ordered list of visible tab keys. */
  tabs: () => readonly T[];
  /** Currently active tab key. */
  activeTab: () => T;
  /** Called when a horizontal swipe commits a tab switch. */
  onSelect: (nextTab: T, direction: HorizontalTabSwipeDirection) => void;
  /** Optional guard to disable swipe detection (e.g. when a modal is open). */
  enabled?: () => boolean;
  /** Axis-lock threshold in px (default 10). */
  axisLockPx?: number;
  /** Minimum horizontal-to-vertical ratio to lock horizontal (default 1.4). */
  horizontalRatio?: number;
  /** Minimum horizontal travel in px to commit a slow drag (default 52). */
  distanceThresholdPx?: number;
  /** Minimum flick velocity in px/ms (default 0.45). */
  velocityThresholdPxPerMs?: number;
  /** Minimum horizontal travel in px required alongside flick velocity (default 28). */
  flickMinDistancePx?: number;
}

const DEFAULT_AXIS_LOCK_PX = 10;
const DEFAULT_HORIZONTAL_RATIO = 1.4;
const DEFAULT_DISTANCE_THRESHOLD_PX = 52;
const DEFAULT_VELOCITY_THRESHOLD = 0.45;
const DEFAULT_FLICK_MIN_DISTANCE_PX = 28;

function isInsideEditableSelection(target: HTMLElement): boolean {
  const editable = target.closest<HTMLElement>('input, textarea, [contenteditable="true"], [contenteditable=""]');
  if (!editable) return false;
  if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
    if (
      typeof editable.selectionStart === 'number'
      && typeof editable.selectionEnd === 'number'
      && editable.selectionStart !== editable.selectionEnd
    ) {
      return true;
    }
  }
  const selection = typeof window !== 'undefined' ? window.getSelection?.() : null;
  if (selection && selection.toString().length > 0) return true;
  return false;
}

function isInsideHorizontallyScrollable(target: HTMLElement, boundary: HTMLElement | null): boolean {
  let node: HTMLElement | null = target;
  while (node && node !== boundary) {
    if (node.scrollWidth > node.clientWidth + 4) {
      const ox =
        typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
          ? window.getComputedStyle(node).overflowX
          : '';
      if (ox === '' || ox === 'auto' || ox === 'scroll' || ox === 'overlay') {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

function shouldIgnoreTouchStart(target: EventTarget | null, boundary: HTMLElement | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('input[type="range"], [data-no-tab-swipe]')) return true;
  if (isInsideEditableSelection(target)) return true;
  if (isInsideHorizontallyScrollable(target, boundary)) return true;
  return false;
}

/**
 * Reusable touch horizontal swipe composable for tabbed views.
 * Locks axis after `axisLockPx` (10px default): vertical drags lock immediately
 * to native vertical scrolling and never trigger tab switching.
 */
export function useHorizontalTabSwipe<T extends string = string>(
  options: UseHorizontalTabSwipeOptions<T>,
) {
  const axisLockPx = options.axisLockPx ?? DEFAULT_AXIS_LOCK_PX;
  const horizontalRatio = options.horizontalRatio ?? DEFAULT_HORIZONTAL_RATIO;
  const distanceThresholdPx = options.distanceThresholdPx ?? DEFAULT_DISTANCE_THRESHOLD_PX;
  const velocityThreshold = options.velocityThresholdPxPerMs ?? DEFAULT_VELOCITY_THRESHOLD;
  const flickMinDistancePx = options.flickMinDistancePx ?? DEFAULT_FLICK_MIN_DISTANCE_PX;

  const isSwiping = ref(false);
  const swipeDirection = ref<HorizontalTabSwipeDirection>('next');

  let tracking = false;
  let axisLock: 'none' | 'horizontal' | 'vertical' = 'none';
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let startTime = 0;

  const reset = () => {
    tracking = false;
    axisLock = 'none';
    isSwiping.value = false;
  };

  const onTouchStart = (event: TouchEvent) => {
    reset();
    if (options.enabled && !options.enabled()) return;
    if (event.touches.length !== 1) return;
    if (shouldIgnoreTouchStart(event.target, options.container.value)) return;
    const touch = event.touches[0];
    if (!touch) return;
    tracking = true;
    startX = touch.clientX;
    startY = touch.clientY;
    lastX = touch.clientX;
    startTime = typeof event.timeStamp === 'number' && event.timeStamp > 0 ? event.timeStamp : Date.now();
  };

  const onTouchMove = (event: TouchEvent) => {
    if (!tracking) return;
    if (event.touches.length !== 1) {
      reset();
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    lastX = touch.clientX;

    if (axisLock === 'none') {
      if (absDx < axisLockPx && absDy < axisLockPx) return;
      if (absDy >= absDx) {
        axisLock = 'vertical';
        isSwiping.value = false;
        return;
      }
      if (absDx > horizontalRatio * absDy) {
        axisLock = 'horizontal';
        isSwiping.value = true;
      } else if (Math.hypot(dx, dy) >= axisLockPx * 1.8) {
        axisLock = 'vertical';
        isSwiping.value = false;
        return;
      }
    }

    if (axisLock === 'horizontal') {
      isSwiping.value = true;
    }
  };

  const onTouchEnd = (event: TouchEvent) => {
    if (!tracking) return;
    const wasHorizontal = axisLock === 'horizontal';
    const endTouch = event.changedTouches?.[0];
    const endX = endTouch ? endTouch.clientX : lastX;
    const dx = endX - startX;
    const absDx = Math.abs(dx);
    const endTime = typeof event.timeStamp === 'number' && event.timeStamp > 0 ? event.timeStamp : Date.now();
    const dt = Math.max(1, endTime - startTime);
    const velocity = absDx / dt;
    reset();

    if (!wasHorizontal) return;
    const passedDistance = absDx >= distanceThresholdPx;
    const passedFlick = velocity >= velocityThreshold && absDx >= flickMinDistancePx;
    if (!passedDistance && !passedFlick) return;

    const tabs = options.tabs();
    if (tabs.length < 2) return;
    const currentIdx = tabs.indexOf(options.activeTab());
    if (currentIdx < 0) return;

    // Swiping left (dx < 0) advances to next tab; swiping right (dx > 0) returns to previous tab.
    const direction: HorizontalTabSwipeDirection = dx < 0 ? 'next' : 'prev';
    const targetIdx = direction === 'next' ? currentIdx + 1 : currentIdx - 1;
    if (targetIdx < 0 || targetIdx >= tabs.length) return;

    swipeDirection.value = direction;
    options.onSelect(tabs[targetIdx]!, direction);
  };

  const onTouchCancel = () => {
    reset();
  };

  let boundEl: HTMLElement | null = null;
  const attach = (el: HTMLElement | null) => {
    if (boundEl === el) return;
    if (boundEl) {
      boundEl.removeEventListener('touchstart', onTouchStart);
      boundEl.removeEventListener('touchmove', onTouchMove);
      boundEl.removeEventListener('touchend', onTouchEnd);
      boundEl.removeEventListener('touchcancel', onTouchCancel);
    }
    boundEl = el;
    if (boundEl) {
      boundEl.addEventListener('touchstart', onTouchStart, { passive: true });
      boundEl.addEventListener('touchmove', onTouchMove, { passive: true });
      boundEl.addEventListener('touchend', onTouchEnd, { passive: true });
      boundEl.addEventListener('touchcancel', onTouchCancel, { passive: true });
    }
  };

  watch(options.container, (el) => {
    attach(el);
  }, { immediate: true });

  onMounted(() => {
    attach(options.container.value);
  });

  onBeforeUnmount(() => {
    attach(null);
    reset();
  });

  return {
    isSwiping,
    swipeDirection,
  };
}
