<template>
  <div v-if="items.length" class="dashboard-recents-layout" :class="recentViewMode === 'grid' ? 'dashboard-recents-grid q-tile-grid' : 'dashboard-recents-list'" :aria-label="t('recentResources')" data-recent-layout>
    <div
      v-for="item in items"
      :key="`${item.type}-${item.id}`"
      v-file-info="hoverInfoOf(item)"
      role="button"
      tabindex="0"
      v-bind="fileAccent(item.type, item.id)"
      :data-select-key="isLoggedIn ? selectionKey(item) : undefined"
      :data-selected="isSelected(item) || undefined"
      :draggable="(isLoggedIn && !isCoarse) || undefined"
      class="dashboard-recent-card"
      :data-winter-snowdrift="recentViewMode === 'grid' ? '' : undefined"
      :class="{ 'q-tile': recentViewMode === 'grid', 'is-dragging-group': Boolean(dnd.activeDrag.value?.keys.includes(selectionKey(item))) }"
      @click="onCardClick($event, item)"
      @dblclick.stop="emit('open', item)"
      @keydown.enter.self.prevent="emit('open', item)"
      @contextmenu.prevent.stop="emit('contextmenu', $event, item)"
      @dragstart="onDragStart($event, item)"
      @drag="onDragMove"
      @dragend="onDragEnd"
    >
      <TileBody v-if="recentViewMode === 'grid'" :kind="item.type" :template-type="item.templateType" :name="displayRecentTitle(item)">
        <template #page>
          <FormatPreview
            v-if="item.type === 'drive-file' || item.type === 'file'"
            :name="item.title || ''"
            :kind="isMarkdownFile({ name: item.title || '' }) ? 'text-document' : 'file'"
          />
          <ResourceThumb
            v-else
            :kind="item.type"
            :id="item.id"
            :version="item.updatedAt || undefined"
            :title="displayRecentTitle(item)"
            :template-type="item.templateType"
          />
        </template>
        <template #icon>
          <FileTypeIcon v-if="(item.type === 'drive-file' || item.type === 'file') && !isMarkdownFile({ name: item.title || '' })" :name="item.title || ''" :size="15" />
          <ResourceIcon v-else :kind="item.type === 'drive-file' || item.type === 'file' ? 'text-document' : item.type" :template-type="item.templateType" :size="15" :data-resource-icon="item.type" />
        </template>
        <template #name>
          <span class="q-tile-text dashboard-recent-title" :title="displayRecentTitle(item)">{{ displayRecentTitle(item) }}</span>
        </template>
        <template #meta>
          <span data-tile-date>{{ openedDate(item) }}</span>
        </template>
      </TileBody>
      <template v-else>
        <FileTypeIcon v-if="(item.type === 'drive-file' || item.type === 'file') && !isMarkdownFile({ name: item.title || '' })" :name="item.title || ''" :size="16" aria-hidden="true" />
        <ResourceIcon v-else :kind="item.type === 'drive-file' || item.type === 'file' ? 'text-document' : item.type" :template-type="item.templateType" :data-resource-icon="item.type" aria-hidden="true" />
        <span class="dashboard-recent-title">{{ displayRecentTitle(item) }}</span>
        <span class="dashboard-recent-info">
          <span v-if="folderPath(item)" class="dashboard-recent-path" :title="folderPath(item) || undefined" data-recent-folder-path><Folder :size="12" aria-hidden="true" /><span class="dashboard-recent-path-name">{{ folderPath(item) }}</span></span>
          <span class="dashboard-recent-meta">{{ formatOpenedAt(item.openedAt) }}</span>
          <span class="dashboard-recent-meta-mobile">{{ formatMobileDate(new Date(item.openedAt).toISOString()) }}</span>
        </span>
      </template>
      <button
        type="button"
        class="card-manage"
        :title="t('groupActions')"
        :aria-label="t('groupActions')"
        @pointerdown.stop
        @click.stop="emit('contextmenu', $event, item)"
      >⋯</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Folder } from '@lucide/vue';
import ResourceIcon from '../ResourceIcon.vue';
import FileTypeIcon from './FileTypeIcon.vue';
import FormatPreview from './FormatPreview.vue';
import ResourceThumb from './ResourceThumb.vue';
import TileBody from './TileBody.vue';
import { shortDate } from '../../dashboard/tile-meta';
import { useExplorerGroupDnd, type GroupDragEntry } from '../../composables/useExplorerGroupDnd';
import { resourceTypeLabel } from '../../composables/useExplorerWorkspaceHelpers';
import { useFileAccent } from '../../composables/useFileFrequency';
import { useI18n } from '../../composables/useI18n';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import { formatFileDateTime } from '../../dashboard/file-info';
import { displayFileName, isMarkdownFile } from '../../dashboard/thumb-kinds';
import { vFileInfo, type FileInfo } from '../../directives/fileInfo';

type RecentResourceItem = any;

const props = withDefaults(defineProps<{
  items: RecentResourceItem[];
  recentViewMode: 'grid' | 'list';
  isLoggedIn: boolean;
  hasSelection?: boolean;
  selectionKey: (item: any) => string;
  isSelected: (item: any) => boolean;
  folderPath: (item: any) => string | null;
  formatOpenedAt: (value: number) => string;
  formatMobileDate: (value: string) => string;
}>(), {
  hasSelection: false,
});

const emit = defineEmits<{ open: [item: RecentResourceItem]; toggle: [item: RecentResourceItem]; contextmenu: [event: MouseEvent, item: RecentResourceItem] }>();
const { t, locale } = useI18n();
const fileAccent = useFileAccent();

const dnd = useExplorerGroupDnd();
const { isCoarse } = useTouchDevice();

function displayRecentTitle(item: RecentResourceItem): string {
  const raw = item.title || '';
  if (!raw) return t('untitled');
  if ((item.type === 'drive-file' || item.type === 'file') && isMarkdownFile({ name: raw })) {
    return displayFileName(raw);
  }
  return raw;
}

const openedDate = (item: RecentResourceItem) =>
  (item.openedAt ? shortDate(new Date(item.openedAt).toISOString(), locale.value) : '');

function onCardClick(event: MouseEvent, item: RecentResourceItem): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
  if (isTouchInteraction(event)) {
    event.stopPropagation();
    if (!props.hasSelection) emit('open', item);
    else emit('toggle', item);
  }
}

function hoverInfoOf(item: RecentResourceItem): FileInfo {
  const rawDate = item.updatedAt || (item.openedAt ? new Date(item.openedAt).toISOString() : null);
  const modified = formatFileDateTime(rawDate, locale.value) || props.formatOpenedAt(item.openedAt);
  return {
    title: item.title || t('untitled'),
    rows: [
      [t('fileInfoType'), resourceTypeLabel(item.type, t, item.templateType)],
      [t('fileInfoModified'), modified],
      [t('driveFolder'), props.folderPath(item)],
    ],
  };
}

function toDragEntry(item: RecentResourceItem): GroupDragEntry {
  return {
    key: props.selectionKey(item),
    id: item.id,
    kind: item.type,
    name: item.title || t('untitled'),
    folderId: item.folderId ?? null,
  };
}

function onDragStart(event: DragEvent, item: RecentResourceItem): void {
  if (!props.isLoggedIn) return;
  const dragged = props.isSelected(item)
    ? props.items.filter((candidate) => props.isSelected(candidate))
    : [item];
  dnd.startGroupDrag({
    source: 'explorer',
    items: (dragged.length ? dragged : [item]).map(toDragEntry),
  }, event);
}

function onDragMove(event: DragEvent): void {
  if (event.clientX || event.clientY) {
    dnd.updateGroupDragPosition(event.clientX, event.clientY);
  }
}

function onDragEnd(): void {
  dnd.endGroupDrag();
}
</script>

<style scoped>
.dashboard-recent-card {
  position: relative;
}
/* Older card rules clamp the title to two lines; a tile has one. */
.q-tile .dashboard-recent-title {
  display: block;
  font-size: inherit;
  line-height: inherit;
  white-space: nowrap;
}
.dashboard-recent-card .card-manage {
  top: 6px;
  right: 6px;
}
@media (hover: hover) and (pointer: fine) {
  .dashboard-recent-card:not(:hover):not(:focus-within) .card-manage {
    opacity: 0;
  }
}
@media (max-width: 768px), (pointer: coarse) {
  .dashboard-recent-card {
    -webkit-touch-callout: none;
    user-select: none;
  }
  .dashboard-recents-list .dashboard-recent-card {
    padding-right: 44px;
  }
  .dashboard-recent-card .card-manage {
    opacity: 1;
    width: 44px;
    height: 44px;
    top: 2px;
    right: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
}
</style>
