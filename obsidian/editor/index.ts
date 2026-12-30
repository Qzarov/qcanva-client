import { createApp } from 'vue';
import FileCanvas from './FileCanvas.vue';
import { useI18n } from '../../src/composables/useI18n';
import '../../src/styles/01-global.css';
import '../../src/styles/05-canvas-core.css';
import '../../src/styles/06-documents.css';
import '../../src/styles/08-canvas-mobile.css';
import '../../src/styles/09-glass.css';
import '../../src/styles/12-canvas-toolbar.css';
import '../../src/styles/canvas-header.css';
import '../../src/styles/z-layers.css';
import '../../src/styles/popup-menus.css';
import './file.css';

window.addEventListener('message', function connect(event) {
  if (event.source !== window.parent || !event.ports[0]) return;
  window.removeEventListener('message', connect);
  const port = event.ports[0];
  useI18n().setLocale('ru');
  const app = createApp(FileCanvas, { port, initial: event.data });
  app.config.errorHandler = () => port.postMessage({ type: 'failure' });
  app.mount('#app');
  window.addEventListener('pagehide', () => app.unmount(), { once: true });
});
