// Shared slash-menu commands imported by the selection bubble augment TipTap's schema.
import type {} from '@tiptap/extension-table';
import { createApp } from 'vue';
import { applyEffectiveTheme } from '../../src/theme/theme';
import { useI18n } from '../../src/composables/useI18n';
import FileDocument from './FileDocument.vue';
import '../../src/styles/01-global.css';
import '../../src/styles/06-documents.css';
import '../../src/styles/z-layers.css';
import '../../src/styles/popup-menus.css';

window.addEventListener('message', function connect(event) {
  if (event.source !== window.parent || !event.ports[0]) return;
  window.removeEventListener('message', connect);
  const port = event.ports[0];
  useI18n().setLocale('ru');
  applyEffectiveTheme(document.documentElement, event.data.theme);
  // Drop and paste only enter the editor as local text. Links cannot navigate
  // even inside this sandbox, and document bytes never become host HTML.
  for (const name of ['click', 'auxclick', 'dragstart']) {
    document.addEventListener(name, e => {
      if ((e.target as HTMLElement)?.closest('a')) e.preventDefault();
    }, true);
  }
  const app = createApp(FileDocument, { port, initial: event.data });
  app.config.errorHandler = () => port.postMessage({ type: 'failure' });
  app.mount('#app');
  window.addEventListener('pagehide', () => app.unmount(), { once: true });
});
