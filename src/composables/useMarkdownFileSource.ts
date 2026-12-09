import { onAuthCleared } from '../api/client';
import { downloadDriveFile, driveApi, resolveDownloadUrl } from '../api/drive';
import { downloadYandexLink, yandexDisk } from '../api/yandexDisk';
import { fetchMarkdownTextFromUrl } from '../documents/markdown-viewer';

export type MarkdownViewerSaveOptions = {
  force?: boolean;
  currentHash?: string;
};

export type MarkdownViewerItem = {
  key: string;
  name: string;
  date?: string | null;
  loadText: () => Promise<string>;
  download: () => void | Promise<void>;
  save?: (content: string, options?: MarkdownViewerSaveOptions) => Promise<void>;
  bindAsDocument?: () => Promise<void>;
  openAsDocument?: (content: string, title: string) => Promise<void>;
  openAsDocumentMode?: 'bind' | 'import';
};

/** URL-safe base64 (no padding) of a source key, so it stays one clean path segment. */
export function encodeFileSourceKey(key: string): string {
  const bytes = new TextEncoder().encode(key);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Inverse of encodeFileSourceKey; returns '' for a malformed value. */
export function decodeFileSourceKey(encoded: string): string {
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) return '';
  try {
    const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return '';
  }
}

const MAX_REGISTRY_ENTRIES = 50;
const registry = new Map<string, MarkdownViewerItem>();

let authHookInstalled = false;

export function registerMarkdownFileSource(item: MarkdownViewerItem): string {
  if (!authHookInstalled) {
    authHookInstalled = true;
    onAuthCleared(() => registry.clear());
  }
  registry.delete(item.key);
  registry.set(item.key, item);
  while (registry.size > MAX_REGISTRY_ENTRIES) {
    const oldest = registry.keys().next().value;
    if (oldest === undefined) break;
    registry.delete(oldest);
  }
  return item.key;
}

export function getMarkdownFileSource(key: string): MarkdownViewerItem | null {
  return registry.get(key) ?? null;
}

export function clearMarkdownFileSourcesForTests(): void {
  registry.clear();
}

export async function restoreMarkdownFileSource(key: string): Promise<MarkdownViewerItem | null> {
  if (!key) return null;

  const driveFilePrefix = key.startsWith('drive-file:') ? 'drive-file:' : key.startsWith('q:file:') ? 'q:file:' : null;
  if (driveFilePrefix) {
    const fileId = key.slice(driveFilePrefix.length);
    if (!fileId) return null;
    let name = `${fileId}.md`;
    let date: string | null = null;
    try {
      const meta = await driveApi.getFileMeta(fileId);
      if (meta?.name) name = meta.name;
      if (meta?.updatedAt) date = meta.updatedAt;
    } catch {
      // Fall back to ID-derived filename when metadata is unavailable.
    }
    return {
      key,
      name,
      date,
      loadText: async () => {
        const { url } = await driveApi.getDownloadLink(fileId);
        return fetchMarkdownTextFromUrl(resolveDownloadUrl(url));
      },
      download: async () => {
        await downloadDriveFile(fileId, name);
      },
    };
  }

  if (key.startsWith('yandex:')) {
    const yandexPath = key.slice('yandex:'.length);
    if (!yandexPath) return null;
    const name = yandexPath.split('/').filter(Boolean).pop() || yandexPath;
    return {
      key,
      name,
      date: null,
      loadText: async () => {
        const { href } = await yandexDisk.downloadLink(yandexPath);
        return fetchMarkdownTextFromUrl(href, { referrerPolicy: 'no-referrer' });
      },
      download: async () => {
        const { href } = await yandexDisk.downloadLink(yandexPath);
        downloadYandexLink(href, name);
      },
    };
  }

  return null;
}
