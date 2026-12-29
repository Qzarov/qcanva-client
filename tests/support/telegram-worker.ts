import type { Page } from '@playwright/test';
import { PNG } from './fake-dashboard-server';

export const peers = [
  { id: 870020001, title: 'QA-Orbit' },
  { id: 870020002, title: 'QA-Comet' },
  { id: 870020003, title: 'QA-Unselected' },
];
export const phone = '+00070002000';
export const code = '780020';

declare global {
  interface Window {
    tdTest: { workers: number; terminated: number; history: number[]; unexpected: string[] };
  }
}

// Substitute just the dedicated tdweb Worker. Exercise the real web client,
// runtime framing, authorization, history projection and local file reader.
export async function installTelegramWorker(page: Page) {
  await page.addInitScript(({ peers, png, phone, code }) => {
    const log = window.tdTest = { workers: 0, terminated: 0, history: [] as number[], unexpected: [] as string[] };
    const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
    const file = (id: number) => ({
      '@type': 'file', id, size: bytes.length,
      local: { can_be_downloaded: true, is_downloading_completed: true, path: '/qa/' + id },
    });
    class FixtureWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      constructor() {
        log.workers++;
        queueMicrotask(() => this.emit({ '@type': 'qspaceTdweb', version: '1.8.73' }));
      }
      emit(data: object) {
        this.onmessage?.(new MessageEvent('message', { data }));
      }
      auth(step: string) {
        this.emit({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationState' + step } });
      }
      terminate() { log.terminated++; this.onmessage = null; }
      postMessage(request: Record<string, any>) {
        const reply = (data: object = { '@type': 'ok' }) => this.emit({ ...data, '@extra': request['@extra'] });
        queueMicrotask(() => {
          switch (request['@type']) {
            case 'init': return this.emit({ '@type': 'inited' });
            case 'start':
              this.emit({ '@type': 'fsInited' });
              return this.auth('WaitTdlibParameters');
            case 'setTdlibParameters':
              reply();
              return this.auth('WaitPhoneNumber');
            case 'setAuthenticationPhoneNumber':
              if (request.phone_number !== phone) break;
              reply();
              return this.auth('WaitCode');
            case 'checkAuthenticationCode':
              if (request.code !== code) break;
              reply();
              return this.auth('Ready');
            case 'getMe': return reply({ '@type': 'user', id: 700020, first_name: 'QA-Visitor' });
            case 'createPrivateChat':
              if (request.user_id !== 700020 || request.force !== false) break;
              return reply({
                '@type': 'chat', id: 700020, title: 'QA-Visitor', positions: [],
                type: { '@type': 'chatTypePrivate', user_id: 700020 },
              });
            case 'openChat': case 'closeChat':
              if (!peers.slice(0, 2).some(peer => peer.id === request.chat_id)) break;
              return reply();
            case 'loadChats':
              peers.forEach(({ id, title }, i) => this.emit({ '@type': 'updateNewChat', chat: {
                '@type': 'chat', id, title, type: { '@type': 'chatTypePrivate', user_id: id },
                positions: [{ list: { '@type': 'chatListMain' }, order: String(100 - i) }],
              } }));
              return reply();
            case 'getChatHistory': {
              const i = peers.findIndex(peer => peer.id === request.chat_id);
              if (i < 0) break;
              log.history.push(request.chat_id);
              const message = {
                '@type': 'message', chat_id: request.chat_id, date: 1798459200 - i * 60,
                can_be_saved: true, sender_id: { '@type': 'messageSenderUser', user_id: request.chat_id },
              };
              const title = peers[i]!.title;
              return reply({ '@type': 'messages', messages: request.from_message_id ? [] : [
                { ...message, id: 77102002, content: { '@type': 'messagePhoto', caption: { text: title + ' photo' },
                  photo: { sizes: [{ width: 800, height: 600, photo: file(66002000 + i * 2) },
                    { width: 80, height: 60, photo: file(66002001 + i * 2) }] } } },
                { ...message, id: 77102001, content: { '@type': 'messageText', text: { text: title + ' message' } } },
              ] });
            }
            case 'deleteFile': return reply();
            case 'getFile': return reply(file(request.file_id));
            case 'readFilePart': return reply({ '@type': 'filePart', data: bytes.slice() });
            case 'close': case 'logOut':
              reply();
              return this.auth('Closed');
          }
          log.unexpected.push(request['@type']);
          reply({ '@type': 'error', code: 400 });
        });
      }
    }

    window.Worker = new Proxy(window.Worker, {
      construct(target, args) {
        const url = new URL(String(args[0]), location.href);
        if (url.origin === location.origin && url.pathname === '/vendor/tdweb/runtime.worker.js') {
          return new FixtureWorker();
        }
        return Reflect.construct(target, args);
      },
    });
  }, { peers, phone, code, png: PNG.toString('base64') });
}
