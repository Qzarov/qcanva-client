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
  <ActivityJournal />
  <ToastContainer />
  <AppDialogHost />
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, provide, type Component } from 'vue';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { useRoute, type RouteLocationNormalizedLoaded } from 'vue-router';
import { createTabContext, TAB_CONTEXT } from './tabs/tabContext';
import ActivityJournal from './components/ActivityJournal.vue';
import ToastContainer from './components/ToastContainer.vue';
import AppDialogHost from './components/AppDialogHost.vue';
import { viewKeyFor } from './router/view-remount';
import { tabsEnabled } from './tabs/flag';
import { hostFor, hostName } from './tabs/TabHost';
import { installScrollMemory } from './tabs/scrollMemory';
import { isSleepReady, liveTabKeys, tabKeyFor, tabs } from './tabs/registry';
import { usePhoneNode } from './composables/usePhoneNode';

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

export default defineComponent({
  components: { ActivityJournal, ToastContainer, AppDialogHost },
  setup() {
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

    // On native Android, keep the phone storage node subscribed globally so
    // ActivityJournal reflects live sync transfers on any route, and notify the
    // Rust node of foreground/background state for battery-aware hub polling.
    let unsubscribePhone: (() => void) | null = null;
    let appStateHandle: PluginListenerHandle | null = null;
    let appUnmounted = false;

    onMounted(() => {
      if (Capacitor.getPlatform() !== 'android') return;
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
      unsubscribePhone?.();
      unsubscribePhone = null;
      if (appStateHandle) {
        void appStateHandle.remove().catch(() => {});
        appStateHandle = null;
      }
    });

    return { tabMode, viewKeyFor, hostOf, hostKey, liveHostNames };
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
