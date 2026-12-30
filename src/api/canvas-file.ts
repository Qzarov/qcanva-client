import { driveApi, resolveDownloadUrl } from './drive';

export const CANVAS_PREVIEW_LIMIT = 10 * 1024 * 1024;

/** Read the signed Drive response only. The size in metadata can be stale. */
export async function readCanvasFile(id: string, signal: AbortSignal): Promise<string> {
  const { url } = await driveApi.getDownloadLink(id);
  signal.throwIfAborted();
  const response = await fetch(resolveDownloadUrl(url), { signal, referrerPolicy: 'no-referrer', cache: 'no-store' });
  if (response.status !== 200 || !response.body) {
    void response.body?.cancel().catch(() => {});
    throw new Error('Cannot read canvas');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let count = 0;
  let text = '';
  try {
    if (Number(response.headers.get('content-length')) > CANVAS_PREVIEW_LIMIT) throw new RangeError();
    for (;;) {
      const next = await reader.read();
      if (next.done) return text + decoder.decode();
      count += next.value.byteLength;
      if (count > CANVAS_PREVIEW_LIMIT) throw new RangeError();
      text += decoder.decode(next.value, { stream: true });
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
