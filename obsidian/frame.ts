import { css, js } from 'virtual:qspace-editor';

/** A private document per pane isolates the client's global styles, SVG IDs and keyboard listeners.
 * Only the bundled code runs. No network, parent DOM, storage, forms, popups or file access.
 */
export class EditorFrame {
  private readonly port: MessagePort;
  readonly element: HTMLIFrameElement;
  private token = 0;
  private pending = new Map<number, (ok: boolean) => void>();
  ready = false;

  constructor(
    container: HTMLElement,
    options: object,
    receive: (message: any) => void,
    bundle = { css, js, title: 'Q Space Canvas' },
  ) {
    const frame = (this.element = container.ownerDocument.createElement('iframe'));
    const channel = new MessageChannel();
    this.port = channel.port1;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'flushed') this.pending.get(data.token)?.(true);
      else if (data.type === 'released') {
        this.ready = false;
        this.pending.forEach((finish) => finish(true));
      } else {
        if (data.type === 'ready') this.ready = true;
        receive(data);
      }
    };
    frame.className = 'qspace-frame';
    frame.title = bundle.title;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    const nonce = crypto.randomUUID().replace(/-/g, '');
    const policy =
      "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'nonce-" +
      nonce +
      "'; base-uri 'none'; form-action 'none'";
    frame.onload = () => {
      frame.onload = null;
      frame.contentWindow?.postMessage(options, '*', [channel.port2]);
    };
    // Only trusted, build-time assets are placed in srcdoc. Document data travels via structured clone.
    frame.srcdoc =
      '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
      policy +
      '"><style>' +
      bundle.css.replace(/<\/style/gi, '<\\/style') +
      '</style></head><body><div id="app"></div>' +
      '<script nonce="' +
      nonce +
      '">' +
      bundle.js.replace(/<\/script/gi, '<\\/script') +
      '</script></body></html>';
    container.appendChild(frame);
  }
  post(type: string, params: object = {}) {
    this.port.postMessage({ type, ...params });
  }
  async flush() {
    if (!this.ready) return;
    for (const ms of [700, 1500]) {
      const token = ++this.token;
      const ok = await new Promise<boolean>((resolve) => {
        const finish = (ok: boolean) => {
          clearTimeout(timer);
          this.pending.delete(token);
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), ms);
        this.pending.set(token, finish);
        this.post('flush', { token });
      });
      if (ok) return;
    }
    throw Error('Редактор не подтвердил последнюю правку. Проверьте сохранённую версию и черновик.');
  }
  close() {
    this.element.onload = null;
    this.port.close();
    this.pending.forEach((finish) => finish(false));
    this.element.remove();
  }
}
