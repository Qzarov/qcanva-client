import { getPublicOrigin } from '../api/public-origin';
import type { ShareTargetType } from '../api/shares';

function normalizeOrigin(rawOrigin?: string): string {
  const origin = rawOrigin !== undefined ? rawOrigin : getPublicOrigin();
  return origin.replace(/\/+$/, '');
}

/**
 * Builds the canonical private direct URL for a Q Space resource.
 * Used when public link access (`/s/:token` or `/w/:token`) is disabled
 * so owners can share a direct link with users invited by email.
 */
export function buildDirectResourceUrl(
  targetType: ShareTargetType,
  targetId?: string | null,
  origin?: string,
): string {
  const base = normalizeOrigin(origin);
  const id = (targetId ?? '').trim();

  if (targetType === 'yandex_ref') {
    return `${base}/dashboard?section=shared`;
  }

  if (!id) return '';

  const encodedId = encodeURIComponent(id);
  switch (targetType) {
    case 'canvas':
      return `${base}/canvas/${encodedId}`;
    case 'text-document':
      return `${base}/docs/${encodedId}`;
    case 'html-document':
      return `${base}/edit/html/${encodedId}`;
    case 'interactive-template':
      return `${base}/templates/${encodedId}`;
    case 'folder':
      return `${base}/dashboard?folder=${encodedId}`;
    case 'file':
      return `${base}/dashboard?file=${encodedId}`;
    case 'space':
      return `${base}/dashboard?album=${encodedId}`;
    default:
      return '';
  }
}

/**
 * Compact display path for UI captions/hints (strips scheme + host when possible).
 */
export function formatCompactShareUrl(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || url;
  } catch {
    return url;
  }
}
