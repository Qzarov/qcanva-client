<template>
  <!-- «Папки» as a table: the look and the sorting of `ExplorerTableView`, with branches that open in place. -->
  <div ref="viewEl" class="feed-tree" data-feed-tree :style="{ '--tree-cols': gridColumns, '--tree-min-w': `${312 + columns.length * 92}px` }">
    <p v-if="!nodes.length" class="tree-empty">{{ emptyText ?? t('feedTreeEmpty') }}</p>
    <template v-else>
      <div class="tree-head">
        <button
          v-for="column in head"
          :key="column.key"
          type="button"
          class="tree-sort"
          :class="{ 'is-active': activeSort.key === column.key, 'col-hide-sm': column.key !== 'name' && column.key !== 'size' }"
          :data-sort-col="column.key"
          :data-sort-active="activeSort.key === column.key ? activeSort.dir : undefined"
          :aria-label="`${column.label}: ${t('photosSortPill')}`"
          @click="toggleSort(column.key)"
        >
          <span>{{ column.label }}</span>
          <ChevronDown v-if="activeSort.key === column.key" class="tree-arrow" :class="{ 'is-asc': activeSort.dir === 'asc' }" :size="13" aria-hidden="true" />
        </button>
      </div>
      <div
        ref="list"
        class="tree-list"
        :class="{ 'is-keyboard': keyboard }"
        role="tree"
        aria-multiselectable="true"
        :aria-label="t('feedTreeLabel')"
        @keydown="onKeydown"
        @pointerdown="keyboard = false"
      >
        <div v-for="chunk in chunks" :key="chunk.id" class="tree-chunk" role="none" :data-feed-group="chunk.key || undefined">
        <template v-for="row in chunk.rows" :key="row.id">
          <div
            v-if="row.type === 'group'"
            class="tree-group-head feed-group-head"
            role="none"
            data-tree-group
            :style="{ '--tree-depth': row.level - 1 }"
          >
            <span class="feed-group-title">{{ row.title }}</span>
            <span class="feed-group-count">{{ row.count }}</span>
          </div>
          <div
            v-else-if="row.type === 'node'"
            class="tree-row"
            :class="{ 'is-selected': isSelected(row.node), 'is-disabled': row.node.disabled, 'is-reveal': isRevealed(row) }"
            role="treeitem"
            :tabindex="row.id === tabbableId ? 0 : -1"
            :aria-level="row.level"
            :aria-posinset="row.pos"
            :aria-setsize="row.size"
            :aria-expanded="row.node.isBranch ? row.open : undefined"
            :aria-selected="row.node.selectKey ? isSelected(row.node) : undefined"
            :aria-disabled="row.node.disabled || undefined"
            :data-row-id="row.id"
            :data-select-key="row.node.selectKey"
            :data-tree-node="row.node.key"
            :data-selected="isSelected(row.node) || undefined"
            :data-tree-branch="row.node.isBranch || undefined"
            @focus="focusedId = row.id"
            @click="onClick($event, row)"
            @dblclick="onDblclick($event, row)"
            @contextmenu="onContextmenu($event, row)"
            @pointerdown="longPress.onPointerDown($event, row)"
            @pointermove="longPress.onPointerMove"
            @pointerup="longPress.cancel"
            @pointercancel="longPress.cancel"
          >
            <span class="tree-name">
              <span v-for="guide in row.level - 1" :key="guide" class="tree-guide" aria-hidden="true"></span>
              <button
                v-if="row.node.isBranch && !row.node.disabled"
                type="button"
                class="tree-chevron"
                :class="{ 'is-open': row.open }"
                tabindex="-1"
                aria-hidden="true"
                @click.stop="toggle(row.node, true)"
                @dblclick.stop
                @pointerdown.stop="keyboard = false"
              >
                <ChevronRight :size="14" />
              </button>
              <span v-else class="tree-chevron" aria-hidden="true"></span>
              <span class="tree-icon" aria-hidden="true">
                <img
                  v-if="thumbOf(row.node)"
                  class="tree-thumb"
                  :src="thumbOf(row.node)!"
                  alt=""
                  loading="lazy"
                  draggable="false"
                  @error="broken.add(thumbOf(row.node)!)"
                />
                <component :is="row.open ? FolderOpen : Folder" v-else-if="row.node.kind === 'folder'" class="tree-folder" :size="16" />
                <SpaceIcon v-else-if="row.node.kind === 'space'" class="tree-folder" :size="16" />
                <ResourceIcon v-else-if="row.node.kind === 'file' && isMarkdownFile({ name: row.node.name, mime: row.node.mime })" kind="text-document" :size="16" />
                <FileTypeIcon v-else-if="row.node.kind === 'file'" :name="row.node.name" :size="16" />
                <ResourceIcon v-else :kind="row.node.kind" :template-type="row.node.templateType" :size="16" />
              </span>
              <span class="tree-label" :title="row.node.name">{{ row.node.name }}</span>
              <span v-if="row.node.count != null" class="tree-meta">{{ row.node.count }}</span>
            </span>
            <span
              v-for="column in head.slice(1)"
              :key="column.key"
              class="tree-cell"
              :class="{ 'col-hide-sm': column.key !== 'size' }"
              :data-col="column.key"
              :title="cellText(row.node, column.key)"
            >{{ cellText(row.node, column.key) || '—' }}</span>
            <button
              v-if="row.node.selectKey && selectedKeys.length < 2"
              type="button"
              class="tree-more"
              tabindex="-1"
              :title="t('groupActions')"
              :aria-label="t('groupActions')"
              data-tree-row-menu
              @pointerdown.stop
              @click.stop="onContextmenu($event, row)"
              @dblclick.stop
            >
              <MoreHorizontal :size="15" aria-hidden="true" />
            </button>
          </div>
          <div
            v-else
            class="tree-row tree-status"
            :class="{ 'is-reveal': isRevealed(row) }"
            role="none"
            :data-tree-status="row.type"
          >
            <span class="tree-name">
              <span v-for="guide in row.level - 1" :key="guide" class="tree-guide" aria-hidden="true"></span>
              <span class="tree-chevron" aria-hidden="true"></span>
              <template v-if="row.type === 'loading'">
                <span class="tree-spinner" aria-hidden="true"></span>
                <span role="status">{{ t('feedTreeLoading') }}</span>
              </template>
              <template v-else-if="row.type === 'error'">
                <span class="tree-error" role="alert">{{ t('feedTreeError') }}</span>
                <button type="button" class="tree-retry" data-tree-retry @click.stop="load(row.node)">{{ t('feedTreeRetry') }}</button>
              </template>
              <span v-else>{{ t('feedTreeEmpty') }}</span>
            </span>
          </div>
        </template>
        </div>
      </div>
    </template>
  </div>
</template>

<script lang="ts">
export interface TreeColumn { key: string; label: string }

type TreeSort = { key: string; dir: 'asc' | 'desc' };
const SORT_KEY = 'qspace:treeTableSort';
function storedSort(): TreeSort {
  try {
    const value = JSON.parse(localStorage.getItem(SORT_KEY) ?? 'null') as TreeSort | null;
    if (value && typeof value.key === 'string' && (value.dir === 'asc' || value.dir === 'desc')) return value;
  } catch { /* storage closed or an old value */ }
  return { key: 'name', dir: 'asc' };
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowReactive, toRaw, watch } from 'vue';
import { ChevronDown, ChevronRight, Folder, FolderOpen, MoreHorizontal } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import ResourceIcon from '../ResourceIcon.vue';
import FileTypeIcon from './FileTypeIcon.vue';
import { formatFileSize, getFileExtension } from '../../api/drive';
import { arrangeNodes } from '../../composables/feedItemActions';
import { resourceTypeLabel } from '../../composables/useExplorerWorkspaceHelpers';
import { formatFileDateTime } from '../../dashboard/file-info';
import { isMarkdownFile } from '../../dashboard/thumb-kinds';
import { bucketNodes, groupLevel, type FeedTreeNode, type NodeBucket, type NodeGroup, type NodeGroupSummary } from '../../dashboard/feed-tree';
import { bucketOf, spaceFeedLabels, type SpaceFeedContext, type SpaceFeedSortKey } from '../../composables/useSpaceFeedView';
import type { SpaceFeedItem } from '../../api/spaces';
import { useI18n } from '../../composables/useI18n';
import { useReturnPlace } from '../../composables/useReturnPlace';
import { isTouchInteraction, useTileLongPress } from '../../composables/useTouchDevice';

const props = withDefaults(defineProps<{
  nodes: FeedTreeNode[];
  selectedKeys: readonly string[];
  previewOf?: (node: FeedTreeNode) => string | null;
  emptyText?: string;
  /** Search or filters are on: open the branches that carry their matches, close them again after. */
  expandMatches?: boolean;
  /** The section's own columns after name, date, type and size; their text comes from `cellOf`. */
  columns?: readonly TreeColumn[];
  cellOf?: (node: FeedTreeNode, key: string) => string | null | undefined;
  /** The date groups of the section's feed, when they differ from those of a Space. */
  dateBucketOf?: (node: FeedTreeNode) => NodeBucket;
  /** Which section this is: the place to come back to is kept for it alone. */
  placeScope?: string;
}>(), { previewOf: undefined, emptyText: undefined, columns: () => [], cellOf: undefined, dateBucketOf: undefined, placeScope: '' });
const emit = defineEmits<{
  open: [node: FeedTreeNode];
  'update:selectedKeys': [keys: string[]];
  'node-contextmenu': [node: FeedTreeNode, event: MouseEvent];
  'children-loaded': [nodes: FeedTreeNode[]];
  groups: [groups: NodeGroupSummary[]];
}>();

const { t, locale } = useI18n();

// ---- columns and their order -----------------------------------------------------------------

const head = computed<TreeColumn[]>(() => [
  { key: 'name', label: t('explorerColName') },
  { key: 'updatedAt', label: t('explorerColModified') },
  { key: 'type', label: t('explorerColType') },
  { key: 'size', label: t('explorerColSize') },
  ...props.columns,
]);
const gridColumns = computed(() => [
  'minmax(150px, 2.6fr)', 'minmax(108px, 1.05fr)', 'minmax(64px, 0.72fr)', 'minmax(60px, 0.65fr)',
  ...props.columns.map(() => 'minmax(84px, 1fr)'),
].join(' '));

function typeText(node: FeedTreeNode): string {
  if (node.kind === 'space') return 'Space';
  if (node.kind === 'folder') return t('driveFolder');
  if (node.kind === 'board') return t('driveBoard');
  if (node.kind === 'sheet') return t('driveSheet');
  if (node.kind === 'wishlist') return t('driveWishlist');
  if (node.kind === 'file') return isMarkdownFile({ name: node.name, mime: node.mime }) ? t('driveDocument') : getFileExtension(node.name) || t('driveFile');
  return resourceTypeLabel(node.kind, t, node.templateType);
}

function cellText(node: FeedTreeNode, key: string): string {
  if (key === 'updatedAt') return formatFileDateTime(node.updatedAt, locale.value) || '';
  if (key === 'type') return typeText(node);
  if (key === 'size') return node.sizeBytes != null ? formatFileSize(node.sizeBytes) : '';
  return props.cellOf?.(node, key) ?? '';
}

const sort = ref<TreeSort>(storedSort());
/** A column of another section may have been chosen last. */
const activeSort = computed<TreeSort>(() => (head.value.some((column) => column.key === sort.value.key) ? sort.value : { key: 'name', dir: 'asc' }));

function toggleSort(key: string): void {
  const same = activeSort.value.key === key;
  const first = key === 'updatedAt' || key === 'size' ? 'desc' : 'asc';
  sort.value = { key, dir: same ? (activeSort.value.dir === 'asc' ? 'desc' : 'asc') : first };
  try { localStorage.setItem(SORT_KEY, JSON.stringify(sort.value)); } catch { /* private mode: not kept */ }
}

const typeRank = (node: FeedTreeNode) => bucketOf({ name: node.name, kind: node.kind, mime: node.mime } as SpaceFeedItem, 'type', bucketContext.value).rank;

function compareNodes(a: FeedTreeNode, b: FeedTreeNode): number {
  const { key, dir } = activeSort.value;
  const byName = a.name.localeCompare(b.name, locale.value, { numeric: true, sensitivity: 'base' });
  let diff = byName;
  if (key === 'updatedAt') diff = (Date.parse(a.updatedAt ?? '') || 0) - (Date.parse(b.updatedAt ?? '') || 0);
  else if (key === 'size') diff = (a.sizeBytes ?? a.count ?? -1) - (b.sizeBytes ?? b.count ?? -1);
  // Types go in the order of the feed's groups, the exact type inside each.
  else if (key === 'type') diff = typeRank(a) - typeRank(b) || cellText(a, key).localeCompare(cellText(b, key), locale.value);
  else if (key !== 'name') {
    const x = cellText(a, key);
    const y = cellText(b, key);
    // Nothing to show goes last both ways.
    if (!x !== !y) return x ? -1 : 1;
    diff = x.localeCompare(y, locale.value);
  }
  return (diff || byName) * (dir === 'asc' ? 1 : -1);
}

// ---- groups: the sorted column splits every level as the feed splits by its first sort key -----

const bucketContext = computed<SpaceFeedContext>(() => ({
  locale: locale.value,
  labels: spaceFeedLabels(t),
  sourceName: () => null,
  personName: () => null,
}));
const FEED_KEY: Record<string, SpaceFeedSortKey> = { name: 'name', updatedAt: 'date', type: 'type', size: 'size' };

function nodeBucket(node: FeedTreeNode): NodeBucket {
  const column = activeSort.value.key;
  if (column === 'updatedAt' && props.dateBucketOf) return props.dateBucketOf(node);
  const feedKey = FEED_KEY[column];
  if (feedKey) {
    const item = { name: node.name, kind: node.kind, mime: node.mime, updatedAt: node.updatedAt, size: node.sizeBytes } as SpaceFeedItem;
    return bucketOf(item, feedKey, bucketContext.value);
  }
  const text = cellText(node, column);
  return text ? { key: `c:${text}`, title: text } : { key: 'none', title: t('feedGroupNone'), pinLast: true };
}
const groupNodes = (nodes: readonly FeedTreeNode[]): NodeGroup[] => bucketNodes(nodes, nodeBucket);
/** Under headings the column alone orders a group; without them folders stay first. */
function levelOf(list: readonly FeedTreeNode[]): NodeGroup[] {
  const nodes = [...list].sort(compareNodes);
  const groups = groupLevel(nodes, groupNodes);
  return groups[0]?.title ? groups : [{ key: '', title: '', nodes: arrangeNodes(nodes) }];
}

type NodeRow = {
  type: 'node';
  id: string;
  node: FeedTreeNode;
  level: number;
  pos: number;
  size: number;
  open: boolean;
  parentId: string | null;
  /** Keys of the branches above, for the reveal of a freshly opened one. */
  path: string[];
  /** The group the row lies in, `''` without headings. */
  chunk: string;
};
type StatusRow = { type: 'loading' | 'error' | 'empty'; id: string; node: FeedTreeNode; level: number; path: string[]; chunk: string };
type GroupRow = { type: 'group'; id: string; title: string; count: number; level: number; path: string[]; chunk: string };
type Row = NodeRow | StatusRow | GroupRow;

type Load = {
  status: 'loading' | 'ready' | 'error';
  seq: number;
  /** Node objects already loaded from: a new one means the list above was reloaded. */
  seen: WeakSet<object>;
  children?: FeedTreeNode[];
};

const list = ref<HTMLElement | null>(null);
const viewEl = ref<HTMLElement | null>(null);
const place = useReturnPlace(`table:${props.placeScope}`, viewEl);
const expanded = shallowReactive(new Set<string>(place.saved ?? []));
watch(() => [...expanded], (open) => { if (!props.expandMatches) place.save(open); });
const loads = shallowReactive(new Map<string, Load>());
const broken = shallowReactive(new Set<string>());
const focusedId = ref<string | null>(null);
/** Keyboard use is frequent and repeated, so nothing animates for it. */
const keyboard = ref(false);
const revealKey = ref<string | null>(null);
let anchorId: string | null = null;
let seq = 0;

const autoOpened = new Set<string>();
watch([() => props.expandMatches, () => props.nodes], ([on, nodes]) => {
  if (!on) {
    for (const key of autoOpened) expanded.delete(key);
    autoOpened.clear();
    return;
  }
  const openMatches = (list: readonly FeedTreeNode[]) => {
    for (const node of list) {
      if (!node.isBranch || !node.children?.length) continue;
      // Opened once: a branch the user closes meanwhile stays closed.
      if (!autoOpened.has(node.key) && !expanded.has(node.key)) {
        autoOpened.add(node.key);
        expanded.add(node.key);
      }
      openMatches(node.children);
    }
  };
  openMatches(nodes);
}, { immediate: true });

const childrenOf = (node: FeedTreeNode) => node.children ?? loads.get(node.key)?.children;

const rows = computed<Row[]>(() => {
  const out: Row[] = [];
  const walk = (list: readonly FeedTreeNode[], level: number, parentId: string | null, path: string[], outer: string) => {
    let pos = 0;
    for (const group of levelOf(list)) {
      // Rows of an opened branch without headings stay in the group of the branch.
      const chunk = group.title ? `${(parentId ?? '').split('\n').join('>')}|${group.key}` : outer;
      if (group.title) out.push({ type: 'group', id: `#${chunk}`, title: group.title, count: group.nodes.length, level, path, chunk });
      for (const node of group.nodes) {
        // The path, not the node key: one object may sit under several branches.
        const id = parentId === null ? node.key : `${parentId}\n${node.key}`;
        const open = node.isBranch && !node.disabled && expanded.has(node.key);
        pos += 1;
        out.push({ type: 'node', id, node, level, pos, size: list.length, open, parentId, path, chunk });
        if (!open) continue;
        const children = childrenOf(node);
        const below = [...path, node.key];
        if (children?.length) walk(children, level + 1, id, below, chunk);
        else {
          const status = loads.get(node.key)?.status;
          const type = children ? 'empty' : status === 'error' ? 'error' : node.loadChildren ? 'loading' : 'empty';
          out.push({ type, id: `${id}\n#${type}`, node, level: level + 1, path: below, chunk });
        }
      }
    }
  };
  walk(props.nodes, 1, null, [], '');
  return out;
});

/** Consecutive rows of one group share a box: the curtain and the scrubber measure it. */
const chunks = computed(() => {
  const out: Array<{ id: string; key: string; rows: Row[] }> = [];
  for (const row of rows.value) {
    const last = out[out.length - 1];
    if (last && last.key === row.chunk && row.type !== 'group') last.rows.push(row);
    else out.push({ id: row.id, key: row.chunk, rows: [row] });
  }
  return out;
});

const summary = computed<NodeGroupSummary[]>(() => rows.value.flatMap((row) => (
  row.type === 'group' ? [{ key: row.chunk, title: row.title, count: row.count }] : []
)));
watch(() => JSON.stringify(summary.value), () => emit('groups', summary.value), { immediate: true });
onBeforeUnmount(() => emit('groups', []));

const nodeRows = computed(() => rows.value.filter((row): row is NodeRow => row.type === 'node'));
const tabbableId = computed(() => (
  nodeRows.value.some((row) => row.id === focusedId.value) ? focusedId.value : nodeRows.value[0]?.id ?? null
));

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
    // A failed refresh keeps the rows already on screen.
    loads.set(key, { status: previous?.children ? 'ready' : 'error', seq: mine, seen, children: previous?.children });
  }
}

// Open branches load here: on first opening, and again when their node object is replaced.
watch(rows, (current) => {
  const done = new Set<string>();
  for (const row of current) {
    if (row.type !== 'node' || !row.open || !row.node.loadChildren || row.node.children || done.has(row.node.key)) continue;
    done.add(row.node.key);
    if (!loads.get(row.node.key)?.seen.has(toRaw(row.node))) void load(row.node);
  }
}, { immediate: true });

function toggle(node: FeedTreeNode, animate: boolean): void {
  if (!node.isBranch || node.disabled) return;
  if (expanded.has(node.key)) {
    expanded.delete(node.key);
    return;
  }
  revealKey.value = animate ? node.key : null;
  expanded.add(node.key);
  if (loads.get(node.key)?.status === 'error') void load(node);
}

const isRevealed = (row: Row) => revealKey.value !== null && row.path.includes(revealKey.value);

const selected = computed(() => new Set(props.selectedKeys));
const isSelected = (node: FeedTreeNode) => Boolean(node.selectKey && selected.value.has(node.selectKey));

function select(keys: Iterable<string>): void {
  emit('update:selectedKeys', [...new Set(keys)]);
}

function toggleSelected(row: NodeRow): void {
  const key = row.node.selectKey;
  if (!key) return;
  anchorId = row.id;
  const next = new Set(props.selectedKeys);
  if (!next.delete(key)) next.add(key);
  select(next);
}

function selectRange(row: NodeRow, keep: boolean): void {
  const all = nodeRows.value;
  const to = all.findIndex((r) => r.id === row.id);
  let from = all.findIndex((r) => r.id === anchorId);
  if (from < 0) from = to;
  const range = all.slice(Math.min(from, to), Math.max(from, to) + 1)
    .flatMap((r) => (r.node.selectKey ? [r.node.selectKey] : []));
  select(keep ? [...props.selectedKeys, ...range] : range);
}

const longPress = useTileLongPress<NodeRow>({ onLongPress: (row) => toggleSelected(row) });

function open(node: FeedTreeNode, animate: boolean): void {
  if (node.disabled) return;
  if (node.isBranch) toggle(node, animate);
  else emit('open', node);
}

function onClick(event: MouseEvent, row: NodeRow): void {
  if (longPress.consumeSwallowNextClick()) return;
  focusedId.value = row.id;
  if (isTouchInteraction(event)) {
    if (props.selectedKeys.length) toggleSelected(row);
    else open(row.node, true);
    return;
  }
  if (event.shiftKey) selectRange(row, event.ctrlKey || event.metaKey);
  else if (event.ctrlKey || event.metaKey) toggleSelected(row);
  else if (row.node.selectKey) {
    anchorId = row.id;
    // The second click of a double click changes nothing.
    if (event.detail < 2) select([row.node.selectKey]);
  }
}

function onDblclick(event: MouseEvent, row: NodeRow): void {
  if (isTouchInteraction(event) || event.shiftKey || event.ctrlKey || event.metaKey) return;
  open(row.node, true);
}

function onContextmenu(event: MouseEvent, row: NodeRow): void {
  // A long press on touch already selected the row; the system menu must not follow it.
  longPress.onContextMenu(event);
  if (event.defaultPrevented) return;
  event.preventDefault();
  focusedId.value = row.id;
  if (row.node.selectKey && !isSelected(row.node)) {
    anchorId = row.id;
    select([row.node.selectKey]);
  }
  emit('node-contextmenu', row.node, event);
}

async function focusRow(row: NodeRow | undefined): Promise<void> {
  if (!row) return;
  focusedId.value = row.id;
  await nextTick();
  const el = [...(list.value?.querySelectorAll<HTMLElement>('[data-row-id]') ?? [])]
    .find((node) => node.dataset.rowId === row.id);
  el?.focus();
  el?.scrollIntoView({ block: 'nearest' });
}

let typed = '';
let typedAt = 0;

function typeAhead(char: string, index: number): void {
  const now = Date.now();
  typed = now - typedAt > 500 ? char : typed + char;
  typedAt = now;
  const all = nodeRows.value;
  const wanted = typed.toLocaleLowerCase();
  // A new word starts from the next row, a longer one may stay on this row.
  const start = typed.length > 1 ? index : index + 1;
  for (let step = 0; step < all.length; step += 1) {
    const row = all[(start + step) % all.length]!;
    if (row.node.name.toLocaleLowerCase().startsWith(wanted)) {
      void focusRow(row);
      return;
    }
  }
}

function onKeydown(event: KeyboardEvent): void {
  const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[role="treeitem"]');
  if (!target || event.altKey || event.ctrlKey || event.metaKey) return;
  const all = nodeRows.value;
  const index = all.findIndex((row) => row.id === target.dataset.rowId);
  const row = all[index];
  if (!row) return;
  keyboard.value = true;
  revealKey.value = null;
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      const next = all[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (next && event.shiftKey) {
        anchorId ??= row.id;
        selectRange(next, false);
      }
      void focusRow(next);
      break;
    }
    case 'ArrowRight':
      if (!row.node.isBranch || row.node.disabled) break;
      if (!row.open) toggle(row.node, false);
      else if (loads.get(row.node.key)?.status === 'error') void load(row.node);
      else if (all[index + 1]?.parentId === row.id) void focusRow(all[index + 1]);
      break;
    case 'ArrowLeft':
      if (row.open) toggle(row.node, false);
      else void focusRow(all.find((r) => r.id === row.parentId));
      break;
    case 'Home':
      void focusRow(all[0]);
      break;
    case 'End':
      void focusRow(all[all.length - 1]);
      break;
    case 'Enter':
      open(row.node, false);
      break;
    case ' ':
      toggleSelected(row);
      break;
    case 'Escape':
      if (!props.selectedKeys.length) return;
      select([]);
      break;
    default:
      if (event.key.length !== 1) return;
      typeAhead(event.key, index);
  }
  event.preventDefault();
}

function thumbOf(node: FeedTreeNode): string | null {
  if (node.isBranch) return null;
  const url = props.previewOf?.(node) ?? null;
  return url && !broken.has(url) ? url : null;
}

defineExpose({ collapseAll: () => expanded.clear() });
</script>

<style scoped>
.feed-tree {
  container-type: inline-size;
  box-sizing: border-box;
  min-width: 0;
  margin-top: 10px;
  padding: 6px 8px 10px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--ui-glass-card-bg, var(--ui-surface-subtle));
  box-shadow: var(--ui-glass-card-shadow, none);
  color: var(--ui-text);
}
.tree-head,
.tree-row {
  display: grid;
  grid-template-columns: var(--tree-cols);
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  min-width: var(--tree-min-w);
  padding: 0 8px;
}
.tree-head {
  height: 30px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  user-select: none;
}
.tree-sort {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  margin-left: -5px;
  padding: 3px 5px;
  overflow: hidden;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--explorer-muted, var(--ui-text-muted));
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}
.tree-sort > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tree-sort.is-active { color: var(--ui-glass-accent-text, var(--color-brands)); font-weight: 600; }
.tree-sort:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: -2px; }
.tree-arrow { flex: none; transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1); }
.tree-arrow.is-asc { transform: rotate(180deg); }
.tree-group-head {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  box-sizing: border-box;
  min-width: var(--tree-min-w);
  height: 34px;
  padding: 0 9px 6px calc(9px + var(--tree-depth, 0) * 18px);
}
.tree-chunk + .tree-chunk > .tree-group-head { margin-top: 4px; }
.feed-group-title { color: var(--ui-text); font-size: 13px; font-weight: 700; white-space: nowrap; }
.feed-group-count { color: var(--ui-text-muted); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.tree-row {
  position: relative;
  height: 34px;
  border: 1px solid transparent;
  border-radius: 8px;
  font-size: 12.5px;
  cursor: pointer;
  user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
  /* Off-screen rows of a very large tree are neither laid out nor painted. */
  content-visibility: auto;
  contain-intrinsic-size: auto 34px;
}
.tree-row:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: -2px;
}
.tree-row.is-selected {
  border-color: var(--ui-glass-accent-border, var(--color-brands));
  background: var(--ui-glass-accent-tint, transparent), var(--ui-glass-accent-bg);
  box-shadow: var(--ui-glass-accent-shadow, none);
}
.tree-row.is-disabled {
  opacity: 0.5;
}
.tree-name {
  display: flex;
  align-items: center;
  align-self: stretch;
  gap: 6px;
  min-width: 0;
}
.tree-guide {
  flex: none;
  align-self: stretch;
  width: 12px;
  margin-left: 9px;
  border-left: 1px solid color-mix(in srgb, var(--ui-text-muted) 28%, transparent);
  margin-right: -3px;
}
.tree-chevron {
  display: grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
}
button.tree-chevron {
  position: relative;
  cursor: pointer;
}
.tree-chevron :deep(svg) {
  transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
.tree-chevron.is-open :deep(svg) {
  transform: rotate(90deg);
}
.is-keyboard .tree-chevron :deep(svg) {
  transition: none;
}
.tree-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 20px;
}
.tree-folder {
  color: var(--ui-accent-strong);
}
.tree-thumb {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  object-fit: cover;
}
.tree-label {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.tree-meta {
  flex: none;
  color: var(--ui-text-muted);
  font-size: 11.5px;
  white-space: nowrap;
}
.tree-cell {
  min-width: 0;
  overflow: hidden;
  color: var(--ui-text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-more {
  position: absolute;
  top: 50%;
  right: 6px;
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  transform: translateY(-50%);
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  border-radius: 7px;
  background: var(--ui-surface-solid);
  color: var(--ui-text-secondary);
  cursor: pointer;
  opacity: 0;
  transition: opacity 120ms ease;
}
.tree-row:is(:hover, .is-selected) > .tree-more { opacity: 1; }
.tree-status {
  color: var(--ui-text-muted);
}
.tree-status .tree-name {
  grid-column: 1 / -1;
}
.tree-spinner {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--ui-text-muted) 30%, transparent);
  border-top-color: var(--ui-text-muted);
  animation: tree-spin 600ms linear infinite;
}
@keyframes tree-spin {
  to { transform: rotate(360deg); }
}
.tree-retry {
  height: 26px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font-size: 12px;
  cursor: pointer;
}
.tree-empty {
  margin: 0;
  padding: 24px 12px;
  text-align: center;
  color: var(--ui-text-muted);
}
/* Rows of a branch just opened by the pointer settle in; transitions stay interruptible. */
.tree-row.is-reveal {
  transition: opacity 180ms cubic-bezier(0.23, 1, 0.32, 1), transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
.tree-row.is-disabled.is-reveal {
  opacity: 0.5;
}
@starting-style {
  .tree-row.is-reveal {
    opacity: 0;
    transform: translateY(-4px);
  }
}
@media (hover: hover) and (pointer: fine) {
  .tree-row:not(.is-selected):not(.tree-status):hover {
    background: var(--ui-glass-btn-hover);
    box-shadow: var(--ui-glass-inset-highlight, none);
  }
  .tree-sort:hover {
    background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
    color: var(--ui-text);
  }
}
@media (pointer: coarse) {
  .tree-row {
    height: 46px;
    padding-right: 44px;
    contain-intrinsic-size: auto 46px;
  }
  .tree-head { height: 44px; padding-right: 44px; }
  .tree-sort { min-height: 44px; }
  .tree-more {
    right: 0;
    width: 44px;
    height: 44px;
    border-color: transparent;
    background: transparent;
    opacity: 1;
  }
  button.tree-chevron::after {
    content: '';
    position: absolute;
    inset: -11px -12px;
  }
  .tree-retry {
    height: 44px;
  }
}
@container (max-width: 620px) {
  .tree-head,
  .tree-row {
    grid-template-columns: minmax(0, 1fr) 74px;
    min-width: 0;
  }
  .tree-group-head { min-width: 0; }
  .col-hide-sm { display: none; }
  .tree-guide {
    width: 6px;
    margin-left: 7px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .tree-arrow,
  .tree-more,
  .tree-chevron :deep(svg),
  .tree-row.is-reveal {
    transition: none;
  }
  .tree-spinner {
    animation-duration: 1.6s;
  }
}
</style>
