<template>
  <section
    ref="rootEl"
    class="dash-section shared-feed spov"
    data-dashboard-view="spaces"
    data-spaces-overview
    data-feed-view
    @click="sel.onBackgroundClick"
  >
    <div class="spov-head">
      <h2 class="spov-title">{{ t('spacesTab') }}</h2>
      <div class="spov-controls">
        <button type="button" class="spov-create" data-testid="spaces-create" @click="emit('create-space')">
          <Plus :size="15" aria-hidden="true" />
          <span>{{ t('spovCreate') }}</span>
        </button>
        <PrioritySortBar
          :keys="sortKeys"
          :sort="state.sort"
          :dirs="resolvedDirs"
          :badges="badgeOptions"
          :active-badges="state.badges"
          :suppressed-badges="suppressed"
          :default-label="t('sharedSortDefault')"
          :badges-heading="t('sharedBadgesHeading')"
          force-visible
          @update:sort="setSort"
          @toggle-dir="toggleDir"
          @toggle-badge="toggleBadge"
          @reset="resetSort"
        />
      </div>
    </div>

    <div v-if="activeFilterChips.length" class="spov-active-filters" role="group" :aria-label="t('filters')" data-spaces-active-filters>
      <button
        v-for="chip in activeFilterChips"
        :key="chip.key"
        type="button"
        class="spov-filter-chip"
        :data-spaces-filter-chip="chip.key"
        @click="chip.remove()"
      >
        <span>{{ chip.label }}</span>
        <X :size="12" aria-hidden="true" />
      </button>
      <button type="button" class="spov-filter-reset" data-spaces-filter-reset @click="resetFilters">{{ t('resetFilters') }}</button>
    </div>

    <div v-if="loading && !items.length && !spaces.length" class="dash-loading" aria-busy="true">{{ t('loading') }}</div>

    <div v-else-if="loadError && !items.length && !spaces.length" class="dash-empty" role="alert" data-spaces-error>
      {{ t('spovLoadFailed') }}
      <button type="button" class="dash-empty-reset" @click="load">{{ t('retry') }}</button>
    </div>

    <template v-else>
      <div v-if="!items.length && !ownSpaces.length" class="spov-empty" data-spaces-empty>
        <Inbox :size="28" aria-hidden="true" />
        <p>{{ t('spovEmpty') }}</p>
        <button type="button" class="spov-create" data-spaces-empty-create @click="emit('create-space')">
          <Plus :size="15" aria-hidden="true" />
          <span>{{ t('spovCreate') }}</span>
        </button>
      </div>

      <div v-else-if="items.length && !visible.length" class="dash-empty" data-spaces-empty-filter>
        {{ t('noFilterMatches') }}
        <button type="button" class="dash-empty-reset" data-reset-filters @click="resetFilters">{{ t('resetFilters') }}</button>
      </div>

      <template v-else>
        <div v-if="spacesLayout === 'tree'" data-spaces-tree>
          <FeedTreeView
            v-if="viewMode === 'table'"
            :nodes="treeNodes"
            :selected-keys="sel.selection.value"
            :preview-of="treePreviewOf"
            :empty-text="t('noFilterMatches')"
            :expand-matches="narrowed"
            :compare="nodeCompare"
            @open="openNode"
            @update:selected-keys="sel.set"
            @node-contextmenu="onNodeMenu"
            @children-loaded="onChildrenLoaded"
          />
          <FeedTreeTiles
            v-else
            :nodes="treeNodes"
            :selected-keys="sel.selection.value"
            :preview-of="treePreviewOf"
            :empty-text="t('noFilterMatches')"
            :expand-matches="narrowed"
            :compare="nodeCompare"
            :root-label="t('spacesTab')"
            :tile-of="tileOfNode"
            @open="openNode"
            @update:selected-keys="sel.set"
            @node-contextmenu="onNodeMenu"
            @children-loaded="onChildrenLoaded"
            @filter-person="quickFilterRecipient"
          />
        </div>

        <div v-else ref="shellEl" class="feed-shell-body">
          <div class="feed-shell-main">
            <div v-if="!groups.length" class="dash-empty" data-spaces-empty-groups>{{ t('spovSpaceEmpty') }}</div>

            <ExplorerTableView
              v-else-if="viewMode === 'table'"
              :rows="[]"
              :groups="tableGroups"
              :selected-keys="selectedRowKeys"
              :hide-source="!showColumn('recipient')"
              :hide-albums="!showColumn('space')"
              :show-role="showColumn('access')"
              :role-heading="t('spovSortAccess')"
              :hide-type="!showColumn('type')"
              :hide-modified="!showColumn('date')"
              :hide-size="!showColumn('size')"
              :source-heading="t('spovRecipientColumn')"
              :empty-text="t('spovSpaceEmpty')"
              @update:selected-keys="onTableSelected"
              @contextmenu="onRowMenu"
              @open="openRow"
              @album-click="onSpaceClick"
              @row-pointerenter="(row, el, ev) => onItemEnter(row.raw as SpaceOverviewItem, el, ev)"
              @row-pointermove="(_row, el, ev) => onItemMove(el, ev)"
              @row-pointerleave="onItemLeave"
            >
              <template #group-head="{ group }">
                <span class="spov-table-group" :data-feed-group="group.key" @contextmenu.prevent.stop="onSpaceMenu($event, group.key)">
                  <template v-if="spaceForGroup(group.key)">
                    <button
                      type="button"
                      class="spov-group-title"
                      :title="t('spovOpenSpace').replace('{name}', group.title)"
                      data-spaces-open-space
                      @click="emit('open-space', spaceForGroup(group.key)!.id)"
                    >{{ group.title }}</button>
                    <span class="spov-group-count">{{ group.count }}</span>
                    <span class="spov-access" data-spaces-space-access>{{ spaceAccessLabel(spaceForGroup(group.key)!) }}</span>
                    <span class="spov-group-spacer" />
                    <button type="button" class="spov-open" data-spaces-open-link @click="emit('open-space', spaceForGroup(group.key)!.id)">{{ t('spovOpen') }}</button>
                    <button
                      type="button"
                      class="spov-icon-btn"
                      :title="t('spovShare')"
                      :aria-label="`${t('spovShare')}: ${group.title}`"
                      data-spaces-share-space
                      @click="emit('share', sharePayloadOfSpace(spaceForGroup(group.key)!))"
                    ><Share2 :size="15" aria-hidden="true" /></button>
                  </template>
                  <template v-else>
                    <span class="spov-group-heading">{{ group.title }}</span>
                    <span class="spov-group-count">{{ group.count }}</span>
                  </template>
                </span>
              </template>
              <template #source="{ row }">
                <span class="spov-recipients" data-card-chip @click.stop>
                  <template v-if="recipientsOf(row.raw as SpaceOverviewItem).length">
                    <AuthorContactPopover
                      v-for="recipient in recipientsOf(row.raw as SpaceOverviewItem)"
                      :key="recipientKey(recipient)"
                      :person="personOf(recipient)"
                      :show-filter="true"
                      @filter-owner="quickFilterRecipient"
                    />
                  </template>
                  <span v-else-if="(row.raw as SpaceOverviewItem).hasPublicLink">{{ t('spovOnlyLink') }}</span>
                  <span v-else>—</span>
                </span>
              </template>
            </ExplorerTableView>

            <div v-else class="shared-groups spov-groups">
              <section v-for="group in groups" :key="group.key" class="shared-group" :data-spaces-group="group.key" :data-feed-group="group.key">
                <div v-if="group.space" class="feed-group-head" data-spaces-group-head @contextmenu.prevent.stop="onSpaceMenu($event, group.key)">
                  <button
                    type="button"
                    class="spov-group-title"
                    :title="t('spovOpenSpace').replace('{name}', group.title)"
                    data-spaces-open-space
                    @click="emit('open-space', group.space.id)"
                  >{{ group.title }}</button>
                  <span class="spov-group-count">{{ group.items.length }}</span>
                  <span class="spov-access" data-spaces-space-access>{{ spaceAccessLabel(group.space) }}</span>
                  <span class="spov-group-spacer" />
                  <button type="button" class="spov-open" data-spaces-open-link @click="emit('open-space', group.space.id)">{{ t('spovOpen') }}</button>
                  <button
                    type="button"
                    class="spov-icon-btn"
                    :title="t('spovShare')"
                    :aria-label="`${t('spovShare')}: ${group.title}`"
                    data-spaces-share-space
                    @click="emit('share', sharePayloadOfSpace(group.space))"
                  ><Share2 :size="15" aria-hidden="true" /></button>
                </div>
                <div v-else-if="group.title" class="feed-group-head" data-spaces-group-head>
                  <span class="spov-group-heading">{{ group.title }}</span>
                  <span class="spov-group-count">{{ group.items.length }}</span>
                </div>
                <p v-if="!group.items.length" class="spov-group-empty" data-spaces-group-empty>{{ t('spovSpaceEmpty') }}</p>
                <div v-else class="dash-grid q-tile-grid" data-feed-grid="spaces">
                  <FeedCard
                    v-for="item in group.items"
                    :key="`${item.key}::${group.key}`"
                    :data-spaces-item="item.key"
                    :select-key="selectKeyOf(item)"
                    :selected="sel.selected.value.has(selectKeyOf(item))"
                    :show-menu="sel.selection.value.length < 2"
                    :kind="item.kind"
                    :title="item.title"
                    :parts="partsOf(item, group)"
                    :cover-urls="coversOfItem(item)"
                    :template-type="item.templateType"
                    :mime="item.mime"
                    :preview="previewOf(item.key)"
                    :thumb-id="item.targetType === 'resource' ? item.targetId : null"
                    :version="item.updatedAt"
                    @click="sel.onClick($event, selectKeyOf(item), () => open(item))"
                    @dblclick="sel.onDblClick($event, () => open(item))"
                    @activate="open(item)"
                    @menu="onItemMenu($event, item, group)"
                    @preview-error="onPreviewError(previewSourceOf(item))"
                    @filter-person="quickFilterRecipient"
                    @pointerenter="onItemEnter(item, $event.currentTarget as Element, $event)"
                    @pointermove="onItemPointerMove"
                    @pointerleave="onItemLeave"
                    @pointerdown="onItemPointerDown($event, item)"
                    @pointerup="sel.longPress.cancel"
                    @pointercancel="sel.longPress.cancel"
                  />
                </div>
              </section>
              <p v-if="truncated" class="shared-note">{{ t('spovTruncated') }}</p>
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
      :can-open-new-tab="Boolean(sel.menu.target?.openPath)"
      :can-share="Boolean(sel.menu.target?.share)"
      :can-copy-link="Boolean(sel.menu.target?.publicUrl)"
      :can-album="Boolean(sel.menu.target?.addable)"
      :albums="menuSpaces"
      :can-remove-from-album="Boolean(sel.menu.target?.removeFrom)"
      :can-favorite="false"
      :can-move="false"
      :can-delete="false"
      :can-rename="false"
      :can-download="Boolean(sel.menu.target?.fileId)"
      @close="sel.menu.open = false"
      @open="onMenuOpen"
      @open-new-tab="openInNewTab(sel.menu.target?.openPath ?? null)"
      @share="onMenuShare"
      @copy-link="copyLink(sel.menu.target?.publicUrl ?? null)"
      @add-to-album="(spaceId: string | undefined) => addTargets(spaceId, menuTargets())"
      @remove-from-album="removeTargets(menuTargets())"
      @download="downloadTargets(menuTargets())"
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
      :can-delete="false"
      :can-album="bulkAddable"
      :albums="bulkSpaces"
      :can-remove-from-album="bulkRemovable"
      :can-download="bulkDownloadable"
      surface-test-id="spaces-multiselect-bar"
      @add-to-album="(spaceId: string | undefined) => addTargets(spaceId, selectedTargets)"
      @remove-from-album="removeTargets(selectedTargets)"
      @download="downloadTargets(selectedTargets)"
      @clear="sel.clear"
      @close="sel.clear"
    />

    <SharedHoverTooltip ref="tooltipRef" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CalendarDays, FolderOpen, HardDrive, Inbox, KeyRound, Plus, Share2, Shapes, Users, X } from '@lucide/vue';
import { formatFileSize } from '../../api/drive';
import { getPublicOrigin } from '../../api/public-origin';
import { spacesApi, type SpaceOverviewItem, type SpaceOverviewRecipient, type SpaceOverviewSpace } from '../../api/spaces';
import { addToSpace, datePart, downloadFiles, openInNewTab, resolveTargetSpace, treeNodeAddable, treeNodePath, type FeedAddable, type TileMetaPart } from '../../composables/feedItemActions';
import { useCardPreviews, type CardPreviewSource } from '../../composables/useCardPreviews';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useFolderCovers } from '../../composables/useFolderCovers';
import { useI18n } from '../../composables/useI18n';
import { useSpaces } from '../../composables/useSpaces';
import {
  accessOf,
  compareOverviewNodes,
  defaultDir,
  filterOverview,
  groupOverview,
  hasLink,
  overviewTypeOf,
  hasAccounts,
  isSharedItem,
  recipientKey,
  recipientName,
  sharePayloadOfItem,
  sharePayloadOfSpace,
  dateBucket,
  SPACES_ACCESS_FILTERS,
  SPACES_DATE_BUCKETS,
  SPACES_ITEM_TYPES,
  SPACES_ROLES,
  SPACES_NO_SPACE,
  SPACES_SORT_KEYS,
  suppressedBadges,
  useSpacesOverview,
  type SpacesAccessFilter,
  type SpacesDateBucket,
  type SpacesFilters,
  type SpacesRole,
  type SpacesDir,
  type SpacesGroup,
  type SpacesItemType,
  type SpacesLabels,
  type SpacesSharePayload,
} from '../../composables/useSpacesOverview';
import { useFeedSelection, useLoadedTreeNodes } from '../../composables/useFeedSelection';
import { useFeedTree, type FeedTreeRaw } from '../../composables/useFeedTree';
import { useToast } from '../../composables/useToast';
import { useTouchDevice } from '../../composables/useTouchDevice';
import type { FeedTreeNode } from '../../dashboard/feed-tree';
import { buildExplorerPath } from '../../navigation/resourceUrls';
import { formatFileDateTime } from '../../dashboard/file-info';
import { joinFacts, objectsCount, shortDate } from '../../dashboard/tile-meta';
import { sanitizeInternalRoute } from '../../notifications/handleDisplay';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import AuthorContactPopover, { type AuthorContactPerson } from '../sharing/AuthorContactPopover.vue';
import SharedHoverTooltip, { type SharedTooltipInfo } from '../sharing/SharedHoverTooltip.vue';
import ExplorerContextMenu, { type ExplorerContextMenuItem } from './ExplorerContextMenu.vue';
import FeedCard from './FeedCard.vue';
import FeedScrubber from './FeedScrubber.vue';
import FeedTreeTiles, { type NodeTile } from './FeedTreeTiles.vue';
import FeedTreeView from './FeedTreeView.vue';
import FloatingMultiselectBar from './FloatingMultiselectBar.vue';
import ExplorerTableView, { type ExplorerTableGroup, type ExplorerTableRow } from './ExplorerTableView.vue';
import type { FeedFacetsBinding, SearchCustomFacetGroup } from './feedFacets';

const props = withDefaults(defineProps<{ query?: string; selectedKeys?: readonly string[] }>(), { query: '', selectedKeys: undefined });
const emit = defineEmits<{
  facets: [binding: FeedFacetsBinding | null];
  'open-space': [spaceId: string];
  'create-space': [];
  share: [payload: SpacesSharePayload];
  'update:selectedKeys': [keys: string[]];
  feedback: [kind: 'success' | 'error', message: string];
}>();

const MAX_PEOPLE = 2;

const router = useRouter();
const route = useRoute();
const { t, locale } = useI18n();
const toast = useToast();
const { viewMode, spacesLayout } = useExplorerLayoutPrefs();
const { isCoarse } = useTouchDevice();
const {
  state, filters, setSort, toggleDir, toggleBadge, resetSort, toggleAccess, toggleSpace, toggleRecipient, toggleType, toggleRole, toggleDate,
  quickFilterSpace, quickFilterRecipient, applyAccessPreset, resetFilters,
} = useSpacesOverview();

const spaces = ref<SpaceOverviewSpace[]>([]);
const items = ref<SpaceOverviewItem[]>([]);
const loading = ref(false);
const loadError = ref(false);
const truncated = ref(false);
const tooltipRef = ref<InstanceType<typeof SharedHoverTooltip> | null>(null);
const rootEl = ref<HTMLElement | null>(null);
const shellEl = ref<HTMLElement | null>(null);

let loadSeq = 0;
async function load() {
  // The latest answer wins: a slow earlier one must not bring back what was just removed.
  const seq = (loadSeq += 1);
  loading.value = true;
  loadError.value = false;
  try {
    const result = await spacesApi.overview();
    if (seq !== loadSeq) return;
    spaces.value = Array.isArray(result?.spaces) ? result.spaces : [];
    items.value = Array.isArray(result?.items) ? result.items : [];
    truncated.value = Boolean(result?.truncated);
  } catch {
    if (seq === loadSeq) loadError.value = true;
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

// `/my-links` redirects here with `?access=link`.
watch(() => route?.query?.access, (value) => applyAccessPreset(value), { immediate: true });

onMounted(() => { void load(); });

const labels = computed<SpacesLabels>(() => ({
  noSpace: t('spovNoSpace'),
  onlyLink: t('spovOnlyLink'),
  accounts: t('spovAccessAccounts'),
  private: t('spovAccessPrivate'),
  access: { both: t('spovAccessBoth'), link: t('spovAccessLink'), accounts: t('spovAccessAccounts'), private: t('spovAccessPrivate') },
  types: {
    canva: t('spovTypeCanva'), document: t('spovTypeDocument'), book: t('spovTypeBook'), image: t('spovTypeImage'),
    video: t('spovTypeVideo'), audio: t('spovTypeAudio'), folder: t('spovTypeFolder'), other: t('spovTypeOther'),
  },
  dates: { week: t('sharedDateWeek'), month: t('sharedDateMonth'), earlier: t('sharedDateEarlier') },
}));

const ownSpaces = computed(() => spaces.value.filter((space) => space.isOwner !== false));
const visible = computed(() => filterOverview(items.value, filters, props.query));
/** Something besides the Space filter narrows the feed. */
const narrowed = computed(() => Boolean(props.query.trim())
  || [filters.access, filters.recipients, filters.types, filters.roles, filters.dates].some((list) => list.length > 0));
const groups = computed<SpacesGroup[]>(() =>
  groupOverview(visible.value, ownSpaces.value, state, labels.value, { includeEmptySpaces: !narrowed.value, spaceFilter: filters.spaces }));
const scrubberGroups = computed(() => groups.value.map((group) => ({ key: group.key, label: group.title, count: group.items.length })));
const suppressed = computed(() => suppressedBadges(state));
const resolvedDirs = computed<Record<string, SpacesDir>>(() => {
  const dirs: Record<string, SpacesDir> = {};
  for (const key of SPACES_SORT_KEYS) dirs[key] = state.dirs[key] ?? defaultDir(key);
  return dirs;
});

const sortKeys = computed(() => [
  { key: 'space', label: t('spovSortSpace'), icon: FolderOpen, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'access', label: t('spovSortAccess'), icon: KeyRound, ascHint: t('spovHintAccessAsc'), descHint: t('spovHintAccessDesc') },
  { key: 'recipient', label: t('spovSortRecipient'), icon: Users, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'type', label: t('spovSortType'), icon: Shapes, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'date', label: t('spovSortDate'), icon: CalendarDays, ascHint: t('sharedHintDateAsc'), descHint: t('sharedHintDateDesc') },
]);
const badgeOptions = computed(() => [
  ...sortKeys.value.map(({ key, label, icon }) => ({ key, label, icon })),
  { key: 'size', label: t('sharedSortSize'), icon: HardDrive },
]);

const showColumn = (key: string) => state.badges.includes(key as never);
const showBadge = (key: string) => showColumn(key) && !(suppressed.value as string[]).includes(key);

// ---- filters (facets in the search bar + the chips under the header) ------------------------

const accessLabels = computed<Record<SpacesAccessFilter, string>>(() => ({
  shared: t('spovFilterShared'), link: t('spovFilterLink'), accounts: t('spovFilterAccounts'), private: t('spovFilterPrivate'),
}));

const recipientPool = computed(() => {
  const seen = new Map<string, { id: string; name: string; count: number }>();
  for (const item of items.value) {
    for (const recipient of item.recipients ?? []) {
      const id = recipientKey(recipient);
      if (!id) continue;
      const entry = seen.get(id);
      if (entry) entry.count += 1;
      else seen.set(id, { id, name: recipientName(recipient), count: 1 });
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru', { sensitivity: 'base' }));
});

const spaceNames = computed(() => new Map(ownSpaces.value.map((space) => [space.id, space.name])));
const groupSpaceMap = computed(() => {
  const map = new Map<string, SpaceOverviewSpace>();
  for (const group of groups.value) if (group.space) map.set(group.key, group.space);
  return map;
});
const spaceForGroup = (key: string): SpaceOverviewSpace | null => groupSpaceMap.value.get(key) ?? null;

const roleLabels = computed<Record<SpacesRole, string>>(() => ({
  editor: t('sharedRoleEditor'), contributor: t('sharedRoleContributor'), viewer: t('sharedRoleViewer'),
}));
const dateLabels = computed<Record<SpacesDateBucket, string>>(() => labels.value.dates);

/**
 * One facet group: each option counted against the OTHER active facets; options that would
 * show nothing are hidden, and a group that cannot narrow anything is dropped.
 */
function facet<T extends string>(
  group: keyof SpacesFilters,
  label: string,
  candidates: ReadonlyArray<{ key: T; label: string }>,
  keysOf: (item: SpaceOverviewItem) => readonly string[],
): SearchCustomFacetGroup | null {
  const counts = new Map<string, number>();
  for (const item of filterOverview(items.value, { ...filters, [group]: [] }, props.query)) {
    for (const key of keysOf(item)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const active = filters[group] as readonly string[];
  const options = candidates
    .map((option) => ({ ...option, count: counts.get(option.key) ?? 0, active: active.includes(option.key) }))
    .filter((option) => option.count > 0 || option.active);
  if (!options.length || (options.length === 1 && !options[0]!.active)) return null;
  return { key: group, label, options };
}

const facetGroups = computed<SearchCustomFacetGroup[]>(() => [
  facet('access', t('spovFacetAccess'),
    // «Shared somehow» is link + accounts together, so it is only listed while a `?access=shared` link has it on.
    SPACES_ACCESS_FILTERS.filter((key) => key !== 'shared' || filters.access.includes(key)).map((key) => ({ key, label: accessLabels.value[key] })),
    (item) => [
      ...(isSharedItem(item) ? ['shared'] : ['private']),
      ...(hasLink(item) ? ['link'] : []),
      ...(hasAccounts(item) ? ['accounts'] : []),
    ]),
  facet('spaces', t('spovFacetSpaces'),
    [{ key: SPACES_NO_SPACE, label: t('spovNoSpace') }, ...ownSpaces.value.map((space) => ({ key: space.id, label: space.name }))],
    (item) => (item.spaces?.length ? item.spaces.map((space) => space.id) : [SPACES_NO_SPACE])),
  facet('recipients', t('spovFacetRecipients'),
    recipientPool.value.map((person) => ({ key: person.id, label: person.name })),
    (item) => (item.recipients ?? []).map(recipientKey)),
  facet('roles', t('feedRoleFacet'),
    SPACES_ROLES.map((key) => ({ key, label: roleLabels.value[key] })),
    (item) => [item.topRole]),
  facet('types', t('spovFacetTypes'),
    SPACES_ITEM_TYPES.map((key) => ({ key, label: labels.value.types[key] })),
    (item) => [overviewTypeOf(item)]),
  facet('dates', t('feedDateFacet'),
    SPACES_DATE_BUCKETS.map((key) => ({ key, label: dateLabels.value[key] })),
    (item) => [dateBucket(item).key]),
].filter((group): group is SearchCustomFacetGroup => group !== null));

function toggleFacet(groupKey: string, optionKey: string) {
  if (groupKey === 'access') toggleAccess(optionKey as SpacesAccessFilter);
  else if (groupKey === 'spaces') toggleSpace(optionKey);
  else if (groupKey === 'recipients') toggleRecipient(optionKey);
  else if (groupKey === 'types') toggleType(optionKey as SpacesItemType);
  else if (groupKey === 'roles') toggleRole(optionKey as SpacesRole);
  else if (groupKey === 'dates') toggleDate(optionKey as SpacesDateBucket);
}

watch([facetGroups, () => visible.value.length], ([groupsNow, results]) => {
  emit('facets', { groups: groupsNow, toggle: toggleFacet, reset: resetFilters, results });
}, { immediate: true });
onBeforeUnmount(() => emit('facets', null));

const activeFilterChips = computed(() => {
  const chips: Array<{ key: string; label: string; remove: () => void }> = [];
  for (const mode of filters.access) chips.push({ key: `access:${mode}`, label: accessLabels.value[mode], remove: () => toggleAccess(mode) });
  for (const id of filters.spaces) {
    chips.push({ key: `space:${id}`, label: id === SPACES_NO_SPACE ? t('spovNoSpace') : (spaceNames.value.get(id) ?? id), remove: () => toggleSpace(id) });
  }
  for (const id of filters.recipients) {
    chips.push({ key: `recipient:${id}`, label: recipientPool.value.find((p) => p.id === id)?.name ?? id, remove: () => toggleRecipient(id) });
  }
  for (const type of filters.types) chips.push({ key: `type:${type}`, label: labels.value.types[type], remove: () => toggleType(type) });
  for (const role of filters.roles) chips.push({ key: `role:${role}`, label: roleLabels.value[role], remove: () => toggleRole(role) });
  for (const bucket of filters.dates) chips.push({ key: `date:${bucket}`, label: dateLabels.value[bucket], remove: () => toggleDate(bucket) });
  return chips;
});

// ---- item helpers ----------------------------------------------------------------------------

const recipientsOf = (item: SpaceOverviewItem): SpaceOverviewRecipient[] => item.recipients ?? [];

function personOf(recipient: SpaceOverviewRecipient): AuthorContactPerson {
  return { id: recipient.id, name: recipient.name, email: recipient.email, handle: recipient.handle, telegramUsername: recipient.telegramUsername };
}

/** Under the Space grouping a card only lists the other Spaces it is also in. */
function spaceChips(item: SpaceOverviewItem, group: SpacesGroup) {
  const all = (item.spaces ?? []).map((space) => ({ id: space.id, name: spaceNames.value.get(space.id) ?? space.name }));
  return state.sort[0] === 'space' ? all.filter((space) => space.id !== group.key) : all;
}

function spaceAccessLabel(space: SpaceOverviewSpace): string {
  const parts: string[] = [];
  if (space.hasPublicLink) parts.push(t('spovAccessLink'));
  if (space.hasAccountShares) parts.push(t('spovMembers').replace('{n}', String(space.recipients?.length || space.memberCount || 0)));
  return parts.length ? parts.join(' · ') : t('spovAccessPrivate');
}

const stampOf = (item: SpaceOverviewItem) => item.updatedAt ?? item.addedAt;

/** How a published thing is out: the first people, else the link, else when it changed. */
function sharedWith(
  recipients: readonly SpaceOverviewRecipient[],
  link: boolean,
  date: string,
  shows: (key: string) => boolean,
): TileMetaPart[] {
  const people = shows('recipient') ? recipients : [];
  const access: Record<string, string> = shows('access') ? { 'data-spaces-badge': 'access' } : {};
  if (people.length) {
    return [
      ...people.slice(0, MAX_PEOPLE).map((recipient): TileMetaPart => ({
        key: `p:${recipientKey(recipient)}`, person: personOf(recipient), attrs: { 'data-spaces-recipient': '' },
      })),
      ...(people.length > MAX_PEOPLE ? [{ key: 'more', text: t('spovRecipientsMore').replace('{n}', String(people.length - MAX_PEOPLE)) }] : []),
      ...(link ? [{ key: 'link', link: true, text: t('spovAccessLink'), attrs: access }] : []),
    ];
  }
  if (link) return [{ key: 'link', text: t('spovAccessLink'), attrs: access }];
  return datePart(date, locale.value);
}

/** The quiet line of an object's tile; `group` is `null` in the «Папки» view. */
function partsOf(item: SpaceOverviewItem, group: SpacesGroup | null): TileMetaPart[] {
  const shows = group ? showBadge : showColumn;
  const parts = sharedWith(recipientsOf(item), hasLink(item), stampOf(item), shows);
  const extra = (key: string, text: string): TileMetaPart => ({ key, text, extra: true, attrs: { 'data-spaces-badge': key } });
  // The people are not named here, so the access itself has to say that there are some.
  if (shows('access') && hasAccounts(item) && !(shows('recipient') && recipientsOf(item).length)) parts.push(extra('access', labels.value.access.accounts));
  if (shows('space')) {
    for (const space of group ? spaceChips(item, group) : []) {
      parts.push({ key: `s:${space.id}`, text: space.name, title: t('spovFilterBySpace'), extra: true, press: () => quickFilterSpace(space.id), attrs: { 'data-spaces-space-chip': '' } });
    }
    if (!item.spaces.length && state.sort[0] !== 'space') parts.push(extra('space', t('spovNoSpace')));
  }
  if (shows('type')) parts.push(extra('type', labels.value.types[overviewTypeOf(item)]));
  if (shows('date') && !parts.some((part) => part.key === 'date')) parts.push(...datePart(stampOf(item), locale.value).map((part) => ({ ...part, extra: true })));
  if (shows('size') && item.sizeBytes) parts.push(extra('size', formatFileSize(item.sizeBytes)));
  return parts;
}

function buildTooltipInfo(item: SpaceOverviewItem): SharedTooltipInfo {
  return {
    key: item.key,
    kind: item.kind,
    title: item.title,
    typeAndAccess: `${labels.value.types[overviewTypeOf(item)]} · ${labels.value.access[accessOf(item)]}`,
    sizeLabel: item.sizeBytes ? formatFileSize(item.sizeBytes) : undefined,
    updatedLabel: formatFileDateTime(item.updatedAt ?? item.addedAt, locale.value) || undefined,
    albumsLabel: item.spaces?.length ? item.spaces.map((space) => spaceNames.value.get(space.id) ?? space.name).join(', ') : undefined,
  };
}

// The shared tooltip dwells 420 ms and drops every event the top-layer guard rejects.
function onItemEnter(item: SpaceOverviewItem, el: Element | null, event: PointerEvent) {
  tooltipRef.value?.onTargetEnter(buildTooltipInfo(item), el, event);
}
function onItemMove(el: Element | null, event: PointerEvent) {
  tooltipRef.value?.onTargetMove(el, event);
}
function onItemLeave() {
  tooltipRef.value?.onTargetLeave();
}

function open(item: SpaceOverviewItem) {
  tooltipRef.value?.hide();
  const safeUrl = sanitizeInternalRoute(item.openUrl);
  if (!safeUrl) return;
  // The hub tells where it opens; the client never builds the path itself.
  void router.push(safeUrl);
}

function absoluteUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${getPublicOrigin().replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`;
}

async function copyLink(publicUrl: string | null) {
  if (!publicUrl) return;
  try {
    if (!navigator.clipboard) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(absoluteUrl(publicUrl));
    toast.show(t('spovLinkCopied'), 'success', 2500, { key: 'spaces-copy-link' });
  } catch {
    toast.show(t('spovCopyFailed'), 'error', 3500, { key: 'spaces-copy-link' });
  }
}

// ---- pictures --------------------------------------------------------------------------------

const { load: loadPreviews, previewOf, onError: onPreviewError } = useCardPreviews();
const previewSourceOf = (item: SpaceOverviewItem): CardPreviewSource => ({
  key: item.key,
  fileId: item.targetType === 'file' ? item.targetId : null,
  previewUrl: item.previewUrl,
  mime: item.mime,
});
// Documents draw their own picture (`ResourceThumb`), folders look like folders.
watch(items, (list) => {
  void loadPreviews(list.filter((item) => item.targetType === 'file' || item.targetType === 'yandex').map(previewSourceOf));
});

// ---- covers ----------------------------------------------------------------------------------

const { load: loadFolderCovers, coversOf } = useFolderCovers();
watch([items, viewMode], ([list, mode]) => mode !== 'table' && loadFolderCovers(list.filter((item) => item.targetType === 'folder').map((item) => item.targetId)));

// The overview carries no Space covers; the app's own list of Spaces does.
const { spaces: knownSpaces, load: loadSpaces } = useSpaces();
watch(spacesLayout, (layout) => { if (layout === 'tree') void loadSpaces(); }, { immediate: true });
const coverIdsOfSpace = (spaceId: string) => knownSpaces.value.find((space) => space.id === spaceId)?.coverFileIds?.slice(0, 4) ?? [];
watch(knownSpaces, (list) => {
  void loadPreviews(list.flatMap((space) => coverIdsOfSpace(space.id).map((id) => ({ key: `cover:${id}`, fileId: id, previewUrl: null }))));
}, { immediate: true });
const coversOfSpace = (spaceId: string): string[] => coverIdsOfSpace(spaceId).flatMap((id) => previewOf(`cover:${id}`) ?? []);
function coversOfItem(item: SpaceOverviewItem): string[] {
  if (item.targetType === 'folder') return coversOf(item.targetId);
  return item.targetType === 'space' ? coversOfSpace(item.targetId) : [];
}

// ---- selection and actions -------------------------------------------------------------------

/** What the menu and the bulk bar can do with one object. */
interface Target {
  selectKey: string;
  name: string;
  kind: string;
  openPath: string | null;
  open: () => void;
  share: SpacesSharePayload | null;
  publicUrl: string | null;
  fileId: string | null;
  addable: FeedAddable | null;
  /** Spaces that already hold it. */
  inSpaces: string[];
  /** The own Space it can be taken out of, from where it was clicked. */
  removeFrom: string | null;
}

const selectKeyOf = (item: SpaceOverviewItem) => `feed:${item.key}`;

function addableOf(item: SpaceOverviewItem): FeedAddable | null {
  switch (item.targetType) {
    case 'file': return { fileId: item.targetId };
    case 'folder': return { folderId: item.targetId };
    case 'resource': return { resource: { kind: item.kind, id: item.targetId } };
    case 'yandex': return item.targetId.startsWith('/') ? { yandexPath: item.targetId } : null;
    default: return null;
  }
}

function targetOfItem(item: SpaceOverviewItem, spaceId: string | null): Target {
  const addable = addableOf(item);
  return {
    selectKey: selectKeyOf(item),
    name: item.title,
    kind: item.kind,
    openPath: sanitizeInternalRoute(item.openUrl),
    open: () => open(item),
    share: sharePayloadOfItem(item),
    publicUrl: hasLink(item) ? item.publicUrl : null,
    fileId: item.targetType === 'file' ? item.targetId : null,
    addable,
    inSpaces: (item.spaces ?? []).map((space) => space.id),
    // A folder gets into a Space as a source; taking it out needs the Space itself.
    removeFrom: spaceId && addable && !addable.folderId ? spaceId : null,
  };
}

function targetOfSpace(space: SpaceOverviewSpace): Target {
  const openPath = buildExplorerPath({ kind: 'space', spaceId: space.id });
  return {
    selectKey: `space:${space.id}`, name: space.name, kind: 'space', openPath,
    open: () => emit('open-space', space.id), share: sharePayloadOfSpace(space),
    publicUrl: space.hasPublicLink ? space.publicUrl ?? null : null,
    fileId: null, addable: null, inSpaces: [], removeFrom: null,
  };
}

type OverviewNodeRaw = FeedTreeRaw & { overview?: SpaceOverviewItem; space?: SpaceOverviewSpace };
type OverviewNode = FeedTreeNode<OverviewNodeRaw>;

function targetOfNode(node: OverviewNode): Target | null {
  const raw = node.raw ?? {};
  if (raw.space) return targetOfSpace(raw.space);
  if (raw.overview) return targetOfItem(raw.overview, raw.spaceId ?? null);
  const addable = treeNodeAddable(node);
  const openPath = treeNodePath(node);
  if (!addable && !openPath) return null;
  const own = raw.spaceId && raw.item && !raw.item.sourceId && ownSpaces.value.some((space) => space.id === raw.spaceId);
  return {
    selectKey: node.selectKey ?? node.key, name: node.name, kind: node.kind, openPath,
    open: () => openNode(node), share: null, publicUrl: null,
    fileId: raw.item?.origin === 'qspace' && raw.item.kind === 'file' ? raw.item.id : null,
    addable, inSpaces: raw.spaceId ? [raw.spaceId] : [],
    removeFrom: own ? raw.spaceId! : null,
  };
}

const itemsBySelectKey = computed(() => new Map(items.value.map((item) => [selectKeyOf(item), item])));
const { loaded: loadedNodes, remember } = useLoadedTreeNodes<OverviewNodeRaw>();

const sel = useFeedSelection<Target>({
  selectedKeys: () => props.selectedKeys,
  onChange: (keys) => emit('update:selectedKeys', keys),
  order: () => groups.value.flatMap((group) => group.items.map(selectKeyOf)),
});
sel.pruneTo(() => (loading.value || !items.value.length
  ? null
  : new Set([...visible.value.map(selectKeyOf), ...loadedNodes.keys()])));

/** The Space a group stands for, while the feed is grouped by Space. */
const groupSpaceId = (group: SpacesGroup) => group.space?.id ?? null;

const selectedTargets = computed<Target[]>(() => {
  // In the feed an object can be taken out of a Space only when it is clear out of which.
  const common = groups.value.filter((group) => group.space
    && sel.selection.value.every((key) => group.items.some((item) => selectKeyOf(item) === key)));
  const from = common.length === 1 ? common[0]!.space!.id : null;
  return sel.selection.value.flatMap((key) => {
    const item = itemsBySelectKey.value.get(key);
    if (item) return [targetOfItem(item, spacesLayout.value === 'tree' ? null : from)];
    const node = loadedNodes.get(key);
    const target = node ? targetOfNode(node) : null;
    return target ? [target] : [];
  });
});

const allTargetsKnown = computed(() => selectedTargets.value.length > 0 && selectedTargets.value.length === sel.selection.value.length);
const bulkAddable = computed(() => allTargetsKnown.value && selectedTargets.value.every((target) => target.addable));
const bulkDownloadable = computed(() => allTargetsKnown.value && selectedTargets.value.every((target) => target.fileId));
const bulkRemovable = computed(() => allTargetsKnown.value
  && selectedTargets.value.every((target) => target.removeFrom && target.removeFrom === selectedTargets.value[0]!.removeFrom));

const editableSpaces = computed(() => spaces.value.filter((space) => space.isOwner !== false || space.role === 'editor'));
const spaceOptions = (skip: readonly string[]) => editableSpaces.value
  .filter((space) => !skip.includes(space.id))
  .map((space) => ({ id: space.id, name: space.name }));
const bulkSpaces = computed(() => spaceOptions([]));
const menuSpaces = computed(() => spaceOptions(sel.menu.target?.inSpaces ?? []));
const menuItems = computed<ExplorerContextMenuItem[]>(() => {
  const target = sel.menu.target;
  return target ? [{ key: target.selectKey, id: target.fileId, name: target.name, kind: target.kind }] : [];
});
const menuTargets = (): Target[] => (sel.menu.target ? [sel.menu.target] : []);

function onItemMenu(event: MouseEvent, item: SpaceOverviewItem, group: SpacesGroup) {
  onItemLeave();
  sel.openMenu(event, selectKeyOf(item), targetOfItem(item, groupSpaceId(group)));
}
function onRowMenu(event: MouseEvent, row: ExplorerTableRow) {
  const item = row.raw as SpaceOverviewItem;
  const group = groups.value.find((entry) => row.key === `${item.key}::${entry.key}`);
  onItemLeave();
  sel.openMenu(event, selectKeyOf(item), targetOfItem(item, group ? groupSpaceId(group) : null));
}
function onSpaceMenu(event: MouseEvent, groupKey: string) {
  const space = spaceForGroup(groupKey);
  if (space) sel.openMenu(event, null, targetOfSpace(space));
}
function onNodeMenu(node: FeedTreeNode, event: MouseEvent) {
  const target = targetOfNode(node as OverviewNode);
  if (target) sel.openMenu(event, node.selectKey ?? null, target);
}

function onItemPointerDown(event: PointerEvent, item: SpaceOverviewItem) {
  onItemLeave();
  sel.longPress.onPointerDown(event, selectKeyOf(item));
}
function onItemPointerMove(event: PointerEvent) {
  sel.longPress.onPointerMove(event);
  onItemMove(event.currentTarget as Element, event);
}

function onMenuOpen() {
  sel.menu.target?.open();
}
function onMenuShare() {
  const payload = sel.menu.target?.share;
  if (payload) emit('share', payload);
}

function report(kind: 'success' | 'error', message: string) {
  toast.show(message, kind, 3500, { key: 'spaces-feed-action' });
  emit('feedback', kind, message);
}

async function addTargets(spaceId: string | undefined, targets: readonly Target[]) {
  const parts = targets.flatMap((target) => (target.addable ? [target.addable] : []));
  if (!parts.length) return;
  try {
    const id = await resolveTargetSpace(spaceId, t);
    if (!id) return;
    await addToSpace(id, parts);
    report('success', t('feedAddedToSpace'));
    await load();
  } catch {
    report('error', t('spaceActionFailed'));
  }
}

/** Takes the objects out of one Space; the files themselves stay where they are. */
async function removeTargets(targets: readonly Target[]) {
  const spaceId = targets[0]?.removeFrom;
  const parts = targets.flatMap((target) => (target.addable ? [target.addable] : []));
  if (!spaceId || !parts.length) return;
  const fileIds = parts.flatMap((part) => (part.fileId ? [part.fileId] : []));
  const yandexPaths = parts.flatMap((part) => (part.yandexPath ? [part.yandexPath] : []));
  const resources = parts.flatMap((part) => (part.resource ? [part.resource] : []));
  try {
    const result = await spacesApi.removeItems(spaceId, {
      ...(fileIds.length ? { fileIds } : {}),
      ...(yandexPaths.length ? { yandexPaths } : {}),
      ...(resources.length ? { resources } : {}),
    });
    if (result?.removed === 0) report('error', t('feedNotRemovedFromSpace'));
    else report('success', t('feedRemovedFromSpace'));
    sel.clear();
    await load();
  } catch {
    report('error', t('spaceActionFailed'));
  }
}

async function downloadTargets(targets: readonly Target[]) {
  try {
    await downloadFiles(targets.flatMap((target) => (target.fileId ? [{ fileId: target.fileId, name: target.name }] : [])));
  } catch {
    report('error', t('feedDownloadFailed'));
  }
}

// ---- tree ------------------------------------------------------------------------------------

const feedTree = useFeedTree();

function itemNode(item: SpaceOverviewItem, branch: string, spaceId: string | undefined): OverviewNode {
  const isFolder = item.targetType === 'folder';
  const isSpace = item.targetType === 'space';
  return {
    key: `${branch}/${item.key}`,
    selectKey: selectKeyOf(item),
    kind: item.kind,
    name: item.title,
    templateType: item.templateType,
    mime: item.mime,
    isBranch: isFolder || isSpace,
    updatedAt: item.updatedAt,
    sizeBytes: item.sizeBytes,
    meta: labels.value.access[accessOf(item)],
    loadChildren: isFolder
      ? () => feedTree.qspaceFolderChildren(item.targetId)
      : isSpace ? () => feedTree.spaceChildren(item.targetId) : undefined,
    raw: { overview: item, spaceId },
  };
}

const treeNodes = computed<OverviewNode[]>(() => {
  const searching = narrowed.value;
  const only = filters.spaces;
  const branches: OverviewNode[] = [];
  for (const space of ownSpaces.value) {
    if (only.length && !only.includes(space.id)) continue;
    // With a search or a filter only what the feed knows about can match.
    const matches = searching
      ? visible.value.filter((item) => item.spaces?.some((ref) => ref.id === space.id))
      : null;
    if (matches && !matches.length) continue;
    const key = `space:${space.id}`;
    branches.push({
      key,
      kind: 'space',
      name: space.name,
      isBranch: true,
      count: matches ? matches.length : space.itemCount,
      updatedAt: space.updatedAt,
      meta: spaceAccessLabel(space),
      ...(matches
        ? { children: matches.map((item) => itemNode(item, key, space.id)) }
        : { loadChildren: () => feedTree.spaceChildren(space.id) }),
      raw: { space },
    });
  }
  const own = new Set(ownSpaces.value.map((space) => space.id));
  const loose = visible.value.filter((item) => !item.spaces?.some((ref) => own.has(ref.id)));
  if (loose.length) {
    branches.push({
      key: SPACES_NO_SPACE,
      kind: 'folder',
      name: t('spovNoSpace'),
      isBranch: true,
      count: loose.length,
      children: loose.map((item) => itemNode(item, SPACES_NO_SPACE, undefined)),
      raw: {},
    });
  }
  return branches;
});

const nodeCompare = computed(() => {
  const snapshot = { sort: [...state.sort], dirs: { ...state.dirs }, badges: [] };
  return (a: FeedTreeNode, b: FeedTreeNode) => compareOverviewNodes(a, b, snapshot);
});

function tileOfNode(node: FeedTreeNode): NodeTile {
  const { overview, space } = (node as OverviewNode).raw ?? {};
  if (overview) {
    return {
      parts: partsOf(overview, null),
      coverUrls: coversOfItem(overview),
      folderId: null,
      thumbId: overview.targetType === 'resource' ? overview.targetId : null,
      version: overview.updatedAt,
      attrs: { 'data-spaces-item': overview.key },
    };
  }
  if (space) return { parts: sharedWith(space.recipients ?? [], space.hasPublicLink, space.updatedAt, showColumn), coverUrls: coversOfSpace(space.id), menu: true };
  // «Без Space» is only a heap: there is nothing to do with it as a whole.
  if (node.key === SPACES_NO_SPACE) return { parts: [{ key: 'count', text: joinFacts(objectsCount(node.count ?? 0, t, locale.value), shortDate(node.updatedAt, locale.value)) }], menu: false };
  return {};
}

function onChildrenLoaded(nodes: FeedTreeNode[]) {
  const list = nodes as OverviewNode[];
  remember(list);
  void loadPreviews(list.flatMap((node) => (node.raw?.item?.origin === 'qspace' && node.raw.item.kind === 'file'
    ? [{ key: node.key, fileId: node.raw.item.id, previewUrl: node.raw.item.previewUrl, mime: node.raw.item.mime }]
    : [])));
}

function treePreviewOf(node: FeedTreeNode): string | null {
  const overview = (node as OverviewNode).raw?.overview;
  return overview ? previewOf(overview.key) : previewOf(node.key) ?? node.previewUrl ?? null;
}

function openNode(node: FeedTreeNode) {
  const { overview, space } = (node as OverviewNode).raw ?? {};
  if (overview) return open(overview);
  if (space) return emit('open-space', space.id);
  const path = treeNodePath(node as OverviewNode);
  if (path) void router.push(path);
}

// ---- table: the global «Плитки / Таблица» switch ---------------------------------------------

const tableGroups = computed<ExplorerTableGroup<SpaceOverviewItem>[]>(() => groups.value.map((group) => ({
  key: group.key,
  title: group.title,
  count: group.items.length,
  rows: group.items.map((item): ExplorerTableRow<SpaceOverviewItem> => ({
    key: `${item.key}::${group.key}`,
    id: item.key,
    kind: item.kind,
    templateType: item.templateType,
    name: item.title,
    updatedAt: item.updatedAt ?? item.addedAt,
    typeLabel: labels.value.types[overviewTypeOf(item)],
    sizeBytes: item.sizeBytes ?? null,
    roleLabel: labels.value.access[accessOf(item)],
    sourceLabel: recipientsOf(item).map(recipientName).join(', ') || (item.hasPublicLink ? t('spovOnlyLink') : ''),
    albumNames: (item.spaces ?? []).map((space) => ({ id: space.id, name: spaceNames.value.get(space.id) ?? space.name })),
    raw: item,
  })),
})));
const openRow = (row: ExplorerTableRow) => open(row.raw as SpaceOverviewItem);

const allRows = computed(() => tableGroups.value.flatMap((group) => group.rows));
const selectedRowKeys = computed(() => allRows.value.filter((row) => sel.selected.value.has(`feed:${row.id}`)).map((row) => row.key));
const onTableSelected = (rowKeys: string[]) => sel.setFromRows(rowKeys, selectedRowKeys.value, (rowKey) => `feed:${rowKey.slice(0, rowKey.lastIndexOf('::'))}`);
const onSpaceClick = (idOrName: string) => quickFilterSpace(idOrName);

defineExpose({ reload: load, load });
</script>

<style scoped src="./feed-shell.css"></style>

<style scoped>
.spov-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 12px;
}
.spov-title { margin: 0; font-size: 18px; }
.spov-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.spov-create {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ui-glass-accent-border, var(--ui-border));
  border-radius: 8px;
  background: var(--ui-glass-accent-bg, var(--ui-surface-subtle));
  color: var(--ui-glass-accent-text, var(--ui-text));
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.spov-active-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 12px; }
.spov-filter-chip {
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
.spov-filter-reset {
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  padding: 2px 6px;
}
.spov-filter-reset:hover { color: var(--ui-text); text-decoration: underline; }
.shared-groups { display: grid; gap: 18px; }
.spov-table-group { display: flex; flex: 1 1 auto; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
.spov-group-title {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 16px;
  font-weight: 700;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
.spov-group-title:hover { text-decoration: underline; }
.spov-group-heading {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  color: var(--ui-text);
  font-size: 16px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.spov-group-count { color: var(--ui-text-muted); font-size: 12.5px; }
.spov-access {
  padding: 1px 8px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  border-radius: 999px;
  color: var(--ui-text-muted);
  font-size: 11.5px;
  white-space: nowrap;
}
.spov-group-spacer { flex: 1 1 0; }
.spov-open {
  padding: 2px 6px;
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.spov-open:hover { color: var(--ui-text); text-decoration: underline; }
.spov-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
}
.spov-icon-btn:hover { border-color: var(--ui-glass-border, var(--ui-border)); color: var(--ui-text); background: var(--ui-surface-subtle); }
.spov-group-empty { margin: 0; color: var(--ui-text-muted); font-size: 13px; }
.spov-recipients { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.spov-empty { display: grid; justify-items: center; gap: 10px; padding: 48px 16px; color: var(--ui-text-muted); text-align: center; }
.spov-empty p { max-width: 420px; margin: 0; font-size: 14px; }
.shared-note { margin: 0; color: var(--ui-text-muted); font-size: 12.5px; }
@media (pointer: coarse) {
  .spov-icon-btn { width: 44px; height: 44px; }
  .spov-create { min-height: 44px; }
  .spov-open,
  .spov-group-title,
  .spov-filter-chip,
  .spov-filter-reset { min-height: 44px; }
}
</style>
