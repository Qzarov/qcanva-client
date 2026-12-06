<template>
  <div v-if="loading" class="wl-page"><div class="wl-state"><span class="wl-spinner" aria-hidden="true"></span><p>{{ t('wlLoading') }}</p></div></div>
  <div v-else-if="error || !snapshot" class="wl-page"><div class="wl-state" role="alert"><h1>{{ error || t('wlLoadFailed') }}</h1><button type="button" class="wl-btn" @click="router.push(backTarget.to)">{{ backTarget.label }}</button></div></div>
  <template v-else>
    <WishlistBoard
      :mode="snapshot.viewerMode"
      :can-edit="canEdit"
      :can-reveal="isOwner"
      :title="title"
      :event-date="eventDate"
      :description="description"
      :owner-name="snapshot.ownerName"
      :items="items"
      show-back
      :show-share="canEdit"
      :resolve-image="resolveImage"
      :save-item="saveItem"
      :save-header="saveHeader"
      :reveal-item="revealItem"
      :reserve-item="guest.reserveItem"
      @back="router.push(backTarget.to)"
      @share="shareOpen = true"
      @toggle-hot="toggleHot"
      @fulfill="setFulfilled($event, true)"
      @unfulfill="setFulfilled($event, false)"
      @remove="removeItem"
      @reorder="reorder"
      @unbook="guest.unbook"
      @image-error="(id, url) => handleImageError(id, url)"
    />
    <WishlistShareModal v-if="shareOpen" :template-id="templateId" :title="title" :role="snapshot.role" @close="shareOpen = false" />
  </template>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { wishlists, type WishlistRevealScope, type WishlistSnapshot } from '../api/client';
import { resolveResourceImageUrl } from '../canvas/imageUrls';
import WishlistBoard from '../components/wishlist/WishlistBoard.vue';
import type { WishlistItemFormPayload } from '../components/wishlist/WishlistItemModal.vue';
import WishlistShareModal from '../components/wishlist/WishlistShareModal.vue';
import { confirmDialog } from '../composables/appDialog';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import { useI18n } from '../composables/useI18n';
import { useResourceBackTarget } from '../composables/useResourceBackTarget';
import { useResourceImageTokens } from '../composables/useResourceImageTokens';
import { useToast } from '../composables/useToast';
import { useWishlistClaims } from '../composables/useWishlistClaims';
import { useWishlistGuestActions } from '../composables/useWishlistGuestActions';
import { toBoardItems, type BoardItem } from '../utils/wishlistBoard';

/**
 * `/templates/:id` for a wishlist. Owner and editor get the blind owner board (the
 * hub never sends them who reserved what); a reader gets the guest board and books
 * through the in-app routes. Optimistic where safe: the 🔥 toggle, fulfilled and
 * order change at once and roll back (field by field) with a toast on failure.
 */
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const toast = useToast();
const { backTarget } = useResourceBackTarget();

const templateId = computed(() => String(route.params.id));
const snapshot = ref<WishlistSnapshot | null>(null);
const items = ref<BoardItem[]>([]);
const title = ref('');
const eventDate = ref<string | null>(null);
const description = ref('');
const loading = ref(true);
const error = ref('');
const shareOpen = ref(false);
let loadSequence = 0;

const claims = useWishlistClaims(templateId);
const { imageToken, setImageToken, handleImageError } = useResourceImageTokens({
  resourceType: 'interactive-template',
  getResourceId: () => templateId.value,
});
useDocumentTitle(title);

const isOwner = computed(() => snapshot.value?.role === 'owner');
const canEdit = computed(() => snapshot.value?.viewerMode === 'owner');
const resolveImage = (url: string) => resolveResourceImageUrl(url, 'interactive-template', templateId.value, imageToken.value);

async function load(silent = false) {
  const sequence = ++loadSequence;
  const id = templateId.value;
  if (!silent) { loading.value = true; error.value = ''; }
  try {
    const result = await wishlists.get(id, claims.getClaims().map((c) => c.claimToken));
    if (sequence !== loadSequence) return;
    snapshot.value = result;
    items.value = toBoardItems(result.items);
    title.value = result.title;
    eventDate.value = result.eventDate;
    description.value = result.description;
    setImageToken(result.imageToken, result.imageTokenExpiresAt);
  } catch (cause) {
    if (sequence !== loadSequence) return;
    if (silent) toast.show(cause instanceof Error && cause.message ? cause.message : t('wlLoadFailed'), 'error');
    else error.value = cause instanceof Error && cause.message ? cause.message : t('wlLoadFailed');
  } finally {
    if (sequence === loadSequence) loading.value = false;
  }
}
watch(templateId, () => { snapshot.value = null; void load(); }, { immediate: true });

const guest = useWishlistGuestActions({
  claims,
  reserve: (itemId, payload) => wishlists.reserveInternal(templateId.value, itemId, payload),
  cancel: (reservationId, claimToken) => wishlists.cancelInternal(templateId.value, reservationId, claimToken),
  reload: () => load(true),
});

const patchItem = (id: string, patch: Partial<BoardItem>) => {
  items.value = items.value.map((item) => (item.id === id ? { ...item, ...patch } : item));
};
const failToast = (cause: unknown) => toast.show(cause instanceof Error && cause.message ? cause.message : t('wlActionFailed'), 'error');

async function toggleHot(id: string) {
  const current = items.value.find((i) => i.id === id);
  if (!current) return;
  const before = current.priority;
  const next = before === 'high' ? 'normal' : 'high';
  patchItem(id, { priority: next });
  try {
    await wishlists.updateItem(templateId.value, id, { priority: next });
  } catch (cause) {
    patchItem(id, { priority: before });
    failToast(cause);
  }
}

async function setFulfilled(id: string, fulfilled: boolean) {
  patchItem(id, { fulfilled });
  try {
    await wishlists.updateItem(templateId.value, id, { fulfilled });
  } catch (cause) {
    patchItem(id, { fulfilled: !fulfilled });
    failToast(cause);
  }
}

async function removeItem(id: string) {
  const target = items.value.find((i) => i.id === id);
  if (!target) return;
  const confirmed = await confirmDialog({
    title: t('wlDeleteTitle'), message: `${target.title}. ${t('wlDeleteMessage')}`, confirmLabel: t('wlDelete'), danger: true,
  });
  if (!confirmed) return;
  try {
    await wishlists.deleteItem(templateId.value, id);
    items.value = items.value.filter((i) => i.id !== id);
  } catch (cause) {
    failToast(cause);
  }
}

async function reorder(ids: string[]) {
  const before = new Map(items.value.map((i) => [i.id, i.order]));
  items.value = items.value.map((i) => (ids.includes(i.id) ? { ...i, order: ids.indexOf(i.id) } : i));
  try {
    await wishlists.reorder(templateId.value, ids);
  } catch (cause) {
    items.value = items.value.map((i) => ({ ...i, order: before.get(i.id) ?? i.order }));
    failToast(cause);
  }
}

async function saveItem(itemId: string | null, payload: WishlistItemFormPayload) {
  if (itemId) {
    const saved = await wishlists.updateItem(templateId.value, itemId, payload);
    items.value = items.value.map((i) => (i.id === itemId ? { ...i, ...toBoardItems([saved])[0], reservations: i.reservations } : i));
  } else {
    const saved = await wishlists.addItem(templateId.value, payload);
    items.value = [...items.value, ...toBoardItems([saved])];
  }
}

async function saveHeader(payload: { title: string; eventDate: string | null; description: string }) {
  await wishlists.updateSettings(templateId.value, payload);
  title.value = payload.title;
  eventDate.value = payload.eventDate;
  description.value = payload.description;
}

const revealItem = (itemId: string, scope: WishlistRevealScope) => wishlists.reveal(templateId.value, itemId, scope);
</script>
