<template>
  <template v-for="item in items" :key="`${scope}-${item.type}-${item.id}`">
    <div
      v-if="item.type === 'canvas'"
      v-bind="fileAccent(item.type, item.id)"
      :data-select-key="isLoggedIn ? selectionKey(item) : undefined"
      :data-selected="isSelected(item) || undefined"
      :draggable="(isLoggedIn && !isCoarse) || undefined"
      class="q-tile canvas-card"
      v-file-info="hoverInfoOf(item)"
      data-winter-snowdrift
      :class="{ 'is-dragging-group': Boolean(dnd.activeDrag.value?.keys.includes(selectionKey(item))) }"
      tabindex="0"
      @click="onCardClick($event, () => emit('open-canvas', item.slug || item.id))"
      @dblclick="onCardDblClick($event, () => emit('open-canvas', item.slug || item.id))"
      @keydown.enter.prevent="onCardEnter($event, () => emit('open-canvas', item.slug || item.id))"
      @contextmenu.prevent.stop="emit('contextmenu', $event, item)"
      @dragstart="onDragStart($event, item)"
      @drag="onDragMove"
      @dragend="onDragEnd"
    >
      <TileBody kind="canvas" :name="item.title || t('untitled')">
        <template #page>
          <ResourceThumb :kind="item.type" :id="item.id" :version="item.updatedAt" :title="item.title || t('untitled')" />
        </template>
        <template #icon>
          <ResourceIcon kind="canvas" :size="15" data-resource-icon="canvas" :aria-label="t('canvas')" />
        </template>
        <template #meta>
          <span v-if="scope === 'shared' || item.allowPublicEdit" class="badge q-tile-badge" :class="scope === 'shared' ? 'badge-shared' : 'badge-public'">{{ scope === 'shared' ? item.role : t('publicEditShort') }}</span>
          <span data-tile-date>{{ shortDate(item.updatedAt, locale) }}</span>
        </template>
      </TileBody>
      <button v-if="!isMultiSelected" class="card-manage" :data-menu-trigger="menuId(item)" @pointerdown.stop @click.stop="onManageClick($event, item)" :title="t('groupActions')" :disabled="isBusy">⋯</button>
      <DashboardResourceMenu
        v-if="openMenuCanvasId === menuId(item) && !isMultiSelected"
        :actions="resourceActions(item, scope)"
        :disabled="isBusy"
        :menu-id="menuId(item)"
        :menu-style="cardMenuStyle"
        @select="emit('select-action', item, $event)"
      />
    </div>

    <article
      v-else-if="item.type === 'html-document'"
      v-bind="fileAccent(item.type, item.id)"
      :data-select-key="isLoggedIn ? selectionKey(item) : undefined"
      :data-selected="isSelected(item) || undefined"
      :draggable="(isLoggedIn && !isCoarse) || undefined"
      class="q-tile canvas-card html-doc-card"
      v-file-info="hoverInfoOf(item)"
      data-winter-snowdrift
      :class="{ 'is-dragging-group': Boolean(dnd.activeDrag.value?.keys.includes(selectionKey(item))) }"
      tabindex="0"
      @click="onCardClick($event, () => emit('open-html', item.slug || item.id))"
      @dblclick="onCardDblClick($event, () => emit('open-html', item.slug || item.id))"
      @keydown.enter.prevent="onCardEnter($event, () => emit('open-html', item.slug || item.id))"
      @contextmenu.prevent.stop="emit('contextmenu', $event, item)"
      @dragstart="onDragStart($event, item)"
      @drag="onDragMove"
      @dragend="onDragEnd"
    >
      <TileBody kind="html-document" :name="item.title || t('untitledHtml')">
        <template #page>
          <ResourceThumb :kind="item.type" :id="item.id" :version="item.updatedAt" :title="item.title || t('untitledHtml')" />
        </template>
        <template #icon>
          <ResourceIcon kind="html-document" :size="15" data-resource-icon="html-document" :aria-label="t('htmlDocument')" />
        </template>
        <template #meta>
          <span v-if="scope === 'shared'" class="badge badge-shared q-tile-badge">{{ item.role || t('sharedWithMe') }}</span>
          <span data-tile-date>{{ shortDate(item.updatedAt, locale) }}</span>
        </template>
      </TileBody>
      <button v-if="!isMultiSelected" class="card-manage" :data-menu-trigger="menuId(item)" @pointerdown.stop @click.stop="onManageClick($event, item)" :title="t('groupActions')" :disabled="isBusy">⋯</button>
      <DashboardResourceMenu
        v-if="openMenuCanvasId === menuId(item) && !isMultiSelected"
        :actions="resourceActions(item, scope)"
        :disabled="isBusy"
        :menu-id="menuId(item)"
        :menu-style="cardMenuStyle"
        @select="emit('select-action', item, $event)"
      />
    </article>

    <article
      v-else
      v-bind="fileAccent(item.type, item.id)"
      :data-select-key="isLoggedIn ? selectionKey(item) : undefined"
      :data-selected="isSelected(item) || undefined"
      :draggable="(isLoggedIn && !isCoarse) || undefined"
      class="q-tile canvas-card html-doc-card"
      v-file-info="hoverInfoOf(item)"
      data-winter-snowdrift
      :class="{ 'is-dragging-group': Boolean(dnd.activeDrag.value?.keys.includes(selectionKey(item))) }"
      tabindex="0"
      @click="onCardClick($event, () => emit('open-text', item.slug || item.id))"
      @dblclick="onCardDblClick($event, () => emit('open-text', item.slug || item.id))"
      @keydown.enter.prevent="onCardEnter($event, () => emit('open-text', item.slug || item.id))"
      @contextmenu.prevent.stop="emit('contextmenu', $event, item)"
      @dragstart="onDragStart($event, item)"
      @drag="onDragMove"
      @dragend="onDragEnd"
    >
      <TileBody kind="text-document" :name="item.title || t('untitledDocument')">
        <template #page>
          <ResourceThumb :kind="item.type" :id="item.id" :version="item.updatedAt" :title="item.title || t('untitledDocument')" />
        </template>
        <template #icon>
          <ResourceIcon kind="text-document" :size="15" data-resource-icon="text-document" :aria-label="t('document')" />
        </template>
        <template #meta>
          <span v-if="scope === 'shared'" class="badge badge-shared q-tile-badge">{{ item.role || t('sharedWithMe') }}</span>
          <span data-tile-date>{{ shortDate(item.updatedAt, locale) }}</span>
        </template>
      </TileBody>
      <button v-if="!isMultiSelected" class="card-manage" :data-menu-trigger="menuId(item)" @pointerdown.stop @click.stop="onManageClick($event, item)" :title="t('groupActions')" :disabled="isBusy">⋯</button>
      <DashboardResourceMenu
        v-if="openMenuCanvasId === menuId(item) && !isMultiSelected"
        :actions="resourceActions(item, scope)"
        :disabled="isBusy"
        :menu-id="menuId(item)"
        :menu-style="cardMenuStyle"
        @select="emit('select-action', item, $event)"
      />
    </article>
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useExplorerGroupDnd, type GroupDragEntry } from '../../composables/useExplorerGroupDnd';
import { useFileAccent } from '../../composables/useFileFrequency';
import { useI18n } from '../../composables/useI18n';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import DashboardResourceMenu from './DashboardResourceMenu.vue';
import ResourceThumb from './ResourceThumb.vue';
import ResourceIcon from '../ResourceIcon.vue';
import TileBody from './TileBody.vue';
import { resourceTypeLabel } from '../../composables/useExplorerWorkspaceHelpers';
import { formatFileDateTime } from '../../dashboard/file-info';
import { shortDate } from '../../dashboard/tile-meta';
import { vFileInfo, type FileInfo } from '../../directives/fileInfo';
import type { DashboardResourceAction, DashboardResourceActionItem } from './resource-card.types';

type FeedResourceItem = any;

const props = defineProps<{
  items: FeedResourceItem[];
  scope: 'shared' | 'public';
  isLoggedIn: boolean;
  isBusy: boolean;
  openMenuCanvasId: string;
  cardMenuStyle: Record<string, string> | null;
  selectionKey: (item: any) => string;
  isSelected: (item: any) => boolean;
  cardFolderPath: (item: any) => string;
  formatDate: (value: string) => string;
  resourceActions: (item: any, scope: 'shared' | 'public') => DashboardResourceActionItem[];
  selectedKeys?: readonly string[];
  selectedCount?: number;
}>();

const emit = defineEmits<{
  'open-canvas': [id: string];
  'open-html': [id: string];
  'open-text': [id: string];
  'toggle-selected': [key: string];
  'toggle-menu': [id: string, event: Event];
  'open-context-menu': [payload: { event: MouseEvent; item: FeedResourceItem }];
  'select-action': [item: any, action: DashboardResourceAction];
  'contextmenu': [event: MouseEvent, item: FeedResourceItem];
}>();

const { t, locale } = useI18n();
const fileAccent = useFileAccent();

const { isCoarse } = useTouchDevice();
const dnd = useExplorerGroupDnd();
const menuId = (item: any) => `${props.scope}:${item.type}:${item.id}`;
const isMultiSelected = computed(() => {
  const count = props.selectedCount ?? props.selectedKeys?.length ?? 0;
  return count > 1;
});

function stripTagPrefix(name: string): string {
  return name.replace(/^#+/, '');
}

function hoverInfoOf(item: FeedResourceItem): FileInfo {
  return {
    title: item.title || t('untitled'),
    rows: [
      [t('fileInfoType'), resourceTypeLabel(item.type, t)],
      [t('fileInfoModified'), formatFileDateTime(item.updatedAt, locale.value) || props.formatDate(item.updatedAt)],
      [t('driveFolder'), props.cardFolderPath(item)],
      [t('tags'), item.tags?.map((tag: { name: string }) => stripTagPrefix(tag.name)).join(', ')],
    ],
  };
}

function onManageClick(event: MouseEvent, item: FeedResourceItem): void {
  emit('open-context-menu', { event, item });
  emit('toggle-menu', menuId(item), event);
}

function onCardClick(event: MouseEvent, openFn: () => void): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  if (isTouchInteraction(event)) openFn();
}

function onCardDblClick(event: MouseEvent, openFn: () => void): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  openFn();
}

function onCardEnter(event: KeyboardEvent, openFn: () => void): void {
  if ((event.target as HTMLElement | null)?.closest('button, a, input, textarea, .card-menu')) return;
  openFn();
}

function toDragEntry(item: FeedResourceItem): GroupDragEntry {
  return {
    key: props.selectionKey(item),
    id: item.id,
    kind: item.type,
    name: item.title || t('untitled'),
    folderId: item.folderId ?? null,
  };
}

function onDragStart(event: DragEvent, item: FeedResourceItem): void {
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
.q-tile-badge {
  flex: none;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 16px;
}

@media (max-width: 768px), (pointer: coarse) {
  .canvas-card {
    -webkit-touch-callout: none;
    user-select: none;
  }

  .card-manage {
    opacity: 1;
  }
}
</style>
