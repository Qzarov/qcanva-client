<script lang="ts">
import { ref as vueRef } from 'vue';

const galleryFolderCacheEpoch = vueRef(0);

export function invalidateGalleryFolderFilesCache(): void {
  galleryFolderCacheEpoch.value += 1;
}
</script>

<script setup lang="ts">
import { useSidebarMotion } from '../../composables/useSidebarMotion';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Crown,
  File as FileIcon,
  Folder,
  FolderOpen,
  Globe2,
  HardDrive,
  Heart,
  House,
  Image as ImageIcon,
  LogOut,
  MoreHorizontal,
  Pencil,
  Send,
  Share2,
  Trash2,
  Users,
  Video,
} from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import SpacePlusIcon from '../SpacePlusIcon.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type CSSProperties } from 'vue';
import { getCurrentUser, resourceFolders, type ResourceFolderSummary } from '../../api/client';
import { driveApi, type DriveItem } from '../../api/drive';
import { photosApi, renditionUrl, type Album } from '../../api/photos';
import { spacesApi, type SpaceRole, type SpaceSummary } from '../../api/spaces';
import {
  isYandexMediaItem,
  isYandexVideoItem,
  joinYandexPath,
  settleYandexOutcome,
  yandexDisk,
  yandexParentPath,
  type YandexItem,
} from '../../api/yandexDisk';
import { confirmDialog, promptDialog } from '../../composables/appDialog';
import { hasDataTransferFiles } from '../../composables/useDriveDropzone';
import { useExplorerGroupDnd } from '../../composables/useExplorerGroupDnd';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useTelegramOptional } from '../../telegram/context';
import { useI18n } from '../../composables/useI18n';
import { useSpaces } from '../../composables/useSpaces';
import SpaceOwnerMark from '../SpaceOwnerMark.vue';
import { useToast } from '../../composables/useToast';
import { useYandexDisk } from '../../composables/useYandexDisk';
import { invalidateYandexFolderCache } from '../../composables/useYandexMediaCache';
import { invalidateYandexMediaLibrary } from '../../composables/useYandexMediaLibrary';
import DesktopStorageMenuItem from '../../desktop/DesktopStorageMenuItem.vue';

export type GallerySection = 'library' | 'photos' | 'people' | 'favorites' | 'mine' | 'recent' | 'videos' | 'trash';

export interface GalleryStorageFolder {
  id: string;
  name: string;
  parentId?: string | null;
  sortOrder?: number;
  role?: 'owner' | 'edit' | 'read';
  shared?: boolean;
}

export interface GallerySidebarCounts {
  library?: number;
  photos?: number;
  people?: number;
  favorites?: number;
  mine?: number;
  recent?: number;
  videos?: number;
  trash?: number;
}

const props = withDefaults(defineProps<{
  activeSection?: GallerySection;
  activeAlbumId?: string | null;
  activeSpaceId?: string | null;
  activeFolderId?: string | null;
  activeYandexPath?: string | null;
  albumRelatedFolderIds?: ReadonlySet<string> | null;
  albumRelatedYandexPaths?: ReadonlySet<string> | null;
  highlightedFolderId?: string | null;
  highlightedFileId?: string | null;
  folders?: readonly GalleryStorageFolder[];
  albums?: readonly (Album | SpaceSummary)[];
  counts?: GallerySidebarCounts;
  compact?: boolean;
}>(), {
  activeSection: 'library',
  activeAlbumId: null,
  activeSpaceId: null,
  activeFolderId: null,
  activeYandexPath: null,
  albumRelatedFolderIds: null,
  albumRelatedYandexPaths: null,
  highlightedFolderId: null,
  highlightedFileId: null,
  folders: undefined,
  albums: undefined,
  counts: () => ({}),
  compact: false,
});

const emit = defineEmits<{
  (e: 'select-section', section: GallerySection): void;
  (e: 'select-album', albumId: string): void;
  (e: 'select-folder', folderId: string): void;
  (e: 'select-yandex', path: string): void;
  (e: 'select-file', fileId: string, folderId: string | null): void;
  (e: 'share-album', id: string): void;
  (e: 'create-album'): void;
  (e: 'open-trash'): void;
  (e: 'drop-favorites', fileIds: string[]): void;
  (e: 'drop-album', albumId: string, fileIds: string[], folderIds: string[]): void;
  (e: 'drop-folder', folderId: string | null, fileIds: string[], folderIds: string[], yandexPaths?: string[]): void;
  (e: 'drop-yandex', targetPath: string, fileIds: string[], folderIds: string[]): void;
  (e: 'drop-external-files-yandex', targetPath: string, files: File[]): void;
  (e: 'folder-contextmenu', payload: { event: MouseEvent; folderId: string }): void;
  (e: 'yandex-contextmenu', payload: { event: MouseEvent; path: string; name: string }): void;
  (e: 'album-sources-changed', albumId: string): void;
}>();

const tg = useTelegramOptional();
const { t, locale } = useI18n();
const homeFolderLabel = computed(() => {
  const translated = (t as (key: string) => string)('explorerHomeFolder');
  if (translated && translated !== 'explorerHomeFolder') return translated;
  return locale.value === 'ru' ? 'Домашняя' : 'Home';
});
const toast = useToast();
const rootEl = ref<HTMLElement | null>(null);
const prefs = useExplorerLayoutPrefs();
const dnd = useExplorerGroupDnd();
const { spaces, load: loadSpaces } = useSpaces();
const { status: yandexStatus, load: loadYandex, noteError: noteYandexError } = useYandexDisk();

const showFilesInTree = computed(() => prefs.showFilesInTree.value);

// ----- Unified Albums (backed by useSpaces(), or props.albums in tests) -----
interface UnifiedAlbumEntry {
  id: string;
  name: string;
  count: number;
  coverFileIds: string[];
  role?: SpaceRole;
  ownerName: string | null;
}

const albumsList = computed<UnifiedAlbumEntry[]>(() => {
  const src = props.albums ?? spaces.value;
  return src
    .filter((item) => !(item as Partial<SpaceSummary>).unlisted)
    .map((item) => {
      const sp = item as Partial<SpaceSummary> & Partial<Album>;
      return {
        id: item.id,
        name: item.name,
        count: sp.mediaCount ?? sp.itemCount ?? sp.count ?? sp.sourceCount ?? 0,
        coverFileIds: sp.coverFileIds ?? [],
        ownerName: sp.owner?.name || null,
        role: sp.role,
      };
    });
});

const effectiveActiveAlbumId = computed(() => props.activeAlbumId ?? props.activeSpaceId ?? null);
const albumCovers = reactive<Record<string, string>>({});
const requestedCoverFiles = new Set<string>();
let alive = true;

async function resolveAlbumCovers(list: readonly UnifiedAlbumEntry[]): Promise<void> {
  await Promise.all(
    list.map(async (alb) => {
      const coverId = alb.coverFileIds?.[0];
      if (!coverId || albumCovers[alb.id] || requestedCoverFiles.has(coverId)) return;
      requestedCoverFiles.add(coverId);
      try {
        const details = await photosApi.details(coverId);
        if (!alive || !details?.item?.hash) return;
        const url = await renditionUrl(details.item.hash, 'thumbnail');
        if (alive && url) albumCovers[alb.id] = url;
      } catch {
        // Fallback: try treating coverId as a hash directly if details failed, else keep placeholder
        try {
          const url = await renditionUrl(coverId, 'thumbnail');
          if (alive && url) albumCovers[alb.id] = url;
        } catch {
          // Keep placeholder cover
        }
      }
    }),
  );
}

watch(
  () => albumsList.value.map((a) => `${a.id}:${a.coverFileIds?.[0] ?? ''}`).join('|'),
  () => {
    void resolveAlbumCovers(albumsList.value);
  },
  { immediate: true },
);

// ----- Storage Folders (Q Space + Yandex Disk) -----
const loadedFolders = ref<GalleryStorageFolder[]>([]);
const allFolders = computed<readonly GalleryStorageFolder[]>(() => props.folders ?? loadedFolders.value);

const folderMap = computed(() => {
  const map = new Map<string, GalleryStorageFolder>();
  for (const f of allFolders.value) map.set(f.id, f);
  return map;
});

const { sidebarMotion, rowMotion } = useSidebarMotion();
const openGroups = ref<Set<string>>(new Set(sidebarMotion ? [] : ['qspace', 'home', 'clouds']));

function toggleGroup(key: string): void {
  const next = new Set(openGroups.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  openGroups.value = next;
}

const ownFolders = computed(() => allFolders.value.filter((f) => f.role !== 'read'));
const sharedFolders = computed(() => allFolders.value.filter((f) => f.role === 'read'));

function buildChildrenMap(list: readonly GalleryStorageFolder[]): Map<string | null, GalleryStorageFolder[]> {
  const map = new Map<string | null, GalleryStorageFolder[]>();
  const present = new Set(list.map((f) => f.id));
  for (const f of list) {
    const pid = f.parentId && present.has(f.parentId) ? f.parentId : null;
    const bucket = map.get(pid) ?? [];
    bucket.push(f);
    map.set(pid, bucket);
  }
  const cmp = (a: GalleryStorageFolder, b: GalleryStorageFolder) =>
    (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || treeFolderName(a).localeCompare(treeFolderName(b), locale.value);
  for (const [pid, bucket] of map) {
    map.set(pid, bucket.slice().sort(cmp));
  }
  return map;
}

const homeChildrenByParent = computed(() => buildChildrenMap(ownFolders.value));
const sharedChildrenByParent = computed(() => buildChildrenMap(sharedFolders.value));

function treeFolderName(folder: GalleryStorageFolder): string {
  return folder.name || (folder as unknown as { title?: string }).title || t('untitled');
}

function treeFileName(item: DriveItem): string {
  return item.name || (item as unknown as { title?: string }).title || t('untitled');
}

const SIDEBAR_FILE_PAGE_SIZE = 8;
const SIDEBAR_FILE_EXPAND_STEP = 20;

const expandedFolders = ref<Set<string>>(new Set());
const folderFiles = reactive<Record<string, DriveItem[]>>({});
const qspaceFolderCursors = reactive<Record<string, string | null>>({});
const qspaceFileLimits = reactive<Record<string, number>>({});
const loadingFolderFiles = new Set<string>();

const folderMoreLabel = computed(() => (locale.value === 'ru' ? 'Действия с папкой' : 'Folder actions'));

function formatShowMoreLabel(remaining: number, hasServerMore = false): string {
  if (locale.value === 'ru') {
    if (remaining > 0) return hasServerMore ? `Показать ещё ${remaining}+…` : `Показать ещё ${remaining}…`;
    return 'Показать ещё…';
  }
  if (remaining > 0) return hasServerMore ? `Show ${remaining}+ more…` : `Show ${remaining} more…`;
  return 'Show more…';
}

async function ensureFolderFiles(folderId: string): Promise<void> {
  if (!showFilesInTree.value || folderFiles[folderId] || loadingFolderFiles.has(folderId)) return;
  loadingFolderFiles.add(folderId);
  try {
    const res = await driveApi.getFolderItems(folderId, { slice: 'media', limit: 30 });
    if (!alive) return;
    folderFiles[folderId] = (res.items ?? []).filter((it) => it.kind !== 'folder' && !it.deletedAt);
    qspaceFolderCursors[folderId] = res.nextCursor ?? null;
  } catch {
    if (alive) {
      folderFiles[folderId] = [];
      qspaceFolderCursors[folderId] = null;
    }
  } finally {
    loadingFolderFiles.delete(folderId);
  }
}

async function showMoreFolderFiles(folderId: string): Promise<void> {
  const nextLimit = (qspaceFileLimits[folderId] ?? SIDEBAR_FILE_PAGE_SIZE) + SIDEBAR_FILE_EXPAND_STEP;
  qspaceFileLimits[folderId] = nextLimit;
  const loaded = folderFiles[folderId] ?? [];
  const cursor = qspaceFolderCursors[folderId];
  if (cursor && loaded.length < nextLimit && !loadingFolderFiles.has(folderId)) {
    loadingFolderFiles.add(folderId);
    try {
      const res = await driveApi.getFolderItems(folderId, { slice: 'media', limit: 30, cursor });
      if (!alive) return;
      const incoming = (res.items ?? []).filter((it) => it.kind !== 'folder' && !it.deletedAt);
      const seen = new Set((folderFiles[folderId] ?? []).map((it) => it.id));
      const merged = [...(folderFiles[folderId] ?? [])];
      for (const it of incoming) {
        if (!seen.has(it.id)) {
          seen.add(it.id);
          merged.push(it);
        }
      }
      folderFiles[folderId] = merged;
      qspaceFolderCursors[folderId] = res.nextCursor ?? null;
    } catch {
      // Keep already loaded items
    } finally {
      loadingFolderFiles.delete(folderId);
    }
  }
}

function invalidateFolderFilesCache(): void {
  for (const key of Object.keys(folderFiles)) {
    delete folderFiles[key];
  }
  for (const key of Object.keys(qspaceFolderCursors)) {
    delete qspaceFolderCursors[key];
  }
  for (const key of Object.keys(qspaceFileLimits)) {
    delete qspaceFileLimits[key];
  }
  loadingFolderFiles.clear();
  if (!showFilesInTree.value) return;
  if (openGroups.value.has('home')) {
    void ensureFolderFiles('root');
  }
  for (const id of expandedFolders.value) {
    void ensureFolderFiles(id);
  }
  for (const folder of allFolders.value) {
    void ensureFolderFiles(folder.id);
  }
}

watch(galleryFolderCacheEpoch, () => {
  invalidateFolderFilesCache();
});

/** Auto-collapse accordion: keep only the active/focused folder's branch expanded. */
function collapseUnrelatedFolders(targetId: string | null, expandSelf: boolean): void {
  const next = new Set<string>();
  if (targetId && folderMap.value.has(targetId)) {
    let cur: GalleryStorageFolder | undefined = folderMap.value.get(targetId);
    if (expandSelf && cur) next.add(cur.id);
    const guard = new Set<string>();
    while (cur?.parentId && !guard.has(cur.parentId)) {
      guard.add(cur.parentId);
      next.add(cur.parentId);
      cur = folderMap.value.get(cur.parentId);
    }
  }
  expandedFolders.value = next;
  if (showFilesInTree.value) {
    for (const id of next) void ensureFolderFiles(id);
  }
}

function ensureFolderGroupOpen(id: string): void {
  const targetGroup = id !== 'root' && folderMap.value.get(id)?.role === 'read' ? 'shared' : 'home';
  if (!openGroups.value.has('qspace') || !openGroups.value.has(targetGroup)) {
    const next = new Set(openGroups.value);
    next.add('qspace');
    next.add(targetGroup);
    openGroups.value = next;
  }
}

function findSidebarScrollContainer(nav: HTMLElement): HTMLElement {
  const marked = nav.closest<HTMLElement>('[data-sidebar-scroll], .dashboard-sidebar-scroll');
  if (marked) return marked;
  let cur: HTMLElement | null = nav;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const oy = window.getComputedStyle(cur).overflowY;
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && cur.scrollHeight > cur.clientHeight) {
        return cur;
      }
    }
    cur = cur.parentElement;
  }
  return nav;
}

function scrollTargetRowIntoView(selector: string): void {
  const run = () => {
    const nav = rootEl.value;
    if (!nav || !alive) return;
    const row = nav.querySelector<HTMLElement>(selector);
    if (!row) return;
    const container = findSidebarScrollContainer(nav);
    const cRect = container.getBoundingClientRect();
    const rRect = row.getBoundingClientRect();
    const containerH = container.clientHeight || cRect.height;
    if (containerH <= 0) return;

    const relativeTop = rRect.top - cRect.top + container.scrollTop;
    const rowH = rRect.height || row.offsetHeight || 30;
    const margin = 12;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + containerH;

    if (relativeTop >= viewTop + margin && relativeTop + rowH <= viewBottom - margin) {
      return;
    }
    const targetTop = Math.max(0, Math.round(relativeTop - containerH / 2 + rowH / 2));
    const reduced =
      typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: targetTop, behavior: reduced ? 'auto' : 'smooth' });
    } else {
      container.scrollTop = targetTop;
    }
  };
  void nextTick(() => {
    run();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => run());
    }
  });
}

function scrollActiveFolderIntoView(id: string): void {
  const safe = id.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const selector = id === 'root' ? '[data-gallery-tree-root="home"]' : `[data-gallery-folder="${safe}"]`;
  scrollTargetRowIntoView(selector);
}

function scrollYandexPathIntoView(path: string): void {
  const norm = normalizeYandexPath(path);
  const safe = norm.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  scrollTargetRowIntoView(`[data-gallery-yandex="${safe}"]`);
}

const YANDEX_TREE_CHILD_LIMIT = 100;
type YandexTreeNode = { items: YandexItem[] | null; total: number; loading: boolean };
const yandexNodes = reactive<Record<string, YandexTreeNode>>({});
const yandexExpandedPaths = ref<Set<string>>(new Set());
const yandexFileLimits = reactive<Record<string, number>>({});

function collapseUnrelatedYandexPaths(targetPath: string | null): void {
  if (yandexExpandedPaths.value.size === 0) return;
  if (!targetPath) {
    yandexExpandedPaths.value = new Set();
    return;
  }
  const norm = normalizeYandexPath(targetPath);
  const parts = norm.split('/').filter(Boolean);
  const allowed = new Set<string>(['/']);
  for (let i = 0; i < parts.length; i++) {
    allowed.add(`/${parts.slice(0, i + 1).join('/')}`);
  }
  const next = new Set<string>();
  for (const p of yandexExpandedPaths.value) {
    if (allowed.has(p)) next.add(p);
  }
  if (next.size !== yandexExpandedPaths.value.size) {
    yandexExpandedPaths.value = next;
  }
}

watch(
  () => props.activeFolderId,
  (id) => {
    if (id) {
      ensureFolderGroupOpen(id);
      collapseUnrelatedFolders(id, true);
      collapseUnrelatedYandexPaths(null);
      scrollActiveFolderIntoView(id);
    } else if (!props.highlightedFolderId) {
      collapseUnrelatedFolders(null, false);
    }
  },
  { immediate: true },
);

watch(
  effectiveActiveAlbumId,
  (albId) => {
    if (albId && !props.activeFolderId && !highlightedQspaceFolderId.value) {
      collapseUnrelatedFolders(null, false);
    }
    if (albId && !props.activeYandexPath && !highlightedYandexFolderPath.value) {
      collapseUnrelatedYandexPaths(null);
    }
  },
);

function normalizeYandexPath(path: string): string {
  let p = path.trim();
  if (p.startsWith('disk:')) p = p.slice('disk:'.length);
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.length > 1 && p.endsWith('/')) p = p.replace(/\/+$/, '');
  return p || '/';
}

const isHighlightedYandexFile = computed(() =>
  typeof props.highlightedFileId === 'string' && props.highlightedFileId.startsWith('yandex:'),
);
const highlightedYandexFilePath = computed<string | null>(() =>
  isHighlightedYandexFile.value && props.highlightedFileId
    ? normalizeYandexPath(props.highlightedFileId.slice('yandex:'.length))
    : null,
);
const highlightedYandexFolderPath = computed<string | null>(() => {
  if (highlightedYandexFilePath.value) return yandexParentPath(highlightedYandexFilePath.value);
  if (typeof props.highlightedFolderId === 'string' && props.highlightedFolderId.startsWith('/')) {
    return normalizeYandexPath(props.highlightedFolderId);
  }
  return null;
});
const highlightedQspaceFolderId = computed<string | null>(() => {
  if (isHighlightedYandexFile.value) return null;
  if (typeof props.highlightedFolderId === 'string' && !props.highlightedFolderId.startsWith('/')) {
    return props.highlightedFolderId;
  }
  return null;
});
const isFileHighlightActive = computed(() => Boolean(showFilesInTree.value && props.highlightedFileId));

const isHomeRootActive = computed(() => {
  if (isFileHighlightActive.value) return false;
  if (props.activeFolderId !== 'root') return false;
  if (highlightedQspaceFolderId.value && highlightedQspaceFolderId.value !== 'root') return false;
  return true;
});
const isHomeRootHighlighted = computed(() => {
  if (isFileHighlightActive.value) return false;
  return props.activeFolderId !== 'root' && highlightedQspaceFolderId.value === 'root';
});

function isFolderRowActive(folderId: string): boolean {
  if (isFileHighlightActive.value) return false;
  if (props.activeFolderId !== folderId) return false;
  if (highlightedQspaceFolderId.value && highlightedQspaceFolderId.value !== folderId) return false;
  return true;
}

function isFolderRowHighlighted(folderId: string): boolean {
  if (isFileHighlightActive.value) return false;
  return props.activeFolderId !== folderId && highlightedQspaceFolderId.value === folderId;
}

function isYandexRowActive(path: string): boolean {
  if (isFileHighlightActive.value) return false;
  const norm = normalizeYandexPath(path);
  const activeNorm = props.activeYandexPath ? normalizeYandexPath(props.activeYandexPath) : null;
  if (activeNorm !== norm) return false;
  if (highlightedYandexFolderPath.value && highlightedYandexFolderPath.value !== norm) return false;
  return true;
}

function isYandexRowHighlighted(path: string): boolean {
  if (isFileHighlightActive.value) return false;
  const norm = normalizeYandexPath(path);
  const activeNorm = props.activeYandexPath ? normalizeYandexPath(props.activeYandexPath) : null;
  return activeNorm !== norm && highlightedYandexFolderPath.value === norm;
}

watch(
  highlightedQspaceFolderId,
  (id) => {
    if (id === 'root') {
      ensureFolderGroupOpen('root');
      collapseUnrelatedFolders(null, false);
      collapseUnrelatedYandexPaths(null);
      if (showFilesInTree.value) void ensureFolderFiles('root');
      scrollActiveFolderIntoView('root');
    } else if (id) {
      ensureFolderGroupOpen(id);
      collapseUnrelatedFolders(id, showFilesInTree.value || id === props.activeFolderId);
      collapseUnrelatedYandexPaths(null);
      if (showFilesInTree.value) void ensureFolderFiles(id);
      scrollActiveFolderIntoView(id);
    } else if (!props.activeFolderId) {
      collapseUnrelatedFolders(null, false);
    }
  },
  { immediate: true },
);

watch(
  [() => props.highlightedFileId, highlightedQspaceFolderId, () => showFilesInTree.value],
  ([fileId, qFolderId, showFiles]) => {
    if (!showFiles || !fileId || fileId.startsWith('yandex:')) return;
    const targetFolder = qFolderId ?? props.activeFolderId ?? 'root';
    if (targetFolder === 'root') {
      ensureFolderGroupOpen('root');
      void ensureFolderFiles('root');
    } else {
      ensureFolderGroupOpen(targetFolder);
      collapseUnrelatedFolders(targetFolder, true);
      void ensureFolderFiles(targetFolder);
    }
    const safeFile = fileId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    scrollTargetRowIntoView(`[data-gallery-tree-file="${safeFile}"]`);
  },
  { immediate: true },
);

watch(allFolders, () => {
  if (props.activeFolderId) {
    ensureFolderGroupOpen(props.activeFolderId);
    collapseUnrelatedFolders(props.activeFolderId, true);
  } else if (highlightedQspaceFolderId.value) {
    if (highlightedQspaceFolderId.value === 'root') {
      ensureFolderGroupOpen('root');
    } else {
      ensureFolderGroupOpen(highlightedQspaceFolderId.value);
      collapseUnrelatedFolders(
        highlightedQspaceFolderId.value,
        showFilesInTree.value || highlightedQspaceFolderId.value === props.activeFolderId,
      );
    }
  }
});

watch(showFilesInTree, (on) => {
  if (!on) return;
  if (highlightedQspaceFolderId.value && highlightedQspaceFolderId.value !== 'root') {
    ensureFolderGroupOpen(highlightedQspaceFolderId.value);
    collapseUnrelatedFolders(highlightedQspaceFolderId.value, true);
  } else if (highlightedYandexFilePath.value) {
    void expandYandexAncestors(highlightedYandexFilePath.value);
  }
  for (const id of expandedFolders.value) {
    void ensureFolderFiles(id);
  }
});

watch(
  [() => showFilesInTree.value, () => allFolders.value.map((f) => f.id).join(',')],
  ([on]) => {
    if (!on) return;
    void ensureFolderFiles('root');
    for (const folder of allFolders.value) {
      void ensureFolderFiles(folder.id);
    }
  },
  { immediate: true },
);

function toggleFolderExpand(folderId: string): void {
  const next = new Set(expandedFolders.value);
  if (next.has(folderId)) {
    next.delete(folderId);
  } else {
    // Accordion: collapse sibling branches not on this folder's ancestor chain
    collapseUnrelatedFolders(folderId, true);
    return;
  }
  expandedFolders.value = next;
}

type TreeRow =
  | { kind: 'folder'; key: string; folder: GalleryStorageFolder; depth: number; expanded: boolean; hasChildren: boolean }
  | { kind: 'file'; key: string; item: DriveItem; folderId: string; depth: number }
  | { kind: 'show-more'; key: string; folderId: string; remaining: number; hasMore: boolean; depth: number };

function buildTreeRowsFor(
  byParent: Map<string | null, GalleryStorageFolder[]>,
  baseDepth: number,
): TreeRow[] {
  const out: TreeRow[] = [];
  const walk = (parentId: string | null, depth: number) => {
    const folders = byParent.get(parentId) ?? [];
    for (const folder of folders) {
      const subFolders = byParent.get(folder.id) ?? [];
      const files = showFilesInTree.value ? (folderFiles[folder.id] ?? []) : [];
      const hasChildren = subFolders.length > 0 || (showFilesInTree.value && files.length > 0);
      const isExpanded = hasChildren && expandedFolders.value.has(folder.id);
      out.push({
        kind: 'folder',
        key: `f:${folder.id}`,
        folder,
        depth,
        expanded: isExpanded,
        hasChildren,
      });
      if (isExpanded) {
        walk(folder.id, depth + 1);
        if (showFilesInTree.value) {
          const limit = qspaceFileLimits[folder.id] ?? SIDEBAR_FILE_PAGE_SIZE;
          const visibleFiles = files.slice(0, limit);
          for (const file of visibleFiles) {
            out.push({
              kind: 'file',
              key: `file:${folder.id}:${file.id}`,
              item: file,
              folderId: folder.id,
              depth: depth + 1,
            });
          }
          const remaining = Math.max(0, files.length - visibleFiles.length);
          const hasMore = Boolean(qspaceFolderCursors[folder.id]);
          if (remaining > 0 || hasMore) {
            out.push({
              kind: 'show-more',
              key: `more:${folder.id}`,
              folderId: folder.id,
              remaining,
              hasMore,
              depth: depth + 1,
            });
          }
        }
      }
    }
  };
  walk(null, baseDepth);
  return out;
}

const homeTreeRows = computed<TreeRow[]>(() => buildTreeRowsFor(homeChildrenByParent.value, 2));
const sharedTreeRows = computed<TreeRow[]>(() => buildTreeRowsFor(sharedChildrenByParent.value, 2));

type QspaceRenderRow =
  | { kind: 'shared-root'; key: string }
  | { kind: 'public-root'; key: string }
  | { kind: 'home-root'; key: string }
  | TreeRow;

const homeHasChildren = computed(
  () => ownFolders.value.length > 0 || (showFilesInTree.value && (folderFiles['root']?.length ?? 0) > 0),
);

const qspaceVisibleRows = computed<QspaceRenderRow[]>(() => {
  if (!openGroups.value.has('qspace')) return [];
  const rows: QspaceRenderRow[] = [{ kind: 'shared-root', key: 'qs:shared' }];
  if (openGroups.value.has('shared')) rows.push(...sharedTreeRows.value);
  rows.push({ kind: 'public-root', key: 'qs:public' });
  rows.push({ kind: 'home-root', key: 'qs:home' });
  if (homeHasChildren.value && openGroups.value.has('home')) {
    rows.push(...homeTreeRows.value);
    if (showFilesInTree.value) {
      const rootFiles = folderFiles['root'] ?? [];
      const limit = qspaceFileLimits['root'] ?? SIDEBAR_FILE_PAGE_SIZE;
      const visibleFiles = rootFiles.slice(0, limit);
      for (const file of visibleFiles) {
        rows.push({
          kind: 'file',
          key: `file:root:${file.id}`,
          item: file,
          folderId: 'root',
          depth: 2,
        });
      }
      const remaining = Math.max(0, rootFiles.length - visibleFiles.length);
      const hasMore = Boolean(qspaceFolderCursors['root']);
      if (remaining > 0 || hasMore) {
        rows.push({
          kind: 'show-more',
          key: 'more:root',
          folderId: 'root',
          remaining,
          hasMore,
          depth: 2,
        });
      }
    }
  }
  return rows;
});

// ----- Yandex Disk (Clouds — full recursive expandable tree) -----
const isYandexPathExpanded = (path: string): boolean => yandexExpandedPaths.value.has(path);

function yandexNodeHasChildren(path: string): boolean {
  if (!yandexStatus.value?.connected) return false;
  const node = yandexNodes[path];
  if (!node?.items) return true;
  if (showFilesInTree.value) {
    return node.items.some((i) => i.type === 'dir' || isYandexMediaItem(i));
  }
  return node.items.some((i) => i.type === 'dir');
}

async function readYandexNode(path: string): Promise<void> {
  if (!yandexNodes[path]) {
    yandexNodes[path] = { items: null, total: 0, loading: false };
  }
  const node = yandexNodes[path]!;
  if (node.loading) return;
  node.loading = true;
  try {
    const listing = await yandexDisk.list(path, { limit: YANDEX_TREE_CHILD_LIMIT, sort: 'name' });
    if (!alive) return;
    node.items = [...(listing.items ?? [])].sort((a, b) => {
      const dirDiff = Number(b.type === 'dir') - Number(a.type === 'dir');
      if (dirDiff !== 0) return dirDiff;
      return (a.name || '').localeCompare(b.name || '', locale.value, { sensitivity: 'base' });
    });
    node.total = listing.total ?? node.items.length;
  } catch (err) {
    noteYandexError(err);
    if (alive) {
      node.items = [];
      node.total = 0;
    }
  } finally {
    node.loading = false;
  }
}

async function refreshYandex(path?: string): Promise<void> {
  if (!yandexStatus.value?.connected) return;
  if (typeof path === 'string' && path.trim().length > 0) {
    const norm = normalizeYandexPath(path);
    const targets = new Set<string>([norm]);
    if (norm !== '/') {
      const parent = yandexParentPath(norm);
      if (yandexNodes[parent] || parent === '/') {
        targets.add(parent);
      }
    }
    await Promise.all([...targets].map((p) => readYandexNode(p)));
    return;
  }
  const cachedPaths = Object.keys(yandexNodes);
  if (cachedPaths.length === 0) {
    await readYandexNode('/');
    return;
  }
  await Promise.all(cachedPaths.map((p) => readYandexNode(p)));
}

async function toggleYandexPath(path: string): Promise<void> {
  if (isYandexPathExpanded(path)) {
    const prefix = path === '/' ? '/' : `${path}/`;
    const next = new Set<string>();
    for (const p of yandexExpandedPaths.value) {
      if (p !== path && !(path === '/' ? p.startsWith('/') : p.startsWith(prefix))) {
        next.add(p);
      }
    }
    yandexExpandedPaths.value = next;
    return;
  }
  if (!yandexNodes[path]?.items && !yandexNodes[path]?.loading) {
    await readYandexNode(path);
  }
  if (!alive) return;
  if (!yandexNodeHasChildren(path)) return;
  const next = new Set(yandexExpandedPaths.value);
  next.add(path);
  yandexExpandedPaths.value = next;

  const dirs = (yandexNodes[path]?.items ?? [])
    .filter((i) => i.type === 'dir')
    .slice(0, 30);
  for (const dir of dirs) {
    if (!yandexNodes[dir.path]?.items && !yandexNodes[dir.path]?.loading) {
      void readYandexNode(dir.path);
    }
  }
}

async function expandYandexAncestors(path: string, collapseUnrelated = false): Promise<void> {
  if (!openGroups.value.has('clouds')) {
    const nextGroups = new Set(openGroups.value);
    nextGroups.add('clouds');
    openGroups.value = nextGroups;
  }
  if (!yandexStatus.value?.connected) return;
  const parts = path.split('/').filter(Boolean);
  const ancestors: string[] = ['/'];
  for (let i = 0; i < parts.length - 1; i++) {
    ancestors.push(`/${parts.slice(0, i + 1).join('/')}`);
  }
  const nextExp = collapseUnrelated ? new Set<string>() : new Set(yandexExpandedPaths.value);
  for (const anc of ancestors) {
    if (!yandexNodes[anc]?.items && !yandexNodes[anc]?.loading) {
      await readYandexNode(anc);
    }
    if (!alive) return;
    if (yandexNodeHasChildren(anc)) {
      nextExp.add(anc);
    }
  }
  yandexExpandedPaths.value = nextExp;

  const lastAnc = ancestors[ancestors.length - 1]!;
  const siblingDirs = (yandexNodes[lastAnc]?.items ?? []).filter((i) => i.type === 'dir').slice(0, 30);
  for (const dir of siblingDirs) {
    if (!yandexNodes[dir.path]?.items && !yandexNodes[dir.path]?.loading) {
      void readYandexNode(dir.path);
    }
  }
}

watch(
  [() => props.activeYandexPath, () => yandexStatus.value?.connected],
  ([path, connected]) => {
    if (path && connected) {
      collapseUnrelatedFolders(null, false);
      void expandYandexAncestors(path, true).then(() => {
        if (alive && props.activeYandexPath === path) {
          scrollYandexPathIntoView(path);
        }
      });
    } else if (path && !openGroups.value.has('clouds')) {
      const nextGroups = new Set(openGroups.value);
      nextGroups.add('clouds');
      openGroups.value = nextGroups;
    } else if (!path && !highlightedYandexFolderPath.value) {
      collapseUnrelatedYandexPaths(null);
    }
  },
  { immediate: true },
);

watch(
  [highlightedYandexFilePath, highlightedYandexFolderPath, () => showFilesInTree.value, () => yandexStatus.value?.connected],
  ([yFilePath, yFolderPath, showFiles, connected]) => {
    if (!connected) return;
    if (showFiles && yFilePath) {
      collapseUnrelatedFolders(null, false);
      void expandYandexAncestors(yFilePath, true).then(() => {
        if (alive) {
          const safe = yFilePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          scrollTargetRowIntoView(`[data-gallery-yandex-file="${safe}"]`);
        }
      });
    } else if (yFolderPath) {
      collapseUnrelatedFolders(null, false);
      void expandYandexAncestors(yFolderPath, true).then(() => {
        if (alive) {
          scrollYandexPathIntoView(yFolderPath);
        }
      });
    } else if (!props.activeYandexPath) {
      collapseUnrelatedYandexPaths(null);
    }
  },
  { immediate: true },
);

type YandexTreeRow =
  | { kind: 'dir'; key: string; item: YandexItem; path: string; depth: number; expanded: boolean; hasChildren: boolean }
  | { kind: 'file'; key: string; item: YandexItem; path: string; parentPath: string; depth: number }
  | { kind: 'show-more'; key: string; parentPath: string; remaining: number; hasMore: boolean; depth: number };

function showMoreYandexFiles(parentPath: string): void {
  const node = yandexNodes[parentPath];
  const files = node?.items ? node.items.filter(isYandexMediaItem) : [];
  const currentLimit = yandexFileLimits[parentPath] ?? SIDEBAR_FILE_PAGE_SIZE;
  if (currentLimit >= files.length && node && node.total > (node.items?.length ?? 0)) {
    onSelectYandex(parentPath);
    return;
  }
  yandexFileLimits[parentPath] = currentLimit + SIDEBAR_FILE_EXPAND_STEP;
}

const yandexRootExpandable = computed(() => yandexNodeHasChildren('/'));
const yandexRootExpanded = computed(() => yandexRootExpandable.value && isYandexPathExpanded('/'));

const yandexTreeRows = computed<YandexTreeRow[]>(() => {
  if (!yandexRootExpanded.value) return [];
  const rows: YandexTreeRow[] = [];
  const walk = (parentPath: string, depth: number, visited: Set<string>) => {
    const node = yandexNodes[parentPath];
    if (!node?.items) return;
    const dirs = node.items.filter((i) => i.type === 'dir');
    const files = showFilesInTree.value ? node.items.filter(isYandexMediaItem) : [];
    for (const dir of dirs) {
      if (visited.has(dir.path)) continue;
      const hasChildren = yandexNodeHasChildren(dir.path);
      const expanded = hasChildren && isYandexPathExpanded(dir.path);
      rows.push({
        kind: 'dir',
        key: `yd:${dir.path}`,
        item: dir,
        path: dir.path,
        depth,
        expanded,
        hasChildren,
      });
      if (expanded) {
        const nextVisited = new Set(visited);
        nextVisited.add(dir.path);
        walk(dir.path, depth + 1, nextVisited);
      }
    }
    const limit = yandexFileLimits[parentPath] ?? SIDEBAR_FILE_PAGE_SIZE;
    const visibleFiles = files.slice(0, limit);
    for (const file of visibleFiles) {
      rows.push({
        kind: 'file',
        key: `yf:${file.path}`,
        item: file,
        path: file.path,
        parentPath,
        depth,
      });
    }
    const extraServerItems = Math.max(0, (node.total ?? 0) - node.items.length);
    const remainingLoaded = Math.max(0, files.length - visibleFiles.length);
    const remaining = remainingLoaded + (showFilesInTree.value && files.length > 0 ? extraServerItems : 0);
    if (remaining > 0) {
      rows.push({
        kind: 'show-more',
        key: `ymore:${parentPath}`,
        parentPath,
        remaining,
        hasMore: extraServerItems > 0 && remainingLoaded === 0,
        depth,
      });
    }
  };
  walk('/', 2, new Set(['/']));
  return rows;
});

function onSelectYandex(path: string): void {
  collapseUnrelatedFolders(null, false);
  collapseUnrelatedYandexPaths(path);
  emit('select-yandex', path);
}

// ----- Group DnD Helpers -----
function isTechnicalFolder(folder: GalleryStorageFolder): boolean {
  const lower = (folder.name || '').trim().toLowerCase();
  return lower === 'unsorted' || lower === 'default';
}

function isFolderDraggable(folder: GalleryStorageFolder): boolean {
  if (folder.shared) return false;
  const role = folder.role ?? 'owner';
  return role === 'owner' && !isTechnicalFolder(folder);
}

function isDescendantOrSelf(targetFolderId: string, draggedFolderId: string): boolean {
  if (targetFolderId === draggedFolderId) return true;
  const visited = new Set<string>();
  let cur = folderMap.value.get(targetFolderId);
  while (cur) {
    if (cur.id === draggedFolderId) return true;
    if (visited.has(cur.id)) break;
    visited.add(cur.id);
    cur = cur.parentId ? folderMap.value.get(cur.parentId) : undefined;
  }
  return false;
}

function extractDroppedItems(e: DragEvent): {
  fileIds: string[];
  folderIds: string[];
  yandexFolderPaths: string[];
  yandexFilePaths: string[];
} {
  const payload = dnd.readGroupDragFromEvent(e);
  if (!payload || payload.items.length === 0) {
    return { fileIds: [], folderIds: [], yandexFolderPaths: [], yandexFilePaths: [] };
  }
  const fileIds: string[] = [];
  const folderIds: string[] = [];
  const yandexFolderPaths: string[] = [];
  const yandexFilePaths: string[] = [];
  for (const it of payload.items) {
    if (!it.id && !it.path) continue;
    if (
      it.kind === 'yandex-folder'
      || it.kind === 'yandex-dir'
      || it.kind === 'yandex-root'
      || it.key?.startsWith('yandex-folder:')
    ) {
      const p = it.path || it.id;
      if (p && !yandexFolderPaths.includes(p)) yandexFolderPaths.push(p);
    } else if (
      it.kind === 'yandex-file'
      || it.id?.startsWith('yandex:')
      || it.key?.startsWith('yandex-file:')
      || it.key?.startsWith('yandex:')
    ) {
      const p = it.path || (it.id?.startsWith('yandex:') ? it.id.slice('yandex:'.length) : it.id);
      if (p && !yandexFilePaths.includes(p)) yandexFilePaths.push(p);
    } else if (it.kind === 'folder' || it.key?.startsWith('folder:')) {
      if (it.id && !folderIds.includes(it.id)) folderIds.push(it.id);
    } else {
      if (it.id && !fileIds.includes(it.id)) fileIds.push(it.id);
    }
  }
  return { fileIds, folderIds, yandexFolderPaths, yandexFilePaths };
}

function canDropOnFolder(targetFolderId: string | null, e?: DragEvent): boolean {
  if (targetFolderId !== null) {
    const target = folderMap.value.get(targetFolderId);
    if (target && (target.role === 'read' || target.shared)) return false;
  }
  const payload = dnd.activeDrag.value ?? (e ? dnd.readGroupDragFromEvent(e) : null);
  if (!payload || payload.items.length === 0) return true;
  if (targetFolderId !== null) {
    for (const it of payload.items) {
      if (it.kind === 'folder' || it.key?.startsWith('folder:')) {
        if (isDescendantOrSelf(targetFolderId, it.id)) return false;
      }
    }
  }
  return true;
}

function canDropOnAlbum(albumId: string, e?: DragEvent): boolean {
  const alb = albumsList.value.find((a) => a.id === albumId);
  if (alb && alb.role === 'viewer') return false;
  const payload = dnd.activeDrag.value ?? (e ? dnd.readGroupDragFromEvent(e) : null);
  if (!payload || payload.items.length === 0) return true;
  return payload.items.some((it) => Boolean(it.id || it.path));
}

function isYandexDescendantOrSelf(targetPath: string, draggedPath: string): boolean {
  const target = normalizeYandexPath(targetPath);
  const dragged = normalizeYandexPath(draggedPath);
  if (dragged === '/') return true;
  if (target === dragged) return true;
  return target.startsWith(`${dragged}/`);
}

function isYandexDragEntry(it: { kind?: string; id?: string; key?: string }): boolean {
  return (
    it.kind === 'yandex-folder'
    || it.kind === 'yandex-dir'
    || it.kind === 'yandex-root'
    || it.kind === 'yandex-file'
    || Boolean(it.id?.startsWith('yandex:'))
    || Boolean(it.key?.startsWith('yandex-folder:'))
    || Boolean(it.key?.startsWith('yandex-file:'))
    || Boolean(it.key?.startsWith('yandex:'))
  );
}

function canDropOnYandex(targetPath: string, e?: DragEvent): boolean {
  if (!yandexStatus.value?.connected) return false;
  const normTarget = normalizeYandexPath(targetPath);
  const payload = dnd.activeDrag.value ?? (e ? dnd.readGroupDragFromEvent(e) : null);
  if (!payload) {
    return Boolean(e && hasDataTransferFiles(e));
  }
  if (payload.items.length === 0) return false;
  return payload.items.some((it) => {
    if (
      it.kind === 'yandex-folder'
      || it.kind === 'yandex-dir'
      || it.kind === 'yandex-root'
      || it.key?.startsWith('yandex-folder:')
    ) {
      const srcPath = it.path || it.id;
      if (!srcPath) return false;
      const normSrc = normalizeYandexPath(srcPath);
      if (normSrc === '/') return false;
      return normalizeYandexPath(yandexParentPath(normSrc)) !== normTarget && !isYandexDescendantOrSelf(normTarget, normSrc);
    }
    if (it.kind === 'yandex-file' || it.id?.startsWith('yandex:') || it.key?.startsWith('yandex-file:') || it.key?.startsWith('yandex:')) {
      const srcPath = it.path || (it.id?.startsWith('yandex:') ? it.id.slice('yandex:'.length) : it.id);
      if (!srcPath) return false;
      const normSrc = normalizeYandexPath(srcPath);
      return normalizeYandexPath(yandexParentPath(normSrc)) !== normTarget;
    }
    return Boolean(!isYandexDragEntry(it) && it.id);
  });
}

function isLeavingRow(e: DragEvent): boolean {
  const current = e.currentTarget as HTMLElement | null;
  const related = e.relatedTarget as Node | null;
  return !(current && related && current.contains(related));
}

function isDropActive(kind: 'favorites' | 'album' | 'folder' | 'yandex', id: string): boolean {
  const target = dnd.dropTarget.value;
  return Boolean(target && target.kind === kind && target.id === id);
}

function onFavDragOver(): void {
  dnd.setGroupDropTarget({ kind: 'favorites', id: 'favorites' });
}

function onFavDragLeave(): void {
  if (isDropActive('favorites', 'favorites')) dnd.setGroupDropTarget(null);
}

function onFavDrop(e: DragEvent): void {
  const { fileIds, yandexFilePaths } = extractDroppedItems(e);
  dnd.endGroupDrag();
  if (yandexFilePaths.length > 0) {
    const yandexIds = yandexFilePaths.map((p) => `yandex:${p}`);
    prefs.addFavorites(yandexIds);
    if (fileIds.length === 0) {
      toast.show(`${t('explorerAddToFavorites')} (${yandexIds.length})`, 'success');
    }
  }
  if (fileIds.length > 0) emit('drop-favorites', fileIds);
}

function onAlbumDragOver(e: DragEvent, albumId: string): void {
  if (!canDropOnAlbum(albumId, e)) {
    if (isDropActive('album', albumId)) dnd.setGroupDropTarget(null);
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    return;
  }
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  dnd.setGroupDropTarget({ kind: 'album', id: albumId });
}

function onAlbumDragLeave(e: DragEvent, albumId: string): void {
  if (!isLeavingRow(e)) return;
  if (isDropActive('album', albumId)) dnd.setGroupDropTarget(null);
}

async function onAlbumDrop(e: DragEvent, albumId: string): Promise<void> {
  const { fileIds, folderIds, yandexFolderPaths, yandexFilePaths } = extractDroppedItems(e);
  dnd.endGroupDrag();
  if (!canDropOnAlbum(albumId, e)) return;
  if (yandexFolderPaths.length > 0 || yandexFilePaths.length > 0) {
    let added = 0;
    let hadError = false;
    for (const path of yandexFolderPaths) {
      try {
        await spacesApi.addYandexFolder(albumId, path);
        added++;
      } catch {
        hadError = true;
      }
    }
    if (yandexFilePaths.length > 0) {
      try {
        const res = await spacesApi.addItems(albumId, { yandexPaths: yandexFilePaths });
        added += typeof res?.added === 'number' ? res.added : yandexFilePaths.length;
      } catch {
        hadError = true;
      }
    }
    const albumName = albumsList.value.find((a) => a.id === albumId)?.name ?? '';
    if (added > 0) {
      void loadSpaces(true);
      emit('album-sources-changed', albumId);
      toast.show(
        t('photosAddedToAlbumToast').replace('{n}', String(added)).replace('{album}', albumName),
        'success',
      );
    } else if (hadError) {
      toast.show(t('spaceActionFailed'), 'error');
    } else {
      toast.show(t('photosAlreadyInAlbumToast').replace('{album}', albumName), 'info');
    }
  }
  if (fileIds.length > 0 || folderIds.length > 0) emit('drop-album', albumId, fileIds, folderIds);
}

function onYandexRootDragStart(e: DragEvent): void {
  dnd.startGroupDrag(
    {
      source: 'tree',
      items: [
        {
          key: 'yandex-folder:/',
          id: '/',
          kind: 'yandex-folder',
          name: t('yandexDisk'),
          path: '/',
        },
      ],
    },
    e,
  );
}

function onYandexFolderDragStart(e: DragEvent, item: YandexItem): void {
  dnd.startGroupDrag(
    {
      source: 'tree',
      items: [
        {
          key: `yandex-folder:${item.path}`,
          id: item.path,
          kind: 'yandex-folder',
          name: item.name,
          path: item.path,
        },
      ],
    },
    e,
  );
}

function onYandexFileDragStart(e: DragEvent, item: YandexItem): void {
  dnd.startGroupDrag(
    {
      source: 'tree',
      items: [
        {
          key: `yandex:${item.path}`,
          id: item.path,
          kind: 'yandex-file',
          name: item.name,
          path: item.path,
        },
      ],
    },
    e,
  );
}

function onYandexContextMenu(event: MouseEvent, path: string, name: string): void {
  closeAlbumCtxMenu();
  emit('yandex-contextmenu', { event, path, name });
}

function onYandexDragOver(e: DragEvent, targetPath: string): void {
  if (!canDropOnYandex(targetPath, e)) {
    if (isDropActive('yandex', targetPath)) dnd.setGroupDropTarget(null);
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  const payload = dnd.activeDrag.value ?? dnd.readGroupDragFromEvent(e);
  const isInternalYandexMove = Boolean(payload?.items.some((it) => isYandexDragEntry(it)));
  if (e.dataTransfer) e.dataTransfer.dropEffect = isInternalYandexMove ? 'move' : 'copy';
  dnd.setGroupDropTarget({ kind: 'yandex', id: targetPath });
  if (yandexNodeHasChildren(targetPath) && !isYandexPathExpanded(targetPath)) {
    dnd.scheduleSpringExpand(`yandex:${targetPath}`, () => {
      if (!isYandexPathExpanded(targetPath)) void toggleYandexPath(targetPath);
    });
  }
}

function onYandexDragLeave(e: DragEvent, targetPath: string): void {
  if (!isLeavingRow(e)) return;
  if (isDropActive('yandex', targetPath)) dnd.setGroupDropTarget(null);
  dnd.cancelSpringExpand();
}

async function onYandexDrop(e: DragEvent, targetPath: string): Promise<void> {
  if (!yandexStatus.value?.connected) return;
  if (!canDropOnYandex(targetPath, e)) {
    dnd.endGroupDrag();
    return;
  }
  e.stopPropagation();
  const normTarget = normalizeYandexPath(targetPath);
  const hasInternalPayload = Boolean(dnd.activeDrag.value ?? dnd.readGroupDragFromEvent(e));
  const externalFiles = !hasInternalPayload ? Array.from(e.dataTransfer?.files ?? []) : [];
  if (externalFiles.length > 0) {
    dnd.endGroupDrag();
    emit('drop-external-files-yandex', normTarget, externalFiles);
    return;
  }

  const { fileIds, folderIds, yandexFolderPaths, yandexFilePaths } = extractDroppedItems(e);
  dnd.endGroupDrag();

  if (fileIds.length > 0 || folderIds.length > 0) {
    emit('drop-yandex', normTarget, fileIds, folderIds);
  }

  const validFiles = yandexFilePaths
    .map((p) => normalizeYandexPath(p))
    .filter((p) => normalizeYandexPath(yandexParentPath(p)) !== normTarget);
  const validFolders = yandexFolderPaths
    .map((p) => normalizeYandexPath(p))
    .filter((p) => p !== '/' && normalizeYandexPath(yandexParentPath(p)) !== normTarget && !isYandexDescendantOrSelf(normTarget, p));
  const validYandexPaths = [...new Set([...validFiles, ...validFolders])];
  if (validYandexPaths.length === 0) return;

  const affectedParents = new Set<string>([normTarget]);
  const movedFolders: string[] = [];
  let moved = 0;
  for (const fromPath of validYandexPaths) {
    const itemName = fromPath.split('/').filter(Boolean).pop();
    if (!itemName) continue;
    const toPath = joinYandexPath(normTarget, itemName);
    affectedParents.add(normalizeYandexPath(yandexParentPath(fromPath)));
    try {
      const outcome = await yandexDisk.move(fromPath, toPath);
      if (outcome && outcome.status === 'pending') {
        await settleYandexOutcome(outcome);
      }
      moved++;
      if (validFolders.includes(fromPath)) movedFolders.push(fromPath);
    } catch (err) {
      noteYandexError(err);
    }
  }
  for (const movedDir of movedFolders) {
    const dirPrefix = `${movedDir}/`;
    for (const key of Object.keys(yandexNodes)) {
      if (key === movedDir || key.startsWith(dirPrefix)) {
        delete yandexNodes[key];
      }
    }
    const nextExpanded = new Set<string>();
    for (const exp of yandexExpandedPaths.value) {
      if (exp !== movedDir && !exp.startsWith(dirPrefix)) nextExpanded.add(exp);
    }
    yandexExpandedPaths.value = nextExpanded;
  }
  for (const p of affectedParents) {
    if (yandexNodes[p] || p === normTarget) {
      void readYandexNode(p);
    }
  }
  if (moved > 0) {
    invalidateYandexMediaLibrary();
    void invalidateYandexFolderCache([...affectedParents, ...movedFolders]);
    const folderLabel = normTarget === '/' ? t('yandexDisk') : (normTarget.split('/').filter(Boolean).pop() ?? normTarget);
    toast.show(
      t('bulkMovedTo').replace('{folder}', folderLabel).replace('{n}', String(moved)),
      'success',
    );
  } else {
    toast.show(t('yandexOperationFailed'), 'error');
  }
}

function onHomeDragOver(e: DragEvent): void {
  if (!canDropOnFolder(null, e)) {
    if (isDropActive('folder', 'root')) dnd.setGroupDropTarget(null);
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    return;
  }
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  dnd.setGroupDropTarget({ kind: 'folder', id: 'root' });
  if (homeHasChildren.value && !openGroups.value.has('home')) {
    dnd.scheduleSpringExpand('home', () => {
      const next = new Set(openGroups.value);
      next.add('home');
      openGroups.value = next;
    });
  }
}

function onHomeDragLeave(e: DragEvent): void {
  if (!isLeavingRow(e)) return;
  if (isDropActive('folder', 'root')) dnd.setGroupDropTarget(null);
  dnd.cancelSpringExpand();
}

function onHomeDrop(e: DragEvent): void {
  const { fileIds, folderIds, yandexFolderPaths, yandexFilePaths } = extractDroppedItems(e);
  dnd.endGroupDrag();
  const yandexPaths = [...new Set([...yandexFolderPaths, ...yandexFilePaths])];
  if (yandexPaths.length > 0) {
    emit('drop-folder', null, fileIds, folderIds, yandexPaths);
  } else if (fileIds.length > 0 || folderIds.length > 0) {
    emit('drop-folder', null, fileIds, folderIds);
  }
}

function onFolderDragStart(e: DragEvent, folder: GalleryStorageFolder): void {
  if (!isFolderDraggable(folder)) {
    e.preventDefault();
    return;
  }
  dnd.startGroupDrag(
    {
      source: 'tree',
      items: [
        {
          key: `folder:${folder.id}`,
          id: folder.id,
          kind: 'folder',
          name: treeFolderName(folder),
          folderId: folder.parentId ?? null,
        },
      ],
    },
    e,
  );
}

function onFolderDragEnd(): void {
  dnd.endGroupDrag();
}

function onFolderDragOver(e: DragEvent, folderId: string): void {
  if (!canDropOnFolder(folderId, e)) {
    if (isDropActive('folder', folderId)) dnd.setGroupDropTarget(null);
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    return;
  }
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  dnd.setGroupDropTarget({ kind: 'folder', id: folderId });
  dnd.scheduleSpringExpand(folderId, () => {
    collapseUnrelatedFolders(folderId, true);
  });
}

function onFolderDragLeave(e: DragEvent, folderId: string): void {
  if (!isLeavingRow(e)) return;
  if (isDropActive('folder', folderId)) dnd.setGroupDropTarget(null);
  dnd.cancelSpringExpand();
}

function onFolderDrop(e: DragEvent, folderId: string): void {
  const { fileIds, folderIds, yandexFolderPaths, yandexFilePaths } = extractDroppedItems(e);
  dnd.endGroupDrag();
  const target = folderMap.value.get(folderId);
  if (target && (target.role === 'read' || target.shared)) return;
  const validFolderIds = folderIds.filter((fid) => !isDescendantOrSelf(folderId, fid));
  const yandexPaths = [...new Set([...yandexFolderPaths, ...yandexFilePaths])];
  if (yandexPaths.length > 0) {
    emit('drop-folder', folderId, fileIds, validFolderIds, yandexPaths);
  } else if (fileIds.length > 0 || validFolderIds.length > 0) {
    emit('drop-folder', folderId, fileIds, validFolderIds);
  }
}

function onFolderContextMenu(event: MouseEvent, folder: GalleryStorageFolder): void {
  closeAlbumCtxMenu();
  emit('folder-contextmenu', { event, folderId: folder.id });
}

function onSelectSection(section: GallerySection): void {
  if (section === 'people') return;
  collapseUnrelatedFolders(null, false);
  collapseUnrelatedYandexPaths(null);
  emit('select-section', section);
}

function onSelectTrash(): void {
  collapseUnrelatedFolders(null, false);
  collapseUnrelatedYandexPaths(null);
  emit('select-section', 'trash');
  emit('open-trash');
}

function onSelectAlbum(albumId: string): void {
  collapseUnrelatedFolders(null, false);
  collapseUnrelatedYandexPaths(null);
  emit('select-album', albumId);
}

function onSelectFolder(folderId: string): void {
  collapseUnrelatedFolders(folderId, true);
  collapseUnrelatedYandexPaths(null);
  emit('select-folder', folderId);
}

const isLibrarySectionActive = (sec: GallerySection): boolean =>
  !tg?.active && !effectiveActiveAlbumId.value && !props.activeFolderId && !props.activeYandexPath && props.activeSection === sec;

const rowIndent = (depth: number): CSSProperties => ({
  '--gs-depth': Math.max(0, depth),
} as CSSProperties);

const libItems = computed<Array<{
  key: GallerySection;
  label: string;
  count?: number;
  soon?: boolean;
  icon: typeof ImageIcon;
}>>(() => [
  { key: 'library', label: t('galleryLibrary'), count: props.counts.library, icon: ImageIcon },
  { key: 'photos', label: t('galleryPhotosOnly'), count: props.counts.photos, icon: Camera },
  { key: 'people', label: t('galleryPeople'), soon: true, icon: Users },
  { key: 'favorites', label: t('galleryFavorites'), count: props.counts.favorites, icon: Heart },
  { key: 'mine', label: t('galleryMine'), count: props.counts.mine, icon: Crown },
  { key: 'recent', label: t('galleryRecent'), count: props.counts.recent, icon: Clock },
  { key: 'videos', label: t('galleryVideos'), count: props.counts.videos, icon: Video },
]);

onMounted(async () => {
  void loadSpaces();
  void loadYandex();

  if (props.folders === undefined) {
    try {
      const res = await resourceFolders.list();
      if (alive) {
        const own = (res.own ?? []).map((f: ResourceFolderSummary) => ({
          id: f.id,
          name: f.name,
          parentId: f.parentId ?? null,
          sortOrder: f.sortOrder,
          role: f.role ?? ('owner' as const),
        }));
        const shared = (res.shared ?? []).map((f: ResourceFolderSummary) => ({
          id: f.id,
          name: f.name,
          parentId: f.parentId ?? null,
          sortOrder: f.sortOrder,
          role: f.role ?? ('read' as const),
        }));
        loadedFolders.value = [...own, ...shared];
      }
    } catch {
      // Fallback to drive root folders
      try {
        const res = await driveApi.getFolderItems('root', { slice: 'all', sort: 'name', order: 'asc' });
        if (alive) {
          loadedFolders.value = (res.items ?? [])
            .filter((it) => it.kind === 'folder')
            .map((it) => ({ id: it.id, name: it.name || t('untitled'), parentId: null, role: 'owner' as const }));
        }
      } catch {
        // Storage folders optional
      }
    }
  }
});

// ----- Album Context Menu (ПКМ, B-023 + B-019 outside-click/Escape dismissal) -----
interface AlbumCtxMenuState {
  x: number;
  y: number;
  album: UnifiedAlbumEntry;
}

const albumCtxMenu = ref<AlbumCtxMenuState | null>(null);
const albumCtxMenuEl = ref<HTMLElement | null>(null);
let albumCtxListenersAttached = false;
let pointerInsideAlbumCtx = false;
let pointerInsideAlbumCtxTimer: ReturnType<typeof setTimeout> | null = null;

const isAlbumOwner = (alb: UnifiedAlbumEntry): boolean => !alb.role || alb.role === 'owner';

function clearPointerInsideAlbumCtx(): void {
  pointerInsideAlbumCtx = false;
  if (pointerInsideAlbumCtxTimer !== null) {
    clearTimeout(pointerInsideAlbumCtxTimer);
    pointerInsideAlbumCtxTimer = null;
  }
}

function markPointerInsideAlbumCtx(): void {
  clearPointerInsideAlbumCtx();
  pointerInsideAlbumCtx = true;
  pointerInsideAlbumCtxTimer = setTimeout(() => {
    pointerInsideAlbumCtx = false;
    pointerInsideAlbumCtxTimer = null;
  }, 400);
}

function isInsideAlbumCtxMenu(target: Node | null): boolean {
  if (!target) return false;
  return Boolean(albumCtxMenuEl.value?.contains(target));
}

function onAlbumCtxOutsidePointer(e: Event): void {
  if (!albumCtxMenu.value) return;
  const target = e.target as Node | null;
  if (isInsideAlbumCtxMenu(target)) return;
  closeAlbumCtxMenu();
}

function onAlbumCtxDocFocusIn(e: FocusEvent): void {
  if (!albumCtxMenu.value || pointerInsideAlbumCtx) return;
  const target = e.target as Node | null;
  if (isInsideAlbumCtxMenu(target)) return;
  closeAlbumCtxMenu();
}

function onAlbumCtxFocusOut(e: FocusEvent): void {
  if (!albumCtxMenu.value || pointerInsideAlbumCtx) return;
  const next = e.relatedTarget as Node | null;
  if (next && isInsideAlbumCtxMenu(next)) return;
  if (!next) return;
  closeAlbumCtxMenu();
}

function onAlbumCtxKeydown(e: KeyboardEvent): void {
  if (!albumCtxMenu.value) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeAlbumCtxMenu();
  }
}

function onAlbumCtxWindowScroll(e: Event): void {
  if (!albumCtxMenu.value) return;
  const target = e.target as Node | null;
  if (isInsideAlbumCtxMenu(target)) return;
  closeAlbumCtxMenu();
}

function attachAlbumCtxListeners(): void {
  if (albumCtxListenersAttached) return;
  albumCtxListenersAttached = true;
  window.addEventListener('pointerdown', onAlbumCtxOutsidePointer, true);
  window.addEventListener('mousedown', onAlbumCtxOutsidePointer, true);
  window.addEventListener('click', onAlbumCtxOutsidePointer, true);
  window.addEventListener('keydown', onAlbumCtxKeydown, true);
  document.addEventListener('focusin', onAlbumCtxDocFocusIn, true);
  window.addEventListener('blur', closeAlbumCtxMenu);
  window.addEventListener('scroll', onAlbumCtxWindowScroll, true);
}

function detachAlbumCtxListeners(): void {
  if (!albumCtxListenersAttached) return;
  albumCtxListenersAttached = false;
  window.removeEventListener('pointerdown', onAlbumCtxOutsidePointer, true);
  window.removeEventListener('mousedown', onAlbumCtxOutsidePointer, true);
  window.removeEventListener('click', onAlbumCtxOutsidePointer, true);
  window.removeEventListener('keydown', onAlbumCtxKeydown, true);
  document.removeEventListener('focusin', onAlbumCtxDocFocusIn, true);
  window.removeEventListener('blur', closeAlbumCtxMenu);
  window.removeEventListener('scroll', onAlbumCtxWindowScroll, true);
}

function closeAlbumCtxMenu(): void {
  albumCtxMenu.value = null;
  clearPointerInsideAlbumCtx();
  detachAlbumCtxListeners();
}

function openAlbumCtxMenu(e: MouseEvent, alb: UnifiedAlbumEntry): void {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const x = Math.max(8, Math.min(e.clientX, vw - 220));
  const y = Math.max(8, Math.min(e.clientY, vh - 210));
  albumCtxMenu.value = { x, y, album: alb };
  attachAlbumCtxListeners();
  void nextTick(() => {
    albumCtxMenuEl.value?.focus({ preventScroll: true });
  });
}

function ctxOpenAlbum(): void {
  const alb = albumCtxMenu.value?.album;
  closeAlbumCtxMenu();
  if (!alb) return;
  onSelectAlbum(alb.id);
}

function ctxShareAlbum(): void {
  const alb = albumCtxMenu.value?.album;
  closeAlbumCtxMenu();
  if (!alb) return;
  emit('share-album', alb.id);
}

async function ctxRenameAlbum(): Promise<void> {
  const alb = albumCtxMenu.value?.album;
  closeAlbumCtxMenu();
  if (!alb || !isAlbumOwner(alb)) return;
  const nextName = (await promptDialog({
    title: t('rename'),
    value: alb.name,
    confirmLabel: t('rename'),
    cancelLabel: t('cancel'),
  }))?.trim();
  if (!nextName || nextName === alb.name) return;
  try {
    await spacesApi.rename(alb.id, nextName);
    await loadSpaces(true);
  } catch {
    toast.show(t('spaceActionFailed'), 'error');
  }
}

async function ctxDeleteAlbum(): Promise<void> {
  const alb = albumCtxMenu.value?.album;
  closeAlbumCtxMenu();
  if (!alb || !isAlbumOwner(alb)) return;
  const confirmed = await confirmDialog({
    title: t('spaceDeleteTitle').replace('{name}', alb.name),
    confirmLabel: t('delete'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  try {
    await spacesApi.remove(alb.id);
    if (effectiveActiveAlbumId.value === alb.id) {
      emit('select-section', 'library');
    }
    await loadSpaces(true);
  } catch {
    toast.show(t('spaceActionFailed'), 'error');
  }
}

async function ctxLeaveAlbum(): Promise<void> {
  const alb = albumCtxMenu.value?.album;
  closeAlbumCtxMenu();
  if (!alb || isAlbumOwner(alb)) return;
  const confirmed = await confirmDialog({
    title: t('spaceLeaveTitle').replace('{name}', alb.name),
    confirmLabel: t('spaceLeave'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  const meId = getCurrentUser()?.id;
  if (!meId) {
    toast.show(t('spaceActionFailed'), 'error');
    return;
  }
  try {
    await spacesApi.removeMember(alb.id, meId);
    if (effectiveActiveAlbumId.value === alb.id) {
      emit('select-section', 'library');
    }
    await loadSpaces(true);
  } catch {
    toast.show(t('spaceActionFailed'), 'error');
  }
}

defineExpose({ invalidateFolderFilesCache, refreshYandex });

onBeforeUnmount(() => {
  alive = false;
  closeAlbumCtxMenu();
});
</script>

<template>
  <nav ref="rootEl" class="gs" :class="{ compact }" :aria-label="t('gallerySectionPhoto')" data-testid="gallery-sidebar">
    <!-- Section: Фото -->
    <div class="gs-section-label">{{ t('gallerySectionPhoto') }}</div>
    <div class="gs-list" role="list">
      <button
        v-for="item in libItems"
        :key="item.key"
        type="button"
        role="listitem"
        class="gs-row"
        :class="{
          active: isLibrarySectionActive(item.key),
          'gs-row-soon': item.soon,
          'drag-over': item.key === 'favorites' && isDropActive('favorites', 'favorites'),
        }"
        :data-gallery-section="item.key"
        :data-drop-favorites="item.key === 'favorites' ? 'true' : undefined"
        :aria-current="isLibrarySectionActive(item.key) ? 'page' : undefined"
        :aria-disabled="item.soon ? 'true' : undefined"
        :disabled="item.soon"
        :title="compact ? item.label : undefined"
        @click="onSelectSection(item.key)"
        @dragenter.prevent="item.key === 'favorites' ? onFavDragOver() : undefined"
        @dragover.prevent="item.key === 'favorites' ? onFavDragOver() : undefined"
        @dragleave="item.key === 'favorites' ? onFavDragLeave() : undefined"
        @drop.prevent="item.key === 'favorites' ? onFavDrop($event) : undefined"
      >
        <span class="gs-icon" aria-hidden="true">
          <component :is="item.icon" :size="16" />
        </span>
        <span class="gs-name">{{ item.label }}</span>
        <span v-if="item.soon" class="gs-soon-pill">{{ t('explorerSoon') }}</span>
        <span v-else-if="item.count !== undefined" class="gs-meta">{{ item.count }}</span>
      </button>

      <button
        type="button"
        role="listitem"
        class="gs-row"
        :class="{ active: isLibrarySectionActive('trash') }"
        :aria-current="isLibrarySectionActive('trash') ? 'page' : undefined"
        data-gallery-section="trash"
        :title="compact ? t('galleryDeleted') : undefined"
        @click="onSelectTrash"
      >
        <span class="gs-icon" aria-hidden="true">
          <Trash2 :size="16" />
        </span>
        <span class="gs-name">{{ t('galleryDeleted') }}</span>
        <span v-if="typeof counts.trash === 'number'" class="gs-meta">{{ counts.trash }}</span>
      </button>
    </div>

    <!-- Section: Spaces (ONE unified list backed by useSpaces()) -->
    <div class="gs-section-label gs-section-head">
      <span>{{ t('spacesTab') }}</span>
      <button
        type="button"
        class="tree-alb-add-btn"
        data-tree-add-album-btn
        :aria-label="t('spaceNew')"
        :title="t('spaceNew')"
        @click.stop="emit('create-album')"
      >
        <SpacePlusIcon :size="16" />
      </button>
    </div>
    <div class="gs-list" role="list">
      <div
        v-for="alb in albumsList"
        :key="alb.id"
        role="listitem"
        class="gs-row-wrap"
        :class="{
          active: !tg?.active && effectiveActiveAlbumId === alb.id,
          'drag-over': isDropActive('album', alb.id),
          'drop-over': isDropActive('album', alb.id),
        }"
        :data-gallery-album="alb.id"
        @contextmenu.prevent="openAlbumCtxMenu($event, alb)"
        @dragenter.prevent="onAlbumDragOver($event, alb.id)"
        @dragover.prevent="onAlbumDragOver($event, alb.id)"
        @dragleave="onAlbumDragLeave($event, alb.id)"
        @drop.prevent="onAlbumDrop($event, alb.id)"
      >
        <button
          type="button"
          class="gs-row gs-row-main"
          :aria-current="effectiveActiveAlbumId === alb.id ? 'page' : undefined"
          :title="compact ? alb.name : undefined"
          @click="onSelectAlbum(alb.id)"
        >
          <span class="gs-cover-slot">
            <span class="gs-cover" aria-hidden="true">
            <img v-if="albumCovers[alb.id]" :src="albumCovers[alb.id]" alt="" loading="lazy" />
            <SpaceIcon v-else :size="13" class="gs-cover-ph" />
            </span>
            <SpaceOwnerMark v-if="alb.role" corner :mine="alb.role === 'owner'" :name="alb.ownerName" />
          </span>
          <span class="gs-name">{{ alb.name }}</span>
          <span class="gs-meta">{{ alb.count }}</span>
        </button>
      </div>
    </div>

    <!-- Section: Папки хранилища (Q Space -> shared/public/home & Clouds -> Yandex Disk/Telegram) -->
    <div class="gs-section-label">{{ t('galleryStorageFolders') }}</div>
    <div class="gs-list" role="tree" :aria-label="t('galleryStorageFolders')">
      <!-- Group: Q Space -->
      <div
        role="treeitem"
        :aria-expanded="openGroups.has('qspace')"
        class="gs-row-wrap gs-tree-row gs-group-row"
        :style="rowIndent(0)"
        data-gallery-tree-group="qspace"
      >
        <button
          type="button"
          class="gs-caret-btn"
          :class="{ 'sidebar-motion-arrow': sidebarMotion }"
          :aria-expanded="openGroups.has('qspace')"
          :aria-label="openGroups.has('qspace') ? t('collapseSubfolders') : t('expandSubfolders')"
          @mousedown.prevent
          @click.stop="toggleGroup('qspace')"
        >
          <ChevronDown v-if="!sidebarMotion && openGroups.has('qspace')" :size="13" aria-hidden="true" />
          <ChevronRight v-else :size="13" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="gs-row gs-row-main gs-group-btn"
          @click="toggleGroup('qspace')"
        >
          <span class="gs-icon" aria-hidden="true"><HardDrive :size="15" /></span>
          <span class="gs-name">{{ t('qSpace') }}</span>
        </button>
      </div>

      <TransitionGroup v-bind="rowMotion">
      <template v-for="row in qspaceVisibleRows" :key="row.key">
        <!-- Q Space / shared -->
        <div
          v-if="row.kind === 'shared-root'"
          role="treeitem"
          :aria-expanded="sharedTreeRows.length > 0 ? openGroups.has('shared') : undefined"
          class="gs-row-wrap gs-tree-row"
          :style="rowIndent(1)"
          data-gallery-tree-root="shared"
        >
          <button
            v-if="sharedTreeRows.length > 0 || sharedFolders.length > 0"
            type="button"
            class="gs-caret-btn"
            :class="{ 'sidebar-motion-arrow': sidebarMotion }"
            :aria-expanded="openGroups.has('shared')"
            :aria-label="openGroups.has('shared') ? t('collapseSubfolders') : t('expandSubfolders')"
            @mousedown.prevent
            @click.stop="toggleGroup('shared')"
          >
            <ChevronDown v-if="!sidebarMotion && openGroups.has('shared')" :size="13" aria-hidden="true" />
            <ChevronRight v-else :size="13" aria-hidden="true" />
          </button>
          <span v-else class="gs-caret-spacer" aria-hidden="true"></span>
          <button
            type="button"
            class="gs-row gs-row-main"
            :title="t('sharedWithMe')"
            @click="sharedFolders.length > 0 ? toggleGroup('shared') : onSelectSection('library')"
          >
            <span class="gs-icon" aria-hidden="true"><Users :size="15" /></span>
            <span class="gs-name">{{ t('sharedWithMe') }}</span>
          </button>
        </div>

        <!-- Q Space / public -->
        <div
          v-else-if="row.kind === 'public-root'"
          role="treeitem"
          class="gs-row-wrap gs-tree-row"
          :style="rowIndent(1)"
          data-gallery-tree-root="public"
        >
          <span class="gs-caret-spacer" aria-hidden="true"></span>
          <button
            type="button"
            class="gs-row gs-row-main"
            :title="t('public')"
            @click="onSelectSection('library')"
          >
            <span class="gs-icon" aria-hidden="true"><Globe2 :size="15" /></span>
            <span class="gs-name">{{ t('public') }}</span>
          </button>
        </div>

        <!-- Q Space / home (expandable with folders & showFilesInTree files) -->
        <div
          v-else-if="row.kind === 'home-root'"
          role="treeitem"
          :aria-expanded="homeHasChildren ? openGroups.has('home') : undefined"
          class="gs-row-wrap gs-tree-row"
          :class="{
            active: !tg?.active && isHomeRootActive,
            'is-highlighted': !tg?.active && isHomeRootHighlighted,
            'drag-over': isDropActive('folder', 'root'),
            'drop-over': isDropActive('folder', 'root'),
          }"
          :style="rowIndent(1)"
          data-gallery-tree-root="home"
          @dragenter.prevent="onHomeDragOver($event)"
          @dragover.prevent="onHomeDragOver($event)"
          @dragleave="onHomeDragLeave($event)"
          @drop.prevent="onHomeDrop($event)"
        >
          <button
            v-if="homeHasChildren"
            type="button"
            class="gs-caret-btn"
            :class="{ 'sidebar-motion-arrow': sidebarMotion }"
            :aria-expanded="openGroups.has('home')"
            :aria-label="openGroups.has('home') ? t('collapseSubfolders') : t('expandSubfolders')"
            @mousedown.prevent
            @click.stop="toggleGroup('home')"
          >
            <ChevronDown v-if="!sidebarMotion && openGroups.has('home')" :size="13" aria-hidden="true" />
            <ChevronRight v-else :size="13" aria-hidden="true" />
          </button>
          <span v-else class="gs-caret-spacer" aria-hidden="true"></span>
          <button
            type="button"
            class="gs-row gs-row-main"
            :aria-current="isHomeRootActive ? 'page' : undefined"
            :title="homeFolderLabel"
            @click="onSelectFolder('root')"
          >
            <span class="gs-icon" aria-hidden="true"><House :size="15" /></span>
            <span class="gs-name">{{ homeFolderLabel }}</span>
          </button>
        </div>

        <div
          v-else-if="row.kind === 'folder'"
          role="treeitem"
          :aria-expanded="row.hasChildren ? row.expanded : undefined"
          class="gs-row-wrap gs-tree-row"
          :class="{
            active: !tg?.active && isFolderRowActive(row.folder.id),
            'is-highlighted': !tg?.active && isFolderRowHighlighted(row.folder.id),
            'drag-over': isDropActive('folder', row.folder.id),
            'drop-over': isDropActive('folder', row.folder.id),
          }"
          :style="rowIndent(row.depth)"
          :data-gallery-folder="row.folder.id"
          :draggable="isFolderDraggable(row.folder) ? 'true' : undefined"
          @contextmenu.prevent.stop="onFolderContextMenu($event, row.folder)"
          @dragstart="onFolderDragStart($event, row.folder)"
          @dragend="onFolderDragEnd"
          @dragenter="onFolderDragOver($event, row.folder.id)"
          @dragover="onFolderDragOver($event, row.folder.id)"
          @dragleave="onFolderDragLeave($event, row.folder.id)"
          @drop.prevent="onFolderDrop($event, row.folder.id)"
        >
          <button
            v-if="row.hasChildren"
            type="button"
            class="gs-caret-btn"
            :class="{ 'sidebar-motion-arrow': sidebarMotion }"
            :aria-expanded="row.expanded"
            :aria-label="row.expanded ? t('collapseSubfolders') : t('expandSubfolders')"
            @mousedown.prevent
            @click.stop="toggleFolderExpand(row.folder.id)"
          >
            <ChevronDown v-if="!sidebarMotion && row.expanded" :size="13" aria-hidden="true" />
            <ChevronRight v-else :size="13" aria-hidden="true" />
          </button>
          <span v-else class="gs-caret-spacer" aria-hidden="true"></span>

          <button
            type="button"
            class="gs-row gs-row-main"
            :aria-current="isFolderRowActive(row.folder.id) ? 'page' : undefined"
            :title="compact ? treeFolderName(row.folder) : undefined"
            @click="onSelectFolder(row.folder.id)"
          >
            <span class="gs-icon" aria-hidden="true"><Folder :size="15" /></span>
            <span class="gs-name">{{ treeFolderName(row.folder) }}</span>
          </button>
          <button
            type="button"
            class="gs-more-btn"
            data-gs-folder-more
            :data-gs-folder-more-id="row.folder.id"
            :aria-label="folderMoreLabel"
            :title="folderMoreLabel"
            @click.stop="onFolderContextMenu($event, row.folder)"
          >
            <MoreHorizontal :size="14" aria-hidden="true" />
          </button>
        </div>

        <button
          v-else-if="row.kind === 'show-more'"
          type="button"
          role="treeitem"
          class="gs-row gs-tree-row gs-show-more-row"
          :style="rowIndent(row.depth)"
          data-gs-show-more
          :data-gs-show-more-folder="row.folderId"
          @click="showMoreFolderFiles(row.folderId)"
        >
          <span class="gs-caret-spacer" aria-hidden="true"></span>
          <span class="gs-name">{{ formatShowMoreLabel(row.remaining, row.hasMore) }}</span>
        </button>

        <button
          v-else
          type="button"
          role="treeitem"
          class="gs-row gs-tree-row gs-file-row"
          :class="{
            active: !tg?.active && highlightedFileId === row.item.id,
            'is-highlighted': !tg?.active && highlightedFileId === row.item.id,
          }"
          :style="rowIndent(row.depth)"
          :data-gallery-tree-file="row.item.id"
          :title="treeFileName(row.item)"
          @click="emit('select-file', row.item.id, row.folderId)"
        >
          <span class="gs-caret-spacer" aria-hidden="true"></span>
          <span class="gs-icon" aria-hidden="true">
            <Video v-if="row.item.kind === 'video'" :size="14" />
            <ImageIcon v-else-if="row.item.kind === 'photo'" :size="14" />
            <FileIcon v-else :size="14" />
          </span>
          <span class="gs-name">{{ treeFileName(row.item) }}</span>
        </button>
      </template>

      </TransitionGroup>
      <!-- Group: Clouds (Yandex Disk, Telegram soon) -->
      <div
        role="treeitem"
        :aria-expanded="openGroups.has('clouds')"
        class="gs-row-wrap gs-tree-row gs-group-row"
        :style="rowIndent(0)"
        data-gallery-tree-group="clouds"
      >
        <button
          type="button"
          class="gs-caret-btn"
          :class="{ 'sidebar-motion-arrow': sidebarMotion }"
          :aria-expanded="openGroups.has('clouds')"
          :aria-label="openGroups.has('clouds') ? t('collapseSubfolders') : t('expandSubfolders')"
          @mousedown.prevent
          @click.stop="toggleGroup('clouds')"
        >
          <ChevronDown v-if="!sidebarMotion && openGroups.has('clouds')" :size="13" aria-hidden="true" />
          <ChevronRight v-else :size="13" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="gs-row gs-row-main gs-group-btn"
          @click="toggleGroup('clouds')"
        >
          <span class="gs-icon" aria-hidden="true"><Cloud :size="15" /></span>
          <span class="gs-name">{{ t('explorerClouds') }}</span>
        </button>
      </div>

      <TransitionGroup v-bind="rowMotion">
      <template v-if="openGroups.has('clouds')">
        <template v-if="yandexStatus?.enabled">
          <div
            role="treeitem"
            :aria-expanded="yandexRootExpandable ? yandexRootExpanded : undefined"
            class="gs-row-wrap gs-tree-row"
            :class="{
              active: !tg?.active && isYandexRowActive('/'),
              'is-highlighted': !tg?.active && isYandexRowHighlighted('/'),
              'drag-over': isDropActive('yandex', '/'),
              'drop-over': isDropActive('yandex', '/'),
            }"
            :style="rowIndent(1)"
            key="yandex-root"
            data-gallery-yandex-root
            data-gallery-yandex="/"
            draggable="true"
            @contextmenu.prevent.stop="onYandexContextMenu($event, '/', t('yandexDisk'))"
            @dragstart="onYandexRootDragStart($event)"
            @dragend="onFolderDragEnd"
            @dragenter="onYandexDragOver($event, '/')"
            @dragover="onYandexDragOver($event, '/')"
            @dragleave="onYandexDragLeave($event, '/')"
            @drop.prevent="onYandexDrop($event, '/')"
          >
            <button
              v-if="yandexRootExpandable"
              type="button"
              class="gs-caret-btn"
              :class="{ 'sidebar-motion-arrow': sidebarMotion }"
              :aria-expanded="yandexRootExpanded"
              data-gallery-yandex-toggle="/"
              :aria-label="yandexRootExpanded ? t('collapseSubfolders') : t('expandSubfolders')"
              @mousedown.prevent
              @click.stop="toggleYandexPath('/')"
            >
              <ChevronDown v-if="!sidebarMotion && yandexRootExpanded" :size="13" aria-hidden="true" />
              <ChevronRight v-else :size="13" aria-hidden="true" />
            </button>
            <span v-else class="gs-caret-spacer" aria-hidden="true"></span>
            <button
              type="button"
              class="gs-row gs-row-main"
              :aria-current="isYandexRowActive('/') ? 'page' : undefined"
              @click="onSelectYandex('/')"
            >
              <span class="gs-icon" aria-hidden="true"><Cloud :size="15" /></span>
              <span class="gs-name">{{ t('yandexDisk') }}</span>
            </button>
            <button
              type="button"
              class="gs-more-btn"
              data-gs-folder-more
              data-gs-yandex-more="/"
              :aria-label="folderMoreLabel"
              :title="folderMoreLabel"
              @click.stop="onYandexContextMenu($event, '/', t('yandexDisk'))"
            >
              <MoreHorizontal :size="14" aria-hidden="true" />
            </button>
          </div>
          <template v-for="yrow in yandexTreeRows" :key="yrow.key">
            <div
              v-if="yrow.kind === 'dir'"
              role="treeitem"
              :aria-expanded="yrow.hasChildren ? yrow.expanded : undefined"
              class="gs-row-wrap gs-tree-row"
              :class="{
                active: !tg?.active && isYandexRowActive(yrow.path),
                'is-highlighted': !tg?.active && isYandexRowHighlighted(yrow.path),
                'drag-over': isDropActive('yandex', yrow.path),
                'drop-over': isDropActive('yandex', yrow.path),
              }"
              :style="rowIndent(yrow.depth)"
              :data-gallery-yandex="yrow.path"
              draggable="true"
              @contextmenu.prevent.stop="onYandexContextMenu($event, yrow.path, yrow.item.name || t('untitled'))"
              @dragstart="onYandexFolderDragStart($event, yrow.item)"
              @dragend="onFolderDragEnd"
              @dragenter="onYandexDragOver($event, yrow.path)"
              @dragover="onYandexDragOver($event, yrow.path)"
              @dragleave="onYandexDragLeave($event, yrow.path)"
              @drop.prevent="onYandexDrop($event, yrow.path)"
            >
              <button
                v-if="yrow.hasChildren"
                type="button"
                class="gs-caret-btn"
                :class="{ 'sidebar-motion-arrow': sidebarMotion }"
                :aria-expanded="yrow.expanded"
                :data-gallery-yandex-toggle="yrow.path"
                :aria-label="yrow.expanded ? t('collapseSubfolders') : t('expandSubfolders')"
                @mousedown.prevent
                @click.stop="toggleYandexPath(yrow.path)"
              >
                <ChevronDown v-if="!sidebarMotion && yrow.expanded" :size="13" aria-hidden="true" />
                <ChevronRight v-else :size="13" aria-hidden="true" />
              </button>
              <span v-else class="gs-caret-spacer" aria-hidden="true"></span>
              <button
                type="button"
                class="gs-row gs-row-main"
                :aria-current="isYandexRowActive(yrow.path) ? 'page' : undefined"
                :title="compact ? (yrow.item.name || t('untitled')) : undefined"
                @click="onSelectYandex(yrow.path)"
              >
                <span class="gs-icon" aria-hidden="true"><Folder :size="15" /></span>
                <span class="gs-name">{{ yrow.item.name || t('untitled') }}</span>
              </button>
              <button
                type="button"
                class="gs-more-btn"
                data-gs-folder-more
                :data-gs-yandex-more="yrow.path"
                :aria-label="folderMoreLabel"
                :title="folderMoreLabel"
                @click.stop="onYandexContextMenu($event, yrow.path, yrow.item.name || t('untitled'))"
              >
                <MoreHorizontal :size="14" aria-hidden="true" />
              </button>
            </div>
            <button
              v-else-if="yrow.kind === 'show-more'"
              type="button"
              role="treeitem"
              class="gs-row gs-tree-row gs-show-more-row"
              :style="rowIndent(yrow.depth)"
              data-gs-show-more
              :data-gs-show-more-yandex="yrow.parentPath"
              @click="showMoreYandexFiles(yrow.parentPath)"
            >
              <span class="gs-caret-spacer" aria-hidden="true"></span>
              <span class="gs-name">{{ formatShowMoreLabel(yrow.remaining, yrow.hasMore) }}</span>
            </button>
            <button
              v-else
              type="button"
              role="treeitem"
              class="gs-row gs-tree-row gs-file-row"
              :class="{
                active: !tg?.active && highlightedYandexFilePath === normalizeYandexPath(yrow.path),
                'is-highlighted': !tg?.active && highlightedYandexFilePath === normalizeYandexPath(yrow.path),
              }"
              :style="rowIndent(yrow.depth)"
              :data-gallery-yandex-file="yrow.path"
              :title="yrow.item.name || t('untitled')"
              draggable="true"
              @dragstart="onYandexFileDragStart($event, yrow.item)"
              @dragend="onFolderDragEnd"
              @click="emit('select-file', `yandex:${yrow.path}`, yrow.parentPath)"
            >
              <span class="gs-caret-spacer" aria-hidden="true"></span>
              <span class="gs-icon" aria-hidden="true">
                <Video v-if="isYandexVideoItem(yrow.item)" :size="14" />
                <ImageIcon v-else :size="14" />
              </span>
              <span class="gs-name">{{ yrow.item.name || t('untitled') }}</span>
            </button>
          </template>
        </template>

        <template v-if="tg?.canConnect">
          <div key="telegram-root" role="treeitem" class="gs-row-wrap gs-tree-row"
            :class="{active:tg.active && tg.chat === null}" :style="rowIndent(1)"
            :aria-expanded="tg.chosen.length ? tg.tree : undefined" data-gallery-cloud="telegram">
            <button v-if="tg.chosen.length" type="button" class="gs-caret-btn" :class="{'sidebar-motion-arrow':sidebarMotion}"
              :aria-expanded="tg.tree" :aria-label="tg.tree?t('collapseSubfolders'):t('expandSubfolders')" @click.stop="tg.tree=!tg.tree">
              <ChevronDown v-if="!sidebarMotion && tg.tree" :size="13"/><ChevronRight v-else :size="13"/>
            </button>
            <span v-else class="gs-caret-spacer" aria-hidden="true"></span>
            <button type="button" class="gs-row gs-row-main" @click="tg.openSource('media')">
              <span class="gs-icon"><Send :size="15"/></span><span class="gs-name">{{ t('explorerTelegram') }}</span>
            </button>
          </div>
          <template v-if="tg.tree">
            <div v-for="chat in tg.chosen" :key="'telegram:'+chat.id" role="treeitem" class="gs-row-wrap gs-tree-row"
              :class="{active:tg.active && tg.chat===chat.id}" :style="rowIndent(2)">
              <span class="gs-caret-spacer" aria-hidden="true"></span>
              <button type="button" class="gs-row gs-row-main" @click="tg.openSource('media',chat.id)">
                <span class="gs-icon"><Send :size="15"/></span><span class="gs-name">{{chat.title}}</span>
              </button>
            </div>
          </template>
        </template>
        <div
          v-else
          role="treeitem"
          aria-disabled="true"
          class="gs-row-wrap gs-tree-row gs-row-disabled"
          :style="rowIndent(1)"
          key="telegram"
          data-gallery-cloud="telegram"
        >
          <span class="gs-caret-spacer" aria-hidden="true"></span>
          <span class="gs-row gs-row-main">
            <span class="gs-icon" aria-hidden="true"><Send :size="15" /></span>
            <span class="gs-name">{{ t('explorerTelegram') }}</span>
            <span class="gs-soon-pill">{{ t('explorerSoon') }}</span>
          </span>
        </div>
      </template>
      </TransitionGroup>
    </div>

    <Teleport to="body">
      <div
        v-if="albumCtxMenu"
        ref="albumCtxMenuEl"
        class="gs-ctx-menu"
        role="menu"
        tabindex="-1"
        data-testid="gallery-album-context-menu"
        :style="{ left: `${albumCtxMenu.x}px`, top: `${albumCtxMenu.y}px` }"
        @click.stop
        @pointerdown="markPointerInsideAlbumCtx"
        @mousedown="markPointerInsideAlbumCtx"
        @focusout="onAlbumCtxFocusOut"
      >
        <button type="button" role="menuitem" class="gs-ctx-item" data-album-ctx-open @click="ctxOpenAlbum">
          <FolderOpen :size="14" aria-hidden="true" />
          <span>{{ t('photosOpen') }}</span>
        </button>

        <button type="button" role="menuitem" class="gs-ctx-item" data-album-ctx-share @click="ctxShareAlbum">
          <Share2 :size="14" aria-hidden="true" />
          <span>{{ t('galleryShare') }}</span>
        </button>

        <button
          v-if="isAlbumOwner(albumCtxMenu.album)"
          type="button"
          role="menuitem"
          class="gs-ctx-item"
          data-album-ctx-rename
          @click="ctxRenameAlbum"
        >
          <Pencil :size="14" aria-hidden="true" />
          <span>{{ t('rename') }}</span>
        </button>

        <DesktopStorageMenuItem item-class="gs-ctx-item" :album-id="albumCtxMenu.album.id" @done="closeAlbumCtxMenu" />

        <div class="gs-ctx-sep" role="separator"></div>

        <button
          v-if="isAlbumOwner(albumCtxMenu.album)"
          type="button"
          role="menuitem"
          class="gs-ctx-item gs-ctx-danger"
          data-album-ctx-delete
          @click="ctxDeleteAlbum"
        >
          <Trash2 :size="14" aria-hidden="true" />
          <span>{{ t('delete') }}</span>
        </button>

        <button
          v-else
          type="button"
          role="menuitem"
          class="gs-ctx-item gs-ctx-danger"
          data-album-ctx-leave
          @click="ctxLeaveAlbum"
        >
          <LogOut :size="14" aria-hidden="true" />
          <span>{{ t('spaceLeave') }}</span>
        </button>
      </div>
    </Teleport>
  </nav>
</template>

<style scoped>
.gs {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 8px 18px;
  color: var(--ui-text);
  font-size: 14.5px;
}
.gs-section-label {
  padding: 12px 8px 5px;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ui-text-muted);
}
.gs-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.tree-alb-add-btn {
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ui-text-muted);
  display: inline-grid;
  place-items: center;
  flex: none;
  margin-left: 2px;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.tree-alb-add-btn:hover {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
}
.gs-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.gs-row,
.gs-row-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-height: 36px;
  height: auto;
  box-sizing: border-box;
  border-radius: 9px;
  font-size: 14.5px;
  line-height: 1.35;
  transition: background 0.1s ease, border-color 0.1s ease, color 0.1s ease, box-shadow 0.1s ease;
}
.gs-row {
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  padding: 6px 8px;
  text-align: left;
  cursor: pointer;
  min-width: 0;
}
.gs-row-wrap {
  padding: 4px 6px;
  border: 1px solid transparent;
  color: var(--ui-text-secondary);
  cursor: pointer;
  user-select: none;
}
.gs-row-wrap .gs-row-main {
  flex: 1;
  min-width: 0;
  height: 100%;
  min-height: 0;
  padding: 0 2px;
  border: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
  outline: none;
  color: inherit;
  border-radius: 0;
}
.gs-row-wrap .gs-row-main:hover {
  background: transparent !important;
  box-shadow: none !important;
  color: inherit;
}
.gs-tree-row {
  padding-left: calc(6px + var(--gs-depth, 0) * 14px);
}
.gs-row:hover:not(.gs-row-soon),
.gs-row-wrap:hover:not(.gs-row-disabled) {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
  box-shadow: var(--ui-glass-inset-highlight);
}
.gs-row.is-highlighted,
.gs-row-wrap.is-highlighted {
  background: color-mix(in srgb, var(--color-brands, #44cf6e) 11%, transparent);
  border-color: color-mix(in srgb, var(--color-brands, #44cf6e) 28%, transparent);
  color: var(--ui-text);
}
.gs-row.active,
.gs-row-wrap.active {
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  box-shadow: var(--ui-glass-accent-shadow);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}
.gs-row.drag-over,
.gs-row.drop-over,
.gs-row-wrap.drag-over,
.gs-row-wrap.drop-over {
  border-color: var(--ui-brand);
  background: var(--ui-glass-accent-bg);
  box-shadow: var(--ui-glass-accent-shadow);
}
.gs-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  opacity: 0.86;
}
.gs-cover-slot {
  position: relative;
  display: grid;
  flex: none;
}
.gs-cover {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  overflow: hidden;
  flex: none;
  display: grid;
  place-items: center;
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-glass-border);
}
.gs-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.gs-cover-ph {
  color: var(--ui-text-muted);
}
.gs-cover-space {
  color: var(--ui-glass-accent-text);
}
.gs-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-meta {
  flex: none;
  font-size: 11px;
  color: var(--ui-text-muted);
}
.gs-more-btn {
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ui-text-muted);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex: none;
  opacity: 0;
  transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
}
.gs-row-wrap:hover .gs-more-btn,
.gs-row-wrap:focus-within .gs-more-btn,
.gs-row-wrap.active .gs-more-btn,
.gs-row-wrap.is-highlighted .gs-more-btn {
  opacity: 1;
}
.gs-more-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-glass-accent-text);
}
.gs-show-more-row {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ui-glass-accent-text, var(--ui-brand));
  opacity: 0.9;
}
.gs-show-more-row:hover {
  opacity: 1;
}
.gs-caret-btn,
.gs-caret-spacer {
  width: 16px;
  height: 16px;
  flex: none;
}
.gs-caret-btn {
  border: 0;
  border-radius: 4px;
  padding: 0;
  background: transparent;
  color: var(--ui-text-muted);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
}
.gs-caret-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}
.gs-caret-btn:focus,
.gs-caret-btn:focus-visible {
  outline: none !important;
  box-shadow: none !important;
}
.gs-file-row {
  font-size: 13.5px;
  color: var(--ui-text-muted);
}
.gs-group-btn {
  font-weight: 600;
  color: var(--ui-text);
}
.gs-row-disabled {
  opacity: 0.58;
  cursor: default;
}
.gs-row-disabled:hover {
  background: transparent;
}
.gs-row-disabled .gs-row {
  cursor: default;
}
.gs-row-soon,
.gs-row-soon:hover {
  cursor: default;
  background: transparent;
  opacity: 0.6;
}
.gs-soon-pill {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  color: var(--ui-text-muted);
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-glass-border);
}
.gs.compact .gs-section-label,
.gs.compact .gs-name,
.gs.compact .gs-meta,
.gs.compact .gs-more-btn,
.gs.compact .gs-soon-pill {
  display: none;
}
.gs button:not(.gs-row-main):not(.gs-caret-btn):focus-visible,
.gs-row-wrap:has(> .gs-row-main:focus-visible) {
  outline: 2px solid var(--ui-focus);
  outline-offset: 1px;
}
.gs-ctx-menu {
  position: fixed;
  z-index: 1100;
  min-width: 196px;
  max-width: 260px;
  padding: 6px;
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--ui-surface-solid);
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  display: flex;
  flex-direction: column;
  gap: 2px;
  outline: none;
  color: var(--ui-text);
}
.gs-ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.gs-ctx-item:hover {
  background: var(--ui-glass-btn-hover);
}
.gs-ctx-item:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 1px;
}
.gs-ctx-danger {
  color: var(--ui-danger);
}
.gs-ctx-sep {
  height: 1px;
  background: var(--ui-glass-border);
  margin: 3px 4px;
}
@media (max-width: 960px), (pointer: coarse) {
  .gs-list {
    gap: 4px;
  }
  .gs-row,
  .gs-row-wrap {
    min-height: 44px;
    font-size: 15.5px;
    gap: 2px;
  }
  .gs-row {
    padding: 9px 10px;
  }
  .gs-row-wrap {
    padding: 2px 4px;
  }
  .gs-row-main {
    min-height: 44px;
    min-width: 0;
    flex: 1 1 auto;
  }
  .gs-file-row {
    font-size: 14.5px;
  }
  .tree-alb-add-btn,
  .gs-caret-btn,
  .gs-caret-spacer,
  .gs-more-btn {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
    border-radius: 999px;
    flex: none;
  }
}
</style>
