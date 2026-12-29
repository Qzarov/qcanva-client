import type { FeedPeriod } from '../api/photos';
import type {
  ExplorerViewMode,
  GalleryAspectMode,
  SpacesLayoutMode,
} from '../composables/useExplorerLayoutPrefs';
import type { MessageKey } from '../composables/useI18n';

export type DesktopOnboardingPresetId = 'classic' | 'engineer' | 'photo' | 'focus';
export type MobileOnboardingPresetId = 'mobile-cards' | 'mobile-compact' | 'mobile-list';
export type OnboardingPresetId = DesktopOnboardingPresetId | MobileOnboardingPresetId;

export interface OnboardingStylePreset {
  id: OnboardingPresetId;
  platform: 'desktop' | 'mobile';
  icon: 'grid' | 'table' | 'images' | 'focus' | 'compact-grid' | 'list';
  titleKey: MessageKey;
  descKey: MessageKey;
  isDefault?: boolean;
  /** Strictly visual preview lens inside the onboarding mini-stage (never adds a hidden start-route setting). */
  previewLens: 'files' | 'media';
  /** Standard Q Space Explorer / Media preferences only — zero hidden preset state on top of the UI. */
  prefs: {
    viewMode: ExplorerViewMode;
    spacesLayout: SpacesLayoutMode;
    showFilesInTree?: boolean;
    sidebarCollapsed?: boolean;
    sidebarWidth?: number;
    desktopTileCols?: number | null;
    mobileTileCols?: number;
    galleryAspectMode: GalleryAspectMode;
    photoTileH: number;
    photoPeriod: FeedPeriod;
  };
}

export const DESKTOP_ONBOARDING_PRESETS: readonly OnboardingStylePreset[] = [
  {
    id: 'classic',
    platform: 'desktop',
    icon: 'grid',
    titleKey: 'obPresetClassicTitle',
    descKey: 'obPresetClassicDesc',
    isDefault: true,
    previewLens: 'files',
    prefs: {
      viewMode: 'grid',
      spacesLayout: 'feed',
      showFilesInTree: false,
      sidebarCollapsed: false,
      sidebarWidth: 264,
      desktopTileCols: 4,
      galleryAspectMode: 'square',
      photoTileH: 148,
      photoPeriod: 'month',
    },
  },
  {
    id: 'engineer',
    platform: 'desktop',
    icon: 'table',
    titleKey: 'obPresetEngineerTitle',
    descKey: 'obPresetEngineerDesc',
    previewLens: 'files',
    prefs: {
      viewMode: 'table',
      spacesLayout: 'tree',
      showFilesInTree: true,
      sidebarCollapsed: false,
      sidebarWidth: 288,
      desktopTileCols: 5,
      galleryAspectMode: 'square',
      photoTileH: 120,
      photoPeriod: 'month',
    },
  },
  {
    id: 'photo',
    platform: 'desktop',
    icon: 'images',
    titleKey: 'obPresetPhotoTitle',
    descKey: 'obPresetPhotoDesc',
    previewLens: 'media',
    prefs: {
      viewMode: 'grid',
      spacesLayout: 'feed',
      showFilesInTree: false,
      sidebarCollapsed: false,
      sidebarWidth: 264,
      desktopTileCols: 4,
      galleryAspectMode: 'ratio',
      photoTileH: 192,
      photoPeriod: 'day',
    },
  },
  {
    id: 'focus',
    platform: 'desktop',
    icon: 'focus',
    titleKey: 'obPresetFocusTitle',
    descKey: 'obPresetFocusDesc',
    previewLens: 'files',
    prefs: {
      viewMode: 'grid',
      spacesLayout: 'tree',
      showFilesInTree: false,
      sidebarCollapsed: true,
      sidebarWidth: 264,
      desktopTileCols: 3,
      galleryAspectMode: 'ratio',
      photoTileH: 148,
      photoPeriod: 'month',
    },
  },
] as const;

export const MOBILE_ONBOARDING_PRESETS: readonly OnboardingStylePreset[] = [
  {
    id: 'mobile-cards',
    platform: 'mobile',
    icon: 'grid',
    titleKey: 'obMobileCardsTitle',
    descKey: 'obMobileCardsDesc',
    isDefault: true,
    previewLens: 'files',
    prefs: {
      viewMode: 'grid',
      mobileTileCols: 2,
      spacesLayout: 'feed',
      galleryAspectMode: 'ratio',
      photoTileH: 180,
      photoPeriod: 'month',
    },
  },
  {
    id: 'mobile-compact',
    platform: 'mobile',
    icon: 'compact-grid',
    titleKey: 'obMobileCompactTitle',
    descKey: 'obMobileCompactDesc',
    previewLens: 'files',
    prefs: {
      viewMode: 'grid',
      mobileTileCols: 3,
      spacesLayout: 'tree',
      galleryAspectMode: 'square',
      photoTileH: 112,
      photoPeriod: 'month',
    },
  },
  {
    id: 'mobile-list',
    platform: 'mobile',
    icon: 'list',
    titleKey: 'obMobileListTitle',
    descKey: 'obMobileListDesc',
    previewLens: 'files',
    prefs: {
      viewMode: 'table',
      mobileTileCols: 2,
      spacesLayout: 'tree',
      galleryAspectMode: 'square',
      photoTileH: 148,
      photoPeriod: 'month',
    },
  },
] as const;

export function findOnboardingPreset(id: OnboardingPresetId): OnboardingStylePreset | undefined {
  return [...DESKTOP_ONBOARDING_PRESETS, ...MOBILE_ONBOARDING_PRESETS].find((item) => item.id === id);
}
