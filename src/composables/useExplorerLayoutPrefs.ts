import { computed, readonly, ref } from 'vue';
import type { DashboardSection } from '../dashboard/navigation';
import { RECENT_VIEW_STORAGE_KEY } from '../dashboard/recent-view';

/**
 * Persistent Explorer, Albums and Gallery layout preferences (`T-021`, `T-018`).
 *
 * Every preference survives navigation between Home / Explorer / Albums / Gallery
 * and full page reloads via `localStorage`.
 */

export type ExplorerViewMode = 'grid' | 'table';
export type AlbumViewMode = 'feed' | 'table';
/** Spaces, one Space and «Доступные мне»: a sorted feed of objects or an expandable folder tree. */
export type SpacesLayoutMode = 'feed' | 'tree';
export type GalleryAspectMode = 'square' | 'ratio';
export type ExplorerActivityMode = 'home' | 'explorer' | 'search' | 'gallery';

export interface ActivityJournalPosition {
  x: number;
  y: number;
}

export const PREF_KEYS = {
  viewMode: 'qspace:viewMode',
  albumView: 'qspace:albumView',
  spacesLayout: 'qspace:spacesLayout',
  sidebarCollapsed: 'qspace:sidebarCollapsed',
  sidebarWidth: 'qspace:sidebarWidth',
  lastExplorerRoute: 'qspace:lastExplorerRoute',
  showFilesInTree: 'qspace:showFilesInTree',
  galleryAspectMode: 'qspace:galleryAspectMode',
  photoTileH: 'qspace:photoTileH',
  mobileTileCols: 'qspace:mobileTileCols',
  desktopTileCols: 'qspace:desktopTileCols',
  activityJournalPos: 'qspace:activityJournalPos',
  favorites: 'qspace:favorites',
} as const;

export const SIDEBAR_DEFAULT_WIDTH = 264;
export const SIDEBAR_MIN_WIDTH = 160;
export const SIDEBAR_MAX_WIDTH = 440;
export const SIDEBAR_COLLAPSE_THRESHOLD = 110;

export const GALLERY_TILE_MIN_H = 56;
export const GALLERY_TILE_MAX_H = 300;
export const GALLERY_TILE_DEFAULT_H = 148;
export const GALLERY_MAX_TILES_PER_ROW = 14;

export const MOBILE_TILE_COLS_MIN = 1;
export const MOBILE_TILE_COLS_MAX = 4;
export const MOBILE_TILE_COLS_DEFAULT = 2;

export const DESKTOP_TILE_COLS_MIN = 2;
export const DESKTOP_TILE_COLS_MAX = 8;
export const DESKTOP_TILE_COLS_DEFAULT = 4;

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readString(key: string): string | null {
  try {
    return getStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeString(key: string, value: string): void {
  try {
    getStorage()?.setItem(key, value);
  } catch {
    // Ignore storage quota or private mode errors; in-memory state stays authoritative.
  }
}

function removeKey(key: string): void {
  try {
    getStorage()?.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT_WIDTH;
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.round(width)));
}

export function clampPhotoTileHeight(height: number): number {
  if (!Number.isFinite(height)) return GALLERY_TILE_DEFAULT_H;
  return Math.max(GALLERY_TILE_MIN_H, Math.min(GALLERY_TILE_MAX_H, Math.round(height)));
}

export function clampMobileTileCols(cols: number): number {
  if (!Number.isFinite(cols)) return MOBILE_TILE_COLS_DEFAULT;
  return Math.max(MOBILE_TILE_COLS_MIN, Math.min(MOBILE_TILE_COLS_MAX, Math.round(cols)));
}

export function clampDesktopTileCols(cols: number): number {
  if (!Number.isFinite(cols)) return DESKTOP_TILE_COLS_DEFAULT;
  return Math.max(DESKTOP_TILE_COLS_MIN, Math.min(DESKTOP_TILE_COLS_MAX, Math.round(cols)));
}

/**
 * Effective minimum tile height for a given gallery feed width so maximum zoom-out
 * lands cleanly at `maxTiles` (14) tiles per row without dead slider travel.
 */
export function effectiveGalleryMinTileHeight(
  feedWidth: number,
  gap = 2,
  maxTiles = GALLERY_MAX_TILES_PER_ROW,
): number {
  if (!Number.isFinite(feedWidth) || feedWidth <= 0 || maxTiles <= 0) {
    return GALLERY_TILE_MIN_H;
  }
  const raw = (feedWidth - gap * (maxTiles - 1)) / maxTiles;
  const bounded = Math.floor(raw);
  return Math.max(GALLERY_TILE_MIN_H, Math.min(GALLERY_TILE_MAX_H - 24, bounded));
}

function parseViewMode(raw: string | null): ExplorerViewMode {
  if (raw === 'table' || raw === 'list') return 'table';
  if (raw === 'grid') return 'grid';
  // Migrate from legacy dashboard recents view key if present.
  const legacy = readString(RECENT_VIEW_STORAGE_KEY);
  if (legacy === 'list') return 'table';
  return 'grid';
}

function parseBool(raw: string | null, fallback = false): boolean {
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return fallback;
}

function parseGalleryAspect(raw: string | null): GalleryAspectMode {
  return raw === 'ratio' || raw === 'aspect' ? 'ratio' : 'square';
}

function parseLastExplorerRoute(raw: string | null): DashboardSection | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DashboardSection>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.kind !== 'string') return null;
    if (parsed.kind === 'folder' && typeof parsed.folderId === 'string' && parsed.folderId) {
      return { kind: 'folder', folderId: parsed.folderId };
    }
    if (parsed.kind === 'yandex' && typeof parsed.path === 'string') {
      return { kind: 'yandex', path: parsed.path || '/' };
    }
    if (parsed.kind === 'space' && typeof parsed.spaceId === 'string' && parsed.spaceId) {
      const section: DashboardSection = { kind: 'space', spaceId: parsed.spaceId };
      if (typeof parsed.folderId === 'string' && parsed.folderId) {
        section.folderId = parsed.folderId;
      }
      if (typeof parsed.yandexSourceId === 'string' && parsed.yandexSourceId) {
        section.yandexSourceId = parsed.yandexSourceId;
        if (typeof parsed.yandexSubpath === 'string') {
          section.yandexSubpath = parsed.yandexSubpath;
        }
      }
      return section;
    }
    // «Мои ссылки» is folded into Spaces.
    if ((parsed as { kind?: string }).kind === 'my-links') return { kind: 'spaces' };
    if (
      parsed.kind === 'home'
      || parsed.kind === 'shared'
      || parsed.kind === 'public'
      || parsed.kind === 'trash'
      || parsed.kind === 'spaces'
      || parsed.kind === 'interactive'
    ) {
      return { kind: parsed.kind };
    }
    return null;
  } catch {
    return null;
  }
}

function parseJournalPos(raw: string | null): ActivityJournalPosition | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (typeof parsed?.x === 'number' && Number.isFinite(parsed.x) && typeof parsed?.y === 'number' && Number.isFinite(parsed.y)) {
      return { x: Math.round(parsed.x), y: Math.round(parsed.y) };
    }
    return null;
  } catch {
    return null;
  }
}

function parseFavorites(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0))];
  } catch {
    return [];
  }
}

// Module-level reactive singletons (no Pinia per repo conventions).
const viewMode = ref<ExplorerViewMode>('grid');
const albumView = ref<AlbumViewMode>('feed');
const spacesLayout = ref<SpacesLayoutMode>('feed');
const sidebarCollapsed = ref<boolean>(false);
const sidebarWidth = ref<number>(SIDEBAR_DEFAULT_WIDTH);
const lastExplorerRoute = ref<DashboardSection | null>(null);
const showFilesInTree = ref<boolean>(false);
const galleryAspectMode = ref<GalleryAspectMode>('square');
const photoTileH = ref<number>(GALLERY_TILE_DEFAULT_H);
const mobileTileCols = ref<number>(MOBILE_TILE_COLS_DEFAULT);
const desktopTileCols = ref<number | null>(null);
const activityJournalPos = ref<ActivityJournalPosition | null>(null);
const favorites = ref<string[]>([]);
const headroomHidden = ref<boolean>(false);

let hydrated = false;

function hydrateFromStorage(): void {
  if (hydrated) return;
  hydrated = true;
  const rawViewMode = readString(PREF_KEYS.viewMode);
  spacesLayout.value = readString(PREF_KEYS.spacesLayout) === 'tree' ? 'tree' : 'feed';

  const rawAlbumView = readString(PREF_KEYS.albumView);
  if (rawViewMode !== null) {
    const parsed = parseViewMode(rawViewMode);
    viewMode.value = parsed;
    albumView.value = parsed === 'table' ? 'table' : 'feed';
  } else if (rawAlbumView === 'table') {
    viewMode.value = 'table';
    albumView.value = 'table';
  } else {
    const parsed = parseViewMode(null);
    viewMode.value = parsed;
    albumView.value = parsed === 'table' ? 'table' : 'feed';
  }
  sidebarCollapsed.value = parseBool(readString(PREF_KEYS.sidebarCollapsed), false);
  const rawW = readString(PREF_KEYS.sidebarWidth);
  sidebarWidth.value = rawW !== null ? clampSidebarWidth(Number(rawW)) : SIDEBAR_DEFAULT_WIDTH;
  lastExplorerRoute.value = parseLastExplorerRoute(readString(PREF_KEYS.lastExplorerRoute));
  showFilesInTree.value = parseBool(readString(PREF_KEYS.showFilesInTree), false);
  galleryAspectMode.value = parseGalleryAspect(readString(PREF_KEYS.galleryAspectMode));
  const rawTileH = readString(PREF_KEYS.photoTileH);
  photoTileH.value = rawTileH !== null ? clampPhotoTileHeight(Number(rawTileH)) : GALLERY_TILE_DEFAULT_H;
  const rawMobileCols = readString(PREF_KEYS.mobileTileCols);
  mobileTileCols.value = rawMobileCols !== null ? clampMobileTileCols(Number(rawMobileCols)) : MOBILE_TILE_COLS_DEFAULT;
  const rawDesktopCols = readString(PREF_KEYS.desktopTileCols);
  desktopTileCols.value = rawDesktopCols !== null ? clampDesktopTileCols(Number(rawDesktopCols)) : null;
  activityJournalPos.value = parseJournalPos(readString(PREF_KEYS.activityJournalPos));
  favorites.value = parseFavorites(readString(PREF_KEYS.favorites));
}

export interface LayoutPrefWriteOptions {
  persist?: boolean;
}

export function setExplorerViewMode(next: ExplorerViewMode | 'list', options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  const normalized: ExplorerViewMode = next === 'table' || next === 'list' ? 'table' : 'grid';
  const normalizedAlbum: AlbumViewMode = normalized === 'table' ? 'table' : 'feed';
  viewMode.value = normalized;
  albumView.value = normalizedAlbum;
  if (persist) {
    writeString(PREF_KEYS.viewMode, normalized);
    writeString(PREF_KEYS.albumView, normalizedAlbum);
    // Keep legacy key synchronized for seamless migration.
    writeString(RECENT_VIEW_STORAGE_KEY, normalized === 'table' ? 'list' : 'grid');
  }
}

export function setAlbumViewMode(next: AlbumViewMode, options?: LayoutPrefWriteOptions): void {
  setExplorerViewMode(next === 'table' ? 'table' : 'grid', options);
}

export function setSidebarCollapsed(collapsed: boolean, options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  sidebarCollapsed.value = Boolean(collapsed);
  if (persist) {
    writeString(PREF_KEYS.sidebarCollapsed, collapsed ? '1' : '0');
  }
}

export function toggleSidebarCollapsed(): void {
  setSidebarCollapsed(!sidebarCollapsed.value);
}

export function setSidebarWidth(width: number, options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  if (width < SIDEBAR_COLLAPSE_THRESHOLD) {
    setSidebarCollapsed(true, options);
    return;
  }
  const clamped = clampSidebarWidth(width);
  sidebarWidth.value = clamped;
  if (persist) {
    writeString(PREF_KEYS.sidebarWidth, String(clamped));
  }
  if (sidebarCollapsed.value) {
    setSidebarCollapsed(false, options);
  }
}

export function setLastExplorerRoute(section: DashboardSection): void {
  hydrateFromStorage();
  if (section.kind === 'recent' || section.kind === 'gallery') return;
  lastExplorerRoute.value = section;
  try {
    writeString(PREF_KEYS.lastExplorerRoute, JSON.stringify(section));
  } catch {
    // Ignore serialization errors.
  }
}

export function setShowFilesInTree(show: boolean, options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  showFilesInTree.value = Boolean(show);
  if (persist) {
    writeString(PREF_KEYS.showFilesInTree, show ? '1' : '0');
  }
}

export function toggleShowFilesInTree(): void {
  setShowFilesInTree(!showFilesInTree.value);
}

export function setGalleryAspectMode(mode: GalleryAspectMode, options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  const normalized: GalleryAspectMode = mode === 'ratio' ? 'ratio' : 'square';
  galleryAspectMode.value = normalized;
  if (persist) {
    writeString(PREF_KEYS.galleryAspectMode, normalized);
  }
}

export function toggleGalleryAspectMode(): void {
  setGalleryAspectMode(galleryAspectMode.value === 'square' ? 'ratio' : 'square');
}

export function setPhotoTileH(height: number, options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  const clamped = clampPhotoTileHeight(height);
  photoTileH.value = clamped;
  if (persist) {
    writeString(PREF_KEYS.photoTileH, String(clamped));
  }
}

export function setMobileTileCols(cols: number, options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  const clamped = clampMobileTileCols(cols);
  mobileTileCols.value = clamped;
  if (persist) {
    writeString(PREF_KEYS.mobileTileCols, String(clamped));
  }
}

export function setDesktopTileCols(cols: number | null, options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  if (cols === null) {
    desktopTileCols.value = null;
    if (persist) removeKey(PREF_KEYS.desktopTileCols);
    return;
  }
  const clamped = clampDesktopTileCols(cols);
  desktopTileCols.value = clamped;
  if (persist) {
    writeString(PREF_KEYS.desktopTileCols, String(clamped));
  }
}

export function setActivityJournalPos(pos: ActivityJournalPosition | null): void {
  hydrateFromStorage();
  if (!pos) {
    activityJournalPos.value = null;
    removeKey(PREF_KEYS.activityJournalPos);
    return;
  }
  const rounded = { x: Math.round(pos.x), y: Math.round(pos.y) };
  activityJournalPos.value = rounded;
  writeString(PREF_KEYS.activityJournalPos, JSON.stringify(rounded));
}

export function isExplorerFavorite(key: string): boolean {
  hydrateFromStorage();
  return favorites.value.includes(key);
}

export function toggleExplorerFavorite(key: string): boolean {
  hydrateFromStorage();
  if (!key) return false;
  const exists = favorites.value.includes(key);
  const next = exists ? favorites.value.filter((item) => item !== key) : [...favorites.value, key];
  favorites.value = next;
  writeString(PREF_KEYS.favorites, JSON.stringify(next));
  return !exists;
}

export function addExplorerFavorites(keys: readonly string[]): void {
  hydrateFromStorage();
  const merged = [...new Set([...favorites.value, ...keys.filter(Boolean)])];
  favorites.value = merged;
  writeString(PREF_KEYS.favorites, JSON.stringify(merged));
}

export function setHeadroomHidden(hidden: boolean): void {
  headroomHidden.value = hidden;
}

export interface HeadroomScrollHandler {
  (scrollTop: number): void;
  /** Syncs the internal last-scroll baseline without changing visibility (use on programmatic scroll or reset). */
  reset(scrollTop?: number): void;
}

/**
 * Computes whether Headroom header should hide based on vertical scroll delta.
 * Resets to visible near the top (`scrollTop <= 32`) or when scrolling upward.
 */
export function createHeadroomScrollHandler(onChange?: (hidden: boolean) => void): HeadroomScrollHandler {
  let lastY = 0;
  const handler = ((scrollTop: number) => {
    const y = Math.max(0, scrollTop);
    const delta = y - lastY;
    if (y <= 32) {
      if (headroomHidden.value) {
        headroomHidden.value = false;
        onChange?.(false);
      }
    } else if (delta > 14 && y > 64) {
      if (!headroomHidden.value) {
        headroomHidden.value = true;
        onChange?.(true);
      }
    } else if (delta < -8) {
      if (headroomHidden.value) {
        headroomHidden.value = false;
        onChange?.(false);
      }
    }
    lastY = y;
  }) as HeadroomScrollHandler;
  handler.reset = (scrollTop = 0) => {
    lastY = Math.max(0, scrollTop);
  };
  return handler;
}

export function useExplorerLayoutPrefs() {
  hydrateFromStorage();

  /** Legacy dashboard view mode adapter (`'grid' | 'list'`). */
  const legacyRecentViewMode = computed<'grid' | 'list'>(() => (
    viewMode.value === 'table' ? 'list' : 'grid'
  ));

  return {
    viewMode: readonly(viewMode),
    legacyRecentViewMode,
    albumView: readonly(albumView),
    spacesLayout: readonly(spacesLayout),
    sidebarCollapsed: readonly(sidebarCollapsed),
    sidebarWidth: readonly(sidebarWidth),
    lastExplorerRoute: readonly(lastExplorerRoute),
    showFilesInTree: readonly(showFilesInTree),
    galleryAspectMode: readonly(galleryAspectMode),
    photoTileH: readonly(photoTileH),
    mobileTileCols: readonly(mobileTileCols),
    desktopTileCols: readonly(desktopTileCols),
    activityJournalPos: readonly(activityJournalPos),
    favorites: readonly(favorites),
    headroomHidden: readonly(headroomHidden),
    setViewMode: setExplorerViewMode,
    setAlbumView: setAlbumViewMode,
    setSpacesLayout,
    setSidebarCollapsed,
    toggleSidebarCollapsed,
    setSidebarWidth,
    setLastExplorerRoute,
    setShowFilesInTree,
    toggleShowFilesInTree,
    setGalleryAspectMode,
    toggleGalleryAspectMode,
    setPhotoTileH,
    setMobileTileCols,
    setDesktopTileCols,
    setActivityJournalPos,
    isFavorite: isExplorerFavorite,
    toggleFavorite: toggleExplorerFavorite,
    addFavorites: addExplorerFavorites,
    setHeadroomHidden,
  };
}

export function setSpacesLayout(mode: SpacesLayoutMode, options?: LayoutPrefWriteOptions): void {
  hydrateFromStorage();
  const persist = options?.persist !== false;
  spacesLayout.value = mode;
  if (persist) {
    writeString(PREF_KEYS.spacesLayout, mode);
  }
}

/** Tests only: resets in-memory singleton state and re-reads storage on next call. */
export function resetExplorerLayoutPrefs(clearStorage = false): void {
  hydrated = false;
  viewMode.value = 'grid';
  albumView.value = 'feed';
  spacesLayout.value = 'feed';
  sidebarCollapsed.value = false;
  sidebarWidth.value = SIDEBAR_DEFAULT_WIDTH;
  lastExplorerRoute.value = null;
  showFilesInTree.value = false;
  galleryAspectMode.value = 'square';
  photoTileH.value = GALLERY_TILE_DEFAULT_H;
  mobileTileCols.value = MOBILE_TILE_COLS_DEFAULT;
  desktopTileCols.value = null;
  activityJournalPos.value = null;
  favorites.value = [];
  headroomHidden.value = false;
  if (clearStorage) {
    for (const key of Object.values(PREF_KEYS)) removeKey(key);
    removeKey(RECENT_VIEW_STORAGE_KEY);
  }
}
