import { ApiError } from '../api/client';
import type { MessageKey } from '../composables/useI18n';
import { HUB_PLACE_ID } from './model';
import type { StoragePlace } from './useStorageControl';

/**
 * The sentence key for a failed hub-rule call. A raw code never reaches the screen: every known code has its
 * text, and any other failure gets the generic one.
 */
export function hubRuleErrorKey(err: unknown): MessageKey {
  if (err instanceof ApiError) {
    const code = String(err.body?.code ?? err.body?.error ?? '');
    if (code === 'folder_shared') return 'qcHubShared';
    if (code === 'hub_drop_in_progress') return 'qcHubErrDropBusy';
    if (code === 'hub_rule_active') return 'qcHubRuleBlocksShare';
    if (code === 'root_not_allowed') return 'qcHubRootNotAllowed';
  }
  return 'qcHubErrGeneric';
}

/**
 * Devices whose service cannot prove a copy to the hub. The spec names no minimum version, so the only sign is
 * the service's own `capabilities.hubProof`. The hub passes that key through only once it is updated, so a
 * device without it is "old" only when at least one device does report it: then we know the hub delivers the
 * key. If no device reports it, the hub may simply not pass it, and warning about every device would be false.
 */
export function devicesWithoutProof(places: readonly StoragePlace[]): string[] {
  const devices = places.filter((p) => p.id !== HUB_PLACE_ID && p.kind !== 'hub');
  if (!devices.some((p) => p.device?.capabilities?.hubProof === true)) return [];
  // A device that has never connected has reported nothing yet: it is not called old.
  return devices.filter((p) => p.device?.capabilities?.hubProof !== true && p.device?.lastSeenAt !== null).map((p) => p.name);
}
