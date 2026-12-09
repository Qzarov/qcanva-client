import { computed } from 'vue';
import { useRoute, type RouteLocationRaw } from 'vue-router';
import { useI18n } from './useI18n';

/**
 * Query parameter carrying the canvas a document was opened from, so the
 * document's "back" button returns to that canvas instead of the dashboard.
 */
export const CANVAS_ORIGIN_QUERY = 'fromCanvas';

/**
 * Query parameter carrying the Drive page a document was opened from. Only
 * internal `/drive` paths are honoured.
 */
export const DRIVE_ORIGIN_QUERY = 'from';

function safeDriveOrigin(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string') return null;
  const path = raw.trim();
  if (!/^\/drive(?:[/?#]|$)/.test(path)) return null;
  if (path.includes('\\') || path.includes('//') || /[\u0000-\u001f]/.test(path)) return null;
  return path;
}

/**
 * The resolver stays free of the translation layer and hands back a KEY, so it
 * remains a pure function of the URL and testable without a Vue context. Only
 * `useResourceBackTarget` — which already needs one — turns it into text.
 */
export type ResourceBackTargetRoute = { to: RouteLocationRaw; labelKey: 'back' | 'backToCanvas' };
export type ResourceBackTarget = { to: RouteLocationRaw; label: string };

const DASHBOARD_TARGET: ResourceBackTargetRoute = {
  to: { name: 'dashboard' },
  labelKey: 'back',
};

/**
 * Resolve where "back" should go: to the canvas a document was opened from,
 * or otherwise to the dashboard's Recent view — never to the document's own
 * folder, which used to hijack "back" away from Recent regardless of where
 * the user actually came from.
 */
export function resolveBackTarget(fromCanvas: unknown, fromDrive?: unknown): ResourceBackTargetRoute {
  const canvasId = typeof fromCanvas === 'string' ? fromCanvas.trim() : '';
  if (!canvasId || canvasId.includes('/') || canvasId.includes('\\')) {
    const drivePath = safeDriveOrigin(fromDrive);
    return drivePath ? { to: drivePath, labelKey: 'back' } : DASHBOARD_TARGET;
  }
  return { to: `/canvas/${encodeURIComponent(canvasId)}`, labelKey: 'backToCanvas' };
}

export function useResourceBackTarget() {
  const route = useRoute();
  const { t } = useI18n();
  // route.query is always present with a real router, but stay defensive so a
  // partially-shaped route can never break rendering of the whole page.
  const backTarget = computed<ResourceBackTarget>(() => {
    const target = resolveBackTarget(route.query?.[CANVAS_ORIGIN_QUERY], route.query?.[DRIVE_ORIGIN_QUERY]);
    return { to: target.to, label: t(target.labelKey) };
  });
  return { backTarget };
}
