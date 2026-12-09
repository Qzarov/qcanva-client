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

const registry = new Map<string, MarkdownViewerItem>();

export function registerMarkdownFileSource(item: MarkdownViewerItem): string {
  registry.set(item.key, item);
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

  if (key.startsWith('drive-file:')) {
    const fileId = key.slice('drive-file:'.length);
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
