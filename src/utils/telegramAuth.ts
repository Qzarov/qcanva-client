import type { TelegramConfig } from '../api/telegram';

export const callbackPath = '/auth/telegram/callback';
const key = 'telegram.authorization';
export type Mode = 'login' | 'link';

let callback: URLSearchParams | undefined;

// Capture before Vue Router stores the URL in history.
export function captureCallback() {
  if (location.pathname !== callbackPath) return;
  callback = new URLSearchParams(location.search);
  history.replaceState(null, '', callbackPath);
}

export function isSafeLocalRedirect(v: unknown): v is string {
  return typeof v === 'string' && /^\/(?![/\\])/.test(v) && !/[\x00-\x1f]/.test(v)
    && !v.startsWith('/login') && !v.startsWith(callbackPath);
}

export function available(config: TelegramConfig) {
  return config.enabled && config.clientId && config.redirectUri === location.origin + callbackPath;
}

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function authorizationUrl(config: TelegramConfig, mode: Mode, next: unknown, userId?: string) {
  if (!available(config) || (mode === 'link' && !userId)) throw new Error('Unavailable');
  const state = encode(crypto.getRandomValues(new Uint8Array(32)));
  const codeVerifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
  const destination = isSafeLocalRedirect(next) ? next : mode === 'link' ? '/settings' : '/dashboard';
  sessionStorage.setItem(key, JSON.stringify({
    state, codeVerifier, mode, userId, destination, expires: Date.now() + 600_000,
  }));
  const url = new URL('https://oauth.telegram.org/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code',
    scope: 'openid profile', state, code_challenge_method: 'S256', code_challenge: encode(new Uint8Array(digest)),
  }).toString();
  return url.href;
}

export function consumeCallback(userId?: string) {
  const params = callback;
  callback = undefined;
  if (!params) return;
  const raw = sessionStorage.getItem(key);
  sessionStorage.removeItem(key);
  if (!raw) return;
  const flow = JSON.parse(raw);
  if (!flow?.state || flow.state !== params.get('state') || !(flow.expires > Date.now())
    || !isSafeLocalRedirect(flow.destination) || !/^[\w-]{43}$/.test(flow.codeVerifier)
    || !['login', 'link'].includes(flow.mode) || flow.userId !== userId
    || (flow.mode === 'link' && !userId)) return;
  const code = params.get('code');
  return {
    mode: flow.mode as Mode, destination: flow.destination,
    cancelled: params.get('error') === 'access_denied',
    body: code && !params.has('error') ? { code, codeVerifier: String(flow.codeVerifier) } : null,
  };
}
