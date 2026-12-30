// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const snowMocks = vi.hoisted(() => ({
  setSnowdriftThermalState: vi.fn(),
  triggerWinterFlamePopBurst: vi.fn(),
}));

vi.mock('./useWinterSnowdrift', () => ({
  setSnowdriftThermalState: snowMocks.setSnowdriftThermalState,
  triggerWinterFlamePopBurst: snowMocks.triggerWinterFlamePopBurst,
}));

import {
  computeWishlistWaveTimeline,
  getSharedFireShaderEngine,
  resetSharedFireShaderEngineForTest,
  useWishlistFireShader,
  WISHLIST_FIRE_FRAGMENT_SHADER,
  WISHLIST_FIRE_WAVE_DURATION_MS,
  type WishlistFireController,
} from './useWishlistFireShader';

function mockBox(el: HTMLElement, rect: Partial<DOMRect> = {}): DOMRect {
  const full: DOMRect = {
    left: 100,
    top: 100,
    right: 340,
    bottom: 280,
    width: 240,
    height: 180,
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

function createCardElement(id: string): { el: HTMLElement; canvas: HTMLCanvasElement } {
  const el = document.createElement('article');
  el.dataset.itemId = id;
  const canvas = document.createElement('canvas');
  el.appendChild(canvas);
  document.body.appendChild(el);
  mockBox(el);
  return { el, canvas };
}

function dispatchMouseMove(clientX: number, clientY: number, pointerType = 'mouse'): void {
  const evt = Object.assign(new MouseEvent('pointermove', { clientX, clientY }), { pointerType });
  window.dispatchEvent(evt);
}

function dispatchPointerDown(clientX: number, clientY: number, pointerType = 'touch'): void {
  const evt = Object.assign(new MouseEvent('pointerdown', { clientX, clientY }), { pointerType });
  window.dispatchEvent(evt);
}

function dispatchPointerUp(clientX: number, clientY: number, pointerType = 'touch'): void {
  const evt = Object.assign(new MouseEvent('pointerup', { clientX, clientY }), { pointerType });
  window.dispatchEvent(evt);
}

describe('useWishlistFireShader', () => {
  const controllers: WishlistFireController[] = [];
  const origMatchMedia = window.matchMedia;

  function stubReducedMotion(matches: boolean): void {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('prefers-reduced-motion') ? matches : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    resetSharedFireShaderEngineForTest();
    snowMocks.setSnowdriftThermalState.mockReset();
    snowMocks.triggerWinterFlamePopBurst.mockReset();
    document.body.innerHTML = '';
    stubReducedMotion(false);
  });

  afterEach(() => {
    while (controllers.length) controllers.pop()?.dispose();
    vi.restoreAllMocks();
    vi.useRealTimers();
    resetSharedFireShaderEngineForTest();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: origMatchMedia,
    });
    document.body.innerHTML = '';
  });

  it('falls back gracefully in JSDOM when WebGL is unavailable without throwing on register or tick', () => {
    const fire = useWishlistFireShader();
    controllers.push(fire);
    const { el, canvas } = createCardElement('cold-1');

    expect(fire.isWebGLSupported()).toBe(false);
    expect(() => fire.registerCard('cold-1', el, canvas, false, 0)).not.toThrow();
    expect(() => fire.setCardHot('cold-1', true, { animate: true })).not.toThrow();
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
  });

  it('replaces a lost WebGL context, but asks a refusing browser only once in a while', () => {
    const lost = new Set<object>();
    let refuse = false;
    const made: object[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) => {
      if (type !== 'webgl' || refuse) return null;
      const gl: object = new Proxy({}, { get: (_, key) => (key === 'isContextLost' ? () => lost.has(gl) : () => ({})) });
      made.push(gl);
      return gl;
    }) as never);
    const first = getSharedFireShaderEngine();
    expect(first.supported).toBe(true);
    expect(getSharedFireShaderEngine()).toBe(first);

    lost.add(made[0]!);
    const second = getSharedFireShaderEngine();
    expect(second).not.toBe(first);
    expect(second.isLost?.()).toBe(false);

    lost.add(made[1]!);
    refuse = true;
    vi.advanceTimersByTime(2100);
    const asked = vi.mocked(HTMLCanvasElement.prototype.getContext);
    asked.mockClear();
    for (let frame = 0; frame < 10; frame += 1) getSharedFireShaderEngine();
    expect(asked).toHaveBeenCalledTimes(1);
    refuse = false;
    vi.advanceTimersByTime(2100);
    expect(getSharedFireShaderEngine().isLost?.()).toBe(false);
  });

  it('defers an offscreen fallback and repaints a static bauble when it comes back', () => {
    stubReducedMotion(true);
    const fire = useWishlistFireShader();
    controllers.push(fire);
    const { el, canvas } = createCardElement('far');
    fire.registerCard('far', el, canvas, true, 0, false);
    fire.flareAll();
    expect(fire.isLoopRunning()).toBe(false);
    for (let i = 0; i < 2; i++) {
      fire.setCardNearby('far', true);
      expect(fire.isLoopRunning()).toBe(true);
      vi.advanceTimersByTime(32);
      expect(fire.isLoopRunning()).toBe(false);
      expect(canvas.width).toBeGreaterThan(1);
      fire.setCardNearby('far', false);
      expect(canvas.width).toBe(1);
    }
  });

  it('keeps rAF loop asleep when only cold cards are registered', () => {
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame');
    const fire = useWishlistFireShader();
    controllers.push(fire);
    const { el, canvas } = createCardElement('cold-1');

    fire.registerCard('cold-1', el, canvas, false, 0);

    expect(fire.isLoopRunning()).toBe(false);
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('starts ignition wave with empty bauble, running loop, and snowdrift thermal state on setCardHot(true)', () => {
    const fire = useWishlistFireShader();
    controllers.push(fire);
    const { el, canvas } = createCardElement('wish-1');

    fire.registerCard('wish-1', el, canvas, false, 0);
    snowMocks.setSnowdriftThermalState.mockClear();

    fire.setCardHot('wish-1', true, { animate: true });

    expect(el.style.getPropertyValue('--lantern-open')).toBe('1.000');
    expect(el.style.getPropertyValue('--bauble-lit')).toBe('0.000');
    expect(fire.isLoopRunning()).toBe(true);
    expect(snowMocks.setSnowdriftThermalState).toHaveBeenCalledWith(el, {
      hot: true,
      waveActive: true,
      wavePhase: 0,
    });
  });

  it('runs 440ms pop burst on setCardHot(false), spawns pop particles once past 0.23, and syncs snowdrift hot=false', () => {
    const fire = useWishlistFireShader();
    controllers.push(fire);
    const { el, canvas } = createCardElement('wish-2');

    fire.registerCard('wish-2', el, canvas, true, 0);
    snowMocks.setSnowdriftThermalState.mockClear();

    fire.setCardHot('wish-2', false, { animate: true });

    expect(el.classList.contains('is-popping')).toBe(true);
    expect(snowMocks.setSnowdriftThermalState).toHaveBeenCalledWith(
      el,
      expect.objectContaining({ hot: false, waveActive: false }),
    );
    expect(snowMocks.triggerWinterFlamePopBurst).not.toHaveBeenCalled();

    // Advance past 0.23 * 440ms (~101ms) so pop burst triggers once
    vi.advanceTimersByTime(160);
    expect(snowMocks.triggerWinterFlamePopBurst).toHaveBeenCalledTimes(1);
    expect(el.classList.contains('is-popping')).toBe(true);

    // Advance past 440ms so pop finishes and .is-popping is removed
    vi.advanceTimersByTime(320);
    expect(el.classList.contains('is-popping')).toBe(false);
    expect(el.style.getPropertyValue('--bauble-pop-scale')).toBe('1');
  });

  it('wakes a sleeping loop on mouse pointermove within 148px of a hot bauble and updates flare and angle on tick', () => {
    // In reduced motion a hot card sleeps after drawing its initial static frame,
    // allowing us to verify pointermove wakes the loop and drives flare + pendulum angle.
    stubReducedMotion(true);
    const fire = useWishlistFireShader();
    controllers.push(fire);
    const { el, canvas } = createCardElement('wish-3');

    fire.registerCard('wish-3', el, canvas, true, 0);
    vi.advanceTimersByTime(32);
    expect(fire.isLoopRunning()).toBe(false);

    // Bauble is at rect.left + 21 = 121, rect.top + 25 = 125.
    // First move initializes prevPtr; second move gives stepDist > 0.35 within 148px.
    dispatchMouseMove(110, 120);
    vi.advanceTimersByTime(16);
    dispatchMouseMove(135, 125);

    expect(fire.isLoopRunning()).toBe(true);

    vi.advanceTimersByTime(32);
    const flare = Number(el.style.getPropertyValue('--bauble-flare'));
    const angle = el.style.getPropertyValue('--bauble-angle');
    expect(flare).toBeGreaterThan(0);
    expect(angle).toMatch(/rad$/);
    expect(angle).not.toBe('0.0000rad');
  });

  it('wakes a sleeping loop on touch swipe near a hot bauble and updates flare and angle', () => {
    stubReducedMotion(true);
    const fire = useWishlistFireShader();
    controllers.push(fire);
    const { el, canvas } = createCardElement('wish-touch');

    fire.registerCard('wish-touch', el, canvas, true, 0);
    vi.advanceTimersByTime(32);
    expect(fire.isLoopRunning()).toBe(false);

    dispatchPointerDown(105, 120, 'touch');
    vi.advanceTimersByTime(16);
    dispatchMouseMove(140, 125, 'touch');
    dispatchPointerUp(140, 125, 'touch');

    expect(fire.isLoopRunning()).toBe(true);
    vi.advanceTimersByTime(32);
    expect(Number(el.style.getPropertyValue('--bauble-flare'))).toBeGreaterThan(0);
    expect(el.style.getPropertyValue('--bauble-angle')).not.toBe('0.0000rad');
  });

  it('dispose() cancels rAF and removes window pointermove and document visibilitychange listeners', () => {
    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');
    const winRemoveSpy = vi.spyOn(window, 'removeEventListener');
    const docRemoveSpy = vi.spyOn(document, 'removeEventListener');

    const fire = useWishlistFireShader();
    const { el, canvas } = createCardElement('wish-4');
    fire.registerCard('wish-4', el, canvas, true, 0);
    expect(fire.isLoopRunning()).toBe(true);

    fire.dispose();

    expect(fire.isLoopRunning()).toBe(false);
    expect(cancelSpy).toHaveBeenCalled();
    expect(winRemoveSpy).toHaveBeenCalledWith('pointermove', expect.any(Function));
    expect(docRemoveSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));

    // Events after dispose do not restart the loop
    dispatchMouseMove(110, 120);
    dispatchMouseMove(130, 125);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fire.isLoopRunning()).toBe(false);
  });

  it('keeps top-edge flame frequency decoupled from u_converge and calms inflow rates in fragment shader', () => {
    expect(WISHLIST_FIRE_FRAGMENT_SHADER).not.toMatch(/t\s*\*\s*\([^)]*u_converge/);
    expect(WISHLIST_FIRE_FRAGMENT_SHADER).toContain('topLeanShift = u_converge * max(0.0, p.y - (halfS.y - 4.0)) * 0.36;');
    expect(WISHLIST_FIRE_FRAGMENT_SHADER).toContain('+ t * 1.05;');
    expect(WISHLIST_FIRE_FRAGMENT_SHADER).toContain('r / 13.0 + t * 1.40');
    expect(WISHLIST_FIRE_FRAGMENT_SHADER).toContain('curlIn * 0.65, t * 1.25');
    expect(WISHLIST_FIRE_FRAGMENT_SHADER).toContain('r * 0.08 + t * 1.30');
  });

  it('uses 9200ms wave duration, calm 0.20..0.97 tailPos, 0.58..0.98 inflow, and 0.64..0.96 bauble kindling', () => {
    expect(WISHLIST_FIRE_WAVE_DURATION_MS).toBe(9200);

    const early = computeWishlistWaveTimeline(0.20, true, true);
    expect(early.tailPos).toBe(0);
    expect(early.inflow).toBe(0);

    const mid = computeWishlistWaveTimeline(0.58, true, true);
    expect(mid.inflow).toBe(0);
    expect(mid.tailPos).toBeGreaterThan(0.45);
    expect(mid.tailPos).toBeLessThan(0.55);

    const end = computeWishlistWaveTimeline(0.98, true, true);
    expect(end.tailPos).toBe(1);
    expect(end.inflow).toBe(1);

    // Check smooth tailPos pacing across top edge without steep mid-curve spike
    const stepA = computeWishlistWaveTimeline(0.60, true, true).tailPos - computeWishlistWaveTimeline(0.50, true, true).tailPos;
    const stepB = computeWishlistWaveTimeline(0.85, true, true).tailPos - computeWishlistWaveTimeline(0.75, true, true).tailPos;
    expect(stepA / stepB).toBeLessThan(1.4);

    const fire = useWishlistFireShader();
    controllers.push(fire);
    const { el, canvas } = createCardElement('wish-calm');
    fire.registerCard('wish-calm', el, canvas, false, 0);
    fire.setCardHot('wish-calm', true, { animate: true });

    // Before 0.64 (~5888ms), wave is still active and bauble remains unlit
    vi.advanceTimersByTime(5600);
    expect(Number(el.dataset.wavePhase)).toBeGreaterThan(0.55);
    expect(Number(el.dataset.wavePhase)).toBeLessThan(0.64);
    expect(el.style.getPropertyValue('--bauble-lit')).toBe('0.000');

    // Past old 6800ms duration, 9200ms wave is still smoothly running and kindling
    vi.advanceTimersByTime(1400);
    expect(Number(el.dataset.wavePhase)).toBeGreaterThan(0.70);
    expect(Number(el.dataset.wavePhase)).toBeLessThan(0.85);
    expect(Number(el.style.getPropertyValue('--bauble-lit'))).toBeGreaterThan(0.05);
    expect(Number(el.style.getPropertyValue('--bauble-lit'))).toBeLessThan(0.95);

    // By 9200ms wave finishes and bauble reaches full brightness
    vi.advanceTimersByTime(2400);
    expect(el.dataset.wavePhase).toBe('1.000');
    expect(el.style.getPropertyValue('--bauble-lit')).toBe('1.000');
  });
});
