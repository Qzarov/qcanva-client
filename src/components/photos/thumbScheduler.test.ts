import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createThumbScheduler,
  THUMB_FLING_VELOCITY,
  THUMB_MAX_CONCURRENT,
  THUMB_RETRY_DELAY_MS,
  THUMB_SETTLE_MS,
  type ThumbSchedulerInput,
  type ThumbSchedulerOptions,
  type ThumbTask,
} from './thumbScheduler';

const H = 600;
const tile = (i: number): ThumbTask => ({ id: `t${i}`, top: i * 100, bottom: i * 100 + 100 });
const tiles = (from: number, to: number): ThumbTask[] =>
  Array.from({ length: to - from }, (_, k) => tile(from + k));

function make(onChange = vi.fn(), extra: Partial<ThumbSchedulerOptions> = {}) {
  const s = createThumbScheduler({
    maxConcurrent: THUMB_MAX_CONCURRENT,
    flingVelocityPxPerMs: THUMB_FLING_VELOCITY,
    settleMs: THUMB_SETTLE_MS,
    onChange,
    ...extra,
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
    // visible: t7, t8 (viewport 0..200)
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
    // visible tiles t7, t8 already loaded; 4 slots -> 3 nearest ahead within 1 viewport + 1 behind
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

  it('revokes in-flight (not loaded) tile leaving tasks and frees its slot for a waiting tile', () => {
    const { s, onChange } = make();
    const tasks = tiles(0, 10);
    s.update(input({ tasks }));
    expect(s.isGranted('t0')).toBe(true);
    expect(s.isGranted('t6')).toBe(false);
    onChange.mockClear();

    // t0 is still in-flight (not loaded) and disappears from tasks
    const remaining = tasks.slice(1);
    s.update(input({ tasks: remaining }));
    expect(s.isGranted('t0')).toBe(false);
    expect(s.isGranted('t6')).toBe(true);
    expect(grantedIds(s, remaining)).toHaveLength(6);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('retry once after retryDelayMs then failed', () => {
    const { s, onChange } = make();
    const tasks = tiles(0, 3);
    s.update(input({ tasks }));
    onChange.mockClear();

    expect(s.onError('t0')).toBe('retry');
    expect(s.isGranted('t0')).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(THUMB_RETRY_DELAY_MS - 1);
    expect(s.isGranted('t0')).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(s.isGranted('t0')).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(2);

    onChange.mockClear();
    expect(s.onError('t0')).toBe('failed');
    expect(s.isGranted('t0')).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(THUMB_RETRY_DELAY_MS * 2);
    s.update(input({ tasks }));
    expect(s.isGranted('t0')).toBe(false);
    expect(s.isGranted('t1')).toBe(true);
  });

  it('frees slot immediately on retry for a waiting tile and notifies onChange', () => {
    const { s, onChange } = make();
    const tasks = tiles(0, 8);
    s.update(input({ tasks }));
    expect(s.isGranted('t0')).toBe(true);
    expect(s.isGranted('t6')).toBe(false);
    onChange.mockClear();

    expect(s.onError('t0')).toBe('retry');
    expect(s.isGranted('t0')).toBe(false);
    expect(s.isGranted('t6')).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);

    // After t6 loads, a slot opens up; t0 is still in cooldown until retryDelayMs
    s.onLoaded('t6');
    expect(s.isGranted('t0')).toBe(false);
    expect(s.isGranted('t7')).toBe(true);
    s.onLoaded('t7');
    expect(s.isGranted('t0')).toBe(false);

    onChange.mockClear();
    vi.advanceTimersByTime(THUMB_RETRY_DELAY_MS - 1);
    expect(s.isGranted('t0')).toBe(false);
    expect(onChange).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(s.isGranted('t0')).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('notifies onChange on retry during fling and on failed with/without replacement', () => {
    // Retry during fling: loses grant without replacement -> onChange must fire
    const { s: sf, onChange: onChangeFling } = make();
    const tasks = tiles(0, 8);
    sf.update(input({ tasks }));
    sf.update(input({ tasks, velocityPxPerMs: 5 }));
    onChangeFling.mockClear();

    expect(sf.onError('t0')).toBe('retry');
    expect(sf.isGranted('t0')).toBe(false);
    expect(sf.isGranted('t6')).toBe(false); // fling blocks replacement
    expect(onChangeFling).toHaveBeenCalledTimes(1);

    // Immediate retry (retryDelayMs: 0): re-grant keeps granted set identical -> no spurious onChange
    const { s: sf2, onChange: onChangeFailRep } = make(vi.fn(), { maxConcurrent: 2, retryDelayMs: 0 });
    const tasks3 = tiles(0, 3);
    sf2.update(input({ tasks: tasks3 }));
    onChangeFailRep.mockClear();
    expect(sf2.onError('t0')).toBe('retry');
    expect(sf2.isGranted('t0')).toBe(true);
    expect(onChangeFailRep).not.toHaveBeenCalled();

    // Second error -> 'failed', t2 takes the freed slot -> onChange fires once
    expect(sf2.onError('t0')).toBe('failed');
    expect(sf2.isGranted('t0')).toBe(false);
    expect(sf2.isGranted('t2')).toBe(true);
    expect(onChangeFailRep).toHaveBeenCalledTimes(1);

    // Failed without replacement -> t1 loses grant with no waiting tile -> onChange fires once
    onChangeFailRep.mockClear();
    expect(sf2.onError('t1')).toBe('retry');
    expect(sf2.onError('t1')).toBe('failed');
    expect(sf2.isGranted('t1')).toBe(false);
    expect(onChangeFailRep).toHaveBeenCalledTimes(1);
  });

  it('does not re-grant after retryDelayMs if tile is no longer eligible', () => {
    const { s, onChange } = make(vi.fn(), { retryDelayMs: 500 });
    const tasks = tiles(0, 3);
    s.update(input({ tasks }));
    expect(s.onError('t0')).toBe('retry');
    // Remove t0 from tasks before retry delay expires
    s.update(input({ tasks: tasks.slice(1) }));
    onChange.mockClear();

    vi.advanceTimersByTime(500);
    expect(s.isGranted('t0')).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('onError after onLoaded revokes grant, notifies, retries after retryDelayMs, then fails on second error', () => {
    const { s, onChange } = make();
    const tasks = tiles(0, 3);
    s.update(input({ tasks }));
    s.onLoaded('t0');
    expect(s.isGranted('t0')).toBe(true);
    onChange.mockClear();

    expect(s.onError('t0')).toBe('retry');
    expect(s.isGranted('t0')).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(THUMB_RETRY_DELAY_MS - 1);
    expect(s.isGranted('t0')).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(s.isGranted('t0')).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(2);

    onChange.mockClear();
    expect(s.onError('t0')).toBe('failed');
    expect(s.isGranted('t0')).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('reset clears failed, errors, retry timers, loaded and inFlight and notifies', () => {
    const { s, onChange } = make();
    const tasks = tiles(0, 3);
    s.update(input({ tasks }));
    s.onLoaded('t0');
    expect(s.onError('t1')).toBe('retry');
    expect(s.onError('t2')).toBe('retry');
    expect(s.onError('t2')).toBe('failed');
    expect(s.isGranted('t2')).toBe(false);
    onChange.mockClear();

    s.reset();
    expect(onChange).toHaveBeenCalledTimes(1);
    // All three tiles are eligible and granted again
    expect(s.isGranted('t0')).toBe(true);
    expect(s.isGranted('t1')).toBe(true);
    expect(s.isGranted('t2')).toBe(true);
    // Error count was cleared so a new error on t2 returns 'retry' instead of 'failed'
    expect(s.onError('t2')).toBe('retry');
  });

  it('dispose stops timers and makes update/onLoaded/onError no-ops', () => {
    const { s, onChange } = make();
    const tasks = tiles(0, 5);
    s.update(input({ tasks }));
    expect(s.onError('t0')).toBe('retry'); // schedules retry timer
    s.update(input({ tasks, velocityPxPerMs: 9 })); // schedules settle timer
    onChange.mockClear();

    s.dispose();
    s.update(input({ tasks }));
    s.onLoaded('t1');
    expect(s.onError('t2')).toBe('failed');
    vi.advanceTimersByTime(THUMB_RETRY_DELAY_MS + 500);
    expect(onChange).not.toHaveBeenCalled();
  });
});
