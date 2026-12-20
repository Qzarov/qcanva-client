import type { MessageKey } from '../composables/useI18n';

export type StorageProviderId = 'qspace' | 'yandex' | 'gdrive' | 'telegram' | 'icloud';

/**
 * Provider-agnostic reference to a folder, file, or resource across Q Space
 * and external clouds (path-primary Yandex, ID-primary Google Drive / iCloud,
 * append-only message-primary Telegram, and qspace-agent sync roots).
 */
export interface ExternalRef {
  provider: StorageProviderId;
  accountId?: string | null;
  path?: string | null;
  externalId?: string | null;
  folderId?: string | null;
}

export interface StorageCapabilities {
  canCreateFolder: boolean;
  canCreateMarkdown: boolean;
  canCreateCanvas: boolean;
  canCreateHtml: boolean;
  canCreateBoard: boolean;
  canCreateAlbum: boolean;
  canUpload: boolean;
  canRename: boolean;
  canMove: boolean;
  canTrash: boolean;
  canShareQSpace: boolean;
  appendOnly: boolean;
  allowsDuplicateNames: boolean;
}

export type AddDialogCapabilityKey = 'folder' | 'doc' | 'canvas' | 'html' | 'board' | 'album' | 'upload';

export type DisabledCreateReasons = Partial<Record<AddDialogCapabilityKey, string>>;

export type StorageTranslate = (key: MessageKey) => string;

/**
 * Computes human-readable disable reasons for `DashboardAddDialog`'s
 * `:disabled-items` prop so unsupported creation tiles stay visible with an
 * explanation instead of being hidden silently.
 */
export function getDisabledCreateReasons(
  caps: StorageCapabilities,
  t: StorageTranslate,
): DisabledCreateReasons {
  const reasons: DisabledCreateReasons = {};
  const qspaceOnly = t('storageActionQSpaceOnly');
  const cloudUnavailable = caps.appendOnly
    ? t('storageActionAppendOnlyReason')
    : t('storageActionUnavailableInCloud');

  if (!caps.canCreateFolder) reasons.folder = cloudUnavailable;
  if (!caps.canCreateMarkdown) reasons.doc = cloudUnavailable;
  if (!caps.canCreateCanvas) reasons.canvas = qspaceOnly;
  if (!caps.canCreateHtml) reasons.html = qspaceOnly;
  if (!caps.canCreateBoard) reasons.board = qspaceOnly;
  if (!caps.canCreateAlbum) reasons.album = qspaceOnly;
  if (!caps.canUpload) reasons.upload = cloudUnavailable;

  return reasons;
}

export interface StorageCreateFolderResult {
  id?: string;
  path?: string;
  name: string;
}

export interface StorageCreateMarkdownResult {
  id?: string;
  slug?: string | null;
  path?: string;
  name: string;
}

export interface StorageRenameResult {
  id?: string;
  path?: string;
  name: string;
}

export interface StorageUploadHooks {
  uploadQSpace?: (files: File[], folderId?: string) => Promise<string[] | void>;
  uploadYandex?: (files: File[], path: string) => Promise<void>;
  onProgress?: (file: File, percent: number) => void;
}

export interface StorageUploadResult {
  uploaded: number;
  paths?: string[];
  fileIds?: string[];
}

export interface StorageAdapter {
  readonly id: StorageProviderId;
  readonly capabilities: StorageCapabilities;
  createFolder(parent: ExternalRef, name: string): Promise<StorageCreateFolderResult>;
  createMarkdown(
    parent: ExternalRef,
    title: string,
    content?: string,
  ): Promise<StorageCreateMarkdownResult>;
  uploadFiles(
    parent: ExternalRef,
    files: File[],
    hooks?: StorageUploadHooks,
  ): Promise<StorageUploadResult>;
  rename(target: ExternalRef, newName: string): Promise<StorageRenameResult>;
  move(targets: readonly ExternalRef[], destination: ExternalRef): Promise<void>;
  remove(targets: readonly ExternalRef[]): Promise<void>;
}
