<template>
  <div
    ref="rootRef"
    class="top-chrome explorer-headroom"
    :class="{ 'is-hidden': headroomHidden, 'is-elevated': elevated, 'is-android-app': androidApp }"
    data-headroom-bar
  >
    <header class="ws-header">
      <button
        v-if="showExpandButton"
        type="button"
        class="icon-btn sb-expand-btn"
        :aria-label="t('expandSidebar')"
        :title="t('expandSidebar')"
        data-sidebar-expand-btn
        @click="emit('expand-sidebar')"
      >
        <PanelLeft :size="16" aria-hidden="true" />
      </button>

      <button
        v-if="showMobileMenuButton"
        type="button"
        class="icon-btn mobile-menu-btn dashboard-mobile-sidebar-open"
        :aria-label="t('openNavigation')"
        :title="t('openNavigation')"
        data-mobile-menu-trigger
        @click="emit('open-mobile-sidebar')"
      >
        <Menu :size="18" aria-hidden="true" />
      </button>

      <div v-if="showNavArrows" class="nav-arrows">
        <button
          type="button"
          class="icon-btn"
          :disabled="!canGoBack"
          :aria-label="t('back')"
          :title="t('back')"
          data-nav-back
          @click="emit('go-back')"
        >
          <ArrowLeft :size="16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="icon-btn"
          :disabled="!canGoUp"
          :aria-label="t('moveFolderToRoot')"
          :title="t('back')"
          data-nav-up
          @click="emit('go-up')"
        >
          <ArrowUp :size="16" aria-hidden="true" />
        </button>
      </div>

      <slot name="left-extra" />

      <ExplorerInlineSearch
        ref="inlineSearchRef"
        :model-value="searchQuery"
        :inline-results-mode="searchInlineResultsMode"
        :scope-mode="searchScopeMode"
        :scope-label="searchScopeLabel"
        :type-filter="searchTypeFilter"
        :selected-types="searchSelectedTypes"
        :type-options="searchTypeOptions"
        :tags="searchTags"
        :ml-tags="searchMlTags"
        :selected-tags="searchSelectedTags"
        :show-filters="searchShowFilters"
        :extra-filter-count="computedExtraFilterCount"
        :folders="searchFolders"
        :albums="searchAlbums"
        :items="searchItems"
        :placeholder="searchPlaceholder"
        :loading="searchLoading"
        @update:model-value="emit('update:searchQuery', $event)"
        @update:scope-mode="emit('update:searchScopeMode', $event)"
        @update:type-filter="emit('update:searchTypeFilter', $event)"
        @update:selected-types="emit('update:searchSelectedTypes', $event)"
        @update:selected-tags="emit('update:searchSelectedTags', $event)"
        @toggle-tag="emit('toggle-search-tag', $event)"
        @reset-filters="onResetAllFilters"
        @select-folder="emit('select-search-folder', $event)"
        @select-album="emit('select-search-album', $event)"
        @open-item="emit('open-search-item', $event)"
        @select-tag="emit('select-search-tag', $event)"
        @submit="emit('search-submit', $event)"
      />

      <div class="explorer-headroom-controls" data-headroom-controls>
        <slot name="filters" />

        <slot name="actions" />

        <div
          v-if="viewToggleMode === 'explorer'"
          class="seg-group"
          role="group"
          :aria-label="t('viewMode')"
          data-explorer-view-toggle
        >
          <button
            type="button"
            class="seg-btn"
            :class="{ active: resolvedViewMode === 'table' }"
            :aria-label="t('explorerTableView')"
            :aria-pressed="resolvedViewMode === 'table'"
            :title="t('explorerTableView')"
            data-view-toggle="table"
            @click="selectViewMode('table')"
          >
            <List :size="15" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: resolvedViewMode === 'grid' }"
            :aria-label="t('explorerGridView')"
            :aria-pressed="resolvedViewMode === 'grid'"
            :title="t('explorerGridView')"
            data-view-toggle="grid"
            @click="selectViewMode('grid')"
          >
            <LayoutGrid :size="15" aria-hidden="true" />
          </button>
        </div>

        <div
          v-else-if="viewToggleMode === 'album'"
          class="seg-group"
          role="group"
          :aria-label="t('viewMode')"
          data-album-view-toggle
        >
          <button
            type="button"
            class="seg-btn"
            :class="{ active: resolvedAlbumViewMode === 'feed' }"
            :aria-label="t('explorerFeedView')"
            :aria-pressed="resolvedAlbumViewMode === 'feed'"
            :title="t('explorerFeedView')"
            data-album-view-toggle="feed"
            @click="selectAlbumViewMode('feed')"
          >
            <LayoutGrid :size="15" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: resolvedAlbumViewMode === 'table' }"
            :aria-label="t('explorerTableView')"
            :aria-pressed="resolvedAlbumViewMode === 'table'"
            :title="t('explorerTableView')"
            data-album-view-toggle="table"
            @click="selectAlbumViewMode('table')"
          >
            <List :size="15" aria-hidden="true" />
          </button>
        </div>

        <slot name="right" />
      </div>
      <div v-if="winterVisible" class="headroom-snow" aria-hidden="true">
        <svg class="snow-bank" viewBox="0 0 210 22" preserveAspectRatio="none">
          <defs>
            <linearGradient id="headroom-snow-shade" x2="0" y2="1">
              <stop stop-color="#fff" />
              <stop offset=".42" stop-color="#eaf7ff" />
              <stop offset=".82" stop-color="#9cc7e2" />
              <stop offset="1" stop-color="#719fc3" />
            </linearGradient>
          </defs>
          <path d="M9 18Q12 15 21 15Q26 11 34 13Q39 9 46 10Q48 6 58 7Q64 1 77 4Q87 0 98 6Q106 5 110 9Q117 7 122 10Q132 9 136 13Q140 12 143 14Q152 10 160 13Q165 11 169 15Q179 14 184 18Q174 19 162 18Q156 21 151 18L117 19Q109 22 105 19Q82 18 66 19Q62 22 57 19L39 18Q33 20 27 18Z" />
          <path d="M32 16Q41 12 51 13Q57 7 72 11Q79 9 85 13Q94 12 98 17Q86 15 82 18Q70 16 61 19Q54 15 45 17Z" />
          <path fill="white" d="M48 10Q50 6 58 7Q64 1 77 4Q87 0 98 6Q105 5 109 9Q97 7 92 9Q81 5 73 8Q63 5 60 9ZM124 13Q132 10 136 14Q131 13 124 15Z" />
          <circle cx="3" cy="17" r="1.3"/><ellipse cx="192" cy="17" rx="4" ry="1.5"/><circle cx="201" cy="16" r="1"/>
        </svg>
        <svg class="snow-islet" viewBox="0 0 126 22" preserveAspectRatio="none">
          <path d="M9 18Q11 15 19 16Q24 12 31 14Q39 10 47 13Q51 8 60 9Q69 4 77 9Q85 8 89 12Q96 11 100 15Q112 14 116 18L93 18Q89 22 82 19L65 18Q49 21 42 18Z"/>
          <path d="M52 17Q58 13 66 15Q72 10 79 13Q86 11 91 17Q82 15 79 19Q64 17 52 17Z"/>
          <circle cx="4" cy="17" r="1"/><ellipse cx="122" cy="17" rx="2.7" ry="1.3"/>
        </svg>
        <svg class="snow-crest" viewBox="0 0 184 22" preserveAspectRatio="none">
          <path d="M12 18Q19 13 27 15Q30 11 39 12Q47 7 57 12Q61 10 68 13Q73 9 81 10Q84 6 91 7Q98 1 109 5Q117 2 124 7Q134 6 139 12Q144 10 150 14Q163 13 169 18L149 18Q143 21 137 18Q124 17 118 20Q113 22 110 19L74 18Q69 21 62 18L42 19Q37 21 32 18Z"/>
          <path d="M76 16Q81 12 90 14Q96 8 107 11Q117 9 124 13Q133 12 137 17Q125 15 116 18Q110 15 103 17Q95 14 76 16Z"/>
          <path fill="white" d="M86 9Q96 2 109 5Q117 2 124 7Q131 6 137 11Q128 8 119 10Q113 6 107 8Q95 6 86 9Z"/>
          <ellipse cx="5" cy="17" rx="3" ry="1.5"/><circle cx="176" cy="17" r="1.4"/>
        </svg>
      </div>
    </header>

    <slot name="active-filters">
      <ActiveFiltersStrip
        v-if="showActiveFiltersStrip"
        :types="stripTypes"
        :tags="searchSelectedTags ?? []"
        :scope-label="shouldShowScopeInStrip ? searchScopeLabel : null"
        :scope-mode="searchScopeMode ?? 'current'"
        :date-label="activeDateFilter"
        :favorites="activeFavoritesFilter"
        :chips="activeFilterChips"
        @remove-type="onStripRemoveType"
        @remove-tag="onStripRemoveTag"
        @remove-scope="emit('update:searchScopeMode', 'global')"
        @remove-date="emit('clear-date-filter')"
        @remove-favorites="emit('clear-favorites-filter')"
        @remove-chip="emit('remove-active-filter-chip', $event)"
        @reset-all="onResetAllFilters"
      />
    </slot>
    <WinterGarland v-if="winterVisible && !headroomHidden" class="headroom-garland" header />
  </div>
</template>

<script lang="ts">
import { shortcutKey, layoutShortcutsEnabled } from '../../utils/shortcutKey';
import type { DashboardSection } from '../../dashboard/navigation';

export interface ExplorerPathSegment {
  id: string;
  label: string;
  section?: DashboardSection;
  icon?: 'home' | 'qspace' | 'cloud' | 'folder' | 'album' | 'trash' | 'shared' | 'public' | 'interactive';
  current?: boolean;
}

export type HeadroomViewToggleMode = 'explorer' | 'album' | 'none';
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  ArrowLeft,
  ArrowUp,
  LayoutGrid,
  List,
  Menu,
  PanelLeft,
} from '@lucide/vue';
import {
  useExplorerLayoutPrefs,
  type AlbumViewMode,
  type ExplorerViewMode,
} from '../../composables/useExplorerLayoutPrefs';
import WinterGarland from './WinterGarland.vue';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { useI18n } from '../../composables/useI18n';
import ActiveFiltersStrip, { type ActiveFilterChip } from './ActiveFiltersStrip.vue';
import ExplorerInlineSearch, {
  type InlineSearchAlbum,
  type InlineSearchFolder,
  type InlineSearchItem,
  type InlineSearchScopeMode,
  type InlineSearchTypeFilter,
  type InlineSearchTypeOption,
} from './ExplorerInlineSearch.vue';

const { winterVisible } = useWinterTheme();
const props = withDefaults(defineProps<{
  headroomHidden?: boolean;
  elevated?: boolean;
  segments?: readonly ExplorerPathSegment[];
  editablePath?: string;
  viewMode?: ExplorerViewMode;
  albumViewMode?: AlbumViewMode;
  viewToggleMode?: HeadroomViewToggleMode;
  canGoBack?: boolean;
  canGoUp?: boolean;
  showNavArrows?: boolean;
  showExpandButton?: boolean;
  showMobileMenuButton?: boolean;
  androidApp?: boolean;
  pathError?: boolean;
  searchQuery?: string;
  searchInlineResultsMode?: boolean;
  searchScopeMode?: InlineSearchScopeMode;
  searchScopeLabel?: string | null;
  searchTypeFilter?: InlineSearchTypeFilter;
  searchSelectedTypes?: readonly string[];
  searchTypeOptions?: readonly InlineSearchTypeOption[];
  searchTags?: readonly string[];
  searchMlTags?: readonly string[];
  searchSelectedTags?: readonly string[];
  searchShowFilters?: boolean;
  searchExtraFilterCount?: number;
  searchFolders?: InlineSearchFolder[];
  searchAlbums?: InlineSearchAlbum[];
  searchItems?: InlineSearchItem[];
  searchPlaceholder?: string;
  searchLoading?: boolean;
  /** Render ActiveFiltersStrip below header automatically when any filter is active. */
  showActiveFiltersStrip?: boolean;
  /** Force showing scope chip in ActiveFiltersStrip even if no other filter is active. */
  showScopeInStrip?: boolean;
  activeDateFilter?: string | null;
  activeFavoritesFilter?: boolean;
  activeFilterChips?: readonly ActiveFilterChip[];
}>(), {
  headroomHidden: false,
  elevated: false,
  segments: () => [],
  editablePath: undefined,
  viewMode: undefined,
  albumViewMode: undefined,
  viewToggleMode: 'explorer',
  canGoBack: false,
  canGoUp: false,
  showNavArrows: true,
  showExpandButton: false,
  showMobileMenuButton: true,
  androidApp: false,
  pathError: false,
  searchQuery: '',
  searchInlineResultsMode: true,
  searchScopeMode: undefined,
  searchScopeLabel: null,
  searchTypeFilter: undefined,
  searchSelectedTypes: undefined,
  searchTypeOptions: undefined,
  searchTags: () => [],
  searchMlTags: () => [],
  searchSelectedTags: undefined,
  searchShowFilters: true,
  searchExtraFilterCount: 0,
  searchFolders: () => [],
  searchAlbums: () => [],
  searchItems: () => [],
  searchPlaceholder: '',
  searchLoading: false,
  showActiveFiltersStrip: true,
  showScopeInStrip: false,
  activeDateFilter: null,
  activeFavoritesFilter: false,
  activeFilterChips: () => [],
});

const emit = defineEmits<{
  'expand-sidebar': [];
  'open-mobile-sidebar': [];
  'go-back': [];
  'go-up': [];
  'update:viewMode': [mode: ExplorerViewMode];
  'update:albumViewMode': [mode: AlbumViewMode];
  'update:searchQuery': [value: string];
  'update:searchScopeMode': [mode: InlineSearchScopeMode];
  'update:searchTypeFilter': [filter: InlineSearchTypeFilter];
  'update:searchSelectedTypes': [types: string[]];
  'update:searchSelectedTags': [tags: string[]];
  'toggle-search-tag': [tag: string];
  'reset-search-filters': [];
  'clear-date-filter': [];
  'clear-favorites-filter': [];
  'remove-active-filter-chip': [chip: ActiveFilterChip];
  'select-search-folder': [folderId: string];
  'select-search-album': [albumId: string];
  'open-search-item': [item: InlineSearchItem];
  'select-search-tag': [tag: string];
  'search-submit': [query: string];
}>();

const { t } = useI18n();
const prefs = useExplorerLayoutPrefs();

const rootRef = ref<HTMLElement | null>(null);
const inlineSearchRef = ref<InstanceType<typeof ExplorerInlineSearch> | null>(null);

const resolvedViewMode = computed<ExplorerViewMode>(() => props.viewMode ?? prefs.viewMode.value);
const resolvedAlbumViewMode = computed<AlbumViewMode>(() => props.albumViewMode ?? prefs.albumView.value);

const stripTypes = computed<string[]>(() => {
  if (props.searchSelectedTypes && props.searchSelectedTypes.length > 0) {
    return props.searchSelectedTypes.filter((v) => v && v !== 'all');
  }
  if (props.searchTypeFilter && props.searchTypeFilter !== 'all') {
    return [props.searchTypeFilter];
  }
  return [];
});

const hasNonScopeFilters = computed(() => (
  stripTypes.value.length > 0
  || (props.searchSelectedTags?.length ?? 0) > 0
  || Boolean(props.activeDateFilter)
  || Boolean(props.activeFavoritesFilter)
  || (props.activeFilterChips?.length ?? 0) > 0
));

const shouldShowScopeInStrip = computed(() => (
  Boolean(props.searchScopeLabel)
  && props.searchScopeMode !== 'global'
  && (props.showScopeInStrip || hasNonScopeFilters.value)
));

const computedExtraFilterCount = computed(() => (
  (props.searchExtraFilterCount ?? 0)
  + (props.activeDateFilter ? 1 : 0)
  + (props.activeFavoritesFilter ? 1 : 0)
  + (props.activeFilterChips?.length ?? 0)
));

function onStripRemoveType(typeId: string) {
  if (props.searchSelectedTypes !== undefined) {
    const next = props.searchSelectedTypes.filter((tItem) => tItem !== typeId);
    emit('update:searchSelectedTypes', next);
    emit('update:searchTypeFilter', next.length === 1 ? (next[0] as InlineSearchTypeFilter) : 'all');
  } else {
    emit('update:searchTypeFilter', 'all');
  }
}

function onStripRemoveTag(tag: string) {
  emit('toggle-search-tag', tag);
  if (props.searchSelectedTags !== undefined) {
    emit(
      'update:searchSelectedTags',
      props.searchSelectedTags.filter((tItem) => tItem.trim().replace(/^#+/, '').toLowerCase() !== tag.toLowerCase()),
    );
  }
}

function onResetAllFilters() {
  emit('update:searchTypeFilter', 'all');
  emit('update:searchSelectedTypes', []);
  emit('update:searchSelectedTags', []);
  if (props.activeDateFilter) emit('clear-date-filter');
  if (props.activeFavoritesFilter) emit('clear-favorites-filter');
  emit('reset-search-filters');
}

function selectViewMode(mode: ExplorerViewMode) {
  if (props.viewMode === undefined) prefs.setViewMode(mode);
  emit('update:viewMode', mode);
}

function selectAlbumViewMode(mode: AlbumViewMode) {
  if (props.albumViewMode === undefined) prefs.setAlbumView(mode);
  emit('update:albumViewMode', mode);
}

function onWindowKeydown(event: KeyboardEvent) {
  if (layoutShortcutsEnabled() && (event.altKey || event.shiftKey || event.defaultPrevented)) return;
  if ((event.ctrlKey || event.metaKey) && (shortcutKey(event) === 'k' || (!layoutShortcutsEnabled() && event.code === 'KeyK'))) {
    event.preventDefault();
    void inlineSearchRef.value?.focus();
  }
}

// Keep --explorer-headroom-h synced on parent .dashboard-central-shell so .app-main top padding adapts
// automatically when ActiveFiltersStrip opens/closes while still leaving zero gap when .is-hidden.
let heightObserver: ResizeObserver | null = null;
function syncHeadroomHeightVar() {
  const el = rootRef.value;
  const host = el?.parentElement;
  if (!el || !host) return;
  const h = Math.round(el.offsetHeight || el.getBoundingClientRect().height || 0);
  if (h > 0) {
    host.style.setProperty('--explorer-headroom-h', `${h}px`);
  }
}

onMounted(() => {
  window.addEventListener('keydown', onWindowKeydown);
  void nextTick(syncHeadroomHeightVar);
  if (typeof ResizeObserver !== 'undefined' && rootRef.value) {
    heightObserver = new ResizeObserver(() => syncHeadroomHeightVar());
    heightObserver.observe(rootRef.value);
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown);
  heightObserver?.disconnect();
  heightObserver = null;
  rootRef.value?.parentElement?.style.removeProperty('--explorer-headroom-h');
});

defineExpose({
  focusSearch: () => inlineSearchRef.value?.focus(),
  openSearchFilters: () => inlineSearchRef.value?.openFilters?.(),
  closeSearchFilters: () => inlineSearchRef.value?.closeFilters?.(),
  toggleSearchFilters: () => inlineSearchRef.value?.toggleFilters?.(),
  isSearchFilterOpen: () => inlineSearchRef.value?.isFilterOpen?.() ?? false,
  isSearchPopoverOpen: () => inlineSearchRef.value?.isPopoverOpen?.() ?? false,
  handleSearchEscape: () => inlineSearchRef.value?.handleEscape?.() ?? false,
});
</script>

<style scoped>
/* Absolute anchors follow the expanding search without taking any flex space. */
.headroom-snow { display: none; }

@supports (left: anchor(--header-search right)) {
  .ws-header > :deep(.s2-wrap) { anchor-name: --header-search; }
  .explorer-headroom-controls { anchor-name: --header-actions; }

  .headroom-snow {
    display: block;
    position: absolute;
    pointer-events: none;
    left: calc(anchor(--header-search right, 100%) + 8px);
    right: calc(anchor(--header-actions left, 100%) + 8px);
    bottom: -4px;
    height: 22px;
    container-type: inline-size;
  }

  .headroom-snow svg {
    display: none;
    position: absolute;
    height: 100%;
    fill: url(#headroom-snow-shade);
    filter: drop-shadow(0 1px 1px #426a8e55);
  }

  @container (min-width: 98px) {
    .headroom-snow .snow-bank { display: block; width: min(100%, 270px); }
  }

  @container (min-width: 295px) {
    .headroom-snow .snow-bank { width: min(57%, 285px); }
    .headroom-snow .snow-crest { display: block; right: 0; width: min(41%, 225px); }
  }

  @container (min-width: 510px) {
    .headroom-snow .snow-bank { width: min(40%, 290px); left: 1%; }
    .headroom-snow .snow-islet { display: block; left: 44%; width: min(19%, 145px); }
    .headroom-snow .snow-crest { width: min(32%, 240px); right: 1%; }
  }
}

@media (prefers-reduced-motion: no-preference) {
  .headroom-snow {
    transition: opacity 360ms ease, scale 400ms ease;
    transform-origin: bottom;
  }

  html[data-winter-motion='leaving'] .headroom-snow {
    opacity: 0;
    scale: 1 .2;
  }
}

/* Anchor to the whole bar so the lights also clear the active filter chips. */
.headroom-garland {
  position: absolute;
  inset: 100% 0 auto;
  transform-origin: top;
  transform: scaleY(.74);
}

@media (max-width: 640px) {
  .headroom-garland { transform: scaleY(.62); }
}

.sb-expand-btn {
  display: inline-grid;
  flex: none;
}

.explorer-headroom-controls {
  margin-left: auto;
}
</style>
