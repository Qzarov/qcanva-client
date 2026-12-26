/**
 * A retargetable damped spring. Changing the target keeps the current velocity, so a token that is
 * redirected (or caught) mid-flight never jumps. The rest threshold is in the units of the value:
 * for pixels pass `{ restDelta: 0.4, restVelocity: 8 }` (px and px/s).
 */

export interface SpringOptions {
  /** Time to complete one oscillation cycle, in seconds. */
  response?: number;
  /** 1 = critically damped, below 1 overshoots a little. */
  damping?: number;
  /** Velocity to start from, in units per second. */
  velocity?: number;
}

export interface SpringConfig {
  restDelta: number;
  restVelocity: number;
  /** `true` skips the animation: the value jumps to the target and `onDone` fires at once. */
  instant?: () => boolean;
  now?: () => number;
  request?: (cb: (t: number) => void) => number;
  cancel?: (id: number) => void;
}

export interface SpringState {
  x: number;
  v: number;
}

/** One integration step (semi-implicit Euler, split in 4 sub-steps for stability at frame spikes). */
export function stepSpring(state: SpringState, target: number, dt: number, response: number, damping: number): SpringState {
  const w = (2 * Math.PI) / response;
  let { x, v } = state;
  const h = dt / 4;
  for (let k = 0; k < 4; k += 1) {
    const a = -w * w * (x - target) - 2 * damping * w * v;
    v += a * h;
    x += v * h;
  }
  return { x, v };
}

export function isAtRest(state: SpringState, target: number, restDelta: number, restVelocity: number): boolean {
  return Math.abs(state.x - target) < restDelta && Math.abs(state.v) < restVelocity;
}

export const PIXEL_REST = { restDelta: 0.4, restVelocity: 8 } as const;

export class Spring {
  x: number;
  v = 0;
  target: number;
  onDone: (() => void) | null = null;
  private response = 0.36;
  private damping = 1;
  private raf = 0;
  private last = 0;
  private readonly cfg: Required<Omit<SpringConfig, 'instant'>> & Pick<SpringConfig, 'instant'>;

  private readonly onUpdate: (x: number) => void;

  constructor(initial: number, onUpdate: (x: number) => void, config: Partial<SpringConfig> = {}) {
    this.onUpdate = onUpdate;
    this.x = initial;
    this.target = initial;
    this.cfg = {
      restDelta: config.restDelta ?? 0.0008,
      restVelocity: config.restVelocity ?? 0.02,
      instant: config.instant,
      now: config.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now())),
      request: config.request ?? ((cb) => requestAnimationFrame(cb)),
      cancel: config.cancel ?? ((id) => cancelAnimationFrame(id)),
    };
    onUpdate(initial);
  }

  get running(): boolean {
    return this.raf !== 0;
  }

  /** Aim at a new target. Velocity is kept unless `velocity` is given. */
  to(target: number, opts: SpringOptions = {}): void {
    this.target = target;
    if (opts.response !== undefined) this.response = opts.response;
    if (opts.damping !== undefined) this.damping = opts.damping;
    if (opts.velocity !== undefined) this.v = opts.velocity;
    if (this.cfg.instant?.()) {
      this.stop();
      this.x = target;
      this.v = 0;
      this.onUpdate(target);
      this.onDone?.();
      return;
    }
    if (!this.raf) {
      this.last = this.cfg.now();
      this.raf = this.cfg.request((t) => this.tick(t));
    }
  }

  /** Advance by `dt` seconds. Exposed for tests; the frame loop calls it. Returns true when at rest. */
  advance(dt: number): boolean {
    const next = stepSpring({ x: this.x, v: this.v }, this.target, Math.min(0.032, Math.max(0, dt)), this.response, this.damping);
    this.x = next.x;
    this.v = next.v;
    if (isAtRest(next, this.target, this.cfg.restDelta, this.cfg.restVelocity)) {
      this.x = this.target;
      this.v = 0;
      this.onUpdate(this.x);
      return true;
    }
    this.onUpdate(this.x);
    return false;
  }

  private tick(t: number) {
    const dt = (t - this.last) / 1000;
    this.last = t;
    if (this.advance(dt)) {
      this.raf = 0;
      this.onDone?.();
      return;
    }
    this.raf = this.cfg.request((n) => this.tick(n));
  }

  /** Stop where it is (x and v stay), without firing `onDone`. */
  stop(): void {
    if (this.raf) this.cfg.cancel(this.raf);
    this.raf = 0;
  }
}
