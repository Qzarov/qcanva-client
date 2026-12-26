import { computed, getCurrentScope, onScopeDispose, ref, unref, watch, type ComputedRef, type Ref } from 'vue';
import { matchesMedia } from './layoutMedia';

export type SheetHapticKind = 'tick' | 'selection' | 'longPress' | 'confirm';

export type SheetDragPhase = 'idle' | 'dragging' | 'snapping' | 'dismissing';

export interface SheetDragPhysicsOptions {
  /** Root element of the bottom sheet that translates vertically. */
  sheetEl: Ref<HTMLElement | null>;
  /** Optional explicit inner scroll container checked for `scrollTop <= 0`. */
  scrollEl?: Ref<HTMLElement | null>;
  /** Selector for grabber/header elements that always initiate drag. */
  handleSelector?: string;
  /** Whether drag-to-dismiss is currently enabled (e.g. mobile compact viewport). */
  enabled: Ref<boolean> | (() => boolean);
  /** Called to close the sheet once dismiss triggers (after slide-out animation unless reduced motion). */
  onClose: () => void;
  /** Automatically attach touch listeners to `sheetEl` (with `{ passive: false }` on `touchmove`). Defaults to true. */
  autoBind?: boolean;
}

export interface SheetDragPhysicsResult {
  offsetY: Ref<number>;
  backdropOpacity: Ref<number>;
  isDragging: ComputedRef<boolean>;
  isActive: ComputedRef<boolean>;
  hasDragged: Ref<boolean>;
  phase: Ref<SheetDragPhase>;
  sheetStyle: ComputedRef<Record<string, string>>;
  backdropStyle: ComputedRef<Record<string, string>>;
  onTouchStart: (event: TouchEvent) => void;
  onTouchMove: (event: TouchEvent) => void;
  onTouchEnd: (event: TouchEvent) => void;
  onTouchCancel: () => void;
  reset: () => void;
}

const DEFAULT_HANDLE_SELECTOR = '[data-sheet-handle], .ui-modal-grabber, .explorer-ctx-handle, .drive-properties-grabber, .drive-properties-header';
const LOCK_DISTANCE_PX = 6;
const UPWARD_DAMPING = 0.18;
const DISMISS_VELOCITY_PX_PER_MS = 0.55;
const DISMISS_MAX_DISTANCE_PX = 105;
const DISMISS_HEIGHT_RATIO = 0.28;
const DISMISS_DURATION_MS = 200;
const SNAP_BACK_DURATION_MS = 280;
const DISMISS_EASING = 'cubic-bezier(0.2, 0.9, 0.2, 1)';
const SNAP_BACK_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
const VELOCITY_WINDOW_MS = 100;
const STALE_RELEASE_MS = 80;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function emitSheetHaptic(kind: SheetHapticKind): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent('qspace:haptic', { detail: { kind } }));
}

function isReducedMotion(): boolean {
  return matchesMedia('(prefers-reduced-motion: reduce)');
}

function isInteractiveRangeOrTextControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-no-sheet-drag]')) return true;
  if (target instanceof HTMLInputElement && target.type === 'range') return true;
  return false;
}

function inspectScrollChain(
  target: EventTarget | null,
  sheet: HTMLElement | null,
  explicitScroll: HTMLElement | null,
): { scrolledDown: boolean; hasOverflow: boolean } {
  let scrolledDown = false;
  let hasOverflow = false;
  const seen = new Set<HTMLElement>();

  const check = (el: HTMLElement | null) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    if (el.scrollTop > 0) {
      scrolledDown = true;
    }
    if (el.scrollHeight > el.clientHeight + 1) {
      hasOverflow = true;
    }
  };

  if (explicitScroll) check(explicitScroll);

  let node: HTMLElement | null = target instanceof HTMLElement ? target : null;
  while (node) {
    check(node);
    if (node === sheet) break;
    node = node.parentElement;
  }
  if (sheet) check(sheet);

  return { scrolledDown, hasOverflow };
}

/**
 * Reusable 1:1 finger-tracking touch drag-to-dismiss composable for mobile bottom sheets.
 */
export function useSheetDragPhysics(options: SheetDragPhysicsOptions): SheetDragPhysicsResult {
  const handleSelector = options.handleSelector ?? DEFAULT_HANDLE_SELECTOR;
  const autoBind = options.autoBind ?? true;

  const phase = ref<SheetDragPhase>('idle');
  const offsetY = ref(0);
  const backdropOpacity = ref(1);
  const hasDragged = ref(false);

  const isDragging = computed(() => phase.value === 'dragging');
  const isActive = computed(() => phase.value !== 'idle');

  let tracking = false;
  let decided = false;
  let fromHandle = false;
  let targetHasOverflow = false;
  let startX = 0;
  let startY = 0;
  let touchId: number | null = null;
  let samples: Array<{ y: number; t: number }> = [];
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let settleTransitionEl: HTMLElement | null = null;
  let settleTransitionHandler: ((event: TransitionEvent) => void) | null = null;

  function isEnabled(): boolean {
    return typeof options.enabled === 'function' ? options.enabled() : Boolean(unref(options.enabled));
  }

  function clearSettleTimer(): void {
    if (settleTimer !== null) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (settleTransitionEl && settleTransitionHandler) {
      settleTransitionEl.removeEventListener('transitionend', settleTransitionHandler);
    }
    settleTransitionEl = null;
    settleTransitionHandler = null;
  }

  function reset(): void {
    clearSettleTimer();
    tracking = false;
    decided = false;
    fromHandle = false;
    targetHasOverflow = false;
    touchId = null;
    samples = [];
    phase.value = 'idle';
    offsetY.value = 0;
    backdropOpacity.value = 1;
    hasDragged.value = false;
  }

  function findTouch(list: TouchList): Touch | null {
    if (touchId === null) return list[0] ?? null;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item && item.identifier === touchId) return item;
    }
    return null;
  }

  function recordSample(y: number, t: number): void {
    samples.push({ y, t });
    const cutoff = t - VELOCITY_WINDOW_MS;
    while (samples.length > 2 && samples[0]!.t < cutoff) {
      samples.shift();
    }
  }

  function computeVelocityY(endTs: number): number {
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
    return (last.y - first.y) / dt;
  }

  function updateDragPosition(dy: number): void {
    const nextOffset = dy >= 0 ? dy : dy * UPWARD_DAMPING;
    offsetY.value = nextOffset;
    backdropOpacity.value = nextOffset > 0 ? 1 - Math.min(0.65, nextOffset / 280) : 1;
  }

  function springBack(): void {
    clearSettleTimer();
    tracking = false;
    decided = false;
    touchId = null;
    samples = [];

    if (offsetY.value === 0 && backdropOpacity.value === 1) {
      phase.value = 'idle';
      return;
    }

    if (isReducedMotion()) {
      offsetY.value = 0;
      backdropOpacity.value = 1;
      phase.value = 'idle';
      return;
    }

    phase.value = 'snapping';
    offsetY.value = 0;
    backdropOpacity.value = 1;

    const finishSnap = () => {
      clearSettleTimer();
      if (phase.value === 'snapping') {
        phase.value = 'idle';
      }
    };

    const sheet = options.sheetEl.value;
    if (sheet) {
      settleTransitionEl = sheet;
      settleTransitionHandler = (event: TransitionEvent) => {
        if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
        finishSnap();
      };
      sheet.addEventListener('transitionend', settleTransitionHandler);
    }

    settleTimer = setTimeout(finishSnap, SNAP_BACK_DURATION_MS);
  }

  function dismissSheet(sheetHeight: number): void {
    clearSettleTimer();
    tracking = false;
    decided = false;
    touchId = null;
    samples = [];

    emitSheetHaptic('tick');

    if (isReducedMotion()) {
      phase.value = 'idle';
      offsetY.value = 0;
      backdropOpacity.value = 1;
      options.onClose();
      return;
    }

    phase.value = 'dismissing';
    offsetY.value = Math.max(sheetHeight, 320);
    backdropOpacity.value = 0;
    settleTimer = setTimeout(() => {
      settleTimer = null;
      options.onClose();
    }, DISMISS_DURATION_MS);
  }

  function onTouchStart(event: TouchEvent): void {
    if (!isEnabled() || phase.value === 'dismissing') return;
    if (event.touches.length !== 1) {
      if (phase.value === 'dragging') springBack();
      tracking = false;
      return;
    }
    if (isInteractiveRangeOrTextControl(event.target)) return;

    const touch = event.touches[0];
    if (!touch) return;

    const sheet = options.sheetEl.value;
    const isHandle = event.target instanceof Element && Boolean(event.target.closest(handleSelector));
    const scrollInfo = inspectScrollChain(event.target, sheet, options.scrollEl?.value ?? null);

    if (!isHandle && scrollInfo.scrolledDown) {
      tracking = false;
      return;
    }

    clearSettleTimer();
    if (phase.value === 'snapping') {
      phase.value = 'idle';
    }
    tracking = true;
    decided = false;
    fromHandle = isHandle;
    targetHasOverflow = scrollInfo.hasOverflow;
    startX = touch.clientX;
    startY = touch.clientY;
    touchId = touch.identifier;
    samples = [{ y: touch.clientY, t: nowMs() }];
  }

  function onTouchMove(event: TouchEvent): void {
    if (!tracking || !isEnabled()) return;
    if (event.touches.length > 1) {
      if (phase.value === 'dragging') springBack();
      tracking = false;
      return;
    }

    const touch = findTouch(event.touches);
    if (!touch) return;

    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;

    if (!decided) {
      if (Math.hypot(dx, dy) < LOCK_DISTANCE_PX) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        tracking = false;
        decided = true;
        return;
      }
      if (dy < 0 && !fromHandle && targetHasOverflow) {
        // Yield upward drag inside a scrollable body so native scrolling works.
        tracking = false;
        decided = true;
        return;
      }
      if (dy > 0 && !fromHandle) {
        const scrollInfo = inspectScrollChain(event.target, options.sheetEl.value, options.scrollEl?.value ?? null);
        if (scrollInfo.scrolledDown) {
          tracking = false;
          decided = true;
          return;
        }
      }
      decided = true;
      hasDragged.value = true;
      phase.value = 'dragging';
    }

    if (phase.value !== 'dragging') return;
    if (event.cancelable) event.preventDefault();

    const ts = nowMs();
    recordSample(touch.clientY, ts);
    updateDragPosition(dy);
  }

  function onTouchEnd(event: TouchEvent): void {
    if (!tracking) return;
    if (event.touches.length > 0 && findTouch(event.touches)) return;

    if (phase.value !== 'dragging') {
      tracking = false;
      decided = false;
      touchId = null;
      samples = [];
      return;
    }

    const endTouch = findTouch(event.changedTouches);
    const endTs = nowMs();
    if (endTouch) {
      const dy = endTouch.clientY - startY;
      recordSample(endTouch.clientY, endTs);
      updateDragPosition(dy);
    }

    const sheet = options.sheetEl.value;
    const rectH = sheet?.getBoundingClientRect?.().height ?? 0;
    const sheetHeight = sheet?.offsetHeight || rectH || 360;
    const dismissDistance = Math.min(DISMISS_MAX_DISTANCE_PX, sheetHeight * DISMISS_HEIGHT_RATIO);
    const vy = computeVelocityY(endTs);

    if (offsetY.value > 0 && (vy > DISMISS_VELOCITY_PX_PER_MS || offsetY.value > dismissDistance)) {
      dismissSheet(sheetHeight);
    } else {
      springBack();
    }
  }

  function onTouchCancel(): void {
    if (!tracking && phase.value !== 'dragging') return;
    springBack();
  }

  const sheetStyle = computed<Record<string, string>>((): Record<string, string> => {
    if (phase.value === 'idle') {
      if (!isEnabled() || !hasDragged.value) return {};
      return {
        transform: 'translate3d(0, 0px, 0)',
        willChange: 'transform',
        backfaceVisibility: 'hidden',
      };
    }
    const y = Math.round(offsetY.value * 100) / 100;
    if (phase.value === 'dragging') {
      return {
        transform: `translate3d(0, ${y}px, 0)`,
        transition: 'none',
        willChange: 'transform',
        backfaceVisibility: 'hidden',
      };
    }
    if (phase.value === 'dismissing') {
      return {
        transform: `translate3d(0, ${y}px, 0)`,
        transition: `transform ${DISMISS_DURATION_MS}ms ${DISMISS_EASING}`,
        willChange: 'transform',
        backfaceVisibility: 'hidden',
      };
    }
    return {
      transform: 'translate3d(0, 0px, 0)',
      transition: `transform ${SNAP_BACK_DURATION_MS}ms ${SNAP_BACK_EASING}`,
      willChange: 'transform',
      backfaceVisibility: 'hidden',
    };
  });

  const backdropStyle = computed<Record<string, string>>((): Record<string, string> => {
    if (phase.value === 'idle') return {};
    const alpha = Math.max(0, Math.min(1, Math.round(backdropOpacity.value * 1000) / 1000));
    if (phase.value === 'dragging') {
      return {
        opacity: String(alpha),
        transition: 'none',
      };
    }
    if (phase.value === 'dismissing') {
      return {
        opacity: '0',
        transition: `opacity ${DISMISS_DURATION_MS}ms ${DISMISS_EASING}`,
      };
    }
    return {
      opacity: '1',
      transition: `opacity ${SNAP_BACK_DURATION_MS}ms ${SNAP_BACK_EASING}`,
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
      () => options.sheetEl.value,
      (el) => {
        bind(el);
      },
      { immediate: true },
    );
  }

  watch(
    () => isEnabled(),
    (active) => {
      if (!active && phase.value !== 'idle') {
        reset();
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
    offsetY,
    backdropOpacity,
    isDragging,
    isActive,
    hasDragged,
    phase,
    sheetStyle,
    backdropStyle,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    reset,
  };
}
