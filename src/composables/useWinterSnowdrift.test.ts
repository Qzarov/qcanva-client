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

function dispatchPointerMove(clientX: number, clientY: number, pointerType = 'mouse'): void {
  const evt = Object.assign(new MouseEvent('pointermove', { clientX, clientY }), { pointerType });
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

    // Non-mouse pointer movement never sheds snow.
    dispatchPointerMove(160, 96, 'touch');
    vi.advanceTimersByTime(16);
    dispatchPointerMove(220, 96, 'touch');
    expect(rafSpy).not.toHaveBeenCalled();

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
});
