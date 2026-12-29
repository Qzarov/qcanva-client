// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prefMocks = vi.hoisted(() => ({
  getPreference: vi.fn(),
  putPreference: vi.fn(),
  photosPutPreference: vi.fn(),
  photosGetPreference: vi.fn(),
}));

vi.mock('../api/preferences', () => ({
  getPreference: prefMocks.getPreference,
  putPreference: prefMocks.putPreference,
}));

vi.mock('../api/photos', async (orig) => {
  const actual = await orig<typeof import('../api/photos')>();
  return {
    ...actual,
    photosApi: {
      ...actual.photosApi,
      getPreference: prefMocks.photosGetPreference,
      putPreference: prefMocks.photosPutPreference,
    },
  };
});

import { clearToken, setToken } from '../api/client';
import { usePhotosView, PHOTOS_VIEW_STORAGE_KEY } from '../components/photos/usePhotosView';
import { PREF_KEYS, resetExplorerLayoutPrefs, useExplorerLayoutPrefs } from '../composables/useExplorerLayoutPrefs';
import { useTheme } from '../composables/useTheme';
import { ACCENT_STORAGE_KEY, PALETTE_STORAGE_KEY } from '../theme/palettes';
import { THEME_STORAGE_KEY } from '../theme/theme';
import {
  __resetFirstRunOnboardingForTests,
  applyStylePreset,
  checkFirstRunOnboarding,
  completeFirstRunOnboarding,
  DESKTOP_OFFER_COOLDOWN_MS,
  isBlockingDesktopOffer,
  ONBOARDING_CHECK_TIMEOUT_MS,
  ONBOARDING_LOCAL_KEY_PREFIX,
  ONBOARDING_PREF_KEY,
  ONBOARDING_VERSION,
  openFirstRunOnboarding,
  registerOnboardingHost,
  setOnboardingStep,
  skipFirstRunOnboarding,
  unregisterOnboardingHost,
  useFirstRunOnboarding,
} from './useFirstRunOnboarding';

function signIn(id = 'user-new', mode = 'user', emitEvent = false) {
  localStorage.setItem('accessMode', mode);
  localStorage.setItem('currentUser', JSON.stringify({ id, email: `${id}@qspace.local`, name: 'Test', accessMode: mode }));
  if (emitEvent) {
    setToken(`tok-${id}`);
  } else {
    localStorage.setItem('token', `tok-${id}`);
  }
}

function resetAppPrefs() {
  resetExplorerLayoutPrefs(true);
  const theme = useTheme();
  theme.setPreference('dark', { persist: false });
  theme.setPalette('emerald', { persist: false });
  theme.setAccent('sapphire', { persist: false });
  usePhotosView().setPeriod('month', { persist: false });

  localStorage.clear();
  prefMocks.getPreference.mockReset();
  prefMocks.putPreference.mockReset();
  prefMocks.putPreference.mockResolvedValue(undefined);
  prefMocks.photosGetPreference.mockReset();
  prefMocks.photosGetPreference.mockResolvedValue(null);
  prefMocks.photosPutPreference.mockReset();
  prefMocks.photosPutPreference.mockResolvedValue(undefined);
}

describe('useFirstRunOnboarding', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.unstubAllEnvs();
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1');
    __resetFirstRunOnboardingForTests();
    resetAppPrefs();
    signIn();
  });

  afterEach(() => {
    __resetFirstRunOnboardingForTests();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('auto-opens once for a truly new account in neutral graphite + sapphire without premature persistence', async () => {
    prefMocks.getPreference.mockResolvedValue(null);
    const ob = useFirstRunOnboarding();
    const theme = useTheme();
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    await checkFirstRunOnboarding({ name: 'home', path: '/home' }, false);
    vi.advanceTimersByTime(1000);

    expect(ob.open.value).toBe(true);
    expect(ob.step.value).toBe(1);
    expect(ob.activePresetId.value).toBe('classic');
    expect(theme.palette.value).toBe('graphite');
    expect(theme.accent.value).toBe('sapphire');
    expect(theme.preference.value).toBe('dark');
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(prefMocks.putPreference).not.toHaveBeenCalled();
    expect(prefMocks.photosPutPreference).not.toHaveBeenCalled();
  });

  it('keeps Step 1 style preview, Step 2 theme preview, and Skip 100% free of premature localStorage or hub writes', () => {
    const theme = useTheme();
    const layout = useExplorerLayoutPrefs();
    const photos = usePhotosView();
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    openFirstRunOnboarding(false);
    applyStylePreset('engineer');
    applyStylePreset('photo');
    applyStylePreset('focus');
    applyStylePreset('engineer');

    setOnboardingStep(2);
    theme.setPreference('light', { persist: false });
    theme.setPalette('twilight', { persist: false });
    theme.setAccent('lavender', { persist: false });

    // Advance well past PHOTOS_VIEW_SAVE_DELAY_MS (500ms)
    vi.advanceTimersByTime(1000);

    expect(setItemSpy).not.toHaveBeenCalled();
    expect(prefMocks.putPreference).not.toHaveBeenCalled();
    expect(prefMocks.photosPutPreference).not.toHaveBeenCalled();

    skipFirstRunOnboarding();
    vi.advanceTimersByTime(1000);

    // Rolled back in memory cleanly
    expect(theme.preference.value).toBe('dark');
    expect(theme.palette.value).toBe('emerald');
    expect(theme.accent.value).toBe('sapphire');
    expect(layout.viewMode.value).toBe('grid');
    expect(layout.spacesLayout.value).toBe('feed');
    expect(layout.showFilesInTree.value).toBe(false);
    expect(photos.state.value.period).toBe('month');

    // ONLY onboarding skipped marker was written (zero layout/theme/photos pollution)
    expect(setItemSpy.mock.calls.map(([k]) => k)).toEqual([ONBOARDING_LOCAL_KEY_PREFIX + 'user-new']);
    expect(localStorage.getItem(PREF_KEYS.viewMode)).toBeNull();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(PHOTOS_VIEW_STORAGE_KEY)).toBeNull();
    expect(prefMocks.putPreference).toHaveBeenCalledTimes(1);
    expect(prefMocks.putPreference).toHaveBeenCalledWith(
      ONBOARDING_PREF_KEY,
      expect.objectContaining({ version: ONBOARDING_VERSION, status: 'skipped' }),
    );
    expect(prefMocks.photosPutPreference).not.toHaveBeenCalled();
  });

  it('commits pre-selected default mobile-cards preset on finish even without re-clicking the card', () => {
    const layout = useExplorerLayoutPrefs();
    const ob = useFirstRunOnboarding();

    openFirstRunOnboarding(true);
    expect(ob.activePresetId.value).toBe('mobile-cards');
    expect(layout.galleryAspectMode.value).toBe('ratio');
    expect(layout.photoTileH.value).toBe(180);
    expect(localStorage.getItem(PREF_KEYS.galleryAspectMode)).toBeNull();

    setOnboardingStep(2);
    completeFirstRunOnboarding();

    expect(localStorage.getItem(PREF_KEYS.galleryAspectMode)).toBe('ratio');
    expect(localStorage.getItem(PREF_KEYS.photoTileH)).toBe('180');
    expect(localStorage.getItem(PREF_KEYS.mobileTileCols)).toBe('2');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('graphite');
    expect(localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('sapphire');
    expect(prefMocks.putPreference).toHaveBeenCalledWith(
      ONBOARDING_PREF_KEY,
      expect.objectContaining({ version: ONBOARDING_VERSION, status: 'completed' }),
    );
  });

  it('rolls back temporary graphite/preview state synchronously on clearToken (logout) while open', () => {
    const theme = useTheme();
    const layout = useExplorerLayoutPrefs();
    const ob = useFirstRunOnboarding();
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    openFirstRunOnboarding(false);
    applyStylePreset('engineer');
    theme.setPreference('light', { persist: false });
    expect(theme.palette.value).toBe('graphite');
    expect(document.documentElement.dataset.palette).toBe('graphite');
    expect(layout.viewMode.value).toBe('table');

    clearToken();

    expect(ob.open.value).toBe(false);
    expect(theme.palette.value).toBe('emerald');
    expect(theme.accent.value).toBe('sapphire');
    expect(theme.preference.value).toBe('dark');
    expect(document.documentElement.dataset.palette).toBe('emerald');
    expect(layout.viewMode.value).toBe('grid');
    expect(ob.blockingDesktopOffer.value).toBe(false);
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it('does not open on quiet routes or for unauthenticated / non-user access modes', async () => {
    prefMocks.getPreference.mockResolvedValue(null);
    const ob = useFirstRunOnboarding();

    await checkFirstRunOnboarding({ name: 'login', path: '/login' }, false);
    await checkFirstRunOnboarding({ name: 'shared-link', path: '/s/abc' }, false);
    expect(ob.open.value).toBe(false);
    expect(prefMocks.getPreference).not.toHaveBeenCalled();

    signIn('u-guest', 'guest');
    await checkFirstRunOnboarding({ name: 'home', path: '/home' }, false);
    expect(ob.open.value).toBe(false);
    expect(prefMocks.getPreference).not.toHaveBeenCalled();
  });

  it('skips network and does not open when local onboarding marker or saved local prefs already exist', async () => {
    const ob = useFirstRunOnboarding();

    localStorage.setItem(ONBOARDING_LOCAL_KEY_PREFIX + 'user-new', 'completed');
    await checkFirstRunOnboarding({ name: 'home', path: '/home' }, false);
    expect(ob.open.value).toBe(false);
    expect(prefMocks.getPreference).not.toHaveBeenCalled();

    __resetFirstRunOnboardingForTests();
    localStorage.clear();
    signIn('user-local-prefs');
    localStorage.setItem(PREF_KEYS.viewMode, 'table');
    await checkFirstRunOnboarding({ name: 'home', path: '/home' }, false);
    expect(ob.open.value).toBe(false);
    expect(prefMocks.getPreference).not.toHaveBeenCalled();
    expect(localStorage.getItem(ONBOARDING_LOCAL_KEY_PREFIX + 'user-local-prefs')).toBe('completed');

    __resetFirstRunOnboardingForTests();
    localStorage.clear();
    signIn('user-photos-local');
    localStorage.setItem(PHOTOS_VIEW_STORAGE_KEY, JSON.stringify({ period: 'day' }));
    await checkFirstRunOnboarding({ name: 'home', path: '/home' }, false);
    expect(ob.open.value).toBe(false);
    expect(prefMocks.getPreference).not.toHaveBeenCalled();
  });

  it.each([
    ['ui.onboarding', { version: 1, status: 'skipped', updatedAt: '2026-12-30T00:00:00Z' }, 'skipped'],
    ['ui.theme', { palette: 'twilight', accent: 'sapphire' }, 'completed'],
    ['photos.view', { period: 'day' }, 'completed'],
  ])('does not re-show for an existing server account with saved %s preference', async (existingKey, payload, expectedLocal) => {
    prefMocks.getPreference.mockImplementation(async (key: string) => (key === existingKey ? payload : null));
    const ob = useFirstRunOnboarding();

    await checkFirstRunOnboarding({ name: 'home', path: '/home' }, false);

    expect(ob.open.value).toBe(false);
    expect(localStorage.getItem(ONBOARDING_LOCAL_KEY_PREFIX + 'user-new')).toBe(expectedLocal);
  });

  it('fails closed gracefully on network error or check timeout without hanging blockingDesktopOffer', async () => {
    prefMocks.getPreference.mockRejectedValue(new Error('network offline'));
    const ob = useFirstRunOnboarding();

    await checkFirstRunOnboarding({ name: 'home', path: '/home' }, false);
    expect(ob.open.value).toBe(false);
    expect(ob.checking.value).toBe(false);
    expect(ob.blockingDesktopOffer.value).toBe(false);
    expect(localStorage.getItem(ONBOARDING_LOCAL_KEY_PREFIX + 'user-new')).toBeNull();

    // Hung network times out cleanly after ONBOARDING_CHECK_TIMEOUT_MS
    __resetFirstRunOnboardingForTests();
    registerOnboardingHost();
    prefMocks.getPreference.mockImplementation(() => new Promise(() => {}));
    const route = { name: 'home', path: '/home' };

    const pending = checkFirstRunOnboarding(route, false);
    expect(ob.checking.value).toBe(true);
    expect(isBlockingDesktopOffer(route)).toBe(true);

    vi.advanceTimersByTime(ONBOARDING_CHECK_TIMEOUT_MS);
    await pending;

    expect(ob.open.value).toBe(false);
    expect(ob.checking.value).toBe(false);
    expect(isBlockingDesktopOffer(route)).toBe(false);
    expect(localStorage.getItem(ONBOARDING_LOCAL_KEY_PREFIX + 'user-new')).toBeNull();
    unregisterOnboardingHost();
  });

  it('synchronously blocks DesktopShellHost before check starts when FirstRunOnboardingHost is mounted (4A)', async () => {
    const route = { name: 'home', path: '/home' };
    registerOnboardingHost();

    // Immediately after registration -> /home, BEFORE checkFirstRunOnboarding is invoked
    expect(isBlockingDesktopOffer(route)).toBe(true);

    // Existing account resolves -> synchronous gate clears immediately
    prefMocks.getPreference.mockImplementation(async (key: string) => (key === 'ui.theme' ? { palette: 'emerald' } : null));
    await checkFirstRunOnboarding(route, false);
    expect(isBlockingDesktopOffer(route)).toBe(false);
    unregisterOnboardingHost();
  });

  it('isolates in-flight checks and open drafts across account switches (clearToken and direct setToken)', async () => {
    const ob = useFirstRunOnboarding();
    const theme = useTheme();
    const route = { name: 'home', path: '/home' };

    // Account A starts check, then logs out and Account B starts check
    const resolversA: Array<(val: null) => void> = [];
    const resolversB: Array<(val: null) => void> = [];
    let activeResolvers = resolversA;
    prefMocks.getPreference.mockImplementation(
      () => new Promise<null>((resolve) => { activeResolvers.push(resolve); }),
    );

    const checkA = checkFirstRunOnboarding(route, false);
    expect(ob.checking.value).toBe(true);

    clearToken();
    activeResolvers = resolversB;
    signIn('user-b', 'user', true);
    const checkB = checkFirstRunOnboarding(route, false);
    expect(ob.checking.value).toBe(true);

    // Stale Account A settles while Account B is still in flight -> must NOT clear checking or open A
    resolversA.forEach((r) => r(null));
    await checkA;
    expect(ob.checking.value).toBe(true);
    expect(ob.open.value).toBe(false);

    // Account B settles -> opens cleanly for B
    resolversB.forEach((r) => r(null));
    await checkB;
    expect(ob.checking.value).toBe(false);
    expect(ob.open.value).toBe(true);
    expect(theme.palette.value).toBe('graphite');

    // Direct account switch to C via setToken() without clearToken() rolls back B's draft and closes B's modal
    prefMocks.getPreference.mockResolvedValue(null);
    signIn('user-c', 'user', true);
    expect(ob.open.value).toBe(false);
    expect(theme.palette.value).toBe('emerald');

    await checkFirstRunOnboarding(route, false);
    expect(ob.open.value).toBe(true);
    expect(theme.palette.value).toBe('graphite');
  });

  it('applies desktop and mobile style presets to real layout/photos composables while holding neutral graphite steady', () => {
    const theme = useTheme();
    const layout = useExplorerLayoutPrefs();
    const photos = usePhotosView();

    theme.setAccent('lavender', { persist: false });
    openFirstRunOnboarding(false);
    expect(theme.palette.value).toBe('graphite');
    expect(theme.accent.value).toBe('sapphire');

    applyStylePreset('engineer');
    expect(layout.viewMode.value).toBe('table');
    expect(layout.spacesLayout.value).toBe('tree');
    expect(layout.showFilesInTree.value).toBe(true);
    expect(layout.sidebarCollapsed.value).toBe(false);
    expect(layout.sidebarWidth.value).toBe(288);
    expect(layout.desktopTileCols.value).toBe(5);
    expect(theme.palette.value).toBe('graphite');
    expect(theme.accent.value).toBe('sapphire');

    applyStylePreset('photo');
    expect(layout.viewMode.value).toBe('grid');
    expect(layout.galleryAspectMode.value).toBe('ratio');
    expect(layout.photoTileH.value).toBe(192);
    expect(photos.state.value.period).toBe('day');
    expect(theme.palette.value).toBe('graphite');

    applyStylePreset('focus');
    expect(layout.sidebarCollapsed.value).toBe(true);
    expect(layout.desktopTileCols.value).toBe(3);
    expect(layout.spacesLayout.value).toBe('tree');
    expect(theme.palette.value).toBe('graphite');

    // Mobile presets update mobile columns & list/grid without touching desktop sidebar state
    applyStylePreset('mobile-compact');
    expect(layout.viewMode.value).toBe('grid');
    expect(layout.mobileTileCols.value).toBe(3);
    expect(layout.spacesLayout.value).toBe('tree');
    expect(layout.galleryAspectMode.value).toBe('square');
    expect(layout.sidebarCollapsed.value).toBe(true);

    applyStylePreset('mobile-list');
    expect(layout.viewMode.value).toBe('table');
    expect(layout.mobileTileCols.value).toBe(2);
    expect(theme.palette.value).toBe('graphite');
    expect(theme.accent.value).toBe('sapphire');
  });

  it('persists Step 2 theme choices and ui.onboarding on complete, and honors 4A cooldown', () => {
    const ob = useFirstRunOnboarding();
    const theme = useTheme();

    openFirstRunOnboarding(false);
    expect(ob.blockingDesktopOffer.value).toBe(true);

    applyStylePreset('engineer');
    setOnboardingStep(2);
    expect(ob.step.value).toBe(2);
    expect(ob.stepDirection.value).toBe('next');

    theme.setPreference('light', { persist: false });
    theme.setPalette('graphite', { persist: false });
    theme.setAccent('lavender', { persist: false });
    completeFirstRunOnboarding();

    expect(ob.open.value).toBe(false);
    expect(localStorage.getItem(ONBOARDING_LOCAL_KEY_PREFIX + 'user-new')).toBe('completed');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('graphite');
    expect(localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('lavender');
    expect(prefMocks.putPreference).toHaveBeenCalledWith(
      ONBOARDING_PREF_KEY,
      expect.objectContaining({ version: ONBOARDING_VERSION, status: 'completed' }),
    );
    expect(prefMocks.putPreference).toHaveBeenCalledWith('ui.theme', {
      palette: 'graphite',
      accent: 'lavender',
    });

    // 4A cooldown keeps desktop connect offer waiting cleanly after wizard closes
    expect(ob.blockingDesktopOffer.value).toBe(true);
    vi.advanceTimersByTime(DESKTOP_OFFER_COOLDOWN_MS - 1);
    expect(ob.blockingDesktopOffer.value).toBe(true);
    vi.advanceTimersByTime(1);
    expect(ob.blockingDesktopOffer.value).toBe(false);
  });
});
