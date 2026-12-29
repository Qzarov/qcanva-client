import {
  computed,
  getCurrentScope,
  onScopeDispose,
  readonly,
  ref,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
import { emitQSpaceHaptic } from './usePinchGridZoom';

export const DRAWER_EDGE_ZONE_PX = 24;
export const DRAWER_LOCK_DISTANCE_PX = 8;
export const DRAWER_OPEN_AXIS_RATIO = 1.3;
export const DRAWER_CLOSE_AXIS_RATIO = 1.25;
export const DRAWER_VELOCITY_THRESHOLD_PX_MS = 0.45;
export const DRAWER_PROGRESS_THRESHOLD = 0.4;
export const DRAWER_DEFAULT_WIDTH_PX = 290;

const IGNORED_OPEN_TARGET_SELECTOR =
  '.dashboard-modal-backdrop, .ui-modal-backdrop, .drive-properties-backdrop, .explorer-ctx-menu, .explorer-ctx-backdrop, [data-explorer-context-menu], .dp-ctx-menu, .pv, [data-photo-viewer], .photo-viewer, [data-testid="scrubber"], input, textarea, select, [contenteditable="true"]';

export interface UseDrawerSwipePhysicsOptions {
  /** Whether drawer swipe physics are enabled (e.g. mobile drawer breakpoint <= 768px). */
  enabled?: MaybeRefOrGetter<boolean>;
  /** Reactive state indicating whether the mobile drawer is currently open. */
  isOpen: MaybeRefOrGetter<boolean>;
  /** Optional predicate to suppress opening when modals, viewers, or pinch are active. */
  canOpen?: () => boolean;
  /** Opt in to opening from the page body in addition to the left edge. */
  canOpenFromContent?: (target: Element) => boolean;
  /** Optional drawer width resolver (defaults to querying `.dashboard-sidebar.explorer-sidebar` or min(290, 0.84*vw)). */
  getDrawerWidth?: () => number;
  /** Called when swipe-to-open crosses threshold / velocity. */
  onOpen: () => void;
  /** Called when swipe-to-close crosses threshold / velocity. */
  onClose: () => void;
}

function resolveDefaultDrawerWidth(host: HTMLElement | null): number {
  const drawerEl = host?.querySelector<HTMLElement>('.dashboard-sidebar.explorer-sidebar');
  const measured = drawerEl?.offsetWidth || drawerEl?.getBoundingClientRect?.().width || 0;
  if (measured > 40) return measured;
  if (typeof window !== 'undefined' && window.innerWidth > 0) {
    return Math.min(DRAWER_DEFAULT_WIDTH_PX, Math.round(window.innerWidth * 0.84));
  }
  return DRAWER_DEFAULT_WIDTH_PX;
}

function isIgnoredOpenTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).closest !== 'function') return false;
  return Boolean((target as HTMLElement).closest(IGNORED_OPEN_TARGET_SELECTOR));
}

export function useDrawerSwipePhysics(
  hostRef: Ref<HTMLElement | null>,
  options: UseDrawerSwipePhysicsOptions,
) {
  const isDragging = ref(false);
  const dragMode = ref<'open' | 'close' | null>(null);
  const dragTranslateX = ref(0);
  const dragProgress = ref(0);

  let tracking = false;
  let candidateMode: 'open' | 'close' | null = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastTime = 0;
  let velocityX = 0;
  let drawerWidth = DRAWER_DEFAULT_WIDTH_PX;

  const isEnabled = (): boolean => (
    options.enabled === undefined ? true : Boolean(toValue(options.enabled))
  );

  const resetTracking = () => {
    tracking = false;
    candidateMode = null;
    velocityX = 0;
    isDragging.value = false;
    dragMode.value = null;
    dragTranslateX.value = 0;
    dragProgress.value = 0;
  };

  const onTouchStart = (event: TouchEvent) => {
    if (!isEnabled() || event.touches.length !== 1) {
      if (tracking) resetTracking();
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;

    const openNow = Boolean(toValue(options.isOpen));
    if (!openNow) {
      if (options.canOpen && !options.canOpen()) return;
      if (isIgnoredOpenTarget(event.target)) return;
      if (touch.clientX > DRAWER_EDGE_ZONE_PX) {
        const target = event.target;
        if (touch.clientX >= window.innerWidth - DRAWER_EDGE_ZONE_PX
          || !(target instanceof Element) || !options.canOpenFromContent?.(target)) return;
        for (let node: Element | null = target; node && node !== hostRef.value; node = node.parentElement) {
          if (node.scrollWidth > node.clientWidth + 4 && /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowX)) return;
        }
      }
      candidateMode = 'open';
    } else {
      candidateMode = 'close';
    }

    tracking = true;
    startX = touch.clientX;
    startY = touch.clientY;
    lastX = touch.clientX;
    lastTime = Date.now();
    velocityX = 0;
    drawerWidth = Math.max(
      120,
      options.getDrawerWidth ? options.getDrawerWidth() : resolveDefaultDrawerWidth(hostRef.value),
    );
  };

  const onTouchMove = (event: TouchEvent) => {
    if (!tracking) return;
    if (!isEnabled() || event.touches.length !== 1) {
      resetTracking();
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;

    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (!isDragging.value) {
      if (candidateMode === 'open') {
        // Once the leftward gesture belongs to the other panel, never steal it on reversal.
        if (dx <= -DRAWER_LOCK_DISTANCE_PX) {
          resetTracking();
          return;
        }
        if (options.canOpen && !options.canOpen()) {
          resetTracking();
          return;
        }
        if (absDy > DRAWER_LOCK_DISTANCE_PX && absDy >= absDx) {
          resetTracking();
          return;
        }
        if (dx >= DRAWER_LOCK_DISTANCE_PX && dx > absDy * DRAWER_OPEN_AXIS_RATIO) {
          isDragging.value = true;
          dragMode.value = 'open';
        } else {
          return;
        }
      } else if (candidateMode === 'close') {
        if (absDy > DRAWER_LOCK_DISTANCE_PX && absDy >= absDx) {
          resetTracking();
          return;
        }
        if (dx <= -DRAWER_LOCK_DISTANCE_PX && absDx > absDy * DRAWER_CLOSE_AXIS_RATIO) {
          isDragging.value = true;
          dragMode.value = 'close';
        } else {
          return;
        }
      } else {
        return;
      }
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const now = Date.now();
    const dt = now - lastTime;
    if (dt > 0) {
      const instantVx = (touch.clientX - lastX) / dt;
      velocityX = velocityX === 0 ? instantVx : velocityX * 0.4 + instantVx * 0.6;
      lastX = touch.clientX;
      lastTime = now;
    }

    if (dragMode.value === 'open') {
      const clampedDx = Math.max(0, Math.min(drawerWidth, dx));
      dragTranslateX.value = Math.min(0, -drawerWidth + clampedDx);
      dragProgress.value = Math.max(0, Math.min(1, clampedDx / drawerWidth));
    } else if (dragMode.value === 'close') {
      const clampedDx = Math.min(0, Math.max(-drawerWidth, dx));
      dragTranslateX.value = clampedDx;
      dragProgress.value = Math.max(0, Math.min(1, 1 + clampedDx / drawerWidth));
    }
  };

  const finishGesture = (cancelled: boolean) => {
    if (!tracking) return;
    const mode = dragMode.value;
    const progress = dragProgress.value;
    const vx = velocityX;
    const wasDragging = isDragging.value;
    resetTracking();

    if (cancelled || !wasDragging || !mode) return;

    if (mode === 'open') {
      const shouldOpen = vx > DRAWER_VELOCITY_THRESHOLD_PX_MS || progress >= DRAWER_PROGRESS_THRESHOLD;
      if (shouldOpen) {
        emitQSpaceHaptic('tick');
        options.onOpen();
      }
    } else if (mode === 'close') {
      const closedFraction = 1 - progress;
      const shouldClose = vx < -DRAWER_VELOCITY_THRESHOLD_PX_MS || closedFraction >= DRAWER_PROGRESS_THRESHOLD;
      if (shouldClose) {
        emitQSpaceHaptic('tick');
        options.onClose();
      }
    }
  };

  const onTouchEnd = () => finishGesture(false);
  const onTouchCancel = () => finishGesture(true);

  let boundEl: HTMLElement | null = null;

  const detach = () => {
    if (!boundEl) return;
    boundEl.removeEventListener('touchstart', onTouchStart);
    boundEl.removeEventListener('touchmove', onTouchMove);
    boundEl.removeEventListener('touchend', onTouchEnd);
    boundEl.removeEventListener('touchcancel', onTouchCancel);
    boundEl = null;
    resetTracking();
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

  const stopWatch = watch(hostRef, (el) => {
    attach(el);
  }, { immediate: true });

  if (getCurrentScope()) {
    onScopeDispose(() => {
      stopWatch();
      detach();
    });
  }

  const hostStyle = computed<Record<string, string> | undefined>(() => {
    if (!isDragging.value) return undefined;
    return {
      '--drawer-drag-x': `${Math.round(dragTranslateX.value)}px`,
      '--drawer-drag-opacity': dragProgress.value.toFixed(3),
    };
  });

  return {
    isDragging: readonly(isDragging),
    dragMode: readonly(dragMode),
    dragTranslateX: readonly(dragTranslateX),
    dragProgress: readonly(dragProgress),
    hostStyle,
  };
}
