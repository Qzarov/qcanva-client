<template>
  <div class="ssc" :class="[`ssc--${variant}`]" data-save-shared>
    <button
      ref="triggerEl"
      type="button"
      class="ssc-trigger"
      :class="{ 'is-saved': saved, 'is-open': popoverOpen }"
      :aria-haspopup="isSheetMode ? 'dialog' : 'menu'"
      :aria-expanded="popoverOpen || sheetOpen"
      :aria-label="triggerAria"
      data-save-shared-trigger
      @pointerenter="onTriggerPointerEnter"
      @pointerleave="onTriggerPointerLeave"
      @click="onTriggerClick"
      @keydown.down.prevent="openPopover(true, true)"
    >
      <Check v-if="saved" :size="15" class="ssc-trigger-icon" aria-hidden="true" />
      <Plus v-else :size="15" class="ssc-trigger-icon" aria-hidden="true" />
      <span class="ssc-label-full">{{ fullLabel }}</span>
      <span class="ssc-label-short">{{ shortLabel }}</span>
      <ChevronDown :size="13" class="ssc-caret" aria-hidden="true" />
    </button>

    <Teleport to="body">
      <div
        v-if="popoverOpen"
        ref="popoverEl"
        class="ssc-pop"
        role="menu"
        :aria-label="t('saveSharedWhere')"
        :style="popoverStyle"
        :class="{ 'ssc-pop--copy': canCopy() }"
        data-save-shared-menu
        @pointerenter="onPopoverPointerEnter"
        @pointerleave="onPopoverPointerLeave"
        @keydown.esc.prevent.stop="closePopover(true)"
      >
        <div class="ssc-pop-head">{{ t('saveSharedWhere') }}</div>
        <SaveSharedChecklist
          :in-shared-with-me="state.inSharedWithMe"
          :album-ids="state.albumIds"
          :albums="albums"
          :saved="saved"
          @toggle-shared="toggleShared"
          @toggle-album="toggleAlbum"
          @create-album="createAlbum"
          @remove="removeAll"
        />
        <button
          v-if="canCopy()"
          ref="copyTriggerEl"
          type="button"
          role="menuitem"
          aria-haspopup="dialog"
          class="ssc-copy-action"
          data-testid="copy-shared-open"
          @click="openCopy"
        >
          <Copy :size="16" aria-hidden="true" />{{ t('copyToStorage') }}
        </button>
      </div>
    </Teleport>

    <UiModal
      v-if="sheetOpen || copyStep"
      class="ssc-sheet"
      :label="copyStep ? copyHeading : t('saveSharedAddedShared')"
      teleport
      :dismissible="!copyBusy"
      @close="closeSheet"
    >
      <div v-if="sheetOpen" v-show="!copyStep" class="ssc-sheet-head">
        <span class="ssc-sheet-badge" aria-hidden="true"><Check :size="16" /></span>
        <strong class="ssc-sheet-title">{{ sheetTitle }}</strong>
        <button
          v-if="saved"
          type="button"
          class="ssc-undo"
          data-save-shared-undo
          @click="onUndo"
        >{{ t('saveSharedUndo') }}</button>
      </div>
      <SaveSharedChecklist
        v-if="sheetOpen"
        v-show="!copyStep"
        :in-shared-with-me="state.inSharedWithMe"
        :album-ids="state.albumIds"
        :albums="albums"
        :saved="false"
        touch
        @toggle-shared="toggleShared"
        @toggle-album="toggleAlbum"
        @create-album="createAlbum"
      />
      <button
        v-if="sheetOpen && canCopy()"
        v-show="!copyStep"
        ref="copyTriggerEl"
        type="button"
        class="ssc-copy-action"
        data-testid="copy-shared-open"
        @click="openCopy"
      >
        <Copy :size="17" aria-hidden="true" />{{ t('copyToStorage') }}
      </button>
      <section
        v-if="copyStep"
        ref="copyPanelEl"
        class="ssc-copy-panel"
        tabindex="-1"
        :aria-label="copyHeading"
      >
        <h2>{{ copyHeading }}</h2>
        <p class="ssc-copy-target">
          <FileText :size="17" aria-hidden="true" />
          <strong>{{ copyFileName }}</strong>
          <template v-if="copyStep === 'done'">
            <ArrowRight :size="15" aria-hidden="true" />
            <span>{{ destinationName }}</span>
          </template>
        </p>
        <template v-if="copyStep === 'confirm'">
          <label class="ssc-copy-folder">
            {{ t('copyToFolder') }}
            <select
              v-model="copyFolderId"
              :disabled="copyBusy"
              data-testid="copy-shared-folder"
              :aria-busy="foldersStatus === 'loading'"
            >
              <option value="">{{ t('qStorage') }}</option>
              <option v-for="folder in copyFolders" :key="folder.id" :value="folder.id">{{ folder.name }}</option>
            </select>
            <span v-if="foldersStatus === 'loading'" role="status">{{ t('loading') }}</span>
            <span v-if="foldersStatus === 'failed'" role="status">
              {{ t('copyToRoot') }}
            </span>
          </label>
          <p>{{ t('copyDescription') }}</p>
          <p v-if="copyError" role="alert" class="ssc-copy-note">{{ copyError }}</p>
          <div class="ssc-copy-actions">
            <UiButton :disabled="copyBusy" @click="cancelCopy">{{ t('cancel') }}</UiButton>
            <UiButton variant="primary" data-testid="copy-shared-confirm" :loading="copyBusy" @click="confirmCopy">
              {{ t(copyBusy ? 'copyWorking' : 'copyConfirm') }}
            </UiButton>
          </div>
        </template>
        <template v-else>
          <p role="status" data-testid="copy-shared-result">
            {{ t('copySuccess').replace('{count}', String(copyResult?.items.length ?? 0)) }}
          </p>
          <div class="ssc-copy-actions">
            <UiButton variant="primary" @click="closeSheet">{{ t('close') }}</UiButton>
          </div>
        </template>
      </section>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowRight, Check, ChevronDown, Copy, FileText, Plus } from '@lucide/vue';
import { isAuthenticated, isPasswordAccess, resourceFolders } from '../../api/client';
import { copyShared, type CopyResult, type SharedCopy } from '../../sharing/copyShared';
import { planErrorText } from '../../api/plan-errors';
import type { ShareViewerState } from '../../api/sharedMounts';
import { useI18n } from '../../composables/useI18n';
import { COARSE_POINTER, LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useSaveShared, type SaveSharedTarget } from '../../sharing/useSaveShared';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';
import UiModal from '../ui/UiModal.vue';
import UiButton from '../ui/UiButton.vue';
import SaveSharedChecklist from './SaveSharedChecklist.vue';

/**
 * «Добавить к себе» for someone else's object. Desktop: click saves to «Поделились
 * со мной», hovering (200ms) opens the album checklist, and nothing inside it closes
 * the menu. Touch / phones: a tap saves at once and opens a bottom sheet with
 * «Отменить» and the same checklist.
 */
const props = withDefaults(defineProps<{
  target: SaveSharedTarget | null;
  copyItem?: SharedCopy;
  /** `viewerState` from `/api/s/:token` or `/api/wishlists/public/:token`, when the page has it. */
  viewerState?: Partial<ShareViewerState> | null;
  variant?: 'wishlist' | 'share' | 'resource';
}>(), { viewerState: null, variant: 'resource' });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();

const save = useSaveShared(toRef(props, 'target'), {
  currentPath: () => route.fullPath,
  navigate: (to) => router.push(to),
});
const { state, saved, albums, toggleShared, toggleAlbum, createAlbum, removeAll } = save;

const isCompact = useMediaQuery(LAYOUT.canvasCompact);
const isCoarse = useMediaQuery(COARSE_POINTER);
const isSheetMode = computed(() => isCompact.value || isCoarse.value);

const triggerEl = ref<HTMLButtonElement | null>(null);
const popoverEl = ref<HTMLElement | null>(null);
const popoverOpen = ref(false);
const popoverPinned = ref(false);
const sheetOpen = ref(false);
const popoverPos = ref({ top: 0, left: 0 });

// Saving a link and making an independent copy are separate operations.
const copyStep = ref<'confirm' | 'done' | null>(null);
const copyBusy = ref(false);
const copyError = ref('');
const copyResult = ref<CopyResult>();
const copyFileName = computed(() => copyResult.value?.items[0]?.name ?? props.copyItem?.name);
let copySequence = 0;
const copyFolderId = ref('');
const copyFolders = ref<{ id: string; name: string }[]>([]);
const foldersStatus = ref<'loading' | 'ready' | 'failed'>('loading');
const destinationName = computed(() => copyFolders.value.find(f => f.id === copyFolderId.value)?.name ?? t('qStorage'));
const copyTriggerEl = ref<HTMLButtonElement | null>(null);
const copyPanelEl = ref<HTMLElement | null>(null);
const copyHeading = computed(() => t(copyStep.value !== 'done' ? 'copyHeadline'
  : copyResult.value?.truncated ? 'copyTruncated' : 'copyDone'));

function canCopy() {
  return !!props.copyItem && props.variant === 'share' && props.target?.kind === 'share-token'
    && !props.viewerState?.isOwner && isAuthenticated() && !isPasswordAccess();
}

watch(() => JSON.stringify([props.target, props.copyItem, props.viewerState?.isOwner]), () => {
  copySequence++;
  copyBusy.value = false;
  copyStep.value = null;
  copyResult.value = undefined;
});

watch(copyStep, async (step, _, onCleanup) => {
  if (step !== 'confirm' || !canCopy()) return;
  let current = true;
  onCleanup(() => { current = false; });
  copyFolderId.value = '';
  copyFolders.value = [];
  foldersStatus.value = 'loading';
  try {
    const { own } = await resourceFolders.list();
    if (!current || !canCopy()) return;
    const folders = own.filter(f => f.role === 'owner');
    const byId = new Map(folders.map(f => [f.id, f]));
    copyFolders.value = folders.map(folder => {
      const names = [folder.name];
      const visited = new Set([folder.id]);
      let parentId = folder.parentId;
      while (parentId && !visited.has(parentId)) {
        const parent = byId.get(parentId);
        if (!parent) break;
        visited.add(parentId);
        names.unshift(parent.name);
        parentId = parent.parentId;
      }
      return { id: folder.id, name: [t('qStorage'), ...names].join(' / ') };
    }).sort((a, b) => a.name.localeCompare(b.name, locale.value));
    foldersStatus.value = 'ready';
  } catch {
    if (current) foldersStatus.value = 'failed';
  }
});

function openCopy() {
  if (!canCopy() || copyBusy.value) return;
  copyError.value = '';
  copyResult.value = undefined;
  closePopover();
  copyStep.value = 'confirm';
  void nextTick(() => copyPanelEl.value?.focus());
}

async function confirmCopy() {
  if (copyStep.value !== 'confirm' || copyBusy.value) return;
  if (!canCopy() || props.target?.kind !== 'share-token' || !props.copyItem) {
    closeSheet();
    return;
  }
  const sequence = ++copySequence;
  copyBusy.value = true;
  copyError.value = '';
  try {
    const result = await copyShared(props.target.token, props.copyItem, copyFolderId.value || null);
    if (sequence !== copySequence) return;
    if (!result?.items?.length && !result?.truncated) throw new Error();
    copyResult.value = result;
    copyStep.value = 'done';
    void nextTick(() => copyPanelEl.value?.focus());
  } catch (reason) {
    if (sequence !== copySequence) return;
    const err = reason as { status?: number; body?: unknown };
    copyError.value = planErrorText(err.body) || t(err.status === 502 ? 'copyDiskUnavailable' : err.status === 409 ? 'copyUnavailable'
      : err.status === 410 ? 'sharedPageExpiredTitle' : err.status === 404 ? 'sharedPageNotFoundTitle'
      : err.status === 401 ? 'sharedPageAuthText' : err.status === 403 ? 'copyDenied' : 'copyFailed');
  } finally {
    if (sequence === copySequence) copyBusy.value = false;
  }
}

function cancelCopy() {
  copyStep.value = null;
  if (isSheetMode.value) sheetOpen.value = true;
  else openPopover(true);
  void nextTick(() => copyTriggerEl.value?.focus());
}

function closeSheet() {
  if (copyBusy.value) return;
  const step = copyStep.value;
  copyStep.value = null;
  sheetOpen.value = false;
  if (step) void nextTick(() => triggerEl.value?.focus());
}

const HOVER_OPEN_MS = 200;
const HOVER_CLOSE_MS = 180;
const POPOVER_WIDTH = 288;
let openTimer: ReturnType<typeof setTimeout> | undefined;
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const albumCount = computed(() => state.value.albumIds.length);
const singleAlbumName = computed(() => (albumCount.value === 1 ? save.albumNames.value.get(state.value.albumIds[0]!) ?? '' : ''));
const fullLabel = computed(() => {
  if (!saved.value) return t('saveSharedAdd');
  if (albumCount.value === 0) return t('saveSharedSaved');
  if (albumCount.value === 1 && state.value.inSharedWithMe && singleAlbumName.value) {
    return t('saveSharedInAlbum').replace('{name}', singleAlbumName.value);
  }
  return t('saveSharedInAlbums').replace('{n}', String(albumCount.value));
});
const sheetTitle = computed(() => {
  if (!saved.value) return t('saveSharedRemoved');
  if (state.value.inSharedWithMe) return t('saveSharedAddedShared');
  if (albumCount.value === 1 && singleAlbumName.value) {
    return t('saveSharedOnlyInAlbum').replace('{name}', singleAlbumName.value);
  }
  return t('saveSharedOnlyInAlbums').replace('{n}', String(albumCount.value));
});
const shortLabel = computed(() => {
  if (!saved.value) return t('saveSharedAddShort');
  return albumCount.value === 0 ? t('saveSharedSaved') : t('saveSharedInAlbums').replace('{n}', String(albumCount.value));
});
const triggerAria = computed(() => (saved.value ? `${fullLabel.value}. ${t('saveSharedWhere')}` : t('saveSharedAdd')));
const popoverStyle = computed(() => ({ top: `${popoverPos.value.top}px`, left: `${popoverPos.value.left}px` }));

function measure() {
  const rect = triggerEl.value?.getBoundingClientRect();
  if (!rect) return;
  const width = Math.min(POPOVER_WIDTH, window.innerWidth - 24);
  popoverPos.value = {
    top: Math.round(rect.bottom + 8),
    left: Math.round(Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width))),
  };
}

function clearTimers() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
}

function openPopover(pinned: boolean, focusFirst = false) {
  if (isSheetMode.value) return;
  clearTimers();
  save.ensureAlbums();
  measure();
  popoverOpen.value = true;
  if (pinned) popoverPinned.value = true;
  if (focusFirst) {
    void nextTick(() => popoverEl.value?.querySelector<HTMLElement>('[role="menuitemcheckbox"]')?.focus());
  }
}

function closePopover(returnFocus = false) {
  clearTimers();
  popoverOpen.value = false;
  popoverPinned.value = false;
  if (returnFocus) triggerEl.value?.focus();
}

function scheduleClose() {
  if (popoverPinned.value) return;
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => closePopover(), HOVER_CLOSE_MS);
}

function onTriggerPointerEnter(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || isSheetMode.value) return;
  if (!isPointerAllowedForElement(triggerEl.value, event)) return;
  clearTimeout(closeTimer);
  if (popoverOpen.value) return;
  clearTimeout(openTimer);
  openTimer = setTimeout(() => openPopover(false), HOVER_OPEN_MS);
}

function onTriggerPointerLeave(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return;
  clearTimeout(openTimer);
  if (popoverOpen.value) scheduleClose();
}

function onPopoverPointerEnter(event: PointerEvent) {
  if (event.pointerType === 'mouse' && isPointerAllowedForElement(popoverEl.value, event)) clearTimeout(closeTimer);
}

function onPopoverPointerLeave(event: PointerEvent) {
  if (event.pointerType === 'mouse') scheduleClose();
}

function onTriggerClick() {
  if (!isAuthenticated()) {
    void save.saveDefault();
    return;
  }
  if (isSheetMode.value) {
    // M2: the tap itself saves, then the sheet shows «Добавлено в «Доступные мне»» + «Отменить» (no redundant toast over the sheet).
    void save.saveDefault({ silent: true });
    save.ensureAlbums();
    if (!props.target) return;
    sheetOpen.value = true;
    return;
  }
  // Desktop: the click never closes the menu; it saves and keeps the checklist open.
  void save.saveDefault();
  openPopover(true);
}

function onUndo() {
  void save.removeAll();
  sheetOpen.value = false;
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!popoverOpen.value) return;
  const target = event.target as Node | null;
  if (popoverEl.value?.contains(target) || triggerEl.value?.contains(target)) return;
  closePopover();
}

function onViewportChange() {
  if (popoverOpen.value) measure();
}

watch(() => props.viewerState, (viewer) => {
  if (!viewer) return;
  save.setFromViewer(viewer);
  if (viewer.albumIds?.length) save.ensureAlbums();
}, { immediate: true });
watch(() => state.value.albumIds.length, (len) => {
  if (len > 0) save.ensureAlbums();
}, { immediate: true });
watch(() => props.target, (target, previous) => {
  if (!target) return;
  if (previous && JSON.stringify(previous) === JSON.stringify(target)) return;
  if (!props.viewerState) void save.loadFromServer();
  save.resumePending();
}, { immediate: true });
watch(isSheetMode, (sheet) => { if (sheet) closePopover(); else sheetOpen.value = false; });

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
});
onBeforeUnmount(() => {
  copySequence++;
  clearTimers();
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
});
</script>

<style scoped>
.ssc { position: relative; display: inline-flex; flex: none; }
.ssc-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 40px;
  padding: 0 14px;
  border: 1px solid var(--ui-glass-accent-border);
  border-radius: 12px;
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font: inherit;
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 160ms ease, border-color 160ms ease, color 160ms ease;
}
.ssc-trigger:active { transform: scale(0.97); }
.ssc-trigger.is-saved {
  border-color: var(--ui-glass-accent-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
}
.ssc-trigger.is-saved .ssc-trigger-icon { color: var(--ui-brand); }
.ssc-trigger:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
.ssc-caret { opacity: 0.72; transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1); }
.ssc-trigger.is-open .ssc-caret { transform: rotate(180deg); }
.ssc-label-short { display: none; }
@media (hover: hover) and (pointer: fine) {
  .ssc-trigger:hover { filter: brightness(1.06); }
}
@media (max-width: 640px), (pointer: coarse) {
  .ssc-trigger { height: 44px; min-width: 44px; padding: 0 12px; font-size: 13px; }
  .ssc-label-full, .ssc-caret { display: none; }
  .ssc-label-short { display: inline; }
}

.ssc-sheet-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 2px 2px 12px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--ui-border);
}
.ssc-sheet-badge {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 50%;
  background: var(--ui-brand-soft);
  color: var(--ui-brand);
}
.ssc-sheet-title { flex: 1; min-width: 0; font-size: 14px; line-height: 1.3; }
.ssc-undo {
  min-height: 44px;
  padding: 0 14px;
  flex: none;
  border: 1px solid var(--ui-danger);
  border-radius: 10px;
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.ssc-copy-action {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 46px;
  margin-top: 8px;
  padding: 10px 8px;
  border: 0;
  border-top: 1px solid var(--ui-border);
  background: transparent;
  color: var(--ui-glass-accent-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  text-align: start;
  cursor: pointer;
}
.ssc-copy-action svg, .ssc-copy-target svg { flex: none; }
.ssc-copy-action:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: -2px; }
.ssc-copy-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  font-size: 14px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  outline: none;
}
.ssc-copy-panel :is(h2, p) { margin: 0; }
.ssc-copy-panel h2 { font-size: 17px; line-height: 1.3; }
.ssc-copy-target, .ssc-copy-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.ssc-copy-target {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  padding: 12px;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
}
.ssc-copy-target strong { min-width: 0; }
.ssc-copy-folder {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
}
.ssc-copy-folder select {
  min-width: 0;
  width: 100%;
  min-height: 44px;
  padding: 6px 10px;
  border: 1px solid var(--ui-border);
  border-radius: 10px;
  background: var(--ui-modal-surface);
  color: var(--ui-text);
  font: inherit;
  font-size: 16px;
  font-weight: 400;
}
.ssc-copy-folder select:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
.ssc-copy-folder span { color: var(--ui-text-secondary); font-weight: 400; }
.ssc-copy-note { color: var(--ui-warning-foreground); font-size: 13px; font-weight: 550; }
.ssc-copy-actions { justify-content: flex-end; }
.ssc-copy-actions button { min-height: 44px; }
@media (hover: hover) and (pointer: fine) {
  .ssc-copy-action:hover { background: var(--ui-glass-btn-hover); }
}
@media (prefers-reduced-motion: no-preference) {
  .ssc-copy-panel {
    transition: opacity 160ms var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1));
    @starting-style { opacity: 0; }
  }
  .ssc-copy-action, .ssc-copy-actions button {
    transition: transform 120ms var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)), background-color 150ms ease;
  }
  .ssc-copy-action:active, .ssc-copy-actions button:active { transform: scale(0.97); }
}
</style>

<style>
/* Teleported to <body>: not scoped. Above the wishlist chrome (z 40) and its garland. */
.ssc-pop {
  position: fixed;
  z-index: var(--z-popover, 600);
  width: min(288px, calc(100vw - 24px));
  padding: 10px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 16px;
  background: var(--ui-glass-tint), var(--ui-surface-elevated);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  box-shadow: var(--ui-glass-shadow), inset 0 1px 0 var(--ui-glass-highlight);
  color: var(--ui-text);
  transform-origin: top right;
  animation: ssc-pop-in 180ms cubic-bezier(0.16, 1, 0.3, 1);
}
/* A 12px bridge above the menu: moving the mouse diagonally from the button never drops it. */
.ssc-pop::before {
  content: '';
  position: absolute;
  left: -12px;
  right: -12px;
  top: -14px;
  height: 16px;
}
.ssc-pop--copy :deep(.ssl-list) {
  max-height: clamp(56px, calc(100dvh - 400px), 220px);
}
@media (max-height: 460px) {
  .ssc-pop--copy {
    max-height: calc(100dvh - 100px);
    overflow-y: auto;
  }
}
.ssc-pop-head {
  padding: 4px 6px 8px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--ui-border);
  color: var(--ui-text-secondary);
  font-size: 12px;
  font-weight: 700;
}
:root[data-theme='light'] .ssc-pop { background: rgba(255, 255, 255, 0.94); }
@keyframes ssc-pop-in {
  from { opacity: 0; transform: translateY(-6px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .ssc-pop { animation: none; }
}
</style>
