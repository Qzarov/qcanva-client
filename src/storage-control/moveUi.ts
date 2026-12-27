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
  if (errorCode(err) === 'feature_disabled') return 'all';
  if (errorCode(err) !== 'prerequisite_flag_off') return null;
  const need: unknown = (err as ApiError).body?.need;
  return Array.isArray(need) && need.length === 1 && need[0] === 'drop' ? 'drop' : 'all';
}

/** 503 while Q Hub frees space: a definite «not done», the action can be repeated. */
const DROP_BUSY = 'hub_drop_in_progress';

const START_ERRORS: Record<string, MessageKey> = {
  move_active: 'qcMoveErrActive',
  folder_shared: 'qcMoveErrShared',
  target_unavailable: 'qcMoveErrTarget',
  same_place: 'qcMoveErrSame',
  root_not_allowed: 'qcMoveErrRoot',
  source_unavailable: 'qcMoveErrSource',
  device_linked: 'qcMoveErrLinked',
  external_storage_folder: 'qcMoveErrExternal',
  prerequisite_flag_off: 'qcMoveOff',
  feature_disabled: 'qcMoveOff',
};

/** A refused start in words: a raw code never reaches the screen. */
export function moveStartError(err: unknown, t: T): string {
  const code = errorCode(err);
  if (code === DROP_BUSY) return t('qcMoveErrDropBusy');
  if (code === 'quota_would_exceed') {
    const { needBytes, freeBytes } = (err as ApiError).body as { needBytes?: number; freeBytes?: number };
    if (typeof needBytes === 'number' && typeof freeBytes === 'number') {
      return t('qcMoveErrQuota').replace('{need}', formatBytes(needBytes)).replace('{free}', formatBytes(Math.max(0, freeBytes)));
    }
    return t('qcMoveBlockedQuota');
  }
  if (code === 'not_enough_copies') {
    const { required, wouldRemain } = (err as ApiError).body as { required?: number; wouldRemain?: number };
    if (typeof required === 'number' && typeof wouldRemain === 'number') {
      return t('qcMoveErrCopiesN').replace('{need}', String(required)).replace('{left}', String(wouldRemain));
    }
    return t('qcMoveErrCopies');
  }
  return t(START_ERRORS[code] ?? 'qcMoveErrGeneric');
}

const CANCEL_ERRORS: Record<string, MessageKey> = {
  already_finished: 'qcMoveErrFinished',
  feature_disabled: 'qcMoveOff',
  prerequisite_flag_off: 'qcMoveOff',
};

export function moveCancelError(err: unknown, t: T): string {
  if (errorCode(err) === DROP_BUSY) return t('qcMoveCancelDropBusy');
  const status = err instanceof ApiError ? err.status : 0;
  // A lost or timed out answer: the cancel may well have been applied.
  if (moveOutcomeUnknown(err) || status === 408 || status === 429) return t('qcMoveCancelUnknown');
  return t(CANCEL_ERRORS[errorCode(err)] ?? 'qcMoveErrCancel');
}

const BLOCKED: Record<string, MessageKey> = {
  waiting_copies: 'qcMoveBlockedCopies',
  source_offline: 'qcMoveBlockedSourceOffline',
  target_offline: 'qcMoveBlockedOffline',
  quota: 'qcMoveBlockedQuota',
  source_last_copy: 'qcMoveBlockedLast',
};
/** Why the move waits, in words. */
export function moveBlockedText(m: Move, t: T): string {
  const why = m.blockedBy ?? '';
  if (why !== 'source_not_freeing') return t(BLOCKED[why] ?? 'qcMoveBlockedOther');
  return (m.stuckFiles ?? 0) > 0
    ? t('qcMoveBlockedNotFreeingN').replace('{n}', String(m.stuckFiles))
    : t('qcMoveBlockedNotFreeing');
}

/** The outcome is not known: no answer, a lost one, or a server error that says nothing about the move. */
export const moveOutcomeUnknown = (err: unknown): boolean => !(err instanceof ApiError) || (err.status >= 500 && errorCode(err) !== DROP_BUSY);

/** What may be said about the source of a move that did not finish: only what the hub has stated. */
function sourceKey(m: Move): MessageKey {
  if (m.releaseStarted === false) return 'qcMoveSourceKept';
  if (m.releaseStarted !== true) return 'qcMoveSourceUnknown';
  // Stopped: whether any rule had changed is not known, so only «the previous rules are in force» is said.
  if (m.state !== 'cancelled') return 'qcMoveSourceFreed';
  return m.from.kind === 'hub' ? 'qcMoveStoppedHub' : 'qcMoveStoppedDevice';
}

const FAILED: Record<string, MessageKey> = {
  target_lost: 'qcMoveFailedLost',
  target_unavailable: 'qcMoveFailedUnavailable',
  source_unavailable: 'qcMoveFailedSource',
  device_linked: 'qcMoveFailedLinked',
  rules_changed: 'qcMoveFailedRules',
  folder_shared: 'qcMoveFailedShared',
  folder_gone: 'qcMoveFailedGone',
  prerequisite_flag_off: 'qcMoveFailedOff',
};

type StopCase = 'Returns' | 'Subfolders' | 'Freeing' | 'Shared' | 'ContentShared' | 'Was';
/** The cases where a rule «не на Q Hub» comes back, for the folder or for subfolders of it. */
type GoesBack = 'Returns' | 'Subfolders';
const goesBack = (stop: StopCase): stop is GoesBack => stop === 'Returns' || stop === 'Subfolders';
/** What a stop of a move to Q Hub does (active) or did (cancelled) to the folder; null when the hub does not say. */
function stopCase(m: Move): StopCase | null {
  const rule = m.to.kind === 'hub' ? m.hubRuleOnStop : null;
  if (!rule) return null;
  if (rule.mode === 'device_only') return rule.scope === 'subfolders' ? 'Subfolders' : 'Returns';
  if (rule.reason === 'release_started') return 'Freeing';
  if (rule.reason === 'content_shared') return 'ContentShared';
  return rule.reason === 'folder_shared' ? 'Shared' : 'Was';
}
const STOP_ADVICE: Record<StopCase, MessageKey> = {
  Returns: 'qcMoveStopReturns', Subfolders: 'qcMoveStopSubfolders', Freeing: 'qcMoveStopKeepFreeing',
  Shared: 'qcMoveStopKeepShared', ContentShared: 'qcMoveStopKeepContentShared', Was: 'qcMoveStopKeepWas',
};
const CANCELLED_BACK: Record<GoesBack, MessageKey> = { Returns: 'qcMoveCancelledReturns', Subfolders: 'qcMoveCancelledSubfolders' };
const STAYS: Record<Exclude<StopCase, GoesBack>, MessageKey> = {
  Freeing: 'qcMoveStaysFreeing', Shared: 'qcMoveStaysShared', ContentShared: 'qcMoveStaysContentShared', Was: 'qcMoveStaysWas',
};

const fill = (text: string, from: string, to: string): string => text.split('{from}').join(from).split('{to}').join(to);

/** The advice and, where a rule comes back, what becomes of the uploaded copy: the hub removes it only with `drop` on. */
function stopAdvice(stop: StopCase, t: T, drop: boolean): string {
  return t(STOP_ADVICE[stop]) + (goesBack(stop) ? t(drop ? 'qcMoveRemovedLater' : 'qcMoveStaysUploaded') : '');
}

/** The question before a releasing move is stopped. */
export function moveStopQuestion(m: Move, t: T, from: string, to: string, drop = false): string {
  return moveStopLines(m, t, from, to, drop).join(' ');
}

/** The same question as short lines, one sentence each. */
export function moveStopLines(m: Move, t: T, from: string, to: string, drop = false): string[] {
  const stop = stopCase(m);
  const body = stop === null
    ? t(m.from.kind === 'hub' ? 'qcMoveStopAskHub' : 'qcMoveStopAsk')
    : `${t('qcMoveStopLead')} ${[stopAdvice(stop, t, drop), ...(goesBack(stop) ? [] : [t('qcMoveStopCopied')]), t('qcMoveStopDeviceRules')].join('. ')}`;
  // Split before the names are filled in: a full stop inside a name is not the end of a sentence.
  return (body + (m.lostFiles ? `. ${t('qcMoveLostNoReturn')}` : '')).split(/(?<=[.?]) /).map((line) => fill(line, from, to));
}

/** Said on the card while a stop asks nothing (before releasing); null when there is nothing to say. */
export function moveStopHint(m: Move, t: T, from: string, to: string, drop = false): string | null {
  const stop = stopCase(m);
  if (stop === null) return null;
  const what = fill(stopAdvice(stop, t, drop), from, to);
  return t('qcMoveStopHint').replace('{what}', what.charAt(0).toLowerCase() + what.slice(1));
}

/** The stopped card, sentence by sentence; `tail` is glued to the first one. */
function cancelledKeys(m: Move): MessageKey[] {
  const stop = stopCase(m);
  let head: MessageKey[] = ['qcMoveCancelled'];
  if (stop !== null && goesBack(stop)) head = [CANCELLED_BACK[stop]];
  // The source sentence says the freeing itself: said once.
  else if (stop !== null) head.push(stop === 'Freeing' && m.releaseStarted ? 'qcMoveFailedStays' : STAYS[stop]);
  return [...head, sourceKey(m), ...(m.releaseStarted && m.lostFiles ? ['qcMoveLostNoReturn' as const] : [])];
}

function stateKeys(m: Move): MessageKey[] {
  switch (m.state) {
    case 'copying': return ['qcMoveCopying'];
    case 'verified': return [m.from.kind === 'hub' ? 'qcMoveVerifiedHub' : 'qcMoveVerified'];
    case 'releasing': return ['qcMoveReleasing'];
    case 'done': return ['qcMoveDone'];
    case 'cancelled': return cancelledKeys(m);
    case 'failed': {
      const code = m.error?.code ?? '';
      // A deleted folder: there is nothing to go and check.
      if (code === 'folder_gone') return [FAILED[code]!];
      // A failed move keeps what it wrote; after `rules_changed` the rule is the person's own, so nothing is said.
      // While the folder is shared the setting cannot be switched, so that is not suggested.
      const set: MessageKey[] = m.to.kind !== 'hub' || code === 'rules_changed' ? []
        : code === 'folder_shared' ? ['qcMoveFailedSet'] : ['qcMoveFailedSet', 'qcMoveFailedSetAgain'];
      return [FAILED[code] ?? 'qcMoveFailed', ...set, sourceKey(m)];
    }
    default: return ['qcMoveRunning'];
  }
}

export function moveStateText(m: Move, t: T, from: string, to: string, drop = false): string {
  const stop = m.state === 'cancelled' ? stopCase(m) : null;
  const tail = stop !== null && goesBack(stop) ? t(drop ? 'qcMoveRemovedLater' : 'qcMoveStaysUploadedDone') : '';
  return stateKeys(m).map((k, i) => fill(t(k), from, to) + (i === 0 ? tail : '')).join('. ');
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
