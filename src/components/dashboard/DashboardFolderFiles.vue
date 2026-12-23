<template>
  <!-- The folder's own files (uploaded from a device or to the Drive), as cards
       in the folder's grid after its documents: the same card, an icon for the
       kind, size and date, and a picture's preview in the corner. -->
  <article
    v-for="file in shown"
    :key="file.id"
    :ref="(el) => watchVisible(el as Element | null, file)"
    class="canvas-card folder-file-card"
    data-winter-snowdrift
    :class="{ 'has-preview': formatPreviews || withPicture(file), 'is-markdown-doc': isMarkdown(file), 'is-dragging-group': Boolean(dnd.activeDrag.value?.keys.includes('drive-file:' + file.id)) }"
    role="button"
    tabindex="0"
    :draggable="(selectable && !isCoarse) || undefined"
    :data-folder-file="file.id"
    :data-file-kind="isMarkdown(file) ? 'markdown' : undefined"
    v-bind="fileAccent('drive-file', file.id)"
    :data-select-key="selectable ? 'drive-file:' + file.id : undefined"
    :data-selected="selectedKeys?.includes('drive-file:' + file.id) || undefined"
    v-file-info="infoOf(file)"
    :aria-label="`${isMarkdown(file) ? t('openDocument') : t('folderFileDownload')}: ${file.name}`"
    @click="onCardClick($event, file)"
    @dblclick.stop="onCardDblClick($event, file)"
    @keydown.enter.prevent="onCardEnter($event, file)"
    @contextmenu.prevent.stop="emit('contextmenu', $event, file)"
    @dragstart="onFileDragStart($event, file)"
    @drag="onFileDragMove"
    @dragend="onFileDragEnd"
  >
    <div class="card-title card-title-with-icon">
      <span class="folder-file-kind" aria-hidden="true">
        <Video v-if="isVideo(file)" :size="16" />
        <ImageIcon v-else-if="isImage(file)" :size="16" />
        <ResourceIcon v-else-if="isMarkdown(file)" kind="text-document" :size="16" />
        <FileIcon v-else :size="16" />
      </span>
      <span class="card-title-text folder-file-name" :title="file.name">{{ displayFileName(file.name) }}</span>
    </div>
    <div class="card-meta folder-file-meta">
      <!-- The type and when, on one line; the size is in the hover panel. -->
      <span class="folder-file-ext">{{ getFileExtension(file.name) }}</span>
      <button
        v-if="resolveFileFolderJump(file).path && resolveFileFolderJump(file).id"
        type="button"
        class="card-folder card-folder-jump"
        data-card-folder
        data-card-folder-jump
        :title="resolveFileFolderJump(file).path!"
        @click.stop="emit('jump-folder', resolveFileFolderJump(file).id!)"
      >{{ resolveFileFolderJump(file).path }}</button>
      <span class="card-date" data-file-date>{{ isMedia(file) ? formatFileDateTime(file.updatedAt, locale) : formatDate(file.updatedAt) }}</span>
    </div>
    <!-- A picture's or a video's place is kept from the start, so the card does
         not grow when its picture arrives; until then the kind's icon. -->
    <span v-if="formatPreviews || withPicture(file)" class="folder-file-thumb" :class="{ 'is-empty': !previews[file.id], 'is-pictureless': !previews[file.id] && pictureless.has(file.id) }" aria-hidden="true">
      <img
        v-if="previews[file.id]"
        :src="previews[file.id]"
        alt=""
        decoding="async"
        data-folder-file-preview
        @error="dropPreview(file)"
      />
      <FormatPreview v-else-if="formatPreviews && !withPicture(file)" :name="file.name" />
      <FilePlaceholder v-else :name="file.name" :kind="isVideo(file) ? 'video' : isImage(file) ? 'picture' : 'file'" />
      <span v-if="isVideo(file) && previews[file.id]" class="folder-file-play" data-folder-file-play><Play :size="14" aria-hidden="true" /></span>
    </span>
    <button
      v-if="!isMultiSelected"
      type="button"
      class="card-manage"
      :title="t('groupActions')"
      :aria-label="t('groupActions')"
      :data-folder-file-menu="file.id"
      @pointerdown.stop
      @click.stop="onManageClick($event, file)"
    >⋯</button>
    <Transition name="card-menu-pop">
      <div v-if="menuId === file.id && !isMultiSelected" class="card-menu" :data-folder-file-actions="file.id" @click.stop>
        <button v-if="isMarkdown(file)" type="button" class="card-menu-item folder-file-menu-item" data-action="open" @click.stop="openFromMenu(file)">
          <Eye :size="15" aria-hidden="true" />
          <span>{{ t('openDocument') }}</span>
        </button>
        <button type="button" class="card-menu-item folder-file-menu-item" data-action="download" @click.stop="downloadFromMenu(file)">
          <Download :size="15" aria-hidden="true" />
          <span>{{ t('download') }}</span>
        </button>
      </div>
    </Transition>
  </article>
  <p v-if="failed" class="folder-files-note" role="alert" data-folder-files-error>{{ t('folderFilesLoadFailed') }}</p>
  <router-link
    v-if="hasMore && shown.length"
    class="folder-files-more"
    :to="{ name: 'drive-folder', params: { folderId } }"
    data-folder-files-more
  >{{ t('folderFilesMore') }}</router-link>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { Download, Eye, File as FileIcon, Image as ImageIcon, Play, Video } from '@lucide/vue';
import {
  driveApi,
  downloadDriveFile,
  getFileExtension,
  resolveDownloadUrl,
  type DriveItem,
  type DriveThumbLink,
} from '../../api/drive';
import { invalidateRenditionToken, renditionUrl } from '../../api/photos';
import { displayFileName, isMarkdownFile, isPictureFile, isVideoFile, hasCardPicture } from '../../dashboard/thumb-kinds';
import { alertDialog } from '../../composables/appDialog';
import { vFileInfo } from '../../directives/fileInfo';
import ResourceIcon from '../ResourceIcon.vue';
import FilePlaceholder from './FilePlaceholder.vue';
import FormatPreview from './FormatPreview.vue';
import { fileInfo, formatFileDateTime } from '../../dashboard/file-info';
import { useActivityJournal } from '../../composables/useActivityJournal';
import { useExplorerGroupDnd, type GroupDragEntry } from '../../composables/useExplorerGroupDnd';
import { useFileAccent, useRecordFileOpen } from '../../composables/useFileFrequency';
import { useI18n } from '../../composables/useI18n';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';

type SortMode = 'updated-desc' | 'updated-asc' | 'title-asc' | 'title-desc';

const props = defineProps<{
  folderId: string;
  /** The dashboard's search text: files match it by name. */
  query?: string;
  /** A type or tag filter is on: files have neither, so none of them match. */
  filteredOut?: boolean;
  /** Only Markdown files pass (e.g. when the Documents filter is checked without Files). */
  markdownOnly?: boolean;
  sortMode?: SortMode;
  /** Bumped by the dashboard after an upload into this folder: read the files again. */
  refreshKey?: number;
  /** The files can be ticked like the folder's other items. */
  selectable?: boolean;
  /** What is ticked on the dashboard (`drive-file:<id>` for these files). */
  selectedKeys?: readonly string[];
  /** Explicit selection count (hides per-card ⋯ trigger when > 1). */
  selectedCount?: number;
  /** Optional pre-filtered files for recursive/global search mode. */
  overrideFiles?: readonly DriveItem[] | null;
  /** Currently open folder id (used to show folder jump pill when file belongs to another folder). */
  currentFolderId?: string | null;
  /** Folder path resolver for cross-folder search results. */
  folderPath?: (folderId: string | null | undefined) => string | null;
}>();
const emit = defineEmits<{
  count: [count: number];
  /** The files shown, for the dashboard's actions on what is ticked. */
  files: [files: DriveItem[]];
  /** Raw unloaded/unfiltered files loaded for this folderId. */
  'loaded-files': [files: DriveItem[]];
  'toggle-select': [key: string];
  'select-item': [file: DriveItem, event: MouseEvent];
  /** The card pictures found so far, for the full-screen viewer. */
  previews: [previews: Readonly<Record<string, string>>];
  /** A picture or a video was opened: the dashboard shows it full screen. */
  'open-image': [file: DriveItem];
  /** A Markdown file was opened: the dashboard opens it as a document. */
  'open-markdown': [file: DriveItem];
  'contextmenu': [event: MouseEvent, file: DriveItem];
  'open-context-menu': [payload: { event: MouseEvent; item: DriveItem }];
  'jump-folder': [folderId: string];
}>();
const instance = getCurrentInstance();
const isMultiSelected = computed(() => {
  const count = props.selectedCount ?? props.selectedKeys?.length ?? 0;
  return count > 1;
});
const { t, locale } = useI18n();
const fileAccent = useFileAccent();
const recordFileOpen = useRecordFileOpen();

const { isCoarse } = useTouchDevice();
const journal = useActivityJournal();
const dnd = useExplorerGroupDnd();
const mediaGroupKey = () => `media:thumbs:${props.folderId}`;
let mediaPendingTotal = 0;
let mediaTrackingActive = false;
let mediaCancelled = false;

/** Files of a folder shown here; the rest are a link away, in the Drive. */
const PAGE = 200;

const files = ref<DriveItem[]>([]);
const hasMore = ref(false);
const failed = ref(false);
const menuId = ref<string | null>(null);

// By type or by extension: a HEIC or a RAW often comes as application/octet-stream.
const isImage = (file: DriveItem) => isPictureFile(file);
const isVideo = (file: DriveItem) => isVideoFile(file);
const isMedia = (file: DriveItem) => isImage(file) || isVideo(file);
const isMarkdown = (file: DriveItem) => isMarkdownFile(file);
/** A picture square: pictures, videos, PDFs, EPUBs and text files (the hub draws those too). */
const formatPreviews = import.meta.env.VITE_QSPACE_FORMAT_PREVIEWS_ENABLED === '1';
const withPicture = (file: DriveItem) => hasCardPicture(file);
const infoOf = (file: DriveItem) => fileInfo({
  name: file.name,
  size: file.sizeBytes,
  mime: file.mime,
  // A photo's or video's sortDate is when it was taken.
  taken: isMedia(file) ? file.sortDate : null,
  modified: file.updatedAt,
}, t, locale.value);

const resolveFileFolderJump = (file: DriveItem): { path: string | null; id: string | null } => {
  const fId = file.folderId ?? file.parentId ?? null;
  if (!fId || !props.folderPath) return { path: null, id: null };
  if (props.currentFolderId !== undefined && fId === props.currentFolderId) {
    return { path: null, id: null };
  }
  const path = props.folderPath(fId);
  return path ? { path, id: fId } : { path: null, id: null };
};

const shown = computed(() => {
  if (props.filteredOut) return [];
  const sort = props.sortMode || 'updated-desc';
  const sortList = (list: readonly DriveItem[]) =>
    [...list].sort((a, b) => {
      if (sort === 'title-asc' || sort === 'title-desc') {
        const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        return sort === 'title-asc' ? byName : -byName;
      }
      const byDate = new Date(a.updatedAt || a.sortDate || 0).getTime() - new Date(b.updatedAt || b.sortDate || 0).getTime();
      return sort === 'updated-asc' ? byDate : -byDate;
    });
  if (props.overrideFiles) {
    return sortList(props.overrideFiles);
  }
  const baseList = props.markdownOnly ? files.value.filter(isMarkdown) : files.value;
  const needle = (props.query || '').trim().toLocaleLowerCase();
  const matching = needle ? baseList.filter((file) => file.name.toLocaleLowerCase().includes(needle)) : baseList;
  return sortList(matching);
});
watch(() => shown.value.length, (count) => emit('count', count), { immediate: true });
watch(shown, (list) => emit('files', list), { immediate: true });
watch(files, (list) => emit('loaded-files', list), { immediate: true });

const formatDate = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
};

// ----- loading: pictures and videos, then everything else that is not a document
let loadId = 0;
async function load(folderId: string) {
  const current = ++loadId;
  files.value = [];
  hasMore.value = false;
  failed.value = false;
  resetPreviews();
  if (!folderId) return;
  try {
    const [media, other] = await Promise.all([
      driveApi.getFolderItems(folderId, { slice: 'media', limit: PAGE }),
      driveApi.getFolderItems(folderId, { slice: 'files', limit: PAGE }),
    ]);
    if (current !== loadId) return;
    files.value = [...media.items, ...other.items].filter((item) => item.kind !== 'folder' && !item.deletedAt);
    hasMore.value = Boolean(media.nextCursor || other.nextCursor);
  } catch (error) {
    if (current !== loadId) return;
    // A hub without the Drive (or a folder it does not know) simply has no files here.
    if ((error as { status?: unknown } | null)?.status === 404) return;
    failed.value = true;
  }
}

// ----- previews: unified media renditions for photo/video, drive thumbs for docs/unindexed
const previews = reactive<Record<string, string>>({});
const requested = new Set<string>();
const renditionTried = new Set<string>();
const renditionActive = new Set<string>();
const renditionRetried = new Set<string>();
let observer: IntersectionObserver | null = null;
const observed = new Map<Element, DriveItem>();

function resetPreviews() {
  for (const key of Object.keys(previews)) delete previews[key];
  pictureless.clear();
  waiting.clear();
  retries.clear();
  renditionTried.clear();
  renditionActive.clear();
  renditionRetried.clear();
  if (batchTimer) clearTimeout(batchTimer);
  if (retryTimer) clearTimeout(retryTimer);
  batchTimer = null;
  retryTimer = null;
  if (mediaTrackingActive) {
    journal.removeGroupTask(mediaGroupKey(), { runningOnly: true });
    mediaTrackingActive = false;
  }
  mediaPendingTotal = 0;
  mediaCancelled = false;
  requested.clear();
  observer?.disconnect();
  observed.clear();
}

/** Every picture, video, PDF, EPUB and text file: the hub makes card pictures for them. */
const wantsPreview = (file: DriveItem) => withPicture(file);
const isSha256Hex = (hash?: string | null): hash is string =>
  typeof hash === 'string' && /^[0-9a-f]{64}$/i.test(hash);
const canUseMediaRendition = (file: DriveItem) =>
  isMedia(file)
  && Boolean(file.hash)
  && file.mediaProcessed !== false
  && (file.mediaProcessed === true || isSha256Hex(file.hash));

/** Files known to have no picture (not just one on its way): their drawn one is short. */
const pictureless = reactive(new Set<string>());

// Card pictures from the hub, asked for in batches of what came on screen.
const THUMB_BATCH_DELAY_MS = 120;
const THUMB_RETRY_MS = 4000;
const THUMB_RETRIES = 15;
const waiting = new Map<string, DriveItem>();
const retries = new Map<string, number>();
let batchTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
/** An older hub without card pictures: fall back to clean file-type icon placeholders. */
let hubThumbs = true;

function scheduleBatch(delay = THUMB_BATCH_DELAY_MS) {
  if (batchTimer) return;
  batchTimer = setTimeout(() => { batchTimer = null; void flushThumbs(); }, delay);
}

async function flushThumbs() {
  const batch = [...waiting.values()];
  waiting.clear();
  if (!batch.length) return;
  const forLoad = loadId;
  if (!hubThumbs) {
    batch.forEach((file) => pictureless.add(file.id));
    return;
  }
  let links: Record<string, DriveThumbLink>;
  try {
    links = (await driveApi.getThumbLinks(batch.map((file) => file.id)))?.links ?? {};
  } catch (error) {
    if (forLoad !== loadId) return;
    if (mediaTrackingActive) {
      journal.removeGroupTask(mediaGroupKey(), { runningOnly: true });
      mediaTrackingActive = false;
    }
    if (mediaCancelled) return;
    if ((error as { status?: number } | null)?.status === 404) hubThumbs = false;
    batch.forEach((file) => pictureless.add(file.id));
    return;
  }
  if (forLoad !== loadId) return;
  const again: DriveItem[] = [];
  for (const file of batch) {
    const link = links[file.id];
    if (link?.status === 'ready') previews[file.id] = resolveDownloadUrl(link.url);
    else if (link?.status === 'pending' && (retries.get(file.id) ?? 0) < THUMB_RETRIES) {
      retries.set(file.id, (retries.get(file.id) ?? 0) + 1);
      again.push(file);
    } else if (!previews[file.id]) pictureless.add(file.id);
  }
  if (mediaCancelled) return;
  if (again.length) {
    mediaPendingTotal = Math.max(mediaPendingTotal, again.length);
    mediaTrackingActive = true;
    const done = Math.max(0, mediaPendingTotal - again.length);
    const progress = mediaPendingTotal > 0 ? Math.round((done / mediaPendingTotal) * 100) : null;
    const groupKey = mediaGroupKey();
    journal.upsertGroupTask(groupKey, {
      kind: 'media',
      title: t('activityJournalMediaTitle'),
      detail: t('activityJournalMediaPending').replace('{n}', String(again.length)),
      progress,
      status: 'running',
      cancellable: true,
      cancel: () => {
        mediaCancelled = true;
        if (retryTimer) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
        waiting.clear();
        mediaTrackingActive = false;
      },
    });
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      for (const file of again) waiting.set(file.id, file);
      void flushThumbs();
    }, THUMB_RETRY_MS);
  } else if (mediaTrackingActive) {
    mediaTrackingActive = false;
    journal.upsertGroupTask(mediaGroupKey(), {
      kind: 'media',
      title: t('activityJournalMediaTitle'),
      detail: t('activityJournalMediaReady'),
      progress: 100,
      status: 'done',
      cancellable: false,
    });
  }
}

function requestPreview(file: DriveItem) {
  if (requested.has(file.id) || !wantsPreview(file)) return;
  requested.add(file.id);
  if (canUseMediaRendition(file) && !renditionTried.has(file.id)) {
    renditionTried.add(file.id);
    renditionActive.add(file.id);
    const forLoad = loadId;
    void renditionUrl(file.hash!, 'thumbnail')
      .then((url) => {
        if (forLoad !== loadId) return;
        if (url) {
          previews[file.id] = url;
          return;
        }
        renditionActive.delete(file.id);
        waiting.set(file.id, file);
        scheduleBatch();
      })
      .catch(() => {
        if (forLoad !== loadId) return;
        renditionActive.delete(file.id);
        waiting.set(file.id, file);
        scheduleBatch();
      });
    return;
  }
  waiting.set(file.id, file);
  scheduleBatch();
}

function watchVisible(el: Element | null, file: DriveItem) {
  if (!el || !wantsPreview(file) || requested.has(file.id) || observed.has(el)) return;
  if (typeof IntersectionObserver === 'undefined') {
    requestPreview(file);
    return;
  }
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const target = observed.get(entry.target);
      observer?.unobserve(entry.target);
      observed.delete(entry.target);
      if (target) requestPreview(target);
    }
  }, { rootMargin: '200px' });
  observed.set(el, file);
  observer.observe(el);
}

function dropPreview(file: DriveItem) {
  delete previews[file.id];
  if (renditionActive.has(file.id)) {
    if (file.hash && !renditionRetried.has(file.id)) {
      renditionRetried.add(file.id);
      invalidateRenditionToken(file.hash);
      const forLoad = loadId;
      void renditionUrl(file.hash, 'thumbnail')
        .then((url) => {
          if (forLoad !== loadId) return;
          if (url) {
            previews[file.id] = url;
            return;
          }
          renditionActive.delete(file.id);
          waiting.set(file.id, file);
          scheduleBatch(0);
        })
        .catch(() => {
          if (forLoad !== loadId) return;
          renditionActive.delete(file.id);
          waiting.set(file.id, file);
          scheduleBatch(0);
        });
      return;
    }
    renditionActive.delete(file.id);
    waiting.set(file.id, file);
    scheduleBatch(0);
    return;
  }
  pictureless.add(file.id);
}

watch(previews, (value) => emit('previews', { ...value }), { deep: true });

function onManageClick(event: MouseEvent, file: DriveItem) {
  emit('open-context-menu', { event, item: file });
  const hasContextMenuListener = Boolean(instance?.vnode.props?.onOpenContextMenu);
  if (hasContextMenuListener) {
    menuId.value = null;
    return;
  }
  if (!isTouchInteraction(event) && isMarkdown(file)) {
    menuId.value = menuId.value === file.id ? null : file.id;
  } else {
    menuId.value = null;
    emit('contextmenu', event, file);
  }
}

const closeMenu = (event: MouseEvent) => {
  if (!(event.target as HTMLElement | null)?.closest('.card-menu, .card-manage')) {
    menuId.value = null;
  }
};

onMounted(() => {
  document.addEventListener('click', closeMenu);
});

onBeforeUnmount(() => {
  loadId += 1;
  document.removeEventListener('click', closeMenu);
  if (batchTimer) clearTimeout(batchTimer);
  if (retryTimer) clearTimeout(retryTimer);
  if (mediaTrackingActive) {
    journal.removeGroupTask(mediaGroupKey(), { runningOnly: true });
    mediaTrackingActive = false;
  }
  observer?.disconnect();
});

// Last: the first load resets the previews, so everything above must exist by then.
watch(() => props.folderId, (folderId) => { void load(folderId); }, { immediate: true });
watch(() => props.refreshKey, () => { void load(props.folderId); });

/** A picture or a video opens in the viewer; a Markdown file opens as a document; any other file downloads. */
function open(file: DriveItem) {
  menuId.value = null;
  if (isImage(file) || isVideo(file)) emit('open-image', file);
  else if (isMarkdown(file)) emit('open-markdown', file);
  else void download(file, true);
}

function onCardClick(event: MouseEvent, file: DriveItem) {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu, .card-folder-jump')) return;
  if (isTouchInteraction(event)) {
    if (!(props.selectedKeys?.length)) {
      open(file);
    } else {
      emit('toggle-select', 'drive-file:' + file.id);
    }
    return;
  }
  emit('select-item', file, event);
}

function onCardDblClick(event: MouseEvent, file: DriveItem) {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu, .card-folder-jump')) return;
  open(file);
}

function onCardEnter(event: KeyboardEvent, file: DriveItem) {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu, button')) return;
  open(file);
}

function openFromMenu(file: DriveItem) {
  menuId.value = null;
  open(file);
}

function downloadFromMenu(file: DriveItem) {
  menuId.value = null;
  void download(file);
}

async function download(file: DriveItem, asOpen = false) {
  try {
    await downloadDriveFile(file.id, file.name);
    if (asOpen) recordFileOpen('drive-file', file.id);
  } catch (error) {
    await alertDialog({
      title: t('driveDownloadFailedTitle'),
      message: error instanceof Error && error.message ? error.message : t('driveDownloadLinkFailed'),
    });
  }
}

function parseSelectedKeyEntry(key: string): GroupDragEntry {
  const sep = key.indexOf(':');
  if (sep > 0) {
    return {
      key,
      id: key.slice(sep + 1),
      kind: key.slice(0, sep),
    };
  }
  return { key, id: key, kind: 'drive-file' };
}

function onFileDragStart(event: DragEvent, file: DriveItem): void {
  if (!props.selectable) return;
  const key = 'drive-file:' + file.id;
  const selfEntry: GroupDragEntry = {
    key,
    id: file.id,
    kind: 'drive-file',
    name: file.name,
    folderId: file.folderId ?? file.parentId ?? props.folderId,
  };
  const items: GroupDragEntry[] = props.selectedKeys?.includes(key) && props.selectedKeys.length > 1
    ? props.selectedKeys.map((k) => {
        if (k === key) return selfEntry;
        const known = shown.value.find((candidate) => 'drive-file:' + candidate.id === k);
        if (known) {
          return {
            key: k,
            id: known.id,
            kind: 'drive-file',
            name: known.name,
            folderId: known.folderId ?? known.parentId ?? props.folderId,
          };
        }
        return parseSelectedKeyEntry(k);
      })
    : [selfEntry];
  dnd.startGroupDrag({ source: 'explorer', items }, event);
}

function onFileDragMove(event: DragEvent): void {
  if (event.clientX || event.clientY) {
    dnd.updateGroupDragPosition(event.clientX, event.clientY);
  }
}

function onFileDragEnd(): void {
  dnd.endGroupDrag();
}
</script>

<style scoped>
.folder-file-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.card-folder-jump {
  appearance: none;
  border: 1px solid color-mix(in srgb, var(--ui-border, rgba(255, 255, 255, 0.14)) 90%, transparent);
  background: color-mix(in srgb, var(--ui-surface-2, rgba(255, 255, 255, 0.06)) 82%, transparent);
  color: var(--ui-text-muted, inherit);
  border-radius: 6px;
  padding: 1px 6px;
  font-size: 11px;
  line-height: 1.4;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  transition: color 140ms ease, border-color 140ms ease, background-color 140ms ease;
}

.card-folder-jump:hover,
.card-folder-jump:focus-visible {
  color: var(--ui-text, inherit);
  border-color: color-mix(in srgb, var(--ui-accent, #38b2ac) 52%, var(--ui-border, rgba(255, 255, 255, 0.14)));
  background: color-mix(in srgb, var(--ui-accent, #38b2ac) 12%, transparent);
  outline: none;
}

@media (max-width: 768px), (pointer: coarse) {
  .folder-file-card {
    -webkit-touch-callout: none;
    user-select: none;
  }

  .card-manage {
    opacity: 1;
    min-width: 44px;
    min-height: 44px;
    top: 2px;
    right: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
}
</style>
