<template>
  <template v-for="item in items" :key="`${scope}-${item.type}-${item.id}`">
    <div
      v-if="item.type === 'canvas'"
      v-bind="fileAccent(item.type, item.id)"
      :data-select-key="isLoggedIn ? selectionKey(item) : undefined"
      :data-selected="isSelected(item) || undefined"
      :draggable="(isLoggedIn && !isCoarse) || undefined"
      class="canvas-card"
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
      <ResourceThumb :kind="item.type" :id="item.id" :version="item.updatedAt" />
      <div class="card-title card-title-with-icon">
        <ResourceIcon kind="canvas" data-resource-icon="canvas" :aria-label="t('canvas')" />
        <span class="card-title-text">{{ item.title || t('untitled') }}</span>
        <span v-if="scope === 'shared' || item.allowPublicEdit" class="badge card-title-badge" :class="scope === 'shared' ? 'badge-shared' : 'badge-public'">{{ scope === 'shared' ? item.role : t('publicEditShort') }}</span>
      </div>
      <div class="card-meta">
        <span v-if="cardFolderPath(item)" class="card-folder" data-card-folder :title="cardFolderPath(item)"><Folder :size="12" aria-hidden="true" /><span class="card-folder-name">{{ cardFolderPath(item) }}</span></span>
        <span class="card-date">{{ formatDate(item.updatedAt) }}</span>
      </div>
      <div v-if="item.tags?.length" class="card-tags">
        <span v-for="tag in item.tags" :key="tag.name" class="card-tag color-tag" :style="{ '--tag-color': tag.color }">{{ stripTagPrefix(tag.name) }}</span>
      </div>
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
      class="canvas-card html-doc-card"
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
      <ResourceThumb :kind="item.type" :id="item.id" :version="item.updatedAt" />
      <div class="card-title card-title-with-icon">
        <ResourceIcon kind="html-document" data-resource-icon="html-document" :aria-label="t('htmlDocument')" />
        <span class="card-title-text">{{ item.title || t('untitledHtml') }}</span>
        <span v-if="scope === 'shared'" class="badge badge-shared card-title-badge">{{ item.role || t('sharedWithMe') }}</span>
      </div>
      <div class="card-meta">
        <span v-if="cardFolderPath(item)" class="card-folder" data-card-folder :title="cardFolderPath(item)"><Folder :size="12" aria-hidden="true" /><span class="card-folder-name">{{ cardFolderPath(item) }}</span></span>
        <span class="card-date">{{ formatDate(item.updatedAt) }}</span>
      </div>
      <div v-if="item.tags?.length" class="card-tags">
        <span v-for="tag in item.tags" :key="tag.name" class="card-tag color-tag" :style="{ '--tag-color': tag.color }">{{ stripTagPrefix(tag.name) }}</span>
      </div>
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
      class="canvas-card html-doc-card"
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
      <ResourceThumb :kind="item.type" :id="item.id" :version="item.updatedAt" />
      <div class="card-title card-title-with-icon">
        <ResourceIcon kind="text-document" data-resource-icon="text-document" :aria-label="t('document')" />
        <span class="card-title-text">{{ item.title || t('untitledDocument') }}</span>
        <span v-if="scope === 'shared'" class="badge badge-shared card-title-badge">{{ item.role || t('sharedWithMe') }}</span>
      </div>
      <div class="card-meta">
        <span class="folder-file-ext">MD</span>
        <span v-if="cardFolderPath(item)" class="card-folder" data-card-folder :title="cardFolderPath(item)"><Folder :size="12" aria-hidden="true" /><span class="card-folder-name">{{ cardFolderPath(item) }}</span></span>
        <span class="card-date">{{ formatDate(item.updatedAt) }}</span>
      </div>
      <div v-if="item.tags?.length" class="card-tags">
        <span v-for="tag in item.tags" :key="tag.name" class="card-tag color-tag" :style="{ '--tag-color': tag.color }">{{ stripTagPrefix(tag.name) }}</span>
      </div>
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
import { Folder } from '@lucide/vue';
import { useExplorerGroupDnd, type GroupDragEntry } from '../../composables/useExplorerGroupDnd';
import { useFileAccent } from '../../composables/useFileFrequency';
import { useI18n } from '../../composables/useI18n';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import DashboardResourceMenu from './DashboardResourceMenu.vue';
import ResourceThumb from './ResourceThumb.vue';
import ResourceIcon from '../ResourceIcon.vue';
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

const { t } = useI18n();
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
@media (max-width: 768px), (pointer: coarse) {
  .canvas-card {
    -webkit-touch-callout: none;
    user-select: none;
  }

  .card-manage {
    opacity: 1;
    min-width: 44px;
    min-height: 44px;
    top: 2px;
    right: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
}
</style>
