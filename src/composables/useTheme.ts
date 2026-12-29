import { computed, readonly, ref } from 'vue';
import { getAccessToken, isPasswordAccess, onAuthCleared } from '../api/client';
import { getPreference, putPreference } from '../api/preferences';
import {
  ACCENT_STORAGE_KEY,
  DEFAULT_ACCENT,
  DEFAULT_PALETTE,
  getThemeColorMeta,
  PALETTE_STORAGE_KEY,
  parseGraphiteAccent,
  parseThemePalette,
  THEME_PALETTES,
  GRAPHITE_ACCENTS,
  type GraphiteAccent,
  type ThemePalette,
} from '../theme/palettes';
import { isMultiThemesEnabled } from '../theme/flag';
import {
  applyEffectiveTheme,
  applyGraphiteAccent,
  applyThemePalette,
  parseThemePreference,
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
const storageListenerKey = '__qcanvaThemeStorageListener__';
const authClearUnsubKey = '__qcanvaThemeAuthClearUnsub__';

let mutationSeq = 0;
let preAuthModified = false;
let syncedForToken: string | null = null;
let inFlightSync: { token: string; promise: Promise<void> } | null = null;

type MediaListenerState = {
  media: MediaQueryList;
  listener: (event: MediaQueryListEvent) => void;
};

type StorageListenerState = {
  target: Window;
  listener: (event: StorageEvent) => void;
};

type ThemeGlobal = typeof globalThis & {
  __qcanvaThemeMediaListener__?: MediaListenerState;
  __qcanvaThemeStorageListener__?: StorageListenerState;
  __qcanvaThemeAuthClearUnsub__?: () => void;
};

const resolveActivePalette = (): ThemePalette => (isMultiThemesEnabled() ? palette.value : DEFAULT_PALETTE);
const resolveActiveAccent = (): GraphiteAccent => (isMultiThemesEnabled() ? accent.value : DEFAULT_ACCENT);

const applyAppearance = () => {
  if (typeof document === 'undefined') return;
  const theme = resolveEffectiveTheme(preference.value, prefersDark.value);
  const activePalette = resolveActivePalette();
  const activeAccent = resolveActiveAccent();
  const root = document.documentElement;
  applyEffectiveTheme(root, theme);
  applyThemePalette(root, activePalette);
  applyGraphiteAccent(root, activeAccent);
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.content = getThemeColorMeta(theme, activePalette);
};

const persistAppearanceToServer = () => {
  if (!isMultiThemesEnabled() || !getSyncToken()) return;
  void putPreference(APPEARANCE_PREF_KEY, {
    palette: palette.value,
    accent: accent.value,
  }).catch(() => {
    // Best-effort cross-device sync; 401/403/offline failures stay silent.
  });
};

const setPreference = (value: ThemePreference, options?: { persist?: boolean }) => {
  const persist = options?.persist !== false;
  preference.value = value;
  applyAppearance();

  if (persist) {
    try {
      storage?.setItem(THEME_STORAGE_KEY, value);
    } catch {
      // Storage can be unavailable in private browsing or embedded contexts.
    }
  }
};

const setPalette = (value: ThemePalette, options?: { persist?: boolean }) => {
  if (!isMultiThemesEnabled()) return;
  const next = parseThemePalette(value);
  const persist = options?.persist !== false;
  mutationSeq += 1;
  if (persist) {
    preAuthModified = !getSyncToken();
  }
  palette.value = next;
  applyAppearance();

  if (persist) {
    try {
      storage?.setItem(PALETTE_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable in private browsing or embedded contexts.
    }

    persistAppearanceToServer();
  }
};

const setAccent = (value: GraphiteAccent, options?: { persist?: boolean }) => {
  if (!isMultiThemesEnabled()) return;
  const next = parseGraphiteAccent(value);
  const persist = options?.persist !== false;
  mutationSeq += 1;
  if (persist) {
    preAuthModified = !getSyncToken();
  }
  accent.value = next;
  applyAppearance();

  if (persist) {
    try {
      storage?.setItem(ACCENT_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable in private browsing or embedded contexts.
    }

    persistAppearanceToServer();
  }
};

const syncAppearanceFromServer = async (): Promise<void> => {
  if (!isMultiThemesEnabled()) return;
  const token = getSyncToken();
  if (!token) {
    syncedForToken = null;
    return;
  }
  if (syncedForToken === token) return;
  if (inFlightSync && inFlightSync.token === token) return inFlightSync.promise;

  const seqAtStart = mutationSeq;
  const syncTask = (async () => {
    try {
      const remote = await getPreference<{ palette?: unknown; accent?: unknown }>(APPEARANCE_PREF_KEY);
      if (getSyncToken() !== token) return;
      syncedForToken = token;
      if (mutationSeq !== seqAtStart) return;

      const hasValidPalette = Boolean(
        remote && typeof remote === 'object' && typeof remote.palette === 'string' && VALID_PALETTES.has(remote.palette),
      );
      const hasValidAccent = Boolean(
        remote && typeof remote === 'object' && typeof remote.accent === 'string' && VALID_ACCENTS.has(remote.accent),
      );

      if (!hasValidPalette && !hasValidAccent) {
        if (preAuthModified) {
          preAuthModified = false;
          persistAppearanceToServer();
        }
        return;
      }

      preAuthModified = false;
      let changed = false;
      if (hasValidPalette) {
        const nextPalette = remote!.palette as ThemePalette;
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

      if (hasValidAccent) {
        const nextAccent = remote!.accent as GraphiteAccent;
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
      if (inFlightSync?.token === token) {
        inFlightSync = null;
      }
    }
  })();

  inFlightSync = { token, promise: syncTask };
  return syncTask;
};

const mediaListener = (event: MediaQueryListEvent) => {
  prefersDark.value = event.matches;
  applyAppearance();
};

const themeGlobal = globalThis as ThemeGlobal;

if (media) {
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

try {
  themeGlobal[authClearUnsubKey]?.();
} catch {
  // Ignore cleanup errors during module reload.
}
try {
  if (typeof onAuthCleared === 'function') {
    themeGlobal[authClearUnsubKey] = onAuthCleared(() => {
      syncedForToken = null;
      inFlightSync = null;
      preAuthModified = false;
      mutationSeq += 1;
    });
  }
} catch {
  // Partial unit-test mocks of ../api/client may omit onAuthCleared.
  Reflect.deleteProperty(themeGlobal, authClearUnsubKey);
}

const storageListener = (event: StorageEvent) => {
  if (event.storageArea && storage && event.storageArea !== storage) return;
  if (event.key === null) {
    preference.value = readThemePreference(storage);
    palette.value = readThemePalette(storage);
    accent.value = readGraphiteAccent(storage);
    applyAppearance();
    return;
  }
  if (event.key === THEME_STORAGE_KEY) {
    const next = parseThemePreference(event.newValue);
    if (preference.value !== next) {
      preference.value = next;
      applyAppearance();
    }
  } else if (event.key === PALETTE_STORAGE_KEY) {
    if (!isMultiThemesEnabled()) return;
    const next = parseThemePalette(event.newValue);
    if (palette.value !== next) {
      palette.value = next;
      applyAppearance();
    }
  } else if (event.key === ACCENT_STORAGE_KEY) {
    if (!isMultiThemesEnabled()) return;
    const next = parseGraphiteAccent(event.newValue);
    if (accent.value !== next) {
      accent.value = next;
      applyAppearance();
    }
  }
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const previousStorageListener = themeGlobal[storageListenerKey];
  try {
    previousStorageListener?.target.removeEventListener('storage', previousStorageListener.listener);
  } catch {
    // Ignore cleanup errors in partial environments.
  }
  try {
    window.addEventListener('storage', storageListener);
    themeGlobal[storageListenerKey] = { target: window, listener: storageListener };
  } catch {
    Reflect.deleteProperty(themeGlobal, storageListenerKey);
  }
}

applyAppearance();
if (isMultiThemesEnabled() && getSyncToken()) {
  void syncAppearanceFromServer();
}

export function useTheme() {
  return {
    preference: readonly(preference),
    effectiveTheme: computed(() => resolveEffectiveTheme(preference.value, prefersDark.value)),
    palette: computed(() => resolveActivePalette()),
    accent: computed(() => resolveActiveAccent()),
    setPreference,
    setPalette,
    setAccent,
    syncAppearanceFromServer,
  };
}
