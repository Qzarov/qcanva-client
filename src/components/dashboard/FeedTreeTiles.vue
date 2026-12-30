<template>
  <!-- «Папки» as tiles: one level of the tree at a time. Takes what `FeedTreeView` takes. -->
  <div ref="rootEl" class="feed-tiles" data-feed-tree-tiles @keydown="onKeydown">
    <nav class="tiles-crumbs" :aria-label="t('driveFolders')" data-tiles-crumbs>
      <template v-for="(crumb, index) in crumbs" :key="crumb.key">
        <ChevronRight v-if="index" :size="13" class="tiles-crumb-sep" aria-hidden="true" />
        <span v-if="index === crumbs.length - 1" class="tiles-crumb is-current" aria-current="location" data-tiles-crumb>{{ crumb.name }}</span>
        <button v-else type="button" class="tiles-crumb" data-tiles-crumb @click="goTo(index, $event.detail === 0)">{{ crumb.name }}</button>
      </template>
    </nav>

    <p v-if="status === 'loading'" class="tiles-status" role="status" data-tiles-status="loading">{{ t('feedTreeLoading') }}</p>
    <div v-else-if="status === 'error'" class="tiles-status" role="alert" data-tiles-status="error">
      {{ t('feedTreeError') }}
      <button type="button" class="tiles-retry" data-tree-retry @click="current && load(current)">{{ t('feedTreeRetry') }}</button>
    </div>
    <p v-else-if="!tiles.length" class="tiles-status" data-tiles-status="empty">{{ current ? t('feedTreeEmpty') : emptyText ?? t('feedTreeEmpty') }}</p>
    <div v-else class="tiles-groups" data-tiles-grid>
      <section v-for="group in groups" :key="group.key" class="tiles-group" :data-feed-group="group.title ? group.key : undefined">
        <h3 v-if="group.title" class="tiles-group-head feed-group-head">
          <span class="feed-group-title">{{ group.title }}</span>
          <span class="feed-group-count">{{ group.tiles.length }}</span>
        </h3>
        <div class="dash-grid q-tile-grid">
          <FeedCard
            v-for="tile in group.tiles"
            :key="tile.id"
            v-bind="tile.attrs"
            :class="{ 'is-unavailable': tile.node.disabled }"
            :aria-disabled="tile.node.disabled || undefined"
            :data-tree-node="tile.node.key"
            :select-key="tile.node.selectKey"
            :selected="Boolean(tile.node.selectKey && sel.selected.value.has(tile.node.selectKey))"
            :show-menu="tile.menu && selectedKeys.length < 2"
            :kind="tile.node.kind"
            :title="tile.node.name"
            :template-type="tile.node.templateType"
            :mime="tile.node.mime"
            :parts="tile.parts"
            :preview="tile.preview"
            :cover-urls="tile.covers"
            :thumb-id="tile.thumbId"
            :version="tile.version"
            @click="onClick($event, tile)"
            @dblclick="sel.onDblClick($event, () => open(tile, false))"
            @activate="open(tile, true)"
            @menu="onMenu($event, tile.node)"
            @preview-error="tile.preview && broken.add(tile.preview)"
            @filter-person="emit('filter-person', $event)"
            @keydown.space.self.prevent="toggleSelected(tile.node)"
            @pointerdown="onPointerDown($event, tile.node)"
            @pointermove="sel.longPress.onPointerMove"
            @pointerup="sel.longPress.cancel"
            @pointercancel="sel.longPress.cancel"
          >
            <slot name="tile-extra" :node="tile.node" />
          </FeedCard>
        </div>
      </section>
    </div>
  </div>
</template>

<script lang="ts">
import type { TileMetaPart } from '../../composables/feedItemActions';

/** What a section knows about a node's tile; anything left out is worked out from the node. */
export interface NodeTile {
  parts?: TileMetaPart[];
  coverUrls?: string[];
  /** A Q Space folder whose first pictures make its cover. */
  folderId?: string | null;
  thumbId?: string | null;
  version?: string | null;
  attrs?: Record<string, string>;
  /** `⋯`; by default on everything that can be selected. */
  menu?: boolean;
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowReactive, toRaw, watch } from 'vue';
import { ChevronRight } from '@lucide/vue';
import { arrangeNodes, datePart, type NodeCompare } from '../../composables/feedItemActions';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useFeedSelection } from '../../composables/useFeedSelection';
import type { FeedTreeRaw } from '../../composables/useFeedTree';
import { useFolderCovers } from '../../composables/useFolderCovers';
import { useI18n } from '../../composables/useI18n';
import { useReturnPlace } from '../../composables/useReturnPlace';
import { isTouchInteraction } from '../../composables/useTouchDevice';
import { useViewActivity } from '../../composables/useViewActivity';
import { morphView } from '../../composables/useViewMorph';
import { groupLevel, type FeedTreeNode, type NodeGrouper, type NodeGroupSummary } from '../../dashboard/feed-tree';
import { joinFacts, objectsCount, shortDate } from '../../dashboard/tile-meta';
import FeedCard from './FeedCard.vue';

const props = defineProps<{
  nodes: FeedTreeNode[];
  selectedKeys: readonly string[];
  previewOf?: (node: FeedTreeNode) => string | null;
  emptyText?: string;
  /** Search or filters are on: the matches show flat, each with where it lies. */
  expandMatches?: boolean;
  /** The order of objects inside a folder; folders stay first. */
  compare?: NodeCompare;
  /** The section the breadcrumbs start from. */
  rootLabel?: string;
  tileOf?: (node: FeedTreeNode) => NodeTile;
  /** The groups of the section's feed, applied to the objects of the open level. */
  grouper?: NodeGrouper;
  /** Which section this is: the place to come back to is kept for it alone. */
  placeScope?: string;
}>();
const emit = defineEmits<{
  open: [node: FeedTreeNode];
  'update:selectedKeys': [keys: string[]];
  'node-contextmenu': [node: FeedTreeNode, event: MouseEvent];
  'children-loaded': [nodes: FeedTreeNode[]];
  'filter-person': [id: string];
  groups: [groups: NodeGroupSummary[]];
}>();

const { t, locale } = useI18n();
const rootEl = ref<HTMLElement | null>(null);

type Load = {
  status: 'loading' | 'ready' | 'error';
  seq: number;
  /** Node objects already loaded from: a new one means the list above was reloaded. */
  seen: WeakSet<object>;
  children?: FeedTreeNode[];
};
const loads = shallowReactive(new Map<string, Load>());
let seq = 0;

const place = useReturnPlace(`tiles:${props.placeScope ?? ''}`, rootEl);
/** Keys of the folders walked into, from the root. */
const path = ref<string[]>(place.saved ?? []);
/** Coming back: the lists of the way down are still on their way, so the way is not cut short. */
let returning = path.value.length > 0;
const childrenOf = (node: FeedTreeNode) => node.children ?? loads.get(node.key)?.children;

/** The part of `path` that exists in the lists on hand. */
const trail = computed(() => {
  const found: FeedTreeNode[] = [];
  let list: readonly FeedTreeNode[] | undefined = props.nodes;
  for (const key of path.value) {
    const node: FeedTreeNode | undefined = list?.find((n) => n.key === key);
    if (!node || node.disabled) break;
    found.push(node);
    list = childrenOf(node);
  }
  return found;
});
const current = computed(() => trail.value[trail.value.length - 1] ?? null);

async function load(node: FeedTreeNode): Promise<void> {
  const loader = node.loadChildren;
  if (!loader) return;
  const key = node.key;
  const previous = loads.get(key);
  const seen = previous?.seen ?? new WeakSet<object>();
  seen.add(toRaw(node));
  const mine = (seq += 1);
  loads.set(key, { status: 'loading', seq: mine, seen, children: previous?.children });
  try {
    const children = await loader();
    if (loads.get(key)?.seq !== mine) return;
    loads.set(key, { status: 'ready', seq: mine, seen, children });
    emit('children-loaded', children);
  } catch {
    if (loads.get(key)?.seq !== mine) return;
    // A failed refresh keeps the tiles already on screen.
    loads.set(key, { status: previous?.children ? 'ready' : 'error', seq: mine, seen, children: previous?.children });
  }
}

watch(trail, (folders) => {
  for (const node of folders) {
    if (node.loadChildren && !node.children && !loads.get(node.key)?.seen.has(toRaw(node))) void load(node);
  }
}, { immediate: true });

// An open folder that is gone after a reload: back to the nearest level that still exists.
watch([trail, () => loads.get(current.value?.key ?? '')?.status], () => {
  if (trail.value.length === path.value.length) {
    returning = false;
    return;
  }
  if (returning) return;
  const parent = current.value;
  const state = parent && !parent.children ? loads.get(parent.key)?.status : 'ready';
  if (state === 'ready' || state === 'error') path.value = path.value.slice(0, trail.value.length);
});

const flat = computed(() => Boolean(props.expandMatches) && !path.value.length);
// A search walks out to the root and back: only the walk itself is worth remembering.
watch(path, (open) => { if (!props.expandMatches) place.save(open); });
let pathBeforeSearch: string[] = [];
watch(() => props.expandMatches, (on) => {
  if (on) {
    pathBeforeSearch = path.value;
    path.value = [];
  } else path.value = pathBeforeSearch;
}, { flush: 'sync' });

const status = computed<'ready' | 'loading' | 'error'>(() => {
  const node = current.value;
  if (!node || childrenOf(node) || !node.loadChildren) return 'ready';
  return loads.get(node.key)?.status === 'error' ? 'error' : 'loading';
});

interface Found { node: FeedTreeNode; above: FeedTreeNode[] }

/** The level on screen, or every match with the folders above it while searching. */
const level = computed<Found[]>(() => {
  if (!flat.value) {
    const list = current.value ? childrenOf(current.value) ?? [] : props.nodes;
    return arrangeNodes(list, props.compare).map((node) => ({ node, above: trail.value }));
  }
  const found = new Map<string, Found>();
  const walk = (list: readonly FeedTreeNode[], above: FeedTreeNode[]) => {
    for (const node of list) {
      if (node.isBranch && node.children) walk(node.children, [...above, node]);
      else if (!found.has(node.selectKey ?? node.key)) found.set(node.selectKey ?? node.key, { node, above });
    }
  };
  walk(props.nodes, []);
  const all = [...found.values()];
  const byNode = new Map(all.map((entry) => [entry.node, entry]));
  return arrangeNodes(all.map((entry) => entry.node), props.compare).map((node) => byNode.get(node)!);
});

const broken = shallowReactive(new Set<string>());
const { load: loadCovers, coversOf } = useFolderCovers();

function folderIdOf(node: FeedTreeNode, own: NodeTile): string | null {
  if (own.folderId !== undefined) return own.folderId;
  const raw = node.raw as FeedTreeRaw | null;
  if (node.kind !== 'folder') return null;
  return raw?.folderId ?? (node.selectKey?.startsWith('folder:') ? node.selectKey.slice('folder:'.length) : null);
}

function defaultParts(node: FeedTreeNode): TileMetaPart[] {
  if (node.isBranch && node.count != null) {
    return [{ key: 'count', text: joinFacts(objectsCount(node.count, t, locale.value), shortDate(node.updatedAt, locale.value)) }];
  }
  return datePart(node.updatedAt, locale.value);
}

function tileFor({ node, above }: Found, group: string) {
  const own = props.tileOf?.(node) ?? {};
  const raw = node.raw as FeedTreeRaw | null;
  const item = raw?.item;
  const preview = node.isBranch || node.disabled ? null : props.previewOf?.(node) ?? null;
  const folderId = node.disabled ? null : folderIdOf(node, own);
  const parts = own.parts ?? defaultParts(node);
  return {
    // The path, not the node key: one object may sit under several branches (or groups).
    id: `${group}\n${above.map((n) => n.key).join('\n')}\n${node.key}`,
    node,
    above,
    folderId,
    parts: flat.value && above.length
      ? [{ key: 'where', text: above.map((n) => n.name).join(' / '), attrs: { 'data-tile-path': '' } }, ...parts]
      : parts,
    preview: preview && !broken.has(preview) ? preview : null,
    covers: own.coverUrls?.length ? own.coverUrls : folderId ? coversOf(folderId) : raw?.coverUrls ?? [],
    thumbId: own.thumbId !== undefined ? own.thumbId : item && item.origin === 'qspace' && item.kind !== 'file' ? item.id : null,
    version: own.version ?? node.updatedAt ?? null,
    attrs: own.attrs ?? {},
    menu: own.menu ?? Boolean(node.selectKey),
  };
}

const groups = computed(() => {
  const found = new Map(level.value.map((entry) => [entry.node, entry]));
  return groupLevel(level.value.map((entry) => entry.node), props.grouper)
    .map((group) => ({ key: group.key, title: group.title, tiles: group.nodes.map((node) => tileFor(found.get(node)!, group.key)) }));
});
const tiles = computed(() => groups.value.flatMap((group) => group.tiles));
type Tile = ReturnType<typeof tileFor>;

const summary = computed<NodeGroupSummary[]>(() => (status.value === 'ready'
  ? groups.value.filter((group) => group.title).map((group) => ({ key: group.key, title: group.title, count: group.tiles.length }))
  : []));
watch(() => JSON.stringify(summary.value), () => emit('groups', summary.value), { immediate: true });
onBeforeUnmount(() => emit('groups', []));

watch(() => tiles.value.flatMap((tile) => (tile.folderId ? [tile.folderId] : [])), loadCovers, { immediate: true });

const sel = useFeedSelection({
  selectedKeys: () => props.selectedKeys,
  onChange: (keys) => emit('update:selectedKeys', keys),
  order: () => [...new Set(tiles.value.flatMap((tile) => (tile.node.selectKey ? [tile.node.selectKey] : [])))],
});

const crumbs = computed(() => [
  { key: '', name: props.rootLabel ?? t('driveFolders') },
  ...trail.value.map((node) => ({ key: node.key, name: node.name })),
]);

/** Where the walk is going: a second press during the animation continues from there. */
let heading: string[] | null = null;
let focusPending = false;

/** The first thing to act on in the level just opened, once it is there. */
function focusLevel(): void {
  const root = rootEl.value;
  const target = root?.querySelector<HTMLElement>('[data-tree-node]') ?? root?.querySelector<HTMLElement>('.tiles-retry') ?? root?.querySelector<HTMLElement>('button.tiles-crumb');
  target?.focus();
  focusPending = false;
}
watch(status, (now) => { if (focusPending && now !== 'loading') void nextTick(focusLevel); });

/** Keyboard moves are repeated all day, so they do not animate. */
async function walkTo(next: string[], keyboard: boolean): Promise<void> {
  // Nothing hidden stays selected: bulk actions would reach what is not on screen.
  sel.clear();
  returning = false;
  heading = next;
  await morphView(keyboard ? null : rootEl.value, () => { path.value = next; });
  if (heading !== next) return;
  heading = null;
  if (!keyboard) return;
  focusPending = true;
  if (status.value !== 'loading') focusLevel();
}
const placeNow = () => heading ?? trail.value.map((node) => node.key);
const goTo = (depth: number, keyboard: boolean) => walkTo(placeNow().slice(0, depth), keyboard);
const goUp = (keyboard: boolean) => goTo(Math.max(placeNow().length - 1, 0), keyboard);

function open(tile: Tile, keyboard: boolean): void {
  const { node, above } = tile;
  if (node.disabled) return;
  if (node.isBranch) void walkTo([...above.map((n) => n.key), node.key], keyboard);
  else emit('open', node);
}

function toggleSelected(node: FeedTreeNode): void {
  const key = node.selectKey;
  if (!key) return;
  sel.set(props.selectedKeys.includes(key) ? props.selectedKeys.filter((k) => k !== key) : [...props.selectedKeys, key]);
}

function onClick(event: MouseEvent, tile: Tile): void {
  const key = tile.node.selectKey;
  if (key) sel.onClick(event, key, () => open(tile, false));
  // A heap such as «Вне Space» cannot be selected; a tap still walks into it.
  else if (isTouchInteraction(event) && !props.selectedKeys.length) open(tile, false);
}

function onMenu(event: MouseEvent, node: FeedTreeNode): void {
  // A long press on touch already selected the tile; the system menu must not follow it.
  if (sel.longPress.ownsContextMenu(event)) return;
  if (node.selectKey && !props.selectedKeys.includes(node.selectKey)) sel.set([node.selectKey]);
  emit('node-contextmenu', node, event);
}

function onPointerDown(event: PointerEvent, node: FeedTreeNode): void {
  if (node.selectKey) sel.longPress.onPointerDown(event, node.selectKey);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Backspace' || !trail.value.length) return;
  if ((event.target as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"]')) return;
  event.preventDefault();
  void goUp(true);
}

// Android's Back walks up while a folder is open; the handler leaves at the root.
const { active } = useViewActivity();
let unregisterBack: (() => void) | null = null;
function releaseBack(): void {
  unregisterBack?.();
  unregisterBack = null;
}
watch(() => active.value && trail.value.length > 0, (inside) => {
  if (!inside) releaseBack();
  else unregisterBack ??= registerBackHandler(() => {
    if (!trail.value.length) return false;
    if (props.selectedKeys.length) sel.clear();
    else void goUp(false);
    return true;
  });
});
onBeforeUnmount(releaseBack);
</script>

<style scoped>
.feed-tiles { min-width: 0; }
.tiles-crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-height: 30px;
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--ui-text-muted);
}
.tiles-crumb {
  max-width: 240px;
  overflow: hidden;
  padding: 3px 7px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
button.tiles-crumb { cursor: pointer; }
.tiles-crumb.is-current { color: var(--ui-text); font-weight: 600; }
.tiles-crumb-sep { flex: none; opacity: 0.55; }
.tiles-groups { display: grid; grid-template-columns: minmax(0, 1fr); gap: 18px; }
.tiles-group-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  margin: 0 0 8px;
  padding: 0 10px;
}
.feed-group-title { min-width: 0; overflow: hidden; color: var(--ui-text); font-size: 16px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.feed-group-count { flex: none; color: var(--ui-text-muted); font-size: 12.5px; font-weight: 400; font-variant-numeric: tabular-nums; }
.tiles-status {
  margin: 0;
  padding: 32px 12px;
  text-align: center;
  color: var(--ui-text-muted);
}
.tiles-retry {
  height: 30px;
  margin-left: 8px;
  padding: 0 12px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 8px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.feed-tiles :deep(.q-tile.is-unavailable) { cursor: default; opacity: 0.62; }
@media (hover: hover) and (pointer: fine) {
  button.tiles-crumb:hover { background: var(--ui-glass-btn-hover); color: var(--ui-text); }
}
@media (pointer: coarse) {
  .tiles-crumb { min-height: 44px; line-height: 38px; }
  .tiles-retry { height: 44px; }
}
</style>
