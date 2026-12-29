import { getAccessMode, getCurrentUser, isAuthenticated } from '../api/client';
import { isDesktop } from './bridge';
import type { LocalNodeState } from './types';

const OFFER_KEY_PREFIX = 'qspace.desktop.connectOfferShown.';

/** Pages where nobody is «in the app» yet or only looks at one shared thing: the offer never interrupts them. */
const QUIET_ROUTE_NAMES = new Set([
  'login',
  'register',
  'telegramCallback',
  'landing',
  'landing-photos',
  'landing-workspace',
  'landing-drive',
  'shared-link',
  'public-wishlist',
  'mcp-authorize',
]);
const QUIET_PATHS = /^\/(login|register|s|w|mcp\/authorize)(\/|$|\?)/i;

export function isQuietPage(route: { name?: unknown; path?: string } | null | undefined): boolean {
  if (!route) return false;
  if (typeof route.name === 'string' && QUIET_ROUTE_NAMES.has(route.name)) return true;
  return typeof route.path === 'string' && QUIET_PATHS.test(route.path);
}

/** The account the offer is remembered for. Without one it cannot be remembered, so it is not shown. */
export function offerAccountId(): string | null {
  // The id only: an e-mail may show up before the id does, and the flag would then be written twice.
  const id = getCurrentUser()?.id ?? null;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

export function wasOfferShown(accountId: string): boolean {
  try {
    return localStorage.getItem(OFFER_KEY_PREFIX + accountId) === '1';
  } catch {
    // Storage blocked: better to skip than to nag on every start.
    return true;
  }
}

export function markOfferShown(accountId: string): void {
  try {
    localStorage.setItem(OFFER_KEY_PREFIX + accountId, '1');
  } catch {
    // Nothing to do: the offer stays on screen for this session only.
  }
}

export interface OfferContext {
  state: LocalNodeState;
  /** `desktop_info` has answered: until then `state` is a guess. */
  infoLoaded: boolean;
  /** A sign-out question is open: the account is on its way out. */
  loggingOut?: boolean;
  route: { name?: unknown; path?: string } | null | undefined;
  /** Dismissed or answered in this window already. */
  closedThisSession: boolean;
  /** First-run onboarding wizard is checking, open, or closing (4A queue arbitration). */
  onboardingPendingOrOpen?: boolean;
}

/**
 * The offer to connect this computer: only in the desktop shell, for a signed-in person with normal access
 * (not a share link or a password-protected resource), outside sign-in and link pages, while this computer
 * is not connected, and once per account.
 */
export function shouldOfferConnect(ctx: OfferContext): boolean {
  if (!isDesktop() || !isAuthenticated()) return false;
  if (getAccessMode() !== 'user') return false;
  if (isQuietPage(ctx.route)) return false;
  if (ctx.onboardingPendingOrOpen) return false;
  if (!ctx.infoLoaded || ctx.loggingOut) return false;
  if (ctx.state !== 'not_connected') return false;
  if (ctx.closedThisSession) return false;
  const id = offerAccountId();
  return id !== null && !wasOfferShown(id);
}
