<template>
  <div class="feed-tree" data-feed-tree>
    <p v-if="!nodes.length" class="tree-empty">{{ emptyText ?? t('feedTreeEmpty') }}</p>
    <template v-else>
      <div class="tree-head" aria-hidden="true">
        <span>{{ t('feedTreeName') }}</span>
        <span class="tree-size">{{ t('feedTreeSize') }}</span>
        <span class="tree-date">{{ t('feedTreeDate') }}</span>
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
        <template v-for="row in rows" :key="row.id">
          <div
            v-if="row.type === 'node'"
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
                <component :is="row.open ? FolderOpen : Folder" v-else-if="row.node.kind === 'folder'" class="tree-folder" :size="18" />
                <Layers v-else-if="row.node.kind === 'space'" class="tree-folder" :size="18" />
                <ResourceIcon v-else :kind="row.node.kind" :template-type="row.node.templateType" :size="18" />
              </span>
              <span class="tree-label" :title="row.node.name">{{ row.node.name }}</span>
              <span v-if="row.node.count != null" class="tree-meta">{{ row.node.count }}</span>
              <span v-if="row.node.meta" class="tree-meta tree-meta-text">{{ row.node.meta }}</span>
            </span>
            <span class="tree-size">{{ row.node.sizeBytes != null ? formatFileSize(row.node.sizeBytes) : '' }}</span>
            <span class="tree-date">{{ formatDate(row.node.updatedAt) }}</span>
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
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, shallowReactive, toRaw, watch } from 'vue';
import { ChevronRight, Folder, FolderOpen, Layers } from '@lucide/vue';
import ResourceIcon from '../ResourceIcon.vue';
import { formatFileSize } from '../../api/drive';
import { arrangeNodes, type NodeCompare } from '../../composables/feedItemActions';
import type { FeedTreeNode } from '../../dashboard/feed-tree';
import { useI18n } from '../../composables/useI18n';
import { isTouchInteraction, useTileLongPress } from '../../composables/useTouchDevice';

const props = defineProps<{
  nodes: FeedTreeNode[];
  selectedKeys: readonly string[];
  previewOf?: (node: FeedTreeNode) => string | null;
  emptyText?: string;
  /** Search or filters are on: open the branches that carry their matches, close them again after. */
  expandMatches?: boolean;
  /** The order of objects inside a folder; folders stay first. Without it, as given. */
  compare?: NodeCompare;
}>();
const emit = defineEmits<{
  open: [node: FeedTreeNode];
  'update:selectedKeys': [keys: string[]];
  'node-contextmenu': [node: FeedTreeNode, event: MouseEvent];
  'children-loaded': [nodes: FeedTreeNode[]];
}>();

const { t, locale } = useI18n();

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
};
type StatusRow = { type: 'loading' | 'error' | 'empty'; id: string; node: FeedTreeNode; level: number; path: string[] };
type Row = NodeRow | StatusRow;

type Load = {
  status: 'loading' | 'ready' | 'error';
  seq: number;
  /** Node objects already loaded from: a new one means the list above was reloaded. */
  seen: WeakSet<object>;
  children?: FeedTreeNode[];
};

const list = ref<HTMLElement | null>(null);
const expanded = shallowReactive(new Set<string>());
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
  const walk = (list: readonly FeedTreeNode[], level: number, parentId: string | null, path: string[]) => {
    const nodes = props.compare ? arrangeNodes(list, props.compare) : list;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i]!;
      // The path, not the node key: one object may sit under several branches.
      const id = parentId === null ? node.key : `${parentId}\n${node.key}`;
      const open = node.isBranch && !node.disabled && expanded.has(node.key);
      out.push({ type: 'node', id, node, level, pos: i + 1, size: nodes.length, open, parentId, path });
      if (!open) continue;
      const children = childrenOf(node);
      const below = [...path, node.key];
      if (children?.length) walk(children, level + 1, id, below);
      else {
        const status = loads.get(node.key)?.status;
        const type = children ? 'empty' : status === 'error' ? 'error' : node.loadChildren ? 'loading' : 'empty';
        out.push({ type, id: `${id}\n#${type}`, node, level: level + 1, path: below });
      }
    }
  };
  walk(props.nodes, 1, null, []);
  return out;
});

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

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru-RU' : 'en-GB', {
  day: 'numeric', month: 'short', year: 'numeric',
}));

function formatDate(value?: string | null): string {
  const time = value ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? '' : dateFormat.value.format(time);
}

defineExpose({ collapseAll: () => expanded.clear() });
</script>

<style scoped>
.feed-tree {
  container-type: inline-size;
  min-width: 0;
  color: var(--ui-text);
}
.tree-head,
.tree-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 88px 112px;
  align-items: center;
  column-gap: 12px;
  padding: 0 10px;
}
.tree-head {
  height: 28px;
  border-bottom: 1px solid var(--ui-glass-border);
  color: var(--ui-text-muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.tree-row {
  height: 34px;
  border-radius: 8px;
  font-size: 13px;
  cursor: default;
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
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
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
  width: 24px;
  height: 24px;
}
.tree-folder {
  color: var(--ui-accent-strong);
}
.tree-thumb {
  width: 24px;
  height: 24px;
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
.tree-meta-text {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tree-head .tree-size,
.tree-row .tree-size,
.tree-head .tree-date,
.tree-row .tree-date {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.tree-row .tree-size,
.tree-row .tree-date {
  color: var(--ui-text-muted);
  font-size: 12px;
}
.tree-row.is-selected .tree-size,
.tree-row.is-selected .tree-date,
.tree-row.is-selected .tree-meta {
  color: inherit;
}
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
  }
}
@media (pointer: coarse) {
  .tree-row {
    height: 46px;
    contain-intrinsic-size: auto 46px;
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
@container (max-width: 520px) {
  .tree-head {
    display: none;
  }
  .tree-row {
    grid-template-columns: minmax(0, 1fr);
    padding: 0 6px;
  }
  .tree-row .tree-size,
  .tree-row .tree-date,
  .tree-meta-text {
    display: none;
  }
  .tree-guide {
    width: 6px;
    margin-left: 7px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .tree-chevron :deep(svg),
  .tree-row.is-reveal {
    transition: none;
  }
  .tree-spinner {
    animation-duration: 1.6s;
  }
}
</style>
