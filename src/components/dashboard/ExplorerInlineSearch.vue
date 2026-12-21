<template>
  <div
    ref="wrapRef"
    class="s2-wrap"
    :class="{
      'in-gallery': inGallery,
      'is-open': isPopoverVisible,
      'is-focused': isFocused,
      'has-query': Boolean(modelValue),
      'has-filters': activeFilterCount > 0,
    }"
    data-s2-search
  >
    <div
      ref="boxRef"
      class="s2-box"
      :class="{ focused: isFocused || isPopoverVisible }"
      @click="onBoxClick"
    >
      <Search :size="16" class="s2-icon" aria-hidden="true" />

      <Transition name="s2-pill-pop">
        <span
          v-if="isScoped"
          class="s2-scope-pill"
          data-s2-scope-pill
          :title="scopePillTooltip"
        >
          <span>{{ displayScopeLabel }}</span>
          <button
            type="button"
            class="s2-scope-x"
            data-s2-scope-clear
            :aria-label="searchEverywhereLabel"
            :title="searchEverywhereLabel"
            @mousedown.prevent
            @click.stop="clearScope"
          >
            <X :size="11" aria-hidden="true" />
          </button>
        </span>
      </Transition>

      <input
        ref="inputRef"
        type="text"
        class="s2-input"
        data-s2-input
        :value="modelValue"
        :placeholder="resolvedPlaceholder"
        :aria-label="resolvedPlaceholder"
        :aria-expanded="isPopoverVisible"
        :aria-haspopup="inlineResultsMode ? 'dialog' : 'listbox'"
        @focus="onInputFocus"
        @blur="onInputBlur"
        @click.stop="onInputClick"
        @input="onInput"
        @keydown="onKeydown"
      />

      <LoaderCircle
        v-if="loading"
        :size="14"
        class="s2-spinner"
        aria-hidden="true"
      />

      <button
        v-if="modelValue"
        type="button"
        class="s2-scope-x s2-clear-btn"
        data-s2-clear
        :aria-label="clearSearchLabel"
        :title="clearSearchLabel"
        @mousedown.prevent
        @click.stop="clearQuery"
      >
        <X :size="12" aria-hidden="true" />
      </button>
      <span v-else class="s2-kbd" aria-hidden="true">Ctrl+K</span>

      <button
        v-if="showFilters"
        type="button"
        class="s2-filter-btn"
        :class="{ active: filterOpen || activeFilterCount > 0 }"
        data-testid="s2-filter-toggle"
        :aria-label="filterButtonAriaLabel"
        :title="filtersTitle"
        :aria-expanded="filterOpen"
        aria-haspopup="dialog"
        @mousedown.prevent
        @click.stop="toggleFilters"
      >
        <SlidersHorizontal :size="14" aria-hidden="true" />
        <span
          v-if="activeFilterCount > 0"
          class="s2-filter-badge"
          data-testid="s2-filter-count"
          aria-hidden="true"
        >{{ activeFilterCount }}</span>
      </button>
    </div>

    <Teleport to="body">
      <!-- Unified Filters Popover (#8.3 & #7, GalleryUploadFolderPicker matte glass aesthetic) -->
      <Transition name="s2-pop-fade">
        <div
          v-if="filterOpen"
          ref="popoverRef"
          class="s2-pop s2-filter-pop open"
          role="dialog"
          :aria-label="filtersTitle"
          data-s2-popover
          data-testid="s2-filter-popover"
          :style="popoverStyle"
          @mousedown.stop
        >
          <header class="s2-fpop-head">
            <h3 class="s2-fpop-title">{{ filtersTitle }}</h3>
            <div class="s2-fpop-head-actions">
              <button
                v-if="activeFilterCount > 0"
                type="button"
                class="s2-fpop-reset"
                data-testid="s2-filter-reset"
                @click="resetAllFilters"
              >
                {{ resetFiltersLabel }}
              </button>
              <button
                type="button"
                class="s2-fpop-close"
                :aria-label="closeLabel"
                :title="closeLabel"
                @click="closeFilters"
              >
                <X :size="15" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div class="s2-fpop-body">
            <!-- Scope Toggle (#8.3 & #8.4) -->
            <div v-if="canScopeCurrent" class="s2-fpop-section">
              <div class="s2-section-label">{{ scopeSectionLabel }}</div>
              <div class="s2-scope-toggle" role="group" :aria-label="scopeSectionLabel">
                <button
                  type="button"
                  class="s2-scope-opt"
                  :class="{ active: effectiveScopeMode === 'current' }"
                  :aria-pressed="effectiveScopeMode === 'current'"
                  data-s2-scope-option="current"
                  data-s2-scope-status
                  @click="setScopeMode('current')"
                >
                  <Folder :size="13" aria-hidden="true" />
                  <span>{{ displayScopeLabel }}</span>
                </button>
                <button
                  type="button"
                  class="s2-scope-opt"
                  :class="{ active: effectiveScopeMode === 'global' }"
                  :aria-pressed="effectiveScopeMode === 'global'"
                  data-s2-scope-option="global"
                  @click="setScopeMode('global')"
                >
                  <Globe2 :size="13" aria-hidden="true" />
                  <span>{{ globalScopeLabel }}</span>
                </button>
              </div>
            </div>

            <!-- Type Filters (#8.3) -->
            <div class="s2-fpop-section">
              <div class="s2-section-label">{{ typeSectionLabel }}</div>
              <div class="s2-chip-row" role="group" :aria-label="typeSectionLabel">
                <button
                  v-for="chip in resolvedTypeOptions"
                  :key="chip.id"
                  type="button"
                  class="s2-soft-btn"
                  :class="{ active: isTypeSelected(chip.id) }"
                  :aria-pressed="isTypeSelected(chip.id)"
                  :data-s2-type-chip="chip.id"
                  @click="toggleTypeOption(chip.id)"
                >
                  <ImageIcon v-if="chip.icon === 'photo' || chip.icon === 'media'" :size="12" aria-hidden="true" />
                  <Video v-else-if="chip.icon === 'video'" :size="12" aria-hidden="true" />
                  <FileText v-else-if="chip.icon === 'doc' || chip.icon === 'pdf'" :size="12" aria-hidden="true" />
                  <PenTool v-else-if="chip.icon === 'canvas'" :size="12" aria-hidden="true" />
                  <Kanban v-else-if="chip.icon === 'board'" :size="12" aria-hidden="true" />
                  <Code2 v-else-if="chip.icon === 'html'" :size="12" aria-hidden="true" />
                  <Folder v-else-if="chip.icon === 'folder'" :size="12" aria-hidden="true" />
                  <span>{{ chip.label }}</span>
                </button>
              </div>
            </div>

            <!-- Unified «Теги» section (#7 — ML + manual tags merged, NO '#') -->
            <div v-if="resolvedUnifiedTags.length" class="s2-fpop-section">
              <div class="s2-section-label" data-testid="s2-tags-heading">{{ unifiedTagsHeading }}</div>
              <div class="s2-chip-row" role="group" :aria-label="unifiedTagsHeading">
                <button
                  v-for="tag in resolvedUnifiedTags"
                  :key="tag"
                  type="button"
                  class="s2-soft-btn"
                  :class="{ active: isTagSelected(tag) }"
                  :aria-pressed="isTagSelected(tag)"
                  :data-s2-tag-chip="tag"
                  :data-s2-ml-chip="tag"
                  @click="onToggleTag(tag)"
                >
                  {{ tag }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>

      <!-- Legacy Results Dropdown (ONLY when inlineResultsMode === false AND user has typed a query) -->
      <Transition name="s2-pop-fade">
        <div
          v-if="!filterOpen && legacyResultsOpen"
          ref="popoverRef"
          class="s2-pop open"
          data-s2-popover
          :style="popoverStyle"
          @mousedown.stop
        >
          <div class="s2-pop-head">
            <span class="s2-pop-scope" data-s2-scope-status>{{ legacyScopeStatusText }}</span>
            <button
              v-if="canScopeCurrent && effectiveScopeMode === 'global'"
              type="button"
              class="s2-soft-btn s2-narrow-btn"
              data-s2-narrow-scope
              @click="narrowScope"
            >
              {{ narrowScopeText }}
            </button>
          </div>

          <div class="s2-section-label">
            <span>{{ resultsHeading }} ({{ totalResultsCount }})</span>
          </div>

          <div v-if="totalResultsCount > 0" class="s2-results" role="listbox">
            <button
              v-for="album in matchedAlbums"
              :key="`album:${album.id}`"
              type="button"
              class="s2-res-row"
              :data-s2-album="album.id"
              @click="onSelectAlbum(album)"
            >
              <span class="s2-res-thumb">
                <img v-if="album.coverUrl" :src="album.coverUrl" alt="" />
                <Images v-else :size="15" aria-hidden="true" />
              </span>
              <span class="s2-res-main">
                <span class="s2-res-title">{{ album.name }}</span>
                <span class="s2-res-sub">
                  {{ albumKindLabel }}<template v-if="album.count !== undefined"> · {{ album.count }}</template>
                </span>
              </span>
              <span class="s2-res-meta">{{ albumKindLabel }}</span>
            </button>

            <button
              v-for="folder in matchedFolders"
              :key="`folder:${folder.id}`"
              type="button"
              class="s2-res-row"
              :data-s2-folder="folder.id"
              @click="onSelectFolder(folder)"
            >
              <span class="s2-res-thumb">
                <Folder :size="15" aria-hidden="true" />
              </span>
              <span class="s2-res-main">
                <span class="s2-res-title">{{ folder.name }}</span>
                <span v-if="folder.path" class="s2-res-sub">{{ folder.path }}</span>
              </span>
              <span class="s2-res-meta">{{ folderKindLabel }}</span>
            </button>

            <button
              v-for="item in matchedItems"
              :key="`item:${item.id}`"
              type="button"
              class="s2-res-row"
              :data-s2-item="item.id"
              @click="onOpenItem(item)"
            >
              <span class="s2-res-thumb">
                <img v-if="item.thumbUrl" :src="item.thumbUrl" alt="" />
                <Video v-else-if="isVideoItem(item)" :size="15" aria-hidden="true" />
                <ImageIcon v-else-if="item.type === 'media'" :size="15" aria-hidden="true" />
                <FileText v-else-if="isPdfItem(item)" :size="15" aria-hidden="true" />
                <ResourceIcon v-else-if="resourceKind(item)" :kind="resourceKind(item)" :size="15" />
                <FileIcon v-else :size="15" aria-hidden="true" />
              </span>
              <span class="s2-res-main">
                <span class="s2-res-title" :title="item.title">{{ displaySearchItemTitle(item) }}</span>
                <span v-if="item.folderName || item.tags?.length" class="s2-res-sub">
                  {{ item.folderName || '' }}<template v-if="item.folderName && item.tags?.length"> · </template><template v-if="item.tags?.length">{{ item.tags.slice(0, 3).map(stripTagHash).join(', ') }}</template>
                </span>
              </span>
              <span class="s2-res-meta">{{ itemTypeLabel(item) }}</span>
            </button>
          </div>

          <div v-else class="s2-empty" data-s2-empty>
            {{ emptyResultsText }}
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script lang="ts">
export type InlineSearchTypeFilter =
  | 'all'
  | 'folder'
  | 'doc'
  | 'pdf'
  | 'media'
  | 'photo'
  | 'video'
  | 'canvas'
  | 'board'
  | 'html';

export type InlineSearchScopeMode = 'current' | 'global';

export interface InlineSearchTypeOption {
  id: string;
  label: string;
  icon?: string;
}

export interface InlineSearchFolder {
  id: string;
  name: string;
  path?: string;
}

export interface InlineSearchAlbum {
  id: string;
  name: string;
  count?: number;
  coverUrl?: string | null;
}

export interface InlineSearchItem {
  id: string;
  title: string;
  type: 'canvas' | 'document' | 'html' | 'pdf' | 'media' | 'other';
  folderId?: string | null;
  folderName?: string | null;
  thumbUrl?: string | null;
  tags?: string[];
  mimeType?: string | null;
  fileId?: string | null;
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import {
  Code2,
  File as FileIcon,
  FileText,
  Folder,
  Globe2,
  Image as ImageIcon,
  Images,
  Kanban,
  LoaderCircle,
  PenTool,
  Search,
  SlidersHorizontal,
  Video,
  X,
} from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import { displayFileName, isMarkdownFile } from '../../dashboard/thumb-kinds';
import ResourceIcon from '../ResourceIcon.vue';
import { formatScopeDisplayLabel, stripTagHash } from './ActiveFiltersStrip.vue';

const FALLBACK_TAGS_RU = [
  'закат',
  'природа',
  'архитектура',
  'люди',
  'документы',
  'еда',
  'животные',
  'скриншот',
] as const;

const FALLBACK_TAGS_EN = [
  'sunset',
  'nature',
  'architecture',
  'people',
  'documents',
  'food',
  'animals',
  'screenshot',
] as const;

const props = withDefaults(defineProps<{
  modelValue: string;
  /** Default true: never renders a floating search results dropdown over the page; parent renders inline tiles/table once modelValue.trim() is non-empty. */
  inlineResultsMode?: boolean;
  scopeMode?: InlineSearchScopeMode;
  scopeLabel?: string | null;
  typeFilter?: InlineSearchTypeFilter;
  /** Optional multi-select type filter array (overrides single typeFilter when provided). */
  selectedTypes?: readonly string[];
  /** Optional custom list of type filter options shown inside the unified Filters popover. */
  typeOptions?: readonly InlineSearchTypeOption[];
  /** Manual tags (merged with mlTags into a single unified «Теги» list without '#'). */
  tags?: readonly string[];
  /** Semantic/ML tags (merged with tags into a single unified «Теги» list without '#'). */
  mlTags?: readonly string[];
  /** Active selected tags (without '#'). */
  selectedTags?: readonly string[];
  /** Show unified Filters toggle button inside the search bar. */
  showFilters?: boolean;
  /** Additional external active filter count (e.g. date, favorites) included in the Filters badge. */
  extraFilterCount?: number;
  inGallery?: boolean;
  folders?: InlineSearchFolder[];
  albums?: InlineSearchAlbum[];
  items?: InlineSearchItem[];
  placeholder?: string;
  loading?: boolean;
}>(), {
  inlineResultsMode: true,
  scopeMode: undefined,
  scopeLabel: null,
  typeFilter: undefined,
  selectedTypes: undefined,
  typeOptions: undefined,
  tags: () => [],
  mlTags: () => [],
  selectedTags: undefined,
  showFilters: true,
  extraFilterCount: 0,
  inGallery: false,
  folders: () => [],
  albums: () => [],
  items: () => [],
  placeholder: '',
  loading: false,
});

const emit = defineEmits<{
  'update:modelValue': [value: string];
  'update:scopeMode': [mode: InlineSearchScopeMode];
  'update:typeFilter': [filter: InlineSearchTypeFilter];
  'update:selectedTypes': [types: string[]];
  'update:selectedTags': [tags: string[]];
  'toggle-tag': [tag: string];
  'reset-filters': [];
  'select-folder': [folderId: string];
  'select-album': [albumId: string];
  'open-item': [item: InlineSearchItem];
  'select-tag': [tag: string];
  submit: [query: string];
}>();

const { locale, t } = useI18n();

const wrapRef = ref<HTMLElement | null>(null);
const boxRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);
const popoverRef = ref<HTMLElement | null>(null);

const isFocused = ref(false);
const filterOpen = ref(false);
const resultsPopupActive = ref(false);
const popoverPos = ref<{ top: string; left: string; width?: string }>({ top: '56px', left: '12px' });

const localScopeMode = ref<InlineSearchScopeMode>(props.scopeMode ?? 'current');
watch(() => props.scopeMode, (val) => {
  if (val !== undefined) localScopeMode.value = val;
});
const effectiveScopeMode = computed<InlineSearchScopeMode>(() => props.scopeMode ?? localScopeMode.value);

const localTypeFilter = ref<InlineSearchTypeFilter>(props.typeFilter ?? 'all');
watch(() => props.typeFilter, (val) => {
  if (val !== undefined) localTypeFilter.value = val;
});
const effectiveTypeFilter = computed<InlineSearchTypeFilter>(() => props.typeFilter ?? localTypeFilter.value);

const localSelectedTypes = ref<string[]>(props.selectedTypes ? [...props.selectedTypes] : []);
watch(() => props.selectedTypes, (val) => {
  if (val !== undefined) localSelectedTypes.value = [...val];
});
const usesMultiType = computed(() => props.selectedTypes !== undefined);
const effectiveSelectedTypes = computed<readonly string[]>(() => (
  props.selectedTypes !== undefined ? props.selectedTypes : localSelectedTypes.value
));

const localSelectedTags = ref<string[]>(props.selectedTags ? props.selectedTags.map(stripTagHash).filter(Boolean) : []);
watch(() => props.selectedTags, (val) => {
  if (val !== undefined) localSelectedTags.value = val.map(stripTagHash).filter(Boolean);
});
const effectiveSelectedTags = computed<string[]>(() => (
  props.selectedTags !== undefined
    ? props.selectedTags.map(stripTagHash).filter(Boolean)
    : localSelectedTags.value
));

const displayScopeLabel = computed(() => formatScopeDisplayLabel(props.scopeLabel));
const canScopeCurrent = computed(() => Boolean(displayScopeLabel.value));
const isScoped = computed(() => canScopeCurrent.value && effectiveScopeMode.value === 'current');

const isRu = computed(() => locale.value === 'ru');
const searchEverywhereLabel = computed(() => (isRu.value ? 'Искать везде' : 'Search everywhere'));
const scopePillTooltip = computed(() => (
  isRu.value
    ? `Поиск в «${displayScopeLabel.value}». Нажмите × или Backspace для глобального поиска`
    : `Searching in "${displayScopeLabel.value}". Click × or press Backspace to search everywhere`
));
const clearSearchLabel = computed(() => (isRu.value ? 'Сбросить поиск' : 'Clear search'));
const filtersTitle = computed(() => t('filters'));
const resetFiltersLabel = computed(() => (isRu.value ? 'Сбросить всё' : 'Reset all'));
const closeLabel = computed(() => (isRu.value ? 'Закрыть' : 'Close'));
const scopeSectionLabel = computed(() => (isRu.value ? 'Область поиска' : 'Search scope'));
const globalScopeLabel = computed(() => (isRu.value ? 'Весь Q Space' : 'All Q Space'));
const typeSectionLabel = computed(() => (isRu.value ? 'Тип' : 'Type'));
const unifiedTagsHeading = computed(() => (isRu.value ? 'Теги' : 'Tags'));
const resultsHeading = computed(() => (isRu.value ? 'Найдено' : 'Results'));
const albumKindLabel = computed(() => t('photosKeyAlbum'));
const folderKindLabel = computed(() => t('group'));

const resolvedPlaceholder = computed(() => {
  if (isScoped.value) {
    return props.placeholder || (isRu.value ? 'Поиск…' : 'Search…');
  }
  return isRu.value ? 'Поиск по всему Q Space…' : 'Search across Q Space…';
});

const legacyScopeStatusText = computed(() => (
  isScoped.value ? displayScopeLabel.value : globalScopeLabel.value
));

const narrowScopeText = computed(() => (
  isRu.value
    ? `Только ${displayScopeLabel.value}`
    : `Only ${displayScopeLabel.value}`
));

const resolvedTypeOptions = computed<InlineSearchTypeOption[]>(() => {
  if (props.typeOptions && props.typeOptions.length > 0) {
    return [...props.typeOptions];
  }
  const ru = isRu.value;
  if (props.inGallery) {
    return [
      { id: 'photo', label: ru ? 'Фото' : 'Photos', icon: 'photo' },
      { id: 'video', label: ru ? 'Видео' : 'Videos', icon: 'video' },
    ];
  }
  return [
    { id: 'photo', label: ru ? 'Фото' : 'Photos', icon: 'photo' },
    { id: 'video', label: ru ? 'Видео' : 'Videos', icon: 'video' },
    { id: 'doc', label: ru ? 'Документы' : 'Documents', icon: 'doc' },
    { id: 'canvas', label: ru ? 'Канвасы' : 'Canvases', icon: 'canvas' },
    { id: 'board', label: ru ? 'Доски' : 'Boards', icon: 'board' },
    { id: 'pdf', label: 'PDF', icon: 'pdf' },
    { id: 'folder', label: ru ? 'Папки' : 'Folders', icon: 'folder' },
  ];
});

const resolvedUnifiedTags = computed<string[]>(() => {
  const combined = [...props.tags, ...props.mlTags];
  const source = combined.length > 0
    ? combined
    : (isRu.value ? [...FALLBACK_TAGS_RU] : [...FALLBACK_TAGS_EN]);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of source) {
    const clean = stripTagHash(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 24) break;
  }
  return out;
});

const activeTypeCount = computed(() => {
  if (usesMultiType.value) {
    return effectiveSelectedTypes.value.filter((tId) => tId && tId !== 'all').length;
  }
  return effectiveTypeFilter.value !== 'all' ? 1 : 0;
});

const activeFilterCount = computed(() => (
  activeTypeCount.value
  + effectiveSelectedTags.value.length
  + Math.max(0, props.extraFilterCount ?? 0)
));

const filterButtonAriaLabel = computed(() => (
  activeFilterCount.value > 0
    ? `${filtersTitle.value}: ${activeFilterCount.value}`
    : filtersTitle.value
));

const normalizedQuery = computed(() => props.modelValue.trim().toLowerCase());

// Legacy floating results popover ONLY when inlineResultsMode === false AND user has typed non-empty query (#8.1 & #8.2)
const legacyResultsOpen = computed(() => (
  !props.inlineResultsMode && resultsPopupActive.value && normalizedQuery.value.length > 0
));

const isPopoverVisible = computed(() => filterOpen.value || legacyResultsOpen.value);

function isTypeSelected(typeId: string): boolean {
  if (usesMultiType.value) {
    return effectiveSelectedTypes.value.includes(typeId);
  }
  return effectiveTypeFilter.value === typeId;
}

function toggleTypeOption(typeId: string) {
  if (usesMultiType.value) {
    const current = effectiveSelectedTypes.value;
    const next = current.includes(typeId)
      ? current.filter((v) => v !== typeId)
      : [...current, typeId];
    localSelectedTypes.value = next;
    emit('update:selectedTypes', next);
    const singleFallback: InlineSearchTypeFilter = next.length === 1
      ? (next[0] as InlineSearchTypeFilter)
      : 'all';
    localTypeFilter.value = singleFallback;
    emit('update:typeFilter', singleFallback);
    return;
  }
  const next: InlineSearchTypeFilter = effectiveTypeFilter.value === typeId
    ? 'all'
    : (typeId as InlineSearchTypeFilter);
  localTypeFilter.value = next;
  emit('update:typeFilter', next);
}

function isTagSelected(tag: string): boolean {
  const target = stripTagHash(tag).toLowerCase();
  return effectiveSelectedTags.value.some((tItem) => tItem.toLowerCase() === target);
}

function onToggleTag(rawTag: string) {
  const tag = stripTagHash(rawTag);
  if (!tag) return;
  const exists = isTagSelected(tag);
  const next = exists
    ? effectiveSelectedTags.value.filter((tItem) => tItem.toLowerCase() !== tag.toLowerCase())
    : [...effectiveSelectedTags.value, tag];
  localSelectedTags.value = next;
  emit('toggle-tag', tag);
  emit('update:selectedTags', next);
  if (!exists) {
    emit('select-tag', tag);
  }
}

function resetAllFilters() {
  localTypeFilter.value = 'all';
  localSelectedTypes.value = [];
  localSelectedTags.value = [];
  emit('update:typeFilter', 'all');
  emit('update:selectedTypes', []);
  emit('update:selectedTags', []);
  emit('reset-filters');
}

function isPdfItem(item: InlineSearchItem): boolean {
  return item.type === 'pdf'
    || item.mimeType === 'application/pdf'
    || item.title.toLowerCase().endsWith('.pdf');
}

function isVideoItem(item: InlineSearchItem): boolean {
  return Boolean(item.mimeType?.startsWith('video/'));
}

function isImageItem(item: InlineSearchItem): boolean {
  return Boolean(item.mimeType?.startsWith('image/'))
    || (item.type === 'media' && !isVideoItem(item));
}

function isMediaItem(item: InlineSearchItem): boolean {
  return item.type === 'media'
    || Boolean(
      item.mimeType?.startsWith('image/')
      || item.mimeType?.startsWith('video/')
      || item.mimeType?.startsWith('audio/'),
    );
}

function isDocItem(item: InlineSearchItem): boolean {
  if (isPdfItem(item) || isMediaItem(item)) return false;
  if (item.type === 'canvas' || item.type === 'document' || item.type === 'html') return true;
  return /\.(md|txt|html?|docx?|rtf|odt)$/i.test(item.title);
}

function resourceKind(item: InlineSearchItem): 'canvas' | 'text-document' | 'html-document' | null {
  if (item.type === 'canvas') return 'canvas';
  if (item.type === 'document') return 'text-document';
  if (item.type === 'html') return 'html-document';
  return null;
}

function itemTypeLabel(item: InlineSearchItem): string {
  if (item.type === 'canvas') return t('canvas');
  if (item.type === 'document') return t('document');
  if (item.type === 'html') return 'HTML';
  if (isPdfItem(item)) return 'PDF';
  if (isMediaItem(item)) return t('explorerSearchMedia');
  return t('addFile');
}

function displaySearchItemTitle(item: InlineSearchItem): string {
  const isFileEntry = item.id.startsWith('drive-file:') || item.id.startsWith('yandex:') || Boolean(item.fileId);
  if (isFileEntry && isMarkdownFile({ name: item.title, mime: item.mimeType })) {
    return displayFileName(item.title);
  }
  return item.title;
}

const matchedAlbums = computed(() => {
  const q = normalizedQuery.value;
  if (!q || effectiveTypeFilter.value !== 'all') return [];
  return props.albums
    .filter((album) => album.name.toLowerCase().includes(q))
    .slice(0, 4);
});

const matchedFolders = computed(() => {
  const q = normalizedQuery.value;
  if (!q) return [];
  const tf = effectiveTypeFilter.value;
  if (tf !== 'all' && tf !== 'folder') return [];
  return props.folders
    .filter((folder) => (
      folder.name.toLowerCase().includes(q)
      || (folder.path ? folder.path.toLowerCase().includes(q) : false)
    ))
    .slice(0, 5);
});

const matchedItems = computed(() => {
  const q = normalizedQuery.value;
  if (!q) return [];
  const tf = effectiveTypeFilter.value;
  if (tf === 'folder') return [];
  return props.items
    .filter((item) => {
      if (tf === 'doc' && !isDocItem(item)) return false;
      if (tf === 'pdf' && !isPdfItem(item)) return false;
      if (tf === 'media' && !isMediaItem(item)) return false;
      if (tf === 'photo' && !isImageItem(item)) return false;
      if (tf === 'video' && !isVideoItem(item)) return false;
      if (tf === 'canvas' && item.type !== 'canvas') return false;
      if (tf === 'html' && item.type !== 'html') return false;
      return item.title.toLowerCase().includes(q)
        || (item.folderName ? item.folderName.toLowerCase().includes(q) : false)
        || (item.tags ? item.tags.some((tg) => stripTagHash(tg).toLowerCase().includes(q)) : false);
    })
    .slice(0, 7);
});

const totalResultsCount = computed(() => (
  matchedAlbums.value.length + matchedFolders.value.length + matchedItems.value.length
));

const emptyResultsText = computed(() => {
  const base = t('explorerSearchEmpty');
  if (!isScoped.value) return base;
  return isRu.value
    ? `${base} — нажмите × у пилюли, чтобы искать везде`
    : `${base} — click × on the pill to search everywhere`;
});

const popoverStyle = computed(() => ({
  top: popoverPos.value.top,
  left: popoverPos.value.left,
  ...(popoverPos.value.width ? { width: popoverPos.value.width } : {}),
}));

function updatePopoverPosition() {
  const box = boxRef.value;
  if (!box) return;
  const r = box.getBoundingClientRect();
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const boxW = Math.round(r.width);
  const desired = filterOpen.value ? Math.max(360, Math.min(440, boxW)) : Math.max(460, boxW);
  const width = Math.min(desired, Math.max(260, vw - 24));
  let left = filterOpen.value ? r.right - width : (props.inGallery ? r.right - width : r.left);
  left = Math.max(12, Math.min(left, vw - width - 12));
  const top = Math.min(r.bottom + 8, Math.max(12, vh - 160));
  popoverPos.value = {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
    width: `${width}px`,
  };
}

const POPOVER_TRACK_MS = 320;
let boxResizeObserver: ResizeObserver | null = null;
let trackRafId = 0;
let trackDeadline = 0;

function stopPopoverTracking() {
  if (trackRafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(trackRafId);
  }
  trackRafId = 0;
  trackDeadline = 0;
}

function startPopoverTracking(durationMs = POPOVER_TRACK_MS) {
  updatePopoverPosition();
  if (typeof requestAnimationFrame !== 'function') return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  trackDeadline = Math.max(trackDeadline, now + durationMs);
  if (trackRafId) return;
  const step = () => {
    trackRafId = 0;
    if (!boxRef.value) {
      trackDeadline = 0;
      return;
    }
    updatePopoverPosition();
    const cur = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (cur < trackDeadline) {
      trackRafId = requestAnimationFrame(step);
    } else {
      trackDeadline = 0;
    }
  };
  trackRafId = requestAnimationFrame(step);
}

function openFilters() {
  filterOpen.value = true;
  resultsPopupActive.value = false;
  void nextTick(() => {
    updatePopoverPosition();
    startPopoverTracking(POPOVER_TRACK_MS);
  });
}

function closeFilters() {
  filterOpen.value = false;
}

function toggleFilters() {
  if (filterOpen.value) closeFilters();
  else openFilters();
}

function close() {
  filterOpen.value = false;
  resultsPopupActive.value = false;
}

async function focus() {
  await nextTick();
  inputRef.value?.focus();
  if (!props.inlineResultsMode && normalizedQuery.value.length > 0) {
    resultsPopupActive.value = true;
    updatePopoverPosition();
  }
}

function setScopeMode(next: InlineSearchScopeMode) {
  localScopeMode.value = next;
  emit('update:scopeMode', next);
}

function clearScope() {
  setScopeMode('global');
  void nextTick(() => {
    inputRef.value?.focus();
    if (isPopoverVisible.value) updatePopoverPosition();
  });
}

function narrowScope() {
  setScopeMode('current');
  void nextTick(() => {
    inputRef.value?.focus();
    if (isPopoverVisible.value) updatePopoverPosition();
  });
}

function clearQuery() {
  emit('update:modelValue', '');
  resultsPopupActive.value = false;
  void nextTick(() => {
    inputRef.value?.focus();
    if (isPopoverVisible.value) updatePopoverPosition();
  });
}

function onBoxClick() {
  inputRef.value?.focus();
}

let suppressFocusReopen = false;

function onInputFocus(event?: FocusEvent) {
  if (suppressFocusReopen) return;
  const from = event?.relatedTarget as HTMLElement | null | undefined;
  if (from?.closest?.('[role="dialog"], .modal-backdrop, .ui-modal-backdrop')) return;
  isFocused.value = true;
  if (!props.inlineResultsMode && normalizedQuery.value.length > 0) {
    resultsPopupActive.value = true;
    void nextTick(() => updatePopoverPosition());
  }
}

function onInputBlur() {
  isFocused.value = false;
}

function onInputClick() {
  isFocused.value = true;
  if (!props.inlineResultsMode && normalizedQuery.value.length > 0) {
    resultsPopupActive.value = true;
    void nextTick(() => updatePopoverPosition());
  }
}

function onInput(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  emit('update:modelValue', value);
  if (!props.inlineResultsMode) {
    resultsPopupActive.value = value.trim().length > 0;
    if (resultsPopupActive.value) {
      void nextTick(() => updatePopoverPosition());
    }
  }
}

function handleEscape(): boolean {
  if (filterOpen.value) {
    closeFilters();
    return true;
  }
  if (legacyResultsOpen.value) {
    resultsPopupActive.value = false;
    return true;
  }
  if (Boolean(props.modelValue) || activeFilterCount.value > 0) {
    suppressFocusReopen = true;
    close();
    if (props.modelValue) emit('update:modelValue', '');
    if (activeFilterCount.value > 0) resetAllFilters();
    inputRef.value?.blur();
    queueMicrotask(() => {
      suppressFocusReopen = false;
    });
    return true;
  }
  if (typeof document !== 'undefined' && document.activeElement === inputRef.value) {
    close();
    inputRef.value?.blur();
    return true;
  }
  return false;
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Backspace' && !props.modelValue && isScoped.value) {
    event.preventDefault();
    clearScope();
    return;
  }
  if (event.key === 'Escape') {
    if (handleEscape()) {
      event.preventDefault();
      event.stopPropagation();
    }
    return;
  }
  if (event.key === 'Enter') {
    emit('submit', props.modelValue);
    return;
  }
  if (!event.ctrlKey && !event.metaKey) {
    event.stopPropagation();
  }
}

function onSelectAlbum(album: InlineSearchAlbum) {
  emit('select-album', album.id);
  close();
}

function onSelectFolder(folder: InlineSearchFolder) {
  emit('select-folder', folder.id);
  close();
}

function onOpenItem(item: InlineSearchItem) {
  emit('open-item', item);
  close();
}

function onOutsidePointer(event: Event) {
  if (!isPopoverVisible.value) return;
  const target = event.target as Node | null;
  if (!target) return;
  if (wrapRef.value?.contains(target) || popoverRef.value?.contains(target)) return;
  close();
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && filterOpen.value) {
    event.preventDefault();
    event.stopPropagation();
    closeFilters();
  }
}

function onViewportChange() {
  if (!isPopoverVisible.value) return;
  updatePopoverPosition();
}

function onWrapTransitionEnd() {
  if (!isPopoverVisible.value) return;
  updatePopoverPosition();
}

let listenersAttached = false;
function attachListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  document.addEventListener('pointerdown', onOutsidePointer, true);
  document.addEventListener('mousedown', onOutsidePointer, true);
  document.addEventListener('keydown', onDocumentKeydown, true);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
  wrapRef.value?.addEventListener('transitionend', onWrapTransitionEnd);
  if (typeof ResizeObserver !== 'undefined' && boxRef.value) {
    boxResizeObserver?.disconnect();
    boxResizeObserver = new ResizeObserver(() => {
      if (isPopoverVisible.value) updatePopoverPosition();
    });
    boxResizeObserver.observe(boxRef.value);
  }
}

function detachListeners() {
  if (!listenersAttached) return;
  listenersAttached = false;
  document.removeEventListener('pointerdown', onOutsidePointer, true);
  document.removeEventListener('mousedown', onOutsidePointer, true);
  document.removeEventListener('keydown', onDocumentKeydown, true);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
  wrapRef.value?.removeEventListener('transitionend', onWrapTransitionEnd);
  boxResizeObserver?.disconnect();
  boxResizeObserver = null;
}

watch(isPopoverVisible, (open) => {
  if (open) attachListeners();
  else detachListeners();
});

onBeforeUnmount(() => {
  stopPopoverTracking();
  detachListeners();
});

defineExpose({
  focus,
  close,
  openFilters,
  closeFilters,
  toggleFilters,
  isFilterOpen: () => filterOpen.value,
  isPopoverOpen: () => isPopoverVisible.value,
  handleEscape,
});
</script>

<style>
.s2-wrap {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  max-width: 480px;
  transition: max-width 0.26s cubic-bezier(0.16, 1, 0.3, 1);
}

.s2-wrap.is-open,
.s2-wrap.is-focused,
.s2-wrap:focus-within,
.s2-wrap.has-query {
  max-width: 720px;
}

.s2-wrap.in-gallery {
  flex: 0 1 300px;
  min-width: 196px;
  max-width: 340px;
  transition:
    flex-basis 0.26s cubic-bezier(0.16, 1, 0.3, 1),
    max-width 0.26s cubic-bezier(0.16, 1, 0.3, 1),
    width 0.26s cubic-bezier(0.16, 1, 0.3, 1);
}

.s2-wrap.in-gallery.is-open,
.s2-wrap.in-gallery.is-focused,
.s2-wrap.in-gallery:focus-within,
.s2-wrap.in-gallery.has-query {
  flex: 1 1 520px;
  max-width: min(600px, 100%);
}

.s2-box {
  height: 36px;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 6px 0 11px;
  border-radius: 11px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  box-shadow: var(--ui-glass-inset-highlight);
  color: var(--ui-text);
  cursor: text;
  transition:
    border-color 0.18s ease,
    background 0.18s ease,
    box-shadow 0.18s ease;
}

.s2-box:hover {
  border-color: var(--ui-glass-accent-border);
}

.s2-box.focused {
  border-color: var(--ui-glass-accent-border);
  background: var(--explorer-glass-bg-deep, var(--ui-surface-elevated, var(--ui-glass-bg)));
  box-shadow: var(--ui-glass-accent-shadow);
}

.s2-icon {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--ui-text-muted, var(--explorer-muted));
  pointer-events: none;
}

.s2-box.focused .s2-icon {
  color: var(--ui-glass-accent-text);
}

.s2-scope-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 23px;
  padding: 0 6px 0 8px;
  border-radius: 7px;
  background: var(--ui-glass-accent-bg);
  border: 1px solid var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  max-width: 170px;
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
}

.s2-pill-pop-enter-active,
.s2-pill-pop-leave-active {
  transition: opacity 0.15s cubic-bezier(0.16, 1, 0.3, 1), transform 0.15s cubic-bezier(0.16, 1, 0.3, 1);
}

.s2-pill-pop-enter-from,
.s2-pill-pop-leave-to {
  opacity: 0;
  transform: scale(0.92);
}

.s2-scope-pill > span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.s2-scope-x {
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  display: inline-grid;
  place-items: center;
  color: var(--ui-glass-accent-text);
  flex: none;
  cursor: pointer;
}

.s2-scope-x:hover {
  background: var(--ui-glass-btn-hover);
}

.s2-clear-btn {
  color: var(--ui-text-muted, var(--explorer-muted));
}

.s2-clear-btn:hover {
  color: var(--ui-text);
}

.s2-input {
  flex: 1;
  width: 100%;
  min-width: 0;
  background: none;
  border: 0;
  outline: none;
  font: inherit;
  font-size: 13.5px;
  color: var(--ui-text);
  line-height: 1.2;
}

.s2-input::placeholder {
  color: var(--ui-text-muted, var(--explorer-muted));
}

.s2-spinner {
  flex: none;
  color: var(--ui-glass-accent-text);
  animation: s2-spin 0.8s linear infinite;
}

@keyframes s2-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.s2-kbd {
  font-size: 10.5px;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-glass-border);
  color: var(--ui-text-muted, var(--explorer-muted));
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  flex: none;
  pointer-events: none;
}

/* Integrated Filters toggle button inside .s2-box (#8.3) */
.s2-filter-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  min-width: 26px;
  padding: 0 7px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-text-secondary, var(--explorer-muted));
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  flex: none;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.s2-filter-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.s2-filter-btn.active {
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  box-shadow: var(--ui-glass-accent-shadow);
  color: var(--ui-glass-accent-text);
}

.s2-filter-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 1px;
}

.s2-filter-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--ui-brand);
  color: var(--ui-brand-on);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

/* Popover base & GalleryUploadFolderPicker matte glass aesthetic */
.s2-pop {
  position: fixed;
  z-index: var(--z-popover, 600);
  width: min(440px, calc(100vw - 24px));
  max-height: min(76vh, 480px);
  overflow-y: auto;
  border-radius: 16px;
  background: var(--ui-glass-tint), var(--ui-surface-solid);
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-shadow);
  backdrop-filter: blur(18px) saturate(1.2);
  -webkit-backdrop-filter: blur(18px) saturate(1.2);
  color: var(--ui-text);
  transform-origin: top right;
}

.s2-pop:not(.s2-filter-pop) {
  padding: 10px;
  transform-origin: top center;
}

.s2-fpop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 10px 16px;
  border-bottom: 1px solid var(--ui-border);
}

.s2-fpop-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ui-text);
}

.s2-fpop-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.s2-fpop-reset {
  height: 26px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}

.s2-fpop-reset:hover {
  background: var(--ui-glass-btn-hover);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-text);
}

.s2-fpop-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
}

.s2-fpop-close:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.s2-fpop-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 16px 16px;
}

.s2-fpop-section {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.s2-scope-toggle {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
}

.s2-scope-opt {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  min-width: 0;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.s2-scope-opt > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.s2-scope-opt:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.s2-scope-opt.active {
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  box-shadow: var(--ui-glass-accent-shadow);
  color: var(--ui-glass-accent-text);
}

.s2-pop-fade-enter-active {
  transition:
    opacity 0.16s cubic-bezier(0.16, 1, 0.3, 1),
    transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}

.s2-pop-fade-leave-active {
  transition: opacity 0.11s ease-in, transform 0.11s ease-in;
}

.s2-pop-fade-enter-from,
.s2-pop-fade-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.985);
}

.s2-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 7px;
}

.s2-pop-scope {
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-text-secondary);
}

.s2-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.s2-soft-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.s2-soft-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.s2-soft-btn.active {
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  box-shadow: var(--ui-glass-accent-shadow);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}

.s2-soft-btn:focus-visible,
.s2-scope-opt:focus-visible,
.s2-fpop-reset:focus-visible,
.s2-fpop-close:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.s2-narrow-btn {
  height: 24px;
  font-size: 11px;
}

.s2-section-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-text-secondary, var(--ui-text-muted));
}

.s2-results {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 4px;
}

.s2-res-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  text-align: left;
  font: inherit;
  color: var(--ui-text);
  cursor: pointer;
  transition: background 0.1s ease, border-color 0.1s ease;
}

.s2-res-row:hover {
  background: var(--ui-glass-btn-hover);
  border-color: var(--ui-glass-accent-border);
}

.s2-res-thumb {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  flex: none;
  display: grid;
  place-items: center;
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-glass-border);
  color: var(--ui-text-secondary);
  overflow: hidden;
}

.s2-res-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.s2-res-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.s2-res-title {
  font-size: 12.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.s2-res-sub {
  font-size: 11px;
  color: var(--ui-text-muted, var(--explorer-muted));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.s2-res-meta {
  font-size: 11px;
  color: var(--ui-text-muted, var(--explorer-muted));
  flex: none;
}

.s2-empty {
  padding: 14px 8px;
  text-align: center;
  color: var(--ui-text-muted, var(--explorer-muted));
  font-size: 12px;
}

@media (max-width: 960px) {
  .s2-kbd {
    display: none;
  }
}

@media (max-width: 768px) {
  .s2-wrap {
    flex: 1 1 0;
  }

  .s2-box {
    height: 32px;
    padding: 0 4px 0 9px;
    gap: 5px;
    border-radius: 9px;
  }

  .s2-input {
    font-size: 12.5px;
  }

  .s2-kbd {
    display: none;
  }

  .s2-scope-pill {
    height: 20px;
    padding: 0 5px 0 6px;
    font-size: 11px;
    max-width: 82px;
  }

  .s2-filter-btn {
    height: 24px;
    min-width: 24px;
    padding: 0 5px;
  }

  .s2-wrap.in-gallery {
    flex: 0 1 140px;
    min-width: 96px;
    max-width: 190px;
  }

  .s2-wrap.in-gallery .s2-scope-pill {
    display: none;
  }
}

@media (max-width: 720px) {
  .s2-wrap.in-gallery {
    flex: 0 1 104px;
    min-width: 80px;
    max-width: 120px;
  }

  .s2-wrap.in-gallery .s2-box {
    height: 28px;
    padding: 0 4px 0 7px;
    gap: 4px;
  }

  .s2-wrap.in-gallery.is-open,
  .s2-wrap.in-gallery.is-focused {
    position: absolute;
    left: 6px;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    max-width: none;
    z-index: 30;
  }

  .s2-wrap.in-gallery.is-open .s2-box,
  .s2-wrap.in-gallery.is-focused .s2-box {
    height: 32px;
    padding: 0 5px 0 8px;
    gap: 6px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .s2-wrap,
  .s2-wrap.in-gallery,
  .s2-box,
  .s2-filter-btn,
  .s2-pop-fade-enter-active,
  .s2-pop-fade-leave-active,
  .s2-pill-pop-enter-active,
  .s2-pill-pop-leave-active {
    transition: none;
  }
}
</style>
