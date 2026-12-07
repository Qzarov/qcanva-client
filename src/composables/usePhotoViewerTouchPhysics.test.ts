// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, reactive, ref } from 'vue';
import { usePhotoViewerTouchPhysics } from './usePhotoViewerTouchPhysics';

function stubMatchMedia(matching: Set<string>): void {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: matching.has(query),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
}

function mkTouch(target: EventTarget, x: number, y: number, identifier = 1): Touch {
  return {
    identifier,
    target,
    clientX: x,
    clientY: y,
    pageX: x,
    pageY: y,
    screenX: x,
    screenY: y,
    radiusX: 1,
    radiusY: 1,
    rotationAngle: 0,
    force: 1,
  } as Touch;
}

function fireTouch(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  touches: Touch[],
  changedTouches: Touch[] = touches,
): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'touches', { value: touches });
  Object.defineProperty(ev, 'changedTouches', { value: changedTouches });
  Object.defineProperty(ev, 'targetTouches', { value: touches });
  target.dispatchEvent(ev);
  return ev;
}

describe('usePhotoViewerTouchPhysics', () => {
  let clock = 2000;
  let haptics: string[] = [];
  const onHaptic = (e: Event) => {
    haptics.push((e as CustomEvent<{ kind: string }>).detail?.kind ?? '');
  };

  beforeEach(() => {
    vi.useFakeTimers();
    clock = 2000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    haptics = [];
    window.addEventListener('qspace:haptic', onHaptic);
    stubMatchMedia(new Set());
  });

  afterEach(() => {
    window.removeEventListener('qspace:haptic', onHaptic);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  function createHarness(opts: { hasPrev?: boolean; hasNext?: boolean; canZoom?: boolean } = {}) {
    const stage = document.createElement('div');
    Object.defineProperty(stage, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(stage, 'clientHeight', { value: 700, configurable: true });
    document.body.appendChild(stage);

    const zoom = reactive({ scale: 1, x: 0, y: 0 });
    const onZoomUpgrade = vi.fn();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onClose = vi.fn();
    const onGestureSuppressClick = vi.fn();

    const frame = { cx: 200, cy: 350, width: 400, height: 300, stageWidth: 400, stageHeight: 700 };
    const clampPan = () => {
      if (zoom.scale <= 1) {
        zoom.x = 0;
        zoom.y = 0;
        return;
      }
      const limitX = Math.max(0, (frame.width * zoom.scale - frame.stageWidth) / 2);
      const limitY = Math.max(0, (frame.height * zoom.scale - frame.stageHeight) / 2);
      zoom.x = Math.min(limitX, Math.max(-limitX, zoom.x));
      zoom.y = Math.min(limitY, Math.max(-limitY, zoom.y));
    };
    const zoomAt = (scale: number, px: number, py: number) => {
      const next = Math.min(6, Math.max(1, scale));
      const ratio = next / zoom.scale;
      zoom.x = px - frame.cx - ratio * (px - frame.cx - zoom.x);
      zoom.y = py - frame.cy - ratio * (py - frame.cy - zoom.y);
      zoom.scale = next;
      clampPan();
      if (zoom.scale > 1.05) onZoomUpgrade();
    };
    const resetZoom = () => {
      zoom.scale = 1;
      zoom.x = 0;
      zoom.y = 0;
    };

    const scope = effectScope();
    const physics = scope.run(() =>
      usePhotoViewerTouchPhysics({
        stageEl: ref<HTMLElement | null>(stage),
        zoom,
        canZoom: () => opts.canZoom ?? true,
        hasPrev: () => opts.hasPrev ?? true,
        hasNext: () => opts.hasNext ?? true,
        getImageFrame: () => frame,
        clampPan,
        zoomAt,
        resetZoom,
        onZoomUpgrade,
        onPrev,
        onNext,
        onClose,
        onGestureSuppressClick,
      }),
    )!;

    return { stage, zoom, physics, scope, onZoomUpgrade, onPrev, onNext, onClose, onGestureSuppressClick };
  }

  it('handles 2-finger pinch-to-zoom (1x..4x), rubber-bands below 1x (0.85..1x), and snaps back to 1x on release', () => {
    const h = createHarness();

    // Start pinch with 100px finger separation around (240, 350)
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 190, 350, 1), mkTouch(h.stage, 290, 350, 2)]);
    expect(h.physics.mode.value).toBe('pinch');

    // Spread to 250px -> 2.5x zoom
    clock += 16;
    const moveOut = fireTouch(h.stage, 'touchmove', [mkTouch(h.stage, 115, 350, 1), mkTouch(h.stage, 365, 350, 2)]);
    expect(moveOut.defaultPrevented).toBe(true);
    expect(h.zoom.scale).toBeCloseTo(2.5, 2);
    expect(h.onZoomUpgrade).toHaveBeenCalled();

    // Spread very wide -> clamped to 4x
    clock += 16;
    fireTouch(h.stage, 'touchmove', [mkTouch(h.stage, -100, 350, 1), mkTouch(h.stage, 600, 350, 2)]);
    expect(h.zoom.scale).toBe(4);

    // Pinch tightly below 1x -> rubber-band stays in [0.85, 1)
    clock += 16;
    fireTouch(h.stage, 'touchmove', [mkTouch(h.stage, 230, 350, 1), mkTouch(h.stage, 250, 350, 2)]);
    expect(h.zoom.scale).toBeGreaterThanOrEqual(0.85);
    expect(h.zoom.scale).toBeLessThan(1);

    // Release both fingers -> springs back smoothly to 1x
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 230, 350, 1), mkTouch(h.stage, 250, 350, 2)]);
    expect(h.zoom.scale).toBe(1);
    expect(h.zoom.x).toBe(0);
    expect(h.zoom.y).toBe(0);
    expect(h.physics.mode.value).toBe('settling');
    expect(h.physics.mediaTransformStyle.value.transition).toContain('250ms cubic-bezier(0.22, 1.15, 0.36, 1)');

    vi.advanceTimersByTime(250);
    expect(h.physics.mode.value).toBe('idle');
    h.scope.stop();
  });

  it('toggles 1x <-> 2.5x on touch double-tap with selection haptic and supports clamped 1-finger pan when zoomed', () => {
    const h = createHarness();

    // Tap 1 at (260, 350)
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 260, 350, 1)]);
    clock += 50;
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 260, 350, 1)]);
    expect(h.zoom.scale).toBe(1);

    // Tap 2 within 300ms -> zooms to 2.5x anchored around (260, 350)
    clock += 120;
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 262, 348, 1)]);
    clock += 40;
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 262, 348, 1)]);
    expect(h.zoom.scale).toBe(2.5);
    expect(h.zoom.x).toBeLessThan(0); // anchored right of center shifts image left
    expect(haptics).toEqual(['selection']);
    expect(h.physics.shouldIgnoreDblClick()).toBe(true);

    // 1-finger pan while zoomed > 1.02 moves within clamp bounds without triggering swipe-x/dismiss
    vi.advanceTimersByTime(250);
    clock += 300;
    const startZoomX = h.zoom.x;
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 200, 350, 1)]);
    clock += 16;
    fireTouch(h.stage, 'touchmove', [mkTouch(h.stage, 250, 350, 1)]);
    expect(h.physics.mode.value).toBe('pan');
    expect(h.zoom.x).toBeGreaterThan(startZoomX);
    expect(h.onPrev).not.toHaveBeenCalled();
    expect(h.onClose).not.toHaveBeenCalled();
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 250, 350, 1)]);

    // Double-tap again resets back to 1x
    clock += 400;
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 200, 350, 1)]);
    clock += 40;
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 200, 350, 1)]);
    clock += 100;
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 200, 350, 1)]);
    clock += 40;
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 200, 350, 1)]);
    expect(h.zoom.scale).toBe(1);
    expect(haptics).toEqual(['selection', 'selection']);
    h.scope.stop();
  });

  it('tracks 1-finger vertical swipe-to-dismiss 1:1, fades scrim & chrome, and dismisses with confirm haptic or springs back', () => {
    const h = createHarness();

    // Drag down 50px (below 92px and slow) -> springs back
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 200, 300, 1)]);
    clock += 100;
    fireTouch(h.stage, 'touchmove', [mkTouch(h.stage, 210, 350, 1)]);
    expect(h.physics.mode.value).toBe('dismiss');
    expect(h.physics.dismissX.value).toBeCloseTo(2.8, 2);
    expect(h.physics.dismissY.value).toBe(50);
    expect(h.physics.dismissScale.value).toBeCloseTo(1 - 50 / 900, 4);
    expect(h.physics.backdropAlpha.value).toBeCloseTo(1 - 50 / 340, 3);
    expect(h.physics.chromeOpacity.value).toBeLessThan(1);
    expect(h.physics.mediaTransformStyle.value.transition).toBe('none');

    clock += 120; // stale hold -> vy = 0
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 210, 350, 1)]);
    expect(h.onClose).not.toHaveBeenCalled();
    expect(haptics).toEqual([]);
    expect(h.physics.mode.value).toBe('settling');
    expect(h.physics.mediaTransformStyle.value.transition).toContain('250ms cubic-bezier(0.22, 1.15, 0.36, 1)');
    vi.advanceTimersByTime(250);
    expect(h.physics.mode.value).toBe('idle');

    // Drag down 120px (> 92px) -> confirms haptic & closes
    clock += 100;
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 200, 300, 1)]);
    clock += 30;
    fireTouch(h.stage, 'touchmove', [mkTouch(h.stage, 200, 420, 1)]);
    clock += 16;
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 200, 420, 1)]);

    expect(haptics).toEqual(['confirm']);
    expect(h.physics.mode.value).toBe('dismissing');
    vi.advanceTimersByTime(200);
    expect(h.onClose).toHaveBeenCalledTimes(1);
    h.scope.stop();
  });

  it('handles 1-finger horizontal swipe with 0.25x edge rubber-band and tick haptic navigation', () => {
    const h = createHarness({ hasPrev: false, hasNext: true });

    // Swipe right at first item (hasPrev = false) -> 0.25x rubber-band & spring back
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 150, 350, 1)]);
    clock += 16;
    fireTouch(h.stage, 'touchmove', [mkTouch(h.stage, 230, 352, 1)]); // dx = +80
    expect(h.physics.mode.value).toBe('swipe-x');
    expect(h.physics.swipeX.value).toBeCloseTo(20, 2); // 80 * 0.25
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 230, 352, 1)]);
    expect(h.onPrev).not.toHaveBeenCalled();
    expect(haptics).toEqual([]);
    expect(h.physics.mode.value).toBe('settling');
    vi.advanceTimersByTime(250);

    // Swipe left (hasNext = true, dx = -70 > 56px) -> emits tick haptic & calls onNext
    clock += 100;
    fireTouch(h.stage, 'touchstart', [mkTouch(h.stage, 260, 350, 1)]);
    clock += 40;
    fireTouch(h.stage, 'touchmove', [mkTouch(h.stage, 190, 352, 1)]); // dx = -70
    expect(h.physics.swipeX.value).toBe(-70);
    clock += 16;
    fireTouch(h.stage, 'touchend', [], [mkTouch(h.stage, 190, 352, 1)]);

    expect(haptics).toEqual(['tick']);
    expect(h.onNext).toHaveBeenCalledTimes(1);
    h.scope.stop();
  });
});
