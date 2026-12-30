// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY } from '../theme/theme';
import { ACCENT_STORAGE_KEY, PALETTE_STORAGE_KEY } from '../theme/palettes';

const getPreferenceMock = vi.hoisted(() => vi.fn(async () => null as any));
const putPreferenceMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('../api/preferences', () => ({
  getPreference: getPreferenceMock,
  putPreference: putPreferenceMock,
}));

const listeners = new Set<(event: MediaQueryListEvent) => void>();
const media = {
  matches: false,
  addEventListener: vi.fn((_name, listener) => listeners.add(listener)),
  removeEventListener: vi.fn((_name, listener) => listeners.delete(listener)),
};

vi.stubGlobal('matchMedia', vi.fn(() => media));

describe('useTheme', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1');
    vi.resetModules();
    vi.clearAllMocks();
    getPreferenceMock.mockResolvedValue(null);
    putPreferenceMock.mockResolvedValue(undefined);
    localStorage.clear();
    document.head.innerHTML = '<meta name="theme-color" content="#071307">';
    media.matches = false;
    listeners.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('persists an explicit choice and updates the root', async () => {
    const { useTheme } = await import('./useTheme');
    useTheme().setPreference('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('updates the browser chrome color for the effective theme', async () => {
    const { useTheme } = await import('./useTheme');
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

    expect(themeColor?.content).toBe('#e4eae5');

    useTheme().setPreference('light');
    expect(themeColor?.content).toBe('#e4eae5');

    useTheme().setPreference('dark');
    expect(themeColor?.content).toBe('#071307');

    useTheme().setPreference('system');
    media.matches = true;
    listeners.forEach((listener) => listener({ matches: true } as MediaQueryListEvent));
    expect(themeColor?.content).toBe('#071307');

    useTheme().setPalette('twilight');
    expect(themeColor?.content).toBe('#0c1021');
    expect(document.documentElement.dataset.palette).toBe('twilight');

    useTheme().setPreference('light');
    expect(themeColor?.content).toBe('#e4e6ee');
  });

  it('reacts to OS changes only in system mode', async () => {
    const { useTheme } = await import('./useTheme');
    const theme = useTheme();
    media.matches = true;
    listeners.forEach((listener) => listener({ matches: true } as MediaQueryListEvent));
    expect(theme.effectiveTheme.value).toBe('dark');
    theme.setPreference('light');
    media.matches = true;
    listeners.forEach((listener) => listener({ matches: true } as MediaQueryListEvent));
    expect(theme.effectiveTheme.value).toBe('light');
  });

  it('keeps working when storage writes throw', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    const { useTheme } = await import('./useTheme');
    expect(() => useTheme().setPreference('dark')).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('dark');
    setItem.mockRestore();
  });

  it('keeps working when obtaining storage throws', async () => {
    const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => { throw new Error('denied'); },
    });

    try {
      const { useTheme } = await import('./useTheme');
      expect(() => useTheme().setPreference('dark')).not.toThrow();
      expect(document.documentElement.dataset.theme).toBe('dark');
    } finally {
      if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('replaces the media listener when the module is reset', async () => {
    await import('./useTheme');
    vi.resetModules();
    await import('./useTheme');
    expect(listeners).toHaveLength(1);
  });

  it('falls back to light when matchMedia is absent', async () => {
    vi.unstubAllGlobals();
    vi.resetModules();

    const { useTheme } = await import('./useTheme');

    expect(useTheme().effectiveTheme.value).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('falls back to light when obtaining matchMedia throws', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => { throw new Error('media denied'); }));
    vi.resetModules();

    await expect(import('./useTheme')).resolves.toBeDefined();
    const { useTheme } = await import('./useTheme');
    expect(useTheme().effectiveTheme.value).toBe('light');
  });

  it('does not abort when media listener registration throws', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: true,
      addEventListener: () => { throw new Error('listener denied'); },
      removeEventListener: () => { throw new Error('listener denied'); },
    })));
    vi.resetModules();

    await expect(import('./useTheme')).resolves.toBeDefined();
    const { useTheme } = await import('./useTheme');
    expect(useTheme().effectiveTheme.value).toBe('dark');
  });

  it('does not abort when removing a stale media listener throws', async () => {
    const staleMedia = {
      matches: false,
      addEventListener: vi.fn((_name, listener) => listeners.add(listener)),
      removeEventListener: vi.fn(() => { throw new Error('listener denied'); }),
    };
    const freshMedia = {
      matches: true,
      addEventListener: vi.fn((_name, listener) => listeners.add(listener)),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('matchMedia', vi.fn()
      .mockReturnValueOnce(staleMedia)
      .mockReturnValueOnce(freshMedia));

    await import('./useTheme');
    vi.resetModules();

    await expect(import('./useTheme')).resolves.toBeDefined();
    const { useTheme } = await import('./useTheme');
    expect(useTheme().effectiveTheme.value).toBe('dark');
    expect(staleMedia.removeEventListener).toHaveBeenCalledOnce();
    expect(freshMedia.addEventListener).toHaveBeenCalledOnce();
  });

  it('persists palette and accent locally and syncs to server when authenticated', async () => {
    localStorage.setItem('token', 'jwt-123');
    const { useTheme } = await import('./useTheme');
    const theme = useTheme();

    theme.setPalette('graphite');
    theme.setAccent('lavender');

    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('graphite');
    expect(localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('lavender');
    expect(document.documentElement.dataset.palette).toBe('graphite');
    expect(document.documentElement.dataset.accent).toBe('lavender');
    expect(putPreferenceMock).toHaveBeenLastCalledWith('ui.theme', {
      palette: 'graphite',
      accent: 'lavender',
    });
  });

  it('hydrates palette and accent from server when authenticated and not yet modified locally', async () => {
    localStorage.setItem('token', 'jwt-hydrate');
    getPreferenceMock.mockResolvedValueOnce({ palette: 'hearth', accent: 'amber' });

    const { useTheme } = await import('./useTheme');
    const theme = useTheme();
    await theme.syncAppearanceFromServer();

    expect(theme.palette.value).toBe('hearth');
    expect(theme.accent.value).toBe('amber');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('hearth');
    expect(localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('amber');
    expect(document.documentElement.dataset.palette).toBe('hearth');
    expect(document.documentElement.dataset.accent).toBe('amber');
  });

  it('updates the visible startup when account or cross-tab preferences arrive', async () => {
    vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '1');
    localStorage.setItem('token', 'jwt-hydrate');
    getPreferenceMock.mockResolvedValueOnce({ palette: 'hearth', accent: 'amber' });
    const startup = document.createElement('div');
    startup.id = 'q-startup';
    document.body.appendChild(startup);
    try {
      const { useTheme } = await import('./useTheme');
      await useTheme().syncAppearanceFromServer();
      const style = document.documentElement.style;
      expect(style.getPropertyValue('--planet-motion')).toContain('/planet/hearth/q-orbit-motion.webp');
      expect(style.getPropertyValue('--planet-still')).toContain('/planet/hearth/q-orbit.webp');
      window.dispatchEvent(new StorageEvent('storage', { key: PALETTE_STORAGE_KEY, newValue: 'twilight' }));
      expect(style.getPropertyValue('--planet-motion')).toContain('/planet/twilight/q-orbit-motion.webp');
      expect(style.getPropertyValue('--planet-still')).toContain('/planet/twilight/q-orbit.webp');
    } finally {
      startup.remove();
      document.documentElement.style.removeProperty('--planet-motion');
      document.documentElement.style.removeProperty('--planet-still');
    }
  });

  it('does not overwrite local palette choice if user changed it while server sync was in flight', async () => {
    localStorage.setItem('token', 'jwt-race');
    let resolveRemote!: (value: { palette: string; accent: string }) => void;
    getPreferenceMock.mockImplementationOnce(
      () => new Promise((resolve) => { resolveRemote = resolve; }),
    );

    const { useTheme } = await import('./useTheme');
    const theme = useTheme();
    theme.setPalette('twilight');

    resolveRemote({ palette: 'hearth', accent: 'coral' });
    await Promise.resolve();
    await Promise.resolve();

    expect(theme.palette.value).toBe('twilight');
    expect(document.documentElement.dataset.palette).toBe('twilight');
  });

  it('persists pre-login palette choice on first login when server has no saved theme yet', async () => {
    const { useTheme } = await import('./useTheme');
    const { setToken } = await import('../api/client');
    const theme = useTheme();

    theme.setPalette('twilight');
    expect(putPreferenceMock).not.toHaveBeenCalled();

    setToken('jwt-new-user');
    getPreferenceMock.mockResolvedValueOnce(null);
    await theme.syncAppearanceFromServer();

    expect(theme.palette.value).toBe('twilight');
    expect(putPreferenceMock).toHaveBeenCalledWith('ui.theme', {
      palette: 'twilight',
      accent: 'sapphire',
    });
  });

  it('hydrates existing account theme on login even after a pre-login selection', async () => {
    const { useTheme } = await import('./useTheme');
    const { setToken } = await import('../api/client');
    const theme = useTheme();

    theme.setPalette('twilight');
    setToken('jwt-returning-user');
    getPreferenceMock.mockResolvedValueOnce({ palette: 'hearth', accent: 'amber' });
    await theme.syncAppearanceFromServer();

    expect(theme.palette.value).toBe('hearth');
    expect(theme.accent.value).toBe('amber');
    expect(putPreferenceMock).not.toHaveBeenCalled();
  });

  it('hydrates the next user theme after SPA logout and login without page reload', async () => {
    const { useTheme } = await import('./useTheme');
    const { clearToken, setToken } = await import('../api/client');
    const theme = useTheme();

    setToken('jwt-user-a');
    theme.setPalette('twilight');
    expect(putPreferenceMock).toHaveBeenCalledTimes(1);

    clearToken();
    setToken('jwt-user-b');
    getPreferenceMock.mockResolvedValueOnce({ palette: 'graphite', accent: 'coral' });
    await theme.syncAppearanceFromServer();

    expect(theme.palette.value).toBe('graphite');
    expect(theme.accent.value).toBe('coral');
    expect(document.documentElement.dataset.palette).toBe('graphite');
    expect(document.documentElement.dataset.accent).toBe('coral');
  });

  it('ignores stale in-flight sync from a previous token after account switch', async () => {
    const { setToken, clearToken } = await import('../api/client');
    setToken('jwt-user-a');

    let resolveUserA!: (value: { palette: string; accent: string }) => void;
    getPreferenceMock
      .mockImplementationOnce(() => new Promise((resolve) => { resolveUserA = resolve; }))
      .mockResolvedValueOnce({ palette: 'hearth', accent: 'amber' });

    const { useTheme } = await import('./useTheme');
    const theme = useTheme();

    clearToken();
    setToken('jwt-user-b');
    await theme.syncAppearanceFromServer();

    resolveUserA({ palette: 'twilight', accent: 'teal' });
    await Promise.resolve();
    await Promise.resolve();

    expect(theme.palette.value).toBe('hearth');
    expect(theme.accent.value).toBe('amber');
  });

  it('syncs theme, palette, and accent across tabs via storage events without PUT', async () => {
    const { setToken } = await import('../api/client');
    setToken('jwt-tab');
    const { useTheme } = await import('./useTheme');
    const theme = useTheme();
    putPreferenceMock.mockClear();

    window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: 'dark' }));
    window.dispatchEvent(new StorageEvent('storage', { key: PALETTE_STORAGE_KEY, newValue: 'graphite' }));
    window.dispatchEvent(new StorageEvent('storage', { key: ACCENT_STORAGE_KEY, newValue: 'teal' }));

    expect(theme.effectiveTheme.value).toBe('dark');
    expect(theme.palette.value).toBe('graphite');
    expect(theme.accent.value).toBe('teal');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.palette).toBe('graphite');
    expect(document.documentElement.dataset.accent).toBe('teal');
    expect(putPreferenceMock).not.toHaveBeenCalled();
  });

  it('keeps emerald/sapphire defaults and skips server ui.theme sync when experimental flag is off', async () => {
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '');
    localStorage.setItem('token', 'jwt-flag-off');
    localStorage.setItem(PALETTE_STORAGE_KEY, 'twilight');
    localStorage.setItem(ACCENT_STORAGE_KEY, 'coral');

    const { useTheme } = await import('./useTheme');
    const theme = useTheme();
    theme.setPalette('hearth');
    theme.setAccent('amber');
    await theme.syncAppearanceFromServer();

    expect(theme.palette.value).toBe('emerald');
    expect(theme.accent.value).toBe('sapphire');
    expect(document.documentElement.dataset.palette).toBe('emerald');
    expect(document.documentElement.dataset.accent).toBe('sapphire');
    expect(getPreferenceMock).not.toHaveBeenCalled();
    expect(putPreferenceMock).not.toHaveBeenCalled();
  });
});
