// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WinterSnowfall from './WinterSnowfall.vue';
import {
  buildFlakes,
  flakePositionAtProgress,
  flakeStateAtTime,
  getFlakeCount,
} from './winterSnowfallMotion';

const ROOT = resolve(process.cwd());

describe('WinterSnowfall CSS lint', () => {
  it('contains no infinite CSS animations in winter stylesheets or WinterSnowfall.vue', () => {
    const files = [
      'src/components/dashboard/winter-fab.css',
      'src/composables/winter-motion.css',
      'src/styles/winter.css',
      'src/components/dashboard/winter-frost.css',
      'src/components/dashboard/WinterSnowfall.vue',
    ];

    for (const rel of files) {
      const content = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(content, `${rel} should not contain "infinite"`).not.toMatch(/\binfinite\b/);
    }
  });
});

describe('winterSnowfallMotion', () => {
  it('computes expected flake counts per mode and viewport width', () => {
    expect(getFlakeCount({ home: true }, 1280)).toBe(84);
    expect(getFlakeCount({ editor: true }, 1280)).toBe(64);
    expect(getFlakeCount({}, 1280)).toBe(42);
    expect(getFlakeCount({ home: true }, 640)).toBe(42);
    expect(getFlakeCount({ editor: true }, 640)).toBe(32);
    expect(getFlakeCount({}, 640)).toBe(42);

    const homeFlakes = buildFlakes({ home: true }, 1280);
    expect(homeFlakes).toHaveLength(84);
    expect(homeFlakes[0]?.isCrystal).toBe(true);
    expect(homeFlakes[0]?.size).toBe(12);
    expect(homeFlakes[1]?.isCrystal).toBe(false);
    expect(homeFlakes[7]?.isCrystal).toBe(true);

    const docFlakes = buildFlakes({ editor: true, documentEdges: true }, 1280);
    expect(docFlakes).toHaveLength(64);
    expect(docFlakes[0]?.size).toBe(15);
  });

  it('hits the vertical and horizontal drift waypoints and spins crystals once per 13 s', () => {
    const width = 1000;
    const height = 800;
    const xPct = 20; // base x = 200
    const drift = 15;

    const p0 = flakePositionAtProgress(0, width, height, xPct, drift);
    expect(p0.x).toBeCloseTo(200, 5);
    expect(p0.y).toBeCloseTo(-14, 5);

    const p35 = flakePositionAtProgress(0.35, width, height, xPct, drift);
    expect(p35.x).toBeCloseTo(215, 5);
    expect(p35.y).toBeCloseTo(280, 5);

    const p75 = flakePositionAtProgress(0.75, width, height, xPct, drift);
    expect(p75.x).toBeCloseTo(200, 5);
    expect(p75.y).toBeCloseTo(600, 5);

    const p100 = flakePositionAtProgress(1, width, height, xPct, drift);
    expect(p100.x).toBeCloseTo(215, 5);
    expect(p100.y).toBeCloseTo(800, 5);

    const flake = {
      xPct,
      opacity: 0.5,
      duration: 10,
      delay: -3.5,
      size: 12,
      drift,
      isCrystal: true,
    };
    // At t = 0 with delay = -3.5 and duration = 10, progress is 0.35.
    const atZero = flakeStateAtTime(flake, 0, width, height);
    expect(atZero.x).toBeCloseTo(215, 5);
    expect(atZero.y).toBeCloseTo(280, 5);
    expect(atZero.rotation).toBeCloseTo(0, 5);

    // After 6.5 s (half of 13 s), crystal rotated by PI.
    const atHalfSpin = flakeStateAtTime(flake, 6.5, width, height);
    expect(atHalfSpin.rotation).toBeCloseTo(Math.PI, 5);
  });
});

interface MockCtx2d {
  setTransform: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  translate: ReturnType<typeof vi.fn>;
  rotate: ReturnType<typeof vi.fn>;
  scale: ReturnType<typeof vi.fn>;
  fillStyle: unknown;
  strokeStyle: unknown;
  globalAlpha: number;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
}

function createMockCtx2d(): MockCtx2d {
  return {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
  };
}

describe('WinterSnowfall component', () => {
  let wrapper: VueWrapper | null = null;
  let mockCtx: MockCtx2d;

  beforeEach(() => {
    vi.useFakeTimers();
    mockCtx = createMockCtx2d();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((type: string) => {
      if (type !== '2d') return null;
      return mockCtx as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1200,
      bottom: 800,
      width: 1200,
      height: 800,
      x: 0,
      y: 0,
      toJSON() {
        return this;
      },
    });
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders a single canvas with no .snow-track elements and preserves root classes', () => {
    wrapper = mount(WinterSnowfall, {
      props: { home: true, editor: true, documentEdges: true },
    });

    const root = wrapper.element as HTMLElement;
    expect(root.classList.contains('winter-snowfall')).toBe(true);
    expect(root.classList.contains('is-home')).toBe(true);
    expect(root.classList.contains('is-editor')).toBe(true);
    expect(root.classList.contains('document-winter-background')).toBe(true);
    expect(root.getAttribute('aria-hidden')).toBe('true');

    expect(wrapper.findAll('canvas')).toHaveLength(1);
    expect(wrapper.findAll('.snow-track')).toHaveLength(0);
  });

  it('draws at most 30 times in 1 second of fake time under a 120 Hz rAF', () => {
    let nextId = 1;
    const rafTimers = new Map<number, ReturnType<typeof setTimeout>>();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        rafTimers.delete(id);
        cb(performance.now());
      }, 1000 / 120);
      rafTimers.set(id, timer);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      const timer = rafTimers.get(id);
      if (timer !== undefined) {
        clearTimeout(timer);
        rafTimers.delete(id);
      }
    });

    wrapper = mount(WinterSnowfall, { props: { home: true } });
    vi.advanceTimersByTime(1000);

    const draws = mockCtx.clearRect.mock.calls.length;
    expect(draws).toBeGreaterThan(0);
    expect(draws).toBeLessThanOrEqual(30);
    expect(draws).toBeGreaterThanOrEqual(28);
  });

  it('draws one static frame with no pending timers when prefers-reduced-motion is reduce', () => {
    const media: { onChange?: (ev: MediaQueryListEvent) => void } = {};
    const mql = {
      matches: true,
      addEventListener: vi.fn((_type: string, cb: (ev: MediaQueryListEvent) => void) => {
        media.onChange = cb;
      }),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('matchMedia', () => mql);

    wrapper = mount(WinterSnowfall, { props: { home: true } });

    expect(mockCtx.clearRect).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(1000);
    expect(mockCtx.clearRect).toHaveBeenCalledTimes(1);

    // Turning reduced motion off starts the animation loop.
    mql.matches = false;
    media.onChange?.({ matches: false } as MediaQueryListEvent);
    vi.advanceTimersByTime(300);
    expect(mockCtx.clearRect.mock.calls.length).toBeGreaterThan(1);
  });

  it('clears all pending timers and rAF on unmount', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    wrapper = mount(WinterSnowfall, { props: { home: true } });

    vi.advanceTimersByTime(100);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    wrapper.unmount();
    wrapper = null;

    expect(vi.getTimerCount()).toBe(0);
    const rafAfterUnmount = rafSpy.mock.calls.length;
    const drawsAfterUnmount = mockCtx.clearRect.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(rafSpy.mock.calls.length).toBe(rafAfterUnmount);
    expect(mockCtx.clearRect.mock.calls.length).toBe(drawsAfterUnmount);
  });

  it('skips drawing while document is hidden and resumes on visibilitychange', () => {
    let hidden = true;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });

    try {
      wrapper = mount(WinterSnowfall, { props: { home: true } });

      vi.advanceTimersByTime(500);
      expect(mockCtx.clearRect).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);

      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(300);
      expect(mockCtx.clearRect.mock.calls.length).toBeGreaterThan(0);

      // Hiding again pauses drawing and clears pending timers.
      hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      const drawsBeforeHide = mockCtx.clearRect.mock.calls.length;
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(500);
      expect(mockCtx.clearRect.mock.calls.length).toBe(drawsBeforeHide);
    } finally {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        value: false,
      });
    }
  });

  it('sizes the canvas by layout, not by the scaled box of an opening dialog', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 980, height: 490 } as DOMRect);
    vi.stubGlobal('devicePixelRatio', 1);
    wrapper = mount(WinterSnowfall);
    const canvas = wrapper.get('canvas').element as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([1000, 500]);
  });

  it('repaints the static reduced-motion frame when the theme changes', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    wrapper = mount(WinterSnowfall, { props: { home: true } });
    expect(mockCtx.clearRect).toHaveBeenCalledTimes(1);
    const colour = vi.spyOn(window, 'getComputedStyle');
    document.documentElement.dataset.theme = 'light';
    await Promise.resolve();
    expect(mockCtx.clearRect).toHaveBeenCalledTimes(2);
    expect(colour).toHaveBeenCalled();
    delete document.documentElement.dataset.theme;
  });

  it('sleeps while its container has no size and wakes up when it gets one', () => {
    let onResize = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) { onResize = cb; }
      observe() {}
      disconnect() {}
    });
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 0, height: 0 } as DOMRect);
    wrapper = mount(WinterSnowfall);
    expect(vi.getTimerCount()).toBe(0);
    box.mockReturnValue({ width: 300, height: 200 } as DOMRect);
    onResize();
    vi.advanceTimersByTime(300);
    expect(mockCtx.clearRect.mock.calls.length).toBeGreaterThan(2);
  });

  it('ignores a pending timer after the page environment is torn down', () => {
    wrapper = mount(WinterSnowfall, { props: { home: true } });
    const realWindow = window;
    vi.stubGlobal('window', undefined);
    try {
      expect(() => vi.advanceTimersByTime(100)).not.toThrow();
    } finally {
      vi.stubGlobal('window', realWindow);
    }
  });

  it('resizes the backing store when the window moves to a screen with another pixel ratio', () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal('devicePixelRatio', 1);
    wrapper = mount(WinterSnowfall, { props: { home: true } });
    const canvas = wrapper.get('canvas').element as HTMLCanvasElement;
    expect(canvas.width).toBe(1200);
    vi.stubGlobal('devicePixelRatio', 2);
    vi.advanceTimersByTime(200);
    expect(canvas.width).toBe(2400);
  });
});
