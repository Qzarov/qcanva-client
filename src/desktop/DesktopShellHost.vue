<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { TriangleAlert } from '@lucide/vue';
import ReleaseConfirm from '../components/storage-control/ReleaseConfirm.vue';
import { isAuthenticated, onAuthChanged } from '../api/client';
import { useI18n } from '../composables/useI18n';
import { isDesktop } from './bridge';
import ConnectComputerDialog from './ConnectComputerDialog.vue';
import LogoutSyncDialog from './LogoutSyncDialog.vue';
import { isQuietPage, markOfferShown, offerAccountId, shouldOfferConnect } from './connectOffer';
import { registerLogoutHost, useLogoutRequest } from './logoutIntercept';
import { useStorageFlow } from './storageFlow';
import { useLocalNode } from './useLocalNode';
import { useFirstRunOnboarding } from '../onboarding/useFirstRunOnboarding';

/**
 * The desktop shell's app-wide notices: the offer to connect this computer, the strip when the guard stopped
 * the service, the question when the service belongs to another account, the sign-out question, and the
 * «remove the copy?» question that a folder menu raises. In a browser it draws nothing and runs nothing.
 */
const { t } = useI18n();
const desktop = isDesktop();
const route = (() => { try { return useRoute(); } catch { return null; } })();
const router = (() => { try { return useRouter(); } catch { return null; } })();
const node = desktop ? useLocalNode() : null;
const flow = useStorageFlow();
const logout = useLogoutRequest();
const onboarding = useFirstRunOnboarding();

const signedIn = ref(isAuthenticated());
const accountId = ref(offerAccountId());
const stopAuth = desktop ? onAuthChanged(() => {
  signedIn.value = isAuthenticated();
  accountId.value = offerAccountId();
}) : null;
// A question about the service is asked only of the person it belongs to, and only when it is configured:
// a service of another account, or one whose owner is not known, is never stopped from here.
const stopLogoutHost = desktop && node
  ? registerLogoutHost(() => (node.infoLoaded.value && node.ownership.value === 'own' ? node.state.value : 'not_connected'))
  : null;
onBeforeUnmount(() => { stopAuth?.(); stopLogoutHost?.(); });

/* ---------- the offer ---------- */
const offerOpen = ref(false);
const offerClosed = ref(false);
const eligible = computed(() => desktop && signedIn.value && node !== null
  && shouldOfferConnect({
    state: node.state.value,
    infoLoaded: node.infoLoaded.value,
    loggingOut: logout.pending.value !== null,
    route,
    closedThisSession: offerClosed.value,
    onboardingPendingOrOpen: onboarding.isBlockingDesktopOffer(route),
  }));
watch(eligible, (yes) => {
  if (!yes || offerOpen.value) return;
  const id = offerAccountId();
  if (!id) return;
  // Remembered the moment it is shown: closing it by any means is an answer.
  markOfferShown(id);
  offerOpen.value = true;
}, { immediate: true });
// Signing out takes every question with it; another account starts with a clean slate.
watch(signedIn, (yes) => {
  if (yes) return;
  offerOpen.value = false;
  flow.cancelConfirm();
});
watch(accountId, () => { offerClosed.value = false; offerOpen.value = false; });
function closeOffer() {
  offerOpen.value = false;
  offerClosed.value = true;
}

/* ---------- strip and question ---------- */
const quiet = computed(() => isQuietPage(route));
const showGuardStrip = computed(() => desktop && signedIn.value && !quiet.value && node?.infoLoaded.value === true && node.state.value === 'guard_stop'
  && node.ownership.value !== 'other');
const otherDismissed = ref(false);
const showOtherAccount = computed(() => desktop && signedIn.value && !quiet.value && !otherDismissed.value
  && node?.infoLoaded.value === true && node.ownership.value === 'other');

/* The strips are fixed to the bottom and would cover the round + button of the explorer: while one is shown
   the root carries a flag and the strip's height, and the global rule below lifts the button. */
const anyStrip = computed(() => showGuardStrip.value || showOtherAccount.value);
let stripObs: ResizeObserver | null = null;
function clearStripFlag() {
  stripObs?.disconnect();
  stripObs = null;
  if (typeof document === 'undefined') return;
  document.documentElement.removeAttribute('data-desktop-strip');
  document.documentElement.style.removeProperty('--dsk-strip-h');
}
function publishStripHeight(el: HTMLElement) {
  const hgt = el.offsetHeight;
  if (hgt > 0) document.documentElement.style.setProperty('--dsk-strip-h', `${hgt}px`);
}
watch(anyStrip, async (on) => {
  if (typeof document === 'undefined') return;
  if (!on) { clearStripFlag(); return; }
  document.documentElement.setAttribute('data-desktop-strip', '');
  await nextTick();
  const el = document.querySelector<HTMLElement>('[data-desktop-strip-el]');
  if (!el) return;
  publishStripHeight(el);
  if (typeof ResizeObserver !== 'undefined') {
    stripObs?.disconnect();
    stripObs = new ResizeObserver(() => publishStripHeight(el));
    stripObs.observe(el);
  }
}, { immediate: true });
onBeforeUnmount(clearStripFlag);

function openQControl() {
  void router?.push({ path: '/settings', query: { section: 'devices' } });
}
</script>

<template>
  <template v-if="desktop">
    <div v-if="showGuardStrip" class="strip" role="status" data-desktop-guard-strip data-desktop-strip-el>
      <TriangleAlert :size="16" aria-hidden="true" />
      <span class="strip-t"><b class="strip-h">{{ t('dskGuardStrip') }}</b></span>
      <button type="button" class="strip-b" data-desktop-open-qc @click="openQControl">{{ t('dskOpenQc') }}</button>
    </div>

    <div v-if="showOtherAccount" class="strip other" role="status" data-desktop-other-account data-desktop-strip-el>
      <TriangleAlert :size="16" aria-hidden="true" />
      <span class="strip-t"><b class="strip-h">{{ t('dskOtherTitle') }}</b><span class="strip-more" data-strip-more> {{ t('dskOtherText') }}</span></span>
      <button type="button" class="strip-b" data-desktop-open-qc @click="openQControl">{{ t('dskOpenQc') }}</button>
      <button type="button" class="strip-b" data-desktop-other-dismiss @click="otherDismissed = true">{{ t('dskNotNow') }}</button>
    </div>

    <ConnectComputerDialog v-if="offerOpen" @close="closeOffer" />

    <LogoutSyncDialog v-if="logout.pending.value" :stopped="logout.pending.value.state === 'service_stopped'" @cancel="logout.cancel()" @done="logout.finish()" />

    <ReleaseConfirm
      v-if="flow.confirm.value"
      :kind="flow.confirm.value.kind"
      :offline="flow.confirm.value.offline"
      :subtitle="flow.confirm.value.subtitle"
      @cancel="flow.cancelConfirm()"
      @go="flow.confirmGo()"
    />
  </template>
</template>

<style scoped>
.strip {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  /* Above the floating docks, so they cannot hide it; below modals and toasts. */
  z-index: calc(var(--z-floating-dock, 40) + 1);
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 14px calc(6px + env(safe-area-inset-bottom, 0px));
  font-size: 13px;
  line-height: 1.35;
  color: var(--ui-text);
  background: var(--ui-surface-elevated, var(--ui-surface-subtle));
  border-top: 1px solid var(--ui-danger, var(--ui-border));
  flex-wrap: wrap;
}
.strip svg { flex: none; color: var(--ui-danger-foreground); }
.strip-t { flex: 1; min-width: 0; }
.strip-h { font-weight: 650; }
/* Narrow screens: a short strip. The title is at most two lines, the buttons sit on a row below, the long
   explanation lives in Q Control. */
.strip-more { display: none; }
@media (max-width: 719px) {
  .strip-t { flex: 1 1 calc(100% - 28px); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
}
@media (min-width: 720px) {
  .strip-more { display: inline; }
}
.strip-b { flex: none; min-height: 32px; padding: 4px 12px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-glass-btn-bg, var(--ui-surface-subtle)); color: var(--ui-text); font: inherit; font-size: 13px; cursor: pointer; }
.strip-b:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>

<style>
/* Unscoped on purpose: the button belongs to the explorer. 56 px is a one-line strip, used until its height is measured. */
html[data-desktop-strip] .dashboard-view .dashboard-fab,
html[data-desktop-strip] .dashboard-view .fab-create {
  bottom: calc(var(--dsk-strip-h, 56px) + 16px + env(safe-area-inset-bottom, 0px));
}
</style>
