<template>
  <!-- Tabs of open resources (Android app, behind a flag): pages that can
       sleep stay alive in <KeepAlive>, one named host per tab, so the include
       list decides exactly which ones. See src/tabs and docs/app-tabs-plan.md. -->
  <router-view v-if="tabMode" v-slot="{ Component, route }">
    <KeepAlive :include="liveHostNames">
      <component :is="hostOf(route)" :key="hostKey(route)">
        <component :is="Component" />
      </component>
    </KeepAlive>
  </router-view>
  <!-- Keyed on the PATH for the routes that need it, and only those: see
       router/view-remount.ts for which, and for why keying every route made
       slugged canvases and html documents remount right after opening. -->
  <router-view v-else v-slot="{ Component, route }">
    <component :is="Component" :key="viewKeyFor(route)" />
  </router-view>
  <WinterSnowfall v-if="showAppAmbientSnow" home />
  <ActivityJournal />
  <ToastContainer />
  <AppDialogHost />
  <UploadConflictDialogHost />
  <FirstRunOnboardingHost />
  <DesktopShellHost />
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, provide, watch, type Component } from 'vue';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { useRoute, type RouteLocationNormalizedLoaded } from 'vue-router';
import { createTabContext, TAB_CONTEXT } from './tabs/tabContext';
import ActivityJournal from './components/ActivityJournal.vue';
import ToastContainer from './components/ToastContainer.vue';
import AppDialogHost from './components/AppDialogHost.vue';
import UploadConflictDialogHost from './components/UploadConflictDialogHost.vue';
import DesktopShellHost from './desktop/DesktopShellHost.vue';
import FirstRunOnboardingHost from './components/onboarding/FirstRunOnboardingHost.vue';
import WinterSnowfall from './components/dashboard/WinterSnowfall.vue';
import { viewKeyFor } from './router/view-remount';
import { tabsEnabled } from './tabs/flag';
import { hostFor, hostName } from './tabs/TabHost';
import { installScrollMemory } from './tabs/scrollMemory';
import { isSleepReady, liveTabKeys, tabKeyFor, tabs } from './tabs/registry';
import { usePhoneNode } from './composables/usePhoneNode';
import { useActivityJournal } from './composables/useActivityJournal';
import { useToast } from './composables/useToast';
import { useI18n } from './composables/useI18n';
import { useTheme } from './composables/useTheme';
import { useWinterTheme } from './composables/useWinterTheme';
import { useGlobalWinterSnowdrifts } from './composables/useWinterSnowdrift';
import { installTopLayerObserver } from './ui/topLayerGuard';
import { isAuthenticated } from './api/client';
import { driveApi } from './api/drive';
import { uploadClientPreviewForItems } from './api/clientMediaUpload';
import {
  createSharedFilesUploadCoordinator,
  initNativeShell,
} from './native/qspaceShell';

/**
 * A plain pass-through for pages that are not kept alive. One that is still a
 * tab (an HTML document) gets its tab context all the same - always on
 * screen, since it never sleeps - so it can name its tab and register its
 * aliases; without it its tab only ever read "HTML-документ".
 */
const Passthrough: Component = {
  name: 'TabPassthrough',
  setup: (_: unknown, { slots }: any) => {
    const key = tabKeyFor(useRoute());
    if (key) provide(TAB_CONTEXT, createTabContext(key, computed(() => true)));
    return () => slots.default?.();
  },
};

const ROUTES_WITH_OWN_SNOW = new Set<string>([
  'home',
  'dashboard',
  'files',
  'files-path',
  'clouds',
  'clouds-path',
  'albums',
  'albums-path',
  'shared',
  'shared-path',
  'my-links',
  'media',
  'trash',
  'canvas',
  'text-document',
  'markdown-file',
  'files-markdown',
  'files-markdown-long',
  'cloud-markdown',
  'cloud-markdown-long',
  'html-document',
  'interactive-template',
  'public-wishlist',
]);

const PATHS_WITH_OWN_SNOW = /^\/(home|dashboard|files|clouds|albums|shared|my-links|media|trash|canvas|docs|edit\/html|templates|w)(\/|$)/i;

export default defineComponent({
  components: { ActivityJournal, ToastContainer, AppDialogHost, UploadConflictDialogHost, WinterSnowfall, DesktopShellHost, FirstRunOnboardingHost },
  setup() {
    useGlobalWinterSnowdrifts();
    const disposeTopLayerObserver = installTopLayerObserver();
    const { winterVisible } = useWinterTheme();
    const tabMode = tabsEnabled();
    if (tabMode) installScrollMemory();

    // Only pages that implement the sleep contract are hosted per tab and kept
    // alive; anything else gets a pass-through keyed on its path and remounts
    // on every visit, as it always has.
    const hostKey = (route: RouteLocationNormalizedLoaded) => {
      const key = isSleepReady(route) ? tabKeyFor(route) : null;
      return key ? `tab:${key}` : `page:${viewKeyFor(route) ?? String(route.name ?? route.path)}`;
    };
    const hostOf = (route: RouteLocationNormalizedLoaded) => {
      const key = isSleepReady(route) ? tabKeyFor(route) : null;
      return key ? hostFor(key) : Passthrough;
    };
    const liveHostNames = computed(() =>
      tabs.value.filter((tab) => liveTabKeys.value.has(tab.key)).map((tab) => hostName(tab.key)),
    );

    const currentRoute = useRoute();
    const showAppAmbientSnow = computed(() => {
      if (!winterVisible.value) return false;
      const routeName = typeof currentRoute.name === 'string' ? currentRoute.name : '';
      if (routeName && ROUTES_WITH_OWN_SNOW.has(routeName)) return false;
      if (!routeName && PATHS_WITH_OWN_SNOW.test(currentRoute.path)) return false;
      return true;
    });
    const journal = useActivityJournal();
    const toast = useToast();
    const { locale } = useI18n();
    const { syncAppearanceFromServer } = useTheme();

    const sharedUploadCoordinator = createSharedFilesUploadCoordinator({
      isAuthenticated,
      uploadFile: (folderId, file, onProgress) => driveApi.uploadFile(folderId, file, onProgress),
      onItemUploaded: (file, items) => {
        void uploadClientPreviewForItems(file, items);
      },
      journal,
      showToast: (message, type, duration) => toast.show(message, type, duration),
      getLocale: () => locale.value,
    });

    // On native Android, keep the phone storage node subscribed globally so
    // ActivityJournal reflects live sync transfers on any route, notify the
    // Rust node of foreground/background state for battery-aware hub polling,
    // and wire native shell haptics, system-bar contrast, and Share intents.
    let unsubscribePhone: (() => void) | null = null;
    let disposeNativeShell: (() => void) | null = null;
    let appStateHandle: PluginListenerHandle | null = null;
    let appUnmounted = false;

    watch(
      () => currentRoute.fullPath,
      () => {
        sharedUploadCoordinator.flushPending();
        if (isAuthenticated()) void syncAppearanceFromServer();
      },
    );

    onMounted(() => {
      if (isAuthenticated()) void syncAppearanceFromServer();
      if (Capacitor.getPlatform() !== 'android') return;
      disposeNativeShell = initNativeShell({
        onSharedFiles: (payload) => sharedUploadCoordinator.enqueue(payload),
      });
      const phoneNode = usePhoneNode();
      unsubscribePhone = phoneNode.subscribe();
      void phoneNode.ensureLoaded().then(() => {
        if (!appUnmounted) void phoneNode.setAppForeground(true);
      });
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        void phoneNode.setAppForeground(isActive);
        if (isActive) {
          void phoneNode.refreshPermissions();
          void phoneNode.refreshStatus();
          sharedUploadCoordinator.flushPending();
        }
      }).then((handle) => {
        if (appUnmounted) {
          void handle.remove().catch(() => {});
        } else {
          appStateHandle = handle;
        }
      }).catch(() => {});
    });

    onBeforeUnmount(() => {
      appUnmounted = true;
      disposeTopLayerObserver();
      disposeNativeShell?.();
      disposeNativeShell = null;
      unsubscribePhone?.();
      unsubscribePhone = null;
      if (appStateHandle) {
        void appStateHandle.remove().catch(() => {});
        appStateHandle = null;
      }
    });

    return { tabMode, viewKeyFor, hostOf, hostKey, liveHostNames, showAppAmbientSnow };
  },
});
</script>

<style>
#app {
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--ui-page);
  color: var(--ui-text);
}
</style>
