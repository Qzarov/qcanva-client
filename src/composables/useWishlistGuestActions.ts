import { ApiError, type WishlistReservePayload, type WishlistReserveResult } from '../api/client';
import { useI18n } from './useI18n';
import { useToast } from './useToast';
import type { useWishlistClaims } from './useWishlistClaims';

type Options = {
  claims: ReturnType<typeof useWishlistClaims>;
  reserve: (itemId: string, payload: WishlistReservePayload) => Promise<WishlistReserveResult>;
  cancel: (reservationId: string, claimToken?: string) => Promise<unknown>;
  /** Re-reads the wishlist (silently, without blanking the board). */
  reload: () => Promise<void>;
};

/**
 * The guest's two actions, shared by the in-app read view and the public page:
 * reserve (remember the claim token so «Cancel» survives a reload) and cancel
 * (send the matching claim token, then forget it).
 */
export function useWishlistGuestActions({ claims, reserve, cancel, reload }: Options) {
  const { t } = useI18n();
  const toast = useToast();
  const messageOf = (cause: unknown) => (cause instanceof Error && cause.message ? cause.message : t('wlActionFailed'));

  /** Resolves when the board may close its modal; throws when the modal should stay open. */
  async function reserveItem(itemId: string, payload: WishlistReservePayload): Promise<void> {
    try {
      const result = await reserve(itemId, payload);
      claims.saveClaim({ itemId, reservationId: result.reservation.id, claimToken: result.claimToken });
      toast.show(t('wlReservedToast'), 'success');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        // Somebody was faster: say so and show the board as it is now.
        toast.show(t('wlAlreadyReserved'), 'error');
      } else if (cause instanceof ApiError && cause.status === 403) {
        // The viewer is the owner (e.g. logged in after opening the link): reload to show the owner banner without a raw error toast.
      } else {
        throw cause;
      }
    }
    await reload();
  }

  async function unbook(_itemId: string, reservationId: string): Promise<void> {
    const claim = claims.getClaims().find((c) => c.reservationId === reservationId);
    try {
      await cancel(reservationId, claim?.claimToken);
      claims.removeClaim(reservationId);
      toast.show(t('wlCancelledToast'), 'success');
    } catch (cause) {
      toast.show(messageOf(cause), 'error');
    }
    await reload();
  }

  return { reserveItem, unbook };
}
