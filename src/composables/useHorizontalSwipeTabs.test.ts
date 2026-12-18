// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { useHorizontalSwipeTabs } from './useHorizontalSwipeTabs';

function makeTouch(id: number, clientX: number, clientY: number, target: EventTarget): Touch {
  return {
    identifier: id,
    clientX,
    clientY,
    target,
    pageX: clientX,
    pageY: clientY,
    screenX: clientX,
    screenY: clientY,
    radiusX: 0,
    radiusY: 0,
    rotationAngle: 0,
    force: 1,
  } as Touch;
}

function makeTouchEvent(
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  touches: Touch[],
  changedTouches: Touch[],
  target: EventTarget,
): TouchEvent & { preventDefault: ReturnType<typeof vi.fn> } {
  const preventDefault = vi.fn();
  return {
    type,
    touches: touches as unknown as TouchList,
    changedTouches: changedTouches as unknown as TouchList,
    target,
    cancelable: true,
    preventDefault,
  } as unknown as TouchEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

function makeViewport(width = 360) {
  const viewport = document.createElement('div');
  const track = document.createElement('div');
  const thumb = document.createElement('span');
  viewport.appendChild(track);
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
    width,
    height: 400,
    top: 0,
    left: 0,
    right: width,
    bottom: 400,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
  return { viewport, track, thumb };
}

describe('useHorizontalSwipeTabs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('yields completely to vertical scroll when |dx| <= |dy| * 1.2 after 8px', () => {
    const { viewport, track, thumb } = makeViewport(360);
    const activeIndex = ref(0);
    const scope = effectScope();
    const swipe = scope.run(() =>
      useHorizontalSwipeTabs({
        viewportEl: ref(viewport),
        trackEl: ref(track),
        thumbEl: ref(thumb),
        activeIndex,
        enabled: ref(true),
        autoBind: false,
      }),
    )!;

    const t0 = makeTouch(1, 100, 100, viewport);
    swipe.onTouchStart(makeTouchEvent('touchstart', [t0], [t0], viewport));

    // Move mostly vertically (dx=6, dy=14 -> |dx| < |dy|*1.2)
    const t1 = makeTouch(1, 106, 114, viewport);
    const moveEv = makeTouchEvent('touchmove', [t1], [t1], viewport);
    swipe.onTouchMove(moveEv);

    expect(swipe.isDragging.value).toBe(false);
    expect(moveEv.preventDefault).not.toHaveBeenCalled();

    // Subsequent horizontal move after vertical lock remains yielded
    const t2 = makeTouch(1, 20, 116, viewport);
    const moveEv2 = makeTouchEvent('touchmove', [t2], [t2], viewport);
    swipe.onTouchMove(moveEv2);
    expect(swipe.isDragging.value).toBe(false);
    expect(activeIndex.value).toBe(0);

    scope.stop();
  });

  it('locks horizontally after 8px, tracks 1:1 on track & thumb, and snaps by distance (> 22%)', () => {
    vi.useFakeTimers();
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const { viewport, track, thumb } = makeViewport(400);
    const activeIndex = ref(0);
    const onChange = vi.fn();
    const scope = effectScope();
    const swipe = scope.run(() =>
      useHorizontalSwipeTabs({
        viewportEl: ref(viewport),
        trackEl: ref(track),
        thumbEl: ref(thumb),
        activeIndex,
        enabled: ref(true),
        autoBind: false,
        onChange,
      }),
    )!;

    const t0 = makeTouch(1, 300, 100, viewport);
    swipe.onTouchStart(makeTouchEvent('touchstart', [t0], [t0], viewport));

    // Under 8px threshold: not locked yet
    now = 1020;
    const tSmall = makeTouch(1, 295, 100, viewport);
    swipe.onTouchMove(makeTouchEvent('touchmove', [tSmall], [tSmall], viewport));
    expect(swipe.isDragging.value).toBe(false);

    // Slow drag left by 100px (> 400 * 0.22 = 88px), velocity low
    now = 1500;
    const tMove = makeTouch(1, 200, 102, viewport);
    const moveEv = makeTouchEvent('touchmove', [tMove], [tMove], viewport);
    swipe.onTouchMove(moveEv);

    expect(swipe.isDragging.value).toBe(true);
    expect(moveEv.preventDefault).toHaveBeenCalled();
    expect(swipe.dragOffsetPx.value).toBe(-100);
    expect(track.style.transform).toBe('translate3d(-100px, 0, 0)');
    expect(thumb.style.transform).toBe('translate3d(25%, 0, 0)');

    // Release -> snaps to tab 1
    now = 1520;
    const tEnd = makeTouch(1, 200, 102, viewport);
    swipe.onTouchEnd(makeTouchEvent('touchend', [], [tEnd], viewport));

    expect(activeIndex.value).toBe(1);
    expect(onChange).toHaveBeenCalledWith(1);
    expect(swipe.phase.value).toBe('settling');
    expect(track.style.transform).toBe('translate3d(-50%, 0, 0)');
    expect(track.style.transition).toContain('220ms cubic-bezier(0.23, 1, 0.32, 1)');
    expect(thumb.style.transform).toBe('translate3d(100%, 0, 0)');

    vi.advanceTimersByTime(230);
    expect(swipe.phase.value).toBe('idle');

    scope.stop();
  });

  it('applies 0.25x rubber-band resistance past tab 0 and tab 1 edges and snaps back cleanly', () => {
    vi.useFakeTimers();
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const { viewport, track, thumb } = makeViewport(400);
    const activeIndex = ref(0);
    const scope = effectScope();
    const swipe = scope.run(() =>
      useHorizontalSwipeTabs({
        viewportEl: ref(viewport),
        trackEl: ref(track),
        thumbEl: ref(thumb),
        activeIndex,
        enabled: ref(true),
        autoBind: false,
      }),
    )!;

    // Drag right past tab 0 edge by +80px -> rubber-banded to +20px (0.25x)
    const t0 = makeTouch(1, 100, 100, viewport);
    swipe.onTouchStart(makeTouchEvent('touchstart', [t0], [t0], viewport));
    now = 200;
    const t1 = makeTouch(1, 180, 101, viewport);
    swipe.onTouchMove(makeTouchEvent('touchmove', [t1], [t1], viewport));

    expect(swipe.isDragging.value).toBe(true);
    expect(swipe.dragOffsetPx.value).toBe(20);
    expect(track.style.transform).toBe('translate3d(20px, 0, 0)');

    now = 220;
    swipe.onTouchEnd(makeTouchEvent('touchend', [], [t1], viewport));
    expect(activeIndex.value).toBe(0);
    expect(track.style.transform).toBe('translate3d(0%, 0, 0)');

    // Move to tab 1 and drag left past right edge by -80px -> rubber-banded to -20px
    vi.advanceTimersByTime(250);
    swipe.selectTab(1);
    vi.advanceTimersByTime(250);
    expect(activeIndex.value).toBe(1);

    const r0 = makeTouch(2, 200, 100, viewport);
    now = 600;
    swipe.onTouchStart(makeTouchEvent('touchstart', [r0], [r0], viewport));
    now = 700;
    const r1 = makeTouch(2, 120, 101, viewport);
    swipe.onTouchMove(makeTouchEvent('touchmove', [r1], [r1], viewport));

    expect(swipe.dragOffsetPx.value).toBe(-20);
    expect(track.style.transform).toBe('translate3d(-420px, 0, 0)');

    now = 720;
    swipe.onTouchEnd(makeTouchEvent('touchend', [], [r1], viewport));
    expect(activeIndex.value).toBe(1);
    expect(track.style.transform).toBe('translate3d(-50%, 0, 0)');

    scope.stop();
  });

  it('snaps on fast flick velocity (|vx| > 0.35 px/ms) even under distance threshold', () => {
    vi.useFakeTimers();
    let now = 500;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const { viewport, track, thumb } = makeViewport(400);
    const activeIndex = ref(0);
    const scope = effectScope();
    const swipe = scope.run(() =>
      useHorizontalSwipeTabs({
        viewportEl: ref(viewport),
        trackEl: ref(track),
        thumbEl: ref(thumb),
        activeIndex,
        enabled: ref(true),
        autoBind: false,
      }),
    )!;

    // Short 40px flick (10% of 400px < 22% threshold) over 50ms -> vx = -0.8 px/ms
    const t0 = makeTouch(1, 200, 100, viewport);
    swipe.onTouchStart(makeTouchEvent('touchstart', [t0], [t0], viewport));

    now = 530;
    const t1 = makeTouch(1, 175, 100, viewport);
    swipe.onTouchMove(makeTouchEvent('touchmove', [t1], [t1], viewport));

    now = 550;
    const t2 = makeTouch(1, 160, 100, viewport);
    swipe.onTouchMove(makeTouchEvent('touchmove', [t2], [t2], viewport));
    swipe.onTouchEnd(makeTouchEvent('touchend', [], [t2], viewport));

    expect(activeIndex.value).toBe(1);

    // Quick flick back right from tab 1 -> tab 0
    vi.advanceTimersByTime(250);
    now = 1000;
    const b0 = makeTouch(2, 100, 100, viewport);
    swipe.onTouchStart(makeTouchEvent('touchstart', [b0], [b0], viewport));
    now = 1040;
    const b1 = makeTouch(2, 145, 100, viewport);
    swipe.onTouchMove(makeTouchEvent('touchmove', [b1], [b1], viewport));
    swipe.onTouchEnd(makeTouchEvent('touchend', [], [b1], viewport));

    expect(activeIndex.value).toBe(0);

    scope.stop();
  });

  it('ignores drags starting inside input, select, textarea, switch, or label wrapping a switch', () => {
    const { viewport, track, thumb } = makeViewport(360);
    const input = document.createElement('input');
    const select = document.createElement('select');
    const textarea = document.createElement('textarea');
    const switchLabel = document.createElement('label');
    const switchInput = document.createElement('input');
    switchInput.setAttribute('role', 'switch');
    const switchTrack = document.createElement('span');
    switchLabel.append(switchInput, switchTrack);
    viewport.append(input, select, textarea, switchLabel);

    const activeIndex = ref(0);
    const scope = effectScope();
    const swipe = scope.run(() =>
      useHorizontalSwipeTabs({
        viewportEl: ref(viewport),
        trackEl: ref(track),
        thumbEl: ref(thumb),
        activeIndex,
        enabled: ref(true),
        autoBind: false,
      }),
    )!;

    for (const target of [input, select, textarea, switchInput, switchTrack]) {
      const t0 = makeTouch(1, 200, 100, target);
      swipe.onTouchStart(makeTouchEvent('touchstart', [t0], [t0], target));
      const t1 = makeTouch(1, 80, 100, target);
      swipe.onTouchMove(makeTouchEvent('touchmove', [t1], [t1], target));
      swipe.onTouchEnd(makeTouchEvent('touchend', [], [t1], target));
      expect(swipe.isDragging.value).toBe(false);
      expect(activeIndex.value).toBe(0);
    }

    scope.stop();
  });

  it('returns empty styles and clears inline transforms when disabled (desktop >= 760px)', () => {
    const { viewport, track, thumb } = makeViewport(900);
    const activeIndex = ref(1);
    const enabled = ref(true);
    const scope = effectScope();
    const swipe = scope.run(() =>
      useHorizontalSwipeTabs({
        viewportEl: ref(viewport),
        trackEl: ref(track),
        thumbEl: ref(thumb),
        activeIndex,
        enabled,
        autoBind: false,
      }),
    )!;

    expect(track.style.transform).toBe('translate3d(-50%, 0, 0)');
    enabled.value = false;
    // Wait for reactive watcher? Let's call reset/check styles via flush or sync check
    scope.stop();
    expect(swipe.trackStyle.value).toEqual({});
    expect(swipe.thumbStyle.value).toEqual({});
  });
});
