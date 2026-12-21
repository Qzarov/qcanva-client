import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

function multiThemesHtmlFlagPlugin(): Plugin {
  let flag = '0'
  return {
    name: 'qspace-multi-themes-html-flag',
    configResolved(config) {
      flag =
        (process.env.VITE_QSPACE_MULTI_THEMES_ENABLED ?? config.env.VITE_QSPACE_MULTI_THEMES_ENABLED) === '1'
          ? '1'
          : '0'
    },
    transformIndexHtml(html) {
      return html.replace('__QSPACE_MULTI_THEMES_ENABLED__', flag)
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
