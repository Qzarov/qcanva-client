// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import {
  TOUCH_DRAG_SELECT_DEFAULT_HOLD_MS,
  useTouchDragSelect,
} from './useTouchDragSelect';

function makePointerEvent(
  type: string,
  opts: { pointerType?: string; clientX?: number; clientY?: number; isPrimary?: boolean } = {},
): Event {
  const ev = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX ?? 20,
    clientY: opts.clientY ?? 20,
  });
  Object.defineProperty(ev, 'pointerType', { value: opts.pointerType ?? 'touch', configurable: true });
  Object.defineProperty(ev, 'isPrimary', { value: opts.isPrimary ?? true, configurable: true });
  return ev;
}

function makeTouchEvent(
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  points: Array<{ x: number; y: number }>,
): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  const touches = points.map((p, idx) => ({
    identifier: idx,
    clientX: p.x,
    clientY: p.y,
  }));
  Object.defineProperty(ev, 'touches', { value: touches, configurable: true });
  return ev;
}

function mockRect(el: HTMLElement, rect: { left: number; top: number; width: number; height: number }): void {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({}),
  } as DOMRect);
}

describe('useTouchDragSelect', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  function buildGrid(count = 6) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    Object.defineProperty(container, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(container, 'scrollHeight', { value: 1200, configurable: true });
    let scrollTopVal = 0;
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      get: () => scrollTopVal,
      set: (v: number) => {
        scrollTopVal = v;
      },
    });
    mockRect(container, { left: 0, top: 0, width: 390, height: 400 });

    const items: HTMLElement[] = [];
    for (let i = 0; i < count; i += 1) {
      const el = document.createElement('div');
      el.dataset.selectKey = `item-${i}`;
      const col = i % 2;
      const row = Math.floor(i / 2);
      mockRect(el, { left: col * 190, top: row * 120, width: 180, height: 110 });
      const moreBtn = document.createElement('button');
      moreBtn.className = 'card-manage';
      el.appendChild(moreBtn);
      container.appendChild(el);
      items.push(el);
    }

    return { container, items };
  }

  it('leaves normal 1-finger scroll untouched when finger moves > 9px before holdDelayMs', () => {
    vi.useFakeTimers();
    const { container, items } = buildGrid(4);
    const containerRef = ref<HTMLElement | null>(container);
    const selected = ref<string[]>([]);
    const scope = effectScope();
    const ds = scope.run(() => useTouchDragSelect(containerRef, {
      itemSelector: '[data-select-key]',
      getKey: (el) => el.dataset.selectKey ?? null,
      getOrderedKeys: () => items.map((el) => el.dataset.selectKey!),
      getSelectedKeys: () => selected.value,
      setSelectedKeys: (keys) => { selected.value = keys; },
    }))!;

    items[0]!.dispatchEvent(makePointerEvent('pointerdown', { clientX: 50, clientY: 50 }));
    const moveEv = makeTouchEvent('touchmove', [{ x: 50, y: 75 }]);
    items[0]!.dispatchEvent(moveEv);
    expect(moveEv.defaultPrevented).toBe(false);

    vi.advanceTimersByTime(TOUCH_DRAG_SELECT_DEFAULT_HOLD_MS + 50);
    expect(ds.isDragSelecting.value).toBe(false);
    expect(selected.value).toEqual([]);

    scope.stop();
  });

  it('enters selection on 400ms hold, suppresses touch contextmenu & trailing click, and preserves desktop mouse right-click', () => {
    vi.useFakeTimers();
    const { container, items } = buildGrid(4);
    const containerRef = ref<HTMLElement | null>(container);
    const selected = ref<string[]>([]);
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });

    const childCtx = vi.fn();
    items[0]!.addEventListener('contextmenu', childCtx);

    const scope = effectScope();
    const ds = scope.run(() => useTouchDragSelect(containerRef, {
      itemSelector: '[data-select-key]',
      getKey: (el) => el.dataset.selectKey ?? null,
      getOrderedKeys: () => items.map((el) => el.dataset.selectKey!),
      getSelectedKeys: () => selected.value,
      setSelectedKeys: (keys) => { selected.value = keys; },
    }))!;

    // Touch long-press
    items[0]!.dispatchEvent(makePointerEvent('pointerdown', { pointerType: 'touch', clientX: 50, clientY: 50 }));
    vi.advanceTimersByTime(TOUCH_DRAG_SELECT_DEFAULT_HOLD_MS + 10);
    expect(ds.isDragSelecting.value).toBe(true);
    expect(selected.value).toEqual(['item-0']);
    expect(vibrate).toHaveBeenCalledWith(10);

    // Touch-triggered contextmenu MUST be prevented and stopped before reaching child card
    const touchCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    items[0]!.dispatchEvent(touchCtx);
    expect(touchCtx.defaultPrevented).toBe(true);
    expect(childCtx).not.toHaveBeenCalled();

    // Release and consume trailing synthetic click
    items[0]!.dispatchEvent(makePointerEvent('pointerup', { pointerType: 'touch' }));
    expect(ds.isDragSelecting.value).toBe(false);
    expect(ds.consumeSwallowNextClick()).toBe(true);
    expect(ds.consumeSwallowNextClick()).toBe(false);

    // Desktop mouse right-click MUST still reach child card
    items[0]!.dispatchEvent(makePointerEvent('pointerdown', { pointerType: 'mouse', clientX: 50, clientY: 50 }));
    const mouseCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    items[0]!.dispatchEvent(mouseCtx);
    expect(mouseCtx.defaultPrevented).toBe(false);
    expect(childCtx).toHaveBeenCalledTimes(1);

    scope.stop();
  });

  it('selects contiguous range while sliding, locks scroll during drag, resolves tile gaps, and shrinks when sliding back', () => {
    vi.useFakeTimers();
    const { container, items } = buildGrid(6);
    const containerRef = ref<HTMLElement | null>(container);
    const selected = ref<string[]>(['item-5']); // Pre-existing selection preserved
    const scope = effectScope();
    const ds = scope.run(() => useTouchDragSelect(containerRef, {
      itemSelector: '[data-select-key]',
      getKey: (el) => el.dataset.selectKey ?? null,
      getOrderedKeys: () => items.map((el) => el.dataset.selectKey!),
      getSelectedKeys: () => selected.value,
      setSelectedKeys: (keys) => { selected.value = keys; },
    }))!;

    // Hold on item-1 (left: 190..370, top: 0..110)
    items[1]!.dispatchEvent(makePointerEvent('pointerdown', { pointerType: 'touch', clientX: 220, clientY: 40 }));
    vi.advanceTimersByTime(TOUCH_DRAG_SELECT_DEFAULT_HOLD_MS + 10);
    expect(selected.value).toEqual(['item-5', 'item-1']);

    // Slide to item-4 (left: 0..180, top: 240..350) via touchmove -> locks scroll & selects 1..4 union 5
    const slideEv = makeTouchEvent('touchmove', [{ x: 60, y: 280 }]);
    container.dispatchEvent(slideEv);
    expect(slideEv.defaultPrevented).toBe(true);
    expect(selected.value).toEqual(['item-5', 'item-1', 'item-2', 'item-3', 'item-4']);

    // Slide back through the gap between item-2 (0..180) and item-3 (190..370) at x=184, y=170 -> nearest is item-2
    const gapEv = makeTouchEvent('touchmove', [{ x: 184, y: 170 }]);
    container.dispatchEvent(gapEv);
    expect(selected.value).toEqual(['item-5', 'item-1', 'item-2']);

    // 2-finger pinch cancels active drag-select
    container.dispatchEvent(makeTouchEvent('touchstart', [{ x: 100, y: 100 }, { x: 200, y: 100 }]));
    expect(ds.isDragSelecting.value).toBe(false);

    scope.stop();
  });

  it('auto-scrolls via rAF near bottom/top edges and updates selected range continuously', () => {
    vi.useFakeTimers();
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const { container, items } = buildGrid(6);
    const containerRef = ref<HTMLElement | null>(container);
    const selected = ref<string[]>([]);
    const scope = effectScope();
    scope.run(() => useTouchDragSelect(containerRef, {
      itemSelector: '[data-select-key]',
      getKey: (el) => el.dataset.selectKey ?? null,
      getOrderedKeys: () => items.map((el) => el.dataset.selectKey!),
      getSelectedKeys: () => selected.value,
      setSelectedKeys: (keys) => { selected.value = keys; },
    }))!;

    // Hold on item-0
    items[0]!.dispatchEvent(makePointerEvent('pointerdown', { pointerType: 'touch', clientX: 50, clientY: 50 }));
    vi.advanceTimersByTime(TOUCH_DRAG_SELECT_DEFAULT_HOLD_MS + 10);
    expect(selected.value).toEqual(['item-0']);

    // Move finger into bottom edge zone (container bottom is 400, edgeZone is 76 -> y=390 is near edge)
    container.dispatchEvent(makeTouchEvent('touchmove', [{ x: 50, y: 390 }]));
    expect(rafQueue.length).toBeGreaterThan(0);

    // Run rAF frame -> container scrolls down
    const cb = rafQueue.shift()!;
    cb(16);
    expect(container.scrollTop).toBeGreaterThan(4);
    expect(container.scrollTop).toBeLessThanOrEqual(18);

    // Release stops auto-scroll
    container.dispatchEvent(makeTouchEvent('touchend', []));
    scope.stop();
  });

  it('ignores corner ⋯ button (.card-manage) so tapping menu never starts selection', () => {
    vi.useFakeTimers();
    const { container, items } = buildGrid(2);
    const containerRef = ref<HTMLElement | null>(container);
    const selected = ref<string[]>([]);
    const scope = effectScope();
    scope.run(() => useTouchDragSelect(containerRef, {
      itemSelector: '[data-select-key]',
      getKey: (el) => el.dataset.selectKey ?? null,
      getOrderedKeys: () => items.map((el) => el.dataset.selectKey!),
      getSelectedKeys: () => selected.value,
      setSelectedKeys: (keys) => { selected.value = keys; },
    }))!;

    const moreBtn = items[0]!.querySelector('.card-manage')!;
    moreBtn.dispatchEvent(makePointerEvent('pointerdown', { pointerType: 'touch', clientX: 160, clientY: 20 }));
    vi.advanceTimersByTime(TOUCH_DRAG_SELECT_DEFAULT_HOLD_MS + 50);
    expect(selected.value).toEqual([]);

    scope.stop();
  });
});
