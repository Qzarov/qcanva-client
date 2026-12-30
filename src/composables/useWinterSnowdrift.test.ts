// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import {
  setSnowdriftThermalState,
  triggerWinterFlamePopBurst,
  useGlobalWinterSnowdrifts,
} from './useWinterSnowdrift';
import { useWinterTheme } from './useWinterTheme';

const { winterEnabled } = useWinterTheme();
const initialWinter = winterEnabled.value;

interface MockCtx2d {
  setTransform: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  quadraticCurveTo: ReturnType<typeof vi.fn>;
  clip: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  closePath: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  translate: ReturnType<typeof vi.fn>;
  rotate: ReturnType<typeof vi.fn>;
  fillText: ReturnType<typeof vi.fn>;
  createLinearGradient: ReturnType<typeof vi.fn>;
  createRadialGradient: ReturnType<typeof vi.fn>;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetY: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
}

function createMockCtx2d(): MockCtx2d {
  const gradient = { addColorStop: vi.fn() };
  return {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    clip: vi.fn(),
    fillRect: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillText: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
  };
}

function mockBox(el: HTMLElement, rect: Partial<DOMRect> = {}): DOMRect {
  const full: DOMRect = {
    left: 100,
    top: 100,
    right: 340,
    bottom: 220,
    width: 240,
    height: 120,
    x: 100,
    y: 100,
    toJSON() {
      return this;
    },
    ...rect,
  };
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(full);
  return full;
}

function dispatchPointerEvent(
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  clientX: number,
  clientY: number,
  pointerType = 'mouse',
  pointerId = 1,
): void {
  const evt = Object.assign(new MouseEvent(type, { clientX, clientY }), { pointerType, pointerId });
  // Velocity is measured by event time; tie it to the fake clock.
  Object.defineProperty(evt, 'timeStamp', { value: performance.now() });
  window.dispatchEvent(evt);
}

function dispatchPointerMove(clientX: number, clientY: number, pointerType = 'mouse', pointerId = 1): void {
  dispatchPointerEvent('pointermove', clientX, clientY, pointerType, pointerId);
}

function dispatchTouchEvent(
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  points: Array<{ clientX: number; clientY: number; identifier?: number }>,
  target?: EventTarget,
): void {
  const touches = points.map((p, idx) => ({
    clientX: p.clientX,
    clientY: p.clientY,
    identifier: p.identifier ?? idx,
  }));
  const evt = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(evt, 'touches', { value: touches });
  Object.defineProperty(evt, 'timeStamp', { value: performance.now() });
  if (target) {
    Object.defineProperty(evt, 'target', { value: target });
  }
  window.dispatchEvent(evt);
}

async function flushObservers(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await nextTick();
}

let stopSnowdrifts: (() => void) | null = null;
const ctxByCanvas = new WeakMap<HTMLCanvasElement, MockCtx2d>();

function stubCanvas2d(nullContext = false): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((function (
    this: HTMLCanvasElement,
    type: string,
  ) {
    if (type !== '2d' || nullContext) return null;
    let ctx = ctxByCanvas.get(this);
    if (!ctx) {
      ctx = createMockCtx2d();
      ctxByCanvas.set(this, ctx);
    }
    return ctx as unknown as CanvasRenderingContext2D;
  }) as unknown as typeof HTMLCanvasElement.prototype.getContext);
}

describe('useWinterSnowdrift', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    winterEnabled.value = true;
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    stubCanvas2d(false);
  });

  afterEach(() => {
    stopSnowdrifts?.();
    stopSnowdrifts = null;
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.body.innerHTML = '';
    winterEnabled.value = initialWinter;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('attaches and removes managed snowdrift canvases (initial, MutationObserver, edge="bottom") and cleans world canvas', async () => {
    const initialEl = document.createElement('div');
    initialEl.setAttribute('data-winter-snowdrift', '');
    mockBox(initialEl);
    document.body.appendChild(initialEl);

    stopSnowdrifts = useGlobalWinterSnowdrifts();

    const world = document.body.querySelector<HTMLCanvasElement>(':scope > canvas.winter-world-canvas');
    expect(world).not.toBeNull();
    expect(world?.getAttribute('aria-hidden')).toBe('true');

    const initialCanvas = initialEl.querySelector<HTMLCanvasElement>(':scope > canvas.wl-snow-canvas');
    expect(initialCanvas).not.toBeNull();
    expect(initialCanvas?.dataset.managedSnowdrift).toBe('1');
    expect(initialCanvas?.dataset.snowdriftEdge).toBeUndefined();

    const bottomEl = document.createElement('div');
    bottomEl.setAttribute('data-winter-snowdrift', 'bottom');
    mockBox(bottomEl);
    document.body.appendChild(bottomEl);
    await flushObservers();

    const bottomCanvas = bottomEl.querySelector<HTMLCanvasElement>(':scope > canvas.wl-snow-canvas');
    expect(bottomCanvas).not.toBeNull();
    expect(bottomCanvas?.dataset.managedSnowdrift).toBe('1');
    expect(bottomCanvas?.dataset.snowdriftEdge).toBe('bottom');

    initialEl.removeAttribute('data-winter-snowdrift');
    await flushObservers();
    expect(initialEl.querySelector('canvas.wl-snow-canvas')).toBeNull();

    stopSnowdrifts();
    stopSnowdrifts = null;

    expect(bottomEl.querySelector('canvas.wl-snow-canvas')).toBeNull();
    expect(document.body.querySelector('.winter-world-canvas')).toBeNull();
  });

  it('no-ops safely when getContext("2d") returns null', () => {
    vi.restoreAllMocks();
    stubCanvas2d(true);

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    expect(() => {
      stopSnowdrifts = useGlobalWinterSnowdrifts();
      dispatchPointerMove(180, 96, 'mouse');
      vi.advanceTimersByTime(16);
      dispatchPointerMove(230, 96, 'mouse');
      setSnowdriftThermalState(el, { hot: true });
      triggerWinterFlamePopBurst(150, 150);
      vi.advanceTimersByTime(400);
    }).not.toThrow();
  });

  describe('a page with hundreds of cards', () => {
    let notify: (entries: Array<{ el: HTMLElement; visible: boolean }>) => void;
    let observed: Set<Element>;

    beforeEach(() => {
      observed = new Set();
      vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: IntersectionObserverCallback) {
          notify = (entries) => callback(
            entries.map(({ el, visible }) => ({ target: el, isIntersecting: visible }) as unknown as IntersectionObserverEntry),
            this as unknown as IntersectionObserver,
          );
        }
        observe(el: Element) { observed.add(el); }
        unobserve(el: Element) { observed.delete(el); }
        disconnect() { observed.clear(); }
      });
    });

    const card = () => {
      const el = document.createElement('div');
      el.setAttribute('data-winter-snowdrift', '');
      mockBox(el);
      return el;
    };
    const snowOf = (el: HTMLElement) => el.querySelector<HTMLCanvasElement>(':scope > canvas.wl-snow-canvas');

    it('leaves cards away from the screen alone until they come near it', async () => {
      const near = card();
      const far = card();
      document.body.append(near, far);
      stopSnowdrifts = useGlobalWinterSnowdrifts();
      const late = card();
      document.body.appendChild(late);
      await flushObservers();

      notify([{ el: near, visible: true }, { el: far, visible: false }, { el: late, visible: false }]);
      expect(snowOf(near)).not.toBeNull();
      expect(snowOf(far)).toBeNull();
      expect(snowOf(late)).toBeNull();
      expect(far.getBoundingClientRect).not.toHaveBeenCalled();
      expect(late.getBoundingClientRect).not.toHaveBeenCalled();

      notify([{ el: late, visible: true }]);
      expect(snowOf(late)).not.toBeNull();
    });

    it('measures every card before it touches any of them, so the layout is computed once', () => {
      const cards = Array.from({ length: 12 }, card);
      document.body.append(...cards);
      stopSnowdrifts = useGlobalWinterSnowdrifts();
      const order: string[] = [];
      for (const el of cards) {
        vi.mocked(el.getBoundingClientRect).mockImplementation(() => {
          order.push('measure');
          return { width: 240, height: 120, left: 0, top: 0, right: 240, bottom: 120 } as DOMRect;
        });
      }
      vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation((() => {
        order.push('draw');
        return createMockCtx2d();
      }) as unknown as typeof HTMLCanvasElement.prototype.getContext);

      notify(cards.map((el) => ({ el, visible: true })));
      expect(order).toEqual([...cards.map(() => 'measure'), ...cards.map(() => 'draw')]);

      order.length = 0;
      document.documentElement.dataset.theme = 'light';
      return flushObservers().then(() => {
        vi.advanceTimersByTime(20);
        expect(order).toEqual([...cards.map(() => 'measure'), ...cards.map(() => 'draw')]);
      }).finally(() => { delete document.documentElement.dataset.theme; });
    });

    it('drops the picture of a card that left the screen, ignores it for the mouse and brings it back', () => {
      const el = card();
      document.body.appendChild(el);
      stopSnowdrifts = useGlobalWinterSnowdrifts();
      notify([{ el, visible: true }]);
      const canvas = snowOf(el)!;
      expect(canvas.width).toBeGreaterThan(0);

      notify([{ el, visible: false }]);
      expect(canvas.width).toBe(0);
      vi.mocked(el.getBoundingClientRect).mockClear();
      dispatchPointerMove(150, 98);
      vi.advanceTimersByTime(16);
      dispatchPointerMove(260, 98);
      expect(el.getBoundingClientRect).not.toHaveBeenCalled();

      notify([{ el, visible: true }]);
      expect(snowOf(el)).toBe(canvas);
      expect(canvas.width).toBeGreaterThan(0);

      notify([{ el, visible: false }]);
      stopSnowdrifts();
      stopSnowdrifts = null;
      expect(snowOf(el)).toBeNull();
    });

    it('keeps the snow of a card that only moved within the page and forgets a removed one', async () => {
      const a = card();
      const b = card();
      document.body.append(a, b);
      stopSnowdrifts = useGlobalWinterSnowdrifts();
      notify([{ el: a, visible: true }, { el: b, visible: true }]);
      const canvas = snowOf(a);

      document.body.appendChild(a);
      await flushObservers();
      expect(snowOf(a)).toBe(canvas);

      b.remove();
      await flushObservers();
      expect(observed.has(b)).toBe(false);
      expect(observed.has(a)).toBe(true);
    });
  });

  function tile(id: number, width = 110) {
    const el = document.createElement('article');
    el.className = 'q-tile';
    el.dataset.winterSnowdrift = '';
    el.dataset.selectKey = 'tile-' + id;
    mockBox(el, { width, right: 100 + width });
    document.body.appendChild(el);
    return el;
  }

  it('spaces complete caps out in dense grids and preserves the same patterns after sorting', async () => {
    const cards = Array.from({ length: 36 }, (_, i) => tile(i));
    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const covers = () => cards.map((el) => el.querySelector('canvas')?.dataset.cover);
    const before = covers();
    expect(new Set(before)).toEqual(new Set(['edge', 'corners', 'bank', 'islands', 'full']));
    const full = before.filter((v) => v === 'full').length;
    expect(full).toBeGreaterThan(0);
    expect(full).toBeLessThanOrEqual(5);
    document.body.prepend(cards[12]!);
    await nextTick();
    vi.advanceTimersByTime(80);
    expect(covers()).toEqual(before);
  });

  it('keeps more whole caps on wide cards and limits patches to tiles', () => {
    const cards = Array.from({ length: 36 }, (_, i) => tile(i, 340));
    const bar = tile(80);
    bar.className = 'headroom-snow';
    const fab = tile(81);
    fab.dataset.winterSnowdrift = 'round';
    stopSnowdrifts = useGlobalWinterSnowdrifts();
    expect(cards.filter((el) => el.querySelector('canvas')?.dataset.cover === 'full').length).toBeGreaterThan(5);
    for (const el of [bar, fab]) expect(el.querySelector('canvas')?.dataset.cover).toBeUndefined();
  });

  it('drips from the melting side bank, leaving the empty middle of the tile dry', () => {
    const el = tile(0, 240); // A single left patch, ending 47px from the corner.
    stopSnowdrifts = useGlobalWinterSnowdrifts();
    expect(el.querySelector('canvas')?.dataset.cover).toBe('edge');
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const world = ctxByCanvas.get(document.querySelector<HTMLCanvasElement>('.winter-world-canvas')!)!;
    setSnowdriftThermalState(el, { hot: true });
    vi.advanceTimersByTime(180);
    const drops = world.translate.mock.calls;
    expect(drops.length).toBeGreaterThan(0);
    expect(drops.every(([x]) => x >= 99 && x < 150)).toBe(true);
    expect(drops.some(([x, y]) => x < 105 && y > 115)).toBe(true);
  });

  it('restores a brushed bank on time even if the browser only draws four frames a second', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) =>
      window.setTimeout(() => fn(performance.now()), 250),
    );
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => window.clearTimeout(id));
    const el = tile(0, 240);
    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const ctx = ctxByCanvas.get(el.querySelector('canvas')!)!;
    dispatchPointerMove(120, 131);
    vi.advanceTimersByTime(16);
    dispatchPointerMove(80, 131);
    vi.advanceTimersByTime(4000);
    ctx.fill.mockClear();
    vi.advanceTimersByTime(4500);
    expect(ctx.fill).toHaveBeenCalled();
    ctx.fill.mockClear();
    vi.advanceTimersByTime(1500);
    expect(ctx.fill).not.toHaveBeenCalled();
  });

  it.each([[0, 100, -1], [18, 340, 1]])('brushes side bank %i below the top, skips bare glass and regrows', (id, x, sign) => {
    const el = tile(id, 240);
    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const canvas = el.querySelector('canvas')!;
    expect(canvas.dataset.cover).toBe('edge');
    const ctx = ctxByCanvas.get(canvas)!;
    vi.advanceTimersByTime(80);
    ctx.fill.mockClear();
    dispatchPointerMove(x - sign * 40, 131);
    dispatchPointerMove(x - sign * 20, 131);
    vi.advanceTimersByTime(45);
    expect(ctx.fill).not.toHaveBeenCalled();
    dispatchPointerMove(x + sign * 20, 131);
    vi.advanceTimersByTime(50);
    expect(ctx.fill).toHaveBeenCalled();
    ctx.fill.mockClear();
    vi.advanceTimersByTime(8500);
    expect(ctx.fill).toHaveBeenCalled();
    ctx.fill.mockClear();
    dispatchPointerEvent('pointerdown', x + sign * 2, 131);
    dispatchPointerEvent('pointerup', x + sign * 2, 131);
    vi.advanceTimersByTime(50);
    expect(ctx.fill).toHaveBeenCalled();
  });

  it('brushes the lower shoulders of a curved snow cap on a round button', () => {
    const button = document.createElement('button');
    button.dataset.winterSnowdrift = 'round';
    mockBox(button, { width: 48, height: 48, right: 148, bottom: 148 });
    document.body.appendChild(button);
    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const canvas = button.querySelector<HTMLCanvasElement>('canvas.wl-snow-canvas')!;
    const ctx = ctxByCanvas.get(canvas)!;
    expect(ctx.moveTo.mock.calls[0]?.[1]).toBeGreaterThan(32);
    vi.advanceTimersByTime(100);
    ctx.fill.mockClear();
    // This point is below the hit area of a straight horizontal snowdrift.
    dispatchPointerMove(89, 115);
    dispatchPointerMove(106, 115);
    vi.advanceTimersByTime(100);
    expect(ctx.fill).toHaveBeenCalled();
    ctx.fill.mockClear();
    vi.advanceTimersByTime(8000);
    expect(ctx.fill).toHaveBeenCalled();
    expect(button.querySelectorAll('.wl-snow-canvas')).toHaveLength(1);
  });

  it('sheds snow on mouse pointermove and puts rAF to sleep when idle', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const cardCanvas = el.querySelector<HTMLCanvasElement>('canvas.wl-snow-canvas')!;
    const worldCanvas = document.body.querySelector<HTMLCanvasElement>('canvas.winter-world-canvas')!;
    const cardCtx = ctxByCanvas.get(cardCanvas)!;
    const worldCtx = ctxByCanvas.get(worldCanvas)!;

    cardCtx.fill.mockClear();
    rafSpy.mockClear();

    // First mouse pointermove seeds previous position; second sweeps across the top snowdrift.
    dispatchPointerMove(160, 96, 'mouse');
    vi.advanceTimersByTime(16);
    dispatchPointerMove(220, 96, 'mouse');

    expect(rafSpy).toHaveBeenCalled();

    // Advance enough frames for shed flakes to leave viewport and snowdrift to regrow.
    vi.advanceTimersByTime(16000);
    expect(worldCtx.arc.mock.calls.length + worldCtx.fillText.mock.calls.length).toBeGreaterThan(0);
    expect(cardCtx.fill).toHaveBeenCalled();

    const settledCalls = rafSpy.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(rafSpy.mock.calls.length).toBe(settledCalls);
  });

  it('sheds snow on mobile touch swipe, resets cleanly on pointerup (no teleport), and ignores 2-finger pinch', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const topCard = document.createElement('div');
    topCard.setAttribute('data-winter-snowdrift', '');
    mockBox(topCard, { left: 100, top: 100, right: 340, bottom: 220 });
    document.body.appendChild(topCard);

    const lowerCard = document.createElement('div');
    lowerCard.setAttribute('data-winter-snowdrift', '');
    mockBox(lowerCard, { left: 100, top: 320, right: 340, bottom: 440 });
    document.body.appendChild(lowerCard);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const lowerCtx = ctxByCanvas.get(lowerCard.querySelector<HTMLCanvasElement>('canvas.wl-snow-canvas')!)!;
    const worldCtx = ctxByCanvas.get(document.body.querySelector<HTMLCanvasElement>('canvas.winter-world-canvas')!)!;

    rafSpy.mockClear();
    lowerCtx.fill.mockClear();

    // Touch swipe horizontally across topCard sheds snow into the world canvas.
    dispatchPointerEvent('pointerdown', 150, 98, 'touch', 7);
    vi.advanceTimersByTime(16);
    dispatchPointerMove(240, 98, 'touch', 7);
    dispatchPointerEvent('pointerup', 240, 98, 'touch', 7);

    expect(rafSpy).toHaveBeenCalled();
    vi.advanceTimersByTime(120);
    expect(worldCtx.arc.mock.calls.length + worldCtx.fillText.mock.calls.length).toBeGreaterThan(0);

    // Next tap far below lowerCard must NOT teleport-slash across lowerCard.
    vi.advanceTimersByTime(15000);
    rafSpy.mockClear();
    lowerCtx.fill.mockClear();
    dispatchPointerEvent('pointerdown', 220, 520, 'touch', 8);
    vi.advanceTimersByTime(16);
    dispatchPointerMove(220, 524, 'touch', 8);
    dispatchPointerEvent('pointerup', 220, 524, 'touch', 8);
    expect(rafSpy).not.toHaveBeenCalled();
    expect(lowerCtx.fill).not.toHaveBeenCalled();

    // Two-finger pinch gesture across the snowdrift must not scatter snow.
    dispatchTouchEvent('touchstart', [
      { clientX: 160, clientY: 98, identifier: 1 },
      { clientX: 260, clientY: 98, identifier: 2 },
    ]);
    vi.advanceTimersByTime(16);
    dispatchTouchEvent('touchmove', [
      { clientX: 130, clientY: 98, identifier: 1 },
      { clientX: 290, clientY: 98, identifier: 2 },
    ]);
    dispatchTouchEvent('touchend', []);
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('continues touch snow brushing via passive touchmove after browser pointercancel', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const worldCtx = ctxByCanvas.get(document.body.querySelector<HTMLCanvasElement>('canvas.winter-world-canvas')!)!;
    rafSpy.mockClear();

    dispatchPointerEvent('pointerdown', 140, 98, 'touch', 3);
    dispatchTouchEvent('touchstart', [{ clientX: 140, clientY: 98, identifier: 3 }]);
    dispatchPointerEvent('pointercancel', 140, 98, 'touch', 3);
    vi.advanceTimersByTime(16);
    dispatchTouchEvent('touchmove', [{ clientX: 240, clientY: 98, identifier: 3 }]);
    dispatchTouchEvent('touchend', []);

    expect(rafSpy).toHaveBeenCalled();
    vi.advanceTimersByTime(120);
    expect(worldCtx.arc.mock.calls.length + worldCtx.fillText.mock.calls.length).toBeGreaterThan(0);
  });

  it('does not falsely scatter snow during pure vertical page scroll when the card moves with the finger', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    let cardTop = 300;
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          left: 100,
          top: cardTop,
          right: 340,
          bottom: cardTop + 120,
          width: 240,
          height: 120,
          x: 100,
          y: cardTop,
          toJSON() {
            return this;
          },
        }) as DOMRect,
    );
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    rafSpy.mockClear();

    // Finger rests on the card top edge and scrolls the page up 120px in lockstep with the card.
    dispatchPointerEvent('pointerdown', 200, 296, 'touch', 9);
    for (let step = 1; step <= 4; step++) {
      vi.advanceTimersByTime(16);
      cardTop -= 30;
      dispatchPointerMove(200, 296 - step * 30, 'touch', 9);
    }
    expect(rafSpy).not.toHaveBeenCalled();

    // Now swipe horizontally across the same card while stationary: snow scatters!
    vi.advanceTimersByTime(16);
    dispatchPointerMove(280, 296 - 120, 'touch', 9);
    dispatchPointerEvent('pointerup', 280, 296 - 120, 'touch', 9);
    expect(rafSpy).toHaveBeenCalled();
  });

  it('melts snow via setSnowdriftThermalState only after wavePhase > 0.16 and regrows when hot becomes false', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const cardCanvas = el.querySelector<HTMLCanvasElement>('canvas.wl-snow-canvas')!;
    const worldCanvas = document.body.querySelector<HTMLCanvasElement>('canvas.winter-world-canvas')!;
    const cardCtx = ctxByCanvas.get(cardCanvas)!;
    const worldCtx = ctxByCanvas.get(worldCanvas)!;

    rafSpy.mockClear();
    cardCtx.fill.mockClear();
    cardCtx.clearRect.mockClear();

    // wavePhase <= 0.16 does not melt yet.
    setSnowdriftThermalState(el, { hot: true, waveActive: true, wavePhase: 0.12 });
    expect(rafSpy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(cardCtx.clearRect).not.toHaveBeenCalled();

    // Crossing wavePhase > 0.16 triggers melting and dripping drops.
    setSnowdriftThermalState(el, { hot: true, waveActive: true, wavePhase: 0.28 });
    expect(rafSpy).toHaveBeenCalled();
    vi.advanceTimersByTime(2500);
    expect(cardCtx.clearRect).toHaveBeenCalled();
    expect(worldCtx.quadraticCurveTo).toHaveBeenCalled();

    // Finish melting completely so snowdrifts draw empty (no fill calls).
    setSnowdriftThermalState(el, { hot: true, waveActive: false, wavePhase: 1 });
    vi.advanceTimersByTime(3000);
    cardCtx.fill.mockClear();

    // Cooling down regrows snowdrifts and redraws filled snow.
    setSnowdriftThermalState(el, { hot: false, waveActive: false });
    vi.advanceTimersByTime(8000);
    expect(cardCtx.fill).toHaveBeenCalled();
  });

  it('runs triggerWinterFlamePopBurst even when winter is off and respects prefers-reduced-motion: reduce', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    winterEnabled.value = false;

    triggerWinterFlamePopBurst(180, 140);

    const worldCanvas = document.body.querySelector<HTMLCanvasElement>('canvas.winter-world-canvas');
    expect(worldCanvas).not.toBeNull();
    const worldCtx = ctxByCanvas.get(worldCanvas!)!;
    expect(rafSpy).toHaveBeenCalled();

    vi.advanceTimersByTime(1500);
    expect(worldCtx.stroke).toHaveBeenCalled();
    expect(worldCtx.arc).toHaveBeenCalled();
    expect(worldCtx.createRadialGradient).toHaveBeenCalled();

    // Clean up world canvas and test reduced motion guard.
    worldCanvas?.remove();
    rafSpy.mockClear();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
    }));

    triggerWinterFlamePopBurst(200, 160);
    expect(document.body.querySelector('canvas.winter-world-canvas')).toBeNull();
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('skips elements inside .wl-drag-proxy so drag clones never sprout fresh snowdrifts', async () => {
    stopSnowdrifts = useGlobalWinterSnowdrifts();

    const proxy = document.createElement('div');
    proxy.className = 'wl-drag-proxy';
    const clonedCard = document.createElement('article');
    clonedCard.setAttribute('data-winter-snowdrift', '');
    mockBox(clonedCard);
    proxy.appendChild(clonedCard);
    document.body.appendChild(proxy);
    await flushObservers();

    expect(clonedCard.querySelector('canvas.wl-snow-canvas')).toBeNull();
  });

  it('hides world canvas when empty and shows it only while particles are active', () => {
    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const worldCanvas = document.body.querySelector<HTMLCanvasElement>(':scope > canvas.winter-world-canvas')!;
    expect(worldCanvas.style.display).toBe('none');

    // Brush snow to spawn flakes.
    dispatchPointerMove(160, 96, 'mouse');
    vi.advanceTimersByTime(16);
    dispatchPointerMove(220, 96, 'mouse');

    // Advance a frame so flakes are drawn on the world canvas.
    vi.advanceTimersByTime(32);
    expect(worldCanvas.style.display).toBe('');

    // Advance until all flakes leave the viewport.
    vi.advanceTimersByTime(3000);
    expect(worldCanvas.style.display).toBe('none');

    // Also works for triggerWinterFlamePopBurst when winter is off.
    winterEnabled.value = false;
    triggerWinterFlamePopBurst(180, 140);
    vi.advanceTimersByTime(32);
    expect(worldCanvas.style.display).toBe('');
    vi.advanceTimersByTime(2000);
    expect(worldCanvas.style.display).toBe('none');

    // Respects prefers-reduced-motion if enabled while particles are active.
    triggerWinterFlamePopBurst(180, 140);
    vi.advanceTimersByTime(32);
    expect(worldCanvas.style.display).toBe('');
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
    }));
    vi.advanceTimersByTime(32);
    expect(worldCanvas.style.display).toBe('none');
  });

  it('sleeps rAF during cooldown after flakes leave, then wakes to regrow and sleeps again', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const cardCanvas = el.querySelector<HTMLCanvasElement>('canvas.wl-snow-canvas')!;
    const worldCanvas = document.body.querySelector<HTMLCanvasElement>('canvas.winter-world-canvas')!;
    const cardCtx = ctxByCanvas.get(cardCanvas)!;

    // Brush snow across the top drift.
    dispatchPointerMove(160, 96, 'mouse');
    vi.advanceTimersByTime(16);
    dispatchPointerMove(220, 96, 'mouse');

    // Wait for flakes to fall off-screen (still well inside 4.5 s cooldown).
    vi.advanceTimersByTime(2500);
    expect(worldCanvas.style.display).toBe('none');

    const rafBeforeWait = rafSpy.mock.calls.length;
    cardCtx.fill.mockClear();

    // During at least 1 s of cooldown wait, no rAF should be requested.
    vi.advanceTimersByTime(1200);
    expect(rafSpy.mock.calls.length).toBe(rafBeforeWait);
    expect(cardCtx.fill).not.toHaveBeenCalled();

    // Once cooldown expires, the loop wakes and redraws the regrowing drift.
    vi.advanceTimersByTime(1200);
    expect(cardCtx.fill).toHaveBeenCalled();

    // After full regrowth, the loop goes back to sleep.
    vi.advanceTimersByTime(8000);
    const settledCalls = rafSpy.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(rafSpy.mock.calls.length).toBe(settledCalls);
  });

  it('does not postpone regrowth when the pointer passes over already bare snow', () => {
    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const cardCtx = ctxByCanvas.get(el.querySelector<HTMLCanvasElement>('canvas.wl-snow-canvas')!)!;

    // Sweep back and forth until this strip is bare; the last cut happens within ~200 ms.
    for (let i = 0; i < 12; i++) {
      dispatchPointerMove(i % 2 ? 220 : 160, 98, 'mouse');
      vi.advanceTimersByTime(16);
    }

    // Keep crossing the bare strip at t = 3 s. The original 4.5 s wait must still apply.
    vi.advanceTimersByTime(2800);
    cardCtx.fill.mockClear();
    dispatchPointerMove(185, 98, 'mouse');
    vi.advanceTimersByTime(16);
    dispatchPointerMove(195, 98, 'mouse');
    vi.advanceTimersByTime(1000);
    expect(cardCtx.fill).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1200);
    expect(cardCtx.fill).toHaveBeenCalled();
  });

  it('clears pending cooldown timer and requests no rAF after stop() during cooldown', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();

    // Brush snow and wait for flakes to leave so only the cooldown timer is armed.
    dispatchPointerMove(160, 96, 'mouse');
    vi.advanceTimersByTime(16);
    dispatchPointerMove(220, 96, 'mouse');
    vi.advanceTimersByTime(2500);
    expect(vi.getTimerCount()).toBe(1);

    stopSnowdrifts();
    stopSnowdrifts = null;

    expect(vi.getTimerCount()).toBe(0);
    const rafAfterStop = rafSpy.mock.calls.length;
    vi.advanceTimersByTime(6000);
    expect(rafSpy.mock.calls.length).toBe(rafAfterStop);
  });

  it('does not spin when winter turns off during cooldown and regrows when turned back on', async () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const cardCanvas = el.querySelector<HTMLCanvasElement>('canvas.wl-snow-canvas')!;
    const cardCtx = ctxByCanvas.get(cardCanvas)!;

    // Brush snow and wait for flakes to leave so cooldown timer is armed.
    dispatchPointerMove(160, 96, 'mouse');
    vi.advanceTimersByTime(16);
    dispatchPointerMove(220, 96, 'mouse');
    vi.advanceTimersByTime(2500);
    expect(vi.getTimerCount()).toBe(1);

    // Turn winter off while cooldown is pending; let the single clear frame run.
    winterEnabled.value = false;
    await nextTick();
    vi.advanceTimersByTime(32);

    expect(vi.getTimerCount()).toBe(0);
    const rafWhileOff = rafSpy.mock.calls.length;
    vi.advanceTimersByTime(5000);
    expect(rafSpy.mock.calls.length).toBe(rafWhileOff);

    // Turn winter back on: drift regrows to full height, then sleeps.
    cardCtx.fill.mockClear();
    winterEnabled.value = true;
    await nextTick();
    vi.advanceTimersByTime(8000);
    expect(cardCtx.fill).toHaveBeenCalled();

    const settledCalls = rafSpy.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(rafSpy.mock.calls.length).toBe(settledCalls);
  });

  /** Sweeps the mouse over a fresh card and returns how far the flakes flew, in px. */
  function flick(speed: number, dir: 'right' | 'up' | 'down' = 'right'): { up: number; side: number } {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);
    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const world = document.body.querySelector<HTMLCanvasElement>('canvas.winter-world-canvas')!;
    const translate = ctxByCanvas.get(world)!.translate;
    const step = speed * 0.016;
    // Eight steps get the pointer up to speed, the ninth crosses the drift at (220, 96).
    for (let k = -8.5; k <= 0.5; k++) {
      if (dir === 'right') dispatchPointerMove(220 + k * step, 96);
      else dispatchPointerMove(220, 96 + (dir === 'up' ? -k : k) * step);
      if (k < 0.5) vi.advanceTimersByTime(16);
    }
    vi.advanceTimersByTime(1200);
    const pts = translate.mock.calls as [number, number][];
    expect(pts.length).toBeGreaterThan(0);
    const result = {
      up: 100 - Math.min(...pts.map(([, y]) => y)),
      side: Math.max(...pts.map(([x]) => x)) - 220,
    };
    stopSnowdrifts();
    stopSnowdrifts = null;
    el.remove();
    return result;
  }

  it('throws snow higher and farther the harder the mouse is flicked', () => {
    const [slow, mid, fast, max] = [900, 2000, 4000, 8000].map((v) => flick(v));
    expect(slow!.up).toBeLessThan(25);
    expect(mid!.up).toBeGreaterThan(slow!.up + 8);
    expect(fast!.up).toBeGreaterThan(mid!.up * 1.5);
    expect(max!.up).toBeGreaterThan(fast!.up * 1.2);
    expect(fast!.up).toBeGreaterThan(70);
    expect(max!.up).toBeLessThan(400);
    expect(fast!.side).toBeGreaterThan(mid!.side);
  });

  it('follows the flick direction: up throws higher than down', () => {
    expect(flick(4000, 'up').up).toBeGreaterThan(flick(4000, 'down').up * 1.5);
  });

  it('does not skip a thin drift when one pointer step jumps far across it', () => {
    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el);
    document.body.appendChild(el);
    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    vi.advanceTimersByTime(100);
    rafSpy.mockClear();
    dispatchPointerMove(220, 10);
    vi.advanceTimersByTime(16);
    dispatchPointerMove(220, 190);
    expect(rafSpy).toHaveBeenCalled();
  });

  it('spawns a light upward snow poof and dimple on quick touch or mouse tap on a snowdrift', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el, { left: 100, top: 100, right: 340, bottom: 220 });
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    const cardCanvas = el.querySelector<HTMLCanvasElement>('canvas.wl-snow-canvas')!;
    const worldCanvas = document.body.querySelector<HTMLCanvasElement>('canvas.winter-world-canvas')!;
    const cardCtx = ctxByCanvas.get(cardCanvas)!;
    const worldCtx = ctxByCanvas.get(worldCanvas)!;

    vi.advanceTimersByTime(50);
    rafSpy.mockClear();
    cardCtx.fill.mockClear();
    worldCtx.translate.mockClear();

    // Quick touch tap right on the top snowdrift band (anchorY = 100).
    dispatchPointerEvent('pointerdown', 220, 96, 'touch', 11);
    vi.advanceTimersByTime(90);
    dispatchPointerEvent('pointerup', 223, 97, 'touch', 11);

    expect(rafSpy).toHaveBeenCalled();
    // Advance one frame to draw the spawned poof particles.
    vi.advanceTimersByTime(16);
    const firstFrameCount = worldCtx.translate.mock.calls.length;
    expect(firstFrameCount).toBeGreaterThanOrEqual(8);
    expect(firstFrameCount).toBeLessThanOrEqual(14);
    expect(cardCtx.fill).toHaveBeenCalled();

    // Verify flakes rise above the tap point before falling.
    vi.advanceTimersByTime(220);
    const pts = worldCtx.translate.mock.calls as [number, number][];
    const minY = Math.min(...pts.map(([, y]) => y));
    expect(minY).toBeLessThan(92);

    // Wait for cooldown and regrowth, then test quick mouse tap too.
    vi.advanceTimersByTime(14000);
    rafSpy.mockClear();
    worldCtx.translate.mockClear();

    dispatchPointerEvent('pointerdown', 180, 102, 'mouse', 1);
    vi.advanceTimersByTime(60);
    dispatchPointerEvent('pointerup', 182, 102, 'mouse', 1);

    expect(rafSpy).toHaveBeenCalled();
    vi.advanceTimersByTime(16);
    expect(worldCtx.translate.mock.calls.length).toBeGreaterThanOrEqual(8);
    expect(worldCtx.translate.mock.calls.length).toBeLessThanOrEqual(14);
  });

  it('ignores slow press, tap outside drift band, reduced motion, drag proxy, and occluded modal taps', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const el = document.createElement('div');
    el.setAttribute('data-winter-snowdrift', '');
    mockBox(el, { left: 100, top: 100, right: 340, bottom: 220 });
    document.body.appendChild(el);

    stopSnowdrifts = useGlobalWinterSnowdrifts();
    vi.advanceTimersByTime(50);
    rafSpy.mockClear();

    // 1. Slow press (>= 280ms) does not trigger tap poof.
    dispatchPointerEvent('pointerdown', 220, 98, 'touch', 21);
    vi.advanceTimersByTime(320);
    dispatchPointerEvent('pointerup', 220, 98, 'touch', 21);
    expect(rafSpy).not.toHaveBeenCalled();

    // 2. Tap below the snowdrift band (> anchorY + 18) does not trigger tap poof.
    dispatchPointerEvent('pointerdown', 220, 145, 'touch', 22);
    vi.advanceTimersByTime(60);
    dispatchPointerEvent('pointerup', 220, 145, 'touch', 22);
    expect(rafSpy).not.toHaveBeenCalled();

    // 3. Active .wl-drag-proxy suppresses tap poof.
    const proxy = document.createElement('div');
    proxy.className = 'wl-drag-proxy';
    document.body.appendChild(proxy);
    dispatchPointerEvent('pointerdown', 220, 98, 'touch', 23);
    vi.advanceTimersByTime(60);
    dispatchPointerEvent('pointerup', 220, 98, 'touch', 23);
    expect(rafSpy).not.toHaveBeenCalled();
    proxy.remove();

    // 4. Open modal blocks tap poof on underlying card via topLayerGuard.
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    dispatchPointerEvent('pointerdown', 220, 98, 'touch', 24);
    vi.advanceTimersByTime(60);
    dispatchPointerEvent('pointerup', 220, 98, 'touch', 24);
    expect(rafSpy).not.toHaveBeenCalled();
    modal.remove();

    // 4b. Popup-dismissal tap (popup open on pointerdown, closes before pointerup) must NOT trigger poof.
    const popup = document.createElement('div');
    popup.setAttribute('role', 'menu');
    document.body.appendChild(popup);
    dispatchPointerEvent('pointerdown', 220, 98, 'mouse', 26);
    popup.remove();
    vi.advanceTimersByTime(40);
    dispatchPointerEvent('pointerup', 220, 98, 'mouse', 26);
    expect(rafSpy).not.toHaveBeenCalled();

    // 5. Reduced motion blocks tap poof.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
    }));
    dispatchPointerEvent('pointerdown', 220, 98, 'touch', 25);
    vi.advanceTimersByTime(60);
    dispatchPointerEvent('pointerup', 220, 98, 'touch', 25);
    expect(rafSpy).not.toHaveBeenCalled();
  });
});
