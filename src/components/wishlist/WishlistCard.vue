<template>
  <article
    class="wl-card"
    :class="{ 'is-hot': item.priority === 'high', 'is-taken': taken, 'is-dragging': dragging }"
    data-testid="wl-card"
    :data-item-id="item.id"
    :draggable="reorderable"
    @dragstart="reorderable && emit('drag-start')"
    @dragover="reorderable && $event.preventDefault()"
    @drop.prevent="reorderable && emit('drop')"
    @dragend="emit('drag-end')"
  >
    <div v-if="imageSrc" class="wl-card-media">
      <img :src="imageSrc" :alt="item.title" loading="lazy" draggable="false" @error="emit('image-error')" />
    </div>
    <div class="wl-card-corners" :class="{ 'is-over-photo': imageSrc }">
      <div>
        <button
          v-if="canEdit"
          type="button"
          class="wl-hot-toggle"
          :class="{ 'is-on': item.priority === 'high' }"
          data-testid="wl-hot-toggle"
          :aria-pressed="item.priority === 'high'"
          :aria-label="t('wlHotToggle')"
          @click="emit('toggle-hot')"
        ><span aria-hidden="true">🔥</span><span v-if="item.priority === 'high'">{{ t('wlHotToggle') }}</span></button>
        <span v-else-if="item.priority === 'high'" class="wl-badge is-hot">🔥 {{ t('wlHotToggle') }}</span>
        <span v-else-if="!imageSrc" class="wl-badge"><Gift :size="13" aria-hidden="true" />{{ t('wlGiftPill') }}</span>
      </div>
      <div>
        <button v-if="canReveal" type="button" class="wl-spoil-eye" data-testid="wl-spoil-eye" :aria-label="t('wlSpoilEye')" :title="t('wlSpoilEye')" @click="emit('spoil')">
          <Eye :size="16" aria-hidden="true" />
        </button>
        <span v-else-if="mine" class="wl-badge is-mine"><Check :size="13" aria-hidden="true" />{{ t('wlYourBooking') }}</span>
      </div>
    </div>

    <div class="wl-card-body" :class="{ 'has-corners-above': !imageSrc }">
      <div class="wl-card-titlerow">
        <h2 class="wl-card-title">{{ item.title }}</h2>
        <span v-if="reorderable" class="wl-card-order">
          <button type="button" class="wl-order-btn" data-testid="wl-move-up" :disabled="first" :aria-label="`${t('wlMoveUp')}: ${item.title}`" @click="emit('move', -1)">
            <ChevronUp :size="16" aria-hidden="true" />
          </button>
          <button type="button" class="wl-order-btn" data-testid="wl-move-down" :disabled="last" :aria-label="`${t('wlMoveDown')}: ${item.title}`" @click="emit('move', 1)">
            <ChevronDown :size="16" aria-hidden="true" />
          </button>
        </span>
      </div>

      <div v-if="itemHref" class="wl-card-meta">
        <a class="wl-store-link" :href="itemHref" target="_blank" rel="noopener noreferrer nofollow">
          <span>{{ hostOf(itemHref) }}</span>
          <ExternalLink :size="12" aria-hidden="true" />
        </a>
      </div>
      <p v-if="item.description" class="wl-card-desc"><WishlistRichText :text="item.description" /></p>

      <div v-if="item.allowMultiple" class="wl-card-meta">
        <span class="wl-pill">{{ t('wlMultiPill') }}</span>
        <span v-if="mode === 'guest' && item.reservations.length" class="wl-pill">{{ t('wlTakingCount') }}: {{ item.reservations.length }}</span>
      </div>
      <div v-if="mode === 'guest' && item.reservations.length" class="wl-bookers">
        <span v-for="r in item.reservations" :key="r.id" class="wl-booker" :class="{ 'is-mine': r.isMine }">
          {{ r.isMine ? `${t('wlYou')} (${r.guestName})` : r.guestName }}<template v-if="r.guestNote"> · {{ r.guestNote }}</template>
        </span>
      </div>

      <div v-if="reveal" class="wl-reveal" data-testid="wl-reveal-box" role="status">
        <div class="wl-reveal-head">
          <strong>{{ reveal.scope === 'status' ? t('wlRevealStatusHead') : t('wlRevealWhoHead') }}</strong>
          <button type="button" class="wl-reveal-hide" data-testid="wl-reveal-hide" @click="emit('hide-reveal')">{{ t('wlHide') }}</button>
        </div>
        <template v-if="reveal.scope === 'status'">
          <span>{{ reveal.reserved ? `${t('wlRevealYes')} (${reveal.count})` : t('wlRevealNone') }}</span>
        </template>
        <template v-else-if="reveal.reservations.length">
          <span v-for="(r, index) in reveal.reservations" :key="index"><strong>{{ r.guestName }}</strong><template v-if="r.guestNote"> — «{{ r.guestNote }}»</template></span>
        </template>
        <span v-else>{{ t('wlRevealNone') }}</span>
      </div>

      <div v-if="canEdit || mode === 'guest'" class="wl-card-foot">
        <div v-if="canEdit" class="wl-foot-row" data-testid="wl-owner-foot">
          <button type="button" class="wl-mini-btn" data-testid="wl-edit" @click="emit('edit')"><Pencil :size="14" aria-hidden="true" /><span>{{ t('wlEdit') }}</span></button>
          <button type="button" class="wl-mini-btn" data-testid="wl-fulfil" @click="emit('fulfill')"><Check :size="14" aria-hidden="true" /><span>{{ t('wlFulfil') }}</span></button>
          <button type="button" class="wl-mini-btn is-danger" data-testid="wl-delete" @click="emit('remove')"><Trash2 :size="14" aria-hidden="true" /><span>{{ t('wlDelete') }}</span></button>
        </div>
        <div v-else class="wl-foot-row">
          <button v-if="mine" type="button" class="wl-cta is-danger" data-testid="wl-unbook" @click="emit('unbook', mine.id)">{{ t('wlUnbook') }}</button>
          <button v-else-if="taken" type="button" class="wl-cta is-muted" data-testid="wl-taken" disabled>{{ t('wlTaken') }}</button>
          <button v-else type="button" class="wl-cta" data-testid="wl-book" @click="emit('book')"><Gift :size="16" aria-hidden="true" /><span>{{ t('wlBook') }}</span></button>
        </div>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Check, ChevronDown, ChevronUp, ExternalLink, Eye, Gift, Pencil, Trash2 } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import { hostOf, safeHttpUrl, type BoardItem, type WishlistRevealView } from '../../utils/wishlistBoard';
import WishlistRichText from './WishlistRichText.vue';

/**
 * One wish. Emits only; the board owns the state (reveal box, drag order, modals).
 */
const props = defineProps<{
  item: BoardItem;
  mode: 'owner' | 'guest';
  canEdit: boolean;
  canReveal: boolean;
  imageSrc: string;
  reveal: WishlistRevealView | null;
  reorderable: boolean;
  first: boolean;
  last: boolean;
  dragging: boolean;
}>();
const emit = defineEmits<{
  'toggle-hot': []; spoil: []; edit: []; fulfill: []; remove: []; move: [dir: -1 | 1];
  book: []; unbook: [reservationId: string]; 'hide-reveal': []; 'image-error': [];
  'drag-start': []; drop: []; 'drag-end': [];
}>();
const { t } = useI18n();

const itemHref = computed(() => safeHttpUrl(props.item.url));
const mine = computed(() => props.item.reservations.find((r) => r.isMine) ?? null);
/** A single-gift wish somebody else has reserved. */
const taken = computed(() => props.mode === 'guest' && !props.item.allowMultiple && props.item.reservations.length > 0 && !mine.value);
</script>
