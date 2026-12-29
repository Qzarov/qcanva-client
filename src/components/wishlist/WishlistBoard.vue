<template>
  <div
    ref="pageEl"
    class="wl-page"
    :class="{ 'wl-winter': winterVisible }"
    @scroll.passive="onPageScroll"
  >
    <!-- Shared SVG gradient for the hanging glass bauble's scalloped brass cap -->
    <svg width="0" height="0" class="wl-svg-defs" aria-hidden="true">
      <defs>
        <linearGradient id="bauble-gold-cap" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#b98e3b" />
          <stop offset="38%" stop-color="#fae5a5" />
          <stop offset="72%" stop-color="#d8ac53" />
          <stop offset="100%" stop-color="#9e7428" />
        </linearGradient>
      </defs>
    </svg>

    <WinterSnowfall v-if="winterVisible" class="wl-snow" editor />

    <!-- Sticky collapsible frosted topbar + persistent hanging garland -->
    <div
      class="wl-chrome-anchor"
      :class="{ 'at-top': isAtTop, 'is-collapsed': isTopbarCollapsed }"
      data-testid="wl-chrome-anchor"
    >
      <header class="wl-topbar">
        <button
          v-if="showBack"
          type="button"
          class="wl-tool-btn"
          data-testid="wl-back"
          :aria-label="t('wlBack')"
          :title="t('wlBack')"
          @click="emit('back')"
        >
          <ArrowLeft :size="18" aria-hidden="true" />
        </button>

        <span class="wl-topbar-title" data-testid="wl-topbar-title" :title="title">{{ title }}</span>

        <div class="wl-topbar-actions">
          <slot name="topbar-actions" />
          <button
            v-if="canEdit"
            type="button"
            class="wl-tool-btn is-accent wl-topbar-add-btn"
            data-testid="wl-topbar-add"
            :aria-label="t('wlAddWish')"
            :title="t('wlAddWish')"
            @click="openCreateModal"
          >
            <Plus :size="18" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="wl-tool-btn wl-winter-toggle"
            data-testid="wl-winter-toggle"
            :aria-label="t('winterTheme')"
            :title="t('winterTheme')"
            :aria-pressed="winterEnabled"
            @click="toggleWinter"
          >
            <Snowflake :size="18" aria-hidden="true" />
          </button>
          <button
            v-if="showShare"
            type="button"
            class="wl-tool-btn"
            data-testid="wl-share"
            :aria-label="t('wlShareBtn')"
            :title="t('wlShareBtn')"
            @click="emit('share')"
          >
            <Share2 :size="18" aria-hidden="true" />
          </button>
        </div>

        <div v-if="winterVisible" class="wl-garland-host">
          <WinterGarland class="wl-garland" header />
        </div>
      </header>
    </div>

    <main class="wl-shell">
      <slot name="banner" />

      <div ref="heroWrapRef">
        <WishlistHero
          :title="title"
          :event-date="eventDate"
          :description="description"
          :item-count="active.length"
          :mode="mode"
          :owner-name="ownerName"
          :can-edit="canEdit"
          @edit="modal = { kind: 'header' }"
        />
      </div>

      <div class="wl-toolbar">
        <div class="wl-chips" role="group" :aria-label="t('wlFilterAria')">
          <button
            v-for="chip in chips"
            :key="chip.id"
            type="button"
            class="wl-chip"
            :class="{ 'is-active': filter === chip.id }"
            :data-filter="chip.id"
            :aria-pressed="filter === chip.id"
            @click="selectFilter(chip.id)"
            @pointerenter="chip.id === 'hot' && onHotEnter($event)"
          >
            <WishlistBaubleIcon v-if="chip.id === 'hot'" />
            {{ chip.label }} <span class="wl-chip-count">{{ chip.count }}</span>
          </button>
        </div>

        <button
          v-if="canEdit"
          type="button"
          class="wl-top-add-btn"
          data-testid="wl-top-add"
          @click="openCreateModal"
        >
          <Plus :size="16" aria-hidden="true" />
          <span>{{ t('wlAddShort') }}<span class="wl-add-long">{{ t('wlAddLongSuffix') }}</span></span>
        </button>
      </div>

      <!-- Variant A: Left-to-Right Masonry Grid -->
      <div v-if="orderedVisible.length || canEdit" ref="gridEl" class="wl-grid" v-on="reorderable ? touchGuards : {}">
        <div
          v-for="(entry, index) in orderedVisible"
          :key="entry.id"
          class="wl-slot"
          :class="{ 'is-drag-placeholder': dragId === entry.id }"
          :data-slot-id="entry.id"
        >
          <WishlistCard
            :item="entry"
            :index="index"
            :mode="mode"
            :can-edit="canEdit"
            :can-reveal="canReveal"
            :image-src="imageOf(entry)"
            :reveal="reveals[entry.id] ?? null"
            :reorderable="reorderable"
            :dragging="dragId === entry.id"
            :suppress-click="shouldSuppressClick"
            @toggle-hot="onToggleHot(entry)"
            @spoil="modal = { kind: 'spoil', itemId: entry.id }"
            @edit="modal = { kind: 'item', itemId: entry.id, initialPriority: entry.priority }"
            @fulfill="emit('fulfill', entry.id)"
            @remove="emit('remove', entry.id)"
            @move="onCardMove(entry.id, $event)"
            @book="modal = { kind: 'reserve', itemId: entry.id }"
            @unbook="emit('unbook', entry.id, $event)"
            @hide-reveal="hideReveal(entry.id)"
            @image-error="emit('image-error', entry.id, entry.imageUrl)"
            @pointer-drag-start="(ev, el) => onCardPointerDown(ev, el, entry.id)"
          />
        </div>

        <div v-if="canEdit" class="wl-slot" data-slot-id="__add_tile__">
          <UiAddTile
            data-testid="wl-add-tile"
            :title="t('wlAddWish')"
            :subtitle="filter === 'hot' ? t('wlAddTileHotSub') : t('wlAddTileSub')"
            @click="openCreateModal"
          />
        </div>
      </div>

      <p v-if="!orderedVisible.length" class="wl-empty" data-testid="wl-empty">{{ emptyText }}</p>

      <section class="wl-section">
        <button
          type="button"
          class="wl-section-toggle"
          data-testid="wl-fulfilled-toggle"
          :aria-expanded="fulfilledOpen"
          @click="fulfilledOpen = !fulfilledOpen"
        >
          <span>{{ t('wlFulfilledSection') }} ({{ done.length }})</span>
          <ChevronDown :size="16" aria-hidden="true" :class="{ 'is-flipped': fulfilledOpen }" />
        </button>
        <template v-if="fulfilledOpen">
          <article v-for="entry in done" :key="entry.id" class="wl-list-row" data-testid="wl-fulfilled-row">
            <span><Check :size="15" aria-hidden="true" /> <strong>{{ entry.title }}</strong></span>
            <button v-if="canEdit" type="button" class="wl-mini-btn" data-testid="wl-unfulfil" @click="emit('unfulfill', entry.id)">
              <Undo2 :size="14" aria-hidden="true" /><span>{{ t('wlUnfulfil') }}</span>
            </button>
          </article>
          <p v-if="!done.length" class="wl-empty">{{ t('wlFulfilledEmpty') }}</p>
        </template>
      </section>

      <section v-if="mode === 'guest' && removed.length" class="wl-section" data-testid="wl-removed-section">
        <h2 class="wl-section-title">{{ t('wlRemovedByOwner') }}</h2>
        <article v-for="entry in removed" :key="entry.id" class="wl-removed">
          <div>
            <strong>{{ entry.title }}</strong>
            <span class="wl-removed-hint">{{ entry.reservations.map((r) => r.guestName).join(', ') }} · {{ t('wlRemovedHint') }}</span>
          </div>
          <template v-for="r in entry.reservations" :key="r.id">
            <button v-if="r.isMine" type="button" class="wl-mini-btn is-danger" data-testid="wl-removed-unbook" @click="emit('unbook', entry.id, r.id)">
              {{ t('wlUnbook') }}
            </button>
          </template>
        </article>
      </section>
    </main>

    <WishlistItemModal
      v-if="modal?.kind === 'item'"
      ref="itemModal"
      :mode="modal.itemId ? 'edit' : 'create'"
      :item="editing ?? undefined"
      :default-priority="modal.initialPriority"
      :busy="busy"
      :resolve-image="resolveImage"
      @save="saveItem"
      @close="modal = null"
    />
    <WishlistHeaderModal
      v-if="modal?.kind === 'header'"
      :title="title"
      :event-date="eventDate"
      :description="description"
      :busy="busy"
      @save="saveHeader"
      @close="modal = null"
    />
    <WishlistSpoilModal
      v-if="modal?.kind === 'spoil'"
      :item-title="titleOf(modal.itemId)"
      @cancel="modal = null"
      @status="reveal(modal.itemId, 'status')"
      @who="reveal(modal.itemId, 'who')"
    />
    <WishlistReserveModal
      v-if="modal?.kind === 'reserve'"
      :item-title="titleOf(modal.itemId)"
      :busy="busy"
      @confirm="reserve(modal.itemId, $event)"
      @close="modal = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { ArrowLeft, Check, ChevronDown, Plus, Share2, Snowflake, Undo2 } from '@lucide/vue';
import type { WishlistRevealResult, WishlistRevealScope } from '../../api/client';
import { LAYOUT, matchesMedia } from '../../composables/layoutMedia';
import { useI18n } from '../../composables/useI18n';
import { useToast } from '../../composables/useToast';
import { markUiTransition } from '../../composables/useUiTransitionLock';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { useWishlistFireShader, WISHLIST_FIRE_KEY } from '../../composables/useWishlistFireShader';
import { moveId, placeAt, stepId, type BoardItem, type WishlistRevealView } from '../../utils/wishlistBoard';
import WinterGarland from '../dashboard/WinterGarland.vue';
import WinterSnowfall from '../dashboard/WinterSnowfall.vue';
import UiAddTile from '../ui/UiAddTile.vue';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';
import WishlistBaubleIcon from './WishlistBaubleIcon.vue';
import WishlistCard from './WishlistCard.vue';
import WishlistHeaderModal from './WishlistHeaderModal.vue';
import WishlistHero from './WishlistHero.vue';
import WishlistItemModal, { type WishlistItemFormPayload } from './WishlistItemModal.vue';
import WishlistReserveModal from './WishlistReserveModal.vue';
import WishlistSpoilModal from './WishlistSpoilModal.vue';

type Filter = 'all' | 'free' | 'hot' | 'mine';
type Modal =
  | { kind: 'item'; itemId: string | null; initialPriority: 'normal' | 'high' }
  | { kind: 'header' }
  | { kind: 'spoil'; itemId: string }
  | { kind: 'reserve'; itemId: string };

/**
 * The wishlist screen both views draw: collapsible topbar + garland, glass hero,
 * filter toolbar, Variant A Masonry grid with hanging bauble WebGL fire, live
 * Pointer-Events + FLIP drag-and-drop, and modals.
 */
const props = defineProps<{
  mode: 'owner' | 'guest';
  /** Owner or editor: edit controls, add tile/buttons, reorder. */
  canEdit: boolean;
  /** Owner only: the spoil-surprise eye. */
  canReveal: boolean;
  title: string;
  eventDate: string | null;
  description: string;
  ownerName: string;
  items: BoardItem[];
  showBack: boolean;
  showShare: boolean;
  resolveImage?: (url: string) => string;
  saveItem?: (itemId: string | null, payload: WishlistItemFormPayload) => Promise<void>;
  saveHeader?: (payload: { title: string; eventDate: string | null; description: string }) => Promise<void>;
  revealItem?: (itemId: string, scope: WishlistRevealScope) => Promise<WishlistRevealResult>;
  reserveItem?: (itemId: string, payload: { guestName: string; guestNote: string | null }) => Promise<void>;
}>();

const emit = defineEmits<{
  back: [];
  share: [];
  'toggle-hot': [id: string];
  fulfill: [id: string];
  unfulfill: [id: string];
  remove: [id: string];
  reorder: [ids: string[]];
  unbook: [itemId: string, reservationId: string];
  'image-error': [id: string, url: string | null];
}>();

const { t } = useI18n();
const { winterEnabled, winterVisible, toggleWinter } = useWinterTheme();
const toast = useToast();

const pageEl = ref<HTMLElement | null>(null);
const heroWrapRef = ref<HTMLElement | null>(null);
const gridEl = ref<HTMLElement | null>(null);

const filter = ref<Filter>('all');
watch(
  () => props.mode,
  (mode) => {
    if (mode === 'owner' && (filter.value === 'free' || filter.value === 'mine')) filter.value = 'all';
  },
);

const fulfilledOpen = ref(false);
const modal = ref<Modal | null>(null);
watch(modal, () => {
  markUiTransition(280);
});
const busy = ref(false);
const reveals = ref<Record<string, WishlistRevealView>>({});
const dragId = ref('');
const dragOrder = ref<string[] | null>(null);
const itemModal = ref<{ reset: () => void } | null>(null);

// Keep items briefly visible in the "hot" filter while their 440ms pop burst plays out.
const poppingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const poppingIds = ref<Record<string, true>>({});

const fire = useWishlistFireShader({ isDragging: () => Boolean(dragId.value) });
provide(WISHLIST_FIRE_KEY, fire);

/** «Оч хочу» answers with the baubles themselves: every lit one flares up, so it is clear what the button means. */
function onHotEnter(event: PointerEvent) {
  if (event.pointerType === 'mouse' && isPointerAllowedForElement(event.currentTarget as Element, event)) {
    fire.flareAll(0.5);
  }
}

function selectFilter(id: Filter) {
  filter.value = id;
  if (id === 'hot') void nextTick(() => fire.flareAll());
}

const sorted = computed(() => [...props.items].sort((a, b) => a.order - b.order));
const removed = computed(() => (props.mode === 'guest' ? sorted.value.filter((i) => i.removedByOwner) : []));
const live = computed(() => sorted.value.filter((i) => !i.removedByOwner));
const active = computed(() => live.value.filter((i) => !i.fulfilled));
const done = computed(() => live.value.filter((i) => i.fulfilled));
const activeIds = computed(() => active.value.map((i) => i.id));

const isFree = (i: BoardItem) => i.allowMultiple || i.reservations.length === 0;
const isMine = (i: BoardItem) => i.reservations.some((r) => r.isMine);

const chips = computed(() => {
  const list: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'all', label: t('wlFilterAll'), count: active.value.length },
  ];
  if (props.mode === 'guest') {
    list.push({ id: 'free', label: t('wlFilterFree'), count: active.value.filter(isFree).length });
  }
  list.push({
    id: 'hot',
    label: t('wlFilterHot'),
    count: active.value.filter((i) => i.priority === 'high').length,
  });
  if (props.mode === 'guest') {
    list.push({ id: 'mine', label: t('wlFilterMine'), count: active.value.filter(isMine).length });
  }
  return list;
});

const visible = computed(() => {
  if (filter.value === 'free') return active.value.filter(isFree);
  if (filter.value === 'hot') {
    return active.value.filter((i) => i.priority === 'high' || Boolean(poppingIds.value[i.id]));
  }
  if (filter.value === 'mine') return active.value.filter(isMine);
  return active.value;
});

// An order only makes sense over the whole list, not over a filtered slice.
const reorderable = computed(() => props.canEdit && filter.value === 'all' && active.value.length > 1);

const orderedVisible = computed(() => {
  const list = visible.value;
  const liveOrder = dragOrder.value;
  if (!liveOrder || !reorderable.value) return list;
  const byId = new Map(list.map((i) => [i.id, i]));
  const result: BoardItem[] = [];
  for (const id of liveOrder) {
    const found = byId.get(id);
    if (found) {
      result.push(found);
      byId.delete(id);
    }
  }
  for (const leftover of byId.values()) result.push(leftover);
  return result;
});

const emptyText = computed(() => {
  if (filter.value === 'hot' && props.canEdit) return t('wlFilterEmptyHot');
  if (filter.value !== 'all') return t('wlFilterEmpty');
  return props.canEdit ? t('wlEmptyOwner') : t('wlEmptyGuest');
});

const imageOf = (i: BoardItem) =>
  i.imageUrl ? (props.resolveImage ? props.resolveImage(i.imageUrl) : i.imageUrl) : '';
const titleOf = (id: string) => props.items.find((i) => i.id === id)?.title ?? '';
const editing = computed(() => {
  const open = modal.value;
  const target = open?.kind === 'item' && open.itemId ? props.items.find((i) => i.id === open.itemId) : null;
  return target
    ? {
        title: target.title,
        description: target.description,
        url: target.url,
        imageUrl: target.imageUrl,
        priority: target.priority,
        allowMultiple: target.allowMultiple,
      }
    : null;
});

function openCreateModal() {
  modal.value = {
    kind: 'item',
    itemId: null,
    initialPriority: filter.value === 'hot' ? 'high' : 'normal',
  };
}

function onToggleHot(entry: BoardItem) {
  const nextHot = entry.priority !== 'high';
  fire.setCardHot(entry.id, nextHot, { animate: true });

  const prevTimer = poppingTimers.get(entry.id);
  if (prevTimer) {
    clearTimeout(prevTimer);
    poppingTimers.delete(entry.id);
  }

  if (!nextHot && filter.value === 'hot') {
    poppingIds.value = { ...poppingIds.value, [entry.id]: true };
    const timer = setTimeout(() => {
      poppingTimers.delete(entry.id);
      const { [entry.id]: _gone, ...rest } = poppingIds.value;
      poppingIds.value = rest;
    }, 470);
    poppingTimers.set(entry.id, timer);
  } else if (poppingIds.value[entry.id]) {
    const { [entry.id]: _gone, ...rest } = poppingIds.value;
    poppingIds.value = rest;
  }

  emit('toggle-hot', entry.id);
}

// ===== Headroom Collapsible Topbar (Garland stays pinned at top: 0) =====
const isAtTop = ref(true);
const isTopbarCollapsed = ref(false);
let lastScrollY = 0;
let scrollTurnY = 0;
let scrollDir = 0;

function onPageScroll() {
  const scroller = pageEl.value;
  if (!scroller) return;
  const y = Math.max(0, scroller.scrollTop);
  const dy = y - lastScrollY;
  if (dy > 0.5 && scrollDir !== 1) {
    scrollDir = 1;
    scrollTurnY = lastScrollY;
  } else if (dy < -0.5 && scrollDir !== -1) {
    scrollDir = -1;
    scrollTurnY = lastScrollY;
  }

  const heroEl = heroWrapRef.value;
  const heroBottom = heroEl ? heroEl.offsetTop + heroEl.offsetHeight - 56 : 160;
  isAtTop.value = y < heroBottom;

  if (y <= 14) {
    isTopbarCollapsed.value = false;
  } else if (scrollDir === 1 && y > 18 && y - scrollTurnY > 6) {
    isTopbarCollapsed.value = true;
  } else if (scrollDir === -1 && scrollTurnY - y > 16) {
    isTopbarCollapsed.value = false;
  }
  lastScrollY = y;
}

// ===== Variant A Masonry (ResizeObserver row spans) =====
/** `grid-auto-rows` of `.wl-grid`. */
const MASONRY_ROW_PX = 8;
let slotResizeObserver: ResizeObserver | null = null;
let masonryRaf: number | null = null;

function recomputeMasonrySpans() {
  const grid = gridEl.value;
  if (!grid) return;
  const isMobile = matchesMedia(LAYOUT.canvasCompact);
  const slots = Array.from(grid.querySelectorAll<HTMLElement>('.wl-slot'));
  if (isMobile) {
    for (const slot of slots) {
      slot.style.gridRowEnd = '';
      slot.style.minHeight = '';
    }
    return;
  }
  const bottomGap = 28;
  for (const slot of slots) {
    const inner = slot.firstElementChild as HTMLElement | null;
    if (!inner) continue;
    const h = inner.getBoundingClientRect().height;
    if (h <= 0) continue;
    slot.style.minHeight = `${h + bottomGap}px`;
    const span = Math.max(12, Math.ceil((h + bottomGap) / MASONRY_ROW_PX));
    slot.style.gridRowEnd = `span ${span}`;
  }
}

function scheduleMasonryRecompute() {
  if (typeof requestAnimationFrame !== 'function') {
    recomputeMasonrySpans();
    return;
  }
  if (masonryRaf !== null) cancelAnimationFrame(masonryRaf);
  masonryRaf = requestAnimationFrame(() => {
    masonryRaf = null;
    recomputeMasonrySpans();
  });
}

function syncObservedSlots() {
  if (typeof ResizeObserver === 'undefined') return;
  if (!slotResizeObserver) {
    slotResizeObserver = new ResizeObserver(() => {
      recomputeMasonrySpans();
    });
  }
  slotResizeObserver.disconnect();
  const grid = gridEl.value;
  if (!grid) return;
  const slots = grid.querySelectorAll<HTMLElement>('.wl-slot');
  slots.forEach((slot) => {
    const inner = slot.firstElementChild;
    if (inner) slotResizeObserver!.observe(inner);
  });
  scheduleMasonryRecompute();
}

function captureSlotRects(): Map<string, DOMRect> {
  const map = new Map<string, DOMRect>();
  const grid = gridEl.value;
  if (!grid) return map;
  grid.querySelectorAll<HTMLElement>('.wl-slot[data-slot-id]').forEach((el) => {
    const id = el.dataset.slotId;
    if (id) map.set(id, el.getBoundingClientRect());
  });
  return map;
}

const flips = new Map<HTMLElement, Animation>();

function playFlip(prevRects: Map<string, DOMRect>) {
  const grid = gridEl.value;
  if (!grid) return;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  // A glide that is still running shifts the slot: drop it before measuring, or the tile jumps.
  flips.forEach((flip) => flip.cancel());
  flips.clear();
  grid.querySelectorAll<HTMLElement>('.wl-slot[data-slot-id]').forEach((el) => {
    const id = el.dataset.slotId;
    if (!id) return;
    const before = prevRects.get(id);
    if (!before) return;
    const after = el.getBoundingClientRect();
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    if (typeof el.animate === 'function') {
      const flip = el.animate(
        [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
        { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
      );
      flips.set(el, flip);
      flip.onfinish = () => {
        if (flips.get(el) === flip) flips.delete(el);
      };
    }
  });
}

// ===== Keyboard Alt+Arrow Reorder with FLIP =====
async function onCardMove(itemId: string, dir: -1 | 1) {
  const next = stepId(activeIds.value, itemId, dir);
  if (next.join() === activeIds.value.join()) return;
  const prevRects = captureSlotRects();
  emit('reorder', next);
  await nextTick();
  recomputeMasonrySpans();
  playFlip(prevRects);
  const focusEl = gridEl.value?.querySelector<HTMLElement>(`.wl-card[data-item-id="${itemId}"]`);
  focusEl?.focus();
}

// ===== Live Pointer-Events + FLIP Drag-and-Drop =====
let suppressClickUntil = 0;
const shouldSuppressClick = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) < suppressClickUntil;

let activeDragCleanup: (() => void) | null = null;
/** Ends the landing of the previous tile at once, so it cannot reset the next drag. */
let settleLanding: (() => void) | null = null;
/** A finger holds a tile right now. `dragId` lives longer, until the dropped tile lands. */
let lifted = false;

/**
 * The browser may take a touch for scrolling (and send `pointercancel`) unless `touchmove` is cancelled,
 * and it only asks listeners that were there before the finger came down. So they live on the grid.
 */
const touchGuards = {
  touchmove: (e: TouchEvent) => {
    if (lifted && e.cancelable) e.preventDefault();
  },
  contextmenu: (e: MouseEvent) => {
    if (lifted) e.preventDefault();
  },
};

const EDGE_TOP_PX = 76;
const EDGE_BOTTOM_PX = 64;
const EDGE_MIN_SPEED = 240;
const EDGE_MAX_SPEED = 1000;

/** Signed auto-scroll speed (px/s); a tile picked up inside an edge band waits until it is moved towards the edge. */
function edgeSpeed(y: number, startY: number): number {
  const over = y < startY - 8 ? y - EDGE_TOP_PX : 0;
  const under = y > startY + 8 ? y - (window.innerHeight - EDGE_BOTTOM_PX) : 0;
  const ramp = (depth: number, band: number) => EDGE_MIN_SPEED + Math.min(1, depth / band) * (EDGE_MAX_SPEED - EDGE_MIN_SPEED);
  if (over < 0) return -ramp(-over, EDGE_TOP_PX);
  if (under > 0) return ramp(under, EDGE_BOTTOM_PX);
  return 0;
}

/** The place in the list for a tile held at this point of the window. */
function indexAtPoint(order: readonly string[], itemId: string, clientX: number, clientY: number): number {
  const grid = gridEl.value;
  const from = order.indexOf(itemId);
  if (!grid) return from;
  const slots = new Map(
    Array.from(grid.querySelectorAll<HTMLElement>('.wl-slot[data-slot-id]'), (el) => [el.dataset.slotId, el] as const),
  );
  const style = getComputedStyle(grid);
  const rowGap = parseFloat(style.rowGap) || 0;
  const tiles = order.map((id) => {
    const slot = slots.get(id);
    const span = /span (\d+)/.exec(slot?.style.gridRowEnd ?? '');
    return {
      id,
      slot: span ? Number(span[1]) * MASONRY_ROW_PX : (slot?.offsetHeight ?? 0) + rowGap,
      card: (slot?.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0,
    };
  });
  const box = grid.getBoundingClientRect();
  return placeAt(tiles, itemId, clientX - box.left, clientY - box.top, {
    columns: style.gridTemplateColumns.split(' ').filter(Boolean).length || 1,
    columnWidth: slots.get(itemId)?.offsetWidth ?? 0,
    columnGap: parseFloat(style.columnGap) || 0,
  });
}

function onCardPointerDown(e: PointerEvent, card: HTMLElement, itemId: string) {
  if (!reorderable.value || e.isPrimary === false) return;
  const isTouch = e.pointerType === 'touch';
  const startX = e.clientX;
  const startY = e.clientY;
  const pointerId = e.pointerId;
  let started = false;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let scrollRaf: number | null = null;
  let scrolledAt = 0;
  let proxy: HTMLElement | null = null;
  let offsetX = 0;
  let offsetY = 0;
  let lastX = startX;
  let lastY = startY;

  const beginDrag = () => {
    if (started) return;
    started = true;
    lifted = true;
    settleLanding?.();
    if (isTouch && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(12);
    }

    const rect = card.getBoundingClientRect();
    offsetX = startX - rect.left;
    offsetY = startY - rect.top;

    proxy = document.createElement('div');
    proxy.className = 'wl-drag-proxy';
    proxy.style.width = `${rect.width}px`;
    const clone = card.cloneNode(true) as HTMLElement;
    clone.removeAttribute('data-winter-snowdrift');
    clone.querySelectorAll('[data-winter-snowdrift]').forEach((el) => el.removeAttribute('data-winter-snowdrift'));
    const srcCanvases = card.querySelectorAll('canvas');
    const dstCanvases = clone.querySelectorAll('canvas');
    srcCanvases.forEach((sc, idx) => {
      const dc = dstCanvases[idx];
      if (dc && sc.width > 0 && sc.height > 0) {
        dc.width = sc.width;
        dc.height = sc.height;
        const dctx = dc.getContext('2d');
        dctx?.drawImage(sc, 0, 0);
      }
    });
    proxy.appendChild(clone);
    document.body.appendChild(proxy);
    proxy.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;

    dragId.value = itemId;
    dragOrder.value = activeIds.value.slice();
    document.body.classList.add('wl-reordering');
    window.getSelection?.()?.removeAllRanges();
  };

  if (isTouch) {
    holdTimer = setTimeout(beginDrag, 320);
  }

  const updatePlace = () => {
    const currentOrder = dragOrder.value ?? activeIds.value;
    const targetId = currentOrder[indexAtPoint(currentOrder, itemId, lastX, lastY)];
    if (!targetId || targetId === itemId) return;

    const prevRects = captureSlotRects();
    dragOrder.value = moveId(currentOrder, itemId, targetId);
    void nextTick().then(() => {
      recomputeMasonrySpans();
      playFlip(prevRects);
    });
  };

  // The list keeps scrolling while the tile rests at an edge, not only while it moves.
  const scrollStep = (now: number) => {
    scrollRaf = null;
    const scroller = pageEl.value;
    const speed = started ? edgeSpeed(lastY, startY) : 0;
    if (!scroller || !speed) return;
    const before = scroller.scrollTop;
    // A frame may be stamped earlier than the event that asked for it.
    const elapsed = Math.min(50, Math.max(0, now - scrolledAt));
    scroller.scrollTop = before + (speed * elapsed) / 1000;
    scrolledAt = now;
    if (scroller.scrollTop !== before) updatePlace();
    scrollRaf = requestAnimationFrame(scrollStep);
  };

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
    if (!started) {
      if (isTouch && dist > 9) {
        cleanup();
        return;
      }
      if (!isTouch && dist > 5) {
        beginDrag();
      } else {
        return;
      }
    }

    ev.preventDefault();
    if (!proxy) return;
    lastX = ev.clientX;
    lastY = ev.clientY;
    proxy.style.transform = `translate3d(${lastX - offsetX}px, ${lastY - offsetY}px, 0)`;
    updatePlace();
    if (scrollRaf === null && edgeSpeed(lastY, startY)) {
      scrolledAt = performance.now();
      scrollRaf = requestAnimationFrame(scrollStep);
    }
  };

  const suppressClick = () => {
    suppressClickUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 260;
  };

  const finishDrag = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    cleanup();
    if (!started) return;
    suppressClick();
    const finalOrder = dragOrder.value;
    const currentProxy = proxy;
    proxy = null;
    const grid = gridEl.value;
    const destSlot = grid?.querySelector<HTMLElement>(`.wl-slot[data-slot-id="${itemId}"]`) ?? null;

    if (finalOrder && finalOrder.join() !== activeIds.value.join()) {
      emit('reorder', finalOrder);
    }

    const landed = () => {
      if (settleLanding === landed) settleLanding = null;
      currentProxy?.remove();
      dragId.value = '';
      dragOrder.value = null;
    };
    const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (!currentProxy || !grid || !destSlot || reduced || typeof currentProxy.animate !== 'function') {
      landed();
      return;
    }
    // The slot itself may still be gliding: its offsets already tell where it will stop.
    const box = grid.getBoundingClientRect();
    settleLanding = landed;
    currentProxy.classList.add('is-landing');
    currentProxy.animate(
      [
        { transform: currentProxy.style.transform },
        { transform: `translate3d(${box.left + destSlot.offsetLeft}px, ${box.top + destSlot.offsetTop}px, 0)` },
      ],
      { duration: 190, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' },
    ).onfinish = () => {
      if (settleLanding === landed) landed();
    };
  };

  const cleanup = () => {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (scrollRaf !== null) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = null;
    }
    lifted = false;
    document.body.classList.remove('wl-reordering');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finishDrag);
    window.removeEventListener('pointercancel', onCancel);
    if (activeDragCleanup === abortDrag) activeDragCleanup = null;
  };

  const abortDrag = () => {
    cleanup();
    if (!started) return;
    suppressClick();
    proxy?.remove();
    proxy = null;
    dragId.value = '';
    dragOrder.value = null;
  };

  // The system took the gesture away: nobody dropped the tile, so the old order stays.
  const onCancel = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) abortDrag();
  };

  activeDragCleanup?.();
  activeDragCleanup = abortDrag;

  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', finishDrag);
  window.addEventListener('pointercancel', onCancel);
}

// ===== Modal Async Handlers =====
const fail = (cause: unknown, fallback: string) =>
  toast.show(cause instanceof Error && cause.message ? cause.message : fallback, 'error');

async function saveItem(payload: WishlistItemFormPayload, more: boolean) {
  const current = modal.value;
  if (busy.value || current?.kind !== 'item') return;
  busy.value = true;
  try {
    await props.saveItem?.(current.itemId, payload);
    if (more) itemModal.value?.reset();
    else modal.value = null;
  } catch (cause) {
    fail(cause, t('wlSaveFailed'));
  } finally {
    busy.value = false;
  }
}

async function saveHeader(payload: { title: string; eventDate: string | null; description: string }) {
  if (busy.value) return;
  busy.value = true;
  try {
    await props.saveHeader?.(payload);
    modal.value = null;
  } catch (cause) {
    fail(cause, t('wlSaveFailed'));
  } finally {
    busy.value = false;
  }
}

async function reveal(itemId: string, scope: WishlistRevealScope) {
  modal.value = null;
  try {
    const result = await props.revealItem?.(itemId, scope);
    if (!result) return;
    reveals.value = {
      ...reveals.value,
      [itemId]: {
        scope,
        reserved: result.reserved,
        count: result.count,
        reservations: (result.reservations ?? []).map((r) => ({
          guestName: r.guestName,
          guestNote: r.guestNote,
        })),
      },
    };
  } catch (cause) {
    fail(cause, t('wlRevealFailed'));
  }
}

function hideReveal(itemId: string) {
  const { [itemId]: _gone, ...rest } = reveals.value;
  reveals.value = rest;
}

async function reserve(itemId: string, payload: { guestName: string; guestNote: string | null }) {
  if (busy.value) return;
  busy.value = true;
  try {
    await props.reserveItem?.(itemId, payload);
    modal.value = null;
  } catch (cause) {
    fail(cause, t('wlActionFailed'));
  } finally {
    busy.value = false;
  }
}

function onWindowResize() {
  scheduleMasonryRecompute();
}

watch(
  [() => orderedVisible.value.map((i) => i.id).join(','), () => props.canEdit, () => Object.keys(reveals.value).join(',')],
  () => {
    syncObservedSlots();
  },
  { flush: 'post' },
);

onMounted(() => {
  syncObservedSlots();
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onWindowResize, { passive: true });
  }
});

onBeforeUnmount(() => {
  activeDragCleanup?.();
  settleLanding?.();
  if (masonryRaf !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(masonryRaf);
    masonryRaf = null;
  }
  slotResizeObserver?.disconnect();
  slotResizeObserver = null;
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', onWindowResize);
  }
  for (const timer of poppingTimers.values()) clearTimeout(timer);
  poppingTimers.clear();
});
</script>

<style scoped>
.wl-svg-defs {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
}

.wl-winter .wl-snow {
  position: fixed;
}

/* Keep the content above the fixed snow without changing the page scroll container. */
.wl-winter .wl-shell {
  position: relative;
}

.wl-winter-toggle[aria-pressed='true'] {
  color: var(--ui-glass-accent-text);
  border-color: var(--ui-glass-accent-border);
}

@media print {
  .wl-garland-host,
  .wl-winter-toggle {
    display: none;
  }
}
</style>
