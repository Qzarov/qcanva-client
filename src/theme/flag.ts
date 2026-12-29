/**
 * Experimental multi-layer palettes (`emerald | twilight | graphite | hearth | pulsar`)
 * and 6 Graphite accents (`T-030`). Enabled on dev via `.env.dev`
 * (`VITE_QSPACE_MULTI_THEMES_ENABLED=1`) with a separate opt-in for Pulsar (VITE_QSPACE_PULSAR_ENABLED).
 */
export function isMultiThemesEnabled(): boolean {
  return import.meta.env.VITE_QSPACE_MULTI_THEMES_ENABLED === '1';
}
