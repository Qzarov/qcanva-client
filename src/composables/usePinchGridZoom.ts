import { getCurrentScope, onScopeDispose, readonly, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';

export const PINCH_STEP_IN_RATIO = 1.22;
export const PINCH_STEP_OUT_RATIO = 0.82;
export const PINCH_MIN_START_DISTANCE = 8;
export const PINCH_DEFAULT_COOLDOWN_MS = 350;

export type QSpaceHapticKind = 'tick' | 'selection' | 'longPress' | 'confirm' | 'reject';

/**
 * Decoupled haptic event emitter consumed by the native shell listener (`qspace:haptic`),
 * with a safe no-op fallback in non-browser/SSR environments.
 */
export function emitQSpaceHaptic(kind: QSpaceHapticKind): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('qspace:haptic', { detail: { kind } }));
  } catch {
    // Ignore dispatch errors in restricted environments.
  }
}

const IGNORED_TARGET_SELECTOR =
  '.dashboard-modal-backdrop, .ui-modal-backdrop, .drive-properties-backdrop, .explorer-ctx-menu, .explorer-ctx-backdrop, [data-explorer-context-menu], .dp-ctx-menu, .pv, [data-photo-viewer], .photo-viewer, input, textarea, select, [contenteditable="true"]';

export interface PinchScalePayload {
  ratio: number;
  log2Ratio: number;
  distance: number;
  startDistance: number;
}

export interface UsePinchGridZoomOptions {
  /** Whether pinch handling is currently active (e.g. grid mode only). Defaults to `true`. */
  enabled?: MaybeRefOrGetter<boolean>;
  /** Spread ratio threshold that triggers a zoom-in step (`+1`). Defaults to `1.22`. */
  stepInRatio?: number;
  /** Pinch ratio threshold that triggers a zoom-out step (`-1`). Defaults to `0.82`. */
  stepOutRatio?: number;
  /** Called once when a valid 2-finger gesture begins. */
  onPinchStart?: () => void;
  /**
   * Continuous mode callback (rAF-throttled): called with current `distance / startDistance` ratio.
   * Ideal for smooth gallery `photoTileH` scaling.
   */
  onScale?: (payload: PinchScalePayload) => void;
  /**
   * Discrete step callback: `+1` when fingers spread apart (`ratio >= stepInRatio`, larger tiles / fewer columns),
   * `-1` when fingers pinch together (`ratio <= stepOutRatio`, smaller tiles / more columns).
   * Automatically re-anchors `startDistance` after each step so one continuous gesture can step across levels.
   */
  onStep?: (direction: 1 | -1, center: { x: number; y: number }) => void;
  /** Called when the 2-finger gesture ends or cancels. */
  onPinchEnd?: () => void;
}

export interface PinchTouchLike {
  clientX: number;
  clientY: number;
}

export function getTouchDistance(touches: ArrayLike<PinchTouchLike>): number {
  if (!touches || touches.length < 2) return 0;
  const a = touches[0];
  const b = touches[1];
  if (!a || !b) return 0;
  return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}

function isIgnoredTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).closest !== 'function') return false;
  return Boolean((target as HTMLElement).closest(IGNORED_TARGET_SELECTOR));
}

export function estimateColumnsForTileHeight(
  tileH: number,
  containerWidth: number,
  gap: number,
  maxCols: number,
): number {
  const effectiveW = containerWidth > 0 ? containerWidth : 360;
  return Math.min(
    Math.max(1, maxCols),
    Math.max(1, Math.floor((effectiveW + gap) / (Math.max(1, tileH) + gap) + 1e-6)),
  );
}

export function tileHeightForColumns(
  cols: number,
  containerWidth: number,
  gap: number,
  minH: number,
  maxH: number,
): number {
  const effectiveW = containerWidth > 0 ? containerWidth : 360;
  const safeCols = Math.max(1, Math.round(cols));
  const raw = Math.floor((effectiveW - gap * (safeCols - 1)) / safeCols);
  return Math.max(minH, Math.min(maxH, raw));
}

export function usePinchGridZoom(
  targetRef: Ref<HTMLElement | null>,
  options: UsePinchGridZoomOptions,
) {
  const isPinching = ref(false);
  const lastPinchEndAt = ref(0);

  const stepInRatio = options.stepInRatio ?? PINCH_STEP_IN_RATIO;
  const stepOutRatio = options.stepOutRatio ?? PINCH_STEP_OUT_RATIO;
  const stepInLog = Math.max(0.05, Math.log2(stepInRatio));
  const stepOutLog = Math.max(0.05, Math.abs(Math.log2(stepOutRatio)));

  let startDist = 0;
  let emittedLog = 0;
  let gestureActive = false;
  let awaitingAllLifted = false;
  let rafId: number | null = null;
  let pendingScale: PinchScalePayload | null = null;

  const isEnabled = (): boolean => {
    if (options.enabled === undefined) return true;
    return Boolean(toValue(options.enabled));
  };

  const cancelScheduledScale = () => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
    pendingScale = null;
  };

  const flushScale = () => {
    rafId = null;
    const payload = pendingScale;
    pendingScale = null;
    if (payload && gestureActive) {
      options.onScale?.(payload);
    }
  };

  const scheduleScale = (payload: PinchScalePayload) => {
    pendingScale = payload;
    if (typeof requestAnimationFrame !== 'function') {
      flushScale();
      return;
    }
    if (rafId !== null) return;
    rafId = requestAnimationFrame(flushScale);
  };

  const endGesture = (remainingTouches = 0) => {
    const wasActive = gestureActive;
    if (pendingScale && gestureActive) {
      const payload = pendingScale;
      cancelScheduledScale();
      options.onScale?.(payload);
    } else {
      cancelScheduledScale();
    }
    gestureActive = false;
    startDist = 0;
    emittedLog = 0;
    awaitingAllLifted = remainingTouches > 0;
    if (wasActive || isPinching.value) {
      isPinching.value = false;
      lastPinchEndAt.value = Date.now();
      options.onPinchEnd?.();
    }
  };

  const beginGesture = (touches: TouchList) => {
    const dist = getTouchDistance(touches);
    gestureActive = true;
    awaitingAllLifted = false;
    isPinching.value = true;
    startDist = dist >= PINCH_MIN_START_DISTANCE ? dist : 0;
    emittedLog = 0;
    options.onPinchStart?.();
  };

  const onTouchStart = (event: TouchEvent) => {
    if (!isEnabled()) return;
    if (event.touches.length !== 2) return;
    if (isIgnoredTarget(event.target)) return;
    beginGesture(event.touches);
  };

  const onTouchMove = (event: TouchEvent) => {
    if (event.touches.length !== 2) {
      if (gestureActive || awaitingAllLifted) {
        // Keep pinch cooldown active while a remaining finger is still down.
        lastPinchEndAt.value = Date.now();
      }
      return;
    }
    if (!isEnabled()) {
      if (gestureActive) endGesture(event.touches.length);
      return;
    }
    if (!gestureActive) {
      if (isIgnoredTarget(event.target)) return;
      beginGesture(event.touches);
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const dist = getTouchDistance(event.touches);
    if (dist < PINCH_MIN_START_DISTANCE) return;

    if (startDist < PINCH_MIN_START_DISTANCE) {
      startDist = dist;
      emittedLog = 0;
      return;
    }

    const ratio = dist / startDist;
    const log2Ratio = Math.log2(ratio);

    if (options.onScale) {
      scheduleScale({
        ratio,
        log2Ratio,
        distance: dist,
        startDistance: startDist,
      });
    }

    if (options.onStep) {
      const [a, b] = [event.touches[0]!, event.touches[1]!];
      const center = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
      while (log2Ratio - emittedLog >= stepInLog) {
        emittedLog += stepInLog;
        options.onStep(1, center);
        emitQSpaceHaptic('tick');
      }
      while (emittedLog - log2Ratio >= stepOutLog) {
        emittedLog -= stepOutLog;
        options.onStep(-1, center);
        emitQSpaceHaptic('tick');
      }
    }
  };

  const onTouchEnd = (event: TouchEvent) => {
    if (gestureActive) {
      if (event.touches.length < 2) {
        endGesture(event.touches.length);
      }
      return;
    }
    if (awaitingAllLifted && event.touches.length === 0) {
      awaitingAllLifted = false;
      lastPinchEndAt.value = Date.now();
    }
  };

  const onTouchCancel = () => {
    if (gestureActive) {
      endGesture(0);
      return;
    }
    if (awaitingAllLifted) {
      awaitingAllLifted = false;
      lastPinchEndAt.value = Date.now();
    }
  };

  let boundEl: HTMLElement | null = null;

  const detach = () => {
    if (!boundEl) return;
    boundEl.removeEventListener('touchstart', onTouchStart);
    boundEl.removeEventListener('touchmove', onTouchMove);
    boundEl.removeEventListener('touchend', onTouchEnd);
    boundEl.removeEventListener('touchcancel', onTouchCancel);
    boundEl = null;
    if (gestureActive || awaitingAllLifted) {
      cancelScheduledScale();
      gestureActive = false;
      awaitingAllLifted = false;
      startDist = 0;
      emittedLog = 0;
      isPinching.value = false;
    }
  };

  const attach = (el: HTMLElement | null) => {
    if (boundEl === el) return;
    detach();
    if (!el) return;
    boundEl = el;
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });
  };

  const stopWatch = watch(targetRef, (el) => {
    attach(el);
  }, { immediate: true });

  if (getCurrentScope()) {
    onScopeDispose(() => {
      stopWatch();
      detach();
    });
  }

  const isRecentlyPinched = (cooldownMs = PINCH_DEFAULT_COOLDOWN_MS): boolean => {
    if (isPinching.value) return true;
    if (lastPinchEndAt.value === 0) return false;
    return Date.now() - lastPinchEndAt.value < cooldownMs;
  };

  return {
    isPinching: readonly(isPinching),
    lastPinchEndAt: readonly(lastPinchEndAt),
    isRecentlyPinched,
  };
}
