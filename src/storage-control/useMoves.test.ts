// @vitest-environment jsdom
import { effectScope, nextTick, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { driveApi, type DriveMove } from '../api/drive';
import { MoveTimeoutError, useMoves, type UseMovesOptions } from './useMoves';

const mv = (over: Partial<DriveMove> = {}): DriveMove => ({
  id: 'm1', folderId: 'docs', state: 'copying', from: { kind: 'device', nodeId: 'pc' }, to: { kind: 'hub' },
  progress: { files: 4, bytes: 400, verifiedFiles: 1, verifiedBytes: 100 }, ...over,
});

let visibility: DocumentVisibilityState = 'visible';
function setVisibility(v: DocumentVisibilityState) {
  visibility = v;
  document.dispatchEvent(new Event('visibilitychange'));
}

let scopes: Array<ReturnType<typeof effectScope>> = [];
function make(options?: UseMovesOptions) {
  const scope = effectScope();
  scopes.push(scope);
  return scope.run(() => useMoves(options))!;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});
afterEach(() => {
  scopes.forEach((s) => s.stop());
  scopes = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useMoves', () => {
  it('reads the operation from the hub, so a reopened page shows the same one', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv()]);
    const first = make();
    await flushPromises();
    const second = make();
    await flushPromises();
    expect(list).toHaveBeenCalledTimes(2);
    expect(first.active.value).toEqual([mv()]);
    expect(second.active.value).toEqual([mv()]);
  });

  it('polls every 5 s only while something is active', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv()]);
    vi.spyOn(driveApi, 'getMove').mockResolvedValue(mv({ state: 'done' }));
    const m = make();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(4999);
    expect(list).toHaveBeenCalledTimes(1);
    list.mockResolvedValue([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(list).toHaveBeenCalledTimes(2);
    expect(m.active.value).toEqual([]);
    expect(m.finished.value.map((x) => x.state)).toEqual(['done']);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('does not poll with nothing active', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([]);
    make();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('stops while the page is hidden and reads again when it is back', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv()]);
    make();
    await flushPromises();
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(list).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await flushPromises();
    expect(list).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('asks nothing while disabled (hub without features.move)', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([]);
    const enabled = ref(false);
    make({ enabled });
    await flushPromises();
    expect(list).not.toHaveBeenCalled();
    enabled.value = true;
    await nextTick();
    await flushPromises();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('start adds the hub answer, remembers the folder and begins polling', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([]);
    const answer = mv({ folderId: undefined });
    vi.spyOn(driveApi, 'createMove').mockResolvedValue(answer);
    const m = make();
    await flushPromises();
    list.mockResolvedValue([answer]);
    await m.start({ folderId: 'docs', from: answer.from, to: answer.to });
    expect(m.active.value[0]!.folderId).toBe('docs');
    await vi.advanceTimersByTimeAsync(5000);
    expect(list).toHaveBeenCalledTimes(2);
    expect(m.active.value[0]!.folderId).toBe('docs');
  });

  it('keeps a missing move while its final state cannot be read', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv()]);
    const get = vi.spyOn(driveApi, 'getMove').mockRejectedValue(new Error('network'));
    const m = make();
    await flushPromises();
    list.mockResolvedValue([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(m.active.value).toHaveLength(1);
    get.mockResolvedValue(mv({ state: 'done' }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(m.active.value).toHaveLength(0);
  });

  it('cancel moves it to finished and a stale list answer does not bring it back', async () => {
    let answerList: (v: DriveMove[]) => void = () => {};
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv()]);
    vi.spyOn(driveApi, 'cancelMove').mockResolvedValue(mv({ state: 'cancelled' }));
    const m = make();
    await flushPromises();
    list.mockImplementationOnce(() => new Promise((r) => { answerList = r; }));
    await vi.advanceTimersByTimeAsync(5000);
    await m.cancel('m1');
    answerList([mv()]);
    await flushPromises();
    expect(m.active.value).toEqual([]);
    expect(m.finished.value.map((x) => x.state)).toEqual(['cancelled']);
  });

  it('a cancel the hub never answers gives up after 15 s and takes a late answer', async () => {
    vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv()]);
    let answer!: (m: DriveMove) => void;
    vi.spyOn(driveApi, 'cancelMove').mockReturnValue(new Promise((r) => { answer = r; }));
    const m = make();
    await flushPromises();
    const failed = expect(m.cancel('m1')).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(15_000);
    await failed;
    answer(mv({ state: 'cancelled' }));
    await flushPromises();
    expect(m.finished.value.map((x) => x.state)).toEqual(['cancelled']);
  });

  it('a refused cancel reads the state again and throws', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv()]);
    vi.spyOn(driveApi, 'cancelMove').mockRejectedValue(new ApiError(409, 'x', { code: 'already_finished' }));
    const m = make();
    await flushPromises();
    list.mockResolvedValue([mv({ state: 'releasing' })]);
    await expect(m.cancel('m1')).rejects.toBeInstanceOf(ApiError);
    expect(m.active.value[0]!.state).toBe('releasing');
  });

  it('I1: a finished move in the list is processed once, across polls', async () => {
    const over = mv({ id: 'old', state: 'failed', error: { code: 'target_lost' }, releaseStarted: false });
    vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv(), over]);
    const onFinished = vi.fn();
    const m = make({ onFinished });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(m.active.value.map((x) => x.id)).toEqual(['m1']);
    expect(m.finished.value.map((x) => x.id)).toEqual(['old']);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it('I1: only an active move drives polling', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv({ state: 'done' })]);
    make();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('I1: a dismissed card stays dismissed across polls and reloads; ids the hub dropped are pruned', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([mv(), mv({ id: 'old', state: 'done' })]);
    const first = make();
    await flushPromises();
    first.dismiss('old');
    await vi.advanceTimersByTimeAsync(5000);
    expect(first.finished.value).toEqual([]);
    const second = make();
    await flushPromises();
    expect(second.finished.value).toEqual([]);
    list.mockResolvedValue([]);
    vi.spyOn(driveApi, 'getMove').mockRejectedValue(new ApiError(404, 'x', {}));
    make();
    await flushPromises();
    expect(JSON.parse(localStorage.getItem('qspace.storageControl.dismissedMoves')!)).toEqual([]);
  });

  it('I4: a failed read is retried after 5, 10, 20, then 60 s, only while visible', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockRejectedValue(new ApiError(502, 'x', {}));
    make();
    await flushPromises();
    let calls = 1;
    for (const wait of [5000, 10_000, 20_000, 60_000, 60_000]) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(list).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      expect(list).toHaveBeenCalledTimes(++calls);
    }
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(list).toHaveBeenCalledTimes(calls);
    list.mockResolvedValue([mv({ state: 'done' })]);
    setVisibility('visible');
    await flushPromises();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(list).toHaveBeenCalledTimes(calls + 1);
  });

  it('I4: a 404 of an old hub is final', async () => {
    const list = vi.spyOn(driveApi, 'listRecentMoves').mockRejectedValue(new ApiError(404, 'x', {}));
    make();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(300_000);
    setVisibility('hidden');
    setVisibility('visible');
    await flushPromises();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('I5: no answer in 15 s is an unknown outcome; a late answer is still taken from the hub', async () => {
    vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([]);
    let answer: (m: DriveMove) => void = () => {};
    vi.spyOn(driveApi, 'createMove').mockImplementation(() => new Promise((r) => { answer = r; }));
    const m = make();
    await flushPromises();
    const started = m.start({ folderId: 'docs', from: mv().from, to: mv().to });
    const failed = expect(started).rejects.toBeInstanceOf(MoveTimeoutError);
    await vi.advanceTimersByTimeAsync(15_000);
    await failed;
    answer(mv({ folderId: undefined }));
    await flushPromises();
    expect(m.active.value.map((x) => [x.id, x.folderId])).toEqual([['m1', 'docs']]);
  });
});
