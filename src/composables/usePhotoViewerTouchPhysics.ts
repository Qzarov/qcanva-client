import { computed, getCurrentScope, onScopeDispose, ref, watch, type ComputedRef, type Ref } from 'vue';
import { matchesMedia } from './layoutMedia';

export type ViewerHapticKind = 'tick' | 'selection' | 'longPress' | 'confirm';

export type PhotoViewerTouchMode =
  | 'idle'
  | 'pending'
  | 'pinch'
  | 'pan'
  | 'dismiss'
  | 'swipe-x'
  | 'settling'
  | 'dismissing';

export interface PhotoViewerImageFrame {
  cx: number;
  cy: number;
  width: number;
  height: number;
  stageWidth: number;
  stageHeight: number;
}

export interface PhotoViewerZoomState {
  scale: number;
  x: number;
  y: number;
}

export interface PhotoViewerTouchPhysicsOptions {
  stageEl: Ref<HTMLElement | null>;
  zoom: PhotoViewerZoomState;
  canZoom: () => boolean;
  hasPrev: () => boolean;
  hasNext: () => boolean;
  disabled?: () => boolean;
  getImageFrame: (fallbackX?: number, fallbackY?: number) => PhotoViewerImageFrame | null;
  clampPan: () => void;
  zoomAt: (scale: number, px: number, py: number) => void;
  resetZoom: () => void;
  onZoomUpgrade: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onGestureSuppressClick?: () => void;
  autoBind?: boolean;
}

export interface PhotoViewerTouchPhysicsResult {
  mode: Ref<PhotoViewerTouchMode>;
  isGesturing: Ref<boolean>;
  dismissX: Ref<number>;
  dismissY: Ref<number>;
  dismissScale: Ref<number>;
  swipeX: Ref<number>;
  backdropAlpha: Ref<number>;
  chromeOpacity: Ref<number>;
  mediaTransformStyle: ComputedRef<Record<string, string>>;
  backdropStyle: ComputedRef<Record<string, string>>;
  chromeStyle: ComputedRef<Record<string, string>>;
  shouldIgnoreDblClick: () => boolean;
  onTouchStart: (event: TouchEvent) => void;
  onTouchMove: (event: TouchEvent) => void;
  onTouchEnd: (event: TouchEvent) => void;
  onTouchCancel: () => void;
  reset: () => void;
}

const MAX_PINCH_SCALE = 4;
const MIN_RUBBER_SCALE = 0.85;
const ZOOM_ACTIVE_EPSILON = 1.02;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MAX_DELAY_MS = 300;
const DOUBLE_TAP_MAX_DIST_PX = 36;
const TAP_MAX_HOLD_MS = 260;
const TAP_MAX_MOVE_PX = 10;
const AXIS_LOCK_THRESHOLD_PX = 10;
const AXIS_LOCK_RATIO = 1.15;
const PAN_START_THRESHOLD_PX = 4;
const DISMISS_DISTANCE_PX = 92;
const DISMISS_VELOCITY_PX_PER_MS = 0.55;
const SWIPE_DISTANCE_PX = 56;
const SWIPE_VELOCITY_PX_PER_MS = 0.42;
const SWIPE_EDGE_DAMPING = 0.25;
const SPRING_DURATION_MS = 250;
const SPRING_EASING = 'cubic-bezier(0.22, 1.15, 0.36, 1)';
const DOUBLE_TAP_DURATION_MS = 240;
const DOUBLE_TAP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const DISMISS_DURATION_MS = 200;
const DISMISS_EASING = 'cubic-bezier(0.2, 0.9, 0.2, 1)';
const VELOCITY_WINDOW_MS = 100;
const STALE_RELEASE_MS = 80;

const IGNORED_TARGET_SELECTOR = 'button, a, input, textarea, select, [data-viewer-filmstrip], [data-viewer-album-menu], [data-viewer-side-panel]';

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function emitViewerHaptic(kind: ViewerHapticKind): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent('qspace:haptic', { detail: { kind } }));
}

function isReducedMotion(): boolean {
  return matchesMedia('(prefers-reduced-motion: reduce)');
}

function touchPairDistance(a: Touch, b: Touch): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

function touchPairMidpoint(a: Touch, b: Touch): { x: number; y: number } {
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
  };
}

/**
 * Native-feeling touch physics for PhotoViewer:
 * - 2-finger focal-point pinch-to-zoom (1x..4x) with rubber-band below 1x (0.85..1x)
 * - Touch double-tap zoom (1x <-> 2.5x) anchored around tap point
 * - Clamped 1-finger pan when zoomed (scale > 1.02)
 * - 1-finger vertical swipe-to-dismiss with 1:1 follow, scrim & chrome fade, velocity/distance dismiss
 * - 1-finger horizontal swipe between photos with edge rubber-band damping
 */
export function usePhotoViewerTouchPhysics(
  options: PhotoViewerTouchPhysicsOptions,
): PhotoViewerTouchPhysicsResult {
  const autoBind = options.autoBind ?? true;

  const mode = ref<PhotoViewerTouchMode>('idle');
  const isGesturing = ref(false);
  const dismissX = ref(0);
  const dismissY = ref(0);
  const dismissScale = ref(1);
  const dismissOpacity = ref(1);
  const swipeX = ref(0);
  const backdropAlpha = ref(1);
  const chromeOpacity = ref(1);

  let settleFromDismiss = false;
  let settleDurationMs = SPRING_DURATION_MS;
  let settleEasing = SPRING_EASING;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;

  let activeTouchId: number | null = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let startTs = 0;
  let movedBeyondTap = false;
  let rawSwipeX = 0;
  let samples: Array<{ x: number; y: number; t: number }> = [];

  let pinchStartDist = 0;
  let pinchStartCenter = { x: 0, y: 0 };
  let pinchStartScale = 1;
  let pinchStartX = 0;
  let pinchStartY = 0;

  let lastTap: { x: number; y: number; t: number } | null = null;
  let lastDoubleTapTs = -Infinity;

  function clearSettleTimer(): void {
    if (settleTimer !== null) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
  }

  function resetOffsets(): void {
    dismissX.value = 0;
    dismissY.value = 0;
    dismissScale.value = 1;
    dismissOpacity.value = 1;
    swipeX.value = 0;
    backdropAlpha.value = 1;
    chromeOpacity.value = 1;
    rawSwipeX = 0;
  }

  function reset(): void {
    clearSettleTimer();
    activeTouchId = null;
    movedBeyondTap = false;
    samples = [];
    settleFromDismiss = false;
    isGesturing.value = false;
    mode.value = 'idle';
    resetOffsets();
  }

  function findTouch(list: TouchList, id: number | null): Touch | null {
    if (id === null) return list[0] ?? null;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item && item.identifier === id) return item;
    }
    return null;
  }

  function recordSample(x: number, y: number, t: number): void {
    samples.push({ x, y, t });
    const cutoff = t - VELOCITY_WINDOW_MS;
    while (samples.length > 2 && samples[0]!.t < cutoff) {
      samples.shift();
    }
  }

  function computeVelocity(axis: 'x' | 'y', endTs: number): number {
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
    return (last[axis] - first[axis]) / dt;
  }

  function startSettle(durationMs: number, easing: string, fromDismiss = false): void {
    clearSettleTimer();
    isGesturing.value = false;
    activeTouchId = null;
    samples = [];

    if (isReducedMotion()) {
      settleFromDismiss = false;
      mode.value = 'idle';
      resetOffsets();
      return;
    }

    settleFromDismiss = fromDismiss;
    settleDurationMs = durationMs;
    settleEasing = easing;
    resetOffsets();
    mode.value = 'settling';
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (mode.value === 'settling') {
        settleFromDismiss = false;
        mode.value = 'idle';
      }
    }, durationMs);
  }

  function beginPinch(t0: Touch, t1: Touch): void {
    clearSettleTimer();
    resetOffsets();
    lastTap = null;
    movedBeyondTap = true;
    activeTouchId = null;
    samples = [];

    pinchStartDist = Math.max(1, touchPairDistance(t0, t1));
    pinchStartCenter = touchPairMidpoint(t0, t1);
    pinchStartScale = options.zoom.scale;
    pinchStartX = options.zoom.x;
    pinchStartY = options.zoom.y;

    mode.value = 'pinch';
    isGesturing.value = true;
    options.onGestureSuppressClick?.();
  }

  function onTouchStart(event: TouchEvent): void {
    if (options.disabled?.() || mode.value === 'dismissing') return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(IGNORED_TARGET_SELECTOR)) return;

    if (event.touches.length >= 2) {
      if (!options.canZoom()) {
        if (mode.value === 'dismiss' || mode.value === 'swipe-x') {
          startSettle(SPRING_DURATION_MS, SPRING_EASING, mode.value === 'dismiss');
        }
        return;
      }
      const t0 = event.touches[0];
      const t1 = event.touches[1];
      if (t0 && t1) beginPinch(t0, t1);
      return;
    }

    if (event.touches.length === 1) {
      const touch = event.touches[0];
      if (!touch) return;
      clearSettleTimer();
      settleFromDismiss = false;
      resetOffsets();
      activeTouchId = touch.identifier;
      startX = touch.clientX;
      startY = touch.clientY;
      lastX = touch.clientX;
      lastY = touch.clientY;
      startTs = nowMs();
      movedBeyondTap = false;
      samples = [{ x: touch.clientX, y: touch.clientY, t: startTs }];
      mode.value = 'pending';
    }
  }

  function onTouchMove(event: TouchEvent): void {
    if (options.disabled?.() || mode.value === 'idle' || mode.value === 'dismissing') return;

    if (event.touches.length >= 2) {
      if (!options.canZoom()) return;
      const t0 = event.touches[0];
      const t1 = event.touches[1];
      if (!t0 || !t1) return;
      if (mode.value !== 'pinch') {
        beginPinch(t0, t1);
      }
      if (event.cancelable) event.preventDefault();

      const dist = Math.max(1, touchPairDistance(t0, t1));
      const center = touchPairMidpoint(t0, t1);
      const rawScale = pinchStartScale * (dist / pinchStartDist);
      let nextScale: number;
      if (rawScale < 1) {
        nextScale = Math.max(MIN_RUBBER_SCALE, 1 - (1 - rawScale) * 0.45);
      } else {
        nextScale = Math.min(MAX_PINCH_SCALE, rawScale);
      }

      const frame = options.getImageFrame(center.x, center.y);
      options.zoom.scale = nextScale;
      if (nextScale > 1 && frame) {
        const ratio = nextScale / pinchStartScale;
        const relX = pinchStartCenter.x - frame.cx - pinchStartX;
        const relY = pinchStartCenter.y - frame.cy - pinchStartY;
        options.zoom.x = center.x - frame.cx - relX * ratio;
        options.zoom.y = center.y - frame.cy - relY * ratio;
        options.clampPan();
      } else {
        options.zoom.x = (center.x - pinchStartCenter.x) * 0.35;
        options.zoom.y = (center.y - pinchStartCenter.y) * 0.35;
      }

      if (options.zoom.scale > 1.05) {
        options.onZoomUpgrade();
      }
      return;
    }

    const touch = findTouch(event.touches, activeTouchId);
    if (!touch) return;

    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const dist = Math.hypot(dx, dy);
    if (dist > TAP_MAX_MOVE_PX) {
      movedBeyondTap = true;
    }

    if (mode.value === 'pending') {
      if (options.zoom.scale > ZOOM_ACTIVE_EPSILON) {
        if (dist <= PAN_START_THRESHOLD_PX) return;
        mode.value = 'pan';
        isGesturing.value = true;
        lastTap = null;
        movedBeyondTap = true;
        options.onGestureSuppressClick?.();
      } else {
        if (Math.abs(dy) > AXIS_LOCK_THRESHOLD_PX && Math.abs(dy) > Math.abs(dx) * AXIS_LOCK_RATIO) {
          mode.value = 'dismiss';
          isGesturing.value = true;
          lastTap = null;
          movedBeyondTap = true;
          options.onGestureSuppressClick?.();
        } else if (Math.abs(dx) > AXIS_LOCK_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * AXIS_LOCK_RATIO) {
          mode.value = 'swipe-x';
          isGesturing.value = true;
          lastTap = null;
          movedBeyondTap = true;
          options.onGestureSuppressClick?.();
        } else {
          return;
        }
      }
    }

    const ts = nowMs();

    if (mode.value === 'pan') {
      if (event.cancelable) event.preventDefault();
      options.zoom.x += touch.clientX - lastX;
      options.zoom.y += touch.clientY - lastY;
      options.clampPan();
      lastX = touch.clientX;
      lastY = touch.clientY;
      return;
    }

    if (mode.value === 'dismiss') {
      if (event.cancelable) event.preventDefault();
      dismissX.value = dx * 0.28;
      dismissY.value = dy;
      dismissScale.value = 1 - Math.min(0.24, Math.abs(dy) / 900);
      backdropAlpha.value = 1 - Math.min(0.72, Math.abs(dy) / 340);
      chromeOpacity.value = Math.max(0, 1 - Math.min(1, Math.abs(dy) / 140));
      recordSample(touch.clientX, touch.clientY, ts);
      lastX = touch.clientX;
      lastY = touch.clientY;
      return;
    }

    if (mode.value === 'swipe-x') {
      if (event.cancelable) event.preventDefault();
      rawSwipeX = dx;
      const damped =
        (dx > 0 && !options.hasPrev()) || (dx < 0 && !options.hasNext())
          ? dx * SWIPE_EDGE_DAMPING
          : dx;
      swipeX.value = damped;
      recordSample(touch.clientX, touch.clientY, ts);
      lastX = touch.clientX;
      lastY = touch.clientY;
    }
  }

  function finishDismiss(endTs: number): void {
    const vy = computeVelocity('y', endTs);
    const shouldDismiss =
      Math.abs(dismissY.value) > DISMISS_DISTANCE_PX || Math.abs(vy) > DISMISS_VELOCITY_PX_PER_MS;

    if (!shouldDismiss) {
      startSettle(SPRING_DURATION_MS, SPRING_EASING, true);
      return;
    }

    emitViewerHaptic('confirm');
    clearSettleTimer();
    activeTouchId = null;
    samples = [];
    isGesturing.value = false;

    if (isReducedMotion()) {
      reset();
      options.onClose();
      return;
    }

    const stageH =
      options.stageEl.value?.clientHeight ||
      (typeof window !== 'undefined' ? window.innerHeight : 720) ||
      720;
    const sign = dismissY.value >= 0 ? 1 : -1;
    mode.value = 'dismissing';
    dismissY.value = sign * Math.max(260, stageH * 0.45);
    dismissScale.value = 0.72;
    dismissOpacity.value = 0;
    backdropAlpha.value = 0;
    chromeOpacity.value = 0;

    settleTimer = setTimeout(() => {
      settleTimer = null;
      options.onClose();
    }, DISMISS_DURATION_MS);
  }

  function finishSwipeX(endTs: number): void {
    const vx = computeVelocity('x', endTs);
    const triggerPrev =
      options.hasPrev() && (rawSwipeX > SWIPE_DISTANCE_PX || (vx > SWIPE_VELOCITY_PX_PER_MS && rawSwipeX > 12));
    const triggerNext =
      options.hasNext() && (rawSwipeX < -SWIPE_DISTANCE_PX || (vx < -SWIPE_VELOCITY_PX_PER_MS && rawSwipeX < -12));

    if (triggerPrev) {
      emitViewerHaptic('tick');
      reset();
      options.onPrev();
      return;
    }
    if (triggerNext) {
      emitViewerHaptic('tick');
      reset();
      options.onNext();
      return;
    }

    startSettle(SPRING_DURATION_MS, SPRING_EASING, false);
  }

  function onTouchEnd(event: TouchEvent): void {
    if (mode.value === 'idle' || mode.value === 'dismissing') return;

    const endTs = nowMs();

    if (mode.value === 'pinch') {
      if (event.touches.length === 1) {
        const rem = event.touches[0];
        if (rem && options.zoom.scale > ZOOM_ACTIVE_EPSILON) {
          activeTouchId = rem.identifier;
          startX = rem.clientX;
          startY = rem.clientY;
          lastX = rem.clientX;
          lastY = rem.clientY;
          mode.value = 'pan';
          isGesturing.value = true;
          return;
        }
        return;
      }
      if (event.touches.length === 0) {
        if (options.zoom.scale < ZOOM_ACTIVE_EPSILON) {
          options.zoom.scale = 1;
          options.zoom.x = 0;
          options.zoom.y = 0;
          startSettle(SPRING_DURATION_MS, SPRING_EASING, false);
        } else {
          options.clampPan();
          isGesturing.value = false;
          mode.value = 'idle';
        }
      }
      return;
    }

    if (event.touches.length > 0 && findTouch(event.touches, activeTouchId)) {
      return;
    }

    const endTouch = findTouch(event.changedTouches, activeTouchId);

    if (mode.value === 'pending') {
      const holdMs = endTs - startTs;
      const tapX = endTouch?.clientX ?? startX;
      const tapY = endTouch?.clientY ?? startY;
      activeTouchId = null;
      samples = [];
      mode.value = 'idle';

      if (!movedBeyondTap && holdMs <= TAP_MAX_HOLD_MS && options.canZoom()) {
        if (
          lastTap &&
          endTs - lastTap.t <= DOUBLE_TAP_MAX_DELAY_MS &&
          Math.hypot(tapX - lastTap.x, tapY - lastTap.y) <= DOUBLE_TAP_MAX_DIST_PX
        ) {
          lastTap = null;
          lastDoubleTapTs = endTs;
          if (event.cancelable) event.preventDefault();
          options.onGestureSuppressClick?.();
          emitViewerHaptic('selection');

          if (options.zoom.scale > ZOOM_ACTIVE_EPSILON) {
            options.resetZoom();
          } else {
            options.zoomAt(DOUBLE_TAP_SCALE, tapX, tapY);
          }
          startSettle(DOUBLE_TAP_DURATION_MS, DOUBLE_TAP_EASING, false);
        } else {
          lastTap = { x: tapX, y: tapY, t: endTs };
        }
      }
      return;
    }

    if (mode.value === 'pan') {
      isGesturing.value = false;
      activeTouchId = null;
      samples = [];
      options.clampPan();
      mode.value = 'idle';
      return;
    }

    if (mode.value === 'dismiss') {
      if (endTouch) {
        const dx = endTouch.clientX - startX;
        const dy = endTouch.clientY - startY;
        dismissX.value = dx * 0.28;
        dismissY.value = dy;
        dismissScale.value = 1 - Math.min(0.24, Math.abs(dy) / 900);
        recordSample(endTouch.clientX, endTouch.clientY, endTs);
      }
      finishDismiss(endTs);
      return;
    }

    if (mode.value === 'swipe-x') {
      if (endTouch) {
        rawSwipeX = endTouch.clientX - startX;
        recordSample(endTouch.clientX, endTouch.clientY, endTs);
      }
      finishSwipeX(endTs);
    }
  }

  function onTouchCancel(): void {
    if (mode.value === 'idle' || mode.value === 'dismissing') return;
    if (mode.value === 'pinch' && options.zoom.scale < ZOOM_ACTIVE_EPSILON) {
      options.zoom.scale = 1;
      options.zoom.x = 0;
      options.zoom.y = 0;
      startSettle(SPRING_DURATION_MS, SPRING_EASING, false);
      return;
    }
    if (mode.value === 'dismiss' || mode.value === 'swipe-x') {
      startSettle(SPRING_DURATION_MS, SPRING_EASING, mode.value === 'dismiss');
      return;
    }
    isGesturing.value = false;
    activeTouchId = null;
    samples = [];
    mode.value = 'idle';
  }

  function shouldIgnoreDblClick(): boolean {
    return nowMs() - lastDoubleTapTs < 400;
  }

  const mediaTransformStyle = computed<Record<string, string>>((): Record<string, string> => {
    const m = mode.value;
    if (m === 'idle' || m === 'pending') return {};

    if (m === 'dismiss') {
      return {
        transform: `translate3d(${round2(dismissX.value)}px, ${round2(dismissY.value)}px, 0) scale(${round4(dismissScale.value)})`,
        transition: 'none',
        willChange: 'transform',
      };
    }

    if (m === 'dismissing') {
      return {
        transform: `translate3d(${round2(dismissX.value)}px, ${round2(dismissY.value)}px, 0) scale(${round4(dismissScale.value)})`,
        opacity: String(dismissOpacity.value),
        transition: `transform ${DISMISS_DURATION_MS}ms ${DISMISS_EASING}, opacity ${DISMISS_DURATION_MS}ms ease-out`,
        willChange: 'transform, opacity',
      };
    }

    if (m === 'swipe-x') {
      return {
        transform: `translate3d(${round2(swipeX.value)}px, 0px, 0)`,
        transition: 'none',
        willChange: 'transform',
      };
    }

    if (m === 'pinch' || m === 'pan') {
      return {
        transform: `translate3d(${round2(options.zoom.x)}px, ${round2(options.zoom.y)}px, 0) scale(${round4(options.zoom.scale)})`,
        transition: 'none',
        willChange: 'transform',
      };
    }

    // settling (spring back from dismiss, swipe-x, rubber-band pinch, or double-tap zoom transition)
    return {
      transform: `translate3d(${round2(options.zoom.x)}px, ${round2(options.zoom.y)}px, 0) scale(${round4(options.zoom.scale)})`,
      transition: `transform ${settleDurationMs}ms ${settleEasing}`,
      willChange: 'transform',
    };
  });

  const backdropStyle = computed<Record<string, string>>((): Record<string, string> => {
    const m = mode.value;
    if (m === 'dismiss') {
      return {
        '--pv-scrim-alpha': String(round3(backdropAlpha.value)),
        transition: 'none',
      };
    }
    if (m === 'dismissing') {
      return {
        '--pv-scrim-alpha': '0',
        transition: `background-color ${DISMISS_DURATION_MS}ms ease-out`,
      };
    }
    if (m === 'settling' && settleFromDismiss) {
      return {
        '--pv-scrim-alpha': '1',
        transition: `background-color ${SPRING_DURATION_MS}ms ${SPRING_EASING}`,
      };
    }
    return {};
  });

  const chromeStyle = computed<Record<string, string>>((): Record<string, string> => {
    const m = mode.value;
    if (m === 'dismiss') {
      return {
        opacity: String(round3(chromeOpacity.value)),
        transition: 'none',
      };
    }
    if (m === 'dismissing') {
      return {
        opacity: '0',
        transition: `opacity ${DISMISS_DURATION_MS}ms ease-out`,
      };
    }
    if (m === 'settling' && settleFromDismiss) {
      return {
        opacity: '1',
        transition: `opacity ${SPRING_DURATION_MS}ms ${SPRING_EASING}`,
      };
    }
    return {};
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
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });
  }

  if (autoBind) {
    watch(
      () => options.stageEl.value,
      (el) => {
        bind(el);
      },
      { immediate: true },
    );
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      unbind(boundEl);
      boundEl = null;
      reset();
    });
  }

  return {
    mode,
    isGesturing,
    dismissX,
    dismissY,
    dismissScale,
    swipeX,
    backdropAlpha,
    chromeOpacity,
    mediaTransformStyle,
    backdropStyle,
    chromeStyle,
    shouldIgnoreDblClick,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    reset,
  };
}
