import { computed, getCurrentScope, onScopeDispose, ref, type ComputedRef, type Ref } from 'vue';
import { COARSE_POINTER, LAYOUT, matchesMedia, useMediaQuery } from './layoutMedia';

/**
 * Determines whether a UI interaction originates from touch input rather than
 * a desktop mouse.
 *
 * - Explicit `pointerType === 'touch'` always returns `true`.
 * - Explicit `pointerType === 'mouse'` always returns `false` (preserving
 *   desktop B-030 1-click-select / dblclick-open even on hybrid devices).
 * - Synthetic clicks without `pointerType` (e.g. jsdom, older WebKit click
 *   events) fall back to `(pointer: coarse)` via `layoutMedia.ts`.
 */
export function isTouchInteraction(event?: Event | null): boolean {
  if (event && 'pointerType' in event) {
    const pointerType = (event as PointerEvent).pointerType;
    if (pointerType === 'touch') return true;
    if (pointerType === 'mouse') return false;
  }
  return matchesMedia(COARSE_POINTER);
}

export interface TouchDeviceState {
  isCoarse: Ref<boolean>;
  isCompactViewport: Ref<boolean>;
  isCompactSheet: ComputedRef<boolean>;
  isTouchEvent: (event?: Event | null) => boolean;
}

/**
 * Reactive touch/compact layout state backed by `layoutMedia.ts` so no script
 * duplicates raw media query strings.
 */
export function useTouchDevice(): TouchDeviceState {
  const isCoarse = useMediaQuery(COARSE_POINTER);
  const isCompactViewport = useMediaQuery(LAYOUT.canvasCompact);
  const isCompactSheet = computed(() => isCoarse.value || isCompactViewport.value);
  return {
    isCoarse,
    isCompactViewport,
    isCompactSheet,
    isTouchEvent: isTouchInteraction,
  };
}

export interface TileLongPressOptions<T = string> {
  /** Guard whether long-press is currently active. Defaults to true. */
  enabled?: () => boolean;
  /** Hold duration in milliseconds before triggering selection. Defaults to 420ms. */
  delayMs?: number;
  /** Pointer movement threshold (px) that cancels long-press for scrolling. Defaults to 8px. */
  moveThresholdPx?: number;
  /** Callback invoked when the long-press completes. */
  onLongPress: (target: T, event: PointerEvent) => void;
}

/**
 * Reusable touch long-press gesture for cards, table rows, and gallery tiles.
 * Ignores mouse pointers so desktop selection/drag semantics stay untouched.
 */
export function useTileLongPress<T = string>(options: TileLongPressOptions<T>) {
  const delayMs = options.delayMs ?? 420;
  const moveThresholdPx = options.moveThresholdPx ?? 8;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const startPos = ref<{ x: number; y: number } | null>(null);
  let swallowNextClick = false;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    startPos.value = null;
  };

  const onPointerDown = (event: PointerEvent, target: T) => {
    swallowNextClick = false;
    // A second finger is a pinch, not a press.
    if (event.isPrimary === false) {
      cancel();
      return;
    }
    if (options.enabled && !options.enabled()) return;
    if (event.pointerType === 'mouse') return;
    if (event.pointerType !== 'touch' && !matchesMedia(COARSE_POINTER)) return;
    cancel();
    startPos.value = { x: event.clientX, y: event.clientY };
    timer = setTimeout(() => {
      timer = null;
      startPos.value = null;
      swallowNextClick = true;
      options.onLongPress(target, event);
      navigator.vibrate?.(10);
    }, delayMs);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!startPos.value) return;
    if (Math.hypot(event.clientX - startPos.value.x, event.clientY - startPos.value.y) > moveThresholdPx) {
      cancel();
    }
  };

  /** The system menu that Android opens on the same long press. */
  const ownsContextMenu = (event: Event): boolean => event.type === 'contextmenu' && (swallowNextClick || timer !== null);

  const onContextMenu = (event: Event) => {
    if (swallowNextClick || timer !== null) {
      event.preventDefault();
    }
  };

  const consumeSwallowNextClick = (): boolean => {
    if (!swallowNextClick) return false;
    swallowNextClick = false;
    return true;
  };

  if (getCurrentScope()) onScopeDispose(cancel);

  return {
    cancel,
    onPointerDown,
    onPointerMove,
    onContextMenu,
    ownsContextMenu,
    consumeSwallowNextClick,
  };
}
