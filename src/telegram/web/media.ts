import type { Runtime, TdObject } from './runtime';

export const MAX_FILE_BYTES = 32 * 1024 * 1024;

function checkFile(file: TdObject, id: number) {
  if (file['@type'] !== 'file' || file.id !== id) throw new Error('TELEGRAM_FILE_UNAVAILABLE');
  if (Math.max(file.size ?? 0, file.expected_size ?? 0, file.local?.downloaded_size ?? 0) > MAX_FILE_BYTES) {
    throw new Error('TELEGRAM_FILE_TOO_LARGE');
  }
}

async function readMedia(runtime: Runtime, fileId: number, file: TdObject, signal: AbortSignal): Promise<Blob> {
  checkFile(file, fileId);
  if (!file.local?.is_downloading_completed) {
    try {
      file = await runtime.request({
        '@type': 'downloadFile', file_id: fileId, priority: 16, offset: 0,
        limit: MAX_FILE_BYTES + 1, synchronous: true,
      }, signal, 90000);
    } catch (error) {
      if (signal.aborted || (error as Error).message === 'TELEGRAM_TIMEOUT') {
        await runtime.request({
          '@type': 'cancelDownloadFile', file_id: fileId, only_if_pending: false,
        }, undefined, 3000).catch(() => {});
      }
      throw error;
    }
    checkFile(file, fileId);
  }
  const size = file.size || file.local?.downloaded_size;
  if (!file.local?.is_downloading_completed || !file.local.path || !Number.isSafeInteger(size)
      || size <= 0 || size > MAX_FILE_BYTES || (file.local.downloaded_size != null && file.local.downloaded_size !== size)) {
    throw new Error('TELEGRAM_FILE_UNAVAILABLE');
  }
  const part = await runtime.request({
    '@type': 'readFilePart', path: file.local.path, offset: 0, count: size,
  }, signal);
  if (part['@type'] !== 'filePart' || !(part.data instanceof Uint8Array) || part.data.byteLength !== size
      || !(part.data.buffer instanceof ArrayBuffer) || part.data.buffer.byteLength !== size) {
    throw new Error('TELEGRAM_FILE_UNAVAILABLE');
  }
  return new Blob([part.data.buffer]);
}

type Reader = (result: Blob | Error) => void;
interface Job {
  id: number;
  controller: AbortController;
  readers: Set<Reader>;
}

// The worker stores files in MEMFS. A slot remains occupied until the local
// copy is discarded, even after the Blob has already reached the caller.
export function createMediaReader(runtime: Runtime) {
  const jobs = new Map<number, Job>();
  const active = new Map<number, Job>();
  let closed = false;
  let cleanupFailed = false;

  function pump() {
    for (const job of jobs.values()) {
      if (closed) break;
      if (active.get(job.id) === job) continue;
      if (cleanupFailed) {
        jobs.delete(job.id);
        for (const reader of job.readers) reader(new Error('TELEGRAM_CLEANUP_FAILED'));
        continue;
      }
      if (active.size >= 2) break;
      if (active.has(job.id)) continue;
      active.set(job.id, job);
      void run(job);
    }
  }

  async function run(job: Job) {
    let result: Blob | Error;
    const signal = job.controller.signal;
    let evict = false;
    try {
      const file = await runtime.request({ '@type': 'getFile', file_id: job.id }, signal);
      evict = file['@type'] === 'file' && file.id === job.id;
      result = await readMedia(runtime, job.id, file, signal);
    } catch (error) {
      result = error instanceof Error ? error : new Error('TELEGRAM_FILE_UNAVAILABLE');
    }
    if (jobs.get(job.id) === job) jobs.delete(job.id);
    for (const reader of job.readers) reader(result);
    job.readers.clear();
    if (closed) return; // Worker termination releases the whole in-memory filesystem.
    // TDLib deleteFile only evicts this device's cached bytes. It is not a
    // message or account action and is never exposed through public send().
    if (evict) {
      try {
        const reply = await runtime.request({ '@type': 'deleteFile', file_id: job.id }, undefined, 5000);
        if (reply['@type'] !== 'ok') cleanupFailed = true;
      } catch {
        // Keep chat history usable but never grow an unbounded cache after
        // eviction fails. Already active jobs still perform their own cleanup.
        cleanupFailed = true;
      }
    }
    active.delete(job.id);
    pump();
  }

  function read(fileId: number, signal?: AbortSignal): Promise<Blob> {
    return new Promise((resolve, reject) => {
      if (closed) return reject(new Error('TELEGRAM_CLOSED'));
      if (cleanupFailed) return reject(new Error('TELEGRAM_CLEANUP_FAILED'));
      if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
      if (!Number.isSafeInteger(fileId) || fileId <= 0) return reject(new Error('TELEGRAM_FILE_UNAVAILABLE'));
      const job: Job = jobs.get(fileId) ?? { id: fileId, controller: new AbortController(), readers: new Set() };
      jobs.set(fileId, job);
      const receive: Reader = result => {
        signal?.removeEventListener('abort', abort);
        if (result instanceof Blob) resolve(result);
        else reject(result);
      };
      const abort = () => {
        job.readers.delete(receive);
        if (!job.readers.size) {
          jobs.delete(fileId);
          job.controller.abort();
        }
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal?.addEventListener('abort', abort, { once: true });
      job.readers.add(receive);
      pump();
    });
  }

  function stop() {
    closed = true;
    for (const job of jobs.values()) {
      job.controller.abort();
      for (const reader of job.readers) reader(new Error('TELEGRAM_CLOSED'));
      job.readers.clear();
    }
    jobs.clear();
    active.clear();
  }

  return { read, stop };
}
