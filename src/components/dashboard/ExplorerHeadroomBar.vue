<template>
  <div
    ref="rootRef"
    class="top-chrome explorer-headroom"
    :class="{ 'is-hidden': headroomHidden, 'is-elevated': elevated, 'is-android-app': androidApp }"
    data-headroom-bar
  >
    <header class="ws-header" :class="{ 'is-mobile-search-expanded': mobileSearchExpanded }">
      <!-- On a phone the menu and the search share one plate, and the plate becomes the search field. -->
      <div class="m-capsule">
      <button
        v-if="showExpandButton"
        type="button"
        class="icon-btn sb-expand-btn"
        :aria-label="labelWithUnread(t('expandSidebar'))"
        :title="t('expandSidebar')"
        data-sidebar-expand-btn
        @click="emit('expand-sidebar')"
      >
        <PanelLeft :size="16" aria-hidden="true" />
        <span v-if="hasUnread" class="unread-dot" aria-hidden="true" data-unread-dot></span>
      </button>

      <button
        v-if="showMobileMenuButton"
        type="button"
        class="icon-btn mobile-menu-btn dashboard-mobile-sidebar-open"
        :aria-label="labelWithUnread(t('openNavigation'))"
        :title="t('openNavigation')"
        data-mobile-menu-trigger
        @click="emit('open-mobile-sidebar')"
      >
        <Menu :size="18" aria-hidden="true" />
        <span v-if="hasUnread" class="unread-dot" aria-hidden="true" data-unread-dot></span>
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
          :aria-label="t('navUp')"
          :title="t('navUp')"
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
        :tag-options="searchTagOptions"
        :tags="searchTags"
        :ml-tags="searchMlTags"
        :selected-tags="searchSelectedTags"
        :current-scope-count="searchCurrentScopeCount"
        :global-scope-count="searchGlobalScopeCount"
        :total-matched-count="searchResultsCount"
        :mobile-expanded="mobileSearchExpanded"
        :show-filters="searchShowFilters"
        :extra-filter-count="computedExtraFilterCount"
        :custom-facet-groups="searchCustomFacetGroups"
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
        @update:mobile-expanded="mobileSearchExpanded = $event"
        @toggle-tag="emit('toggle-search-tag', $event)"
        @reset-filters="onResetAllFilters"
        @toggle-custom-facet="(groupKey, optionKey) => emit('toggle-search-facet', groupKey, optionKey)"
        @select-folder="emit('select-search-folder', $event)"
        @select-album="emit('select-search-album', $event)"
        @open-item="emit('open-search-item', $event)"
        @select-tag="emit('select-search-tag', $event)"
        @submit="emit('search-submit', $event)"
      />
      </div>

      <!-- Between the two plates of a phone's bar: who the folder belongs to. -->
      <slot name="center" />

      <div class="explorer-headroom-controls" data-headroom-controls>
        <slot name="filters" />

        <slot name="actions" />

        <!-- Tiles or a table: how objects look. What is shown (feed / folders) is the button beside it. -->
        <div v-if="viewToggleMode === 'explorer'" class="view-seg" role="group" :aria-label="t('explorerViewLabel')" :data-current-view-mode="resolvedViewMode">
          <span class="view-seg-thumb" :class="{ 'is-second': resolvedViewMode === 'table' }" aria-hidden="true"></span>
          <button
            v-for="option in viewOptions"
            :key="option.mode"
            type="button"
            class="icon-btn view-seg-btn"
            :class="{ 'is-on': resolvedViewMode === option.mode }"
            :aria-label="t(option.label)"
            :aria-pressed="resolvedViewMode === option.mode"
            :title="t(option.label)"
            :data-view-mode="option.mode"
            :data-explorer-view-toggle="resolvedViewMode === option.mode ? undefined : ''"
            :data-view-toggle="resolvedViewMode === option.mode ? undefined : option.mode"
            @click="resolvedViewMode !== option.mode && selectViewMode(option.mode)"
          >
            <component :is="option.icon" :size="18" aria-hidden="true" />
          </button>
        </div>

        <button
          v-else-if="viewToggleMode === 'album'"
          type="button"
          class="icon-btn view-mode-toggle-btn"
          :aria-label="albumViewToggleLabel"
          :aria-pressed="resolvedAlbumViewMode === 'table'"
          :title="albumViewToggleLabel"
          data-album-view-toggle
          :data-album-view-mode="resolvedAlbumViewMode"
          @click="toggleAlbumViewMode"
        >
          <List v-if="resolvedAlbumViewMode === 'feed'" :size="18" aria-hidden="true" />
          <LayoutGrid v-else :size="18" aria-hidden="true" />
        </button>

        <slot name="right" />
      </div>
      <div class="headroom-snow" data-winter-snowdrift="bottom" aria-hidden="true"></div>
    </header>

    <slot name="active-filters">
      <ActiveFiltersStrip
        v-if="showActiveFiltersStrip && !searchCustomFacetGroups?.length"
        :types="stripTypes"
        :tags="searchSelectedTags ?? []"
        :scope-label="searchScopeLabel"
        :scope-mode="searchScopeMode ?? 'current'"
        :can-scope-current="canScopeCurrentInStrip"
        :search-active="isSearchActiveInStrip"
        :results-count="searchResultsCount"
        :date-label="activeDateFilter"
        :favorites="activeFavoritesFilter"
        :chips="activeFilterChips"
        @remove-type="onStripRemoveType"
        @remove-tag="onStripRemoveTag"
        @update:scope-mode="emit('update:searchScopeMode', $event)"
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
import { useUnreadDot } from '../../notifications/useUnreadDot';
import type { SearchCustomFacetGroup } from './feedFacets';
import ActiveFiltersStrip, { formatScopeDisplayLabel, type ActiveFilterChip } from './ActiveFiltersStrip.vue';
import ExplorerInlineSearch, {
  type InlineSearchAlbum,
  type InlineSearchFolder,
  type InlineSearchItem,
  type InlineSearchScopeMode,
  type InlineSearchTagOption,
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
  searchTagOptions?: readonly InlineSearchTagOption[];
  searchTags?: readonly string[];
  searchMlTags?: readonly string[];
  searchSelectedTags?: readonly string[];
  searchCurrentScopeCount?: number | null;
  searchGlobalScopeCount?: number | null;
  searchResultsCount?: number | null;
  searchShowFilters?: boolean;
  searchExtraFilterCount?: number;
  /** Feed-specific facets (replace Drive scope/type/tag filters in the single search-bar filter popover). */
  searchCustomFacetGroups?: readonly SearchCustomFacetGroup[];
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
  searchTagOptions: undefined,
  searchTags: () => [],
  searchMlTags: () => [],
  searchSelectedTags: undefined,
  searchCurrentScopeCount: null,
  searchGlobalScopeCount: null,
  searchResultsCount: null,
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
  'toggle-search-facet': [groupKey: string, optionKey: string];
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
const { hasUnread, labelWithUnread } = useUnreadDot();

const rootRef = ref<HTMLElement | null>(null);
const inlineSearchRef = ref<InstanceType<typeof ExplorerInlineSearch> | null>(null);
const mobileSearchExpanded = ref(false);

const resolvedViewMode = computed<ExplorerViewMode>(() => props.viewMode ?? prefs.viewMode.value);
const resolvedAlbumViewMode = computed<AlbumViewMode>(() => props.albumViewMode ?? prefs.albumView.value);
const viewOptions = [
  { mode: 'grid', label: 'explorerGridView', icon: LayoutGrid },
  { mode: 'table', label: 'explorerTableView', icon: List },
] as const;
const nextAlbumViewMode = computed<AlbumViewMode>(() => (resolvedAlbumViewMode.value === 'feed' ? 'table' : 'feed'));
const albumViewToggleLabel = computed(() => (
  resolvedAlbumViewMode.value === 'feed' ? t('explorerTableView') : t('explorerFeedView')
));

const stripTypes = computed<string[]>(() => {
  if (props.searchSelectedTypes && props.searchSelectedTypes.length > 0) {
    return props.searchSelectedTypes.filter((v) => v && v !== 'all');
  }
  if (props.searchTypeFilter && props.searchTypeFilter !== 'all') {
    return [props.searchTypeFilter];
  }
  return [];
});

const canScopeCurrentInStrip = computed(() => Boolean(formatScopeDisplayLabel(props.searchScopeLabel)));

const isSearchActiveInStrip = computed(() => (
  Boolean(props.searchQuery?.trim())
  || Boolean(props.showScopeInStrip)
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
  if (props.searchCustomFacetGroups?.length) {
    emit('reset-search-filters');
    return;
  }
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

function toggleAlbumViewMode() {
  selectAlbumViewMode(nextAlbumViewMode.value);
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
  .ws-header :deep(.s2-wrap) { anchor-name: --header-search; }
  .explorer-headroom-controls { anchor-name: --header-actions; }

  .headroom-snow {
    display: block;
    position: absolute;
    pointer-events: none;
    left: calc(anchor(--header-search right, 100%) + 8px);
    right: calc(anchor(--header-actions left, 100%) + 8px);
    bottom: -4px;
    height: 22px;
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

.view-mode-toggle-btn {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  min-width: 34px;
  min-height: 34px;
  padding: 0;
  border-radius: 10px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  box-shadow: var(--ui-glass-inset-highlight);
  color: var(--explorer-text-2, var(--ui-text-secondary));
  cursor: pointer;
  flex: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.12s ease;
}

.view-mode-toggle-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.view-mode-toggle-btn:active {
  transform: scale(0.94);
}

@media (max-width: 768px), (pointer: coarse) {
  .sb-expand-btn {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 999px;
    border: 1px solid var(--ui-glass-border);
    background: var(--ui-glass-btn-bg);
    box-shadow: var(--ui-glass-inset-highlight);
    color: var(--ui-text);
  }

  .view-mode-toggle-btn {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 999px;
    color: var(--ui-text);
  }
}

@media (prefers-reduced-motion: reduce) {
  .view-mode-toggle-btn {
    transition: none;
  }
}

.view-seg {
  position: relative;
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
  flex: none;
  padding: 2px;
  border-radius: 10px;
  background: var(--ui-glass-btn-bg);
  box-shadow: inset 0 0 0 1px var(--ui-glass-border);
}
.view-seg-thumb {
  position: absolute;
  inset: 2px auto 2px 2px;
  width: calc(50% - 2px);
  border-radius: 8px;
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  box-shadow: inset 0 0 0 1px var(--ui-glass-accent-border);
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}
.view-seg-thumb.is-second { transform: translateX(100%); }
.view-seg > .view-seg-btn {
  position: relative;
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  color: var(--ui-text-secondary);
}
.view-seg > .view-seg-btn.is-on { color: var(--ui-glass-accent-text); }
/* A phone has room for one button: it shows the other view, as before. */
@media (max-width: 768px), (pointer: coarse) {
  .view-seg { display: contents; }
  .view-seg-thumb,
  .view-seg > .view-seg-btn.is-on { display: none; }
  .view-seg > .view-seg-btn {
    border-color: var(--ui-glass-border);
    background: var(--ui-glass-btn-bg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .view-seg-thumb { transition: none; }
}
</style>
