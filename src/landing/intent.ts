import type { LocationQuery, RouteLocationRaw } from 'vue-router';

export type Intent = 'photos' | 'workspace' | 'drive';
type AuthMode = 'login' | 'register';

export const landingsEnabled = import.meta.env.VITE_QSPACE_LANDINGS_ENABLED === '1';

export function destination(intent: Intent): string {
  switch (intent) {
    case 'photos': return '/dashboard?activity=gallery';
    case 'drive': return '/drive';
    case 'workspace': return '/dashboard';
  }
}

export function authLink(intent: Intent, mode: AuthMode): RouteLocationRaw {
  return { name: mode, query: { intent, redirect: destination(intent) } };
}

function landingIntent(query: LocationQuery): Intent | undefined {
  const intent = query.intent;
  if (landingsEnabled && (intent === 'photos' || intent === 'workspace' || intent === 'drive')) {
    return intent;
  }
}

// Rebuild the target from the product, never forward arbitrary registration redirects.
export function switchAuthLink(query: LocationQuery, mode: AuthMode): RouteLocationRaw {
  const intent = landingIntent(query);
  return intent ? authLink(intent, mode) : '/' + mode;
}

export function registrationTarget(query: LocationQuery): string {
  return destination(landingIntent(query) ?? 'workspace');
}
