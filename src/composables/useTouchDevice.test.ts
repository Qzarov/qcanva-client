// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { COARSE_POINTER, LAYOUT } from './layoutMedia';
import { isTouchInteraction, useTileLongPress, useTouchDevice } from './useTouchDevice';

function stubMatchMedia(matching: Set<string>) {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: matching.has(query),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
}

describe('useTouchDevice', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('distinguishes touch vs mouse pointerType and falls back to coarse pointer media', () => {
    stubMatchMedia(new Set());
    expect(isTouchInteraction()).toBe(false);
    expect(isTouchInteraction({ pointerType: 'touch' } as unknown as PointerEvent)).toBe(true);
    expect(isTouchInteraction({ pointerType: 'mouse' } as unknown as PointerEvent)).toBe(false);

    stubMatchMedia(new Set([COARSE_POINTER]));
    expect(isTouchInteraction()).toBe(true);
    expect(isTouchInteraction({ pointerType: 'mouse' } as unknown as PointerEvent)).toBe(false);
    expect(isTouchInteraction({ pointerType: 'touch' } as unknown as PointerEvent)).toBe(true);
  });

  it('computes isCompactSheet from coarse pointer or compact viewport', () => {
    stubMatchMedia(new Set());
    const desktopScope = effectScope();
    const desktop = desktopScope.run(() => useTouchDevice())!;
    expect(desktop.isCoarse.value).toBe(false);
    expect(desktop.isCompactSheet.value).toBe(false);
    desktopScope.stop();

    stubMatchMedia(new Set([LAYOUT.canvasCompact]));
    const narrowScope = effectScope();
    const narrow = narrowScope.run(() => useTouchDevice())!;
    expect(narrow.isCoarse.value).toBe(false);
    expect(narrow.isCompactSheet.value).toBe(true);
    narrowScope.stop();

    stubMatchMedia(new Set([COARSE_POINTER]));
    const touchScope = effectScope();
    const touch = touchScope.run(() => useTouchDevice())!;
    expect(touch.isCoarse.value).toBe(true);
    expect(touch.isCompactSheet.value).toBe(true);
    touchScope.stop();
  });

  it('fires long-press after 420ms on touch, swallows trailing click, and cancels on >8px move', () => {
    vi.useFakeTimers();
    stubMatchMedia(new Set([COARSE_POINTER]));
    const onLongPress = vi.fn();
    const lp = useTileLongPress<string>({ onLongPress });

    // Mouse pointer never triggers long press
    lp.onPointerDown({ pointerType: 'mouse', clientX: 10, clientY: 10 } as PointerEvent, 'a');
    vi.advanceTimersByTime(500);
    expect(onLongPress).not.toHaveBeenCalled();

    // Touch move > 8px cancels long press (scroll protection)
    lp.onPointerDown({ pointerType: 'touch', clientX: 10, clientY: 10 } as PointerEvent, 'b');
    lp.onPointerMove({ clientX: 10, clientY: 20 } as PointerEvent);
    vi.advanceTimersByTime(500);
    expect(onLongPress).not.toHaveBeenCalled();

    // Holding >= 420ms triggers long-press and swallows trailing click once
    lp.onPointerDown({ pointerType: 'touch', clientX: 10, clientY: 10 } as PointerEvent, 'c');
    vi.advanceTimersByTime(419);
    expect(onLongPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onLongPress.mock.calls[0]?.[0]).toBe('c');
    expect(lp.consumeSwallowNextClick()).toBe(true);
    expect(lp.consumeSwallowNextClick()).toBe(false);
  });
});
