import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

function multiThemesHtmlFlagPlugin(): Plugin {
  let flag = '0'
  let planet = false
  let pulsar = '0'
  return {
    name: 'qspace-multi-themes-html-flag',
    configResolved(config) {
      pulsar = config.env.VITE_QSPACE_PULSAR_ENABLED === '1' ? '1' : '0'
      planet = config.env.VITE_QSPACE_PLANET_ENABLED === '1'
      flag =
        (process.env.VITE_QSPACE_MULTI_THEMES_ENABLED ?? config.env.VITE_QSPACE_MULTI_THEMES_ENABLED) === '1'
          ? '1'
          : '0'
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const page = html
          .replace('__QSPACE_MULTI_THEMES_ENABLED__', flag)
          .replace('__QSPACE_PULSAR_ENABLED__', pulsar)
        if (!planet) return page
        return page
          .replace('/favicon.png', '/q-planet.png')
          .replace('href="/qcanva-logo.png"', 'href="/q-orbit-motion.webp?v=2" media="(prefers-reduced-motion: no-preference)" fetchpriority="low"')
          .replace(/<!-- triangle:start -->[\s\S]*?<!-- triangle:end -->/, `<picture class="startup-planet" aria-hidden="true">
            <source media="(prefers-reduced-motion: no-preference)" srcset="/q-orbit-motion.webp?v=2" />
            <img src="/q-orbit.webp" alt="" />
          </picture>`)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), multiThemesHtmlFlagPlugin()],
  build: {
    target: 'es2018',
    cssTarget: 'chrome61',
  },
})
