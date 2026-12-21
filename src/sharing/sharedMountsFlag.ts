/**
 * «Добавить к себе» and the unified «Поделились со мной» feed (`T-041`, sub-wave 2A).
 *
 * Off by default: without `VITE_QSPACE_SHARED_MOUNTS_ENABLED=1` the client keeps the
 * legacy «Поделились со мной» section and public views, and never calls
 * `/api/shares/incoming`, `/api/shares/mounts` or `/api/shares/save-state`.
 * Enabled on dev via `.env.dev`.
 */
export function isSharedMountsEnabled(): boolean {
  return import.meta.env.VITE_QSPACE_SHARED_MOUNTS_ENABLED === '1';
}
