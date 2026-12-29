<template>
  <Transition name="ctx-sheet-fade">
    <div
      v-if="(isSheet || dropdown) && isMenuVisible"
      class="explorer-ctx-backdrop"
      :class="{ 'is-clear': dropdown }"
      :style="dropdown ? undefined : sheetDrag.backdropStyle.value"
      data-ctx-backdrop
      @click.stop="emit('close')"
    ></div>
  </Transition>
  <Transition :name="dropdown ? 'ctx-drop' : isSheet ? 'ctx-sheet-slide' : 'card-menu-pop'">
    <div
      v-if="isMenuVisible"
      ref="menuEl"
      class="explorer-ctx-menu"
      :class="{ 'is-sheet': isSheet, 'is-dropdown': dropdown, 'is-sheet-dragging': sheetDrag.isActive.value }"
      :data-ctx-sheet="isSheet ? 'true' : undefined"
      role="menu"
      tabindex="-1"
      :aria-label="t('groupActions')"
      :style="positionStyle"
      data-explorer-context-menu
      @pointerdown="markPointerInside"
      @mousedown="markPointerInside"
      @focusout="onMenuFocusOut"
      @click.stop
      @contextmenu.prevent
    >
      <div v-if="isSheet" class="explorer-ctx-handle" data-sheet-handle aria-hidden="true"></div>

      <Transition
        :name="isSheet ? (submenuDirection === 'fwd' ? 'ctx-sheet-drill-fwd' : 'ctx-sheet-drill-back') : undefined"
        :mode="isSheet ? 'out-in' : undefined"
        :css="isSheet"
      >
        <div :key="isSheet ? (sheetSubmenu ?? 'root') : 'desktop'" class="explorer-ctx-pane">
      <div v-if="sheetInfo && !sheetSubmenu" class="explorer-ctx-info" data-ctx-info>
        <strong>{{ sheetInfo.title }}</strong>
        <dl v-if="sheetInfo.rows.length">
          <template v-for="[label, value] in sheetInfo.rows" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></template>
        </dl>
      </div>
      <!-- What a phone's top bar has no room for: how the page is shown. One row per switch,
           named by what pressing it gives. -->
      <template v-if="viewGroups.length && !sheetSubmenu">
        <button
          v-for="group in viewGroups"
          :key="group.id"
          type="button"
          class="explorer-ctx-item"
          role="menuitem"
          :data-ctx-view-group="group.id"
          :data-ctx-view="otherOption(group).value"
          @click="onPickView(group.id, otherOption(group).value)"
        >
          <component :is="otherOption(group).icon" :size="15" aria-hidden="true" />
          <span>{{ otherOption(group).action ?? otherOption(group).label }}</span>
        </button>
        <div v-if="count === 1" class="explorer-ctx-sep" role="separator"></div>
      </template>

      <template v-if="isSheet && sheetSubmenu === 'create'">
        <div class="explorer-ctx-sheet-head" data-sheet-handle>
          <button type="button" class="explorer-ctx-back" data-ctx-back @click="sheetSubmenu = null">
            <ArrowLeft :size="16" aria-hidden="true" />
            <span>{{ t('back') }}</span>
          </button>
          <span class="explorer-ctx-sheet-title">{{ t('addCreate') }}</span>
        </div>
        <div class="explorer-ctx-sheet-list" data-ctx-create-list>
          <button
            v-for="opt in createOptions"
            :key="opt.id"
            type="button"
            class="explorer-ctx-item explorer-ctx-sub-item"
            role="menuitem"
            :data-ctx-create-option="opt.id"
            @click="onPickCreateOption(opt.id)"
          >
            <component :is="createOptionIcon(opt.icon)" :size="opt.icon === 'upload' ? 15 : 14" aria-hidden="true" />
            <span class="explorer-ctx-sub-name">{{ opt.label }}</span>
          </button>
        </div>
      </template>

      <template v-else-if="isSheet && sheetSubmenu === 'albums'">
        <div class="explorer-ctx-sheet-head" data-sheet-handle>
          <button type="button" class="explorer-ctx-back" data-ctx-back @click="sheetSubmenu = null">
            <ArrowLeft :size="16" aria-hidden="true" />
            <span>{{ t('back') }}</span>
          </button>
          <span class="explorer-ctx-sheet-title">{{ t('explorerAddToAlbum') }}</span>
        </div>
        <div class="explorer-ctx-sheet-list" data-ctx-album-list>
          <button
            v-for="album in albums"
            :key="album.id"
            type="button"
            class="explorer-ctx-item explorer-ctx-sub-item"
            role="menuitem"
            :data-ctx-album="album.id"
            @click="onPickAlbum(album.id)"
          >
            <span class="explorer-ctx-dot" :style="{ background: album.color || 'var(--color-brands, #44cf6e)' }" aria-hidden="true"></span>
            <span class="explorer-ctx-sub-name">{{ album.name }}</span>
            <Check v-if="album.active" :size="13" class="explorer-ctx-check" aria-hidden="true" />
          </button>
          <div
            v-if="albums?.length"
            class="explorer-ctx-sep"
            role="separator"
          ></div>
          <button
            type="button"
            class="explorer-ctx-item explorer-ctx-sub-item explorer-ctx-new-album"
            role="menuitem"
            data-ctx-new-album
            @click="onCreateNewAlbum"
          >
            <SpacePlusIcon :size="16" />
            <span class="explorer-ctx-sub-name">{{ t('photosPanelNewAlbum') }}</span>
          </button>
        </div>
      </template>

      <template v-else-if="$slots.actions"><slot name="actions" /></template>

      <template v-else-if="emptyArea">
        <div
          v-if="hasCreateMenu"
          class="explorer-ctx-create-wrap"
        >
          <button
            ref="createTriggerEl"
            type="button"
            class="explorer-ctx-item"
            :class="{ 'is-submenu-open': createOpen }"
            role="menuitem"
            aria-haspopup="menu"
            :aria-expanded="createOpen"
            data-ctx-action="create-submenu"
            @pointerenter="onCreateTriggerPointerEnter"
            @mouseenter="onCreateTriggerEnter"
            @mouseleave="scheduleCloseCreate"
            @focusin="onCreateTriggerFocusIn"
            @keydown="onCreateTriggerKeydown"
            @pointerdown="onCreateTriggerPointerDown"
            @click="onCreateTriggerClick"
          >
            <Plus :size="15" aria-hidden="true" />
            <span>{{ t('addCreate') }}</span>
            <ChevronRight :size="13" class="explorer-ctx-chevron" aria-hidden="true" />
          </button>
        </div>

        <button
          v-if="showEmptyCreateFolder"
          type="button"
          class="explorer-ctx-item"
          role="menuitem"
          data-ctx-action="create-folder"
          @click="onCreateFolder"
        >
          <FolderPlus :size="15" aria-hidden="true" />
          <span>{{ emptyCreateFolderLabel || t('createGroup') }}</span>
        </button>

        <button
          v-if="showEmptyAdd"
          type="button"
          class="explorer-ctx-item"
          role="menuitem"
          data-ctx-action="add"
          @click="onAdd"
        >
          <Plus :size="15" aria-hidden="true" />
          <span>{{ t('explorerAddEllipsis') }}</span>
        </button>

        <button
          type="button"
          class="explorer-ctx-item"
          role="menuitem"
          data-ctx-action="refresh"
          @click="onRefresh"
        >
          <RefreshCw :size="15" aria-hidden="true" />
          <span>{{ t('refresh') }}</span>
        </button>
      </template>

      <template v-else-if="count">
      <button
        v-if="count === 1 && canOpen"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="open"
        @click="onOpen"
      >
        <Eye :size="15" aria-hidden="true" />
        <span>{{ t('accessGateOpen') }}</span>
      </button>

      <button
        v-if="count === 1 && canOpenNewTab"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="open-new-tab"
        :data-yandex-ctx-open-new-tab="yandexContext ? '' : undefined"
        @click="onOpenNewTab"
      >
        <ExternalLink :size="15" aria-hidden="true" />
        <span>{{ t('openInNewTab') }}</span>
      </button>

      <div
        v-if="hasCreateMenu"
        class="explorer-ctx-create-wrap"
      >
        <button
          ref="createTriggerEl"
          type="button"
          class="explorer-ctx-item"
          :class="{ 'is-submenu-open': createOpen }"
          role="menuitem"
          aria-haspopup="menu"
          :aria-expanded="createOpen"
          data-ctx-action="create-submenu"
          @pointerenter="onCreateTriggerPointerEnter"
          @mouseenter="onCreateTriggerEnter"
          @mouseleave="scheduleCloseCreate"
          @focusin="onCreateTriggerFocusIn"
          @keydown="onCreateTriggerKeydown"
          @pointerdown="onCreateTriggerPointerDown"
          @click="onCreateTriggerClick"
        >
          <Plus :size="15" aria-hidden="true" />
          <span>{{ t('addCreate') }}</span>
          <ChevronRight :size="13" class="explorer-ctx-chevron" aria-hidden="true" />
        </button>
      </div>

      <button
        v-if="canShare"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="share"
        data-ctx-share
        :data-yandex-ctx-share="yandexContext ? '' : undefined"
        @click="onShare"
      >
        <Share2 :size="15" aria-hidden="true" />
        <span>{{ shareLabel }}</span>
      </button>

      <button
        v-if="canCopyLink"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="copy-link"
        @click="onCopyLink"
      >
        <Link2 :size="15" aria-hidden="true" />
        <span>{{ t('spovCopyLink') }}</span>
      </button>

      <div
        v-if="canAlbum"
        class="explorer-ctx-album-wrap"
      >
        <button
          ref="albumTriggerEl"
          type="button"
          class="explorer-ctx-item"
          :class="{ 'is-submenu-open': albumsOpen }"
          role="menuitem"
          aria-haspopup="menu"
          :aria-expanded="albumsOpen"
          data-ctx-action="add-to-album"
          @pointerenter="onAlbumTriggerPointerEnter"
          @mouseenter="onAlbumTriggerEnter"
          @mouseleave="scheduleCloseAlbums"
          @focusin="onAlbumTriggerFocusIn"
          @keydown="onAlbumTriggerKeydown"
          @pointerdown="onAlbumTriggerPointerDown"
          @click="onAlbumTriggerClick"
        >
          <SpaceIcon :size="15" />
          <span>{{ t('explorerAddToAlbum') }}</span>
          <ChevronRight :size="13" class="explorer-ctx-chevron" aria-hidden="true" />
        </button>
      </div>

      <button
        v-if="canRemoveFromAlbum"
        type="button"
        class="explorer-ctx-item danger"
        role="menuitem"
        data-ctx-action="remove-from-album"
        @click="onRemoveFromAlbum"
      >
        <FolderMinus :size="15" aria-hidden="true" />
        <span>{{ removeFromAlbumLabel }}</span>
      </button>

      <button
        v-if="canFavorite"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="favorite"
        @click="onToggleFavorite"
      >
        <Heart :size="15" aria-hidden="true" />
        <span>{{ favoriteLabel }}</span>
      </button>

      <DesktopStorageMenuItem :items="items" @done="emit('close')" />

      <div
        v-if="hasSecondaryActions"
        class="explorer-ctx-sep"
        role="separator"
      ></div>

      <button
        v-if="canMoveUnified"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="move-unified"
        @click="onMoveUnified"
      >
        <FolderInput :size="15" aria-hidden="true" />
        <span>{{ moveLabel }}</span>
      </button>

      <button
        v-if="count === 1 && canRename"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="rename"
        @click="onRename"
      >
        <Pencil :size="15" aria-hidden="true" />
        <span>{{ t('rename') }}</span>
      </button>

      <button
        v-if="canDownload"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="download"
        @click="onDownload"
      >
        <Download :size="15" aria-hidden="true" />
        <span>{{ downloadLabel }}</span>
      </button>

      <button
        v-if="count === 1 && canProperties"
        type="button"
        class="explorer-ctx-item"
        role="menuitem"
        data-ctx-action="properties"
        @click="onProperties"
      >
        <Info :size="15" aria-hidden="true" />
        <span>{{ t('fileProperties') }}</span>
      </button>

      <template v-if="canDelete">
        <div class="explorer-ctx-sep" role="separator"></div>
        <button
          type="button"
          class="explorer-ctx-item danger"
          role="menuitem"
          data-ctx-action="delete"
          @click="onDelete"
        >
          <Trash2 :size="15" aria-hidden="true" />
          <span>{{ effectiveDeleteLabel }}</span>
        </button>
      </template>
      </template>
        </div>
      </Transition>
    </div>
  </Transition>

  <Teleport to="body">
    <Transition name="ctx-flyout-pop">
      <div
        v-if="!isSheet && isMenuVisible && hasCreateMenu && createOpen"
        ref="createFlyoutEl"
        class="explorer-ctx-flyout"
        role="menu"
        tabindex="-1"
        :aria-label="t('addCreate')"
        :data-flyout-side="createFlyoutSide"
        data-ctx-create-list
        :style="createFlyoutStyle"
        @mouseenter="cancelCloseCreate"
        @mouseleave="scheduleCloseCreate"
        @pointerdown="markPointerInside"
        @mousedown="markPointerInside"
        @focusin="cancelCloseCreate"
        @focusout="onMenuFocusOut"
        @keydown="onCreateFlyoutKeydown"
        @click.stop
        @contextmenu.prevent
      >
        <div class="explorer-ctx-flyout-scroll">
          <button
            v-for="opt in createOptions"
            :key="opt.id"
            type="button"
            class="explorer-ctx-item explorer-ctx-sub-item"
            role="menuitem"
            :data-ctx-create-option="opt.id"
            @click="onPickCreateOption(opt.id)"
          >
            <component :is="createOptionIcon(opt.icon)" :size="opt.icon === 'upload' ? 15 : 14" aria-hidden="true" />
            <span class="explorer-ctx-sub-name">{{ opt.label }}</span>
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>

  <Teleport to="body">
    <Transition name="ctx-flyout-pop">
      <div
        v-if="!isSheet && isMenuVisible && !emptyArea && canAlbum && albumsOpen"
        ref="flyoutEl"
        class="explorer-ctx-flyout"
        role="menu"
        tabindex="-1"
        :aria-label="t('explorerAddToAlbum')"
        :data-flyout-side="flyoutSide"
        data-ctx-album-list
        :style="flyoutStyle"
        @mouseenter="cancelCloseAlbums"
        @mouseleave="scheduleCloseAlbums"
        @pointerdown="markPointerInside"
        @mousedown="markPointerInside"
        @focusin="cancelCloseAlbums"
        @focusout="onMenuFocusOut"
        @keydown="onFlyoutKeydown"
        @click.stop
        @contextmenu.prevent
      >
        <div v-if="albums?.length" class="explorer-ctx-flyout-scroll">
          <button
            v-for="album in albums"
            :key="album.id"
            type="button"
            class="explorer-ctx-item explorer-ctx-sub-item"
            role="menuitem"
            :data-ctx-album="album.id"
            @click="onPickAlbum(album.id)"
          >
            <SpaceIcon
              :size="14"
              class="explorer-ctx-album-icon"
              :style="{ color: album.color || 'var(--color-brands, #44cf6e)' }"
              aria-hidden="true"
            />
            <span class="explorer-ctx-sub-name">{{ album.name }}</span>
            <Check v-if="album.active" :size="13" class="explorer-ctx-check" aria-hidden="true" />
          </button>
        </div>
        <div
          v-if="albums?.length"
          class="explorer-ctx-sep"
          role="separator"
        ></div>
        <button
          type="button"
          class="explorer-ctx-item explorer-ctx-sub-item explorer-ctx-new-album"
          role="menuitem"
          data-ctx-new-album
          @click="onCreateNewAlbum"
        >
          <Plus :size="14" aria-hidden="true" />
          <span class="explorer-ctx-sub-name">{{ t('photosPanelNewAlbum') }}</span>
        </button>
      </div>
    </Transition>
  </Teleport>
</template>

<script lang="ts">
export interface ExplorerContextMenuItem {
  key: string;
  id?: string | null;
  name?: string;
  kind?: string;
  albums?: ReadonlyArray<string>;
  albumIds?: ReadonlyArray<string>;
}

/** One two-way choice of how the page is shown (the top «⋯» of a phone). */
export interface ExplorerContextMenuViewGroup {
  id: string;
  label: string;
  value: string;
  /** `action` names the row that switches to this option. */
  options: ReadonlyArray<{ value: string; label: string; action?: string; icon: import('vue').Component }>;
}

export interface ExplorerContextMenuAlbum {
  id: string;
  name: string;
  color?: string;
  active?: boolean;
}

export type ExplorerContextCreateIcon = 'folder' | 'markdown' | 'canvas' | 'html' | 'board' | 'sheet' | 'wishlist' | 'upload';

export interface ExplorerContextMenuCreateOption {
  id: string;
  label: string;
  icon?: ExplorerContextCreateIcon;
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch, type Component } from 'vue';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  FolderInput,
  FolderMinus,
  FolderPlus,
  Heart,
  Info,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  SquareKanban,
  Gift,
  Swords,
  Trash2,
  Upload,
  Workflow,
} from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import SpacePlusIcon from '../SpacePlusIcon.vue';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';
import { fileInfoOfTile } from '../../directives/fileInfo';
import { useSheetDragPhysics } from '../../composables/useSheetDragPhysics';
import { markUiTransition } from '../../composables/useUiTransitionLock';
import { useTouchDevice } from '../../composables/useTouchDevice';
import DesktopStorageMenuItem from '../../desktop/DesktopStorageMenuItem.vue';

const props = withDefaults(defineProps<{
  open: boolean;
  x: number;
  y: number;
  items?: ReadonlyArray<ExplorerContextMenuItem>;
  emptyArea?: boolean;
  showEmptyCreateFolder?: boolean;
  showEmptyAdd?: boolean;
  emptyCreateFolderLabel?: string;
  canCreate?: boolean;
  createOptions?: ReadonlyArray<ExplorerContextMenuCreateOption>;
  canOpen?: boolean;
  canOpenNewTab?: boolean;
  yandexContext?: boolean;
  canShare?: boolean;
  canCopyLink?: boolean;
  canAlbum?: boolean;
  canRemoveFromAlbum?: boolean;
  canFavorite?: boolean;
  canImportToQspace?: boolean;
  canMove?: boolean;
  canExportToYandex?: boolean;
  canDelete?: boolean;
  canRename?: boolean;
  canDownload?: boolean;
  canProperties?: boolean;
  deleteLabel?: string;
  isFavorite?: boolean;
  albums?: ReadonlyArray<ExplorerContextMenuAlbum>;
  /** Falls from the button at (x, y), its right edge at x, instead of a bottom sheet. */
  dropdown?: boolean;
  viewGroups?: ReadonlyArray<ExplorerContextMenuViewGroup>;
}>(), {
  dropdown: false,
  viewGroups: () => [],
  items: () => [],
  emptyArea: false,
  showEmptyCreateFolder: true,
  showEmptyAdd: true,
  emptyCreateFolderLabel: '',
  canCreate: false,
  createOptions: () => [],
  canOpen: true,
  canOpenNewTab: true,
  yandexContext: false,
  canShare: true,
  canCopyLink: false,
  canAlbum: true,
  canRemoveFromAlbum: false,
  canFavorite: true,
  canImportToQspace: false,
  canMove: true,
  canExportToYandex: false,
  canDelete: true,
  canRename: true,
  canDownload: true,
  canProperties: false,
  deleteLabel: '',
  isFavorite: false,
});

const emit = defineEmits<{
  close: [];
  open: [item: ExplorerContextMenuItem];
  'open-new-tab': [item: ExplorerContextMenuItem];
  'create-item': [kind: string, items: ReadonlyArray<ExplorerContextMenuItem>];
  share: [items: ReadonlyArray<ExplorerContextMenuItem>];
  'copy-link': [items: ReadonlyArray<ExplorerContextMenuItem>];
  'add-to-album': [albumId: string | undefined, items: ReadonlyArray<ExplorerContextMenuItem>];
  'remove-from-album': [items: ReadonlyArray<ExplorerContextMenuItem>];
  'toggle-favorite': [items: ReadonlyArray<ExplorerContextMenuItem>];
  'move-unified': [items: ReadonlyArray<ExplorerContextMenuItem>];
  'import-to-qspace': [items: ReadonlyArray<ExplorerContextMenuItem>];
  move: [items: ReadonlyArray<ExplorerContextMenuItem>];
  'export-to-yandex': [items: ReadonlyArray<ExplorerContextMenuItem>];
  rename: [item: ExplorerContextMenuItem];
  download: [items: ReadonlyArray<ExplorerContextMenuItem>];
  properties: [item: ExplorerContextMenuItem];
  delete: [items: ReadonlyArray<ExplorerContextMenuItem>];
  'create-folder': [];
  add: [];
  refresh: [];
  'pick-view': [groupId: string, value: string];
}>();

const { t } = useI18n();
const { isCompactSheet } = useTouchDevice();
const isSheet = computed(() => isCompactSheet.value && !props.dropdown);
const menuEl = ref<HTMLElement | null>(null);
const albumTriggerEl = ref<HTMLButtonElement | null>(null);
const flyoutEl = ref<HTMLElement | null>(null);
const createTriggerEl = ref<HTMLButtonElement | null>(null);
const createFlyoutEl = ref<HTMLElement | null>(null);
const albumsOpen = ref(false);
const createOpen = ref(false);
const sheetSubmenu = ref<null | 'create' | 'albums'>(null);
const submenuDirection = ref<'fwd' | 'back'>('fwd');

const CREATE_ICON_MAP: Record<ExplorerContextCreateIcon, Component> = {
  folder: FolderPlus,
  markdown: FileText,
  canvas: Workflow,
  html: FileCode2,
  board: SquareKanban,
  sheet: Swords,
  wishlist: Gift,
  upload: Upload,
};

function createOptionIcon(icon?: ExplorerContextCreateIcon): Component {
  return (icon && CREATE_ICON_MAP[icon]) || Plus;
}
const measured = ref({ w: 232, h: 300 });
const flyoutSide = ref<'right' | 'left'>('right');
const flyoutPos = ref<{ left: number; top: number }>({ left: 0, top: 0 });
const createFlyoutSide = ref<'right' | 'left'>('right');
const createFlyoutPos = ref<{ left: number; top: number }>({ left: 0, top: 0 });
const FLYOUT_CLOSE_DELAY_MS = 180;
let albumsCloseTimer: ReturnType<typeof setTimeout> | null = null;
let albumsOpenedByHover = false;
let lastAlbumPointerType = '';
let createCloseTimer: ReturnType<typeof setTimeout> | null = null;
let createOpenedByHover = false;
let lastCreatePointerType = '';

const count = computed(() => props.items.length);
const isMenuVisible = computed(() => Boolean(props.open && (props.emptyArea || count.value === 1 || props.viewGroups.length > 0)));
/** What the hover card says on a desktop: full name, exact time, folder, tags. */
const sheetInfo = computed(() => (
  isMenuVisible.value && isSheet.value && !props.emptyArea && props.items[0]?.key ? fileInfoOfTile(props.items[0].key) : null
));
const sheetDragEnabled = computed(() => isSheet.value && isMenuVisible.value);
watch(sheetDragEnabled, (active, prev) => {
  if (prev !== undefined && active !== prev) {
    markUiTransition(280);
  }
});
const sheetDrag = useSheetDragPhysics({
  sheetEl: menuEl,
  enabled: sheetDragEnabled,
  onClose: () => emit('close'),
});
const hasCreateMenu = computed(() => Boolean(props.canCreate && props.createOptions && props.createOptions.length > 0));
const canMoveUnified = computed(() =>
  Boolean(props.canMove || props.canImportToQspace || props.canExportToYandex),
);

const shareLabel = computed(() => t('explorerShareGroup'));
const favoriteLabel = computed(() =>
  props.isFavorite ? t('explorerRemoveFromFavorites') : t('explorerAddToFavorites'),
);
const moveLabel = computed(() => t('explorerMoveGroup'));
const downloadLabel = computed(() => t('download'));
const effectiveDeleteLabel = computed(() => props.deleteLabel || t('delete'));
const removeFromAlbumLabel = computed(() => t('photosSelRemoveFromAlbum'));
const hasSecondaryActions = computed(() =>
  Boolean(
    canMoveUnified.value
    || (count.value === 1 && props.canRename)
    || props.canDownload
    || (count.value === 1 && props.canProperties),
  ),
);

const DROPDOWN_WIDTH = 248;

const otherOption = (group: ExplorerContextMenuViewGroup) =>
  group.options.find((option) => option.value !== group.value) ?? group.options[0]!;

function onPickView(groupId: string, value: string): void {
  emit('pick-view', groupId, value);
  emit('close');
}

const positionStyle = computed(() => {
  if (isSheet.value) return sheetDrag.sheetStyle.value;
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800;
  const w = measured.value.w;
  const h = measured.value.h;
  if (props.dropdown) {
    return {
      left: `${Math.round(Math.max(8, Math.min(props.x - DROPDOWN_WIDTH, vw - DROPDOWN_WIDTH - 8)))}px`,
      top: `${Math.round(Math.max(8, props.y))}px`,
    };
  }
  const left = Math.max(8, Math.min(props.x, Math.max(8, vw - w - 10)));
  const top = Math.max(8, Math.min(props.y, Math.max(8, vh - h - 10)));
  return {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
  };
});

const flyoutStyle = computed(() => ({
  left: `${Math.round(flyoutPos.value.left)}px`,
  top: `${Math.round(flyoutPos.value.top)}px`,
}));

const createFlyoutStyle = computed(() => ({
  left: `${Math.round(createFlyoutPos.value.left)}px`,
  top: `${Math.round(createFlyoutPos.value.top)}px`,
}));

function measureMenu(): void {
  const el = menuEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    measured.value = { w: rect.width, h: rect.height };
  }
}

function computeSideFlyout(
  triggerEl: HTMLElement | null,
  targetEl: HTMLElement | null,
  itemCount: number,
): { side: 'right' | 'left'; left: number; top: number } {
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800;
  const menuRect = menuEl.value?.getBoundingClientRect();
  const triggerRect = triggerEl?.getBoundingClientRect();
  const flyoutRect = targetEl?.getBoundingClientRect();

  const fallbackMenuLeft = Number.parseFloat(positionStyle.value.left ?? '') || props.x;
  const fallbackMenuTop = Number.parseFloat(positionStyle.value.top ?? '') || props.y;
  const hasMenuRect = Boolean(menuRect && (menuRect.width > 0 || menuRect.right > 0 || menuRect.left > 0));
  const menuLeft = hasMenuRect ? menuRect!.left : fallbackMenuLeft;
  const menuRight = hasMenuRect ? menuRect!.right : fallbackMenuLeft + measured.value.w;
  const menuTop = hasMenuRect ? menuRect!.top : fallbackMenuTop;

  const rawFlyoutW = targetEl?.offsetWidth || (flyoutRect && flyoutRect.width > 0 ? flyoutRect.width : 0);
  const flyoutWidth = rawFlyoutW > 0 ? rawFlyoutW : 216;
  const estimatedHeight = Math.min(320, Math.max(1, itemCount) * 32 + 20);
  const rawFlyoutH = targetEl?.offsetHeight || (flyoutRect && flyoutRect.height > 0 ? flyoutRect.height : 0);
  const flyoutHeight = rawFlyoutH > 0 ? rawFlyoutH : estimatedHeight;

  const gap = 6;
  let side: 'right' | 'left' = 'right';
  let left = menuRight + gap;
  if (menuRight + flyoutWidth + 12 > vw && menuLeft - flyoutWidth - gap >= 4) {
    side = 'left';
    left = Math.max(8, menuLeft - flyoutWidth - gap);
  } else if (menuRight + flyoutWidth + 12 > vw) {
    left = Math.max(8, Math.min(menuRight + gap, Math.max(8, vw - flyoutWidth - 8)));
  }

  const hasTriggerRect = Boolean(triggerRect && (triggerRect.height > 0 || triggerRect.top > 0));
  const anchorTop = hasTriggerRect ? triggerRect!.top : menuTop;
  const top = Math.max(8, Math.min(anchorTop - 4, Math.max(8, vh - flyoutHeight - 8)));

  return { side, left, top };
}

function measureFlyout(): void {
  const res = computeSideFlyout(albumTriggerEl.value, flyoutEl.value, (props.albums?.length ?? 0) + 1);
  flyoutSide.value = res.side;
  flyoutPos.value = { left: res.left, top: res.top };
}

function measureCreateFlyout(): void {
  const res = computeSideFlyout(createTriggerEl.value, createFlyoutEl.value, props.createOptions?.length ?? 1);
  createFlyoutSide.value = res.side;
  createFlyoutPos.value = { left: res.left, top: res.top };
}

function cancelCloseAlbums(): void {
  if (albumsCloseTimer !== null) {
    clearTimeout(albumsCloseTimer);
    albumsCloseTimer = null;
  }
}

function scheduleCloseAlbums(): void {
  cancelCloseAlbums();
  albumsCloseTimer = setTimeout(() => {
    albumsCloseTimer = null;
    albumsOpen.value = false;
    albumsOpenedByHover = false;
  }, FLYOUT_CLOSE_DELAY_MS);
}

function openAlbumsFlyout(byHover: boolean, focusFirst = false): void {
  closeCreateFlyout(false);
  cancelCloseAlbums();
  const wasOpen = albumsOpen.value;
  albumsOpen.value = true;
  if (byHover) albumsOpenedByHover = true;
  else if (!wasOpen) albumsOpenedByHover = false;
  measureFlyout();
  void nextTick(() => {
    measureFlyout();
    if (focusFirst) {
      const firstBtn = flyoutEl.value?.querySelector<HTMLButtonElement>('button[role="menuitem"]');
      firstBtn?.focus({ preventScroll: true });
    }
  });
}

function closeAlbumsFlyout(returnFocus = false): void {
  cancelCloseAlbums();
  albumsOpen.value = false;
  albumsOpenedByHover = false;
  if (returnFocus) {
    albumTriggerEl.value?.focus({ preventScroll: true });
  }
}

function cancelCloseCreate(): void {
  if (createCloseTimer !== null) {
    clearTimeout(createCloseTimer);
    createCloseTimer = null;
  }
}

function scheduleCloseCreate(): void {
  cancelCloseCreate();
  createCloseTimer = setTimeout(() => {
    createCloseTimer = null;
    createOpen.value = false;
    createOpenedByHover = false;
  }, FLYOUT_CLOSE_DELAY_MS);
}

function openCreateFlyout(byHover: boolean, focusFirst = false): void {
  closeAlbumsFlyout(false);
  cancelCloseCreate();
  const wasOpen = createOpen.value;
  createOpen.value = true;
  if (byHover) createOpenedByHover = true;
  else if (!wasOpen) createOpenedByHover = false;
  measureCreateFlyout();
  void nextTick(() => {
    measureCreateFlyout();
    if (focusFirst) {
      const firstBtn = createFlyoutEl.value?.querySelector<HTMLButtonElement>('button[role="menuitem"]');
      firstBtn?.focus({ preventScroll: true });
    }
  });
}

function closeCreateFlyout(returnFocus = false): void {
  cancelCloseCreate();
  createOpen.value = false;
  createOpenedByHover = false;
  if (returnFocus) {
    createTriggerEl.value?.focus({ preventScroll: true });
  }
}

let pointerInsideMenu = false;
let pointerInsideTimer: ReturnType<typeof setTimeout> | null = null;
let listenersAttached = false;

function isInsideMenuOrFlyout(node: Node | null): boolean {
  if (!node) return false;
  return Boolean(
    menuEl.value?.contains(node)
    || flyoutEl.value?.contains(node)
    || createFlyoutEl.value?.contains(node),
  );
}

function clearPointerInsideTimer(): void {
  if (pointerInsideTimer !== null) {
    clearTimeout(pointerInsideTimer);
    pointerInsideTimer = null;
  }
}

function markPointerInside(): void {
  pointerInsideMenu = true;
  clearPointerInsideTimer();
  pointerInsideTimer = setTimeout(() => {
    pointerInsideMenu = false;
    pointerInsideTimer = null;
  }, 0);
}

function focusAndMeasureMenu(): void {
  void nextTick(() => {
    measureMenu();
    menuEl.value?.focus({ preventScroll: true });
  });
}

function onOutsidePointerDown(event: Event): void {
  if (!menuEl.value) return;
  const target = event.target as Node | null;
  if (isInsideMenuOrFlyout(target)) return;
  if ((target as Element | null)?.closest?.('[data-ctx-backdrop]')) return;
  emit('close');
}

function onMenuFocusOut(event: FocusEvent): void {
  if (!isMenuVisible.value || pointerInsideMenu || isSheet.value) return;
  const next = event.relatedTarget as Node | null;
  if (!next || !isInsideMenuOrFlyout(next)) {
    emit('close');
  }
}

function onDocFocusIn(event: FocusEvent): void {
  if (isSheet.value) return;
  if (!menuEl.value) return;
  const target = event.target as Node | null;
  if (target && !isInsideMenuOrFlyout(target)) {
    emit('close');
  }
}

function onWindowBlur(): void {
  emit('close');
}

function onWindowScroll(event: Event): void {
  if (isSheet.value) return;
  if (!menuEl.value) return;
  const target = event.target as Node | null;
  if (isInsideMenuOrFlyout(target)) return;
  emit('close');
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
  }
}

function attachListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;
  window.addEventListener('pointerdown', onOutsidePointerDown, true);
  window.addEventListener('mousedown', onOutsidePointerDown, true);
  window.addEventListener('click', onOutsidePointerDown, true);
  window.addEventListener('keydown', onWindowKeydown, true);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('scroll', onWindowScroll, true);
  document.addEventListener('focusin', onDocFocusIn, true);
}

function detachListeners(): void {
  clearPointerInsideTimer();
  pointerInsideMenu = false;
  if (!listenersAttached) return;
  listenersAttached = false;
  window.removeEventListener('pointerdown', onOutsidePointerDown, true);
  window.removeEventListener('mousedown', onOutsidePointerDown, true);
  window.removeEventListener('click', onOutsidePointerDown, true);
  window.removeEventListener('keydown', onWindowKeydown, true);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('scroll', onWindowScroll, true);
  document.removeEventListener('focusin', onDocFocusIn, true);
}

let unregisterBack: (() => void) | null = null;
function clearBackHandler(): void {
  unregisterBack?.();
  unregisterBack = null;
}

watch(isMenuVisible, (visible) => {
  sheetSubmenu.value = null;
  submenuDirection.value = 'fwd';
  closeAlbumsFlyout();
  closeCreateFlyout();
  lastAlbumPointerType = '';
  lastCreatePointerType = '';
  if (visible) {
    sheetDrag.reset();
    attachListeners();
    focusAndMeasureMenu();
    clearBackHandler();
    unregisterBack = registerBackHandler(() => {
      if (!isMenuVisible.value) return false;
      if (sheetSubmenu.value !== null) {
        sheetSubmenu.value = null;
        return true;
      }
      emit('close');
      return true;
    });
  } else {
    clearBackHandler();
    detachListeners();
  }
}, { immediate: true });

watch(sheetSubmenu, (next) => {
  submenuDirection.value = next ? 'fwd' : 'back';
  if (!isMenuVisible.value || !isSheet.value) return;
  markPointerInside();
  void nextTick(() => {
    menuEl.value?.focus({ preventScroll: true });
  });
});

watch(() => [props.x, props.y] as const, () => {
  if (isMenuVisible.value) {
    closeAlbumsFlyout();
    closeCreateFlyout();
    focusAndMeasureMenu();
  }
});

watch(() => props.albums?.length, () => {
  if (isMenuVisible.value && albumsOpen.value) {
    void nextTick(measureFlyout);
  }
});

watch(() => props.createOptions?.length, () => {
  if (isMenuVisible.value && createOpen.value) {
    void nextTick(measureCreateFlyout);
  }
});

onBeforeUnmount(() => {
  clearBackHandler();
  cancelCloseAlbums();
  cancelCloseCreate();
  detachListeners();
});

function onOpen(): void {
  const first = props.items[0];
  if (first) emit('open', first);
  emit('close');
}

function onOpenNewTab(): void {
  const first = props.items[0];
  if (first) emit('open-new-tab', first);
  emit('close');
}

function onCreateTriggerPointerEnter(event: PointerEvent): void {
  if (event.pointerType) {
    lastCreatePointerType = event.pointerType;
  }
}

function onCreateTriggerEnter(): void {
  if (isSheet.value || lastCreatePointerType === 'touch') return;
  openCreateFlyout(true);
}

function onCreateTriggerFocusIn(): void {
  cancelCloseCreate();
}

function onCreateTriggerPointerDown(event: PointerEvent): void {
  lastCreatePointerType = event.pointerType || 'mouse';
}

function onCreateTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    event.stopPropagation();
    if (isSheet.value) {
      sheetSubmenu.value = 'create';
      return;
    }
    openCreateFlyout(false, true);
  } else if (event.key === 'ArrowLeft' && createOpen.value) {
    event.preventDefault();
    event.stopPropagation();
    closeCreateFlyout(true);
  } else if (event.key === 'Enter' || event.key === ' ') {
    lastCreatePointerType = 'keyboard';
  }
}

function onCreateFlyoutKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    event.stopPropagation();
    closeCreateFlyout(true);
  }
}

function onCreateTriggerClick(): void {
  const pointerType = lastCreatePointerType;
  lastCreatePointerType = '';
  if (isSheet.value) {
    sheetSubmenu.value = 'create';
    return;
  }
  if (!createOpen.value) {
    openCreateFlyout(false);
    return;
  }
  if (pointerType === 'touch' || pointerType === 'keyboard' || !createOpenedByHover) {
    closeCreateFlyout();
    return;
  }
  cancelCloseCreate();
  void nextTick(measureCreateFlyout);
}

function onPickCreateOption(kind: string): void {
  emit('create-item', kind, props.items);
  emit('close');
}

function onShare(): void {
  emit('share', props.items);
  emit('close');
}

function onCopyLink(): void {
  emit('copy-link', props.items);
  emit('close');
}

function onAlbumTriggerPointerEnter(event: PointerEvent): void {
  if (event.pointerType) {
    lastAlbumPointerType = event.pointerType;
  }
}

function onAlbumTriggerEnter(): void {
  if (isSheet.value || lastAlbumPointerType === 'touch') return;
  openAlbumsFlyout(true);
}

function onAlbumTriggerFocusIn(): void {
  cancelCloseAlbums();
}

function onAlbumTriggerPointerDown(event: PointerEvent): void {
  lastAlbumPointerType = event.pointerType || 'mouse';
}

function onAlbumTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    event.stopPropagation();
    if (isSheet.value) {
      sheetSubmenu.value = 'albums';
      return;
    }
    openAlbumsFlyout(false, true);
  } else if (event.key === 'ArrowLeft' && albumsOpen.value) {
    event.preventDefault();
    event.stopPropagation();
    closeAlbumsFlyout(true);
  } else if (event.key === 'Enter' || event.key === ' ') {
    lastAlbumPointerType = 'keyboard';
  }
}

function onFlyoutKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    event.stopPropagation();
    closeAlbumsFlyout(true);
  }
}

function onAlbumTriggerClick(): void {
  const pointerType = lastAlbumPointerType;
  lastAlbumPointerType = '';
  if (isSheet.value) {
    sheetSubmenu.value = 'albums';
    return;
  }
  if (!albumsOpen.value) {
    openAlbumsFlyout(false);
    return;
  }
  if (pointerType === 'touch' || pointerType === 'keyboard' || !albumsOpenedByHover) {
    closeAlbumsFlyout();
    return;
  }
  cancelCloseAlbums();
  void nextTick(measureFlyout);
}

function onPickAlbum(albumId: string): void {
  emit('add-to-album', albumId, props.items);
  emit('close');
}

function onCreateNewAlbum(): void {
  emit('add-to-album', undefined, props.items);
  emit('close');
}

function onRemoveFromAlbum(): void {
  emit('remove-from-album', props.items);
  emit('close');
}

function onToggleFavorite(): void {
  emit('toggle-favorite', props.items);
  emit('close');
}

function onMoveUnified(): void {
  emit('move-unified', props.items);
  emit('close');
}

function onRename(): void {
  const first = props.items[0];
  if (first) emit('rename', first);
  emit('close');
}

function onDownload(): void {
  emit('download', props.items);
  emit('close');
}

function onProperties(): void {
  const first = props.items[0];
  if (first) emit('properties', first);
  emit('close');
}

function onDelete(): void {
  emit('delete', props.items);
  emit('close');
}

function onCreateFolder(): void {
  emit('create-folder');
  emit('close');
}

function onAdd(): void {
  emit('add');
  emit('close');
}

function onRefresh(): void {
  emit('refresh');
  emit('close');
}
</script>

<style scoped>
.explorer-ctx-menu {
  position: fixed;
  z-index: 1900;
  min-width: 216px;
  max-width: min(296px, calc(100vw - 16px));
  padding: 6px;
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--explorer-glass-bg-deep, var(--ui-surface-elevated));
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  box-shadow: var(--ui-glass-surface-shadow, var(--shadow-dropdown));
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--ui-text);
  outline: none;
  transform-origin: top left;
}

.explorer-ctx-header {
  padding: 4px 10px 6px;
  font-size: 11px;
  font-weight: 700;
  color: var(--ui-glass-accent-text, var(--color-brands));
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  margin-bottom: 2px;
}

:slotted(.explorer-ctx-item),
.explorer-ctx-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
:slotted(.explorer-ctx-item:hover:not(:disabled)),
.explorer-ctx-item:hover,
.explorer-ctx-item.is-submenu-open {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
}
.explorer-ctx-item.danger {
  color: var(--ui-danger, #d14343);
}
.explorer-ctx-item.danger:hover {
  background: color-mix(in srgb, var(--ui-danger, #d14343) 14%, transparent);
}

.explorer-ctx-chevron {
  margin-left: auto;
  flex: none;
  opacity: 0.72;
}

.explorer-ctx-flyout {
  position: fixed;
  z-index: 1910;
  min-width: 204px;
  max-width: min(272px, calc(100vw - 16px));
  max-height: min(320px, calc(100dvh - 16px));
  padding: 6px;
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--explorer-glass-bg-deep, var(--ui-surface-elevated));
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  box-shadow: var(--ui-glass-surface-shadow, var(--shadow-dropdown));
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--ui-text);
  outline: none;
  overflow: visible;
  transform-origin: top left;
}
.explorer-ctx-flyout[data-flyout-side="left"] {
  transform-origin: top right;
}
.explorer-ctx-flyout::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: -10px;
  width: 10px;
}
.explorer-ctx-flyout[data-flyout-side="left"]::before {
  left: auto;
  right: -10px;
}
.explorer-ctx-flyout-scroll {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.explorer-ctx-sub-item {
  padding: 6px 9px;
  font-size: 12.5px;
}
.explorer-ctx-sub-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.explorer-ctx-album-icon {
  flex: none;
}
.explorer-ctx-check {
  flex: none;
  color: var(--ui-glass-accent-text, var(--color-brands));
}
.explorer-ctx-new-album {
  color: var(--ui-glass-accent-text, var(--color-brands));
  font-weight: 500;
}

.explorer-ctx-sep {
  height: 1px;
  margin: 3px 6px;
  background: var(--ui-glass-border, var(--ui-border));
}
:slotted(.explorer-ctx-item:focus-visible),
.explorer-ctx-item:focus-visible,
.explorer-ctx-sub-item:focus-visible,
.explorer-ctx-back:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: -2px;
}

.explorer-ctx-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1899;
  background: rgba(0, 0, 0, 0.36);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
}

.explorer-ctx-menu.is-sheet {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  top: auto;
  width: 100%;
  min-width: 0;
  max-width: 100vw;
  border-radius: 24px 24px 0 0;
  border-bottom: 0;
  padding: 8px 10px max(12px, env(safe-area-inset-bottom, 0px));
  max-height: min(78dvh, 560px);
  overflow-y: auto;
  overscroll-behavior: contain;
  transform-origin: bottom center;
  box-sizing: border-box;
  transform: translate3d(0, 0px, 0);
  will-change: transform;
  backface-visibility: hidden;
}

.explorer-ctx-menu.is-sheet :slotted(.explorer-ctx-item),
.explorer-ctx-menu.is-sheet .explorer-ctx-item {
  min-height: 44px;
  font-size: 14px;
  padding: 10px 14px;
  border-radius: 999px;
}

/* ----- the top «⋯» of a phone: falls from its button ----- */
.explorer-ctx-backdrop.is-clear {
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
.explorer-ctx-menu.is-dropdown {
  position: fixed;
  z-index: 1900;
  box-sizing: border-box;
  width: 248px;
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 80px);
  overflow-y: auto;
  padding: 6px;
  border-radius: 18px;
  transform-origin: top right;
}
.explorer-ctx-menu.is-dropdown :slotted(.explorer-ctx-item),
.explorer-ctx-menu.is-dropdown .explorer-ctx-item {
  min-height: 44px;
  padding: 0 12px;
  border-radius: 12px;
  font-size: 14px;
}
.ctx-drop-enter-active {
  transition: opacity 160ms ease, transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ctx-drop-leave-active {
  transition: opacity 140ms ease, transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ctx-drop-enter-from,
.ctx-drop-leave-to {
  opacity: 0;
  transform: scale(0.92);
}
@media (prefers-reduced-motion: reduce) {
  .ctx-drop-enter-active,
  .ctx-drop-leave-active { transition: opacity 120ms ease; }
  .ctx-drop-enter-from,
  .ctx-drop-leave-to { transform: none; }
}

.explorer-ctx-handle {
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: var(--ui-glass-border, var(--ui-border));
  opacity: 0.72;
  margin: 2px auto 8px;
  flex: none;
}

.explorer-ctx-info {
  padding: 2px 10px 10px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  color: var(--ui-text);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.explorer-ctx-info strong { font-size: 15px; }
.explorer-ctx-info dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 12px;
  margin: 6px 0 0;
}
.explorer-ctx-info dt { color: var(--ui-text-muted); }
.explorer-ctx-info dd { margin: 0; }

.explorer-ctx-sheet-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 4px 8px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  margin-bottom: 4px;
}

.explorer-ctx-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 6px 14px 6px 10px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-glass-accent-text, var(--color-brands));
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.explorer-ctx-back:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
}

.explorer-ctx-sheet-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.explorer-ctx-sheet-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.explorer-ctx-pane {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

:slotted(.explorer-ctx-item),
.explorer-ctx-item,
.explorer-ctx-back {
  -webkit-tap-highlight-color: transparent;
}

.ctx-sheet-fade-enter-active,
.ctx-sheet-fade-leave-active {
  transition: opacity 260ms ease;
}
.ctx-sheet-fade-enter-from,
.ctx-sheet-fade-leave-to {
  opacity: 0;
}

.ctx-sheet-slide-enter-active {
  transition: transform var(--sheet-in);
}
.ctx-sheet-slide-leave-active {
  transition: transform var(--sheet-out);
}
.ctx-sheet-slide-enter-from,
.ctx-sheet-slide-leave-to {
  transform: translate3d(0, 100%, 0);
}

.ctx-sheet-drill-fwd-enter-active,
.ctx-sheet-drill-fwd-leave-active,
.ctx-sheet-drill-back-enter-active,
.ctx-sheet-drill-back-leave-active {
  transition:
    opacity 150ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 150ms cubic-bezier(0.22, 1, 0.36, 1);
}
.ctx-sheet-drill-fwd-enter-from {
  opacity: 0;
  transform: translate3d(18px, 0, 0);
}
.ctx-sheet-drill-fwd-leave-to {
  opacity: 0;
  transform: translate3d(-14px, 0, 0);
}
.ctx-sheet-drill-back-enter-from {
  opacity: 0;
  transform: translate3d(-18px, 0, 0);
}
.ctx-sheet-drill-back-leave-to {
  opacity: 0;
  transform: translate3d(14px, 0, 0);
}

@media (prefers-reduced-motion: reduce) {
  .ctx-sheet-fade-enter-active,
  .ctx-sheet-fade-leave-active,
  .ctx-sheet-slide-enter-active,
  .ctx-sheet-slide-leave-active,
  .ctx-sheet-drill-fwd-enter-active,
  .ctx-sheet-drill-fwd-leave-active,
  .ctx-sheet-drill-back-enter-active,
  .ctx-sheet-drill-back-leave-active {
    transition: none;
  }
}
</style>
