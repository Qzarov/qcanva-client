<template>
  <div class="wl-page" :class="{ 'has-fab': canEdit, 'wl-winter': winterVisible }">
    <WinterSnowfall v-if="winterVisible" class="wl-snow" editor />
    <header class="wl-topbar">
      <button v-if="showBack" type="button" class="wl-tool-btn" data-testid="wl-back" :aria-label="t('wlBack')" :title="t('wlBack')" @click="emit('back')">
        <ArrowLeft :size="18" aria-hidden="true" />
      </button>
      <span class="wl-topbar-title" data-testid="wl-topbar-title" :title="title">{{ title }}</span>
      <button
        type="button" class="wl-tool-btn wl-winter-toggle" data-testid="wl-winter-toggle"
        :aria-label="t('winterTheme')" :title="t('winterTheme')" :aria-pressed="winterEnabled"
        @click="toggleWinter"
      >
        <Snowflake :size="18" aria-hidden="true" />
      </button>
      <button v-if="showShare" type="button" class="wl-tool-btn" data-testid="wl-share" :aria-label="t('wlShareBtn')" :title="t('wlShareBtn')" @click="emit('share')">
        <Share2 :size="18" aria-hidden="true" />
      </button>
      <WinterGarland v-if="winterVisible" class="wl-garland" header />
    </header>

    <main class="wl-shell">
      <slot name="banner" />
      <WishlistHero
        :title="title" :event-date="eventDate" :description="description" :item-count="active.length"
        :mode="mode" :owner-name="ownerName" :can-edit="canEdit" @edit="modal = { kind: 'header' }"
      />

      <div class="wl-chips" role="group" :aria-label="t('wlFilterAria')">
        <button
          v-for="chip in chips" :key="chip.id" type="button" class="wl-chip" :class="{ 'is-active': filter === chip.id }"
          :data-filter="chip.id" :aria-pressed="filter === chip.id" @click="filter = chip.id"
        >{{ chip.label }} <span class="wl-chip-count">{{ chip.count }}</span></button>
      </div>

      <div v-if="visible.length" class="wl-grid">
        <WishlistCard
          v-for="(entry, index) in visible"
          :key="entry.id"
          :item="entry"
          :mode="mode"
          :can-edit="canEdit"
          :can-reveal="canReveal"
          :image-src="imageOf(entry)"
          :reveal="reveals[entry.id] ?? null"
          :reorderable="reorderable"
          :first="index === 0"
          :last="index === visible.length - 1"
          :dragging="dragId === entry.id"
          @toggle-hot="emit('toggle-hot', entry.id)"
          @spoil="modal = { kind: 'spoil', itemId: entry.id }"
          @edit="modal = { kind: 'item', itemId: entry.id }"
          @fulfill="emit('fulfill', entry.id)"
          @remove="emit('remove', entry.id)"
          @move="emit('reorder', stepId(activeIds, entry.id, $event))"
          @book="modal = { kind: 'reserve', itemId: entry.id }"
          @unbook="emit('unbook', entry.id, $event)"
          @hide-reveal="hideReveal(entry.id)"
          @image-error="emit('image-error', entry.id, entry.imageUrl)"
          @drag-start="dragId = entry.id"
          @drop="dropOn(entry.id)"
          @drag-end="dragId = ''"
        />
      </div>
      <p v-else class="wl-empty" data-testid="wl-empty">{{ emptyText }}</p>

      <section class="wl-section">
        <button type="button" class="wl-section-toggle" data-testid="wl-fulfilled-toggle" :aria-expanded="fulfilledOpen" @click="fulfilledOpen = !fulfilledOpen">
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
            <button v-if="r.isMine" type="button" class="wl-mini-btn is-danger" data-testid="wl-removed-unbook" @click="emit('unbook', entry.id, r.id)">{{ t('wlUnbook') }}</button>
          </template>
        </article>
      </section>
    </main>

    <!-- Stays mounted under an open modal (UiModal sits above it) so focus can return to it on close. -->
    <button v-if="canEdit" type="button" class="fab-create" data-testid="wl-fab" :aria-label="t('wlAddWish')" :title="t('wlAddWish')" @click="modal = { kind: 'item', itemId: null }">
      <Plus :size="24" aria-hidden="true" />
    </button>

    <WishlistItemModal
      v-if="modal?.kind === 'item'"
      ref="itemModal"
      :mode="modal.itemId ? 'edit' : 'create'"
      :item="editing ?? undefined"
      :busy="busy"
      :resolve-image="resolveImage"
      @save="saveItem"
      @close="modal = null"
    />
    <WishlistHeaderModal
      v-if="modal?.kind === 'header'"
      :title="title" :event-date="eventDate" :description="description" :busy="busy"
      @save="saveHeader" @close="modal = null"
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
      :item-title="titleOf(modal.itemId)" :busy="busy" @confirm="reserve(modal.itemId, $event)" @close="modal = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowLeft, Check, ChevronDown, Plus, Share2, Snowflake, Undo2 } from '@lucide/vue';
import type { WishlistRevealResult, WishlistRevealScope } from '../../api/client';
import { useFrostShake } from '../../composables/useFrostShake';
import { useWinterTheme } from '../../composables/useWinterTheme';
import WinterGarland from '../dashboard/WinterGarland.vue';
import WinterSnowfall from '../dashboard/WinterSnowfall.vue';
import '../dashboard/winter-frost.css';
import { useI18n } from '../../composables/useI18n';
import { useToast } from '../../composables/useToast';
import { moveId, stepId, type BoardItem, type WishlistRevealView } from '../../utils/wishlistBoard';
import WishlistCard from './WishlistCard.vue';
import WishlistHeaderModal from './WishlistHeaderModal.vue';
import WishlistHero from './WishlistHero.vue';
import WishlistItemModal, { type WishlistItemFormPayload } from './WishlistItemModal.vue';
import WishlistReserveModal from './WishlistReserveModal.vue';
import WishlistSpoilModal from './WishlistSpoilModal.vue';

type Filter = 'all' | 'free' | 'hot' | 'mine';
type Modal =
  | { kind: 'item'; itemId: string | null }
  | { kind: 'header' }
  | { kind: 'spoil'; itemId: string }
  | { kind: 'reserve'; itemId: string };

/**
 * The wishlist screen both views draw: topbar, hero, filters, cards, sections and
 * the modals. It holds only UI state (filter, open modal, reveal boxes, drag);
 * the data and every API call stay with the view, which passes async handlers
 * for the flows that must keep a modal open on failure and listens to the rest.
 */
const props = defineProps<{
  mode: 'owner' | 'guest';
  /** Owner or editor: edit controls, FAB, reorder. */
  canEdit: boolean;
  /** Owner only: the «Спалить сюрприз» eye. */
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
  back: []; share: [];
  'toggle-hot': [id: string]; fulfill: [id: string]; unfulfill: [id: string]; remove: [id: string];
  reorder: [ids: string[]]; unbook: [itemId: string, reservationId: string];
  'image-error': [id: string, url: string | null];
}>();
const { t } = useI18n();
const { winterEnabled, winterVisible, toggleWinter } = useWinterTheme();
useFrostShake();
const toast = useToast();

const filter = ref<Filter>('all');
watch(() => props.mode, (mode) => {
  if (mode === 'owner' && (filter.value === 'free' || filter.value === 'mine')) filter.value = 'all';
});
const fulfilledOpen = ref(false);
const modal = ref<Modal | null>(null);
const busy = ref(false);
const reveals = ref<Record<string, WishlistRevealView>>({});
const dragId = ref('');
const itemModal = ref<{ reset: () => void } | null>(null);

const sorted = computed(() => [...props.items].sort((a, b) => a.order - b.order));
const removed = computed(() => (props.mode === 'guest' ? sorted.value.filter((i) => i.removedByOwner) : []));
const live = computed(() => sorted.value.filter((i) => !i.removedByOwner));
const active = computed(() => live.value.filter((i) => !i.fulfilled));
const done = computed(() => live.value.filter((i) => i.fulfilled));
const activeIds = computed(() => active.value.map((i) => i.id));

const isFree = (i: BoardItem) => i.allowMultiple || i.reservations.length === 0;
const isMine = (i: BoardItem) => i.reservations.some((r) => r.isMine);
const chips = computed(() => {
  const list: Array<{ id: Filter; label: string; count: number }> = [{ id: 'all', label: t('wlFilterAll'), count: active.value.length }];
  if (props.mode === 'guest') list.push({ id: 'free', label: t('wlFilterFree'), count: active.value.filter(isFree).length });
  list.push({ id: 'hot', label: t('wlFilterHot'), count: active.value.filter((i) => i.priority === 'high').length });
  if (props.mode === 'guest') list.push({ id: 'mine', label: t('wlFilterMine'), count: active.value.filter(isMine).length });
  return list;
});
const visible = computed(() => {
  if (filter.value === 'free') return active.value.filter(isFree);
  if (filter.value === 'hot') return active.value.filter((i) => i.priority === 'high');
  if (filter.value === 'mine') return active.value.filter(isMine);
  return active.value;
});
const emptyText = computed(() => {
  if (filter.value !== 'all') return t('wlFilterEmpty');
  return props.canEdit ? t('wlEmptyOwner') : t('wlEmptyGuest');
});
// An order only makes sense over the whole list, not over a filtered slice.
const reorderable = computed(() => props.canEdit && filter.value === 'all' && active.value.length > 1);

const imageOf = (i: BoardItem) => (i.imageUrl ? (props.resolveImage ? props.resolveImage(i.imageUrl) : i.imageUrl) : '');
const titleOf = (id: string) => props.items.find((i) => i.id === id)?.title ?? '';
const editing = computed(() => {
  const open = modal.value;
  const target = open?.kind === 'item' && open.itemId ? props.items.find((i) => i.id === open.itemId) : null;
  return target ? { title: target.title, description: target.description, url: target.url, imageUrl: target.imageUrl, priority: target.priority, allowMultiple: target.allowMultiple } : null;
});

const fail = (cause: unknown, fallback: string) => toast.show(cause instanceof Error && cause.message ? cause.message : fallback, 'error');

async function saveItem(payload: WishlistItemFormPayload, more: boolean) {
  const current = modal.value;
  if (busy.value || current?.kind !== 'item') return;
  busy.value = true;
  try {
    await props.saveItem?.(current.itemId, payload);
    if (more) itemModal.value?.reset();
    else modal.value = null;
  } catch (cause) {
    // The modal stays open with everything the user typed.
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
        scope, reserved: result.reserved, count: result.count,
        reservations: (result.reservations ?? []).map((r) => ({ guestName: r.guestName, guestNote: r.guestNote })),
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

function dropOn(targetId: string) {
  const id = dragId.value;
  dragId.value = '';
  if (!id || id === targetId) return;
  const next = moveId(activeIds.value, id, targetId);
  if (next.join() !== activeIds.value.join()) emit('reorder', next);
}
</script>

<style scoped>
.wl-winter .wl-snow {
  position: fixed;
}

/* Keep the content above the fixed snow without changing the page scroll container. */
.wl-winter .wl-shell {
  position: relative;
}

.wl-winter-toggle[aria-pressed='true'] {
  color: var(--ui-brand);
  border-color: color-mix(in srgb, var(--ui-brand) 45%, var(--ui-border));
}

.wl-garland {
  position: absolute;
  inset: 100% 0 auto;
  transform: scaleY(.72);
  transform-origin: top;
}

@media (max-width: 640px), (max-height: 500px) and (orientation: landscape) {
  .wl-garland { transform: scaleY(.54); }
}

@media print {
  .wl-garland, .wl-winter-toggle { display: none; }
}
</style>
