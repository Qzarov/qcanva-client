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
