// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
    vi.resetModules();
    vi.clearAllMocks();
    getPreferenceMock.mockResolvedValue(null);
    putPreferenceMock.mockResolvedValue(undefined);
    localStorage.clear();
    document.head.innerHTML = '<meta name="theme-color" content="#071307">';
    media.matches = false;
    listeners.clear();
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
});
