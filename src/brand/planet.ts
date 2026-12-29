/** Keep the in-app identity independent of the selected palette. */
export function planetEnabled(): boolean {
  return import.meta.env.VITE_QSPACE_PLANET_ENABLED === '1';
}

export function logoUrl(): string {
  return planetEnabled() ? '/q-planet.png' : '/qcanva-logo.png';
}
