<template>
  <div
    ref="wrapRef"
    class="s2-wrap"
    :class="{
      'in-gallery': inGallery,
      'is-open': isPopoverVisible,
      'is-focused': isFocused,
      'is-mobile-expanded': effectiveMobileExpanded,
      'is-mobile-compact': isMobileCompactTrigger,
      'is-mobile-query-pill': isMobileQueryPill,
      'has-query': Boolean(modelValue),
      'has-filters': activeFilterCount > 0,
    }"
    data-s2-search
  >
    <div
      v-if="isMobileQueryPill"
      class="s2-mobile-query-pill"
      data-testid="s2-mobile-query-pill"
    >
      <button
        type="button"
        class="s2-mobile-query-pill-main"
        data-testid="s2-mobile-trigger"
        :aria-label="resolvedPlaceholder"
        @click.stop="expandMobileSearch"
      >
        <Search :size="15" class="s2-mobile-query-pill-icon" aria-hidden="true" />
        <span class="s2-mobile-query-pill-text">{{ modelValue }}</span>
      </button>
      <button
        type="button"
        class="s2-mobile-query-pill-clear"
        data-s2-clear
        :aria-label="clearSearchLabel"
        :title="clearSearchLabel"
        @click.stop="clearQueryFromPill"
      >
        <X :size="14" aria-hidden="true" />
      </button>
    </div>

    <button
      v-else-if="isMobileCompactTrigger"
      type="button"
      class="s2-mobile-trigger"
      :class="{ 'has-filters': activeFilterCount > 0 }"
      data-testid="s2-mobile-trigger"
      :aria-label="resolvedPlaceholder"
      @click.stop="expandMobileSearch"
    >
      <Search :size="18" aria-hidden="true" />
      <span
        v-if="activeFilterCount > 0"
        class="s2-trigger-badge"
        data-testid="s2-filter-count"
        aria-hidden="true"
      >{{ activeFilterCount }}</span>
    </button>

    <div
      v-else
      ref="boxRef"
      class="s2-box"
      :class="{ focused: isFocused || isPopoverVisible }"
      @click="onBoxClick"
    >
      <button
        v-if="effectiveMobileExpanded"
        type="button"
        class="s2-mobile-back"
        data-testid="s2-mobile-back"
        :aria-label="exitMobileSearchLabel"
        :title="exitMobileSearchLabel"
        @mousedown.prevent
        @click.stop="exitMobileSearch"
      >
        <ArrowLeft :size="18" aria-hidden="true" />
      </button>
      <Search v-else :size="16" class="s2-icon" aria-hidden="true" />

      <input
        ref="inputRef"
        type="text"
        class="s2-input"
        data-s2-input
        :value="modelValue"
        :placeholder="resolvedPlaceholder"
        :title="inputTitle"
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
        class="s2-clear-btn"
        data-s2-clear
        :aria-label="clearSearchLabel"
        :title="clearSearchLabel"
        @mousedown.prevent
        @click.stop="clearQuery"
      >
        <X :size="13" aria-hidden="true" />
      </button>

      <span
        v-if="modelValue && showFilters"
        class="s2-divider"
        aria-hidden="true"
      />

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
      <Transition name="s2-scrim-fade">
        <div
          v-if="filterOpen && isSheetMode"
          class="s2-sheet-backdrop"
          data-testid="s2-sheet-backdrop"
          :style="filterSheetDrag.backdropStyle.value"
          @click="closeFilters"
        />
      </Transition>

      <!-- Unified Faceted Filters Popover (Desktop) / Liquid Glass Bottom Sheet (Mobile / Touch) -->
      <Transition :name="isSheetMode ? 's2-sheet-slide' : 's2-pop-fade'">
        <div
          v-if="filterOpen"
          ref="popoverRef"
          class="s2-pop s2-filter-pop open"
          :class="{ 'is-sheet': isSheetMode, 'is-dragging': filterSheetDrag.isDragging.value }"
          role="dialog"
          :aria-label="filtersTitle"
          data-s2-popover
          data-testid="s2-filter-popover"
          :style="isSheetMode ? filterSheetDrag.sheetStyle.value : popoverStyle"
          @mousedown.stop
        >
          <div v-if="isSheetMode" class="s2-sheet-handle" data-sheet-handle aria-hidden="true" />

          <header class="s2-fpop-head" :data-sheet-handle="isSheetMode ? '' : undefined">
            <div class="s2-fpop-title-wrap">
              <h3 class="s2-fpop-title">{{ filtersTitle }}</h3>
              <span v-if="totalMatchedCount !== null && totalMatchedCount !== undefined" class="s2-fpop-subcount">
                {{ totalMatchedCount }}
              </span>
            </div>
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

          <div ref="filterBodyRef" class="s2-fpop-body">
            <!-- Feed-specific facets («Доступные мне», Spaces): replace the Drive scope/type/tag filters -->
            <div
              v-for="group in visibleCustomFacetGroups"
              :key="group.key"
              class="s2-fpop-section"
              :data-s2-facet-group="group.key"
            >
              <div class="s2-section-label">{{ group.label }}</div>
              <div class="s2-chip-row" role="group" :aria-label="group.label">
                <button
                  v-for="option in group.options"
                  :key="option.key"
                  type="button"
                  class="s2-soft-btn s2-type-chip"
                  :class="{ active: option.active }"
                  :aria-pressed="option.active"
                  :data-s2-facet-option="`${group.key}:${option.key}`"
                  @click="emit('toggle-custom-facet', group.key, option.key)"
                >
                  <span>{{ option.label }}</span>
                  <span v-if="option.count !== undefined" class="s2-facet-count" data-s2-facet-count>{{ option.count }}</span>
                </button>
              </div>
            </div>

            <!-- Scope Toggle -->
            <div v-if="!hasCustomFacets && canScopeCurrent" class="s2-fpop-section">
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
                  <span class="s2-scope-name">{{ displayScopeLabel }}</span>
                  <span
                    v-if="currentScopeCount !== null && currentScopeCount !== undefined"
                    class="s2-scope-cnt"
                    data-s2-scope-count="current"
                  >{{ currentScopeCount }}</span>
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
                  <span class="s2-scope-name">{{ globalScopeLabel }}</span>
                  <span
                    v-if="globalScopeCount !== null && globalScopeCount !== undefined"
                    class="s2-scope-cnt"
                    data-s2-scope-count="global"
                  >{{ globalScopeCount }}</span>
                </button>
              </div>
            </div>

            <!-- Type Filters (OR) -->
            <div v-if="!hasCustomFacets && resolvedTypeOptions.length > 0" class="s2-fpop-section">
              <div class="s2-section-label">{{ typeSectionLabel }}</div>
              <div class="s2-chip-row" role="group" :aria-label="typeSectionLabel">
                <button
                  v-for="chip in resolvedTypeOptions"
                  :key="chip.id"
                  type="button"
                  class="s2-soft-btn s2-type-chip"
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
                  <FileIcon v-else-if="chip.icon === 'file'" :size="12" aria-hidden="true" />
                  <span>{{ chip.label }}</span>
                  <span
                    v-if="chip.count !== undefined"
                    class="s2-facet-count"
                    data-s2-type-count
                  >{{ chip.count }}</span>
                </button>
              </div>
            </div>

            <!-- People facets (T-039: AND intersection, live scope counts) -->
            <div v-if="!hasCustomFacets && peopleOptions.length > 0" class="s2-fpop-section">
              <div class="s2-section-label" data-testid="s2-people-heading">{{ t('gallerySearchPeople') }}</div>
              <div class="s2-chip-row" role="group" :aria-label="t('gallerySearchPeople')" data-testid="s2-people-facets">
                <button
                  v-for="person in peopleOptions"
                  :key="person.id"
                  type="button"
                  class="s2-soft-btn s2-person-chip"
                  :class="{ active: selectedPeopleSet.has(person.id) }"
                  :aria-pressed="selectedPeopleSet.has(person.id)"
                  :data-s2-person-chip="person.id"
                  @click="emit('toggle-person', person.id)"
                >
                  <img
                    v-if="person.thumbUrl"
                    class="s2-person-ava"
                    :src="resolveFacetThumb(person.thumbUrl)"
                    alt=""
                  />
                  <span>{{ person.name.trim() || t('galleryPeopleUnnamed') }}</span>
                  <span class="s2-facet-count">{{ person.count }}</span>
                </button>
              </div>
            </div>

            <!-- Candidate-Scoped Tags (AND narrowing, zero fake tags) -->
            <div v-if="!hasCustomFacets && resolvedTagOptions.length > 0" class="s2-fpop-section">
              <div class="s2-section-label" data-testid="s2-tags-heading">{{ unifiedTagsHeading }}</div>

              <div v-if="showTagMiniSearch" class="s2-tag-mini-search">
                <Search :size="13" class="s2-tag-mini-icon" aria-hidden="true" />
                <input
                  v-model="tagSearchQuery"
                  type="text"
                  data-testid="s2-tag-mini-search"
                  :placeholder="tagFilterPlaceholder"
                  :aria-label="tagFilterPlaceholder"
                />
                <button
                  v-if="tagSearchQuery"
                  type="button"
                  class="s2-tag-mini-clear"
                  :aria-label="clearSearchLabel"
                  @click="tagSearchQuery = ''"
                >
                  <X :size="12" aria-hidden="true" />
                </button>
              </div>

              <div class="s2-chip-row" role="group" :aria-label="unifiedTagsHeading">
                <button
                  v-for="tag in visibleTagOptions"
                  :key="tag.name"
                  type="button"
                  class="s2-soft-btn s2-tag-chip"
                  :class="{ active: isTagOptionSelected(tag) }"
                  :aria-pressed="isTagOptionSelected(tag)"
                  :data-s2-tag-chip="tag.name"
                  :data-s2-ml-chip="tag.name"
                  @click="onToggleTag(tag.name)"
                >
                  <span>{{ tag.name }}</span>
                  <span
                    v-if="tag.count !== undefined"
                    class="s2-facet-count"
                    data-s2-tag-count
                  >{{ tag.count }}</span>
                </button>

                <button
                  v-if="hiddenTagsCount > 0"
                  type="button"
                  class="s2-tags-expand"
                  data-testid="s2-tags-expand"
                  @click="tagsExpanded = true"
                >
                  {{ moreTagsLabel }}
                </button>
              </div>
            </div>
          </div>

          <footer v-if="isSheetMode" class="s2-sheet-footer">
            <button
              type="button"
              class="s2-sheet-apply"
              data-testid="s2-sheet-apply"
              @click="closeFilters"
            >
              {{ sheetApplyLabel }}
            </button>
          </footer>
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
                <SpaceIcon v-else :size="15" />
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
  | 'html'
  | 'file';

export type InlineSearchScopeMode = 'current' | 'global';

export interface InlineSearchTypeOption {
  id: string;
  label: string;
  icon?: string;
  count?: number;
}

export interface InlineSearchTagOption {
  name: string;
  count?: number;
  selected?: boolean;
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

export interface InlineSearchPersonOption {
  id: string;
  name: string;
  count: number;
  thumbUrl?: string | null;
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
  ArrowLeft,
  Code2,
  File as FileIcon,
  FileText,
  Folder,
  Globe2,
  Image as ImageIcon,
  Kanban,
  LoaderCircle,
  PenTool,
  Search,
  SlidersHorizontal,
  Video,
  X,
} from '@lucide/vue';
import { API_BASE } from '../../api/client';
import { resolveDownloadUrl } from '../../api/drive';
import SpaceIcon from '../SpaceIcon.vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';
import { useSheetDragPhysics } from '../../composables/useSheetDragPhysics';
import { useTouchDevice } from '../../composables/useTouchDevice';
import { displayFileName, isMarkdownFile } from '../../dashboard/thumb-kinds';
import ResourceIcon from '../ResourceIcon.vue';
import { formatScopeDisplayLabel, stripTagHash } from './ActiveFiltersStrip.vue';
import { countActiveFacetOptions, type SearchCustomFacetGroup } from './feedFacets';

const TAG_COLLAPSE_LIMIT = 10;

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
  /** Candidate-scoped tag facets with counts (overrides tags/mlTags when provided). */
  tagOptions?: readonly InlineSearchTagOption[];
  /** Candidate-scoped recognized people facets (T-039). */
  peopleOptions?: readonly InlineSearchPersonOption[];
  /** Active selected recognized people IDs. */
  selectedPeople?: readonly string[];
  /** Manual tags (merged with mlTags when tagOptions is omitted). */
  tags?: readonly string[];
  /** Semantic/ML tags (merged with tags when tagOptions is omitted). */
  mlTags?: readonly string[];
  /** Active selected tags (without '#'). */
  selectedTags?: readonly string[];
  /** Live candidate counts shown on scope buttons in the filter popover. */
  currentScopeCount?: number | null;
  globalScopeCount?: number | null;
  /** Live matched count shown in sheet footer CTA and popover header. */
  totalMatchedCount?: number | null;
  /** Controlled mobile full-width expanded state. */
  mobileExpanded?: boolean;
  /** Show unified Filters toggle button inside the search bar. */
  showFilters?: boolean;
  /** Additional external active filter count (e.g. date, favorites) included in the Filters badge. */
  extraFilterCount?: number;
  /** Feed views hand over their own facet groups; they replace the scope/type/tag sections of the popover. */
  customFacetGroups?: readonly SearchCustomFacetGroup[];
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
  tagOptions: undefined,
  peopleOptions: () => [],
  selectedPeople: () => [],
  tags: () => [],
  mlTags: () => [],
  selectedTags: undefined,
  currentScopeCount: null,
  globalScopeCount: null,
  totalMatchedCount: null,
  mobileExpanded: undefined,
  showFilters: true,
  extraFilterCount: 0,
  customFacetGroups: () => [],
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
  'update:mobileExpanded': [expanded: boolean];
  'toggle-tag': [tag: string];
  'toggle-person': [personId: string];
  'reset-filters': [];
  'toggle-custom-facet': [groupKey: string, optionKey: string];
  'select-folder': [folderId: string];
  'select-album': [albumId: string];
  'open-item': [item: InlineSearchItem];
  'select-tag': [tag: string];
  submit: [query: string];
}>();

const { locale, t } = useI18n();
const { isCoarse } = useTouchDevice();
const isMobileViewport = useMediaQuery(LAYOUT.dashboardDrawer);
const isSheetMode = computed(() => isMobileViewport.value || isCoarse.value);

const wrapRef = ref<HTMLElement | null>(null);
const boxRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);
const popoverRef = ref<HTMLElement | null>(null);
const filterBodyRef = ref<HTMLElement | null>(null);

const isFocused = ref(false);
const filterOpen = ref(false);
const resultsPopupActive = ref(false);
const tagSearchQuery = ref('');
const tagsExpanded = ref(false);
const popoverPos = ref<{ top: string; left: string; width?: string }>({ top: '56px', left: '12px' });

const localMobileExpanded = ref(Boolean(props.mobileExpanded));
watch(() => props.mobileExpanded, (val) => {
  if (val !== undefined) localMobileExpanded.value = val;
});
const effectiveMobileExpanded = computed(() => (
  props.mobileExpanded !== undefined ? props.mobileExpanded : localMobileExpanded.value
));

function setMobileExpanded(expanded: boolean) {
  localMobileExpanded.value = expanded;
  emit('update:mobileExpanded', expanded);
}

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
const clearSearchLabel = computed(() => t('searchClear'));
const exitMobileSearchLabel = computed(() => t('searchExitMobile'));
const filtersTitle = computed(() => t('filters'));
const resetFiltersLabel = computed(() => t('searchResetAll'));
const closeLabel = computed(() => (isRu.value ? 'Закрыть' : 'Close'));
const scopeSectionLabel = computed(() => t('searchScopeSection'));
const globalScopeLabel = computed(() => t('searchAllQSpace'));
const typeSectionLabel = computed(() => t('filterTypes'));
const unifiedTagsHeading = computed(() => t('filterTags'));
const tagFilterPlaceholder = computed(() => t('searchTagFilterPlaceholder'));
const resultsHeading = computed(() => t('searchFoundCount'));
const albumKindLabel = computed(() => t('photosKeyAlbum'));
const folderKindLabel = computed(() => t('group'));

const resolvedPlaceholder = computed(() => {
  if (props.placeholder) return props.placeholder;
  if (props.inGallery) {
    if (isScoped.value) {
      return isRu.value
        ? `Поиск в «${displayScopeLabel.value}»…`
        : `Search in "${displayScopeLabel.value}"…`;
    }
    return t('searchGalleryPlaceholder');
  }
  if (isScoped.value) {
    return isRu.value
      ? `Поиск в «${displayScopeLabel.value}»…`
      : `Search in "${displayScopeLabel.value}"…`;
  }
  if (canScopeCurrent.value) {
    return t('searchAcrossQSpace');
  }
  return t('searchInQSpace');
});

const inputTitle = computed(() => (
  isCoarse.value ? undefined : `${resolvedPlaceholder.value} (Ctrl+K)`
));

const sheetApplyLabel = computed(() => {
  const base = t('searchShowResults');
  if (props.totalMatchedCount !== null && props.totalMatchedCount !== undefined) {
    return `${base} (${props.totalMatchedCount})`;
  }
  return base;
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
  if (props.typeOptions !== undefined) {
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
    { id: 'folder', label: ru ? 'Папки' : 'Folders', icon: 'folder' },
    { id: 'doc', label: ru ? 'Документы' : 'Documents', icon: 'doc' },
    { id: 'pdf', label: 'PDF', icon: 'pdf' },
    { id: 'canvas', label: ru ? 'Канвасы' : 'Canvases', icon: 'canvas' },
    { id: 'board', label: ru ? 'Доски' : 'Boards', icon: 'board' },
    { id: 'photo', label: ru ? 'Фото' : 'Photos', icon: 'photo' },
    { id: 'video', label: ru ? 'Видео' : 'Videos', icon: 'video' },
    { id: 'html', label: 'HTML', icon: 'html' },
    { id: 'file', label: ru ? 'Файлы' : 'Files', icon: 'file' },
  ];
});

const resolvedTagOptions = computed<InlineSearchTagOption[]>(() => {
  const seen = new Set<string>();
  const out: InlineSearchTagOption[] = [];

  if (props.tagOptions !== undefined) {
    for (const entry of props.tagOptions) {
      const clean = stripTagHash(entry.name);
      if (!clean) continue;
      const key = clean.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        name: clean,
        count: entry.count,
        selected: entry.selected,
      });
    }
    return out;
  }

  for (const raw of [...props.tags, ...props.mlTags]) {
    const clean = stripTagHash(raw);
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: clean });
  }
  return out;
});

const showTagMiniSearch = computed(() => resolvedTagOptions.value.length >= TAG_COLLAPSE_LIMIT);

const filteredTagOptions = computed<InlineSearchTagOption[]>(() => {
  const q = tagSearchQuery.value.trim().toLocaleLowerCase();
  if (!q) return resolvedTagOptions.value;
  return resolvedTagOptions.value.filter((tag) => tag.name.toLocaleLowerCase().includes(q));
});

const visibleTagOptions = computed<InlineSearchTagOption[]>(() => {
  if (tagSearchQuery.value.trim() || tagsExpanded.value || filteredTagOptions.value.length <= TAG_COLLAPSE_LIMIT) {
    return filteredTagOptions.value;
  }
  return filteredTagOptions.value.slice(0, TAG_COLLAPSE_LIMIT);
});

const hiddenTagsCount = computed(() => Math.max(0, filteredTagOptions.value.length - visibleTagOptions.value.length));

const moreTagsLabel = computed(() => (
  isRu.value ? `+ ещё ${hiddenTagsCount.value}` : `+ ${hiddenTagsCount.value} more`
));

const activeTypeCount = computed(() => {
  if (usesMultiType.value) {
    return effectiveSelectedTypes.value.filter((tId) => tId && tId !== 'all').length;
  }
  return effectiveTypeFilter.value !== 'all' ? 1 : 0;
});

const hasCustomFacets = computed(() => props.customFacetGroups.length > 0);
const visibleCustomFacetGroups = computed(() => props.customFacetGroups.filter((group) => group.options.length > 0));

const selectedPeopleSet = computed(() => new Set(props.selectedPeople ?? []));

function resolveFacetThumb(url: string): string {
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('http')) return url;
  return resolveDownloadUrl(url, API_BASE);
}

const activeFilterCount = computed(() => (
  hasCustomFacets.value
    ? countActiveFacetOptions(props.customFacetGroups) + Math.max(0, props.extraFilterCount ?? 0)
    : activeTypeCount.value
      + effectiveSelectedTags.value.length
      + selectedPeopleSet.value.size
      + Math.max(0, props.extraFilterCount ?? 0)
));

const filterButtonAriaLabel = computed(() => (
  activeFilterCount.value > 0
    ? `${filtersTitle.value}: ${activeFilterCount.value}`
    : filtersTitle.value
));

const normalizedQuery = computed(() => props.modelValue.trim().toLowerCase());
const collapsedToQueryPill = ref(false);

watch(normalizedQuery, (q) => {
  if (!q) collapsedToQueryPill.value = false;
});

const isMobileQueryPill = computed(() => (
  isMobileViewport.value && !effectiveMobileExpanded.value && Boolean(normalizedQuery.value) && collapsedToQueryPill.value
));

const isMobileCompactTrigger = computed(() => (
  isMobileViewport.value && !effectiveMobileExpanded.value && !normalizedQuery.value
));

const filterSheetDrag = useSheetDragPhysics({
  sheetEl: popoverRef,
  scrollEl: filterBodyRef,
  handleSelector: '[data-sheet-handle], .s2-sheet-handle, .s2-fpop-head',
  enabled: () => filterOpen.value && isSheetMode.value,
  onClose: closeFilters,
});

// Legacy floating results popover ONLY when inlineResultsMode === false AND user has typed non-empty query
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
  const target = stripTagHash(tag).toLocaleLowerCase();
  return effectiveSelectedTags.value.some((tItem) => tItem.toLocaleLowerCase() === target);
}

function isTagOptionSelected(tag: InlineSearchTagOption): boolean {
  return Boolean(tag.selected) || isTagSelected(tag.name);
}

function onToggleTag(rawTag: string) {
  const tag = stripTagHash(rawTag);
  if (!tag) return;
  const exists = isTagSelected(tag);
  const next = exists
    ? effectiveSelectedTags.value.filter((tItem) => tItem.toLocaleLowerCase() !== tag.toLocaleLowerCase())
    : [...effectiveSelectedTags.value, tag];
  localSelectedTags.value = next;
  emit('toggle-tag', tag);
  emit('update:selectedTags', next);
  if (!exists) {
    emit('select-tag', tag);
  }
}

function resetAllFilters() {
  if (hasCustomFacets.value) {
    emit('reset-filters');
    return;
  }
  localTypeFilter.value = 'all';
  localSelectedTypes.value = [];
  localSelectedTags.value = [];
  tagSearchQuery.value = '';
  tagsExpanded.value = false;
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

const emptyResultsText = computed(() => t('explorerSearchEmpty'));

const popoverStyle = computed(() => ({
  top: popoverPos.value.top,
  left: popoverPos.value.left,
  ...(popoverPos.value.width ? { width: popoverPos.value.width } : {}),
}));

function updatePopoverPosition() {
  if (isSheetMode.value) return;
  const box = boxRef.value;
  if (!box) return;
  const r = box.getBoundingClientRect();
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const boxW = Math.round(r.width);
  const desired = filterOpen.value ? 368 : Math.max(460, boxW);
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
  if (isSheetMode.value) return;
  updatePopoverPosition();
  if (typeof requestAnimationFrame !== 'function') return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  trackDeadline = Math.max(trackDeadline, now + durationMs);
  if (trackRafId) return;
  const step = () => {
    trackRafId = 0;
    if (!boxRef.value || isSheetMode.value) {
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

function blurActiveSearchInput() {
  inputRef.value?.blur();
  if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  isFocused.value = false;
}

function expandMobileSearch() {
  collapsedToQueryPill.value = false;
  setMobileExpanded(true);
  void nextTick(() => {
    inputRef.value?.focus();
  });
}

function clearQueryFromPill() {
  collapsedToQueryPill.value = false;
  emit('update:modelValue', '');
  resultsPopupActive.value = false;
}

function openFilters() {
  // Always dismiss virtual keyboard BEFORE opening the filters sheet (#4)
  blurActiveSearchInput();
  filterOpen.value = true;
  resultsPopupActive.value = false;
  void nextTick(() => {
    updatePopoverPosition();
    startPopoverTracking(POPOVER_TRACK_MS);
  });
}

function closeFilters() {
  filterOpen.value = false;
  filterSheetDrag.reset();
  tagSearchQuery.value = '';
  tagsExpanded.value = false;
}

function toggleFilters() {
  if (filterOpen.value) closeFilters();
  else openFilters();
}

function close() {
  closeFilters();
  resultsPopupActive.value = false;
}

function exitMobileSearch() {
  suppressFocusReopen = true;
  collapsedToQueryPill.value = false;
  close();
  if (props.modelValue) {
    emit('update:modelValue', '');
  }
  setMobileExpanded(false);
  isFocused.value = false;
  inputRef.value?.blur();
  queueMicrotask(() => {
    suppressFocusReopen = false;
  });
}

async function focus() {
  if (isSheetMode.value && !effectiveMobileExpanded.value) {
    setMobileExpanded(true);
  }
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
  if (isSheetMode.value && !effectiveMobileExpanded.value) {
    setMobileExpanded(true);
  }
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
  if (isSheetMode.value && !effectiveMobileExpanded.value) {
    setMobileExpanded(true);
  }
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
  if (effectiveMobileExpanded.value) {
    exitMobileSearch();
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

let unregisterMobileBack: (() => void) | null = null;
watch(effectiveMobileExpanded, (expanded, _, onCleanup) => {
  unregisterMobileBack?.();
  unregisterMobileBack = null;
  if (!expanded) return;
  const unregister = registerBackHandler(() => {
    exitMobileSearch();
    return true;
  });
  unregisterMobileBack = unregister;
  onCleanup(() => {
    unregister();
    if (unregisterMobileBack === unregister) unregisterMobileBack = null;
  });
}, { immediate: true });

let unregisterFilterBack: (() => void) | null = null;
watch(filterOpen, (open, _, onCleanup) => {
  unregisterFilterBack?.();
  unregisterFilterBack = null;
  if (!open) return;
  const unregister = registerBackHandler(() => {
    closeFilters();
    return true;
  });
  unregisterFilterBack = unregister;
  onCleanup(() => {
    unregister();
    if (unregisterFilterBack === unregister) unregisterFilterBack = null;
  });
}, { immediate: true });

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (handleEscape()) {
      event.preventDefault();
      event.stopPropagation();
    }
    return;
  }
  if (event.key === 'Enter') {
    emit('submit', props.modelValue);
    if (isSheetMode.value) {
      blurActiveSearchInput();
      if (isMobileViewport.value && normalizedQuery.value) {
        collapsedToQueryPill.value = true;
        setMobileExpanded(false);
      }
    }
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
  if (event.key !== 'Escape') return;
  if (filterOpen.value) {
    event.preventDefault();
    event.stopPropagation();
    closeFilters();
    return;
  }
  if (effectiveMobileExpanded.value) {
    event.preventDefault();
    event.stopPropagation();
    exitMobileSearch();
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
let escapeListenerAttached = false;

function attachEscapeListener() {
  if (escapeListenerAttached) return;
  escapeListenerAttached = true;
  document.addEventListener('keydown', onDocumentKeydown, true);
}

function detachEscapeListener() {
  if (!escapeListenerAttached) return;
  escapeListenerAttached = false;
  document.removeEventListener('keydown', onDocumentKeydown, true);
}

function attachListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  document.addEventListener('pointerdown', onOutsidePointer, true);
  document.addEventListener('mousedown', onOutsidePointer, true);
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

const needsDocumentEscape = computed(() => isPopoverVisible.value || effectiveMobileExpanded.value);
watch(needsDocumentEscape, (active) => {
  if (active) attachEscapeListener();
  else detachEscapeListener();
}, { immediate: true });

onBeforeUnmount(() => {
  stopPopoverTracking();
  detachListeners();
  detachEscapeListener();
  unregisterFilterBack?.();
  unregisterFilterBack = null;
  unregisterMobileBack?.();
  unregisterMobileBack = null;
});

defineExpose({
  focus,
  close,
  openFilters,
  closeFilters,
  toggleFilters,
  exitMobileSearch,
  isFilterOpen: () => filterOpen.value,
  isPopoverOpen: () => isPopoverVisible.value,
  isMobileExpanded: () => effectiveMobileExpanded.value,
  handleEscape,
});
</script>

<style>
.s2-wrap {
  --s2-bg: rgba(255, 255, 255, 0.055);
  --s2-bg-hover: rgba(255, 255, 255, 0.08);
  --s2-bg-focus: rgba(255, 255, 255, 0.095);
  --s2-border: rgba(255, 255, 255, 0.11);
  --s2-border-hover: rgba(255, 255, 255, 0.20);
  --s2-border-focus: color-mix(in srgb, var(--ui-focus, #8cff8c) 52%, transparent);
  --s2-ring-focus: 0 0 0 3px color-mix(in srgb, var(--ui-focus, #8cff8c) 11%, transparent);

  position: relative;
  flex: 1 1 280px;
  min-width: 0;
  max-width: 520px;
  font-family: 'Noto Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  transition: max-width 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

:root[data-theme='light'] .s2-wrap {
  --s2-bg: rgba(255, 255, 255, 0.78);
  --s2-bg-hover: rgba(255, 255, 255, 0.94);
  --s2-bg-focus: #ffffff;
  --s2-border: rgba(23, 32, 25, 0.13);
  --s2-border-hover: rgba(23, 32, 25, 0.24);
  --s2-border-focus: color-mix(in srgb, var(--ui-focus, #145b25) 55%, transparent);
  --s2-ring-focus: 0 0 0 3px color-mix(in srgb, var(--ui-focus, #145b25) 11%, transparent);
}

.s2-wrap.is-open,
.s2-wrap.is-focused,
.s2-wrap:focus-within,
.s2-wrap.has-query {
  max-width: 640px;
}

.s2-wrap.in-gallery {
  flex: 0 1 320px;
  min-width: 196px;
  max-width: 380px;
  transition:
    flex-basis 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    max-width 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.22s cubic-bezier(0.22, 1, 0.36, 1);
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
  gap: 8px;
  padding: 0 5px 0 11px;
  border-radius: 10px;
  border: 1px solid var(--s2-border);
  background: var(--s2-bg);
  color: var(--ui-text);
  cursor: text;
  transition:
    border-color 0.15s ease,
    background 0.15s ease,
    box-shadow 0.15s ease;
}

.s2-box:hover {
  background: var(--s2-bg-hover);
  border-color: var(--s2-border-hover);
}

.s2-box.focused {
  background: var(--s2-bg-focus);
  border-color: var(--s2-border-focus);
  box-shadow: var(--s2-ring-focus);
}

.s2-icon {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--ui-text-muted, var(--explorer-muted));
  pointer-events: none;
  transition: color 0.15s ease;
}

.s2-box.focused .s2-icon {
  color: var(--ui-text-secondary);
}

.s2-mobile-back {
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  margin: -4px 0 -4px -8px;
  padding: 0;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ui-text-secondary);
  display: inline-grid;
  place-items: center;
  flex: none;
  cursor: pointer;
}

.s2-mobile-back:hover {
  color: var(--ui-text);
  background: var(--ui-glass-btn-hover);
}

.s2-mobile-back:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: -2px;
}

.s2-box input.s2-input[type='text'],
.s2-input {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  height: 100%;
  padding: 0;
  background: transparent !important;
  border: 0 !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  outline: none !important;
  font-family: inherit;
  font-size: 14px;
  font-weight: 400;
  letter-spacing: -0.005em;
  color: var(--ui-text);
  line-height: 1.35;
}

.s2-input::placeholder {
  color: var(--ui-text-muted, var(--explorer-muted));
  opacity: 0.92;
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

.s2-clear-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  display: inline-grid;
  place-items: center;
  color: var(--ui-text-muted, var(--explorer-muted));
  flex: none;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, transform 0.1s ease;
}

.s2-clear-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.s2-clear-btn:active {
  transform: scale(0.92);
}

.s2-clear-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 1px;
}

.s2-divider {
  width: 1px;
  height: 16px;
  background: var(--ui-border-strong, var(--ui-border));
  flex: none;
  opacity: 0.65;
}

/* Integrated Filters toggle button inside .s2-box */
.s2-filter-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 26px;
  min-width: 28px;
  padding: 0 7px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-text-secondary, var(--explorer-muted));
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  flex: none;
  cursor: pointer;
  transition: background 0.13s ease, border-color 0.13s ease, color 0.13s ease, transform 0.1s ease;
}

.s2-filter-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.s2-filter-btn:active {
  transform: scale(0.96);
}

.s2-filter-btn.active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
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
  padding: 0 4.5px;
  border-radius: 999px;
  background: var(--ui-success, #44cf6e);
  color: #071307;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}

/* Sheet Backdrop Scrim (mobile / coarse pointer only) */
.s2-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-modal, 1000) - 1);
  background: var(--ui-overlay);
}

.s2-scrim-fade-enter-active,
.s2-scrim-fade-leave-active {
  transition: opacity 260ms ease;
}

.s2-scrim-fade-enter-from,
.s2-scrim-fade-leave-to {
  opacity: 0;
}

/* Popover base (Desktop 368px frosted) */
.s2-pop {
  position: fixed;
  z-index: var(--z-popover, 600);
  width: min(368px, calc(100vw - 24px));
  max-height: min(520px, calc(100dvh - 76px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  background: var(--ui-glass-tint), var(--ui-glass-popover-bg, var(--ui-surface-solid));
  border: 1px solid var(--ui-border-strong, var(--ui-glass-border));
  box-shadow: var(--ui-shadow);
  backdrop-filter: blur(22px) saturate(1.25);
  -webkit-backdrop-filter: blur(22px) saturate(1.25);
  color: var(--ui-text);
  font-family: 'Noto Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  transform-origin: top right;
}

.s2-pop:not(.s2-filter-pop) {
  padding: 10px;
  overflow-y: auto;
  transform-origin: top center;
}

/* Liquid Glass Bottom Sheet (mobile / touch) */
.s2-filter-pop.is-sheet {
  left: 0;
  right: 0;
  top: auto;
  bottom: 0;
  z-index: var(--z-modal, 1000);
  width: 100%;
  max-width: 100%;
  max-height: 82dvh;
  border-radius: 24px 24px 0 0;
  border-bottom: 0;
  transform-origin: bottom center;
  transform: translate3d(0, 0px, 0);
  will-change: transform;
  backface-visibility: hidden;
}

.s2-filter-pop.is-sheet.is-dragging {
  transition: none !important;
}

.s2-mobile-trigger {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  cursor: pointer;
  flex: none;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.12s ease;
}

.s2-mobile-trigger:active {
  transform: scale(0.94);
}

.s2-mobile-trigger.has-filters {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.s2-mobile-trigger:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.s2-trigger-badge {
  position: absolute;
  top: 4px;
  right: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--ui-success, #44cf6e);
  color: #071307;
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.s2-mobile-query-pill {
  display: inline-flex;
  align-items: center;
  max-width: min(192px, 48vw);
  height: 44px;
  min-width: 0;
  border-radius: 11px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  overflow: hidden;
  flex: 0 1 auto;
}

.s2-mobile-query-pill-main {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 100%;
  padding: 0 6px 0 10px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.s2-mobile-query-pill-icon {
  flex: none;
}

.s2-mobile-query-pill-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.s2-mobile-query-pill-clear {
  display: inline-grid;
  place-items: center;
  width: 44px;
  min-width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  flex: none;
}

.s2-sheet-handle {
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: var(--ui-border-strong, var(--ui-glass-border));
  margin: 8px auto 2px;
  flex: none;
}

.s2-fpop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 11px 16px;
  border-bottom: 1px solid var(--ui-border);
  flex: none;
}

.s2-fpop-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 7px;
}

.s2-fpop-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--ui-text);
}

.s2-fpop-subcount {
  font-size: 12px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}

.s2-fpop-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.s2-fpop-reset {
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.s2-fpop-reset:hover {
  background: var(--ui-glass-btn-hover);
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
  gap: 16px;
  padding: 14px 16px 16px;
  overflow-y: auto;
  min-height: 0;
}

.s2-fpop-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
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
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  min-width: 0;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.s2-scope-opt .s2-scope-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.s2-scope-opt .s2-scope-cnt {
  font-size: 11px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.s2-scope-opt:hover {
  color: var(--ui-text);
}

.s2-scope-opt.active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}

.s2-scope-opt.active .s2-scope-cnt {
  color: var(--ui-glass-accent-text);
  opacity: 0.85;
}

.s2-pop-fade-enter-active {
  transition:
    opacity 0.17s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.17s cubic-bezier(0.22, 1, 0.36, 1);
}

.s2-pop-fade-leave-active {
  transition: opacity 0.11s ease-in, transform 0.11s ease-in;
}

.s2-pop-fade-enter-from,
.s2-pop-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.97);
}

.s2-sheet-slide-enter-active {
  transition: transform var(--sheet-in);
}

.s2-sheet-slide-leave-active {
  transition: transform var(--sheet-out);
}

.s2-sheet-slide-enter-from,
.s2-sheet-slide-leave-to {
  transform: translate3d(0, 100%, 0);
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
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease, transform 0.09s ease;
}

.s2-soft-btn.s2-tag-chip {
  height: 28px;
  border-radius: 999px;
}

.s2-soft-btn:hover {
  background: var(--ui-glass-btn-hover);
  border-color: var(--ui-border-strong, var(--ui-glass-border));
  color: var(--ui-text);
}

.s2-soft-btn:active {
  transform: scale(0.96);
}

.s2-soft-btn.active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}

.s2-facet-count {
  font-size: 11px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}

.s2-soft-btn.active .s2-facet-count {
  color: var(--ui-glass-accent-text);
  opacity: 0.88;
}

.s2-tag-mini-search {
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  display: flex;
  align-items: center;
  gap: 6px;
}

.s2-tag-mini-search:focus-within {
  border-color: var(--ui-focus);
}

.s2-tag-mini-icon {
  color: var(--ui-text-muted);
  flex: none;
  pointer-events: none;
}

.s2-tag-mini-search input[type='text'],
.s2-tag-mini-search input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0 !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  outline: none !important;
  background: transparent !important;
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
}

.s2-tag-mini-search input::placeholder {
  color: var(--ui-text-muted);
}

.s2-tag-mini-clear {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ui-text-muted);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
}

.s2-tag-mini-clear:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.s2-tags-expand {
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px dashed var(--ui-border-strong, var(--ui-glass-border));
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.s2-tags-expand:hover {
  color: var(--ui-text);
  background: var(--ui-glass-btn-bg);
}

.s2-sheet-footer {
  display: flex;
  padding: 10px 16px max(12px, env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--ui-border);
  gap: 8px;
  flex: none;
}

.s2-sheet-apply {
  flex: 1;
  height: 44px;
  border-radius: 12px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.s2-sheet-apply:focus-visible,
.s2-tags-expand:focus-visible,
.s2-soft-btn:focus-visible,
.s2-scope-opt:focus-visible,
.s2-fpop-reset:focus-visible,
.s2-fpop-close:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.s2-filter-pop.is-sheet .s2-scope-opt {
  min-height: 40px;
  font-size: 13.5px;
}

.s2-filter-pop.is-sheet .s2-soft-btn {
  height: 38px;
  padding: 0 12px;
  font-size: 13.5px;
}

.s2-filter-pop.is-sheet .s2-tag-mini-search {
  height: 38px;
}

.s2-filter-pop.is-sheet .s2-tag-mini-search input {
  font-size: 16px;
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

@media (max-width: 768px) {
  .s2-wrap,
  .s2-wrap.in-gallery {
    flex: 1 1 0;
    min-width: 0;
    max-width: none;
  }

  .s2-wrap.is-mobile-compact,
  .s2-wrap.in-gallery.is-mobile-compact,
  .s2-wrap.is-mobile-query-pill,
  .s2-wrap.in-gallery.is-mobile-query-pill {
    flex: 0 1 auto;
    width: auto;
    min-width: 0;
    max-width: none;
  }

  .s2-box {
    min-height: 44px;
    height: 44px;
    padding: 0 2px 0 8px;
    gap: 2px;
    border-radius: 999px;
  }

  .s2-wrap.is-mobile-expanded .s2-box {
    min-height: 44px;
    height: 44px;
    padding: 0 2px 0 4px;
  }

  .s2-box input.s2-input[type='text'],
  .s2-input {
    /* 16px prevents mobile WebKit auto-zoom on focus */
    font-size: 16px;
  }

  .s2-clear-btn,
  .s2-fpop-close {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
    border-radius: 999px;
    flex: none;
  }

  .s2-filter-btn {
    height: 44px;
    min-height: 44px;
    min-width: 44px;
    padding: 0 10px;
    border-radius: 999px;
    flex: none;
  }
}

@media (pointer: coarse) {
  .s2-clear-btn,
  .s2-fpop-close {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
    border-radius: 999px;
    flex: none;
  }

  .s2-filter-btn {
    height: 44px;
    min-height: 44px;
    min-width: 44px;
    padding: 0 10px;
    border-radius: 999px;
    flex: none;
  }
}

.s2-person-ava {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  object-fit: cover;
  margin-left: -3px;
  flex: none;
}

@media (prefers-reduced-motion: reduce) {
  .s2-wrap,
  .s2-wrap.in-gallery,
  .s2-box,
  .s2-icon,
  .s2-clear-btn,
  .s2-filter-btn,
  .s2-mobile-trigger,
  .s2-soft-btn,
  .s2-scope-opt,
  .s2-pop-fade-enter-active,
  .s2-pop-fade-leave-active,
  .s2-sheet-slide-enter-active,
  .s2-sheet-slide-leave-active,
  .s2-scrim-fade-enter-active,
  .s2-scrim-fade-leave-active {
    transition: none;
  }
}
</style>
