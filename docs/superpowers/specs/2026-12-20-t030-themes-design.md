# Design Spec: Multi-Layer Theme System & Light-Theme Contrast (`T-030`)

- **Date:** 2026-12-20
- **Repo:** `qcanva-client` (no hub changes required; uses existing `GET/PUT /api/me/preferences/ui.theme`)
- **Approved Model:** Variant 3a (4 curated palettes × Dark/Light polarity + 6 WCAG-verified accents on Graphite)

## 1. Architecture & Public TypeScript Contract

### DOM Attributes (`document.documentElement`)
- `data-theme="dark" | "light"` — strictly polarity (backward-compatible with existing selectors, server thumbnails, content readability, `QSpaceShellPlugin`).
- `data-palette="emerald" | "twilight" | "graphite" | "hearth"` — default `'emerald'`.
- `data-accent="sapphire" | "emerald" | "lavender" | "amber" | "coral" | "teal"` — active when `data-palette="graphite"` (defaults to `'sapphire'`; still stored so switching away from Graphite and back remembers user's accent).

### Storage & Cross-Device Sync
- `qcanva:theme:v1` (`'system' | 'light' | 'dark'`) — **local per device** (unchanged key).
- `qcanva:palette:v1` (`ThemePalette`, default `'emerald'`) — local instant first-paint cache + synced via `/api/me/preferences/ui.theme`.
- `qcanva:accent:v1` (`GraphiteAccent`, default `'sapphire'`) — local instant first-paint cache + synced via `/api/me/preferences/ui.theme`.
- Server payload at `GET/PUT /api/me/preferences/ui.theme`: `{ palette: ThemePalette, accent: GraphiteAccent }`.
  - Loaded asynchronously once authenticated (`clientApi.getToken()` present) to hydrate palette/accent across PC and Android; guest/unauthenticated/401/403 errors fail silently without blocking UI.
  - Written asynchronously on `setPalette` / `setAccent` when authenticated (best-effort, errors swallowed).
  - First paint (`public/theme-bootstrap.js`) reads all 3 `localStorage` keys synchronously before Vue mounts, sets `data-theme`, `data-palette`, `data-accent`, `colorScheme`, and `<meta name="theme-color">`.

### Exact Exports (`src/theme/palettes.ts`, `src/theme/theme.ts`, `src/composables/useTheme.ts`)
- `src/theme/palettes.ts`:
  ```ts
  export type ThemePalette = 'emerald' | 'twilight' | 'graphite' | 'hearth';
  export type GraphiteAccent = 'sapphire' | 'emerald' | 'lavender' | 'amber' | 'coral' | 'teal';
  export const THEME_PALETTES: readonly ThemePalette[] = ['emerald', 'twilight', 'graphite', 'hearth'];
  export const GRAPHITE_ACCENTS: readonly GraphiteAccent[] = ['sapphire', 'emerald', 'lavender', 'amber', 'coral', 'teal'];
  export const PALETTE_STORAGE_KEY = 'qcanva:palette:v1';
  export const ACCENT_STORAGE_KEY = 'qcanva:accent:v1';
  export const DEFAULT_PALETTE: ThemePalette = 'emerald';
  export const DEFAULT_ACCENT: GraphiteAccent = 'sapphire';
  export const PALETTE_PAGE_COLORS: Record<ThemePalette, { dark: string; light: string }>;
  export const PALETTE_META_THEME_COLORS: Record<ThemePalette, { dark: string; light: string }>;
  export function parseThemePalette(value: unknown): ThemePalette;
  export function parseGraphiteAccent(value: unknown): GraphiteAccent;
  export function getThemeColorMeta(theme: 'dark' | 'light', palette: ThemePalette): string;
  export function getPageBackgroundHex(theme: 'dark' | 'light', palette: ThemePalette): string;
  ```
- `src/theme/theme.ts`:
  - Preserves existing exports (`ThemePreference`, `EffectiveTheme`, `THEME_STORAGE_KEY`, `parseThemePreference`, `readThemePreference`, `resolveEffectiveTheme`, `readPrefersDark`, `applyEffectiveTheme`, `bootstrapTheme`).
  - Adds `readThemePalette`, `readGraphiteAccent`, `applyThemePalette`, `applyGraphiteAccent`, `bootstrapAppearance`.
  - `bootstrapTheme` continues returning `{ preference, effectiveTheme }` (preserving existing tests) AND applies palette/accent from storage (`data-palette`, `data-accent`).
- `src/composables/useTheme.ts`:
  - Returns `{ preference, effectiveTheme, palette, accent, setPreference, setPalette, setAccent, syncAppearanceFromServer }` (all refs readonly).

## 2. Strict Palette Rules (60-30-10 & Emerald Invariant)

### Palette 1: `emerald` (Default)
- **Dark (`:root, :root[data-theme='dark']`):** **ZERO pixel changes** vs existing `01-global.css` (`--ui-page: #1f2128`, `--ui-text: #f8fff8`, `--ui-brand: #00ff00`, `--ui-accent-strong: #8cff8c`, `--ui-glass-border: rgba(130, 210, 155, 0.28)`, 3-blob `--ui-glass-ambient`, `<meta name="theme-color">` `#071307`, Android `DARK_BARS_BACKGROUND = 0xFF1F2128`).
- **Light (`:root[data-theme='light']`):** Strictly 5 motivated fixes (all other author brand/accent/text/ambient/content tokens remain untouched!):
  1. `--ui-page: #e4eae5`, `--ui-canvas: #e2e8e3`, `--ui-surface-subtle: #eef2ef` (separates `#ffffff` cards and snowdrifts from page: `1.22:1` vs `1.08:1`).
  2. `--ui-glass-card-bg: rgba(255, 255, 255, 0.92)` + `--ui-glass-card-shadow: inset 0 1px 0 var(--ui-glass-highlight), 0 4px 16px rgba(26, 48, 31, 0.08)` (and in `winter.css`, light frost cards stay high-opacity crisp white).
  3. `--ui-border: #c4d0c7` and `--ui-glass-border: rgba(20, 91, 37, 0.24)`.
  4. `--ui-text-muted: #54665a` (`5.02:1` on `#e4eae5`, `6.13:1` on `#ffffff`) and `--ui-text-secondary: #425247` (`6.80:1` / `8.30:1`).
  5. Light winter snowdrifts via CSS tokens `--winter-snow-*` (`#ffffff -> #eaf3fc -> #8cb2d4`, shadow `rgba(24, 52, 86, 0.32)`, delicate edge outline `rgba(54, 88, 126, 0.26)`).

### Palette 2: `twilight` («Вечернее небо»)
- **Dark:** Deep evening blue-lilac sky (`--ui-page: #0e1326`, layered sky ambient with soft moon halo + subtle violet mist), calm dark smoked glass sidebar (`rgba(10, 12, 21, 0.84)`), clearly elevated low-chroma obsidian cards (`#212432` / `rgba(33, 36, 50, 0.90)` with neutral `rgba(255,255,255,0.10)` border), 5–10% moonlit indigo-lilac Liquid Glass accent (`--ui-brand: #7f8cff`, `--ui-accent-strong: #aeb7ff`, `--ui-glass-accent-bg: rgba(127, 140, 255, 0.20)`, `--ui-glass-accent-border: rgba(174, 183, 255, 0.44)`, `--ui-glass-accent-text: #c6ceff`), sapphire-amethyst winter orb, moonlit snowdrifts.
- **Light:** Clean architectural cool alabaster (`--ui-page: #e4e6ee`, subtle cool-lilac top wash ≤ 9%), bright frosted chrome, pure `#ffffff` cards with neutral borders (`rgba(15, 23, 42, 0.11)`), deep slate text (`#141724` / `#3c4257` / `#555d75` ≥ `5.2:1`), 5–10% indigo-violet Liquid Glass accent (`--ui-brand: #4652c8`, `--ui-accent-strong: #3c47b8`, `--ui-glass-accent-text: #323ca3`), sculpted cool snowdrifts.

### Palette 3: `graphite` («Графит · Студия»)
- **Dark & Light:** Pure low-chroma neutral surfaces (`--ui-page: #131417` dark / `#e4e5e9` light; cards `#212329` dark / `#ffffff` light) so photos in Gallery show zero color cast.
- **6 WCAG-verified accents (`data-accent`):** `sapphire`, `emerald`, `lavender`, `amber`, `coral`, `teal` — applied strictly to 5–10% accent tokens (`--ui-brand`, `--ui-accent-strong`, `--ui-brand-on`, `--ui-brand-soft`, `--ui-glass-accent-*`, `--ui-focus`, `--ui-modal-cta-*`, `--ui-orb-*`, `--ui-modal-scrollbar-thumb*`).

### Palette 4: `hearth` («Тёплая бумага»)
- **Dark:** Warm charcoal (`--ui-page: #161413`, cards `#24211f`, subtle warm lantern ambient), warm linen text (`#f7f3ee` / `#cfc6bc` / `#9e9489`), amber Liquid Glass accent (`--ui-brand: #e39836`, `--ui-accent-strong: #f2b866`, `--ui-glass-accent-text: #fad294`).
- **Light:** Calm warm stone (`--ui-page: #e8e4dd`, cards `#fffefb`, walnut ink `#1e1915` / `#4e443b` / `#665b51`), amber-terracotta Liquid Glass accent (`--ui-brand: #9c520d`, `--ui-accent-strong: #8c4b0e`).

## 3. Hardcoded Color Cleanup & Native Hooks
- Migrate active green hardcodes outside `01-global.css` (`19-explorer-redesign.css`, `20/21-wishlist*.css`, `winter.css`, `winter-fab.css`, `drive-view.css` + fix `--color-brand-contrast` → `--ui-brand-on` in `drive-view.css`, `DriveSidebar.vue`, `DriveContentHeader.vue`, `PhotoViewer.vue`, `PhotoPanel.vue`, `PhotosFeed.vue`, `PhotosGroupHead.vue`, `PhotosScrubber.vue`, `PhotosViewBar.vue`, `PhotosSearchGrid.vue`, `DrivePhotos.vue`, `DashboardMediaViewer.vue`, `DashboardMyLinks.vue`, `DndCharacterSheet.vue`, `DndRollToasts.vue`, `DriveItemCard.vue`, `DriveUploadPanel.vue`, `CanvasLoader.vue`).
- Preserve safe semantic/authored colors (`--ui-success*`, `--content-callout-success-*`, `--content-canvas-group-4/5-*`, `AVATAR_COLORS`, `.is-sheet`, evergreen sprig SVG).
- `useWinterSnowdrift.ts`: read `--winter-snow-*` CSS variables and watch `['data-theme', 'data-palette', 'data-accent']`.
- Android `QSpaceShellPlugin.kt` + `src/native/qspaceShell.ts`: pass optional `backgroundColor` hex (`#RRGGBB`) from active `--ui-page` to `setSystemBars`, falling back to `LIGHT_BARS_BACKGROUND = 0xFFE4EAE5` / `DARK_BARS_BACKGROUND = 0xFF1F2128`.

## 4. UI Pickers & Anti-Collision
- Keep `ThemeSelector.vue` strictly 3 radios (`system | light | dark`).
- Add `ThemePalettePicker.vue` (`compact` for `AccountMenu.vue` / `ThemeMenu.vue`; `full` with adaptive atmospheric mini-previews for `SettingsView.vue` `settingsAppearance` card only — zero edits to `SECTIONS` / `SectionKey` for `T-017` safety).
- `AccountMenu.vue` and `ThemeMenu.vue` render `ThemePalettePicker` below `ThemeSelector` inside their own labeled group (`role="group"`, never adding extra `[role="radio"]` inside the 3-radio polarity `radiogroup`, or updating tests intentionally while keeping roving tabindex clean).
