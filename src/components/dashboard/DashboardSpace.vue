<template>
  <!-- A shared album (Space): clean header (Title, clickable Members pill,
       Filter, icon-only [Feed | Table] toggle), NO ⋯ menu,
       NO top subfolder filter pills, NO Split/Guests/Upload-destination clutter. -->
  <div ref="spaceViewRoot" class="folder-manager-row space-view" data-space-view>
    <div v-if="!hideHeader" class="folder-manager-top">
      <div class="folder-manager-main">
        <span class="folder-manager-title">
          <span class="folder-manager-name" data-space-title>{{ space?.name ?? '' }}</span>
          <button
            v-if="space"
            type="button"
            class="folder-manager-count space-count-btn"
            data-space-count
            @click="openMembers"
          >
            <Users :size="13" aria-hidden="true" />
            <span>{{ countLabel }}</span>
          </button>
        </span>
      </div>
      <template v-if="space">
        <SpaceFilterDialog
          :open="filterMenuOpen"
          :types="filterTypes"
          :type-counts="typeCounts"
          :added-by="filterPeople"
          :people="adders"
          :owners="filterOwners"
          :owner-people="space?.owners ?? []"
          :exts="filterExts"
          @toggle="filterMenuOpen = !filterMenuOpen"
          @reset="resetFilters"
          @toggle-type="toggleType"
          @toggle-person="togglePerson"
          @toggle-owner="toggleOwner"
          @update:exts="setExts"
        />

        <DashboardViewToggle
          v-if="!hideViewToggle"
          class="folder-view-toggle"
          variant="album"
          :mode="albumView"
          @update:mode="setAlbumView"
        />
      </template>
    </div>

    <div v-if="hideHeader && space && filterMenuOpen" class="space-filter-modal-only">
      <SpaceFilterDialog
        :open="filterMenuOpen"
        :types="filterTypes"
        :type-counts="typeCounts"
        :added-by="filterPeople"
        :people="adders"
        :owners="filterOwners"
        :owner-people="space?.owners ?? []"
        :exts="filterExts"
        @toggle="filterMenuOpen = !filterMenuOpen"
        @reset="resetFilters"
        @toggle-type="toggleType"
        @toggle-person="togglePerson"
        @toggle-owner="toggleOwner"
        @update:exts="setExts"
      />
    </div>

    <div class="folder-manager-body" @contextmenu="onBodyContextMenu">
      <PeopleFilterStrip
        v-if="space && facesEnabled && spaceFacePeople.length > 0"
        :people="spaceFacePeople"
        :selected-ids="selectedFacePersonIds"
        :show-clear="true"
        :flush="true"
        @toggle="toggleFacePerson"
        @clear="clearFacePeople"
      />

      <nav
        v-if="space && (inQspaceFolder || inYandexFolder)"
        class="space-breadcrumbs"
        :aria-label="t('driveFolders')"
        data-space-breadcrumbs
      >
        <button
          type="button"
          class="space-crumb-btn space-crumb-root"
          data-space-crumb-root
          @click="navigateToAlbumRoot"
        >
          {{ space.name }}
        </button>
        <template v-for="(crumb, idx) in activeBreadcrumbs" :key="crumb.key">
          <ChevronRight :size="13" class="space-crumb-sep" aria-hidden="true" />
          <span
            v-if="idx === activeBreadcrumbs.length - 1"
            class="space-crumb-current"
            :data-space-crumb="crumb.id"
            aria-current="location"
          >{{ crumb.name }}</span>
          <button
            v-else
            type="button"
            class="space-crumb-btn"
            :data-space-crumb="crumb.id"
            @click="onCrumbClick(crumb)"
          >{{ crumb.name }}</button>
        </template>
      </nav>

      <FeedCurtain
        v-if="props.hierarchical && space && (!(showTree && isTableView) || treeGroups.length)"
        :row="!(showTree && isTableView)"
        :class="{ 'is-table': showTree && isTableView }"
        :root="(showTree ? treeRoot : feedRoot) ?? null"
        :groups="showTree ? treeGroups : curtainGroups"
        data-space-toolbar
      >
        <PrioritySortBar
          v-if="!(showTree && isTableView)"
          :keys="sortKeys"
          :sort="feedView.state.sort"
          :dirs="sortDirs"
          :default-label="t('sharedSortDefault')"
          :pill-prefix="t('photosSortPill')"
          force-visible
          @update:sort="feedView.setSort"
          @toggle-dir="feedView.toggleDir"
          @reset="feedView.resetSort"
        />
      </FeedCurtain>

      <div v-if="activeFilterChips.length" class="space-active-filters" role="group" :aria-label="t('filters')" data-space-active-filters>
        <button
          v-for="chip in activeFilterChips"
          :key="chip.key"
          type="button"
          class="space-filter-chip"
          :data-space-filter-chip="chip.key"
          @click="chip.remove()"
        >
          <span>{{ chip.label }}</span>
          <X :size="12" aria-hidden="true" />
        </button>
        <button type="button" class="space-filter-reset" data-space-filter-reset @click="resetFacets">{{ t('resetFilters') }}</button>
      </div>

      <p v-if="space && (autoLoading || capped)" class="space-loading-rest" role="status" data-space-loading-rest>
        {{ (autoLoading ? t('spaceFeedLoadingRest') : t('spaceFeedCapped')).replace('{n}', String(items.length)) }}
      </p>

      <div v-if="effectiveError" class="dash-empty" role="alert" data-space-error>
        {{ effectiveError }}
        <button type="button" class="dash-empty-reset" @click="reload">{{ t('retry') }}</button>
      </div>
      <div v-else-if="!space || (folderLoading && !visibleFolders.length && !shown.length)" class="dash-empty">{{ t('driveLoading') }}</div>
      <template v-else>
      <div v-if="showTree" ref="treeRoot" class="space-tree" data-space-tree>
        <div v-if="treeError" class="dash-empty" role="alert" data-space-tree-error>
          {{ treeError }}
          <button type="button" class="dash-empty-reset" @click="treeRevision += 1">{{ t('retry') }}</button>
        </div>
        <div v-else-if="treeLoading && !treeViewNodes.length" class="dash-empty">{{ t('driveLoading') }}</div>
        <FeedTreeView
          v-else-if="isTableView"
          :columns="treeColumns"
          :cell-of="treeCellOf"
          :nodes="treeViewNodes"
          :place-scope="`space:${spaceId}`"
          :selected-keys="effectiveSelectedKeys"
          :preview-of="previewOfNode"
          :expand-matches="narrowed"
          :empty-text="narrowed ? t('noFilterMatches') : t('noFolderItems')"
          @open="onNodeOpen"
          @update:selected-keys="onTableSelection"
          @node-contextmenu="onNodeContextMenu"
          @children-loaded="onNodesLoaded"
          @groups="treeGroups = $event"
        />
        <FeedTreeTiles
          v-else
          :nodes="treeViewNodes"
          :place-scope="`space:${spaceId}`"
          :selected-keys="effectiveSelectedKeys"
          :preview-of="previewOfNode"
          :expand-matches="narrowed"
          :compare="nodeCompare"
          :root-label="space.name"
          :tile-of="tileOfNode"
          :grouper="nodeGrouper"
          :empty-text="narrowed ? t('noFilterMatches') : t('noFolderItems')"
          @open="onNodeOpen"
          @update:selected-keys="onTableSelection"
          @node-contextmenu="onNodeContextMenu"
          @children-loaded="onNodesLoaded"
          @groups="treeGroups = $event"
        />
        <FeedScrubber v-if="treeGroups.length > 1" :groups="treeScrubberGroups" :kind="treeGroupKind" :root="treeRoot" />
      </div>
      <div v-else ref="feedRoot" class="space-feed-root">
        <div v-if="!visibleFolders.length && !shown.length && autoLoading" class="dash-empty">{{ t('driveLoading') }}</div>
        <div v-else-if="!visibleFolders.length && !shown.length && effectiveLoaded && (filtered || facetActive)" class="dash-empty" data-space-filtered-empty>
          {{ t('noFilterMatches') }}
          <button type="button" class="dash-empty-reset" @click="resetAllFilters">{{ t('resetFilters') }}</button>
        </div>
        <div v-else-if="!visibleFolders.length && !shown.length && effectiveLoaded" class="dash-grid">
          <button v-if="atAlbumRoot && canAdd && !space.sources.length" type="button" class="dashboard-add-tile" data-winter-snowdrift data-space-empty @click.stop="startAdd($event)">
            <span class="dashboard-add-tile-label"><Plus :size="18" aria-hidden="true" />{{ t('add') }}</span>
          </button>
          <p v-else class="dash-empty" data-space-empty>{{ t('noFolderItems') }}</p>
        </div>

        <ExplorerTableView
          v-else-if="isTableView"
          :rows="grouped ? [] : tableRows"
          :groups="grouped ? tableGroups : undefined"
          :selected-keys="effectiveSelectedKeys"
          :disable-album-sort="true"
          :external-sort-mode="props.sortMode"
          :external-sort-seq="props.externalSortSeq"
          :allow-empty-context-menu="true"
          drag-source="explorer"
          @update:selected-keys="onTableSelection"
          @update:sort="(col, dir) => emit('update:sort', col, dir)"
          @open="onTableRowOpen"
          @contextmenu="onTableRowContextMenu"
          @empty-contextmenu="openEmptyContextMenu"
          @drop-on-folder="onTableDropOnFolder"
        >
          <template #group-head="{ group }">
            <span class="space-group-title" :data-feed-group="group.key">{{ group.title }}</span>
            <span class="space-group-count">{{ group.count }}</span>
          </template>
        </ExplorerTableView>

        <template v-else>
          <div v-if="visibleFolders.length" class="dash-grid q-tile-grid" data-space-subfolders>
            <div
              v-for="folder in visibleFolders"
              :key="folder.key"
              role="button"
              tabindex="0"
              class="subfolder-card q-tile"
              data-winter-snowdrift
              :class="{ 'is-drop-target': dropTargetFolderKey === folder.key }"
              :data-space-folder="folder.id"
              :data-select-key="folder.key"
              :data-selected="effectiveSelectedKeys.includes(folder.key) || undefined"
              :draggable="(Boolean(folder.folderId) && !isCoarse) || undefined"
              @click="onFolderTileClick($event, folder)"
              @dblclick.stop="enterSpaceFolder(folder)"
              @keydown.enter.self.prevent="enterSpaceFolder(folder)"
              @contextmenu.prevent.stop="openFolderContextMenu($event, folder)"
              @dragstart="onSpaceFolderDragStart($event, folder)"
              @drag="onFeedDragMove"
              @dragend="onSpaceFolderDragEnd"
              @dragover="onSpaceFolderDragOver($event, folder)"
              @dragleave="onSpaceFolderDragLeave($event, folder)"
              @drop="onSpaceFolderDrop($event, folder)"
            >
              <TileBody kind="folder" :name="folder.name" :cover-urls="coversOfFolder(folder)">
                <template #meta><span class="space-tile-meta">{{ folderMeta(folder) }}</span></template>
              </TileBody>
              <button
                v-if="effectiveSelectedKeys.length <= 1"
                type="button"
                class="card-manage subfolder-card-menu"
                :title="t('groupActions')"
                :aria-label="t('groupActions')"
                :data-space-folder-menu="folder.id"
                @pointerdown.stop
                @click.stop="openFolderContextMenu($event, folder)"
              >⋯</button>
            </div>
          </div>

          <div v-if="shown.length" class="space-feed-groups" data-space-feed>
          <section v-for="group in renderGroups" :key="group.key" class="space-feed-group" :data-feed-group="grouped ? group.key : undefined">
          <h3 v-if="group.title" class="space-group-head feed-group-head">
            <span class="space-group-title">{{ group.title }}</span>
            <span class="space-group-count">{{ group.items.length }}</span>
          </h3>
          <div class="dash-grid q-tile-grid">
          <template v-for="item in group.items" :key="item.key">
            <!-- A QCanva document: its own picture and icon. -->
            <article
              v-if="isDocument(item)"
              class="canvas-card html-doc-card q-tile"
              data-winter-snowdrift
              role="button"
              tabindex="0"
              :draggable="!isCoarse"
              :data-space-item="item.key"
              v-bind="item.origin === 'qspace' ? fileAccent(item.kind, item.id) : {}"
              :data-select-key="selectKeyOf(item)"
              :data-selected="isSelected(item) || undefined"
              v-file-info="resourceInfoOf(item)"
              @click="onTileClick($event, item)"
              @dblclick.stop="onTileDblClick($event, item)"
              @keydown.enter="onTileEnter($event, item)"
              @contextmenu.prevent.stop="openItemContextMenu($event, item)"
              @dragstart="onFeedDragStart($event, item)"
              @drag="onFeedDragMove"
              @dragend="onFeedDragEnd"
            >
              <TileBody :kind="item.kind" :name="item.name || t('untitled')" :template-type="templateType(item)" :lazy="longWall">
                <template #page><ResourceThumb :kind="thumbKind(item)" :id="item.id!" :version="item.updatedAt" :title="item.name" :template-type="templateType(item)" /></template>
                <template #name><span class="q-tile-text card-title-text" :title="item.name">{{ item.name || t('untitled') }}</span></template>
                <template #meta><span class="space-tile-meta">{{ objectMeta(item) }}</span></template>
              </TileBody>
              <button
                v-if="effectiveSelectedKeys.length <= 1"
                type="button"
                class="card-manage"
                :title="t('groupActions')"
                :aria-label="t('groupActions')"
                :data-space-file-menu="item.key"
                @pointerdown.stop
                @click.stop="openItemContextMenuFromButton($event, item)"
              >⋯</button>
            </article>
            <!-- A file - QCanva's or Yandex Disk's - as files show everywhere. -->
            <article
              v-else
              class="canvas-card folder-file-card q-tile"
              data-winter-snowdrift
              :class="{ 'has-preview': formatPreviews || withPicture(item), 'is-markdown-doc': isMarkdown(item) }"
              role="button"
              tabindex="0"
              :draggable="!isCoarse"
              :data-space-item="item.key"
              :data-file-kind="isMarkdown(item) ? 'markdown' : undefined"
              v-bind="item.origin === 'qspace' ? fileAccent(item.kind, item.id) : {}"
              :data-select-key="selectKeyOf(item)"
              :data-selected="isSelected(item) || undefined"
              v-file-info="infoOf(item)"
              @click="onTileClick($event, item)"
              @dblclick.stop="onTileDblClick($event, item)"
              @keydown.enter="onTileEnter($event, item)"
              @contextmenu.prevent.stop="openItemContextMenu($event, item)"
              @dragstart="onFeedDragStart($event, item)"
              @drag="onFeedDragMove"
              @dragend="onFeedDragEnd"
            >
              <TileBody
                kind="file"
                :lazy="longWall"
                :name="displayFileName(item.name)"
                :preview="isVideo(item) || isPicture(item) ? previewOf(item) : null"
                :video="isVideo(item)"
                @preview-error="onPreviewError(item)"
              >
                <template #glyph>
                  <Video v-if="isVideo(item)" :size="34" />
                  <ImageIcon v-else-if="isPicture(item)" :size="34" />
                  <FileTypeIcon v-else :name="item.name" :size="26" />
                </template>
                <template #icon>
                  <Video v-if="isVideo(item)" :size="15" />
                  <ImageIcon v-else-if="isPicture(item)" :size="15" />
                  <FileTypeIcon v-else :name="item.name" />
                </template>
                <template #page>
                  <span v-if="previewOf(item)" class="resource-thumb resource-thumb-loaded" aria-hidden="true">
                    <TilePicture :key="previewOf(item)!" :src="previewOf(item)!" data-space-preview @error="onPreviewError(item)" />
                  </span>
                  <FormatPreview v-else :name="item.name" :kind="isMarkdown(item) ? 'text-document' : 'file'" :mime="item.mime" />
                </template>
                <template #name><span class="q-tile-text card-title-text folder-file-name" :title="item.name">{{ displayFileName(item.name) }}</span></template>
                <template #meta><span class="space-tile-meta">{{ objectMeta(item) }}</span></template>
              </TileBody>
              <button
                v-if="effectiveSelectedKeys.length <= 1"
                type="button"
                class="card-manage"
                :title="t('groupActions')"
                :aria-label="t('groupActions')"
                :data-space-file-menu="item.key"
                @pointerdown.stop
                @click.stop="openItemContextMenuFromButton($event, item)"
              >⋯</button>
            </article>
          </template>
          </div>
          </section>
          </div>
        </template>

        <button v-if="atAlbumRoot && nextOffset !== null && !autoLoading" type="button" class="folder-files-more" :disabled="loadingMore" data-space-more @click="loadMore">
          {{ loadingMore ? t('driveLoading') : t('driveShowMore') }}
        </button>
        <FeedScrubber v-if="grouped && scrubberGroups.length" :groups="scrubberGroups" :kind="feedView.state.sort[0] === 'date' ? 'date' : 'other'" :root="feedRoot" />
      </div>
      </template>
    </div>

    <Teleport to=".app-layout.dashboard-view" :disabled="!teleportReady">
      <Transition name="card-menu-pop">
        <div
          v-if="menu === 'add'"
          class="mobile-action-popover space-add-menu"
          :style="addMenuStyle"
          data-space-add-menu
          @click.stop
        >
          <button type="button" class="card-menu-item space-add-item" data-space-add-qspace @click="openQspaceDialog"><HardDrive :size="16" aria-hidden="true" />{{ t('spaceAddQspaceFolder') }}</button>
          <button v-if="yandexConnected" type="button" class="card-menu-item space-add-item" data-space-add-yandex @click="openYandexPicker"><Cloud :size="16" aria-hidden="true" />{{ t('spaceAddYandexFolder') }}</button>
        </div>
      </Transition>
    </Teleport>

    <ExplorerContextMenu
      :open="ctxMenu.open"
      :x="ctxMenu.x"
      :y="ctxMenu.y"
      :items="ctxDisplayItems"
      :empty-area="ctxMenu.emptyArea"
      :show-empty-create-folder="canAdd"
      :empty-create-folder-label="t('spaceAddFolder')"
      :show-empty-add="false"
      :can-share="!ctxOnlyByLink"
      :can-album="ctxCanAddToOtherAlbum && !ctxOnlyByLink"
      :albums="otherAlbums"
      :can-remove-from-album="ctxCanRemoveFromAlbum"
      :can-favorite="!ctxMenu.folder"
      :can-move="ctxCanMove"
      :can-delete="ctxCanDelete"
      :can-rename="false"
      :can-download="!ctxMenu.folder && !ctxOnlyByLink"
      :can-properties="ctxCanProperties"
      :is-favorite="ctxAllFavorite"
      @close="ctxMenu.open = false"
      @open="onCtxOpen"
      @open-new-tab="onCtxOpenNewTab"
      @share="onCtxShare"
      @add-to-album="onCtxAddToAlbum"
      @remove-from-album="onCtxRemoveFromAlbum"
      @toggle-favorite="onCtxToggleFavorite"
      @move="onCtxMove"
      @move-unified="onCtxMove"
      @download="onCtxDownload"
      @properties="onCtxProperties"
      @delete="onCtxDelete"
      @create-folder="startAdd()"
      @refresh="reload()"
    />

    <DriveFileProperties
      v-if="propertiesFile"
      :file-id="propertiesFile.id"
      :file-name="propertiesFile.name"
      :object-kind="propertiesFile.objectKind"
      :source-id="propertiesFile.sourceId"
      :drive-path="propertiesFile.drivePath"
      @close="propertiesFile = null"
    />

    <UnifiedSharePanel
      v-if="membersOpen && (shareDialogSpace ?? space)"
      :open="membersOpen"
      target-type="space"
      :target-id="(shareDialogSpace ?? space)!.id"
      :title="(shareDialogSpace ?? space)!.name"
      :auto-sync-badge="Boolean((shareDialogSpace ?? space)?.sources?.some((s) => s.kind === 'yandex' && s.yandexPath !== '/.qspace-direct'))"
      @changed="onUnifiedShareChanged"
      @saved-as-album="onSavedAsAlbum"
      @feedback="(kind, msg) => emit('feedback', kind, msg)"
      @close="closeMembersDialog"
    />
    <SpaceFolderDialog
      v-if="qspaceOpen"
      ref="qspaceDialog"
      :folders="folderOptions"
      :taken="takenFolders"
      :busy="busy"
      @confirm="addQspace"
      @close="qspaceOpen = false"
    />
    <YandexFolderPicker
      v-if="yandexOpen"
      ref="yandexPicker"
      :sources="[]"
      start="/"
      :busy="busy"
      :title="t('spaceFolderYandex')"
      :confirm-label="t('spaceAdd')"
      @confirm="addYandex"
      @close="yandexOpen = false"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { onAccessChanged } from '../../notifications/useNotifications';
import { ArrowDownAZ, CalendarDays, ChevronRight, Cloud, Folder, HardDrive, Image as ImageIcon, Plus, Shapes, UserPlus, UserRound, Users, Video, X } from '@lucide/vue';
import { textDocuments } from '../../api/client';
import { spacesApi, type SpaceDetails, type SpaceFeedItem, type SpaceFeedType, type SpaceSource } from '../../api/spaces';
import SpaceFilterDialog from './SpaceFilterDialog.vue';

import { downloadDriveFile, driveApi, getFileExtension, resolveDownloadUrl, withInlineParam } from '../../api/drive';
import { invalidateRenditionToken, photosApi, renditionUrl, type PersonSummary } from '../../api/photos';
import { isFacesEnabled } from '../../photos/facesFlag';
import PeopleFilterStrip from '../photos/PeopleFilterStrip.vue';
import { downloadYandexLink, yandexParentPath } from '../../api/yandexDisk';
import { confirmDialog, promptDialog } from '../../composables/appDialog';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useExplorerGroupDnd, type GroupDragEntry, type GroupDragPayload } from '../../composables/useExplorerGroupDnd';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { LAYOUT, matchesMedia } from '../../composables/layoutMedia';
import { savedItemPath } from '../../composables/feedItemActions';
import { useFolderCovers } from '../../composables/useFolderCovers';
import { learnSpaceSources } from '../../dashboard/space-sources';
import { allFolderItems, allSpaceItems, mapDriveItemToSpaceFeedItem, useFeedTree, type FeedTreeRaw } from '../../composables/useFeedTree';
import { useFileAccent, useRecordFileOpen } from '../../composables/useFileFrequency';
import { addInSteps, spaceAddPartialText, spaceAddReason, spaceCreatedEmptyText, type SpaceAddStep } from '../../composables/spaceAdd';
import { useI18n } from '../../composables/useI18n';
import {
  compareSpaceFeed,
  groupSpaceFeed, spaceFeedLabels,
  sortSpaceFeed,
  SPACE_FEED_DIRECT,
  SPACE_FEED_SORT_KEYS,
  SPACE_FEED_TYPES,
  spaceFeedOwnerId,
  spaceFeedTypeOf,
  useSpaceFeedView,
  type SpaceFeedContext,
} from '../../composables/useSpaceFeedView';
import { useSpaces } from '../../composables/useSpaces';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import { useTouchDragSelect } from '../../composables/useTouchDragSelect';
import { useYandexDisk } from '../../composables/useYandexDisk';
import { vFileInfo } from '../../directives/fileInfo';
import { safeFileName } from '../../dashboard/archive';
import { groupNodesAs, SPACE_PAGE, type FeedTreeNode, type NodeGrouper, type NodeGroupSummary } from '../../dashboard/feed-tree';
import { joinFacts, shortDate, objectsCount } from '../../dashboard/tile-meta';
import { fileInfo, formatFileDateTime } from '../../dashboard/file-info';
import { matchesSelectedTags } from '../../dashboard/resource-filters';
import { normalizeTagKey } from '../../dashboard/search-facets';
import { canTakeOutOfSpace, partitionDeletableSpaceItems, partitionMovableSpaceItems, removableSpaceItems } from '../../dashboard/space-selection';
import { selectRange, toggleSelection } from '../../dashboard/selection';
import { displayFileName, hasCardPicture, isMarkdownFile, isPictureFile, isVideoFile } from '../../dashboard/thumb-kinds';
import { downloadMarkdownBlob, fetchMarkdownTextFromUrl } from '../../documents/markdown-viewer';
import type { MarkdownViewerItem } from '../../composables/useMarkdownFileSource';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import FeedCurtain from './FeedCurtain.vue';
import FeedScrubber from './FeedScrubber.vue';
import FeedTreeTiles, { type NodeTile } from './FeedTreeTiles.vue';
import FeedTreeView from './FeedTreeView.vue';
import type { FeedFacetsBinding, SearchCustomFacetGroup } from './feedFacets';

// Register the sheet in the same tick as menu dismissal so mobile Back stays on this overlay.
import DriveFileProperties from '../DriveFileProperties.vue';
import type { AccessItem } from '../../sharing/accessContext';
import UnifiedSharePanel, { type UnifiedShareCloseSummary } from '../UnifiedSharePanel.vue';
import DashboardViewToggle from './DashboardViewToggle.vue';
import ExplorerContextMenu, { type ExplorerContextMenuItem } from './ExplorerContextMenu.vue';
import ExplorerTableView, { type ExplorerExternalSortMode, type ExplorerSortCol, type ExplorerSortDir, type ExplorerTableGroup, type ExplorerTableRow } from './ExplorerTableView.vue';
import FileTypeIcon from './FileTypeIcon.vue';
import FormatPreview from './FormatPreview.vue';
import ResourceThumb from './ResourceThumb.vue';
import TileBody from './TileBody.vue';
import TilePicture from './TilePicture.vue';
import SpaceFolderDialog from './SpaceFolderDialog.vue';
import YandexFolderPicker from './YandexFolderPicker.vue';
import type { MediaViewerItem } from './DashboardMediaViewer.vue';

export type SpaceMediaViewerItem = MediaViewerItem & {
  fileId?: string | null;
  noReferrer?: boolean;
  sizeBytes?: number | null;
  mimeType?: string | null;
  origin?: 'qspace' | 'yandex';
  hash?: string | null;
  mediaProcessed?: boolean;
  videoRendition?: boolean;
  yandexPath?: string | null;
  resolveStreamFallbackUrl?: () => Promise<string>;
  ownedByOther?: boolean;
};

type ViewMode = 'grid' | 'table' | 'list';

interface SpaceFolderEntry {
  key: string;
  id: string;
  name: string;
  count: number | null;
  updatedAt: string | null;
  kind: 'source-qspace' | 'source-yandex' | 'qspace-subfolder' | 'yandex-subfolder';
  source?: SpaceSource;
  folderId?: string | null;
  yandexSourceId?: string | null;
  yandexSubpath?: string | null;
  sourceLabel: string;
  /** Pictures from the items already loaded (Yandex Disk folders). */
  coverUrls?: string[];
}

interface SpaceTableFolderRaw {
  __spaceFolder: true;
  folder: SpaceFolderEntry;
}

interface SpaceBreadcrumbItem {
  key: string;
  id: string;
  name: string;
  kind: 'qspace' | 'yandex';
  folderId?: string;
  yandexSourceId?: string;
  yandexSubpath?: string;
}

const props = withDefaults(defineProps<{
  spaceId: string;
  viewMode?: ViewMode;
  query?: string;
  meId: string;
  /** The user's own QCanva folders, for "add a folder". */
  folderOptions: ReadonlyArray<{ id: string; name: string; depth: number; path: string }>;
  /** Keys ticked on the dashboard (`item.key` for feed items). */
  selectedKeys?: readonly string[];
  /** Optional subfolder/source ID chosen in the left Explorer tree. */
  sourceFilterId?: string | null;
  /** Render attached folders & recursive subfolders hierarchically inside the album. */
  hierarchical?: boolean;
  /** Active Q Space folder/subfolder ID drilled into inside the album. */
  activeFolderId?: string | null;
  /** Active Yandex source ID drilled into inside the album. */
  activeYandexSourceId?: string | null;
  /** Relative subpath inside the active Yandex source. */
  activeYandexSubpath?: string | null;
  /** Unified Explorer sort mode from DashboardSortMenu. */
  sortMode?: ExplorerExternalSortMode;
  /** Sync sequence counter for external sort changes. */
  externalSortSeq?: number;
  /** Hide internal view toggle when ExplorerHeadroomBar owns it. */
  hideViewToggle?: boolean;
  /** Hide internal header bar when ExplorerHeadroomBar owns it. */
  hideHeader?: boolean;
  /** Optional external type filters from ExplorerInlineSearch. */
  externalTypes?: readonly string[];
  /** The Space root as a grouped feed or a folder tree; without it, the stored preference. */
  layout?: 'feed' | 'tree';
  /** Tags of the user's resources, keyed `<kind>:<id>`. */
  resourceTags?: ReadonlyMap<string, readonly string[]>;
}>(), {
  layout: undefined,
  resourceTags: () => new Map<string, readonly string[]>(),
  hierarchical: false,
  activeFolderId: null,
  activeYandexSourceId: null,
  activeYandexSubpath: null,
  externalSortSeq: 0,
  hideHeader: false,
  externalTypes: () => [],
});

const emit = defineEmits<{
  'update:viewMode': [mode: ViewMode];
  'update:selectedKeys': [keys: string[]];
  'update:sort': [col: ExplorerSortCol, dir: ExplorerSortDir];
  'navigate-space-folder': [payload: { folderId?: string | null; yandexSourceId?: string | null; yandexSubpath?: string | null }];
  /** A QCanva document: the dashboard opens it as it opens any. */
  open: [kind: string, id: string];
  /** An object saved from a share opens at the address the hub gave. */
  'open-path': [path: string];
  /** Pictures full screen, from the one clicked. */
  'open-media': [items: SpaceMediaViewerItem[], start: number];
  /** A Markdown file of the space: opened as a document in the viewer. */
  'open-markdown': [item: MarkdownViewerItem];
  /** An owned Q Space drive Markdown file: routed through DashboardView.openDriveMarkdown. */
  'open-drive-markdown': [file: { id: string; name: string; updatedAt?: string | null; folderId?: string | null; ownerId?: string | null; hash?: string | null }];
  'toggle-select': [key: string];
  /** The feed items on screen, for the dashboard's selection actions. */
  items: [items: SpaceFeedItem[]];
  /** The loaded space details (including role), for permission checks. */
  space: [space: SpaceDetails | null];
  /** The user is no longer in the space (left it, or deleted it). */
  gone: [];
  move: [keys: string[]];
  delete: [keys: string[]];
  'share-wishlist': [templateId: string];
  'show-multiselect-bar': [payload: { x: number; y: number; keys: string[] }];
  'drop-on-folder': [folderId: string, payload: GroupDragPayload];
  feedback: [type: 'success' | 'error', message: string];
  /** The Space's own filter groups for the search bar. */
  facets: [binding: FeedFacetsBinding | null];
}>();

const { t, locale } = useI18n();
const fileAccent = useFileAccent();
const recordFileOpen = useRecordFileOpen();

const { spaces: allSpaces, load: loadSpaces } = useSpaces();
const { status: yandexStatus, load: loadYandexStatus } = useYandexDisk();
const { albumView, setAlbumView, isFavorite, toggleFavorite, spacesLayout } = useExplorerLayoutPrefs();
const feedView = useSpaceFeedView();
const feedTree = useFeedTree();
const { activeDrag, readGroupDragFromEvent, startGroupDrag, updateGroupDragPosition, endGroupDrag } = useExplorerGroupDnd();
const { isCoarse } = useTouchDevice();
const dropTargetFolderKey = ref<string | null>(null);

const isTableView = computed(() => (
  props.viewMode !== undefined
    ? (props.viewMode === 'table' || props.viewMode === 'list')
    : albumView.value === 'table'
));

const space = ref<SpaceDetails | null>(null);
watch(space, learnSpaceSources, { flush: 'sync' });
const items = ref<SpaceFeedItem[]>([]);
const nextOffset = ref<number | null>(null);
const loaded = ref(false);
const loadingMore = ref(false);
const error = ref('');
const busy = ref(false);
const menu = ref('');
const localSelectedKeys = ref<string[]>([]);
const selectionAnchorKey = ref('');

// In-album folder / subfolder drill-down state
const inQspaceFolder = computed(() => Boolean(props.hierarchical && props.activeFolderId));
const inYandexFolder = computed(() => Boolean(props.hierarchical && !props.activeFolderId && props.activeYandexSourceId));
const atAlbumRoot = computed(() => !inQspaceFolder.value && !inYandexFolder.value);

const folderLoading = ref(false);
const folderLoaded = ref(false);
const folderError = ref('');
const folderSubfolders = ref<SpaceFolderEntry[]>([]);
const folderItems = ref<SpaceFeedItem[]>([]);
const folderTrail = ref<Array<{ id: string; name: string }>>([]);
const yandexSubfolders = ref<SpaceFolderEntry[]>([]);
const yandexDirectItems = ref<SpaceFeedItem[]>([]);
const yandexTrail = ref<Array<{ subpath: string; name: string }>>([]);

const filterTypes = ref<SpaceFeedType[]>([]);
const filterPeople = ref<string[]>([]);
const filterOwners = ref<string[]>([]);
const filterExts = ref<string[]>([]);
const filterMenuOpen = ref(false);
const typeCounts = ref<Partial<Record<SpaceFeedType, number>>>({});

const activeFilterCount = computed(() =>
  filterTypes.value.length + filterExts.value.length + filterOwners.value.length + filterPeople.value.length,
);

const feedFilters = () => ({
  sourceIds: props.sourceFilterId ? [props.sourceFilterId] : [],
  types: filterTypes.value,
  exts: filterExts.value,
  owners: filterOwners.value,
  addedBy: filterPeople.value,
});
const filtered = computed(() =>
  Boolean(props.sourceFilterId || activeFilterCount.value > 0 || (props.externalTypes?.length ?? 0) > 0),
);

const adders = computed(() => {
  const seen = new Map<string, { id: string; name: string | null }>();
  for (const source of space.value?.sources ?? []) if (!seen.has(source.addedBy.id)) seen.set(source.addedBy.id, source.addedBy);
  return [...seen.values()];
});
const membersOpen = ref(false);
const qspaceOpen = ref(false);
const yandexOpen = ref(false);
const qspaceDialog = ref<InstanceType<typeof SpaceFolderDialog> | null>(null);
const yandexPicker = ref<InstanceType<typeof YandexFolderPicker> | null>(null);
const previews = reactive<Record<string, string>>({});
const broken = reactive(new Set<string>());

const canAdd = computed(() => space.value?.role === 'owner' || space.value?.role === 'editor');
const yandexConnected = computed(() => Boolean(yandexStatus.value?.enabled && yandexStatus.value.connected));
const takenFolders = computed(() => (space.value?.sources ?? []).filter((s) => s.kind === 'qspace').map((s) => s.folderId!));
const countLabel = computed(() => {
  const s = space.value;
  if (!s) return '';
  return t('explorerMembersCount').replace('{n}', String(s.members.length + 1));
});

const effectiveError = computed(() => (atAlbumRoot.value ? error.value : (folderError.value || error.value)));
const effectiveLoaded = computed(() => (atAlbumRoot.value ? loaded.value : folderLoaded.value));

const activeBreadcrumbs = computed<SpaceBreadcrumbItem[]>(() => {
  if (inQspaceFolder.value) {
    return folderTrail.value.map((c) => ({
      key: `q:${c.id}`,
      id: c.id,
      name: c.name,
      kind: 'qspace',
      folderId: c.id,
    }));
  }
  if (inYandexFolder.value && props.activeYandexSourceId) {
    return yandexTrail.value.map((c) => ({
      key: `y:${props.activeYandexSourceId}:${c.subpath}`,
      id: c.subpath || props.activeYandexSourceId!,
      name: c.name,
      kind: 'yandex',
      yandexSourceId: props.activeYandexSourceId!,
      yandexSubpath: c.subpath,
    }));
  }
  return [];
});

const currentFolderName = computed(() => {
  const crumbs = activeBreadcrumbs.value;
  return crumbs.length ? crumbs[crumbs.length - 1]!.name : '';
});

function sortSpaceItems(list: SpaceFeedItem[]): SpaceFeedItem[] {
  const mode = props.sortMode;
  if (!mode) return list;
  const loc = locale.value === 'ru' ? 'ru' : 'en';
  const copy = [...list];
  copy.sort((a, b) => {
    if (mode === 'title-asc') return (a.name || '').localeCompare(b.name || '', loc);
    if (mode === 'title-desc') return (b.name || '').localeCompare(a.name || '', loc);
    const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
    const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
    const safeA = Number.isFinite(ta) ? ta : 0;
    const safeB = Number.isFinite(tb) ? tb : 0;
    if (safeA !== safeB) return mode === 'updated-asc' ? safeA - safeB : safeB - safeA;
    return (a.name || '').localeCompare(b.name || '', loc);
  });
  return copy;
}

function sortSpaceFolders(list: SpaceFolderEntry[]): SpaceFolderEntry[] {
  const mode = props.sortMode;
  if (!mode) return list;
  const loc = locale.value === 'ru' ? 'ru' : 'en';
  const copy = [...list];
  copy.sort((a, b) => {
    if (mode === 'title-desc') return b.name.localeCompare(a.name, loc);
    if (mode === 'updated-asc' || mode === 'updated-desc') {
      const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
      const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
      const safeA = Number.isFinite(ta) ? ta : 0;
      const safeB = Number.isFinite(tb) ? tb : 0;
      if (safeA !== safeB) return mode === 'updated-asc' ? safeA - safeB : safeB - safeA;
    }
    return a.name.localeCompare(b.name, loc);
  });
  return copy;
}

function matchesExternalTypes(item: SpaceFeedItem): boolean {
  const ext = props.externalTypes ?? [];
  if (!ext.length) return true;
  return ext.some((tId) => {
    if (tId === 'folder') return false;
    if (tId === 'canvas') return item.kind === 'canvas';
    if (tId === 'html' || tId === 'html-document') return item.kind === 'html-document';
    if (tId === 'doc' || tId === 'document' || tId === 'text-document') return item.kind === 'text-document' || isMarkdown(item);
    if (tId === 'board' || tId === 'interactive-template') return item.kind === 'board' || item.kind === 'sheet' || item.kind === 'wishlist' || item.kind === 'interactive-template';
    if (tId === 'photo') return isPicture(item);
    if (tId === 'video') return isVideo(item);
    if (tId === 'media') return isPicture(item) || isVideo(item);
    if (tId === 'file') return item.kind === 'file';
    return true;
  });
}

function matchesClientFilters(item: SpaceFeedItem): boolean {
  if (!matchesExternalTypes(item)) return false;
  if (filterExts.value.length) {
    const ext = getFileExtension(item.name).toLocaleLowerCase();
    const wantedExts = filterExts.value.map((e) => e.replace(/^\./, '').toLocaleLowerCase());
    if (!wantedExts.includes(ext)) return false;
  }
  if (filterTypes.value.length) {
    const matchesAny = filterTypes.value.some((ft) => {
      if (ft === 'canva') return item.kind === 'canvas' || item.kind === 'board' || item.kind === 'sheet' || item.kind === 'wishlist';
      if (ft === 'document') return item.kind === 'text-document' || item.kind === 'html-document' || isMarkdown(item);
      if (ft === 'image') return isPicture(item);
      if (ft === 'video') return isVideo(item);
      if (ft === 'audio') return Boolean(item.mime?.startsWith('audio/'));
      if (ft === 'book') return ['pdf', 'epub', 'fb2', 'djvu'].includes(getFileExtension(item.name).toLocaleLowerCase());
      return true;
    });
    if (!matchesAny) return false;
  }
  return true;
}

const rootSourceFolders = computed<SpaceFolderEntry[]>(() => {
  if (!props.hierarchical || !atAlbumRoot.value) return [];
  return (space.value?.sources ?? []).map(sourceFolderEntry);
});

function sourceFolderEntry(src: SpaceSource): SpaceFolderEntry {
  return {
    key: `source:${src.id}`,
    id: src.folderId || src.id,
    name: src.title,
    count: src.itemCount,
    updatedAt: src.syncedAt ?? space.value?.updatedAt ?? null,
    kind: src.kind === 'yandex' ? 'source-yandex' : 'source-qspace',
    source: src,
    folderId: src.folderId,
    yandexSourceId: src.kind === 'yandex' ? src.id : null,
    yandexSubpath: src.kind === 'yandex' ? '' : null,
    sourceLabel: src.kind === 'yandex' ? t('yandexDisk') : t('qSpace'),
    coverUrls: src.kind === 'yandex' ? coversFrom(items.value.filter((item) => item.sourceId === src.id)) : undefined,
  };
}

const visibleFolders = computed<SpaceFolderEntry[]>(() => {
  const ext = props.externalTypes ?? [];
  if (ext.length > 0 && !ext.includes('folder')) return [];
  if (facetActive.value) return [];
  const base = inQspaceFolder.value
    ? folderSubfolders.value
    : inYandexFolder.value
      ? yandexSubfolders.value
      : rootSourceFolders.value;
  const needle = (props.query || '').trim().toLocaleLowerCase();
  const filteredList = needle
    ? base.filter((f) => f.name.toLocaleLowerCase().includes(needle))
    : base;
  return sortSpaceFolders(filteredList);
});

const rootSourceIds = computed(() => new Set((space.value?.sources ?? []).map((s) => s.id)));

// ----- filtering: the search bar's facets, on top of what the server and the query leave
const facesEnabled = isFacesEnabled();
const spaceFacePeople = ref<PersonSummary[]>([]);
const selectedFacePersonIds = ref<string[]>([]);

let faceLoadSeq = 0;
async function loadSpaceFacePeople(spaceId: string): Promise<void> {
  if (!facesEnabled || !spaceId) {
    spaceFacePeople.value = [];
    return;
  }
  const seq = ++faceLoadSeq;
  try {
    const res = await photosApi.listPeople({ spaceId, scope: 'all', includeFileIds: true });
    if (seq !== faceLoadSeq) return;
    spaceFacePeople.value = (res.people ?? []).filter((p) => !p.hidden && p.count > 0);
    const liveIds = new Set(spaceFacePeople.value.map((p) => p.id));
    selectedFacePersonIds.value = selectedFacePersonIds.value.filter((id) => liveIds.has(id));
  } catch {
    if (seq === faceLoadSeq) spaceFacePeople.value = [];
  }
}

watch(
  () => props.spaceId,
  (id) => {
    selectedFacePersonIds.value = [];
    void loadSpaceFacePeople(id);
  },
  { immediate: true },
);

const matchedFaceFileIds = computed<Set<string>>(() => {
  if (selectedFacePersonIds.value.length === 0) return new Set();
  const byId = new Map(spaceFacePeople.value.map((p) => [p.id, new Set(p.matchedFileIds ?? [])]));
  let acc: Set<string> | null = null;
  for (const pid of selectedFacePersonIds.value) {
    const cur = byId.get(pid) ?? new Set<string>();
    if (acc === null) {
      acc = new Set(cur);
    } else {
      for (const fid of [...acc]) {
        if (!cur.has(fid)) acc.delete(fid);
      }
    }
  }
  return acc ?? new Set();
});

function toggleFacePerson(personId: string): void {
  if (selectedFacePersonIds.value.includes(personId)) {
    selectedFacePersonIds.value = selectedFacePersonIds.value.filter((id) => id !== personId);
  } else {
    selectedFacePersonIds.value = [...selectedFacePersonIds.value, personId];
  }
}

function clearFacePeople(): void {
  selectedFacePersonIds.value = [];
}

type FacetKey = 'types' | 'tags' | 'source' | 'addedBy' | 'owner';
const FACET_KEYS: readonly FacetKey[] = ['types', 'tags', 'source', 'addedBy', 'owner'];
const facetSel = reactive<Record<FacetKey, string[]>>({ types: [], tags: [], source: [], addedBy: [], owner: [] });
const facetActive = computed(() => FACET_KEYS.some((key) => facetSel[key].length > 0) || selectedFacePersonIds.value.length > 0);
const narrowed = computed(() => facetActive.value || Boolean((props.query || '').trim()) || (props.externalTypes?.length ?? 0) > 0);

const TEMPLATE_KINDS = new Set(['board', 'sheet', 'wishlist']);
function tagsOf(item: SpaceFeedItem): Array<{ name: string }> {
  if (!item.id) return [];
  const own = props.resourceTags.get(`${item.kind}:${item.id}`) ?? [];
  const stored = TEMPLATE_KINDS.has(item.kind) ? props.resourceTags.get(`interactive-template:${item.id}`) ?? [] : [];
  return [...own, ...stored].map((name) => ({ name }));
}

function facetValues(item: SpaceFeedItem, key: FacetKey): string[] {
  if (key === 'types') return [spaceFeedTypeOf(item)];
  if (key === 'tags') return [...new Set(tagsOf(item).map((tag) => normalizeTagKey(tag.name)).filter(Boolean))];
  if (key === 'source') return [item.sourceId && rootSourceIds.value.has(item.sourceId) ? item.sourceId : SPACE_FEED_DIRECT];
  if (key === 'addedBy') return [item.addedBy.id];
  return [spaceFeedOwnerId(item)];
}

/** Tags narrow together (all of them), the other groups widen inside themselves. */
function passesFacets(item: SpaceFeedItem, skip?: FacetKey): boolean {
  return FACET_KEYS.every((key) => {
    const wanted = facetSel[key];
    if (key === skip || !wanted.length) return true;
    if (key === 'tags') return matchesSelectedTags(tagsOf(item), wanted, 'and');
    return facetValues(item, key).some((value) => wanted.includes(value));
  });
}

const pool = computed(() => (inQspaceFolder.value ? folderItems.value : inYandexFolder.value ? yandexDirectItems.value : items.value));
const searched = computed(() => {
  const needle = (props.query || '').trim().toLocaleLowerCase();
  const list = pool.value.filter(atAlbumRoot.value ? matchesExternalTypes : matchesClientFilters);
  return needle ? list.filter((item) => item.name.toLocaleLowerCase().includes(needle)) : list;
});
const matching = computed(() => {
  let list = facetActive.value ? searched.value.filter((item) => passesFacets(item)) : searched.value;
  if (selectedFacePersonIds.value.length > 0) {
    const allowed = matchedFaceFileIds.value;
    list = list.filter((item) => item.kind === 'file' && item.id !== null && allowed.has(item.id));
  }
  return list;
});

// ----- sorting and grouping
const activeLayout = computed(() => props.layout ?? spacesLayout.value);
/** A Space with nothing in it keeps the feed's «Добавить» tile instead of an empty tree. */
const emptySpace = computed(() => loaded.value && !space.value?.sources.length && !items.value.length);
const showTree = computed(() => Boolean(props.hierarchical && atAlbumRoot.value && activeLayout.value === 'tree' && !emptySpace.value));
const grouped = computed(() => Boolean(props.hierarchical && atAlbumRoot.value && !showTree.value && feedView.state.sort.length));

const personNames = computed(() => {
  const names = new Map<string, string>();
  const add = (person?: { id: string; name: string | null } | null) => {
    if (person?.name) names.set(person.id, person.name);
  };
  const details = space.value;
  add(details?.owner);
  for (const person of details?.members ?? []) add(person);
  for (const person of details?.owners ?? []) add(person);
  for (const source of details?.sources ?? []) add(source.addedBy);
  for (const item of pool.value) {
    add(item.addedBy);
    add(item.owner);
  }
  return names;
});

const typeLabels = computed(() => spaceFeedLabels(t).types);

const feedContext = computed<SpaceFeedContext>(() => ({
  locale: locale.value === 'ru' ? 'ru' : 'en',
  sourceName: (id) => sourceById.value.get(id)?.title ?? null,
  personName: (id) => personNames.value.get(id) ?? null,
  labels: spaceFeedLabels(t),
}));

const feedGroups = computed(() => (grouped.value ? groupSpaceFeed(matching.value, feedView.state, feedContext.value) : []));
const shown = computed(() => {
  if (grouped.value) return feedGroups.value.flatMap((group) => group.items);
  if (props.hierarchical) return sortSpaceFeed(matching.value, feedView.state, feedContext.value);
  return sortSpaceItems(matching.value);
});
/** Past the first page tiles draw their pictures as they near the screen. */
const longWall = computed(() => shown.value.length > 60);
const renderGroups = computed(() => (grouped.value ? feedGroups.value : [{ key: 'all', title: '', items: shown.value }]));
const scrubberGroups = computed(() => feedGroups.value.map((group) => ({ key: group.key, label: group.title, count: group.items.length })));
const curtainGroups = computed(() => feedGroups.value.map((group) => ({ key: group.key, title: group.title, count: group.items.length })));

const sortKeys = computed(() => {
  const defs = {
    date: { label: t('spaceFeedSortDate'), icon: CalendarDays, ascHint: t('sharedHintDateAsc'), descHint: t('sharedHintDateDesc') },
    type: { label: t('spaceFeedSortType'), icon: Shapes },
    source: { label: t('spaceFeedSortSource'), icon: Folder },
    author: { label: t('spaceFeedSortAuthor'), icon: UserPlus },
    owner: { label: t('spaceFeedSortOwner'), icon: UserRound },
    name: { label: t('spaceFeedSortName'), icon: ArrowDownAZ },
    size: { label: t('spaceFeedSortSize'), icon: HardDrive, ascHint: t('spaceFeedHintSizeAsc'), descHint: t('spaceFeedHintSizeDesc') },
  };
  return SPACE_FEED_SORT_KEYS.map((key) => ({ key, ascHint: t('sharedHintAZ'), descHint: t('sharedHintZA'), ...defs[key] }));
});
const sortDirs = computed(() => Object.fromEntries(SPACE_FEED_SORT_KEYS.map((key) => [key, feedView.dirOf(key)])));

// ----- facets published to the search bar
function facetLabel(key: FacetKey, value: string, tagNames: ReadonlyMap<string, string>): string {
  if (key === 'types') return typeLabels.value[value as SpaceFeedType] ?? value;
  if (key === 'tags') return tagNames.get(value) ?? value;
  if (key === 'source') return value === SPACE_FEED_DIRECT ? t('spaceFeedDirect') : sourceById.value.get(value)?.title ?? value;
  return personNames.value.get(value) ?? t('spaceFeedUnknownPerson');
}

const tagNames = computed(() => {
  const names = new Map<string, string>();
  for (const item of pool.value) {
    for (const tag of tagsOf(item)) {
      const key = normalizeTagKey(tag.name);
      if (key && !names.has(key)) names.set(key, tag.name);
    }
  }
  return names;
});

const facetGroups = computed<SearchCustomFacetGroup[]>(() => {
  const labels: Record<FacetKey, string> = {
    types: t('spaceFeedFacetTypes'),
    tags: t('spaceFeedFacetTags'),
    source: t('spaceFeedFacetSource'),
    addedBy: t('spaceFeedFacetAddedBy'),
    owner: t('spaceFeedFacetOwner'),
  };
  const groups: SearchCustomFacetGroup[] = [];
  for (const key of FACET_KEYS) {
    const counts = new Map<string, number>();
    // Tags narrow together, so their counts keep the chosen tags; the rest leave their own group out.
    const base = searched.value.filter((item) => passesFacets(item, key === 'tags' ? undefined : key));
    for (const item of base) for (const value of facetValues(item, key)) counts.set(value, (counts.get(value) ?? 0) + 1);
    // While pages are still missing, the server's own type counts are the truer ones.
    if (key === 'types' && atAlbumRoot.value && nextOffset.value !== null && !narrowed.value) {
      for (const [type, count] of Object.entries(typeCounts.value)) if (count) counts.set(type, count);
    }
    const values = new Set([...counts.keys(), ...facetSel[key]]);
    const order = key === 'types' ? (SPACE_FEED_TYPES as readonly string[]) : null;
    const options = [...values]
      .map((value) => ({ key: value, label: facetLabel(key, value, tagNames.value), count: counts.get(value) ?? 0, active: facetSel[key].includes(value) }))
      .sort((a, b) => (order ? order.indexOf(a.key) - order.indexOf(b.key) : a.label.localeCompare(b.label)));
    // One tag still narrows when not everything carries it; one value of anything else does not.
    const narrows = facetSel[key].length > 0
      || options.length > 1
      || (key === 'tags' && options.length === 1 && options[0]!.count < base.length);
    if (narrows) groups.push({ key, label: labels[key], options });
  }
  return groups;
});

function toggleFacet(groupKey: string, optionKey: string): void {
  const key = groupKey as FacetKey;
  if (!FACET_KEYS.includes(key)) return;
  facetSel[key] = toggleIn(facetSel[key], optionKey);
}
function resetFacets(): void {
  for (const key of FACET_KEYS) facetSel[key] = [];
  selectedFacePersonIds.value = [];
}
function resetAllFilters(): void {
  resetFacets();
  resetFilters();
}

const peopleStripVisible = computed(() => Boolean(space.value && facesEnabled && spaceFacePeople.value.length > 0));

const activeFilterChips = computed(() => [
  ...FACET_KEYS.flatMap((key) => facetSel[key].map((value) => ({
    key: `${key}:${value}`,
    label: facetLabel(key, value, tagNames.value),
    remove: () => toggleFacet(key, value),
  }))),
  ...(peopleStripVisible.value
    ? []
    : selectedFacePersonIds.value.map((pid) => {
        const p = spaceFacePeople.value.find((x) => x.id === pid);
        return {
          key: `face:${pid}`,
          label: p?.name.trim() || t('galleryPeopleUnnamed'),
          remove: () => toggleFacePerson(pid),
        };
      })),
]);

// ----- the tree
const treeNodes = shallowRef<FeedTreeNode<FeedTreeRaw>[]>([]);
const treeItems = shallowRef(new Map<string, SpaceFeedItem>());
const treeFolders = shallowRef(new Map<string, SpaceFolderEntry>());
const treeLoading = ref(false);
const treeError = ref('');
const treeRevision = ref(0);
let treeSeq = 0;

function folderEntryOfNode(node: FeedTreeNode): SpaceFolderEntry | null {
  const raw = node.raw as FeedTreeRaw | undefined;
  if (!raw || raw.item) return null;
  if (raw.yandexSourceId) {
    const source = sourceById.value.get(raw.yandexSourceId);
    const subpath = (raw.yandexSubpath ?? '').replace(/^\/+|\/+$/g, '');
    if (!subpath && source) return sourceFolderEntry(source);
    return {
      key: `y-dir:${raw.yandexSourceId}:${subpath}`,
      id: `${raw.yandexSourceId}:${subpath}`,
      name: node.name,
      count: node.count ?? null,
      updatedAt: node.updatedAt ?? null,
      kind: 'yandex-subfolder',
      source,
      yandexSourceId: raw.yandexSourceId,
      yandexSubpath: subpath,
      sourceLabel: source?.title || t('yandexDisk'),
    };
  }
  if (!raw.folderId) return null;
  const source = space.value?.sources.find((s) => s.kind === 'qspace' && s.folderId === raw.folderId);
  if (source) return sourceFolderEntry(source);
  return {
    key: `folder:${raw.folderId}`,
    id: raw.folderId,
    name: node.name,
    count: node.count ?? null,
    updatedAt: node.updatedAt ?? null,
    kind: 'qspace-subfolder',
    folderId: raw.folderId,
    sourceLabel: t('qSpace'),
  };
}

/** Keeps what a branch brought, so the dashboard's selection actions and pictures know it. */
function onNodesLoaded(nodes: readonly FeedTreeNode[]): void {
  const found: SpaceFeedItem[] = [];
  const folders: SpaceFolderEntry[] = [];
  for (const node of nodes) {
    const item = (node.raw as FeedTreeRaw | undefined)?.item;
    if (item) {
      if (!treeItems.value.has(item.key)) found.push(item);
      continue;
    }
    const folder = folderEntryOfNode(node);
    if (folder && !treeFolders.value.has(folder.key)) folders.push(folder);
  }
  if (folders.length) treeFolders.value = new Map([...treeFolders.value, ...folders.map((f) => [f.key, f] as const)]);
  if (!found.length) return;
  treeItems.value = new Map([...treeItems.value, ...found.map((item) => [item.key, item] as const)]);
  void loadPreviews(found);
}

/** Selection identity is the dashboard's own (`item.key` / folder key), all the way down. */
function adoptNodes(nodes: FeedTreeNode<FeedTreeRaw>[]): FeedTreeNode<FeedTreeRaw>[] {
  onNodesLoaded(nodes);
  return nodes.map((node) => ({
    ...node,
    selectKey: node.raw?.item?.key ?? folderEntryOfNode(node)?.key ?? node.selectKey,
    // An attached folder never synced is dated as its tile in the feed is.
    updatedAt: node.updatedAt ?? folderEntryOfNode(node)?.updatedAt ?? null,
    children: node.children ? adoptNodes(node.children) : undefined,
    loadChildren: node.loadChildren ? () => node.loadChildren!().then(adoptNodes) : undefined,
  }));
}

const leafOfItem = (item: SpaceFeedItem): FeedTreeNode<FeedTreeRaw> => ({
  key: `match:${item.key}`,
  selectKey: item.key,
  kind: item.kind,
  name: item.name || t('untitled'),
  templateType: templateType(item),
  mime: item.mime,
  isBranch: false,
  updatedAt: item.updatedAt,
  sizeBytes: item.size,
  raw: { item, spaceId: props.spaceId },
});

/** Filtered, the tree is one level deep: the matches under their attached folder, the loose ones beside. */
const matchNodes = computed<FeedTreeNode<FeedTreeRaw>[]>(() => {
  const branches: FeedTreeNode<FeedTreeRaw>[] = [];
  for (const source of space.value?.sources ?? []) {
    const children = shown.value.filter((item) => item.sourceId === source.id).map(leafOfItem);
    if (!children.length) continue;
    branches.push({
      key: `match:source:${source.id}`,
      selectKey: `source:${source.id}`,
      kind: 'folder',
      name: source.title,
      isBranch: true,
      count: children.length,
      children,
      raw: source.kind === 'yandex' ? { yandexSourceId: source.id, yandexSubpath: '' } : { folderId: source.folderId ?? undefined, sourceId: source.id },
    });
  }
  return [...branches, ...shown.value.filter((item) => !item.sourceId || !rootSourceIds.value.has(item.sourceId)).map(leafOfItem)];
});
const treeViewNodes = computed(() => (narrowed.value ? matchNodes.value : treeNodes.value));

const treeSignature = computed(() => {
  if (!showTree.value || !space.value) return '';
  const sources = space.value.sources.map((s) => `${s.id}:${s.syncedAt ?? ''}:${s.itemCount}`).join(',');
  return `${props.spaceId}|${sources}|${treeRevision.value}`;
});

async function loadTree(): Promise<void> {
  const seq = ++treeSeq;
  treeLoading.value = true;
  treeError.value = '';
  try {
    const nodes = await feedTree.spaceChildren(props.spaceId);
    if (seq !== treeSeq) return;
    treeItems.value = new Map();
    treeFolders.value = new Map();
    treeNodes.value = adoptNodes(nodes);
  } catch (err) {
    if (seq !== treeSeq) return;
    treeError.value = errorText(err, t('spaceLoadFailed'));
  } finally {
    if (seq === treeSeq) treeLoading.value = false;
  }
}

/** What the dashboard's selection actions, the menus and the viewer can reach right now. */
const actionItems = computed(() => {
  if (!showTree.value || !treeItems.value.size) return shown.value;
  const seen = new Set(shown.value.map((item) => item.key));
  return [...shown.value, ...[...treeItems.value.values()].filter((item) => !seen.has(item.key))];
});
const actionFolders = computed(() => {
  if (!showTree.value) return visibleFolders.value;
  return [...new Map([...rootSourceFolders.value.map((f) => [f.key, f] as const), ...treeFolders.value]).values()];
});

const treeColumns = computed(() => [
  { key: 'addedBy', label: t('spaceAddedBy') },
  { key: 'source', label: t('explorerColSource') },
]);
function treeCellOf(node: FeedTreeNode, key: string): string {
  const raw = node.raw as FeedTreeRaw | undefined;
  const folder = raw?.item ? null : folderEntryOfNode(node);
  if (key === 'addedBy') return (raw?.item ? raw.item.addedBy.name || personNames.value.get(raw.item.addedBy.id) : (folder?.source ?? sourceOfNode(node))?.addedBy.name) ?? '';
  return t(raw?.item?.origin === 'yandex' || raw?.yandexSourceId ? 'yandexDisk' : 'qSpace');
}

const previewOfNode = (node: FeedTreeNode): string | null => {
  const item = (node.raw as FeedTreeRaw | undefined)?.item;
  return item ? previewOf(item) : null;
};
function onNodeOpen(node: FeedTreeNode): void {
  const item = (node.raw as FeedTreeRaw | undefined)?.item;
  if (item) {
    void open(item);
    return;
  }
  const folder = folderEntryOfNode(node);
  if (folder) enterSpaceFolder(folder);
}
function onNodeContextMenu(node: FeedTreeNode, event: MouseEvent): void {
  event.preventDefault();
  const item = (node.raw as FeedTreeRaw | undefined)?.item;
  if (item) {
    openItemContextMenu(event, item);
    return;
  }
  const folder = folderEntryOfNode(node);
  if (folder) openFolderContextMenu(event, folder);
}

// ----- further pages, fetched unasked while grouping or a filter needs the whole Space
const PAGE_SIZE = 200;
const PAGE_CAP = 2000;
/** The hub's own first page: automatic loading stops at the cap plus it, 2060 objects. */
const FIRST_PAGE = 60;
const pageFailed = ref(false);
const reloading = ref(false);
const needsAllPages = computed(() => atAlbumRoot.value && (
  narrowed.value || Boolean(props.hierarchical && !showTree.value)
));
const autoLoading = computed(() => needsAllPages.value && nextOffset.value !== null && items.value.length < PAGE_CAP && !pageFailed.value);
const capped = computed(() => needsAllPages.value && nextOffset.value !== null && items.value.length >= PAGE_CAP);

const effectiveSelectedKeys = computed(() => props.selectedKeys ?? localSelectedKeys.value);
const selectKeyOf = (item: SpaceFeedItem) => item.key;
const isSelected = (item: SpaceFeedItem) => effectiveSelectedKeys.value.includes(item.key);
const feedRoot = ref<HTMLElement | null>(null);
watch(space, (details) => emit('space', details), { immediate: true });

function onTableSelection(keys: string[]): void {
  localSelectedKeys.value = keys;
  emit('update:selectedKeys', keys);
}

const sourceById = computed(() => {
  const map = new Map<string, SpaceSource>();
  for (const source of space.value?.sources ?? []) {
    map.set(source.id, source);
  }
  return map;
});

function itemTypeLabel(item: SpaceFeedItem): string {
  if (item.kind === 'canvas') return t('driveCanvas');
  if (item.kind === 'text-document') return t('driveDocument');
  if (item.kind === 'html-document') return 'HTML';
  if (item.kind === 'board') return t('driveBoard');
  if (item.kind === 'sheet') return t('driveSheet');
  if (item.kind === 'wishlist') return t('driveWishlist');
  if (isMarkdown(item)) return t('driveDocument');
  return getFileExtension(item.name);
}

const tableRows = computed<ExplorerTableRow<SpaceFeedItem | SpaceTableFolderRaw>[]>(() => [
  ...tableFolderRows.value,
  ...shown.value.map(tableItemRow),
]);
const tableGroups = computed<ExplorerTableGroup[]>(() => {
  const folders = tableFolderRows.value;
  return [
    ...(folders.length ? [{ key: 'folders', title: t('driveFolders'), count: folders.length, rows: folders }] : []),
    ...feedGroups.value.map((group) => ({ key: group.key, title: group.title, count: group.items.length, rows: group.items.map(tableItemRow) })),
  ];
});

const albumRefs = computed(() => (space.value ? [{ id: space.value.id, name: space.value.name }] : []));
const tableFolderRows = computed<ExplorerTableRow<SpaceTableFolderRaw>[]>(() => {
  return visibleFolders.value.map((folder) => ({
    key: folder.key,
    id: folder.id,
    kind: 'folder',
    name: folder.name,
    updatedAt: folder.updatedAt,
    typeLabel: t('driveFolder'),
    sizeBytes: null,
    sourceLabel: folder.sourceLabel,
    albumNames: albumRefs.value,
    folderId: folder.folderId ?? null,
    path: folder.yandexSubpath ?? null,
    isFolder: true,
    raw: { __spaceFolder: true, folder },
  }));
});

function tableItemRow(item: SpaceFeedItem): ExplorerTableRow<SpaceFeedItem> {
  const src = item.sourceId ? sourceById.value.get(item.sourceId) : undefined;
  const sourceLabel = src?.title || (item.origin === 'yandex' ? t('yandexDisk') : t('qSpace'));
  return {
    key: item.key,
    id: item.id || item.key,
    kind: item.kind,
    name: item.name || t('untitled'),
    updatedAt: item.updatedAt,
    typeLabel: itemTypeLabel(item),
    sizeBytes: item.size,
    sourceLabel,
    albumNames: albumRefs.value,
    folderId: src?.folderId ?? null,
    path: item.path,
    isFolder: false,
    raw: item,
  };
}

function isTableFolderRaw(raw: unknown): raw is SpaceTableFolderRaw {
  return Boolean(raw && typeof raw === 'object' && '__spaceFolder' in raw && (raw as SpaceTableFolderRaw).__spaceFolder);
}

function onTableRowOpen(row: ExplorerTableRow): void {
  if (isTableFolderRaw(row.raw)) {
    enterSpaceFolder(row.raw.folder);
    return;
  }
  void open(row.raw as SpaceFeedItem);
}

function onTableRowContextMenu(ev: MouseEvent, row: ExplorerTableRow): void {
  if (isTableFolderRaw(row.raw)) {
    openFolderContextMenu(ev, row.raw.folder);
    return;
  }
  openItemContextMenu(ev, row.raw as SpaceFeedItem);
}

function enterSpaceFolder(folder: SpaceFolderEntry): void {
  menu.value = '';
  if (folder.kind === 'source-qspace' || folder.kind === 'qspace-subfolder') {
    const fid = folder.folderId || folder.id;
    if (!fid) return;
    emit('navigate-space-folder', { folderId: fid, yandexSourceId: null, yandexSubpath: null });
    return;
  }
  if (folder.yandexSourceId) {
    emit('navigate-space-folder', {
      folderId: null,
      yandexSourceId: folder.yandexSourceId,
      yandexSubpath: folder.yandexSubpath ?? '',
    });
  }
}

function navigateToAlbumRoot(): void {
  emit('navigate-space-folder', { folderId: null, yandexSourceId: null, yandexSubpath: null });
}

function onCrumbClick(crumb: SpaceBreadcrumbItem): void {
  if (crumb.kind === 'qspace' && crumb.folderId) {
    emit('navigate-space-folder', { folderId: crumb.folderId, yandexSourceId: null, yandexSubpath: null });
  } else if (crumb.kind === 'yandex' && crumb.yandexSourceId) {
    emit('navigate-space-folder', {
      folderId: null,
      yandexSourceId: crumb.yandexSourceId,
      yandexSubpath: crumb.yandexSubpath ?? '',
    });
  }
}

function navigateUp(): boolean {
  if (inQspaceFolder.value) {
    if (folderTrail.value.length > 1) {
      const parent = folderTrail.value[folderTrail.value.length - 2]!;
      emit('navigate-space-folder', { folderId: parent.id, yandexSourceId: null, yandexSubpath: null });
    } else {
      navigateToAlbumRoot();
    }
    return true;
  }
  if (inYandexFolder.value) {
    if (yandexTrail.value.length > 1 && props.activeYandexSourceId) {
      const parent = yandexTrail.value[yandexTrail.value.length - 2]!;
      emit('navigate-space-folder', {
        folderId: null,
        yandexSourceId: props.activeYandexSourceId,
        yandexSubpath: parent.subpath,
      });
    } else {
      navigateToAlbumRoot();
    }
    return true;
  }
  return false;
}

const isDocument = (item: SpaceFeedItem) => item.origin === 'qspace' && item.kind !== 'file';
const fileLike = (item: SpaceFeedItem) => ({ name: item.name, mime: item.mime, kind: item.mediaType === 'video' ? 'video' : item.mediaType === 'image' ? 'photo' : undefined });
const isVideo = (item: SpaceFeedItem) => isVideoFile(fileLike(item));
const isPicture = (item: SpaceFeedItem) => isPictureFile(fileLike(item));
const isMarkdown = (item: SpaceFeedItem) => item.kind === 'file' && isMarkdownFile(fileLike(item));
const formatPreviews = import.meta.env.VITE_QSPACE_FORMAT_PREVIEWS_ENABLED === '1';
const withPicture = (item: SpaceFeedItem) => item.kind === 'file' && (hasCardPicture(fileLike(item), item.origin === 'qspace') || Boolean(item.origin === 'yandex' && item.previewUrl));
const thumbKind = (item: SpaceFeedItem) => (item.kind === 'board' || item.kind === 'sheet' || item.kind === 'wishlist' ? 'interactive-template' : item.kind);
const templateType = (item: SpaceFeedItem) => (item.kind === 'board' ? 'trello-board' : item.kind === 'sheet' ? 'dnd-character' : item.kind === 'wishlist' ? 'wishlist' : null);

const previewOf = (item: SpaceFeedItem) => {
  if (broken.has(item.key)) return null;
  if (item.origin === 'yandex' || item.via === 'link') return item.previewUrl ? resolveDownloadUrl(item.previewUrl) : null;
  return previews[item.key] ?? null;
};
const infoOf = (item: SpaceFeedItem) => {
  const info = fileInfo({ name: item.name, size: item.size, mime: item.mime, modified: item.updatedAt }, t, locale.value);
  info.rows.unshift([t('spaceAddedBy'), item.addedBy.name || ''], [t('spaceFrom'), item.origin === 'yandex' ? t('yandexDisk') : t('qSpace')]);
  return info;
};
const resourceKindLabel = (item: SpaceFeedItem) => {
  if (item.kind === 'canvas') return t('canvas');
  if (item.kind === 'text-document') return t('driveDocument');
  if (item.kind === 'html-document') return t('htmlDocument');
  if (item.kind === 'board') return t('driveBoard');
  if (item.kind === 'sheet') return t('driveSheet');
  if (item.kind === 'wishlist') return t('driveWishlist');
  return t('interactiveTemplate');
};
const resourceInfoOf = (item: SpaceFeedItem) => ({
  title: item.name || t('untitled'),
  rows: [
    [t('fileInfoType'), resourceKindLabel(item)],
    [t('spaceAddedBy'), item.addedBy.name || ''],
    [t('spaceFrom'), item.origin === 'yandex' ? t('yandexDisk') : t('qSpace')],
    [t('fileInfoModified'), formatFileDateTime(item.updatedAt, locale.value)],
  ] as Array<[string, string]>,
});
const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

// ----- tiles
const { load: loadCovers, coversOf } = useFolderCovers();
const coversFrom = (list: readonly SpaceFeedItem[]): string[] => list
  .filter((item) => item.previewUrl && isPicture(item))
  .slice(0, 4)
  .map((item) => resolveDownloadUrl(item.previewUrl!));
const coversOfFolder = (folder: SpaceFolderEntry): string[] => folder.coverUrls ?? coversOf(folder.folderId);
watch([visibleFolders, () => props.viewMode], ([folders, mode]) => mode !== 'table' && loadCovers(folders.flatMap((folder) => (folder.folderId ? [folder.folderId] : []))), { immediate: true });
const folderMeta = (folder: SpaceFolderEntry) => joinFacts(
  folder.count !== null && objectsCount(folder.count, t, locale.value),
  shortDate(folder.updatedAt, locale.value),
);
const objectMeta = (item: SpaceFeedItem) => joinFacts(item.addedBy.name, shortDate(item.updatedAt, locale.value));
const treeRoot = ref<HTMLElement | null>(null);
const treeGroups = ref<NodeGroupSummary[]>([]);
const treeScrubberGroups = computed(() => treeGroups.value.map((group) => ({ key: group.key, label: group.title, count: group.count })));
const treeGroupKind = computed(() => (!isTableView.value && feedView.state.sort[0] === 'date' ? 'date' : 'other'));
/** A folder as the feed's grouping sees it: what is not known about it stays empty. */
function entryOfNode(node: FeedTreeNode): SpaceFeedItem {
  const raw = node.raw as FeedTreeRaw | undefined;
  if (raw?.item) return raw.item;
  const by = sourceOfNode(node)?.addedBy;
  return {
    key: node.key, name: node.name, kind: node.kind, mime: null, mediaType: null, size: null, updatedAt: node.updatedAt ?? null,
    sourceId: sourceOfNode(node)?.id ?? null, addedBy: by ?? { id: '', name: null },
  } as SpaceFeedItem;
}
/** The attached folder a folder of the tree is, or lies in. */
function sourceOfNode(node: FeedTreeNode): SpaceSource | undefined {
  const raw = node.raw as FeedTreeRaw | undefined;
  const id = raw?.yandexSourceId ?? raw?.sourceId;
  return id ? sourceById.value.get(id) : undefined;
}
/** «Папки» as tiles group a level, folders and files alike, exactly as the feed does. */
const nodeGrouper = computed<NodeGrouper>(() => {
  const view = { sort: [...feedView.state.sort], dirs: { ...feedView.state.dirs } };
  const context = feedContext.value;
  return (nodes) => (view.sort.length
    ? groupNodesAs(nodes, nodes.map(entryOfNode), (items) => groupSpaceFeed(items, view, context))
    : null);
});
function tileOfNode(node: FeedTreeNode): NodeTile {
  const item = (node.raw as FeedTreeRaw | undefined)?.item;
  return item ? { parts: [{ key: 'meta', text: objectMeta(item) }] } : {};
}

const nodeCompare = computed(() => {
  const view = { sort: [...feedView.state.sort], dirs: { ...feedView.state.dirs } };
  const context = feedContext.value;
  return (a: FeedTreeNode, b: FeedTreeNode) => {
    const x = (a.raw as FeedTreeRaw | undefined)?.item;
    const y = (b.raw as FeedTreeRaw | undefined)?.item;
    return x && y ? compareSpaceFeed(x, y, view, context) : 0;
  };
});

// ----- loading
let loadId = 0;
let folderLoadSeq = 0;

async function loadQspaceFolder(folderId: string) {
  const seq = ++folderLoadSeq;
  folderLoading.value = true;
  folderLoaded.value = false;
  folderError.value = '';
  const initialSourceMap = new Map(
    (space.value?.sources ?? [])
      .filter((s) => s.kind === 'qspace' && s.folderId)
      .map((s) => [s.folderId!, s]),
  );
  if (initialSourceMap.has(folderId)) {
    folderTrail.value = [{ id: folderId, name: initialSourceMap.get(folderId)!.title }];
  } else {
    const existingIdx = folderTrail.value.findIndex((c) => c.id === folderId);
    if (existingIdx >= 0) {
      folderTrail.value = folderTrail.value.slice(0, existingIdx + 1);
    } else {
      const clickedSub = folderSubfolders.value.find((f) => f.folderId === folderId || f.id === folderId);
      const known = props.folderOptions.find((f) => f.id === folderId);
      const label = clickedSub?.name || known?.name;
      if (label) {
        folderTrail.value = [...folderTrail.value, { id: folderId, name: label }];
      }
    }
  }
  try {
    if (!space.value) {
      const details = await spacesApi.get(props.spaceId);
      if (seq !== folderLoadSeq) return;
      space.value = details;
    }
    const [folderFiles, folderRes] = await Promise.all([
      allFolderItems(folderId, () => seq === folderLoadSeq),
      typeof driveApi.getFolder === 'function' ? driveApi.getFolder(folderId).catch(() => null) : Promise.resolve(null),
    ]);
    if (seq !== folderLoadSeq) return;

    const sourceFolderMap = new Map(
      (space.value?.sources ?? [])
        .filter((s) => s.kind === 'qspace' && s.folderId)
        .map((s) => [s.folderId!, s]),
    );

    let trail: Array<{ id: string; name: string }> = [];
    if (folderRes) {
      const ancestors = (folderRes.path ?? []).map((c) => ({ id: c.id, name: c.name }));
      const known = props.folderOptions.find((f) => f.id === folderId);
      const currentName = sourceFolderMap.get(folderId)?.title || folderRes.folder?.name || known?.name || folderId;
      const fullPath = ancestors[ancestors.length - 1]?.id === folderId
        ? ancestors
        : [...ancestors, { id: folderId, name: currentName }];
      const startIdx = fullPath.findIndex((c) => sourceFolderMap.has(c.id));
      trail = startIdx >= 0 ? fullPath.slice(startIdx) : fullPath;
    } else if (sourceFolderMap.has(folderId)) {
      trail = [{ id: folderId, name: sourceFolderMap.get(folderId)!.title }];
    } else {
      const known = props.folderOptions.find((f) => f.id === folderId);
      const name = known?.name || folderId;
      const existingIdx = folderTrail.value.findIndex((c) => c.id === folderId);
      if (existingIdx >= 0) {
        trail = folderTrail.value.slice(0, existingIdx + 1);
      } else if (folderTrail.value.length > 0) {
        trail = [...folderTrail.value, { id: folderId, name }];
      } else {
        trail = [{ id: folderId, name }];
      }
    }
    folderTrail.value = trail;

    const rootCrumbId = trail[0]?.id;
    const matchingSource = (rootCrumbId ? sourceFolderMap.get(rootCrumbId) : undefined) ?? sourceFolderMap.get(folderId);
    const sourceLabel = matchingSource?.title || t('qSpace');

    const subs: SpaceFolderEntry[] = [];
    const mappedItems: SpaceFeedItem[] = [];
    for (const it of folderFiles) {
      if (it.kind === 'folder') {
        subs.push({
          key: `folder:${it.id}`,
          id: it.id,
          name: it.name,
          count: null,
          updatedAt: it.updatedAt ?? it.sortDate ?? null,
          kind: 'qspace-subfolder',
          folderId: it.id,
          sourceLabel,
        });
      } else {
        mappedItems.push(mapDriveItemToSpaceFeedItem(it, matchingSource?.id ?? null));
      }
    }
    folderSubfolders.value = subs;
    folderItems.value = mappedItems;
    folderLoaded.value = true;
    void loadPreviews(mappedItems);
  } catch (err) {
    if (seq !== folderLoadSeq) return;
    folderError.value = errorText(err, t('driveFolderLoadFailed'));
    folderSubfolders.value = [];
    folderItems.value = [];
    folderLoaded.value = true;
  } finally {
    if (seq === folderLoadSeq) folderLoading.value = false;
  }
}

/**
 * The attached Yandex folder read last: going through its subfolders does not ask for it again.
 * Kept briefly: its picture links expire, and only a new request makes the hub look at the Disk.
 */
const YANDEX_SOURCE_CACHE_MS = 3 * 60 * 1000;
let yandexSourceCache: { key: string; at: number; items: SpaceFeedItem[] } | null = null;

async function loadYandexFolder(sourceId: string, rawSubpath: string) {
  const seq = ++folderLoadSeq;
  folderLoading.value = true;
  folderLoaded.value = false;
  folderError.value = '';
  try {
    if (!space.value) {
      const details = await spacesApi.get(props.spaceId);
      if (seq !== folderLoadSeq) return;
      space.value = details;
    }
    const source = space.value?.sources.find((s) => s.id === sourceId);
    const cacheKey = `${props.spaceId}|${sourceId}|${source?.syncedAt ?? ''}|${source?.itemCount ?? ''}|${treeRevision.value}`;
    const cached = yandexSourceCache?.key === cacheKey && Date.now() - yandexSourceCache.at < YANDEX_SOURCE_CACHE_MS
      ? yandexSourceCache
      : null;
    const sourceItems = cached
      ? cached.items
      : await allSpaceItems(props.spaceId, [sourceId], Infinity, () => seq === folderLoadSeq);
    if (seq !== folderLoadSeq) return;
    // A folder still being read from the Disk is not complete yet.
    yandexSourceCache = source?.syncedAt ? { key: cacheKey, at: cached?.at ?? Date.now(), items: sourceItems } : null;

    const basePath = (source?.yandexPath || '/').replace(/^disk:/, '').replace(/\/+$/, '');
    const cleanSub = (rawSubpath || '').replace(/^\/+|\/+$/g, '');
    const prefix = cleanSub ? `${basePath}/${cleanSub}/` : `${basePath}/`;

    const trail: Array<{ subpath: string; name: string }> = [
      { subpath: '', name: source?.title || t('yandexDisk') },
    ];
    if (cleanSub) {
      let acc = '';
      for (const seg of cleanSub.split('/').filter(Boolean)) {
        acc = acc ? `${acc}/${seg}` : seg;
        trail.push({ subpath: acc, name: seg });
      }
    }
    yandexTrail.value = trail;

    const dirCounts = new Map<string, number>();
    const dirItems = new Map<string, SpaceFeedItem[]>();
    const direct: SpaceFeedItem[] = [];
    for (const item of sourceItems) {
      const itemPath = (item.path || '').replace(/^disk:/, '');
      if (!itemPath.startsWith(prefix)) continue;
      const rest = itemPath.slice(prefix.length);
      if (!rest) continue;
      const slashIdx = rest.indexOf('/');
      if (slashIdx >= 0) {
        const dirName = rest.slice(0, slashIdx);
        dirCounts.set(dirName, (dirCounts.get(dirName) ?? 0) + 1);
        const inDir = dirItems.get(dirName);
        if (inDir) inDir.push(item);
        else dirItems.set(dirName, [item]);
      } else {
        direct.push(item);
      }
    }

    const subs: SpaceFolderEntry[] = [...dirCounts.entries()]
      .sort(([a], [b]) => a.localeCompare(b, locale.value === 'ru' ? 'ru' : 'en'))
      .map(([dirName, count]) => {
        const nextSub = cleanSub ? `${cleanSub}/${dirName}` : dirName;
        return {
          key: `y-dir:${sourceId}:${nextSub}`,
          id: `${sourceId}:${nextSub}`,
          name: dirName,
          count,
          updatedAt: source?.syncedAt ?? null,
          kind: 'yandex-subfolder',
          yandexSourceId: sourceId,
          yandexSubpath: nextSub,
          sourceLabel: source?.title || t('yandexDisk'),
          coverUrls: coversFrom(dirItems.get(dirName) ?? []),
        };
      });

    yandexSubfolders.value = subs;
    yandexDirectItems.value = direct;
    folderLoaded.value = true;
  } catch (err) {
    if (seq !== folderLoadSeq) return;
    folderError.value = errorText(err, t('spaceLoadFailed'));
    yandexSubfolders.value = [];
    yandexDirectItems.value = [];
    folderLoaded.value = true;
  } finally {
    if (seq === folderLoadSeq) folderLoading.value = false;
  }
}

async function load(quiet = false) {
  const current = ++loadId;
  reloading.value = true;
  loadingMore.value = false;
  pageFailed.value = false;
  error.value = '';
  if (!quiet) loaded.value = false;
  try {
    const [details, feed] = await Promise.all([
      spacesApi.get(props.spaceId),
      spacesApi.feed(props.spaceId, feedFilters()),
    ]);
    if (current !== loadId) return;
    let list = feed.items;
    let next = feed.nextOffset;
    // A quiet re-read keeps as many pages as were on screen, so the feed does not jump.
    while (quiet && next !== null && list.length < items.value.length) {
      const page = await spacesApi.feed(props.spaceId, { offset: next, limit: SPACE_PAGE, ...feedFilters() });
      if (current !== loadId) return;
      list = [...list, ...page.items];
      next = page.items.length && page.nextOffset !== null && page.nextOffset > next ? page.nextOffset : null;
    }
    space.value = details;
    items.value = list;
    nextOffset.value = next;
    if (feed.typeCounts) typeCounts.value = feed.typeCounts;
    loaded.value = true;
    reloading.value = false;
    void loadPreviews(list);
    watchReading();
  } catch (err) {
    if (current !== loadId) return;
    reloading.value = false;
    if (quiet) return;
    if (isGone(err)) return lostAccess();
    error.value = errorText(err, t('spaceLoadFailed'));
  }
}

const isGone = (err: unknown) => (err as { status?: number })?.status === 404;
/** Set once the person leaves on their own, the Space or just the page: losing it is no news to them. */
let leaving = false;
function lostAccess() {
  emit('feedback', 'error', t('spaceAccessClosed'));
  emit('gone');
}
// A lost path may remove only some descendants of a still visible Space.
function recheckAccess() {
  treeRevision.value++;
  propertiesFile.value = null;
  ctxMenu.open = false;
  resetSpace();
}
let stopAccess: (() => void) | null = null;
onMounted(() => { stopAccess = onAccessChanged(() => { if (!leaving) void recheckAccess(); }); });
onBeforeUnmount(() => {
  leaving = true;
  stopAccess?.();
});

const reload = async () => {
  treeRevision.value += 1;
  if (inQspaceFolder.value && props.activeFolderId) {
    await Promise.all([load(true), loadQspaceFolder(props.activeFolderId)]);
    return;
  }
  if (inYandexFolder.value && props.activeYandexSourceId) {
    await Promise.all([load(true), loadYandexFolder(props.activeYandexSourceId, props.activeYandexSubpath ?? '')]);
    return;
  }
  await load();
};

const READ_POLL_MS = 3000;
const READ_POLL_FOR_MS = 3 * 60 * 1000;
let readPoll: ReturnType<typeof setTimeout> | null = null;
let readPollSince = 0;
function watchReading() {
  const reading = (space.value?.sources ?? []).some((source) => source.kind === 'yandex' && !source.syncedAt);
  if (!reading) {
    readPollSince = 0;
    return;
  }
  if (readPoll) return;
  if (!readPollSince) readPollSince = Date.now();
  if (Date.now() - readPollSince > READ_POLL_FOR_MS) return;
  readPoll = setTimeout(() => {
    readPoll = null;
    void load(true);
  }, READ_POLL_MS);
}

async function loadMore() {
  const offset = nextOffset.value;
  if (offset === null || loadingMore.value) return;
  const current = loadId;
  // A page asked for by hand stays small; the whole Space comes in as few pages as the hub allows.
  const limit = autoLoading.value ? Math.min(SPACE_PAGE, PAGE_CAP + FIRST_PAGE - items.value.length) : PAGE_SIZE;
  loadingMore.value = true;
  pageFailed.value = false;
  try {
    const feed = await spacesApi.feed(props.spaceId, { offset, limit, ...feedFilters() });
    if (current !== loadId) return;
    const known = new Set(items.value.map((item) => item.key));
    items.value = [...items.value, ...feed.items.filter((item) => !known.has(item.key))];
    // An empty or repeated page ends the list: asking again would never finish.
    nextOffset.value = feed.items.length && feed.nextOffset !== null && feed.nextOffset > offset ? feed.nextOffset : null;
    void loadPreviews(feed.items);
  } catch (err) {
    if (current !== loadId) return;
    pageFailed.value = true;
    emit('feedback', 'error', errorText(err, t('spaceLoadFailed')));
  } finally {
    if (current === loadId) loadingMore.value = false;
  }
}

let previewTimer: ReturnType<typeof setTimeout> | null = null;
const renditionActive = new Set<string>();
const renditionRetried = new Set<string>();
const renditionFailed = new Set<string>();
const isSha256Hex = (hash?: string | null): hash is string =>
  typeof hash === 'string' && /^[0-9a-f]{64}$/i.test(hash);
const canUseMediaRendition = (item: SpaceFeedItem) =>
  item.origin === 'qspace'
  && item.kind === 'file'
  && (isPicture(item) || isVideo(item))
  && Boolean(item.hash)
  && item.mediaProcessed !== false
  && (item.mediaProcessed === true || isSha256Hex(item.hash));

async function loadThumbLinks(list: SpaceFeedItem[], retry = true) {
  const wanted = list.filter((item) => item.origin === 'qspace' && withPicture(item) && item.id && !previews[item.key]);
  if (!wanted.length) return;
  const forLoad = loadId;
  try {
    const response = await driveApi.getThumbLinks(wanted.map((item) => item.id!));
    if (forLoad !== loadId) return;
    const links = response?.links ?? {};
    const pending: SpaceFeedItem[] = [];
    for (const item of wanted) {
      const link = links[item.id!];
      if (link?.status === 'ready') previews[item.key] = resolveDownloadUrl(link.url);
      else if (link?.status === 'pending' && retry) pending.push(item);
    }
    if (pending.length && retry) previewTimer = setTimeout(() => void loadThumbLinks(pending, false), 5000);
  } catch {
    /* fallback placeholder stays */
  }
}

/** In portions: the hub takes 500 files at a time, and a page can hold a thousand. */
async function loadPreviews(list: SpaceFeedItem[]) {
  const forLoad = loadId;
  for (let from = 0; from < list.length && forLoad === loadId; from += PAGE_SIZE) {
    await loadPreviewPortion(list.slice(from, from + PAGE_SIZE));
  }
}

async function loadPreviewPortion(list: SpaceFeedItem[], retry = true) {
  const wanted = list.filter((item) => item.origin === 'qspace' && item.via !== 'link' && withPicture(item) && item.id && !previews[item.key]);
  if (!wanted.length) return;
  const viaRendition: SpaceFeedItem[] = [];
  const viaThumbLinks: SpaceFeedItem[] = [];
  for (const item of wanted) {
    if (canUseMediaRendition(item) && !renditionFailed.has(item.key)) {
      viaRendition.push(item);
    } else {
      viaThumbLinks.push(item);
    }
  }
  const forLoad = loadId;
  const jobs: Promise<unknown>[] = [];
  if (viaRendition.length) {
    jobs.push(Promise.all(
      viaRendition.map(async (item) => {
        try {
          const url = await renditionUrl(item.hash!, 'thumbnail');
          if (forLoad !== loadId) return;
          if (url) {
            renditionActive.add(item.key);
            previews[item.key] = url;
            return;
          }
          renditionFailed.add(item.key);
          void loadThumbLinks([item], retry);
        } catch {
          if (forLoad !== loadId) return;
          renditionFailed.add(item.key);
          void loadThumbLinks([item], retry);
        }
      }),
    ));
  }
  if (viaThumbLinks.length) jobs.push(loadThumbLinks(viaThumbLinks, retry));
  await Promise.all(jobs);
}

function onPreviewError(item: SpaceFeedItem): void {
  if (renditionActive.has(item.key)) {
    if (item.hash && !renditionRetried.has(item.key)) {
      renditionRetried.add(item.key);
      invalidateRenditionToken(item.hash);
      delete previews[item.key];
      const forLoad = loadId;
      void renditionUrl(item.hash, 'thumbnail')
        .then((url) => {
          if (forLoad !== loadId) return;
          if (url) {
            previews[item.key] = url;
            return;
          }
          renditionActive.delete(item.key);
          renditionFailed.add(item.key);
          void loadThumbLinks([item], false);
        })
        .catch(() => {
          if (forLoad !== loadId) return;
          renditionActive.delete(item.key);
          renditionFailed.add(item.key);
          void loadThumbLinks([item], false);
        });
      return;
    }
    renditionActive.delete(item.key);
    renditionFailed.add(item.key);
    delete previews[item.key];
    void loadThumbLinks([item], false);
    return;
  }
  broken.add(item.key);
}

watch(() => props.spaceId, resetSpace);
function resetSpace() {
  if (readPoll) clearTimeout(readPoll);
  readPoll = null;
  readPollSince = 0;
  folderLoadSeq += 1;
  localSelectedKeys.value = [];
  selectionAnchorKey.value = '';
  filterTypes.value = [];
  filterPeople.value = [];
  filterOwners.value = [];
  filterExts.value = [];
  typeCounts.value = {};
  filterMenuOpen.value = false;
  resetFacets();
  treeSeq += 1;
  treeNodes.value = [];
  treeItems.value = new Map();
  treeFolders.value = new Map();
  treeError.value = '';
  nextOffset.value = null;
  space.value = null;
  items.value = [];
  folderSubfolders.value = [];
  folderItems.value = [];
  folderTrail.value = [];
  yandexSubfolders.value = [];
  yandexDirectItems.value = [];
  yandexTrail.value = [];
  folderError.value = '';
  folderLoaded.value = false;
  for (const key of Object.keys(previews)) delete previews[key];
  broken.clear();
  renditionActive.clear();
  renditionRetried.clear();
  renditionFailed.clear();
  const current = loadId + 1;
  void load().then(() => {
    if (leaving || loadId !== current || !space.value) return;
    if (inQspaceFolder.value && props.activeFolderId) void loadQspaceFolder(props.activeFolderId);
    else if (inYandexFolder.value && props.activeYandexSourceId) {
      void loadYandexFolder(props.activeYandexSourceId, props.activeYandexSubpath ?? '');
    }
  });
}

watch(
  [() => props.activeFolderId, () => props.activeYandexSourceId, () => props.activeYandexSubpath, () => props.hierarchical],
  () => {
    localSelectedKeys.value = [];
    selectionAnchorKey.value = '';
    if (inQspaceFolder.value && props.activeFolderId) {
      void loadQspaceFolder(props.activeFolderId);
    } else if (inYandexFolder.value && props.activeYandexSourceId) {
      void loadYandexFolder(props.activeYandexSourceId, props.activeYandexSubpath ?? '');
    } else {
      folderLoadSeq += 1;
      folderLoading.value = false;
      folderError.value = '';
      folderSubfolders.value = [];
      folderItems.value = [];
      folderTrail.value = [];
      yandexSubfolders.value = [];
      yandexDirectItems.value = [];
      yandexTrail.value = [];
    }
  },
);

watch(actionItems, (list) => emit('items', list), { immediate: true });
watch([facetGroups, () => shown.value.length], ([groups, results]) => emit('facets', { groups, toggle: toggleFacet, reset: resetFacets, results }), { immediate: true });
watch(treeSignature, (signature) => {
  if (signature) void loadTree();
}, { immediate: true });
watch([autoLoading, nextOffset, loadingMore, reloading], () => {
  if (autoLoading.value && !loadingMore.value && !reloading.value) void loadMore();
});

watch(() => props.sourceFilterId, () => {
  void load();
});

const toggleIn = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
function toggleType(type: SpaceFeedType) {
  filterTypes.value = toggleIn(filterTypes.value, type);
  void load();
}
function togglePerson(id: string) {
  filterPeople.value = toggleIn(filterPeople.value, id);
  void load();
}
function toggleOwner(id: string) {
  filterOwners.value = toggleIn(filterOwners.value, id);
  void load();
}
function setExts(exts: string[]) {
  filterExts.value = exts;
  void load();
}
function resetFilters() {
  filterTypes.value = [];
  filterPeople.value = [];
  filterOwners.value = [];
  filterExts.value = [];
  void load();
}

// ----- Group DnD on Feed cards
function toDragEntry(item: SpaceFeedItem): GroupDragEntry {
  return {
    key: item.key,
    id: item.id || item.key,
    kind: item.kind,
    name: item.name,
    folderId: item.sourceId ? (sourceById.value.get(item.sourceId)?.folderId ?? null) : null,
    path: item.path,
  };
}

function onFeedDragStart(event: DragEvent, item: SpaceFeedItem): void {
  const dragged = isSelected(item) && effectiveSelectedKeys.value.length > 1
    ? actionItems.value.filter((candidate) => effectiveSelectedKeys.value.includes(candidate.key))
    : [item];
  startGroupDrag({
    source: 'explorer',
    items: dragged.map(toDragEntry),
  }, event);
}

function onFeedDragMove(event: DragEvent): void {
  if (event.clientX !== 0 || event.clientY !== 0) {
    updateGroupDragPosition(event.clientX, event.clientY);
  }
}

function onFeedDragEnd(): void {
  dropTargetFolderKey.value = null;
  endGroupDrag();
}

function resolveGroupPayload(event: DragEvent): GroupDragPayload | null {
  const raw = activeDrag.value ?? readGroupDragFromEvent(event);
  if (!raw) return null;
  return {
    source: raw.source,
    items: raw.items.map((item) => ({ ...item })),
    keys: [...raw.keys],
    count: raw.count,
  };
}

function onSpaceFolderDragStart(event: DragEvent, folder: SpaceFolderEntry): void {
  if (!folder.folderId) return;
  const entry: GroupDragEntry = {
    key: `folder:${folder.folderId}`,
    id: folder.folderId,
    kind: 'folder',
    name: folder.name,
    folderId: folder.folderId,
  };
  startGroupDrag({ source: 'explorer', items: [entry] }, event);
}

function onSpaceFolderDragEnd(): void {
  dropTargetFolderKey.value = null;
  endGroupDrag();
}

function onSpaceFolderDragOver(event: DragEvent, folder: SpaceFolderEntry): void {
  if (!folder.folderId) return;
  const payload = resolveGroupPayload(event);
  if (!payload || payload.keys.includes(`folder:${folder.folderId}`)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  dropTargetFolderKey.value = folder.key;
}

function onSpaceFolderDragLeave(event: DragEvent, folder: SpaceFolderEntry): void {
  const current = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (current && related && current.contains(related)) return;
  if (dropTargetFolderKey.value === folder.key) dropTargetFolderKey.value = null;
}

function onSpaceFolderDrop(event: DragEvent, folder: SpaceFolderEntry): void {
  if (dropTargetFolderKey.value === folder.key) dropTargetFolderKey.value = null;
  if (!folder.folderId) return;
  const payload = resolveGroupPayload(event);
  if (!payload) return;
  event.preventDefault();
  event.stopPropagation();
  if (!payload.keys.includes(`folder:${folder.folderId}`)) {
    emit('drop-on-folder', folder.folderId, payload);
  }
  endGroupDrag();
}

function onTableDropOnFolder(targetRow: ExplorerTableRow, payload: GroupDragPayload): void {
  const targetFolderId = targetRow.folderId || (targetRow.raw && typeof targetRow.raw === 'object' && '__spaceFolder' in (targetRow.raw as object)
    ? (targetRow.raw as SpaceTableFolderRaw).folder.folderId
    : null);
  if (!targetFolderId) return;
  emit('drop-on-folder', targetFolderId, payload);
}

// ----- Context menu
const ctxMenu = reactive<{
  open: boolean;
  x: number;
  y: number;
  emptyArea: boolean;
  items: SpaceFeedItem[];
  folder: SpaceFolderEntry | null;
}>({
  open: false,
  x: 0,
  y: 0,
  emptyArea: false,
  items: [],
  folder: null,
});

const ctxDisplayItems = computed<ExplorerContextMenuItem[]>(() => {
  if (ctxMenu.folder) {
    return [{
      key: ctxMenu.folder.key,
      id: ctxMenu.folder.id,
      name: ctxMenu.folder.name,
      kind: 'folder',
    }];
  }
  return ctxMenu.items;
});

const ctxAllFavorite = computed(() =>
  !ctxMenu.folder && ctxMenu.items.length > 0 && ctxMenu.items.every((item) => isFavorite(item.key)),
);

const ctxCanMove = computed(() =>
  !ctxMenu.folder
  && (
    ((props.folderOptions.length > 0 || yandexConnected.value)
      && partitionMovableSpaceItems(ctxMenu.items, space.value?.role, props.meId).movable.length > 0)
    || ctxMenu.items.some((item) => item.origin === 'yandex' && Boolean(item.path))
  ),
);

const ctxCanDelete = computed(() => {
  if (ctxMenu.folder) return false;
  const { docs, files } = partitionDeletableSpaceItems(ctxMenu.items, space.value?.role, props.meId);
  return docs.length + files.length > 0;
});

const otherAlbums = computed(() =>
  allSpaces.value
    .filter((s) => !s.unlisted && s.id !== props.spaceId && (s.role === 'owner' || s.role === 'editor'))
    .map((s) => ({ id: s.id, name: s.name })),
);

function qspaceFolderIdOf(folder: SpaceFolderEntry | null): string | null {
  if (!folder) return null;
  if (folder.kind !== 'source-qspace' && folder.kind !== 'qspace-subfolder') return null;
  return folder.folderId || folder.id || null;
}

function yandexFolderPathOf(folder: SpaceFolderEntry | null): string | null {
  if (!folder) return null;
  if (folder.kind === 'source-yandex') {
    return folder.source?.yandexPath || null;
  }
  if (folder.kind === 'yandex-subfolder') {
    const base = folder.source?.yandexPath || '';
    const sub = folder.yandexSubpath || '';
    if (base && sub) return `${base.replace(/\/+$/, '')}/${sub.replace(/^\/+/, '')}`;
    return base || sub || null;
  }
  return null;
}

const ctxCanAddToOtherAlbum = computed(() => {
  if (ctxMenu.emptyArea) return false;
  if (ctxMenu.folder) return Boolean(qspaceFolderIdOf(ctxMenu.folder) || yandexFolderPathOf(ctxMenu.folder));
  return ctxMenu.items.some((it) =>
    (it.origin === 'qspace' && Boolean(it.id))
    || (it.origin === 'yandex' && Boolean(it.path)),
  );
});

const removable = (items: readonly SpaceFeedItem[]) => removableSpaceItems(items, space.value?.role, props.meId);
const canTakeOutFolder = (folder: SpaceFolderEntry) =>
  Boolean(folder.source) && canTakeOutOfSpace(folder.source?.addedBy?.id, space.value?.role, props.meId);

const ctxCanRemoveFromAlbum = computed(() => {
  if (!canAdd.value) return false;
  if (ctxMenu.folder) return canTakeOutFolder(ctxMenu.folder);
  return removable(ctxMenu.items).some((it) => (
    (!it.sourceId && it.origin === 'qspace' && Boolean(it.id))
    || (it.origin === 'yandex' && (!it.sourceId || !rootSourceIds.value.has(it.sourceId)) && Boolean(it.path))
  ));
});

const spaceViewRoot = ref<HTMLElement | null>(null);
const tileLp = useTouchDragSelect(spaceViewRoot, {
  itemSelector: '[data-select-key]',
  getKey: (el) => el.dataset.selectKey ?? null,
  getOrderedKeys: () => [
    ...visibleFolders.value.map((f) => f.key),
    ...shown.value.map((item) => selectKeyOf(item)),
  ],
  getSelectedKeys: () => effectiveSelectedKeys.value,
  setSelectedKeys: (keys) => onTableSelection(keys),
  excludeContainerSelector: '[data-explorer-table], [data-feed-tree-tiles]',
  bottomInsetPx: () => (effectiveSelectedKeys.value.length > 0 ? 124 : 72),
  onAnchorSelect: (key) => {
    selectionAnchorKey.value = key;
  },
});

const propertiesFile = ref<{ id: string; name?: string; drivePath?: string; objectKind?: string; sourceId?: string | null } | null>(null);

function folderAccessItem(folder: SpaceFolderEntry): AccessItem | undefined {
  const source = folder.source ?? (folder.yandexSourceId ? sourceById.value.get(folder.yandexSourceId) : undefined);
  const path = yandexFolderPathOf({ ...folder, source })?.replace(/^disk:/, '');
  const id = qspaceFolderIdOf(folder) || path;
  if (!id) return;
  return { key: folder.key, id, name: folder.name, kind: path ? 'yandex-folder' : 'folder', sourceId: path ? source?.id : undefined };
}
function accessItemForKey(key: string): AccessItem | undefined {
  const folder = actionFolders.value.find(f => f.key === key);
  if (folder) return folderAccessItem(folder);
  const item = actionItems.value.find(entry => entry.key === key);
  if (!item || (item.status && item.status !== 'active')) return;
  if (item.origin === 'yandex') {
    if (!item.path || !item.sourceId) return;
    return { key, id: item.path, sourceId: item.sourceId, name: item.name, kind: 'yandex-file' };
  }
  if (item.id) return { key, id: item.id, name: item.name, kind: item.kind };
}

const ctxCanProperties = computed(() => {
  if (ctxMenu.folder) return !!folderAccessItem(ctxMenu.folder);
  return ctxMenu.items.length === 1 && !!accessItemForKey(ctxMenu.items[0]!.key);
});

function openItemContextMenuFromButton(event: MouseEvent, item: SpaceFeedItem): void {
  if (effectiveSelectedKeys.value.length > 1) return;
  const trigger = event.currentTarget as HTMLElement | null;
  const rect = trigger?.getBoundingClientRect?.();
  const anchor = rect && (rect.width > 0 || rect.height > 0)
    ? { x: Math.round(rect.right), y: Math.round(rect.bottom + 4) }
    : undefined;
  openItemContextMenu(event, item, anchor);
}

function openItemContextMenu(event: MouseEvent, item: SpaceFeedItem, anchor?: { x: number; y: number }): void {
  const key = selectKeyOf(item);
  let selectedItems: SpaceFeedItem[];
  if (effectiveSelectedKeys.value.includes(key)) {
    selectedItems = actionItems.value.filter((candidate) => effectiveSelectedKeys.value.includes(candidate.key));
    if (!selectedItems.length) selectedItems = [item];
  } else {
    selectionAnchorKey.value = key;
    onTableSelection([key]);
    selectedItems = [item];
  }
  const x = anchor?.x ?? event.clientX;
  const y = anchor?.y ?? event.clientY;
  if (effectiveSelectedKeys.value.length > 1 && effectiveSelectedKeys.value.includes(key)) {
    ctxMenu.open = false;
    emit('show-multiselect-bar', { x, y, keys: [...effectiveSelectedKeys.value] });
    return;
  }
  ctxMenu.x = x;
  ctxMenu.y = y;
  ctxMenu.emptyArea = false;
  ctxMenu.folder = null;
  ctxMenu.items = selectedItems;
  ctxMenu.open = true;
}

function openFolderContextMenu(event: MouseEvent, folder: SpaceFolderEntry): void {
  if (effectiveSelectedKeys.value.length > 1 && effectiveSelectedKeys.value.includes(folder.key)) {
    ctxMenu.open = false;
    emit('show-multiselect-bar', { x: event.clientX, y: event.clientY, keys: [...effectiveSelectedKeys.value] });
    return;
  }
  ctxMenu.x = event.clientX;
  ctxMenu.y = event.clientY;
  ctxMenu.emptyArea = false;
  ctxMenu.items = [];
  ctxMenu.folder = folder;
  ctxMenu.open = true;
}

function openEmptyContextMenu(event: MouseEvent): void {
  ctxMenu.x = event.clientX;
  ctxMenu.y = event.clientY;
  ctxMenu.emptyArea = true;
  ctxMenu.items = [];
  ctxMenu.folder = null;
  ctxMenu.open = true;
}

function onBodyContextMenu(event: MouseEvent): void {
  if (!space.value || event.defaultPrevented) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('.canvas-card, .subfolder-card, .exp-row, .space-breadcrumbs, button, a, input, textarea, [data-explorer-context-menu]')) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  openEmptyContextMenu(event);
}

function allVisibleSelectableKeys(): string[] {
  return [...visibleFolders.value.map((f) => f.key), ...shown.value.map(selectKeyOf)];
}

function selectByClick(event: MouseEvent, key: string): void {
  if (event.shiftKey) {
    event.preventDefault();
    event.stopPropagation();
    const onScreen = allVisibleSelectableKeys();
    const validAnchor = selectionAnchorKey.value && onScreen.includes(selectionAnchorKey.value)
      ? selectionAnchorKey.value
      : '';
    const lastSelected = [...effectiveSelectedKeys.value].reverse().find((k) => onScreen.includes(k)) || '';
    const anchor = validAnchor || lastSelected || key;
    selectionAnchorKey.value = anchor;
    onTableSelection(selectRange(effectiveSelectedKeys.value, onScreen, anchor, key));
    return;
  }
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    event.stopPropagation();
    selectionAnchorKey.value = key;
    onTableSelection(toggleSelection(effectiveSelectedKeys.value, key));
    return;
  }
  selectionAnchorKey.value = key;
  onTableSelection([key]);
}

function onFolderTileClick(event: MouseEvent, folder: SpaceFolderEntry): void {
  if (tileLp.consumeSwallowNextClick()) return;
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  if (isTouchInteraction(event)) {
    if (effectiveSelectedKeys.value.length === 0) {
      enterSpaceFolder(folder);
    } else {
      selectionAnchorKey.value = folder.key;
      onTableSelection(toggleSelection(effectiveSelectedKeys.value, folder.key));
    }
    return;
  }
  selectByClick(event, folder.key);
}

function onTileClick(event: MouseEvent, item: SpaceFeedItem): void {
  if (tileLp.consumeSwallowNextClick()) return;
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  if (isTouchInteraction(event)) {
    const key = selectKeyOf(item);
    if (effectiveSelectedKeys.value.length === 0) {
      void open(item);
    } else {
      selectionAnchorKey.value = key;
      onTableSelection(toggleSelection(effectiveSelectedKeys.value, key));
    }
    return;
  }
  selectByClick(event, selectKeyOf(item));
}

function onTileDblClick(event: MouseEvent, item: SpaceFeedItem): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu')) return;
  void open(item);
}

function onTileEnter(event: KeyboardEvent, item: SpaceFeedItem): void {
  if ((event.target as HTMLElement | null)?.closest('.card-manage, .card-menu, button, a, input, textarea')) return;
  event.preventDefault();
  void open(item);
}

function onCtxOpen(entry: ExplorerContextMenuItem): void {
  if (ctxMenu.folder && ctxMenu.folder.key === entry.key) {
    enterSpaceFolder(ctxMenu.folder);
    return;
  }
  const found = actionItems.value.find((item) => item.key === entry.key);
  if (found) void open(found);
}

function onCtxOpenNewTab(entry: ExplorerContextMenuItem): void {
  const openUrl = (href: string) => {
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(href, '_blank', 'noopener');
    }
  };
  if (ctxMenu.folder && ctxMenu.folder.key === entry.key) {
    const qFolderId = qspaceFolderIdOf(ctxMenu.folder);
    if (qFolderId) {
      openUrl(`/dashboard?${new URLSearchParams({ folder: qFolderId }).toString()}`);
      return;
    }
    const yFolderPath = yandexFolderPathOf(ctxMenu.folder);
    if (yFolderPath) {
      openUrl(`/dashboard?${new URLSearchParams({ space: 'yandex', path: yFolderPath }).toString()}`);
      return;
    }
    return;
  }
  const found = actionItems.value.find((item) => item.key === entry.key);
  if (!found) return;
  const saved = savedItemPath(found);
  if (saved) return openUrl(saved);
  if (saved === null) return emit('feedback', 'error', t('savedItemClosed'));
  if (found.origin === 'yandex' && found.path) {
    const parent = yandexParentPath(found.path);
    const query: Record<string, string> = isPictureFile(found) || isVideoFile(found)
      ? { yandexPhoto: found.path, yandexPath: parent }
      : { space: 'yandex', path: parent, yandexFile: found.path };
    openUrl(`/dashboard?${new URLSearchParams(query).toString()}`);
    return;
  }
  if (found.origin === 'qspace' && found.id) {
    if (found.kind === 'canvas') {
      openUrl(`/canvas/${encodeURIComponent(found.id)}`);
      return;
    }
    if (found.kind === 'text-document') {
      openUrl(`/docs/${encodeURIComponent(found.id)}`);
      return;
    }
    if (found.kind === 'html-document') {
      openUrl(`/edit/html/${encodeURIComponent(found.id)}`);
      return;
    }
    if (found.kind === 'interactive-template' || found.kind === 'board' || found.kind === 'sheet' || found.kind === 'wishlist') {
      openUrl(`/templates/${encodeURIComponent(found.id)}`);
      return;
    }
    if (found.kind === 'file') {
      if (isPictureFile(found) || isVideoFile(found)) {
        openUrl(`/dashboard?${new URLSearchParams({ photo: found.id }).toString()}`);
      } else {
        const folderParam = props.activeFolderId || 'root';
        openUrl(`/dashboard?${new URLSearchParams({ folder: folderParam, file: found.id }).toString()}`);
      }
    }
  }
}

/** What is only open by link cannot be shared further, put into another Space or taken from the Drive. */
const ctxOwnItems = () => ctxMenu.items.filter((it) => it.via !== 'link');
const ctxOnlyByLink = computed(() => !ctxMenu.folder && ctxMenu.items.length > 0 && !ctxOwnItems().length);

async function onCtxShare(): Promise<void> {
  // Single wishlist keeps its dedicated surprise-protected /w/:token share dialog.
  if (
    !ctxMenu.folder
    && ctxMenu.items.length === 1
    && ctxMenu.items[0]!.origin === 'qspace'
    && ctxMenu.items[0]!.kind === 'wishlist'
    && ctxMenu.items[0]!.id
  ) {
    emit('share-wishlist', ctxMenu.items[0]!.id);
    return;
  }
  const folderId = qspaceFolderIdOf(ctxMenu.folder);
  const yandexFolderPath = yandexFolderPathOf(ctxMenu.folder);
  const fileIds = ctxOwnItems()
    .filter((it) => it.origin === 'qspace' && it.kind === 'file' && Boolean(it.id))
    .map((it) => it.id!);
  const yandexPaths = ctxOwnItems()
    .filter((it) => it.origin === 'yandex' && Boolean(it.path))
    .map((it) => it.path!);
  const resources = ctxOwnItems()
    .filter((it) => it.origin === 'qspace' && it.kind !== 'file' && Boolean(it.id))
    .map((it) => ({ kind: it.kind, id: it.id! }));

  if (!folderId && !yandexFolderPath && !fileIds.length && !yandexPaths.length && !resources.length) {
    openMembers();
    return;
  }

  const totalCount = ctxMenu.items.length + (ctxMenu.folder ? 1 : 0);
  const shareTitle = totalCount === 1
    ? (ctxMenu.folder?.name || ctxMenu.items[0]?.name || t('share'))
    : `${t('share')} (${totalCount})`;

  try {
    const created = await spacesApi.create(shareTitle, { kind: 'share_bundle', unlisted: true });
    if (fileIds.length || yandexPaths.length || resources.length) {
      await spacesApi.addItems(created.id, {
        ...(fileIds.length ? { fileIds } : {}),
        ...(yandexPaths.length ? { yandexPaths } : {}),
        ...(resources.length ? { resources } : {}),
      });
    }
    if (folderId) {
      await spacesApi.addQspaceFolder(created.id, folderId);
    }
    if (yandexFolderPath) {
      await spacesApi.addYandexFolder(created.id, yandexFolderPath);
    }
    shareDialogSpace.value = { ...(await spacesApi.get(created.id)), kind: 'share_bundle', unlisted: true };
    membersOpen.value = true;
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  }
}

async function onCtxAddToAlbum(albumId: string | undefined): Promise<void> {
  const folderId = qspaceFolderIdOf(ctxMenu.folder);
  const yandexFolderPath = yandexFolderPathOf(ctxMenu.folder);
  const fileIds = ctxOwnItems()
    .filter((it) => it.origin === 'qspace' && it.kind === 'file' && Boolean(it.id))
    .map((it) => it.id!);
  const yandexPaths = ctxOwnItems()
    .filter((it) => it.origin === 'yandex' && Boolean(it.path))
    .map((it) => it.path!);
  const resources = ctxOwnItems()
    .filter((it) => it.origin === 'qspace' && it.kind !== 'file' && Boolean(it.id))
    .map((it) => ({ kind: it.kind, id: it.id! }));
  if (!folderId && !yandexFolderPath && !fileIds.length && !yandexPaths.length && !resources.length) return;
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
  const target = targetAlbumId;
  const items = fileIds.length + yandexPaths.length + resources.length;
  const steps: SpaceAddStep[] = [];
  if (items) {
    steps.push({ count: items, run: () => (!yandexPaths.length && !resources.length
      ? spacesApi.addItems(target, fileIds)
      : spacesApi.addItems(target, {
        ...(fileIds.length ? { fileIds } : {}),
        ...(yandexPaths.length ? { yandexPaths } : {}),
        ...(resources.length ? { resources } : {}),
      })) });
  }
  if (folderId) steps.push({ count: 1, run: () => spacesApi.addQspaceFolder(target, folderId) });
  if (yandexFolderPath) steps.push({ count: 1, run: () => spacesApi.addYandexFolder(target, yandexFolderPath) });
  const { added, failed, error } = await addInSteps(steps);
  const created = !albumId;
  if (!failed) emit('feedback', 'success', t('explorerAddToAlbum'));
  else if (added) emit('feedback', 'error', spaceAddPartialText(added, failed, spaceAddReason(error, t), t));
  else if (created) emit('feedback', 'error', spaceCreatedEmptyText(spaceAddReason(error, t), t));
  else emit('feedback', 'error', errorText(error, t('spaceActionFailed')));
  if (added || created) void loadSpaces(true);
}

async function onCtxRemoveFromAlbum(): Promise<void> {
  if (!canAdd.value) return;
  if (ctxMenu.folder?.source) {
    const source = ctxMenu.folder.source;
    const confirmed = await confirmDialog({
      title: t('spaceRemoveFolderTitle').replace('{name}', source.title),
      confirmLabel: t('spaceRemoveFolder'),
      cancelLabel: t('cancel'),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await spacesApi.removeSource(props.spaceId, source.id);
      await reload();
      void loadSpaces(true);
    } catch (err) {
      emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
    }
    return;
  }
  const items = removable(ctxMenu.items);
  const fileIds = items
    .filter((it) => !it.sourceId && it.origin === 'qspace' && it.kind === 'file' && Boolean(it.id))
    .map((it) => it.id!);
  const yandexPaths = items
    .filter((it) => it.origin === 'yandex' && (!it.sourceId || !rootSourceIds.value.has(it.sourceId)) && Boolean(it.path))
    .map((it) => it.path!);
  const resources = items
    .filter((it) => !it.sourceId && it.origin === 'qspace' && it.kind !== 'file' && Boolean(it.id))
    .map((it) => ({ kind: it.kind, id: it.id! }));
  if (!fileIds.length && !yandexPaths.length && !resources.length) return;
  try {
    if (!yandexPaths.length && !resources.length) {
      await spacesApi.removeItems(props.spaceId, fileIds);
    } else {
      await spacesApi.removeItems(props.spaceId, {
        ...(fileIds.length ? { fileIds } : {}),
        ...(yandexPaths.length ? { yandexPaths } : {}),
        ...(resources.length ? { resources } : {}),
      });
    }
    onTableSelection([]);
    await reload();
    void loadSpaces(true);
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  }
}

function onCtxToggleFavorite(entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  for (const entry of entries) {
    toggleFavorite(entry.key);
  }
}

async function onCtxDownload(entries: ReadonlyArray<ExplorerContextMenuItem>): Promise<void> {
  for (const entry of entries) {
    const found = actionItems.value.find((item) => item.key === entry.key);
    if (found && found.via !== 'link') await download(found);
  }
}

function resolveFolderOptionPath(folderId: string): string | null {
  const opt = props.folderOptions.find((f) => f.id === folderId);
  if (!opt) return null;
  const parentSegs = opt.path
    ? opt.path.split(/\s*\/\s*/).map((seg) => seg.trim()).filter(Boolean)
    : [];
  const joined = [...parentSegs, opt.name].filter(Boolean).join('/');
  return joined || null;
}

function resolveQspaceDrivePath(found: SpaceFeedItem): string | undefined {
  if (found.origin !== 'qspace' || !found.name) return undefined;
  let folderPath = '';
  const sourceFolderId = found.sourceId ? sourceById.value.get(found.sourceId)?.folderId : null;
  const directFolderId = found.folderId || (inQspaceFolder.value ? props.activeFolderId : null) || sourceFolderId || null;

  if (directFolderId) {
    const resolved = resolveFolderOptionPath(directFolderId);
    if (resolved) folderPath = resolved;
  }
  if (!folderPath && inQspaceFolder.value && folderTrail.value.length > 0) {
    const rootCrumb = folderTrail.value[0]!;
    const rootBase = resolveFolderOptionPath(rootCrumb.id) || rootCrumb.name;
    const rest = folderTrail.value.slice(1).map((c) => c.name).filter(Boolean);
    folderPath = [rootBase, ...rest].filter(Boolean).join('/');
  }
  if (!folderPath && sourceFolderId) {
    folderPath = resolveFolderOptionPath(sourceFolderId) || sourceById.value.get(found.sourceId!)?.title || '';
  }

  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, '');
  const cleanName = found.name.replace(/^\/+/, '');
  return cleanFolder ? `${cleanFolder}/${cleanName}` : cleanName;
}

function onCtxProperties(entry: ExplorerContextMenuItem): void {
  const item = ctxMenu.folder?.key === entry.key ? folderAccessItem(ctxMenu.folder) : accessItemForKey(entry.key);
  if (!item) return;
  const file = item.kind === 'file' ? actionItems.value.find(found => found.key === item.key) : undefined;
  propertiesFile.value = {
    id: item.id,
    name: item.name,
    objectKind: file ? undefined : item.kind,
    sourceId: item.sourceId,
    drivePath: file ? resolveQspaceDrivePath(file) : undefined,
  };
}

function onCtxMove(entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  emit('move', entries.map((entry) => entry.key));
}

function onCtxDelete(entries: ReadonlyArray<ExplorerContextMenuItem>): void {
  emit('delete', entries.map((entry) => entry.key));
}

// ----- opening
async function open(item: SpaceFeedItem) {
  menu.value = '';
  const saved = savedItemPath(item);
  if (saved) return emit('open-path', saved);
  if (saved === null) return emit('feedback', 'error', t('savedItemClosed'));
  if (isDocument(item) && item.id) {
    emit('open', item.kind, item.id);
    return;
  }
  if (isPicture(item) || isVideo(item)) {
    const media = actionItems.value.filter((other) => other.kind === 'file' && other.via !== 'link' && (isPicture(other) || isVideo(other)));
    if (item.origin === 'qspace' && item.id) recordFileOpen('drive-file', item.id);
    emit('open-media', media.map(viewerItem), Math.max(0, media.findIndex((other) => other.key === item.key)));
    return;
  }
  if (isMarkdown(item)) {
    const ownerId = item.owner?.id ?? item.addedBy?.id ?? null;
    if (item.origin === 'qspace' && item.id && props.meId && ownerId === props.meId) {
      emit('open-drive-markdown', {
        id: item.id,
        name: item.name,
        updatedAt: item.updatedAt ?? null,
        folderId: item.folderId ?? null,
        ownerId,
        hash: item.hash ?? null,
      });
      return;
    }
    if (item.origin === 'qspace' && item.id) recordFileOpen('drive-file', item.id);
    emit('open-markdown', markdownViewerItem(item));
    return;
  }
  await download(item, true);
}

const markdownViewerItem = (item: SpaceFeedItem): MarkdownViewerItem => ({
  key: item.key,
  name: item.name,
  date: item.updatedAt,
  loadText: async () => {
    const url = item.origin === 'yandex'
      ? (await spacesApi.yandexDownload(props.spaceId, item.sourceId!, item.path!)).href
      : resolveDownloadUrl((await driveApi.getDownloadLink(item.id!)).url);
    return fetchMarkdownTextFromUrl(url, item.origin === 'yandex' ? { referrerPolicy: 'no-referrer' } : undefined);
  },
  download: () => download(item),
});

const viewerItem = (item: SpaceFeedItem): SpaceMediaViewerItem => {
  const isVid = isVideo(item);
  const isYandex = item.origin === 'yandex';
  const cleanYandexPath = item.path ? item.path.replace(/^disk:/, '') : null;
  const ownerId = item.owner?.id ?? item.addedBy?.id ?? null;
  const ownedByOther = Boolean(isYandex && props.meId && ownerId && ownerId !== props.meId);
  return {
    key: item.key,
    name: item.name,
    kind: isVid ? 'video' : 'image',
    date: item.updatedAt,
    preview: previewOf(item),
    loadFull: async () => (isYandex
      ? (await spacesApi.yandexDownload(props.spaceId, item.sourceId!, item.path!)).href
      : withInlineParam(resolveDownloadUrl((await driveApi.getDownloadLink(item.id!)).url))),
    download: () => download(item),
    fileId: item.origin === 'qspace' ? item.id : (cleanYandexPath ? `yandex:${cleanYandexPath}` : null),
    noReferrer: isYandex,
    sizeBytes: item.size ?? null,
    mimeType: item.mime ?? null,
    origin: item.origin,
    hash: item.hash ?? null,
    mediaProcessed: item.mediaProcessed,
    videoRendition: item.videoRendition,
    yandexPath: cleanYandexPath,
    ownedByOther,
    ...(isYandex && isVid && item.sourceId && item.path
      ? {
          resolveStreamFallbackUrl: async () =>
            resolveDownloadUrl((await spacesApi.yandexStreamLink(props.spaceId, item.sourceId!, item.path!)).url),
        }
      : {}),
  };
};

async function download(item: SpaceFeedItem, asOpen = false) {
  try {
    if (item.origin === 'yandex') {
      const { href } = await spacesApi.yandexDownload(props.spaceId, item.sourceId!, item.path!);
      downloadYandexLink(href, item.name);
    } else if (item.origin === 'qspace' && item.kind === 'text-document' && item.id) {
      const res = await textDocuments.getMarkdown(item.id);
      downloadMarkdownBlob(res?.markdown ?? '', safeFileName(item.name || res?.title, t('untitled')));
    } else if (item.id) {
      await downloadDriveFile(item.id, item.name);
      if (asOpen) recordFileOpen('drive-file', item.id);
    }
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('driveDownloadLinkFailed')));
  }
}

// ----- the space's menus
const closeMenu = (event: MouseEvent) => {
  const target = event.target as HTMLElement | null;
  if (!target?.closest('.folder-manager-menu, [data-space-add-menu], [data-space-info-add], [data-space-top-add], [data-space-empty], .card-menu, .card-manage')) menu.value = '';
};
const addMenuStyle = ref<Record<string, string>>({});
const teleportReady = ref(false);

function startAdd(event?: Event) {
  if (!canAdd.value) return;
  if (menu.value === 'add') {
    menu.value = '';
    return;
  }
  const anchor = (event?.currentTarget ?? event?.target) as HTMLElement | null | undefined;
  const rect = anchor?.getBoundingClientRect();
  // On a phone it is the sheet at the bottom, whatever opened it.
  addMenuStyle.value = rect && !matchesMedia(LAYOUT.dashboardPhone)
    ? {
      width: '248px',
      position: 'fixed',
      top: `${Math.round(rect.bottom + 8)}px`,
      left: `${Math.round(Math.max(12, Math.min(rect.right - 248, window.innerWidth - 260)))}px`,
      right: 'auto',
      bottom: 'auto',
    }
    : {};
  menu.value = 'add';
}
function openQspaceDialog() {
  menu.value = '';
  qspaceOpen.value = true;
}
function openYandexPicker() {
  menu.value = '';
  yandexOpen.value = true;
}
const shareDialogSpace = ref<SpaceDetails | null>(null);

function openMembers() {
  menu.value = '';
  shareDialogSpace.value = space.value;
  membersOpen.value = true;
}

function closeMembersDialog(summary?: UnifiedShareCloseSummary) {
  const current = shareDialogSpace.value;
  membersOpen.value = false;
  shareDialogSpace.value = null;
  const isTempBundle = Boolean(
    current
    && current.id !== props.spaceId
    && (current.kind === 'share_bundle' || current.unlisted),
  );
  if (isTempBundle && current && summary && !summary.hasLink && summary.grantCount === 0 && !summary.pendingCount && !summary.convertedToAlbum) {
    void spacesApi.remove(current.id).catch(() => {});
  }
}

const backCleanups: Array<() => void> = [];
function registerModalBack(isOpen: () => boolean, close: () => void): void {
  let unregister: (() => void) | null = null;
  const stop = watch(
    isOpen,
    (open) => {
      if (open) {
        if (!unregister) {
          unregister = registerBackHandler(() => {
            if (!isOpen()) return false;
            close();
            return true;
          });
        }
      } else {
        unregister?.();
        unregister = null;
      }
    },
    { immediate: true },
  );
  backCleanups.push(() => {
    stop();
    unregister?.();
    unregister = null;
  });
}

registerModalBack(() => filterMenuOpen.value, () => { filterMenuOpen.value = false; });
registerModalBack(() => yandexOpen.value, () => { yandexOpen.value = false; });
registerModalBack(() => qspaceOpen.value, () => { qspaceOpen.value = false; });
registerModalBack(() => membersOpen.value, closeMembersDialog);
registerModalBack(() => menu.value === 'add', () => { menu.value = ''; });
registerModalBack(() => Boolean(propertiesFile.value), () => { propertiesFile.value = null; });

async function addQspace(folderId: string) {
  busy.value = true;
  try {
    space.value = await spacesApi.addQspaceFolder(props.spaceId, folderId);
    qspaceDialog.value?.close();
    await load();
    void loadSpaces(true);
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  } finally {
    busy.value = false;
  }
}
async function addYandex(path: string) {
  busy.value = true;
  try {
    space.value = await spacesApi.addYandexFolder(props.spaceId, path);
    yandexPicker.value?.close();
    emit('feedback', 'success', t('spaceYandexReading'));
    readPollSince = 0;
    await load();
    void loadSpaces(true);
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  } finally {
    busy.value = false;
  }
}

async function rename() {
  menu.value = '';
  const name = (await promptDialog({ title: t('rename'), value: space.value?.name ?? '', confirmLabel: t('rename'), cancelLabel: t('cancel') }))?.trim();
  if (!name || name === space.value?.name) return;
  try {
    space.value = await spacesApi.rename(props.spaceId, name);
    void loadSpaces(true);
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  }
}

async function removeSpace() {
  menu.value = '';
  const confirmed = await confirmDialog({
    title: t('spaceDeleteTitle').replace('{name}', space.value?.name ?? ''),
    confirmLabel: t('delete'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  leaving = true;
  try {
    await spacesApi.remove(props.spaceId);
    await loadSpaces(true);
    emit('gone');
  } catch (err) {
    leaving = false;
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  }
}

async function leave() {
  menu.value = '';
  const confirmed = await confirmDialog({
    title: t('spaceLeaveTitle').replace('{name}', space.value?.name ?? ''),
    confirmLabel: t('spaceLeave'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  leaving = true;
  try {
    await spacesApi.removeMember(props.spaceId, props.meId);
    await loadSpaces(true);
    emit('gone');
  } catch (err) {
    leaving = false;
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  }
}

async function onUnifiedShareChanged() {
  if (!shareDialogSpace.value || shareDialogSpace.value.id !== props.spaceId) return;
  try {
    const fresh = await spacesApi.get(props.spaceId);
    space.value = fresh;
    shareDialogSpace.value = fresh;
    void loadSpaces(true);
  } catch {
    // Keep current details on transient fetch error
  }
}

function onSavedAsAlbum() {
  void loadSpaces(true);
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented) return;
  if (event.key === 'Enter') {
    if (
      isTableView.value
      || effectiveSelectedKeys.value.length !== 1
      || ctxMenu.open
      || membersOpen.value
      || qspaceOpen.value
      || yandexOpen.value
      || propertiesFile.value
      || filterMenuOpen.value
    ) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [data-explorer-context-menu], [data-explorer-table], .canvas-card, .subfolder-card, button, a')) {
      return;
    }
    const key = effectiveSelectedKeys.value[0]!;
    const folder = actionFolders.value.find((f) => f.key === key);
    if (folder) {
      event.preventDefault();
      enterSpaceFolder(folder);
      return;
    }
    const item = actionItems.value.find((i) => selectKeyOf(i) === key);
    if (item) {
      event.preventDefault();
      void open(item);
    }
    return;
  }
  if (event.key !== 'Escape') return;
  if (
    ctxMenu.open
    || membersOpen.value
    || qspaceOpen.value
    || yandexOpen.value
    || propertiesFile.value
    || filterMenuOpen.value
    || (typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"], .modal-backdrop, .drive-properties-backdrop, [data-s2-popover]')))
  ) {
    return;
  }
  if (menu.value) {
    menu.value = '';
    event.preventDefault();
    return;
  }
  if (props.query?.trim()) return;
  if (effectiveSelectedKeys.value.length > 0) {
    onTableSelection([]);
    event.preventDefault();
  }
}

onMounted(() => {
  teleportReady.value = Boolean(document.querySelector('.app-layout.dashboard-view'));
  document.addEventListener('click', closeMenu);
  window.addEventListener('keydown', onWindowKeydown);
  void loadYandexStatus();
  const current = loadId + 1;
  void load().then(() => {
    if (leaving || loadId !== current || !space.value) return;
    if (inQspaceFolder.value && props.activeFolderId) void loadQspaceFolder(props.activeFolderId);
    else if (inYandexFolder.value && props.activeYandexSourceId) {
      void loadYandexFolder(props.activeYandexSourceId, props.activeYandexSubpath ?? '');
    }
  });
});
onBeforeUnmount(() => {
  emit('facets', null);
  treeSeq += 1;
  loadId += 1;
  folderLoadSeq += 1;
  for (const cleanup of backCleanups) cleanup();
  document.removeEventListener('click', closeMenu);
  window.removeEventListener('keydown', onWindowKeydown);
  if (previewTimer) clearTimeout(previewTimer);
  if (readPoll) clearTimeout(readPoll);
  emit('items', []);
  emit('space', null);
});

function toggleFilters(): void {
  filterMenuOpen.value = !filterMenuOpen.value;
}

function canRemoveKeysFromAlbum(keys: readonly string[]): boolean {
  if (!canAdd.value || !keys.length) return false;
  const keySet = new Set(keys);
  const matchingFolders = actionFolders.value.filter((f) => keySet.has(f.key) && canTakeOutFolder(f));
  if (matchingFolders.length) return true;
  const matchingItems = removable(actionItems.value.filter((it) => keySet.has(it.key)));
  return matchingItems.some((it) => (
    (!it.sourceId && it.origin === 'qspace' && Boolean(it.id))
    || (it.origin === 'yandex' && (!it.sourceId || !rootSourceIds.value.has(it.sourceId)) && Boolean(it.path))
  ));
}

async function removeKeysFromAlbum(keys: readonly string[]): Promise<void> {
  if (!canAdd.value || !keys.length) return;
  const keySet = new Set(keys);
  const matchingFolders = actionFolders.value.filter((f) => keySet.has(f.key) && canTakeOutFolder(f));
  const matchingItems = removable(actionItems.value.filter((it) => keySet.has(it.key)));
  const fileIds = matchingItems
    .filter((it) => !it.sourceId && it.origin === 'qspace' && it.kind === 'file' && Boolean(it.id))
    .map((it) => it.id!);
  const yandexPaths = matchingItems
    .filter((it) => it.origin === 'yandex' && (!it.sourceId || !rootSourceIds.value.has(it.sourceId)) && Boolean(it.path))
    .map((it) => it.path!);
  const resources = matchingItems
    .filter((it) => !it.sourceId && it.origin === 'qspace' && it.kind !== 'file' && Boolean(it.id))
    .map((it) => ({ kind: it.kind, id: it.id! }));
  if (!matchingFolders.length && !fileIds.length && !yandexPaths.length && !resources.length) return;
  try {
    for (const folder of matchingFolders) {
      if (folder.source) {
        await spacesApi.removeSource(props.spaceId, folder.source.id);
      }
    }
    if (fileIds.length || yandexPaths.length || resources.length) {
      if (!yandexPaths.length && !resources.length) {
        await spacesApi.removeItems(props.spaceId, fileIds);
      } else {
        await spacesApi.removeItems(props.spaceId, {
          ...(fileIds.length ? { fileIds } : {}),
          ...(yandexPaths.length ? { yandexPaths } : {}),
          ...(resources.length ? { resources } : {}),
        });
      }
    }
    onTableSelection([]);
    await reload();
    void loadSpaces(true);
  } catch (err) {
    emit('feedback', 'error', errorText(err, t('spaceActionFailed')));
  }
}

defineExpose({
  accessItemForKey,
  reload,
  startAdd,
  /** Leaves only what one person added; the chip above the feed takes it off. */
  showPerson: (id: string) => { if (!facetSel.addedBy.includes(id)) toggleFacet('addedBy', id); },
  openMembers,
  rename,
  removeSpace,
  leave,
  space,
  countLabel,
  canAdd,
  filterMenuOpen,
  activeFilterCount,
  toggleFilters,
  navigateUp,
  currentFolderName,
  canRemoveKeysFromAlbum,
  removeKeysFromAlbum,
});
</script>

<style scoped>
.space-add-menu { box-sizing: border-box; padding: 6px; }
.space-add-item { display: flex; align-items: center; gap: 10px; font: inherit; font-size: 13px; white-space: nowrap; }
.space-add-item > svg { flex: none; color: var(--ui-text-secondary); }
@media (pointer: coarse) {
  .space-add-item { min-height: 46px; }
}
.space-tile-meta {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.space-active-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 12px;
}
.space-filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 26px;
  padding: 2px 10px;
  border: 1px solid var(--ui-glass-accent-border, var(--ui-border));
  border-radius: 999px;
  background: var(--ui-glass-accent-bg, var(--ui-surface-subtle));
  color: var(--ui-glass-accent-text, var(--ui-text));
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.space-filter-reset {
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  padding: 2px 6px;
}
.space-filter-reset:hover {
  color: var(--ui-text);
  text-decoration: underline;
}
@media (pointer: coarse) {
  .space-filter-chip,
  .space-filter-reset {
    min-height: 44px;
  }
}
.space-loading-rest {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--ui-text-muted);
}
.space-feed-groups {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
}
.space-group-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  margin: 0 0 8px;
  padding: 0 10px;
}
.space-group-title {
  color: var(--ui-text);
  font-size: 16px;
  font-weight: 700;
}
.space-group-count {
  color: var(--ui-text-muted);
  font-size: 12.5px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.space-filter-modal-only :deep(.space-filter-trigger) {
  display: none;
}
.space-breadcrumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-bottom: 12px;
  padding: 2px 2px 6px;
  font-size: 13px;
  color: var(--ui-muted, var(--ui-text-muted));
}
.space-crumb-btn {
  border: 0;
  background: transparent;
  color: var(--ui-muted, var(--ui-text-muted));
  font: inherit;
  font-weight: 500;
  padding: 3px 7px;
  border-radius: 7px;
  cursor: pointer;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.space-crumb-btn:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  color: var(--ui-text);
}
.space-crumb-current {
  color: var(--ui-text);
  font-weight: 600;
  padding: 3px 7px;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.space-crumb-sep {
  flex: none;
  opacity: 0.55;
}
.space-count-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text-secondary, var(--ui-text));
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  flex: none;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.space-count-btn:hover,
.space-count-btn:focus-visible {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  border-color: var(--ui-glass-accent-border, var(--color-brands));
  color: var(--ui-glass-accent-text, var(--color-brands));
  outline: none;
}
.space-share-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border-radius: 9px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  box-shadow: var(--ui-glass-inset-highlight, none);
  color: var(--ui-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.space-share-btn:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  border-color: var(--ui-glass-accent-border, var(--color-brands));
  color: var(--ui-glass-accent-text, var(--color-brands));
}
@media (hover: hover) and (pointer: fine) {
  .subfolder-card:not(:hover):not(:focus-within) .subfolder-card-menu {
    opacity: 0;
  }
}
@media (max-width: 768px), (pointer: coarse) {
  .subfolder-card,
  .canvas-card {
    -webkit-touch-callout: none;
    user-select: none;
  }
  .subfolder-card-menu,
  .canvas-card .card-manage {
    opacity: 1;
  }
}
</style>
