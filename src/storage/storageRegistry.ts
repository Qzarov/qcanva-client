import type { StorageAdapter, StorageCapabilities, StorageProviderId } from './types';

export const STORAGE_CAPABILITY_PROFILES: Readonly<Record<StorageProviderId, Readonly<StorageCapabilities>>> = Object.freeze({
  qspace: Object.freeze({
    canCreateFolder: true,
    canCreateMarkdown: true,
    canCreateCanvas: true,
    canCreateHtml: true,
    canCreateBoard: true,
    canCreateAlbum: true,
    canUpload: true,
    canRename: true,
    canMove: true,
    canTrash: true,
    canShareQSpace: true,
    appendOnly: false,
    allowsDuplicateNames: true,
  }),
  yandex: Object.freeze({
    canCreateFolder: true,
    canCreateMarkdown: true,
    canCreateCanvas: false,
    canCreateHtml: false,
    canCreateBoard: false,
    canCreateAlbum: false,
    canUpload: true,
    canRename: true,
    canMove: true,
    canTrash: true,
    canShareQSpace: true,
    appendOnly: false,
    allowsDuplicateNames: false,
  }),
  gdrive: Object.freeze({
    canCreateFolder: true,
    canCreateMarkdown: true,
    canCreateCanvas: false,
    canCreateHtml: false,
    canCreateBoard: false,
    canCreateAlbum: false,
    canUpload: true,
    canRename: true,
    canMove: true,
    canTrash: true,
    canShareQSpace: true,
    appendOnly: false,
    allowsDuplicateNames: true,
  }),
  telegram: Object.freeze({
    canCreateFolder: false,
    canCreateMarkdown: false,
    canCreateCanvas: false,
    canCreateHtml: false,
    canCreateBoard: false,
    canCreateAlbum: false,
    canUpload: true,
    canRename: false,
    canMove: false,
    canTrash: false,
    canShareQSpace: true,
    appendOnly: true,
    allowsDuplicateNames: true,
  }),
  icloud: Object.freeze({
    canCreateFolder: true,
    canCreateMarkdown: true,
    canCreateCanvas: false,
    canCreateHtml: false,
    canCreateBoard: false,
    canCreateAlbum: false,
    canUpload: true,
    canRename: true,
    canMove: true,
    canTrash: true,
    canShareQSpace: true,
    appendOnly: false,
    allowsDuplicateNames: false,
  }),
});

const adapters = new Map<StorageProviderId, StorageAdapter>();

export function registerStorageAdapter(adapter: StorageAdapter): void {
  adapters.set(adapter.id, adapter);
}

export function getStorageAdapter(provider: StorageProviderId): StorageAdapter | null {
  return adapters.get(provider) ?? null;
}

export function getStorageCapabilities(provider: StorageProviderId): StorageCapabilities {
  const registered = adapters.get(provider);
  if (registered) {
    return { ...registered.capabilities };
  }
  return { ...STORAGE_CAPABILITY_PROFILES[provider] };
}

export function listStorageProviders(): StorageProviderId[] {
  return ['qspace', 'yandex', 'gdrive', 'telegram', 'icloud'];
}

export function listRegisteredStorageAdapters(): StorageAdapter[] {
  return [...adapters.values()];
}
