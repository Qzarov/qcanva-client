<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  reactive,
  ref,
  shallowReactive,
  shallowRef,
  watch,
} from 'vue';
import { getCurrentUser } from '../../api/client';
import { isFacesEnabled } from '../../photos/facesFlag';
import {
  encodeFeedOffsetCursor,
  invalidateRenditionToken,
  isPhotosMock,
  photosApi,
  renditionUrl,
  thumbSrcFor,
  type DateSubKey,
  type FeedGroup,
  type FeedItem,
  type FeedParams,
  type FeedYandexStatus,
  type SortKey,
  type SortSpec,
} from '../../api/photos';
import { largerPictureUrl } from '../../dashboard/larger-picture';
import FormatPreview from '../dashboard/FormatPreview.vue';
import { driveApi, formatFileSize, resolveDownloadUrl, withInlineParam } from '../../api/drive';
import {
  getLocalPreview,
  hydrateLocalPreview,
  isBrowserDecodableImage,
} from '../../composables/useLocalImagePreviewCache';
import { useI18n } from '../../composables/useI18n';
import {
  createHeadroomScrollHandler,
  effectiveGalleryMinTileHeight,
  GALLERY_TILE_DEFAULT_H,
  GALLERY_TILE_MAX_H,
  useExplorerLayoutPrefs,
} from '../../composables/useExplorerLayoutPrefs';
import {
  emitQSpaceHaptic,
  estimateColumnsForTileHeight,
  tileHeightForColumns,
  usePinchGridZoom,
} from '../../composables/usePinchGridZoom';
import { createZoomLayers } from '../../composables/flipTiles';
import { useTouchDragSelect } from '../../composables/useTouchDragSelect';
import {
  formatDragCountLabel,
  useExplorerGroupDnd,
} from '../../composables/useExplorerGroupDnd';
import { useSpaces } from '../../composables/useSpaces';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import { COARSE_POINTER, LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { usePhotosView, type CaptionKey } from './usePhotosView';
import {
  anchorAt,
  computeLayout,
  FEED_CHUNK_SIZE,
  unitFromList,
  type FeedSegmentLayout,
  type UnitData,
  H1_HEIGHT,
  MAX_TILES_PER_ROW,
  restoreAnchor,
  visibleRows,
  type Anchor,
  type Layout,
  type LayoutGroup,
  type Row,
} from './photoGridLayout';
import {
  createThumbScheduler,
  THUMB_FLING_VELOCITY,
  THUMB_MAX_CONCURRENT,
  THUMB_RETRY_DELAY_MS,
  THUMB_SETTLE_MS,
  type ThumbTask,
} from './thumbScheduler';
import { thumbhashDataUrl } from './thumbhashPlaceholder';
import {
  compareFolderHierarchy,
  dateGroupTitle,
  effectiveItemDate,
  formatDuration,
  groupKeysForItem,
  groupTitle,
  monthName,
  parseDateKey,
  type GroupTitleInfo,
} from './groupTitle';
import PhotosGroupHead from './PhotosGroupHead.vue';
import PhotosScrubber, { type ScrubGroup } from './PhotosScrubber.vue';

export type ExternalFeedItem = FeedItem & {
  previewSrc?: string | null;
  noReferrer?: boolean;
};

export type StorageFolderEntry = {
  id: string;
  name: string;
  parentId?: string | null;
};

const props = withDefaults(defineProps<{
  params: FeedParams;
  deferLoad?: boolean;
  captionOnTile: CaptionKey[];
  tile?: 's' | 'm' | 'l';
  tileHeight?: number;
  aspectMode?: 'square' | 'ratio';
  folderFilterId?: string | null;
  folderFilterIds?: ReadonlySet<string> | null;
  folderIncludeRoot?: boolean;
  peopleFilter?: readonly string[];
  recentLimit?: number | null;
  headroomHidden?: boolean;
  /** Extra height of the top chrome under the topbar (the Space info bar), already in `--dp-top-h`. */
  topInset?: number;
  /** Height of the `lead` slot under the top chrome: the first title sticks only past it. */
  leadHeight?: number;
  externalItems?: ExternalFeedItem[] | null;
  supplementaryItems?: ExternalFeedItem[] | null;
  supplementaryLoading?: boolean;
  /** Names for client-built album groups. */
  albumNames?: Record<string, string>;
  storageFolders?: readonly StorageFolderEntry[];
  externalLoading?: boolean;
  externalHasMore?: boolean;
  externalLoadingMore?: boolean;
  externalFeedKey?: string | null;
  selected: Set<string>;
  current: string | null;
  uploadDropFileId?: string | null;
  uploadDropFolderLabel?: string | null;
}>(), {
  deferLoad: false,
  tile: undefined,
  tileHeight: undefined,
  aspectMode: undefined,
  folderFilterId: null,
  folderFilterIds: null,
  folderIncludeRoot: false,
  peopleFilter: () => [],
  recentLimit: null,
  headroomHidden: undefined,
  externalItems: null,
  supplementaryItems: null,
  supplementaryLoading: false,
  albumNames: undefined,
  storageFolders: () => [],
  externalLoading: false,
  externalHasMore: false,
  externalLoadingMore: false,
  externalFeedKey: null,
  uploadDropFileId: null,
  uploadDropFolderLabel: null,
});

const emit = defineEmits<{
  (e: 'open', item: FeedItem): void;
  (e: 'focus-photo', item: FeedItem): void;
  (e: 'activate', item: FeedItem): void;
  (e: 'toggle-select', fileIds: string[], on: boolean): void;
  (e: 'set-selection', fileIds: string[]): void;
  (e: 'contextmenu', event: MouseEvent, item: FeedItem): void;
  (e: 'toggle-favorite', item: FeedItem): void;
  (e: 'zoom', tileHeight: number): void;
  (e: 'feed-width', width: number): void;
  (e: 'summary', totalCount: number): void;
  (e: 'units-loaded'): void;
  (e: 'reach-end'): void;
  (e: 'first-screen-ready'): void;
  /** The list is the parent's: it is the one to reload or change. */
  (e: 'external-refresh'): void;
  (e: 'external-remove', fileIds: string[]): void;
  (e: 'external-patch', fileId: string, patch: Partial<Pick<FeedItem, 'favorite' | 'albumIds' | 'folderId'>>): void;
}>();

/** Thumbnail row height fallback per discrete tile preset, px. */
const TILE_ROW_HEIGHT = { s: 110, m: 170, l: 250 } as const;
const GALLERY_WALL_GAP = 2;
/** Header band the sticky group title covers; the anchor line sits right below it. */
const STICKY_OFFSET = H1_HEIGHT;
/** Height of the floating gallery topbar (.dp-top, matches --dp-top-h: 50px). */
const TOP_BAR_H = 50;
const MAX_PENDING_PAGES = 25;
const MAX_CONCURRENT = 4;
const MAX_CHUNK_CONCURRENT = 2;
const JUMP_DEBOUNCE_MS = 80;
const SCROLL_IDLE_DEBOUNCE_MS = 80;
const YANDEX_POLL_INTERVAL_MS = 10_000;

const { t, locale } = useI18n();
const view = usePhotosView();
const prefs = useExplorerLayoutPrefs();
const dnd = useExplorerGroupDnd();
const { isCoarse } = useTouchDevice();
/** Phones and tablets: the scrubber floats over the feed instead of taking a column. */
const scrubOverlay = useMediaQuery(`${LAYOUT.dashboardDrawer}, ${COARSE_POINTER}`);
/** Bumped on every user scroll; wakes the floating scrubber thumb. */
const scrubActivity = ref(0);
/** Scroll position of the last wake: a slow finger moves 1-2px a frame, so wake on the distance, not the per-event delta. */
let scrubWakeTop = 0;
const onHeadroomScroll = createHeadroomScrollHandler();

const scroller = ref<HTMLElement | null>(null);
const sizer = ref<HTMLElement | null>(null);
const width = ref(0);
const viewportH = ref(0);
const scrollTop = ref(0);
let lastScrollTop = 0;

const status = ref<'loading' | 'ready' | 'error'>('loading');
const groups = shallowRef<FeedGroup[]>([]);
const qspaceGroups = shallowRef<FeedGroup[]>([]);
const qspaceUnits = new Set<string>();
const qspaceUnitCount = new Map<string, number>();
const qspaceUnitSegments = new Map<string, FeedSegmentLayout[]>();
const supplementaryGroups = shallowRef<FeedGroup[]>([]);
const supplementaryByUnit = shallowRef(new Map<string, FeedItem[]>());
/** Params the displayed groups and items belong to (props.params may be ahead while loading). */
const appliedParams = shallowRef<FeedParams>(props.params);
type MutableUnitState = { count: number; chunks: Map<number, FeedItem[]> };
const units = shallowRef(new Map<string, MutableUnitState>());
const inflight = new Map<string, Promise<void>>();
const failed = new Set<string>();
let epoch = 0;

const layout = shallowRef<Layout>({ rows: [], totalHeight: 0, groupTops: new Map() });
const headInfo = new Map<string, GroupTitleInfo>();
const unitCount = new Map<string, number>();
const unitEnd = new Map<string, number>();
const h1Rows = shallowRef<Row[]>([]);
const groupTopList = shallowRef<Array<{ key: string; top: number; height: number }>>([]);

const MAX_LOADED_TILE_IMG_IDS = 4000;

const thumbs = shallowReactive(new Map<string, string | null>());
const thumbFetching = new Set<string>();
const thumbFailed = shallowReactive(new Set<string>());
const thumbFallbackHashes = new Set<string>();
/** Larger pictures of the tiles, laid over the small ones; `null` = there is none. */
const largerThumbs = shallowReactive(new Map<string, string | null>());
const largerFetching = new Set<string>();
const thumbGrantVersion = ref(0);
let firstScreenReadyEmitted = false;
let visibleTaskItems = new Map<string, FeedItem>();
const THUMB_FADE_SETTLE_MS = 200;
const loadedTileImgIds = reactive(new Set<string>());
const settledTileImgIds = reactive(new Set<string>());
const tileFadeTimers = new Map<string, ReturnType<typeof setTimeout>>();
const folderNames = shallowReactive(new Map<string, string>());
const folderRequested = new Set<string>();
const albumNames = shallowRef(new Map<string, string>());
let albumsRequested = false;

const thumbScheduler = createThumbScheduler({
  maxConcurrent: THUMB_MAX_CONCURRENT,
  flingVelocityPxPerMs: THUMB_FLING_VELOCITY,
  settleMs: THUMB_SETTLE_MS,
  retryDelayMs: THUMB_RETRY_DELAY_MS,
  onChange: () => {
    thumbGrantVersion.value += 1;
    requestGrantedThumbs();
  },
});

const storageFolderMap = computed(() => {
  const byId = new Map<string, StorageFolderEntry>();
  for (const f of props.storageFolders ?? []) {
    if (f && f.id) byId.set(f.id, f);
  }
  const paths = new Map<string, { name: string; path: string[] }>();
  for (const [id, f] of byId) {
    const segments: string[] = [];
    const seen = new Set<string>();
    let cur: StorageFolderEntry | undefined = f;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.name) segments.unshift(cur.name);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    const path = segments.length > 0 ? segments : (f.name ? [f.name] : []);
    if (path.length > 0) {
      paths.set(id, { name: path[path.length - 1]!, path });
    }
  }
  return paths;
});
const storageFoldersSig = computed(() =>
  (props.storageFolders ?? [])
    .map((f) => (f ? `${f.id}\0${f.parentId ?? ''}\0${f.name}` : ''))
    .join('\n'),
);

/** Anchor that survives a transition through an empty layout (hidden tab, zero width). */
let keptAnchor: { anchor: Anchor; item: FeedItem | null } | null = null;
/** Anchor waiting for the units of a refetched feed to load. */
let pending: { anchor: Anchor; units: Array<{ group: string; sub?: string }>; pages: number } | null = null;

const isExternalMode = computed(() => props.externalItems !== null);
const loadingMoreLabel = computed(() => (locale.value === 'ru' ? 'Подгрузка медиа…' : 'Loading more…'));
let wasExternalReady = false;
let reachEndGuardedKey = '';

const effectiveMinRowHeight = computed(() =>
  effectiveGalleryMinTileHeight(width.value, GALLERY_WALL_GAP, MAX_TILES_PER_ROW),
);

const rowHeight = computed(() => {
  if (props.tileHeight !== undefined && Number.isFinite(props.tileHeight)) {
    return props.tileHeight;
  }
  if (props.tile) {
    return TILE_ROW_HEIGHT[props.tile] ?? GALLERY_TILE_DEFAULT_H;
  }
  return prefs.photoTileH.value;
});

/** The hub's small picture is 250 pixels on its shorter side; a wall that shows it twice as large needs the next size. */
const SMALL_THUMB_PX = 250;
const softWall = computed(() => rowHeight.value * (window.devicePixelRatio || 1) > SMALL_THUMB_PX * 2);

const effectiveOverscan = computed(() =>
  Math.max(160, Math.min(440, Math.round(Math.max(rowHeight.value, effectiveMinRowHeight.value) * 2.4))),
);

const resolvedAspectMode = computed<'square' | 'ratio'>(
  () => props.aspectMode ?? prefs.galleryAspectMode.value,
);

const hasMultiSelect = computed(() => props.selected.size >= 1);
const showCheckmarks = computed(() => hasMultiSelect.value || (isCoarse.value && props.selected.size >= 1));
const collapsedShares = computed(() => new Set(view.state.value.collapsedShares));
const level1 = computed<SortKey>(() => appliedParams.value.levels[0] ?? 'date');
const level2 = computed<SortKey | undefined>(() => appliedParams.value.levels[1]);
const isOverlayDateWall = computed(() => level1.value === 'date' && !level2.value);
const effectiveHeadroomHidden = computed(
  () => props.headroomHidden ?? (prefs.headroomHidden.value && !hasMultiSelect.value),
);

const selectionAnchorId = ref<string | null>(null);
const touchDragSelect = useTouchDragSelect(scroller, {
  itemSelector: '[data-file-id]',
  getKey: (el) => el.dataset.fileId ?? null,
  getOrderedKeys: () => orderedItems().map((item) => item.fileId),
  getSelectedKeys: () => props.selected,
  setSelectedKeys: (ids) => emit('set-selection', ids),
  ignoreSelector: '[data-chk], .dp-tile-check, input, textarea, select, [contenteditable="true"]',
  isBlocked: () => pinchZoom.isPinching.value || pinchZoom.isRecentlyPinched(),
  topInsetPx: () => (effectiveHeadroomHidden.value ? 0 : TOP_BAR_H),
  bottomInsetPx: () => (hasMultiSelect.value ? 84 : 24),
  onAnchorSelect: (fileId) => {
    selectionAnchorId.value = fileId;
  },
});
const isMarqueeActive = ref(false);
const marqueeRect = ref<{ left: number; top: number; width: number; height: number } | null>(null);
let lastMarqueeTs = 0;
let dragGhostEl: HTMLElement | null = null;

function unitKey(group: string, sub?: string): string {
  return sub !== undefined ? `${group}|${sub}` : group;
}

function unitKeyOf(row: Row): string {
  return unitKey(row.groupKey, row.subKey);
}

function chunkKey(uk: string, chunk: number): string {
  return `${uk}#${chunk}`;
}

function totalChunksFor(count: number): number {
  return Math.ceil(Math.max(0, count) / FEED_CHUNK_SIZE);
}

function isUnitFullyLoaded(u: MutableUnitState | undefined, expectedCount: number): boolean {
  if (expectedCount <= 0) return true;
  if (!u) return false;
  const n = totalChunksFor(u.count);
  for (let c = 0; c < n; c++) {
    if (!u.chunks.has(c)) return false;
  }
  return true;
}

function unitLoadedList(u: MutableUnitState | undefined): FeedItem[] {
  if (!u || u.chunks.size === 0) return [];
  if (u.chunks.size === 1) {
    const only = u.chunks.values().next().value;
    return only ? only : [];
  }
  const keys = [...u.chunks.keys()].sort((a, b) => a - b);
  const out: FeedItem[] = [];
  for (const c of keys) {
    const list = u.chunks.get(c);
    if (list) out.push(...list);
  }
  return out;
}

function unitFromListMutable(list: FeedItem[]): MutableUnitState {
  const chunks = new Map<number, FeedItem[]>();
  for (let i = 0; i * FEED_CHUNK_SIZE < list.length; i++) {
    chunks.set(i, list.slice(i * FEED_CHUNK_SIZE, (i + 1) * FEED_CHUNK_SIZE));
  }
  return { count: list.length, chunks };
}

function flattenItems(): FeedItem[] {
  const seen = new Set<string>();
  const out: FeedItem[] = [];
  for (const u of units.value.values()) {
    for (const list of u.chunks.values()) {
      for (const it of list) {
        if (seen.has(it.fileId)) continue;
        seen.add(it.fileId);
        out.push(it);
      }
    }
  }
  for (const list of supplementaryByUnit.value.values()) {
    for (const it of list) {
      if (seen.has(it.fileId)) continue;
      seen.add(it.fileId);
      out.push(it);
    }
  }
  return out;
}

function findItem(fileId: string): FeedItem | null {
  if (!fileId) return null;
  for (const u of units.value.values()) {
    for (const list of u.chunks.values()) {
      const it = list.find((i) => i.fileId === fileId);
      if (it) return it;
    }
  }
  for (const list of supplementaryByUnit.value.values()) {
    const it = list.find((i) => i.fileId === fileId);
    if (it) return it;
  }
  return null;
}

function itemMatchesExternalFilters(item: FeedItem): boolean {
  if (props.folderFilterId || (props.folderFilterIds && props.folderFilterIds.size > 0) || props.folderIncludeRoot) {
    if (props.folderFilterId === 'root' || props.folderIncludeRoot) {
      if (item.share) return false;
      if (props.folderFilterIds && props.folderFilterIds.size > 0) {
        if (item.folderId !== null && !props.folderFilterIds.has(item.folderId)) return false;
      }
    } else if (props.folderFilterIds && props.folderFilterIds.size > 0) {
      if (!item.folderId || !props.folderFilterIds.has(item.folderId)) return false;
    } else if (props.folderFilterId && item.folderId !== props.folderFilterId) {
      return false;
    }
  }
  if (!isFacesEnabled() && props.peopleFilter && props.peopleFilter.length > 0) {
    const ownerId = item.share?.ownerId ?? '';
    const ownerName = item.share?.ownerName ?? '';
    const matchesOwner = props.peopleFilter.some((p) => p === ownerId || p === ownerName);
    if (!matchesOwner) return false;
  }
  return true;
}

const hasActiveFolderFilter = computed(
  () => Boolean(props.folderFilterId) || Boolean(props.folderIncludeRoot) || Boolean(props.folderFilterIds && props.folderFilterIds.size > 0),
);

const hasClientFilterComputed = computed(
  () => hasActiveFolderFilter.value || (!isFacesEnabled() && (props.peopleFilter?.length ?? 0) > 0) || (props.recentLimit ?? 0) > 0,
);

const filteredItemsMap = computed(() => {
  const hasFilter = hasClientFilterComputed.value;
  const hasSupp = !isExternalMode.value && supplementaryByUnit.value.size > 0;
  const out = new Map<string, FeedItem[]>();
  let remaining = props.recentLimit && props.recentLimit > 0 ? props.recentLimit : Infinity;

  if (hasSupp) {
    const sortSpec = appliedParams.value.sort;
    const seenUnits = new Set<string>();
    const unitOrder: string[] = [];
    for (const g of groups.value) {
      if (level2.value && g.subs && g.subs.length > 0) {
        for (const s of g.subs) {
          const uk = unitKey(g.key, s.key);
          if (!seenUnits.has(uk)) {
            seenUnits.add(uk);
            unitOrder.push(uk);
          }
        }
      } else if (!seenUnits.has(g.key)) {
        seenUnits.add(g.key);
        unitOrder.push(g.key);
      }
    }

    for (const uk of unitOrder) {
      if (remaining === 0) {
        out.set(uk, []);
        continue;
      }
      const u = units.value.get(uk);
      const qList = u && u.chunks.size > 0 ? unitLoadedList(u) : undefined;
      const sList = supplementaryByUnit.value.get(uk);
      const hasQUnit = qspaceUnits.has(uk);
      if (hasQUnit && qList === undefined && !failed.has(chunkKey(uk, 0))) {
        continue;
      }

      let merged: FeedItem[];
      if (qList && qList.length > 0 && sList && sList.length > 0) {
        const seenIds = new Set<string>();
        merged = [];
        for (const it of qList) {
          if (!seenIds.has(it.fileId)) {
            seenIds.add(it.fileId);
            merged.push(it);
          }
        }
        for (const it of sList) {
          if (!seenIds.has(it.fileId)) {
            seenIds.add(it.fileId);
            merged.push(it);
          }
        }
        merged.sort((a, b) => compareFeedItems(a, b, sortSpec));
      } else if (qList && qList.length > 0) {
        merged = qList;
      } else if (sList && sList.length > 0) {
        merged = sList;
      } else {
        merged = [];
      }

      let filtered = hasFilter ? merged.filter(itemMatchesExternalFilters) : merged;
      if (remaining !== Infinity) {
        filtered = filtered.slice(0, Math.max(0, remaining));
        remaining -= filtered.length;
      }
      out.set(uk, filtered);
    }
    return out;
  }

  for (const [k, u] of units.value) {
    if (u.chunks.size === 0) continue;
    const list = unitLoadedList(u);
    let filtered = hasFilter ? list.filter(itemMatchesExternalFilters) : list;
    if (remaining !== Infinity) {
      filtered = filtered.slice(0, Math.max(0, remaining));
      remaining -= filtered.length;
    }
    out.set(k, filtered);
  }
  return out;
});

// ----- layout -----

function buildLayoutGroups(): LayoutGroup[] {
  const p = appliedParams.value;
  const l1 = level1.value;
  const l2 = level2.value;
  headInfo.clear();
  unitCount.clear();
  const hasClientFilter = hasActiveFolderFilter.value || (props.peopleFilter?.length ?? 0) > 0 || (props.recentLimit ?? 0) > 0;
  const out: LayoutGroup[] = [];
  for (const g of groups.value) {
    const info = groupTitle(l1, g, p.period, locale.value);
    headInfo.set(g.key, info);
    unitCount.set(g.key, g.count);
    if (g.folder) {
      const fname = g.folder.name || info.title;
      if (folderNames.get(g.key) !== fname) {
        resetTileCaptionCache();
        folderNames.set(g.key, fname);
      }
    }
    const subs =
      l2 && g.subs && g.subs.length > 0
        ? g.subs.map((s) => {
            const sInfo = groupTitle(l2, s, p.period, locale.value);
            const k = unitKey(g.key, s.key);
            headInfo.set(k, sInfo);
            unitCount.set(k, s.count);
            if (s.folder) {
              const sname = s.folder.name || sInfo.title;
              if (folderNames.get(s.key) !== sname) {
                resetTileCaptionCache();
                folderNames.set(s.key, sname);
              }
            }
            return { key: s.key, title: sInfo.title, count: s.count };
          })
        : undefined;
    if (hasClientFilter) {
      if (subs) {
        const nonEmptySubs = subs
          .map((s) => {
            const uk = unitKey(g.key, s.key);
            const loaded = filteredItemsMap.value.get(uk);
            if (loaded === undefined) return s;
            if (loaded.length === 0) return null;
            const complete = isUnitFullyLoaded(units.value.get(uk), qspaceUnitCount.get(uk) ?? s.count);
            const effectiveCount = complete ? loaded.length : s.count;
            unitCount.set(uk, effectiveCount);
            return { ...s, count: effectiveCount };
          })
          .filter((s): s is NonNullable<typeof s> => s !== null);
        if (nonEmptySubs.length === 0) continue;
        const allSubsLoaded = nonEmptySubs.every((s) => {
          const uk = unitKey(g.key, s.key);
          return (
            filteredItemsMap.value.get(uk) !== undefined &&
            isUnitFullyLoaded(units.value.get(uk), qspaceUnitCount.get(uk) ?? s.count)
          );
        });
        const effectiveGroupCount = allSubsLoaded
          ? nonEmptySubs.reduce((sum, s) => sum + s.count, 0)
          : g.count;
        unitCount.set(g.key, effectiveGroupCount);
        out.push({ key: g.key, title: info.title, count: effectiveGroupCount, subs: nonEmptySubs });
        continue;
      }
      const loaded = filteredItemsMap.value.get(g.key);
      if (loaded !== undefined && loaded.length === 0) continue;
      if (
        loaded !== undefined &&
        isUnitFullyLoaded(units.value.get(g.key), qspaceUnitCount.get(g.key) ?? g.count)
      ) {
        unitCount.set(g.key, loaded.length);
        out.push({
          key: g.key,
          title: info.title,
          count: loaded.length,
        });
        continue;
      }
    }
    out.push({
      key: g.key,
      title: info.title,
      count: g.count,
      ...(subs ? { subs } : {}),
    });
  }
  return out;
}

function rebuildIndexes(next: Layout): void {
  const h1: Row[] = [];
  unitEnd.clear();
  for (const row of next.rows) {
    if (row.kind === 'h1') h1.push(row);
    if (
      row.kind === 'h1' ||
      row.kind === 'h2' ||
      row.kind === 'share' ||
      row.kind === 'tiles' ||
      row.kind === 'placeholder'
    ) {
      unitEnd.set(unitKeyOf(row), row.top + row.height);
    }
  }
  h1Rows.value = h1;
  groupTopList.value = h1.map((r, i) => {
    const nextTop = h1[i + 1]?.top ?? next.totalHeight;
    return { key: r.groupKey, top: r.top, height: Math.max(1, nextTop - r.top) };
  });
}

let isProgrammaticScroll = false;
let programmaticScrollTarget: number | null = null;
let programmaticScrollTimer: ReturnType<typeof setTimeout> | null = null;

function clearProgrammaticScrollGuard(): void {
  if (programmaticScrollTimer !== null) {
    clearTimeout(programmaticScrollTimer);
    programmaticScrollTimer = null;
  }
  isProgrammaticScroll = false;
  programmaticScrollTarget = null;
}

function markProgrammaticScroll(targetTop: number): void {
  isProgrammaticScroll = true;
  programmaticScrollTarget = targetTop;
  onHeadroomScroll.reset(targetTop);
  if (programmaticScrollTimer !== null) clearTimeout(programmaticScrollTimer);
  programmaticScrollTimer = setTimeout(() => {
    programmaticScrollTimer = null;
    isProgrammaticScroll = false;
    programmaticScrollTarget = null;
  }, 180);
}

/**
 * The head that scrolls with the photos (`leadHeight`) lies between the top of the scroller
 * and the first row, and it grows and shrinks (the people of a Space). Everything that reasons
 * about rows works in the rows' coordinates; the element's `scrollTop` is that much further.
 */
function leadPx(): number {
  return props.leadHeight ?? 0;
}

function rowsScrollTop(): number {
  return lastScrollTop - leadPx();
}

watch(() => props.leadHeight ?? 0, (next, previous) => {
  const el = scroller.value;
  if (!el) return;
  // Read below the head: the photos on screen stay where they are.
  if (el.scrollTop > previous) {
    el.scrollTop += next - previous;
    markProgrammaticScroll(el.scrollTop);
  }
  lastScrollTop = el.scrollTop;
  scrollTop.value = rowsScrollTop();
}, { flush: 'post' });

function resetScrollToTop(): void {
  const el = scroller.value;
  lastScrollTop = 0;
  scrollTop.value = rowsScrollTop();
  prefs.setHeadroomHidden(false);
  if (el) {
    const prev = el.scrollTop;
    el.scrollTop = 0;
    if (Math.abs(el.scrollTop - prev) > 0.5) {
      markProgrammaticScroll(el.scrollTop);
    } else {
      clearProgrammaticScrollGuard();
      onHeadroomScroll.reset(0);
    }
  } else {
    clearProgrammaticScrollGuard();
    onHeadroomScroll.reset(0);
  }
}

function clampScroll(v: number): number {
  const max = Math.max(0, layout.value.totalHeight - viewportH.value);
  // Above the first row there is the head.
  return Math.min(Math.max(v, -leadPx()), max);
}

function setScroll(v: number): void {
  const next = clampScroll(v) + leadPx();
  const el = scroller.value;
  if (el) {
    const prev = el.scrollTop;
    el.scrollTop = next;
    const actual = el.scrollTop;
    if (Math.abs(actual - prev) > 0.5) {
      markProgrammaticScroll(actual);
    } else {
      onHeadroomScroll.reset(actual);
    }
    lastScrollTop = actual;
    scrollTop.value = rowsScrollTop();
  } else {
    onHeadroomScroll.reset(next);
    lastScrollTop = next;
    scrollTop.value = rowsScrollTop();
  }
}

/** True when restoreAnchor has something to land on (the file itself, a placeholder unit, or any dated tile). */
function canRestore(rows: Row[], a: Anchor): boolean {
  if (a.fileId === '' && a.unitIndex !== undefined) {
    return rows.some(
      (r) =>
        (r.kind === 'tiles' || r.kind === 'placeholder') &&
        r.groupKey === a.groupKey &&
        r.subKey === a.subKey,
    );
  }
  const hasDate = a.localTakenAt != null && !Number.isNaN(Date.parse(a.localTakenAt));
  for (const row of rows) {
    if (row.kind !== 'tiles') continue;
    for (const tl of row.tiles ?? []) {
      if (tl.item.fileId === a.fileId) return true;
      if (hasDate && tl.item.localTakenAt != null && !Number.isNaN(Date.parse(tl.item.localTakenAt))) {
        return true;
      }
    }
  }
  return false;
}

/** Scrolls synchronously so that the anchored photo stays at the same screen position in the new layout. */
function applyAnchor(a: Anchor): void {
  const rows = layout.value.rows;
  if (!canRestore(rows, a)) return;
  const target = clampScroll(
    restoreAnchor(rows, a, a.localTakenAt == null ? flattenItems() : [], STICKY_OFFSET),
  );
  // With the head still on screen nothing above the rows moved.
  if (leadPx() && rowsScrollTop() <= 0) return;
  if (Math.abs(target - rowsScrollTop()) <= 0.5) return;
  setScroll(target);
}

function mapRatioFallbackList(
  list: FeedItem[],
  originalByProxy: Map<FeedItem, FeedItem>,
): FeedItem[] {
  let changed = false;
  const mapped = list.map((it) => {
    if (it.width == null || it.height == null || it.width <= 0 || it.height <= 0) {
      changed = true;
      const proxy: FeedItem = { ...it, width: 4, height: 3 };
      originalByProxy.set(proxy, it);
      return proxy;
    }
    return it;
  });
  return changed ? mapped : list;
}

function relayout(): void {
  const old = layout.value;
  let anchor: Anchor | null = null;
  const hadRows = old.rows.length > 0;
  if (!pending) {
    if (hadRows) {
      const candidate = anchorAt(old.rows, rowsScrollTop(), STICKY_OFFSET);
      if (candidate && !(candidate.fileId === '' && lastScrollTop <= 0) && !(leadPx() && rowsScrollTop() <= 0)) {
        anchor = candidate;
        keptAnchor = { anchor, item: findItem(anchor.fileId) };
      }
    } else {
      anchor = keptAnchor?.anchor ?? null;
    }
  }

  const layoutUnits = new Map<string, UnitData | undefined>();
  const originalByProxy = new Map<FeedItem, FeedItem>();
  const useRatioFallback = resolvedAspectMode.value === 'ratio';
  const hasFilter = hasClientFilterComputed.value;
  const hasSupp = !isExternalMode.value && supplementaryByUnit.value.size > 0;

  const toLayoutUnit = (k: string, u: MutableUnitState): UnitData => {
    const segs = qspaceUnitSegments.get(k);
    if (!useRatioFallback) {
      return segs ? { count: u.count, chunks: u.chunks, segments: segs } : u;
    }
    const mappedChunks = new Map<number, FeedItem[]>();
    for (const [c, list] of u.chunks) {
      mappedChunks.set(c, mapRatioFallbackList(list, originalByProxy));
    }
    return segs
      ? { count: u.count, chunks: mappedChunks, segments: segs }
      : { count: u.count, chunks: mappedChunks };
  };

  if (!hasFilter && !hasSupp) {
    for (const [k, u] of units.value) {
      layoutUnits.set(k, toLayoutUnit(k, u));
    }
    for (const [k, segs] of qspaceUnitSegments) {
      if (!layoutUnits.has(k)) {
        const cnt = qspaceUnitCount.get(k) ?? unitCount.get(k) ?? 0;
        if (cnt > 0) layoutUnits.set(k, { count: cnt, chunks: new Map(), segments: segs });
      }
    }
  } else if (!hasFilter && hasSupp) {
    for (const [k, u] of units.value) {
      if (!supplementaryByUnit.value.has(k)) {
        layoutUnits.set(k, toLayoutUnit(k, u));
      }
    }
    for (const [k, segs] of qspaceUnitSegments) {
      if (!supplementaryByUnit.value.has(k) && !layoutUnits.has(k)) {
        const cnt = qspaceUnitCount.get(k) ?? unitCount.get(k) ?? 0;
        if (cnt > 0) layoutUnits.set(k, { count: cnt, chunks: new Map(), segments: segs });
      }
    }
    for (const [k, list] of filteredItemsMap.value) {
      if (!supplementaryByUnit.value.has(k)) continue;
      const effective = useRatioFallback ? mapRatioFallbackList(list, originalByProxy) : list;
      layoutUnits.set(k, unitFromList(effective));
    }
  } else {
    for (const [k, list] of filteredItemsMap.value) {
      const effective = useRatioFallback ? mapRatioFallbackList(list, originalByProxy) : list;
      layoutUnits.set(k, unitFromList(effective));
    }
  }

  const next = computeLayout({
    groups: buildLayoutGroups(),
    units: layoutUnits,
    width: width.value,
    rowHeight: rowHeight.value,
    gap: GALLERY_WALL_GAP,
    collapsedShares: collapsedShares.value,
    aspectMode: resolvedAspectMode.value,
    overlayH1: isOverlayDateWall.value,
  });
  if (originalByProxy.size > 0) {
    for (const row of next.rows) {
      if (row.kind !== 'tiles' || !row.tiles) continue;
      for (const tl of row.tiles) {
        const orig = originalByProxy.get(tl.item);
        if (orig) tl.item = orig;
      }
    }
  }
  if (old.rows.length > 0 || next.rows.length > 0 || old.totalHeight !== next.totalHeight) {
    layout.value = next;
    if (sizer.value) {
      sizer.value.style.height = `${next.totalHeight}px`;
    }
    rebuildIndexes(next);
  }
  if (next.rows.length === 0) {
    syncThumbScheduler(0);
    maybeEmitReachEnd();
    checkFirstScreenReady();
    return;
  }

  if (pending) {
    resolvePending();
  } else if (anchor) {
    applyAnchor(anchor);
    if (!hadRows) keptAnchor = null;
  }
  ensureLoaded();
  syncThumbScheduler(0);
  maybeEmitReachEnd();
  checkFirstScreenReady();
}

function resetReachEndGuard(): void {
  reachEndGuardedKey = '';
}

function maybeEmitReachEnd(): void {
  if (!props.externalHasMore || props.externalLoadingMore || props.externalLoading) return;
  if (status.value !== 'ready') return;
  const totalH = layout.value.totalHeight;
  const emptyWithMore = totalH <= 0;
  const nearBottom = totalH > 0 && scrollTop.value + viewportH.value >= totalH - 1200;
  const shortFeed = totalH > 0 && viewportH.value > 0 && totalH <= viewportH.value + 400;
  if (!emptyWithMore && !nearBottom && !shortFeed) return;
  const itemCount = isExternalMode.value
    ? (props.externalItems?.length ?? 0)
    : (props.supplementaryItems?.length ?? 0);
  const guardKey = `${props.externalFeedKey ?? ''}:${itemCount}:${Math.round(totalH)}`;
  if (reachEndGuardedKey === guardKey) return;
  reachEndGuardedKey = guardKey;
  emit('reach-end');
}

// ----- loading -----

function loadChunk(group: string, sub: string | undefined, chunk: number): Promise<void> {
  if (isExternalMode.value) return Promise.resolve();
  const key = unitKey(group, sub);
  if (!qspaceUnits.has(key)) return Promise.resolve();
  const ck = chunkKey(key, chunk);
  const running = inflight.get(ck);
  if (running) return running;
  if (failed.has(ck)) return Promise.resolve();
  if (units.value.get(key)?.chunks.has(chunk)) return Promise.resolve();
  const expectedCount = qspaceUnitCount.get(key) ?? unitCount.get(key) ?? 0;
  const offset = chunk * FEED_CHUNK_SIZE;
  if (expectedCount <= 0 || offset >= expectedCount) return Promise.resolve();

  const my = epoch;
  const params = appliedParams.value;
  const current = (): boolean => my === epoch && params === appliedParams.value;
  const isActiveRun = (): boolean => current() && inflight.get(ck) === run;
  let run: Promise<void> | undefined;
  run = (async () => {
    await Promise.resolve();
    try {
      const res = photosApi.itemsAt
        ? await photosApi.itemsAt(params, group, sub ?? null, offset, FEED_CHUNK_SIZE)
        : await photosApi.items(
            params,
            group,
            sub ?? null,
            offset > 0 ? encodeFeedOffsetCursor(offset) : null,
            FEED_CHUNK_SIZE,
          );
      if (!isActiveRun()) return;
      const nextUnits = new Map(units.value);
      const curUnit = nextUnits.get(key);
      const nextChunks = new Map(curUnit?.chunks ?? []);
      nextChunks.set(chunk, res.items);
      const count = qspaceUnitCount.get(key) ?? curUnit?.count ?? expectedCount;
      nextUnits.set(key, { count, chunks: nextChunks });
      units.value = nextUnits;
      relayout();
      emit('units-loaded');
    } catch {
      if (isActiveRun()) {
        failed.add(ck);
        if (supplementaryByUnit.value.has(key)) relayout();
        else checkFirstScreenReady();
      }
    } finally {
      if (inflight.get(ck) === run) {
        inflight.delete(ck);
        if (current()) ensureLoaded();
      }
    }
  })();
  inflight.set(ck, run);
  return run;
}

async function loadAll(group: string, sub?: string): Promise<void> {
  const key = unitKey(group, sub);
  if (!qspaceUnits.has(key)) return;
  const my = epoch;
  const total = qspaceUnitCount.get(key) ?? unitCount.get(key) ?? 0;
  const nChunks = totalChunksFor(total);
  for (let c = 0; c < nChunks; c++) {
    if (my !== epoch || failed.has(chunkKey(key, c))) return;
    if (!units.value.get(key)?.chunks.has(c)) {
      await loadChunk(group, sub, c);
    }
  }
}

type Task = { kind: 'chunk' | 'folder'; dist: number; run: () => Promise<unknown> };
let wanted = new Map<string, Task>();
let active = 0;
let activeChunks = 0;

function pump(): void {
  while (active < MAX_CONCURRENT && wanted.size > 0) {
    let bestId = '';
    let best: Task | null = null;
    for (const [id, task] of wanted) {
      if (task.kind === 'chunk' && activeChunks >= MAX_CHUNK_CONCURRENT) continue;
      if (!best || task.dist < best.dist) {
        best = task;
        bestId = id;
      }
    }
    if (!best) return;
    wanted.delete(bestId);
    const isChunk = best.kind === 'chunk';
    active++;
    if (isChunk) activeChunks++;
    const done = (): void => {
      active--;
      if (isChunk) activeChunks--;
      pump();
    };
    let p: Promise<unknown>;
    try {
      p = best.run();
    } catch {
      p = Promise.resolve();
    }
    void p.then(done, done);
  }
}

function distanceToRange(top: number, bottom: number): number {
  const vTop = rowsScrollTop();
  const vBottom = vTop + viewportH.value;
  if (top > vBottom) return top - vBottom;
  if (bottom < vTop) return vTop - bottom;
  return 0;
}

function distanceTo(row: Row): number {
  return distanceToRange(row.top, row.top + row.height);
}

function queueChunkTask(
  row: Row,
  chunk: number,
  dist: number,
  next: Map<string, Task>,
): void {
  const key = unitKeyOf(row);
  if (!qspaceUnits.has(key)) return;
  const ck = chunkKey(key, chunk);
  if (inflight.has(ck) || failed.has(ck) || units.value.get(key)?.chunks.has(chunk)) return;
  const taskId = `u:${ck}`;
  const prev = next.get(taskId);
  if (!prev || dist < prev.dist) {
    next.set(taskId, {
      kind: 'chunk',
      dist,
      run: () => loadChunk(row.groupKey, row.subKey, chunk),
    });
  }
}

function ensureLoaded(): void {
  if (isExternalMode.value) {
    wanted = new Map();
    return;
  }
  const dataOverscan = viewportH.value > 0 ? viewportH.value * 2 : effectiveOverscan.value;
  const dataRows = visibleRows(layout.value.rows, rowsScrollTop(), viewportH.value, dataOverscan);
  const lo = rowsScrollTop() - dataOverscan;
  const hi = rowsScrollTop() + viewportH.value + dataOverscan;
  const next = new Map<string, Task>();
  const wantFolders = props.captionOnTile.includes('folder') && !isPhotosMock();

  for (const row of dataRows) {
    if (row.kind === 'placeholder') {
      const chunks = row.chunkIndexes;
      if (chunks && chunks.length > 0) {
        const key = unitKeyOf(row);
        const total = qspaceUnitCount.get(key) ?? unitCount.get(key) ?? 0;
        const lengths = chunks.map((c) =>
          Math.max(1, Math.min(FEED_CHUNK_SIZE, total > 0 ? total - c * FEED_CHUNK_SIZE : FEED_CHUNK_SIZE)),
        );
        const totalItems = lengths.reduce((s, n) => s + n, 0);
        let acc = 0;
        for (let i = 0; i < chunks.length; i++) {
          const c = chunks[i]!;
          const len = lengths[i]!;
          const chunkTop = row.top + (acc / totalItems) * row.height;
          const chunkBottom = row.top + ((acc + len) / totalItems) * row.height;
          acc += len;
          if (chunkBottom < lo || chunkTop > hi) continue;
          queueChunkTask(row, c, distanceToRange(chunkTop, chunkBottom), next);
        }
      } else {
        queueChunkTask(row, 0, distanceTo(row), next);
      }
    } else if (row.kind === 'tiles') {
      if (row.chunkIndexes && row.chunkIndexes.length > 0) {
        const dist = distanceTo(row);
        for (const c of row.chunkIndexes) {
          queueChunkTask(row, c, dist, next);
        }
      }
      if (wantFolders) {
        for (const tl of row.tiles ?? []) {
          const id = tl.item.folderId;
          if (id && !folderNames.has(id) && !folderRequested.has(id)) {
            const fid = `f:${id}`;
            if (!next.has(fid)) {
              next.set(fid, { kind: 'folder', dist: distanceTo(row), run: () => requestFolder(id) });
            }
          }
        }
      }
    }
  }
  const hasFilter = hasClientFilterComputed.value;
  const hasSupp = !isExternalMode.value && supplementaryByUnit.value.size > 0;
  if (hasFilter || hasSupp) {
    let recentReached = false;
    if (props.recentLimit && props.recentLimit > 0) {
      let totalLoaded = 0;
      for (const list of filteredItemsMap.value.values()) totalLoaded += list.length;
      recentReached = totalLoaded >= props.recentLimit;
    }
    if (!recentReached) {
      for (const [key, endY] of unitEnd) {
        if (!hasFilter && !supplementaryByUnit.value.has(key)) continue;
        if (!qspaceUnits.has(key)) continue;
        if (endY < lo || endY > hi) continue;
        const total = qspaceUnitCount.get(key) ?? unitCount.get(key) ?? 0;
        const nChunks = totalChunksFor(total);
        const uState = units.value.get(key);
        for (let c = 0; c < nChunks; c++) {
          const ck = chunkKey(key, c);
          if (uState?.chunks.has(c) || failed.has(ck)) continue;
          if (!inflight.has(ck)) {
            const sep = key.indexOf('|');
            const groupKey = sep < 0 ? key : key.slice(0, sep);
            const subKey = sep < 0 ? undefined : key.slice(sep + 1);
            const taskId = `u:${ck}`;
            const dist = distanceToRange(endY, endY);
            const prev = next.get(taskId);
            if (!prev || dist < prev.dist) {
              next.set(taskId, {
                kind: 'chunk',
                dist,
                run: () => loadChunk(groupKey, subKey, c),
              });
            }
          }
          break;
        }
      }
    }
  }
  wanted = next;
  pump();
}

function hasExplicitPreview(item: FeedItem): boolean {
  return 'previewSrc' in (item as ExternalFeedItem);
}

function requestFolder(id: string): Promise<void> {
  if (id === '/') {
    const label = t('yandexDisk');
    if (folderNames.get('/') !== label) {
      resetTileCaptionCache();
      folderNames.set('/', label);
    }
    return Promise.resolve();
  }
  if (id.startsWith('/')) {
    const info = externalFolderInfo(id);
    const label = info?.name ?? t('yandexDisk');
    if (folderNames.get(id) !== label) {
      resetTileCaptionCache();
      folderNames.set(id, label);
    }
    return Promise.resolve();
  }
  const fromStorage = storageFolderMap.value.get(id);
  if (fromStorage) {
    if (folderNames.get(id) !== fromStorage.name) {
      resetTileCaptionCache();
      folderNames.set(id, fromStorage.name);
    }
    return Promise.resolve();
  }
  if (folderNames.has(id) || folderRequested.has(id)) return Promise.resolve();
  folderRequested.add(id);
  return driveApi
    .getFolder(id)
    .then((r) => {
      resetTileCaptionCache();
      folderNames.set(id, r.folder.name ?? '');
    })
    .catch(() => {
      resetTileCaptionCache();
      folderNames.set(id, '');
    });
}

function requestAlbums(): void {
  if (albumsRequested) return;
  albumsRequested = true;
  if (!isPhotosMock()) {
    useSpaces()
      .load()
      .then((list) => {
        albumNames.value = new Map(list.map((s) => [s.id, s.name]));
      })
      .catch(() => {
        albumsRequested = false;
      });
    return;
  }
  photosApi
    .albums()
    .then((list) => {
      albumNames.value = new Map(list.map((a) => [a.id, a.name]));
    })
    .catch(() => {
      albumsRequested = false;
    });
}

// ----- (re)fetch on params change -----

function dateOfKey(key: string): number | null {
  const p = parseDateKey(key);
  if (!p) return null;
  return Date.UTC(p.year, (p.month ?? 1) - 1, p.day ?? 1);
}

function activeDateSub(sort: readonly SortSpec[]): DateSubKey {
  const spec = sort.find((s) => s.key === 'date');
  if (spec?.sub === 'uploaded' || spec?.sub === 'modified' || spec?.sub === 'taken') {
    return spec.sub;
  }
  return 'taken';
}

function pickGroupFor(
  list: FeedGroup[],
  item: FeedItem,
  level: SortKey,
  period: FeedParams['period'],
  prefer?: string,
  dateSub: DateSubKey = 'taken',
): FeedGroup | null {
  const keys = groupKeysForItem(item, level, period, dateSub);
  const hit =
    (prefer !== undefined ? list.find((g) => g.key === prefer && keys.includes(g.key)) : undefined) ??
    list.find((g) => keys.includes(g.key));
  if (hit) return hit;
  if (level === 'date') {
    const target = Date.parse(effectiveItemDate(item, dateSub) ?? '');
    if (!Number.isNaN(target)) {
      let best: FeedGroup | null = null;
      let bestDiff = Infinity;
      for (const g of list) {
        const d = dateOfKey(g.key);
        if (d === null) continue;
        const diff = Math.abs(d - target);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = g;
        }
      }
      return best;
    }
  }
  return null;
}

function targetUnits(
  anchor: Anchor,
  item: FeedItem | null,
  list: FeedGroup[],
  params: FeedParams,
): Array<{ group: string; sub?: string }> {
  if (!item) return [];
  const dateSub = activeDateSub(params.sort);
  const g = pickGroupFor(list, item, params.levels[0] ?? 'date', params.period, anchor.groupKey, dateSub);
  if (!g) return [];
  const l2 = params.levels[1];
  if (l2 && g.subs && g.subs.length > 0) {
    const s = pickGroupFor(g.subs, item, l2, params.period, anchor.subKey, dateSub) ?? g.subs[0]!;
    return [{ group: g.key, sub: s.key }];
  }
  return [{ group: g.key }];
}

const SIZE_ORDER: Record<string, number> = { gt50: 0, '10to50': 1, '3to10': 2, lt3: 3 };
const itemTimestampCache: Record<DateSubKey, WeakMap<FeedItem, number>> = {
  taken: new WeakMap<FeedItem, number>(),
  uploaded: new WeakMap<FeedItem, number>(),
  modified: new WeakMap<FeedItem, number>(),
};

function itemTimestampMs(item: FeedItem, dateSub: DateSubKey = 'taken'): number {
  const cache = itemTimestampCache[dateSub];
  const cached = cache.get(item);
  if (cached !== undefined) return cached;
  const ts = Date.parse(effectiveItemDate(item, dateSub) ?? '');
  const ms = Number.isNaN(ts) ? 0 : ts;
  cache.set(item, ms);
  return ms;
}

function externalItemGroupKeys(
  item: FeedItem,
  level: SortKey,
  period: FeedParams['period'],
  dateSub: DateSubKey = 'taken',
): string[] {
  const keys = groupKeysForItem(item, level, period, dateSub);
  if (keys.length > 0) return keys;
  if (level === 'date') return ['unknown'];
  return ['root'];
}

function resolveFolderInfo(
  folderKey: string,
  existing?: FeedGroup['folder'],
): { name: string; path: string[] } | undefined {
  if (!folderKey || folderKey === 'root') return existing;
  if (folderKey === '/') {
    const label = t('yandexDisk');
    return { name: label, path: [label] };
  }
  if (folderKey.startsWith('/')) {
    const parts = folderKey.split('/').filter(Boolean);
    if (parts.length === 0) return undefined;
    return { name: parts[parts.length - 1]!, path: parts };
  }
  const fromStorage = storageFolderMap.value.get(folderKey);
  const existingPath =
    existing?.path && existing.path.length > 0
      ? existing.path
      : existing?.name
        ? [existing.name]
        : [];
  if (fromStorage && (existingPath.length === 0 || fromStorage.path.length > existingPath.length)) {
    return { name: fromStorage.name, path: fromStorage.path };
  }
  if (existing) {
    return existing.path.length > 0 ? existing : { name: existing.name, path: [existing.name] };
  }
  if (fromStorage) {
    return { name: fromStorage.name, path: fromStorage.path };
  }
  const cachedName = folderNames.get(folderKey);
  if (cachedName) {
    return { name: cachedName, path: [cachedName] };
  }
  return undefined;
}

function externalFolderInfo(folderKey: string): { name: string; path: string[] } | undefined {
  return resolveFolderInfo(folderKey);
}

function folderPathForKey(key: string, existing?: FeedGroup['folder']): string[] {
  if (!key || key === 'root') {
    if (existing?.path && existing.path.length > 0) return existing.path;
    if (existing?.name) return [existing.name];
    return [t('photosFolderRoot')];
  }
  const info = resolveFolderInfo(key, existing);
  if (info && info.path.length > 0) return info.path;
  return [key];
}

function populateExternalFolderNames(list: readonly FeedItem[]): void {
  let changed = false;
  for (const item of list) {
    const fid = item.folderId;
    if (!fid) continue;
    let nextName: string | undefined;
    if (fid === '/') {
      nextName = t('yandexDisk');
    } else if (fid.startsWith('/')) {
      nextName = externalFolderInfo(fid)?.name;
    } else {
      nextName = storageFolderMap.value.get(fid)?.name;
    }
    if (nextName && folderNames.get(fid) !== nextName) {
      if (!changed) {
        changed = true;
        resetTileCaptionCache();
      }
      folderNames.set(fid, nextName);
    }
  }
}

function compareFeedItems(a: FeedItem, b: FeedItem, sort: SortSpec[]): number {
  const specs: SortSpec[] = sort.length > 0 ? sort : [{ key: 'date', desc: true, sub: 'taken' }];
  const fallbackDateSub = activeDateSub(specs);
  for (const spec of specs) {
    const dir = spec.desc ? -1 : 1;
    let cmp = 0;
    if (spec.key === 'date') {
      const sub: DateSubKey =
        spec.sub === 'uploaded' || spec.sub === 'modified' || spec.sub === 'taken'
          ? spec.sub
          : 'taken';
      cmp = itemTimestampMs(a, sub) - itemTimestampMs(b, sub);
    } else if (spec.key === 'size') {
      cmp = a.bytes - b.bytes;
    } else if (spec.key === 'folder') {
      const pathA = a.folderId ? folderPathForKey(a.folderId) : [];
      const pathB = b.folderId ? folderPathForKey(b.folderId) : [];
      const folderCmp = compareFolderHierarchy(pathA, pathB, spec.desc);
      if (folderCmp !== 0) return folderCmp;
      continue;
    } else if (spec.key === 'album') {
      cmp = (a.albumIds[0] ?? '').localeCompare(b.albumIds[0] ?? '');
    }
    if (cmp !== 0) return cmp * dir;
  }
  const timeDiff = itemTimestampMs(b, fallbackDateSub) - itemTimestampMs(a, fallbackDateSub);
  if (timeDiff !== 0) return timeDiff;
  return a.name.localeCompare(b.name);
}

function sortExternalBucketEntries(
  entries: Array<[string, FeedItem[]]>,
  level: SortKey,
  params: FeedParams,
): Array<[string, FeedItem[]]> {
  const spec = params.sort.find((s) => s.key === level);
  const desc = spec ? spec.desc : (params.sort[0]?.desc ?? true);
  const dir = desc ? -1 : 1;

  if (level === 'folder') {
    const sub = spec?.sub ?? 'name';
    const paths = new Map<string, string[]>();
    const roots = new Map<string, string>();
    const rootMetrics = new Map<string, number>();

    for (const [key, list] of entries) {
      const path = folderPathForKey(key);
      paths.set(key, path);
      const rk = (path[0] ?? key).toLocaleLowerCase();
      roots.set(key, rk);
      if (sub === 'size') {
        const sum = list.reduce((s, it) => s + it.bytes, 0);
        rootMetrics.set(rk, (rootMetrics.get(rk) ?? 0) + sum);
      } else if (sub === 'created' || sub === 'added') {
        const maxTs = list.reduce((m, it) => Math.max(m, itemTimestampMs(it)), 0);
        rootMetrics.set(rk, Math.max(rootMetrics.get(rk) ?? 0, maxTs));
      }
    }

    return entries.sort(([keyA], [keyB]) => {
      const pathA = paths.get(keyA) ?? folderPathForKey(keyA);
      const pathB = paths.get(keyB) ?? folderPathForKey(keyB);
      const rootA = roots.get(keyA) ?? (pathA[0] ?? keyA).toLocaleLowerCase();
      const rootB = roots.get(keyB) ?? (pathB[0] ?? keyB).toLocaleLowerCase();
      if (rootA === rootB) {
        return compareFolderHierarchy(pathA, pathB, desc);
      }
      if (sub === 'size' || sub === 'created' || sub === 'added') {
        const mA = rootMetrics.get(rootA) ?? 0;
        const mB = rootMetrics.get(rootB) ?? 0;
        if (mA !== mB) return (mA - mB) * dir;
      }
      return compareFolderHierarchy(pathA, pathB, desc);
    });
  }

  if (level === 'owner') {
    return entries.sort(([, a], [, b]) => compareOwners(ownerOfItem(a[0]), ownerOfItem(b[0]), dir));
  }

  return entries.sort(([keyA, listA], [keyB, listB]) => {
    if (level === 'date') {
      if (keyA === 'unknown' && keyB !== 'unknown') return 1;
      if (keyB === 'unknown' && keyA !== 'unknown') return -1;
      return keyA.localeCompare(keyB) * dir;
    }
    if (level === 'size') {
      const rankA = SIZE_ORDER[keyA] ?? 99;
      const rankB = SIZE_ORDER[keyB] ?? 99;
      // SIZE_ORDER has largest first (gt50 = 0), so desc=true keeps rank ascending.
      return desc ? rankA - rankB : rankB - rankA;
    }
    const sub = spec?.sub ?? 'name';
    if (sub === 'size') {
      const sumA = listA.reduce((s, it) => s + it.bytes, 0);
      const sumB = listB.reduce((s, it) => s + it.bytes, 0);
      if (sumA !== sumB) return (sumA - sumB) * dir;
    } else if (sub === 'created' || sub === 'added') {
      const maxA = listA.reduce((m, it) => Math.max(m, itemTimestampMs(it)), 0);
      const maxB = listB.reduce((m, it) => Math.max(m, itemTimestampMs(it)), 0);
      if (maxA !== maxB) return (maxA - maxB) * dir;
    }
    const nameA = externalFolderInfo(keyA)?.name ?? keyA;
    const nameB = externalFolderInfo(keyB)?.name ?? keyB;
    return nameA.localeCompare(nameB) * dir;
  });
}

/** The group's owner as the hub would send it, for items grouped here. */
function ownerOfItem(item: FeedItem | undefined): FeedGroup['owner'] {
  const id = item?.ownerId?.toLowerCase();
  if (!id) return undefined;
  return { id, name: item?.ownerName ?? '', me: id === getCurrentUser()?.id?.toLowerCase() };
}

const ownerCollator = new Intl.Collator();

/** The hub's order: «Вы» first whatever the direction, people by name, the unnamed last. */
function compareOwners(a: FeedGroup['owner'], b: FeedGroup['owner'], dir: number): number {
  const rank = (owner: FeedGroup['owner']) => (owner?.me ? 0 : owner?.name ? 1 : 2);
  return rank(a) - rank(b)
    || ownerCollator.compare(a?.name ?? '', b?.name ?? '') * dir
    || (a?.id ?? '').localeCompare(b?.id ?? '');
}

function ownerGroup(level: SortKey, list: FeedItem[]): Pick<FeedGroup, 'owner'> {
  return level === 'owner' ? { owner: ownerOfItem(list[0]) } : {};
}

function albumGroup(level: SortKey, key: string): Pick<FeedGroup, 'album'> {
  const name = level === 'album' ? props.albumNames?.[key] : undefined;
  return name ? { album: { name } } : {};
}

function isTileFavorite(item: FeedItem): boolean {
  return item.fileId.startsWith('yandex:') ? prefs.isFavorite(item.fileId) : item.favorite;
}

function buildClientBuckets(
  raw: readonly FeedItem[],
  params: FeedParams,
): { groups: FeedGroup[]; itemsByUnit: Map<string, FeedItem[]>; totalFiltered: number } {
  const filtered = raw.filter((item) => {
    if (params.filter === 'photo' && item.kind !== 'photo') return false;
    if (params.filter === 'video' && item.kind !== 'video') return false;
    if (params.filter === 'fav' && !item.favorite && !isTileFavorite(item)) return false;
    return itemMatchesExternalFilters(item);
  });

  // Populate folderNames for Yandex paths so tile captions work without driveApi.getFolder.
  populateExternalFolderNames(filtered);

  const l1: SortKey = params.levels[0] ?? 'date';
  const l2: SortKey | undefined = params.levels[1];
  const dateSub = activeDateSub(params.sort);
  const topBuckets = new Map<string, FeedItem[]>();

  for (const item of filtered) {
    for (const k1 of externalItemGroupKeys(item, l1, params.period, dateSub)) {
      let bucket = topBuckets.get(k1);
      if (!bucket) {
        bucket = [];
        topBuckets.set(k1, bucket);
      }
      bucket.push(item);
    }
  }

  const sortedTop = sortExternalBucketEntries([...topBuckets.entries()], l1, params);
  const nextGroups: FeedGroup[] = [];
  const nextItems = new Map<string, FeedItem[]>();

  for (const [k1, list1] of sortedTop) {
    const folder1 = l1 === 'folder' ? externalFolderInfo(k1) : undefined;
    if (l2) {
      const subBuckets = new Map<string, FeedItem[]>();
      for (const item of list1) {
        for (const k2 of externalItemGroupKeys(item, l2, params.period, dateSub)) {
          let sb = subBuckets.get(k2);
          if (!sb) {
            sb = [];
            subBuckets.set(k2, sb);
          }
          sb.push(item);
        }
      }
      const sortedSubs = sortExternalBucketEntries([...subBuckets.entries()], l2, params);
      const subGroups: FeedGroup[] = [];
      for (const [k2, list2] of sortedSubs) {
        const sortedList = [...list2].sort((a, b) => compareFeedItems(a, b, params.sort));
        const folder2 = l2 === 'folder' ? externalFolderInfo(k2) : undefined;
        subGroups.push({
          key: k2,
          count: sortedList.length,
          ...(folder2 ? { folder: folder2 } : {}),
          ...ownerGroup(l2, list2),
          ...albumGroup(l2, k2),
        });
        nextItems.set(unitKey(k1, k2), sortedList);
      }
      nextGroups.push({
        key: k1,
        count: list1.length,
        ...(folder1 ? { folder: folder1 } : {}),
        ...ownerGroup(l1, list1),
        ...albumGroup(l1, k1),
        subs: subGroups,
      });
    } else {
      const sortedList = [...list1].sort((a, b) => compareFeedItems(a, b, params.sort));
      nextGroups.push({
        key: k1,
        count: sortedList.length,
        ...(folder1 ? { folder: folder1 } : {}),
        ...ownerGroup(l1, list1),
        ...albumGroup(l1, k1),
      });
      nextItems.set(k1, sortedList);
    }
  }

  return { groups: nextGroups, itemsByUnit: nextItems, totalFiltered: filtered.length };
}

function toLayoutSegments(segments?: FeedGroup['segments']): FeedSegmentLayout[] | undefined {
  if (!segments || segments.length === 0) return undefined;
  return segments.map((seg) => ({
    key: seg.key,
    count: seg.count,
    ...(seg.share
      ? {
          share: {
            rootFolderId: seg.share.rootFolderId,
            rootName: seg.share.rootName,
            ownerName: seg.share.ownerName,
          },
        }
      : {}),
  }));
}

function recordQSpaceUnits(list: readonly FeedGroup[]): void {
  qspaceUnits.clear();
  qspaceUnitCount.clear();
  qspaceUnitSegments.clear();
  // Under an owner's name the «shared folder — owner» sub-headers would only repeat it.
  const byOwner = appliedParams.value.levels.includes('owner');
  for (const g of list) {
    if (g.subs && g.subs.length > 0) {
      for (const s of g.subs) {
        const uk = unitKey(g.key, s.key);
        qspaceUnits.add(uk);
        qspaceUnitCount.set(uk, s.count);
        const segs = byOwner ? undefined : toLayoutSegments(s.segments);
        if (segs) qspaceUnitSegments.set(uk, segs);
      }
    } else {
      qspaceUnits.add(g.key);
      qspaceUnitCount.set(g.key, g.count);
      const segs = byOwner ? undefined : toLayoutSegments(g.segments);
      if (segs) qspaceUnitSegments.set(g.key, segs);
    }
  }
}

function unitLoadedItems(groupKey: string, subKey?: string): FeedItem[] {
  const uk = unitKey(groupKey, subKey);
  const q = unitLoadedList(units.value.get(uk));
  const s = supplementaryByUnit.value.get(uk);
  if (q.length > 0 && s) return [...q, ...s];
  return q.length > 0 ? q : (s ?? []);
}

function groupLoadedItems(g: FeedGroup, parentKey?: string): FeedItem[] {
  if (parentKey !== undefined) {
    return unitLoadedItems(parentKey, g.key);
  }
  if (g.subs && g.subs.length > 0) {
    const all: FeedItem[] = [];
    for (const s of g.subs) {
      all.push(...unitLoadedItems(g.key, s.key));
    }
    return all;
  }
  return unitLoadedItems(g.key);
}

function enrichGroupFolder(g: FeedGroup, level: SortKey): FeedGroup {
  if (level !== 'folder') return g;
  const folder = resolveFolderInfo(g.key, g.folder);
  return folder ? { ...g, folder } : g;
}

function sortMergedGroups(
  list: FeedGroup[],
  level: SortKey,
  params: FeedParams,
  parentKey?: string,
): FeedGroup[] {
  const spec = params.sort.find((s) => s.key === level);
  const desc = spec ? spec.desc : (params.sort[0]?.desc ?? true);
  const dir = desc ? -1 : 1;

  if (level === 'folder') {
    const sub = spec?.sub ?? 'name';
    const rootMetrics = new Map<string, { value: number; hasLoaded: boolean; minIndex: number }>();
    const paths = new Map<FeedGroup, string[]>();
    const roots = new Map<FeedGroup, string>();

    list.forEach((g, idx) => {
      const folder = resolveFolderInfo(g.key, g.folder);
      if (folder) g.folder = folder;
      const path = folderPathForKey(g.key, g.folder);
      paths.set(g, path);
      const rk = (path[0] ?? g.key).toLocaleLowerCase();
      roots.set(g, rk);
      let entry = rootMetrics.get(rk);
      if (!entry) {
        entry = { value: 0, hasLoaded: false, minIndex: idx };
        rootMetrics.set(rk, entry);
      }
      if (sub === 'size' || sub === 'created' || sub === 'added') {
        const loaded = groupLoadedItems(g, parentKey);
        if (loaded.length > 0) {
          entry.hasLoaded = true;
          if (sub === 'size') {
            for (const it of loaded) entry.value += it.bytes;
          } else {
            for (const it of loaded) entry.value = Math.max(entry.value, itemTimestampMs(it));
          }
        }
      }
    });

    const allRootsLoaded =
      (sub === 'size' || sub === 'created' || sub === 'added') &&
      rootMetrics.size > 0 &&
      [...rootMetrics.values()].every((m) => m.hasLoaded);

    return list.sort((a, b) => {
      const pathA = paths.get(a) ?? folderPathForKey(a.key, a.folder);
      const pathB = paths.get(b) ?? folderPathForKey(b.key, b.folder);
      const rootA = roots.get(a) ?? (pathA[0] ?? a.key).toLocaleLowerCase();
      const rootB = roots.get(b) ?? (pathB[0] ?? b.key).toLocaleLowerCase();
      if (rootA === rootB) {
        return compareFolderHierarchy(pathA, pathB, desc);
      }
      if (sub === 'size' || sub === 'created' || sub === 'added') {
        const mA = rootMetrics.get(rootA);
        const mB = rootMetrics.get(rootB);
        if (allRootsLoaded) {
          const vA = mA?.value ?? 0;
          const vB = mB?.value ?? 0;
          if (vA !== vB) return (vA - vB) * dir;
        } else if (mA && mB && mA.minIndex !== mB.minIndex) {
          return mA.minIndex - mB.minIndex;
        }
      }
      return compareFolderHierarchy(pathA, pathB, desc);
    });
  }

  return list.sort((a, b) => {
    if (level === 'date') {
      if (a.key === 'unknown' && b.key !== 'unknown') return 1;
      if (b.key === 'unknown' && a.key !== 'unknown') return -1;
      return a.key.localeCompare(b.key) * dir;
    }
    if (level === 'size') {
      const rankA = SIZE_ORDER[a.key] ?? 99;
      const rankB = SIZE_ORDER[b.key] ?? 99;
      return desc ? rankA - rankB : rankB - rankA;
    }
    if (level === 'owner') return compareOwners(a.owner, b.owner, dir);
    const nameA = a.folder?.name ?? a.album?.name ?? externalFolderInfo(a.key)?.name ?? a.key;
    const nameB = b.folder?.name ?? b.album?.name ?? externalFolderInfo(b.key)?.name ?? b.key;
    return nameA.localeCompare(nameB) * dir;
  });
}

function mergeFeedGroups(
  primary: readonly FeedGroup[],
  supp: readonly FeedGroup[],
  params: FeedParams,
): FeedGroup[] {
  const l1: SortKey = params.levels[0] ?? 'date';
  const l2: SortKey | undefined = params.levels[1];

  const cloneWithEnrichment = (source: readonly FeedGroup[]): FeedGroup[] =>
    source.map((g) => {
      const enriched = enrichGroupFolder(g, l1);
      if (!l2 || !enriched.subs) {
        return enriched === g ? { ...g } : enriched;
      }
      const subs = enriched.subs.map((s) => {
        const es = enrichGroupFolder(s, l2);
        return es === s ? { ...s } : es;
      });
      if (l2 === 'folder') {
        sortMergedGroups(subs, l2, params, enriched.key);
      }
      return { ...enriched, subs };
    });

  if (supp.length === 0) {
    if (l1 !== 'folder' && l2 !== 'folder') return [...primary];
    const cloned = cloneWithEnrichment(primary);
    return l1 === 'folder' ? sortMergedGroups(cloned, l1, params) : cloned;
  }
  if (primary.length === 0) {
    if (l1 !== 'folder' && l2 !== 'folder') return [...supp];
    const cloned = cloneWithEnrichment(supp);
    return l1 === 'folder' ? sortMergedGroups(cloned, l1, params) : cloned;
  }

  const byKey = new Map<string, FeedGroup>();

  for (const g of cloneWithEnrichment(primary)) {
    byKey.set(g.key, g);
  }

  for (const sg of cloneWithEnrichment(supp)) {
    const existing = byKey.get(sg.key);
    if (!existing) {
      byKey.set(sg.key, sg);
      continue;
    }
    if (l2 && (existing.subs || sg.subs)) {
      const subMap = new Map<string, FeedGroup>();
      for (const s of existing.subs ?? []) {
        subMap.set(s.key, { ...s });
      }
      for (const ss of sg.subs ?? []) {
        const es = subMap.get(ss.key);
        if (es) {
          es.count += ss.count;
          const mergedFolder = resolveFolderInfo(es.key, es.folder ?? ss.folder);
          if (mergedFolder) es.folder = mergedFolder;
          if (!es.album && ss.album) es.album = ss.album;
        } else {
          subMap.set(ss.key, { ...ss });
        }
      }
      const mergedSubs = sortMergedGroups([...subMap.values()], l2, params, existing.key);
      existing.subs = mergedSubs;
      existing.count = mergedSubs.reduce((sum, s) => sum + s.count, 0);
    } else {
      existing.count += sg.count;
    }
    const mergedFolder = resolveFolderInfo(existing.key, existing.folder ?? sg.folder);
    if (mergedFolder) existing.folder = mergedFolder;
    if (!existing.album && sg.album) existing.album = sg.album;
  }

  return sortMergedGroups([...byKey.values()], l1, params);
}

function applySupplementaryItems(emitSummary = true): void {
  if (isExternalMode.value || status.value !== 'ready') return;
  const params = appliedParams.value;
  const supp = buildClientBuckets(props.supplementaryItems ?? [], params);
  supplementaryGroups.value = supp.groups;
  supplementaryByUnit.value = supp.itemsByUnit;
  const merged = mergeFeedGroups(qspaceGroups.value, supp.groups, params);
  groups.value = merged;
  if (emitSummary) {
    emit('summary', merged.reduce((s, g) => s + g.count, 0));
  }
  relayout();
}

function syncExternalFeed(preserveScroll = false): void {
  const raw = props.externalItems ?? [];
  const params = props.params;
  const built = buildClientBuckets(raw, params);

  if (!preserveScroll) {
    clearScrollTimers();
    keptAnchor = null;
    resetScrollToTop();
    layout.value = { rows: [], totalHeight: 0, groupTops: new Map() };
  }

  epoch++;
  wanted = new Map();
  appliedParams.value = params;
  qspaceGroups.value = [];
  qspaceUnits.clear();
  qspaceUnitCount.clear();
  qspaceUnitSegments.clear();
  supplementaryGroups.value = [];
  supplementaryByUnit.value = new Map();
  groups.value = built.groups;
  const nextUnits = new Map<string, MutableUnitState>();
  for (const [uk, list] of built.itemsByUnit) {
    nextUnits.set(uk, unitFromListMutable(list));
  }
  units.value = nextUnits;
  inflight.clear();
  failed.clear();
  pending = null;
  status.value = props.externalLoading && built.groups.length === 0 ? 'loading' : 'ready';
  wasExternalReady = true;
  if (!preserveScroll) firstScreenReadyEmitted = false;
  emit('summary', built.totalFiltered);
  relayout();
  emit('units-loaded');
}

// ----- yandex indexing banner & found-more polling -----

const isUnifiedYandexFeed = computed(
  () => props.externalItems === null && Boolean(props.params.sources?.includes('yandex')),
);
const yandexStatus = ref<FeedYandexStatus | null>(null);
const foundMoreCount = ref(0);
const yandexRetrying = ref(false);
const foundMoreRefreshing = ref(false);
const YANDEX_POLL_MAX_ERRORS = 5;
const YANDEX_NOTICE_DISMISS_STORAGE_KEY = 'qspace.photos.yandexNoticeDismissed';
let appliedSummaryTotal = 0;
let yandexPollTimer: ReturnType<typeof setTimeout> | null = null;
let yandexPollEpoch = 0;
let yandexPollInFlight = false;
let yandexPollConsecutiveErrors = 0;

function yandexNoticeSignature(status: FeedYandexStatus | null): string | null {
  if (!status) return null;
  if (status.state === 'error') return `error:${status.indexed}:${status.lastFullAt ?? ''}`;
  if (status.state === 'indexing') return 'indexing';
  return null;
}

function readDismissedYandexNotice(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(YANDEX_NOTICE_DISMISS_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

function writeDismissedYandexNotice(sig: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (sig) localStorage.setItem(YANDEX_NOTICE_DISMISS_STORAGE_KEY, sig);
    else localStorage.removeItem(YANDEX_NOTICE_DISMISS_STORAGE_KEY);
  } catch {
    /* ignore storage failures */
  }
}

const dismissedYandexNotice = ref<string | null>(readDismissedYandexNotice());
const currentYandexNoticeSig = computed(() => yandexNoticeSignature(yandexStatus.value));

const showYandexNotice = computed(
  () =>
    isUnifiedYandexFeed.value &&
    !showCheckmarks.value &&
    currentYandexNoticeSig.value !== null &&
    dismissedYandexNotice.value !== currentYandexNoticeSig.value,
);

function dismissYandexNotice(): void {
  const sig = currentYandexNoticeSig.value;
  if (!sig) return;
  dismissedYandexNotice.value = sig;
  if (yandexStatus.value?.state === 'error') {
    writeDismissedYandexNotice(sig);
  }
}

function clearDismissedYandexNotice(): void {
  dismissedYandexNotice.value = null;
  writeDismissedYandexNotice(null);
}
const showFoundMoreChip = computed(
  () => isUnifiedYandexFeed.value && foundMoreCount.value > 0 && !showCheckmarks.value,
);
const showYandexStack = computed(() => showYandexNotice.value || showFoundMoreChip.value);
const yandexIndexingLabel = computed(() =>
  t('photosYandexIndexing').replace('{n}', String(yandexStatus.value?.indexed ?? 0)),
);
const yandexFoundMoreLabel = computed(() =>
  t('photosFoundMore').replace('{n}', String(foundMoreCount.value)),
);

function sumFeedGroupCounts(list: readonly FeedGroup[]): number {
  return list.reduce((s, g) => s + g.count, 0);
}

function isDocumentVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

function clearYandexPollTimer(): void {
  if (yandexPollTimer !== null) {
    clearTimeout(yandexPollTimer);
    yandexPollTimer = null;
  }
}

function stopYandexPoll(): void {
  yandexPollEpoch++;
  clearYandexPollTimer();
  yandexPollInFlight = false;
  yandexPollConsecutiveErrors = 0;
}

function resetYandexStatusState(): void {
  stopYandexPoll();
  yandexStatus.value = null;
  foundMoreCount.value = 0;
  yandexRetrying.value = false;
}

function shouldPollYandex(): boolean {
  return isUnifiedYandexFeed.value && yandexStatus.value?.state === 'indexing';
}

function scheduleYandexPoll(): void {
  clearYandexPollTimer();
  if (!shouldPollYandex() || yandexPollInFlight || !isDocumentVisible()) return;
  yandexPollTimer = setTimeout(() => {
    yandexPollTimer = null;
    void pollYandexSummary();
  }, YANDEX_POLL_INTERVAL_MS);
}

function applyPolledSummary(res: { groups: FeedGroup[]; yandex?: FeedYandexStatus }): void {
  yandexPollConsecutiveErrors = 0;
  const nextTotal = sumFeedGroupCounts(res.groups);
  const delta = nextTotal - appliedSummaryTotal;
  foundMoreCount.value = delta > 0 ? delta : 0;
  yandexStatus.value = res.yandex ?? null;
  if (res.yandex?.state === 'ready' || res.yandex?.state === 'disconnected') {
    clearDismissedYandexNotice();
  }
  if (res.yandex?.state === 'indexing') {
    scheduleYandexPoll();
  } else {
    clearYandexPollTimer();
  }
}

async function pollYandexSummary(): Promise<void> {
  if (!shouldPollYandex() || yandexPollInFlight || !isDocumentVisible()) return;
  const params = appliedParams.value;
  if (!params || !params.sources?.includes('yandex')) return;
  const myPollEpoch = yandexPollEpoch;
  const myFeedEpoch = epoch;
  yandexPollInFlight = true;
  try {
    const res = await photosApi.summary(params);
    if (myPollEpoch !== yandexPollEpoch || myFeedEpoch !== epoch || !isUnifiedYandexFeed.value) return;
    applyPolledSummary(res);
  } catch {
    if (myPollEpoch !== yandexPollEpoch || myFeedEpoch !== epoch || !isUnifiedYandexFeed.value) return;
    yandexPollConsecutiveErrors += 1;
    if (yandexPollConsecutiveErrors >= YANDEX_POLL_MAX_ERRORS) {
      clearYandexPollTimer();
      yandexStatus.value = {
        state: 'error',
        indexed: yandexStatus.value?.indexed ?? 0,
        lastFullAt: yandexStatus.value?.lastFullAt ?? null,
      };
    }
  } finally {
    if (myPollEpoch === yandexPollEpoch) {
      yandexPollInFlight = false;
      if (myFeedEpoch === epoch && shouldPollYandex() && yandexPollTimer === null) {
        scheduleYandexPoll();
      }
    }
  }
}

async function retryYandexSummary(): Promise<void> {
  if (!isUnifiedYandexFeed.value || yandexRetrying.value) return;
  const params = appliedParams.value ?? props.params;
  if (!params.sources?.includes('yandex')) return;
  clearDismissedYandexNotice();
  stopYandexPoll();
  const myPollEpoch = yandexPollEpoch;
  const myFeedEpoch = epoch;
  yandexRetrying.value = true;
  try {
    const res = await photosApi.summary(params, { retryYandex: true });
    if (myPollEpoch !== yandexPollEpoch || myFeedEpoch !== epoch || !isUnifiedYandexFeed.value) return;
    applyPolledSummary(res);
  } catch {
    // Keep error banner visible so the user can retry again.
  } finally {
    if (myPollEpoch === yandexPollEpoch) {
      yandexRetrying.value = false;
    }
  }
}

async function onFoundMoreRefresh(): Promise<void> {
  if (foundMoreRefreshing.value) return;
  foundMoreRefreshing.value = true;
  try {
    await refresh();
  } finally {
    foundMoreRefreshing.value = false;
  }
}

function onVisibilityChange(): void {
  if (!isDocumentVisible()) {
    clearYandexPollTimer();
    return;
  }
  if (shouldPollYandex() && yandexPollTimer === null && !yandexPollInFlight) {
    scheduleYandexPoll();
  }
}

watch(isUnifiedYandexFeed, (active) => {
  if (!active) {
    resetYandexStatusState();
  }
});

async function refresh(): Promise<void> {
  stopYandexPoll();
  if (props.externalItems !== null) {
    resetYandexStatusState();
    thumbFailed.clear();
    thumbFallbackHashes.clear();
    largerThumbs.clear();
    visibleTaskItems = new Map();
    thumbScheduler.reset();
    syncExternalFeed(wasExternalReady);
    emit('external-refresh');
    return;
  }
  wasExternalReady = false;
  const my = ++epoch;
  const old = layout.value;
  let anchor: Anchor | null = old.rows.length > 0 && !(leadPx() && rowsScrollTop() <= 0)
    ? anchorAt(old.rows, rowsScrollTop(), STICKY_OFFSET)
    : null;
  let anchorItem: FeedItem | null = null;
  if (anchor) {
    anchorItem = findItem(anchor.fileId);
    keptAnchor = { anchor, item: anchorItem };
  } else if (keptAnchor) {
    anchor = keptAnchor.anchor;
    anchorItem = keptAnchor.item ?? findItem(anchor.fileId);
  }
  const params: FeedParams =
    props.params.sources && props.params.sources.length > 0
      ? props.params
      : { ...props.params, sources: ['qspace'] };

  if (groups.value.length === 0) status.value = 'loading';
  try {
    const res = await photosApi.summary(params);
    if (my !== epoch) return;
    epoch++;
    wanted = new Map();
    appliedParams.value = params;
    appliedSummaryTotal = sumFeedGroupCounts(res.groups);
    foundMoreCount.value = 0;
    yandexRetrying.value = false;
    if (params.sources?.includes('yandex') && res.yandex) {
      yandexStatus.value = res.yandex;
      if (res.yandex.state === 'ready' || res.yandex.state === 'disconnected') {
        clearDismissedYandexNotice();
      }
      if (res.yandex.state === 'indexing') {
        scheduleYandexPoll();
      }
    } else {
      yandexStatus.value = null;
    }
    qspaceGroups.value = res.groups;
    recordQSpaceUnits(res.groups);
    const supp = buildClientBuckets(props.supplementaryItems ?? [], params);
    supplementaryGroups.value = supp.groups;
    supplementaryByUnit.value = supp.itemsByUnit;
    units.value = new Map();
    const mergedGroups = mergeFeedGroups(res.groups, supp.groups, params);
    groups.value = mergedGroups;
    inflight.clear();
    failed.clear();
    thumbFailed.clear();
    thumbFallbackHashes.clear();
    largerThumbs.clear();
    visibleTaskItems = new Map();
    thumbScheduler.reset();
    status.value = 'ready';
    pending = null;
    firstScreenReadyEmitted = false;
    emit('summary', mergedGroups.reduce((s, g) => s + g.count, 0));
    if (anchor && mergedGroups.length > 0) {
      const targetList = targetUnits(anchor, anchorItem, mergedGroups, params);
      if (targetList.length > 0) pending = { anchor, units: targetList, pages: 0 };
    }
    relayout();
    const first = pending?.units[0];
    if (first) {
      const top = layout.value.groupTops.get(unitKey(first.group, first.sub));
      if (top !== undefined) {
        setScroll(top);
      }
      const targetChunk =
        pending!.anchor.fileId === '' && pending!.anchor.unitIndex !== undefined
          ? Math.floor(pending!.anchor.unitIndex / FEED_CHUNK_SIZE)
          : 0;
      for (const u of pending!.units) void loadChunk(u.group, u.sub, targetChunk);
    }
  } catch {
    if (my === epoch) status.value = 'error';
  }
}

function resolvePending(): void {
  const p = pending;
  if (!p) return;
  for (const u of p.units) {
    const key = unitKey(u.group, u.sub);
    const total = qspaceUnitCount.get(key) ?? unitCount.get(key) ?? 0;
    const nChunks = totalChunksFor(total);
    if (p.anchor.fileId === '' && p.anchor.unitIndex !== undefined) {
      const targetChunk = Math.min(Math.max(0, nChunks - 1), Math.floor(p.anchor.unitIndex / FEED_CHUNK_SIZE));
      const ck = chunkKey(key, targetChunk);
      if (failed.has(ck)) {
        pending = null;
        return;
      }
      if (!units.value.get(key)?.chunks.has(targetChunk)) {
        void loadChunk(u.group, u.sub, targetChunk);
        return;
      }
      continue;
    }
    const uState = units.value.get(key);
    let found = false;
    if (uState) {
      for (const list of uState.chunks.values()) {
        if (list.some((i) => i.fileId === p.anchor.fileId)) {
          found = true;
          break;
        }
      }
    }
    if (!found) {
      let nextChunk = -1;
      for (let c = 0; c < nChunks; c++) {
        const ck = chunkKey(key, c);
        if (failed.has(ck)) {
          pending = null;
          return;
        }
        if (!uState?.chunks.has(c)) {
          nextChunk = c;
          break;
        }
      }
      if (nextChunk >= 0 && p.pages < MAX_PENDING_PAGES) {
        p.pages++;
        void loadChunk(u.group, u.sub, nextChunk);
        return;
      }
    }
  }
  pending = null;
  applyAnchor(p.anchor);
}

function cancelPending(): void {
  pending = null;
}

// ----- scrolling & Ctrl+wheel zoom -----

let jumpTimer: ReturnType<typeof setTimeout> | null = null;
let scrollRaf = 0;
let flushedScrollTop = 0;
let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null;
let lastScrollTime = 0;
let scrollDirection: 1 | -1 = 1;

function clearScrollTimers(): void {
  if (scrollIdleTimer !== null) {
    clearTimeout(scrollIdleTimer);
    scrollIdleTimer = null;
  }
  if (scrollRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(scrollRaf);
    scrollRaf = 0;
  }
}

function flushScrollFrame(): void {
  flushedScrollTop = lastScrollTop;
  scrollTop.value = rowsScrollTop();
  maybeEmitReachEnd();
}

function onScroll(): void {
  const el = scroller.value;
  if (!el) return;
  if (sizer.value && sizer.value.clientWidth === 0) return;
  const nextTop = el.scrollTop;
  const delta = nextTop - lastScrollTop;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const dt = lastScrollTime > 0 && now > lastScrollTime ? now - lastScrollTime : 16;
  const velocity = Math.abs(delta) / dt;
  lastScrollTime = now;
  if (delta > 0) scrollDirection = 1;
  else if (delta < 0) scrollDirection = -1;
  lastScrollTop = nextTop;

  if (isProgrammaticScroll) {
    scrubWakeTop = nextTop;
  } else if (Math.abs(nextTop - scrubWakeTop) > 2) {
    scrubWakeTop = nextTop;
    scrubActivity.value += 1;
  }

  if (isProgrammaticScroll) {
    if (programmaticScrollTarget !== null && Math.abs(nextTop - programmaticScrollTarget) <= 2) {
      clearProgrammaticScrollGuard();
      onHeadroomScroll.reset(nextTop);
    } else {
      // User (or external scroll) moved to a different position than the programmatic target.
      clearProgrammaticScrollGuard();
      onHeadroomScroll(nextTop);
    }
  } else {
    onHeadroomScroll(nextTop);
  }

  syncThumbScheduler(velocity, now);

  if (Math.abs(delta) > rowHeight.value * 1.5) {
    if (scrollIdleTimer !== null) clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => {
      scrollIdleTimer = null;
      if (jumpTimer === null) ensureLoaded();
      syncThumbScheduler(0);
    }, SCROLL_IDLE_DEBOUNCE_MS);
  } else if (scrollIdleTimer === null) {
    if (jumpTimer === null) ensureLoaded();
  }

  if (typeof requestAnimationFrame !== 'function') {
    flushScrollFrame();
    return;
  }

  if (!scrollRaf) {
    flushScrollFrame();
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (lastScrollTop !== flushedScrollTop) {
        flushScrollFrame();
      }
    });
  }
}

function onWheel(e: WheelEvent): void {
  cancelPending();
  if (!e.ctrlKey && !e.metaKey) {
    if (Math.abs(e.deltaY) > 0) {
      held = null;
      zoomLayers.clear();
      clearProgrammaticScrollGuard();
    }
    return;
  }
  e.preventDefault();
  zoomFocal = { x: e.clientX, y: e.clientY };
  const step = -e.deltaY * (Math.abs(e.deltaY) < 20 ? 1.8 : 0.35);
  const minH = effectiveMinRowHeight.value;
  const base = Math.max(minH, rowHeight.value);
  prefs.setPhotoTileH(Math.max(minH, base + step));
  emit('zoom', prefs.photoTileH.value);
}

function estimateColumnsForTileH(tileH: number): number {
  return estimateColumnsForTileHeight(tileH, width.value, GALLERY_WALL_GAP, MAX_TILES_PER_ROW);
}

const pinchHudVisible = ref(false);
const pinchHudCols = ref(2);
let pinchHudTimer: ReturnType<typeof setTimeout> | null = null;
let pinchCurrentCols = 2;

const pinchHudLabel = computed(() => (
  locale.value === 'ru' ? `${pinchHudCols.value} в ряд` : `${pinchHudCols.value} per row`
));

function clearPinchHudTimer(): void {
  if (pinchHudTimer !== null) {
    clearTimeout(pinchHudTimer);
    pinchHudTimer = null;
  }
}

const pinchZoom = usePinchGridZoom(scroller, {
  onPinchStart: () => {
    touchDragSelect.cancel();
    cancelPending();
    stopMarquee?.();
    clearPinchHudTimer();
    const startH = Math.max(effectiveMinRowHeight.value, rowHeight.value);
    pinchCurrentCols = estimateColumnsForTileH(startH);
    pinchHudCols.value = pinchCurrentCols;
    pinchHudVisible.value = true;
  },
  onStep: (direction, center) => {
    const minH = effectiveMinRowHeight.value;
    const minCols = Math.max(1, estimateColumnsForTileH(GALLERY_TILE_MAX_H));
    const maxCols = Math.max(minCols, estimateColumnsForTileH(minH));
    const nextCols = Math.max(minCols, Math.min(maxCols, pinchCurrentCols - direction));
    if (nextCols === pinchCurrentCols) return;
    pinchCurrentCols = nextCols;
    pinchHudCols.value = nextCols;
    const nextH = tileHeightForColumns(nextCols, width.value, GALLERY_WALL_GAP, minH, GALLERY_TILE_MAX_H);
    if (nextH !== prefs.photoTileH.value) {
      zoomFocal = center;
      prefs.setPhotoTileH(nextH);
      emit('zoom', prefs.photoTileH.value);
    }
  },
  onPinchEnd: () => {
    clearPinchHudTimer();
    pinchHudTimer = setTimeout(() => {
      pinchHudTimer = null;
      pinchHudVisible.value = false;
    }, 550);
  },
});

function onJump(key: string, frac: number): void {
  const entry = groupTopList.value.find((g) => g.key === key);
  if (!entry) return;
  pending = null;
  setScroll(entry.top + frac * entry.height - 8);
  if (jumpTimer !== null) clearTimeout(jumpTimer);
  jumpTimer = setTimeout(() => {
    jumpTimer = null;
    ensureLoaded();
  }, JUMP_DEBOUNCE_MS);
}

const EMPTY_ROWS: Row[] = [];
const visible = computed(() =>
  layout.value.rows.length === 0
    ? EMPTY_ROWS
    : visibleRows(layout.value.rows, scrollTop.value, viewportH.value, effectiveOverscan.value),
);

const stuck = computed(() => {
  const list = h1Rows.value;
  const st = scrollTop.value;
  const topBarH = TOP_BAR_H + (props.topInset ?? 0);
  const stickY = effectiveHeadroomHidden.value ? 0 : topBarH;
  // `st` is already counted from the first row (the head is taken off).
  const threshold = st - (topBarH - stickY);
  let lo = 0;
  let hi = list.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.top < threshold) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (idx < 0) return null;
  const row = list[idx]!;
  const next = list[idx + 1];
  const offset = next ? Math.min(0, next.top - threshold - H1_HEIGHT) : 0;
  return { row, offset };
});

const scrubGroups = computed<ScrubGroup[]>(() =>
  groups.value.map((g) => {
    const title = headInfo.get(g.key)?.title ?? g.key;
    const year = level1.value === 'date' ? parseDateKey(g.key)?.year : undefined;
    return { key: g.key, count: g.count, label: title, short: year !== undefined ? String(year) : null };
  }),
);

const scrubCurrent = computed(() => {
  const list = groupTopList.value;
  if (list.length === 0) return null;
  const line = scrollTop.value + 10;
  let idx = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i]!.top <= line) idx = i;
    else break;
  }
  const g = list[idx]!;
  return { key: g.key, frac: Math.min(Math.max((line - g.top) / g.height, 0), 1) };
});

/** A floating thumb on a feed of two screens or less is noise: plain scrolling is enough. */
const scrubWorthIt = computed(() => viewportH.value <= 0 || layout.value.totalHeight > viewportH.value * 2.5);

function hoverLabel(key: string, frac: number): string {
  const base = headInfo.get(key)?.title ?? key;
  const p = appliedParams.value;
  if (level1.value !== 'date' || p.period !== 'year') return base;
  let month: number | null = null;
  const useDirectUnit =
    !hasClientFilterComputed.value &&
    (isExternalMode.value || !supplementaryByUnit.value.has(key));
  let it: FeedItem | undefined;
  if (useDirectUnit) {
    const u = units.value.get(key);
    if (u && u.count > 0) {
      const idx = Math.min(u.count - 1, Math.max(0, Math.floor(frac * u.count)));
      const chunk = u.chunks.get(Math.floor(idx / FEED_CHUNK_SIZE));
      it = chunk?.[idx % FEED_CHUNK_SIZE];
    }
  } else {
    const list = filteredItemsMap.value.get(key);
    if (list && list.length > 0) {
      it = list[Math.min(list.length - 1, Math.max(0, Math.floor(frac * list.length)))];
    }
  }
  if (it) {
    const m = /^\d{4}-(\d{2})/.exec(it.localTakenAt ?? it.takenAt ?? '');
    if (m) month = Number(m[1]) - 1;
  }
  if (month === null) {
    const desc = p.sort.find((s) => s.key === 'date')?.desc ?? true;
    const idx = Math.min(11, Math.max(0, Math.floor(frac * 12)));
    month = desc ? 11 - idx : idx;
  }
  return `${monthName(month, locale.value)} ${base}`;
}

// ----- tiles -----

const EMPTY_CAPTION: string[] = [];
let tileCaptionCache = new WeakMap<FeedItem, string[]>();
let tileLabelCache = new WeakMap<FeedItem, string>();

function resetTileCaptionCache(): void {
  tileCaptionCache = new WeakMap<FeedItem, string[]>();
}

function tileCaption(item: FeedItem): string[] {
  if (props.captionOnTile.length === 0) return EMPTY_CAPTION;
  // Touch reactive dependencies so Vue keeps tracking them even on WeakMap hits.
  void folderNames.size;
  void albumNames.value;
  const cached = tileCaptionCache.get(item);
  if (cached !== undefined) return cached;
  const out: string[] = [];
  for (const key of props.captionOnTile) {
    if (key === 'folder') {
      const name = item.folderId ? folderNames.get(item.folderId) : t('photosFolderRoot');
      if (name) out.push(name);
    } else if (key === 'album') {
      const names = item.albumIds
        .map((id) => albumNames.value.get(id))
        .filter((n): n is string => !!n);
      if (names.length > 0) out.push(names.join(', '));
    } else if (key === 'size') {
      out.push(formatFileSize(item.bytes));
    } else if (key === 'access') {
      if (item.share) {
        out.push(item.share.ownerName ? `${t('photosSharedLabel')} · ${item.share.ownerName}` : t('photosSharedLabel'));
      }
    }
  }
  tileCaptionCache.set(item, out);
  return out;
}

function tileLabel(item: FeedItem): string {
  const cached = tileLabelCache.get(item);
  if (cached !== undefined) return cached;
  const day = groupKeysForItem(item, 'date', 'day')[0];
  const label = day ? `${item.name}, ${dateGroupTitle(day, 'day', locale.value)}` : item.name;
  tileLabelCache.set(item, label);
  return label;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function clearTileFadeTimer(fileId: string): void {
  const timer = tileFadeTimers.get(fileId);
  if (timer !== undefined) {
    clearTimeout(timer);
    tileFadeTimers.delete(fileId);
  }
}

function clearAllTileFadeTimers(): void {
  for (const timer of tileFadeTimers.values()) clearTimeout(timer);
  tileFadeTimers.clear();
}

function settleTileImg(fileId: string): void {
  clearTileFadeTimer(fileId);
  if (!loadedTileImgIds.has(fileId)) return;
  if (settledTileImgIds.has(fileId)) return;
  settledTileImgIds.add(fileId);
  while (settledTileImgIds.size > MAX_LOADED_TILE_IMG_IDS) {
    const oldest = settledTileImgIds.values().next().value;
    if (oldest === undefined) break;
    settledTileImgIds.delete(oldest);
  }
}

function markTileImgLoaded(fileId: string): void {
  if (loadedTileImgIds.has(fileId)) return;
  loadedTileImgIds.add(fileId);
  while (loadedTileImgIds.size > MAX_LOADED_TILE_IMG_IDS) {
    const oldest = loadedTileImgIds.values().next().value;
    if (oldest === undefined) break;
    loadedTileImgIds.delete(oldest);
    settledTileImgIds.delete(oldest);
    clearTileFadeTimer(oldest);
  }
  if (prefersReducedMotion()) {
    settleTileImg(fileId);
    return;
  }
  clearTileFadeTimer(fileId);
  tileFadeTimers.set(
    fileId,
    setTimeout(() => {
      settleTileImg(fileId);
    }, THUMB_FADE_SETTLE_MS),
  );
}

const rawFallbackThumbs = reactive(new Map<string, string | null>());
const rawFallbackFetching = new Set<string>();

function localPreviewSrcFor(item: FeedItem): string | null {
  const cached = getLocalPreview({
    fileId: item.fileId,
    hash: item.hash,
    name: item.name,
    bytes: item.bytes,
  });
  return cached?.thumbUrl || cached?.fullUrl || null;
}

function canUseRawUnprocessedFallback(item: FeedItem): boolean {
  if (item.processed) return false;
  if (isExternalOnlyThumb(item) || item.fileId.startsWith('yandex:')) return false;
  if (isPhotosMock()) return false;
  return isBrowserDecodableImage({ name: item.name, mime: item.mime, kind: item.kind });
}

function isExternalOnlyThumb(item: FeedItem): boolean {
  return item.source === 'yandex' || (hasExplicitPreview(item) && !item.processed);
}

function rawTileThumbSrc(item: FeedItem): string | null {
  if (thumbFailed.has(item.fileId)) return null;
  if (!item.processed) {
    const local = localPreviewSrcFor(item);
    if (local) return local;
  }
  if (!thumbFallbackHashes.has(item.hash)) {
    const direct = thumbSrcFor(item);
    if (direct) return direct;
  }
  if (isExternalOnlyThumb(item)) return null;
  if (!item.processed) {
    return rawFallbackThumbs.get(item.fileId) ?? null;
  }
  return thumbs.get(item.hash) ?? localPreviewSrcFor(item) ?? null;
}

function tileThumbSrc(item: FeedItem): string | null {
  void thumbGrantVersion.value;
  if (thumbFailed.has(item.fileId)) return null;
  const local = localPreviewSrcFor(item);
  if (local && !item.processed) return local;
  if (!thumbScheduler.isGranted(item.fileId)) return null;
  return rawTileThumbSrc(item);
}

function isThumbUnavailable(item: FeedItem): boolean {
  if (thumbFailed.has(item.fileId)) return true;
  if (localPreviewSrcFor(item)) return false;
  if (isExternalOnlyThumb(item)) return !thumbSrcFor(item);
  if (canUseRawUnprocessedFallback(item)) {
    return rawFallbackThumbs.get(item.fileId) === null;
  }
  return !item.processed && !thumbSrcFor(item);
}

function tilePlaceholderStyle(item: FeedItem): Record<string, string> | undefined {
  if (isThumbUnavailable(item)) return undefined;
  const url = thumbhashDataUrl(item.thumbhash);
  if (!url) return undefined;
  return {
    backgroundImage: `url(${url})`,
    backgroundSize: 'cover',
  };
}

function isRowInViewport(row: Row): boolean {
  return row.top < scrollTop.value + viewportH.value && row.top + row.height > scrollTop.value;
}

function tileNoReferrer(item: FeedItem): boolean {
  return Boolean((item as ExternalFeedItem).noReferrer);
}

function canRequestThumb(item: FeedItem): boolean {
  if (thumbFailed.has(item.fileId)) return false;
  if (localPreviewSrcFor(item)) return true;
  if (thumbSrcFor(item)) return true;
  if (isExternalOnlyThumb(item)) return false;
  if (canUseRawUnprocessedFallback(item)) return true;
  return Boolean(item.processed);
}

function requestGrantedThumbs(): void {
  for (const [fileId, item] of visibleTaskItems) {
    if (thumbFailed.has(fileId)) continue;
    if (!thumbScheduler.isGranted(fileId)) continue;
    if (!item.processed) {
      if (localPreviewSrcFor(item)) continue;
      void hydrateLocalPreview({
        fileId: item.fileId,
        hash: item.hash,
        name: item.name,
        bytes: item.bytes,
      });
      if (!thumbFallbackHashes.has(item.hash) && thumbSrcFor(item)) continue;
      if (canUseRawUnprocessedFallback(item)) {
        if (rawFallbackThumbs.has(fileId) || rawFallbackFetching.has(fileId)) continue;
        rawFallbackFetching.add(fileId);
        driveApi
          .getDownloadLink(fileId)
          .then((link) => {
            rawFallbackFetching.delete(fileId);
            rawFallbackThumbs.set(fileId, withInlineParam(resolveDownloadUrl(link.url)));
          })
          .catch(() => {
            rawFallbackFetching.delete(fileId);
            if (!thumbScheduler.isGranted(fileId)) return;
            const outcome = thumbScheduler.onError(fileId);
            if (outcome === 'retry') {
              rawFallbackThumbs.delete(fileId);
            } else {
              thumbFailed.add(fileId);
              rawFallbackThumbs.set(fileId, null);
              checkFirstScreenReady();
            }
          });
      }
      continue;
    }
    if (!thumbFallbackHashes.has(item.hash) && thumbSrcFor(item)) continue;
    if (isExternalOnlyThumb(item)) continue;
    if (thumbs.get(item.hash) || thumbFetching.has(item.hash)) continue;
    thumbFetching.add(item.hash);
    const hash = item.hash;
    renditionUrl(hash, 'thumbnail')
      .then((u) => {
        thumbFetching.delete(hash);
        thumbs.set(hash, u);
      })
      .catch(() => {
        thumbFetching.delete(hash);
        if (!thumbScheduler.isGranted(fileId)) return;
        const outcome = thumbScheduler.onError(fileId);
        if (outcome === 'retry') {
          invalidateRenditionToken(hash);
          thumbs.delete(hash);
        } else {
          thumbFailed.add(fileId);
          thumbs.set(hash, null);
          checkFirstScreenReady();
        }
      });
  }
}

function checkFirstScreenReady(): void {
  if (firstScreenReadyEmitted) return;
  if (status.value !== 'ready') return;
  if (props.supplementaryLoading && groups.value.length === 0) return;
  if (layout.value.rows.length === 0) {
    if (groups.value.length === 0) {
      firstScreenReadyEmitted = true;
      emit('first-screen-ready');
    }
    return;
  }
  if (viewportH.value <= 0) return;
  const vTop = rowsScrollTop();
  const vBottom = vTop + viewportH.value;
  const candidates = visibleRows(layout.value.rows, vTop, viewportH.value, 0);
  for (const row of candidates) {
    if (!(row.top < vBottom && row.top + row.height > vTop)) continue;
    if (row.kind === 'placeholder' || (row.chunkIndexes && row.chunkIndexes.length > 0)) {
      const uk = unitKey(row.groupKey, row.subKey);
      const missingChunks = row.chunkIndexes ?? [0];
      for (const c of missingChunks) {
        if (!failed.has(chunkKey(uk, c))) return;
      }
    }
    if (row.kind === 'tiles' && row.tiles) {
      for (const tl of row.tiles) {
        if (
          !loadedTileImgIds.has(tl.item.fileId) &&
          !isThumbUnavailable(tl.item) &&
          (tl.item.processed || Boolean(localPreviewSrcFor(tl.item)))
        ) {
          return;
        }
      }
    }
  }
  firstScreenReadyEmitted = true;
  emit('first-screen-ready');
}

function syncThumbScheduler(
  velocityPxPerMs = 0,
  now = typeof performance !== 'undefined' ? performance.now() : Date.now(),
): void {
  const rows =
    layout.value.rows.length === 0
      ? EMPTY_ROWS
      : visibleRows(layout.value.rows, rowsScrollTop(), viewportH.value, effectiveOverscan.value);
  const tasks: ThumbTask[] = [];
  const nextItems = new Map<string, FeedItem>();
  for (const row of rows) {
    if (row.kind !== 'tiles' || !row.tiles) continue;
    const top = row.top;
    const bottom = row.top + row.height;
    for (const tl of row.tiles) {
      if (!canRequestThumb(tl.item)) continue;
      if (nextItems.has(tl.item.fileId)) continue;
      nextItems.set(tl.item.fileId, tl.item);
      tasks.push({ id: tl.item.fileId, top, bottom });
    }
  }
  visibleTaskItems = nextItems;
  thumbScheduler.update({
    tasks,
    viewportTop: rowsScrollTop(),
    viewportBottom: rowsScrollTop() + viewportH.value,
    direction: scrollDirection,
    velocityPxPerMs,
    now,
  });
  requestGrantedThumbs();
  if (softWall.value && Math.abs(velocityPxPerMs) < LARGER_MAX_VELOCITY) {
    for (const item of nextItems.values()) requestLargerThumb(item);
  }
}

function onThumbBeforeUnmount(vnode: { el?: unknown }): void {
  const el = vnode.el as HTMLImageElement | null | undefined;
  if (!el || typeof el.getAttribute !== 'function') return;
  const fileId = el.closest?.('[data-file-id]')?.getAttribute('data-file-id');
  if (fileId && !loadedTileImgIds.has(fileId)) {
    el.removeAttribute('src');
  }
}

function syncCompletedTileImgs(): void {
  const sc = scroller.value;
  if (!sc) return;
  const imgs = sc.querySelectorAll<HTMLImageElement>('img.pf-img:not(.is-loaded)');
  if (imgs.length === 0) return;
  let anyLoaded = false;
  for (const el of imgs) {
    if (!el.complete || el.naturalWidth <= 0) continue;
    const fileId = el.closest('[data-file-id]')?.getAttribute('data-file-id');
    if (!fileId || loadedTileImgIds.has(fileId)) continue;
    markTileImgLoaded(fileId);
    const item = visibleTaskItems.get(fileId) ?? findItem(fileId);
    if (item) requestLargerThumb(item);
    thumbScheduler.onLoaded(fileId);
    anyLoaded = true;
  }
  if (anyLoaded) checkFirstScreenReady();
}

/** Tiles that fly by do not need it. */
const LARGER_MAX_VELOCITY = 1.5;

function setLargerThumb(fileId: string, url: string | null): void {
  largerThumbs.set(fileId, url);
  if (largerThumbs.size > MAX_LOADED_TILE_IMG_IDS) largerThumbs.delete(largerThumbs.keys().next().value as string);
}

/** Only after the small one: the first screen must not wait for the larger pictures. */
function requestLargerThumb(item: FeedItem): void {
  const { fileId, hash } = item;
  if (!softWall.value || largerThumbs.has(fileId) || largerFetching.has(fileId) || !loadedTileImgIds.has(fileId)) return;
  if (isExternalOnlyThumb(item)) {
    const small = thumbSrcFor(item);
    setLargerThumb(fileId, small && largerPictureUrl(small));
    return;
  }
  if (!item.processed || isPhotosMock()) return;
  largerFetching.add(fileId);
  renditionUrl(hash, 'preview')
    .then((url) => setLargerThumb(fileId, url), () => undefined)
    .finally(() => largerFetching.delete(fileId));
}

function onLargerThumbError(item: FeedItem): void {
  invalidateRenditionToken(item.hash);
  setLargerThumb(item.fileId, null);
}

watch(softWall, (now) => {
  if (!now) return;
  for (const item of visibleTaskItems.values()) requestLargerThumb(item);
});

/** T-045: show vector format tile for unprocessed/failed gallery items instead of an empty gray box. */
function showGalleryFormatFallback(item: FeedItem): boolean {
  return isThumbUnavailable(item);
}

function onThumbLoad(_e: Event, item: FeedItem): void {
  markTileImgLoaded(item.fileId);
  requestLargerThumb(item);
  thumbScheduler.onLoaded(item.fileId);
  checkFirstScreenReady();
}

function onThumbTransitionEnd(e: TransitionEvent, item: FeedItem): void {
  if (e.propertyName && e.propertyName !== 'opacity') return;
  settleTileImg(item.fileId);
}

function onThumbError(item: FeedItem): void {
  loadedTileImgIds.delete(item.fileId);
  settledTileImgIds.delete(item.fileId);
  clearTileFadeTimer(item.fileId);
  if (!thumbScheduler.isGranted(item.fileId)) return;
  const outcome = thumbScheduler.onError(item.fileId);
  if (isExternalOnlyThumb(item)) {
    if (outcome === 'failed') {
      thumbFailed.add(item.fileId);
      checkFirstScreenReady();
    }
    return;
  }
  if (outcome === 'retry') {
    thumbFallbackHashes.add(item.hash);
    invalidateRenditionToken(item.hash);
    thumbs.delete(item.hash);
    thumbFetching.delete(item.hash);
  } else {
    thumbFailed.add(item.fileId);
    thumbs.set(item.hash, null);
    checkFirstScreenReady();
  }
}

function toggleOne(item: FeedItem): void {
  emit('toggle-select', [item.fileId], !props.selected.has(item.fileId));
}

function rangeIdsBetween(fromId: string, toId: string): string[] {
  const list = orderedItems();
  const a = list.findIndex((i) => i.fileId === fromId);
  const b = list.findIndex((i) => i.fileId === toId);
  if (a < 0 || b < 0) return [toId];
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  return list.slice(lo, hi + 1).map((i) => i.fileId);
}

function onTileClick(e: MouseEvent, item: FeedItem): void {
  if (touchDragSelect.consumeSwallowNextClick()) return;
  if (Date.now() - lastMarqueeTs < 180) return;
  if (pinchZoom.isRecentlyPinched()) return;

  if ((e.target as HTMLElement | null)?.closest('[data-chk]')) {
    toggleOne(item);
    return;
  }

  if (isTouchInteraction(e)) {
    if (props.selected.size >= 1) {
      const next = new Set(props.selected);
      if (next.has(item.fileId)) next.delete(item.fileId);
      else next.add(item.fileId);
      selectionAnchorId.value = item.fileId;
      emit('set-selection', [...next]);
      emitQSpaceHaptic('selection');
    } else {
      selectionAnchorId.value = item.fileId;
      emit('open', item);
      emit('focus-photo', item);
      emit('activate', item);
    }
    return;
  }

  if (e.shiftKey) {
    const anchor = selectionAnchorId.value ?? props.current ?? [...props.selected][0] ?? item.fileId;
    const range = rangeIdsBetween(anchor, item.fileId);
    const next = e.ctrlKey || e.metaKey
      ? [...new Set([...props.selected, ...range])]
      : range;
    emit('set-selection', next);
    emit('open', item);
    emit('focus-photo', item);
    return;
  }

  if (e.ctrlKey || e.metaKey) {
    const next = new Set(props.selected);
    if (next.size === 0 && props.current && props.current !== item.fileId) {
      next.add(props.current);
    }
    if (next.has(item.fileId)) next.delete(item.fileId);
    else next.add(item.fileId);
    selectionAnchorId.value = item.fileId;
    emit('set-selection', [...next]);
    emit('open', item);
    emit('focus-photo', item);
    return;
  }

  // Calm single click: focus ring (is-current) WITHOUT green checkmark, preserves scroll!
  selectionAnchorId.value = item.fileId;
  if (props.selected.size > 0) {
    emit('set-selection', []);
  }
  emit('open', item);
  emit('focus-photo', item);
}

function onTileDblClick(e: MouseEvent, item: FeedItem): void {
  if (pinchZoom.isRecentlyPinched()) return;
  if (isTouchInteraction(e)) return;
  if ((e.target as HTMLElement | null)?.closest('[data-chk]')) return;
  emit('activate', item);
}

function onTileContextMenu(e: MouseEvent, item: FeedItem): void {
  if (e.defaultPrevented) return;
  e.preventDefault();
  if (!props.selected.has(item.fileId) && props.selected.size < 2) {
    selectionAnchorId.value = item.fileId;
    emit('open', item);
    emit('focus-photo', item);
  }
  emit('contextmenu', e, item);
}

function onTileKeydown(e: KeyboardEvent, item: FeedItem): void {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const list = orderedItems();
  const idx = list.findIndex((x) => x.fileId === item.fileId);
  if (idx < 0) return;
  const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
  const next = list[idx + delta];
  if (!next) return;
  e.preventDefault();

  if (e.shiftKey) {
    const anchor = selectionAnchorId.value ?? item.fileId;
    selectionAnchorId.value = anchor;
    emit('set-selection', rangeIdsBetween(anchor, next.fileId));
  } else {
    selectionAnchorId.value = next.fileId;
  }
  emit('open', next);
  emit('focus-photo', next);
  void nextTick(() => {
    const safe = next.fileId.replace(/"/g, '');
    scroller.value?.querySelector<HTMLElement>(`[data-file-id="${safe}"]`)?.focus();
  });
}

// ----- marquee selection -----

let stopMarquee: (() => void) | null = null;

function onScrollerPointerDown(e: PointerEvent): void {
  cancelPending();
  if (pinchZoom.isPinching.value || pinchZoom.isRecentlyPinched()) return;
  if (e.button !== 0 || isTouchInteraction(e)) return;
  const target = e.target as HTMLElement | null;
  if (!target) return;
  // Clicking on an already selected tile allows HTML5 Group DnD instead of marquee.
  if (hasMultiSelect.value && target.closest('.pf-tile.is-checked') && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    return;
  }
  if (target.closest('button, a, input, [data-chk], .pgh-pick, .pf-share-bar')) return;

  const sc = scroller.value;
  if (!sc) return;
  stopMarquee?.();
  e.stopPropagation();

  // Prevent browser native text selection on empty space / sizer / header background
  // so Drag 1 never creates a text selection and Drag 2 never triggers pointercancel.
  const onTile = Boolean(target.closest('.pf-tile'));
  if (!onTile) {
    e.preventDefault();
    sc.focus?.({ preventScroll: true });
  }
  window.getSelection?.()?.removeAllRanges();

  const sx = e.clientX;
  const sy = e.clientY;
  const pointerId = e.pointerId;
  const additive = e.shiftKey || e.ctrlKey || e.metaKey;
  const baseSelection = additive ? new Set(props.selected) : new Set<string>();
  let dragging = false;
  let capturedPointerId: number | null = null;
  let lastEmittedKey = [...props.selected].join('\0');

  const onMove = (ev: PointerEvent) => {
    const dx = ev.clientX - sx;
    const dy = ev.clientY - sy;
    if (!dragging && Math.hypot(dx, dy) <= 4) return;
    if (!dragging) {
      dragging = true;
      isMarqueeActive.value = true;
      window.getSelection?.()?.removeAllRanges();
      try {
        sc.setPointerCapture?.(pointerId);
        capturedPointerId = pointerId;
      } catch {
        // Ignore capture errors in jsdom or synthetic events
      }
    }
    const x1 = Math.min(sx, ev.clientX);
    const y1 = Math.min(sy, ev.clientY);
    const x2 = Math.max(sx, ev.clientX);
    const y2 = Math.max(sy, ev.clientY);
    marqueeRect.value = { left: x1, top: y1, width: x2 - x1, height: y2 - y1 };

    const next = new Set(baseSelection);
    sc.querySelectorAll<HTMLElement>('[data-file-id]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!(r.right < x1 || r.left > x2 || r.bottom < y1 || r.top > y2)) {
        const fid = el.getAttribute('data-file-id');
        if (fid) next.add(fid);
      }
    });
    const nextArr = [...next];
    const nextKey = nextArr.join('\0');
    if (nextKey !== lastEmittedKey) {
      lastEmittedKey = nextKey;
      emit('set-selection', nextArr);
    }
  };

  const cleanup = () => {
    marqueeRect.value = null;
    isMarqueeActive.value = false;
    if (capturedPointerId !== null) {
      try {
        if (!sc.hasPointerCapture || sc.hasPointerCapture(capturedPointerId)) {
          sc.releasePointerCapture?.(capturedPointerId);
        }
      } catch {
        // Ignore release errors
      }
      capturedPointerId = null;
    }
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (stopMarquee === cleanup) stopMarquee = null;
  };

  const onUp = () => {
    cleanup();
    if (dragging) {
      lastMarqueeTs = Date.now();
    } else if (!target.closest('[data-file-id]') && !additive && props.selected.size > 0) {
      emit('set-selection', []);
    }
  };

  stopMarquee = cleanup;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

// ----- Group Drag-and-Drop -----

function onTileDragStart(e: DragEvent, item: FeedItem): void {
  if (isMarqueeActive.value) {
    e.preventDefault();
    return;
  }
  const all = orderedItems();
  const byId = new Map(all.map((i) => [i.fileId, i]));
  const ids = props.selected.has(item.fileId) && props.selected.size >= 2
    ? [...props.selected]
    : [item.fileId];
  const entries = ids
    .map((id) => byId.get(id) ?? (id === item.fileId ? item : null))
    .filter((x): x is FeedItem => Boolean(x))
    .map((x) => {
      if (x.fileId.startsWith('yandex:')) {
        const yPath = x.fileId.slice('yandex:'.length);
        return {
          key: `yandex:${yPath}`,
          id: x.fileId,
          kind: 'yandex-file',
          name: x.name,
          path: yPath,
          folderId: x.folderId,
        };
      }
      return {
        key: `photo:${x.fileId}`,
        id: x.fileId,
        kind: x.kind,
        name: x.name,
        folderId: x.folderId,
      };
    });
  if (entries.length === 0) return;

  dnd.startGroupDrag({ source: 'gallery', items: entries }, e);

  if (e.dataTransfer?.setDragImage && typeof document !== 'undefined') {
    const pill = document.createElement('div');
    pill.className = 'pf-drag-ghost';
    pill.textContent = formatDragCountLabel(entries.length, locale.value);
    pill.style.cssText =
      'position:fixed;top:-1000px;left:-1000px;padding:6px 12px;border-radius:999px;background:var(--ui-glass-bg,rgba(16,18,24,0.94));border:1.5px solid var(--ui-glass-accent-border,var(--ui-brand));color:var(--ui-text,#f4f6fa);font:600 12px/1.2 sans-serif;pointer-events:none;z-index:9999;';
    document.body.appendChild(pill);
    dragGhostEl = pill;
    try {
      e.dataTransfer.setDragImage(pill, 12, 12);
    } catch {
      // Ignore dragImage errors in jsdom
    }
  }
}

function onTileDragEnd(): void {
  dnd.endGroupDrag();
  if (dragGhostEl) {
    dragGhostEl.remove();
    dragGhostEl = null;
  }
}

// ----- group selection -----

function unitsOf(group: string, sub?: string): Array<{ group: string; sub?: string }> {
  if (sub !== undefined) return [{ group, sub }];
  const g = groups.value.find((x) => x.key === group);
  if (level2.value && g?.subs && g.subs.length > 0) {
    return g.subs.map((s) => ({ group, sub: s.key }));
  }
  return [{ group }];
}

function groupPressed(group: string, sub?: string): boolean {
  let any = false;
  for (const u of unitsOf(group, sub)) {
    const key = unitKey(u.group, u.sub);
    const list = filteredItemsMap.value.get(key);
    if (!list || list.length < (unitCount.get(key) ?? 0)) return false;
    for (const i of list) {
      any = true;
      if (!props.selected.has(i.fileId)) return false;
    }
  }
  return any;
}

async function pickGroup(group: string, sub?: string): Promise<void> {
  const my = epoch;
  const units = unitsOf(group, sub);
  await Promise.all(units.map((u) => loadAll(u.group, u.sub)));
  if (my !== epoch) return;
  const ids = new Set<string>();
  for (const u of units) {
    for (const i of filteredItemsMap.value.get(unitKey(u.group, u.sub)) ?? []) ids.add(i.fileId);
  }
  if (ids.size === 0) return;
  const list = [...ids];
  emit('toggle-select', list, !list.every((id) => props.selected.has(id)));
}

function headFor(row: Row): GroupTitleInfo | undefined {
  return headInfo.get(row.kind === 'h2' ? unitKey(row.groupKey, row.subKey) : row.groupKey);
}

function rowKey(row: Row): string {
  const unit = unitKeyOf(row);
  switch (row.kind) {
    case 'tiles':
      return `t:${unit}:${row.tiles?.[0]?.item.fileId ?? Math.round(row.top)}`;
    case 'placeholder':
      return `placeholder:${unit}:${row.chunkIndexes?.[0] ?? Math.round(row.top)}`;
    case 'share':
      return `s:${row.share?.key ?? unit}`;
    default:
      return `${row.kind}:${unit}`;
  }
}

// ----- lifecycle -----

let ro: ResizeObserver | null = null;
let roRaf = 0;

function measure(): void {
  const nextW = sizer.value?.clientWidth ?? 0;
  if (width.value !== nextW) {
    width.value = nextW;
    emit('feed-width', nextW);
  }
  viewportH.value = scroller.value?.clientHeight ?? 0;
}

function scheduleMeasure(): void {
  if (typeof requestAnimationFrame !== 'function') {
    measure();
    return;
  }
  if (roRaf) cancelAnimationFrame(roRaf);
  roRaf = requestAnimationFrame(() => {
    roRaf = 0;
    measure();
  });
}

watch(width, () => relayout());
watch(viewportH, () => {
  ensureLoaded();
  syncThumbScheduler(0);
  maybeEmitReachEnd();
  checkFirstScreenReady();
});
// ----- a new number of photos in a row: the wall grows about one point, not tile by tile -----
const zoomLayers = createZoomLayers();
/** Where the fingers or the cursor were when the size was asked for; without them, the middle. */
let zoomFocal: { x: number; y: number } | null = null;

/** The photo row nearest to a point of the wall. */
function tileRowAt(y: number): Row | null {
  let best: Row | null = null;
  let away = Infinity;
  for (const row of layout.value.rows) {
    if (row.kind !== 'tiles' || !row.tiles?.length) continue;
    const gap = Math.max(0, row.top - y, y - row.top - row.height);
    if (gap < away) { away = gap; best = row; }
    else if (row.top > y) break;
  }
  return best;
}

/** Quick steps of one gesture hold on to one photo: a new row under the fingers must not take over. */
const ZOOM_HOLD_MS = 600;
let held: { fileId: string; share: number; focalY: number; at: number } | null = null;

const rowWith = (fileId: string) => layout.value.rows.find((r) => r.kind === 'tiles' && r.tiles?.some((tl) => tl.item.fileId === fileId));

/** Lays out anew with the photo under `point` kept under `focalY`; returns how much the tiles grew. */
function zoomAbout(point: { x: number; y: number }, focalY: number): number {
  const now = performance.now();
  const again = held && now - held.at < ZOOM_HOLD_MS && Math.abs(held.focalY - focalY) < 40 ? held : null;
  let row = again ? rowWith(again.fileId) ?? null : null;
  let fileId = row ? again!.fileId : '';
  let share = row ? again!.share : 0;
  if (!row) {
    row = tileRowAt(point.y);
    const tile = row?.tiles?.find((tl) => point.x < tl.left + tl.width) ?? row?.tiles?.[row.tiles.length - 1];
    fileId = tile?.item.fileId ?? '';
    share = row ? Math.max(0, Math.min(1, (point.y - row.top) / row.height)) : 0;
  }
  const height = row?.height ?? 0;
  relayout();
  if (!fileId || !sizer.value) return 1;
  const next = rowWith(fileId);
  if (!next) return 1;
  held = { fileId, share, focalY, at: now };
  const off = sizer.value.getBoundingClientRect().top + next.top + share * next.height - focalY;
  if (Math.abs(off) > 0.5) setScroll(clampScroll(rowsScrollTop() + off));
  return next.height / height;
}

watch(() => [props.tile, props.tileHeight, props.aspectMode] as const, (next, previous) => {
  const asked = zoomFocal;
  zoomFocal = null;
  const reshaped = next[2] !== previous[2];
  const columns = (h?: number) => estimateColumnsForTileH(Math.max(effectiveMinRowHeight.value, h ?? rowHeight.value));
  const el = scroller.value;
  const view = el?.getBoundingClientRect();
  // A square wall with as many photos in a row is the same wall.
  const same = !reshaped && resolvedAspectMode.value === 'square' && columns(next[1]) === columns(previous[1]);
  if (same || !el?.parentElement || !sizer.value || !view?.height || layout.value.rows.length === 0) {
    relayout();
    return;
  }
  const focal = asked ?? { x: view.left + view.width / 2, y: view.top + view.height / 2 };
  zoomLayers.run({
    host: el.parentElement,
    viewport: el,
    content: sizer.value,
    rowSelector: '.pf-row',
    focal,
    change: (point) => {
      const k = zoomAbout(point, focal.y);
      // Another shape of tiles is a new picture even at the same height.
      return reshaped && Math.abs(k - 1) < 0.005 ? 1.006 : k;
    },
  });
});

function onScrollerTouch(event: TouchEvent): void {
  cancelPending();
  if (event.touches.length === 1) {
    held = null;
    zoomLayers.clear();
  }
}
onBeforeUnmount(() => zoomLayers.clear());
watch(
  () => [
    props.folderFilterId,
    props.folderIncludeRoot,
    props.folderFilterIds ? [...props.folderFilterIds].join(',') : '',
    props.peopleFilter?.join(','),
    props.recentLimit,
  ] as const,
  () => {
    if (isExternalMode.value) syncExternalFeed(true);
    else if (props.supplementaryItems && props.supplementaryItems.length > 0) applySupplementaryItems(true);
    else relayout();
  },
);
watch(collapsedShares, () => relayout());
watch(locale, () => {
  tileLabelCache = new WeakMap<FeedItem, string>();
  resetTileCaptionCache();
  relayout();
});
watch(albumNames, () => resetTileCaptionCache());
watch(visible, () => {
  syncThumbScheduler(0);
}, { immediate: true });
watch(storageFoldersSig, (next, prev) => {
  if (next === prev) return;
  resetTileCaptionCache();
  if (isExternalMode.value) {
    if (wasExternalReady) syncExternalFeed(true);
    return;
  }
  if (status.value === 'ready') {
    applySupplementaryItems(false);
  }
});
watch(
  [() => props.deferLoad, () => JSON.stringify(props.params)],
  ([deferred, nextParams], [prevDeferred, prevParams]) => {
    if (deferred) return;
    if (prevDeferred === false && nextParams === prevParams) return;
    clearScrollTimers();
    resetYandexStatusState();
    void refresh();
  },
);
watch(
  () => props.externalFeedKey,
  (next, prev) => {
    if (next === prev || !isExternalMode.value) return;
    clearScrollTimers();
    wasExternalReady = false;
    thumbFailed.clear();
    thumbFallbackHashes.clear();
    largerThumbs.clear();
    visibleTaskItems = new Map();
    thumbScheduler.reset();
    resetReachEndGuard();
    syncExternalFeed(false);
  },
);
watch(
  () => props.externalItems,
  (next, prev) => {
    resetReachEndGuard();
    if (next !== null) {
      if (wasExternalReady && prev !== null) {
        const present = new Set(next.map((i) => i.fileId));
        for (const failedId of [...thumbFailed]) {
          if (!present.has(failedId)) thumbFailed.delete(failedId);
        }
        syncExternalFeed(true);
      } else {
        thumbFailed.clear();
        thumbFallbackHashes.clear();
        largerThumbs.clear();
        visibleTaskItems = new Map();
        thumbScheduler.reset();
        syncExternalFeed(false);
      }
      return;
    }
    clearScrollTimers();
    wasExternalReady = false;
    thumbFailed.clear();
    thumbFallbackHashes.clear();
    largerThumbs.clear();
    visibleTaskItems = new Map();
    thumbScheduler.reset();
    keptAnchor = null;
    pending = null;
    resetScrollToTop();
    groups.value = [];
    units.value = new Map();
    layout.value = { rows: [], totalHeight: 0, groupTops: new Map() };
    rebuildIndexes(layout.value);
    syncThumbScheduler(0);
    void refresh();
  },
);
let prevSupplementaryIds = new Set<string>((props.supplementaryItems ?? []).map((i) => i.fileId));
watch(
  () => [props.supplementaryItems, props.supplementaryLoading, props.supplementaryItems?.length ?? 0] as const,
  ([next]) => {
    if (isExternalMode.value) return;
    resetReachEndGuard();
    const nextSuppIds = new Set((next ?? []).map((i) => i.fileId));
    for (const id of prevSupplementaryIds) {
      if (!nextSuppIds.has(id)) thumbFailed.delete(id);
    }
    prevSupplementaryIds = nextSuppIds;
    applySupplementaryItems(true);
  },
);
watch(
  () => props.externalLoading,
  () => {
    if (isExternalMode.value) syncExternalFeed(wasExternalReady);
  },
);
watch(
  () => [props.externalHasMore, props.externalLoadingMore] as const,
  ([hasMoreNow, loadingMoreNow], [, prevLoadingMore]) => {
    if (prevLoadingMore && !loadingMoreNow) {
      resetReachEndGuard();
    }
    if (hasMoreNow && !loadingMoreNow) {
      maybeEmitReachEnd();
    }
  },
);
watch(
  () => props.captionOnTile.includes('album'),
  (on) => {
    if (on) requestAlbums();
  },
  { immediate: true },
);
watch(
  () => props.captionOnTile.join(','),
  () => {
    resetTileCaptionCache();
    ensureLoaded();
  },
);

onMounted(() => {
  prefs.setHeadroomHidden(false);
  onHeadroomScroll.reset(scroller.value?.scrollTop ?? 0);
  measure();
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(scheduleMeasure);
    if (scroller.value) ro.observe(scroller.value);
    if (sizer.value) ro.observe(sizer.value);
  }
  window.addEventListener('resize', measure);
  document.addEventListener('visibilitychange', onVisibilityChange);
  if (!props.deferLoad) {
    void refresh();
  }
  syncCompletedTileImgs();
});

onUpdated(() => {
  syncCompletedTileImgs();
});

function orderedItems(): FeedItem[] {
  const seen = new Set<string>();
  const out: FeedItem[] = [];
  for (const row of layout.value.rows) {
    if (row.kind !== 'tiles' || !row.tiles) continue;
    for (const tl of row.tiles) {
      if (seen.has(tl.item.fileId)) continue;
      seen.add(tl.item.fileId);
      out.push(tl.item);
    }
  }
  return out;
}

function patchItem(fileId: string, patch: Partial<Pick<FeedItem, 'favorite' | 'albumIds' | 'folderId'>>): void {
  if (isExternalMode.value) emit('external-patch', fileId, patch);
  let touched = false;
  const next = new Map<string, MutableUnitState>();
  for (const [key, u] of units.value) {
    let unitTouched = false;
    const nextChunks = new Map<number, FeedItem[]>();
    for (const [c, list] of u.chunks) {
      const idx = list.findIndex((i) => i.fileId === fileId);
      if (idx < 0) {
        nextChunks.set(c, list);
        continue;
      }
      const copy = list.slice();
      copy[idx] = { ...list[idx]!, ...patch };
      nextChunks.set(c, copy);
      unitTouched = true;
      touched = true;
    }
    next.set(key, unitTouched ? { count: u.count, chunks: nextChunks } : u);
  }
  let suppTouched = false;
  const nextSupp = new Map<string, FeedItem[]>();
  for (const [key, list] of supplementaryByUnit.value) {
    const idx = list.findIndex((i) => i.fileId === fileId);
    if (idx < 0) {
      nextSupp.set(key, list);
      continue;
    }
    const copy = list.slice();
    copy[idx] = { ...list[idx]!, ...patch };
    nextSupp.set(key, copy);
    suppTouched = true;
  }
  if (!touched && !suppTouched) return;
  if (touched) units.value = next;
  if (suppTouched) supplementaryByUnit.value = nextSupp;
  relayout();
}

function removeItems(fileIds: string[]): void {
  if (fileIds.length === 0) return;
  if (isExternalMode.value) emit('external-remove', fileIds);
  const removeSet = new Set(fileIds);
  if (selectionAnchorId.value && removeSet.has(selectionAnchorId.value)) {
    selectionAnchorId.value = null;
  }
  const remainingSelected = [...props.selected].filter((id) => !removeSet.has(id));
  if (remainingSelected.length !== props.selected.size) {
    emit('set-selection', remainingSelected);
  }

  let anyRemoved = false;
  const removedByUnit = new Map<string, number>();
  const qspaceRemovedByUnit = new Map<string, number>();
  const removedByUnitSeg = new Map<string, Map<string, number>>();
  const nextUnits = new Map<string, MutableUnitState>();
  for (const [key, u] of units.value) {
    let unitDiff = 0;
    const sortedChunkKeys = [...u.chunks.keys()].sort((a, b) => a - b);
    let firstTouched = Infinity;
    const filteredByChunk = new Map<number, FeedItem[]>();
    for (const c of sortedChunkKeys) {
      const list = u.chunks.get(c)!;
      const filtered: FeedItem[] = [];
      let touchedHere = false;
      for (const it of list) {
        if (removeSet.has(it.fileId)) {
          anyRemoved = true;
          touchedHere = true;
          unitDiff += 1;
          const segKey = it.share ? it.share.rootFolderId : 'own';
          let segMap = removedByUnitSeg.get(key);
          if (!segMap) {
            segMap = new Map<string, number>();
            removedByUnitSeg.set(key, segMap);
          }
          segMap.set(segKey, (segMap.get(segKey) ?? 0) + 1);
        } else {
          filtered.push(it);
        }
      }
      if (touchedHere && c < firstTouched) firstTouched = c;
      filteredByChunk.set(c, filtered);
    }
    if (unitDiff === 0) {
      nextUnits.set(key, u);
      continue;
    }

    const nextCount = Math.max(0, u.count - unitDiff);
    removedByUnit.set(key, (removedByUnit.get(key) ?? 0) + unitDiff);
    qspaceRemovedByUnit.set(key, (qspaceRemovedByUnit.get(key) ?? 0) + unitDiff);

    if (isExternalMode.value) {
      const remaining: FeedItem[] = [];
      for (const c of sortedChunkKeys) {
        remaining.push(...(filteredByChunk.get(c) ?? []));
      }
      nextUnits.set(key, unitFromListMutable(remaining));
      continue;
    }

    // Chunk keys are absolute offsets: after a removal in chunk c, later chunks shift by unitDiff.
    // Top up chunk c to its exact new expected length from contiguous loaded donor chunks (handling
    // boundary crossings where nextCount shrinks into chunk c as well as full chunks) and drop all
    // chunks > c so ensureLoaded refetches them at shifted offsets. If chunk c cannot reach its
    // expected length, drop chunk c too so it is refetched cleanly.
    const nextChunks = new Map<number, FeedItem[]>();
    for (const c of sortedChunkKeys) {
      if (c < firstTouched) nextChunks.set(c, filteredByChunk.get(c)!);
    }
    const expectedLen = Math.min(FEED_CHUNK_SIZE, nextCount - firstTouched * FEED_CHUNK_SIZE);
    let dropFrom = firstTouched + 1;
    if (expectedLen > 0) {
      const touchedList = filteredByChunk.get(firstTouched) ?? [];
      const topped = [...touchedList];
      let donorChunk = firstTouched + 1;
      while (topped.length < expectedLen && filteredByChunk.has(donorChunk)) {
        const donor = filteredByChunk.get(donorChunk)!;
        const take = Math.min(expectedLen - topped.length, donor.length);
        for (let i = 0; i < take; i++) topped.push(donor[i]!);
        donorChunk += 1;
      }
      if (topped.length === expectedLen) {
        nextChunks.set(firstTouched, topped);
      } else {
        dropFrom = firstTouched;
      }
    } else {
      dropFrom = firstTouched;
    }
    const prefix = `${key}#`;
    for (const ck of [...inflight.keys()]) {
      if (ck.startsWith(prefix) && Number(ck.slice(prefix.length)) >= dropFrom) inflight.delete(ck);
    }
    for (const ck of [...failed]) {
      if (ck.startsWith(prefix) && Number(ck.slice(prefix.length)) >= dropFrom) failed.delete(ck);
    }
    nextUnits.set(key, { count: nextCount, chunks: nextChunks });
  }
  let anySuppRemoved = false;
  const nextSupp = new Map<string, FeedItem[]>();
  for (const [key, list] of supplementaryByUnit.value) {
    const filtered = list.filter((it) => !removeSet.has(it.fileId));
    if (filtered.length !== list.length) {
      anyRemoved = true;
      anySuppRemoved = true;
      removedByUnit.set(key, (removedByUnit.get(key) ?? 0) + (list.length - filtered.length));
    }
    if (filtered.length > 0) nextSupp.set(key, filtered);
  }
  if (!anyRemoved) return;

  const pruneSegments = (
    uk: string,
    segs: FeedGroup['segments'],
  ): FeedGroup['segments'] => {
    if (!segs || segs.length === 0) return segs;
    const segRemoved = removedByUnitSeg.get(uk);
    if (!segRemoved) return segs;
    const nextSegs = segs
      .map((seg) => ({
        ...seg,
        count: Math.max(0, seg.count - (segRemoved.get(seg.key) ?? 0)),
      }))
      .filter((seg) => seg.count > 0);
    return nextSegs;
  };

  const pruneGroups = (
    source: readonly FeedGroup[],
    removedMap: ReadonlyMap<string, number>,
    deleteEmptyFromUnits?: Map<string, MutableUnitState>,
  ): FeedGroup[] => {
    const pruned: FeedGroup[] = [];
    for (const g of source) {
      if (g.subs && g.subs.length > 0) {
        let groupRemoved = 0;
        const nextSubs: FeedGroup[] = [];
        for (const s of g.subs) {
          const uk = unitKey(g.key, s.key);
          const removed = removedMap.get(uk) ?? 0;
          groupRemoved += removed;
          const nextCount = Math.max(0, s.count - removed);
          if (nextCount > 0) {
            const nextSegs = pruneSegments(uk, s.segments);
            nextSubs.push({ ...s, count: nextCount, ...(nextSegs ? { segments: nextSegs } : {}) });
          } else {
            deleteEmptyFromUnits?.delete(uk);
          }
        }
        const nextCount = Math.max(0, g.count - groupRemoved);
        if (nextCount > 0 && nextSubs.length > 0) {
          pruned.push({ ...g, count: nextCount, subs: nextSubs });
        }
      } else {
        const removed = removedMap.get(g.key) ?? 0;
        const nextCount = Math.max(0, g.count - removed);
        if (nextCount > 0) {
          const nextSegs = pruneSegments(g.key, g.segments);
          pruned.push({ ...g, count: nextCount, ...(nextSegs ? { segments: nextSegs } : {}) });
        } else {
          deleteEmptyFromUnits?.delete(g.key);
        }
      }
    }
    return pruned;
  };

  const nextGroups = pruneGroups(groups.value, removedByUnit, nextUnits);
  if (qspaceRemovedByUnit.size > 0 && qspaceGroups.value.length > 0) {
    qspaceGroups.value = pruneGroups(qspaceGroups.value, qspaceRemovedByUnit);
    recordQSpaceUnits(qspaceGroups.value);
  }

  units.value = nextUnits;
  if (anySuppRemoved) supplementaryByUnit.value = nextSupp;
  groups.value = nextGroups;
  relayout();
}

function refreshAlbums(): void {
  albumsRequested = false;
  requestAlbums();
}

async function loadMore(): Promise<boolean> {
  if (isExternalMode.value) return false;
  const my = epoch;
  for (const g of groups.value) {
    const unitList: Array<{ group: string; sub?: string; count: number }> =
      g.subs && g.subs.length > 0
        ? g.subs.map((s) => ({ group: g.key, sub: s.key, count: s.count }))
        : [{ group: g.key, count: g.count }];
    for (const u of unitList) {
      const key = unitKey(u.group, u.sub);
      if (!qspaceUnits.has(key)) continue;
      const total = qspaceUnitCount.get(key) ?? u.count;
      const nChunks = totalChunksFor(total);
      const cur = units.value.get(key);
      for (let c = 0; c < nChunks; c++) {
        if (cur?.chunks.has(c) || failed.has(chunkKey(key, c))) continue;
        await loadChunk(u.group, u.sub, c);
        return my === epoch;
      }
    }
  }
  return false;
}

function totalCount(): number {
  return groups.value.reduce((s, g) => s + g.count, 0);
}

function folderLabelForItem(item: FeedItem): string | null {
  const fid = item.folderId;
  if (!fid) return null;
  if (fid === '/') return t('yandexDisk');
  if (fid.startsWith('/')) {
    const parts = fid.split('/').filter(Boolean);
    return parts.length > 0 ? `${t('yandexDisk')} / ${parts.join(' / ')}` : t('yandexDisk');
  }
  const fromStorage = storageFolderMap.value.get(fid);
  if (fromStorage) return fromStorage.path.join(' / ');
  return folderNames.get(fid) || null;
}

function getScrollTop(): number {
  return scroller.value?.scrollTop ?? 0;
}

defineExpose({
  orderedItems,
  findItem,
  folderLabelForItem,
  refresh,
  refreshAlbums,
  patchItem,
  removeItems,
  loadMore,
  totalCount,
  getScrollTop,
  isPinching: pinchZoom.isPinching,
});

onBeforeUnmount(() => {
  epoch++;
  stopMarquee?.();
  clearPinchHudTimer();
  clearScrollTimers();
  clearProgrammaticScrollGuard();
  clearAllTileFadeTimers();
  thumbScheduler.dispose();
  if (jumpTimer !== null) clearTimeout(jumpTimer);
  if (roRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(roRaf);
    roRaf = 0;
  }
  if (dragGhostEl) {
    dragGhostEl.remove();
    dragGhostEl = null;
  }
  wanted = new Map();
  ro?.disconnect();
  stopYandexPoll();
  window.removeEventListener('resize', measure);
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<template>
  <div
    class="pf"
    :class="{
      'has-multi-select': showCheckmarks,
      'sel-on': showCheckmarks,
      'is-marquee': isMarqueeActive,
      'headroom-hidden': effectiveHeadroomHidden,
    }"
    data-testid="photos-feed"
  >
    <Transition name="pf-pinch-hud-fade">
      <div
        v-if="pinchHudVisible"
        class="pf-pinch-hud"
        role="status"
        aria-live="polite"
        data-testid="pinch-density-hud"
      >
        {{ pinchHudLabel }}
      </div>
    </Transition>

    <div
      v-if="stuck"
      class="pf-stick"
      data-testid="sticky-head"
    >
      <div
        class="pf-stick-inner"
        :style="{ transform: `translateY(${stuck.offset}px)` }"
      >
        <PhotosGroupHead
          level="h1"
          :title="stuck.row.title ?? ''"
          :secondary="headFor(stuck.row)?.secondary"
          :count="stuck.row.count ?? 0"
          :folder="headFor(stuck.row)?.isFolder"
          :pressed="groupPressed(stuck.row.groupKey)"
          :selecting="showCheckmarks"
          :curtain="true"
          @pick="pickGroup(stuck.row.groupKey)"
        />
      </div>
    </div>

    <div
      ref="scroller"
      class="pf-scroller"
      tabindex="-1"
      @scroll.passive="onScroll"
      @wheel="onWheel"
      @touchstart.passive="onScrollerTouch"
      @pointerdown="onScrollerPointerDown"
      @keydown="cancelPending"
    >
      <!-- What lies over the feed's top padding and scrolls with it (the Space's head on a phone). -->
      <slot name="lead" />
      <div ref="sizer" class="pf-sizer" :style="{ height: `${layout.totalHeight}px` }">
        <template v-for="row in visible" :key="rowKey(row)">
          <div
            v-if="!(row.kind === 'h1' && stuck && stuck.row.groupKey === row.groupKey)"
            class="pf-row"
            :class="[`pf-${row.kind}`, { 'is-overlay': row.kind === 'h1' && isOverlayDateWall }]"
            :data-kind="row.kind"
            :data-group="row.groupKey"
            :style="{ top: `${row.top}px`, height: `${row.height}px` }"
          >
            <PhotosGroupHead
              v-if="row.kind === 'h1' || row.kind === 'h2'"
              :level="row.kind"
              :title="row.title ?? ''"
              :secondary="headFor(row)?.secondary"
              :count="row.count ?? 0"
              :folder="headFor(row)?.isFolder"
              :pressed="groupPressed(row.groupKey, row.subKey)"
              :selecting="showCheckmarks"
              :curtain="row.kind === 'h1' && isOverlayDateWall"
              @pick="pickGroup(row.groupKey, row.subKey)"
            />

            <button
              v-else-if="row.kind === 'share' && row.share"
              type="button"
              class="pf-share-bar"
              :aria-expanded="!row.share.collapsed"
              @click="view.toggleShareCollapsed(row.share.key)"
            >
              <span class="pf-share-caret">{{ row.share.collapsed ? '▸' : '▾' }}</span>
              <span class="pf-share-title">{{ t('photosSharedLabel') }} · {{ row.share.rootName }}</span>
              <span class="pf-share-owner">{{ row.share.ownerName }}</span>
              <span class="pf-share-count">{{ row.share.count }}</span>
            </button>

            <div v-else-if="row.kind === 'placeholder'" class="pf-skeleton"></div>

            <template v-else-if="row.kind === 'tiles'">
              <div
                v-for="tl in row.tiles"
                :key="tl.item.fileId"
                class="pf-tile"
                :class="{
                  'is-checked': showCheckmarks && selected.has(tl.item.fileId),
                  sel: showCheckmarks && selected.has(tl.item.fileId),
                  'is-current': current === tl.item.fileId,
                  cur: current === tl.item.fileId,
                  vid: tl.item.kind === 'video',
                  'is-upload-drop-target': Boolean(uploadDropFileId && uploadDropFileId === tl.item.fileId),
                  'is-dragging-group': dnd.activeDrag.value?.keys.includes(
                    tl.item.fileId.startsWith('yandex:') ? tl.item.fileId : `photo:${tl.item.fileId}`,
                  ),
                }"
                :data-file-id="tl.item.fileId"
                :draggable="!isCoarse"
                tabindex="0"
                role="button"
                :aria-label="tileLabel(tl.item)"
                :aria-pressed="current === tl.item.fileId || (showCheckmarks && selected.has(tl.item.fileId))"
                :style="{ left: `${tl.left}px`, width: `${tl.width}px`, height: `${row.height}px` }"
                @click="onTileClick($event, tl.item)"
                @dblclick="onTileDblClick($event, tl.item)"
                @contextmenu="onTileContextMenu($event, tl.item)"
                @keydown.enter.self="emit('activate', tl.item)"
                @keydown.space.self.prevent="emit('activate', tl.item)"
                @keydown="onTileKeydown($event, tl.item)"
                @dragstart="onTileDragStart($event, tl.item)"
                @dragend="onTileDragEnd"
              >
                <img
                  v-if="tileThumbSrc(tl.item)"
                  class="pf-img"
                  :class="{ 'is-loaded': loadedTileImgIds.has(tl.item.fileId) }"
                  :src="tileThumbSrc(tl.item) ?? undefined"
                  :fetchpriority="isRowInViewport(row) ? 'high' : undefined"
                  :referrerpolicy="tileNoReferrer(tl.item) ? 'no-referrer' : undefined"
                  alt=""
                  draggable="false"
                  :loading="!tl.item.processed ? 'lazy' : undefined"
                  decoding="async"
                  @load="onThumbLoad($event, tl.item)"
                  @error="onThumbError(tl.item)"
                  @transitionend="onThumbTransitionEnd($event, tl.item)"
                  @vue:before-unmount="onThumbBeforeUnmount"
                />
                <img
                  v-if="softWall && largerThumbs.get(tl.item.fileId)"
                  class="pf-larger"
                  :src="largerThumbs.get(tl.item.fileId) ?? undefined"
                  :referrerpolicy="tileNoReferrer(tl.item) ? 'no-referrer' : undefined"
                  alt=""
                  aria-hidden="true"
                  draggable="false"
                  decoding="async"
                  @load="($event.target as HTMLElement).classList.add('is-loaded')"
                  @error="onLargerThumbError(tl.item)"
                />
                <div
                  v-if="!settledTileImgIds.has(tl.item.fileId)"
                  class="pf-nothumb"
                  :style="tilePlaceholderStyle(tl.item)"
                  :title="isThumbUnavailable(tl.item) ? t('photosThumbUnavailable') : undefined"
                >
                  <FormatPreview
                    v-if="showGalleryFormatFallback(tl.item)"
                    :name="tl.item.name"
                    :kind="tl.item.kind"
                    :mime="tl.item.mime"
                    compact
                  />
                </div>
                <button
                  v-if="showCheckmarks"
                  type="button"
                  class="pf-chk"
                  data-chk
                  data-testid="tile-check"
                  role="checkbox"
                  :aria-checked="selected.has(tl.item.fileId)"
                  :aria-label="`${t('photosSelectPhoto')}: ${tl.item.name}`"
                ></button>
                <span v-if="row.height >= 104 && tileCaption(tl.item).length" class="pf-cap">
                  <span v-for="(part, i) in tileCaption(tl.item)" :key="i">{{ part }}</span>
                </span>
                <button
                  v-if="row.height >= 104 || isTileFavorite(tl.item)"
                  type="button"
                  class="pf-fav-btn"
                  :class="{ 'is-fav': isTileFavorite(tl.item), 'pf-fav': isTileFavorite(tl.item) }"
                  :title="t('photosFavorite')"
                  :aria-label="t('photosFavorite')"
                  @click.stop="emit('toggle-favorite', tl.item)"
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" :fill="isTileFavorite(tl.item) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg>
                </button>
                <span v-if="tl.item.kind === 'video'" class="pf-badge">▶ {{ formatDuration(tl.item.durationSec) }}</span>
                <span
                  v-if="uploadDropFileId && uploadDropFileId === tl.item.fileId && uploadDropFolderLabel"
                  class="pf-drop-folder-badge"
                  data-tile-drop-badge
                >{{ uploadDropFolderLabel }}</span>
              </div>
            </template>
          </div>
        </template>
      </div>

      <div
        v-if="props.externalLoadingMore"
        class="pf-loading-more"
        role="status"
        aria-live="polite"
        data-testid="photos-loading-more"
      >
        <span class="pf-loading-more-dot" aria-hidden="true"></span>
        <span>{{ loadingMoreLabel }}</span>
      </div>

      <div
        v-if="status === 'loading' || props.deferLoad || (props.supplementaryLoading && groups.length === 0)"
        class="pf-feed-skeleton"
        data-testid="photos-feed-skeleton"
        role="status"
        :aria-label="t('photosLoading')"
      >
        <div v-for="rowIdx in 3" :key="rowIdx" class="pf-feed-skeleton-row">
          <div
            v-for="colIdx in 4"
            :key="colIdx"
            class="pf-feed-skeleton-tile"
            :style="{ flex: `${((rowIdx + colIdx) % 3) + 1} 1 0%` }"
          ></div>
        </div>
      </div>
      <div v-else-if="status === 'error'" class="pf-state">
        <span>{{ t('photosLoadError') }}</span>
        <button type="button" class="pf-retry" @click="refresh()">{{ t('photosRetry') }}</button>
      </div>
      <div
        v-else-if="status === 'ready' && !props.supplementaryLoading && !props.externalLoadingMore && !props.externalHasMore && (groups.length === 0 || layout.rows.length === 0)"
        class="pf-state"
      >
        {{ t('photosFeedEmpty') }}
      </div>
    </div>

    <div
      v-if="marqueeRect"
      class="pf-marquee"
      data-testid="gallery-marquee"
      :style="{
        left: `${marqueeRect.left}px`,
        top: `${marqueeRect.top}px`,
        width: `${marqueeRect.width}px`,
        height: `${marqueeRect.height}px`,
      }"
    ></div>

    <PhotosScrubber
      v-if="groups.length > 0 && (!scrubOverlay || scrubWorthIt)"
      :groups="scrubGroups"
      :kind="level1 === 'date' ? 'date' : 'other'"
      :current="scrubCurrent"
      :hover-label="hoverLabel"
      :overlay="scrubOverlay"
      :activity="scrubActivity"
      @jump="onJump"
    />

    <div
      v-if="showYandexStack"
      class="pf-yandex-stack"
      :class="{ 'pf-yandex-stack--scrub': scrubOverlay && scrubWorthIt && groups.length > 0 }"
      data-testid="yandex-status-bar"
    >
      <div
        v-if="showYandexNotice && yandexStatus?.state === 'indexing'"
        class="pf-yandex-banner"
        role="status"
        aria-live="polite"
        data-testid="yandex-indexing-banner"
      >
        <span class="pf-loading-more-dot" aria-hidden="true"></span>
        <span class="pf-yandex-text">{{ yandexIndexingLabel }}</span>
        <button
          type="button"
          class="pf-yandex-dismiss"
          :aria-label="t('photosDismissNotice')"
          :title="t('photosDismissNotice')"
          data-testid="yandex-dismiss-btn"
          @click="dismissYandexNotice"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M4.22 4.22a.75.75 0 0 1 1.06 0L8 6.94l2.72-2.72a.75.75 0 1 1 1.06 1.06L9.06 8l2.72 2.72a.75.75 0 1 1-1.06 1.06L8 9.06l-2.72 2.72a.75.75 0 0 1-1.06-1.06L6.94 8 4.22 5.28a.75.75 0 0 1 0-1.06Z"
              fill="currentColor"
            />
          </svg>
        </button>
      </div>
      <div
        v-else-if="showYandexNotice && yandexStatus?.state === 'error'"
        class="pf-yandex-banner is-error"
        role="alert"
        data-testid="yandex-error-banner"
      >
        <svg class="pf-yandex-alert-icon" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <path
            d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM8 4.5a.75.75 0 0 1 .75.75v3.25a.75.75 0 0 1-1.5 0V5.25A.75.75 0 0 1 8 4.5Zm0 6.75a.85.85 0 1 1 0-1.7.85.85 0 0 1 0 1.7Z"
            fill="currentColor"
          />
        </svg>
        <span class="pf-yandex-text">{{ t('photosYandexIndexError') }}</span>
        <button
          type="button"
          class="pf-yandex-btn"
          :disabled="yandexRetrying"
          data-testid="yandex-retry-btn"
          @click="retryYandexSummary"
        >
          {{ t('photosRetry') }}
        </button>
        <button
          type="button"
          class="pf-yandex-dismiss"
          :aria-label="t('photosDismissNotice')"
          :title="t('photosDismissNotice')"
          data-testid="yandex-dismiss-btn"
          @click="dismissYandexNotice"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M4.22 4.22a.75.75 0 0 1 1.06 0L8 6.94l2.72-2.72a.75.75 0 1 1 1.06 1.06L9.06 8l2.72 2.72a.75.75 0 1 1-1.06 1.06L8 9.06l-2.72 2.72a.75.75 0 0 1-1.06-1.06L6.94 8 4.22 5.28a.75.75 0 0 1 0-1.06Z"
              fill="currentColor"
            />
          </svg>
        </button>
      </div>
      <button
        v-if="showFoundMoreChip"
        type="button"
        class="pf-yandex-chip"
        :disabled="foundMoreRefreshing"
        data-testid="yandex-found-more-chip"
        @click="onFoundMoreRefresh"
      >
        {{ yandexFoundMoreLabel }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.pf {
  position: relative;
  display: flex;
  min-height: 0;
  height: 100%;
  color: var(--ui-text);
  --pf-placeholder: var(--ui-surface-subtle, rgba(255, 255, 255, 0.05));
}
/* In the light theme --ui-surface-subtle is almost the page colour, so tiles
   waiting for a preview were invisible and a slow feed looked empty. */
:root[data-theme='light'] .pf {
  --pf-placeholder: color-mix(in srgb, var(--ui-text) 8%, var(--ui-page));
}
.pf-yandex-stack {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  z-index: 18;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  pointer-events: none;
}
/* Keep the notice clear of the floating scrubber strip on the right (44px). */
.pf-yandex-stack--scrub {
  right: 56px;
}
.pf-yandex-banner {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px;
  max-width: min(100%, 440px);
  min-height: 36px;
  padding: 4px 4px 4px 12px;
  box-sizing: border-box;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, var(--ui-surface-solid));
  backdrop-filter: blur(var(--ui-glass-blur, 16px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 16px)) saturate(1.25);
  box-shadow:
    inset 0 1px 0 var(--ui-glass-highlight, rgba(255, 255, 255, 0.12)),
    var(--ui-glass-surface-shadow, 0 8px 24px rgba(0, 0, 0, 0.24));
  color: var(--ui-text);
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.25;
}
.pf-yandex-banner.is-error {
  border-color: color-mix(in srgb, var(--ui-danger, var(--ui-border)) 38%, var(--ui-glass-border, var(--ui-border)));
  color: var(--ui-text);
}
.pf-yandex-alert-icon {
  flex: none;
  color: var(--ui-danger, #e5534b);
}
.pf-yandex-text {
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pf-yandex-btn,
.pf-yandex-chip {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  max-width: 100%;
  min-height: 28px;
  padding: 4px 11px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.2;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
}
.pf-yandex-btn {
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-btn-bg, var(--ui-surface-solid));
  color: var(--ui-text);
}
.pf-yandex-dismiss {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-secondary);
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}
.pf-yandex-dismiss:hover {
  background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.08));
  color: var(--ui-text);
}
.pf-yandex-dismiss:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
.pf-yandex-btn:disabled,
.pf-yandex-chip:disabled {
  opacity: 0.6;
  cursor: default;
}
.pf-yandex-chip {
  border: 1px solid color-mix(in srgb, var(--ui-brand) 48%, var(--ui-glass-border, var(--ui-border)));
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, var(--ui-surface-solid));
  backdrop-filter: blur(var(--ui-glass-blur, 16px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 16px)) saturate(1.25);
  box-shadow: var(--ui-glass-surface-shadow, 0 8px 24px rgba(0, 0, 0, 0.24));
  color: var(--ui-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pf-yandex-btn:hover:not(:disabled),
.pf-yandex-chip:hover:not(:disabled) {
  border-color: var(--ui-brand);
}
.pf-yandex-btn:focus-visible,
.pf-yandex-chip:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
@media (max-width: 768px) {
  /* Keep clear above .dashboard-fab (bottom: 20px, height: 52px) on mobile web. */
  .pf-yandex-stack {
    bottom: calc(82px + env(safe-area-inset-bottom, 0px));
  }
}
@media (pointer: coarse) {
  .pf-yandex-banner {
    min-height: 44px;
    padding: 0 2px 0 12px;
    gap: 6px;
  }
  .pf-yandex-btn {
    position: relative;
    min-height: 34px;
    padding: 6px 12px;
    font-size: 13px;
  }
  /* Expand touch hit target to >= 44px height while keeping the pill compact. */
  .pf-yandex-btn::after {
    content: '';
    position: absolute;
    inset: -5px 0;
  }
  .pf-yandex-dismiss {
    min-width: 44px;
    min-height: 44px;
    width: 44px;
    height: 44px;
  }
  .pf-yandex-chip {
    min-height: 44px;
    padding: 8px 16px;
  }
}
.pf-scroller {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  /* The wall is drawn larger than the box while it changes its tile size. */
  overflow-x: hidden;
  padding: var(--dp-top-h, 50px) 4px 48px 2px;
  scrollbar-width: none;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
  outline: none;
}
.pf.is-marquee,
.pf.is-marquee * {
  user-select: none;
  -webkit-user-select: none;
}
.pf-scroller::-webkit-scrollbar {
  display: none;
}
.pf-sizer {
  position: relative;
}
.pf-row {
  position: absolute;
  left: 0;
  right: 0;
  contain: layout style;
}
.pf-h1 {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  border-radius: 0;
  pointer-events: none;
}
.pf-h1:not(.is-overlay),
.pf-h2 {
  padding: 8px 12px 6px;
  border-radius: 0;
  background: linear-gradient(180deg, color-mix(in srgb, var(--ui-page) 52%, transparent) 0%, transparent 100%);
}
.pf-h1:not(.is-overlay) {
  padding-right: 210px;
}
:root[data-theme='light'] .pf-h1:not(.is-overlay),
:root[data-theme='light'] .pf-h2 {
  background: linear-gradient(180deg, color-mix(in srgb, var(--ui-page) 75%, transparent) 0%, transparent 100%);
}
.pf-h1.is-overlay {
  align-items: flex-start;
  left: 0;
  right: 0;
  box-sizing: border-box;
  padding: 10px 210px 20px 14px;
  border-radius: 0;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--ui-page) 78%, transparent) 0%,
    color-mix(in srgb, var(--ui-page) 38%, transparent) 56%,
    transparent 100%
  );
  z-index: 6;
  pointer-events: none;
}
:root[data-theme='light'] .pf-h1.is-overlay {
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--ui-page) 90%, transparent) 0%,
    color-mix(in srgb, var(--ui-page) 50%, transparent) 56%,
    transparent 100%
  );
}
.pf-h1 > :deep(.pgh),
.pf-h2 > :deep(.pgh),
.pf-h1.is-overlay > :deep(.pgh),
.pf-stick-inner > :deep(.pgh) {
  width: 100%;
}
.pf-h2 {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  pointer-events: none;
}
.pf-stick {
  position: absolute;
  top: var(--dp-top-h, 50px);
  left: 2px;
  right: 4px;
  height: 56px;
  /* Cuts the title that the next one pushes out, and keeps the shade that reaches under the top bar. */
  clip-path: inset(calc(-1 * max(10px, var(--dp-hidden-top, 0px))) 0 0 0);
  z-index: 8;
  pointer-events: none;
  /* The same move as the top bar's, on the compositor: a busy feed cannot tear them apart. */
  transition: transform 0.22s ease;
}
.pf-stick::before {
  content: '';
  position: absolute;
  right: 0;
  bottom: 100%;
  left: 0;
  height: max(10px, var(--dp-hidden-top, 0px));
  background: color-mix(in srgb, var(--ui-page) 86%, transparent);
}
.pf.headroom-hidden .pf-stick {
  transform: translateY(calc(var(--dp-hidden-top, 0px) - var(--dp-top-h, 50px)));
}
.pf-stick-inner {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  padding: 10px 260px 22px 14px;
  border-radius: 0;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--ui-page) 86%, transparent) 0%,
    color-mix(in srgb, var(--ui-page) 52%, transparent) 55%,
    transparent 100%
  );
  pointer-events: none;
}
.pf-stick-inner :deep(.pgh-pick) {
  pointer-events: auto;
}
:root[data-theme='light'] .pf-stick-inner {
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--ui-page) 94%, transparent) 0%,
    color-mix(in srgb, var(--ui-page) 60%, transparent) 55%,
    transparent 100%
  );
}
@media (max-width: 640px) {
  .pf-h1.is-overlay,
  .pf-h1:not(.is-overlay) {
    padding-right: 130px;
  }
  .pf-stick-inner {
    padding-right: 188px;
  }
}
.pf-skeleton {
  width: 100%;
  height: 100%;
  border-radius: 2px;
  background: repeating-linear-gradient(
    90deg,
    var(--ui-surface-subtle) 0,
    var(--ui-surface-subtle) 160px,
    transparent 160px,
    transparent 162px
  );
  opacity: 0.6;
}
.pf-share-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 100%;
  padding: 0 8px;
  border: 0;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.pf-share-title {
  font-weight: 600;
}
.pf-share-owner,
.pf-share-count {
  color: var(--ui-text-muted);
}
.pf-tile {
  position: absolute;
  top: 0;
  border-radius: 2px;
  overflow: hidden;
  background: var(--ui-surface-subtle);
  contain: strict;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: box-shadow 0.12s ease, opacity 0.14s ease, transform 140ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}
.pf-tile:active {
  transform: scale(0.975);
}
.pf-pinch-hud {
  position: absolute;
  top: calc(var(--dp-top-h, 50px) + 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 30;
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, rgba(13, 17, 14, 0.78));
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.22);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.22);
  color: var(--ui-text);
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;
}
.pf-pinch-hud-fade-enter-active,
.pf-pinch-hud-fade-leave-active {
  transition: opacity 180ms ease, transform 180ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}
.pf-pinch-hud-fade-enter-from,
.pf-pinch-hud-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -6px) scale(0.95);
}
@media (prefers-reduced-motion: reduce) {
  .pf-stick,
  .pf-tile,
  .pf-pinch-hud-fade-enter-active,
  .pf-pinch-hud-fade-leave-active {
    transition: none;
  }
  .pf-tile:active {
    transform: none;
  }
}
@media (pointer: coarse) {
  .pf-tile {
    -webkit-touch-callout: none;
    user-select: none;
    -webkit-user-select: none;
  }
}
.pf-tile.is-dragging-group {
  opacity: 0.42;
  transform: scale(0.96);
}
.pf-tile.is-upload-drop-target {
  outline: 3px solid var(--ui-brand, #44cf6e);
  outline-offset: -3px;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ui-brand, #44cf6e) 45%, transparent), 0 0 18px color-mix(in srgb, var(--ui-brand, #44cf6e) 55%, transparent);
  z-index: 6;
}
.pf-drop-folder-badge {
  position: absolute;
  left: 6px;
  right: 6px;
  top: 6px;
  z-index: 5;
  padding: 3px 8px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--ui-glass-bg) 92%, var(--ui-surface-solid));
  border: 1px solid var(--ui-glass-accent-border, color-mix(in srgb, var(--ui-brand, #44cf6e) 65%, transparent));
  color: var(--ui-glass-accent-text);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
.pf-img {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 0;
  transition: opacity 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 0.15s ease, filter 0.15s ease;
  pointer-events: none;
}
.pf-img.is-loaded {
  opacity: 1;
}
.pf-larger {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0;
  transition: opacity 200ms ease, transform 0.15s ease, filter 0.15s ease;
  pointer-events: none;
}
.pf-larger.is-loaded {
  opacity: 1;
}
.pf-tile:hover:not(.is-checked) :is(.pf-img, .pf-larger) {
  filter: brightness(1.05);
}
.pf-nothumb {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  background-color: var(--pf-placeholder);
  background-position: center;
  background-repeat: no-repeat;
}
@keyframes pf-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.pf-feed-skeleton {
  min-height: 420px;
  padding: 12px 4px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.pf-feed-skeleton-row {
  display: flex;
  gap: 4px;
  height: 150px;
}
.pf-feed-skeleton-tile {
  border-radius: 2px;
  background: linear-gradient(
    110deg,
    var(--pf-placeholder) 25%,
    color-mix(in srgb, var(--pf-placeholder) 72%, rgba(255, 255, 255, 0.12)) 50%,
    var(--pf-placeholder) 75%
  );
  background-size: 200% 100%;
  animation: pf-shimmer 1.6s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .pf-img,
  .pf-larger {
    transition: none;
  }
  .pf-feed-skeleton-tile {
    animation: none;
  }
}
.pf-chk {
  position: absolute;
  top: 7px;
  left: 7px;
  width: 22px;
  height: 22px;
  box-sizing: border-box;
  padding: 0;
  border-radius: 50%;
  border: 2px solid #fff;
  background: rgba(0, 0, 0, 0.25);
  cursor: pointer;
  z-index: 4;
}
.pf-tile:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: -2px;
}
.pf-chk:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
/* Focus ring for single click (is-current) WITHOUT green checkmark */
.pf-tile.is-current,
.pf-tile.cur {
  box-shadow: inset 0 0 0 2px var(--ui-accent-strong), 0 0 0 1px var(--ui-accent-strong);
  z-index: 2;
}
/* Multi-selection (selected.size >= 2): green border + green checkmark badge */
.pf-tile.is-checked,
.pf-tile.sel {
  outline: 3px solid var(--ui-brand);
  outline-offset: -3px;
  z-index: 3;
}
.pf-tile.is-checked :is(.pf-img, .pf-larger),
.pf-tile.sel :is(.pf-img, .pf-larger) {
  transform: scale(0.93);
  border-radius: 3px;
}
.pf-tile.is-checked .pf-chk,
.pf-tile.sel .pf-chk {
  background: var(--ui-brand);
  border-color: var(--ui-brand);
  opacity: 1;
}
.pf-tile.is-checked .pf-chk::after,
.pf-tile.sel .pf-chk::after {
  content: '';
  position: absolute;
  left: 5px;
  top: 1px;
  width: 6px;
  height: 11px;
  border: solid var(--ui-brand-on);
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}
.pf-fav-btn {
  position: absolute;
  left: 7px;
  bottom: 7px;
  z-index: 4;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: rgba(12, 14, 18, 0.46);
  backdrop-filter: blur(6px);
  color: #fff;
  opacity: 0;
  cursor: pointer;
  transition: opacity 0.12s ease, transform 0.12s ease, color 0.12s ease;
}
.pf-tile:hover .pf-fav-btn,
.pf-fav-btn.is-fav {
  opacity: 1;
}
.pf-fav-btn.is-fav {
  color: #ff5d73;
  background: rgba(12, 14, 18, 0.58);
}
.pf-fav-btn:hover {
  transform: scale(1.1);
}
.pf-badge {
  position: absolute;
  right: 7px;
  bottom: 6px;
  z-index: 3;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 11px;
  pointer-events: none;
}
.pf-cap {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2;
  padding: 18px 9px 5px 44px;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.7));
  color: #fff;
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
.pf-cap > span + span {
  margin-left: 10px;
  color: rgba(255, 255, 255, 0.75);
}
.pf-tile.vid .pf-cap {
  right: 62px;
  padding-right: 0;
}
.pf-marquee {
  position: fixed;
  z-index: 50;
  border: 1.5px solid var(--ui-brand);
  background: color-mix(in srgb, var(--ui-brand) 14%, transparent);
  border-radius: 4px;
  pointer-events: none;
}
.pf-loading-more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin: 16px auto 8px;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint), var(--ui-glass-bg);
  backdrop-filter: blur(var(--ui-glass-blur, 14px)) saturate(1.18);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 14px)) saturate(1.18);
  box-shadow: var(--ui-glass-inset-highlight);
  color: var(--ui-text-secondary);
  font-size: 12px;
  font-weight: 500;
  position: relative;
  left: 50%;
  transform: translateX(-50%);
}
.pf-loading-more-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ui-brand);
  animation: pf-pulse 1.1s ease-in-out infinite;
}
@keyframes pf-pulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.1); }
}
.pf-state {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--ui-text-muted);
  pointer-events: none;
}
.pf-retry {
  pointer-events: auto;
  padding: 6px 14px;
  border-radius: 8px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  cursor: pointer;
}
</style>

<style>
.dashboard-view.is-android-app .pf-yandex-stack,
.is-android-app .pf .pf-yandex-stack {
  /* Keep clear above .explorer-mobile-tabbar + .dashboard-fab (bottom: 74px, height: 52px). */
  bottom: calc(136px + env(safe-area-inset-bottom, 0px));
}
.is-android-app .pf-scroller {
  padding-bottom: calc(92px + env(safe-area-inset-bottom, 0px));
}
</style>
