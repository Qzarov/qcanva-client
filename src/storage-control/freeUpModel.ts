import type { DriveFreeUpPreview } from '../api/drive';
import { HUB_PLACE_ID, type StorageRow } from './model';

/** «Освободить место» for a folder on a device: the decisions over the hub's estimate. */
export interface FreeUpPlan {
  /** Nothing would be lost or fall short: the folder can simply become «По запросу». */
  canFreeNow: boolean;
  /** Some files must first be kept somewhere else: «Перенести…». */
  needsReceiver: boolean;
  /** The folder's rule would be left with fewer copies than it needs. */
  blockedByRequired: boolean;
}

export function freeUpPlan(p: DriveFreeUpPreview): FreeUpPlan {
  const blockedByRequired = p.belowRequiredAfterFiles > 0;
  const needsReceiver = p.lastCopyFiles > 0 || blockedByRequired;
  return { canFreeNow: !needsReceiver && p.freeableFiles > 0, needsReceiver, blockedByRequired };
}

/**
 * Freeing is the change to «По запросу», so it is offered only where that changes something: a folder kept
 * in full on a device (setting «По запросу» again would delete nothing).
 */
export function canOfferFreeUp(row: StorageRow, placeId: string): boolean {
  if (row.kind !== 'folder' || placeId === HUB_PLACE_ID) return false;
  const cell = row.places[placeId];
  return !!cell && cell.known && cell.mode === 'full' && cell.haveFiles !== 0;
}

export const PREVIEW_MAX_AGE_MS = 60_000;

/** What of the map the estimate stands on. A refresh that brings the same facts is not a change. */
export function previewStamp(row: StorageRow): string {
  const places = Object.keys(row.places).sort().map((id) => {
    const p = row.places[id]!;
    return [id, p.mode, p.haveFiles, p.haveBytes, p.onlyHereFiles, p.known, p.online];
  });
  return JSON.stringify([row.files, row.bytes, row.hubRule ?? null, places]);
}

export function previewStale(taken: { at: number; stamp: string }, stamp: string, now: number): boolean {
  return now - taken.at > PREVIEW_MAX_AGE_MS || taken.stamp !== stamp;
}
