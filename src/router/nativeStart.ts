import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router';

/**
 * The Android app opens at `/`, the marketing landing. A signed-in user has
 * nothing to do there, so in the app the landing leads to the dashboard.
 * Registered for native platforms only (`src/main.ts`); the web keeps the landing.
 */
export function nativeStartRedirect(
  to: Pick<RouteLocationNormalized, 'name'>,
  signedIn: boolean,
): RouteLocationRaw | undefined {
  if (signedIn && to.name === 'landing') return { name: 'dashboard' };
  return undefined;
}
