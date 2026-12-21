import { onBeforeUnmount, ref } from 'vue';
import { COARSE_POINTER, matchesMedia } from './layoutMedia';
import { emitQSpaceHaptic } from './usePinchGridZoom';
import { isPointerAllowedForElement } from '../ui/topLayerGuard';

const IGNORED_CONTROLS = '.card-manage, .card-menu, .card-pin, .card-folder-jump, .exp-row-more-btn, .exp-row-menu-btn, .album-pill, .space-overview-share-btn, input, textarea, select, [contenteditable="true"]';
const TOUCH_CONTEXTMENU_GUARD_MS = 1600;

export function useDashboardLongPress(options: {
  enabled: boolean;
  toggleSelected: (key: string) => void;
  excludeContainerSelector?: string;
}) {
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  const longPressStart = ref<{ x: number; y: number } | null>(null);
  let swallowNextClick = false;
  let lastPointerType = '';
  let lastTouchDownAt = 0;

  const isExcluded = (el: HTMLElement | null): boolean => {
    if (!el || !options.excludeContainerSelector) return false;
    return Boolean(el.closest(options.excludeContainerSelector));
  };

  const cancelLongPress = () => {
    if (longPressTimer) clearTimeout(longPressTimer);
    longPressTimer = null;
    longPressStart.value = null;
  };

  const onSelectionPointerDown = (event: PointerEvent) => {
    lastPointerType = event.pointerType || '';
    swallowNextClick = false;
    if (!options.enabled || event.pointerType === 'mouse') {
      cancelLongPress();
      return;
    }
    if (event.pointerType !== 'touch' && !matchesMedia(COARSE_POINTER)) return;
    if (event.isPrimary === false) {
      cancelLongPress();
      return;
    }
    lastTouchDownAt = Date.now();
    const target = event.target as HTMLElement | null;
    if (!target || target.closest(IGNORED_CONTROLS) || isExcluded(target)) return;
    const card = target.closest<HTMLElement>('[data-select-key]');
    if (!card || isExcluded(card)) return;
    if (!isPointerAllowedForElement(card, event)) return;
    cancelLongPress();
    longPressStart.value = { x: event.clientX, y: event.clientY };
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      swallowNextClick = true;
      const key = card.dataset.selectKey;
      if (key) options.toggleSelected(key);
      emitQSpaceHaptic('longPress');
      navigator.vibrate?.(10);
    }, 400);
  };

  const onSelectionPointerMove = (event: PointerEvent) => {
    if (longPressStart.value && Math.hypot(event.clientX - longPressStart.value.x, event.clientY - longPressStart.value.y) > 9) {
      cancelLongPress();
    }
  };

  const onSelectionContextMenu = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (!target || isExcluded(target)) return;
    if (!target.closest('[data-select-key]')) return;
    const isTouchCtx = lastPointerType !== 'mouse'
      && lastTouchDownAt > 0
      && Date.now() - lastTouchDownAt < TOUCH_CONTEXTMENU_GUARD_MS;
    if (swallowNextClick || longPressTimer || isTouchCtx) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const consumeSwallowNextClick = () => {
    if (!swallowNextClick) return false;
    swallowNextClick = false;
    return true;
  };

  onBeforeUnmount(cancelLongPress);
  return { cancelLongPress, onSelectionPointerDown, onSelectionPointerMove, onSelectionContextMenu, consumeSwallowNextClick };
}
