<template>
  <div
    class="drive-page"
    data-drive-view
    @dragenter.prevent="onDragEnter"
    @dragover.prevent="onDragOver"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
  >
    <DriveUploadOverlay ref="uploadOverlay" :active="isDraggingOver && activeTab !== 'photos'" @selected="onFilesSelected" />

    <DriveSidebar
      :photos-enabled="photosEnabled"
      :active-tab="activeTab"
      :current-folder-id="currentFolderId"
      :root-active="currentFolderId === 'root' && route.path === '/drive'"
      :tree-folders="treeFolders"
      @tab="setTab"
      @toggle-tree="toggleTreeNode"
      @navigate="navigateToFolder"
    />

    <!-- Main Content Area -->
    <main class="drive-main">
      <DriveHeader
        :active-tab="activeTab"
        :mobile-search-open="mobileSearchOpen"
        :folder-title="folderTitle"
        :breadcrumb-trail="breadcrumbTrail"
        :search-query="searchQuery"
        :search-all-drive="searchAllDrive"
        :create-menu-open="createMenuOpen"
        :can-share-folder="currentFolderId !== 'root'"
        @back="goBack"
        @upload="triggerFileInput"
        @share-folder="onShareCurrentFolder"
        @toggle-mobile-search="mobileSearchOpen = !mobileSearchOpen"
        @update:search-query="searchQuery = $event"
        @update:search-all-drive="searchAllDrive = $event"
        @clear-search="clearSearch"
        @toggle-create="createMenuOpen = !createMenuOpen"
        @create-folder="onCreateFolder"
        @create-canvas="onCreateCanvas"
        @create-document="onCreateDocument"
      />

      <DriveContentHeader mode="switch" :photos-enabled="photosEnabled" :active-tab="activeTab" :current-folder-id="currentFolderId" @tab="setTab" />

      <!-- Photos Tab View: feed of the whole drive or of the folder subtree -->
      <section v-if="activeTab === 'photos'" class="drive-photos-tab" data-photos-tab>
        <DriveContentHeader mode="photos" :photos-title="photosTitle" />
        <DrivePhotos @open-folder="openPhotoInFolder" />
      </section>

      <!-- Files Tab View -->
      <section v-else class="drive-files-tab" data-files-tab>
        <DriveContentHeader mode="files" :folder-title="folderTitle" :folder-role-label="folderRoleLabel" :active-slice="activeSlice" :slice-defs="sliceDefs" :get-slice-count="getSliceCount" @slice="setSlice" />

        <!-- Toolbar (Sort & Grid/List Toggle) -->
        <DriveFileToolbar
          :sort="activeSort"
          :order="activeOrder"
          :view-mode="viewMode"
          @sort="setSort"
          @toggle-order="toggleOrder"
          @view="viewMode = $event"
        />

        <DriveContentState
          :loading="loading"
          :error="error"
          :is-searching="isSearching"
          :search-results-length="searchResults.length"
          :displayed-items-length="displayedItems.length"
          :active-slice="activeSlice"
          :loading-more="loadingMore"
          :active-next-cursor="activeNextCursor"
          @retry="loadCurrentFolder"
          @load-more="onLoadMore"
        >
          <DriveItemsView
            :items="displayedItems"
            :view-mode="viewMode"
            :active-file-menu-id="activeFileMenuId"
            :phone-active="phoneActive"
            :item-drive-path="itemDrivePath"
            @open="onItemClick"
            @toggle-menu="(item) => toggleFileMenu(item.id)"
            @share="onShareDriveItem"
            @download="onDownloadFile"
            @rename="onRenameFile"
            @phone-fetch="onPhoneFetch"
            @phone-evict="onPhoneEvict"
            @properties="onShowProperties"
            @trash="onTrashFile"
          />

        </DriveContentState>
      </section>

      <!-- Upload Panel (Bottom-right desktop, bottom-sheet mobile; hidden when ActivityJournal is mounted) -->
      <DriveUploadPanel
        v-if="!journalActive && uploadPanelVisible && uploads.length > 0"
        :uploads="uploads"
        @cancel="cancelUpload"
        @hide="uploadPanelVisible = false"
      />

      <DriveFileProperties
        v-if="propertiesItem"
        :file-id="propertiesItem.id"
        :file-name="propertiesItem.name"
        :drive-path="itemDrivePath(propertiesItem)"
        @close="propertiesItem = null"
      />

      <div
        v-if="feedback.message"
        class="dashboard-toast"
        :class="`dashboard-toast-${feedback.type}`"
        :role="feedback.type === 'error' ? 'alert' : 'status'"
        aria-live="polite"
        data-drive-toast
        data-dashboard-toast
      >
        {{ feedback.message }}
      </div>

      <UnifiedSharePanel
        v-if="driveShareTarget"
        :open="Boolean(driveShareTarget)"
        :target-type="driveShareTarget.targetType"
        :target-id="driveShareTarget.targetId"
        :title="driveShareTarget.title"
        @close="driveShareTarget = null"
      />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { onAccessChanged, onIncomingMutated } from '../notifications/useNotifications';
import { useRouter } from 'vue-router';
import { isAuthenticated, textDocuments } from '../api/client';
import { downloadDriveFile, driveApi, resolveDownloadUrl, type DriveItem } from '../api/drive';
import { useDashboardActionRunner } from '../composables/useDashboardActionRunner';
import type { ShareTargetType } from '../api/shares';
import UnifiedSharePanel from '../components/UnifiedSharePanel.vue';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import { useI18n } from '../composables/useI18n';
import { useToast } from '../composables/useToast';
import DriveFileProperties from '../components/DriveFileProperties.vue';
import { encodeFileSourceKey, registerMarkdownFileSource } from '../composables/useMarkdownFileSource';
import { fetchMarkdownTextFromUrl, isFileBytesUnavailableError } from '../documents/markdown-viewer';
import { importMarkdownContent } from '../documents/import-markdown';
import DriveUploadPanel from '../components/DriveUploadPanel.vue';
import DriveUploadOverlay from '../components/DriveUploadOverlay.vue';
import DriveHeader from '../components/DriveHeader.vue';
import DriveContentHeader from '../components/DriveContentHeader.vue';
import DriveContentState from '../components/DriveContentState.vue';
import DriveItemsView from '../components/DriveItemsView.vue';
import DriveSidebar from '../components/DriveSidebar.vue';
import DriveFileToolbar from '../components/DriveFileToolbar.vue';
import DrivePhotos from '../components/photos/DrivePhotos.vue';
import { useDriveSearch } from '../composables/useDriveSearch';
import { useDriveFolderData } from '../composables/useDriveFolderData';
import { useDriveNavigation } from '../composables/useDriveNavigation';
import { useDriveUpload } from '../composables/useDriveUpload';
import { useDriveSidebarTree } from '../composables/useDriveSidebarTree';
import { useDriveFileActions } from '../composables/useDriveFileActions';
import { useDrivePhoneActions } from '../composables/useDrivePhoneActions';
import { useDriveCreateActions } from '../composables/useDriveCreateActions';
import { useDriveDropzone } from '../composables/useDriveDropzone';
import { useDrivePresentation } from '../composables/useDrivePresentation';
import { useDriveLifecycle } from '../composables/useDriveLifecycle';
import { useDrivePageState } from '../composables/useDrivePageState';
import { buildResourcePath } from '../navigation/resourceUrls';
import '../styles/drive-view.css';

const { t } = useI18n();

const { route, currentFolderId, activeSlice, activeSort, activeOrder, viewMode, loading, loadingMore, error, mobileSearchOpen } = useDrivePageState();

// State
const photosTitle = computed(() => t('drivePhotos'));

// File input & Uploads
const uploadOverlay = ref<InstanceType<typeof DriveUploadOverlay> | null>(null);

const { searchQuery, debouncedQuery, searchAllDrive, searchResults, searchNextCursor, isSearching, performSearch, clearSearch } = useDriveSearch({
  folderId: currentFolderId,
  slice: activeSlice,
  loading,
  error,
});

const { invalidateAccess, folderInfo, items, activeNextCursor, loadCurrentFolder, setSlice, setSort, toggleOrder, onLoadMore } = useDriveFolderData({
  folderId: currentFolderId,
  slice: activeSlice,
  sort: activeSort,
  order: activeOrder,
  isSearching,
  debouncedQuery,
  searchAllDrive,
  searchResults,
  searchNextCursor,
  performSearch,
  loading,
  loadingMore,
  error,
});

const { activeFileMenuId, propertiesItem, onDownloadFile, onRenameFile, onTrashFile, onShowProperties, toggleFileMenu } = useDriveFileActions({
  loadCurrentFolder,
});

const { phoneActive, itemDrivePath, onPhoneFetch, onPhoneEvict, ensureLoaded: ensurePhoneLoaded } = useDrivePhoneActions({
  folderInfo,
  isSearching,
  activeFileMenuId,
});

const router = useRouter();
const { feedback, setFeedback } = useDashboardActionRunner();
const { show: showToast } = useToast();
const openingMarkdownIds = new Set<string>();
const driveOrigin = () => route.fullPath;
const isForbiddenError = (err: unknown): boolean => (err as { status?: number } | null)?.status === 403;

const isMarkdownWritable = (item: DriveItem): boolean => {
  const itemFolderId = (item as { folderId?: string | null }).folderId ?? item.parentId ?? null;
  // The loaded folder's role only speaks for items that live in that folder;
  // an item from another folder (all-drive search) is tried and falls back on 403.
  if (itemFolderId && itemFolderId !== currentFolderId.value) return true;
  const folderRole = folderInfo.value?.folder?.role;
  return currentFolderId.value === 'root'
    || !folderRole
    || folderRole === 'owner'
    || folderRole === 'editor';
};

function openDriveMarkdownFile(item: DriveItem, options: { allowImport: boolean }): void {
  const origin = driveOrigin();
  const key = registerMarkdownFileSource({
    key: `drive-file:${item.id}`,
    name: item.name,
    date: item.updatedAt || item.sortDate,
    loadText: async () => {
      const res = await driveApi.getDownloadLink(item.id);
      return fetchMarkdownTextFromUrl(resolveDownloadUrl(res.url));
    },
    download: async () => {
      await downloadDriveFile(item.id, item.name);
    },
    ...(options.allowImport
      ? {
          openAsDocumentMode: 'import' as const,
          openAsDocument: async (content: string, title: string) => {
            const created = await textDocuments.create({ title, folderId: null });
            await importMarkdownContent(created.id, content);
            router.push({ path: buildResourcePath('text-document', created.slug || created.id), query: { from: origin } });
          },
        }
      : {}),
  });
  router.push({ name: 'markdown-file', params: { key: encodeFileSourceKey(key) }, query: { from: origin } });
}

async function openDriveMarkdownAsDocument(item: DriveItem): Promise<void> {
  const origin = driveOrigin();
  const startFullPath = router.currentRoute?.value?.fullPath ?? route.fullPath;
  const bound = await driveApi.bindDriveFileToTextDocument(item.id);
  void loadCurrentFolder();
  if ((router.currentRoute?.value?.fullPath ?? route.fullPath) !== startFullPath) return;
  router.push({ path: buildResourcePath('text-document', bound.slug || bound.id), query: { from: origin } });
}

async function openDriveMarkdown(item: DriveItem): Promise<void> {
  if (isMarkdownWritable(item)) {
    if (openingMarkdownIds.has(item.id)) return;
    openingMarkdownIds.add(item.id);
    try {
      await openDriveMarkdownAsDocument(item);
    } catch (err) {
      const msg = isFileBytesUnavailableError(err) ? t('markdownBytesUnavailable') : t('markdownBindFailed');
      setFeedback('error', msg);
      showToast(msg, 'error');
      openDriveMarkdownFile(item, { allowImport: isForbiddenError(err) && isAuthenticated() });
    } finally {
      openingMarkdownIds.delete(item.id);
    }
    return;
  }
  openDriveMarkdownFile(item, { allowImport: true });
}

const { photosEnabled, activeTab, setTab, openPhotoInFolder, onItemClick, navigateToFolder, goBack } = useDriveNavigation({
  currentFolderId,
  folderPath: computed(() => folderInfo.value?.path || []),
  onDownloadFile,
  onOpenMarkdown: openDriveMarkdown,
});

const { uploads, uploadPanelVisible, journalActive, onFilesSelected, handleFilesUpload, cancelUpload } = useDriveUpload({
  folderId: currentFolderId,
  loadCurrentFolder,
});

const { isDraggingOver, onDragEnter, onDragOver, onDragLeave, onDrop } = useDriveDropzone({
  activeTab,
  handleFilesUpload,
});

const { treeFolders, initSidebarTree, toggleTreeNode } = useDriveSidebarTree();

const { createMenuOpen, onCreateFolder, onCreateCanvas, onCreateDocument } = useDriveCreateActions({
  folderId: currentFolderId,
  loadCurrentFolder,
  refreshSidebar: initSidebarTree,
});

const folderTitle = computed(() => {
  if (currentFolderId.value === 'root') {
    return t('drive');
  }
  return folderInfo.value?.folder.name || t('driveFolder');
});

useDocumentTitle(computed(() => `${folderTitle.value} — ${t('drive')}`));

const { folderRoleLabel, breadcrumbTrail, sliceDefs, getSliceCount, displayedItems } = useDrivePresentation({
  folderInfo,
  items,
  searchResults,
  isSearching,
});

function triggerFileInput() {
  uploadOverlay.value?.open();
}

const driveShareTarget = ref<{ targetType: ShareTargetType; targetId: string; title: string } | null>(null);

function resolveDriveShareTargetType(kind: DriveItem['kind']): ShareTargetType {
  if (kind === 'folder') return 'folder';
  if (kind === 'canvas') return 'canvas';
  if (kind === 'text-document') return 'text-document';
  if (kind === 'html-document') return 'html-document';
  if (kind === 'board' || kind === 'sheet') return 'interactive-template';
  return 'file';
}

function onShareDriveItem(item: DriveItem) {
  activeFileMenuId.value = null;
  driveShareTarget.value = {
    targetType: resolveDriveShareTargetType(item.kind),
    targetId: item.id,
    title: item.name,
  };
}

function onShareCurrentFolder() {
  if (currentFolderId.value === 'root') return;
  driveShareTarget.value = {
    targetType: 'folder',
    targetId: currentFolderId.value,
    title: folderTitle.value,
  };
}

onBeforeUnmount(onAccessChanged(() => {
  propertiesItem.value = null;
  driveShareTarget.value = null;
  activeFileMenuId.value = null;
}));
onBeforeUnmount(onIncomingMutated(() => {
  treeFolders.value = [];
  invalidateAccess();
  void initSidebarTree();
}));

useDriveLifecycle({
  folderId: currentFolderId,
  searchQuery,
  debouncedQuery,
  searchResults,
  loadCurrentFolder,
  initSidebarTree,
  ensurePhoneLoaded,
  createMenuOpen,
  activeFileMenuId,
});
</script>
