<template>
  <div
    ref="dashboardViewRoot"
    class="app-layout dashboard-view"
    :class="{ 'winter-dashboard': winterVisible, 'is-android-app': isAndroidApp || hasMobileTabbar, 'is-phone-web': isPhoneWeb, 'is-drawer-dragging': drawerSwipe.isDragging.value }"
    :style="drawerSwipe.hostStyle.value"
    @click.capture="onAppClickCapture"
    @keydown.capture="onAppKeydownCapture"
    @click="closeCardMenu"
  >
    <WinterSnowfall v-if="winterVisible" home />
    <div
      v-if="drawerSwipe.isDragging.value && !mobileSidebarOpen"
      class="drawer-swipe-scrim"
      :style="{ opacity: drawerSwipe.dragProgress.value }"
      aria-hidden="true"
    ></div>
    <div
      class="dashboard-app-shell explorer-app-shell"
      :class="{
        'sidebar-collapsed': isLoggedIn && sidebarCollapsed,
        'dashboard-app-shell-public': !isLoggedIn,
        'is-gallery-mode': isLoggedIn && activeSection.kind === 'gallery',
      }"
    >
      <DashboardSidebar
        ref="sidebarRef"
        :admin="admin"
        v-if="isLoggedIn"
        :active-section="activeSection"
        :feed-section="isHomeFeed ? activeFeedSection : null"
        :mode="sidebarMode"
        :width-state="sidebarWidthState"
        :collapsed="sidebarCollapsed"
        :mobile-open="mobileSidebarOpen"
        :android-app="isAndroidApp"
        :folders="sidebarFolders"
        :all-folders="sidebarAllFolders"
        :highlighted-folder-id="highlightedWorkspaceFolderId"
        :highlighted-yandex-path="highlightedWorkspaceYandexPath"
        :selected-workspace-keys="selectedKeys"
        :spaces="isLoggedIn"
        :yandex-refresh-key="yandexRefreshKey"
        :incoming-access-requests-count="incomingRequests.length"
        :devices-online-count="devicesOnlineCount"
        :devices-paired="devicesPaired"
        :folder-drag-id="folderDragId"
        @select="onSidebarSelect"
        @switch-mode="onSwitchSidebarMode"
        @toggle-mobile-drawer="onToggleMobileDrawer"
        @update:collapsed="onSidebarCollapsedChange"
        @toggle-collapse="onSidebarCollapseButton"
        @open-yandex-file="openYandexSidebarFile"
        @create-folder="openCreateGroupModal"
        @share-space="openAlbumShareById"
        @toggle-width="toggleSidebarWidth"
        @close-mobile="closeMobileSidebar"
        @open-file="openSidebarFile"
        @toggle-folder="toggleTreeExpanded"
        @navigate-up="goToParentFolder"
        @tree-contextmenu="onTreeContextMenu"
        @drop-group-to-folder="(p) => onDropGroupToFolder(p.folderId, p.drag)"
        @drop-group-to-album="(p) => onDropGroupToAlbum(p.albumId, p.drag)"
        @drop-group-to-yandex="onDropGroupToYandex"
        @drop-external-files="(p) => onDropExternalFilesToFolder(p.folderId, p.files)"
        @drop-external-files-yandex="({ path, files }) => onDropExternalFilesToYandex(path, files)"
        @folder-drag-start="onSidebarFolderDragStart"
        @folder-drag-end="onFolderDragEnd"
        @folder-drag-enter="onSidebarFolderDragEnter"
        @folder-drag-over="onSidebarFolderDragOver"
        @folder-drag-leave="onSidebarFolderDragLeave"
        @folder-drop="onSidebarFolderDrop"
      >
        <template #gallery-sidebar>
          <GallerySidebar
            ref="gallerySidebarRef"
            :active-section="(gallerySection as GallerySection)"
            :active-album-id="galleryAlbumId"
            :active-folder-id="galleryFolderId"
            :active-yandex-path="galleryYandexPath"
            :highlighted-folder-id="galleryHighlightFolderId"
            :highlighted-file-id="galleryHighlightFileId"
            :folders="galleryStorageFolders"
            :counts="gallerySidebarCounts"
            @select-section="onGallerySelectSection"
            @select-album="onGallerySelectAlbum"
            @select-folder="onGallerySelectFolder"
            @select-file="onGallerySelectFile"
            @select-yandex="onGallerySelectYandex"
            @create-album="createSpace"
            @share-album="openAlbumShareById"
            @open-trash="onGalleryOpenTrash"
            @drop-favorites="onGalleryDropFavorites"
            @drop-album="onGalleryDropAlbum"
            @drop-folder="onGalleryDropFolder"
            @drop-yandex="(targetPath, fileIds, folderIds) => exportToYandex({ fileIds, folderIds }, targetPath)"
            @drop-external-files-yandex="(targetPath, files) => onDropExternalFilesToYandex(targetPath, files)"
            @folder-contextmenu="onGalleryFolderContextMenu"
            @yandex-contextmenu="onGalleryYandexContextMenu"
            @album-sources-changed="onGalleryAlbumSourcesChanged"
          />
        </template>
      </DashboardSidebar>
      <div
        class="dashboard-central-shell"
        data-dashboard-dropzone
        @dragenter="onExternalDragEnter"
        @dragover="onExternalDragOver"
        @dragleave="onExternalDragLeave"
        @drop="onExternalDrop"
      >
      <DriveUploadOverlay
        :active="isExternalDraggingOver && activeSection.kind !== 'gallery'"
        :label="externalDropLabel"
        :show-input="false"
      />
      <div
        v-if="marquee"
        class="dashboard-marquee"
        :style="{ left: marquee.left + 'px', top: marquee.top + 'px', width: marquee.width + 'px', height: marquee.height + 'px' }"
        aria-hidden="true"
        data-marquee
      ></div>
      <Transition name="dashboard-upload-panel">
        <DashboardUploadPanel
          v-if="!journalActive && uploadPanelOpen && uploads.length"
          :uploads="uploads"
          :summary="uploadSummary"
          @cancel="cancelUpload"
          @collapse="uploadPanelOpen = false"
          @hide="clearFinishedUploads"
        />
      </Transition>
      <Transition name="dashboard-upload-badge">
        <DashboardUploadBadge v-if="!journalActive && !uploadPanelOpen && uploads.length" :summary="uploadSummary" @open="uploadPanelOpen = true" />
      </Transition>
      <DashboardStatusOverlays
        v-if="!journalActive"
        :download-phase="downloadStatus.phase"
        :transfer-status-text="transferStatusText"
        :transfer-status-percent="transferStatusPercent"
      />
      <Transition name="pinch-hud-fade">
        <div
          v-if="filesPinchHudVisible"
          class="explorer-pinch-hud"
          role="status"
          aria-live="polite"
          data-testid="pinch-density-hud"
        >
          {{ filesPinchHudLabel }}
        </div>
      </Transition>
    <DashboardPublicHeader v-if="!isLoggedIn" v-model:search-query="searchQuery" :folder-search-placeholder="folderSearchPlaceholder" />
    <ExplorerHeadroomBar
      v-else-if="activeSection.kind !== 'gallery'"
      ref="headroomBarRef"
      :headroom-hidden="headroomHidden"
      :elevated="headroomElevated"
      :view-mode="explorerViewMode"
      :album-view-mode="albumViewMode"
      :view-toggle-mode="phoneViewInMenu ? 'none' : headroomViewToggleMode"
      :can-go-back="canGoBack"
      :can-go-up="activeSection.kind === 'folder' || activeSection.kind === 'space' || activeSection.kind === 'yandex'"
      :show-nav-arrows="true"
      :show-expand-button="showSidebarExpand"
      :show-mobile-menu-button="false"
      :android-app="isAndroidApp"
      v-model:search-query="searchQuery"
      :search-inline-results-mode="true"
      v-model:search-scope-mode="s2ScopeMode"
      :search-scope-label="s2ScopeLabel"
      v-model:search-type-filter="s2TypeFilter"
      :search-selected-types="searchSelectedTypes"
      :search-type-options="explorerTypeOptions"
      :search-tag-options="facetTagOptions"
      :search-custom-facet-groups="feedFacets?.groups"
      :search-selected-tags="selectedTags"
      :search-current-scope-count="facetCurrentScopeCount"
      :search-global-scope-count="facetGlobalScopeCount"
      :search-results-count="feedFacets ? feedFacets.results ?? null : facetResultsCount"
      :search-loading="facetRemoteLoading"
      :search-placeholder="linkShare && activeSection.kind === 'link' ? t('linkFeedSearch').replace('{name}', linkShare.title) : ''"
      :search-folders="s2SearchFolders"
      :search-albums="s2SearchAlbums"
      :search-items="s2SearchItems"
      :show-active-filters-strip="true"
      @click.capture="onHeadroomClickCapture"
      @expand-sidebar="onExpandSidebar"
      @open-mobile-sidebar="openMobileSidebar"
      @go-back="goBack"
      @go-up="goToParentFolder"
      @update:search-selected-types="onUpdateSearchSelectedTypes"
      @update:search-selected-tags="onUpdateSearchSelectedTags"
      @reset-search-filters="onResetSearchFilters"
      @toggle-search-facet="onToggleFeedFacet"
      @select-search-folder="onSearchSelectFolder"
      @select-search-album="onSearchSelectAlbum"
      @open-search-item="onSearchOpenItem"
      @update:view-mode="setExplorerViewMode"
      @update:album-view-mode="setAlbumViewMode"
    >
      <template #center>
        <div v-if="yandexPath !== null && isMobileHeadroom" :ref="setYandexTopCenter" class="yandex-top-center" data-yandex-top-center></div>
      </template>
      <template #filters>
        <DashboardSortMenu
          v-if="activeSection.kind !== 'trash' && !hasFeedSortBar"
          :open="openControlMenu === 'sort:desktop'"
          :mode="sortMode"
          :sheet="isMobileHeadroom"
          @toggle="toggleToolbarMenu('sort:desktop')"
          @select="selectSortMode"
        />
      </template>
      <template #actions>
        <FeedLayoutToggle v-if="hasFeedSortBar && !phoneViewInMenu" :mode="spacesLayout" @update:mode="setSpacesLayout" />
      </template>
      <template #right>
        <TabsButton v-if="desktopTabsEnabled" />
        <!-- «Мои»: only the Spaces the user owns. -->
        <button
          v-if="activeSection.kind === 'spaces'"
          type="button"
          :class="[isMobileHeadroom ? 'icon-btn' : 'spaces-top-mine', 'spaces-mine-toggle']"
          :aria-pressed="spacesMineOnly"
          :aria-label="t('spovMineOnly')"
          :title="t('spovMineOnly')"
          data-spaces-mine
          @click="spacesMineOnly = !spacesMineOnly"
        >
          <Crown :size="isMobileHeadroom ? 19 : 15" aria-hidden="true" />
          <span v-if="!isMobileHeadroom">{{ t('spovMine') }}</span>
        </button>
        <!-- The Spaces tab: a labelled main button on a computer, a round planet-plus in the phone's plate. -->
        <button
          v-if="activeSection.kind === 'spaces'"
          type="button"
          :class="isMobileHeadroom ? 'icon-btn' : 'spaces-top-create'"
          :aria-label="t('spovCreate')"
          :title="t('spovCreate')"
          data-testid="spaces-create"
          @click="createSpace"
        >
          <SpacePlusIcon :size="isMobileHeadroom ? 21 : 17" />
          <span v-if="!isMobileHeadroom">{{ t('spovCreate') }}</span>
        </button>
        <!-- The open Space's buttons (adding, sharing, its link, leaving) come here from SpaceInfoBar. -->
        <!-- A Yandex Disk folder's buttons come to the same place. -->
        <div v-if="spaceId !== null || yandexPath !== null || activeSection.kind === 'link'" :ref="setSpaceTopActions" class="space-top-actions" :data-space-top-actions="spaceId !== null ? '' : undefined"></div>
        <button
          v-if="phoneViewInMenu"
          type="button"
          class="icon-btn"
          aria-haspopup="menu"
          :aria-expanded="explorerCtxMenu.open && Boolean(explorerCtxMenu.topMore)"
          :aria-label="t(spaceId !== null ? 'spaceActionsMenu' : 'topMore')"
          :title="t(spaceId !== null ? 'spaceActionsMenu' : 'topMore')"
          data-top-more
          :data-space-more="spaceId !== null ? '' : undefined"
          @click="openTopMore"
        >
          <MoreHorizontal :size="19" aria-hidden="true" />
        </button>
      </template>
    </ExplorerHeadroomBar>

    <main
      ref="dashboardMain"
      class="app-main dashboard"
      :class="{
        'app-main-gallery': isLoggedIn && activeSection.kind === 'gallery',
        'is-pinch-zoom-surface': explorerGridPinchEnabled,
        'is-headroom-hidden': headroomHidden,
      }"
      @scroll.passive="onDashboardMainScroll"
      @pointerdown="onDashboardMainPointerDown"
      @contextmenu="onDashboardMainContextMenu"
      @touchstart.passive="onDashboardPullStart"
      @touchmove="onDashboardPullMove"
      @touchend="onDashboardPullEnd"
      @touchcancel="resetDashboardPull"
    >
    <!-- One grid/list choice for the whole dashboard: every feed section
         and every folder (persisted in localStorage via qspace:viewMode). -->
    <div
      ref="dashboardShell"
      class="dashboard-shell"
      :class="[{ 'dashboard-list-view': !isLoggedIn && recentViewMode === 'list', 'dashboard-selecting': selectedKeys.length > 0, 'dashboard-marquee-active': Boolean(marquee), 'dashboard-shell-gallery': isLoggedIn && activeSection.kind === 'gallery' }, 'dashboard-nav-' + navDirection]"
      :data-mobile-tile-cols="explorerViewMode === 'grid' ? mobileTileCols : undefined"
      :data-desktop-tile-cols="explorerViewMode === 'grid' && desktopTileCols !== null ? desktopTileCols : undefined"
      :style="explorerGridDensityStyle"
      @click.capture="onSelectionClickCapture"
    >
    <DashboardToolbarControls
      v-if="!isLoggedIn"
      :show-controls="spaceId === null"
      :filter-open="openControlMenu === 'filter:desktop'"
      :sort-open="openControlMenu === 'sort:desktop'"
      :content-types="contentTypes"
      :tags="allTagNames"
      :selected-tags="selectedTags"
      :with-files="activeSection.kind === 'folder'"
      :sort-mode="sortMode"
      :search-query="searchQuery"
      :search-placeholder="folderSearchPlaceholder"
      @add="spaceId !== null ? spaceView?.startAdd($event) : yandexPath !== null ? openYandexAddDialog(yandexPath) : openAddDialog()"
      @toggle-filter="toggleToolbarMenu('filter:desktop')"
      @toggle-sort="toggleToolbarMenu('sort:desktop')"
      @update:types="contentTypes = $event"
      @toggle-tag="toggleSelectedTag"
      @reset-filters="clearTypeAndTagFilters"
      @select-sort="selectSortMode"
      @update:search="searchQuery = $event"
    />

    <!-- Bottom floating Liquid Glass pill above the mobile mode tabbar (never shifts layout). -->
    <div
      v-if="isRefreshing && !loading"
      class="q-bottom-updating-pill"
      :class="{ 'is-above-selection': selectedKeys.length > 0 }"
      role="status"
      aria-live="polite"
      data-updating-list-pill
    >
      <span class="q-bottom-updating-spinner" aria-hidden="true"></span>
      <span>{{ t('updatingList') }}</span>
    </div>
    <section
      v-if="isLoggedIn && activeSection.kind === 'recent'"
      id="feed-recent"
      class="dash-section dashboard-recents dashboard-feed-section"
      data-dashboard-view="recent"
      data-feed-section="recent"
    >
      <TeamBanners v-if="teamBannersEnabled" :locale="locale" />
      <template v-if="favoriteTiles.length">
        <div id="feed-favorites" class="dash-section-head dashboard-recent-folders-head" data-feed-section="favorites">
          <h2>{{ t('explorerFavorites') }}</h2>
        </div>
        <div class="dash-grid q-tile-grid" data-home-favorites>
          <div
            v-for="fav in favoriteTiles"
            :key="fav.key"
            role="button"
            tabindex="0"
            class="subfolder-card q-tile"
            v-bind="fav.kind === 'folder' ? folderAccent(fav.id) : fileAccent(fav.kind, fav.id)"
            :data-favorite-tile="fav.key"
            :data-select-key="fav.key"
            :data-selected="selectedKeys.includes(fav.key) || undefined"
            @click="onFavoriteTileClick($event, fav)"
            @dblclick.stop="onFavoriteTileDblClick($event, fav)"
            @keydown.enter.self.prevent="selectedKeys.length <= 1 && openFavoriteTile(fav)"
            @contextmenu.prevent.stop="onFavoriteTileContextMenu($event, fav)"
          >
            <TileBody
              :kind="fav.kind === 'drive-file' ? 'file' : isMarkdownFavorite(fav) ? 'text-document' : fav.kind"
              :name="favoriteDisplayName(fav)"
              :meta="fav.subtitle"
              :preview="homePreviews.previewOf(fav.key)"
              :cover-urls="homeCoversOf(fav.kind, fav.id)"
              @preview-error="homePreviews.onError({ key: fav.key, fileId: fav.id })"
            >
              <template v-if="fav.kind === 'drive-file' || fav.kind === 'file'" #icon><FileTypeIcon :name="fav.name" /></template>
              <template v-if="fav.kind === 'drive-file' || fav.kind === 'file'" #page><FormatPreview :name="fav.name" :kind="isMarkdownFavorite(fav) ? 'text-document' : 'file'" /></template>
              <template v-else-if="fav.kind !== 'folder' && fav.kind !== 'space'" #page><ResourceThumb :kind="fav.kind" :id="fav.id" :title="favoriteDisplayName(fav)" /></template>
            </TileBody>
            <button
              type="button"
              class="card-manage subfolder-card-menu"
              :title="t('groupActions')"
              :aria-label="t('groupActions')"
              :data-favorite-menu="fav.key"
              @pointerdown.stop
              @click.stop="onFavoriteTileContextMenu($event, fav)"
            >⋯</button>
          </div>
        </div>
      </template>

      <div class="dash-section-head dashboard-recent-head">
        <h2>{{ t('recents') }}</h2>
      </div>
      <p v-if="recentRefreshFailed && visibleRecent.length" class="dashboard-recents-stale" role="status" data-recent-stale>
        {{ t('recentStale') }}
        <button type="button" class="dash-empty-reset" @click.stop="retryRecent">{{ t('retry') }}</button>
      </p>
      <ExplorerTableView
        v-if="visibleRecent.length && explorerViewMode === 'table'"
        :rows="recentTableRows"
        :selected-keys="selectedKeys"
        :external-sort-mode="sortMode"
        :external-sort-seq="sortSyncSeq"
        @update:selected-keys="onWorkspaceSelectionChange"
        @update:sort="onExplorerTableSort"
        @open="openExplorerTableRow"
        @contextmenu="onTableRowContextMenu"
        @album-click="onOpenAlbumByIdOrName"
      />
      <DashboardRecentResources
        v-else-if="visibleRecent.length"
        :items="visibleRecent"
        :recent-view-mode="recentViewMode"
        :is-logged-in="isLoggedIn"
        :has-selection="selectedKeys.length > 0"
        :selection-key="selectionKey"
        :is-selected="isSelected"
        :folder-path="recentFolderPath"
        :format-opened-at="formatRecentOpenedAt"
        :format-mobile-date="formatCardDateMobile"
        @open="openRecentResource"
        @toggle="(item) => toggleSelected(selectionKey(item))"
        @contextmenu="(ev, item) => onGridItemContextMenu(ev, item)"
      />
      <div v-else-if="recentRefreshFailed" class="dash-empty dashboard-recents-error" role="alert" data-recent-error>
        {{ t('recentLoadFailed') }}
        <button type="button" class="dash-empty-reset" data-recent-retry @click.stop="retryRecent">{{ t('retry') }}</button>
      </div>
      <div v-else-if="recentResources.length" class="dash-empty dashboard-recents-empty">
        {{ t('noRecentMatches') }}
        <button v-if="hasActiveFilter" type="button" class="dash-empty-reset" data-reset-filters @click.stop="resetFilters">{{ t('resetFilters') }}</button>
      </div>
      <div v-else class="dash-grid q-tile-grid" data-feed-grid="recent">
          <button type="button" class="dashboard-add-tile dashboard-recents-empty" data-feed-add="recent" @click.stop="openAddFromTile('recent')">
            <span class="dashboard-add-tile-label"><Plus :size="18" aria-hidden="true" />{{ t('add') }}</span>
          </button>
      </div>
      <button
        v-if="recentShowAllAvailable"
        type="button"
        class="dashboard-recent-show-all"
        @click="toggleRecentExpanded"
      >
        <span>{{ recentExpanded ? t('showLess') : `${t('showAll')} ${recentTotal}` }}</span>
        <ChevronDown v-if="!recentExpanded" :size="15" aria-hidden="true" />
        <ChevronUp v-else :size="15" aria-hidden="true" />
      </button>

      <div id="feed-folders" class="dash-section-head dashboard-recent-folders-head dashboard-feed-anchor" data-feed-anchor="folders">
        <h2>{{ t('folders') }}</h2>
      </div>
      <div class="dash-grid q-tile-grid" data-recent-folders>
        <div
          v-for="folder in recentFolderTiles"
          :key="'recent-folder-' + folder.id"
          role="button"
          tabindex="0"
          class="subfolder-card q-tile"
          :class="{ 'subfolder-card-zero-match': folder.zeroMatch, 'is-drop-target': recentFolderDropTargetId === folder.id }"
          v-bind="folderAccent(folder.id)"
          v-file-info="{ title: folder.name, rows: [[t('fileInfoModified'), folder.latest ? formatDate(folder.latest) : null]] }"
          :data-recent-folder-tile="folder.id"
          :data-select-key="'folder:' + folder.id"
          :data-selected="selectedKeys.includes('folder:' + folder.id) || undefined"
          @click="onRecentFolderTileClick($event, folder.id)"
          @dblclick.stop="onRecentFolderTileDblClick($event, folder.id)"
          @keydown.enter.self.prevent="selectedKeys.length <= 1 && selectFolder(folder.id)"
          @contextmenu.prevent.stop="onGridFolderContextMenu($event, folder)"
          @dragover="onRecentFolderDragOver($event, folder.id)"
          @dragleave="onRecentFolderDragLeave($event, folder.id)"
          @drop="onRecentFolderDrop($event, folder.id)"
        >
          <TileBody
            kind="folder"
            :name="folder.name"
            :meta="joinFacts(folder.displayCount, shortDate(folder.latest, locale))"
            :cover-urls="folderCovers.coversOf(folder.id)"
          />
          <button
            type="button"
            class="card-manage subfolder-card-menu"
            :title="t('groupActions')"
            :aria-label="t('groupActions')"
            :data-recent-folder-menu="folder.id"
            @pointerdown.stop
            @click.stop="onGridFolderContextMenu($event, folder)"
          >⋯</button>
        </div>
        <button
          type="button"
          class="dashboard-add-tile q-tile"
          data-feed-add="folders"
          data-feed-folders-add
          @click.stop="openCreateGroupModal()"
        >
          <span class="dashboard-add-tile-orb" aria-hidden="true"><Plus :size="22" /></span>
          <span class="dashboard-add-tile-label">{{ t('explorerNewFolder') }}</span>
        </button>
      </div>

      <!-- Unified Albums (Spaces) on Home feed. Yandex Disk lives only under Clouds. -->
      <div id="feed-spaces" class="dash-section-head dashboard-recent-folders-head dashboard-feed-anchor" data-feed-anchor="spaces">
        <h2>{{ t('spaces') }}</h2>
      </div>
      <div v-if="spaceTiles.length" class="dash-grid q-tile-grid" data-recent-spaces>
        <div
          v-for="space in spaceTiles"
          :key="'recent-space-' + space.id"
          class="space-overview-card-wrap"
        >
          <div
            role="button"
            tabindex="0"
            class="subfolder-card q-tile"
            v-file-info="{ title: space.name, rows: [[t('fileInfoModified'), space.updatedAt ? formatDate(space.updatedAt) : null]] }"
            :data-recent-space-tile="space.id"
            :data-select-key="'space:' + space.id"
            :data-selected="selectedKeys.includes('space:' + space.id) || undefined"
            @click="onSpaceTileClick($event, space.id)"
            @dblclick.stop="onSpaceTileDblClick($event, space.id)"
            @keydown.enter.self.prevent="selectedKeys.length <= 1 && selectDashboardSection({ kind: 'space', spaceId: space.id })"
            @contextmenu.prevent.stop="onSpaceTileContextMenu($event, space)"
          >
            <TileBody
              kind="space"
              :name="space.name"
              :meta="joinFacts(countLabel(space.totalCount || space.itemCount || space.sourceCount), shortDate(space.updatedAt, locale))"
              :cover-urls="homeCoversOf('space', space.id)"
            />
            <button
              type="button"
              class="card-manage subfolder-card-menu"
              :title="t('groupActions')"
              :aria-label="t('groupActions')"
              :data-recent-space-menu="space.id"
              @pointerdown.stop
              @click.stop="onSpaceTileContextMenu($event, space)"
            >⋯</button>
          </div>
        </div>
      </div>
      <div v-else class="dash-grid" data-recent-spaces-empty>
        <button type="button" class="dashboard-add-tile" data-feed-add="spaces" @click.stop="createSpace">
          <span class="dashboard-add-tile-label"><SpacePlusIcon :size="20" />{{ t('add') }}</span>
        </button>
      </div>
    </section>
    <div
      v-if="isNativeDashboard && dashboardPullDistance > 0 && !isRefreshing"
      class="dashboard-pull-status"
      :class="{ ready: dashboardPullDistance >= DASHBOARD_PULL_THRESHOLD, 'is-above-selection': selectedKeys.length > 0 }"
      role="status"
      aria-live="polite"
    >
      <span class="dashboard-pull-icon" aria-hidden="true">↓</span>
      <span>{{ dashboardPullDistance >= DASHBOARD_PULL_THRESHOLD ? t('releaseToRefresh') : t('pullToRefresh') }}</span>
    </div>

    <div
      v-if="feedback.message"
      class="dashboard-toast"
      :class="`dashboard-toast-${feedback.type}`"
      :role="feedback.type === 'error' ? 'alert' : 'status'"
      aria-live="polite"
      data-dashboard-toast
    >
      {{ feedback.message }}
    </div>

    <div v-if="loading" class="dash-loading">{{ t('loading') }}</div>

    <template v-else>
      <DashboardAccessRequests
        v-if="isLoggedIn && activeSection.kind === 'recent'"
        :requests="incomingRequests"
        :is-busy="isBusy"
        @refresh="load"
        @resolve="resolveAccessRequest"
      />

      <section
        v-if="isLoggedIn && activeSection.kind === 'home'"
        class="dashboard-folder-content"
        data-dashboard-view="home"
      >
        <div class="folder-manager-row">
          <div class="folder-manager-body" @contextmenu.prevent.stop="onEmptyAreaContextMenu">
            <ExplorerTableView
              v-if="explorerViewMode === 'table'"
              :rows="homeRootTableRows"
              :folders-by-name="!folderSortChosen"
              :selected-keys="selectedKeys"
              :external-sort-mode="sortMode"
              :external-sort-seq="sortSyncSeq"
              :allow-empty-context-menu="true"
              @update:selected-keys="onWorkspaceSelectionChange"
              @update:sort="onExplorerTableSort"
              @open="openExplorerTableRow"
              @contextmenu="onTableRowContextMenu"
              @empty-contextmenu="onEmptyAreaContextMenu"
              @album-click="onOpenAlbumByIdOrName"
              @drop-on-folder="(targetRow, payload) => onDropGroupToFolder(targetRow.id, payload)"
              @drop-external-files="(p) => onDropExternalFilesToFolder(p.folderId, p.files)"
            />
            <DashboardActiveSubfolders
              v-if="explorerViewMode !== 'table'"
              :subfolders="homeRootSubfolders"
              :folder-accent="folderAccent"
              :active-folder-empty="homeRootEmpty"
              :has-active-filter="hasActiveFilter"
              :is-owner="true"
              :format-date="formatDate"
              :selected-keys="selectedKeys"
              :build-group-drag-entries="buildGroupDragEntriesForKeys"
              @select="selectFolder"
              @select-item="(id) => toggleSelected('folder:' + id)"
              @reset="resetFilters"
              @add="openAddDialog()"
              @contextmenu="(ev, folder) => onGridFolderContextMenu(ev, folder)"
              @drop-external-files="(p) => onDropExternalFilesToFolder(p.folderId, p.files)"
              @drop-on-folder="(targetFolderId, payload) => onDropGroupToFolder(targetFolderId, payload)"
            />
            <div
              v-if="showScopedSearchEverywhereCta"
              class="explorer-search-everywhere-bar"
              data-search-everywhere-bar
            >
              <button
                type="button"
                class="btn-secondary"
                data-search-everywhere-btn
                @click="s2ScopeMode = 'global'"
              >
                {{ searchEverywhereCtaLabel }}
              </button>
            </div>
            <div class="dash-grid q-tile-grid" v-show="explorerViewMode !== 'table'">
              <DashboardFolderResourceGrid
                :items="homeRootItems"
                :selected-keys="selectedKeys"
                :is-logged-in="isLoggedIn"
                :is-busy="isBusy"
                :dragging-resource-id="draggingResourceId"
                :open-menu-canvas-id="openMenuCanvasId"
                :renaming-id="renamingId"
                :card-menu-style="cardMenuStyle"
                :selection-key="selectionKey"
                :is-selected="isSelected"
                :is-owned-resource="isOwnedResource"
                :format-date="formatDate"
                :format-card-date-mobile="formatCardDateMobile"
                :interactive-template-type-label="interactiveTemplateTypeLabel"
                :resource-actions="resourceActions"
                :current-folder-id="null"
                :folder-path="facetGetFolderPath"
                @open-canvas="openCanvasFromCard"
                @open-html="openHtmlDocumentFromCard"
                @open-text="openTextDocumentFromCard"
                @open-interactive="openInteractiveTemplate"
                @remember="(type, routeId) => rememberRecentResource(type, routeId, { skipServerMark: true })"
                @start-rename="startRename"
                @finish-rename="finishRename"
                @cancel-rename="renamingId = ''"
                @toggle-selected="toggleSelected"
                @toggle-pinned="togglePinned"
                @open-context-menu="(ev, item) => onGridItemContextMenu(ev, item)"
                @select-action="handleResourceAction"
                @contextmenu="(ev, item) => onGridItemContextMenu(ev, item)"
                @jump-folder="selectFolder"
              />
              <DashboardFolderFiles
                folder-id="root"
                :query="searchQuery"
                :override-files="homeRootFilteredDriveFiles"
                :filtered-out="homeRootFilteredDriveFiles === null && ((!typePasses(contentTypes, 'file') && !typePasses(contentTypes, 'text-document')) || selectedTags.length > 0)"
                :markdown-only="homeRootFilteredDriveFiles === null && !typePasses(contentTypes, 'file') && typePasses(contentTypes, 'text-document')"
                :sort-mode="sortMode"
                :refresh-key="folderFilesRefreshKey"
                :selectable="isLoggedIn"
                :selected-keys="selectedKeys"
                :selected-count="selectedKeys.length"
                :current-folder-id="null"
                :folder-path="facetGetFolderPath"
                @count="homeRootFileCount = $event"
                @files="homeRootDriveFiles = $event"
                @loaded-files="rawHomeRootDriveFiles = $event"
                @toggle-select="toggleSelected"
                @open-image="openDriveImage"
                @open-markdown="openDriveMarkdown"
                @previews="folderDrivePreviews = $event"
                @open-context-menu="({ event, item }) => onGridDriveFileContextMenu(event, item)"
                @contextmenu="(ev, file) => onGridDriveFileContextMenu(ev, file)"
                @jump-folder="selectFolder"
              />
            </div>
          </div>
        </div>
      </section>

      <section
        v-if="isLoggedIn && activeSection.kind === 'folder' && activeFolder"
        class="dashboard-folder-content"
        data-dashboard-view="folder"
      >
          <div
            :key="activeFolder.id"
            class="folder-manager-row"
          >
              <div ref="activeFolderBody" class="folder-manager-body" @scroll="onFolderBodyScroll" @contextmenu.prevent.stop="onEmptyAreaContextMenu">
                <ExplorerTableView
                  v-if="explorerViewMode === 'table'"
                  :rows="activeFolderTableRows"
                  :folders-by-name="!folderSortChosen"
                  :selected-keys="selectedKeys"
                  :external-sort-mode="sortMode"
                  :external-sort-seq="sortSyncSeq"
                  :allow-empty-context-menu="true"
                  @update:selected-keys="onWorkspaceSelectionChange"
                  @update:sort="onExplorerTableSort"
                  @open="openExplorerTableRow"
                  @contextmenu="onTableRowContextMenu"
                  @empty-contextmenu="onEmptyAreaContextMenu"
                  @album-click="onOpenAlbumByIdOrName"
                  @drop-on-folder="(targetRow, payload) => onDropGroupToFolder(targetRow.id, payload)"
                  @drop-external-files="(p) => onDropExternalFilesToFolder(p.folderId, p.files)"
                />
                <DashboardActiveSubfolders
                  v-if="explorerViewMode !== 'table'"
                  :subfolders="activeSubfolders"
                  :folder-accent="folderAccent"
                  :active-folder-empty="activeFolderEmpty"
                  :has-active-filter="hasActiveFilter"
                  :is-owner="activeFolder.role === 'owner'"
                  :can-accept-files="isFolderWritable(activeFolder)"
                  :format-date="formatDate"
                  :selected-keys="selectedKeys"
                  :build-group-drag-entries="buildGroupDragEntriesForKeys"
                  @select="selectFolder"
                  @select-item="(id) => toggleSelected('folder:' + id)"
                  @reset="resetFilters"
                  @add="openAddFromTile('folder')"
                  @contextmenu="(ev, folder) => onGridFolderContextMenu(ev, folder)"
                  @drop-external-files="(p) => onDropExternalFilesToFolder(p.folderId, p.files)"
                  @drop-on-folder="(targetFolderId, payload) => onDropGroupToFolder(targetFolderId, payload)"
                />
                <div
                  v-if="showScopedSearchEverywhereCta"
                  class="explorer-search-everywhere-bar"
                  data-search-everywhere-bar
                >
                  <button
                    type="button"
                    class="btn-secondary"
                    data-search-everywhere-btn
                    @click="s2ScopeMode = 'global'"
                  >
                    {{ searchEverywhereCtaLabel }}
                  </button>
                </div>
                <div class="dash-grid q-tile-grid" v-show="explorerViewMode !== 'table'">
                  <DashboardFolderResourceGrid
                    :items="activeFolder.items"
                    :selected-keys="selectedKeys"
                    :is-logged-in="isLoggedIn"
                    :is-busy="isBusy"
                    :dragging-resource-id="draggingResourceId"
                    :open-menu-canvas-id="openMenuCanvasId"
                    :renaming-id="renamingId"
                    :card-menu-style="cardMenuStyle"
                    :selection-key="selectionKey"
                    :is-selected="isSelected"
                    :is-owned-resource="isOwnedResource"
                    :format-date="formatDate"
                    :format-card-date-mobile="formatCardDateMobile"
                    :interactive-template-type-label="interactiveTemplateTypeLabel"
                    :resource-actions="resourceActions"
                    :current-folder-id="activeFolder.id"
                    :folder-path="facetGetFolderPath"
                    @open-canvas="openCanvasFromCard"
                    @open-html="openHtmlDocumentFromCard"
                    @open-text="openTextDocumentFromCard"
                    @open-interactive="openInteractiveTemplate"
                    @remember="(type, routeId) => rememberRecentResource(type, routeId, { skipServerMark: true })"
                    @start-rename="startRename"
                    @finish-rename="finishRename"
                    @cancel-rename="renamingId = ''"
                    @toggle-selected="toggleSelected"
                    @toggle-pinned="togglePinned"
                    @open-context-menu="(ev, item) => onGridItemContextMenu(ev, item)"
                    @select-action="handleResourceAction"
                    @contextmenu="(ev, item) => onGridItemContextMenu(ev, item)"
                    @jump-folder="selectFolder"
                  />
                  <DashboardFolderFiles
                    :folder-id="activeFolder.id"
                    :query="searchQuery"
                    :override-files="activeFolderFilteredDriveFiles"
                    :filtered-out="activeFolderFilteredDriveFiles === null && ((!typePasses(contentTypes, 'file') && !typePasses(contentTypes, 'text-document')) || selectedTags.length > 0)"
                    :markdown-only="activeFolderFilteredDriveFiles === null && !typePasses(contentTypes, 'file') && typePasses(contentTypes, 'text-document')"
                    :sort-mode="sortMode"
                    :refresh-key="folderFilesRefreshKey"
                    :selectable="isLoggedIn"
                    :selected-keys="selectedKeys"
                    :selected-count="selectedKeys.length"
                    :current-folder-id="activeFolder.id"
                    :folder-path="facetGetFolderPath"
                    @count="activeFolderFileCount = $event"
                    @files="folderDriveFiles = $event"
                    @loaded-files="rawFolderDriveFiles = $event"
                    @toggle-select="toggleSelected"
                    @open-image="openDriveImage"
                    @open-markdown="openDriveMarkdown"
                    @previews="folderDrivePreviews = $event"
                    @open-context-menu="({ event, item }) => onGridDriveFileContextMenu(event, item)"
                    @contextmenu="(ev, file) => onGridDriveFileContextMenu(ev, file)"
                    @jump-folder="selectFolder"
                  />
                </div>
              </div>
          </div>
        </section>

      <section
        v-if="isLoggedIn && yandexPath !== null"
        class="dashboard-folder-content"
        data-dashboard-view="yandex"
      >
        <DashboardYandexDisk
          ref="yandexView"
          :path="yandexPath"
          :query="s2ScopeMode === 'current' ? searchQuery : ''"
          :sort-mode="sortMode"
          :external-sort-seq="sortSyncSeq"
          :view-mode="explorerViewMode"
          :hide-view-toggle="true"
          :actions-to="isMobileHeadroom ? yandexTopCenter : spaceTopActions"
          :refresh-key="yandexRefreshKey"
          :selected-keys="selectedKeys"
          :album-memberships="albumMemberships"
          :suppress-multiselect-context-menu="true"
          @navigate="openYandexPath"
          @update:view-mode="(mode) => setExplorerViewMode(mode === 'table' || mode === 'list' ? 'table' : 'grid')"
          @update:selected-keys="onWorkspaceSelectionChange"
          @toggle-select="toggleSelected"
          @items="yandexFiles = $event"
          @upload="uploadToYandex"
          @share-items="onYandexShareItems"
          @import-to-qspace="onYandexImportToQspace"
          @unified-move="onYandexUnifiedMove"
          @show-multiselect-bar="onShowMultiselectBar"
          @open-album="onOpenAlbumByIdOrName"
          @changed="onYandexDiskChanged"
          @open-add-dialog="openYandexAddDialog"
          @feedback="setFeedback"
          @open-image="openYandexImage"
          @open-markdown="openYandexMarkdown"
        />
        <div
          v-if="showScopedSearchEverywhereCta"
          class="explorer-search-everywhere-bar"
          data-search-everywhere-bar
        >
          <button
            type="button"
            class="btn-secondary"
            data-search-everywhere-btn
            @click="s2ScopeMode = 'global'"
          >
            {{ locale === 'ru' ? 'Искать везде' : 'Search everywhere' }}
          </button>
        </div>
      </section>

      <section
        v-if="isLoggedIn && spaceId !== null"
        class="dashboard-folder-content"
        data-dashboard-view="space"
      >
        <SpaceInfoBar
          ref="spaceInfoBar"
          :space-id="spaceId"
          mode="files"
          :actions-to="spaceTopActions"
          :refresh-token="spaceInfoRefreshToken"
          @share="openAlbumShareById"
          @menu="onSpaceTileContextMenu"
          @add="(event) => spaceView?.startAdd(event)"
          @show-person="(personId) => spaceView?.showPerson(personId)"
          @leave="spaceView?.leave()"
          @feedback="setFeedback"
        />
        <DashboardSpace
          ref="spaceView"
          :space-id="spaceId"
          :view-mode="explorerViewMode"
          :hierarchical="true"
          :active-folder-id="activeSpaceFolderId"
          :active-yandex-source-id="activeSpaceYandexSourceId"
          :active-yandex-subpath="activeSpaceYandexSubpath"
          :sort-mode="sortMode"
          :external-sort-seq="sortSyncSeq"
          :hide-view-toggle="true"
          :hide-header="true"
          :query="searchQuery"
          :layout="spacesLayout"
          :resource-tags="spaceResourceTags"
          :me-id="currentUser?.id || ''"
          :folder-options="folderOptions"
          :selected-keys="selectedKeys"
          @update:view-mode="setExplorerViewMode"
          @update:selected-keys="onWorkspaceSelectionChange"
          @update:sort="onExplorerTableSort"
          @navigate-space-folder="onNavigateSpaceFolder"
          @open="openSpaceResource"
          @open-path="(path) => $router.push(path)"
          @open-media="openSpaceMedia"
          @open-markdown="openSpaceMarkdown"
          @open-drive-markdown="openDriveMarkdown"
          @drop-on-folder="(targetFolderId, payload) => onDropGroupToFolder(targetFolderId, payload)"
          @toggle-select="toggleSelected"
          @items="spaceFeedItems = $event"
          @space="activeSpace = $event"
          @facets="onFeedFacets"
          @gone="leaveSpaceSection"
          @move="onSpaceMoveKeys"
          @delete="bulkDelete"
          @share-wishlist="(id) => openResourceShareModal('interactive-template', id)"
          @show-multiselect-bar="onShowMultiselectBar"
          @feedback="setFeedback"
        />
      </section>

      <section
        v-if="isLoggedIn && activeSection.kind === 'trash'"
        class="dashboard-folder-content"
        data-dashboard-view="trash"
      >
        <DashboardTrash @restored="onTrashRestored" @feedback="setFeedback" />
      </section>

      <SharedLinkFeed
        v-if="linkShare && activeSection.kind === 'link'"
        :share="linkShare"
        :query="searchQuery"
        :guest="false"
        :selected-keys="selectedKeys"
        @update:selected-keys="onWorkspaceSelectionChange"
        :actions-to="spaceTopActions"
        @facets="onFeedFacets"
        @preview="(item, list) => $emit('link-preview', item, list)"
      />

      <section
        v-if="isLoggedIn && activeSection.kind === 'spaces'"
        class="dashboard-folder-content"
        data-dashboard-view="spaces"
      >
        <DashboardSpacesOverview
          ref="spacesOverviewRef"
          :query="searchQuery"
          :selected-keys="selectedKeys"
          @update:selected-keys="onWorkspaceSelectionChange"
          @facets="onFeedFacets"
          @feedback="setFeedback"
          @open-space="(spaceId) => selectDashboardSection({ kind: 'space', spaceId })"
          @create-space="createSpace"
          @space-menu="onSpaceTileContextMenu"
          @share="openUnifiedShare"
        />
      </section>

      <section
        v-if="isLoggedIn && activeSection.kind === 'gallery'"
        class="dashboard-gallery-content"
        data-dashboard-view="gallery"
      >
        <DrivePhotos
          ref="galleryViewRef"
          :key="galleryRefreshKey"
          :active-section="(gallerySection as GallerySection)"
          :external-album-id="galleryAlbumId"
          :external-album-members-count="galleryAlbumMembersCount"
          :external-folder-id="galleryFolderId"
          :external-yandex-path="galleryYandexPath"
          :external-person-id="galleryPersonId"
          :yandex-connected="yandexConnected"
          :folders="galleryStorageFolders"
          :hide-internal-tabs="true"
          :show-sidebar-expand="showSidebarExpand"
          :use-external-move-picker="true"
          @expand-sidebar="onExpandSidebar"
          @focus-photo="onGalleryFocusPhoto"
          @clear-album="onGalleryClearAlbum"
          @clear-person="galleryPersonId = null"
          @select-person="onGallerySelectPerson"
          @select-album="onGallerySelectAlbum"
          @select-yandex-path="onGallerySelectYandexPath"
          @share-album="openAlbumShareById"
          @share-photos="onGallerySharePhotos"
          @open-trash="onGalleryOpenTrash"
          @update:counts="gallerySidebarCounts = $event"
          @show-folder-in-gallery="onGalleryShowFolder"
          @open-folder="(folderId) => selectFolder(folderId)"
          @move-items="onDrivePhotosMoveItems"
          @move-yandex-items="onDrivePhotosMoveYandexItems"
          @export-to-yandex="(ids) => openYandexExportPicker({ fileIds: ids })"
          @upload-files="onGalleryUploadFiles"
          @upload-files-to-target="onGalleryUploadFilesToTarget"
        >
          <template #filters-strip="strip">
            <ActiveFiltersStrip
              :chips="strip.chips"
              :types="strip.types"
              :tags="strip.tags"
              :scope-label="strip.scopeLabel"
              :scope-mode="strip.scopeMode"
              :can-scope-current="strip.canScopeCurrent"
              :search-active="strip.searchActive"
              :global-scope-label="strip.globalScopeLabel"
              :results-count="strip.resultsCount"
              :favorites="strip.favorites"
              @remove-chip="strip.removeChip"
              @remove-type="strip.removeType"
              @remove-tag="strip.removeTag"
              @update:scope-mode="strip.setScopeMode"
              @remove-scope="strip.removeScope"
              @remove-favorites="strip.removeFavorites"
              @reset-all="strip.resetAll"
            />
          </template>
        </DrivePhotos>
      </section>

      <DashboardShared
        :key="accessRevision"
        v-if="isLoggedIn && showSharedMountsFeed"
        :query="searchQuery"
        :selected-keys="selectedKeys"
        @update:selected-keys="onWorkspaceSelectionChange"
        @facets="onFeedFacets"
        @feedback="setFeedback"
      />

      <div
        v-if="isLoggedIn && !showSharedMountsFeed && (activeSection.kind === 'shared' || isHomeFeed)"
        :id="isHomeFeed ? 'feed-shared' : undefined"
        class="dash-section"
        :class="{ 'dashboard-feed-section': isHomeFeed }"
        :data-dashboard-view="isHomeFeed ? undefined : 'shared'"
        :data-feed-section="isHomeFeed ? 'shared' : undefined"
        data-section="shared"
      >
        <div class="dash-section-head"><h2>{{ t('sharedWithMe') }}</h2></div>
        <ExplorerTableView
          v-if="sharedTableRows.length && explorerViewMode === 'table'"
          :rows="sharedTableRows"
          :selected-keys="selectedKeys"
          :external-sort-mode="sortMode"
          :external-sort-seq="sortSyncSeq"
          @update:selected-keys="onWorkspaceSelectionChange"
          @update:sort="onExplorerTableSort"
          @open="openExplorerTableRow"
          @contextmenu="onTableRowContextMenu"
          @album-click="onOpenAlbumByIdOrName"
        />
        <div v-else class="dash-grid q-tile-grid" data-feed-grid="shared">
          <div
            v-for="folder in sharedFolderTiles"
            :key="'shared-folder-' + folder.id"
            role="button"
            tabindex="0"
            class="subfolder-card q-tile"
            :class="{ 'subfolder-card-zero-match': folder.zeroMatch, 'is-drop-target': recentFolderDropTargetId === folder.id }"
            v-bind="folderAccent(folder.id)"
            v-file-info="{ title: folder.name, rows: [[t('fileInfoModified'), folder.latest ? formatDate(folder.latest) : null]] }"
            :data-recent-folder-tile="folder.id"
            :data-select-key="'folder:' + folder.id"
            :data-selected="selectedKeys.includes('folder:' + folder.id) || undefined"
            @click="onRecentFolderTileClick($event, folder.id)"
            @dblclick.stop="onRecentFolderTileDblClick($event, folder.id)"
            @keydown.enter.self.prevent="selectedKeys.length <= 1 && selectFolder(folder.id)"
            @contextmenu.prevent.stop="onGridFolderContextMenu($event, folder)"
            @dragover="onRecentFolderDragOver($event, folder.id)"
            @dragleave="onRecentFolderDragLeave($event, folder.id)"
            @drop="onRecentFolderDrop($event, folder.id)"
          >
            <TileBody
              kind="folder"
              :name="folder.name"
              :meta="joinFacts(folder.displayCount, shortDate(folder.latest, locale))"
              :cover-urls="folderCovers.coversOf(folder.id)"
            />
            <button
              type="button"
              class="card-manage subfolder-card-menu"
              :title="t('groupActions')"
              :aria-label="t('groupActions')"
              :data-recent-folder-menu="folder.id"
              @pointerdown.stop
              @click.stop="onGridFolderContextMenu($event, folder)"
            >⋯</button>
          </div>
          <DashboardFeedResourceGrid
            :items="feedItems(sharedFiltered, 'shared')"
            scope="shared"
            :is-logged-in="isLoggedIn"
            :is-busy="isBusy"
            :selected-keys="selectedKeys"
            :selected-count="selectedKeys.length"
            :open-menu-canvas-id="openMenuCanvasId"
            :card-menu-style="cardMenuStyle"
            :selection-key="selectionKey"
            :is-selected="isSelected"
            :card-folder-path="cardFolderPath"
            :format-date="formatDate"
            :resource-actions="resourceActions"
            @open-canvas="openCanvas"
            @open-html="openHtmlDocument"
            @open-text="openTextDocument"
            @toggle-selected="toggleSelected"
            @open-context-menu="({ event, item }) => onGridItemContextMenu(event, item)"
            @select-action="handleResourceAction"
            @contextmenu="(ev, item) => onGridItemContextMenu(ev, item)"
          />
          <button v-if="!sharedFiltered.length && !sharedFolderTiles.length && !hasActiveFilter" type="button" class="dashboard-add-tile" data-feed-add="shared" data-feed-empty="shared" @click.stop="openAddFromTile('shared')">
            <span class="dashboard-add-tile-label"><Plus :size="18" aria-hidden="true" />{{ t('add') }}</span>
          </button>
        </div>
        <div v-if="!sharedFiltered.length && !sharedFolderTiles.length && hasActiveFilter" class="dash-empty" data-feed-empty="shared">
          {{ t('noFilterMatches') }}
          <button v-if="hasActiveFilter" type="button" class="dash-empty-reset" data-reset-filters @click.stop="resetFilters">{{ t('resetFilters') }}</button>
        </div>
        <button
          v-if="isHomeFeed && sharedFiltered.length > feedLimit('shared')"
          type="button"
          class="dashboard-recent-show-all"
          :data-feed-show-all="'shared'"
          :aria-expanded="isFeedSectionExpanded('shared')"
          @click="toggleFeedSectionExpanded('shared')"
        >
          <span>{{ isFeedSectionExpanded('shared') ? t('showLess') : `${t('showAll')} ${sharedFiltered.length}` }}</span>
          <ChevronDown v-if="!isFeedSectionExpanded('shared')" :size="15" aria-hidden="true" />
          <ChevronUp v-else :size="15" aria-hidden="true" />
        </button>
      </div>

      <section
        v-if="isLoggedIn && (activeSection.kind === 'interactive' || isHomeFeed)"
        :id="isHomeFeed ? 'feed-interactive' : undefined"
        class="dash-section"
        :class="{ 'dashboard-feed-section': isHomeFeed }"
        :data-dashboard-view="isHomeFeed ? undefined : 'interactive'"
        :data-feed-section="isHomeFeed ? 'interactive' : undefined"
        data-section="interactive-templates"
      >
        <div class="dash-section-head"><h2>{{ t('interactiveTemplate') }}</h2></div>
        <ExplorerTableView
          v-if="visibleInteractiveTemplateItems.length && explorerViewMode === 'table'"
          :rows="interactiveTableRows"
          :selected-keys="selectedKeys"
          :external-sort-mode="sortMode"
          :external-sort-seq="sortSyncSeq"
          @update:selected-keys="onWorkspaceSelectionChange"
          @update:sort="onExplorerTableSort"
          @open="openExplorerTableRow"
          @contextmenu="onTableRowContextMenu"
          @album-click="onOpenAlbumByIdOrName"
        />
        <div v-else class="dash-grid q-tile-grid" data-feed-grid="interactive">
          <DashboardInteractiveFeedGrid
            :items="feedItems(visibleInteractiveTemplateItems, 'interactive')"
            :is-logged-in="isLoggedIn"
            :is-busy="isBusy"
            :selected-keys="selectedKeys"
            :selected-count="selectedKeys.length"
            :open-menu-canvas-id="openMenuCanvasId"
            :card-menu-style="cardMenuStyle"
            :selection-key="selectionKey"
            :is-selected="isSelected"
            :card-folder-path="cardFolderPath"
            :format-date="formatDate"
            :interactive-template-type-label="interactiveTemplateTypeLabel"
            :resource-actions="resourceActions"
            @open="openInteractiveTemplate"
            @toggle-selected="toggleSelected"
            @open-context-menu="(ev, item) => onGridItemContextMenu(ev, item)"
            @select-action="handleResourceAction"
            @contextmenu="(ev, item) => onGridItemContextMenu(ev, item)"
          />
          <button v-if="!visibleInteractiveTemplateItems.length && !hasActiveFilter" type="button" class="dashboard-add-tile" data-feed-add="interactive" data-feed-empty="interactive" @click.stop="openAddFromTile('interactive')">
            <span class="dashboard-add-tile-label"><Plus :size="18" aria-hidden="true" />{{ t('add') }}</span>
          </button>
        </div>
        <div v-if="!visibleInteractiveTemplateItems.length && hasActiveFilter" class="dash-empty" data-feed-empty="interactive">
          {{ t('noFilterMatches') }}
          <button v-if="hasActiveFilter" type="button" class="dash-empty-reset" data-reset-filters @click.stop="resetFilters">{{ t('resetFilters') }}</button>
        </div>
        <button
          v-if="isHomeFeed && visibleInteractiveTemplateItems.length > feedLimit('interactive')"
          type="button"
          class="dashboard-recent-show-all"
          :data-feed-show-all="'interactive'"
          :aria-expanded="isFeedSectionExpanded('interactive')"
          @click="toggleFeedSectionExpanded('interactive')"
        >
          <span>{{ isFeedSectionExpanded('interactive') ? t('showLess') : `${t('showAll')} ${visibleInteractiveTemplateItems.length}` }}</span>
          <ChevronDown v-if="!isFeedSectionExpanded('interactive')" :size="15" aria-hidden="true" />
          <ChevronUp v-else :size="15" aria-hidden="true" />
        </button>
      </section>

      <div
        v-if="showPublicSection && (activeSection.kind === 'public' || (isHomeFeed && !publicPageEnabled))"
        :id="isHomeFeed ? 'feed-public' : undefined"
        class="dash-section"
        :class="{ 'dashboard-feed-section': isHomeFeed }"
        :data-dashboard-view="isHomeFeed ? undefined : 'public'"
        :data-feed-section="isHomeFeed ? 'public' : undefined"
        data-section="public"
      >
        <!-- Heading row like Recents': title, Mine/Others, and the phone sort
             control (it used to sit in the toolbar, a row above the title). -->
        <div class="dash-section-head dashboard-public-head">
          <h2>{{ t('public') }}</h2>
          <div class="dashboard-public-head-controls">
            <div v-if="isLoggedIn" ref="publicOwnerFilterEl" class="dashboard-public-owner-filter dashboard-segmented" role="group" :aria-label="t('publicOwnerFilter')">
              <button
                v-for="option in PUBLIC_OWNER_FILTERS"
                :key="option"
                type="button"
                :class="{ active: publicOwnerFilter === option }"
                :aria-pressed="publicOwnerFilter === option"
                :data-public-owner-filter="option"
                @click.stop="publicOwnerFilter = option"
              >{{ t(PUBLIC_OWNER_FILTER_LABELS[option]) }}</button>
            </div>
          </div>
        </div>
        <ExplorerTableView
          v-if="publicFiltered.length && explorerViewMode === 'table'"
          :rows="publicTableRows"
          :selected-keys="selectedKeys"
          :external-sort-mode="sortMode"
          :external-sort-seq="sortSyncSeq"
          @update:selected-keys="onWorkspaceSelectionChange"
          @update:sort="onExplorerTableSort"
          @open="openExplorerTableRow"
          @contextmenu="onTableRowContextMenu"
          @album-click="onOpenAlbumByIdOrName"
        />
        <div v-else class="dash-grid q-tile-grid" data-feed-grid="public">
          <DashboardFeedResourceGrid
            :items="feedItems(publicFiltered, 'public')"
            scope="public"
            :is-logged-in="isLoggedIn"
            :is-busy="isBusy"
            :selected-keys="selectedKeys"
            :selected-count="selectedKeys.length"
            :open-menu-canvas-id="openMenuCanvasId"
            :card-menu-style="cardMenuStyle"
            :selection-key="selectionKey"
            :is-selected="isSelected"
            :card-folder-path="cardFolderPath"
            :format-date="formatDate"
            :resource-actions="resourceActions"
            @open-canvas="openCanvas"
            @open-html="openHtmlDocument"
            @open-text="openTextDocument"
            @toggle-selected="toggleSelected"
            @open-context-menu="({ event, item }) => onGridItemContextMenu(event, item)"
            @select-action="handleResourceAction"
            @contextmenu="(ev, item) => onGridItemContextMenu(ev, item)"
          />
          <button v-if="isLoggedIn && !publicFiltered.length && !hasActiveFilter" type="button" class="dashboard-add-tile" data-feed-add="public" data-public-empty data-feed-empty="public" @click.stop="openAddFromTile('public')">
            <span class="dashboard-add-tile-label"><Plus :size="18" aria-hidden="true" />{{ t('add') }}</span>
          </button>
        </div>
        <div v-if="!publicFiltered.length && (hasActiveFilter || !isLoggedIn)" class="dash-empty" data-public-empty data-feed-empty="public">
          {{ hasActiveFilter ? t('noFilterMatches') : publicAnyOwner.length ? t('noPublicMatches') : t('noPublicResources') }}
          <button v-if="hasActiveFilter" type="button" class="dash-empty-reset" data-reset-filters @click.stop="resetFilters">{{ t('resetFilters') }}</button>
        </div>
        <button
          v-if="isHomeFeed && publicFiltered.length > feedLimit('public')"
          type="button"
          class="dashboard-recent-show-all"
          :data-feed-show-all="'public'"
          :aria-expanded="isFeedSectionExpanded('public')"
          @click="toggleFeedSectionExpanded('public')"
        >
          <span>{{ isFeedSectionExpanded('public') ? t('showLess') : `${t('showAll')} ${publicFiltered.length}` }}</span>
          <ChevronDown v-if="!isFeedSectionExpanded('public')" :size="15" aria-hidden="true" />
          <ChevronUp v-else :size="15" aria-hidden="true" />
        </button>
      </div>

    </template>
    </div>
    </main>
      <FloatingMultiselectBar
        v-if="isLoggedIn && activeSection.kind !== 'gallery'"
        :access-item="selectedAccessItem"
        :open="selectionDockOpen"
        :count="selectedKeys.length"
        :detail="selectedSize > 0 ? formatFileSize(selectedSize) : ''"
        :min-count="showMobileSelectionBar ? 1 : 2"
        :compact="showMobileSelectionBar"
        :contained="true"
        :android-tabbar-offset="hasMobileTabbar"
        :pulse-token="multiselectPulseToken"
        compact-attr="dashboard"
        :busy="isBusy"
        :download-busy="Boolean(downloadStatus)"
        :can-select-all="showMobileSelectionBar"
        :all-on-screen-selected="allOnScreenSelected"
        :can-move="showMobileSelectionBar ? selectionBarCanMove : multiselectCanMove"
        :can-album="showMobileSelectionBar ? selectionBarCanAddToAlbum : multiselectCanAlbum"
        :can-remove-from-album="multiselectCanRemoveFromAlbum"
        :can-share="showMobileSelectionBar ? true : multiselectCanShare"
        :can-favorite="multiselectCanFavorite"
        :is-favorite="multiselectAllFavorite"
        :can-download="showMobileSelectionBar ? true : multiselectCanDownload"
        :can-delete="showMobileSelectionBar ? bulkDeleteCount > 0 : multiselectCanDelete"
        :albums="multiselectAlbums"
        @select-all="selectAllOnScreen"
        @move="showMobileSelectionBar ? openBulkMoveModal() : onMultiselectMove()"
        @add-to-album="onMultiselectAddToAlbum"
        @remove-from-album="onMultiselectRemoveFromAlbum"
        @share="showMobileSelectionBar ? onSelectionBarShare() : onMultiselectShare()"
        @toggle-favorite="onMultiselectToggleFavorite"
        @download="showMobileSelectionBar ? bulkDownload() : onMultiselectDownload()"
        @delete="showMobileSelectionBar ? bulkDelete() : onMultiselectDelete()"
        @clear="clearSelection"
        @close="onCloseMultiselectBar"
      />
      <button
        v-if="isLoggedIn && showFolderFab && !showMobileSelectionBar && !(activeSection.kind === 'yandex' && !yandexConnected)"
        type="button"
        class="dashboard-fab fab-create"
        :class="{ 'is-tucked': selectionDockOpen }"
        data-explorer-fab
        data-winter-snowdrift="round"
        :aria-label="t('add')"
        :title="t('add')"
        @click.stop="onExplorerFabClick"
      ><Plus :size="24" aria-hidden="true" /></button>
      <input
        ref="galleryFabUploadInput"
        type="file"
        accept="image/*,video/*"
        multiple
        style="display: none"
        data-gallery-fab-upload-input
        @change="onGalleryFabUploadInputChange"
      />
      <ExplorerMobileTabBar
        v-if="hasMobileTabbar"
        :active-activity="mobileTabActivity"
        @select-activity="onSelectActivity"
      />
      </div>
    </div>

    <DashboardModalLayer :context="modalContext" />

    <DashboardAddDialog
      v-if="addDialog.open"
      :folders="newItemFolderOptions"
      :initial-folder-id="addDialog.folderId"
      :target-folder-name="addDialogTargetFolderName"
      :initial-import="addDialog.importKind"
      :disabled-items="disabledCreateItems"
      :busy="isBusy"
      @close="closeAddDialog"
      @create="onAddCreate"
      @create-template="onAddCreateTemplate"
      @import-character="onAddImportCharacter"
      @create-folder="onAddCreateFolder"
      @create-album="onAddCreateAlbum"
      @import="onAddImport"
    />

    <WishlistShareModal
      v-if="wishlistShare"
      :template-id="wishlistShare.id"
      :title="wishlistShare.title"
      :role="wishlistShare.role"
      backdrop-class="dashboard-modal-backdrop"
      @close="wishlistShare = null"
    />

    <UnifiedSharePanel
      v-if="unifiedShare"
      :open="Boolean(unifiedShare)"
      :target-type="unifiedShare.targetType"
      :show-access="unifiedShare.showAccess"
      :target-id="unifiedShare.targetId"
      :path="unifiedShare.path"
      :is-dir="unifiedShare.isDir"
      :title="unifiedShare.title"
      :auto-sync-badge="unifiedShare.autoSyncBadge"
      :start-with="unifiedShare.startWith"
      @changed="onUnifiedShareChanged"
      @saved-as-album="onUnifiedShareSavedAsAlbum"
      @feedback="setFeedback"
      @close="onCloseUnifiedShare"
    />

    <ExplorerContextMenu
      :open="explorerCtxMenu.open"
      :x="explorerCtxMenu.x"
      :y="explorerCtxMenu.y"
      :items="explorerCtxMenu.items"
      :empty-area="explorerCtxMenu.emptyArea"
      :show-empty-create-folder="explorerCtxMenu.canCreate"
      :show-empty-add="explorerCtxMenu.canCreate"
      :can-create="explorerCtxMenu.canCreate"
      :create-options="explorerCtxMenu.createOptions"
      :can-share="explorerCtxMenu.canShare"
      :can-open="!explorerCtxMenu.ofOpenSpace"
      :can-open-new-tab="!explorerCtxMenu.ofOpenSpace"
      :dropdown="Boolean(explorerCtxMenu.topMore)"
      :view-groups="explorerCtxMenu.topMore ? topViewGroups : []"
      @pick-view="onPickTopView"
      :can-copy-link="Boolean(explorerCtxMenu.ofOpenSpace) && !explorerCtxMenu.topMore"
      :can-favorite="explorerCtxMenu.canFavorite"
      :can-import-to-qspace="ctxCanImportToQspace"
      :can-move="explorerCtxMenu.canMove"
      :can-export-to-yandex="ctxCanExportToYandex"
      :can-album="contextMenuCanAlbum"
      :can-delete="explorerCtxMenu.canDelete"
      :can-rename="explorerCtxMenu.canRename"
      :can-download="explorerCtxMenu.canDownload"
      :can-properties="explorerCtxMenu.canProperties"
      :delete-label="explorerCtxMenu.deleteLabel"
      :is-favorite="explorerCtxMenu.isFavorite"
      :albums="contextMenuAlbums"
      @close="closeExplorerCtxMenu"
      @open="onCtxMenuOpen"
      @open-new-tab="onCtxMenuOpenNewTab"
      @create-item="onCtxMenuCreateItem"
      @share="onCtxMenuShare"
      @copy-link="spaceInfoBar?.copyLink()"
      @add-to-album="onCtxMenuAddToAlbum"
      @toggle-favorite="onCtxMenuToggleFavorite"
      @import-to-qspace="onCtxImportYandexToQspace"
      @move="onCtxMenuMoveUnified"
      @move-unified="onCtxMenuMoveUnified"
      @export-to-yandex="onCtxExportToYandex"
      @rename="onCtxMenuRename"
      @download="onCtxMenuDownload"
      @properties="onCtxMenuProperties"
      @delete="onCtxMenuDelete"
      @create-folder="onCtxMenuEmptyCreateFolder"
      @add="onCtxMenuEmptyAdd"
      @refresh="onCtxMenuEmptyRefresh"
    />

    <DriveFileProperties
      v-if="propertiesFile"
      :file-id="propertiesFile.id"
      :file-name="propertiesFile.name"
      :object-kind="propertiesFile.objectKind"
      :drive-path="resolveDriveFilePath(propertiesFile.id, propertiesFile.name)"
      @close="propertiesFile = null"
    />

    <ExplorerDragBadge />

    <PhotoViewer
      v-if="mediaViewer && mediaViewerCurrent"
      :item="mediaViewerCurrent"
      :items="mediaViewer.items"
      :index="mediaViewer.start"
      :total="mediaViewer.items.length"
      :has-prev="mediaViewer.start > 0"
      :has-next="mediaViewer.start < mediaViewer.items.length - 1"
      :can-favorite="mediaViewerCanFavorite"
      :can-share="mediaViewerCanShare"
      :can-album="mediaViewerCanFavorite"
      :can-delete="mediaViewerCanDelete"
      :can-info="mediaViewerCanInfo"
      @close="mediaViewer = null"
      @prev="onMediaViewerPrev"
      @next="onMediaViewerNext"
      @jump="onMediaViewerJump"
      @toggle-favorite="onMediaViewerToggleFavorite"
      @share="onMediaViewerShare"
      @delete="onMediaViewerDelete"
      @albums-changed="onMediaViewerPanelChanged"
      @panel-changed="onMediaViewerPanelChanged"
      @select-tag="onMediaViewerSelectTag"
      @transfer-to-qspace="onMediaViewerTransferToQspace"
    />

    <GalleryUploadFolderPicker
      v-if="galleryUploadPickerOpen"
      :folders="galleryStorageFolders"
      :yandex-connected="yandexConnected"
      :initial-folder-id="galleryFolderId"
      :initial-yandex-path="galleryYandexPath"
      @confirm="onGalleryUploadFolderConfirmed"
      @close="galleryUploadPickerOpen = false"
    />

    <UnifiedMovePickerModal
      :open="Boolean(unifiedMoveModal)"
      :title="unifiedMoveModal?.title || ''"
      :source-origin="unifiedMoveModal?.sourceOrigin || 'qspace'"
      :folders="unifiedMoveFolderNodes"
      :yandex-connected="yandexConnected"
      :disabled-folder-ids="unifiedMoveDisabledFolderIds"
      :disabled-yandex-paths="unifiedMoveDisabledYandexPaths"
      :initial-qspace-folder-id="unifiedMoveModal?.initialQspaceFolderId"
      :initial-yandex-path="unifiedMoveModal?.initialYandexPath"
      :busy="Boolean(unifiedMoveModal?.busy || isBusy)"
      @select-qspace="confirmUnifiedMoveToQspace"
      @select-yandex="confirmUnifiedMoveToYandex"
      @close="closeUnifiedMoveModal"
    />

    <input
      ref="yandexCtxFileInput"
      type="file"
      multiple
      hidden
      data-yandex-ctx-file-input
      @change="onYandexCtxFilesPicked"
    />

    <InteractiveTemplatePicker
      v-if="templatePickerOpen"
      :busy="isBusy"
      @close="closeInteractiveTemplatePicker"
      @create="createInteractiveTemplate"
      @import="importCharacter"
    />

  </div>
</template>

<script lang="ts">
import { shortcutKey, layoutShortcutsEnabled } from '../utils/shortcutKey';
import { ChevronDown, ChevronUp, Crown, File as FileIcon, Folder, FolderTree, LayoutGrid, List, MoreHorizontal, Plus, Rows3, SlidersHorizontal, UsersRound } from '@lucide/vue';
import { defineComponent, markRaw, ref, shallowRef, reactive, onBeforeUnmount, onMounted, computed, nextTick, watch, type PropType, type Ref } from 'vue';
import { alertDialog, confirmDelete, confirmDialog, promptDialog } from '../composables/appDialog';
import { currentUploadConflictDialog, resolveUploadConflicts } from '../composables/uploadConflictDialog';
import { selectAll, selectRange, selectionKey, toggleSelection } from '../dashboard/selection';
import { buildZip, canvasFileContent, safeFileName, saveBlob, splitFileName, uniqueFileName, type ArchiveFile } from '../dashboard/archive';
import { ownedFolderSnapshot, DEFAULT_TAG_COLOR, genTagId, normalizeCanvas, normalizeHtmlDocument, normalizeInteractiveTemplate, normalizeResourceFolder, normalizeTextDocument } from '../dashboard/resource-normalizers';
import { hubRefusalMessage } from '../api/hub-errors';
import { spaceAddPartialText, spaceAddReason, spaceCreatedEmptyText } from '../composables/spaceAdd';
import { downloadDriveFile, driveApi, formatFileSize, resolveDownloadUrl, withInlineParam, type DriveItem } from '../api/drive';
import { useSidebarDriveFiles } from '../composables/useSidebarDriveFiles';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { markResourceOpened } from '../composables/useRecentResource';
import * as vueRouter from 'vue-router';
import { useRouter } from 'vue-router';
import { accessRequests, canvas, getCurrentUser, htmlDocuments, interactiveTemplates, isAdmin, isAuthenticated, MAX_DESCRIPTION_LENGTH, recentResources as recentResourcesApi, refreshCurrentUserRole, resolveDrivePath, resourceFolders, tags, textDocuments, type ApiError, type InteractiveTemplate, type ResourceFolderSummary, type ResourceTag, type TextDocumentExternalSource } from '../api/client';
import { prepareDeleteFeedback } from '../composables/deleteFeedback';
import { isPublicSectionEnabled, SHOW_PUBLIC_SECTION } from '../navigation/publicSectionFlag';
import {
  buildCloudPath,
  buildExplorerPath,
  buildMediaPath,
  buildFilesMarkdownPath,
  buildFolderPathSegments,
  buildResourcePath,
  normalizePathname,
  parseExplorerPath,
  rememberHierarchicalDoc,
  resolveAlbumIdFromKey,
  resolveFolderIdFromSegments,
  resolveSourceFromSegments,
} from '../navigation/resourceUrls';
import {
  explorerActions,
  getCreateOptionsForProvider,
  getDisabledCreateReasonsForProvider,
} from '../storage/explorerActions';
import type { StorageProviderId } from '../storage/types';

export { SHOW_PUBLIC_SECTION };
import { provideFileFrequency } from '../composables/useFileFrequency';
import { useFolderFrequency } from '../composables/useFolderFrequency';
import { useI18n } from '../composables/useI18n';
import { COARSE_POINTER, LAYOUT, matchesMedia, useMediaQuery } from '../composables/layoutMedia';
import { registerBackHandler, useBackHandler } from '../composables/useBackHandler';
import { isTouchInteraction, useTouchDevice } from '../composables/useTouchDevice';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import DashboardSidebar, { type ExplorerSidebarMode, type TreeContextMenuPayload } from '../components/dashboard/DashboardSidebar.vue';
import ExplorerHeadroomBar, { type HeadroomViewToggleMode } from '../components/dashboard/ExplorerHeadroomBar.vue';
import ExplorerTableView, { type ExplorerSortCol, type ExplorerSortDir, type ExplorerTableRow } from '../components/dashboard/ExplorerTableView.vue';
import ExplorerContextMenu, {
  type ExplorerContextMenuCreateOption,
  type ExplorerContextMenuItem,
} from '../components/dashboard/ExplorerContextMenu.vue';
import ActiveFiltersStrip, { stripTagHash } from '../components/dashboard/ActiveFiltersStrip.vue';
import FloatingMultiselectBar from '../components/dashboard/FloatingMultiselectBar.vue';
import UnifiedMovePickerModal, {
  type UnifiedMoveFolderNode,
  type UnifiedMoveSourceOrigin,
} from '../components/dashboard/UnifiedMovePickerModal.vue';
import ExplorerDragBadge from '../components/dashboard/ExplorerDragBadge.vue';
import ExplorerMobileTabBar, { type ExplorerMobileTabId } from '../components/dashboard/ExplorerMobileTabBar.vue';
import type {
  InlineSearchAlbum,
  InlineSearchFolder,
  InlineSearchItem,
  InlineSearchScopeMode,
  InlineSearchTypeFilter,
  InlineSearchTypeOption,
} from '../components/dashboard/ExplorerInlineSearch.vue';
import type { FeedFacetsBinding } from '../components/dashboard/feedFacets';
import { savedItemPath } from '../composables/feedItemActions';
import SharedLinkFeed from '../components/dashboard/SharedLinkFeed.vue';
import type { PublicShareUnlockedResponse } from '../api/shares';
import DashboardSpacesOverview from '../components/dashboard/DashboardSpacesOverview.vue';
import DashboardShared from '../components/dashboard/DashboardShared.vue';
import SpaceInfoBar from '../components/dashboard/SpaceInfoBar.vue';
import { useAppBack } from '../navigation/appBack';
import FeedLayoutToggle from '../components/dashboard/FeedLayoutToggle.vue';
import SpacePlusIcon from '../components/SpacePlusIcon.vue';
import { useSpacesMineOnly } from '../composables/useSpacesMineOnly';
import TileBody from '../components/dashboard/TileBody.vue';
import FileTypeIcon from '../components/dashboard/FileTypeIcon.vue';
import FormatPreview from '../components/dashboard/FormatPreview.vue';
import ResourceThumb from '../components/dashboard/ResourceThumb.vue';
import { useCardPreviews } from '../composables/useCardPreviews';
import { useFolderCovers } from '../composables/useFolderCovers';
import { flipTiles } from '../composables/flipTiles';
import { morphView } from '../composables/useViewMorph';
import { joinFacts, objectsCount, shortDate } from '../dashboard/tile-meta';
import { isSharedMountsEnabled } from '../sharing/sharedMountsFlag';
import type { ShareStateDto, ShareTargetType } from '../api/shares';
import { accessTarget } from '../sharing/accessContext';
import WishlistShareModal from '../components/wishlist/WishlistShareModal.vue';
// Register the sheet in the same tick as menu dismissal so mobile Back stays on this overlay.
import DriveFileProperties from '../components/DriveFileProperties.vue';
import DashboardSortMenu from '../components/dashboard/DashboardSortMenu.vue';
import DrivePhotos, { type GalleryFocusTransfer, type GalleryMoveRequest, type GalleryUploadDropTarget } from '../components/photos/DrivePhotos.vue';
import GalleryUploadFolderPicker, { type GalleryUploadDestination } from '../components/photos/GalleryUploadFolderPicker.vue';
import GallerySidebar, { type GallerySection, type GallerySidebarCounts, type GalleryStorageFolder } from '../components/photos/GallerySidebar.vue';
import TabsButton from '../components/tabs/TabsButton.vue';
import { tabsEnabled } from '../tabs/flag';
import { showTab, tabKeyFor, updateTab } from '../tabs/registry';
import { photosApi, type FeedItem as PhotoFeedItem } from '../api/photos';
import { isFacesEnabled } from '../photos/facesFlag';
import {
  createHeadroomScrollHandler,
  DESKTOP_TILE_COLS_DEFAULT,
  useExplorerLayoutPrefs,
} from '../composables/useExplorerLayoutPrefs';
import { GROUP_DND_MIME, useExplorerGroupDnd, type GroupDragEntry, type GroupDragPayload } from '../composables/useExplorerGroupDnd';
import { buildFolderExplorerTableRows, resourceTypeLabel } from '../composables/useExplorerWorkspaceHelpers';
import { forgetResourceTab } from '../tabs/forget';
import DashboardViewToggle from '../components/dashboard/DashboardViewToggle.vue';
import DashboardResourceCard from '../components/dashboard/DashboardResourceCard.vue';
import ResourceIcon from '../components/ResourceIcon.vue';
import UnifiedSharePanel, { type UnifiedShareCloseSummary } from '../components/UnifiedSharePanel.vue';
import DashboardToolbarControls from '../components/dashboard/DashboardToolbarControls.vue';
import DashboardStatusOverlays from '../components/dashboard/DashboardStatusOverlays.vue';
import TeamBanners from '../components/dashboard/TeamBanners.vue';
import DashboardRecentResources from '../components/dashboard/DashboardRecentResources.vue';
import DashboardActiveSubfolders from '../components/dashboard/DashboardActiveSubfolders.vue';
import DashboardFolderResourceGrid from '../components/dashboard/DashboardFolderResourceGrid.vue';
import DashboardFeedResourceGrid from '../components/dashboard/DashboardFeedResourceGrid.vue';
import DashboardInteractiveFeedGrid from '../components/dashboard/DashboardInteractiveFeedGrid.vue';
import DashboardModalLayer from '../components/dashboard/DashboardModalLayer.vue';
import DashboardPublicHeader from '../components/dashboard/DashboardPublicHeader.vue';
import DashboardAuthHeader from '../components/dashboard/DashboardAuthHeader.vue';
import DashboardAccessRequests from '../components/dashboard/DashboardAccessRequests.vue';
import type { DashboardResourceAction, DashboardResourceActionItem } from '../components/dashboard/resource-card.types';
import { vHint } from '../directives/hint';
import { vFileInfo } from '../directives/fileInfo';
import DashboardFolderFiles from '../components/dashboard/DashboardFolderFiles.vue';
import { singleType, typePasses, type DashboardContentType } from '../dashboard/content-filter';
import { matchesCanvas as matchesCanvasResource, matchesFolderItem as matchesFolderResource, matchesPublicItem as matchesPublicResource, matchesSelectedTags, sortResources } from '../dashboard/resource-filters';
import { matchesSearchQuery, type SearchFacetTypeId } from '../dashboard/search-facets';
import { useExplorerFacetSearch } from '../composables/useExplorerFacetSearch';
import { useFolderFileCounts } from '../composables/useFolderFileCounts';
import { TAG_COLORS } from '../dashboard/tag-colors';
import { FEED_FALLBACK_COLUMNS, FEED_PHONE_QUERY, feedColumnCount, feedSectionLimit, type FeedRowSection } from '../dashboard/feed-rows';
import InteractiveTemplatePicker from '../components/dashboard/InteractiveTemplatePicker.vue';
import { useWinterTheme } from '../composables/useWinterTheme';
import { useFrostShake } from '../composables/useFrostShake';
import WinterSnowfall from '../components/dashboard/WinterSnowfall.vue';
import '../components/dashboard/winter-fab.css';
import DashboardAddDialog, { type AddCreateKind } from '../components/dashboard/DashboardAddDialog.vue';
import DashboardUploadPanel, { type DashboardUpload } from '../components/dashboard/DashboardUploadPanel.vue';
import DashboardUploadBadge from '../components/dashboard/DashboardUploadBadge.vue';
import DriveUploadOverlay from '../components/DriveUploadOverlay.vue';
import { useUploadSummary } from '../dashboard/upload-summary';
import { plansApi } from '../api/plans';
import { uploadClientPreviewForItems } from '../api/clientMediaUpload';
import {
  aliasUploadedFilePreview,
  getLocalPreview,
  registerUploadedFilePreview,
} from '../composables/useLocalImagePreviewCache';
import DashboardYandexDisk from '../components/dashboard/DashboardYandexDisk.vue';
import PhotoViewer, { type ViewerMediaItem } from '../components/photos/PhotoViewer.vue';
import { encodeFileSourceKey, registerMarkdownFileSource, type MarkdownViewerItem } from '../composables/useMarkdownFileSource';
import { downloadMarkdownBlob, fetchMarkdownTextFromUrl, isFileBytesUnavailableError } from '../documents/markdown-viewer';
import { importMarkdownContent } from '../documents/import-markdown';
import { useToast } from '../composables/useToast';
import DashboardSpace, { type SpaceMediaViewerItem } from '../components/dashboard/DashboardSpace.vue';
import DashboardTrash from '../components/dashboard/DashboardTrash.vue';
import { createUploadWakeLock, isHubDropBusy, runUploadQueue, type UploadJob } from '../dashboard/upload-queue';
import { nativeUploadAvailable } from '../api/native-upload';
import { adminApi, type PublicResourceType } from '../api/admin';
import { spacesApi, type SpaceDetails, type SpaceFeedItem, type SpaceMembershipsResponse } from '../api/spaces';
import { spaceSourcesOf } from '../dashboard/space-sources';
import {
  partitionDeletableSpaceItems,
  partitionMovableSpaceItems,
  toFolderResourceType,
} from '../dashboard/space-selection';
import { resetSpaces, useSpaces } from '../composables/useSpaces';
import { onAccessChanged, onIncomingMutated } from '../notifications/useNotifications';
import {
  downloadYandexLink,
  fetchYandexContent,
  isYandexMediaItem,
  isYandexReconnectError,
  isYandexVideoItem,
  joinYandexPath,
  settleYandexOutcome,
  uploadYandexFile,
  yandexDisk,
  yandexParentPath,
  yandexPreviewUrl,
  type YandexItem,
} from '../api/yandexDisk';
import { useYandexDisk } from '../composables/useYandexDisk';
import { invalidateYandexFolderCache } from '../composables/useYandexMediaCache';
import { invalidateYandexMediaLibrary } from '../composables/useYandexMediaLibrary';
import { importTitle, type ImportKind } from '../dashboard/import-files';
import type { CharacterImport } from '../dnd/importLongStoryShort';
import {
  SIDEBAR_FOLDER_CHILD_LIMIT,
  buildSidebarNavItems,
  writeSidebarWidthState,
  type DashboardFileNavItem,
  type DashboardFolderNavItem,
  type DashboardSidebarNavItem,
  type DashboardSection,
  type SidebarWidthState,
} from '../dashboard/navigation';
import { animateHeight, heightOfFirstChildren } from '../dashboard/motion';
import { useSegmentThumb } from '../composables/useSegmentThumb';
import { writeRecentViewMode, type RecentViewMode } from '../dashboard/recent-view';
import { descendantFolderIds, folderIdByResourceKey, folderPaths, isFolderWritable } from '../dashboard/folder-paths';
import { childFolderCounts, folderLatestChange } from '../dashboard/folder-stats';
import { displayFileName, editableFileName, isMarkdownFile, isPictureFile, isVideoFile, resolveRenamedFileName } from '../dashboard/thumb-kinds';
import { formatRelativeDate } from '../dashboard/relative-date';
import { computeVisibleTagFitCount } from '../dashboard/tag-fit';
import { useDashboardFeedScrollSpy, type FeedSection } from '../composables/useDashboardFeedScrollSpy';
import { useDashboardFramePinning } from '../composables/useDashboardFramePinning';
import { useDashboardMobileSidebar } from '../composables/useDashboardMobileSidebar';
import { useDashboardSectionTransition } from '../composables/useDashboardSectionTransition';
import { useDashboardResourceDrag } from '../composables/useDashboardResourceDrag';
import { useDashboardFolderDrag } from '../composables/useDashboardFolderDrag';
import { useDashboardMarquee } from '../composables/useDashboardMarquee';
import { emitQSpaceHaptic, usePinchGridZoom } from '../composables/usePinchGridZoom';
import { useTouchDragSelect } from '../composables/useTouchDragSelect';
import { useDrawerSwipePhysics } from '../composables/useDrawerSwipePhysics';
import { useDashboardBulkDownload } from '../composables/useDashboardBulkDownload';
import { useDashboardBulkDelete } from '../composables/useDashboardBulkDelete';
import { useDashboardActionRunner } from '../composables/useDashboardActionRunner';
import { useDriveDropzone } from '../composables/useDriveDropzone';
import { useActivityJournal } from '../composables/useActivityJournal';
import {
  clearDashboardReturnOrigin,
  consumeDashboardReturnOrigin,
  isResourceEditorRoute,
  saveDashboardReturnOrigin,
} from '../composables/useDashboardReturnOrigin';

type CanvasTag = { id: string; name: string; color: string };
type CanvasRecord = {
  type: 'canvas';
  id: string;
  slug?: string | null;
  title: string;
  updatedAt: string;
  role?: string;
  isOwn?: boolean;
  folder: string;
  folderId?: string | null;
  description?: string | null;
  pinned?: boolean;
  tags: CanvasTag[];
  allowPublicEdit?: boolean;
  ownerName?: string;
  ownerEmail?: string;
  ownerId?: string;
};
type HtmlDocumentRecord = {
  type: 'html-document';
  id: string;
  ownerId?: string;
  role?: string;
  visibility?: 'private' | 'authenticated' | 'public';
  slug?: string | null;
  title: string;
  updatedAt: string;
  folderId?: string | null;
  description?: string | null;
  pinned?: boolean;
  tags: CanvasTag[];
};
type TextDocumentRecord = {
  type: 'text-document';
  id: string;
  ownerId?: string;
  role?: string;
  visibility?: 'private' | 'authenticated' | 'public';
  slug?: string | null;
  title: string;
  updatedAt: string;
  folderId?: string | null;
  description?: string | null;
  pinned?: boolean;
  tags: CanvasTag[];
  externalSource?: TextDocumentExternalSource;
};
type InteractiveTemplateRecord = InteractiveTemplate & {
  type: 'interactive-template';
  ownerId?: string;
  folderId?: string | null;
  tags: CanvasTag[];
  pinned?: false;
  description?: null;
};
type FolderItem = CanvasRecord | HtmlDocumentRecord | TextDocumentRecord | InteractiveTemplateRecord;
type FolderSummary = Omit<ResourceFolderSummary, 'items'> & {
  items: FolderItem[];
  /** Nesting level in the sidebar tree; set while ordering the flat list. */
  depth?: number;
  hasChildren?: boolean;
};

type DashboardCacheState = {
  own: CanvasRecord[];
  shared: CanvasRecord[];
  publicCanvases: CanvasRecord[];
  publicHtmlDocuments: HtmlDocumentRecord[];
  publicTextDocuments: TextDocumentRecord[];
  sharedHtmlDocuments: HtmlDocumentRecord[];
  sharedTextDocuments: TextDocumentRecord[];
  ownResourceFolders: ResourceFolderSummary[];
  sharedResourceFolders: ResourceFolderSummary[];
  unfiledCanvases: CanvasRecord[];
  unfiledHtmlDocuments: HtmlDocumentRecord[];
  unfiledTextDocuments: TextDocumentRecord[];
  yandexTextDocuments?: TextDocumentRecord[];
  sharedResourceTags: ResourceTag[];
  incomingRequests: any[];
};

type DashboardCache = { savedAt: number; state: DashboardCacheState };
type RecentResourceType = FolderItem['type'];
/** The raw open-history store: just enough to look the item up again later. */
type RecentHistoryEntry = { id: string; routeId: string; type: RecentResourceType; title: string; openedAt: number };
/** recentResources' joined shape - the history entry plus what filtering needs. */
type RecentResource = RecentHistoryEntry & { tags: CanvasTag[]; folder: string; templateType?: InteractiveTemplate['templateType']; updatedAt?: string | null };
type RecentResourceItem = FolderItem;

const DASHBOARD_CACHE_TTL_MS = 60_000;
const DASHBOARD_PULL_THRESHOLD = 72;
const RECENT_RESOURCES_LIMIT = 12;

type UploadSpace = { id: string; name: string };

export default defineComponent({
  directives: { hint: vHint, fileInfo: vFileInfo },
  components: {
    DashboardSidebar,
    ExplorerHeadroomBar,
    ExplorerTableView,
    ExplorerContextMenu,
    ActiveFiltersStrip,
    FloatingMultiselectBar,
    UnifiedMovePickerModal,
    ExplorerDragBadge,
    ExplorerMobileTabBar,
    DashboardSpacesOverview,
    DashboardShared,
    SpaceInfoBar,
    FeedLayoutToggle,
    SpacePlusIcon,
    TileBody,
    FileTypeIcon,
    FormatPreview,
    ResourceThumb,
    WishlistShareModal,
    DriveFileProperties,
    DashboardSortMenu,
    DrivePhotos,
    GalleryUploadFolderPicker,
    GallerySidebar,
    TabsButton,
    DashboardViewToggle,
    DashboardResourceCard,
    ResourceIcon,
    UnifiedSharePanel,
    DashboardToolbarControls,
    DashboardStatusOverlays,
    DashboardRecentResources,
    TeamBanners,
    DashboardActiveSubfolders,
    DashboardFolderResourceGrid,
    DashboardFeedResourceGrid,
    DashboardInteractiveFeedGrid,
    DashboardModalLayer,
    DashboardPublicHeader,
    DashboardAuthHeader,
    DashboardAccessRequests,
    DashboardFolderFiles,
    DashboardUploadPanel,
    DashboardUploadBadge,
    DriveUploadOverlay,
    DashboardYandexDisk,
    PhotoViewer,
    DashboardSpace,
    DashboardTrash,
    WinterSnowfall,
    DashboardAddDialog,
    InteractiveTemplatePicker,
    ChevronDown,
    ChevronUp,
    FileIcon,
    Folder,
    MoreHorizontal,
    Crown,
    Plus,
    SlidersHorizontal,
    UsersRound,
    SharedLinkFeed,
  },
  props: {
    /** `/s/:token` for a signed-in reader: the shared folder as a section of the explorer. */
    linkShare: { type: Object as PropType<PublicShareUnlockedResponse>, default: null },
  },
  emits: ['link-preview'],
  setup(props) {
    const router = useRouter();
    const { t, locale } = useI18n();
    const { winterVisible } = useWinterTheme();
    useFrostShake();
    useDocumentTitle(computed(() => (props.linkShare ? props.linkShare.title : t('home'))));
    /** Admin shows in the sidebar; checked again with the hub once the dashboard opens. */
    const admin = ref(isAdmin());
    const isLoggedIn = isAuthenticated();
    const own = ref<CanvasRecord[]>([]);
    const shared = ref<CanvasRecord[]>([]);
    const publicCanvases = ref<CanvasRecord[]>([]);
    const publicHtmlDocuments = ref<HtmlDocumentRecord[]>([]);
    const publicTextDocuments = ref<TextDocumentRecord[]>([]);
    const sharedHtmlDocuments = ref<HtmlDocumentRecord[]>([]);
    const sharedTextDocuments = ref<TextDocumentRecord[]>([]);
    const ownResourceFolders = ref<ResourceFolderSummary[]>([]);
    const sharedResourceFolders = ref<ResourceFolderSummary[]>([]);
    const unfiledCanvases = ref<CanvasRecord[]>([]);
    const unfiledHtmlDocuments = ref<HtmlDocumentRecord[]>([]);
    const unfiledTextDocuments = ref<TextDocumentRecord[]>([]);
    /** Documents bound to a Yandex Disk .md: they live in the Yandex section, never in the Q Disk root. */
    const yandexTextDocuments = ref<TextDocumentRecord[]>([]);
    /**
     * The full, unfiltered list each is filtered down FROM (see load()) -
     * unlike canvases, a foldered HTML/text document has no other source
     * with real tags: /resource-folders' nested items carry no tags for
     * html documents at all, so dashboardItemsByKey needs this to enrich
     * them for tag filtering. Not used for anything else - the filtered
     * unfiled/shared refs above remain what's actually rendered.
     */
    const allHtmlDocumentsRaw = ref<HtmlDocumentRecord[]>([]);
    const allTextDocumentsRaw = ref<TextDocumentRecord[]>([]);
    const interactiveTemplateItems = ref<InteractiveTemplate[]>([]);
    const templatePickerOpen = ref(false);
    const sharedResourceTags = ref<ResourceTag[]>([]);
    const loading = ref(true);
    const isRefreshing = ref(false);
    const dashboardViewRoot = ref<HTMLElement | null>(null);
    const dashboardMain = ref<HTMLElement | null>(null);
    const dashboardPullDistance = ref(0);
    const isAndroidApp = computed(() => Capacitor.isNativePlatform());
    const isNativeDashboard = isAndroidApp.value;
    let dashboardPullStartY: number | null = null;
    let dashboardPullHapticFired = false;
    const searchQuery = ref('');
    /**
     * Multi-select, AND semantics: an item must carry every tag in this list
     * to match (see matchesFolderItem). One shared array backs the desktop
     * tag bar, the mobile compact bar and the tag bottom sheet - there is no
     * separate per-surface selection state.
     */
    const selectedTags = ref<string[]>([]);
    /** Types shown; none chosen means all of them (see dashboard/content-filter.ts). */
    const contentTypes = ref<DashboardContentType[]>([]);
    /** The single-value view of contentTypes, for older callers: 'canvas' chooses just canvases, 'all' clears. */
    const contentFilter = computed<'all' | 'mixed' | DashboardContentType>({
      get: () => singleType(contentTypes.value),
      set: (value) => { contentTypes.value = value === 'all' || value === 'mixed' ? [] : [value]; },
    });
    const sortMode = ref<'updated-desc' | 'updated-asc' | 'title-asc' | 'title-desc'>('updated-desc');
    const sortSyncSeq = ref(0);
    const folderSortChosen = ref(false);
    const isMobileHeadroom = useMediaQuery(LAYOUT.dashboardDrawer);
    const isTouchScreen = useMediaQuery(COARSE_POINTER);
    const isPhoneWidth = useMediaQuery(LAYOUT.phoneOnly);
    /** A phone's browser: the app's bottom bar, but not its short tables. A half-screen window with a mouse is neither (B-008). */
    const isPhoneWeb = computed(() => !isAndroidApp.value && isMobileHeadroom.value && (isTouchScreen.value || isPhoneWidth.value));
    /** Home, Files, Media at the bottom; the class `is-android-app` makes room for it. */
    const hasMobileTabbar = computed(() => isLoggedIn && (isAndroidApp.value || isPhoneWeb.value));
    const { isCoarse, isCompactViewport } = useTouchDevice();
    const openMenuCanvasId = ref('');
    const openControlMenu = ref('');
    const showPublicSection = computed(() => isPublicSectionEnabled());
    const activeSection = ref<DashboardSection>({
      kind: props.linkShare ? 'link' : isLoggedIn ? 'recent' : (isPublicSectionEnabled() ? 'public' : 'recent'),
    });
    const gallerySection = ref<GallerySection | 'trash'>('library');
    const galleryAlbumId = ref<string | null>(null);
    const galleryFolderId = ref<string | null>(null);
    const galleryPersonId = ref<string | null>(null);
    const galleryYandexPath = ref<string | null>(null);
    const recordDashboardReturnOrigin = () => {
      if (!isLoggedIn) return;
      const mode = activeSection.value.kind === 'gallery' ? 'media' : 'files';
      saveDashboardReturnOrigin({
        mode,
        section: activeSection.value,
        ...(mode === 'media'
          ? {
              gallerySection: gallerySection.value,
              galleryAlbumId: galleryAlbumId.value,
              galleryFolderId: galleryFolderId.value,
            }
          : {}),
      });
    };
    try {
      const registerRouteLeave = vueRouter.onBeforeRouteLeave;
      if (typeof registerRouteLeave === 'function') {
        registerRouteLeave((to) => {
          if (isResourceEditorRoute(to)) {
            recordDashboardReturnOrigin();
          }
        });
      }
    } catch {
      // Unit tests with partial vue-router mocks skip route-leave hooks cleanly.
    }
    const storage = () => {
      try {
        return typeof window === 'undefined' ? null : window.localStorage;
      } catch {
        return null;
      }
    };
    const layoutPrefs = useExplorerLayoutPrefs();
    const groupDnd = useExplorerGroupDnd();
    const sidebarCollapsed = layoutPrefs.sidebarCollapsed;
    const sidebarWidthState = computed<SidebarWidthState>(() => (
      sidebarCollapsed.value ? 'collapsed' : 'expanded'
    ));
    const explorerViewMode = layoutPrefs.viewMode;
    const setExplorerViewMode = (mode: 'grid' | 'table' | 'list') => {
      void morphView(dashboardShell.value, () => layoutPrefs.setViewMode(mode));
    };
    const spacesLayout = layoutPrefs.spacesLayout;
    const setSpacesLayout = (mode: 'feed' | 'tree') => {
      void morphView(dashboardShell.value, () => layoutPrefs.setSpacesLayout(mode));
    };
    const albumViewMode = layoutPrefs.albumView;
    const setAlbumViewMode = (mode: 'feed' | 'table') => {
      layoutPrefs.setAlbumView(mode);
    };
    const recentViewMode = computed<RecentViewMode>(() => layoutPrefs.legacyRecentViewMode.value);
    const setRecentViewMode = (mode: RecentViewMode) => {
      layoutPrefs.setViewMode(mode === 'list' ? 'table' : 'grid');
      writeRecentViewMode(storage(), mode);
    };
    const sidebarRef = ref<InstanceType<typeof DashboardSidebar> | null>(null);
    const headroomBarRef = ref<InstanceType<typeof ExplorerHeadroomBar> | null>(null);
    const headroomHidden = layoutPrefs.headroomHidden;
    const headroomElevated = ref(false);
    const handleHeadroomScroll = createHeadroomScrollHandler();
    const onDashboardMainScroll = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const top = target?.scrollTop ?? 0;
      headroomElevated.value = top > 8;
      handleHeadroomScroll(top);
    };
    const s2ScopeMode = ref<InlineSearchScopeMode>('current');
    const s2TypeFilter = ref<InlineSearchTypeFilter>('all');
    const devicesOnlineCount = ref(0);
    const devicesPaired = ref(false);
    const onSidebarCollapsedChange = (collapsed: boolean) => {
      layoutPrefs.setSidebarCollapsed(collapsed);
      writeSidebarWidthState(storage(), collapsed ? 'collapsed' : 'expanded');
    };
    const mobileSidebarOpen = ref(false);
    const SIDEBAR_DESKTOP_QUERY = LAYOUT.dashboardSidebarDocked;
    const { open: openMobileSidebar, close: closeMobileSidebar } = useDashboardMobileSidebar({
      open: mobileSidebarOpen,
      opener: ref<HTMLElement | null>(null),
      desktopQuery: SIDEBAR_DESKTOP_QUERY,
    });
    // Folders are expanded by default and act as lightweight organizational
    // headers. We track only the folders the user has explicitly collapsed, so
    // any new/unseen folder shows open without a click.
    const collapsedFolderIds = ref<string[]>([]);
    const selectedFolderId = ref('');
    /** Files shown in the open folder (DashboardFolderFiles reports them). */
    const activeFolderFileCount = ref(0);
    /** Files each folder holds (from the Drive), added to the folder tiles' counts. */
    const folderFiles = useFolderFileCounts();
    watch(selectedFolderId, () => {
      activeFolderFileCount.value = 0;
    });
    const draggingResourceId = ref('');
    const draggingResourceType = ref<FolderItem['type']>('canvas');
    const draggingResourceFolderId = ref<string | null>(null);
    const dragTargetFolder = ref('');
    const suppressNextCardClick = ref(false);
    const incomingRequests = ref<any[]>([]);
    const { pendingAction, feedback, setFeedback, runAction } = useDashboardActionRunner();
    const activityJournal = useActivityJournal();
    const journalActive = activityJournal.isActive;
    const tagColors = TAG_COLORS;
    const currentUser = computed(() => getCurrentUser());
    const { fileAccent, recordFileOpen } = provideFileFrequency(() => currentUser.value?.id);
    const openFileByDownload = async (id: string, name?: string) => {
      await downloadDriveFile(id, name);
      recordFileOpen('drive-file', id);
    };
    const isOwnedResource = (item: { ownerId?: string }) =>
      !item.ownerId || item.ownerId === currentUser.value?.id;

    const dashboardCacheKey = (version = 3) => `qcanva:dashboard:v${version}:${currentUser.value?.id || currentUser.value?.email || 'public'}`;
    const lastFolderKey = () => `qcanva:dashboard:folder:v1:${currentUser.value?.id || currentUser.value?.email || 'public'}`;

    const readLastFolderId = () => {
      try {
        return localStorage.getItem(lastFolderKey()) || '';
      } catch {
        // A browser with site data blocked must not break the dashboard.
        return '';
      }
    };

    const writeLastFolderId = (folderId: string) => {
      try {
        if (folderId) localStorage.setItem(lastFolderKey(), folderId);
        else localStorage.removeItem(lastFolderKey());
      } catch {
        // Ignore: remembering the folder is a convenience, not a requirement.
      }
    };
    const recentResourceHistory = ref<RecentHistoryEntry[]>([]);
    /** The last refresh of the open history, or of the dashboard itself, failed. */
    const recentLoadFailed = ref(false);
    const dashboardLoadFailed = ref(false);
    const tagFilterList = ref<HTMLElement | null>(null);
    const activeFolderBody = ref<HTMLElement | null>(null);
    const hasTagOverflow = ref(false);
    // MOBILE TAG FIT (front task). Refs into the visible row and its hidden
    // measurement twin - see the template's own comment on why a hidden row
    // exists at all - plus how many of tagsInPriorityOrder actually fit,
    // computed by recomputeMobileTagFit below.
    const tagFilterMobileEl = ref<HTMLElement | null>(null);
    const tagMeasureEl = ref<HTMLElement | null>(null);
    const tagMeasureAllEl = ref<HTMLElement | null>(null);
    const tagMeasureMoreEl = ref<HTMLElement | null>(null);
    const tagMeasureClearEl = ref<HTMLElement | null>(null);
    const mobileVisibleTagCount = ref(0);
    const accessRevision = ref(0);
    const loadRecentResources = async () => {
      const revision = accessRevision.value;
      if (!isLoggedIn) {
        recentResourceHistory.value = [];
        return;
      }
      try {
        const rows = await recentResourcesApi.list(RECENT_RESOURCES_LIMIT);
        if (revision !== accessRevision.value) return;
        recentResourceHistory.value = rows.map((row) => ({
          id: row.resourceId,
          routeId: row.resourceId,
          type: row.resourceType,
          title: '',
          openedAt: new Date(row.updatedAt).getTime(),
        })).sort((a, b) => b.openedAt - a.openedAt);
        recentLoadFailed.value = false;
      } catch {
        // Keep what was shown: a failed refresh is not "nothing opened yet".
        recentLoadFailed.value = true;
      }
    };
    // Browser navigation should always read the current resource list. The
    // native shell keeps a short-lived snapshot only to avoid a blank screen.
    const dashboardCacheAvailable = () => typeof window !== 'undefined' && import.meta.env.MODE !== 'test' && Capacitor.isNativePlatform();
    const writeDashboardCache = () => {
      if (!dashboardCacheAvailable()) return;
      // A snapshot can outlive an invitation. Restore shared data only from a fresh response.
      const userId = currentUser.value?.id;
      if (!userId) return;
      const mine = (item: { ownerId?: string }) => item.ownerId === userId;
      const state: DashboardCacheState = {
        own: own.value.filter(mine),
        shared: [],
        publicCanvases: [],
        publicHtmlDocuments: [],
        publicTextDocuments: [],
        sharedHtmlDocuments: [],
        sharedTextDocuments: [],
        ownResourceFolders: ownedFolderSnapshot(ownResourceFolders.value, userId),
        sharedResourceFolders: [],
        unfiledCanvases: unfiledCanvases.value.filter(mine),
        unfiledHtmlDocuments: unfiledHtmlDocuments.value.filter(mine),
        unfiledTextDocuments: unfiledTextDocuments.value.filter(mine),
        yandexTextDocuments: yandexTextDocuments.value.filter(mine),
        sharedResourceTags: [],
        incomingRequests: [],
      };
      try {
        sessionStorage.setItem(dashboardCacheKey(), JSON.stringify({ savedAt: Date.now(), state } satisfies DashboardCache));
      } catch {
        // A full or unavailable storage must never prevent the dashboard opening.
      }
    };
    const restoreDashboardCache = () => {
      if (!dashboardCacheAvailable()) return { found: false, fresh: false };
      try {
        for (const previous of [1, 2]) sessionStorage.removeItem(dashboardCacheKey(previous));
        const raw = sessionStorage.getItem(dashboardCacheKey());
        if (!raw) return { found: false, fresh: false };
        const cached = JSON.parse(raw) as DashboardCache;
        if (!cached?.state || typeof cached.savedAt !== 'number') return { found: false, fresh: false };
        own.value = cached.state.own || [];
        ownResourceFolders.value = ownedFolderSnapshot(cached.state.ownResourceFolders ?? [], currentUser.value?.id);
        unfiledCanvases.value = cached.state.unfiledCanvases || [];
        unfiledHtmlDocuments.value = cached.state.unfiledHtmlDocuments || [];
        unfiledTextDocuments.value = cached.state.unfiledTextDocuments || [];
        yandexTextDocuments.value = cached.state.yandexTextDocuments || [];
        loading.value = false;
        return { found: true, fresh: Date.now() - cached.savedAt < DASHBOARD_CACHE_TTL_MS };
      } catch {
        return { found: false, fresh: false };
      }
    };

    const folderModal = ref<{ open: boolean; resourceId: string; resourceType: FolderItem['type']; folderId: string; value: string; bulk?: string[]; bulkSkipped?: number }>({
      open: false,
      resourceId: '',
      resourceType: 'canvas',
      folderId: '',
      value: '',
    });
    /** The folder dialog moves something (one item, or the selection) rather than creating a folder. */
    const folderModalMoves = computed(() => Boolean(folderModal.value.resourceId || folderModal.value.bulk?.length));
    const renameFolderModal = ref<{ open: boolean; folderId: string; sourceName: string; value: string }>({
      open: false,
      folderId: '',
      sourceName: '',
      value: '',
    });
    const tagsModal = ref<{ open: boolean; resourceId: string; resourceType: FolderItem['type']; tags: CanvasTag[] }>({
      open: false,
      resourceId: '',
      resourceType: 'canvas',
      tags: [],
    });
    const transferModal = ref<{ open: boolean; resourceId: string; resourceType: FolderItem['type']; email: string }>({
      open: false,
      resourceId: '',
      resourceType: 'canvas',
      email: '',
    });

    const resourceFilterOptions = () => ({
      contentTypes: contentTypes.value,
      searchQuery: searchQuery.value,
      selectedTags: selectedTags.value,
    });
    const matchesCanvas = (item: CanvasRecord) => matchesCanvasResource(item, resourceFilterOptions());
    const matchesFolderItem = (item: { type: FolderItem['type']; title: string; tags: CanvasTag[] }, folderName: string) =>
      matchesFolderResource(item, folderName, resourceFilterOptions());
    const matchesPublicItem = (item: FolderItem) => matchesPublicResource(item, resourceFilterOptions());
    const sortFolderItems = (items: FolderItem[]) => sortResources(items, sortMode.value);

    const placedResourceKeys = computed(() => new Set(
      [...ownResourceFolders.value, ...sharedResourceFolders.value].flatMap((folder) => [
        ...(folder.items?.canvases || folder.canvases || []).map((item: any) => `canvas:${item.id}`),
        ...(folder.items?.htmlDocuments || folder.htmlDocuments || []).map((item: any) => `html-document:${item.id}`),
        ...(folder.items?.textDocuments || folder.textDocuments || []).map((item: any) => `text-document:${item.id}`),
        ...(folder.items?.interactiveTemplates || folder.interactiveTemplates || []).map((item: any) => `interactive-template:${item.id}`),
      ]),
    ));
    const interactiveTemplateRecords = computed<InteractiveTemplateRecord[]>(() =>
      interactiveTemplateItems.value.map(normalizeInteractiveTemplate),
    );
    const unfiledInteractiveTemplateItems = computed(() =>
      interactiveTemplateRecords.value.filter(
        (item) => !placedResourceKeys.value.has(`interactive-template:${item.id}`),
      ),
    );
    // Раздел показывает все шаблоны, в том числе разложенные по папкам: шаблон в папке
    // остаётся и в папке, и в своём разделе (то же у «Доступные мне» и «Публичные»).
    const visibleInteractiveTemplateItems = computed(() => sortFolderItems(
      interactiveTemplateRecords.value.filter((item) => matchesFolderItem(item, t('interactiveTemplate'))),
    ) as InteractiveTemplateRecord[]);

    const sharedFiltered = computed(() => sortFolderItems(
      [...shared.value, ...sharedHtmlDocuments.value, ...sharedTextDocuments.value]
        // Not matchesPublicItem: that one searches the word "Public" too, so
        // searching "public" listed every shared document.
        .filter((item) => item.type === 'canvas' ? matchesCanvas(item) : matchesFolderItem(item, String(('folder' in item && item.folder) || ''))),
    ));
    // Public lists every public resource, wherever it is filed: unlike
    // Shared (whose foldered items already show in their folder), a public
    // doc of mine inside one of my folders simply vanished from Public.
    const PUBLIC_OWNER_FILTERS = ['all', 'mine', 'others'] as const;
    const PUBLIC_OWNER_FILTER_LABELS = { all: 'all', mine: 'publicMine', others: 'publicOthers' } as const;
    const publicOwnerFilter = ref<(typeof PUBLIC_OWNER_FILTERS)[number]>('all');
    const publicOwnerFilterEl = ref<HTMLElement | null>(null);
    useSegmentThumb(publicOwnerFilterEl, publicOwnerFilter);
    const matchesPublicOwner = (item: { ownerId?: string | null }) => {
      if (publicOwnerFilter.value === 'all') return true;
      const mine = !!currentUser.value?.id && item.ownerId === currentUser.value.id;
      return publicOwnerFilter.value === 'mine' ? mine : !mine;
    };
    // The server's public lists only look at the latest 100 updated
    // resources (of everyone), so an older public doc of MINE could be
    // missing. Mine are already loaded in full (own lists, foldered ones
    // included), so they are added here - by the same rules the server uses
    // (explicit visibility, else the legacy isPublic / shared flag; and not
    // opted out of Public) - without duplicating any the server did return.
    const isOwnPublic = (item: any, legacyPublic: boolean) => {
      if (!currentUser.value?.id || item.ownerId !== currentUser.value.id) return false;
      if (item.listedInPublic === false) return false;
      // An admin took it out of Public: out for its owner too.
      if (item.publicHidden) return false;
      if (item.visibility === 'public') return true;
      if (item.visibility === 'authenticated') return false;
      return legacyPublic;
    };
    const ownPublicResources = computed(() => [
      ...own.value.filter((c: any) => isOwnPublic(c, !!c.isPublic)).map((c: any) => normalizeCanvas(c, false)),
      ...allHtmlDocumentsRaw.value.filter((d: any) => isOwnPublic(d, !!d.shared)),
      ...allTextDocumentsRaw.value.filter((d: any) => isOwnPublic(d, false)),
    ]);
    const publicAnyOwner = computed(() => {
      const listed = [...publicCanvases.value, ...publicHtmlDocuments.value, ...publicTextDocuments.value];
      const seen = new Set(listed.map((item) => `${item.type}:${item.id}`));
      const extra = ownPublicResources.value.filter((item) => !seen.has(`${item.type}:${item.id}`));
      return [...listed, ...extra].filter(matchesPublicItem);
    });
    const publicFiltered = computed(() => sortFolderItems(publicAnyOwner.value.filter(matchesPublicOwner)));

    /**
     * Every resource the user can see and filter, folder-nested or not, goes
     * through dashboardItemsByKey (see below) - it's already the complete,
     * tag-enriched set built for Recent/folder counters, so it's the right
     * single source here too instead of re-deriving from six separate lists.
     * The previous version of this computed looped `allResourceFolders`
     * directly, reading `folder.items?.canvases` - but the raw
     * ownResourceFolders/sharedResourceFolders refs are the flat API shape
     * (`folder.canvases`, not `folder.items.canvases`), so that branch always
     * read `undefined` and silently contributed nothing: a tag used only on
     * a resource inside a folder never appeared in the Tag Filter UI at all.
     */
    const allTagNames = computed(() => {
      const names = new Set<string>();
      for (const item of dashboardItemsByKey.value.values()) {
        if (!typePasses(contentTypes.value, item.type)) continue;
        for (const tag of item.tags || []) {
          const clean = stripTagHash(tag.name);
          if (clean) names.add(clean);
        }
      }
      return Array.from(names).sort();
    });

    const CONTENT_TYPE_SET = new Set<DashboardContentType>([
      'canvas',
      'html-document',
      'text-document',
      'interactive-template',
      'file',
    ]);
    const searchSelectedTypes = ref<string[]>([]);
    let syncingFromSearchTypes = false;
    const onUpdateSearchSelectedTypes = (next: string[]) => {
      const cleaned = [...new Set(next.filter((v) => v && v !== 'all'))];
      searchSelectedTypes.value = cleaned;
      const mappedContent: DashboardContentType[] = [];
      for (const entry of cleaned) {
        if (CONTENT_TYPE_SET.has(entry as DashboardContentType)) {
          mappedContent.push(entry as DashboardContentType);
        } else if (entry === 'doc' || entry === 'document') {
          mappedContent.push('text-document');
        } else if (entry === 'board') {
          mappedContent.push('interactive-template');
        } else if (entry === 'html') {
          mappedContent.push('html-document');
        } else if (entry === 'media' || entry === 'photo' || entry === 'video' || entry === 'pdf') {
          mappedContent.push('file');
        }
      }
      syncingFromSearchTypes = true;
      contentTypes.value = [...new Set(mappedContent)];
      s2TypeFilter.value = cleaned.length === 1 && cleaned[0] === 'folder' ? 'folder' : 'all';
      void nextTick(() => {
        syncingFromSearchTypes = false;
      });
    };
    watch(
      contentTypes,
      (next) => {
        if (syncingFromSearchTypes) return;
        const hasFolder = searchSelectedTypes.value.includes('folder');
        const nextCombined = [...(hasFolder ? ['folder'] : []), ...next];
        if (
          nextCombined.length !== searchSelectedTypes.value.length
          || nextCombined.some((v, idx) => searchSelectedTypes.value[idx] !== v)
        ) {
          searchSelectedTypes.value = nextCombined;
        }
      },
      { deep: true },
    );
    const onUpdateSearchSelectedTags = (next: string[]) => {
      selectedTags.value = [...new Set(next.map(stripTagHash).filter(Boolean))];
    };

    const isTagSelected = (tag: string) => selectedTags.value.includes(tag);
    const toggleSelectedTag = (tag: string) => {
      selectedTags.value = isTagSelected(tag) ? selectedTags.value.filter((t) => t !== tag) : [...selectedTags.value, tag];
    };
    const clearSelectedTags = () => {
      selectedTags.value = [];
    };

    // MOBILE TAG FIT (front task). Selected tags first (they're what the
    // user is actively filtering by, so they stay visible even once the
    // full list no longer fits), then everything else in the same order
    // allTagNames already sorts them in.
    const tagsInPriorityOrder = computed(() => {
      const selected = allTagNames.value.filter((tag) => isTagSelected(tag));
      const unselected = allTagNames.value.filter((tag) => !isTagSelected(tag));
      return [...selected, ...unselected];
    });
    const visibleMobileTags = computed(() => tagsInPriorityOrder.value.slice(0, mobileVisibleTagCount.value));
    const mobileTagOverflowCount = computed(() => tagsInPriorityOrder.value.length - visibleMobileTags.value.length);

    /**
     * Measures the hidden twin row's real chip widths and feeds them into
     * computeVisibleTagFitCount (see src/dashboard/tag-fit.ts for the pure
     * "how many fit" math this wraps). Re-run from the same resize
     * listener/data watcher the desktop tag row's own overflow arrow
     * already uses (refreshOverflowIndicators below), not a second
     * parallel mechanism.
     */
    function recomputeMobileTagFit() {
      const container = tagFilterMobileEl.value;
      const measure = tagMeasureEl.value;
      if (!container || !measure) {
        mobileVisibleTagCount.value = tagsInPriorityOrder.value.length;
        return;
      }
      const chipEls = Array.from(measure.querySelectorAll<HTMLElement>(':scope > .tag-filter'));
      // Children, in DOM order: [All, ...one per tag, +N, clear]. Only the
      // per-tag slice in the middle has a variable count.
      const chipWidths = chipEls.slice(1, 1 + tagsInPriorityOrder.value.length).map((el) => el.getBoundingClientRect().width);
      const allChipWidth = tagMeasureAllEl.value?.getBoundingClientRect().width ?? 0;
      const clearChipWidth = selectedTags.value.length ? (tagMeasureClearEl.value?.getBoundingClientRect().width ?? 0) : 0;
      const moreChipWidth = tagMeasureMoreEl.value?.getBoundingClientRect().width ?? 0;
      const gap = parseFloat(getComputedStyle(container).columnGap || '0') || 0;
      const reserved = allChipWidth + (clearChipWidth ? clearChipWidth + gap : 0);
      mobileVisibleTagCount.value = computeVisibleTagFitCount(
        container.clientWidth,
        reserved,
        chipWidths,
        gap,
        moreChipWidth + gap,
      );
    }

    watch(contentTypes, () => {
      if (syncingFromSearchTypes) return;
      selectedTags.value = selectedTags.value.filter((tag) => allTagNames.value.includes(tag));
    });

    const tagSuggestions = computed(() => {
      const byName = new Map<string, ResourceTag>();
      for (const tag of sharedResourceTags.value) byName.set(tag.name, tag);
      for (const list of [own.value, shared.value, publicCanvases.value]) {
        for (const canvasRecord of list) {
          for (const tag of canvasRecord.tags) byName.set(tag.name, tag);
        }
      }
      for (const document of unfiledHtmlDocuments.value) {
        for (const tag of document.tags) byName.set(tag.name, tag);
      }
      for (const document of sharedHtmlDocuments.value) {
        for (const tag of document.tags) byName.set(tag.name, tag);
      }
      for (const document of publicHtmlDocuments.value) {
        for (const tag of document.tags) byName.set(tag.name, tag);
      }
      for (const document of [...unfiledTextDocuments.value, ...yandexTextDocuments.value]) {
        for (const tag of document.tags) byName.set(tag.name, tag);
      }
      for (const document of sharedTextDocuments.value) {
        for (const tag of document.tags) byName.set(tag.name, tag);
      }
      for (const document of publicTextDocuments.value) {
        for (const tag of document.tags) byName.set(tag.name, tag);
      }
      return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
    });

    const allResourceFolders = computed(() => [...ownResourceFolders.value, ...sharedResourceFolders.value]);
    // Where a resource lives, for the Recent tiles ("Work / Plans").
    const folderPathById = computed(() => folderPaths(allResourceFolders.value));
    const folderIdByKey = computed(() => folderIdByResourceKey(allResourceFolders.value));
    const recentFolderPath = (item: { type: string; id: string }) => {
      const folderId = folderIdByKey.value.get(`${item.type}:${item.id}`);
      return folderId ? folderPathById.value.get(folderId) || '' : '';
    };
    /**
     * The folder a Shared / Public card says it is in: its path in this
     * user's own tree when known (by the tree's index, else by the
     * resource's own folderId), else the folder name the resource itself
     * carries (someone else's resource in their folder).
     */
    const cardFolderPath = (item: { type?: string; id: string; folder?: string | null; folderId?: string | null }) =>
      recentFolderPath({ type: item.type || '', id: item.id })
      || (item.folderId ? folderPathById.value.get(item.folderId) || '' : '')
      || (typeof item.folder === 'string' ? item.folder.trim() : '');
    /**
     * Destinations for the move dialog, in tree order. Each carries its depth and
     * the path to its parent, so picking a nested folder is unambiguous.
     */
    const folderOptions = computed(() => {
      // A folder whose parent is not among these (or comes back as '' instead
      // of null) is a root here, as in the sidebar: it used to drop out of the
      // list, its subfolders with it.
      const own = new Set(ownResourceFolders.value.map((folder) => folder.id));
      const byParent = new Map<string | null, ResourceFolderSummary[]>();
      for (const folder of ownResourceFolders.value) {
        const key = folder.parentId && own.has(folder.parentId) ? folder.parentId : null;
        byParent.set(key, [...(byParent.get(key) || []), folder]);
      }
      const options: { id: string; name: string; depth: number; path: string }[] = [];
      const walk = (parentId: string | null, depth: number, trail: string[]) => {
        const children = (byParent.get(parentId) || [])
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name));
        for (const folder of children) {
          options.push({ id: folder.id, name: folder.name, depth, path: trail.join(' / ') });
          walk(folder.id, depth + 1, [...trail, folder.name]);
        }
      };
      walk(null, 0, []);
      return options;
    });
    const folderNames = computed(() => folderOptions.value.map((folder) => folder.name));
    const canSaveFolderModal = computed(() => {
      if (!folderModal.value.open) return false;
      if (folderModal.value.bulk?.length) return Boolean(folderModal.value.folderId);
      if (!folderModal.value.resourceId) return Boolean(folderModal.value.value.trim());
      return Boolean(folderModal.value.folderId && folderModal.value.folderId !== draggingResourceFolderId.value);
    });
    /**
     * Subtrees the user has opened. Tracking the open ones (rather than the closed
     * ones) is what makes a subtree start folded, including folders that only
     * appear after a reload.
     */
    const expandedTreeIds = ref<string[]>([]);

    const isTreeExpanded = (folderId: string) =>
      expandedTreeIds.value.includes(folderId);

    const toggleTreeExpanded = (folderId: string) => {
      expandedTreeIds.value = isTreeExpanded(folderId)
        ? expandedTreeIds.value.filter((id) => id !== folderId)
        : [...expandedTreeIds.value, folderId];
    };

    const expandTree = (folderId: string) => {
      if (!isTreeExpanded(folderId)) {
        expandedTreeIds.value = [...expandedTreeIds.value, folderId];
      }
    };

    /**
     * Arrange the flat folder list into parent-then-children order and tag each
     * entry with its depth. Folders whose parent is missing from the visible set
     * are treated as roots so nothing can disappear from the sidebar.
     */
    const buildFolderTree = (folders: FolderSummary[]): FolderSummary[] => {
      const present = new Set(folders.map((folder) => folder.id));
      const childrenOf = new Map<string, FolderSummary[]>();
      const roots: FolderSummary[] = [];
      for (const folder of folders) {
        const parentId = folder.parentId && present.has(folder.parentId) ? folder.parentId : null;
        if (!parentId) {
          roots.push(folder);
          continue;
        }
        const siblings = childrenOf.get(parentId) || [];
        siblings.push(folder);
        childrenOf.set(parentId, siblings);
      }
      const bySortOrder = (a: FolderSummary, b: FolderSummary) =>
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name);

      const ordered: FolderSummary[] = [];
      const walk = (nodes: FolderSummary[], depth: number, hidden: boolean) => {
        for (const node of nodes.slice().sort(bySortOrder)) {
          const children = childrenOf.get(node.id) || [];
          if (!hidden) {
            ordered.push({ ...node, depth, hasChildren: Boolean(node.hasChildren || children.length) });
          }
          walk(children, depth + 1, hidden || !isTreeExpanded(node.id));
        }
      };
      walk(roots, 0, false);
      return ordered;
    };

    const allFolderSummaries = computed<FolderSummary[]>(() => {
      const parentIds = new Set(
        allResourceFolders.value
          .map((folder) => folder.parentId ?? null)
          .filter((parentId): parentId is string => Boolean(parentId)),
      );
      return allResourceFolders.value.map((folder) => {
        const canvases = (folder.items?.canvases || folder.canvases || []).map((item) => normalizeCanvas({ ...item, folder: folder.name, folderId: folder.id }, true));
        const htmlDocs = (folder.items?.htmlDocuments || folder.htmlDocuments || []).map((item) => normalizeHtmlDocument({ ...item, folderId: folder.id }));
        const docs = (folder.items?.textDocuments || folder.textDocuments || []).map((item) => normalizeTextDocument({ ...item, folderId: folder.id }));
        const templates = (folder.items?.interactiveTemplates || folder.interactiveTemplates || []).map((item) => normalizeInteractiveTemplate({ ...item, folderId: folder.id }));
        return {
          ...folder,
          items: sortFolderItems([...canvases, ...htmlDocs, ...docs, ...templates]),
          canvasCount: canvases.length,
          htmlDocumentCount: htmlDocs.length,
          textDocumentCount: docs.length,
          interactiveTemplateCount: templates.length,
          hasChildren: parentIds.has(folder.id),
        };
      });
    });

    /**
     * The sidebar's folder tree. It is navigation, so search / type / tags
     * leave it alone: filtering it made folders blink in and out
     * of the sidebar as filters changed. The filters narrow what a folder
     * shows once opened, and the Folders tiles' counts on the feed.
     */
    const folderSummaries = computed<FolderSummary[]>(() => {
      const folders = allFolderSummaries.value
      .filter((folder) => {
        const isDefaultFolder = folder.name.toLowerCase() === 'default';
        if (folder.items.length) return true;
        if (folder.role === 'owner') return isDefaultFolder || !isTechnicalFolder(folder as FolderSummary);
        // A folder shared with the user is always theirs to see - also when it
        // holds only files (photos, videos), only subfolders, or nothing yet.
        // `items` counts QCanva documents alone, so the old rule hid it.
        return !isTechnicalFolder(folder as FolderSummary);
      });

      // A parent that is empty itself must stay visible when a descendant survived
      // the filter, otherwise its subtree would vanish from the sidebar.
      type FolderRow = (typeof folders)[number];
      const kept = new Map<string, FolderRow>(
        folders.map((folder) => [folder.id, folder]),
      );
      const byId = new Map(allResourceFolders.value.map((folder) => [folder.id, folder]));
      for (const folder of [...folders]) {
        let parentId = folder.parentId ?? null;
        const guard = new Set<string>();
        while (parentId && !kept.has(parentId) && !guard.has(parentId)) {
          guard.add(parentId);
          const parent = byId.get(parentId);
          if (!parent) break;
          const ancestor = {
            ...(parent as unknown as FolderRow),
            items: [],
            canvasCount: 0,
            htmlDocumentCount: 0,
            textDocumentCount: 0,
            interactiveTemplateCount: 0,
          } satisfies FolderRow;
          kept.set(parent.id, ancestor);
          folders.push(ancestor);
          parentId = parent.parentId ?? null;
        }
      }

      return buildFolderTree(folders);
    });
    const activeFolderEmpty = computed(() => Boolean(
      activeFolder.value
      && !activeFolder.value.items.length
      && !activeFolderFileCount.value
      && !activeSubfolders.value.length,
    ));
    const matchesS2ItemType = (itemType: FolderItem['type']): boolean => {
      if (searchSelectedTypes.value.length === 1 && searchSelectedTypes.value[0] === 'folder') return false;
      const f = s2TypeFilter.value;
      if (f === 'all') return true;
      if (f === 'doc') return itemType === 'canvas' || itemType === 'html-document' || itemType === 'text-document' || itemType === 'interactive-template';
      return false;
    };
    const matchesFacetResourceItem = (item: FolderItem, folderName: string, folderId: string | null): boolean => {
      if (!matchesS2ItemType(item.type)) return false;
      if (!facetSearch.matchesActiveTypes({ rawType: item.type, title: item.title })) return false;
      const folderPath = facetSearch.getFolderPath(folderId) ?? folderName;
      if (!matchesSearchQuery({ title: item.title || '', folderPath, tags: (item.tags || []).map((tag) => tag.name) }, searchQuery.value)) {
        return false;
      }
      return matchesSelectedTags(item.tags || [], selectedTags.value, 'and');
    };
    const collectAllFacetResources = (folderFilter?: (folderId: string | null) => boolean): FolderItem[] => {
      const seen = new Set<string>();
      const collected: FolderItem[] = [];
      for (const summary of allFolderSummaries.value) {
        if (folderFilter && !folderFilter(summary.id)) continue;
        for (const item of summary.items) {
          const k = `${item.type}:${item.id}` as const;
          if (seen.has(k)) continue;
          const enriched = dashboardItemsByKey.value.get(k) || item;
          const itemWithFolder: FolderItem = { ...enriched, folderId: enriched.folderId ?? summary.id };
          if (matchesFacetResourceItem(itemWithFolder, summary.name, summary.id)) {
            seen.add(k);
            collected.push(itemWithFolder);
          }
        }
      }
      if (!folderFilter || folderFilter(null)) {
        const unfiled: FolderItem[] = [
          ...unfiledCanvases.value,
          ...unfiledHtmlDocuments.value,
          ...unfiledTextDocuments.value,
          ...unfiledInteractiveTemplateItems.value,
        ];
        for (const item of unfiled) {
          const k = `${item.type}:${item.id}` as const;
          if (seen.has(k)) continue;
          const enriched = dashboardItemsByKey.value.get(k) || item;
          if (matchesFacetResourceItem(enriched, t('explorerHomeFolder'), null)) {
            seen.add(k);
            collected.push(enriched);
          }
        }
      }
      return sortFolderItems(collected);
    };
    const activeFolder = computed(() => {
      const folder = allFolderSummaries.value.find((item) => item.id === selectedFolderId.value);
      if (!folder) return null;
      const filterActive = Boolean(searchQuery.value.trim() || s2TypeFilter.value !== 'all' || searchSelectedTypes.value.length > 0 || selectedTags.value.length > 0);
      const isGlobalSearch = s2ScopeMode.value === 'global' && filterActive;
      if (isGlobalSearch) {
        return {
          ...folder,
          items: collectAllFacetResources(),
        };
      }
      if (filterActive) {
        const subtree = facetSearch.subtreeFolderIds.value;
        return {
          ...folder,
          items: collectAllFacetResources((fId) => Boolean(fId && subtree.has(fId))),
        };
      }
      return {
        ...folder,
        items: sortFolderItems(folder.items.filter((item) => matchesFolderItem(item, folder.name) && matchesS2ItemType(item.type))),
      };
    });
    const sidebarFolderRows = computed<DashboardFolderNavItem[]>(() => folderSummaries.value.map((folder) => ({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId || null,
      depth: folder.depth || 0,
      role: folder.role,
      technical: isTechnicalFolder(folder),
      expanded: isTreeExpanded(folder.id),
      // Files count as children only when showFilesInTree is enabled; otherwise only subfolders count.
      hasChildren: layoutPrefs.showFilesInTree.value
        ? Boolean(folder.hasChildren || folder.items.length > 0 || (folderFiles.counts[folder.id] ?? 0) > 0)
        : Boolean(folder.hasChildren),
      draggable: canReorderFolder(folder),
      dropActive: canDropToFolder(folder) && dragTargetFolder.value === folder.id,
      reorderTarget: folderDragOverId.value === folder.id,
    })));
    const sidebarAllFolders = computed(() =>
      allFolderSummaries.value.map((folder) => ({
        id: folder.id,
        name: folder.name,
        parentId: folder.parentId ?? null,
        hasChildren: Boolean(folder.hasChildren),
      })),
    );
    /**
     * The tree as the sidebar shows it: an opened folder lists its
     * subfolders, then its documents, then its Drive files (the first few,
     * fetched when it opens; how many in all comes from the file counts).
     */
    const sidebarDriveFiles = useSidebarDriveFiles(SIDEBAR_FOLDER_CHILD_LIMIT);
    const sidebarServerFolderIds = computed(() => {
      const known = new Set(allResourceFolders.value.map((folder) => folder.id));
      return folderSummaries.value
        .map((folder) => folder.id)
        .filter((id) => known.has(id));
    });
    watch(sidebarServerFolderIds, (ids) => {
      // Counts for every folder in view (so one holding only files can open);
      // the files themselves only for the opened ones.
      folderFiles.want(ids);
      sidebarDriveFiles.want(ids.filter(isTreeExpanded));
    }, { immediate: true });
    watch(expandedTreeIds, (ids) => sidebarDriveFiles.want(ids.filter((id) => sidebarServerFolderIds.value.includes(id))));
    watch(layoutPrefs.showFilesInTree, (on) => {
      if (on) {
        sidebarDriveFiles.want(['root', ...expandedTreeIds.value.filter((id) => sidebarServerFolderIds.value.includes(id))]);
      }
    }, { immediate: true });
    const sidebarFolders = computed<DashboardSidebarNavItem[]>(() => {
      const itemsById = new Map(folderSummaries.value.map((folder) => [folder.id, folder.items]));
      const mapDriveFile = (file: DriveItem) => ({
        id: file.id,
        title: file.name || t('untitled'),
        type: 'drive-file' as const,
        fileKind: file.kind === 'photo' || file.mime?.startsWith('image/') ? 'image' as const
          : file.kind === 'video' || file.mime?.startsWith('video/') ? 'video' as const
            : isMarkdownFile(file) ? 'markdown' as const
              : 'file' as const,
      });
      const base = buildSidebarNavItems(
        sidebarFolderRows.value,
        (folderId) => [
          ...(itemsById.get(folderId) || []).map((item) => ({
            ...item,
            title: ('title' in item ? item.title : '') || ('name' in item ? (item as { name?: string }).name : '') || t('untitled'),
          })),
          ...(sidebarDriveFiles.files[folderId] || []).map(mapDriveFile),
        ],
        SIDEBAR_FOLDER_CHILD_LIMIT,
        (folderId) => (itemsById.get(folderId)?.length || 0) + (folderFiles.counts[folderId] ?? 0),
      );
      const rootResources: FolderItem[] = [
        ...unfiledCanvases.value,
        ...unfiledHtmlDocuments.value,
        ...unfiledTextDocuments.value,
        ...unfiledInteractiveTemplateItems.value,
      ];
      const rootDriveList = homeRootDriveFiles.value.length
        ? homeRootDriveFiles.value
        : (sidebarDriveFiles.files.root || []);
      const rootEntries: DashboardFileNavItem[] = [
        ...rootResources.map((item) => ({
          kind: 'file' as const,
          key: `root/${item.type}:${item.id}`,
          id: item.id,
          folderId: 'root',
          type: item.type,
          templateType: item.type === 'interactive-template' ? item.templateType : undefined,
          title: ('title' in item ? item.title : '') || ('name' in item ? (item as { name?: string }).name : '') || t('untitled'),
          depth: 0,
        })),
        ...rootDriveList.map((file) => {
          const mapped = mapDriveFile(file);
          return {
            kind: 'file' as const,
            key: `root/drive-file:${file.id}`,
            id: file.id,
            folderId: 'root',
            type: 'drive-file' as const,
            fileKind: mapped.fileKind,
            title: mapped.title,
            depth: 0,
          };
        }),
      ];
      const cappedRoot = rootEntries.slice(0, SIDEBAR_FOLDER_CHILD_LIMIT);
      const overflowRoot = Math.max(0, rootEntries.length - cappedRoot.length);
      if (overflowRoot > 0) {
        return [
          ...base,
          ...cappedRoot,
          { kind: 'more' as const, key: 'more:root', folderId: 'root', count: overflowRoot, depth: 0 },
        ];
      }
      return [...base, ...cappedRoot];
    });
    const openSidebarFile = async (file: DashboardFileNavItem) => {
      if (file.type === 'drive-file' && (file.fileKind === 'image' || file.fileKind === 'video')) {
        mobileSidebarOpen.value = false;
        const pool = file.folderId === 'root'
          ? (homeRootDriveFiles.value.length ? homeRootDriveFiles.value : (sidebarDriveFiles.files.root || []))
          : (activeSection.value.kind === 'folder' && activeFolder.value?.id === file.folderId && folderDriveFiles.value.length
            ? folderDriveFiles.value
            : (sidebarDriveFiles.files[file.folderId] || []));
        const mediaSiblings = pool.filter(isDriveMedia);
        const matchIdx = mediaSiblings.findIndex((f) => f.id === file.id);
        if (mediaSiblings.length && matchIdx >= 0) {
          openDriveMediaList(mediaSiblings, matchIdx);
        } else {
          const fallbackItem = driveViewerItem({
            id: file.id,
            name: file.title || t('untitled'),
            kind: file.fileKind === 'video' ? 'video' : 'photo',
            folderId: file.folderId === 'root' ? null : file.folderId,
          });
          showDriveMedia([fallbackItem]);
        }
        return;
      }
      if (file.type === 'drive-file' && (file.fileKind === 'markdown' || isMarkdownFile({ name: file.title }))) {
        mobileSidebarOpen.value = false;
        const pool = file.folderId === 'root'
          ? (homeRootDriveFiles.value.length ? homeRootDriveFiles.value : (sidebarDriveFiles.files.root || []))
          : (activeSection.value.kind === 'folder' && activeFolder.value?.id === file.folderId && folderDriveFiles.value.length
            ? folderDriveFiles.value
            : (sidebarDriveFiles.files[file.folderId] || []));
        const matched = pool.find((candidate) => candidate.id === file.id);
        openDriveMarkdown({
          id: file.id,
          name: matched?.name || file.title || t('untitled'),
          updatedAt: matched?.updatedAt ?? null,
          folderId: file.folderId === 'root' ? 'root' : file.folderId,
          ownerId: matched?.ownerId ?? (file.folderId === 'root' ? currentUser.value?.id ?? null : null),
          hash: matched?.hash ?? null,
        });
        return;
      }
      if (file.type === 'drive-file') {
        try {
          await openFileByDownload(file.id, file.title);
        } catch (error) {
          await alertDialog({
            title: t('driveDownloadFailedTitle'),
            message: error instanceof Error && error.message ? error.message : t('driveDownloadLinkFailed'),
          });
        }
        return;
      }
      const item = file.folderId === 'root'
        ? [
            ...unfiledCanvases.value,
            ...unfiledHtmlDocuments.value,
            ...unfiledTextDocuments.value,
            ...unfiledInteractiveTemplateItems.value,
          ].find((candidate) => candidate.type === file.type && candidate.id === file.id)
        : folderSummaries.value
            .find((folder) => folder.id === file.folderId)?.items
            .find((candidate) => candidate.type === file.type && candidate.id === file.id);
      const routeId = (item && 'slug' in item && item.slug) || file.id;
      mobileSidebarOpen.value = false;
      if (file.type === 'canvas') openCanvas(routeId);
      else if (file.type === 'html-document') openHtmlDocument(routeId);
      else if (file.type === 'text-document') openTextDocument(routeId);
      else openInteractiveTemplate(file.id);
    };
    const isBusy = computed(() => pendingAction.value.length > 0);
    const allDashboardResources = computed<FolderItem[]>(() => [
      ...allFolderSummaries.value.flatMap((folder) => folder.items),
      ...own.value,
      ...shared.value,
      ...sharedHtmlDocuments.value,
      ...sharedTextDocuments.value,
      ...publicCanvases.value,
      ...publicHtmlDocuments.value,
      ...publicTextDocuments.value,
      ...unfiledCanvases.value,
      ...unfiledHtmlDocuments.value,
      ...unfiledTextDocuments.value,
      ...yandexTextDocuments.value,
      ...unfiledInteractiveTemplateItems.value,
    ]);
    const allRecentResourceItems = computed<RecentResourceItem[]>(() => [
      ...allDashboardResources.value,
    ]);
    /**
     * allDashboardResources includes each folder's own items AND the same
     * canvases/documents again from own/shared/unfiled/public. /resource-
     * folders now returns tags on its nested canvases/htmlDocuments too (a
     * backend fix - it used to omit them, matching only its textDocuments),
     * but this enrichment stays regardless: it's what keeps the client
     * correct against an OLDER backend still running that gap (compatibility
     * during a rolling/independent frontend-backend deploy is exactly the
     * case where the two are out of sync), and it's free - own/shared/
     * allHtmlDocumentsRaw/allTextDocumentsRaw are already loaded for other
     * reasons. Building the lookup keeps whichever copy came LAST for a
     * given id, so listing the tag-complete sources after
     * allRecentResourceItems means anything resolved through this map has
     * its real tags, wherever it came from - own/shared cover every canvas
     * regardless of folder, allHtmlDocumentsRaw/allTextDocumentsRaw do the
     * same for HTML/text documents.
     */
    const dashboardItemsByKey = computed(() => new Map(
      [...allRecentResourceItems.value, ...allHtmlDocumentsRaw.value, ...allTextDocumentsRaw.value]
        .map((item) => [`${item.type}:${item.id}`, item] as const),
    ));
    /**
     * Creating counts as much as opening: the user's own items join Recent at
     * the time they were made, so a new file is there at once, and a user who
     * has opened nothing yet still sees what they made. Only one's own: an
     * item of someone else's is "recent" for them only once opened.
     */
    const createdRecentEntries = computed<RecentHistoryEntry[]>(() => {
      const userId = currentUser.value?.id;
      const entries: RecentHistoryEntry[] = [];
      for (const item of dashboardItemsByKey.value.values()) {
        const mine = item.type === 'interactive-template'
          ? (item as { role?: string }).role === 'owner'
          : Boolean(userId) && item.ownerId === userId;
        if (!mine) continue;
        const raw = item as { createdAt?: string; updatedAt?: string };
        const createdAt = Date.parse(raw.createdAt || raw.updatedAt || '');
        if (!Number.isFinite(createdAt)) continue;
        entries.push({ id: item.id, routeId: ('slug' in item && item.slug) || item.id, type: item.type, title: item.title || '', openedAt: createdAt });
      }
      return entries;
    });
    const recentResources = computed<RecentResource[]>(() => {
      const opened = new Set(recentResourceHistory.value.map((entry) => `${entry.type}:${entry.id}`));
      const history = [
        ...recentResourceHistory.value,
        ...createdRecentEntries.value.filter((entry) => !opened.has(`${entry.type}:${entry.id}`)),
      ].sort((a, b) => b.openedAt - a.openedAt).slice(0, RECENT_RESOURCES_LIMIT);
      return history.flatMap((recent) => {
        const item = dashboardItemsByKey.value.get(`${recent.type}:${recent.id}`);
        if (!item) return [];
        return [{
          ...recent,
          title: item.title || recent.title,
          routeId: ('slug' in item && item.slug) || item.id,
          tags: item.tags || [],
          folder: ('folder' in item && item.folder) || '',
          templateType: item.type === 'interactive-template' ? item.templateType : undefined,
          // The card's picture is versioned by the resource's own last change.
          updatedAt: ('updatedAt' in item && item.updatedAt) ? String(item.updatedAt) : null,
        }];
      });
    });

    /**
     * Recent, same as a folder's own contents, run through contentFilter +
     * selectedTags + searchQuery via matchesFolderItem - previously Recent
     * ignored all three entirely, which was the whole "filters don't affect
     * Recent" bug: there was no filtering step here at all, not a broken one.
     */
    const filteredRecentResources = computed(() =>
      recentResources.value.filter((item) => matchesFolderItem(item, item.folder)),
    );

    /**
     * sortMode is shared with folders/public via sortFolderItems, but Recent
     * items have no `updatedAt`/`pinned` - "when opened" is Recent's own
     * notion of recency, so updated-desc/-asc sort by openedAt instead.
     */
    const sortedRecentResources = computed(() => [...filteredRecentResources.value].sort((a, b) => {
      if (sortMode.value === 'title-asc' || sortMode.value === 'title-desc') {
        const result = (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' });
        return sortMode.value === 'title-asc' ? result : -result;
      }
      return sortMode.value === 'updated-asc' ? a.openedAt - b.openedAt : b.openedAt - a.openedAt;
    }));

    /**
     * Columns the feed's card grid has right now (see feed-rows.ts): each
     * section shows whole rows of it before "Show all", not a fixed 4.
     */
    const dashboardShell = ref<HTMLElement | null>(null);
    useDashboardFramePinning();
    const feedColumns = ref(FEED_FALLBACK_COLUMNS);
    let feedResizeObserver: ResizeObserver | null = null;
    let feedResizeRaf: number | null = null;
    let feedPhoneMedia: MediaQueryList | null = null;
    const measureFeedColumns = () => {
      feedColumns.value = feedColumnCount(dashboardShell.value?.clientWidth ?? 0, !!feedPhoneMedia?.matches);
    };
    const scheduleMeasureFeedColumns = () => {
      if (typeof requestAnimationFrame !== 'function') {
        measureFeedColumns();
        return;
      }
      if (feedResizeRaf !== null) cancelAnimationFrame(feedResizeRaf);
      feedResizeRaf = requestAnimationFrame(() => {
        feedResizeRaf = null;
        measureFeedColumns();
      });
    };
    onMounted(() => {
      feedPhoneMedia = typeof window.matchMedia === 'function' ? window.matchMedia(FEED_PHONE_QUERY) : null;
      feedPhoneMedia?.addEventListener?.('change', measureFeedColumns);
      if (typeof ResizeObserver !== 'undefined' && dashboardShell.value) {
        feedResizeObserver = new ResizeObserver(() => scheduleMeasureFeedColumns());
        feedResizeObserver.observe(dashboardShell.value);
      }
      measureFeedColumns();
    });
    onBeforeUnmount(() => {
      feedResizeObserver?.disconnect();
      if (feedResizeRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(feedResizeRaf);
        feedResizeRaf = null;
      }
      feedPhoneMedia?.removeEventListener?.('change', measureFeedColumns);
    });
    const feedLimit = (section: FeedRowSection) => feedSectionLimit(section, feedColumns.value);

    const recentExpanded = ref(false);
    const recentTotal = computed(() => sortedRecentResources.value.length);
    const visibleRecent = computed(() =>
      recentExpanded.value ? sortedRecentResources.value : sortedRecentResources.value.slice(0, feedLimit('recent')),
    );
    const recentShowAllAvailable = computed(() => recentTotal.value > feedLimit('recent'));
    const recentRefreshFailed = computed(() => recentLoadFailed.value || dashboardLoadFailed.value);
    const retryRecent = () => {
      void load({ showLoading: false });
      void loadRecentResources();
    };

    /**
     * HOME AS ONE FEED. Shared / Interactive / Public render on Home too,
     * below Recent and Folders, as the SAME blocks their own sections use,
     * capped at whole rows of cards (feedLimit); "Show all N" unfolds the
     * rest in place.
     * A signed-in user never leaves the feed for a page of one section: the
     * sections stay on it even when empty (or emptied by the filters, with a
     * note saying so), so the sidebar always has somewhere to scroll to.
     */
    const publicPageEnabled = import.meta.env.VITE_QSPACE_PUBLIC_PAGE_ENABLED === '1';
    const isHomeFeed = computed(() => isLoggedIn && activeSection.value.kind === 'recent');
    /** «Доступные мне» as the unified feed (flag on); the Home feed keeps its own block. */
    const showSharedMountsFeed = computed(() => isSharedMountsEnabled() && activeSection.value.kind === 'shared');
    type ExpandableFeedSection = 'shared' | 'interactive' | 'public';
    const expandedFeedSections = ref<ExpandableFeedSection[]>([]);
    const isFeedSectionExpanded = (section: ExpandableFeedSection) => expandedFeedSections.value.includes(section);
    /** Unfold / fold a feed block, its grid easing to the new height. */
    const animateFeedGrid = (selector: string, collapsing: boolean, limit: number, change: () => void) => {
      const grid = dashboardShell.value?.querySelector<HTMLElement>(selector);
      void animateHeight(grid, change, collapsing && grid ? { collapseTo: heightOfFirstChildren(grid, limit) } : {});
    };
    const toggleFeedSectionExpanded = (section: ExpandableFeedSection) => {
      const collapsing = isFeedSectionExpanded(section);
      animateFeedGrid(`[data-feed-grid="${section}"]`, collapsing, feedLimit(section) + (section === 'shared' ? sharedFolderTiles.value.length : 0), () => {
        expandedFeedSections.value = collapsing
          ? expandedFeedSections.value.filter((item) => item !== section)
          : [...expandedFeedSections.value, section];
      });
    };
    const feedItems = <T,>(items: T[], section: ExpandableFeedSection): T[] => (
      isHomeFeed.value && !isFeedSectionExpanded(section) ? items.slice(0, feedLimit(section)) : items
    );
    /** The home feed's Spaces tiles: Yandex Disk (when enabled) and the user's shared spaces, narrowed by the search like the folders. */
    const { spaces: allSpaces } = useSpaces();
    const { status: yandexStatus, load: loadYandexStatus, noteError: noteYandexError } = useYandexDisk();
    const yandexConnected = computed(() => Boolean(yandexStatus.value?.connected && yandexStatus.value?.enabled !== false));
    const yandexAccountLabel = computed(() => {
      if (!yandexStatus.value?.connected) return '';
      return yandexStatus.value.displayName || yandexStatus.value.email || yandexStatus.value.login || '';
    });
    const showYandexSpaceTile = computed(() => {
      if (!yandexStatus.value?.enabled) return false;
      const needle = searchQuery.value.trim().toLocaleLowerCase();
      if (!needle) return true;
      const haystacks = [
        t('yandexDisk'),
        yandexAccountLabel.value,
        yandexStatus.value.email ?? '',
        yandexStatus.value.login ?? '',
      ];
      return haystacks.some((text) => text.toLocaleLowerCase().includes(needle));
    });
    const spaceTiles = computed(() => {
      const needle = searchQuery.value.trim().toLocaleLowerCase();
      return needle ? allSpaces.value.filter((space) => space.name.toLocaleLowerCase().includes(needle)) : allSpaces.value;
    });
    const feedNavSections = computed<FeedSection[]>(() => {
      if (!isHomeFeed.value) return [];
      const sections: FeedSection[] = ['recent'];
      if (recentFolderTiles.value.length) sections.push('folders');
      if (spaceTiles.value.length) sections.push('spaces');
      sections.push('shared', 'interactive');
      if (showPublicSection.value && !publicPageEnabled) sections.push('public');
      return sections;
    });
    const { activeFeedSection, scrollToFeedSection } = useDashboardFeedScrollSpy(feedNavSections);

    /**
     * The header never scrolls away. Only `.app-main` scrolls; the frame
     * around it (the page, .app-layout, the shells) is overflow: hidden, but
     * a browser still scrolls such a box itself: a phone does when the
     * keyboard opens for an input (iOS Safari leaves the page scrolled after
     * it closes), and focus() / scrollIntoView() scroll every ancestor. The
     * header then sat above the screen with nothing to drag it back by.
     * Whatever scrolls the frame, it goes back to the top.
     */
    const toggleRecentExpanded = () => {
      const collapsing = recentExpanded.value;
      animateFeedGrid('[data-recent-layout]', collapsing, feedLimit('recent'), () => {
        recentExpanded.value = !collapsing;
      });
    };

    const actionLabel = (action: string, idleLabel: string) =>
      pendingAction.value === action ? 'Saving...' : idleLabel;

    const load = async ({ showLoading = !own.value.length && !publicCanvases.value.length && !ownResourceFolders.value.length } = {}) => {
      const revision = accessRevision.value;
      if (showLoading) loading.value = true;
      isRefreshing.value = true;
      try {
        const res = await canvas.list();
        if (revision !== accessRevision.value) return;
        if (isLoggedIn) {
          const folders = await resourceFolders.list();
          if (revision !== accessRevision.value) return;
          ownResourceFolders.value = folders.own.map(normalizeResourceFolder);
          sharedResourceFolders.value = folders.shared.map(normalizeResourceFolder);
          refreshFolderFileCounts();
          const folderDocumentIds = new Set(
            [...ownResourceFolders.value, ...sharedResourceFolders.value].flatMap((folder) =>
              (folder.items?.htmlDocuments || []).map((document: any) => document.id),
            ),
          );
          const folderTextDocumentIds = new Set(
            [...ownResourceFolders.value, ...sharedResourceFolders.value].flatMap((folder) =>
              (folder.items?.textDocuments || []).map((document: any) => document.id),
            ),
          );
          const legacyState = await htmlDocuments.list();
          if (revision !== accessRevision.value) return;
          allHtmlDocumentsRaw.value = (legacyState.documents || []).map((document: any) => normalizeHtmlDocument(document));
          unfiledHtmlDocuments.value = allHtmlDocumentsRaw.value
            .filter((document) => document.ownerId === currentUser.value?.id)
            .filter((document) => !folderDocumentIds.has(document.id));
          sharedHtmlDocuments.value = allHtmlDocumentsRaw.value
            .filter((document) => document.ownerId !== currentUser.value?.id)
            .filter((document) => document.visibility !== 'public')
            .filter((document) => !folderDocumentIds.has(document.id));
          const textState = await textDocuments.list();
          if (revision !== accessRevision.value) return;
          allTextDocumentsRaw.value = (textState.documents || []).map((document: any) => normalizeTextDocument(document));
          unfiledTextDocuments.value = allTextDocumentsRaw.value
            .filter((document) => document.ownerId === currentUser.value?.id)
            .filter((document) => !folderTextDocumentIds.has(document.id))
            .filter((document) => !document.externalSource);
          yandexTextDocuments.value = allTextDocumentsRaw.value.filter((document) => document.externalSource);
          sharedTextDocuments.value = allTextDocumentsRaw.value
            .filter((document) => document.ownerId !== currentUser.value?.id)
            .filter((document) => document.visibility !== 'public')
            .filter((document) => !folderTextDocumentIds.has(document.id));
          const templateState = await interactiveTemplates.list();
          if (revision !== accessRevision.value) return;
          const templates = [...(templateState.templates || []), ...(templateState.own || []), ...(templateState.shared || [])];
          interactiveTemplateItems.value = [...new Map(templates.map((item) => [item.id, item])).values()];
        }
        own.value = res.own.map((c: any) => normalizeCanvas(c, true));
        unfiledCanvases.value = own.value.filter((canvasRecord) => !canvasRecord.folderId || !ownResourceFolders.value.some((folder) => folder.id === canvasRecord.folderId));
        if (isLoggedIn) {
          const visibleFolderCanvasIds = new Set(
            [...ownResourceFolders.value, ...sharedResourceFolders.value].flatMap((folder) =>
              (folder.items?.canvases || []).map((canvasItem: any) => canvasItem.id),
            ),
          );
          unfiledCanvases.value = own.value.filter((canvasRecord) => !visibleFolderCanvasIds.has(canvasRecord.id));
        }
        shared.value = res.shared.map((c: any) => normalizeCanvas(c, false));
        publicCanvases.value = (res.public || []).map((c: any) => normalizeCanvas(c, false));
        const publicDocuments = await htmlDocuments.publicList();
        if (revision !== accessRevision.value) return;
        publicHtmlDocuments.value = (publicDocuments.documents || []).map((document: any) => normalizeHtmlDocument(document));
        const publicDocs = await textDocuments.publicList();
        if (revision !== accessRevision.value) return;
        publicTextDocuments.value = (publicDocs.documents || []).map((document: any) => normalizeTextDocument(document));
        const incoming = isLoggedIn ? await accessRequests.incoming() : [];
        if (revision !== accessRevision.value) return;
        incomingRequests.value = incoming;
        if (isLoggedIn) {
          const tagList = await tags.list();
          if (revision !== accessRevision.value) return;
          sharedResourceTags.value = tagList.tags.map(({ name, color }) => ({ name, color }));
          void refreshAlbumMemberships();
        }
        const availableFolders = new Set(ownResourceFolders.value.map((folder) => folder.id));
        // Drop collapse flags for folders that no longer exist; everything else
        // stays expanded by default.
        collapsedFolderIds.value = collapsedFolderIds.value.filter((id) => availableFolders.has(id));
        const knownFolders = new Set(allResourceFolders.value.map((folder) => folder.id));
        expandedTreeIds.value = expandedTreeIds.value.filter((id) => knownFolders.has(id));
        foldersLoaded = true;
        const waiting = takePendingPath();
        if (waiting) await applyHierarchicalRoute(waiting, { allowHubLookup: true, foldersAreFresh: true });
        if (revision !== accessRevision.value) return;
        restoreSelectedFolder();
        writeDashboardCache();
        dashboardLoadFailed.value = false;
      } catch (error) {
        if (revision !== accessRevision.value) return;
        dashboardLoadFailed.value = true;
        if (showLoading) setFeedback('error', error instanceof Error ? error.message : 'Failed to load dashboard');
      } finally {
        if (revision === accessRevision.value) {
          if (showLoading) loading.value = false;
          isRefreshing.value = false;
        }
      }
    };

    const resetDashboardPull = () => {
      dashboardPullStartY = null;
      dashboardPullHapticFired = false;
      dashboardPullDistance.value = 0;
    };

    const onDashboardPullStart = (event: TouchEvent) => {
      if (
        !isNativeDashboard
        || isRefreshing.value
        || loading.value
        || resourceDrag.value
        || event.touches.length !== 1
        || filesPinch.isPinching.value
        || drawerSwipe.isDragging.value
        || activeSection.value.kind === 'gallery'
        // A reload of the dashboard brings nothing new to a link.
        || activeSection.value.kind === 'link'
      ) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('.dashboard-modal-backdrop, input, textarea, select, [contenteditable="true"]')) return;
      if ((dashboardMain.value?.scrollTop || 0) > 0) return;
      // An open folder scrolls its own nested body (.folder-manager-body),
      // separate from dashboardMain - without this check, scrolling up
      // inside a folder that isn't at ITS OWN top reads as "page at top"
      // and wrongly starts a pull-to-refresh instead.
      if ((activeFolderBody.value?.scrollTop || 0) > 0) return;
      const point = event.touches[0];
      if (!point) return;
      if (typeof point.clientX === 'number' && point.clientX <= 24) return;
      dashboardPullStartY = point.clientY;
      dashboardPullHapticFired = false;
    };

    const onDashboardPullMove = (event: TouchEvent) => {
      if (event.touches.length !== 1 || filesPinch.isPinching.value || drawerSwipe.isDragging.value) {
        if (dashboardPullStartY !== null) resetDashboardPull();
        return;
      }
      if (dashboardPullStartY === null || !isNativeDashboard || resourceDrag.value?.active) return;
      const point = event.touches[0];
      if (!point) return;
      const distance = point.clientY - dashboardPullStartY;
      if (distance <= 0) {
        dashboardPullDistance.value = 0;
        return;
      }
      if ((dashboardMain.value?.scrollTop || 0) > 0) {
        resetDashboardPull();
        return;
      }
      if ((activeFolderBody.value?.scrollTop || 0) > 0) {
        resetDashboardPull();
        return;
      }
      const damped = Math.min(Math.pow(distance, 0.78), DASHBOARD_PULL_THRESHOLD + 40);
      dashboardPullDistance.value = damped;
      if (damped >= DASHBOARD_PULL_THRESHOLD && !dashboardPullHapticFired) {
        dashboardPullHapticFired = true;
        emitQSpaceHaptic('confirm');
      }
      // Prevent the native elastic overscroll only while this dashboard gesture
      // is active, leaving ordinary scrolling and card dragging unchanged.
      event.preventDefault();
    };

    const onDashboardPullEnd = () => {
      const shouldRefresh = dashboardPullDistance.value >= DASHBOARD_PULL_THRESHOLD && !isRefreshing.value;
      resetDashboardPull();
      if (shouldRefresh) {
        void load({ showLoading: false });
        void loadRecentResources();
      }
    };

    /** Just created: into Recent now, from what the server answered. */
    const rememberCreatedResource = (type: RecentResourceType, record: { id: string; slug?: string | null; title?: string | null }) => {
      const recent: RecentHistoryEntry = { id: record.id, routeId: record.slug || record.id, type, title: record.title || '', openedAt: Date.now() };
      recentResourceHistory.value = [recent, ...recentResourceHistory.value.filter((entry) => !(entry.type === type && entry.id === record.id))].slice(0, RECENT_RESOURCES_LIMIT);
      markResourceOpened(type, record.id);
    };
    const rememberRecentResource = (
      type: RecentResourceType,
      routeId: string,
      options?: { skipServerMark?: boolean },
    ) => {
      recordDashboardReturnOrigin();
      const item = allRecentResourceItems.value.find((resource) => resource.type === type && (resource.id === routeId || ('slug' in resource && resource.slug === routeId)));
      // Recent and favorite tiles can also come from raw documents outside the folder lists.
      const rawDocs = type === 'text-document' ? allTextDocumentsRaw.value
        : type === 'html-document' ? allHtmlDocumentsRaw.value : [];
      recordFileOpen(type, item?.id ?? rawDocs.find(doc => doc.slug === routeId)?.id ?? routeId);
      if (!item) return;
      const recent: RecentHistoryEntry = { id: item.id, routeId: ('slug' in item && item.slug) || item.id, type, title: item.title || '', openedAt: Date.now() };
      recentResourceHistory.value = [recent, ...recentResourceHistory.value.filter((entry) => !(entry.type === recent.type && entry.id === recent.id))].slice(0, RECENT_RESOURCES_LIMIT);
      if (!options?.skipServerMark) {
        markResourceOpened(type, item.id);
      }
    };

    const openCanvas = (id: string) => {
      rememberRecentResource('canvas', id);
      recordDashboardReturnOrigin();
      router.push(buildResourcePath('canvas', id));
    };

    const openInteractiveTemplate = (id: string) => {
      rememberRecentResource('interactive-template', id);
      recordDashboardReturnOrigin();
      router.push({ name: 'interactive-template', params: { id } });
    };

    const openCanvasFromCard = (id: string) => {
      if (suppressNextCardClick.value) {
        suppressNextCardClick.value = false;
        return;
      }
      openCanvas(id);
    };

    const openHtmlDocument = (id: string) => {
      rememberRecentResource('html-document', id);
      recordDashboardReturnOrigin();
      router.push(buildResourcePath('html-document', id));
    };

    const openHtmlDocumentFromCard = (id: string) => {
      if (suppressNextCardClick.value) {
        suppressNextCardClick.value = false;
        return;
      }
      openHtmlDocument(id);
    };

    const openTextDocument = (id: string) => {
      rememberRecentResource('text-document', id);
      recordDashboardReturnOrigin();
      const curPath = currentRoutePath();
      if (curPath === '/files' || curPath.startsWith('/files/')) {
        const docMeta = allTextDocumentsRaw.value.find((doc) => doc.id === id || doc.slug === id)
          || unfiledTextDocuments.value.find((doc) => doc.id === id || doc.slug === id)
          || activeFolder.value?.items.find(
            (item): item is TextDocumentRecord =>
              item.type === 'text-document' && (item.id === id || item.slug === id),
          );
        const targetFolderId = docMeta?.folderId ?? (activeSection.value.kind === 'folder' ? activeFolder.value?.id ?? null : null);
        if (docMeta?.title || targetFolderId) {
          const folderSegs = targetFolderId ? buildFolderPathSegments(targetFolderId, allResourceFolders.value) : [];
          const mdPath = buildFilesMarkdownPath(folderSegs, docMeta?.title || id);
          rememberHierarchicalDoc(mdPath, {
            docId: docMeta?.id || id,
            slug: docMeta?.slug ?? null,
            folderId: targetFolderId,
            name: docMeta?.title || id,
          });
          router.push(mdPath);
          return;
        }
      }
      router.push({ name: 'text-document', params: { id } });
    };

    const openRecentResource = (item: RecentResource) => {
      if (item.type === 'canvas') openCanvas(item.routeId);
      else if (item.type === 'html-document') openHtmlDocument(item.routeId);
      else if (item.type === 'text-document') openTextDocument(item.routeId);
      else openInteractiveTemplate(item.routeId);
    };
    // Same format as every other card's date ("Oct 13, 05:15 PM"), not a
    // numeric "11/05, 10:15 PM" of its own.
    const formatRecentOpenedAt = (openedAt: number) => new Date(openedAt).toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
    const refreshOverflowIndicators = () => {
      void nextTick(() => {
        const tagsList = tagFilterList.value;
        hasTagOverflow.value = Boolean(tagsList && tagsList.scrollWidth > tagsList.clientWidth + 2);
        recomputeMobileTagFit();
      });
    };
    watch([allTagNames, activeFolder, selectedTags], refreshOverflowIndicators, { flush: 'post' });

    const openTextDocumentFromCard = (id: string) => {
      if (suppressNextCardClick.value) {
        suppressNextCardClick.value = false;
        return;
      }
      openTextDocument(id);
    };

    /**
     * Where a new item goes: the folder asked for (a folder's own menu), else
     * the New menu's "Create in" choice - which defaults to the folder you
     * are in - else Unsorted, as before.
     */
    const newItemFolderId = ref('');
    const newItemFolderOptions = computed(() => folderOptions.value.filter((option) => !isTechnicalFolder(option)));
    const resolveCreateFolderId = async (explicitFolderId?: unknown) => {
      if (typeof explicitFolderId === 'string' && explicitFolderId) return explicitFolderId;
      if (newItemFolderId.value && ownResourceFolders.value.some((f) => f.id === newItemFolderId.value)) return newItemFolderId.value;
      return (await ensureFolderByName('Unsorted'))?.id;
    };

    // `folderId` is optional; a click handler may pass its event instead.
    const createCanvas = async (folderId?: unknown, title?: string) => {
      openControlMenu.value = '';
      const resolvedTitle = title ?? t('untitled');
      const targetFolderId = await resolveCreateFolderId(folderId);
      const c = await runAction('create-canvas', () => canvas.create(resolvedTitle, undefined, targetFolderId), t('canvasCreated'));
      if (!c) return;
      rememberCreatedResource('canvas', c);
      recordDashboardReturnOrigin();
      router.push(buildResourcePath('canvas', c.id));
    };

    const createHtmlDocument = async (folderId?: unknown, title?: string) => {
      openControlMenu.value = '';
      const resolvedTitle = title ?? t('untitledHtml');
      const targetFolderId = await resolveCreateFolderId(folderId);
      // The page starts with its name as the heading.
      const heading = resolvedTitle.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const doc = await runAction(
        'create-html-document',
        () => htmlDocuments.create({ title: resolvedTitle, html: `<main><h1>${heading}</h1></main>`, folderId: targetFolderId }),
        t('htmlDocumentCreated'),
      );
      if (!doc) return;
      rememberCreatedResource('html-document', doc);
      recordDashboardReturnOrigin();
      router.push(buildResourcePath('html-document', doc.id));
    };

    const createTextDocument = async (folderId?: unknown, title?: string) => {
      openControlMenu.value = '';
      const resolvedTitle = title ?? t('untitledDocument');
      const targetFolderId = await resolveCreateFolderId(folderId);
      const doc = await runAction(
        'create-text-document',
        () => textDocuments.create({ title: resolvedTitle, folderId: targetFolderId }),
        t('documentCreated'),
      );
      if (!doc) return;
      rememberCreatedResource('text-document', doc);
      openTextDocument(doc.id);
    };

    const interactiveTemplateTypeLabel = (templateType: InteractiveTemplate['templateType']) =>
      templateType === 'trello-board' ? 'Канбан-доска' : templateType === 'wishlist' ? t('templateWishlist') : 'D&D персонаж';

    // `imported` is a character read from a file: the sheet is created already filled in.
    const createInteractiveTemplate = async (templateType: InteractiveTemplate['templateType'] = 'dnd-character', imported?: CharacterImport) => {
      openControlMenu.value = '';
      templatePickerOpen.value = false;
      const isBoard = templateType === 'trello-board';
      const isWishlist = templateType === 'wishlist';
      const template = await runAction(
        'create-interactive-template',
        () => interactiveTemplates.create(imported
          ? { templateType, title: imported.title, data: imported.data as unknown as Record<string, unknown> }
          : { templateType, title: isBoard ? '' : isWishlist ? t('wishlistDefaultTitle') : 'Новый персонаж' }),
        imported ? 'Персонаж импортирован' : isBoard ? 'Канбан-доска создана' : isWishlist ? t('wishlistCreated') : 'Шаблон персонажа создан',
      );
      if (!template) return;
      const folderId = templateFolderId.value;
      templateFolderId.value = null;
      if (folderId) await resourceFolders.move(folderId, 'interactive-template', template.id);
      interactiveTemplateItems.value = [{ ...template, role: 'owner' }, ...interactiveTemplateItems.value];
      rememberCreatedResource('interactive-template', template);
      openInteractiveTemplate(template.id);
    };

    // Куда положить новый шаблон: папка из «+» папки или место создания из меню «Новое».
    const templateFolderId = ref<string | null>(null);
    const openInteractiveTemplatePicker = (folderId?: unknown) => {
      templateFolderId.value =
        typeof folderId === 'string' && folderId
          ? folderId
          : newItemFolderId.value && ownResourceFolders.value.some((f) => f.id === newItemFolderId.value)
            ? newItemFolderId.value
            : null;
      openControlMenu.value = '';
      templatePickerOpen.value = true;
    };
    const closeInteractiveTemplatePicker = () => { templatePickerOpen.value = false; };
    const importCharacter = (imported: CharacterImport) => createInteractiveTemplate('dnd-character', imported);

    const deleteInteractiveTemplate = async (template: InteractiveTemplate) => {
      if (!(await confirmDelete('deleteTemplateTitle', template.title))) return;
      const feedback = prepareDeleteFeedback('interactive-template:' + template.id);
      await runAction('delete-interactive-template', () => interactiveTemplates.delete(template.id), 'Шаблон удалён');
      feedback();
      forgetResourceTab('template', template.id);
      interactiveTemplateItems.value = interactiveTemplateItems.value.filter((item) => item.id !== template.id);
      await load({ showLoading: false });
    };

    const openCreateGroupModal = () => {
      closeCardMenu();
      openControlMenu.value = '';
      folderModal.value = {
        open: true,
        resourceId: '',
        resourceType: 'canvas',
        folderId: '',
        value: '',
      };
    };

    const openMoveFolderModal = (c: CanvasRecord) => {
      openUnifiedMoveModal({
        sourceOrigin: 'qspace',
        resources: [{ type: 'canvas', id: c.id, folderId: c.folderId ?? null }],
        fileIds: [],
        folderIds: [],
        yandexPaths: [],
        initialQspaceFolderId: c.folderId ?? null,
      });
    };

    const openMoveHtmlFolderModal = (doc: HtmlDocumentRecord) => {
      openUnifiedMoveModal({
        sourceOrigin: 'qspace',
        resources: [{ type: 'html-document', id: doc.id, folderId: doc.folderId ?? null }],
        fileIds: [],
        folderIds: [],
        yandexPaths: [],
        initialQspaceFolderId: doc.folderId ?? null,
      });
    };

    const openMoveTextDocumentFolderModal = (doc: TextDocumentRecord) => {
      openUnifiedMoveModal({
        sourceOrigin: 'qspace',
        resources: [{ type: 'text-document', id: doc.id, folderId: doc.folderId ?? null }],
        fileIds: [],
        folderIds: [],
        yandexPaths: [],
        initialQspaceFolderId: doc.folderId ?? null,
      });
    };

    const openMoveInteractiveTemplateFolderModal = (template: InteractiveTemplate) => {
      openUnifiedMoveModal({
        sourceOrigin: 'qspace',
        resources: [{ type: 'interactive-template', id: template.id, folderId: template.folderId ?? null }],
        fileIds: [],
        folderIds: [],
        yandexPaths: [],
        initialQspaceFolderId: template.folderId ?? null,
      });
    };

    const openMoveResourceFolderModal = (item: FolderItem) => {
      if (item.type === 'canvas') return openMoveFolderModal(item);
      if (item.type === 'html-document') return openMoveHtmlFolderModal(item);
      if (item.type === 'text-document') return openMoveTextDocumentFolderModal(item);
      return openMoveInteractiveTemplateFolderModal(item);
    };

    const closeFolderModal = () => {
      folderModal.value = { open: false, resourceId: '', resourceType: 'canvas', folderId: '', value: '' };
      draggingResourceFolderId.value = null;
    };

    const ensureFolderByName = async (name: string) => {
      const normalizedName = name.trim() || 'Unsorted';
      const existing = ownResourceFolders.value.find((folder) => folder.name.toLowerCase() === normalizedName.toLowerCase());
      if (existing) return existing;
      return runAction('create-folder', () => resourceFolders.create(normalizedName), t('folderCreatedNamed').replace('{name}', normalizedName));
    };

    const runBulkMoveWithJournal = async (targetFolderName: string, ops: Array<() => Promise<unknown>>) => {
      const total = ops.length;
      if (!total) return;
      let done = 0;
      let cancelled = false;
      let taskId = '';
      const detail = () => `${targetFolderName} · ${t('activityJournalBulkProgress').replace('{done}', String(done)).replace('{total}', String(total))}`;
      taskId = activityJournal.startTask({
        kind: 'bulk',
        title: t('activityJournalBulkMoveTitle').replace('{n}', String(total)),
        detail: detail(),
        progress: 0,
        cancellable: true,
        cancel: () => {
          cancelled = true;
          if (taskId) activityJournal.cancelTask(taskId);
        },
      });
      try {
        await runAction('move-folder', async () => {
          for (const op of ops) {
            if (cancelled) break;
            await op();
            done += 1;
            if (!cancelled) {
              activityJournal.updateTask(taskId, {
                progress: Math.round((done / total) * 100),
                detail: detail(),
              });
            }
          }
        });
        if (!cancelled) {
          setFeedback('success', t('bulkMovedTo').replace('{folder}', targetFolderName).replace('{n}', String(total)));
          activityJournal.completeTask(taskId, detail());
        }
      } catch (error) {
        if (!cancelled) {
          const msg = error instanceof Error && error.message ? error.message : undefined;
          activityJournal.failTask(taskId, msg);
        }
        throw error;
      }
    };

    const saveFolderModal = async () => {
      const folderName = folderModal.value.value.trim();
      const targetFolder = folderModal.value.folderId
        ? ownResourceFolders.value.find((folder) => folder.id === folderModal.value.folderId)
        : await ensureFolderByName(folderName);
      if (!targetFolder) return;
      if (folderModal.value.bulk?.length) {
        const spaceItems = selectedSpaceItemsOf(folderModal.value.bulk);
        if (spaceItems.length) {
          const { movable } = partitionMovableSpaceItems(spaceItems, activeSpace.value?.role, currentUser.value?.id || '');
          if (!movable.length) {
            closeFolderModal();
            return;
          }
          const docItemsToMove = movable
            .filter((item) => item.kind !== 'file' && item.id)
            .filter((item) => dashboardItemsByKey.value.get(`${toFolderResourceType(item.kind)}:${item.id}`)?.folderId !== targetFolder.id);
          const fileItemsToMove = movable.filter((item) => item.kind === 'file' && item.id);
          let moved = false;
          const moveOps: Array<() => Promise<unknown>> = [
            ...docItemsToMove.map((item) => () => resourceFolders.move(targetFolder.id, toFolderResourceType(item.kind), item.id!)),
            ...fileItemsToMove.map((item) => () => driveApi.moveFile(item.id!, targetFolder.id)),
          ];
          try {
            await runBulkMoveWithJournal(targetFolder.name, moveOps);
            moved = true;
          } catch {
            // runAction already displayed the error toast.
          }
          if (!moved) {
            await Promise.all([load(), spaceView.value?.reload()]);
            return;
          }
          closeFolderModal();
          clearSelection();
          if (fileItemsToMove.length) {
            folderFilesRefreshKey.value += 1;
            refreshFolderFileCounts();
          }
          await Promise.all([load(), spaceView.value?.reload(), loadSpaces(true)]);
          return;
        }
        const items = selectedItemsOf(folderModal.value.bulk).filter((item) => item.folderId !== targetFolder.id);
        const driveFiles = selectedDriveFilesOf(folderModal.value.bulk).filter((file) => file.folderId !== targetFolder.id);
        const moveOps: Array<() => Promise<unknown>> = [
          ...items.map((item) => () => resourceFolders.move(targetFolder.id, item.type, item.id)),
          ...driveFiles.map((file) => () => driveApi.moveFile(file.id, targetFolder.id)),
        ];
        await runBulkMoveWithJournal(targetFolder.name, moveOps);
        closeFolderModal();
        clearSelection();
        if (driveFiles.length) {
          folderFilesRefreshKey.value += 1;
          refreshFolderFileCounts();
        }
        await load();
        return;
      }
      if (!folderModal.value.resourceId) {
        closeFolderModal();
        await load();
        return;
      }
      await runAction(
        'move-folder',
        () => resourceFolders.move(targetFolder.id, folderModal.value.resourceType, folderModal.value.resourceId),
        t('movedToFolderNamed').replace('{folder}', targetFolder.name),
      );
      closeFolderModal();
      await load();
      galleryViewRef.value?.refresh?.({ clearSelection: false, invalidateFolders: true });
      gallerySidebarRef.value?.invalidateFolderFilesCache?.();
    };

    const moveResourceLocally = (resourceId: string, resourceType: FolderItem['type'], targetFolder: FolderSummary) => {
      let movedItem: any | null = null;
      const sourceFolders = [...ownResourceFolders.value, ...sharedResourceFolders.value];
      for (const folder of sourceFolders) {
        const list = resourceType === 'canvas'
          ? folder.items?.canvases || []
          : resourceType === 'html-document'
            ? folder.items?.htmlDocuments || []
            : folder.items?.textDocuments || [];
        const index = list.findIndex((item) => item.id === resourceId);
        if (index >= 0) {
          [movedItem] = list.splice(index, 1);
          if (resourceType === 'canvas') {
            folder.canvasCount = list.length;
          } else if (resourceType === 'html-document') {
            folder.htmlDocumentCount = list.length;
          } else {
            folder.textDocumentCount = list.length;
          }
          break;
        }
      }
      if (!movedItem) {
        const fallbackItems = resourceType === 'canvas'
          ? unfiledCanvases.value
          : resourceType === 'html-document'
            ? unfiledHtmlDocuments.value
            : unfiledTextDocuments.value;
        const index = fallbackItems.findIndex((item) => item.id === resourceId);
        if (index >= 0) {
          [movedItem] = fallbackItems.splice(index, 1);
        }
      }
      const destination = ownResourceFolders.value.find((folder) => folder.id === targetFolder.id);
      if (!movedItem || !destination?.items) return null;
      const nextItem = {
        ...movedItem,
        folderId: destination.id,
      };
      if (resourceType === 'canvas') {
        nextItem.folder = destination.name;
        destination.items.canvases = [nextItem, ...(destination.items.canvases || [])];
        destination.canvasCount = destination.items.canvases.length;
        const ownCanvas = own.value.find((item) => item.id === resourceId);
        if (ownCanvas) {
          ownCanvas.folderId = destination.id;
          ownCanvas.folder = destination.name;
        }
      } else if (resourceType === 'html-document') {
        destination.items.htmlDocuments = [nextItem, ...(destination.items.htmlDocuments || [])];
        destination.htmlDocumentCount = destination.items.htmlDocuments.length;
      } else {
        destination.items.textDocuments = [nextItem, ...(destination.items.textDocuments || [])];
        destination.textDocumentCount = destination.items.textDocuments.length;
      }
      return nextItem;
    };

    const startCanvasDrag = (event: DragEvent, c: CanvasRecord) => {
      if (isBusy.value) {
        event.preventDefault();
        return;
      }
      closeCardMenu();
      draggingResourceId.value = c.id;
      draggingResourceType.value = 'canvas';
      draggingResourceFolderId.value = c.folderId || null;
      event.dataTransfer?.setData('text/plain', c.id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    };

    const endResourceDrag = () => {
      draggingResourceId.value = '';
      draggingResourceFolderId.value = null;
      dragTargetFolder.value = '';
    };

    const canDropToFolder = (folder: FolderSummary) => {
      return Boolean(
        draggingResourceId.value
        && !isBusy.value
        && folder.role === 'owner'
        && draggingResourceFolderId.value !== folder.id
        && ownResourceFolders.value.some((ownedFolder) => ownedFolder.id === folder.id),
      );
    };

    const findDropFolder = (folderId: string) => {
      return folderSummaries.value.find((folder) => folder.id === folderId && canDropToFolder(folder));
    };

    const resolveSidebarFolder = (folderId: string) =>
      folderSummaries.value.find((folder) => folder.id === folderId) || null;

    const onSidebarFolderDragStart = (event: DragEvent, folderId: string) => {
      const folder = resolveSidebarFolder(folderId);
      if (folder) onFolderDragStart(event, folder);
    };

    const onSidebarFolderDragEnter = (event: DragEvent, folderId: string) => {
      const folder = resolveSidebarFolder(folderId);
      if (folder) onFolderDragEnter(event, folder);
    };

    const onSidebarFolderDragOver = (event: DragEvent, folderId: string) => {
      const folder = resolveSidebarFolder(folderId);
      if (folder) onFolderDragOverEvent(event, folder);
    };

    const onSidebarFolderDragLeave = (_event: DragEvent, folderId: string) => {
      const folder = resolveSidebarFolder(folderId);
      if (folder) onFolderDragLeave(folder);
    };

    const onSidebarFolderDrop = async (event: DragEvent, folderId: string) => {
      const folder = resolveSidebarFolder(folderId);
      if (folder) await onFolderDrop(event, folder);
    };

    const dropResourceToFolder = async (folder: FolderSummary) => {
      const resourceId = draggingResourceId.value;
      const resourceType = draggingResourceType.value;
      const sourceFolderId = draggingResourceFolderId.value;
      const canDrop = canDropToFolder(folder);
      endResourceDrag();
      if (!resourceId || !canDrop) return;
      if (sourceFolderId === folder.id) return;
      const previousOwnFolders = ownResourceFolders.value.map((folder) => ({
        ...folder,
        items: {
          canvases: [...(folder.items?.canvases || [])],
          htmlDocuments: [...(folder.items?.htmlDocuments || [])],
          textDocuments: [...(folder.items?.textDocuments || [])],
        },
      }));
      const previousSharedFolders = sharedResourceFolders.value.map((folder) => ({
        ...folder,
        items: {
          canvases: [...(folder.items?.canvases || [])],
          htmlDocuments: [...(folder.items?.htmlDocuments || [])],
          textDocuments: [...(folder.items?.textDocuments || [])],
        },
      }));
      const previousUnfiledCanvases = [...unfiledCanvases.value];
      const previousUnfiledHtmlDocuments = [...unfiledHtmlDocuments.value];
      const previousUnfiledTextDocuments = [...unfiledTextDocuments.value];
      const previousOwn = own.value.map((item) => ({ ...item }));
      moveResourceLocally(resourceId, resourceType, folder);
      try {
        await runAction('move-folder', () => resourceFolders.move(folder.id, resourceType, resourceId), t('movedToFolderNamed').replace('{folder}', folder.name));
      } catch (error) {
        ownResourceFolders.value = previousOwnFolders;
        sharedResourceFolders.value = previousSharedFolders;
        unfiledCanvases.value = previousUnfiledCanvases;
        unfiledHtmlDocuments.value = previousUnfiledHtmlDocuments;
        unfiledTextDocuments.value = previousUnfiledTextDocuments;
        own.value = previousOwn;
      }
    };

    const {
      folderDragId,
      folderDragOverId,
      canReorderFolder,
      onFolderDragStart,
      onFolderDragEnd,
      onFolderDragEnter,
      onFolderDragOverEvent,
      onFolderDragLeave,
      onFolderDrop,
    } = useDashboardFolderDrag<FolderSummary>({
      ownFolders: ownResourceFolders as unknown as Ref<FolderSummary[]>,
      isBusy,
      isTechnicalFolder: (folder) => isTechnicalFolder(folder),
      canDropResource: canDropToFolder,
      expandTree,
      onResourceDragOver: (folder) => {
        dragTargetFolder.value = folder.id;
        if (folder.hasChildren) expandTree(folder.id);
      },
      onResourceDragLeave: (folder) => {
        if (dragTargetFolder.value === folder.id) dragTargetFolder.value = '';
      },
      dropResourceToFolder,
      reorderFoldersApi: async (ids) => { await resourceFolders.reorder(ids); },
      canMoveFolderInto: (sourceId, targetId) => (
        !isFolderAncestorOrSelf(sourceId, targetId)
        && ownResourceFolders.value.some((f) => f.id === targetId && f.role === 'owner')
      ),
      moveFolderApi: async (sourceId, targetId) => {
        await onDropGroupToFolder(targetId, {
          source: 'tree',
          items: [{ key: `folder:${sourceId}`, id: sourceId, kind: 'folder', folderId: sourceId }],
          keys: [`folder:${sourceId}`],
          count: 1,
        });
      },
      setFeedback,
    });

    const { resourceDrag, startResourceMouseDrag, startResourceTouchDrag } = useDashboardResourceDrag<FolderItem, FolderSummary>({
      draggingResourceId,
      draggingResourceType,
      draggingResourceFolderId,
      dragTargetFolder,
      suppressNextCardClick,
      closeCardMenu: () => closeCardMenu(),
      endResourceDrag,
      findDropFolder,
      dropResourceToFolder,
      expandTree,
      canStart: (item, sourceFolder, target) => (
        !isBusy.value
        && sourceFolder.role === 'owner'
        && ownResourceFolders.value.some((folder) => folder.id === sourceFolder.id)
        && !target?.closest('button,input,a,textarea,select,[contenteditable="true"]')
        && item.id.length > 0
      ),
    });

    const openRenameFolderModal = (folder: FolderSummary) => {
      closeCardMenu();
      renameFolderModal.value = { open: true, folderId: folder.id, sourceName: folder.name, value: folder.name };
    };

    const closeRenameFolderModal = () => {
      renameFolderModal.value = { open: false, folderId: '', sourceName: '', value: '' };
    };

    const saveRenameFolderModal = async () => {
      const nextFolder = renameFolderModal.value.value.trim();
      const currentFolder = renameFolderModal.value.sourceName;
      if (!nextFolder || nextFolder === currentFolder || !renameFolderModal.value.folderId) {
        closeRenameFolderModal();
        return;
      }
      await runAction(
        'rename-folder',
        () => resourceFolders.rename(renameFolderModal.value.folderId, nextFolder),
        t('folderRenamedTo').replace('{name}', nextFolder),
      );
      closeRenameFolderModal();
      await load();
      galleryViewRef.value?.refresh?.({ clearSelection: false, invalidateFolders: true });
      gallerySidebarRef.value?.invalidateFolderFilesCache?.();
    };

    const deleteFolder = async (folder: FolderSummary) => {
      closeCardMenu();
      const confirmed = await confirmDelete('deleteGroupTitle', folder.name, 'deleteGroupNote');
      if (!confirmed) return;
      const feedback = prepareDeleteFeedback('folder:' + folder.id);
      await runAction(
        'delete-folder',
        () => resourceFolders.delete(folder.id),
        t('folderRemovedNamed').replace('{name}', folder.name),
      );
      feedback();
      await load();
      galleryViewRef.value?.refresh?.({ clearSelection: false, invalidateFolders: true });
      gallerySidebarRef.value?.invalidateFolderFilesCache?.();
    };

    const openFolderShareModal = async (folder: FolderSummary) => {
      closeCardMenu();
      openUnifiedShare({
        targetType: 'folder',
        targetId: folder.id,
        title: folder.name,
      });
    };

    const openTagsModal = (item: FolderItem) => {
      closeCardMenu();
      tagsModal.value = {
        open: true,
        resourceId: item.id,
        resourceType: item.type,
        tags: item.tags.length ? item.tags.map((tag) => ({ ...tag })) : [{ id: genTagId(), name: '', color: DEFAULT_TAG_COLOR }],
      };
    };

    const closeTagsModal = () => {
      tagsModal.value = { open: false, resourceId: '', resourceType: 'canvas', tags: [] };
    };

    const addTag = () => {
      tagsModal.value.tags.push({ id: genTagId(), name: '', color: DEFAULT_TAG_COLOR });
    };

    const addSuggestedTag = (tag: ResourceTag) => {
      if (tagsModal.value.tags.some((current) => current.name === tag.name)) return;
      tagsModal.value.tags.push({ id: genTagId(), name: tag.name, color: tag.color });
    };

    const removeTag = (index: number) => {
      tagsModal.value.tags.splice(index, 1);
      if (!tagsModal.value.tags.length) addTag();
    };

    const saveTagsModal = async () => {
      const tags = tagsModal.value.tags
        .map((tag) => ({ name: tag.name.trim().toLowerCase(), color: tag.color }))
        .filter((tag) => tag.name);
      const save = tagsModal.value.resourceType === 'canvas'
        ? () => canvas.update(tagsModal.value.resourceId, { tags })
        : tagsModal.value.resourceType === 'html-document'
          ? () => htmlDocuments.update(tagsModal.value.resourceId, { tags })
          : () => textDocuments.update(tagsModal.value.resourceId, { tags });
      await runAction('save-tags', save, t('tagsSaved'));
      closeTagsModal();
      await load();
    };

    const openTransferModal = (item: FolderItem) => {
      closeCardMenu();
      transferModal.value = { open: true, resourceId: item.id, resourceType: item.type, email: '' };
    };

    const closeTransferModal = () => {
      transferModal.value = { open: false, resourceId: '', resourceType: 'canvas', email: '' };
    };

    const saveTransferModal = async () => {
      const email = transferModal.value.email.trim();
      if (!email) return;
      const transfer = transferModal.value.resourceType === 'canvas'
        ? () => canvas.transferOwnership(transferModal.value.resourceId, email)
        : transferModal.value.resourceType === 'html-document'
          ? () => htmlDocuments.transferOwnership(transferModal.value.resourceId, email)
          : () => textDocuments.transferOwnership(transferModal.value.resourceId, email);
      await runAction('transfer-ownership', transfer, t('ownershipTransferred'));
      closeTransferModal();
      await load();
    };

    const duplicateCanvas = async (canvasRecord: CanvasRecord) => {
      closeCardMenu();
      const title = canvasRecord.title?.trim() || t('untitled');
      await runAction('duplicate-canvas', () => canvas.duplicate(canvasRecord.id), t('duplicatedNamed').replace('{title}', title));
      await load();
    };

    const duplicateHtmlDocument = async (doc: HtmlDocumentRecord) => {
      closeCardMenu();
      const title = doc.title?.trim() || t('untitledHtml');
      await runAction('duplicate-html-document', () => htmlDocuments.duplicate(doc.id), t('duplicatedNamed').replace('{title}', title));
      await load();
    };

    const duplicateTextDocument = async (doc: TextDocumentRecord) => {
      closeCardMenu();
      const title = doc.title?.trim() || t('untitledDocument');
      await runAction('duplicate-text-document', () => textDocuments.duplicate(doc.id), t('duplicatedNamed').replace('{title}', title));
      await load();
    };

    const deleteCanvas = async (canvasRecord: CanvasRecord) => {
      const title = canvasRecord.title?.trim() || t('untitled');
      const confirmed = await confirmDelete('deleteCanvasTitle', title);
      if (!confirmed) return;
      const feedback = prepareDeleteFeedback('canvas:' + canvasRecord.id);
      await runAction('delete-canvas', () => canvas.delete(canvasRecord.id), t('deletedNamed').replace('{title}', title));
      feedback();
      forgetResourceTab('canvas', canvasRecord.id);
      own.value = own.value.filter((c) => c.id !== canvasRecord.id);
      await load();
    };

    const deleteHtmlDocument = async (doc: HtmlDocumentRecord) => {
      const title = doc.title?.trim() || t('untitledHtml');
      const confirmed = await confirmDelete('deleteHtmlDocumentTitle', title);
      if (!confirmed) return;
      const feedback = prepareDeleteFeedback('html-document:' + doc.id);
      await runAction('delete-html-document', () => htmlDocuments.delete(doc.id), t('deletedNamed').replace('{title}', title));
      feedback();
      forgetResourceTab('html', doc.id);
      await load();
    };

    const deleteTextDocument = async (doc: TextDocumentRecord) => {
      const title = doc.title?.trim() || t('untitledDocument');
      const confirmed = await confirmDelete('deleteDocumentTitle', title);
      if (!confirmed) return;
      const feedback = prepareDeleteFeedback('text-document:' + doc.id);
      await runAction('delete-text-document', () => textDocuments.delete(doc.id), t('deletedNamed').replace('{title}', title));
      feedback();
      forgetResourceTab('doc', doc.id);
      await load();
    };

    /**
     * SEVERAL ITEMS AT ONCE. A card is ticked by its box (on hover, or on
     * every card once something is ticked), by Ctrl/Cmd-click, Shift-click
     * for a range, or a long press on a phone; while anything is ticked a
     * click ticks instead of opening. The bar over the dashboard then moves,
     * pins or deletes them all.
     */
    const selectedKeys = ref<string[]>([]);
    let selectionAnchor = '';
    const isSelected = (item: { type: string; id: string }) => selectedKeys.value.includes(selectionKey(item));
    const itemsBySelectionKey = computed(() => dashboardItemsByKey.value as ReadonlyMap<string, FolderItem>);
    const selectedItemsOf = (keys: readonly string[]) => keys
      .map((key) => itemsBySelectionKey.value.get(key))
      .filter((item): item is FolderItem => Boolean(item));
    const selectedItems = computed(() => selectedItemsOf(selectedKeys.value));
    const ownsItem = (item: FolderItem) => (
      item.type === 'interactive-template' ? (item as { role?: string }).role === 'owner' : isOwnedResource(item)
    );
    /**
     * Feed items of the open Shared Space (`spaceFeedItems`) tick the same way:
     * any item can be downloaded as part of a zip, while only own QCanva items
     * can be moved or deleted (and never by a read-only viewer).
     */
    const spaceFeedItems = ref<SpaceFeedItem[]>([]);
    const activeSpace = ref<SpaceDetails | null>(null);
    const spaceItemsByKey = computed<ReadonlyMap<string, SpaceFeedItem>>(() => (
      activeSection.value.kind === 'space'
        ? new Map(spaceFeedItems.value.map((item) => [item.key, item]))
        : new Map()
    ));
    const selectedSpaceItemsOf = (keys: readonly string[]) => keys
      .map((key) => spaceItemsByKey.value.get(key))
      .filter((item): item is SpaceFeedItem => Boolean(item));
    const selectedSpaceItems = computed(() => selectedSpaceItemsOf(selectedKeys.value));
    const spaceMovable = computed(() => (
      activeSection.value.kind === 'space'
        ? partitionMovableSpaceItems(selectedSpaceItems.value, activeSpace.value?.role, currentUser.value?.id || '')
        : { movable: [], skipped: 0 }
    ));
    const spaceDeletable = computed(() => (
      activeSection.value.kind === 'space'
        ? partitionDeletableSpaceItems(selectedSpaceItems.value, activeSpace.value?.role, currentUser.value?.id || '')
        : { docs: [], files: [], skipped: 0 }
    ));
    const bulkDeletable = computed(() => (
      activeSection.value.kind === 'space'
        ? spaceDeletable.value.docs.map((item) => ({
          type: toFolderResourceType(item.kind),
          id: item.id!,
          title: item.name,
        }) as FolderItem)
        : selectedItems.value.filter(ownsItem)
    ));
    /**
     * The open folder's Drive files tick like its other items (`drive-file:<id>`)
     * and take the same actions: moved, downloaded, deleted (to the Drive's
     * trash) - one way to handle every kind of file.
     */
    const folderDriveFiles = ref<DriveItem[]>([]);
    const homeRootDriveFiles = ref<DriveItem[]>([]);
    const rawFolderDriveFiles = ref<DriveItem[]>([]);
    const rawHomeRootDriveFiles = ref<DriveItem[]>([]);
    const homeRootFileCount = ref(0);
    const activeDriveFiles = computed(() => (
      activeSection.value.kind === 'home' ? homeRootDriveFiles.value : folderDriveFiles.value
    ));

    const facetResourcesPool = computed(() => {
      const seen = new Set<string>();
      const pool: {
        id: string;
        type: string;
        title?: string | null;
        folderId?: string | null;
        folderName?: string | null;
        tags?: readonly { name: string }[];
      }[] = [];
      for (const summary of allFolderSummaries.value) {
        for (const item of summary.items) {
          const k = `${item.type}:${item.id}` as const;
          if (seen.has(k)) continue;
          seen.add(k);
          const enriched = dashboardItemsByKey.value.get(k) || item;
          pool.push({
            id: enriched.id,
            type: enriched.type,
            title: enriched.title,
            folderId: enriched.folderId ?? summary.id,
            folderName: summary.name,
            tags: enriched.tags || [],
          });
        }
      }
      const unfiled: FolderItem[] = [
        ...unfiledCanvases.value,
        ...unfiledHtmlDocuments.value,
        ...unfiledTextDocuments.value,
        ...unfiledInteractiveTemplateItems.value,
      ];
      for (const item of unfiled) {
        const k = `${item.type}:${item.id}` as const;
        if (seen.has(k)) continue;
        seen.add(k);
        const enriched = dashboardItemsByKey.value.get(k) || item;
        pool.push({
          id: enriched.id,
          type: enriched.type,
          title: enriched.title,
          folderId: null,
          folderName: t('explorerHomeFolder'),
          tags: enriched.tags || [],
        });
      }
      return pool;
    });

    const facetSearch = useExplorerFacetSearch({
      searchQuery,
      scopeMode: s2ScopeMode,
      activeFolderId: computed(() => (activeSection.value.kind === 'folder' ? selectedFolderId.value : null)),
      isScopedFolder: computed(() => activeSection.value.kind === 'folder' && Boolean(selectedFolderId.value)),
      selectedTypes: searchSelectedTypes,
      selectedTags,
      folders: computed(() => allResourceFolders.value.map((f) => ({
        id: f.id,
        name: f.name,
        parentId: f.parentId ?? null,
      }))),
      resources: facetResourcesPool,
      driveFiles: computed(() => [...rawHomeRootDriveFiles.value, ...rawFolderDriveFiles.value]),
      folderCounts: computed(() => folderFiles.counts),
    });

    const facetTypeLabelMap = computed<Record<SearchFacetTypeId, string>>(() => ({
      folder: t('filterTypeFolders'),
      doc: t('filterTypeDocuments'),
      pdf: 'PDF',
      canvas: t('filterTypeCanvases'),
      board: t('filterTypeBoards'),
      photo: t('filterTypePhotos'),
      video: t('filterTypeVideos'),
      html: 'HTML',
      file: t('driveFiles'),
    }));

    const explorerTypeOptions = computed<InlineSearchTypeOption[]>(() =>
      facetSearch.facetTypeOptions.value.map((opt) => ({
        id: opt.id,
        label: facetTypeLabelMap.value[opt.id] || opt.id,
        icon: opt.id,
        count: opt.count,
      })),
    );
    const facetTagOptions = computed(() => facetSearch.facetTagOptions.value);
    const facetCurrentScopeCount = computed(() => facetSearch.currentScopeCount.value);
    const facetGlobalScopeCount = computed(() => facetSearch.globalScopeCount.value);
    const facetResultsCount = computed(() => facetSearch.totalResultsCount.value);
    const facetRemoteLoading = computed(() => facetSearch.remoteLoading.value);
    const facetGetFolderPath = (folderId: string | null | undefined) => facetSearch.getFolderPath(folderId);

    const onHeadroomClickCapture = (event: MouseEvent) => {
      if ((event.target as HTMLElement | null)?.closest('[data-testid="s2-filter-toggle"]')) {
        if (activeSection.value.kind === 'folder' && selectedFolderId.value) {
          void facetSearch.prefetchSubtreeFiles();
        }
      }
    };

    const buildFilteredDriveFiles = (globalMode: boolean): DriveItem[] | null => {
      const filterActive = Boolean(
        searchQuery.value.trim()
        || s2TypeFilter.value !== 'all'
        || searchSelectedTypes.value.length > 0
        || selectedTags.value.length > 0,
      );
      if (!filterActive) return null;
      if (selectedTags.value.length > 0) return [];
      if (s2TypeFilter.value === 'folder') return [];
      const subtree = facetSearch.subtreeFolderIds.value;
      const byId = new Map<string, DriveItem>();
      const addIfEligible = (file: DriveItem, fromRemote: boolean) => {
        if (file.kind === 'folder' || byId.has(file.id)) return;
        const fId = file.folderId ?? file.parentId ?? null;
        if (!globalMode) {
          if (fId && !subtree.has(fId)) return;
          if (!fId && !fromRemote) return;
        }
        if (!facetSearch.matchesActiveTypes({ rawType: file.kind || 'file', name: file.name, mime: file.mime ?? null })) {
          return;
        }
        if (!matchesSearchQuery({ title: file.name, folderPath: facetSearch.getFolderPath(fId) }, searchQuery.value)) {
          return;
        }
        byId.set(file.id, file);
      };
      for (const file of facetSearch.allLocalDriveFiles.value) addIfEligible(file, false);
      for (const file of facetSearch.remoteDriveItems.value) addIfEligible(file, true);
      return Array.from(byId.values());
    };

    const activeFolderFilteredDriveFiles = computed<DriveItem[] | null>(() => {
      if (activeSection.value.kind !== 'folder' || !selectedFolderId.value) return null;
      return buildFilteredDriveFiles(s2ScopeMode.value === 'global');
    });

    const homeRootFilteredDriveFiles = computed<DriveItem[] | null>(() => {
      if (activeSection.value.kind !== 'home') return null;
      return buildFilteredDriveFiles(true);
    });

    const searchEverywhereCtaLabel = computed(() => {
      if (activeSection.value.kind === 'folder' && facetSearch.globalScopeCount.value > 0) {
        const base = locale.value === 'ru' ? 'Искать по всему Q Space' : 'Search all Q Space';
        return `${base} (${facetSearch.globalScopeCount.value})`;
      }
      return locale.value === 'ru' ? 'Искать везде' : 'Search everywhere';
    });
    const driveFilesByKey = computed<ReadonlyMap<string, DriveItem>>(() => new Map(activeDriveFiles.value.map((file) => [`drive-file:${file.id}`, file])));
    const selectedDriveFilesOf = (keys: readonly string[]) => keys
      .map((key) => driveFilesByKey.value.get(key))
      .filter((file): file is DriveItem => Boolean(file));
    const selectedDriveFiles = computed(() => selectedDriveFilesOf(selectedKeys.value));
    /** A Drive file goes to the trash when the folder is one's own. */
    const bulkDeletableDriveFiles = computed(() => {
      if (activeSection.value.kind === 'space') {
        return spaceDeletable.value.files.map((item) => ({
          id: item.id!,
          name: item.name,
        }) as DriveItem);
      }
      return (activeSection.value.kind === 'folder' && activeFolder.value?.role === 'owner') || activeSection.value.kind === 'home'
        ? selectedDriveFiles.value
        : [];
    });
    /**
     * Files of the open Yandex Disk folder tick the same way (`yandex:<path>`):
     * moved within the Disk, downloaded into the zip, deleted to its trash.
     */
    const yandexFiles = ref<YandexItem[]>([]);
    const yandexRefreshKey = ref(0);
    const yandexFilesByKey = computed<ReadonlyMap<string, YandexItem>>(() => new Map(yandexFiles.value.map((file) => [`yandex:${file.path}`, file])));
    watch(() => activeSection.value.kind, (kind) => {
      if (kind !== 'yandex') yandexFiles.value = [];
    });
    const selectedYandexFiles = computed(() => selectedKeys.value
      .map((key) => yandexFilesByKey.value.get(key))
      .filter((file): file is YandexItem => Boolean(file)));
    const canBulkMove = computed(() => (
      activeSection.value.kind === 'space'
        ? spaceMovable.value.movable.length > 0 && folderOptions.value.length > 0
        : true
    ));
    const deletableFoldersOf = (keys: readonly string[]) => {
      if (import.meta.env.VITE_QSPACE_DELETE_FEEDBACK_ENABLED !== '1' || activeSection.value.kind === 'space') return [];
      const selected = new Set(keys);
      return ownResourceFolders.value.filter((folder) =>
        selected.has('folder:' + folder.id) && folder.role === 'owner' && !isTechnicalFolder(folder)
        && (!folder.ownerId || folder.ownerId === currentUser.value?.id)
      ).map(({ id }) => ({ type: 'folder' as const, id }));
    };
    const bulkFolders = computed(() => deletableFoldersOf(selectedKeys.value));
    const bulkDeleteCount = computed(() => bulkFolders.value.length + bulkDeletable.value.length + bulkDeletableDriveFiles.value.length + selectedYandexFiles.value.length);
    /** The ticked files' total size, QCanva folders, Spaces and Yandex Disk alike. */
    const selectedSize = computed(() => (
      selectedDriveFiles.value.reduce((sum, file) => sum + (file.sizeBytes ?? 0), 0)
      + selectedYandexFiles.value.reduce((sum, file) => sum + (file.size ?? 0), 0)
      + selectedSpaceItems.value.reduce((sum, item) => sum + (item.size ?? 0), 0)
    ));
    /** Cards and subfolders on screen that can be ticked, in visual DOM order. */
    const selectableOnScreen = () => {
      const root = dashboardShell.value;
      if (!root) return [];
      const selector = explorerViewMode.value === 'table'
        ? '[data-explorer-table] [data-select-key]'
        : '[data-select-key], .subfolder-card[data-select-key]';
      const seen = new Set<string>();
      const keys: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>(selector)) {
        if (explorerViewMode.value !== 'table' && el.closest('[data-explorer-table]')) continue;
        const key = el.dataset.selectKey;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        keys.push(key);
      }
      return keys;
    };
    const allOnScreenSelected = ref(false);
    watch([selectedKeys, spaceFeedItems], () => {
      void nextTick(() => {
        const onScreen = selectableOnScreen();
        allOnScreenSelected.value = onScreen.length > 0 && onScreen.every((key) => selectedKeys.value.includes(key));
      });
    });
    const galleryFocusedPhoto = ref<PhotoFeedItem | null>(null);
    const pendingExplorerSelectionKeys = ref<string[] | null>(null);
    const transferredExplorerKeys = ref<Set<string> | null>(null);
    const pendingScrollToSelectKey = ref<string | null>(null);
    const clearSelection = () => {
      selectedKeys.value = [];
      selectionAnchor = '';
      transferredExplorerKeys.value = null;
      pendingScrollToSelectKey.value = null;
    };
    const toggleSelected = (key: string) => {
      selectedKeys.value = toggleSelection(selectedKeys.value, key);
      selectionAnchor = key;
    };
    const onWorkspaceSelectionChange = (keys: string[]) => {
      selectedKeys.value = keys;
      selectionAnchor = keys.length ? keys[keys.length - 1]! : '';
      if (keys.length) {
        sidebarRef.value?.clearTreeSelection?.();
      }
    };
    const selectAllOnScreen = () => {
      selectedKeys.value = selectAll(selectedKeys.value, selectableOnScreen());
    };
    // Another section, another folder: the selection was of what is gone.
    watch(activeSection, (next) => {
      if (pendingExplorerSelectionKeys.value && next.kind !== 'gallery') {
        selectedKeys.value = pendingExplorerSelectionKeys.value;
        selectionAnchor = pendingExplorerSelectionKeys.value[0] ?? '';
        pendingExplorerSelectionKeys.value = null;
      } else {
        clearSelection();
      }
      if (next.kind === 'gallery') {
        galleryFocusedPhoto.value = null;
      }
      layoutPrefs.setHeadroomHidden(false);
      headroomElevated.value = false;
      if (next.kind !== 'space') {
        spaceFeedItems.value = [];
        activeSpace.value = null;
      }
    });
    // After a reload, whatever no longer exists drops out.
    watch([itemsBySelectionKey, driveFilesByKey, yandexFilesByKey, spaceItemsByKey, allFolderSummaries, allSpaces, transferredExplorerKeys], ([items, files, yandex, spaceItems, folders, spaces]) => {
      const folderIds = new Set(folders.map((f) => f.id));
      const spaceIds = new Set(spaces.map((s) => s.id));
      const known = (key: string) =>
        items.has(key)
        || files.has(key)
        || yandex.has(key)
        || spaceItems.has(key)
        || (key.startsWith('folder:') && folderIds.has(key.slice('folder:'.length)))
        || (key.startsWith('space:') && spaceIds.has(key.slice('space:'.length)))
        || (key.startsWith('album:') && spaceIds.has(key.slice('album:'.length)))
        || (activeSection.value.kind === 'yandex' && key.startsWith('yandex:'))
        // These feeds keep track of their own objects.
        || activeSection.value.kind === 'spaces' || activeSection.value.kind === 'shared' || activeSection.value.kind === 'link'
        || (activeSection.value.kind === 'space' && (key.startsWith('folder:') || key.startsWith('src-q:') || key.startsWith('src-y:') || key.startsWith('y-dir:') || key.startsWith('source:')))
        || Boolean(pendingExplorerSelectionKeys.value?.includes(key))
        || Boolean(transferredExplorerKeys.value?.has(key));
      if (selectedKeys.value.some((key) => !known(key))) {
        selectedKeys.value = selectedKeys.value.filter(known);
      }
    });
    watch([folderDriveFiles, homeRootDriveFiles, activeSection], () => {
      const key = pendingScrollToSelectKey.value;
      if (!key || activeSection.value.kind === 'gallery') return;
      void nextTick(() => {
        if (pendingScrollToSelectKey.value !== key) return;
        const safeKey = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const selector = explorerViewMode.value === 'table'
          ? `[data-explorer-table] [data-select-key="${safeKey}"]`
          : `[data-select-key="${safeKey}"]`;
        const el = dashboardMain.value?.querySelector<HTMLElement>(selector);
        if (el) {
          el.scrollIntoView?.({ block: 'nearest' });
          if (explorerViewMode.value === 'table') {
            const tableShell = el.closest<HTMLElement>('[data-explorer-table]');
            tableShell?.focus?.({ preventScroll: true });
          } else {
            el.focus?.({ preventScroll: true });
          }
          pendingScrollToSelectKey.value = null;
          transferredExplorerKeys.value = null;
        }
      });
    });

    const { marquee, startMarquee } = useDashboardMarquee({ enabled: isLoggedIn, dashboardShell, selectedKeys });
    const onDashboardMainPointerDown = (event: PointerEvent) => {
      if (activeSection.value.kind === 'gallery') return;
      if (filesPinch.isPinching.value || filesPinch.isRecentlyPinched()) return;
      startMarquee(event);
    };
    const filesDragSelect = useTouchDragSelect(dashboardShell, {
      scrollContainerRef: dashboardMain,
      enabled: () => isLoggedIn && activeSection.value.kind !== 'gallery',
      itemSelector: '[data-select-key]',
      getKey: (el) => el.dataset.selectKey ?? null,
      getOrderedKeys: () => selectableOnScreen(),
      getSelectedKeys: () => selectedKeys.value,
      setSelectedKeys: (keys) => {
        selectedKeys.value = keys;
      },
      excludeContainerSelector: '[data-explorer-table], [data-space-view], [data-yandex-view], [data-feed-view]',
      isBlocked: () => filesPinch.isPinching.value || filesPinch.isRecentlyPinched(),
      topInsetPx: 54,
      bottomInsetPx: () => (selectedKeys.value.length > 0 ? 124 : 72),
      onAnchorSelect: (key) => {
        selectionAnchor = key;
      },
    });
    const cancelLongPress = () => filesDragSelect.cancel();
    const consumeSwallowNextClick = () => filesDragSelect.consumeSwallowNextClick();
    const mobileTileCols = layoutPrefs.mobileTileCols;
    const desktopTileCols = layoutPrefs.desktopTileCols;
    const filesPinchHudVisible = ref(false);
    let filesPinchHudTimer: ReturnType<typeof setTimeout> | null = null;
    const clearFilesPinchHudTimer = () => {
      if (filesPinchHudTimer !== null) {
        clearTimeout(filesPinchHudTimer);
        filesPinchHudTimer = null;
      }
    };
    const filesPinchHudLabel = computed(() => {
      const cols = isMobileHeadroom.value
        ? mobileTileCols.value
        : (desktopTileCols.value ?? DESKTOP_TILE_COLS_DEFAULT);
      return locale.value === 'ru' ? `${cols} в ряд` : `${cols} per row`;
    });
    const filesPinch = usePinchGridZoom(dashboardMain, {
      enabled: () => explorerGridPinchEnabled.value,
      onPinchStart: () => {
        cancelLongPress();
        resetDashboardPull();
        clearFilesPinchHudTimer();
        filesPinchHudVisible.value = true;
      },
      onStep: (direction) => {
        void flipTiles(dashboardShell.value, 'data-select-key', () => {
          if (isMobileHeadroom.value) {
            layoutPrefs.setMobileTileCols(mobileTileCols.value - direction);
          } else {
            const current = desktopTileCols.value ?? DESKTOP_TILE_COLS_DEFAULT;
            layoutPrefs.setDesktopTileCols(current - direction);
          }
        });
      },
      onPinchEnd: () => {
        clearFilesPinchHudTimer();
        filesPinchHudTimer = setTimeout(() => {
          filesPinchHudTimer = null;
          filesPinchHudVisible.value = false;
        }, 550);
      },
    });
    const drawerSwipe = useDrawerSwipePhysics(dashboardViewRoot, {
      enabled: () => isLoggedIn && isMobileHeadroom.value,
      isOpen: mobileSidebarOpen,
      canOpen: () => (
        !mediaViewer.value
        && !addDialog.value.open
        && !filesPinch.isPinching.value
        && !explorerCtxMenu.value
        && !propertiesFile.value
        && (typeof document === 'undefined' || document.documentElement.dataset.viewerFullscreen !== '1')
      ),
      onOpen: () => openMobileSidebar(),
      onClose: () => closeMobileSidebar(),
    });
    onBeforeUnmount(clearFilesPinchHudTimer);
    const onSelectionClickCapture = (event: MouseEvent) => {
      if (filesPinch.isRecentlyPinched()) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (consumeSwallowNextClick()) {
        // The click that ends a long press must not open the card it ticked.
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!isLoggedIn) return;
      const target = event.target as HTMLElement | null;
      // ExplorerTableView, DashboardSpace, and DashboardYandexDisk own their own Click / Ctrl+Click / Shift+Click / double-click semantics.
      if (target?.closest('[data-explorer-table], [data-space-view], [data-yandex-view], [data-feed-view]')) return;
      const card = target?.closest<HTMLElement>('[data-select-key]');
      if (!card) return;
      const onBox = Boolean(target?.closest('[data-select-box]'));
      // The card's own menu, pin, share button, and rename field keep working.
      if (!onBox && target?.closest('.card-manage, .card-menu, .card-pin, .card-title-input, [data-access-entry]')) return;
      const key = card.dataset.selectKey!;
      if (isTouchInteraction(event) && !onBox && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
        if (selectedKeys.value.length === 0) {
          // On touch in browse mode, let 1-tap reach the card/tile to open immediately.
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        toggleSelected(key);
        emitQSpaceHaptic('selection');
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) {
        const onScreen = selectableOnScreen();
        const anchor = selectionAnchor && onScreen.includes(selectionAnchor) ? selectionAnchor : onScreen[0] || key;
        selectionAnchor = anchor;
        selectedKeys.value = selectRange(selectedKeys.value, onScreen, anchor, key);
      } else if (onBox || event.metaKey || event.ctrlKey) {
        toggleSelected(key);
      } else {
        selectedKeys.value = [key];
        selectionAnchor = key;
        sidebarRef.value?.clearTreeSelection?.();
      }
    };

    const openBulkMoveModal = () => {
      openUnifiedMoveForKeys(selectedKeys.value);
    };

    const normalizeYandexAlbumPath = (raw: string): string => {
      const stripped = raw.replace(/^disk:/, '').trim();
      if (!stripped || stripped === '/') return '/';
      const withSlash = stripped.startsWith('/') ? stripped : `/${stripped}`;
      return withSlash.replace(/\/+$/, '') || '/';
    };

    const extractYandexDragEntry = (entry: GroupDragEntry): { kind: 'folder' | 'file'; path: string } | null => {
      if (
        entry.kind === 'yandex-folder'
        || entry.kind === 'yandex-dir'
        || entry.kind === 'yandex-root'
        || entry.key.startsWith('yandex-folder:')
        || entry.id.startsWith('yandex-folder:')
        || entry.key === 'clouds:yandex'
      ) {
        const rawPath = entry.path
          || (entry.key === 'clouds:yandex'
            ? '/'
            : (entry.id.startsWith('yandex-folder:') ? entry.id.slice('yandex-folder:'.length) : entry.id))
          || entry.key.replace(/^yandex-folder:/, '');
        if (!rawPath) return null;
        return { kind: 'folder', path: normalizeYandexAlbumPath(rawPath) };
      }
      if (
        entry.kind === 'yandex'
        || entry.kind === 'yandex-file'
        || entry.key.startsWith('yandex-file:')
        || entry.key.startsWith('yandex:')
        || entry.key.startsWith('photo:yandex:')
        || entry.id.startsWith('yandex:')
      ) {
        const rawPath = entry.path
          || (entry.id.startsWith('yandex:') ? entry.id.slice('yandex:'.length) : '')
          || entry.key.replace(/^(photo:yandex:|yandex-file:|yandex:)/, '')
          || entry.id;
        if (!rawPath) return null;
        return { kind: 'file', path: normalizeYandexAlbumPath(rawPath) };
      }
      return null;
    };

    const resolveExportResourceKind = (kind: string, id: string): string => {
      if (kind !== 'interactive-template') return kind;
      const tpl = interactiveTemplateItems.value.find((item) => item.id === id);
      return tpl?.templateType === 'trello-board' ? 'board' : tpl?.templateType === 'wishlist' ? 'wishlist' : 'sheet';
    };

    const hasYandexExportPayload = (payload: {
      fileIds?: string[];
      folderIds?: string[];
      resources?: Array<{ kind: string; id: string }>;
    }): boolean => Boolean(
      (payload.fileIds && payload.fileIds.length > 0)
      || (payload.folderIds && payload.folderIds.length > 0)
      || (payload.resources && payload.resources.length > 0),
    );

    const partitionQspaceExportItems = (
      entries: ReadonlyArray<{ key: string; id?: string | null; kind?: string; path?: string | null }>,
    ) => {
      const fileIds = new Set<string>();
      const folderIds = new Set<string>();
      const resourcesMap = new Map<string, { kind: string; id: string }>();
      const resourceKinds = new Set(['canvas', 'text-document', 'html-document', 'interactive-template', 'board', 'sheet', 'wishlist']);
      for (const entry of entries) {
        if (!entry || entry.key.startsWith('y:')) continue;
        if (extractYandexDragEntry({ key: entry.key, id: entry.id || '', kind: entry.kind || '', path: entry.path })) continue;
        if (
          entry.kind === 'space'
          || entry.kind === 'album'
          || entry.key.startsWith('space:')
          || entry.key.startsWith('album:')
          || entry.kind === 'home'
          || entry.key === 'qspace:home'
          || entry.kind === 'root'
          || entry.kind === 'section'
          || entry.kind === 'telegram'
          || entry.kind === 'more'
        ) {
          continue;
        }
        if (entry.kind === 'folder' || entry.key.startsWith('folder:')) {
          const fId = entry.id || entry.key.replace(/^folder:/, '');
          if (fId) folderIds.add(fId);
        } else if (
          entry.kind === 'drive-file'
          || entry.kind === 'file'
          || entry.kind === 'photo'
          || entry.kind === 'video'
          || entry.key.startsWith('drive-file:')
          || entry.key.startsWith('photo:')
        ) {
          const fileId = entry.id || entry.key.replace(/^(drive-file:|photo:)/, '');
          if (fileId) fileIds.add(fileId);
        } else if (entry.kind && resourceKinds.has(entry.kind)) {
          const resId = entry.id || entry.key.replace(/^[^:]+:/, '');
          if (resId) {
            const resolvedKind = resolveExportResourceKind(entry.kind, resId);
            resourcesMap.set(`${resolvedKind}:${resId}`, { kind: resolvedKind, id: resId });
          }
        }
      }
      return {
        fileIds: [...fileIds],
        folderIds: [...folderIds],
        resources: [...resourcesMap.values()],
      };
    };

    const buildExportPayloadFromBulkKeys = (keys: readonly string[]) => {
      if (activeSection.value.kind === 'space') {
        const fileIds: string[] = [];
        const resources: Array<{ kind: string; id: string }> = [];
        for (const item of selectedSpaceItemsOf(keys)) {
          if (item.origin === 'yandex' || !item.id) continue;
          if (item.kind === 'file') {
            fileIds.push(item.id);
          } else {
            resources.push({ kind: resolveExportResourceKind(item.kind, item.id), id: item.id });
          }
        }
        return { fileIds, folderIds: [], resources };
      }
      const fileIds = selectedDriveFilesOf(keys).map((file) => file.id);
      const folderIds = keys
        .filter((key) => key.startsWith('folder:'))
        .map((key) => key.slice('folder:'.length))
        .filter(Boolean);
      const resources = selectedItemsOf(keys).map((item) => ({
        kind: resolveExportResourceKind(item.type, item.id),
        id: item.id,
      }));
      return { fileIds, folderIds, resources };
    };

    const canBulkMoveToYandex = computed(() => Boolean(
      yandexConnected.value
      && folderModal.value.open
      && folderModal.value.bulk?.length
      && hasYandexExportPayload(buildExportPayloadFromBulkKeys(folderModal.value.bulk)),
    ));

    const switchBulkMoveToYandex = () => {
      const bulk = folderModal.value.bulk ? [...folderModal.value.bulk] : [];
      if (!bulk.length) return;
      const payload = buildExportPayloadFromBulkKeys(bulk);
      closeFolderModal();
      openYandexExportPicker(payload);
    };
    /**
     * Download the selection as one zip. Each item is fetched in turn (the
     * status bar counts them), then packed; one that fails is left out and
     * counted, the rest still download.
     */
    const archiveFileOf = async (item: FolderItem, taken: Set<string>): Promise<ArchiveFile> => {
      const title = item.title || t('untitled');
      const base = safeFileName(title, t('untitled'));
      if (item.type === 'canvas') {
        const res = await canvas.get(item.id);
        return { name: uniqueFileName(base, 'canvas', taken), content: canvasFileContent(res.canvas?.data) };
      }
      if (item.type === 'html-document') {
        const res = await htmlDocuments.get(item.id);
        return { name: uniqueFileName(base, 'html', taken), content: res.document?.html || '' };
      }
      if (item.type === 'text-document') {
        const res = await textDocuments.getMarkdown(item.id);
        const docBase = safeFileName((item.title || res?.title || '').replace(/\.(?:md|markdown)$/i, ''), t('untitled'));
        return { name: uniqueFileName(docBase, 'md', taken), content: res?.markdown ?? '' };
      }
      const template = await interactiveTemplates.get(item.id);
      return {
        name: uniqueFileName(base, 'json', taken),
        content: JSON.stringify({ title: template.title, templateType: template.templateType, data: template.data }, null, 2),
      };
    };
    /** A Drive file goes into the zip as it is, fetched by its download link. */
    const archiveFileOfDrive = async (file: DriveItem, taken: Set<string>, signal?: AbortSignal): Promise<ArchiveFile> => {
      const { url } = await driveApi.getDownloadLink(file.id);
      const response = await fetch(resolveDownloadUrl(url), signal ? { signal } : undefined);
      if (!response.ok) throw new Error(`${response.status}`);
      const [base, extension] = splitFileName(file.name);
      return { name: uniqueFileName(safeFileName(base, t('untitled')), extension, taken), content: new Uint8Array(await response.arrayBuffer()) };
    };
    const archiveSpaceItem = async (item: SpaceFeedItem, taken: Set<string>, signal?: AbortSignal): Promise<ArchiveFile> => {
      if (item.origin === 'yandex') {
        if (!spaceId.value || !item.path || !item.sourceId) throw new Error('Missing Yandex item path');
        const { href } = await spacesApi.yandexDownload(spaceId.value, item.sourceId, item.path);
        const response = await fetch(href, signal ? { signal } : undefined);
        if (!response.ok) throw new Error(`${response.status}`);
        const [base, extension] = splitFileName(item.name);
        return { name: uniqueFileName(safeFileName(base, t('untitled')), extension, taken), content: new Uint8Array(await response.arrayBuffer()) };
      }
      if (!item.id) throw new Error('Missing item id');
      if (item.kind === 'file') {
        return archiveFileOfDrive({ id: item.id, name: item.name } as DriveItem, taken, signal);
      }
      return archiveFileOf({ type: toFolderResourceType(item.kind), id: item.id, title: item.name } as FolderItem, taken);
    };
    const { downloadStatus, bulkDownload: runBulkZipDownload } = useDashboardBulkDownload({
      selectedItems,
      selectedDriveFiles,
      selectedYandexFiles,
      selectedSpaceItems,
      archiveItem: archiveFileOf,
      archiveDriveFile: archiveFileOfDrive,
      archiveYandexFile: async (file: YandexItem, taken: Set<string>, signal?: AbortSignal) => {
        const [base, extension] = splitFileName(file.name);
        return { name: uniqueFileName(safeFileName(base, t('untitled')), extension, taken), content: await fetchYandexContent(file.path, signal) };
      },
      archiveSpaceItem,
      buildZip,
      saveBlob,
      clearSelection,
    });
    const downloadSingleTextDocument = async (id: string, fallbackTitle?: string | null) => {
      try {
        const res = await textDocuments.getMarkdown(id);
        const filename = safeFileName(fallbackTitle || res?.title, t('untitled'));
        downloadMarkdownBlob(res?.markdown ?? '', filename);
        clearSelection();
      } catch (err) {
        setFeedback('error', err instanceof Error && err.message ? err.message : t('driveDownloadLinkFailed'));
      }
    };
    const bulkDownload = async () => {
      if (
        selectedItems.value.length === 1
        && selectedItems.value[0]!.type === 'text-document'
        && selectedDriveFiles.value.length === 0
        && selectedYandexFiles.value.length === 0
        && selectedSpaceItems.value.length === 0
      ) {
        const doc = selectedItems.value[0]!;
        await downloadSingleTextDocument(doc.id, doc.title);
        return;
      }
      if (
        selectedSpaceItems.value.length === 1
        && selectedSpaceItems.value[0]!.origin === 'qspace'
        && selectedSpaceItems.value[0]!.kind === 'text-document'
        && selectedSpaceItems.value[0]!.id
        && selectedItems.value.length === 0
        && selectedDriveFiles.value.length === 0
        && selectedYandexFiles.value.length === 0
      ) {
        const item = selectedSpaceItems.value[0]!;
        await downloadSingleTextDocument(item.id!, item.name);
        return;
      }
      await runBulkZipDownload();
    };

    // ----- Spaces: the user's Yandex Disk as a dashboard section
    const yandexView = ref<InstanceType<typeof DashboardYandexDisk> | null>(null);
    const yandexPicker = ref<{ close?: () => void } | null>(null);
    const yandexCtxFileInput = ref<HTMLInputElement | null>(null);
    const yandexCtxUploadTarget = ref<string | null>(null);
    const yandexPath = computed(() => (activeSection.value.kind === 'yandex' ? activeSection.value.path : null));
    const yandexMove = ref<{ sources: string[]; start: string } | null>(null);
    const yandexTransferModal = ref<{
      paths: string[];
      selectedFolderId: string;
      allowYandexMove: boolean;
      busy: boolean;
    } | null>(null);
    type YandexExportPayload = {
      fileIds?: string[];
      folderIds?: string[];
      resources?: Array<{ kind: string; id: string }>;
    };
    const yandexExportModal = ref<{
      payload: YandexExportPayload;
      busy: boolean;
    } | null>(null);
    const yandexRootCount = ref<number | null>(null);
    let yandexRootCountRun = 0;
    const loadYandexRootCount = async () => {
      const run = ++yandexRootCountRun;
      if (!yandexStatus.value?.enabled || !yandexStatus.value.connected) {
        yandexRootCount.value = null;
        return;
      }
      try {
        const listing = await yandexDisk.list('/', { limit: 1 });
        if (run === yandexRootCountRun) {
          yandexRootCount.value = typeof listing?.total === 'number' ? listing.total : null;
        }
      } catch (err) {
        if (run === yandexRootCountRun) {
          noteYandexError(err);
          yandexRootCount.value = null;
        }
      }
    };
    watch(() => [yandexStatus.value?.enabled, yandexStatus.value?.connected, yandexRefreshKey.value] as const, () => {
      void loadYandexRootCount();
    }, { immediate: true });
    const openYandexPath = (path: string) => {
      selectDashboardSection({ kind: 'yandex', path });
    };
    const onYandexDiskChanged = () => {
      yandexRefreshKey.value += 1;
      invalidateYandexMediaLibrary();
      void invalidateYandexFolderCache();
      void gallerySidebarRef.value?.refreshYandex?.();
      refreshGalleryView({ clearSelection: false, invalidateFolders: false });
    };
    // ----- Unified Move Picker Modal (#11) — single destination picker across Q Space & Yandex Disk
    type UnifiedMoveResourceRef = {
      type: FolderItem['type'];
      id: string;
      folderId?: string | null;
    };
    type UnifiedMoveModalState = {
      sourceOrigin: UnifiedMoveSourceOrigin;
      resources: UnifiedMoveResourceRef[];
      fileIds: string[];
      folderIds: string[];
      yandexPaths: string[];
      yandexHasFolders?: boolean;
      spaceItems?: SpaceFeedItem[];
      initialQspaceFolderId?: string | null;
      initialYandexPath?: string | null;
      title?: string;
      fromGallery?: boolean;
      busy: boolean;
    };
    const unifiedMoveModal = ref<UnifiedMoveModalState | null>(null);
    const unifiedMoveRequiresOwnedTarget = computed(() => {
      const modal = unifiedMoveModal.value;
      return Boolean(modal && (modal.resources.length > 0 || modal.folderIds.length > 0 || modal.yandexHasFolders));
    });
    const unifiedMoveFolderNodes = computed<UnifiedMoveFolderNode[]>(() => {
      const source = unifiedMoveRequiresOwnedTarget.value
        ? ownResourceFolders.value
        : allResourceFolders.value.filter((f) => isFolderWritable(f));
      return source
        .filter((f) => !isTechnicalFolder(f))
        .map((f) => ({
          id: f.id,
          name: f.name,
          parentId: f.parentId ?? null,
          role: f.role,
        }));
    });
    const unifiedMoveDisabledFolderIds = computed<string[]>(() => {
      const modal = unifiedMoveModal.value;
      if (!modal || !modal.folderIds.length) return [];
      const blocked = new Set<string>();
      for (const fId of modal.folderIds) {
        blocked.add(fId);
        for (const desc of descendantFolderIds(ownResourceFolders.value, fId)) {
          blocked.add(desc);
        }
      }
      return [...blocked];
    });
    const unifiedMoveDisabledYandexPaths = computed<string[]>(() => {
      const modal = unifiedMoveModal.value;
      if (!modal || !modal.yandexPaths.length) return [];
      return [...new Set(modal.yandexPaths.map(normalizeYandexAlbumPath).filter((p) => p && p !== '/'))];
    });
    const openUnifiedMoveModal = (payload: Omit<UnifiedMoveModalState, 'busy'>) => {
      closeCardMenu();
      openControlMenu.value = '';
      if (
        !payload.resources.length
        && !payload.fileIds.length
        && !payload.folderIds.length
        && !payload.yandexPaths.length
      ) {
        return;
      }
      unifiedMoveModal.value = {
        ...payload,
        busy: false,
      };
    };
    const closeUnifiedMoveModal = () => {
      if (unifiedMoveModal.value?.busy) return;
      unifiedMoveModal.value = null;
    };
    const isKnownYandexFilePath = (rawPath: string, items?: readonly YandexItem[]): boolean => {
      const norm = normalizeYandexAlbumPath(rawPath);
      if (!norm || norm === '/') return false;
      if (items?.some((item) => item?.type === 'file' && normalizeYandexAlbumPath(item.path) === norm)) {
        return true;
      }
      return yandexFiles.value.some((file) => file.type === 'file' && normalizeYandexAlbumPath(file.path) === norm);
    };
    const allYandexPathsKnownFiles = (paths: readonly string[], items?: readonly YandexItem[]): boolean => (
      paths.length > 0 && paths.every((p) => isKnownYandexFilePath(p, items))
    );
    const openUnifiedMoveForYandex = (sources: string[], opts: { fromGallery?: boolean; hasFolders?: boolean } = {}) => {
      const cleaned = [...new Set(sources.map((s) => normalizeYandexAlbumPath(s)).filter(Boolean))];
      if (!cleaned.length) return;
      const first = cleaned[0]!;
      const hasFolders = opts.hasFolders !== undefined
        ? opts.hasFolders
        : (!opts.fromGallery && !allYandexPathsKnownFiles(cleaned));
      openUnifiedMoveModal({
        sourceOrigin: 'yandex',
        resources: [],
        fileIds: [],
        folderIds: [],
        yandexPaths: cleaned,
        yandexHasFolders: hasFolders,
        initialYandexPath: first === '/' ? '/' : yandexParentPath(first),
        fromGallery: opts.fromGallery,
      });
    };
    const onYandexImportToQspace = (paths: string[], items?: YandexItem[]) => {
      openUnifiedMoveForYandex(paths, { hasFolders: !allYandexPathsKnownFiles(paths, items) });
    };
    const openUnifiedMoveForKeys = (keys: readonly string[]) => {
      if (!keys.length) return;
      if (activeSection.value.kind === 'space') {
        const picked = selectedSpaceItemsOf(keys);
        const meId = currentUser.value?.id || '';
        const yPaths = picked
          .filter((item) => (
            item.origin === 'yandex'
            && item.path
            && (!item.addedBy?.id || item.addedBy.id === meId)
            && (!item.owner?.id || item.owner.id === meId)
          ))
          .map((item) => normalizeYandexAlbumPath(item.path!))
          .filter(Boolean);
        const { movable } = partitionMovableSpaceItems(picked, activeSpace.value?.role, meId);
        const resources: UnifiedMoveResourceRef[] = movable
          .filter((item) => item.kind !== 'file' && item.id)
          .map((item) => ({ type: toFolderResourceType(item.kind), id: item.id! }));
        const fileIds = movable
          .filter((item) => item.kind === 'file' && item.id)
          .map((item) => item.id!);
        const hasQspace = resources.length > 0 || fileIds.length > 0;
        const hasYandex = yPaths.length > 0;
        if (!hasQspace && !hasYandex) return;
        openUnifiedMoveModal({
          sourceOrigin: hasQspace && hasYandex ? 'mixed' : hasYandex ? 'yandex' : 'qspace',
          resources,
          fileIds,
          folderIds: [],
          yandexPaths: [...new Set(yPaths)],
          spaceItems: picked,
          initialQspaceFolderId: activeSpaceFolderId.value ?? null,
        });
        return;
      }
      const resources: UnifiedMoveResourceRef[] = selectedItemsOf(keys).map((item) => ({
        type: item.type,
        id: item.id,
        folderId: item.folderId ?? null,
      }));
      const fileIds = selectedDriveFilesOf(keys).map((file) => file.id);
      const folderIds = keys
        .filter((k) => k.startsWith('folder:'))
        .map((k) => k.slice('folder:'.length))
        .filter(Boolean);
      const yandexPaths = new Set<string>();
      for (const file of selectedYandexFiles.value) {
        if (keys.includes(`yandex:${file.path}`) || keys.includes(`yandex-folder:${file.path}`)) {
          yandexPaths.add(normalizeYandexAlbumPath(file.path));
        }
      }
      for (const k of keys) {
        if (k.startsWith('yandex-folder:') || k.startsWith('yandex-file:') || k.startsWith('yandex:')) {
          const raw = k.replace(/^(yandex-folder:|yandex-file:|yandex:)/, '');
          if (raw) yandexPaths.add(normalizeYandexAlbumPath(raw));
        }
      }
      const yList = [...yandexPaths].filter(Boolean);
      const yHasFolders = yList.length > 0 && (
        keys.some((k) => k.startsWith('yandex-folder:'))
        || !allYandexPathsKnownFiles(yList)
      );
      const hasQspace = resources.length > 0 || fileIds.length > 0 || folderIds.length > 0;
      const hasYandex = yList.length > 0;
      if (!hasQspace && !hasYandex) return;
      openUnifiedMoveModal({
        sourceOrigin: hasQspace && hasYandex ? 'mixed' : hasYandex ? 'yandex' : 'qspace',
        resources,
        fileIds: [...new Set(fileIds)],
        folderIds: [...new Set(folderIds)],
        yandexPaths: yList,
        yandexHasFolders: yHasFolders,
        initialQspaceFolderId: activeSection.value.kind === 'folder' ? activeFolder.value?.id ?? null : null,
        initialYandexPath: activeSection.value.kind === 'yandex' ? yandexPath.value : undefined,
      });
    };
    const onSpaceMoveKeys = (keys: string[]) => {
      openUnifiedMoveForKeys(keys.length ? keys : selectedKeys.value);
    };
    const onYandexUnifiedMove = (payload: { items: YandexItem[]; paths: string[] }) => {
      openUnifiedMoveForYandex(payload.paths, { hasFolders: !allYandexPathsKnownFiles(payload.paths, payload.items) });
    };
    const onDrivePhotosMoveItems = (payload: GalleryMoveRequest) => {
      const fileIds = [...new Set((payload.fileIds ?? []).filter(Boolean))];
      const yandexPaths = [...new Set((payload.yandexPaths ?? []).map(normalizeYandexAlbumPath).filter(Boolean))];
      if (!fileIds.length && !yandexPaths.length) return;
      const hasQspace = fileIds.length > 0;
      const hasYandex = yandexPaths.length > 0;
      openUnifiedMoveModal({
        sourceOrigin: hasQspace && hasYandex ? 'mixed' : hasYandex ? 'yandex' : 'qspace',
        resources: [],
        fileIds,
        folderIds: [],
        yandexPaths,
        initialQspaceFolderId: galleryFolderId.value === 'root' ? null : galleryFolderId.value,
        initialYandexPath: galleryYandexPath.value ?? undefined,
        fromGallery: true,
      });
    };
    const confirmUnifiedMoveToQspace = async (targetFolderId: string | null) => {
      const modal = unifiedMoveModal.value;
      if (!modal || modal.busy) return;
      modal.busy = true;
      const targetName = targetFolderId
        ? (allFolderSummaries.value.find((f) => f.id === targetFolderId)?.name
          || allResourceFolders.value.find((f) => f.id === targetFolderId)?.name
          || t('explorerHomeFolder'))
        : t('explorerHomeFolder');
      try {
        let importedCount = 0;
        if (modal.yandexPaths.length) {
          const res = await yandexDisk.importToQspace(modal.yandexPaths, targetFolderId);
          importedCount = (res?.importedFiles ?? 0) + (res?.importedFolders ?? 0) || modal.yandexPaths.length;
        }
        const moveOps: Array<() => Promise<unknown>> = [];
        for (const fId of modal.folderIds) {
          if (isFolderAncestorOrSelf(fId, targetFolderId)) continue;
          const currentFolder = allResourceFolders.value.find((f) => f.id === fId);
          if (currentFolder && (currentFolder.parentId ?? null) === targetFolderId) continue;
          moveOps.push(() => resourceFolders.moveFolder(fId, targetFolderId));
        }
        for (const resItem of modal.resources) {
          if ((resItem.folderId ?? null) === targetFolderId) continue;
          if (targetFolderId === null) {
            if (resItem.type === 'canvas') moveOps.push(() => canvas.update(resItem.id, { folderId: null }));
            else if (resItem.type === 'html-document') moveOps.push(() => htmlDocuments.update(resItem.id, { folderId: null }));
            else if (resItem.type === 'text-document') moveOps.push(() => textDocuments.update(resItem.id, { folderId: null }));
          } else {
            moveOps.push(() => resourceFolders.move(targetFolderId, resItem.type, resItem.id));
          }
        }
        for (const fileId of modal.fileIds) {
          moveOps.push(() => driveApi.moveFile(fileId, targetFolderId));
        }
        if (moveOps.length) {
          await runBulkMoveWithJournal(targetName, moveOps);
        } else if (importedCount > 0) {
          setFeedback('success', t('yandexImportedToFolder').replace('{folder}', targetName).replace('{n}', String(importedCount)));
        }
        unifiedMoveModal.value = null;
        if (targetFolderId) expandTree(targetFolderId);
        clearSelection();
        folderFilesRefreshKey.value += 1;
        sidebarDriveFiles.forget();
        refreshFolderFileCounts();
        void spaceView.value?.reload?.();
        void loadSpaces(true);
        void refreshAlbumMemberships();
        gallerySidebarRef.value?.invalidateFolderFilesCache?.();
        refreshGalleryView({ clearSelection: true, invalidateFolders: true });
        await load({ showLoading: false });
      } catch (err) {
        if (unifiedMoveModal.value) unifiedMoveModal.value.busy = false;
        setFeedback('error', err instanceof Error && err.message ? err.message : t('yandexImportFailed'));
      }
    };
    const confirmUnifiedMoveToYandex = async (targetPath: string) => {
      const modal = unifiedMoveModal.value;
      if (!modal || modal.busy) return;
      modal.busy = true;
      const target = normalizeYandexAlbumPath(targetPath || '/');
      try {
        const yPathsToMove = modal.yandexPaths.filter((p) => Boolean(p) && p !== '/');
        if (yPathsToMove.length) {
          await runAction('yandex-move', async () => {
            for (const source of yPathsToMove) {
              const name = source.slice(source.lastIndexOf('/') + 1);
              if (yandexParentPath(source) === target) continue;
              await settleYandexOutcome(await yandexDisk.move(source, joinYandexPath(target, name)));
            }
          }, t('bulkMovedTo')
            .replace('{folder}', target === '/' ? t('yandexDisk') : target.slice(target.lastIndexOf('/') + 1))
            .replace('{n}', String(yPathsToMove.length)));
          const open = yandexPath.value;
          const followed = open && yPathsToMove.find((source) => open === source || open.startsWith(`${source}/`));
          if (open && followed) {
            openYandexPath(joinYandexPath(target, followed.slice(followed.lastIndexOf('/') + 1)) + open.slice(followed.length));
          }
        }
        const hasQspace = modal.fileIds.length > 0 || modal.folderIds.length > 0 || modal.resources.length > 0;
        if (hasQspace) {
          const ok = await exportToYandex({
            fileIds: modal.fileIds,
            folderIds: modal.folderIds,
            resources: modal.resources.map((r) => ({ kind: resolveExportResourceKind(r.type, r.id), id: r.id })),
          }, target);
          if (!ok) {
            if (unifiedMoveModal.value) unifiedMoveModal.value.busy = false;
            return;
          }
        }
        unifiedMoveModal.value = null;
        clearSelection();
        yandexRefreshKey.value += 1;
        invalidateYandexMediaLibrary();
        void invalidateYandexFolderCache([...yPathsToMove, target, '/']);
        void gallerySidebarRef.value?.refreshYandex?.();
        void refreshAlbumMemberships();
        refreshGalleryView({ clearSelection: true, invalidateFolders: false });
      } catch (err) {
        if (unifiedMoveModal.value) unifiedMoveModal.value.busy = false;
        setFeedback('error', err instanceof Error && err.message ? err.message : t('yandexOperationFailed'));
      }
    };

    const openYandexTransferModal = (
      sources: string[],
      opts: { allowYandexMove?: boolean; hasFolders?: boolean } = {},
    ) => {
      openUnifiedMoveForYandex(sources, { hasFolders: opts.hasFolders });
    };
    const closeYandexTransferModal = () => {
      closeUnifiedMoveModal();
    };
    const switchYandexTransferToYandex = () => {};
    const confirmYandexTransferToQspace = async () => {};
    const openYandexMove = (sources: string[]) => {
      openUnifiedMoveForYandex(sources);
    };
    const openDirectYandexMove = (paths: string[]) => {
      openUnifiedMoveForYandex(paths);
    };
    const onDrivePhotosMoveYandexItems = (paths: string[]) => {
      openUnifiedMoveForYandex(paths, { fromGallery: true });
    };
    const exportToYandex = async (payload: YandexExportPayload, targetPath: string): Promise<boolean> => {
      const fileIds = [...new Set((payload.fileIds ?? []).filter(Boolean))];
      const folderIds = [...new Set((payload.folderIds ?? []).filter(Boolean))];
      const resourcesMap = new Map<string, { kind: string; id: string }>();
      for (const r of payload.resources ?? []) {
        if (r?.kind && r?.id) resourcesMap.set(`${r.kind}:${r.id}`, { kind: r.kind, id: r.id });
      }
      const resources = [...resourcesMap.values()];
      if (!fileIds.length && !folderIds.length && !resources.length) return false;
      const target = normalizeYandexAlbumPath(targetPath || '/');
      const folderLabel = target === '/' ? t('yandexDisk') : (target.split('/').filter(Boolean).pop() || t('yandexDisk'));
      try {
        const res = await yandexDisk.exportFromQspace({
          ...(fileIds.length ? { fileIds } : {}),
          ...(folderIds.length ? { folderIds } : {}),
          ...(resources.length ? { resources } : {}),
          targetPath: target,
        });
        const total = (res?.exportedFiles ?? 0) + (res?.exportedFolders ?? 0);
        setFeedback('success', t('yandexExportedToFolder').replace('{folder}', folderLabel).replace('{n}', String(total)));
        void invalidateYandexFolderCache([target, '/']);
        onYandexDiskChanged();
        return true;
      } catch (err) {
        setFeedback('error', err instanceof Error && err.message ? err.message : t('yandexExportFailed'));
        return false;
      }
    };
    const openYandexExportPicker = (payload: YandexExportPayload) => {
      const fileIds = [...new Set((payload.fileIds ?? []).filter(Boolean))];
      const folderIds = [...new Set((payload.folderIds ?? []).filter(Boolean))];
      const resources: UnifiedMoveResourceRef[] = [];
      for (const r of payload.resources ?? []) {
        if (r?.kind && r?.id) {
          const mappedType = r.kind === 'board' || r.kind === 'sheet' || r.kind === 'wishlist' ? 'interactive-template' : (r.kind as FolderItem['type']);
          resources.push({ type: mappedType, id: r.id });
        }
      }
      if (!fileIds.length && !folderIds.length && !resources.length) return;
      openUnifiedMoveModal({
        sourceOrigin: 'qspace',
        resources,
        fileIds,
        folderIds,
        yandexPaths: [],
        initialYandexPath: '/',
      });
    };
    const closeYandexExportPicker = () => {
      if (yandexExportModal.value?.busy) return;
      yandexExportModal.value = null;
    };
    const confirmYandexExport = async (targetPath: string) => {
      const modal = yandexExportModal.value;
      if (!modal || modal.busy) return;
      modal.busy = true;
      const ok = await exportToYandex(modal.payload, targetPath);
      if (ok) {
        yandexExportModal.value = null;
        clearSelection();
      } else if (yandexExportModal.value) {
        yandexExportModal.value.busy = false;
      }
    };
    const confirmYandexMove = async (target: string) => {
      const move = yandexMove.value;
      if (!move) return;
      let moved = false;
      try {
        await runAction('yandex-move', async () => {
          for (const source of move.sources) {
            const name = source.slice(source.lastIndexOf('/') + 1);
            if (yandexParentPath(source) === target) continue;
            await settleYandexOutcome(await yandexDisk.move(source, joinYandexPath(target, name)));
          }
        }, t('bulkMovedTo')
          .replace('{folder}', target === '/' ? t('yandexDisk') : target.slice(target.lastIndexOf('/') + 1))
          .replace('{n}', String(move.sources.length)));
        moved = true;
      } catch {
        // runAction already showed why.
      }
      yandexPicker.value?.close?.();
      if (!moved) return;
      clearSelection();
      yandexRefreshKey.value += 1;
      invalidateYandexMediaLibrary();
      void invalidateYandexFolderCache([...move.sources, target]);
      void gallerySidebarRef.value?.refreshYandex?.();
      refreshGalleryView({ clearSelection: true, invalidateFolders: false });
      // The open folder itself moved: follow it.
      const open = yandexPath.value;
      const followed = open && move.sources.find((source) => open === source || open.startsWith(`${source}/`));
      if (open && followed) openYandexPath(joinYandexPath(target, followed.slice(followed.lastIndexOf('/') + 1)) + open.slice(followed.length));
    };
    // ----- shared spaces: a section of their own
    const spaceView = ref<InstanceType<typeof DashboardSpace> | null>(null);
    const spaceId = computed(() => (activeSection.value.kind === 'space' ? activeSection.value.spaceId : null));
    const activeSpaceFolderId = computed(() => (
      activeSection.value.kind === 'space' ? (activeSection.value.folderId ?? null) : null
    ));
    const activeSpaceYandexSourceId = computed(() => (
      activeSection.value.kind === 'space' ? (activeSection.value.yandexSourceId ?? null) : null
    ));
    const activeSpaceYandexSubpath = computed(() => (
      activeSection.value.kind === 'space' ? (activeSection.value.yandexSubpath ?? null) : null
    ));
    const onNavigateSpaceFolder = (payload: {
      folderId?: string | null;
      yandexSourceId?: string | null;
      yandexSubpath?: string | null;
    }) => {
      if (activeSection.value.kind !== 'space') return;
      const next: DashboardSection = {
        kind: 'space',
        spaceId: activeSection.value.spaceId,
        ...(payload.folderId ? { folderId: payload.folderId } : {}),
        ...(payload.yandexSourceId
          ? { yandexSourceId: payload.yandexSourceId, yandexSubpath: payload.yandexSubpath ?? '' }
          : {}),
      };
      clearSelection();
      selectDashboardSection(next);
    };
    const { load: loadSpaces } = useSpaces();
    onMounted(() => {
      if (isLoggedIn) {
        void loadSpaces();
        void loadYandexStatus();
        if (typeof driveApi.listDevices === 'function') {
          void driveApi.listDevices().then((list) => {
            devicesPaired.value = Array.isArray(list) && list.length > 0;
            devicesOnlineCount.value = Array.isArray(list)
              ? list.filter((d) => Boolean((d as { online?: boolean; status?: string }).online || (d as { status?: string }).status === 'online')).length
              : 0;
          }).catch(() => {
            // Device status indicator stays quiet if endpoint is unavailable.
          });
        }
      }
    });
    const createSpace = async () => {
      // Asked first: no typing a name for a plan that will refuse it.
      const allowed = await plansApi.mine().then((info) => info.plan?.canCreateSpaces !== false).catch(() => true);
      if (!allowed) {
        setFeedback('error', t('planErrorSpaces'));
        return;
      }
      const name = (await promptDialog({
        title: t('spaceNew'),
        placeholder: t('spaceNamePlaceholder'),
        confirmLabel: t('create'),
        cancelLabel: t('cancel'),
      }))?.trim();
      if (!name) return;
      try {
        const space = await spacesApi.create(name);
        await loadSpaces(true);
        if (activeSection.value.kind === 'gallery') {
          onGallerySelectAlbum(space.id);
        } else {
          selectDashboardSection({ kind: 'space', spaceId: space.id });
        }
      } catch (error) {
        setFeedback('error', error instanceof Error && error.message ? error.message : t('spaceActionFailed'));
      }
    };
    /** A QCanva document of a space opens as any does. */
    const openSpaceResource = (kind: string, id: string) => {
      if (kind === 'canvas') openCanvas(id);
      else if (kind === 'text-document') openTextDocument(id);
      else if (kind === 'html-document') openHtmlDocument(id);
      else openInteractiveTemplate(id);
    };
    /**
     * A link into the dashboard: `?section=trash` opens the trash and
     * `?folder=<id>` a folder - the old Q Space pages (/drive/trash,
     * /drive/<folder>) land here. Read once, then dropped from the address.
     */
    const takeAddressSection = (): boolean => {
      if (!isLoggedIn || props.linkShare) return false;
      const query = router.currentRoute?.value?.query ?? {};
      const section = typeof query.section === 'string' ? query.section : '';
      // Public is a persistent, bookmarkable page when enabled. Other section links are one-shot.
      if (publicPageEnabled && showPublicSection.value && section === 'public') {
        if (activeSection.value.kind !== 'public') selectDashboardSection({ kind: 'public' }, { skipUrlSync: true });
        return true;
      }
      const activity = typeof query.activity === 'string' ? query.activity : '';
      const mode = typeof query.mode === 'string' ? query.mode : '';
      const folder = typeof query.folder === 'string' ? query.folder : '';
      const file = typeof query.file === 'string' ? query.file : '';
      const photo = typeof query.photo === 'string' ? query.photo : '';
      const yandexPhoto = typeof query.yandexPhoto === 'string' ? query.yandexPhoto : '';
      const yandexPathQuery = typeof query.yandexPath === 'string' ? query.yandexPath : '';
      const yandexFileQuery = typeof query.yandexFile === 'string' ? query.yandexFile : '';
      const album = typeof query.album === 'string' ? query.album : '';
      const querySpaceId = typeof query.spaceId === 'string' ? query.spaceId : '';
      const spaceParam = typeof query.space === 'string' ? query.space : '';
      const pathParam = typeof query.path === 'string' ? query.path : '';
      if (
        !section
        && !activity
        && !folder
        && !file
        && !photo
        && !yandexPhoto
        && !album
        && !querySpaceId
        && !(spaceParam === 'yandex' && (pathParam || yandexFileQuery))
      ) {
        return false;
      }

      const openDeepLinkedPhoto = (fileId: string, initialItem?: Partial<DriveItem>) => {
        const placeholder = driveViewerItem({
          id: fileId,
          name: initialItem?.name || t('photosLoading'),
          kind: initialItem?.kind === 'video' ? 'video' : 'photo',
          mime: initialItem?.mime ?? null,
          sizeBytes: initialItem?.sizeBytes ?? null,
          updatedAt: initialItem?.updatedAt ?? '',
          sortDate: initialItem?.sortDate ?? '',
          ownerId: initialItem?.ownerId ?? '',
          folderId: initialItem?.folderId ?? null,
          hash: initialItem?.hash ?? null,
        });
        showDriveMedia([placeholder]);
        void photosApi.details(fileId).then((details) => {
          const it = details?.item;
          if (!it || (it.fileId && it.fileId !== fileId) || !mediaViewer.value) return;
          const enriched: ViewerMediaItem = {
            ...it,
            sizeBytes: it.bytes,
            mimeType: it.mime,
            resolveOriginalUrl: async () => withInlineParam(resolveDownloadUrl((await driveApi.getDownloadLink(it.fileId)).url)),
            downloadAction: async () => {
              await downloadDriveFile(it.fileId, it.name);
            },
          };
          const idx = mediaViewer.value.items.findIndex((x) => x.fileId === fileId);
          if (idx >= 0) {
            const copy = [...mediaViewer.value.items];
            copy[idx] = enriched;
            mediaViewer.value = { ...mediaViewer.value, items: copy };
          }
        }).catch(() => {
          // Keep fallback viewer item if details endpoint unavailable
        });
      };

      const openDeepLinkedYandexPhoto = (rawPath: string) => {
        const normPath = normalizeYandexAlbumPath(rawPath);
        const name = normPath.split('/').filter(Boolean).pop() || t('yandexDisk');
        const stub: YandexItem = {
          path: normPath,
          name,
          type: 'file',
          size: null,
          mime: isVideoFile({ name }) ? 'video/mp4' : 'image/jpeg',
          mediaType: isVideoFile({ name }) ? 'video' : 'image',
          md5: null,
          createdAt: null,
          modifiedAt: null,
          publicUrl: null,
          previewUrl: null,
        };
        mediaViewer.value = {
          items: [yandexViewerItem(stub)],
          start: 0,
          source: 'yandex',
        };
      };

      syncingFromRoute = true;
      try {
      if (photo) {
        if (mode === 'media') {
          selectDashboardSection({ kind: 'gallery' }, { skipUrlSync: true });
        } else if (folder && folder !== 'root') {
          selectFolder(folder, { skipUrlSync: true });
        }
        openDeepLinkedPhoto(photo);
      } else if (yandexPhoto) {
        const targetParent = normalizeYandexAlbumPath(yandexPathQuery || yandexParentPath(yandexPhoto));
        if (mode === 'media') {
          onGallerySelectYandex(targetParent);
          selectDashboardSection({ kind: 'gallery' }, { skipUrlSync: true });
        } else {
          openYandexPath(targetParent);
        }
        openDeepLinkedYandexPhoto(yandexPhoto);
      } else if (spaceParam === 'yandex' && (pathParam || yandexFileQuery)) {
        const targetPath = normalizeYandexAlbumPath(pathParam || yandexParentPath(yandexFileQuery));
        openYandexPath(targetPath);
        if (yandexFileQuery) {
          const normFile = normalizeYandexAlbumPath(yandexFileQuery);
          const name = normFile.split('/').filter(Boolean).pop() || normFile;
          if (isPictureFile({ name }) || isVideoFile({ name })) {
            openDeepLinkedYandexPhoto(normFile);
          } else if (isMarkdownFile({ name })) {
            openYandexMarkdown({
              path: normFile,
              name,
              type: 'file',
              size: null,
              mime: 'text/markdown',
              mediaType: null,
              md5: null,
              createdAt: null,
              modifiedAt: null,
              publicUrl: null,
              previewUrl: null,
            });
          } else {
            void yandexDisk.downloadLink(normFile).then(({ href }) => downloadYandexLink(href, name)).catch(() => {});
          }
        }
      } else if (album) {
        if (mode === 'media') {
          onGallerySelectAlbum(album);
          selectDashboardSection({ kind: 'gallery' }, { skipUrlSync: true });
        } else {
          selectDashboardSection({ kind: 'space', spaceId: album }, { skipUrlSync: true });
        }
      } else if (section === 'shared') {
        selectDashboardSection({ kind: 'shared' }, { skipUrlSync: true });
      } else if (section === 'my-links') {
        selectDashboardSection({ kind: 'spaces' }, { skipUrlSync: true });
      } else if (section === 'trash') {
        selectDashboardSection({ kind: 'trash' }, { skipUrlSync: true });
      } else if (section === 'gallery' || activity === 'gallery') {
        selectDashboardSection({ kind: 'gallery' }, { skipUrlSync: true });
      } else if (querySpaceId) {
        selectDashboardSection({
          kind: 'space',
          spaceId: querySpaceId,
          ...(folder ? { folderId: folder } : {}),
        }, { skipUrlSync: true });
      } else if (folder === 'root') {
        selectDashboardSection({ kind: 'home' }, { skipUrlSync: true });
      } else if (folder) {
        selectFolder(folder, { skipUrlSync: true });
      }
      } finally {
        syncingFromRoute = false;
      }

      if (file && !photo) {
        const dispatchDeepLinkedFile = (item: DriveItem, fromFolderList = false) => {
          if (isDriveMedia(item)) {
            if (fromFolderList) openDriveImage(item);
            else openDeepLinkedPhoto(item.id, item);
          } else if (isMarkdownFile(item)) {
            void openDriveMarkdown(item);
          } else {
            void openFileByDownload(item.id, item.name).catch((err) => {
              setFeedback('error', err instanceof Error && err.message ? err.message : t('driveDownloadFailedTitle'));
            });
          }
        };

        void (async () => {
          if (typeof driveApi.getFileMeta === 'function') {
            try {
              const meta = await driveApi.getFileMeta(file);
              if (meta?.id && meta?.name) {
                const metaItem: DriveItem = {
                  kind: isPictureFile({ name: meta.name, mime: meta.mime })
                    ? 'photo'
                    : isVideoFile({ name: meta.name, mime: meta.mime })
                      ? 'video'
                      : 'file',
                  id: meta.id,
                  name: meta.name,
                  mime: meta.mime ?? null,
                  sizeBytes: meta.sizeBytes ?? null,
                  sortDate: meta.updatedAt || meta.createdAt || '',
                  updatedAt: meta.updatedAt || meta.createdAt || '',
                  ownerId: meta.ownerId,
                  folderId: meta.folderId ?? null,
                  placed: false,
                  hash: meta.hash ?? null,
                };
                if (!folder && meta.folderId && allResourceFolders.value.some((f) => f.id === meta.folderId)) {
                  selectFolder(meta.folderId);
                }
                dispatchDeepLinkedFile(metaItem);
                return;
              }
            } catch (err) {
              const status = (err as { status?: number } | null)?.status;
              if (status === 403 || status === 404) {
                setFeedback('error', err instanceof Error && err.message ? err.message : t('sharedPageErrorTitle'));
                return;
              }
            }
          }

          try {
            const folderKey = folder && folder !== 'root' ? folder : 'root';
            const res = await driveApi.getFolderItems(folderKey, { slice: 'all', limit: 200 });
            const found = res.items.find((it) => it.kind !== 'folder' && it.id === file);
            if (found) {
              dispatchDeepLinkedFile(found, true);
              return;
            }
          } catch {
            // Fall through to media details check
          }

          try {
            const details = await photosApi.details(file);
            if (details?.item) {
              openDeepLinkedPhoto(file, {
                id: details.item.fileId,
                name: details.item.name,
                mime: details.item.mime,
                kind: details.item.kind,
                sizeBytes: details.item.bytes,
                hash: details.item.hash,
                folderId: details.item.folderId,
              });
              return;
            }
          } catch {
            // Not accessible as media either
          }
          setFeedback('error', t('sharedPageErrorTitle'));
        })();
      }

      const {
        section: _section,
        activity: _activity,
        mode: _mode,
        folder: _folder,
        file: _file,
        photo: _photo,
        yandexPhoto: _yandexPhoto,
        yandexPath: _yandexPath,
        yandexFile: _yandexFile,
        album: _album,
        spaceId: _spaceId,
        space: _space,
        path: _path,
        ...rest
      } = query;
      if (parseExplorerPath(currentRoutePath())) {
        const targetPath = explorerPathOf(activeSection.value);
        lastSyncedRoutePath = normalizePathname(targetPath);
        void router.replace({ path: targetPath, query: rest });
      } else {
        void router.replace({ query: rest });
      }
      return true;
    };

    /**
     * An admin takes a resource out of the Public directory: it leaves the
     * section at once, for its owner's lists too. The link still opens it.
     */
    const hideFromPublic = async (item: { type: string; id: string; title?: string | null }) => {
      closeCardMenu();
      const type = item.type as PublicResourceType;
      if (type !== 'canvas' && type !== 'text-document' && type !== 'html-document') return;
      const confirmed = await confirmDialog({
        title: t('hideFromPublicTitle').replace('{name}', item.title || t('untitled')),
        confirmLabel: t('hideFromPublicConfirm'),
        cancelLabel: t('cancel'),
        danger: true,
      });
      if (!confirmed) return;
      try {
        await adminApi.hideFromPublic(type, item.id);
        const drop = <T extends { id: string }>(list: { value: T[] }) => { list.value = list.value.filter((other) => other.id !== item.id); };
        const mark = <T extends { id: string }>(list: { value: T[] }) => {
          list.value = list.value.map((other) => (other.id === item.id ? { ...other, publicHidden: true } : other));
        };
        if (type === 'canvas') { drop(publicCanvases); mark(own); }
        else if (type === 'html-document') { drop(publicHtmlDocuments); mark(allHtmlDocumentsRaw); }
        else { drop(publicTextDocuments); mark(allTextDocumentsRaw); }
        setFeedback('success', t('hiddenFromPublic'));
      } catch (error) {
        setFeedback('error', error instanceof Error && error.message ? error.message : t('hideFromPublicFailed'));
      }
    };

    /** A file back from the trash: its folder shows it again. */
    const onTrashRestored = () => {
      setFeedback('success', t('driveRestored'));
      void load({ showLoading: false });
      refreshFolderFileCounts();
    };

    /** The space is gone for this user (deleted, or they left): back home. */
    const leaveSpaceSection = () => {
      void loadSpaces(true);
      selectDashboardSection({ kind: 'recent' });
    };

    // ----- pictures and videos full screen: unified onto PhotoViewer.vue
    const mediaViewer = ref<{ items: ViewerMediaItem[]; start: number; source: 'drive' | 'yandex' | 'space' } | null>(null);
    const mediaViewerCurrent = computed<ViewerMediaItem | null>(() => {
      const state = mediaViewer.value;
      if (!state || !state.items.length) return null;
      return state.items[Math.max(0, Math.min(state.start, state.items.length - 1))] ?? null;
    });
    const mediaViewerIsQspaceFile = computed(() => {
      const state = mediaViewer.value;
      const cur = mediaViewerCurrent.value;
      if (!state || !cur) return false;
      if (state.source === 'yandex' || cur.noReferrer) return false;
      return Boolean(cur.fileId && !cur.fileId.startsWith('y:') && !cur.fileId.startsWith('/'));
    });
    const mediaViewerIsYandexFile = computed(() => {
      const cur = mediaViewerCurrent.value;
      if (!cur) return false;
      return Boolean(cur.fileId && (cur.fileId.startsWith('yandex:') || cur.noReferrer));
    });
    const mediaViewerCanFavorite = computed(() => mediaViewerIsQspaceFile.value || mediaViewerIsYandexFile.value);
    const mediaViewerCanShare = computed(() => mediaViewerIsQspaceFile.value || mediaViewerIsYandexFile.value);
    const mediaViewerCanDelete = computed(() => mediaViewerIsQspaceFile.value);
    const mediaViewerCanInfo = computed(() => mediaViewerIsQspaceFile.value || mediaViewerIsYandexFile.value);
    const yandexViewerItem = (file: YandexItem): ViewerMediaItem => {
      const isVid = isYandexVideoItem(file);
      const uploadedAt = file.createdAt ?? file.modifiedAt ?? null;
      const modifiedAt = file.modifiedAt ?? file.createdAt ?? null;
      const takenAt = file.takenAt ?? file.createdAt ?? file.modifiedAt ?? null;
      return {
        fileId: `yandex:${file.path}`,
        hash: file.md5 || '',
        name: file.name,
        mime: file.mime || (isVid ? 'video/*' : 'image/*'),
        kind: isVid ? 'video' : 'photo',
        processed: false,
        takenAt,
        localTakenAt: takenAt,
        uploadedAt,
        modifiedAt,
        dateSource: file.takenAt ? 'exif' : 'file',
        width: null,
        height: null,
        durationSec: null,
        bytes: file.size ?? 0,
        folderId: yandexParentPath(file.path),
        favorite: layoutPrefs.isFavorite(`yandex:${file.path}`),
        albumIds: [],
        thumbhash: null,
        share: null,
        previewSrc: yandexPreviewUrl(file),
        resolveOriginalUrl: async () => (await yandexDisk.downloadLink(file.path)).href,
        ...(isVid
          ? {
              resolveStreamFallbackUrl: async () =>
                resolveDownloadUrl((await yandexDisk.streamLink(file.path)).url),
            }
          : {}),
        downloadAction: () => downloadYandexFile(file),
        noReferrer: true,
        yandexPath: file.path,
        publicUrl: file.publicUrl,
        md5: file.md5 ?? null,
        gpsLat: file.gpsLat ?? null,
        gpsLon: file.gpsLon ?? null,
        sizeBytes: file.size ?? undefined,
        mimeType: file.mime ?? undefined,
      };
    };
    /** Card pictures the folder's files found (hub-made for HEIC, RAW, videos): the viewer starts on them. */
    const folderDrivePreviews = ref<Readonly<Record<string, string>>>({});
    const driveViewerItem = (
      file: Partial<DriveItem> & { id: string; name: string; updatedAt?: string | null; kind?: DriveItem['kind'] | 'image' | 'video' },
    ): ViewerMediaItem => {
      const kindStr = String(file.kind ?? '');
      const isVid = kindStr === 'video' || (kindStr !== 'image' && kindStr !== 'photo' && isVideoFile(file as DriveItem));
      const hash = file.hash || (file as { sha256?: string }).sha256 || '';
      const takenAt = (file as { takenAt?: string | null }).takenAt ?? file.updatedAt ?? file.sortDate ?? null;
      return {
        fileId: file.id,
        hash,
        name: file.name,
        mime: file.mime || (isVid ? 'video/*' : 'image/*'),
        kind: isVid ? 'video' : 'photo',
        processed: Boolean(hash),
        videoRendition: (file as { videoRendition?: boolean }).videoRendition,
        takenAt,
        localTakenAt: takenAt,
        width: (file as { width?: number | null }).width ?? null,
        height: (file as { height?: number | null }).height ?? null,
        durationSec: (file as { durationSec?: number | null }).durationSec ?? null,
        bytes: file.sizeBytes ?? 0,
        folderId: file.folderId ?? file.parentId ?? null,
        favorite: layoutPrefs.isFavorite(`drive-file:${file.id}`),
        albumIds: [],
        thumbhash: null,
        share: null,
        previewSrc: folderDrivePreviews.value[file.id] ?? null,
        resolveOriginalUrl: async () => withInlineParam(resolveDownloadUrl((await driveApi.getDownloadLink(file.id)).url)),
        downloadAction: async () => {
          try {
            await downloadDriveFile(file.id, file.name);
          } catch (error) {
            setFeedback('error', error instanceof Error && error.message ? error.message : t('driveDownloadLinkFailed'));
          }
        },
        sizeBytes: file.sizeBytes ?? undefined,
        mimeType: file.mime ?? undefined,
      };
    };
    const isDriveMedia = (file: DriveItem) => isPictureFile(file) || isVideoFile(file);
    const isYandexMedia = (item: YandexItem) => isYandexMediaItem(item);
    /** A picture or a video of a Yandex folder: the folder's pictures and videos, from it. */
    const openYandexImage = (file: YandexItem) => {
      const media = yandexFiles.value.filter(isYandexMedia);
      const list = media.some((item) => item.path === file.path) ? media : [file];
      mediaViewer.value = {
        items: list.map(yandexViewerItem),
        start: Math.max(0, list.findIndex((item) => item.path === file.path)),
        source: 'yandex',
      };
    };
    const showDriveMedia = (items: ViewerMediaItem[], startIndex = 0) => {
      if (!items.length) return;
      const start = Math.max(0, Math.min(startIndex, items.length - 1));
      recordFileOpen('drive-file', items[start]?.fileId);
      mediaViewer.value = { items, start, source: 'drive' };
    };
    const openDriveMediaList = (list: DriveItem[], startIndex: number) => {
      showDriveMedia(list.map((item) => driveViewerItem(item)), startIndex);
    };
    /** A picture or a video of a QCanva folder: the folder's pictures and videos, from it. */
    const openDriveImage = (file: DriveItem) => {
      const media = activeDriveFiles.value.filter(isDriveMedia);
      const list = media.some((item) => item.id === file.id) ? media : [file];
      openDriveMediaList(list, list.findIndex((item) => item.id === file.id));
    };
    const openSpaceMedia = (items: SpaceMediaViewerItem[], start: number) => {
      if (!items.length) return;
      const mapped: ViewerMediaItem[] = items.map((item) => {
        const isYandex = Boolean(item.noReferrer || item.origin === 'yandex' || item.key.startsWith('y:'));
        const fileId = item.fileId || (isYandex ? item.key : item.key.replace(/^q:file:/, ''));
        const yandexPath = item.yandexPath ?? (isYandex && fileId.startsWith('yandex:') ? fileId.slice('yandex:'.length) : null);
        const hash = item.hash || '';
        return {
          fileId,
          hash,
          name: item.name,
          mime: item.mimeType || (item.kind === 'video' ? 'video/*' : 'image/*'),
          kind: item.kind === 'video' ? 'video' : 'photo',
          processed: Boolean(!isYandex && hash && item.mediaProcessed !== false),
          videoRendition: item.videoRendition,
          takenAt: item.date ?? null,
          localTakenAt: item.date ?? null,
          width: null,
          height: null,
          durationSec: null,
          bytes: item.sizeBytes ?? 0,
          folderId: null,
          favorite: isYandex
            ? Boolean(fileId && layoutPrefs.isFavorite(fileId.startsWith('yandex:') ? fileId : `yandex:${fileId}`))
            : (Boolean(fileId) && layoutPrefs.isFavorite(`drive-file:${fileId}`)),
          albumIds: spaceId.value ? [spaceId.value] : [],
          thumbhash: null,
          share: item.ownedByOther
            ? { rootFolderId: spaceId.value ?? '', rootName: '', ownerId: 'other', ownerName: '' }
            : null,
          previewSrc: item.preview ?? null,
          resolveOriginalUrl: async () => {
            const url = (await item.loadFull()) ?? '';
            return url ? withInlineParam(url) : '';
          },
          resolveStreamFallbackUrl: item.resolveStreamFallbackUrl,
          downloadAction: item.download,
          noReferrer: isYandex,
          yandexPath,
          sizeBytes: item.sizeBytes ?? undefined,
          mimeType: item.mimeType ?? undefined,
        };
      });
      mediaViewer.value = {
        items: mapped,
        start: Math.max(0, Math.min(start, mapped.length - 1)),
        source: 'space',
      };
    };
    const onMediaViewerPrev = () => {
      if (mediaViewer.value && mediaViewer.value.start > 0) {
        mediaViewer.value.start -= 1;
      }
    };
    const onMediaViewerNext = () => {
      if (mediaViewer.value && mediaViewer.value.start < mediaViewer.value.items.length - 1) {
        mediaViewer.value.start += 1;
      }
    };
    const onMediaViewerJump = (index: number) => {
      if (!mediaViewer.value) return;
      if (index >= 0 && index < mediaViewer.value.items.length) {
        mediaViewer.value.start = index;
      }
    };
    const onMediaViewerToggleFavorite = async () => {
      const state = mediaViewer.value;
      const cur = mediaViewerCurrent.value;
      if (!state || !cur) return;
      if (mediaViewerIsYandexFile.value) {
        const favKey = cur.fileId.startsWith('yandex:') ? cur.fileId : `yandex:${cur.fileId}`;
        const nextFav = !cur.favorite;
        if (layoutPrefs.isFavorite(favKey) !== nextFav) {
          layoutPrefs.toggleFavorite(favKey);
        }
        state.items[state.start] = { ...cur, favorite: nextFav };
        return;
      }
      if (!mediaViewerIsQspaceFile.value) return;
      const nextFav = !cur.favorite;
      const key = `drive-file:${cur.fileId}`;
      rememberedFavoriteMeta[key] = { id: cur.fileId, name: cur.name, kind: 'drive-file' };
      if (layoutPrefs.isFavorite(key) !== nextFav) {
        layoutPrefs.toggleFavorite(key);
      }
      state.items[state.start] = { ...cur, favorite: nextFav };
      try {
        await photosApi.edit(cur.fileId, { favorite: nextFav });
      } catch {
        // Non-indexed files still persist favorite state in layoutPrefs.
      }
    };
    const onMediaViewerPanelChanged = (change: { fileId: string; favorite?: boolean; albumIds?: string[] }) => {
      const state = mediaViewer.value;
      if (!state) return;
      const idx = state.items.findIndex((item) => item.fileId === change.fileId);
      if (idx < 0) return;
      const prev = state.items[idx]!;
      const nextItem: ViewerMediaItem = {
        ...prev,
        ...(change.favorite !== undefined ? { favorite: change.favorite } : {}),
        ...(change.albumIds !== undefined ? { albumIds: change.albumIds } : {}),
      };
      state.items[idx] = nextItem;
      if (change.favorite !== undefined) {
        if (prev.noReferrer || change.fileId.startsWith('yandex:')) {
          const favKey = change.fileId.startsWith('yandex:') ? change.fileId : `yandex:${change.fileId}`;
          if (layoutPrefs.isFavorite(favKey) !== change.favorite) {
            layoutPrefs.toggleFavorite(favKey);
          }
        } else {
          const key = `drive-file:${change.fileId}`;
          rememberedFavoriteMeta[key] = { id: change.fileId, name: prev.name, kind: 'drive-file' };
          if (layoutPrefs.isFavorite(key) !== change.favorite) {
            layoutPrefs.toggleFavorite(key);
          }
        }
      }
      if (change.albumIds !== undefined) {
        void loadSpaces(true);
        void spaceView.value?.reload?.();
      }
    };
    const onMediaViewerShare = async () => {
      const cur = mediaViewerCurrent.value;
      if (!cur) return;
      if (mediaViewerIsYandexFile.value) {
        const yPath = cur.yandexPath || (cur.fileId.startsWith('yandex:') ? cur.fileId.slice('yandex:'.length) : '');
        if (!yPath) return;
        openUnifiedShare({
          targetType: 'yandex_ref',
          path: yPath,
          isDir: false,
          title: cur.name || yPath.split('/').filter(Boolean).pop() || t('yandexDisk'),
        });
        return;
      }
      if (!mediaViewerIsQspaceFile.value) return;
      openUnifiedShare({
        targetType: 'file',
        targetId: cur.fileId,
        title: cur.name || t('share'),
      });
    };
    const onMediaViewerSelectTag = (tag: string) => {
      mediaViewer.value = null;
      onSearchSelectTag(tag);
    };
    const onMediaViewerTransferToQspace = (item: ViewerMediaItem) => {
      const yandexPath = item.yandexPath || (item.fileId.startsWith('yandex:') ? item.fileId.slice('yandex:'.length) : '');
      if (!yandexPath) return;
      mediaViewer.value = null;
      openYandexTransferModal([yandexPath]);
    };
    const onMediaViewerDelete = async () => {
      const state = mediaViewer.value;
      const cur = mediaViewerCurrent.value;
      if (!state || !cur || !mediaViewerIsQspaceFile.value) return;
      const confirmed = await confirmDialog({
        title: t('yandexDeleteTitle').replace('{name}', cur.name || t('untitled')),
        confirmLabel: t('delete'),
        cancelLabel: t('cancel'),
        danger: true,
      });
      if (!confirmed) return;
      try {
        const feedback = prepareDeleteFeedback();
        await driveApi.trashFile(cur.fileId);
        feedback();
        const nextItems = state.items.filter((_, idx) => idx !== state.start);
        if (!nextItems.length) {
          mediaViewer.value = null;
        } else {
          mediaViewer.value = {
            ...state,
            items: nextItems,
            start: Math.min(state.start, nextItems.length - 1),
          };
        }
        setFeedback('success', t('deletedNamed').replace('{title}', cur.name || t('untitled')));
        folderFilesRefreshKey.value += 1;
        sidebarDriveFiles.forget();
        refreshFolderFileCounts();
        void spaceView.value?.reload?.();
        void loadSpaces(true);
        (galleryViewRef.value as { refresh?: (opts?: { clearSelection?: boolean; invalidateFolders?: boolean }) => void } | null)?.refresh?.({ clearSelection: true, invalidateFolders: true });
        gallerySidebarRef.value?.invalidateFolderFilesCache?.();
        void load({ showLoading: false });
      } catch (error) {
        setFeedback('error', error instanceof Error && error.message ? error.message : t('spaceActionFailed'));
      }
    };
    /** A file of the sidebar's Yandex tree: a picture or a video opens, a Markdown file opens as a document, anything else downloads. */
    const openYandexSidebarFile = (item: YandexItem) => {
      mobileSidebarOpen.value = false;
      if (isYandexMedia(item)) {
        const siblings = yandexFiles.value.filter(isYandexMedia);
        const list = siblings.some((s) => s.path === item.path) ? siblings : [item];
        mediaViewer.value = {
          items: list.map(yandexViewerItem),
          start: Math.max(0, list.findIndex((s) => s.path === item.path)),
          source: 'yandex',
        };
      }
      else if (isMarkdownFile(item)) openYandexMarkdown(item);
      else void downloadYandexFile(item);
    };
    const downloadYandexFile = async (item: YandexItem) => {
      try {
        const { href } = await yandexDisk.downloadLink(item.path);
        downloadYandexLink(href, item.name);
      } catch (error) {
        setFeedback('error', error instanceof Error && error.message ? error.message : t('driveDownloadLinkFailed'));
      }
    };

    // ----- Markdown files: opened in TextDocumentView instead of downloading
    const { show: showToast } = useToast();
    const openMarkdownAsTextDocument = async (content: string, title: string, targetFolderId?: string | null) => {
      const candidate = targetFolderId || (activeSection.value.kind === 'folder' ? activeFolder.value?.id : undefined);
      const ownedFolderId = candidate && ownResourceFolders.value.some((f) => f.id === candidate) ? candidate : undefined;
      const folderId = await resolveCreateFolderId(ownedFolderId);
      const created = await textDocuments.create({ title, folderId });
      await importMarkdownContent(created.id, content);
      rememberCreatedResource('text-document', created);
      recordDashboardReturnOrigin();
      router.push(buildResourcePath('text-document', created.slug || created.id));
    };
    const isDriveFileWritable = (file: { folderId?: string | null; ownerId?: string | null }): boolean => {
      if (!isLoggedIn) return false;
      const myId = currentUser.value?.id;
      if (file.ownerId && myId && file.ownerId === myId) return true;
      if (file.folderId === 'root') return true;
      if (!file.folderId) {
        if (activeSection.value.kind === 'folder' && activeFolder.value) {
          const role = String(activeFolder.value.role || '');
          return role !== 'read' && role !== 'viewer';
        }
        return true;
      }
      const folder = allResourceFolders.value.find((f) => f.id === file.folderId);
      if (!folder) return true;
      const role = String(folder.role || '');
      return role !== 'read' && role !== 'viewer';
    };
    const openingDriveMarkdownIds = new Set<string>();
    const openDriveMarkdownAsDocument = async (file: { id: string; name?: string; folderId?: string | null }) => {
      const startFullPath = router.currentRoute?.value?.fullPath;
      const bound = await driveApi.bindDriveFileToTextDocument(file.id);
      if (homeRootDriveFiles.value.some((entry) => entry.id === file.id)) {
        homeRootDriveFiles.value = homeRootDriveFiles.value.filter((entry) => entry.id !== file.id);
      }
      folderFilesRefreshKey.value += 1;
      sidebarDriveFiles.forget();
      refreshFolderFileCounts();
      void refreshFoldersQuietly();
      if (router.currentRoute?.value?.fullPath !== startFullPath) return;
      recordDashboardReturnOrigin();
      const curPath = currentRoutePath();
      if (curPath === '/files' || curPath.startsWith('/files/')) {
        const targetFolderId = file.folderId && file.folderId !== 'root'
          ? file.folderId
          : (activeSection.value.kind === 'folder' ? activeFolder.value?.id ?? null : null);
        const folderSegs = targetFolderId ? buildFolderPathSegments(targetFolderId, allResourceFolders.value) : [];
        const mdPath = buildFilesMarkdownPath(folderSegs, file.name || bound.title || bound.slug || bound.id);
        rememberHierarchicalDoc(mdPath, {
          docId: bound.id,
          slug: bound.slug ?? null,
          fileId: file.id,
          folderId: targetFolderId,
          name: file.name || bound.title || bound.id,
        });
        router.push(mdPath);
        return;
      }
      router.push(buildResourcePath('text-document', bound.slug || bound.id));
    };
    const openDriveMarkdownFile = (
      file: {
        id: string;
        name: string;
        updatedAt?: string | null;
        folderId?: string | null;
      },
      options: { allowImport: boolean },
    ) => {
      const key = registerMarkdownFileSource({
        key: `drive-file:${file.id}`,
        name: file.name,
        date: file.updatedAt ?? null,
        loadText: async () => {
          const { url } = await driveApi.getDownloadLink(file.id);
          return fetchMarkdownTextFromUrl(resolveDownloadUrl(url));
        },
        download: async () => {
          await downloadDriveFile(file.id, file.name);
        },
        ...(options.allowImport
          ? {
              openAsDocumentMode: 'import' as const,
              openAsDocument: (content: string, title: string) => openMarkdownAsTextDocument(content, title, file.folderId),
            }
          : {}),
      });
      recordDashboardReturnOrigin();
      router.push({ name: 'markdown-file', params: { key: encodeFileSourceKey(key) } });
    };
    const openDriveMarkdown = async (file: {
      id: string;
      name: string;
      updatedAt?: string | null;
      folderId?: string | null;
      ownerId?: string | null;
      hash?: string | null;
    }) => {
      if (openingDriveMarkdownIds.has(file.id)) return;
      recordFileOpen('drive-file', file.id);
      if (isDriveFileWritable(file)) {
        openingDriveMarkdownIds.add(file.id);
        try {
          await openDriveMarkdownAsDocument(file);
        } catch (error) {
          const msg = isFileBytesUnavailableError(error) ? t('markdownBytesUnavailable') : t('markdownBindFailed');
          setFeedback('error', msg);
          showToast(msg, 'error');
          openDriveMarkdownFile(file, {
            allowImport: isLoggedIn && (error as { status?: number } | null)?.status === 403,
          });
        } finally {
          openingDriveMarkdownIds.delete(file.id);
        }
        return;
      }
      openDriveMarkdownFile(file, { allowImport: isLoggedIn });
    };
    const openYandexMarkdownFile = (file: YandexItem) => {
      const key = registerMarkdownFileSource({
        key: `yandex:${file.path}`,
        name: file.name,
        date: file.modifiedAt,
        loadText: async () => {
          try {
            const bytes = await fetchYandexContent(file.path);
            return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
          } catch {
            const { href } = await yandexDisk.downloadLink(file.path);
            return fetchMarkdownTextFromUrl(href, { referrerPolicy: 'no-referrer' });
          }
        },
        download: async () => {
          const { href } = await yandexDisk.downloadLink(file.path);
          downloadYandexLink(href, file.name);
        },
        ...(isLoggedIn
          ? {
              openAsDocumentMode: 'import' as const,
              openAsDocument: (content: string, title: string) => openMarkdownAsTextDocument(content, title),
            }
          : {}),
      });
      recordDashboardReturnOrigin();
      router.push({ name: 'markdown-file', params: { key: encodeFileSourceKey(key) } });
    };
    const dashboardPath = () => router.currentRoute?.value?.fullPath?.split('?')[0];
    /** The file being bound; a later click replaces it, so only the last one opens. */
    let openingYandexMarkdown: string | null = null;
    /** An own Yandex Disk .md opens as a document whose edits go back to the file. */
    const openYandexMarkdown = async (file: YandexItem) => {
      if (!isLoggedIn) {
        openYandexMarkdownFile(file);
        return;
      }
      if (openingYandexMarkdown === file.path) return;
      openingYandexMarkdown = file.path;
      const startPath = dashboardPath();
      const stillWanted = () => openingYandexMarkdown === file.path && dashboardPath() === startPath;
      try {
        const bound = await yandexDisk.bindMarkdown(file.path);
        if (!stillWanted()) return;
        rememberCreatedResource('text-document', bound);
        recordDashboardReturnOrigin();
        const curPath = currentRoutePath();
        if (curPath.startsWith('/clouds/yandex')) {
          const mdPath = buildCloudPath('yandex', file.path);
          rememberHierarchicalDoc(mdPath, {
            docId: bound.id,
            slug: bound.slug ?? null,
            yandexPath: file.path,
            name: file.name,
          });
          router.push(mdPath);
          return;
        }
        router.push(buildResourcePath('text-document', bound.slug || bound.id));
      } catch (error) {
        if (!stillWanted()) return;
        const tooLarge = (error as ApiError | null)?.body?.code === 'yandex_md_too_large';
        const msg = tooLarge
          ? t('markdownTooLarge')
          : isYandexReconnectError(error) ? t('yandexReconnectTitle') : t('markdownBindFailed');
        setFeedback('error', msg);
        showToast(msg, 'error');
        openYandexMarkdownFile(file);
      } finally {
        if (openingYandexMarkdown === file.path) openingYandexMarkdown = null;
      }
    };
    const openSpaceMarkdown = (item: MarkdownViewerItem) => {
      const key = registerMarkdownFileSource({
        ...item,
        ...(isLoggedIn && !item.openAsDocument && !item.bindAsDocument
          ? {
              openAsDocumentMode: 'import' as const,
              openAsDocument: (content: string, title: string) => openMarkdownAsTextDocument(content, title),
            }
          : {}),
      });
      recordDashboardReturnOrigin();
      router.push({ name: 'markdown-file', params: { key: encodeFileSourceKey(key) } });
    };
    const uploadTaskIds = new Map<string, string>();
    const uploadByteDetail = (size: number, percent: number) => {
      const loaded = Math.round(size * Math.min(100, Math.max(0, percent)) / 100);
      return `${formatFileSize(loaded)} / ${formatFileSize(size)}`;
    };
    const registerUploadBatch = (batch: Array<{ id: string; name: string; size: number }>) => {
      for (const item of batch) {
        const taskId = activityJournal.startTask({
          kind: 'upload',
          title: item.name,
          detail: uploadByteDetail(item.size, 0),
          progress: 0,
          weight: Math.max(1, item.size),
          cancellable: true,
          cancel: () => cancelUpload(item.id),
        });
        uploadTaskIds.set(item.id, taskId);
      }
    };

    /** Uploads to the Yandex folder go through the same panel as the Drive's. */
    const uploadToYandex = async (files: File[], path: string) => {
      if (!files.length) return;
      const batch = files.map((file) => ({
        id: `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        name: file.name,
        size: file.size,
        progress: 0,
        status: 'uploading' as const,
      }));
      uploads.value = [...batch.map(({ file: _file, ...row }) => row), ...uploads.value];
      registerUploadBatch(batch);
      uploadPanelOpen.value = true;
      await runDashboardUploads(batch.map(({ id, file }) => ({
        id,
        start: () => uploadYandexFile(joinYandexPath(path, file.name), file, (percent) => setUploadProgress(id, percent)),
      })));
      const succeeded = batch.some(({ id }) => uploadRowOf(id)?.status === 'done');
      if (succeeded) {
        void invalidateYandexFolderCache([path, '/']);
        onYandexDiskChanged();
      }
    };
    /** Back from Yandex's consent page: `?space=yandex&yandex=connected|error`. */
    const takeYandexReturn = (): boolean => {
      if (typeof window === 'undefined' || props.linkShare) return false;
      const url = new URL(window.location.href);
      const space = url.searchParams.get('space');
      const result = url.searchParams.get('yandex');
      if (space !== 'yandex' && !result) return false;
      // Deep links with `path` or `yandexFile` (without OAuth `yandex=connected|error`) are handled by takeAddressSection.
      if (!result && (url.searchParams.get('path') || url.searchParams.get('yandexFile'))) {
        return false;
      }
      const targetPath = normalizeYandexAlbumPath(url.searchParams.get('path') || '/');
      if (isLoggedIn) activeSection.value = { kind: 'yandex', path: targetPath };
      if (result === 'connected') setFeedback('success', t('yandexConnected'));
      else if (result === 'error') setFeedback('error', url.searchParams.get('reason') === 'denied' ? t('yandexConnectDenied') : t('yandexConnectFailed'));
      void loadYandexStatus(true);
      for (const key of ['space', 'yandex', 'reason', 'path']) url.searchParams.delete(key);
      const query = Object.fromEntries(url.searchParams.entries());
      const yandexCanonical = buildCloudPath('yandex', targetPath);
      lastSyncedRoutePath = normalizePathname(yandexCanonical);
      if (typeof router?.replace === 'function') {
        void router.replace(parseExplorerPath(currentRoutePath()) ? { path: yandexCanonical, query } : { query });
      } else {
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
      }
      return true;
    };

    /**
     * Upload files from the device into a folder's Drive (dashboard folders
     * and Drive folders are the same folders): the folder asked for (a
     * folder's own "+"), else the Add menu's "Create in", else Unsorted, as
     * for anything created. The status bar follows all of them by bytes.
     */
    const folderFilesRefreshKey = ref(0);
    /** Uploads, newest first: each file its own progress, cancel and outcome (DashboardUploadPanel). */
    const uploads = ref<Array<DashboardUpload & { abort?: () => void }>>([]);
    const uploadPanelOpen = ref(false);
    /** "n/m" and the ring of the panel and its badge, taken every half second while files run. */
    const uploadSummary = useUploadSummary(uploads);
    /** Nothing runs any more: the finished files go, and the badge with them. */
    const clearFinishedUploads = () => {
      for (const item of uploads.value) {
        if (item.status !== 'uploading') {
          const taskId = uploadTaskIds.get(item.id);
          if (taskId) {
            activityJournal.removeTask(taskId);
            uploadTaskIds.delete(item.id);
          }
        }
      }
      uploads.value = uploads.value.filter((item) => item.status === 'uploading');
      uploadPanelOpen.value = false;
    };
    const cancelUpload =(id: string) => {
      const upload = uploads.value.find((item) => item.id === id);
      if (!upload || upload.status !== 'uploading') return;
      upload.status = 'cancelled';
      upload.abort?.();
      const taskId = uploadTaskIds.get(id);
      if (taskId) activityJournal.cancelTask(taskId);
    };
    /**
     * Every upload of the panel (QCanva's and Yandex Disk's): three at a time,
     * a dropped one started again once the page is back (upload-queue.ts),
     * and the screen kept on while any runs - a dark phone freezes them.
     */
    const uploadRowOf = (id: string) => uploads.value.find((item) => item.id === id);
    const setUploadProgress = (id: string, percent: number) => {
      const row = uploadRowOf(id);
      if (row && row.status === 'uploading') {
        const rounded = Math.round(percent);
        row.progress = rounded;
        const taskId = uploadTaskIds.get(id);
        if (taskId) {
          activityJournal.updateTask(taskId, {
            progress: rounded,
            detail: uploadByteDetail(row.size, rounded),
          });
        }
      }
    };
    const uploadWakeLock = createUploadWakeLock(() => uploads.value.some((item) => item.status === 'uploading'));
    watch(() => uploads.value.some((item) => item.status === 'uploading'), () => { void uploadWakeLock.sync(); });
    onBeforeUnmount(() => uploadWakeLock.dispose());
    // In the Android app every file goes to the app's own queue at once (it runs
    // three at a time, in the background too); a page frozen in the background
    // could not hand over the rest later.
    const runDashboardUploads = (jobs: UploadJob[]) => runUploadQueue(jobs, {
      concurrency: nativeUploadAvailable() ? jobs.length : 3,
      isCancelled: (id) => uploadRowOf(id)?.status === 'cancelled',
      onAttempt: (id, attempt) => {
        const row = uploadRowOf(id);
        if (!row) return;
        row.abort = () => attempt.abort();
        row.progress = 0;
        const taskId = uploadTaskIds.get(id);
        if (taskId) {
          activityJournal.updateTask(taskId, {
            progress: 0,
            detail: uploadByteDetail(row.size, 0),
          });
        }
      },
      onDone: (id) => {
        const row = uploadRowOf(id);
        if (row && row.status === 'uploading') {
          row.progress = 100;
          row.status = 'done';
          const taskId = uploadTaskIds.get(id);
          if (taskId) activityJournal.completeTask(taskId, formatFileSize(row.size));
        }
      },
      onError: (id, error) => {
        const row = uploadRowOf(id);
        if (!row || row.status === 'cancelled') return;
        row.status = 'error';
        row.errorMessage = error instanceof Error && error.message ? error.message : t('driveUploadFailed');
        // Not retried by itself (the hub frees the space in minutes): the person sends it again.
        const job = isHubDropBusy(error) ? jobs.find((item) => item.id === id) : undefined;
        if (job) row.retry = () => { void retryUpload(job); };
        const taskId = uploadTaskIds.get(id);
        if (taskId) activityJournal.failTask(taskId, row.errorMessage, row.retry);
      },
    });
    /** What a retried upload still owes its caller: joining the Space it was started from. */
    const afterUploadRetry = new Map<string, () => Promise<unknown>>();
    const retryUpload = async (job: UploadJob) => {
      const row = uploadRowOf(job.id);
      if (!row || row.status !== 'error') return;
      row.retry = undefined;
      row.errorMessage = undefined;
      row.progress = 0;
      row.status = 'uploading';
      const oldTaskId = uploadTaskIds.get(job.id);
      if (oldTaskId) activityJournal.removeTask(oldTaskId);
      registerUploadBatch([row]);
      await runDashboardUploads([job]);
      if (uploadRowOf(job.id)?.status === 'done') {
        await afterUploadRetry.get(job.id)?.();
        if (replacedDocJobs.has(job.id)) await reloadAfterReplacedDoc();
      }
      folderFilesRefreshKey.value += 1;
      refreshFolderFileCounts();
      if (activeSection.value.kind === 'gallery') refreshGalleryView();
    };
    const replacedDocJobs = new Set<string>();
    const reloadAfterReplacedDoc = async () => {
      if (isLoggedIn) await load({ showLoading: false });
      else {
        await refreshFoldersQuietly();
        refreshFolderFileCounts();
      }
    };
    /**
     * The upload is saved; this is the Space's part of it. A failure stays in the journal and is said by
     * the app, not by this screen: «Retry» can be pressed there after the dashboard is gone.
     */
    const addUploadedToSpace = async (space: UploadSpace, fileIds: string[]): Promise<boolean> => {
      if (!fileIds.length) return false;
      try {
        await spacesApi.addItems(space.id, fileIds);
      } catch (err) {
        const message = t(fileIds.length === 1 ? 'spaceUploadNotAddedOne' : 'spaceUploadNotAddedMany')
          .replace('{space}', space.name)
          .replace('{reason}', spaceAddReason(err, t));
        useToast().show(message, 'error', 8000);
        activityJournal.failTask(activityJournal.startTask({ kind: 'upload', title: space.name, detail: message }), message);
        return false;
      }
      await loadSpaces(true);
      return true;
    };
    const uploadFiles = async (files: File[], explicitFolderId?: string, targetSpace?: UploadSpace): Promise<string[]> => {
      if (!files.length) return [];
      const folderId = await resolveCreateFolderId(explicitFolderId);
      if (!folderId) return [];
      const { cancelled, plan } = await resolveUploadConflicts(folderId, files);
      if (cancelled || !plan.length) return [];
      if (folderId !== 'root' && !allResourceFolders.value.some((folder) => folder.id === folderId)) {
        await refreshFoldersQuietly();
      }
      const batch = plan.map(({ file, onConflict, replacedDoc }) => {
        const id = `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const existingPreview = getLocalPreview({ name: file.name, size: file.size });
        const preview = existingPreview
          ? (aliasUploadedFilePreview({ name: file.name, size: file.size }, id), null)
          : registerUploadedFilePreview(file, id);
        return {
          id,
          file,
          preview,
          name: file.name,
          size: file.size,
          progress: 0,
          status: 'uploading' as const,
          onConflict,
          replacedDoc,
        };
      });
      uploads.value = [...batch.map(({ file: _file, preview: _preview, onConflict: _onConflict, replacedDoc: _replacedDoc, ...row }) => row), ...uploads.value];
      registerUploadBatch(batch);
      uploadPanelOpen.value = true;
      const uploadedByJob = new Map<string, string[]>();
      if (targetSpace) {
        for (const { id } of batch) afterUploadRetry.set(id, () => addUploadedToSpace(targetSpace, uploadedByJob.get(id) ?? []));
      }
      const uploadedIds: string[] = [];
      let replacedTextDoc = false;
      await runDashboardUploads(batch.map(({ id, file, preview, onConflict, replacedDoc }) => ({
        id,
        start: () => {
          const onProgress = (percent: number) => setUploadProgress(id, percent);
          const handle = onConflict
            ? driveApi.uploadFile(folderId, file, { onProgress, onConflict })
            : driveApi.uploadFile(folderId, file, onProgress);
          return {
            abort: handle.abort,
            promise: handle.promise.then((res) => {
              if (replacedDoc) {
                replacedTextDoc = true;
                replacedDocJobs.add(id);
              }
              const itemIds: string[] = [];
              for (const item of res?.items ?? []) {
                if (item?.id) {
                  uploadedIds.push(item.id);
                  itemIds.push(item.id);
                }
              }
              if (itemIds.length > 0) {
                uploadedByJob.set(id, itemIds);
                if (preview) {
                  preview.bindIds(itemIds);
                } else {
                  aliasUploadedFilePreview({ tempId: id, name: file.name, size: file.size }, itemIds);
                }
              }
              void uploadClientPreviewForItems(file, res?.items);
              return res;
            }),
          };
        },
      })));
      folderFilesRefreshKey.value += 1;
      if (replacedTextDoc) await reloadAfterReplacedDoc();
      else refreshFolderFileCounts();
      if (activeSection.value.kind === 'gallery') {
        refreshGalleryView();
      }
      return [...new Set(uploadedIds)];
    };

    const transferStatusText = computed(() => {
      const status = downloadStatus.value;
      if (status.phase === 'collect') return t('downloadCollecting').replace('{done}', String(status.done)).replace('{total}', String(status.total));
      if (status.phase === 'pack') return t('downloadPacking');
      if (status.phase === 'done') return status.failed ? t('downloadDonePartly').replace('{n}', String(status.failed)) : t('downloadDone');
      return t('downloadFailed');
    });
    const transferStatusPercent = computed(() => {
      const status = downloadStatus.value;
      if (status.phase === 'done' || status.phase === 'error') return 100;
      return status.phase === 'pack' ? 95 : Math.round(status.done / Math.max(1, status.total) * 90);
    });

    const { bulkDelete } = useDashboardBulkDelete<FolderItem | { type: 'folder'; id: string }, DriveItem, YandexItem>({
      getItems: () => [...bulkDeletable.value, ...bulkFolders.value],
      getFeedbackKeys: (items, files, yandex) => {
        const inSpace = activeSection.value.kind === 'space';
        return [
          ...items.map((item) => (inSpace ? 'q:' : '') + selectionKey(item)),
          ...files.map((file) => (inSpace ? 'q:file:' : 'drive-file:') + file.id),
          ...yandex.map((file) => 'yandex:' + file.path),
        ];
      },
      getDriveFiles: () => bulkDeletableDriveFiles.value,
      getYandexFiles: () => selectedYandexFiles.value,
      getSkippedCount: () => Math.max(0, selectedKeys.value.length - bulkDeleteCount.value),
      confirm: async ({ items, driveFiles, yandex, skipped }) => confirmDialog({
        title: t('bulkDeleteTitle').replace('{n}', String(items + driveFiles + yandex)),
        message: [
          bulkFolders.value.length ? t('bulkDeleteFoldersNote').replace('{n}', String(bulkFolders.value.length)) : '',
          skipped ? t('bulkDeleteSkipped').replace('{n}', String(skipped)) : '',
        ].filter(Boolean).join(' ') || undefined,
        confirmLabel: t('delete'),
        danger: true,
      }),
      runAction: (task) => runAction('bulk-delete', task, t('bulkDeleted').replace('{n}', String(bulkDeleteCount.value))).then(() => undefined),
      deleteItem: async (item) => {
        if (item.type === 'folder') {
          await resourceFolders.delete(item.id);
        } else if (item.type === 'canvas') {
          await canvas.delete(item.id);
          forgetResourceTab('canvas', item.id);
        } else if (item.type === 'html-document') {
          await htmlDocuments.delete(item.id);
          forgetResourceTab('html', item.id);
        } else if (item.type === 'text-document') {
          await textDocuments.delete(item.id);
          forgetResourceTab('doc', item.id);
        } else {
          await interactiveTemplates.delete(item.id);
          forgetResourceTab('template', item.id);
        }
      },
      trashDriveFile: (file) => driveApi.trashFile(file.id),
      removeYandexFile: (file) => yandexDisk.remove(file.path).then(settleYandexOutcome),
      afterSuccess: async ({ items, driveFiles, yandex }) => {
        if (yandex.length) {
          yandexRefreshKey.value += 1;
          void invalidateYandexFolderCache(yandex.map((f) => f.path));
        }
        if (driveFiles.length) {
          folderFilesRefreshKey.value += 1;
          refreshFolderFileCounts();
        }
        if (items.some((item) => item.type === 'folder')) {
          galleryViewRef.value?.refresh?.({ clearSelection: false, invalidateFolders: true });
          gallerySidebarRef.value?.invalidateFolderFilesCache?.();
        }
        const deleted = new Set(items.map(selectionKey));
        own.value = own.value.filter((item) => !deleted.has(selectionKey(item)));
        interactiveTemplateItems.value = interactiveTemplateItems.value.filter((item) => !deleted.has(selectionKey({ type: 'interactive-template', id: item.id })));
        clearSelection();
        if (activeSection.value.kind === 'space') {
          await Promise.all([load(), spaceView.value?.reload(), loadSpaces(true)]);
        } else {
          await load();
        }
      },
    });

    const togglePinned = async (item: FolderItem) => {
      closeCardMenu();
      const nextPinned = !item.pinned;
      const updated = item.type === 'canvas'
        ? await runAction(
          `pin-canvas-${item.id}`,
          () => canvas.update(item.id, { pinned: nextPinned }),
          nextPinned ? t('canvasPinned') : t('canvasUnpinned'),
        )
        : item.type === 'html-document'
          ? await runAction(
            `pin-html-document-${item.id}`,
            () => htmlDocuments.update(item.id, { pinned: nextPinned }),
            nextPinned ? t('htmlPinned') : t('htmlUnpinned'),
          )
          : await runAction(
            `pin-text-document-${item.id}`,
            () => textDocuments.update(item.id, { pinned: nextPinned }),
            nextPinned ? t('documentPinned') : t('documentUnpinned'),
          );
      if (!updated) return;
      if (item.type === 'canvas') {
        applyCanvasUpdate(updated);
        return;
      }
      await load();
    };

    const applyCanvasUpdate = (updatedRaw: any) => {
      const updated = normalizeCanvas(updatedRaw, false);
      const patch = (items: CanvasRecord[]) => {
        const target = items.find((item) => item.id === updated.id);
        if (!target) return;
        target.folder = updated.folder;
        target.tags = updated.tags;
        target.title = updated.title;
        target.pinned = updated.pinned;
        target.allowPublicEdit = updated.allowPublicEdit;
      };
      patch(own.value);
      patch(shared.value);
      patch(publicCanvases.value);
    };

    /**
     * The folder body scrolls (max-height + overflow-y), which clips an absolutely
     * positioned menu. On desktop the menu is therefore pinned to the viewport at
     * the trigger's position. Below 720px the stylesheet turns it into a bottom
     * sheet, so no inline position is applied there.
     */
    const cardMenuStyle = ref<Record<string, string> | null>(null);
    const CARD_MENU_WIDTH = 220;
    const CARD_MENU_GAP = 6;
    const CARD_MENU_MIN_SPACE = 200;

    // Above the dashboard's phone width a card menu floats by its trigger; below it is a sheet.
    const isFloatingMenuLayout = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && !matchesMedia(LAYOUT.dashboardPhone);

    const computeCardMenuStyle = (trigger: EventTarget | null) => {
      if (!isFloatingMenuLayout()) return null;
      const element = trigger as HTMLElement | null;
      if (!element?.getBoundingClientRect) return null;
      const rect = element.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      // Right-align with the trigger, but keep the whole menu on screen.
      const left = Math.max(
        12,
        Math.min(rect.right - CARD_MENU_WIDTH, viewportWidth - CARD_MENU_WIDTH - 12),
      );
      const spaceBelow = viewportHeight - rect.bottom;
      const style: Record<string, string> = {
        position: 'fixed',
        left: `${Math.round(left)}px`,
        right: 'auto',
        width: `${CARD_MENU_WIDTH}px`,
        overflowY: 'auto',
      };
      if (spaceBelow < CARD_MENU_MIN_SPACE && rect.top > spaceBelow) {
        // Not enough room underneath, so hang the menu above the trigger.
        style.top = 'auto';
        style.bottom = `${Math.round(viewportHeight - rect.top + CARD_MENU_GAP)}px`;
        style.maxHeight = `${Math.max(120, Math.round(rect.top - CARD_MENU_GAP - 12))}px`;
      } else {
        style.top = `${Math.round(rect.bottom + CARD_MENU_GAP)}px`;
        style.bottom = 'auto';
        style.maxHeight = `${Math.max(120, Math.round(spaceBelow - CARD_MENU_GAP - 12))}px`;
      }
      return style;
    };

    const onFolderBodyScroll = () => {
      if (openMenuCanvasId.value) closeCardMenu();
    };

    const closeSidebarAccountMenu = () => {
      const root = dashboardMain.value?.closest('.app-layout');
      root?.querySelector<HTMLElement>('[data-account-menu-backdrop]')?.click();
    };

    const toggleCardMenu = (canvasId: string, event?: Event) => {
      closeSidebarAccountMenu();
      openControlMenu.value = '';
      const closing = openMenuCanvasId.value === canvasId;
      openMenuCanvasId.value = closing ? '' : canvasId;
      cardMenuStyle.value = closing ? null : computeCardMenuStyle(event?.currentTarget ?? null);
    };

    const closeCardMenu = () => {
      openMenuCanvasId.value = '';
      openControlMenu.value = '';
      cardMenuStyle.value = null;
    };

    type ResourceMenuContext = 'owned' | 'shared' | 'public' | 'interactive';

    const resourceActions = (item: FolderItem, context: ResourceMenuContext): DashboardResourceActionItem[] => {
      if (context === 'shared') {
        return [{ key: 'move-to-folder', label: t('moveToGroup') }];
      }
      if (context === 'public') {
        return [
          { key: 'move-to-folder', label: t('moveToGroup') },
          { key: 'hide-from-public', label: t('hideFromPublic'), visible: admin.value, danger: true },
        ];
      }
      if (context === 'interactive') {
        return [
          { key: 'move-to-folder', label: t('moveToGroup') },
          { key: 'delete', label: t('delete'), visible: item.role === 'owner', danger: true },
        ];
      }
      return [
        { key: 'move-to-folder', label: t('moveToGroup') },
        { key: 'duplicate', label: t('duplicate') },
        { key: 'description', label: t('description') },
        { key: 'tags', label: t('editTags') },
        { key: 'pin', label: item.pinned ? t('unpin') : t('pin') },
        { key: 'transfer', label: t('transferOwnership') },
        { key: 'delete', label: t('delete'), danger: true },
      ];
    };

    const handleResourceAction = async (item: FolderItem, action: DashboardResourceAction) => {
      switch (action) {
        case 'move-to-folder':
          if (item.type === 'canvas') openMoveFolderModal(item);
          else if (item.type === 'html-document') openMoveHtmlFolderModal(item);
          else if (item.type === 'text-document') openMoveTextDocumentFolderModal(item);
          else openMoveInteractiveTemplateFolderModal(item);
          return;
        case 'duplicate':
          if (item.type === 'canvas') await duplicateCanvas(item);
          else if (item.type === 'html-document') await duplicateHtmlDocument(item);
          else if (item.type === 'text-document') await duplicateTextDocument(item);
          return;
        case 'description':
          openDescriptionModal(item);
          return;
        case 'tags':
          openTagsModal(item);
          return;
        case 'pin':
          if (item.type !== 'interactive-template') await togglePinned(item);
          return;
        case 'transfer':
          openTransferModal(item);
          return;
        case 'delete':
          if (item.type === 'canvas') await deleteCanvas(item);
          else if (item.type === 'html-document') await deleteHtmlDocument(item);
          else if (item.type === 'text-document') await deleteTextDocument(item);
          else await deleteInteractiveTemplate(item);
          return;
        case 'hide-from-public':
          await hideFromPublic(item);
          return;
      }
    };

    /**
     * "+ Add" is a dialog: make something new, or bring files in - having
     * said what they are, so a wrong file is caught (DashboardAddDialog).
     * It opens on the folder you are in, or the one whose "+" was pressed.
     */
    const addDialog = ref<{
      open: boolean;
      folderId: string;
      importKind?: ImportKind;
      provider: StorageProviderId;
      yandexPath?: string;
    }>({ open: false, folderId: '', provider: 'qspace' });
    const disabledCreateItems = computed(() =>
      getDisabledCreateReasonsForProvider(addDialog.value.provider, t),
    );
    const openAddDialog = (options: {
      folderId?: string;
      importKind?: ImportKind;
      provider?: StorageProviderId;
      yandexPath?: string;
    } = {}) => {
      closeSidebarAccountMenu();
      openMenuCanvasId.value = '';
      openControlMenu.value = '';
      const resolvedProvider: StorageProviderId = options.provider
        ?? (activeSection.value.kind === 'yandex' ? 'yandex' : 'qspace');
      if (resolvedProvider === 'yandex') {
        const resolvedYandexPath = options.yandexPath
          ?? (activeSection.value.kind === 'yandex' ? activeSection.value.path : '/');
        addDialog.value = {
          open: true,
          folderId: '',
          importKind: options.importKind,
          provider: 'yandex',
          yandexPath: resolvedYandexPath || '/',
        };
        return;
      }
      const current = activeSection.value.kind === 'folder' ? activeFolder.value : null;
      const fallback = current && newItemFolderOptions.value.some((option) => option.id === current.id) ? current.id : '';
      addDialog.value = {
        open: true,
        folderId: options.folderId ?? fallback,
        importKind: options.importKind,
        provider: resolvedProvider,
      };
      // A folder made in the Drive (or elsewhere) since the dashboard loaded:
      // the folders alone, quietly - no "Updating list" for opening a dialog.
      if (isLoggedIn) void refreshFoldersQuietly();
    };
    const openYandexAddDialog = (path?: string) => {
      openAddDialog({
        provider: 'yandex',
        yandexPath: path ?? (activeSection.value.kind === 'yandex' ? activeSection.value.path : '/'),
      });
    };
    const refreshFoldersQuietly = async () => {
      const revision = accessRevision.value;
      try {
        const folders = await resourceFolders.list();
        if (revision !== accessRevision.value) return;
        ownResourceFolders.value = folders.own.map(normalizeResourceFolder);
        sharedResourceFolders.value = folders.shared.map(normalizeResourceFolder);
      } catch {
        // The list already shown stays: the dialog still works with it.
      }
    };
    const closeAddDialog = () => {
      addDialog.value = { open: false, folderId: '', provider: 'qspace' };
    };
    /** Made with the name given in the dialog. */
    const onAddCreate = async (kind: AddCreateKind, folderId: string, title: string) => {
      const { provider, yandexPath: targetYandexPath } = addDialog.value;
      closeAddDialog();
      if (provider === 'yandex') {
        if (kind !== 'text-document') return;
        const trimmed = title.trim();
        if (!trimmed) return;
        if (trimmed.includes('/')) {
          await alertDialog({ title: t('createMarkdownTitle'), message: t('yandexBadName') });
          return;
        }
        try {
          await explorerActions.createMarkdown(
            { provider: 'yandex', path: targetYandexPath || '/' },
            trimmed,
          );
          onYandexDiskChanged();
          void yandexView.value?.reload?.();
          setFeedback('success', t('documentCreated'));
        } catch (err) {
          setFeedback(
            'error',
            (err as { status?: number })?.status === 409
              ? t('yandexAlreadyExists')
              : (err instanceof Error && err.message ? err.message : t('yandexLoadFailed')),
          );
        }
        return;
      }
      newItemFolderId.value = folderId;
      const target = folderId || undefined;
      if (kind === 'canvas') return void createCanvas(target, title);
      if (kind === 'html-document') return void createHtmlDocument(target, title);
      return void createTextDocument(target, title);
    };
    /** A template of a kind chosen in the dialog's own Template step, into Where. */
    const onAddCreateTemplate = (templateType: InteractiveTemplate['templateType'], folderId: string) => {
      if (addDialog.value.provider !== 'qspace') {
        closeAddDialog();
        return;
      }
      closeAddDialog();
      templateFolderId.value = folderId || null;
      void createInteractiveTemplate(templateType);
    };
    /** A character from a file: the template picker has the reading and the review of it. */
    const onAddImportCharacter = (folderId: string) => {
      if (addDialog.value.provider !== 'qspace') {
        closeAddDialog();
        return;
      }
      closeAddDialog();
      openInteractiveTemplatePicker(folderId || undefined);
    };
    /** A folder named in the dialog's Folder step: inside Where, or at the top. */
    const onAddCreateFolder = async (name: string, folderId: string) => {
      const { provider, yandexPath: targetYandexPath } = addDialog.value;
      closeAddDialog();
      if (provider === 'yandex') {
        const trimmed = name.trim();
        if (!trimmed) return;
        if (trimmed.includes('/')) {
          await alertDialog({ title: t('driveNewFolderTitle'), message: t('yandexBadName') });
          return;
        }
        try {
          await explorerActions.createFolder(
            { provider: 'yandex', path: targetYandexPath || '/' },
            trimmed,
          );
          onYandexDiskChanged();
          void yandexView.value?.reload?.();
          setFeedback('success', t('folderCreatedNamed').replace('{name}', trimmed));
        } catch (err) {
          setFeedback(
            'error',
            (err as { status?: number })?.status === 409
              ? t('yandexAlreadyExists')
              : (err instanceof Error && err.message ? err.message : t('yandexLoadFailed')),
          );
        }
        return;
      }
      const created = await runAction(
        'create-folder',
        () => explorerActions.createFolder({ provider: 'qspace', folderId: folderId || null }, name),
        t('folderCreatedNamed').replace('{name}', name),
      );
      if (created) {
        await load({ showLoading: false });
        galleryViewRef.value?.refresh?.({ clearSelection: false, invalidateFolders: true });
        gallerySidebarRef.value?.invalidateFolderFilesCache?.();
      }
    };
    /** An album named in the dialog's 6th Album tile: creates a unified space and opens it. */
    const onAddCreateAlbum = async (name: string) => {
      if (addDialog.value.provider !== 'qspace') {
        closeAddDialog();
        return;
      }
      const trimmed = name.trim();
      if (!trimmed) return;
      closeAddDialog();
      try {
        const space = await spacesApi.create(trimmed);
        await loadSpaces(true);
        selectDashboardSection({ kind: 'space', spaceId: space.id });
      } catch (error) {
        setFeedback('error', error instanceof Error && error.message ? error.message : t('spaceActionFailed'));
      }
    };
    /** Files the dialog checked: to the Drive, or each one a canvas / an HTML document. */
    const onAddImport = async (kind: ImportKind, files: File[], folderId: string) => {
      const { provider, yandexPath: targetYandexPath } = addDialog.value;
      closeAddDialog();
      if (provider === 'yandex') {
        await explorerActions.uploadFiles(
          { provider: 'yandex', path: targetYandexPath || '/' },
          files,
          { uploadYandex: uploadToYandex },
        );
        return;
      }
      newItemFolderId.value = folderId;
      if (kind === 'file') {
        await explorerActions.uploadFiles(
          { provider: 'qspace', folderId: folderId || null },
          files,
          { uploadQSpace: uploadFiles },
        );
        return;
      }
      const opened: string[] = [];
      try {
        const target = await resolveCreateFolderId(folderId || undefined);
        for (const file of files) {
          const title = importTitle(file.name);
          const text = await file.text();
          if (kind === 'html') {
            const doc = await runAction('import-html-document', () => htmlDocuments.create({ title, html: text, folderId: target }), t('importedNamed').replace('{title}', title));
            if (doc) opened.push(buildResourcePath('html-document', doc.id));
          } else if (kind === 'markdown') {
            const doc = await runAction('import-text-document', async () => {
              const created = await textDocuments.create({ title, folderId: target });
              await importMarkdownContent(created.id, text);
              return created;
            }, t('importedNamed').replace('{title}', title));
            if (doc) opened.push(buildResourcePath('text-document', doc.slug || doc.id));
          } else {
            const created = await runAction('import-canvas', () => canvas.create(title, JSON.stringify(JSON.parse(text)), target), t('importedNamed').replace('{title}', title));
            if (created) opened.push(buildResourcePath('canvas', created.id));
          }
        }
      } catch (error) {
        console.error('Failed to import file:', error);
      }
      if (opened.length === 1) {
        recordDashboardReturnOrigin();
        router.push(opened[0]!);
      }
      else if (opened.length) await load({ showLoading: false });
    };

    const canDropToActiveFolder = computed(() => Boolean(
      activeSection.value.kind === 'folder'
      && activeFolder.value
      && isFolderWritable(activeFolder.value)
      && allResourceFolders.value.some((folder) => folder.id === activeFolder.value!.id),
    ));

    const activeGalleryAlbum = computed(() =>
      galleryAlbumId.value ? allSpaces.value.find((s) => s.id === galleryAlbumId.value) ?? null : null,
    );
    const isGalleryAlbumReadOnly = computed(() => {
      const role = activeGalleryAlbum.value?.role as string | undefined;
      return role === 'viewer' || role === 'read';
    });
    const isGalleryFolderReadOnly = computed(() => {
      if (!galleryFolderId.value || galleryFolderId.value === 'root') return false;
      const folder = allResourceFolders.value.find((f) => f.id === galleryFolderId.value);
      return Boolean(folder && folder.role === 'read');
    });

    /** The name is taken now: a Space deleted meanwhile still has to be named. */
    const spaceForUpload = (id: string): UploadSpace => ({ id, name: allSpaces.value.find((s) => s.id === id)?.name ?? '' });
    const writableGalleryAlbum = () => (
      galleryAlbumId.value && !isGalleryAlbumReadOnly.value ? spaceForUpload(galleryAlbumId.value) : undefined
    );

    const canDropExternalFiles = computed(() => Boolean(
      isLoggedIn
      && !currentUploadConflictDialog.value
      && !addDialog.value.open
      && !templatePickerOpen.value
      && !mediaViewer.value
      && !yandexMove.value
      && !yandexTransferModal.value
      && !yandexExportModal.value
      && (
        isHomeFeed.value
        || activeSection.value.kind === 'home'
        || (
          activeSection.value.kind === 'gallery'
          && gallerySection.value !== 'trash'
          && gallerySection.value !== 'people'
          && !isGalleryAlbumReadOnly.value
          && !isGalleryFolderReadOnly.value
        )
        || canDropToActiveFolder.value
      ),
    ));

    const externalDropLabel = computed(() => {
      if (canDropToActiveFolder.value && activeFolder.value) {
        return t('dashboardDropFilesIntoFolder').replace('{folder}', activeFolder.value.name);
      }
      if (activeSection.value.kind === 'gallery' && galleryYandexPath.value !== null) {
        return galleryYandexPath.value === '/'
          ? t('yandexDisk')
          : (galleryYandexPath.value.split('/').filter(Boolean).pop() || t('yandexDisk'));
      }
      if (activeSection.value.kind === 'gallery' && galleryFolderId.value && galleryFolderId.value !== 'root') {
        const galleryFolder = allResourceFolders.value.find((f) => f.id === galleryFolderId.value);
        if (galleryFolder) {
          return t('dashboardDropFilesIntoFolder').replace('{folder}', galleryFolder.name);
        }
      }
      return t('driveDropFilesHere');
    });

    const isInternalDashboardDrag = (event: DragEvent) => {
      const types = Array.from(event.dataTransfer?.types || []);
      return Boolean(
        draggingResourceId.value
        || folderDragId.value
        || groupDnd.activeDrag.value
        || types.includes('application/x-qcanva-folder')
        || types.includes(GROUP_DND_MIME)
        || types.includes('application/x-qspace-group-drag'),
      );
    };

    const uploadFilesToGalleryTarget = async (files: File[]) => {
      if (!files.length) return;
      if (galleryYandexPath.value !== null) {
        await uploadToYandex(files, galleryYandexPath.value);
        return;
      }
      if (galleryAlbumId.value) {
        if (isGalleryAlbumReadOnly.value) return;
        const space = spaceForUpload(galleryAlbumId.value);
        const uploadedIds = await uploadFiles(files, 'root', space);
        if (await addUploadedToSpace(space, uploadedIds)) refreshGalleryView({ clearSelection: false, invalidateFolders: false });
        return;
      }
      if (isGalleryFolderReadOnly.value) return;
      const target = galleryFolderId.value && galleryFolderId.value !== 'root' ? galleryFolderId.value : 'root';
      await uploadFiles(files, target);
    };

    const uploadDroppedFiles = async (files: File[]) => {
      if (!files.length || !canDropExternalFiles.value) return;
      if (canDropToActiveFolder.value && activeFolder.value) {
        await uploadFiles(files, activeFolder.value.id);
        return;
      }
      if (activeSection.value.kind === 'home') {
        await uploadFiles(files, 'root');
        return;
      }
      if (activeSection.value.kind === 'gallery') {
        await uploadFilesToGalleryTarget(files);
        return;
      }
      if (isHomeFeed.value) {
        const rootFolder = await ensureFolderByName('Unsorted');
        if (!rootFolder?.id) return;
        await uploadFiles(files, rootFolder.id);
      }
    };

    const {
      isDraggingOver: isExternalDraggingOver,
      onDragEnter: onExternalDragEnter,
      onDragOver: onExternalDragOver,
      onDragLeave: onExternalDragLeave,
      onDrop: onExternalDrop,
      reset: resetExternalDropzone,
    } = useDriveDropzone({
      enabled: canDropExternalFiles,
      ignoreEvent: isInternalDashboardDrag,
      handleFilesUpload: uploadDroppedFiles,
    });

    const onDropExternalFilesToFolder = async (folderId: string | null, files: File[]) => {
      resetExternalDropzone();
      if (!isLoggedIn || !files.length) return;
      if (folderId) {
        const target = allResourceFolders.value.find((f) => f.id === folderId);
        if (target && !isFolderWritable(target)) return;
      }
      await uploadFiles(files, folderId ?? 'root');
    };

    const onDropExternalFilesToYandex = (path: string, files: File[]) => {
      resetExternalDropzone();
      if (!files.length) return;
      void uploadToYandex(files, path);
    };

    /** "+ Add" in an empty section: a folder for Folders, the template picker for Templates, else the Add dialog. */
    const openAddFromTile = (section: 'recent' | 'folders' | 'shared' | 'interactive' | 'public' | 'folder') => {
      if (section === 'folders') return openCreateGroupModal();
      if (section === 'interactive') return openInteractiveTemplatePicker();
      openAddDialog();
    };

    const toggleFolderMenu = (folderId: string) => {
      closeSidebarAccountMenu();
      openMenuCanvasId.value = '';
      const key = `folder:${folderId}`;
      openControlMenu.value = openControlMenu.value === key ? '' : key;
    };

    const closeControlMenusForAccount = () => {
      openMenuCanvasId.value = '';
      openControlMenu.value = '';
      cardMenuStyle.value = null;
    };

    // One key per sort button: Recents and Public both sit on the feed, and a
    // shared key opened both popovers from either button.
    const toggleMobileSortMenu = (where: 'recent' | 'folder' | 'public') => {
      closeSidebarAccountMenu();
      openMenuCanvasId.value = '';
      const key = `mobile-sort:${where}`;
      openControlMenu.value = openControlMenu.value === key ? '' : key;
    };

    /** The toolbar's filter and sort menus, one open at a time like every control menu. */
    const toggleToolbarMenu = (key: string) => {
      closeSidebarAccountMenu();
      openMenuCanvasId.value = '';
      openControlMenu.value = openControlMenu.value === key ? '' : key;
    };
    /** "Reset" in the filter menu: types and tags; the search stays as typed. */
    const clearTypeAndTagFilters = () => {
      contentTypes.value = [];
      selectedTags.value = [];
      searchSelectedTypes.value = [];
      s2TypeFilter.value = 'all';
    };

    const selectSortMode = (mode: typeof sortMode.value) => {
      folderSortChosen.value = true;
      sortMode.value = mode;
      sortSyncSeq.value += 1;
      openControlMenu.value = '';
    };

    const onExplorerTableSort = (col: ExplorerSortCol, dir: ExplorerSortDir) => {
      folderSortChosen.value = true;
      if (col === 'name') {
        sortMode.value = dir === 'asc' ? 'title-asc' : 'title-desc';
      } else if (col === 'updatedAt') {
        sortMode.value = dir === 'asc' ? 'updated-asc' : 'updated-desc';
      }
    };

    /**
     * The sheet edits its own draft copy of selectedTags, committed only on
     * Apply - closing via the backdrop/X or reopening later must not leak an
     * in-progress, un-applied selection into the rest of the dashboard.
     */
    const tagSheetOpen = ref(false);
    const tagSheetDraft = ref<string[]>([]);

    const openTagSheet = () => {
      closeSidebarAccountMenu();
      openMenuCanvasId.value = '';
      openControlMenu.value = '';
      tagSheetDraft.value = [...selectedTags.value];
      tagSheetOpen.value = true;
    };

    const closeTagSheet = () => {
      tagSheetOpen.value = false;
    };

    const toggleDraftTag = (tag: string) => {
      tagSheetDraft.value = tagSheetDraft.value.includes(tag)
        ? tagSheetDraft.value.filter((t) => t !== tag)
        : [...tagSheetDraft.value, tag];
    };

    const resetTagSheetDraft = () => {
      tagSheetDraft.value = [];
    };

    const applyTagSheet = () => {
      selectedTags.value = [...tagSheetDraft.value];
      tagSheetOpen.value = false;
    };

    const resolveAccessRequest = async (id: string, status: 'approved' | 'declined') => {
      await runAction(
        `access-request-${id}`,
        () => accessRequests.resolve(id, status),
        status === 'approved' ? t('accessApproved') : t('accessDeclined'),
      );
      await load();
    };


    // ---- folder nesting ----
    const subfolderModal = ref<{ open: boolean; parentId: string; parentName: string; value: string }>({
      open: false,
      parentId: '',
      parentName: '',
      value: '',
    });

    /** Subfolders count as one item each in a folder's tile; the tile also shows its subtree's last change. */
    const subfolderCounts = computed(() => childFolderCounts(allResourceFolders.value.map(({ id, parentId }) => ({ id, parentId }))));
    const folderLatest = computed(() => folderLatestChange(allFolderSummaries.value));

    const folderAccent = useFolderFrequency(
      () => currentUser.value?.id,
      () => activeSection.value.kind === 'folder' ? activeFolder.value?.id ?? null : null,
    );
    const folderCollator = computed(() => new Intl.Collator(locale.value, { numeric: true, sensitivity: 'base' }));
    type FolderTile = { name: string; latest: string | null };
    const compareFolders = (a: FolderTile, b: FolderTile) => {
      const mode = folderSortChosen.value ? sortMode.value : 'title-asc';
      const dir = mode.endsWith('desc') ? -1 : 1;
      if (mode.startsWith('updated')) {
        const delta = (Date.parse(a.latest || '') || 0) - (Date.parse(b.latest || '') || 0);
        if (delta) return delta * dir;
      }
      return folderCollator.value.compare(a.name, b.name) * dir;
    };

    /** Direct children of the folder currently open (or recursive/global folders on active search), shown ahead of its items. */
    const activeSubfolders = computed(() => {
      const parentId = activeFolder.value?.id;
      if (!parentId) return [];
      if (selectedTags.value.length > 0) return [];
      if (s2TypeFilter.value !== 'all' && s2TypeFilter.value !== 'folder') return [];
      if (searchSelectedTypes.value.length > 0 && !searchSelectedTypes.value.includes('folder')) return [];
      const needle = searchQuery.value.trim();
      const filterActive = Boolean(needle || s2TypeFilter.value !== 'all' || searchSelectedTypes.value.length > 0);
      const isGlobalSearch = s2ScopeMode.value === 'global' && filterActive;
      const subtree = facetSearch.subtreeFolderIds.value;
      return allResourceFolders.value
        .filter((folder) => {
          if (isGlobalSearch) return true;
          if (filterActive) return folder.id !== parentId && subtree.has(folder.id);
          return (folder.parentId ?? null) === parentId;
        })
        .filter((folder) => !needle || matchesSearchQuery({ title: folder.name, folderPath: facetSearch.getFolderPath(folder.parentId) }, needle))
        .map((folder) => ({
          id: folder.id,
          name: folder.name,
          role: folder.role,
          count:
            (folder.canvasCount || 0) +
            (folder.htmlDocumentCount || 0) +
            (folder.textDocumentCount || 0) +
            (folder.interactiveTemplateCount || 0) +
            (folderFiles.counts[folder.id] ?? 0) +
            (subfolderCounts.value.get(folder.id) ?? 0),
          latest: folderLatest.value.get(folder.id) ?? null,
        }))
        .sort(compareFolders);
    });

    /** True once any of search/type/tags actually narrows the result set. */
    const hasActiveFilter = computed(() => Boolean(searchQuery.value.trim() || s2TypeFilter.value !== 'all' || selectedTags.value.length || contentTypes.value.length || searchSelectedTypes.value.length));
    const resetFilters = () => {
      searchQuery.value = '';
      s2TypeFilter.value = 'all';
      s2ScopeMode.value = 'current';
      selectedTags.value = [];
      contentTypes.value = [];
      searchSelectedTypes.value = [];
    };

    /**
     * Top-level folders shown as tiles below Recent. Unlike the sidebar tree,
     * this list is not filtered by isTechnicalFolder: "Unsorted" is where new
     * documents land by default and must stay reachable from Recent, not
     * sidebar-only. Sourced from allFolderSummaries (not allResourceFolders):
     * that's the copy with each folder's items already flattened into one
     * normalized FolderItem[] with real .type/.tags, which matchingCount below
     * needs - allResourceFolders only carries server-side aggregate counts.
     *
     * matchingCount resolves each item through dashboardItemsByKey rather
     * than matching folder.items directly: the /resource-folders response's
     * nested canvases/htmlDocuments carry no tags at all (unlike its
     * textDocuments), so a tag filter would silently zero out every canvas
     * and HTML doc in every folder without this - see dashboardItemsByKey.
     */
    /**
     * Whether files count in a folder tile: they have no tags, and their
     * names are not known until the folder opens, so a search or a tag
     * filter leaves them out; a type filter keeps them only with "Files".
     */
    const filesCounted = computed(() => !searchQuery.value.trim() && !selectedTags.value.length && typePasses(contentTypes.value, 'file'));
    // A top folder for this user: no parent, or one they cannot see - a folder
    // shared from inside someone else's has a parentId the user has no folder for.
    const visibleFolderIds = computed(() => new Set(allResourceFolders.value.map((folder) => folder.id)));
    const topFolderTiles = computed(() => allFolderSummaries.value
      .filter((folder) => !folder.parentId || !visibleFolderIds.value.has(folder.parentId))
      .map((folder) => {
        const totalCount = folder.items.length;
        const matchingCount = folder.items.filter((item) => {
          const enriched = dashboardItemsByKey.value.get(`${item.type}:${item.id}`) || item;
          return matchesFolderItem(enriched, folder.name);
        }).length;
        const files = filesCounted.value ? (folderFiles.counts[folder.id] ?? 0) : 0;
        // A subfolder is one item; under a filter only one whose name matches the search counts.
        const needle = searchQuery.value.trim().toLocaleLowerCase();
        const subfolders = !hasActiveFilter.value
          ? (subfolderCounts.value.get(folder.id) ?? 0)
          : (needle && !selectedTags.value.length && !contentTypes.value.length
            ? allResourceFolders.value.filter((child) => child.parentId === folder.id && child.name.toLocaleLowerCase().includes(needle)).length
            : 0);
        const count = (hasActiveFilter.value ? matchingCount : totalCount) + files + subfolders;
        return {
          id: folder.id,
          name: folder.name,
          role: folder.role,
          count,
          latest: folderLatest.value.get(folder.id) ?? null,
          // A folder that's genuinely empty reads as "Empty"; one that's
          // empty only because of the active filter shows a literal "0" -
          // "Empty" would wrongly suggest nothing was ever put in it.
          displayCount: count === 0 && !hasActiveFilter.value ? t('emptyFolder') : objectsCount(count, t, locale.value),
          zeroMatch: hasActiveFilter.value && count === 0,
        };
      })
      .sort(compareFolders));
    /** Home: a folder somebody shared stands under «Доступные мне», where that section shows folders at all. */
    const isForeignFolder = (folder: { role?: string }) => isSharedMountsEnabled() && Boolean(folder.role) && folder.role !== 'owner';
    const recentFolderTiles = computed(() => topFolderTiles.value.filter((folder) => !isForeignFolder(folder)));
    const sharedFolderTiles = computed(() => (isHomeFeed.value ? topFolderTiles.value.filter(isForeignFolder) : []));

    const countedFolderIds = computed(() => [
      ...allFolderSummaries.value.filter((folder) => !(folder.parentId ?? null)).map((folder) => folder.id),
      ...activeSubfolders.value.map((folder) => folder.id),
    ]);
    watch(countedFolderIds, (ids) => folderFiles.want(ids), { immediate: true });
    /** After a reload: files may have come or gone since. */
    const refreshFolderFileCounts = () => {
      folderFiles.forget();
      folderFiles.want([...countedFolderIds.value, ...sidebarServerFolderIds.value]);
      sidebarDriveFiles.forget();
      const sidebarIds = sidebarServerFolderIds.value.filter(isTreeExpanded);
      sidebarDriveFiles.want(layoutPrefs.showFilesInTree.value ? ['root', ...sidebarIds] : sidebarIds);
    };

    const openSubfolderModal = (folder: FolderSummary) => {
      openControlMenu.value = '';
      subfolderModal.value = {
        open: true,
        parentId: folder.id,
        parentName: folder.name,
        value: '',
      };
    };

    const closeSubfolderModal = () => {
      subfolderModal.value = { open: false, parentId: '', parentName: '', value: '' };
    };

    const saveSubfolderModal = async () => {
      const { parentId, value } = subfolderModal.value;
      const name = value.trim();
      if (!parentId || !name) return closeSubfolderModal();
      const created = await runAction(
        'create-subfolder',
        () => resourceFolders.create(name, parentId),
        t('folderCreated'),
      );
      closeSubfolderModal();
      if (!created) return;
      // Unfold the parent so the folder that was just created is actually visible.
      expandTree(parentId);
      await load();
    };

    // ---- moving a folder under another one ----
    // Any own folder (a root one included) can go under another own folder,
    // or back to the root. Never under itself or its own subtree, nor the
    // technical Unsorted - the backend enforces the same (plus depth and
    // name clashes, whose errors surface as the usual feedback toast).
    const folderParentModal = ref<{ open: boolean; folderId: string; name: string; currentParentId: string | null; targetId: string }>({
      open: false, folderId: '', name: '', currentParentId: null, targetId: '',
    });
    const folderParentOptions = computed(() => {
      const { open, folderId, currentParentId } = folderParentModal.value;
      if (!open || !folderId) return [];
      const blocked = descendantFolderIds(ownResourceFolders.value, folderId);
      blocked.add(folderId);
      const options = folderOptions.value
        .filter((option) => !blocked.has(option.id))
        .filter((option) => option.id !== currentParentId)
        .filter((option) => !isTechnicalFolder(option));
      return currentParentId ? [{ id: 'root', name: '', depth: 0, path: '' }, ...options] : options;
    });
    const openFolderParentModal = (folder: { id: string; name: string; parentId?: string | null }) => {
      openUnifiedMoveModal({
        sourceOrigin: 'qspace',
        resources: [],
        fileIds: [],
        folderIds: [folder.id],
        yandexPaths: [],
        initialQspaceFolderId: folder.parentId ?? null,
      });
    };
    const closeFolderParentModal = () => {
      folderParentModal.value = { open: false, folderId: '', name: '', currentParentId: null, targetId: '' };
    };
    const saveFolderParentModal = async () => {
      const { folderId, targetId } = folderParentModal.value;
      if (!folderId || !targetId) return;
      const parentId = targetId === 'root' ? null : targetId;
      try {
        await runAction('move-folder-parent', () => resourceFolders.moveFolder(folderId, parentId), t('folderMoved'));
      } catch {
        return; // runAction already showed the reason; the dialog stays open to pick another place.
      }
      closeFolderParentModal();
      if (parentId) expandTree(parentId);
      await load();
      refreshGalleryView({ clearSelection: false, invalidateFolders: true });
    };

    // ---- resource descriptions ----
    const descriptionModal = ref<{
      open: boolean;
      resourceId: string;
      resourceType: FolderItem['type'];
      title: string;
      value: string;
      canEdit: boolean;
    }>({ open: false, resourceId: '', resourceType: 'canvas', title: '', value: '', canEdit: false });

    /** True when the signed-in user owns this resource, so it may be edited here. */
    const isOwnResource = (item: FolderItem) => {
      const ownerId = (item as { ownerId?: string }).ownerId;
      if (ownerId) return ownerId === currentUser.value?.id;
      // Records without an ownerId come from the user's own listings.
      return (item as { isOwn?: boolean }).isOwn !== false;
    };

    const openDescriptionModal = (item: FolderItem) => {
      closeCardMenu();
      openControlMenu.value = '';
      descriptionModal.value = {
        open: true,
        resourceId: item.id,
        resourceType: item.type,
        title: item.title || 'Без названия',
        value: item.description || '',
        // Shared-in resources are read-only here; the owner edits their own.
        canEdit: isOwnResource(item),
      };
    };

    const closeDescriptionModal = () => {
      descriptionModal.value = {
        open: false,
        resourceId: '',
        resourceType: 'canvas',
        title: '',
        value: '',
        canEdit: false,
      };
    };

    const saveDescriptionModal = async () => {
      const { resourceId, resourceType, value, canEdit } = descriptionModal.value;
      if (!resourceId || !canEdit) return closeDescriptionModal();
      const description = value.trim() ? value.trim() : null;
      const save = () => {
        if (resourceType === 'canvas') return canvas.update(resourceId, { description });
        if (resourceType === 'html-document') return htmlDocuments.update(resourceId, { description });
        return textDocuments.update(resourceId, { description });
      };
      const done = await runAction('save-description', save, t('save'));
      closeDescriptionModal();
      if (done) await load();
    };

    const toggleFolderOpen = (folderId: string) => {
      collapsedFolderIds.value = collapsedFolderIds.value.includes(folderId)
        ? collapsedFolderIds.value.filter((id) => id !== folderId)
        : [...collapsedFolderIds.value, folderId];
    };

    const isFolderOpen = (folderId: string) => {
      return !collapsedFolderIds.value.includes(folderId);
    };

    /**
     * Subtrees start folded, so reveal the chain down to a folder before it is
     * opened; otherwise the selected folder would be invisible in the sidebar.
     */
    const expandAncestorsOf = (folderId: string) => {
      const byId = new Map(allResourceFolders.value.map((folder) => [folder.id, folder]));
      const ancestors: string[] = [];
      let parentId = byId.get(folderId)?.parentId ?? null;
      const guard = new Set<string>();
      while (parentId && !guard.has(parentId)) {
        guard.add(parentId);
        ancestors.push(parentId);
        parentId = byId.get(parentId)?.parentId ?? null;
      }
      if (ancestors.length) {
        expandedTreeIds.value = [...new Set([...expandedTreeIds.value, ...ancestors])];
      }
    };

    /**
     * Pick which folder is open after a load: keep the current one, else the one
     * remembered from last time, else the first in the tree. The remembered id is
     * checked against every known folder rather than the visible tree, since a
     * nested folder is hidden until its ancestors are expanded.
     */
    const restoreSelectedFolder = () => {
      const isKnown = (id: string) =>
        Boolean(id) && allResourceFolders.value.some((folder) => folder.id === id);
      const syncActiveFolderSection = () => {
        if (activeSection.value.kind !== 'folder') return;
        if (pendingHierarchicalPath) return;
        activeSection.value = selectedFolderId.value
          ? { kind: 'folder', folderId: selectedFolderId.value }
          : { kind: 'recent' };
      };
      if (activeSection.value.kind === 'folder' && isKnown(activeSection.value.folderId)) {
        selectedFolderId.value = activeSection.value.folderId;
        expandAncestorsOf(activeSection.value.folderId);
        return;
      }
      if (isKnown(selectedFolderId.value)) {
        expandAncestorsOf(selectedFolderId.value);
        syncActiveFolderSection();
        return;
      }

      const known = new Set(allResourceFolders.value.map((folder) => folder.id));
      const remembered = readLastFolderId();
      if (remembered && known.has(remembered)) {
        expandAncestorsOf(remembered);
        selectedFolderId.value = remembered;
        syncActiveFolderSection();
        return;
      }
      const fallback = allFolderSummaries.value[0]?.id || '';
      selectedFolderId.value = fallback;
      syncActiveFolderSection();
      // A stale pointer is cleared so it cannot keep losing the race with the
      // fallback on every load.
      if (remembered && !known.has(remembered)) writeLastFolderId('');
    };

    // ----- Hierarchical URL <-> Explorer State Two-Way Sync (T-051) -----
    let syncingFromRoute = false;
    let pendingHierarchicalPath: string | null = null;
    /** The first list of folders has arrived. */
    let foldersLoaded = false;
    /** The address still waiting for its lists, unless the user has gone elsewhere since. */
    const takePendingPath = (): string | null => {
      if (pendingHierarchicalPath && pendingHierarchicalPath !== currentRoutePath()) pendingHierarchicalPath = null;
      return pendingHierarchicalPath;
    };
    let lastSyncedRoutePath = '';
    const HUB_ID = /^[0-9a-f-]{36}$/i;

    const currentRoutePath = (): string => {
      const cur = router.currentRoute?.value as { path?: string; fullPath?: string } | undefined;
      if (typeof cur?.path === 'string' && cur.path) return normalizePathname(cur.path);
      if (typeof cur?.fullPath === 'string' && cur.fullPath) return normalizePathname(cur.fullPath);
      return '/dashboard';
    };

    const explorerPathOf = (section: DashboardSection): string => {
      if (section.kind === 'gallery') {
        if (gallerySection.value === 'people' && isFacesEnabled()) {
          return galleryPersonId.value
            ? `/media/people/${encodeURIComponent(galleryPersonId.value)}`
            : '/media/people';
        }
        return buildMediaPath(galleryAlbumId.value, allSpaces.value);
      }
      return buildExplorerPath(section, { folders: allResourceFolders.value, albums: allSpaces.value, sourcesOf: spaceSourcesOf });
    };

    const scheduleGalleryUrlSync = () => {
      // A phone's drawer closes by popping its own history entry: the new address goes in after that.
      if (!(window.history.state as { __qspaceBackTop?: unknown } | null)?.__qspaceBackTop) {
        syncExplorerUrl({ kind: 'gallery' });
        return;
      }
      const sync = () => {
        window.removeEventListener('popstate', sync);
        clearTimeout(fallback);
        setTimeout(() => { if (activeSection.value.kind === 'gallery') syncExplorerUrl({ kind: 'gallery' }); });
      };
      const fallback = setTimeout(sync, 400);
      window.addEventListener('popstate', sync);
    };

    // Opening or leaving a Space of «Медиа» changes the address, so Back and reload return to it.
    watch(() => galleryAlbumId.value, (id) => {
      if (activeSection.value.kind !== 'gallery') return;
      // An address that already names this Space (by id, by name) is left as typed.
      const address = parseExplorerPath(currentRoutePath());
      const key = address?.namespace === 'media' ? address.albumKey : undefined;
      if (id && key && (key === id || resolveAlbumIdFromKey(key, allSpaces.value) === id)) return;
      scheduleGalleryUrlSync();
    });

    // Entering/leaving «Люди» or opening a specific person pushes /media/people[/:id],
    // so browser/system Back and sidebar «Люди» return cleanly without a topbar Back button.
    watch(
      () => [gallerySection.value, galleryPersonId.value, galleryFolderId.value, galleryYandexPath.value] as const,
      ([sec, pid]) => {
        if (activeSection.value.kind !== 'gallery') return;
        const address = parseExplorerPath(currentRoutePath());
        const urlIsPeople = address?.namespace === 'media' && address.mediaSection === 'people';
        const wantPeople = sec === 'people' && isFacesEnabled();
        if (!wantPeople && !urlIsPeople) return;
        if (wantPeople && urlIsPeople && (address?.personId ?? null) === (pid ?? null)) {
          return;
        }
        scheduleGalleryUrlSync();
      },
    );

    const syncExplorerUrl = (section: DashboardSection, options: { replace?: boolean } = {}) => {
      if (!isLoggedIn || syncingFromRoute) return;
      const targetPath = explorerPathOf(section);
      const normalizedTarget = normalizePathname(targetPath);
      const currentPath = currentRoutePath();
      if (normalizedTarget === currentPath) return;
      // Avoid pushing on legacy mock `/dashboard` routes when replacing is not requested and
      // the section itself is simply Home ('recent'), preserving existing unit-test router spies.
      if (!options.replace && currentPath === '/dashboard' && section.kind === 'recent') {
        return;
      }
      lastSyncedRoutePath = normalizedTarget;
      const navigate = options.replace ? router.replace : router.push;
      if (typeof navigate === 'function') {
        void Promise.resolve(navigate(targetPath)).catch(() => {});
      }
    };

    /**
     * Synchronously resolves a hierarchical URL against the already-loaded
     * `allResourceFolders` / `allSpaces` state so Back/popstate and initial
     * mounts switch directly to the target folder in the exact same Vue tick
     * with zero intermediate `Главная` (`recent`) render frames.
     */
    const applyHierarchicalRouteSync = (rawPathname: string): 'applied' | 'pending' | 'unhandled' => {
      if (!isLoggedIn) return 'unhandled';
      const normalized = normalizePathname(rawPathname);
      const parsed = parseExplorerPath(normalized);
      if (!parsed) return 'unhandled';

      lastSyncedRoutePath = normalized;
      pendingHierarchicalPath = null;
      syncingFromRoute = true;
      try {
        if (parsed.namespace === 'home') {
          activeSection.value = { kind: 'recent' };
          return 'applied';
        }
        if (parsed.namespace === 'media') {
          activeSection.value = { kind: 'gallery' };
          if (parsed.mediaSection === 'people') {
            galleryAlbumId.value = null;
            galleryFolderId.value = null;
            if (isFacesEnabled()) {
              gallerySection.value = 'people';
              galleryPersonId.value = parsed.personId ?? null;
            } else {
              gallerySection.value = 'library';
              galleryPersonId.value = null;
            }
            return 'applied';
          }
          galleryPersonId.value = null;
          if (!parsed.albumKey) {
            galleryAlbumId.value = null;
            gallerySection.value = 'library';
            return 'applied';
          }
          const mediaSpaceId = resolveAlbumIdFromKey(parsed.albumKey, allSpaces.value)
            ?? (HUB_ID.test(parsed.albumKey) ? parsed.albumKey : null);
          if (!mediaSpaceId) {
            pendingHierarchicalPath = normalized;
            return 'pending';
          }
          if (galleryAlbumId.value !== mediaSpaceId) onGallerySelectAlbum(mediaSpaceId);
          return 'applied';
        }
        if (parsed.namespace === 'trash') {
          activeSection.value = { kind: 'trash' };
          return 'applied';
        }
        if (parsed.namespace === 'clouds') {
          if (parsed.provider === 'yandex') {
            activeSection.value = { kind: 'yandex', path: parsed.cloudPath || '/' };
          }
          return 'applied';
        }
        if (parsed.namespace === 'shared') {
          if (!parsed.segments.length) {
            activeSection.value = { kind: 'shared' };
            return 'applied';
          }
          const sharedFolderId = resolveFolderIdFromSegments(parsed.segments, sharedResourceFolders.value);
          if (sharedFolderId) {
            activeSection.value = { kind: 'folder', folderId: sharedFolderId };
            selectedFolderId.value = sharedFolderId;
            expandAncestorsOf(sharedFolderId);
            writeLastFolderId(sharedFolderId);
            return 'applied';
          }
          pendingHierarchicalPath = normalized;
          return 'pending';
        }
        if (parsed.namespace === 'files') {
          if (!parsed.segments.length) {
            activeSection.value = { kind: 'home' };
            selectedFolderId.value = '';
            return 'applied';
          }
          const matchedId = resolveFolderIdFromSegments(parsed.segments, allResourceFolders.value);
          if (matchedId) {
            activeSection.value = { kind: 'folder', folderId: matchedId };
            selectedFolderId.value = matchedId;
            expandAncestorsOf(matchedId);
            writeLastFolderId(matchedId);
            return 'applied';
          }
          pendingHierarchicalPath = normalized;
          return 'pending';
        }
        if (parsed.namespace === 'spaces') {
          if (!parsed.albumKey) {
            activeSection.value = { kind: 'spaces' };
            return 'applied';
          }
          // The list leaves shared bundles out, and a Space shared a minute ago may not be in it yet.
          const matchedAlbumId = resolveAlbumIdFromKey(parsed.albumKey, allSpaces.value)
            ?? (!parsed.segments.length && HUB_ID.test(parsed.albumKey) ? parsed.albumKey : null);
          if (matchedAlbumId) {
            const subFolderId = parsed.segments.length
              ? resolveFolderIdFromSegments(parsed.segments, allResourceFolders.value)
                // A folder that is not in the user's own list is addressed by its id.
                ?? (parsed.segments.length === 1 && HUB_ID.test(parsed.segments[0]!) ? parsed.segments[0]! : null)
              : null;
            const sources = subFolderId ? undefined : spaceSourcesOf(matchedAlbumId);
            const yandexFolder = sources ? resolveSourceFromSegments(parsed.segments, sources) : null;
            // The Spaces come before the folders, and the Yandex folders of a Space with the Space itself:
            // the Space opens at once, its folder when the list is here.
            if (parsed.segments.length && !subFolderId && !yandexFolder && (!foldersLoaded || !sources)) pendingHierarchicalPath = normalized;
            activeSection.value = {
              kind: 'space',
              spaceId: matchedAlbumId,
              ...(subFolderId ? { folderId: subFolderId } : {}),
              ...yandexFolder,
            };
            return 'applied';
          }
          pendingHierarchicalPath = normalized;
          return 'pending';
        }
        return 'unhandled';
      } finally {
        syncingFromRoute = false;
      }
    };

    const applyHierarchicalRoute = async (
      rawPathname: string,
      options: { allowHubLookup?: boolean; foldersAreFresh?: boolean } = {},
    ): Promise<boolean> => {
      const syncResult = applyHierarchicalRouteSync(rawPathname);
      if (syncResult === 'applied') return true;
      if (syncResult === 'unhandled') return false;

      const normalized = normalizePathname(rawPathname);
      const parsed = parseExplorerPath(normalized);
      if (!parsed || parsed.namespace !== 'files' || !parsed.segments.length || !options.allowHubLookup) {
        return true;
      }
      // `/files/<id>` of a folder shared after the list had loaded: read the list again, `load` applies the address.
      if (!options.foldersAreFresh && parsed.segments.length === 1 && HUB_ID.test(parsed.segments[0]!)) {
        await load({ showLoading: false });
        return true;
      }

      syncingFromRoute = true;
      try {
        try {
          const resolved = typeof resolveDrivePath === 'function' ? await resolveDrivePath(normalized) : null;
          if (resolved?.found && resolved.folderId) {
            pendingHierarchicalPath = null;
            activeSection.value = { kind: 'folder', folderId: resolved.folderId };
            selectedFolderId.value = resolved.folderId;
            expandAncestorsOf(resolved.folderId);
            writeLastFolderId(resolved.folderId);
            return true;
          }
        } catch {
          // Gracefully fall back if Hub path resolver is unavailable.
        }
        return true;
      } finally {
        syncingFromRoute = false;
      }
    };

    const selectFolder = (folderId: string, options: { replaceUrl?: boolean; skipUrlSync?: boolean } = {}) => {
      clearDashboardReturnOrigin();
      const next: DashboardSection = { kind: 'folder', folderId };
      activeSection.value = next;
      selectedFolderId.value = folderId;
      expandAncestorsOf(folderId);
      writeLastFolderId(folderId);
      layoutPrefs.setLastExplorerRoute(next);
      closeCardMenu();
      mobileSidebarOpen.value = false;
      if (!options.skipUrlSync) {
        syncExplorerUrl(next, { replace: options.replaceUrl });
      }
    };

    const isTechnicalFolder = (folder: { id: string; name: string }) =>
      folder.name === 'Unsorted'
      || folder.name.toLowerCase() === 'default';

    const selectDashboardSection = (
      section: DashboardSection,
      options: { replaceUrl?: boolean; skipUrlSync?: boolean } = {},
    ) => {
      clearDashboardReturnOrigin();
      // «Публичные» is a query of the page it is on, and a link's page has none.
      if (props.linkShare && section.kind === 'public') {
        void router.push({ path: '/home', query: { section: 'public' } });
        return;
      }
      const normalizedSection: DashboardSection = !showPublicSection.value && section.kind === 'public'
        ? { kind: 'recent' }
        : section;
      activeSection.value = normalizedSection;
      if (normalizedSection.kind === 'folder') {
        selectFolder(normalizedSection.folderId, options);
      } else {
        if (normalizedSection.kind === 'home') {
          selectedFolderId.value = '';
        }
        if (normalizedSection.kind !== 'recent' && normalizedSection.kind !== 'gallery') {
          layoutPrefs.setLastExplorerRoute(normalizedSection);
        }
        closeCardMenu();
        if (!options.skipUrlSync && !(publicPageEnabled && showPublicSection.value && normalizedSection.kind === 'public')) {
          syncExplorerUrl(normalizedSection, { replace: options.replaceUrl });
        }
      }
      mobileSidebarOpen.value = false;
    };

    if (publicPageEnabled && isLoggedIn) {
      watch(() => activeSection.value.kind, (kind, previous) => {
        const query = router.currentRoute?.value?.query ?? {};
        if (kind === 'public' && query.section !== 'public') {
          void router.push({ query: { ...query, section: 'public' } });
        } else if (previous === 'public' && query.section === 'public') {
          const { section: _, ...rest } = query;
          void router.push({ query: rest });
        }
      });
    }

    const FEED_SIDEBAR_SECTIONS = ['recent', 'interactive'] as const;
    const onSidebarSelect = async (section: DashboardSection) => {
      if (section.kind === 'drive') {
        router.push('/drive');
        return;
      }
      clearSelection();
      const target = section.kind as FeedSection;
      if (!isLoggedIn || !(FEED_SIDEBAR_SECTIONS as readonly string[]).includes(section.kind)) {
        selectDashboardSection(section);
        return;
      }
      clearDashboardReturnOrigin();
      if (activeSection.value.kind !== 'recent') activeSection.value = { kind: 'recent' };
      syncExplorerUrl({ kind: 'recent' });
      closeCardMenu();
      mobileSidebarOpen.value = false;
      await nextTick();
      scrollToFeedSection(target);
    };

    /** One level up: parent folder, Q Space/home from a top-level folder, parent Yandex path, or Albums from a Space. */
    const { canGoBack, goBack } = useAppBack();
    const goToParentFolder = (): boolean => {
      if (activeSection.value.kind === 'folder') {
        const folder = activeFolder.value;
        if (!folder) return false;
        if (folder.parentId) selectFolder(folder.parentId);
        else if (folder.role && folder.role !== 'owner') selectDashboardSection({ kind: 'shared' });
        else selectDashboardSection({ kind: 'home' });
        return true;
      }
      if (activeSection.value.kind === 'space') {
        if (spaceView.value?.navigateUp?.()) return true;
        void onSidebarSelect({ kind: 'spaces' });
        return true;
      }
      if (activeSection.value.kind === 'yandex') {
        const cur = activeSection.value.path || '/';
        if (cur !== '/') openYandexPath(yandexParentPath(cur));
        else selectDashboardSection({ kind: 'home' });
        return true;
      }
      return false;
    };
    // Android's system Back LIFO base stack (lowest priority registered first):
    // folder up -> active search -> selection -> (dynamic: sidebar drawer, menus, modals, viewers).
    useBackHandler(goToParentFolder);
    useBackHandler(() => {
      if (!searchQuery.value.trim()) return false;
      searchQuery.value = '';
      return true;
    });
    useBackHandler(() => {
      if (!selectedKeys.value.length) return false;
      clearSelection();
      return true;
    });

    const bindDynamicBackHandler = (active: () => boolean, onBack: () => boolean) => {
      let unregister: (() => void) | null = null;
      watch(active, (isOpen) => {
        if (isOpen) {
          if (!unregister) unregister = registerBackHandler(onBack);
        } else {
          unregister?.();
          unregister = null;
        }
      }, { immediate: true });
      onBeforeUnmount(() => {
        unregister?.();
        unregister = null;
      });
    };

    bindDynamicBackHandler(
      () => mobileSidebarOpen.value,
      () => {
        if (!mobileSidebarOpen.value) return false;
        closeMobileSidebar();
        return true;
      },
    );
    bindDynamicBackHandler(
      () => Boolean(openControlMenu.value || openMenuCanvasId.value),
      () => {
        if (!openControlMenu.value && !openMenuCanvasId.value) return false;
        openControlMenu.value = '';
        closeCardMenu();
        return true;
      },
    );
    bindDynamicBackHandler(
      () => Boolean(yandexMove.value),
      () => {
        if (!yandexMove.value) return false;
        yandexMove.value = null;
        return true;
      },
    );

    const toggleSidebarWidth = () => {
      const nextCollapsed = !sidebarCollapsed.value;
      onSidebarCollapsedChange(nextCollapsed);
    };

    // ----- T-021 / UX v2 Sidebar Mode Switcher, Inline S2 Search, Table, Favorites, Group DnD, Context Menu & Gallery -----
    const sidebarMode = computed<ExplorerSidebarMode>(() => (
      activeSection.value.kind === 'gallery' ? 'media' : 'files'
    ));

    const mobileTabActivity = computed<ExplorerMobileTabId>(() => {
      if (activeSection.value.kind === 'gallery') return 'gallery';
      if (activeSection.value.kind === 'recent') return 'home';
      return 'explorer';
    });

    const showSidebarExpand = computed(() => {
      if (!isLoggedIn) return false;
      if (isMobileHeadroom.value) return !mobileSidebarOpen.value;
      return sidebarCollapsed.value;
    });

    const onExpandSidebar = () => {
      if (isMobileHeadroom.value) {
        if (mobileSidebarOpen.value) {
          closeMobileSidebar();
        } else {
          openMobileSidebar();
        }
      } else {
        onSidebarCollapsedChange(false);
      }
    };

    const explorerGridPinchEnabled = computed(() => (
      isLoggedIn
      && activeSection.value.kind !== 'gallery'
      && explorerViewMode.value === 'grid'
      && !mediaViewer.value
      && !addDialog.value.open
    ));

    const explorerGridDensityStyle = computed<Record<string, string> | undefined>(() => {
      if (explorerViewMode.value !== 'grid') return undefined;
      const vars: Record<string, string> = {
        '--explorer-mobile-cols': String(mobileTileCols.value),
      };
      if (desktopTileCols.value !== null) {
        vars['--explorer-desktop-cols'] = String(desktopTileCols.value);
      }
      return vars;
    });

    const onSidebarCollapseButton = () => {
      if (isMobileHeadroom.value && mobileSidebarOpen.value) {
        closeMobileSidebar();
      } else {
        onSidebarCollapsedChange(true);
      }
    };

    const desktopTabsEnabled = computed(() => !isAndroidApp.value && tabsEnabled());

    const showFolderFab = computed(() => (
      !mediaViewer.value && (
        activeSection.value.kind === 'recent'
        || activeSection.value.kind === 'folder'
        || activeSection.value.kind === 'home'
        || activeSection.value.kind === 'yandex'
        || (
          activeSection.value.kind === 'gallery'
          && gallerySection.value !== 'trash'
          && gallerySection.value !== 'people'
          // An open Space takes «+» from those who may add to it.
          && (!galleryAlbumId.value || ['owner', 'editor'].includes(allSpaces.value.find((s) => s.id === galleryAlbumId.value)?.role ?? ''))
          && !isGalleryAlbumReadOnly.value
          && (Boolean(galleryAlbumId.value) || !isGalleryFolderReadOnly.value)
        )
      )
    ));

    const galleryUploadPickerOpen = ref(false);
    const galleryFabUploadInput = ref<HTMLInputElement | null>(null);
    const pendingGalleryUploadDestination = ref<GalleryUploadDestination | null>(null);

    const onExplorerFabClick = () => {
      if (activeSection.value.kind === 'gallery') {
        if (galleryAlbumId.value) {
          galleryViewRef.value?.addToSpace();
          return;
        }
        galleryUploadPickerOpen.value = true;
        return;
      }
      if (activeSection.value.kind === 'yandex') {
        openYandexAddDialog(activeSection.value.path);
        return;
      }
      openAddDialog({
        provider: 'qspace',
        folderId: activeSection.value.kind === 'folder' ? activeFolder.value?.id : undefined,
      });
    };

    const onGalleryUploadFolderConfirmed = (target: GalleryUploadDestination) => {
      pendingGalleryUploadDestination.value = target;
      galleryUploadPickerOpen.value = false;
      galleryFabUploadInput.value?.click();
    };

    const onGalleryFabUploadInputChange = async (event: Event) => {
      const input = event.target as HTMLInputElement | null;
      const files = Array.from(input?.files ?? []);
      if (input) input.value = '';
      const target = pendingGalleryUploadDestination.value;
      pendingGalleryUploadDestination.value = null;
      if (!files.length) return;
      if (target?.kind === 'yandex') {
        await uploadToYandex(files, target.path || '/');
        refreshGalleryView({ clearSelection: false, invalidateFolders: false });
        return;
      }
      const targetFolder = target?.kind === 'qspace' ? (target.folderId ?? 'root') : 'root';
      const space = writableGalleryAlbum();
      const uploadedIds = await uploadFiles(files, targetFolder, space);
      if (space) await addUploadedToSpace(space, uploadedIds);
      refreshGalleryView({ clearSelection: false, invalidateFolders: true });
    };

    const addDialogTargetFolderName = computed(() => {
      if (activeSection.value.kind === 'folder' && activeFolder.value) return activeFolder.value.name;
      const found = folderOptions.value.find((f) => f.id === addDialog.value.folderId);
      return found?.name || t('explorerHomeFolder');
    });

    const onToggleMobileDrawer = () => {
      if (mobileSidebarOpen.value) closeMobileSidebar();
      else openMobileSidebar();
    };

    const onSwitchSidebarMode = (mode: ExplorerSidebarMode) => {
      if (mode === 'media') {
        if (activeSection.value.kind === 'yandex') {
          galleryYandexPath.value = activeSection.value.path;
          galleryAlbumId.value = null;
          galleryFolderId.value = null;
          galleryHighlightFolderId.value = null;
          galleryHighlightFileId.value = null;
          galleryFocusedPhoto.value = null;
          gallerySection.value = 'library';
        }
        selectDashboardSection({ kind: 'gallery' });
        mobileSidebarOpen.value = false;
        return;
      }
      if (activeSection.value.kind === 'gallery') {
        if (galleryYandexPath.value !== null) {
          openYandexPath(galleryYandexPath.value);
          mobileSidebarOpen.value = false;
          return;
        }
        const view = galleryViewRef.value as { getActiveFocusTransfer?: () => GalleryFocusTransfer | null } | null;
        const transfer: GalleryFocusTransfer | null = typeof view?.getActiveFocusTransfer === 'function'
          ? view.getActiveFocusTransfer()
          : (galleryFocusedPhoto.value
            ? {
                fileId: galleryFocusedPhoto.value.fileId,
                folderId: galleryFocusedPhoto.value.folderId ?? null,
                shared: Boolean(galleryFocusedPhoto.value.share),
                selectedIds: [galleryFocusedPhoto.value.fileId],
              }
            : null);
        if (transfer) {
          const keys = transfer.selectedIds.map((id) => `drive-file:${id}`);
          const primaryKey = `drive-file:${transfer.fileId}`;
          pendingExplorerSelectionKeys.value = keys;
          transferredExplorerKeys.value = new Set(keys);
          pendingScrollToSelectKey.value = primaryKey;
          if (transfer.folderId) {
            selectFolder(transfer.folderId);
          } else if (!transfer.shared) {
            selectDashboardSection({ kind: 'home' });
          } else {
            selectDashboardSection({ kind: 'shared' });
          }
          mobileSidebarOpen.value = false;
          return;
        }
      }
      const remembered = layoutPrefs.lastExplorerRoute.value;
      if (remembered) {
        selectDashboardSection(remembered);
      } else {
        const firstOwn = ownResourceFolders.value.find((f) => !isTechnicalFolder(f)) || allFolderSummaries.value[0];
        if (firstOwn) selectFolder(firstOwn.id);
        else selectDashboardSection({ kind: 'recent' });
      }
      mobileSidebarOpen.value = false;
    };

    const onSelectActivity = (activity: ExplorerMobileTabId) => {
      if (activity === 'home') {
        selectDashboardSection({ kind: 'recent' });
        return;
      }
      if (activity === 'gallery') {
        selectDashboardSection({ kind: 'gallery' });
        mobileSidebarOpen.value = false;
        return;
      }
      onSwitchSidebarMode('files');
    };

    const headroomViewToggleMode = computed<HeadroomViewToggleMode>(() => {
      if (activeSection.value.kind === 'trash') return 'none';
      return 'explorer';
    });

    // Global shortcut: Ctrl/Cmd+K -> Unified S2 Inline Search in Files or Media
    const onExplorerShortcutKeydown = (event: KeyboardEvent) => {
      if (layoutShortcutsEnabled() && (event.altKey || event.shiftKey || event.defaultPrevented)) return;
      if (!isLoggedIn || !(event.ctrlKey || event.metaKey)) return;
      const key = shortcutKey(event);
      if (key === 'k') {
        event.preventDefault();
        if (activeSection.value.kind === 'gallery') {
          (galleryViewRef.value as { focusSearch?: () => void } | null)?.focusSearch?.();
        } else {
          headroomBarRef.value?.focusSearch?.();
        }
      }
    };
    onMounted(() => window.addEventListener('keydown', onExplorerShortcutKeydown));
    onBeforeUnmount(() => {
      window.removeEventListener('keydown', onExplorerShortcutKeydown);
    });

    // Unified S2 Inline Search scope & data (real folders, albums, resources & drive files)
    const s2ScopeLabel = computed<string | null>(() => {
      if (activeSection.value.kind === 'folder' && activeFolder.value) return activeFolder.value.name;
      if (activeSection.value.kind === 'home') return null;
      if (activeSection.value.kind === 'yandex') {
        const p = activeSection.value.path || '/';
        return p !== '/' ? (p.split('/').filter(Boolean).pop() || t('yandexDisk')) : t('yandexDisk');
      }
      if (activeSection.value.kind === 'space' && activeSpace.value) {
        const subName = spaceView.value?.currentFolderName
          || (activeSpaceFolderId.value
            ? (activeSpace.value.sources.find((s) => s.folderId === activeSpaceFolderId.value)?.title
              ?? allResourceFolders.value.find((f) => f.id === activeSpaceFolderId.value)?.name
              ?? '')
            : '');
        return subName ? `${activeSpace.value.name} / ${subName}` : activeSpace.value.name;
      }
      return null;
    });

    watch(
      [() => activeSection.value.kind, selectedFolderId, spaceId, yandexPath],
      () => {
        s2ScopeMode.value = 'current';
      },
    );

    const yandexLoadedItems = computed<YandexItem[]>(() => {
      const exposed = (yandexView.value as { items?: YandexItem[] | Ref<YandexItem[]> } | null)?.items;
      if (Array.isArray(exposed)) return exposed;
      if (exposed && 'value' in exposed && Array.isArray(exposed.value)) return exposed.value;
      return yandexFiles.value;
    });

    const isYandexScopedSearch = computed(
      () => activeSection.value.kind === 'yandex' && s2ScopeMode.value === 'current',
    );

    const activeSubtreeFolderIds = computed<Set<string> | null>(() => {
      if (s2ScopeMode.value !== 'current') return null;
      if (activeSection.value.kind !== 'folder' || !activeFolder.value) return null;
      const set = new Set<string>([activeFolder.value.id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const f of allResourceFolders.value) {
          if (f.parentId && set.has(f.parentId) && !set.has(f.id)) {
            set.add(f.id);
            grew = true;
          }
        }
      }
      return set;
    });

    const s2SearchFolders = computed<InlineSearchFolder[]>(() => {
      if (isYandexScopedSearch.value) {
        return yandexLoadedItems.value
          .filter((item) => item.type === 'dir')
          .map((dir) => ({
            id: `yandex:${dir.path}`,
            name: dir.name,
            path: dir.path,
          }));
      }
      const subtree = activeSubtreeFolderIds.value;
      const list = subtree
        ? allResourceFolders.value.filter((f) => subtree.has(f.id) && f.id !== activeFolder.value?.id)
        : allResourceFolders.value;
      return list.map((f) => ({
        id: f.id,
        name: f.name,
        path: folderPathById.value.get(f.id) || f.name,
      }));
    });

    const s2SearchAlbums = computed<InlineSearchAlbum[]>(() => {
      if (isYandexScopedSearch.value) return [];
      const list = s2ScopeMode.value === 'current' && activeSection.value.kind === 'space' && spaceId.value
        ? allSpaces.value.filter((s) => s.id === spaceId.value)
        : allSpaces.value;
      return list.map((s) => ({
        id: s.id,
        name: s.name,
        count: s.sourceCount,
      }));
    });

    const s2SearchItems = computed<InlineSearchItem[]>(() => {
      if (isYandexScopedSearch.value) {
        const scopeName = s2ScopeLabel.value || t('yandexDisk');
        return yandexLoadedItems.value
          .filter((item) => item.type === 'file')
          .map((file) => {
            const lower = file.name.toLowerCase();
            const isPdf = file.mime === 'application/pdf' || lower.endsWith('.pdf');
            const isMedia = isYandexMediaItem(file);
            return {
              id: `yandex:${file.path}`,
              title: file.name,
              type: isPdf ? 'pdf' : isMedia ? 'media' : isMarkdownFile(file) ? 'document' : 'other',
              mimeType: file.mime ?? undefined,
              folderName: scopeName,
            };
          });
      }
      const subtree = activeSubtreeFolderIds.value;
      const inFolderScope = (fid?: string | null) => {
        if (!subtree) return true;
        return Boolean(fid && subtree.has(fid));
      };
      const mapTags = (raw?: CanvasTag[]) => (raw || []).map((tg) => tg.name).filter(Boolean);
      const entries: InlineSearchItem[] = [];
      for (const item of own.value) {
        if (!inFolderScope(item.folderId)) continue;
        entries.push({
          id: `canvas:${item.id}`,
          title: item.title || t('untitled'),
          type: 'canvas',
          folderId: item.folderId,
          folderName: item.folderId ? folderPathById.value.get(item.folderId) || null : null,
          tags: mapTags(item.tags),
        });
      }
      for (const item of allHtmlDocumentsRaw.value) {
        if (!inFolderScope(item.folderId)) continue;
        entries.push({
          id: `html-document:${item.id}`,
          title: item.title || t('untitled'),
          type: 'html',
          folderId: item.folderId,
          folderName: item.folderId ? folderPathById.value.get(item.folderId) || null : null,
          tags: mapTags(item.tags),
        });
      }
      for (const item of allTextDocumentsRaw.value) {
        if (!inFolderScope(item.folderId)) continue;
        entries.push({
          id: `text-document:${item.id}`,
          title: item.title || t('untitled'),
          type: 'document',
          folderId: item.folderId,
          folderName: item.folderId ? folderPathById.value.get(item.folderId) || null : null,
          tags: mapTags(item.tags),
        });
      }
      for (const item of interactiveTemplateItems.value) {
        if (!inFolderScope(item.folderId)) continue;
        entries.push({
          id: `interactive-template:${item.id}`,
          title: item.title || t('untitled'),
          type: 'document',
          folderId: item.folderId,
          folderName: item.folderId ? folderPathById.value.get(item.folderId) || null : null,
        });
      }
      const combinedDriveFiles = [...folderDriveFiles.value, ...homeRootDriveFiles.value];
      const seenDrive = new Set<string>();
      for (const file of combinedDriveFiles) {
        if (seenDrive.has(file.id)) continue;
        seenDrive.add(file.id);
        if (!inFolderScope(file.folderId)) continue;
        const lower = file.name.toLowerCase();
        const isPdf = file.mime === 'application/pdf' || lower.endsWith('.pdf');
        const isMedia = isVideoFile(file) || isPictureFile(file);
        entries.push({
          id: `drive-file:${file.id}`,
          fileId: file.id,
          title: file.name,
          type: isPdf ? 'pdf' : isMedia ? 'media' : isMarkdownFile(file) ? 'document' : 'other',
          mimeType: file.mime,
          folderId: file.folderId,
          folderName: file.folderId ? folderPathById.value.get(file.folderId) || null : null,
        });
      }
      return entries;
    });

    const onSearchSelectFolder = (folderId: string) => {
      if (folderId.startsWith('yandex:')) {
        openYandexPath(folderId.slice('yandex:'.length) || '/');
        return;
      }
      selectFolder(folderId);
    };

    const onSearchSelectAlbum = (albumId: string) => {
      selectDashboardSection({ kind: 'space', spaceId: albumId });
    };

    const onSearchOpenItem = (item: InlineSearchItem) => {
      const colonIdx = item.id.indexOf(':');
      const kind = colonIdx > 0 ? item.id.slice(0, colonIdx) : '';
      const rawId = colonIdx > 0 ? item.id.slice(colonIdx + 1) : item.id;
      if (kind === 'yandex') {
        const yItem = yandexLoadedItems.value.find((y) => y.path === rawId)
          || yandexFiles.value.find((y) => y.path === rawId);
        if (yItem) {
          if (yItem.type === 'dir') openYandexPath(yItem.path);
          else if (isYandexMedia(yItem)) openYandexImage(yItem);
          else if (isMarkdownFile(yItem)) openYandexMarkdown(yItem);
          else void downloadYandexFile(yItem);
        }
        return;
      }
      if (kind === 'drive-file' || item.fileId) {
        const fid = item.fileId || rawId;
        const folderPool = item.folderId && sidebarDriveFiles.files[item.folderId]?.length
          ? sidebarDriveFiles.files[item.folderId]!
          : null;
        const knownPool = folderDriveFiles.value.some((f) => f.id === fid)
          ? folderDriveFiles.value
          : homeRootDriveFiles.value.some((f) => f.id === fid)
            ? homeRootDriveFiles.value
            : folderPool;
        const file = knownPool?.find((f) => f.id === fid)
          || folderDriveFiles.value.find((f) => f.id === fid)
          || homeRootDriveFiles.value.find((f) => f.id === fid);
        if (file) {
          if (isDriveMedia(file)) {
            const mediaSiblings = (knownPool || [file]).filter(isDriveMedia);
            const idx = mediaSiblings.findIndex((f) => f.id === file.id);
            openDriveMediaList(mediaSiblings.length ? mediaSiblings : [file], idx >= 0 ? idx : 0);
          } else if (isMarkdownFile(file)) {
            openDriveMarkdown(file);
          } else {
            void openFileByDownload(file.id, file.name);
          }
        } else if (item.type === 'media' || isPictureFile({ name: item.title, mime: item.mimeType }) || isVideoFile({ name: item.title, mime: item.mimeType })) {
          const siblingSearchMedia = s2SearchItems.value.filter(
            (candidate) => candidate.type === 'media' || isPictureFile({ name: candidate.title, mime: candidate.mimeType }) || isVideoFile({ name: candidate.title, mime: candidate.mimeType }),
          );
          const list = siblingSearchMedia.some((s) => (s.fileId || s.id.replace(/^drive-file:/, '')) === fid)
            ? siblingSearchMedia
            : [item];
          const mapped = list.map((entry) => {
            const entryId = entry.fileId || entry.id.replace(/^drive-file:/, '');
            const isVid = isVideoFile({ name: entry.title, mime: entry.mimeType });
            return driveViewerItem({
              id: entryId,
              name: entry.title,
              mime: entry.mimeType,
              kind: isVid ? 'video' : 'photo',
              folderId: entry.folderId ?? null,
            });
          });
          const startIdx = mapped.findIndex((m) => m.fileId === fid);
          showDriveMedia(mapped, startIdx);
        } else if (isMarkdownFile({ name: item.title })) {
          openDriveMarkdown({ id: fid, name: item.title, folderId: item.folderId ?? null });
        } else {
          void openFileByDownload(fid, item.title);
        }
        return;
      }
      openSpaceResource(kind || 'canvas', rawId);
    };

    const onSearchSelectTag = (tag: string) => {
      searchQuery.value = tag;
    };

    // Home Favorites section (folders, albums/spaces, resources & drive files)
    type HomeFavoriteTile = {
      key: string;
      kind: 'folder' | 'space' | 'canvas' | 'html-document' | 'text-document' | 'interactive-template' | 'drive-file' | 'file';
      id: string;
      name: string;
      subtitle: string;
      routeId?: string;
    };
    const rememberedFavoriteMeta = reactive<Record<string, { name: string; kind: string; id: string }>>({});
    const favoriteTiles = computed<HomeFavoriteTile[]>(() => {
      const result: HomeFavoriteTile[] = [];
      for (const key of layoutPrefs.favorites.value) {
        if (key.startsWith('folder:')) {
          const id = key.slice('folder:'.length);
          const f = allFolderSummaries.value.find((item) => item.id === id);
          if (f) result.push({ key, kind: 'folder', id: f.id, name: f.name, subtitle: t('qSpace') });
        } else if (key.startsWith('space:') || key.startsWith('album:')) {
          const id = key.replace(/^(space:|album:)/, '');
          const s = allSpaces.value.find((item) => item.id === id);
          if (s) result.push({ key, kind: 'space', id: s.id, name: s.name, subtitle: t('spaces') });
        } else if (key.startsWith('drive-file:') || key.startsWith('file:')) {
          const id = key.replace(/^(drive-file:|file:)/, '');
          const file = folderDriveFiles.value.find((f) => f.id === id)
            || homeRootDriveFiles.value.find((f) => f.id === id);
          const meta = rememberedFavoriteMeta[key];
          if (file) {
            result.push({ key, kind: 'drive-file', id: file.id, name: file.name, subtitle: favoriteFileSubtitle(file.name) });
          } else if (meta) {
            result.push({ key, kind: 'drive-file', id: meta.id, name: meta.name, subtitle: favoriteFileSubtitle(meta.name) });
          }
        } else {
          const item = (dashboardItemsByKey.value as ReadonlyMap<string, FolderItem>).get(key);
          if (item) {
            result.push({
              key,
              kind: item.type,
              id: item.id,
              routeId: ('slug' in item && item.slug) || item.id,
              name: item.title || t('untitled'),
              subtitle: resourceTypeLabel(item.type, t),
            });
          } else if (rememberedFavoriteMeta[key]) {
            const meta = rememberedFavoriteMeta[key]!;
            result.push({
              key,
              kind: (meta.kind as HomeFavoriteTile['kind']) || 'canvas',
              id: meta.id,
              name: meta.name,
              subtitle: resourceTypeLabel(meta.kind, t),
            });
          }
        }
      }
      return result;
    });
    const countLabel = (count: number | undefined) => (count ? objectsCount(count, t, locale.value) : t('emptyFolder'));
    // Pictures of Home's tiles: folders by their first photos, Spaces by the covers the hub names.
    const folderCovers = useFolderCovers();
    const homePreviews = useCardPreviews();
    const spaceCoverKey = (fileId: string) => `space-cover:${fileId}`;
    const homeCoversOf = (kind: string, id: string): string[] => {
      if (kind === 'folder') return folderCovers.coversOf(id);
      if (kind !== 'space') return [];
      const ids = allSpaces.value.find((space) => space.id === id)?.coverFileIds ?? [];
      return ids.flatMap((fileId) => homePreviews.previewOf(spaceCoverKey(fileId)) ?? []);
    };
    watch(
      () => (isHomeFeed.value && explorerViewMode.value === 'grid' ? [favoriteTiles.value, topFolderTiles.value, spaceTiles.value] as const : null),
      (shown) => {
        if (!shown) return;
        const [favorites, folders, spaces] = shown;
        folderCovers.load([...favorites.filter((fav) => fav.kind === 'folder').map((fav) => fav.id), ...folders.map((folder) => folder.id)]);
        void homePreviews.load([
          ...favorites
            .filter((fav) => (fav.kind === 'drive-file' || fav.kind === 'file') && /\.(jpe?g|png|webp|gif|heic|heif|avif|mp4|mov|webm|mkv|avi)$/i.test(fav.name))
            .map((fav) => ({ key: fav.key, fileId: fav.id })),
          ...spaces.flatMap((space) => (space.coverFileIds ?? []).slice(0, 4).map((fileId) => ({ key: spaceCoverKey(fileId), fileId }))),
        ]);
      },
      { immediate: true },
    );
    const favoriteFileSubtitle = (name: string): string =>
      isMarkdownFile({ name }) ? t('document') : resourceTypeLabel('drive-file', t);
    const isMarkdownFavorite = (fav: HomeFavoriteTile): boolean =>
      (fav.kind === 'drive-file' || fav.kind === 'file') && isMarkdownFile({ name: fav.name });
    const favoriteDisplayName = (fav: HomeFavoriteTile): string => {
      if ((fav.kind === 'drive-file' || fav.kind === 'file') && isMarkdownFile({ name: fav.name })) {
        return displayFileName(fav.name);
      }
      return fav.name;
    };
    const openFavoriteTile = (fav: HomeFavoriteTile) => {
      if (fav.kind === 'space') {
        selectDashboardSection({ kind: 'space', spaceId: fav.id });
      } else if (fav.kind === 'folder') {
        selectFolder(fav.id);
      } else if (fav.kind === 'drive-file' || fav.kind === 'file') {
        const file = activeDriveFiles.value.find((f) => f.id === fav.id)
          || folderDriveFiles.value.find((f) => f.id === fav.id)
          || homeRootDriveFiles.value.find((f) => f.id === fav.id);
        if (file) {
          if (isDriveMedia(file)) openDriveImage(file);
          else if (isMarkdownFile(file)) openDriveMarkdown(file);
          else void openFileByDownload(file.id, file.name);
        } else if (isPictureFile({ name: fav.name }) || isVideoFile({ name: fav.name })) {
          showDriveMedia([driveViewerItem({ id: fav.id, name: fav.name, kind: isVideoFile({ name: fav.name }) ? 'video' : 'photo' })]);
        } else if (isMarkdownFile({ name: fav.name })) {
          openDriveMarkdown({ id: fav.id, name: fav.name });
        } else {
          void openFileByDownload(fav.id, fav.name);
        }
      } else {
        openSpaceResource(fav.kind, fav.routeId || fav.id);
      }
    };

    // Album memberships map (#16) for Table «Spaces» column across all non-Album sections
    const albumMemberships = ref<SpaceMembershipsResponse | null>(null);
    const refreshAlbumMemberships = async () => {
      if (!isLoggedIn || typeof spacesApi.memberships !== 'function') {
        albumMemberships.value = null;
        return;
      }
      try {
        const revision = accessRevision.value;
        const result = await spacesApi.memberships();
        if (revision === accessRevision.value) albumMemberships.value = result;
      } catch {
        // Keep last known memberships on transient error
      }
    };
    watch(allSpaces, () => {
      void refreshAlbumMemberships();
    }, { immediate: true });

    const onOpenAlbumByIdOrName = (albumIdOrName: string) => {
      const target = allSpaces.value.find((s) => s.id === albumIdOrName || s.name === albumIdOrName)
        || albumMemberships.value?.albums?.find((a) => a.id === albumIdOrName || a.name === albumIdOrName);
      const targetId = target?.id || albumIdOrName;
      if (targetId) {
        selectDashboardSection({ kind: 'space', spaceId: targetId });
      }
    };

    // Real Q Space/home root folder contents (global search expansion when any filter is active)
    const homeRootSubfolders = computed(() => {
      if (selectedTags.value.length > 0) return [];
      if (s2TypeFilter.value !== 'all' && s2TypeFilter.value !== 'folder') return [];
      if (searchSelectedTypes.value.length > 0 && !searchSelectedTypes.value.includes('folder')) return [];
      const ownIds = new Set(ownResourceFolders.value.map((f) => f.id));
      const needle = searchQuery.value.trim();
      const isGlobalSearch = Boolean(needle || s2TypeFilter.value !== 'all' || searchSelectedTypes.value.length > 0);
      return allFolderSummaries.value
        .filter((folder) => (
          isGlobalSearch
            ? true
            : folder.role === 'owner' && (folder.parentId ?? null) === null && ownIds.has(folder.id)
        ))
        .filter((folder) => isGlobalSearch || !isTechnicalFolder(folder) || folder.items.length > 0 || (folderFiles.counts[folder.id] ?? 0) > 0)
        .filter((folder) => !needle || matchesSearchQuery({ title: folder.name, folderPath: facetSearch.getFolderPath(folder.parentId) }, needle))
        .map((folder) => ({
          id: folder.id,
          name: folder.name,
          role: folder.role,
          count:
            folder.items.length +
            (folderFiles.counts[folder.id] ?? 0) +
            (subfolderCounts.value.get(folder.id) ?? 0),
          latest: folderLatest.value.get(folder.id) ?? null,
        }))
        .sort(compareFolders);
    });
    const homeRootItems = computed<FolderItem[]>(() => {
      const filterActive = Boolean(searchQuery.value.trim() || s2TypeFilter.value !== 'all' || searchSelectedTypes.value.length > 0 || selectedTags.value.length > 0);
      if (filterActive) {
        return collectAllFacetResources();
      }
      return sortFolderItems(
        [
          ...unfiledCanvases.value,
          ...unfiledHtmlDocuments.value,
          ...unfiledTextDocuments.value,
          ...unfiledInteractiveTemplateItems.value,
        ].filter((item) => matchesFolderItem(item, t('explorerHomeFolder')) && matchesS2ItemType(item.type)),
      );
    });
    const homeRootEmpty = computed(() => Boolean(
      !homeRootSubfolders.value.length
      && !homeRootItems.value.length
      && !homeRootFileCount.value,
    ));
    const showScopedSearchEverywhereCta = computed(() => {
      if (s2ScopeMode.value !== 'current' || !s2ScopeLabel.value) return false;
      if (!searchQuery.value.trim() && s2TypeFilter.value === 'all' && !searchSelectedTypes.value.length && !selectedTags.value.length) return false;
      if (activeSection.value.kind === 'home') return homeRootEmpty.value;
      if (activeSection.value.kind === 'folder') return activeFolderEmpty.value;
      if (activeSection.value.kind === 'yandex') {
        const needle = searchQuery.value.trim().toLocaleLowerCase();
        if (!needle) return false;
        const list = yandexLoadedItems.value;
        return list.length > 0 && !list.some((item) => item.name.toLocaleLowerCase().includes(needle));
      }
      return false;
    });
    const homeRootTableRows = computed<ExplorerTableRow[]>(() =>
      buildFolderExplorerTableRows(
        homeRootSubfolders.value,
        homeRootItems.value,
        homeRootFilteredDriveFiles.value ?? homeRootDriveFiles.value,
        { sourceLabel: `${t('qSpace')}/${t('explorerHomeFolder')}`, t, selectionKey, albumMemberships: albumMemberships.value },
      ),
    );

    // Windows Explorer table rows for active folder & Home Recents
    const activeFolderTableRows = computed<ExplorerTableRow[]>(() => {
      if (!activeFolder.value) return [];
      return buildFolderExplorerTableRows(
        activeSubfolders.value,
        activeFolder.value.items,
        activeFolderFilteredDriveFiles.value ?? folderDriveFiles.value,
        { sourceLabel: t('qSpace'), t, selectionKey, albumMemberships: albumMemberships.value },
      );
    });
    const recentTableRows = computed<ExplorerTableRow[]>(() =>
      buildFolderExplorerTableRows(
        [],
        visibleRecent.value.map((r) => ({
          type: r.type,
          id: r.id,
          title: r.title,
          updatedAt: r.updatedAt ?? null,
          openedAt: r.openedAt,
          folderId: null,
          templateType: r.templateType ?? null,
        })),
        [],
        { sourceLabel: t('qSpace'), t, selectionKey, albumMemberships: albumMemberships.value },
      ),
    );
    const sharedTableRows = computed<ExplorerTableRow[]>(() =>
      buildFolderExplorerTableRows(
        // The table has no dimmed rows: under a search or a filter only what matches stays.
        allFolderSummaries.value.filter((folder) => sharedFolderTiles.value.some((tile) => tile.id === folder.id && !tile.zeroMatch)),
        feedItems(sharedFiltered.value, 'shared'),
        [],
        { sourceLabel: `${t('qSpace')}/${t('sharedWithMe')}`, t, selectionKey, albumMemberships: albumMemberships.value },
      ),
    );
    const interactiveTableRows = computed<ExplorerTableRow[]>(() =>
      buildFolderExplorerTableRows(
        [],
        feedItems(visibleInteractiveTemplateItems.value, 'interactive'),
        [],
        { sourceLabel: t('qSpace'), t, selectionKey, albumMemberships: albumMemberships.value },
      ),
    );
    const publicTableRows = computed<ExplorerTableRow[]>(() =>
      buildFolderExplorerTableRows(
        [],
        feedItems(publicFiltered.value, 'public'),
        [],
        { sourceLabel: `${t('qSpace')}/${t('public')}`, t, selectionKey, albumMemberships: albumMemberships.value },
      ),
    );
    const openExplorerTableRow = (row: ExplorerTableRow) => {
      if (row.isFolder || row.kind === 'folder') {
        selectFolder(row.id);
        return;
      }
      if (row.kind === 'file' || row.kind === 'drive-file') {
        const file = activeDriveFiles.value.find((f) => f.id === row.id);
        if (file) {
          if (isDriveMedia(file)) openDriveImage(file);
          else if (isMarkdownFile(file)) openDriveMarkdown(file);
          else void openFileByDownload(file.id, file.name);
        }
        return;
      }
      openSpaceResource(row.kind, row.id);
    };

    // Album Share Modal (unified space entity)
    type ResourceShareKind = 'canvas' | 'html-document' | 'text-document' | 'interactive-template';
    type UnifiedShareTarget = {
      targetType: ShareTargetType;
      targetId?: string;
      path?: string;
      isDir?: boolean;
      title?: string;
      tempBundleId?: string;
      showAccess?: boolean;
      autoSyncBadge?: boolean;
      startWith?: 'link' | 'people';
    };

    const spacesOverviewRef = ref<{ reload?: () => Promise<void> } | null>(null);
    // «Доступные мне» / Spaces own a PrioritySortBar and publish their own search-bar facets.
    const feedFacets = shallowRef<FeedFacetsBinding | null>(null);
    const onFeedFacets = (binding: FeedFacetsBinding | null) => { feedFacets.value = binding; };
    const onToggleFeedFacet = (groupKey: string, optionKey: string) => feedFacets.value?.toggle(groupKey, optionKey);
    const onResetSearchFilters = () => {
      if (feedFacets.value) feedFacets.value.reset();
      else resetFilters();
    };
    // These sections carry their own PrioritySortBar, selection dock and context menu.
    const isOverviewFeed = computed(() => showSharedMountsFeed.value || activeSection.value.kind === 'spaces' || activeSection.value.kind === 'link');
    const hasFeedSortBar = computed(() => isOverviewFeed.value || activeSection.value.kind === 'space');
    /** Tags of the resources this account can list, by `<kind>:<id>`: a Space's feed carries none itself. */
    const spaceResourceTags = computed<ReadonlyMap<string, readonly string[]>>(() => {
      const map = new Map<string, readonly string[]>();
      for (const item of facetResourcesPool.value) {
        if (item.tags?.length) map.set(`${item.type}:${item.id}`, item.tags.map((tag) => tag.name));
      }
      for (const [key, item] of dashboardItemsByKey.value) {
        if (item.tags?.length) map.set(key, item.tags.map((tag) => tag.name));
      }
      return map;
    });
    const spaceInfoRefreshToken = ref(0);
    const unifiedShare = ref<UnifiedShareTarget | null>(null);

    const openUnifiedShare = (target: UnifiedShareTarget) => {
      const id = target.targetId;
      if (id && !target.tempBundleId && target.targetType !== 'yandex_ref') {
        const known = target.targetType === 'space' ? allSpaces.value.find(space => space.id === id)
          : target.targetType === 'folder' ? allResourceFolders.value.find(folder => folder.id === id)
          : target.targetType === 'file' ? driveFilesByKey.value.get(`drive-file:${id}`)
          : dashboardItemsByKey.value.get(`${target.targetType}:${id}`);
        const ownerId = known?.ownerId;
        const role = known && 'role' in known ? known.role : undefined;
        if ((ownerId && ownerId !== currentUser.value?.id) || (role && role !== 'owner')) {
          target = { ...target, showAccess: true };
        }
      }
      unifiedShare.value = target;
    };

    const openAlbumShareById = async (targetId: string, startWith?: 'people') => {
      const known = allSpaces.value.find((s) => s.id === targetId);
      let title = known?.name || t('share');
      let autoSyncBadge = false;
      try {
        const details = await spacesApi.get(targetId);
        if (details) {
          title = details.name || title;
          autoSyncBadge = Boolean(details.sources?.some((s) => s.kind === 'yandex' && s.yandexPath !== '/.qspace-direct'));
        }
      } catch {
        // Keep known title if metadata fetch fails
      }
      openUnifiedShare({
        targetType: 'space',
        targetId,
        title,
        autoSyncBadge,
        startWith,
      });
    };

    // A wishlist has its own share window (public link + invites) instead of the generic panel.
    const wishlistShare = ref<{ id: string; title: string; role: 'owner' | 'edit' | 'read' } | null>(null);

    const openResourceShareModal = async (kind: ResourceShareKind, id: string) => {
      if (kind === 'interactive-template') {
        const cached = interactiveTemplateItems.value.find((item) => item.id === id);
        if (cached) {
          if (cached.templateType === 'wishlist') {
            wishlistShare.value = { id, title: cached.title, role: cached.role ?? 'read' };
            return;
          }
        } else {
          try {
            const loaded = await interactiveTemplates.get(id);
            if (loaded.templateType === 'wishlist') {
              wishlistShare.value = { id, title: loaded.title, role: loaded.role ?? 'read' };
              return;
            }
          } catch (cause) {
            setFeedback('error', cause instanceof Error && cause.message ? cause.message : t('wlShareLoadFailed'));
            return;
          }
        }
      }
      const known = dashboardItemsByKey.value.get(`${kind}:${id}`);
      openUnifiedShare({
        targetType: kind,
        targetId: id,
        title: known?.title || t('share'),
      });
    };

    const onUnifiedShareChanged = async (nextState: ShareStateDto) => {
      if (nextState.targetType === 'space') {
        if (activeSpace.value?.id === nextState.targetId) {
          try {
            activeSpace.value = await spacesApi.get(nextState.targetId);
          } catch {
            // Keep existing activeSpace
          }
          spaceInfoRefreshToken.value += 1;
        }
        if (nextState.spaceKind !== 'share_bundle') {
          void loadSpaces(true);
          void refreshAlbumMemberships();
        }
      }
      if (activeSection.value.kind === 'spaces') {
        void spacesOverviewRef.value?.reload?.();
      }
    };

    // The event names no particular path. Drop stale slices before the first await,
    // then ask the hub again so access through another valid path survives.
    onBeforeUnmount(onAccessChanged(() => {
      accessRevision.value++;
      try {
        for (const version of [3, 2, 1]) sessionStorage.removeItem(dashboardCacheKey(version));
      } catch { /* storage disabled */ }
      const userId = currentUser.value?.id;
      ownResourceFolders.value = ownedFolderSnapshot(ownResourceFolders.value, userId);
      yandexTextDocuments.value = yandexTextDocuments.value.filter(doc => !!userId && doc.ownerId === userId);
      publicCanvases.value = [];
      publicHtmlDocuments.value = [];
      publicTextDocuments.value = [];
      shared.value = [];
      sharedHtmlDocuments.value = [];
      sharedTextDocuments.value = [];
      sharedResourceFolders.value = [];
      allHtmlDocumentsRaw.value = [];
      allTextDocumentsRaw.value = [];
      interactiveTemplateItems.value = [];
      sharedResourceTags.value = [];
      incomingRequests.value = [];
      recentResourceHistory.value = [];
      folderDriveFiles.value = [];
      rawFolderDriveFiles.value = [];
      homeRootDriveFiles.value = [];
      rawHomeRootDriveFiles.value = [];
      folderFiles.forget();
      sidebarDriveFiles.forget();
      folderFilesRefreshKey.value++;
      spaceFeedItems.value = [];
      activeSpace.value = null;
      albumMemberships.value = null;
      resetSpaces();
      clearSelection();
      propertiesFile.value = null;
      unifiedShare.value = null;
      explorerCtxMenu.value.open = false;
      if (activeSection.value.kind === 'gallery') refreshGalleryView({ clearSelection: true, invalidateFolders: true });
      void loadRecentResources();
    }));

    // Acceptances and revocations both invalidate cached search paths and facets.
    onBeforeUnmount(onIncomingMutated(() => {
      if (!isLoggedIn) return;
      facetSearch.invalidateAccess();
      void load({ showLoading: loading.value });
      void loadSpaces(true);
      void refreshAlbumMemberships();
      if (activeSection.value.kind === 'spaces') void spacesOverviewRef.value?.reload?.();
    }));

    const onUnifiedShareSavedAsAlbum = (updatedSpace: SpaceDetails) => {
      if (unifiedShare.value?.tempBundleId === updatedSpace.id) {
        unifiedShare.value = { ...unifiedShare.value, tempBundleId: undefined, title: updatedSpace.name };
      }
      if (activeSpace.value?.id === updatedSpace.id) {
        activeSpace.value = updatedSpace;
      }
      void loadSpaces(true);
      if (activeSection.value.kind === 'spaces') {
        void spacesOverviewRef.value?.reload?.();
      }
    };

    const onCloseUnifiedShare = (summary?: UnifiedShareCloseSummary) => {
      const current = unifiedShare.value;
      unifiedShare.value = null;
      if (
        current?.tempBundleId
        && summary
        && !summary.hasLink
        && summary.grantCount === 0 && !summary.pendingCount
        && !summary.convertedToAlbum
      ) {
        void spacesApi.remove(current.tempBundleId).catch(() => {});
      }
      if (activeSection.value.kind === 'spaces') {
        void spacesOverviewRef.value?.reload?.();
      }
    };

    const buildGroupDragEntriesForKeys = (keys: readonly string[]): GroupDragEntry[] => {
      const entries: GroupDragEntry[] = [];
      const seen = new Set<string>();
      for (const key of keys) {
        if (!key || seen.has(key)) continue;
        seen.add(key);
        if (key.startsWith('folder:')) {
          const id = key.slice('folder:'.length);
          const folder = allFolderSummaries.value.find((f) => f.id === id)
            || allResourceFolders.value.find((f) => f.id === id);
          if (folder) {
            entries.push({ key, id: folder.id, kind: 'folder', name: folder.name, folderId: folder.id });
            continue;
          }
        }
        const driveId = key.startsWith('drive-file:')
          ? key.slice('drive-file:'.length)
          : key.startsWith('drive:')
            ? key.slice('drive:'.length)
            : '';
        if (driveId) {
          const file = driveFilesByKey.value.get(`drive-file:${driveId}`)
            || folderDriveFiles.value.find((f) => f.id === driveId)
            || homeRootDriveFiles.value.find((f) => f.id === driveId);
          if (file) {
            entries.push({
              key: `drive-file:${file.id}`,
              id: file.id,
              kind: 'drive-file',
              name: file.name,
              folderId: file.folderId ?? null,
            });
            continue;
          }
        }
        const normalizedItemKey = key.startsWith('doc:')
          ? `text-document:${key.slice('doc:'.length)}`
          : key;
        const item = itemsBySelectionKey.value.get(normalizedItemKey);
        if (item) {
          entries.push({
            key: selectionKey(item),
            id: item.id,
            kind: item.type,
            name: item.title || t('untitled'),
            folderId: item.folderId ?? null,
          });
          continue;
        }
        const tableRow = allTableRowsByKey.value.get(key);
        if (tableRow) {
          entries.push({
            key: tableRow.key,
            id: tableRow.id,
            kind: tableRow.kind,
            name: tableRow.name,
            folderId: tableRow.folderId,
            path: tableRow.path,
          });
          continue;
        }
        const spaceItem = spaceItemsByKey.value.get(key);
        if (spaceItem && spaceItem.id) {
          entries.push({
            key,
            id: spaceItem.id,
            kind: spaceItem.kind,
            name: spaceItem.name,
            path: spaceItem.path,
          });
        }
      }
      return entries;
    };

    const isFolderAncestorOrSelf = (candidateAncestorId: string, targetFolderId: string | null): boolean => {
      if (!targetFolderId) return false;
      if (candidateAncestorId === targetFolderId) return true;
      return descendantFolderIds(allResourceFolders.value, candidateAncestorId).has(targetFolderId);
    };

    // Group Drag-and-Drop handlers (folders & albums)
    const recentFolderDropTargetId = ref<string | null>(null);
    const resolveGroupDragPayloadFromEvent = (event: DragEvent): GroupDragPayload | null => {
      const raw = groupDnd.activeDrag.value ?? groupDnd.readGroupDragFromEvent(event);
      if (!raw) return null;
      return {
        source: raw.source,
        items: raw.items.map((item) => ({ ...item })),
        keys: [...raw.keys],
        count: raw.count,
      };
    };
    const onRecentFolderDragOver = (event: DragEvent, folderId: string) => {
      const payload = resolveGroupDragPayloadFromEvent(event);
      if (!payload || payload.keys.includes(`folder:${folderId}`)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      recentFolderDropTargetId.value = folderId;
    };
    const onRecentFolderDragLeave = (event: DragEvent, folderId: string) => {
      const current = event.currentTarget as HTMLElement | null;
      const related = event.relatedTarget as Node | null;
      if (current && related && current.contains(related)) return;
      if (recentFolderDropTargetId.value === folderId) recentFolderDropTargetId.value = null;
    };
    const onRecentFolderDrop = (event: DragEvent, folderId: string) => {
      if (recentFolderDropTargetId.value === folderId) recentFolderDropTargetId.value = null;
      const payload = resolveGroupDragPayloadFromEvent(event);
      if (!payload) return;
      event.preventDefault();
      event.stopPropagation();
      if (!payload.keys.includes(`folder:${folderId}`)) {
        void onDropGroupToFolder(folderId, payload);
      }
      groupDnd.endGroupDrag();
    };

    const onDropGroupToFolder = async (folderId: string | null, payload: GroupDragPayload) => {
      if (!payload?.items?.length) return;
      const target = folderId !== null ? allResourceFolders.value.find((f) => f.id === folderId) : null;
      if (folderId !== null && !target) return;
      if (target && !isFolderWritable(target)) return;
      const isDriveOrYandexFileEntry = (entry: GroupDragPayload['items'][number]) => {
        const yEntry = extractYandexDragEntry(entry);
        if (yEntry) return yEntry.kind === 'file';
        return Boolean(
          entry.kind === 'drive-file'
          || entry.kind === 'file'
          || entry.kind === 'photo'
          || entry.kind === 'video'
          || entry.key.startsWith('drive-file:')
          || entry.key.startsWith('photo:'),
        );
      };
      if (target && target.role !== 'owner' && !payload.items.every(isDriveOrYandexFileEntry)) return;
      const targetName = folderId === null ? `${t('qSpace')}/${t('explorerHomeFolder')}` : target!.name;
      let moved = 0;
      let failed = 0;
      let skippedTemplateToRoot = 0;
      let lastError: unknown = null;
      const yandexImportPaths = new Set<string>();
      for (const entry of payload.items) {
        const yandexEntry = extractYandexDragEntry(entry);
        if (yandexEntry) {
          if (yandexEntry.path) yandexImportPaths.add(yandexEntry.path);
          continue;
        }
        try {
          if (
            entry.kind === 'drive-file'
            || entry.kind === 'file'
            || entry.kind === 'photo'
            || entry.kind === 'video'
            || entry.key.startsWith('drive-file:')
            || entry.key.startsWith('photo:')
          ) {
            const fileId = entry.id || entry.key.replace(/^(drive-file:|photo:)/, '');
            if (!fileId || entry.key.startsWith('y:')) continue;
            await driveApi.moveFile(fileId, folderId);
            moved += 1;
          } else if (entry.kind === 'folder' || entry.key.startsWith('folder:')) {
            const fId = entry.id || entry.key.replace(/^folder:/, '');
            if (!fId || isFolderAncestorOrSelf(fId, folderId)) continue;
            const currentFolder = allResourceFolders.value.find((f) => f.id === fId);
            if (currentFolder && (currentFolder.parentId ?? null) === folderId) continue;
            await resourceFolders.moveFolder(fId, folderId);
            moved += 1;
          } else if (entry.kind === 'canvas') {
            await canvas.update(entry.id, { folderId });
            moved += 1;
          } else if (entry.kind === 'html-document') {
            await htmlDocuments.update(entry.id, { folderId });
            moved += 1;
          } else if (entry.kind === 'text-document') {
            await textDocuments.update(entry.id, { folderId });
            moved += 1;
          } else if (entry.kind === 'interactive-template' || entry.kind === 'board' || entry.kind === 'sheet' || entry.kind === 'wishlist') {
            if (folderId !== null) {
              await resourceFolders.move(folderId, 'interactive-template', entry.id);
              moved += 1;
            } else {
              skippedTemplateToRoot += 1;
            }
          }
        } catch (err) {
          failed += 1;
          lastError = err;
        }
      }
      if (yandexImportPaths.size > 0) {
        try {
          const imported = await yandexDisk.importToQspace([...yandexImportPaths], folderId);
          const count = (imported?.importedFiles ?? 0) + (imported?.importedFolders ?? 0);
          moved += count > 0 ? count : yandexImportPaths.size;
        } catch (err) {
          failed += 1;
          lastError = err;
        }
      }
      if (moved > 0) {
        if (folderId) expandTree(folderId);
        if (failed > 0) {
          const reason = lastError instanceof Error && lastError.message ? lastError.message : t('spaceActionFailed');
          setFeedback('error', reason);
        } else {
          const tpl = yandexImportPaths.size > 0 && yandexImportPaths.size === payload.items.length
            ? t('yandexImportedToFolder')
            : t('bulkMovedTo');
          setFeedback('success', tpl.replace('{folder}', targetName).replace('{n}', String(moved)));
        }
        clearSelection();
        folderFilesRefreshKey.value += 1;
        sidebarDriveFiles.forget();
        refreshFolderFileCounts();
        void spaceView.value?.reload?.();
        void loadSpaces(true);
        gallerySidebarRef.value?.invalidateFolderFilesCache?.();
        refreshGalleryView({ clearSelection: true, invalidateFolders: true });
        await load({ showLoading: false });
      } else if (failed > 0) {
        const reason = lastError instanceof Error && lastError.message ? lastError.message : t('spaceActionFailed');
        setFeedback('error', reason);
      } else if (skippedTemplateToRoot > 0) {
        setFeedback(
          'error',
          locale.value === 'ru'
            ? 'Перемещение шаблонов в корень «Домашняя» не поддерживается — выберите папку'
            : 'Moving templates to Home root is not supported — drop onto a folder',
        );
      }
    };

    const onDropGroupToYandex = async (payload: { path: string; drag: GroupDragPayload }) => {
      const items = payload.drag?.items ?? [];
      if (!items.length) return;
      const targetPath = normalizeYandexAlbumPath(payload.path || '/');
      const yandexMoves: Array<{ path: string; isDir: boolean }> = [];
      const seenYandex = new Set<string>();
      for (const entry of items) {
        const yEntry = extractYandexDragEntry(entry);
        if (!yEntry || yEntry.path === '/') continue;
        if (yEntry.kind === 'folder' && (targetPath === yEntry.path || targetPath.startsWith(`${yEntry.path}/`))) {
          continue;
        }
        if (yandexParentPath(yEntry.path) === targetPath) continue;
        if (!seenYandex.has(yEntry.path)) {
          seenYandex.add(yEntry.path);
          yandexMoves.push({ path: yEntry.path, isDir: yEntry.kind === 'folder' });
        }
      }
      const qspaceExport = partitionQspaceExportItems(items);

      if (yandexMoves.length > 0) {
        let movedCount = 0;
        const movedSources: string[] = [];
        try {
          await runAction('yandex-move', async () => {
            for (const item of yandexMoves) {
              const name = item.path.slice(item.path.lastIndexOf('/') + 1);
              if (!name) continue;
              await settleYandexOutcome(await yandexDisk.move(item.path, joinYandexPath(targetPath, name)));
              movedCount += 1;
              movedSources.push(item.path);
            }
          }, t('bulkMovedTo')
            .replace('{folder}', targetPath === '/' ? t('yandexDisk') : (targetPath.split('/').filter(Boolean).pop() || t('yandexDisk')))
            .replace('{n}', String(yandexMoves.length)));
        } catch {
          // runAction already displayed error feedback.
        }
        if (movedCount > 0) {
          clearSelection();
          void invalidateYandexFolderCache([...movedSources, targetPath, '/']);
          onYandexDiskChanged();
        }
      }

      if (hasYandexExportPayload(qspaceExport)) {
        await exportToYandex(qspaceExport, targetPath);
      }
    };

    const onDropGroupToAlbum = async (targetSpaceId: string, payload: GroupDragPayload) => {
      if (!targetSpaceId || !payload.items.length) return;
      let added = 0;
      let failed = 0;
      let refusal: string | null = null;
      let refusalError: unknown = null;
      const folderIds = new Set<string>();
      const yandexFolderPaths = new Set<string>();
      const yandexFilePaths = new Set<string>();
      const fileIds = new Set<string>();
      const resourcesMap = new Map<string, { kind: string; id: string }>();
      const resourceKinds = new Set([
        'canvas',
        'text-document',
        'html-document',
        'interactive-template',
        'board',
        'sheet',
        'wishlist',
      ]);
      for (const entry of payload.items) {
        const yandexEntry = extractYandexDragEntry(entry);
        if (yandexEntry) {
          if (yandexEntry.kind === 'folder') yandexFolderPaths.add(yandexEntry.path);
          else yandexFilePaths.add(yandexEntry.path);
          continue;
        }
        if (entry.kind === 'folder' || entry.key.startsWith('folder:')) {
          const fId = entry.id || entry.key.replace(/^folder:/, '');
          if (fId) folderIds.add(fId);
        } else if (
          entry.kind === 'drive-file'
          || entry.kind === 'file'
          || entry.kind === 'photo'
          || entry.kind === 'video'
          || entry.key.startsWith('drive-file:')
          || entry.key.startsWith('photo:')
        ) {
          const fileId = entry.id || entry.key.replace(/^(drive-file:|photo:)/, '');
          if (fileId && !entry.key.startsWith('y:')) fileIds.add(fileId);
        } else if (resourceKinds.has(entry.kind)) {
          const refId = entry.id || entry.key.replace(/^[^:]+:/, '');
          if (refId) {
            const canonicalKind = entry.kind === 'board' || entry.kind === 'sheet' || entry.kind === 'wishlist'
              ? 'interactive-template'
              : entry.kind;
            resourcesMap.set(`${canonicalKind}:${refId}`, { kind: canonicalKind, id: refId });
          }
        }
      }
      const resources = [...resourcesMap.values()];
      if (!fileIds.size && !yandexFilePaths.size && !resources.length && !folderIds.size && !yandexFolderPaths.size) {
        setFeedback('error', t('albumOnlyFilesAndFolders'));
        return;
      }
      if (fileIds.size || yandexFilePaths.size || resources.length) {
        try {
          if (!yandexFilePaths.size && !resources.length) {
            await spacesApi.addItems(targetSpaceId, [...fileIds]);
          } else {
            await spacesApi.addItems(targetSpaceId, {
              ...(fileIds.size ? { fileIds: [...fileIds] } : {}),
              ...(yandexFilePaths.size ? { yandexPaths: [...yandexFilePaths] } : {}),
              ...(resources.length ? { resources } : {}),
            });
          }
          added += fileIds.size + yandexFilePaths.size + resources.length;
        } catch (err) {
          // Ignore individual failures, but not a folder rule's refusal
          failed += fileIds.size + yandexFilePaths.size + resources.length;
          refusal ??= hubRefusalMessage(err);
          if (!refusalError && hubRefusalMessage(err)) refusalError = err;
        }
      }
      for (const fId of folderIds) {
        try {
          await spacesApi.addQspaceFolder(targetSpaceId, fId);
          added += 1;
        } catch (err) {
          // Folder may already be attached or non-owned
          failed += 1;
          refusal ??= hubRefusalMessage(err);
          if (!refusalError && hubRefusalMessage(err)) refusalError = err;
        }
      }
      for (const yPath of yandexFolderPaths) {
        try {
          await spacesApi.addYandexFolder(targetSpaceId, yPath);
          added += 1;
        } catch {
          // Folder may already be attached
        }
      }
      if (refusal) setFeedback('error', added > 0 ? spaceAddPartialText(added, failed, refusal, t) : refusal);
      if (added > 0) {
        if (!refusal) setFeedback('success', t('explorerAddToAlbum'));
        await loadSpaces(true);
        void refreshAlbumMemberships();
        if (spaceId.value === targetSpaceId) {
          void spaceView.value?.reload?.();
        }
        refreshGalleryView({ clearSelection: false, invalidateFolders: false });
      }
      return { added, refusalError };
    };

    // Multi-select Right-Click Context Menu
    const propertiesFile = ref<{ id: string; name?: string; objectKind?: string } | null>(null);
    const resolveDriveFilePath = (fileId: string, fallbackName?: string): string | undefined => {
      const file = [...folderDriveFiles.value, ...homeRootDriveFiles.value].find((f) => f.id === fileId);
      const name = file?.name || fallbackName;
      if (!name) return undefined;
      const folderId = file?.folderId
        ?? file?.parentId
        ?? (activeSection.value.kind === 'folder' ? activeFolder.value?.id : null);
      if (!folderId || folderId === 'root') return name;
      const byId = new Map(allResourceFolders.value.map((f) => [f.id, f]));
      const segments: string[] = [];
      const seen = new Set<string>();
      let curId: string | null | undefined = folderId;
      while (curId && !seen.has(curId)) {
        seen.add(curId);
        const folder = byId.get(curId);
        if (!folder || !folder.name) break;
        segments.push(folder.name);
        curId = folder.parentId ?? null;
      }
      segments.reverse();
      return [...segments, name].join('/');
    };
    const qspaceCreateOptions = computed<ExplorerContextMenuCreateOption[]>(() =>
      getCreateOptionsForProvider('qspace', t),
    );
    const yandexCreateOptions = computed<ExplorerContextMenuCreateOption[]>(() =>
      getCreateOptionsForProvider('yandex', t),
    );

    const explorerCtxMenu = ref<{
      open: boolean;
      x: number;
      y: number;
      items: ExplorerContextMenuItem[];
      emptyArea: boolean;
      canCreate: boolean;
      createOptions: ExplorerContextMenuCreateOption[];
      canShare: boolean;
      canFavorite: boolean;
      canMove: boolean;
      canDelete: boolean;
      canRename: boolean;
      canDownload: boolean;
      canProperties: boolean;
      deleteLabel: string;
      isFavorite: boolean;
      /** The menu of the Space on screen: nothing to open, and its link to copy. */
      ofOpenSpace?: boolean;
      /** The «⋯» of a phone's top bar: falls from the button; share and link are buttons beside it. */
      topMore?: boolean;
    }>({
      open: false,
      x: 0,
      y: 0,
      items: [],
      emptyArea: false,
      canCreate: false,
      createOptions: [],
      canShare: true,
      canFavorite: true,
      canMove: false,
      canDelete: false,
      canRename: false,
      canDownload: true,
      canProperties: false,
      deleteLabel: '',
      isFavorite: false,
    });

    const isYandexFolderContextItem = (item: ExplorerContextMenuItem): boolean => (
      item.kind === 'yandex-dir'
      || item.kind === 'yandex-folder'
      || item.kind === 'yandex-root'
      || item.key.startsWith('yandex-folder:')
      || item.key === 'clouds:yandex'
    );

    const isYandexFileContextItem = (item: ExplorerContextMenuItem): boolean => (
      item.kind === 'yandex-file'
      || item.key.startsWith('yandex-file:')
      || (item.key.startsWith('yandex:') && !isYandexFolderContextItem(item))
    );

    const isAnyYandexContextItem = (item: ExplorerContextMenuItem): boolean => (
      isYandexFolderContextItem(item) || isYandexFileContextItem(item)
    );

    const yandexPathOfContextItem = (item: ExplorerContextMenuItem): string => {
      if (item.key === 'clouds:yandex') return '/';
      const raw = item.id || item.key.replace(/^(yandex-folder:|yandex-file:|yandex:)/, '');
      return normalizeYandexAlbumPath(raw || '/');
    };

    const favoriteKeyOfContextItem = (item: ExplorerContextMenuItem): string => (
      isAnyYandexContextItem(item) ? `yandex:${yandexPathOfContextItem(item)}` : item.key
    );

    const isHomeRootContextItem = (item: ExplorerContextMenuItem): boolean => (
      item.key === 'qspace:home' || item.kind === 'home'
    );

    const isAlbumEligibleContextItem = (item: ExplorerContextMenuItem): boolean => {
      if (!item || item.key.startsWith('y:')) return false;
      if (
        item.kind === 'space'
        || item.kind === 'album'
        || item.key.startsWith('space:')
        || item.key.startsWith('album:')
        || item.kind === 'root'
        || item.kind === 'section'
        || item.kind === 'telegram'
        || item.kind === 'more'
        || isHomeRootContextItem(item)
      ) {
        return false;
      }
      if (isAnyYandexContextItem(item)) {
        return Boolean(yandexPathOfContextItem(item));
      }
      if (item.kind === 'folder' || item.key.startsWith('folder:')) {
        return Boolean(item.id || item.key.replace(/^folder:/, ''));
      }
      if (
        item.kind === 'drive-file'
        || item.kind === 'file'
        || item.kind === 'photo'
        || item.kind === 'video'
        || item.key.startsWith('drive-file:')
        || item.key.startsWith('photo:')
      ) {
        return Boolean(item.id || item.key.replace(/^(drive-file:|photo:)/, ''));
      }
      if (
        item.kind === 'canvas'
        || item.kind === 'text-document'
        || item.kind === 'html-document'
        || item.kind === 'interactive-template'
        || item.kind === 'board'
        || item.kind === 'sheet'
        || item.kind === 'wishlist'
      ) {
        return Boolean(item.id || item.key.replace(/^[^:]+:/, ''));
      }
      return false;
    };

    const contextMenuCanAlbum = computed(() =>
      !explorerCtxMenu.value.emptyArea
      && explorerCtxMenu.value.items.some(isAlbumEligibleContextItem),
    );

    const ctxCanImportToQspace = computed(() => (
      !explorerCtxMenu.value.emptyArea
      && explorerCtxMenu.value.items.length > 0
      && explorerCtxMenu.value.items.every((item) => isAnyYandexContextItem(item))
    ));

    const ctxCanExportToYandex = computed(() => {
      if (!yandexConnected.value) return false;
      if (explorerCtxMenu.value.emptyArea || activeSection.value.kind === 'trash') return false;
      const items = explorerCtxMenu.value.items;
      if (!items.length) return false;
      if (items.some((item) => (
        isAnyYandexContextItem(item)
        || isSpaceContextItem(item)
        || isHomeRootContextItem(item)
        || isReadOnlyContextItem(item)
        || item.key.startsWith('y:')
      ))) {
        return false;
      }
      return hasYandexExportPayload(partitionQspaceExportItems(items));
    });

    const contextMenuAlbums = computed(() => {
      const single = explorerCtxMenu.value.items.length === 1 ? explorerCtxMenu.value.items[0] : null;
      const activeIds = new Set<string>(single?.albumIds ?? single?.albums ?? []);
      return allSpaces.value
        .filter((s) => !s.unlisted && (!s.role || s.role === 'owner' || s.role === 'editor'))
        .map((s) => ({
          id: s.id,
          name: s.name,
          active: activeIds.size > 0 ? activeIds.has(s.id) : false,
        }));
    });

    const isSpaceContextItem = (item: ExplorerContextMenuItem): boolean => (
      item.kind === 'space'
      || item.kind === 'album'
      || item.key.startsWith('space:')
      || item.key.startsWith('album:')
    );

    const findSpaceForContextItem = (item: ExplorerContextMenuItem) => {
      const id = item.id || item.key.replace(/^(space:|album:)/, '');
      if (!id) return null;
      const listed = allSpaces.value.find((s) => s.id === id);
      if (listed) return listed;
      if (activeSpace.value && activeSpace.value.id === id) return activeSpace.value;
      return null;
    };

    const isReadOnlyRole = (role?: string | null): boolean => (
      role === 'read' || role === 'viewer'
    );

    const findFolderForContextItem = (item: ExplorerContextMenuItem) => {
      if (item.kind !== 'folder' && !item.key.startsWith('folder:')) return null;
      const folderId = item.id || item.key.replace(/^folder:/, '');
      if (!folderId) return null;
      return allFolderSummaries.value.find((f) => f.id === folderId)
        || allResourceFolders.value.find((f) => f.id === folderId)
        || null;
    };

    const isWritableQspaceFolderContextItem = (item: ExplorerContextMenuItem): boolean => {
      if (isHomeRootContextItem(item)) return true;
      if (item.kind !== 'folder' && !item.key.startsWith('folder:')) return false;
      const folder = findFolderForContextItem(item);
      if (!folder) return true;
      return !isReadOnlyRole(folder.role);
    };

    const isReadOnlyContextItem = (item: ExplorerContextMenuItem): boolean => {
      if (isSpaceContextItem(item) || isHomeRootContextItem(item) || isAnyYandexContextItem(item)) {
        return false;
      }
      if (item.kind === 'folder' || item.key.startsWith('folder:')) {
        const folder = findFolderForContextItem(item);
        return Boolean(folder && isReadOnlyRole(folder.role));
      }
      if (
        item.kind === 'drive-file'
        || item.kind === 'file'
        || item.kind === 'photo'
        || item.kind === 'video'
        || item.key.startsWith('drive-file:')
        || item.key.startsWith('photo:')
      ) {
        const fileId = item.id || item.key.replace(/^(drive-file:|photo:)/, '');
        const file = driveFilesByKey.value.get(`drive-file:${fileId}`)
          || folderDriveFiles.value.find((f) => f.id === fileId)
          || homeRootDriveFiles.value.find((f) => f.id === fileId);
        if (file) {
          const myId = currentUser.value?.id;
          if (file.ownerId && myId && file.ownerId === myId) return false;
          if (!file.ownerId && file.folderId === 'root') return false;
          if (file.folderId) {
            const folder = allResourceFolders.value.find((f) => f.id === file.folderId)
              || allFolderSummaries.value.find((f) => f.id === file.folderId);
            if (folder) return isReadOnlyRole(folder.role);
          }
          if (file.ownerId && myId && file.ownerId !== myId && file.folderId === 'root') {
            return true;
          }
        }
        return activeSection.value.kind === 'folder' && isReadOnlyRole(activeFolder.value?.role);
      }
      const templateRecord = (
        item.kind === 'interactive-template'
        || item.kind === 'board'
        || item.kind === 'sheet'
        || item.kind === 'wishlist'
      )
        ? interactiveTemplateItems.value.find((tpl) => tpl.id === item.id)
        : undefined;
      const resourceRecord = templateRecord
        || (dashboardItemsByKey.value as ReadonlyMap<string, FolderItem>).get(item.key)
        || (item.id && item.kind
          ? (dashboardItemsByKey.value as ReadonlyMap<string, FolderItem>).get(`${toFolderResourceType(item.kind)}:${item.id}`)
          : undefined);
      if (resourceRecord) {
        const recordRole = (resourceRecord as { role?: string | null }).role;
        if (recordRole) return isReadOnlyRole(recordRole);
        const myId = currentUser.value?.id;
        if (resourceRecord.ownerId && myId && resourceRecord.ownerId === myId) return false;
        const folderId = (resourceRecord as { folderId?: string | null }).folderId;
        if (folderId) {
          const folder = allResourceFolders.value.find((f) => f.id === folderId)
            || allFolderSummaries.value.find((f) => f.id === folderId);
          if (folder) return isReadOnlyRole(folder.role);
        }
      }
      return activeSection.value.kind === 'folder' && isReadOnlyRole(activeFolder.value?.role);
    };

    // Unified bottom horizontal multiselect dock (ПКМ keeps dock in place and triggers spring pulse)
    const multiselectBar = ref<{ anchored: boolean; x: number | null; y: number | null }>({
      anchored: false,
      x: null,
      y: null,
    });
    const multiselectPulseToken = ref(0);
    const pulseMultiselectBar = () => {
      multiselectPulseToken.value += 1;
    };
    const onShowMultiselectBar = (payload: { x: number; y: number; keys?: string[] }) => {
      explorerCtxMenu.value.open = false;
      if (payload.keys && payload.keys.length > 1) {
        selectedKeys.value = [...payload.keys];
      }
      pulseMultiselectBar();
    };
    const onCloseMultiselectBar = () => {
      multiselectBar.value = { anchored: false, x: null, y: null };
    };

    const openContextMenuForItems = (x: number, y: number, items: ExplorerContextMenuItem[]) => {
      if (!items.length) return;
      // #1: when > 1 object is selected, NEVER open vertical ПКМ — pulse the docked horizontal bar instead
      if (items.length > 1) {
        explorerCtxMenu.value.open = false;
        pulseMultiselectBar();
        return;
      }
      const first = items[0]!;
      const renamableKinds = new Set([
        'folder',
        'space',
        'album',
        'canvas',
        'text-document',
        'html-document',
        'drive-file',
        'file',
        'interactive-template',
        'board',
        'sheet',
        'wishlist',
      ]);
      const singleIsHomeRoot = items.length === 1 && isHomeRootContextItem(first);
      if (singleIsHomeRoot) {
        explorerCtxMenu.value = {
          open: true,
          x,
          y,
          items,
          emptyArea: false,
          canCreate: true,
          createOptions: qspaceCreateOptions.value,
          canShare: false,
          canFavorite: false,
          canMove: false,
          canDelete: false,
          canRename: false,
          canDownload: false,
          canProperties: false,
          deleteLabel: '',
          isFavorite: false,
        };
        return;
      }

      const singleIsSpace = items.length === 1 && isSpaceContextItem(first);
      const singleSpace = singleIsSpace ? findSpaceForContextItem(first) : null;
      const allSpacesOnly = items.every(isSpaceContextItem);
      const allYandexOnly = items.every(isAnyYandexContextItem);

      if (allYandexOnly) {
        const hasYandexRoot = items.some((i) => yandexPathOfContextItem(i) === '/');
        const singleIsYandexFolder = items.length === 1 && isYandexFolderContextItem(first);
        explorerCtxMenu.value = {
          open: true,
          x,
          y,
          items,
          emptyArea: false,
          canCreate: singleIsYandexFolder,
          createOptions: singleIsYandexFolder ? yandexCreateOptions.value : [],
          canShare: !hasYandexRoot,
          canFavorite: !hasYandexRoot,
          canMove: !hasYandexRoot,
          canDelete: !hasYandexRoot,
          canRename: items.length === 1 && !hasYandexRoot,
          canDownload: true,
          canProperties: !hasYandexRoot && items.length === 1,
          deleteLabel: '',
          isFavorite: !hasYandexRoot && items.every((i) => layoutPrefs.isFavorite(favoriteKeyOfContextItem(i))),
        };
        return;
      }

      const singleIsWritableQspaceFolder = items.length === 1 && isWritableQspaceFolderContextItem(first);
      const singleIsReadOnly = items.length === 1 && isReadOnlyContextItem(first);
      const canRename = singleIsSpace
        ? singleSpace?.role === 'owner'
        : items.length === 1 && !singleIsReadOnly && renamableKinds.has(first.kind || '');
      const deleteLabel = singleIsSpace && singleSpace && singleSpace.role !== 'owner'
        ? t('spaceLeave')
        : '';
      let canDelete = !singleIsReadOnly;
      if (items.length > 1 && items.every((item) => item.kind === 'folder')) {
        canDelete = deletableFoldersOf(items.map((item) => item.key)).length > 0;
      } else if (items.length === 1 && (
        first.kind === 'interactive-template'
        || first.kind === 'board'
        || first.kind === 'sheet'
        || first.kind === 'wishlist'
      )) {
        const tpl = interactiveTemplateItems.value.find((item) => item.id === first.id);
        if (tpl) canDelete = tpl.role === 'owner';
      }
      explorerCtxMenu.value = {
        open: true,
        x,
        y,
        items,
        emptyArea: false,
        canCreate: singleIsWritableQspaceFolder,
        createOptions: singleIsWritableQspaceFolder ? qspaceCreateOptions.value : [],
        canShare: !(allSpacesOnly && items.length >= 2),
        canFavorite: true,
        canMove: items.some((i) => !isSpaceContextItem(i) && !isReadOnlyContextItem(i)),
        canDelete,
        canRename,
        canDownload: !allSpacesOnly,
        canProperties: items.length === 1 && Boolean(first.id),
        deleteLabel,
        isFavorite: items.every((i) => layoutPrefs.isFavorite(favoriteKeyOfContextItem(i))),
      };
    };

    const allTableRowsByKey = computed(() => {
      const map = new Map<string, ExplorerTableRow>();
      for (const list of [
        activeFolderTableRows.value,
        homeRootTableRows.value,
        recentTableRows.value,
        sharedTableRows.value,
        interactiveTableRows.value,
        publicTableRows.value,
      ]) {
        for (const row of list) map.set(row.key, row);
      }
      return map;
    });

    const resolveContextMenuItem = (key: string, fallback?: ExplorerContextMenuItem): ExplorerContextMenuItem | null => {
      const row = allTableRowsByKey.value.get(key);
      if (row) {
        return { key: row.key, id: row.id, kind: row.kind, name: row.name };
      }
      if (key.startsWith('folder:')) {
        const id = key.slice('folder:'.length);
        const f = allFolderSummaries.value.find((item) => item.id === id);
        if (f) return { key, id: f.id, kind: 'folder', name: f.name };
      }
      if (key.startsWith('space:') || key.startsWith('album:')) {
        const id = key.replace(/^(space:|album:)/, '');
        const s = allSpaces.value.find((item) => item.id === id);
        if (s) return { key, id: s.id, kind: 'space', name: s.name };
      }
      const res = (dashboardItemsByKey.value as ReadonlyMap<string, FolderItem>).get(key);
      if (res) {
        return { key, id: res.id, kind: res.type, name: res.title || t('untitled') };
      }
      const driveFile = driveFilesByKey.value.get(key)
        || folderDriveFiles.value.find((f) => `drive-file:${f.id}` === key)
        || homeRootDriveFiles.value.find((f) => `drive-file:${f.id}` === key);
      if (driveFile) {
        return { key, id: driveFile.id, kind: 'drive-file', name: driveFile.name };
      }
      if (key.startsWith('yandex:') || key.startsWith('yandex-file:') || key.startsWith('yandex-folder:')) {
        const yFile = yandexFilesByKey.value.get(key)
          || yandexFiles.value.find((f) => `yandex:${f.path}` === key || `yandex-file:${f.path}` === key);
        if (yFile) {
          return {
            key: yFile.type === 'dir' ? `yandex-folder:${yFile.path}` : `yandex:${yFile.path}`,
            id: yFile.path,
            kind: yFile.type === 'dir' ? 'yandex-folder' : 'yandex-file',
            name: yFile.name,
          };
        }
        const rawPath = key.replace(/^(yandex-folder:|yandex-file:|yandex:)/, '');
        if (rawPath) {
          const yPath = normalizeYandexAlbumPath(rawPath);
          const yName = yPath === '/' ? t('yandexDisk') : (yPath.split('/').filter(Boolean).pop() || t('yandexDisk'));
          const isDir = key.startsWith('yandex-folder:');
          return {
            key: isDir ? `yandex-folder:${yPath}` : `yandex:${yPath}`,
            id: yPath,
            kind: isDir ? 'yandex-folder' : 'yandex-file',
            name: yName,
          };
        }
      }
      const spaceItem = spaceItemsByKey.value.get(key);
      if (spaceItem) {
        return { key, id: spaceItem.id || spaceItem.key, kind: spaceItem.kind, name: spaceItem.name };
      }
      if (fallback && fallback.key === key) return fallback;
      return null;
    };

    const openContextMenuForKeys = (x: number, y: number, clickedItem: ExplorerContextMenuItem) => {
      if (!selectedKeys.value.includes(clickedItem.key)) {
        selectedKeys.value = [clickedItem.key];
        selectionAnchor = clickedItem.key;
      }
      const keys = selectedKeys.value.length ? selectedKeys.value : [clickedItem.key];
      const items = keys
        .map((k) => resolveContextMenuItem(k, clickedItem))
        .filter((item): item is ExplorerContextMenuItem => Boolean(item));
      openContextMenuForItems(x, y, items.length ? items : [clickedItem]);
    };

    const resolveEventAnchor = (event: MouseEvent): { x: number; y: number } => {
      if (event.clientX !== 0 || event.clientY !== 0) {
        return { x: event.clientX, y: event.clientY };
      }
      const el = (event.currentTarget ?? event.target) as HTMLElement | null;
      const rect = el?.getBoundingClientRect?.();
      if (rect && (rect.width > 0 || rect.height > 0)) {
        return { x: Math.round(rect.right), y: Math.round(rect.bottom + 4) };
      }
      return { x: event.clientX, y: event.clientY };
    };

    const onTableRowContextMenu = (event: MouseEvent, row: ExplorerTableRow) => {
      const { x, y } = resolveEventAnchor(event);
      openContextMenuForKeys(x, y, {
        key: row.key,
        id: row.id,
        kind: row.kind,
        name: row.name,
      });
    };

    const onGridItemContextMenu = (event: MouseEvent, item: { type: string; id: string; title?: string | null; name?: string | null }) => {
      const key = selectionKey(item);
      const { x, y } = resolveEventAnchor(event);
      openContextMenuForKeys(x, y, {
        key,
        id: item.id,
        kind: item.type,
        name: item.title || item.name || t('untitled'),
      });
    };

    const onGridDriveFileContextMenu = (event: MouseEvent, file: DriveItem) => {
      const { x, y } = resolveEventAnchor(event);
      openContextMenuForKeys(x, y, {
        key: `drive-file:${file.id}`,
        id: file.id,
        kind: 'drive-file',
        name: file.name || t('untitled'),
      });
    };

    const onGridFolderContextMenu = (event: MouseEvent, folder: { id: string; name: string }) => {
      const { x, y } = resolveEventAnchor(event);
      openContextMenuForKeys(x, y, {
        key: `folder:${folder.id}`,
        id: folder.id,
        kind: 'folder',
        name: folder.name,
      });
    };

    const onSpaceTileContextMenu = (event: MouseEvent, space: { id: string; name: string }) => {
      const { x, y } = resolveEventAnchor(event);
      openContextMenuForKeys(x, y, {
        key: `space:${space.id}`,
        id: space.id,
        kind: 'space',
        name: space.name,
      });
    };

    const spaceInfoBar = ref<InstanceType<typeof SpaceInfoBar> | null>(null);
    let spaceActionsTrigger: HTMLElement | null = null;
    const closeExplorerCtxMenu = () => {
      explorerCtxMenu.value.open = false;
      const trigger = spaceActionsTrigger;
      spaceActionsTrigger = null;
      // Back to the button, unless the chosen action has taken the focus.
      if (trigger) void nextTick(() => { const at = document.activeElement; if (!at || at === document.body || at.closest('[data-explorer-context-menu]')) trigger.focus({ preventScroll: true }); });
    };
    /** A phone's open Space: how it is shown is in the top «⋯». */
    const phoneViewInMenu = computed(() => isMobileHeadroom.value && activeSection.value.kind === 'space');
    const spacesMineOnly = useSpacesMineOnly();
    const spaceTopActions = ref<HTMLElement | null>(null);
    const setSpaceTopActions = (el: unknown) => { spaceTopActions.value = el as HTMLElement | null; };
    /** A phone's bar: the Yandex account is a bubble in its middle. */
    const yandexTopCenter = ref<HTMLElement | null>(null);
    const setYandexTopCenter = (el: unknown) => { yandexTopCenter.value = el as HTMLElement | null; };
    const openTopMore = (event: MouseEvent) => {
      const trigger = event.currentTarget as HTMLElement;
      const rect = trigger.getBoundingClientRect();
      const x = Math.round(rect.right);
      const y = Math.round(rect.bottom + 6);
      const id = spaceId.value;
      spaceActionsTrigger = trigger;
      if (id) {
        const name = activeSpace.value?.name ?? allSpaces.value.find((space) => space.id === id)?.name ?? '';
        openContextMenuForItems(x, y, [{ key: `space:${id}`, id, kind: 'space', name }]);
        explorerCtxMenu.value.ofOpenSpace = true;
        explorerCtxMenu.value.canShare = false;
      } else {
        explorerCtxMenu.value = { ...explorerCtxMenu.value, open: true, x, y, items: [], emptyArea: false, canCreate: false, createOptions: [], ofOpenSpace: false };
      }
      explorerCtxMenu.value.topMore = true;
    };
    const topViewGroups = computed(() => [
      {
        id: 'layout',
        label: t('feedLayoutLabel'),
        value: spacesLayout.value,
        options: [
          { value: 'feed', label: t('feedLayoutFeed'), action: t('ctxShowFeed'), icon: markRaw(Rows3) },
          { value: 'tree', label: t('feedLayoutTree'), action: t('ctxShowFolders'), icon: markRaw(FolderTree) },
        ],
      },
      {
        id: 'view',
        label: t('explorerViewLabel'),
        value: explorerViewMode.value === 'table' ? 'table' : 'grid',
        options: [
          { value: 'grid', label: t('explorerGridView'), action: t('ctxShowGrid'), icon: markRaw(LayoutGrid) },
          { value: 'table', label: t('explorerTableView'), action: t('ctxShowTable'), icon: markRaw(List) },
        ],
      },
    ]);
    const onPickTopView = (group: string, value: string) => {
      if (group === 'layout') setSpacesLayout(value as 'feed' | 'tree');
      else setExplorerViewMode(value as 'grid' | 'table');
    };

    const onFavoriteTileContextMenu = (event: MouseEvent, fav: HomeFavoriteTile) => {
      openContextMenuForKeys(event.clientX, event.clientY, {
        key: fav.key,
        id: fav.id,
        kind: fav.kind,
        name: fav.name,
      });
    };

    const onEmptyAreaContextMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-select-key], .subfolder-card, .canvas-card, .exp-row, button, a, input, textarea, [data-explorer-context-menu]')) return;
      const isYandexEmpty = activeSection.value.kind === 'yandex';
      const canCreateHere = isYandexEmpty
        || activeSection.value.kind === 'home'
        || (activeSection.value.kind === 'folder' && !isReadOnlyRole(activeFolder.value?.role));
      explorerCtxMenu.value = {
        open: true,
        x: event.clientX,
        y: event.clientY,
        items: [],
        emptyArea: true,
        canCreate: canCreateHere,
        createOptions: canCreateHere
          ? (isYandexEmpty ? yandexCreateOptions.value : qspaceCreateOptions.value)
          : [],
        canShare: false,
        canFavorite: false,
        canMove: false,
        canDelete: false,
        canRename: false,
        canDownload: false,
        canProperties: false,
        deleteLabel: '',
        isFavorite: false,
      };
    };

    const onDashboardMainContextMenu = (event: MouseEvent) => {
      if (!isLoggedIn) return;
      if (
        activeSection.value.kind !== 'home'
        && activeSection.value.kind !== 'folder'
        && activeSection.value.kind !== 'yandex'
      ) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-select-key], .subfolder-card, .canvas-card, .exp-row, button, a, input, textarea, [data-explorer-context-menu]')) return;
      event.preventDefault();
      onEmptyAreaContextMenu(event);
    };

    const onCtxMenuEmptyCreateFolder = () => {
      if (activeSection.value.kind === 'yandex') {
        void onCtxMenuCreateItem('folder', [{
          key: `yandex-folder:${activeSection.value.path}`,
          id: activeSection.value.path,
          kind: 'yandex-folder',
        }]);
        return;
      }
      if (activeSection.value.kind === 'folder' && activeFolder.value) {
        openSubfolderModal(activeFolder.value);
      } else {
        openCreateGroupModal();
      }
    };

    const onCtxMenuEmptyAdd = () => {
      if (activeSection.value.kind === 'yandex') {
        openYandexAddDialog(activeSection.value.path);
        return;
      }
      openAddDialog({
        provider: 'qspace',
        folderId: activeSection.value.kind === 'folder' ? activeFolder.value?.id : undefined,
      });
    };

    const onCtxMenuEmptyRefresh = () => {
      if (activeSection.value.kind === 'yandex') {
        void yandexView.value?.reload?.();
        return;
      }
      void load({ showLoading: false });
      folderFilesRefreshKey.value += 1;
      refreshFolderFileCounts();
    };

    const onTreeContextMenu = (payload: TreeContextMenuPayload) => {
      const keys = payload.selectedKeys.length ? payload.selectedKeys : [payload.nodeKey];
      const items: ExplorerContextMenuItem[] = keys.map((key) => {
        if (key === 'qspace:home') {
          return {
            key: 'qspace:home',
            id: '',
            kind: 'home',
            name: t('explorerHomeFolder'),
          };
        }
        const treeFileMatch = key.match(/^file:[^/]+\/([^:]+):(.+)$/);
        if (treeFileMatch) {
          const fileType = treeFileMatch[1]!;
          const fileId = treeFileMatch[2]!;
          const canonicalKey = `${fileType}:${fileId}`;
          const resolved = resolveContextMenuItem(canonicalKey);
          return resolved || {
            key: canonicalKey,
            id: fileId,
            kind: fileType,
            name: (dashboardItemsByKey.value as ReadonlyMap<string, FolderItem>).get(canonicalKey)?.title || fileId,
          };
        }
        if (key.startsWith('yandex-file:') || (key === payload.nodeKey && payload.kind === 'yandex-file')) {
          const rawPath = key.startsWith('yandex-file:')
            ? key.slice('yandex-file:'.length)
            : payload.targetId;
          const yPath = normalizeYandexAlbumPath(rawPath || '/');
          const yName = yPath.split('/').filter(Boolean).pop() || yPath;
          return {
            key: `yandex:${yPath}`,
            id: yPath,
            kind: 'yandex-file',
            name: yName,
          };
        }
        if (
          key === 'clouds:yandex'
          || key.startsWith('yandex:/')
          || key.startsWith('yandex-folder:')
          || payload.kind === 'yandex-root'
          || payload.kind === 'yandex-dir'
        ) {
          const rawPath = key === 'clouds:yandex'
            ? '/'
            : key.startsWith('yandex-folder:')
              ? key.slice('yandex-folder:'.length)
              : key.startsWith('yandex:')
                ? key.slice('yandex:'.length)
                : payload.targetId;
          const yPath = normalizeYandexAlbumPath(rawPath || '/');
          const yName = yPath === '/'
            ? t('yandexDisk')
            : (yPath.split('/').filter(Boolean).pop() || t('yandexDisk'));
          return {
            key: `yandex-folder:${yPath}`,
            id: yPath,
            kind: 'yandex-dir',
            name: yName,
          };
        }
        const isSpace = key.startsWith('album:') || payload.kind === 'album';
        const isFolder = key.startsWith('folder:') || payload.kind === 'folder';
        const id = key === payload.nodeKey
          ? payload.targetId
          : key.replace(/^(folder:|album:|file:)/, '');
        return {
          key,
          id,
          kind: isSpace ? 'space' : isFolder ? 'folder' : payload.kind,
          name: allFolderSummaries.value.find((f) => f.id === id)?.name
            || allSpaces.value.find((s) => s.id === id)?.name
            || id,
        };
      });
      openContextMenuForItems(payload.event.clientX, payload.event.clientY, items);
    };

    const onCtxMenuOpen = (item: ExplorerContextMenuItem) => {
      if (isHomeRootContextItem(item)) {
        selectDashboardSection({ kind: 'home' });
        return;
      }
      if (isYandexFolderContextItem(item)) {
        const yPath = yandexPathOfContextItem(item);
        if (activeSection.value.kind === 'gallery') {
          onGallerySelectYandex(yPath);
        } else {
          openYandexPath(yPath);
        }
      } else if (isYandexFileContextItem(item)) {
        const yPath = yandexPathOfContextItem(item);
        const found = yandexFiles.value.find((f) => normalizeYandexAlbumPath(f.path) === yPath);
        if (found) {
          openYandexSidebarFile(found);
        } else {
          void yandexDisk.downloadLink(yPath)
            .then(({ href }) => downloadYandexLink(href, item.name || yPath.split('/').pop()))
            .catch((err) => setFeedback('error', err instanceof Error && err.message ? err.message : t('driveDownloadLinkFailed')));
        }
      } else if (item.kind === 'folder' && item.id) {
        selectFolder(item.id);
      } else if ((item.kind === 'space' || item.kind === 'album') && item.id) {
        selectDashboardSection({ kind: 'space', spaceId: item.id });
      } else if ((item.kind === 'drive-file' || item.kind === 'file') && item.id) {
        let matchedPool: DriveItem[] | null = null;
        let file = activeDriveFiles.value.find((f) => f.id === item.id)
          || folderDriveFiles.value.find((f) => f.id === item.id)
          || homeRootDriveFiles.value.find((f) => f.id === item.id);
        if (!file) {
          for (const list of Object.values(sidebarDriveFiles.files)) {
            const found = list.find((f) => f.id === item.id);
            if (found) {
              file = found;
              matchedPool = list;
              break;
            }
          }
        }
        if (file) {
          if (isDriveMedia(file)) {
            if (matchedPool) {
              const siblings = matchedPool.filter(isDriveMedia);
              const idx = siblings.findIndex((f) => f.id === file!.id);
              openDriveMediaList(siblings.length ? siblings : [file], idx >= 0 ? idx : 0);
            } else {
              openDriveImage(file);
            }
          } else if (isMarkdownFile(file)) {
            openDriveMarkdown(file);
          } else {
            void openFileByDownload(file.id, file.name);
          }
        } else if (isPictureFile({ name: item.name || '' }) || isVideoFile({ name: item.name || '' })) {
          const itemName = item.name || t('untitled');
          showDriveMedia([driveViewerItem({ id: item.id, name: itemName, kind: isVideoFile({ name: item.name || '' }) ? 'video' : 'photo' })]);
        } else if (isMarkdownFile({ name: item.name || '' })) {
          openDriveMarkdown({ id: item.id, name: item.name || t('untitled') });
        } else {
          void openFileByDownload(item.id, item.name);
        }
      } else if (item.id && item.kind) {
        openSpaceResource(item.kind, item.id);
      }
    };

    const onCtxMenuCreateItem = async (kind: string, items: readonly ExplorerContextMenuItem[]) => {
      const target = items[0] ?? null;
      const isYandexCreate = (target && isYandexFolderContextItem(target))
        || (!target && activeSection.value.kind === 'yandex');
      if (isYandexCreate) {
        const targetYandexPath = target
          ? yandexPathOfContextItem(target)
          : (activeSection.value.kind === 'yandex' ? activeSection.value.path : '/');
        if (kind === 'folder') {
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
            await explorerActions.createFolder({ provider: 'yandex', path: targetYandexPath }, name);
            void invalidateYandexFolderCache([targetYandexPath]);
            yandexRefreshKey.value += 1;
            void gallerySidebarRef.value?.refreshYandex?.(targetYandexPath);
            void yandexView.value?.reload?.();
            refreshGalleryView({ clearSelection: false, invalidateFolders: false });
            setFeedback('success', t('folderCreatedNamed').replace('{name}', name));
          } catch (err) {
            setFeedback('error', err instanceof Error && err.message ? err.message : t('yandexLoadFailed'));
          }
          return;
        }
        if (kind === 'markdown') {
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
            await explorerActions.createMarkdown({ provider: 'yandex', path: targetYandexPath }, rawName);
            void invalidateYandexFolderCache([targetYandexPath]);
            yandexRefreshKey.value += 1;
            void gallerySidebarRef.value?.refreshYandex?.(targetYandexPath);
            void yandexView.value?.reload?.();
            refreshGalleryView({ clearSelection: false, invalidateFolders: false });
            setFeedback('success', t('documentCreated'));
          } catch (err) {
            setFeedback('error', err instanceof Error && err.message ? err.message : t('yandexLoadFailed'));
          }
          return;
        }
        if (kind === 'upload') {
          yandexCtxUploadTarget.value = targetYandexPath;
          yandexCtxFileInput.value?.click();
          return;
        }
        return;
      }

      const targetFolderId: string | null = target && !isHomeRootContextItem(target) && (target.kind === 'folder' || target.key.startsWith('folder:'))
        ? (target.id || target.key.replace(/^folder:/, '') || null)
        : (activeSection.value.kind === 'folder' && !target ? (activeFolder.value?.id ?? null) : null);

      if (kind === 'folder') {
        const name = (await promptDialog({
          title: t('addFolderTitle'),
          placeholder: t('folderName'),
          confirmLabel: t('create'),
          cancelLabel: t('cancel'),
        }))?.trim();
        if (!name) return;
        const created = await runAction(
          'create-folder',
          () => resourceFolders.create(name, targetFolderId),
          t('folderCreatedNamed').replace('{name}', name),
        );
        if (created) {
          if (targetFolderId) expandTree(targetFolderId);
          await load({ showLoading: false });
          galleryViewRef.value?.refresh?.({ clearSelection: false, invalidateFolders: true });
          gallerySidebarRef.value?.invalidateFolderFilesCache?.();
        }
        return;
      }
      if (kind === 'markdown') {
        await createTextDocument(targetFolderId || undefined);
        return;
      }
      if (kind === 'canvas') {
        await createCanvas(targetFolderId || undefined);
        return;
      }
      if (kind === 'html') {
        await createHtmlDocument(targetFolderId || undefined);
        return;
      }
      if (kind === 'board') {
        templateFolderId.value = targetFolderId;
        await createInteractiveTemplate('trello-board');
        return;
      }
      if (kind === 'sheet') {
        templateFolderId.value = targetFolderId;
        await createInteractiveTemplate('dnd-character');
        return;
      }
      if (kind === 'wishlist') {
        templateFolderId.value = targetFolderId;
        await createInteractiveTemplate('wishlist');
      }
    };

    const onCtxMenuOpenNewTab = (item: ExplorerContextMenuItem) => {
      const openHref = (href: string) => {
        if (typeof window !== 'undefined' && typeof window.open === 'function') {
          window.open(href, '_blank', 'noopener');
        }
      };

      const resolveHref = (loc: Parameters<typeof router.resolve>[0]): string => {
        if (typeof router?.resolve === 'function') {
          const resolved = router.resolve(loc);
          if (resolved?.href) return resolved.href;
        }
        if (typeof loc === 'string') return loc;
        const obj = loc as { name?: string; params?: Record<string, string>; query?: Record<string, string> };
        if (obj.name === 'canvas' && obj.params?.id) return buildResourcePath('canvas', obj.params.id);
        if (obj.name === 'text-document' && obj.params?.id) return buildResourcePath('text-document', obj.params.id);
        if (obj.name === 'html-document' && obj.params?.id) return buildResourcePath('html-document', obj.params.id);
        if (obj.name === 'interactive-template' && obj.params?.id) return buildResourcePath('interactive-template', obj.params.id);
        const qs = obj.query ? new URLSearchParams(obj.query).toString() : '';
        return qs ? `/dashboard?${qs}` : '/home';
      };

      if (isHomeRootContextItem(item)) {
        openHref(resolveHref({ name: 'dashboard', query: { folder: 'root' } }));
        return;
      }

      if (isYandexFolderContextItem(item)) {
        const yPath = yandexPathOfContextItem(item);
        openHref(resolveHref({ name: 'dashboard', query: { space: 'yandex', path: yPath } }));
        return;
      }

      if (isYandexFileContextItem(item)) {
        const yPath = yandexPathOfContextItem(item);
        const parent = yandexParentPath(yPath);
        const name = item.name || yPath.split('/').filter(Boolean).pop() || '';
        const query = isPictureFile({ name }) || isVideoFile({ name })
          ? { yandexPhoto: yPath, yandexPath: parent }
          : { space: 'yandex', path: parent, yandexFile: yPath };
        openHref(resolveHref({ name: 'dashboard', query }));
        return;
      }

      if (item.kind === 'folder' && item.id) {
        openHref(resolveHref({ name: 'dashboard', query: { folder: item.id } }));
        return;
      }

      if ((item.kind === 'space' || item.kind === 'album') && item.id) {
        openHref(resolveHref({ name: 'dashboard', query: { album: item.id } }));
        return;
      }

      if ((item.kind === 'drive-file' || item.kind === 'file') && item.id) {
        const file = activeDriveFiles.value.find((f) => f.id === item.id)
          || folderDriveFiles.value.find((f) => f.id === item.id)
          || homeRootDriveFiles.value.find((f) => f.id === item.id);
        const isMedia = file
          ? isDriveMedia(file)
          : (isPictureFile({ name: item.name || '' }) || isVideoFile({ name: item.name || '' }));
        if (isMedia) {
          openHref(resolveHref({ name: 'dashboard', query: { photo: item.id } }));
        } else {
          const fId = file?.folderId || (activeSection.value.kind === 'folder' ? activeFolder.value?.id : undefined);
          openHref(resolveHref({
            name: 'dashboard',
            query: { ...(fId ? { folder: fId } : {}), file: item.id },
          }));
        }
        return;
      }

      if (item.id && (
        item.kind === 'canvas'
        || item.kind === 'text-document'
        || item.kind === 'html-document'
        || item.kind === 'interactive-template'
        || item.kind === 'board'
        || item.kind === 'sheet'
        || item.kind === 'wishlist'
      )) {
        const routeName = item.kind === 'canvas'
          ? 'canvas'
          : item.kind === 'text-document'
            ? 'text-document'
            : item.kind === 'html-document'
              ? 'html-document'
              : 'interactive-template';
        const loc = { name: routeName, params: { id: item.id } };
        if (tabsEnabled()) {
          const fullPath = resolveHref(loc);
          showTab({ name: routeName, params: { id: item.id }, fullPath });
          const key = tabKeyFor({ name: routeName, params: { id: item.id } });
          if (key && item.name) updateTab(key, { title: item.name });
          void router.push(loc);
          return;
        }
        openHref(resolveHref(loc));
      }
    };

    const shareItemsViaUnlistedSpace = async (items: readonly ExplorerContextMenuItem[]) => {
      const fileIds: string[] = [];
      const yandexPaths: string[] = [];
      const resources: Array<{ kind: string; id: string }> = [];
      const qspaceFolderIds: string[] = [];
      const yandexFolderPaths: string[] = [];

      for (const entry of items) {
        if (isHomeRootContextItem(entry)) continue;
        if (isYandexFolderContextItem(entry)) {
          const yPath = yandexPathOfContextItem(entry);
          if (yPath && yPath !== '/') yandexFolderPaths.push(yPath);
        } else if (isYandexFileContextItem(entry)) {
          const yPath = yandexPathOfContextItem(entry);
          if (yPath && yPath !== '/') yandexPaths.push(yPath);
        } else if (entry.kind === 'folder' && entry.id) {
          qspaceFolderIds.push(entry.id);
        } else if ((entry.kind === 'drive-file' || entry.kind === 'file') && entry.id) {
          fileIds.push(entry.id);
        } else if (entry.id && (
          entry.kind === 'canvas'
          || entry.kind === 'text-document'
          || entry.kind === 'html-document'
          || entry.kind === 'interactive-template'
          || entry.kind === 'board'
          || entry.kind === 'sheet'
          || entry.kind === 'wishlist'
        )) {
          resources.push({ kind: entry.kind, id: entry.id });
        }
      }

      if (
        !fileIds.length
        && !yandexPaths.length
        && !resources.length
        && !qspaceFolderIds.length
        && !yandexFolderPaths.length
      ) {
        return;
      }

      try {
        const title = items.length === 1 && items[0]?.name
          ? items[0].name
          : (() => {
              const dateLabel = new Date().toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
                day: 'numeric',
                month: 'short',
              });
              const prefix = locale.value === 'ru' ? 'Общий доступ' : 'Shared selection';
              return `${prefix} (${dateLabel})`;
            })();
        const created = await spacesApi.create(title, { kind: 'share_bundle', unlisted: true });
        if (fileIds.length || yandexPaths.length || resources.length) {
          await spacesApi.addItems(created.id, {
            ...(fileIds.length ? { fileIds } : {}),
            ...(yandexPaths.length ? { yandexPaths } : {}),
            ...(resources.length ? { resources } : {}),
          });
        }
        for (const fId of qspaceFolderIds) {
          await spacesApi.addQspaceFolder(created.id, fId);
        }
        for (const yPath of yandexFolderPaths) {
          await spacesApi.addYandexFolder(created.id, yPath);
        }
        openUnifiedShare({
          targetType: 'space',
          targetId: created.id,
          title,
          tempBundleId: created.id,
        });
      } catch (err) {
        setFeedback('error', err instanceof Error && err.message ? err.message : t('spaceActionFailed'));
      }
    };

    const onYandexShareItems = async (rawItems: readonly YandexItem[]) => {
      if (!rawItems.length) return;
      if (rawItems.length === 1) {
        const only = rawItems[0]!;
        if (only.path && only.path !== '/') {
          openUnifiedShare({
            targetType: 'yandex_ref',
            path: only.path,
            isDir: only.type === 'dir',
            title: only.name || only.path.split('/').filter(Boolean).pop() || t('yandexDisk'),
          });
        }
        return;
      }
      const mapped: ExplorerContextMenuItem[] = rawItems.map((entry) => ({
        key: entry.type === 'dir' ? `yandex-folder:${entry.path}` : `yandex:${entry.path}`,
        id: entry.path,
        name: entry.name,
        kind: entry.type === 'dir' ? 'yandex-folder' : 'yandex-file',
      }));
      await shareItemsViaUnlistedSpace(mapped);
    };

    const onCtxMenuShare = async (items: readonly ExplorerContextMenuItem[]) => {
      const first = items[0];
      if (!first) return;
      if (items.length >= 2) {
        await shareItemsViaUnlistedSpace(items);
        return;
      }
      if (isAnyYandexContextItem(first)) {
        const yPath = yandexPathOfContextItem(first);
        if (yPath === '/') return;
        openUnifiedShare({
          targetType: 'yandex_ref',
          path: yPath,
          isDir: isYandexFolderContextItem(first),
          title: first.name || yPath.split('/').filter(Boolean).pop() || t('yandexDisk'),
        });
        return;
      }
      if (first.id && isReadOnlyContextItem(first)) {
        const selected = accessTarget({ ...first, id: first.id });
        if (selected) openUnifiedShare({ ...selected, title: first.name, showAccess: true });
        return;
      }
      if ((first.kind === 'space' || first.kind === 'album') && first.id) {
        void openAlbumShareById(first.id);
      } else if (first.kind === 'folder' && first.id) {
        const f = allFolderSummaries.value.find((x) => x.id === first.id);
        if (f) void openFolderShareModal(f);
      } else if ((first.kind === 'drive-file' || first.kind === 'file') && first.id) {
        openUnifiedShare({
          targetType: 'file',
          targetId: first.id,
          title: first.name || t('share'),
        });
      } else if (first.id && (
        first.kind === 'canvas'
        || first.kind === 'html-document'
        || first.kind === 'text-document'
        || first.kind === 'interactive-template'
        || first.kind === 'board'
        || first.kind === 'sheet'
        || first.kind === 'wishlist'
      )) {
        const targetKind: ResourceShareKind =
          first.kind === 'board' || first.kind === 'sheet' || first.kind === 'wishlist'
            ? 'interactive-template'
            : first.kind;
        void openResourceShareModal(targetKind, first.id);
      }
    };

    const onCtxMenuAddToAlbum = async (albumId: string | undefined, items: readonly ExplorerContextMenuItem[]) => {
      const eligible = items.filter(isAlbumEligibleContextItem);
      if (!eligible.length) return;
      let targetAlbumId = albumId;
      let fresh = false;
      if (!targetAlbumId) {
        const allowed = await plansApi.mine().then((info) => info.plan?.canCreateSpaces !== false).catch(() => true);
        if (!allowed) {
          setFeedback('error', t('planErrorSpaces'));
          return;
        }
        const name = (await promptDialog({
          title: t('spaceNew'),
          placeholder: t('spaceNamePlaceholder'),
          confirmLabel: t('create'),
          cancelLabel: t('cancel'),
        }))?.trim();
        if (!name) return;
        try {
          const space = await spacesApi.create(name);
          targetAlbumId = space.id;
          fresh = true;
          await loadSpaces(true);
        } catch (error) {
          setFeedback('error', error instanceof Error && error.message ? error.message : t('spaceActionFailed'));
          return;
        }
      }
      const result = await onDropGroupToAlbum(targetAlbumId, {
        source: 'explorer',
        items: eligible.map((i) => {
          if (isYandexFolderContextItem(i)) {
            const yPath = yandexPathOfContextItem(i);
            return {
              key: `yandex-folder:${yPath}`,
              id: yPath,
              kind: 'yandex-folder',
              name: i.name,
              path: yPath,
            };
          }
          if (isYandexFileContextItem(i)) {
            const yPath = yandexPathOfContextItem(i);
            return {
              key: `yandex:${yPath}`,
              id: yPath,
              kind: 'yandex-file',
              name: i.name,
              path: yPath,
            };
          }
          return {
            key: i.key,
            id: i.id || '',
            kind: i.kind || 'file',
            folderId: (i.kind === 'folder' || i.key.startsWith('folder:'))
              ? (i.id || i.key.replace(/^folder:/, ''))
              : null,
          };
        }),
        keys: eligible.map((i) => i.key),
        count: eligible.length,
      });
      if (!fresh || !result) return;
      if (!result.added && result.refusalError) {
        setFeedback('error', spaceCreatedEmptyText(spaceAddReason(result.refusalError, t), t));
      }
    };

    const onCtxMenuToggleFavorite = (items: readonly ExplorerContextMenuItem[]) => {
      for (const item of items) {
        const favKey = favoriteKeyOfContextItem(item);
        if (item.id && item.name && item.kind) {
          rememberedFavoriteMeta[favKey] = { id: item.id, name: item.name, kind: item.kind };
        }
        layoutPrefs.toggleFavorite(favKey);
      }
    };

    const onYandexCtxFilesPicked = (event: Event) => {
      const input = event.target as HTMLInputElement;
      const files = Array.from(input.files || []);
      input.value = '';
      const targetPath = yandexCtxUploadTarget.value;
      yandexCtxUploadTarget.value = null;
      if (files.length && targetPath !== null) {
        void uploadToYandex(files, targetPath);
      }
    };

    const areAllYandexContextItemsKnownFiles = (items: readonly ExplorerContextMenuItem[]): boolean => {
      const yandexItems = items.filter(isAnyYandexContextItem);
      if (!yandexItems.length) return true;
      return yandexItems.every((item) => (
        !isYandexFolderContextItem(item)
        && item.kind === 'yandex-file'
        && (item.key.startsWith('yandex-file:') || isKnownYandexFilePath(yandexPathOfContextItem(item)))
      ));
    };

    const onCtxImportYandexToQspace = (items: readonly ExplorerContextMenuItem[]) => {
      const paths = [...new Set(items.filter(isAnyYandexContextItem).map(yandexPathOfContextItem).filter(Boolean))];
      if (paths.length) {
        openYandexTransferModal(paths, {
          allowYandexMove: false,
          hasFolders: !areAllYandexContextItemsKnownFiles(items),
        });
      }
    };

    const onCtxExportToYandex = (items: readonly ExplorerContextMenuItem[]) => {
      if (!yandexConnected.value) return;
      if (items.some((item) => isAnyYandexContextItem(item) || isSpaceContextItem(item) || isHomeRootContextItem(item) || item.key.startsWith('y:'))) {
        return;
      }
      openYandexExportPicker(partitionQspaceExportItems(items));
    };

    const onCtxMenuMoveUnified = (items: readonly ExplorerContextMenuItem[]) => {
      if (!items.length) return;
      const yPaths = [...new Set(items.filter(isAnyYandexContextItem).map(yandexPathOfContextItem).filter(Boolean))];
      const qspaceItems = items.filter((i) => !isAnyYandexContextItem(i) && !isSpaceContextItem(i) && !isHomeRootContextItem(i));
      const resources: UnifiedMoveResourceRef[] = [];
      const fileIds: string[] = [];
      const folderIds: string[] = [];
      const resourceKinds = new Set<FolderItem['type']>(['canvas', 'text-document', 'html-document', 'interactive-template']);
      for (const item of qspaceItems) {
        if (item.kind === 'folder' || item.key.startsWith('folder:')) {
          const fId = item.id || item.key.replace(/^folder:/, '');
          if (fId) folderIds.push(fId);
        } else if (item.kind === 'drive-file' || item.kind === 'file' || item.key.startsWith('drive-file:')) {
          const id = item.id || item.key.replace(/^drive-file:/, '');
          if (id) fileIds.push(id);
        } else if (item.kind && (resourceKinds.has(item.kind as FolderItem['type']) || item.kind === 'board' || item.kind === 'sheet' || item.kind === 'wishlist')) {
          const mappedType: FolderItem['type'] = item.kind === 'board' || item.kind === 'sheet' || item.kind === 'wishlist'
            ? 'interactive-template'
            : (item.kind as FolderItem['type']);
          const id = item.id || item.key.replace(/^[^:]+:/, '');
          const known = dashboardItemsByKey.value.get(`${mappedType}:${id}`);
          if (id) resources.push({ type: mappedType, id, folderId: known?.folderId ?? null });
        }
      }
      const hasQspace = resources.length > 0 || fileIds.length > 0 || folderIds.length > 0;
      const hasYandex = yPaths.length > 0;
      if (!hasQspace && !hasYandex) return;
      openUnifiedMoveModal({
        sourceOrigin: hasQspace && hasYandex ? 'mixed' : hasYandex ? 'yandex' : 'qspace',
        resources,
        fileIds: [...new Set(fileIds)],
        folderIds: [...new Set(folderIds)],
        yandexPaths: yPaths,
        yandexHasFolders: yPaths.length > 0 && !areAllYandexContextItemsKnownFiles(items),
        initialQspaceFolderId: activeSection.value.kind === 'folder' ? activeFolder.value?.id ?? null : null,
        initialYandexPath: yPaths[0] ? (yPaths[0] === '/' ? '/' : yandexParentPath(yPaths[0])) : undefined,
      });
    };

    const onCtxMenuMove = (items: readonly ExplorerContextMenuItem[]) => {
      onCtxMenuMoveUnified(items);
    };

    const onCtxMenuRename = async (item: ExplorerContextMenuItem) => {
      if (isAnyYandexContextItem(item)) {
        const yPath = yandexPathOfContextItem(item);
        if (yPath === '/') return;
        const currentName = item.name || yPath.split('/').filter(Boolean).pop() || '';
        const isYandexFile = isYandexFileContextItem(item);
        const rawNextName = await promptDialog({
          title: t('rename'),
          value: editableFileName(currentName, isYandexFile),
          confirmLabel: t('rename'),
          cancelLabel: t('cancel'),
        });
        if (!rawNextName) return;
        const nextName = resolveRenamedFileName(rawNextName, currentName, isYandexFile);
        if (!nextName || nextName === currentName) return;
        if (nextName.includes('/')) {
          await alertDialog({ title: t('rename'), message: t('yandexBadName') });
          return;
        }
        try {
          const outcome = await yandexDisk.rename(yPath, nextName);
          await settleYandexOutcome(outcome);
          invalidateYandexMediaLibrary();
          yandexRefreshKey.value += 1;
          void gallerySidebarRef.value?.refreshYandex?.(yandexParentPath(yPath));
          const renamedPath = normalizeYandexAlbumPath(outcome.path || joinYandexPath(yandexParentPath(yPath), nextName));
          void invalidateYandexFolderCache([yPath, renamedPath]);
          if (galleryYandexPath.value === yPath || galleryYandexPath.value?.startsWith(`${yPath}/`)) {
            galleryYandexPath.value = renamedPath + galleryYandexPath.value.slice(yPath.length);
          }
          if (activeSection.value.kind === 'yandex' && (activeSection.value.path === yPath || activeSection.value.path.startsWith(`${yPath}/`))) {
            openYandexPath(renamedPath + activeSection.value.path.slice(yPath.length));
          }
          refreshGalleryView({ clearSelection: false, invalidateFolders: false });
          setFeedback('success', t('folderRenamedTo').replace('{name}', nextName));
        } catch (err) {
          setFeedback('error', err instanceof Error && err.message ? err.message : t('driveRenameFailedMessage'));
        }
        return;
      }
      if (!item.id) return;
      if (item.kind === 'folder') {
        const f = allFolderSummaries.value.find((x) => x.id === item.id);
        if (f) openRenameFolderModal(f);
        return;
      }
      const currentName = item.name || '';
      const isDriveFile = item.kind === 'drive-file' || item.kind === 'file' || item.kind === 'photo' || item.kind === 'video';
      const rawNextName = await promptDialog({
        title: t('rename'),
        value: editableFileName(currentName, isDriveFile),
        confirmLabel: t('rename'),
        cancelLabel: t('cancel'),
      });
      if (!rawNextName) return;
      const nextName = resolveRenamedFileName(rawNextName, currentName, isDriveFile);
      if (!nextName || nextName === currentName) return;

      if (item.kind === 'space' || item.kind === 'album') {
        try {
          const updated = await spacesApi.rename(item.id, nextName);
          if (updated && activeSpace.value?.id === item.id) {
            activeSpace.value = updated;
          }
          await loadSpaces(true);
          if (spaceId.value === item.id) await spaceView.value?.reload?.();
        } catch (err) {
          setFeedback('error', err instanceof Error && err.message ? err.message : t('spaceActionFailed'));
        }
        return;
      }
      if (item.kind === 'canvas') {
        const updated = await runAction('rename-canvas', () => canvas.update(item.id!, { title: nextName }), t('canvasRenamed'));
        if (updated) applyCanvasUpdate(updated);
        return;
      }
      if (item.kind === 'text-document') {
        await runAction('rename-text-document', () => textDocuments.update(item.id!, { title: nextName }), t('save'));
        await load({ showLoading: false });
        return;
      }
      if (item.kind === 'html-document') {
        await runAction('rename-html-document', () => htmlDocuments.update(item.id!, { title: nextName }), t('save'));
        await load({ showLoading: false });
        return;
      }
      if (isDriveFile) {
        await runAction('rename-drive-file', () => driveApi.renameFile(item.id!, nextName), t('save'));
        folderFilesRefreshKey.value += 1;
        return;
      }
      if (item.kind === 'interactive-template' || item.kind === 'board' || item.kind === 'sheet' || item.kind === 'wishlist') {
        await runAction('rename-interactive-template', () => interactiveTemplates.update(item.id!, { title: nextName }), t('save'));
        await load({ showLoading: false });
      }
    };

    const onCtxMenuDownload = async (items: readonly ExplorerContextMenuItem[]) => {
      if (items.length && items.every(isAnyYandexContextItem)) {
        for (const item of items) {
          const yPath = yandexPathOfContextItem(item);
          try {
            const { href } = await yandexDisk.downloadLink(yPath);
            downloadYandexLink(href, item.name || (yPath === '/' ? 'yandex-disk' : yPath.split('/').pop()));
          } catch (err) {
            setFeedback('error', err instanceof Error && err.message ? err.message : t('driveDownloadLinkFailed'));
          }
        }
        return;
      }
      if (
        items.length === 1
        && !isAnyYandexContextItem(items[0]!)
        && (items[0]!.kind === 'text-document' || items[0]!.key.startsWith('text-document:'))
      ) {
        const docId = items[0]!.id || items[0]!.key.replace(/^text-document:/, '');
        if (docId) {
          await downloadSingleTextDocument(docId, items[0]!.name);
          return;
        }
      }
      selectedKeys.value = items.map((i) => i.key);
      void bulkDownload();
    };

    const onCtxMenuProperties = (item: ExplorerContextMenuItem) => {
      if ((item.kind === 'drive-file' || item.kind === 'file') && item.id) {
        propertiesFile.value = {
          id: item.id,
          name: item.name,
        };
      } else if ((item.id || isAnyYandexContextItem(item))) {
        const disk = isAnyYandexContextItem(item);
        propertiesFile.value = {
          id: disk ? yandexPathOfContextItem(item) : item.id!,
          name: item.name,
          objectKind: disk ? (isYandexFolderContextItem(item) ? 'yandex-folder' : 'yandex-file') : item.kind || 'document',
        };
      }
    };

    const onCtxMenuDelete = async (items: readonly ExplorerContextMenuItem[]) => {
      if (items.length && items.every(isAnyYandexContextItem)) {
        const deletable = items.filter((i) => yandexPathOfContextItem(i) !== '/');
        if (!deletable.length) return;
        const confirmed = await confirmDialog({
          title: deletable.length === 1
            ? t('yandexDeleteTitle').replace('{name}', deletable[0]!.name || yandexPathOfContextItem(deletable[0]!))
            : t('bulkDeleteTitle').replace('{n}', String(deletable.length)),
          confirmLabel: t('delete'),
          cancelLabel: t('cancel'),
          danger: true,
        });
        if (!confirmed) return;
        const feedback = prepareDeleteFeedback(deletable.map((item) => item.key));
        const deletedPaths: string[] = [];
        try {
          for (const item of deletable) {
            const yPath = yandexPathOfContextItem(item);
            await settleYandexOutcome(await yandexDisk.remove(yPath));
            deletedPaths.push(yPath);
          }
          invalidateYandexMediaLibrary();
          void invalidateYandexFolderCache(deletedPaths);
          yandexRefreshKey.value += 1;
          void gallerySidebarRef.value?.refreshYandex?.(yandexParentPath(deletedPaths[0]!));
          if (
            galleryYandexPath.value
            && deletedPaths.some((p) => galleryYandexPath.value === p || galleryYandexPath.value!.startsWith(`${p}/`))
          ) {
            galleryYandexPath.value = '/';
          }
          if (
            activeSection.value.kind === 'yandex'
            && deletedPaths.some((p) => activeSection.value.kind === 'yandex' && (activeSection.value.path === p || activeSection.value.path.startsWith(`${p}/`)))
          ) {
            openYandexPath(yandexParentPath(deletedPaths[0]!));
          }
          refreshGalleryView({ clearSelection: true, invalidateFolders: false });
          setFeedback('success', t('bulkDeleted').replace('{n}', String(deletedPaths.length)));
        } catch (err) {
          setFeedback('error', err instanceof Error && err.message ? err.message : t('driveMoveToTrashFailedMessage'));
          if (deletedPaths.length) {
            void invalidateYandexFolderCache(deletedPaths);
            yandexRefreshKey.value += 1;
          }
        } finally {
          const gone = new Set(deletable.slice(0, deletedPaths.length).map((item) => item.key));
          feedback([...gone]);
          // What is deleted is no longer ticked (the dock would stay with a stale count).
          selectedKeys.value = selectedKeys.value.filter((key) => !gone.has(key));
        }
        return;
      }
      if (items.length === 1 && items[0]!.kind === 'folder' && items[0]!.id) {
        const f = allFolderSummaries.value.find((x) => x.id === items[0]!.id);
        if (f) void deleteFolder(f);
        return;
      }
      if (items.length === 1 && isSpaceContextItem(items[0]!)) {
        const targetId = items[0]!.id || items[0]!.key.replace(/^(space:|album:)/, '');
        if (!targetId) return;
        const space = findSpaceForContextItem(items[0]!);
        const spaceName = space?.name || items[0]!.name || '';
        const isOwner = !space || space.role === 'owner';
        if (isOwner) {
          const confirmed = await confirmDialog({
            title: t('spaceDeleteTitle').replace('{name}', spaceName),
            message: t('spaceInfoFilesStay'),
            confirmLabel: t('delete'),
            cancelLabel: t('cancel'),
            danger: true,
          });
          if (!confirmed) return;
          try {
            await spacesApi.remove(targetId);
            await loadSpaces(true);
            if (spaceId.value === targetId) selectDashboardSection({ kind: 'spaces' });
          } catch (err) {
            setFeedback('error', err instanceof Error && err.message ? err.message : t('spaceActionFailed'));
          }
        } else {
          const meId = currentUser.value?.id;
          if (!meId) return;
          const confirmed = await confirmDialog({
            title: t('spaceLeaveTitle').replace('{name}', spaceName),
            message: t('spaceInfoFilesStay'),
            confirmLabel: t('spaceLeave'),
            cancelLabel: t('cancel'),
            danger: true,
          });
          if (!confirmed) return;
          try {
            await spacesApi.removeMember(targetId, meId);
            await loadSpaces(true);
            if (spaceId.value === targetId) selectDashboardSection({ kind: 'spaces' });
          } catch (err) {
            setFeedback('error', err instanceof Error && err.message ? err.message : t('spaceActionFailed'));
          }
        }
        return;
      }
      selectedKeys.value = items.map((i) => i.key);
      void bulkDelete();
    };

    const showMobileSelectionBar = computed(() => (
      isLoggedIn
      && activeSection.value.kind !== 'gallery'
      && selectedKeys.value.length >= 1
      && (isCoarse.value || isCompactViewport.value || isAndroidApp.value)
    ));

    const selectionDockOpen = computed(() => (
      isLoggedIn
      && activeSection.value.kind !== 'gallery'
      && !isOverviewFeed.value
      && (showMobileSelectionBar.value || selectedKeys.value.length > 1)
    ));

    const selectionBarCanMove = computed(() => (
      activeSection.value.kind !== 'trash' && selectedKeys.value.length > 0
    ));

    const selectionBarCanAddToAlbum = computed(() => (
      activeSection.value.kind !== 'trash'
      && selectedKeys.value
        .map((k) => resolveContextMenuItem(k))
        .filter((item): item is ExplorerContextMenuItem => Boolean(item))
        .some(isAlbumEligibleContextItem)
    ));

    const onSelectionBarShare = () => {
      const resolved = selectedKeys.value
        .map((k) => resolveContextMenuItem(k))
        .filter((item): item is ExplorerContextMenuItem => Boolean(item));
      if (resolved.length) {
        void onCtxMenuShare(resolved);
        return;
      }
      shareSelectedGroup();
    };

    const canDblClickOpen = (event: MouseEvent): boolean => {
      if (selectedKeys.value.length > 1 || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      if (isTouchInteraction(event) && selectedKeys.value.length >= 1) return false;
      return true;
    };

    const onFavoriteTileClick = (event: MouseEvent, fav: HomeFavoriteTile) => {
      if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
      if (selectedKeys.value.length >= 1) {
        toggleSelected(fav.key);
        return;
      }
      if (isTouchInteraction(event)) {
        openFavoriteTile(fav);
      }
    };

    const onFavoriteTileDblClick = (event: MouseEvent, fav: HomeFavoriteTile) => {
      if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
      if (!canDblClickOpen(event)) return;
      openFavoriteTile(fav);
    };

    const onRecentFolderTileClick = (event: MouseEvent, folderId: string) => {
      if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
      if (selectedKeys.value.length >= 1) {
        toggleSelected('folder:' + folderId);
        return;
      }
      if (isTouchInteraction(event)) {
        selectFolder(folderId);
      }
    };

    const onRecentFolderTileDblClick = (event: MouseEvent, folderId: string) => {
      if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
      if (!canDblClickOpen(event)) return;
      selectFolder(folderId);
    };

    const onSpaceTileClick = (event: MouseEvent, targetSpaceId: string) => {
      if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
      if (selectedKeys.value.length >= 1) {
        toggleSelected('space:' + targetSpaceId);
        return;
      }
      if (isTouchInteraction(event)) {
        selectDashboardSection({ kind: 'space', spaceId: targetSpaceId });
      }
    };

    const onSpaceTileDblClick = (event: MouseEvent, targetSpaceId: string) => {
      if ((event.target as HTMLElement | null)?.closest('.card-manage')) return;
      if (!canDblClickOpen(event)) return;
      selectDashboardSection({ kind: 'space', spaceId: targetSpaceId });
    };

    const shareSelectedGroup = () => {
      if (spaceId.value) {
        void openAlbumShareById(spaceId.value);
      } else if (activeFolder.value && selectedKeys.value.length > 0) {
        openFolderShareModal(activeFolder.value);
      }
    };

    const openAddSelectionToAlbum = (event?: MouseEvent) => {
      const resolved = selectedKeys.value
        .map((k) => resolveContextMenuItem(k))
        .filter((item): item is ExplorerContextMenuItem => Boolean(item));
      const candidates = resolved.length
        ? resolved
        : (activeFolder.value
            ? [{ key: `folder:${activeFolder.value.id}`, id: activeFolder.value.id, kind: 'folder', name: activeFolder.value.name }]
            : []);
      const eligible = candidates.filter(isAlbumEligibleContextItem);
      if (!eligible.length) return;
      const anchorEl = (event?.currentTarget as HTMLElement | null) ?? null;
      const rect = anchorEl?.getBoundingClientRect?.();
      const x = rect ? Math.round(rect.left) : Math.round((typeof window !== 'undefined' ? window.innerWidth : 1280) / 2);
      const y = rect ? Math.round(rect.bottom + 6) : Math.round((typeof window !== 'undefined' ? window.innerHeight : 800) / 2);
      openContextMenuForItems(x, y, eligible);
    };

    const multiselectItems = computed<ExplorerContextMenuItem[]>(() =>
      selectedKeys.value
        .map((k) => resolveContextMenuItem(k))
        .filter((item): item is ExplorerContextMenuItem => Boolean(item)),
    );
    const selectedAccessItem = computed(() => {
      const key = selectedKeys.value[0];
      if (!key || selectedKeys.value.length !== 1 || props.linkShare) return;
      if (activeSection.value.kind === 'space') return spaceView.value?.accessItemForKey?.(key);
      const picked = multiselectItems.value[0];
      if (!picked?.id || isHomeRootContextItem(picked) || picked.kind === 'yandex-root') return;
      return { ...picked, id: picked.id };
    });
    const multiselectCanMove = computed(() =>
      multiselectItems.value.some((i) => !isSpaceContextItem(i) && !isHomeRootContextItem(i) && yandexPathOfContextItem(i) !== '/'),
    );
    const multiselectCanAlbum = computed(() =>
      multiselectItems.value.some(isAlbumEligibleContextItem),
    );
    const multiselectCanRemoveFromAlbum = computed(() =>
      activeSection.value.kind === 'space'
      && Boolean((spaceView.value as { canRemoveKeysFromAlbum?: (keys: readonly string[]) => boolean } | null)?.canRemoveKeysFromAlbum?.(selectedKeys.value)),
    );
    const multiselectCanShare = computed(() =>
      multiselectItems.value.length > 0
      && !(multiselectItems.value.every(isSpaceContextItem) && multiselectItems.value.length >= 2),
    );
    const multiselectCanFavorite = computed(() =>
      multiselectItems.value.length > 0
      && multiselectItems.value.every((i) => !isHomeRootContextItem(i) && yandexPathOfContextItem(i) !== '/'),
    );
    const multiselectAllFavorite = computed(() =>
      multiselectItems.value.length > 0
      && multiselectItems.value.every((i) => layoutPrefs.isFavorite(favoriteKeyOfContextItem(i))),
    );
    const multiselectCanDownload = computed(() =>
      multiselectItems.value.length > 0
      && !multiselectItems.value.every(isSpaceContextItem),
    );
    const multiselectCanDelete = computed(() =>
      activeSection.value.kind === 'space'
        ? (spaceDeletable.value.docs.length + spaceDeletable.value.files.length > 0)
        : multiselectItems.value.length > 1 && multiselectItems.value.every((item) => item.kind === 'folder')
          ? bulkFolders.value.length > 0
          : multiselectItems.value.length > 0,
    );
    const multiselectAlbums = computed(() =>
      allSpaces.value
        .filter((s) => !s.unlisted && (!s.role || s.role === 'owner' || s.role === 'editor') && s.id !== spaceId.value)
        .map((s) => ({ id: s.id, name: s.name })),
    );
    const onMultiselectMove = () => {
      openUnifiedMoveForKeys(selectedKeys.value);
    };
    const onMultiselectAddToAlbum = (albumId: string | undefined) => {
      void onCtxMenuAddToAlbum(albumId, multiselectItems.value);
    };
    const onMultiselectRemoveFromAlbum = () => {
      void (spaceView.value as { removeKeysFromAlbum?: (keys: readonly string[]) => Promise<void> } | null)?.removeKeysFromAlbum?.(selectedKeys.value);
    };
    const onMultiselectShare = () => {
      void onCtxMenuShare(multiselectItems.value);
    };
    const onMultiselectToggleFavorite = () => {
      onCtxMenuToggleFavorite(multiselectItems.value);
    };
    const onMultiselectDownload = () => {
      void onCtxMenuDownload(multiselectItems.value);
    };
    const onMultiselectDelete = () => {
      void onCtxMenuDelete(multiselectItems.value);
    };

    // Global Escape hierarchy in Files mode (DrivePhotos owns Gallery Escape)
    const onExplorerEscapeKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (activeSection.value.kind === 'gallery') return;
      if (unifiedMoveModal.value) {
        closeUnifiedMoveModal();
        event.preventDefault();
        return;
      }
      if (folderModal.value.open) {
        closeFolderModal();
        event.preventDefault();
        return;
      }
      if (subfolderModal.value.open) {
        closeSubfolderModal();
        event.preventDefault();
        return;
      }
      if (unifiedMoveModal.value) {
        closeUnifiedMoveModal();
        event.preventDefault();
        return;
      }
      if (yandexTransferModal.value) {
        closeYandexTransferModal();
        event.preventDefault();
        return;
      }
      if (yandexExportModal.value) {
        closeYandexExportPicker();
        event.preventDefault();
        return;
      }
      if (explorerCtxMenu.value.open) return;
      if (
        mediaViewer.value
        || yandexMove.value
        || propertiesFile.value
        || templatePickerOpen.value
        || addDialog.value.open
        || Boolean(unifiedShare.value)
        || renameFolderModal.value.open
        || folderParentModal.value.open
        || descriptionModal.value.open
        || tagsModal.value.open
        || transferModal.value.open
        || tagSheetOpen.value
        || wishlistShare.value
        || Boolean(currentUploadConflictDialog.value)
        || (typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]:not([data-s2-popover]), [role="alertdialog"], [data-upload-conflict-dialog], .modal-backdrop, .drive-properties-backdrop, [data-explorer-context-menu]')))
      ) {
        return;
      }
      if (openControlMenu.value) {
        openControlMenu.value = '';
        event.preventDefault();
        return;
      }
      if (openMenuCanvasId.value) {
        openMenuCanvasId.value = '';
        event.preventDefault();
        return;
      }
      if (
        typeof document !== 'undefined'
        && Boolean(document.querySelector('.card-menu, [data-space-add-menu], [data-yandex-account-menu]'))
      ) {
        return;
      }
      if (headroomBarRef.value?.handleSearchEscape?.()) {
        event.preventDefault();
        return;
      }
      if (searchQuery.value.trim() !== '' || s2TypeFilter.value !== 'all') {
        searchQuery.value = '';
        s2TypeFilter.value = 'all';
        event.preventDefault();
        return;
      }
      if (selectedKeys.value.length > 0 || sidebarRef.value?.hasTreeSelection?.()) {
        clearSelection();
        sidebarRef.value?.clearTreeSelection?.();
        event.preventDefault();
      }
    };
    const openSingleSelectedKey = (key: string): boolean => {
      if (!key) return false;
      if (key.startsWith('folder:')) {
        selectFolder(key.slice('folder:'.length));
        return true;
      }
      if (key.startsWith('space:') || key.startsWith('album:')) {
        selectDashboardSection({ kind: 'space', spaceId: key.replace(/^(space:|album:)/, '') });
        return true;
      }
      if (key.startsWith('drive-file:')) {
        const fid = key.slice('drive-file:'.length);
        const file = activeDriveFiles.value.find((f) => f.id === fid)
          || folderDriveFiles.value.find((f) => f.id === fid)
          || homeRootDriveFiles.value.find((f) => f.id === fid);
        if (file) {
          if (isDriveMedia(file)) openDriveImage(file);
          else if (isMarkdownFile(file)) openDriveMarkdown(file);
          else void openFileByDownload(file.id, file.name);
          return true;
        }
        // Fallback for transferred shared photo not mounted in Drive files list
        showDriveMedia([driveViewerItem({ id: fid, name: t('untitled'), kind: 'photo' })]);
        return true;
      }
      const res = (dashboardItemsByKey.value as ReadonlyMap<string, FolderItem>).get(key);
      if (res) {
        const routeId = ('slug' in res && res.slug) || res.id;
        openSpaceResource(res.type, routeId);
        return true;
      }
      const spaceItem = spaceItemsByKey.value.get(key);
      if (spaceItem) {
        const saved = savedItemPath(spaceItem);
        if (saved !== undefined) {
          if (saved) void router.push(saved);
          return true;
        }
        if (spaceItem.kind === 'file' && spaceItem.id) {
          const media = spaceFeedItems.value.filter((other) => other.kind === 'file' && other.via !== 'link' && (isPictureFile({ name: other.name, mime: other.mime }) || isVideoFile({ name: other.name, mime: other.mime })));
          if (media.some((m) => m.key === spaceItem.key)) {
            openSpaceMedia(
              media.map((m) => {
                const isVid = isVideoFile({ name: m.name, mime: m.mime });
                const isYandex = m.origin === 'yandex';
                const cleanYPath = m.path ? m.path.replace(/^disk:/, '') : null;
                const ownerId = m.owner?.id ?? m.addedBy?.id ?? null;
                const ownedByOther = Boolean(isYandex && currentUser.value?.id && ownerId && ownerId !== currentUser.value.id);
                return {
                  key: m.key,
                  name: m.name,
                  kind: isVid ? 'video' : 'image',
                  date: m.updatedAt,
                  preview: null,
                  loadFull: async () => (isYandex && spaceId.value && m.sourceId && m.path
                    ? (await spacesApi.yandexDownload(spaceId.value, m.sourceId, m.path)).href
                    : withInlineParam(resolveDownloadUrl((await driveApi.getDownloadLink(m.id!)).url))),
                  ...(isYandex && isVid && spaceId.value && m.sourceId && m.path
                    ? {
                        resolveStreamFallbackUrl: async () =>
                          resolveDownloadUrl((await spacesApi.yandexStreamLink(spaceId.value!, m.sourceId!, m.path!)).url),
                      }
                    : {}),
                  download: async () => { await downloadDriveFile(m.id!, m.name); },
                  fileId: m.origin === 'qspace' ? m.id : (cleanYPath ? `yandex:${cleanYPath}` : null),
                  noReferrer: isYandex,
                  sizeBytes: m.size ?? null,
                  mimeType: m.mime ?? null,
                  origin: m.origin,
                  hash: m.hash ?? null,
                  mediaProcessed: m.mediaProcessed,
                  videoRendition: m.videoRendition,
                  yandexPath: cleanYPath,
                  ownedByOther,
                };
              }),
              Math.max(0, media.findIndex((m) => m.key === spaceItem.key)),
            );
            return true;
          }
        } else if (spaceItem.id) {
          openSpaceResource(spaceItem.kind, spaceItem.id);
          return true;
        }
      }
      return false;
    };

    const onExplorerEnterKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.defaultPrevented) return;
      if (
        !isLoggedIn
        || activeSection.value.kind === 'gallery'
        || activeSection.value.kind === 'space'
        || activeSection.value.kind === 'yandex'
        || mediaViewer.value
      ) {
        return;
      }
      if (selectedKeys.value.length !== 1) return;
      if (explorerCtxMenu.value.open || addDialog.value.open || folderModal.value.open || renameFolderModal.value.open || subfolderModal.value.open || folderParentModal.value.open) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [data-explorer-context-menu], [data-explorer-table], [data-folder-file], .canvas-card, .subfolder-card, button, a')) {
        return;
      }
      if (openSingleSelectedKey(selectedKeys.value[0]!)) {
        event.preventDefault();
      }
    };
    onMounted(() => {
      window.addEventListener('keydown', onExplorerEscapeKeydown);
      window.addEventListener('keydown', onExplorerEnterKeydown);
    });
    onBeforeUnmount(() => {
      window.removeEventListener('keydown', onExplorerEscapeKeydown);
      window.removeEventListener('keydown', onExplorerEnterKeydown);
    });

    // Gallery mode state & handlers
    const galleryViewRef = ref<InstanceType<typeof DrivePhotos> | null>(null);
    const gallerySidebarRef = ref<{ invalidateFolderFilesCache?: () => void; refreshYandex?: (path?: string) => Promise<void> } | null>(null);
    const galleryRefreshKey = ref(0);
    const refreshGalleryView = (opts?: { clearSelection?: boolean; invalidateFolders?: boolean }) => {
      const view = galleryViewRef.value as { refresh?: (options?: { clearSelection?: boolean; invalidateFolders?: boolean }) => void } | null;
      if (typeof view?.refresh === 'function') {
        view.refresh(opts);
      } else {
        if (activeSection.value.kind === 'gallery') {
          galleryRefreshKey.value += 1;
        }
        if (opts?.invalidateFolders !== false) {
          gallerySidebarRef.value?.invalidateFolderFilesCache?.();
        }
      }
    };
    const galleryHighlightFolderId = ref<string | null>(null);
    const galleryHighlightFileId = ref<string | null>(null);
    const { navDirection } = useDashboardSectionTransition({
      activeSection,
      folders: allResourceFolders,
      dashboardShell,
      tabIndex: () => (isMobileHeadroom.value ? ['home', 'explorer', 'gallery'].indexOf(mobileTabActivity.value) : -1),
      galleryLocation: () => [gallerySection.value, galleryAlbumId.value, galleryFolderId.value, galleryYandexPath.value],
    });
    const gallerySidebarCounts = ref<GallerySidebarCounts>({});
    // #14: Highlight only the specifically selected folder in the sidebar tree (never highlight/expand folders when an Album is selected)
    const highlightedWorkspaceFolderId = computed<string | null>(() => {
      if (selectedKeys.value.length !== 1) return null;
      const only = selectedKeys.value[0]!;
      if (only.startsWith('folder:')) {
        return only.slice('folder:'.length) || null;
      }
      if (activeSection.value.kind === 'space' && only.startsWith('source:') && activeSpace.value) {
        const srcId = only.slice('source:'.length);
        const src = activeSpace.value.sources.find((s) => s.id === srcId && s.kind === 'qspace');
        return src?.folderId ?? null;
      }
      return null;
    });
    const highlightedWorkspaceYandexPath = computed<string | null>(() => {
      if (selectedKeys.value.length !== 1) return null;
      const only = selectedKeys.value[0]!;
      if (only.startsWith('yandex-folder:')) {
        return normalizeYandexAlbumPath(only.slice('yandex-folder:'.length));
      }
      if (activeSection.value.kind === 'yandex' && only.startsWith('yandex:')) {
        const yPath = normalizeYandexAlbumPath(only.slice('yandex:'.length));
        const match = yandexFiles.value.find((f) => normalizeYandexAlbumPath(f.path) === yPath && f.type === 'dir');
        if (match) return yPath;
      }
      if (activeSection.value.kind === 'space' && only.startsWith('source:') && activeSpace.value) {
        const srcId = only.slice('source:'.length);
        const src = activeSpace.value.sources.find((s) => s.id === srcId && s.kind === 'yandex');
        return src?.yandexPath ? normalizeYandexAlbumPath(src.yandexPath) : null;
      }
      return null;
    });

    const activeAlbumRelatedFolderIds = ref<Set<string>>(new Set());
    const activeAlbumRelatedYandexPaths = ref<Set<string>>(new Set());

    const galleryAlbumMembersCount = computed<number | null>(() => {
      if (!galleryAlbumId.value) return null;
      const found = allSpaces.value.find((s) => s.id === galleryAlbumId.value);
      return found ? found.memberCount + 1 : null;
    });

    const galleryStorageFolders = computed<GalleryStorageFolder[]>(() =>
      allResourceFolders.value.map((f) => ({
        id: f.id,
        name: f.name,
        parentId: f.parentId ?? null,
        role: f.role,
      })),
    );

    const onGallerySelectSection = (section: GallerySection | 'trash') => {
      gallerySection.value = section;
      galleryAlbumId.value = null;
      galleryPersonId.value = null;
      galleryFolderId.value = null;
      galleryYandexPath.value = null;
      galleryHighlightFolderId.value = null;
      galleryHighlightFileId.value = null;
      galleryFocusedPhoto.value = null;
      mobileSidebarOpen.value = false;
      (galleryViewRef.value as { clearPeopleSelection?: () => void } | null)?.clearPeopleSelection?.();
    };

    const onGallerySelectPerson = (personId: string) => {
      activeSection.value = { kind: 'gallery' };
      gallerySection.value = 'people';
      galleryAlbumId.value = null;
      galleryFolderId.value = null;
      galleryYandexPath.value = null;
      galleryHighlightFolderId.value = null;
      galleryHighlightFileId.value = null;
      galleryFocusedPhoto.value = null;
      galleryPersonId.value = personId;
      mobileSidebarOpen.value = false;
    };

    const onGalleryOpenTrash = () => {
      gallerySection.value = 'trash';
      galleryAlbumId.value = null;
      galleryPersonId.value = null;
      galleryFolderId.value = null;
      galleryYandexPath.value = null;
      galleryHighlightFolderId.value = null;
      galleryHighlightFileId.value = null;
      galleryFocusedPhoto.value = null;
      mobileSidebarOpen.value = false;
    };

    const onGallerySelectAlbum = (albumId: string) => {
      galleryAlbumId.value = albumId;
      galleryPersonId.value = null;
      galleryFolderId.value = null;
      galleryYandexPath.value = null;
      galleryHighlightFolderId.value = null;
      galleryHighlightFileId.value = null;
      gallerySection.value = 'library';
      galleryFocusedPhoto.value = null;
      mobileSidebarOpen.value = false;
    };

    const onGalleryClearAlbum = () => {
      galleryAlbumId.value = null;
    };

    const onGallerySelectYandex = (path: string) => {
      galleryYandexPath.value = path;
      galleryAlbumId.value = null;
      galleryPersonId.value = null;
      galleryFolderId.value = null;
      galleryHighlightFolderId.value = null;
      galleryHighlightFileId.value = null;
      gallerySection.value = 'library';
      galleryFocusedPhoto.value = null;
      mobileSidebarOpen.value = false;
    };

    const onGallerySelectYandexPath = (path: string | null) => {
      galleryYandexPath.value = path;
      if (path !== null) {
        galleryAlbumId.value = null;
        galleryFolderId.value = null;
        galleryHighlightFolderId.value = null;
        galleryHighlightFileId.value = null;
      }
      mobileSidebarOpen.value = false;
    };

    const onGallerySharePhotos = async (fileIds: string[]) => {
      if (!fileIds.length) return;
      const yandexPaths = fileIds
        .filter((id) => id.startsWith('yandex:'))
        .map((id) => normalizeYandexAlbumPath(id.slice('yandex:'.length)))
        .filter((p) => p && p !== '/');
      const qspaceIds = fileIds.filter((id) => id && !id.startsWith('yandex:'));
      if (!qspaceIds.length && !yandexPaths.length) return;
      if (qspaceIds.length + yandexPaths.length === 1) {
        if (yandexPaths.length === 1) {
          const yPath = yandexPaths[0]!;
          openUnifiedShare({
            targetType: 'yandex_ref',
            path: yPath,
            isDir: false,
            title: yPath.split('/').filter(Boolean).pop() || t('yandexDisk'),
          });
          return;
        }
        openUnifiedShare({
          targetType: 'file',
          targetId: qspaceIds[0]!,
          title: t('share'),
        });
        return;
      }
      try {
        const dateLabel = new Date().toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
          day: 'numeric',
          month: 'short',
        });
        const prefix = locale.value === 'ru' ? 'Общие фото' : 'Shared photos';
        const title = `${prefix} (${dateLabel})`;
        const created = await spacesApi.create(title, { kind: 'share_bundle', unlisted: true });
        if (yandexPaths.length === 0) {
          await spacesApi.addItems(created.id, qspaceIds);
        } else {
          await spacesApi.addItems(created.id, {
            ...(qspaceIds.length ? { fileIds: qspaceIds } : {}),
            yandexPaths,
          });
        }
        openUnifiedShare({
          targetType: 'space',
          targetId: created.id,
          title,
          tempBundleId: created.id,
        });
      } catch (err) {
        setFeedback('error', err instanceof Error && err.message ? err.message : t('spaceActionFailed'));
      }
    };

    const onGallerySelectFolder = (folderId: string) => {
      galleryFolderId.value = folderId;
      galleryAlbumId.value = null;
      galleryPersonId.value = null;
      galleryYandexPath.value = null;
      galleryHighlightFolderId.value = null;
      galleryHighlightFileId.value = null;
      gallerySection.value = 'library';
      galleryFocusedPhoto.value = null;
      mobileSidebarOpen.value = false;
    };

    const onGalleryShowFolder = (folderId: string, fileId: string) => {
      gallerySection.value = 'library';
      galleryAlbumId.value = null;
      galleryPersonId.value = null;
      galleryYandexPath.value = null;
      galleryFolderId.value = folderId;
      galleryHighlightFolderId.value = folderId === 'root' ? null : folderId;
      galleryHighlightFileId.value = fileId || null;
      if (fileId) {
        void nextTick(() => {
          (galleryViewRef.value as { focusFile?: (id: string) => void } | null)?.focusFile?.(fileId);
        });
      }
    };

    const onGallerySelectFile = (fileId: string, folderId: string | null) => {
      galleryAlbumId.value = null;
      if (fileId.startsWith('yandex:')) {
        galleryFolderId.value = null;
        galleryHighlightFolderId.value = null;
        galleryYandexPath.value = folderId || '/';
        galleryHighlightFileId.value = fileId;
      } else {
        galleryYandexPath.value = null;
        if (folderId) galleryFolderId.value = folderId;
        galleryHighlightFolderId.value = folderId;
        galleryHighlightFileId.value = fileId;
      }
      void nextTick(() => {
        (galleryViewRef.value as { focusFile?: (id: string) => void } | null)?.focusFile?.(fileId);
      });
      mobileSidebarOpen.value = false;
    };

    const onGalleryFocusPhoto = (item: PhotoFeedItem) => {
      galleryFocusedPhoto.value = item;
      if (!galleryAlbumId.value) {
        galleryHighlightFolderId.value = item.folderId ?? null;
      } else {
        galleryHighlightFolderId.value = null;
      }
      galleryHighlightFileId.value = item.fileId;
    };

    const onGalleryFolderContextMenu = (payload: { event: MouseEvent; folderId: string }) => {
      const folder = allFolderSummaries.value.find((f) => f.id === payload.folderId)
        || allResourceFolders.value.find((f) => f.id === payload.folderId);
      if (!folder) return;
      openContextMenuForItems(payload.event.clientX, payload.event.clientY, [{
        key: `folder:${folder.id}`,
        id: folder.id,
        kind: 'folder',
        name: folder.name,
      }]);
    };

    const onGalleryYandexContextMenu = (payload: { event: MouseEvent; path: string; name: string }) => {
      const yPath = normalizeYandexAlbumPath(payload.path || '/');
      const yName = payload.name || (yPath === '/' ? t('yandexDisk') : yPath.split('/').filter(Boolean).pop() || t('yandexDisk'));
      openContextMenuForItems(payload.event.clientX, payload.event.clientY, [{
        key: `yandex-folder:${yPath}`,
        id: yPath,
        kind: 'yandex-folder',
        name: yName,
      }]);
    };

    const onGalleryAlbumSourcesChanged = async (albumId: string) => {
      await loadSpaces(true);
      void refreshAlbumMemberships();
      if (spaceId.value === albumId) {
        void spaceView.value?.reload?.();
      }
      refreshGalleryView({ clearSelection: false, invalidateFolders: false });
    };

    const onGalleryDropFavorites = async (fileIds: string[]) => {
      for (const fileId of fileIds) {
        try { await photosApi.edit(fileId, { favorite: true }); } catch { /* continue */ }
      }
      if (fileIds.length) {
        setFeedback('success', `${t('explorerAddToFavorites')} (${fileIds.length})`);
        refreshGalleryView({ clearSelection: true, invalidateFolders: false });
      }
    };

    const onGalleryDropAlbum = async (albumId: string, fileIds: string[], folderIds: string[] = []) => {
      if (!fileIds.length && !folderIds.length) return;
      let added = 0;
      let failed = 0;
      let refusal: string | null = null;
      let lastErr: unknown = null;
      if (fileIds.length) {
        try {
          await spacesApi.addItems(albumId, fileIds);
          added += fileIds.length;
        } catch (err) {
          lastErr = err;
          failed += fileIds.length;
          refusal ??= hubRefusalMessage(err);
        }
      }
      for (const fId of folderIds) {
        try {
          await spacesApi.addQspaceFolder(albumId, fId);
          added += 1;
        } catch (err) {
          lastErr = err;
          failed += 1;
          refusal ??= hubRefusalMessage(err);
        }
      }
      if (added > 0) {
        if (failed > 0) setFeedback('error', spaceAddPartialText(added, failed, refusal ?? spaceAddReason(lastErr, t), t));
        else setFeedback('success', `${t('explorerAddToAlbum')} (${added})`);
        await loadSpaces(true);
        refreshGalleryView({ clearSelection: true, invalidateFolders: false });
      } else if (lastErr) {
        setFeedback('error', refusal ?? (lastErr instanceof Error && lastErr.message ? lastErr.message : t('spaceActionFailed')));
      }
    };

    const onGalleryUploadFiles = async (files: File[]) => {
      await uploadFilesToGalleryTarget(files);
    };

    const onGalleryUploadFilesToTarget = async (payload: { files: File[]; target: GalleryUploadDropTarget }) => {
      resetExternalDropzone();
      const { files, target } = payload;
      if (!files.length) return;
      if (target.kind === 'yandex') {
        await uploadToYandex(files, target.path || '/');
        refreshGalleryView({ clearSelection: false, invalidateFolders: false });
        return;
      }
      const folderId = target.folderId && target.folderId !== 'root' ? target.folderId : 'root';
      const space = writableGalleryAlbum();
      const uploadedIds = await uploadFiles(files, folderId, space);
      if (space) await addUploadedToSpace(space, uploadedIds);
      refreshGalleryView({ clearSelection: false, invalidateFolders: true });
    };

    const onGalleryDropFolder = async (
      folderId: string | null,
      fileIds: string[],
      folderIds: string[] = [],
      yandexPaths: string[] = [],
    ) => {
      const qspaceFileIds: string[] = [];
      const qspaceFolderIds: string[] = [];
      const yandexImportPaths = new Set<string>();
      for (const id of fileIds) {
        if (id.startsWith('yandex:')) {
          const p = normalizeYandexAlbumPath(id.slice('yandex:'.length));
          if (p) yandexImportPaths.add(p);
        } else if (id.startsWith('yandex-folder:')) {
          const p = normalizeYandexAlbumPath(id.slice('yandex-folder:'.length));
          if (p) yandexImportPaths.add(p);
        } else if (id) {
          qspaceFileIds.push(id);
        }
      }
      for (const fId of folderIds) {
        if (fId.startsWith('yandex-folder:')) {
          const p = normalizeYandexAlbumPath(fId.slice('yandex-folder:'.length));
          if (p) yandexImportPaths.add(p);
        } else if (fId.startsWith('yandex:')) {
          const p = normalizeYandexAlbumPath(fId.slice('yandex:'.length));
          if (p) yandexImportPaths.add(p);
        } else if (fId) {
          qspaceFolderIds.push(fId);
        }
      }
      for (const rawPath of yandexPaths) {
        if (rawPath) {
          const p = normalizeYandexAlbumPath(rawPath);
          if (p) yandexImportPaths.add(p);
        }
      }
      if (!qspaceFileIds.length && !qspaceFolderIds.length && !yandexImportPaths.size) return;
      const targetName = folderId === null
        ? t('explorerHomeFolder')
        : (allFolderSummaries.value.find((f) => f.id === folderId)?.name
          || allResourceFolders.value.find((f) => f.id === folderId)?.name
          || t('explorerHomeFolder'));
      let moved = 0;
      let lastErr: unknown = null;
      for (const fileId of qspaceFileIds) {
        try {
          await driveApi.moveFile(fileId, folderId);
          moved += 1;
        } catch (err) {
          lastErr = err;
        }
      }
      for (const fId of qspaceFolderIds) {
        if (!fId || isFolderAncestorOrSelf(fId, folderId)) continue;
        const currentFolder = allResourceFolders.value.find((f) => f.id === fId);
        if (currentFolder && (currentFolder.parentId ?? null) === folderId) continue;
        try {
          await resourceFolders.moveFolder(fId, folderId);
          moved += 1;
        } catch (err) {
          lastErr = err;
        }
      }
      if (yandexImportPaths.size > 0) {
        try {
          const imported = await yandexDisk.importToQspace([...yandexImportPaths], folderId);
          const count = (imported?.importedFiles ?? 0) + (imported?.importedFolders ?? 0);
          moved += count > 0 ? count : yandexImportPaths.size;
        } catch (err) {
          lastErr = err;
        }
      }
      if (moved > 0) {
        if (folderId) expandTree(folderId);
        const tpl = yandexImportPaths.size > 0 && !qspaceFileIds.length && !qspaceFolderIds.length
          ? t('yandexImportedToFolder')
          : t('bulkMovedTo');
        setFeedback('success', tpl.replace('{folder}', targetName).replace('{n}', String(moved)));
        refreshGalleryView({ clearSelection: true, invalidateFolders: true });
        sidebarDriveFiles.forget();
        folderFilesRefreshKey.value += 1;
        await Promise.all([load({ showLoading: false }), refreshFolderFileCounts()]);
        void loadSpaces(true);
      } else if (lastErr) {
        setFeedback('error', lastErr instanceof Error && lastErr.message ? lastErr.message : t('spaceActionFailed'));
      }
    };

    const onAppClickCapture = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-account-menu-trigger]')) closeControlMenusForAccount();
    };

    const onAppKeydownCapture = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === 'ArrowDown' && target?.closest('[data-account-menu-trigger]')) {
        closeControlMenusForAccount();
      }
    };

    const formatDate = (d: string) => new Date(d).toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });

    // The compact mobile list row uses a relative timestamp ("12 min ago",
    // "Yesterday · 18:42") instead of formatDate's always-absolute one.
    const formatCardDateMobile = (d: string) => formatRelativeDate(d, locale.value);


    const folderSearchPlaceholder = computed(() => {
      const kind = activeSection.value.kind;
      if (kind === 'folder' && activeFolder.value) {
        return `${t('searchInFolder')} ${activeFolder.value.name}…`;
      }
      if (kind === 'home') {
        return `${t('searchInFolder')} ${t('explorerHomeFolder')}…`;
      }
      if (kind === 'space' && activeSpace.value) {
        return `${t('searchInFolder')} ${activeSpace.value.name}…`;
      }
      if (kind === 'yandex') {
        const path = activeSection.value.path || '/';
        const scope = path !== '/'
          ? (path.split('/').filter(Boolean).pop() || t('yandexDisk'))
          : (locale.value === 'ru' ? 'Яндекс Диске' : 'Yandex Disk');
        return `${t('searchInFolder')} ${scope}…`;
      }
      if (kind === 'shared') {
        return `${t('searchInFolder')} ${t('sharedWithMe')}…`;
      }
      if (kind === 'public') {
        return `${t('searchInFolder')} ${t('public')}…`;
      }
      if (kind === 'recent') {
        return locale.value === 'ru' ? 'Поиск на Главной…' : 'Search Home…';
      }
      return locale.value === 'ru' ? 'Поиск…' : 'Search…';
    });

    const renamingId = ref('');

    const startRename = (id: string) => {
      renamingId.value = id;
    };

    const finishRename = async (e: Event, c: CanvasRecord) => {
      const newTitle = (e.target as HTMLInputElement).value.trim();
      renamingId.value = '';
      if (newTitle && newTitle !== c.title) {
        const updated = await runAction('rename-canvas', () => canvas.update(c.id, { title: newTitle }), t('canvasRenamed'));
        if (!updated) return;
        applyCanvasUpdate(updated);
      }
    };

    /**
     * Recents follow you between devices: a resource opened on the web shows
     * up here as soon as this dashboard is looked at again - the tab regains
     * focus, or the Android app comes back to the foreground (the dashboard
     * stays mounted in the background, so mounting alone is not enough).
     */
    const onDashboardVisible = () => {
      if (document.visibilityState === 'visible') void loadRecentResources();
    };
    let appStateListener: PluginListenerHandle | null = null;
    let dashboardUnmounted = false;

    const restoreDashboardReturnOrigin = () => {
      if (!isLoggedIn) return;
      const origin = consumeDashboardReturnOrigin();
      if (!origin) return;
      if (origin.mode === 'media' || origin.section.kind === 'gallery') {
        if (origin.gallerySection) {
          gallerySection.value = origin.gallerySection as GallerySection | 'trash';
        }
        galleryAlbumId.value = origin.galleryAlbumId ?? null;
        galleryFolderId.value = origin.galleryFolderId ?? null;
        selectDashboardSection({ kind: 'gallery' }, { replaceUrl: true });
        return;
      }
      selectDashboardSection(origin.section, { replaceUrl: true });
    };

    // Resolve cached folders + initial hierarchical route synchronously in setup()
    // so mounting/remounting on /files/... never renders an intermediate `Главная` frame.
    const initialCached = restoreDashboardCache();
    const initialSetupPath = currentRoutePath();
    const initialSetupParsed = isLoggedIn ? parseExplorerPath(initialSetupPath) : null;
    if (initialSetupParsed && initialSetupPath !== '/home') {
      const initialOutcome = applyHierarchicalRouteSync(initialSetupPath);
      if (initialOutcome === 'pending' && initialSetupParsed.namespace === 'files') {
        activeSection.value = { kind: 'home' };
      }
    }

    onMounted(() => {
      void loadRecentResources();
      // The role is stored at sign-in; one given or taken since shows now.
      void refreshCurrentUserRole().then((changed) => { if (changed) admin.value = isAdmin(); });
      document.addEventListener('visibilitychange', onDashboardVisible);
      if (Capacitor.isNativePlatform()) {
        void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) void loadRecentResources();
        }).then((handle) => {
          if (dashboardUnmounted) void handle.remove();
          else appStateListener = handle;
        });
      }
      const cached = initialCached.found ? initialCached : restoreDashboardCache();
      // Even a fresh native snapshot is refreshed quietly, so moving a
      // document between a dashboard visit and a return can never hide it.
      void load({ showLoading: !cached.found });
      const handledYandexReturn = takeYandexReturn();
      const handledAddressSection = takeAddressSection();
      const initialPath = currentRoutePath();
      const hasHierarchicalInitialPath = Boolean(parseExplorerPath(initialPath));
      if (handledYandexReturn || handledAddressSection) {
        clearDashboardReturnOrigin();
      } else if (hasHierarchicalInitialPath && initialPath !== '/home') {
        clearDashboardReturnOrigin();
        if (pendingHierarchicalPath || activeSection.value.kind === 'recent') {
          void applyHierarchicalRoute(initialPath);
        }
      } else if (!props.linkShare) {
        restoreDashboardReturnOrigin();
      }
      window.addEventListener('resize', refreshOverflowIndicators);
      refreshOverflowIndicators();
    });

    watch(
      () => router.currentRoute?.value?.query,
      (query, previous) => {
        if (takeAddressSection()) {
          clearDashboardReturnOrigin();
        } else if (publicPageEnabled && isLoggedIn && previous?.section === 'public'
          && !query?.section && activeSection.value.kind === 'public') {
          selectDashboardSection({ kind: 'recent' });
        }
      },
    );
    watch(
      () => currentRoutePath(),
      (nextPath) => {
        if (!isLoggedIn || !nextPath || nextPath === lastSyncedRoutePath) return;
        if (parseExplorerPath(nextPath)) {
          const outcome = applyHierarchicalRouteSync(nextPath);
          if (outcome === 'pending' && !loading.value) {
            void applyHierarchicalRoute(nextPath, { allowHubLookup: true });
          }
        }
      },
      { flush: 'sync' },
    );
    watch(
      () => [allResourceFolders.value.length, allSpaces.value.length, spaceId.value ? spaceSourcesOf(spaceId.value) : null] as const,
      () => {
        const waiting = takePendingPath();
        if (waiting) void applyHierarchicalRoute(waiting);
      },
    );
    onBeforeUnmount(() => {
      dashboardUnmounted = true;
      document.removeEventListener('visibilitychange', onDashboardVisible);
      void appStateListener?.remove();
      appStateListener = null;
      window.removeEventListener('resize', refreshOverflowIndicators);
    });

    const modalContext = {
      t,
      isBusy,
      actionLabel,
      MAX_DESCRIPTION_LENGTH,
      tagSheetOpen,
      closeTagSheet,
      allTagNames,
      tagSheetDraft,
      toggleDraftTag,
      resetTagSheetDraft,
      applyTagSheet,
      folderModal,
      closeFolderModal,
      folderModalMoves,
      folderOptions,
      canSaveFolderModal,
      saveFolderModal,
      canBulkMoveToYandex,
      switchBulkMoveToYandex,
      subfolderModal,
      closeSubfolderModal,
      saveSubfolderModal,
      folderParentModal,
      folderParentOptions,
      closeFolderParentModal,
      saveFolderParentModal,
      descriptionModal,
      closeDescriptionModal,
      saveDescriptionModal,
      renameFolderModal,
      closeRenameFolderModal,
      saveRenameFolderModal,
      tagsModal,
      tagSuggestions,
      addSuggestedTag,
      tagColors,
      removeTag,
      addTag,
      closeTagsModal,
      saveTagsModal,
      transferModal,
      closeTransferModal,
      saveTransferModal,
    };

    return {
      modalContext,
      yandexView,
      yandexPicker,
      yandexCtxFileInput,
      yandexRefreshKey,
      yandexConnected,
      yandexPath,
      yandexMove,
      yandexTransferModal,
      yandexExportModal,
      openYandexTransferModal,
      closeYandexTransferModal,
      switchYandexTransferToYandex,
      confirmYandexTransferToQspace,
      openDirectYandexMove,
      exportToYandex,
      openYandexExportPicker,
      closeYandexExportPicker,
      confirmYandexExport,
      onDrivePhotosMoveYandexItems,
      yandexFiles,
      openYandexPath,
      openYandexMove,
      confirmYandexMove,
      downloadYandexFile,
      openYandexSidebarFile,
      openYandexImage,
      openDriveImage,
      openYandexMarkdown,
      openDriveMarkdown,
      openSpaceMarkdown,
      favoriteDisplayName,
      isMarkdownFavorite,
      mediaViewer,
      folderDrivePreviews,
      spaceView,
      spaceId,
      spaceFeedItems,
      activeSpace,
      canBulkMove,
      createSpace,
      openSpaceResource,
      leaveSpaceSection,
      onTrashRestored,
      hideFromPublic,
      currentUser,
      uploadToYandex,
      setFeedback,
      selectedSize,
      formatFileSize,
      admin,
      t,
      isLoggedIn,
      loading,
      isRefreshing,
      recentResources,
      visibleRecent,
      recentTotal,
      recentShowAllAvailable,
      recentExpanded,
      toggleRecentExpanded,
      recentViewMode,
      setRecentViewMode,
      openRecentResource,
      openSidebarFile,
      rememberRecentResource,
      formatRecentOpenedAt,
      tagFilterList,
      activeFolderBody,
      hasTagOverflow,
      dashboardViewRoot,
      dashboardMain,
      isAndroidApp,
      hasMobileTabbar,
      isPhoneWeb,
      isNativeDashboard,
      dashboardPullDistance,
      DASHBOARD_PULL_THRESHOLD,
      onDashboardPullStart,
      onDashboardPullMove,
      onDashboardPullEnd,
      resetDashboardPull,
      sharedFiltered,
      publicFiltered,
      publicAnyOwner,
      publicOwnerFilter,
      PUBLIC_OWNER_FILTERS,
      PUBLIC_OWNER_FILTER_LABELS,
      allTagNames,
      isTagSelected,
      toggleSelectedTag,
      clearSelectedTags,
      tagFilterMobileEl,
      tagMeasureEl,
      tagMeasureAllEl,
      tagMeasureMoreEl,
      tagMeasureClearEl,
      tagsInPriorityOrder,
      visibleMobileTags,
      mobileTagOverflowCount,
      recomputeMobileTagFit,
      tagSheetOpen,
      tagSheetDraft,
      openTagSheet,
      closeTagSheet,
      toggleDraftTag,
      resetTagSheetDraft,
      applyTagSheet,
      toggleMobileSortMenu,
      selectSortMode,
      onExplorerTableSort,
      folderSearchPlaceholder,
      formatCardDateMobile,
      folderOptions,
      folderNames,
      searchQuery,
      selectedTags,
      contentFilter,
      contentTypes,
      typePasses,
      toggleToolbarMenu,
      clearTypeAndTagFilters,
      sortMode,
      sortSyncSeq,
      folderSortChosen,
      folderAccent,
      fileAccent,
      isMobileHeadroom,
      feedback,
      isBusy,
      canSaveFolderModal,
      actionLabel,
      openMenuCanvasId,
      openControlMenu,
      closeControlMenusForAccount,
      activeSection,
      locale,
      sidebarWidthState,
      sidebarCollapsed,
      sidebarMode,
      mobileTabActivity,
      showSidebarExpand,
      onExpandSidebar,
      mobileTileCols,
      desktopTileCols,
      explorerGridPinchEnabled,
      explorerGridDensityStyle,
      filesPinchHudVisible,
      filesPinchHudLabel,
      drawerSwipe,
      onSidebarCollapseButton,
      onSwitchSidebarMode,
      devicesOnlineCount,
      devicesPaired,
      s2ScopeMode,
      s2TypeFilter,
      s2ScopeLabel,
      s2SearchFolders,
      s2SearchAlbums,
      s2SearchItems,
      onSearchSelectFolder,
      onSearchSelectAlbum,
      onSearchOpenItem,
      onSearchSelectTag,
      showScopedSearchEverywhereCta,
      desktopTabsEnabled,
      showFolderFab,
      galleryUploadPickerOpen,
      galleryFabUploadInput,
      onExplorerFabClick,
      onGalleryUploadFolderConfirmed,
      onGalleryFabUploadInputChange,
      onGalleryUploadFilesToTarget,
      onYandexShareItems,
      addDialogTargetFolderName,
      explorerViewMode,
      setExplorerViewMode,
      albumViewMode,
      setAlbumViewMode,
      sidebarRef,
      headroomBarRef,
      headroomHidden,
      headroomElevated,
      onDashboardMainScroll,
      headroomViewToggleMode,
      activeSpaceFolderId,
      activeSpaceYandexSourceId,
      activeSpaceYandexSubpath,
      onNavigateSpaceFolder,
      onSelectActivity,
      onToggleMobileDrawer,
      onSidebarCollapsedChange,
      favoriteTiles,
      openFavoriteTile,
      onFavoriteTileClick,
      onFavoriteTileDblClick,
      onRecentFolderTileClick,
      onRecentFolderTileDblClick,
      onSpaceTileClick,
      onSpaceTileDblClick,
      showMobileSelectionBar,
      selectionBarCanMove,
      selectionBarCanAddToAlbum,
      onSelectionBarShare,
      homeRootSubfolders,
      homeRootItems,
      homeRootDriveFiles,
      homeRootFileCount,
      homeRootEmpty,
      homeRootTableRows,
      activeFolderTableRows,
      recentTableRows,
      sharedTableRows,
      interactiveTableRows,
      publicTableRows,
      openExplorerTableRow,
      albumMemberships,
      refreshAlbumMemberships,
      onOpenAlbumByIdOrName,
      searchSelectedTypes,
      explorerTypeOptions,
      facetTagOptions,
      facetCurrentScopeCount,
      facetGlobalScopeCount,
      facetResultsCount,
      facetRemoteLoading,
      facetGetFolderPath,
      onHeadroomClickCapture,
      rawFolderDriveFiles,
      rawHomeRootDriveFiles,
      activeFolderFilteredDriveFiles,
      homeRootFilteredDriveFiles,
      searchEverywhereCtaLabel,
      onUpdateSearchSelectedTypes,
      onUpdateSearchSelectedTags,
      unifiedMoveModal,
      unifiedMoveFolderNodes,
      unifiedMoveDisabledFolderIds,
      unifiedMoveDisabledYandexPaths,
      openUnifiedMoveModal,
      closeUnifiedMoveModal,
      openUnifiedMoveForYandex,
      onYandexImportToQspace,
      openUnifiedMoveForKeys,
      onSpaceMoveKeys,
      onYandexUnifiedMove,
      onDrivePhotosMoveItems,
      confirmUnifiedMoveToQspace,
      confirmUnifiedMoveToYandex,
      multiselectBar,
      multiselectPulseToken,
      selectionDockOpen,
      onShowMultiselectBar,
      onCloseMultiselectBar,
      multiselectItems,
      selectedAccessItem,
      multiselectCanMove,
      multiselectCanAlbum,
      multiselectCanRemoveFromAlbum,
      multiselectCanShare,
      multiselectCanFavorite,
      multiselectAllFavorite,
      multiselectCanDownload,
      multiselectCanDelete,
      multiselectAlbums,
      onMultiselectMove,
      onMultiselectAddToAlbum,
      onMultiselectRemoveFromAlbum,
      onMultiselectShare,
      onMultiselectToggleFavorite,
      onMultiselectDownload,
      onMultiselectDelete,
      highlightedWorkspaceFolderId,
      highlightedWorkspaceYandexPath,
      spacesOverviewRef,
      feedFacets,
      spacesLayout,
      spaceResourceTags,
      spaceInfoRefreshToken,
      setSpacesLayout,
      homePreviews,
      homeCoversOf,
      folderCovers,
      joinFacts,
      shortDate,
      countLabel,
      onFeedFacets,
      onToggleFeedFacet,
      onResetSearchFilters,
      hasFeedSortBar,
      unifiedShare,
      openUnifiedShare,
      openAlbumShareById,
      openResourceShareModal,
      onUnifiedShareChanged,
      onUnifiedShareSavedAsAlbum,
      onCloseUnifiedShare,
      wishlistShare,
      onDropGroupToFolder,
      onDropGroupToAlbum,
      onDropGroupToYandex,
      onDropExternalFilesToFolder,
      onDropExternalFilesToYandex,
      recentFolderDropTargetId,
      onRecentFolderDragOver,
      onRecentFolderDragLeave,
      onRecentFolderDrop,
      buildGroupDragEntriesForKeys,
      propertiesFile,
      resolveDriveFilePath,
      explorerCtxMenu,
      contextMenuAlbums,
      contextMenuCanAlbum,
      ctxCanImportToQspace,
      ctxCanExportToYandex,
      onTableRowContextMenu,
      onGridItemContextMenu,
      onGridDriveFileContextMenu,
      onGridFolderContextMenu,
      onSpaceTileContextMenu,
      spaceInfoBar,
      phoneViewInMenu,
      spacesMineOnly,
      spaceTopActions,
      setSpaceTopActions,
      yandexTopCenter,
      setYandexTopCenter,
      openTopMore,
      topViewGroups,
      onPickTopView,
      closeExplorerCtxMenu,
      onFavoriteTileContextMenu,
      onEmptyAreaContextMenu,
      onDashboardMainContextMenu,
      onCtxMenuEmptyCreateFolder,
      onCtxMenuEmptyAdd,
      onCtxMenuEmptyRefresh,
      onTreeContextMenu,
      onCtxMenuOpen,
      onCtxMenuOpenNewTab,
      qspaceCreateOptions,
      yandexCreateOptions,
      archiveFileOf,
      onCtxMenuCreateItem,
      onCtxMenuShare,
      onCtxMenuAddToAlbum,
      onCtxMenuToggleFavorite,
      onCtxImportYandexToQspace,
      onCtxMenuMove,
      onCtxMenuMoveUnified,
      onCtxExportToYandex,
      onYandexCtxFilesPicked,
      onCtxMenuRename,
      onCtxMenuDownload,
      onCtxMenuProperties,
      onCtxMenuDelete,
      shareSelectedGroup,
      openAddSelectionToAlbum,
      galleryViewRef,
      gallerySidebarRef,
      galleryRefreshKey,
      gallerySection,
      galleryAlbumId,
      galleryAlbumMembersCount,
      gallerySidebarCounts,
      galleryFolderId,
      galleryPersonId,
      galleryYandexPath,
      activeAlbumRelatedFolderIds,
      activeAlbumRelatedYandexPaths,
      galleryHighlightFolderId,
      galleryHighlightFileId,
      galleryStorageFolders,
      onGallerySelectSection,
      onGallerySelectPerson,
      onGalleryOpenTrash,
      onGallerySelectAlbum,
      onGalleryClearAlbum,
      onGallerySelectYandex,
      onGallerySelectYandexPath,
      onGallerySharePhotos,
      onGallerySelectFolder,
      onGalleryShowFolder,
      onGallerySelectFile,
      onGalleryFocusPhoto,
      onGalleryFolderContextMenu,
      onGalleryYandexContextMenu,
      onGalleryAlbumSourcesChanged,
      onWorkspaceSelectionChange,
      onYandexDiskChanged,
      showPublicSection,
      disabledCreateItems,
      openYandexAddDialog,
      onGalleryDropFavorites,
      onGalleryDropAlbum,
      onGalleryDropFolder,
      onGalleryUploadFiles,
      mediaViewerCurrent,
      mediaViewerCanFavorite,
      mediaViewerCanShare,
      mediaViewerCanDelete,
      mediaViewerCanInfo,
      openSpaceMedia,
      onMediaViewerPrev,
      onMediaViewerNext,
      onMediaViewerJump,
      onMediaViewerToggleFavorite,
      onMediaViewerPanelChanged,
      onMediaViewerShare,
      onMediaViewerSelectTag,
      onMediaViewerTransferToQspace,
      onMediaViewerDelete,
      onDashboardMainPointerDown,
      mobileSidebarOpen,
      sidebarFolders,
      sidebarAllFolders,
      selectDashboardSection,
      onSidebarSelect,
      toggleSidebarWidth,
      openMobileSidebar,
      closeMobileSidebar,
      onAppClickCapture,
      onAppKeydownCapture,
      draggingResourceId,
      draggingResourceType,
      dragTargetFolder,
      draggingResourceFolderId,
      folderDragId,
      folderDragOverId,
      tagColors,
      tagSuggestions,
      isOwnedResource,
      folderModal,
      renameFolderModal,
      tagsModal,
      transferModal,
      folderSummaries,
      activeFolder,
      selectedFolderId,
      activeFolderFileCount,
      incomingRequests,
      createCanvas,
      createHtmlDocument,
      createTextDocument,
      createInteractiveTemplate,
      importCharacter,
      interactiveTemplateTypeLabel,
      templatePickerOpen,
      openInteractiveTemplatePicker,
      closeInteractiveTemplatePicker,
      interactiveTemplateItems,
      visibleInteractiveTemplateItems,
      openInteractiveTemplate,
      deleteInteractiveTemplate,
      load,
      openCreateGroupModal,
      openMoveFolderModal,
      publicPageEnabled,
      teamBannersEnabled: import.meta.env.VITE_QSPACE_TEAM_BANNERS_ENABLED === '1',
      isHomeFeed,
      showSharedMountsFeed,
      winterVisible,
      feedItems,
      feedLimit,
      feedColumns,
      dashboardShell,
      navDirection,
      uploads,
      uploadPanelOpen,
      uploadSummary,
      clearFinishedUploads,
      cancelUpload,
      isExternalDraggingOver,
      externalDropLabel,
      onExternalDragEnter,
      onExternalDragOver,
      onExternalDragLeave,
      onExternalDrop,
      folderDriveFiles,
      bulkDeleteCount,
      addDialog,
      openAddDialog,
      closeAddDialog,
      onAddCreate,
      onAddCreateTemplate,
      onAddImportCharacter,
      onAddCreateFolder,
      onAddCreateAlbum,
      onAddImport,
      folderFilesRefreshKey,
      accessRevision,
      journalActive,
      transferStatusText,
      transferStatusPercent,
      marquee,
      startMarquee,
      recentRefreshFailed,
      recentResourceHistory,
      retryRecent,
      folderModalMoves,
      selectedKeys,
      isSelected,
      selectionKey,
      bulkDeletable,
      allOnScreenSelected,
      clearSelection,
      toggleSelected,
      selectAllOnScreen,
      cancelLongPress,
      onSelectionClickCapture,
      openBulkMoveModal,
      bulkDownload,
      downloadStatus,
      bulkDelete,
      publicOwnerFilterEl,
      openAddFromTile,
      activeFolderEmpty,
      isFeedSectionExpanded,
      toggleFeedSectionExpanded,
      resetFilters,
      hasActiveFilter,
      feedNavSections,
      allSpaces,
      spaceTiles,
      yandexStatus,
      yandexRootCount,
      yandexAccountLabel,
      showYandexSpaceTile,
      activeFeedSection,
      scrollToFeedSection,
      newItemFolderId,
      newItemFolderOptions,
      folderParentModal,
      folderParentOptions,
      openFolderParentModal,
      closeFolderParentModal,
      saveFolderParentModal,
      recentFolderPath,
      cardFolderPath,
      folderPathById,
      goToParentFolder,
      canGoBack,
      goBack,
      openMoveHtmlFolderModal,
      openMoveInteractiveTemplateFolderModal,
      openMoveResourceFolderModal,
      expandedTreeIds,
      isTreeExpanded,
      toggleTreeExpanded,
      activeSubfolders,
      recentFolderTiles,
      sharedFolderTiles,
      restoreSelectedFolder,
      subfolderModal,
      openSubfolderModal,
      closeSubfolderModal,
      saveSubfolderModal,
      descriptionModal,
      cardMenuStyle,
      onFolderBodyScroll,
      openDescriptionModal,
      closeDescriptionModal,
      saveDescriptionModal,
      MAX_DESCRIPTION_LENGTH,
      openMoveTextDocumentFolderModal,
      saveFolderModal,
      closeFolderModal,
      startCanvasDrag,
      startResourceMouseDrag,
      startResourceTouchDrag,
      endResourceDrag,
      onFolderDragLeave,
      onFolderDragStart,
      onFolderDragEnd,
      onFolderDragEnter,
      onFolderDragOverEvent,
      onFolderDrop,
      onSidebarFolderDragStart,
      onSidebarFolderDragEnter,
      onSidebarFolderDragOver,
      onSidebarFolderDragLeave,
      onSidebarFolderDrop,
      dropResourceToFolder,
      canDropToFolder,
      openRenameFolderModal,
      closeRenameFolderModal,
      saveRenameFolderModal,
      deleteFolder,
      openFolderShareModal,
      deleteHtmlDocument,
      deleteTextDocument,
      openHtmlDocument,
      openHtmlDocumentFromCard,
      openTextDocument,
      openTextDocumentFromCard,
      openTagsModal,
      closeTagsModal,
      addTag,
      addSuggestedTag,
      removeTag,
      saveTagsModal,
      openTransferModal,
      closeTransferModal,
      saveTransferModal,
      toggleFolderOpen,
      isFolderOpen,
      selectFolder,
      isTechnicalFolder,
      isFolderWritable,
      toggleCardMenu,
      resourceActions,
      handleResourceAction,
      closeCardMenu,
      toggleFolderMenu,
      openCanvas,
      openCanvasFromCard,
      duplicateCanvas,
      duplicateHtmlDocument,
      duplicateTextDocument,
      deleteCanvas,
      togglePinned,
      formatDate,
      renamingId,
      startRename,
      finishRename,
      resolveAccessRequest,
    };
  },
});
</script>

<style scoped>
.explorer-sel-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font: inherit;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  flex: none;
}

.headroom-space-filter-btn {
  position: relative;
}
.headroom-space-filter-btn.active {
  border-color: var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
}

.headroom-share-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}

.headroom-actions-trigger {
  font-size: 16px;
  line-height: 1;
}

.headroom-action-popover {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  min-width: 196px;
}

@media (max-width: 768px), (pointer: coarse) {
  .headroom-actions-trigger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    width: 44px;
    height: 44px;
    border-radius: 999px;
  }
  .headroom-share-btn span {
    display: none;
  }
}
</style>

<style>
/* Shared floating bottom Liquid Glass status pill ("Обновляем список…"),
   positioned above .explorer-mobile-tabbar on mobile and bottom-center on desktop.
   Unscoped so DrivePhotos.vue and Explorer share the exact same class & geometry. */
.q-bottom-updating-pill {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  z-index: 85;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-tint, color-mix(in srgb, var(--ui-surface-elevated, #181c24) 86%, transparent));
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22), inset 0 1px 0 var(--ui-glass-highlight, rgba(255, 255, 255, 0.14));
  color: var(--ui-text, var(--ui-text-secondary));
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  transition: bottom 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.q-bottom-updating-spinner {
  width: 13px;
  height: 13px;
  border-radius: 999px;
  border: 2px solid color-mix(in srgb, currentColor 28%, transparent);
  border-top-color: currentColor;
  animation: q-bottom-updating-spin 0.75s linear infinite;
  flex: none;
}

@keyframes q-bottom-updating-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 768px), (pointer: coarse) {
  .q-bottom-updating-pill {
    bottom: calc(68px + env(safe-area-inset-bottom, 0px));
  }
  .q-bottom-updating-pill.is-above-selection,
  .dashboard-selecting .q-bottom-updating-pill {
    bottom: calc(128px + env(safe-area-inset-bottom, 0px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .q-bottom-updating-pill {
    transition: none;
  }
}
</style>
