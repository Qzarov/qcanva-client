/**
 * Formatting helpers for user identities (`@handle`, `@telegramUsername`, email).
 * Never surfaces synthetic `*@telegram.invalid` addresses in the UI.
 */

const SYNTHETIC_TG_EMAIL_RE = /@telegram\.invalid$/i;

export interface IdentityLike {
  name?: string | null;
  userName?: string | null;
  email?: string | null;
  handle?: string | null;
  telegramUsername?: string | null;
}

export function isSyntheticEmail(email?: string | null): boolean {
  if (!email) return false;
  return SYNTHETIC_TG_EMAIL_RE.test(email.trim());
}

export function visibleEmail(email?: string | null): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  if (!trimmed || isSyntheticEmail(trimmed)) return null;
  return trimmed;
}

export function normalizeHandleTag(raw?: string | null): string | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/^@+/, '');
  return clean ? `@${clean}` : null;
}

export function formatPublicHandle(person?: IdentityLike | null): string | null {
  if (!person) return null;
  return normalizeHandleTag(person.handle) ?? normalizeHandleTag(person.telegramUsername);
}

/**
 * Display name for cards, rows, notifications, and share lists:
 * prefers human name -> `@handle` -> `@telegramUsername` -> non-synthetic email -> fallback.
 */
export function formatDisplayName(person?: IdentityLike | null, fallback = ''): string {
  if (!person) return fallback;
  const name = (person.name ?? person.userName ?? '').trim();
  if (name && !isSyntheticEmail(name)) return name;
  return formatPublicHandle(person) ?? visibleEmail(person.email) ?? fallback;
}

/**
 * Secondary subtitle line under a display name (e.g. `@handle` or non-synthetic email),
 * omitted when identical to the display name.
 */
export function formatIdentitySubtitle(person?: IdentityLike | null, displayName?: string): string | null {
  if (!person) return null;
  const primary = (displayName ?? formatDisplayName(person)).trim();
  const handle = normalizeHandleTag(person.handle);
  if (handle && handle !== primary) return handle;
  const tg = normalizeHandleTag(person.telegramUsername);
  if (tg && tg !== primary) return tg;
  const mail = visibleEmail(person.email);
  if (mail && mail !== primary) return mail;
  return null;
}

/**
 * Preferred identifier to fill into share/contact inputs when picking a person:
 * `@handle` -> `@telegramUsername` -> real email.
 */
export function preferredShareIdentifier(person?: IdentityLike | null): string {
  if (!person) return '';
  return formatPublicHandle(person) ?? visibleEmail(person.email) ?? '';
}

const SINGLE_LEADING_SLASH_RE = /^\/(?![/\\])/;

/**
 * Validates that a navigation route is strictly a safe internal app path
 * starting with a single `/` (rejecting `//evil.com`, `/\evil.com`,
 * `http://`, `https://`, `javascript:`, and CR/LF header/control chars).
 */
export function sanitizeInternalRoute(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\r\n\u0000-\u001f]/.test(trimmed)) return null;
  if (!SINGLE_LEADING_SLASH_RE.test(trimmed)) return null;
  return trimmed;
}

/**
 * Validates that a Telegram bot link returned by the hub points strictly
 * to `https://t.me/...` before calling `window.open`.
 */
export function isSafeTelegramDeepLink(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('https://t.me/')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname === 't.me' && parsed.pathname.length > 1;
  } catch {
    return false;
  }
}
