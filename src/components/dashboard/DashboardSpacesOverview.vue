<template>
  <section
    ref="rootEl"
    class="dash-section shared-feed spov"
    :class="{ 'has-scrubber': spacesLayout !== 'tree' && groups.length > 1 }"
    data-dashboard-view="spaces"
    data-spaces-overview
    data-feed-view
    @click="sel.onBackgroundClick"
  >
    <!-- Before the title: at rest the sort pill lies on the title line, so every Space head has the whole row. -->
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

    <div class="spov-head">
      <h2 class="spov-title">{{ t('spacesTab') }}</h2>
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
      <button type="button" class="spov-filter-reset" data-spaces-filter-reset @click="resetAll">{{ t('resetFilters') }}</button>
    </div>

    <div v-if="loading && !items.length && !spaces.length" class="dash-loading" aria-busy="true">{{ t('loading') }}</div>

    <div v-else-if="loadError && !items.length && !spaces.length" class="dash-empty" role="alert" data-spaces-error>
      {{ t('spovLoadFailed') }}
      <button type="button" class="dash-empty-reset" @click="load">{{ t('retry') }}</button>
    </div>

    <template v-else>
      <div v-if="!items.length && !spaces.length" class="spov-empty" data-spaces-empty>
        <Inbox :size="28" aria-hidden="true" />
        <p>{{ t(mineOnly ? 'spovMineEmpty' : 'spovEmpty') }}</p>
        <button type="button" class="spov-create" data-spaces-empty-create @click="emit('create-space')">
          <SpacePlusIcon :size="17" />
          <span>{{ t('spovCreate') }}</span>
        </button>
        <button v-if="mineOnly" type="button" class="dash-empty-reset" data-spaces-show-all @click="mineOnly = false">{{ t('spovShowAll') }}</button>
      </div>

      <div v-else-if="items.length && !visible.length" class="dash-empty" data-spaces-empty-filter>
        {{ t('noFilterMatches') }}
        <button type="button" class="dash-empty-reset" data-reset-filters @click="resetAll">{{ t('resetFilters') }}</button>
      </div>

      <template v-else>
        <div v-if="spacesLayout === 'tree'" ref="treeRoot" data-spaces-tree>
          <FeedTreeView
            v-if="viewMode === 'table'"
            :nodes="treeNodes"
            place-scope="spaces"
            :selected-keys="sel.selection.value"
            :preview-of="treePreviewOf"
            :empty-text="t('noFilterMatches')"
            :expand-matches="narrowed"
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
            place-scope="spaces"
            :selected-keys="sel.selection.value"
            :preview-of="treePreviewOf"
            :empty-text="t('noFilterMatches')"
            :expand-matches="narrowed"
            :compare="nodeCompare"
            :grouper="nodeGrouper"
            @groups="treeGroups = $event"
            :root-label="t('spacesTab')"
            :tile-of="tileOfNode"
            @open="openNode"
            @update:selected-keys="sel.set"
            @node-contextmenu="onNodeMenu"
            @children-loaded="onChildrenLoaded"
            @filter-person="quickFilterRecipient"
          />
          <FeedScrubber v-if="treeGroups.length > 1" :groups="treeScrubberGroups" :root="treeRoot" />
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
                <span class="spov-table-group" :class="{ 'spov-space-head': spaceForGroup(group.key) }" :data-feed-group="group.key" @contextmenu.prevent.stop="onSpaceMenu($event, group.key)">
                  <template v-if="spaceForGroup(group.key)">
                    <button
                      type="button"
                      class="spov-group-title"
                      :title="t('spovOpenSpace').replace('{name}', group.title)"
                      data-spaces-open-space
                      @click="emit('open-space', spaceForGroup(group.key)!.id)"
                    ><span class="spov-group-name">{{ group.title }}</span><ChevronRight :size="16" aria-hidden="true" /></button>
                    <span class="spov-group-count">{{ spaceForGroup(group.key) ? countLabel(spaceForGroup(group.key)!, group.count ?? 0) : group.count }}</span>
                    <span class="spov-access" data-spaces-space-access>{{ spaceAccessLabel(spaceForGroup(group.key)!) }}</span>
                    <span class="spov-group-spacer" />
                    <span class="spov-head-actions">
                      <button
                        v-for="action in headActions(spaceForGroup(group.key)!)"
                        :key="action.id"
                        type="button"
                        class="spov-act"
                        :class="{ 'is-on': action.pressed, 'is-done': action.done }"
                        :title="action.label"
                        :aria-label="`${action.label}: ${group.title}`"
                        :aria-pressed="action.pressed"
                        v-bind="{ [`data-spaces-${action.attr}`]: '' }"
                        @click.stop="action.run()"
                      ><component :is="action.icon" :size="isPhone ? 19 : 16" aria-hidden="true" /></button>
                    </span>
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
                  <span v-else-if="(row.raw as SpacesItem).from !== undefined">{{ fromLabel((row.raw as SpacesItem).from) }}</span>
                  <span v-else-if="(row.raw as SpaceOverviewItem).hasPublicLink">{{ t('spovOnlyLink') }}</span>
                  <span v-else>—</span>
                </span>
              </template>
            </ExplorerTableView>

            <div v-else class="shared-groups spov-groups">
              <section v-for="group in groups" :key="group.key" class="shared-group" :data-spaces-group="group.key" :data-feed-group="group.key">
                <div v-if="group.space" class="feed-group-head spov-space-head" data-spaces-group-head @contextmenu.prevent.stop="onSpaceMenu($event, group.key)">
                  <button
                    type="button"
                    class="spov-group-title"
                    :title="t('spovOpenSpace').replace('{name}', group.title)"
                    data-spaces-open-space
                    @click="emit('open-space', group.space.id)"
                  ><span class="spov-group-name">{{ group.title }}</span><ChevronRight :size="16" aria-hidden="true" /></button>
                  <span class="spov-group-count">{{ countLabel(group.space, group.items.length) }}</span>
                  <span class="spov-access" data-spaces-space-access>{{ spaceAccessLabel(group.space) }}</span>
                  <span class="spov-group-spacer" />
                  <span class="spov-head-actions">
                    <button
                      v-for="action in headActions(group.space)"
                      :key="action.id"
                      type="button"
                      class="spov-act"
                      :class="{ 'is-on': action.pressed, 'is-done': action.done }"
                      :title="action.label"
                      :aria-label="`${action.label}: ${group.title}`"
                      :aria-pressed="action.pressed"
                      v-bind="{ [`data-spaces-${action.attr}`]: '' }"
                      @click.stop="action.run()"
                    ><component :is="action.icon" :size="isPhone ? 19 : 16" aria-hidden="true" /></button>
                  </span>
                </div>
                <div v-else-if="group.title" class="feed-group-head" data-spaces-group-head>
                  <span class="spov-group-heading">{{ group.title }}</span>
                  <span class="spov-group-count">{{ group.items.length }}</span>
                </div>
                <p v-if="group.space?.status === 'failed'" class="spov-group-empty" data-spaces-group-failed>
                  {{ t('spovSpaceFailed') }}
                  <button type="button" class="dash-empty-reset" data-spaces-group-retry @click="retryForeign(group.space.id)">{{ t('retry') }}</button>
                </p>
                <!-- As many blanks as the Space holds, so what is below does not move when the tiles come. -->
                <div v-else-if="group.space?.status === 'loading' && !group.items.length && holds(group.space)" class="dash-grid q-tile-grid" data-spaces-group-loading aria-busy="true">
                  <span v-for="n in Math.min(holds(group.space), FOREIGN_PAGE)" :key="n" class="q-tile spov-blank" />
                </div>
                <p v-else-if="!group.items.length" class="spov-group-empty" data-spaces-group-empty>{{ t(group.space?.status === 'loading' ? 'loading' : 'spovSpaceEmpty') }}</p>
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
                <p v-if="group.space?.total" class="spov-group-empty" data-spaces-group-partial>
                  {{ t('spovSpacePartial').replace('{n}', String(FOREIGN_PAGE)).replace('{total}', String(group.space.total)) }}
                  <button type="button" class="dash-empty-reset" @click="emit('open-space', group.space.id)">{{ t('spovOpen') }}</button>
                </p>
              </section>
              <p v-if="truncated" class="shared-note">{{ t('spovTruncated') }}</p>
              <p v-for="note in partialNotes" :key="note.id" class="shared-note" data-spaces-partial-note>
                {{ note.text }}
                <button type="button" class="dash-empty-reset" @click="emit('open-space', note.id)">{{ t('spovOpen') }}</button>
              </p>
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
import { computed, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CalendarDays, Check, ChevronRight, ExternalLink, HardDrive, Heart, Inbox, KeyRound, Link2, Share2, Shapes, Users, X } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import SpacePlusIcon from '../SpacePlusIcon.vue';
import { useSpacesMineOnly } from '../../composables/useSpacesMineOnly';
import { hubRefusalMessage } from '../../api/hub-errors';
import { formatFileSize } from '../../api/drive';
import { getPublicOrigin } from '../../api/public-origin';
import { spacesApi, type SpaceOverviewItem, type SpaceOverviewRecipient, type SpaceOverviewSpace } from '../../api/spaces';
import { addToSpace, datePart, downloadFiles, openInNewTab, resolveTargetSpace, treeNodeAddable, treeNodePath, type FeedAddable, type TileMetaPart } from '../../composables/feedItemActions';
import { useCardPreviews, type CardPreviewSource } from '../../composables/useCardPreviews';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { copySpaceLink } from '../../composables/spaceLink';
import { toggleExplorerFavorite, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useFolderCovers } from '../../composables/useFolderCovers';
import { spaceAddPartialText, spaceAddReason, spaceCreatedEmptyText } from '../../composables/spaceAdd';
import { useI18n } from '../../composables/useI18n';
import { useSpaces } from '../../composables/useSpaces';
import {
  accessOf,
  compareOverviewNodes,
  FOREIGN_PAGE,
  isForeignItem,
  mergeForeign,
  useForeignSpaces,
  type SpacesItem,
  type SpacesSpace,
  defaultDir,
  filterOverview,
  groupOverview,
  dateBucket as overviewDateBucket,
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
import { groupNodesAs, type FeedTreeNode, type NodeBucket, type NodeGrouper, type NodeGroupSummary } from '../../dashboard/feed-tree';
import { buildExplorerPath } from '../../navigation/resourceUrls';
import { formatFileDateTime } from '../../dashboard/file-info';
import { joinFacts, objectsCount, shortDate } from '../../dashboard/tile-meta';
import { sanitizeInternalRoute } from '../../notifications/handleDisplay';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import AuthorContactPopover, { type AuthorContactPerson } from '../sharing/AuthorContactPopover.vue';
import SharedHoverTooltip, { type SharedTooltipInfo } from '../sharing/SharedHoverTooltip.vue';
import ExplorerContextMenu, { type ExplorerContextMenuItem } from './ExplorerContextMenu.vue';
import FeedCard from './FeedCard.vue';
import FeedCurtain from './FeedCurtain.vue';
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
  'space-menu': [event: MouseEvent, space: { id: string; name: string }];
  share: [payload: SpacesSharePayload];
  'update:selectedKeys': [keys: string[]];
  feedback: [kind: 'success' | 'error', message: string];
}>();

const MAX_PEOPLE = 2;

const router = useRouter();
const route = useRoute();
const { t, locale } = useI18n();
const toast = useToast();
const { viewMode, spacesLayout, favorites } = useExplorerLayoutPrefs();
const isPhone = useMediaQuery(LAYOUT.dashboardDrawer);
const { isCoarse } = useTouchDevice();
const {
  state, filters, setSort, toggleDir, toggleBadge, resetSort, toggleAccess, toggleSpace, toggleRecipient, toggleType, toggleRole, toggleDate,
  quickFilterSpace, quickFilterRecipient, applyAccessPreset, resetFilters,
} = useSpacesOverview();

const overviewSpaces = ref<SpaceOverviewSpace[]>([]);
const overviewItems = ref<SpaceOverviewItem[]>([]);
/** Other people's Spaces wait for the own feed, so they never show first and get pushed down. */
const overviewDone = ref(false);
const { foreign, load: loadForeign, retry: retryForeign } = useForeignSpaces();
const merged = computed(() => mergeForeign(
  overviewSpaces.value,
  overviewItems.value,
  overviewDone.value ? foreign.value : [],
  // Grouped by Space each one fills its own place; any other grouping would reshuffle, so it takes them all at once.
  state.sort[0] === 'space' || foreign.value.every((entry) => entry.status !== 'loading'),
));
// «Мои»: other people's Spaces go, with what is only in them; what is in no Space stays.
const mineOnly = useSpacesMineOnly();
const theirIds = computed(() => new Set(mineOnly.value
  ? merged.value.spaces.filter((space) => space.isOwner === false).map((space) => space.id)
  : []));
const spaces = computed(() => merged.value.spaces.filter((space) => !theirIds.value.has(space.id)));
const items = computed(() => (!mineOnly.value ? merged.value.items : merged.value.items.flatMap((item) => {
  if (isForeignItem(item)) return [];
  const own = item.spaces?.filter((ref) => !theirIds.value.has(ref.id)) ?? [];
  if (own.length === (item.spaces?.length ?? 0)) return [item];
  return own.length ? [{ ...item, spaces: own }] : [];
})));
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
  void loadForeign();
  try {
    const result = await spacesApi.overview();
    if (seq !== loadSeq) return;
    overviewSpaces.value = Array.isArray(result?.spaces) ? result.spaces : [];
    overviewItems.value = Array.isArray(result?.items) ? result.items : [];
    overviewDone.value = true;
    truncated.value = Boolean(result?.truncated);
  } catch {
    if (seq === loadSeq) {
      loadError.value = true;
      overviewDone.value = true;
    }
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
  foreign: t('spovForeign'),
  access: { both: t('spovAccessBoth'), link: t('spovAccessLink'), accounts: t('spovAccessAccounts'), private: t('spovAccessPrivate'), foreign: t('spovForeign') },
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
  groupOverview(visible.value, spaces.value, state, labels.value, { includeEmptySpaces: !narrowed.value, spaceFilter: filters.spaces }));
const scrubberGroups = computed(() => groups.value.map((group) => ({ key: group.key, label: group.title, count: group.items.length })));
const curtainGroups = computed(() => groups.value.map((group) => ({ key: group.key, title: group.title, count: group.space ? countLabel(group.space, group.items.length) : group.items.length })));
const suppressed = computed(() => suppressedBadges(state));
const resolvedDirs = computed<Record<string, SpacesDir>>(() => {
  const dirs: Record<string, SpacesDir> = {};
  for (const key of SPACES_SORT_KEYS) dirs[key] = state.dirs[key] ?? defaultDir(key);
  return dirs;
});

const sortKeys = computed(() => [
  { key: 'space', label: t('spovSortSpace'), icon: SpaceIcon, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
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
  shared: t('spovFilterShared'), link: t('spovFilterLink'), accounts: t('spovFilterAccounts'), private: t('spovFilterPrivate'), foreign: t('spovForeign'),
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

const spaceNames = computed(() => new Map(spaces.value.map((space) => [space.id, space.name])));
const groupSpaceMap = computed(() => {
  const map = new Map<string, SpacesSpace>();
  for (const group of groups.value) if (group.space) map.set(group.key, group.space);
  return map;
});
const spaceForGroup = (key: string): SpacesSpace | null => groupSpaceMap.value.get(key) ?? null;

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
    (item) => (isForeignItem(item) ? ['foreign'] : [
      ...(isSharedItem(item) ? ['shared'] : ['private']),
      ...(hasLink(item) ? ['link'] : []),
      ...(hasAccounts(item) ? ['accounts'] : []),
    ])),
  facet('spaces', t('spovFacetSpaces'),
    [{ key: SPACES_NO_SPACE, label: t('spovNoSpace') }, ...spaces.value.map((space) => ({ key: space.id, label: space.name }))],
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
  emit('facets', { groups: groupsNow, toggle: toggleFacet, reset: resetAll, results });
}, { immediate: true });
onBeforeUnmount(() => emit('facets', null));

/** «Сбросить» takes off everything the chips name, «Мои» too. */
function resetAll() {
  mineOnly.value = false;
  resetFilters();
}

const activeFilterChips = computed(() => {
  const chips: Array<{ key: string; label: string; remove: () => void }> = [];
  // Says why the list is shorter.
  if (mineOnly.value) chips.push({ key: 'mine', label: t('spovMineOnly'), remove: () => { mineOnly.value = false; } });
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

const fromLabel = (name: string | undefined) => (name ? t('spovFrom').replace('{name}', name) : t('spovForeign'));
/** A Space only partly loaded says how much of it is here. */
function countLabel(space: SpacesSpace, shown: number): string {
  if (space.status === 'loading' && !shown) return '…';
  if (space.status === 'failed') return '—';
  return space.total ? t('spovShownOf').replace('{n}', String(shown)).replace('{total}', String(space.total)) : String(shown);
}

/** Grouped by something else, no head stands for a Space: what is not loaded is said under the feed. */
const partialNotes = computed(() => (state.sort[0] === 'space' ? [] : spaces.value.flatMap((space) => (space.total
  ? [{ id: space.id, text: `${space.name}: ${t('spovSpacePartial').replace('{n}', String(FOREIGN_PAGE)).replace('{total}', String(space.total))}` }]
  : []))));

function spaceAccessLabel(space: SpacesSpace): string {
  if (space.from !== undefined) {
    // Until the owner is known there is nothing true to say but the role.
    const role = t(space.role === 'editor' ? 'sharedRoleEditor' : 'sharedRoleViewer');
    return space.from ? `${fromLabel(space.from)} · ${role}` : role;
  }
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
  if (isForeignItem(item)) {
    // Under the Space grouping the head already says whose it is.
    const from: TileMetaPart[] = group?.space?.from !== undefined ? [] : [{ key: 'from', text: fromLabel((item as SpacesItem).from) }];
    return [...from, ...datePart(stampOf(item), locale.value)];
  }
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

// ----- the buttons over each Space: one capsule; the name opens, the rest is in its menu -----
interface HeadAction {
  id: string;
  /** The button is `[data-spaces-<attr>]`. */
  attr: string;
  label: string;
  icon: Component;
  pressed?: boolean;
  done?: boolean;
  run: () => void;
}

const copiedSpace = ref('');
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(copiedTimer));

async function copyLinkOfSpace(spaceId: string) {
  try {
    const { open: forAnyone } = await copySpaceLink(spaceId);
    copiedSpace.value = spaceId;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { copiedSpace.value = ''; }, 1600);
    toast.show(t(forAnyone ? 'spaceLinkCopiedOpen' : 'spaceLinkCopiedMembers'), 'success', 2500, { key: 'spaces-copy-link' });
  } catch {
    toast.show(t('spovCopyFailed'), 'error', 3500, { key: 'spaces-copy-link' });
  }
}

function headActions(space: SpacesSpace): HeadAction[] {
  // The same list the menu of a Space and Home's «Избранное» read.
  const favoriteKey = `space:${space.id}`;
  const favorite = favorites.value.includes(favoriteKey);
  const copied = copiedSpace.value === space.id;
  const actions: HeadAction[] = [
    { id: 'link', attr: 'copy-space-link', label: t('copyLink'), icon: copied ? Check : Link2, done: copied, run: () => void copyLinkOfSpace(space.id) },
    {
      id: 'favorite', attr: 'favorite-space', icon: Heart, pressed: favorite,
      label: t(favorite ? 'explorerRemoveFromFavorites' : 'explorerAddToFavorites'),
      run: () => { toggleExplorerFavorite(favoriteKey); },
    },
  ];
  // Only an owner hands a Space out; someone else's has its link and the heart.
  if (space.from === undefined) actions.unshift({ id: 'share', attr: 'share-space', label: t('spovShare'), icon: Share2, run: () => emit('share', sharePayloadOfSpace(space)) });
  if (isPhone.value) actions.push({ id: 'tab', attr: 'tab-space', label: t('openInNewTab'), icon: ExternalLink, run: () => openInNewTab(buildExplorerPath({ kind: 'space', spaceId: space.id })) });
  return actions;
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

/** Saved from a public link: the Drive has nothing to list for it, so it opens on the page of the link. */
const opensByLink = (item: SpaceOverviewItem) => /^\/[sw]\//.test(item.openUrl ?? '');

const { load: loadFolderCovers, coversOf } = useFolderCovers();
watch([items, viewMode], ([list, mode]) => mode !== 'table' && loadFolderCovers(list.filter((item) => item.targetType === 'folder' && !opensByLink(item)).map((item) => item.targetId)));

// The overview carries no Space covers; the app's own list of Spaces does.
const { spaces: knownSpaces, load: loadSpaces } = useSpaces();
/** How many objects a Space holds, its folders' included; only the list of Spaces counts those. */
const listedTotals = computed(() => new Map(knownSpaces.value.map((space) => [space.id, space.totalCount])));
const holds = (space: SpacesSpace): number => listedTotals.value.get(space.id) ?? space.itemCount ?? 0;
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
  const foreignOne = isForeignItem(item);
  const addable = foreignOne ? null : addableOf(item);
  return {
    selectKey: selectKeyOf(item),
    name: item.title,
    kind: item.kind,
    openPath: sanitizeInternalRoute(item.openUrl),
    open: () => open(item),
    share: foreignOne ? null : sharePayloadOfItem(item),
    publicUrl: hasLink(item) ? item.publicUrl : null,
    fileId: item.targetType === 'file' ? item.targetId : null,
    addable,
    inSpaces: (item.spaces ?? []).map((space) => space.id),
    // A folder gets into a Space as a source; taking it out needs the Space itself.
    removeFrom: spaceId && addable && !addable.folderId ? spaceId : null,
  };
}

function targetOfSpace(space: SpacesSpace): Target {
  const openPath = buildExplorerPath({ kind: 'space', spaceId: space.id });
  return {
    selectKey: `space:${space.id}`, name: space.name, kind: 'space', openPath,
    open: () => emit('open-space', space.id), share: space.from === undefined ? sharePayloadOfSpace(space) : null,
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
  // Inside someone else's Space there is nothing to move or copy, only to open.
  const theirs = spaces.value.some((space) => space.id === raw.spaceId && space.from !== undefined);
  const addable = theirs ? null : treeNodeAddable(node);
  const openPath = theirs && (raw.item?.origin === 'yandex' || raw.item?.kind === 'file')
    ? buildExplorerPath({ kind: 'space', spaceId: raw.spaceId! })
    : treeNodePath(node);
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
/** The menu of a Space is the app's own one: it can rename, delete or leave it. */
function onSpaceMenu(event: MouseEvent, groupKey: string) {
  const space = spaceForGroup(groupKey);
  if (space) emit('space-menu', event, { id: space.id, name: space.name });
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
  toast.show(message, kind, 3500, { key: 'spaces-feed-action' });
  if (!own) emit('feedback', kind, message);
}

async function addTargets(spaceId: string | undefined, targets: readonly Target[]) {
  const parts = targets.flatMap((target) => (target.addable ? [target.addable] : []));
  if (!parts.length) return;
  try {
    const id = await resolveTargetSpace(spaceId, t);
    if (!id) return;
    const result = await addToSpace(id, parts);
    if (result.failed) return await reportRefused(result, !spaceId);
    report('success', t('feedAddedToSpace'));
    await load();
  } catch (err) {
    report('error', hubRefusalMessage(err) ?? t('spaceActionFailed'));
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
  const byLink = opensByLink(item);
  const isFolder = !byLink && item.targetType === 'folder';
  const isSpace = !byLink && item.targetType === 'space';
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
    meta: isForeignItem(item) ? fromLabel((item as SpacesItem).from) : labels.value.access[accessOf(item)],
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
  for (const space of spaces.value) {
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
      heap: true,
      count: matches ? matches.length : holds(space),
      updatedAt: space.updatedAt,
      meta: spaceAccessLabel(space),
      ...(matches
        ? { children: matches.map((item) => itemNode(item, key, space.id)) }
        : { loadChildren: () => feedTree.spaceChildren(space.id) }),
      raw: { space },
    });
  }
  const known = new Set(spaces.value.map((space) => space.id));
  const loose = visible.value.filter((item) => !item.spaces?.some((ref) => known.has(ref.id)));
  // Narrowed to «Вне Space» alone: its objects at once, with no folder around them to open first.
  if (only.length === 1 && only[0] === SPACES_NO_SPACE) return loose.map((item) => itemNode(item, SPACES_NO_SPACE, undefined));
  if (loose.length) {
    branches.push({
      key: SPACES_NO_SPACE,
      kind: 'folder',
      name: t('spovNoSpace'),
      isBranch: true,
      heap: true,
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
  if (space && (space as SpacesSpace).from !== undefined) return { parts: [{ key: 'from', text: spaceAccessLabel(space) }], coverUrls: coversOfSpace(space.id), menu: true };
  if (space) return { parts: sharedWith(space.recipients ?? [], space.hasPublicLink, space.updatedAt, showColumn), coverUrls: coversOfSpace(space.id), menu: true };
  // «Вне Space» is only a heap: there is nothing to do with it as a whole.
  if (node.key === SPACES_NO_SPACE) return { parts: [{ key: 'count', text: joinFacts(objectsCount(node.count ?? 0, t, locale.value), shortDate(node.updatedAt, locale.value)) }], menu: false };
  return {};
}

const treeRoot = ref<HTMLElement | null>(null);
const treeGroups = ref<NodeGroupSummary[]>([]);
const treeScrubberGroups = computed(() => treeGroups.value.map((group) => ({ key: group.key, label: group.title, count: group.count })));
function dateBucketOfNode(node: FeedTreeNode): NodeBucket {
  const { key } = overviewDateBucket({ updatedAt: node.updatedAt ?? '' } as SpaceOverviewItem);
  return { key, title: labels.value.dates[key] };
}
/**
 * «Папки» as tiles group a level by the first sort key that says something there: inside one
 * Space the Space does not, and its own objects have only a date and a type.
 */
const nodeGrouper = computed<NodeGrouper>(() => {
  const snapshot = { sort: [...state.sort], dirs: { ...state.dirs }, badges: [] };
  const names = labels.value;
  return (nodes) => {
    const overview = nodes.map((node) => (node as OverviewNode).raw?.overview);
    const shares = overview.every(Boolean);
    const sort = snapshot.sort.filter((key) => (shares ? key !== 'space' : key === 'date' || key === 'type'));
    if (!sort.length) return null;
    const items = shares ? overview as SpaceOverviewItem[] : nodes.map((node) => (node as OverviewNode).raw?.overview ?? ({
      key: node.key, title: node.name, kind: node.kind, mime: node.mime, updatedAt: node.updatedAt ?? '', addedAt: '',
    }) as unknown as SpaceOverviewItem);
    return groupNodesAs(nodes, items, (list) => groupOverview(list, [], { ...snapshot, sort }, names));
  };
});
const treeColumns = computed(() => [
  { key: 'access', label: t('spovSortAccess') },
  { key: 'recipient', label: t('spovRecipientColumn') },
]);
function treeCellOf(node: FeedTreeNode, key: string): string {
  const { overview, space } = (node as OverviewNode).raw ?? {};
  if (key === 'access') return overview ? labels.value.access[accessOf(overview)] : space ? spaceAccessLabel(space) : '';
  const people = overview ? recipientsOf(overview) : space?.recipients ?? [];
  return people.map(recipientName).join(', ') || ((overview ?? space)?.hasPublicLink ? t('spovOnlyLink') : '');
}
/** The folder table is sorted by its own headings. */
const showSortBar = computed(() => !(viewMode.value === 'table' && spacesLayout.value === 'tree'));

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
  const raw = (node as OverviewNode).raw;
  if (raw?.item && (raw.item.origin === 'yandex' || raw.item.kind === 'file') && spaces.value.some((s) => s.id === raw.spaceId && s.from !== undefined)) {
    return emit('open-space', raw.spaceId!);
  }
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
.spov-blank { background: var(--ui-surface-subtle); cursor: default; }
.spov-head {
  display: flex;
  align-items: center;
  min-height: 44px;
  margin-bottom: 8px;
}
.spov-title { margin: 0; font-size: 18px; }
/* At rest the pill lies on the title line: the curtain takes no height of its own, on a phone too. */
.spov :deep(.feed-curtain) { height: 0; }
/* The pill ends where the section buttons end: at the edge of the content, beside the scrubber. */
@media (min-width: 900px) and (pointer: fine) {
  .spov :deep(.feed-curtain-sort) { right: 0; }
  .spov.has-scrubber :deep(.feed-curtain-sort) { right: 66px; }
}
.spov-create {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ui-glass-accent-border, var(--ui-border));
  border-radius: 999px;
  background: var(--ui-glass-accent-bg, var(--ui-surface-subtle));
  color: var(--ui-glass-accent-text, var(--ui-text));
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1);
}
.spov-create:active { transform: scale(0.97); }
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
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 16px;
  font-weight: 700;
  text-align: left;
  cursor: pointer;
}
.spov-group-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.spov-group-title > svg { flex: none; color: var(--ui-text-muted); transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), color 160ms ease; }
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
.spov-group-count { color: var(--ui-text-muted); font-size: 12.5px; font-variant-numeric: tabular-nums; }
.spov-access { overflow: hidden; color: var(--ui-text-muted); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
.spov-access::before { content: '·'; margin-right: 10px; }
/* The hairline ties the name to its buttons across a wide row. */
.spov-group-spacer { flex: 1 1 0; height: 1px; background: var(--ui-glass-border, var(--ui-border)); }
.spov-head-actions {
  display: inline-flex;
  flex: none;
  border-radius: 999px;
  /* One round plate for the neighbours, as the phone's header capsules (23-mobile-chrome.css). */
  background: var(--ui-glass-tint), var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  box-shadow: inset 0 0 0 1px var(--ui-glass-border, var(--ui-border));
}
/* No ground of its own: the plate is under all of them. */
.spov-act {
  display: inline-grid;
  place-items: center;
  width: 36px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-secondary);
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease, color 140ms ease;
}
.spov-act:active { transform: scale(0.92); }
.spov-act.is-on,
.spov-act.is-done { color: var(--ui-glass-accent-text, var(--ui-text)); }
.spov-act.is-on :deep(svg) { fill: currentColor; }
.spov-space-head button:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
.spov-space-head .spov-act:focus-visible { outline-offset: -3px; }
@media (hover: hover) and (pointer: fine) {
  .spov-act:hover { background: var(--ui-glass-btn-hover); color: var(--ui-text); }
  .spov-group-title:hover .spov-group-name { text-decoration: underline; text-underline-offset: 3px; }
  .spov-group-title:hover > svg { color: var(--ui-text); transform: translateX(2px); }
}
/* No head stands beside the sort pill here (feed-shell.css keeps room for it in the other feeds). */
.spov-groups > .shared-group > .feed-group-head { padding-right: 0; padding-left: 2px; }
.spov-table-group.spov-space-head { padding-block: 2px; }
.spov-group-empty { margin: 0; color: var(--ui-text-muted); font-size: 13px; }
.spov-recipients { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.spov-empty { display: grid; justify-items: center; gap: 10px; padding: 48px 16px; color: var(--ui-text-muted); text-align: center; }
.spov-empty p { max-width: 420px; margin: 0; font-size: 14px; }
.shared-note { margin: 0; color: var(--ui-text-muted); font-size: 12.5px; }
@media (pointer: coarse) {
  .spov-act { width: 44px; height: 44px; }
  .spov-create { min-height: 44px; padding: 0 16px 0 13px; }
  .spov-group-title { min-height: 26px; }
  .spov-filter-chip,
  .spov-filter-reset { min-height: 44px; }
  /* The whole upper half of the head opens the Space, not only the letters. */
  .spov-group-title { position: relative; }
  .spov-group-title::after { content: ''; position: absolute; inset: -9px 0; }
}
@media (max-width: 640px) {
  /* Two quiet lines beside the buttons: the name has the first one to itself. */
  .spov-space-head {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-rows: auto auto;
    align-content: center;
    align-items: center;
    column-gap: 6px;
    row-gap: 0;
  }
  .spov-space-head > .spov-group-title { grid-area: 1 / 1 / 2 / 3; justify-self: start; }
  .spov-space-head > .spov-group-count { grid-area: 2 / 1; }
  .spov-space-head > .spov-access { grid-area: 2 / 2; font-size: 12px; }
  .spov-space-head > .spov-access::before { margin-right: 6px; }
  .spov-space-head > .spov-group-spacer { display: none; }
  .spov-space-head > .spov-head-actions { grid-area: 1 / 3 / 3 / 4; }
}
@media (max-width: 379.98px) {
  /* The narrowest phones: the name keeps the whole line, the buttons stand beside the facts. */
  .spov-space-head > .spov-group-title { grid-column: 1 / -1; }
  .spov-space-head > .spov-head-actions { grid-area: 2 / 3; }
}
@media (prefers-reduced-motion: reduce) {
  .spov-act,
  .spov-group-title > svg { transition: none; }
}
</style>
