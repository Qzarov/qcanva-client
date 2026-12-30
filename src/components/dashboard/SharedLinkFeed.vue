<!-- What lies behind a public link to a folder, a bundle or a Yandex Disk folder: a section of the
     explorer like the others, with the same tiles, table, sorting and buttons in the top bar.
     Everything is read through the link, so a guest sees the same page. -->
<template>
  <section ref="rootEl" class="dash-section link-feed" data-shared-link-feed data-feed-view data-testid="shared-files-view" @click="sel.onBackgroundClick">
    <div class="link-info" data-link-info>
      <span class="link-info-cover" aria-hidden="true">
        <img v-if="cover" :src="cover" alt="" decoding="async" @error="brokenCover = cover" />
        <component :is="share.targetType === 'space' ? SpaceIcon : share.targetType === 'yandex_ref' ? Cloud : Folder" v-else :size="16" />
      </span>
      <div class="link-info-main">
        <strong class="link-info-name" :title="share.title">{{ share.title }}</strong>
        <div class="link-info-facts">
          <span v-if="share.owner?.name && !share.viewerState?.isOwner" class="is-owner" data-link-owner>{{ t('linkFeedFrom').replace('{name}', share.owner.name) }}</span>
          <span>{{ objectsCount(flat ? link.feed.value.length : link.tree.value.length, t, locale) }}</span>
          <span v-if="!share.viewerState?.isOwner" data-testid="shared-role">{{ t(roleLabel) }}</span>
          <span class="link-info-open"><Globe2 :size="13" aria-hidden="true" />{{ t('linkFeedByLink') }}</span>
        </div>
      </div>
    </div>

    <!-- On a phone the main button is a line of its own; the top bar keeps the round ones. -->
    <div v-if="phone && (canAsk || ownPath || showSave)" class="link-phone-actions">
      <router-link v-if="ownPath" :to="ownPath" class="link-btn is-primary" data-link-own><FolderOpen :size="16" aria-hidden="true" />{{ t('linkFeedOwn') }}</router-link>
      <button v-if="canAsk" type="button" class="link-btn is-primary" :disabled="asked" data-link-ask @click="askOpen = true">
        <component :is="asked ? Check : KeyRound" :size="16" aria-hidden="true" />{{ t(asked ? 'linkFeedAsked' : 'linkFeedAsk') }}
      </button>
      <SaveSharedControl v-if="showSave" :target="saveTarget" :copy-item="copyItem" :viewer-state="share.viewerState ?? null" variant="share" class="link-save" />
    </div>

    <Teleport v-if="actionsTo" :to="actionsTo">
      <router-link v-if="!phone && ownPath" :to="ownPath" class="link-btn is-primary" :title="t('linkFeedOwnHint')" data-link-own><FolderOpen :size="16" aria-hidden="true" />{{ t('linkFeedOwn') }}</router-link>
      <button
        v-if="!phone && canAsk"
        type="button"
        class="link-btn is-primary"
        :disabled="asked"
        :title="t(asked ? 'linkFeedAskedHint' : 'linkFeedAskHint')"
        data-link-ask
        @click="askOpen = true"
      >
        <component :is="asked ? Check : KeyRound" :size="16" aria-hidden="true" />{{ t(asked ? 'linkFeedAsked' : 'linkFeedAsk') }}
      </button>
      <SaveSharedControl v-if="!phone && showSave" :target="saveTarget" :copy-item="copyItem" :viewer-state="share.viewerState ?? null" variant="share" class="link-save" />
      <a
        v-if="downloadUrl"
        :href="downloadUrl"
        download
        :class="phone ? 'icon-btn' : 'link-btn'"
        :aria-label="t('sharedPageDownload')"
        :title="t('sharedPageDownload')"
        data-testid="shared-download-btn"
      >
        <Download :size="phone ? 19 : 16" aria-hidden="true" /><span v-if="!phone">{{ t('sharedPageDownload') }}</span>
      </a>
      <router-link
        v-if="guest"
        :to="{ path: '/login', query: { next: `/s/${share.token}` } }"
        :class="phone ? 'icon-btn' : 'link-btn'"
        :aria-label="t('login')"
        :title="t('login')"
        data-link-sign-in
      >
        <LogIn :size="phone ? 19 : 16" aria-hidden="true" /><span v-if="!phone">{{ t('login') }}</span>
      </router-link>
    </Teleport>

    <FeedCurtain :root="rootEl" :groups="treeGroups" :row="showSortBar" :class="{ 'is-table': !showSortBar }">
      <PrioritySortBar
        v-if="showSortBar"
        :keys="sortKeys"
        :sort="sort"
        :dirs="resolvedDirs"
        :default-label="t('sharedSortDefault')"
        :pill-prefix="t('photosSortPill')"
        force-visible
        @update:sort="sort = $event"
        @toggle-dir="toggleDir"
        @reset="resetSort"
      />
    </FeedCurtain>

    <div ref="treeRoot">
      <component
        :is="viewMode === 'table' ? FeedTreeView : FeedTreeTiles"
        :nodes="nodes"
        :selected-keys="sel.selection.value"
        :preview-of="previewOf"
        :empty-text="t(link.walking.value ? 'loading' : narrowed ? 'noFilterMatches' : 'sharedPageEmptyFolder')"
        v-bind="viewMode === 'table' ? { dateBucketOf } : { compare, grouper, tileOf, rootLabel: share.title }"
        @open="openNode"
        @update:selected-keys="sel.set"
        @node-contextmenu="onNodeMenu"
        @groups="treeGroups = $event"
      />
      <FeedScrubber v-if="treeGroups.length > 1" :groups="scrubberGroups" :root="treeRoot" />
      <p v-if="flat && link.failed.value && !link.walking.value" class="link-note" role="status">
        {{ t('linkFeedPartial') }} <button type="button" class="link-retry" data-link-retry @click="link.walk()">{{ t('feedTreeRetry') }}</button>
      </p>
      <p v-if="flat && link.truncated.value" class="link-note" role="status">{{ t('linkFeedTruncated') }}</p>
    </div>

    <ExplorerContextMenu
      :open="sel.menu.open"
      :x="sel.menu.x"
      :y="sel.menu.y"
      :items="menuItems"
      :can-open="true"
      :can-open-new-tab="false"
      :can-share="false"
      :can-album="false"
      :can-favorite="false"
      :can-move="false"
      :can-rename="false"
      :can-download="downloadable(menuNodes).length > 0"
      :can-delete="false"
      @close="sel.menu.open = false"
      @open="sel.menu.target && openNode(sel.menu.target)"
      @download="download(menuNodes)"
    />
    <FloatingMultiselectBar
      :count="sel.selection.value.length"
      :min-count="isCoarse ? 1 : 2"
      :compact="isCoarse"
      :contained="false"
      :android-tabbar-offset="phone && !guest"
      :pulse-token="sel.pulseToken.value"
      :can-move="false"
      :can-share="false"
      :can-favorite="false"
      :can-album="false"
      :can-delete="false"
      :can-download="downloadable(selectedNodes).length > 0"
      surface-test-id="link-multiselect-bar"
      @download="download(selectedNodes)"
      @clear="sel.clear"
      @close="sel.clear"
    />

    <DashboardMediaViewer v-if="viewer" :items="viewer.items" :start="viewer.start" @close="viewer = null" />
    <AccessRequestDialog
      v-if="askOpen"
      resource-type="folder"
      :resource-id="share.targetId"
      :title="share.title"
      fixed-role="edit"
      @sent="asked = true"
      @close="askOpen = false"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import { CalendarDays, CaseSensitive, Check, Cloud, Download, Folder, FolderOpen, Globe2, HardDrive, KeyRound, LogIn, Shapes } from '@lucide/vue';
import { resolveShareAssetUrl, sharesApi, type PublicShareItemDto, type PublicShareUnlockedResponse } from '../../api/shares';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useFeedSelection } from '../../composables/useFeedSelection';
import { useI18n } from '../../composables/useI18n';
import { isLinkDocument, useLinkTree, type LinkNode } from '../../composables/useLinkTree';
import { dateBucket } from '../../composables/useSharedView';
import { resourceTypeLabel } from '../../composables/useExplorerWorkspaceHelpers';
import { useTouchDevice } from '../../composables/useTouchDevice';
import { useMediaQuery } from '../../composables/layoutMedia';
import { isPictureFile, isVideoFile } from '../../dashboard/thumb-kinds';
import { bucketNodes, type FeedTreeNode, type NodeBucket, type NodeGrouper, type NodeGroupSummary } from '../../dashboard/feed-tree';
import { objectsCount } from '../../dashboard/tile-meta';
import { buildResourceRoute } from '../../navigation/resourceUrls';
import { sanitizeInternalRoute } from '../../notifications/handleDisplay';
import { isSharedMountsEnabled } from '../../sharing/sharedMountsFlag';
import { copySelection } from '../../sharing/copyShared';
import type { SaveSharedTarget } from '../../sharing/useSaveShared';
import AccessRequestDialog from '../AccessRequestDialog.vue';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import SaveSharedControl from '../sharing/SaveSharedControl.vue';
import SpaceIcon from '../SpaceIcon.vue';
import DashboardMediaViewer, { type MediaViewerItem } from './DashboardMediaViewer.vue';
import ExplorerContextMenu, { type ExplorerContextMenuItem } from './ExplorerContextMenu.vue';
import type { FeedFacetsBinding } from './feedFacets';
import FeedCurtain from './FeedCurtain.vue';
import FeedScrubber from './FeedScrubber.vue';
import FeedTreeTiles, { type NodeTile } from './FeedTreeTiles.vue';
import FeedTreeView from './FeedTreeView.vue';
import FloatingMultiselectBar from './FloatingMultiselectBar.vue';

const props = defineProps<{
  share: PublicShareUnlockedResponse;
  query: string;
  guest: boolean;
  /** The dashboard's selection; without it the feed keeps its own. */
  selectedKeys?: readonly string[];
  /** The place in the top bar the buttons go to. */
  actionsTo?: HTMLElement | null;
}>();
const emit = defineEmits<{
  /** A file the page itself shows (Markdown, PDF) or hands over for download. */
  preview: [item: PublicShareItemDto, list: PublicShareItemDto[]];
  facets: [binding: FeedFacetsBinding | null];
  'update:selectedKeys': [keys: string[]];
}>();

const { t, locale } = useI18n();
const router = useRouter();
const { isCoarse } = useTouchDevice();
const phone = useMediaQuery('(max-width: 640px)');
const { viewMode, spacesLayout } = useExplorerLayoutPrefs();

const rootEl = ref<HTMLElement | null>(null);
const treeRoot = ref<HTMLElement | null>(null);
const treeGroups = ref<NodeGroupSummary[]>([]);
const scrubberGroups = computed(() => treeGroups.value.map((group) => ({ key: group.key, label: group.title, count: group.count })));

const link = useLinkTree(toRef(props, 'share'));

// ---- what is on screen ---------------------------------------------------------------------

const types = ref<string[]>([]);
const typeOf = (node: FeedTreeNode) => resourceTypeLabel(node.kind, t, node.templateType);
const words = computed(() => props.query.trim().toLowerCase());
const narrowed = computed(() => Boolean(words.value) || types.value.length > 0);
/** «Лента», and any search: every file at once, wherever it lies. */
const flat = computed(() => spacesLayout.value === 'feed' || narrowed.value);
const nodes = computed<LinkNode[]>(() => {
  if (!flat.value) return link.tree.value;
  return link.feed.value.filter((node) => (
    (!words.value || node.name.toLowerCase().includes(words.value))
    && (!types.value.length || types.value.includes(typeOf(node)))
  ));
});
// One request a folder: Yandex Disk is asked only when its files are needed at once.
watch([flat, () => props.share.token], () => {
  if (flat.value || props.share.targetType !== 'yandex_ref') void link.walk();
}, { immediate: true });

watch([() => link.feed.value, words, types, () => nodes.value.length], () => {
  const counts = new Map<string, number>();
  for (const node of link.feed.value) if (!words.value || node.name.toLowerCase().includes(words.value)) counts.set(typeOf(node), (counts.get(typeOf(node)) ?? 0) + 1);
  emit('facets', {
    groups: counts.size
      ? [{ key: 'types', label: t('sharedSortType'), options: [...counts].map(([key, count]) => ({ key, label: key, count, active: types.value.includes(key) })) }]
      : [],
    toggle: (_group, key) => { types.value = types.value.includes(key) ? types.value.filter((one) => one !== key) : [...types.value, key]; },
    reset: () => { types.value = []; },
    results: nodes.value.length,
  });
}, { immediate: true });

// ---- sorting ---------------------------------------------------------------------------------

type SortKey = 'date' | 'name' | 'type' | 'size';
type Dir = 'asc' | 'desc';
const FIRST_DIR: Record<SortKey, Dir> = { date: 'desc', name: 'asc', type: 'asc', size: 'desc' };
const sort = ref<string[]>(['date']);
const dirs = ref<Partial<Record<SortKey, Dir>>>({});
const resolvedDirs = computed<Record<string, Dir>>(() => ({ ...FIRST_DIR, ...dirs.value }));
const toggleDir = (key: string) => { dirs.value = { ...dirs.value, [key]: resolvedDirs.value[key] === 'asc' ? 'desc' : 'asc' }; };
const resetSort = () => { sort.value = ['date']; dirs.value = {}; };
/** The table sorts by its own headings. */
const showSortBar = computed(() => viewMode.value !== 'table');
const sortKeys = computed(() => [
  { key: 'date', label: t('sharedSortDate'), icon: CalendarDays, ascHint: t('sharedHintDateAsc'), descHint: t('sharedHintDateDesc') },
  { key: 'name', label: t('linkFeedSortName'), icon: CaseSensitive, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'type', label: t('sharedSortType'), icon: Shapes, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA') },
  { key: 'size', label: t('sharedSortSize'), icon: HardDrive, ascHint: t('linkFeedSmallFirst'), descHint: t('linkFeedBigFirst') },
]);

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const time = (node: FeedTreeNode) => Date.parse(node.updatedAt ?? '') || 0;
const BY: Record<SortKey, (a: FeedTreeNode, b: FeedTreeNode) => number> = {
  date: (a, b) => time(a) - time(b),
  name: (a, b) => collator.compare(a.name, b.name),
  type: (a, b) => collator.compare(typeOf(a), typeOf(b)),
  size: (a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0),
};
const compare = computed(() => {
  const order = sort.value as SortKey[];
  const now = resolvedDirs.value;
  return (a: FeedTreeNode, b: FeedTreeNode) => {
    for (const key of order) {
      const diff = BY[key](a, b) * (now[key] === 'asc' ? 1 : -1);
      if (diff) return diff;
    }
    return collator.compare(a.name, b.name);
  };
});

const DATE_TITLES = { week: 'sharedDateWeek', month: 'sharedDateMonth', earlier: 'sharedDateEarlier' } as const;
function dateBucketOf(node: FeedTreeNode): NodeBucket {
  const { key } = dateBucket({ updatedAt: node.updatedAt ?? '', addedAt: node.updatedAt ?? '' } as never);
  return { key, title: t(DATE_TITLES[key]) };
}
const grouper = computed<NodeGrouper>(() => {
  const by = sort.value[0];
  if (by !== 'date' && by !== 'type') return () => null;
  return (level) => bucketNodes(level, (node) => {
    if (node.isBranch) return { key: 'folders', title: t('driveFolders') };
    return by === 'date' ? dateBucketOf(node) : { key: typeOf(node), title: typeOf(node) };
  });
});

const previewOf = (node: FeedTreeNode) => node.previewUrl ?? null;
// The hub's own folder covers need an account with access: these come from the link.
const tileOf = (node: FeedTreeNode): NodeTile => ({ folderId: null, thumbId: null, coverUrls: (node as LinkNode).raw.coverUrls, attrs: { 'data-testid': 'shared-item' } });

const brokenCover = ref<string | null>(null);
const cover = computed(() => {
  const first = link.feed.value.find((node) => node.previewUrl)?.previewUrl ?? null;
  return first === brokenCover.value ? null : first;
});

// ---- opening, downloading ----------------------------------------------------------------------

const known = computed(() => new Map([...link.tree.value, ...link.feed.value].map((node) => [node.selectKey!, node])));
const sel = useFeedSelection<LinkNode>({ selectedKeys: () => props.selectedKeys, onChange: (keys) => emit('update:selectedKeys', keys), order: () => nodes.value.map((node) => node.selectKey!) });
const selectedNodes = computed(() => sel.selection.value.flatMap((key) => known.value.get(key) ?? []));
const copyItem = computed(() => {
  if (props.guest) return;
  if (!sel.selection.value.length && props.share.targetType === 'yandex_ref') return { name: props.share.title };
  const selected = selectedNodes.value[0];
  if (sel.selection.value.length === 1 && selected) return copySelection(props.share.targetType, selected.raw.link);
});
const menuNodes = computed(() => {
  const target = sel.menu.target;
  if (!target) return [];
  return selectedNodes.value.length > 1 && sel.selected.value.has(target.selectKey!) ? selectedNodes.value : [target];
});
const menuItems = computed<ExplorerContextMenuItem[]>(() => menuNodes.value.map((node) => ({ key: node.key, name: node.name, kind: node.kind }) as ExplorerContextMenuItem));

const mediaKind = (item: PublicShareItemDto): 'image' | 'video' | null => {
  const kind = item.mediaKind ?? item.mediaType;
  if (kind === 'image' || kind === 'video') return kind;
  const file = { name: item.name, mime: item.mime };
  return isPictureFile(file) ? 'image' : isVideoFile(file) ? 'video' : null;
};
const fileUrl = (item: PublicShareItemDto): string => {
  if (item.downloadUrl) return resolveShareAssetUrl(item.downloadUrl);
  if (item.id && item.origin !== 'yandex') return sharesApi.downloadUrl(props.share.token, { fileId: item.id });
  return sharesApi.downloadUrl(props.share.token, { subPath: item.subPath ?? item.path ?? undefined });
};
const downloadUrl = computed(() => (props.share.downloadUrl ? resolveShareAssetUrl(props.share.downloadUrl) : ''));

function save(url: string, name: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}
const downloadable = (list: readonly LinkNode[]) => list.filter((node) => !node.isBranch && !isLinkDocument(node.raw.link));
const download = (list: readonly LinkNode[]) => { for (const node of downloadable(list)) save(fileUrl(node.raw.link), node.name); };

const viewer = ref<{ items: MediaViewerItem[]; start: number } | null>(null);
function openNode(raw: FeedTreeNode): void {
  const node = raw as LinkNode;
  const item = node.raw.link;
  if (isLinkDocument(item)) {
    const route = (item.id ? buildResourceRoute(item.resourceType || item.kind!, item.id, { st: props.share.token }) : null)
      ?? sanitizeInternalRoute(item.openPath);
    if (route) void router.push(route);
    return;
  }
  // The arrows go in the order on screen: over the whole feed, or over the folder the file lies in.
  const level = flat.value ? nodes.value : link.siblingsOf(node);
  const media = Boolean(mediaKind(item));
  const items = level
    .filter((one) => !one.isBranch && !isLinkDocument(one.raw.link) && Boolean(mediaKind(one.raw.link)) === media)
    .sort(compare.value);
  if (!media) return emit('preview', item, items.map((one) => one.raw.link));
  viewer.value = {
    start: Math.max(0, items.findIndex((one) => one.key === node.key)),
    items: items.map((one): MediaViewerItem => {
      const file = one.raw.link;
      const full = resolveShareAssetUrl(file.streamUrl || file.downloadUrl || file.previewUrl);
      return {
        key: one.key,
        name: file.name,
        kind: mediaKind(file) ?? 'image',
        date: file.takenAt ?? file.updatedAt,
        sizeBytes: file.size,
        canAlbum: false,
        preview: one.previewUrl ?? null,
        loadFull: async () => full || null,
        download: () => save(fileUrl(file), file.name),
      };
    }),
  };
}
function onNodeMenu(node: FeedTreeNode, event: MouseEvent): void {
  sel.openMenu(event, node.selectKey ?? null, node as LinkNode);
}

// ---- access ------------------------------------------------------------------------------------

const state = computed(() => props.share.viewerState);
const showSave = computed(() => isSharedMountsEnabled() && !state.value?.isOwner);
const saveTarget = computed<SaveSharedTarget>(() => ({ kind: 'share-token', token: props.share.token }));
/** By link a folder only shows; those who may add to it do that in the folder itself. */
const ownPath = computed(() => (props.share.targetType === 'folder' && ['owner', 'editor', 'contributor'].includes(state.value?.role ?? '')
  ? `/files/${encodeURIComponent(props.share.targetId)}` : null));
const roleLabel = computed(() => (
  state.value?.role === 'contributor' ? 'sharedRoleContributor'
    : state.value?.role === 'editor' || props.share.role === 'editor' ? 'sharedPageEditBadge' : 'sharedPageReadOnlyBadge'));
/** Only a folder of Q Space can be opened for editing on request. */
const canAsk = computed(() => !props.guest && props.share.targetType === 'folder' && Boolean(state.value)
  && !state.value!.isOwner && state.value!.role !== 'editor');
const askOpen = ref(false);
const asked = ref(false);
watch(() => state.value?.requested, (role) => { asked.value = role === 'edit'; }, { immediate: true });
</script>

<style scoped src="./feed-shell.css"></style>
<style scoped>
.link-info {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  margin-bottom: 12px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
}
.link-info-cover {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  overflow: hidden;
  border-radius: 10px;
  background: var(--ui-glass-card-bg);
  box-shadow: inset 0 0 0 1px var(--ui-glass-border);
  color: var(--ui-text-secondary);
}
.link-info-cover img { width: 100%; height: 100%; object-fit: cover; }
.link-info-main { display: flex; align-items: center; flex: 1 1 0; gap: 16px; min-width: 0; }
.link-info-name {
  flex: 0 1 auto;
  min-width: 4ch;
  max-width: 40%;
  overflow: hidden;
  font-size: 15px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.link-info-facts {
  display: flex;
  align-items: center;
  flex: 1 1 0;
  gap: 14px;
  min-width: 0;
  overflow-x: auto;
  color: var(--ui-text-muted);
  font-size: 12.5px;
  scrollbar-width: none;
  white-space: nowrap;
}
.link-info-facts::-webkit-scrollbar { display: none; }
.link-info-facts > span { flex: none; }
.link-info-facts .is-owner { color: var(--ui-text); font-weight: 600; }
.link-info-open { display: inline-flex; align-items: center; gap: 5px; }
.link-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 36px;
  padding: 0 14px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 160ms ease;
}
.link-btn.is-primary { border-color: var(--ui-glass-accent-border); background: var(--ui-glass-accent-bg); color: var(--ui-glass-accent-text); }
.link-btn:disabled { opacity: 0.75; cursor: default; }
.link-btn:not(:disabled):active { transform: scale(0.97); }
.link-btn:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
@media (hover: hover) and (pointer: fine) {
  .link-btn:not(:disabled, .is-primary):hover { background: var(--ui-glass-btn-hover); }
}
.link-phone-actions { display: grid; grid-auto-columns: 1fr; grid-auto-flow: column; gap: 8px; margin-bottom: 12px; }
.link-phone-actions .link-btn { height: 44px; border-radius: 12px; }
.link-phone-actions .link-save, .link-phone-actions .link-save :deep(.ssc-trigger) { width: 100%; min-width: 0; }
/* The line has room for the whole name of the button. */
.link-phone-actions .link-save :deep(.ssc-label-full) { display: inline; overflow: hidden; text-overflow: ellipsis; }
.link-phone-actions .link-save :deep(.ssc-label-short) { display: none; }
@media (min-width: 641px) { .link-save :deep(.ssc-trigger) { height: 36px; border-radius: 999px; font-size: 13px; } }
/* The name of the folder is right above: the path is worth a line only inside a subfolder. */
.link-feed :deep([data-tiles-crumbs]:not(:has(button))) { display: none; }
.link-retry { border: 0; background: transparent; color: var(--ui-glass-accent-text); font: inherit; font-weight: 600; cursor: pointer; text-decoration: underline; }
.link-note { margin: 16px 0 0; color: var(--ui-text-muted); font-size: 13px; text-align: center; }
@media (max-width: 640px) {
  .link-info { align-items: flex-start; padding-inline: 4px; }
  .link-info-main { flex-direction: column; align-items: stretch; gap: 3px; }
  .link-info-name { max-width: 100%; }
  .link-info-facts { flex: none; gap: 10px; }
}
</style>
