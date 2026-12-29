<template>
  <FirstRunOnboardingModal v-if="open" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { onAuthChanged } from '../../api/client';
import { LAYOUT, matchesMedia } from '../../composables/layoutMedia';
import { useFirstRunOnboarding } from '../../onboarding/useFirstRunOnboarding';
import FirstRunOnboardingModal from './FirstRunOnboardingModal.vue';

const route = (() => { try { return useRoute(); } catch { return null; } })();
const {
  open,
  checkFirstRunOnboarding,
  registerOnboardingHost,
  unregisterOnboardingHost,
} = useFirstRunOnboarding();

// Register synchronously in setup so DesktopShellHost (mounted after this host) sees the 4A gate immediately.
registerOnboardingHost();

function isMobileNow(): boolean {
  return matchesMedia(LAYOUT.dashboardDrawer);
}

function triggerCheck(): void {
  void checkFirstRunOnboarding(route, isMobileNow());
}

const stopAuth = onAuthChanged(() => {
  triggerCheck();
});

if (route) {
  watch(() => route.fullPath, () => {
    triggerCheck();
  });
}

onMounted(() => {
  triggerCheck();
});

onBeforeUnmount(() => {
  stopAuth();
  unregisterOnboardingHost();
});
</script>
