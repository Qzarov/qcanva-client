<template>
  <div ref="pageRef" class="text-doc-page" :class="{ 'is-topbar-hidden': isTopbarHidden }" @scroll.passive="onPageScroll">
    <ResourceLoader v-if="loading" />
    <AccessGate
      v-else-if="accessDenied"
      resource-type="text-document"
      :password-access-enabled="gatePasswordAccessEnabled"
      :checking-password="checkingResourcePassword"
      :requesting-access="requestingAccess"
      :access-request-sent="accessRequestSent"
      @submit-password="loginWithDocumentPassword"
      @request-access="requestDocumentAccess"
    />

    <template v-else>
      <WinterSnowfall
        v-if="winterVisible"
        editor
        document-edges
        :style="{ left: outlineIsDesktop && outlinePanelOpen && !(isFileMode && fileLoadError) ? outlineWidth + 'px' : undefined }"
      />
      <!--
        Title used to live here as an input/span; it's now the page's own
        first element (see .text-doc-title-block inside .text-doc-paper
        below) so the header holds only chrome, never document content -
        matching Notion's own split between "page title" and "app bar".
      -->
      <div
        v-if="isTopbarHidden"
        class="text-doc-headroom-sensor"
        data-text-doc-headroom-sensor
        aria-hidden="true"
        @mouseenter="revealTopbarOnEdgeHover"
      />
      <header
        class="text-doc-topbar"
        :class="{ 'is-hidden': isTopbarHidden }"
        :data-topbar-hidden="isTopbarHidden ? 'true' : undefined"
        @mouseenter="topbarHovering = true"
        @mouseleave="topbarHovering = false"
        @focusin="topbarFocusWithin = true"
        @focusout="onTopbarFocusOut"
      >
        <BackButton :to="backTarget.to" :label="backTarget.label" />
        <div class="text-doc-topbar-actions">
          <!-- Outline: first action after Back, visible on mobile/tablet where there is no sidebar -->
          <button
            v-if="!outlineIsDesktop && viewMode === 'editor' && !(isFileMode && fileLoadError)"
            type="button"
            class="btn-ghost text-doc-outline-btn"
            :class="{ active: outlinePanelOpen }"
            :title="outlineLabels.toggle"
            :aria-label="outlineLabels.toggle"
            :aria-pressed="outlinePanelOpen"
            @click="toggleOutlinePanel"
          ><ListTree :size="17" aria-hidden="true" /></button>
          <button
            v-if="canEditContent && viewMode === 'editor'"
            type="button"
            class="btn-ghost text-doc-undo-btn"
            :disabled="!canUndo"
            :title="t('undo')"
            :aria-label="t('undo')"
            @click="undoEdit"
          ><Undo2 :size="17" aria-hidden="true" /></button>
          <button
            v-if="canEditContent && viewMode === 'editor'"
            type="button"
            class="btn-ghost text-doc-redo-btn"
            :disabled="!canRedo"
            :title="t('redo')"
            :aria-label="t('redo')"
            @click="redoEdit"
          ><Redo2 :size="17" aria-hidden="true" /></button>
          <div v-if="!(isFileMode && !fileSource)" class="text-doc-mode-toggle" role="group" :aria-label="t('textDocModeGroupAria')">
            <button
              type="button"
              class="text-doc-mode-btn"
              :class="{ active: viewMode === 'editor' }"
              :disabled="sourceSaving"
              :title="t('textDocModeEditor')"
              :aria-label="t('textDocModeEditor')"
              :aria-pressed="viewMode === 'editor'"
              data-text-doc-mode="editor"
              @click="setViewMode('editor')"
            >
              <FileText :size="15" aria-hidden="true" />
              <span class="text-doc-mode-label">{{ t('textDocModeEditor') }}</span>
            </button>
            <button
              type="button"
              class="text-doc-mode-btn"
              :class="{ active: viewMode === 'source' }"
              :disabled="sourceSaving"
              :title="t('textDocModeSource')"
              :aria-label="t('textDocModeSource')"
              :aria-pressed="viewMode === 'source'"
              data-text-doc-mode="source"
              @click="setViewMode('source')"
            >
              <Code2 :size="15" aria-hidden="true" />
              <span class="text-doc-mode-label">{{ t('textDocModeSource') }}</span>
            </button>
          </div>
          <button
            v-if="canEditSource && viewMode === 'source'"
            type="button"
            class="btn-primary btn-sm text-doc-source-save-btn"
            :disabled="sourceLoading || Boolean(sourceLoadError) || sourceSaving || !isSourceDirty"
            :title="t('save')"
            :aria-label="t('save')"
            data-text-doc-source-save
            @click="() => saveMarkdownSource()"
          >
            <Save :size="15" aria-hidden="true" />
            <span class="text-doc-source-save-label">{{ t('save') }}</span>
          </button>
          <button
            v-if="canImportFile && !fileLoadError"
            type="button"
            class="btn-ghost btn-sm text-doc-file-action-btn"
            :disabled="loading || Boolean(fileLoadError) || fileConverting || sourceSaving"
            :title="t('markdownImportToQspaceHint')"
            :aria-label="t('markdownImportToQspace')"
            data-text-doc-file-import
            @click="onImportFileAsDocument"
          >
            <FileText :size="15" aria-hidden="true" />
            <span class="text-doc-file-action-label">{{ t('markdownImportToQspace') }}</span>
          </button>
          <TextDocumentExportMenu
            v-if="showDocumentExport"
            :busy="exportingMarkdown || exportingDocument"
            @markdown="onFileDownload"
            @export="exportDocument"
          />
          <button
            v-else-if="!isFileMode || Boolean(fileSource)"
            type="button"
            class="btn-ghost text-doc-download-btn"
            :title="!showMarkdownExport ? t('download') : t('exportMarkdown')"
            :aria-label="!showMarkdownExport ? t('download') : t('exportMarkdown')"
            :disabled="exportingMarkdown"
            :class="{ 'text-doc-export-md': showMarkdownExport }"
            data-text-doc-file-download
            @click="onFileDownload"
          >
            <Download :size="17" aria-hidden="true" />
            <span v-if="showMarkdownExport" aria-hidden="true">.md</span>
          </button>
          <!-- Fullscreen width (web only): drops the 920px reading cap so the
               document fills the space beside the outline panel - or the whole
               width when the panel is hidden. Icon-only with a tooltip. -->
          <button
            v-if="outlineIsDesktop && !(isFileMode && fileLoadError)"
            type="button"
            class="btn-ghost text-doc-fullscreen-btn"
            :class="{ active: fullscreenDoc }"
            :title="fullscreenDoc ? t('docFullscreenExit') : t('docFullscreen')"
            :aria-label="fullscreenDoc ? t('docFullscreenExit') : t('docFullscreen')"
            :aria-pressed="fullscreenDoc"
            @click="fullscreenDoc = !fullscreenDoc"
          ><Minimize2 v-if="fullscreenDoc" :size="17" aria-hidden="true" /><Maximize2 v-else :size="17" aria-hidden="true" /></button>
          <button v-if="!isFileMode && role === 'owner'" class="btn-ghost btn-sm text-doc-access-btn" @click="showShare = !showShare">{{ t('share') }}</button>
          <button v-if="!isFileMode" class="btn-ghost btn-sm text-doc-history-btn" @click="toggleHistory">{{ t('history') }}</button>
          <button
            v-if="!isFileMode && canEditContent && viewMode === 'editor'"
            type="button"
            class="text-doc-sync"
            :class="`text-doc-sync-${syncStatus.kind}`"
            :title="syncStatusTitle"
            :aria-label="syncStatusTitle"
            @click="showSyncStatusHint"
          >{{ syncStatus.label }}</button>
          <AccountMenu v-if="currentUser" :show-plugins="false" />
          <router-link v-else :to="{ path: '/login', query: { redirect: route.fullPath } }" class="btn-ghost btn-sm">{{ t('login') }}</router-link>
          <TextDocumentMobileMenu
            v-if="!isFileMode || Boolean(fileSource)"
            :open="docMenuOpen"
            :style="docMenuStyle"
            :is-owner="!isFileMode && role === 'owner'"
            :file-mode="isFileMode"
            :can-download="!isFileMode || Boolean(fileSource)"
            :can-import="canImportFile"
            :downloading="exportingMarkdown || exportingDocument"
            :show-document-export="showDocumentExport"
            @export="exportDocument"
            @toggle="toggleDocMenu"
            @close="closeDocMenu"
            @share="openAccessFromDocMenu"
            @history="openHistoryFromDocMenu"
            @copy-link="copyDocumentLinkFromDocMenu"
            @download-file="downloadFileFromDocMenu"
            @import-file="importFileFromDocMenu"
          />
        </div>
      </header>
      <div v-if="!isFileMode && cacheStatus" class="resource-cache-status" :class="`resource-cache-status-${cacheStatus.kind}`">{{ cacheStatus.text }}</div>

      <UnifiedSharePanel
        v-if="!isFileMode && role === 'owner'"
        :open="showShare"
        target-type="text-document"
        :target-id="resolvedId"
        :title="title || t('shareDocumentTitle')"
        @changed="(next) => { slug = next.link?.slug ?? null; }"
        @feedback="(_kind, msg) => showToast(msg)"
        @close="closeShare"
      />

      <TextDocumentHistoryPanel
        v-if="!isFileMode"
        :open="showHistory"
        :loading="historyLoading"
        :items="historyItems"
        :selected="selectedHistory"
        :can-edit="canEditContent"
        :restoring="restoringHistory"
        :labels="historyLabels"
        @close="closeHistory"
        @select="openHistoryEntry"
        @restore="restoreSelectedHistory"
      />

      <!-- CAPACITY. Chrome in the app's themed --ui-* palette, never the
           fixed paper palette; nothing here reaches the Yjs document. It
           appears at the warning threshold and stays up
           while the document is at or over the ceiling - including for a
           document that arrived over it, where the honest thing to offer is
           both a new page and the fact that deleting blocks works. -->
      <div
        v-if="!isFileMode && viewMode === 'editor' && canEditContent && capacityNotice"
        class="text-doc-capacity"
        :class="`text-doc-capacity-${capacityNotice.level}`"
        data-capacity-notice
        role="status"
        :aria-live="capacityNotice.level === 'full' ? 'assertive' : 'polite'"
      >
        <span class="text-doc-capacity-icon" v-html="capacityIcon" aria-hidden="true"></span>
        <span class="text-doc-capacity-text">{{ capacityNotice.text }}</span>
        <span class="text-doc-capacity-count" data-capacity-count :title="t('capacityBlocksTitle')">
          {{ blockCount }} / {{ capacityLimit }}
        </span>
        <button
          class="text-doc-capacity-btn"
          type="button"
          data-capacity-continue
          :disabled="continuingPage"
          @click="continueInNewPage"
        >
          <span class="text-doc-capacity-btn-icon" v-html="continuePageIcon" aria-hidden="true"></span>
          <span>{{ continuingPage ? t('capacityContinuing') : t('capacityContinue') }}</span>
        </button>
      </div>

      <input
        ref="imageInput"
        type="file"
        accept="image/*"
        multiple
        style="display:none"
        @change="onImageSelected"
      />

      <!--
        OUTLINE PANEL (auto-generated, separate from the manually-inserted
        `tableOfContents` block below). Desktop: a persistent sidebar
        alongside .text-doc-editor-shell, in a shared flex row so the shell
        re-centers itself in whatever space remains (see .text-doc-body's own
        CSS comment). Mobile/narrow: no sidebar at all - see the Teleported
        drawer variant further down, opened by the header button instead.
      -->
      <div ref="docBodyRef" class="text-doc-body">
        <TextDocumentOutline
          v-if="!(isFileMode && fileLoadError)"
          :is-desktop="outlineIsDesktop && viewMode === 'editor'"
          :panel-open="outlinePanelOpen"
          :mobile-open="outlineMobileOpen && viewMode === 'editor'"
          :resizing="outlineResizing"
          :width="outlineWidth"
          :labels="outlineLabels"
          :entries="outlineEntries"
          :visible-rows="outlineVisibleRows"
          :collapsed-sections="outlineCollapsedSections"
          :active-heading-id="activeOutlineHeadingId"
          :all-sections-collapsed="allOutlineSectionsCollapsed"
          :has-collapsible="hasCollapsibleOutline"
          @toggle-panel="toggleOutlinePanel"
          @close-mobile="closeOutlineMobile"
          @navigate="navigateFromOutline"
          @toggle-section="toggleOutlineSection"
          @toggle-all="toggleAllOutlineSections"
          @start-resize="startOutlineResize"
          @reset-width="resetOutlineWidth"
          @outline-link-hover="onOutlineLinkHover"
        />

      <main ref="docShellRef" class="text-doc-editor-shell" :class="{ 'text-doc-editor-shell--full': fullscreenDoc }">
        <article
          ref="docPaperRef"
          class="text-doc-paper"
          :class="{ readonly: !canEditContent, 'text-doc-paper--source': viewMode === 'source' }"
          @click="focusEditor($event)"
          @paste="onEditorPaste"
          @drop="onEditorDrop"
          @dragover.prevent
        >
          <!--
            TITLE AS THE PAGE'S FIRST ELEMENT (front task: title placement).
            Deliberately NOT a ProseMirror node: `title` stays a plain document
            field (see load()/saveTitle()), exactly as it already was in the
            header, so Dashboard/Recent/search - all of which read the
            document's `title` column, never editor content - keep working
            unchanged, and it never enters the Yjs doc (no CRDT conflict
            handling needed for it). @click.stop keeps a tap here from also
            reaching the paper's own focusEditor($event) handler, which would
            otherwise immediately steal focus back into the editor.
          -->
          <UiTextarea
            v-if="canEditContent"
            ref="titleTextareaRef"
            v-model="title"
            textarea-class="text-doc-title-page-input"
            :rows="1"
            :placeholder="t('untitled')"
            :aria-label="t('documentTitle')"
            @blur="saveTitle"
            @keydown.enter.prevent="focusEditorStart"
            @click.stop
          />
          <h1 v-else-if="!(isFileMode && !fileSource)" class="text-doc-title-page-readonly" @click.stop>{{ title || t('untitledDocument') }}</h1>

          <div v-if="isFileMode && fileLoadError" class="text-doc-source-error" role="alert" data-text-doc-file-error @click.stop>
            <p class="text-doc-source-error-text">{{ fileLoadError }}</p>
            <div class="text-doc-source-error-actions">
              <button v-if="fileSource" type="button" class="btn-ghost btn-sm" data-text-doc-file-retry @click="() => load()">
                {{ t('retry') }}
              </button>
              <button v-if="fileSource" type="button" class="btn-ghost btn-sm" data-text-doc-file-error-download @click="onFileDownload">
                {{ t('download') }}
              </button>
              <router-link :to="backTarget.to" class="btn-ghost btn-sm" data-text-doc-file-back>
                {{ backTarget.label }}
              </router-link>
            </div>
          </div>

          <template v-else>
          <div v-if="viewMode === 'source'" class="text-doc-source-pane" data-text-doc-source-pane @click.stop>
            <div v-if="sourceSaveConflict" class="text-doc-source-conflict" role="alert" data-text-doc-source-conflict>
              <div class="text-doc-source-conflict-head">
                <AlertTriangle :size="16" aria-hidden="true" />
                <strong>{{ t('textDocSourceConflictTitle') }}</strong>
              </div>
              <p class="text-doc-source-conflict-body">{{ t('textDocSourceConflictBody') }}</p>
              <div class="text-doc-source-conflict-actions">
                <button
                  type="button"
                  class="btn-ghost btn-sm text-doc-source-conflict-btn"
                  :disabled="sourceLoading || sourceSaving"
                  data-text-doc-source-conflict-reload
                  @click="onSourceConflictReload"
                >
                  <RotateCcw :size="14" aria-hidden="true" />
                  <span>{{ t('textDocSourceConflictReload') }}</span>
                </button>
                <button
                  type="button"
                  class="btn-primary btn-sm text-doc-source-conflict-btn"
                  :disabled="sourceLoading || sourceSaving"
                  data-text-doc-source-conflict-overwrite
                  @click="onSourceConflictOverwrite"
                >
                  <Save :size="14" aria-hidden="true" />
                  <span>{{ t('textDocSourceConflictOverwrite') }}</span>
                </button>
              </div>
            </div>

            <p v-if="sourceActionError" class="text-doc-source-alert" role="alert" data-text-doc-source-action-error>
              {{ sourceActionError }}
            </p>

            <div v-if="sourceLoading && !sourceHasLoaded" class="text-doc-source-status" data-text-doc-source-loading>
              {{ t('loadingDots') }}
            </div>

            <div v-else-if="sourceLoadError && !sourceHasLoaded" class="text-doc-source-error" role="alert" data-text-doc-source-error>
              <p class="text-doc-source-error-text">{{ sourceLoadError }}</p>
              <div class="text-doc-source-error-actions">
                <button type="button" class="btn-ghost btn-sm" data-text-doc-source-retry @click="() => loadMarkdownSource()">
                  {{ t('retry') }}
                </button>
              </div>
            </div>

            <template v-else>
              <div v-if="!canEditSource" class="text-doc-source-readonly-hint" data-text-doc-source-readonly>
                {{ t('textDocSourceReadOnlyHint') }}
              </div>
              <textarea
                ref="sourceTextareaRef"
                v-model="sourceDraftContent"
                class="text-doc-source-editor"
                :readonly="!canEditSource"
                :aria-label="t('textDocSourceAria')"
                spellcheck="false"
                data-text-doc-source-input
              ></textarea>
            </template>
          </div>

          <div v-show="viewMode === 'editor'" class="text-doc-editor-pane">
            <EditorContent v-if="editor" :editor="editor" />
            <!-- LIST NESTING on a phone (list-indent.ts): no Tab on an on-screen
                 keyboard, so the left gutter beside the caret's list item holds
                 "→" (one level in, what Tab does) and, from the second level on,
                 "←" (one level out, Shift+Tab). In the gutter column of the "+",
                 never over the text. @pointerdown.prevent keeps the caret and
                 the keyboard where they are. -->
            <Transition name="text-doc-list-arrows">
              <div
                v-if="listArrows"
                class="text-doc-list-arrows"
                :style="{ top: listArrows.top + 'px', left: listArrows.left + 'px' }"
                data-list-arrows
                @click.stop
              >
                <button
                  v-if="listArrows.level >= 2"
                  type="button"
                  class="text-doc-list-arrow"
                  data-list-move="outdent"
                  :title="t('listOutdent')"
                  :aria-label="t('listOutdent')"
                  @pointerdown.prevent
                  @click="listMove(-1)"
                ><ArrowLeft :size="18" aria-hidden="true" /></button>
                <button
                  type="button"
                  class="text-doc-list-arrow"
                  data-list-move="indent"
                  :title="t('listIndent')"
                  :aria-label="t('listIndent')"
                  :disabled="!listArrows.canIndent"
                  @pointerdown.prevent
                  @click="listMove(1)"
                ><ArrowRight :size="18" aria-hidden="true" /></button>
              </div>
            </Transition>
          </div>
          </template>
        </article>

        <!--
          BACKLINKS (front task 10). Chrome at the end of the document, not
          document content - lives in .text-doc-editor-shell's column like
          .text-doc-paper, but outside the paper itself, on the app's themed
          --ui-* palette. Renders only once the fetch has resolved (never a
          flash of "no backlinks" before it has), and shows nothing at all
          when the target document simply is not read yet - see load().

          Two deliberate choices, not left to guesswork:
          - Zero backlinks: a persistent empty line under a persistent
            heading, not a hidden block. Hiding the whole section would make
            "never mentioned" and "mentioned a moment ago, not indexed yet"
            (ruling R1) look identical - nothing at all - which is exactly
            the "user reads it as a bug" case R1 warns about.
          - The refresh-delay IS said in the UI: a small caption under the
            heading, always shown (not only in the empty state, since R1's
            lag applies to an addition on a document that already has other
            backlinks too), rather than repeated per item or left unsaid.
        -->
        <TextDocumentBacklinks
          v-if="!isFileMode"
          v-show="viewMode === 'editor'"
          :loaded="backlinksLoaded"
          :expanded="backlinksExpanded"
          :items="backlinks"
          :backlinks-icon="backlinksIcon"
          :mention-document-icon="mentionDocumentIcon"
          @toggle="toggleBacklinksExpanded"
          @open="onBacklinkClick"
        />
      </main>
      </div>

      <!--
        The access-request dialog (ruling R3): one component for both an
        inaccessible mention click (mention-node.ts) and an inaccessible
        backlink click (onBacklinkClick below) - both funnel into the same
        `pendingMentionAccessRequest` seam. R4: title and role only, no
        owner - see AccessRequestDialog.vue.
      -->
      <AccessRequestDialog
        v-if="!isFileMode && pendingMentionAccessRequest"
        resource-type="text-document"
        :resource-id="pendingMentionAccessRequest.id"
        :title="pendingMentionAccessRequest.label"
        @close="pendingMentionAccessRequest = null"
      />

      <!-- The selection bubble. Chrome in the app's themed --ui-* palette,
           like the toolbar; nothing here reaches the Yjs document. -->
      <TextDocumentBubbleMenu
        v-if="!isFileMode && editor && canEditContent"
        :editor="editor"
        :should-show="bubbleShouldShow"
        :tippy-options="bubbleTippyOptions"
        :link-editor-open="linkEditorOpen"
        :link-input="linkInput"
        :mark-buttons="bubbleMarkButtons"
        :link-icon="linkIcon"
        :unlink-icon="unlinkIcon"
        @apply-mark="applyBubbleMark"
        @open-link-editor="openLinkEditor"
        @remove-link="removeLink"
        @apply-link="applyLink"
        @close-link-editor="closeLinkEditor"
        @update:link-input="linkInput = $event"
      />

      <!--
        TABLE CONTROLS (front task 15). A second BubbleMenu instance, tiptap's
        own officially-supported pattern for a context-sensitive toolbar - no
        new positioning code, and it works the same on desktop and mobile
        (shown whenever the cursor is anywhere inside a table, not tied to a
        text selection like the formatting bubble above). Every button is a
        direct call into the table extension's own commands; nothing here
        touches the schema or the selection model itself.
      -->
      <BubbleMenu
        v-if="!isFileMode && editor && canEditContent"
        class="text-doc-table-menu"
        :editor="editor"
        :should-show="tableMenuShouldShow"
        :tippy-options="{ duration: 100, placement: 'top', getReferenceClientRect: tableMenuGetReferenceClientRect }"
      >
        <button type="button" class="text-doc-table-btn" :title="t('tableAddRow')" :aria-label="t('tableAddRow')" @click="tableAddRow"><Rows3 :size="15" aria-hidden="true" /></button>
        <button type="button" class="text-doc-table-btn" :title="t('tableAddColumn')" :aria-label="t('tableAddColumn')" @click="tableAddColumn"><Columns3 :size="15" aria-hidden="true" /></button>
        <span class="text-doc-table-menu-sep" aria-hidden="true"></span>
        <button type="button" class="text-doc-table-btn" data-table-move="row-up" :title="t('tableMoveRowUp')" :aria-label="t('tableMoveRowUp')" :disabled="!tableCanMove.rowUp" @click="tableMove('row', -1)"><ArrowUp :size="15" aria-hidden="true" /></button>
        <button type="button" class="text-doc-table-btn" data-table-move="row-down" :title="t('tableMoveRowDown')" :aria-label="t('tableMoveRowDown')" :disabled="!tableCanMove.rowDown" @click="tableMove('row', 1)"><ArrowDown :size="15" aria-hidden="true" /></button>
        <button type="button" class="text-doc-table-btn" data-table-move="column-left" :title="t('tableMoveColumnLeft')" :aria-label="t('tableMoveColumnLeft')" :disabled="!tableCanMove.columnLeft" @click="tableMove('column', -1)"><ArrowLeft :size="15" aria-hidden="true" /></button>
        <button type="button" class="text-doc-table-btn" data-table-move="column-right" :title="t('tableMoveColumnRight')" :aria-label="t('tableMoveColumnRight')" :disabled="!tableCanMove.columnRight" @click="tableMove('column', 1)"><ArrowRight :size="15" aria-hidden="true" /></button>
        <span class="text-doc-table-menu-sep" aria-hidden="true"></span>
        <button type="button" class="text-doc-table-btn text-doc-table-btn-danger" :title="t('tableDeleteRow')" :aria-label="t('tableDeleteRow')" @click="tableDeleteRow"><Rows3 :size="15" aria-hidden="true" /></button>
        <button type="button" class="text-doc-table-btn text-doc-table-btn-danger" :title="t('tableDeleteColumn')" :aria-label="t('tableDeleteColumn')" @click="tableDeleteColumn"><Columns3 :size="15" aria-hidden="true" /></button>
        <button type="button" class="text-doc-table-btn text-doc-table-btn-danger" :title="t('tableDelete')" :aria-label="t('tableDelete')" @click="tableDeleteTable"><Trash2 :size="15" aria-hidden="true" /></button>
      </BubbleMenu>

      <!-- Mobile link editor: a bottom sheet pinned to the visual viewport
           instead of the desktop's in-place bubble form. Anchoring here to
           the visual viewport (rather than depending on the browser's own
           "scroll the focused element into view" behavior once the input
           below is focused and the keyboard opens) is what avoids the
           scroll-jump: an element already pinned to the viewport bottom
           never needs scroll-adjusting, wherever the original selection was. -->
      <Teleport to="body">
        <div v-if="linkEditorOpen" class="text-doc-link-sheet-backdrop" @click="closeLinkEditor"></div>
        <div
          v-if="linkEditorOpen"
          class="text-doc-link-sheet"
          :style="{ bottom: keyboardInset + 'px' }"
          role="dialog"
          :aria-label="t('linkAdd')"
        >
          <div class="text-doc-link-sheet-title">{{ t('linkAdd') }}</div>
          <form class="text-doc-link-sheet-form" @submit.prevent="applyLink">
            <UiInput
              v-model="linkInput"
              input-class="text-doc-link-sheet-input"
              :placeholder="t('linkUrl')"
              :aria-label="t('linkUrl')"
              spellcheck="false"
              autocapitalize="off"
              autocomplete="off"
              autofocus
              @keydown.esc.prevent="closeLinkEditor"
            />
            <div class="text-doc-link-sheet-actions">
              <button
                v-if="linkEditorHadLink"
                type="button"
                class="btn-ghost btn-sm"
                @click="removeLink"
              >{{ t('linkRemove') }}</button>
              <button type="submit" class="btn-primary btn-sm text-doc-link-sheet-apply">{{ t('linkApply') }}</button>
            </div>
          </form>
        </div>
      </Teleport>

      <!-- The slash menu. Chrome, not document content: it lives in the app's
           themed --ui-* palette (like the toolbar), never in the fixed paper
           palette, and nothing here reaches the Yjs document. -->
      <TextDocumentSlashMenu
        v-if="!isFileMode"
        :open="slashOpen"
        :items="slashItems"
        :active-index="slashIndex"
        :style="slashMenuStyle"
        @select="selectSlashItem"
        @cancel="cancelSlashMenu"
        @hover="(index) => { slashIndex = index; }"
      />

      <!-- The @-mention picker. Same chrome rule as the slash menu above:
           lives in the app's themed --ui-* palette, nothing here reaches the
           Yjs document until an item is chosen. -->
      <TextDocumentMentionMenu
        v-if="!isFileMode"
        :open="mentionOpen"
        :items="mentionItems"
        :active-index="mentionIndex"
        :style="mentionMenuStyle"
        :document-icon="mentionDocumentIcon"
        :heading-icon="mentionHeadingIcon"
        :create-icon="mentionCreateIcon"
        @select="selectMentionItem"
        @hover="(index) => { mentionIndex = index; }"
      />

      <!--
        LINK TAP/CLICK ACTIONS (front task 4/5). One popover for both
        platforms - see editorProps.handleClick above for why. The backdrop
        is the same invisible-hit-target-plus-Escape-listener primitive as
        the Share sheet (front task 6): a plain click anywhere outside the
        popover closes it, Escape closes it from anywhere on the page.
      -->
      <div v-if="linkActionOpen" class="text-doc-link-action-backdrop" @click="closeLinkActionMenu"></div>
      <div
        v-if="linkActionOpen"
        ref="linkActionMenuEl"
        class="text-doc-link-action-menu"
        :style="linkActionMenuStyle"
        role="menu"
        :aria-label="t('linkAdd')"
        @click.stop
      >
        <!-- One row, like the formatting bubble: where the link goes, then
             icon actions (names in tooltips / for screen readers). -->
        <Link2 :size="15" class="text-doc-link-action-icon" aria-hidden="true" />
        <span class="text-doc-link-action-url" :title="linkActionHref">{{ linkActionHref }}</span>
        <span class="text-doc-link-action-sep" aria-hidden="true"></span>
        <div class="text-doc-link-action-buttons">
          <button type="button" class="text-doc-link-action-btn" data-link-action="copy" :title="t('linkCopy')" :aria-label="t('linkCopy')" @click="copyLinkActionHref"><Copy :size="15" aria-hidden="true" /></button>
          <button type="button" class="text-doc-link-action-btn" data-link-action="edit" :title="t('linkEdit')" :aria-label="t('linkEdit')" @click="editLinkAction"><Pencil :size="15" aria-hidden="true" /></button>
          <button type="button" class="text-doc-link-action-btn" data-link-action="remove" :title="t('linkRemove')" :aria-label="t('linkRemove')" @click="removeLinkAction"><Unlink :size="15" aria-hidden="true" /></button>
          <button type="button" class="text-doc-link-action-btn text-doc-link-action-open" data-link-action="open" :title="t('linkOpen')" :aria-label="t('linkOpen')" @click="openLinkActionHref"><ExternalLink :size="15" aria-hidden="true" /></button>
        </div>
      </div>
    </template>
  </div>
</template>

<script lang="ts">
import ResourceLoader from '../components/ResourceLoader.vue';
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { confirmDialog, confirmRestoreRevision, currentAppDialog } from '../composables/appDialog';
import { currentUploadConflictDialog } from '../composables/uploadConflictDialog';
import { useViewActivity } from '../composables/useViewActivity';
import { useTab } from '../tabs/tabContext';
import { useLivenessChecks } from '../tabs/useLivenessChecks';
import { useRoute, useRouter } from 'vue-router';
import { useResourceBackTarget } from '../composables/useResourceBackTarget';
import { useBackHandler } from '../composables/useBackHandler';
import { markResourceOpened } from '../composables/useRecentResource';
import { BubbleMenu, EditorContent, useEditor } from '@tiptap/vue-3';
import { Capacitor } from '@capacitor/core';
import type { Editor, Range } from '@tiptap/core';
import { trackRange } from '../text-documents/preserve-range';
import { useResourceImageTokens } from '../composables/useResourceImageTokens';
import { type HeadingCollapseLabels } from '../text-documents/collapsible-heading';
import { type TableOfContentsLabels, focusHeading } from '../text-documents/table-of-contents';
import { ensureHeadingIds, findHeadingById, headingIdEntries } from '../text-documents/heading-id';
import { createTextDocumentExtensions } from '../text-documents/create-text-document-extensions';
import { insertMentionAtRange } from '../text-documents/mention-menu';
import { caretListItem, listIndentState, moveCaretListItem } from '../text-documents/list-indent';
import {
  BUBBLE_MARK_BUTTONS,
  LINK_ICON,
  UNLINK_ICON,
  shouldShowBubbleMenu,
} from '../text-documents/bubble-menu';
import { EDITOR_GLYPHS, lucideIcon } from '../text-documents/editor-icons';
import {
  MAX_TOP_LEVEL_BLOCKS,
  capacityLevel,
} from '../documents/document-capacity';
import { CAPACITY_OVERRIDE_META } from '../text-documents/capacity-guard';
import { resolveSyncStatus, useCalmSaving } from '../composables/useCalmSyncStatus';
import { useActivityJournal, useSyncActivity } from '../composables/useActivityJournal';
import { canMoveCurrentTableLine, moveCurrentTableLine, type TableAxis } from '../text-documents/table-move';
import { yUndoPluginKey } from 'y-prosemirror';
import { TextSelection } from '@tiptap/pm/state';
import * as Y from 'yjs';
import { accessRequests, ApiError, auth, getCurrentUser, isAuthenticated, setToken, textDocuments, uploadImage, type BacklinkItem, type MentionResolution, type TextDocumentPutMarkdownBody } from '../api/client';
import { driveApi } from '../api/drive';
import { getPublicOrigin } from '../api/public-origin';
import UnifiedSharePanel from '../components/UnifiedSharePanel.vue';
import { slugFormatIsValid } from '../sharing/slug';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import { useTextDocumentSocket, type TextDocumentReject } from '../composables/useTextDocumentSocket';
import { useToast } from '../composables/useToast';
import { useReadOnlyNotice } from '../composables/useReadOnlyNotice';
import { readNativeResourceCache, writeNativeResourceCache } from '../composables/useNativeResourceCache';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../text-documents/projection';
import { hasPendingUpdates, mergeServerState } from '../text-documents/resync';
import WinterSnowfall from '../components/dashboard/WinterSnowfall.vue';
import { useWinterTheme } from '../composables/useWinterTheme';
import { useI18n } from '../composables/useI18n';
import { useTextDocumentOutline } from '../composables/useTextDocumentOutline';
import { useTextDocumentSlashMenu } from '../composables/useTextDocumentSlashMenu';
import { useTextDocumentMentionMenu } from '../composables/useTextDocumentMentionMenu';
import { useTextDocumentTopbarMenu } from '../composables/useTextDocumentTopbarMenu';
import { useTextDocumentLinkActions } from '../composables/useTextDocumentLinkActions';
import { useTextDocumentLinkEditor } from '../composables/useTextDocumentLinkEditor';
import { LAYOUT, matchesMedia } from '../composables/layoutMedia';
import { isCoarsePointer } from '../composables/pointer';
import AccountMenu from '../components/AccountMenu.vue';
import AccessRequestDialog from '../components/AccessRequestDialog.vue';
import AccessGate from '../components/AccessGate.vue';
import TextDocumentOutline from '../components/TextDocumentOutline.vue';
import TextDocumentHistoryPanel, { type TextDocumentHistoryLabels } from '../components/TextDocumentHistoryPanel.vue';
import TextDocumentExportMenu from '../components/TextDocumentExportMenu.vue';
import TextDocumentMobileMenu from '../components/TextDocumentMobileMenu.vue';
import TextDocumentBacklinks from '../components/TextDocumentBacklinks.vue';
import TextDocumentSlashMenu from '../components/TextDocumentSlashMenu.vue';
import TextDocumentMentionMenu from '../components/TextDocumentMentionMenu.vue';
import TextDocumentBubbleMenu from '../components/TextDocumentBubbleMenu.vue';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronLeft, ChevronsDownUp, ChevronsUpDown, Code2, Columns3, Copy, Download, ExternalLink, FileText, Link2, ListTree, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, Pencil, Redo2, RotateCcw, Rows3, Save, Trash2, Undo2, Unlink } from '@lucide/vue';
import { handleLayoutShortcut } from '../text-documents/layout-shortcuts';
import { layoutShortcutsEnabled, shortcutKey } from '../utils/shortcutKey';
import { safeFileName } from '../dashboard/archive';
import { displayFileName, isMarkdownFile } from '../dashboard/thumb-kinds';
import { markdownMetaEnabled } from '../documents/markdown-meta-enabled';
import { downloadMarkdownBlob, extractMarkdownErrorInfo, renderMarkdownForEditor } from '../documents/markdown-viewer';
import {
  decodeFileSourceKey,
  getMarkdownFileSource,
  restoreMarkdownFileSource,
  type MarkdownViewerItem,
  type MarkdownViewerSaveOptions,
} from '../composables/useMarkdownFileSource';
import BackButton from '../components/BackButton.vue';
import UiInput from '../components/ui/UiInput.vue';
import UiTextarea from '../components/ui/UiTextarea.vue';

export default defineComponent({
  components: { WinterSnowfall, ResourceLoader, AccountMenu, AccessRequestDialog, AccessGate, BackButton, BubbleMenu, UnifiedSharePanel, TextDocumentOutline, TextDocumentHistoryPanel, TextDocumentMobileMenu, TextDocumentExportMenu, TextDocumentBacklinks, TextDocumentSlashMenu, TextDocumentMentionMenu, TextDocumentBubbleMenu, EditorContent, UiInput, UiTextarea, AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronLeft, ChevronsDownUp, ChevronsUpDown, Code2, Columns3, Copy, Download, ExternalLink, FileText, Link2, ListTree, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, Pencil, Redo2, RotateCcw, Rows3, Save, Trash2, Undo2, Unlink },
  setup() {
    const { winterVisible } = useWinterTheme();
    const route = useRoute();
    const router = useRouter();
    const folderId = ref<string | null>(null);
    const { backTarget } = useResourceBackTarget();
    const rawFileKey = route.name === 'markdown-file' ? route.params.key : null;
    const encodedFileKey = rawFileKey !== null && rawFileKey !== undefined
      ? (Array.isArray(rawFileKey) ? String(rawFileKey[0] ?? '') : String(rawFileKey))
      : null;
    const fileKey = encodedFileKey !== null ? decodeFileSourceKey(encodedFileKey) : null;
    const isFileMode = fileKey !== null;
    const id = isFileMode ? '' : ((route.params.id as string) || '');
    const resolvedId = ref(id);
    const fileSource = ref<MarkdownViewerItem | null>(null);
    const fileLoadError = ref('');
    const fileLoadedText = ref('');
    const fileParsedHtml = ref<string | null>(null);
    const fileConverting = ref(false);
    const {
      imageToken,
      setImageToken,
      handleImageError,
    } = useResourceImageTokens({
      getResourceId: () => resolvedId.value,
      resourceType: 'text-document',
    });
    watch(imageToken, () => {
      const view = editor.value?.view;
      if (view) view.dispatch(view.state.tr);
    });
    const { show: showToast } = useToast();
    const { notifyReadOnlyEditAttempt } = useReadOnlyNotice();
    const { t, locale } = useI18n();

    const ydoc = new Y.Doc();
    const awarenessStates = new Map<number, Record<string, unknown>>();
    let localAwarenessState: Record<string, unknown> = {};
    const awarenessProvider = {
      awareness: {
        clientID: ydoc.clientID,
        states: awarenessStates,
        getStates: () => awarenessStates,
        getLocalState: () => localAwarenessState,
        setLocalState: (state: Record<string, unknown>) => {
          localAwarenessState = state || {};
          awarenessStates.set(ydoc.clientID, localAwarenessState);
        },
        setLocalStateField: (field: string, value: unknown) => {
          localAwarenessState = { ...localAwarenessState, [field]: value };
          awarenessStates.set(ydoc.clientID, localAwarenessState);
        },
        on: () => undefined,
        off: () => undefined,
      },
    } as any;

    const title = ref('');
    useDocumentTitle(title);
    const savedTitle = ref('');
    const role = ref('read');
    const revision = ref(0);
    const loading = ref(true);
    const cacheStatus = ref<{ kind: 'refreshing' | 'success' | 'error'; text: string } | null>(null);
    const hydratedFromCache = ref(false);
    let cacheStatusTimeout: ReturnType<typeof setTimeout> | null = null;
    const accessDenied = ref(false);
    const gatePasswordAccessEnabled = ref<boolean | undefined>(undefined);
    const requestingAccess = ref(false);
    const accessRequestSent = ref(false);
    const checkingResourcePassword = ref(false);
    const showShare = ref(false);
    // Tabs (docs/app-tabs-plan.md): this document's addresses are one tab, and
    // the address bar is only rewritten while it is the page on screen - from
    // a background tab that would pull the user back to it.
    const tab = useTab();
    const replaceAddress = (to: Parameters<typeof router.replace>[0]) => {
      if (tab.active.value) router.replace(to).catch(() => {});
    };
    const closeShare = () => { showShare.value = false; };
    /**
     * COPY LINK (front task 8/11). The custom slug if one is set, the
     * canonical id otherwise - the same precedence `load()` already uses to
     * canonicalise the URL bar (`slug.value || res.document.id`), so this is
     * never out of step with what the address bar itself shows. Available to
     * anyone who can read the document (not owner-gated like Share), both
     * from the doc-menu ("Copy link" item, task 11) and from the Share sheet
     * itself (task 8).
     *
     * getPublicOrigin(), not window.location.origin directly: inside the
     * packaged Android app this would otherwise be Capacitor's own internal
     * WebView origin (localhost) rather than the real public site - see
     * that function's own comment for the full story (front task: "Share
     * link shows localhost", reported from the mobile app).
     */
    const documentUrl = computed(() =>
      `${getPublicOrigin()}/docs/${encodeURIComponent(slug.value || resolvedId.value)}`,
    );
    async function copyDocumentLink() {
      try {
        await navigator.clipboard.writeText(documentUrl.value);
        showToast(t('copied'), 'success');
      } catch {
        showToast(t('copyLinkFailed'), 'error');
      }
    }

    const slug = ref<string | null>(null);
    const slugInput = ref('');
    const savingSlug = ref(false);
    /**
     * The server's own answer to the last slug save (conflict, reserved, or a
     * format rejection the client pre-check missed) - shown by the share
     * sheet in preference to its live format hint, and cleared on every edit
     * so a stale error doesn't linger over new input.
     */
    const slugError = ref('');
    watch(slugInput, () => { slugError.value = ''; });
    const visibility = ref<'private' | 'authenticated' | 'public'>('private');
    const allowPublicEdit = ref(false);
    const listedInPublic = ref(false);
    const publicHidden = ref(false);
    /** The visibility the hub has, to tell "made public now" from a later change. */
    let savedVisibility: string | null = null;
    const shareEmail = ref('');
    const shareRole = ref<'read' | 'edit'>('read');
    const permissions = ref<any[]>([]);
    const passwordAccessEnabled = ref(false);
    const passwordAccessPassword = ref('');
    const passwordAccessRole = ref<'read' | 'edit'>('read');
    const showHistory = ref(false);
    const historyLoading = ref(false);
    const historyItems = ref<any[]>([]);
    const selectedHistory = ref<any | null>(null);
    const restoringHistory = ref(false);
    const historyLabels = computed<TextDocumentHistoryLabels>(() => ({
      title: t('history'),
      loading: t('loadingDots'),
      revision: t('revisionLabel'),
      empty: t('noHistoryYet'),
      select: t('selectARevision'),
      snapshot: t('snapshotLabel'),
      restore: t('restoreLabel'),
      restoring: t('restoringEllipsis'),
    }));
    const syncIssue = ref<'conflict' | ''>('');
    let socketInitialized = false;
    let applyingInitialState = false;

    const canEditContent = computed(() => !isFileMode && (role.value === 'owner' || role.value === 'edit'));
    const canEditSource = computed(() => (isFileMode ? Boolean(fileSource.value?.save) : canEditContent.value));
    const canImportFile = computed(
      () => isFileMode && Boolean(fileSource.value?.openAsDocument) && fileSource.value?.openAsDocumentMode !== 'bind',
    );
    const isMobileEditorLayout = () => matchesMedia(LAYOUT.phone);
    // The server's copy was rebuilt from scratch (content replace or history
    // restore) and can no longer be merged into this ydoc: read-only until reload.
    const replacedOnServer = ref(false);
    const currentUser = computed(() => getCurrentUser());

    /**
     * SYNC STATUS: one of Synced / Saving… / Offline / Sync failed, never a
     * changes counter (it ticked 7 -> 12 -> 4 on every keystroke). When
     * "Saving…" may appear, and for how long, is useCalmSaving's job - see
     * useCalmSyncStatus.ts; `savingVisible` is set up further down, next to
     * `pendingUpdatesCount` (a computed's lazy getter can reference it from
     * here). The count itself only goes into the badge's tooltip. The badge's
     * box is a fixed size in style.css, so no state change moves its
     * neighbours; on phones it is a dot, and a tap spells the state out.
     */
    const SYNC_STATUS_LABEL_KEYS = {
      synced: 'syncSynced',
      saving: 'syncSaving',
      offline: 'syncOffline',
      failed: 'syncFailed',
    } as const;
    const syncStatus = computed(() => {
      const kind = resolveSyncStatus({ failed: !!syncIssue.value, offline: !connected.value, saving: savingVisible.value });
      return { kind, label: t(SYNC_STATUS_LABEL_KEYS[kind]) };
    });
    const syncStatusTitle = computed(() =>
      pendingUpdatesCount.value > 0
        ? `${syncStatus.value.label} · ${t('syncPendingChanges').replace('{count}', String(pendingUpdatesCount.value))}`
        : syncStatus.value.label,
    );
    function showSyncStatusHint() {
      if (isMobileEditorLayout()) showToast(syncStatusTitle.value, syncStatus.value.kind === 'failed' ? 'error' : 'info');
    }

    const imageInput = ref<HTMLInputElement | null>(null);
    const uploadingImage = ref(false);
    const activityJournal = useActivityJournal();

    const insertImages = async (files: File[]) => {
      if (!canEditContent.value || !files.length) return;
      uploadingImage.value = true;
      try {
        for (const file of files) {
          const taskId = activityJournal.startTask({
            kind: 'upload',
            title: file.name || t('activityJournalImageUploadTitle'),
            progress: null,
            cancellable: false,
          });
          try {
            // Upload first: a local blob URL would be meaningless to collaborators.
            const { url } = await uploadImage(file);
            if (!url) throw new Error(t('noImageUrlFromServer'));
            activityJournal.completeTask(taskId);
            editor.value?.chain().focus().setImage({ src: url, alt: file.name }).run();
          } catch (uploadErr: any) {
            activityJournal.failTask(taskId, uploadErr?.message || t('failedUploadImage'));
            throw uploadErr;
          }
        }
      } catch (err: any) {
        showToast(err?.message || t('failedUploadImage'), 'error');
      } finally {
        uploadingImage.value = false;
      }
    };

    const openImagePicker = () => {
      if (!canEditContent.value) return;
      imageInput.value?.click();
    };

    const onImageSelected = async (event: Event) => {
      const input = event.target as HTMLInputElement;
      const files = Array.from(input.files || []);
      input.value = '';
      await insertImages(files);
    };

    const imageFilesFrom = (list: FileList | null | undefined) =>
      Array.from(list || []).filter((file) => file.type.startsWith('image/'));

    const onEditorPaste = (event: ClipboardEvent) => {
      if (viewMode.value !== 'editor') return;
      const files = imageFilesFrom(event.clipboardData?.files);
      if (!files.length || !canEditContent.value) return;
      // Let the default paste run for anything that is not an image.
      event.preventDefault();
      void insertImages(files);
    };

    const onEditorDrop = (event: DragEvent) => {
      if (viewMode.value !== 'editor') return;
      const files = imageFilesFrom(event.dataTransfer?.files);
      if (!files.length || !canEditContent.value) return;
      event.preventDefault();
      void insertImages(files);
    };

    /**
     * DRAG HANDLE.
     *
     * @tiptap/extension-drag-handle renders one element and tippy parks it
     * beside whichever block the pointer is over. It reads the EXISTING
     * y-prosemirror sync plugin (from `Collaboration.configure({ document:
     * ydoc })` below) through `ySyncPluginKey` to keep a RELATIVE position
     * across a collaborator's change; it neither creates nor needs a second
     * Y.Doc, and none is created here.
     *
     * NodeRange is its hard requirement, not an extra: the drag handler builds
     * a NodeRangeSelection over the hovered block, so without that extension
     * registered a drag has nothing to pick up.
     */
    // The extension positions ONE element beside the hovered block. That
    // element is now a container holding two controls - a "+" add-block button
    // and the drag grip - so both share the one popup and neither can flicker
    // away while the pointer moves between them (the extension's hide-delay
    // patch keys off `wrapper.contains`, and both live in that wrapper).
    let dragHandleElement: HTMLElement | null = null; // the container (draggable, positioned)
    let dragGripElement: HTMLElement | null = null; // the grip child (carries the drag label)
    // Which block the handle is currently parked beside, tracked via
    // onNodeChange so the "+" knows where to insert.
    let dragHandleNodePos = -1;
    let scheduleListArrows: () => void = () => {};
    const onDragNodeChange = (params: unknown) => {
      const { node, pos } = params as { node?: { type?: { name?: string } }; pos?: number };
      dragHandleNodePos = pos ?? -1;
      if (!dragHandleElement) return;
      dragHandleElement.classList.toggle('text-doc-drag-handle--heading', node?.type?.name === 'heading');
      scheduleListArrows();
    };
    const paintDragHandleLabel = () => {
      if (!dragGripElement) return;
      dragGripElement.setAttribute('aria-label', t('dragBlock'));
      dragGripElement.setAttribute('title', t('dragBlock'));
    };
    // Insert a fresh empty block just AFTER the block the handle sits beside,
    // drop the caret into it and type "/" so the block-type picker opens - the
    // Notion "+" behaviour. No-op without a valid position.
    const addBlockAtDragHandle = () => {
      const ed = editor.value;
      if (!ed || dragHandleNodePos < 0) return;
      const node = ed.state.doc.nodeAt(dragHandleNodePos);
      if (!node) return;
      const insertPos = dragHandleNodePos + node.nodeSize;
      ed.chain()
        .insertContentAt(insertPos, { type: 'paragraph' })
        .command(({ tr, dispatch }) => {
          // Drop the caret INSIDE the new empty paragraph. Computed on tr.doc
          // (the post-insert document) so there is no cross-transaction
          // position mapping - a plain `.focus(insertPos + 1)` was being mapped
          // through the insert and overshot the caret into the following block.
          const pos = Math.min(insertPos + 1, tr.doc.content.size);
          if (dispatch) tr.setSelection(TextSelection.create(tr.doc, pos));
          return true;
        })
        // "/" at the caret opens the slash picker. The Suggestion plugin
        // re-derives its match from the doc/selection on this transaction, so
        // the programmatic insert triggers it just like a typed "/" - the earlier
        // failure was only because the caret was being yanked to the doc end.
        .insertContent('/')
        .focus(undefined, { scrollIntoView: false })
        .run();
    };
    const renderDragHandle = () => {
      const container = document.createElement('div');
      container.className = 'text-doc-block-controls';

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'text-doc-add-block';
      addBtn.setAttribute('aria-label', t('addBlock'));
      addBtn.setAttribute('title', t('addBlock'));
      // The container is what the extension makes draggable; keep "+" a pure
      // click target so grabbing it never starts a block drag.
      addBtn.draggable = false;
      addBtn.innerHTML = lucideIcon(EDITOR_GLYPHS.plus);
      addBtn.addEventListener('dragstart', (event) => { event.preventDefault(); event.stopPropagation(); });
      // preventDefault so the button never steals focus from the editor on
      // press - otherwise it grabs focus AFTER the click handler's .focus()
      // runs, leaving the editor blurred and the just-set caret inert. The
      // click still fires. stopPropagation keeps the press off the draggable
      // container so grabbing "+" never starts a block drag.
      addBtn.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); });
      // stopPropagation so the click does not bubble to the editor shell's
      // focusEditor handler, which focuses the doc END for clicks landing
      // outside .ProseMirror (the "+" lives in the drag-handle popup, not the
      // content) and would otherwise yank the caret out of the new block.
      addBtn.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); addBlockAtDragHandle(); });

      const grip = document.createElement('div');
      grip.className = 'text-doc-drag-handle';
      grip.setAttribute('role', 'button');
      // Inline Lucide-style svg (lucide "grip-vertical"), never an emoji.
      grip.innerHTML = lucideIcon(EDITOR_GLYPHS.gripVertical);

      container.append(addBtn, grip);
      dragHandleElement = container;
      dragGripElement = grip;
      paintDragHandleLabel();

      return container;
    };
    // The element is built once, when the editor is created, so its label has
    // to be repainted rather than re-rendered when the language changes.
    watch(locale, paintDragHandleLabel);

    /**
     * COLLAPSIBLE HEADINGS and TABLE OF CONTENTS labels.
     *
     * Both extensions read `this.options.labels` live (see the `labels()`
     * closures in collapsible-heading.ts and table-of-contents.ts), so handing
     * each extension the SAME object this code keeps mutating is enough to
     * keep every chevron and the ToC node view in the current language - no
     * different from `paintDragHandleLabel` repainting the one drag handle
     * element in place.
     */
    const headingCollapseLabels: HeadingCollapseLabels = { collapse: '', expand: '' };
    const tableOfContentsLabels: TableOfContentsLabels = { title: '', empty: '' };
    const paintI18nLabels = () => {
      headingCollapseLabels.collapse = t('collapseHeading');
      headingCollapseLabels.expand = t('expandHeading');
      tableOfContentsLabels.title = t('tableOfContents');
      tableOfContentsLabels.empty = t('tableOfContentsEmpty');
    };
    paintI18nLabels();
    watch(locale, paintI18nLabels);

    // Fullscreen (full-width) reading mode - web only, session-scoped. When on,
    // the editor shell drops its 920px cap and fills the space beside the
    // outline panel (or the whole width when the panel is collapsed).
    const fullscreenDoc = ref(false);

    const pageRef = ref<HTMLElement | null>(null);
    const editorTransactionTick = ref(0);
    const hasCaret = ref(false);
    let readEditor: () => Editor | null = () => null;
    const outline = useTextDocumentOutline({
      getEditor: () => readEditor(),
      pageRef,
      editorTransactionTick,
      t,
    });
    const {
      outlineIsDesktop,
      outlineMobileOpen,
      outlinePanelOpen,
      outlineWidth,
      outlineResizing,
      outlineEntries,
      outlineVisibleRows,
      outlineCollapsedSections,
      activeOutlineHeadingId,
      outlineLabels,
      allOutlineSectionsCollapsed,
      hasCollapsibleOutline,
      toggleOutlinePanel,
      closeOutlineMobile,
      navigateFromOutline,
      toggleOutlineSection,
      toggleAllOutlineSections,
      startOutlineResize,
      stopOutlineResize,
      resetOutlineWidth,
      onOutlineLinkHover,
      syncActiveOutlineHeading,
    } = outline;

    const {
      docMenuOpen,
      docMenuStyle,
      toggleDocMenu,
      closeDocMenu,
      openAccessFromDocMenu,
      openHistoryFromDocMenu,
      copyDocumentLinkFromDocMenu,
      toggleOutlinePanelFromDocMenu,
    } = useTextDocumentTopbarMenu({
      toggleShare: () => { showShare.value = !showShare.value; },
      toggleHistory,
      copyLink: copyDocumentLink,
      toggleOutline: toggleOutlinePanel,
    });


    /** Scrolls to and selects the heading `headingId` names, in THIS document only (see heading-id.ts). */
    function navigateToHeadingLink(headingId: string): void {
      if (!editor.value) return;
      const target = findHeadingById(editor.value.state.doc, headingId);
      if (target) focusHeading(editor.value, target.pos);
    }

    const headingLinkNodeLabels = { deleted: '' };
    const paintHeadingLinkNodeLabels = () => {
      headingLinkNodeLabels.deleted = t('headingLinkDeletedTooltip');
    };
    paintHeadingLinkNodeLabels();
    watch(locale, paintHeadingLinkNodeLabels);

    /**
     * Powers the `@`-mention picker's heading section (mention-menu.ts).
     * Client-side and synchronous, unlike `searchMentionCandidates` above:
     * the candidates are THIS document's own headings, already loaded in
     * this editor, never a server search - see heading-id.ts's file comment
     * on why this stays same-document-only.
     *
     * `ensureHeadingIds` runs first so a heading typed moments ago (still
     * missing an id - see that function's own comment) is still offered and
     * insertable, not silently missing from the list until some unrelated
     * later edit happens to backfill it.
     */
    function searchHeadings(query: string): Array<{ headingId: string; label: string }> {
      if (!editor.value?.state) return [];
      ensureHeadingIds(editor.value);
      const entries = headingIdEntries(editor.value.state.doc);
      const normalizedQuery = query.trim().toLowerCase();
      if (!normalizedQuery) return entries;
      return entries.filter((entry) => entry.label.toLowerCase().includes(normalizedQuery));
    }

    /**
     * BUBBLE MENU state.
     *
     * The popup is @tiptap/vue-3's BubbleMenu component; `shouldShow` and the
     * href policy live in text-documents/bubble-menu.ts so they can be
     * asserted without a popup. The link editor is deliberately the smallest
     * thing that can take a url: one input, inside the bubble.
     */
    const linkEditor = useTextDocumentLinkEditor({
      getEditor: () => readEditor(),
      isMobileLayout: isMobileEditorLayout,
      showToast,
      rejectedMessage: () => t('linkRejected'),
    });
    const {
      linkEditorOpen,
      linkInput,
      linkEditorHadLink,
      openLinkEditor,
      closeLinkEditor,
      closeLinkEditorOnDocumentInput,
      applyLink,
      removeLink,
    } = linkEditor;
    const bubbleMarkButtons = computed(() =>
      BUBBLE_MARK_BUTTONS.map((button) => ({ ...button, label: t(button.labelKey) })),
    );
    // Keep the bubble mounted while the DESKTOP link form is open. Clicking the
    // link button moves focus out of the editor, which collapses its selection;
    // shouldShowBubbleMenu then saw from === to and returned false, so the whole
    // bubble (and the link input inside it) was destroyed the instant the user
    // reached for it - the "link menu disappears" bug. Gated to desktop: on
    // mobile the link editor is the Teleported bottom sheet, and the in-bubble
    // form is display:none there, so forcing the bubble open would only leave an
    // empty tippy box floating behind the sheet.
    const bubbleShouldShow = ({ state, from, to }: { state: any; from: number; to: number }) => {
      if (viewMode.value !== 'editor') return false;
      return (linkEditorOpen.value && !isMobileEditorLayout()) || shouldShowBubbleMenu(state, from, to);
    };

    // A native selection menu appears ON SELECTION on both touch (iOS edit menu,
    // Android action bar) AND some desktop browsers (e.g. Yandex on Linux), and
    // it can't be removed from web code - so we coexist rather than suppress.
    // Our bubble stays ABOVE the selection (never below - a below-placed bubble
    // is hidden by the mobile keyboard when the selection is low, and tippy's
    // flip only reasons about the layout viewport, not the keyboard), pushed up
    // with a larger `offset` so the native menu fits in the gap BETWEEN the
    // selection and our bubble instead of stacking on top of it. Applied on
    // every platform now, since desktop hits the same overlap.
    const isTouchPointer = isCoarsePointer();
    // `:update-delay="0"` on the bubble (template): the extension's default
    // 250ms delay left the bubble sitting at the PREVIOUS selection while a
    // new one was made, then jumping over - it read as a random position.
    const bubbleTippyOptions = {
      duration: 100,
      offset: [0, isTouchPointer ? 52 : 44] as [number, number],
    };

    const applyBubbleMark = (mark: string) => {
      // scrollIntoView:false — on mobile the selection that triggered the bubble
      // is already on screen; letting focus() re-scroll it (as the keyboard
      // reopens) is what made the page visibly jump when a format was applied.
      editor.value?.chain().focus(undefined, { scrollIntoView: false }).toggleMark(mark).run();
    };

    /**
     * TABLE CONTROLS (front task 15). `isActive('table')` is true anywhere
     * the cursor sits inside a table - not gated on a text selection the way
     * shouldShowBubbleMenu is - so the toolbar tracks the cursor moving
     * between cells rather than needing a drag-select first.
     */
    const tableMenuShouldShow = ({ editor: bubbleEditor }: { editor: Editor }) => {
      if (viewMode.value !== 'editor') return false;
      return bubbleEditor.isActive('table');
    };

    /**
     * TABLE MENU POSITION (front task: anchor to the table, not the cell).
     * The bubble-menu extension's own default reference rect is the current
     * selection's (posToDOMRect) - fine for the text-formatting bubble above,
     * wrong here: it put this menu wherever the cursor happened to be inside
     * the table, drifting cell to cell, instead of staying anchored to the
     * table as a whole. Passed as tippy-options.getReferenceClientRect,
     * which @tiptap/extension-bubble-menu's own plugin reads and uses
     * INSTEAD of its default whenever it's provided (see updateHandler in
     * its source) - not a new positioning system, just overriding which
     * rect the existing one measures.
     */
    const tableMenuGetReferenceClientRect = (): DOMRect => {
      const view = editor.value?.view;
      const empty = () => new DOMRect(0, 0, 0, 0);
      if (!view) return empty();
      const { $from } = view.state.selection;
      for (let depth = $from.depth; depth >= 0; depth--) {
        if ($from.node(depth).type.name !== 'table') continue;
        const dom = view.nodeDOM($from.before(depth));
        // renderWrapper:true (see the Table.configure comment below) means
        // this is the .tableWrapper div, not the bare <table> - exactly the
        // "whole table block" bounding box wanted here.
        if (dom instanceof HTMLElement) return dom.getBoundingClientRect();
      }
      return empty();
    };
    /**
     * LIST NESTING on a phone (list-indent.ts): no Tab on an on-screen
     * keyboard, so while the caret sits in a list item the left gutter beside
     * that item's first line holds "→" (one level in) and, from the second
     * level on, "←" (one level out - never out of the list altogether). In
     * the column of the block "+", left of the bullet or checkbox, so nothing
     * covers the text (it used to be a bubble over the caret). Phone layout
     * only - a desktop has Tab / Shift+Tab - and not over a text selection
     * (the formatting bubble owns that), a table or an open slash / @ menu.
     */
    const LIST_ARROW_SIZE = 26;
    const LIST_ARROW_GAP = 0;
    const listArrows = ref<{ top: number; left: number; level: number; canIndent: boolean } | null>(null);
    /** The block "+" would sit on the arrows' line (the list's first line): it steps aside. */
    const setBlockAddHidden = (hidden: boolean) => {
      dragHandleElement?.classList.toggle('text-doc-block-controls--under-list-arrows', hidden);
    };
    const placeListArrows = () => {
      const current = editor.value;
      const paper = docPaperRef.value;
      const hide = () => {
        listArrows.value = null;
        setBlockAddHidden(false);
      };
      if (!current || current.isDestroyed || !paper || !current.isEditable || !canEditContent.value) return hide();
      if (!isMobileEditorLayout() || !hasCaret.value) return hide();
      if (!current.state.selection.empty || current.isActive('table') || slashOpen.value || mentionOpen.value) return hide();
      const item = caretListItem(current.state);
      if (!item) return hide();
      const itemDom = current.view.nodeDOM(item.pos);
      if (!(itemDom instanceof HTMLElement)) return hide();
      let line: { top: number; bottom: number };
      try {
        // The item's first line: its first text block starts right inside it.
        line = current.view.coordsAtPos(Math.min(item.pos + 2, current.state.doc.content.size));
      } catch {
        return hide();
      }
      const paperRect = paper.getBoundingClientRect();
      const itemRect = itemDom.getBoundingClientRect();
      const width = item.level >= 2 ? LIST_ARROW_SIZE * 2 + LIST_ARROW_GAP : LIST_ARROW_SIZE;
      // A bullet hangs left of its item; a todo's checkbox is inside it.
      const marker = item.type === 'listItem' ? 24 : 6;
      const top = (line.top + line.bottom) / 2 - paperRect.top - LIST_ARROW_SIZE / 2;
      const left = Math.max(2, itemRect.left - paperRect.left - marker - width);
      listArrows.value = { top, left, level: item.level, canIndent: listIndentState(current).canIndent };
      // The "+" sits beside the whole list, at its first line.
      const blockDom = dragHandleNodePos >= 0 ? current.view.nodeDOM(dragHandleNodePos) : null;
      const blockTop = blockDom instanceof HTMLElement ? blockDom.getBoundingClientRect().top - paperRect.top : null;
      setBlockAddHidden(blockTop !== null && blockDom!.contains(itemDom) && Math.abs(blockTop - top) < LIST_ARROW_SIZE + 6);
    };
    // After the DOM caught up with the transaction that moved the caret.
    let listArrowsFrame = 0;
    scheduleListArrows = () => {
      if (typeof requestAnimationFrame !== 'function') return placeListArrows();
      if (listArrowsFrame) cancelAnimationFrame(listArrowsFrame);
      listArrowsFrame = requestAnimationFrame(() => {
        listArrowsFrame = 0;
        placeListArrows();
      });
    };
    // The buttons keep focus where it is (@pointerdown.prevent), so the
    // keyboard stays up and typing continues in the moved item.
    const listMove = (direction: -1 | 1) => {
      const current = editor.value;
      if (current) moveCaretListItem(current, direction);
      scheduleListArrows();
    };
    const tableAddRow = () => { editor.value?.chain().focus().addRowAfter().run(); };
    const tableAddColumn = () => { editor.value?.chain().focus().addColumnAfter().run(); };
    const tableDeleteRow = () => { editor.value?.chain().focus().deleteRow().run(); };
    const tableDeleteColumn = () => { editor.value?.chain().focus().deleteColumn().run(); };
    const tableDeleteTable = () => { editor.value?.chain().focus().deleteTable().run(); };
    // Menu arrows: move the caret's row/column one step (on a phone, the only
    // way to reorder - see table-move.ts). The caret stays in the moved cell,
    // so repeated presses keep moving the same line.
    const tableMove = (axis: TableAxis, delta: -1 | 1) => {
      const current = editor.value;
      if (!current) return;
      current.commands.focus();
      moveCurrentTableLine(current.view, axis, delta);
    };
    const tableCanMove = computed(() => {
      void editorTransactionTick.value;
      // `?.selection?.$head`, not just `?.state`: several TextDocumentView
      // test fixtures mock the editor down to a bare state object (same
      // reason canUndo below guards with ?.can?.()).
      const state = editor.value?.state;
      const ready = !!state?.selection?.$head;
      const can = (axis: TableAxis, delta: -1 | 1) => ready && canMoveCurrentTableLine(state!, axis, delta);
      return { rowUp: can('row', -1), rowDown: can('row', 1), columnLeft: can('column', -1), columnRight: can('column', 1) };
    });

    /**
     * The mobile link editor is a bottom sheet, not the in-place bubble -
     * opening it moves focus to a plain <input>, and on mobile that also
     * closes/reopens the keyboard (a real layout event, not just a DOM
     * focus change). Capturing the range up front and re-asserting it right
     * before applying/removing means the mark lands on the text that was
     * ACTUALLY selected when the user tapped the link button, regardless of
     * what happened to focus or to the document (a collaborator's edit)
     * while the sheet was open - see text-documents/preserve-range.ts.
     */
    /**
     * LINK TAP/CLICK ACTIONS (front task 4/5). `Link.configure({ openOnClick:
     * false })` above means nothing already opens a link or offers to on a
     * plain click/tap - there was no interaction at all beyond placing the
     * caret. This is deliberately ONE mechanism for both desktop and mobile
     * (rather than a hover-only desktop affordance) since it needs no new
     * per-link DOM injection (marks don't get NodeViews the way nodes do) and
     * gives desktop the requested explicit Open action for free. Detected via
     * `editorProps.handleClick` below, which hands the raw DOM event - the
     * href is read straight off the rendered `<a>` (Link's own renderHTML
     * output) rather than resolved through ProseMirror mark lookup, since
     * that's exactly what's under the pointer.
     */
    const linkActions = useTextDocumentLinkActions({
      getEditor: () => readEditor(),
      canEdit: () => canEditContent.value,
      showToast,
      copySuccessMessage: () => t('copied'),
      copyFailureMessage: () => t('copyLinkFailed'),
      openLinkEditor,
    });
    const {
      linkActionOpen,
      linkActionHref,
      linkActionMenuStyle,
      linkActionMenuEl,
      closeLinkActionMenu,
      copyLinkActionHref,
      openLinkActionHref,
      editLinkAction,
      removeLinkAction,
      handleEditorLinkClick,
    } = linkActions;
    /*
     * LINK TAP/ACTION state now lives in useTextDocumentLinkActions.
     * The view keeps only the editor-specific link form below.
     */

    /**
     * How far the on-screen keyboard currently pushes up from the bottom of
     * the layout viewport (0 when it's closed or on a device with no
     * `visualViewport`). The mobile link-editor and slash-command sheets are
     * `position: fixed; bottom: 0` and add this as extra bottom offset, so
     * they track the keyboard directly instead of depending on whatever
     * scroll adjustment the browser makes on its own when an input inside
     * them gets focused.
     */
    const keyboardInset = ref(0);
    const updateKeyboardInset = () => {
      const vv = window.visualViewport;
      keyboardInset.value = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
    };
    useViewActivity({
      onShow: () => {
        updateKeyboardInset();
        window.visualViewport?.addEventListener('resize', updateKeyboardInset);
        window.visualViewport?.addEventListener('scroll', updateKeyboardInset);
      },
      onHide: () => {
        window.visualViewport?.removeEventListener('resize', updateKeyboardInset);
        window.visualViewport?.removeEventListener('scroll', updateKeyboardInset);
      },
    });

    const slashMenu = useTextDocumentSlashMenu({
      getEditor: () => readEditor(),
      t,
      isMobileLayout: isMobileEditorLayout,
    });
    const {
      slashOpen,
      slashItems,
      slashIndex,
      slashMenuStyle,
      slashLabel,
      slashController,
      selectSlashItem,
      cancelSlashMenu,
      closeSlashMenu,
      SLASH_MENU_ITEMS,
    } = slashMenu;

    /**
     * SLASH MENU state.
     *
     * The extension owns the trigger, the guards and the filtering; this owns
     * the popup - which items are showing, which one is highlighted, and where
     * on screen it sits. `slashCommand` is the suggestion plugin's own command
     * callback, kept so a click or Enter goes through the plugin's path (which
     * knows the range to replace) rather than reimplementing it.
     */
    // Asleep in a background tab the document closes its menus and sheets
    // (teleported to <body>, and each holding a window listener while open).
    useViewActivity({
      onHide: () => {
        docMenuOpen.value = false;
        outlineMobileOpen.value = false;
        linkActionOpen.value = false;
        linkEditorOpen.value = false;
        showHistory.value = false;
        closeSlashMenu();
        if (outlineResizing.value) stopOutlineResize();
      },
    });
    const mentionMenu = useTextDocumentMentionMenu();
    const {
      mentionOpen,
      mentionItems,
      mentionIndex,
      mentionMenuStyle,
      mentionController,
      selectMentionItem,
      cancelMentionMenu,
    } = mentionMenu;

    /**
     * MENTION MENU state, structurally the same as the slash menu above
     * (own popup ref set, own `command` kept from the suggestion plugin's
     * render props) but for `@`: the item list is an async search rather
     * than a fixed table, and the LAST item is always "create page named
     * ...", carrying the typed text.
     */
    /** Powers the picker's search. Server-side filtered to what this user can read (R2) - no client-side widening. */
    const searchMentionCandidates = async (query: string) => {
      if (!canEditContent.value) return [];
      const [docsRes, driveRes] = await Promise.allSettled([
        textDocuments.search(query, 20, { titleOnly: true }),
        driveApi.search({ q: query, slice: 'files', limit: 20 }),
      ]);
      const docItems = docsRes.status === 'fulfilled'
        ? (docsRes.value?.items ?? []).map((item: any) => ({ id: item.id, title: item.title }))
        : [];
      const docIds = new Set(docItems.map((item) => item.id));
      const fileItems = driveRes.status === 'fulfilled'
        ? (driveRes.value?.items ?? [])
            .filter((file) => isMarkdownFile(file) && !docIds.has(file.id))
            .map((file) => ({
              id: `drive-file:${file.id}`,
              title: displayFileName(file.name) || file.name,
              driveFileId: file.id,
            }))
        : [];
      return [...docItems, ...fileItems];
    };

    const mentionBindsInFlight = new Set<string>();

    async function handleMentionDriveFile(ed: Editor, range: Range, fileId: string, fallbackTitle: string) {
      if (!canEditContent.value) return;
      cancelMentionMenu();
      if (mentionBindsInFlight.has(fileId)) return;
      mentionBindsInFlight.add(fileId);
      const rangeTracker = trackRange(ed, range);
      try {
        const bound = await driveApi.bindDriveFileToTextDocument(fileId);
        const mappedRange = rangeTracker.resolve();
        rangeTracker.stop();
        if (ed.isDestroyed || !ed.isEditable || !canEditContent.value) return;
        const docSize = ed.state.doc.content.size;
        if (mappedRange.from < 0 || mappedRange.to > docSize || mappedRange.from >= mappedRange.to) return;
        if (ed.state.doc.textBetween(mappedRange.from, mappedRange.from + 1, '\n', '\n') !== '@') return;
        const label = bound.title || fallbackTitle;
        insertMentionAtRange(ed, mappedRange, { id: bound.id, label });
        mentionResolutions.set(bound.id, { id: bound.id, title: label, accessible: true, deleted: false });
        const view = ed.view;
        if (view) view.dispatch(view.state.tr);
      } catch {
        rangeTracker.stop();
        cancelMentionMenu();
        showToast(t('mentionBindFailed'), 'error');
      } finally {
        mentionBindsInFlight.delete(fileId);
      }
    }

    /**
     * CREATE PAGE FROM A MENTION (front task 8, spec §7.1).
     *
     * Order is load-bearing: the sibling page is created FIRST, the mention is
     * committed into THIS document SECOND, and only then does navigation
     * happen. Reversing steps one and two would leave a stray "@query" behind
     * if creation failed; reversing two and three would land the user on the
     * new page while this one still shows the raw typed text - the mention
     * they just made would look like it never happened.
     *
     * `pendingMentionCreate` is kept as the pre-task-8 seam: still set
     * immediately (still what TextDocumentView.mentionMenu.test.ts's "emits
     * its intent" case asserts), it is not this flow's success signal.
     */
    const pendingMentionCreate = ref<{ query: string } | null>(null);

    /**
     * Same folder as the document being edited, with the same fallback
     * `continueInNewPage` already uses above: a document can sit in a folder
     * somebody else owns, and a brand new document cannot always be filed
     * there. Landing at the root and saying so beats refusing the mention
     * entirely.
     */
    async function createMentionSiblingPage(pageTitle: string) {
      try {
        return await textDocuments.create({ title: pageTitle, folderId: folderId.value });
      } catch (e: any) {
        const filingRefused =
          folderId.value && e instanceof ApiError && (e.status === 403 || e.status === 404);
        if (!filingRefused) throw e;
        showToast(t('mentionCreatedOutsideFolder'), 'error');
        return await textDocuments.create({ title: pageTitle });
      }
    }

    const handleMentionCreatePage = async (query: string, context: { editor: Editor; range: Range }) => {
      pendingMentionCreate.value = { query };
      if (!canEditContent.value) return;
      const newTitle = query.trim() || t('untitledDocument');

      /**
       * `context.range` is two plain numbers, valid only as of THIS instant.
       * This is a COLLABORATIVE editor (Collaboration/CollaborationCursor are
       * configured on this same `editor` below): a co-editor's keystroke
       * landing ANYWHERE earlier in the document while `createMentionSiblingPage`
       * awaits the network shifts every position after it - with no action
       * required from the person who typed "@query" here. Trusting the raw
       * numbers after the `await` would delete whatever now happens to sit at
       * those offsets, not necessarily the query text at all: silently
       * deleting a collaborator's freshly-typed sentence.
       *
       * Every transaction dispatched on this editor between now and the
       * moment the range is actually used is folded into one running
       * `Mapping` (see `trackRange` in text-documents/preserve-range.ts,
       * shared with the mobile link-editor and slash-command flows), and the
       * range is mapped through it right before use rather than trusted as
       * captured. Re-deriving the range by searching for the query text
       * instead was rejected: two identical strings in one paragraph would
       * make that wrong in a different way.
       */
      const rangeTracker = trackRange(context.editor, context.range);

      try {
        const created = await createMentionSiblingPage(newTitle);
        const mappedRange = rangeTracker.resolve();
        rangeTracker.stop();
        // Committed into THIS document before anything about navigation runs.
        insertMentionAtRange(context.editor, mappedRange, { id: created.id, label: newTitle });
        const target = created.slug || created.id;
        // `mentionFocus` is read once by the freshly-mounted instance the path
        // change below produces (view-remount.ts keys the text-document view
        // on `route.path`) - see `shouldFocusAfterMentionCreate` near `load()`.
        await router.push({ name: 'text-document', params: { id: target }, query: { mentionFocus: '1' } });
      } catch (e: any) {
        rangeTracker.stop();
        // Nothing was deleted and nothing was inserted above: the typed
        // "@query" text is exactly what it was before this ran.
        showToast(e?.message || t('mentionCreatePageFailed'), 'error');
      }
    };

    /**
     * TITLE RESOLUTION AND STALENESS (front task 9).
     *
     * `label` on a mention node is a snapshot from insert time; the CURRENT
     * title is authoritative. This map is the live source `mention-node.ts`'s
     * node view reads through `resolveMention` - mutated in place (like
     * `headingCollapseLabels` above) rather than replaced, and repainting is
     * forced afterwards by dispatching a no-op transaction, which is the hook
     * ProseMirror gives every custom node view's `update()` on every
     * transaction regardless of whether ITS node changed (see the comment on
     * `addNodeView` in mention-node.ts).
     */
    const mentionResolutions = new Map<string, MentionResolution>();
    const resolveMentionTitle = (id: string) => mentionResolutions.get(id);

    async function loadMentionResolutions() {
      try {
        const result = await textDocuments.mentions(resolvedId.value);
        mentionResolutions.clear();
        for (const item of (result?.items || [])) mentionResolutions.set(item.id, item);
      } catch {
        // Resolution not loaded: mention-node.ts falls back to each node's
        // stored label rather than an empty mention or a spinner.
        return;
      } finally {
        // Force every existing mention node view to repaint from the map
        // just written, even though no document content changed.
        // Guarded as one lookup, not `editor.value?.view.dispatch(...)`: the
        // fetch can resolve after the view has been destroyed (component
        // unmounted, `.view` gone but `editor.value` itself still set), and
        // evaluating `.state.tr` on a destroyed view is its own crash.
        const view = editor.value?.view;
        if (view) view.dispatch(view.state.tr);
      }
    }

    /**
     * FOCUS AFTER NAVIGATING FROM A MENTION-CREATED PAGE (front task 8).
     *
     * There is no existing "focus after navigation" pattern in this app to
     * reuse. Text documents remount on every path change - view-remount.ts
     * keys this view on `route.path` specifically so the editor, the Y.Doc
     * and the socket get rebuilt for the new document rather than reused -
     * which makes this tractable: the new page is a brand new component
     * instance, and this reads its OWN `route.query.mentionFocus` once, at
     * setup time (never re-read later, so it cannot re-fire on a later
     * `load()` such as the reload `handleReject` triggers after a conflict).
     *
     * The flag is consumed after `load()` has put the document's actual
     * content into the editor, not before: focusing any earlier would move
     * the caret into a still-empty editor moments before the Yjs snapshot
     * lands.
     */
    /**
     * REOPEN SHARE AFTER THE SLUG-SAVE REMOUNT (front task 9). Same one-shot
     * query-param technique as shouldFocusAfterMentionCreate right below,
     * for the same underlying reason: this view remounts on every path
     * change, so any in-memory UI state (like the Share sheet being open)
     * set before a canonicalising router.replace is gone on the other side
     * of it unless something explicitly restores it.
     */
    const shouldReopenShareAfterRemount = route.query?.openShare === '1';
    let reopenShareConsumed = false;
    function reopenShareIfPending(preferredId: string) {
      if (!shouldReopenShareAfterRemount || reopenShareConsumed) return;
      if (role.value !== 'owner') return;
      reopenShareConsumed = true;
      showShare.value = true;
      const { openShare: _openShare, ...restQuery } = route.query || {};
      replaceAddress({ name: 'text-document', params: { id: preferredId }, query: restQuery });
    }

    const shouldFocusAfterMentionCreate = route.query?.mentionFocus === '1';
    let mentionCreateFocusConsumed = false;
    /** `preferredId` is `load()`'s own canonical id (slug if it has one) - the same value its own canonicalising `router.replace` uses. */
    function focusAfterMentionCreateIfPending(preferredId: string) {
      if (!shouldFocusAfterMentionCreate || mentionCreateFocusConsumed) return;
      if (!canEditContent.value) return;
      mentionCreateFocusConsumed = true;
      void nextTick(() => {
        editor.value?.chain().focus('end').run();
      });
      // One-shot flag, consumed: stripped so it cannot linger in a URL that
      // gets shared or bookmarked.
      const { mentionFocus: _mentionFocus, ...restQuery } = route.query || {};
      replaceAddress({ name: 'text-document', params: { id: preferredId }, query: restQuery });
    }

    /**
     * A link to another document. On the web it opens in a NEW TAB, so the
     * document you're in stays where it was; in the Android app and on the
     * phone layout (no real tabs there) it opens in place. A blocked popup
     * falls back to opening in place rather than doing nothing. Opened
     * without "noopener" in the features only because window.open then
     * always returns null (no way to see a block); the opener link is cut
     * right after instead.
     */
    const navigateToMention = (id: string) => {
      const location = { name: 'text-document', params: { id } } as const;
      if (!Capacitor.isNativePlatform() && !isMobileEditorLayout()) {
        const tab = window.open(router.resolve(location).href, '_blank');
        if (tab) {
          tab.opener = null;
          return;
        }
      }
      router.push(location).catch(() => {});
    };

    /**
     * The access-request seam (ruling R3), now wired to AccessRequestDialog.vue
     * (front task 11) - shared by an inaccessible MENTION click
     * (mention-node.ts's `onInaccessibleClick`) and an inaccessible BACKLINK
     * click (`onBacklinkClick` below): same disclosure rule, same dialog,
     * one seam.
     */
    const pendingMentionAccessRequest = ref<{ id: string; label: string } | null>(null);
    const handleMentionInaccessibleClick = (payload: { id: string; label: string }) => {
      pendingMentionAccessRequest.value = payload;
    };

    /**
     * BACKLINKS (front task 10). `backlinksLoaded` gates the template so an
     * empty array default is never rendered as "no backlinks" before the
     * fetch has actually resolved - the same false-empty-flash concern
     * `loadMentionResolutions` doesn't have to worry about (it repaints
     * existing nodes rather than gating a v-if).
     */
    const backlinks = ref<BacklinkItem[]>([]);
    const backlinksLoaded = ref(false);
    const backlinksIcon = lucideIcon(EDITOR_GLYPHS.link);
    // Collapsed by default: an empty (or even a non-empty) backlinks section
    // was previously always expanded, taking a fixed chunk of vertical space
    // below every document regardless of whether the reader cares. The count
    // is always visible in the collapsed row, so there's still no
    // "never mentioned" vs. "mentioned, not indexed yet" ambiguity (ruling R1).
    const backlinksExpanded = ref(false);
    const toggleBacklinksExpanded = () => {
      backlinksExpanded.value = !backlinksExpanded.value;
    };

    async function loadBacklinks() {
      try {
        const result = await textDocuments.backlinks(resolvedId.value);
        backlinks.value = result?.items || [];
      } catch {
        // Same fallback as loadMentionResolutions: an empty list, not a
        // crash and not a stale one left showing.
        backlinks.value = [];
      } finally {
        backlinksLoaded.value = true;
      }
    }

    /** Accessible source: navigate, same as an accessible mention. Inaccessible: same dialog seam as a mention (R3/R4). */
    const onBacklinkClick = (item: BacklinkItem) => {
      if (item.accessible) {
        navigateToMention(item.id);
        return;
      }
      handleMentionInaccessibleClick({ id: item.id, label: item.title });
    };

    const mentionNodeLabels = { inaccessible: '', deleted: '' };
    const paintMentionNodeLabels = () => {
      mentionNodeLabels.inaccessible = t('mentionInaccessibleTooltip');
      mentionNodeLabels.deleted = t('mentionDeletedTooltip');
    };
    paintMentionNodeLabels();
    watch(locale, paintMentionNodeLabels);

    /**
     * CAPACITY.
     *
     * The ceiling is enforced HERE and nowhere else. A text document is a Yjs
     * CRDT: an update the server has received was already applied by the
     * client that sent it, so a server-side refusal cannot take the block
     * back - it only leaves that client with a document nobody else has. The
     * guard filters the transaction before the editor applies it, which is
     * the last moment at which "no" is still free.
     *
     * `blockCount` follows the document rather than the keyboard, so it is
     * right after a collaborator's edit and after the initial state loads.
     * The limit and the threshold both come from the shared contract; the
     * threshold is never written down here.
     */
    const capacityLimit = MAX_TOP_LEVEL_BLOCKS;
    const blockCount = ref(0);
    const continuingPage = ref(false);
    const refreshBlockCount = () => {
      blockCount.value = editor.value?.state?.doc?.childCount ?? blockCount.value;
    };
    const capacityNotice = computed(() => {
      const level = capacityLevel(blockCount.value, capacityLimit);
      if (level === 'ok') return null;
      return { level, text: level === 'full' ? t('capacityFull') : t('capacityNearlyFull') };
    });
    // A refused keystroke can repeat as fast as a held Enter key; the banner
    // is the standing explanation and the toast only has to be noticed once.
    let lastCapacityToastAt = 0;
    const onCapacityBlocked = () => {
      refreshBlockCount();
      const now = Date.now();
      if (now - lastCapacityToastAt < 2000) return;
      lastCapacityToastAt = now;
      showToast(t('capacityBlocked'), 'error');
    };

    /**
     * REDO WORKAROUND (front task: header buttons - found while testing
     * Redo specifically, since Undo alone never exposed the bug). Confirmed
     * live, not just in jsdom: after any undo, canRedo() reads false
     * forever - not a selection/table-specific bug, every content type hits
     * it the same way.
     *
     * Root cause, traced into @tiptap/extension-collaboration and yjs
     * themselves (both third-party, nothing here caused it): that
     * extension ships its own "quick fix... thanks to @hamflx" (see its
     * source, citing yjs/y-prosemirror issues #114/#102) for a ProseMirror
     * EditorView being constructed/destroyed more than once for what's
     * logically a single mount. y-prosemirror's own yUndoPlugin view calls
     * `undoManager.destroy()` on teardown, which does
     * `trackedOrigins.delete(this)` - removing the UndoManager from its
     * OWN trackedOrigins set, which Yjs's constructor had added it to.
     * Redo only records anything when the undo's own resulting transaction
     * passes that trackedOrigins check, so this delete breaks redo outright.
     *
     * The extension's own `restore()` closure is supposed to undo this, but
     * doesn't reliably here - confirmed live that self-tracking can still
     * be missing well after mount (measured true right at onCreate, false
     * again by the time of the first edit), meaning more than one
     * destroy/rebuild cycle happens across this app's actual load
     * sequence, not just the single cycle the library's own fix accounts
     * for. Fixing it once at mount isn't enough - ensureRedoTracked() re-
     * asserts the one broken invariant (self stays in trackedOrigins)
     * right before every place that reads or acts on it, so it self-heals
     * regardless of how many times the library's own machinery breaks it
     * in between.
     *
     * Safe to delete once @tiptap/extension-collaboration/y-prosemirror
     * actually fix upstream issues #114/#102 for this app's real
     * multi-cycle EditorView lifecycle (not just the single cycle their
     * current "quick fix" covers) and the dependency is bumped past that
     * fix.
     */
    function ensureRedoTracked(current: Editor | undefined): void {
      // current?.state guards the same gap canUndo/canRedo do: several
      // TextDocumentView.test.ts fixtures mock the editor object down to
      // only a handful of methods, with no real ProseMirror `state` at all.
      const undoManager = current?.state && yUndoPluginKey.getState(current.state)?.undoManager;
      if (undoManager && !undoManager.trackedOrigins.has(undoManager)) {
        undoManager.trackedOrigins.add(undoManager);
      }
    }

    /**
     * UNDO/REDO (front task: header buttons). `editor.can().undo()` reads
     * the Collaboration extension's own y-prosemirror UndoManager (StarterKit's
     * own History is disabled below - `history: false` - specifically so
     * this collaborative one is the only one, the same one already backing
     * the table-undo test in TextDocumentView.table.test.ts). That
     * dry-run flag lives inside Yjs's UndoManager state, not a Vue ref, so
     * nothing re-evaluates canUndo/canRedo on its own - editorTransactionTick
     * is bumped on every transaction (onUpdate below) purely to give these
     * two computeds a reactive dependency to re-run on.
     */
    const editor = useEditor({
      editable: true,
      extensions: createTextDocumentExtensions({
        t,
        locale,
        headingCollapseLabels,
        tableOfContentsLabels,
        headingLinkNodeLabels,
        getDocumentId: () => resolvedId.value,
        getImageToken: () => imageToken.value || '',
        onImageError: (imageId, src) => handleImageError(imageId, src),
        onNavigateHeading: navigateToHeadingLink,
        slashController,
        slashLabel,
        requestImage: () => openImagePicker(),
        resolveMention: resolveMentionTitle,
        onNavigateMention: navigateToMention,
        onMentionInaccessible: handleMentionInaccessibleClick,
        mentionNodeLabels,
        mentionController,
        searchMentionCandidates,
        searchHeadings,
        onCreateMentionPage: (query, context) => void handleMentionCreatePage(query, context),
        insertMention: (ed, range, item) => {
          if (item.driveFileId) {
            void handleMentionDriveFile(ed, range, item.driveFileId, item.title);
            return;
          }
          insertMentionAtRange(ed, range, { id: item.id, label: item.title });
          mentionResolutions.set(item.id, { id: item.id, title: item.title, accessible: true, deleted: false });
          const view = ed.view;
          if (view) view.dispatch(view.state.tr);
        },
        mentionResolutions,
        renderDragHandle,
        onDragNodeChange,
        capacityLimit,
        onCapacityBlocked,
        ydoc,
        awarenessProvider,
        collaborationUser: { name: currentUser.value?.name, email: currentUser.value?.email },
      }),
      onCreate: ({ editor: createdEditor }) => {
        refreshBlockCount();
        ensureRedoTracked(createdEditor);
        ensureHeadingIds(createdEditor);
        void nextTick(() => syncActiveOutlineHeading(createdEditor));
      },
      onFocus: ({ editor: focusedEditor }) => {
        hasCaret.value = true;
        syncActiveOutlineHeading(focusedEditor);
      },
      // Fires for a remote collaborator's change as well as this user's, so
      // the count is the document's, not this keyboard's.
      onUpdate: () => { refreshBlockCount(); editorTransactionTick.value++; scheduleListArrows(); },
      onSelectionUpdate: ({ editor }) => {
        syncActiveOutlineHeading(editor);
        scheduleListArrows();
        if (!canEditContent.value) return;
        const selection = editor.state.selection;
        sendAwareness({ anchor: selection.anchor, head: selection.head });
      },
      editorProps: {
        handleClick: (_view, _pos, event) => handleEditorLinkClick(event),
        handleDOMEvents: {
          mousedown: () => {
            closeLinkEditorOnDocumentInput();
            return false;
          },
          keydown: (view, event) => {
            closeLinkEditorOnDocumentInput();
            return handleLayoutShortcut(view, event);
          },
          /**
           * Refuses the browser's own "drag this selection" behaviour:
           * highlighted text is native-draggable by default in every
           * browser, no `draggable` attribute needed, and there is no CSS
           * property that turns it off without also breaking selection
           * itself (`user-select: none` would). Block reordering must go
           * through the drag handle only (@tiptap/extension-drag-handle's
           * own `dragstart` listener, bound to the SEPARATE handle element
           * this editor renders OUTSIDE `view.dom` - see renderDragHandle
           * above) - entirely unaffected by this, since it never reaches
           * this handler at all.
           *
           * Scoped to a non-empty TextSelection specifically: a
           * NodeSelection (what the handle's own drag sets up on THIS
           * view's selection before its native dragstart fires) is left
           * alone, falling through to ProseMirror's own handling - the
           * one thing this must never block. Copy/paste, links and inline
           * formatting never go through `dragstart` at all, so none of
           * them are touched by this.
           */
          dragstart: (view, event) => {
            const { selection } = view.state;
            if (selection instanceof TextSelection && !selection.empty) {
              event.preventDefault();
              return true;
            }
            return false;
          },
        },
      },
    });
    readEditor = () => editor.value ?? null;

    // Both use ?.can?.(), not just ?.value?. - the Collaboration extension
    // (real production editors) always has .can(), but the several
    // TextDocumentView.test.ts fixtures mock the editor object down to only
    // the handful of methods each of THEIR OWN tests exercises, and don't
    // include .can() at all.
    const canUndo = computed(() => { void editorTransactionTick.value; return !!editor.value?.can?.().undo(); });
    const canRedo = computed(() => {
      void editorTransactionTick.value;
      ensureRedoTracked(editor.value);
      return !!editor.value?.can?.().redo();
    });
    // .chain().focus() first, same as every other toolbar command in this
    // file (tableAddRow etc.) - keeps focus (and with it, the mobile
    // keyboard/no layout jump) on the editor rather than the button just
    // clicked, and undo/redo apply against the editor's own selection
    // either way since ProseMirror's selection isn't tied to DOM focus.
    const undoEdit = () => { editor.value?.chain().focus().undo().run(); };
    const redoEdit = () => { ensureRedoTracked(editor.value); editor.value?.chain().focus().redo().run(); };

    const {
      connected,
      currentRevision,
      pendingUpdatesCount,
      connect,
      disconnect,
      sendUpdate,
      sendAwareness,
      resync,
      halt,
      onRemoteUpdate,
      onRoomState,
      onReject,
      onAck,
      setRevision,
      clearPendingUpdates,
      probe: probeSocket,
    } = useTextDocumentSocket(resolvedId);
    // Liveness and the tab's state (docs/app-tabs-plan.md).
    if (!isFileMode) {
      useLivenessChecks(probeSocket);
      watch(() => connected.value, (on) => tab.setStatus(on ? 'online' : 'reconnecting'), { immediate: true });
    }

    const viewMode = ref<'editor' | 'source'>('editor');
    const sourceTextareaRef = ref<HTMLTextAreaElement | null>(null);
    const sourceLoading = ref(false);
    const sourceLoadError = ref('');
    const sourceActionError = ref('');
    const sourceSaving = ref(false);
    const sourceSaveConflict = ref(false);
    const sourceConflictRevision = ref<number | null>(null);
    const sourceConflictMarkdown = ref<string | null>(null);
    const sourceConflictCurrentHash = ref('');
    const sourceSavedContent = ref('');
    const sourceDraftContent = ref('');
    const sourceRevision = ref(0);
    const sourceHasLoaded = ref(false);
    const sourceLastSavedRevision = ref<number | null>(null);
    const isSourceDirty = computed(
      () => canEditSource.value && sourceHasLoaded.value && sourceDraftContent.value !== sourceSavedContent.value,
    );

    watch(
      [() => pendingUpdatesCount.value, () => viewMode.value === 'source' && isSourceDirty.value],
      ([count, sourceDirty]) => tab.setUnsent(count > 0 || sourceDirty),
      { immediate: true },
    );

    function applyMarkdownHtmlToEditor(text: string) {
      const normalized = (text ?? '').replace(/^\uFEFF/, '');
      const html = normalized.trim() ? (renderMarkdownForEditor(normalized)) : '';
      fileParsedHtml.value = html;
      const currentEditor = editor.value;
      if (currentEditor?.commands?.setContent) {
        applyingInitialState = true;
        try {
          currentEditor.commands.setContent(html, false);
          if (currentEditor.state?.doc) {
            ensureHeadingIds(currentEditor);
          }
          if (currentEditor.view) {
            void nextTick(() => syncActiveOutlineHeading(currentEditor));
          }
        } finally {
          applyingInitialState = false;
        }
      }
    }

    watch(editor, (currentEditor) => {
      if (!isFileMode || !currentEditor || fileParsedHtml.value === null) return;
      if (currentEditor.commands?.setContent) {
        applyingInitialState = true;
        try {
          currentEditor.commands.setContent(fileParsedHtml.value, false);
          if (currentEditor.state?.doc) {
            ensureHeadingIds(currentEditor);
          }
          if (currentEditor.view) {
            void nextTick(() => syncActiveOutlineHeading(currentEditor));
          }
        } finally {
          applyingInitialState = false;
        }
      }
    });

    const exportingMarkdown = ref(false);
    const showDocumentExport = !isFileMode && import.meta.env.VITE_QSPACE_DOCUMENT_EXPORT_ENABLED === '1';
    const showMarkdownExport = !isFileMode && (showDocumentExport || markdownMetaEnabled());
    const exportingDocument = ref(false);
    let exportController: AbortController | undefined;
    onBeforeUnmount(() => exportController?.abort());

    function hasPendingExportChanges() {
      return exportNeedsSync() || sourceSaving.value || isSourceDirty.value || title.value !== savedTitle.value;
    }

    async function exportDocument(format: 'pdf' | 'html') {
      closeDocMenu();
      if (!showDocumentExport || loading.value || exportingDocument.value || exportingMarkdown.value) return;
      if (hasPendingExportChanges()) {
        showToast(t('documentExportPending'), 'info');
        return;
      }
      const documentId = resolvedId.value;
      const originalTitle = title.value;
      const controller = new AbortController();
      exportController = controller;
      exportingDocument.value = true;
      try {
        const result = await textDocuments.exportDocument(documentId, format, controller.signal);
        if (controller.signal.aborted || documentId !== resolvedId.value) return;
        if (hasPendingExportChanges() || result.revision < currentRevision.value || originalTitle !== title.value) {
          showToast(t('documentExportPending'), 'info');
          return;
        }
        const base = safeFileName(originalTitle.replace(/\.(md|markdown|qdoc|pdf|html?)$/i, ''), t('untitledDocument'));
        const link = document.createElement('a');
        const url = URL.createObjectURL(result.blob);
        link.download = `${base}.${format}`;
        link.href = url;
        document.body.appendChild(link);
        try {
          link.click();
        } finally {
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        }
      } catch {
        if (!controller.signal.aborted && documentId === resolvedId.value) showToast(t('documentExportFailed'), 'error');
      } finally {
        exportingDocument.value = false;
        exportController = undefined;
      }
    }
    function exportName(name: string) {
      const filename = safeFileName(name, t('untitledDocument'));
      return showMarkdownExport ? filename.replace(/\.(markdown|md|qdoc)$/i, '.md') : filename;
    }
    function exportNeedsSync() {
      return pendingUpdatesCount.value > 0 || Boolean(syncIssue.value);
    }

    async function onFileDownload() {
      if (isFileMode) {
        if (!fileSource.value) return;
        if (sourceHasLoaded.value && isSourceDirty.value) {
          downloadMarkdownBlob(sourceDraftContent.value, fileSource.value.name);
          return;
        }
        try {
          await fileSource.value.download();
        } catch (err) {
          showToast(err instanceof Error && err.message ? err.message : t('driveDownloadLinkFailed'), 'error');
        }
        return;
      }
      if (sourceHasLoaded.value && isSourceDirty.value) {
        downloadMarkdownBlob(sourceDraftContent.value, exportName(title.value));
        return;
      }
      if (exportingMarkdown.value) return;
      if (showMarkdownExport && exportNeedsSync()) {
        showToast(t('exportMarkdownPending'), 'info');
        return;
      }
      exportingMarkdown.value = showMarkdownExport;
      try {
        const res = await textDocuments.getMarkdown(resolvedId.value);
        if (showMarkdownExport && (exportNeedsSync() || res.revision < currentRevision.value)) {
          showToast(t('exportMarkdownPending'), 'info');
          return;
        }
        downloadMarkdownBlob(res?.markdown ?? '', exportName(title.value || res?.title));
      } catch (err) {
        showToast(err instanceof Error && err.message ? err.message : t('driveDownloadLinkFailed'), 'error');
      } finally {
        exportingMarkdown.value = false;
      }
    }

    async function onImportFileAsDocument() {
      if (!canImportFile.value || !fileSource.value?.openAsDocument || fileConverting.value || sourceSaving.value) return;
      fileConverting.value = true;
      try {
        const text = sourceHasLoaded.value ? sourceDraftContent.value : fileLoadedText.value;
        await fileSource.value.openAsDocument(text, displayFileName(fileSource.value.name) || t('untitledDocument'));
      } catch (err) {
        showToast(err instanceof Error && err.message ? err.message : t('markdownOpenAsDocFailed'), 'error');
      } finally {
        fileConverting.value = false;
      }
    }

    const downloadFileFromDocMenu = () => {
      closeDocMenu();
      void onFileDownload();
    };
    const importFileFromDocMenu = () => {
      closeDocMenu();
      void onImportFileAsDocument();
    };

    function extractMarkdownErrorPayload(err: unknown): {
      status?: number;
      code?: string;
      currentRevision?: number;
      currentMarkdown?: string;
    } {
      if (!err || typeof err !== 'object') return {};
      const status = typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : undefined;
      const rawBody = (err as { body?: unknown; data?: unknown }).body ?? (err as { data?: unknown }).data;
      const payload = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
      return {
        status,
        code: typeof payload.code === 'string' ? payload.code : undefined,
        currentRevision: typeof payload.currentRevision === 'number' ? payload.currentRevision : undefined,
        currentMarkdown: typeof payload.currentMarkdown === 'string' ? payload.currentMarkdown : undefined,
      };
    }

    let sourceLoadSeq = 0;
    async function loadMarkdownSource(options?: { preserveDraftOnError?: boolean }) {
      const seq = ++sourceLoadSeq;
      sourceLoading.value = true;
      sourceActionError.value = '';
      if (!options?.preserveDraftOnError) {
        sourceLoadError.value = '';
        sourceHasLoaded.value = false;
        sourceSaveConflict.value = false;
        sourceConflictRevision.value = null;
        sourceConflictMarkdown.value = null;
        sourceConflictCurrentHash.value = '';
      }
      try {
        if (isFileMode) {
          if (!fileSource.value) {
            sourceLoadError.value = t('markdownFileUnavailable');
            return;
          }
          const needsFetch = Boolean(options?.preserveDraftOnError) || !fileLoadedText.value && !sourceHasLoaded.value;
          const text = needsFetch ? await fileSource.value.loadText() : fileLoadedText.value;
          if (seq !== sourceLoadSeq) return;
          fileLoadedText.value = text;
          sourceSavedContent.value = text;
          sourceDraftContent.value = text;
          sourceHasLoaded.value = true;
          sourceLoadError.value = '';
          sourceSaveConflict.value = false;
          sourceConflictRevision.value = null;
          sourceConflictMarkdown.value = null;
          sourceConflictCurrentHash.value = '';
          if (needsFetch) {
            applyMarkdownHtmlToEditor(text);
          }
          if (canEditSource.value) {
            void nextTick(() => sourceTextareaRef.value?.focus());
          }
          return;
        }
        const res = await textDocuments.getMarkdown(resolvedId.value);
        if (seq !== sourceLoadSeq) return;
        sourceSavedContent.value = res.markdown;
        sourceDraftContent.value = res.markdown;
        sourceRevision.value = res.revision;
        sourceHasLoaded.value = true;
        sourceLoadError.value = '';
        sourceSaveConflict.value = false;
        sourceConflictRevision.value = null;
        sourceConflictMarkdown.value = null;
        if (typeof res.title === 'string' && res.title && title.value === savedTitle.value) {
          title.value = res.title;
          savedTitle.value = res.title;
        }
        if (canEditContent.value) {
          void nextTick(() => sourceTextareaRef.value?.focus());
        }
      } catch (err) {
        if (seq !== sourceLoadSeq) return;
        const message = err instanceof Error && err.message ? err.message : t('markdownLoadFailed');
        if (options?.preserveDraftOnError && sourceHasLoaded.value) {
          sourceActionError.value = message;
        } else {
          sourceLoadError.value = message;
        }
      } finally {
        if (seq === sourceLoadSeq) {
          sourceLoading.value = false;
        }
      }
    }

    async function saveMarkdownSource(options?: { force?: boolean }): Promise<boolean> {
      if (!canEditSource.value || sourceSaving.value || sourceLoading.value || Boolean(sourceLoadError.value)) {
        return false;
      }
      if (!options?.force && !isSourceDirty.value) return true;
      const submittedMarkdown = sourceDraftContent.value;
      sourceSaving.value = true;
      sourceActionError.value = '';
      if (isFileMode) {
        if (!fileSource.value?.save) {
          sourceSaving.value = false;
          return false;
        }
        try {
          if (options?.force) {
            const saveOpts: MarkdownViewerSaveOptions = {
              force: true,
              ...(sourceConflictCurrentHash.value ? { currentHash: sourceConflictCurrentHash.value } : {}),
            };
            await fileSource.value.save(submittedMarkdown, saveOpts);
          } else {
            await fileSource.value.save(submittedMarkdown);
          }
          fileLoadedText.value = submittedMarkdown;
          sourceSavedContent.value = submittedMarkdown;
          sourceSaveConflict.value = false;
          sourceConflictCurrentHash.value = '';
          sourceActionError.value = '';
          applyMarkdownHtmlToEditor(submittedMarkdown);
          showToast(t('markdownSaved'), 'success');
          return true;
        } catch (err) {
          const info = extractMarkdownErrorInfo(err);
          if (info.status === 409 && info.code === 'hash_mismatch') {
            sourceSaveConflict.value = true;
            sourceConflictCurrentHash.value = info.currentHash ?? '';
            sourceActionError.value = '';
          } else {
            sourceActionError.value = err instanceof Error && err.message ? err.message : t('markdownSaveFailed');
          }
          return false;
        } finally {
          sourceSaving.value = false;
        }
      }
      const applySavedResult = (result: { revision: number; changed?: boolean }) => {
        sourceSavedContent.value = submittedMarkdown;
        sourceRevision.value = result.revision;
        sourceSaveConflict.value = false;
        sourceConflictRevision.value = null;
        sourceConflictMarkdown.value = null;
        sourceActionError.value = '';
        if (result.changed) {
          sourceLastSavedRevision.value = result.revision;
        }
        showToast(t('markdownSaved'), 'success');
      };
      const applySaveError = (err: unknown) => {
        const info = extractMarkdownErrorPayload(err);
        if (info.status === 409 && info.code === 'revision_mismatch') {
          sourceSaveConflict.value = true;
          sourceConflictRevision.value = info.currentRevision ?? null;
          sourceConflictMarkdown.value = info.currentMarkdown ?? null;
          sourceActionError.value = '';
        } else {
          sourceActionError.value = err instanceof Error && err.message ? err.message : t('markdownSaveFailed');
        }
      };
      try {
        const payload: TextDocumentPutMarkdownBody = options?.force
          ? { markdown: submittedMarkdown }
          : { markdown: submittedMarkdown, expectedRevision: sourceRevision.value };
        const result = await textDocuments.putMarkdown(resolvedId.value, payload);
        applySavedResult(result);
        return true;
      } catch (err) {
        const info = extractMarkdownErrorPayload(err);
        if (
          !options?.force
          && info.status === 409
          && info.code === 'revision_mismatch'
          && typeof info.currentRevision === 'number'
          && typeof info.currentMarkdown === 'string'
          && info.currentMarkdown === sourceSavedContent.value
        ) {
          sourceRevision.value = info.currentRevision;
          try {
            const retryResult = await textDocuments.putMarkdown(resolvedId.value, {
              markdown: submittedMarkdown,
              expectedRevision: info.currentRevision,
            });
            applySavedResult(retryResult);
            return true;
          } catch (retryErr) {
            applySaveError(retryErr);
            return false;
          }
        }
        applySaveError(err);
        return false;
      } finally {
        sourceSaving.value = false;
      }
    }

    function onSourceConflictReload() {
      if (sourceLoading.value || sourceSaving.value) return;
      void loadMarkdownSource({ preserveDraftOnError: true });
    }

    function onSourceConflictOverwrite() {
      if (sourceLoading.value || sourceSaving.value) return;
      void saveMarkdownSource({ force: true });
    }

    let switchingViewMode = false;
    async function setViewMode(next: 'editor' | 'source') {
      if (sourceSaving.value) return;
      if (next === viewMode.value || switchingViewMode) return;
      if (next === 'source') {
        closeSlashMenu();
        cancelMentionMenu();
        closeLinkEditor();
        closeLinkActionMenu();
        outlineMobileOpen.value = false;
        viewMode.value = 'source';
        hasCaret.value = false;
        editor.value?.commands?.blur?.();
        void loadMarkdownSource();
        return;
      }
      if (isSourceDirty.value) {
        switchingViewMode = true;
        try {
          const confirmed = await confirmDialog({
            title: t('textDocSourceDiscardTitle'),
            message: t('textDocSourceDiscardBody'),
            confirmLabel: t('textDocSourceDiscardConfirm'),
            cancelLabel: t('cancel'),
            danger: true,
          });
          if (!confirmed) return;
        } finally {
          switchingViewMode = false;
        }
        sourceDraftContent.value = sourceSavedContent.value;
        sourceSaveConflict.value = false;
        sourceConflictRevision.value = null;
        sourceConflictMarkdown.value = null;
        sourceConflictCurrentHash.value = '';
        sourceActionError.value = '';
      }
      sourceLoadSeq += 1;
      viewMode.value = 'editor';
      if (isFileMode) return;
      const hadSavedSourceEdit = sourceLastSavedRevision.value !== null;
      const latestSourceRevision = Math.max(sourceRevision.value, sourceLastSavedRevision.value ?? 0);
      sourceLastSavedRevision.value = null;
      if ((sourceHasLoaded.value || hadSavedSourceEdit) && latestSourceRevision > revision.value) {
        if (connected.value) {
          resync();
          void loadMentionResolutions();
        } else {
          void load();
        }
      } else if (hadSavedSourceEdit) {
        void loadMentionResolutions();
      }
    }

    function onPageKeydown(event: KeyboardEvent) {
      if (
        !tab.active.value
        || viewMode.value !== 'source'
        || showShare.value
        || showHistory.value
        || switchingViewMode
        || confirmingRouteLeave
        || Boolean(currentAppDialog?.value)
        || Boolean(currentUploadConflictDialog?.value)
      ) return;
      if (event.altKey || event.shiftKey) return;
      if ((event.ctrlKey || event.metaKey) && (layoutShortcutsEnabled() ? shortcutKey(event) === 's' : (event.key || '').toLowerCase() === 's' || event.code === 'KeyS')) {
        if (canEditSource.value) {
          event.preventDefault();
          if (isSourceDirty.value && !sourceSaving.value && !sourceLoading.value && !sourceLoadError.value) {
            void saveMarkdownSource();
          }
        }
      }
    }

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (viewMode.value === 'source' && isSourceDirty.value) {
        event.preventDefault();
        event.returnValue = '';
      }
    };

    let confirmingRouteLeave = false;
    const unregisterLeave = typeof router.beforeEach === 'function'
      ? router.beforeEach(async (to) => {
          if (Boolean(tab.key) || !tab.active.value) return true;
          if (viewMode.value !== 'source') return true;
          if (
            (to?.name === 'text-document' &&
              (to.params?.id === resolvedId.value || (slug.value && to.params?.id === slug.value))) ||
            (isFileMode && to?.name === 'markdown-file' && to.params?.key === encodedFileKey)
          ) {
            return true;
          }
          if (sourceSaving.value || confirmingRouteLeave) return false;
          if (!isSourceDirty.value) return true;
          confirmingRouteLeave = true;
          try {
            const confirmed = await confirmDialog({
              title: t('textDocSourceDiscardTitle'),
              message: t('textDocSourceDiscardBody'),
              confirmLabel: t('textDocSourceDiscardConfirm'),
              cancelLabel: t('cancel'),
              danger: true,
            });
            if (confirmed) {
              sourceDraftContent.value = sourceSavedContent.value;
              return true;
            }
            return false;
          } finally {
            confirmingRouteLeave = false;
          }
        })
      : null;

    const savingVisible = useCalmSaving(() => pendingUpdatesCount.value > 0);
    if (!isFileMode) {
      useSyncActivity({
        groupKey: `sync:doc:${id}`,
        title: () => title.value || t('activityJournalSyncDocTitle'),
        status: () => syncStatus.value.kind,
        detail: () => syncStatusTitle.value,
      });
    }

    function syncEditorEditable() {
      if (loading.value) return;
      editor.value?.setEditable(!isFileMode && canEditContent.value && !replacedOnServer.value);
    }

    watch([canEditContent, editor, loading, replacedOnServer], syncEditorEditable, { immediate: true });

    ydoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (isFileMode || !canEditContent.value || applyingInitialState || origin === 'remote') return;
      sendUpdate(uint8ArrayToBase64(update));
    });

    async function load() {
      if (isFileMode) {
        try {
          loading.value = true;
          accessDenied.value = false;
          fileLoadError.value = '';
          const source = getMarkdownFileSource(fileKey!) ?? (await restoreMarkdownFileSource(fileKey!));
          if (!source) {
            fileSource.value = null;
            title.value = t('untitledDocument');
            fileLoadError.value = t('markdownFileUnavailable');
            return;
          }
          fileSource.value = source;
          title.value = displayFileName(source.name) || t('untitledDocument');
          savedTitle.value = title.value;
          role.value = 'read';
          const text = await source.loadText();
          fileLoadedText.value = text;
          sourceSavedContent.value = text;
          sourceDraftContent.value = text;
          sourceHasLoaded.value = true;
          sourceLoadError.value = '';
          applyMarkdownHtmlToEditor(text);
        } catch (err) {
          fileLoadError.value = err instanceof Error && err.message ? err.message : t('markdownLoadFailed');
        } finally {
          loading.value = false;
        }
        return;
      }
      try {
        accessDenied.value = false;
        const res = await textDocuments.get(resolvedId.value);
        writeNativeResourceCache('text-document', [id, res.document.id, res.document.slug || ''], res);
        resolvedId.value = res.document.id;
        const token = res.imageToken || (res as any).document?.imageToken;
        const expiresAt = res.imageTokenExpiresAt || (res as any).document?.imageTokenExpiresAt;
        if (token) {
          setImageToken(token, expiresAt);
        }
        markResourceOpened('text-document', res.document.id);
        slug.value = res.document.slug || null;
        slugInput.value = slug.value || '';
        title.value = res.document.title || 'Untitled document';
        folderId.value = res.document.folderId || null;
        savedTitle.value = title.value;
        role.value = res.role;
        revision.value = res.document.revision ?? 0;
        setRevision(revision.value);
        visibility.value = res.document.visibility || 'private';
        allowPublicEdit.value = !!res.document.allowPublicEdit;
        listedInPublic.value = res.document.listedInPublic === true;
        publicHidden.value = res.document.publicHidden === true;
        savedVisibility = visibility.value;
        passwordAccessEnabled.value = !!res.document.passwordAccessEnabled;
        passwordAccessRole.value = res.document.passwordAccessRole || 'read';
        const state = res.document.snapshot?.yjsState;
        if (state) {
          applyingInitialState = true;
          Y.applyUpdate(ydoc, base64ToUint8Array(state), 'remote');
          applyingInitialState = false;
        }
        const preferred = slug.value || res.document.id;
        tab.registerAlias(res.document.id);
        tab.registerAlias(preferred);
        if (route.params.id !== preferred) replaceAddress({ name: 'text-document', params: { id: preferred }, query: route.query });
        editor.value?.setEditable(canEditContent.value && !replacedOnServer.value);
        refreshBlockCount();
        focusAfterMentionCreateIfPending(preferred);
        reopenShareIfPending(preferred);
        void loadMentionResolutions();
        // Only reached once `textDocuments.get` above has succeeded - i.e.
        // the caller can read THIS document. Backlinks are not a side
        // channel around that check: moving this call earlier (or into the
        // catch branch below) would fetch them for a document the reader
        // was just refused.
        void loadBacklinks();
        if (res.role === 'owner') await loadPermissions();
        if (!socketInitialized) {
          socketInitialized = true;
          connect();
          onRemoteUpdate((encodedUpdate, nextRevision) => {
            const hadPending = hasPendingUpdates(ydoc);
            Y.applyUpdate(ydoc, base64ToUint8Array(encodedUpdate), 'remote');
            revision.value = nextRevision;
            // An update that depends on one this client never received is
            // parked by Yjs, not shown - and so is every later edit from the
            // same author. Pull the full state instead of waiting for a reload.
            // Only when pending first appears: an update lost on the server
            // too leaves pending no resync can fill, and re-joining on every
            // later update would loop.
            if (!hadPending && hasPendingUpdates(ydoc)) resync();
          });
          // Every (re)join: catch up on whatever happened between the REST
          // load (or the disconnect) and this join, then hand the server any
          // local edits it never acked.
          onRoomState(({ yjsState }) => {
            revision.value = currentRevision.value;
            if (!yjsState) return;
            const merged = mergeServerState(ydoc, base64ToUint8Array(yjsState), 'remote');
            if (merged.kind === 'diverged') {
              // Content was replaced server-side (MCP/REST replace or a history
              // restore): this ydoc can no longer be merged, only reloaded.
              halt();
              replacedOnServer.value = true;
              syncIssue.value = 'conflict';
              showToast(t('documentReplacedReload'), 'error');
              return;
            }
            if (merged.missing && canEditContent.value) sendUpdate(uint8ArrayToBase64(merged.missing));
          });
          onAck((ack) => {
            revision.value = ack.revision;
            syncIssue.value = '';
          });
          onReject((reject) => {
            void handleReject(reject);
          });
        }
      } catch (e: any) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          accessDenied.value = true;
          gatePasswordAccessEnabled.value = (e as ApiError).body?.passwordAccessEnabled;
          return;
        }
        if (e instanceof ApiError && e.status === 404) {
          // Deleted (or never was): its tab must not stay in the list.
          tab.forget();
          if (tab.active.value) await router.replace({ name: 'dashboard', query: { type: 'text-document' } });
          return;
        }
        if (hydratedFromCache.value) {
          cacheStatus.value = { kind: 'error', text: t('failedRefreshCached') };
          return;
        }
        throw e;
      } finally {
        loading.value = false;
        if (cacheStatus.value?.kind === 'refreshing') {
          cacheStatus.value = { kind: 'success', text: t('documentUpdated') };
          cacheStatusTimeout = setTimeout(() => { cacheStatus.value = null; }, 3000);
        }
      }
    }

    async function handleReject(reject: TextDocumentReject) {
      if (reject.reason === 'timeout' && reject.pending?.update) {
        try {
          const result = await textDocuments.applyUpdate(resolvedId.value, reject.clientUpdateId || crypto.randomUUID(), reject.pending.update);
          revision.value = result.revision ?? revision.value;
          setRevision(revision.value);
          showToast('Realtime timed out. Saved through REST fallback.', 'success');
          return;
        } catch (e: any) {
          syncIssue.value = 'conflict';
          showToast(e.message || 'Failed to save document update', 'error');
          return;
        }
      }
      syncIssue.value = 'conflict';
      clearPendingUpdates();
      showToast('Document realtime update was rejected. Reloading latest version.', 'error');
      await load();
      syncIssue.value = '';
    }

    async function saveTitle() {
      if (!canEditContent.value || title.value === savedTitle.value) return;
      const updated = await textDocuments.update(resolvedId.value, { title: title.value });
      savedTitle.value = updated.title || title.value;
      showToast('Title saved', 'success');
    }

    /**
     * TITLE WRAPPING (bug: a long title was silently cut off instead of
     * wrapping). The editable title is a `<textarea>`, not the `<input>` it
     * used to be - an `<input>` is fundamentally single-line and can never
     * wrap, no matter the CSS. A textarea wraps on its own; it just does not
     * grow its own height with content, so this measures the content
     * (`scrollHeight`) and sets the element's height to match on every
     * change to `title`, from any source: typing, undo, or `load()` setting
     * the initial value from the server.
     */
    const titleTextareaRef = ref<HTMLTextAreaElement | null>(null);
    function autosizeTitleTextarea(): void {
      const el = (titleTextareaRef.value as unknown as { field?: HTMLTextAreaElement | null } | null)?.field
        ?? titleTextareaRef.value;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
    watch(title, (value) => {
      // A textarea, unlike the input it replaced, lets a paste carry literal
      // newlines into this single-line field. Collapsed here so `title`
      // itself never contains one - it still visually wraps across several
      // lines via CSS, but every OTHER place this string is shown as a
      // single line (Dashboard cards, search results, the browser tab title)
      // stays safe from an embedded line break it never had to handle before.
      const sanitized = value.replace(/[\r\n]+/g, ' ');
      if (sanitized !== value) {
        title.value = sanitized;
        return; // re-triggers this watcher, which then falls through to resize
      }
      // scrollHeight needs the browser to have actually laid out the
      // CURRENT content before it means anything - a frame gives that, the
      // same guarantee already established for this class of bug in
      // `focusHeading` (table-of-contents.ts).
      requestAnimationFrame(autosizeTitleTextarea);
    });
    /**
     * MOUNT, and any LATER width change: watching the ref alone (fires once,
     * the instant `v-if` mounts the element) undersized this in a live
     * browser - measured live, the textarea's own width was 422px right at
     * mount and 362px from ~300ms on (the outline panel/sidebar chrome
     * still settling), and nothing re-measures once `title` itself has
     * stopped changing. A ResizeObserver on the textarea itself catches
     * BOTH: its first callback fires with the initial size (replacing a
     * separate on-mount call), and any FURTHER real width change - this
     * settling, a later window resize, the outline panel opening/closing -
     * re-triggers it the same way. Filtered to WIDTH specifically so this
     * function's OWN height writes (this observer's only other kind of
     * self-generated entry) never re-trigger it.
     */
    let titleResizeObserver: ResizeObserver | null = null;
    let lastObservedTitleWidth = -1;
    watch(titleTextareaRef, (el) => {
      titleResizeObserver?.disconnect();
      titleResizeObserver = null;
      const field = (el as unknown as { field?: HTMLTextAreaElement | null } | null)?.field ?? el;
      if (!field) return;
      if (typeof ResizeObserver === 'undefined') {
        requestAnimationFrame(autosizeTitleTextarea); // best effort without it
        return;
      }
      lastObservedTitleWidth = -1;
      titleResizeObserver = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width ?? -1;
        if (width === lastObservedTitleWidth) return;
        lastObservedTitleWidth = width;
        autosizeTitleTextarea();
      });
      titleResizeObserver.observe(field);
    });
    onBeforeUnmount(() => titleResizeObserver?.disconnect());

    /**
     * How far a wide table may grow past the right edge of the text column,
     * exposed as `--text-doc-table-bleed` on the paper (style.css's
     * `.tableWrapper` rule caps its own width with it). The text column is
     * capped at a reading width and centered in whatever the outline panel
     * leaves free, so the spare room to its right depends on the window, the
     * panel's width/collapsed state and fullscreen mode - none of which CSS
     * can read from inside the column. The table itself stays left-aligned
     * with the text and only grows rightward: growing symmetrically would
     * shift the whole table left by half of every column-resize drag, so the
     * dragged border would lag behind the cursor.
     */
    const docBodyRef = ref<HTMLElement | null>(null);
    const docShellRef = ref<HTMLElement | null>(null);
    const docPaperRef = ref<HTMLElement | null>(null);
    // Keeps a stretched table clear of the window's own right edge.
    const TABLE_BLEED_RIGHT_GUTTER = 32;
    function updateTableBleed(): void {
      if (viewMode.value !== 'editor') return;
      const body = docBodyRef.value;
      const paper = docPaperRef.value;
      const column = paper?.querySelector('.ProseMirror');
      if (!body || !paper || !(column instanceof HTMLElement)) return;
      const spare = body.getBoundingClientRect().right - column.getBoundingClientRect().right;
      const bleed = Math.max(0, Math.floor(spare - TABLE_BLEED_RIGHT_GUTTER));
      paper.style.setProperty('--text-doc-table-bleed', `${bleed}px`);
    }
    let tableBleedObserver: ResizeObserver | null = null;
    watch([docBodyRef, docShellRef, docPaperRef], ([body, shell, paper]) => {
      tableBleedObserver?.disconnect();
      tableBleedObserver = null;
      if (!body || !shell || !paper) return;
      if (typeof ResizeObserver !== 'undefined') {
        tableBleedObserver = new ResizeObserver(() => updateTableBleed());
        tableBleedObserver.observe(body);
        tableBleedObserver.observe(shell);
      }
      updateTableBleed();
    });
    // The outline panel can move the (fixed-width) column sideways without
    // resizing the body or the shell, which is all the observer watches; and
    // the editor's own `.ProseMirror` element can mount after the paper does.
    watch([outlineWidth, outlinePanelOpen, outlineIsDesktop, fullscreenDoc, editor, viewMode], () => {
      void nextTick(updateTableBleed);
    });
    onBeforeUnmount(() => tableBleedObserver?.disconnect());

    async function loadPermissions() {
      permissions.value = await textDocuments.permissions(resolvedId.value);
    }

    async function saveAccessSettings() {
      // Made public: not in the Public directory until the owner ticks it.
      if (visibility.value === 'public' && savedVisibility !== 'public') listedInPublic.value = false;
      await textDocuments.update(resolvedId.value, {
        visibility: visibility.value,
        allowPublicEdit: allowPublicEdit.value,
        listedInPublic: listedInPublic.value,
      });
      savedVisibility = visibility.value;
      await load();
    }

    async function saveSlug() {
      if (role.value !== 'owner' || !slugFormatIsValid(slugInput.value)) return;
      slugError.value = '';
      savingSlug.value = true;
      try {
        const updated = await textDocuments.update(resolvedId.value, { slug: slugInput.value.trim() || null });
        slug.value = updated.slug || null;
        slugInput.value = slug.value || '';
        /**
         * ROOT CAUSE (front task 9, "custom link doesn't save"): the slug DID
         * persist correctly (verified: PUT saves it, GET-by-id and
         * GET-by-slug both resolve it, it survives a reload, conflicts and
         * invalid input already surfaced clear errors) - what was actually
         * broken is that changing the URL below remounts this ENTIRE view
         * (view-remount.ts keys text-document on route.path, so the editor/
         * Y.Doc/socket rebuild correctly for the canonicalised URL), which
         * resets `showShare` to its default `false`. The Share sheet the
         * user was just typing in vanished right after a successful Save,
         * reading as "it didn't work" even though the data was fine.
         * `openShare=1` is the same one-shot-query-param technique already
         * used for `mentionFocus` above: consumed once by
         * reopenShareIfPending() after the fresh mount's load() resolves,
         * then stripped so it never lingers in a shareable URL.
         */
        if (tab.key) {
          // Tab mode: the new slug is the same tab, so the page is not remounted
          // and the Share sheet simply stays open - no openShare round trip.
          tab.registerAlias(slug.value || resolvedId.value);
          replaceAddress({ name: 'text-document', params: { id: slug.value || resolvedId.value }, query: route.query });
        } else {
          await router.replace({ name: 'text-document', params: { id: slug.value || resolvedId.value }, query: { ...route.query, openShare: '1' } });
        }
        showToast(t('linkSaved'), 'success');
      } catch (e: any) {
        slugError.value = e.message || t('linkSaveFailed');
        showToast(e.message || t('linkSaveFailed'), 'error');
      } finally {
        savingSlug.value = false;
      }
    }

    async function doShare() {
      if (!shareEmail.value) return;
      await textDocuments.share(resolvedId.value, shareEmail.value, shareRole.value);
      shareEmail.value = '';
      await loadPermissions();
      showToast('Access granted', 'success');
    }

    async function doRevoke(userId: string) {
      await textDocuments.revoke(resolvedId.value, userId);
      await loadPermissions();
      showToast('Access revoked', 'success');
    }

    async function savePasswordAccess() {
      await textDocuments.update(resolvedId.value, {
        passwordAccessEnabled: passwordAccessEnabled.value,
        passwordAccessPassword: passwordAccessPassword.value || undefined,
        passwordAccessRole: passwordAccessRole.value,
      });
      passwordAccessPassword.value = '';
      showToast('Password access saved', 'success');
      await load();
    }

    async function loginWithDocumentPassword(password: string) {
      checkingResourcePassword.value = true;
      try {
        const result = await auth.resourcePasswordLogin({
          resourceType: 'text-document',
          resourceId: resolvedId.value,
          password,
        });
        setToken(result.token, result.user?.role || 'user', result.user?.accessMode || 'resource-password', result.user);
        loading.value = true;
        await load();
      } catch (e: any) {
        showToast(e.message || t('accessGateInvalidPassword'), 'error');
      } finally {
        checkingResourcePassword.value = false;
      }
    }

    async function requestDocumentAccess(requestedRole: 'read' | 'edit') {
      if (!isAuthenticated()) {
        showToast(t('accessGateLoginRequired'), 'error');
        return;
      }
      requestingAccess.value = true;
      try {
        await accessRequests.create({ resourceType: 'text-document', resourceId: resolvedId.value, requestedRole });
        accessRequestSent.value = true;
        showToast(t('accessGateRequestSentToast'), 'success');
      } catch (e: any) {
        showToast(e.message || t('accessGateRequestFailed'), 'error');
      } finally {
        requestingAccess.value = false;
      }
    }

    async function loadHistory() {
      historyLoading.value = true;
      try {
        const result = await textDocuments.history(resolvedId.value, 50, 0);
        historyItems.value = result.items || [];
      } catch (e: any) {
        showToast(e.message || 'Failed to load history', 'error');
      } finally {
        historyLoading.value = false;
      }
    }

    async function toggleHistory() {
      showHistory.value = !showHistory.value;
      if (showHistory.value && !historyItems.value.length) await loadHistory();
    }
    const closeHistory = () => { showHistory.value = false; };
    const onHistoryEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeHistory();
    };
    watch(showHistory, (open) => {
      if (open) window.addEventListener('keydown', onHistoryEscape);
      else window.removeEventListener('keydown', onHistoryEscape);
    });
    onBeforeUnmount(() => window.removeEventListener('keydown', onHistoryEscape));

    async function openHistoryEntry(entry: any) {
      try {
        selectedHistory.value = await textDocuments.historySnapshot(resolvedId.value, entry.revision);
      } catch (e: any) {
        showToast(e.message || 'Failed to load history snapshot', 'error');
      }
    }

    async function restoreSelectedHistory() {
      if (!selectedHistory.value) return;
      const ok = await confirmRestoreRevision(selectedHistory.value.revision);
      if (!ok) return;
      restoringHistory.value = true;
      try {
        await textDocuments.restoreHistorySnapshot(resolvedId.value, selectedHistory.value.revision);
        selectedHistory.value = null;
        await load();
        if (viewMode.value === 'source') await loadMarkdownSource();
        await loadHistory();
        showToast('Document restored', 'success');
      } catch (e: any) {
        showToast(e.message || 'Failed to restore document', 'error');
      } finally {
        restoringHistory.value = false;
      }
    }

    const FOCUS_EDITOR_IGNORE = '[data-tippy-root], .text-doc-table-menu, button, input, textarea, select, label, a';
    function focusEditor(event?: MouseEvent) {
      if (viewMode.value !== 'editor') return;
      if (!canEditContent.value) {
        if (!isFileMode) notifyReadOnlyEditAttempt();
        return;
      }
      const target = event?.target;
      if (target instanceof Element && target.closest('.ProseMirror')) return;
      // Only a click on the paper itself means "put me in the document".
      // The bubble menus (formatting, link box, table menu - tippy popups
      // rendered inside this paper) and any control act on the caret's
      // current place: a click on one bubbling here threw the caret to the
      // document END right after - the link box lost its input to the doc
      // mid-typing, Bold on a phone scrolled the page down to the end, the
      // table menu's next arrow moved the wrong row.
      if (target instanceof Element && target.closest(FOCUS_EDITOR_IGNORE)) return;
      editor.value?.chain().focus('end').run();
    }

    /** Enter from the title field: continues into the body, not below existing content. */
    function focusEditorStart() {
      if (!canEditContent.value) return;
      if (viewMode.value === 'source') {
        sourceTextareaRef.value?.focus();
        return;
      }
      editor.value?.chain().focus('start').run();
    }

    /** Escapes text that is about to be interpolated into imported html. */
    function escapeHtmlText(value: string) {
      return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    /**
     * Writes the "continues in ..." link as the last block of THIS document.
     *
     * This is the one transaction allowed past the ceiling, and it has to be:
     * the document is full precisely when the user needs it, and a document
     * that cannot record where it continues leaves the two pages permanently
     * unconnected - a worse outcome than one block over the line.
     */
    function insertContinuationLink(href: string, text: string) {
      const instance = editor.value;
      if (!instance) return;
      instance
        .chain()
        .command(({ tr }: any) => {
          tr.setMeta(CAPACITY_OVERRIDE_META, true);
          return true;
        })
        .insertContentAt(instance.state.doc.content.size, {
          type: 'paragraph',
          content: [{ type: 'text', marks: [{ type: 'link', attrs: { href } }], text }],
        })
        .run();
      refreshBlockCount();
    }

    /**
     * CONTINUE ON A NEW PAGE - user-initiated, always.
     *
     * Automatic splitting was rejected: choosing a seam in a document two
     * people are typing in is a guess, and moving blocks in a CRDT while a
     * collaborator edits them is how content goes missing. So this creates an
     * EMPTY page, links the two together in both directions, and moves
     * nothing at all.
     */
    async function continueInNewPage() {
      if (!canEditContent.value || continuingPage.value) return;
      continuingPage.value = true;
      try {
        const currentTitle = title.value || t('untitledDocument');
        const newTitle = `${currentTitle} (${t('capacityContinuedSuffix')})`;
        let created: any;
        try {
          // Same folder as this document, per the flow's own definition.
          created = await textDocuments.create({ title: newTitle, folderId: folderId.value });
        } catch (e: any) {
          // A document can sit in a folder somebody else owns, and a new
          // document cannot be filed there. Landing at the root and saying so
          // beats refusing the only way out of a full document.
          const filingRefused =
            folderId.value && e instanceof ApiError && (e.status === 403 || e.status === 404);
          if (!filingRefused) throw e;
          created = await textDocuments.create({ title: newTitle });
          showToast(t('capacityContinuedOutsideFolder'), 'error');
        }
        const target = created.slug || created.id;
        const here = slug.value || resolvedId.value;
        // The back link is the new page's ENTIRE content: nothing is moved.
        await textDocuments.replaceContent(created.id, {
          html:
            `<p><a href="/docs/${encodeURIComponent(here)}">` +
            `${escapeHtmlText(`${t('capacityContinuedFrom')} ${currentTitle}`)}</a></p>`,
        });
        insertContinuationLink(`/docs/${target}`, `${t('capacityContinuesIn')} ${newTitle}`);
        showToast(t('capacityContinueCreated'), 'success');
        // Safe to leave now: `insertContinuationLink` above dispatched
        // synchronously, so the ydoc 'update' handler has already handed the
        // link's Yjs update to the socket. Navigating (and the unmount that
        // disconnects) happens after that, not before it.
        await router.push({ name: 'text-document', params: { id: target } });
      } catch (e: any) {
        showToast(e?.message || t('capacityContinueFailed'), 'error');
      } finally {
        continuingPage.value = false;
      }
    }

    onMounted(() => {
      if (!isFileMode) {
        const cached = readNativeResourceCache<any>('text-document', id);
        if (cached?.value?.document) {
        const res = cached.value;
        resolvedId.value = res.document.id;
        const token = res.imageToken || (res as any).document?.imageToken;
        const expiresAt = res.imageTokenExpiresAt || (res as any).document?.imageTokenExpiresAt;
        if (token) {
          setImageToken(token, expiresAt);
        }
        slug.value = res.document.slug || null;
        slugInput.value = slug.value || '';
        title.value = res.document.title || 'Untitled document';
        folderId.value = res.document.folderId || null;
        savedTitle.value = title.value;
        role.value = res.role;
        revision.value = res.document.revision ?? 0;
        setRevision(revision.value);
        visibility.value = res.document.visibility || 'private';
        allowPublicEdit.value = !!res.document.allowPublicEdit;
        listedInPublic.value = res.document.listedInPublic === true;
        publicHidden.value = res.document.publicHidden === true;
        savedVisibility = visibility.value;
        passwordAccessEnabled.value = !!res.document.passwordAccessEnabled;
        passwordAccessRole.value = res.document.passwordAccessRole || 'read';
        const state = res.document.snapshot?.yjsState;
        if (state) {
          applyingInitialState = true;
          Y.applyUpdate(ydoc, base64ToUint8Array(state), 'remote');
          applyingInitialState = false;
        }
        refreshBlockCount();
        hydratedFromCache.value = true;
        loading.value = false;
          if (cached.stale) cacheStatus.value = { kind: 'refreshing', text: t('refreshingSaved') };
        }
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('beforeunload', onBeforeUnload);
        window.addEventListener('keydown', onPageKeydown);
      }
      void load();
    });
    onBeforeUnmount(() => {
      unregisterLeave?.();
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.removeEventListener('keydown', onPageKeydown);
      }
      if (cacheStatusTimeout) clearTimeout(cacheStatusTimeout);
      disconnect();
      editor.value?.destroy();
      ydoc.destroy();
    });

    // Android system Back in a document peels one layer per press: an open
    // menu / panel / outline, then the caret (blur - the document stays open),
    // and only then leaves (main.ts). While the keyboard is up, Android spends
    // the first press hiding it before the app ever sees one.
    useBackHandler(() => {
      if (slashOpen.value) { cancelSlashMenu(); return true; }
      if (mentionOpen.value) { cancelMentionMenu(); return true; }
      if (linkEditorOpen.value) { closeLinkEditor(); return true; }
      if (linkActionOpen.value) { closeLinkActionMenu(); return true; }
      if (docMenuOpen.value) { closeDocMenu(); return true; }
      if (outlineMobileOpen.value) { closeOutlineMobile(); return true; }
      if (showShare.value) { closeShare(); return true; }
      if (showHistory.value) { closeHistory(); return true; }
      if (viewMode.value === 'source') { void setViewMode('editor'); return true; }
      if (editor.value?.isFocused || hasCaret.value) {
        editor.value?.commands.blur();
        hasCaret.value = false;
        if (editor.value) syncActiveOutlineHeading(editor.value);
        return true;
      }
      return false;
    });

    // Headroom topbar: hides smoothly on scroll down, reveals on scroll up or top-edge hover.
    // Never hides while any popover, share/history panel, mobile menu, or topbar control is open/focused.
    const topbarHidden = ref(false);
    const topbarHovering = ref(false);
    const topbarFocusWithin = ref(false);
    const topbarPinned = computed(() => (
      showShare.value
      || showHistory.value
      || docMenuOpen.value
      || outlineMobileOpen.value
      || linkEditorOpen.value
      || linkActionOpen.value
      || slashOpen.value
      || mentionOpen.value
      || topbarHovering.value
      || topbarFocusWithin.value
      || (viewMode.value === 'source' && (isSourceDirty.value || sourceSaving.value || Boolean(sourceSaveConflict.value)))
    ));
    const isTopbarHidden = computed(() => topbarHidden.value && !topbarPinned.value);

    watch(topbarPinned, (pinned) => {
      if (pinned) topbarHidden.value = false;
    });

    const revealTopbarOnEdgeHover = () => {
      topbarHovering.value = true;
      topbarHidden.value = false;
    };

    const onTopbarFocusOut = (event: FocusEvent) => {
      const current = event.currentTarget as HTMLElement | null;
      const related = event.relatedTarget as Node | null;
      if (current && related && current.contains(related)) return;
      topbarFocusWithin.value = false;
    };

    let lastHeadroomScrollY = 0;
    let headroomAnchorY = 0;
    let headroomDir: -1 | 0 | 1 = 0;
    const hasOpenTopbarPopover = () => (
      typeof document !== 'undefined'
      && Boolean(document.querySelector('.account-menu-popover, .account-menu-dropdown, .account-menu-backdrop'))
    );
    const updateTopbarHeadroom = () => {
      const el = pageRef.value;
      if (!el) return;
      const y = Math.max(0, el.scrollTop);
      if (y <= 24) {
        topbarHidden.value = false;
        lastHeadroomScrollY = y;
        headroomAnchorY = y;
        headroomDir = 0;
        return;
      }
      const step = y - lastHeadroomScrollY;
      lastHeadroomScrollY = y;
      if (step === 0) return;
      const dir: -1 | 1 = step > 0 ? 1 : -1;
      if (dir !== headroomDir) {
        headroomDir = dir;
        headroomAnchorY = y - step;
      }
      const delta = y - headroomAnchorY;
      if (delta > 12 && y > 64) {
        if (!topbarPinned.value && !hasOpenTopbarPopover()) {
          topbarHidden.value = true;
        }
        headroomAnchorY = y;
      } else if (delta < -8) {
        topbarHidden.value = false;
        headroomAnchorY = y;
      }
    };

    // The outline follows the scroll (one update per frame).
    let pageScrollFrame = 0;
    const onPageScroll = () => {
      updateTopbarHeadroom();
      if (pageScrollFrame) return;
      pageScrollFrame = requestAnimationFrame(() => {
        pageScrollFrame = 0;
        if (editor.value) syncActiveOutlineHeading(editor.value);
      });
    };
    onBeforeUnmount(() => { if (pageScrollFrame) cancelAnimationFrame(pageScrollFrame); });

    // The phone's list arrows follow the caret's item (placeListArrows above);
    // registered here, once every ref they read exists.
    watch([slashOpen, mentionOpen, hasCaret], scheduleListArrows);
    if (typeof window !== 'undefined') window.addEventListener('resize', scheduleListArrows);
    onBeforeUnmount(() => {
      if (typeof window !== 'undefined') window.removeEventListener('resize', scheduleListArrows);
      if (listArrowsFrame) cancelAnimationFrame(listArrowsFrame);
    });

    return {
      winterVisible,
      t,
      slashOpen,
      pageRef,
      onPageScroll,
      isTopbarHidden,
      topbarHovering,
      topbarFocusWithin,
      revealTopbarOnEdgeHover,
      onTopbarFocusOut,
      hasCaret,
      slashItems,
      slashIndex,
      slashMenuStyle,
      selectSlashItem,
      cancelSlashMenu,
      SLASH_MENU_ITEMS,
      mentionOpen,
      mentionItems,
      mentionIndex,
      mentionMenuStyle,
      selectMentionItem,
      pendingMentionCreate,
      pendingMentionAccessRequest,
      backlinks,
      backlinksLoaded,
      backlinksIcon,
      backlinksExpanded,
      toggleBacklinksExpanded,
      onBacklinkClick,
      mentionDocumentIcon: lucideIcon(EDITOR_GLYPHS.fileText),
      mentionHeadingIcon: lucideIcon(EDITOR_GLYPHS.listTree),
      mentionCreateIcon: lucideIcon(EDITOR_GLYPHS.filePlus),
      linkEditorOpen,
      linkEditorHadLink,
      linkInput,
      keyboardInset,
      bubbleMarkButtons,
      bubbleShouldShow,
      bubbleTippyOptions,
      applyBubbleMark,
      tableMenuShouldShow,
      tableMenuGetReferenceClientRect,
      listArrows,
      listMove,
      canUndo,
      canRedo,
      undoEdit,
      redoEdit,
      tableAddRow,
      tableAddColumn,
      tableDeleteRow,
      tableDeleteColumn,
      tableDeleteTable,
      tableMove,
      tableCanMove,
      openLinkEditor,
      removeLinkAction,
      closeLinkEditor,
      applyLink,
      removeLink,
      linkIcon: LINK_ICON,
      unlinkIcon: UNLINK_ICON,
      linkActionOpen,
      linkActionHref,
      linkActionMenuStyle,
      linkActionMenuEl,
      closeLinkActionMenu,
      copyLinkActionHref,
      openLinkActionHref,
      editLinkAction,
      handleEditorLinkClick,
      capacityIcon: lucideIcon(EDITOR_GLYPHS.triangleAlert),
      continuePageIcon: lucideIcon(EDITOR_GLYPHS.filePlus),
      capacityLimit,
      blockCount,
      capacityNotice,
      continuingPage,
      continueInNewPage,
      backTarget,
      imageInput,
      uploadingImage,
      openImagePicker,
      onImageSelected,
      onEditorPaste,
      onEditorDrop,
      loading, cacheStatus, load,
      accessDenied,
      gatePasswordAccessEnabled,
      title,
      route,
      currentUser,
      role,
      revision,
      currentRevision,
      canEditContent,
      canEditSource,
      canImportFile,
      isFileMode,
      fileSource,
      fileLoadError,
      fileConverting,
      showMarkdownExport,
      exportingMarkdown,
      exportingDocument,
      showDocumentExport,
      exportDocument,
      onFileDownload,
      onImportFileAsDocument,
      downloadFileFromDocMenu,
      importFileFromDocMenu,
      editor,
      // Testing seam only: tippy takes ownership of this element and moves
      // it in and out of an unattached popper, so `document.querySelector`
      // cannot reliably find it - reading the closure directly is the only
      // stable way to reach it.
      getDragHandleElement: () => dragHandleElement,
      connected,
      pendingUpdatesCount,
      syncStatus,
      syncStatusTitle,
      showSyncStatusHint,
      showShare,
      closeShare,
      docMenuOpen,
      docMenuStyle,
      toggleDocMenu,
      closeDocMenu,
      openAccessFromDocMenu,
      openHistoryFromDocMenu,
      documentUrl,
      copyDocumentLink,
      copyDocumentLinkFromDocMenu,
      toggleOutlinePanelFromDocMenu,
      outlinePanelOpen,
      outlineIsDesktop,
      fullscreenDoc,
      outlineMobileOpen,
      outlineEntries,
      outlineVisibleRows,
      outlineCollapsedSections,
      outlineWidth,
      outlineResizing,
      activeOutlineHeadingId,
      outlineLabels,
      toggleOutlinePanel,
      closeOutlineMobile,
      navigateFromOutline,
      toggleOutlineSection,
      toggleAllOutlineSections,
      allOutlineSectionsCollapsed,
      hasCollapsibleOutline,
      startOutlineResize,
      resetOutlineWidth,
      onOutlineLinkHover,
      slugInput,
      slugError,
      savingSlug,
      visibility,
      allowPublicEdit,
      listedInPublic,
      publicHidden,
      shareEmail,
      shareRole,
      permissions,
      passwordAccessEnabled,
      passwordAccessPassword,
      passwordAccessRole,
      checkingResourcePassword,
      requestingAccess,
      accessRequestSent,
      showHistory,
      closeHistory,
      historyLoading,
      historyItems,
      selectedHistory,
      restoringHistory,
      historyLabels,
      saveTitle,
      titleTextareaRef,
      docBodyRef,
      docShellRef,
      docPaperRef,
      autosizeTitleTextarea,
      saveSlug,
      saveAccessSettings,
      doShare,
      doRevoke,
      savePasswordAccess,
      loginWithDocumentPassword,
      requestDocumentAccess,
      toggleHistory,
      openHistoryEntry,
      restoreSelectedHistory,
      focusEditor,
      focusEditorStart,
      viewMode,
      sourceTextareaRef,
      sourceLoading,
      sourceLoadError,
      sourceActionError,
      sourceSaving,
      sourceSaveConflict,
      sourceDraftContent,
      sourceHasLoaded,
      isSourceDirty,
      setViewMode,
      loadMarkdownSource,
      saveMarkdownSource,
      onSourceConflictReload,
      onSourceConflictOverwrite,
      onPageKeydown,
      resolvedId,
      slug,
      showToast,
    };
  },
});
</script>
