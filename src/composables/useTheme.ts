import { computed, readonly, ref } from 'vue';
import { getAccessToken, isPasswordAccess } from '../api/client';
import { getPreference, putPreference } from '../api/preferences';
import {
  ACCENT_STORAGE_KEY,
  getThemeColorMeta,
  PALETTE_STORAGE_KEY,
  parseGraphiteAccent,
  parseThemePalette,
  THEME_PALETTES,
  GRAPHITE_ACCENTS,
  type GraphiteAccent,
  type ThemePalette,
} from '../theme/palettes';
import {
  applyEffectiveTheme,
  applyGraphiteAccent,
  applyThemePalette,
  readGraphiteAccent,
  readPrefersDark,
  readThemePalette,
  readThemePreference,
  resolveEffectiveTheme,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from '../theme/theme';

const APPEARANCE_PREF_KEY = 'ui.theme';
const VALID_PALETTES = new Set<string>(THEME_PALETTES);
const VALID_ACCENTS = new Set<string>(GRAPHITE_ACCENTS);

const getStorage = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

const getMedia = (): MediaQueryList | undefined => {
  try {
    return typeof matchMedia === 'undefined' ? undefined : matchMedia('(prefers-color-scheme: dark)');
  } catch {
    return undefined;
  }
};

const getSyncToken = (): string | null => {
  try {
    const token = getAccessToken();
    if (!token || isPasswordAccess()) return null;
    return token;
  } catch {
    return null;
  }
};

const storage = getStorage();
const media = getMedia();
const preference = ref<ThemePreference>(readThemePreference(storage));
const prefersDark = ref(readPrefersDark(media));
const palette = ref<ThemePalette>(readThemePalette(storage));
const accent = ref<GraphiteAccent>(readGraphiteAccent(storage));
const mediaListenerKey = '__qcanvaThemeMediaListener__';

let userModifiedAppearance = false;
let syncedForToken: string | null = null;
let inFlightSync: Promise<void> | null = null;

type MediaListenerState = {
  media: MediaQueryList;
  listener: (event: MediaQueryListEvent) => void;
};

type ThemeGlobal = typeof globalThis & {
  __qcanvaThemeMediaListener__?: MediaListenerState;
};

const applyAppearance = () => {
  if (typeof document === 'undefined') return;
  const theme = resolveEffectiveTheme(preference.value, prefersDark.value);
  const root = document.documentElement;
  applyEffectiveTheme(root, theme);
  applyThemePalette(root, palette.value);
  applyGraphiteAccent(root, accent.value);
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.content = getThemeColorMeta(theme, palette.value);
};

const persistAppearanceToServer = () => {
  if (!getSyncToken()) return;
  void putPreference(APPEARANCE_PREF_KEY, {
    palette: palette.value,
    accent: accent.value,
  }).catch(() => {
    // Best-effort cross-device sync; 401/403/offline failures stay silent.
  });
};

const setPreference = (value: ThemePreference) => {
  preference.value = value;
  applyAppearance();

  try {
    storage?.setItem(THEME_STORAGE_KEY, value);
  } catch {
    // Storage can be unavailable in private browsing or embedded contexts.
  }
};

const setPalette = (value: ThemePalette) => {
  const next = parseThemePalette(value);
  userModifiedAppearance = true;
  palette.value = next;
  applyAppearance();

  try {
    storage?.setItem(PALETTE_STORAGE_KEY, next);
  } catch {
    // Storage can be unavailable in private browsing or embedded contexts.
  }

  persistAppearanceToServer();
};

const setAccent = (value: GraphiteAccent) => {
  const next = parseGraphiteAccent(value);
  userModifiedAppearance = true;
  accent.value = next;
  applyAppearance();

  try {
    storage?.setItem(ACCENT_STORAGE_KEY, next);
  } catch {
    // Storage can be unavailable in private browsing or embedded contexts.
  }

  persistAppearanceToServer();
};

const syncAppearanceFromServer = async (): Promise<void> => {
  const token = getSyncToken();
  if (!token) {
    syncedForToken = null;
    return;
  }
  if (syncedForToken === token) return;
  if (inFlightSync) return inFlightSync;

  const syncTask = (async () => {
    try {
      const remote = await getPreference<{ palette?: unknown; accent?: unknown }>(APPEARANCE_PREF_KEY);
      syncedForToken = token;
      if (userModifiedAppearance || !remote || typeof remote !== 'object') return;

      let changed = false;
      if (typeof remote.palette === 'string' && VALID_PALETTES.has(remote.palette)) {
        const nextPalette = remote.palette as ThemePalette;
        if (palette.value !== nextPalette) {
          palette.value = nextPalette;
          changed = true;
        }
        try {
          storage?.setItem(PALETTE_STORAGE_KEY, nextPalette);
        } catch {
          // Ignore storage errors.
        }
      }

      if (typeof remote.accent === 'string' && VALID_ACCENTS.has(remote.accent)) {
        const nextAccent = remote.accent as GraphiteAccent;
        if (accent.value !== nextAccent) {
          accent.value = nextAccent;
          changed = true;
        }
        try {
          storage?.setItem(ACCENT_STORAGE_KEY, nextAccent);
        } catch {
          // Ignore storage errors.
        }
      }

      if (changed) applyAppearance();
    } catch {
      // Unauthenticated, guest, or offline errors fail silently.
    } finally {
      inFlightSync = null;
    }
  })();

  inFlightSync = syncTask;
  return syncTask;
};

const mediaListener = (event: MediaQueryListEvent) => {
  prefersDark.value = event.matches;
  applyAppearance();
};

if (media) {
  const themeGlobal = globalThis as ThemeGlobal;
  const previousListener = themeGlobal[mediaListenerKey];
  try {
    previousListener?.media.removeEventListener('change', previousListener.listener);
  } catch {
    // Some embedded browsers expose a partial MediaQueryList implementation.
  }
  try {
    media.addEventListener('change', mediaListener);
    themeGlobal[mediaListenerKey] = { media, listener: mediaListener };
  } catch {
    Reflect.deleteProperty(themeGlobal, mediaListenerKey);
  }
}

applyAppearance();
if (getSyncToken()) {
  void syncAppearanceFromServer();
}

export function useTheme() {
  return {
    preference: readonly(preference),
    effectiveTheme: computed(() => resolveEffectiveTheme(preference.value, prefersDark.value)),
    palette: readonly(palette),
    accent: readonly(accent),
    setPreference,
    setPalette,
    setAccent,
    syncAppearanceFromServer,
  };
}
