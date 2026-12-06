import type { Ref } from 'vue';

/** One reservation made from this browser; the claim token proves ownership to the hub. */
export type WishlistClaim = { itemId: string; reservationId: string; claimToken: string; createdAt: string };

const CLAIMS_KEY = (templateId: string) => `qspace:wishlist-claims:${templateId}`;
const GUEST_NAME_KEY = 'qspace:wishlist-guest-name';
export const WISHLIST_CLAIMS_LIMIT = 50;

const storage = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

const isClaim = (value: unknown): value is WishlistClaim => {
  const v = value as Partial<WishlistClaim> | null;
  return Boolean(v) && typeof v!.itemId === 'string' && typeof v!.reservationId === 'string'
    && typeof v!.claimToken === 'string' && v!.claimToken !== '';
};

/**
 * Reservations a guest made in this browser, per wishlist, so «Cancel» keeps working
 * after a reload. Storage may be missing, full or corrupted (private mode): an
 * in-memory mirror keeps claims working for the current session without throwing.
 */
export function useWishlistClaims(templateId: Ref<string>) {
  const memory = new Map<string, WishlistClaim[]>();
  const writeFailed = new Set<string>();
  let memoryGuestName = '';

  const read = (): WishlistClaim[] => {
    const id = templateId.value;
    if (!id) return [];
    if (writeFailed.has(id)) return [...(memory.get(id) ?? [])];
    try {
      const store = storage();
      if (!store) return [...(memory.get(id) ?? [])];
      const raw = store.getItem(CLAIMS_KEY(id));
      if (raw === null) return [];
      const parsed = JSON.parse(raw);
      const valid = Array.isArray(parsed) ? parsed.filter(isClaim) : [];
      memory.set(id, valid);
      return [...valid];
    } catch {
      return [...(memory.get(id) ?? [])];
    }
  };
  const write = (claims: WishlistClaim[]) => {
    const id = templateId.value;
    if (!id) return;
    memory.set(id, [...claims]);
    try {
      const store = storage();
      if (!store) {
        writeFailed.add(id);
        return;
      }
      store.setItem(CLAIMS_KEY(id), JSON.stringify(claims));
      writeFailed.delete(id);
    } catch {
      // Quota or private mode: keep the session alive through the in-memory mirror.
      writeFailed.add(id);
    }
  };

  const getClaims = (): WishlistClaim[] => read();
  const saveClaim = (claim: Omit<WishlistClaim, 'createdAt'> & { createdAt?: string }) => {
    const next = [
      ...read().filter((c) => c.reservationId !== claim.reservationId),
      { ...claim, createdAt: claim.createdAt ?? new Date().toISOString() },
    ];
    write(next.slice(-WISHLIST_CLAIMS_LIMIT));
  };
  const removeClaim = (reservationId: string) => write(read().filter((c) => c.reservationId !== reservationId));
  const getLastGuestName = (): string => {
    try {
      return storage()?.getItem(GUEST_NAME_KEY) ?? memoryGuestName;
    } catch {
      return memoryGuestName;
    }
  };
  const setLastGuestName = (name: string) => {
    memoryGuestName = name;
    try {
      storage()?.setItem(GUEST_NAME_KEY, name);
    } catch {
      // Not remembering the name is harmless.
    }
  };

  return { getClaims, saveClaim, removeClaim, getLastGuestName, setLastGuestName };
}
