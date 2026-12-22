<template>
  <ResourceLoader v-if="loading" />
  <div v-else-if="notFound" class="wl-page"><div class="wl-state" role="alert" data-testid="wl-not-found"><h1>{{ t('wlPublicNotFound') }}</h1></div></div>
  <div v-else-if="error || !snapshot" class="wl-page"><div class="wl-state" role="alert"><h1>{{ error || t('wlLoadFailed') }}</h1><UiButton variant="subtle" @click="load()">{{ t('wlRetry') }}</UiButton></div></div>
  <WishlistBoard
    v-else
    :mode="snapshot.viewerMode"
    :can-edit="false"
    :can-reveal="false"
    :title="snapshot.title"
    :event-date="snapshot.eventDate"
    :description="snapshot.description"
    :owner-name="snapshot.ownerName"
    :items="items"
    :show-back="false"
    :show-share="false"
    :resolve-image="resolveImage"
    :reserve-item="guest.reserveItem"
    @unbook="guest.unbook"
    @image-error="(id, url) => handleImageError(id, url)"
  >
    <template v-if="snapshot.viewerMode === 'owner'" #banner>
      <div class="wl-banner" role="status" data-testid="wl-owner-banner">
        <span>{{ t('wlPublicOwnerBanner') }}</span>
        <router-link :to="buildResourcePath('interactive-template', snapshot.id)" data-testid="wl-open-edit">{{ t('wlOpenForEdit') }}</router-link>
      </div>
    </template>
    <template #topbar-actions>
      <SaveSharedControl v-if="showSave" :target="saveTarget" :viewer-state="viewerState" variant="wishlist" />
      <NotificationBell />
    </template>
  </WishlistBoard>
</template>

<script setup lang="ts">
import ResourceLoader from '../components/ResourceLoader.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError, wishlists, type WishlistPublicSnapshot } from '../api/client';
import { resolveResourceImageUrl } from '../canvas/imageUrls';
import UiButton from '../components/ui/UiButton.vue';
import WishlistBoard from '../components/wishlist/WishlistBoard.vue';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import { useI18n } from '../composables/useI18n';
import { useResourceImageTokens } from '../composables/useResourceImageTokens';
import { useWishlistClaims } from '../composables/useWishlistClaims';
import { useWishlistGuestActions } from '../composables/useWishlistGuestActions';
import { toBoardItems, type BoardItem } from '../utils/wishlistBoard';
import { buildResourcePath } from '../navigation/resourceUrls';
import SaveSharedControl from '../components/sharing/SaveSharedControl.vue';
import NotificationBell from '../components/notifications/NotificationBell.vue';
import { isSharedMountsEnabled } from '../sharing/sharedMountsFlag';
import type { SaveSharedTarget } from '../sharing/useSaveShared';

/**
 * `/w/:token`: the public wishlist, open to anonymous visitors. A guest books and
 * cancels with a claim token kept in this browser. The owner opening their own link
 * sees a read-only blind board with a banner (the hub withholds the reservations).
 * The page re-reads itself when the tab becomes visible again.
 */
const route = useRoute();
const { t } = useI18n();
const token = computed(() => String(route.params.token ?? ''));
const snapshot = ref<WishlistPublicSnapshot | null>(null);
const items = ref<BoardItem[]>([]);
const loading = ref(true);
const notFound = ref(false);
const error = ref('');
const title = computed(() => snapshot.value?.title ?? '');
let loadSequence = 0;
let inFlight = false;
let reloadAfter = false;
let unmounted = false;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

const LINK_KEY = (linkToken: string) => `qspace:wishlist-link:${linkToken}`;
function readLinkedTemplateId(linkToken: string): string {
  try {
    return typeof localStorage === 'undefined' ? '' : (localStorage.getItem(LINK_KEY(linkToken)) ?? '');
  } catch {
    return '';
  }
}
function writeLinkedTemplateId(linkToken: string, templateId: string) {
  try {
    if (typeof localStorage !== 'undefined' && templateId) localStorage.setItem(LINK_KEY(linkToken), templateId);
  } catch {
    // Private mode or full storage: the next visit will do one silent refetch.
  }
}

const cachedTemplateId = ref(readLinkedTemplateId(token.value));
const claimsTemplateId = computed(() => snapshot.value?.id ?? cachedTemplateId.value);
// Claims are keyed by templateId so they survive link regeneration and are shared with /templates/:id.
const claims = useWishlistClaims(claimsTemplateId);
const { imageToken, setImageToken, handleImageError, reset: resetImageTokens } = useResourceImageTokens({
  resourceType: 'interactive-template',
  getResourceId: () => snapshot.value?.id ?? '',
  refreshTokenApi: () => wishlists.refreshPublicImageToken(token.value),
});
useDocumentTitle(title);

const resolveImage = (url: string) => resolveResourceImageUrl(url, 'interactive-template', snapshot.value?.id, imageToken.value);

// «Добавить к себе»: for everyone but the owner (guests are sent to sign in first).
const showSave = computed(() => isSharedMountsEnabled() && Boolean(snapshot.value) && snapshot.value?.viewerMode !== 'owner');
const saveTarget = computed<SaveSharedTarget | null>(() => (token.value ? { kind: 'wishlist-token', token: token.value } : null));
const viewerState = computed(() => snapshot.value?.viewerState ?? null);

async function load(silent = false) {
  if (unmounted) return;
  const currentToken = token.value.trim();
  if (!currentToken) {
    snapshot.value = null;
    items.value = [];
    loading.value = false;
    return;
  }
  if (silent && inFlight) { reloadAfter = true; return; }
  inFlight = true;
  if (!silent) {
    reloadAfter = false;
    loading.value = true;
    notFound.value = false;
    error.value = '';
  }
  const sequence = ++loadSequence;
  const sentTemplateId = claimsTemplateId.value;
  const sentClaims = claims.getClaims().map((c) => c.claimToken);
  try {
    const result = await wishlists.getPublic(currentToken, sentClaims);
    if (unmounted || sequence !== loadSequence) return;
    snapshot.value = result;
    items.value = toBoardItems(result.items);
    notFound.value = false;
    error.value = '';
    writeLinkedTemplateId(currentToken, result.id);
    cachedTemplateId.value = result.id;
    setImageToken(result.imageToken, result.imageTokenExpiresAt);
    // First visit on a link with no cached templateId: if claims exist for this template, refetch once with them.
    if (sentTemplateId !== result.id && claims.getClaims().length > 0) reloadAfter = true;
  } catch (cause) {
    if (unmounted || sequence !== loadSequence) return;
    if (cause instanceof ApiError && cause.status === 404) {
      snapshot.value = null;
      notFound.value = true;
    } else if (!silent) {
      error.value = cause instanceof Error && cause.message ? cause.message : t('wlLoadFailed');
    }
  } finally {
    if (sequence === loadSequence) {
      inFlight = false;
      loading.value = false;
      // A reload asked for while this one ran (a booking just landed, or claims discovered) is not lost.
      if (reloadAfter && !unmounted) { reloadAfter = false; void load(true); }
    }
  }
}

const guest = useWishlistGuestActions({
  claims,
  reserve: (itemId, payload) => wishlists.reservePublic(token.value, itemId, payload),
  cancel: (reservationId, claimToken) => wishlists.cancelPublic(token.value, reservationId, claimToken),
  reload: () => load(true),
});

// A short debounce, and a refresh already under way is never doubled.
function onVisible() {
  if (document.visibilityState !== 'visible') return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void load(true), 300);
}
onMounted(() => document.addEventListener('visibilitychange', onVisible));
onBeforeUnmount(() => {
  unmounted = true;
  reloadAfter = false;
  document.removeEventListener('visibilitychange', onVisible);
  clearTimeout(refreshTimer);
});
watch(token, () => {
  clearTimeout(refreshTimer);
  resetImageTokens();
  snapshot.value = null;
  items.value = [];
  cachedTemplateId.value = token.value ? readLinkedTemplateId(token.value) : '';
  void load();
}, { immediate: true });
</script>
