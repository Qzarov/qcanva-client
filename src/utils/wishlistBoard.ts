import type { WishlistGuestItem, WishlistItem } from '../api/client';

export type BoardReservation = { id: string; guestName: string; guestNote: string | null; isMine: boolean };

/** One wish as the board draws it: the owner shape and the guest shape folded into one. */
export type BoardItem = {
  id: string;
  title: string;
  description: string;
  url: string | null;
  imageUrl: string | null;
  priority: 'normal' | 'high';
  allowMultiple: boolean;
  fulfilled: boolean;
  order: number;
  /** Guest view only: who reserved it (the owner view never carries this). */
  reservations: BoardReservation[];
  removedByOwner: boolean;
};

type RawItem = Partial<WishlistItem> & Partial<WishlistGuestItem> & { id: string; title: string };

/** Drops archived rows, fills the guest-only fields and sorts by the owner's order. */
export function toBoardItems(items: readonly RawItem[] | undefined): BoardItem[] {
  return (items ?? [])
    .filter((item) => !('archivedAt' in item && item.archivedAt))
    .map((item): BoardItem => ({
      id: item.id,
      title: item.title,
      description: item.description ?? '',
      url: item.url ?? null,
      imageUrl: item.imageUrl ?? null,
      priority: item.priority === 'high' ? 'high' : 'normal',
      allowMultiple: Boolean(item.allowMultiple),
      fulfilled: Boolean(item.fulfilled),
      order: item.order ?? 0,
      reservations: (item.reservations ?? []).map((r) => ({
        id: r.id, guestName: r.guestName, guestNote: r.guestNote ?? null, isMine: Boolean(r.isMine),
      })),
      removedByOwner: Boolean(item.removedByOwner),
    }))
    .sort((a, b) => a.order - b.order);
}

/** Allows only http(s) URLs for external gift links. */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? cleaned : null;
  } catch {
    return null;
  }
}

/** `youtube.com` out of `https://www.youtube.com/watch?v=1`; the raw text when it is not a URL. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Moves `id` to the place of `targetId` (before it when coming from below, after when from above). */
export function moveId(ids: readonly string[], id: string, targetId: string): string[] {
  const from = ids.indexOf(id);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/**
 * Where a CSS grid puts one-column tiles that only have a height (`grid-auto-flow: row`, sparse):
 * a tile takes the first free column at the current row, the row only ever goes down.
 */
export function packTiles(heights: readonly number[], columns: number): Array<{ column: number; top: number }> {
  const bottoms = new Array<number>(Math.max(1, columns)).fill(0);
  let row = 0;
  let column = 0;
  return heights.map((height) => {
    while (column >= bottoms.length || bottoms[column]! > row) {
      column += 1;
      if (column < bottoms.length) continue;
      row = Math.min(...bottoms);
      column = 0;
    }
    bottoms[column] = row + height;
    return { column, top: row };
  });
}

export type TileGrid = { columns: number; columnWidth: number; columnGap: number };
export type Tile = { id: string; /** Height with the gap below it. */ slot: number; /** Visible height. */ card: number };

/** The pointer has to be this much closer to the new place, so a border never flickers. */
const PLACE_HYSTERESIS_PX = 10;

/**
 * The index at which tile `id` would lie closest to the point (grid coordinates).
 * It looks at the finished layouts, not at what is painted now: tiles that are still gliding
 * cannot catch the pointer, and a still pointer never makes the order go back and forth.
 */
export function placeAt(tiles: readonly Tile[], id: string, x: number, y: number, grid: TileGrid): number {
  const from = tiles.findIndex((tile) => tile.id === id);
  if (from < 0) return from;
  const own = tiles[from]!;
  const rest = tiles.filter((tile) => tile !== own);
  const measure = (index: number) => {
    const slots = [...rest.slice(0, index), own].map((tile) => tile.slot);
    const place = packTiles(slots, grid.columns)[index]!;
    const left = place.column * (grid.columnWidth + grid.columnGap);
    return {
      away: Math.hypot(
        Math.max(left - x, 0, x - left - grid.columnWidth),
        Math.max(place.top - y, 0, y - place.top - own.card),
      ),
      center: Math.hypot(left + grid.columnWidth / 2 - x, place.top + own.card / 2 - y),
    };
  };
  const current = measure(from);
  if (current.away === 0) return from;
  let best = from;
  let bestAt = current;
  for (let index = 0; index < tiles.length; index += 1) {
    if (index === from) continue;
    const at = measure(index);
    if (at.away < bestAt.away || (at.away === bestAt.away && at.center < bestAt.center)) {
      best = index;
      bestAt = at;
    }
  }
  return current.away - bestAt.away > PLACE_HYSTERESIS_PX ? best : from;
}

/** One step up (-1) or down (+1); unchanged at the edges. */
export function stepId(ids: readonly string[], id: string, dir: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  const moved = next[from] as string;
  next[from] = next[to] as string;
  next[to] = moved;
  return next;
}

/** What the owner learned through «Спалить сюрприз»; lives only in component state. */
export type WishlistRevealView = {
  scope: 'status' | 'who';
  reserved: boolean;
  count: number;
  reservations: Array<{ guestName: string; guestNote: string | null }>;
};
