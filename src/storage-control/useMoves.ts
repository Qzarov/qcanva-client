import { computed, getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue';
import { ApiError } from '../api/client';
import { driveApi, type CreateMoveBody, type DriveMove } from '../api/drive';

export type Move = DriveMove;

export interface UseMovesOptions {
  /** False on a hub without `features.move`: nothing is asked. */
  enabled?: Ref<boolean>;
  /** Moves seen as ended for the first time: the storage map is out of date. */
  onFinished?: (moves: Move[]) => void;
}

/** The hub did not answer `POST /moves` or a cancel in time: it may or may not have been applied. */
export class MoveTimeoutError extends Error {
  constructor() {
    super('move request timed out');
    this.name = 'MoveTimeoutError';
  }
}

const POLL_MS = 5_000;
/** After a failed read; the last one repeats. */
const RETRY_MS = [5_000, 10_000, 20_000, 60_000] as const;
const ANSWER_TIMEOUT_MS = 15_000;
const DISMISSED_KEY = 'qspace.storageControl.dismissedMoves';
const isOver = (m: Move): boolean => m.state === 'done' || m.state === 'failed' || m.state === 'cancelled';
const pageVisible = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';
const isMissing = (err: unknown): boolean => err instanceof ApiError && err.status === 404;

function readDismissed(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
function writeDismissed(ids: Iterable<string>) {
  try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...ids])); } catch { /* private mode: lives until reload */ }
}

/**
 * Moves between places. The state is always the hub's: a reopened page shows the same operation and the moves
 * that ended in the last 24 h. The list is read once, then every 5 s only while something is active and the
 * page is visible; a failed read is retried with backoff.
 */
export function useMoves(options: UseMovesOptions = {}) {
  const enabled = computed(() => options.enabled?.value ?? true);
  const active = ref<Move[]>([]);
  const finished = ref<Move[]>([]);
  /** `start` knows the folder even when the hub's answer does not carry it. */
  const folders = new Map<string, string>();
  const dismissed = readDismissed();
  const processed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  /** Bumped by `start` and `cancel`: an answer asked before them is out of date. */
  let epoch = 0;
  let failures = 0;
  /** A hub without the route (404): never asked again. */
  let unsupported = false;
  let disposed = false;

  function withFolder(m: Move): Move {
    const folderId = m.folderId ?? folders.get(m.id);
    if (folderId) folders.set(m.id, folderId);
    return folderId && !m.folderId ? { ...m, folderId } : m;
  }

  function schedule() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (disposed || unsupported || !enabled.value || !pageVisible()) return;
    if (!failures && !active.value.length) return;
    const wait = failures ? RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]! : POLL_MS;
    timer = setTimeout(() => { void refresh(); }, wait);
  }

  /** Ended moves: the card follows the hub, `onFinished` hears of each id once, a hidden one stays hidden. */
  function settle(ended: Move[]) {
    const ids = new Set(ended.map((m) => m.id));
    active.value = active.value.filter((m) => !ids.has(m.id));
    const shown = ended.filter((m) => !dismissed.has(m.id)).map(withFolder);
    const next = new Map(finished.value.map((m) => [m.id, m]));
    for (const m of shown) next.set(m.id, m);
    finished.value = [...next.values()];
    const fresh = shown.filter((m) => !processed.has(m.id));
    for (const m of fresh) processed.add(m.id);
    if (fresh.length) options.onFinished?.(fresh);
  }

  async function read(): Promise<void> {
    const asked = epoch;
    const list = await driveApi.listRecentMoves();
    // A move shown as active and no longer listed: how it ended is asked by id.
    const listed = new Set(list.map((m) => m.id));
    const gone = await Promise.all(active.value
      .filter((m) => !listed.has(m.id))
      .map((m) => driveApi.getMove(m.id).catch((err: unknown) => (isMissing(err) ? null : m))
        .then((now) => ({ id: m.id, now }))));
    if (disposed || asked !== epoch) return;
    const answers = [...list, ...gone.flatMap((g) => (g.now ? [g.now] : []))];
    active.value = answers.filter((m) => !isOver(m)).map(withFolder);
    settle(answers.filter(isOver));
    const kept = [...dismissed].filter((id) => listed.has(id));
    if (kept.length !== dismissed.size) {
      dismissed.clear();
      for (const id of kept) dismissed.add(id);
      writeDismissed(dismissed);
    }
  }

  /** A failed read keeps what is shown and is retried. */
  function refresh(): Promise<void> {
    if (disposed || unsupported || !enabled.value) return Promise.resolve();
    inFlight ??= read()
      .then(() => { failures = 0; }, (err: unknown) => {
        if (isMissing(err)) unsupported = true;
        else failures += 1;
      })
      .finally(() => {
        inFlight = null;
        schedule();
      });
    return inFlight;
  }

  /** A read that starts now: one already in flight may have been asked too early. */
  async function reread(): Promise<void> {
    await inFlight;
    await refresh();
  }

  /** Rejects with `MoveTimeoutError` after 15 s; a later answer of the hub is still taken into the list. */
  function start(body: CreateMoveBody): Promise<Move> {
    const answered = driveApi.createMove(body).then((answer) => {
      folders.set(answer.id, body.folderId);
      const move = withFolder(answer);
      if (disposed) return move;
      epoch += 1;
      if (isOver(move)) settle([move]);
      else active.value = [...active.value.filter((m) => m.id !== move.id), move];
      schedule();
      return move;
    });
    return inTime(answered);
  }

  function inTime<T>(answered: Promise<T>): Promise<T> {
    let limit: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      limit = setTimeout(() => reject(new MoveTimeoutError()), ANSWER_TIMEOUT_MS);
    });
    return Promise.race([answered, late]).finally(() => clearTimeout(limit));
  }

  /** A later answer of the hub is still taken into the list. */
  async function cancel(id: string): Promise<void> {
    const answered = driveApi.cancelMove(id).then((answer) => {
      if (disposed) return;
      epoch += 1;
      if (isOver(answer)) settle([answer]);
      schedule();
    });
    try {
      await inTime(answered);
    } catch (err) {
      epoch += 1;
      // A hub that did not answer the cancel is not waited for again.
      if (err instanceof MoveTimeoutError) void reread();
      else await reread();
      throw err;
    }
  }

  function dismiss(id: string) {
    dismissed.add(id);
    writeDismissed(new Set([...readDismissed(), id]));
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

  return { active, finished, start, cancel, refresh, reread, dismiss };
}
