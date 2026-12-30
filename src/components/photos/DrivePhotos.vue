<template>
  <section
    ref="rootEl"
    class="drive-photos"
    :class="{ 'has-filters-strip': hasActiveFiltersStrip }"
    :style="{ '--dp-strip-h': filtersStripHeightCss }"
    data-drive-photos
    @keydown="onRootKeydown"
  >
    <!-- macOS Photos Topbar (NO < ↑ arrows) -->
    <header
      class="dp-top"
      :class="{
        'is-hidden': isTopChromeHidden,
        'is-mobile-search-expanded': mobileSearchExpanded,
        'is-mobile-album-top': Boolean(isMobileTopbar && effectiveAlbumId),
        'has-scope-crumb': Boolean(effectiveAlbumId || isYandexMode || searchActive),
      }"
      data-testid="gallery-topbar"
      @pointerdown="revealTopChrome"
      @click="revealTopChrome"
    >
      <div class="dp-top-left m-capsule">
        <button
          v-if="showSidebarExpand"
          type="button"
          class="dp-icon-btn sb-expand-btn"
          data-sidebar-expand-btn
          :aria-label="labelWithUnread(t('openNavigation'))"
          :title="t('openNavigation')"
          @click="emit('expand-sidebar')"
        >
          <Menu v-if="isMobileTopbar" :size="18" aria-hidden="true" />
          <PanelLeft v-else :size="16" aria-hidden="true" />
          <span v-if="hasUnread" class="unread-dot" aria-hidden="true" data-unread-dot></span>
        </button>

        <button
          v-if="effectiveAlbumId && isMobileTopbar"
          type="button"
          class="dp-icon-btn dp-album-back-btn"
          data-testid="gallery-album-back"
          :aria-label="t('galleryBack')"
          :title="t('galleryBack')"
          @click="clearAlbumFilter()"
        >
          <ArrowLeft :size="18" aria-hidden="true" />
        </button>

        <!-- A computer leaves the Space the way it leaves a folder of the files page: back and up. -->
        <template v-if="effectiveAlbumId && !isMobileTopbar">
          <button type="button" class="dp-icon-btn dp-nav-btn" :aria-label="t('back')" :title="t('back')" :disabled="!canGoBack" data-nav-back @click="goBack()">
            <ArrowLeft :size="16" aria-hidden="true" />
          </button>
          <button type="button" class="dp-icon-btn dp-nav-btn" :aria-label="t('galleryUp')" :title="t('galleryUp')" data-nav-up @click="clearAlbumFilter()">
            <ArrowUp :size="16" aria-hidden="true" />
          </button>
        </template>

        <ExplorerInlineSearch
          v-if="activeSection !== 'people'"
          ref="inlineSearchRef"
          v-model="query"
          v-model:scope-mode="searchScopeMode"
          v-model:type-filter="searchTypeFilter"
          v-model:mobile-expanded="mobileSearchExpanded"
          :type-options="galleryTypeOptions"
          :tag-options="galleryTagOptions"
          :people-options="(showPeopleGrid || isPersonPage) ? [] : searchPeopleOptions"
          :selected-people="(showPeopleGrid || isPersonPage) ? [] : selectedPeople"
          :selected-tags="searchSelectedTags"
          :total-matched-count="searchActive ? scopedSearchItems.length : scopedCandidateMediaItems.length"
          :placeholder="showPeopleGrid ? t('galleryPeopleSearchPlaceholder') : ''"
          in-gallery
          :scope-label="scopeLabel"
          :albums="inlineSearchAlbums"
          :folders="inlineSearchFolders"
          :items="inlineSearchItems"
          :loading="searchLoading"
          @update:selected-tags="onUpdateSearchSelectedTags"
          @toggle-person="toggleFilterPerson"
          @select-album="onOpenAlbum"
          @select-folder="onSearchSelectFolder"
          @open-item="onSearchOpenItem"
          @submit="runSearchNow"
          @reset-filters="onGalleryStripResetAll"
        />

        <button
          v-if="isYandexMode"
          type="button"
          class="dp-crumb-pill"
          data-testid="gallery-yandex-crumb"
          @click="clearYandexPath"
        >
          <ChevronLeft :size="14" aria-hidden="true" />
          <span>{{ yandexScopeName }}</span>
        </button>
      </div>

      <div v-if="!(isMobileTopbar && effectiveAlbumId)" class="dp-top-center">
        <div
          v-if="showPeopleGrid && facesEnabled"
          class="dp-seg-center"
          role="group"
          :aria-label="t('galleryPeople')"
          data-testid="people-scope-seg"
        >
          <button
            type="button"
            class="dp-seg-btn"
            :class="{ active: peopleScope === 'all' }"
            :aria-pressed="peopleScope === 'all'"
            data-people-scope="all"
            @click="peopleScope = 'all'"
          >
            {{ t('galleryPeopleScopeAll') }}
          </button>
          <button
            type="button"
            class="dp-seg-btn"
            :class="{ active: peopleScope === 'mine' }"
            :aria-pressed="peopleScope === 'mine'"
            data-people-scope="mine"
            @click="peopleScope = 'mine'"
          >
            {{ t('galleryPeopleScopeMine') }}
          </button>
        </div>
        <div v-else-if="showPeopleGrid" class="dp-people-title" data-testid="people-topbar-title">
          {{ t('galleryPeople') }}
        </div>
        <div v-else-if="activeSection === 'trash'" class="dp-people-title" data-testid="trash-topbar-title">
          {{ t('galleryDeleted') }}
        </div>
        <div
          v-else
          class="dp-seg-center"
          role="group"
          :aria-label="t('photosGroupBy')"
          data-testid="period-segmented"
        >
          <button
            v-for="p in PERIOD_CONTROLS"
            :key="p.period"
            type="button"
            class="dp-seg-btn"
            :class="{ active: view.state.value.period === p.period }"
            :aria-pressed="view.state.value.period === p.period"
            :data-testid="`period-${p.period}`"
            @click="selectPeriod(p.period)"
          >
            {{ t(p.label) }}
          </button>
        </div>
      </div>

      <div class="dp-top-right">
        <template v-if="!showPeopleGrid && activeSection !== 'trash'">
          <button
            v-if="!(isMobileTopbar && (effectiveAlbumId || isPersonPage))"
            type="button"
            class="dp-icon-pill"
            :class="{ active: prefs.galleryAspectMode.value === 'ratio' }"
            :title="aspectToggleLabel"
            :aria-label="aspectToggleLabel"
            :aria-pressed="prefs.galleryAspectMode.value === 'ratio'"
            data-testid="aspect-toggle"
            @click="prefs.toggleGalleryAspectMode()"
          >
            <LayoutGrid v-if="prefs.galleryAspectMode.value === 'square'" :size="17" aria-hidden="true" />
            <RectangleHorizontal v-else :size="17" aria-hidden="true" />
          </button>

          <div class="dp-zoom-wrap" :title="t('galleryZoomSlider')">
            <button
              type="button"
              class="dp-zoom-step"
              :aria-label="t('galleryZoomOut')"
              data-testid="zoom-out"
              @click="stepZoom(-24)"
            >
              −
            </button>
            <input
              type="range"
              class="dp-zoom-slider"
              :min="effectiveTileMinH"
              :max="GALLERY_TILE_MAX_H"
              :value="zoomSliderValue"
              :aria-label="t('galleryZoomSlider')"
              data-testid="zoom-slider"
              @input="onZoomInput"
            />
            <button
              type="button"
              class="dp-zoom-step"
              :aria-label="t('galleryZoomIn')"
              data-testid="zoom-in"
              @click="stepZoom(24)"
            >
              +
            </button>
          </div>
        </template>
        <!-- The open Space's or Person's buttons come here from SpaceInfoBar / GalleryPersonHero, as on the files page. -->
        <div v-if="effectiveAlbumId || isPersonPage" ref="spaceTopActions" class="space-top-actions" data-gallery-space-actions></div>
        <button
          v-if="effectiveAlbumId && isMobileTopbar"
          ref="moreBtnEl"
          type="button"
          class="dp-icon-btn"
          data-gallery-space-more
          aria-haspopup="menu"
          :aria-expanded="Boolean(moreAt)"
          :aria-label="t('spaceActionsMenu')"
          :title="t('spaceActionsMenu')"
          @click.stop="toggleMore"
        >
          <Ellipsis :size="19" aria-hidden="true" />
        </button>
      </div>
      <div class="headroom-snow dp-top-snow" data-winter-snowdrift="bottom" aria-hidden="true"></div>
      <WinterGarland v-if="winterVisible && !isTopChromeHidden" class="headroom-garland dp-top-garland" header />
    </header>

    <div
      ref="filtersStripSlotEl"
      class="dp-filters-strip-slot"
      :class="{ 'is-hidden': isTopChromeHidden, 'is-empty': !hasActiveFiltersStrip }"
      @pointerdown="revealTopChrome"
    >
      <slot
        name="filters-strip"
        :chips="galleryStripChips"
        :types="galleryStripTypes"
        :tags="searchSelectedTags"
        :scope-label="scopeLabel"
        :scope-mode="searchScopeMode"
        :can-scope-current="Boolean(scopeLabel)"
        :search-active="searchActive"
        :global-scope-label="t('galleryLibrary')"
        :results-count="searchActive ? scopedSearchItems.length : null"
        :favorites="galleryStripFavorites"
        :remove-chip="onGalleryStripRemoveChip"
        :remove-type="onGalleryStripRemoveType"
        :remove-tag="onGalleryStripRemoveTag"
        :remove-scope="onGalleryStripRemoveScope"
        :set-scope-mode="onGalleryStripSetScopeMode"
        :remove-favorites="onGalleryStripRemoveFavorites"
        :reset-all="onGalleryStripResetAll"
      >
        <ActiveFiltersStrip
          :chips="galleryStripChips"
          :types="galleryStripTypes"
          :tags="searchSelectedTags"
          :scope-label="scopeLabel"
          :scope-mode="searchScopeMode"
          :can-scope-current="Boolean(scopeLabel)"
          :search-active="searchActive"
          :global-scope-label="t('galleryLibrary')"
          :results-count="searchActive ? scopedSearchItems.length : null"
          :favorites="galleryStripFavorites"
          @remove-chip="onGalleryStripRemoveChip"
          @remove-type="onGalleryStripRemoveType"
          @remove-tag="onGalleryStripRemoveTag"
          @update:scope-mode="onGalleryStripSetScopeMode"
          @remove-scope="onGalleryStripRemoveScope"
          @remove-favorites="onGalleryStripRemoveFavorites"
          @reset-all="onGalleryStripResetAll"
        />
      </slot>
    </div>

    <p v-if="mockMode" class="dp-mock" role="status" data-photos-mock-banner>{{ t('photosMockBanner') }}</p>

    <input
      v-if="effectiveAlbumId && !isReadOnlyAlbum"
      ref="albumUploadInputRef"
      type="file"
      accept="image/*,video/*"
      multiple
      hidden
      data-testid="dp-album-hero-file-input"
      @change="onAlbumHeroFileChange"
    />

    <ExplorerContextMenu
      v-if="moreAt"
      :open="true"
      :x="moreAt.x"
      :y="moreAt.y"
      dropdown
      :view-groups="moreGroups"
      @pick-view="onPickMore"
      @close="closeMore"
    />

    <div class="dp-body">
      <div
        id="dp-tabpanel"
        class="dp-main"
        :class="{ 'has-album-hero': showAlbumHero }"
        :style="showAlbumHero ? { '--dp-album-hero-h': `${albumHeroHeight}px` } : undefined"
        data-photos-main
        @touchstart.passive="onGalleryPullStart"
        @touchmove="onGalleryPullMove"
        @touchend="onGalleryPullEnd"
        @touchcancel="resetGalleryPull"
        @dragenter="onGalleryExternalDragEnter"
        @dragover="onGalleryExternalDragOver"
        @dragleave="onGalleryExternalDragLeave"
        @drop="onGalleryExternalDrop"
      >
        <div
          v-if="galleryPullDistance > 0 || galleryRefreshing"
          class="dp-pull-indicator"
          :class="{
            'is-ready': galleryPullReady,
            'is-refreshing': galleryRefreshing,
            'has-multiselect-bar': gallerySelectionBarOpen,
          }"
          :style="galleryPullStyle"
          role="status"
          aria-live="polite"
          data-testid="gallery-pull-indicator"
        >
          <span class="dp-pull-spinner" aria-hidden="true"></span>
          <span>{{ galleryRefreshing ? t('updatingList') : galleryPullReady ? (locale === 'ru' ? 'Отпустите для обновления' : 'Release to refresh') : (locale === 'ru' ? 'Потяните для обновления' : 'Pull to refresh') }}</span>
        </div>
        <Transition name="dp-drop-banner-pop">
          <div
            v-if="galleryDropTarget"
            class="dp-drop-target-banner"
            role="status"
            aria-live="polite"
            data-drop-target-banner
          >
            <Upload :size="15" aria-hidden="true" />
            <span>{{ fmt('galleryDropTargetBanner', { folder: galleryDropTarget.label }) }}</span>
          </div>
        </Transition>
        <!-- The sort pill lies on the sticky curtain; in a phone's album it rides under the hero until it sticks. -->
        <div
          v-if="!searchActive && !showPeopleGrid && activeSection !== 'trash'"
          class="dp-float-sort"
          :style="showAlbumHero ? { '--dp-hero-left': `${Math.max(0, albumHeroHeight - albumHeroScrollTop)}px` } : undefined"
          :class="{ 'is-headroom-hidden': isTopChromeHidden }"
          @pointerdown="revealTopChrome"
          @click="revealTopChrome"
        >
          <PhotosViewBar
            :hidden="false"
            :force-visible="true"
            :inside-album="Boolean(effectiveAlbumId)"
            @menu-open="onSortMenuOpenChange"
          />
        </div>

        <!-- Search: flat semantic CLIP/hybrid relevance grid -->
        <template v-if="searchActive">
          <!-- While searching a computer keeps the Space's head (and with it the bar's buttons). -->
          <div v-if="effectiveAlbumId && !isMobileTopbar && !scopedSearchItems.length" class="dp-space-head is-search">
            <SpaceInfoBar
              :space-id="effectiveAlbumId"
              mode="media"
              :actions-to="spaceTopActions"
              @leave="leaveSpace"
              @share="(...args) => emit('share-album', ...args)"
              @feedback="(kind, message) => toast.show(message, kind)"
            />
          </div>
          <p v-if="searchError === 'unavailable'" class="dp-note" role="alert" data-photos-search-unavailable>
            {{ t('photosSearchUnavailable') }}
          </p>
          <p v-else-if="searchError === 'failed'" class="dp-note" role="alert" data-photos-search-error>
            {{ t('photosSearchError') }}
            <button type="button" class="dp-retry" @click="runSearchNow">{{ t('photosRetry') }}</button>
          </p>
          <p v-else-if="searchLoading && !scopedSearchItems.length" class="dp-note" role="status">{{ t('photosLoading') }}</p>
          <p v-else-if="!scopedSearchItems.length" class="dp-note" role="status" data-photos-search-empty>
            {{ t('photosSearchNothing') }}
          </p>
          <PhotosSearchGrid
            v-if="scopedSearchItems.length"
            class="dp-search-grid"
            :items="scopedSearchItems"
            :tile="view.state.value.tile"
            :tile-height="prefs.photoTileH.value"
            :current="currentId"
            :selected="selected"
            :has-more="searchCursor !== null && !searchLoading"
            @open="onOpen"
            @activate="onActivate"
            @set-selection="onSetSelection"
            @contextmenu="onFeedContextMenu"
            @more="loadMoreSearch"
          >
            <template v-if="effectiveAlbumId && !isMobileTopbar" #lead>
              <div class="dp-space-head">
                <SpaceInfoBar
                  :space-id="effectiveAlbumId"
                  mode="media"
                  :actions-to="spaceTopActions"
                  @leave="leaveSpace"
                  @share="(...args) => emit('share-album', ...args)"
                  @feedback="(kind, message) => toast.show(message, kind)"
                />
              </div>
            </template>
          </PhotosSearchGrid>
        </template>

        <!-- In-Gallery Recently Deleted -->
        <div v-else-if="activeSection === 'trash'" class="dp-trash-scroll" data-testid="gallery-trash-view">
          <DashboardTrash @restored="onTrashRestored" @feedback="onTrashFeedback" />
        </div>

        <!-- People grid (built on canonical TileBody.vue "Кадр" 1:1) -->
        <div v-else-if="showPeopleGrid" class="dp-people-scroll">
          <GalleryPeopleGrid
            ref="peopleGridRef"
            :people="filteredPeopleGridList"
            :selected-ids="selectedPeople"
            :multi-selected-ids="peopleMultiSelectedList"
            :scope="peopleScope"
            :show-hidden="peopleShowHidden"
            :hidden-count="peopleHiddenCount"
            :has-active-filter="Boolean(query.trim()) || peopleShowHidden || peopleScope === 'mine'"
            :loading="peopleLoading"
            :indexing="peopleIndexing"
            @select="onSelectPeople"
            @toggle-select="onTogglePeopleMultiSelect"
            @rename="onRenamePerson"
            @merge="onMergePeople"
            @contextmenu="onPersonContextMenu"
            @toggle-hidden="peopleShowHidden = !peopleShowHidden"
            @reset-filters="onResetPeopleGridFilters"
          />
          <Transition name="dp-drop-banner-pop">
            <div
              v-if="peopleMultiSelectedList.length > 0"
              class="dp-people-fmb"
              role="toolbar"
              :aria-label="t('galleryPeople')"
              data-testid="people-multiselect-bar"
            >
              <span class="dp-people-fmb-count">{{ fmt('galleryGroupSelected', { n: peopleMultiSelectedList.length }) }}</span>
              <button
                v-if="peopleMultiSelectedList.length >= 2"
                type="button"
                class="dp-people-fmb-btn is-accent"
                @click="onMergeSelectedPeople"
              >
                <GitMerge :size="15" aria-hidden="true" />
                <span>{{ t('galleryPeopleMergeAction') }}</span>
              </button>
              <button
                type="button"
                class="dp-people-fmb-btn"
                @click="onHideSelectedPeople"
              >
                <EyeOff :size="15" aria-hidden="true" />
                <span>{{ t('galleryPeopleHide') }}</span>
              </button>
              <button
                type="button"
                class="dp-icon-btn dp-people-fmb-close"
                :aria-label="t('photosClose')"
                @click="clearPeopleMultiSelect"
              >
                <X :size="15" aria-hidden="true" />
              </button>
            </div>
          </Transition>
        </div>

        <!-- Continuous edge-to-edge photo wall -->
        <PhotosFeed
          v-else
          :key="`${isYandexMode ? 'yandex' : (effectiveAlbumId ?? 'feed')}${recentByOwner ? ':recent-owner' : ''}`"
          ref="feedRef"
          class="dp-feed"
          :params="feedParams"
          :defer-load="deferInitialFeedLoad"
          :caption-on-tile="effectiveCaptionOnTile"
          :tile="view.state.value.tile"
          :tile-height="prefs.photoTileH.value"
          :aspect-mode="prefs.galleryAspectMode.value"
          :folder-filter-id="isYandexMode ? null : externalFolderId"
          :folder-filter-ids="isYandexMode ? null : effectiveAllowedFolderIds"
          :folder-include-root="isYandexMode ? false : externalFolderId === 'root'"
          :people-filter="selectedPeople"
          :recent-limit="activeSection === 'recent' ? RECENT_LIMIT : null"
          :headroom-hidden="isTopChromeHidden"
          :top-inset="hasActiveFiltersStrip ? Math.round(filtersStripMeasuredHeight || 38) : 0"
          :lead-height="showAlbumHero ? albumHeroHeight : 0"
          :selected="selected"
          :current="currentId"
          :upload-drop-file-id="galleryDropTarget?.fileId ?? null"
          :upload-drop-folder-label="galleryDropTarget?.label ?? null"
          :external-items="recentByOwner ? recentOwner.items.value : isYandexMode ? yandexFeedItems : null"
          :external-loading="recentByOwner ? recentOwner.loading.value : isYandexMode ? yandexLoading : false"
          :external-has-more="isYandexMode ? yandexHasMore : false"
          :external-loading-more="isYandexMode ? yandexLoadingMore : false"
          :external-feed-key="recentByOwner ? 'recent-owner' : isYandexMode ? props.externalYandexPath : null"
          :album-names="albumNames"
          @external-refresh="onExternalRefresh"
          @external-remove="recentOwner.remove"
          @external-patch="recentOwner.patch"
          :supplementary-items="supplementaryFeedItems"
          :supplementary-loading="(Boolean(effectiveAlbumId) && albumMetaLoading) || (isFavoritesSection && favoriteYandexLoading)"
          :storage-folders="allStorageFolders"
          @open="onOpen"
          @focus-photo="onFeedFocusPhoto"
          @activate="onActivate"
          @toggle-select="onToggleSelect"
          @set-selection="onSetSelection"
          @contextmenu="onFeedContextMenu"
          @toggle-favorite="toggleSingleFavorite"
          @feed-width="feedWidth = $event"
          @summary="onFeedSummary"
          @units-loaded="onFeedUnitsLoaded"
          @reach-end="onFeedReachEnd"
          @first-screen-ready="onFirstScreenReady"
        >
          <template #lead>
            <!-- The Space's head, Person Hero, and/or horizontal PeopleFilterStrip scroll seamlessly with the photos. -->
            <div v-if="showAlbumHero" ref="albumHeroEl" class="dp-album-hero" data-testid="dp-album-hero" @pointerdown.stop @click.stop>
              <SpaceInfoBar
                v-if="effectiveAlbumId"
                :space-id="effectiveAlbumId"
                mode="media"
                :actions-to="spaceTopActions"
                @leave="leaveSpace"
                @share="(...args) => emit('share-album', ...args)"
                @feedback="(kind, message) => toast.show(message, kind)"
              />
              <GalleryPersonHero
                v-else-if="isPersonPage"
                ref="personHeroRef"
                :people="selectedPeopleSummaries"
                :total-photos="lastFeedTotal"
                :scope="peopleScope"
                :actions-to="spaceTopActions"
                @rename="onRenamePerson"
                @pick-cover="openCoverModal"
                @more="onPersonContextMenu"
              />
              <PeopleFilterStrip
                v-if="showPeopleStrip"
                :people="contextStripPeople"
                :selected-ids="selectedPeople"
                :show-clear="true"
                @toggle="toggleFilterPerson"
                @clear="selectedPeople = []"
              />
            </div>
          </template>
        </PhotosFeed>

        <!-- Unified Floating Horizontal Selection Dock (identical across Gallery and Files; centered over .dp-main) -->
        <FloatingMultiselectBar
          :open="gallerySelectionBarOpen"
          :count="selected.size"
          :min-count="isCompactSheet ? 1 : 2"
          :compact="isCompactSheet"
          :contained="true"
          :pulse-token="multiselectPulseToken"
          surface-test-id="gallery-multiselect-bar"
          compact-attr="gallery"
          :busy="actions.busy.value"
          :can-move="activeSection !== 'trash'"
          :can-album="activeSection !== 'trash'"
          :can-remove-from-album="Boolean(effectiveAlbumId && !isReadOnlyAlbum)"
          :can-share="true"
          :can-favorite="activeSection !== 'trash'"
          :is-favorite="allTargetsFavorite"
          :can-download="true"
          :can-delete="true"
          :albums="galleryMultiselectAlbums"
          :albums-loading="galleryMultiselectAlbumsLoading"
          :albums-failed="actions.albumsFailed.value"
          @open-album-menu="onOpenGalleryMultiselectAlbumMenu"
          @move="moveSelectedAction"
          @add-to-album="onGalleryMultiselectAddToAlbum"
          @remove-from-album="removeSelectedFromAlbumAction"
          @share="isCompactSheet ? mobileShareSelected() : shareAction()"
          @toggle-favorite="toggleFavoriteAction"
          @download="isCompactSheet ? mobileDownloadSelected() : downloadSelectedAction()"
          @delete="isCompactSheet ? mobileDeleteSelected() : deleteSelectedAction()"
          @clear="clearSelection"
        />
      </div>

      <!-- Resizable right ⓘ panel wrapper -->
      <Transition name="dp-panel-slide">
        <div v-if="isPanelVisible" class="dp-panel-shell">
          <div
            class="dp-panel-sash"
            :class="{ active: panelDragging }"
            :title="t('galleryResizePanel')"
            data-testid="panel-sash"
            @pointerdown="onPanelSashDown"
          ></div>
          <div
            class="dp-panel"
            :style="{ width: `${panelWidth}px` }"
            data-photos-panel-wrap
          >
            <PhotoPanel
              :key="panelEpoch"
              :file-id="panelId ?? ''"
              :item="panelItem"
              :can-favorite="true"
              :selected-items="selectedFeedItems"
              :hide-open-folder="hideInternalTabs || isPanelItemYandex"
              @close="closePanel"
              @open-folder="onOpenFolder"
              @open-album="onOpenAlbum"
              @open-person="onOpenPersonFromPanel"
              @faces-changed="reloadPeopleLists"
              @select-tag="onSelectSearchTag"
              @group-favorite="toggleFavoriteAction"
              @group-share="shareAction"
              @group-album="actions.toggleAlbumMenu()"
              @group-download="downloadSelectedAction"
              @group-delete="deleteSelectedAction"
              @changed="onPanelChanged"
            />
          </div>
        </div>
      </Transition>
    </div>

    <!-- Single-item Gallery Right-Click Context Menu (disabled when selected.size > 1) -->
    <div
      v-if="ctxMenu && selected.size <= 1 && isCompactSheet"
      class="dp-ctx-backdrop"
      data-gallery-ctx-backdrop
      @click="closeCtxMenu"
    ></div>
    <Transition name="card-menu-pop">
      <div
        v-if="ctxMenu && selected.size <= 1"
        ref="ctxMenuEl"
        class="dp-ctx-menu"
        :class="{ 'is-sheet': isCompactSheet }"
        role="menu"
        tabindex="-1"
        data-testid="gallery-context-menu"
        :data-gallery-ctx-sheet="isCompactSheet ? 'true' : undefined"
        :style="isCompactSheet ? undefined : { left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px` }"
        @click.stop
        @pointerdown="markPointerInsideCtx"
        @mousedown="markPointerInsideCtx"
        @focusout="onCtxFocusOut"
      >
        <div v-if="isCompactSheet" class="dp-ctx-sheet-handle" aria-hidden="true"></div>

        <template v-if="isCompactSheet && ctxAlbumsOpen">
          <div class="dp-ctx-sheet-subhead">
            <button
              type="button"
              class="dp-ctx-sheet-back"
              data-ctx-back
              @click="closeCtxAlbumsFlyout(true)"
            >
              <ChevronLeft :size="16" aria-hidden="true" />
              <span>{{ t('galleryBack') }}</span>
            </button>
            <span class="dp-ctx-sheet-subtitle">{{ t('explorerAddToAlbum') }}</span>
          </div>
          <div v-if="ctxAlbumsList.length" class="dp-ctx-sheet-scroll">
            <button
              v-for="alb in ctxAlbumsList"
              :key="alb.id"
              type="button"
              role="menuitem"
              class="dp-ctx-item dp-ctx-sub-item"
              :data-gallery-ctx-album="alb.id"
              @click="ctxAddToAlbum(alb.id)"
            >
              <span class="dp-ctx-dot" aria-hidden="true"></span>
              <span class="dp-ctx-sub-name">{{ alb.name }}</span>
              <Check v-if="ctxSingleItemAlbumIds.has(alb.id)" :size="13" class="dp-ctx-check" aria-hidden="true" />
            </button>
          </div>
          <div v-if="ctxAlbumsList.length" class="dp-ctx-sep" role="separator"></div>
          <button
            type="button"
            role="menuitem"
            class="dp-ctx-item dp-ctx-sub-item dp-ctx-new-album"
            data-gallery-ctx-new-album
            @click="ctxCreateAlbumAndAdd"
          >
            <Plus :size="14" aria-hidden="true" />
            <span class="dp-ctx-sub-name">{{ t('photosPanelNewAlbum') }}</span>
          </button>
        </template>

        <template v-else-if="ctxIsYandex">
          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-open @click="ctxOpenViewer">
            <Eye :size="14" aria-hidden="true" />
            <span>{{ t('photosOpen') }}</span>
          </button>

          <button
            v-if="ctxTargetIds.length === 1"
            type="button"
            role="menuitem"
            class="dp-ctx-item"
            data-ctx-open-new-tab
            @click="ctxOpenNewTab"
          >
            <ExternalLink :size="14" aria-hidden="true" />
            <span>{{ t('openInNewTab') }}</span>
          </button>

          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-favorite @click="ctxToggleFavorite">
            <Heart :size="14" aria-hidden="true" />
            <span>
              {{ ctxAllFavorite ? t('explorerRemoveFromFavorites') : t('explorerAddToFavorites') }}
            </span>
          </button>

          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-share @click="ctxShare">
            <Share2 :size="14" aria-hidden="true" />
            <span>{{ t('galleryShare') }}</span>
          </button>

          <div class="dp-ctx-sep" role="separator"></div>

          <div class="dp-ctx-album-wrap">
            <button
              ref="ctxAlbumTriggerEl"
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              :aria-expanded="ctxAlbumsOpen"
              class="dp-ctx-item"
              :class="{ 'is-submenu-open': ctxAlbumsOpen }"
              data-ctx-album
              @pointerenter="onCtxAlbumTriggerPointerEnter"
              @mouseenter="onCtxAlbumTriggerEnter"
              @mouseleave="scheduleCloseCtxAlbums"
              @focusin="cancelCloseCtxAlbums"
              @keydown="onCtxAlbumTriggerKeydown"
              @pointerdown="onCtxAlbumTriggerPointerDown"
              @click="onCtxAlbumTriggerClick"
            >
              <SpaceIcon :size="14" />
              <span>{{ t('explorerAddToAlbum') }}</span>
              <ChevronRight :size="13" class="dp-ctx-chevron" aria-hidden="true" />
            </button>
          </div>

          <button
            v-if="effectiveAlbumId"
            type="button"
            role="menuitem"
            class="dp-ctx-item"
            data-ctx-remove-album
            @click="ctxRemoveFromAlbum"
          >
            <X :size="14" aria-hidden="true" />
            <span>{{ t('photosSelRemoveFromAlbum') }}</span>
          </button>

          <button
            v-if="ctxShowFolderTarget"
            type="button"
            role="menuitem"
            class="dp-ctx-item"
            data-ctx-show-folder
            @click="ctxShowFolder"
          >
            <FolderOpen :size="14" aria-hidden="true" />
            <span>{{ t('photosShowFolder') }}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            class="dp-ctx-item"
            data-ctx-move
            data-testid="ctx-move"
            @click="ctxOpenMove"
          >
            <FolderInput :size="14" aria-hidden="true" />
            <span>{{ t('photosMoveAction') }}…</span>
          </button>

          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-download @click="ctxDownload">
            <Download :size="14" aria-hidden="true" />
            <span>{{ t('photosDownload') }}</span>
          </button>

          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-properties @click="ctxOpenProperties">
            <Info :size="14" aria-hidden="true" />
            <span>{{ t('fileProperties') }}</span>
          </button>

          <div class="dp-ctx-sep" role="separator"></div>

          <button type="button" role="menuitem" class="dp-ctx-item dp-ctx-danger" data-ctx-delete @click="ctxDelete">
            <Trash2 :size="14" aria-hidden="true" />
            <span>{{ t('delete') }}</span>
          </button>
        </template>

        <template v-else>
          <button
            v-if="ctxTargetIds.length === 1"
            type="button"
            role="menuitem"
            class="dp-ctx-item"
            data-ctx-open-new-tab
            @click="ctxOpenNewTab"
          >
            <ExternalLink :size="14" aria-hidden="true" />
            <span>{{ t('openInNewTab') }}</span>
          </button>

          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-favorite @click="ctxToggleFavorite">
            <Heart :size="14" aria-hidden="true" />
            <span>
              {{ ctxAllFavorite ? t('explorerRemoveFromFavorites') : t('explorerAddToFavorites') }}
            </span>
          </button>

          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-share @click="ctxShare">
            <Share2 :size="14" aria-hidden="true" />
            <span>{{ t('galleryShare') }}</span>
          </button>

          <div class="dp-ctx-sep" role="separator"></div>

          <div class="dp-ctx-album-wrap">
            <button
              ref="ctxAlbumTriggerEl"
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              :aria-expanded="ctxAlbumsOpen"
              class="dp-ctx-item"
              :class="{ 'is-submenu-open': ctxAlbumsOpen }"
              data-ctx-album
              @pointerenter="onCtxAlbumTriggerPointerEnter"
              @mouseenter="onCtxAlbumTriggerEnter"
              @mouseleave="scheduleCloseCtxAlbums"
              @focusin="cancelCloseCtxAlbums"
              @keydown="onCtxAlbumTriggerKeydown"
              @pointerdown="onCtxAlbumTriggerPointerDown"
              @click="onCtxAlbumTriggerClick"
            >
              <SpaceIcon :size="14" />
              <span>{{ t('explorerAddToAlbum') }}</span>
              <ChevronRight :size="13" class="dp-ctx-chevron" aria-hidden="true" />
            </button>
          </div>

          <button
            v-if="effectiveAlbumId"
            type="button"
            role="menuitem"
            class="dp-ctx-item"
            data-ctx-remove-album
            @click="ctxRemoveFromAlbum"
          >
            <X :size="14" aria-hidden="true" />
            <span>{{ t('photosSelRemoveFromAlbum') }}</span>
          </button>

          <button
            v-if="ctxShowFolderTarget"
            type="button"
            role="menuitem"
            class="dp-ctx-item"
            data-ctx-show-folder
            @click="ctxShowFolder"
          >
            <FolderOpen :size="14" aria-hidden="true" />
            <span>{{ t('photosShowFolder') }}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            class="dp-ctx-item"
            data-ctx-move
            data-testid="ctx-move"
            @click="ctxOpenMove"
          >
            <FolderInput :size="14" aria-hidden="true" />
            <span>{{ t('photosMoveAction') }}…</span>
          </button>

          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-download @click="ctxDownload">
            <Download :size="14" aria-hidden="true" />
            <span>{{ t('photosDownload') }}</span>
          </button>

          <button type="button" role="menuitem" class="dp-ctx-item" data-ctx-properties @click="ctxOpenProperties">
            <Info :size="14" aria-hidden="true" />
            <span>{{ t('fileProperties') }}</span>
          </button>

          <div class="dp-ctx-sep" role="separator"></div>

          <button type="button" role="menuitem" class="dp-ctx-item dp-ctx-danger" data-ctx-delete @click="ctxDelete">
            <Trash2 :size="14" aria-hidden="true" />
            <span>{{ t('delete') }}</span>
          </button>
        </template>
      </div>
    </Transition>

    <Teleport to="body">
      <Transition name="ctx-flyout-pop">
        <div
          v-if="ctxMenu && ctxAlbumsOpen && !isCompactSheet"
          ref="ctxFlyoutEl"
          class="dp-ctx-flyout"
          role="menu"
          tabindex="-1"
          :aria-label="t('explorerAddToAlbum')"
          :data-flyout-side="ctxFlyoutSide"
          data-gallery-ctx-album-flyout
          :style="ctxFlyoutStyle"
          @mouseenter="cancelCloseCtxAlbums"
          @mouseleave="scheduleCloseCtxAlbums"
          @pointerdown="markPointerInsideCtx"
          @mousedown="markPointerInsideCtx"
          @focusin="cancelCloseCtxAlbums"
          @focusout="onCtxFocusOut"
          @keydown="onCtxFlyoutKeydown"
          @click.stop
          @contextmenu.prevent
        >
          <div v-if="ctxAlbumsList.length" class="dp-ctx-flyout-scroll">
            <button
              v-for="alb in ctxAlbumsList"
              :key="alb.id"
              type="button"
              role="menuitem"
              class="dp-ctx-item dp-ctx-sub-item"
              :data-gallery-ctx-album="alb.id"
              @click="ctxAddToAlbum(alb.id)"
            >
              <span class="dp-ctx-dot" aria-hidden="true"></span>
              <span class="dp-ctx-sub-name">{{ alb.name }}</span>
              <Check v-if="ctxSingleItemAlbumIds.has(alb.id)" :size="13" class="dp-ctx-check" aria-hidden="true" />
            </button>
          </div>
          <div v-if="ctxAlbumsList.length" class="dp-ctx-sep" role="separator"></div>
          <button
            type="button"
            role="menuitem"
            class="dp-ctx-item dp-ctx-sub-item dp-ctx-new-album"
            data-gallery-ctx-new-album
            @click="ctxCreateAlbumAndAdd"
          >
            <Plus :size="14" aria-hidden="true" />
            <span class="dp-ctx-sub-name">{{ t('photosPanelNewAlbum') }}</span>
          </button>
        </div>
      </Transition>
    </Teleport>

    <PhotoViewer
      v-if="viewerItem"
      :item="viewerItem"
      :items="viewer!.items"
      :index="viewer!.index"
      :total="viewer!.items.length"
      :has-prev="viewer!.index > 0"
      :has-next="viewer!.index < viewer!.items.length - 1"
      :can-favorite="true"
      :can-share="true"
      :can-album="true"
      :can-delete="true"
      :can-info="true"
      @close="viewer = null"
      @prev="stepViewer(-1)"
      @next="stepViewer(1)"
      @jump="jumpViewer"
      @toggle-favorite="toggleSingleFavorite"
      @share="shareSingleItem"
      @delete="onViewerDelete"
      @albums-changed="onViewerAlbumsChanged"
      @panel-changed="onPanelChanged"
      @select-tag="onViewerSelectTag"
      @open-person="onOpenPersonFromPanel"
      @faces-changed="reloadPeopleLists"
      @transfer-to-qspace="onViewerTransferToQspace"
    />

    <FolderPickerDialog
      v-if="moveOpen"
      :title="isYandexMovePicker ? t('yandexImportToQspaceAction') : fmt('photosMoveTitle', { n: moveTargetIds.length })"
      :confirm-label="t('photosMoveAction')"
      :exclude-ids="isYandexMovePicker ? [] : moveExcl.ids"
      :exclude-root="isYandexMovePicker ? false : moveExcl.root"
      :show-yandex-export="!isYandexMovePicker && isYandexAvailable"
      @select="onMovePickedFolder($event)"
      @select-yandex="onMoveSelectYandex"
      @close="actions.closeMove()"
    />

    <div
      v-if="actions.albumMenuOpen.value"
      class="dp-album-picker-backdrop"
      data-testid="gallery-group-album-menu"
      @click="actions.closeAlbumMenu()"
    >
      <div class="dp-album-picker" role="dialog" :aria-label="t('galleryAddToAlbum')" @click.stop>
        <div class="dp-album-picker-head">
          <span>{{ t('galleryAddToAlbum') }}</span>
          <button type="button" class="dp-search-clear" :aria-label="t('photosClose')" @click="actions.closeAlbumMenu()">
            <X :size="14" aria-hidden="true" />
          </button>
        </div>
        <p v-if="actions.albumsFailed.value" class="dp-album-picker-note">{{ t('photosAlbumsLoadFailed') }}</p>
        <p v-else-if="actions.albums.value === null" class="dp-album-picker-note">{{ t('photosLoading') }}</p>
        <div v-else class="dp-album-picker-list">
          <button
            v-for="alb in actions.albums.value"
            :key="alb.id"
            type="button"
            class="dp-ctx-item"
            :data-group-album-choice="alb.id"
            @click="onGroupAddToAlbum(alb.id)"
          >
            <Folder :size="14" aria-hidden="true" />
            <span>{{ alb.name }}</span>
          </button>
          <button
            type="button"
            class="dp-ctx-item"
            data-group-album-new
            @click="onGroupCreateAlbumAndAdd()"
          >
            <Plus :size="14" aria-hidden="true" />
            <span>{{ t('photosPanelNewAlbum') }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Person context menu (desktop popover / mobile bottom sheet) -->
    <div
      v-if="personCtxMenu && isCompactSheet"
      class="dp-ctx-backdrop"
      @click="personCtxMenu = null"
    ></div>
    <Transition name="card-menu-pop">
      <div
        v-if="personCtxMenu"
        ref="personCtxMenuEl"
        class="dp-ctx-menu"
        :class="{ 'is-sheet': isCompactSheet }"
        role="menu"
        data-floating-popup
        data-testid="person-context-menu"
        :style="isCompactSheet ? undefined : { left: `${personCtxMenu.x}px`, top: `${personCtxMenu.y}px` }"
        @click.stop
      >
        <div v-if="isCompactSheet" class="dp-ctx-sheet-handle" aria-hidden="true"></div>
        <button type="button" role="menuitem" class="dp-ctx-item" data-person-ctx="rename" @click="runPersonCtxAction('rename')">
          <Pencil :size="15" aria-hidden="true" />
          <span>{{ t('rename') }}</span>
        </button>
        <button type="button" role="menuitem" class="dp-ctx-item" data-person-ctx="cover" @click="runPersonCtxAction('cover')">
          <Eye :size="15" aria-hidden="true" />
          <span>{{ t('galleryPeopleChangeCover') }}</span>
        </button>
        <button type="button" role="menuitem" class="dp-ctx-item" data-person-ctx="merge" @click="runPersonCtxAction('merge')">
          <GitMerge :size="15" aria-hidden="true" />
          <span>{{ t('galleryPeopleMerge') }}</span>
        </button>
        <button type="button" role="menuitem" class="dp-ctx-item" data-person-ctx="pin" @click="runPersonCtxAction('pin')">
          <Pin :size="15" aria-hidden="true" />
          <span>{{ personCtxMenu.person.pinned ? t('galleryPeopleUnpin') : t('galleryPeoplePin') }}</span>
        </button>
        <button
          v-if="isCompactSheet && isPersonPage"
          type="button"
          role="menuitem"
          class="dp-ctx-item"
          data-person-ctx="aspect"
          @click="runPersonCtxAction('aspect')"
        >
          <LayoutGrid v-if="prefs.galleryAspectMode.value === 'square'" :size="15" aria-hidden="true" />
          <RectangleHorizontal v-else :size="15" aria-hidden="true" />
          <span>{{ aspectToggleLabel }}</span>
        </button>
        <button v-if="showPeopleGrid" type="button" role="menuitem" class="dp-ctx-item" data-person-ctx="select" @click="runPersonCtxAction('select')">
          <Check :size="15" aria-hidden="true" />
          <span>{{ t('photosSelectPhoto') }}</span>
        </button>
        <div class="dp-ctx-sep"></div>
        <button type="button" role="menuitem" class="dp-ctx-item dp-ctx-danger" data-person-ctx="hide" @click="runPersonCtxAction('hide')">
          <EyeOff :size="15" aria-hidden="true" />
          <span>{{ personCtxMenu.person.hidden ? t('galleryPeopleUnhide') : t('galleryPeopleHide') }}</span>
        </button>
      </div>
    </Transition>

    <!-- Person Action Modals (Merge with similarity hints / Cover picker / Dup rename) -->
    <PersonActionModals
      :mode="personModalMode"
      :target-person="personModalTarget"
      :all-people="allPeopleData"
      :dup-target="dupMergeTarget"
      :dup-source-id="dupMergeSourceId"
      @close="closePersonModal"
      @confirm-merge="onMergePeople"
      @pick-cover="onPickPersonCover"
    />
  </section>
</template>

<script setup lang="ts">
import { shortcutKey, layoutShortcutsEnabled } from '../../utils/shortcutKey';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderInput,
  FolderOpen,
  GitMerge,
  Heart,
  Info,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeft,
  Pencil,
  Pin,
  Plus,
  RectangleHorizontal,
  Share2,
  Trash2,
  Upload,
  X,
} from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { API_BASE, getCurrentUser, resourceFolders, type ResourceFolderSummary } from '../../api/client';
import { refusedNewSpaceText } from '../../composables/spaceAdd';
import { hubRefusalMessage } from '../../api/hub-errors';
import { downloadDriveFile, driveApi, resolveDownloadUrl } from '../../api/drive';
import { isFacesEnabled } from '../../photos/facesFlag';
import {
  isPhotosMock,
  isSearchUnavailable,
  photosApi,
  thumbSrcFor,
  type Album,
  type FeedItem,
  type FeedPeriod,
  type FeedSource,
  type PeopleIndexingStatus,
  type PeopleListSection,
  type PersonSummary,
  type SortKey,
} from '../../api/photos';
import { spacesApi, type SpaceFeedItem } from '../../api/spaces';
import {
  downloadYandexLink,
  isYandexVideoItem,
  settleYandexOutcome,
  yandexDisk,
  yandexParentPath,
  yandexPreviewUrl,
  type YandexItem,
  type YandexMediaDateMode,
  type YandexMediaSortDir,
} from '../../api/yandexDisk';
import { confirmDialog, promptDialog } from '../../composables/appDialog';
import { hasDataTransferFiles } from '../../composables/useDriveDropzone';
import { GROUP_DND_MIME, useExplorerGroupDnd } from '../../composables/useExplorerGroupDnd';
import {
  effectiveGalleryMinTileHeight,
  GALLERY_MAX_TILES_PER_ROW,
  GALLERY_TILE_MAX_H,
  useExplorerLayoutPrefs,
} from '../../composables/useExplorerLayoutPrefs';
import { prepareDeleteFeedback } from '../../composables/deleteFeedback';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { useUnreadDot } from '../../notifications/useUnreadDot';
import { registerUploadedFilePreview } from '../../composables/useLocalImagePreviewCache';
import { emitQSpaceHaptic } from '../../composables/usePinchGridZoom';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useSpaces } from '../../composables/useSpaces';
import { useAppBack } from '../../navigation/appBack';
import SpaceInfoBar from '../dashboard/SpaceInfoBar.vue';
import { useRecentOwnerFeed } from './useRecentOwnerFeed';
import ExplorerContextMenu, { type ExplorerContextMenuViewGroup } from '../dashboard/ExplorerContextMenu.vue';
import { useToast } from '../../composables/useToast';
import { useTouchDevice } from '../../composables/useTouchDevice';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { useYandexDisk } from '../../composables/useYandexDisk';
import {
  getCachedYandexFolder,
  getYandexCacheMemory,
  invalidateYandexFolderCache,
  setCachedYandexFolder,
  YANDEX_CACHE_REVALIDATE_MS,
  type CachedYandexFolderEntry,
} from '../../composables/useYandexMediaCache';
import { useYandexMediaLibrary } from '../../composables/useYandexMediaLibrary';
import ActiveFiltersStrip, { type ActiveFilterChip } from '../dashboard/ActiveFiltersStrip.vue';
import DashboardTrash from '../dashboard/DashboardTrash.vue';
import FloatingMultiselectBar, { type FloatingMultiselectAlbum } from '../dashboard/FloatingMultiselectBar.vue';
import WinterGarland from '../dashboard/WinterGarland.vue';
import ExplorerInlineSearch, {
  type InlineSearchAlbum,
  type InlineSearchFolder,
  type InlineSearchItem,
  type InlineSearchPersonOption,
  type InlineSearchScopeMode,
  type InlineSearchTagOption,
  type InlineSearchTypeFilter,
  type InlineSearchTypeOption,
} from '../dashboard/ExplorerInlineSearch.vue';
import { cleanTagLabel, normalizeTagKey } from '../../dashboard/search-facets';
import FolderPickerDialog, { type PickedFolder } from '../FolderPickerDialog.vue';
import GalleryPeopleGrid, { type GalleryPerson } from './GalleryPeopleGrid.vue';
import GalleryPersonHero from './GalleryPersonHero.vue';
import PeopleFilterStrip from './PeopleFilterStrip.vue';
import PersonActionModals, { type PersonModalMode } from './PersonActionModals.vue';
import PhotoPanel from './PhotoPanel.vue';
import PhotosFeed from './PhotosFeed.vue';
import PhotosSearchGrid from './PhotosSearchGrid.vue';
import PhotosViewBar from './PhotosViewBar.vue';
import PhotoViewer, { type ViewerMediaItem } from './PhotoViewer.vue';
import {
  invalidateGalleryFolderFilesCache,
  type GallerySection,
  type GallerySidebarCounts,
  type GalleryStorageFolder,
} from './GallerySidebar.vue';
import {
  albumRemoveErrorKey,
  removedFromSpaceKey,
  removeOwnSpaceItems,
  addGalleryAlbumItems,
  createGalleryAlbum,
  listGalleryAlbums,
  usePhotoSelectionActions,
} from './usePhotoSelectionActions';
import { usePhotosView, type PhotosViewState } from './usePhotosView';

const props = withDefaults(defineProps<{
  activeSection?: GallerySection;
  externalAlbumId?: string | null;
  externalAlbumMembersCount?: number | null;
  externalFolderId?: string | null;
  externalYandexPath?: string | null;
  externalPersonId?: string | null;
  yandexConnected?: boolean;
  folders?: readonly GalleryStorageFolder[];
  hideInternalTabs?: boolean;
  showSidebarExpand?: boolean;
  people?: readonly GalleryPerson[];
  /** When true, unified Move emits `move-items` without opening the internal FolderPickerDialog. */
  useExternalMovePicker?: boolean;
}>(), {
  activeSection: 'library',
  externalAlbumId: null,
  externalAlbumMembersCount: null,
  externalFolderId: null,
  externalYandexPath: null,
  externalPersonId: null,
  yandexConnected: false,
  folders: undefined,
  hideInternalTabs: false,
  showSidebarExpand: false,
  people: undefined,
  useExternalMovePicker: false,
});

export interface GalleryFocusTransfer {
  fileId: string;
  folderId: string | null;
  shared: boolean;
  selectedIds: string[];
}

export interface GalleryUploadDropTarget {
  kind: 'qspace' | 'yandex';
  folderId: string | null;
  path: string | null;
  label: string;
  fileId: string | null;
}

export interface GalleryMoveRequest {
  fileIds: string[];
  yandexPaths: string[];
}

const emit = defineEmits<{
  (e: 'openFolder', folderId: string, fileId: string): void;
  (e: 'show-folder-in-gallery', folderId: string, fileId: string): void;
  (e: 'focus-photo', item: FeedItem): void;
  (e: 'share-album', id: string, startWith?: 'people'): void;
  (e: 'share-photos', ids: string[]): void;
  (e: 'select-album', albumId: string): void;
  (e: 'select-person', personId: string): void;
  (e: 'select-yandex-path', path: string | null): void;
  (e: 'clear-album'): void;
  (e: 'clear-person'): void;
  (e: 'open-trash'): void;
  (e: 'expand-sidebar'): void;
  (e: 'update:counts', counts: GallerySidebarCounts): void;
  (e: 'drop-folder', folderId: string | null, fileIds: string[], folderIds: string[]): void;
  (e: 'drop-album', albumId: string, fileIds: string[], folderIds: string[]): void;
  (e: 'folder-contextmenu', payload: { event: MouseEvent; folderId: string }): void;
  (e: 'move-items', payload: GalleryMoveRequest): void;
  (e: 'move-yandex-items', paths: string[]): void;
  (e: 'export-to-yandex', ids: string[]): void;
  (e: 'upload-files', files: File[]): void;
  (e: 'upload-files-to-target', payload: { files: File[]; target: GalleryUploadDropTarget }): void;
}>();

const { t, locale } = useI18n();
const { hasUnread, labelWithUnread } = useUnreadDot();
const homeFolderLabel = computed(() => {
  const translated = (t as (key: string) => string)('explorerHomeFolder');
  if (translated && translated !== 'explorerHomeFolder') return translated;
  return locale.value === 'ru' ? 'Домашняя' : 'Home';
});
const toast = useToast();
const { isCompactSheet } = useTouchDevice();
const { winterVisible } = useWinterTheme();
const view = usePhotosView();
const prefs = useExplorerLayoutPrefs();
const { spaces, load: loadSpaces } = useSpaces();
const { status: yandexStatus, settled: yandexStatusSettled, load: loadYandexStatus, readLastKnownConnected } = useYandexDisk();
const yandexLib = useYandexMediaLibrary();
const mockMode = isPhotosMock();
const initialLastKnownYandex = readLastKnownConnected();
const isYandexAvailable = computed(() => {
  if (props.yandexConnected) return true;
  if (yandexStatus.value !== null) return Boolean(yandexStatus.value.connected);
  if (initialLastKnownYandex !== null) return initialLastKnownYandex;
  return false;
});
const YANDEX_STATUS_WAIT_CAP_MS = 3000;
const yandexStartupReady = ref<boolean>(
  mockMode || props.yandexConnected || yandexStatusSettled.value || initialLastKnownYandex !== null,
);
let yandexStatusWaitTimer: ReturnType<typeof setTimeout> | null = null;

function markYandexStartupReady(): void {
  if (yandexStatusWaitTimer !== null) {
    clearTimeout(yandexStatusWaitTimer);
    yandexStatusWaitTimer = null;
  }
  if (!yandexStartupReady.value) {
    yandexStartupReady.value = true;
  }
}

watch(
  [yandexStatusSettled, () => props.yandexConnected],
  ([settled, connected]) => {
    if (settled || connected) {
      markYandexStartupReady();
    }
  },
);
const isReadOnlyFolder = computed(() =>
  Boolean(props.externalFolderId && allStorageFolders.value.find((f) => f.id === props.externalFolderId)?.role === 'read'),
);
const albumRole = ref<string | null>(null);
const isReadOnlyAlbum = computed(() => {
  const id = effectiveAlbumId.value;
  if (!id) return false;
  const role = (spaces.value.find((s) => s.id === id)?.role ?? albumRole.value) as string | null | undefined;
  return role === 'viewer' || role === 'read';
});

const groupDnd = useExplorerGroupDnd();
const galleryDropTarget = ref<GalleryUploadDropTarget | null>(null);
let galleryDragDepth = 0;

function qspaceFolderHierarchyLabel(folderId: string | null | undefined): string {
  if (!folderId || folderId === 'root') return homeFolderLabel.value;
  const byId = new Map(allStorageFolders.value.map((f) => [f.id, f]));
  const parts: string[] = [];
  const seen = new Set<string>();
  let cur = byId.get(folderId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.name) parts.unshift(cur.name);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  if (parts.length > 0) return parts.join(' / ');
  if (folderId === props.externalFolderId && folderName.value) return folderName.value;
  return homeFolderLabel.value;
}

function yandexHierarchyLabel(path: string | null | undefined): string {
  if (!path || path === '/') return t('yandexDisk');
  const parts = path.split('/').filter(Boolean);
  return parts.length > 0 ? `${t('yandexDisk')} / ${parts.join(' / ')}` : t('yandexDisk');
}

function resolveFallbackGalleryDropTarget(): GalleryUploadDropTarget {
  if (isYandexMode.value && props.externalYandexPath !== null && props.externalYandexPath !== undefined) {
    return {
      kind: 'yandex',
      folderId: null,
      path: props.externalYandexPath,
      label: yandexHierarchyLabel(props.externalYandexPath),
      fileId: null,
    };
  }
  if (props.externalFolderId && props.externalFolderId !== 'root') {
    return {
      kind: 'qspace',
      folderId: props.externalFolderId,
      path: null,
      label: qspaceFolderHierarchyLabel(props.externalFolderId),
      fileId: null,
    };
  }
  return {
    kind: 'qspace',
    folderId: null,
    path: null,
    label: homeFolderLabel.value,
    fileId: null,
  };
}

function resolveGalleryDropTargetForEvent(e: DragEvent): GalleryUploadDropTarget {
  const directTile = (e.target as HTMLElement | null)?.closest?.('[data-file-id]') as HTMLElement | null;
  let tileEl = directTile;
  if (!tileEl && typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
    const pointed = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    tileEl = pointed?.closest?.('[data-file-id]') as HTMLElement | null;
  }
  const fileId = tileEl?.getAttribute('data-file-id') ?? null;
  if (fileId) {
    const item = (feedRef.value?.findItem?.(fileId) ?? findLoadedItem(fileId)) as ViewerMediaItem | null | undefined;
    if (item) {
      if (isYandexFileId(item.fileId)) {
        const yPath = (item as YandexViewerMediaItem).yandexPath || yandexPathFromFileId(item.fileId);
        const parent = yandexParentPath(yPath);
        const label = item.folderSortPath || feedRef.value?.folderLabelForItem?.(item) || yandexHierarchyLabel(parent);
        return { kind: 'yandex', folderId: null, path: parent, label, fileId: item.fileId };
      }
      // Guard against hovering a read-only shared photo or read-only shared folder (avoid 403 upload)
      const isSharedReadOnlyTile = Boolean(item.share);
      const targetFolderMeta = item.folderId
        ? allStorageFolders.value.find((f) => f.id === item.folderId)
        : undefined;
      const isReadOnlyFolder = Boolean(
        targetFolderMeta && (targetFolderMeta.role === 'read' || (targetFolderMeta.shared && targetFolderMeta.role !== 'edit' && targetFolderMeta.role !== 'owner')),
      );
      if (isSharedReadOnlyTile || isReadOnlyFolder) {
        return resolveFallbackGalleryDropTarget();
      }
      const label = item.folderSortPath || feedRef.value?.folderLabelForItem?.(item) || qspaceFolderHierarchyLabel(item.folderId);
      return { kind: 'qspace', folderId: item.folderId ?? null, path: null, label, fileId: item.fileId };
    }
  }
  return resolveFallbackGalleryDropTarget();
}

function isExternalGalleryFileDrag(e: DragEvent): boolean {
  if (props.activeSection === 'trash' || isReadOnlyFolder.value || isReadOnlyAlbum.value) return false;
  const types = Array.from(e.dataTransfer?.types || []);
  if (
    groupDnd.activeDrag.value
    || types.includes(GROUP_DND_MIME)
    || types.includes('application/x-qspace-group-drag')
    || types.includes('application/x-qcanva-folder')
  ) {
    return false;
  }
  return hasDataTransferFiles(e);
}

function clearGalleryDropState(): void {
  galleryDragDepth = 0;
  galleryDropTarget.value = null;
}

function onGalleryExternalDragEnter(e: DragEvent): void {
  if (!isExternalGalleryFileDrag(e)) return;
  e.preventDefault();
  galleryDragDepth += 1;
  galleryDropTarget.value = resolveGalleryDropTargetForEvent(e);
}

function onGalleryExternalDragOver(e: DragEvent): void {
  if (!isExternalGalleryFileDrag(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  galleryDropTarget.value = resolveGalleryDropTargetForEvent(e);
}

function onGalleryExternalDragLeave(e: DragEvent): void {
  if (!galleryDropTarget.value && galleryDragDepth === 0) return;
  const host = e.currentTarget as HTMLElement | null;
  const related = e.relatedTarget as Node | null;
  if (!related || (host && !host.contains(related))) {
    clearGalleryDropState();
    return;
  }
  galleryDragDepth = Math.max(0, galleryDragDepth - 1);
  if (galleryDragDepth === 0) {
    galleryDropTarget.value = null;
  }
}

function onGalleryExternalDrop(e: DragEvent): void {
  if (!isExternalGalleryFileDrag(e)) {
    clearGalleryDropState();
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  const target = resolveGalleryDropTargetForEvent(e);
  const files = Array.from(e.dataTransfer?.files || []);
  clearGalleryDropState();
  if (files.length === 0) return;
  for (const file of files) {
    registerUploadedFilePreview(file);
  }
  emit('upload-files-to-target', { files, target });
}

const fmt = (key: MessageKey, vars: Record<string, string | number>): string =>
  t(key).replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

const SEARCH_DEBOUNCE_MS = 350;
const SEARCH_PAGE = 60;
const PANEL_MIN_W = 240;
const PANEL_MAX_W = 480;
const PANEL_COLLAPSE_THRESHOLD = 160;
const PANEL_DEFAULT_W = 320;

const PERIOD_CONTROLS: { period: FeedPeriod; label: MessageKey }[] = [
  { period: 'year', label: 'galleryYears' },
  { period: 'month', label: 'galleryMonths' },
  { period: 'day', label: 'galleryDays' },
];

const rootEl = ref<HTMLElement | null>(null);
const feedRef = ref<InstanceType<typeof PhotosFeed> | null>(null);
const inlineSearchRef = ref<{ focus: () => void; close?: () => void; handleEscape?: () => boolean } | null>(null);

const internalAlbumId = ref<string | null>(null);
const albumName = ref('');
const folderName = ref('');
const albumSourceFolderIds = ref<Set<string>>(new Set());
const effectiveAlbumId = computed(() => props.externalAlbumId ?? internalAlbumId.value);
const albumHeroEl = ref<HTMLElement | null>(null);
const albumUploadInputRef = ref<HTMLInputElement | null>(null);
const albumHeroHeight = ref(136);
const albumHeroScrollTop = ref(0);
/** Where the top bar takes the open Space's or Person's buttons. */
const spaceTopActions = ref<HTMLElement | null>(null);
const facesEnabled = isFacesEnabled();
const selectedPeople = ref<string[]>([]);
const peopleScope = ref<'all' | 'mine'>('all');
const peopleShowHidden = ref(false);
const peopleLoading = ref(false);
const allPeopleData = ref<PersonSummary[]>([]);
const peopleIndexing = ref<PeopleIndexingStatus | null>(null);
const contextStripPeople = ref<PersonSummary[]>([]);
const peopleMultiSelected = ref<Set<string>>(new Set());
const peopleMultiSelectedList = computed(() => [...peopleMultiSelected.value]);

// ----- a phone's «⋯» of an open Space: what the top bar has no room for -----
const moreBtnEl = ref<HTMLButtonElement | null>(null);
const moreAt = ref<{ x: number; y: number } | null>(null);
function toggleMore(): void {
  if (moreAt.value) return closeMore();
  const box = moreBtnEl.value?.getBoundingClientRect();
  if (box) moreAt.value = { x: box.right, y: box.bottom + 8 };
}
function closeMore(): void {
  moreAt.value = null;
  moreBtnEl.value?.focus({ preventScroll: true });
}
const moreGroups = computed(() => {
  const groups: ExplorerContextMenuViewGroup[] = [{
    id: 'aspect',
    label: t('galleryRatioGrid'),
    value: prefs.galleryAspectMode.value,
    options: [
      { value: 'square', label: t('gallerySquareGrid'), icon: LayoutGrid },
      { value: 'ratio', label: t('galleryRatioGrid'), icon: RectangleHorizontal },
    ],
  }];
  const space = spaces.value.find((s) => s.id === effectiveAlbumId.value);
  if (space && space.role !== 'owner') {
    groups.push({ id: 'leave', label: t('spaceLeave'), value: 'stay', options: [{ value: 'leave', label: t('spaceLeave'), icon: LogOut }] });
  }
  return groups;
});
function onPickMore(groupId: string): void {
  if (groupId === 'aspect') prefs.toggleGalleryAspectMode();
  else void leaveSpace();
}

async function leaveSpace(): Promise<void> {
  const id = effectiveAlbumId.value;
  const me = getCurrentUser()?.id;
  if (!id || !me) return;
  const name = albumName.value || spaces.value.find((s) => s.id === id)?.name || '';
  const confirmed = await confirmDialog({
    title: t('spaceLeaveTitle').replace('{name}', name),
    confirmLabel: t('spaceLeave'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  try {
    await spacesApi.removeMember(id, me);
    await loadSpaces(true);
    clearAlbumFilter();
  } catch (error) {
    toast.show(error instanceof Error && error.message ? error.message : t('spaceActionFailed'), 'error');
  }
}

/** The round «+» of the dashboard: pick files for this very Space. */
function addToSpace(): void {
  albumUploadInputRef.value?.click();
}

function onAlbumHeroFileChange(e: Event): void {
  const input = e.target as HTMLInputElement | null;
  const files = Array.from(input?.files ?? []);
  if (input) input.value = '';
  if (files.length === 0) return;
  for (const file of files) {
    registerUploadedFilePreview(file);
  }
  emit('upload-files-to-target', { files, target: resolveFallbackGalleryDropTarget() });
}

const loadedStorageFolders = ref<GalleryStorageFolder[]>([]);
const allStorageFolders = computed<readonly GalleryStorageFolder[]>(() => props.folders ?? loadedStorageFolders.value);
let storageFoldersRequested = false;

async function ensureStorageFolders(): Promise<void> {
  if (props.folders !== undefined || storageFoldersRequested) return;
  storageFoldersRequested = true;
  try {
    if (typeof resourceFolders?.list !== 'function') return;
    const res = await resourceFolders.list();
    const own = (res.own ?? []).map((f: ResourceFolderSummary) => ({
      id: f.id,
      name: f.name,
      parentId: f.parentId ?? null,
      sortOrder: f.sortOrder,
      role: f.role ?? ('owner' as const),
    }));
    const shared = (res.shared ?? []).map((f: ResourceFolderSummary) => ({
      id: f.id,
      name: f.name,
      parentId: f.parentId ?? null,
      sortOrder: f.sortOrder,
      role: f.role ?? ('read' as const),
    }));
    loadedStorageFolders.value = [...own, ...shared];
  } catch {
    // Standalone or mock mode without resource folders API
  }
}

function collectSubtreeIds(rootId: string, list: readonly GalleryStorageFolder[]): Set<string> {
  const byParent = new Map<string, string[]>();
  for (const f of list) {
    if (!f.parentId) continue;
    const bucket = byParent.get(f.parentId) ?? [];
    bucket.push(f.id);
    byParent.set(f.parentId, bucket);
  }
  const out = new Set<string>([rootId]);
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const childId of byParent.get(cur) ?? []) {
      if (!out.has(childId)) {
        out.add(childId);
        queue.push(childId);
      }
    }
  }
  return out;
}

const ownHomeSubtreeIds = computed<Set<string>>(() => {
  const ids = new Set<string>();
  for (const f of allStorageFolders.value) {
    if (f.role !== 'read') ids.add(f.id);
  }
  return ids;
});

const effectiveAllowedFolderIds = computed<ReadonlySet<string> | null>(() => {
  const fid = props.externalFolderId;
  if (!fid) return null;
  if (fid === 'root') {
    return ownHomeSubtreeIds.value.size > 0 ? ownHomeSubtreeIds.value : null;
  }
  return collectSubtreeIds(fid, allStorageFolders.value);
});

const selected = shallowRef<Set<string>>(new Set());
const focusedId = ref<string | null>(null);
const focusedItemCache = ref<ViewerMediaItem | null>(null);
let preserveFocusForShowFolder = false;
const panelOpen = ref(false);
const panelId = ref<string | null>(null);
const panelEpoch = ref(0);
const panelWidth = ref(PANEL_DEFAULT_W);
const panelDragging = ref(false);
const sortMenuOpen = ref(false);
const viewer = shallowRef<{ items: ViewerMediaItem[]; index: number } | null>(null);
const viewerItem = computed<ViewerMediaItem | null>(() => viewer.value?.items[viewer.value.index] ?? null);
const currentId = computed(() => viewerItem.value?.fileId ?? focusedId.value ?? panelId.value);

// ----- Yandex Disk Media Mode -----
type YandexViewerMediaItem = ViewerMediaItem & {
  yandexPath: string;
  folderName: string;
  publicUrl?: string | null;
};

const YANDEX_ID_PREFIX = 'yandex:';
const isYandexFileId = (fileId: string | null | undefined): boolean =>
  typeof fileId === 'string' && fileId.startsWith(YANDEX_ID_PREFIX);
const yandexPathFromFileId = (fileId: string): string =>
  fileId.startsWith(YANDEX_ID_PREFIX) ? fileId.slice(YANDEX_ID_PREFIX.length) : fileId;

const isYandexMode = computed(() => props.externalYandexPath !== null && props.externalYandexPath !== undefined);

function yandexFolderDisplayName(path: string): string {
  if (!path || path === '/') return t('yandexDisk');
  return path.split('/').filter(Boolean).pop() || t('yandexDisk');
}

const yandexScopeName = computed(() =>
  props.externalYandexPath !== null && props.externalYandexPath !== undefined
    ? yandexFolderDisplayName(props.externalYandexPath)
    : '',
);

function yandexItemToViewerMedia(item: YandexItem): YandexViewerMediaItem {
  const isVideo = isYandexVideoItem(item);
  const fileId = `${YANDEX_ID_PREFIX}${item.path}`;
  const parentPath = yandexParentPath(item.path);
  const uploadedAt = item.createdAt ?? item.modifiedAt ?? null;
  const modifiedAt = item.modifiedAt ?? item.createdAt ?? null;
  const exifTakenAt = item.takenAt || null;
  const takenAt = exifTakenAt ?? item.createdAt ?? item.modifiedAt ?? new Date().toISOString();
  const folderLabel = yandexFolderDisplayName(parentPath);
  return {
    fileId,
    hash: item.md5 || fileId,
    name: item.name,
    mime: item.mime || (isVideo ? 'video/mp4' : 'image/jpeg'),
    kind: isVideo ? 'video' : 'photo',
    processed: false,
    takenAt,
    localTakenAt: takenAt,
    uploadedAt,
    modifiedAt,
    dateSource: exifTakenAt ? 'exif' : 'file',
    width: null,
    height: null,
    durationSec: null,
    bytes: item.size ?? 0,
    folderId: parentPath,
    favorite: prefs.isFavorite(fileId),
    albumIds: [],
    thumbhash: null,
    share: null,
    previewSrc: yandexPreviewUrl(item),
    noReferrer: true,
    sizeBytes: item.size ?? undefined,
    mimeType: item.mime || undefined,
    md5: item.md5 ?? null,
    gpsLat: item.gpsLat ?? null,
    gpsLon: item.gpsLon ?? null,
    folderName: folderLabel,
    folderSortPath: yandexHierarchyLabel(parentPath),
    yandexPath: item.path,
    publicUrl: item.publicUrl,
    resolveOriginalUrl: async () => (await yandexDisk.downloadLink(item.path)).href,
    ...(isVideo
      ? {
          resolveStreamFallbackUrl: async () =>
            resolveDownloadUrl((await yandexDisk.streamLink(item.path)).url),
        }
      : {}),
    downloadAction: async () => {
      const { href } = await yandexDisk.downloadLink(item.path);
      downloadYandexLink(href, item.name);
    },
  };
}

function spaceFeedYandexItemToViewerMedia(spaceId: string, item: SpaceFeedItem): YandexViewerMediaItem | null {
  if (item.origin !== 'yandex' || !item.path) return null;
  const mime = (item.mime ?? '').toLowerCase();
  const isVideo = isYandexVideoItem({ name: item.name, mime: item.mime, mediaType: item.mediaType });
  const isImage = !isVideo && (item.mediaType === 'image' || mime.startsWith('image/'));
  if (!isVideo && !isImage) return null;
  const fileId = `${YANDEX_ID_PREFIX}${item.path}`;
  const parentPath = yandexParentPath(item.path);
  const exifTakenAt = item.takenAt || null;
  const uploadedAt = item.updatedAt || null;
  const modifiedAt = item.updatedAt || null;
  const takenAt = exifTakenAt ?? item.updatedAt ?? new Date().toISOString();
  const folderLabel = yandexFolderDisplayName(parentPath);
  const previewSrc = item.previewUrl ? resolveDownloadUrl(item.previewUrl) : null;
  const sourceId = item.sourceId;
  const yPath = item.path;
  const meId = typeof getCurrentUser === 'function' ? getCurrentUser()?.id ?? null : null;
  const owner = item.owner ?? item.addedBy;
  const ownedByOther = Boolean(meId && owner?.id && owner.id !== meId);
  return {
    fileId,
    hash: item.hash || fileId,
    name: item.name,
    mime: item.mime || (isVideo ? 'video/mp4' : 'image/jpeg'),
    kind: isVideo ? 'video' : 'photo',
    processed: false,
    takenAt,
    localTakenAt: takenAt,
    uploadedAt,
    modifiedAt,
    dateSource: exifTakenAt ? 'exif' : 'file',
    width: null,
    height: null,
    durationSec: null,
    bytes: item.size ?? 0,
    folderId: parentPath,
    favorite: prefs.isFavorite(fileId),
    albumIds: [spaceId],
    thumbhash: null,
    share: ownedByOther
      ? {
          rootFolderId: sourceId ?? spaceId,
          rootName: folderLabel,
          ownerId: owner!.id,
          ownerName: owner!.name ?? '',
        }
      : null,
    previewSrc,
    noReferrer: true,
    sizeBytes: item.size ?? undefined,
    mimeType: item.mime || undefined,
    folderName: folderLabel,
    yandexPath: yPath,
    publicUrl: null,
    resolveOriginalUrl: async () => {
      if (sourceId && typeof spacesApi?.yandexDownload === 'function') {
        return (await spacesApi.yandexDownload(spaceId, sourceId, yPath)).href;
      }
      return (await yandexDisk.downloadLink(yPath)).href;
    },
    ...(isVideo
      ? {
          resolveStreamFallbackUrl: async () => {
            if (sourceId && typeof spacesApi?.yandexStreamLink === 'function') {
              return resolveDownloadUrl((await spacesApi.yandexStreamLink(spaceId, sourceId, yPath)).url);
            }
            return resolveDownloadUrl((await yandexDisk.streamLink(yPath)).url);
          },
        }
      : {}),
    downloadAction: async () => {
      const res = sourceId && typeof spacesApi?.yandexDownload === 'function'
        ? await spacesApi.yandexDownload(spaceId, sourceId, yPath)
        : await yandexDisk.downloadLink(yPath);
      downloadYandexLink(res.href, item.name);
    },
  };
}

const YANDEX_FOLDER_PAGE_LIMIT = 100;
/** How many of the newest «Недавние» shows. */
const RECENT_LIMIT = 24;
const yandexRawItems = shallowRef<YandexItem[]>([]);
const yandexLoading = ref(false);
const yandexLoadingMore = ref(false);
const yandexHasMore = ref(false);
let yandexNextCursor: string | null = null;
let yandexAbort: AbortController | null = null;
let yandexLoadMoreAbort: AbortController | null = null;
let yandexLoadSeq = 0;
let yandexRevalidating = false;
let yandexLoadedDateMode: YandexMediaDateMode = 'taken';
let yandexLoadedSortDir: YandexMediaSortDir = 'desc';

const activeYandexDateSort = computed<{ dateMode: YandexMediaDateMode; sortDir: YandexMediaSortDir }>(() => {
  const spec = view.feedParams.value.sort.find((s) => s.key === 'date');
  const rawSub = spec?.sub ?? view.state.value.subs.date;
  const dateMode: YandexMediaDateMode =
    rawSub === 'uploaded' || rawSub === 'modified' || rawSub === 'taken'
      ? rawSub
      : 'taken';
  const isDesc = spec ? spec.desc : view.state.value.dirs.date;
  const sortDir: YandexMediaSortDir = isDesc ? 'desc' : 'asc';
  return { dateMode, sortDir };
});

function abortYandexLoadMore(): void {
  yandexLoadMoreAbort?.abort();
  yandexLoadMoreAbort = null;
}

const yandexFeedItems = computed<YandexViewerMediaItem[]>(() =>
  yandexRawItems.value.map(yandexItemToViewerMedia).filter(matchesSearchTypeFilter),
);

let albumLoadSeq = 0;
const albumMetaLoading = ref(false);
const albumYandexRawItems = shallowRef<YandexItem[]>([]);
const albumYandexSpaceFeedItems = shallowRef<{ spaceId: string; items: SpaceFeedItem[] } | null>(null);

/** The «Владелец» key groups by these; nobody named means the user's own Disk. */
function withOwner<T extends ViewerMediaItem>(item: T, owner?: { id: string; name: string | null }): T {
  const me = getCurrentUser();
  return { ...item, ownerId: owner?.id ?? me?.id, ownerName: owner ? owner.name : me?.name ?? null };
}

const albumYandexFeedItems = computed<YandexViewerMediaItem[]>(() => {
  const albId = effectiveAlbumId.value;
  if (!albId) return [];
  const byId = new Map<string, YandexViewerMediaItem>();
  const inSpace = albumYandexSpaceFeedItems.value?.spaceId === albId ? albumYandexSpaceFeedItems.value.items : [];
  // Whose a file is, the Space says; what it does not list was read from the user's own Disk.
  const owners = new Map(inSpace.map((it) => [`${YANDEX_ID_PREFIX}${it.path}`, it.owner ?? it.addedBy]));
  for (const raw of albumYandexRawItems.value) {
    const mapped = yandexItemToViewerMedia(raw);
    mapped.albumIds = [albId];
    byId.set(mapped.fileId, withOwner(mapped, owners.get(mapped.fileId)));
  }
  for (const sItem of inSpace) {
    const mapped = spaceFeedYandexItemToViewerMedia(albId, sItem);
    if (mapped && !byId.has(mapped.fileId)) {
      byId.set(mapped.fileId, withOwner(mapped, owners.get(mapped.fileId)));
    }
  }
  return [...byId.values()];
});

const isFocusedScopeActive = computed(
  () => isYandexMode.value || Boolean(props.externalFolderId) || Boolean(effectiveAlbumId.value),
);

watch(
  isFocusedScopeActive,
  (active) => {
    if (active) {
      yandexLib.pauseBackgroundLoads?.();
    }
  },
  { immediate: true, flush: 'sync' },
);

const isPhotoSectionWithYandex = computed(() =>
  !effectiveAlbumId.value
  && !props.externalFolderId
  && !isYandexMode.value
  && selectedPeople.value.length === 0
  && props.activeSection !== 'trash'
  && props.activeSection !== 'favorites',
);

function hubYandexFeedItemToViewerMedia(item: FeedItem): YandexViewerMediaItem {
  const yPath = yandexPathFromFileId(item.fileId);
  const parentPath = item.folderId || yandexParentPath(yPath);
  const isVideo = item.kind === 'video';
  const resolvedPreview = thumbSrcFor(item);
  return {
    ...item,
    source: 'yandex',
    favorite: prefs.isFavorite(item.fileId),
    previewSrc: resolvedPreview,
    sizeBytes: item.bytes,
    mimeType: item.mime,
    folderName: yandexFolderDisplayName(parentPath),
    folderSortPath: yandexHierarchyLabel(parentPath),
    yandexPath: yPath,
    resolveOriginalUrl: async () => (await yandexDisk.downloadLink(yPath)).href,
    ...(isVideo
      ? {
          resolveStreamFallbackUrl: async () =>
            resolveDownloadUrl((await yandexDisk.streamLink(yPath)).url),
        }
      : {}),
    downloadAction: async () => {
      const { href } = await yandexDisk.downloadLink(yPath);
      downloadYandexLink(href, item.name);
    },
  };
}

function normalizeViewerItem(item: ViewerMediaItem): ViewerMediaItem {
  if (!isYandexFileId(item.fileId)) return item;
  const fav = prefs.isFavorite(item.fileId);
  if (item.resolveOriginalUrl && item.downloadAction) {
    return item.favorite === fav ? item : { ...item, favorite: fav };
  }
  return hubYandexFeedItemToViewerMedia(item);
}

const isFavoritesSection = computed(() =>
  !effectiveAlbumId.value
  && !props.externalFolderId
  && !isYandexMode.value
  && selectedPeople.value.length === 0
  && props.activeSection === 'favorites',
);

const YANDEX_LOOKUP_BATCH_SIZE = 500;
const favoriteYandexItems = shallowRef<YandexViewerMediaItem[]>([]);
const favoriteYandexLoading = ref(false);
let favLookupSeq = 0;
let favLookupAbort: AbortController | null = null;

const favoriteYandexPaths = computed<string[]>(() => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of prefs.favorites.value) {
    if (!isYandexFileId(id)) continue;
    const p = yandexPathFromFileId(id);
    if (!p || seen.has(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
});

async function loadFavoriteYandexItems(paths: readonly string[]): Promise<void> {
  favLookupAbort?.abort();
  favLookupAbort = null;
  const seq = ++favLookupSeq;
  if (paths.length === 0 || !isYandexAvailable.value) {
    favoriteYandexItems.value = [];
    favoriteYandexLoading.value = false;
    return;
  }
  const controller = new AbortController();
  favLookupAbort = controller;
  favoriteYandexLoading.value = true;
  const prevByPath = new Map<string, YandexViewerMediaItem>();
  for (const prevItem of favoriteYandexItems.value) {
    prevByPath.set(prevItem.yandexPath, prevItem);
  }
  const collected: YandexViewerMediaItem[] = [];
  const seenIds = new Set<string>();
  try {
    for (let i = 0; i < paths.length; i += YANDEX_LOOKUP_BATCH_SIZE) {
      if (seq !== favLookupSeq || controller.signal.aborted) return;
      const batch = paths.slice(i, i + YANDEX_LOOKUP_BATCH_SIZE);
      try {
        const items = await yandexDisk.lookupMedia(batch, controller.signal);
        if (seq !== favLookupSeq || controller.signal.aborted) return;
        for (const item of items) {
          if (!seenIds.has(item.fileId)) {
            seenIds.add(item.fileId);
            collected.push(hubYandexFeedItemToViewerMedia(item));
          }
        }
      } catch {
        if (seq !== favLookupSeq || controller.signal.aborted) return;
        for (const p of batch) {
          const prevItem = prevByPath.get(p);
          if (prevItem && !seenIds.has(prevItem.fileId)) {
            seenIds.add(prevItem.fileId);
            collected.push(prevItem);
          }
        }
      }
    }
    if (seq !== favLookupSeq || controller.signal.aborted) return;
    favoriteYandexItems.value = collected;
  } finally {
    if (seq === favLookupSeq) {
      favoriteYandexLoading.value = false;
    }
  }
}

const supplementaryFeedItems = computed<ViewerMediaItem[] | null>(() => {
  if (isYandexMode.value) return null;
  if (effectiveAlbumId.value) {
    return albumYandexFeedItems.value.length > 0 ? albumYandexFeedItems.value : null;
  }
  if (isFavoritesSection.value) {
    // Favourites of the user's own Disk.
    const list = favoriteYandexItems.value.filter((item) => prefs.isFavorite(item.fileId)).map((item) => withOwner(item));
    return list.length > 0 ? list : null;
  }
  return null;
});

async function loadYandexMedia(path: string, force = false): Promise<void> {
  yandexAbort?.abort();
  abortYandexLoadMore();
  const controller = new AbortController();
  yandexAbort = controller;
  const seq = ++yandexLoadSeq;
  yandexLoadingMore.value = false;
  yandexRevalidating = false;

  const { dateMode, sortDir } = activeYandexDateSort.value;
  const cacheMatchesSort = (entry: CachedYandexFolderEntry): boolean =>
    !entry.hasMore ||
    ((entry.dateMode ?? 'taken') === dateMode && (entry.sortDir ?? 'desc') === sortDir);

  const applyCached = (entry: CachedYandexFolderEntry): void => {
    yandexRawItems.value = entry.items;
    yandexNextCursor = entry.nextCursor;
    yandexHasMore.value = Boolean(entry.hasMore && entry.nextCursor);
    yandexLoadedDateMode = entry.dateMode ?? dateMode;
    yandexLoadedSortDir = entry.sortDir ?? sortDir;
    yandexLoading.value = false;
  };

  let cached: CachedYandexFolderEntry | null = !force ? getYandexCacheMemory(path) : null;
  if (cached && !cacheMatchesSort(cached)) {
    cached = null;
  }
  if (cached) {
    applyCached(cached);
  } else {
    yandexRawItems.value = [];
    yandexNextCursor = null;
    yandexHasMore.value = false;
    yandexLoading.value = true;
  }

  if (!force && !cached) {
    const idbHit = await getCachedYandexFolder(path);
    if (seq !== yandexLoadSeq || controller.signal.aborted) return;
    if (idbHit && cacheMatchesSort(idbHit)) {
      cached = idbHit;
      applyCached(cached);
    }
  }

  if (cached && Date.now() - cached.savedAt < YANDEX_CACHE_REVALIDATE_MS) {
    if (yandexAbort === controller) {
      yandexAbort = null;
    }
    return;
  }
  const isSilentRevalidate = Boolean(cached);
  yandexRevalidating = true;

  try {
    const page = await yandexDisk.listMediaPage(path, {
      limit: YANDEX_FOLDER_PAGE_LIMIT,
      dateMode,
      sortDir,
      signal: controller.signal,
      ...(force ? { refresh: '1' as const } : {}),
    });
    if (seq !== yandexLoadSeq || controller.signal.aborted) return;
    abortYandexLoadMore();
    yandexLoadingMore.value = false;
    const seen = new Set<string>();
    const pageItems: YandexItem[] = [];
    for (const item of page.items ?? []) {
      if (item?.path && !seen.has(item.path)) {
        seen.add(item.path);
        pageItems.push(item);
      }
    }
    yandexRawItems.value = pageItems;
    yandexNextCursor = page.nextCursor ?? null;
    yandexHasMore.value = Boolean(page.hasMore && yandexNextCursor);
    yandexLoadedDateMode = dateMode;
    yandexLoadedSortDir = sortDir;
    yandexLoading.value = false;
    void setCachedYandexFolder(path, {
      items: yandexRawItems.value,
      nextCursor: yandexNextCursor,
      hasMore: yandexHasMore.value,
      dateMode,
      sortDir,
    });
  } catch (err) {
    if (seq !== yandexLoadSeq || controller.signal.aborted) return;
    if (!isSilentRevalidate) {
      yandexRawItems.value = [];
      yandexNextCursor = null;
      yandexHasMore.value = false;
      if ((err as { name?: string })?.name !== 'AbortError') {
        toast.show(t('yandexLoadFailed'), 'error');
      }
    }
  } finally {
    if (yandexAbort === controller) {
      yandexAbort = null;
    }
    if (seq === yandexLoadSeq) {
      yandexRevalidating = false;
      yandexLoading.value = false;
    }
  }
}

async function loadMoreYandexFolder(): Promise<void> {
  if (!isYandexMode.value || props.externalYandexPath === null || props.externalYandexPath === undefined) return;
  if (yandexLoading.value || yandexRevalidating || yandexLoadingMore.value || !yandexHasMore.value || !yandexNextCursor) return;

  const path = props.externalYandexPath;
  const cursor = yandexNextCursor;
  const dateMode = yandexLoadedDateMode;
  const sortDir = yandexLoadedSortDir;
  const seq = yandexLoadSeq;
  yandexLoadMoreAbort?.abort();
  const controller = new AbortController();
  yandexLoadMoreAbort = controller;
  yandexLoadingMore.value = true;
  try {
    const page = await yandexDisk.listMediaPage(path, {
      limit: YANDEX_FOLDER_PAGE_LIMIT,
      cursor,
      dateMode,
      sortDir,
      signal: controller.signal,
    });
    if (seq !== yandexLoadSeq || controller.signal.aborted) return;
    const seen = new Set(yandexRawItems.value.map((it) => it.path));
    const appended: YandexItem[] = [];
    for (const item of page.items ?? []) {
      if (item?.path && !seen.has(item.path)) {
        seen.add(item.path);
        appended.push(item);
      }
    }
    if (appended.length > 0) {
      yandexRawItems.value = [...yandexRawItems.value, ...appended];
    }
    const next = page.nextCursor ?? null;
    yandexNextCursor = next && next !== cursor ? next : null;
    yandexHasMore.value = Boolean(page.hasMore && yandexNextCursor);
    void setCachedYandexFolder(path, {
      items: yandexRawItems.value,
      nextCursor: yandexNextCursor,
      hasMore: yandexHasMore.value,
      dateMode,
      sortDir,
    });
  } catch (err) {
    if (seq !== yandexLoadSeq || controller.signal.aborted) return;
    yandexNextCursor = null;
    yandexHasMore.value = false;
    if ((err as { name?: string })?.name !== 'AbortError') {
      toast.show(t('yandexLoadFailed'), 'error');
    }
  } finally {
    if (yandexLoadMoreAbort === controller) {
      yandexLoadMoreAbort = null;
    }
    if (seq === yandexLoadSeq) {
      yandexLoadingMore.value = false;
    }
  }
}

function onFeedReachEnd(): void {
  if (isYandexMode.value) {
    void loadMoreYandexFolder();
  }
}

function clearYandexPath(): void {
  searchScopeMode.value = 'current';
  clearSelection();
  emit('select-yandex-path', null);
}

const panelItem = computed<ViewerMediaItem | null>(() => {
  const id = panelId.value;
  if (!id) return null;
  const found = findLoadedItem(id);
  if (found) return found;
  if (focusedItemCache.value?.fileId === id) return normalizeViewerItem(focusedItemCache.value);
  return null;
});
const isPanelItemYandex = computed(() => isYandexFileId(panelId.value) || isYandexFileId(panelItem.value?.fileId));

const query = ref('');
const searchQuery = ref('');
const searchScopeMode = ref<InlineSearchScopeMode>('current');
const searchTypeFilter = ref<InlineSearchTypeFilter>('all');
const searchSelectedTags = ref<string[]>([]);

function matchesSearchTypeFilter(item: Pick<ViewerMediaItem, 'kind'>): boolean {
  if (searchTypeFilter.value === 'photo') return item.kind !== 'video';
  if (searchTypeFilter.value === 'video') return item.kind === 'video';
  return true;
}

const effectiveFeedFilter = computed<PhotosViewState['filter']>(() => {
  if (searchTypeFilter.value === 'photo') return 'photo';
  if (searchTypeFilter.value === 'video') return 'video';
  if (effectiveAlbumId.value || props.externalFolderId || isYandexMode.value) return 'all';
  if (props.activeSection === 'photos') return 'photo';
  if (props.activeSection === 'videos') return 'video';
  if (props.activeSection === 'favorites') return 'fav';
  return 'all';
});

watch(
  effectiveFeedFilter,
  (nextFilter) => {
    view.setFilter(nextFilter);
  },
  { immediate: true },
);

watch(
  () => view.feedParams.value.levels,
  (lvls) => {
    if (lvls.includes('folder') && props.folders === undefined && !isPhotosMock()) {
      void ensureStorageFolders();
    }
  },
  { immediate: true },
);

const deferInitialFeedLoad = computed(
  () => !yandexStartupReady.value && isPhotoSectionWithYandex.value && effectiveFeedFilter.value !== 'fav' && !mockMode,
);

const feedParams = computed(() => {
  const base = view.feedParams.value;
  const filter = effectiveFeedFilter.value;
  const sources: FeedSource[] =
    isPhotoSectionWithYandex.value && filter !== 'fav' && isYandexAvailable.value
      ? ['qspace', 'yandex']
      : ['qspace'];
  // A Yandex folder is listed here, not by the hub, and is the user's own: no owners to group by.
  const skip = (key: SortKey) => (key === 'owner' && isYandexMode.value) || (key === 'album' && Boolean(effectiveAlbumId.value));
  const levels = base.levels.filter((key) => !skip(key));
  const activePeopleIds = selectedPeople.value;
  return {
    ...base,
    filter,
    sources: activePeopleIds.length > 0 && facesEnabled ? (['qspace'] as FeedSource[]) : sources,
    shared: props.activeSection === 'mine' || (props.activeSection === 'people' && peopleScope.value === 'mine') ? false : base.shared,
    sort: base.sort.filter((s) => !skip(s.key)),
    levels: levels.length > 0 ? levels : (['date'] as SortKey[]),
    ...(effectiveAlbumId.value ? { albumId: effectiveAlbumId.value } : {}),
    ...(activePeopleIds.length > 0 && facesEnabled ? { personIds: [...activePeopleIds] } : {}),
  };
});

const effectiveCaptionOnTile = computed(() => (
  effectiveAlbumId.value
    ? view.captionOnTile.value.filter((k) => k !== 'album')
    : view.captionOnTile.value
));

// ----- search (unified S2 inline search + live CLIP/hybrid POST /api/photos/search) -----

type SearchError = '' | 'unavailable' | 'failed';
const searchItems = shallowRef<FeedItem[]>([]);
const searchCursor = ref<string | null>(null);
const searchLoading = ref(false);
const searchError = ref<SearchError>('');
const searchActive = computed(() => searchQuery.value !== '');
const showPeopleGrid = computed(
  () =>
    props.activeSection === 'people'
    && selectedPeople.value.length === 0
    && !effectiveAlbumId.value
    && !props.externalFolderId
    && !isYandexMode.value
    && !searchActive.value,
);
const isPersonPage = computed(() => (
  props.activeSection === 'people'
  && selectedPeople.value.length > 0
  && !effectiveAlbumId.value
  && !props.externalFolderId
  && !isYandexMode.value
));
const showPeopleStrip = computed(() => (
  facesEnabled
  && !searchActive.value
  && !showPeopleGrid.value
  && !isPersonPage.value
  && props.activeSection !== 'trash'
  && props.activeSection !== 'videos'
  && !isYandexMode.value
  && contextStripPeople.value.length > 0
));
const showAlbumHero = computed(() => (
  !searchActive.value
  && !showPeopleGrid.value
  && props.activeSection !== 'trash'
  && (Boolean(effectiveAlbumId.value) || isPersonPage.value || showPeopleStrip.value)
));
const mobileSearchExpanded = ref(false);
const { canGoBack, goBack } = useAppBack();
const isMobileTopbar = useMediaQuery(LAYOUT.dashboardDrawer);

const scopeLabel = computed<string | null>(() => {
  if (isYandexMode.value) return yandexScopeName.value;
  if (effectiveAlbumId.value) return albumName.value || spaces.value.find((s) => s.id === effectiveAlbumId.value)?.name || effectiveAlbumId.value;
  if (props.externalFolderId) return folderName.value || homeFolderLabel.value;
  if (props.activeSection === 'photos') return t('galleryPhotosOnly');
  if (props.activeSection === 'videos') return t('galleryVideos');
  if (props.activeSection === 'favorites') return t('galleryFavorites');
  if (props.activeSection === 'recent') return t('galleryRecent');
  if (props.activeSection === 'mine') return t('galleryMine');
  if (props.activeSection === 'people') return t('galleryPeople');
  return null;
});

const filtersStripSlotEl = ref<HTMLElement | null>(null);
const filtersStripMeasuredHeight = ref(0);
let filtersStripResizeObserver: ResizeObserver | null = null;

const galleryStripTypes = computed<string[]>(() =>
  searchTypeFilter.value && searchTypeFilter.value !== 'all' ? [searchTypeFilter.value] : [],
);
const galleryStripFavorites = computed<boolean>(() =>
  props.activeSection === 'favorites' && (searchActive.value || galleryStripTypes.value.length > 0 || searchSelectedTags.value.length > 0),
);
const galleryStripChips = computed<ActiveFilterChip[]>(() => {
  if (showPeopleGrid.value || isPersonPage.value || showPeopleStrip.value || !facesEnabled) return [];
  const byId = new Map<string, PersonSummary>([
    ...allPeopleData.value.map((p): [string, PersonSummary] => [p.id, p]),
    ...contextStripPeople.value.map((p): [string, PersonSummary] => [p.id, p]),
  ]);
  return selectedPeople.value.map((pid) => {
    const p = byId.get(pid);
    const rawThumb = p?.thumbUrl;
    const avatarUrl = rawThumb
      ? rawThumb.startsWith('data:') || rawThumb.startsWith('blob:') || rawThumb.startsWith('http')
        ? rawThumb
        : resolveDownloadUrl(rawThumb, API_BASE)
      : null;
    return {
      id: pid,
      kind: 'person',
      label: p?.name.trim() || t('galleryPeopleUnnamed'),
      avatarUrl,
    };
  });
});

const hasActiveFiltersStrip = computed<boolean>(() => (
  galleryStripTypes.value.length > 0
  || searchSelectedTags.value.length > 0
  || galleryStripChips.value.length > 0
  || galleryStripFavorites.value
  || (Boolean(scopeLabel.value) && (searchActive.value || searchScopeMode.value === 'global'))
  || searchActive.value
));
const filtersStripHeightCss = computed<string>(() => {
  if (!hasActiveFiltersStrip.value) return '0px';
  const measured = Math.round(filtersStripMeasuredHeight.value);
  return `${measured > 0 ? measured : 38}px`;
});

function syncFiltersStripHeight(): void {
  const el = filtersStripSlotEl.value;
  if (!el || !hasActiveFiltersStrip.value) {
    filtersStripMeasuredHeight.value = 0;
    return;
  }
  const rect = el.getBoundingClientRect();
  filtersStripMeasuredHeight.value = rect.height || el.offsetHeight || 0;
}

watch([filtersStripSlotEl, hasActiveFiltersStrip], async ([el, active]) => {
  filtersStripResizeObserver?.disconnect();
  filtersStripResizeObserver = null;
  if (!active || !el) {
    filtersStripMeasuredHeight.value = 0;
    return;
  }
  await nextTick();
  syncFiltersStripHeight();
  if (typeof ResizeObserver !== 'undefined') {
    filtersStripResizeObserver = new ResizeObserver(() => {
      syncFiltersStripHeight();
    });
    filtersStripResizeObserver.observe(el);
  }
}, { immediate: true });


function onUpdateSearchSelectedTags(nextTags: string[]): void {
  const cleaned = [...new Set(nextTags.map((tItem) => tItem.trim().replace(/^#+/, '').trim()).filter(Boolean))];
  searchSelectedTags.value = cleaned;
  if (!cleaned.length) {
    if (query.value.trim()) clearSearch();
    return;
  }
  inlineSearchRef.value?.close?.();
  cancelSearchTimer();
  query.value = cleaned.join(' ');
  startSearch();
}
function onGalleryStripRemoveType(): void {
  searchTypeFilter.value = 'all';
}
function onGalleryStripRemoveTag(tag: string): void {
  const lower = tag.trim().replace(/^#+/, '').trim().toLowerCase();
  const remaining = searchSelectedTags.value.filter((item) => item.toLowerCase() !== lower);
  onUpdateSearchSelectedTags(remaining);
}
function onGalleryStripSetScopeMode(mode: InlineSearchScopeMode): void {
  searchScopeMode.value = mode;
}
function onGalleryStripRemoveScope(): void {
  searchScopeMode.value = 'global';
}
function onGalleryStripRemoveFavorites(): void {
  searchScopeMode.value = 'global';
}
function onGalleryStripRemoveChip(chip: ActiveFilterChip): void {
  if (chip.kind === 'person') {
    selectedPeople.value = selectedPeople.value.filter((id) => id !== chip.id);
  }
}
function onGalleryStripResetAll(): void {
  searchTypeFilter.value = 'all';
  searchSelectedTags.value = [];
  if (!isPersonPage.value) selectedPeople.value = [];
  searchScopeMode.value = 'current';
  clearSearch();
}

function matchesActiveFolderScope(item: FeedItem): boolean {
  const fid = props.externalFolderId;
  if (!fid) return true;
  if (fid === 'root') {
    if (item.share) return false;
    const allowed = effectiveAllowedFolderIds.value;
    if (allowed && allowed.size > 0) {
      return item.folderId === null || allowed.has(item.folderId);
    }
    return true;
  }
  const allowed = effectiveAllowedFolderIds.value;
  if (allowed && allowed.size > 0) {
    return Boolean(item.folderId && allowed.has(item.folderId));
  }
  return item.folderId === fid;
}

function matchesActiveSectionScope(item: ViewerMediaItem): boolean {
  if (searchScopeMode.value !== 'current' || effectiveAlbumId.value || props.externalFolderId || isYandexMode.value) {
    return true;
  }
  if (props.activeSection === 'photos') return item.kind !== 'video';
  if (props.activeSection === 'videos') return item.kind === 'video';
  if (props.activeSection === 'favorites') {
    return isYandexFileId(item.fileId) ? prefs.isFavorite(item.fileId) : item.favorite;
  }
  return true;
}

function itemMatchesScope(item: FeedItem): boolean {
  if (searchScopeMode.value !== 'current') return true;
  if (effectiveAlbumId.value) {
    if (item.albumIds.includes(effectiveAlbumId.value)) return true;
    if (item.folderId && albumSourceFolderIds.value.has(item.folderId)) return true;
    return false;
  }
  if (props.externalFolderId) {
    return matchesActiveFolderScope(item);
  }
  return matchesActiveSectionScope(item);
}

const isYandexScopedSearch = computed(() => isYandexMode.value && searchScopeMode.value === 'current');
const shouldSearchYandexHub = computed(() =>
  isYandexAvailable.value
  && !isYandexScopedSearch.value
  && (
    searchScopeMode.value !== 'current'
    || (!effectiveAlbumId.value && !props.externalFolderId && !isYandexMode.value && props.activeSection !== 'trash')
  ),
);
const yandexSearchItems = shallowRef<YandexViewerMediaItem[]>([]);
let searchYandexAbort: AbortController | null = null;

function matchesYandexSearchQuery(item: ViewerMediaItem, qLower: string): boolean {
  if (!qLower) return true;
  const name = (item.name || '').toLowerCase();
  const folder = (item.folderId || '').toLowerCase();
  const yPath = (
    (item as YandexViewerMediaItem).yandexPath
    || (isYandexFileId(item.fileId) ? yandexPathFromFileId(item.fileId) : '')
  ).toLowerCase();
  return name.includes(qLower) || folder.includes(qLower) || yPath.includes(qLower);
}

const scopedSearchItems = computed<ViewerMediaItem[]>(() => {
  const qLower = searchQuery.value.trim().toLowerCase();
  if (isYandexScopedSearch.value) {
    if (!qLower) return yandexFeedItems.value.filter(matchesSearchTypeFilter);
    return yandexFeedItems.value.filter((it) => matchesSearchTypeFilter(it) && matchesYandexSearchQuery(it, qLower));
  }
  const qspaceFiltered = searchItems.value.filter((it) => itemMatchesScope(it) && matchesSearchTypeFilter(it));
  let yMatches: readonly ViewerMediaItem[] = [];
  if (shouldSearchYandexHub.value) {
    yMatches = yandexSearchItems.value.filter((it) => matchesActiveSectionScope(it) && matchesSearchTypeFilter(it));
  } else if (effectiveAlbumId.value && albumYandexFeedItems.value.length > 0 && qLower) {
    yMatches = albumYandexFeedItems.value.filter((it) => matchesSearchTypeFilter(it) && matchesYandexSearchQuery(it, qLower));
  }
  if (yMatches.length === 0) return qspaceFiltered;
  const seen = new Set(qspaceFiltered.map((i) => i.fileId));
  const merged: ViewerMediaItem[] = [...qspaceFiltered];
  for (const item of yMatches) {
    if (!seen.has(item.fileId)) {
      seen.add(item.fileId);
      merged.push(item);
    }
  }
  return merged;
});

const inlineSearchAlbums = computed<InlineSearchAlbum[]>(() => {
  if (searchScopeMode.value === 'current' && (props.externalFolderId || isYandexMode.value)) return [];
  return spaces.value.map((s) => ({
    id: s.id,
    name: s.name,
    count: s.mediaCount ?? s.itemCount ?? s.sourceCount,
  }));
});

const inlineSearchFolders = computed<InlineSearchFolder[]>(() => []);

const scopedCandidateMediaItems = computed<ViewerMediaItem[]>(() => {
  if (searchActive.value) {
    const qLower = searchQuery.value.trim().toLowerCase();
    if (isYandexScopedSearch.value) {
      return qLower
        ? yandexFeedItems.value.filter((it) => matchesYandexSearchQuery(it, qLower))
        : [...yandexFeedItems.value];
    }
    const qspaceMatched = searchItems.value.filter(itemMatchesScope);
    let yMatches: readonly ViewerMediaItem[] = [];
    if (shouldSearchYandexHub.value) {
      yMatches = yandexSearchItems.value.filter(matchesActiveSectionScope);
    } else if (effectiveAlbumId.value && albumYandexFeedItems.value.length > 0 && qLower) {
      yMatches = albumYandexFeedItems.value.filter((it) => matchesYandexSearchQuery(it, qLower));
    }
    if (yMatches.length === 0) return qspaceMatched;
    const seen = new Set(qspaceMatched.map((i) => i.fileId));
    return [...qspaceMatched, ...yMatches.filter((it) => !seen.has(it.fileId))];
  }
  if (isYandexScopedSearch.value) {
    return [...yandexFeedItems.value];
  }
  const feedOrdered = (feedRef.value?.orderedItems() ?? []).filter(itemMatchesScope);
  const extraYandex = effectiveAlbumId.value && albumYandexFeedItems.value.length > 0
    ? albumYandexFeedItems.value
    : [];
  if (extraYandex.length === 0) return feedOrdered;
  const seen = new Set(feedOrdered.map((i) => i.fileId));
  return [...feedOrdered, ...extraYandex.filter((it) => !seen.has(it.fileId))];
});

const galleryTypeOptions = computed<InlineSearchTypeOption[]>(() => {
  let photoCount = 0;
  let videoCount = 0;
  for (const item of scopedCandidateMediaItems.value) {
    if (item.kind === 'video' || item.mime?.startsWith('video/')) videoCount++;
    else photoCount++;
  }
  const ru = locale.value === 'ru';
  const out: InlineSearchTypeOption[] = [];
  if (photoCount > 0 || searchTypeFilter.value === 'photo') {
    out.push({ id: 'photo', label: ru ? 'Фото' : 'Photos', icon: 'photo', count: photoCount });
  }
  if (videoCount > 0 || searchTypeFilter.value === 'video') {
    out.push({ id: 'video', label: ru ? 'Видео' : 'Videos', icon: 'video', count: videoCount });
  }
  return out;
});

const galleryTagOptions = computed<InlineSearchTagOption[]>(() => {
  const counts = new Map<string, { label: string; count: number }>();
  const selectedKeys = new Set(searchSelectedTags.value.map(normalizeTagKey).filter(Boolean));

  for (const item of scopedCandidateMediaItems.value) {
    const rawTags = (item as ViewerMediaItem & { tags?: readonly string[] }).tags;
    if (!Array.isArray(rawTags) || rawTags.length === 0) continue;
    const seenInItem = new Set<string>();
    for (const raw of rawTags) {
      const label = cleanTagLabel(raw);
      const key = normalizeTagKey(label);
      if (!key || seenInItem.has(key)) continue;
      seenInItem.add(key);
      const existing = counts.get(key);
      if (existing) existing.count++;
      else counts.set(key, { label, count: 1 });
    }
  }

  for (const raw of searchSelectedTags.value) {
    const label = cleanTagLabel(raw);
    const key = normalizeTagKey(label);
    if (key && !counts.has(key)) {
      counts.set(key, { label, count: 0 });
    }
  }

  return Array.from(counts.entries())
    .map(([key, entry]) => ({
      name: entry.label,
      count: entry.count,
      selected: selectedKeys.has(key),
    }))
    .sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name));
});

const inlineSearchItems = computed<InlineSearchItem[]>(() => {
  let src: ViewerMediaItem[];
  if (searchActive.value) {
    src = scopedSearchItems.value;
  } else if (isYandexScopedSearch.value) {
    src = yandexFeedItems.value;
  } else {
    const feedOrdered = (feedRef.value?.orderedItems() ?? []).filter(itemMatchesScope);
    const qLower = query.value.trim().toLowerCase();
    const extraYandex = effectiveAlbumId.value && albumYandexFeedItems.value.length > 0
      ? (qLower ? albumYandexFeedItems.value.filter((it) => matchesYandexSearchQuery(it, qLower)) : albumYandexFeedItems.value)
      : [];
    if (extraYandex.length === 0) {
      src = feedOrdered;
    } else {
      const seen = new Set(feedOrdered.map((i) => i.fileId));
      src = [...feedOrdered, ...extraYandex.filter((it) => !seen.has(it.fileId))];
    }
  }
  return src.slice(0, 20).map((it) => ({
    id: it.fileId,
    title: it.name,
    type: 'media',
    folderId: it.folderId,
    fileId: it.fileId,
    mimeType: it.mime,
  }));
});

let searchGen = 0;
let searchTimer: ReturnType<typeof setTimeout> | null = null;

function cancelSearchTimer(): void {
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}

async function runSearch(q: string, more = false): Promise<void> {
  if (isYandexScopedSearch.value) {
    searchGen++;
    searchYandexAbort?.abort();
    searchYandexAbort = null;
    yandexSearchItems.value = [];
    searchError.value = '';
    searchLoading.value = false;
    searchCursor.value = null;
    searchItems.value = [];
    return;
  }
  const gen = ++searchGen;
  searchError.value = '';
  searchLoading.value = true;
  if (!more) {
    searchYandexAbort?.abort();
    searchYandexAbort = null;
    searchItems.value = [];
    yandexSearchItems.value = [];
    searchCursor.value = null;
  }

  const trimmedYandexQuery = q.trim();
  const runYandexHubSearch = !more && shouldSearchYandexHub.value && trimmedYandexQuery.length >= 2;
  let yandexPromise: Promise<FeedItem[]> | null = null;
  if (runYandexHubSearch) {
    const controller = new AbortController();
    searchYandexAbort = controller;
    yandexPromise = yandexDisk.searchMedia(trimmedYandexQuery, SEARCH_PAGE, controller.signal);
  }

  const qspacePromise = photosApi.search(q, {
    shared: props.activeSection === 'mine' ? false : view.state.value.shared,
    cursor: more ? searchCursor.value : null,
    limit: SEARCH_PAGE,
    ...(selectedPeople.value.length > 0 && facesEnabled ? { personIds: [...selectedPeople.value] } : {}),
    ...(effectiveAlbumId.value && searchScopeMode.value === 'current' ? { albumId: effectiveAlbumId.value } : {}),
  });

  try {
    const [qspaceRes, yandexRes] = await Promise.allSettled([
      qspacePromise,
      yandexPromise ?? Promise.resolve<FeedItem[]>([]),
    ]);
    if (gen !== searchGen) return;

    let yandexSearchFailed = false;
    if (yandexPromise) {
      if (yandexRes.status === 'fulfilled') {
        yandexSearchItems.value = (yandexRes.value ?? []).map(hubYandexFeedItemToViewerMedia);
      } else {
        yandexSearchItems.value = [];
        const reason = yandexRes.reason as { name?: string } | null;
        if (reason?.name !== 'AbortError') {
          yandexSearchFailed = true;
        }
      }
    }

    if (qspaceRes.status === 'fulfilled') {
      const res = qspaceRes.value;
      searchItems.value = more ? [...searchItems.value, ...res.items] : res.items;
      searchCursor.value = res.nextCursor;
      if (yandexSearchFailed && searchItems.value.length === 0) {
        searchError.value = 'failed';
      }
    } else {
      searchCursor.value = null;
      if (yandexSearchItems.value.length === 0) {
        searchError.value = isSearchUnavailable(qspaceRes.reason) ? 'unavailable' : 'failed';
      }
    }
  } finally {
    if (gen === searchGen) searchLoading.value = false;
  }
}

function startSearch(): void {
  cancelSearchTimer();
  const q = query.value.trim();
  if (q === '') {
    endSearch();
    return;
  }
  if (!searchActive.value) {
    viewer.value = null;
    clearSelection();
  }
  searchQuery.value = q;
  void runSearch(q);
}

function endSearch(): void {
  searchGen++;
  searchYandexAbort?.abort();
  searchYandexAbort = null;
  searchQuery.value = '';
  searchItems.value = [];
  yandexSearchItems.value = [];
  searchCursor.value = null;
  searchLoading.value = false;
  searchError.value = '';
  viewer.value = null;
}

function runSearchNow(): void {
  startSearch();
}

function clearSearch(): void {
  cancelSearchTimer();
  query.value = '';
  searchSelectedTags.value = [];
  endSearch();
}

function selectSuggestedTag(tag: string): void {
  const clean = tag.trim().replace(/^#+/, '').trim();
  if (!clean) return;
  searchSelectedTags.value = [clean];
  inlineSearchRef.value?.close?.();
  cancelSearchTimer();
  query.value = clean;
  startSearch();
}

function onSelectSearchTag(tag: string): void {
  selectSuggestedTag(tag);
}

function onViewerSelectTag(tag: string): void {
  viewer.value = null;
  onSelectSearchTag(tag);
}

function onSearchSelectFolder(folderId: string): void {
  if (selected.value.size >= 1) {
    onToggleSelect([folderId], !selected.value.has(folderId));
    return;
  }
  emit('openFolder', folderId, '');
}

function onSearchOpenItem(item: InlineSearchItem): void {
  const targetId = item.fileId ?? item.id;
  const found = shownItems().find((i) => i.fileId === targetId)
    ?? scopedSearchItems.value.find((i) => i.fileId === targetId)
    ?? searchItems.value.find((i) => i.fileId === targetId)
    ?? yandexSearchItems.value.find((i) => i.fileId === targetId)
    ?? feedRef.value?.orderedItems().find((i) => i.fileId === targetId)
    ?? favoriteYandexItems.value.find((i) => i.fileId === targetId)
    ?? albumYandexFeedItems.value.find((i) => i.fileId === targetId);
  if (found) onActivate(found);
}

function loadMoreSearch(): void {
  if (!searchActive.value || searchLoading.value || searchCursor.value === null) return;
  void runSearch(searchQuery.value, true);
}

watch(query, (value) => {
  cancelSearchTimer();
  const trimmed = value.trim();
  if (trimmed === '') {
    if (searchSelectedTags.value.length > 0) searchSelectedTags.value = [];
    if (searchActive.value) endSearch();
    return;
  }
  if (trimmed === searchQuery.value) return;
  searchTimer = setTimeout(startSearch, SEARCH_DEBOUNCE_MS);
});

watch(
  () => view.state.value.shared,
  () => {
    if (searchActive.value) void runSearch(searchQuery.value);
  },
);

watch(searchScopeMode, () => {
  if (searchActive.value) void runSearch(searchQuery.value);
});

// ----- people & sections -----

watch(
  [isFavoritesSection, isYandexAvailable, () => favoriteYandexPaths.value.join('\0')],
  ([inFav, yandexReady], prev) => {
    if (!inFav || !yandexReady) {
      favLookupAbort?.abort();
      favLookupAbort = null;
      favLookupSeq++;
      favoriteYandexItems.value = [];
      favoriteYandexLoading.value = false;
      return;
    }
    const paths = favoriteYandexPaths.value;
    if (paths.length === 0) {
      favLookupAbort?.abort();
      favLookupAbort = null;
      favLookupSeq++;
      favoriteYandexItems.value = [];
      favoriteYandexLoading.value = false;
      return;
    }
    const stayedInFav = Boolean(prev && prev[0] && prev[1]);
    if (stayedInFav && !favoriteYandexLoading.value) {
      const loadedPaths = new Set(favoriteYandexItems.value.map((it) => it.yandexPath));
      if (paths.every((p) => loadedPaths.has(p))) {
        const wanted = new Set(paths);
        favoriteYandexItems.value = favoriteYandexItems.value.filter((it) => wanted.has(it.yandexPath));
        return;
      }
    }
    void loadFavoriteYandexItems(paths);
  },
  { immediate: true },
);

// «Недавние» is the newest 24; the hub's owner groups would give the first owner's 24 instead,
// so under «Владелец» the newest are read here and grouped by the feed.
const recentByOwner = computed(() => (
  props.activeSection === 'recent'
  && !effectiveAlbumId.value
  && !props.externalFolderId
  && !isYandexMode.value
  && feedParams.value.levels.includes('owner')
));
const recentOwner = useRecentOwnerFeed({
  active: recentByOwner,
  params: feedParams,
  limit: RECENT_LIMIT,
  onError: () => toast.show(t('photosOwnerFailed'), 'error'),
});
const albumNames = computed(() => Object.fromEntries(spaces.value.map((s) => [s.id, s.name])));
function onExternalRefresh(): void {
  if (recentByOwner.value && !recentOwner.loading.value) void recentOwner.reload();
}

// ----- T-039 People (1Б + 2А + 3А + PeopleFilterStrip) -----
const peopleGridRef = ref<{ startRenameById: (id: string) => void } | null>(null);
const personHeroRef = ref<{ startRename: () => void } | null>(null);

const personCtxMenu = ref<{ person: GalleryPerson; x: number; y: number } | null>(null);
const personCtxMenuEl = ref<HTMLElement | null>(null);

watch(
  () => Boolean(personCtxMenu.value),
  (open, _prev, onCleanup) => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (personCtxMenuEl.value?.contains(target) || target.closest?.('[data-testid="hero-more"]'))) return;
      personCtxMenu.value = null;
    };
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      personCtxMenu.value = null;
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && personCtxMenuEl.value?.contains(e.target)) return;
      personCtxMenu.value = null;
    };
    const onBlur = () => {
      personCtxMenu.value = null;
    };
    const offBack = registerBackHandler(() => {
      personCtxMenu.value = null;
      return true;
    });
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeydown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', onBlur);
    onCleanup(() => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeydown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', onBlur);
      offBack();
    });
  },
);
const personModalMode = ref<PersonModalMode>(null);
const personModalTarget = ref<PersonSummary | null>(null);
const dupMergeTarget = ref<PersonSummary | null>(null);
const dupMergeSourceId = ref('');

let peopleLoadSeq = 0;
async function loadAllPeople(): Promise<void> {
  if (!facesEnabled) return;
  const seq = ++peopleLoadSeq;
  peopleLoading.value = true;
  try {
    const res = await photosApi.listPeople({ scope: peopleScope.value, includeHidden: true });
    if (seq !== peopleLoadSeq) return;
    allPeopleData.value = res.people ?? [];
    peopleIndexing.value = res.indexing ?? null;
    const liveIds = new Set(allPeopleData.value.map((p) => p.id));
    selectedPeople.value = selectedPeople.value.filter((id) => liveIds.has(id));
    const visibleCount = allPeopleData.value.filter((p) => !p.hidden).length;
    if (lastSidebarCounts.people !== visibleCount) {
      lastSidebarCounts = { ...lastSidebarCounts, people: visibleCount };
      emit('update:counts', { ...lastSidebarCounts });
    }
  } catch {
    if (seq === peopleLoadSeq) allPeopleData.value = [];
  } finally {
    if (seq === peopleLoadSeq) peopleLoading.value = false;
  }
}

const VALID_STRIP_SECTIONS: ReadonlySet<string> = new Set<PeopleListSection>([
  'library',
  'photos',
  'favorites',
  'mine',
  'recent',
]);

let stripPeopleSeq = 0;
async function loadContextStripPeople(): Promise<void> {
  if (!facesEnabled || showPeopleGrid.value || isPersonPage.value || props.activeSection === 'trash' || props.activeSection === 'videos' || isYandexMode.value) {
    contextStripPeople.value = [];
    return;
  }
  const seq = ++stripPeopleSeq;
  try {
    const folderId = props.externalFolderId && props.externalFolderId !== 'root' ? props.externalFolderId : null;
    const section = effectiveAlbumId.value || folderId
      ? null
      : (VALID_STRIP_SECTIONS.has(props.activeSection) ? (props.activeSection as PeopleListSection) : null);
    const res = await photosApi.listPeople({
      scope: props.activeSection === 'mine' ? 'mine' : 'all',
      spaceId: effectiveAlbumId.value,
      folderId,
      section,
    });
    if (seq !== stripPeopleSeq) return;
    contextStripPeople.value = (res.people ?? []).filter((p) => !p.hidden && p.count > 0);
  } catch {
    if (seq === stripPeopleSeq) contextStripPeople.value = [];
  }
}

function reloadPeopleLists(): void {
  void loadAllPeople();
  void loadContextStripPeople();
}

watch([peopleScope], () => {
  void loadAllPeople();
}, { immediate: true });

watch(
  [() => props.activeSection, effectiveAlbumId, () => props.externalFolderId, isYandexMode, isPersonPage],
  () => {
    void loadContextStripPeople();
  },
  { immediate: true },
);

watch(
  () => props.externalPersonId,
  (pid, prevPid) => {
    if (pid) selectedPeople.value = [pid];
    else if (prevPid) selectedPeople.value = [];
  },
  { immediate: true },
);

const derivedPeople = computed<GalleryPerson[]>(() => {
  if (props.people) return [...props.people];
  return allPeopleData.value.filter((p) => !p.hidden);
});

const resolvedPeople = computed(() => derivedPeople.value);

const peopleHiddenCount = computed(() => allPeopleData.value.filter((p) => p.hidden).length);

const filteredPeopleGridList = computed<GalleryPerson[]>(() => {
  const base = peopleShowHidden.value
    ? allPeopleData.value.filter((p) => p.hidden)
    : allPeopleData.value.filter((p) => !p.hidden);
  const q = query.value.trim().toLowerCase();
  if (!q) return base;
  return base.filter((p) => (p.name || t('galleryPeopleUnnamed')).toLowerCase().includes(q));
});

const searchPeopleOptions = computed<InlineSearchPersonOption[]>(() => {
  const src = contextStripPeople.value.length > 0 ? contextStripPeople.value : allPeopleData.value.filter((p) => !p.hidden);
  return src.map((p) => ({
    id: p.id,
    name: p.name,
    count: p.count,
    thumbUrl: p.thumbUrl,
  }));
});

const selectedPeopleSummaries = computed<PersonSummary[]>(() => {
  const byId = new Map(allPeopleData.value.map((p) => [p.id, p]));
  return selectedPeople.value
    .map((id) => byId.get(id))
    .filter((x): x is PersonSummary => Boolean(x));
});

function onSelectPeople(ids: string[]): void {
  peopleMultiSelected.value = new Set();
  selectedPeople.value = ids;
  if (props.activeSection === 'people' && ids.length === 1 && ids[0]) {
    emit('select-person', ids[0]);
  }
}

function clearPeopleSelection(): void {
  selectedPeople.value = [];
  emit('clear-person');
}

function toggleFilterPerson(personId: string): void {
  if (selectedPeople.value.includes(personId)) {
    selectedPeople.value = selectedPeople.value.filter((id) => id !== personId);
  } else {
    selectedPeople.value = [...selectedPeople.value, personId];
  }
}

function onTogglePeopleMultiSelect(personId: string): void {
  const next = new Set(peopleMultiSelected.value);
  if (next.has(personId)) next.delete(personId);
  else next.add(personId);
  peopleMultiSelected.value = next;
}

function clearPeopleMultiSelect(): void {
  peopleMultiSelected.value = new Set();
}

function onResetPeopleGridFilters(): void {
  peopleScope.value = 'all';
  peopleShowHidden.value = false;
  query.value = '';
}

async function onRenamePerson(personId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (trimmed) {
    const dup = allPeopleData.value.find(
      (p) => p.id !== personId && p.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (dup) {
      dupMergeTarget.value = dup;
      dupMergeSourceId.value = personId;
      personModalTarget.value = dup;
      personModalMode.value = 'confirm-dup-merge';
      return;
    }
  }
  try {
    await photosApi.updatePerson(personId, { name: trimmed });
    reloadPeopleLists();
  } catch {
    toast.show(t('photosSearchError'), 'error');
  }
}

async function onMergePeople(targetId: string, sourceIds: string[]): Promise<void> {
  const cleanSources = sourceIds.filter((id) => id !== targetId);
  if (cleanSources.length === 0) return;
  try {
    const res = await photosApi.mergePeople(targetId, cleanSources);
    personModalMode.value = null;
    peopleMultiSelected.value = new Set();
    const removed = new Set(cleanSources);
    selectedPeople.value = selectedPeople.value
      .map((id) => (removed.has(id) ? targetId : id))
      .filter((id, idx, arr) => arr.indexOf(id) === idx);
    toast.show(
      t('galleryPeopleMergedToast').replace('{name}', res.person.name || t('galleryPeopleUnnamed')),
      'success',
    );
    reloadPeopleLists();
    feedRef.value?.refresh?.();
  } catch {
    toast.show(t('photosSearchError'), 'error');
  }
}

function onMergeSelectedPeople(): void {
  const ids = peopleMultiSelectedList.value;
  if (ids.length < 2) return;
  const targetId = ids.find((id) => allPeopleData.value.find((p) => p.id === id)?.name.trim()) ?? ids[0]!;
  void onMergePeople(targetId, ids);
}

async function onHideSelectedPeople(): Promise<void> {
  const ids = [...peopleMultiSelectedList.value];
  clearPeopleMultiSelect();
  await Promise.allSettled(ids.map((id) => photosApi.updatePerson(id, { hidden: true })));
  reloadPeopleLists();
}

function openMergeModal(personId: string): void {
  personModalTarget.value = allPeopleData.value.find((p) => p.id === personId) ?? null;
  personModalMode.value = 'merge';
}
function openCoverModal(personId: string): void {
  personModalTarget.value = allPeopleData.value.find((p) => p.id === personId) ?? null;
  personModalMode.value = 'cover';
}
function closePersonModal(): void {
  personModalMode.value = null;
  personModalTarget.value = null;
}

async function onPickPersonCover(personId: string, faceId: string): Promise<void> {
  try {
    await photosApi.updatePerson(personId, { coverFaceId: faceId });
    closePersonModal();
    toast.show(t('galleryPeopleChangeCover'), 'success');
    reloadPeopleLists();
  } catch {
    toast.show(t('photosSearchError'), 'error');
  }
}

function onPersonContextMenu(event: MouseEvent, person: GalleryPerson): void {
  if (event.type === 'click' && personCtxMenu.value) {
    personCtxMenu.value = null;
    return;
  }
  const menuW = 236;
  const menuH = 260;
  const trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  if (event.type === 'click' && trigger) {
    const rect = trigger.getBoundingClientRect();
    const x = Math.max(10, Math.min(window.innerWidth - menuW - 10, Math.round(rect.right - menuW)));
    const y = Math.max(54, Math.min(window.innerHeight - menuH - 10, Math.round(rect.bottom + 6)));
    personCtxMenu.value = { person, x, y };
    return;
  }
  const x = Math.max(10, Math.min(window.innerWidth - menuW - 10, event.clientX));
  const y = Math.max(54, Math.min(window.innerHeight - menuH - 10, event.clientY));
  personCtxMenu.value = { person, x, y };
}

async function runPersonCtxAction(act: 'rename' | 'cover' | 'merge' | 'pin' | 'aspect' | 'select' | 'hide'): Promise<void> {
  const entry = personCtxMenu.value;
  personCtxMenu.value = null;
  if (!entry) return;
  const p = entry.person;
  if (act === 'rename') {
    if (isPersonPage.value) personHeroRef.value?.startRename();
    else peopleGridRef.value?.startRenameById(p.id);
  } else if (act === 'cover') {
    openCoverModal(p.id);
  } else if (act === 'merge') {
    openMergeModal(p.id);
  } else if (act === 'pin') {
    await photosApi.updatePerson(p.id, { pinned: !p.pinned });
    reloadPeopleLists();
  } else if (act === 'aspect') {
    prefs.toggleGalleryAspectMode();
  } else if (act === 'select') {
    onTogglePeopleMultiSelect(p.id);
  } else if (act === 'hide') {
    await photosApi.updatePerson(p.id, { hidden: !p.hidden });
    if (!p.hidden && selectedPeople.value.includes(p.id)) {
      clearPeopleSelection();
    }
    reloadPeopleLists();
  }
}

function onOpenPersonFromPanel(personId: string): void {
  panelOpen.value = false;
  viewer.value = null;
  selectedPeople.value = [personId];
  emit('select-person', personId);
}

watch(
  () => props.activeSection,
  (sec, prev) => {
    if (sec === prev) return;
    searchScopeMode.value = 'current';
    prefs.setHeadroomHidden(false);
    clearSearch();
    clearSelection();
    selectedPeople.value = sec === 'people' && props.externalPersonId ? [props.externalPersonId] : [];
    if (sec === 'trash') {
      focusedId.value = null;
      focusedItemCache.value = null;
      panelId.value = null;
      panelOpen.value = false;
    } else if (!preserveFocusForShowFolder) {
      focusedId.value = null;
      focusedItemCache.value = null;
    }
  },
);

watch(
  () => effectiveAlbumId.value,
  (id, prev) => {
    searchScopeMode.value = 'current';
    prefs.setHeadroomHidden(false);
    clearSearch();
    clearSelection();
    if (prev !== undefined && id !== prev && props.activeSection !== 'people') {
      selectedPeople.value = [];
    }
    if (!preserveFocusForShowFolder) {
      focusedId.value = null;
      focusedItemCache.value = null;
    }
    albumName.value = '';
    albumRole.value = null;
    albumSourceFolderIds.value = new Set();
    albumYandexRawItems.value = [];
    albumYandexSpaceFeedItems.value = null;
    albumHeroScrollTop.value = 0;
    albumLoadSeq++;
    if (id) {
      albumMetaLoading.value = true;
      void loadAlbumName(id);
    } else {
      albumMetaLoading.value = false;
    }
  },
  { immediate: true },
);

watch(
  () => props.externalFolderId,
  (id, prev) => {
    searchScopeMode.value = 'current';
    prefs.setHeadroomHidden(false);
    clearSearch();
    clearSelection();
    if (prev !== undefined && id !== prev && props.activeSection !== 'people') {
      selectedPeople.value = [];
    }
    if (!preserveFocusForShowFolder) {
      focusedId.value = null;
      focusedItemCache.value = null;
    }
    folderName.value = '';
    if (!id) return;
    if (props.folders === undefined) void ensureStorageFolders();
    if (id === 'root') {
      folderName.value = homeFolderLabel.value;
      return;
    }
    const localMatch = allStorageFolders.value.find((f) => f.id === id);
    if (localMatch?.name) folderName.value = localMatch.name;
    void loadFolderName(id);
  },
  { immediate: true },
);

watch(
  () => props.externalYandexPath,
  (path, prev) => {
    searchScopeMode.value = 'current';
    prefs.setHeadroomHidden(false);
    clearSearch();
    clearSelection();
    if (prev !== undefined && path !== prev && props.activeSection !== 'people') {
      selectedPeople.value = [];
    }
    viewer.value = null;
    if (!preserveFocusForShowFolder) {
      focusedId.value = null;
      focusedItemCache.value = null;
    }
    if (path !== null && path !== undefined) {
      void loadYandexMedia(path);
    } else {
      yandexAbort?.abort();
      yandexAbort = null;
      yandexLoadMoreAbort?.abort();
      yandexLoadMoreAbort = null;
      yandexLoadSeq++;
      yandexRawItems.value = [];
      yandexNextCursor = null;
      yandexHasMore.value = false;
      yandexLoading.value = false;
      yandexLoadingMore.value = false;
      yandexRevalidating = false;
    }
  },
  { immediate: true },
);

watch(
  () => `${activeYandexDateSort.value.dateMode}:${activeYandexDateSort.value.sortDir}`,
  () => {
    if (isYandexMode.value && props.externalYandexPath !== null && props.externalYandexPath !== undefined) {
      if (yandexHasMore.value) {
        void loadYandexMedia(props.externalYandexPath, false);
      }
    }
  },
);

async function loadFolderName(id: string): Promise<void> {
  try {
    if (typeof driveApi?.getFolder !== 'function') return;
    const res = await driveApi.getFolder(id);
    if (props.externalFolderId === id) {
      folderName.value = res.folder?.name ?? '';
    }
  } catch {
    // Ignore folder metadata error
  }
}

async function loadAlbumName(id: string): Promise<void> {
  const seq = ++albumLoadSeq;
  albumMetaLoading.value = true;
  try {
    if (!isPhotosMock()) {
      let found = spaces.value.find((s) => s.id === id);
      if (!found) {
        await loadSpaces();
        found = spaces.value.find((s) => s.id === id);
      }
      if (seq !== albumLoadSeq || effectiveAlbumId.value !== id) return;
      let resolvedName = found?.name ?? '';
      if (resolvedName) albumName.value = resolvedName;
      albumRole.value = found?.role ?? null;

      if (typeof spacesApi?.get === 'function') {
        const details = await spacesApi.get(id);
        if (seq !== albumLoadSeq || effectiveAlbumId.value !== id) return;
        if (details?.role) albumRole.value = details.role;
        if (!resolvedName && details?.name) resolvedName = details.name;
        const sources = details?.sources ?? [];
        albumSourceFolderIds.value = new Set(
          sources.map((s) => s.folderId).filter((x): x is string => Boolean(x)),
        );
        albumName.value = resolvedName;

        const yandexPaths = [
          ...new Set(
            sources
              .filter((s) => s.kind === 'yandex' && typeof s.yandexPath === 'string' && s.yandexPath.length > 0)
              .map((s) => s.yandexPath as string),
          ),
        ];
        const { dateMode, sortDir } = activeYandexDateSort.value;
        const mediaPromises = yandexPaths.map((p) =>
          yandexDisk.listMediaPage(p, { limit: YANDEX_FOLDER_PAGE_LIMIT, dateMode, sortDir }).then((page) => page.items),
        );
        const feedPromise = typeof spacesApi?.feed === 'function'
          ? spacesApi.feed(id, { types: ['image', 'video'], limit: 200 })
          : Promise.resolve(null);
        if (yandexPaths.length === 0 && typeof spacesApi?.feed !== 'function') {
          albumYandexRawItems.value = [];
          albumYandexSpaceFeedItems.value = null;
        } else {
          const [feedResult, ...mediaResults] = await Promise.allSettled([feedPromise, ...mediaPromises]);
          if (seq !== albumLoadSeq || effectiveAlbumId.value !== id) return;

          const byPath = new Map<string, YandexItem>();
          for (const res of mediaResults) {
            if (res.status === 'fulfilled' && Array.isArray(res.value)) {
              for (const item of res.value) {
                if (item?.path && !byPath.has(item.path)) {
                  byPath.set(item.path, item);
                }
              }
            }
          }
          albumYandexRawItems.value = [...byPath.values()];

          if (feedResult.status === 'fulfilled' && Array.isArray(feedResult.value?.items)) {
            const yFeedItems = feedResult.value.items.filter((it) => it.origin === 'yandex' && Boolean(it.path));
            albumYandexSpaceFeedItems.value = yFeedItems.length > 0 ? { spaceId: id, items: yFeedItems } : null;
          } else {
            albumYandexSpaceFeedItems.value = null;
          }
        }
      } else {
        albumName.value = resolvedName;
      }
      return;
    }
    const list = await photosApi.albums();
    if (seq === albumLoadSeq && effectiveAlbumId.value === id) {
      albumName.value = list.find((a) => a.id === id)?.name ?? '';
    }
  } catch {
    // Ignore album metadata error
  } finally {
    if (seq === albumLoadSeq && effectiveAlbumId.value === id) {
      albumMetaLoading.value = false;
    }
  }
}

function clearAlbumFilter(): void {
  internalAlbumId.value = null;
  albumMetaLoading.value = false;
  albumName.value = '';
  albumSourceFolderIds.value = new Set();
  albumYandexRawItems.value = [];
  albumYandexSpaceFeedItems.value = null;
  albumHeroScrollTop.value = 0;
  albumLoadSeq++;
  searchScopeMode.value = 'current';
  clearSelection();
  emit('clear-album');
}

// ----- topbar controls: aspect, zoom, period -----
const feedWidth = ref(0);
const effectiveTileMinH = computed(() =>
  effectiveGalleryMinTileHeight(feedWidth.value, 2, GALLERY_MAX_TILES_PER_ROW),
);
const zoomSliderValue = computed(() =>
  Math.max(effectiveTileMinH.value, Math.min(GALLERY_TILE_MAX_H, prefs.photoTileH.value)),
);

const aspectToggleLabel = computed(() =>
  prefs.galleryAspectMode.value === 'square' ? t('gallerySquareGrid') : t('galleryRatioGrid'),
);

function onZoomInput(e: Event): void {
  const val = Number((e.target as HTMLInputElement).value);
  prefs.setPhotoTileH(Math.max(effectiveTileMinH.value, val));
}

function stepZoom(delta: number): void {
  prefs.setPhotoTileH(Math.max(effectiveTileMinH.value, zoomSliderValue.value + delta));
}

const multiselectPulseToken = ref(0);
const gallerySelectionBarOpen = computed(() => (
  !viewerItem.value
  && (isCompactSheet.value ? selected.value.size >= 1 : selected.value.size > 1)
));

const galleryMultiselectAlbums = computed<FloatingMultiselectAlbum[]>(() => {
  const loaded = actions.albums.value;
  if (loaded) {
    return loaded
      .filter((alb) => alb.id !== effectiveAlbumId.value)
      .map((alb) => ({ id: alb.id, name: alb.name }));
  }
  return spaces.value
    .filter((s) => !s.unlisted && (!s.role || s.role === 'owner' || s.role === 'editor') && s.id !== effectiveAlbumId.value)
    .map((s) => ({ id: s.id, name: s.name }));
});

const galleryMultiselectAlbumsLoading = computed(() =>
  actions.albums.value === null && galleryMultiselectAlbums.value.length === 0 && !actions.albumsFailed.value,
);

function onOpenGalleryMultiselectAlbumMenu(): void {
  void actions.loadAlbums();
}

function onGalleryMultiselectAddToAlbum(albumId: string | undefined): void {
  if (albumId) {
    void onGroupAddToAlbum(albumId);
  } else {
    void onGroupCreateAlbumAndAdd();
  }
}

function pulseMultiselectBar(): void {
  multiselectPulseToken.value += 1;
}

function selectPeriod(period: FeedPeriod): void {
  view.setPeriod(period);
  const firstSort = view.state.value.sort[0]?.key;
  if (firstSort && firstSort !== 'date') {
    view.setSort([]);
  }
}

// ----- selection & focus -----

function onToggleSelect(fileIds: string[], on: boolean): void {
  const next = new Set(selected.value);
  for (const id of fileIds) {
    if (on) next.add(id);
    else next.delete(id);
  }
  selected.value = next;
  if (!focusedId.value && next.size > 0) {
    focusedItemCache.value = findLoadedItem([...next][0]!) ?? null;
  } else if (!focusedId.value && next.size === 0) {
    focusedItemCache.value = null;
  }
}

function onSetSelection(fileIds: string[]): void {
  const next = new Set(fileIds);
  selected.value = next;
  if (!focusedId.value && next.size > 0) {
    focusedItemCache.value = findLoadedItem([...next][0]!) ?? null;
  } else if (!focusedId.value && next.size === 0) {
    focusedItemCache.value = null;
  }
}

function clearSelection(): void {
  if (selected.value.size > 0) selected.value = new Set();
}

const activeTargetIds = computed<string[]>(() => {
  if (selected.value.size >= 2) return [...selected.value];
  const single = focusedId.value ?? [...selected.value][0];
  return single ? [single] : [];
});

function findLoadedItem(fileId: string): ViewerMediaItem | undefined {
  const found = shownItems().find((i) => i.fileId === fileId)
    ?? favoriteYandexItems.value.find((i) => i.fileId === fileId)
    ?? yandexSearchItems.value.find((i) => i.fileId === fileId)
    ?? albumYandexFeedItems.value.find((i) => i.fileId === fileId);
  return found ? normalizeViewerItem(found) : undefined;
}

const allTargetsFavorite = computed(() => {
  const ids = activeTargetIds.value;
  if (ids.length === 0) return false;
  return ids.every((id) => (
    isYandexFileId(id) ? prefs.isFavorite(id) : findLoadedItem(id)?.favorite === true
  ));
});

// ----- selection actions & right-click context menu -----

let folderMap: Map<string, string | null> | null = null;
function folderOf(fileId: string): string | null | undefined {
  if (!folderMap) {
    folderMap = new Map((feedRef.value?.orderedItems() ?? []).map((i) => [i.fileId, i.folderId]));
    queueMicrotask(() => {
      folderMap = null;
    });
  }
  return folderMap.get(fileId);
}

const ctxMenu = ref<{ x: number; y: number; item: FeedItem; targets: string[] } | null>(null);
const ctxMenuEl = ref<HTMLElement | null>(null);
const ctxAlbumTriggerEl = ref<HTMLButtonElement | null>(null);
const ctxFlyoutEl = ref<HTMLElement | null>(null);
const ctxAlbumsOpen = ref(false);
const ctxAlbumsList = ref<Album[]>([]);
const ctxActionTargets = ref<string[] | null>(null);
const ctxFlyoutSide = ref<'right' | 'left'>('right');
const ctxFlyoutPos = ref<{ left: number; top: number }>({ left: 0, top: 0 });
const ctxFlyoutStyle = computed(() => ({
  left: `${Math.round(ctxFlyoutPos.value.left)}px`,
  top: `${Math.round(ctxFlyoutPos.value.top)}px`,
}));
const CTX_FLYOUT_CLOSE_DELAY_MS = 180;
let ctxAlbumsCloseTimer: ReturnType<typeof setTimeout> | null = null;
let ctxAlbumsOpenedByHover = false;
let ctxLastAlbumPointerType = '';
let ctxAlbumsLoadSeq = 0;
let ctxAlbumsLoaded = false;
let ctxAlbumsLoading = false;

const moveTargetIds = computed(() =>
  ctxMenu.value?.targets
  ?? ctxActionTargets.value
  ?? (selected.value.size >= 2 ? [...selected.value] : activeTargetIds.value),
);
const isYandexMovePicker = computed(() => moveTargetIds.value.some(isYandexFileId));

const actions = usePhotoSelectionActions({
  selected: () => moveTargetIds.value,
  albumId: () => effectiveAlbumId.value,
  folderOf,
  deselect: (ids) => onToggleSelect(ids, false),
  onMoved: (ids) => {
    invalidateGalleryFolderFilesCache();
    void feedRef.value?.refresh();
    void refreshSidebarCounts();
    if (searchActive.value && searchQuery.value) void runSearch(searchQuery.value);
    if (panelId.value && ids.includes(panelId.value)) panelEpoch.value++;
  },
  onAlbumChanged: (kind, id, fileIds) => {
    const feed = feedRef.value;
    if (!feed) return;
    if (view.state.value.captions.includes('album')) feed.refreshAlbums?.();
    if (effectiveAlbumId.value || feedParams.value.levels.includes('album')) {
      void feed.refresh();
    } else {
      const byId = new Map(feed.orderedItems().map((i) => [i.fileId, i]));
      for (const fid of fileIds) {
        const item = byId.get(fid);
        if (!item) continue;
        const set = new Set(item.albumIds);
        if (kind === 'add') set.add(id);
        else set.delete(id);
        feed.patchItem(fid, { albumIds: [...set] });
      }
    }
    if (panelId.value && fileIds.includes(panelId.value)) panelEpoch.value++;
  },
});
const { moveOpen } = actions;

const moveExcl = ref<{ ids: string[]; root: boolean }>({ ids: [], root: false });
watch(
  moveOpen,
  (open) => {
    if (open) moveExcl.value = actions.moveExclusion();
    else if (!actions.albumMenuOpen.value) ctxActionTargets.value = null;
  },
  { flush: 'sync' },
);
watch(
  () => actions.albumMenuOpen.value,
  (open) => {
    if (!open && !moveOpen.value) ctxActionTargets.value = null;
  },
  { flush: 'sync' },
);

watch(
  () => selected.value.size,
  (n) => {
    if (n === 0) {
      actions.closeAlbumMenu();
      actions.closeMove();
    }
  },
);

let ctxListenersAttached = false;
let pointerInsideCtx = false;
let pointerInsideCtxTimer: ReturnType<typeof setTimeout> | null = null;

function clearPointerInsideCtx(): void {
  if (pointerInsideCtxTimer !== null) {
    clearTimeout(pointerInsideCtxTimer);
    pointerInsideCtxTimer = null;
  }
  pointerInsideCtx = false;
}

function markPointerInsideCtx(): void {
  if (pointerInsideCtxTimer !== null) {
    clearTimeout(pointerInsideCtxTimer);
  }
  pointerInsideCtx = true;
  pointerInsideCtxTimer = setTimeout(() => {
    pointerInsideCtxTimer = null;
    pointerInsideCtx = false;
  }, 0);
}

function isInsideCtxMenuOrFlyout(node: Node | null): boolean {
  if (!node) return false;
  return Boolean(ctxMenuEl.value?.contains(node) || ctxFlyoutEl.value?.contains(node));
}

function measureCtxFlyout(): void {
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800;
  const menuRect = ctxMenuEl.value?.getBoundingClientRect();
  const triggerRect = ctxAlbumTriggerEl.value?.getBoundingClientRect();
  const flyoutRect = ctxFlyoutEl.value?.getBoundingClientRect();

  const fallbackLeft = ctxMenu.value?.x ?? 8;
  const fallbackTop = ctxMenu.value?.y ?? 8;
  const hasMenuRect = Boolean(menuRect && (menuRect.width > 0 || menuRect.right > 0 || menuRect.left > 0));
  const menuLeft = hasMenuRect ? menuRect!.left : fallbackLeft;
  const menuRight = hasMenuRect ? menuRect!.right : fallbackLeft + 220;
  const menuTop = hasMenuRect ? menuRect!.top : fallbackTop;

  const rawFlyoutW = ctxFlyoutEl.value?.offsetWidth || (flyoutRect && flyoutRect.width > 0 ? flyoutRect.width : 0);
  const flyoutWidth = rawFlyoutW > 0 ? rawFlyoutW : 216;
  const estimatedHeight = Math.min(320, (ctxAlbumsList.value.length + 1) * 32 + 20);
  const rawFlyoutH = ctxFlyoutEl.value?.offsetHeight || (flyoutRect && flyoutRect.height > 0 ? flyoutRect.height : 0);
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

  ctxFlyoutSide.value = side;
  ctxFlyoutPos.value = { left, top };
}

function cancelCloseCtxAlbums(): void {
  if (ctxAlbumsCloseTimer !== null) {
    clearTimeout(ctxAlbumsCloseTimer);
    ctxAlbumsCloseTimer = null;
  }
}

function scheduleCloseCtxAlbums(): void {
  cancelCloseCtxAlbums();
  ctxAlbumsCloseTimer = setTimeout(() => {
    ctxAlbumsCloseTimer = null;
    ctxAlbumsOpen.value = false;
    ctxAlbumsOpenedByHover = false;
  }, CTX_FLYOUT_CLOSE_DELAY_MS);
}

async function preloadCtxAlbums(): Promise<void> {
  const seq = ++ctxAlbumsLoadSeq;
  ctxAlbumsLoading = true;
  try {
    const list = await listGalleryAlbums();
    if (seq === ctxAlbumsLoadSeq && ctxMenu.value) {
      ctxAlbumsList.value = list;
      ctxAlbumsLoaded = true;
      if (ctxAlbumsOpen.value) {
        void nextTick(measureCtxFlyout);
      }
    }
  } catch {
    if (seq === ctxAlbumsLoadSeq && ctxMenu.value) {
      ctxAlbumsList.value = [];
      ctxAlbumsLoaded = true;
    }
  } finally {
    if (seq === ctxAlbumsLoadSeq) {
      ctxAlbumsLoading = false;
    }
  }
}

function openCtxAlbumsFlyout(byHover: boolean, focusFirst = false): void {
  cancelCloseCtxAlbums();
  const wasOpen = ctxAlbumsOpen.value;
  if (isCompactSheet.value) {
    ctxMenuEl.value?.focus({ preventScroll: true });
  }
  ctxAlbumsOpen.value = true;
  if (byHover) ctxAlbumsOpenedByHover = true;
  else if (!wasOpen) ctxAlbumsOpenedByHover = false;
  if (!ctxAlbumsLoaded && !ctxAlbumsLoading) {
    void preloadCtxAlbums();
  }
  if (isCompactSheet.value) {
    void nextTick(() => {
      const targetBtn = focusFirst
        ? ctxMenuEl.value?.querySelector<HTMLButtonElement>('button[role="menuitem"]')
        : ctxMenuEl.value?.querySelector<HTMLButtonElement>('[data-ctx-back]');
      (targetBtn ?? ctxMenuEl.value)?.focus({ preventScroll: true });
    });
    return;
  }
  measureCtxFlyout();
  void nextTick(() => {
    measureCtxFlyout();
    if (focusFirst) {
      const firstBtn = ctxFlyoutEl.value?.querySelector<HTMLButtonElement>('button[role="menuitem"]');
      firstBtn?.focus({ preventScroll: true });
    }
  });
}

function closeCtxAlbumsFlyout(returnFocus = false): void {
  cancelCloseCtxAlbums();
  if (isCompactSheet.value) {
    ctxMenuEl.value?.focus({ preventScroll: true });
  }
  ctxAlbumsOpen.value = false;
  ctxAlbumsOpenedByHover = false;
  if (returnFocus) {
    if (isCompactSheet.value) {
      void nextTick(() => {
        ctxAlbumTriggerEl.value?.focus({ preventScroll: true });
      });
    } else {
      ctxAlbumTriggerEl.value?.focus({ preventScroll: true });
    }
  }
}

function onOutsidePointer(e: Event): void {
  if (!ctxMenu.value || !ctxMenuEl.value) return;
  const target = e.target as Node | null;
  if (!isInsideCtxMenuOrFlyout(target)) {
    closeCtxMenu();
  }
}

function onCtxFocusOut(e: FocusEvent): void {
  if (!ctxMenu.value || pointerInsideCtx) return;
  const next = e.relatedTarget as Node | null;
  if (!next || !isInsideCtxMenuOrFlyout(next)) {
    closeCtxMenu();
  }
}

function onDocFocusIn(e: FocusEvent): void {
  if (!ctxMenu.value || !ctxMenuEl.value) return;
  const target = e.target as Node | null;
  if (target && !isInsideCtxMenuOrFlyout(target)) {
    closeCtxMenu();
  }
}

function onWindowScroll(e: Event): void {
  if (!ctxMenu.value || !ctxMenuEl.value) return;
  const target = e.target as Node | null;
  if (isInsideCtxMenuOrFlyout(target)) return;
  closeCtxMenu();
}

function attachCtxListeners(): void {
  if (ctxListenersAttached) return;
  ctxListenersAttached = true;
  window.addEventListener('pointerdown', onOutsidePointer, true);
  window.addEventListener('mousedown', onOutsidePointer, true);
  window.addEventListener('click', onOutsidePointer, true);
  document.addEventListener('focusin', onDocFocusIn, true);
  window.addEventListener('blur', closeCtxMenu);
  window.addEventListener('scroll', onWindowScroll, true);
}

function detachCtxListeners(): void {
  if (!ctxListenersAttached) return;
  ctxListenersAttached = false;
  window.removeEventListener('pointerdown', onOutsidePointer, true);
  window.removeEventListener('mousedown', onOutsidePointer, true);
  window.removeEventListener('click', onOutsidePointer, true);
  document.removeEventListener('focusin', onDocFocusIn, true);
  window.removeEventListener('blur', closeCtxMenu);
  window.removeEventListener('scroll', onWindowScroll, true);
}

function closeCtxMenu(): void {
  cancelCloseCtxAlbums();
  ctxAlbumsOpenedByHover = false;
  ctxLastAlbumPointerType = '';
  ctxAlbumsLoadSeq++;
  ctxAlbumsLoaded = false;
  ctxAlbumsLoading = false;
  ctxMenu.value = null;
  ctxAlbumsOpen.value = false;
  clearPointerInsideCtx();
  detachCtxListeners();
}

function onFeedContextMenu(e: MouseEvent, item: FeedItem): void {
  // Multi-select disables vertical context menu and highlights the floating horizontal bar instead.
  if (selected.value.size > 1) {
    closeCtxMenu();
    revealTopChrome();
    pulseMultiselectBar();
    return;
  }
  const targets = [item.fileId];
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const x = Math.min(e.clientX, vw - 240);
  const y = Math.min(e.clientY, vh - 320);
  cancelCloseCtxAlbums();
  ctxAlbumsOpen.value = false;
  ctxAlbumsOpenedByHover = false;
  ctxLastAlbumPointerType = '';
  ctxAlbumsLoaded = false;
  ctxAlbumsLoading = false;
  ctxMenu.value = { x: Math.max(8, x), y: Math.max(8, y), item, targets };
  void preloadCtxAlbums();
  attachCtxListeners();
  void nextTick(() => {
    ctxMenuEl.value?.focus({ preventScroll: true });
  });
}

const ctxTargetIds = computed(() => ctxMenu.value?.targets ?? []);
const ctxIsYandex = computed(() =>
  Boolean(ctxMenu.value && (isYandexFileId(ctxMenu.value.item.fileId) || ctxMenu.value.targets.some(isYandexFileId))),
);
const ctxSingleItemAlbumIds = computed<ReadonlySet<string>>(() => {
  if (!ctxMenu.value || ctxMenu.value.targets.length !== 1) return new Set();
  const item = findLoadedItem(ctxMenu.value.targets[0]!) ?? ctxMenu.value.item;
  return new Set(item?.albumIds ?? []);
});
const ctxAllFavorite = computed(() =>
  ctxTargetIds.value.length > 0 && ctxTargetIds.value.every((id) => (
    isYandexFileId(id) ? prefs.isFavorite(id) : findLoadedItem(id)?.favorite === true
  )),
);
const ctxShowFolderTarget = computed<string | null>(() => {
  if (!ctxMenu.value) return null;
  const ids = ctxTargetIds.value;
  if (ids.length === 0) return null;
  const fallback = ctxMenu.value.item;
  const items = ids
    .map((id) => findLoadedItem(id) ?? (fallback.fileId === id ? fallback : undefined))
    .filter((x): x is FeedItem => Boolean(x));
  if (items.length !== ids.length) return null;
  const resolveTarget = (item: FeedItem): string | null => {
    if (isYandexFileId(item.fileId)) {
      return typeof item.folderId === 'string' && item.folderId.length > 0
        ? item.folderId
        : yandexParentPath(yandexPathFromFileId(item.fileId));
    }
    if (typeof item.folderId === 'string' && item.folderId.length > 0) return item.folderId;
    if (!item.share) return 'root';
    return null;
  };
  const first = resolveTarget(items[0]!);
  if (!first) return null;
  return items.every((item) => resolveTarget(item) === first) ? first : null;
});

async function setFavoriteForIds(ids: string[], nextFav: boolean): Promise<void> {
  const yandexIds = ids.filter(isYandexFileId);
  const qspaceIds = ids.filter((id) => !isYandexFileId(id));
  if (yandexIds.length === 0 && qspaceIds.length === 0) return;

  for (const id of yandexIds) {
    if (prefs.isFavorite(id) !== nextFav) {
      prefs.toggleFavorite(id);
    }
    feedRef.value?.patchItem(id, { favorite: nextFav });
    if (yandexSearchItems.value.some((i) => i.fileId === id)) {
      yandexSearchItems.value = yandexSearchItems.value.map((i) => (i.fileId === id ? { ...i, favorite: nextFav } : i));
    }
    if (viewer.value) {
      const idx = viewer.value.items.findIndex((i) => i.fileId === id);
      if (idx >= 0) {
        const updated = viewer.value.items.map((i) => (i.fileId === id ? { ...i, favorite: nextFav } : i));
        viewer.value = { items: updated, index: viewer.value.index };
      }
    }
    if (focusedItemCache.value?.fileId === id) {
      focusedItemCache.value = { ...focusedItemCache.value, favorite: nextFav };
    }
  }

  for (const id of qspaceIds) {
    feedRef.value?.patchItem(id, { favorite: nextFav });
    if (searchItems.value.some((i) => i.fileId === id)) {
      searchItems.value = searchItems.value.map((i) => (i.fileId === id ? { ...i, favorite: nextFav } : i));
    }
  }
  if (qspaceIds.length > 0) {
    await Promise.allSettled(qspaceIds.map((id) => photosApi.edit(id, { favorite: nextFav })));
  }
  if (view.state.value.filter === 'fav') {
    void feedRef.value?.refresh();
  }
  void refreshSidebarCounts();
}

async function toggleSingleFavorite(item: FeedItem): Promise<void> {
  const currentFav = isYandexFileId(item.fileId) ? prefs.isFavorite(item.fileId) : item.favorite;
  await setFavoriteForIds([item.fileId], !currentFav);
}

async function toggleFavoriteAction(): Promise<void> {
  const ids = activeTargetIds.value;
  if (ids.length === 0) return;
  await setFavoriteForIds(ids, !allTargetsFavorite.value);
}

async function shareSingleItem(item: ViewerMediaItem): Promise<void> {
  if (isYandexFileId(item.fileId)) {
    const yPath = (item as YandexViewerMediaItem).yandexPath || yandexPathFromFileId(item.fileId);
    let link = (item as YandexViewerMediaItem).publicUrl ?? null;
    try {
      if (!link && yPath) {
        const published = await yandexDisk.publish(yPath);
        link = published?.publicUrl ?? null;
      }
      if (link) {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(link);
        }
        toast.show(t('yandexLinkCopied'), 'success');
        return;
      }
    } catch {
      // Fallback to unlisted share space below
    }
    emit('share-photos', [item.fileId]);
    return;
  }
  try {
    const res = await driveApi.getDownloadLink(item.fileId);
    const fullUrl = resolveDownloadUrl(res.url);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(fullUrl);
    }
    toast.show(t('explorerAlbumLinkCopied'), 'success');
  } catch {
    emit('share-photos', [item.fileId]);
  }
}

async function shareAction(): Promise<void> {
  if (effectiveAlbumId.value && activeTargetIds.value.length === 0) {
    emit('share-album', effectiveAlbumId.value);
    return;
  }
  const ids = activeTargetIds.value;
  if (ids.length === 0) return;
  const first = findLoadedItem(ids[0]!);
  if (ids.length === 1 && first) {
    await shareSingleItem(first);
  } else {
    emit('share-photos', ids);
  }
}

async function ctxToggleFavorite(): Promise<void> {
  const ids = ctxTargetIds.value;
  const nextFav = !ctxAllFavorite.value;
  closeCtxMenu();
  await setFavoriteForIds(ids, nextFav);
}

async function ctxShare(): Promise<void> {
  const ids = ctxTargetIds.value;
  const item = ctxMenu.value?.item;
  closeCtxMenu();
  if (ids.length === 1 && item) await shareSingleItem(item);
  else if (ids.length > 1) emit('share-photos', ids);
}

function onCtxAlbumTriggerPointerEnter(e: PointerEvent): void {
  if (e.pointerType) {
    ctxLastAlbumPointerType = e.pointerType;
  }
}

function onCtxAlbumTriggerEnter(): void {
  if (ctxLastAlbumPointerType === 'touch' || isCompactSheet.value) return;
  openCtxAlbumsFlyout(true);
}

function onCtxAlbumTriggerPointerDown(e: PointerEvent): void {
  ctxLastAlbumPointerType = e.pointerType || 'mouse';
}

function onCtxAlbumTriggerKeydown(e: KeyboardEvent): void {
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    e.stopPropagation();
    openCtxAlbumsFlyout(false, true);
  } else if (e.key === 'ArrowLeft' && ctxAlbumsOpen.value) {
    e.preventDefault();
    e.stopPropagation();
    closeCtxAlbumsFlyout(true);
  } else if (e.key === 'Enter' || e.key === ' ') {
    ctxLastAlbumPointerType = 'keyboard';
  }
}

function onCtxFlyoutKeydown(e: KeyboardEvent): void {
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    e.stopPropagation();
    closeCtxAlbumsFlyout(true);
  }
}

function onCtxAlbumTriggerClick(): void {
  const pointerType = ctxLastAlbumPointerType;
  ctxLastAlbumPointerType = '';
  if (!ctxAlbumsOpen.value) {
    openCtxAlbumsFlyout(false);
    return;
  }
  if (pointerType === 'touch' || pointerType === 'keyboard' || !ctxAlbumsOpenedByHover) {
    closeCtxAlbumsFlyout();
    return;
  }
  cancelCloseCtxAlbums();
  void nextTick(measureCtxFlyout);
}

async function addMixedItemsToAlbum(albId: string, ids: string[]): Promise<number> {
  const yandexPaths = ids.filter(isYandexFileId).map(yandexPathFromFileId);
  const qspaceIds = ids.filter((id) => !isYandexFileId(id));
  if (yandexPaths.length === 0) {
    return addGalleryAlbumItems(albId, qspaceIds);
  }
  const res = await spacesApi.addItems(albId, {
    ...(qspaceIds.length > 0 ? { fileIds: qspaceIds } : {}),
    yandexPaths,
  });
  void useSpaces().load(true);
  return res.added;
}

async function ctxAddToAlbum(albId: string): Promise<void> {
  const ids = ctxTargetIds.value;
  const targetAlbumName = ctxAlbumsList.value.find((a) => a.id === albId)?.name ?? '';
  closeCtxMenu();
  if (ids.length === 0) return;
  try {
    const added = await addMixedItemsToAlbum(albId, ids);
    if (added <= 0) {
      toast.show(fmt('photosAlreadyInAlbumToast', { album: targetAlbumName }), 'info');
      return;
    }
    const vars = { n: added, total: ids.length, album: targetAlbumName };
    toast.show(
      fmt(added < ids.length ? 'photosAddedPartialToast' : 'photosAddedToAlbumToast', vars),
      'success',
    );
    if (!isPhotosMock()) void useSpaces().load(true);
    feedRef.value?.refreshAlbums?.();
    if (!isYandexMode.value) void feedRef.value?.refresh();
    panelEpoch.value++;
  } catch (err) {
    toast.show(hubRefusalMessage(err) ?? t('photosAlbumAddFailedToast'), 'error');
  }
}

async function createAlbumAndAddMixedIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const name = (
    await promptDialog({
      title: t('photosNewAlbumTitle'),
      placeholder: t('photosNewAlbumName'),
      confirmLabel: 'Создать и добавить',
      maxLength: 120,
    })
  )?.trim();
  if (!name) return;
  let created = false;
  try {
    const { id: albId } = await createGalleryAlbum(name);
    created = true;
    const added = await addMixedItemsToAlbum(albId, ids);
    if (added <= 0) {
      toast.show(fmt('photosAlreadyInAlbumToast', { album: name }), 'info');
      return;
    }
    onToggleSelect(ids, false);
    const vars = { n: added, total: ids.length, album: name };
    toast.show(fmt('photosAlbumCreatedToast', vars), 'success');
    if (!isPhotosMock()) void useSpaces().load(true);
    feedRef.value?.refreshAlbums?.();
    if (!isYandexMode.value) void feedRef.value?.refresh();
    panelEpoch.value++;
  } catch (err) {
    toast.show((created ? refusedNewSpaceText(err, t) : null) ?? hubRefusalMessage(err) ?? t('photosAlbumAddFailedToast'), 'error');
  }
}

async function ctxCreateAlbumAndAdd(): Promise<void> {
  const ids = [...ctxTargetIds.value];
  closeCtxMenu();
  if (ids.length === 0) return;
  if (ids.some(isYandexFileId)) {
    await createAlbumAndAddMixedIds(ids);
    return;
  }
  ctxActionTargets.value = ids;
  try {
    await actions.createAlbumAndAdd();
  } finally {
    ctxActionTargets.value = null;
  }
}

async function onGroupAddToAlbum(albId: string): Promise<void> {
  const ids = [...moveTargetIds.value];
  if (!ids.some(isYandexFileId)) {
    await actions.addToAlbum(albId);
    return;
  }
  const targetAlbumName = actions.albums.value?.find((a) => a.id === albId)?.name ?? '';
  actions.closeAlbumMenu();
  if (ids.length === 0) return;
  try {
    const added = await addMixedItemsToAlbum(albId, ids);
    if (added <= 0) {
      toast.show(fmt('photosAlreadyInAlbumToast', { album: targetAlbumName }), 'info');
      return;
    }
    onToggleSelect(ids, false);
    const vars = { n: added, total: ids.length, album: targetAlbumName };
    toast.show(
      fmt(added < ids.length ? 'photosAddedPartialToast' : 'photosAddedToAlbumToast', vars),
      'success',
    );
    if (!isPhotosMock()) void useSpaces().load(true);
    feedRef.value?.refreshAlbums?.();
    if (!isYandexMode.value) void feedRef.value?.refresh();
    panelEpoch.value++;
  } catch {
    toast.show(t('photosAlbumAddFailedToast'), 'error');
  }
}

async function onGroupCreateAlbumAndAdd(): Promise<void> {
  const ids = [...moveTargetIds.value];
  if (!ids.some(isYandexFileId)) {
    await actions.createAlbumAndAdd();
    return;
  }
  actions.closeAlbumMenu();
  await createAlbumAndAddMixedIds(ids);
}

async function removeIdsFromCurrentAlbum(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  if (effectiveAlbumId.value && ids.some(isYandexFileId)) {
    const albId = effectiveAlbumId.value;
    const yandexPaths = ids.filter(isYandexFileId).map(yandexPathFromFileId);
    const qspaceIds = ids.filter((id) => !isYandexFileId(id));
    try {
      const res = await removeOwnSpaceItems(albId, {
        ...(qspaceIds.length > 0 ? { fileIds: qspaceIds } : {}),
        yandexPaths,
      });
      if (res.removed <= 0) {
        toast.show(t('photosNotInAlbumToast'), 'info');
        return;
      }
      onToggleSelect(ids, false);
      toast.show(
        fmt(removedFromSpaceKey(res.removed, ids.length, res.notYours), {
          n: res.removed,
          total: ids.length,
        }),
        'success',
      );
      void useSpaces().load(true);
      void loadAlbumName(albId);
      void feedRef.value?.refresh();
    } catch (err) {
      toast.show(t(albumRemoveErrorKey(err)), 'error');
    }
    return;
  }
  ctxActionTargets.value = ids;
  try {
    await actions.removeFromAlbum();
  } finally {
    ctxActionTargets.value = null;
  }
}

async function ctxRemoveFromAlbum(): Promise<void> {
  const ids = [...ctxTargetIds.value];
  closeCtxMenu();
  await removeIdsFromCurrentAlbum(ids);
}

async function removeSelectedFromAlbumAction(): Promise<void> {
  await removeIdsFromCurrentAlbum([...selected.value]);
}

function ctxOpenViewer(): void {
  const item = ctxMenu.value?.item ?? null;
  closeCtxMenu();
  if (item) onActivate(item);
}

function ctxOpenNewTab(): void {
  const item = ctxMenu.value?.item ?? null;
  closeCtxMenu();
  if (!item) return;
  let href: string;
  if (isYandexFileId(item.fileId)) {
    const yPath = (item as YandexViewerMediaItem).yandexPath || yandexPathFromFileId(item.fileId);
    const parent = yandexParentPath(yPath);
    const params = new URLSearchParams({ yandexPhoto: yPath, mode: 'media', yandexPath: parent });
    href = `/dashboard?${params.toString()}`;
  } else {
    const params = new URLSearchParams({ photo: item.fileId, mode: 'media' });
    href = `/dashboard?${params.toString()}`;
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(href, '_blank', 'noopener');
  }
}

function ctxShowFolder(): void {
  const folderId = ctxShowFolderTarget.value;
  const item = ctxMenu.value?.item ?? null;
  const fileId = item?.fileId ?? ctxTargetIds.value[0] ?? '';
  const isYandex = ctxIsYandex.value;
  closeCtxMenu();
  if (!folderId) return;
  if (isYandex) {
    preserveFocusForShowFolder = true;
    searchTypeFilter.value = 'all';
    clearSearch();
    if (fileId) {
      focusedId.value = fileId;
      if (item) focusedItemCache.value = item;
    }
    emit('select-yandex-path', folderId);
    void nextTick(() => {
      preserveFocusForShowFolder = false;
      if (fileId) focusTile(fileId);
    });
    return;
  }
  preserveFocusForShowFolder = true;
  searchTypeFilter.value = 'all';
  clearSearch();
  internalAlbumId.value = null;
  albumName.value = '';
  albumSourceFolderIds.value = new Set();
  if (fileId) {
    focusedId.value = fileId;
    if (item) focusedItemCache.value = item;
  }
  emit('show-folder-in-gallery', folderId, fileId);
  void nextTick(() => {
    preserveFocusForShowFolder = false;
    if (fileId) focusTile(fileId);
  });
}

function onMoveSelectYandex(): void {
  const ids = moveTargetIds.value.filter((id) => !isYandexFileId(id));
  actions.closeMove();
  if (ids.length === 0) return;
  emit('export-to-yandex', ids);
}

function triggerUnifiedMove(ids: string[]): void {
  if (ids.length === 0) return;
  const yandexPaths = ids.filter(isYandexFileId).map(yandexPathFromFileId);
  const qspaceIds = ids.filter((id) => !isYandexFileId(id));
  emit('move-items', { fileIds: qspaceIds, yandexPaths });
  if (props.useExternalMovePicker) return;
  if (yandexPaths.length > 0 && qspaceIds.length === 0) {
    emit('move-yandex-items', yandexPaths);
    return;
  }
  ctxActionTargets.value = ids;
  actions.openMove();
}

function ctxOpenMove(): void {
  const ids = [...ctxTargetIds.value];
  closeCtxMenu();
  triggerUnifiedMove(ids);
}

function moveSelectedAction(): void {
  triggerUnifiedMove([...selected.value]);
}

async function onMovePickedFolder(folder: PickedFolder): Promise<void> {
  const ids = [...moveTargetIds.value];
  const yandexPaths = ids.filter(isYandexFileId).map(yandexPathFromFileId);
  const qspaceIds = ids.filter((id) => !isYandexFileId(id));
  if (yandexPaths.length === 0) {
    await actions.moveTo(folder);
    return;
  }
  actions.closeMove();
  if (qspaceIds.length > 0) {
    ctxActionTargets.value = qspaceIds;
    await actions.moveTo(folder);
    ctxActionTargets.value = null;
  }
  try {
    const res = await yandexDisk.importToQspace(yandexPaths, folder.id);
    const total = (res?.importedFiles ?? 0) + (res?.importedFolders ?? 0);
    onToggleSelect(ids.filter(isYandexFileId), false);
    invalidateGalleryFolderFilesCache();
    void feedRef.value?.refresh();
    void refreshSidebarCounts();
    toast.show(
      fmt('yandexImportedToFolder', { n: total || yandexPaths.length, folder: folder.name }),
      'success',
    );
  } catch {
    toast.show(t('yandexOperationFailed'), 'error');
  }
}

async function downloadFeedItems(items: readonly ViewerMediaItem[]): Promise<void> {
  if (items.length === 0) return;
  const results = await Promise.allSettled(
    items.map(async (it) => {
      if (it.downloadAction) {
        await it.downloadAction();
        return;
      }
      if (isYandexFileId(it.fileId)) {
        const { href } = await yandexDisk.downloadLink(yandexPathFromFileId(it.fileId));
        downloadYandexLink(href, it.name);
        return;
      }
      await downloadDriveFile(it.fileId, it.name);
    }),
  );
  if (results.some((r) => r.status === 'rejected')) {
    toast.show(t('photosDownloadError'), 'error');
  }
}

async function ctxDownload(): Promise<void> {
  const ids = [...ctxTargetIds.value];
  const fallbackItem = ctxMenu.value?.item;
  closeCtxMenu();
  const targets = ids
    .map((id) => findLoadedItem(id) ?? (fallbackItem?.fileId === id ? fallbackItem : undefined))
    .filter((x): x is ViewerMediaItem => Boolean(x));
  if (targets.length === 0 && fallbackItem) targets.push(fallbackItem);
  await downloadFeedItems(targets);
}

function ctxOpenProperties(): void {
  const item = ctxMenu.value?.item ?? null;
  const id = item?.fileId ?? ctxTargetIds.value[0] ?? null;
  closeCtxMenu();
  if (id) {
    focusedId.value = id;
    if (item) focusedItemCache.value = item;
    panelId.value = id;
  }
  panelOpen.value = true;
}

async function deleteYandexIds(ids: string[]): Promise<boolean> {
  const yandexPaths = ids.filter(isYandexFileId).map(yandexPathFromFileId);
  if (yandexPaths.length === 0) return false;
  const title = yandexPaths.length === 1
    ? fmt('yandexDeleteTitle', { name: findLoadedItem(ids[0]!)?.name ?? yandexPaths[0]!.split('/').pop() ?? yandexPaths[0]! })
    : fmt('bulkDeleteTitle', { n: yandexPaths.length });
  const confirmed = await confirmDialog({
    title,
    confirmLabel: t('delete'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return false;

  const feedback = prepareDeleteFeedback(ids.map((id) => 'drive-file:' + id));
  const removedPaths = new Set<string>();
  let failed = false;
  for (const path of yandexPaths) {
    try {
      const outcome = await yandexDisk.remove(path);
      if (outcome && outcome.status === 'pending') {
        await settleYandexOutcome(outcome);
      }
      removedPaths.add(path);
    } catch {
      failed = true;
    }
  }
  if (removedPaths.size > 0) {
    feedback([...removedPaths].map((path) => 'drive-file:' + YANDEX_ID_PREFIX + path));
    yandexRawItems.value = yandexRawItems.value.filter((it) => !removedPaths.has(it.path));
    albumYandexRawItems.value = albumYandexRawItems.value.filter((it) => !removedPaths.has(it.path));
    favoriteYandexItems.value = favoriteYandexItems.value.filter((it) => !removedPaths.has(it.yandexPath));
    yandexSearchItems.value = yandexSearchItems.value.filter((it) => !removedPaths.has(it.yandexPath));
    if (albumYandexSpaceFeedItems.value) {
      albumYandexSpaceFeedItems.value = {
        ...albumYandexSpaceFeedItems.value,
        items: albumYandexSpaceFeedItems.value.items.filter((it) => !it.path || !removedPaths.has(it.path)),
      };
    }
    yandexLib.invalidate();
    void invalidateYandexFolderCache([
      ...removedPaths,
      ...(props.externalYandexPath ? [props.externalYandexPath] : []),
    ]);
    clearSelection();
    const removedIds = new Set([...removedPaths].map((p) => `${YANDEX_ID_PREFIX}${p}`));
    for (const id of removedIds) {
      if (prefs.isFavorite(id)) {
        prefs.toggleFavorite(id);
      }
    }
    if (focusedId.value && removedIds.has(focusedId.value)) {
      focusedId.value = null;
      focusedItemCache.value = null;
    }
    if (panelId.value && removedIds.has(panelId.value)) panelId.value = null;
    if (searchItems.value.some((i) => removedIds.has(i.fileId))) {
      searchItems.value = searchItems.value.filter((i) => !removedIds.has(i.fileId));
    }
    if (props.externalYandexPath) {
      void loadYandexMedia(props.externalYandexPath, true);
    } else {
      feedRef.value?.removeItems?.([...removedIds]);
    }
    void refreshSidebarCounts();
  }
  if (failed) {
    toast.show(t('yandexOperationFailed'), 'error');
  }
  return removedPaths.size > 0;
}

async function deleteFileIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  if (ids.some(isYandexFileId)) {
    await deleteYandexIds(ids);
    return;
  }
  const feedback = prepareDeleteFeedback(ids.map((id) => 'drive-file:' + id));
  const results = await Promise.allSettled(ids.map((id) => driveApi.trashFile(id)));
  const deleted = ids.filter((_, index) => results[index]?.status === 'fulfilled');
  if (deleted.length !== ids.length) toast.show(t('driveMoveToTrashFailedMessage'), 'error');
  if (!deleted.length) return;
  feedback(deleted.map((id) => 'drive-file:' + id));
  clearSelection();
  if (focusedId.value && deleted.includes(focusedId.value)) {
    focusedId.value = null;
    focusedItemCache.value = null;
  }
  if (panelId.value && deleted.includes(panelId.value)) panelId.value = null;
  feedRef.value?.removeItems?.(deleted);
  if (searchItems.value.some((i) => deleted.includes(i.fileId))) {
    const idSet = new Set(deleted);
    searchItems.value = searchItems.value.filter((i) => !idSet.has(i.fileId));
  }
  void refreshSidebarCounts();
}

const deletingViewerIds = new Set<string>();
async function onViewerDelete(item: ViewerMediaItem, alreadyConfirmed = false): Promise<void> {
  if (!item?.fileId || deletingViewerIds.has(item.fileId)) return;
  deletingViewerIds.add(item.fileId);
  const isYandex = isYandexFileId(item.fileId);
  if (isYandex && !alreadyConfirmed) {
    const confirmed = await confirmDialog({
      title: fmt('yandexDeleteTitle', { name: item.name }),
      confirmLabel: t('delete'),
      cancelLabel: t('cancel'),
      danger: true,
    });
    if (!confirmed) {
      deletingViewerIds.delete(item.fileId);
      return;
    }
  }
  const feedback = prepareDeleteFeedback();
  try {
    if (isYandex) {
      const path = yandexPathFromFileId(item.fileId);
      const outcome = await yandexDisk.remove(path);
      if (outcome && outcome.status === 'pending') {
        await settleYandexOutcome(outcome);
      }
      yandexRawItems.value = yandexRawItems.value.filter((it) => it.path !== path);
      albumYandexRawItems.value = albumYandexRawItems.value.filter((it) => it.path !== path);
      favoriteYandexItems.value = favoriteYandexItems.value.filter((it) => it.yandexPath !== path);
      yandexSearchItems.value = yandexSearchItems.value.filter((it) => it.yandexPath !== path);
      const removedId = `${YANDEX_ID_PREFIX}${path}`;
      if (prefs.isFavorite(removedId)) {
        prefs.toggleFavorite(removedId);
      }
      if (albumYandexSpaceFeedItems.value) {
        albumYandexSpaceFeedItems.value = {
          ...albumYandexSpaceFeedItems.value,
          items: albumYandexSpaceFeedItems.value.items.filter((it) => it.path !== path),
        };
      }
      yandexLib.invalidate();
      void invalidateYandexFolderCache([
        path,
        ...(props.externalYandexPath ? [props.externalYandexPath] : []),
      ]);
    } else {
      await driveApi.trashFile(item.fileId);
    }
  } catch (err) {
    deletingViewerIds.delete(item.fileId);
    toast.show(err instanceof Error && err.message ? err.message : t('photosPanelSaveError'), 'error');
    return;
  }
  feedback();
  deletingViewerIds.delete(item.fileId);

  if (!(isYandex && props.externalYandexPath)) {
    feedRef.value?.removeItems?.([item.fileId]);
  }
  if (searchItems.value.some((i) => i.fileId === item.fileId)) {
    searchItems.value = searchItems.value.filter((i) => i.fileId !== item.fileId);
  }
  if (selected.value.has(item.fileId)) {
    onToggleSelect([item.fileId], false);
  }

  const v = viewer.value;
  if (v) {
    const nextItems = v.items.filter((i) => i.fileId !== item.fileId);
    if (nextItems.length === 0) {
      viewer.value = null;
      if (focusedId.value === item.fileId) {
        focusedId.value = null;
        focusedItemCache.value = null;
      }
      if (panelId.value === item.fileId) panelId.value = null;
    } else {
      const nextIndex = Math.min(v.index, nextItems.length - 1);
      const nextItem = nextItems[nextIndex]!;
      viewer.value = { items: nextItems, index: nextIndex };
      focusedId.value = nextItem.fileId;
      focusedItemCache.value = nextItem;
      if (panelOpen.value && panelId.value) panelId.value = nextItem.fileId;
      emitFocusPhoto(nextItem);
      maybeLoadMoreForViewer(nextIndex, nextItems);
    }
  }

  if (isYandex && props.externalYandexPath) {
    void loadYandexMedia(props.externalYandexPath, true);
  } else {
    void refreshSidebarCounts();
  }
}

function onViewerTransferToQspace(item: ViewerMediaItem): void {
  const path = item.yandexPath || (isYandexFileId(item.fileId) ? yandexPathFromFileId(item.fileId) : '');
  if (!path) return;
  viewer.value = null;
  emit('move-yandex-items', [path]);
}

async function ctxDelete(): Promise<void> {
  const ids = ctxTargetIds.value;
  closeCtxMenu();
  await deleteFileIds(ids);
}

async function downloadSelectedAction(): Promise<void> {
  await downloadFeedItems(selectedFeedItems.value);
}

async function deleteSelectedAction(): Promise<void> {
  await deleteFileIds([...selected.value]);
}

async function mobileShareSelected(): Promise<void> {
  const ids = [...selected.value];
  if (ids.length === 0) return;
  const first = findLoadedItem(ids[0]!);
  if (ids.length === 1 && first) {
    await shareSingleItem(first);
  } else {
    emit('share-photos', ids);
  }
}

async function mobileDownloadSelected(): Promise<void> {
  const ids = [...selected.value];
  if (ids.length === 0) return;
  const items = ids
    .map((id) => findLoadedItem(id))
    .filter((x): x is ViewerMediaItem => Boolean(x));
  await downloadFeedItems(items);
}

async function mobileDeleteSelected(): Promise<void> {
  await deleteFileIds([...selected.value]);
}

function revealTopChrome(): void {
  if (prefs.headroomHidden.value) {
    prefs.setHeadroomHidden(false);
  }
}

function onSortMenuOpenChange(open: boolean): void {
  sortMenuOpen.value = open;
  revealTopChrome();
}

const isTopChromeHidden = computed(() => (
  prefs.headroomHidden.value
  && !searchActive.value
  && selected.value.size < 2
  && !ctxMenu.value
  && !moreAt.value
  && !sortMenuOpen.value
  && !actions.albumMenuOpen.value
  && !moveOpen.value
  && props.activeSection !== 'trash'
  && !showPeopleGrid.value
));

watch(searchActive, (active) => {
  if (active) prefs.setHeadroomHidden(false);
});

watch(
  () => Boolean(searchQuery.value.trim()),
  (active, _prev, onCleanup) => {
    if (!active) return;
    const off = registerBackHandler(() => {
      clearSearch();
      return true;
    });
    onCleanup(off);
  },
  { flush: 'sync' },
);

watch(
  () => selected.value.size > 0,
  (hasSel, _prev, onCleanup) => {
    if (!hasSel) return;
    const off = registerBackHandler(() => {
      clearSelection();
      return true;
    });
    onCleanup(off);
  },
  { flush: 'sync' },
);

watch(
  () => Boolean(panelOpen.value),
  (open, _prev, onCleanup) => {
    if (!open) return;
    const off = registerBackHandler(() => {
      closePanel(false);
      return true;
    });
    onCleanup(off);
  },
  { flush: 'sync' },
);

watch(
  () => actions.albumMenuOpen.value,
  (open, _prev, onCleanup) => {
    if (!open) return;
    const off = registerBackHandler(() => {
      actions.closeAlbumMenu();
      return true;
    });
    onCleanup(off);
  },
  { flush: 'sync' },
);

watch(
  () => Boolean(ctxMenu.value),
  (open, _prev, onCleanup) => {
    if (!open) return;
    const off = registerBackHandler(() => {
      if (ctxAlbumsOpen.value) {
        closeCtxAlbumsFlyout(true);
        return true;
      }
      closeCtxMenu();
      return true;
    });
    onCleanup(off);
  },
  { flush: 'sync' },
);

watch(
  [
    sortMenuOpen,
    () => Boolean(ctxMenu.value),
    () => actions.albumMenuOpen.value,
    moveOpen,
    () => props.activeSection,
    effectiveAlbumId,
    () => props.externalFolderId,
    () => props.externalYandexPath,
  ],
  () => {
    prefs.setHeadroomHidden(false);
  },
);

watch(
  () => selected.value.size,
  (size) => {
    if (size > 1) {
      closeCtxMenu();
      prefs.setHeadroomHidden(false);
    }
  },
);

function onWindowKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (
    viewer.value
    || moveOpen.value
    || document.querySelector('[role="dialog"]:not(.dp-album-picker):not([data-s2-popover]), .modal-backdrop')
  ) {
    return;
  }
  if (ctxMenu.value) {
    e.preventDefault();
    closeCtxMenu();
    return;
  }
  if (actions.albumMenuOpen.value) {
    e.preventDefault();
    actions.closeAlbumMenu();
    return;
  }
  if (inlineSearchRef.value?.handleEscape?.()) {
    e.preventDefault();
    return;
  }
  if (searchActive.value || query.value.trim() !== '' || searchTypeFilter.value !== 'all') {
    e.preventDefault();
    searchTypeFilter.value = 'all';
    clearSearch();
    return;
  }
  if (selected.value.size > 0 || focusedId.value !== null) {
    e.preventDefault();
    clearSelection();
    focusedId.value = null;
    focusedItemCache.value = null;
    return;
  }
  if (panelOpen.value) {
    e.preventDefault();
    closePanel();
  }
}

const STARTUP_DEFER_MS = 1500;
let startupSecondaryReleased = false;
let startupDeferTimer: ReturnType<typeof setTimeout> | null = null;
let skipNextSummaryCountsSig: string | null = null;

function currentCountsSig(): string {
  const sourcesKey = isYandexAvailable.value ? 'qspace,yandex' : 'qspace';
  return `${sourcesKey}|${favoriteYandexPaths.value.join('\0')}`;
}

function scheduleStartupDeferTimer(): void {
  if (startupSecondaryReleased || startupDeferTimer !== null) return;
  startupDeferTimer = setTimeout(() => {
    releaseStartupSecondary();
  }, STARTUP_DEFER_MS);
}

function releaseStartupSecondary(): void {
  if (startupSecondaryReleased) return;
  if (!yandexStartupReady.value && deferInitialFeedLoad.value) return;
  startupSecondaryReleased = true;
  if (startupDeferTimer !== null) {
    clearTimeout(startupDeferTimer);
    startupDeferTimer = null;
  }
  if (!isPhotosMock()) {
    void loadSpaces();
  }
  void refreshSidebarCounts();
}

function onFirstScreenReady(): void {
  releaseStartupSecondary();
}

watch(yandexStartupReady, (ready) => {
  if (ready) {
    scheduleStartupDeferTimer();
  }
});

onMounted(() => {
  prefs.setHeadroomHidden(false);
  window.addEventListener('keydown', onWindowKeydown);
  window.addEventListener('dragend', clearGalleryDropState);
  window.addEventListener('blur', clearGalleryDropState);
  window.addEventListener('drop', clearGalleryDropState);
  if (!mockMode && !yandexStatusSettled.value) {
    void loadYandexStatus();
  }
  if (!yandexStartupReady.value) {
    yandexStatusWaitTimer = setTimeout(() => {
      markYandexStartupReady();
    }, YANDEX_STATUS_WAIT_CAP_MS);
  } else {
    scheduleStartupDeferTimer();
  }
});

watch(
  [
    () => favoriteYandexPaths.value.join('\0'),
    () => isYandexAvailable.value,
  ],
  () => {
    if (startupSecondaryReleased) {
      skipNextSummaryCountsSig = currentCountsSig();
      void refreshSidebarCounts();
    }
  },
);

// ----- panel (resizable) and viewer -----

function shownItems(): ViewerMediaItem[] {
  if (searchActive.value) return scopedSearchItems.value.map(normalizeViewerItem);
  const fromFeed = (feedRef.value?.orderedItems() ?? []) as ViewerMediaItem[];
  if (isYandexMode.value && fromFeed.length === 0) return yandexFeedItems.value;
  return fromFeed.map(normalizeViewerItem);
}

const selectedFeedItems = computed<FeedItem[]>(() => {
  if (selected.value.size < 2) return [];
  const byId = new Map(shownItems().map((i) => [i.fileId, i]));
  return [...selected.value].map((id) => byId.get(id)).filter((x): x is FeedItem => Boolean(x));
});

const isPanelVisible = computed(() => panelOpen.value && (Boolean(panelId.value) || selectedFeedItems.value.length > 1));

let lastFeedTotal: number | undefined;
let lastSidebarCounts: GallerySidebarCounts = {};
let countsSeq = 0;

async function refreshSidebarCounts(): Promise<void> {
  const seq = ++countsSeq;
  const counts: GallerySidebarCounts = {};
  const loaded = feedRef.value?.orderedItems() ?? [];
  const unifiedSources: FeedSource[] = isYandexAvailable.value ? ['qspace', 'yandex'] : ['qspace'];

  const baseParams = {
    sort: [],
    levels: ['date' as const],
    period: 'month' as const,
    shared: view.state.value.shared,
  };

  const sumGroups = (res: { groups?: Array<{ count: number }> } | undefined): number | undefined =>
    Array.isArray(res?.groups) ? res.groups.reduce((s, g) => s + g.count, 0) : undefined;

  const isAllSection =
    props.activeSection === 'library'
    && !effectiveAlbumId.value
    && !props.externalFolderId
    && !isYandexMode.value
    && selectedPeople.value.length === 0;

  let libraryTotal: number | undefined;
  if (typeof photosApi?.summary === 'function') {
    try {
      libraryTotal = sumGroups(await photosApi.summary({ ...baseParams, filter: 'all', sources: unifiedSources }));
    } catch {
      // Ignore summary count error
    }
  }
  if (seq !== countsSeq) return;
  if (libraryTotal === undefined && isAllSection && typeof lastFeedTotal === 'number') {
    libraryTotal = lastFeedTotal;
  }
  if ((libraryTotal === undefined || libraryTotal === 0) && isAllSection && loaded.length > 0) {
    libraryTotal = loaded.length;
  }

  let photoTotal: number | undefined;
  let qspaceFavTotal: number | undefined;
  let vidTotal: number | undefined;
  if (loaded.length > 0 && typeof libraryTotal === 'number' && loaded.length >= libraryTotal && isAllSection) {
    photoTotal = loaded.filter((i) => i.kind !== 'video').length;
    qspaceFavTotal = loaded.filter((i) => !isYandexFileId(i.fileId) && i.favorite).length;
    vidTotal = loaded.filter((i) => i.kind === 'video').length;
  } else if (typeof photosApi?.summary === 'function') {
    const [photoRes, favRes, vidRes] = await Promise.allSettled([
      photosApi.summary({ ...baseParams, filter: 'photo', sources: unifiedSources }),
      photosApi.summary({ ...baseParams, filter: 'fav', sources: ['qspace'] }),
      photosApi.summary({ ...baseParams, filter: 'video', sources: unifiedSources }),
    ]);
    if (seq !== countsSeq) return;
    if (photoRes.status === 'fulfilled') {
      photoTotal = sumGroups(photoRes.value);
    }
    if (favRes.status === 'fulfilled') {
      qspaceFavTotal = sumGroups(favRes.value);
    }
    if (vidRes.status === 'fulfilled') {
      vidTotal = sumGroups(vidRes.value);
    }
  }

  if (typeof photosApi?.summary === 'function') {
    try {
      // `shared=0` is the hub's own answer to «only mine».
      counts.mine = sumGroups(await photosApi.summary({ ...baseParams, shared: false, filter: 'all', sources: unifiedSources }));
    } catch {
      // No number beats a wrong one.
    }
    if (seq !== countsSeq) return;
  }

  const yFavCount = isYandexAvailable.value ? favoriteYandexPaths.value.length : 0;

  if (typeof libraryTotal === 'number') {
    counts.library = libraryTotal;
    counts.recent = Math.min(24, libraryTotal);
  }

  if (typeof photoTotal === 'number') {
    counts.photos = photoTotal;
  }
  if (typeof qspaceFavTotal === 'number' || yFavCount > 0) {
    counts.favorites = (qspaceFavTotal ?? 0) + yFavCount;
  }
  if (typeof vidTotal === 'number') {
    counts.videos = vidTotal;
  }

  counts.people = resolvedPeople.value.length;

  if (typeof driveApi?.getTrash === 'function') {
    try {
      const trashRes = await driveApi.getTrash({ limit: 100 });
      if (seq !== countsSeq) return;
      if (Array.isArray(trashRes?.items)) counts.trash = trashRes.items.length;
    } catch {
      // Ignore trash count error
    }
  }

  if (seq !== countsSeq) return;
  lastSidebarCounts = counts;
  emit('update:counts', counts);
}

function onFeedSummary(total: number): void {
  lastFeedTotal = total;
  if (startupSecondaryReleased) {
    const sig = currentCountsSig();
    if (skipNextSummaryCountsSig === sig) {
      skipNextSummaryCountsSig = null;
      return;
    }
    void refreshSidebarCounts();
  }
}

function onFeedUnitsLoaded(): void {
  const nextPeople = resolvedPeople.value.length;
  if (lastSidebarCounts.people !== nextPeople) {
    lastSidebarCounts = { ...lastSidebarCounts, people: nextPeople };
    emit('update:counts', { ...lastSidebarCounts });
  }
}

function onTrashRestored(): void {
  void feedRef.value?.refresh();
  void refreshSidebarCounts();
}

function onTrashFeedback(type: 'success' | 'error', message: string): void {
  toast.show(message, type);
}

function toggleInfoPanel(): void {
  if (isPanelVisible.value) {
    panelOpen.value = false;
    return;
  }
  const target = focusedId.value ?? [...selected.value][0] ?? shownItems()[0]?.fileId ?? null;
  if (target) {
    panelId.value = target;
    focusedId.value = target;
  }
  panelOpen.value = true;
}

let stopDrag: (() => void) | null = null;

function onPanelSashDown(e: PointerEvent): void {
  e.preventDefault();
  stopDrag?.();
  const startX = e.clientX;
  const startW = panelWidth.value;
  panelDragging.value = true;

  const onMove = (ev: PointerEvent) => {
    const dx = startX - ev.clientX;
    const raw = startW + dx;
    if (raw < PANEL_COLLAPSE_THRESHOLD) {
      panelOpen.value = false;
    } else {
      panelWidth.value = Math.max(PANEL_MIN_W, Math.min(PANEL_MAX_W, Math.round(raw)));
    }
  };

  const cleanup = () => {
    panelDragging.value = false;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (stopDrag === cleanup) stopDrag = null;
  };

  const onUp = () => {
    cleanup();
  };

  stopDrag = cleanup;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

function emitFocusPhoto(item: FeedItem): void {
  if (effectiveAlbumId.value) return;
  emit('focus-photo', item);
}

function onOpen(item: FeedItem): void {
  const normalized = normalizeViewerItem(item);
  focusedId.value = normalized.fileId;
  focusedItemCache.value = normalized;
  emitFocusPhoto(normalized);
  if (panelOpen.value) {
    panelId.value = normalized.fileId;
  }
}

function onFeedFocusPhoto(item: FeedItem): void {
  if (focusedId.value === item.fileId && focusedItemCache.value?.fileId === item.fileId) return;
  const normalized = normalizeViewerItem(item);
  focusedId.value = normalized.fileId;
  focusedItemCache.value = normalized;
  emitFocusPhoto(normalized);
}

function maybeLoadMoreForViewer(index: number, items: ViewerMediaItem[]): void {
  if (index < items.length - 5) return;
  if (isYandexMode.value) {
    if (yandexHasMore.value && !yandexLoadingMore.value) {
      void loadMoreYandexFolder();
    }
    return;
  }
  if (searchActive.value) {
    if (searchCursor.value !== null) loadMoreSearch();
    return;
  }
  const activeId = items[index]?.fileId;
  void Promise.resolve(feedRef.value?.loadMore?.()).then((loaded) => {
    if (!loaded || !viewer.value || searchActive.value) return;
    const fresh = shownItems();
    if (fresh.length === 0) return;
    const targetId = viewer.value.items[viewer.value.index]?.fileId ?? activeId;
    const found = targetId ? fresh.findIndex((i) => i.fileId === targetId) : -1;
    const nextIdx = found >= 0 ? found : Math.min(viewer.value.index, fresh.length - 1);
    viewer.value = { items: fresh, index: nextIdx };
  });
}

function onActivate(item: ViewerMediaItem): void {
  const normalized = normalizeViewerItem(item);
  const items = shownItems();
  const index = items.findIndex((i) => i.fileId === normalized.fileId);
  const resolvedItems = index >= 0 ? items : [normalized];
  const resolvedIndex = index >= 0 ? index : 0;
  const activeItem = resolvedItems[resolvedIndex]!;
  focusedId.value = activeItem.fileId;
  focusedItemCache.value = activeItem;
  emitFocusPhoto(activeItem);
  if (panelOpen.value) panelId.value = activeItem.fileId;
  viewer.value = { items: resolvedItems, index: resolvedIndex };
  maybeLoadMoreForViewer(resolvedIndex, resolvedItems);
}

function stepViewer(delta: number): void {
  const v = viewer.value;
  if (!v) return;
  const index = Math.min(v.items.length - 1, Math.max(0, v.index + delta));
  if (index === v.index) return;
  const next = v.items[index]!;
  viewer.value = { items: v.items, index };
  focusedId.value = next.fileId;
  focusedItemCache.value = next;
  if (panelOpen.value && panelId.value) panelId.value = next.fileId;
  emitFocusPhoto(next);
  maybeLoadMoreForViewer(index, v.items);
}

function jumpViewer(index: number): void {
  const v = viewer.value;
  if (!v || index < 0 || index >= v.items.length) return;
  const next = v.items[index]!;
  viewer.value = { items: v.items, index };
  focusedId.value = next.fileId;
  focusedItemCache.value = next;
  if (panelOpen.value && panelId.value) panelId.value = next.fileId;
  emitFocusPhoto(next);
  maybeLoadMoreForViewer(index, v.items);
}

watch(scopedSearchItems, (list) => {
  if (viewer.value && searchActive.value) {
    viewer.value = { ...viewer.value, items: list };
  }
});

watch(yandexFeedItems, (list) => {
  if (viewer.value && isYandexMode.value && !searchActive.value && list.length > viewer.value.items.length) {
    const activeId = viewer.value.items[viewer.value.index]?.fileId;
    const idx = activeId ? list.findIndex((i) => i.fileId === activeId) : viewer.value.index;
    viewer.value = { items: list, index: idx >= 0 ? idx : Math.min(viewer.value.index, list.length - 1) };
  }
});

function focusTile(fileId: string): void {
  const safe = fileId.replace(/"/g, '');
  rootEl.value?.querySelector<HTMLElement>(`[data-file-id="${safe}"]`)?.focus();
}

function focusFile(fileId: string): void {
  if (!fileId) return;
  focusedId.value = fileId;
  const found = findLoadedItem(fileId);
  if (found) focusedItemCache.value = found;
  else if (focusedItemCache.value?.fileId !== fileId) focusedItemCache.value = null;
  panelId.value = fileId;
  focusTile(fileId);
  void nextTick(() => focusTile(fileId));
}

function focusSearch(): void {
  inlineSearchRef.value?.focus();
}

function getActiveFocusTransfer(): GalleryFocusTransfer | null {
  const primaryId = focusedId.value ?? (selected.value.size > 0 ? [...selected.value][0]! : null);
  if (!primaryId || isYandexFileId(primaryId)) return null;
  const item = findLoadedItem(primaryId)
    ?? (focusedItemCache.value?.fileId === primaryId ? focusedItemCache.value : null);
  const resolvedFolderId = item ? item.folderId : (folderOf(primaryId) ?? null);
  const primaryShared = Boolean(item?.share);
  const matchingSelectedIds = selected.value.size >= 2
    ? [...selected.value].filter((id) => {
      if (id === primaryId) return true;
      const candidate = findLoadedItem(id);
      const candFolderId = candidate ? candidate.folderId : (folderOf(id) ?? null);
      const candShared = Boolean(candidate?.share);
      return candFolderId === resolvedFolderId && candShared === primaryShared;
    })
    : [primaryId];
  if (!matchingSelectedIds.includes(primaryId)) matchingSelectedIds.unshift(primaryId);
  return {
    fileId: primaryId,
    folderId: resolvedFolderId,
    shared: primaryShared,
    selectedIds: matchingSelectedIds,
  };
}

function refresh(opts?: { clearSelection?: boolean; invalidateFolders?: boolean }): void {
  if (opts?.clearSelection !== false) {
    selected.value = new Set();
  }
  if (opts?.invalidateFolders !== false) {
    invalidateGalleryFolderFilesCache();
  }
  if (isYandexMode.value && props.externalYandexPath !== null && props.externalYandexPath !== undefined) {
    void invalidateYandexFolderCache([props.externalYandexPath]);
    void loadYandexMedia(props.externalYandexPath, true);
  } else {
    if (effectiveAlbumId.value) {
      void loadAlbumName(effectiveAlbumId.value);
    }
    void feedRef.value?.refresh();
  }
  void refreshSidebarCounts();
  if (searchActive.value && searchQuery.value) {
    void runSearch(searchQuery.value);
  }
}

function openPhotoById(fileId: string): boolean {
  if (!fileId) return false;
  const found = findLoadedItem(fileId);
  if (!found) return false;
  onActivate(found);
  return true;
}

defineExpose({ addToSpace, focusFile, openPhotoById, focusSearch, getActiveFocusTransfer, refresh, clearPeopleSelection });

function closePanel(restoreFocus = true): void {
  const id = panelId.value;
  panelOpen.value = false;
  if (restoreFocus && id) void nextTick(() => focusTile(id));
}

function onRootKeydown(e: KeyboardEvent): void {
  if (layoutShortcutsEnabled() && (e.defaultPrevented || (e.target instanceof HTMLElement && e.target.isContentEditable))) return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (shortcutKey(e) === 'i' && !viewer.value && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    toggleInfoPanel();
  }
}

function onOpenFolder(folderId: string): void {
  if (selected.value.size >= 1) {
    onToggleSelect([folderId], !selected.value.has(folderId));
    return;
  }
  emit('openFolder', folderId, panelId.value ?? '');
}

function onOpenAlbum(id: string): void {
  if (selected.value.size >= 1) {
    onToggleSelect([id], !selected.value.has(id));
    return;
  }
  clearSearch();
  internalAlbumId.value = id;
  albumName.value = '';
  clearSelection();
  emit('select-album', id);
}

function onViewerAlbumsChanged(change: { fileId: string; albumIds: string[] }): void {
  if (viewer.value) {
    const updated = viewer.value.items.map((i) =>
      i.fileId === change.fileId ? { ...i, albumIds: change.albumIds } : i,
    );
    viewer.value = { items: updated, index: viewer.value.index };
  }
  if (!isPhotosMock()) void useSpaces().load(true);
}

function onPanelChanged(change: { fileId: string; favorite?: boolean; albumIds?: string[] }): void {
  const { fileId, ...patch } = change;
  const feed = feedRef.value;
  if (patch.albumIds !== undefined && view.state.value.captions.includes('album')) {
    feed?.refreshAlbums?.();
  }
  feed?.patchItem(fileId, patch);
  const albumMoved = patch.albumIds !== undefined && (effectiveAlbumId.value !== null || feedParams.value.levels.includes('album'));
  const leavesFavorites = patch.favorite !== undefined && view.state.value.filter === 'fav';
  if (albumMoved || leavesFavorites) void feed?.refresh();
  if (searchItems.value.some((i) => i.fileId === fileId)) {
    searchItems.value = searchItems.value.map((i) => (i.fileId === fileId ? { ...i, ...patch } : i));
  }
  if (patch.favorite !== undefined) {
    if (viewer.value) {
      const idx = viewer.value.items.findIndex((i) => i.fileId === fileId);
      if (idx >= 0) {
        const updated = viewer.value.items.map((i) => (i.fileId === fileId ? { ...i, favorite: patch.favorite! } : i));
        viewer.value = { items: updated, index: viewer.value.index };
      }
    }
    if (focusedItemCache.value?.fileId === fileId) {
      focusedItemCache.value = { ...focusedItemCache.value, favorite: patch.favorite };
    }
    void refreshSidebarCounts();
  }
}

// ----- damped rubber-band pull-to-refresh (Media) -----
const GALLERY_PULL_THRESHOLD = 72;
let galleryPullStartY: number | null = null;
let galleryPullStartX: number | null = null;
let galleryPullHapticFired = false;
const galleryPullDistance = ref(0);
const galleryRefreshing = ref(false);
let galleryRefreshTimer: ReturnType<typeof setTimeout> | null = null;

const galleryPullReady = computed(() => galleryPullDistance.value >= GALLERY_PULL_THRESHOLD);
const galleryPullStyle = computed(() => {
  const offsetY = galleryRefreshing.value ? 0 : Math.max(0, 8 - Math.round(galleryPullDistance.value * 0.12));
  const opacity = galleryRefreshing.value ? 1 : Math.min(1, galleryPullDistance.value / 36);
  return {
    transform: `translate3d(-50%, ${offsetY}px, 0)`,
    opacity: opacity.toFixed(2),
  };
});

let albumHeroResizeObserver: ResizeObserver | null = null;
let albumHeroScrollerEl: HTMLElement | null = null;

function onAlbumFeedScroll(): void {
  albumHeroScrollTop.value = albumHeroScrollerEl?.scrollTop ?? 0;
}

function detachAlbumHeroObservers(): void {
  albumHeroResizeObserver?.disconnect();
  albumHeroResizeObserver = null;
  if (albumHeroScrollerEl) {
    albumHeroScrollerEl.removeEventListener('scroll', onAlbumFeedScroll);
    albumHeroScrollerEl = null;
  }
}

function syncAlbumHeroObservers(): void {
  detachAlbumHeroObservers();
  if (!showAlbumHero.value) {
    albumHeroScrollTop.value = 0;
    return;
  }
  const hero = albumHeroEl.value;
  if (hero) {
    const measured = Math.ceil(hero.getBoundingClientRect().height);
    if (measured > 0) albumHeroHeight.value = measured;
    if (typeof ResizeObserver === 'function') {
      albumHeroResizeObserver = new ResizeObserver(() => {
        const nextH = Math.ceil(hero.getBoundingClientRect().height);
        if (nextH > 0) albumHeroHeight.value = nextH;
      });
      albumHeroResizeObserver.observe(hero);
    }
  }
  const scroller = rootEl.value?.querySelector<HTMLElement>('.pf-scroller') ?? null;
  if (scroller) {
    albumHeroScrollerEl = scroller;
    albumHeroScrollTop.value = scroller.scrollTop;
    scroller.addEventListener('scroll', onAlbumFeedScroll, { passive: true });
  }
}

watch([showAlbumHero, showPeopleStrip, isPersonPage, effectiveAlbumId, () => recentByOwner.value, () => contextStripPeople.value.length], () => {
  void nextTick(syncAlbumHeroObservers);
}, { immediate: true });

function resetGalleryPull(): void {
  galleryPullStartY = null;
  galleryPullStartX = null;
  galleryPullHapticFired = false;
  galleryPullDistance.value = 0;
}

function canStartGalleryPull(event: TouchEvent): boolean {
  if (event.touches.length !== 1 || galleryRefreshing.value) return false;
  if (viewer.value || ctxMenu.value || moveOpen.value || actions.albumMenuOpen.value) return false;
  if (showPeopleGrid.value || props.activeSection === 'trash') return false;
  if (feedRef.value?.isPinching) return false;
  const target = event.target as HTMLElement | null;
  if (target?.closest('[data-testid="scrubber"], .dp-top, .dp-ctx-menu, .dp-album-picker, input, textarea, select')) {
    return false;
  }
  const touch = event.touches[0];
  if (!touch || touch.clientX <= 24) return false;
  const currentScrollTop = searchActive.value
    ? (rootEl.value?.querySelector<HTMLElement>('.sg')?.scrollTop ?? 0)
    : (feedRef.value?.getScrollTop?.() ?? 0);
  return currentScrollTop <= 0;
}

function onGalleryPullStart(event: TouchEvent): void {
  if (!canStartGalleryPull(event)) {
    resetGalleryPull();
    return;
  }
  const touch = event.touches[0];
  if (!touch) return;
  galleryPullStartY = touch.clientY;
  galleryPullStartX = touch.clientX;
  galleryPullHapticFired = false;
}

function onGalleryPullMove(event: TouchEvent): void {
  if (event.touches.length !== 1 || feedRef.value?.isPinching) {
    if (galleryPullStartY !== null) resetGalleryPull();
    return;
  }
  if (galleryPullStartY === null || galleryPullStartX === null || galleryRefreshing.value) return;
  const touch = event.touches[0];
  if (!touch) return;
  const dy = touch.clientY - galleryPullStartY;
  const dx = touch.clientX - galleryPullStartX;
  if (dy <= 0) {
    galleryPullDistance.value = 0;
    return;
  }
  if (galleryPullDistance.value === 0 && Math.abs(dx) > dy * 0.9) {
    resetGalleryPull();
    return;
  }
  const currentScrollTop = searchActive.value
    ? (rootEl.value?.querySelector<HTMLElement>('.sg')?.scrollTop ?? 0)
    : (feedRef.value?.getScrollTop?.() ?? 0);
  if (currentScrollTop > 0) {
    resetGalleryPull();
    return;
  }
  const damped = Math.min(GALLERY_PULL_THRESHOLD + 40, Math.pow(dy, 0.78));
  galleryPullDistance.value = damped;
  if (damped >= GALLERY_PULL_THRESHOLD && !galleryPullHapticFired) {
    galleryPullHapticFired = true;
    emitQSpaceHaptic('confirm');
  }
  if (event.cancelable) {
    event.preventDefault();
  }
}

function onGalleryPullEnd(): void {
  const shouldRefresh = galleryPullDistance.value >= GALLERY_PULL_THRESHOLD && !galleryRefreshing.value;
  resetGalleryPull();
  if (!shouldRefresh) return;
  galleryRefreshing.value = true;
  if (galleryRefreshTimer !== null) clearTimeout(galleryRefreshTimer);
  try {
    if (searchActive.value) {
      void runSearchNow();
    } else {
      void feedRef.value?.refresh?.();
      if (isFavoritesSection.value && isYandexAvailable.value && favoriteYandexPaths.value.length > 0) {
        void loadFavoriteYandexItems(favoriteYandexPaths.value);
      }
    }
  } finally {
    galleryRefreshTimer = setTimeout(() => {
      galleryRefreshTimer = null;
      galleryRefreshing.value = false;
    }, 650);
  }
}

onBeforeUnmount(() => {
  if (yandexStatusWaitTimer !== null) {
    clearTimeout(yandexStatusWaitTimer);
    yandexStatusWaitTimer = null;
  }
  if (startupDeferTimer !== null) {
    clearTimeout(startupDeferTimer);
    startupDeferTimer = null;
  }
  if (galleryRefreshTimer !== null) {
    clearTimeout(galleryRefreshTimer);
    galleryRefreshTimer = null;
  }
  stopDrag?.();
  detachAlbumHeroObservers();
  filtersStripResizeObserver?.disconnect();
  filtersStripResizeObserver = null;
  cancelCloseCtxAlbums();
  clearPointerInsideCtx();
  detachCtxListeners();
  window.removeEventListener('keydown', onWindowKeydown);
  window.removeEventListener('dragend', clearGalleryDropState);
  window.removeEventListener('blur', clearGalleryDropState);
  window.removeEventListener('drop', clearGalleryDropState);
  clearGalleryDropState();
  cancelSearchTimer();
  searchGen++;
  searchYandexAbort?.abort();
  searchYandexAbort = null;
  favLookupSeq++;
  favLookupAbort?.abort();
  favLookupAbort = null;
  yandexAbort?.abort();
  yandexAbort = null;
  yandexLoadMoreAbort?.abort();
  yandexLoadMoreAbort = null;
  yandexLoadSeq++;
  yandexRevalidating = false;
  prefs.setHeadroomHidden(false);
});
</script>

<style scoped>
.drive-photos {
  --dp-top-base: calc(50px + env(safe-area-inset-top, 0px));
  --dp-top-h: var(--dp-top-base);
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  height: 100%;
  min-width: 0;
  color: var(--ui-text);
}

.dp-top {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: var(--dp-top-h, 50px);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: calc(6px + env(safe-area-inset-top, 0px)) 12px 6px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, transparent);
  backdrop-filter: blur(var(--ui-glass-blur, 16px)) saturate(1.18);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 16px)) saturate(1.18);
  overflow: visible;
  z-index: 25;
  transition: transform 0.22s ease;
}
.dp-top-snow {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -4px;
  height: 22px;
  pointer-events: none;
}
.dp-top-garland {
  position: absolute;
  inset: 100% 0 auto;
  transform-origin: top;
  transform: scaleY(.74);
  pointer-events: none;
}
@media (max-width: 640px) {
  .dp-top-garland {
    transform: scaleY(.62);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .dp-top-snow {
    transition: opacity 360ms ease, scale 400ms ease;
    transform-origin: bottom;
  }
}
.dp-top.is-hidden {
  /* Solid until it is out: a bar that fades on its way leaves the curtain hanging below it. */
  transform: translateY(calc(-100% - 2px));
  opacity: 0;
  pointer-events: none;
  transition: transform 0.22s ease, opacity 0s linear 0.22s;
}
.dp-top .sb-expand-btn {
  display: inline-flex;
}

.dp-top-left,
.dp-top-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 0;
}

.dp-top-left {
  justify-content: flex-start;
}
.dp-top .dp-nav-btn:disabled {
  opacity: 0.4;
  cursor: default;
}
.dp-top .dp-nav-btn {
  width: 32px;
  height: 32px;
  border-color: transparent;
  border-radius: 999px;
  background: transparent;
}

.dp-top-right {
  justify-content: flex-end;
}

.dp-filters-strip-slot {
  position: absolute;
  top: var(--dp-top-h, 50px);
  left: 0;
  right: 0;
  z-index: 24;
  transition: transform 0.22s ease, opacity 0.2s ease;
}
.dp-filters-strip-slot.is-empty {
  pointer-events: none;
}
.dp-filters-strip-slot.is-hidden {
  transform: translateY(calc(-100% - var(--dp-top-h, 50px)));
  opacity: 0;
  pointer-events: none;
}

/* The Space's buttons in the gallery's bar: one height with its pills. */
.dp-top-right { --tb-h: 32px; }
@media (min-width: 768.02px) {
  .dp-top-right:has(> [data-gallery-space-actions]) { flex: 0 0 auto; }
  .dp-top-right:has(> [data-gallery-space-actions]) :is(.dp-icon-pill, .dp-zoom-wrap) { height: var(--tb-h); }
}
@media (min-width: 768.02px) and (max-width: 1199px) {
  .dp-top-right :deep(.sib-btn--primary) { width: var(--tb-h); padding: 0; }
  .dp-top-right :deep(.sib-btn--primary .sib-btn-label) { display: none; }
}
@media (max-width: 768px) {
  /* On the phone's one plate the buttons have no ground of their own. */
  .dp-top .dp-top-right :deep(.dp-icon-btn:not(#_)),
  .dp-top .dp-top-right > .dp-icon-btn:not(#_) {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-color: transparent;
    border-radius: 999px;
    background: transparent;
    box-shadow: none;
    color: var(--ui-text);
  }
  .dp-top-right :deep(.sib-add:not(#_)) { color: var(--ui-glass-accent-text); }
}
@media (prefers-reduced-motion: reduce) {
  .drive-photos .dp-top,
  .drive-photos .dp-float-sort,
  .drive-photos .dp-top.is-hidden {
    transition: none;
  }
}

.dp-top-center {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}

.dp-crumb-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  max-width: 150px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.dp-crumb-pill span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dp-icon-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}
.dp-icon-pill:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}
.dp-icon-pill.active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.dp-zoom-wrap {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-glass-border);
  color: var(--ui-text-muted);
  flex: none;
  min-width: 0;
}
.dp-zoom-step {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  line-height: 1;
  padding: 0 3px;
  cursor: pointer;
}
.dp-zoom-step:hover {
  color: var(--ui-text);
}
.dp-zoom-slider {
  width: clamp(64px, 7vw, 96px);
  min-width: 48px;
  accent-color: var(--ui-brand);
  cursor: pointer;
}

.dp-seg-center {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 9px;
  background: var(--ui-glass-btn-bg);
  border: 1px solid var(--ui-glass-border);
}
.dp-seg-btn {
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}
.dp-seg-btn:hover {
  color: var(--ui-text);
}
.dp-seg-btn.active {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
  box-shadow: var(--ui-glass-accent-shadow);
}
.dp-people-title {
  padding: 4px 12px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ui-text);
}

.dp-sel-badge {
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
}

.dp-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  cursor: pointer;
  flex: none;
  -webkit-tap-highlight-color: transparent;
  transition: background 120ms ease, color 120ms ease, transform 120ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}
.dp-icon-btn:active {
  transform: scale(0.93);
}
.dp-pull-indicator {
  position: fixed;
  top: auto;
  bottom: calc(68px + env(safe-area-inset-bottom, 0px));
  left: 50%;
  z-index: 410;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, rgba(13, 17, 14, 0.8));
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.22);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.22);
  color: var(--ui-text);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;
  will-change: transform, opacity;
  transition: bottom 180ms ease;
}
.dp-pull-indicator.has-multiselect-bar {
  bottom: calc(128px + env(safe-area-inset-bottom, 0px));
}
/* Lies over the feed's top padding, inside its scroller: it scrolls with the photos. */
.dp-album-hero {
  position: absolute;
  top: calc(var(--dp-top-h, 50px) + var(--dp-strip-h, 0px));
  left: 0;
  right: 0;
  padding: 0 8px;
  box-sizing: border-box;
}
/* A computer: clear of the scrubber on the right, level with the photos. */
@media (min-width: 768.02px) {
  .dp-album-hero,
  .dp-space-head { padding: 0 66px 0 0; }
}
.dp-space-head.is-search { padding-top: calc(var(--dp-top-h, 50px) + var(--dp-strip-h, 0px)); }
.dp-main.has-album-hero .dp-feed :deep(.pf-scroller) {
  padding-top: calc(var(--dp-top-h, 50px) + var(--dp-strip-h, 0px) + var(--dp-album-hero-h, 136px));
}
.dp-pull-indicator.is-ready {
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}
.dp-pull-spinner {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--ui-text) 28%, transparent);
  border-top-color: var(--ui-accent-strong, var(--ui-brand));
}
.dp-pull-indicator.is-refreshing .dp-pull-spinner {
  animation: dp-pull-spin 0.75s linear infinite;
}
@keyframes dp-pull-spin {
  to { transform: rotate(360deg); }
}
.dp-icon-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}
.dp-icon-btn.active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.dp-search-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ui-text-secondary);
  cursor: pointer;
  flex: none;
}
.dp-search-clear:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.dp-top button:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.dp-body {
  --dp-top-h: var(--dp-top-base);
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
}

.dp-main {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.dp-float-sort {
  position: absolute;
  top: calc(var(--dp-top-h, 50px) + var(--dp-strip-h, 0px) + var(--dp-hero-left, 0px) + 7px);
  right: 64px;
  z-index: 12;
  transition: transform 0.22s ease;
}
.dp-float-sort.is-headroom-hidden {
  transform: translateY(calc(var(--dp-hidden-top, 0px) - var(--dp-top-h, 50px) - var(--dp-strip-h, 0px)));
}

.dp-search-grid {
  padding-top: calc(var(--dp-top-h, 50px) + var(--dp-strip-h, 0px) + 6px);
}

.dp-feed {
  flex: 1;
  min-height: 0;
}

.dp-people-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-top: var(--dp-top-h, 50px);
}

.dp-people-fmb {
  position: fixed;
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  z-index: var(--z-floating-dock, 340);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint, transparent), var(--ui-surface-solid);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(20px) saturate(1.25);
  -webkit-backdrop-filter: blur(20px) saturate(1.25);
  max-width: calc(100vw - 24px);
}
.dp-people-fmb-count {
  padding: 0 8px;
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
  color: var(--ui-text);
}
.dp-people-fmb-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.dp-people-fmb-btn.is-accent {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}
.dp-people-fmb-close {
  width: 34px;
  height: 34px;
}
@media (max-width: 768px) {
  .dp-people-fmb {
    bottom: calc(74px + env(safe-area-inset-bottom, 0px));
  }
  .dp-people-fmb-btn {
    min-height: 44px;
  }
}

.dp-note {
  margin: 0;
  padding: calc(var(--dp-top-h, 50px) + 24px) 20px 24px;
  color: var(--ui-text-secondary);
}

.dp-retry {
  margin-left: 8px;
  padding: 4px 12px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  cursor: pointer;
}

.dp-mock {
  /* Over the feed, not above it: a line in the flow would push the feed off the top bar. */
  position: absolute;
  left: 12px;
  bottom: calc(84px + env(safe-area-inset-bottom, 0px));
  z-index: 13;
  margin: 0;
  padding: 5px 12px;
  border-radius: 999px;
  pointer-events: none;
  font-size: 12px;
  color: var(--ui-text-secondary);
  background: var(--ui-surface-subtle);
}

.dp-panel-shell {
  display: flex;
  flex: none;
  min-height: 0;
  max-width: 100%;
}

.dp-panel-slide-enter-active {
  transition:
    opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1),
    transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.dp-panel-slide-leave-active {
  transition:
    opacity 0.13s ease-in,
    transform 0.13s ease-in;
}
.dp-panel-slide-enter-from,
.dp-panel-slide-leave-to {
  opacity: 0;
  transform: translateX(14px);
}

.dp-panel-sash {
  width: 6px;
  flex: none;
  margin-left: -3px;
  margin-right: -3px;
  position: relative;
  z-index: 22;
  cursor: col-resize;
}
.dp-panel-sash::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 2px;
  width: 2px;
  background: transparent;
  transition: background 0.15s;
}
.dp-panel-sash:hover::after,
.dp-panel-sash.active::after {
  background: var(--ui-glass-accent-text);
}

.dp-panel {
  flex: none;
  max-width: 100%;
  min-height: 0;
  height: 100%;
  box-sizing: border-box;
  padding-top: var(--dp-top-h, 50px);
}

.dp-ctx-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1099;
  background: var(--ui-overlay, rgba(0, 0, 0, 0.36));
}
.dp-ctx-menu {
  position: fixed;
  z-index: 1100;
  min-width: 210px;
  max-width: 280px;
  padding: 6px;
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--ui-surface-solid);
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  display: flex;
  flex-direction: column;
  gap: 2px;
  outline: none;
  transform-origin: top left;
}
.dp-ctx-menu.is-sheet {
  left: 0;
  right: 0;
  bottom: 0;
  top: auto;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  max-height: min(78dvh, calc(100dvh - 48px));
  overflow-y: auto;
  box-sizing: border-box;
  padding: 8px 12px max(12px, env(safe-area-inset-bottom, 0px));
  border-radius: 18px 18px 0 0;
  border-bottom: 0;
  transform-origin: bottom center;
}
.dp-ctx-menu.is-sheet .dp-ctx-item {
  min-height: 44px;
  padding: 10px 12px;
  font-size: 14px;
}
.dp-ctx-sheet-handle {
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: var(--ui-glass-border, rgba(255, 255, 255, 0.28));
  margin: 2px auto 8px;
  flex: none;
}
.dp-ctx-sheet-subhead {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 6px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--ui-glass-border);
}
.dp-ctx-sheet-back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 10px 0 6px;
  border: 0;
  border-radius: 10px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
}
.dp-ctx-sheet-subtitle {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dp-ctx-sheet-scroll {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 46dvh;
  overflow-y: auto;
}
.dp-ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.dp-ctx-item:hover,
.dp-ctx-item.is-submenu-open {
  background: var(--ui-glass-btn-hover);
}
.dp-ctx-danger {
  color: var(--ui-danger);
}
.dp-ctx-sep {
  height: 1px;
  background: var(--ui-glass-border);
  margin: 3px 4px;
}
.dp-ctx-chevron {
  margin-left: auto;
  flex: none;
  opacity: 0.72;
}
.dp-ctx-flyout {
  position: fixed;
  z-index: 1110;
  min-width: 204px;
  max-width: min(272px, calc(100vw - 16px));
  max-height: min(320px, calc(100dvh - 16px));
  padding: 6px;
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--ui-surface-solid);
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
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
.dp-ctx-flyout[data-flyout-side="left"] {
  transform-origin: top right;
}
.dp-ctx-flyout::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: -10px;
  width: 10px;
}
.dp-ctx-flyout[data-flyout-side="left"]::before {
  left: auto;
  right: -10px;
}
.dp-ctx-flyout-scroll {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.dp-ctx-sub-item {
  font-size: 12.5px;
  padding: 6px 9px;
}
.dp-ctx-sub-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dp-ctx-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
  background: var(--color-brands, #44cf6e);
}
.dp-ctx-check {
  flex: none;
  color: var(--ui-glass-accent-text, var(--color-brands));
}
.dp-ctx-new-album {
  color: var(--ui-glass-accent-text, var(--color-brands));
  font-weight: 500;
}

.dp-trash-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: calc(var(--dp-top-h, 50px) + 14px) 18px 14px;
}

.dp-album-picker-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1150;
  background: rgba(0, 0, 0, 0.36);
  display: grid;
  place-items: center;
  padding: 16px;
}
.dp-album-picker {
  width: min(320px, 100%);
  padding: 12px;
  border-radius: 14px;
  background: var(--ui-glass-tint), var(--ui-surface-solid);
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dp-album-picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
}
.dp-album-picker-note {
  margin: 0;
  font-size: 12.5px;
  color: var(--ui-text-muted);
}
.dp-album-picker-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 240px;
  overflow-y: auto;
}

@media (max-width: 820px) {
  .dp-zoom-wrap {
    display: none;
  }
}

@media (max-width: 720px) {
  .dp-top {
    padding: env(safe-area-inset-top, 0px) 6px 0;
    gap: 4px;
  }
  .dp-top-left {
    flex: 0 0 auto;
    gap: 4px;
  }
  .dp-top-right {
    flex: 0 1 auto;
    min-width: 0;
    gap: 4px;
  }
  .dp-top-center {
    position: static;
    transform: none;
    margin: 0 auto;
    flex: 0 0 auto;
  }
  .dp-top.has-scope-crumb .dp-top-left {
    flex: 1 1 auto;
    min-width: 0;
  }
  .dp-top.has-scope-crumb .dp-top-center {
    display: none;
  }
  .dp-crumb-pill {
    max-width: 82px;
    height: 26px;
    padding: 0 6px;
    font-size: 11px;
  }
  .dp-icon-pill[data-testid='aspect-toggle'] {
    justify-content: center;
    flex: none;
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border-radius: 999px;
    color: var(--ui-text);
  }
  .dp-seg-center {
    border-radius: 999px;
    padding: 0;
    gap: 0;
  }
  .dp-seg-btn {
    height: 44px;
    min-height: 44px;
    min-width: 44px;
    padding: 0 6px;
    border-radius: 999px;
    font-size: 11.5px;
  }
  .dp-panel-shell {
    position: absolute;
    inset: 0;
    z-index: 20;
  }
  .dp-panel-sash {
    display: none;
  }
  .dp-panel {
    position: static;
    flex: 1 1 auto;
    width: auto !important;
  }
  .dp-album-picker-backdrop {
    padding-bottom: max(16px, env(safe-area-inset-bottom, 0px));
  }
}

@media (max-width: 720px), (pointer: coarse) {
  .dp-icon-btn {
    min-width: 44px;
    min-height: 44px;
    width: 44px;
    height: 44px;
  }
}

@media (max-width: 768px) {
  .dp-float-sort {
    right: 10px;
  }
  .dp-float-sort :deep(.pvb-pill .pvb-pill-prefix) {
    display: inline;
  }
  /* 28px to look at, 44px to press. */
  .dp-float-sort :deep(.pvb-pill) {
    position: relative;
  }
  .dp-float-sort :deep(.pvb-pill)::after {
    content: '';
    position: absolute;
    inset: -8px 0;
  }
  .dp-top {
    padding-inline: 8px;
    gap: 4px;
  }

  .dp-top-right {
    gap: 4px;
  }

  .dp-top .dp-icon-btn.sb-expand-btn {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 999px;
    color: var(--ui-text);
    flex: none;
  }

  .dp-top.is-mobile-album-top .dp-top-left {
    flex: 1 1 auto;
    min-width: 0;
  }

  .dp-top.is-mobile-album-top .dp-top-center {
    display: none;
  }

  .dp-top.is-mobile-album-top .dp-album-back-btn {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 999px;
    margin-right: auto;
    color: var(--ui-text);
    flex: none;
  }

  .dp-top.is-mobile-album-top .dp-icon-pill[data-testid='aspect-toggle'] {
    justify-content: center;
    flex: none;
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border-radius: 999px;
    color: var(--ui-text);
  }

  .dp-top.is-mobile-album-top :deep(.pvb-pill.is-icon-only),
  .dp-top.is-mobile-album-top :deep(.s2-mobile-trigger),
  .dp-top.is-mobile-album-top :deep([data-testid='s2-mobile-trigger']) {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 999px;
  }

  .dp-top.is-mobile-search-expanded .dp-crumb-pill {
    display: none;
  }
}

.dp-drop-target-banner {
  position: fixed;
  left: 50%;
  bottom: calc(24px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  z-index: var(--z-floating-dock, 340);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(520px, calc(100vw - 32px));
  padding: 9px 16px;
  border-radius: 999px;
  border: 1.5px solid var(--ui-glass-accent-border, color-mix(in srgb, var(--ui-brand, #44cf6e) 72%, transparent));
  background: color-mix(in srgb, var(--ui-glass-bg) 92%, var(--ui-surface-solid));
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(18px) saturate(1.25);
  -webkit-backdrop-filter: blur(18px) saturate(1.25);
  color: var(--ui-glass-accent-text);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
.dp-drop-banner-pop-enter-active,
.dp-drop-banner-pop-leave-active {
  transition: opacity 0.14s ease, transform 0.14s ease;
}
.dp-drop-banner-pop-enter-from,
.dp-drop-banner-pop-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

@media (prefers-reduced-motion: reduce) {
  .dp-icon-btn,
  .dp-icon-btn:active,
  .dp-panel-slide-enter-active,
  .dp-panel-slide-leave-active,
  .dp-drop-banner-pop-enter-active,
  .dp-drop-banner-pop-leave-active {
    transition: none;
    transform: none;
  }
}
</style>

<style>
.is-android-app .drive-photos {
  /* Where the curtain stops when the top bar is away: under the status bar. */
  --dp-hidden-top: env(safe-area-inset-top, 0px);
}
.is-android-app .dp-drop-target-banner {
  bottom: calc(80px + env(safe-area-inset-bottom, 0px));
}
@media (prefers-reduced-motion: no-preference) {
  html[data-winter-motion='leaving'] .drive-photos .dp-top-snow {
    opacity: 0;
    scale: 1 .2;
  }
}
</style>
