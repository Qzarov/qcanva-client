/**
 * Visibility-first thumbnail scheduler (spec 6.3). Pure, framework-free:
 * decides which tiles may set `<img src>` right now.
 */
export const THUMB_MAX_CONCURRENT = 6;
export const THUMB_FLING_VELOCITY = 2; // px/ms
export const THUMB_SETTLE_MS = 100;
export const THUMB_RETRY_DELAY_MS = 1000;

export type ThumbTask = { id: string; top: number; bottom: number };
export type ThumbSchedulerInput = {
  tasks: ThumbTask[];
  viewportTop: number;
  viewportBottom: number;
  direction: 1 | -1;
  velocityPxPerMs: number;
  now: number;
};
export interface ThumbScheduler {
  update(input: ThumbSchedulerInput): void;
  isGranted(id: string): boolean;
  onLoaded(id: string): void;
  onError(id: string): 'retry' | 'failed';
  reset(): void;
  dispose(): void;
}
export type ThumbSchedulerOptions = {
  maxConcurrent: number;
  flingVelocityPxPerMs: number;
  settleMs: number;
  retryDelayMs?: number;
  onChange: () => void;
  timers?: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout };
};

export function createThumbScheduler(opts: ThumbSchedulerOptions): ThumbScheduler {
  const retryDelayMs = opts.retryDelayMs ?? THUMB_RETRY_DELAY_MS;
  const timers = opts.timers ?? {
    setTimeout: (...a: Parameters<typeof setTimeout>) => globalThis.setTimeout(...a),
    clearTimeout: (...a: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...a),
  };
  const inFlight = new Set<string>();
  const loaded = new Set<string>();
  const failed = new Set<string>();
  const errors = new Map<string, number>();
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let present = new Set<string>();
  let last: ThumbSchedulerInput | null = null;
  let flinging = false;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const snapshot = (): string => {
    const ids: string[] = [];
    for (const id of inFlight) ids.push(id);
    for (const id of loaded) if (present.has(id)) ids.push(id);
    return ids.sort().join('\n');
  };

  const distance = (t: ThumbTask, top: number, bottom: number): number =>
    t.bottom <= top ? top - t.bottom : t.top >= bottom ? t.top - bottom : 0;
  const intersects = (t: ThumbTask, top: number, bottom: number): boolean =>
    t.top < bottom && t.bottom > top;

  /** Recomputes grants from `last`; returns true if the granted set changed. */
  function evaluate(before: string = snapshot()): boolean {
    if (!last) return false;
    const { tasks, viewportTop, viewportBottom, direction } = last;
    const vh = viewportBottom - viewportTop;
    present = new Set(tasks.map((t) => t.id));
    const byId = new Map(tasks.map((t) => [t.id, t]));

    for (const id of [...inFlight]) {
      const t = byId.get(id);
      if (!t || distance(t, viewportTop, viewportBottom) > vh) inFlight.delete(id);
    }

    if (!flinging && inFlight.size < opts.maxConcurrent) {
      const visible: ThumbTask[] = [];
      const ahead: { t: ThumbTask; d: number }[] = [];
      const behind: { t: ThumbTask; d: number }[] = [];
      for (const t of tasks) {
        if (
          inFlight.has(t.id) ||
          loaded.has(t.id) ||
          failed.has(t.id) ||
          retryTimers.has(t.id)
        ) {
          continue;
        }
        const d = distance(t, viewportTop, viewportBottom);
        if (intersects(t, viewportTop, viewportBottom)) visible.push(t);
        else if (d > vh) continue;
        else if (direction === 1 ? t.top >= viewportBottom : t.bottom <= viewportTop) ahead.push({ t, d });
        else behind.push({ t, d });
      }
      visible.sort((a, b) => a.top - b.top);
      ahead.sort((a, b) => a.d - b.d);
      behind.sort((a, b) => a.d - b.d);
      const queue = [...visible, ...ahead.map((x) => x.t), ...behind.map((x) => x.t)];
      for (const t of queue) {
        if (inFlight.size >= opts.maxConcurrent) break;
        inFlight.add(t.id);
      }
    }
    return snapshot() !== before;
  }

  const notify = (changed: boolean) => {
    if (changed && !disposed) opts.onChange();
  };

  function clearSettle() {
    if (settleTimer !== null) {
      timers.clearTimeout(settleTimer);
      settleTimer = null;
    }
  }

  function clearRetryTimer(id: string) {
    const t = retryTimers.get(id);
    if (t !== undefined) {
      timers.clearTimeout(t);
      retryTimers.delete(id);
    }
  }

  function clearAllRetryTimers() {
    for (const t of retryTimers.values()) timers.clearTimeout(t);
    retryTimers.clear();
  }

  return {
    update(input) {
      if (disposed) return;
      last = input;
      if (input.velocityPxPerMs > opts.flingVelocityPxPerMs) {
        flinging = true;
        clearSettle();
        settleTimer = timers.setTimeout(() => {
          settleTimer = null;
          flinging = false;
          notify(evaluate());
        }, opts.settleMs);
      }
      notify(evaluate());
    },
    isGranted(id) {
      return inFlight.has(id) || (loaded.has(id) && present.has(id));
    },
    onLoaded(id) {
      if (disposed) return;
      const before = snapshot();
      clearRetryTimer(id);
      inFlight.delete(id);
      loaded.add(id);
      errors.delete(id);
      notify(evaluate(before));
    },
    onError(id) {
      if (disposed) return 'failed';
      const before = snapshot();
      clearRetryTimer(id);
      inFlight.delete(id);
      loaded.delete(id);
      const n = (errors.get(id) ?? 0) + 1;
      errors.set(id, n);
      if (n >= 2) {
        failed.add(id);
        notify(evaluate(before));
        return 'failed';
      }
      if (retryDelayMs > 0) {
        const timer = timers.setTimeout(() => {
          retryTimers.delete(id);
          if (disposed) return;
          notify(evaluate());
        }, retryDelayMs);
        retryTimers.set(id, timer);
      }
      notify(evaluate(before));
      return 'retry';
    },
    reset() {
      if (disposed) return;
      const before = snapshot();
      const hadState =
        inFlight.size > 0 ||
        loaded.size > 0 ||
        failed.size > 0 ||
        errors.size > 0 ||
        retryTimers.size > 0;
      clearSettle();
      flinging = false;
      clearAllRetryTimers();
      inFlight.clear();
      loaded.clear();
      failed.clear();
      errors.clear();
      notify(evaluate(before) || hadState);
    },
    dispose() {
      disposed = true;
      clearSettle();
      clearAllRetryTimers();
      inFlight.clear();
    },
  };
}
