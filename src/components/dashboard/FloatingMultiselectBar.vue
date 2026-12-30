<template>
  <AccessEntry v-if="compactAttr && (accessItem || compactAttr === 'gallery')" :item="accessItem"
    :gallery="compactAttr === 'gallery'" :count="count" />
  <Teleport to="body" :disabled="teleportDisabled || contained">
    <!-- Hidden SVG metaball goo filter for liquid enter/exit morph (per-instance unique id) -->
    <svg class="fmb-goo-svg" aria-hidden="true" focusable="false">
      <defs>
        <filter :id="gooFilterId" x="-20%" y="-80%" width="140%" height="260%" color-interpolation-filters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
            result="goo"
          />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>
    </svg>

    <Transition
      name="fmb-dock"
      @before-enter="onDockBeforeEnter"
      @enter="onDockEnter"
      @after-enter="onDockAfterEnter"
      @leave="onDockLeave"
      @after-leave="onDockAfterLeave"
    >
      <div
        v-if="visible"
        ref="barEl"
        class="fmb-bar"
        :class="{
          'is-contained': contained,
          'is-fixed': !contained,
          'is-docked': true,
          'is-compact': compact,
          'is-icon-only': isIconOnly,
          'is-android-offset': androidTabbarOffset,
          'is-pulsing': pulsing,
          'is-swiping': isSwiping,
          'is-liquid-active': liquidPhase !== 'idle',
          'is-liquid-entering': liquidPhase === 'entering',
          'is-liquid-leaving': liquidPhase === 'leaving',
        }"
        role="toolbar"
        tabindex="-1"
        :aria-label="toolbarAriaLabel"
        :data-testid="surfaceTestId || undefined"
        :data-selection-bar="compact && compactAttr === 'dashboard' ? '' : undefined"
        :data-gallery-selection-bar="compact && compactAttr === 'gallery' ? '' : undefined"
        :data-liquid-phase="liquidPhase"
        data-floating-multiselect-bar
        @click.stop
        @click.capture="onBarClickCapture"
        @contextmenu.prevent
        @keydown="onToolbarKeydown"
        @pointerdown="onSwipePointerDown"
        @pointermove="onSwipePointerMove"
        @pointerup="onSwipePointerUp"
        @pointercancel="onSwipePointerCancel"
      >
        <!-- Viscous liquid metaball underlay active ONLY during enter/exit transitions -->
        <div
          v-if="liquidPhase !== 'idle'"
          ref="liquidStageEl"
          class="fmb-liquid-stage"
          :style="liquidStageStyle"
          aria-hidden="true"
        >
          <span ref="liquidCoreEl" class="fmb-liquid-blob fmb-liquid-core"></span>
          <span ref="liquidDropLeftEl" class="fmb-liquid-blob fmb-liquid-drop-left"></span>
          <span ref="liquidDropRightEl" class="fmb-liquid-blob fmb-liquid-drop-right"></span>
        </div>
        <span v-if="liquidPhase === 'entering'" class="fmb-liquid-sheen" aria-hidden="true"></span>

        <span v-if="compact" class="fmb-grab-handle" aria-hidden="true"></span>

        <div class="fmb-row">
          <span
            class="fmb-count"
            data-multiselect-count
            data-testid="multiselect-count"
            :data-selection-count="compact && compactAttr === 'dashboard' ? '' : undefined"
            role="status"
            aria-live="polite"
            :aria-label="countLabel"
            :title="countLabel"
          >
            <span class="fmb-count-track">
              <Transition :name="countDirection === 'up' ? 'fmb-digit-up' : 'fmb-digit-down'">
                <span :key="count" class="fmb-count-num">{{ count }}</span>
              </Transition>
            </span>
          </span>

          <span v-if="detail && !compact" class="fmb-detail" data-selection-size>{{ detail }}</span>

          <span class="fmb-sep" aria-hidden="true"></span>

          <div
            ref="actionsEl"
            class="fmb-actions"
            @pointerleave="clearHoverPill"
            @scroll.passive="clearHoverPill"
          >
            <span
              class="fmb-hover-pill"
              :class="{
                'is-visible': hoverPill.visible,
                'is-moving': hoverPill.moving,
                'is-danger': hoverPill.tone === 'danger',
                'is-accent': hoverPill.tone === 'accent',
              }"
              :style="hoverPillStyle"
              aria-hidden="true"
            ></span>

            <button
              v-if="canSelectAll && !allOnScreenSelected"
              type="button"
              class="fmb-btn"
              :disabled="busy"
              :aria-label="selectAllLabel"
              :title="isIconOnly ? selectAllLabel : undefined"
              v-hint="isIconOnly ? selectAllLabel : ''"
              data-multiselect-action="select-all"
              data-testid="multiselect-select-all"
              :data-selection-select-all="compact && compactAttr === 'dashboard' ? '' : undefined"
              @pointerenter="onSiblingActionPointerEnter($event, 'default')"
              @click="onAction('select-all')"
            >
              <CheckCheck :size="iconSize" class="fmb-btn-icon" aria-hidden="true" />
              <span v-if="!isIconOnly" class="fmb-label">{{ selectAllLabel }}</span>
            </button>

            <button
              v-if="canMove"
              type="button"
              class="fmb-btn"
              :disabled="busy"
              :aria-label="moveLabel"
              :title="isIconOnly ? moveLabel : undefined"
              v-hint="isIconOnly ? moveLabel : ''"
              data-multiselect-action="move"
              data-testid="multiselect-move"
              :data-selection-move="compact && compactAttr === 'dashboard' ? '' : undefined"
              @pointerenter="onSiblingActionPointerEnter($event, 'default')"
              @click="onAction('move')"
            >
              <FolderInput :size="iconSize" class="fmb-btn-icon" aria-hidden="true" />
              <span v-if="!isIconOnly" class="fmb-label">{{ moveLabel }}</span>
            </button>

            <button
              v-if="canAlbum"
              ref="albumBtnEl"
              type="button"
              class="fmb-btn"
              :class="{ 'is-open': albumMenuOpen }"
              :disabled="busy"
              aria-haspopup="menu"
              :aria-expanded="albumMenuOpen"
              :aria-label="albumLabel"
              :title="isIconOnly ? albumLabel : undefined"
              v-hint="isIconOnly ? albumLabel : ''"
              data-multiselect-action="album"
              data-testid="multiselect-album"
              :data-selection-album="compact && compactAttr === 'dashboard' ? '' : undefined"
              :data-gallery-sel-album="compact && compactAttr === 'gallery' ? '' : undefined"
              @pointerenter="onAlbumBtnPointerEnter"
              @pointerleave="onAlbumBtnPointerLeave"
              @click="onAlbumBtnClick"
            >
              <SpaceIcon :size="iconSize" class="fmb-btn-icon" />
              <span v-if="!isIconOnly" class="fmb-label">{{ albumLabel }}</span>
              <ChevronUp
                v-if="!isIconOnly"
                :size="13"
                class="fmb-chev"
                :class="{ 'is-flipped': !albumFlyoutAbove || albumMenuOpen }"
                aria-hidden="true"
              />
            </button>

            <button
              v-if="canRemoveFromAlbum"
              type="button"
              class="fmb-btn fmb-btn-danger"
              :disabled="busy"
              :aria-label="removeFromAlbumLabel"
              :title="isIconOnly ? removeFromAlbumLabel : undefined"
              v-hint="isIconOnly ? removeFromAlbumLabel : ''"
              data-multiselect-action="remove-from-album"
              data-testid="multiselect-remove-from-album"
              @pointerenter="onSiblingActionPointerEnter($event, 'danger')"
              @click="onAction('remove-from-album')"
            >
              <FolderMinus :size="iconSize" class="fmb-btn-icon" aria-hidden="true" />
              <span v-if="!isIconOnly" class="fmb-label">{{ removeFromAlbumLabel }}</span>
            </button>

            <button
              v-if="canShare"
              type="button"
              class="fmb-btn"
              :disabled="busy"
              :aria-label="shareLabel"
              :title="isIconOnly ? shareLabel : undefined"
              v-hint="isIconOnly ? shareLabel : ''"
              data-multiselect-action="share"
              data-testid="multiselect-share"
              :data-selection-share="compact && compactAttr === 'dashboard' ? '' : undefined"
              :data-gallery-sel-share="compact && compactAttr === 'gallery' ? '' : undefined"
              @pointerenter="onSiblingActionPointerEnter($event, 'default')"
              @click="onAction('share')"
            >
              <Share2 :size="iconSize" class="fmb-btn-icon" aria-hidden="true" />
              <span v-if="!isIconOnly" class="fmb-label">{{ shareLabel }}</span>
            </button>

            <button
              v-if="canFavorite"
              type="button"
              class="fmb-btn"
              :class="{ 'is-favorite': isFavorite, 'is-active': isFavorite, 'is-heart-pop': heartPopping }"
              :disabled="busy"
              :aria-pressed="isFavorite"
              :aria-label="favoriteLabel"
              :title="isIconOnly ? favoriteLabel : undefined"
              v-hint="isIconOnly ? favoriteLabel : ''"
              data-multiselect-action="favorite"
              data-testid="multiselect-favorite"
              @pointerenter="onSiblingActionPointerEnter($event, isFavorite ? 'accent' : 'default')"
              @click="onAction('toggle-favorite')"
            >
              <Heart
                :size="iconSize"
                class="fmb-btn-icon fmb-heart-icon"
                :fill="isFavorite ? 'currentColor' : 'none'"
                aria-hidden="true"
              />
              <span v-if="!isIconOnly" class="fmb-label">{{ favoriteLabel }}</span>
            </button>

            <button
              v-if="canDownload"
              type="button"
              class="fmb-btn"
              :disabled="busy || downloadBusy"
              :aria-label="downloadLabel"
              :title="isIconOnly ? downloadLabel : undefined"
              v-hint="isIconOnly ? downloadLabel : ''"
              data-multiselect-action="download"
              data-testid="multiselect-download"
              :data-selection-download="compact && compactAttr === 'dashboard' ? '' : undefined"
              :data-gallery-sel-download="compact && compactAttr === 'gallery' ? '' : undefined"
              @pointerenter="onSiblingActionPointerEnter($event, 'default')"
              @click="onAction('download')"
            >
              <Download :size="iconSize" class="fmb-btn-icon" aria-hidden="true" />
              <span v-if="!isIconOnly" class="fmb-label">{{ downloadLabel }}</span>
            </button>

            <button
              v-if="canDelete"
              type="button"
              class="fmb-btn fmb-btn-danger"
              :disabled="busy"
              :aria-label="resolvedDeleteLabel"
              :title="isIconOnly ? resolvedDeleteLabel : undefined"
              v-hint="isIconOnly ? resolvedDeleteLabel : ''"
              data-multiselect-action="delete"
              data-testid="multiselect-delete"
              :data-selection-delete="compact && compactAttr === 'dashboard' ? '' : undefined"
              :data-gallery-sel-delete="compact && compactAttr === 'gallery' ? '' : undefined"
              @pointerenter="onSiblingActionPointerEnter($event, 'danger')"
              @click="onAction('delete')"
            >
              <Trash2 :size="iconSize" class="fmb-btn-icon" aria-hidden="true" />
              <span v-if="!isIconOnly" class="fmb-label">{{ resolvedDeleteLabel }}</span>
            </button>
          </div>

          <span class="fmb-sep" aria-hidden="true"></span>

          <button
            type="button"
            class="fmb-clear"
            :aria-label="clearLabel"
            :title="clearLabel"
            v-hint="clearLabel"
            :disabled="busy"
            data-multiselect-clear
            data-testid="multiselect-clear"
            :data-selection-clear="compact && compactAttr === 'dashboard' ? '' : undefined"
            :data-gallery-sel-clear="compact && compactAttr === 'gallery' ? '' : undefined"
            @pointerenter="onClearPointerEnter"
            @click="onClear"
          >
            <X :size="compact ? 18 : 16" aria-hidden="true" />
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>

  <Teleport to="body" :disabled="teleportDisabled">
    <Transition name="fmb-popover">
      <div
        v-if="visible && canAlbum && albumMenuOpen"
        ref="albumMenuEl"
        class="fmb-album-menu"
        :class="{ 'is-below': !albumFlyoutAbove }"
        role="menu"
        :aria-label="albumLabel"
        :style="albumMenuStyle"
        data-multiselect-album-menu
        @click.stop
        @contextmenu.prevent
        @pointerenter="onAlbumMenuPointerEnter"
        @pointerleave="onAlbumMenuPointerLeave"
      >
        <p v-if="albumsFailed" class="fmb-album-note">{{ t('photosAlbumsLoadFailed') }}</p>
        <p v-else-if="albumsLoading && !albums.length" class="fmb-album-note">{{ t('photosLoading') }}</p>
        <div v-else-if="albums.length" class="fmb-album-scroll">
          <button
            v-for="album in albums"
            :key="album.id"
            type="button"
            class="fmb-album-item"
            role="menuitem"
            :data-multiselect-album="album.id"
            @click="onPickAlbum(album.id)"
          >
            <SpaceIcon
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

let nextGooFilterSeq = 0;
</script>

<script setup lang="ts">
import AccessEntry from '../AccessEntry.vue';
import type { AccessItem } from '../../sharing/accessContext';
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import {
  Check,
  CheckCheck,
  ChevronUp,
  Download,
  FolderInput,
  FolderMinus,
  Heart,
  Plus,
  Share2,
  Trash2,
  X,
} from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { useI18n } from '../../composables/useI18n';
import { registerBackHandler } from '../../composables/useBackHandler';
import { emitQSpaceHaptic } from '../../composables/usePinchGridZoom';
import { vHint } from '../../directives/hint';

const props = withDefaults(defineProps<{
  accessItem?: AccessItem;
  open?: boolean;
  count: number;
  /** A short fact beside the count (the ticked files' total size); left out of the compact bar. */
  detail?: string;
  minCount?: number;
  compact?: boolean;
  contained?: boolean;
  androidTabbarOffset?: boolean;
  pulseToken?: number;
  busy?: boolean;
  downloadBusy?: boolean;
  canSelectAll?: boolean;
  allOnScreenSelected?: boolean;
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
  albumsLoading?: boolean;
  albumsFailed?: boolean;
  surfaceTestId?: string;
  compactAttr?: 'dashboard' | 'gallery' | null;
  teleportDisabled?: boolean;
}>(), {
  open: true,
  minCount: undefined,
  compact: false,
  contained: true,
  androidTabbarOffset: false,
  pulseToken: 0,
  busy: false,
  downloadBusy: false,
  canSelectAll: false,
  allOnScreenSelected: false,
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
  albumsLoading: false,
  albumsFailed: false,
  surfaceTestId: '',
  compactAttr: null,
  teleportDisabled: false,
});

const emit = defineEmits<{
  'select-all': [];
  move: [];
  'add-to-album': [albumId: string | undefined];
  'remove-from-album': [];
  'open-album-menu': [];
  share: [];
  'toggle-favorite': [];
  download: [];
  delete: [];
  clear: [];
  close: [];
}>();

const { t, locale } = useI18n();

const gooFilterId = `fmb-liquid-goo-${++nextGooFilterSeq}`;

const resolvedMinCount = computed(() => props.minCount ?? (props.compact ? 1 : 2));
const visible = computed(() => Boolean(props.open && props.count >= resolvedMinCount.value));

const barEl = ref<HTMLElement | null>(null);
const actionsEl = ref<HTMLElement | null>(null);
const albumBtnEl = ref<HTMLButtonElement | null>(null);
const albumMenuEl = ref<HTMLElement | null>(null);
const liquidStageEl = ref<HTMLElement | null>(null);
const liquidCoreEl = ref<HTMLElement | null>(null);
const liquidDropLeftEl = ref<HTMLElement | null>(null);
const liquidDropRightEl = ref<HTMLElement | null>(null);

const albumMenuOpen = ref(false);
const albumMenuPos = ref({ left: 12, top: 12, above: true, alignRight: false });
const liquidPhase = ref<'idle' | 'entering' | 'leaving'>('idle');

const countDirection = ref<'up' | 'down'>('up');
const pulsing = ref(false);
const heartPopping = ref(false);
const isSwiping = ref(false);
const narrowIconOnly = ref(false);

const isIconOnly = computed(() => props.compact || narrowIconOnly.value);
const iconSize = computed(() => (props.compact ? 18 : 15));

const liquidStageStyle = computed<Record<string, string>>(() => ({
  filter: `url(#${gooFilterId})`,
}));

const countLabel = computed(() =>
  locale.value === 'ru' ? `${props.count} выбрано` : `${props.count} selected`,
);
const toolbarAriaLabel = computed(() =>
  locale.value === 'ru' ? `Действия для выбранных (${props.count})` : `Actions for selected (${props.count})`,
);
const selectAllLabel = computed(() => t('selectAll'));
const moveLabel = computed(() => (locale.value === 'ru' ? 'Переместить' : 'Move'));
const albumLabel = computed(() => (locale.value === 'ru' ? 'В Space' : 'To Space'));
const removeFromAlbumLabel = computed(() => (locale.value === 'ru' ? 'Из Space' : 'From Space'));
const shareLabel = computed(() => t('share'));
const favoriteLabel = computed(() => (locale.value === 'ru' ? 'Избранное' : 'Favorite'));
const downloadLabel = computed(() => t('download'));
const resolvedDeleteLabel = computed(() => props.deleteLabel || t('delete'));
const clearLabel = computed(() => (locale.value === 'ru' ? 'Снять выделение' : 'Clear selection'));

const albumFlyoutAbove = computed(() => albumMenuPos.value.above);

const activeActionCount = computed(() => {
  let n = 0;
  if (props.canSelectAll && !props.allOnScreenSelected) n += 1;
  if (props.canMove) n += 1;
  if (props.canAlbum) n += 1;
  if (props.canRemoveFromAlbum) n += 1;
  if (props.canShare) n += 1;
  if (props.canFavorite) n += 1;
  if (props.canDownload) n += 1;
  if (props.canDelete) n += 1;
  return n;
});

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ----- Liquid-Type Viscous Metaball Enter / Exit Choreography -----
let liquidCleanupTimer: ReturnType<typeof setTimeout> | null = null;
const liquidAnimations: Animation[] = [];

function cancelLiquidAnimations(): void {
  if (liquidCleanupTimer !== null) {
    clearTimeout(liquidCleanupTimer);
    liquidCleanupTimer = null;
  }
  while (liquidAnimations.length > 0) {
    liquidAnimations.pop()?.cancel();
  }
}

function trackLiquidAnim(anim: Animation | undefined): void {
  if (!anim) return;
  liquidAnimations.push(anim);
}

function runLiquidBlobPour(mode: 'enter' | 'leave'): void {
  if (prefersReducedMotion()) return;
  const stage = liquidStageEl.value;
  const core = liquidCoreEl.value;
  const left = liquidDropLeftEl.value;
  const right = liquidDropRightEl.value;
  if (!stage || !core || !left || !right || typeof core.animate !== 'function') return;

  if (mode === 'enter') {
    trackLiquidAnim(
      stage.animate(
        [
          { opacity: 0.96, offset: 0 },
          { opacity: 0.92, offset: 0.52 },
          { opacity: 0, offset: 1 },
        ],
        { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
      ),
    );
    trackLiquidAnim(
      core.animate(
        [
          { transform: 'translate3d(0, 14px, 0) scaleX(0.22) scaleY(1.38)' },
          { transform: 'translate3d(0, -1px, 0) scaleX(1.03) scaleY(0.94)', offset: 0.58 },
          { transform: 'translate3d(0, 0, 0) scaleX(1) scaleY(1)' },
        ],
        { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
      ),
    );
    trackLiquidAnim(
      left.animate(
        [
          { transform: 'translate3d(28%, 18px, 0) scale(0.55, 1.35)', opacity: 0.95 },
          { transform: 'translate3d(-34%, -2px, 0) scale(1.06, 0.9)', opacity: 0.95, offset: 0.56 },
          { transform: 'translate3d(-38%, 0, 0) scale(0.96, 1)', opacity: 0 },
        ],
        { duration: 330, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
      ),
    );
    trackLiquidAnim(
      right.animate(
        [
          { transform: 'translate3d(-28%, 18px, 0) scale(0.55, 1.35)', opacity: 0.95 },
          { transform: 'translate3d(34%, -2px, 0) scale(1.06, 0.9)', opacity: 0.95, offset: 0.62 },
          { transform: 'translate3d(38%, 0, 0) scale(0.96, 1)', opacity: 0 },
        ],
        { duration: 350, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
      ),
    );
  } else {
    trackLiquidAnim(
      stage.animate(
        [
          { opacity: 0.88, offset: 0 },
          { opacity: 0.92, offset: 0.55 },
          { opacity: 0, offset: 1 },
        ],
        { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' },
      ),
    );
    trackLiquidAnim(
      core.animate(
        [
          { transform: 'translate3d(0, 0, 0) scaleX(1) scaleY(1)' },
          { transform: 'translate3d(0, 14px, 0) scaleX(0.3) scaleY(1.32)' },
        ],
        { duration: 210, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' },
      ),
    );
    trackLiquidAnim(
      left.animate(
        [
          { transform: 'translate3d(-34%, 0, 0) scale(0.9, 1)', opacity: 0.9 },
          { transform: 'translate3d(18%, 18px, 0) scale(0.42, 1.35)', opacity: 0 },
        ],
        { duration: 205, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' },
      ),
    );
    trackLiquidAnim(
      right.animate(
        [
          { transform: 'translate3d(34%, 0, 0) scale(0.9, 1)', opacity: 0.9 },
          { transform: 'translate3d(-18%, 18px, 0) scale(0.42, 1.35)', opacity: 0 },
        ],
        { duration: 215, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' },
      ),
    );
  }
}

function onDockBeforeEnter(): void {
  cancelLiquidAnimations();
  if (prefersReducedMotion()) return;
  liquidPhase.value = 'entering';
}

function onDockEnter(): void {
  if (prefersReducedMotion()) return;
  void nextTick(() => {
    runLiquidBlobPour('enter');
    liquidCleanupTimer = setTimeout(() => {
      liquidCleanupTimer = null;
      if (liquidPhase.value === 'entering') {
        liquidPhase.value = 'idle';
      }
    }, 390);
  });
}

function onDockAfterEnter(): void {
  cancelLiquidAnimations();
  liquidPhase.value = 'idle';
}

function onDockLeave(): void {
  cancelLiquidAnimations();
  if (prefersReducedMotion()) return;
  liquidPhase.value = 'leaving';
  void nextTick(() => {
    runLiquidBlobPour('leave');
  });
}

function onDockAfterLeave(): void {
  cancelLiquidAnimations();
  liquidPhase.value = 'idle';
}

// ----- Adaptive icon-only collapse when workspace column gets tight -----
let parentResizeObserver: ResizeObserver | null = null;
let observedContainer: HTMLElement | null = null;

function updateNarrowMode(): void {
  if (props.compact) {
    narrowIconOnly.value = false;
    return;
  }
  const container = props.contained ? barEl.value?.parentElement : null;
  const containerW = container ? container.clientWidth : 0;
  const fallbackW = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  const availableW = containerW > 0 ? containerW : fallbackW;
  const neededW = 112 + activeActionCount.value * 102;
  narrowIconOnly.value = availableW < Math.max(460, neededW);
}

function attachContainerObserver(): void {
  detachContainerObserver();
  if (typeof ResizeObserver === 'undefined') return;
  const parent = props.contained ? barEl.value?.parentElement ?? null : null;
  if (!parent) return;
  observedContainer = parent;
  parentResizeObserver = new ResizeObserver(() => {
    updateNarrowMode();
    if (albumMenuOpen.value) positionAlbumMenu();
  });
  parentResizeObserver.observe(parent);
}

function detachContainerObserver(): void {
  if (parentResizeObserver && observedContainer) {
    parentResizeObserver.unobserve(observedContainer);
  }
  parentResizeObserver?.disconnect();
  parentResizeObserver = null;
  observedContainer = null;
}

// ----- Sliding Hover Pill (compositor-friendly, pointer: fine only) -----
const hoverPill = reactive({
  visible: false,
  moving: false,
  x: 0,
  w: 0,
  tone: 'default' as 'default' | 'danger' | 'accent',
});

const hoverPillStyle = computed<Record<string, string>>(() => ({
  transform: `translate3d(${Math.round(hoverPill.x)}px, 0, 0)`,
  width: `${Math.round(hoverPill.w)}px`,
}));

function moveHoverPillToBtn(event: PointerEvent, tone: 'default' | 'danger' | 'accent'): void {
  if (event.pointerType !== 'mouse' || prefersReducedMotion()) return;
  const btn = event.currentTarget as HTMLElement | null;
  const strip = actionsEl.value;
  if (!btn || !strip || (btn as HTMLButtonElement).disabled) return;
  const x = btn.offsetLeft - strip.scrollLeft;
  const w = btn.offsetWidth;
  if (w <= 0) return;
  hoverPill.moving = hoverPill.visible;
  hoverPill.x = x;
  hoverPill.w = w;
  hoverPill.tone = tone;
  hoverPill.visible = true;
}

function clearHoverPill(): void {
  hoverPill.visible = false;
  hoverPill.moving = false;
}

// ----- Instant Hover-Open + Origin-Aware Album Popover -----
const ALBUM_HOVER_CLOSE_MS = 180;
let albumHoverCloseTimer: ReturnType<typeof setTimeout> | null = null;
let albumOpenedByHover = false;
let albumPinnedByClick = false;

function cancelAlbumHoverClose(): void {
  if (albumHoverCloseTimer !== null) {
    clearTimeout(albumHoverCloseTimer);
    albumHoverCloseTimer = null;
  }
}

function closeAlbumMenuNow(): void {
  cancelAlbumHoverClose();
  albumMenuOpen.value = false;
  albumOpenedByHover = false;
  albumPinnedByClick = false;
}

let unregisterAlbumBack: (() => void) | null = null;
watch(albumMenuOpen, (open) => {
  unregisterAlbumBack?.();
  unregisterAlbumBack = null;
  if (open) {
    unregisterAlbumBack = registerBackHandler(() => {
      if (!albumMenuOpen.value) return false;
      closeAlbumMenuNow();
      return true;
    });
  }
});
onBeforeUnmount(() => {
  unregisterAlbumBack?.();
  unregisterAlbumBack = null;
});

function scheduleAlbumHoverClose(): void {
  if (albumPinnedByClick) return;
  cancelAlbumHoverClose();
  albumHoverCloseTimer = setTimeout(() => {
    albumHoverCloseTimer = null;
    if (!albumPinnedByClick) {
      albumMenuOpen.value = false;
      albumOpenedByHover = false;
    }
  }, ALBUM_HOVER_CLOSE_MS);
}

const albumMenuStyle = computed<Record<string, string>>(() => ({
  left: `${Math.round(albumMenuPos.value.left)}px`,
  top: `${Math.round(albumMenuPos.value.top)}px`,
  transformOrigin: `${albumMenuPos.value.above ? 'bottom' : 'top'} ${albumMenuPos.value.alignRight ? 'right' : 'left'}`,
}));

function positionAlbumMenu(): void {
  const triggerRect = albumBtnEl.value?.getBoundingClientRect();
  const barRect = barEl.value?.getBoundingClientRect();
  const menuEl = albumMenuEl.value;
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800;
  // Use offsetWidth/offsetHeight so in-flight scale transforms never skew placement
  const menuW = menuEl && menuEl.offsetWidth > 0 ? menuEl.offsetWidth : 224;
  const estH = Math.min(300, Math.max(1, props.albums.length + 1) * 36 + 22);
  const menuH = menuEl && menuEl.offsetHeight > 0 ? menuEl.offsetHeight : estH;

  const anchorLeft = triggerRect ? triggerRect.left : 12;
  const anchorRight = triggerRect ? triggerRect.right : 236;
  const anchorTop = barRect ? barRect.top : (triggerRect ? triggerRect.top : vh - 76);
  const anchorBottom = barRect ? barRect.bottom : (triggerRect ? triggerRect.bottom : vh - 28);
  const gap = 10;

  const fitsAbove = anchorTop - menuH - gap >= 12;
  const above = fitsAbove || anchorBottom + menuH + gap > vh;

  const overflowRight = anchorLeft + menuW > vw - 12;
  const rawLeft = overflowRight ? anchorRight - menuW : anchorLeft;
  const left = Math.max(12, Math.min(rawLeft, Math.max(12, vw - menuW - 12)));
  const top = above
    ? Math.max(12, anchorTop - menuH - gap)
    : Math.max(12, Math.min(anchorBottom + gap, Math.max(12, vh - menuH - 12)));

  albumMenuPos.value = { left, top, above, alignRight: overflowRight };
}

function openAlbumMenu(viaHover: boolean): void {
  cancelAlbumHoverClose();
  if (!albumMenuOpen.value) {
    albumMenuOpen.value = true;
    albumOpenedByHover = viaHover;
    albumPinnedByClick = !viaHover;
    emit('open-album-menu');
    positionAlbumMenu();
    void nextTick(positionAlbumMenu);
  } else if (!viaHover) {
    albumPinnedByClick = true;
  }
}

function onAlbumBtnPointerEnter(event: PointerEvent): void {
  moveHoverPillToBtn(event, 'default');
  if (event.pointerType !== 'mouse' || props.busy || props.compact) return;
  openAlbumMenu(true);
}

function onAlbumBtnPointerLeave(event: PointerEvent): void {
  if (event.pointerType !== 'mouse') return;
  scheduleAlbumHoverClose();
}

function onAlbumBtnClick(): void {
  if (props.busy) return;
  if (albumMenuOpen.value && albumOpenedByHover && !albumPinnedByClick) {
    // User hovered to open and clicked right away: pin it open instead of closing in their face
    albumPinnedByClick = true;
    cancelAlbumHoverClose();
    return;
  }
  if (albumMenuOpen.value) {
    closeAlbumMenuNow();
    return;
  }
  openAlbumMenu(false);
}

function onAlbumMenuPointerEnter(event: PointerEvent): void {
  if (event.pointerType !== 'mouse') return;
  cancelAlbumHoverClose();
}

function onAlbumMenuPointerLeave(event: PointerEvent): void {
  if (event.pointerType !== 'mouse') return;
  scheduleAlbumHoverClose();
}

function onSiblingActionPointerEnter(event: PointerEvent, tone: 'default' | 'danger' | 'accent'): void {
  moveHoverPillToBtn(event, tone);
  if (event.pointerType === 'mouse' && albumMenuOpen.value && !albumPinnedByClick) {
    // Immediate crisp handoff when moving cursor to a neighboring dock action
    closeAlbumMenuNow();
  }
}

function onClearPointerEnter(event: PointerEvent): void {
  if (event.pointerType === 'mouse' && albumMenuOpen.value && !albumPinnedByClick) {
    closeAlbumMenuNow();
  }
}

function onPickAlbum(albumId: string | undefined): void {
  closeAlbumMenuNow();
  emit('add-to-album', albumId);
}

function onAction(
  action: 'select-all' | 'move' | 'remove-from-album' | 'share' | 'toggle-favorite' | 'download' | 'delete',
): void {
  closeAlbumMenuNow();
  if (action === 'select-all') emit('select-all');
  else if (action === 'move') emit('move');
  else if (action === 'remove-from-album') emit('remove-from-album');
  else if (action === 'share') emit('share');
  else if (action === 'toggle-favorite') emit('toggle-favorite');
  else if (action === 'download') emit('download');
  else if (action === 'delete') emit('delete');
}

function onClear(): void {
  closeAlbumMenuNow();
  emit('clear');
  emit('close');
}

// ----- Tactile Spring Pulse on Right-Click (ПКМ) -----
let pulseTimer: ReturnType<typeof setTimeout> | null = null;
let pulseAnim: Animation | null = null;

function pulse(): void {
  if (!visible.value) return;
  pulsing.value = false;
  if (pulseTimer !== null) {
    clearTimeout(pulseTimer);
    pulseTimer = null;
  }
  pulseAnim?.cancel();
  pulseAnim = null;

  void nextTick(() => {
    const el = barEl.value;
    if (!el) return;
    pulsing.value = true;
    el.focus({ preventScroll: true });

    if (!prefersReducedMotion() && typeof el.animate === 'function' && !isSwiping.value) {
      pulseAnim = el.animate(
        [
          { transform: 'translate3d(-50%, 0, 0) scale(1)' },
          { transform: 'translate3d(-50%, -4px, 0) scale(1.024)', offset: 0.36 },
          { transform: 'translate3d(-50%, 1px, 0) scale(0.996)', offset: 0.72 },
          { transform: 'translate3d(-50%, 0, 0) scale(1)' },
        ],
        {
          duration: 320,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        },
      );
      pulseAnim.onfinish = () => {
        pulseAnim = null;
      };
      pulseAnim.oncancel = () => {
        pulseAnim = null;
      };
    }

    pulseTimer = setTimeout(() => {
      pulseTimer = null;
      pulsing.value = false;
    }, 360);
  });
}

defineExpose({ pulse });

// ----- 1:1 Touch Swipe-to-Dismiss with Rubber-Banding & Velocity Projection -----
interface SwipeSample {
  y: number;
  t: number;
}

const SWIPE_LOCK_PX = 8;
const SWIPE_DISMISS_PX = 40;
const SWIPE_DISMISS_VEL_PX_S = 380;
const SWIPE_PROJECTED_PX = 64;
const DECELERATION_RATE = 0.992;

let swipePointerId: number | null = null;
let swipeStartX = 0;
let swipeStartY = 0;
let swipeBaseOffset = 0;
let swipeOffsetY = 0;
let swipeLocked: 'none' | 'vertical' | 'horizontal' = 'none';
let swipeSamples: SwipeSample[] = [];
let swallowNextClick = false;
let snapBackRaf: number | null = null;
let dismissAnim: Animation | null = null;

function rubberband(overshoot: number, dimension = 48, constant = 0.45): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

function projectMomentum(velocityPxPerSec: number): number {
  return (velocityPxPerSec / 1000) * DECELERATION_RATE / (1 - DECELERATION_RATE);
}

function cancelSnapBack(): void {
  if (snapBackRaf !== null) {
    cancelAnimationFrame(snapBackRaf);
    snapBackRaf = null;
  }
  dismissAnim?.cancel();
  dismissAnim = null;
}

function applySwipeTransform(y: number): void {
  const el = barEl.value;
  if (!el) return;
  swipeOffsetY = y;
  el.style.transform = `translate3d(-50%, ${y.toFixed(2)}px, 0)`;
  const fade = y > 0 ? Math.max(0.15, 1 - y / 96) : 1;
  el.style.opacity = fade.toFixed(3);
}

function clearSwipeInlineStyle(): void {
  const el = barEl.value;
  swipeOffsetY = 0;
  if (!el) return;
  el.style.transform = '';
  el.style.opacity = '';
}

function computeReleaseVelocity(): number {
  if (swipeSamples.length < 2) return 0;
  const last = swipeSamples[swipeSamples.length - 1]!;
  const first = swipeSamples[0]!;
  const dt = last.t - first.t;
  if (dt <= 0) return 0;
  return ((last.y - first.y) / dt) * 1000;
}

function runSpringSnapBack(initialVelocity: number): void {
  cancelSnapBack();
  const el = barEl.value;
  if (!el) {
    clearSwipeInlineStyle();
    return;
  }
  if (prefersReducedMotion()) {
    clearSwipeInlineStyle();
    return;
  }
  let pos = swipeOffsetY;
  let vel = initialVelocity;
  const stiffness = 380;
  const damping = 28;
  let lastTime = performance.now();

  const step = (now: number) => {
    const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const acc = -stiffness * pos - damping * vel;
    vel += acc * dt;
    pos += vel * dt;

    if (Math.abs(pos) < 0.35 && Math.abs(vel) < 8) {
      snapBackRaf = null;
      clearSwipeInlineStyle();
      return;
    }
    applySwipeTransform(pos);
    snapBackRaf = requestAnimationFrame(step);
  };
  snapBackRaf = requestAnimationFrame(step);
}

function onSwipePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'mouse' || albumMenuOpen.value || props.busy) return;
  if (swipePointerId !== null) return;
  cancelSnapBack();
  swipePointerId = event.pointerId;
  swipeStartX = event.clientX;
  swipeStartY = event.clientY;
  swipeBaseOffset = swipeOffsetY;
  swipeLocked = 'none';
  swipeSamples = [{ y: event.clientY, t: performance.now() }];
  swallowNextClick = false;
}

function onSwipePointerMove(event: PointerEvent): void {
  if (swipePointerId !== event.pointerId) return;
  const dx = event.clientX - swipeStartX;
  const dy = event.clientY - swipeStartY;

  if (swipeLocked === 'none') {
    if (Math.hypot(dx, dy) < SWIPE_LOCK_PX) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      swipeLocked = 'horizontal';
      swipePointerId = null;
      return;
    }
    swipeLocked = 'vertical';
    isSwiping.value = true;
    swallowNextClick = true;
    try {
      barEl.value?.setPointerCapture?.(event.pointerId);
    } catch {
      // ignore synthetic pointer events in tests
    }
  }

  if (swipeLocked !== 'vertical') return;
  if (event.cancelable) event.preventDefault();

  const now = performance.now();
  swipeSamples.push({ y: event.clientY, t: now });
  const cutoff = now - 80;
  while (swipeSamples.length > 2 && swipeSamples[0]!.t < cutoff) {
    swipeSamples.shift();
  }

  const rawY = swipeBaseOffset + dy;
  const visualY = rawY >= 0 ? rawY : -rubberband(-rawY);
  applySwipeTransform(visualY);
}

function finishSwipe(cancelled: boolean): void {
  if (swipePointerId === null) return;
  const pointerId = swipePointerId;
  const wasVertical = swipeLocked === 'vertical';
  swipePointerId = null;
  swipeLocked = 'none';
  isSwiping.value = false;

  try {
    if (barEl.value?.hasPointerCapture?.(pointerId)) {
      barEl.value.releasePointerCapture(pointerId);
    }
  } catch {
    // ignore
  }

  if (!wasVertical) return;

  const velocity = cancelled ? 0 : computeReleaseVelocity();
  const projected = swipeOffsetY + projectMomentum(velocity);
  const shouldDismiss = !cancelled && (
    swipeOffsetY >= SWIPE_DISMISS_PX
    || (velocity >= SWIPE_DISMISS_VEL_PX_S && swipeOffsetY > 12)
    || projected >= SWIPE_PROJECTED_PX
  );

  if (shouldDismiss) {
    emitQSpaceHaptic('tick');
    const el = barEl.value;
    if (el && !prefersReducedMotion() && typeof el.animate === 'function') {
      const startY = swipeOffsetY;
      const startOpacity = Number.parseFloat(el.style.opacity || '1') || 1;
      dismissAnim = el.animate(
        [
          { transform: `translate3d(-50%, ${startY}px, 0)`, opacity: startOpacity },
          { transform: `translate3d(-50%, ${Math.max(startY + 28, 48)}px, 0)`, opacity: 0 },
        ],
        { duration: 135, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' },
      );
      dismissAnim.onfinish = () => {
        dismissAnim = null;
        clearSwipeInlineStyle();
        onClear();
      };
      dismissAnim.oncancel = () => {
        dismissAnim = null;
        clearSwipeInlineStyle();
      };
    } else {
      clearSwipeInlineStyle();
      onClear();
    }
  } else {
    runSpringSnapBack(velocity);
  }
}

function onSwipePointerUp(event: PointerEvent): void {
  if (swipePointerId !== event.pointerId) return;
  finishSwipe(false);
}

function onSwipePointerCancel(event: PointerEvent): void {
  if (swipePointerId !== event.pointerId) return;
  finishSwipe(true);
}

function onBarClickCapture(event: MouseEvent): void {
  if (!swallowNextClick) return;
  swallowNextClick = false;
  event.preventDefault();
  event.stopPropagation();
}

// ----- Keyboard Navigation inside role="toolbar" -----
function onToolbarKeydown(event: KeyboardEvent): void {
  if (
    event.key !== 'ArrowRight'
    && event.key !== 'ArrowLeft'
    && event.key !== 'Home'
    && event.key !== 'End'
  ) {
    return;
  }
  const el = barEl.value;
  if (!el) return;
  const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  if (!buttons.length) return;
  const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
  let nextIdx = 0;
  if (event.key === 'Home') nextIdx = 0;
  else if (event.key === 'End') nextIdx = buttons.length - 1;
  else if (event.key === 'ArrowRight') nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % buttons.length;
  else nextIdx = currentIdx <= 0 ? buttons.length - 1 : currentIdx - 1;

  event.preventDefault();
  buttons[nextIdx]?.focus();
}

// ----- Outside click & Escape for album popover -----
function isInsideBarOrFlyout(target: Node | null): boolean {
  if (!target) return false;
  return Boolean(barEl.value?.contains(target) || albumMenuEl.value?.contains(target));
}

function onOutsidePointerDown(event: Event): void {
  if (!albumMenuOpen.value) return;
  const target = event.target as Node | null;
  if (isInsideBarOrFlyout(target)) return;
  closeAlbumMenuNow();
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (albumMenuOpen.value) {
    event.preventDefault();
    event.stopPropagation();
    closeAlbumMenuNow();
    albumBtnEl.value?.focus({ preventScroll: true });
  }
}

function onWindowResize(): void {
  updateNarrowMode();
  if (albumMenuOpen.value) positionAlbumMenu();
}

let listenersAttached = false;
function attachListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;
  window.addEventListener('pointerdown', onOutsidePointerDown, true);
  window.addEventListener('keydown', onWindowKeydown, true);
  window.addEventListener('resize', onWindowResize, { passive: true });
}

function detachListeners(): void {
  if (!listenersAttached) return;
  listenersAttached = false;
  window.removeEventListener('pointerdown', onOutsidePointerDown, true);
  window.removeEventListener('keydown', onWindowKeydown, true);
  window.removeEventListener('resize', onWindowResize);
}

let heartTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => props.count,
  (next, prev) => {
    if (typeof prev === 'number' && next !== prev) {
      countDirection.value = next > prev ? 'up' : 'down';
    }
  },
);

watch(
  () => props.isFavorite,
  (next, prev) => {
    if (next && !prev && !prefersReducedMotion()) {
      heartPopping.value = true;
      if (heartTimer !== null) clearTimeout(heartTimer);
      heartTimer = setTimeout(() => {
        heartTimer = null;
        heartPopping.value = false;
      }, 260);
    }
  },
);

watch(
  () => props.pulseToken,
  (next, prev) => {
    if (next && next !== prev) {
      pulse();
    }
  },
);

watch(
  () => [props.albums.length, props.albumsLoading, props.albumsFailed] as const,
  () => {
    if (albumMenuOpen.value) {
      void nextTick(positionAlbumMenu);
    }
  },
);

watch(
  () => [activeActionCount.value, props.compact, props.contained] as const,
  () => {
    clearHoverPill();
    if (visible.value) {
      void nextTick(() => {
        updateNarrowMode();
        if (albumMenuOpen.value) positionAlbumMenu();
      });
    }
  },
);

watch(
  visible,
  (isVisible) => {
    closeAlbumMenuNow();
    clearHoverPill();
    cancelSnapBack();
    clearSwipeInlineStyle();
    if (isVisible) {
      attachListeners();
      void nextTick(() => {
        updateNarrowMode();
        attachContainerObserver();
      });
    } else {
      detachListeners();
      detachContainerObserver();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  detachListeners();
  detachContainerObserver();
  cancelSnapBack();
  cancelLiquidAnimations();
  cancelAlbumHoverClose();
  if (pulseTimer !== null) clearTimeout(pulseTimer);
  if (heartTimer !== null) clearTimeout(heartTimer);
  pulseAnim?.cancel();
});
</script>

<style scoped>
.fmb-goo-svg {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}

.fmb-bar {
  position: absolute;
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  transform: translate3d(-50%, 0, 0);
  transform-origin: center bottom;
  z-index: var(--z-floating-dock, 340);
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  max-width: calc(100% - 24px);
  padding: 5px 6px 5px 8px;
  border-radius: var(--radius-full, 9999px);
  border: 1px solid var(--ui-glass-border, rgba(255, 255, 255, 0.16));
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, var(--ui-surface-solid));
  box-shadow:
    inset 0 1px 0 var(--ui-glass-highlight, rgba(255, 255, 255, 0.18)),
    var(--ui-glass-surface-shadow, var(--ui-shadow, 0 18px 44px rgba(0, 0, 0, 0.36)));
  backdrop-filter: blur(var(--ui-glass-blur, 20px)) saturate(1.32);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 20px)) saturate(1.32);
  color: var(--ui-text);
  outline: none;
  touch-action: pan-x;
  user-select: none;
  -webkit-user-select: none;
  transition:
    border-color 180ms ease,
    box-shadow 220ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}

.fmb-bar.is-fixed {
  position: fixed;
  z-index: var(--z-floating-dock, 340);
  max-width: calc(100vw - 24px);
}

.fmb-bar.is-swiping {
  transition: none;
}

.fmb-bar.is-pulsing {
  border-color: var(--ui-glass-accent-border, var(--color-brands, #44cf6e));
  box-shadow:
    inset 0 1px 0 var(--ui-glass-highlight, rgba(255, 255, 255, 0.22)),
    0 0 0 2px color-mix(in srgb, var(--color-brands, #44cf6e) 36%, transparent),
    var(--ui-glass-surface-shadow, var(--ui-shadow, 0 18px 44px rgba(0, 0, 0, 0.36)));
}

/* ----- Liquid Metaball Underlay Stage (active ONLY during enter/exit) ----- */
.fmb-liquid-stage {
  position: absolute;
  inset: -10px -16px;
  display: grid;
  place-items: center;
  pointer-events: none;
  z-index: -1;
  overflow: visible;
}

.fmb-liquid-blob {
  grid-area: 1 / 1;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--color-brands, #44cf6e) 22%, var(--ui-surface-elevated, rgba(18, 28, 21, 0.94)));
  will-change: transform, opacity;
}

.fmb-liquid-core {
  width: calc(100% - 32px);
  height: calc(100% - 20px);
}

.fmb-liquid-drop-left,
.fmb-liquid-drop-right {
  width: 34%;
  height: calc(100% - 24px);
}

.fmb-liquid-sheen {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  overflow: hidden;
  pointer-events: none;
  z-index: 2;
}

.fmb-liquid-sheen::after {
  content: '';
  position: absolute;
  inset: -40% auto -40% -35%;
  width: 38%;
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(255, 255, 255, 0.22) 50%,
    transparent 100%
  );
  transform: skewX(-18deg) translateX(0);
  animation: fmb-sheen-sweep 340ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

@keyframes fmb-sheen-sweep {
  0% {
    opacity: 0;
    transform: skewX(-18deg) translateX(-40%);
  }
  28% {
    opacity: 0.9;
  }
  100% {
    opacity: 0;
    transform: skewX(-18deg) translateX(360%);
  }
}

.fmb-bar.is-compact {
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  max-width: calc(100% - 8px);
  padding: 3px 4px;
}

.fmb-bar.is-compact .fmb-row {
  width: 100%;
  gap: 0;
}

.fmb-bar.is-compact .fmb-count {
  min-width: 24px;
  padding: 0 6px;
}

.fmb-bar.is-compact .fmb-sep {
  margin: 0 1px;
}

.fmb-bar.is-compact .fmb-actions {
  flex: 1 1 0%;
  min-width: 0;
  overflow-x: auto;
  gap: 0;
  padding-inline: 0;
  scroll-snap-type: x proximity;
  -webkit-mask-image: none;
  mask-image: none;
}

.fmb-bar.is-android-offset {
  bottom: calc(74px + env(safe-area-inset-bottom, 0px));
}

.fmb-grab-handle {
  width: 26px;
  height: 3px;
  margin: 0 0 4px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ui-text-muted, #a8c6a8) 42%, transparent);
  flex: none;
  pointer-events: none;
}

.fmb-row {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  min-width: 0;
  clip-path: inset(0 0 0 0 round 9999px);
}

/* ----- Odometer Count Pill ----- */
.fmb-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-full, 9999px);
  border: 1px solid var(--ui-glass-accent-border, color-mix(in srgb, var(--color-brands, #44cf6e) 38%, transparent));
  background: var(--ui-glass-accent-tint, transparent), var(--ui-glass-accent-bg, color-mix(in srgb, var(--color-brands, #44cf6e) 18%, transparent));
  color: var(--ui-glass-accent-text, var(--ui-brand, #44cf6e));
  font-size: 12.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
  flex: none;
}

.fmb-detail {
  flex: none;
  color: var(--ui-text-secondary);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.fmb-count-track {
  position: relative;
  display: inline-grid;
  place-items: center;
  overflow: hidden;
  min-width: 1ch;
  height: 16px;
}

.fmb-count-num {
  grid-area: 1 / 1;
  display: inline-block;
  line-height: 16px;
}

.fmb-digit-up-enter-active,
.fmb-digit-up-leave-active,
.fmb-digit-down-enter-active,
.fmb-digit-down-leave-active {
  transition:
    transform 180ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1)),
    opacity 150ms ease-out;
}

.fmb-digit-up-enter-from {
  opacity: 0;
  transform: translateY(65%);
}
.fmb-digit-up-leave-to {
  opacity: 0;
  transform: translateY(-65%);
}

.fmb-digit-down-enter-from {
  opacity: 0;
  transform: translateY(-65%);
}
.fmb-digit-down-leave-to {
  opacity: 0;
  transform: translateY(65%);
}

.fmb-sep {
  width: 1px;
  height: 18px;
  margin: 0 2px;
  flex: none;
  background: color-mix(in srgb, var(--ui-glass-border, var(--ui-border)) 88%, transparent);
}

/* ----- Actions Strip & Sliding Liquid Hover Pill ----- */
.fmb-actions {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  contain: layout style;
}

.fmb-actions::-webkit-scrollbar {
  display: none;
}

.fmb-hover-pill {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  border-radius: var(--radius-full, 9999px);
  background: var(--ui-glass-btn-hover, rgba(255, 255, 255, 0.1));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
  pointer-events: none;
  opacity: 0;
  z-index: 0;
  transition: opacity 130ms ease-out, background-color 140ms ease;
}

.fmb-hover-pill.is-visible {
  opacity: 1;
}

.fmb-hover-pill.is-moving {
  transition:
    transform 180ms cubic-bezier(0.22, 1.08, 0.36, 1),
    width 180ms cubic-bezier(0.22, 1.08, 0.36, 1),
    opacity 130ms ease-out,
    background-color 140ms ease;
}

.fmb-hover-pill.is-danger {
  background: var(--ui-danger-soft, color-mix(in srgb, var(--ui-danger, #e5484d) 15%, transparent));
}

.fmb-hover-pill.is-accent {
  background: var(--ui-glass-accent-bg, color-mix(in srgb, var(--color-brands, #44cf6e) 18%, transparent));
}

.fmb-btn {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: none;
  height: 34px;
  padding: 0 11px;
  border: 0;
  border-radius: var(--radius-full, 9999px);
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  letter-spacing: 0.005em;
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    transform 110ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1)),
    background-color 140ms ease,
    color 140ms ease;
}

.fmb-bar.is-icon-only:not(.is-compact) .fmb-btn {
  width: 34px;
  padding: 0;
}

.fmb-bar.is-compact .fmb-btn {
  min-width: 44px;
  width: 44px;
  height: 44px;
  padding: 0;
}

.fmb-btn:active:not(:disabled) {
  transform: scale(0.955);
}

.fmb-btn.is-open {
  background: var(--ui-glass-btn-hover, rgba(255, 255, 255, 0.1));
}

.fmb-btn.is-favorite {
  color: var(--ui-glass-accent-text, var(--ui-brand, #44cf6e));
  background: color-mix(in srgb, var(--ui-glass-accent-bg, rgba(68, 207, 110, 0.18)) 72%, transparent);
}

.fmb-btn-danger {
  color: var(--ui-danger-foreground, var(--ui-danger, #e5484d));
}

@media (hover: hover) and (pointer: fine) {
  @media (prefers-reduced-motion: reduce) {
    .fmb-btn:hover:not(:disabled) {
      background: var(--ui-glass-btn-hover, rgba(255, 255, 255, 0.1));
    }
    .fmb-btn-danger:hover:not(:disabled) {
      background: var(--ui-danger-soft, color-mix(in srgb, var(--ui-danger, #e5484d) 15%, transparent));
    }
  }
}

.fmb-btn:disabled,
.fmb-clear:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.fmb-btn-icon {
  flex: none;
  transition: transform 180ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}

.fmb-btn.is-heart-pop .fmb-heart-icon {
  animation: fmb-heart-pop 240ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}

@keyframes fmb-heart-pop {
  0% { transform: scale(1); }
  45% { transform: scale(1.26); }
  100% { transform: scale(1); }
}

.fmb-chev {
  opacity: 0.72;
  flex: none;
  transition: transform 180ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}

.fmb-chev.is-flipped {
  transform: rotate(180deg);
}

.fmb-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-full, 9999px);
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    transform 110ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1)),
    background-color 140ms ease,
    color 140ms ease;
}

.fmb-bar.is-compact .fmb-clear {
  width: 44px;
  height: 44px;
}

@media (hover: hover) and (pointer: fine) {
  .fmb-clear:hover:not(:disabled) {
    background: var(--ui-glass-btn-hover, rgba(255, 255, 255, 0.1));
    color: var(--ui-text);
  }
}

.fmb-clear:active:not(:disabled) {
  transform: scale(0.94);
}

/* ----- Origin-Aware Album Popover with Invisible Hover Corridor ----- */
.fmb-album-menu {
  position: fixed;
  z-index: var(--z-popover, 600);
  min-width: 216px;
  max-width: min(280px, calc(100vw - 24px));
  max-height: min(300px, calc(100dvh - 24px));
  padding: 6px;
  border-radius: 15px;
  border: 1px solid var(--ui-glass-border, var(--ui-modal-border, rgba(255, 255, 255, 0.16)));
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, var(--ui-modal-surface, var(--ui-surface-solid)));
  box-shadow:
    inset 0 1px 0 var(--ui-glass-highlight, rgba(255, 255, 255, 0.16)),
    var(--ui-glass-surface-shadow, var(--ui-shadow));
  backdrop-filter: blur(var(--ui-glass-blur, 20px)) saturate(1.3);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 20px)) saturate(1.3);
  color: var(--ui-text);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* Invisible hover bridge spanning the 10px gap between dock and popover so moving the pointer up never drops hover */
.fmb-album-menu::after {
  content: '';
  position: absolute;
  left: -8px;
  right: -8px;
  bottom: -16px;
  height: 16px;
}

.fmb-album-menu.is-below::after {
  bottom: auto;
  top: -16px;
}

.fmb-album-note {
  margin: 0;
  padding: 8px 10px;
  font-size: 12.5px;
  color: var(--ui-text-muted);
}

.fmb-album-scroll {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

@supports not selector(::-webkit-scrollbar) {
  .fmb-album-scroll {
    scrollbar-width: thin;
    scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
  }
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
  min-height: 34px;
  padding: 7px 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition:
    transform 100ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1)),
    background-color 120ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .fmb-album-item:hover {
    background: var(--ui-glass-btn-hover);
  }
}

.fmb-album-item:active {
  transform: scale(0.98);
}

@media (max-width: 720px), (pointer: coarse) {
  .fmb-album-item {
    min-height: 44px;
    padding: 10px 12px;
    font-size: 14px;
  }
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
  font-weight: 600;
}

.fmb-btn:focus-visible,
.fmb-clear:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: -2px;
}

.fmb-album-item:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

/* ----- Liquid-Type Dock Enter / Exit (viscous pour, blur-to-sharp, elastic settle; faster exit on ease-out) ----- */
.fmb-dock-enter-active {
  transition:
    opacity 220ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 340ms cubic-bezier(0.22, 1.12, 0.34, 1),
    filter 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

.fmb-dock-enter-active .fmb-row {
  transition:
    clip-path 320ms cubic-bezier(0.22, 1, 0.36, 1),
    filter 260ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.fmb-dock-leave-active {
  transition:
    opacity 170ms cubic-bezier(0.23, 1, 0.32, 1),
    transform 215ms cubic-bezier(0.23, 1, 0.32, 1),
    filter 190ms cubic-bezier(0.23, 1, 0.32, 1);
  pointer-events: none;
}

.fmb-dock-leave-active .fmb-row {
  transition:
    clip-path 195ms cubic-bezier(0.23, 1, 0.32, 1),
    filter 170ms cubic-bezier(0.23, 1, 0.32, 1),
    opacity 150ms cubic-bezier(0.23, 1, 0.32, 1);
}

.fmb-dock-enter-from {
  opacity: 0;
  transform: translate3d(-50%, 16px, 0) scale(0.84, 1.14);
  filter: blur(5px);
}

.fmb-dock-enter-from .fmb-row {
  opacity: 0.25;
  filter: blur(4px);
  /* Left-to-right liquid pour reveal (inspired by Liquid type) */
  clip-path: inset(0 36% 0 0 round 9999px);
}

.fmb-dock-leave-to {
  opacity: 0;
  transform: translate3d(-50%, 14px, 0) scale(0.82, 1.16);
  filter: blur(5px);
}

.fmb-dock-leave-to .fmb-row {
  opacity: 0.15;
  filter: blur(4px);
  /* Left-to-right liquid melt exit */
  clip-path: inset(0 0 0 32% round 9999px);
}

/* ----- Liquid Pull-Out Album Popover Enter / Exit (origin-aware viscous drop detach) ----- */
.fmb-popover-enter-active {
  transition:
    opacity 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 250ms cubic-bezier(0.22, 1.14, 0.34, 1),
    filter 210ms cubic-bezier(0.22, 1, 0.36, 1);
}

.fmb-popover-leave-active {
  transition:
    opacity 130ms cubic-bezier(0.23, 1, 0.32, 1),
    transform 155ms cubic-bezier(0.23, 1, 0.32, 1),
    filter 140ms cubic-bezier(0.23, 1, 0.32, 1);
  pointer-events: none;
}

.fmb-popover-enter-from,
.fmb-popover-leave-to {
  opacity: 0;
  transform: translate3d(0, 12px, 0) scale(0.88, 0.82);
  filter: blur(4px);
}

.fmb-album-menu.is-below.fmb-popover-enter-from,
.fmb-album-menu.is-below.fmb-popover-leave-to {
  transform: translate3d(0, -12px, 0) scale(0.88, 0.82);
  filter: blur(4px);
}

/* ----- Accessibility: Reduced Transparency & High Contrast ----- */
@media (prefers-reduced-transparency: reduce) {
  .fmb-bar,
  .fmb-album-menu {
    background: var(--ui-surface-elevated, var(--ui-surface-solid));
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

@media (prefers-contrast: more) {
  .fmb-bar,
  .fmb-album-menu {
    background: var(--ui-surface-elevated, var(--ui-surface-solid));
    border-color: var(--ui-border-strong, var(--ui-text-muted));
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

/* ----- Accessibility: Reduced Motion (gentler opacity cross-fade, no liquid blur/stretch) ----- */
@media (prefers-reduced-motion: reduce) {
  .fmb-liquid-stage,
  .fmb-liquid-sheen {
    display: none;
  }

  .fmb-dock-enter-active,
  .fmb-dock-leave-active,
  .fmb-popover-enter-active,
  .fmb-popover-leave-active {
    transition: opacity 150ms ease;
  }

  .fmb-dock-enter-active .fmb-row,
  .fmb-dock-leave-active .fmb-row {
    transition: opacity 150ms ease;
  }

  .fmb-dock-enter-from,
  .fmb-dock-leave-to {
    transform: translate3d(-50%, 0, 0);
    filter: none;
  }

  .fmb-dock-enter-from .fmb-row,
  .fmb-dock-leave-to .fmb-row {
    clip-path: none;
    filter: none;
    opacity: 0;
  }

  .fmb-popover-enter-from,
  .fmb-popover-leave-to,
  .fmb-album-menu.is-below.fmb-popover-enter-from,
  .fmb-album-menu.is-below.fmb-popover-leave-to {
    transform: none;
    filter: none;
  }

  .fmb-digit-up-enter-active,
  .fmb-digit-up-leave-active,
  .fmb-digit-down-enter-active,
  .fmb-digit-down-leave-active {
    transition: opacity 120ms ease;
  }

  .fmb-digit-up-enter-from,
  .fmb-digit-up-leave-to,
  .fmb-digit-down-enter-from,
  .fmb-digit-down-leave-to {
    transform: none;
  }

  .fmb-btn,
  .fmb-clear,
  .fmb-album-item,
  .fmb-btn-icon,
  .fmb-chev {
    transition: background-color 120ms ease, color 120ms ease;
  }

  .fmb-btn:active:not(:disabled),
  .fmb-clear:active:not(:disabled),
  .fmb-album-item:active,
  .fmb-btn.is-heart-pop .fmb-heart-icon {
    transform: none;
    animation: none;
  }

  .fmb-hover-pill {
    display: none;
  }
}

@media (max-width: 420px) {
  .fmb-bar.is-compact {
    max-width: calc(100vw - 12px);
    padding: 4px 6px;
  }
  .fmb-bar.is-compact .fmb-row {
    gap: 2px;
  }
  .fmb-bar.is-compact .fmb-actions {
    gap: 0;
  }
  .fmb-bar.is-compact .fmb-act,
  .fmb-bar.is-compact .fmb-clear {
    width: 42px;
    min-width: 42px;
    padding: 0;
  }
}
</style>

<style>
:root[data-theme='light'] .fmb-bar {
  background:
    var(--ui-glass-tint, transparent),
    rgba(255, 255, 255, 0.92);
  border-color: rgba(15, 23, 42, 0.14);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.96),
    0 14px 36px rgba(15, 23, 42, 0.14),
    0 2px 8px rgba(15, 23, 42, 0.08);
  color: var(--ui-text, #172019);
}

:root[data-theme='light'] .fmb-liquid-blob {
  background: color-mix(in srgb, var(--color-brands, #20cf45) 14%, rgba(255, 255, 255, 0.96));
}

:root[data-theme='light'] .fmb-hover-pill,
:root[data-theme='light'] .fmb-btn.is-open {
  background: rgba(20, 42, 26, 0.08);
}

:root[data-theme='light'] .fmb-hover-pill.is-danger {
  background: rgba(220, 38, 38, 0.11);
}

:root[data-theme='light'] .fmb-hover-pill.is-accent {
  background: var(--ui-glass-accent-bg, rgba(32, 207, 69, 0.16));
}

:root[data-theme='light'] .fmb-clear {
  color: var(--ui-text-secondary, #4b5d50);
}

:root[data-theme='light'] .fmb-album-menu {
  background: var(--ui-glass-tint, transparent), rgba(255, 255, 255, 0.94);
  border-color: rgba(15, 23, 42, 0.12);
}

.is-android-app .fmb-bar.is-compact {
  bottom: calc(74px + env(safe-area-inset-bottom, 0px));
}

@media (hover: hover) and (pointer: fine) {
  :root[data-theme='light'] .fmb-clear:hover:not(:disabled) {
    background: rgba(20, 42, 26, 0.08);
    color: var(--ui-text, #172019);
  }

  :root[data-theme='light'] .fmb-album-item:hover {
    background: rgba(20, 42, 26, 0.07);
  }
}

@media (max-width: 420px) {
  .fmb-bar.is-compact {
    max-width: calc(100vw - 12px);
    padding: 4px 6px;
  }
  .fmb-bar.is-compact .fmb-row {
    gap: 2px;
  }
  .fmb-bar.is-compact .fmb-actions {
    gap: 0;
  }
  .fmb-bar.is-compact .fmb-act,
  .fmb-bar.is-compact .fmb-clear {
    width: 42px;
    min-width: 42px;
    padding: 0;
  }
}
</style>
