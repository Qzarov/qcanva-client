import { ApiError } from '../api/client';
import type { DriveMovePlace } from '../api/drive';
import type { MessageKey } from '../composables/useI18n';
import { formatBytes } from '../utils/deviceStatus';
import { HUB_PLACE_ID, type StorageRow } from './model';
import type { Move } from './useMoves';

type T = (key: MessageKey) => string;

export const movePlace = (placeId: string): DriveMovePlace =>
  (placeId === HUB_PLACE_ID ? { kind: 'hub' } : { kind: 'device', nodeId: placeId });
export const movePlaceId = (p: DriveMovePlace): string => (p.kind === 'hub' ? HUB_PLACE_ID : p.nodeId);

const errorCode = (err: unknown): string => (err instanceof ApiError ? String(err.body?.code ?? err.body?.error ?? '') : '');

/** Which part of «move» the hub says is switched off; null for any other failure. */
export function moveFlagOff(err: unknown): 'drop' | 'all' | null {
  if (errorCode(err) !== 'prerequisite_flag_off') return null;
  const need: unknown = (err as ApiError).body?.need;
  return Array.isArray(need) && need.length === 1 && need[0] === 'drop' ? 'drop' : 'all';
}

const START_ERRORS: Record<string, MessageKey> = {
  move_active: 'qcMoveErrActive',
  folder_shared: 'qcMoveErrShared',
  target_unavailable: 'qcMoveErrTarget',
  same_place: 'qcMoveErrSame',
};

/** A refused start in words: a raw code never reaches the screen. */
export function moveStartError(err: unknown, t: T): string {
  const code = errorCode(err);
  if (code === 'quota_would_exceed') {
    const { needBytes, freeBytes } = (err as ApiError).body as { needBytes?: number; freeBytes?: number };
    if (typeof needBytes === 'number' && typeof freeBytes === 'number') {
      return t('qcMoveErrQuota').replace('{need}', formatBytes(needBytes)).replace('{free}', formatBytes(Math.max(0, freeBytes)));
    }
    return t('qcMoveBlockedQuota');
  }
  return t(START_ERRORS[code] ?? 'qcMoveErrGeneric');
}

export function moveCancelError(err: unknown, t: T): string {
  return t(errorCode(err) === 'already_releasing' ? 'qcMoveNoCancel' : 'qcMoveErrCancel');
}

const BLOCKED: Record<string, MessageKey> = {
  waiting_copies: 'qcMoveBlockedCopies',
  target_offline: 'qcMoveBlockedOffline',
  quota: 'qcMoveBlockedQuota',
  source_last_copy: 'qcMoveBlockedLast',
};
export const moveBlockedKey = (blockedBy: string): MessageKey => BLOCKED[blockedBy] ?? 'qcMoveBlockedOther';

/** The outcome is not known: no answer, a lost one, or a server error that says nothing about the move. */
export const moveOutcomeUnknown = (err: unknown): boolean => !(err instanceof ApiError) || err.status >= 500;

/** What may be said about the source of a move that did not finish: only what the hub has stated. */
function sourceKey(m: Move): MessageKey {
  if (m.releaseStarted === false) return 'qcMoveSourceKept';
  return m.releaseStarted === true ? 'qcMoveSourceFreed' : 'qcMoveSourceUnknown';
}

const FAILED: Record<string, MessageKey> = {
  target_lost: 'qcMoveFailedLost',
  target_unavailable: 'qcMoveFailedUnavailable',
};

function stateKeys(m: Move): MessageKey[] {
  switch (m.state) {
    case 'copying': return ['qcMoveCopying'];
    case 'verified': return ['qcMoveVerified'];
    case 'releasing': return ['qcMoveReleasing'];
    case 'done': return ['qcMoveDone'];
    case 'cancelled': return ['qcMoveCancelled', sourceKey(m)];
    case 'failed': return [FAILED[m.error?.code ?? ''] ?? 'qcMoveFailed', sourceKey(m)];
    default: return ['qcMoveRunning'];
  }
}

export function moveStateText(m: Move, t: T, from: string, to: string): string {
  return stateKeys(m).map((k) => t(k).split('{from}').join(from).split('{to}').join(to)).join('. ');
}

/** The row's folder, its ancestors or its subfolders are already moving (the hub answers `409 move_active`). */
export function movingInTree(rows: readonly StorageRow[], row: StorageRow, moving: ReadonlySet<string>): boolean {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const chain = (from: StorageRow): string[] => {
    const out: string[] = [];
    let cur: StorageRow | undefined = from;
    while (cur && !out.includes(cur.id)) {
      out.push(cur.id);
      cur = cur.parentId ? byId.get(`folder:${cur.parentId}`) : undefined;
    }
    return out;
  };
  const own = chain(row);
  return [...moving].some((id) => {
    const other = byId.get(id);
    return own.includes(id) || (other ? chain(other).includes(row.id) : false);
  });
}
