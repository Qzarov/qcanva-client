<template>
  <div
    class="dashboard-sidebar-frame"
    :class="{ 'is-collapsed': isCollapsed, 'is-resizing': isResizing }"
    data-sidebar-frame
  >
    <SharedSidebarShell
      class="dashboard-sidebar explorer-sidebar"
      :class="{
        collapsed: isCollapsed,
        'mobile-open': mobileOpen,
        dragging: isResizing,
      }"
      :style="sidebarInlineStyle"
      :aria-label="t('dashboard')"
      :mobile-open="mobileOpen"
      backdrop-class="dashboard-sidebar-backdrop"
      backdrop-transition="dashboard-sidebar-backdrop"
      @close-mobile="emit('close-mobile')"
    >
      <template #header>
        <span class="sidebar-ice" aria-hidden="true" />
        <header class="dashboard-sidebar-header sb-header" data-sidebar-header>
          <button
            type="button"
            class="sb-brand-mini"
            :aria-label="t('home')"
            :title="`Q Space — ${t('home')}`"
            data-sidebar-brand-home
            @click="onHomeBtnClick"
          >
            Q
            <svg class="sidebar-sprig" viewBox="0 0 34 17" aria-hidden="true">
              <path d="M2 13Q12 4 30 8" fill="none" stroke="#387568" stroke-width="1.6" />
              <path d="M4 12 2 7l6 3-1-7 6 5 2-7 3 6 6-5-1 5 8-2-4 4 6 3-10-2-5 3 1-4-8 5 2-5Z" fill="#45967a" />
              <path d="M4 10Q4 6 8 7Q10 2 15 5Q20 1 24 5Q29 4 31 8Q26 7 24 8Q21 10 17 7Q12 6 10 9Z" fill="#effaff" />
              <circle cx="24" cy="9" r="2.5" fill="#cc5658" />
              <circle cx="28" cy="11" r="2" fill="#ed7870" />
              <circle cx="23.5" cy="8" r=".8" fill="#fff1dc" />
            </svg>
          </button>
          <span class="sb-title dashboard-sidebar-label" data-sidebar-title>{{ sidebarTitle }}</span>
          <div class="sb-header-actions" data-sidebar-header-actions>
            <button
              type="button"
              class="icon-btn"
              :aria-label="t('explorerNewFolder')"
              :title="t('explorerNewFolder')"
              data-sidebar-new-folder
              @click="emit('create-folder', activeOwnedFolderId)"
            >
              <FolderPlus :size="15" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="icon-btn"
              :class="{ active: showFilesInTree }"
              :aria-pressed="showFilesInTree"
              :aria-label="showFilesInTree ? t('explorerHideFilesInTree') : t('explorerShowFilesInTree')"
              :title="showFilesInTree ? t('explorerHideFilesInTree') : t('explorerShowFilesInTree')"
              data-sidebar-toggle-files
              @click="toggleShowFilesInTree()"
            >
              <Eye v-if="showFilesInTree" :size="15" aria-hidden="true" />
              <EyeOff v-else :size="15" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="icon-btn"
              :aria-label="revealLabel"
              :title="revealLabel"
              data-sidebar-reveal-current
              @click="revealCurrentInTree()"
            >
              <Crosshair :size="15" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="icon-btn"
              :aria-label="t('explorerCollapseToFocus')"
              :title="t('explorerCollapseToFocus')"
              data-sidebar-collapse-focus
              @click="collapseToFocus()"
            >
              <ChevronsDownUp :size="15" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="icon-btn"
              :aria-label="collapseSidebarLabel"
              :title="collapseSidebarLabel"
              data-sidebar-collapse-btn
              @click="collapseSidebar()"
            >
              <PanelLeft :size="15" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            class="btn-ghost btn-sm dashboard-sidebar-close"
            :aria-label="t('closeNavigation')"
            :title="t('closeNavigation')"
            data-sidebar-close
            @click="emit('close-mobile')"
          >
            <X :size="18" aria-hidden="true" />
          </button>
        </header>
      </template>

      <div
        ref="scrollContainerRef"
        class="dashboard-sidebar-scroll sb-scroll"
        tabindex="0"
        :aria-label="sidebarTitle"
        data-sidebar-scroll
        @keydown="onTreeKeydown"
      >
        <template v-if="mode === 'media'">
          <slot name="gallery-sidebar" />
        </template>

        <template v-else>
          <button
            type="button"
            v-if="!sidebarNav"
            class="sb-home-btn"
            :class="{ active: activeSection.kind === 'recent' }"
            :aria-current="activeSection.kind === 'recent' ? 'page' : undefined"
            data-sidebar-home-btn
            data-dashboard-section="recent"
            @click="onHomeBtnClick"
          >
            <House :size="15" aria-hidden="true" />
            <span>{{ t('home') }}</span>
            <span
              v-if="incomingAccessRequestsCount > 0"
              class="sb-home-badge"
              :title="locale === 'ru' ? 'Входящие запросы доступа' : 'Incoming access requests'"
            >{{ incomingAccessRequestsCount }}</span>
          </button>

          <nav
            class="dashboard-sidebar-navigation explorer-unified-tree"
            role="tree"
            :aria-label="t('dashboard')"
            data-unified-tree
          >
            <TransitionGroup v-bind="rowMotion">
            <template v-for="row in visibleRows" :key="row.key">
            <div v-if="sidebarNav && row.key === 'qspace:public'" class="tree-sep-line" role="separator"></div>
            <div
              :data-sidebar-home-btn="row.key === 'root:recent' ? '' : undefined"
              role="treeitem"
              class="tree-row"
              :class="{
                active: highlightedRowKey ? row.key === highlightedRowKey : row.active,
                'kbd-focus': highlightedRowKey ? row.key === highlightedRowKey : treeFocusKey === row.key,
                'tree-selected': highlightedRowKey ? row.key === highlightedRowKey : treeSelectedKeys.has(row.key),
                'drag-over': isDropHighlight(row),
                'is-group-node': row.isGroup,
                'is-disabled': row.disabled,
                'is-more-row': row.kind === 'more' || row.kind === 'yandex-more',
                'dashboard-sidebar-folder': row.kind === 'folder',
                'dashboard-sidebar-file': row.kind === 'file' || row.kind === 'yandex-file',
              }"
              :style="{ '--depth': row.depth }"
              :tabindex="row.active || row.key === 'root:recent' ? 0 : undefined"
              :aria-expanded="row.expandable ? row.expanded : undefined"
              :data-tree-key="row.key"
              :data-tree-kind="row.kind"
              :data-dashboard-folder="row.kind === 'folder' ? row.folderId : undefined"
              :data-dashboard-section="row.sectionKind"
              :data-testid="row.key === 'qspace:my-links' ? 'sidebar-my-links' : undefined"
              :data-home-link="row.key === 'qspace:home' ? '' : undefined"
              :data-space="row.key === 'clouds:yandex' ? 'yandex' : undefined"
              :data-cloud="row.key === 'clouds:telegram' ? 'telegram' : undefined"
              :data-yandex-folder="row.kind === 'yandex-dir' ? row.yandexPath : undefined"
              :data-yandex-file="row.kind === 'yandex-file' ? row.yandexPath : undefined"
              :data-shared-space="row.kind === 'album' ? row.albumId : undefined"
              :data-album-id="row.kind === 'album' ? row.albumId : undefined"
              :data-album-source="row.kind === 'album-source' ? (row.sourceFolderId || row.sourceId || undefined) : undefined"
              :data-album-folder="row.kind === 'album-folder' ? row.sourceFolderId : undefined"
              :data-sidebar-file="row.kind === 'file' ? row.fileKey : undefined"
              :data-sidebar-more="row.kind === 'more' ? row.folderId : undefined"
              :data-tree-show-more="row.kind === 'more' || row.kind === 'yandex-more' ? (row.folderId ?? row.yandexPath ?? row.key) : undefined"
              :draggable="row.draggable"
              :aria-current="(highlightedRowKey ? row.key === highlightedRowKey : row.active) ? 'page' : undefined"
              :aria-disabled="row.disabled ? 'true' : undefined"
              :aria-label="row.ariaLabel ?? row.label"
              :title="row.title"
              @focus="sidebarNav && (treeFocusKey = row.key)"
              @keydown.space.self="row.key === 'root:recent' && onHomeSpace($event)"
              @click="onRowClick($event, row)"
              @contextmenu.prevent.stop="onRowContextMenu($event, row)"
              @dragstart="onRowDragStart($event, row)"
              @dragend="onRowDragEnd($event, row)"
              @dragenter="onRowDragEnter($event, row)"
              @dragover="onRowDragOver($event, row)"
              @dragleave="onRowDragLeave($event, row)"
              @drop="onRowDrop($event, row)"
            >
              <button
                v-if="row.expandable"
                type="button"
                class="tree-twisty"
                :class="{ 'sidebar-motion-arrow': sidebarMotion }"
                :aria-label="row.expanded ? t('collapseSubfolders') : t('expandSubfolders')"
                :aria-expanded="row.expanded"
                :data-tree-toggle="row.key"
                :data-sidebar-home-disclosure="row.key === 'root:recent' ? '' : undefined"
                @keydown.enter.stop
                :data-home-disclosure="row.key === 'qspace:home' ? '' : undefined"
                :data-folder-toggle="row.kind === 'folder' ? row.folderId : undefined"
                :data-yandex-toggle="row.kind === 'yandex-root' || row.kind === 'yandex-dir' ? row.yandexPath : undefined"
                :data-album-toggle="row.kind === 'album' ? row.albumId : undefined"
                :data-album-folder-toggle="(row.kind === 'album-source' || row.kind === 'album-folder') && row.albumFolderKey ? row.albumFolderKey : undefined"
                @mousedown.prevent
                @click.stop="toggleNodeExpanded(row)"
              >
                <ChevronDown v-if="!sidebarMotion && row.expanded" :size="14" aria-hidden="true" />
                <ChevronRight v-else :size="14" aria-hidden="true" />
              </button>
              <span v-else class="tree-spacer" aria-hidden="true"></span>

              <span class="dashboard-sidebar-icon" aria-hidden="true">
                <HardDrive v-if="row.key === 'root:qspace' || (sidebarNav && row.key === 'qspace:home')" :size="15" />
                <Cloud v-else-if="row.key === 'root:clouds' || row.kind === 'yandex-root'" :size="15" />
                <Images v-else-if="row.key === 'root:albums'" :size="15" />
                <Users v-else-if="row.key === 'qspace:shared'" :size="15" />
                <Link2 v-else-if="row.key === 'qspace:my-links'" :size="15" />
                <Globe2 v-else-if="row.key === 'qspace:public'" :size="15" />
                <House v-else-if="row.key === 'qspace:home' || row.key === 'root:recent'" :size="15" />
                <Send v-else-if="row.key === 'clouds:telegram'" :size="15" />
                <FolderCog v-else-if="row.kind === 'folder' && row.folderItem?.technical" :size="15" />
                <Folder v-else-if="row.kind === 'folder' || row.kind === 'yandex-dir' || row.kind === 'album-source' || row.kind === 'album-folder'" :size="15" />
                <span
                  v-else-if="row.kind === 'album'"
                  class="tag-dot"
                  :style="{ background: 'var(--ui-brand)', width: '8px', height: '8px' }"
                ></span>
                <template v-else-if="row.kind === 'file' && row.fileItem">
                  <Video v-if="row.fileItem.fileKind === 'video'" :size="15" />
                  <ImageIcon v-else-if="row.fileItem.fileKind === 'image'" :size="15" />
                  <ResourceIcon v-else-if="row.fileItem.fileKind === 'markdown'" kind="text-document" :size="15" />
                  <ResourceIcon v-else-if="row.fileItem.type !== 'drive-file'" :kind="row.fileItem.type" :template-type="row.fileItem.templateType" :size="15" />
                  <FileIcon v-else :size="15" />
                </template>
                <template v-else-if="row.kind === 'yandex-file' && row.yandexItem">
                  <Video v-if="isYandexVideoItem(row.yandexItem)" :size="15" />
                  <ImageIcon v-else-if="row.yandexItem.mediaType === 'image' || row.yandexItem.mime?.toLowerCase().startsWith('image/')" :size="15" />
                  <ResourceIcon v-else-if="isMarkdownFile(row.yandexItem)" kind="text-document" :size="15" />
                  <FileIcon v-else :size="15" />
                </template>
              </span>

              <span class="tree-name dashboard-sidebar-label">{{ row.label }}</span>

              <span
                v-if="row.key === 'root:recent' && incomingAccessRequestsCount > 0"
                class="sb-home-badge"
                :title="locale === 'ru' ? 'Входящие запросы доступа' : 'Incoming access requests'"
              >{{ incomingAccessRequestsCount }}</span>
              <span v-if="row.soon" class="tree-pill">{{ t('explorerSoon') }}</span>
              <button
                v-if="row.kind === 'album' && row.albumId"
                type="button"
                class="tree-alb-share-btn"
                :aria-label="t('share')"
                :title="t('share')"
                :data-share-space="row.albumId"
                @click.stop="emit('share-space', row.albumId)"
              >
                <Share2 :size="13" aria-hidden="true" />
              </button>
              <span v-if="row.meta !== undefined" class="tree-meta">{{ row.meta }}</span>
              <button
                v-if="hasRowMoreButton(row)"
                type="button"
                class="tree-row-more-btn"
                :aria-label="t('groupActions')"
                :title="t('groupActions')"
                :data-tree-folder-more="row.folderId ?? row.yandexPath ?? row.albumId ?? row.key"
                @mousedown.stop
                @click.stop="onRowMoreClick($event, row)"
              >
                <MoreHorizontal :size="14" aria-hidden="true" />
              </button>
              <button
                v-if="row.key === 'root:albums'"
                type="button"
                class="tree-alb-add-btn"
                :aria-label="t('spaceNew')"
                :title="t('spaceNew')"
                data-tree-add-album-btn
                @click.stop="emit('create-space')"
              >
                <Plus :size="13" aria-hidden="true" />
              </button>
            </div>

            </template>
            </TransitionGroup>
            <div class="tree-sep-line" role="separator"></div>
            <div
              role="treeitem"
              class="tree-row"
              :class="{ active: activeSection.kind === 'trash' }"
              style="--depth: 0"
              :tabindex="activeSection.kind === 'trash' ? 0 : undefined"
              data-tree-key="trash"
              data-dashboard-section="trash"
              data-sidebar-trash-btn
              :aria-current="activeSection.kind === 'trash' ? 'page' : undefined"
              :aria-label="t('driveTrash')"
              :title="t('driveTrash')"
              @click="onTrashClick"
            >
              <span class="tree-spacer" aria-hidden="true"></span>
              <span class="dashboard-sidebar-icon" aria-hidden="true">
                <Trash2 :size="15" />
              </span>
              <span class="tree-name dashboard-sidebar-label">{{ t('driveTrash') }}</span>
            </div>
          </nav>
        </template>
      </div>

      <template #footer>
        <div class="sb-mode-switch-wrap">
          <svg class="sidebar-snowbank" viewBox="0 0 264 22" preserveAspectRatio="none" aria-hidden="true">
            <g fill="#aed3ed">
              <path d="M0 9Q7 4 16 7C20 1 37 1 43 9Q53 6 59 13Q70 10 79 16Q87 15 96 20C88 22 70 20 59 21Q50 22 41 20C27 19 15 23 0 21Z"/>
              <path d="M114 20Q119 15 127 17Q133 11 142 17Q149 16 154 20Q141 22 129 20Z"/>
              <path d="M185 20Q194 16 202 17Q209 11 220 14Q226 6 237 10Q246 3 256 7Q260 5 264 6V21Q249 19 237 21Q224 22 214 20Q196 22 185 20Z"/>
            </g>
            <g fill="#f5fbff">
              <path d="M0 8Q8 3 16 6C21 0 36 0 43 8Q54 5 59 12Q69 9 79 15Q88 14 96 20Q88 18 78 19Q69 16 59 18Q51 20 40 17C26 15 13 21 0 17Z"/>
              <path d="M114 20Q119 14 127 16Q133 10 142 16Q149 15 154 20C138 17 133 19 114 20Z"/>
              <path d="M185 20Q194 15 202 16Q209 10 220 13Q226 5 237 9Q246 2 256 6Q260 4 264 5V16Q252 15 241 18Q230 19 218 17Q206 19 199 18Z"/>
              <circle cx="102" cy="17" r="1.4" />
              <circle cx="109" cy="19" r=".8" />
              <circle cx="177" cy="15" r="1.3" />
              <circle cx="171" cy="19" r="1.7" />
              <circle cx="65" cy="7" r="1" />
            </g>
          </svg>
          <div
            class="sb-mode-switch"
            role="tablist"
            :aria-label="locale === 'ru' ? 'Режим работы' : 'Workspace mode'"
            data-sidebar-mode-switch
          >
            <button
              type="button"
              role="tab"
              class="sb-mode-btn"
              :class="{ active: mode !== 'media' }"
              :aria-selected="mode !== 'media'"
              data-mode-btn="files"
              @click="emit('switch-mode', 'files')"
            >
              <FolderTree :size="14" aria-hidden="true" />
              <span>{{ locale === 'ru' ? 'Файлы' : 'Files' }}</span>
            </button>
            <button
              type="button"
              role="tab"
              class="sb-mode-btn"
              :class="{ active: mode === 'media' }"
              :aria-selected="mode === 'media'"
              data-mode-btn="media"
              @click="emit('switch-mode', 'media')"
            >
              <Images :size="14" aria-hidden="true" />
              <span>{{ locale === 'ru' ? 'Медиа' : 'Media' }}</span>
            </button>
          </div>
        </div>

        <footer class="dashboard-sidebar-footer sb-footer">
          <div class="sb-foot-row">
            <AccountMenu placement="sidebar" :compact="false" :show-plugins="true" :show-admin="admin" glass />
          </div>
          <div class="dashboard-sidebar-version sb-version">
            QCanva v{{ appVersion }} ·
            <a
              :href="SOURCE_CODE_URL"
              class="dashboard-sidebar-source"
              target="_blank"
              rel="noopener noreferrer"
              data-source-link
            >{{ t('sourceCode') }}</a>
          </div>
        </footer>
      </template>
    </SharedSidebarShell>

    <div
      class="sb-sash"
      :class="{ active: isResizing, 'collapsed-edge': isCollapsed }"
      role="separator"
      aria-orientation="vertical"
      :aria-label="t('explorerResizeSidebar')"
      :title="t('explorerResizeSidebar')"
      data-sidebar-sash
      @pointerdown="onSashPointerDown"
      @dblclick="onToggleCollapse"
    ></div>
  </div>
</template>

<script lang="ts">
export const SIDEBAR_FILES_PER_FOLDER_LIMIT = 8;
export const SIDEBAR_FILES_EXPAND_STEP = 20;
</script>

<script setup lang="ts">
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Cloud,
  Crosshair,
  Eye,
  EyeOff,
  File as FileIcon,
  Folder,
  FolderCog,
  FolderPlus,
  FolderTree,
  Globe2,
  HardDrive,
  House,
  Image as ImageIcon,
  Images,
  Link2,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Send,
  Share2,
  Trash2,
  Users,
  Video,
  X,
} from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type CSSProperties } from 'vue';
import { driveApi } from '../../api/drive';
import { spacesApi, type SpaceDetails } from '../../api/spaces';
import { isYandexVideoItem, yandexDisk, yandexParentPath, type YandexItem } from '../../api/yandexDisk';
import { SOURCE_CODE_URL } from '../../app-info';
import { LAYOUT, matchesMedia } from '../../composables/layoutMedia';
import { hasDataTransferFiles } from '../../composables/useDriveDropzone';
import { useExplorerGroupDnd, type GroupDragEntry, type GroupDragPayload } from '../../composables/useExplorerGroupDnd';
import {
  SIDEBAR_COLLAPSE_THRESHOLD,
  SIDEBAR_MIN_WIDTH,
  useExplorerLayoutPrefs,
} from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import { useSidebarMotion } from '../../composables/useSidebarMotion';
import { useSpaces } from '../../composables/useSpaces';
import { useYandexDisk } from '../../composables/useYandexDisk';
import {
  isDashboardSectionActive,
  SIDEBAR_FOLDER_CHILD_LIMIT,
  type DashboardFileNavItem,
  type DashboardFolderNavItem,
  type DashboardMoreNavItem,
  type DashboardSection,
  type DashboardSidebarNavItem,
  type SidebarWidthState,
} from '../../dashboard/navigation';
import { displayFileName, isMarkdownFile } from '../../dashboard/thumb-kinds';
import { isFolderWritable } from '../../dashboard/folder-paths';
import AccountMenu from '../AccountMenu.vue';
import ResourceIcon from '../ResourceIcon.vue';
import SharedSidebarShell from '../SharedSidebarShell.vue';

export type ExplorerSidebarMode = 'files' | 'media';

export type TreeRowKind =
  | 'root'
  | 'section'
  | 'folder'
  | 'file'
  | 'more'
  | 'yandex-root'
  | 'yandex-dir'
  | 'yandex-file'
  | 'yandex-more'
  | 'telegram'
  | 'album'
  | 'album-source'
  | 'album-folder';

export interface TreeContextMenuPayload {
  event: MouseEvent;
  nodeKey: string;
  selectedKeys: string[];
  kind: TreeRowKind;
  targetId: string;
}

interface TreeRow {
  key: string;
  parentKey: string | null;
  kind: TreeRowKind;
  label: string;
  ariaLabel?: string;
  title?: string;
  depth: number;
  isGroup?: boolean;
  expandable: boolean;
  expanded: boolean;
  active: boolean;
  draggable: boolean;
  disabled?: boolean;
  soon?: boolean;
  meta?: string | number;
  sectionKind?: string;
  folderId?: string;
  folderItem?: DashboardFolderNavItem;
  fileKey?: string;
  fileItem?: DashboardFileNavItem;
  yandexPath?: string;
  yandexItem?: YandexItem;
  albumId?: string;
  sourceId?: string | null;
  sourceFolderId?: string | null;
  sourceYandexPath?: string | null;
  yandexSubpath?: string | null;
  albumFolderKey?: string;
  moreScopeKey?: string;
  moreAction?: 'expand' | 'open-folder';
}

const appVersion = '2.2';

const props = withDefaults(defineProps<{
  activeSection: DashboardSection;
  feedSection?: string | null;
  mode?: ExplorerSidebarMode;
  widthState?: SidebarWidthState;
  collapsed?: boolean;
  mobileOpen: boolean;
  androidApp?: boolean;
  folders: readonly DashboardSidebarNavItem[];
  /** Unpruned folder list (all depths) so Albums & workspace selection resolve ancestors even when branches are collapsed. */
  allFolders?: readonly { id: string; name: string; parentId: string | null; hasChildren?: boolean }[];
  /** @deprecated No longer highlights or auto-expands folders on Album selection (#14). Kept optional for backwards-compatible typing. */
  albumRelatedFolderIds?: ReadonlySet<string> | null;
  /** @deprecated No longer highlights or auto-expands Yandex folders on Album selection (#14). Kept optional for backwards-compatible typing. */
  albumRelatedYandexPaths?: ReadonlySet<string> | null;
  /** Folder selected in main workspace tiles: expands only its ancestors, highlights & scrolls to it, collapses unrelated branches (#13 & #14). */
  highlightedFolderId?: string | null;
  /** Yandex folder path selected in main workspace tiles: expands only its ancestors, highlights & scrolls to it, collapses unrelated branches (#13 & #14). */
  highlightedYandexPath?: string | null;
  /** Workspace selected keys (e.g. `drive-file:<id>`, `folder:<id>`) for exclusive row highlight. */
  selectedWorkspaceKeys?: readonly string[];
  admin?: boolean;
  spaces?: boolean;
  yandexRefreshKey?: number;
  incomingAccessRequestsCount?: number;
  devicesOnlineCount?: number;
  devicesPaired?: boolean;
  folderDragId?: string;
}>(), {
  feedSection: null,
  mode: 'files',
  widthState: 'expanded',
  collapsed: undefined,
  androidApp: false,
  albumRelatedFolderIds: null,
  albumRelatedYandexPaths: null,
  highlightedFolderId: null,
  highlightedYandexPath: null,
  selectedWorkspaceKeys: () => [],
  admin: false,
  spaces: true,
  yandexRefreshKey: 0,
  incomingAccessRequestsCount: 0,
  devicesOnlineCount: 0,
  devicesPaired: false,
});

const emit = defineEmits<{
  select: [section: DashboardSection];
  'switch-mode': [mode: ExplorerSidebarMode];
  'toggle-mobile-drawer': [];
  'toggle-width': [];
  'update:collapsed': [value: boolean];
  'toggle-collapse': [];
  'update:sidebarWidth': [width: number];
  'close-mobile': [];
  'open-file': [file: DashboardFileNavItem];
  'open-yandex-file': [item: YandexItem];
  'create-space': [];
  'share-space': [spaceId: string];
  'create-folder': [parentId: string | null];
  'toggle-folder': [folderId: string];
  'focus-workspace': [];
  'navigate-up': [];
  'tree-contextmenu': [payload: TreeContextMenuPayload];
  'drop-group-to-folder': [payload: { folderId: string | null; drag: GroupDragPayload }];
  'drop-group-to-album': [payload: { albumId: string; drag: GroupDragPayload }];
  'drop-group-to-yandex': [payload: { path: string; drag: GroupDragPayload }];
  'drop-external-files': [payload: { folderId: string | null; files: File[] }];
  'drop-external-files-yandex': [payload: { path: string; files: File[] }];
  'folder-drag-start': [event: DragEvent, folderId: string];
  'folder-drag-end': [event: DragEvent, folderId: string];
  'folder-drag-enter': [event: DragEvent, folderId: string];
  'folder-drag-over': [event: DragEvent, folderId: string];
  'folder-drag-leave': [event: DragEvent, folderId: string];
  'folder-drop': [event: DragEvent, folderId: string];
}>();

const { t, locale } = useI18n();
const prefs = useExplorerLayoutPrefs();
const dnd = useExplorerGroupDnd();
const { status: yandexStatus, load: loadYandexStatus, noteError: noteYandexError } = useYandexDisk();
const { spaces, load: loadSpaces } = useSpaces();

const {
  sidebarCollapsed: prefCollapsed,
  sidebarWidth: prefWidth,
  showFilesInTree,
  toggleShowFilesInTree,
  setSidebarCollapsed,
  setSidebarWidth,
} = prefs;

// Sync controlled `widthState` changes into persistent collapsed state when `collapsed` prop is not used.
watch(() => props.widthState, (next, prev) => {
  if (props.collapsed !== undefined) return;
  if (next === 'collapsed' && prev !== 'collapsed') {
    setSidebarCollapsed(true);
  } else if (next === 'expanded' && prev === 'collapsed') {
    setSidebarCollapsed(false);
  }
});

const isCollapsed = computed(() => {
  if (props.collapsed !== undefined) return props.collapsed;
  if (props.widthState === 'collapsed') return true;
  return prefCollapsed.value;
});

const sidebarInlineStyle = computed<CSSProperties | undefined>(() => {
  if (props.mobileOpen) return undefined;
  if (isCollapsed.value) return { '--sb-w': '0px', width: '0px' };
  return { '--sb-w': `${prefWidth.value}px`, width: `${prefWidth.value}px` };
});

const sidebarTitle = computed(() => (
  props.mode === 'media' ? (locale.value === 'ru' ? 'Медиа' : 'Media') : 'Q Space'
));

const revealLabel = computed(() => (
  locale.value === 'ru' ? 'Показать текущую папку в дереве' : 'Reveal current folder in tree'
));

const collapseSidebarLabel = computed(() => (
  locale.value === 'ru' ? 'Свернуть сайдбар' : 'Collapse sidebar'
));

const { sidebarMotion, rowMotion } = useSidebarMotion();
const sidebarNav = import.meta.env.VITE_QSPACE_SIDEBAR_NAV_ENABLED === '1';
const firstRoot = sidebarNav ? 'root:recent' : 'root:qspace';
const openRoots = ref<Set<string>>(new Set(sidebarMotion ? [] : [firstRoot, 'qspace:home', 'root:clouds', 'root:albums']));

// Local overrides for folder expansion (keeps parent props authoritative when parent updates)
const localFolderOverrides = reactive<Record<string, boolean>>({});
if (sidebarMotion) {
  for (const item of props.folders) {
    if (item.kind !== 'file' && item.kind !== 'more' && item.expanded) {
      localFolderOverrides[item.id] = false;
    }
  }
}
watch(() => props.folders, (items) => {
  for (const item of items) {
    if (item.kind !== 'file' && item.kind !== 'more') {
      if (localFolderOverrides[item.id] === item.expanded) {
        delete localFolderOverrides[item.id];
      }
    }
  }
});

function isFolderExpanded(folder: DashboardFolderNavItem): boolean {
  if (folder.id in localFolderOverrides) return Boolean(localFolderOverrides[folder.id]);
  return folder.expanded;
}

// Per-folder visible file limit (#10: cap at 8 files initially, expand by +20 on "Показать ещё N…")
const folderFileVisibleLimit = reactive<Record<string, number>>({});
function getVisibleFileLimit(scopeKey: string): number {
  return folderFileVisibleLimit[scopeKey] ?? SIDEBAR_FILES_PER_FOLDER_LIMIT;
}
function expandFolderFileLimit(scopeKey: string) {
  folderFileVisibleLimit[scopeKey] = getVisibleFileLimit(scopeKey) + SIDEBAR_FILES_EXPAND_STEP;
}

// Yandex Disk tree state
type YandexNode = { items: YandexItem[] | null; total: number; loading: boolean };
const yandexNodes = reactive<Record<string, YandexNode>>({});
const yandexOpen = ref<string[]>([]);
const isYandexOpen = (path: string) => yandexOpen.value.includes(path);

async function readYandexPath(path: string) {
  if (!yandexNodes[path]) {
    yandexNodes[path] = { items: null, total: 0, loading: false };
  }
  const node = yandexNodes[path];
  node.loading = true;
  try {
    const listing = await yandexDisk.list(path, { limit: 100, sort: 'name' });
    node.items = [...listing.items].sort((a, b) => {
      const dirDiff = Number(b.type === 'dir') - Number(a.type === 'dir');
      if (dirDiff !== 0) return dirDiff;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    node.total = listing.total;
  } catch (error) {
    noteYandexError(error);
    node.items = [];
    node.total = 0;
  } finally {
    node.loading = false;
  }
}

async function toggleYandexPath(path: string) {
  if (isYandexOpen(path)) {
    yandexOpen.value = yandexOpen.value.filter((p) => p !== path && !p.startsWith(path === '/' ? '/' : `${path}/`));
    return;
  }
  if (!yandexNodes[path]?.items) await readYandexPath(path);
  if (!isYandexOpen(path)) yandexOpen.value = [...yandexOpen.value, path];
  const dirs = (yandexNodes[path]?.items ?? [])
    .filter((i) => i.type === 'dir')
    .slice(0, SIDEBAR_FOLDER_CHILD_LIMIT);
  for (const dir of dirs) {
    if (!yandexNodes[dir.path]?.items && !yandexNodes[dir.path]?.loading) {
      void readYandexPath(dir.path);
    }
  }
}

// Albums (`spaces`) lazy source & recursive subfolder expansion
type AlbumSubfolderEntry = { id: string; name: string; parentId: string | null; hasChildren: boolean };
const openAlbums = ref<Set<string>>(new Set());
const openAlbumFolders = ref<Set<string>>(new Set());
const albumDetailsCache = reactive<Record<string, SpaceDetails>>({});
const albumLoading = reactive<Record<string, boolean>>({});
const albumRemoteSubfolders = reactive<Record<string, AlbumSubfolderEntry[]>>({});
const albumRemoteLoaded = reactive<Record<string, boolean>>({});
const albumRemoteLoading = reactive<Record<string, boolean>>({});
const albumRemoteParentById = reactive<Record<string, string | null>>({});

async function ensureAlbumDetailsLoaded(spaceId: string): Promise<SpaceDetails | undefined> {
  if (albumDetailsCache[spaceId]) return albumDetailsCache[spaceId];
  if (albumLoading[spaceId]) return undefined;
  albumLoading[spaceId] = true;
  try {
    const details = await spacesApi.get(spaceId);
    albumDetailsCache[spaceId] = details;
    for (const src of details.sources) {
      if (src.kind === 'qspace' && src.folderId && !albumLocalFolderLookup.value.has(src.folderId)) {
        void ensureRemoteSubfoldersLoaded(src.folderId);
      }
    }
    return details;
  } catch {
    // Non-fatal: keep album row usable even if details fail.
    return undefined;
  } finally {
    albumLoading[spaceId] = false;
  }
}

async function ensureRemoteSubfoldersLoaded(folderId: string): Promise<void> {
  if (!folderId || albumLocalFolderLookup.value.has(folderId) || albumRemoteLoaded[folderId] || albumRemoteLoading[folderId]) {
    return;
  }
  if (typeof driveApi?.getFolderItems !== 'function') {
    albumRemoteLoaded[folderId] = true;
    return;
  }
  albumRemoteLoading[folderId] = true;
  try {
    const res = await driveApi.getFolderItems(folderId, { limit: 100 });
    const subs: AlbumSubfolderEntry[] = (res?.items ?? [])
      .filter((item) => item.kind === 'folder')
      .map((item) => {
        albumRemoteParentById[item.id] = folderId;
        return {
          id: item.id,
          name: item.name,
          parentId: folderId,
          hasChildren: true,
        };
      });
    albumRemoteSubfolders[folderId] = subs;
    albumRemoteLoaded[folderId] = true;
  } catch {
    albumRemoteSubfolders[folderId] = [];
    albumRemoteLoaded[folderId] = true;
  } finally {
    albumRemoteLoading[folderId] = false;
  }
}

async function toggleAlbumExpanded(spaceId: string) {
  const next = new Set(openAlbums.value);
  if (next.has(spaceId)) {
    next.delete(spaceId);
    openAlbums.value = next;
    return;
  }
  next.add(spaceId);
  openAlbums.value = next;
  const details = await ensureAlbumDetailsLoaded(spaceId);
  if (details) {
    for (const src of details.sources) {
      if (src.kind === 'qspace' && src.folderId && !albumLocalFolderLookup.value.has(src.folderId)) {
        void ensureRemoteSubfoldersLoaded(src.folderId);
      }
    }
  }
}

// Organize Q Space folders & files (VS Code order: folders A-Z first, then files A-Z)
const folderLookup = computed(() => {
  const map = new Map<string, DashboardFolderNavItem>();
  for (const item of props.folders) {
    if (item.kind !== 'file' && item.kind !== 'more') {
      map.set(item.id, item);
    }
  }
  return map;
});

type LocalAlbumFolder = { id: string; name: string; parentId: string | null; hasChildren?: boolean };

const albumLocalFolderLookup = computed(() => {
  const map = new Map<string, LocalAlbumFolder>();
  const source: readonly LocalAlbumFolder[] = props.allFolders
    ? props.allFolders
    : [...folderLookup.value.values()];
  for (const f of source) {
    map.set(f.id, f);
  }
  return map;
});

const albumLocalChildFolders = computed(() => {
  const map = new Map<string, LocalAlbumFolder[]>();
  for (const f of albumLocalFolderLookup.value.values()) {
    if (f.parentId) {
      const list = map.get(f.parentId) ?? [];
      list.push(f);
      map.set(f.parentId, list);
    }
  }
  return map;
});

function subfoldersOfInAlbum(folderId: string): AlbumSubfolderEntry[] {
  if (albumLocalFolderLookup.value.has(folderId)) {
    return [...(albumLocalChildFolders.value.get(folderId) ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .map((f) => ({
        id: f.id,
        name: f.name,
        parentId: f.parentId,
        hasChildren: Boolean(f.hasChildren || (albumLocalChildFolders.value.get(f.id)?.length ?? 0) > 0),
      }));
  }
  return [...(albumRemoteSubfolders[folderId] ?? [])]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

async function syncAlbumTreeToActiveSection(section: DashboardSection): Promise<void> {
  if (section.kind !== 'space') return;
  if (!section.folderId && !section.yandexSourceId) return;

  const roots = new Set(openRoots.value);
  roots.add('root:albums');
  openRoots.value = roots;

  const albumsNext = new Set(openAlbums.value);
  albumsNext.add(section.spaceId);
  openAlbums.value = albumsNext;

  await ensureAlbumDetailsLoaded(section.spaceId);

  if (!section.folderId) return;
  const targetFolderId = section.folderId;
  const details = albumDetailsCache[section.spaceId];
  const sourceRootIds = new Set(
    (details?.sources ?? [])
      .filter((s) => s.kind === 'qspace' && s.folderId)
      .map((s) => s.folderId!),
  );

  const openFoldersNext = new Set(openAlbumFolders.value);
  if (albumLocalFolderLookup.value.has(targetFolderId)) {
    let cur = albumLocalFolderLookup.value.get(targetFolderId);
    const visited = new Set<string>();
    while (cur && cur.parentId && !visited.has(cur.parentId)) {
      visited.add(cur.parentId);
      openFoldersNext.add(`${section.spaceId}:${cur.parentId}`);
      if (sourceRootIds.has(cur.parentId)) break;
      cur = albumLocalFolderLookup.value.get(cur.parentId);
    }
    openAlbumFolders.value = openFoldersNext;
    return;
  }

  // Remote album folder (owned by another album member): resolve ancestor chain via remote cache or driveApi.getFolder
  const chain: string[] = [];
  let cursor: string | null | undefined = albumRemoteParentById[targetFolderId];
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    chain.push(cursor);
    if (sourceRootIds.has(cursor)) break;
    cursor = albumRemoteParentById[cursor];
  }
  if (!chain.length && typeof driveApi?.getFolder === 'function') {
    try {
      const info = await driveApi.getFolder(targetFolderId);
      const rawCrumbs = info?.path ?? [];
      const ancestors = rawCrumbs[rawCrumbs.length - 1]?.id === targetFolderId
        ? rawCrumbs.slice(0, -1)
        : rawCrumbs;
      const startIdx = ancestors.findIndex((c) => sourceRootIds.has(c.id));
      const trimmed = startIdx >= 0 ? ancestors.slice(startIdx) : [];
      for (let i = 0; i < trimmed.length; i += 1) {
        const ancestorId = trimmed[i]!.id;
        chain.push(ancestorId);
        const childId = i + 1 < trimmed.length ? trimmed[i + 1]!.id : targetFolderId;
        albumRemoteParentById[childId] = ancestorId;
      }
    } catch {
      // Ignore path lookup errors; folder remains open in workspace.
    }
  }
  for (const ancestorId of chain) {
    openFoldersNext.add(`${section.spaceId}:${ancestorId}`);
  }
  openAlbumFolders.value = openFoldersNext;
  await Promise.all(chain.map((ancestorId) => ensureRemoteSubfoldersLoaded(ancestorId)));
  const leafPrefetches = new Set<string>([targetFolderId]);
  for (const ancestorId of chain) {
    for (const child of albumRemoteSubfolders[ancestorId] ?? []) {
      leafPrefetches.add(child.id);
    }
  }
  await Promise.all([...leafPrefetches].map((id) => ensureRemoteSubfoldersLoaded(id)));
}

function folderAncestors(folderId: string): Set<string> {
  const chain = new Set<string>();
  let cur: { id: string; parentId: string | null } | undefined = albumLocalFolderLookup.value.get(folderId) ?? folderLookup.value.get(folderId);
  const visited = new Set<string>();
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    chain.add(cur.id);
    cur = cur.parentId ? (albumLocalFolderLookup.value.get(cur.parentId) ?? folderLookup.value.get(cur.parentId)) : undefined;
  }
  return chain;
}

function strictFolderAncestors(folderId: string): Set<string> {
  const chain = folderAncestors(folderId);
  chain.delete(folderId);
  return chain;
}

function normalizeYandexTreePath(raw: string): string {
  const stripped = raw.replace(/^disk:/, '').trim();
  if (!stripped || stripped === '/') return '/';
  const withSlash = stripped.startsWith('/') ? stripped : `/${stripped}`;
  return withSlash.replace(/\/+$/, '') || '/';
}

function yandexStrictAncestorPaths(rawPath: string): string[] {
  const normalized = normalizeYandexTreePath(rawPath);
  if (normalized === '/') return [];
  const out: string[] = ['/'];
  const segments = normalized.split('/').filter(Boolean);
  let acc = '';
  for (let i = 0; i < segments.length - 1; i += 1) {
    acc += `/${segments[i]}`;
    out.push(acc);
  }
  return out;
}

const pendingScrollKey = ref<string | null>(null);

/** Container-scoped smooth scroll to a tree row — NEVER calls element.scrollIntoView() which can scroll outer window (#13). */
function scrollRowIntoView(targetKey: string | null): boolean {
  if (!targetKey) return false;
  const container = scrollContainerRef.value;
  if (!container) {
    pendingScrollKey.value = targetKey;
    return false;
  }
  const escaped = targetKey.replace(/["\\]/g, '\\$&');
  const el = container.querySelector<HTMLElement>(`[data-tree-key="${escaped}"]`);
  if (!el) {
    pendingScrollKey.value = targetKey;
    return false;
  }
  pendingScrollKey.value = null;
  const cRect = container.getBoundingClientRect();
  const eRect = el.getBoundingClientRect();
  const hasLayoutRects = cRect.height > 0 || eRect.height > 0;
  const rowTop = hasLayoutRects
    ? (eRect.top - cRect.top + container.scrollTop)
    : el.offsetTop;
  const rowHeight = hasLayoutRects ? eRect.height : (el.offsetHeight || 30);
  const viewTop = container.scrollTop;
  const viewHeight = container.clientHeight;
  const viewBottom = viewTop + viewHeight;
  const margin = 12;
  if (hasLayoutRects && viewHeight > 0 && rowTop >= viewTop + margin && (rowTop + rowHeight) <= viewBottom - margin) {
    return true;
  }
  const targetTop = Math.max(0, Math.round(rowTop - Math.max(0, (viewHeight - rowHeight) / 2)));
  if (typeof container.scrollTo === 'function') {
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  } else {
    container.scrollTop = targetTop;
  }
  return true;
}

function applyQspaceFolderBranch(keepExpanded: Set<string>, mustExpand: Set<string>) {
  for (const folder of folderLookup.value.values()) {
    const exp = isFolderExpanded(folder);
    if (exp && !keepExpanded.has(folder.id)) {
      localFolderOverrides[folder.id] = false;
      if (folder.expanded) emit('toggle-folder', folder.id);
    } else if (!exp && mustExpand.has(folder.id)) {
      localFolderOverrides[folder.id] = true;
      if (!folder.expanded) emit('toggle-folder', folder.id);
    }
  }
}

function collapseToActiveSectionMinimalPath() {
  const section = props.activeSection;
  if (section.kind === 'folder') {
    const keep = folderAncestors(section.folderId);
    const mustExpand = strictFolderAncestors(section.folderId);
    applyQspaceFolderBranch(keep, mustExpand);
    const roots = new Set(openRoots.value);
    if (!sidebarNav) roots.add('root:qspace');
    roots.add('qspace:home');
    openRoots.value = roots;
    yandexOpen.value = [];
  } else if (section.kind === 'yandex') {
    applyQspaceFolderBranch(new Set(), new Set());
    const keepPaths = new Set<string>(['/']);
    const parts = section.path.split('/').filter(Boolean);
    let acc = '';
    for (const part of parts) {
      acc += `/${part}`;
      keepPaths.add(acc);
    }
    yandexOpen.value = yandexOpen.value.filter((p) => keepPaths.has(p));
    const roots = new Set(openRoots.value);
    roots.add('root:clouds');
    openRoots.value = roots;
  } else {
    applyQspaceFolderBranch(new Set(), new Set());
    yandexOpen.value = [];
    if (!sidebarNav && section.kind === 'home') {
      const roots = new Set(openRoots.value);
      roots.add('root:qspace');
      roots.add('qspace:home');
      openRoots.value = roots;
    }
  }
}

const activeOwnedFolderId = computed<string | null>(() => {
  if (props.activeSection.kind !== 'folder') return null;
  const f = folderLookup.value.get(props.activeSection.folderId);
  if (!f || f.role === 'read') return null;
  return f.id;
});

// Auto-collapse accordion on Q Space / Clouds folders when navigating to another folder or exiting (#13 & #14)
watch(() => props.activeSection, async (next, prev) => {
  if (!prev) return;
  if (
    next.kind === prev.kind
    && (next.kind !== 'folder' || (prev.kind === 'folder' && next.folderId === prev.folderId))
    && (next.kind !== 'yandex' || (prev.kind === 'yandex' && next.path === prev.path))
    && (
      next.kind !== 'space'
      || (
        prev.kind === 'space'
        && next.spaceId === prev.spaceId
        && (next.folderId ?? null) === (prev.folderId ?? null)
        && (next.yandexSourceId ?? null) === (prev.yandexSourceId ?? null)
        && (next.yandexSubpath ?? null) === (prev.yandexSubpath ?? null)
      )
    )
  ) {
    return;
  }

  if (sidebarNav && (next.kind === 'shared' || next.kind === 'my-links')) {
    openRoots.value = new Set(openRoots.value).add(firstRoot);
  }
  let nextActiveKey: string | null = null;
  // Clear stale selection/focus highlight whenever navigating away (especially trash/recent/gallery)
  if (next.kind === 'trash' || next.kind === 'recent' || next.kind === 'gallery') {
    treeSelectedKeys.value = new Set();
    treeFocusKey.value = null;
    lastSelectedIdx.value = -1;
    nextActiveKey = next.kind === 'trash' ? 'trash' : null;
  } else {
    nextActiveKey = next.kind === 'folder'
      ? `folder:${next.folderId}`
      : next.kind === 'space'
        ? (
            next.folderId
              ? (visibleRows.value.find((r) => (r.kind === 'album-source' || r.kind === 'album-folder') && r.albumId === next.spaceId && r.sourceFolderId === next.folderId)?.key ?? `album:${next.spaceId}:folder:${next.folderId}`)
              : next.yandexSourceId
                ? `album:${next.spaceId}:src:${next.yandexSourceId}`
                : `album:${next.spaceId}`
          )
        : next.kind === 'yandex'
          ? (next.path === '/' ? 'clouds:yandex' : `yandex:${next.path}`)
          : next.kind === 'home'
            ? 'qspace:home'
            : next.kind === 'shared'
              ? 'qspace:shared'
              : next.kind === 'my-links'
                ? 'qspace:my-links'
                : next.kind === 'public'
                ? 'qspace:public'
                : next.kind === 'spaces'
                  ? 'root:albums'
                  : null;
    if (!nextActiveKey || !treeSelectedKeys.value.has(nextActiveKey) || treeSelectedKeys.value.size > 1) {
      treeSelectedKeys.value = new Set();
    }
    if (treeFocusKey.value && treeFocusKey.value !== nextActiveKey) {
      treeFocusKey.value = null;
    }
    lastSelectedIdx.value = -1;
  }

  if (next.kind === 'space') {
    await syncAlbumTreeToActiveSection(next);
  }

  // Collapse unrelated Q Space & Yandex branches (NO album-related folder auto-expansion per #14!)
  collapseToActiveSectionMinimalPath();

  await nextTick();
  scrollRowIntoView(nextActiveKey ?? findActiveRowKey());
});

// Active section helpers
const feedTopLevelInView = computed(() => (
  props.activeSection.kind === 'recent'
  && !!props.feedSection
  && props.feedSection !== 'recent'
  && props.feedSection !== 'folders'
));

const homeGroupActive = computed(() => (
  props.activeSection.kind === 'home'
  || (props.activeSection.kind === 'folder' && !openRoots.value.has('qspace:home'))
));

function isSectionActive(section: DashboardSection): boolean {
  return isDashboardSectionActive(props.activeSection, section)
    || (feedTopLevelInView.value && props.feedSection === section.kind);
}

// Build flat visible unified tree rows
const visibleRows = computed<TreeRow[]>(() => {
  const rows: TreeRow[] = [];

  const firstOpen = openRoots.value.has(firstRoot);
  const sharedActive = isSectionActive({ kind: 'shared' });
  const linksActive = isSectionActive({ kind: 'my-links' });
  const publicActive = isSectionActive({ kind: 'public' });
  rows.push({
    key: firstRoot,
    sectionKind: sidebarNav ? 'recent' : undefined,
    parentKey: null,
    kind: 'root',
    label: sidebarNav ? t('home') : t('qSpace'),
    depth: 0,
    isGroup: true,
    expandable: true,
    expanded: firstOpen,
    active: sidebarNav && (
      (props.activeSection.kind === 'recent' && !feedTopLevelInView.value)
      || (!firstOpen && (sharedActive || linksActive))
    ),
    draggable: false,
  });

  if (firstOpen) {
    rows.push({
      key: 'qspace:shared',
      parentKey: firstRoot,
      kind: 'section',
      label: t('sharedWithMe'),
      ariaLabel: t('sharedWithMe'),
      title: t('sharedWithMe'),
      depth: 1,
      expandable: false,
      expanded: false,
      active: sharedActive,
      draggable: false,
      sectionKind: 'shared',
    });

    rows.push({
      key: 'qspace:my-links',
      parentKey: firstRoot,
      kind: 'section',
      label: t('myLinks'),
      ariaLabel: t('myLinks'),
      title: t('myLinks'),
      depth: 1,
      expandable: false,
      expanded: false,
      active: linksActive,
      draggable: false,
      sectionKind: 'my-links',
    });
  }

  const publicLabel = sidebarNav
    ? (locale.value === 'ru' ? 'Публичные материалы' : 'Public resources')
    : t('public');
  const publicRow: TreeRow = {
    key: 'qspace:public',
    parentKey: sidebarNav ? null : firstRoot,
    kind: 'section',
    label: publicLabel,
    title: publicLabel,
    depth: sidebarNav ? 0 : 1,
    isGroup: sidebarNav,
    expandable: false,
    expanded: false,
    active: publicActive,
    draggable: false,
    sectionKind: 'public',
  };
  if (!sidebarNav && firstOpen) rows.push(publicRow);

  if (sidebarNav || firstOpen) {
    const storageLabel = sidebarNav ? 'Q Storage' : t('explorerHomeFolder');
    const hasTopSubfolders = [...folderLookup.value.values()].some(
      (f) => !f.parentId || !folderLookup.value.has(f.parentId),
    );
    const hasHomeRootFiles = props.folders.some(
      (item) => item.kind === 'file' && (item.folderId === 'root' || item.folderId === ''),
    );
    const homeExpandable = showFilesInTree.value
      ? (hasTopSubfolders || hasHomeRootFiles)
      : hasTopSubfolders;
    const homeOpen = homeExpandable && openRoots.value.has('qspace:home');
    rows.push({
      key: 'qspace:home',
      parentKey: sidebarNav ? null : firstRoot,
      kind: 'section',
      label: storageLabel,
      title: storageLabel,
      depth: sidebarNav ? 0 : 1,
      isGroup: sidebarNav,
      expandable: homeExpandable,
      expanded: homeOpen,
      active: homeGroupActive.value,
      draggable: false,
      sectionKind: 'home',
    });

    if (homeOpen) {
      appendQspaceFolderRows(rows, 'qspace:home', sidebarNav ? 1 : 2);
    }
  }

  // 2. Clouds -> Yandex Disk, Telegram (soon)
  const cloudsOpen = openRoots.value.has('root:clouds');
  rows.push({
    key: 'root:clouds',
    parentKey: null,
    kind: 'root',
    label: t('explorerClouds'),
    depth: 0,
    isGroup: true,
    expandable: true,
    expanded: cloudsOpen,
    active: false,
    draggable: false,
  });

  if (cloudsOpen) {
    const yandexEnabled = yandexStatus.value?.enabled !== false;
    const yandexConnected = Boolean(yandexStatus.value?.connected);
    if (yandexEnabled) {
      const yandexRootNode = yandexNodes['/'];
      const yandexRootExpandable = !yandexConnected
        ? false
        : yandexRootNode?.items
          ? (showFilesInTree.value
              ? yandexRootNode.items.length > 0
              : yandexRootNode.items.some((i) => i.type === 'dir'))
          : true;
      const rootOpen = yandexRootExpandable && isYandexOpen('/');
      const yandexRootActive = isSectionActive({ kind: 'yandex', path: '/' });
      rows.push({
        key: 'clouds:yandex',
        parentKey: 'root:clouds',
        kind: 'yandex-root',
        label: t('yandexDisk'),
        depth: 1,
        expandable: yandexRootExpandable,
        expanded: rootOpen,
        active: yandexRootActive,
        draggable: yandexConnected,
        yandexPath: '/',
      });
      if (rootOpen) {
        appendYandexRows(rows, '/', 'clouds:yandex', 2);
      }
    }

    rows.push({
      key: 'clouds:telegram',
      parentKey: 'root:clouds',
      kind: 'telegram',
      label: t('explorerTelegram'),
      depth: 1,
      expandable: false,
      expanded: false,
      active: false,
      draggable: false,
      disabled: true,
      soon: true,
    });
  }

  // 3. Альбомы (Spaces)
  const albumsExpandable = spaces.value.length > 0;
  const albumsOpen = albumsExpandable && openRoots.value.has('root:albums');
  rows.push({
    key: 'root:albums',
    parentKey: null,
    kind: 'root',
    label: t('spaces'),
    depth: 0,
    isGroup: true,
    expandable: albumsExpandable,
    expanded: albumsOpen,
    active: isSectionActive({ kind: 'spaces' }),
    draggable: false,
    meta: spaces.value.length || undefined,
    sectionKind: 'spaces',
  });

  if (albumsOpen) {
    const sortedAlbums = [...spaces.value].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    for (const album of sortedAlbums) {
      const aKey = `album:${album.id}`;
      const details = albumDetailsCache[album.id];
      const sources = details?.sources ?? [];
      const hasSources = details ? sources.length > 0 : (album.sourceCount ?? 0) > 0;
      const isExp = hasSources && openAlbums.value.has(album.id);
      rows.push({
        key: aKey,
        parentKey: 'root:albums',
        kind: 'album',
        label: album.name,
        depth: 1,
        expandable: hasSources,
        expanded: isExp,
        active: isSectionActive({ kind: 'space', spaceId: album.id }),
        draggable: false,
        albumId: album.id,
        meta: album.itemCount ?? album.sourceCount ?? undefined,
      });

      if (isExp && sources.length > 0) {
        const appendAlbumSubfolderRows = (
          albumId: string,
          parentFolderId: string,
          parentRowKey: string,
          depth: number,
          visited: Set<string>,
        ) => {
          const subs = subfoldersOfInAlbum(parentFolderId);
          for (const sub of subs) {
            if (visited.has(sub.id)) continue;
            const nextVisited = new Set(visited);
            nextVisited.add(sub.id);
            const afKey = `${albumId}:${sub.id}`;
            const subKey = `album:${albumId}:folder:${sub.id}`;
            const subExpandable = albumLocalFolderLookup.value.has(sub.id)
              ? subfoldersOfInAlbum(sub.id).length > 0
              : albumRemoteLoaded[sub.id]
                ? (albumRemoteSubfolders[sub.id]?.length ?? 0) > 0
                : sub.hasChildren;
            const subExpanded = subExpandable && openAlbumFolders.value.has(afKey);
            const subActive = props.activeSection.kind === 'space'
              && props.activeSection.spaceId === albumId
              && props.activeSection.folderId === sub.id;
            rows.push({
              key: subKey,
              parentKey: parentRowKey,
              kind: 'album-folder',
              label: sub.name,
              depth,
              expandable: subExpandable,
              expanded: subExpanded,
              active: subActive,
              draggable: false,
              albumId,
              sourceFolderId: sub.id,
              albumFolderKey: afKey,
            });
            if (subExpanded) {
              appendAlbumSubfolderRows(albumId, sub.id, subKey, depth + 1, nextVisited);
            }
          }
        };

        for (const src of sources) {
          const isQspace = src.kind === 'qspace' && Boolean(src.folderId);
          const isYandex = src.kind === 'yandex';
          const afKey = isQspace && src.folderId ? `${album.id}:${src.folderId}` : undefined;
          const srcKey = `${aKey}:src:${src.id}`;
          const srcExpandable = isQspace && src.folderId
            ? (
                albumLocalFolderLookup.value.has(src.folderId)
                  ? subfoldersOfInAlbum(src.folderId).length > 0
                  : albumRemoteLoaded[src.folderId]
                    ? (albumRemoteSubfolders[src.folderId]?.length ?? 0) > 0
                    : (src.itemCount ?? 0) > 0
              )
            : false;
          const srcExpanded = Boolean(srcExpandable && afKey && openAlbumFolders.value.has(afKey));
          const srcActive = props.activeSection.kind === 'space'
            && props.activeSection.spaceId === album.id
            && (
              (isQspace && Boolean(src.folderId) && props.activeSection.folderId === src.folderId)
              || (isYandex && props.activeSection.yandexSourceId === src.id && !props.activeSection.yandexSubpath)
            );
          rows.push({
            key: srcKey,
            parentKey: aKey,
            kind: 'album-source',
            label: src.title,
            depth: 2,
            expandable: srcExpandable,
            expanded: srcExpanded,
            active: srcActive,
            draggable: false,
            albumId: album.id,
            sourceId: src.id,
            sourceFolderId: src.folderId,
            sourceYandexPath: src.yandexPath,
            yandexSubpath: isYandex ? '' : null,
            albumFolderKey: afKey,
            meta: src.itemCount ?? undefined,
          });
          if (srcExpanded && isQspace && src.folderId) {
            appendAlbumSubfolderRows(album.id, src.folderId, srcKey, 3, new Set([src.folderId]));
          }
        }
      }
    }
  }

  if (sidebarNav) rows.push(publicRow);
  return rows;
});

function appendQspaceFolderRows(rows: TreeRow[], parentRowKey: string, baseDepth: number) {
  const childFolders = new Map<string | null, DashboardFolderNavItem[]>();
  const childFiles = new Map<string, DashboardFileNavItem[]>();
  const childMore = new Map<string, DashboardMoreNavItem>();

  for (const item of props.folders) {
    if (item.kind === 'file') {
      const list = childFiles.get(item.folderId) ?? [];
      list.push(item);
      childFiles.set(item.folderId, list);
    } else if (item.kind === 'more') {
      childMore.set(item.folderId, item);
    } else {
      const pid = item.parentId && folderLookup.value.has(item.parentId) ? item.parentId : null;
      const list = childFolders.get(pid) ?? [];
      list.push(item);
      childFolders.set(pid, list);
    }
  }

  const walk = (parentId: string | null, parentKey: string, depth: number) => {
    const subFolders = [...(childFolders.get(parentId) ?? [])].sort((a, b) => (
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    ));
    for (const folder of subFolders) {
      const fKey = `folder:${folder.id}`;
      const subSubFolders = childFolders.get(folder.id) ?? [];
      const files = showFilesInTree.value ? (childFiles.get(folder.id) ?? []) : [];
      const expandable = showFilesInTree.value
        ? Boolean(folder.hasChildren || subSubFolders.length > 0 || files.length > 0 || childMore.has(folder.id))
        : Boolean(folder.hasChildren || subSubFolders.length > 0);
      const expanded = expandable && isFolderExpanded(folder);
      const active = isSectionActive({ kind: 'folder', folderId: folder.id });
      rows.push({
        key: fKey,
        parentKey,
        kind: 'folder',
        label: folder.name,
        depth,
        expandable,
        expanded,
        active,
        draggable: folder.draggable,
        folderId: folder.id,
        folderItem: folder,
      });

      if (expanded) {
        walk(folder.id, fKey, depth + 1);
        if (showFilesInTree.value) {
          const resolveFileName = (file: DashboardFileNavItem) => (
            file.title || (file as unknown as { name?: string }).name || ''
          ).trim();
          const sortedFiles = [...files].sort((a, b) => (
            resolveFileName(a).localeCompare(resolveFileName(b), undefined, { sensitivity: 'base' })
          ));
          const scopeKey = `qspace:${folder.id}`;
          const visibleLimit = getVisibleFileLimit(scopeKey);
          const visibleFiles = sortedFiles.slice(0, visibleLimit);
          const hiddenLocalCount = Math.max(0, sortedFiles.length - visibleFiles.length);
          for (const file of visibleFiles) {
            const rawName = resolveFileName(file);
            const isMd = file.fileKind === 'markdown' || (file.type === 'drive-file' && isMarkdownFile({ name: rawName }));
            rows.push({
              key: `file:${file.key}`,
              parentKey: fKey,
              kind: 'file',
              label: (isMd ? displayFileName(rawName) : rawName) || t('untitled'),
              title: isMd && rawName ? rawName : undefined,
              depth: depth + 1,
              expandable: false,
              expanded: false,
              active: false,
              draggable: true,
              folderId: folder.id,
              fileKey: file.key,
              fileItem: file,
            });
          }
          const moreItem = childMore.get(folder.id);
          const totalRemaining = hiddenLocalCount + (moreItem?.count ?? 0);
          if (totalRemaining > 0) {
            const label = hiddenLocalCount > 0
              ? (locale.value === 'ru' ? `Показать ещё ${totalRemaining}…` : `Show ${totalRemaining} more…`)
              : t('sidebarMoreItems').replace('{n}', String(moreItem!.count));
            rows.push({
              key: moreItem ? `more:${moreItem.key}` : `more:${folder.id}`,
              parentKey: fKey,
              kind: 'more',
              label,
              depth: depth + 1,
              expandable: false,
              expanded: false,
              active: false,
              draggable: false,
              folderId: folder.id,
              moreScopeKey: scopeKey,
              moreAction: hiddenLocalCount > 0 ? 'expand' : 'open-folder',
            });
          }
        }
      }
    }
  };

  walk(null, parentRowKey, baseDepth);

  if (showFilesInTree.value) {
    const rootFiles = [...(childFiles.get('root') ?? []), ...(childFiles.get('') ?? [])];
    if (rootFiles.length) {
      const resolveFileName = (file: DashboardFileNavItem) => (
        file.title || (file as unknown as { name?: string }).name || ''
      ).trim();
      const sortedRootFiles = [...rootFiles].sort((a, b) => (
        resolveFileName(a).localeCompare(resolveFileName(b), undefined, { sensitivity: 'base' })
      ));
      const rootScopeKey = 'qspace:root';
      const visibleLimit = getVisibleFileLimit(rootScopeKey);
      const visibleRootFiles = sortedRootFiles.slice(0, visibleLimit);
      const hiddenLocalCount = Math.max(0, sortedRootFiles.length - visibleRootFiles.length);
      for (const file of visibleRootFiles) {
        const mappedName = resolveFileName(file);
        const isMd = file.fileKind === 'markdown' || (file.type === 'drive-file' && isMarkdownFile({ name: mappedName }));
        rows.push({
          key: `file:${file.key}`,
          parentKey: parentRowKey,
          kind: 'file',
          label: (isMd ? displayFileName(mappedName) : mappedName) || t('untitled'),
          title: isMd && mappedName ? mappedName : undefined,
          depth: baseDepth,
          expandable: false,
          expanded: false,
          active: false,
          draggable: true,
          folderId: 'root',
          fileKey: file.key,
          fileItem: file,
        });
      }
      const rootMore = childMore.get('root') ?? childMore.get('');
      const totalRemaining = hiddenLocalCount + (rootMore?.count ?? 0);
      if (totalRemaining > 0) {
        const label = hiddenLocalCount > 0
          ? (locale.value === 'ru' ? `Показать ещё ${totalRemaining}…` : `Show ${totalRemaining} more…`)
          : t('sidebarMoreItems').replace('{n}', String(rootMore!.count));
        rows.push({
          key: rootMore ? `more:${rootMore.key}` : 'more:root',
          parentKey: parentRowKey,
          kind: 'more',
          label,
          depth: baseDepth,
          expandable: false,
          expanded: false,
          active: false,
          draggable: false,
          folderId: 'root',
          moreScopeKey: rootScopeKey,
          moreAction: hiddenLocalCount > 0 ? 'expand' : 'open-folder',
        });
      }
    }
  }
}

function appendYandexRows(rows: TreeRow[], path: string, parentKey: string, depth: number) {
  const node = yandexNodes[path];
  if (!node?.items) return;
  const dirs = node.items.filter((i) => i.type === 'dir');
  const files = showFilesInTree.value ? node.items.filter((i) => i.type !== 'dir') : [];

  for (const dir of dirs) {
    const key = `yandex:${dir.path}`;
    const childNode = yandexNodes[dir.path];
    const dirExpandable = childNode?.items
      ? (showFilesInTree.value
          ? childNode.items.length > 0
          : childNode.items.some((i) => i.type === 'dir'))
      : true;
    const open = dirExpandable && isYandexOpen(dir.path);
    const dirActive = isSectionActive({ kind: 'yandex', path: dir.path });
    rows.push({
      key,
      parentKey,
      kind: 'yandex-dir',
      label: dir.name,
      depth,
      expandable: dirExpandable,
      expanded: open,
      active: dirActive,
      draggable: true,
      yandexPath: dir.path,
      yandexItem: dir,
    });
    if (open) {
      appendYandexRows(rows, dir.path, key, depth + 1);
    }
  }

  if (showFilesInTree.value) {
    const scopeKey = `yandex:${path}`;
    const visibleLimit = getVisibleFileLimit(scopeKey);
    const visibleFiles = files.slice(0, visibleLimit);
    const hiddenLocalFiles = Math.max(0, files.length - visibleFiles.length);
    const unfetchedCount = Math.max(0, (node.total ?? 0) - node.items.length);
    const totalRemaining = hiddenLocalFiles + unfetchedCount;

    for (const file of visibleFiles) {
      const isMd = isMarkdownFile(file);
      rows.push({
        key: `yandex-file:${file.path}`,
        parentKey,
        kind: 'yandex-file',
        label: isMd ? displayFileName(file.name) : file.name,
        title: isMd ? file.name : undefined,
        depth,
        expandable: false,
        expanded: false,
        active: false,
        draggable: true,
        yandexPath: file.path,
        yandexItem: file,
      });
    }

    if (totalRemaining > 0) {
      rows.push({
        key: `yandex-more:${path}`,
        parentKey,
        kind: 'yandex-more',
        label: locale.value === 'ru' ? `Показать ещё ${totalRemaining}…` : `Show ${totalRemaining} more…`,
        depth,
        expandable: false,
        expanded: false,
        active: false,
        draggable: false,
        yandexPath: path,
        moreScopeKey: scopeKey,
        moreAction: hiddenLocalFiles > 0 ? 'expand' : 'open-folder',
      });
    }
  }
}

// Toggle expansion
async function toggleNodeExpanded(row: TreeRow, forceExpand?: boolean) {
  if (row.kind === 'root' || row.key === 'qspace:home') {
    const next = new Set(openRoots.value);
    const shouldOpen = forceExpand ?? !next.has(row.key);
    if (shouldOpen) next.add(row.key);
    else next.delete(row.key);
    openRoots.value = next;
    if (sidebarNav && !shouldOpen && treeFocusKey.value && !visibleRows.value.some(r => r.key === treeFocusKey.value)) {
      treeFocusKey.value = row.key;
    }
    return;
  }
  if (row.kind === 'folder' && row.folderId) {
    const current = row.expanded;
    if (forceExpand !== undefined && current === forceExpand) return;
    const nextExpanded = !current;
    localFolderOverrides[row.folderId] = nextExpanded;
    const folder = folderLookup.value.get(row.folderId);
    if (nextExpanded ? !folder?.expanded : Boolean(folder?.expanded)) {
      emit('toggle-folder', row.folderId);
    }
    return;
  }
  if ((row.kind === 'yandex-root' || row.kind === 'yandex-dir') && row.yandexPath) {
    if (forceExpand === true && isYandexOpen(row.yandexPath)) return;
    if (forceExpand === false && !isYandexOpen(row.yandexPath)) return;
    await toggleYandexPath(row.yandexPath);
    return;
  }
  if (row.kind === 'album' && row.albumId) {
    if (forceExpand === true && openAlbums.value.has(row.albumId)) return;
    if (forceExpand === false && !openAlbums.value.has(row.albumId)) return;
    await toggleAlbumExpanded(row.albumId);
    return;
  }
  if ((row.kind === 'album-source' || row.kind === 'album-folder') && row.albumFolderKey && row.sourceFolderId) {
    const next = new Set(openAlbumFolders.value);
    const shouldOpen = forceExpand ?? !next.has(row.albumFolderKey);
    if (shouldOpen) {
      next.add(row.albumFolderKey);
      openAlbumFolders.value = next;
      if (!albumLocalFolderLookup.value.has(row.sourceFolderId)) {
        await ensureRemoteSubfoldersLoaded(row.sourceFolderId);
        for (const child of albumRemoteSubfolders[row.sourceFolderId] ?? []) {
          void ensureRemoteSubfoldersLoaded(child.id);
        }
      }
    } else {
      next.delete(row.albumFolderKey);
      openAlbumFolders.value = next;
    }
  }
}

// Collapse to focus
function collapseToFocus() {
  const focusKey = treeFocusKey.value || findActiveRowKey();
  const keepRows = new Set<string>(sidebarNav ? [] : ['root:qspace', 'qspace:home']);
  const keepFolders = new Set<string>();
  const keepYandex = new Set<string>();
  const keepAlbums = new Set<string>();
  const keepAlbumFolders = new Set<string>();

  if (focusKey) {
    const rowMap = new Map(visibleRows.value.map((r) => [r.key, r]));
    let cur = rowMap.get(focusKey);
    while (cur) {
      if (cur.kind === 'root' || cur.key === 'qspace:home') keepRows.add(cur.key);
      if (cur.kind === 'folder' && cur.folderId) keepFolders.add(cur.folderId);
      if ((cur.kind === 'yandex-root' || cur.kind === 'yandex-dir') && cur.yandexPath) keepYandex.add(cur.yandexPath);
      if (cur.kind === 'album' && cur.albumId) keepAlbums.add(cur.albumId);
      if ((cur.kind === 'album-source' || cur.kind === 'album-folder') && cur.albumFolderKey) {
        keepAlbumFolders.add(cur.albumFolderKey);
      }
      cur = cur.parentKey ? rowMap.get(cur.parentKey) : undefined;
    }
  } else if (props.activeSection.kind === 'folder') {
    for (const id of folderAncestors(props.activeSection.folderId)) keepFolders.add(id);
  }

  for (const folder of folderLookup.value.values()) {
    const exp = isFolderExpanded(folder);
    const shouldKeep = keepFolders.has(folder.id);
    if (exp && !shouldKeep) {
      localFolderOverrides[folder.id] = false;
      if (folder.expanded) emit('toggle-folder', folder.id);
    }
  }
  yandexOpen.value = yandexOpen.value.filter((p) => keepYandex.has(p));
  openAlbums.value = new Set([...openAlbums.value].filter((id) => keepAlbums.has(id)));
  openAlbumFolders.value = new Set([...openAlbumFolders.value].filter((key) => keepAlbumFolders.has(key)));
  openRoots.value = keepRows;
}

function findActiveRowKey(): string | null {
  return visibleRows.value.find((r) => r.active)?.key ?? null;
}

// Multi-select & Row Activation
const scrollContainerRef = ref<HTMLElement | null>(null);
const treeSelectedKeys = ref<Set<string>>(new Set());
const treeFocusKey = ref<string | null>(null);
const lastSelectedIdx = ref(-1);

const highlightedFileRowKey = computed<string | null>(() => {
  if (treeSelectedKeys.value.size === 1) {
    const [onlyKey] = treeSelectedKeys.value;
    if (onlyKey) {
      const found = visibleRows.value.find(
        (r) => r.key === onlyKey && (r.kind === 'file' || r.kind === 'yandex-file'),
      );
      if (found) return found.key;
    }
  }
  if (showFilesInTree.value && props.selectedWorkspaceKeys && props.selectedWorkspaceKeys.length === 1) {
    const selKey = props.selectedWorkspaceKeys[0]!;
    const found = visibleRows.value.find((r) => {
      if (r.kind === 'file') {
        if (r.fileKey === selKey || r.fileKey?.endsWith(`/${selKey}`)) return true;
        if (r.fileItem && `${r.fileItem.type}:${r.fileItem.id}` === selKey) return true;
      }
      if (r.kind === 'yandex-file' && r.yandexPath) {
        return selKey === `yandex:${r.yandexPath}`;
      }
      return false;
    });
    if (found) return found.key;
  }
  return null;
});

const effectiveHighlightedFolderId = computed<string | null>(() => {
  if (props.highlightedFolderId) return props.highlightedFolderId;
  if (props.selectedWorkspaceKeys && props.selectedWorkspaceKeys.length === 1) {
    const selKey = props.selectedWorkspaceKeys[0]!;
    if (selKey.startsWith('folder:')) {
      return selKey.slice('folder:'.length) || null;
    }
  }
  return null;
});

const effectiveHighlightedYandexPath = computed<string | null>(() => {
  if (props.highlightedYandexPath) return normalizeYandexTreePath(props.highlightedYandexPath);
  if (props.selectedWorkspaceKeys && props.selectedWorkspaceKeys.length === 1) {
    const selKey = props.selectedWorkspaceKeys[0]!;
    if (selKey.startsWith('yandex-folder:')) {
      const raw = selKey.slice('yandex-folder:'.length);
      return raw ? normalizeYandexTreePath(raw) : null;
    }
  }
  return null;
});

const highlightedRowKey = computed<string | null>(() => {
  if (highlightedFileRowKey.value) return highlightedFileRowKey.value;
  if (effectiveHighlightedFolderId.value) return `folder:${effectiveHighlightedFolderId.value}`;
  if (effectiveHighlightedYandexPath.value) {
    return effectiveHighlightedYandexPath.value === '/'
      ? 'clouds:yandex'
      : `yandex:${effectiveHighlightedYandexPath.value}`;
  }
  return null;
});

// #13 & #14: Highlight workspace-selected folder -> expand ONLY its ancestors, collapse unrelated branches, smooth scroll container to it
watch(
  () => visibleRows.value.length,
  async () => {
    if (!pendingScrollKey.value) return;
    await nextTick();
    scrollRowIntoView(pendingScrollKey.value);
  },
);

watch(
  [effectiveHighlightedFolderId, effectiveHighlightedYandexPath],
  async ([nextFolderId, nextYandexPath], prev) => {
    const [prevFolderId, prevYandexPath] = prev ?? [null, null];
    if (nextFolderId === prevFolderId && nextYandexPath === prevYandexPath) return;
    if (!nextFolderId && !nextYandexPath && !prevFolderId && !prevYandexPath) return;

    if (nextFolderId) {
      const roots = new Set(openRoots.value);
      if (!sidebarNav) roots.add('root:qspace');
      roots.add('qspace:home');
      openRoots.value = roots;
      const ancestors = strictFolderAncestors(nextFolderId);
      applyQspaceFolderBranch(ancestors, ancestors);
      yandexOpen.value = [];
      await nextTick();
      scrollRowIntoView(`folder:${nextFolderId}`);
      return;
    }

    if (nextYandexPath) {
      applyQspaceFolderBranch(new Set(), new Set());
      const roots = new Set(openRoots.value);
      roots.add('root:clouds');
      openRoots.value = roots;
      const ancestorPaths = yandexStrictAncestorPaths(nextYandexPath);
      yandexOpen.value = ancestorPaths;
      if (yandexStatus.value?.connected) {
        for (const seg of ancestorPaths) {
          if (!yandexNodes[seg]?.items && !yandexNodes[seg]?.loading) {
            await readYandexPath(seg);
          }
        }
      }
      await nextTick();
      scrollRowIntoView(nextYandexPath === '/' ? 'clouds:yandex' : `yandex:${nextYandexPath}`);
      return;
    }

    // Selection cleared -> collapse back to minimal expanded path for activeSection
    collapseToActiveSectionMinimalPath();
    await nextTick();
    scrollRowIntoView(findActiveRowKey());
  },
  { immediate: true },
);

function isMultiSelectable(row: TreeRow): boolean {
  return row.kind === 'folder' || row.kind === 'file' || row.kind === 'yandex-dir' || row.kind === 'yandex-file' || row.kind === 'album';
}

function hasRowMoreButton(row: TreeRow): boolean {
  if (row.disabled) return false;
  return row.kind === 'folder' || row.kind === 'yandex-dir' || row.kind === 'yandex-root' || row.kind === 'album';
}

function onRowMoreClick(event: MouseEvent, row: TreeRow) {
  if (event.clientX === 0 && event.clientY === 0 && event.currentTarget instanceof HTMLElement) {
    const rect = event.currentTarget.getBoundingClientRect();
    const synthetic = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: Math.round(rect.right),
      clientY: Math.round(rect.bottom),
    });
    onRowContextMenu(synthetic, row);
    return;
  }
  onRowContextMenu(event, row);
}

function activateRow(row: TreeRow) {
  if (row.disabled) return;
  if (row.kind === 'root') {
    if (row.key === 'root:recent') {
      onHomeBtnClick();
    } else if (row.key === 'root:albums') {
      emit('select', { kind: 'spaces' });
    } else {
      void toggleNodeExpanded(row);
    }
    return;
  }
  if (row.kind === 'section' && row.sectionKind) {
    emit('select', { kind: row.sectionKind } as DashboardSection);
    return;
  }
  if (row.kind === 'more') {
    if (row.moreAction === 'expand' && row.moreScopeKey) {
      expandFolderFileLimit(row.moreScopeKey);
      return;
    }
    if (row.folderId) {
      emit('select', { kind: 'folder', folderId: row.folderId });
    }
    return;
  }
  if (row.kind === 'yandex-more') {
    if (row.moreAction === 'expand' && row.moreScopeKey) {
      expandFolderFileLimit(row.moreScopeKey);
      return;
    }
    if (row.yandexPath) {
      emit('select', { kind: 'yandex', path: row.yandexPath });
    }
    return;
  }
  if (row.kind === 'folder' && row.folderId) {
    emit('select', { kind: 'folder', folderId: row.folderId });
    return;
  }
  if (row.kind === 'file' && row.fileItem) {
    emit('open-file', row.fileItem);
    return;
  }
  if ((row.kind === 'yandex-root' || row.kind === 'yandex-dir') && row.yandexPath) {
    emit('select', { kind: 'yandex', path: row.yandexPath });
    return;
  }
  if (row.kind === 'yandex-file' && row.yandexItem) {
    emit('open-yandex-file', row.yandexItem);
    return;
  }
  if (row.kind === 'album' && row.albumId) {
    emit('select', { kind: 'space', spaceId: row.albumId });
    return;
  }
  if ((row.kind === 'album-source' || row.kind === 'album-folder') && row.albumId) {
    if (row.sourceFolderId) {
      emit('select', { kind: 'space', spaceId: row.albumId, folderId: row.sourceFolderId });
    } else if (row.sourceId) {
      emit('select', {
        kind: 'space',
        spaceId: row.albumId,
        yandexSourceId: row.sourceId,
        yandexSubpath: row.yandexSubpath ?? '',
      });
    }
  }
}

function resolveShiftAnchorIdx(): number {
  if (lastSelectedIdx.value >= 0 && lastSelectedIdx.value < visibleRows.value.length) {
    return lastSelectedIdx.value;
  }
  const activeIdx = visibleRows.value.findIndex((r) => r.active && isMultiSelectable(r));
  if (activeIdx >= 0) return activeIdx;
  const firstFolderIdx = visibleRows.value.findIndex((r) => r.kind === 'folder');
  if (firstFolderIdx >= 0) return firstFolderIdx;
  return visibleRows.value.findIndex((r) => isMultiSelectable(r));
}

function onRowClick(event: MouseEvent, row: TreeRow) {
  if (row.disabled) return;
  treeFocusKey.value = row.key;
  const idx = visibleRows.value.findIndex((r) => r.key === row.key);

  if (event.shiftKey && idx >= 0) {
    const anchorIdx = resolveShiftAnchorIdx();
    if (anchorIdx >= 0) {
      if (lastSelectedIdx.value < 0) lastSelectedIdx.value = anchorIdx;
      const [from, to] = [Math.min(anchorIdx, idx), Math.max(anchorIdx, idx)];
      const next = event.ctrlKey || event.metaKey ? new Set(treeSelectedKeys.value) : new Set<string>();
      for (let i = from; i <= to; i += 1) {
        const candidate = visibleRows.value[i];
        if (candidate && isMultiSelectable(candidate)) next.add(candidate.key);
      }
      treeSelectedKeys.value = next;
      return;
    }
  }

  if ((event.ctrlKey || event.metaKey) && isMultiSelectable(row)) {
    const next = new Set(treeSelectedKeys.value);
    if (next.has(row.key)) next.delete(row.key);
    else next.add(row.key);
    treeSelectedKeys.value = next;
    lastSelectedIdx.value = idx;
    return;
  }

  treeSelectedKeys.value = isMultiSelectable(row) ? new Set([row.key]) : new Set();
  lastSelectedIdx.value = idx;
  activateRow(row);
}

function onRowContextMenu(event: MouseEvent, row: TreeRow) {
  if (row.disabled) return;
  treeFocusKey.value = row.key;
  const selected = treeSelectedKeys.value.has(row.key) && treeSelectedKeys.value.size > 1
    ? [...treeSelectedKeys.value]
    : [row.key];
  const targetId = row.folderId ?? row.albumId ?? row.yandexPath ?? row.fileItem?.id ?? row.key;
  emit('tree-contextmenu', {
    event,
    nodeKey: row.key,
    selectedKeys: selected,
    kind: row.kind,
    targetId,
  });
}

// Tree keyboard navigation (Up/Down/Right/Left/Enter/Backspace)
function onTreeKeydown(event: KeyboardEvent) {
  const rows = visibleRows.value;
  if (!rows.length) return;
  const currentIdx = treeFocusKey.value
    ? rows.findIndex((r) => r.key === treeFocusKey.value)
    : rows.findIndex((r) => r.active);
  const idx = currentIdx >= 0 ? currentIdx : 0;
  const currentRow = rows[idx];

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    const next = rows[Math.min(rows.length - 1, idx + 1)];
    if (next) treeFocusKey.value = next.key;
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    const prev = rows[Math.max(0, idx - 1)];
    if (prev) treeFocusKey.value = prev.key;
    return;
  }
  if (event.key === 'ArrowRight' && currentRow) {
    event.preventDefault();
    if (currentRow.expandable && !currentRow.expanded) {
      void toggleNodeExpanded(currentRow, true);
    } else {
      emit('focus-workspace');
    }
    return;
  }
  if (event.key === 'ArrowLeft' && currentRow) {
    event.preventDefault();
    if (currentRow.expandable && currentRow.expanded) {
      void toggleNodeExpanded(currentRow, false);
    } else if (currentRow.parentKey) {
      treeFocusKey.value = currentRow.parentKey;
    }
    return;
  }
  if (event.key === 'Enter' && currentRow) {
    event.preventDefault();
    activateRow(currentRow);
    return;
  }
  if (event.key === 'Backspace') {
    event.preventDefault();
    if (currentRow?.parentKey) {
      const parent = rows.find((r) => r.key === currentRow.parentKey);
      if (parent) {
        treeFocusKey.value = parent.key;
        activateRow(parent);
        return;
      }
    }
    emit('navigate-up');
  }
}

// Group Drag-and-Drop + Spring-Loaded Folders (450ms)
const externalDropKey = ref<string | null>(null);
const internalHomeDropOver = ref(false);

function rowToDragEntry(row: TreeRow): GroupDragEntry | null {
  if (row.kind === 'folder' && row.folderId) {
    return { key: row.key, id: row.folderId, kind: 'folder', name: row.label, folderId: row.folderItem?.parentId ?? null };
  }
  if (row.kind === 'file' && row.fileItem) {
    return { key: row.key, id: row.fileItem.id, kind: row.fileItem.type, name: row.label, folderId: row.fileItem.folderId };
  }
  if ((row.kind === 'yandex-dir' || row.kind === 'yandex-root') && row.yandexPath) {
    const path = normalizeYandexTreePath(row.yandexPath);
    return {
      key: `yandex-folder:${path}`,
      id: path,
      kind: 'yandex-folder',
      name: row.label,
      path,
    };
  }
  if (row.kind === 'yandex-file' && row.yandexPath) {
    const path = normalizeYandexTreePath(row.yandexPath);
    return {
      key: `yandex:${path}`,
      id: path,
      kind: 'yandex-file',
      name: row.label,
      path,
    };
  }
  return null;
}

function isFolderDescendantOrSelf(targetFolderId: string, draggedFolderId: string): boolean {
  if (targetFolderId === draggedFolderId) return true;
  const visited = new Set<string>();
  let cur = folderLookup.value.get(targetFolderId);
  while (cur) {
    if (cur.id === draggedFolderId) return true;
    if (visited.has(cur.id)) break;
    visited.add(cur.id);
    cur = cur.parentId ? folderLookup.value.get(cur.parentId) : undefined;
  }
  return false;
}

function isFolderRowWritable(row: TreeRow): boolean {
  if (row.kind !== 'folder' || !row.folderId) return false;
  const folder = folderLookup.value.get(row.folderId);
  return folder ? isFolderWritable(folder) : false;
}

function canDropGroupOnFolder(targetFolderId: string, payload: GroupDragPayload): boolean {
  const targetFolder = folderLookup.value.get(targetFolderId);
  if (targetFolder && !isFolderWritable(targetFolder)) return false;
  const targetIsOwned = !targetFolder || targetFolder.role === 'owner';
  for (const entry of payload.items) {
    if (entry.kind === 'folder' || entry.key.startsWith('folder:')) {
      if (!targetIsOwned) return false;
      const draggedFolderId = entry.id || entry.key.replace(/^folder:/, '');
      if (draggedFolderId && isFolderDescendantOrSelf(targetFolderId, draggedFolderId)) {
        return false;
      }
      continue;
    }
    if (!targetIsOwned) {
      const yEntry = extractYandexPathFromEntry(entry);
      const isDriveFile = entry.kind === 'drive-file'
        || entry.kind === 'file'
        || entry.kind === 'photo'
        || entry.kind === 'video'
        || entry.key.startsWith('drive-file:')
        || entry.key.startsWith('photo:');
      const isYandexFile = Boolean(yEntry && !yEntry.isDir);
      if (!isDriveFile && !isYandexFile) return false;
    }
  }
  return payload.items.length > 0;
}

function isYandexDropTargetRow(row: TreeRow): boolean {
  if (!yandexStatus.value?.connected) return false;
  return (row.kind === 'yandex-root' || row.kind === 'yandex-dir') && Boolean(row.yandexPath);
}

function extractYandexPathFromEntry(entry: GroupDragEntry): { isDir: boolean; path: string } | null {
  if (
    entry.kind === 'yandex-folder'
    || entry.kind === 'yandex-dir'
    || entry.kind === 'yandex-root'
    || entry.key.startsWith('yandex-folder:')
    || entry.key === 'clouds:yandex'
  ) {
    const raw = entry.path
      || (entry.key === 'clouds:yandex' ? '/' : entry.id)
      || entry.key.replace(/^yandex-folder:/, '');
    if (!raw) return null;
    return { isDir: true, path: normalizeYandexTreePath(raw) };
  }
  if (
    entry.kind === 'yandex-file'
    || entry.key.startsWith('yandex:')
    || entry.key.startsWith('yandex-file:')
  ) {
    const raw = entry.path || entry.id || entry.key.replace(/^(yandex-file:|yandex:)/, '');
    if (!raw) return null;
    return { isDir: false, path: normalizeYandexTreePath(raw) };
  }
  return null;
}

function canDropGroupOnYandex(targetYandexPath: string, payload: GroupDragPayload): boolean {
  if (!yandexStatus.value?.connected || payload.items.length === 0) return false;
  const target = normalizeYandexTreePath(targetYandexPath);
  let hasActionable = false;
  for (const entry of payload.items) {
    const yEntry = extractYandexPathFromEntry(entry);
    if (!yEntry) {
      hasActionable = true;
      continue;
    }
    if (yEntry.path === '/') return false;
    if (yEntry.isDir && (target === yEntry.path || target.startsWith(`${yEntry.path}/`))) {
      return false;
    }
    if (yandexParentPath(yEntry.path) !== target) {
      hasActionable = true;
    }
  }
  return hasActionable;
}

function isSingleTreeFolderDrag(event: DragEvent, payload: GroupDragPayload | null): boolean {
  if (payload) {
    return payload.source === 'tree' && payload.items.length === 1 && payload.items[0]?.kind === 'folder';
  }
  return Boolean(
    props.folderDragId
    || Array.from(event.dataTransfer?.types ?? []).includes('application/x-qcanva-folder'),
  );
}

function isDropHighlight(row: TreeRow): boolean {
  if (externalDropKey.value === row.key) return true;
  if (row.key === 'qspace:home' && internalHomeDropOver.value) return true;
  if (row.folderItem?.dropActive) return true;
  if (row.kind === 'folder' && row.folderId) {
    return dnd.dropTarget.value?.kind === 'folder' && dnd.dropTarget.value.id === row.folderId;
  }
  if ((row.kind === 'yandex-root' || row.kind === 'yandex-dir') && row.yandexPath) {
    return dnd.dropTarget.value?.kind === 'yandex' && dnd.dropTarget.value.id === row.yandexPath;
  }
  if (row.kind === 'album' && row.albumId) {
    return dnd.dropTarget.value?.kind === 'album' && dnd.dropTarget.value.id === row.albumId;
  }
  return false;
}

function onRowDragStart(event: DragEvent, row: TreeRow) {
  if (!row.draggable) return;
  const rowMap = new Map(visibleRows.value.map((r) => [r.key, r]));
  const isMultiGroup = treeSelectedKeys.value.has(row.key) && treeSelectedKeys.value.size > 1;
  const keys = isMultiGroup ? [...treeSelectedKeys.value] : [row.key];
  const entries = keys
    .map((k) => rowMap.get(k))
    .map((r) => (r ? rowToDragEntry(r) : null))
    .filter((entry): entry is GroupDragEntry => entry !== null);
  if (entries.length) {
    dnd.startGroupDrag({ source: 'tree', items: entries }, event);
  }
  if (!isMultiGroup && entries.length <= 1 && row.kind === 'folder' && row.folderId) {
    emit('folder-drag-start', event, row.folderId);
  }
}

function onRowDragEnd(event: DragEvent, row: TreeRow) {
  externalDropKey.value = null;
  internalHomeDropOver.value = false;
  dnd.endGroupDrag();
  if (row.kind === 'folder' && row.folderId) {
    emit('folder-drag-end', event, row.folderId);
  }
}

function scheduleSpringIfExpandable(row: TreeRow) {
  if (row.expandable && !row.expanded) {
    dnd.scheduleSpringExpand(row.key, () => {
      void toggleNodeExpanded(row, true);
    });
  }
}

function resolveGroupDragPayload(event: DragEvent): GroupDragPayload | null {
  const raw = dnd.activeDrag.value
    ?? (typeof event.dataTransfer?.getData === 'function' ? dnd.readGroupDragFromEvent(event) : null);
  if (!raw) return null;
  return {
    source: raw.source,
    items: raw.items.map((item) => ({ ...item })),
    keys: [...raw.keys],
    count: raw.count,
  };
}

function onRowDragEnter(event: DragEvent, row: TreeRow) {
  const payload = resolveGroupDragPayload(event);
  if (payload) {
    if (row.kind === 'folder' && row.folderId) {
      if (isSingleTreeFolderDrag(event, payload)) {
        if (canDropGroupOnFolder(row.folderId, payload)) {
          event.preventDefault();
          dnd.setGroupDropTarget({ kind: 'folder', id: row.folderId });
          scheduleSpringIfExpandable(row);
        }
        emit('folder-drag-enter', event, row.folderId);
      } else if (canDropGroupOnFolder(row.folderId, payload)) {
        event.preventDefault();
        dnd.setGroupDropTarget({ kind: 'folder', id: row.folderId });
        scheduleSpringIfExpandable(row);
      }
    } else if (row.key === 'qspace:home' && payload.items.length > 0) {
      event.preventDefault();
      internalHomeDropOver.value = true;
      scheduleSpringIfExpandable(row);
    } else if (row.kind === 'album' && row.albumId) {
      event.preventDefault();
      dnd.setGroupDropTarget({ kind: 'album', id: row.albumId });
      scheduleSpringIfExpandable(row);
    } else if (isYandexDropTargetRow(row) && canDropGroupOnYandex(row.yandexPath!, payload)) {
      event.preventDefault();
      dnd.setGroupDropTarget({ kind: 'yandex', id: row.yandexPath! });
      scheduleSpringIfExpandable(row);
    } else if (row.expandable && !row.expanded) {
      scheduleSpringIfExpandable(row);
    }
    return;
  }

  const hasLegacyFolderDrag = Boolean(
    props.folderDragId
    || Array.from(event.dataTransfer?.types ?? []).includes('application/x-qcanva-folder'),
  );
  if (hasLegacyFolderDrag) {
    if (row.kind === 'folder' && row.folderId) {
      dnd.setGroupDropTarget({ kind: 'folder', id: row.folderId });
      scheduleSpringIfExpandable(row);
      emit('folder-drag-enter', event, row.folderId);
    } else if (isYandexDropTargetRow(row)) {
      event.preventDefault();
      dnd.setGroupDropTarget({ kind: 'yandex', id: row.yandexPath! });
      scheduleSpringIfExpandable(row);
    } else if (row.expandable && !row.expanded) {
      scheduleSpringIfExpandable(row);
    }
    return;
  }

  if (hasDataTransferFiles(event)) {
    if (isFolderRowWritable(row) || row.key === 'qspace:home' || isYandexDropTargetRow(row)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      externalDropKey.value = row.key;
      scheduleSpringIfExpandable(row);
    } else if (row.expandable && !row.expanded) {
      scheduleSpringIfExpandable(row);
    }
    return;
  }

  if (row.expandable && !row.expanded) {
    scheduleSpringIfExpandable(row);
  }
}

function onRowDragOver(event: DragEvent, row: TreeRow) {
  const payload = resolveGroupDragPayload(event);
  if (payload) {
    if (row.kind === 'folder' && row.folderId) {
      if (isSingleTreeFolderDrag(event, payload)) {
        if (canDropGroupOnFolder(row.folderId, payload)) {
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
          dnd.setGroupDropTarget({ kind: 'folder', id: row.folderId });
          scheduleSpringIfExpandable(row);
        }
        emit('folder-drag-over', event, row.folderId);
      } else if (canDropGroupOnFolder(row.folderId, payload)) {
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        dnd.setGroupDropTarget({ kind: 'folder', id: row.folderId });
        scheduleSpringIfExpandable(row);
      }
    } else if (row.key === 'qspace:home' && payload.items.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      internalHomeDropOver.value = true;
      scheduleSpringIfExpandable(row);
    } else if (row.kind === 'album' && row.albumId) {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      dnd.setGroupDropTarget({ kind: 'album', id: row.albumId });
      scheduleSpringIfExpandable(row);
    } else if (isYandexDropTargetRow(row) && canDropGroupOnYandex(row.yandexPath!, payload)) {
      event.preventDefault();
      event.stopPropagation();
      const hasQspaceItems = payload.items.some((entry) => !extractYandexPathFromEntry(entry));
      if (event.dataTransfer) event.dataTransfer.dropEffect = hasQspaceItems ? 'copy' : 'move';
      dnd.setGroupDropTarget({ kind: 'yandex', id: row.yandexPath! });
      scheduleSpringIfExpandable(row);
    }
    return;
  }

  const hasLegacyFolderDrag = Boolean(
    props.folderDragId
    || Array.from(event.dataTransfer?.types ?? []).includes('application/x-qcanva-folder'),
  );
  if (hasLegacyFolderDrag) {
    if (row.kind === 'folder' && row.folderId) {
      event.preventDefault();
      dnd.setGroupDropTarget({ kind: 'folder', id: row.folderId });
      scheduleSpringIfExpandable(row);
      emit('folder-drag-over', event, row.folderId);
    } else if (isYandexDropTargetRow(row)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      dnd.setGroupDropTarget({ kind: 'yandex', id: row.yandexPath! });
      scheduleSpringIfExpandable(row);
    }
    return;
  }

  if (hasDataTransferFiles(event)) {
    if (isFolderRowWritable(row) || row.key === 'qspace:home' || isYandexDropTargetRow(row)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      externalDropKey.value = row.key;
      scheduleSpringIfExpandable(row);
    }
  }
}

function onRowDragLeave(event: DragEvent, row: TreeRow) {
  const current = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (current && related && current.contains(related)) return;
  dnd.cancelSpringExpand();
  if (externalDropKey.value === row.key) {
    externalDropKey.value = null;
  }
  if (row.key === 'qspace:home') {
    internalHomeDropOver.value = false;
  }
  if (row.kind === 'folder' && row.folderId) {
    if (dnd.dropTarget.value?.kind === 'folder' && dnd.dropTarget.value.id === row.folderId) {
      dnd.setGroupDropTarget(null);
    }
    emit('folder-drag-leave', event, row.folderId);
  } else if ((row.kind === 'yandex-root' || row.kind === 'yandex-dir') && row.yandexPath) {
    if (dnd.dropTarget.value?.kind === 'yandex' && dnd.dropTarget.value.id === row.yandexPath) {
      dnd.setGroupDropTarget(null);
    }
  } else if (row.kind === 'album' && row.albumId) {
    if (dnd.dropTarget.value?.kind === 'album' && dnd.dropTarget.value.id === row.albumId) {
      dnd.setGroupDropTarget(null);
    }
  }
}

function onRowDrop(event: DragEvent, row: TreeRow) {
  dnd.cancelSpringExpand();
  externalDropKey.value = null;
  internalHomeDropOver.value = false;

  const payload = resolveGroupDragPayload(event);
  if (payload) {
    if (row.kind === 'folder' && row.folderId) {
      if (isSingleTreeFolderDrag(event, payload)) {
        event.preventDefault();
        emit('folder-drop', event, row.folderId);
      } else if (canDropGroupOnFolder(row.folderId, payload)) {
        event.preventDefault();
        event.stopPropagation();
        emit('drop-group-to-folder', { folderId: row.folderId, drag: payload });
        treeSelectedKeys.value = new Set();
      }
    } else if (row.key === 'qspace:home' && payload.items.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      emit('drop-group-to-folder', { folderId: null, drag: payload });
      treeSelectedKeys.value = new Set();
    } else if (row.kind === 'album' && row.albumId) {
      event.preventDefault();
      event.stopPropagation();
      emit('drop-group-to-album', { albumId: row.albumId, drag: payload });
      treeSelectedKeys.value = new Set();
    } else if (isYandexDropTargetRow(row) && canDropGroupOnYandex(row.yandexPath!, payload)) {
      event.preventDefault();
      event.stopPropagation();
      emit('drop-group-to-yandex', { path: row.yandexPath!, drag: payload });
      treeSelectedKeys.value = new Set();
    }
    dnd.endGroupDrag();
    return;
  }

  const hasLegacyFolderDrag = Boolean(
    props.folderDragId
    || Array.from(event.dataTransfer?.types ?? []).includes('application/x-qcanva-folder'),
  );
  if (hasLegacyFolderDrag) {
    if (row.kind === 'folder' && row.folderId) {
      event.preventDefault();
      emit('folder-drop', event, row.folderId);
    } else if (isYandexDropTargetRow(row)) {
      const legacyFolderId = props.folderDragId || event.dataTransfer?.getData('application/x-qcanva-folder') || '';
      if (legacyFolderId) {
        event.preventDefault();
        event.stopPropagation();
        const folder = folderLookup.value.get(legacyFolderId);
        const key = `folder:${legacyFolderId}`;
        emit('drop-group-to-yandex', {
          path: row.yandexPath!,
          drag: {
            source: 'tree',
            items: [{
              key,
              id: legacyFolderId,
              kind: 'folder',
              name: folder?.name,
              folderId: folder?.parentId ?? null,
            }],
            keys: [key],
            count: 1,
          },
        });
      }
    }
    dnd.endGroupDrag();
    return;
  }

  if (hasDataTransferFiles(event)) {
    if (isFolderRowWritable(row) || row.key === 'qspace:home') {
      event.preventDefault();
      event.stopPropagation();
      const files = Array.from(event.dataTransfer?.files || []);
      if (files.length > 0) {
        emit('drop-external-files', {
          folderId: row.kind === 'folder' ? row.folderId! : null,
          files,
        });
      }
    } else if (isYandexDropTargetRow(row)) {
      event.preventDefault();
      event.stopPropagation();
      const files = Array.from(event.dataTransfer?.files || []);
      if (files.length > 0) {
        emit('drop-external-files-yandex', {
          path: row.yandexPath!,
          files,
        });
      }
    }
  }
  dnd.endGroupDrag();
}

function onHomeSpace(event: KeyboardEvent) {
  event.preventDefault();
  onHomeBtnClick();
}

function onHomeBtnClick() {
  treeSelectedKeys.value = new Set();
  treeFocusKey.value = null;
  lastSelectedIdx.value = -1;
  emit('select', { kind: 'recent' });
}

function onTrashClick() {
  treeSelectedKeys.value = new Set();
  treeFocusKey.value = null;
  lastSelectedIdx.value = -1;
  emit('select', { kind: 'trash' });
}

async function revealCurrentInTree() {
  if (isCollapsed.value) {
    setSidebarCollapsed(false);
    emit('update:collapsed', false);
  }
  let targetKey: string | null = null;
  if (props.activeSection.kind === 'folder') {
    const roots = new Set(openRoots.value);
    if (!sidebarNav) roots.add('root:qspace');
    roots.add('qspace:home');
    openRoots.value = roots;
    const chain = folderAncestors(props.activeSection.folderId);
    for (const id of chain) {
      if (id === props.activeSection.folderId) continue;
      const folder = folderLookup.value.get(id);
      if (folder && !isFolderExpanded(folder)) {
        localFolderOverrides[id] = true;
        if (!folder.expanded) emit('toggle-folder', id);
      }
    }
    targetKey = `folder:${props.activeSection.folderId}`;
  } else if (props.activeSection.kind === 'space') {
    const roots = new Set(openRoots.value);
    roots.add('root:albums');
    openRoots.value = roots;
    if (props.activeSection.folderId || props.activeSection.yandexSourceId) {
      await syncAlbumTreeToActiveSection(props.activeSection);
      await nextTick();
      targetKey = findActiveRowKey() ?? `album:${props.activeSection.spaceId}`;
    } else {
      targetKey = `album:${props.activeSection.spaceId}`;
    }
  } else if (props.activeSection.kind === 'yandex') {
    const roots = new Set(openRoots.value);
    roots.add('root:clouds');
    openRoots.value = roots;
    targetKey = props.activeSection.path === '/' ? 'clouds:yandex' : `yandex:${props.activeSection.path}`;
  } else {
    targetKey = findActiveRowKey();
  }
  if (!targetKey) return;
  treeFocusKey.value = targetKey;
  await nextTick();
  scrollRowIntoView(targetKey);
}

function collapseSidebar() {
  if (matchesMedia(LAYOUT.dashboardDrawer)) {
    emit('toggle-collapse');
    return;
  }
  setSidebarCollapsed(true);
  emit('update:collapsed', true);
  emit('toggle-collapse');
}

function onToggleCollapse() {
  if (matchesMedia(LAYOUT.dashboardDrawer)) {
    emit('toggle-mobile-drawer');
    return;
  }
  const next = !isCollapsed.value;
  setSidebarCollapsed(next);
  emit('update:collapsed', next);
  emit('toggle-collapse');
}

// Resizable Sash (drag < 110px collapses, drag from collapsed >= 56px re-opens)
const isResizing = ref(false);
let sashDrag: { startX: number; startW: number; wasCollapsed: boolean; moved: boolean } | null = null;

function stopSashListeners() {
  window.removeEventListener('pointermove', onSashPointerMove);
  window.removeEventListener('pointerup', onSashPointerUp);
  window.removeEventListener('pointercancel', onSashPointerUp);
}

function onSashPointerMove(event: PointerEvent) {
  if (!sashDrag) return;
  const dx = event.clientX - sashDrag.startX;
  if (Math.abs(dx) > 3) sashDrag.moved = true;
  const rawW = sashDrag.startW + dx;

  if (sashDrag.wasCollapsed) {
    if (rawW >= 56) {
      const nextW = Math.max(SIDEBAR_MIN_WIDTH, rawW);
      setSidebarWidth(nextW);
      emit('update:collapsed', false);
      emit('update:sidebarWidth', prefWidth.value);
    } else {
      setSidebarCollapsed(true);
      emit('update:collapsed', true);
    }
    return;
  }

  if (rawW < SIDEBAR_COLLAPSE_THRESHOLD) {
    setSidebarCollapsed(true);
    emit('update:collapsed', true);
  } else {
    setSidebarWidth(rawW);
    emit('update:collapsed', false);
    emit('update:sidebarWidth', prefWidth.value);
  }
}

function onSashPointerUp(event: PointerEvent) {
  if (!sashDrag) return;
  stopSashListeners();
  const prevCollapsed = sashDrag.wasCollapsed;
  const moved = sashDrag.moved;
  const dx = event.clientX - sashDrag.startX;
  const rawW = sashDrag.startW + dx;
  sashDrag = null;
  isResizing.value = false;
  document.body.classList.remove('resizing');

  if (!moved) return;
  if (prevCollapsed && rawW >= 56) {
    setSidebarWidth(Math.max(SIDEBAR_MIN_WIDTH, rawW));
    emit('update:collapsed', false);
  } else if (!prevCollapsed && rawW < SIDEBAR_COLLAPSE_THRESHOLD) {
    setSidebarCollapsed(true);
    emit('update:collapsed', true);
  }
}

function onSashPointerDown(event: PointerEvent) {
  if (event.button !== undefined && event.button !== 0) return;
  event.preventDefault();
  (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
  sashDrag = {
    startX: event.clientX,
    startW: isCollapsed.value ? 0 : prefWidth.value,
    wasCollapsed: isCollapsed.value,
    moved: false,
  };
  isResizing.value = true;
  document.body.classList.add('resizing');
  window.addEventListener('pointermove', onSashPointerMove);
  window.addEventListener('pointerup', onSashPointerUp);
  window.addEventListener('pointercancel', onSashPointerUp);
}

watch(showFilesInTree, (enabled) => {
  if (!enabled) return;
  for (const folder of folderLookup.value.values()) {
    if (isFolderExpanded(folder) && !folder.expanded) {
      emit('toggle-folder', folder.id);
    }
  }
});

watch(() => props.yandexRefreshKey, () => {
  for (const path of yandexOpen.value) void readYandexPath(path);
});

watch(() => yandexStatus.value?.connected, (connected) => {
  if (connected) return;
  yandexOpen.value = [];
  for (const key of Object.keys(yandexNodes)) delete yandexNodes[key];
});

onMounted(() => {
  if (props.spaces !== false) {
    void loadYandexStatus();
    void loadSpaces();
  }
  if (props.activeSection.kind === 'space' && (props.activeSection.folderId || props.activeSection.yandexSourceId)) {
    void syncAlbumTreeToActiveSection(props.activeSection);
  }
});

function clearTreeSelection() {
  treeSelectedKeys.value = new Set();
  treeFocusKey.value = null;
  lastSelectedIdx.value = -1;
}

function hasTreeSelection(): boolean {
  return treeSelectedKeys.value.size > 0;
}

onBeforeUnmount(() => {
  stopSashListeners();
  document.body.classList.remove('resizing');
});

defineExpose({
  clearTreeSelection,
  hasTreeSelection,
});
</script>

<style scoped>
.tree-twisty:focus,
.tree-twisty:focus-visible {
  outline: none !important;
  box-shadow: none !important;
}

.sidebar-snowbank,
.sidebar-ice,
.sidebar-sprig {
  display: none;
}

.winter-dashboard .sb-brand-mini {
  position: relative;
  overflow: visible;
}

.winter-dashboard .sidebar-sprig {
  display: block;
  position: absolute;
  top: -11px;
  left: -6px;
  width: 34px;
  pointer-events: none;
  filter: drop-shadow(0 1px 1px #16496140);
}

.winter-dashboard .sidebar-ice {
  display: block;
  pointer-events: none;
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: -1;
  background:
    radial-gradient(ellipse at 0 33%, #8dcafa14, transparent 70%),
    radial-gradient(ellipse at 95% 92%, #99d9ff1c, transparent 65%),
    linear-gradient(125deg, #7fbcdf0a, transparent 70%);
}

.sidebar-ice::before {
  content: '';
  position: absolute;
  inset: 0;
  background: var(--ice-glint);
  mask:
    linear-gradient(to right, #000, transparent 12px, transparent calc(100% - 12px), #000),
    url('../../assets/winter/glass-rime.webp') center / 100% 106% no-repeat;
  mask-composite: intersect;
  opacity: .21;
}

.winter-dashboard .sb-mode-switch-wrap {
  position: relative;
  margin-top: 21px;
}

.winter-dashboard .sidebar-snowbank {
  display: block;
  position: absolute;
  inset: auto 0 100%;
  width: 100%;
  height: 22px;
  pointer-events: none;
  filter: drop-shadow(0 1px 1px #548ab64d);
}

@media (prefers-reduced-motion: no-preference) {
  .winter-dashboard .sidebar-sprig,
  .winter-dashboard .sidebar-ice,
  .winter-dashboard .sidebar-snowbank {
    transition: opacity 420ms ease;
  }

  html[data-winter-motion='leaving'] .winter-dashboard .sidebar-sprig,
  html[data-winter-motion='leaving'] .winter-dashboard .sidebar-ice,
  html[data-winter-motion='leaving'] .winter-dashboard .sidebar-snowbank {
    opacity: 0;
  }

  @starting-style {
    .winter-dashboard .sidebar-sprig,
    .winter-dashboard .sidebar-ice,
    .winter-dashboard .sidebar-snowbank {
      opacity: 0;
    }
  }
}
</style>
