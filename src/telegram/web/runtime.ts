// Only the dedicated worker knows about tdweb's message framing and MEMFS.
// scripts/telegram-install-tdweb.mjs prepares its same-origin entry point.
export type TdObject = Record<string, any>;
type Pending = {
  resolve: (value: TdObject) => void;
  reject: (error: Error) => void;
};

export function requestError(response: TdObject, reason = 'TELEGRAM_REQUEST_FAILED'): Error {
  const code = response.code;
  const error = new Error(reason);
  if (![401, 403, 404, 429].includes(code)) return error;
  Object.assign(error, { code });
  if (code === 429) {
    const seconds = Number(response.retry_after ?? /(?:FLOOD_WAIT_|retry after )(\d{1,8})\b/i.exec(
      typeof response.message === 'string' ? response.message : '',
    )?.[1]);
    if (Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 86400 * 365) {
      Object.assign(error, { retry_after: seconds, retryAt: Date.now() + seconds * 1000 });
    }
  }
  return error;
}

export function acquireSession(): Promise<() => void> {
  return new Promise((resolve, reject) => {
    void navigator.locks.request('qspace-telegram-web', { ifAvailable: true }, lock => {
      if (!lock) {
        reject(new Error('TELEGRAM_BUSY'));
        return;
      }
      return new Promise<void>(release => resolve(release));
    }).catch(() => reject(new Error('TELEGRAM_UNAVAILABLE')));
  });
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    const timer = setTimeout(reject, 3000);
    request.onsuccess = () => { clearTimeout(timer); resolve(); };
    request.onblocked = request.onerror = () => { clearTimeout(timer); reject(); };
  });
}

export function openRuntime(onUpdate: (update: TdObject) => void, onFailure: () => void) {
  const instanceName = 'qspace-tg-' + crypto.randomUUID();
  const base = new URL(import.meta.env.BASE_URL, window.location.origin);
  const url = new URL('vendor/tdweb/runtime.worker.js', base);
  if (url.origin !== window.location.origin) throw new Error('TELEGRAM_RUNTIME');
  const worker = new Worker(url);
  const pending = new Map<number, Pending>();
  let nextId = 0;
  let initialized = false;
  let version = '';
  let stopping = false;
  let closedReceived = false;
  let resolveClosed: () => void;
  const closed = new Promise<void>(resolve => { resolveClosed = resolve; });

  function request(query: TdObject, signal?: AbortSignal, timeout = 30000): Promise<TdObject> {
    return new Promise((resolve, reject) => {
      if (stopping && query['@type'] !== 'close' && query['@type'] !== 'logOut') {
        return reject(new Error('TELEGRAM_CLOSED'));
      }
      if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
      const id = ++nextId;
      const abort = () => pending.get(id)?.reject(new DOMException('Aborted', 'AbortError'));
      const timer = setTimeout(() => pending.get(id)?.reject(new Error('TELEGRAM_TIMEOUT')), timeout);
      function clear() {
        clearTimeout(timer);
        pending.delete(id);
        signal?.removeEventListener('abort', abort);
      }
      pending.set(id, {
        resolve: value => { clear(); resolve(value); },
        reject: error => { clear(); reject(error); },
      });
      signal?.addEventListener('abort', abort, { once: true });
      try {
        worker.postMessage({ ...query, '@extra': id });
      } catch {
        pending.get(id)?.reject(new Error('TELEGRAM_REQUEST_FAILED'));
      }
    });
  }

  worker.onerror = event => { event.preventDefault(); onFailure(); };
  worker.onmessageerror = onFailure;
  worker.onmessage = ({ data }: MessageEvent<TdObject>) => {
    if (!data || typeof data !== 'object') return;
    if ('@extra' in data) {
      const callback = pending.get(data['@extra']);
      if (data['@type'] === 'error') callback?.reject(requestError(data));
      else callback?.resolve(data);
      return;
    }
    if (data['@type'] === 'updateAuthorizationState'
      && data.authorization_state?.['@type'] === 'authorizationStateClosed') {
      closedReceived = true;
      resolveClosed();
    }
    if (stopping) return;
    switch (data['@type']) {
      case 'qspaceTdweb':
        if (version || !['1.8.0', '1.8.73'].includes(data.version)) return onFailure();
        version = data.version;
        worker.postMessage({ '@type': 'init', options: {
          instanceName, mode: 'wasm', useDatabase: false, readOnly: true,
          jsLogVerbosityLevel: 0, logVerbosityLevel: 0,
        } });
        break;
      case 'inited':
        if (!version) return onFailure();
        worker.postMessage({ '@type': 'start' });
        break;
      case 'fsInited':
        initialized = true;
        break;
      case 'updateFatalError':
        onFailure();
        break;
      default:
        if (initialized) onUpdate(data);
    }
  };

  function cancelAll() {
    for (const callback of pending.values()) callback.reject(new Error('TELEGRAM_CLOSED'));
  }

  async function stop(mode: 'logOut' | 'close' | 'terminate') {
    stopping = true;
    cancelAll();
    let confirmed = false;
    if (initialized && mode !== 'terminate') {
      let timer: number | undefined;
      try {
        // An accepted logOut alone does not confirm authorizationStateClosed.
        const result = await Promise.race([
          Promise.all([request({ '@type': mode }), closed]),
          new Promise<undefined>(resolve => { timer = window.setTimeout(resolve, 5000); }),
        ]);
        confirmed = result?.[0]['@type'] === 'ok';
      } catch {
        // Force local teardown even when offline or closing before authorization.
      } finally {
        clearTimeout(timer);
      }
    }
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    worker.terminate();
    cancelAll();
    const cleanup = await Promise.allSettled([
      deleteDatabase(instanceName), deleteDatabase('/' + instanceName + '/dbfs'),
    ]);
    if (mode === 'logOut' && !confirmed) throw new Error('TELEGRAM_LOGOUT_UNCONFIRMED');
    if (cleanup.some(result => result.status === 'rejected')) throw new Error('TELEGRAM_CLEANUP_FAILED');
  }

  return { request, stop, get closedReceived() { return closedReceived; }, get legacy() { return version === '1.8.0'; } };
}

export type Runtime = ReturnType<typeof openRuntime>;
