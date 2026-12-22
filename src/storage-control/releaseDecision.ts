import type { MessageKey } from '../composables/useI18n';
import type { CanReleaseResult } from './model';
import { StorageControlError } from './useStorageControl';

type Translate = (key: MessageKey) => string;

/**
 * What to do before taking a copy off a place. Q Control's popover and the folder menu both read `canRelease`,
 * and both must answer the same way: ask about copies on switched-off devices (`warn`), ask when the other
 * copies cannot be checked (`unknown`), and refuse the last copy (`last_copy`). The hub and the service
 * refuse it as well; this only spares the person a round trip.
 */
export type ReleaseDecision =
  | { go: true }
  | { go: false; ask: 'warn' | 'unknown'; offline: string[] }
  | { go: false; refuse: 'last_copy' };

export function releaseDecision(check: CanReleaseResult): ReleaseDecision {
  if (check.ok === true) return { go: true };
  if (check.ok === 'warn') return { go: false, ask: 'warn', offline: check.offline };
  if (check.why === 'unknown') return { go: false, ask: 'unknown', offline: [] };
  return { go: false, refuse: 'last_copy' };
}

export function confirmText(kind: 'warn' | 'unknown', offline: readonly string[], t: Translate): string {
  return kind === 'unknown' ? t('qcUnknownConfirm') : t('qcWarnOffline').replace('{names}', offline.join(', '));
}

const ERROR_KEYS: Partial<Record<StorageControlError['code'], MessageKey>> = {
  last_copy: 'qcErrLast',
  changed_elsewhere: 'qcErrChanged',
  policy_unknown: 'qcErrPolicy',
  account_changed: 'qcErrAccount',
};

/** The sentence for a failed mode change; one mapping for every screen that changes a mode. */
export function modeErrorText(err: unknown, t: Translate): string {
  if (err instanceof StorageControlError) {
    const key = ERROR_KEYS[err.code];
    return key ? t(key) : t('qcErrOther').replace('{msg}', err.message);
  }
  return t('qcErrOther').replace('{msg}', err instanceof Error ? err.message : String(err));
}
