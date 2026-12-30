<template>
  <div
    ref="tableRef"
    class="exp-table-shell"
    :class="{ 'hide-source': hideSource, 'hide-albums': hideAlbums, 'is-grouped': isGrouped, 'has-custom-cols': hasCustomColumns }"
    :style="customGridStyle"
    role="grid"
    aria-multiselectable="true"
    tabindex="0"
    data-explorer-table
    @keydown="onKeydown"
    @contextmenu="onShellContextMenu"
  >
    <div class="exp-table-head" role="row">
      <button
        type="button"
        class="col-sort-btn"
        :class="{ active: activeSortCol === 'name' }"
        :data-sort-active="activeSortCol === 'name' ? activeSortDir : undefined"
        data-sort-col="name"
        @click="toggleSort('name')"
      >
        <span>{{ t('explorerColName') }}</span>
        <span v-if="activeSortCol === 'name'" class="exp-sort-arrow" aria-hidden="true">{{ sortArrow }}</span>
      </button>

      <button
        v-if="!hideModified"
        type="button"
        class="col-sort-btn col-hide-sm"
        :class="{ active: activeSortCol === 'updatedAt' }"
        :data-sort-active="activeSortCol === 'updatedAt' ? activeSortDir : undefined"
        data-sort-col="updatedAt"
        @click="toggleSort('updatedAt')"
      >
        <span>{{ t('explorerColModified') }}</span>
        <span v-if="activeSortCol === 'updatedAt'" class="exp-sort-arrow" aria-hidden="true">{{ sortArrow }}</span>
      </button>

      <button
        v-if="!hideType"
        type="button"
        class="col-sort-btn col-hide-sm"
        :class="{ active: activeSortCol === 'type' }"
        :data-sort-active="activeSortCol === 'type' ? activeSortDir : undefined"
        data-sort-col="type"
        @click="toggleSort('type')"
      >
        <span>{{ t('explorerColType') }}</span>
        <span v-if="activeSortCol === 'type'" class="exp-sort-arrow" aria-hidden="true">{{ sortArrow }}</span>
      </button>

      <button
        v-if="!hideSize"
        type="button"
        class="col-sort-btn"
        :class="{ active: activeSortCol === 'size' }"
        :data-sort-active="activeSortCol === 'size' ? activeSortDir : undefined"
        data-sort-col="size"
        @click="toggleSort('size')"
      >
        <span>{{ t('explorerColSize') }}</span>
        <span v-if="activeSortCol === 'size'" class="exp-sort-arrow" aria-hidden="true">{{ sortArrow }}</span>
      </button>

      <button
        v-if="showRole"
        type="button"
        class="col-sort-btn col-hide-sm"
        :class="{ active: activeSortCol === 'role' }"
        :data-sort-active="activeSortCol === 'role' ? activeSortDir : undefined"
        data-sort-col="role"
        @click="toggleSort('role')"
      >
        <span>{{ roleHeading || t('explorerColRole') }}</span>
        <span v-if="activeSortCol === 'role'" class="exp-sort-arrow" aria-hidden="true">{{ sortArrow }}</span>
      </button>

      <button
        v-if="!hideSource"
        type="button"
        class="col-sort-btn col-hide-sm"
        :class="{ active: activeSortCol === 'source' }"
        :data-sort-active="activeSortCol === 'source' ? activeSortDir : undefined"
        data-sort-col="source"
        @click="toggleSort('source')"
      >
        <span>{{ sourceHeading || t('explorerColSource') }}</span>
        <span v-if="activeSortCol === 'source'" class="exp-sort-arrow" aria-hidden="true">{{ sortArrow }}</span>
      </button>

      <button
        v-if="!hideAlbums"
        type="button"
        class="col-sort-btn col-hide-sm"
        :class="{ active: !disableAlbumSort && activeSortCol === 'albums', 'is-disabled': disableAlbumSort }"
        :disabled="disableAlbumSort"
        :aria-disabled="disableAlbumSort ? 'true' : undefined"
        :data-sort-active="!disableAlbumSort && activeSortCol === 'albums' ? activeSortDir : undefined"
        data-sort-col="albums"
        @click="!disableAlbumSort && toggleSort('albums')"
      >
        <span>{{ t('explorerColAlbums') }}</span>
        <span v-if="!disableAlbumSort && activeSortCol === 'albums'" class="exp-sort-arrow" aria-hidden="true">{{ sortArrow }}</span>
      </button>

      <span v-if="hasRowActionsSlot" class="exp-col-actions-head" aria-hidden="true"></span>
    </div>

    <div v-if="!tableEntries.length" class="exp-table-empty" data-explorer-table-empty>
      {{ emptyText || t('noFolderItems') }}
    </div>

    <template v-for="entry in tableEntries" :key="entry.key">
    <div v-if="entry.kind === 'group-head'" class="exp-group-row" role="row" :data-group-key="entry.group.key">
      <slot name="group-head" :group="entry.group">
        <span class="exp-group-title">{{ entry.group.title }}</span>
        <span class="exp-group-count">{{ entry.group.count }}</span>
      </slot>
    </div>
    <div v-else-if="entry.kind === 'group-empty'" class="exp-group-empty" role="row" :data-group-empty="entry.group.key">
      <slot name="group-empty" :group="entry.group">{{ emptyText || t('noFolderItems') }}</slot>
    </div>
    <div
      v-else
      class="exp-row"
      :class="{
        selected: selectedSet.has(entry.row.key),
        'kbd-focus': focusIdx === entry.index,
        'drag-over': dragOverKey === entry.row.key,
        'is-dragging-group': draggingKeys.has(entry.row.key),
      }"
      role="row"
      :aria-selected="selectedSet.has(entry.row.key)"
      :data-row-key="entry.row.key"
      :data-row-kind="entry.row.kind"
      :data-selected="selectedSet.has(entry.row.key) ? 'true' : undefined"
      :data-select-key="entry.row.key"
      :draggable="!isCoarse"
      @pointermove="onRowPointerMove($event, entry.row)"
      @pointerenter="onRowPointerEnter($event, entry.row)"
      @pointerleave="emit('row-pointerleave', entry.row)"
      @click="onRowClick($event, entry.row, entry.index)"
      @dblclick="onRowDblClick($event, entry.row)"
      @contextmenu.prevent.stop="onRowContextMenu($event, entry.row, entry.index)"
      @dragstart="onDragStart($event, entry.row)"
      @drag="onDragMove"
      @dragend="onDragEnd"
      @dragover="onRowDragOver($event, entry.row)"
      @dragleave="onRowDragLeave($event, entry.row)"
      @drop="onRowDrop($event, entry.row)"
    >
      <span class="exp-name-cell" role="gridcell">
        <span class="exp-row-icon" aria-hidden="true">
          <Folder v-if="isFolderRow(entry.row)" :size="16" class="exp-folder-icon" />
          <SpaceIcon v-else-if="entry.row.kind === 'space'" :size="16" />
          <ResourceIcon
            v-else-if="isResourceKind(entry.row.kind)"
            :kind="entry.row.kind"
            :template-type="entry.row.templateType"
            :size="16"
          />
          <Video v-else-if="isVideoRow(entry.row)" :size="16" />
          <ImageIcon v-else-if="isImageRow(entry.row)" :size="16" />
          <ResourceIcon v-else-if="isMarkdownRow(entry.row)" kind="text-document" :size="16" />
          <FileTypeIcon v-else :name="entry.row.name" :size="16" />
        </span>
        <span class="exp-name-text" :title="entry.row.name">{{ isMarkdownRow(entry.row) ? displayFileName(entry.row.name) : entry.row.name }}</span>
      </span>

      <span v-if="!hideModified" class="exp-cell muted col-hide-sm" role="gridcell" data-col="updatedAt">{{ formatDate(entry.row.updatedAt) }}</span>
      <span v-if="!hideType" class="exp-cell muted col-hide-sm" role="gridcell" data-col="type">{{ rowTypeLabel(entry.row) }}</span>
      <span v-if="!hideSize" class="exp-cell muted" role="gridcell" data-col="size">{{ rowSizeLabel(entry.row) }}</span>
      <span v-if="showRole" class="exp-cell muted col-hide-sm" role="gridcell" data-col="role">{{ entry.row.roleLabel || '—' }}</span>

      <span v-if="!hideSource" class="exp-cell muted col-hide-sm" role="gridcell" data-col="source">
        <slot name="source" :row="entry.row">{{ entry.row.sourceLabel || '—' }}</slot>
      </span>

      <span v-if="!hideAlbums" class="exp-tags-cell col-hide-sm" role="gridcell" data-col="albums">
        <template v-if="normalizedAlbums(entry.row).length">
          <button
            v-for="album in normalizedAlbums(entry.row)"
            :key="album.id || album.name"
            type="button"
            class="album-pill"
            :class="{ inherited: album.inherited }"
            :style="album.color ? { '--tag-c': album.color } : undefined"
            :title="album.name"
            @click.stop="emit('album-click', album.id || album.name, entry.row)"
          >
            {{ album.name }}
          </button>
        </template>
        <span v-else class="exp-cell muted">—</span>
      </span>

      <span v-if="hasRowActionsSlot" class="exp-row-actions-cell" role="gridcell" data-row-actions @click.stop>
        <slot name="row-actions" :row="entry.row" />
      </span>

      <button
        v-if="showRowMenuButton && effectiveSelected.length <= 1"
        type="button"
        class="exp-row-more-btn"
        :title="t('groupActions')"
        :aria-label="t('groupActions')"
        :data-row-menu-btn="entry.row.key"
        :data-row-menu="entry.row.key"
        @pointerdown.stop
        @click.stop="onRowMoreClick($event, entry.row, entry.index)"
      >
        <MoreHorizontal :size="15" aria-hidden="true" />
      </button>
    </div>
    </template>
  </div>
</template>

<script lang="ts">
export type ExplorerSortCol = 'name' | 'updatedAt' | 'type' | 'size' | 'role' | 'source' | 'albums';
export type ExplorerSortDir = 'asc' | 'desc';
export type ExplorerExternalSortMode = 'updated-desc' | 'updated-asc' | 'title-asc' | 'title-desc';

export interface ExplorerAlbumRef {
  id?: string;
  name: string;
  color?: string;
  inherited?: boolean;
}

export interface ExplorerTableGroup<T = unknown> {
  key: string;
  title: string;
  count: number;
  rows: ReadonlyArray<ExplorerTableRow<T>>;
}

export interface ExplorerTableRow<T = unknown> {
  key: string;
  id: string;
  kind: string;
  templateType?: string | null;
  name: string;
  updatedAt?: string | null;
  typeLabel?: string;
  sizeBytes?: number | null;
  roleLabel?: string;
  sourceLabel?: string;
  albumNames?: ReadonlyArray<ExplorerAlbumRef | string>;
  folderId?: string | null;
  path?: string | null;
  isFolder?: boolean;
  raw: T;
}
</script>

<script setup lang="ts">
import { computed, ref, useSlots, watch } from 'vue';
import { Folder, Image as ImageIcon, MoreHorizontal, Video } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { formatFileSize, getFileExtension } from '../../api/drive';
import { hasDataTransferFiles } from '../../composables/useDriveDropzone';
import { useExplorerGroupDnd, type GroupDragEntry, type GroupDragPayload, type GroupDragSource } from '../../composables/useExplorerGroupDnd';
import { useI18n } from '../../composables/useI18n';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import { useTouchDragSelect } from '../../composables/useTouchDragSelect';
import { formatFileDateTime } from '../../dashboard/file-info';
import { displayFileName, isMarkdownFile, isPictureFile, isVideoFile } from '../../dashboard/thumb-kinds';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';
import ResourceIcon from '../ResourceIcon.vue';
import FileTypeIcon from './FileTypeIcon.vue';

const props = withDefaults(defineProps<{
  rows: ReadonlyArray<ExplorerTableRow>;
  selectedKeys?: ReadonlyArray<string>;
  hideModified?: boolean;
  hideType?: boolean;
  hideSize?: boolean;
  showRole?: boolean;
  roleHeading?: string;
  hideSource?: boolean;
  hideAlbums?: boolean;
  singleClickOpen?: boolean;
  sourceHeading?: string;
  disableAlbumSort?: boolean;
  foldersByName?: boolean;
  sortCol?: ExplorerSortCol;
  sortDir?: ExplorerSortDir;
  externalSortMode?: ExplorerExternalSortMode;
  externalSortSeq?: number;
  dragSource?: GroupDragSource;
  emptyText?: string;
  allowEmptyContextMenu?: boolean;
  showRowMenuButton?: boolean;
  /** Grouped rows (the shared feed): one sticky header, a divider before each group. The order given is kept. */
  groups?: ReadonlyArray<ExplorerTableGroup>;
}>(), {
  hideModified: false,
  hideType: false,
  hideSize: false,
  showRole: false,
  roleHeading: '',
  hideSource: false,
  hideAlbums: false,
  singleClickOpen: false,
  sourceHeading: '',
  disableAlbumSort: false,
  dragSource: 'explorer',
  allowEmptyContextMenu: false,
  showRowMenuButton: true,
});

const emit = defineEmits<{
  'update:selectedKeys': [keys: string[]];
  'update:sort': [col: ExplorerSortCol, dir: ExplorerSortDir];
  open: [row: ExplorerTableRow];
  contextmenu: [event: MouseEvent, row: ExplorerTableRow];
  'empty-contextmenu': [event: MouseEvent];
  'album-click': [albumIdOrName: string, row: ExplorerTableRow];
  'drop-on-folder': [targetRow: ExplorerTableRow, payload: GroupDragPayload];
  'drop-external-files': [payload: { folderId: string; files: File[] }];
  'row-pointerenter': [row: ExplorerTableRow, el: Element | null, event: PointerEvent];
  'row-pointermove': [row: ExplorerTableRow, el: Element | null, event: PointerEvent];
  'row-pointerleave': [row: ExplorerTableRow];
}>();

const slots = useSlots();
const hasRowActionsSlot = computed(() => Boolean(slots['row-actions']));
const hasCustomColumns = computed(
  () => props.hideModified || props.hideType || props.hideSize || props.showRole || hasRowActionsSlot.value,
);
const customGridStyle = computed(() => {
  if (!hasCustomColumns.value) return undefined;
  const cols: string[] = ['minmax(150px, 2.4fr)'];
  let minWidth = 176;
  if (!props.hideModified) { cols.push('minmax(84px, 1fr)'); minWidth += 92; }
  if (!props.hideType) { cols.push('minmax(64px, 0.78fr)'); minWidth += 72; }
  if (!props.hideSize) { cols.push('minmax(60px, 0.65fr)'); minWidth += 68; }
  if (props.showRole) { cols.push('minmax(76px, 0.85fr)'); minWidth += 84; }
  if (!props.hideSource) { cols.push('minmax(84px, 0.95fr)'); minWidth += 92; }
  if (!props.hideAlbums) { cols.push('minmax(88px, 1.1fr)'); minWidth += 96; }
  if (hasRowActionsSlot.value) { cols.push('minmax(144px, auto)'); minWidth += 156; }
  return {
    '--exp-custom-cols': cols.join(' '),
    '--exp-custom-min-w': `${Math.max(260, minWidth)}px`,
  };
});

const { t, locale } = useI18n();
const { isCoarse } = useTouchDevice();
const {
  activeDrag,
  startGroupDrag,
  updateGroupDragPosition,
  readGroupDragFromEvent,
  endGroupDrag,
} = useExplorerGroupDnd();

const tableRef = ref<HTMLElement | null>(null);
const internalSelected = ref<string[]>([]);
const internalSortCol = ref<ExplorerSortCol>('name');
const internalSortDir = ref<ExplorerSortDir>('asc');
const anchorIdx = ref<number>(-1);
const focusIdx = ref<number>(-1);
const dragOverKey = ref<string | null>(null);

const activeSortCol = computed<ExplorerSortCol>(() => {
  const col = props.sortCol ?? internalSortCol.value;
  if (props.disableAlbumSort && col === 'albums') return 'updatedAt';
  return col;
});
const activeSortDir = computed(() => props.sortDir ?? internalSortDir.value);
const sortArrow = computed(() => (activeSortDir.value === 'asc' ? '▲' : '▼'));

watch(
  [() => props.disableAlbumSort, () => props.sortCol, internalSortCol],
  ([disabled, extCol, intCol]) => {
    if (!disabled) return;
    if (intCol === 'albums') {
      internalSortCol.value = 'updatedAt';
      internalSortDir.value = 'desc';
    }
    if (extCol === 'albums') {
      emit('update:sort', 'updatedAt', 'desc');
    }
  },
  { immediate: true },
);

function applyExternalSortMode(mode?: ExplorerExternalSortMode): void {
  if (!mode) return;
  if (mode === 'updated-desc') {
    internalSortCol.value = 'updatedAt';
    internalSortDir.value = 'desc';
  } else if (mode === 'updated-asc') {
    internalSortCol.value = 'updatedAt';
    internalSortDir.value = 'asc';
  } else if (mode === 'title-asc') {
    internalSortCol.value = 'name';
    internalSortDir.value = 'asc';
  } else if (mode === 'title-desc') {
    internalSortCol.value = 'name';
    internalSortDir.value = 'desc';
  }
}

watch(
  [() => props.externalSortMode, () => props.externalSortSeq],
  ([mode]) => applyExternalSortMode(mode),
  { immediate: true },
);

const effectiveSelected = computed(() => props.selectedKeys ?? internalSelected.value);
const selectedSet = computed(() => new Set(effectiveSelected.value));
const draggingKeys = computed(() => new Set(activeDrag.value?.keys ?? []));

const isFolderRow = (row: ExplorerTableRow) => Boolean(row.isFolder || row.kind === 'folder' || row.kind === 'yandex-folder');
const isResourceKind = (kind: string) => ['canvas', 'text-document', 'html-document', 'board', 'sheet', 'wishlist', 'interactive-template'].includes(kind);
const isVideoRow = (row: ExplorerTableRow) => isVideoFile({ name: row.name, kind: row.kind });
const isImageRow = (row: ExplorerTableRow) => isPictureFile({ name: row.name, kind: row.kind });
const isMarkdownRow = (row: ExplorerTableRow) => (row.kind === 'file' || row.kind === 'yandex-file' || row.kind === 'drive-file') && isMarkdownFile({ name: row.name });

function rowTypeLabel(row: ExplorerTableRow): string {
  if (row.typeLabel) return row.typeLabel;
  if (isFolderRow(row)) return t('driveFolder');
  if (row.kind === 'canvas') return t('driveCanvas');
  if (row.kind === 'text-document') return t('driveDocument');
  if (row.kind === 'html-document') return 'HTML';
  if (row.kind === 'board') return t('driveBoard');
  if (row.kind === 'sheet') return t('driveSheet');
  if (row.kind === 'wishlist') return t('driveWishlist');
  if (row.kind === 'interactive-template') {
    if (row.templateType === 'wishlist') return t('driveWishlist');
    if (row.templateType === 'trello-board') return t('driveBoard');
    if (row.templateType === 'dnd-character') return t('driveSheet');
    return t('interactiveTemplate');
  }
  if (isMarkdownRow(row)) return t('driveDocument');
  return getFileExtension(row.name);
}

function rowSizeLabel(row: ExplorerTableRow): string {
  if (row.sizeBytes === null || row.sizeBytes === undefined) return '—';
  return formatFileSize(row.sizeBytes) || '—';
}

function formatDate(value?: string | null): string {
  return formatFileDateTime(value, locale.value) || '—';
}

function stripLeadingHashes(value: string): string {
  return value.replace(/^#+/, '').trim();
}

function normalizedAlbums(row: ExplorerTableRow): ExplorerAlbumRef[] {
  return (row.albumNames ?? [])
    .map((entry) => {
      const refEntry = typeof entry === 'string' ? { name: entry } : entry;
      const cleanName = stripLeadingHashes(refEntry.name);
      return { ...refEntry, name: cleanName || refEntry.name };
    })
    .filter((entry) => Boolean(entry.name));
}

function compareRows(a: ExplorerTableRow, b: ExplorerTableRow): number {
  const dir = activeSortDir.value === 'asc' ? 1 : -1;
  const col = activeSortCol.value;
  const loc = locale.value === 'ru' ? 'ru' : 'en';

  if (col === 'updatedAt') {
    const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
    const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
    const safeA = Number.isFinite(ta) ? ta : 0;
    const safeB = Number.isFinite(tb) ? tb : 0;
    if (safeA !== safeB) return (safeA - safeB) * dir;
  } else if (col === 'size') {
    const sa = a.sizeBytes ?? -1;
    const sb = b.sizeBytes ?? -1;
    if (sa !== sb) return (sa - sb) * dir;
  } else if (col === 'type') {
    const cmp = rowTypeLabel(a).localeCompare(rowTypeLabel(b), loc);
    if (cmp !== 0) return cmp * dir;
  } else if (col === 'role') {
    const cmp = (a.roleLabel || '').localeCompare(b.roleLabel || '', loc);
    if (cmp !== 0) return cmp * dir;
  } else if (col === 'source') {
    const cmp = (a.sourceLabel || '').localeCompare(b.sourceLabel || '', loc);
    if (cmp !== 0) return cmp * dir;
  } else if (col === 'albums') {
    const ca = a.albumNames?.length ?? 0;
    const cb = b.albumNames?.length ?? 0;
    if (ca !== cb) return (ca - cb) * dir;
  }

  return a.name.localeCompare(b.name, loc, isFolderRow(a) ? { numeric: true, sensitivity: 'base' } : undefined) * dir;
}

const isGrouped = computed(() => Boolean(props.groups));

const sortedRows = computed(() => {
  if (props.groups) return props.groups.flatMap((group) => group.rows);
  const folders: ExplorerTableRow[] = [];
  const files: ExplorerTableRow[] = [];
  for (const row of props.rows) {
    if (isFolderRow(row)) folders.push(row);
    else files.push(row);
  }
  // The dashboard supplies naturally sorted folders until the user chooses a column.
  if (!props.foldersByName) folders.sort(compareRows);
  files.sort(compareRows);
  return [...folders, ...files];
});

type TableEntry =
  | { kind: 'group-head'; key: string; group: ExplorerTableGroup }
  | { kind: 'group-empty'; key: string; group: ExplorerTableGroup }
  | { kind: 'row'; key: string; row: ExplorerTableRow; index: number };

const tableEntries = computed<TableEntry[]>(() => {
  if (!props.groups) {
    return sortedRows.value.map((row, index) => ({ kind: 'row', key: row.key, row, index }));
  }
  const entries: TableEntry[] = [];
  let flatIndex = 0;
  for (const group of props.groups) {
    if (group.title) {
      entries.push({ kind: 'group-head', key: `gh:${group.key}`, group });
    }
    if (!group.rows.length) {
      entries.push({ kind: 'group-empty', key: `ge:${group.key}`, group });
      continue;
    }
    for (const row of group.rows) {
      entries.push({ kind: 'row', key: row.key, row, index: flatIndex++ });
    }
  }
  return entries;
});

function toggleSort(col: ExplorerSortCol): void {
  if (col === 'albums' && props.disableAlbumSort) return;
  let nextDir: ExplorerSortDir = 'asc';
  if (activeSortCol.value === col) {
    nextDir = activeSortDir.value === 'asc' ? 'desc' : 'asc';
  }
  internalSortCol.value = col;
  internalSortDir.value = nextDir;
  emit('update:sort', col, nextDir);
}

function commitSelection(next: string[]): void {
  const unique = [...new Set(next)];
  internalSelected.value = unique;
  emit('update:selectedKeys', unique);
}

const lp = useTouchDragSelect(tableRef, {
  itemSelector: '[data-select-key]',
  getKey: (el) => el.dataset.selectKey ?? null,
  getOrderedKeys: () => sortedRows.value.map((r) => r.key),
  getSelectedKeys: () => effectiveSelected.value,
  setSelectedKeys: (keys) => commitSelection(keys),
  bottomInsetPx: () => (effectiveSelected.value.length > 0 ? 124 : 72),
  onAnchorSelect: (key) => {
    const idx = sortedRows.value.findIndex((r) => r.key === key);
    if (idx >= 0) {
      anchorIdx.value = idx;
      focusIdx.value = idx;
    }
  },
});

function selectRange(fromIdx: number, toIdx: number): void {
  const list = sortedRows.value;
  if (!list.length) return;
  const start = Math.max(0, Math.min(fromIdx, toIdx));
  const end = Math.min(list.length - 1, Math.max(fromIdx, toIdx));
  const keys = list.slice(start, end + 1).map((r) => r.key);
  commitSelection(keys);
}

function onRowPointerEnter(event: PointerEvent, row: ExplorerTableRow): void {
  const el = event.currentTarget as Element | null;
  if (!isPointerAllowedForElement(el, event)) return;
  emit('row-pointerenter', row, el, event);
}

function onRowPointerMove(event: PointerEvent, row: ExplorerTableRow): void {
  const el = event.currentTarget as Element | null;
  if (!isPointerAllowedForElement(el, event)) return;
  emit('row-pointermove', row, el, event);
}

function onRowClick(event: MouseEvent, row: ExplorerTableRow, index: number): void {
  if (lp.consumeSwallowNextClick()) return;
  if ((event.target as HTMLElement | null)?.closest('.exp-row-more-btn, .exp-row-menu-btn, .album-pill, [data-author-contact-trigger], [data-row-actions]')) return;
  if (isTouchInteraction(event)) {
    if (effectiveSelected.value.length === 0) {
      emit('open', row);
    } else {
      const next = new Set(effectiveSelected.value);
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      anchorIdx.value = index;
      focusIdx.value = index;
      commitSelection([...next]);
    }
    return;
  }
  if (event.shiftKey) {
    let anchor = anchorIdx.value;
    if (anchor < 0) {
      const selectedIdx = sortedRows.value.findIndex((r) => selectedSet.value.has(r.key));
      anchor = selectedIdx >= 0 ? selectedIdx : 0;
      anchorIdx.value = anchor;
    }
    focusIdx.value = index;
    selectRange(anchor, index);
    return;
  }
  if (event.ctrlKey || event.metaKey || effectiveSelected.value.length > 1) {
    const next = new Set(effectiveSelected.value);
    if (next.has(row.key)) next.delete(row.key);
    else next.add(row.key);
    anchorIdx.value = index;
    focusIdx.value = index;
    commitSelection([...next]);
    return;
  }
  anchorIdx.value = index;
  focusIdx.value = index;
  if (props.singleClickOpen) {
    if (effectiveSelected.value.length === 0) {
      emit('open', row);
      return;
    }
    const next = new Set(effectiveSelected.value);
    if (next.has(row.key)) next.delete(row.key);
    else next.add(row.key);
    commitSelection([...next]);
    return;
  }
  commitSelection([row.key]);
}

function onRowDblClick(event: MouseEvent, row: ExplorerTableRow): void {
  if ((event.target as HTMLElement | null)?.closest('.exp-row-more-btn, .exp-row-menu-btn, .album-pill, [data-author-contact-trigger], [data-row-actions]')) return;
  if (effectiveSelected.value.length > 1 || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (isTouchInteraction(event) && effectiveSelected.value.length >= 1) return;
  emit('open', row);
}

function onRowContextMenu(event: MouseEvent, row: ExplorerTableRow, index: number): void {
  if (!selectedSet.value.has(row.key)) {
    anchorIdx.value = index;
    focusIdx.value = index;
    commitSelection([row.key]);
  }
  emit('contextmenu', event, row);
}

function onRowMoreClick(event: MouseEvent, row: ExplorerTableRow, index: number): void {
  if (effectiveSelected.value.length > 1) return;
  anchorIdx.value = index;
  focusIdx.value = index;
  commitSelection([row.key]);
  emit('contextmenu', event, row);
}

function onShellContextMenu(event: MouseEvent): void {
  if (!props.allowEmptyContextMenu) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('.exp-row, [data-select-key], button, a, input, textarea, [data-explorer-context-menu]')) return;
  event.preventDefault();
  event.stopPropagation();
  emit('empty-contextmenu', event);
}

function onKeydown(event: KeyboardEvent): void {
  const list = sortedRows.value;
  if (!list.length) return;

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const current = focusIdx.value >= 0 ? focusIdx.value : (event.key === 'ArrowDown' ? -1 : list.length);
    const next = Math.max(0, Math.min(list.length - 1, current + step));
    focusIdx.value = next;

    if (event.shiftKey) {
      if (anchorIdx.value < 0) anchorIdx.value = Math.max(0, current);
      selectRange(anchorIdx.value, next);
    } else {
      anchorIdx.value = next;
      commitSelection([list[next]!.key]);
    }
    return;
  }

  if (event.key === 'Enter') {
    if (effectiveSelected.value.length > 1) return;
    let idx = focusIdx.value;
    if ((idx < 0 || idx >= list.length) && effectiveSelected.value.length === 1) {
      idx = list.findIndex((r) => r.key === effectiveSelected.value[0]);
    }
    if (idx >= 0 && idx < list.length) {
      event.preventDefault();
      emit('open', list[idx]!);
    }
  }
}

function toDragEntry(row: ExplorerTableRow): GroupDragEntry {
  return {
    key: row.key,
    id: row.id,
    kind: row.kind,
    name: row.name,
    folderId: row.folderId,
    path: row.path,
  };
}

function onDragStart(event: DragEvent, row: ExplorerTableRow): void {
  const draggedRows = selectedSet.value.has(row.key) && selectedSet.value.size > 1
    ? sortedRows.value.filter((r) => selectedSet.value.has(r.key))
    : [row];
  startGroupDrag({
    source: props.dragSource,
    items: draggedRows.map(toDragEntry),
  }, event);
}

function onDragMove(event: DragEvent): void {
  if (event.clientX !== 0 || event.clientY !== 0) {
    updateGroupDragPosition(event.clientX, event.clientY);
  }
}

function onDragEnd(): void {
  dragOverKey.value = null;
  endGroupDrag();
}

function resolveGroupDragPayload(event: DragEvent): GroupDragPayload | null {
  const raw = activeDrag.value ?? readGroupDragFromEvent(event);
  if (!raw) return null;
  return {
    source: raw.source,
    items: raw.items.map((item) => ({ ...item })),
    keys: [...raw.keys],
    count: raw.count,
  };
}

function onRowDragOver(event: DragEvent, row: ExplorerTableRow): void {
  if (!isFolderRow(row)) return;
  const groupPayload = resolveGroupDragPayload(event);
  if (groupPayload) {
    if (groupPayload.keys.includes(row.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    dragOverKey.value = row.key;
    return;
  }
  if (!activeDrag.value && hasDataTransferFiles(event)) {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    dragOverKey.value = row.key;
  }
}

function onRowDragLeave(event: DragEvent, row: ExplorerTableRow): void {
  const current = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (current && related && current.contains(related)) return;
  if (dragOverKey.value === row.key) {
    dragOverKey.value = null;
  }
}

function onRowDrop(event: DragEvent, row: ExplorerTableRow): void {
  if (!isFolderRow(row)) return;
  if (dragOverKey.value === row.key) {
    dragOverKey.value = null;
  }
  const payload = resolveGroupDragPayload(event);
  if (payload) {
    event.preventDefault();
    event.stopPropagation();
    if (!payload.keys.includes(row.key)) {
      emit('drop-on-folder', row, payload);
    }
    endGroupDrag();
    return;
  }
  if (!activeDrag.value && hasDataTransferFiles(event)) {
    event.preventDefault();
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length > 0) {
      event.stopPropagation();
      emit('drop-external-files', { folderId: row.id, files });
    }
  }
}
</script>

<style scoped>
.exp-table-shell {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--ui-glass-card-bg, var(--ui-surface-subtle));
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  box-shadow: var(--ui-glass-card-shadow, none);
  padding: 6px 8px 10px;
  outline: none;
}
.exp-table-head,
.exp-row {
  display: grid;
  grid-template-columns: minmax(136px, 2.5fr) minmax(84px, 1.05fr) minmax(58px, 0.72fr) minmax(58px, 0.65fr) minmax(72px, 0.88fr) minmax(86px, 1.15fr);
  min-width: 542px;
  box-sizing: border-box;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
}
.exp-table-shell.hide-source .exp-table-head,
.exp-table-shell.hide-source .exp-row {
  grid-template-columns: minmax(136px, 2.6fr) minmax(84px, 1.05fr) minmax(58px, 0.72fr) minmax(58px, 0.65fr) minmax(86px, 1.15fr);
  min-width: 464px;
}
.exp-table-shell.hide-albums .exp-table-head,
.exp-table-shell.hide-albums .exp-row {
  grid-template-columns: minmax(136px, 2.6fr) minmax(84px, 1.05fr) minmax(58px, 0.72fr) minmax(58px, 0.65fr) minmax(72px, 0.88fr);
  min-width: 450px;
}
.exp-table-shell.hide-source.hide-albums .exp-table-head,
.exp-table-shell.hide-source.hide-albums .exp-row {
  grid-template-columns: minmax(136px, 2.7fr) minmax(84px, 1.05fr) minmax(58px, 0.72fr) minmax(58px, 0.65fr);
  min-width: 372px;
}
.exp-table-shell.has-custom-cols .exp-table-head,
.exp-table-shell.has-custom-cols .exp-row {
  grid-template-columns: var(--exp-custom-cols);
  min-width: var(--exp-custom-min-w);
}
.exp-col-actions-head {
  display: block;
}
.exp-row-actions-cell {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  min-width: 0;
}

.exp-table-head {
  height: 30px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  color: var(--explorer-muted, var(--ui-text-muted));
  font-size: 11.5px;
  font-weight: 500;
  user-select: none;
}

.col-sort-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  border: 0;
  background: transparent;
  text-align: left;
  color: var(--explorer-muted, var(--ui-text-muted));
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  padding: 3px 5px;
  margin-left: -5px;
  border-radius: 6px;
  cursor: pointer;
}
.col-sort-btn > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.col-sort-btn:hover:not(:disabled) {
  color: var(--ui-text);
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
}
.col-sort-btn:disabled,
.col-sort-btn.is-disabled {
  cursor: default;
  opacity: 0.72;
}
.col-sort-btn.active {
  color: var(--ui-glass-accent-text, var(--color-brands));
  font-weight: 600;
}
.exp-sort-arrow {
  flex: none;
  font-size: 10px;
  line-height: 1;
}

.exp-row {
  position: relative;
  height: 34px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--ui-text);
  cursor: pointer;
  user-select: none;
  border: 1px solid transparent;
  transition: background-color 0.08s ease, border-color 0.08s ease;
}
.exp-row-more-btn {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 7px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-surface-solid);
  color: var(--ui-text-secondary);
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}
.exp-row:hover .exp-row-more-btn,
.exp-row:focus-within .exp-row-more-btn,
.exp-row.selected .exp-row-more-btn {
  opacity: 1;
  pointer-events: auto;
}
.exp-row-more-btn:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  color: var(--ui-text);
}
.exp-row-more-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
  opacity: 1;
  pointer-events: auto;
}
@media (prefers-reduced-motion: reduce) {
  .exp-row,
  .exp-row-more-btn {
    transition: none;
  }
}
.exp-row:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  box-shadow: var(--ui-glass-inset-highlight, none);
}
.exp-row.selected {
  background: var(--ui-glass-accent-tint, transparent), var(--ui-glass-accent-bg, color-mix(in srgb, var(--color-brands) 16%, transparent));
  border-color: var(--ui-glass-accent-border, var(--color-brands));
  box-shadow: var(--ui-glass-accent-shadow, none);
}
.exp-row.kbd-focus:not(.selected) {
  border-color: var(--ui-glass-accent-border, var(--color-brands));
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
}
.exp-row.drag-over {
  background: var(--ui-glass-accent-bg, color-mix(in srgb, var(--color-brands) 16%, transparent));
  border-color: var(--ui-glass-accent-border, var(--color-brands));
}
.exp-row.is-dragging-group {
  opacity: 0.45;
}

.exp-name-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding-right: 8px;
}
.exp-row-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  color: var(--ui-text-secondary);
}
.exp-folder-icon {
  color: var(--ui-accent-strong, var(--color-brands));
}
.exp-name-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.exp-cell {
  min-width: 0;
  color: var(--ui-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.exp-cell.muted {
  color: var(--ui-text-muted);
}
.exp-tags-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow: hidden;
  min-width: 0;
}
.album-pill {
  display: inline-block;
  max-width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 1px 7px;
  border-radius: 999px;
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  background: color-mix(in srgb, var(--tag-c, var(--color-brands, #44cf6e)) 15%, transparent);
  color: var(--ui-glass-accent-text, var(--ui-text));
  border: 1px solid color-mix(in srgb, var(--tag-c, var(--color-brands, #44cf6e)) 40%, transparent);
  white-space: nowrap;
  cursor: pointer;
}
.album-pill.inherited {
  opacity: 0.68;
  border-style: dashed;
}
.exp-table-shell.is-grouped .exp-table-head {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--ui-glass-card-bg, var(--ui-surface));
}
.exp-group-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 14px 8px 4px;
  color: var(--ui-text);
  font-size: 13px;
  font-weight: 700;
}
.exp-group-empty {
  padding: 4px 8px 10px;
  color: var(--ui-text-muted);
  font-size: 12.5px;
}
.exp-group-count {
  color: var(--ui-text-muted);
  font-size: 11.5px;
  font-weight: 500;
}
.exp-table-empty {
  padding: 28px 16px;
  text-align: center;
  color: var(--ui-text-muted);
  font-size: 13px;
}

@media (max-width: 768px), (pointer: coarse) {
  .exp-table-head {
    padding-right: 44px;
  }
  .exp-row {
    min-height: 44px;
    padding-right: 44px;
    -webkit-touch-callout: none;
    user-select: none;
  }
  .exp-row-more-btn {
    opacity: 1;
    pointer-events: auto;
    width: 44px;
    height: 44px;
    right: 0;
    border-color: transparent;
    background: transparent;
  }
}

@media (max-width: 720px) {
  .exp-table-shell .exp-table-head,
  .exp-table-shell .exp-row,
  .exp-table-shell.hide-source .exp-table-head,
  .exp-table-shell.hide-source .exp-row,
  .exp-table-shell.hide-albums .exp-table-head,
  .exp-table-shell.hide-albums .exp-row,
  .exp-table-shell.hide-source.hide-albums .exp-table-head,
  .exp-table-shell.hide-source.hide-albums .exp-row {
    grid-template-columns: minmax(0, 1fr) 74px;
    min-width: 0;
  }
  .exp-table-shell.has-custom-cols .exp-table-head,
  .exp-table-shell.has-custom-cols .exp-row {
    grid-template-columns: minmax(0, 1fr) auto;
    min-width: 0;
  }
  .exp-table-shell .col-hide-sm {
    display: none;
  }
}
</style>

<style>
@media (max-width: 720px) {
  .is-android-app:not(.is-phone-web) .exp-table-shell .exp-table-head,
  .is-android-app:not(.is-phone-web) .exp-table-shell .exp-row {
    grid-template-columns: minmax(0, 1fr) 74px !important;
    min-width: 0 !important;
  }
  .is-android-app:not(.is-phone-web) .exp-table-shell.has-custom-cols .exp-table-head,
  .is-android-app:not(.is-phone-web) .exp-table-shell.has-custom-cols .exp-row {
    grid-template-columns: minmax(0, 1fr) auto !important;
    min-width: 0 !important;
  }
  .is-android-app:not(.is-phone-web) .exp-table-shell .col-hide-sm {
    display: none !important;
  }
  .is-android-app:not(.is-phone-web) .exp-table-shell .exp-row {
    height: auto;
    min-height: 44px;
    padding-block: 4px;
  }
}
</style>
