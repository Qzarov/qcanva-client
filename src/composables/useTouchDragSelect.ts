import { getCurrentScope, onScopeDispose, readonly, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';
import { COARSE_POINTER, matchesMedia } from './layoutMedia';
import { emitQSpaceHaptic } from './usePinchGridZoom';
import { isPointerAllowedForElement } from '../ui/topLayerGuard';

export const TOUCH_DRAG_SELECT_DEFAULT_HOLD_MS = 400;
export const TOUCH_DRAG_SELECT_DEFAULT_MOVE_CANCEL_PX = 9;
export const TOUCH_DRAG_SELECT_DEFAULT_EDGE_ZONE_PX = 76;
export const TOUCH_DRAG_SELECT_MIN_SCROLL_PX = 4;
export const TOUCH_DRAG_SELECT_MAX_SCROLL_PX = 18;
const TOUCH_CONTEXTMENU_GUARD_MS = 1600;
const NEAREST_TILE_MAX_DIST_PX = 120;

const DEFAULT_IGNORE_SELECTOR = [
  '.card-manage',
  '.card-menu',
  '.card-pin',
  '.card-folder-jump',
  '.exp-row-more-btn',
  '.exp-row-menu-btn',
  '.album-pill',
  '.space-overview-share-btn',
  '.dp-tile-check',
  '[data-select-box]',
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
].join(', ');

export interface UseTouchDragSelectOptions {
  /** Whether touch long-press & drag-select is enabled. Defaults to `true`. */
  enabled?: MaybeRefOrGetter<boolean>;
  /** CSS selector for selectable tiles/rows inside the container. */
  itemSelector: string;
  /** Extracts the selection key from a matched tile/row element. */
  getKey: (el: HTMLElement) => string | null;
  /** Returns all selectable keys in visual feed order. */
  getOrderedKeys: () => readonly string[];
  /** Returns currently selected keys before/during the gesture. */
  getSelectedKeys: () => Iterable<string>;
  /** Commits the updated list of selected keys. */
  setSelectedKeys: (keys: string[]) => void;
  /** Interactive child controls that should not start long-press/drag-select. */
  ignoreSelector?: string;
  /** Optional nested container selector that owns its own touch drag-select instance. */
  excludeContainerSelector?: string;
  /** Optional predicate to block activation (e.g. while 2-finger pinch is active). */
  isBlocked?: () => boolean;
  /** Hold duration before entering selection/drag-select mode. Defaults to 400ms. */
  holdDelayMs?: number;
  /** Movement threshold (px) that cancels pending hold before activation. Defaults to 9px. */
  moveCancelPx?: number;
  /** Top/bottom edge band (px) that triggers rAF auto-scroll while drag-selecting. Defaults to 76px. */
  edgeZonePx?: number;
  /** Optional top inset (e.g. sticky header height) inside the scroll container. */
  topInsetPx?: MaybeRefOrGetter<number>;
  /** Optional bottom inset (e.g. FloatingMultiselectBar + mobile tabbar) inside the scroll container. */
  bottomInsetPx?: MaybeRefOrGetter<number>;
  /** Minimum auto-scroll speed (px/frame). Defaults to 4. */
  minScrollSpeedPx?: number;
  /** Maximum auto-scroll speed (px/frame). Defaults to 18. */
  maxScrollSpeedPx?: number;
  /** Optional callback fired when the anchor item is selected on hold completion. */
  onAnchorSelect?: (anchorKey: string) => void;
  /** Optional scroll container override when the event root differs from the scrollable element. */
  scrollContainerRef?: Ref<HTMLElement | null>;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function distanceToRect(x: number, y: number, rect: DOMRect): number {
  const cx = clamp(x, rect.left, rect.right);
  const cy = clamp(y, rect.top, rect.bottom);
  return Math.hypot(x - cx, y - cy);
}

export function useTouchDragSelect(
  containerRef: Ref<HTMLElement | null>,
  options: UseTouchDragSelectOptions,
) {
  const isDragSelecting = ref(false);
  const holdDelayMs = options.holdDelayMs ?? TOUCH_DRAG_SELECT_DEFAULT_HOLD_MS;
  const moveCancelPx = options.moveCancelPx ?? TOUCH_DRAG_SELECT_DEFAULT_MOVE_CANCEL_PX;
  const edgeZonePx = options.edgeZonePx ?? TOUCH_DRAG_SELECT_DEFAULT_EDGE_ZONE_PX;
  const minScrollSpeedPx = options.minScrollSpeedPx ?? TOUCH_DRAG_SELECT_MIN_SCROLL_PX;
  const maxScrollSpeedPx = options.maxScrollSpeedPx ?? TOUCH_DRAG_SELECT_MAX_SCROLL_PX;
  const ignoreSelector = options.ignoreSelector ?? DEFAULT_IGNORE_SELECTOR;

  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let rafId: number | null = null;
  let startX = 0;
  let startY = 0;
  let lastClientX = 0;
  let lastClientY = 0;
  let pendingKey: string | null = null;
  let anchorKey: string | null = null;
  let lastTargetKey: string | null = null;
  let baseSelection = new Set<string>();
  let dragMode: 'select' | 'deselect' = 'select';
  let swallowNextClick = false;
  let lastPointerType: string = '';
  let lastTouchDownAt = 0;

  const isEnabled = (): boolean => {
    if (options.enabled !== undefined && !toValue(options.enabled)) return false;
    if (options.isBlocked?.()) return false;
    return true;
  };

  const getScrollContainer = (): HTMLElement | null => {
    if (options.scrollContainerRef?.value) return options.scrollContainerRef.value;
    const base = containerRef.value;
    if (!base) return null;
    if (base.scrollHeight > base.clientHeight + 1) return base;
    const main = base.closest<HTMLElement>('.app-main');
    if (main && main.scrollHeight > main.clientHeight + 1) return main;
    return base;
  };

  const isExcluded = (el: HTMLElement | null): boolean => {
    if (!el || !options.excludeContainerSelector) return false;
    return Boolean(el.closest(options.excludeContainerSelector));
  };

  const clearHoldTimer = () => {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    pendingKey = null;
  };

  const stopAutoScroll = () => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
  };

  const endGesture = (keepSwallow = true) => {
    clearHoldTimer();
    stopAutoScroll();
    if (isDragSelecting.value) {
      isDragSelecting.value = false;
      if (keepSwallow) swallowNextClick = true;
    } else if (!keepSwallow) {
      swallowNextClick = false;
    }
    anchorKey = null;
    lastTargetKey = null;
    baseSelection = new Set();
  };

  const cancel = () => {
    endGesture(false);
  };

  const applyRangeToKey = (targetKey: string, emitSelectionHaptic: boolean) => {
    if (!anchorKey) return;
    const ordered = options.getOrderedKeys();
    const anchorIdx = ordered.indexOf(anchorKey);
    const targetIdx = ordered.indexOf(targetKey);
    const next = new Set(baseSelection);

    if (anchorIdx >= 0 && targetIdx >= 0) {
      const lo = Math.min(anchorIdx, targetIdx);
      const hi = Math.max(anchorIdx, targetIdx);
      for (let i = lo; i <= hi; i += 1) {
        const k = ordered[i];
        if (!k) continue;
        if (dragMode === 'select') next.add(k);
        else next.delete(k);
      }
    } else {
      if (dragMode === 'select') {
        next.add(anchorKey);
        next.add(targetKey);
      } else {
        next.delete(anchorKey);
        next.delete(targetKey);
      }
    }

    lastTargetKey = targetKey;
    options.setSelectedKeys([...next]);
    if (emitSelectionHaptic) {
      emitQSpaceHaptic('selection');
    }
  };

  const resolveKeyAtPoint = (clientX: number, clientY: number): string | null => {
    const container = containerRef.value;
    if (!container || typeof document === 'undefined') return null;

    // 1. Direct hit via elementsFromPoint / elementFromPoint
    const hitEls: Element[] = typeof document.elementsFromPoint === 'function'
      ? document.elementsFromPoint(clientX, clientY)
      : (() => {
          const single = typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(clientX, clientY)
            : null;
          return single ? [single] : [];
        })();

    for (const hit of hitEls) {
      if (!(hit instanceof HTMLElement)) continue;
      if (!container.contains(hit)) continue;
      const itemEl = hit.closest<HTMLElement>(options.itemSelector);
      if (!itemEl || !container.contains(itemEl) || isExcluded(itemEl)) continue;
      const key = options.getKey(itemEl);
      if (key) return key;
    }

    // 2. Fallback: nearest visible tile/row by bounding box (handles gaps between tiles)
    const nodes = container.querySelectorAll<HTMLElement>(options.itemSelector);
    let bestKey: string | null = null;
    let bestDist = NEAREST_TILE_MAX_DIST_PX;

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node || isExcluded(node)) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const dist = distanceToRect(clientX, clientY, rect);
      if (dist <= bestDist) {
        const key = options.getKey(node);
        if (key) {
          bestDist = dist;
          bestKey = key;
        }
      }
    }

    return bestKey;
  };

  const updateTargetAt = (clientX: number, clientY: number) => {
    if (!isDragSelecting.value || !anchorKey) return;
    const key = resolveKeyAtPoint(clientX, clientY);
    if (!key || key === lastTargetKey) return;
    applyRangeToKey(key, true);
  };

  const computeAutoScrollDelta = (): number => {
    const scroller = getScrollContainer();
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    if (rect.height <= 0) return 0;

    const topInset = Math.max(0, Number(toValue(options.topInsetPx) ?? 0));
    const bottomInset = Math.max(0, Number(toValue(options.bottomInsetPx) ?? 0));
    const topBoundary = rect.top + topInset + edgeZonePx;
    const bottomBoundary = rect.bottom - bottomInset - edgeZonePx;

    if (lastClientY < topBoundary && scroller.scrollTop > 0) {
      const proximity = clamp((topBoundary - lastClientY) / Math.max(1, edgeZonePx), 0, 1);
      return -(minScrollSpeedPx + proximity * (maxScrollSpeedPx - minScrollSpeedPx));
    }

    const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    if (lastClientY > bottomBoundary && scroller.scrollTop < maxScrollTop) {
      const proximity = clamp((lastClientY - bottomBoundary) / Math.max(1, edgeZonePx), 0, 1);
      return minScrollSpeedPx + proximity * (maxScrollSpeedPx - minScrollSpeedPx);
    }

    return 0;
  };

  const stepAutoScroll = () => {
    rafId = null;
    if (!isDragSelecting.value) return;
    const scroller = getScrollContainer();
    if (!scroller) return;

    const delta = computeAutoScrollDelta();
    if (delta === 0) return;

    const prevTop = scroller.scrollTop;
    const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const nextTop = clamp(prevTop + delta, 0, maxScrollTop);
    if (nextTop !== prevTop) {
      scroller.scrollTop = nextTop;
      updateTargetAt(lastClientX, lastClientY);
    }

    if (isDragSelecting.value && computeAutoScrollDelta() !== 0 && typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(stepAutoScroll);
    }
  };

  const ensureAutoScroll = () => {
    if (!isDragSelecting.value) return;
    if (rafId !== null) return;
    if (computeAutoScrollDelta() === 0) return;
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(stepAutoScroll);
    }
  };

  const startHold = (target: EventTarget | null, clientX: number, clientY: number) => {
    if (!isEnabled()) return;
    const targetEl = target as HTMLElement | null;
    if (!targetEl) return;
    if (ignoreSelector && targetEl.closest(ignoreSelector)) return;
    if (isExcluded(targetEl)) return;

    const container = containerRef.value;
    const itemEl = targetEl.closest<HTMLElement>(options.itemSelector);
    if (!itemEl || (container && !container.contains(itemEl))) return;
    if (isExcluded(itemEl)) return;

    const key = options.getKey(itemEl);
    if (!key) return;

    clearHoldTimer();
    startX = clientX;
    startY = clientY;
    lastClientX = clientX;
    lastClientY = clientY;
    pendingKey = key;

    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (!isEnabled() || !pendingKey) {
        pendingKey = null;
        return;
      }
      const activatedKey = pendingKey;
      pendingKey = null;
      anchorKey = activatedKey;
      lastTargetKey = activatedKey;
      baseSelection = new Set(options.getSelectedKeys());
      dragMode = baseSelection.has(activatedKey) ? 'deselect' : 'select';
      isDragSelecting.value = true;
      swallowNextClick = true;

      applyRangeToKey(activatedKey, false);
      options.onAnchorSelect?.(activatedKey);
      emitQSpaceHaptic('longPress');
      navigator.vibrate?.(10);
      ensureAutoScroll();
    }, holdDelayMs);
  };

  const onPointerDown = (event: PointerEvent) => {
    lastPointerType = event.pointerType || '';
    if (event.pointerType === 'mouse') {
      swallowNextClick = false;
      clearHoldTimer();
      return;
    }
    if (event.pointerType !== 'touch' && !matchesMedia(COARSE_POINTER)) return;
    if (event.isPrimary === false) {
      cancel();
      return;
    }
    if (!isPointerAllowedForElement(containerRef.value, event)) {
      cancel();
      return;
    }
    swallowNextClick = false;
    lastTouchDownAt = Date.now();
    startHold(event.target, event.clientX, event.clientY);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') return;
    if (!isDragSelecting.value && !isPointerAllowedForElement(containerRef.value, event)) return;
    if (isDragSelecting.value) {
      lastClientX = event.clientX;
      lastClientY = event.clientY;
      updateTargetAt(event.clientX, event.clientY);
      ensureAutoScroll();
      return;
    }
    if (holdTimer !== null) {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) > moveCancelPx) {
        clearHoldTimer();
      }
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') return;
    endGesture(true);
  };

  const onPointerCancel = () => {
    endGesture(true);
  };

  const onTouchStart = (event: TouchEvent) => {
    lastPointerType = 'touch';
    lastTouchDownAt = Date.now();
    if (event.touches.length >= 2) {
      cancel();
    }
  };

  const onTouchMove = (event: TouchEvent) => {
    if (event.touches.length >= 2) {
      cancel();
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;

    if (isDragSelecting.value) {
      if (event.cancelable) {
        event.preventDefault();
      }
      lastClientX = touch.clientX;
      lastClientY = touch.clientY;
      updateTargetAt(touch.clientX, touch.clientY);
      ensureAutoScroll();
      return;
    }

    if (holdTimer !== null) {
      if (Math.hypot(touch.clientX - startX, touch.clientY - startY) > moveCancelPx) {
        clearHoldTimer();
      }
    }
  };

  const onTouchEnd = (event: TouchEvent) => {
    if (event.touches.length === 0) {
      endGesture(true);
    }
  };

  const onTouchCancel = () => {
    endGesture(true);
  };

  const isRecentTouchContextMenu = (): boolean => {
    if (lastPointerType === 'mouse') return false;
    return lastTouchDownAt > 0 && Date.now() - lastTouchDownAt < TOUCH_CONTEXTMENU_GUARD_MS;
  };

  const onContextMenuCapture = (event: MouseEvent) => {
    const targetEl = event.target as HTMLElement | null;
    if (!targetEl) return;
    if (isExcluded(targetEl)) return;
    const itemEl = targetEl.closest<HTMLElement>(options.itemSelector);
    if (!itemEl) return;
    if (isExcluded(itemEl)) return;
    if (isDragSelecting.value || holdTimer !== null || swallowNextClick || isRecentTouchContextMenu()) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const consumeSwallowNextClick = (): boolean => {
    if (!swallowNextClick) return false;
    swallowNextClick = false;
    return true;
  };

  let boundEl: HTMLElement | null = null;

  const detach = () => {
    if (!boundEl) return;
    boundEl.removeEventListener('pointerdown', onPointerDown, true);
    boundEl.removeEventListener('pointermove', onPointerMove, true);
    boundEl.removeEventListener('pointerup', onPointerUp, true);
    boundEl.removeEventListener('pointercancel', onPointerCancel, true);
    boundEl.removeEventListener('touchstart', onTouchStart, true);
    boundEl.removeEventListener('touchmove', onTouchMove);
    boundEl.removeEventListener('touchend', onTouchEnd, true);
    boundEl.removeEventListener('touchcancel', onTouchCancel, true);
    boundEl.removeEventListener('contextmenu', onContextMenuCapture, true);
    boundEl = null;
    cancel();
  };

  const attach = (el: HTMLElement | null) => {
    if (boundEl === el) return;
    detach();
    if (!el) return;
    boundEl = el;
    el.addEventListener('pointerdown', onPointerDown, true);
    el.addEventListener('pointermove', onPointerMove, true);
    el.addEventListener('pointerup', onPointerUp, true);
    el.addEventListener('pointercancel', onPointerCancel, true);
    el.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true });
    el.addEventListener('contextmenu', onContextMenuCapture, true);
  };

  const stopWatch = watch(containerRef, (el) => {
    attach(el);
  }, { immediate: true });

  if (getCurrentScope()) {
    onScopeDispose(() => {
      stopWatch();
      detach();
    });
  }

  return {
    isDragSelecting: readonly(isDragSelecting),
    cancel,
    consumeSwallowNextClick,
  };
}
