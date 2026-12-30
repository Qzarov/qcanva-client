<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue';
import { renditionUrl, type FeedItem } from '../../api/photos';
import { formatDragCountLabel, useExplorerGroupDnd } from '../../composables/useExplorerGroupDnd';
import {
  GALLERY_TILE_MAX_H,
  GALLERY_TILE_MIN_H,
  useExplorerLayoutPrefs,
} from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import {
  estimateColumnsForTileHeight,
  tileHeightForColumns,
  usePinchGridZoom,
} from '../../composables/usePinchGridZoom';
import { useTouchDragSelect } from '../../composables/useTouchDragSelect';
import { isTouchInteraction, useTouchDevice } from '../../composables/useTouchDevice';
import FormatPreview from '../dashboard/FormatPreview.vue';
import { formatDuration } from './groupTitle';

type SearchGridItem = FeedItem & {
  previewSrc?: string | null;
  noReferrer?: boolean;
};

/** Search results: a flat grid in relevance order. No groups, no scrubber. */
const props = defineProps<{
  items: SearchGridItem[];
  tile: 's' | 'm' | 'l';
  tileHeight?: number;
  current: string | null;
  selected?: ReadonlySet<string>;
  /** More pages exist and none is loading: reaching the end asks for the next one. */
  hasMore: boolean;
}>();

const emit = defineEmits<{
  (e: 'open', item: FeedItem): void;
  (e: 'activate', item: FeedItem): void;
  (e: 'set-selection', fileIds: string[]): void;
  (e: 'contextmenu', event: MouseEvent, item: FeedItem): void;
  (e: 'more'): void;
}>();

const { t, locale } = useI18n();
const prefs = useExplorerLayoutPrefs();
const dnd = useExplorerGroupDnd();
const { isCoarse } = useTouchDevice();
let dragGhostEl: HTMLElement | null = null;

const TILE_MIN = { s: 110, m: 170, l: 250 } as const;
const END_MARGIN = 400;
const FILL_MARGIN = 8;

const root = ref<HTMLElement | null>(null);
const resolvedTileMin = computed(() => {
  if (props.tileHeight !== undefined && Number.isFinite(props.tileHeight)) {
    return Math.max(GALLERY_TILE_MIN_H, Math.min(GALLERY_TILE_MAX_H, Math.round(props.tileHeight)));
  }
  return TILE_MIN[props.tile];
});

function searchContainerWidth(): number {
  return root.value?.clientWidth ? Math.max(120, root.value.clientWidth - 32) : 328;
}

function estimateSearchCols(tileMinPx: number): number {
  return estimateColumnsForTileHeight(tileMinPx, searchContainerWidth(), 4, 14);
}

const pinchHudVisible = ref(false);
const pinchHudCols = ref(2);
let pinchHudTimer: ReturnType<typeof setTimeout> | null = null;
let pinchCurrentCols = 2;

const pinchHudLabel = computed(() => (
  locale.value === 'ru' ? `${pinchHudCols.value} в ряд` : `${pinchHudCols.value} per row`
));

function clearPinchHudTimer(): void {
  if (pinchHudTimer !== null) {
    clearTimeout(pinchHudTimer);
    pinchHudTimer = null;
  }
}

const pinchZoom = usePinchGridZoom(root, {
  onPinchStart: () => {
    touchDragSelect.cancel();
    clearPinchHudTimer();
    pinchCurrentCols = estimateSearchCols(resolvedTileMin.value);
    pinchHudCols.value = pinchCurrentCols;
    pinchHudVisible.value = true;
  },
  onStep: (direction) => {
    const containerW = searchContainerWidth();
    const minCols = Math.max(1, estimateColumnsForTileHeight(GALLERY_TILE_MAX_H, containerW, 4, 14));
    const maxCols = Math.max(minCols, estimateColumnsForTileHeight(GALLERY_TILE_MIN_H, containerW, 4, 14));
    const nextCols = Math.max(minCols, Math.min(maxCols, pinchCurrentCols - direction));
    if (nextCols === pinchCurrentCols) return;
    pinchCurrentCols = nextCols;
    pinchHudCols.value = nextCols;
    const nextH = tileHeightForColumns(nextCols, containerW, 4, GALLERY_TILE_MIN_H, GALLERY_TILE_MAX_H);
    if (nextH !== prefs.photoTileH.value) {
      prefs.setPhotoTileH(nextH);
    }
  },
  onPinchEnd: () => {
    clearPinchHudTimer();
    pinchHudTimer = setTimeout(() => {
      pinchHudTimer = null;
      pinchHudVisible.value = false;
    }, 550);
  },
});

const touchDragSelect = useTouchDragSelect(root, {
  itemSelector: '[data-file-id]',
  getKey: (el) => el.dataset.fileId ?? null,
  getOrderedKeys: () => props.items.map((item) => item.fileId),
  getSelectedKeys: () => props.selected ?? [],
  setSelectedKeys: (ids) => emit('set-selection', ids),
  isBlocked: () => pinchZoom.isPinching.value || pinchZoom.isRecentlyPinched(),
  bottomInsetPx: () => ((props.selected?.size ?? 0) > 0 ? 84 : 24),
});

const thumbs = shallowReactive(new Map<string, string | null>());
const failedExternalThumbs = shallowReactive(new Set<string>());
const requested = new Set<string>();
let alive = true;

function thumbSrcFor(item: SearchGridItem): string | null {
  if (item.previewSrc && !failedExternalThumbs.has(item.fileId)) {
    return item.previewSrc;
  }
  return thumbs.get(item.hash) ?? null;
}

function onImgError(item: SearchGridItem): void {
  if (item.previewSrc && !failedExternalThumbs.has(item.fileId)) {
    failedExternalThumbs.add(item.fileId);
    return;
  }
  thumbs.set(item.hash, null);
}

function requestThumb(item: SearchGridItem): void {
  if (item.previewSrc || !item.processed || requested.has(item.hash)) return;
  requested.add(item.hash);
  renditionUrl(item.hash, 'thumbnail')
    .then((u) => {
      if (alive) thumbs.set(item.hash, u);
    })
    .catch(() => {
      if (alive) thumbs.set(item.hash, null);
    });
}

watch(
  () => props.items,
  (list) => {
    for (const item of list) requestThumb(item);
  },
  { immediate: true },
);

function onScroll(e: Event): void {
  const el = e.target as HTMLElement;
  if (props.hasMore && el.scrollHeight - el.scrollTop - el.clientHeight < END_MARGIN) emit('more');
}

/** A page that does not fill the viewport has nothing to scroll: ask for the next one. */
function fillCheck(): void {
  const el = root.value;
  if (!alive || !el || !props.hasMore) return;
  if (el.scrollHeight <= el.clientHeight + FILL_MARGIN) emit('more');
}

let ro: ResizeObserver | null = null;
let roRaf = 0;

function scheduleFillCheck(): void {
  if (typeof requestAnimationFrame !== 'function') {
    fillCheck();
    return;
  }
  if (roRaf) cancelAnimationFrame(roRaf);
  roRaf = requestAnimationFrame(() => {
    roRaf = 0;
    fillCheck();
  });
}

onMounted(() => {
  if (typeof ResizeObserver !== 'undefined' && root.value) {
    ro = new ResizeObserver(scheduleFillCheck);
    ro.observe(root.value);
  }
  void nextTick(fillCheck);
});

// `hasMore` is false while a page loads, so this cannot emit twice for one page.
watch(
  () => [props.items, props.hasMore] as const,
  () => void nextTick(fillCheck),
);

function label(item: FeedItem): string {
  return item.name;
}

function onTileClick(event: MouseEvent, item: FeedItem): void {
  if (touchDragSelect.consumeSwallowNextClick()) return;
  if (pinchZoom.isRecentlyPinched()) return;
  if (isTouchInteraction(event) && (props.selected?.size ?? 0) > 0) {
    const next = new Set(props.selected);
    if (next.has(item.fileId)) next.delete(item.fileId);
    else next.add(item.fileId);
    emit('set-selection', [...next]);
    return;
  }
  emit('open', item);
  if (isTouchInteraction(event)) {
    emit('activate', item);
  }
}

function onTileDblClick(event: MouseEvent, item: FeedItem): void {
  if (pinchZoom.isRecentlyPinched()) return;
  if (isTouchInteraction(event)) return;
  emit('activate', item);
}

function onTileDragStart(e: DragEvent, item: FeedItem): void {
  const byId = new Map(props.items.map((i) => [i.fileId, i]));
  const sel = props.selected;
  const ids = sel && sel.has(item.fileId) && sel.size >= 2 ? [...sel] : [item.fileId];
  const entries = ids
    .map((id) => byId.get(id) ?? (id === item.fileId ? item : null))
    .filter((x): x is FeedItem => Boolean(x))
    .map((x) => ({
      key: `photo:${x.fileId}`,
      id: x.fileId,
      kind: x.kind,
      name: x.name,
      folderId: x.folderId,
    }));
  if (entries.length === 0) return;

  dnd.startGroupDrag({ source: 'gallery', items: entries }, e);

  if (e.dataTransfer?.setDragImage && typeof document !== 'undefined') {
    const pill = document.createElement('div');
    pill.className = 'sg-drag-ghost';
    pill.textContent = formatDragCountLabel(entries.length, locale.value);
    pill.style.cssText =
      'position:fixed;top:-1000px;left:-1000px;padding:6px 12px;border-radius:999px;background:var(--ui-glass-bg,rgba(16,18,24,0.94));border:1.5px solid var(--ui-glass-accent-border,var(--ui-brand));color:var(--ui-text,#f4f6fa);font:600 12px/1.2 sans-serif;pointer-events:none;z-index:9999;';
    document.body.appendChild(pill);
    dragGhostEl = pill;
    try {
      e.dataTransfer.setDragImage(pill, 12, 12);
    } catch {
      // Ignore dragImage errors in jsdom
    }
  }
}

function onTileDragEnd(): void {
  dnd.endGroupDrag();
  if (dragGhostEl) {
    dragGhostEl.remove();
    dragGhostEl = null;
  }
}

onBeforeUnmount(() => {
  alive = false;
  clearPinchHudTimer();
  if (roRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(roRaf);
    roRaf = 0;
  }
  if (dragGhostEl) {
    dragGhostEl.remove();
    dragGhostEl = null;
  }
  ro?.disconnect();
  ro = null;
});
</script>

<template>
  <div ref="root" class="sg" data-testid="photos-search-grid" @scroll.passive="onScroll">
    <slot name="lead" />
    <Transition name="sg-pinch-hud-fade">
      <div
        v-if="pinchHudVisible"
        class="sg-pinch-hud"
        role="status"
        aria-live="polite"
        data-testid="pinch-density-hud"
      >
        {{ pinchHudLabel }}
      </div>
    </Transition>
    <ul class="sg-grid" :style="{ '--sg-min': `${resolvedTileMin}px` }" role="list">
      <li v-for="item in items" :key="item.fileId" class="sg-cell" role="listitem">
        <button
          type="button"
          class="sg-tile"
          :class="{ cur: current === item.fileId, sel: selected?.has(item.fileId) }"
          :data-file-id="item.fileId"
          :data-selected="selected?.has(item.fileId) ? 'true' : undefined"
          :aria-label="label(item)"
          :draggable="!isCoarse"
          @click="onTileClick($event, item)"
          @dblclick="onTileDblClick($event, item)"
          @contextmenu.prevent.stop="emit('contextmenu', $event, item)"
          @dragstart="onTileDragStart($event, item)"
          @dragend="onTileDragEnd"
        >
          <img
            v-if="thumbSrcFor(item)"
            class="sg-img"
            :src="thumbSrcFor(item)!"
            :referrerpolicy="item.noReferrer ? 'no-referrer' : undefined"
            alt=""
            draggable="false"
            decoding="async"
            loading="lazy"
            @error="onImgError(item)"
          />
          <span v-else class="sg-nothumb" :title="t('photosThumbUnavailable')">
            <FormatPreview
              :name="item.name"
              :kind="item.kind"
              :mime="item.mime"
              compact
            />
          </span>
          <span v-if="item.favorite" class="sg-fav" :title="t('photosFavorite')">♥</span>
          <span v-if="item.kind === 'video'" class="sg-badge">▶ {{ formatDuration(item.durationSec) }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.sg {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 12px 24px 20px;
  touch-action: pan-y;
}
.sg-pinch-hud {
  position: sticky;
  top: 10px;
  z-index: 20;
  width: max-content;
  margin: 0 auto -30px;
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, rgba(13, 17, 14, 0.78));
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.22);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.22);
  color: var(--ui-text);
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.sg-pinch-hud-fade-enter-active,
.sg-pinch-hud-fade-leave-active {
  transition: opacity 180ms ease;
}
.sg-pinch-hud-fade-enter-from,
.sg-pinch-hud-fade-leave-to {
  opacity: 0;
}
.sg-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--sg-min)), 1fr));
  gap: 4px;
}
.sg-cell {
  display: block;
}
.sg-tile {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  border: 0;
  border-radius: 6px;
  overflow: hidden;
  background: var(--ui-surface-subtle);
  cursor: pointer;
}
.sg-tile:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
.sg-tile.cur {
  outline: 2px solid var(--ui-accent-strong);
  outline-offset: -2px;
}
.sg-tile.sel {
  outline: 2.5px solid var(--ui-brand, var(--ui-accent-strong));
  outline-offset: -2px;
}
.sg-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.sg-nothumb {
  position: absolute;
  inset: 0;
}
.sg-fav {
  position: absolute;
  top: 6px;
  right: 8px;
  color: #ff6b81;
  font-size: 14px;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
}
.sg-badge {
  position: absolute;
  left: 6px;
  bottom: 6px;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 11px;
}
@media (pointer: coarse) {
  .sg-tile {
    -webkit-touch-callout: none;
    user-select: none;
    -webkit-user-select: none;
  }
}
</style>

<style>
.is-android-app .sg {
  padding-bottom: calc(92px + env(safe-area-inset-bottom, 0px));
}
</style>
