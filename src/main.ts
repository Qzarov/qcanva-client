import { createApp, nextTick } from 'vue'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import App from './App.vue'
import router from './router'
import { nativeStartRedirect } from './router/nativeStart'
import { isDesktop } from './desktop/bridge'
import { desktopStartRedirect } from './desktop/startRedirect'
import { isAuthenticated } from './api/client'
import { isPointerAllowedForElement } from './ui/topLayerGuard'
import './style.css'
import './styles/z-layers.css'
import './styles/popup-dialogs.css'
import './styles/popup-menus.css'
import './styles/top-layer-guard.css'
import { applyInitialLocale, useI18n } from './composables/useI18n'
import { confirmDialog } from './composables/appDialog'
import { runBackHandlers } from './composables/useBackHandler'

// The standalone startup script runs before the app. Once Vue can open a
// dialog, its ambient pointer effects must respect the same top-layer gate.
if (import.meta.env.VITE_QSPACE_PLANET_ENABLED === '1') {
  Object.assign(window, { qSpacePointerAllowed: isPointerAllowedForElement })
}

// Preload the font CSS without putting an external host on the first-paint path.
const fonts = document.querySelector<HTMLLinkElement>('#app-fonts')
if (fonts) fonts.rel = 'stylesheet'

if (import.meta.env.VITE_QSPACE_POPUP_MOTION_ENABLED === '1') {
  document.documentElement.dataset.popupMotion = 'on'
}

applyInitialLocale()
const app = createApp(App)
// Before app.use(router): the guard must see the app's first navigation to '/'.
if (Capacitor.isNativePlatform()) {
  router.beforeEach((to) => nativeStartRedirect(to, isAuthenticated()))
}
if (isDesktop()) {
  router.beforeEach((to) => desktopStartRedirect(to, isAuthenticated()))
}
app.use(router)
app.mount('#app')

// The first route can be lazy. Let it render while the logo animates, and
// finish only the remaining frames of its entrance on a warm cache.
const startup = document.getElementById('q-startup')
if (startup) {
  // Drawing the first screen holds the main thread, and the blades bend on it: they would freeze and
  // then jump. Just before, the mark closes into the plain logo, which turns and fades on the compositor.
  const stopSettling = router.beforeResolve(async () => {
    stopSettling()
    if (!startup.isConnected) return
    startup.classList.add('is-settling')
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      window.setTimeout(resolve, 60) // A hidden tab has no frames.
    })
  })
  void router.isReady().then(async () => {
    await nextTick()
    if (!startup.isConnected) return // ResourceLoader took over the screen.
    const entrance = startup.querySelector('.startup-word')?.getAnimations?.()[0]
    await entrance?.finished?.catch(() => {}) // Motion preference changed mid-animation.
    startup.classList.add('is-ready')
    window.setTimeout(() => startup.remove(), startup.hasAttribute('data-flight') ? 980 : 420)
  }, () => startup.remove())
}

// Android's system back button otherwise closes the WebView as soon as the
// browser history is exhausted. Keep navigation inside QCanva predictable:
// the open screen gets the first say (the dashboard steps out of a folder -
// see useBackHandler), then a resource returns to the dashboard, and only
// the dashboard's home can exit.
if (Capacitor.isNativePlatform()) {
  void router.isReady().then(() => CapacitorApp.addListener('backButton', async () => {
    if (runBackHandlers()) return

    if (router.currentRoute.value.name !== 'dashboard') {
      await router.replace({ name: 'dashboard' })
      return
    }

    // Back pressed again while the question is open closes it (the dialog is a back handler itself).
    const { t } = useI18n()
    if (await confirmDialog({ title: t('exitAppTitle'), confirmLabel: t('exitAppConfirm') })) {
      await CapacitorApp.exitApp()
    }
  }))
}
