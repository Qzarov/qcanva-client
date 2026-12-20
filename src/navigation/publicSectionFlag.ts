/**
 * Temporarily hides the legacy "Публичные" (`public`) directory section
 * in the sidebar and Home feed (`T-050`). Public share links (`/s/:token`
 * and `/w/:token`) are completely unaffected.
 */
export const SHOW_PUBLIC_SECTION = import.meta.env.VITE_QSPACE_PUBLIC_SECTION_ENABLED === '1';

export function isPublicSectionEnabled(): boolean {
  return SHOW_PUBLIC_SECTION || import.meta.env.VITE_QSPACE_PUBLIC_SECTION_ENABLED === '1';
}
