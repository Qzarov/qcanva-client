import { computed, readonly, ref } from 'vue';
import {
  getAccessMode,
  getCurrentUser,
  isAuthenticated,
  isPasswordAccess,
  onAuthChanged,
  onAuthCleared,
} from '../api/client';
import { getPreference, putPreference } from '../api/preferences';
import type { FeedPeriod } from '../api/photos';
import { usePhotosView, PHOTOS_VIEW_STORAGE_KEY } from '../components/photos/usePhotosView';
import {
  PREF_KEYS,
  useExplorerLayoutPrefs,
  type ExplorerViewMode,
  type GalleryAspectMode,
  type SpacesLayoutMode,
} from '../composables/useExplorerLayoutPrefs';
import { useTheme } from '../composables/useTheme';
import { isQuietPage } from '../desktop/connectOffer';
import { isMultiThemesEnabled } from '../theme/flag';
import {
  ACCENT_STORAGE_KEY,
  DEFAULT_ACCENT,
  PALETTE_STORAGE_KEY,
  type GraphiteAccent,
  type ThemePalette,
} from '../theme/palettes';
import type { ThemePreference } from '../theme/theme';
import {
  findOnboardingPreset,
  type OnboardingPresetId,
  type OnboardingStylePreset,
} from './presets';

export const ONBOARDING_PREF_KEY = 'ui.onboarding';
export const ONBOARDING_LOCAL_KEY_PREFIX = 'qspace:onboarding:v1:';
export const ONBOARDING_VERSION = 1;
export const DESKTOP_OFFER_COOLDOWN_MS = 350;
export const ONBOARDING_CHECK_TIMEOUT_MS = 6000;

const EXISTING_LOCAL_PREF_KEYS = [
  PREF_KEYS.viewMode,
  PREF_KEYS.albumView,
  PREF_KEYS.spacesLayout,
  PREF_KEYS.sidebarCollapsed,
  PREF_KEYS.showFilesInTree,
  PREF_KEYS.galleryAspectMode,
  PREF_KEYS.photoTileH,
  PREF_KEYS.mobileTileCols,
  PREF_KEYS.desktopTileCols,
  PALETTE_STORAGE_KEY,
  ACCENT_STORAGE_KEY,
  PHOTOS_VIEW_STORAGE_KEY,
] as const;

export interface OnboardingPrefRecord {
  version: number;
  status: 'completed' | 'skipped';
  updatedAt: string;
}

interface PrefsSnapshot {
  themePref: ThemePreference;
  palette: ThemePalette;
  accent: GraphiteAccent;
  viewMode: ExplorerViewMode;
  spacesLayout: SpacesLayoutMode;
  showFilesInTree: boolean;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  desktopTileCols: number | null;
  mobileTileCols: number;
  galleryAspectMode: GalleryAspectMode;
  photoTileH: number;
  photoPeriod: FeedPeriod;
}

interface InFlightCheck {
  id: string;
  promise: Promise<void>;
  cancelTimeout: () => void;
}

const open = ref(false);
const checking = ref(false);
const cooldownActive = ref(false);
const step = ref<1 | 2>(1);
const stepDirection = ref<'next' | 'prev'>('next');
const activePresetId = ref<OnboardingPresetId>('classic');
const hostMountedCount = ref(0);
const checkedAccountId = ref<string | null>(null);
const openAccountId = ref<string | null>(null);
const authRevision = ref(0);

let inFlight: InFlightCheck | null = null;
let snapshot: PrefsSnapshot | null = null;
let cooldownTimer: ReturnType<typeof setTimeout> | null = null;

function accountId(): string | null {
  const id = getCurrentUser()?.id ?? null;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function readLocalDone(id: string): boolean {
  try {
    return localStorage.getItem(ONBOARDING_LOCAL_KEY_PREFIX + id) !== null;
  } catch {
    return true;
  }
}

function hasExistingLocalPrefs(): boolean {
  try {
    return EXISTING_LOCAL_PREF_KEYS.some((key) => localStorage.getItem(key) !== null);
  } catch {
    return true;
  }
}

function writeLocalDone(id: string, status: 'completed' | 'skipped'): void {
  try {
    localStorage.setItem(ONBOARDING_LOCAL_KEY_PREFIX + id, status);
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

function clearCooldown(): void {
  if (cooldownTimer !== null) {
    clearTimeout(cooldownTimer);
    cooldownTimer = null;
  }
  cooldownActive.value = false;
}

function startDesktopOfferCooldown(): void {
  clearCooldown();
  cooldownActive.value = true;
  cooldownTimer = setTimeout(() => {
    cooldownTimer = null;
    cooldownActive.value = false;
  }, DESKTOP_OFFER_COOLDOWN_MS);
}

function captureSnapshot(): PrefsSnapshot {
  const theme = useTheme();
  const layout = useExplorerLayoutPrefs();
  const photos = usePhotosView();
  return {
    themePref: theme.preference.value,
    palette: theme.palette.value,
    accent: theme.accent.value,
    viewMode: layout.viewMode.value,
    spacesLayout: layout.spacesLayout.value,
    showFilesInTree: layout.showFilesInTree.value,
    sidebarCollapsed: layout.sidebarCollapsed.value,
    sidebarWidth: layout.sidebarWidth.value,
    desktopTileCols: layout.desktopTileCols.value,
    mobileTileCols: layout.mobileTileCols.value,
    galleryAspectMode: layout.galleryAspectMode.value,
    photoTileH: layout.photoTileH.value,
    photoPeriod: photos.state.value.period,
  };
}

/**
 * Restores the pre-wizard snapshot strictly in memory (zero localStorage / server writes).
 */
function restoreSnapshotInMemory(snap: PrefsSnapshot): void {
  const theme = useTheme();
  const layout = useExplorerLayoutPrefs();
  const photos = usePhotosView();
  const mem = { persist: false } as const;

  theme.setPreference(snap.themePref, mem);
  if (isMultiThemesEnabled()) {
    theme.setPalette(snap.palette, mem);
    theme.setAccent(snap.accent, mem);
  }
  layout.setViewMode(snap.viewMode, mem);
  layout.setSpacesLayout(snap.spacesLayout, mem);
  layout.setShowFilesInTree(snap.showFilesInTree, mem);
  layout.setSidebarWidth(snap.sidebarWidth, mem);
  layout.setSidebarCollapsed(snap.sidebarCollapsed, mem);
  layout.setDesktopTileCols(snap.desktopTileCols, mem);
  layout.setMobileTileCols(snap.mobileTileCols, mem);
  layout.setGalleryAspectMode(snap.galleryAspectMode, mem);
  layout.setPhotoTileH(snap.photoTileH, mem);
  photos.setPeriod(snap.photoPeriod, mem);
}

function applyPresetPrefs(preset: OnboardingStylePreset, persist: boolean): void {
  const layout = useExplorerLayoutPrefs();
  const photos = usePhotosView();
  const p = preset.prefs;
  const opts = { persist };

  layout.setViewMode(p.viewMode, opts);
  layout.setSpacesLayout(p.spacesLayout, opts);
  if (p.showFilesInTree !== undefined) layout.setShowFilesInTree(p.showFilesInTree, opts);
  if (p.sidebarWidth !== undefined) layout.setSidebarWidth(p.sidebarWidth, opts);
  if (p.sidebarCollapsed !== undefined) layout.setSidebarCollapsed(p.sidebarCollapsed, opts);
  if (p.desktopTileCols !== undefined) layout.setDesktopTileCols(p.desktopTileCols, opts);
  if (p.mobileTileCols !== undefined) layout.setMobileTileCols(p.mobileTileCols, opts);
  layout.setGalleryAspectMode(p.galleryAspectMode, opts);
  layout.setPhotoTileH(p.photoTileH, opts);
  photos.setPeriod(p.photoPeriod, opts);
}

function discardDraftAndClose(): void {
  const prev = snapshot;
  open.value = false;
  openAccountId.value = null;
  snapshot = null;
  if (prev) {
    restoreSnapshotInMemory(prev);
  }
}

/**
 * Previews a style preset strictly in memory using standard Q Space layout/view controls.
 * Never alters theme polarity or palette and never writes to localStorage or the hub until finish.
 */
export function applyStylePreset(id: OnboardingPresetId): void {
  const preset = findOnboardingPreset(id);
  if (!preset) return;
  activePresetId.value = preset.id;
  applyPresetPrefs(preset, false);
}

export function openFirstRunOnboarding(isMobileViewport: boolean): void {
  clearCooldown();
  if (snapshot) {
    restoreSnapshotInMemory(snapshot);
  }
  snapshot = captureSnapshot();
  openAccountId.value = accountId();
  step.value = 1;
  stepDirection.value = 'next';
  const initialId: OnboardingPresetId = isMobileViewport ? 'mobile-cards' : 'classic';
  activePresetId.value = initialId;

  // Step 1 always begins in calm neutral Graphite + Sapphire without changing Dark/Light polarity
  // and without writing to localStorage or the server until the user finishes.
  const theme = useTheme();
  if (isMultiThemesEnabled()) {
    theme.setPalette('graphite', { persist: false });
    theme.setAccent(DEFAULT_ACCENT, { persist: false });
  }
  const initialPreset = findOnboardingPreset(initialId);
  if (initialPreset) {
    applyPresetPrefs(initialPreset, false);
  }
  open.value = true;
}

export function setOnboardingStep(next: 1 | 2): void {
  if (next === step.value) return;
  stepDirection.value = next > step.value ? 'next' : 'prev';
  step.value = next;
}

function persistOnboardingRecord(status: 'completed' | 'skipped'): void {
  const id = accountId();
  if (id) writeLocalDone(id, status);
  const payload: OnboardingPrefRecord = {
    version: ONBOARDING_VERSION,
    status,
    updatedAt: new Date().toISOString(),
  };
  void putPreference(ONBOARDING_PREF_KEY, payload).catch(() => {
    // Best-effort cross-device persistence; local flag already prevents re-nagging.
  });
}

export function completeFirstRunOnboarding(): void {
  if (!open.value) return;
  const activePreset = findOnboardingPreset(activePresetId.value);
  if (activePreset) {
    applyPresetPrefs(activePreset, true);
  }

  const theme = useTheme();
  theme.setPreference(theme.preference.value, { persist: true });
  if (isMultiThemesEnabled()) {
    theme.setPalette(theme.palette.value, { persist: true });
    theme.setAccent(theme.accent.value, { persist: true });
  }

  open.value = false;
  openAccountId.value = null;
  snapshot = null;
  persistOnboardingRecord('completed');
  startDesktopOfferCooldown();
}

export function skipFirstRunOnboarding(): void {
  if (!open.value) return;
  discardDraftAndClose();
  persistOnboardingRecord('skipped');
  startDesktopOfferCooldown();
}

export function registerOnboardingHost(): void {
  hostMountedCount.value += 1;
}

export function unregisterOnboardingHost(): void {
  hostMountedCount.value = Math.max(0, hostMountedCount.value - 1);
}

export async function checkFirstRunOnboarding(
  route: { name?: unknown; path?: string } | null | undefined,
  isMobileViewport: boolean,
): Promise<void> {
  if (!isAuthenticated() || getAccessMode() !== 'user' || isPasswordAccess()) return;
  if (isQuietPage(route)) return;
  const id = accountId();
  if (!id) return;

  // Handle direct account switch via setToken() without clearToken(): roll back & close previous account's draft.
  if (open.value && openAccountId.value && openAccountId.value !== id) {
    discardDraftAndClose();
  }

  if (readLocalDone(id)) {
    checkedAccountId.value = id;
    return;
  }
  if (hasExistingLocalPrefs()) {
    writeLocalDone(id, 'completed');
    checkedAccountId.value = id;
    return;
  }
  if ((open.value && openAccountId.value === id) || checkedAccountId.value === id) return;
  if (inFlight && inFlight.id === id) return inFlight.promise;

  // Cancel any stale check belonging to a different account before starting this one.
  if (inFlight && inFlight.id !== id) {
    inFlight.cancelTimeout();
    inFlight = null;
  }

  checking.value = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancelTimeout = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  let entry: InFlightCheck | null = null;
  const task = (async () => {
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('onboarding-check-timeout')), ONBOARDING_CHECK_TIMEOUT_MS);
      });
      const [onboardingPref, existingTheme, existingPhotos] = await Promise.race([
        Promise.all([
          getPreference<OnboardingPrefRecord>(ONBOARDING_PREF_KEY),
          getPreference<unknown>('ui.theme'),
          getPreference<unknown>('photos.view'),
        ]),
        timeoutPromise,
      ]);

      if (inFlight !== entry || accountId() !== id) return;
      checkedAccountId.value = id;

      // 3A: auto-show only for truly new accounts (no ui.onboarding and no existing saved ui.theme/photos.view).
      if (onboardingPref && typeof onboardingPref === 'object') {
        writeLocalDone(id, onboardingPref.status === 'skipped' ? 'skipped' : 'completed');
        return;
      }
      if (existingTheme != null || existingPhotos != null) {
        writeLocalDone(id, 'completed');
        return;
      }

      if (!isQuietPage(route)) {
        openFirstRunOnboarding(isMobileViewport);
      }
    } catch {
      // Fail closed on network error or timeout without writing local done flag.
      if (inFlight === entry && accountId() === id) {
        checkedAccountId.value = id;
      }
    } finally {
      cancelTimeout();
      if (inFlight === entry) {
        inFlight = null;
        checking.value = false;
      }
    }
  })();

  entry = { id, promise: task, cancelTimeout };
  inFlight = entry;
  return task;
}

function handleAuthCleared(): void {
  authRevision.value += 1;
  if (inFlight) {
    inFlight.cancelTimeout();
    inFlight = null;
  }
  checking.value = false;
  checkedAccountId.value = null;
  discardDraftAndClose();
  clearCooldown();
}

function handleAuthChanged(): void {
  authRevision.value += 1;
  const id = accountId();
  if (open.value && openAccountId.value && id !== openAccountId.value) {
    discardDraftAndClose();
  }
  if (inFlight && inFlight.id !== id) {
    inFlight.cancelTimeout();
    inFlight = null;
    checking.value = false;
  }
}

export function __resetFirstRunOnboardingForTests(): void {
  if (inFlight) {
    inFlight.cancelTimeout();
    inFlight = null;
  }
  open.value = false;
  checking.value = false;
  step.value = 1;
  stepDirection.value = 'next';
  activePresetId.value = 'classic';
  hostMountedCount.value = 0;
  checkedAccountId.value = null;
  openAccountId.value = null;
  snapshot = null;
  clearCooldown();
  authRevision.value += 1;
}

const authClearUnsubKey = '__qspaceOnboardingAuthClearUnsub__';
const authChangeUnsubKey = '__qspaceOnboardingAuthChangeUnsub__';
type OnboardingGlobal = typeof globalThis & {
  [authClearUnsubKey]?: () => void;
  [authChangeUnsubKey]?: () => void;
};
const onboardingGlobal = globalThis as OnboardingGlobal;

try {
  onboardingGlobal[authClearUnsubKey]?.();
} catch {
  // Ignore cleanup errors during hot module reload.
}
try {
  if (typeof onAuthCleared === 'function') {
    onboardingGlobal[authClearUnsubKey] = onAuthCleared(handleAuthCleared);
  }
} catch {
  Reflect.deleteProperty(onboardingGlobal, authClearUnsubKey);
}

try {
  onboardingGlobal[authChangeUnsubKey]?.();
} catch {
  // Ignore cleanup errors during hot module reload.
}
try {
  if (typeof onAuthChanged === 'function') {
    onboardingGlobal[authChangeUnsubKey] = onAuthChanged(handleAuthChanged);
  }
} catch {
  Reflect.deleteProperty(onboardingGlobal, authChangeUnsubKey);
}

/** True while onboarding is checking, open, or finishing its exit cooldown (4A desktop arbitration). */
const blockingDesktopOffer = computed(() => checking.value || open.value || cooldownActive.value);

/**
 * Synchronous 4A gate for DesktopShellHost: returns true both while onboarding is actively checking/open/closing
 * AND during the synchronous window after login/navigation before FirstRunOnboardingHost runs its check.
 */
export function isBlockingDesktopOffer(
  route: { name?: unknown; path?: string } | null | undefined,
): boolean {
  void authRevision.value;
  if (checking.value || open.value || cooldownActive.value) return true;
  if (hostMountedCount.value <= 0) return false;
  if (!isAuthenticated() || getAccessMode() !== 'user' || isPasswordAccess()) return false;
  if (isQuietPage(route)) return false;
  const id = accountId();
  if (!id) return false;
  if (checkedAccountId.value === id) return false;
  if (readLocalDone(id) || hasExistingLocalPrefs()) return false;
  return true;
}

export function useFirstRunOnboarding() {
  return {
    open: readonly(open),
    checking: readonly(checking),
    blockingDesktopOffer,
    isBlockingDesktopOffer,
    step: readonly(step),
    stepDirection: readonly(stepDirection),
    activePresetId: readonly(activePresetId),
    applyStylePreset,
    openFirstRunOnboarding,
    setOnboardingStep,
    completeFirstRunOnboarding,
    skipFirstRunOnboarding,
    checkFirstRunOnboarding,
    registerOnboardingHost,
    unregisterOnboardingHost,
  };
}
