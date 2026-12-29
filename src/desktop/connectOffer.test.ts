// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ desktop: true }));
vi.mock('./bridge', () => ({ isDesktop: () => env.desktop }));

import { isQuietPage, markOfferShown, offerAccountId, shouldOfferConnect, wasOfferShown } from './connectOffer';

function signIn(opts: { id?: string; mode?: string } = {}) {
  localStorage.setItem('token', 'tok');
  localStorage.setItem('accessMode', opts.mode ?? 'user');
  localStorage.setItem('currentUser', JSON.stringify({ id: opts.id ?? 'u1', email: 'a@b.c', name: 'A', accessMode: opts.mode ?? 'user' }));
}
const ctx = (over: Partial<Parameters<typeof shouldOfferConnect>[0]> = {}) => ({
  state: 'not_connected' as const,
  infoLoaded: true,
  route: { name: 'home', path: '/home' },
  closedThisSession: false,
  ...over,
});

describe('shouldOfferConnect', () => {
  beforeEach(() => {
    localStorage.clear();
    env.desktop = true;
    signIn();
  });

  it('is offered to a signed-in person with normal access on an ordinary page', () => {
    expect(shouldOfferConnect(ctx())).toBe(true);
  });

  it('is not offered outside the desktop shell', () => {
    env.desktop = false;
    expect(shouldOfferConnect(ctx())).toBe(false);
  });

  it('is not offered to a signed-out person', () => {
    localStorage.removeItem('token');
    expect(shouldOfferConnect(ctx())).toBe(false);
  });

  it.each(['resource-password', 'share-link', 'guest'])('is not offered with %s access', (mode) => {
    signIn({ mode });
    expect(shouldOfferConnect(ctx())).toBe(false);
  });

  it.each([
    [{ name: 'login', path: '/login' }],
    [{ name: 'register', path: '/register' }],
    [{ name: 'shared-link', path: '/s/abc' }],
    [{ name: 'public-wishlist', path: '/w/abc' }],
    [{ path: '/s/abc' }],
    [{ name: 'landing', path: '/' }],
  ])('is not offered on a sign-in or link page %j', (route) => {
    expect(shouldOfferConnect(ctx({ route }))).toBe(false);
    expect(isQuietPage(route)).toBe(true);
  });

  it.each(['unavailable', 'agent_missing', 'agent_too_old', 'wrong_account', 'service_stopped', 'offline', 'guard_stop', 'paused', 'syncing', 'synced'] as const)(
    'is not offered in state %s', (state) => {
      expect(shouldOfferConnect(ctx({ state }))).toBe(false);
    },
  );

  it('is not offered again once shown for this account, but is for another account', () => {
    expect(wasOfferShown('u1')).toBe(false);
    markOfferShown(offerAccountId()!);
    expect(wasOfferShown('u1')).toBe(true);
    expect(shouldOfferConnect(ctx())).toBe(false);
    signIn({ id: 'u2' });
    expect(shouldOfferConnect(ctx())).toBe(true);
  });

  it('is not offered before the service has answered, whatever the state says', () => {
    expect(shouldOfferConnect(ctx({ infoLoaded: false }))).toBe(false);
  });

  it('is not offered while a sign-out question is open', () => {
    expect(shouldOfferConnect(ctx({ loggingOut: true }))).toBe(false);
  });

  it('is not offered after the person closed it in this window', () => {
    expect(shouldOfferConnect(ctx({ closedThisSession: true }))).toBe(false);
  });

  it('waits while first-run onboarding is checking, open, or closing (4A queue arbitration)', () => {
    expect(shouldOfferConnect(ctx({ onboardingPendingOrOpen: true }))).toBe(false);
    expect(shouldOfferConnect(ctx({ onboardingPendingOrOpen: false }))).toBe(true);
  });

  it('is not offered when the account has no id (an e-mail alone is not a key)', () => {
    localStorage.setItem('currentUser', JSON.stringify({ email: 'a@b.c' }));
    expect(offerAccountId()).toBeNull();
    expect(shouldOfferConnect(ctx())).toBe(false);
  });

  it('is not offered when the account cannot be told (nothing to remember it for)', () => {
    localStorage.removeItem('currentUser');
    expect(shouldOfferConnect(ctx())).toBe(false);
  });
});
