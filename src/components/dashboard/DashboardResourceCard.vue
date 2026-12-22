<template>
  <component
    :is="cardTag"
    v-file-info="cardHoverInfo"
    data-winter-snowdrift
    v-bind="fileAccent(kind, resource.id)"
    :data-select-key="selectable ? selectKey : undefined"
    :data-selected="selectable ? selected || undefined : undefined"
    :class="cardClasses"
    :data-folder-resource="folderResource"
    :draggable="isDraggable"
    tabindex="0"
    @click="onCardClick"
    @dblclick="onCardDblClick"
    @keydown.enter.prevent="onCardEnter"
    @contextmenu.prevent.stop="emit('contextmenu', $event)"
    @dragstart="onDragStart"
    @drag="onDragMove"
    @dragend="onDragEnd"
  >
    <ResourceThumb :kind="kind" :id="resource.id" :version="resource.updatedAt" />
    <div class="card-title card-title-with-icon">
      <slot name="icon">
        <ResourceIcon :kind="kind" :template-type="resource.templateType" :data-resource-icon="kind" :aria-label="iconLabel" />
      </slot>
      <slot name="title">
        <span class="card-title-text">{{ resource.title || titleFallback }}</span>
      </slot>
      <span v-if="badgeText" class="badge card-title-badge" :class="badgeClass">{{ badgeText }}</span>
    </div>
    <div class="card-meta">
      <span v-if="kind === 'text-document'" class="folder-file-ext">MD</span>
      <div v-if="showTags && resource.tags?.length" class="card-tags">
        <span
          v-for="tag in resource.tags"
          :key="tag.name"
          class="card-tag color-tag"
          :style="{ '--tag-color': tag.color }"
        >{{ stripTagPrefix(tag.name) }}</span>
      </div>
      <button
        v-if="folderPath && folderJumpId"
        type="button"
        class="card-folder card-folder-jump"
        data-card-folder
        data-card-folder-jump
        :title="folderPath"
        @click.stop="emit('jump-folder', folderJumpId)"
      >{{ folderPath }}</button>
      <span v-else-if="folderPath" class="card-folder" data-card-folder :title="folderPath">{{ folderPath }}</span>
      <span class="card-date">{{ dateLabel }}</span>
    </div>
    <div class="card-meta-mobile">
      <span class="card-date">{{ mobileDateLabel }}</span>
    </div>
    <button
      v-if="showPin"
      class="card-pin"
      :class="{ active: resource.pinned }"
      :title="pinTitle"
      :disabled="busy"
      @click.stop="emit('toggle-pin')"
    >{{ resource.pinned ? '★' : '☆' }}</button>
    <button
      v-if="!isMultiSelected"
      class="card-manage"
      :data-menu-trigger="menuId"
      :disabled="busy"
      :title="menuTitle"
      @pointerdown.stop
      @click.stop="onManageClick($event)"
    >⋯</button>
    <DashboardResourceMenu
      v-if="menuOpen && !isMultiSelected"
      :actions="actions"
      :disabled="busy"
      :menu-id="menuId"
      :menu-style="menuStyle"
      @select="emit('select-action', $event)"
    />
  </component>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import ResourceIcon from '../ResourceIcon.vue';
import ResourceThumb from './ResourceThumb.vue';
import DashboardResourceMenu from './DashboardResourceMenu.vue';
import { useExplorerGroupDnd, type GroupDragEntry } from '../../composables/useExplorerGroupDnd';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import { useFileAccent } from '../../composables/useFileFrequency';
import { useI18n } from '../../composables/useI18n';
import { vFileInfo, type FileInfo } from '../../directives/fileInfo';
import { formatFileDateTime } from '../../dashboard/file-info';
import type { DashboardResourceAction, DashboardResourceActionItem } from './resource-card.types';

type ResourceTag = { name: string; color: string };
type CardResource = {
  id: string;
  title?: string | null;
  updatedAt?: string | null;
  role?: string | null;
  pinned?: boolean;
  tags?: ResourceTag[];
  templateType?: string | null;
  folderId?: string | null;
};

const props = withDefaults(defineProps<{
  resource: CardResource;
  kind: string;
  titleFallback: string;
  iconLabel: string;
  selectLabel: string;
  dateLabel: string;
  mobileDateLabel: string;
  selectKey?: string;
  selected?: boolean;
  selectable?: boolean;
  selectedKeys?: readonly string[];
  selectedCount?: number;
  busy?: boolean;
  dragging?: boolean;
  draggable?: boolean;
  renaming?: boolean;
  renameable?: boolean;
  cardTag?: 'article' | 'div';
  folderResource?: string;
  folderPath?: string | null;
  folderJumpId?: string | null;
  openHref?: string;
  openLabel?: string;
  badgeText?: string | null;
  badgeClass?: string;
  showTags?: boolean;
  showPin?: boolean;
  pinTitle?: string;
  menuTitle?: string;
  menuId: string;
  menuOpen?: boolean;
  menuStyle?: Record<string, string> | null;
  actions?: DashboardResourceActionItem[];
}>(), {
  selectKey: undefined,
  selected: false,
  selectable: false,
  selectedKeys: undefined,
  selectedCount: undefined,
  busy: false,
  dragging: false,
  draggable: false,
  renaming: false,
  renameable: false,
  cardTag: 'article',
  folderResource: undefined,
  folderPath: null,
  folderJumpId: null,
  openHref: undefined,
  openLabel: undefined,
  badgeText: null,
  badgeClass: 'badge-shared',
  showTags: true,
  showPin: false,
  pinTitle: '',
  menuTitle: 'Actions',
  menuOpen: false,
  menuStyle: null,
  actions: () => [],
});

const emit = defineEmits<{
  open: [];
  'open-link': [];
  select: [event: MouseEvent];
  rename: [];
  'toggle-select': [];
  'toggle-pin': [];
  'toggle-menu': [event: Event];
  'open-context-menu': [payload: { event: MouseEvent; item: CardResource }];
  'select-action': [action: DashboardResourceAction];
  'contextmenu': [event: MouseEvent];
  'jump-folder': [folderId: string];
}>();

const { t, locale } = useI18n();
const fileAccent = useFileAccent();


const isMultiSelected = computed(() => {
  const count = props.selectedCount ?? props.selectedKeys?.length ?? 0;
  return count > 1;
});

const cardHoverInfo = computed<FileInfo>(() => {
  const modified = formatFileDateTime(props.resource.updatedAt, locale.value) || props.dateLabel;
  return {
    title: props.resource.title || props.titleFallback,
    rows: [
      [t('fileInfoType'), props.iconLabel],
      [t('fileInfoModified'), modified],
    ],
  };
});

function stripTagPrefix(name: string): string {
  return name.replace(/^#+/, '');
}

function onManageClick(event: MouseEvent): void {
  emit('open-context-menu', { event, item: props.resource });
  emit('toggle-menu', event);
}

function isInteractiveCardControl(target: EventTarget | null): boolean {
  return Boolean((target as HTMLElement | null)?.closest('.card-manage, .card-menu, .card-pin, .card-title-input, .card-folder-jump'));
}

function onCardClick(event: MouseEvent): void {
  if (props.renaming || isInteractiveCardControl(event.target)) return;
  if (isTouchInteraction(event)) {
    if (!(props.selectedKeys?.length)) {
      emit('open');
    } else {
      emit('toggle-select');
    }
    return;
  }
  emit('select', event);
}

function onCardDblClick(event: MouseEvent): void {
  if (props.renaming || isInteractiveCardControl(event.target)) return;
  emit('open');
}

function onCardEnter(event: KeyboardEvent): void {
  if (props.renaming || (event.target as HTMLElement | null)?.closest('input, textarea, button, a, .card-menu')) return;
  emit('open');
}

const dnd = useExplorerGroupDnd();
const { isCoarse } = useTouchDevice();
const cardKey = computed(() => props.selectKey || `${props.kind}:${props.resource.id}`);
const isDraggable = computed(() => !isCoarse.value && (props.draggable || props.selectable) && !props.renaming);

function parseSelectedKeyEntry(key: string): GroupDragEntry {
  const sep = key.indexOf(':');
  if (sep > 0) {
    return {
      key,
      id: key.slice(sep + 1),
      kind: key.slice(0, sep),
    };
  }
  return { key, id: key, kind: props.kind };
}

function onDragStart(event: DragEvent): void {
  if (!isDraggable.value) return;
  if ((event.target as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"]')) return;
  const key = cardKey.value;
  const selfEntry: GroupDragEntry = {
    key,
    id: props.resource.id,
    kind: props.kind,
    name: props.resource.title ?? undefined,
    folderId: props.resource.folderId ?? null,
  };
  const items: GroupDragEntry[] = props.selectedKeys?.includes(key) && props.selectedKeys.length > 1
    ? props.selectedKeys.map((k) => (k === key ? selfEntry : parseSelectedKeyEntry(k)))
    : [selfEntry];
  dnd.startGroupDrag({ source: 'explorer', items }, event);
}

function onDragMove(event: DragEvent): void {
  if (event.clientX || event.clientY) {
    dnd.updateGroupDragPosition(event.clientX, event.clientY);
  }
}

function onDragEnd(): void {
  dnd.endGroupDrag();
}

const cardClasses = computed(() => [
  'canvas-card',
  props.kind !== 'canvas' ? 'html-doc-card' : '',
  props.kind === 'interactive-template' ? 'interactive-template-card' : '',
  {
    dragging: props.dragging,
    'is-dragging-group': Boolean(dnd.activeDrag.value?.keys.includes(cardKey.value)),
  },
]);
</script>

<style scoped>
.card-folder-jump {
  appearance: none;
  border: 1px solid color-mix(in srgb, var(--ui-border, rgba(255, 255, 255, 0.14)) 90%, transparent);
  background: color-mix(in srgb, var(--ui-surface-2, rgba(255, 255, 255, 0.06)) 82%, transparent);
  color: var(--ui-text-muted, inherit);
  border-radius: 6px;
  padding: 1px 6px;
  font-size: 11px;
  line-height: 1.4;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  transition: color 140ms ease, border-color 140ms ease, background-color 140ms ease;
}

.card-folder-jump:hover,
.card-folder-jump:focus-visible {
  color: var(--ui-text, inherit);
  border-color: color-mix(in srgb, var(--ui-accent, #38b2ac) 52%, var(--ui-border, rgba(255, 255, 255, 0.14)));
  background: color-mix(in srgb, var(--ui-accent, #38b2ac) 12%, transparent);
  outline: none;
}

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
