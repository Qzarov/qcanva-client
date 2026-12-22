import { HUB_PLACE_ID, maximalRows, type StorageRow } from './model';

/** What fits inside a hexagon: more go behind «ещё N». */
export const HIVE_VISIBLE_ROWS = 4;
export const TRAY_SEARCH_FROM = 12;

/**
 * The hive shows top-level folders only: a subfolder is already inside its top folder's chip and bytes,
 * and a hexagon per subfolder would crowd the cell.
 */
export function isHiveRow(r: StorageRow): boolean {
  return !r.parentId;
}

/** Rows that live in a place, the ones at risk first, then the big ones. */
export function heldRows(rows: readonly StorageRow[], placeId: string): StorageRow[] {
  const held = rows.filter((r) => {
    if (!isHiveRow(r)) return false;
    const p = r.places[placeId];
    if (!p) return false;
    if (placeId === HUB_PLACE_ID) return (p.haveFiles ?? 0) > 0;
    if (!p.known) return (p.haveFiles ?? 0) > 0;
    return p.mode === 'full' || (p.haveFiles ?? 0) > 0;
  });
  return held.sort((a, b) => Number(b.unsafe === true) - Number(a.unsafe === true) || b.bytes - a.bytes);
}

export interface HeldSplit {
  shown: StorageRow[];
  rest: number;
}
export function splitHeld(held: readonly StorageRow[]): HeldSplit {
  return { shown: held.slice(0, HIVE_VISIBLE_ROWS), rest: Math.max(0, held.length - HIVE_VISIBLE_ROWS) };
}

/**
 * Share (0..1) of the bytes a place should have that the hub has confirmed there.
 * Q Hub: everything it was given against everything. A device: what it holds against what it is set to store.
 */
export function confirmedShare(rows: readonly StorageRow[], placeId: string): number {
  let want = 0;
  let have = 0;
  // Row bytes are inclusive of the subtree: count each maximal wanted subtree once (a nested `full` row under a
  // non-`full` parent counts; one under a `full` parent is already inside it).
  for (const r of maximalRows(rows, (x) => (placeId === HUB_PLACE_ID ? !!x.places[placeId] : x.places[placeId]?.mode === 'full'))) {
    const p = r.places[placeId];
    if (!p) continue;
    want += r.bytes;
    have += Math.min(r.bytes, Math.max(0, p.haveBytes ?? 0));
  }
  if (want <= 0) return 0;
  return Math.min(1, Math.max(0, have / want));
}
