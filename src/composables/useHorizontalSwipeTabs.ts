import { computed, getCurrentScope, onScopeDispose, ref, unref, watch, type ComputedRef, type Ref } from 'vue';
import { matchesMedia } from './layoutMedia';

export type HorizontalSwipePhase = 'idle' | 'dragging' | 'settling';

export interface HorizontalSwipeTabsOptions {
  /** Viewport element that clips the track and receives touch gestures. */
  viewportEl: Ref<HTMLElement | null>;
  /** Optional track element updated directly via style.transform during drag (zero re-render tracking). */
  trackEl?: Ref<HTMLElement | null>;
  /** Optional segmented-control thumb element synced 1:1 with horizontal drag progress. */
  thumbEl?: Ref<HTMLElement | null>;
  /** Active tab index (0-based). */
  activeIndex: Ref<number>;
  /** Total number of tabs (defaults to 2). */
  tabCount?: number;
  /** Whether horizontal swipe paging is active (e.g. mobile viewport < 760px). */
  enabled: Ref<boolean> | (() => boolean);
  /** Automatically bind touch listeners to viewportEl (defaults to true). */
  autoBind?: boolean;
  /** Optional callback fired when activeIndex changes via swipe or selectTab. */
  onChange?: (index: number) => void;
}

export interface HorizontalSwipeTabsResult {
  phase: Ref<HorizontalSwipePhase>;
  isDragging: ComputedRef<boolean>;
  dragOffsetPx: Ref<number>;
  trackStyle: ComputedRef<Record<string, string>>;
  thumbStyle: ComputedRef<Record<string, string>>;
  selectTab: (index: number) => void;
  onTouchStart: (event: TouchEvent) => void;
  onTouchMove: (event: TouchEvent) => void;
  onTouchEnd: (event: TouchEvent) => void;
  onTouchCancel: () => void;
  reset: () => void;
}

const AXIS_LOCK_DISTANCE_PX = 8;
const AXIS_LOCK_RATIO = 1.2;
const RUBBER_BAND_FACTOR = 0.25;
const SNAP_DISTANCE_RATIO = 0.22;
const SNAP_VELOCITY_PX_PER_MS = 0.35;
const SETTLE_DURATION_MS = 220;
const SETTLE_EASING = 'cubic-bezier(0.23, 1, 0.32, 1)';
const VELOCITY_WINDOW_MS = 100;
const STALE_RELEASE_MS = 80;
const IGNORED_TARGET_SELECTOR = 'input, select, textarea, [role="switch"], [data-swipe-ignore]';

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function isReducedMotion(): boolean {
  return matchesMedia('(prefers-reduced-motion: reduce)');
}

function emitSelectionHaptic(): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent('qspace:haptic', { detail: { kind: 'selection' } }));
}

function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(IGNORED_TARGET_SELECTOR)) return true;
  const label = target.closest('label');
  if (label && label.querySelector('[role="switch"]')) return true;
  return false;
}

function readLiveTranslateX(el: HTMLElement | null): number | null {
  if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
  const raw = window.getComputedStyle(el).transform;
  if (!raw || raw === 'none') return null;
  const match2d = /^matrix\(([^)]+)\)$/.exec(raw);
  if (match2d) {
    const parts = match2d[1]!.split(',').map((s) => Number.parseFloat(s.trim()));
    return Number.isFinite(parts[4]) ? parts[4]! : null;
  }
  const match3d = /^matrix3d\(([^)]+)\)$/.exec(raw);
  if (match3d) {
    const parts = match3d[1]!.split(',').map((s) => Number.parseFloat(s.trim()));
    return Number.isFinite(parts[12]) ? parts[12]! : null;
  }
  return null;
}

/**
 * Reusable 1:1 finger-tracking horizontal swipe pager for mobile segmented tabs.
 * Locks horizontal vs vertical axis after 8px so vertical scroll never fights horizontal swipe.
 */
export function useHorizontalSwipeTabs(options: HorizontalSwipeTabsOptions): HorizontalSwipeTabsResult {
  const tabCount = Math.max(2, options.tabCount ?? 2);
  const autoBind = options.autoBind ?? true;

  const phase = ref<HorizontalSwipePhase>('idle');
  const dragOffsetPx = ref(0);
  const isDragging = computed(() => phase.value === 'dragging');

  let tracking = false;
  let decided = false;
  let startX = 0;
  let startY = 0;
  let interruptOffsetPx = 0;
  let rawDeltaX = 0;
  let touchId: number | null = null;
  let cachedWidth = 0;
  let samples: Array<{ x: number; t: number }> = [];
  let settleTimer: ReturnType<typeof setTimeout> | null = null;

  function isEnabled(): boolean {
    return typeof options.enabled === 'function' ? options.enabled() : Boolean(unref(options.enabled));
  }

  function clampIndex(index: number): number {
    return Math.max(0, Math.min(tabCount - 1, Math.round(index)));
  }

  function measureViewportWidth(): number {
    const vp = options.viewportEl.value;
    const width = vp?.getBoundingClientRect?.().width || vp?.clientWidth || 360;
    return width > 0 ? width : 360;
  }

  function clearSettleTimer(): void {
    if (settleTimer !== null) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
  }

  function findTouch(list: TouchList): Touch | null {
    if (touchId === null) return list[0] ?? null;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item && item.identifier === touchId) return item;
    }
    return null;
  }

  function recordSample(x: number, t: number): void {
    samples.push({ x, t });
    const cutoff = t - VELOCITY_WINDOW_MS;
    while (samples.length > 2 && samples[0]!.t < cutoff) {
      samples.shift();
    }
  }

  function computeVelocityX(endTs: number): number {
    if (samples.length < 2) return 0;
    const last = samples[samples.length - 1]!;
    if (endTs - last.t > STALE_RELEASE_MS) return 0;
    const cutoff = last.t - VELOCITY_WINDOW_MS;
    let first = samples[0]!;
    for (let i = 0; i < samples.length - 1; i++) {
      if (samples[i]!.t >= cutoff) {
        first = samples[i]!;
        break;
      }
    }
    const dt = last.t - first.t;
    if (dt < 4) return 0;
    return (last.x - first.x) / dt;
  }

  function applyRubberBand(dx: number, width: number): number {
    const idx = clampIndex(options.activeIndex.value);
    const minDx = -(tabCount - 1 - idx) * width;
    const maxDx = idx * width;
    if (dx > maxDx) {
      return maxDx + (dx - maxDx) * RUBBER_BAND_FACTOR;
    }
    if (dx < minDx) {
      return minDx + (dx - minDx) * RUBBER_BAND_FACTOR;
    }
    return dx;
  }

  function writeDirectDragStyles(appliedDx: number, width: number): void {
    const idx = clampIndex(options.activeIndex.value);
    const track = options.trackEl?.value ?? null;
    if (track) {
      const trackX = Math.round((-idx * width + appliedDx) * 100) / 100;
      track.style.transition = 'none';
      track.style.transform = `translate3d(${trackX}px, 0, 0)`;
      track.style.willChange = 'transform';
    }
    const thumb = options.thumbEl?.value ?? null;
    if (thumb && width > 0) {
      const progress = idx - appliedDx / width;
      const thumbPct = Math.round(progress * 10000) / 100;
      thumb.style.transition = 'none';
      thumb.style.transform = `translate3d(${thumbPct}%, 0, 0)`;
      thumb.style.willChange = 'transform';
    }
  }

  function writeDirectSettledStyles(index: number, animate: boolean): void {
    const trackPct = -(index * (100 / tabCount));
    const thumbPct = index * 100;
    const transition = animate ? `transform ${SETTLE_DURATION_MS}ms ${SETTLE_EASING}` : 'none';
    const track = options.trackEl?.value ?? null;
    if (track) {
      track.style.transition = transition;
      track.style.transform = `translate3d(${trackPct}%, 0, 0)`;
      track.style.willChange = animate ? 'transform' : '';
    }
    const thumb = options.thumbEl?.value ?? null;
    if (thumb) {
      thumb.style.transition = transition;
      thumb.style.transform = `translate3d(${thumbPct}%, 0, 0)`;
      thumb.style.willChange = animate ? 'transform' : '';
    }
  }

  function clearDirectStyles(): void {
    const track = options.trackEl?.value ?? null;
    if (track) {
      track.style.transition = '';
      track.style.transform = '';
      track.style.willChange = '';
    }
    const thumb = options.thumbEl?.value ?? null;
    if (thumb) {
      thumb.style.transition = '';
      thumb.style.transform = '';
      thumb.style.willChange = '';
    }
  }

  function settleTo(targetIndex: number, emitHaptic: boolean): void {
    clearSettleTimer();
    const clamped = clampIndex(targetIndex);
    const changed = clamped !== options.activeIndex.value;
    tracking = false;
    decided = false;
    touchId = null;
    interruptOffsetPx = 0;
    rawDeltaX = 0;
    samples = [];
    dragOffsetPx.value = 0;

    if (changed) {
      options.activeIndex.value = clamped;
      options.onChange?.(clamped);
      if (emitHaptic) emitSelectionHaptic();
    }

    if (!isEnabled()) {
      phase.value = 'idle';
      clearDirectStyles();
      return;
    }

    if (isReducedMotion()) {
      phase.value = 'idle';
      writeDirectSettledStyles(clamped, false);
      return;
    }

    phase.value = 'settling';
    writeDirectSettledStyles(clamped, true);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (phase.value === 'settling') {
        phase.value = 'idle';
        writeDirectSettledStyles(clampIndex(options.activeIndex.value), false);
      }
    }, SETTLE_DURATION_MS);
  }

  function selectTab(index: number): void {
    const clamped = clampIndex(index);
    if (clamped === options.activeIndex.value && phase.value === 'idle') return;
    settleTo(clamped, true);
  }

  function reset(): void {
    clearSettleTimer();
    tracking = false;
    decided = false;
    touchId = null;
    interruptOffsetPx = 0;
    rawDeltaX = 0;
    samples = [];
    dragOffsetPx.value = 0;
    phase.value = 'idle';
    if (!isEnabled()) {
      clearDirectStyles();
    }
  }

  function onTouchStart(event: TouchEvent): void {
    if (!isEnabled()) return;
    if (event.touches.length !== 1) {
      if (phase.value === 'dragging') settleTo(options.activeIndex.value, false);
      tracking = false;
      return;
    }
    if (shouldIgnoreSwipeTarget(event.target)) return;

    const touch = event.touches[0];
    if (!touch) return;

    cachedWidth = measureViewportWidth();
    interruptOffsetPx = 0;

    if (phase.value === 'settling') {
      clearSettleTimer();
      const liveTx = readLiveTranslateX(options.trackEl?.value ?? null);
      if (liveTx !== null) {
        const expectedTx = -clampIndex(options.activeIndex.value) * cachedWidth;
        interruptOffsetPx = liveTx - expectedTx;
      }
    }

    tracking = true;
    decided = false;
    startX = touch.clientX;
    startY = touch.clientY;
    rawDeltaX = interruptOffsetPx;
    touchId = touch.identifier;
    samples = [{ x: touch.clientX, t: nowMs() }];
  }

  function onTouchMove(event: TouchEvent): void {
    if (!tracking || !isEnabled()) return;
    if (event.touches.length > 1) {
      if (phase.value === 'dragging') settleTo(options.activeIndex.value, false);
      tracking = false;
      return;
    }

    const touch = findTouch(event.touches);
    if (!touch) return;

    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;

    if (!decided) {
      if (Math.hypot(dx, dy) < AXIS_LOCK_DISTANCE_PX) return;
      if (Math.abs(dx) > Math.abs(dy) * AXIS_LOCK_RATIO) {
        decided = true;
        phase.value = 'dragging';
      } else {
        // Yield completely to native vertical scroll
        tracking = false;
        decided = true;
        if (interruptOffsetPx !== 0) {
          settleTo(options.activeIndex.value, false);
        }
        return;
      }
    }

    if (phase.value !== 'dragging') return;
    if (event.cancelable) event.preventDefault();

    const ts = nowMs();
    recordSample(touch.clientX, ts);

    const width = cachedWidth || measureViewportWidth();
    rawDeltaX = dx + interruptOffsetPx;
    const appliedDx = applyRubberBand(rawDeltaX, width);
    dragOffsetPx.value = appliedDx;
    writeDirectDragStyles(appliedDx, width);
  }

  function onTouchEnd(event: TouchEvent): void {
    if (!tracking) return;
    if (event.touches.length > 0 && findTouch(event.touches)) return;

    if (phase.value !== 'dragging') {
      tracking = false;
      decided = false;
      touchId = null;
      samples = [];
      if (interruptOffsetPx !== 0) {
        settleTo(options.activeIndex.value, false);
      }
      return;
    }

    const endTouch = findTouch(event.changedTouches);
    const endTs = nowMs();
    const width = cachedWidth || measureViewportWidth();
    if (endTouch) {
      rawDeltaX = endTouch.clientX - startX + interruptOffsetPx;
      recordSample(endTouch.clientX, endTs);
    }

    const vx = computeVelocityX(endTs);
    const idx = clampIndex(options.activeIndex.value);
    const distanceThreshold = width * SNAP_DISTANCE_RATIO;
    let nextIndex = idx;

    if (rawDeltaX < 0 && idx < tabCount - 1) {
      if (vx < -SNAP_VELOCITY_PX_PER_MS || (-rawDeltaX > distanceThreshold && vx <= SNAP_VELOCITY_PX_PER_MS)) {
        nextIndex = idx + 1;
      }
    } else if (rawDeltaX > 0 && idx > 0) {
      if (vx > SNAP_VELOCITY_PX_PER_MS || (rawDeltaX > distanceThreshold && vx >= -SNAP_VELOCITY_PX_PER_MS)) {
        nextIndex = idx - 1;
      }
    }

    settleTo(nextIndex, nextIndex !== idx);
  }

  function onTouchCancel(): void {
    if (!tracking && phase.value !== 'dragging') return;
    settleTo(options.activeIndex.value, false);
  }

  const trackStyle = computed<Record<string, string>>((): Record<string, string> => {
    if (!isEnabled()) return {};
    const idx = clampIndex(options.activeIndex.value);
    if (phase.value === 'dragging') {
      const width = cachedWidth || measureViewportWidth();
      const trackX = Math.round((-idx * width + dragOffsetPx.value) * 100) / 100;
      return {
        transform: `translate3d(${trackX}px, 0, 0)`,
        transition: 'none',
        willChange: 'transform',
      };
    }
    const pct = -(idx * (100 / tabCount));
    if (phase.value === 'settling' && !isReducedMotion()) {
      return {
        transform: `translate3d(${pct}%, 0, 0)`,
        transition: `transform ${SETTLE_DURATION_MS}ms ${SETTLE_EASING}`,
        willChange: 'transform',
      };
    }
    return {
      transform: `translate3d(${pct}%, 0, 0)`,
      transition: 'none',
    };
  });

  const thumbStyle = computed<Record<string, string>>((): Record<string, string> => {
    if (!isEnabled()) return {};
    const idx = clampIndex(options.activeIndex.value);
    if (phase.value === 'dragging') {
      const width = cachedWidth || measureViewportWidth();
      const progress = width > 0 ? idx - dragOffsetPx.value / width : idx;
      const pct = Math.round(progress * 10000) / 100;
      return {
        transform: `translate3d(${pct}%, 0, 0)`,
        transition: 'none',
        willChange: 'transform',
      };
    }
    const pct = idx * 100;
    if (phase.value === 'settling' && !isReducedMotion()) {
      return {
        transform: `translate3d(${pct}%, 0, 0)`,
        transition: `transform ${SETTLE_DURATION_MS}ms ${SETTLE_EASING}`,
        willChange: 'transform',
      };
    }
    return {
      transform: `translate3d(${pct}%, 0, 0)`,
      transition: 'none',
    };
  });

  let boundEl: HTMLElement | null = null;
  function unbind(el: HTMLElement | null): void {
    if (!el) return;
    el.removeEventListener('touchstart', onTouchStart);
    el.removeEventListener('touchmove', onTouchMove);
    el.removeEventListener('touchend', onTouchEnd);
    el.removeEventListener('touchcancel', onTouchCancel);
  }

  function bind(el: HTMLElement | null): void {
    if (boundEl === el) return;
    unbind(boundEl);
    boundEl = el;
    if (!el) return;
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });
  }

  if (autoBind) {
    watch(
      () => options.viewportEl.value,
      (el) => {
        bind(el);
      },
      { immediate: true },
    );
  }

  watch(
    () => [isEnabled(), options.trackEl?.value ?? null, options.thumbEl?.value ?? null] as const,
    ([active]) => {
      if (!active) {
        reset();
        clearDirectStyles();
        return;
      }
      if (phase.value === 'idle') {
        writeDirectSettledStyles(clampIndex(options.activeIndex.value), false);
      }
    },
    { immediate: true },
  );

  watch(
    () => options.activeIndex.value,
    (next) => {
      if (!isEnabled()) return;
      if (phase.value === 'idle') {
        writeDirectSettledStyles(clampIndex(next), false);
      }
    },
  );

  if (getCurrentScope()) {
    onScopeDispose(() => {
      unbind(boundEl);
      boundEl = null;
      reset();
    });
  }

  return {
    phase,
    isDragging,
    dragOffsetPx,
    trackStyle,
    thumbStyle,
    selectTab,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    reset,
  };
}
