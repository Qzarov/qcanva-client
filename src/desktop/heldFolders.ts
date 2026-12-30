/**
 * Folders the service holds back: under «не на Q Hub» and moved on disk into a shared folder, so not sent.
 * This is the only place that reads them from the service status: the field names come from the service,
 * and everything is optional (an older service sends none).
 */
import type { Translate } from '../utils/deviceStatus';
import type { AgentStatusPayload } from './types';

export interface HeldFolder {
  name: string;
  /** Where it is now; '' when the service does not say. */
  path: string;
  /** Whose shared folder it was moved into; null for a code this client does not know. */
  /** `moved`: its content was in a «не на Q Hub» folder and left it; the service cannot tell where it belongs. */
  owner: 'own' | 'other' | 'moved' | null;
  /** The «не на Q Hub» folder that is not in its place and makes this one wait; read from `source` once the service sends it. */
  source?: string;
  /** A matching path under the local sync root, when the service found one. */
  foundAt?: string;
  /** A rule check is pending. No conclusion about the rule is safe yet. */
  rulesUnavailable?: boolean;
  /** A held item may be a single file; absent when the service does not say. */
  kind?: 'folder' | 'file';
}

const OTHER_CODE = 'rule_foreign_folder';
const MOVED_CODE = 'rule_moved_content';
const OWN_CODES = ['hub_rule_active', 'folder_shared', 'hub_rule_device_only'];

/** True when the code says whose shared folder it is; the own codes do not say which way the move went. */
export const isForeignHeld = (code: unknown): boolean => code === OTHER_CODE;
/** True for a refusal code that means «held back». */
export const isHeldCode = (code: unknown): boolean => code === OTHER_CODE || OWN_CODES.includes(code as string);

export function readHeldFolders(status: AgentStatusPayload | null): HeldFolder[] {
  const list: unknown = status?.held;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw: unknown) => {
    const { name, path, code, kind, source, found_at, rules_unavailable } = (raw ?? {}) as Record<string, unknown>;
    const where = typeof path === 'string' ? path : '';
    const title = (typeof name === 'string' && name) || where.split(/[\\/]/).filter(Boolean).pop();
    if (!title) return [];
    const owner = code === OTHER_CODE ? 'other' : code === MOVED_CODE ? 'moved' : isHeldCode(code) ? 'own' : null;
    // The reason folder, by name; a path is cut to its last part.
    const reason = typeof source === 'string' ? source.split(/[\\/]/).filter(Boolean).pop() : undefined;
    return [{
      name: title, path: where, owner,
      ...((kind === 'folder' || kind === 'file') && { kind }),
      ...(reason && { source: reason }),
      ...(typeof found_at === 'string' && found_at && found_at !== where && { foundAt: found_at }),
      ...(rules_unavailable === true && { rulesUnavailable: true }),
    }];
  });
}

/** «папка «A», файл «B»», the first three; `acc` where the sentence needs the accusative. */
export function heldNames(list: readonly HeldFolder[], t: Translate, form: 'nom' | 'acc'): string {
  const names = list.slice(0, 3).map((f) => t(f.kind === 'file' ? 'heldNameFile'
    : f.kind === 'folder' ? (form === 'acc' ? 'heldNameFolderAcc' : 'heldNameFolder')
      : 'cupQuotedName').replace('{name}', () => f.name)).join(', ');
  return list.length > 3 ? `${names}…` : names;
}

/** «Служба не отправляет на сервер …: эти файлы могут быть только на этом компьютере.» ('' with nothing held). */
export function heldOnlyHereText(list: readonly HeldFolder[], t: Translate): string {
  if (!list.length) return '';
  return t('dskHeldOnlyHere').replace('{names}', () => heldNames(list, t, 'acc'));
}
