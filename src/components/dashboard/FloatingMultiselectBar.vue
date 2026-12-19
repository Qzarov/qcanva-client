<template>
  <Teleport to="body" :disabled="teleportDisabled || inline">
    <Transition name="fmb-pop">
      <div
        v-if="visible"
        ref="barEl"
        class="fmb-bar"
        :class="{ 'is-anchored': isAnchored, 'is-docked': !isAnchored && !inline, 'is-inline': inline }"
        role="toolbar"
        :aria-label="toolbarAriaLabel"
        :style="barStyle"
        data-floating-multiselect-bar
        @click.stop
        @contextmenu.prevent
      >
        <span class="fmb-count" data-multiselect-count aria-live="polite">
          {{ countLabel }}
        </span>

        <span class="fmb-sep" aria-hidden="true"></span>

        <div class="fmb-actions">
          <button
            v-if="canMove"
            type="button"
            class="fmb-btn"
            :disabled="busy"
            data-multiselect-action="move"
            @click="onAction('move')"
          >
            <FolderInput :size="15" aria-hidden="true" />
            <span>{{ moveLabel }}</span>
          </button>

          <div v-if="canAlbum" class="fmb-album-wrap">
            <button
              ref="albumBtnEl"
              type="button"
              class="fmb-btn"
              :class="{ 'is-open': albumMenuOpen }"
              :disabled="busy"
              aria-haspopup="menu"
              :aria-expanded="albumMenuOpen"
              data-multiselect-action="album"
              @click="toggleAlbumMenu"
            >
              <FolderHeart :size="15" aria-hidden="true" />
              <span>{{ albumLabel }}</span>
              <ChevronUp v-if="albumFlyoutAbove" :size="13" class="fmb-chev" aria-hidden="true" />
              <ChevronDown v-else :size="13" class="fmb-chev" aria-hidden="true" />
            </button>
          </div>

          <button
            v-if="canRemoveFromAlbum"
            type="button"
            class="fmb-btn fmb-btn-danger"
            :disabled="busy"
            data-multiselect-action="remove-from-album"
            @click="onAction('remove-from-album')"
          >
            <FolderMinus :size="15" aria-hidden="true" />
            <span>{{ removeFromAlbumLabel }}</span>
          </button>

          <button
            v-if="canShare"
            type="button"
            class="fmb-btn"
            :disabled="busy"
            data-multiselect-action="share"
            @click="onAction('share')"
          >
            <Share2 :size="15" aria-hidden="true" />
            <span>{{ shareLabel }}</span>
          </button>

          <button
            v-if="canFavorite"
            type="button"
            class="fmb-btn"
            :class="{ 'is-favorite': isFavorite }"
            :disabled="busy"
            :aria-pressed="isFavorite"
            data-multiselect-action="favorite"
            @click="onAction('toggle-favorite')"
          >
            <Heart :size="15" aria-hidden="true" />
            <span>{{ favoriteLabel }}</span>
          </button>

          <button
            v-if="canDownload"
            type="button"
            class="fmb-btn"
            :disabled="busy"
            data-multiselect-action="download"
            @click="onAction('download')"
          >
            <Download :size="15" aria-hidden="true" />
            <span>{{ downloadLabel }}</span>
          </button>

          <button
            v-if="canDelete"
            type="button"
            class="fmb-btn fmb-btn-danger"
            :disabled="busy"
            data-multiselect-action="delete"
            @click="onAction('delete')"
          >
            <Trash2 :size="15" aria-hidden="true" />
            <span>{{ resolvedDeleteLabel }}</span>
          </button>
        </div>

        <span class="fmb-sep" aria-hidden="true"></span>

        <button
          type="button"
          class="fmb-clear"
          :aria-label="clearLabel"
          :title="clearLabel"
          :disabled="busy"
          data-multiselect-clear
          @click="onClear"
        >
          <X :size="16" aria-hidden="true" />
        </button>
      </div>
    </Transition>

  </Teleport>
  <Teleport to="body" :disabled="teleportDisabled">
    <Transition name="fmb-pop">
      <div
        v-if="visible && canAlbum && albumMenuOpen"
        ref="albumMenuEl"
        class="fmb-album-menu"
        role="menu"
        :aria-label="albumLabel"
        :style="albumMenuStyle"
        data-multiselect-album-menu
        @click.stop
        @contextmenu.prevent
      >
        <div v-if="albums.length" class="fmb-album-scroll">
          <button
            v-for="album in albums"
            :key="album.id"
            type="button"
            class="fmb-album-item"
            role="menuitem"
            :data-multiselect-album="album.id"
            @click="onPickAlbum(album.id)"
          >
            <Images
              :size="14"
              class="fmb-album-icon"
              :style="{ color: album.color || 'var(--color-brands, #44cf6e)' }"
              aria-hidden="true"
            />
            <span class="fmb-album-name">{{ album.name }}</span>
            <Check v-if="album.active" :size="13" class="fmb-album-check" aria-hidden="true" />
          </button>
        </div>
        <div v-if="albums.length" class="fmb-album-sep" role="separator"></div>
        <button
          type="button"
          class="fmb-album-item fmb-album-new"
          role="menuitem"
          data-multiselect-new-album
          @click="onPickAlbum(undefined)"
        >
          <Plus :size="14" aria-hidden="true" />
          <span class="fmb-album-name">{{ t('photosPanelNewAlbum') }}</span>
        </button>
      </div>
    </Transition>
  </Teleport>
</template>

<script lang="ts">
export interface FloatingMultiselectAlbum {
  id: string;
  name: string;
  color?: string;
  active?: boolean;
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FolderHeart,
  FolderInput,
  FolderMinus,
  Heart,
  Images,
  Plus,
  Share2,
  Trash2,
  X,
} from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';

const props = withDefaults(defineProps<{
  open?: boolean;
  count: number;
  x?: number | null;
  y?: number | null;
  busy?: boolean;
  canMove?: boolean;
  canAlbum?: boolean;
  canRemoveFromAlbum?: boolean;
  canShare?: boolean;
  canFavorite?: boolean;
  isFavorite?: boolean;
  canDownload?: boolean;
  canDelete?: boolean;
  deleteLabel?: string;
  albums?: readonly FloatingMultiselectAlbum[];
  closeOnOutsideClick?: boolean;
  inline?: boolean;
  teleportDisabled?: boolean;
}>(), {
  open: true,
  x: null,
  y: null,
  busy: false,
  canMove: true,
  canAlbum: true,
  canRemoveFromAlbum: false,
  canShare: true,
  canFavorite: true,
  isFavorite: false,
  canDownload: true,
  canDelete: true,
  deleteLabel: '',
  albums: () => [],
  closeOnOutsideClick: undefined,
  teleportDisabled: false,
});

const emit = defineEmits<{
  move: [];
  'add-to-album': [albumId: string | undefined];
  'remove-from-album': [];
  share: [];
  'toggle-favorite': [];
  download: [];
  delete: [];
  clear: [];
  close: [];
}>();

const { t, locale } = useI18n();

const visible = computed(() => Boolean(props.open && props.count > 1));
const isAnchored = computed(() => typeof props.x === 'number' && typeof props.y === 'number');
const shouldCloseOutside = computed(() =>
  props.closeOnOutsideClick !== undefined ? props.closeOnOutsideClick : isAnchored.value,
);

const barEl = ref<HTMLElement | null>(null);
const albumBtnEl = ref<HTMLButtonElement | null>(null);
const albumMenuEl = ref<HTMLElement | null>(null);
const albumMenuOpen = ref(false);
const measuredBar = ref({ w: 620, h: 48 });
const albumMenuPos = ref({ left: 12, top: 12, above: !props.inline });

const countLabel = computed(() =>
  locale.value === 'ru' ? `${props.count} выбрано` : `${props.count} selected`,
);
const toolbarAriaLabel = computed(() =>
  locale.value === 'ru' ? `Действия для выбранных (${props.count})` : `Actions for selected (${props.count})`,
);
const moveLabel = computed(() => (locale.value === 'ru' ? 'Переместить' : 'Move'));
const albumLabel = computed(() => (locale.value === 'ru' ? 'В альбом' : 'To album'));
const removeFromAlbumLabel = computed(() => (locale.value === 'ru' ? 'Из альбома' : 'Remove'));
const shareLabel = computed(() => t('share'));
const favoriteLabel = computed(() => (locale.value === 'ru' ? 'Избранное' : 'Favorite'));
const downloadLabel = computed(() => t('download'));
const resolvedDeleteLabel = computed(() => props.deleteLabel || t('delete'));
const clearLabel = computed(() => (locale.value === 'ru' ? 'Снять выделение' : 'Clear selection'));

const albumFlyoutAbove = computed(() => albumMenuPos.value.above);

const barStyle = computed<Record<string, string>>(() => {
  if (!isAnchored.value) return {} as Record<string, string>;
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800;
  const w = Math.min(measuredBar.value.w, vw - 24);
  const h = measuredBar.value.h;
  const rawLeft = (props.x ?? 0) - Math.round(w / 2);
  const rawTop = (props.y ?? 0) - h - 10;
  const left = Math.max(12, Math.min(rawLeft, Math.max(12, vw - w - 12)));
  const top = rawTop >= 12
    ? Math.min(rawTop, Math.max(12, vh - h - 12))
    : Math.max(12, Math.min((props.y ?? 0) + 12, Math.max(12, vh - h - 12)));
  return {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
  };
});

const albumMenuStyle = computed<Record<string, string>>(() => ({
  left: `${Math.round(albumMenuPos.value.left)}px`,
  top: `${Math.round(albumMenuPos.value.top)}px`,
}));

function measureBar(): void {
  const el = barEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    measuredBar.value = { w: rect.width, h: rect.height };
  }
}

function positionAlbumMenu(): void {
  const triggerRect = albumBtnEl.value?.getBoundingClientRect();
  const menuRect = albumMenuEl.value?.getBoundingClientRect();
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800;
  const menuW = menuRect && menuRect.width > 0 ? menuRect.width : 216;
  const estH = Math.min(300, Math.max(1, props.albums.length + 1) * 34 + 20);
  const menuH = menuRect && menuRect.height > 0 ? menuRect.height : estH;

  const anchorLeft = triggerRect ? triggerRect.left : 12;
  const anchorTop = triggerRect ? triggerRect.top : vh - 76;
  const anchorBottom = triggerRect ? triggerRect.bottom : vh - 28;
  const gap = 8;

  const preferAbove = !props.inline && (!isAnchored.value || anchorTop - menuH - gap >= 12);
  const above = preferAbove && anchorTop - menuH - gap >= 12
    ? true
    : anchorBottom + menuH + gap > vh;

  const left = Math.max(12, Math.min(anchorLeft, Math.max(12, vw - menuW - 12)));
  const top = above
    ? Math.max(12, anchorTop - menuH - gap)
    : Math.max(12, Math.min(anchorBottom + gap, Math.max(12, vh - menuH - 12)));

  albumMenuPos.value = { left, top, above };
}

function toggleAlbumMenu(): void {
  if (albumMenuOpen.value) {
    albumMenuOpen.value = false;
    return;
  }
  albumMenuOpen.value = true;
  positionAlbumMenu();
  void nextTick(positionAlbumMenu);
}

function onPickAlbum(albumId: string | undefined): void {
  albumMenuOpen.value = false;
  emit('add-to-album', albumId);
  if (isAnchored.value) emit('close');
}

function onAction(action: 'move' | 'remove-from-album' | 'share' | 'toggle-favorite' | 'download' | 'delete'): void {
  albumMenuOpen.value = false;
  if (action === 'move') emit('move');
  else if (action === 'remove-from-album') emit('remove-from-album');
  else if (action === 'share') emit('share');
  else if (action === 'toggle-favorite') emit('toggle-favorite');
  else if (action === 'download') emit('download');
  else if (action === 'delete') emit('delete');
  if (isAnchored.value) emit('close');
}

function onClear(): void {
  albumMenuOpen.value = false;
  emit('clear');
  emit('close');
}

function isInsideBarOrFlyout(target: Node | null): boolean {
  if (!target) return false;
  return Boolean(barEl.value?.contains(target) || albumMenuEl.value?.contains(target));
}

function onOutsidePointerDown(event: Event): void {
  const target = event.target as Node | null;
  if (isInsideBarOrFlyout(target)) return;
  if (albumMenuOpen.value) {
    albumMenuOpen.value = false;
    if (!shouldCloseOutside.value) return;
  }
  if (shouldCloseOutside.value) {
    emit('close');
  }
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (albumMenuOpen.value) {
    event.preventDefault();
    event.stopPropagation();
    albumMenuOpen.value = false;
    albumBtnEl.value?.focus({ preventScroll: true });
    return;
  }
  if (isAnchored.value) {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
  }
}

let listenersAttached = false;
function attachListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;
  window.addEventListener('pointerdown', onOutsidePointerDown, true);
  window.addEventListener('keydown', onWindowKeydown, true);
}

function detachListeners(): void {
  if (!listenersAttached) return;
  listenersAttached = false;
  window.removeEventListener('pointerdown', onOutsidePointerDown, true);
  window.removeEventListener('keydown', onWindowKeydown, true);
}

watch(
  visible,
  (isVisible) => {
    albumMenuOpen.value = false;
    if (isVisible) {
      attachListeners();
      void nextTick(measureBar);
    } else {
      detachListeners();
    }
  },
  { immediate: true },
);

watch(() => [props.x, props.y] as const, () => {
  if (visible.value) {
    albumMenuOpen.value = false;
    void nextTick(measureBar);
  }
});

onBeforeUnmount(() => {
  detachListeners();
});
</script>

<style scoped>
.fmb-bar {
  position: fixed;
  z-index: 1920;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100vw - 24px);
  padding: 6px 8px 6px 12px;
  border-radius: 14px;
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  background: var(--ui-glass-tint), var(--ui-modal-surface, var(--ui-surface-solid));
  box-shadow: var(--ui-shadow);
  backdrop-filter: blur(16px) saturate(1.2);
  -webkit-backdrop-filter: blur(16px) saturate(1.2);
  color: var(--ui-text);
}

.fmb-bar.is-inline {
  position: relative;
  z-index: auto;
  max-width: 100%;
  box-sizing: border-box;
}

.fmb-bar.is-inline .fmb-actions {
  flex-wrap: wrap;
  justify-content: center;
  overflow: visible;
}

.fmb-bar.is-docked {
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
}

.fmb-count {
  flex: none;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ui-glass-accent-text, var(--ui-brand));
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.fmb-sep {
  width: 1px;
  height: 20px;
  flex: none;
  background: var(--ui-modal-divider, var(--ui-border));
}

.fmb-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.fmb-actions::-webkit-scrollbar {
  display: none;
}

.fmb-album-wrap {
  position: relative;
  display: inline-flex;
}

.fmb-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  min-height: 34px;
  padding: 6px 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.fmb-btn:hover:not(:disabled),
.fmb-btn.is-open {
  background: var(--ui-glass-btn-hover);
}

.fmb-btn.is-favorite {
  color: var(--ui-glass-accent-text, var(--ui-brand));
}

.fmb-btn-danger {
  color: var(--ui-danger-foreground, var(--ui-danger));
}

.fmb-btn-danger:hover:not(:disabled) {
  background: var(--ui-danger-soft);
}

.fmb-btn:disabled,
.fmb-clear:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.fmb-chev {
  opacity: 0.72;
}

.fmb-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.fmb-clear:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.fmb-album-menu {
  position: fixed;
  z-index: 1930;
  min-width: 210px;
  max-width: min(272px, calc(100vw - 24px));
  max-height: min(300px, calc(100dvh - 24px));
  padding: 6px;
  border-radius: 13px;
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  background: var(--ui-glass-tint), var(--ui-modal-surface, var(--ui-surface-solid));
  box-shadow: var(--ui-shadow);
  color: var(--ui-text);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.fmb-album-scroll {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
}

.fmb-album-scroll::-webkit-scrollbar {
  width: 6px;
}

.fmb-album-scroll::-webkit-scrollbar-thumb {
  background: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36));
  border-radius: 999px;
}

.fmb-album-item {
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
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

.fmb-album-item:hover {
  background: var(--ui-glass-btn-hover);
}

.fmb-album-icon {
  flex: none;
}

.fmb-album-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fmb-album-check {
  flex: none;
  color: var(--ui-glass-accent-text, var(--ui-brand));
}

.fmb-album-sep {
  height: 1px;
  margin: 3px 6px;
  background: var(--ui-modal-divider, var(--ui-border));
}

.fmb-album-new {
  color: var(--ui-glass-accent-text, var(--ui-brand));
  font-weight: 500;
}

.fmb-btn:focus-visible,
.fmb-clear:focus-visible,
.fmb-album-item:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.fmb-pop-enter-active {
  transition: opacity 0.16s cubic-bezier(0.16, 1, 0.3, 1), transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}

.fmb-pop-leave-active {
  transition: opacity 0.12s ease-in, transform 0.12s ease-in;
}

.fmb-pop-enter-from,
.fmb-pop-leave-to {
  opacity: 0;
}

.fmb-bar.is-docked.fmb-pop-enter-from,
.fmb-bar.is-docked.fmb-pop-leave-to {
  transform: translate(-50%, 8px) scale(0.97);
}

.fmb-bar.is-anchored.fmb-pop-enter-from,
.fmb-bar.is-anchored.fmb-pop-leave-to,
.fmb-album-menu.fmb-pop-enter-from,
.fmb-album-menu.fmb-pop-leave-to {
  transform: translateY(4px) scale(0.97);
}

@media (max-width: 640px) {
  .fmb-bar.is-docked {
    bottom: calc(14px + env(safe-area-inset-bottom, 0px));
    padding: 6px;
  }

  .fmb-btn {
    min-height: 40px;
    padding: 6px 8px;
    font-size: 12px;
  }

  .fmb-clear {
    width: 38px;
    height: 38px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .fmb-pop-enter-active,
  .fmb-pop-leave-active,
  .fmb-btn,
  .fmb-clear {
    transition: none;
  }
}
</style>
