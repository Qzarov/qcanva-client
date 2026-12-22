<template>
  <section class="dash-section shared-feed spov" data-dashboard-view="spaces" data-spaces-overview>
    <div class="spov-head">
      <h2 class="spov-title">{{ t('spaces') }}</h2>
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

      <div v-else-if="!groups.length" class="dash-empty" data-spaces-empty-groups>{{ t('spovSpaceEmpty') }}</div>

      <ExplorerTableView
        v-else-if="viewMode === 'table'"
        :rows="[]"
        :groups="tableGroups"
        :show-row-menu-button="false"
        :hide-source="!showColumn('recipient')"
        :hide-albums="!showColumn('space')"
        :show-role="showColumn('access')"
        :role-heading="t('spovSortAccess')"
        :hide-type="!showColumn('type')"
        :hide-modified="!showColumn('date')"
        :hide-size="!showColumn('size')"
        :source-heading="t('spovRecipientColumn')"
        :empty-text="t('spovSpaceEmpty')"
        :single-click-open="true"
        @open="openRow"
        @album-click="onSpaceClick"
        @row-pointerenter="(row, el, ev) => onItemEnter(row.raw as SpaceOverviewItem, el, ev)"
        @row-pointermove="(_row, el, ev) => onItemMove(el, ev)"
        @row-pointerleave="onItemLeave"
      >
        <template #group-head="{ group }">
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
        </template>
        <template #source="{ row }">
          <span class="spov-recipients" @click.stop>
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
        <template #row-actions="{ row }">
          <span class="spov-row-actions">
            <button
              v-if="canCopy(row.raw as SpaceOverviewItem)"
              type="button"
              class="spov-icon-btn"
              :title="t('spovCopyLink')"
              :aria-label="t('spovCopyLink')"
              data-spaces-copy-link
              @click.stop="copyLink(row.raw as SpaceOverviewItem)"
            ><Link2 :size="15" aria-hidden="true" /></button>
            <button
              v-if="canShare(row.raw as SpaceOverviewItem)"
              type="button"
              class="spov-icon-btn"
              :title="t('spovShare')"
              :aria-label="t('spovShare')"
              data-spaces-share-item
              @click.stop="shareItem(row.raw as SpaceOverviewItem)"
            ><Share2 :size="15" aria-hidden="true" /></button>
          </span>
        </template>
      </ExplorerTableView>

      <div v-else class="shared-groups spov-groups">
        <section v-for="group in groups" :key="group.key" class="shared-group" :data-spaces-group="group.key">
          <div v-if="group.space" class="spov-group-head" data-spaces-group-head>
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
          <div v-else-if="group.title" class="spov-group-head" data-spaces-group-head>
            <span class="spov-group-heading">{{ group.title }}</span>
            <span class="spov-group-count">{{ group.items.length }}</span>
          </div>
          <p v-if="!group.items.length" class="spov-group-empty" data-spaces-group-empty>{{ t('spovSpaceEmpty') }}</p>
          <div v-else class="dash-grid" data-feed-grid="spaces">
            <article
              v-for="item in group.items"
              :key="`${item.key}::${group.key}`"
              class="canvas-card shared-card spov-card"
              tabindex="0"
              role="link"
              :data-spaces-item="item.key"
              @click="open(item)"
              @keydown.enter.self.prevent="open(item)"
              @pointerenter="onItemEnter(item, $event.currentTarget as Element, $event)"
              @pointermove="onItemMove($event.currentTarget as Element, $event)"
              @pointerleave="onItemLeave"
              @pointerdown="onItemLeave"
            >
              <div class="shared-thumb">
                <img v-if="item.previewUrl" :src="item.previewUrl" alt="" loading="lazy" />
                <ResourceIcon v-else :kind="item.kind" :size="30" />
              </div>
              <div class="card-title card-title-with-icon">
                <ResourceIcon :kind="item.kind" />
                <span class="card-title-text" :title="item.title">{{ item.title }}</span>
              </div>
              <div class="shared-badges" data-spaces-badges>
                <span v-if="showBadge('access')" class="shared-badge" data-spaces-badge="access">{{ labels.access[accessOf(item)] }}</span>
                <template v-if="showBadge('space')">
                  <button
                    v-for="space in spaceChips(item, group)"
                    :key="space.id"
                    type="button"
                    class="shared-badge is-album"
                    :title="t('spovFilterBySpace')"
                    data-spaces-space-chip
                    @click.stop="quickFilterSpace(space.id)"
                  >{{ space.name }}</button>
                  <span v-if="!item.spaces.length && state.sort[0] !== 'space'" class="shared-badge" data-spaces-badge="space">{{ t('spovNoSpace') }}</span>
                </template>
                <template v-if="showBadge('recipient')">
                  <span
                    v-for="recipient in recipientsOf(item).slice(0, MAX_RECIPIENT_CHIPS)"
                    :key="recipientKey(recipient)"
                    class="spov-recipient-wrap"
                    data-spaces-recipient
                    @click.stop
                  >
                    <AuthorContactPopover :person="personOf(recipient)" :show-filter="true" @filter-owner="quickFilterRecipient" />
                  </span>
                  <span v-if="recipientsOf(item).length > MAX_RECIPIENT_CHIPS" class="shared-badge">{{ t('spovRecipientsMore').replace('{n}', String(recipientsOf(item).length - MAX_RECIPIENT_CHIPS)) }}</span>
                  <span v-if="!recipientsOf(item).length && item.hasPublicLink && state.sort[0] !== 'recipient'" class="shared-badge" data-spaces-badge="recipient">{{ t('spovOnlyLink') }}</span>
                </template>
                <span v-if="showBadge('type')" class="shared-badge" data-spaces-badge="type">{{ labels.types[overviewTypeOf(item)] }}</span>
                <span v-if="showBadge('date')" class="shared-badge" data-spaces-badge="date">{{ dateLabel(item) }}</span>
                <span v-if="showBadge('size') && item.sizeBytes" class="shared-badge" data-spaces-badge="size">{{ formatFileSize(item.sizeBytes) }}</span>
              </div>
              <div v-if="canCopy(item) || canShare(item)" class="spov-actions">
                <button
                  v-if="canCopy(item)"
                  type="button"
                  class="spov-icon-btn"
                  :title="t('spovCopyLink')"
                  :aria-label="t('spovCopyLink')"
                  data-spaces-copy-link
                  @click.stop="copyLink(item)"
                ><Link2 :size="15" aria-hidden="true" /></button>
                <button
                  v-if="canShare(item)"
                  type="button"
                  class="spov-icon-btn"
                  :title="t('spovShare')"
                  :aria-label="t('spovShare')"
                  data-spaces-share-item
                  @click.stop="shareItem(item)"
                ><Share2 :size="15" aria-hidden="true" /></button>
              </div>
            </article>
          </div>
        </section>
        <p v-if="truncated" class="shared-note">{{ t('spovTruncated') }}</p>
      </div>
    </template>

    <SharedHoverTooltip ref="tooltipRef" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CalendarDays, FolderOpen, HardDrive, Inbox, KeyRound, Link2, Plus, Share2, Shapes, Users, X } from '@lucide/vue';
import { formatFileSize } from '../../api/drive';
import { getPublicOrigin } from '../../api/public-origin';
import { spacesApi, type SpaceOverviewItem, type SpaceOverviewRecipient, type SpaceOverviewSpace } from '../../api/spaces';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import {
  accessOf,
  defaultDir,
  filterOverview,
  groupOverview,
  hasLink,
  overviewTypeOf,
  recipientKey,
  recipientName,
  sharePayloadOfItem,
  sharePayloadOfSpace,
  SPACES_ACCESS_FILTERS,
  SPACES_ITEM_TYPES,
  SPACES_NO_SPACE,
  SPACES_SORT_KEYS,
  suppressedBadges,
  useSpacesOverview,
  type SpacesAccessFilter,
  type SpacesDir,
  type SpacesGroup,
  type SpacesItemType,
  type SpacesLabels,
  type SpacesSharePayload,
} from '../../composables/useSpacesOverview';
import { useToast } from '../../composables/useToast';
import { formatFileDateTime } from '../../dashboard/file-info';
import { sanitizeInternalRoute } from '../../notifications/handleDisplay';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import ResourceIcon from '../ResourceIcon.vue';
import AuthorContactPopover, { type AuthorContactPerson } from '../sharing/AuthorContactPopover.vue';
import SharedHoverTooltip, { type SharedTooltipInfo } from '../sharing/SharedHoverTooltip.vue';
import ExplorerTableView, { type ExplorerTableGroup, type ExplorerTableRow } from './ExplorerTableView.vue';
import type { FeedFacetsBinding, SearchCustomFacetGroup } from './feedFacets';

const props = withDefaults(defineProps<{ query?: string }>(), { query: '' });
const emit = defineEmits<{
  facets: [binding: FeedFacetsBinding | null];
  'open-space': [spaceId: string];
  'create-space': [];
  share: [payload: SpacesSharePayload];
}>();

const MAX_RECIPIENT_CHIPS = 3;

const router = useRouter();
const route = useRoute();
const { t, locale } = useI18n();
const toast = useToast();
const { viewMode } = useExplorerLayoutPrefs();
const {
  state, filters, setSort, toggleDir, toggleBadge, resetSort, toggleAccess, toggleSpace, toggleRecipient, toggleType,
  quickFilterSpace, quickFilterRecipient, applyAccessPreset, resetFilters,
} = useSpacesOverview();

const spaces = ref<SpaceOverviewSpace[]>([]);
const items = ref<SpaceOverviewItem[]>([]);
const loading = ref(false);
const loadError = ref(false);
const truncated = ref(false);
const tooltipRef = ref<InstanceType<typeof SharedHoverTooltip> | null>(null);

async function load() {
  loading.value = true;
  loadError.value = false;
  try {
    const result = await spacesApi.overview();
    spaces.value = Array.isArray(result?.spaces) ? result.spaces : [];
    items.value = Array.isArray(result?.items) ? result.items : [];
    truncated.value = Boolean(result?.truncated);
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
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
const groups = computed<SpacesGroup[]>(() => {
  const narrowed = Boolean(props.query.trim()) || filters.access.length > 0 || filters.recipients.length > 0 || filters.types.length > 0;
  return groupOverview(visible.value, ownSpaces.value, state, labels.value, { includeEmptySpaces: !narrowed, spaceFilter: filters.spaces });
});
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

const facetGroups = computed<SearchCustomFacetGroup[]>(() => {
  const noSpaceCount = items.value.filter((item) => !item.spaces?.length).length;
  const typeCounts = new Map<SpacesItemType, number>();
  for (const item of items.value) typeCounts.set(overviewTypeOf(item), (typeCounts.get(overviewTypeOf(item)) ?? 0) + 1);
  return [
    {
      key: 'access',
      label: t('spovFacetAccess'),
      options: SPACES_ACCESS_FILTERS.map((key) => ({ key, label: accessLabels.value[key], active: filters.access.includes(key) })),
    },
    {
      key: 'spaces',
      label: t('spovFacetSpaces'),
      options: [
        { key: SPACES_NO_SPACE, label: t('spovNoSpace'), count: noSpaceCount, active: filters.spaces.includes(SPACES_NO_SPACE) },
        ...ownSpaces.value.map((space) => ({ key: space.id, label: space.name, count: space.itemCount, active: filters.spaces.includes(space.id) })),
      ],
    },
    {
      key: 'recipients',
      label: t('spovFacetRecipients'),
      options: recipientPool.value.map((person) => ({ key: person.id, label: person.name, count: person.count, active: filters.recipients.includes(person.id) })),
    },
    {
      key: 'types',
      label: t('spovFacetTypes'),
      options: SPACES_ITEM_TYPES
        .filter((type) => typeCounts.has(type) || filters.types.includes(type))
        .map((type) => ({ key: type, label: labels.value.types[type], count: typeCounts.get(type) ?? 0, active: filters.types.includes(type) })),
    },
  ];
});

function toggleFacet(groupKey: string, optionKey: string) {
  if (groupKey === 'access') toggleAccess(optionKey as SpacesAccessFilter);
  else if (groupKey === 'spaces') toggleSpace(optionKey);
  else if (groupKey === 'recipients') toggleRecipient(optionKey);
  else if (groupKey === 'types') toggleType(optionKey as SpacesItemType);
}

watch(facetGroups, (groupsNow) => {
  emit('facets', { groups: groupsNow, toggle: toggleFacet, reset: resetFilters });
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

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru' : 'en', { day: 'numeric', month: 'short' }));
function dateLabel(item: SpaceOverviewItem): string {
  const parsed = new Date(item.updatedAt ?? item.addedAt);
  return Number.isNaN(parsed.getTime()) ? '' : dateFormat.value.format(parsed);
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

const canCopy = (item: SpaceOverviewItem) => hasLink(item) && Boolean(item.publicUrl);
const canShare = (item: SpaceOverviewItem) => sharePayloadOfItem(item) !== null;

function absoluteUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${getPublicOrigin().replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`;
}

async function copyLink(item: SpaceOverviewItem) {
  if (!canCopy(item)) return;
  try {
    if (!navigator.clipboard) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(absoluteUrl(item.publicUrl as string));
    toast.show(t('spovLinkCopied'), 'success', 2500, { key: 'spaces-copy-link' });
  } catch {
    toast.show(t('spovCopyFailed'), 'error', 3500, { key: 'spaces-copy-link' });
  }
}

function shareItem(item: SpaceOverviewItem) {
  const payload = sharePayloadOfItem(item);
  if (payload) emit('share', payload);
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
const onSpaceClick = (idOrName: string) => quickFilterSpace(idOrName);

defineExpose({ reload: load, load });
</script>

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
.spov-group-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-bottom: 8px;
  min-width: 0;
}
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
.spov-card { display: flex; flex-direction: column; gap: 6px; cursor: pointer; }
.spov-actions { display: flex; align-items: center; gap: 2px; margin-top: auto; }
.spov-row-actions { display: inline-flex; align-items: center; gap: 2px; }
.spov-recipients { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.spov-recipient-wrap { display: inline-flex; align-items: center; min-width: 0; max-width: 100%; font-size: 11.5px; color: var(--ui-text-muted); }
.shared-thumb {
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
  color: var(--ui-text-muted);
}
.shared-thumb img { width: 100%; height: 100%; object-fit: cover; }
.shared-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; width: 100%; }
.shared-badge {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  padding: 1px 8px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.shared-badge.is-album { cursor: pointer; color: var(--ui-text); border-color: color-mix(in srgb, var(--color-brands) 40%, transparent); background: color-mix(in srgb, var(--color-brands) 12%, transparent); }
.spov-empty { display: grid; justify-items: center; gap: 10px; padding: 48px 16px; color: var(--ui-text-muted); text-align: center; }
.spov-empty p { max-width: 420px; margin: 0; font-size: 14px; }
.shared-note { margin: 0; color: var(--ui-text-muted); font-size: 12.5px; }
@media (pointer: coarse) {
  .shared-badge.is-album { min-height: 28px; display: inline-flex; align-items: center; }
  .spov-icon-btn { width: 44px; height: 44px; }
  .spov-create { min-height: 44px; }
}
</style>
