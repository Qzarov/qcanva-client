<template>
  <div
    ref="rootEl"
    class="pv pv-overlay"
    :style="touchPhysics.backdropStyle.value"
    role="dialog"
    aria-modal="true"
    :aria-label="t('photosViewerLabel')"
    data-photo-viewer
    tabindex="-1"
    @click="onBackdropClick"
    @keydown="onKeydown"
  >
    <div class="pv-main" @click="onBackdropClick">
      <div
        class="pv-top"
        :class="{ 'is-chrome-hidden': chromeHidden }"
        :style="touchPhysics.chromeStyle.value"
        @click="onBackdropClick"
      >
        <button
          type="button"
          class="pv-back"
          :aria-label="t('photosClose')"
          data-viewer-close
          @click.stop="emit('close')"
        >
          <ChevronLeft :size="18" aria-hidden="true" />
          <span>{{ t('galleryBack') }}</span>
        </button>

        <div
          v-if="total > 0"
          class="pv-mobile-counter"
          aria-live="polite"
          data-viewer-mobile-counter
          @click.stop
        >
          {{ index + 1 }} {{ t('photosViewerOf') }} {{ total }}
        </div>

        <div class="pv-title-center">
          <div class="pv-meta-line" data-viewer-meta><template v-if="telegram && item.folderName">{{ item.folderName }} · </template>{{ formattedDate }}</div>
          <div class="pv-sub-line">
            <span class="pv-name" :title="item.name" data-viewer-name>{{ item.name }}</span>
            <template v-if="dimensionsLabel">
              <span aria-hidden="true">·</span>
              <span class="pv-dims" data-viewer-dimensions>{{ dimensionsLabel }}</span>
            </template>
            <template v-if="fileSizeLabel">
              <span aria-hidden="true">·</span>
              <span class="pv-size" data-viewer-size>{{ fileSizeLabel }}</span>
            </template>
            <span v-if="total > 0" aria-hidden="true">·</span>
            <span v-if="total > 0" class="pv-count pv-pos" aria-live="polite" data-viewer-pos>
              {{ index + 1 }} {{ t('photosViewerOf') }} {{ total }}
            </span>
          </div>
        </div>

        <div class="pv-actions" @click.stop>
          <button
            v-if="telegram"
            type="button"
            class="pv-icon-btn"
            :aria-label="t('tgViewerInChat')"
            :title="t('tgViewerInChat')"
            data-tg-message
            @click.stop="emit('show-in-chat')"
          >
            <MessageCircle :size="18" aria-hidden="true" />
          </button>
          <button
            v-if="canFavorite"
            type="button"
            class="pv-icon-btn"
            :class="{ active: item.favorite }"
            :aria-pressed="item.favorite"
            :aria-label="t('galleryFavoriteToggle')"
            :title="t('galleryFavoriteToggle')"
            data-viewer-fav
            @click="emit('toggle-favorite', item)"
          >
            <Heart :size="17" :fill="item.favorite ? 'currentColor' : 'none'" aria-hidden="true" />
          </button>
          <button
            v-if="canShare"
            type="button"
            class="pv-icon-btn"
            :aria-label="t('galleryShare')"
            :title="t('galleryShare')"
            data-viewer-share
            @click="emit('share', item)"
          >
            <Share2 :size="17" aria-hidden="true" />
          </button>
          <div v-if="canAlbum" ref="albumWrapEl" class="pv-album-wrap">
            <button
              ref="albumBtnEl"
              type="button"
              class="pv-icon-btn"
              :class="{ active: albumMenuOpen || currentAlbumIds.length > 0 }"
              :aria-expanded="albumMenuOpen"
              aria-haspopup="menu"
              :aria-label="t('galleryAddToAlbum')"
              :title="t('galleryAddToAlbum')"
              data-viewer-album
              @click.stop="toggleAlbumMenu"
            >
              <SpaceIcon :size="17" />
            </button>
            <Transition name="pv-pop">
              <div
                v-if="albumMenuOpen"
                ref="albumMenuEl"
                class="pv-album-menu"
                role="menu"
                :aria-label="t('galleryAddToAlbum')"
                data-viewer-album-menu
                @click.stop
                @pointerdown.stop
              >
                <div class="pv-album-menu-head">{{ t('galleryAddToAlbum') }}</div>
                <div v-if="albumMenuLoading" class="pv-album-menu-note">{{ t('photosLoading') }}</div>
                <div v-else class="pv-album-menu-list">
                  <button
                    v-for="alb in albumMenuList"
                    :key="alb.id"
                    type="button"
                    role="menuitemcheckbox"
                    class="pv-album-item"
                    :class="{ 'is-member': currentAlbumIds.includes(alb.id) }"
                    :aria-checked="currentAlbumIds.includes(alb.id)"
                    :data-viewer-album-choice="alb.id"
                    :disabled="albumMenuBusyId === alb.id"
                    @click.stop="toggleViewerAlbum(alb.id)"
                  >
                    <span class="pv-album-item-name">{{ alb.name }}</span>
                    <Check v-if="currentAlbumIds.includes(alb.id)" :size="14" class="pv-album-check" aria-hidden="true" />
                  </button>
                </div>
                <div class="pv-album-menu-sep" role="separator"></div>
                <form
                  v-if="creatingNewAlbum"
                  class="pv-album-new-form"
                  @submit.prevent="submitNewViewerAlbum"
                >
                  <input
                    ref="newAlbumInputEl"
                    v-model="newAlbumName"
                    type="text"
                    class="pv-album-new-input"
                    maxlength="120"
                    :placeholder="t('photosNewAlbumName')"
                    data-viewer-new-album-input
                    @keydown.stop="onNewAlbumInputKeydown"
                  />
                  <button
                    type="submit"
                    class="pv-album-new-submit"
                    :aria-label="t('create')"
                    :title="t('create')"
                    :disabled="!newAlbumName.trim() || albumMenuCreating"
                    data-viewer-new-album-submit
                  >
                    <Check :size="14" aria-hidden="true" />
                  </button>
                </form>
                <button
                  v-else
                  type="button"
                  role="menuitem"
                  class="pv-album-item pv-album-new-trigger"
                  data-viewer-new-album-trigger
                  @click.stop="startNewViewerAlbum"
                >
                  <Plus :size="14" aria-hidden="true" />
                  <span>{{ t('photosPanelNewAlbum') }}</span>
                </button>
              </div>
            </Transition>
          </div>
          <button
            type="button"
            class="pv-icon-btn"
            :aria-label="t('photosDownload')"
            :title="t('photosDownload')"
            data-viewer-download
            @click="downloadCurrent"
          >
            <Download :size="17" aria-hidden="true" />
          </button>
          <button
            v-if="canDelete"
            type="button"
            class="pv-icon-btn pv-icon-btn-danger"
            :aria-label="t('delete')"
            :title="t('delete')"
            data-viewer-delete
            @click="emit('delete', item)"
          >
            <Trash2 :size="17" aria-hidden="true" />
          </button>
          <button
            v-if="canInfo"
            type="button"
            class="pv-icon-btn"
            :class="{ active: sideInfoOpen }"
            :aria-pressed="sideInfoOpen"
            :aria-label="t('photosPanelDetails')"
            :title="t('galleryInfoToggle')"
            data-viewer-info
            @click="toggleSideInfo"
          >
            <Info :size="17" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          ref="mobileMoreTrigger"
          class="pv-icon-btn pv-mobile-more-btn"
          :class="{ 'is-anchored': telegram }"
          :aria-expanded="mobileMoreOpen"
          aria-haspopup="menu"
          :aria-label="telegram ? t('moreActions') : 'Ещё действия'"
          data-viewer-mobile-more
          @click.stop="toggleMobileMore"
        >
          <MoreHorizontal :size="20" aria-hidden="true" />
        </button>
      </div>

      <div
        ref="stageEl"
        class="pv-stage"
        :class="{ 'is-picture': item.kind !== 'video' && Boolean(imgSrc) }"
        @click="onBackdropClick"
        @wheel="onStageWheel"
        @pointerdown="onStagePointerDown"
        @pointermove="onStagePointerMove"
        @pointerup="onStagePointerUp"
        @pointercancel="onStagePointerUp"
      >
        <button
          v-if="hasPrev"
          type="button"
          class="pv-nav pv-prev"
          :style="touchPhysics.chromeStyle.value"
          :aria-label="t('photosPrevious')"
          data-viewer-prev
          @click.stop="emit('prev')"
        >
          <ChevronLeft :size="26" aria-hidden="true" />
        </button>

        <div
          ref="carouselTrackEl"
          class="pv-carousel-track"
          :style="carouselTrackStyle"
          data-viewer-carousel-track
          @transitionend="onCarouselTransitionEnd"
        >
          <div class="pv-slide pv-slide-prev" data-viewer-slide="prev" aria-hidden="true">
            <img
              v-if="prevItem && prevSlideSrc"
              :key="prevItem.fileId"
              class="pv-media pv-slide-adj-img"
              :referrerpolicy="prevItem.noReferrer ? 'no-referrer' : undefined"
              :src="prevSlideSrc"
              alt=""
              draggable="false"
              decoding="async"
            />
          </div>

          <div class="pv-slide pv-slide-current" data-viewer-slide="current">
            <template v-if="item.kind === 'video'">
              <video
                v-if="videoSrc"
                :key="`${item.fileId}:${videoSource}`"
                class="pv-media"
                :style="mediaStyle"
                :src="videoSrc"
                :poster="imgSrc ?? undefined"
                preload="metadata"
                controls
                autoplay
                playsinline
                data-viewer-video
                @click.stop
                @loadedmetadata="onVideoLoadedMetadata"
                @error="onVideoError"
              />
              <div
                v-else
                class="pv-ph pv-codec-fallback"
                data-viewer-video-unavailable
                :data-viewer-video-codec-unsupported="videoCodecUnsupported ? '' : undefined"
                @click.stop
              >
                <img
                  v-if="imgSrc"
                  class="pv-media pv-dim"
                  :referrerpolicy="item.noReferrer ? 'no-referrer' : undefined"
                  :src="imgSrc"
                  alt=""
                  @error="onImgError"
                />
                <p role="status">
                  {{ mediaError || (videoCodecUnsupported ? t('photosVideoUnsupportedCodec') : (videoFailed ? t('photosVideoOffline') : t('photosVideoLoading'))) }}
                </p>
                <div v-if="videoFailed" class="pv-ph-actions">
                  <button
                    v-if="videoCodecUnsupported && canTransferToQspace"
                    type="button"
                    class="pv-ph-btn pv-ph-btn-primary"
                    data-viewer-transfer-qspace
                    @click.stop="emit('transfer-to-qspace', item)"
                  >
                    {{ t('yandexTransferConfirm') }}
                  </button>
                  <button
                    type="button"
                    class="pv-ph-btn"
                    data-viewer-download-fallback
                    @click.stop="downloadCurrent"
                  >
                    {{ t('photosDownloadOriginal') }}
                  </button>
                </div>
              </div>
            </template>
            <img
              v-else-if="imgSrc"
              :key="item.fileId"
              ref="imgEl"
              class="pv-media"
              :class="{ 'is-zoomed': zoom.scale > 1, 'is-gesturing': gesturing || touchPhysics.isGesturing.value }"
              :style="mediaStyle"
              :referrerpolicy="item.noReferrer ? 'no-referrer' : undefined"
              :src="imgSrc"
              :alt="item.name"
              draggable="false"
              data-viewer-image
              :data-viewer-zoom="zoom.scale > 1 ? zoom.scale.toFixed(2) : '1.00'"
              @load="onImgLoad"
              @click.stop="onImageClick"
              @dblclick.stop="onImageDblClick"
              @error="onImgError"
            />
            <div v-else-if="imgLoading" class="pv-ph" data-viewer-loading @click.stop>
              <p role="status">{{ t('photosLoading') }}</p>
            </div>
            <div v-else class="pv-ph" data-viewer-not-processed @click.stop>
              <Hourglass :size="40" aria-hidden="true" />
              <p>{{ mediaError || (item.processed || hasCustomImageFallback(item) ? t('photosThumbUnavailable') : t('photosNotProcessedHint')) }}</p>
            </div>
            <p v-if="mediaError && (videoSrc || (item.kind !== 'video' && imgSrc))" class="pv-media-error" role="status">
              {{ mediaError }}
            </p>
            <img
              v-if="item.kind !== 'video' && fullPreloadSrc && fullPreloadSrc !== imgSrc"
              :key="item.fileId"
              class="pv-full-preload"
              :referrerpolicy="item.noReferrer ? 'no-referrer' : undefined"
              :src="fullPreloadSrc"
              alt=""
              aria-hidden="true"
              @load="onFullPreloadLoad"
              @error="fullPreloadSrc = null"
            />
          </div>

          <div class="pv-slide pv-slide-next" data-viewer-slide="next" aria-hidden="true">
            <img
              v-if="nextItem && nextSlideSrc"
              :key="nextItem.fileId"
              class="pv-media pv-slide-adj-img"
              :referrerpolicy="nextItem.noReferrer ? 'no-referrer' : undefined"
              :src="nextSlideSrc"
              alt=""
              draggable="false"
              decoding="async"
            />
          </div>
        </div>

        <button
          v-if="hasNext"
          type="button"
          class="pv-nav pv-next"
          :style="touchPhysics.chromeStyle.value"
          :aria-label="t('photosNext')"
          data-viewer-next
          @click.stop="emit('next')"
        >
          <ChevronRight :size="26" aria-hidden="true" />
        </button>
      </div>

      <div
        v-if="!telegram"
        class="pv-mobile-capsule-wrap"
        :class="{ 'is-chrome-hidden': chromeHidden, 'is-no-filmstrip': filmstripItems.length === 0 }"
        :style="touchPhysics.chromeStyle.value"
        @click.stop
      >
        <div class="pv-mobile-capsule" role="toolbar" aria-label="Действия с фото" data-viewer-mobile-capsule>
          <button
            v-if="canFavorite"
            type="button"
            class="pv-capsule-btn"
            :class="{ active: item.favorite }"
            :aria-pressed="item.favorite"
            :aria-label="t('galleryFavoriteToggle')"
            data-viewer-mobile-fav
            @click.stop="emit('toggle-favorite', item)"
          >
            <Heart :size="20" :fill="item.favorite ? 'currentColor' : 'none'" aria-hidden="true" />
          </button>
          <button
            v-if="canShare"
            type="button"
            class="pv-capsule-btn"
            :aria-label="t('galleryShare')"
            data-viewer-mobile-share
            @click.stop="emit('share', item)"
          >
            <Share2 :size="20" aria-hidden="true" />
          </button>
          <button
            v-if="canInfo"
            type="button"
            class="pv-capsule-btn"
            :class="{ active: sideInfoOpen }"
            :aria-pressed="sideInfoOpen"
            :aria-label="t('photosPanelDetails')"
            data-viewer-mobile-info
            @click.stop="toggleSideInfo"
          >
            <Info :size="20" aria-hidden="true" />
          </button>
          <button
            v-if="canDelete"
            type="button"
            class="pv-capsule-btn pv-capsule-btn-danger"
            :aria-label="t('delete')"
            data-viewer-mobile-delete
            @click.stop="onMobileDeleteClick"
          >
            <Trash2 :size="20" aria-hidden="true" />
          </button>
        </div>
      </div>

      <Transition name="pv-pop">
        <div
          v-if="mobileMoreOpen"
          class="pv-more-backdrop"
          :class="{ 'is-anchored': telegram }"
          :style="telegram ? moreAnchor : undefined"
          data-viewer-more-backdrop
          @click.stop="closeMobileMore"
        >
          <div
            class="pv-more-sheet"
            role="menu"
            :aria-label="telegram ? t('moreActions') : 'Ещё действия'"
            data-viewer-more-sheet
            @click.stop
            @pointerdown.stop
          >
            <div class="pv-more-grabber" aria-hidden="true"></div>
            <div class="pv-more-meta">
              <div class="pv-more-name"><template v-if="telegram && item.folderName">{{ item.folderName }} · </template>{{ item.name }}</div>
              <div class="pv-more-sub">
                <span>{{ formattedDate }}</span>
                <span v-if="dimensionsLabel"> · {{ dimensionsLabel }}</span>
                <span v-if="fileSizeLabel"> · {{ fileSizeLabel }}</span>
              </div>
            </div>
            <button
              v-if="telegram"
              type="button"
              role="menuitem"
              class="pv-more-item"
              data-tg-message
              @click.stop="closeMobileMore(); emit('show-in-chat')"
            >
              <MessageCircle :size="18" aria-hidden="true" />
              <span>{{ t('tgViewerInChat') }}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              class="pv-more-item"
              data-viewer-more-download
              @click.stop="onMobileMoreDownload"
            >
              <Download :size="18" aria-hidden="true" />
              <span>{{ t('photosDownload') }}</span>
            </button>
            <button
              v-if="canAlbum"
              type="button"
              role="menuitem"
              class="pv-more-item"
              data-viewer-more-album
              @click.stop="onMobileMoreAlbum"
            >
              <SpaceIcon :size="18" />
              <span>{{ t('galleryAddToAlbum') }}</span>
            </button>
            <button
              v-if="canInfo"
              type="button"
              role="menuitem"
              class="pv-more-item"
              data-viewer-more-info
              @click.stop="onMobileMoreInfo"
            >
              <Info :size="18" aria-hidden="true" />
              <span>{{ t('photosPanelDetails') }}</span>
            </button>
          </div>
        </div>
      </Transition>

      <div
        v-if="filmstripItems.length > 0"
        ref="filmstripEl"
        class="pv-filmstrip"
        :class="{ 'is-dragging': filmstripDragging, 'is-chrome-hidden': chromeHidden }"
        :style="touchPhysics.chromeStyle.value"
        role="listbox"
        :aria-label="t('galleryFilmstrip')"
        data-viewer-filmstrip
        @click="onBackdropClick"
        @scroll.passive="onFilmstripScroll"
        @wheel="onFilmstripWheel"
        @pointerdown="onFilmstripPointerDown"
        @touchstart.passive="stopFilmstripMotion"
      >
        <div
          class="pv-filmstrip-track"
          :style="filmstripTrackStyle"
          data-viewer-filmstrip-track
        >
          <button
            v-for="entry in windowedFilmstripItems"
            :key="entry.item.fileId"
            type="button"
            role="option"
            class="pv-thumb"
            :class="{ active: entry.item.fileId === item.fileId }"
            :aria-selected="entry.item.fileId === item.fileId"
            :aria-label="entry.item.name"
            :title="entry.item.name"
            :data-filmstrip-id="entry.item.fileId"
            @click.stop="onFilmstripClick(entry.index, entry.item)"
          >
            <img
              v-if="filmstripThumbSrc(entry.item)"
              :referrerpolicy="entry.item.noReferrer ? 'no-referrer' : undefined"
              :src="filmstripThumbSrc(entry.item)!"
              :alt="entry.item.name"
              draggable="false"
              loading="lazy"
              @error="onFilmstripThumbError(entry.item)"
            />
            <span v-else class="pv-thumb-ph" aria-hidden="true">
              <Film v-if="entry.item.kind === 'video'" :size="16" />
              <ImageIcon v-else :size="16" />
            </span>
          </button>
        </div>
      </div>
    </div>

    <aside
      v-if="canInfo && sideInfoOpen"
      class="pv-side"
      data-viewer-side-panel
      @click.stop
    >
      <slot name="info" :close="closeSideInfo" :date="formattedDate" :size="fileSizeLabel" :preview="imgSrc">
        <PhotoPanel
          v-if="!telegram"
          :file-id="item.fileId"
          :item="item"
          :can-favorite="canFavorite"
          hide-open-folder
          @close="closeSideInfo"
          @changed="emit('panel-changed', $event)"
          @select-tag="emit('select-tag', $event)"
        />
      </slot>
    </aside>
  </div>
</template>

<script lang="ts">
import { shortcutKey, layoutShortcutsEnabled } from '../../utils/shortcutKey';
import type { FeedItem } from '../../api/photos';

export type ViewerMediaItem = FeedItem & {
  previewSrc?: string | null;
  originalSrc?: string | null;
  resolveOriginalUrl?: () => Promise<string>;
  resolveStreamFallbackUrl?: () => Promise<string>;
  downloadAction?: () => Promise<void> | void;
  noReferrer?: boolean;
  yandexPath?: string | null;
  publicUrl?: string | null;
  sizeBytes?: number;
  size?: number;
  mimeType?: string;
  md5?: string | null;
  gpsLat?: number | null;
  gpsLon?: number | null;
  folderName?: string | null;
  folderSortPath?: string | null;
};

export type PhotoViewerItem = ViewerMediaItem;
</script>

<script setup lang="ts">
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Heart,
  Hourglass,
  Image as ImageIcon,
  Info,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Share2,
  Trash2,
} from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { downloadDriveFile, driveApi, formatFileSize, resolveDownloadUrl, withInlineParam } from '../../api/drive';
import { isPhotosMock, renditionUrl, type Album } from '../../api/photos';
import { spacesApi } from '../../api/spaces';
import { matchesMedia } from '../../composables/layoutMedia';
import { confirmDialog } from '../../composables/appDialog';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';
import { usePhotoViewerTouchPhysics } from '../../composables/usePhotoViewerTouchPhysics';
import {
  getLocalPreview,
  hydrateLocalPreview,
  isBrowserDecodableImage,
} from '../../composables/useLocalImagePreviewCache';
import { useSpaces } from '../../composables/useSpaces';
import { useToast } from '../../composables/useToast';
import PhotoPanel from './PhotoPanel.vue';
import {
  addGalleryAlbumItems,
  createGalleryAlbum,
  listGalleryAlbums,
  albumRemoveErrorKey,
  removeGalleryAlbumItems,
} from './usePhotoSelectionActions';

const props = withDefaults(defineProps<{
  item: ViewerMediaItem;
  /** Surrounding items for the bottom filmstrip; falls back to `[item]`. */
  items?: ViewerMediaItem[];
  /** Zero-based position in the feed order and the feed length; `total` 0 hides the counter. */
  index: number;
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
  canFavorite?: boolean;
  canShare?: boolean;
  canAlbum?: boolean;
  canDelete?: boolean;
  canInfo?: boolean;
  mediaError?: string;
}>(), {
  items: undefined,
  canFavorite: true,
  canShare: true,
  canAlbum: true,
  canDelete: true,
  canInfo: true,
});

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'show-in-chat'): void;
  (e: 'prev'): void;
  (e: 'next'): void;
  (e: 'jump', index: number, item: ViewerMediaItem): void;
  (e: 'info', item: ViewerMediaItem): void;
  (e: 'toggle-favorite', item: ViewerMediaItem): void;
  (e: 'share', item: ViewerMediaItem): void;
  (e: 'delete', item: ViewerMediaItem, alreadyConfirmed?: boolean): void;
  (e: 'albums-changed', change: { fileId: string; albumIds: string[] }): void;
  (e: 'panel-changed', change: { fileId: string; favorite?: boolean; albumIds?: string[] }): void;
  (e: 'select-tag', tag: string): void;
  (e: 'transfer-to-qspace', item: ViewerMediaItem): void;
}>();

const { t, locale } = useI18n();
const toast = useToast();
const rootEl = ref<HTMLElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const carouselTrackEl = ref<HTMLElement | null>(null);
const imgEl = ref<HTMLImageElement | null>(null);
const filmstripEl = ref<HTMLElement | null>(null);
const sideInfoOpen = ref(false);
const mobileMoreOpen = ref(false);
const chromeHidden = ref(false);
const mobileMoreTrigger = ref<HTMLButtonElement | null>(null);
const moreAnchor = ref<Record<string, string>>({});
const isTelegram = (item: ViewerMediaItem) => item.fileId.startsWith('telegram:');
const telegram = computed(() => isTelegram(props.item));

watch(mobileMoreOpen, (open, _, onCleanup) => {
  if (!open || !telegram.value) return;
  const align = () => {
    const rect = mobileMoreTrigger.value?.getBoundingClientRect();
    if (!rect) return;
    moreAnchor.value = {
      '--pv-more-top': Math.round(rect.bottom + 6) + 'px',
      '--pv-more-right': Math.max(0, Math.round(window.innerWidth - rect.right)) + 'px',
    };
  };
  align();
  window.addEventListener('resize', align);
  onCleanup(() => window.removeEventListener('resize', align));
});

function closeMobileMore(): void {
  mobileMoreOpen.value = false;
}

function toggleMobileMore(): void {
  if (albumMenuOpen.value) closeAlbumMenu(false);
  mobileMoreOpen.value = !mobileMoreOpen.value;
}

function onMobileMoreDownload(): void {
  closeMobileMore();
  void downloadCurrent();
}

function onMobileMoreAlbum(): void {
  closeMobileMore();
  toggleAlbumMenu();
}

function onMobileMoreInfo(): void {
  closeMobileMore();
  toggleSideInfo();
}

async function onMobileDeleteClick(): Promise<void> {
  const confirmed = await confirmDialog({
    title: 'Удалить фото?',
    message: props.item.name,
    confirmLabel: 'Удалить',
    cancelLabel: 'Отмена',
    danger: true,
  });
  if (confirmed) {
    emit('delete', props.item, true);
  }
}

watch(
  () => props.canInfo,
  (allowed) => {
    if (!allowed) sideInfoOpen.value = false;
  },
);

const filmstripItems = computed<ViewerMediaItem[]>(() => (props.items && props.items.length > 0 ? props.items : [props.item]));
// Telegram thumbnails are device-owned object URLs. A window larger than the cache
// would continuously evict and re-request thumbnails still rendered in the strip.
const filmstripRadius = computed(() => telegram.value ? 32 : 150);
const FILMSTRIP_THUMB_WIDTH = 46;
const FILMSTRIP_GAP = 6;
const FILMSTRIP_PITCH = FILMSTRIP_THUMB_WIDTH + FILMSTRIP_GAP;
const FILMSTRIP_EDGE_PAD = 24;
const FILMSTRIP_CENTER_NEAR_MS = 280;
const FILMSTRIP_CENTER_JUMP_MS = 240;

const windowAnchorIdx = ref(Math.max(0, props.index));

const filmstripWindow = computed<{ start: number; end: number; windowed: boolean }>(() => {
  const total = filmstripItems.value.length;
  const radius = filmstripRadius.value;
  if (total <= radius * 2) {
    return { start: 0, end: total, windowed: false };
  }
  const anchor = Math.max(0, Math.min(total - 1, windowAnchorIdx.value));
  const start = Math.max(0, anchor - radius);
  const end = Math.min(total, anchor + radius + 1);
  return { start, end, windowed: true };
});

const windowedFilmstripItems = computed<Array<{ item: ViewerMediaItem; index: number }>>(() => {
  const list = filmstripItems.value;
  const { start, end } = filmstripWindow.value;
  const out: Array<{ item: ViewerMediaItem; index: number }> = [];
  for (let i = start; i < end; i++) {
    out.push({ item: list[i]!, index: i });
  }
  return out;
});

const filmstripTrackStyle = computed<Record<string, string>>(() => {
  const total = filmstripItems.value.length;
  const { start, end, windowed } = filmstripWindow.value;
  if (!windowed) {
    return {
      paddingLeft: `${FILMSTRIP_EDGE_PAD}px`,
      paddingRight: `${FILMSTRIP_EDGE_PAD}px`,
      justifyContent: 'center',
    };
  }
  return {
    paddingLeft: `${FILMSTRIP_EDGE_PAD + start * FILMSTRIP_PITCH}px`,
    paddingRight: `${FILMSTRIP_EDGE_PAD + Math.max(0, total - end) * FILMSTRIP_PITCH}px`,
    justifyContent: 'flex-start',
  };
});

function syncWindowAnchor(targetIdx: number, force = false): void {
  const total = filmstripItems.value.length;
  if (!filmstripWindow.value.windowed) return;
  const clamped = Math.max(0, Math.min(total - 1, Math.round(targetIdx)));
  const current = windowAnchorIdx.value;
  const { start, end } = filmstripWindow.value;
  const outsideWindow = clamped < start || clamped >= end;
  if (force || outsideWindow || Math.abs(clamped - current) >= (telegram.value ? 8 : 40)) {
    windowAnchorIdx.value = clamped;
  }
}

function syncWindowAnchorFromScroll(strip: HTMLElement | null): void {
  if (!strip) return;
  const total = filmstripItems.value.length;
  if (!filmstripWindow.value.windowed) return;
  const centerPx = strip.scrollLeft + strip.clientWidth / 2 - FILMSTRIP_EDGE_PAD;
  const centerIdx = Math.max(0, Math.min(total - 1, Math.round(centerPx / FILMSTRIP_PITCH)));
  syncWindowAnchor(centerIdx, false);
}

function onFilmstripScroll(): void {
  syncWindowAnchorFromScroll(filmstripEl.value);
}

watch(
  () => filmstripItems.value.length,
  (len) => {
    if (len <= 0) return;
    if (windowAnchorIdx.value >= len) {
      windowAnchorIdx.value = Math.max(0, Math.min(len - 1, props.index));
    }
  },
);

let centerAnimRafId: number | null = null;
let centerAnimToken = 0;

function stopFilmstripCenterAnim(): void {
  centerAnimToken++;
  if (centerAnimRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(centerAnimRafId);
  }
  centerAnimRafId = null;
}

function stopFilmstripMotion(): void {
  stopFilmstripCenterAnim();
  stopFilmstripInertia();
}

function clampFilmstripLeft(strip: HTMLElement, left: number): number {
  if (strip.scrollWidth > 0 && strip.clientWidth > 0) {
    const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
    return Math.max(0, Math.min(maxScroll, left));
  }
  return Math.max(0, left);
}

function applyFilmstripScrollLeft(strip: HTMLElement, left: number): void {
  const clamped = clampFilmstripLeft(strip, left);
  if (typeof strip.scrollTo === 'function') {
    strip.scrollTo({ left: clamped, behavior: 'auto' });
    if (Math.abs(strip.scrollLeft - clamped) > 1) {
      strip.scrollLeft = clamped;
    }
  } else {
    strip.scrollLeft = clamped;
  }
}

function resolveActiveThumbCenterLeft(strip: HTMLElement): number | null {
  const thumb = strip.querySelector<HTMLElement>('.pv-thumb.active');
  const total = filmstripItems.value.length;
  const activeIdx = Math.max(0, Math.min(total - 1, props.index));

  let thumbLeft: number;
  let thumbWidth: number;
  if (thumb && thumb.offsetWidth > 0) {
    thumbLeft = thumb.offsetLeft;
    thumbWidth = thumb.offsetWidth;
  } else if (thumb || total > 0) {
    thumbLeft = FILMSTRIP_EDGE_PAD + activeIdx * FILMSTRIP_PITCH;
    thumbWidth = FILMSTRIP_THUMB_WIDTH;
  } else {
    return null;
  }
  return clampFilmstripLeft(strip, thumbLeft - (strip.clientWidth - thumbWidth) / 2);
}

function centerActiveFilmstripThumb(behavior: ScrollBehavior = 'smooth'): void {
  const strip = filmstripEl.value;
  if (!strip) return;
  stopFilmstripMotion();

  const targetLeft = resolveActiveThumbCenterLeft(strip);
  if (targetLeft === null) return;

  const currentLeft = strip.scrollLeft;
  const delta = targetLeft - currentLeft;
  if (Math.abs(delta) < 1) {
    return;
  }

  const reducedMotion = matchesMedia('(prefers-reduced-motion: reduce)');
  if (behavior === 'auto' || reducedMotion || typeof requestAnimationFrame !== 'function') {
    applyFilmstripScrollLeft(strip, targetLeft);
    return;
  }

  const viewportW = strip.clientWidth;
  const isLongJump = Math.abs(delta) > viewportW * 1.5;
  let startLeft = currentLeft;
  let durationMs = FILMSTRIP_CENTER_NEAR_MS;

  if (isLongJump) {
    const sign = Math.sign(delta);
    const leadIn = Math.min(viewportW * 0.4, 240);
    startLeft = clampFilmstripLeft(strip, targetLeft - sign * leadIn);
    applyFilmstripScrollLeft(strip, startLeft);
    durationMs = FILMSTRIP_CENTER_JUMP_MS;
    if (Math.abs(targetLeft - startLeft) < 1) {
      return;
    }
  }

  const myToken = ++centerAnimToken;
  let startTs: number | null = null;
  const distance = targetLeft - startLeft;

  const step = (ts: number): void => {
    centerAnimRafId = null;
    if (!alive || myToken !== centerAnimToken) return;
    const el = filmstripEl.value;
    if (!el) return;
    if (startTs === null) startTs = Math.max(0, ts - FILMSTRIP_FRAME_MS);
    const elapsed = Math.max(0, ts - startTs);
    const t = Math.min(1, elapsed / durationMs);
    const eased = 1 - Math.pow(1 - t, 4);
    const nextLeft = t >= 1 ? targetLeft : startLeft + distance * eased;
    applyFilmstripScrollLeft(el, nextLeft);
    if (t < 1 && myToken === centerAnimToken) {
      centerAnimRafId = requestAnimationFrame(step);
    }
  };

  centerAnimRafId = requestAnimationFrame(step);
}

// ----- resolution, file size, and 0px-jump fitted media box -----
const stageContentBox = reactive({ w: 0, h: 0 });
const liveNaturalAspect = ref<number | null>(null);
const resolvedDimensions = ref<{ width: number; height: number } | null>(null);
let stageResizeObserver: ResizeObserver | null = null;

function measureStageContentBox(): void {
  const stage = stageEl.value;
  let w = 0;
  let h = 0;
  if (stage && stage.clientWidth > 0 && stage.clientHeight > 0) {
    let padX = 32;
    let padY = 24;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const cs = window.getComputedStyle(stage);
      const pl = Number.parseFloat(cs.paddingLeft);
      const pr = Number.parseFloat(cs.paddingRight);
      const pt = Number.parseFloat(cs.paddingTop);
      const pb = Number.parseFloat(cs.paddingBottom);
      if (Number.isFinite(pl) && Number.isFinite(pr) && (pl > 0 || pr > 0)) padX = pl + pr;
      if (Number.isFinite(pt) && Number.isFinite(pb) && (pt > 0 || pb > 0)) padY = pt + pb;
    }
    w = Math.max(1, stage.clientWidth - padX);
    h = Math.max(1, stage.clientHeight - padY);
  } else if (typeof window !== 'undefined') {
    w = Math.max(200, (window.innerWidth || 1280) - 32);
    h = Math.max(200, (window.innerHeight || 800) - 160);
  }
  stageContentBox.w = w;
  stageContentBox.h = h;
}

const VIDEO_DEFAULT_ASPECT = 16 / 9;

watch(
  () => [props.item.fileId, props.item.width, props.item.height] as const,
  ([, w, h]) => {
    liveNaturalAspect.value = w && h && w > 0 && h > 0 ? w / h : null;
    resolvedDimensions.value = w && h && w > 0 && h > 0 ? { width: w, height: h } : null;
  },
  { immediate: true },
);

const mediaAspect = computed<number | null>(() => {
  if (liveNaturalAspect.value && liveNaturalAspect.value > 0) {
    return liveNaturalAspect.value;
  }
  if (props.item.width && props.item.height && props.item.width > 0 && props.item.height > 0) {
    return props.item.width / props.item.height;
  }
  if (props.item.kind === 'video') {
    return VIDEO_DEFAULT_ASPECT;
  }
  return null;
});

const dimensionsLabel = computed<string>(() => {
  const dims = resolvedDimensions.value;
  if (!dims || dims.width <= 0 || dims.height <= 0) return '';
  return `${Math.round(dims.width)} × ${Math.round(dims.height)}`;
});

const fileSizeLabel = computed<string>(() => {
  const bytes = props.item.sizeBytes ?? props.item.size ?? props.item.bytes;
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  return formatFileSize(bytes);
});

function onImgLoad(event: Event): void {
  const el = event.target as HTMLImageElement | null;
  if (!el) return;
  const nw = el.naturalWidth;
  const nh = el.naturalHeight;
  if (nw > 0 && nh > 0) {
    if (!liveNaturalAspect.value) {
      liveNaturalAspect.value = nw / nh;
    }
    const hasPropDims = Boolean(props.item.width && props.item.height && props.item.width > 0 && props.item.height > 0);
    const isOriginalStep = imgStep === 'originalSrc' || imgStep === 'resolveOriginal' || imgStep === 'downloadLink';
    // A preview's pixels are not the photo's size (a Yandex preview is 320 × 240),
    // so without dimensions from the hub only the original may name them.
    if (!hasPropDims && isOriginalStep) {
      resolvedDimensions.value = { width: nw, height: nh };
    }
  }
}

function onVideoLoadedMetadata(event: Event): void {
  const el = event.target as HTMLVideoElement | null;
  if (!el) return;
  const vw = el.videoWidth;
  const vh = el.videoHeight;
  if (vw > 0 && vh > 0) {
    liveNaturalAspect.value = vw / vh;
    if (!(props.item.width && props.item.height)) {
      resolvedDimensions.value = { width: vw, height: vh };
    }
  }
}

// ----- add-to-album glass popover (B-056 1.5) -----
const albumWrapEl = ref<HTMLElement | null>(null);
const albumBtnEl = ref<HTMLButtonElement | null>(null);
const albumMenuEl = ref<HTMLElement | null>(null);
const newAlbumInputEl = ref<HTMLInputElement | null>(null);
const albumMenuOpen = ref(false);
const albumMenuLoading = ref(false);
const albumMenuBusyId = ref<string | null>(null);
const albumMenuList = ref<Album[]>([]);
const creatingNewAlbum = ref(false);
const newAlbumName = ref('');
const albumMenuCreating = ref(false);
const currentAlbumIds = ref<string[]>([...(props.item.albumIds ?? [])]);

watch(
  () => (props.item.albumIds ?? []).join(','),
  (idsJoined) => {
    currentAlbumIds.value = idsJoined ? idsJoined.split(',').filter(Boolean) : [];
  },
);

watch(
  () => props.item.fileId,
  () => {
    currentAlbumIds.value = [...(props.item.albumIds ?? [])];
    albumMenuOpen.value = false;
    creatingNewAlbum.value = false;
    newAlbumName.value = '';
  },
);

function closeAlbumMenu(restoreFocus = false): void {
  if (!albumMenuOpen.value) return;
  albumMenuOpen.value = false;
  creatingNewAlbum.value = false;
  newAlbumName.value = '';
  if (restoreFocus) void nextTick(() => albumBtnEl.value?.focus());
}

async function loadEditableViewerAlbums(): Promise<Album[]> {
  const all = await listGalleryAlbums();
  if (typeof isPhotosMock === 'function' && isPhotosMock()) return all;
  const roIds = new Set(
    useSpaces().spaces.value
      .filter((s) => s.role === 'viewer')
      .map((s) => s.id),
  );
  return roIds.size ? all.filter((a) => !roIds.has(a.id)) : all;
}

async function toggleAlbumMenu(): Promise<void> {
  if (albumMenuOpen.value) {
    closeAlbumMenu(false);
    return;
  }
  albumMenuOpen.value = true;
  creatingNewAlbum.value = false;
  newAlbumName.value = '';
  albumMenuLoading.value = true;
  try {
    albumMenuList.value = await loadEditableViewerAlbums();
  } catch {
    albumMenuList.value = [];
  } finally {
    albumMenuLoading.value = false;
  }
}

function viewerYandexPath(item: ViewerMediaItem): string | null {
  if (item.yandexPath) return item.yandexPath;
  if (item.fileId.startsWith('yandex:')) return item.fileId.slice('yandex:'.length);
  return null;
}

async function toggleViewerAlbum(albumId: string): Promise<void> {
  if (albumMenuBusyId.value) return;
  const item = props.item;
  const fileId = item.fileId;
  const wasMember = currentAlbumIds.value.includes(albumId);
  const nextIds = wasMember
    ? currentAlbumIds.value.filter((id) => id !== albumId)
    : [...currentAlbumIds.value, albumId];
  albumMenuBusyId.value = albumId;
  currentAlbumIds.value = nextIds;
  try {
    const yPath = viewerYandexPath(item);
    if (yPath) {
      if (wasMember) await spacesApi.removeItems(albumId, { yandexPaths: [yPath] });
      else await spacesApi.addItems(albumId, { yandexPaths: [yPath] });
    } else if (wasMember) {
      await removeGalleryAlbumItems(albumId, [fileId]);
    } else {
      await addGalleryAlbumItems(albumId, [fileId]);
    }
    emit('albums-changed', { fileId, albumIds: nextIds });
    emit('panel-changed', { fileId, albumIds: nextIds });
  } catch (err) {
    // Roll back on error
    currentAlbumIds.value = wasMember
      ? (currentAlbumIds.value.includes(albumId) ? currentAlbumIds.value : [...currentAlbumIds.value, albumId])
      : currentAlbumIds.value.filter((id) => id !== albumId);
    toast.show(t(wasMember ? albumRemoveErrorKey(err) : 'photosAlbumAddFailedToast'), 'error');
  } finally {
    if (albumMenuBusyId.value === albumId) albumMenuBusyId.value = null;
    void nextTick(() => {
      if (!albumMenuOpen.value || !rootEl.value) return;
      if (!rootEl.value.contains(document.activeElement)) {
        const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(albumId) : albumId;
        const btn = albumMenuEl.value?.querySelector<HTMLElement>(`[data-viewer-album-choice="${safeId}"]`);
        (btn ?? rootEl.value).focus();
      }
    });
  }
}

function startNewViewerAlbum(): void {
  creatingNewAlbum.value = true;
  newAlbumName.value = '';
  void nextTick(() => newAlbumInputEl.value?.focus());
}

function onNewAlbumInputKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    creatingNewAlbum.value = false;
    newAlbumName.value = '';
  }
}

async function submitNewViewerAlbum(): Promise<void> {
  const name = newAlbumName.value.trim();
  if (!name || albumMenuCreating.value) return;
  albumMenuCreating.value = true;
  const item = props.item;
  const fileId = item.fileId;
  try {
    const { id } = await createGalleryAlbum(name);
    const yPath = viewerYandexPath(item);
    if (yPath) {
      await spacesApi.addItems(id, { yandexPaths: [yPath] });
    } else {
      await addGalleryAlbumItems(id, [fileId]);
    }
    const nextIds = currentAlbumIds.value.includes(id) ? currentAlbumIds.value : [...currentAlbumIds.value, id];
    currentAlbumIds.value = nextIds;
    creatingNewAlbum.value = false;
    newAlbumName.value = '';
    try {
      albumMenuList.value = await loadEditableViewerAlbums();
    } catch {
      albumMenuList.value = [
        ...albumMenuList.value,
        { id, name, count: 1, bytes: 0, createdAt: '', addedAt: '', coverFileIds: [] },
      ];
    }
    emit('albums-changed', { fileId, albumIds: nextIds });
    emit('panel-changed', { fileId, albumIds: nextIds });
  } catch {
    // Keep input open so user can retry or cancel
  } finally {
    albumMenuCreating.value = false;
  }
}

function onDocAlbumPointerDown(event: PointerEvent): void {
  if (!albumMenuOpen.value) return;
  const target = event.target as Node | null;
  if (target && albumWrapEl.value?.contains(target)) return;
  closeAlbumMenu(false);
  suppressBackdropClick = true;
}

const formattedDate = computed(() => {
  const iso = props.item.localTakenAt ?? props.item.takenAt;
  if (!iso) return props.item.name;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return props.item.name;
  return new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(props.item.localTakenAt ? { timeZone: 'UTC' } : {}),
  }).format(d);
});

// ----- filmstrip thumbnails -----
const filmstripThumbs = reactive<Record<string, string>>({});
const failedFilmstripSrcs = reactive<Record<string, Record<string, boolean>>>({});
const requestedFilmstrip = new Set<string>();
const requestedFilmstripFallback = new Set<string>();
let alive = true;

function isFilmstripSrcFailed(fileId: string, src: string): boolean {
  return Boolean(failedFilmstripSrcs[fileId]?.[src]);
}

function filmstripThumbSrc(m: ViewerMediaItem): string | null {
  const candidates = [filmstripThumbs[m.fileId], m.previewSrc, m.originalSrc];
  for (const src of candidates) {
    if (src && !isFilmstripSrcFailed(m.fileId, src)) return src;
  }
  return null;
}

function onFilmstripThumbError(m: ViewerMediaItem): void {
  const current = filmstripThumbSrc(m);
  if (!current) return;
  if (!failedFilmstripSrcs[m.fileId]) failedFilmstripSrcs[m.fileId] = {};
  failedFilmstripSrcs[m.fileId]![current] = true;
}

function tryLazyFilmstripOriginal(m: ViewerMediaItem): void {
  if (m.kind === 'video' || !m.resolveOriginalUrl || requestedFilmstripFallback.has(m.fileId)) return;
  requestedFilmstripFallback.add(m.fileId);
  m.resolveOriginalUrl()
    .then((u) => {
      if (alive && u && !filmstripThumbs[m.fileId]) {
        filmstripThumbs[m.fileId] = u;
      }
    })
    .catch(() => {
      // Keep clean icon placeholder
    });
}

watch(
  [windowedFilmstripItems, () => props.index, windowAnchorIdx],
  ([entries, activeIdx, anchorIdx]) => {
    for (const entry of entries) {
      const m = entry.item;
      if (isTelegram(m)) continue;
      const nearby =
        Math.abs(entry.index - activeIdx) <= 12 || Math.abs(entry.index - anchorIdx) <= 12;
      if (m.processed && m.hash && !m.fileId.startsWith('yandex:')) {
        if (filmstripThumbs[m.fileId] || requestedFilmstrip.has(m.fileId)) continue;
        requestedFilmstrip.add(m.fileId);
        renditionUrl(m.hash, 'thumbnail')
          .then((u) => {
            if (alive && u) filmstripThumbs[m.fileId] = u;
          })
          .catch(() => {
            if (alive && nearby && !m.previewSrc && !m.originalSrc) {
              tryLazyFilmstripOriginal(m);
            }
          });
      } else if (nearby && !m.previewSrc && !m.originalSrc && !filmstripThumbs[m.fileId]) {
        tryLazyFilmstripOriginal(m);
      }
    }
  },
  { immediate: true },
);

let suppressFilmstripClick = false;

function onFilmstripClick(index: number, item: ViewerMediaItem): void {
  if (suppressFilmstripClick) {
    suppressFilmstripClick = false;
    suppressBackdropClick = false;
    return;
  }
  stopFilmstripMotion();
  if (item.fileId === props.item.fileId) return;
  emit('jump', index, item);
}

// ----- filmstrip inertial horizontal wheel & LMB drag-to-scroll -----

const FILMSTRIP_DRAG_THRESHOLD = 4;
const FILMSTRIP_STALE_RELEASE_MS = 80;
const FILMSTRIP_FRAME_MS = 16.67;

let filmstripVel = 0;
let filmstripRafId: number | null = null;
let filmstripLastTs = 0;

const filmstripDragging = ref(false);
let filmstripDragActive = false;
let filmstripDragListenersBound = false;
let filmstripDragPointerId: number | null = null;
let filmstripDragStartX = 0;
let filmstripDragLastX = 0;
let filmstripDragLastTs = 0;
let filmstripDragLastMoveTs = 0;
let filmstripDragVx = 0;
let filmstripDragHasVelocity = false;
let filmstripDragMoved = false;
let filmstripDragHasButtons = false;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function stopFilmstripInertia(): void {
  if (filmstripRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(filmstripRafId);
  }
  filmstripRafId = null;
  filmstripVel = 0;
  filmstripLastTs = 0;
}

function stepFilmstripInertia(now: number): void {
  filmstripRafId = null;
  const el = filmstripEl.value;
  if (!alive || !el) {
    stopFilmstripInertia();
    return;
  }
  const dtFactor = filmstripLastTs ? Math.min(2.5, Math.max(0.5, (now - filmstripLastTs) / FILMSTRIP_FRAME_MS)) : 1;
  filmstripLastTs = now;

  const prev = el.scrollLeft;
  el.scrollLeft = prev + filmstripVel * dtFactor;
  syncWindowAnchorFromScroll(el);
  const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
  if (maxScroll > 0 && el.scrollLeft === prev && (prev <= 0 || prev >= maxScroll)) {
    stopFilmstripInertia();
    return;
  }

  filmstripVel *= Math.pow(0.91, dtFactor);
  if (Math.abs(filmstripVel) < 0.25) {
    stopFilmstripInertia();
    return;
  }

  if (typeof requestAnimationFrame === 'function') {
    filmstripRafId = requestAnimationFrame(stepFilmstripInertia);
  }
}

function unbindFilmstripDragListeners(): void {
  if (!filmstripDragListenersBound || typeof window === 'undefined') return;
  filmstripDragListenersBound = false;
  window.removeEventListener('pointermove', onFilmstripWindowPointerMove);
  window.removeEventListener('pointerup', onFilmstripWindowPointerUp);
  window.removeEventListener('pointercancel', onFilmstripWindowPointerCancel);
  window.removeEventListener('blur', onFilmstripWindowBlur);
}

function cleanupFilmstripDrag(): void {
  unbindFilmstripDragListeners();
  filmstripDragActive = false;
  filmstripDragPointerId = null;
  filmstripDragMoved = false;
  filmstripDragVx = 0;
  filmstripDragHasVelocity = false;
  filmstripDragHasButtons = false;
  filmstripDragging.value = false;
}

function finishFilmstripDrag(allowInertia: boolean): void {
  if (!filmstripDragActive) return;
  const moved = filmstripDragMoved;
  const vx = filmstripDragVx;
  const staleMs = nowMs() - filmstripDragLastMoveTs;

  cleanupFilmstripDrag();

  if (moved) {
    suppressFilmstripClick = true;
    suppressBackdropClick = true;
    if (
      allowInertia &&
      Math.abs(vx) >= 0.25 &&
      staleMs <= FILMSTRIP_STALE_RELEASE_MS &&
      !matchesMedia('(prefers-reduced-motion: reduce)')
    ) {
      stopFilmstripCenterAnim();
      filmstripVel = Math.max(-95, Math.min(95, vx));
      if (filmstripRafId === null && typeof requestAnimationFrame === 'function') {
        filmstripLastTs = 0;
        filmstripRafId = requestAnimationFrame(stepFilmstripInertia);
      }
    }
  }
}

function onFilmstripPointerDown(event: PointerEvent): void {
  stopFilmstripMotion();
  suppressFilmstripClick = false;
  suppressBackdropClick = false;

  if (event.button !== 0 || event.pointerType === 'touch') return;
  if (!filmstripEl.value || typeof window === 'undefined') return;

  const ts = nowMs();
  filmstripDragActive = true;
  filmstripDragPointerId = event.pointerId ?? null;
  filmstripDragStartX = event.clientX;
  filmstripDragLastX = event.clientX;
  filmstripDragLastTs = ts;
  filmstripDragLastMoveTs = ts;
  filmstripDragVx = 0;
  filmstripDragHasVelocity = false;
  filmstripDragMoved = false;
  filmstripDragHasButtons = typeof event.buttons === 'number' && (event.buttons & 1) !== 0;

  if (!filmstripDragListenersBound) {
    filmstripDragListenersBound = true;
    window.addEventListener('pointermove', onFilmstripWindowPointerMove);
    window.addEventListener('pointerup', onFilmstripWindowPointerUp);
    window.addEventListener('pointercancel', onFilmstripWindowPointerCancel);
    window.addEventListener('blur', onFilmstripWindowBlur);
  }
}

function onFilmstripWindowPointerMove(event: PointerEvent): void {
  if (!filmstripDragActive) return;
  if (filmstripDragPointerId !== null && event.pointerId != null && event.pointerId !== filmstripDragPointerId) {
    return;
  }
  if (event.pointerType === 'mouse' && filmstripDragHasButtons && (event.buttons & 1) === 0) {
    finishFilmstripDrag(false);
    return;
  }
  const el = filmstripEl.value;
  if (!el) {
    cleanupFilmstripDrag();
    return;
  }

  if (!filmstripDragMoved) {
    if (Math.abs(event.clientX - filmstripDragStartX) <= FILMSTRIP_DRAG_THRESHOLD) {
      return;
    }
    filmstripDragMoved = true;
    filmstripDragging.value = true;
  }

  event.preventDefault();
  const ts = nowMs();
  const dx = event.clientX - filmstripDragLastX;
  if (dx !== 0) {
    el.scrollLeft -= dx;
    syncWindowAnchorFromScroll(el);
    const rawDt = ts - filmstripDragLastTs;
    const dt = rawDt > 0 ? Math.max(4, rawDt) : FILMSTRIP_FRAME_MS;
    const instantVx = (-dx / dt) * FILMSTRIP_FRAME_MS;
    if (!filmstripDragHasVelocity || rawDt > FILMSTRIP_STALE_RELEASE_MS) {
      filmstripDragVx = instantVx;
      filmstripDragHasVelocity = true;
    } else {
      filmstripDragVx = filmstripDragVx * 0.45 + instantVx * 0.55;
    }
    filmstripDragLastMoveTs = ts;
  }
  filmstripDragLastX = event.clientX;
  filmstripDragLastTs = ts;
}

function onFilmstripWindowPointerUp(event: PointerEvent): void {
  if (!filmstripDragActive) return;
  if (filmstripDragPointerId !== null && event.pointerId != null && event.pointerId !== filmstripDragPointerId) {
    return;
  }
  finishFilmstripDrag(true);
}

function onFilmstripWindowPointerCancel(event: PointerEvent): void {
  if (!filmstripDragActive) return;
  if (filmstripDragPointerId !== null && event.pointerId != null && event.pointerId !== filmstripDragPointerId) {
    return;
  }
  finishFilmstripDrag(false);
}

function onFilmstripWindowBlur(): void {
  if (!filmstripDragActive) return;
  finishFilmstripDrag(false);
}

function onFilmstripWheel(event: WheelEvent): void {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    return;
  }
  event.preventDefault();
  event.stopPropagation();

  const el = filmstripEl.value;
  if (!el) return;

  const raw = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  const deltaPx = event.deltaMode === 1 ? raw * 36 : event.deltaMode === 2 ? raw * 320 : raw;
  if (deltaPx === 0) return;

  stopFilmstripCenterAnim();

  if (matchesMedia('(prefers-reduced-motion: reduce)')) {
    stopFilmstripInertia();
    el.scrollLeft += deltaPx;
    syncWindowAnchorFromScroll(el);
    return;
  }

  el.scrollLeft += deltaPx * 0.4;
  syncWindowAnchorFromScroll(el);
  filmstripVel = Math.max(-95, Math.min(95, filmstripVel + deltaPx * 0.25));

  if (filmstripRafId === null && typeof requestAnimationFrame === 'function') {
    filmstripLastTs = 0;
    filmstripRafId = requestAnimationFrame(stepFilmstripInertia);
  }
}

// ----- still image: local cache, renditions, or previewSrc / originalSrc / resolveOriginalUrl / downloadLink -----

type ImageStep =
  | 'localFull'
  | 'localThumb'
  | 'preview'
  | 'thumbnail'
  | 'previewSrc'
  | 'originalSrc'
  | 'resolveOriginal'
  | 'downloadLink';

const imgSrc = ref<string | null>(null);
const imgLoading = ref(true);
let imgStep: ImageStep | null = null;
let failedImgSteps = new Set<ImageStep>();
let imgRequest = 0;

function localPreviewForViewerItem(item: ViewerMediaItem) {
  if (item.kind === 'video' || isTelegram(item)) return null;
  return getLocalPreview({
    fileId: item.fileId,
    hash: item.hash,
    name: item.name,
    bytes: item.bytes ?? item.sizeBytes ?? item.size ?? null,
  });
}

function canUseRawDownloadForImage(item: ViewerMediaItem): boolean {
  if (item.kind === 'video') return false;
  if (!item.fileId || isTelegram(item) || item.fileId.startsWith('yandex:') || isPhotosMock()) return false;
  if (!item.hash) return true;
  if (item.processed) return false;
  return isBrowserDecodableImage({
    name: item.name,
    mime: item.mime,
    mimeType: item.mimeType,
    kind: item.kind,
  });
}

function hasCustomImageFallback(item: ViewerMediaItem): boolean {
  return Boolean(
    item.previewSrc ||
      item.originalSrc ||
      item.resolveOriginalUrl ||
      !item.hash ||
      localPreviewForViewerItem(item) ||
      canUseRawDownloadForImage(item),
  );
}

// ----- 3-slot adjacent slide preloading (prev / current / next) -----
const CAROUSEL_GAP_PX = 16;
const CAROUSEL_SLIDE_MS = 230;
const CAROUSEL_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const adjacentSrcCache = reactive(new Map<string, string>());
const adjacentPending = new Set<string>();

const prevItem = computed<ViewerMediaItem | null>(() => {
  if (!props.hasPrev || props.index <= 0) return null;
  return filmstripItems.value[props.index - 1] ?? null;
});

const nextItem = computed<ViewerMediaItem | null>(() => {
  if (!props.hasNext) return null;
  return filmstripItems.value[props.index + 1] ?? null;
});

function resolveSlideCachedSrc(m: ViewerMediaItem | null): string | null {
  if (!m) return null;
  if (isTelegram(m)) return m.previewSrc || null;
  const local = localPreviewForViewerItem(m);
  if (local?.fullUrl) return local.fullUrl;
  if (local?.thumbUrl) return local.thumbUrl;
  const cached = adjacentSrcCache.get(m.fileId);
  if (cached) return cached;
  if (m.previewSrc) return m.previewSrc;
  if (m.originalSrc) return m.originalSrc;
  if (filmstripThumbs[m.fileId]) return filmstripThumbs[m.fileId]!;
  return null;
}

const prevSlideSrc = computed<string | null>(() => resolveSlideCachedSrc(prevItem.value));
const nextSlideSrc = computed<string | null>(() => resolveSlideCachedSrc(nextItem.value));

async function preloadAdjacentSlide(m: ViewerMediaItem | null): Promise<void> {
  if (!m || isTelegram(m) || m.kind === 'video') return;
  if (adjacentSrcCache.has(m.fileId) || adjacentPending.has(m.fileId)) return;
  const local = localPreviewForViewerItem(m);
  if (local?.fullUrl || local?.thumbUrl) {
    adjacentSrcCache.set(m.fileId, local.fullUrl || local.thumbUrl!);
    return;
  }
  adjacentPending.add(m.fileId);
  try {
    let url: string | null = null;
    if (m.processed && m.hash && !m.fileId.startsWith('yandex:')) {
      try {
        url = await renditionUrl(m.hash, 'preview');
      } catch {
        url = await renditionUrl(m.hash, 'thumbnail').catch(() => null);
      }
    } else if (m.previewSrc) {
      url = m.previewSrc;
    } else if (m.originalSrc) {
      url = m.originalSrc;
    } else if (m.resolveOriginalUrl) {
      url = (await m.resolveOriginalUrl().catch(() => null)) || null;
    } else if (canUseRawDownloadForImage(m)) {
      const link = await driveApi.getDownloadLink(m.fileId).catch(() => null);
      if (link?.url) url = withInlineParam(resolveDownloadUrl(link.url));
    }
    if (alive && url) {
      adjacentSrcCache.set(m.fileId, url);
    }
  } finally {
    adjacentPending.delete(m.fileId);
  }
}

watch(
  [prevItem, nextItem],
  ([p, n]) => {
    if (p) void preloadAdjacentSlide(p);
    if (n) void preloadAdjacentSlide(n);
  },
  { immediate: true },
);

async function resolveOriginalMediaUrl(item: ViewerMediaItem): Promise<string | null> {
  if (item.originalSrc) return withInlineParam(item.originalSrc);
  if (item.resolveOriginalUrl) {
    const url = await item.resolveOriginalUrl();
    return url ? withInlineParam(url) : null;
  }
  if (!isTelegram(item) && !isPhotosMock() && item.fileId) {
    const link = await driveApi.getDownloadLink(item.fileId);
    return withInlineParam(resolveDownloadUrl(link.url));
  }
  return null;
}

async function loadImage(): Promise<void> {
  const request = ++imgRequest;
  const item = props.item;
  const local = localPreviewForViewerItem(item);
  const useRenditions = Boolean(!isTelegram(item) && item.processed && item.hash && !item.fileId.startsWith('yandex:'));
  const allowRawDownload = canUseRawDownloadForImage(item);
  const allowFallback = hasCustomImageFallback(item);

  if (!useRenditions && !allowFallback) {
    // Also attempt IDB hydration in case a local thumbnail survived a reload
    if (item.kind !== 'video' && !isTelegram(item)) {
      void hydrateLocalPreview({
        fileId: item.fileId,
        hash: item.hash,
        name: item.name,
        bytes: item.bytes ?? item.sizeBytes ?? item.size ?? null,
      }).then((hydrated) => {
        if (hydrated && request === imgRequest && !imgSrc.value) {
          void loadImage();
        }
      });
    }
    imgSrc.value = null;
    imgStep = null;
    imgLoading.value = false;
    return;
  }

  // If we already have a synchronous source (local preview or preloaded adjacent slot), don't flash loading
  const syncCached = adjacentSrcCache.get(item.fileId);
  imgLoading.value = !(local?.fullUrl || local?.thumbUrl || syncCached);

  const steps: ImageStep[] = [];
  if (!item.processed && item.kind !== 'video') {
    if (local?.fullUrl) steps.push('localFull');
    if (local?.thumbUrl && local.thumbUrl !== local.fullUrl) steps.push('localThumb');
  }
  if (useRenditions) {
    steps.push('preview', 'thumbnail');
  }
  if (item.processed && item.kind !== 'video') {
    if (local?.fullUrl) steps.push('localFull');
    if (local?.thumbUrl && local.thumbUrl !== local.fullUrl) steps.push('localThumb');
  }
  if (allowFallback) {
    if (item.previewSrc) steps.push('previewSrc');
    if (item.kind !== 'video') {
      if (item.originalSrc) steps.push('originalSrc');
      if (item.resolveOriginalUrl) steps.push('resolveOriginal');
      if (allowRawDownload) {
        steps.push('downloadLink');
      }
    }
  }

  for (const step of steps) {
    if (failedImgSteps.has(step)) continue;
    try {
      let url: string | null = null;
      if (step === 'localFull') {
        url = local?.fullUrl ?? null;
      } else if (step === 'localThumb') {
        url = local?.thumbUrl ?? null;
      } else if (step === 'preview' || step === 'thumbnail') {
        url = await renditionUrl(item.hash, step);
      } else if (step === 'previewSrc') {
        url = item.previewSrc ?? null;
      } else if (step === 'originalSrc') {
        url = item.originalSrc ?? null;
      } else if (step === 'resolveOriginal') {
        url = (await item.resolveOriginalUrl?.()) || null;
      } else if (step === 'downloadLink') {
        const link = await driveApi.getDownloadLink(item.fileId);
        url = withInlineParam(resolveDownloadUrl(link.url));
      }
      if (request !== imgRequest) return;
      if (!url) {
        failedImgSteps.add(step);
        continue;
      }
      imgSrc.value = url;
      if (!isTelegram(item)) adjacentSrcCache.set(item.fileId, url);
      imgStep = step;
      imgLoading.value = false;
      if (
        (step === 'previewSrc' || step === 'thumbnail') &&
        item.kind !== 'video' &&
        !fullRequestedForCurrent &&
        (item.originalSrc || item.resolveOriginalUrl)
      ) {
        void preloadOriginalForFallback(item);
      }
      return;
    } catch {
      failedImgSteps.add(step);
    }
  }
  if (request !== imgRequest) return;
  imgSrc.value = null;
  imgStep = null;
  imgLoading.value = false;
}

function onImgError(): void {
  if (imgStep) failedImgSteps.add(imgStep);
  void loadImage();
}

// ----- video: the rendition, else the original, else Range fallback / unsupported codec UX -----

const videoSrc = ref<string | null>(null);
const videoSource = ref<'rendition' | 'original' | 'stream-fallback' | null>(null);
const videoFailed = ref(false);
const videoCodecUnsupported = ref(false);
let videoRequest = 0;

function isYandexViewerItem(item: ViewerMediaItem): boolean {
  return Boolean(item.fileId.startsWith('yandex:') || item.yandexPath || item.noReferrer);
}

const canTransferToQspace = computed(() => {
  const item = props.item;
  if (item.share) return false;
  return Boolean(item.fileId.startsWith('yandex:') || item.yandexPath);
});

async function loadStreamFallback(request: number, priorCodecError = false): Promise<void> {
  const item = props.item;
  if (typeof item.resolveStreamFallbackUrl !== 'function') {
    videoSrc.value = null;
    videoFailed.value = true;
    if (priorCodecError && isYandexViewerItem(item)) {
      videoCodecUnsupported.value = true;
    }
    return;
  }
  try {
    const url = await item.resolveStreamFallbackUrl();
    if (request !== videoRequest) return;
    if (url) {
      videoSrc.value = url;
      videoSource.value = 'stream-fallback';
    } else {
      videoSrc.value = null;
      videoFailed.value = true;
      if (isYandexViewerItem(item)) {
        videoCodecUnsupported.value = true;
      }
    }
  } catch {
    if (request !== videoRequest) return;
    videoSrc.value = null;
    videoFailed.value = true;
    if (priorCodecError && isYandexViewerItem(item)) {
      videoCodecUnsupported.value = true;
    }
  }
}

async function loadOriginal(request: number): Promise<void> {
  const item = props.item;
  try {
    const url = await resolveOriginalMediaUrl(item);
    if (request !== videoRequest) return;
    if (url) {
      videoSrc.value = url;
      videoSource.value = 'original';
      return;
    }
  } catch {
    if (request !== videoRequest) return;
  }
  if (typeof item.resolveStreamFallbackUrl === 'function') {
    await loadStreamFallback(request);
    return;
  }
  videoSrc.value = null;
  videoFailed.value = true;
}

async function loadVideo(): Promise<void> {
  const request = ++videoRequest;
  videoSrc.value = null;
  videoSource.value = null;
  videoFailed.value = false;
  videoCodecUnsupported.value = false;
  const item = props.item;
  if (item.kind !== 'video') return;
  if (isPhotosMock() && !item.originalSrc && !item.resolveOriginalUrl) {
    videoFailed.value = true;
    return;
  }
  if (
    !isTelegram(item) &&
    item.processed &&
    item.hash &&
    !item.fileId.startsWith('yandex:') &&
    !isPhotosMock() &&
    item.videoRendition !== false
  ) {
    try {
      const url = await renditionUrl(item.hash, 'video');
      if (request !== videoRequest) return;
      videoSrc.value = url;
      videoSource.value = 'rendition';
      return;
    } catch {
      // Fall through to original video URL
    }
  }
  await loadOriginal(request);
}

function onVideoError(event?: Event): void {
  const request = videoRequest;
  const item = props.item;
  const mediaErrCode = (event?.target as HTMLVideoElement | null)?.error?.code ?? null;
  const isCodecOrSrcErr = mediaErrCode === 3 || mediaErrCode === 4;

  if (videoSource.value === 'rendition') {
    void loadOriginal(request);
    return;
  }
  if (videoSource.value === 'original' && typeof item.resolveStreamFallbackUrl === 'function') {
    void loadStreamFallback(request, isCodecOrSrcErr);
    return;
  }
  if (isYandexViewerItem(item) && (videoSource.value === 'stream-fallback' || isCodecOrSrcErr)) {
    videoCodecUnsupported.value = true;
  }
  videoSrc.value = null;
  videoFailed.value = true;
}

// ----- zoom, pan, pinch, full-res upgrade -----

const MAX_SCALE = 6;
const DOUBLE_TAP_SCALE = 2.5;
const zoom = reactive({ scale: 1, x: 0, y: 0 });
const gesturing = ref(false);
const mediaStyle = computed<Record<string, string>>(() => {
  const style: Record<string, string> = {};
  const aspect = mediaAspect.value;
  const availW = stageContentBox.w;
  const availH = stageContentBox.h;
  if (aspect && aspect > 0 && availW > 0 && availH > 0) {
    let fittedW = Math.min(availW, availH * aspect);
    let fittedH = fittedW / aspect;
    if (fittedH > availH) {
      fittedH = availH;
      fittedW = fittedH * aspect;
    }
    style.width = `${Math.max(1, Math.round(fittedW))}px`;
    style.height = `${Math.max(1, Math.round(fittedH))}px`;
    style.objectFit = 'contain';
  } else {
    style.width = '100%';
    style.height = '100%';
    style.objectFit = 'contain';
  }
  const touchTransform = touchPhysics.mediaTransformStyle.value;
  if (touchPhysics.mode.value !== 'swipe-x' && Object.keys(touchTransform).length > 0) {
    Object.assign(style, touchTransform);
  } else if (zoom.scale > 1 || zoom.x !== 0 || zoom.y !== 0) {
    style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
  }
  return style;
});

// ----- 3-slot carousel track transform & smooth commit on release -----
const carouselAnimDx = ref<number | null>(null);
const carouselAnimating = ref(false);
let carouselPendingDir: 'prev' | 'next' | null = null;
let carouselFallbackTimer: ReturnType<typeof setTimeout> | null = null;
let lastActiveSwipeX = 0;

function clearCarouselTimer(): void {
  if (carouselFallbackTimer !== null) {
    clearTimeout(carouselFallbackTimer);
    carouselFallbackTimer = null;
  }
}

function finishCarouselCommit(): void {
  clearCarouselTimer();
  const dir = carouselPendingDir;
  carouselPendingDir = null;
  carouselAnimating.value = false;
  carouselAnimDx.value = null;
  lastActiveSwipeX = 0;
  if (dir === 'next') emit('next');
  else if (dir === 'prev') emit('prev');
}

function onCarouselTransitionEnd(event: TransitionEvent): void {
  if (event.target !== carouselTrackEl.value) return;
  if (event.propertyName && event.propertyName !== 'transform') return;
  if (carouselPendingDir) {
    finishCarouselCommit();
  } else if (carouselAnimating.value) {
    carouselAnimating.value = false;
    carouselAnimDx.value = null;
  }
}

function commitCarouselSwipe(dir: 'prev' | 'next'): void {
  const stageW = stageEl.value?.clientWidth || stageEl.value?.getBoundingClientRect?.().width || 0;
  const reduced = matchesMedia('(prefers-reduced-motion: reduce)');
  if (stageW <= 0 || reduced || Math.abs(lastActiveSwipeX) === 0) {
    lastActiveSwipeX = 0;
    if (dir === 'next') emit('next');
    else emit('prev');
    return;
  }
  clearCarouselTimer();
  carouselPendingDir = dir;
  carouselAnimating.value = true;
  carouselAnimDx.value = dir === 'next' ? -(stageW + CAROUSEL_GAP_PX) : stageW + CAROUSEL_GAP_PX;
  carouselFallbackTimer = setTimeout(() => {
    if (carouselPendingDir === dir) finishCarouselCommit();
  }, CAROUSEL_SLIDE_MS + 40);
}

const carouselTrackStyle = computed<Record<string, string>>(() => {
  if (carouselAnimating.value && carouselAnimDx.value !== null) {
    return {
      transform: `translate3d(${Math.round(carouselAnimDx.value)}px, 0px, 0)`,
      transition: `transform ${CAROUSEL_SLIDE_MS}ms ${CAROUSEL_EASING}`,
      willChange: 'transform',
    };
  }
  if (touchPhysics.mode.value === 'swipe-x' && zoom.scale <= 1.01) {
    const raw = touchPhysics.swipeX.value;
    // Scale edge rubber-band from 0.25x to 0.35x at boundaries
    const atEdge = (raw > 0 && !props.hasPrev) || (raw < 0 && !props.hasNext);
    const dx = atEdge ? raw * 1.4 : raw;
    return {
      transform: `translate3d(${Math.round(dx * 100) / 100}px, 0px, 0)`,
      transition: 'none',
      willChange: 'transform',
    };
  }
  if (touchPhysics.mode.value === 'settling' && Math.abs(lastActiveSwipeX) > 0) {
    return {
      transform: 'translate3d(0px, 0px, 0)',
      transition: `transform ${CAROUSEL_SLIDE_MS}ms ${CAROUSEL_EASING}`,
      willChange: 'transform',
    };
  }
  return {
    transform: 'translate3d(0px, 0px, 0)',
    transition: 'none',
    willChange: 'transform',
  };
});

const fullPreloadSrc = ref<string | null>(null);
let fullRequestedForCurrent = false;
let fullRequest = 0;

async function preloadOriginalForFallback(item: ViewerMediaItem): Promise<void> {
  const fileId = item.fileId;
  if (fullRequestedForCurrent || item.kind === 'video') return;
  fullRequestedForCurrent = true;
  const req = ++fullRequest;
  try {
    const url = item.originalSrc || (await item.resolveOriginalUrl?.()) || null;
    if (!alive || req !== fullRequest || props.item.fileId !== fileId) {
      if (props.item.fileId === fileId) fullRequestedForCurrent = false;
      return;
    }
    if (url && url !== imgSrc.value) {
      fullPreloadSrc.value = url;
    }
  } catch {
    if (req === fullRequest && props.item.fileId === fileId) {
      fullRequestedForCurrent = false;
    }
  }
}

async function maybeUpgradeFullRes(): Promise<void> {
  const item = props.item;
  const fileId = item.fileId;
  if (
    zoom.scale <= 1.05 ||
    (isPhotosMock() && !item.originalSrc && !item.resolveOriginalUrl) ||
    item.kind === 'video' ||
    !imgSrc.value ||
    fullRequestedForCurrent
  ) {
    return;
  }
  fullRequestedForCurrent = true;
  const req = ++fullRequest;
  try {
    const url = await resolveOriginalMediaUrl(item);
    if (!alive || req !== fullRequest || props.item.fileId !== fileId) {
      if (props.item.fileId === fileId) fullRequestedForCurrent = false;
      return;
    }
    if (url && url !== imgSrc.value) {
      fullPreloadSrc.value = url;
    }
  } catch {
    if (req === fullRequest && props.item.fileId === fileId) {
      fullRequestedForCurrent = false;
    }
    // Ignore errors silently so mock/offline previews stay intact
  }
}

function onFullPreloadLoad(): void {
  if (fullPreloadSrc.value) {
    imgSrc.value = fullPreloadSrc.value;
    imgStep = props.item.originalSrc ? 'originalSrc' : props.item.resolveOriginalUrl ? 'resolveOriginal' : 'downloadLink';
  }
}

const pointers = new Map<number, { x: number; y: number; startX: number; startY: number; hasButtons: boolean }>();
let pinch: { distance: number; scale: number; startDistance: number } | null = null;
let suppressBackdropClick = false;
let windowPointerListenersBound = false;
let hasCapturedPointerId: number | null = null;
let pointerDownOnMedia = false;
let didPanSinceDown = false;

function releaseStagePointerCapture(target?: HTMLElement | null, id?: number): void {
  const captureId = id ?? hasCapturedPointerId;
  if (captureId === null || hasCapturedPointerId !== captureId) return;
  hasCapturedPointerId = null;
  const el = target ?? stageEl.value;
  try {
    el?.releasePointerCapture?.(captureId);
  } catch {
    // Ignore synthetic/unsupported pointer capture
  }
}

function onWindowPointerRelease(event: PointerEvent): void {
  const id = event.pointerId ?? 1;
  if (!pointers.has(id)) return;
  pointers.delete(id);
  releaseStagePointerCapture(stageEl.value, id);
  if (pointers.size < 2) pinch = null;
  if (pointers.size === 0) {
    gesturing.value = false;
    unbindWindowPointerListeners();
  }
}

function onWindowBlur(): void {
  if (pointers.size === 0 && !gesturing.value) return;
  releaseStagePointerCapture();
  pointers.clear();
  pinch = null;
  gesturing.value = false;
  unbindWindowPointerListeners();
}

function bindWindowPointerListeners(): void {
  if (windowPointerListenersBound || typeof window === 'undefined') return;
  windowPointerListenersBound = true;
  window.addEventListener('pointerup', onWindowPointerRelease);
  window.addEventListener('pointercancel', onWindowPointerRelease);
  window.addEventListener('blur', onWindowBlur);
}

function unbindWindowPointerListeners(): void {
  if (!windowPointerListenersBound || typeof window === 'undefined') return;
  windowPointerListenersBound = false;
  window.removeEventListener('pointerup', onWindowPointerRelease);
  window.removeEventListener('pointercancel', onWindowPointerRelease);
  window.removeEventListener('blur', onWindowBlur);
}

function resetZoom(): void {
  releaseStagePointerCapture();
  zoom.scale = 1;
  zoom.x = 0;
  zoom.y = 0;
  gesturing.value = false;
  didPanSinceDown = false;
  pointers.clear();
  pinch = null;
  unbindWindowPointerListeners();
}

function imageFrame(fallbackX = 0, fallbackY = 0) {
  const img = imgEl.value;
  if (!img) return null;
  const offsetParent = img.offsetParent as HTMLElement | null;
  const stage = stageEl.value ?? offsetParent ?? img.parentElement;
  const stageRect = stage?.getBoundingClientRect();
  if (offsetParent && img.offsetWidth > 0 && img.offsetHeight > 0) {
    const parentRect = offsetParent.getBoundingClientRect();
    return {
      cx: parentRect.left + img.offsetLeft + img.offsetWidth / 2,
      cy: parentRect.top + img.offsetTop + img.offsetHeight / 2,
      width: img.offsetWidth,
      height: img.offsetHeight,
      stageWidth: stageRect?.width ?? parentRect.width,
      stageHeight: stageRect?.height ?? parentRect.height,
    };
  }
  const imgRect = img.getBoundingClientRect();
  const width = imgRect.width;
  const height = imgRect.height;
  const stageWidth = stageRect?.width ?? 0;
  const stageHeight = stageRect?.height ?? 0;
  return {
    cx: width > 0 ? imgRect.left + width / 2 : stageWidth > 0 && stageRect ? stageRect.left + stageWidth / 2 : fallbackX,
    cy: height > 0 ? imgRect.top + height / 2 : stageHeight > 0 && stageRect ? stageRect.top + stageHeight / 2 : fallbackY,
    width,
    height,
    stageWidth,
    stageHeight,
  };
}

function clampPan(): void {
  const frame = imageFrame();
  if (!frame || zoom.scale <= 1) {
    zoom.x = 0;
    zoom.y = 0;
    return;
  }
  const limitX = Math.max(0, (frame.width * zoom.scale - frame.stageWidth) / 2);
  const limitY = Math.max(0, (frame.height * zoom.scale - frame.stageHeight) / 2);
  zoom.x = Math.min(limitX, Math.max(-limitX, zoom.x));
  zoom.y = Math.min(limitY, Math.max(-limitY, zoom.y));
}

function zoomAt(scale: number, px: number, py: number): void {
  const frame = imageFrame(px, py);
  if (!frame) return;
  const next = Math.min(MAX_SCALE, Math.max(1, scale));
  if (next <= 1) {
    resetZoom();
    return;
  }
  const ratio = next / zoom.scale;
  zoom.x = px - frame.cx - ratio * (px - frame.cx - zoom.x);
  zoom.y = py - frame.cy - ratio * (py - frame.cy - zoom.y);
  zoom.scale = next;
  clampPan();
  if (zoom.scale > 1.05) void maybeUpgradeFullRes();
}

function isStageZoomable(event: Event): boolean {
  return (
    props.item.kind !== 'video' &&
    Boolean(imgSrc.value) &&
    !(event.target as Element | null)?.closest?.('button, video')
  );
}

function pinchDistance(): number {
  const [a, b] = [...pointers.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}

function pinchCentre(): { x: number; y: number } | null {
  const [a, b] = [...pointers.values()];
  return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
}

function onStageWheel(event: WheelEvent): void {
  if (props.item.kind === 'video' || !imgSrc.value) return;
  if (!(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  event.stopPropagation();
  const dy = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaMode === 2 ? event.deltaY * 300 : event.deltaY;
  zoomAt(zoom.scale * Math.exp(-dy * 0.0045), event.clientX, event.clientY);
}

function onStagePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'touch') return;
  pointerDownOnMedia = Boolean(
    (event.target as Element | null)?.closest?.('[data-viewer-image], [data-viewer-video], .pv-codec-fallback'),
  );
  didPanSinceDown = false;
  if (!isStageZoomable(event)) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const id = event.pointerId ?? 1;
  const hasButtons = typeof event.buttons === 'number' && (event.buttons & 1) !== 0;
  pointers.set(id, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, hasButtons });
  bindWindowPointerListeners();
  suppressBackdropClick = false;
  suppressFilmstripClick = false;
  if (pointers.size === 2) {
    const dist = pinchDistance();
    pinch = { distance: dist, scale: zoom.scale, startDistance: dist };
    gesturing.value = true;
    suppressBackdropClick = true;
  }
}

function onStagePointerMove(event: PointerEvent): void {
  if (event.pointerType === 'touch') return;
  const id = event.pointerId ?? 1;
  const before = pointers.get(id);
  if (!before) return;
  if (event.pointerType === 'mouse' && before.hasButtons && (event.buttons & 1) === 0) {
    pointers.delete(id);
    releaseStagePointerCapture(event.currentTarget as HTMLElement | null, id);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      gesturing.value = false;
      unbindWindowPointerListeners();
    }
    return;
  }
  const next = {
    x: event.clientX,
    y: event.clientY,
    startX: before.startX,
    startY: before.startY,
    hasButtons: before.hasButtons,
  };
  pointers.set(id, next);
  if (pinch && pointers.size >= 2) {
    const centre = pinchCentre();
    const dist = pinchDistance();
    if (Math.abs(dist - pinch.startDistance) > 3) {
      suppressBackdropClick = true;
    }
    if (centre && pinch.distance > 0) {
      zoomAt(pinch.scale * (dist / pinch.distance), centre.x, centre.y);
    }
    return;
  }
  if (zoom.scale > 1 && pointers.size === 1) {
    const distFromStart = Math.hypot(next.x - before.startX, next.y - before.startY);
    if (!didPanSinceDown && distFromStart <= 3) {
      return;
    }
    if (!didPanSinceDown) {
      didPanSinceDown = true;
      suppressBackdropClick = true;
      gesturing.value = true;
      try {
        (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(id);
        hasCapturedPointerId = id;
      } catch {
        // Ignore synthetic/unsupported pointer capture
      }
    }
    const dx = next.x - before.x;
    const dy = next.y - before.y;
    zoom.x += dx;
    zoom.y += dy;
    clampPan();
  }
}

function onStagePointerUp(event: PointerEvent): void {
  if (event.pointerType === 'touch') return;
  const id = event.pointerId ?? 1;
  pointers.delete(id);
  releaseStagePointerCapture(event.currentTarget as HTMLElement | null, id);
  if (pointers.size < 2) pinch = null;
  if (pointers.size === 0) {
    gesturing.value = false;
    unbindWindowPointerListeners();
  }
}

function onImageClick(): void {
  const wasGesture = suppressBackdropClick || didPanSinceDown;
  suppressBackdropClick = false;
  suppressFilmstripClick = false;
  pointerDownOnMedia = false;
  didPanSinceDown = false;
  if (!wasGesture && zoom.scale <= 1.01 && !touchPhysics.shouldIgnoreDblClick()) {
    chromeHidden.value = !chromeHidden.value;
  }
}

function onImageDblClick(event: MouseEvent): void {
  if (props.item.kind === 'video' || !imgSrc.value) return;
  if (touchPhysics.shouldIgnoreDblClick()) return;
  pointerDownOnMedia = false;
  didPanSinceDown = false;
  if (zoom.scale > 1.01) resetZoom();
  else zoomAt(DOUBLE_TAP_SCALE, event.clientX, event.clientY);
}

const touchPhysics = usePhotoViewerTouchPhysics({
  stageEl,
  zoom,
  canZoom: () => props.item.kind !== 'video' && Boolean(imgSrc.value),
  hasPrev: () => props.hasPrev,
  hasNext: () => props.hasNext,
  disabled: () => albumMenuOpen.value || sideInfoOpen.value || mobileMoreOpen.value || carouselPendingDir !== null,
  getImageFrame: (fallbackX, fallbackY) => imageFrame(fallbackX, fallbackY),
  clampPan,
  zoomAt,
  resetZoom,
  onZoomUpgrade: () => {
    void maybeUpgradeFullRes();
  },
  onPrev: () => commitCarouselSwipe('prev'),
  onNext: () => commitCarouselSwipe('next'),
  onClose: () => emit('close'),
  onGestureSuppressClick: () => {
    suppressBackdropClick = true;
  },
});

watch(
  () => [touchPhysics.mode.value, touchPhysics.swipeX.value] as const,
  ([m, sx]) => {
    if (m === 'swipe-x') {
      lastActiveSwipeX = sx;
    } else if (m === 'pending' && !carouselPendingDir) {
      lastActiveSwipeX = 0;
    }
  },
  { flush: 'sync' },
);

function stageCenter(): { x: number; y: number } {
  const rect = stageEl.value?.getBoundingClientRect();
  if (rect && (rect.width > 0 || rect.height > 0)) {
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  return { x: 0, y: 0 };
}

function loadItem(): void {
  failedImgSteps = new Set();
  const seed = resolveSlideCachedSrc(props.item);
  imgSrc.value = seed;
  imgStep = null;
  fullRequest++;
  fullPreloadSrc.value = null;
  fullRequestedForCurrent = false;
  void loadImage();
  void loadVideo();
}

// The Telegram thumbnail may arrive after the original has failed or while a video is loading.
watch(() => props.item.previewSrc, (url) => {
  if (telegram.value && url && !imgSrc.value) {
    imgSrc.value = url;
    imgStep = 'previewSrc';
  }
});

let lastLoadedFileId = props.item.fileId;

watch(
  () => [props.item.fileId, props.index] as const,
  async ([nextId, nextIndex]) => {
    const fileChanged = nextId !== lastLoadedFileId;
    lastLoadedFileId = nextId;
    syncWindowAnchor(nextIndex);
    if (fileChanged) {
      touchPhysics.reset();
      resetZoom();
      suppressBackdropClick = false;
      suppressFilmstripClick = false;
      pointerDownOnMedia = false;
      didPanSinceDown = false;
      cleanupFilmstripDrag();
      stopFilmstripMotion();
      loadItem();
    } else {
      stopFilmstripCenterAnim();
    }
    await nextTick();
    centerActiveFilmstripThumb('smooth');
    if (fileChanged && !rootEl.value?.contains(document.activeElement)) {
      rootEl.value?.focus();
    }
  },
);

// Deep-linked media hydrates from a lightweight stub with the same fileId: reload once kind/hash/processed upgrades.
watch(
  () => [props.item.kind, props.item.hash, props.item.processed] as const,
  (next, prev) => {
    if (props.item.fileId !== lastLoadedFileId) return;
    if (!prev || (next[0] === prev[0] && next[1] === prev[1] && next[2] === prev[2])) return;
    loadItem();
  },
);

function onBackdropClick(e: MouseEvent): void {
  if (albumMenuOpen.value) {
    closeAlbumMenu(false);
    suppressBackdropClick = false;
    suppressFilmstripClick = false;
    pointerDownOnMedia = false;
    didPanSinceDown = false;
    e.stopPropagation();
    return;
  }
  if (
    zoom.scale > 1.001
    || pointerDownOnMedia
    || didPanSinceDown
    || suppressBackdropClick
    || suppressFilmstripClick
  ) {
    suppressBackdropClick = false;
    suppressFilmstripClick = false;
    pointerDownOnMedia = false;
    didPanSinceDown = false;
    e.stopPropagation();
    return;
  }
  if (e.target === e.currentTarget) {
    emit('close');
  }
}

function closeSideInfo(): void {
  sideInfoOpen.value = false;
  void nextTick(() => {
    if (!rootEl.value?.contains(document.activeElement)) rootEl.value?.focus();
  });
}

function toggleSideInfo(): void {
  if (!props.canInfo) return;
  if (sideInfoOpen.value) {
    closeSideInfo();
  } else {
    sideInfoOpen.value = true;
  }
  emit('info', props.item);
}

async function downloadCurrent(): Promise<void> {
  try {
    if (props.item.downloadAction) {
      await props.item.downloadAction();
      return;
    }
    if (!isTelegram(props.item)) await downloadDriveFile(props.item.fileId, props.item.name);
  } catch {
    // Ignore transient download errors here
  }
}

// ----- keyboard, touch, focus -----

function focusables(): HTMLElement[] {
  const root = rootEl.value;
  if (!root) return [];
  return Array.from(
    root.querySelectorAll<HTMLElement>('button:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])'),
  );
}

function onKeydown(event: KeyboardEvent): void {
  const physical = layoutShortcutsEnabled();
  const key = shortcutKey(event);
  const resetKey = key === '0' || (event.code === 'Numpad0' && event.key === '0');
  const zoomInKey = event.key === '+' || event.key === '=' || (physical && (event.code === 'Equal' || event.code === 'NumpadAdd'));
  const zoomOutKey = event.key === '-' || event.key === '_' || (physical && (event.code === 'Minus' || event.code === 'NumpadSubtract'));
  const allowShortcut = !physical || (!event.defaultPrevented && !event.altKey && !event.isComposing &&
    event.keyCode !== 229 && !event.getModifierState?.('AltGraph') &&
    !(event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input, textarea, select'))));
  if (event.key === 'Enter' || event.key === ' ') {
    suppressFilmstripClick = false;
    return;
  }
  if (event.key === 'Escape') {
    event.stopPropagation();
    event.preventDefault();
    if (mobileMoreOpen.value) {
      closeMobileMore();
      return;
    }
    if (albumMenuOpen.value) {
      closeAlbumMenu(true);
      return;
    }
    if (sideInfoOpen.value) {
      closeSideInfo();
      return;
    }
    emit('close');
    return;
  } else if (
    allowShortcut && (event.ctrlKey || event.metaKey) &&
    (zoomInKey || zoomOutKey || resetKey)
  ) {
    if (props.item.kind !== 'video' && imgSrc.value) {
      const center = stageCenter();
      if (resetKey) {
        resetZoom();
      } else if (zoomInKey) {
        zoomAt(zoom.scale * 1.25, center.x, center.y);
      } else {
        zoomAt(zoom.scale / 1.25, center.x, center.y);
      }
    }
  } else if (props.canInfo && allowShortcut && (!physical || (!event.ctrlKey && !event.metaKey)) && key === 'i' && !['INPUT', 'TEXTAREA'].includes((event.target as HTMLElement | null)?.tagName ?? '')) {
    toggleSideInfo();
  } else if (event.key === 'Tab') {
    const list = focusables();
    const first = list[0];
    const last = list[list.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === rootEl.value)) last.focus();
    else if (!event.shiftKey && active === last) first.focus();
    else return;
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if ((event.target as HTMLElement | null)?.tagName === 'VIDEO') return;
    if (event.key === 'ArrowLeft' && props.hasPrev) emit('prev');
    else if (event.key === 'ArrowRight' && props.hasNext) emit('next');
    else return;
  } else {
    return;
  }
  event.preventDefault();
}

let opener: HTMLElement | null = null;
let unregisterBackHandler: (() => void) | null = null;

function onDocKeydown(event: KeyboardEvent): void {
  if (!rootEl.value) return;
  if (event.target instanceof Node && rootEl.value.contains(event.target)) return;
  if (document.querySelector('[data-testid="unified-share-panel"], [data-gallery-upload-folder-picker], .dashboard-modal-backdrop')) return;
  const tag = (event.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  onKeydown(event);
}

onMounted(async () => {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.viewerFullscreen = '1';
  }
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  unregisterBackHandler = registerBackHandler(() => {
    if (mobileMoreOpen.value) {
      closeMobileMore();
      return true;
    }
    if (albumMenuOpen.value) {
      closeAlbumMenu(true);
      return true;
    }
    if (sideInfoOpen.value) {
      closeSideInfo();
      return true;
    }
    emit('close');
    return true;
  });
  measureStageContentBox();
  if (typeof ResizeObserver !== 'undefined' && stageEl.value) {
    stageResizeObserver = new ResizeObserver(measureStageContentBox);
    stageResizeObserver.observe(stageEl.value);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', measureStageContentBox);
  }
  document.addEventListener('pointerdown', onDocAlbumPointerDown);
  document.addEventListener('keydown', onDocKeydown);
  loadItem();
  await nextTick();
  measureStageContentBox();
  centerActiveFilmstripThumb('auto');
  rootEl.value?.focus();
});

onBeforeUnmount(() => {
  alive = false;
  if (typeof document !== 'undefined') {
    delete document.documentElement.dataset.viewerFullscreen;
  }
  touchPhysics.reset();
  clearCarouselTimer();
  unregisterBackHandler?.();
  unregisterBackHandler = null;
  imgRequest++;
  videoRequest++;
  fullRequest++;
  stageResizeObserver?.disconnect();
  stageResizeObserver = null;
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', measureStageContentBox);
  }
  document.removeEventListener('pointerdown', onDocAlbumPointerDown);
  document.removeEventListener('keydown', onDocKeydown);
  releaseStagePointerCapture();
  unbindWindowPointerListeners();
  cleanupFilmstripDrag();
  stopFilmstripMotion();
  if (opener?.isConnected) opener.focus();
});
</script>

<style scoped>
.pv {
  --pv-text: #f4f6fa;
  --pv-text-muted: rgba(244, 246, 250, 0.78);
  --pv-text-soft: rgba(244, 246, 250, 0.88);
  --pv-glass: rgba(20, 22, 28, 0.68);
  --pv-glass-hover: rgba(34, 38, 48, 0.84);
  --pv-menu-bg: rgba(16, 18, 24, 0.94);
  --pv-accent-tint: color-mix(in srgb, var(--ui-brand) 18%, transparent);
  --pv-accent-border: color-mix(in srgb, var(--ui-brand) 50%, rgba(255, 255, 255, 0.25));
  --pv-accent-text: color-mix(in srgb, var(--ui-brand) 58%, #f4f6fa);
  position: fixed;
  inset: 0;
  z-index: var(--z-viewer, 900);
  display: flex;
  overflow: hidden;
  height: 100vh;
  height: 100dvh;
  background: rgba(8, 10, 14, calc(0.74 * var(--pv-scrim-alpha, 1)));
  backdrop-filter: blur(22px) saturate(1.18);
  -webkit-backdrop-filter: blur(22px) saturate(1.18);
  color: var(--pv-text);
  outline: none;
}
:root[data-theme='light'] .pv {
  background: rgba(14, 16, 22, calc(0.58 * var(--pv-scrim-alpha, 1)));
}
.pv-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  position: relative;
}
.pv-top {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 18px;
  padding-top: max(12px, env(safe-area-inset-top, 0px));
  background: linear-gradient(rgba(8, 10, 14, 0.56), transparent);
  flex: none;
  transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.pv-top.is-chrome-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translate3d(0, -16px, 0);
}
.pv-mobile-counter {
  display: none;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: var(--pv-glass);
  backdrop-filter: blur(18px) saturate(1.4);
  -webkit-backdrop-filter: blur(18px) saturate(1.4);
  color: var(--pv-text);
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}
.pv-mobile-more-btn {
  display: none;
  flex: none;
}
.pv-back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: var(--pv-glass);
  color: var(--pv-text);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  flex: none;
}
.pv-back:hover {
  background: var(--pv-glass-hover);
  border-color: var(--pv-accent-border);
}
.pv-title-center {
  flex: 1;
  min-width: 0;
  text-align: center;
  pointer-events: none;
}
.pv-meta-line {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--pv-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pv-sub-line {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--pv-text-muted);
}
.pv-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pv-count {
  flex: none;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.pv-dims,
.pv-size {
  flex: none;
  white-space: nowrap;
  color: var(--pv-text-soft);
  font-variant-numeric: tabular-nums;
}
.pv-album-wrap {
  position: relative;
  display: inline-flex;
}
.pv-album-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 20;
  min-width: 224px;
  max-width: min(290px, calc(100vw - 24px));
  padding: 6px;
  border-radius: 14px;
  background: var(--pv-menu-bg);
  border: 1px solid color-mix(in srgb, var(--ui-brand) 28%, rgba(255, 255, 255, 0.16));
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.52);
  backdrop-filter: blur(20px) saturate(1.25);
  -webkit-backdrop-filter: blur(20px) saturate(1.25);
  color: var(--pv-text);
}
.pv-album-menu-head {
  padding: 5px 8px 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: rgba(244, 246, 250, 0.72);
}
.pv-album-menu-note {
  padding: 8px;
  font-size: 12.5px;
  color: rgba(244, 246, 250, 0.65);
}
.pv-album-menu-list {
  max-height: 220px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pv-album-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.pv-album-item:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ui-brand) 16%, transparent);
}
.pv-album-item.is-member {
  color: var(--pv-accent-text);
  font-weight: 600;
}
.pv-album-item-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pv-album-check {
  flex: none;
  color: var(--ui-brand, #44cf6e);
}
.pv-album-menu-sep {
  height: 1px;
  margin: 5px 4px;
  background: rgba(255, 255, 255, 0.12);
}
.pv-album-new-trigger {
  justify-content: flex-start;
  color: var(--pv-accent-text);
}
.pv-album-new-form {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 2px 0;
}
.pv-album-new-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--ui-brand) 38%, rgba(255, 255, 255, 0.2));
  background: rgba(255, 255, 255, 0.08);
  color: var(--pv-text);
  font: inherit;
  font-size: 12.5px;
}
.pv-album-new-input:focus-visible,
.pv-album-item:focus-visible,
.pv-album-new-submit:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
.pv-album-new-submit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--pv-accent-border);
  background: var(--pv-accent-tint);
  color: var(--pv-accent-text);
  cursor: pointer;
  flex: none;
}
.pv-album-new-submit:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.pv-pop-enter-active,
.pv-pop-leave-active {
  transition: opacity 0.14s ease, transform 0.14s ease;
}
.pv-pop-enter-from,
.pv-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.97);
}
.pv-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.pv-icon-btn,
.pv-nav {
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: var(--pv-glass);
  color: var(--pv-text);
  cursor: pointer;
}
.pv-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 999px;
}
.pv-icon-btn.active {
  border-color: var(--pv-accent-border);
  background: var(--pv-accent-tint);
  color: var(--pv-accent-text);
}
.pv-icon-btn[data-viewer-fav].active {
  color: #ff5d73;
  border-color: rgba(255, 93, 115, 0.5);
  background: rgba(255, 93, 115, 0.16);
}
.pv-icon-btn:hover,
.pv-nav:hover {
  background: var(--pv-glass-hover);
  border-color: var(--pv-accent-border);
}
.pv-icon-btn-danger:hover {
  background: rgba(255, 93, 115, 0.22);
  border-color: rgba(255, 93, 115, 0.55);
  color: #ff8a9b;
}
.pv-back,
.pv-icon-btn,
.pv-nav,
.pv-thumb {
  -webkit-tap-highlight-color: transparent;
}
.pv-back:focus-visible,
.pv-icon-btn:focus-visible,
.pv-nav:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
.pv-stage {
  flex: 1 1 0%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 64px 12px;
  position: relative;
}
.pv-carousel-track {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.pv-slide {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
}
.pv-slide-prev {
  transform: translate3d(calc(-100% - 16px), 0, 0);
  pointer-events: none;
}
.pv-slide-current {
  transform: translate3d(0, 0, 0);
}
.pv-slide-next {
  transform: translate3d(calc(100% + 16px), 0, 0);
  pointer-events: none;
}
.pv-slide-adj-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.pv-mobile-capsule-wrap {
  display: none;
  justify-content: center;
  align-items: center;
  padding: 6px 16px 4px;
  flex: none;
  position: relative;
  z-index: 4;
  transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.pv-mobile-capsule-wrap.is-no-filmstrip,
.pv-mobile-capsule-wrap:last-child {
  padding-bottom: max(12px, env(safe-area-inset-bottom, 0px));
}
.pv-mobile-capsule-wrap.is-chrome-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translate3d(0, 16px, 0);
}
.pv-mobile-capsule {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(20, 22, 28, 0.72);
  backdrop-filter: blur(22px) saturate(1.55);
  -webkit-backdrop-filter: blur(22px) saturate(1.55);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
}
.pv-capsule-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--pv-text);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background 140ms ease, color 140ms ease;
}
.pv-capsule-btn:active {
  background: rgba(255, 255, 255, 0.14);
}
.pv-capsule-btn.active {
  background: var(--pv-accent-tint);
  border-color: var(--pv-accent-border);
  color: var(--pv-accent-text);
}
.pv-capsule-btn[data-viewer-mobile-fav].active {
  color: #ff5d73;
  background: rgba(255, 93, 115, 0.18);
  border-color: rgba(255, 93, 115, 0.48);
}
.pv-capsule-btn-danger:active {
  background: rgba(255, 93, 115, 0.22);
  color: #ff8a9b;
}
.pv-more-backdrop {
  position: fixed;
  inset: 0;
  z-index: 25;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
.pv-media-error {
  position: absolute;
  bottom: 12px;
  max-width: calc(100% - 24px);
  padding: 8px 12px;
  border-radius: var(--radius-md);
  background: var(--pv-menu-bg);
  color: var(--pv-text);
}
.pv-icon-btn.pv-mobile-more-btn.is-anchored {
  display: none;
}
.pv-more-backdrop.is-anchored {
  align-items: flex-start;
  justify-content: flex-end;
  box-sizing: border-box;
  padding: var(--pv-more-top, 60px) var(--pv-more-right, 12px) 0 0;
  background: rgb(0 0 0 / 12%);
  transform-origin: calc(100% - var(--pv-more-right, 12px) - 22px) var(--pv-more-top, 60px);
}
.is-anchored .pv-more-sheet {
  box-sizing: border-box;
  width: min(264px, calc(100vw - 24px));
  min-width: 0;
  max-height: calc(100dvh - var(--pv-more-top, 60px) - 14px - env(safe-area-inset-bottom, 0px));
  padding: 6px;
  gap: 1px;
  border: 1px solid var(--ui-glass-border);
  border-radius: var(--radius-lg, 16px);
  box-shadow: var(--ui-glass-surface-shadow, 0 10px 32px rgb(0 0 0 / 25%));
  overflow-y: auto;
  overscroll-behavior: contain;
}
.is-anchored .pv-more-sheet > * { flex: none; }
.is-anchored .pv-more-grabber { display: none; }
.is-anchored .pv-more-meta { padding: 7px 10px 10px; }
.is-anchored .pv-more-item { padding: 10px; border-radius: 10px; }
.is-anchored .pv-more-item:active, [data-tg-message]:active { transform: scale(.97); }
.pv-more-sheet {
  width: 100%;
  max-width: 480px;
  padding: 10px 14px calc(16px + env(safe-area-inset-bottom, 0px));
  border-radius: 24px 24px 0 0;
  border-top: 1px solid rgba(255, 255, 255, 0.16);
  background: var(--pv-menu-bg);
  backdrop-filter: blur(24px) saturate(1.4);
  -webkit-backdrop-filter: blur(24px) saturate(1.4);
  box-shadow: 0 -16px 48px rgba(0, 0, 0, 0.52);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.pv-more-grabber {
  width: 38px;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.28);
  margin: 0 auto 8px;
}
.pv-more-meta {
  padding: 4px 10px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  margin-bottom: 4px;
}
.pv-more-name {
  font-size: 15px;
  font-weight: 650;
  color: var(--pv-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pv-more-sub {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--pv-text-muted);
}
.pv-more-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 46px;
  padding: 0 12px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--pv-text);
  font: inherit;
  font-size: 15px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.pv-more-item:active {
  background: rgba(255, 255, 255, 0.1);
}
.pv-stage.is-picture {
  touch-action: none;
}
.pv-nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  z-index: 2;
}
.pv-prev {
  left: 16px;
}
.pv-next {
  right: 16px;
}
.pv-media {
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
  display: block;
  border-radius: 10px;
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.6);
}
.pv-media.is-zoomed {
  cursor: grab;
  will-change: transform;
  transition: transform 0.08s ease-out;
}
.pv-media.is-zoomed.is-gesturing {
  cursor: grabbing;
  transition: none;
}
.pv-full-preload {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
.pv-dim {
  opacity: 0.4;
  max-height: min(70vh, 100%);
}
.pv-ph {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  max-width: calc(100vw - 160px);
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  text-align: center;
  color: var(--pv-text-muted);
}
.pv-ph-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 10px;
}
.pv-ph-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(20, 22, 28, 0.76);
  color: var(--pv-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.pv-ph-btn:hover {
  background: var(--pv-glass-hover);
  border-color: var(--pv-accent-border);
}
.pv-ph-btn-primary {
  border-color: var(--pv-accent-border);
  background: var(--pv-accent-tint);
  color: var(--pv-accent-text);
}
.pv-ph-btn-primary:hover {
  background: color-mix(in srgb, var(--ui-brand) 30%, transparent);
  border-color: color-mix(in srgb, var(--ui-brand) 75%, #ffffff);
  color: var(--pv-text);
}
.pv-ph-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
.pv-filmstrip {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 12px 0 14px;
  padding-bottom: max(14px, env(safe-area-inset-bottom, 0px));
  box-sizing: border-box;
  height: calc(76px + env(safe-area-inset-bottom, 0px));
  position: relative;
  z-index: 3;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  flex: 0 0 auto;
  background: linear-gradient(transparent, rgba(8, 10, 14, 0.64));
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 calc(100% - 22px), transparent 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 calc(100% - 22px), transparent 100%);
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
  transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.pv-filmstrip.is-chrome-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translate3d(0, 16px, 0);
}
:root[data-theme='light'] .pv-filmstrip {
  background: linear-gradient(transparent, rgba(14, 16, 22, 0.62));
}
.pv-filmstrip-track {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: 0 0 auto;
  width: max-content;
  min-width: 100%;
  margin: 0 auto;
  box-sizing: border-box;
}
.pv-filmstrip.is-dragging {
  cursor: grabbing;
}
.pv-filmstrip.is-dragging .pv-thumb {
  cursor: grabbing;
}
.pv-filmstrip::-webkit-scrollbar {
  display: none;
}
.pv-thumb {
  width: 46px;
  height: 46px;
  padding: 0;
  border-radius: 7px;
  overflow: hidden;
  flex: 0 0 46px;
  position: relative;
  z-index: 1;
  cursor: pointer;
  border: 2px solid transparent;
  background: rgba(255, 255, 255, 0.08);
  opacity: 0.65;
  transition:
    opacity 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms ease,
    box-shadow 220ms ease;
}
.pv-thumb:hover:not(.active) {
  opacity: 0.92;
  transform: translateY(-2px);
  border-color: rgba(255, 255, 255, 0.28);
}
.pv-thumb.active {
  width: 46px;
  opacity: 1;
  transform: scale(1.08);
  border-color: var(--ui-brand, #44cf6e);
  box-shadow:
    0 0 0 2px color-mix(in srgb, var(--ui-brand, #44cf6e) 32%, transparent),
    0 8px 20px rgba(0, 0, 0, 0.52);
  z-index: 2;
}
.pv-thumb:focus-visible {
  opacity: 1;
  outline: 2px solid var(--ui-brand, #44cf6e);
  outline-offset: 2px;
}
.pv-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.pv-thumb-ph {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  background: rgba(255, 255, 255, 0.1);
  color: rgba(244, 246, 250, 0.65);
}
.pv-side {
  width: 310px;
  max-width: 90vw;
  flex: none;
  height: 100%;
}

@media (max-width: 768px), (pointer: coarse) {
  .pv-top {
    flex-wrap: nowrap;
    justify-content: space-between;
    padding: max(10px, env(safe-area-inset-top, 0px)) 12px 8px;
    gap: 8px;
  }
  .pv-back {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border-radius: 999px;
    justify-content: center;
  }
  .pv-back span {
    display: none;
  }
  .pv-title-center,
  .pv-actions {
    display: none;
  }
  .pv-mobile-counter {
    display: inline-flex;
  }
  .pv-icon-btn.pv-mobile-more-btn.is-anchored,
  .pv-mobile-more-btn {
    display: inline-flex;
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 999px;
  }
  .pv-mobile-capsule-wrap {
    display: flex;
  }
  .pv-stage {
    padding: 6px 10px 8px;
  }
  .pv-ph {
    max-width: 100vw;
  }
  .pv-nav {
    display: none;
  }
  .pv-filmstrip {
    padding-bottom: max(10px, env(safe-area-inset-bottom, 0px));
  }
  .pv-side {
    position: fixed;
    inset: 0;
    width: 100%;
    max-width: 100%;
    z-index: 15;
    box-sizing: border-box;
    pointer-events: auto;
  }
  .pv-album-item {
    min-height: 44px;
    padding: 10px 12px;
    font-size: 14px;
  }
  .pv-album-new-input {
    min-height: 44px;
    height: 44px;
    font-size: 16px;
  }
  .pv-album-new-submit {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pv-top,
  .pv-mobile-capsule-wrap,
  .pv-filmstrip,
  .pv-media.is-zoomed,
  .pv-thumb,
  .pv-pop-enter-active,
  .pv-pop-leave-active {
    transition: none;
  }
}
</style>
