<template>
  <div v-if="subfolders.length" class="dash-grid q-tile-grid">
    <div
      v-for="child in subfolders"
      :key="'subfolder-' + child.id"
      role="button"
      tabindex="0"
      class="q-tile subfolder-card"
      v-file-info="hoverInfoOf(child)"
      v-bind="folderAccent?.(child.id)"
      data-winter-snowdrift
      :data-select-key="'folder:' + child.id"
      :data-selected="selectedKeys?.includes('folder:' + child.id) || undefined"
      :class="{
        'is-dragging-group': Boolean(dnd.activeDrag.value?.keys.includes('folder:' + child.id)),
        'is-drop-target': dropTargetFolderId === child.id,
      }"
      :draggable="(isOwner && !isCoarse) || undefined"
      @click="onSubfolderClick($event, child.id)"
      @dblclick.stop="onSubfolderDblClick($event, child.id)"
      @keydown.enter.self.prevent="onSubfolderEnter(child.id)"
      @contextmenu.prevent.stop="emit('contextmenu', $event, child)"
      @dragstart="onSubfolderDragStart($event, child)"
      @drag="onSubfolderDragMove"
      @dragend="onSubfolderDragEnd"
      @dragover="onSubfolderDragOver($event, child)"
      @dragleave="onSubfolderDragLeave($event, child)"
      @drop="onSubfolderDrop($event, child)"
    >
      <TileBody kind="folder" :name="child.name" :cover-urls="coversOf(child.id)" :meta="metaOf(child)" />
      <button
        type="button"
        class="card-manage subfolder-card-menu"
        :title="t('groupActions')"
        :aria-label="t('groupActions')"
        :data-subfolder-menu="child.id"
        @pointerdown.stop
        @click.stop="emit('contextmenu', $event, child)"
      >⋯</button>
    </div>
  </div>
  <div v-if="activeFolderEmpty && (hasActiveFilter || !isOwner)" class="dash-empty" data-folder-empty>
    {{ hasActiveFilter ? t('noFilterMatches') : t('noFolderItems') }}
    <button v-if="hasActiveFilter" type="button" class="dash-empty-reset" data-reset-filters @click.stop="emit('reset')">{{ t('resetFilters') }}</button>
  </div>
  <div class="dash-grid q-tile-grid">
    <button v-if="activeFolderEmpty && !hasActiveFilter && isOwner" type="button" class="dashboard-add-tile" data-winter-snowdrift data-feed-add="folder" data-folder-empty @click.stop="emit('add')">
      <span class="dashboard-add-tile-label"><Plus :size="18" aria-hidden="true" />{{ t('add') }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { Plus } from '@lucide/vue';
import { hasDataTransferFiles } from '../../composables/useDriveDropzone';
import TileBody from './TileBody.vue';
import { useFolderCovers } from '../../composables/useFolderCovers';
import { formatFileDateTime } from '../../dashboard/file-info';
import { joinFacts, shortDate, objectsCount } from '../../dashboard/tile-meta';
import { vFileInfo, type FileInfo } from '../../directives/fileInfo';
import { useExplorerGroupDnd, type GroupDragEntry, type GroupDragPayload } from '../../composables/useExplorerGroupDnd';
import { useI18n } from '../../composables/useI18n';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import { isFolderWritable } from '../../dashboard/folder-paths';

type SubfolderItem = { id: string; name: string; role?: string | null; count?: number | string; latest?: string | null };

const props = withDefaults(defineProps<{
  subfolders: SubfolderItem[];
  folderAccent?: (id: string) => Record<string, unknown>;
  activeFolderEmpty: boolean;
  hasActiveFilter: boolean;
  isOwner: boolean;
  canAcceptFiles?: boolean;
  formatDate: (value: string) => string;
  selectedKeys?: readonly string[];
  buildGroupDragEntries?: (keys: readonly string[]) => GroupDragEntry[];
}>(), {
  canAcceptFiles: undefined,
});
const emit = defineEmits<{
  select: [id: string];
  'select-item': [id: string, event: MouseEvent];
  reset: [];
  add: [];
  contextmenu: [event: MouseEvent, folder: SubfolderItem];
  'drop-external-files': [payload: { folderId: string; files: File[] }];
  'drop-on-folder': [folderId: string, payload: GroupDragPayload];
}>();
const { t, locale } = useI18n();
const { load: loadCovers, coversOf } = useFolderCovers();
watch(() => props.subfolders.map((folder) => folder.id), (ids) => loadCovers(ids), { immediate: true });

const metaOf = (folder: SubfolderItem) => joinFacts(
  folder.count ? objectsCount(Number(folder.count), t, locale.value) : t('emptyFolder'),
  shortDate(folder.latest, locale.value),
);
const hoverInfoOf = (folder: SubfolderItem): FileInfo => ({
  title: folder.name,
  rows: [
    [t('fileInfoType'), t('driveFolder')],
    [t('fileInfoModified'), formatFileDateTime(folder.latest, locale.value)],
  ],
});
const { isCoarse } = useTouchDevice();
const dnd = useExplorerGroupDnd();
const dropTargetFolderId = ref<string | null>(null);

function onSubfolderClick(event: MouseEvent, folderId: string): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
  const selectedCount = props.selectedKeys?.length ?? 0;
  if (isTouchInteraction(event)) {
    if (selectedCount === 0) {
      emit('select', folderId);
    } else {
      emit('select-item', folderId, event);
    }
    return;
  }
  emit('select-item', folderId, event);
}

function onSubfolderDblClick(event: MouseEvent, folderId: string): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
  const selectedCount = props.selectedKeys?.length ?? 0;
  if (selectedCount > 1 || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (isTouchInteraction(event) && selectedCount >= 1) return;
  emit('select', folderId);
}

function onSubfolderEnter(folderId: string): void {
  if ((props.selectedKeys?.length ?? 0) > 1) return;
  emit('select', folderId);
}

function singleFolderEntry(child: { id: string; name: string }): GroupDragEntry {
  return {
    key: 'folder:' + child.id,
    id: child.id,
    kind: 'folder',
    name: child.name,
    folderId: child.id,
  };
}

function onSubfolderDragStart(event: DragEvent, child: { id: string; name: string }): void {
  if (!props.isOwner) return;
  const key = 'folder:' + child.id;
  let entries: GroupDragEntry[];
  if (props.selectedKeys?.includes(key) && props.selectedKeys.length > 1) {
    if (props.buildGroupDragEntries) {
      entries = props.buildGroupDragEntries(props.selectedKeys);
    } else {
      const selectedSet = new Set(props.selectedKeys);
      entries = props.subfolders
        .filter((f) => selectedSet.has('folder:' + f.id))
        .map((f) => singleFolderEntry(f));
    }
    if (!entries.length) {
      entries = [singleFolderEntry(child)];
    }
  } else {
    entries = [singleFolderEntry(child)];
  }
  dnd.startGroupDrag(
    {
      source: 'explorer',
      items: entries,
    },
    event,
  );
}

function onSubfolderDragMove(event: DragEvent): void {
  if (event.clientX || event.clientY) {
    dnd.updateGroupDragPosition(event.clientX, event.clientY);
  }
}

function onSubfolderDragEnd(): void {
  dropTargetFolderId.value = null;
  dnd.endGroupDrag();
}

function resolveGroupDragPayload(event: DragEvent): GroupDragPayload | null {
  const raw = dnd.activeDrag.value ?? dnd.readGroupDragFromEvent(event);
  if (!raw) return null;
  return {
    source: raw.source,
    items: raw.items.map((item) => ({ ...item })),
    keys: [...raw.keys],
    count: raw.count,
  };
}

function canAcceptExternalFiles(child: SubfolderItem): boolean {
  if (child.role != null) return isFolderWritable(child);
  return props.canAcceptFiles ?? props.isOwner;
}

function onSubfolderDragOver(event: DragEvent, child: SubfolderItem): void {
  const groupPayload = resolveGroupDragPayload(event);
  if (groupPayload) {
    if (groupPayload.keys.includes('folder:' + child.id)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    dropTargetFolderId.value = child.id;
    return;
  }
  if (canAcceptExternalFiles(child) && !dnd.activeDrag.value && hasDataTransferFiles(event)) {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    dropTargetFolderId.value = child.id;
  }
}

function onSubfolderDragLeave(event: DragEvent, child: SubfolderItem): void {
  const current = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (current && related && current.contains(related)) return;
  if (dropTargetFolderId.value === child.id) {
    dropTargetFolderId.value = null;
  }
}

function onSubfolderDrop(event: DragEvent, child: SubfolderItem): void {
  if (dropTargetFolderId.value === child.id) {
    dropTargetFolderId.value = null;
  }
  const groupPayload = resolveGroupDragPayload(event);
  if (groupPayload) {
    event.preventDefault();
    event.stopPropagation();
    if (!groupPayload.keys.includes('folder:' + child.id)) {
      emit('drop-on-folder', child.id, groupPayload);
    }
    dnd.endGroupDrag();
    return;
  }
  if (canAcceptExternalFiles(child) && !dnd.activeDrag.value && hasDataTransferFiles(event)) {
    event.preventDefault();
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length > 0) {
      event.stopPropagation();
      emit('drop-external-files', { folderId: child.id, files });
    }
  }
}
</script>

<style scoped>
@media (hover: hover) and (pointer: fine) {
  .subfolder-card:not(:hover):not(:focus-within) .subfolder-card-menu {
    opacity: 0;
  }
}
@media (max-width: 768px), (pointer: coarse) {
  .subfolder-card {
    -webkit-touch-callout: none;
    user-select: none;
  }
  .subfolder-card-menu {
    opacity: 1;
  }
}
</style>
