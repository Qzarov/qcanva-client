import {
  buildDirectShareResourceUrl,
  formatCompactShareUrl as formatCompactShareUrlFromNav,
} from '../navigation/resourceUrls';
import type { ShareTargetType } from '../api/shares';

/**
 * Builds the canonical private direct URL for a Q Space resource.
 * Delegates to `src/navigation/resourceUrls.ts` while preserving the exact
 * public export signature.
 */
export function buildDirectResourceUrl(
  targetType: ShareTargetType,
  targetId?: string | null,
  origin?: string,
): string {
  return buildDirectShareResourceUrl(targetType, targetId, origin);
}

/**
 * Compact display path for UI captions/hints (strips scheme + host when possible).
 */
export function formatCompactShareUrl(url: string): string {
  return formatCompactShareUrlFromNav(url);
}
