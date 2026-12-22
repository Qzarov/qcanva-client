import { useI18n, type MessageKey } from '../composables/useI18n';

/** Refusals of the hub's "do not store on Q Hub" rule, by the `code` of the answer. */
const KEYS: Record<string, MessageKey> = {
  hub_rule_device_only: 'hubErrDeviceOnly',
  hub_rule_active: 'hubErrRuleActive',
  folder_shared: 'qcHubShared',
  hub_drop_in_progress: 'hubErrDropBusy',
};

/** The sentence for such an answer body, in the reader's language; null for anything else. */
export function hubRefusalText(body: unknown): string | null {
  const code = (body as { code?: unknown } | null | undefined)?.code;
  const key = typeof code === 'string' && Object.prototype.hasOwnProperty.call(KEYS, code) ? KEYS[code] : undefined;
  return key ? useI18n().t(key) : null;
}

/**
 * The message of a failed call when it is one of these refusals (the API layer has already put the sentence
 * in it), else null: for the places that show their own general text for any other failure.
 */
export function hubRefusalMessage(err: unknown): string | null {
  const error = err as { body?: unknown; message?: unknown } | null | undefined;
  if (!hubRefusalText(error?.body)) return null;
  return typeof error?.message === 'string' ? error.message : null;
}
