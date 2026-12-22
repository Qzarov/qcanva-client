// @vitest-environment jsdom
import { effectScope, nextTick, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { driveApi, type DriveMove } from '../api/drive';
import { useMoves, type UseMovesOptions } from './useMoves';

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
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([mv()]);
    const first = make();
    await flushPromises();
    const second = make();
    await flushPromises();
    expect(list).toHaveBeenCalledTimes(2);
    expect(first.active.value).toEqual([mv()]);
    expect(second.active.value).toEqual([mv()]);
  });

  it('polls every 5 s only while something is active', async () => {
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([mv()]);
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
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([]);
    make();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('stops while the page is hidden and reads again when it is back', async () => {
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([mv()]);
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
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([]);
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
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([]);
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

  it('a failed move keeps whether it was releasing when last seen', async () => {
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([mv({ state: 'releasing' })]);
    vi.spyOn(driveApi, 'getMove').mockResolvedValue(mv({ state: 'failed', error: 'target_lost' }));
    const m = make();
    await flushPromises();
    list.mockResolvedValue([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(m.finished.value[0]).toMatchObject({ state: 'failed', wasReleasing: true });
  });

  it('keeps a missing move while its final state cannot be read', async () => {
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([mv()]);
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
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([mv()]);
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

  it('a refused cancel reads the state again and throws', async () => {
    const list = vi.spyOn(driveApi, 'listActiveMoves').mockResolvedValue([mv()]);
    vi.spyOn(driveApi, 'cancelMove').mockRejectedValue(new ApiError(409, 'x', { code: 'already_releasing' }));
    const m = make();
    await flushPromises();
    list.mockResolvedValue([mv({ state: 'releasing' })]);
    await expect(m.cancel('m1')).rejects.toBeInstanceOf(ApiError);
    expect(m.active.value[0]!.state).toBe('releasing');
  });
});
