import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createThumbScheduler,
  THUMB_FLING_VELOCITY,
  THUMB_MAX_CONCURRENT,
  THUMB_SETTLE_MS,
  type ThumbSchedulerInput,
  type ThumbTask,
} from './thumbScheduler';

const H = 600;
const tile = (i: number): ThumbTask => ({ id: `t${i}`, top: i * 100, bottom: i * 100 + 100 });
const tiles = (from: number, to: number): ThumbTask[] =>
  Array.from({ length: to - from }, (_, k) => tile(from + k));

function make(onChange = vi.fn()) {
  const s = createThumbScheduler({
    maxConcurrent: THUMB_MAX_CONCURRENT,
    flingVelocityPxPerMs: THUMB_FLING_VELOCITY,
    settleMs: THUMB_SETTLE_MS,
    onChange,
  });
  return { s, onChange };
}
const input = (p: Partial<ThumbSchedulerInput> & { tasks: ThumbTask[] }): ThumbSchedulerInput => ({
  viewportTop: 0,
  viewportBottom: H,
  direction: 1,
  velocityPxPerMs: 0,
  now: 0,
  ...p,
});
const grantedIds = (s: ReturnType<typeof make>['s'], tasks: ThumbTask[]) =>
  tasks.filter((t) => s.isGranted(t.id)).map((t) => t.id);

describe('thumbScheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('grants visible first, at most maxConcurrent', () => {
    const { s } = make();
    const tasks = tiles(0, 30);
    s.update(input({ tasks }));
    expect(grantedIds(s, tasks)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5']);
  });

  it('prefers scroll direction for overscan', () => {
    // visible: t7, t8 (viewport 0..200); both already loaded; 2 slots
    const tasks = tiles(0, 14).map((t) => ({ ...t, top: t.top - 700, bottom: t.bottom - 700 }));
    const vp = { viewportTop: 0, viewportBottom: 200 };
    const run = (direction: 1 | -1) => {
      const s = createThumbScheduler({
        maxConcurrent: 2,
        flingVelocityPxPerMs: THUMB_FLING_VELOCITY,
        settleMs: THUMB_SETTLE_MS,
        onChange: () => {},
      });
      s.update(input({ tasks, ...vp, direction }));
      return s;
    };
    const down = run(1);
    expect(down.isGranted('t7') && down.isGranted('t8')).toBe(true);
    // visible tiles are granted first, then the 2 nearest below
    const sd = createThumbScheduler({
      maxConcurrent: 4, flingVelocityPxPerMs: 2, settleMs: 100, onChange: () => {},
    });
    sd.update(input({ tasks, ...vp, direction: 1 }));
    sd.onLoaded('t7');
    sd.onLoaded('t8');
    sd.update(input({ tasks, ...vp, direction: 1 }));
    expect(grantedIds(sd, tasks).filter((id) => id !== 't7' && id !== 't8')).toEqual(['t6', 't9', 't10', 't11']);
    const su = createThumbScheduler({
      maxConcurrent: 4, flingVelocityPxPerMs: 2, settleMs: 100, onChange: () => {},
    });
    su.update(input({ tasks, ...vp, direction: -1 }));
    su.onLoaded('t7');
    su.onLoaded('t8');
    su.update(input({ tasks, ...vp, direction: -1 }));
    expect(grantedIds(su, tasks).filter((id) => id !== 't7' && id !== 't8')).toEqual(['t4', 't5', 't6', 't9']);
  });

  it('does not grant during fling, grants after settle', () => {
    const { s, onChange } = make();
    const tasks = tiles(0, 30);
    s.update(input({ tasks, velocityPxPerMs: 5 }));
    expect(grantedIds(s, tasks)).toHaveLength(0);
    vi.advanceTimersByTime(THUMB_SETTLE_MS - 1);
    expect(grantedIds(s, tasks)).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(grantedIds(s, tasks)).toHaveLength(6);
    expect(onChange).toHaveBeenCalled();
  });

  it('keeps waiting while fast updates keep coming', () => {
    const { s } = make();
    const tasks = tiles(0, 30);
    s.update(input({ tasks, velocityPxPerMs: 5 }));
    vi.advanceTimersByTime(60);
    s.update(input({ tasks, velocityPxPerMs: 3 }));
    vi.advanceTimersByTime(60);
    s.update(input({ tasks, velocityPxPerMs: 0 }));
    expect(grantedIds(s, tasks)).toHaveLength(0);
    vi.advanceTimersByTime(100);
    expect(grantedIds(s, tasks)).toHaveLength(6);
  });

  it('revokes far-away in-flight', () => {
    const { s } = make();
    const tasks = tiles(0, 30);
    s.update(input({ tasks }));
    expect(s.isGranted('t0')).toBe(true);
    // scroll 2000px down: t0..t5 now > 1 viewport away
    s.update(input({ tasks, viewportTop: 2000, viewportBottom: 2600 }));
    expect(s.isGranted('t0')).toBe(false);
    expect(s.isGranted('t20')).toBe(true);
    expect(grantedIds(s, tasks)).toHaveLength(6);
  });

  it('revokes in-flight when task leaves tasks; loaded stay granted without slot', () => {
    const { s } = make();
    const tasks = tiles(0, 10);
    s.update(input({ tasks }));
    s.onLoaded('t0');
    s.update(input({ tasks }));
    expect(s.isGranted('t0')).toBe(true);
    expect(grantedIds(s, tasks)).toHaveLength(7); // 1 loaded + 6 in flight
    s.update(input({ tasks: tasks.slice(1) }));
    expect(s.isGranted('t0')).toBe(false);
  });

  it('retry once then failed', () => {
    const { s } = make();
    const tasks = tiles(0, 3);
    s.update(input({ tasks }));
    expect(s.onError('t0')).toBe('retry');
    expect(s.isGranted('t0')).toBe(true); // back in the queue and re-granted
    expect(s.onError('t0')).toBe('failed');
    expect(s.isGranted('t0')).toBe(false);
    s.update(input({ tasks }));
    expect(s.isGranted('t0')).toBe(false);
    expect(s.isGranted('t1')).toBe(true);
  });

  it('dispose stops timers', () => {
    const { s, onChange } = make();
    s.update(input({ tasks: tiles(0, 5), velocityPxPerMs: 9 }));
    s.dispose();
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
  });
});
