/**
 * Folders the service holds back: under «не на Q Hub» and moved on disk into a shared folder, so not sent.
 * This is the only place that reads them from the service status: the field names come from the service,
 * and everything is optional (an older service sends none).
 */
import type { AgentStatusPayload } from './types';

export interface HeldFolder {
  name: string;
  /** Where it is now; '' when the service does not say. */
  path: string;
  /** Whose shared folder it was moved into; null for a code this client does not know. */
  owner: 'own' | 'other' | null;
}

const OTHER_CODE = 'rule_foreign_folder';
const OWN_CODES = ['hub_rule_active', 'folder_shared', 'hub_rule_device_only'];

/** True when the code says whose shared folder it is; the own codes do not say which way the move went. */
export const isForeignHeld = (code: unknown): boolean => code === OTHER_CODE;
/** True for a refusal code that means «held back». */
export const isHeldCode = (code: unknown): boolean => code === OTHER_CODE || OWN_CODES.includes(code as string);

export function readHeldFolders(status: AgentStatusPayload | null): HeldFolder[] {
  const list: unknown = status?.held;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw: unknown) => {
    const { name, path, code } = (raw ?? {}) as { name?: unknown; path?: unknown; code?: unknown };
    const where = typeof path === 'string' ? path : '';
    const title = (typeof name === 'string' && name) || where.split(/[\\/]/).filter(Boolean).pop();
    if (!title) return [];
    const owner = code === OTHER_CODE ? 'other' : isHeldCode(code) ? 'own' : null;
    return [{ name: title, path: where, owner }];
  });
}
