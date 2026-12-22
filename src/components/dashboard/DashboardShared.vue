<template>
  <section class="dash-section shared-feed" data-dashboard-view="shared" data-section="shared" data-shared-feed>
    <div class="shared-head">
      <h2 class="shared-title">{{ t('sharedWithMe') }}</h2>
      <div class="shared-controls">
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

    <div v-if="loading && !items.length && !pendingItems.length" class="dash-loading" aria-busy="true">{{ t('loading') }}</div>

    <div v-else-if="loadError" class="dash-empty" role="alert" data-shared-error>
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

      <ExplorerTableView
        v-else-if="items.length && viewMode === 'table'"
        :rows="[]"
        :groups="tableGroups"
        :show-row-menu-button="false"
        :hide-source="!state.badges.includes('owner')"
        :hide-albums="!state.badges.includes('album')"
        :show-role="state.badges.includes('role')"
        :hide-type="!state.badges.includes('type')"
        :hide-modified="!state.badges.includes('date')"
        :hide-size="!state.badges.includes('size')"
        :source-heading="t('sharedOwnerColumn')"
        :single-click-open="true"
        @open="openRow"
        @album-click="onAlbumClick"
        @row-pointerenter="(row, el, ev) => onItemEnter(row.raw as IncomingShareItem, el, ev)"
        @row-pointermove="(_row, el, ev) => onItemMove(el, ev)"
        @row-pointerleave="onItemLeave"
      >
        <template v-if="notificationsEnabled" #source="{ row }">
          <AuthorContactPopover
            v-if="ownerPerson(row.raw as IncomingShareItem)"
            :person="ownerPerson(row.raw as IncomingShareItem)!"
            :show-filter="true"
            @filter-owner="quickFilterOwner"
          />
          <span v-else>—</span>
        </template>
      </ExplorerTableView>

      <div v-else-if="items.length" class="shared-groups">
        <section v-for="group in groups" :key="group.key" class="shared-group" :data-shared-group="group.key">
          <PhotosGroupHead
            v-if="group.title"
            class="shared-group-head"
            level="h1"
            :title="group.title"
            :count="group.items.length"
            :pressed="false"
            :selectable="false"
          />
          <div class="dash-grid" data-feed-grid="shared">
            <article
              v-for="item in group.items"
              :key="`${item.key}::${group.key}`"
              class="canvas-card shared-card"
              :class="{ 'is-unavailable': isClosed(item), 'is-just-added': justAddedKeys.has(item.key) }"
              :tabindex="isClosed(item) ? undefined : 0"
              :role="isClosed(item) ? undefined : 'link'"
              :aria-disabled="isClosed(item) ? 'true' : undefined"
              :data-shared-item="item.key"
              @click="open(item)"
              @keydown.enter.prevent="open(item)"
              @pointerenter="onItemEnter(item, $event.currentTarget as Element, $event)"
              @pointermove="onItemMove($event.currentTarget as Element, $event)"
              @pointerleave="onItemLeave"
              @pointerdown="onItemLeave"
            >
              <div class="shared-thumb">
                <img v-if="item.previewUrl && !isClosed(item)" :src="item.previewUrl" alt="" loading="lazy" />
                <ResourceIcon v-else :kind="item.kind" :size="30" />
              </div>
              <div class="card-title card-title-with-icon">
                <ResourceIcon :kind="item.kind" />
                <span class="card-title-text" :title="item.title">{{ item.title }}</span>
              </div>
              <div class="shared-badges" data-shared-badges>
                <span v-if="isClosed(item)" class="shared-badge is-danger" data-shared-reason>{{ closedReason(item) }}</span>
                <template v-if="showBadge('owner') && ownerDisplayName(item)">
                  <span v-if="notificationsEnabled && ownerPerson(item)" class="shared-owner-wrap" @click.stop>
                    <span class="shared-owner-prefix">{{ t('sharedFromOwner') }}</span>
                    <AuthorContactPopover
                      :person="ownerPerson(item)!"
                      :show-filter="true"
                      @filter-owner="quickFilterOwner"
                    />
                  </span>
                  <span v-else class="shared-badge">{{ t('sharedFromOwner') }} {{ ownerDisplayName(item) }}</span>
                </template>
                <template v-if="showBadge('album')">
                  <button
                    v-for="album in albumChips(item, group)"
                    :key="album.id"
                    type="button"
                    class="shared-badge is-album"
                    :title="t('sharedFilterByAlbum')"
                    data-shared-album-chip
                    @click.stop="quickFilterAlbum(album.id)"
                  >{{ album.name }}</button>
                  <span v-if="!item.albums.length && state.sort[0] !== 'album'" class="shared-badge">{{ t('sharedAlbumNone') }}</span>
                </template>
                <span v-if="showBadge('role') && !isClosed(item)" class="shared-badge">{{ labels.roles[item.role] }}</span>
                <span v-if="showBadge('type')" class="shared-badge">{{ labels.types[feedTypeOf(item)] }}</span>
                <span v-if="showBadge('date')" class="shared-badge">{{ dateLabel(item) }}</span>
                <span v-if="showBadge('size') && item.sizeBytes" class="shared-badge">{{ formatFileSize(item.sizeBytes) }}</span>
              </div>
              <button
                v-if="isClosed(item) && item.canRemoveMount && item.mountId"
                type="button"
                class="shared-remove"
                data-shared-remove
                @click.stop="removeItem(item)"
              >{{ t('sharedRemove') }}</button>
            </article>
          </div>
        </section>
        <p v-if="truncated" class="shared-note">{{ t('sharedTruncated') }}</p>
      </div>
    </template>

    <SharedHoverTooltip ref="tooltipRef" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { CalendarDays, FolderOpen, HardDrive, Inbox, KeyRound, Shapes, User, X } from '@lucide/vue';
import { formatFileSize } from '../../api/drive';
import { sharedMountsApi, type IncomingShareItem } from '../../api/sharedMounts';
import type { SpaceFeedType } from '../../api/spaces';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import {
  defaultDir,
  feedTypeOf,
  filterIncoming,
  groupIncoming,
  isClosed,
  SHARED_NO_ALBUM,
  SHARED_SORT_KEYS,
  suppressedBadges,
  useSharedView,
  type SharedDir,
  type SharedGroup,
  type SharedLabels,
} from '../../composables/useSharedView';
import { useSpaces } from '../../composables/useSpaces';
import { useToast } from '../../composables/useToast';
import { formatFileDateTime } from '../../dashboard/file-info';
import { formatDisplayName, formatPublicHandle, sanitizeInternalRoute } from '../../notifications/handleDisplay';
import { isNotificationsAndHandlesEnabled } from '../../notifications/notificationsFlag';
import { onIncomingMutated } from '../../notifications/useNotifications';
import { isSharedMountsEnabled } from '../../sharing/sharedMountsFlag';
import PhotosGroupHead from '../photos/PhotosGroupHead.vue';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import ResourceIcon from '../ResourceIcon.vue';
import AuthorContactPopover, { type AuthorContactPerson } from '../sharing/AuthorContactPopover.vue';
import SharedHoverTooltip, { type SharedTooltipInfo } from '../sharing/SharedHoverTooltip.vue';
import SharedPendingInvites from '../sharing/SharedPendingInvites.vue';
import ExplorerTableView, { type ExplorerTableGroup, type ExplorerTableRow } from './ExplorerTableView.vue';
import type { FeedFacetsBinding, SearchCustomFacetGroup } from './feedFacets';

const props = withDefaults(defineProps<{
  /** Search-bar text: filters the feed live (title / owner). */
  query?: string;
}>(), { query: '' });
const emit = defineEmits<{ facets: [binding: FeedFacetsBinding | null] }>();

const router = useRouter();
const { t, locale } = useI18n();
const toast = useToast();
const { spaces, load: loadSpaces } = useSpaces();
const { viewMode } = useExplorerLayoutPrefs();
const {
  state, setSort, toggleDir, toggleBadge, toggleType, toggleAlbum, toggleOwner, toggleRole, quickFilterAlbum, quickFilterOwner, resetFilters, resetSort,
} = useSharedView();

const notificationsEnabled = computed(() => isNotificationsAndHandlesEnabled());
const items = ref<IncomingShareItem[]>([]);
const pendingItems = ref<IncomingShareItem[]>([]);
const justAddedKeys = ref(new Set<string>());
const loading = ref(false);
const loadError = ref(false);
const truncated = ref(false);
const tooltipRef = ref<InstanceType<typeof SharedHoverTooltip> | null>(null);

let unsubMutated: (() => void) | null = null;

async function load() {
  if (!isSharedMountsEnabled()) return;
  loading.value = true;
  loadError.value = false;
  try {
    const result = await sharedMountsApi.incoming();
    items.value = result.items;
    pendingItems.value = Array.isArray(result.pendingItems) ? result.pendingItems : [];
    truncated.value = Boolean(result.truncated);
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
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
const typeCounts = computed(() => {
  const counts: Partial<Record<SpaceFeedType, number>> = {};
  for (const item of items.value) counts[feedTypeOf(item)] = (counts[feedTypeOf(item)] ?? 0) + 1;
  return counts;
});

// The single filter button lives in the search bar: this feed hands it its own facets.
const FACET_TYPE_ORDER: SpaceFeedType[] = ['canva', 'document', 'book', 'image', 'video', 'audio', 'other'];
const FACET_ROLE_ORDER: Array<IncomingShareItem['role']> = ['editor', 'contributor', 'viewer'];
const facetGroups = computed<SearchCustomFacetGroup[]>(() => {
  const noSpaceCount = items.value.filter((item) => item.albums.length === 0).length;
  const spaceCounts = new Map<string, number>();
  for (const item of items.value) for (const album of item.albums) spaceCounts.set(album.id, (spaceCounts.get(album.id) ?? 0) + 1);
  const ownerCounts = new Map<string, number>();
  for (const item of items.value) if (item.owner.id) ownerCounts.set(item.owner.id, (ownerCounts.get(item.owner.id) ?? 0) + 1);
  const roleCounts = new Map<string, number>();
  for (const item of items.value) roleCounts.set(item.role, (roleCounts.get(item.role) ?? 0) + 1);
  const selected = state.filters;
  return [
    {
      key: 'spaces',
      label: t('spaces'),
      options: [
        ...(noSpaceCount ? [{ key: SHARED_NO_ALBUM, label: t('sharedAlbumNone'), count: noSpaceCount, active: selected.albums.includes(SHARED_NO_ALBUM) }] : []),
        ...albumOptions.value.map((space) => ({ key: space.id, label: space.name, count: spaceCounts.get(space.id) ?? 0, active: selected.albums.includes(space.id) })),
      ],
    },
    {
      key: 'owners',
      label: t('sharedSortOwner'),
      options: ownerPeople.value.map((person) => ({ key: person.id, label: person.name ?? t('untitled'), count: ownerCounts.get(person.id) ?? 0, active: selected.owners.includes(person.id) })),
    },
    {
      key: 'roles',
      label: t('sharedSortRole'),
      options: FACET_ROLE_ORDER.filter((role) => roleCounts.has(role)).map((role) => ({ key: role, label: labels.value.roles[role], count: roleCounts.get(role), active: selected.roles.includes(role) })),
    },
    {
      key: 'types',
      label: t('sharedSortType'),
      options: FACET_TYPE_ORDER.filter((type) => typeCounts.value[type]).map((type) => ({ key: type, label: labels.value.types[type], count: typeCounts.value[type], active: selected.types.includes(type) })),
    },
  ];
});

function toggleFacet(groupKey: string, optionKey: string) {
  if (groupKey === 'spaces') toggleAlbum(optionKey);
  else if (groupKey === 'owners') toggleOwner(optionKey);
  else if (groupKey === 'roles') toggleRole(optionKey as IncomingShareItem['role']);
  else if (groupKey === 'types') toggleType(optionKey as SpaceFeedType);
}

watch(
  facetGroups,
  (groups) => emit('facets', { groups, toggle: toggleFacet, reset: resetFilters }),
  { immediate: true },
);

const sortKeys = computed(() => [
  { key: 'album', label: t('sharedSortAlbum'), icon: FolderOpen, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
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

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru' : 'en', { day: 'numeric', month: 'short' }));
function dateLabel(item: IncomingShareItem): string {
  const parsed = new Date(item.updatedAt ?? item.addedAt);
  return Number.isNaN(parsed.getTime()) ? '' : dateFormat.value.format(parsed);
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
const onAlbumClick = (idOrName: string) => quickFilterAlbum(idOrName);

defineExpose({ load });
</script>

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
.shared-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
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
.shared-group-head { margin-bottom: 8px; }
.shared-card { display: flex; flex-direction: column; gap: 6px; cursor: pointer; }
.shared-card.is-unavailable { cursor: default; opacity: 0.62; }
.shared-card.is-just-added {
  border-color: var(--ui-glass-accent-border);
  animation: shared-card-in 240ms cubic-bezier(0.23, 1, 0.32, 1) both;
}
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
.shared-owner-wrap {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
  font-size: 11.5px;
  color: var(--ui-text-muted);
}
.shared-owner-prefix { flex: none; }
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
.shared-badge.is-danger { color: var(--ui-danger, #c0392b); border-color: color-mix(in srgb, var(--ui-danger, #c0392b) 45%, transparent); }
.shared-remove {
  align-self: flex-start;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  border-radius: 8px;
  background: transparent;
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
  .shared-badge.is-album { min-height: 28px; display: inline-flex; align-items: center; }
  .shared-remove { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .shared-card.is-just-added { animation: none; }
}
</style>
