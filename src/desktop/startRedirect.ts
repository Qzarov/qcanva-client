import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router';

/**
 * The desktop shell opens at `/`, the marketing landing. Inside the desktop app
 * the landing always forwards to `/dashboard` (when signed in) or `/login`
 * (when signed out). Every other route (shared links `/s/:token`, `/register`,
 * `/login`, etc.) is left untouched.
 */
export function desktopStartRedirect(
  to: Pick<RouteLocationNormalized, 'name'>,
  signedIn: boolean,
): RouteLocationRaw | undefined {
  if (to.name !== 'landing') return undefined;
  return signedIn ? { name: 'dashboard' } : { name: 'login' };
}
