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
 * after a reload. Storage may be missing, full or corrupted (private mode): nothing here throws.
 */
export function useWishlistClaims(templateId: Ref<string>) {
  const read = (): WishlistClaim[] => {
    if (!templateId.value) return [];
    try {
      const raw = storage()?.getItem(CLAIMS_KEY(templateId.value));
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isClaim) : [];
    } catch {
      return [];
    }
  };
  const write = (claims: WishlistClaim[]) => {
    if (!templateId.value) return;
    try {
      storage()?.setItem(CLAIMS_KEY(templateId.value), JSON.stringify(claims));
    } catch {
      // Quota or private mode: the claim just will not survive a reload.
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
      return storage()?.getItem(GUEST_NAME_KEY) ?? '';
    } catch {
      return '';
    }
  };
  const setLastGuestName = (name: string) => {
    try {
      storage()?.setItem(GUEST_NAME_KEY, name);
    } catch {
      // Not remembering the name is harmless.
    }
  };

  return { getClaims, saveClaim, removeClaim, getLastGuestName, setLastGuestName };
}
