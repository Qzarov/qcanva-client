import { describe, expect, it, vi } from 'vitest';
import { PIXEL_REST, Spring, isAtRest, stepSpring } from './spring';

/** A manual frame clock. */
function clock() {
  let t = 0;
  let cb: ((t: number) => void) | null = null;
  let id = 0;
  return {
    now: () => t,
    request: (f: (t: number) => void) => { cb = f; id += 1; return id; },
    cancel: () => { cb = null; },
    frame(ms = 16) { t += ms; const f = cb; cb = null; f?.(t); },
    get pending() { return cb !== null; },
  };
}

function run(c: ReturnType<typeof clock>, max = 600) {
  let n = 0;
  while (c.pending && n < max) { c.frame(); n += 1; }
  return n;
}

describe('Spring', () => {
  it('converges on the target and stops asking for frames', () => {
    const c = clock();
    const seen: number[] = [];
    const s = new Spring(0, (x) => seen.push(x), { ...PIXEL_REST, ...c });
    const done = vi.fn();
    s.onDone = done;
    s.to(100, { response: 0.3 });
    const frames = run(c);
    expect(frames).toBeLessThan(120);
    expect(s.x).toBe(100);
    expect(s.v).toBe(0);
    expect(done).toHaveBeenCalledTimes(1);
    expect(c.pending).toBe(false);
  });

  it('settles inside the pixel threshold, not at an exact float', () => {
    const rest = { x: 100.3, v: 5 };
    expect(isAtRest(rest, 100, PIXEL_REST.restDelta, PIXEL_REST.restVelocity)).toBe(true);
    expect(isAtRest({ x: 100.6, v: 0 }, 100, PIXEL_REST.restDelta, PIXEL_REST.restVelocity)).toBe(false);
    expect(isAtRest({ x: 100, v: 20 }, 100, PIXEL_REST.restDelta, PIXEL_REST.restVelocity)).toBe(false);
  });

  it('a release velocity is carried into the spring', () => {
    const c = clock();
    const s = new Spring(0, () => undefined, { ...PIXEL_REST, ...c });
    s.to(0, { velocity: 2000, response: 0.3 });
    c.frame();
    expect(s.x).toBeGreaterThan(5);
  });

  it('keeps its velocity when the target changes', () => {
    const c = clock();
    const s = new Spring(0, () => undefined, { ...PIXEL_REST, ...c });
    s.to(100, { response: 0.4 });
    for (let i = 0; i < 8; i += 1) c.frame();
    const v = s.v;
    const x = s.x;
    expect(v).toBeGreaterThan(100);
    s.to(300);
    // Nothing jumped: same place, same speed, the next frame continues in the same direction.
    expect(s.x).toBe(x);
    expect(s.v).toBe(v);
    c.frame();
    expect(s.x).toBeGreaterThan(x);
    run(c);
    expect(s.x).toBe(300);
  });

  it('stop() freezes it where it is, without calling onDone', () => {
    const c = clock();
    const s = new Spring(0, () => undefined, { ...PIXEL_REST, ...c });
    const done = vi.fn();
    s.onDone = done;
    s.to(100);
    for (let i = 0; i < 4; i += 1) c.frame();
    const x = s.x;
    s.stop();
    expect(c.pending).toBe(false);
    expect(s.x).toBe(x);
    expect(done).not.toHaveBeenCalled();
  });

  it('jumps at once when motion is reduced', () => {
    const c = clock();
    const seen: number[] = [];
    const s = new Spring(0, (x) => seen.push(x), { ...PIXEL_REST, ...c, instant: () => true });
    const done = vi.fn();
    s.onDone = done;
    s.to(50, { velocity: 900 });
    expect(s.x).toBe(50);
    expect(done).toHaveBeenCalledTimes(1);
    expect(c.pending).toBe(false);
    expect(seen[seen.length - 1]).toBe(50);
  });

  it('stepSpring overshoots when under-damped and does not when critically damped', () => {
    let a = { x: 0, v: 0 };
    let b = { x: 0, v: 0 };
    let maxA = 0;
    let maxB = 0;
    for (let i = 0; i < 120; i += 1) {
      a = stepSpring(a, 100, 0.016, 0.34, 0.5);
      b = stepSpring(b, 100, 0.016, 0.34, 1);
      maxA = Math.max(maxA, a.x);
      maxB = Math.max(maxB, b.x);
    }
    expect(maxA).toBeGreaterThan(100);
    expect(maxB).toBeLessThanOrEqual(100.01);
  });
});
