import { Capacitor } from '@capacitor/core';
import { isDesktop } from '../../desktop/bridge';
import { createMediaReader } from './media';
import { acquireSession, openRuntime, requestError, type Runtime, type TdObject } from './runtime';

export { MAX_FILE_BYTES } from './media';

export interface TelegramAuthState {
  step: 'starting' | 'phone' | 'qr' | 'code' | 'password' | 'email' | 'emailCode' | 'ready' | 'closed' | 'error';
  link?: string;
  error?: string;
}

export interface TelegramWebClientOptions {
  apiId: number;
  apiHash: string;
  onAuth: (state: TelegramAuthState) => void;
  onUpdate: (update: TdObject) => void;
}

export interface TelegramWebClient {
  send(request: TdObject): Promise<any>;
  submit(value: string): Promise<void>;
  requestQr(): Promise<void>;
  close(logout?: boolean): Promise<void>;
  readFile(fileId: number, signal?: AbortSignal): Promise<Blob>;
}

const queries = new Set(['getMe', 'getUser', 'getChat', 'createPrivateChat', 'openChat', 'closeChat', 'loadChats', 'getChatHistory']);
const updates = new Set([
  'updateUser', 'updateNewChat', 'updateChatTitle', 'updateChatPosition', 'updateChatLastMessage',
  'updateChatDraftMessage', 'updateChatHasProtectedContent', 'updateNewMessage', 'updateMessageContent',
  'updateDeleteMessages', 'updateBasicGroup', 'updateSupergroup', 'updateChatRemovedFromList',
]);

function inputRequest(step: TelegramAuthState['step'], value: string): TdObject {
  const text = value.trim();
  if (!(step === 'password' ? value : text)) throw new Error('TELEGRAM_AUTH');
  switch (step) {
    case 'phone': return { '@type': 'setAuthenticationPhoneNumber', phone_number: text };
    case 'code': return { '@type': 'checkAuthenticationCode', code: text };
    case 'password': return { '@type': 'checkAuthenticationPassword', password: value };
    case 'email': return { '@type': 'setAuthenticationEmailAddress', email_address: text };
    case 'emailCode': return {
      '@type': 'checkAuthenticationEmailCode',
      code: { '@type': 'emailAddressAuthenticationCode', code: text },
    };
    default: throw new Error('TELEGRAM_AUTH');
  }
}

function parameters(options: TelegramWebClientOptions, legacy: boolean): TdObject {
  const fields = {
    api_id: options.apiId, api_hash: options.apiHash,
    system_language_code: navigator.language || 'en', device_model: 'Q Space Web',
    system_version: 'Web', application_version: '1.0',
    use_file_database: false, use_chat_info_database: false, use_message_database: false,
    use_secret_chats: false, use_test_dc: false,
  };
  return legacy
    ? { '@type': 'setTdlibParameters', parameters: { '@type': 'tdlibParameters', ...fields } }
    : { '@type': 'setTdlibParameters', ...fields, database_encryption_key: databaseKey() };
}

function databaseKey() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
}

export async function createTelegramWebClient(options: TelegramWebClientOptions): Promise<TelegramWebClient> {
  if (typeof window === 'undefined' || isDesktop() || Capacitor.isNativePlatform()
    || !navigator.locks?.request || !globalThis.crypto?.randomUUID
    || typeof indexedDB === 'undefined' || typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
    throw new Error('TELEGRAM_UNAVAILABLE');
  }
  if (!Number.isSafeInteger(options.apiId) || options.apiId <= 0 || options.apiId > 2147483647
    || !/^[a-f\d]{32}$/i.test(options.apiHash)) throw new Error('TELEGRAM_CONFIG');

  const release = await acquireSession();
  let runtime: Runtime;
  let media: ReturnType<typeof createMediaReader>;
  let state: TelegramAuthState = { step: 'starting' };
  let bootTimer: ReturnType<typeof setTimeout>;
  let closing: Promise<void> | undefined;
  let authPending = false;
  let enteredParameters = false;
  let enteredKey = false;
  let restarting: Promise<void> | undefined;
  let phoneWaiter: { resolve: () => void; reject: (e: Error) => void } | undefined;

  function publish(next: TelegramAuthState) {
    state = next;
    if (next.step !== 'starting') clearTimeout(bootTimer);
    options.onAuth({ ...next });
  }

  function finish(mode: 'close' | 'logOut' | 'terminate', reason?: string) {
    if (closing) return closing;
    clearTimeout(bootTimer);
    window.removeEventListener('pagehide', onPageHide);
    media.stop();
    phoneWaiter?.reject(new Error(reason || 'TELEGRAM_CLOSED'));
    phoneWaiter = undefined;
    if (reason) publish({ step: 'error', error: reason });
    closing = (restarting ?? runtime.stop(mode)).then(() => {
      if (!reason) publish({ step: 'closed' });
    }).catch((error: Error) => {
      publish({ step: 'error', error: error.message });
      throw error;
    }).finally(release);
    return closing;
  }

  function fail(reason: string) {
    void finish('terminate', reason).catch(() => {});
  }

  function onPageHide() {
    // No asynchronous logout is guaranteed when the browser discards a tab.
    void finish('terminate').catch(() => {});
  }

  function initialize(query: TdObject) {
    const active = runtime;
    void active.request(query).catch((error: Error) => {
      if (active === runtime && !closing && !restarting) {
        fail(error.message === 'TELEGRAM_TIMEOUT' ? error.message : 'TELEGRAM_CONFIG');
      }
    });
  }

  function authorize(auth: TdObject) {
    switch (auth?.['@type']) {
      case 'authorizationStateWaitTdlibParameters':
        if (!enteredParameters) {
          enteredParameters = true;
          initialize(parameters(options, runtime.legacy));
        }
        break;
      case 'authorizationStateWaitEncryptionKey':
        if (!enteredKey) {
          enteredKey = true;
          initialize({ '@type': 'checkDatabaseEncryptionKey', encryption_key: databaseKey() });
        }
        break;
      case 'authorizationStateWaitPhoneNumber':
        if (phoneWaiter) {
          state = { step: 'phone' };
          clearTimeout(bootTimer);
          phoneWaiter.resolve();
          phoneWaiter = undefined;
        } else if (state.step !== 'phone') publish({ step: 'phone' });
        break;
      case 'authorizationStateWaitOtherDeviceConfirmation':
        if (typeof auth.link !== 'string' || !/^tg:\/\/login\?token=[A-Za-z0-9_-]{1,512}={0,2}$/.test(auth.link)) {
          return fail('TELEGRAM_AUTH_UNSUPPORTED');
        }
        publish({ step: 'qr', link: auth.link });
        break;
      case 'authorizationStateWaitCode': publish({ step: 'code' }); break;
      case 'authorizationStateWaitPassword': publish({ step: 'password' }); break;
      case 'authorizationStateWaitEmailAddress': publish({ step: 'email' }); break;
      case 'authorizationStateWaitEmailCode': publish({ step: 'emailCode' }); break;
      case 'authorizationStateReady': publish({ step: 'ready' }); break;
      case 'authorizationStateLoggingOut':
      case 'authorizationStateClosing':
      case 'authorizationStateClosed':
        void finish('terminate').catch(() => {});
        break;
      default: fail('TELEGRAM_AUTH_UNSUPPORTED');
    }
  }

  function start() {
    enteredParameters = enteredKey = false;
    runtime = openRuntime(update => {
      if (closing || restarting) return;
      if (update['@type'] === 'updateAuthorizationState') authorize(update.authorization_state);
      else if (updates.has(update['@type'])) options.onUpdate(update);
    }, () => fail('TELEGRAM_RUNTIME'));
    media = createMediaReader(runtime);
    bootTimer = setTimeout(() => fail('TELEGRAM_TIMEOUT'), 30000);
    publish({ step: 'starting' });
  }

  async function authenticate(request: TdObject) {
    if (closing || restarting) throw new Error('TELEGRAM_CLOSED');
    if (authPending) throw new Error('TELEGRAM_BUSY');
    authPending = true;
    const previous = state;
    try {
      await runtime.request(request);
    } catch (error) {
      if (closing) throw new Error('TELEGRAM_CLOSED');
      const reason = (error as Error).message === 'TELEGRAM_TIMEOUT' ? 'TELEGRAM_TIMEOUT' : 'TELEGRAM_AUTH';
      if (state === previous) publish({ ...previous, error: reason });
      throw requestError(error as TdObject, reason);
    } finally {
      authPending = false;
    }
  }

  // TDLib cannot accept a phone number while a QR confirmation is outstanding.
  // Start a fresh instance under the same tab lock and invalidate the previous QR.
  async function resetQr() {
    if (closing || restarting || authPending) throw new Error('TELEGRAM_BUSY');
    media.stop();
    restarting = runtime.stop('logOut');
    publish({ step: 'starting' });
    try {
      await restarting;
    } catch (error) {
      fail((error as Error).message);
      throw error;
    } finally {
      restarting = undefined;
    }
    if (closing) throw new Error('TELEGRAM_CLOSED');
    await new Promise<void>((resolve, reject) => {
      phoneWaiter = { resolve, reject };
      try { start(); } catch { fail('TELEGRAM_RUNTIME'); }
    });
  }

  function ready() {
    if (closing || state.step !== 'ready') throw new Error('TELEGRAM_CLOSED');
  }

  try {
    start();
    window.addEventListener('pagehide', onPageHide);
  } catch {
    release();
    throw new Error('TELEGRAM_RUNTIME');
  }

  return {
    async send(request) {
      ready();
      if (!queries.has(request['@type'])) throw new Error('TELEGRAM_REQUEST_FAILED');
      const result = await runtime.request(request);
      ready();
      return result;
    },
    async submit(value) {
      if (state.step === 'qr') await resetQr();
      await authenticate(inputRequest(state.step, value));
    },
    async requestQr() {
      if (!['phone', 'code', 'email', 'emailCode', 'password'].includes(state.step)) {
        throw new Error('TELEGRAM_AUTH');
      }
      await authenticate({ '@type': 'requestQrCodeAuthentication', other_user_ids: [] });
    },
    close(logout = true) {
      return finish(logout && state.step !== 'starting' ? 'logOut' : 'close');
    },
    async readFile(fileId, signal) {
      ready();
      const file = await media.read(fileId, signal);
      ready();
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return file;
    },
  };
}
