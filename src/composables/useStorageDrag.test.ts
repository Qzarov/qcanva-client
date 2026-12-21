// @vitest-environment jsdom

import { effectScope } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DropVerdict } from '../storage-control/dropRules';
import { MAX_THROW_PX, projectThrow, useStorageDrag } from './useStorageDrag';

function clock() {
  let t = 1000;
  const cbs = new Map<number, (t: number) => void>();
  let id = 0;
  return {
    now: () => t,
    request: (f: (t: number) => void) => { id += 1; cbs.set(id, f); return id; },
    cancel: (n: number) => { cbs.delete(n); },
    advance(ms: number) { t += ms; },
    frame(ms = 16) {
      t += ms;
      const run = [...cbs.values()];
      cbs.clear();
      for (const f of run) f(t);
    },
    get pending() { return cbs.size > 0; },
  };
}

// Cells are 100 px squares: pc at x 0..100, phone at 300..400, hub at 600..700, all at y 0..100.
const CELLS: Record<string, { x: number; y: number }> = { pc: { x: 50, y: 50 }, phone: { x: 350, y: 50 }, hub: { x: 650, y: 50 } };
function targetAt(x: number, y: number): string | null {
  for (const [id, c] of Object.entries(CELLS)) {
    if (Math.abs(x - c.x) <= 64 && Math.abs(y - c.y) <= 64) return id;
  }
  return null;
}

interface Setup {
  c: ReturnType<typeof clock>;
  drag: ReturnType<typeof useStorageDrag>;
  ghostEl: HTMLElement;
  onDrop: ReturnType<typeof vi.fn>;
  onReject: ReturnType<typeof vi.fn>;
  verdicts: Record<string, DropVerdict>;
  reduced: { on: boolean };
  pos: () => { x: number; y: number; k: number };
}

function setup(): Setup {
  const c = clock();
  const onDrop = vi.fn();
  const onReject = vi.fn();
  const verdicts: Record<string, DropVerdict> = { pc: { ok: true }, phone: { ok: true }, hub: { ok: false, why: 'read_only' } };
  const reduced = { on: false };
  const scope = effectScope();
  const drag = scope.run(() => useStorageDrag({
    targetAt,
    centerOf: (id) => CELLS[id] ?? null,
    verdict: (_row, id) => verdicts[id] ?? { ok: false, why: 'policy_unknown' },
    label: (id) => id,
    onDrop,
    onReject,
    reducedMotion: () => reduced.on,
    scheduler: { now: c.now, request: c.request, cancel: c.cancel },
  }))!;
  const ghostEl = document.createElement('div');
  document.body.append(ghostEl);
  return {
    c, drag, ghostEl, onDrop, onReject, verdicts, reduced,
    pos: () => {
      const m = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0\) scale\(([-\d.e]+)\)/.exec(ghostEl.style.transform);
      return m ? { x: Number(m[1]), y: Number(m[2]), k: Number(m[3]) } : { x: NaN, y: NaN, k: NaN };
    },
  };
}

let pid = 1;
function tokenEl(left = 100, top = 200): HTMLElement {
  const el = document.createElement('button');
  el.getBoundingClientRect = () => ({ left, top, right: left + 80, bottom: top + 30, width: 80, height: 30, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  document.body.append(el);
  return el;
}
function down(s: Setup, x: number, y: number, rowId = 'docs', from: string | null = null, el = tokenEl()) {
  s.drag.onPointerDown({ button: 0, pointerType: 'mouse', pointerId: pid, clientX: x, clientY: y, currentTarget: el, target: el } as unknown as PointerEvent, rowId, from);
  return el;
}
function fire(type: 'pointermove' | 'pointerup' | 'pointercancel', x = 0, y = 0) {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
  Object.defineProperty(e, 'pointerId', { value: pid });
  window.dispatchEvent(e);
}
/** Moves the pointer in steps of 16 ms and shows the ghost element to the composable. */
function dragTo(s: Setup, from: [number, number], to: [number, number], steps = 6) {
  down(s, ...from);
  fire('pointermove', from[0] + 8, from[1] + 8);
  s.drag.setGhostEl(s.ghostEl);
  for (let i = 1; i <= steps; i += 1) {
    s.c.advance(16);
    fire('pointermove', from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
  }
}
function settle(s: Setup, max = 400) {
  let n = 0;
  while (s.c.pending && n < max) { s.c.frame(); n += 1; }
}

beforeEach(() => {
  pid += 1;
  document.body.innerHTML = '';
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('projectThrow', () => {
  it('carries a throw, never further than 140 px, in both directions', () => {
    expect(projectThrow(0)).toBe(0);
    expect(projectThrow(500)).toBeGreaterThan(0);
    expect(projectThrow(500)).toBeLessThan(MAX_THROW_PX);
    expect(projectThrow(1_000_000)).toBe(MAX_THROW_PX);
    expect(projectThrow(-1_000_000)).toBe(-MAX_THROW_PX);
    expect(MAX_THROW_PX).toBe(140);
  });
});

describe('useStorageDrag', () => {
  it('does not start a drag below the pixel threshold', () => {
    const s = setup();
    down(s, 100, 215);
    fire('pointermove', 103, 217);
    expect(s.drag.ghost.value).toBeNull();
    fire('pointerup');
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.onReject).not.toHaveBeenCalled();
  });

  it('a drop on a cell lands the token there and reports it once', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    expect(s.drag.ghost.value).toMatchObject({ rowId: 'docs', from: null });
    expect(s.drag.overOk.value).toBe('phone');
    s.c.advance(300); // held still: no throw
    fire('pointerup', 350, 50);
    expect(s.onDrop).not.toHaveBeenCalled(); // not before it has landed
    settle(s);
    expect(s.onDrop).toHaveBeenCalledTimes(1);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'phone', null);
    expect(s.onReject).not.toHaveBeenCalled();
    const p = s.pos();
    expect(p.k).toBeCloseTo(0.45, 1);
  });

  it('remembers where a token came from (another device)', () => {
    const s = setup();
    down(s, 360, 60, 'docs', 'phone');
    fire('pointermove', 330, 60);
    s.drag.setGhostEl(s.ghostEl);
    fire('pointermove', 60, 55);
    s.c.advance(300);
    fire('pointerup', 60, 55);
    settle(s);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'pc', 'phone');
  });

  it('a drop back on the source place is not a drop', () => {
    const s = setup();
    down(s, 360, 60, 'docs', 'phone');
    fire('pointermove', 330, 60);
    s.drag.setGhostEl(s.ghostEl);
    fire('pointermove', 350, 50);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.onReject).not.toHaveBeenCalled();
  });

  it('a rejected drop springs back home and calls nothing but onReject', () => {
    const s = setup();
    dragTo(s, [120, 215], [650, 50]);
    expect(s.drag.overNo.value).toBe('hub');
    s.c.advance(300);
    fire('pointerup', 650, 50);
    expect(s.onReject).toHaveBeenCalledTimes(1);
    expect(s.onReject).toHaveBeenCalledWith('docs', 'hub', { ok: false, why: 'read_only' });
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.pos().x).toBeCloseTo(100, 0); // the token's own left edge
    expect(s.pos().y).toBeCloseTo(200, 0);
    expect(s.pos().k).toBeCloseTo(1, 2);
  });

  it('each kind of rejection springs back', () => {
    for (const why of ['not_own', 'policy_unknown', 'no_space', 'no_albums', 'already'] as const) {
      pid += 1;
      const s = setup();
      s.verdicts.phone = { ok: false, why };
      dragTo(s, [120, 215], [350, 50]);
      s.c.advance(300);
      fire('pointerup', 350, 50);
      settle(s);
      expect(s.onReject, why).toHaveBeenCalledTimes(1);
      expect(s.onDrop, why).not.toHaveBeenCalled();
      expect(s.pos().x, why).toBeCloseTo(100, 0);
    }
  });

  it('a drop on empty space springs back without a word', () => {
    const s = setup();
    dragTo(s, [120, 215], [480, 300]);
    s.c.advance(300);
    fire('pointerup', 480, 300);
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.onReject).not.toHaveBeenCalled();
    expect(s.pos().x).toBeCloseTo(100, 0);
  });

  it('an interrupted drag (pointercancel) springs back and drops nothing', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    fire('pointercancel');
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.onReject).not.toHaveBeenCalled();
    expect(s.pos().x).toBeCloseTo(100, 0);
  });

  it('Escape cancels the drag', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.pos().x).toBeCloseTo(100, 0);
  });

  it('a throw is projected to a cell, at most 140 px away', () => {
    // Released 60 px short of the phone cell (its edge is at x=286), moving fast to the right.
    const s = setup();
    down(s, 120, 60);
    fire('pointermove', 130, 60);
    s.drag.setGhostEl(s.ghostEl);
    for (let i = 0; i < 5; i += 1) { s.c.advance(10); fire('pointermove', 130 + i * 24, 60); }
    // End x=226 at ~1900 px/s: the projection is capped at 140, so 366: inside the phone cell.
    fire('pointerup', 226, 60);
    settle(s);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'phone', null);
  });

  it('a throw does not reach a cell beyond the 140 px limit', () => {
    const s = setup();
    down(s, 120, 60);
    fire('pointermove', 130, 60);
    s.drag.setGhostEl(s.ghostEl);
    // The hub cell starts at x=586. End at x=440 at a huge speed: 440 + 140 = 580, still short of it.
    for (let i = 0; i < 5; i += 1) { s.c.advance(2); fire('pointermove', 340 + i * 25, 60); }
    fire('pointerup', 440, 60);
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.onReject).not.toHaveBeenCalled();
  });

  it('the token can be caught while it is flying: no drop, then it goes where the finger lets go', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    for (let i = 0; i < 3; i += 1) s.c.frame();
    const mid = s.pos();
    expect(mid.x).not.toBeCloseTo(100, 0);
    // Caught by the finger half-way.
    s.drag.onGhostPointerDown({ button: 0, pointerType: 'mouse', pointerId: pid, clientX: mid.x + 10, clientY: mid.y + 10, currentTarget: s.ghostEl, preventDefault: () => undefined } as unknown as PointerEvent);
    expect(s.c.pending).toBe(false);
    expect(s.drag.dragging.value).toBe(true);
    for (let i = 0; i < 50; i += 1) s.c.frame();
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.pos().x).toBeCloseTo(mid.x, 3); // it stayed where it was caught
    // It follows the finger again and is dropped on the other cell.
    s.c.advance(16);
    fire('pointermove', 60, 55);
    s.c.advance(300);
    fire('pointerup', 60, 55);
    settle(s);
    expect(s.onDrop).toHaveBeenCalledTimes(1);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'pc', null);
  });

  it('with reduced motion nothing springs: the drop is immediate and the token only fades', () => {
    const s = setup();
    s.reduced.on = true;
    dragTo(s, [120, 215], [350, 50]);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    expect(s.c.pending).toBe(false);
    expect(s.onDrop).toHaveBeenCalledTimes(1);
    expect(s.drag.fading.value).toBe(true);
    expect(s.pos().k).toBe(1);
    vi.advanceTimersByTime(200);
    expect(s.drag.ghost.value).toBeNull();
  });

  it('with reduced motion a rejected drop is also instant', () => {
    const s = setup();
    s.reduced.on = true;
    dragTo(s, [120, 215], [650, 50]);
    s.c.advance(300);
    fire('pointerup', 650, 50);
    expect(s.c.pending).toBe(false);
    expect(s.onReject).toHaveBeenCalledTimes(1);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.pos().x).toBe(100);
  });

  it('the keyboard path applies the same rules', () => {
    const s = setup();
    expect(s.drag.dropOn('docs', 'phone', null)).toBe(true);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'phone', null);
    expect(s.drag.dropOn('docs', 'hub', null)).toBe(false);
    expect(s.onReject).toHaveBeenCalledWith('docs', 'hub', { ok: false, why: 'read_only' });
    expect(s.onDrop).toHaveBeenCalledTimes(1);
  });

  it('a click that ends a drag is swallowed once', () => {
    const s = setup();
    dragTo(s, [120, 215], [480, 300]);
    fire('pointerup', 480, 300);
    expect(s.drag.consumeClick()).toBe(true);
    expect(s.drag.consumeClick()).toBe(false);
  });

  it('stops listening to the window after the drag', () => {
    const s = setup();
    const spy = vi.spyOn(window, 'removeEventListener');
    dragTo(s, [120, 215], [480, 300]);
    fire('pointerup', 480, 300);
    const removed = spy.mock.calls.map((c) => c[0]);
    expect(removed).toEqual(expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel']));
    spy.mockRestore();
  });
});
