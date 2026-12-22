import type { LocalNodeOwnership } from '../desktop/types';
import { HUB_PLACE_ID, type StorageRow } from './model';
import type { StoragePlace } from './useStorageControl';

export type DropRejection =
  | 'read_only'
  | 'not_own'
  | 'policy_unknown'
  | 'no_albums'
  | 'no_space'
  | 'already';

export type DropVerdict = { ok: true } | { ok: false; why: DropRejection; need?: number; free?: number };

export interface DropContext {
  thisId: string | null;
  ownership: LocalNodeOwnership;
  /** Free bytes on this computer's disk; null when unknown. */
  freeBytes: number | null;
}

/**
 * Whether a place takes a folder or album dropped on it. A drop only ever means «Хранится» (`full`),
 * so it can add copies but never release one: no verdict here is about losing files.
 */
export function dropVerdict(row: StorageRow, place: StoragePlace, ctx: DropContext): DropVerdict {
  if (place.id === HUB_PLACE_ID || place.kind === 'hub') return { ok: false, why: 'read_only' };
  const isThis = ctx.thisId !== null && place.id === ctx.thisId;
  if (isThis && ctx.ownership !== 'own') return { ok: false, why: 'not_own' };
  if (!place.policyKnown) return { ok: false, why: 'policy_unknown' };
  if (row.kind === 'album' && !place.supportsSubscriptions) return { ok: false, why: 'no_albums' };
  const cell = row.places[place.id];
  if (cell && cell.known && cell.mode === 'full') return { ok: false, why: 'already' };
  if (isThis && ctx.freeBytes !== null) {
    const need = Math.max(0, row.bytes - (cell?.haveBytes ?? 0));
    if (need > ctx.freeBytes) return { ok: false, why: 'no_space', need, free: Math.max(0, ctx.freeBytes) };
  }
  return { ok: true };
}
