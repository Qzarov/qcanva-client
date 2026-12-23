// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import {
  estimateColumnsForTileHeight,
  getTouchDistance,
  PINCH_DEFAULT_COOLDOWN_MS,
  tileHeightForColumns,
  usePinchGridZoom,
  type PinchScalePayload,
} from './usePinchGridZoom';

function dispatchTouch(
  el: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  points: Array<{ x: number; y: number }>,
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touches = points.map((p, idx) => ({
    identifier: idx,
    clientX: p.x,
    clientY: p.y,
    target: el,
  }));
  Object.defineProperty(event, 'touches', { value: touches, configurable: true });
  el.dispatchEvent(event);
  return event;
}

describe('usePinchGridZoom', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes Euclidean distance between two touch points', () => {
    expect(getTouchDistance([])).toBe(0);
    expect(getTouchDistance([{ clientX: 0, clientY: 0 }])).toBe(0);
    expect(getTouchDistance([
      { clientX: 10, clientY: 20 },
      { clientX: 13, clientY: 24 },
    ])).toBeCloseTo(5, 5);
  });

  it('prevents default only on 2-finger touchmove, leaving 1-finger scroll native', () => {
    const el = document.createElement('div');
    const targetRef = ref<HTMLElement | null>(el);
    const onScale = vi.fn();

    const scope = effectScope();
    scope.run(() => usePinchGridZoom(targetRef, { onScale }))!;

    const singleStart = dispatchTouch(el, 'touchstart', [{ x: 100, y: 100 }]);
    const singleMove = dispatchTouch(el, 'touchmove', [{ x: 100, y: 160 }]);
    expect(singleStart.defaultPrevented).toBe(false);
    expect(singleMove.defaultPrevented).toBe(false);
    expect(onScale).not.toHaveBeenCalled();

    dispatchTouch(el, 'touchstart', [{ x: 100, y: 100 }, { x: 200, y: 100 }]);
    const pinchMove = dispatchTouch(el, 'touchmove', [{ x: 80, y: 100 }, { x: 220, y: 100 }]);
    expect(pinchMove.defaultPrevented).toBe(true);

    scope.stop();
  });

  it('throttles continuous scaling via requestAnimationFrame and exposes isPinching / cooldown', () => {
    vi.useFakeTimers();
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const el = document.createElement('div');
    const targetRef = ref<HTMLElement | null>(el);
    const scales: PinchScalePayload[] = [];
    const onPinchStart = vi.fn();
    const onPinchEnd = vi.fn();

    const scope = effectScope();
    const pinch = scope.run(() => usePinchGridZoom(targetRef, {
      onPinchStart,
      onScale: (payload) => scales.push(payload),
      onPinchEnd,
    }))!;

    expect(pinch.isPinching.value).toBe(false);
    expect(pinch.isRecentlyPinched()).toBe(false);

    dispatchTouch(el, 'touchstart', [{ x: 100, y: 100 }, { x: 200, y: 100 }]);
    expect(onPinchStart).toHaveBeenCalledTimes(1);
    expect(pinch.isPinching.value).toBe(true);
    expect(pinch.isRecentlyPinched()).toBe(true);

    // Multiple touchmoves in the same frame coalesce to the latest ratio.
    dispatchTouch(el, 'touchmove', [{ x: 90, y: 100 }, { x: 210, y: 100 }]);
    dispatchTouch(el, 'touchmove', [{ x: 50, y: 100 }, { x: 250, y: 100 }]);
    expect(scales).toHaveLength(0);
    expect(rafQueue).toHaveLength(1);

    rafQueue.shift()!(16);
    expect(scales).toHaveLength(1);
    expect(scales[0]!.ratio).toBeCloseTo(2.0, 4);

    // Lifting one finger ends the 2-finger gesture and starts cooldown.
    dispatchTouch(el, 'touchend', [{ x: 50, y: 100 }]);
    expect(onPinchEnd).toHaveBeenCalledTimes(1);
    expect(pinch.isPinching.value).toBe(false);
    expect(pinch.isRecentlyPinched()).toBe(true);

    vi.advanceTimersByTime(PINCH_DEFAULT_COOLDOWN_MS + 20);
    expect(pinch.isRecentlyPinched()).toBe(false);

    scope.stop();
  });

  it('re-anchors discrete steps across multiple levels in one continuous spread or pinch and emits tick haptics', () => {
    const el = document.createElement('div');
    const targetRef = ref<HTMLElement | null>(el);
    const steps: Array<1 | -1> = [];
    const haptics: string[] = [];
    const onHaptic = (e: Event) => haptics.push((e as CustomEvent).detail?.kind);
    window.addEventListener('qspace:haptic', onHaptic);

    const scope = effectScope();
    scope.run(() => usePinchGridZoom(targetRef, {
      onStep: (dir) => steps.push(dir),
    }))!;

    // Start at distance 100
    dispatchTouch(el, 'touchstart', [{ x: 100, y: 100 }, { x: 200, y: 100 }]);
    // Below threshold (ratio 1.15) -> no step
    dispatchTouch(el, 'touchmove', [{ x: 100, y: 100 }, { x: 215, y: 100 }]);
    expect(steps).toEqual([]);

    // Spread to 125 (ratio 1.25 >= 1.22) -> +1 and re-anchors to 125
    dispatchTouch(el, 'touchmove', [{ x: 100, y: 100 }, { x: 225, y: 100 }]);
    expect(steps).toEqual([1]);

    // Continue spreading to 160 (160 / 125 = 1.28 >= 1.22) -> second +1 step
    dispatchTouch(el, 'touchmove', [{ x: 100, y: 100 }, { x: 260, y: 100 }]);
    expect(steps).toEqual([1, 1]);

    // Pinch back together to 120 (120 / 160 = 0.75 <= 0.82) -> -1 step
    dispatchTouch(el, 'touchmove', [{ x: 100, y: 100 }, { x: 220, y: 100 }]);
    expect(steps).toEqual([1, 1, -1]);
    expect(haptics).toEqual(['tick', 'tick', 'tick']);

    dispatchTouch(el, 'touchend', []);
    window.removeEventListener('qspace:haptic', onHaptic);
    scope.stop();
  });

  it('respects reactive enabled flag, ignores modals/inputs, and detaches listeners on dispose', async () => {
    const el = document.createElement('div');
    const modal = document.createElement('div');
    modal.className = 'dashboard-modal-backdrop';
    el.appendChild(modal);

    const targetRef = ref<HTMLElement | null>(el);
    const enabled = ref(false);
    const steps: Array<1 | -1> = [];

    const addSpy = vi.spyOn(el, 'addEventListener');
    const removeSpy = vi.spyOn(el, 'removeEventListener');

    const scope = effectScope();
    scope.run(() => usePinchGridZoom(targetRef, {
      enabled,
      onStep: (dir) => steps.push(dir),
    }))!;

    expect(addSpy).toHaveBeenCalledTimes(4);

    // Disabled -> ignores pinch and does not preventDefault
    dispatchTouch(el, 'touchstart', [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    const moveDisabled = dispatchTouch(el, 'touchmove', [{ x: 0, y: 0 }, { x: 150, y: 0 }]);
    expect(moveDisabled.defaultPrevented).toBe(false);
    expect(steps).toEqual([]);

    // Enable -> ignores modal target
    enabled.value = true;
    await nextTick();
    dispatchTouch(modal, 'touchstart', [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    dispatchTouch(modal, 'touchmove', [{ x: 0, y: 0 }, { x: 150, y: 0 }]);
    expect(steps).toEqual([]);

    // Works on container (1.30x crosses 1 step of 1.22x)
    dispatchTouch(el, 'touchstart', [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    dispatchTouch(el, 'touchmove', [{ x: 0, y: 0 }, { x: 130, y: 0 }]);
    expect(steps).toEqual([1]);

    // Scope dispose removes all 4 listeners
    scope.stop();
    expect(removeSpy).toHaveBeenCalledTimes(4);

    dispatchTouch(el, 'touchstart', [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    dispatchTouch(el, 'touchmove', [{ x: 0, y: 0 }, { x: 200, y: 0 }]);
    expect(steps).toEqual([1]);
  });

  it('steps through multiple columns in a single fast spread or pinch proportional to log2(dist / startDist)', () => {
    const el = document.createElement('div');
    const targetRef = ref<HTMLElement | null>(el);
    const steps: Array<1 | -1> = [];

    const scope = effectScope();
    scope.run(() => usePinchGridZoom(targetRef, {
      onStep: (dir) => steps.push(dir),
    }))!;

    // Start at distance 100, jump straight to 200 (log2(2) = 1.0 -> 3 steps of log2(1.22) ≈ 0.287)
    dispatchTouch(el, 'touchstart', [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    dispatchTouch(el, 'touchmove', [{ x: 0, y: 0 }, { x: 200, y: 0 }]);
    expect(steps).toEqual([1, 1, 1]);

    // Pinch back straight to 50 in the same gesture (log2(0.5) = -1.0 -> steps back through 0 down to -3)
    steps.length = 0;
    dispatchTouch(el, 'touchmove', [{ x: 0, y: 0 }, { x: 50, y: 0 }]);
    expect(steps.length).toBeGreaterThanOrEqual(5);
    expect(steps.every((d) => d === -1)).toBe(true);

    dispatchTouch(el, 'touchend', []);
    scope.stop();
  });

  it('keeps cooldown active while one finger remains down and refreshes on final touchend', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    const targetRef = ref<HTMLElement | null>(el);
    const scope = effectScope();
    const pinch = scope.run(() => usePinchGridZoom(targetRef, { onStep: () => {} }))!;

    dispatchTouch(el, 'touchstart', [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    dispatchTouch(el, 'touchmove', [{ x: 0, y: 0 }, { x: 140, y: 0 }]);
    // One finger lifts, one stays down
    dispatchTouch(el, 'touchend', [{ x: 0, y: 0 }]);
    vi.advanceTimersByTime(250);
    // Remaining finger jitters slightly -> refreshes cooldown
    dispatchTouch(el, 'touchmove', [{ x: 4, y: 0 }]);
    vi.advanceTimersByTime(250);
    expect(pinch.isRecentlyPinched()).toBe(true);

    // Final finger lifts -> cooldown starts fresh
    dispatchTouch(el, 'touchend', []);
    expect(pinch.isRecentlyPinched()).toBe(true);
    vi.advanceTimersByTime(PINCH_DEFAULT_COOLDOWN_MS + 10);
    expect(pinch.isRecentlyPinched()).toBe(false);

    scope.stop();
  });

  it('round-trips mobile column counts 1..6 cleanly via tileHeightForColumns and estimateColumnsForTileHeight', () => {
    const phoneW = 390;
    const gap = 2;
    for (let cols = 1; cols <= 6; cols += 1) {
      const h = tileHeightForColumns(cols, phoneW, gap, 56, 300);
      expect(estimateColumnsForTileHeight(h, phoneW, gap, 14)).toBe(cols);
    }
  });
});
