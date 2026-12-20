import {
  joinYandexPath,
  settleYandexOutcome,
  uploadYandexFile,
  yandexDisk,
} from '../../api/yandexDisk';
import { invalidateYandexMediaLibrary } from '../../composables/useYandexMediaLibrary';
import { STORAGE_CAPABILITY_PROFILES } from '../storageRegistry';
import type {
  ExternalRef,
  StorageAdapter,
  StorageCreateFolderResult,
  StorageCreateMarkdownResult,
  StorageRenameResult,
  StorageUploadHooks,
  StorageUploadResult,
} from '../types';

export function normalizeYandexTargetPath(raw?: string | null): string {
  const cleaned = (raw ?? '').replace(/^disk:/, '').trim();
  if (!cleaned || cleaned === '/') return '/';
  const withLeading = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return withLeading.replace(/\/+$/, '') || '/';
}

function assertValidYandexSegmentName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.includes('/')) {
    const err = new Error('Invalid Yandex Disk name');
    (err as Error & { code?: string }).code = 'yandex_bad_name';
    throw err;
  }
  return trimmed;
}

export const yandexStorageAdapter: StorageAdapter = {
  id: 'yandex',
  capabilities: { ...STORAGE_CAPABILITY_PROFILES.yandex },

  async createFolder(parent: ExternalRef, name: string): Promise<StorageCreateFolderResult> {
    const safeName = assertValidYandexSegmentName(name);
    const parentPath = normalizeYandexTargetPath(parent.path);
    const fullPath = joinYandexPath(parentPath, safeName);
    await yandexDisk.createFolder(fullPath);
    invalidateYandexMediaLibrary();
    return {
      path: fullPath,
      name: safeName,
    };
  },

  async createMarkdown(
    parent: ExternalRef,
    title: string,
    content?: string,
  ): Promise<StorageCreateMarkdownResult> {
    const safeTitle = assertValidYandexSegmentName(title);
    const fileName = /\.md$/i.test(safeTitle) ? safeTitle : `${safeTitle}.md`;
    const baseName = fileName.replace(/\.md$/i, '') || safeTitle;
    const parentPath = normalizeYandexTargetPath(parent.path);
    const fullPath = joinYandexPath(parentPath, fileName);
    const body = content !== undefined ? content : `# ${baseName}\n`;
    const file = new File([body], fileName, { type: 'text/markdown' });
    await uploadYandexFile(fullPath, file).promise;
    invalidateYandexMediaLibrary();
    return {
      path: fullPath,
      name: fileName,
    };
  },

  async uploadFiles(
    parent: ExternalRef,
    files: File[],
    hooks?: StorageUploadHooks,
  ): Promise<StorageUploadResult> {
    if (!files.length) return { uploaded: 0, paths: [] };
    const parentPath = normalizeYandexTargetPath(parent.path);
    if (hooks?.uploadYandex) {
      await hooks.uploadYandex(files, parentPath);
      return {
        uploaded: files.length,
        paths: files.map((file) => joinYandexPath(parentPath, file.name)),
      };
    }
    const uploadedPaths: string[] = [];
    for (const file of files) {
      const targetPath = joinYandexPath(parentPath, file.name);
      await uploadYandexFile(
        targetPath,
        file,
        hooks?.onProgress ? (pct) => hooks.onProgress!(file, pct) : undefined,
      ).promise;
      uploadedPaths.push(targetPath);
    }
    invalidateYandexMediaLibrary();
    return {
      uploaded: uploadedPaths.length,
      paths: uploadedPaths,
    };
  },

  async rename(target: ExternalRef, newName: string): Promise<StorageRenameResult> {
    const safeName = assertValidYandexSegmentName(newName);
    const sourcePath = normalizeYandexTargetPath(target.path);
    const outcome = await yandexDisk.rename(sourcePath, safeName);
    await settleYandexOutcome(outcome);
    invalidateYandexMediaLibrary();
    return {
      path: outcome.path,
      name: safeName,
    };
  },

  async move(targets: readonly ExternalRef[], destination: ExternalRef): Promise<void> {
    const destDir = normalizeYandexTargetPath(destination.path);
    for (const target of targets) {
      const from = normalizeYandexTargetPath(target.path);
      const base = from.split('/').filter(Boolean).pop();
      if (!base) continue;
      const to = joinYandexPath(destDir, base);
      await settleYandexOutcome(await yandexDisk.move(from, to));
    }
    invalidateYandexMediaLibrary();
  },

  async remove(targets: readonly ExternalRef[]): Promise<void> {
    for (const target of targets) {
      const targetPath = normalizeYandexTargetPath(target.path);
      await settleYandexOutcome(await yandexDisk.remove(targetPath));
    }
    invalidateYandexMediaLibrary();
  },
};
