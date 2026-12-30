<template>
  <article
    ref="cardRef"
    class="wl-card"
    :data-finish="winterVisible ? plant : undefined"
    :class="{
      'has-media': Boolean(imageSrc),
      'is-hot': isHot,
      'is-taken': taken,
      'is-reorderable': reorderable,
      'is-dragging': dragging,
    }"
    data-winter-frost
    data-winter-snowdrift
    data-testid="wl-card"
    :data-item-id="item.id"
    :tabindex="canEdit ? 0 : undefined"
    @pointerdown="onPointerDown"
    @click="onCardClick"
    @dblclick="onCardDblClick"
    @keydown="onCardKeydown"
  >
    <template v-if="winterVisible">
      <span class="wl-ice-rime" aria-hidden="true" />
      <span class="wl-warm-glass" aria-hidden="true">
        <i class="wl-gilding" /><i class="wl-tint" /><i class="wl-gleam" />
        <WishlistStars v-if="isHot && nearby" />
      </span>
    </template>
    <WishlistFir v-if="firNeeded" :lit="isHot" :plant="plant" />

    <!-- Hanging Christmas glass bauble layers: back glass (z:5) -> WebGL flame (z:6) -> front glass + hanger (z:7) -->
    <WishlistBauble ref="bauble" />

    <div v-if="imageSrc" class="wl-card-media">
      <img :src="imageSrc" :alt="item.title" loading="lazy" draggable="false" @error="emit('image-error')" />
    </div>

    <!-- Top-left bauble flame trigger (owner/editor only) -->
    <button
      v-if="canEdit"
      type="button"
      class="wl-corner-flame-btn"
      :class="isHot ? 'is-hot-on' : 'wl-hover-action'"
      data-testid="wl-hot-toggle"
      :aria-pressed="isHot"
      :aria-label="t('wlHotToggle')"
      :title="isHot ? t('wlFlamePopTitle') : t('wlFlameIgniteTitle')"
      @click="onToggleHot"
    >
      <span class="wl-corner-cold-hint" aria-hidden="true">
        <svg class="wl-bauble-hanger" viewBox="0 0 18 14" aria-hidden="true">
          <circle cx="9" cy="1.8" r="1.6" fill="#f3dd9e" stroke="#8b6724" stroke-width="0.6" />
          <line x1="9" y1="3.2" x2="9" y2="6.1" stroke="#e5c882" stroke-width="1.2" stroke-linecap="round" />
          <circle cx="9" cy="7.3" r="1.7" fill="none" stroke="#f5dfa2" stroke-width="1.1" />
          <path
            d="M4.3 12.1 L4.9 8.9 C5.0 8.4, 5.5 8.2, 6.1 8.2 L11.9 8.2 C12.5 8.2, 13.0 8.4, 13.1 8.9 L13.7 12.1 C12.1 11.3, 10.6 11.0, 9.0 11.0 C7.4 11.0, 5.9 11.3, 4.3 12.1 Z"
            fill="url(#bauble-gold-cap)"
            stroke="#8b6724"
            stroke-width="0.55"
          />
          <path
            class="wl-bauble-snow"
            d="M1.2 13.3 C2.5 10.9, 4.8 10.3, 6.8 10.8 C7.6 9.7, 10.4 9.7, 11.2 10.8 C13.2 10.3, 15.5 10.9, 16.8 13.3 C14.5 12.1, 11.8 11.6, 9.0 11.6 C6.2 11.6, 3.5 12.1, 1.2 13.3 Z"
            fill="#ffffff"
          />
        </svg>
        <span class="wl-lantern-frost-base" />
      </span>
    </button>

    <!-- Top-right corner controls (owner spoil eye, or the guest reservation badge over a photo) -->
    <div v-if="canReveal || (showMine && imageSrc)" class="wl-card-corners">
      <div class="wl-corner-group">
        <button
          v-if="canReveal"
          type="button"
          class="wl-icon-pill is-circle wl-hover-action"
          data-testid="wl-spoil-eye"
          :aria-label="t('wlSpoilEye')"
          :title="t('wlSpoilEye')"
          @click="onSpoil"
        >
          <Eye :size="15" aria-hidden="true" />
        </button>
        <span v-else class="wl-tag-pill is-mine" data-testid="wl-mine-badge">
          <Check :size="13" aria-hidden="true" />
          <span>{{ t('wlYourBooking') }}</span>
        </span>
      </div>
    </div>

    <div class="wl-card-body">
      <div class="wl-card-head">
        <!-- Without a photo there is no room of its own for the badge: it floats and the title flows around it. -->
        <span v-if="showMine && !imageSrc" class="wl-tag-pill is-mine wl-mine-float" data-testid="wl-mine-badge">
          <Check :size="13" aria-hidden="true" />
          <span>{{ t('wlYourBooking') }}</span>
        </span>
        <h2 class="wl-card-title">
          <span v-if="!imageSrc" class="wl-corner-wedge" aria-hidden="true" />{{ item.title }}
        </h2>
      </div>

      <a
        v-if="itemHref"
        class="wl-store-chip wl-store-link"
        :href="itemHref"
        target="_blank"
        rel="noopener noreferrer nofollow"
        @click.stop
      >
        <span>{{ hostOf(itemHref) }}</span>
        <ExternalLink :size="12" aria-hidden="true" />
      </a>

      <template v-if="item.description">
        <template v-if="isLongDesc">
          <div
            ref="descBoxRef"
            class="wl-desc-collapse"
            :class="{ 'is-expanded': descExpanded }"
            :style="descCollapseStyle"
            @transitionend="onDescTransitionEnd"
          >
            <p class="wl-card-desc"><WishlistRichText :text="item.description" /></p>
          </div>
          <button
            type="button"
            class="wl-desc-more-btn"
            :class="{ 'is-expanded': descExpanded }"
            data-testid="wl-desc-more"
            :aria-expanded="descExpanded"
            @click="toggleDescExpand"
          >
            <span>{{ descExpanded ? t('wlShowLess') : t('wlShowMore') }}</span>
            <ChevronDown :size="13" aria-hidden="true" />
          </button>
        </template>
        <p v-else class="wl-card-desc"><WishlistRichText :text="item.description" /></p>
      </template>

      <div v-if="item.allowMultiple || (mode === 'guest' && item.reservations.length)" class="wl-meta-row">
        <span v-if="item.allowMultiple" class="wl-tag-pill">{{ t('wlMultiPill') }}</span>
        <span v-if="item.allowMultiple && mode === 'guest' && item.reservations.length" class="wl-tag-pill">
          {{ t('wlTakingCount') }}: {{ item.reservations.length }}
        </span>
        <template v-if="mode === 'guest' && item.reservations.length">
          <span
            v-for="r in item.reservations"
            :key="r.id"
            class="wl-tag-pill wl-booker"
            :class="{ 'is-mine': r.isMine }"
          >
            {{ r.isMine ? `${t('wlYou')} (${r.guestName})` : r.guestName }}<template v-if="r.guestNote"> · {{ r.guestNote }}</template>
          </span>
        </template>
      </div>

      <div v-if="reveal" class="wl-reveal-box" data-testid="wl-reveal-box" role="status">
        <div class="wl-reveal-head">
          <strong>{{ reveal.scope === 'status' ? t('wlRevealStatusHead') : t('wlRevealWhoHead') }}</strong>
          <button
            type="button"
            class="wl-reveal-hide"
            data-testid="wl-reveal-hide"
            @click.stop="emit('hide-reveal')"
          >
            {{ t('wlHide') }}
          </button>
        </div>
        <template v-if="reveal.scope === 'status'">
          <span>{{ reveal.reserved ? `${t('wlRevealYes')} (${reveal.count})` : t('wlRevealNone') }}</span>
        </template>
        <template v-else-if="reveal.reservations.length">
          <span v-for="(r, idx) in reveal.reservations" :key="idx">
            <strong>{{ r.guestName }}</strong><template v-if="r.guestNote"> — «{{ r.guestNote }}»</template>
          </span>
        </template>
        <span v-else>{{ t('wlRevealNone') }}</span>
      </div>

      <div v-if="canEdit" class="wl-owner-bar wl-hover-action" data-testid="wl-owner-foot">
        <span class="wl-dblclick-hint">{{ t('wlDblClickHint') }}</span>
        <div class="wl-owner-btns">
          <button
            type="button"
            class="wl-ghost-btn"
            data-testid="wl-fulfil"
            :title="t('wlFulfil')"
            @click="onFulfill"
          >
            <Check :size="13" aria-hidden="true" />
            <span>{{ t('wlFulfil') }}</span>
          </button>
          <button
            type="button"
            class="wl-ghost-btn is-danger"
            data-testid="wl-delete"
            :aria-label="t('wlDelete')"
            :title="t('wlDelete')"
            @click="onRemove"
          >
            <Trash2 :size="13" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div v-else-if="mode === 'guest'" class="wl-guest-foot">
        <button
          v-if="mine"
          type="button"
          class="wl-cta is-danger"
          data-testid="wl-unbook"
          @click.stop="emit('unbook', mine.id)"
        >
          {{ t('wlUnbook') }}
        </button>
        <button
          v-else-if="taken"
          type="button"
          class="wl-cta is-muted"
          data-testid="wl-taken"
          disabled
        >
          {{ t('wlTaken') }}
        </button>
        <button
          v-else
          type="button"
          class="wl-cta"
          data-testid="wl-book"
          @click.stop="emit('book')"
        >
          <Gift :size="16" aria-hidden="true" />
          <span>{{ t('wlBook') }}</span>
        </button>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Check, ChevronDown, ExternalLink, Eye, Gift, Trash2 } from '@lucide/vue';
import { COARSE_POINTER, matchesMedia } from '../../composables/layoutMedia';
import { useI18n } from '../../composables/useI18n';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { WISHLIST_FIRE_KEY } from '../../composables/useWishlistFireShader';
import { hostOf, safeHttpUrl, type BoardItem, type WishlistRevealView } from '../../utils/wishlistBoard';
import WishlistBauble from './WishlistBauble.vue';
import WishlistStars from './WishlistStars.vue';
import WishlistFir from './WishlistFir.vue';
import WishlistRichText from './WishlistRichText.vue';

/**
 * One wish card with hanging glass bauble, WebGL fire canvas, smooth description unroll,
 * strict hover-only owner controls, and keyboard/pointer interaction hooks.
 */
const props = withDefaults(
  defineProps<{
    item: BoardItem;
    index?: number;
    mode: 'owner' | 'guest';
    canEdit: boolean;
    canReveal: boolean;
    imageSrc: string;
    reveal: WishlistRevealView | null;
    reorderable: boolean;
    dragging: boolean;
    suppressClick?: () => boolean;
  }>(),
  {
    index: 0,
    suppressClick: undefined,
  },
);

const emit = defineEmits<{
  'toggle-hot': [];
  spoil: [];
  edit: [];
  fulfill: [];
  remove: [];
  move: [dir: -1 | 1];
  book: [];
  unbook: [reservationId: string];
  'hide-reveal': [];
  'image-error': [];
  'pointer-drag-start': [event: PointerEvent, cardEl: HTMLElement];
}>();

const { t } = useI18n();
const fire = inject(WISHLIST_FIRE_KEY, null);

const cardRef = ref<HTMLElement | null>(null);
const bauble = ref<InstanceType<typeof WishlistBauble> | null>(null);
const descBoxRef = ref<HTMLElement | null>(null);

const isHot = computed(() => props.item.priority === 'high');
const { winterVisible } = useWinterTheme();
// Stable for the owner and guests, including after filtering or dragging.
const plant = computed(() => {
  let seed = 0;
  for (const ch of props.item.id) seed = (31 * seed + ch.charCodeAt(0)) | 0;
  return seed & 1 ? 'rowan' : 'spruce';
});
/** Boughs are built for the first flame and then stay, so that they can fold away when it is put out. */
const wasHot = ref(isHot.value);
// Release painted canvases and star particles when scrolling long wishlists.
const nearby = ref(typeof IntersectionObserver === 'undefined');
let visibility: IntersectionObserver | undefined;
watch(isHot, (hot) => { if (hot) wasHot.value = true; }, { flush: 'post' });
const firNeeded = computed(() => winterVisible.value && nearby.value && wasHot.value);
const itemHref = computed(() => safeHttpUrl(props.item.url));
const mine = computed(() => props.item.reservations.find((r) => r.isMine) ?? null);
const showMine = computed(() => !props.canReveal && !props.canEdit && Boolean(mine.value));
const taken = computed(
  () => props.mode === 'guest' && !props.item.allowMultiple && props.item.reservations.length > 0 && !mine.value,
);

const isLongDesc = computed(() => {
  const desc = props.item.description || '';
  return desc.length > 140 || desc.split('\n').length > 3;
});
const descExpanded = ref(false);
const descMaxHeight = ref<string | undefined>(undefined);
const descCollapseStyle = computed(() => (descMaxHeight.value ? { maxHeight: descMaxHeight.value } : undefined));

watch(
  () => [props.item.id, isLongDesc.value],
  () => {
    descExpanded.value = false;
    descMaxHeight.value = undefined;
  },
);

function blurOnMouse(e: MouseEvent) {
  if (e.detail > 0) {
    (e.currentTarget as HTMLButtonElement | null)?.blur();
  }
}

function toggleDescExpand(e: MouseEvent) {
  e.stopPropagation();
  blurOnMouse(e);
  const box = descBoxRef.value;
  const willExpand = !descExpanded.value;
  if (!box) {
    descExpanded.value = willExpand;
    descMaxHeight.value = willExpand ? '900px' : '70px';
    return;
  }

  const fullH = box.scrollHeight > 0 ? box.scrollHeight : 900;
  if (willExpand) {
    box.style.maxHeight = '70px';
    void box.offsetHeight;
    descExpanded.value = true;
    descMaxHeight.value = `${Math.max(fullH, 70)}px`;
  } else {
    box.style.maxHeight = `${Math.max(fullH, 70)}px`;
    void box.offsetHeight;
    descExpanded.value = false;
    descMaxHeight.value = '70px';
  }
}

function onDescTransitionEnd(e: TransitionEvent) {
  if (e.propertyName === 'max-height' && descExpanded.value) {
    descMaxHeight.value = 'none';
  }
}

function onToggleHot(e: MouseEvent) {
  e.stopPropagation();
  blurOnMouse(e);
  emit('toggle-hot');
}

function onSpoil(e: MouseEvent) {
  e.stopPropagation();
  blurOnMouse(e);
  emit('spoil');
}

function onFulfill(e: MouseEvent) {
  e.stopPropagation();
  blurOnMouse(e);
  emit('fulfill');
}

function onRemove(e: MouseEvent) {
  e.stopPropagation();
  blurOnMouse(e);
  emit('remove');
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return Boolean((target as HTMLElement | null)?.closest('button, a, input, textarea'));
}

function onPointerDown(e: PointerEvent) {
  if (!props.reorderable || e.button !== 0 || isInteractiveTarget(e.target)) return;
  if (!cardRef.value) return;
  emit('pointer-drag-start', e, cardRef.value);
}

function onCardClick(e: MouseEvent) {
  if (!props.canEdit || isInteractiveTarget(e.target)) return;
  if (props.suppressClick?.()) return;
  if (matchesMedia(COARSE_POINTER)) {
    emit('edit');
  }
}

function onCardDblClick(e: MouseEvent) {
  if (!props.canEdit || isInteractiveTarget(e.target)) return;
  emit('edit');
}

function onCardKeydown(e: KeyboardEvent) {
  if (!props.canEdit || e.target !== e.currentTarget) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    emit('edit');
  } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) {
    e.preventDefault();
    emit('move', -1);
  } else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) {
    e.preventDefault();
    emit('move', 1);
  }
}

onMounted(() => {
  if (cardRef.value && typeof IntersectionObserver !== 'undefined') {
    visibility = new IntersectionObserver(([entry]) => {
      nearby.value = Boolean(entry?.isIntersecting);
      fire?.setCardNearby(props.item.id, nearby.value);
    }, { rootMargin: '240px' });
    visibility.observe(cardRef.value);
  }
  if (fire && cardRef.value) {
    fire.registerCard(props.item.id, cardRef.value, bauble.value?.flameCanvasRef ?? null, isHot.value, props.index, nearby.value);
  }
});

watch(isHot, (nextHot) => {
  fire?.syncCardHot(props.item.id, nextHot);
});

onBeforeUnmount(() => {
  visibility?.disconnect();
  if (fire && cardRef.value) {
    fire.unregisterCard(props.item.id, cardRef.value);
  }
});
</script>
