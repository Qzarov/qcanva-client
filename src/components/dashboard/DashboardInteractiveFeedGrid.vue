<template>
  <article
    v-for="item in items"
    :key="item.id"
    v-file-info="hoverInfoOf(item)"
    v-bind="fileAccent('interactive-template', item.id)"
    :data-select-key="isLoggedIn ? selectionKey(item) : undefined"
    :data-selected="isSelected(item) || undefined"
    class="q-tile canvas-card html-doc-card interactive-template-card"
    data-winter-snowdrift
    :data-template-resource="item.id"
    tabindex="0"
    @click="onCardClick($event, item.id)"
    @dblclick="onCardDblClick($event, item.id)"
    @keydown.enter.prevent="onCardEnter($event, item.id)"
    @contextmenu.prevent.stop="emit('contextmenu', $event, item)"
  >
    <TileBody kind="interactive-template" :template-type="item.templateType" :name="item.title || t('untitled')">
      <template #page>
        <ResourceThumb
          kind="interactive-template"
          :id="item.id"
          :version="item.updatedAt"
          :title="item.title || t('untitled')"
          :template-type="item.templateType"
        />
      </template>
      <template #icon>
        <ResourceIcon kind="interactive-template" :template-type="item.templateType" :size="15" data-resource-icon="interactive-template" :data-template-type="item.templateType" role="img" :aria-label="interactiveTemplateTypeLabel(item.templateType)" />
      </template>
      <template #meta>
        <span data-tile-date>{{ shortDate(item.updatedAt, locale) }}</span>
      </template>
    </TileBody>
    <button
      v-if="!isMultiSelected"
      class="card-manage"
      :data-menu-trigger="menuId(item)"
      @pointerdown.stop
      @click.stop="onManageClick($event, item)"
      title="Действия с шаблоном"
      :disabled="isBusy"
    >⋯</button>
    <DashboardResourceMenu
      v-if="openMenuCanvasId === menuId(item) && !isMultiSelected"
      :actions="resourceActions(item, 'interactive')"
      :disabled="isBusy"
      :menu-id="menuId(item)"
      :menu-style="cardMenuStyle"
      @select="emit('select-action', item, $event)"
    />
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { isTouchInteraction } from '../../composables/useTouchDevice';
import ResourceIcon from '../ResourceIcon.vue';
import TileBody from './TileBody.vue';
import { shortDate } from '../../dashboard/tile-meta';
import DashboardResourceMenu from './DashboardResourceMenu.vue';
import ResourceThumb from './ResourceThumb.vue';
import { useFileAccent } from '../../composables/useFileFrequency';
import { useI18n } from '../../composables/useI18n';
import { formatFileDateTime } from '../../dashboard/file-info';
import { vFileInfo, type FileInfo } from '../../directives/fileInfo';
import type { DashboardResourceAction, DashboardResourceActionItem } from './resource-card.types';

type InteractiveTemplateRecord = any;

const props = defineProps<{
  items: InteractiveTemplateRecord[];
  isLoggedIn: boolean;
  isBusy: boolean;
  openMenuCanvasId: string;
  cardMenuStyle: Record<string, string> | null;
  selectionKey: (item: any) => string;
  isSelected: (item: any) => boolean;
  cardFolderPath: (item: any) => string;
  formatDate: (value: string) => string;
  interactiveTemplateTypeLabel: (value: any) => string;
  resourceActions: (item: any, scope: 'interactive') => DashboardResourceActionItem[];
  selectedKeys?: readonly string[];
  selectedCount?: number;
}>();

const emit = defineEmits<{
  open: [id: string];
  'toggle-selected': [key: string];
  'toggle-menu': [id: string, event: Event];
  'open-context-menu': [event: MouseEvent, item: InteractiveTemplateRecord];
  'select-action': [item: any, action: DashboardResourceAction];
  'contextmenu': [event: MouseEvent, item: InteractiveTemplateRecord];
}>();

const { t, locale } = useI18n();
const fileAccent = useFileAccent();


const isMultiSelected = computed(() => {
  const count = props.selectedCount ?? props.selectedKeys?.length ?? 0;
  return count > 1;
});

function hoverInfoOf(item: InteractiveTemplateRecord): FileInfo {
  const modified = formatFileDateTime(item.updatedAt, locale.value) || props.formatDate(item.updatedAt);
  return {
    title: item.title || t('untitled'),
    rows: [
      [t('fileInfoType'), props.interactiveTemplateTypeLabel(item.templateType)],
      [t('fileInfoModified'), modified],
      [t('driveFolder'), props.cardFolderPath(item)],
      [t('tags'), item.tags?.map((tag: { name: string }) => tag.name.replace(/^#+/, '')).join(', ')],
    ],
  };
}

function onManageClick(event: MouseEvent, item: InteractiveTemplateRecord): void {
  emit('open-context-menu', event, item);
  emit('toggle-menu', menuId(item), event);
}

const menuId = (item: any) => `interactive-template:${item.id}`;

function onCardClick(event: MouseEvent, id: string): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  if (isTouchInteraction(event)) emit('open', id);
}

function onCardDblClick(event: MouseEvent, id: string): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  emit('open', id);
}

function onCardEnter(event: KeyboardEvent, id: string): void {
  if ((event.target as HTMLElement | null)?.closest('button, a, input, textarea, .card-menu')) return;
  emit('open', id);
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
  }
}
</style>
