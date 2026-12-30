export type ThemePalette = 'emerald' | 'twilight' | 'graphite' | 'hearth' | 'pulsar';
export type GraphiteAccent = 'sapphire' | 'emerald' | 'lavender' | 'amber' | 'coral' | 'teal';

const BASE_PALETTES = ['emerald', 'twilight', 'graphite', 'hearth'] as const;
export const THEME_PALETTES: readonly ThemePalette[] =
  import.meta.env.VITE_QSPACE_PULSAR_ENABLED === '1' ? [...BASE_PALETTES, 'pulsar'] : BASE_PALETTES;
export const GRAPHITE_ACCENTS = ['sapphire', 'emerald', 'lavender', 'amber', 'coral', 'teal'] as const;

export const PALETTE_STORAGE_KEY = 'qcanva:palette:v1';
export const ACCENT_STORAGE_KEY = 'qcanva:accent:v1';

export const DEFAULT_PALETTE: ThemePalette = 'emerald';
export const DEFAULT_ACCENT: GraphiteAccent = 'sapphire';

export const GRAPHITE_ACCENT_SWATCHES: Record<GraphiteAccent, { dark: string; light: string }> = {
  sapphire: { dark: '#4f8bff', light: '#234fb0' },
  emerald: { dark: '#22d458', light: '#157531' },
  lavender: { dark: '#8f7aff', light: '#5b40c4' },
  amber: { dark: '#e89e2e', light: '#945208' },
  coral: { dark: '#f05a65', light: '#b82a3b' },
  teal: { dark: '#1ec4b8', light: '#0d7073' },
};

export const PALETTE_PAGE_COLORS: Record<ThemePalette, { dark: string; light: string }> = {
  emerald: { dark: '#1f2128', light: '#e4eae5' },
  twilight: { dark: '#0e1326', light: '#e4e6ee' },
  graphite: { dark: '#131417', light: '#e4e5e9' },
  hearth: { dark: '#161413', light: '#e8e4dd' },
  pulsar: { dark: '#14131f', light: '#f6f7f9' },
};

export const PALETTE_META_THEME_COLORS: Record<ThemePalette, { dark: string; light: string }> = {
  emerald: { dark: '#071307', light: '#e4eae5' },
  twilight: { dark: '#0c1021', light: '#e4e6ee' },
  graphite: { dark: '#111216', light: '#e4e5e9' },
  hearth: { dark: '#141210', light: '#e8e4dd' },
  pulsar: { dark: '#10101b', light: '#f6f7f9' },
};

const PALETTE_SET = new Set<string>(THEME_PALETTES);
const ACCENT_SET = new Set<string>(GRAPHITE_ACCENTS);

export function parseThemePalette(value: unknown): ThemePalette {
  return typeof value === 'string' && PALETTE_SET.has(value)
    ? (value as ThemePalette)
    : DEFAULT_PALETTE;
}

export function parseGraphiteAccent(value: unknown): GraphiteAccent {
  return typeof value === 'string' && ACCENT_SET.has(value)
    ? (value as GraphiteAccent)
    : DEFAULT_ACCENT;
}

export function getThemeColorMeta(theme: 'dark' | 'light', palette: ThemePalette): string {
  const safePalette = parseThemePalette(palette);
  return PALETTE_META_THEME_COLORS[safePalette][theme];
}

export function getPageBackgroundHex(theme: 'dark' | 'light', palette: ThemePalette): string {
  const safePalette = parseThemePalette(palette);
  return PALETTE_PAGE_COLORS[safePalette][theme];
}
