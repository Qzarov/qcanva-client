import { getCurrentInstance, onBeforeUnmount, ref, shallowRef } from 'vue';
import { hasActiveTopOverlay } from '../ui/topLayerGuard';
import { PIXEL_REST, Spring, type SpringConfig } from '../storage-control/spring';
import type { DropVerdict } from '../storage-control/dropRules';

/** A throw is projected at most this far (px) from the point where the finger lifted. */
export const MAX_THROW_PX = 140;
const DRAG_THRESHOLD_PX = 7;
const IDLE_MS = 80;
const FADE_MS = 130;
const GHOST_END_SCALE = 0.45;

/** How far a release velocity (px/s) carries a token: a 0.99 deceleration rate, clamped. */
export function projectThrow(velocity: number): number {
  return Math.max(-MAX_THROW_PX, Math.min(MAX_THROW_PX, ((velocity / 1000) * 0.99) / (1 - 0.99)));
}

export interface DragGhost {
  rowId: string;
  label: string;
  from: string | null;
}

export interface UseStorageDragOptions {
  /** The place whose cell is under a point, or null. */
  targetAt: (x: number, y: number) => string | null;
  /** Where the token lands inside a cell (viewport px, the point the token's centre goes to). */
  centerOf: (placeId: string) => { x: number; y: number } | null;
  verdict: (rowId: string, placeId: string) => DropVerdict;
  label: (rowId: string) => string;
  /** An accepted drop, after the token has landed. `from` is the place it was dragged from, if any. */
  onDrop: (rowId: string, placeId: string, from: string | null) => void;
  /** A drop the place does not accept. The token springs back and nothing else happens. */
  onReject: (rowId: string, placeId: string, verdict: Extract<DropVerdict, { ok: false }>) => void;
  reducedMotion?: () => boolean;
  scheduler?: Pick<SpringConfig, 'now' | 'request' | 'cancel'>;
}

interface Sample { x: number; y: number; t: number }
interface Session {
  rowId: string;
  from: string | null;
  pid: number | null;
  sx: number;
  sy: number;
  ox: number;
  oy: number;
  home: { x: number; y: number };
  started: boolean;
  samples: Sample[];
  captureEl: Element | null;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useStorageDrag(opts: UseStorageDragOptions) {
  const ghost = shallowRef<DragGhost | null>(null);
  const fading = ref(false);
  /** The place the token is over: `ok` takes the drop, `no` rejects it. */
  const overOk = ref<string | null>(null);
  const overNo = ref<string | null>(null);
  const dragging = ref(false);

  let ghostEl: HTMLElement | null = null;
  let session: Session | null = null;
  let pos = { x: 0, y: 0, k: 1 };
  let flight: { token: number; springs: Spring[] } | null = null;
  let flightSeq = 0;
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let listening = false;
  let justDragged = false;

  const rm = () => (opts.reducedMotion ? opts.reducedMotion() : prefersReducedMotion());
  const springCfg = (): Partial<SpringConfig> => ({ ...PIXEL_REST, instant: rm, ...opts.scheduler });

  function paint() {
    if (!ghostEl) return;
    ghostEl.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) scale(${pos.k})`;
  }
  function setGhostEl(el: HTMLElement | null) {
    ghostEl = el;
    paint();
  }

  /* ---- raw pointer session: attached on pointerdown, detached on pointerup (allowlisted drag file) ---- */
  function listen() {
    if (listening || typeof window === 'undefined') return;
    listening = true;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onCancel);
  }
  function unlisten() {
    if (!listening || typeof window === 'undefined') return;
    listening = false;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', onCancel);
  }

  function clearFade() {
    if (fadeTimer) clearTimeout(fadeTimer);
    fadeTimer = null;
    fading.value = false;
  }
  function removeGhost() {
    clearFade();
    ghost.value = null;
    ghostEl = null;
    dragging.value = false;
    overOk.value = null;
    overNo.value = null;
  }
  function fadeOut() {
    fading.value = true;
    const token = flightSeq;
    fadeTimer = setTimeout(() => {
      if (token === flightSeq) removeGhost();
    }, FADE_MS);
  }

  /** Begin a session on a token: the drag itself starts after the pointer moved a few pixels. */
  function onPointerDown(e: PointerEvent, rowId: string, from: string | null) {
    if (session) return;
    if (e.pointerType !== 'touch' && e.button !== 0) return;
    if (hasActiveTopOverlay()) return;
    const el = e.currentTarget instanceof Element ? e.currentTarget : (e.target instanceof Element ? e.target : null);
    const r = el?.getBoundingClientRect();
    session = {
      rowId,
      from,
      pid: typeof e.pointerId === 'number' ? e.pointerId : null,
      sx: e.clientX,
      sy: e.clientY,
      ox: r ? e.clientX - r.left : 0,
      oy: r ? e.clientY - r.top : 0,
      home: { x: r?.left ?? e.clientX, y: r?.top ?? e.clientY },
      started: false,
      samples: [{ x: e.clientX, y: e.clientY, t: now() }],
      captureEl: el,
    };
    listen();
  }

  /** The ghost was grabbed again while it was still flying: stop the springs and keep dragging it. */
  function onGhostPointerDown(e: PointerEvent) {
    if (!flight || !ghost.value) return;
    if (e.pointerType !== 'touch' && e.button !== 0) return;
    const g = ghost.value;
    for (const s of flight.springs) s.stop();
    flight = null;
    flightSeq += 1;
    clearFade();
    e.preventDefault?.();
    session = {
      rowId: g.rowId,
      from: g.from,
      pid: typeof e.pointerId === 'number' ? e.pointerId : null,
      sx: e.clientX,
      sy: e.clientY,
      ox: e.clientX - pos.x,
      oy: e.clientY - pos.y,
      home: lastHome,
      started: true,
      samples: [{ x: e.clientX, y: e.clientY, t: now() }],
      captureEl: e.currentTarget instanceof Element ? e.currentTarget : null,
    };
    pos.k = 1;
    paint();
    capture(session);
    dragging.value = true;
    listen();
  }
  let lastHome = { x: 0, y: 0 };

  const now = () => (opts.scheduler?.now ? opts.scheduler.now() : (typeof performance !== 'undefined' ? performance.now() : Date.now()));

  function capture(s: Session) {
    try {
      if (s.pid !== null) (s.captureEl as Element | null)?.setPointerCapture?.(s.pid);
    } catch { /* the pointer is already gone */ }
  }
  function release(s: Session) {
    try {
      if (s.pid !== null) (s.captureEl as Element | null)?.releasePointerCapture?.(s.pid);
    } catch { /* nothing to release */ }
  }

  function mine(e: PointerEvent): boolean {
    return !session || session.pid === null || typeof e.pointerId !== 'number' || e.pointerId === session.pid;
  }

  function hover(x: number, y: number) {
    const s = session;
    if (!s) return;
    const id = opts.targetAt(x, y);
    if (!id) { overOk.value = null; overNo.value = null; return; }
    const v = opts.verdict(s.rowId, id);
    overOk.value = v.ok ? id : null;
    overNo.value = v.ok ? null : id;
  }

  function onMove(e: PointerEvent) {
    const s = session;
    if (!s || !mine(e)) return;
    s.samples.push({ x: e.clientX, y: e.clientY, t: now() });
    if (s.samples.length > 6) s.samples.shift();
    if (!s.started) {
      if (Math.hypot(e.clientX - s.sx, e.clientY - s.sy) < DRAG_THRESHOLD_PX) return;
      s.started = true;
      lastHome = s.home;
      ghost.value = { rowId: s.rowId, label: opts.label(s.rowId), from: s.from };
      dragging.value = true;
      capture(s);
    }
    pos = { x: e.clientX - s.ox, y: e.clientY - s.oy, k: 1 };
    paint();
    hover(e.clientX, e.clientY);
  }

  function velocity(): { vx: number; vy: number; last: Sample } | null {
    const s = session;
    if (!s || !s.samples.length) return null;
    const a = s.samples[0]!;
    const b = s.samples[s.samples.length - 1]!;
    const dt = Math.max(1, b.t - a.t);
    const idle = now() - b.t > IDLE_MS;
    return { vx: idle ? 0 : ((b.x - a.x) / dt) * 1000, vy: idle ? 0 : ((b.y - a.y) / dt) * 1000, last: b };
  }

  function onUp(e: PointerEvent) {
    const s = session;
    if (!s || !mine(e)) return;
    if (!s.started) { endSession(); return; }
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 0);
    const vel = velocity();
    endSession();
    if (!vel) { settle(s, null, 0, 0); return; }
    const { vx, vy, last } = vel;
    const hit = opts.targetAt(last.x, last.y) ?? opts.targetAt(last.x + projectThrow(vx), last.y + projectThrow(vy));
    settle(s, hit, vx, vy);
  }
  function onCancel() {
    const s = session;
    if (!s) return;
    const started = s.started;
    endSession();
    if (started) settle(s, null, 0, 0);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && session) {
      e.stopPropagation();
      onCancel();
    }
  }
  function endSession() {
    const s = session;
    session = null;
    unlisten();
    if (s) release(s);
  }

  /** Fly the token to a cell (accepted) or back home (rejected, cancelled, no cell). */
  function settle(s: Session, placeId: string | null, vx: number, vy: number) {
    dragging.value = false;
    overOk.value = null;
    overNo.value = null;
    let target: string | null = null;
    // Dropping a token back on the place it came from is not a drop.
    if (placeId && placeId !== s.from) {
      const v = opts.verdict(s.rowId, placeId);
      if (v.ok) target = placeId;
      else opts.onReject(s.rowId, placeId, v);
    }
    const c = target ? opts.centerOf(target) : null;
    const goal = c
      ? { x: c.x - (s.ox < 24 ? s.ox : 24), y: c.y - s.oy, k: rm() ? 1 : GHOST_END_SCALE }
      : { x: s.home.x, y: s.home.y, k: 1 };
    const token = (flightSeq += 1);
    const fast = Math.hypot(vx, vy) > 250 && Boolean(c);
    const o = { response: 0.34, damping: fast ? 0.82 : 1 };
    let left = 3;
    const fin = () => {
      left -= 1;
      if (left > 0 || token !== flightSeq) return;
      flight = null;
      fadeOut();
      if (target) opts.onDrop(s.rowId, target, s.from);
    };
    const sx = new Spring(pos.x, (x) => { pos.x = x; paint(); }, springCfg());
    const sy = new Spring(pos.y, (y) => { pos.y = y; paint(); }, springCfg());
    const sk = new Spring(pos.k, (k) => { pos.k = k; paint(); }, springCfg());
    sx.onDone = sy.onDone = sk.onDone = fin;
    flight = { token, springs: [sx, sy, sk] };
    sx.to(goal.x, { ...o, velocity: vx });
    sy.to(goal.y, { ...o, velocity: vy });
    sk.to(goal.k, { response: 0.34 });
  }

  /** Keyboard (and menu) path: the same rules and the same callbacks, without a token flying. */
  function dropOn(rowId: string, placeId: string, from: string | null): boolean {
    const v = opts.verdict(rowId, placeId);
    if (!v.ok) {
      opts.onReject(rowId, placeId, v);
      return false;
    }
    opts.onDrop(rowId, placeId, from);
    return true;
  }

  /** True once right after a drag ended: the click that follows it must not open anything. */
  function consumeClick(): boolean {
    const was = justDragged;
    justDragged = false;
    return was;
  }

  /** Stop everything: a drag in progress, a flight, a fade. */
  function cancel() {
    if (session) endSession();
    if (flight) for (const s of flight.springs) s.stop();
    flight = null;
    flightSeq += 1;
    removeGhost();
  }

  if (getCurrentInstance()) onBeforeUnmount(cancel);

  return { ghost, fading, dragging, overOk, overNo, onPointerDown, onGhostPointerDown, setGhostEl, dropOn, consumeClick, cancel };
}
