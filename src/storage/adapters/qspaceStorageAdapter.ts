import { resourceFolders, textDocuments } from '../../api/client';
import { driveApi } from '../../api/drive';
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

function resolveParentFolderId(ref: ExternalRef): string | null {
  const id = (ref.folderId ?? ref.externalId ?? '').trim();
  if (!id || id === 'root') return null;
  return id;
}

export const qspaceStorageAdapter: StorageAdapter = {
  id: 'qspace',
  capabilities: { ...STORAGE_CAPABILITY_PROFILES.qspace },

  async createFolder(parent: ExternalRef, name: string): Promise<StorageCreateFolderResult> {
    const trimmed = name.trim();
    const created = await resourceFolders.create(trimmed, resolveParentFolderId(parent));
    return {
      id: created?.id,
      name: created?.name ?? trimmed,
    };
  },

  async createMarkdown(
    parent: ExternalRef,
    title: string,
  ): Promise<StorageCreateMarkdownResult> {
    const trimmed = title.trim();
    const folderId = resolveParentFolderId(parent) ?? undefined;
    const doc = await textDocuments.create({ title: trimmed, folderId });
    return {
      id: doc.id,
      slug: doc.slug ?? null,
      name: doc.title || trimmed,
    };
  },

  async uploadFiles(
    parent: ExternalRef,
    files: File[],
    hooks?: StorageUploadHooks,
  ): Promise<StorageUploadResult> {
    if (!files.length) return { uploaded: 0, fileIds: [] };
    const folderId = resolveParentFolderId(parent) ?? undefined;
    if (hooks?.uploadQSpace) {
      const ids = await hooks.uploadQSpace(files, folderId);
      return {
        uploaded: files.length,
        fileIds: Array.isArray(ids) ? ids : undefined,
      };
    }
    const targetFolder = folderId || 'root';
    const fileIds: string[] = [];
    for (const file of files) {
      const handle = driveApi.uploadFile(targetFolder, file, {
        onProgress: hooks?.onProgress ? (pct) => hooks.onProgress!(file, pct) : undefined,
      });
      const res = await handle.promise;
      for (const item of res?.items ?? []) {
        if (item.id) fileIds.push(item.id);
      }
    }
    return { uploaded: files.length, fileIds };
  },

  async rename(target: ExternalRef, newName: string): Promise<StorageRenameResult> {
    const trimmed = newName.trim();
    if (target.folderId && !target.externalId) {
      await resourceFolders.rename(target.folderId, trimmed);
      return { id: target.folderId, name: trimmed };
    }
    const fileId = (target.externalId ?? '').trim();
    if (!fileId) {
      throw new Error('Missing Q Space target identifier for rename');
    }
    await driveApi.renameFile(fileId, trimmed);
    return { id: fileId, name: trimmed };
  },

  async move(targets: readonly ExternalRef[], destination: ExternalRef): Promise<void> {
    const destFolderId = resolveParentFolderId(destination);
    for (const target of targets) {
      if (target.folderId && !target.externalId) {
        await resourceFolders.moveFolder(target.folderId, destFolderId);
      } else if (target.externalId) {
        await driveApi.moveFile(target.externalId, destFolderId);
      }
    }
  },

  async remove(targets: readonly ExternalRef[]): Promise<void> {
    for (const target of targets) {
      if (target.folderId && !target.externalId) {
        await resourceFolders.delete(target.folderId);
      } else if (target.externalId) {
        await driveApi.trashFile(target.externalId);
      }
    }
  },
};
