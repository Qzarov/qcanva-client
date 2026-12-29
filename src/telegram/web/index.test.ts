import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTelegramWebClient, MAX_FILE_BYTES, type TelegramAuthState, type TelegramWebClient } from './index';

type Message = Record<string, any>;
const native = vi.hoisted(() => vi.fn(() => false));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: native } }));

const states: TelegramAuthState[] = [];
const updates: Message[] = [];
const deleted: string[] = [];
const options = {
  apiId: 42, apiHash: '0'.repeat(32),
  onAuth: (s: TelegramAuthState) => states.push(s),
  onUpdate: (update: Message) => updates.push(update),
};
let held = false;
let client: TelegramWebClient;
let worker: FakeWorker;
let blocked = false;
class FakeWorker {
  sent: Message[] = [];
  terminated = false;
  autoDelete = true;
  onmessage: ((event: { data: Message }) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  url: string;

  constructor(url: string | URL) { this.url = String(url); worker = this; }
  postMessage(message: Message) {
    this.sent.push(message);
    if (this.autoDelete && message['@type'] === 'deleteFile') this.reply();
  }
  terminate() { this.terminated = true; }
  emit(data: Message) { this.onmessage?.({ data }); }
  auth(step: string, props: Message = {}) {
    this.emit({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationState' + step, ...props } });
  }
  last() { return this.sent[this.sent.length - 1]!; }
  reply(message: Message = { '@type': 'ok' }, request = this.last()) {
    this.emit({ ...message, '@extra': request['@extra'] });
  }
  start(version = '1.8.73') {
    this.emit({ '@type': 'qspaceTdweb', version });
    this.emit({ '@type': 'inited' });
    this.emit({ '@type': 'fsInited' });
    this.auth('WaitTdlibParameters');
    this.reply();
    this.auth('WaitPhoneNumber');
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  states.length = updates.length = deleted.length = 0;
  native.mockReturnValue(false);
  held = blocked = false;
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout: globalThis.setTimeout, location: { origin: 'https://app.test' } }));
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('navigator', { locks: {
    async request(_name: string, options: LockOptions, callback: (lock: object | null) => Promise<void>) {
      expect(options.ifAvailable).toBe(true);
      if (held) return callback(null);
      held = true;
      try { await callback({}); } finally { held = false; }
    },
  } });
  vi.stubGlobal('indexedDB', {
    deleteDatabase(name: string) {
      deleted.push(name);
      const request = {} as IDBOpenDBRequest;
      void Promise.resolve().then(() => {
        if (blocked) request.onblocked?.call(request, new Event('blocked') as IDBVersionChangeEvent);
        else request.onsuccess?.call(request, new Event('success'));
      });
      return request;
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function connect(ready = true) {
  client = await createTelegramWebClient(options);
  worker.start();
  if (ready) worker.auth('Ready');
}

describe('tdweb bootstrap', () => {
  it('fails closed for native shells, invalid settings and unavailable locks', async () => {
    native.mockReturnValue(true);
    await expect(createTelegramWebClient(options)).rejects.toThrow('TELEGRAM_UNAVAILABLE');
    native.mockReturnValue(false);
    Object.assign(window, { __TAURI_INTERNALS__: {} });
    await expect(createTelegramWebClient(options)).rejects.toThrow('TELEGRAM_UNAVAILABLE');
    Object.assign(window, { __TAURI_INTERNALS__: null });
    await expect(createTelegramWebClient({ ...options, apiId: 0 })).rejects.toThrow('TELEGRAM_CONFIG');
    await expect(createTelegramWebClient({ ...options, apiHash: '' })).rejects.toThrow('TELEGRAM_CONFIG');
    await connect();
    await expect(createTelegramWebClient(options)).rejects.toThrow('TELEGRAM_BUSY');
  });

  it('uses same-origin assets and a fresh in-memory database key for modern TDLib', async () => {
    await connect(false);
    expect(worker.url).toBe('https://app.test/vendor/tdweb/runtime.worker.js');
    expect(worker.sent[0]).toMatchObject({ '@type': 'init', options: {
      mode: 'wasm', readOnly: true, useDatabase: false, logVerbosityLevel: 0, jsLogVerbosityLevel: 0,
    } });
    expect(worker.sent[1]).toMatchObject({ '@type': 'start' });
    const request = worker.last();
    expect(request).toMatchObject({ '@type': 'setTdlibParameters', api_id: 42, use_secret_chats: false });
    expect(atob(request.database_encryption_key)).toHaveLength(32);
    expect(request.parameters).toBeUndefined();
    expect(states[states.length - 1]).toEqual({ step: 'phone' });
    worker.auth('WaitTdlibParameters');
    expect(worker.sent.filter(m => m['@type'] === 'setTdlibParameters')).toHaveLength(1);
  });

  it('answers legacy nested parameters and encryption challenge exactly once', async () => {
    client = await createTelegramWebClient(options);
    worker.emit({ '@type': 'qspaceTdweb', version: '1.8.0' });
    worker.emit({ '@type': 'inited' });
    worker.emit({ '@type': 'fsInited' });
    worker.auth('WaitTdlibParameters');
    expect(worker.last()).toMatchObject({ '@type': 'setTdlibParameters', parameters: {
      '@type': 'tdlibParameters', api_id: 42, use_message_database: false,
    } });
    worker.reply();
    worker.auth('WaitEncryptionKey');
    expect(worker.last()['@type']).toBe('checkDatabaseEncryptionKey');
    expect(atob(worker.last().encryption_key)).toHaveLength(32);
    worker.reply();
    worker.auth('WaitPhoneNumber');
    expect(states[states.length - 1]?.step).toBe('phone');
  });

  it('terminates on missing assets, worker failure or initialization timeout', async () => {
    client = await createTelegramWebClient(options);
    worker.onerror?.(new Event('error'));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(worker.terminated).toBe(true);
    expect(states[states.length - 1]).toMatchObject({ step: 'error', error: 'TELEGRAM_RUNTIME' });
    client = await createTelegramWebClient(options);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(worker.terminated).toBe(true);
    expect(states[states.length - 1]?.error).toBe('TELEGRAM_TIMEOUT');
  });
});

describe('authorization', () => {
  it('routes only the requested kind of input and keeps password whitespace', async () => {
    await connect(false);
    for (const [step, input, expected] of [
      ['WaitPhoneNumber', ' +123 ', { '@type': 'setAuthenticationPhoneNumber', phone_number: '+123' }],
      ['WaitEmailAddress', ' a@example.test ', { '@type': 'setAuthenticationEmailAddress', email_address: 'a@example.test' }],
      ['WaitEmailCode', ' 08 ', { '@type': 'checkAuthenticationEmailCode', code: { '@type': 'emailAddressAuthenticationCode', code: '08' } }],
      ['WaitCode', ' 0010 ', { '@type': 'checkAuthenticationCode', code: '0010' }],
      ['WaitPassword', '  x ', { '@type': 'checkAuthenticationPassword', password: '  x ' }],
    ] as const) {
      worker.auth(step);
      const submitted = client.submit(input);
      expect(worker.last()).toMatchObject(expected);
      worker.reply();
      await submitted;
    }
    worker.auth('Ready');
    expect(states[states.length - 1]).toEqual({ step: 'ready' });
    await expect(client.submit('invalid')).rejects.toThrow('TELEGRAM_AUTH');
  });

  it('replaces expiring QR links and never sends invalid links or raw auth updates to the page', async () => {
    await connect(false);
    const qr = client.requestQr();
    expect(worker.last()).toMatchObject({ '@type': 'requestQrCodeAuthentication', other_user_ids: [] });
    worker.reply();
    await qr;
    for (const link of ['tg://login?token=test_0', 'tg://login?token=test-1']) {
      worker.auth('WaitOtherDeviceConfirmation', { link });
      expect(states[states.length - 1]).toEqual({ step: 'qr', link });
    }
    worker.auth('WaitOtherDeviceConfirmation', { link: 'https://invalid.test/?token=private' });
    expect(states[states.length - 1]?.error).toBe('TELEGRAM_AUTH_UNSUPPORTED');
    expect(updates).toEqual([]);
    expect(JSON.stringify(states)).not.toContain('private');
  });

  it('replaces the worker before switching an outstanding QR to phone', async () => {
    await connect(false);
    worker.auth('WaitOtherDeviceConfirmation', { link: 'tg://login?token=test_0' });
    const first = worker;
    const submitted = client.submit('123');
    first.reply();
    first.auth('Closed');
    await vi.advanceTimersByTimeAsync(0);
    expect(first.terminated).toBe(true);
    expect(worker).not.toBe(first);
    worker.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.last()).toMatchObject({ '@type': 'setAuthenticationPhoneNumber', phone_number: '123' });
    worker.reply();
    await submitted;
    first.auth('Ready');
    expect(states[states.length - 1]?.step).not.toBe('ready');
  });

  it('keeps a failed code retryable and ignores a late failure from an earlier step', async () => {
    await connect(false);
    worker.auth('WaitCode');
    const failed = client.submit('123');
    worker.reply({ '@type': 'error', code: 400, message: 'private text' });
    await expect(failed).rejects.toThrow('TELEGRAM_AUTH');
    expect(states[states.length - 1]).toEqual({ step: 'code', error: 'TELEGRAM_AUTH' });
    const next = client.submit('456');
    worker.auth('WaitPassword');
    worker.reply({ '@type': 'error', code: 400, message: 'private text' });
    await expect(next).rejects.toThrow('TELEGRAM_AUTH');
    expect(states[states.length - 1]).toEqual({ step: 'password' });
  });

  it('limits public commands and preserves numeric history and flood-control errors', async () => {
    await connect(false);
    await expect(client.send({ '@type': 'getMe' })).rejects.toThrow();
    worker.auth('Ready');
    await expect(client.send({ '@type': 'sendMessage' })).rejects.toThrow();
    const end = client.send({ '@type': 'loadChats' });
    worker.reply({ '@type': 'error', code: 404, message: 'hidden' });
    await expect(end).rejects.toMatchObject({ code: 404, message: 'TELEGRAM_REQUEST_FAILED' });
    const flood = client.send({ '@type': 'getChatHistory' });
    worker.reply({ '@type': 'error', code: 429, message: 'Too Many Requests: retry after 20' });
    await expect(flood).rejects.toMatchObject({ code: 429, retry_after: 20, retryAt: Date.now() + 20000 });
  });
});

describe('temporary session and file lifetime', () => {
  it('revokes immediately, waits for logout and closed, then deletes only its own databases', async () => {
    await connect();
    const original = worker.sent[0]!.options.instanceName;
    const pending = client.send({ '@type': 'getMe' });
    const request = worker.last();
    const closed = client.close(true);
    expect(worker.last()['@type']).toBe('logOut');
    worker.reply({ '@type': 'user' }, request);
    worker.emit({ '@type': 'updateNewChat' });
    await expect(pending).rejects.toThrow('TELEGRAM_CLOSED');
    worker.reply();
    expect(worker.terminated).toBe(false);
    worker.auth('Closed');
    await closed;
    expect(worker.terminated).toBe(true);
    expect(deleted.sort()).toEqual([original, '/' + original + '/dbfs'].sort());
    expect(updates).toEqual([]);
    expect(states[states.length - 1]).toEqual({ step: 'closed' });
    await connect();
    expect(worker.sent[0]!.options.instanceName).not.toBe(original);
  });

  it('does not claim logout if there is no closed event', async () => {
    await connect();
    const result = expect(client.close()).rejects.toThrow('TELEGRAM_LOGOUT_UNCONFIRMED');
    worker.reply();
    await vi.advanceTimersByTimeAsync(30_000);
    await result;
    expect(worker.terminated).toBe(true);
    expect(deleted).toHaveLength(2);
  });

  it('reports blocked IndexedDB deletion and releases its lock', async () => {
    await connect();
    blocked = true;
    const result = expect(client.close(false)).rejects.toThrow('TELEGRAM_CLEANUP_FAILED');
    expect(worker.last()['@type']).toBe('close');
    worker.reply();
    worker.auth('Closed');
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(held).toBe(false);
  });

  it('reads a complete file by its local TDLib path and returns a Blob', async () => {
    await connect();
    const file = client.readFile(7);
    expect(worker.last()).toMatchObject({ '@type': 'getFile', file_id: 7 });
    worker.reply({ '@type': 'file', id: 7, size: 3, local: { is_downloading_completed: false } });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.last()).toMatchObject({ '@type': 'downloadFile', file_id: 7, synchronous: true });
    expect(worker.last().limit).toBeLessThanOrEqual(MAX_FILE_BYTES + 1);
    worker.reply({ '@type': 'file', id: 7, size: 3, local: { path: '/file', is_downloading_completed: true } });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.last()).toMatchObject({ '@type': 'readFilePart', path: '/file', count: 3 });
    worker.reply({ '@type': 'filePart', data: new Uint8Array([65, 66, 67]) });
    expect(await (await file).text()).toBe('ABC');
    expect(worker.last()).toMatchObject({ '@type': 'deleteFile', file_id: 7 });
    await expect(client.send({ '@type': 'deleteFile', file_id: 7 })).rejects.toThrow('TELEGRAM_REQUEST_FAILED');
  });

  it('limits active reads to two until deletion, and closes queued reads immediately', async () => {
    await connect();
    worker.autoDelete = false;
    const first = client.readFile(1);
    const query = worker.last();
    const second = expect(client.readFile(2)).rejects.toThrow('TELEGRAM_CLOSED');
    const third = expect(client.readFile(3)).rejects.toThrow('TELEGRAM_CLOSED');
    const fourth = expect(client.readFile(4)).rejects.toThrow('TELEGRAM_CLOSED');
    const ids = () => worker.sent.filter(q => q['@type'] === 'getFile').map(q => q.file_id);
    expect(ids()).toEqual([1, 2]);
    worker.reply({ '@type': 'file', id: 1, size: 1, local: { path: '/one', is_downloading_completed: true } }, query);
    await vi.advanceTimersByTimeAsync(0);
    worker.reply({ '@type': 'filePart', data: new Uint8Array([1]) });
    expect((await first).size).toBe(1);
    expect(ids()).toEqual([1, 2]);
    expect(worker.last()['@type']).toBe('deleteFile');
    worker.reply();
    await vi.advanceTimersByTimeAsync(0);
    expect(ids()).toEqual([1, 2, 3]);
    const shutdown = client.close(false);
    worker.reply();
    worker.auth('Closed');
    await Promise.all([second, third, fourth, shutdown]);
    expect(ids()).toEqual([1, 2, 3]);
  });

  it('shares a download, independently aborts one reader, and removes the local file once', async () => {
    await connect();
    const abort = new AbortController();
    const first = client.readFile(7, abort.signal);
    const second = client.readFile(7);
    const third = client.readFile(7);
    expect(worker.sent.filter(q => q['@type'] === 'getFile')).toHaveLength(1);
    worker.reply({ '@type': 'file', id: 7, size: 1, local: {} });
    await vi.advanceTimersByTimeAsync(0);
    abort.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.last()['@type']).toBe('downloadFile');
    worker.reply({ '@type': 'file', id: 7, size: 1, local: { path: '/one', is_downloading_completed: true } });
    await vi.advanceTimersByTimeAsync(0);
    worker.reply({ '@type': 'filePart', data: new Uint8Array([70]) });
    expect(await (await second).text()).toBe('F');
    expect(await third).toBe(await second);
    expect(worker.sent.filter(q => q['@type'] === 'deleteFile')).toHaveLength(1);
  });

  it('cleans partially read files on timeout and retries only after cleanup', async () => {
    await connect();
    worker.autoDelete = false;
    const first = expect(client.readFile(8)).rejects.toThrow('TELEGRAM_TIMEOUT');
    worker.reply({ '@type': 'file', id: 8, size: 3, local: { path: '/file', is_downloading_completed: true } });
    await vi.advanceTimersByTimeAsync(31000);
    await first;
    const retry = expect(client.readFile(8)).rejects.toThrow('TELEGRAM_REQUEST_FAILED');
    expect(worker.last()).toMatchObject({ '@type': 'deleteFile', file_id: 8 });
    worker.reply();
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.last()['@type']).toBe('getFile');
    worker.reply({ '@type': 'error', code: 400 });
    await retry;
  });

  it('suspends media only when freeing cached bytes times out, leaving chat history usable', async () => {
    await connect();
    worker.autoDelete = false;
    const first = client.readFile(8);
    worker.reply({ '@type': 'file', id: 8, size: 1, local: { path: '/file', is_downloading_completed: true } });
    await vi.advanceTimersByTimeAsync(0);
    worker.reply({ '@type': 'filePart', data: new Uint8Array([70]) });
    expect((await first).size).toBe(1);
    const retry = expect(client.readFile(8)).rejects.toThrow('TELEGRAM_CLEANUP_FAILED');
    expect(worker.last()).toMatchObject({ '@type': 'deleteFile', file_id: 8 });
    await vi.advanceTimersByTimeAsync(5000);
    await retry;
    await expect(client.readFile(9)).rejects.toThrow('TELEGRAM_CLEANUP_FAILED');
    expect(worker.sent.filter(q => q['@type'] === 'getFile')).toHaveLength(1);
    const history = client.send({ '@type': 'getChatHistory' });
    worker.reply({ '@type': 'messages' });
    await expect(history).resolves.toMatchObject({ '@type': 'messages' });
  });

  it('refuses oversized, empty and partial files', async () => {
    await connect();
    for (const [size, expected] of [[MAX_FILE_BYTES + 1, 'TOO_LARGE'], [0, 'UNAVAILABLE']] as const) {
      const file = client.readFile(7);
      worker.reply({ '@type': 'file', id: 7, size, local: { path: '/file', is_downloading_completed: true } });
      await expect(file).rejects.toThrow('TELEGRAM_FILE_' + expected);
    }
    const file = client.readFile(7);
    worker.reply({ '@type': 'file', id: 7, size: 2, local: { path: '/file', is_downloading_completed: true } });
    await vi.advanceTimersByTimeAsync(0);
    worker.reply({ '@type': 'filePart', data: new Uint8Array([1]) });
    await expect(file).rejects.toThrow('TELEGRAM_FILE_UNAVAILABLE');
  });

  it('does not expose bytes from a shared buffer or continue a read after close', async () => {
    await connect();
    const part = client.readFile(7);
    worker.reply({ '@type': 'file', id: 7, size: 1, local: { path: '/file', is_downloading_completed: true } });
    await vi.advanceTimersByTimeAsync(0);
    worker.reply({ '@type': 'filePart', data: new Uint8Array(new SharedArrayBuffer(1)) });
    await expect(part).rejects.toThrow('TELEGRAM_FILE_UNAVAILABLE');
    const late = expect(client.readFile(8)).rejects.toThrow('TELEGRAM_CLOSED');
    worker.reply({ '@type': 'file', id: 8, size: 8, local: {} });
    const closed = client.close(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.last()['@type']).toBe('close');
    worker.reply();
    worker.auth('Closed');
    await closed;
    await late;
  });

  it('aborts, cancels the active download, and ignores its late response', async () => {
    await connect();
    const abort = new AbortController();
    const file = client.readFile(9, abort.signal);
    worker.reply({ '@type': 'file', id: 9, size: 8, local: {} });
    await vi.advanceTimersByTimeAsync(0);
    const download = worker.last();
    abort.abort();
    await expect(file).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.last()).toMatchObject({ '@type': 'cancelDownloadFile', file_id: 9 });
    worker.reply();
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.last()).toMatchObject({ '@type': 'deleteFile', file_id: 9 });
    worker.reply({ '@type': 'file', id: 9, size: 8, local: { path: '/file', is_downloading_completed: true } }, download);
    expect(updates).toEqual([]);
  });
});
