// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { useDrawerSwipePhysics } from './useDrawerSwipePhysics';

function fireTouch(
  el: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  points: Array<{ x: number; y: number }>,
): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'touches', {
    value: points.map((p, idx) => ({ identifier: idx, clientX: p.x, clientY: p.y, target: el })),
    configurable: true,
  });
  el.dispatchEvent(ev);
  return ev;
}

describe('useDrawerSwipePhysics', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('tracks 1:1 left-edge swipe-to-open, interpolates backdrop opacity, and opens past 40% threshold with tick haptic', () => {
    const el = document.createElement('div');
    const hostRef = ref<HTMLElement | null>(el);
    const isOpen = ref(false);
    const onOpen = vi.fn(() => { isOpen.value = true; });
    const onClose = vi.fn(() => { isOpen.value = false; });

    const haptics: string[] = [];
    const onHaptic = (e: Event) => haptics.push((e as CustomEvent).detail?.kind);
    window.addEventListener('qspace:haptic', onHaptic);

    const scope = effectScope();
    const swipe = scope.run(() => useDrawerSwipePhysics(hostRef, {
      enabled: true,
      isOpen,
      getDrawerWidth: () => 280,
      onOpen,
      onClose,
    }))!;

    // Starting outside left edge (> 24px) does not trigger open swipe
    fireTouch(el, 'touchstart', [{ x: 60, y: 200 }]);
    fireTouch(el, 'touchmove', [{ x: 200, y: 200 }]);
    expect(swipe.isDragging.value).toBe(false);
    fireTouch(el, 'touchend', []);

    // Starting inside left edge (x <= 24px) tracks finger 1:1
    fireTouch(el, 'touchstart', [{ x: 12, y: 200 }]);
    const moveEv = fireTouch(el, 'touchmove', [{ x: 152, y: 205 }]); // dx = 140 => 50% of 280px
    expect(moveEv.defaultPrevented).toBe(true);
    expect(swipe.isDragging.value).toBe(true);
    expect(swipe.dragMode.value).toBe('open');
    expect(swipe.dragTranslateX.value).toBe(-140);
    expect(swipe.dragProgress.value).toBeCloseTo(0.5, 2);
    expect(swipe.hostStyle.value?.['--drawer-drag-x']).toBe('-140px');

    fireTouch(el, 'touchend', []);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(haptics).toEqual(['tick']);
    expect(swipe.isDragging.value).toBe(false);

    window.removeEventListener('qspace:haptic', onHaptic);
    scope.stop();
  });

  it('opts into rightward content swipes without taking vertical scroll, opposite gestures or the right edge', () => {
    const host = document.createElement('div');
    const tile = document.createElement('button');
    host.append(tile);
    const scope = effectScope();
    const onOpen = vi.fn();
    const allow = vi.fn(() => false);
    const swipe = scope.run(() => useDrawerSwipePhysics(ref(host), {
      isOpen: false, canOpenFromContent: allow, getDrawerWidth: () => 280, onOpen, onClose: vi.fn(),
    }))!;
    const drag = (x: number, dx: number, dy = 0) => {
      fireTouch(tile, 'touchstart', [{ x, y: 100 }]);
      return fireTouch(tile, 'touchmove', [{ x: x + dx, y: 100 + dy }]);
    };
    expect(drag(100, 145).defaultPrevented).toBe(false);
    fireTouch(tile, 'touchend', []);
    allow.mockReturnValue(true);
    expect(drag(100, 8, 60).defaultPrevented).toBe(false);
    fireTouch(tile, 'touchend', []);
    expect(drag(220, -90).defaultPrevented).toBe(false);
    // Returning the finger to the right while closing the chat gesture cannot start a second drawer.
    expect(fireTouch(tile, 'touchmove', [{ x: 380, y: 100 }]).defaultPrevented).toBe(false);
    fireTouch(tile, 'touchend', []);
    expect(drag(window.innerWidth - 20, 16).defaultPrevented).toBe(false);
    fireTouch(tile, 'touchend', []);
    expect(onOpen).not.toHaveBeenCalled();

    expect(drag(100, 140, 5).defaultPrevented).toBe(true);
    expect(swipe.dragTranslateX.value).toBe(-140);
    fireTouch(tile, 'touchend', []);
    expect(onOpen).toHaveBeenCalledOnce();
    scope.stop();
  });

  it('leaves horizontal scrollers, scrubbers and pinch gestures in charge inside content', () => {
    const host = document.createElement('div');
    const rail = document.createElement('div');
    const tile = document.createElement('span');
    document.body.append(host);
    host.append(rail);
    rail.append(tile);
    Object.defineProperties(rail, { scrollWidth: { value: 420 }, clientWidth: { value: 200 } });
    rail.style.overflowX = 'auto';
    const scope = effectScope();
    const onOpen = vi.fn();
    scope.run(() => useDrawerSwipePhysics(ref(host), {
      isOpen: false, canOpenFromContent: () => true, onOpen, onClose: vi.fn(),
    }));
    function swipe(pinch = false) {
      fireTouch(tile, 'touchstart', [{ x: 95, y: 100 }]);
      if (pinch) fireTouch(tile, 'touchstart', [{ x: 95, y: 100 }, { x: 60, y: 150 }]);
      const result = fireTouch(tile, 'touchmove', [{ x: 255, y: 101 }]);
      fireTouch(tile, 'touchend', []);
      return result.defaultPrevented;
    }
    expect(swipe()).toBe(false);
    rail.style.overflowX = 'hidden';
    expect(getComputedStyle(rail).overflowX).toBe('hidden');
    rail.dataset.testid = 'scrubber';
    expect(swipe()).toBe(false);
    delete rail.dataset.testid;
    expect(swipe(true)).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
    expect(swipe()).toBe(true);
    expect(onOpen).toHaveBeenCalledOnce();
    scope.stop();
    host.remove();
  });

  it('tracks 1:1 swipe-left-to-close and snaps open or closed based on velocity / 40% threshold', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    const hostRef = ref<HTMLElement | null>(el);
    const isOpen = ref(true);
    const onOpen = vi.fn();
    const onClose = vi.fn(() => { isOpen.value = false; });

    const haptics: string[] = [];
    const onHaptic = (e: Event) => haptics.push((e as CustomEvent).detail?.kind);
    window.addEventListener('qspace:haptic', onHaptic);

    const scope = effectScope();
    const swipe = scope.run(() => useDrawerSwipePhysics(hostRef, {
      enabled: true,
      isOpen,
      getDrawerWidth: () => 280,
      onOpen,
      onClose,
    }))!;

    // Slow short drag (dx = -50 < 40% of 280, low velocity) -> stays open
    vi.setSystemTime(1000);
    fireTouch(el, 'touchstart', [{ x: 240, y: 200 }]);
    vi.setSystemTime(1300);
    fireTouch(el, 'touchmove', [{ x: 190, y: 202 }]);
    expect(swipe.isDragging.value).toBe(true);
    expect(swipe.dragMode.value).toBe('close');
    expect(swipe.dragTranslateX.value).toBe(-50);
    fireTouch(el, 'touchend', []);
    expect(onClose).not.toHaveBeenCalled();

    // Fast flick left (dx = -40 in 40ms => vx = -1.0 px/ms < -0.45) -> snaps closed!
    vi.setSystemTime(2000);
    fireTouch(el, 'touchstart', [{ x: 240, y: 200 }]);
    vi.setSystemTime(2040);
    fireTouch(el, 'touchmove', [{ x: 200, y: 200 }]);
    fireTouch(el, 'touchend', []);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(haptics).toEqual(['tick']);

    window.removeEventListener('qspace:haptic', onHaptic);
    scope.stop();
  });

  it('ignores vertical scroll gestures, suppresses open when canOpen returns false, and detaches listeners on dispose', () => {
    const el = document.createElement('div');
    const hostRef = ref<HTMLElement | null>(el);
    const isOpen = ref(false);
    const canOpen = vi.fn(() => false);
    const onOpen = vi.fn();
    const onClose = vi.fn();

    const removeSpy = vi.spyOn(el, 'removeEventListener');

    const scope = effectScope();
    const swipe = scope.run(() => useDrawerSwipePhysics(hostRef, {
      enabled: true,
      isOpen,
      canOpen,
      onOpen,
      onClose,
    }))!;

    // Suppressed by canOpen() === false
    fireTouch(el, 'touchstart', [{ x: 10, y: 200 }]);
    fireTouch(el, 'touchmove', [{ x: 180, y: 200 }]);
    expect(swipe.isDragging.value).toBe(false);
    fireTouch(el, 'touchend', []);

    // Vertical scroll gesture is not hijacked
    canOpen.mockReturnValue(true);
    fireTouch(el, 'touchstart', [{ x: 10, y: 200 }]);
    const vertEv = fireTouch(el, 'touchmove', [{ x: 18, y: 260 }]);
    expect(vertEv.defaultPrevented).toBe(false);
    expect(swipe.isDragging.value).toBe(false);
    fireTouch(el, 'touchend', []);

    scope.stop();
    expect(removeSpy).toHaveBeenCalledTimes(4);
  });

  it('ignores edge-swipe starting inside PhotoViewer, UiModal, ExplorerContextMenu, and DriveFileProperties overlays', () => {
    const host = document.createElement('div');
    const pv = document.createElement('div');
    pv.className = 'pv';
    pv.setAttribute('data-photo-viewer', '');
    const modal = document.createElement('div');
    modal.className = 'ui-modal-backdrop';
    const ctx = document.createElement('div');
    ctx.className = 'explorer-ctx-menu';
    const propsSheet = document.createElement('div');
    propsSheet.className = 'drive-properties-backdrop';
    host.append(pv, modal, ctx, propsSheet);

    const hostRef = ref<HTMLElement | null>(host);
    const isOpen = ref(false);
    const onOpen = vi.fn();
    const onClose = vi.fn();

    const scope = effectScope();
    const swipe = scope.run(() => useDrawerSwipePhysics(hostRef, {
      enabled: true,
      isOpen,
      getDrawerWidth: () => 280,
      onOpen,
      onClose,
    }))!;

    for (const overlay of [pv, modal, ctx, propsSheet]) {
      fireTouch(overlay, 'touchstart', [{ x: 10, y: 200 }]);
      const moveEv = fireTouch(overlay, 'touchmove', [{ x: 180, y: 200 }]);
      expect(moveEv.defaultPrevented).toBe(false);
      expect(swipe.isDragging.value).toBe(false);
      fireTouch(overlay, 'touchend', []);
    }

    expect(onOpen).not.toHaveBeenCalled();
    scope.stop();
  });
});
