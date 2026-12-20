import type { ExplorerContextMenuCreateOption } from '../components/dashboard/ExplorerContextMenu.vue';
import { qspaceStorageAdapter } from './adapters/qspaceStorageAdapter';
import { yandexStorageAdapter } from './adapters/yandexStorageAdapter';
import {
  getStorageAdapter,
  getStorageCapabilities,
  registerStorageAdapter,
} from './storageRegistry';
import {
  getDisabledCreateReasons,
  type DisabledCreateReasons,
  type ExternalRef,
  type StorageAdapter,
  type StorageCapabilities,
  type StorageCreateFolderResult,
  type StorageCreateMarkdownResult,
  type StorageProviderId,
  type StorageRenameResult,
  type StorageTranslate,
  type StorageUploadHooks,
  type StorageUploadResult,
} from './types';

registerStorageAdapter(qspaceStorageAdapter);
registerStorageAdapter(yandexStorageAdapter);

function requireAdapter(provider: StorageProviderId): StorageAdapter {
  const adapter = getStorageAdapter(provider);
  if (!adapter) {
    throw new Error(`Storage provider "${provider}" is not registered`);
  }
  return adapter;
}

function assertCapability(
  caps: StorageCapabilities,
  key: keyof StorageCapabilities,
  provider: StorageProviderId,
): void {
  if (!caps[key]) {
    throw new Error(`Storage provider "${provider}" does not support "${key}"`);
  }
}

export function getDisabledCreateReasonsForProvider(
  provider: StorageProviderId,
  t: StorageTranslate,
): DisabledCreateReasons {
  return getDisabledCreateReasons(getStorageCapabilities(provider), t);
}

/**
 * Capability-driven create submenu options for ExplorerContextMenu so Q Space
 * and external clouds (Yandex Disk, future Google Drive / iCloud / Telegram)
 * expose a single consistent list derived from `StorageCapabilities`.
 */
export function getCreateOptionsForProvider(
  provider: StorageProviderId,
  t: StorageTranslate,
): ExplorerContextMenuCreateOption[] {
  const caps = getStorageCapabilities(provider);
  const options: ExplorerContextMenuCreateOption[] = [];
  if (caps.canCreateFolder) {
    options.push({ id: 'folder', label: t('createOptionFolder'), icon: 'folder' });
  }
  if (caps.canCreateMarkdown) {
    options.push({ id: 'markdown', label: t('document'), icon: 'markdown' });
  }
  if (caps.canCreateCanvas) {
    options.push({ id: 'canvas', label: t('canvas'), icon: 'canvas' });
  }
  if (caps.canCreateHtml) {
    options.push({ id: 'html', label: t('createOptionHtml'), icon: 'html' });
  }
  if (caps.canCreateBoard) {
    options.push({ id: 'board', label: t('driveBoard'), icon: 'board' });
    options.push({ id: 'sheet', label: t('driveSheet'), icon: 'sheet' });
    options.push({ id: 'wishlist', label: t('driveWishlist'), icon: 'wishlist' });
  }
  if (provider !== 'qspace' && caps.canUpload) {
    options.push({ id: 'upload', label: t('driveUploadFiles'), icon: 'upload' });
  }
  return options;
}

/**
 * Single canonical Explorer action dispatcher across Q Space and all external
 * storage adapters (`T-049` + `B-074`).
 */
export const explorerActions = {
  getCapabilities(provider: StorageProviderId): StorageCapabilities {
    return getStorageCapabilities(provider);
  },

  async createFolder(
    parent: ExternalRef,
    name: string,
  ): Promise<StorageCreateFolderResult> {
    const adapter = requireAdapter(parent.provider);
    assertCapability(adapter.capabilities, 'canCreateFolder', parent.provider);
    return adapter.createFolder(parent, name);
  },

  async createMarkdown(
    parent: ExternalRef,
    title: string,
    content?: string,
  ): Promise<StorageCreateMarkdownResult> {
    const adapter = requireAdapter(parent.provider);
    assertCapability(adapter.capabilities, 'canCreateMarkdown', parent.provider);
    return adapter.createMarkdown(parent, title, content);
  },

  async uploadFiles(
    parent: ExternalRef,
    files: File[],
    hooks?: StorageUploadHooks,
  ): Promise<StorageUploadResult> {
    const adapter = requireAdapter(parent.provider);
    assertCapability(adapter.capabilities, 'canUpload', parent.provider);
    return adapter.uploadFiles(parent, files, hooks);
  },

  async rename(
    target: ExternalRef,
    newName: string,
  ): Promise<StorageRenameResult> {
    const adapter = requireAdapter(target.provider);
    assertCapability(adapter.capabilities, 'canRename', target.provider);
    return adapter.rename(target, newName);
  },

  async move(
    targets: readonly ExternalRef[],
    destination: ExternalRef,
  ): Promise<void> {
    if (!targets.length) return;
    const provider = targets[0]!.provider;
    const adapter = requireAdapter(provider);
    assertCapability(adapter.capabilities, 'canMove', provider);
    return adapter.move(targets, destination);
  },

  async remove(targets: readonly ExternalRef[]): Promise<void> {
    if (!targets.length) return;
    const provider = targets[0]!.provider;
    const adapter = requireAdapter(provider);
    assertCapability(adapter.capabilities, 'canTrash', provider);
    return adapter.remove(targets);
  },
};
