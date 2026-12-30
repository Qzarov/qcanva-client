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
          .replace('src="/theme-bootstrap.js"', 'src="/theme-bootstrap.js?v=3" data-planet="1"')
          .replace('href="/startup.css"', 'href="/startup.css?v=4"')
          .replace('<link rel="icon" type="image/png" href="/favicon.png" />', '')
          .replace('<link rel="preload" as="image" href="/qcanva-logo.png" />', '')
          .replace('<div id="app">', '<script async src="/starflight.js?v=2"></script><div id="app">')
          .replace(/<!-- triangle:start -->[\s\S]*?<!-- triangle:end -->/, '<span class="startup-planet" aria-hidden="true"></span>')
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
