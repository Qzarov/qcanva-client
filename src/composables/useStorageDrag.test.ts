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
let cells = CELLS;
function targetAt(x: number, y: number): string | null {
  for (const [id, c] of Object.entries(cells)) {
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
    centerOf: (id) => cells[id] ?? null,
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
  cells = CELLS;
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

  it('the ghost shrinks smoothly on landing, not in a jump', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    const ks: number[] = [s.pos().k];
    while (s.c.pending && ks.length < 300) { s.c.frame(); ks.push(s.pos().k); }
    // Never a step bigger than a few percent per frame, and still large a few frames in.
    for (let i = 1; i < ks.length; i += 1) expect(Math.abs(ks[i]! - ks[i - 1]!)).toBeLessThan(0.12);
    expect(ks[4]).toBeGreaterThan(0.6);
    expect(ks[ks.length - 1]).toBeCloseTo(0.45, 3);
  });

  it('a new pointerdown during the flight finishes the old drop first, and the new ghost survives', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    s.c.frame(); s.c.frame();
    expect(s.onDrop).not.toHaveBeenCalled();
    // Another token is taken while the first is still in the air.
    down(s, 130, 260, 'other');
    expect(s.onDrop).toHaveBeenCalledTimes(1);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'phone', null);
    expect(s.drag.ghost.value).toBeNull();
    fire('pointermove', 150, 240);
    s.drag.setGhostEl(s.ghostEl);
    expect(s.drag.ghost.value?.rowId).toBe('other');
    // The old springs are gone: frames pass, nothing removes or moves the new ghost.
    for (let i = 0; i < 80; i += 1) s.c.frame();
    expect(s.drag.ghost.value?.rowId).toBe('other');
    expect(s.drag.dragging.value).toBe(true);
    expect(s.onDrop).toHaveBeenCalledTimes(1);
    expect(s.pos().x).toBeCloseTo(150 - 30, 0);
    fire('pointermove', 60, 55);
    s.c.advance(300);
    fire('pointerup', 60, 55);
    settle(s);
    expect(s.onDrop).toHaveBeenCalledTimes(2);
    expect(s.onDrop).toHaveBeenLastCalledWith('other', 'pc', null);
  });

  it('a throwing drop callback during a cut-short flight still clears the ghost', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    s.c.frame(); s.c.frame();
    s.onDrop.mockImplementation(() => { throw new Error('boom'); });
    expect(() => down(s, 130, 260, 'other')).toThrow('boom');
    expect(s.drag.ghost.value).toBeNull();
  });

  it('a new pointerdown during the fade also clears the old ghost', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    settle(s);
    expect(s.drag.fading.value).toBe(true);
    down(s, 130, 260, 'other');
    expect(s.drag.ghost.value).toBeNull();
    expect(s.drag.fading.value).toBe(false);
    vi.advanceTimersByTime(300);
    fire('pointermove', 150, 240);
    expect(s.drag.ghost.value?.rowId).toBe('other');
    expect(s.onDrop).toHaveBeenCalledTimes(1);
  });

  it('asks the rules again when the token lands: a place that now refuses springs it back with the reason', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    expect(s.onReject).not.toHaveBeenCalled();
    s.c.frame();
    s.verdicts.phone = { ok: false, why: 'no_space', need: 10, free: 1 };
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.onReject).toHaveBeenCalledTimes(1);
    expect(s.onReject).toHaveBeenCalledWith('docs', 'phone', { ok: false, why: 'no_space', need: 10, free: 1 });
    expect(s.pos().x).toBeCloseTo(100, 0);
    expect(s.pos().k).toBeCloseTo(1, 2);
    vi.advanceTimersByTime(300);
    expect(s.drag.ghost.value).toBeNull();
  });

  it('asks again also when a new pointerdown cuts the flight short', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    s.c.frame();
    s.verdicts.phone = { ok: false, why: 'policy_unknown' };
    down(s, 130, 260, 'other');
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.onReject).toHaveBeenCalledTimes(1);
  });

  it('a fast release over a cell, thrown toward another, drops on the other', () => {
    cells = { pc: { x: 50, y: 50 }, tab: { x: 200, y: 50 } };
    const s = setup();
    s.verdicts.tab = { ok: true };
    down(s, 20, 60);
    fire('pointermove', 30, 60);
    s.drag.setGhostEl(s.ghostEl);
    // ~2400 px/s to the right, lifted at x=60 (inside pc): the throw (+140) lands at 200, inside tab.
    for (let i = 0; i < 4; i += 1) { s.c.advance(10); fire('pointermove', 30 + i * 10, 60); }
    expect(s.drag.overOk.value).toBe('tab');
    fire('pointerup', 60, 60);
    settle(s);
    expect(s.onDrop).toHaveBeenCalledTimes(1);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'tab', null);
  });

  it('a slow release over a cell drops on that cell, whatever lies ahead', () => {
    cells = { pc: { x: 50, y: 50 }, tab: { x: 200, y: 50 } };
    const s = setup();
    s.verdicts.tab = { ok: true };
    down(s, 20, 60);
    fire('pointermove', 30, 60);
    s.drag.setGhostEl(s.ghostEl);
    // 200 px/s: below the 250 px/s limit, so the point under the finger decides.
    for (let i = 0; i < 4; i += 1) { s.c.advance(50); fire('pointermove', 40 + i * 10, 60); }
    expect(s.drag.overOk.value).toBe('pc');
    fire('pointerup', 70, 60);
    settle(s);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'pc', null);
  });

  it('while dragging fast, the highlight follows the projected target; at rest, the point under the finger', () => {
    cells = { pc: { x: 50, y: 50 }, tab: { x: 200, y: 50 } };
    const s = setup();
    s.verdicts.tab = { ok: true };
    down(s, 20, 60);
    fire('pointermove', 30, 60);
    s.drag.setGhostEl(s.ghostEl);
    for (let i = 0; i < 4; i += 1) { s.c.advance(10); fire('pointermove', 30 + i * 10, 60); }
    expect(s.drag.overOk.value).toBe('tab');
    // The finger rests over pc: speed falls to zero and the highlight comes back to pc.
    s.c.advance(40);
    for (let i = 0; i < 6; i += 1) { s.c.advance(40); fire('pointermove', 60, 60); }
    expect(s.drag.overOk.value).toBe('pc');
  });

  it('a release after the finger rested has no speed: the point under the finger decides', () => {
    const s = setup();
    down(s, 120, 60);
    fire('pointermove', 130, 60);
    s.drag.setGhostEl(s.ghostEl);
    for (let i = 0; i < 5; i += 1) { s.c.advance(10); fire('pointermove', 130 + i * 24, 60); }
    s.c.advance(200);
    fire('pointerup', 226, 60);
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
  });

  it('a second finger or another pointer does not move or end the drag', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    const before = s.pos();
    const stray = (type: 'pointermove' | 'pointerup', x: number, y: number) => {
      const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(e, 'pointerId', { value: pid + 100 });
      window.dispatchEvent(e);
    };
    stray('pointermove', 600, 600);
    expect(s.pos()).toEqual(before);
    stray('pointerup', 600, 600);
    expect(s.drag.dragging.value).toBe(true);
    expect(s.onDrop).not.toHaveBeenCalled();
    // A second pointerdown while one session lives is ignored too.
    s.drag.onPointerDown({ button: 0, pointerType: 'touch', pointerId: pid + 100, clientX: 1, clientY: 1, currentTarget: tokenEl() } as unknown as PointerEvent, 'other', null);
    s.c.advance(300);
    fire('pointerup', 350, 50);
    settle(s);
    expect(s.onDrop).toHaveBeenCalledTimes(1);
    expect(s.onDrop).toHaveBeenCalledWith('docs', 'phone', null);
  });

  it('a window blur cancels the drag and springs back', () => {
    const s = setup();
    dragTo(s, [120, 215], [350, 50]);
    window.dispatchEvent(new Event('blur'));
    settle(s);
    expect(s.onDrop).not.toHaveBeenCalled();
    expect(s.pos().x).toBeCloseTo(100, 0);
  });

  it('only the primary mouse button starts a drag', () => {
    const s = setup();
    s.drag.onPointerDown({ button: 2, pointerType: 'mouse', pointerId: pid, clientX: 100, clientY: 215, currentTarget: tokenEl() } as unknown as PointerEvent, 'docs', null);
    fire('pointermove', 200, 215);
    expect(s.drag.ghost.value).toBeNull();
    // Touch has no button: it starts.
    s.drag.onPointerDown({ button: 0, pointerType: 'touch', pointerId: pid, clientX: 100, clientY: 215, currentTarget: tokenEl() } as unknown as PointerEvent, 'docs', null);
    fire('pointermove', 200, 215);
    expect(s.drag.ghost.value).not.toBeNull();
  });

  it('nothing is picked up while a menu or modal is open on top', () => {
    const s = setup();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.append(menu);
    down(s, 100, 215);
    fire('pointermove', 200, 215);
    expect(s.drag.ghost.value).toBeNull();
    menu.remove();
    down(s, 100, 215);
    fire('pointermove', 200, 215);
    expect(s.drag.ghost.value).not.toBeNull();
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
    expect(removed).toEqual(expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel', 'keydown', 'blur']));
    spy.mockRestore();
  });
});
