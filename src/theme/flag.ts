/**
 * Experimental multi-layer palettes (`emerald | twilight | graphite | hearth`)
 * and 6 Graphite accents (`T-030`). Enabled on dev via `.env.dev`
 * (`VITE_QSPACE_MULTI_THEMES_ENABLED=1`) and off by default in production.
 */
export function isMultiThemesEnabled(): boolean {
  return import.meta.env.VITE_QSPACE_MULTI_THEMES_ENABLED === '1';
}
