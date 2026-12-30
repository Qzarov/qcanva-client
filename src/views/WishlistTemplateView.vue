<template>
  <ResourceLoader v-if="loading" />
  <div v-else-if="error || !snapshot" class="wl-page"><div class="wl-state" role="alert"><h1>{{ error || t('wlLoadFailed') }}</h1><UiButton variant="subtle" @click="router.push(backTarget.to)">{{ backTarget.label }}</UiButton></div></div>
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
    >
      <template v-if="showSave" #topbar-actions>
        <SaveSharedControl :target="saveTarget" variant="wishlist" />
      </template>
    </WishlistBoard>
    <WishlistShareModal v-if="shareOpen" :template-id="templateId" :title="title" :role="snapshot.role" @close="shareOpen = false" />
  </template>
</template>

<script setup lang="ts">
import ResourceLoader from '../components/ResourceLoader.vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, wishlists, type WishlistRevealScope, type WishlistSnapshot } from '../api/client';
import { resolveResourceImageUrl } from '../canvas/imageUrls';
import UiButton from '../components/ui/UiButton.vue';
import WishlistBoard from '../components/wishlist/WishlistBoard.vue';
import type { WishlistItemFormPayload } from '../components/wishlist/WishlistItemModal.vue';
import WishlistShareModal from '../components/wishlist/WishlistShareModal.vue';
import { confirmDialog } from '../composables/appDialog';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import { useI18n } from '../composables/useI18n';
import { useResourceBackTarget } from '../composables/useResourceBackTarget';
import { useResourceImageTokens } from '../composables/useResourceImageTokens';
import { useToast } from '../composables/useToast';
import { useActiveListener, useViewActivity } from '../composables/useViewActivity';
import { useWishlistClaims } from '../composables/useWishlistClaims';
import { useWishlistGuestActions } from '../composables/useWishlistGuestActions';
import { useTab } from '../tabs/tabContext';
import { toBoardItems, type BoardItem } from '../utils/wishlistBoard';
import SaveSharedControl from '../components/sharing/SaveSharedControl.vue';
import { isSharedMountsEnabled } from '../sharing/sharedMountsFlag';
import type { SaveSharedTarget } from '../sharing/useSaveShared';

/**
 * `/templates/:id` for a wishlist. Owner and editor get the blind owner board (the
 * hub never sends them who reserved what); a reader gets the guest board and books
 * through the in-app routes. Optimistic where safe: the 🔥 toggle, fulfilled and
 * order change at once and roll back (latest-wins per item/reorder) on failure.
 */
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const toast = useToast();
const tab = useTab();
const { backTarget } = useResourceBackTarget();

const templateId = computed(() => String(route.params.id ?? ''));
const snapshot = ref<WishlistSnapshot | null>(null);
const items = ref<BoardItem[]>([]);
const title = ref('');
const eventDate = ref<string | null>(null);
const description = ref('');
const loading = ref(true);
const error = ref('');
const shareOpen = ref(false);
let loadSequence = 0;
let loadRunId = 0;
let inFlight = false;
let reloadAfter = false;
let unmounted = false;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

const hotGen = new Map<string, number>();
const hotBase = new Map<string, 'normal' | 'high'>();
const fulfilledGen = new Map<string, number>();
const fulfilledBase = new Map<string, boolean>();
let reorderGen = 0;
let reorderBase: Map<string, number> | null = null;

const claims = useWishlistClaims(templateId);
const { imageToken, setImageToken, handleImageError, reset: resetImageTokens } = useResourceImageTokens({
  resourceType: 'interactive-template',
  getResourceId: () => templateId.value,
});
useDocumentTitle(title);
watch(title, (value) => { if (value) tab.setTitle(value); }, { immediate: true });

const isOwner = computed(() => snapshot.value?.role === 'owner');
const canEdit = computed(() => snapshot.value?.viewerMode === 'owner');
const showSave = computed(() => isSharedMountsEnabled() && Boolean(snapshot.value) && !isOwner.value);
const saveTarget = computed<SaveSharedTarget | null>(() => {
  const shareToken = typeof route.query.st === 'string' ? route.query.st.trim() : '';
  if (shareToken) return { kind: 'share-token', token: shareToken, targetType: 'interactive-template', targetId: templateId.value || undefined };
  return templateId.value ? { kind: 'grant', targetType: 'interactive-template', targetId: templateId.value } : null;
});
const resolveImage = (url: string) => resolveResourceImageUrl(url, 'interactive-template', templateId.value, imageToken.value);

async function load(silent = false) {
  if (unmounted) return;
  const id = templateId.value;
  if (!id) {
    snapshot.value = null;
    items.value = [];
    loading.value = false;
    return;
  }
  if (silent && inFlight) { reloadAfter = true; return; }
  inFlight = true;
  const runId = ++loadRunId;
  const sequence = ++loadSequence;
  if (!silent) {
    reloadAfter = false;
    loading.value = true;
    error.value = '';
  }
  try {
    const result = await wishlists.get(id, claims.getClaims().map((c) => c.claimToken));
    if (unmounted || sequence !== loadSequence) return;
    snapshot.value = result;
    items.value = toBoardItems(result.items);
    title.value = result.title;
    eventDate.value = result.eventDate;
    description.value = result.description;
    error.value = '';
    setImageToken(result.imageToken, result.imageTokenExpiresAt);
  } catch (cause) {
    if (unmounted || sequence !== loadSequence) return;
    if (silent) toast.show(cause instanceof Error && cause.message ? cause.message : t('wlLoadFailed'), 'error');
    else error.value = cause instanceof Error && cause.message ? cause.message : t('wlLoadFailed');
  } finally {
    if (runId === loadRunId) {
      inFlight = false;
      loading.value = false;
      if (reloadAfter && !unmounted) { reloadAfter = false; void load(true); }
    }
  }
}

watch(templateId, () => {
  clearTimeout(refreshTimer);
  resetImageTokens();
  snapshot.value = null;
  items.value = [];
  hotGen.clear();
  hotBase.clear();
  fulfilledGen.clear();
  fulfilledBase.clear();
  reorderGen += 1;
  reorderBase = null;
  void load();
}, { immediate: true });

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    if (active.value && !unmounted) void load(true);
  }, 300);
}

let shownOnce = false;
const { active } = useViewActivity({
  onShow: () => {
    if (!shownOnce) { shownOnce = true; return; }
    scheduleRefresh();
  },
  onHide: () => {
    clearTimeout(refreshTimer);
  },
});

useActiveListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'visible') scheduleRefresh();
});

onBeforeUnmount(() => {
  unmounted = true;
  reloadAfter = false;
  reorderGen += 1;
  reorderBase = null;
  clearTimeout(refreshTimer);
});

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
  const gen = (hotGen.get(id) ?? 0) + 1;
  hotGen.set(id, gen);
  if (!hotBase.has(id)) hotBase.set(id, current.priority);
  const next = current.priority === 'high' ? 'normal' : 'high';
  patchItem(id, { priority: next });
  try {
    const saved = await wishlists.updateItem(templateId.value, id, { priority: next });
    const confirmed = saved?.priority === 'high' ? 'high' : saved?.priority === 'normal' ? 'normal' : next;
    if (hotGen.get(id) === gen) {
      hotBase.delete(id);
      patchItem(id, { priority: confirmed });
    } else if (hotBase.has(id)) {
      // A newer toggle is still in flight: its rollback must land on what the server now holds.
      hotBase.set(id, confirmed);
    }
  } catch (cause) {
    if (hotGen.get(id) === gen) {
      const base = hotBase.get(id) ?? current.priority;
      hotBase.delete(id);
      patchItem(id, { priority: base });
      failToast(cause);
    }
  }
}

async function setFulfilled(id: string, fulfilled: boolean) {
  const current = items.value.find((i) => i.id === id);
  if (!current) return;
  const gen = (fulfilledGen.get(id) ?? 0) + 1;
  fulfilledGen.set(id, gen);
  if (!fulfilledBase.has(id)) fulfilledBase.set(id, current.fulfilled);
  patchItem(id, { fulfilled });
  try {
    const saved = await wishlists.updateItem(templateId.value, id, { fulfilled });
    const confirmed = typeof saved?.fulfilled === 'boolean' ? saved.fulfilled : fulfilled;
    if (fulfilledGen.get(id) === gen) {
      fulfilledBase.delete(id);
      patchItem(id, { fulfilled: confirmed });
    } else if (fulfilledBase.has(id)) {
      fulfilledBase.set(id, confirmed);
    }
  } catch (cause) {
    if (fulfilledGen.get(id) === gen) {
      const base = fulfilledBase.get(id) ?? !fulfilled;
      fulfilledBase.delete(id);
      patchItem(id, { fulfilled: base });
      failToast(cause);
    }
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

function buildFullReorderIds(currentItems: readonly BoardItem[], requestedIds: readonly string[]): string[] {
  const liveItems = currentItems.filter((item) => !item.removedByOwner);
  const unfulfilledById = new Map(liveItems.filter((item) => !item.fulfilled).map((item) => [item.id, item]));
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const id of requestedIds) {
    if (unfulfilledById.has(id) && !seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  }
  const restUnfulfilled = liveItems
    .filter((item) => !item.fulfilled && !seen.has(item.id))
    .sort((a, b) => a.order - b.order);
  for (const item of restUnfulfilled) {
    seen.add(item.id);
    ordered.push(item.id);
  }
  const fulfilledTail = liveItems
    .filter((item) => item.fulfilled && !seen.has(item.id))
    .sort((a, b) => a.order - b.order);
  for (const item of fulfilledTail) {
    seen.add(item.id);
    ordered.push(item.id);
  }
  return ordered;
}

async function reorder(ids: string[]) {
  const gen = ++reorderGen;
  loadSequence += 1;
  if (!reorderBase) reorderBase = new Map(items.value.map((i) => [i.id, i.order]));
  const fullIds = buildFullReorderIds(items.value, ids);
  const nextOrder = new Map(fullIds.map((id, index) => [id, index]));
  items.value = items.value.map((i) => ({ ...i, order: nextOrder.get(i.id) ?? i.order }));
  try {
    await wishlists.reorder(templateId.value, fullIds);
    if (!unmounted && gen === reorderGen) {
      reorderBase = null;
    } else if (reorderBase) {
      reorderBase = nextOrder;
    }
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 400 && !unmounted && gen === reorderGen) {
      try {
        const freshSeq = ++loadSequence;
        const fresh = await wishlists.get(templateId.value, claims.getClaims().map((c) => c.claimToken));
        if (unmounted || gen !== reorderGen) return;
        if (freshSeq !== loadSequence) {
          reorderBase = null;
          return;
        }
        snapshot.value = fresh;
        const freshItems = toBoardItems(fresh.items);
        title.value = fresh.title;
        eventDate.value = fresh.eventDate;
        description.value = fresh.description;
        setImageToken(fresh.imageToken, fresh.imageTokenExpiresAt);
        const retryBase = new Map(freshItems.map((i) => [i.id, i.order]));
        const retryIds = buildFullReorderIds(freshItems, ids);
        const retryOrder = new Map(retryIds.map((id, index) => [id, index]));
        reorderBase = retryBase;
        items.value = freshItems.map((i) => ({ ...i, order: retryOrder.get(i.id) ?? i.order }));
        await wishlists.reorder(templateId.value, retryIds);
        if (!unmounted && gen === reorderGen) {
          reorderBase = null;
        } else if (reorderBase) {
          reorderBase = retryOrder;
        }
        return;
      } catch (retryCause) {
        if (!unmounted && gen === reorderGen) {
          const before = reorderBase;
          reorderBase = null;
          if (before) items.value = items.value.map((i) => ({ ...i, order: before.get(i.id) ?? i.order }));
          failToast(retryCause);
        }
        return;
      }
    }
    if (!unmounted && gen === reorderGen) {
      const before = reorderBase;
      reorderBase = null;
      if (before) items.value = items.value.map((i) => ({ ...i, order: before.get(i.id) ?? i.order }));
      failToast(cause);
    }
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
