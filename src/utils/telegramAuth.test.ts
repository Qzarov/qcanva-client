// @vitest-environment jsdom
import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authorizationUrl, available, callbackPath, captureCallback, consumeCallback } from './telegramAuth';

const config = { enabled: true, clientId: '123', redirectUri: location.origin + callbackPath };

function receive(params: URLSearchParams, response = 'code=abc') {
  history.replaceState(null, '', callbackPath + '?state=' + params.get('state') + '&' + response);
  captureCallback();
  expect(location.search).toBe('');
}

describe('Telegram authorization', () => {
  beforeEach(() => { vi.stubGlobal('crypto', webcrypto); });
  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('requires enabled config for this origin', () => {
    expect(available({ ...config, enabled: false })).toBeFalsy();
    expect(available({ ...config, redirectUri: 'https://other.test' + callbackPath })).toBeFalsy();
  });

  it('binds a one-time verifier to the challenge and restores a local destination', async () => {
    const url = new URL(await authorizationUrl(config, 'login', '/settings?section=devices'));
    expect(url.origin + url.pathname).toBe('https://oauth.telegram.org/auth');
    expect(url.searchParams.get('scope')).toBe('openid profile');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    receive(url.searchParams);
    const flow = consumeCallback()!;
    expect(flow.destination).toBe('/settings?section=devices');
    expect(flow.body?.code).toBe('abc');
    expect(createHash('sha256').update(flow.body!.codeVerifier).digest('base64url'))
      .toBe(url.searchParams.get('code_challenge'));
    receive(url.searchParams);
    expect(consumeCallback()).toBeUndefined();
  });

  it.each(['state', 'expiry', 'account'])('rejects invalid %s', async (reason) => {
    const { searchParams } = new URL(await authorizationUrl(config, 'link', '/settings', 'a'));
    if (reason === 'state') searchParams.set('state', 'bad');
    if (reason === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 601_000);
    receive(searchParams);
    expect(consumeCallback(reason === 'account' ? 'b' : 'a')).toBeUndefined();
  });

  it('handles cancellation and rejects external destinations', async () => {
    const { searchParams } = new URL(await authorizationUrl(config, 'login', '//evil.test'));
    receive(searchParams, 'error=access_denied&code=abc');
    expect(consumeCallback()).toMatchObject({ cancelled: true, body: null, destination: '/dashboard' });
  });
});
