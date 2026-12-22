/**
 * Feature flag for incoming share invites quarantine, notifications center,
 * public @handles, and @QSpaceBot (`T-054` + `T-055`).
 */
export function isNotificationsAndHandlesEnabled(): boolean {
  const raw = String(import.meta.env.VITE_QSPACE_NOTIFICATIONS_AND_HANDLES_ENABLED ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true';
}
