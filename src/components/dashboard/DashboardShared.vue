<template>
  <section
    ref="rootEl"
    class="dash-section shared-feed"
    data-dashboard-view="shared"
    data-section="shared"
    data-shared-feed
    data-feed-view
    @click="sel.onBackgroundClick"
  >
    <div class="shared-head">
      <h2 class="shared-title">{{ t('sharedWithMe') }}</h2>
    </div>

    <div v-if="activeFilterChips.length" class="shared-active-filters" role="group" :aria-label="t('filters')" data-shared-active-filters>
      <button
        v-for="chip in activeFilterChips"
        :key="chip.key"
        type="button"
        class="shared-filter-chip"
        :data-shared-filter-chip="chip.key"
        @click="chip.remove()"
      >
        <span>{{ chip.label }}</span>
        <X :size="12" aria-hidden="true" />
      </button>
      <button type="button" class="shared-filter-reset" data-shared-filter-reset @click="resetFilters">
        {{ t('resetFilters') }}
      </button>
    </div>

    <FeedCurtain
      v-if="showSortBar || treeGroups.length"
      :row="showSortBar && (viewMode === 'table' || spacesLayout === 'tree')"
      :class="{ 'is-table': !showSortBar }"
      :root="rootEl"
      :groups="spacesLayout === 'tree' ? treeGroups : curtainGroups"
    >
      <PrioritySortBar
        v-if="showSortBar"
        :keys="sortKeys"
        :sort="state.sort"
        :dirs="resolvedDirs"
        :badges="badgeOptions"
        :active-badges="state.badges"
        :suppressed-badges="suppressed"
        :default-label="t('sharedSortDefault')"
        :badges-heading="t('sharedBadgesHeading')"
        :pill-prefix="t('photosSortPill')"
        force-visible
        @update:sort="setSort"
        @toggle-dir="toggleDir"
        @toggle-badge="toggleBadge"
        @reset="resetSort"
      />
    </FeedCurtain>

    <div v-if="loading && !items.length && !pendingItems.length" class="dash-loading" aria-busy="true">{{ t('loading') }}</div>

    <div v-else-if="loadError && !items.length && !pendingItems.length" class="dash-empty" role="alert" data-shared-error>
      {{ t('sharedLoadFailed') }}
      <button type="button" class="dash-empty-reset" @click="load">{{ t('retry') }}</button>
    </div>

    <template v-else>
      <SharedPendingInvites
        v-if="notificationsEnabled && visiblePending.length"
        :items="visiblePending"
        :view-mode="viewMode"
        :badges="state.badges"
        :show-author-filter="true"
        @accepted="onPendingAccepted"
        @declined="onPendingDeclined"
        @declined-all="onPendingDeclinedAll"
        @filter-owner="quickFilterOwner"
      />

      <div v-if="!items.length && !(notificationsEnabled && pendingItems.length)" class="shared-empty" data-shared-empty>
        <Inbox :size="28" aria-hidden="true" />
        <p>{{ t('sharedEmpty') }}</p>
      </div>

      <div v-else-if="items.length && !visible.length" class="dash-empty" data-shared-empty-filter>
        {{ t('noFilterMatches') }}
        <button type="button" class="dash-empty-reset" data-reset-filters @click="resetFilters">{{ t('resetFilters') }}</button>
      </div>

      <template v-else-if="items.length">
        <div v-if="spacesLayout === 'tree'" ref="treeRoot" data-shared-tree>
          <FeedTreeView
            v-if="viewMode === 'table'"
            :nodes="treeNodes"
            place-scope="shared"
            :selected-keys="sel.selection.value"
            :preview-of="treePreviewOf"
            :empty-text="t('noFilterMatches')"
            :expand-matches="Boolean(query.trim()) || activeFilterChips.length > 0"
            :columns="treeColumns"
            :cell-of="treeCellOf"
            :date-bucket-of="dateBucketOfNode"
            @groups="treeGroups = $event"
            @open="openNode"
            @update:selected-keys="sel.set"
            @node-contextmenu="onNodeMenu"
            @children-loaded="onChildrenLoaded"
          />
          <FeedTreeTiles
            v-else
            :nodes="treeNodes"
            place-scope="shared"
            :selected-keys="sel.selection.value"
            :preview-of="treePreviewOf"
            :empty-text="t('noFilterMatches')"
            :expand-matches="Boolean(query.trim()) || activeFilterChips.length > 0"
            :compare="nodeCompare"
            :grouper="nodeGrouper"
            @groups="treeGroups = $event"
            :root-label="t('sharedWithMe')"
            :tile-of="tileOfNode"
            @open="openNode"
            @update:selected-keys="sel.set"
            @node-contextmenu="onNodeMenu"
            @children-loaded="onChildrenLoaded"
            @filter-person="quickFilterOwner"
          >
            <template #tile-extra="{ node }">
              <button
                v-if="removableOfNode(node)"
                type="button"
                class="shared-remove"
                data-shared-remove
                @click.stop="removeItem(removableOfNode(node)!)"
              >{{ t('sharedRemove') }}</button>
            </template>
          </FeedTreeTiles>
          <FeedScrubber v-if="treeGroups.length > 1" :groups="treeScrubberGroups" :root="treeRoot" />
        </div>

        <div v-else ref="shellEl" class="feed-shell-body">
          <div class="feed-shell-main">
            <ExplorerTableView
              v-if="viewMode === 'table'"
              :rows="[]"
              :groups="tableGroups"
              :selected-keys="selectedRowKeys"
              :hide-source="!state.badges.includes('owner')"
              :hide-albums="!state.badges.includes('album')"
              :show-role="state.badges.includes('role')"
              :hide-type="!state.badges.includes('type')"
              :hide-modified="!state.badges.includes('date')"
              :hide-size="!state.badges.includes('size')"
              :source-heading="t('sharedOwnerColumn')"
              @update:selected-keys="onTableSelected"
              @contextmenu="onRowMenu"
              @open="openRow"
              @album-click="onAlbumClick"
              @row-pointerenter="(row, el, ev) => onItemEnter(row.raw as IncomingShareItem, el, ev)"
              @row-pointermove="(_row, el, ev) => onItemMove(el, ev)"
              @row-pointerleave="onItemLeave"
            >
              <template #group-head="{ group }">
                <span class="shared-table-group" :data-feed-group="group.key">
                  <span class="shared-group-title">{{ group.title }}</span>
                  <span class="shared-group-count">{{ group.count }}</span>
                </span>
              </template>
              <template v-if="notificationsEnabled" #source="{ row }">
                <span data-card-chip>
                  <AuthorContactPopover
                    v-if="ownerPerson(row.raw as IncomingShareItem)"
                    :person="ownerPerson(row.raw as IncomingShareItem)!"
                    :show-filter="true"
                    @filter-owner="quickFilterOwner"
                  />
                  <span v-else>—</span>
                </span>
              </template>
            </ExplorerTableView>

            <div v-else class="shared-groups">
              <section v-for="group in groups" :key="group.key" class="shared-group" :data-shared-group="group.key" :data-feed-group="group.key">
                <div v-if="group.title" class="feed-group-head">
                  <span class="shared-group-title">{{ group.title }}</span>
                  <span class="shared-group-count">{{ group.items.length }}</span>
                </div>
                <div class="dash-grid q-tile-grid" data-feed-grid="shared">
                  <FeedCard
                    v-for="item in group.items"
                    :key="`${item.key}::${group.key}`"
                    class="shared-card"
                    :class="{ 'is-unavailable': isClosed(item), 'is-just-added': justAddedKeys.has(item.key) }"
                    :aria-disabled="isClosed(item) ? 'true' : undefined"
                    :data-shared-item="item.key"
                    :select-key="selectKeyOf(item)"
                    :selected="sel.selected.value.has(selectKeyOf(item))"
                    :show-menu="sel.selection.value.length < 2"
                    :kind="kindOf(item)"
                    :title="item.title"
                    :parts="partsOf(item, group)"
                    :cover-urls="coversOfItem(item)"
                    :mime="item.mime"
                    :preview="isClosed(item) ? null : previewOf(item.key)"
                    :thumb-id="isClosed(item) ? null : item.targetId"
                    :version="item.updatedAt"
                    @click="sel.onClick($event, selectKeyOf(item), () => open(item))"
                    @dblclick="sel.onDblClick($event, () => open(item))"
                    @activate="open(item)"
                    @menu="onItemMenu($event, item)"
                    @preview-error="onPreviewError(previewSourceOf(item))"
                    @filter-person="quickFilterOwner"
                    @pointerenter="onItemEnter(item, $event.currentTarget as Element, $event)"
                    @pointermove="onItemPointerMove"
                    @pointerleave="onItemLeave"
                    @pointerdown="onItemPointerDown($event, item)"
                    @pointerup="sel.longPress.cancel"
                    @pointercancel="sel.longPress.cancel"
                  >
                    <button
                      v-if="isClosed(item) && item.canRemoveMount && item.mountId"
                      type="button"
                      class="shared-remove"
                      data-shared-remove
                      @click.stop="removeItem(item)"
                    >{{ t('sharedRemove') }}</button>
                  </FeedCard>
                </div>
              </section>
              <p v-if="truncated" class="shared-note">{{ t('sharedTruncated') }}</p>
            </div>
          </div>
          <FeedScrubber v-if="groups.length > 1" :groups="scrubberGroups" :root="shellEl" />
        </div>
      </template>
    </template>

    <ExplorerContextMenu
      :open="sel.menu.open"
      :x="sel.menu.x"
      :y="sel.menu.y"
      :items="menuItems"
      :can-open="Boolean(sel.menu.target?.openPath)"
      :can-open-new-tab="Boolean(sel.menu.target?.openPath)"
      :can-share="false"
      :can-album="Boolean(sel.menu.target?.addable)"
      :albums="menuSpaces"
      :can-favorite="false"
      :can-move="false"
      :can-rename="false"
      :can-download="Boolean(sel.menu.target?.fileId)"
      :can-delete="Boolean(sel.menu.target?.removable)"
      :delete-label="t('feedRemoveFromList')"
      @close="sel.menu.open = false"
      @open="onMenuOpen"
      @open-new-tab="openInNewTab(sel.menu.target?.openPath ?? null)"
      @add-to-album="(spaceId: string | undefined) => addTargets(spaceId, menuTargets())"
      @download="downloadTargets(menuTargets())"
      @delete="removeTargets(menuTargets())"
    />

    <FloatingMultiselectBar
      :count="sel.selection.value.length"
      :min-count="isCoarse ? 1 : 2"
      :compact="isCoarse"
      :contained="false"
      :pulse-token="sel.pulseToken.value"
      :can-move="false"
      :can-share="false"
      :can-favorite="false"
      :can-album="bulkAddable"
      :albums="bulkSpaces"
      :can-download="bulkDownloadable"
      :can-delete="bulkRemovable"
      :delete-label="t('feedRemoveFromList')"
      surface-test-id="shared-multiselect-bar"
      @add-to-album="(spaceId: string | undefined) => addTargets(spaceId, selectedTargets)"
      @download="downloadTargets(selectedTargets)"
      @delete="removeTargets(selectedTargets)"
      @clear="sel.clear"
      @close="sel.clear"
    />

    <SharedHoverTooltip ref="tooltipRef" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { CalendarDays, HardDrive, Inbox, KeyRound, Shapes, User, X } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { hubRefusalMessage } from '../../api/hub-errors';
import { formatFileSize } from '../../api/drive';
import { sharedMountsApi, type IncomingShareItem } from '../../api/sharedMounts';
import type { SpaceFeedType } from '../../api/spaces';
import { addToSpace, datePart, downloadFiles, openInNewTab, resolveTargetSpace, treeNodeAddable, treeNodePath, type FeedAddable, type TileMetaPart } from '../../composables/feedItemActions';
import { confirmDialog } from '../../composables/appDialog';
import { useCardPreviews, type CardPreviewSource } from '../../composables/useCardPreviews';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useFolderCovers } from '../../composables/useFolderCovers';
import { spaceAddPartialText, spaceAddReason, spaceCreatedEmptyText, type SpaceAddStep } from '../../composables/spaceAdd';
import { useI18n } from '../../composables/useI18n';
import {
  compareSharedNodes,
  defaultDir,
  feedTypeOf,
  dateBucket,
  filterIncoming,
  groupIncoming,
  dateBucket as incomingDateBucket,
  isClosed,
  SHARED_DATE_BUCKETS,
  SHARED_NO_ALBUM,
  SHARED_SORT_KEYS,
  suppressedBadges,
  useSharedView,
  type SharedDateBucket,
  type SharedDir,
  type SharedGroup,
  type SharedLabels,
  type SharedStatusFilter,
  type SharedViewState,
} from '../../composables/useSharedView';
import { useFeedSelection, useLoadedTreeNodes } from '../../composables/useFeedSelection';
import { useFeedTree, type FeedTreeRaw } from '../../composables/useFeedTree';
import { useSpaces } from '../../composables/useSpaces';
import { useToast } from '../../composables/useToast';
import { useTouchDevice } from '../../composables/useTouchDevice';
import { groupNodesAs, type FeedTreeNode, type NodeBucket, type NodeGrouper, type NodeGroupSummary } from '../../dashboard/feed-tree';
import { formatFileDateTime } from '../../dashboard/file-info';
import { formatDisplayName, formatPublicHandle, sanitizeInternalRoute } from '../../notifications/handleDisplay';
import { isNotificationsAndHandlesEnabled } from '../../notifications/notificationsFlag';
import { onIncomingMutated } from '../../notifications/useNotifications';
import { isSharedMountsEnabled } from '../../sharing/sharedMountsFlag';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import AuthorContactPopover, { type AuthorContactPerson } from '../sharing/AuthorContactPopover.vue';
import SharedHoverTooltip, { type SharedTooltipInfo } from '../sharing/SharedHoverTooltip.vue';
import SharedPendingInvites from '../sharing/SharedPendingInvites.vue';
import ExplorerContextMenu, { type ExplorerContextMenuItem } from './ExplorerContextMenu.vue';
import FeedCard from './FeedCard.vue';
import FeedCurtain from './FeedCurtain.vue';
import FeedScrubber from './FeedScrubber.vue';
import FeedTreeTiles, { type NodeTile } from './FeedTreeTiles.vue';
import FeedTreeView from './FeedTreeView.vue';
import FloatingMultiselectBar from './FloatingMultiselectBar.vue';
import ExplorerTableView, { type ExplorerTableGroup, type ExplorerTableRow } from './ExplorerTableView.vue';
import type { FeedFacetsBinding, SearchCustomFacetGroup } from './feedFacets';

const props = withDefaults(defineProps<{
  /** Search-bar text: filters the feed live (title / owner). */
  query?: string;
  selectedKeys?: readonly string[];
}>(), { query: '', selectedKeys: undefined });
const emit = defineEmits<{
  facets: [binding: FeedFacetsBinding | null];
  'update:selectedKeys': [keys: string[]];
  feedback: [kind: 'success' | 'error', message: string];
}>();

const router = useRouter();
const { t, locale } = useI18n();
const toast = useToast();
const { spaces, load: loadSpaces } = useSpaces();
const { viewMode, spacesLayout } = useExplorerLayoutPrefs();
const { isCoarse } = useTouchDevice();
const {
  state, setSort, toggleDir, toggleBadge, toggleType, toggleAlbum, toggleOwner, toggleRole, toggleDate, toggleStatus, quickFilterAlbum, quickFilterOwner, resetFilters, resetSort,
} = useSharedView();

const notificationsEnabled = computed(() => isNotificationsAndHandlesEnabled());
const items = ref<IncomingShareItem[]>([]);
const pendingItems = ref<IncomingShareItem[]>([]);
const justAddedKeys = ref(new Set<string>());
const loading = ref(false);
const loadError = ref(false);
const truncated = ref(false);
const tooltipRef = ref<InstanceType<typeof SharedHoverTooltip> | null>(null);
const rootEl = ref<HTMLElement | null>(null);
const shellEl = ref<HTMLElement | null>(null);

let unsubMutated: (() => void) | null = null;

let loadSeq = 0;
async function load() {
  if (!isSharedMountsEnabled()) return;
  // The latest answer wins: a slow earlier one must not bring back what was just removed.
  const seq = (loadSeq += 1);
  loading.value = true;
  loadError.value = false;
  try {
    const result = await sharedMountsApi.incoming();
    if (seq !== loadSeq) return;
    items.value = result.items;
    pendingItems.value = Array.isArray(result.pendingItems) ? result.pendingItems : [];
    truncated.value = Boolean(result.truncated);
  } catch {
    if (seq === loadSeq) loadError.value = true;
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

onMounted(() => {
  void load();
  if (isSharedMountsEnabled()) void loadSpaces();
  unsubMutated = onIncomingMutated(() => {
    void load();
  });
});

onBeforeUnmount(() => {
  emit('facets', null);
  unsubMutated?.();
  unsubMutated = null;
});

const labels = computed<SharedLabels>(() => ({
  noAlbum: t('sharedAlbumNone'),
  closed: t('sharedClosedGroup'),
  albumFallback: t('sharedSortAlbum'),
  roles: { editor: t('sharedRoleEditor'), contributor: t('sharedRoleContributor'), viewer: t('sharedRoleViewer') },
  types: {
    canva: t('spaceTypeCanva'), document: t('spaceTypeDocument'), book: t('spaceTypeBook'), image: t('spaceTypeImage'),
    video: t('spaceTypeVideo'), audio: t('spaceTypeAudio'), other: t('spaceTypeOther'),
  },
  dates: { week: t('sharedDateWeek'), month: t('sharedDateMonth'), earlier: t('sharedDateEarlier') },
}));

const albumsById = computed(() => new Map(spaces.value.map((space) => [space.id, { id: space.id, name: space.name }])));
const albumOptions = computed(() => spaces.value.map((space) => ({ id: space.id, name: space.name })));

const visible = computed(() => filterIncoming(items.value, state, props.query));
const visiblePending = computed(() => filterIncoming(pendingItems.value, state));
const groups = computed(() => groupIncoming(visible.value, state, albumsById.value, labels.value));
const scrubberGroups = computed(() => groups.value.map((group) => ({ key: group.key, label: group.title, count: group.items.length })));
const curtainGroups = computed(() => groups.value.map((group) => ({ key: group.key, title: group.title, count: group.items.length })));
const suppressed = computed(() => suppressedBadges(state));
const resolvedDirs = computed<Record<string, SharedDir>>(() => {
  const dirs: Record<string, SharedDir> = {};
  for (const key of SHARED_SORT_KEYS) dirs[key] = state.dirs[key] ?? defaultDir(key);
  return dirs;
});

const ownerNames = computed(() => new Map(ownerPeople.value.map((p) => [p.id, p.name ?? t('untitled')])));
const activeFilterChips = computed(() => {
  const chips: Array<{ key: string; label: string; remove: () => void }> = [];
  for (const type of state.filters.types) {
    chips.push({ key: `type:${type}`, label: labels.value.types[type], remove: () => toggleType(type) });
  }
  for (const albumId of state.filters.albums) {
    const label = albumId === SHARED_NO_ALBUM ? t('sharedAlbumNone') : (albumsById.value.get(albumId)?.name ?? albumId);
    chips.push({ key: `album:${albumId}`, label, remove: () => toggleAlbum(albumId) });
  }
  for (const ownerId of state.filters.owners) {
    chips.push({ key: `owner:${ownerId}`, label: ownerNames.value.get(ownerId) ?? ownerId, remove: () => toggleOwner(ownerId) });
  }
  for (const role of state.filters.roles) {
    chips.push({ key: `role:${role}`, label: labels.value.roles[role], remove: () => toggleRole(role) });
  }
  for (const bucket of state.filters.dates ?? []) {
    chips.push({ key: `date:${bucket}`, label: labels.value.dates[bucket], remove: () => toggleDate(bucket) });
  }
  for (const status of state.filters.status ?? []) {
    chips.push({ key: `status:${status}`, label: statusLabels.value[status], remove: () => toggleStatus(status) });
  }
  return chips;
});

const ownerPeople = computed(() => {
  const seen = new Map<string, { id: string; name: string | null }>();
  for (const item of [...items.value, ...pendingItems.value]) {
    if (item.owner.id && !seen.has(item.owner.id)) {
      seen.set(item.owner.id, { id: item.owner.id, name: formatDisplayName(item.owner, '') || item.owner.name });
    }
  }
  return [...seen.values()];
});
// The single filter button lives in the search bar: this feed hands it its own facets.
const FACET_TYPE_ORDER: SpaceFeedType[] = ['canva', 'document', 'book', 'image', 'video', 'audio', 'other'];
const FACET_ROLE_ORDER: Array<IncomingShareItem['role']> = ['editor', 'contributor', 'viewer'];
const statusLabels = computed<Record<SharedStatusFilter, string>>(() => ({ active: t('feedStatusActive'), closed: t('feedStatusClosed') }));

/**
 * One facet group: each option counted against the OTHER active facets; options that would
 * show nothing are hidden, and a group that cannot narrow anything is dropped.
 */
function facet(
  group: string,
  filter: keyof SharedViewState['filters'],
  label: string,
  candidates: ReadonlyArray<{ key: string; label: string }>,
  keysOf: (item: IncomingShareItem) => readonly string[],
): SearchCustomFacetGroup | null {
  const others = { ...state, filters: { ...state.filters, [filter]: [] } };
  const counts = new Map<string, number>();
  for (const item of filterIncoming(items.value, others, props.query)) {
    for (const key of keysOf(item)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const active = (state.filters[filter] ?? []) as readonly string[];
  const options = candidates
    .map((option) => ({ ...option, count: counts.get(option.key) ?? 0, active: active.includes(option.key) }))
    .filter((option) => option.count > 0 || option.active);
  if (!options.length || (options.length === 1 && !options[0]!.active)) return null;
  return { key: group, label, options };
}

const facetGroups = computed<SearchCustomFacetGroup[]>(() => [
  facet('spaces', 'albums', t('spaces'),
    [{ key: SHARED_NO_ALBUM, label: t('sharedAlbumNone') }, ...albumOptions.value.map((space) => ({ key: space.id, label: space.name }))],
    (item) => (item.albums.length ? item.albums.map((album) => album.id) : [SHARED_NO_ALBUM])),
  facet('owners', 'owners', t('sharedSortOwner'),
    ownerPeople.value.map((person) => ({ key: person.id, label: person.name ?? t('untitled') })),
    (item) => (item.owner.id ? [item.owner.id] : [])),
  facet('roles', 'roles', t('sharedSortRole'),
    FACET_ROLE_ORDER.map((role) => ({ key: role, label: labels.value.roles[role] })),
    (item) => [item.role]),
  facet('types', 'types', t('sharedSortType'),
    FACET_TYPE_ORDER.map((type) => ({ key: type, label: labels.value.types[type] })),
    (item) => [feedTypeOf(item)]),
  facet('dates', 'dates', t('feedDateFacet'),
    SHARED_DATE_BUCKETS.map((key) => ({ key, label: labels.value.dates[key] })),
    (item) => [dateBucket(item).key]),
  facet('status', 'status', t('feedStatusFacet'),
    (['active', 'closed'] as const).map((key) => ({ key, label: statusLabels.value[key] })),
    (item) => [isClosed(item) ? 'closed' : 'active']),
].filter((group): group is SearchCustomFacetGroup => group !== null));

function toggleFacet(groupKey: string, optionKey: string) {
  if (groupKey === 'spaces') toggleAlbum(optionKey);
  else if (groupKey === 'owners') toggleOwner(optionKey);
  else if (groupKey === 'roles') toggleRole(optionKey as IncomingShareItem['role']);
  else if (groupKey === 'types') toggleType(optionKey as SpaceFeedType);
  else if (groupKey === 'dates') toggleDate(optionKey as SharedDateBucket);
  else if (groupKey === 'status') toggleStatus(optionKey as SharedStatusFilter);
}

watch(
  [facetGroups, () => visible.value.length] as const,
  ([groups, results]) => emit('facets', { groups, toggle: toggleFacet, reset: resetFilters, results }),
  { immediate: true },
);

const sortKeys = computed(() => [
  { key: 'album', label: t('sharedSortAlbum'), icon: SpaceIcon, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'owner', label: t('sharedSortOwner'), icon: User, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'role', label: t('sharedSortRole'), icon: KeyRound, ascHint: t('sharedHintRoleAsc'), descHint: t('sharedHintRoleDesc') },
  { key: 'type', label: t('sharedSortType'), icon: Shapes, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'date', label: t('sharedSortDate'), icon: CalendarDays, ascHint: t('sharedHintDateAsc'), descHint: t('sharedHintDateDesc') },
]);
const badgeOptions = computed(() => [
  ...sortKeys.value.map(({ key, label, icon }) => ({ key, label, icon })),
  { key: 'size', label: t('sharedSortSize'), icon: HardDrive },
]);

const showBadge = (key: string) => state.badges.includes(key as never) && (key === 'album' || !(suppressed.value as string[]).includes(key));

function ownerDisplayName(item: IncomingShareItem): string {
  return formatDisplayName(item.owner, '');
}

function ownerPerson(item: IncomingShareItem): AuthorContactPerson | null {
  if (!item.owner?.id && !item.owner?.name && !item.owner?.handle && !item.owner?.telegramUsername) return null;
  return {
    id: item.owner.id,
    name: item.owner.name,
    handle: item.owner.handle,
    telegramUsername: item.owner.telegramUsername,
    isContact: item.owner.isContact,
  };
}

/** Under the Album grouping a card only lists the other albums it is also in. */
function albumChips(item: IncomingShareItem, group: SharedGroup) {
  const names = item.albums.map((album) => ({ id: album.id, name: albumsById.value.get(album.id)?.name ?? album.name }));
  return state.sort[0] === 'album' ? names.filter((album) => album.id !== group.key) : names;
}

function closedReason(item: IncomingShareItem): string {
  switch (item.status) {
    case 'expired': return t('sharedClosedExpired');
    case 'locked': return t('sharedClosedLocked');
    case 'deleted': return t('sharedClosedDeleted');
    default: return t('sharedClosedByOwner');
  }
}

const stampOf = (item: IncomingShareItem) => item.updatedAt ?? item.addedAt;

/** The quiet line of a tile: who it is from (why it is shut, when it is), then what «Отображать» adds. */
function partsOf(item: IncomingShareItem, group: SharedGroup | null): TileMetaPart[] {
  // Without groups («Папки») nothing is already said by a title.
  const shows = group ? showBadge : (key: string) => state.badges.includes(key as never);
  const closed = isClosed(item);
  const extra = (key: string, text: string): TileMetaPart => ({ key, text, extra: true });
  const person = notificationsEnabled.value ? ownerPerson(item) : null;
  const owner = ownerDisplayName(item);
  let parts: TileMetaPart[];
  if (closed) parts = [{ key: 'reason', text: closedReason(item), tone: 'danger', attrs: { 'data-shared-reason': '' } }];
  else if (shows('owner') && owner) {
    parts = person
      ? [{ key: 'owner', person, prefix: t('sharedFromOwner') }]
      : [{ key: 'owner', text: `${t('sharedFromOwner')} ${owner}` }];
    // A Space says who and when.
    if (item.targetType === 'space') parts.push(...datePart(stampOf(item), locale.value));
  } else parts = datePart(stampOf(item), locale.value);
  if (shows('album')) {
    for (const album of group ? albumChips(item, group) : []) {
      parts.push({ key: `a:${album.id}`, text: album.name, title: t('sharedFilterByAlbum'), extra: true, press: () => quickFilterAlbum(album.id), attrs: { 'data-shared-album-chip': '' } });
    }
    if (!item.albums.length && state.sort[0] !== 'album') parts.push(extra('album', t('sharedAlbumNone')));
  }
  if (shows('role') && !closed) parts.push(extra('role', labels.value.roles[item.role]));
  if (shows('type')) parts.push(extra('type', labels.value.types[feedTypeOf(item)]));
  if (shows('date') && !parts.some((part) => part.key === 'date')) parts.push(...datePart(stampOf(item), locale.value).map((part) => ({ ...part, extra: true })));
  if (shows('size') && item.sizeBytes) parts.push(extra('size', formatFileSize(item.sizeBytes)));
  return parts;
}

function buildTooltipInfo(item: IncomingShareItem): SharedTooltipInfo {
  const ownerName = ownerDisplayName(item);
  const ownerHandle = formatPublicHandle(item.owner);
  const ownerLabel = ownerName && ownerHandle && ownerName !== ownerHandle
    ? `${ownerName} (${ownerHandle})`
    : (ownerName || ownerHandle || undefined);
  const albumsLabel = item.albums.length
    ? item.albums.map((a) => albumsById.value.get(a.id)?.name ?? a.name).join(', ')
    : undefined;
  return {
    key: item.key,
    kind: item.kind,
    title: item.title,
    statusLabel: isClosed(item) ? closedReason(item) : t('sharedAcceptedStatus'),
    isClosed: isClosed(item),
    typeAndAccess: `${labels.value.types[feedTypeOf(item)]} · ${labels.value.roles[item.role]}`,
    sizeLabel: item.sizeBytes ? formatFileSize(item.sizeBytes) : undefined,
    ownerLabel,
    updatedLabel: formatFileDateTime(item.updatedAt ?? item.addedAt, locale.value) || undefined,
    albumsLabel,
  };
}

function onItemEnter(item: IncomingShareItem, el: Element | null, event: PointerEvent) {
  if (!notificationsEnabled.value) return;
  tooltipRef.value?.onTargetEnter(buildTooltipInfo(item), el, event);
}
function onItemMove(el: Element | null, event: PointerEvent) {
  if (!notificationsEnabled.value) return;
  tooltipRef.value?.onTargetMove(el, event);
}
function onItemLeave() {
  tooltipRef.value?.onTargetLeave();
}

function open(item: IncomingShareItem) {
  tooltipRef.value?.hide();
  const safeUrl = sanitizeInternalRoute(item.openUrl);
  if (isClosed(item) || !safeUrl) return;
  // The hub tells where it opens; the client never builds the path itself.
  void router.push(safeUrl);
}

async function removeItem(item: IncomingShareItem) {
  if (!item.mountId) return;
  try {
    await sharedMountsApi.remove(item.mountId);
    items.value = items.value.filter((other) => other.key !== item.key);
    toast.show(t('sharedRemoved'), 'success', 3500, { key: 'shared-remove' });
  } catch {
    toast.show(t('sharedRemoveFailed'), 'error', 3500, { key: 'shared-remove' });
  }
}

// ---- pictures --------------------------------------------------------------------------------

const { load: loadPreviews, previewOf, onError: onPreviewError } = useCardPreviews();
const previewSourceOf = (item: IncomingShareItem): CardPreviewSource => ({
  key: item.key,
  fileId: item.targetType === 'file' ? item.targetId : null,
  previewUrl: item.previewUrl,
  mime: item.mime,
});
watch(items, (list) => {
  void loadPreviews(list
    .filter((item) => !isClosed(item) && (item.targetType === 'file' || item.targetType === 'yandex_ref'))
    .map(previewSourceOf));
});

// ---- covers ----------------------------------------------------------------------------------

const { load: loadFolderCovers, coversOf } = useFolderCovers();
watch([items, viewMode], ([list, mode]) => mode !== 'table' && loadFolderCovers(list.filter((item) => !isClosed(item) && item.via !== 'link' && item.targetType === 'folder').map((item) => item.targetId)));
const coverIdsOfSpace = (spaceId: string) => spaces.value.find((space) => space.id === spaceId)?.coverFileIds?.slice(0, 4) ?? [];
watch([items, spaces], () => {
  void loadPreviews(items.value
    .filter((item) => !isClosed(item) && item.targetType === 'space')
    .flatMap((item) => coverIdsOfSpace(item.targetId).map((id) => ({ key: `cover:${id}`, fileId: id, previewUrl: null }))));
});
function coversOfItem(item: IncomingShareItem): string[] {
  if (isClosed(item)) return [];
  if (item.targetType === 'folder') return coversOf(item.targetId);
  return item.targetType === 'space' ? coverIdsOfSpace(item.targetId).flatMap((id) => previewOf(`cover:${id}`) ?? []) : [];
}

// ---- selection and actions -------------------------------------------------------------------

/** What the menu and the bulk bar can do with one object. */
interface Target {
  selectKey: string;
  name: string;
  kind: string;
  openPath: string | null;
  open: () => void;
  fileId: string | null;
  addable: { item: IncomingShareItem } | { part: FeedAddable } | null;
  inSpaces: string[];
  /** The incoming item that can be dropped from the list (the link, never the file). */
  removable: IncomingShareItem | null;
}

const selectKeyOf = (item: IncomingShareItem) => `feed:${item.key}`;
const kindOf = (item: IncomingShareItem) => (item.targetType === 'folder' || item.targetType === 'space' ? item.targetType : item.kind);

function targetOfItem(item: IncomingShareItem): Target {
  const active = !isClosed(item);
  return {
    selectKey: selectKeyOf(item),
    name: item.title,
    kind: kindOf(item),
    openPath: active ? sanitizeInternalRoute(item.openUrl) : null,
    open: () => open(item),
    fileId: active && item.targetType === 'file' ? item.targetId : null,
    // A saved link or a direct grant can be kept in the user's Spaces.
    addable: active && (item.mountId || item.via === 'grant') ? { item } : null,
    inSpaces: item.albums.map((album) => album.id),
    removable: item.canRemoveMount && item.mountId ? item : null,
  };
}

type SharedNodeRaw = FeedTreeRaw & { incoming?: IncomingShareItem };
type SharedNode = FeedTreeNode<SharedNodeRaw>;

function targetOfNode(node: SharedNode): Target | null {
  const raw = node.raw ?? {};
  if (raw.incoming) return targetOfItem(raw.incoming);
  const part = treeNodeAddable(node);
  const openPath = treeNodePath(node);
  if (!part && !openPath) return null;
  return {
    selectKey: node.selectKey ?? node.key, name: node.name, kind: node.kind, openPath,
    open: () => openNode(node),
    fileId: raw.item?.origin === 'qspace' && raw.item.kind === 'file' ? raw.item.id : null,
    addable: part ? { part } : null,
    inSpaces: [],
    removable: null,
  };
}

const itemsBySelectKey = computed(() => new Map(items.value.map((item) => [selectKeyOf(item), item])));
const { loaded: loadedNodes, remember } = useLoadedTreeNodes<SharedNodeRaw>();

const sel = useFeedSelection<Target>({
  selectedKeys: () => props.selectedKeys,
  onChange: (keys) => emit('update:selectedKeys', keys),
  order: () => groups.value.flatMap((group) => group.items.map(selectKeyOf)),
});
sel.pruneTo(() => (loading.value
  ? null
  : new Set([...visible.value.map(selectKeyOf), ...loadedNodes.keys()])));

const selectedTargets = computed<Target[]>(() => sel.selection.value.flatMap((key) => {
  const item = itemsBySelectKey.value.get(key);
  if (item) return [targetOfItem(item)];
  const node = loadedNodes.get(key);
  const target = node ? targetOfNode(node) : null;
  return target ? [target] : [];
}));
const allTargetsKnown = computed(() => selectedTargets.value.length > 0 && selectedTargets.value.length === sel.selection.value.length);
const bulkAddable = computed(() => allTargetsKnown.value && selectedTargets.value.every((target) => target.addable));
const bulkDownloadable = computed(() => allTargetsKnown.value && selectedTargets.value.every((target) => target.fileId));
const bulkRemovable = computed(() => allTargetsKnown.value && selectedTargets.value.every((target) => target.removable));

const spaceOptions = (skip: readonly string[]) => spaces.value
  .filter((space) => (space.role === undefined || space.role === 'owner' || space.role === 'editor') && !skip.includes(space.id))
  .map((space) => ({ id: space.id, name: space.name }));
const bulkSpaces = computed(() => spaceOptions([]));
const menuSpaces = computed(() => spaceOptions(sel.menu.target?.inSpaces ?? []));
const menuItems = computed<ExplorerContextMenuItem[]>(() => {
  const target = sel.menu.target;
  return target ? [{ key: target.selectKey, id: target.fileId, name: target.name, kind: target.kind }] : [];
});
const menuTargets = (): Target[] => (sel.menu.target ? [sel.menu.target] : []);

function onItemMenu(event: MouseEvent, item: IncomingShareItem) {
  onItemLeave();
  sel.openMenu(event, selectKeyOf(item), targetOfItem(item));
}
const onRowMenu = (event: MouseEvent, row: ExplorerTableRow) => onItemMenu(event, row.raw as IncomingShareItem);
function onNodeMenu(node: FeedTreeNode, event: MouseEvent) {
  const target = targetOfNode(node as SharedNode);
  if (target) sel.openMenu(event, node.selectKey ?? null, target);
}
function onItemPointerDown(event: PointerEvent, item: IncomingShareItem) {
  onItemLeave();
  sel.longPress.onPointerDown(event, selectKeyOf(item));
}
function onItemPointerMove(event: PointerEvent) {
  sel.longPress.onPointerMove(event);
  onItemMove(event.currentTarget as Element, event);
}
const onMenuOpen = () => sel.menu.target?.open();

/** Something did not go into the Space: what did, why the rest did not, and the lists again. */
async function reportRefused(result: { added: number; failed: number; error: unknown }, created: boolean) {
  const refusal = hubRefusalMessage(result.error);
  if (result.added) report('error', spaceAddPartialText(result.added, result.failed, spaceAddReason(result.error, t), t), true);
  else if (created) report('error', spaceCreatedEmptyText(spaceAddReason(result.error, t), t), true);
  else report('error', refusal ?? t('spaceActionFailed'), Boolean(refusal));
  if (result.added || created) await load();
}

/** `own`: said by the toast alone; the dashboard would repeat it under the same words. */
function report(kind: 'success' | 'error', message: string, own = false) {
  toast.show(message, kind, 3500, { key: 'shared-feed-action' });
  if (!own) emit('feedback', kind, message);
}

/** A shared object is kept in a Space through its mount; a direct grant gets one here. */
async function addTargets(spaceId: string | undefined, targets: readonly Target[]) {
  if (!targets.some((target) => target.addable)) return;
  try {
    const id = await resolveTargetSpace(spaceId, t);
    if (!id) return;
    const parts: FeedAddable[] = [];
    const mounts: SpaceAddStep[] = [];
    for (const { addable } of targets) {
      if (!addable) continue;
      if ('part' in addable) {
        parts.push(addable.part);
        continue;
      }
      const { item } = addable;
      const albumIds = [...new Set([...item.albums.map((album) => album.id), id])];
      mounts.push({ count: 1, run: () => (item.mountId
        ? sharedMountsApi.updateAlbums(item.mountId, { albumIds, inSharedWithMe: true })
        : sharedMountsApi.create({ targetType: item.targetType, targetId: item.targetId, albumIds, inSharedWithMe: true })) });
    }
    const result = await addToSpace(id, parts, mounts);
    if (result.failed) return await reportRefused(result, !spaceId);
    report('success', t('feedAddedToSpace'));
    await load();
  } catch (err) {
    report('error', hubRefusalMessage(err) ?? t('spaceActionFailed'));
  }
}

async function downloadTargets(targets: readonly Target[]) {
  try {
    await downloadFiles(targets.flatMap((target) => (target.fileId ? [{ fileId: target.fileId, name: target.name }] : [])));
  } catch {
    report('error', t('feedDownloadFailed'));
  }
}

async function removeTargets(targets: readonly Target[]) {
  const list = targets.flatMap((target) => (target.removable ? [target.removable] : []));
  if (!list.length) return;
  if (list.length > 1) {
    const confirmed = await confirmDialog({
      title: t('feedRemoveListTitle').replace('{n}', String(list.length)),
      confirmLabel: t('sharedRemove'),
      cancelLabel: t('cancel'),
      danger: true,
    });
    if (!confirmed) return;
  }
  for (const item of list) await removeItem(item);
}

// ---- tree ------------------------------------------------------------------------------------

const feedTree = useFeedTree();

function itemNode(item: IncomingShareItem, branch: string): SharedNode {
  const closed = isClosed(item);
  // Open by link only: the Drive has nothing to list, so it opens on the page of the link.
  const listed = !closed && item.via !== 'link';
  const isFolder = listed && item.targetType === 'folder';
  const isSpace = listed && item.targetType === 'space';
  return {
    key: `${branch}/${item.key}`,
    selectKey: selectKeyOf(item),
    kind: kindOf(item),
    name: item.title,
    mime: item.mime,
    isBranch: isFolder || isSpace,
    updatedAt: item.updatedAt ?? item.addedAt,
    sizeBytes: item.sizeBytes ?? null,
    meta: closed ? closedReason(item) : labels.value.roles[item.role],
    disabled: closed,
    loadChildren: isFolder
      ? () => feedTree.qspaceFolderChildren(item.targetId)
      : isSpace ? () => feedTree.spaceChildren(item.targetId) : undefined,
    raw: { incoming: item },
  };
}

const treeNodes = computed<SharedNode[]>(() => {
  const owners = new Map<string, { name: string; items: IncomingShareItem[] }>();
  for (const item of visible.value) {
    const id = item.owner.id ?? `name:${item.owner.name ?? ''}`;
    let entry = owners.get(id);
    if (!entry) owners.set(id, (entry = { name: ownerDisplayName(item) || t('untitled'), items: [] }));
    entry.items.push(item);
  }
  return [...owners.entries()]
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'ru', { sensitivity: 'base' }))
    .map(([id, owner]) => ({
      key: `owner:${id}`,
      heap: true,
      kind: 'folder',
      name: owner.name,
      isBranch: true,
      count: owner.items.length,
      children: owner.items.map((item) => itemNode(item, `owner:${id}`)),
      raw: {},
    }));
});

const nodeCompare = computed(() => {
  const snapshot = { ...state, sort: [...state.sort], dirs: { ...state.dirs } };
  return (a: FeedTreeNode, b: FeedTreeNode) => compareSharedNodes(a, b, snapshot);
});

const treeRoot = ref<HTMLElement | null>(null);
const treeGroups = ref<NodeGroupSummary[]>([]);
const treeScrubberGroups = computed(() => treeGroups.value.map((group) => ({ key: group.key, label: group.title, count: group.count })));
function dateBucketOfNode(node: FeedTreeNode): NodeBucket {
  const { key } = incomingDateBucket({ updatedAt: node.updatedAt ?? '' } as IncomingShareItem);
  return { key, title: labels.value.dates[key] };
}
/**
 * «Папки» as tiles group a level, folders and files alike, as the feed does. Inside a shared
 * folder there is no access of its own to group by, so there the first of the date and type keys
 * applies. By type the folders are a group of their own kind (the feed calls them «Другое»).
 */
const nodeGrouper = computed<NodeGrouper>(() => {
  const snapshot = { ...state, sort: [...state.sort], dirs: { ...state.dirs } };
  const spaceRefs = albumsById.value;
  const names = labels.value;
  const foldersTitle = t('driveFolders');
  return (nodes) => {
    const incoming = nodes.map((node) => (node as SharedNode).raw?.incoming);
    const shares = incoming.every(Boolean);
    const sort = shares ? snapshot.sort : snapshot.sort.filter((key) => key === 'date' || key === 'type');
    if (!sort.length) return null;
    const byType = sort[0] === 'type';
    const folders = byType ? nodes.filter((node) => node.kind === 'folder') : [];
    const rest = byType ? nodes.filter((node) => node.kind !== 'folder') : nodes;
    const items = rest.map((node) => (node as SharedNode).raw?.incoming ?? ({
      key: node.key, title: node.name, targetType: node.kind, mime: node.mime, updatedAt: node.updatedAt ?? '',
      addedAt: '', status: 'active', role: 'viewer', owner: {}, albums: [],
    }) as unknown as IncomingShareItem);
    const groups = groupNodesAs(rest, items, (list) => groupIncoming(list, { ...snapshot, sort }, spaceRefs, names));
    return folders.length ? [{ key: 'folders', title: foldersTitle, nodes: folders }, ...groups] : groups;
  };
});
const treeColumns = computed(() => [
  { key: 'role', label: t('explorerColRole') },
  { key: 'owner', label: t('sharedSortOwner') },
]);
function treeCellOf(node: FeedTreeNode, key: string): string {
  const incoming = (node as SharedNode).raw?.incoming;
  if (!incoming) return '';
  if (key === 'owner') return ownerDisplayName(incoming) ?? '';
  return isClosed(incoming) ? closedReason(incoming) : labels.value.roles[incoming.role];
}
/** The folder table is sorted by its own headings. */
const showSortBar = computed(() => !(viewMode.value === 'table' && spacesLayout.value === 'tree'));

function tileOfNode(node: FeedTreeNode): NodeTile {
  const incoming = (node as SharedNode).raw?.incoming;
  if (!incoming) return {};
  return {
    parts: partsOf(incoming, null),
    coverUrls: coversOfItem(incoming),
    folderId: null,
    thumbId: isClosed(incoming) ? null : incoming.targetId,
    version: incoming.updatedAt,
    attrs: { 'data-shared-item': incoming.key },
  };
}
/** A shut link the list can drop, as on the feed's tiles. */
function removableOfNode(node: FeedTreeNode): IncomingShareItem | null {
  const incoming = (node as SharedNode).raw?.incoming;
  return incoming && isClosed(incoming) && incoming.canRemoveMount && incoming.mountId ? incoming : null;
}

function onChildrenLoaded(nodes: FeedTreeNode[]) {
  const list = nodes as SharedNode[];
  remember(list);
  void loadPreviews(list.flatMap((node) => (node.raw?.item?.origin === 'qspace' && node.raw.item.kind === 'file'
    ? [{ key: node.key, fileId: node.raw.item.id, previewUrl: node.raw.item.previewUrl, mime: node.raw.item.mime }]
    : [])));
}

function treePreviewOf(node: FeedTreeNode): string | null {
  const incoming = (node as SharedNode).raw?.incoming;
  if (incoming) return isClosed(incoming) ? null : previewOf(incoming.key);
  return previewOf(node.key) ?? node.previewUrl ?? null;
}

function openNode(node: FeedTreeNode) {
  const incoming = (node as SharedNode).raw?.incoming;
  if (incoming) return open(incoming);
  const path = treeNodePath(node as SharedNode);
  if (path) void router.push(path);
}

function onPendingAccepted(item: IncomingShareItem) {
  pendingItems.value = pendingItems.value.filter((p) => p.key !== item.key);
  const next = new Set(justAddedKeys.value);
  next.add(item.key);
  justAddedKeys.value = next;
  setTimeout(() => {
    const trimmed = new Set(justAddedKeys.value);
    trimmed.delete(item.key);
    justAddedKeys.value = trimmed;
  }, 600);
}

function onPendingDeclined(item: IncomingShareItem) {
  pendingItems.value = pendingItems.value.filter((p) => p.key !== item.key);
}

function onPendingDeclinedAll(keys: string[]) {
  const dropped = new Set(keys);
  pendingItems.value = pendingItems.value.filter((p) => !dropped.has(p.key));
}

// Table: the global «Плитки / Таблица» switch.
const tableGroups = computed<ExplorerTableGroup<IncomingShareItem>[]>(() => groups.value.map((group) => ({
  key: group.key,
  title: group.title,
  count: group.items.length,
  rows: group.items.map((item): ExplorerTableRow<IncomingShareItem> => ({
    key: `${item.key}::${group.key}`,
    id: item.key,
    kind: item.kind,
    name: item.title,
    updatedAt: item.updatedAt ?? item.addedAt,
    typeLabel: isClosed(item) ? closedReason(item) : labels.value.types[feedTypeOf(item)],
    sizeBytes: item.sizeBytes ?? null,
    roleLabel: isClosed(item) ? closedReason(item) : labels.value.roles[item.role],
    sourceLabel: ownerDisplayName(item),
    albumNames: item.albums.map((album) => ({ id: album.id, name: albumsById.value.get(album.id)?.name ?? album.name })),
    raw: item,
  })),
})));
const openRow = (row: ExplorerTableRow) => open(row.raw as IncomingShareItem);

const allRows = computed(() => tableGroups.value.flatMap((group) => group.rows));
const selectedRowKeys = computed(() => allRows.value.filter((row) => sel.selected.value.has(`feed:${row.id}`)).map((row) => row.key));
const onTableSelected = (rowKeys: string[]) => sel.setFromRows(rowKeys, selectedRowKeys.value, (rowKey) => `feed:${rowKey.slice(0, rowKey.lastIndexOf('::'))}`);
const onAlbumClick = (idOrName: string) => quickFilterAlbum(idOrName);

defineExpose({ load });
</script>

<style scoped src="./feed-shell.css"></style>

<style scoped>
.shared-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 12px;
}
.shared-title { margin: 0; font-size: 18px; }
.shared-active-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 12px;
}
.shared-filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 26px;
  padding: 2px 10px;
  border: 1px solid var(--ui-glass-accent-border, var(--ui-border));
  border-radius: 999px;
  background: var(--ui-glass-accent-bg, var(--ui-surface-subtle));
  color: var(--ui-glass-accent-text, var(--ui-text));
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.shared-filter-reset {
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  padding: 2px 6px;
}
.shared-filter-reset:hover { color: var(--ui-text); text-decoration: underline; }
.shared-groups { display: grid; gap: 18px; }
.shared-group-title { min-width: 0; overflow: hidden; color: var(--ui-text); font-size: 16px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.shared-group-count { color: var(--ui-text-muted); font-size: 12.5px; }
.shared-table-group { display: flex; align-items: center; gap: 8px; min-width: 0; }
.shared-card.is-unavailable { cursor: default; opacity: 0.62; }
.shared-card.is-just-added {
  outline: 2px solid var(--ui-glass-accent-border);
  outline-offset: 2px;
  animation: shared-card-in 240ms cubic-bezier(0.23, 1, 0.32, 1) both;
}
/* Over a shut tile, opposite its menu button. */
.shared-remove {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 4;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  border-radius: 999px;
  background: var(--ui-surface-elevated);
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.shared-empty { display: grid; justify-items: center; gap: 8px; padding: 48px 16px; color: var(--ui-text-muted); text-align: center; }
.shared-empty p { max-width: 420px; margin: 0; font-size: 14px; }
.shared-note { margin: 0; color: var(--ui-text-muted); font-size: 12.5px; }
@keyframes shared-card-in {
  from { opacity: 0; transform: scale(0.95) translateY(-6px); filter: blur(2px); }
  to { opacity: 1; transform: scale(1) translateY(0); filter: blur(0); }
}
@media (pointer: coarse) {
  .shared-remove { min-height: 44px; }
  .shared-filter-chip,
  .shared-filter-reset { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .shared-card.is-just-added { animation: none; }
}
</style>
