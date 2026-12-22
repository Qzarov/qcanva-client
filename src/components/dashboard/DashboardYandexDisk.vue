<template>
  <!-- A folder of the user's Yandex Disk, laid out like a dashboard folder:
       the header, its subfolders, then the files as cards that tick, download
       and take the same actions as the files of a QCanva folder. -->
  <div
    ref="yandexViewRoot"
    class="folder-manager-row yandex-disk-view"
    :class="{ 'yandex-drop-active': dropActive }"
    data-yandex-view
    @dragenter.prevent="onDragEnter"
    @dragover.prevent="onDragOver"
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <input ref="fileInput" type="file" multiple hidden data-yandex-file-input @change="onFilesPicked" />

    <div class="folder-manager-top">
      <div class="folder-manager-main">
        <button
          v-if="path !== '/'"
          type="button"
          class="folder-back-button"
          :title="t('back')"
          :aria-label="t('back')"
          data-yandex-back
          @click.stop="emit('navigate', yandexParentPath(path))"
        ><ArrowLeft :size="16" aria-hidden="true" /></button>
        <span class="folder-manager-title">
          <span class="folder-manager-name" data-yandex-title>{{ title }}</span>
          <span v-if="connected && loaded" class="folder-manager-count">{{ countLabel }}</span>
        </span>
      </div>
      <template v-if="connected">
        <DashboardViewToggle v-if="!hideViewToggle" class="folder-view-toggle" :mode="viewMode" @update:mode="emit('update:viewMode', $event)" />
        <button
          type="button"
          class="btn-primary btn-sm yandex-upload-btn"
          data-yandex-upload-btn
          :title="t('driveUploadFiles')"
          :aria-label="t('driveUpload')"
          @click.stop="pickFiles"
        >
          <Upload :size="15" aria-hidden="true" />
          <span>{{ t('driveUpload') }}</span>
        </button>
        <div class="folder-manager-menu folder-create-menu">
          <button
            type="button"
            class="folder-manager-trigger folder-create-trigger"
            data-yandex-add
            :title="t('add')"
            :aria-label="t('add')"
            :aria-expanded="menu === 'add'"
            @click.stop="toggleMenu('add')"
          ><Plus :size="17" aria-hidden="true" /></button>
          <Transition name="card-menu-pop">
            <div v-if="menu === 'add'" class="mobile-action-popover" data-yandex-add-menu @click.stop>
              <button type="button" class="card-menu-item yandex-menu-row" data-yandex-upload @click="pickFiles">
                <Upload :size="15" aria-hidden="true" />
                <span>{{ t('driveUploadFiles') }}</span>
              </button>
              <button type="button" class="card-menu-item yandex-menu-row" data-yandex-new-folder @click="createFolder">
                <FolderPlus :size="15" aria-hidden="true" />
                <span>{{ t('addFolder') }}</span>
              </button>
              <button type="button" class="card-menu-item yandex-menu-row" data-yandex-new-markdown @click="createMarkdown">
                <FileText :size="15" aria-hidden="true" />
                <span>{{ t('document') }}</span>
              </button>
            </div>
          </Transition>
        </div>
        <div class="folder-manager-menu yandex-account-menu">
          <button
            type="button"
            class="yandex-account-trigger"
            data-yandex-account-trigger
            :title="accountName"
            :aria-label="`${t('yandexDisk')}: ${accountName}`"
            :aria-expanded="menu === 'account'"
            @click.stop="toggleMenu('account')"
          >
            <img
              v-if="status?.avatarUrl && !avatarBroken"
              referrerpolicy="no-referrer"
              class="yandex-account-chip-avatar"
              :src="status.avatarUrl"
              alt=""
              @error="avatarBroken = true"
            />
            <span v-else class="yandex-account-chip-avatar yandex-account-avatar-letter" aria-hidden="true">{{ accountInitial }}</span>
            <span class="yandex-account-chip-name">{{ accountName }}</span>
          </button>
          <Transition name="card-menu-pop">
            <div v-if="menu === 'account'" class="mobile-action-popover yandex-space-menu" data-yandex-account-menu @click.stop>
              <div class="yandex-account-card" data-yandex-account>
                <img
                  v-if="status?.avatarUrl && !avatarBroken"
                  referrerpolicy="no-referrer"
                  class="yandex-account-avatar"
                  :src="status.avatarUrl"
                  alt=""
                  data-yandex-account-avatar
                  @error="avatarBroken = true"
                />
                <span v-else class="yandex-account-avatar yandex-account-avatar-letter" aria-hidden="true">{{ accountInitial }}</span>
                <span class="yandex-account-text">
                  <span class="yandex-account-name" data-yandex-account-name>{{ accountName }}</span>
                  <span v-if="accountEmail" class="yandex-account-email" data-yandex-account-email>{{ accountEmail }}</span>
                </span>
              </div>
              <a class="card-menu-item yandex-menu-row" :href="webUrl" target="_blank" rel="noopener noreferrer" data-yandex-open-web @click="menu = ''">
                <ExternalLink :size="15" aria-hidden="true" />
                <span>{{ t('yandexOpenOnYandex') }}</span>
              </a>
              <button type="button" class="card-menu-item yandex-menu-row danger" data-yandex-disconnect @click="disconnect">
                <Unlink :size="15" aria-hidden="true" />
                <span>{{ t('yandexDisconnect') }}</span>
              </button>
            </div>
          </Transition>
        </div>
      </template>
    </div>

    <div class="folder-manager-body">
      <!-- Not set up on this hub / not connected / access revoked -->
      <div v-if="!status" class="dash-empty" data-yandex-loading>{{ t('driveLoading') }}</div>
      <div v-else-if="!status.enabled" class="dash-empty" data-yandex-unavailable>{{ t('yandexUnavailable') }}</div>
      <div v-else-if="!connected" class="yandex-connect" data-yandex-connect>
        <Cloud :size="40" class="yandex-connect-icon" aria-hidden="true" />
        <p class="yandex-connect-title">{{ status.reconnectRequired ? t('yandexReconnectTitle') : t('yandexConnectTitle') }}</p>
        <button type="button" class="btn-primary" :disabled="connecting" data-yandex-connect-button @click="connect">
          {{ status.reconnectRequired ? t('yandexReconnect') : t('yandexConnect') }}
        </button>
      </div>

      <template v-else>
        <div v-if="error" class="dash-empty" role="alert" data-yandex-error>
          {{ error }}
          <button type="button" class="dash-empty-reset" @click="reload">{{ t('retry') }}</button>
        </div>
        <div v-else-if="!loaded" class="dash-empty" data-yandex-loading>{{ t('driveLoading') }}</div>
        <template v-else>
          <ExplorerTableView
            v-if="isTableMode"
            :rows="tableRows"
            :selected-keys="effectiveSelectedKeys"
            :external-sort-mode="sortMode"
            :external-sort-seq="externalSortSeq"
            :empty-text="query ? t('noFilterMatches') : t('emptyFolder')"
            :show-row-menu-button="true"
            drag-source="explorer"
            data-yandex-table
            @update:selected-keys="commitSelection"
            @open="onTableRowOpen"
            @contextmenu="onTableRowContextMenu"
            @album-click="(albumId) => emit('open-album', albumId)"
            @drop-on-folder="onTableDropOnFolder"
            @drop-external-files="onTableDropExternalFiles"
          />
          <template v-else>
          <div v-if="shownFolders.length" class="dash-grid subfolder-grid">
            <div
              v-for="folder in shownFolders"
              :key="folder.path"
              role="button"
              tabindex="0"
              class="subfolder-card"
              data-winter-snowdrift
              :draggable="!isCoarse"
              :data-yandex-subfolder="folder.path"
              :data-select-key="keyOf(folder)"
              :data-selected="effectiveSelectedKeys.includes(keyOf(folder)) || undefined"
              @click="onItemClick($event, folder)"
              @dblclick.stop="emit('navigate', folder.path)"
              @keydown.enter.self.prevent="emit('navigate', folder.path)"
              @contextmenu.prevent.stop="openItemContextMenu($event, folder)"
              @dragstart="onItemDragStart($event, folder)"
              @drag="onItemDragMove"
              @dragend="onItemDragEnd"
            >
              <span class="subfolder-card-icon" aria-hidden="true">▤</span>
              <span class="subfolder-card-name">{{ folder.name }}</span>
              <span v-if="dirCounts[folder.path] !== undefined" class="subfolder-card-count" data-yandex-subfolder-count>{{ dirCounts[folder.path] || t('emptyFolder') }}</span>
              <span v-if="folder.modifiedAt" class="subfolder-card-date" data-folder-tile-date>{{ formatDateTime(folder.modifiedAt) }}</span>
              <button
                v-if="effectiveSelectedKeys.length <= 1"
                type="button"
                class="card-manage subfolder-card-menu"
                :title="t('groupActions')"
                :aria-label="t('groupActions')"
                :data-yandex-subfolder-menu="folder.path"
                @pointerdown.stop
                @click.stop="openItemContextMenuFromButton($event, folder)"
              ><MoreHorizontal :size="16" aria-hidden="true" /></button>
            </div>
          </div>
          <div v-if="!shownFolders.length && !shownFiles.length && query" class="dash-empty" data-yandex-empty>{{ t('noFilterMatches') }}</div>
          <div class="dash-grid">
            <button
              v-if="!items.length && !query"
              type="button"
              class="dashboard-add-tile"
              data-winter-snowdrift
              data-yandex-empty
              @click.stop="emit('open-add-dialog', path)"
            >
              <span class="dashboard-add-tile-label"><Plus :size="18" aria-hidden="true" />{{ t('add') }}</span>
            </button>
            <article
              v-for="file in shownFiles"
              :key="file.path"
              class="canvas-card folder-file-card"
              data-winter-snowdrift
              :class="{ 'has-preview': formatPreviews || withPicture(file) || Boolean(previewOf(file)), 'is-markdown-doc': isMarkdown(file) }"
              role="button"
              tabindex="0"
              :draggable="!isCoarse"
              :data-yandex-file="file.path"
              :data-file-kind="isMarkdown(file) ? 'markdown' : undefined"
              :data-select-key="keyOf(file)"
              :data-selected="effectiveSelectedKeys.includes(keyOf(file)) || undefined"
              v-file-info="infoOf(file)"
              :aria-label="`${isMarkdown(file) ? t('openDocument') : t('folderFileDownload')}: ${file.name}`"
              @click="onItemClick($event, file)"
              @dblclick.stop="onFileDblClick($event, file)"
              @keydown.enter="onFileEnter($event, file)"
              @contextmenu.prevent.stop="openItemContextMenu($event, file)"
              @dragstart="onItemDragStart($event, file)"
              @drag="onItemDragMove"
              @dragend="onItemDragEnd"
            >
              <div class="card-title card-title-with-icon">
                <span class="folder-file-kind" aria-hidden="true">
                  <Video v-if="isVideo(file)" :size="16" />
                  <ImageIcon v-else-if="isImage(file)" :size="16" />
                  <ResourceIcon v-else-if="isMarkdown(file)" kind="text-document" :size="16" />
                  <FileIcon v-else :size="16" />
                </span>
                <span class="card-title-text folder-file-name" :title="file.name">{{ displayFileName(file.name) }}</span>
              </div>
              <div class="card-meta folder-file-meta">
                <!-- The type and when, on one line; the size is in the hover panel. -->
                <span class="folder-file-ext">{{ getFileExtension(file.name) }}</span>
                <span class="card-date" data-file-date>{{ isMedia(file) ? formatFileDateTime(file.modifiedAt, locale) : formatDate(file.modifiedAt) }}</span>
              </div>
              <!-- The square at the top right for every picture and video, as on QCanva's own files;
                   the kind's icon until (or unless) Yandex has a preview. -->
              <!-- Yandex's list says whether it has a preview: without one the drawn picture is short. -->
              <span v-if="formatPreviews || withPicture(file) || previewOf(file)" class="folder-file-thumb" :class="{ 'is-empty': !previewOf(file), 'is-pictureless': !previewOf(file) }" aria-hidden="true">
                <img v-if="previewOf(file)" :src="previewOf(file)!" alt="" loading="lazy" decoding="async" data-yandex-preview @error="brokenPreviews.add(file.path)" />
                <FormatPreview v-else-if="formatPreviews && !withPicture(file)" :name="file.name" />
                <FilePlaceholder v-else :name="file.name" :kind="isVideo(file) ? 'video' : isImage(file) ? 'picture' : 'file'" />
                <span v-if="isVideo(file) && previewOf(file)" class="folder-file-play"><Play :size="14" aria-hidden="true" /></span>
              </span>
              <button
                v-if="effectiveSelectedKeys.length <= 1"
                type="button"
                class="card-manage"
                :title="t('groupActions')"
                :aria-label="t('groupActions')"
                :data-yandex-file-menu="file.path"
                @pointerdown.stop
                @click.stop="openItemContextMenuFromButton($event, file)"
              ><MoreHorizontal :size="16" aria-hidden="true" /></button>
            </article>
          </div>
          </template>
          <button
            v-if="items.length < total"
            type="button"
            class="folder-files-more"
            :disabled="loadingMore"
            data-yandex-more
            @click="loadMore"
          >{{ loadingMore ? t('driveLoading') : t('driveShowMore') }}</button>
        </template>
      </template>
    </div>

    <ExplorerContextMenu
      :open="ctxMenu.open"
      :x="ctxMenu.x"
      :y="ctxMenu.y"
      :items="ctxMenu.items"
      :yandex-context="true"
      :can-open-new-tab="ctxMenu.items.length === 1"
      :can-create="ctxCanCreate"
      :create-options="yandexCreateOptions"
      :can-share="ctxCanShare"
      :can-album="ctxCanAddToAlbum"
      :albums="editableAlbums"
      :can-favorite="ctxCanFavorite"
      :is-favorite="ctxAllFavorite"
      :can-import-to-qspace="true"
      :can-move="true"
      :can-rename="ctxMenu.items.length === 1"
      :can-download="ctxCanDownload"
      :can-delete="true"
      @close="ctxMenu.open = false"
      @open="onCtxOpen"
      @open-new-tab="onCtxOpenNewTab"
      @create-item="onCtxCreateItem"
      @share="onCtxShare"
      @add-to-album="onCtxAddToAlbum"
      @toggle-favorite="onCtxToggleFavorite"
      @import-to-qspace="onCtxImportToQspace"
      @move="onCtxMove"
      @move-unified="onCtxMove"
      @rename="onCtxRename"
      @download="onCtxDownload"
      @delete="onCtxDelete"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { isDesktop } from '../../desktop/bridge';
import { watchOAuthWindow } from '../../desktop/oauthWindow';
import {
  ArrowLeft,
  Cloud,
  ExternalLink,
  File as FileIcon,
  FileText,
  FolderPlus,
  Image as ImageIcon,
  MoreHorizontal,
  Play,
  Plus,
  Unlink,
  Upload,
  Video,
} from '@lucide/vue';
import {
  downloadYandexLink,
  isYandexMediaItem,
  isYandexReconnectError,
  isYandexVideoItem,
  yandexDisk,
  yandexParentPath,
  yandexPreviewUrl,
  type YandexItem,
  type YandexSort,
} from '../../api/yandexDisk';
import { explorerActions, getCreateOptionsForProvider } from '../../storage/explorerActions';
import { buildCloudPath } from '../../navigation/resourceUrls';
import { getFileExtension } from '../../api/drive';
import { spacesApi, type SpaceMembershipsResponse } from '../../api/spaces';
import { displayFileName, editableFileName, isDocumentWithPicture, isMarkdownFile, resolveRenamedFileName } from '../../dashboard/thumb-kinds';
import { alertDialog, confirmDialog, promptDialog } from '../../composables/appDialog';
import { useExplorerGroupDnd, type GroupDragPayload } from '../../composables/useExplorerGroupDnd';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { resolveAlbumsForItem } from '../../composables/useExplorerWorkspaceHelpers';
import { prepareDeleteFeedback } from '../../composables/deleteFeedback';
import { useI18n } from '../../composables/useI18n';
import { useSpaces } from '../../composables/useSpaces';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import { useTouchDragSelect } from '../../composables/useTouchDragSelect';
import { useYandexDisk } from '../../composables/useYandexDisk';
import { invalidateYandexMediaLibrary } from '../../composables/useYandexMediaLibrary';
import { vFileInfo } from '../../directives/fileInfo';
import ResourceIcon from '../ResourceIcon.vue';
import FilePlaceholder from './FilePlaceholder.vue';
import FormatPreview from './FormatPreview.vue';
import { fileInfo, formatFileDateTime } from '../../dashboard/file-info';
import { selectRange, toggleSelection } from '../../dashboard/selection';
import DashboardViewToggle from './DashboardViewToggle.vue';
import ExplorerTableView, { type ExplorerTableRow } from './ExplorerTableView.vue';
import ExplorerContextMenu, {
  type ExplorerContextMenuCreateOption,
  type ExplorerContextMenuItem,
} from './ExplorerContextMenu.vue';

type SortMode = 'updated-desc' | 'updated-asc' | 'title-asc' | 'title-desc';
type ViewMode = 'grid' | 'table' | 'list';

const props = withDefaults(defineProps<{
  path: string;
  query?: string;
  sortMode?: SortMode;
  externalSortSeq?: number;
  viewMode?: ViewMode;
  refreshKey?: number;
  selectedKeys?: readonly string[];
  hideViewToggle?: boolean;
  albumMemberships?: SpaceMembershipsResponse | null;
  suppressMultiselectContextMenu?: boolean;
}>(), {
  viewMode: 'grid',
  albumMemberships: null,
  suppressMultiselectContextMenu: false,
});
const emit = defineEmits<{
  navigate: [path: string];
  'update:viewMode': [mode: ViewMode];
  'update:selectedKeys': [keys: string[]];
  'toggle-select': [key: string];
  /** The files on screen, for the dashboard's actions on what is ticked. */
  items: [items: YandexItem[]];
  upload: [files: File[], path: string];
  /** A picture or a video was clicked: the dashboard shows it full screen. */
  'open-image': [file: YandexItem];
  /** A Markdown file was clicked: the dashboard opens it as a document. */
  'open-markdown': [file: YandexItem];
  'import-to-qspace': [paths: string[], items?: YandexItem[]];
  move: [paths: string[]];
  'unified-move': [payload: { items: YandexItem[]; paths: string[] }];
  'show-multiselect-bar': [payload: { x: number; y: number; items: YandexItem[]; keys: string[] }];
  'drop-on-folder': [targetPath: string, payload: GroupDragPayload];
  'open-album': [albumIdOrName: string];
  'share-items': [items: YandexItem[]];
  'open-new-tab': [item: YandexItem];
  /** Something changed on the Disk: the sidebar tree reads again. */
  changed: [];
  'open-add-dialog': [path: string];
  feedback: [type: 'success' | 'error', message: string];
}>();

const isTableMode = computed(() => props.viewMode === 'table' || props.viewMode === 'list');

const { t, locale } = useI18n();
const { status, load: loadStatus, noteError } = useYandexDisk();
const { spaces, load: loadSpaces } = useSpaces();
const layoutPrefs = useExplorerLayoutPrefs();
const dnd = useExplorerGroupDnd();
const { isCoarse } = useTouchDevice();
const connected = computed(() => Boolean(status.value?.enabled && status.value.connected));

const items = ref<YandexItem[]>([]);
const total = ref(0);
const loaded = ref(false);
const loadingMore = ref(false);
const error = ref('');
const menu = ref('');
const connecting = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const brokenPreviews = reactive(new Set<string>());
const localSelectedKeys = ref<string[]>([]);
const selectionAnchorKey = ref('');
const effectiveSelectedKeys = computed(() => props.selectedKeys ?? localSelectedKeys.value);

function commitSelection(next: string[]): void {
  const unique = [...new Set(next)];
  localSelectedKeys.value = unique;
  emit('update:selectedKeys', unique);
}

const yandexViewRoot = ref<HTMLElement | null>(null);
const itemLp = useTouchDragSelect(yandexViewRoot, {
  itemSelector: '[data-select-key]',
  getKey: (el) => el.dataset.selectKey ?? null,
  getOrderedKeys: () => allSelectableKeys(),
  getSelectedKeys: () => effectiveSelectedKeys.value,
  setSelectedKeys: (keys) => commitSelection(keys),
  excludeContainerSelector: '[data-explorer-table]',
  bottomInsetPx: () => (effectiveSelectedKeys.value.length > 0 ? 124 : 72),
  onAnchorSelect: (key) => {
    selectionAnchorKey.value = key;
  },
});

function allSelectableKeys(): string[] {
  return [...shownFolders.value, ...shownFiles.value].map(keyOf);
}

function onItemClick(event: MouseEvent, item: YandexItem): void {
  if (itemLp.consumeSwallowNextClick()) return;
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  const key = keyOf(item);
  if (isTouchInteraction(event)) {
    if (effectiveSelectedKeys.value.length === 0) {
      if (item.type === 'dir') emit('navigate', item.path);
      else open(item);
    } else {
      selectionAnchorKey.value = key;
      commitSelection(toggleSelection(effectiveSelectedKeys.value, key));
    }
    return;
  }
  if (event.shiftKey) {
    event.preventDefault();
    event.stopPropagation();
    const onScreen = allSelectableKeys();
    const validAnchor = selectionAnchorKey.value && onScreen.includes(selectionAnchorKey.value)
      ? selectionAnchorKey.value
      : '';
    const lastSelected = [...effectiveSelectedKeys.value].reverse().find((k) => onScreen.includes(k)) || '';
    const anchor = validAnchor || lastSelected || key;
    selectionAnchorKey.value = anchor;
    commitSelection(selectRange(effectiveSelectedKeys.value, onScreen, anchor, key));
    return;
  }
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    event.stopPropagation();
    selectionAnchorKey.value = key;
    commitSelection(toggleSelection(effectiveSelectedKeys.value, key));
    return;
  }
  selectionAnchorKey.value = key;
  commitSelection([key]);
}

function onItemDragStart(event: DragEvent, item: YandexItem): void {
  const key = keyOf(item);
  const pool = [...shownFolders.value, ...shownFiles.value];
  const selected = effectiveSelectedKeys.value.includes(key) && effectiveSelectedKeys.value.length > 1
    ? pool.filter((candidate) => effectiveSelectedKeys.value.includes(keyOf(candidate)))
    : [item];
  const targets = selected.length ? selected : [item];
  dnd.startGroupDrag({
    source: 'explorer',
    items: targets.map((entry) => ({
      key: entry.type === 'dir' ? `yandex-folder:${entry.path}` : `yandex:${entry.path}`,
      id: entry.path,
      kind: entry.type === 'dir' ? 'yandex-folder' : 'yandex-file',
      name: entry.name,
      path: entry.path,
    })),
  }, event);
}

function onItemDragMove(event: DragEvent): void {
  if (event.clientX !== 0 || event.clientY !== 0) {
    dnd.updateGroupDragPosition(event.clientX, event.clientY);
  }
}

function onItemDragEnd(): void {
  dnd.endGroupDrag();
}

function onFileDblClick(event: MouseEvent, file: YandexItem): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  open(file);
}

function onFileEnter(event: KeyboardEvent, file: YandexItem): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu, button, a, input, textarea')) return;
  event.preventDefault();
  open(file);
}

const keyOf = (item: YandexItem) => `yandex:${item.path}`;
const isVideo = (item: YandexItem) => item.type === 'file' && isYandexVideoItem(item);
const isImage = (item: YandexItem) => item.type === 'file' && !isVideo(item) && (item.mediaType === 'image' || Boolean(item.mime?.toLowerCase().startsWith('image/')));
const isMedia = (item: YandexItem) => isYandexMediaItem(item);
const isMarkdown = (item: YandexItem) => !isMedia(item) && isMarkdownFile({ name: item.name, mime: item.mime });
/** A picture square: pictures, videos, PDFs, EPUBs and text files (Yandex's preview, or the drawn one). */
const formatPreviews = import.meta.env.VITE_QSPACE_FORMAT_PREVIEWS_ENABLED === '1';
const withPicture = (item: YandexItem) => isMedia(item) || isDocumentWithPicture({ name: item.name, mime: item.mime });
const infoOf = (item: YandexItem) => fileInfo({
  name: item.name,
  size: item.size,
  mime: item.mime,
  created: item.createdAt,
  modified: item.modifiedAt,
}, t, locale.value);
const previewOf = (item: YandexItem) => (brokenPreviews.has(item.path) ? null : yandexPreviewUrl(item));

const title = computed(() => (props.path === '/' ? t('yandexDisk') : props.path.slice(props.path.lastIndexOf('/') + 1)));
const webUrl = computed(() => `https://disk.yandex.ru/client/disk${props.path === '/' ? '' : props.path.split('/').map(encodeURIComponent).join('/')}`);
const countLabel = computed(() => `${total.value} ${t('yandexItems')}`);

// ----- the account card at the top of "⋯"
const avatarBroken = ref(false);
watch(() => status.value?.avatarUrl, () => { avatarBroken.value = false; });
const accountName = computed(() => status.value?.displayName || status.value?.login || t('yandexDisk'));
/** The e-mail from Yandex ID; without that scope the login, if the name is not already it. */
const accountEmail = computed(() => {
  const email = status.value?.email;
  if (email) return email;
  const login = status.value?.login;
  return login && login !== accountName.value ? login : '';
});
const accountInitial = computed(() => accountName.value.trim().charAt(0).toLocaleUpperCase() || 'Я');

const serverSort = computed<YandexSort>(() => {
  switch (props.sortMode) {
    case 'title-asc': return 'name';
    case 'title-desc': return '-name';
    case 'updated-asc': return 'modified';
    default: return '-modified';
  }
});
const matching = computed(() => {
  const needle = (props.query || '').trim().toLocaleLowerCase();
  return needle ? items.value.filter((item) => item.name.toLocaleLowerCase().includes(needle)) : items.value;
});
const shownFolders = computed(() => matching.value.filter((item) => item.type === 'dir'));
const shownFiles = computed(() => matching.value.filter((item) => item.type === 'file'));

const tableRows = computed<ExplorerTableRow<YandexItem>[]>(() => {
  const rows: ExplorerTableRow<YandexItem>[] = [];
  const sourceLabel = t('yandexDisk');
  for (const folder of shownFolders.value) {
    rows.push({
      key: keyOf(folder),
      id: folder.path,
      kind: 'yandex-folder',
      name: folder.name,
      updatedAt: folder.modifiedAt || folder.createdAt || null,
      typeLabel: t('group'),
      sizeBytes: null,
      sourceLabel,
      albumNames: resolveAlbumsForItem(
        { kind: 'yandex-folder', path: folder.path },
        props.albumMemberships,
      ),
      path: folder.path,
      isFolder: true,
      raw: folder,
    });
  }
  for (const file of shownFiles.value) {
    rows.push({
      key: keyOf(file),
      id: file.path,
      kind: 'yandex-file',
      name: file.name,
      updatedAt: file.modifiedAt || file.createdAt || null,
      typeLabel: isMarkdown(file) ? t('driveDocument') : (file.mime || getFileExtension(file.name) || t('driveFile')),
      sizeBytes: file.size ?? null,
      sourceLabel,
      albumNames: resolveAlbumsForItem(
        { kind: 'yandex-file', path: file.path },
        props.albumMemberships,
      ),
      path: file.path,
      isFolder: false,
      raw: file,
    });
  }
  return rows;
});

function onTableRowOpen(row: ExplorerTableRow): void {
  const item = row.raw as YandexItem | undefined;
  if (!item) return;
  if (item.type === 'dir') emit('navigate', item.path);
  else open(item);
}

function onTableRowContextMenu(event: MouseEvent, row: ExplorerTableRow): void {
  const item = row.raw as YandexItem | undefined;
  if (!item) return;
  openItemContextMenu(event, item);
}

function onTableDropOnFolder(targetRow: ExplorerTableRow, payload: GroupDragPayload): void {
  emit('drop-on-folder', targetRow.id, payload);
}

function onTableDropExternalFiles(payload: { folderId: string; files: File[] }): void {
  if (connected.value && payload.files.length) {
    emit('upload', payload.files, payload.folderId);
  }
}

/**
 * How many items each subfolder holds, as a dashboard folder tile shows: the
 * Disk's listing does not say, so each shown subfolder is asked for its total
 * (one item per request), a few at a time.
 */
const dirCounts = reactive<Record<string, number>>({});
const DIR_COUNT_CONCURRENCY = 4;
let dirCountRun = 0;
async function loadDirCounts(dirs: readonly YandexItem[]) {
  const run = ++dirCountRun;
  const queue = dirs.filter((dir) => dirCounts[dir.path] === undefined).slice(0, 100);
  const worker = async () => {
    for (let dir = queue.shift(); dir; dir = queue.shift()) {
      try {
        const listing = await yandexDisk.list(dir.path, { limit: 1 });
        if (run === dirCountRun) dirCounts[dir.path] = listing.total;
      } catch {
        /* no count: the tile shows the name and date only */
      }
    }
  };
  await Promise.all(Array.from({ length: DIR_COUNT_CONCURRENCY }, worker));
}
watch(shownFolders, (dirs) => { if (dirs.length) void loadDirCounts(dirs); });
watch(shownFiles, (files) => emit('items', files), { immediate: true });

const formatDate = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
};
/** A folder tile's last change, in the dashboard folder tiles' format. */
const formatDateTime = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** A failed call: "connect again" switches the view, anything else is shown. */
function failed(err: unknown, fallback: string) {
  if (isYandexReconnectError(err)) {
    noteError(err);
    return true;
  }
  emit('feedback', 'error', errorText(err, fallback));
  return false;
}

// ----- loading
let loadId = 0;
async function load() {
  const current = ++loadId;
  loaded.value = false;
  error.value = '';
  // Counts are read again with the listing: what was inside may have changed.
  dirCountRun += 1;
  for (const key of Object.keys(dirCounts)) delete dirCounts[key];
  if (!connected.value) return;
  try {
    const listing = await yandexDisk.list(props.path, { sort: serverSort.value });
    if (current !== loadId) return;
    items.value = listing.items;
    total.value = listing.total;
    loaded.value = true;
  } catch (err) {
    if (current !== loadId) return;
    items.value = [];
    total.value = 0;
    if (isYandexReconnectError(err)) {
      noteError(err);
      return;
    }
    error.value = (err as { status?: number })?.status === 404 ? t('yandexFolderGone') : errorText(err, t('yandexLoadFailed'));
  }
}
const reload = () => { void load(); };

async function loadMore() {
  loadingMore.value = true;
  try {
    const listing = await yandexDisk.list(props.path, { sort: serverSort.value, offset: items.value.length });
    const known = new Set(items.value.map((item) => item.path));
    items.value = [...items.value, ...listing.items.filter((item) => !known.has(item.path))];
    total.value = listing.total;
  } catch (err) {
    failed(err, t('yandexLoadFailed'));
  } finally {
    loadingMore.value = false;
  }
}

watch(() => props.path, () => {
  localSelectedKeys.value = [];
  selectionAnchorKey.value = '';
  uploadTargetPath.value = null;
});
watch(() => [props.path, serverSort.value, connected.value] as const, () => { brokenPreviews.clear(); void load(); });
watch(() => props.refreshKey, () => { void load(); });

// ----- connecting
let stopOAuthWatch: (() => void) | null = null;
function onAppFocus(): void {
  if (!isDesktop()) return;
  // Only a sign-in that was started here is waited for: back from the browser, the connection may have
  // been made there, so free the button and read the status again.
  if (!stopOAuthWatch) return;
  stopOAuthWatch();
  stopOAuthWatch = null;
  connecting.value = false;
  void loadStatus(true);
}

async function connect() {
  connecting.value = true;
  try {
    const { url } = await yandexDisk.connectUrl('/dashboard?space=yandex');
    if (isDesktop()) {
      // In the app the page opens outside it, so the app must not navigate away; the button is freed
      // when that window is closed or after two minutes; and the focus coming back to the app does the same.
      stopOAuthWatch?.();
      const win = window.open(url, '_blank');
      stopOAuthWatch = watchOAuthWindow(win, () => {
        stopOAuthWatch = null;
        connecting.value = false;
        void loadStatus(true);
      });
      return;
    }
    window.location.assign(url);
  } catch (err) {
    connecting.value = false;
    emit('feedback', 'error', errorText(err, t('yandexConnectFailed')));
  }
}

async function disconnect() {
  menu.value = '';
  const confirmed = await confirmDialog({
    title: t('yandexDisconnectTitle'),
    confirmLabel: t('yandexDisconnect'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  try {
    await yandexDisk.disconnect();
    invalidateYandexMediaLibrary();
    await loadStatus(true);
    items.value = [];
    emit('changed');
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('yandexLoadFailed')));
  }
}

// ----- actions
function toggleMenu(name: string) {
  menu.value = menu.value === name ? '' : name;
}
const closeMenu = (event: MouseEvent) => {
  if (!(event.target as HTMLElement | null)?.closest('.folder-manager-menu, .card-menu, .card-manage')) menu.value = '';
};

const ctxMenu = reactive<{
  open: boolean;
  x: number;
  y: number;
  items: ExplorerContextMenuItem[];
  raw: YandexItem[];
}>({
  open: false,
  x: 0,
  y: 0,
  items: [],
  raw: [],
});

const ctxCanCreate = computed(() => ctxMenu.raw.length === 1 && ctxMenu.raw[0]?.type === 'dir');
const yandexCreateOptions = computed<ExplorerContextMenuCreateOption[]>(() =>
  getCreateOptionsForProvider('yandex', t),
);
const ctxCanShare = computed(() => ctxMenu.raw.length >= 1);
const ctxCanDownload = computed(() => ctxMenu.raw.length > 0);
const ctxCanAddToAlbum = computed(() => ctxMenu.raw.length > 0);
const ctxCanFavorite = computed(() => ctxMenu.raw.length > 0);
const ctxAllFavorite = computed(() =>
  ctxMenu.raw.length > 0 && ctxMenu.raw.every((item) => layoutPrefs.isFavorite(keyOf(item))),
);
const editableAlbums = computed(() =>
  spaces.value
    .filter((s) => !s.unlisted && (!s.role || s.role === 'owner' || s.role === 'editor'))
    .map((s) => ({ id: s.id, name: s.name })),
);

function openItemContextMenuFromButton(event: MouseEvent, item: YandexItem): void {
  if (effectiveSelectedKeys.value.length > 1) return;
  const trigger = event.currentTarget as HTMLElement | null;
  const rect = trigger?.getBoundingClientRect?.();
  const anchor = rect && (rect.width > 0 || rect.height > 0)
    ? { x: Math.round(rect.right), y: Math.round(rect.bottom + 4) }
    : undefined;
  openItemContextMenu(event, item, anchor);
}

function openItemContextMenu(event: MouseEvent, item: YandexItem, anchor?: { x: number; y: number }): void {
  menu.value = '';
  const key = keyOf(item);
  let targetItems: YandexItem[];
  if (effectiveSelectedKeys.value.includes(key) && effectiveSelectedKeys.value.length > 1) {
    const selectedSet = new Set(effectiveSelectedKeys.value);
    const pool = [...shownFolders.value, ...shownFiles.value];
    targetItems = pool.filter((candidate) => selectedSet.has(keyOf(candidate)));
    if (!targetItems.length) targetItems = [item];
  } else {
    if (!effectiveSelectedKeys.value.includes(key)) {
      selectionAnchorKey.value = key;
      commitSelection([key]);
    }
    targetItems = [item];
  }
  const x = anchor?.x ?? event.clientX;
  const y = anchor?.y ?? event.clientY;
  if (targetItems.length > 1) {
    emit('show-multiselect-bar', {
      x,
      y,
      items: targetItems,
      keys: targetItems.map(keyOf),
    });
    if (props.suppressMultiselectContextMenu) {
      ctxMenu.open = false;
      return;
    }
  }
  ctxMenu.x = x;
  ctxMenu.y = y;
  ctxMenu.raw = targetItems;
  ctxMenu.items = targetItems.map((entry) => ({
    key: keyOf(entry),
    id: entry.path,
    name: entry.name,
    kind: entry.type === 'dir' ? 'yandex-folder' : 'yandex-file',
  }));
  ctxMenu.open = true;
}

function findCtxRaw(entry?: ExplorerContextMenuItem): YandexItem | undefined {
  if (!entry) return undefined;
  return ctxMenu.raw.find((item) => keyOf(item) === entry.key);
}

function onCtxOpen(entry: ExplorerContextMenuItem): void {
  const found = findCtxRaw(entry);
  if (!found) return;
  if (found.type === 'dir') emit('navigate', found.path);
  else open(found);
}

function buildYandexNewTabHref(item: YandexItem): string {
  if (item.type === 'dir') {
    return buildCloudPath('yandex', item.path);
  }
  const parent = yandexParentPath(item.path);
  if (isMedia(item)) {
    const params = new URLSearchParams({ yandexPhoto: item.path, yandexPath: parent });
    return `/dashboard?${params.toString()}`;
  }
  if (isMarkdown(item)) {
    return buildCloudPath('yandex', item.path);
  }
  const params = new URLSearchParams({ space: 'yandex', path: parent, yandexFile: item.path });
  return `/dashboard?${params.toString()}`;
}

function onCtxOpenNewTab(entry: ExplorerContextMenuItem): void {
  const found = findCtxRaw(entry);
  if (!found) return;
  emit('open-new-tab', found);
  const href = buildYandexNewTabHref(found);
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(href, '_blank', 'noopener');
  }
}

function onCtxCreateItem(kind: string, entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  const found = findCtxRaw(entries[0]);
  const targetPath = found && found.type === 'dir' ? found.path : props.path;
  if (kind === 'folder') {
    void createFolderAt(targetPath);
  } else if (kind === 'markdown') {
    void createMarkdownAt(targetPath);
  } else if (kind === 'upload') {
    pickFilesAt(targetPath);
  }
}

function onCtxShare(entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  const resolved = entries
    .map((entry) => findCtxRaw(entry))
    .filter((item): item is YandexItem => Boolean(item));
  if (resolved.length === 0) return;
  emit('share-items', resolved);
}

async function onCtxAddToAlbum(albumId: string | undefined, entries: ReadonlyArray<ExplorerContextMenuItem>): Promise<void> {
  const resolved = entries
    .map((entry) => findCtxRaw(entry))
    .filter((item): item is YandexItem => Boolean(item));
  const dirs = resolved.filter((item) => item.type === 'dir');
  const files = resolved.filter((item) => item.type !== 'dir');
  if (!dirs.length && !files.length) return;
  let targetAlbumId = albumId;
  if (!targetAlbumId) {
    const name = (await promptDialog({
      title: t('spaceNew'),
      placeholder: t('spaceNamePlaceholder'),
      confirmLabel: t('create'),
      cancelLabel: t('cancel'),
    }))?.trim();
    if (!name) return;
    try {
      const created = await spacesApi.create(name);
      targetAlbumId = created.id;
    } catch (err) {
      emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
      return;
    }
  }
  try {
    for (const dir of dirs) {
      await spacesApi.addYandexFolder(targetAlbumId, dir.path);
    }
    if (files.length) {
      await spacesApi.addItems(targetAlbumId, { yandexPaths: files.map((f) => f.path) });
    }
    await loadSpaces(true);
    emit('feedback', 'success', t('explorerAddToAlbum'));
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  }
}

function onCtxToggleFavorite(entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  const list = entries
    .map((entry) => findCtxRaw(entry))
    .filter((item): item is YandexItem => Boolean(item));
  if (!list.length) return;
  const nextFav = !list.every((item) => layoutPrefs.isFavorite(keyOf(item)));
  for (const item of list) {
    const k = keyOf(item);
    if (layoutPrefs.isFavorite(k) !== nextFav) {
      layoutPrefs.toggleFavorite(k);
    }
  }
}

function onCtxImportToQspace(entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  const resolved = entries.map((entry) => findCtxRaw(entry)).filter((item): item is YandexItem => Boolean(item));
  const paths = resolved.map((item) => item.path);
  if (paths.length) emit('import-to-qspace', paths, resolved);
}

function onCtxMove(entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  const resolved = entries.map((entry) => findCtxRaw(entry)).filter((item): item is YandexItem => Boolean(item));
  const paths = resolved.map((item) => item.path);
  if (paths.length) {
    move(paths, resolved);
  }
}

function onCtxRename(entry: ExplorerContextMenuItem): void {
  const found = findCtxRaw(entry);
  if (found) void rename(found);
}

async function onCtxDownload(entries: ReadonlyArray<ExplorerContextMenuItem>): Promise<void> {
  for (const entry of entries) {
    const found = findCtxRaw(entry);
    if (found) await download(found);
  }
}

function onCtxDelete(entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  const list = entries.map((entry) => findCtxRaw(entry)).filter((x): x is YandexItem => Boolean(x));
  if (list.length) void remove(list);
}

/** A picture or a video opens in the viewer; a Markdown file opens as a document; any other file downloads. */
function open(file: YandexItem) {
  menu.value = '';
  if (isMedia(file)) emit('open-image', file);
  else if (isMarkdown(file)) emit('open-markdown', file);
  else void download(file);
}

async function download(file: YandexItem) {
  menu.value = '';
  try {
    const { href } = await yandexDisk.downloadLink(file.path);
    downloadYandexLink(href, file.name);
  } catch (err) {
    failed(err, t('driveDownloadLinkFailed'));
  }
}

async function rename(item: YandexItem) {
  menu.value = '';
  const isFile = item.type === 'file';
  const rawName = await promptDialog({
    title: t('rename'),
    value: editableFileName(item.name, isFile),
    confirmLabel: t('rename'),
    cancelLabel: t('cancel'),
  });
  if (!rawName) return;
  const name = resolveRenamedFileName(rawName, item.name, isFile);
  if (!name || name === item.name) return;
  if (name.includes('/')) {
    await alertDialog({ title: t('rename'), message: t('yandexBadName') });
    return;
  }
  try {
    const outcome = await explorerActions.rename({ provider: 'yandex', path: item.path }, name);
    if (item.path === props.path && outcome.path) emit('navigate', outcome.path);
    else await load();
    emit('changed');
  } catch (err) {
    failed(err, t('driveRenameFailedMessage'));
  }
}

function move(paths: string[], resolvedItems?: YandexItem[]) {
  menu.value = '';
  emit('move', paths);
  const itemsList = resolvedItems ?? items.value.filter((item) => paths.includes(item.path));
  emit('unified-move', { items: itemsList, paths });
}

async function remove(list: YandexItem[]) {
  menu.value = '';
  const confirmed = await confirmDialog({
    title: list.length === 1 ? t('yandexDeleteTitle').replace('{name}', list[0]?.name ?? '') : t('bulkDeleteTitle').replace('{n}', String(list.length)),
    confirmLabel: t('delete'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  const feedback = prepareDeleteFeedback(list.map(keyOf));
  const removed: YandexItem[] = [];
  try {
    for (const item of list) {
      await explorerActions.remove([{ provider: 'yandex' as const, path: item.path }]);
      removed.push(item);
    }
  } catch (err) {
    failed(err, t('driveMoveToTrashFailedMessage'));
  }
  if (!removed.length) return;
  feedback(removed.map(keyOf));
  invalidateYandexMediaLibrary();
  if (removed.some((item) => item.path === props.path)) emit('navigate', yandexParentPath(props.path));
  else await load();
  emit('changed');
}

async function createFolderAt(targetPath: string) {
  menu.value = '';
  const name = (await promptDialog({
    title: t('driveNewFolderTitle'),
    placeholder: t('driveNewFolderPlaceholder'),
    confirmLabel: t('create'),
    cancelLabel: t('cancel'),
  }))?.trim();
  if (!name) return;
  if (name.includes('/')) {
    await alertDialog({ title: t('driveNewFolderTitle'), message: t('yandexBadName') });
    return;
  }
  try {
    await explorerActions.createFolder({ provider: 'yandex', path: targetPath }, name);
    await load();
    emit('changed');
  } catch (err) {
    failed(err, (err as { status?: number })?.status === 409 ? t('yandexAlreadyExists') : t('yandexLoadFailed'));
  }
}

async function createMarkdownAt(targetPath: string) {
  menu.value = '';
  const rawName = (await promptDialog({
    title: t('createMarkdownTitle'),
    placeholder: t('createMarkdownPlaceholder'),
    confirmLabel: t('create'),
    cancelLabel: t('cancel'),
  }))?.trim();
  if (!rawName) return;
  if (rawName.includes('/')) {
    await alertDialog({ title: t('createMarkdownTitle'), message: t('yandexBadName') });
    return;
  }
  try {
    await explorerActions.createMarkdown({ provider: 'yandex', path: targetPath }, rawName);
    await load();
    emit('changed');
    emit('feedback', 'success', t('documentCreated'));
  } catch (err) {
    failed(err, (err as { status?: number })?.status === 409 ? t('yandexAlreadyExists') : t('yandexLoadFailed'));
  }
}

async function createFolder() {
  await createFolderAt(props.path);
}

async function createMarkdown() {
  await createMarkdownAt(props.path);
}

// ----- uploading: the dashboard's upload panel shows the progress
const uploadTargetPath = ref<string | null>(null);
function pickFilesAt(targetPath: string) {
  menu.value = '';
  uploadTargetPath.value = targetPath;
  fileInput.value?.click();
}
function pickFiles() {
  pickFilesAt(props.path);
}
function onFilesPicked(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files || []);
  input.value = '';
  const targetPath = uploadTargetPath.value ?? props.path;
  uploadTargetPath.value = null;
  if (files.length) emit('upload', files, targetPath);
}
const dropActive = ref(false);
let dragDepth = 0;
const hasFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types?.includes('Files'));
function onDragEnter(event: DragEvent) {
  if (!connected.value || !hasFiles(event)) return;
  dragDepth += 1;
  dropActive.value = true;
}
function onDragOver(event: DragEvent) {
  if (connected.value && hasFiles(event) && event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
}
function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropActive.value = false;
}
function onDrop(event: DragEvent) {
  dragDepth = 0;
  dropActive.value = false;
  const files = Array.from(event.dataTransfer?.files || []);
  if (connected.value && files.length) emit('upload', files, props.path);
}

function onWindowKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  if (event.key === 'Enter') {
    if (ctxMenu.open || effectiveSelectedKeys.value.length !== 1) return;
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], .modal-backdrop, .drive-properties-backdrop, [data-s2-popover]')) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [data-explorer-context-menu], .canvas-card, .subfolder-card, button, a')) {
      return;
    }
    const key = effectiveSelectedKeys.value[0]!;
    const folder = shownFolders.value.find((f) => keyOf(f) === key);
    if (folder) {
      event.preventDefault();
      emit('navigate', folder.path);
      return;
    }
    const file = shownFiles.value.find((f) => keyOf(f) === key);
    if (file) {
      event.preventDefault();
      open(file);
    }
    return;
  }
  if (event.key !== 'Escape') return;
  if (ctxMenu.open) return;
  if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], .modal-backdrop, .drive-properties-backdrop, [data-s2-popover]')) {
    return;
  }
  if (menu.value) {
    menu.value = '';
    event.preventDefault();
    return;
  }
  if (props.query?.trim()) return;
  if (effectiveSelectedKeys.value.length) {
    commitSelection([]);
    event.preventDefault();
  }
}

onMounted(async () => {
  document.addEventListener('click', closeMenu);
  window.addEventListener('keydown', onWindowKeydown);
  window.addEventListener('focus', onAppFocus);
  void loadSpaces();
  await loadStatus();
  void load();
});
onBeforeUnmount(() => {
  loadId += 1;
  document.removeEventListener('click', closeMenu);
  window.removeEventListener('keydown', onWindowKeydown);
  window.removeEventListener('focus', onAppFocus);
  stopOAuthWatch?.();
  stopOAuthWatch = null;
});

defineExpose({ reload, pickFiles, items });
</script>

<style scoped>
.yandex-upload-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  white-space: nowrap;
}
.subfolder-card {
  position: relative;
  padding-right: 36px;
}
.subfolder-card-menu {
  top: 8px;
  right: 6px;
}
@media (hover: hover) and (pointer: fine) {
  .subfolder-card:not(:hover):not(:focus-within) .subfolder-card-menu {
    opacity: 0;
  }
}
@media (max-width: 720px), (pointer: coarse) {
  .subfolder-card {
    padding-right: 44px;
    -webkit-touch-callout: none;
    user-select: none;
  }
  .subfolder-card-menu {
    opacity: 1;
    width: 44px;
    height: 44px;
    top: 2px;
    right: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .folder-file-card {
    -webkit-touch-callout: none;
    user-select: none;
  }
  .folder-file-card .card-manage {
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
.yandex-menu-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.yandex-account-trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 180px;
  height: 32px;
  padding: 0 10px 0 4px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}
.yandex-account-trigger:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface));
}
.yandex-account-trigger:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
.yandex-account-chip-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  object-fit: cover;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 650;
}
.yandex-account-chip-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
@media (max-width: 640px) {
  .yandex-account-chip-name {
    display: none;
  }
  .yandex-account-trigger {
    padding: 0 4px;
  }
}
@media (max-width: 768px), (pointer: coarse) {
  .subfolder-card {
    padding-right: 44px;
    -webkit-touch-callout: none;
    user-select: none;
  }
  .canvas-card {
    -webkit-touch-callout: none;
    user-select: none;
  }
  .subfolder-card-menu,
  .canvas-card .card-manage {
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
