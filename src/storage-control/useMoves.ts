import { computed, getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue';
import { ApiError } from '../api/client';
import { driveApi, type CreateMoveBody, type DriveMove } from '../api/drive';

export type Move = DriveMove;
/** A move that ended while this page watched it. */
export type FinishedMove = Move & { wasReleasing: boolean };

export interface UseMovesOptions {
  /** False on a hub without `features.move`: nothing is asked. */
  enabled?: Ref<boolean>;
  /** A move ended: the storage map is out of date. */
  onFinished?: (move: FinishedMove) => void;
}

const POLL_MS = 5_000;
const isOver = (m: Move): boolean => m.state === 'done' || m.state === 'failed' || m.state === 'cancelled';
const pageVisible = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/**
 * Moves between places. The state is always the hub's: a reopened page shows the same operation.
 * The list is read once, then every 5 s only while something is active and the page is visible.
 */
export function useMoves(options: UseMovesOptions = {}) {
  const enabled = computed(() => options.enabled?.value ?? true);
  const active = ref<Move[]>([]);
  const finished = ref<FinishedMove[]>([]);
  /** `start` knows the folder even when the hub's answer does not carry it. */
  const folders = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  /** Bumped by `start` and `cancel`: an answer asked before them is out of date. */
  let epoch = 0;
  let disposed = false;

  const withFolder = (m: Move): Move => (m.folderId || !folders.has(m.id) ? m : { ...m, folderId: folders.get(m.id) });

  function schedule() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (disposed || !enabled.value || !pageVisible() || !active.value.length) return;
    timer = setTimeout(() => { void refresh(); }, POLL_MS);
  }

  function finish(move: Move) {
    const before = active.value.find((m) => m.id === move.id);
    const ended: FinishedMove = { ...withFolder(move), folderId: move.folderId ?? before?.folderId ?? folders.get(move.id), wasReleasing: before?.state === 'releasing' };
    active.value = active.value.filter((m) => m.id !== move.id);
    finished.value = [...finished.value.filter((m) => m.id !== move.id), ended];
    options.onFinished?.(ended);
  }

  async function read(): Promise<void> {
    const asked = epoch;
    const list = await driveApi.listActiveMoves();
    // The list holds only active moves: how a missing one ended is asked by id.
    const listed = new Set(list.map((m) => m.id));
    const gone = await Promise.all(active.value
      .filter((m) => !listed.has(m.id))
      .map((m) => driveApi.getMove(m.id).catch((err: unknown) => (err instanceof ApiError && err.status === 404 ? null : m))
        .then((now) => ({ id: m.id, now }))));
    if (disposed || asked !== epoch) return;
    for (const g of gone) if (g.now && isOver(g.now)) finish(g.now);
    for (const m of list) if (isOver(m)) finish(m);
    const kept = gone.flatMap((g) => (g.now && !isOver(g.now) ? [g.now] : []));
    active.value = [...list.filter((m) => !isOver(m)), ...kept].map((m) => {
      const folderId = m.folderId ?? active.value.find((x) => x.id === m.id)?.folderId;
      return withFolder(folderId ? { ...m, folderId } : m);
    });
  }

  /** A failed read keeps what is shown; the next tick asks again. */
  function refresh(): Promise<void> {
    if (disposed || !enabled.value) return Promise.resolve();
    inFlight ??= read().catch(() => {}).finally(() => {
      inFlight = null;
      schedule();
    });
    return inFlight;
  }

  async function start(body: CreateMoveBody): Promise<Move> {
    const answer = await driveApi.createMove(body);
    folders.set(answer.id, body.folderId);
    const move = withFolder(answer);
    epoch += 1;
    if (isOver(move)) finish(move);
    else active.value = [...active.value.filter((m) => m.id !== move.id), move];
    schedule();
    return move;
  }

  async function cancel(id: string): Promise<void> {
    let answer: Move;
    try {
      answer = await driveApi.cancelMove(id);
    } catch (err) {
      epoch += 1;
      inFlight = null;
      await refresh();
      throw err;
    }
    epoch += 1;
    if (isOver(answer)) finish(answer);
    schedule();
  }

  function dismiss(id: string) {
    finished.value = finished.value.filter((m) => m.id !== id);
  }

  function onVisibility() {
    // Coming back reads once even with nothing active: a move may have been started elsewhere.
    if (pageVisible()) void refresh();
    else schedule();
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  watch(enabled, (on) => { if (on) void refresh(); else schedule(); }, { immediate: true });
  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  return { active, finished, start, cancel, refresh, dismiss };
}
