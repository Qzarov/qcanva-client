import { createApp, nextTick } from 'vue'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import App from './App.vue'
import router from './router'
import './style.css'
import { applyInitialLocale, useI18n } from './composables/useI18n'
import { confirmDialog } from './composables/appDialog'
import { runBackHandlers } from './composables/useBackHandler'

// Preload the font CSS without putting an external host on the first-paint path.
const fonts = document.querySelector<HTMLLinkElement>('#app-fonts')
if (fonts) fonts.rel = 'stylesheet'

applyInitialLocale()
const app = createApp(App)
app.use(router)
app.mount('#app')

// The first route can be lazy. Let it render while the logo assembles, and
// finish only the remaining frames of its entrance on a warm cache.
const startup = document.getElementById('q-startup')
if (startup) {
  void router.isReady().then(async () => {
    await nextTick()
    // A direct resource link can still be waiting for its data. Hand off
    // the same frame (including the ripple), without two consecutive intros.
    const mark = document.querySelector('.resource-loader .startup-mark')
    if (mark) {
      const elapsed = startup.querySelector('.startup-whole')?.getAnimations?.()[0]?.currentTime
      if (typeof elapsed === 'number') {
        for (const animation of mark.getAnimations({ subtree: true })) animation.currentTime = elapsed
      }
      startup.remove()
      return
    }
    const entrance = startup.querySelector('span')?.getAnimations?.()[0]
    await entrance?.finished?.catch(() => {}) // Motion preference changed mid-animation.
    startup.classList.add('is-ready')
    window.setTimeout(() => startup.remove(), 200)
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
