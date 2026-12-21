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
        <SpaceFilterDialog
          :open="filterOpen"
          :types="state.filters.types"
          :type-counts="typeCounts"
          :added-by="[]"
          :people="[]"
          :owners="state.filters.owners"
          :owner-people="ownerPeople"
          :exts="[]"
          :albums="albumOptions"
          :selected-albums="state.filters.albums"
          hide-added-by
          hide-advanced
          @toggle="filterOpen = !filterOpen"
          @reset="resetFilters"
          @toggle-type="toggleType"
          @toggle-owner="toggleOwner"
          @toggle-album="toggleAlbum"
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

    <div v-if="loading" class="dash-loading" aria-busy="true">{{ t('loading') }}</div>

    <div v-else-if="loadError" class="dash-empty" role="alert" data-shared-error>
      {{ t('sharedLoadFailed') }}
      <button type="button" class="dash-empty-reset" @click="load">{{ t('retry') }}</button>
    </div>

    <div v-else-if="!items.length" class="shared-empty" data-shared-empty>
      <Inbox :size="28" aria-hidden="true" />
      <p>{{ t('sharedEmpty') }}</p>
    </div>

    <div v-else-if="!visible.length" class="dash-empty" data-shared-empty-filter>
      {{ t('noFilterMatches') }}
      <button type="button" class="dash-empty-reset" data-reset-filters @click="resetFilters">{{ t('resetFilters') }}</button>
    </div>

    <ExplorerTableView
      v-else-if="viewMode === 'table'"
      :rows="[]"
      :groups="tableGroups"
      :show-row-menu-button="false"
      @open="openRow"
      @album-click="onAlbumClick"
    />

    <div v-else class="shared-groups">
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
            :class="{ 'is-unavailable': isClosed(item) }"
            :tabindex="isClosed(item) ? undefined : 0"
            :role="isClosed(item) ? undefined : 'link'"
            :aria-disabled="isClosed(item) ? 'true' : undefined"
            :data-shared-item="item.key"
            @click="open(item)"
            @keydown.enter.prevent="open(item)"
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
              <span v-if="showBadge('owner') && item.owner.name" class="shared-badge">{{ t('sharedFromOwner') }} {{ item.owner.name }}</span>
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
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { CalendarDays, FolderOpen, Inbox, KeyRound, Shapes, User, X } from '@lucide/vue';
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
import { isSharedMountsEnabled } from '../../sharing/sharedMountsFlag';
import PhotosGroupHead from '../photos/PhotosGroupHead.vue';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import ResourceIcon from '../ResourceIcon.vue';
import ExplorerTableView, { type ExplorerTableGroup, type ExplorerTableRow } from './ExplorerTableView.vue';
import SpaceFilterDialog from './SpaceFilterDialog.vue';

const router = useRouter();
const { t, locale } = useI18n();
const toast = useToast();
const { spaces, load: loadSpaces } = useSpaces();
const { viewMode } = useExplorerLayoutPrefs();
const {
  state, setSort, toggleDir, toggleBadge, toggleType, toggleAlbum, toggleOwner, quickFilterAlbum, resetFilters, resetSort,
} = useSharedView();

const items = ref<IncomingShareItem[]>([]);
const loading = ref(false);
const loadError = ref(false);
const truncated = ref(false);
const filterOpen = ref(false);

async function load() {
  if (!isSharedMountsEnabled()) return;
  loading.value = true;
  loadError.value = false;
  try {
    const result = await sharedMountsApi.incoming();
    items.value = result.items;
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

const visible = computed(() => filterIncoming(items.value, state));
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
  return chips;
});

const ownerPeople = computed(() => {
  const seen = new Map<string, { id: string; name: string | null }>();
  for (const item of items.value) if (item.owner.id && !seen.has(item.owner.id)) seen.set(item.owner.id, { id: item.owner.id, name: item.owner.name });
  return [...seen.values()];
});
const typeCounts = computed(() => {
  const counts: Partial<Record<SpaceFeedType, number>> = {};
  for (const item of items.value) counts[feedTypeOf(item)] = (counts[feedTypeOf(item)] ?? 0) + 1;
  return counts;
});

const sortKeys = computed(() => [
  { key: 'album', label: t('sharedSortAlbum'), icon: FolderOpen, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'owner', label: t('sharedSortOwner'), icon: User, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'role', label: t('sharedSortRole'), icon: KeyRound, ascHint: t('sharedHintRoleAsc'), descHint: t('sharedHintRoleDesc') },
  { key: 'type', label: t('sharedSortType'), icon: Shapes, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'date', label: t('sharedSortDate'), icon: CalendarDays, ascHint: t('sharedHintDateAsc'), descHint: t('sharedHintDateDesc') },
]);
const badgeOptions = computed(() => sortKeys.value.map(({ key, label, icon }) => ({ key, label, icon })));

const showBadge = (key: string) => state.badges.includes(key as never) && (key === 'album' || !(suppressed.value as string[]).includes(key));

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

function open(item: IncomingShareItem) {
  if (isClosed(item) || !item.openUrl) return;
  // The hub tells where it opens; the client never builds the path itself.
  void router.push(item.openUrl);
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
    sourceLabel: item.owner.name ?? '',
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
.shared-badges { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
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
@media (pointer: coarse) {
  .shared-badge.is-album { min-height: 28px; display: inline-flex; align-items: center; }
  .shared-remove { min-height: 44px; }
}
</style>
