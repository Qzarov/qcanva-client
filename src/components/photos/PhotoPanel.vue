<template>
  <div
    v-if="isMobileSheet"
    class="pp-backdrop"
    data-panel-backdrop
    :style="sheetDrag.backdropStyle.value"
    @click.stop="close"
  ></div>
  <aside
    ref="sheetEl"
    v-bind="$attrs"
    class="pp"
    :class="{
      'pp--sheet': isMobileSheet,
      'is-sheet-dragging': sheetDrag.isActive.value,
    }"
    :style="sheetStyle"
    :data-sheet-dragged="sheetDrag.hasDragged.value ? '' : undefined"
    role="complementary"
    :aria-labelledby="headingId"
    :aria-busy="loading"
    data-photo-panel
    @keydown.esc.stop.prevent="close"
  >
    <div
      v-if="isMobileSheet"
      class="pp-grabber"
      data-sheet-handle
      data-panel-grabber
      aria-hidden="true"
    ></div>
    <div class="pp-top" data-sheet-handle>
      <h3 :id="headingId" class="pp-title" data-panel-title>
        {{ isGroup ? groupHeading : (details ? details.item.name : (item ? item.name : t('photosLoading'))) }}
      </h3>
      <button type="button" class="pp-x" :aria-label="t('photosClose')" data-panel-close @click="close">
        <X :size="18" aria-hidden="true" />
      </button>
    </div>

    <div ref="bodyEl" class="pp-body" data-panel-body>
    <div v-if="isGroup" class="pp-group" data-panel-group>
      <section class="pp-sec" :aria-label="t('photosPanelDetails')">
        <dl class="pp-kv" data-panel-group-info>
          <dt>{{ t('galleryGroupTotalSize') }}</dt>
          <dd>{{ formatFileSize(groupTotalBytes) }}</dd>
          <dt>{{ t('galleryGroupDateRange') }}</dt>
          <dd>{{ groupDateRange }}</dd>
        </dl>
      </section>

      <div class="pp-group-acts">
        <button type="button" class="pp-act pp-group-act" data-panel-group-fav @click="emit('group-favorite')">
          <Heart :size="15" aria-hidden="true" />
          <span>{{ t('galleryFavoriteToggle') }}</span>
        </button>
        <button type="button" class="pp-act pp-group-act" data-panel-group-share @click="emit('group-share')">
          <Share2 :size="15" aria-hidden="true" />
          <span>{{ t('galleryShare') }}</span>
        </button>
        <button type="button" class="pp-act pp-group-act" data-panel-group-album @click="emit('group-album')">
          <SpaceIcon :size="15" />
          <span>{{ t('galleryAddToAlbum') }}</span>
        </button>
        <button type="button" class="pp-act pp-group-act" data-panel-group-download @click="emit('group-download')">
          <Download :size="15" aria-hidden="true" />
          <span>{{ t('photosDownload') }}</span>
        </button>
        <button type="button" class="pp-act pp-group-act pp-group-danger" data-panel-group-delete @click="emit('group-delete')">
          <Trash2 :size="15" aria-hidden="true" />
          <span>{{ t('galleryDelete') }}</span>
        </button>
      </div>
    </div>

    <div v-else-if="error" class="pp-error" role="alert" data-panel-error>
      <p>{{ error }}</p>
      <button type="button" class="pp-act" @click="load">{{ t('photosRetry') }}</button>
    </div>

    <template v-else-if="details || (fallbackMode && item)">
      <div class="pp-prev" data-panel-preview>
        <img
          v-if="previewSrc"
          :referrerpolicy="item?.noReferrer ? 'no-referrer' : undefined"
          :src="previewSrc"
          alt=""
          @error="onPreviewError"
        />
        <span v-else class="pp-prev-ph">{{ t('photosThumbUnavailable') }}</span>
      </div>

      <div class="pp-acts">
        <button
          v-if="showFavoriteBtn"
          type="button"
          class="pp-act"
          :aria-pressed="favorite"
          data-panel-fav
          @click="toggleFavorite"
        >
          <Heart :size="15" aria-hidden="true" :fill="favorite ? 'currentColor' : 'none'" />
          {{ favorite ? t('photosFavorite') : t('photosFavAdd') }}
        </button>
        <button type="button" class="pp-act" data-panel-download @click="download">
          {{ t('photosDownload') }}
        </button>
      </div>

      <div v-if="hasAnyMetaSection" data-panel-info>
        <section v-if="dateRows.length" class="pp-sec" data-panel-section="dates" :aria-label="t('panelSectionDates')">
          <h4 class="pp-sec-h">{{ t('panelSectionDates') }}</h4>
          <dl class="pp-kv">
            <template v-for="row in dateRows" :key="row.key">
              <dt>{{ row.label }}</dt>
              <dd>
                <span>{{ row.value }}</span>
                <span v-if="row.badge" class="pp-meta-badge">{{ row.badge }}</span>
              </dd>
            </template>
          </dl>
        </section>

        <section v-if="fileRows.length" class="pp-sec" data-panel-section="file" :aria-label="t('panelSectionFile')">
          <h4 class="pp-sec-h">{{ t('panelSectionFile') }}</h4>
          <dl class="pp-kv">
            <template v-for="row in fileRows" :key="row.key">
              <dt>{{ row.label }}</dt>
              <dd :class="{ 'pp-dd-mono': row.mono }">
                <span>{{ row.value }}</span>
                <button
                  v-if="row.copyValue"
                  type="button"
                  class="pp-copy-btn"
                  :data-panel-copy="row.key"
                  :title="copiedKey === row.key ? t('panelCopied') : t('panelCopy')"
                  @click="copyMetaText(row.key, row.copyValue)"
                >
                  {{ copiedKey === row.key ? t('panelCopied') : t('panelCopy') }}
                </button>
              </dd>
            </template>
          </dl>
        </section>

        <section v-if="codecRows.length" class="pp-sec" data-panel-section="codecs" :aria-label="t('panelSectionCodecs')">
          <h4 class="pp-sec-h">{{ t('panelSectionCodecs') }}</h4>
          <dl class="pp-kv">
            <template v-for="row in codecRows" :key="row.key">
              <dt>{{ row.label }}</dt>
              <dd>{{ row.value }}</dd>
            </template>
          </dl>
        </section>

        <section v-if="exifRows.length || exifSummary" class="pp-sec" data-panel-section="exif" :aria-label="t('panelSectionExif')">
          <h4 class="pp-sec-h">{{ t('panelSectionExif') }}</h4>
          <div v-if="isMobileSheet && exifBadges.length" class="pp-exif-badges" data-panel-exif-summary>
            <span v-for="badge in exifBadges" :key="badge" class="pp-exif-badge" data-panel-exif-badge>{{ badge }}</span>
          </div>
          <p v-else-if="exifSummary" class="pp-exif-summary" data-panel-exif-summary>{{ exifSummary }}</p>
          <dl v-if="exifRows.length" class="pp-kv">
            <template v-for="row in exifRows" :key="row.key">
              <dt>{{ row.label }}</dt>
              <dd>
                <span>{{ row.value }}</span>
                <a
                  v-if="row.mapUrl"
                  class="pp-map-link"
                  :href="row.mapUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-panel-gps-map
                >
                  {{ t('panelOpenMap') }}
                </a>
                <button
                  v-if="row.copyValue"
                  type="button"
                  class="pp-copy-btn"
                  :data-panel-copy="row.key"
                  :title="copiedKey === row.key ? t('panelCopied') : t('panelCopy')"
                  @click="copyMetaText(row.key, row.copyValue)"
                >
                  {{ copiedKey === row.key ? t('panelCopied') : t('panelCopy') }}
                </button>
              </dd>
            </template>
          </dl>
        </section>
      </div>

      <template v-if="details">
        <section v-if="details.folderPath.length" class="pp-sec" data-panel-folder>
          <h4 class="pp-sec-h">{{ t('photosPanelFolder') }}</h4>
          <nav class="pp-crumbs" :aria-label="t('photosPanelFolder')">
            <template v-for="(part, i) in details.folderPath" :key="part.id + ':' + i">
              <span v-if="i > 0" class="pp-sep" aria-hidden="true">/</span>
              <span v-if="hideOpenFolder" class="pp-crumb-text">{{ part.name }}</span>
              <button v-else type="button" class="pp-link" data-panel-crumb @click="emit('open-folder', part.id)">
                {{ part.name }}
              </button>
            </template>
          </nav>
        </section>

        <section
          class="pp-sec"
          data-panel-albums
          @keydown.esc="if (menuOpen) { $event.stopPropagation(); closeMenu(true); }"
        >
          <div class="pp-sec-h">
            <h4>{{ t('photosPanelAlbums') }}</h4>
            <button
              ref="plusBtn"
              type="button"
              class="pp-plus"
              :aria-label="t('photosPanelAddToAlbum')"
              :aria-expanded="menuOpen"
              data-panel-plus
              @click="toggleMenu"
            >
              <Plus :size="15" aria-hidden="true" />
            </button>
          </div>
          <div class="pp-chips">
            <template v-for="group in albumGroups" :key="group.name">
              <!-- Several Spaces of one name: one chip with their number, each of them on a press. -->
              <button
                v-if="group.list.length > 1 && openGroup !== group.name"
                type="button"
                class="pp-chip"
                aria-expanded="false"
                data-panel-chip-group
                @click="openAlbumGroup(group.name)"
              >{{ group.name }} <small class="pp-chip-n">×{{ group.list.length }}</small></button>
              <template v-else>
                <button
                  v-for="a in group.list"
                  :key="a.id"
                  type="button"
                  class="pp-chip"
                  data-panel-chip
                  @click="emit('open-album', a.id)"
                >{{ a.name }}<small v-if="group.list.length > 1 && albumSize(a.id) !== null" class="pp-chip-n"> · {{ albumSize(a.id) }}</small></button>
              </template>
            </template>
            <span v-if="albums.length === 0" class="pp-muted">{{ t('photosPanelNoAlbums') }}</span>
          </div>
          <div
            v-if="menuOpen"
            ref="menuEl"
            class="pp-menu"
            role="group"
            :aria-label="t('photosPanelAddToAlbum')"
            data-panel-menu
          >
            <button
              v-for="a in allAlbums"
              :key="a.id"
              type="button"
              :aria-pressed="isMember(a.id)"
              data-panel-menu-item
              @click="toggleAlbum(a.id, a.name)"
            >
              <span>{{ a.name }}</span>
              <Check v-if="isMember(a.id)" :size="14" aria-hidden="true" />
            </button>
            <button type="button" data-panel-new-album @click="newAlbum">
              <span>{{ t('photosPanelNewAlbum') }}</span>
            </button>
          </div>
        </section>

        <section class="pp-sec" data-panel-storage>
          <h4 class="pp-sec-h">{{ t('photosPanelStorage') }}</h4>
          <ul class="pp-devs">
            <li v-for="d in storageRows" :key="d.key" class="pp-dev" data-panel-dev>
              <span class="pp-dot" :class="d.dot" aria-hidden="true"></span>
              <span>{{ d.name }}</span>
              <small>{{ d.label }}</small>
            </li>
          </ul>
        </section>

        <section class="pp-sec pp-ml" data-testid="photo-panel-ml" data-panel-section="tags">
          <div class="pp-sec-h">
            <h4>{{ tagsHeading }}</h4>
            <div v-if="mlModelBadge || mlSourceBadge" class="pp-ml-badges">
              <span v-if="mlModelBadge" class="pp-ml-model" data-testid="photo-ml-model">{{ mlModelBadge }}</span>
              <span v-if="mlSourceBadge" class="pp-ml-model" data-testid="photo-ml-source">{{ mlSourceBadge }}</span>
            </div>
          </div>
          <p v-if="details.ai?.caption" class="pp-ml-caption" data-testid="photo-ml-caption">
            {{ details.ai.caption }}
          </p>
          <div v-if="unifiedTags.length" class="pp-ml-tags" data-testid="photo-unified-tags">
            <button
              v-for="tag in unifiedTags"
              :key="tag"
              type="button"
              class="pp-ml-tag"
              data-testid="photo-ml-tag"
              @click="emit('select-tag', tag)"
            >
              {{ tag }}
            </button>
          </div>
          <details
            v-if="details.ai?.ocrText"
            class="pp-ml-ocr"
            :open="details.ai.ocrText.length <= 160"
            data-testid="photo-ml-ocr"
          >
            <summary class="pp-ml-ocr-summary">{{ mlOcrLabel }}</summary>
            <pre class="pp-ml-ocr-text">{{ details.ai.ocrText }}</pre>
          </details>
          <p v-if="showTagsEmpty" class="pp-muted pp-ml-empty" data-testid="photo-ml-empty">
            {{ tagsEmptyText }}
          </p>
        </section>

        <section class="pp-sec">
          <label class="pp-sec-h" :for="descId">{{ t('photosPanelDescription') }}</label>
          <textarea
            :id="descId"
            v-model="description"
            class="pp-desc"
            maxlength="10000"
            :placeholder="t('photosPanelDescriptionPlaceholder')"
            data-panel-desc
            @blur="flushDescription"
          ></textarea>
        </section>
      </template>
    </template>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { Check, Download, Heart, Plus, Share2, Trash2, X } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { downloadDriveFile, formatFileSize } from '../../api/drive';
import {
  photosApi,
  renditionUrl,
  type Album,
  type FeedItem,
  type PhotoDetails,
  type PhotoReplica,
} from '../../api/photos';
import { alertDialog, promptDialog } from '../../composables/appDialog';
import { COARSE_POINTER, LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { refusedNewSpaceText } from '../../composables/spaceAdd';
import { useI18n } from '../../composables/useI18n';
import { useSheetDragPhysics } from '../../composables/useSheetDragPhysics';
import { formatDuration } from './groupTitle';
import type { ViewerMediaItem } from './PhotoViewer.vue';
import {
  addGalleryAlbumItems,
  createGalleryAlbum,
  listGalleryAlbums,
  albumRemoveErrorKey,
  removeGalleryAlbumItems,
} from './usePhotoSelectionActions';

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{
  fileId?: string;
  item?: ViewerMediaItem | null;
  canFavorite?: boolean;
  selectedItems?: readonly FeedItem[];
  hideOpenFolder?: boolean;
}>(), {
  fileId: '',
  item: null,
  canFavorite: true,
  selectedItems: () => [],
  hideOpenFolder: false,
});

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'open-folder', folderId: string): void;
  (e: 'open-album', albumId: string): void;
  (e: 'select-tag', tag: string): void;
  (e: 'group-favorite'): void;
  (e: 'group-share'): void;
  (e: 'group-album'): void;
  (e: 'group-download'): void;
  (e: 'group-delete'): void;
  /** The photo's favorite flag or album membership changed here; the feed may refresh it. */
  (e: 'changed', change: { fileId: string; favorite?: boolean; albumIds?: string[] }): void;
}>();

const { t, locale } = useI18n();
const layoutPrefs = useExplorerLayoutPrefs();
const headingId = useId();
const descId = useId();

const isNarrowViewport = useMediaQuery(LAYOUT.dashboardDrawer);
const isCompactViewport = useMediaQuery(LAYOUT.canvasCompact);
const isCoarsePointer = useMediaQuery(COARSE_POINTER);
const isMobileSheet = computed(
  () => isNarrowViewport.value || isCompactViewport.value || isCoarsePointer.value,
);

const sheetEl = ref<HTMLElement | null>(null);
const bodyEl = ref<HTMLElement | null>(null);

const sheetDrag = useSheetDragPhysics({
  sheetEl,
  scrollEl: bodyEl,
  handleSelector: '[data-sheet-handle], .pp-grabber, .pp-top',
  enabled: isMobileSheet,
  onClose: () => close(),
});

const sheetStyle = computed<Record<string, string>>(() => {
  if (!isMobileSheet.value) return {};
  const dragStyle = sheetDrag.sheetStyle.value;
  if (Object.keys(dragStyle).length > 0) return dragStyle;
  return { transform: 'translate3d(0, 0px, 0)' };
});

const isGroup = computed(() => (props.selectedItems?.length ?? 0) > 1);
const groupHeading = computed(() =>
  t('galleryGroupSelected').replace('{n}', String(props.selectedItems?.length ?? 0)),
);

const groupTotalBytes = computed(() => {
  const list = props.selectedItems ?? [];
  return list.reduce((sum, item) => {
    const raw = (item as FeedItem & { size?: number }).size ?? item.bytes ?? 0;
    return sum + (Number.isFinite(raw) ? raw : 0);
  }, 0);
});

const groupDateRange = computed(() => {
  const list = props.selectedItems ?? [];
  const timestamps: Array<{ ms: number; isLocal: boolean }> = [];
  for (const item of list) {
    const ext = item as FeedItem & { createdAt?: string | null };
    const iso = item.localTakenAt ?? item.takenAt ?? ext.createdAt;
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) {
      timestamps.push({ ms, isLocal: Boolean(item.localTakenAt) });
    }
  }
  if (timestamps.length === 0) return '—';
  timestamps.sort((a, b) => a.ms - b.ms);
  const first = timestamps[0]!;
  const last = timestamps[timestamps.length - 1]!;
  const fmtDate = (entry: { ms: number; isLocal: boolean }) =>
    new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
      dateStyle: 'medium',
      ...(entry.isLocal ? { timeZone: 'UTC' } : {}),
    }).format(new Date(entry.ms));
  const a = fmtDate(first);
  const b = fmtDate(last);
  return a === b ? a : `${a} — ${b}`;
});

const details = ref<PhotoDetails | null>(null);
const fallbackMode = ref(false);
const loading = ref(false);
const error = ref('');
const favorite = ref(false);
const albums = ref<{ id: string; name: string }[]>([]);
/** The name whose Spaces are listed one by one. */
const openGroup = ref<string | null>(null);
const description = ref('');
let savedDescription = '';

const isYandexFallback = computed(
  () => fallbackMode.value && Boolean(props.item?.fileId.startsWith('yandex:')),
);
const showFavoriteBtn = computed(
  () => props.canFavorite && (Boolean(details.value) || isYandexFallback.value),
);

function normalizeTagLabel(raw: string): string {
  return raw.trim().replace(/^#+/, '').trim();
}

const tagsHeading = computed(() => (locale.value === 'ru' ? 'Теги' : 'Tags'));
const mlOcrLabel = computed(() =>
  locale.value === 'ru' ? 'Распознанный текст (OCR)' : 'Recognized text (OCR)',
);
const unifiedTags = computed<string[]>(() => {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const clean = normalizeTagLabel(raw);
    if (!clean) return;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  const ai = details.value?.ai;
  if (ai?.peopleTags) {
    for (const tag of ai.peopleTags) add(tag);
  }
  if (ai?.attributeTags && ai.attributeTags.length > 0) {
    for (const tag of ai.attributeTags) add(tag);
  } else if (ai?.tags) {
    for (const tag of ai.tags) add(tag);
  }
  const manualDetailsTags = (details.value as (PhotoDetails & { tags?: string[] }) | null)?.tags;
  if (Array.isArray(manualDetailsTags)) {
    for (const tag of manualDetailsTags) add(tag);
  }
  const itemTags = (details.value?.item as (FeedItem & { tags?: string[] }) | undefined)?.tags
    ?? (props.item as (ViewerMediaItem & { tags?: string[] }) | null)?.tags;
  if (Array.isArray(itemTags)) {
    for (const tag of itemTags) add(tag);
  }
  return out;
});
const mlModelBadge = computed(() => details.value?.ai?.model || '');
const mlSourceBadge = computed(() => details.value?.ai?.source || '');
const showTagsEmpty = computed(() => {
  const ai = details.value?.ai;
  if (unifiedTags.value.length > 0) return false;
  return !ai || ai.status === 'pending' || (!ai.caption && !ai.ocrText);
});
const tagsEmptyText = computed(() => {
  const pending = details.value?.ai?.status === 'pending';
  if (locale.value === 'ru') {
    return pending ? 'Ожидает индексации тегов' : 'Теги не заданы';
  }
  return pending ? 'Pending tag indexing' : 'No tags yet';
});

const menuOpen = ref(false);
const allAlbums = ref<Album[]>([]);

// ----- preview: preview rendition, then thumbnail, then fallback item preview/original, then placeholder -----

const PREVIEW_SIZES = ['preview', 'thumbnail'] as const;
type PreviewStep = (typeof PREVIEW_SIZES)[number] | 'previewSrc' | 'originalSrc' | 'resolveOriginal';
const previewSrc = ref<string | null>(null);
let previewStep: PreviewStep | null = null;
let previewFailed = new Set<PreviewStep>();
let previewRequest = 0;

async function loadFallbackPreview(fallback: ViewerMediaItem, reset = false): Promise<void> {
  if (reset) {
    previewFailed = new Set();
    previewSrc.value = null;
    previewStep = null;
  }
  const my = ++previewRequest;
  const steps: PreviewStep[] = [];
  if (fallback.previewSrc) steps.push('previewSrc');
  if (fallback.originalSrc) steps.push('originalSrc');
  if (fallback.resolveOriginalUrl && fallback.kind !== 'video') steps.push('resolveOriginal');

  for (const step of steps) {
    if (previewFailed.has(step)) continue;
    try {
      let url: string | null = null;
      if (step === 'previewSrc') url = fallback.previewSrc ?? null;
      else if (step === 'originalSrc') url = fallback.originalSrc ?? null;
      else if (step === 'resolveOriginal') url = (await fallback.resolveOriginalUrl?.()) || null;
      if (my !== previewRequest) return;
      if (!url) {
        previewFailed.add(step);
        continue;
      }
      previewSrc.value = url;
      previewStep = step;
      return;
    } catch {
      previewFailed.add(step);
    }
  }
  if (my === previewRequest) {
    previewSrc.value = null;
    previewStep = null;
  }
}

async function loadPreview(hash: string, reset = false): Promise<void> {
  if (reset) {
    previewFailed = new Set();
    previewSrc.value = null;
    previewStep = null;
  }
  const my = ++previewRequest;
  for (const size of PREVIEW_SIZES) {
    if (previewFailed.has(size)) continue;
    try {
      const url = await renditionUrl(hash, size);
      if (my !== previewRequest) return;
      previewSrc.value = url;
      previewStep = size;
      return;
    } catch {
      previewFailed.add(size);
    }
  }
  if (props.item) {
    await loadFallbackPreview(props.item, false);
    return;
  }
  if (my === previewRequest) {
    previewSrc.value = null;
    previewStep = null;
  }
}

function onPreviewError(): void {
  if (previewStep) previewFailed.add(previewStep);
  if (details.value) void loadPreview(details.value.item.hash);
  else if (fallbackMode.value && props.item) void loadFallbackPreview(props.item, false);
}

// ----- loading -----

let request = 0;

async function load(): Promise<void> {
  const my = ++request;
  const fileId = props.fileId;
  if (!fileId) {
    loading.value = false;
    details.value = null;
    fallbackMode.value = false;
    error.value = '';
    return;
  }
  loading.value = true;
  error.value = '';
  details.value = null;
  fallbackMode.value = false;
  menuOpen.value = false;
  openGroup.value = null;
  if (fileId.startsWith('yandex:') && props.item) {
    fallbackMode.value = true;
    favorite.value = layoutPrefs.isFavorite(props.item.fileId);
    loading.value = false;
    void loadFallbackPreview(props.item, true);
    return;
  }
  try {
    const d = await photosApi.details(fileId);
    if (my !== request) return;
    details.value = d;
    favorite.value = d.edit.favorite;
    albums.value = d.albums.map((a) => ({ ...a }));
    description.value = d.edit.description ?? '';
    savedDescription = description.value;
    void loadPreview(d.item.hash, true);
  } catch (e) {
    if (my !== request) return;
    if (props.item) {
      fallbackMode.value = true;
      if (props.item.fileId.startsWith('yandex:')) {
        favorite.value = layoutPrefs.isFavorite(props.item.fileId);
      }
      error.value = '';
      void loadFallbackPreview(props.item, true);
    } else {
      error.value = e instanceof Error && e.message ? e.message : t('photosPanelLoadError');
    }
  } finally {
    if (my === request) loading.value = false;
  }
}

watch(
  () => [isYandexFallback.value, props.item?.fileId, layoutPrefs.favorites.value] as const,
  ([isYandex, fid]) => {
    if (isYandex && fid) {
      favorite.value = layoutPrefs.isFavorite(fid);
    }
  },
);

// The panel follows the current photo: opening the same photo again does not reload it.
// Flush a pending description first: load() replaces the details it belongs to.
watch(
  () => [props.fileId, isGroup.value] as const,
  ([fileId, group]) => {
    flushDescription();
    if (group || !fileId) {
      request++;
      loading.value = false;
      return;
    }
    void load();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  flushDescription();
  request++;
  previewRequest++;
});

// ----- favorite, download, description -----

async function reportSaveError(e: unknown, message?: string): Promise<void> {
  await alertDialog({
    title: t('photosPanelDetails'),
    message: message ?? (e instanceof Error && e.message ? e.message : t('photosPanelSaveError')),
  });
}

async function toggleFavorite(): Promise<void> {
  if (isYandexFallback.value && props.item) {
    const fileId = props.item.fileId;
    const next = layoutPrefs.toggleFavorite(fileId);
    favorite.value = next;
    emit('changed', { fileId, favorite: next });
    return;
  }
  const d = details.value;
  if (!d) return;
  const next = !favorite.value;
  favorite.value = next;
  try {
    await photosApi.edit(d.item.fileId, { favorite: next });
    emit('changed', { fileId: d.item.fileId, favorite: next });
  } catch (e) {
    if (details.value === d) favorite.value = !next;
    await reportSaveError(e);
  }
}

async function download(): Promise<void> {
  const d = details.value;
  const fallback = props.item;
  if (!d && !fallback) return;
  try {
    if (fallback?.downloadAction) {
      await fallback.downloadAction();
      return;
    }
    const id = d ? d.item.fileId : fallback!.fileId;
    const name = d ? d.item.name : fallback!.name;
    await downloadDriveFile(id, name);
  } catch (e) {
    await alertDialog({
      title: t('photosDownloadOriginal'),
      message: e instanceof Error && e.message ? e.message : t('photosDownloadError'),
    });
  }
}

/**
 * Sends a changed description of the photo currently shown. Called on blur and
 * synchronously before the panel moves to another photo, closes or unmounts, so
 * an edit is never lost to a late blur.
 */
function flushDescription(): void {
  const d = details.value;
  if (!d) return;
  const text = description.value.trim();
  if (text === savedDescription.trim()) return;
  const previous = savedDescription;
  savedDescription = text;
  photosApi.edit(d.item.fileId, { description: text === '' ? null : text }).catch(async (e) => {
    // Roll back only while the same photo is shown: the baseline now belongs to another one otherwise.
    if (details.value === d) savedDescription = previous;
    await reportSaveError(e);
  });
}

function close(): void {
  flushDescription();
  emit('close');
}

// ----- albums -----

/** The same Space twice in the answer is one; different Spaces may still share a name. */
const albumGroups = computed(() => {
  const groups = new Map<string, { name: string; list: { id: string; name: string }[] }>();
  const seen = new Set<string>();
  for (const album of albums.value) {
    if (seen.has(album.id)) continue;
    seen.add(album.id);
    const group = groups.get(album.name) ?? { name: album.name, list: [] };
    group.list.push(album);
    groups.set(album.name, group);
  }
  return [...groups.values()];
});
const albumSize = (id: string): number | null => allAlbums.value.find((album) => album.id === id)?.count ?? null;
async function openAlbumGroup(name: string): Promise<void> {
  openGroup.value = name;
  if (!allAlbums.value.length) allAlbums.value = await listGalleryAlbums().catch(() => []);
}

const memberIds = computed(() => new Set(albums.value.map((a) => a.id)));
const isMember = (id: string): boolean => memberIds.value.has(id);

const plusBtn = ref<HTMLButtonElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);

function closeMenu(restoreFocus = false): void {
  if (!menuOpen.value) return;
  menuOpen.value = false;
  if (restoreFocus) void nextTick(() => plusBtn.value?.focus());
}

function onDocPointerDown(e: PointerEvent): void {
  if (!menuOpen.value) return;
  const target = e.target as Node | null;
  if (target && (menuEl.value?.contains(target) || plusBtn.value?.contains(target))) return;
  closeMenu(false);
}

function onSheetDocKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || !isMobileSheet.value) return;
  if (menuOpen.value) {
    e.preventDefault();
    e.stopPropagation();
    closeMenu(true);
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  close();
}

let unregisterBack: (() => void) | null = null;
watch(
  isMobileSheet,
  (active, _, onCleanup) => {
    unregisterBack?.();
    unregisterBack = null;
    document.removeEventListener('keydown', onSheetDocKeydown, true);
    if (!active) {
      sheetDrag.reset();
      return;
    }
    document.addEventListener('keydown', onSheetDocKeydown, true);
    const unregister = registerBackHandler(() => {
      if (menuOpen.value) {
        closeMenu(true);
        return true;
      }
      close();
      return true;
    });
    unregisterBack = unregister;
    onCleanup(() => {
      document.removeEventListener('keydown', onSheetDocKeydown, true);
      unregister();
      if (unregisterBack === unregister) unregisterBack = null;
    });
  },
  { immediate: true },
);

onMounted(() => document.addEventListener('pointerdown', onDocPointerDown));
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown);
  document.removeEventListener('keydown', onSheetDocKeydown, true);
  sheetDrag.reset();
  unregisterBack?.();
  unregisterBack = null;
});

async function toggleMenu(): Promise<void> {
  menuOpen.value = !menuOpen.value;
  if (!menuOpen.value) return;
  try {
    allAlbums.value = await listGalleryAlbums();
  } catch (e) {
    menuOpen.value = false;
    await reportSaveError(e);
  }
}

function emitAlbums(fileId: string): void {
  emit('changed', { fileId, albumIds: albums.value.map((a) => a.id) });
}

async function toggleAlbum(id: string, name: string): Promise<void> {
  const d = details.value;
  if (!d) return;
  const fileId = d.item.fileId;
  const before = albums.value;
  const member = memberIds.value.has(id);
  albums.value = member ? before.filter((a) => a.id !== id) : [...before, { id, name }];
  try {
    if (member) await removeGalleryAlbumItems(id, [fileId]);
    else await addGalleryAlbumItems(id, [fileId]);
    if (details.value === d) emitAlbums(fileId);
  } catch (e) {
    if (details.value === d) {
      albums.value = member
        ? albums.value.some((a) => a.id === id)
          ? albums.value
          : [...albums.value, { id, name }]
        : albums.value.filter((a) => a.id !== id);
      emitAlbums(fileId);
    }
    await reportSaveError(e, member ? t(albumRemoveErrorKey(e)) : undefined);
  }
}

async function newAlbum(): Promise<void> {
  const d = details.value;
  if (!d) return;
  const name = (
    await promptDialog({
      title: t('photosNewAlbumTitle'),
      placeholder: t('photosNewAlbumName'),
      confirmLabel: locale.value === 'ru' ? 'Создать и добавить' : 'Create & Add',
      maxLength: 120,
    })
  )?.trim();
  if (!name) return;
  let created = false;
  try {
    const { id } = await createGalleryAlbum(name);
    created = true;
    await addGalleryAlbumItems(id, [d.item.fileId]);
    if (details.value !== d) return;
    albums.value = [...albums.value, { id, name }];
    allAlbums.value = await listGalleryAlbums();
    emitAlbums(d.item.fileId);
  } catch (e) {
    await reportSaveError(e, (created ? refusedNewSpaceText(e, t) : null) ?? undefined);
  }
}

// ----- derived structured metadata rows (B-058) -----

type MetaRow = {
  key: string;
  label: string;
  value: string;
  badge?: string;
  mono?: boolean;
  copyValue?: string;
  mapUrl?: string;
};

const copiedKey = ref<string | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

async function copyMetaText(key: string, text: string): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    }
    copiedKey.value = key;
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      if (copiedKey.value === key) copiedKey.value = null;
      copiedTimer = null;
    }, 1600);
  } catch {
    // Ignore clipboard failure
  }
}

onBeforeUnmount(() => {
  if (copiedTimer !== null) clearTimeout(copiedTimer);
});

function formatMetaDate(iso: string | null | undefined, asUtc = false): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    ...(asUtc ? { timeZone: 'UTC' } : {}),
  }).format(d);
}

function formatExposureTime(raw: string | number | null | undefined): string {
  if (raw == null || raw === '') return '';
  const unit = locale.value === 'ru' ? 'с' : 's';
  if (typeof raw === 'string') {
    return /\b[scс]$/i.test(raw.trim()) ? raw.trim() : `${raw.trim()} ${unit}`;
  }
  if (!Number.isFinite(raw) || raw <= 0) return '';
  if (raw < 1) {
    const denom = Math.round(1 / raw);
    if (denom >= 2) return `1/${denom} ${unit}`;
  }
  return `${Number(raw.toFixed(2))} ${unit}`;
}

function formatBitrate(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps) || bps <= 0) return '';
  if (bps >= 1_000_000) {
    const val = (bps / 1_000_000).toFixed(1);
    return locale.value === 'ru' ? `${val} Мбит/с` : `${val} Mbps`;
  }
  const val = Math.round(bps / 1_000);
  return locale.value === 'ru' ? `${val} Кбит/с` : `${val} Kbps`;
}

function formatOrientation(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(val)) return '';
  const ruMap: Record<number, string> = {
    1: 'Обычная (0°)',
    2: 'Отражено по горизонтали',
    3: 'Поворот 180°',
    4: 'Отражено по вертикали',
    5: 'Отражено + 270°',
    6: 'Поворот 90° по часовой',
    7: 'Отражено + 90°',
    8: 'Поворот 270° по часовой',
  };
  const enMap: Record<number, string> = {
    1: 'Normal (0°)',
    2: 'Flipped horizontal',
    3: 'Rotated 180°',
    4: 'Flipped vertical',
    5: 'Transposed',
    6: 'Rotated 90° CW',
    7: 'Transverse',
    8: 'Rotated 270° CW',
  };
  return (locale.value === 'ru' ? ruMap[val] : enMap[val]) ?? String(val);
}

function formatExactBytes(bytes: number): string {
  const formatted = formatFileSize(bytes);
  if (bytes >= 1024) {
    const grouped = new Intl.NumberFormat(locale.value === 'ru' ? 'ru-RU' : 'en-US').format(Math.round(bytes));
    const unit = locale.value === 'ru' ? 'Б' : 'B';
    return `${formatted} (${grouped} ${unit})`;
  }
  return formatted;
}

const activeItem = computed<ViewerMediaItem | FeedItem | null>(() => {
  if (details.value) return details.value.item;
  if (fallbackMode.value && props.item) return props.item;
  return null;
});

const dateRows = computed<MetaRow[]>(() => {
  const item = activeItem.value;
  if (!item) return [];
  const d = details.value;
  const meta = d?.meta ?? null;
  const rows: MetaRow[] = [];

  const takenIso = item.localTakenAt ?? item.takenAt;
  const takenText = formatMetaDate(takenIso, Boolean(item.localTakenAt));
  if (takenText) {
    const source = meta?.dateSource ?? item.dateSource ?? null;
    const badge = source === 'exif'
      ? t('panelDateSourceExif')
      : source === 'file'
        ? t('panelDateSourceFile')
        : undefined;
    const tzMinutes = (meta as { tzOffsetMinutes?: number | null } | null)?.tzOffsetMinutes;
    const tzRaw = meta?.timeZone ?? (
      typeof tzMinutes === 'number' && Number.isFinite(tzMinutes)
        ? (() => {
          const sign = tzMinutes >= 0 ? '+' : '-';
          const abs = Math.abs(Math.round(tzMinutes));
          const h = Math.floor(abs / 60);
          const m = abs % 60;
          return m ? `UTC${sign}${h}:${String(m).padStart(2, '0')}` : `UTC${sign}${h}`;
        })()
        : null
    );
    const tz = tzRaw ? ` (${tzRaw})` : '';
    rows.push({
      key: 'taken',
      label: t('photosTakenAt'),
      value: `${takenText}${tz}`,
      badge,
    });
  }

  const uploadedIso = d?.uploadedAt ?? item.uploadedAt ?? null;
  const uploadedText = formatMetaDate(uploadedIso);
  if (uploadedText) {
    rows.push({
      key: 'uploaded',
      label: t('panelUploadedAt'),
      value: uploadedText,
    });
  }

  const modifiedIso = d?.modifiedAt ?? item.modifiedAt ?? null;
  const modifiedText = formatMetaDate(modifiedIso);
  if (modifiedText) {
    rows.push({
      key: 'modified',
      label: t('panelModifiedAt'),
      value: modifiedText,
    });
  }

  const exifModIso = meta?.exifModifiedAt ?? null;
  if (exifModIso && exifModIso !== modifiedIso) {
    const exifModText = formatMetaDate(exifModIso);
    if (exifModText) {
      rows.push({
        key: 'exif-modified',
        label: t('panelExifModifiedAt'),
        value: exifModText,
      });
    }
  }

  return rows;
});

const fileRows = computed<MetaRow[]>(() => {
  const item = activeItem.value;
  if (!item) return [];
  const d = details.value;
  const meta = d?.meta ?? null;
  const ext = item as ViewerMediaItem;
  const rows: MetaRow[] = [];

  if (item.name) {
    rows.push({ key: 'name', label: t('panelFileName'), value: item.name });
  }

  const location = d?.folderPath?.length
    ? d.folderPath.map((p) => p.name).join(' / ')
    : ext.yandexPath
      ? (() => {
        const parts = ext.yandexPath.split('/').filter(Boolean);
        return parts.length ? `${t('yandexDisk')} / ${parts.join(' / ')}` : t('yandexDisk');
      })()
      : ext.folderSortPath || ext.folderName || '';
  if (location) {
    rows.push({ key: 'location', label: t('panelLocation'), value: location });
  }

  const mime = ext.mimeType || item.mime;
  if (mime) {
    const container = meta?.containerFormat && !mime.toLowerCase().includes(meta.containerFormat.toLowerCase())
      ? ` · ${meta.containerFormat}`
      : '';
    rows.push({ key: 'format', label: t('panelFormat'), value: `${mime}${container}` });
  }

  const bytes = ext.sizeBytes ?? item.bytes;
  if (typeof bytes === 'number' && Number.isFinite(bytes) && (d || ext.sizeBytes != null || bytes > 0)) {
    rows.push({ key: 'size', label: t('photosFileSize'), value: formatExactBytes(bytes) });
  }

  if (item.width && item.height) {
    const mp = (item.width * item.height) / 1_000_000;
    const mpText = mp >= 0.1 ? ` · ${mp.toFixed(1)} ${locale.value === 'ru' ? 'МП' : 'MP'}` : '';
    rows.push({
      key: 'res',
      label: t('photosResolution'),
      value: `${item.width} × ${item.height}${mpText}`,
    });
  }

  if (meta?.orientation != null) {
    rows.push({ key: 'orientation', label: t('panelOrientation'), value: formatOrientation(meta.orientation) });
  }
  if (meta?.colorSpace) {
    rows.push({ key: 'colorSpace', label: t('panelColorSpace'), value: meta.colorSpace });
  }
  if (meta?.bitDepth != null && meta.bitDepth > 0) {
    const suffix = locale.value === 'ru' ? '-бит' : '-bit';
    rows.push({ key: 'bitDepth', label: t('panelBitDepth'), value: `${meta.bitDepth}${suffix}` });
  }
  if (meta?.livePhotoCid || meta?.motionPhoto) {
    rows.push({
      key: 'livePhoto',
      label: t('panelLivePhoto'),
      value: meta.motionPhoto ? 'Motion Photo' : 'Live Photo',
    });
  }

  if (d) {
    const webParts: string[] = [];
    if (d.hasVideoRendition || item.videoRendition) webParts.push('720p H.264');
    else if (d.hasPreview) webParts.push(locale.value === 'ru' ? 'превью' : 'preview');
    else if (d.hasThumbnail) webParts.push(locale.value === 'ru' ? 'миниатюра' : 'thumbnail');
    if (webParts.length) {
      rows.push({ key: 'webVersion', label: t('panelWebVersion'), value: webParts.join(', ') });
    }
  }

  const isYandex = item.fileId.startsWith('yandex:');
  const hashRaw = isYandex
    ? (ext.md5 || (item.hash && !item.hash.startsWith('yandex:') ? item.hash : ''))
    : item.hash;
  if (hashRaw) {
    const algo = isYandex ? 'MD5' : 'SHA-256';
    const shortHash = hashRaw.length > 16 ? `${hashRaw.slice(0, 12)}…${hashRaw.slice(-4)}` : hashRaw;
    rows.push({
      key: 'hash',
      label: t('panelHash'),
      value: `${algo} ${shortHash}`,
      mono: true,
      copyValue: hashRaw,
    });
  }

  return rows;
});

const codecRows = computed<MetaRow[]>(() => {
  const item = activeItem.value;
  if (!item) return [];
  const meta = details.value?.meta ?? null;
  const rows: MetaRow[] = [];

  if (meta?.videoCodec) {
    const parts = [
      meta.videoCodec,
      meta.videoProfile ? `(${meta.videoProfile})` : '',
      meta.pixelFormat || '',
    ].filter(Boolean);
    rows.push({ key: 'videoCodec', label: t('panelVideoCodec'), value: parts.join(' · ') });
  }

  if (item.durationSec != null && item.durationSec > 0) {
    rows.push({ key: 'duration', label: t('panelDuration'), value: formatDuration(item.durationSec) });
  }

  if (meta?.fps != null && Number.isFinite(meta.fps) && meta.fps > 0) {
    const unit = locale.value === 'ru' ? 'кадр/с' : 'fps';
    rows.push({ key: 'fps', label: t('panelFps'), value: `${Number(meta.fps.toFixed(2))} ${unit}` });
  }

  if (meta?.bitrate != null && meta.bitrate > 0) {
    rows.push({ key: 'bitrate', label: t('panelBitrate'), value: formatBitrate(meta.bitrate) });
  }

  if (meta?.audioCodec) {
    const audioParts = [meta.audioCodec];
    if (meta.audioChannels != null && meta.audioChannels > 0) {
      audioParts.push(
        meta.audioChannels === 1
          ? (locale.value === 'ru' ? 'моно' : 'mono')
          : meta.audioChannels === 2
            ? (locale.value === 'ru' ? 'стерео' : 'stereo')
            : `${meta.audioChannels} ch`,
      );
    }
    if (meta.audioSampleRate != null && meta.audioSampleRate > 0) {
      const khz = Number((meta.audioSampleRate / 1000).toFixed(1));
      audioParts.push(`${khz} ${locale.value === 'ru' ? 'кГц' : 'kHz'}`);
    }
    rows.push({ key: 'audioCodec', label: t('panelAudioCodec'), value: audioParts.join(' · ') });
  }

  if (meta?.containerFormat) {
    rows.push({ key: 'container', label: t('panelContainer'), value: meta.containerFormat });
  }

  return rows;
});

const exifBadges = computed<string[]>(() => {
  const meta = details.value?.meta;
  if (!meta) return [];
  const parts: string[] = [];
  if (meta.fNumber != null && Number.isFinite(meta.fNumber) && meta.fNumber > 0) {
    parts.push(`f/${Number(meta.fNumber.toFixed(1))}`);
  }
  const shutter = formatExposureTime(meta.exposureTime);
  if (shutter) parts.push(shutter);
  if (meta.iso != null && Number.isFinite(meta.iso) && meta.iso > 0) {
    parts.push(`ISO ${Math.round(meta.iso)}`);
  }
  if (meta.focalLength != null && Number.isFinite(meta.focalLength) && meta.focalLength > 0) {
    const mm = locale.value === 'ru' ? 'мм' : 'mm';
    const eq = meta.focalLength35mm && meta.focalLength35mm > 0
      ? ` (${Math.round(meta.focalLength35mm)} ${mm} ${locale.value === 'ru' ? 'экв.' : 'eq.'})`
      : '';
    parts.push(`${Number(meta.focalLength.toFixed(1))} ${mm}${eq}`);
  }
  return parts;
});

const exifSummary = computed<string>(() => exifBadges.value.join(' · '));

const exifRows = computed<MetaRow[]>(() => {
  const item = activeItem.value;
  if (!item) return [];
  const meta = details.value?.meta ?? null;
  const ext = item as ViewerMediaItem;
  const rows: MetaRow[] = [];

  const camera = [meta?.cameraMake, meta?.cameraModel].filter(Boolean).join(' ');
  if (camera) rows.push({ key: 'camera', label: t('photosCamera'), value: camera });
  if (meta?.lens) rows.push({ key: 'lens', label: t('panelLens'), value: meta.lens });
  if (meta?.fNumber != null && Number.isFinite(meta.fNumber) && meta.fNumber > 0) {
    rows.push({ key: 'aperture', label: t('panelAperture'), value: `f/${Number(meta.fNumber.toFixed(1))}` });
  }
  const shutter = formatExposureTime(meta?.exposureTime);
  if (shutter) rows.push({ key: 'shutter', label: t('panelShutter'), value: shutter });
  if (meta?.iso != null && Number.isFinite(meta.iso) && meta.iso > 0) {
    rows.push({ key: 'iso', label: t('panelIso'), value: String(Math.round(meta.iso)) });
  }
  if (meta?.focalLength != null && Number.isFinite(meta.focalLength) && meta.focalLength > 0) {
    const mm = locale.value === 'ru' ? 'мм' : 'mm';
    const eq = meta.focalLength35mm && meta.focalLength35mm > 0
      ? ` (${Math.round(meta.focalLength35mm)} ${mm} ${locale.value === 'ru' ? 'экв.' : 'eq.'})`
      : '';
    rows.push({
      key: 'focalLength',
      label: t('panelFocalLength'),
      value: `${Number(meta.focalLength.toFixed(1))} ${mm}${eq}`,
    });
  }
  if (meta?.exposureBias != null && Number.isFinite(meta.exposureBias)) {
    const sign = meta.exposureBias > 0 ? '+' : '';
    rows.push({
      key: 'exposureBias',
      label: t('panelExposureBias'),
      value: `${sign}${Number(meta.exposureBias.toFixed(2))} EV`,
    });
  }
  if (meta?.flash != null && meta.flash !== '') {
    const flashVal = typeof meta.flash === 'boolean'
      ? (meta.flash ? (locale.value === 'ru' ? 'Да' : 'Yes') : (locale.value === 'ru' ? 'Нет' : 'No'))
      : String(meta.flash);
    rows.push({ key: 'flash', label: t('panelFlash'), value: flashVal });
  }
  if (meta?.whiteBalance) {
    rows.push({ key: 'whiteBalance', label: t('panelWhiteBalance'), value: meta.whiteBalance });
  }
  if (meta?.software) {
    rows.push({ key: 'software', label: t('panelSoftware'), value: meta.software });
  }
  if (meta?.artist) {
    rows.push({ key: 'artist', label: t('panelArtist'), value: meta.artist });
  }

  const lat = meta?.gpsLat ?? ext.gpsLat ?? null;
  const lon = meta?.gpsLon ?? ext.gpsLon ?? null;
  if (lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon)) {
    const coords = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    const alt = meta?.gpsAltitude != null && Number.isFinite(meta.gpsAltitude)
      ? ` · ${Math.round(meta.gpsAltitude)} ${locale.value === 'ru' ? 'м' : 'm'}`
      : '';
    rows.push({
      key: 'place',
      label: t('photosPlace'),
      value: `${coords}${alt}`,
      copyValue: `${lat.toFixed(6)}, ${lon.toFixed(6)}`,
      mapUrl: `https://www.openstreetmap.org/?mlat=${encodeURIComponent(String(lat))}&mlon=${encodeURIComponent(String(lon))}#map=15/${encodeURIComponent(String(lat))}/${encodeURIComponent(String(lon))}`,
    });
  }

  return rows;
});

const hasAnyMetaSection = computed(
  () => dateRows.value.length > 0 || fileRows.value.length > 0 || codecRows.value.length > 0 || exifRows.value.length > 0 || Boolean(exifSummary.value),
);

type StorageRow = { key: string; name: string; label: string; dot: 'ok' | 'part' | 'wait' | 'no' };

function replicaRow(r: PhotoReplica): StorageRow {
  switch (r.state) {
    case 'present':
    case 'verified':
      return { key: r.nodeId, name: r.name, label: t('photosStoreHave'), dot: 'ok' };
    case 'pending':
      return { key: r.nodeId, name: r.name, label: t('photosStoreLoading'), dot: 'wait' };
    case 'evicted':
    case 'evicting':
      return { key: r.nodeId, name: r.name, label: t('photosStoreOnDemand'), dot: 'no' };
    default:
      return { key: r.nodeId, name: r.name, label: t('photosStoreNone'), dot: 'no' };
  }
}

const storageRows = computed<StorageRow[]>(() => {
  const d = details.value;
  if (!d) return [];
  const rows = d.storage.replicas.map(replicaRow);
  if (d.storage.hubCopy === 'present') {
    rows.push({ key: 'cloud', name: t('photosStoreCloud'), label: t('photosStoreCloudCopy'), dot: 'part' });
  } else if (d.item.processed) {
    rows.push({ key: 'cloud', name: t('photosStoreCloud'), label: t('photosStoreCloudPreview'), dot: 'part' });
  } else {
    rows.push({ key: 'cloud', name: t('photosStoreCloud'), label: t('photosStoreNone'), dot: 'no' });
  }
  return rows;
});
</script>

<style scoped>
.pp {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-width: 100vw;
  height: 100%;
  overflow-y: auto;
  padding: 16px 18px 40px;
  background: var(--ui-glass-tint), var(--ui-glass-bg);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  border-left: 1px solid var(--ui-glass-border);
  color: var(--ui-text);
  font-size: 14px;
}

.pp button {
  font: inherit;
  color: inherit;
  cursor: pointer;
}

.pp button:focus-visible,
.pp a:focus-visible,
.pp textarea:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.pp-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.pp-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  word-break: break-all;
}

.pp-x {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--ui-text-muted);
}

.pp-x:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.pp-error {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
  color: var(--ui-text-secondary);
}

.pp-error p {
  margin: 0;
}

.pp-prev {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 4 / 3;
  margin-bottom: 10px;
  overflow: hidden;
  border-radius: 8px;
  background: var(--ui-surface-solid);
}

.pp-prev img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.pp-prev-ph {
  padding: 0 12px;
  color: var(--ui-text-muted);
  font-size: 13px;
  text-align: center;
}

.pp-acts {
  display: flex;
  gap: 6px;
  margin-bottom: 16px;
}

.pp-act {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 7px 4px;
  border: 0;
  border-radius: 8px;
  background: var(--ui-glass-btn-bg);
  font-size: 13px;
}

.pp-act:hover {
  background: var(--ui-glass-btn-hover);
}

.pp-act[aria-pressed='true'] {
  color: var(--ui-glass-accent-text);
}

.pp-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pp-group-acts {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--ui-border);
}

.pp-group-act {
  flex: none;
  justify-content: flex-start;
  padding: 8px 12px;
  gap: 9px;
}

.pp-group-danger {
  color: var(--ui-danger, #e5484d);
}

.pp-sec {
  padding: 12px 0;
  border-top: 1px solid var(--ui-border);
}

.pp-sec-h {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 0 0 8px;
  color: var(--ui-text-muted);
  font-size: 13px;
  font-weight: 400;
}

.pp-sec-h h4 {
  margin: 0;
  font-size: inherit;
  font-weight: inherit;
}

.pp-kv {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 4px 10px;
  margin: 0;
  font-size: 13px;
}

.pp-kv dt {
  color: var(--ui-text-muted);
}

.pp-kv dd {
  margin: 0;
  word-break: break-word;
}

.pp-dd-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}

.pp-meta-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-size: 10.5px;
  font-weight: 600;
  vertical-align: middle;
}

.pp-exif-summary {
  margin: 0 0 8px;
  padding: 5px 8px;
  border-radius: 8px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font-size: 12px;
  font-weight: 500;
}

.pp-copy-btn {
  margin-left: 6px;
  padding: 1px 6px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 6px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 11px;
}

.pp-copy-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.pp-map-link {
  margin-left: 6px;
  color: var(--ui-glass-accent-text);
  font-size: 12px;
  text-decoration: none;
}

.pp-map-link:hover {
  text-decoration: underline;
}

.pp-ml-group {
  margin-bottom: 6px;
}

.pp-ml-sublabel {
  margin-bottom: 4px;
  font-size: 11.5px;
  color: var(--ui-text-muted);
}

.pp-ml-tag-person {
  border-color: color-mix(in srgb, #53dfdd 45%, transparent);
  background: color-mix(in srgb, #53dfdd 14%, transparent);
  color: #8df5f3;
}

:root[data-theme='light'] .pp {
  background: var(--ui-surface-elevated);
  border-left-color: var(--ui-glass-border);
  color: var(--ui-text);
}

:root[data-theme='light'] .pp-sec {
  border-top-color: var(--ui-border);
}

:root[data-theme='light'] .pp-sec-h,
:root[data-theme='light'] .pp-kv dt,
:root[data-theme='light'] .pp-ml-sublabel {
  color: var(--ui-text-secondary);
}

:root[data-theme='light'] .pp-sec-h {
  font-weight: 600;
}

:root[data-theme='light'] .pp-exif-summary {
  background: color-mix(in srgb, var(--ui-text) 6%, transparent);
  color: var(--ui-text-secondary);
}

:root[data-theme='light'] .pp-act {
  background: color-mix(in srgb, var(--ui-text) 7%, transparent);
}

:root[data-theme='light'] .pp-act:not([aria-pressed='true']) {
  color: var(--ui-text);
}

:root[data-theme='light'] .pp-act:hover {
  background: color-mix(in srgb, var(--ui-text) 12%, transparent);
}

:root[data-theme='light'] .pp-meta-badge {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
}

:root[data-theme='light'] .pp-ml-tag-person {
  border-color: rgba(13, 148, 136, 0.42);
  background: rgba(13, 148, 136, 0.12);
  color: #0b5d60;
}

.pp-crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 6px;
}

.pp-sep,
.pp-muted {
  color: var(--ui-text-muted);
}

.pp-crumb-text {
  padding: 2px 0;
  color: var(--ui-text-secondary);
}

.pp-link {
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--ui-glass-accent-text);
  text-align: left;
}

.pp-link:hover {
  text-decoration: underline;
}

.pp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pp-chip-n { color: var(--ui-text-muted); font-size: inherit; font-weight: 400; }
.pp-chip {
  padding: 4px 10px;
  border: 0;
  border-radius: 999px;
  background: var(--ui-glass-accent-bg);
  color: var(--ui-text-secondary);
  font-size: 13px;
}

.pp-plus {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 50%;
  background: var(--ui-glass-btn-bg);
}

.pp-plus:hover {
  background: var(--ui-glass-btn-hover);
}

.pp-menu {
  margin-top: 8px;
  padding: 6px;
  border-radius: 10px;
  background: var(--ui-surface-solid);
  border: 1px solid var(--ui-glass-border);
}

.pp-menu button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: 7px;
  background: none;
  text-align: left;
}

.pp-menu button:hover {
  background: var(--ui-glass-btn-hover);
}

.pp-devs {
  margin: 0;
  padding: 0;
  list-style: none;
}

.pp-dev {
  display: grid;
  grid-template-columns: 18px 1fr auto;
  gap: 4px 8px;
  align-items: center;
  padding: 5px 0;
  font-size: 13px;
}

.pp-dev small {
  color: var(--ui-text-muted);
}

.pp-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1.5px solid transparent;
}

.pp-dot.ok {
  background: var(--ui-brand);
}

.pp-dot.part {
  background: #53dfdd;
}

.pp-dot.wait {
  background: #e0de71;
}

.pp-dot.no {
  border-color: var(--ui-text-muted);
}

.pp-desc {
  box-sizing: border-box;
  width: 100%;
  min-height: 54px;
  resize: vertical;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
}

.pp-ml-badges {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.pp-ml-model {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-glass-border);
  color: var(--ui-text-muted);
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  max-width: 170px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pp-ml-caption {
  margin: 0 0 8px;
  color: var(--ui-text);
  font-size: 13px;
  line-height: 1.45;
  white-space: pre-wrap;
}

.pp-ml-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.pp-ml-tag {
  padding: 3px 9px;
  border: 1px solid var(--ui-glass-accent-border);
  border-radius: 999px;
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-size: 12px;
  line-height: 1.3;
  transition: background 0.12s ease, border-color 0.12s ease;
}

.pp-ml-tag:hover {
  background: var(--ui-glass-btn-hover);
}

.pp-ml-ocr {
  margin-top: 6px;
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  font-size: 12px;
}

.pp-ml-ocr-summary {
  cursor: pointer;
  color: var(--ui-text-secondary);
  font-weight: 500;
}

.pp-ml-ocr-text {
  margin: 6px 0 0;
  padding: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font: inherit;
  color: var(--ui-text);
  max-height: 160px;
  overflow-y: auto;
}

.pp-ml-empty {
  margin: 0;
  font-size: 12.5px;
}

.pp-body {
  display: contents;
}

.pp-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1001;
  background: var(--ui-modal-scrim, rgba(6, 10, 8, 0.56));
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}

.pp-grabber {
  display: block;
  width: 40px;
  height: 4px;
  border-radius: 999px;
  background: var(--ui-modal-border, rgba(255, 255, 255, 0.28));
  opacity: 0.85;
  margin: 10px auto 6px;
  flex: none;
  position: relative;
  touch-action: none;
}

.pp-grabber::after {
  content: '';
  position: absolute;
  inset: -10px -48px;
}

.pp.pp--sheet {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1002;
  width: 100%;
  max-width: 100vw;
  height: auto;
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  border-left: 0;
  border-top: 1px solid var(--ui-glass-border);
  border-radius: 24px 24px 0 0;
  box-shadow: 0 -14px 40px rgba(0, 0, 0, 0.38);
  transform: translate3d(0, 0px, 0);
  overscroll-behavior: contain;
}

.pp.pp--sheet .pp-top {
  flex: none;
  padding: 4px 16px 12px 20px;
  margin-bottom: 0;
  border-bottom: 1px solid var(--ui-border);
  touch-action: none;
}

.pp.pp--sheet .pp-title {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
  word-break: normal;
  overflow-wrap: anywhere;
}

.pp.pp--sheet .pp-x {
  width: 44px;
  height: 44px;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  -webkit-tap-highlight-color: transparent;
}

.pp.pp--sheet .pp-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 14px 16px max(24px, env(safe-area-inset-bottom, 0px));
  font-size: 15px;
}

.pp.pp--sheet .pp-prev {
  margin-bottom: 0;
  border-radius: 16px;
}

.pp.pp--sheet .pp-acts {
  margin-bottom: 0;
  gap: 10px;
}

.pp.pp--sheet .pp-act {
  min-height: 44px;
  padding: 10px 14px;
  border-radius: 999px;
  font-size: 15px;
  font-weight: 500;
}

.pp.pp--sheet [data-panel-info] {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pp.pp--sheet .pp-sec {
  padding: 14px 16px;
  border-top: 0;
  border-radius: 18px;
  background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.05));
  border: 1px solid var(--ui-border);
}

.pp.pp--sheet .pp-sec-h {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ui-text-muted);
}

.pp.pp--sheet .pp-kv {
  grid-template-columns: minmax(92px, 36%) 1fr;
  gap: 10px 12px;
  font-size: 15px;
  line-height: 1.4;
}

.pp.pp--sheet .pp-kv dt {
  font-size: 13px;
  color: var(--ui-text-muted);
  align-self: baseline;
}

.pp.pp--sheet .pp-kv dd {
  font-size: 15px;
  color: var(--ui-text);
}

.pp.pp--sheet .pp-dd-mono {
  font-size: 13.5px;
}

.pp.pp--sheet .pp-exif-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 12px;
}

.pp.pp--sheet .pp-exif-badge {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 4px 12px;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-glass-border);
  color: var(--ui-text);
  font-size: 13.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.pp.pp--sheet .pp-crumbs {
  gap: 8px;
}

.pp.pp--sheet .pp-sep {
  display: none;
}

.pp.pp--sheet .pp-link,
.pp.pp--sheet .pp-crumb-text {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-border);
  font-size: 14px;
  text-decoration: none;
}

.pp.pp--sheet .pp-chips {
  gap: 8px;
}

.pp.pp--sheet .pp-chip {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 500;
}

.pp.pp--sheet .pp-plus {
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  border-radius: 999px;
}

.pp.pp--sheet .pp-ml-tag {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 14px;
}

.pp.pp--sheet .pp-ml-caption {
  font-size: 15px;
}

.pp.pp--sheet .pp-dev {
  padding: 8px 0;
  font-size: 15px;
}

.pp.pp--sheet .pp-desc {
  font-size: 16px;
  line-height: 1.45;
  min-height: 84px;
  padding: 12px 14px;
  border-radius: 14px;
}

.pp.pp--sheet .pp-menu button {
  min-height: 44px;
  padding: 10px 12px;
  font-size: 15px;
}

.pp.pp--sheet .pp-copy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 999px;
  font-size: 13px;
}

.pp.pp--sheet .pp-map-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--ui-glass-accent-bg);
  font-size: 13px;
  font-weight: 500;
}

:root[data-theme='light'] .pp.pp--sheet .pp-sec {
  background: color-mix(in srgb, var(--ui-text) 4%, transparent);
  border-color: var(--ui-border);
}

:root[data-theme='light'] .pp.pp--sheet .pp-exif-badge {
  background: color-mix(in srgb, var(--ui-text) 6%, transparent);
}

@media (prefers-reduced-motion: reduce) {
  .pp-ml-tag,
  .pp-copy-btn {
    transition: none;
  }
}
</style>
