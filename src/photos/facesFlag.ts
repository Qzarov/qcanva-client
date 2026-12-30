export function isFacesEnabled(): boolean {
  return String(import.meta.env.VITE_QSPACE_FACES_ENABLED ?? '') === '1';
}
