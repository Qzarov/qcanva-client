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
    if (code === 'hub_rule_active') return 'qcHubRuleBlocksShare';
    if (code === 'root_not_allowed') return 'qcHubRootNotAllowed';
  }
  return 'qcHubErrGeneric';
}

/**
 * Devices whose service cannot prove a copy to the hub. The spec names no minimum version, so the only sign is
 * the service's own `capabilities.hubProof`; a device that does not report it is treated as old (the safe side:
 * the hub then simply keeps its bytes, and the person is told to update).
 */
export function devicesWithoutProof(places: readonly StoragePlace[]): string[] {
  return places
    .filter((p) => p.id !== HUB_PLACE_ID && p.kind !== 'hub' && p.device?.capabilities?.hubProof !== true)
    .map((p) => p.name);
}
