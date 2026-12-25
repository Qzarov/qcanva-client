<template>
  <template v-for="item in items" :key="`${item.type}-${item.id}`">
    <DashboardResourceCard
      v-if="item.type === 'canvas'"
      :resource="item"
      kind="canvas"
      :title-fallback="t('untitled')"
      :icon-label="t('canvas')"
      :select-label="t('selectItem')"
      :date-label="formatDate(item.updatedAt)"
      :mobile-date-label="formatCardDateMobile(item.updatedAt)"
      :select-key="selectionKey(item)"
      :selected="isSelected(item)"
      :selectable="isLoggedIn"
      :selected-keys="selectedKeys"
      :busy="isBusy"
      :dragging="draggingResourceId === item.id"
      :draggable="isLoggedIn && renamingId !== item.id"
      :renaming="renamingId === item.id"
      card-tag="div"
      :renameable="true"
      :show-pin="isOwnedResource(item)"
      pin-title="Pin canvas"
      :menu-id="item.id"
      :menu-open="openMenuCanvasId === item.id"
      :menu-style="cardMenuStyle"
      :actions="resourceActions(item, 'owned')"
      :folder-path="resolveItemFolderJump(item).path"
      :folder-jump-id="resolveItemFolderJump(item).id"
      @open="emit('open-canvas', item.slug || item.id)"
      @rename="emit('start-rename', item.id)"
      @toggle-select="emit('toggle-selected', selectionKey(item))"
      @toggle-pin="emit('toggle-pinned', item)"
      @toggle-menu="emit('toggle-menu', item.id, $event)"
      @open-context-menu="(payload) => emit('open-context-menu', payload.event, item)"
      @select-action="emit('select-action', item, $event)"
      @contextmenu="(ev) => emit('contextmenu', ev, item)"
      @jump-folder="emit('jump-folder', $event)"
    >
      <template #title>
        <input
          v-if="renamingId === item.id"
          ref="renameInput"
          class="card-title-input"
          :value="item.title"
          @blur="emit('finish-rename', $event, item)"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @keydown.escape="emit('cancel-rename')"
          @click.stop
        />
        <span v-else class="q-tile-text card-title-text" :title="item.title || undefined">{{ item.title || t('untitled') }}</span>
      </template>
    </DashboardResourceCard>

    <DashboardResourceCard
      v-else-if="item.type === 'html-document'"
      :resource="item"
      kind="html-document"
      title-fallback="Untitled HTML"
      icon-label="HTML document"
      :select-label="t('selectItem')"
      :date-label="formatDate(item.updatedAt)"
      :mobile-date-label="formatCardDateMobile(item.updatedAt)"
      :select-key="selectionKey(item)"
      :selected="isSelected(item)"
      :selectable="isLoggedIn"
      :selected-keys="selectedKeys"
      :busy="isBusy"
      :dragging="draggingResourceId === item.id"
      :draggable="isLoggedIn"
      :show-pin="isOwnedResource(item)"
      pin-title="Pin HTML"
      :open-href="`/edit/html/${item.slug || item.id}`"
      :open-label="`Open HTML document ${item.title || 'Untitled HTML'}`"
      :menu-id="item.id"
      :menu-open="openMenuCanvasId === item.id"
      :menu-style="cardMenuStyle"
      :actions="resourceActions(item, 'owned')"
      :folder-path="resolveItemFolderJump(item).path"
      :folder-jump-id="resolveItemFolderJump(item).id"
      @open="emit('open-html', item.slug || item.id)"
      @open-link="emit('remember', 'html-document', item.slug || item.id)"
      @toggle-select="emit('toggle-selected', selectionKey(item))"
      @toggle-pin="emit('toggle-pinned', item)"
      @toggle-menu="emit('toggle-menu', item.id, $event)"
      @open-context-menu="(payload) => emit('open-context-menu', payload.event, item)"
      @select-action="emit('select-action', item, $event)"
      @contextmenu="(ev) => emit('contextmenu', ev, item)"
      @jump-folder="emit('jump-folder', $event)"
    />

    <DashboardResourceCard
      v-else-if="item.type === 'interactive-template'"
      :resource="item"
      kind="interactive-template"
      :title-fallback="t('untitled')"
      :icon-label="interactiveTemplateTypeLabel(item.templateType)"
      :select-label="t('selectItem')"
      :date-label="formatDate(item.updatedAt)"
      :mobile-date-label="formatCardDateMobile(item.updatedAt)"
      :select-key="selectionKey(item)"
      :selected="isSelected(item)"
      :selectable="isLoggedIn"
      :selected-keys="selectedKeys"
      :busy="isBusy"
      :dragging="draggingResourceId === item.id"
      :draggable="isLoggedIn"
      :folder-resource="`interactive-template:${item.id}`"
      :badge-text="item.role && item.role !== 'owner' ? item.role : null"
      :show-tags="false"
      :menu-id="`folder:interactive-template:${item.id}`"
      :menu-open="openMenuCanvasId === `folder:interactive-template:${item.id}`"
      :menu-style="cardMenuStyle"
      :actions="resourceActions(item, 'interactive')"
      :folder-path="resolveItemFolderJump(item).path"
      :folder-jump-id="resolveItemFolderJump(item).id"
      menu-title="Действия с шаблоном"
      @open="emit('open-interactive', item.id)"
      @toggle-select="emit('toggle-selected', selectionKey(item))"
      @toggle-menu="emit('toggle-menu', `folder:interactive-template:${item.id}`, $event)"
      @open-context-menu="(payload) => emit('open-context-menu', payload.event, item)"
      @select-action="emit('select-action', item, $event)"
      @contextmenu="(ev) => emit('contextmenu', ev, item)"
      @jump-folder="emit('jump-folder', $event)"
    />

    <DashboardResourceCard
      v-else
      :resource="item"
      kind="text-document"
      title-fallback="Untitled document"
      icon-label="Document"
      :select-label="t('selectItem')"
      :date-label="formatDate(item.updatedAt)"
      :mobile-date-label="formatCardDateMobile(item.updatedAt)"
      :select-key="selectionKey(item)"
      :selected="isSelected(item)"
      :selectable="isLoggedIn"
      :selected-keys="selectedKeys"
      :busy="isBusy"
      :dragging="draggingResourceId === item.id"
      :draggable="isLoggedIn"
      :show-pin="isOwnedResource(item)"
      pin-title="Pin document"
      :open-href="`/docs/${item.slug || item.id}`"
      :open-label="`Open document ${item.title || 'Untitled document'}`"
      :menu-id="item.id"
      :menu-open="openMenuCanvasId === item.id"
      :menu-style="cardMenuStyle"
      :actions="resourceActions(item, 'owned')"
      :folder-path="resolveItemFolderJump(item).path"
      :folder-jump-id="resolveItemFolderJump(item).id"
      @open="emit('open-text', item.slug || item.id)"
      @open-link="emit('remember', 'text-document', item.slug || item.id)"
      @toggle-select="emit('toggle-selected', selectionKey(item))"
      @toggle-pin="emit('toggle-pinned', item)"
      @toggle-menu="emit('toggle-menu', item.id, $event)"
      @open-context-menu="(payload) => emit('open-context-menu', payload.event, item)"
      @select-action="emit('select-action', item, $event)"
      @contextmenu="(ev) => emit('contextmenu', ev, item)"
      @jump-folder="emit('jump-folder', $event)"
    />
  </template>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { useI18n } from '../../composables/useI18n';
import DashboardResourceCard from './DashboardResourceCard.vue';
import type { DashboardResourceAction, DashboardResourceActionItem } from './resource-card.types';

type RecentResourceType = 'html-document' | 'text-document';
type FolderGridItem = any;

const props = defineProps<{
  items: FolderGridItem[];
  isLoggedIn: boolean;
  isBusy: boolean;
  draggingResourceId: string | null;
  selectedKeys?: readonly string[];
  openMenuCanvasId: string;
  renamingId: string;
  cardMenuStyle: Record<string, string> | null;
  selectionKey: (item: any) => string;
  isSelected: (item: any) => boolean;
  isOwnedResource: (item: any) => boolean;
  formatDate: (value: string) => string;
  formatCardDateMobile: (value: string) => string;
  interactiveTemplateTypeLabel: (value: any) => string;
  resourceActions: (item: any, context: 'owned' | 'interactive') => DashboardResourceActionItem[];
  currentFolderId?: string | null;
  folderPath?: (folderId: string | null | undefined) => string | null;
}>();

const emit = defineEmits<{
  'open-canvas': [id: string];
  'open-html': [id: string];
  'open-text': [id: string];
  'open-interactive': [id: string];
  remember: [type: RecentResourceType, id: string];
  'start-rename': [id: string];
  'finish-rename': [event: Event, item: any];
  'cancel-rename': [];
  'toggle-selected': [key: string];
  'toggle-pinned': [item: any];
  'toggle-menu': [id: string, event: Event];
  'open-context-menu': [event: MouseEvent, item: FolderGridItem];
  'select-action': [item: any, action: DashboardResourceAction];
  'contextmenu': [event: MouseEvent, item: FolderGridItem];
  'jump-folder': [folderId: string];
}>();

const { t } = useI18n();
const renameInput = ref<HTMLInputElement | HTMLInputElement[] | null>(null);

function resolveItemFolderJump(item: FolderGridItem): { path: string | null; id: string | null } {
  const fId = item?.folderId ?? null;
  if (!fId || !props.folderPath) return { path: null, id: null };
  if (props.currentFolderId !== undefined && fId === props.currentFolderId) {
    return { path: null, id: null };
  }
  const path = props.folderPath(fId);
  return path ? { path, id: fId } : { path: null, id: null };
}

watch(() => props.renamingId, (id) => {
  if (!id) return;
  void nextTick(() => {
    const input = Array.isArray(renameInput.value) ? renameInput.value[0] : renameInput.value;
    input?.focus();
    input?.select();
  });
});
</script>
