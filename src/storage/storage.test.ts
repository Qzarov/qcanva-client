// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resourceFolders, textDocuments } from '../api/client';
import { driveApi } from '../api/drive';
import { yandexDisk, uploadYandexFile } from '../api/yandexDisk';
import { useI18n } from '../composables/useI18n';
import { qspaceStorageAdapter } from './adapters/qspaceStorageAdapter';
import { yandexStorageAdapter } from './adapters/yandexStorageAdapter';
import {
  explorerActions,
  getCreateOptionsForProvider,
  getDisabledCreateReasonsForProvider,
} from './explorerActions';
import {
  getStorageAdapter,
  getStorageCapabilities,
  listStorageProviders,
  registerStorageAdapter,
  STORAGE_CAPABILITY_PROFILES,
} from './storageRegistry';
import { getDisabledCreateReasons, type StorageAdapter } from './types';

vi.mock('../api/client', () => ({
  onAuthCleared: vi.fn(),
  resourceFolders: {
    create: vi.fn().mockResolvedValue({ id: 'fld-new', name: 'New Folder' }),
    rename: vi.fn().mockResolvedValue({ id: 'fld-1', name: 'Renamed' }),
    moveFolder: vi.fn().mockResolvedValue({ id: 'fld-1', parentId: 'fld-dest' }),
    delete: vi.fn().mockResolvedValue({ deleted: true }),
  },
  textDocuments: {
    create: vi.fn().mockResolvedValue({ id: 'doc-new', slug: 'new-doc', title: 'Notes' }),
  },
}));

vi.mock('../api/drive', () => ({
  driveApi: {
    uploadFile: vi.fn(() => ({
      abort: vi.fn(),
      promise: Promise.resolve({ items: [{ id: 'df-up-1' }] }),
    })),
    renameFile: vi.fn().mockResolvedValue({ id: 'df-1', name: 'renamed.pdf' }),
    moveFile: vi.fn().mockResolvedValue({ id: 'df-1', folderId: 'fld-dest' }),
    trashFile: vi.fn().mockResolvedValue({ id: 'df-1', deletedAt: '2026-12-19T00:00:00Z' }),
  },
}));

vi.mock('../api/yandexDisk', () => ({
  joinYandexPath: (base: string, name: string) => {
    const cleanBase = base === '/' ? '' : base.replace(/\/+$/, '');
    const cleanName = name.replace(/^\/+/, '');
    return `${cleanBase}/${cleanName}` || '/';
  },
  yandexParentPath: (raw: string) => {
    const idx = raw.lastIndexOf('/');
    return idx <= 0 ? '/' : raw.slice(0, idx);
  },
  onYandexDisconnected: vi.fn(() => () => {}),
  settleYandexOutcome: vi.fn(async (outcome: unknown) => outcome),
  uploadYandexFile: vi.fn(() => ({
    abort: vi.fn(),
    promise: Promise.resolve({ path: '/Фото/note.md' }),
  })),
  yandexDisk: {
    createFolder: vi.fn().mockResolvedValue({ path: '/Фото/New', name: 'New', type: 'dir' }),
    rename: vi.fn().mockResolvedValue({ path: '/Фото/Renamed', status: 'success' }),
    move: vi.fn().mockResolvedValue({ status: 'success' }),
    remove: vi.fn().mockResolvedValue({ status: 'success' }),
  },
}));

describe('storage capability profiles, registry, and explorerActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerStorageAdapter(qspaceStorageAdapter);
    registerStorageAdapter(yandexStorageAdapter);
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    registerStorageAdapter(qspaceStorageAdapter);
    registerStorageAdapter(yandexStorageAdapter);
  });

  it('exposes capability profiles for qspace, yandex, gdrive, telegram, and icloud', () => {
    expect(listStorageProviders()).toEqual(['qspace', 'yandex', 'gdrive', 'telegram', 'icloud']);

    expect(STORAGE_CAPABILITY_PROFILES.qspace).toMatchObject({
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
    });

    expect(getStorageCapabilities('yandex')).toMatchObject({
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
      appendOnly: false,
      allowsDuplicateNames: false,
    });

    expect(getStorageCapabilities('gdrive')).toMatchObject({
      canCreateFolder: true,
      canCreateMarkdown: true,
      canCreateCanvas: false,
      canUpload: true,
      appendOnly: false,
      allowsDuplicateNames: true,
    });

    expect(getStorageCapabilities('telegram')).toMatchObject({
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
      appendOnly: true,
      allowsDuplicateNames: true,
    });

    expect(getStorageCapabilities('icloud')).toMatchObject({
      canCreateFolder: true,
      canCreateMarkdown: true,
      canCreateCanvas: false,
      canUpload: true,
      appendOnly: false,
      allowsDuplicateNames: false,
    });
  });

  it('computes disabled reasons for yandex and telegram in both ru and en', () => {
    const { t, setLocale } = useI18n();

    setLocale('ru');
    const yandexRu = getDisabledCreateReasons(getStorageCapabilities('yandex'), t);
    expect(yandexRu).toEqual({
      canvas: 'Доступно в папках Q Space',
      html: 'Доступно в папках Q Space',
      board: 'Доступно в папках Q Space',
      album: 'Доступно в папках Q Space',
    });
    expect(yandexRu.folder).toBeUndefined();
    expect(yandexRu.doc).toBeUndefined();
    expect(yandexRu.upload).toBeUndefined();

    const tgRu = getDisabledCreateReasons(getStorageCapabilities('telegram'), t);
    expect(tgRu).toEqual({
      folder: 'Недоступно в режиме только добавления',
      doc: 'Недоступно в режиме только добавления',
      canvas: 'Доступно в папках Q Space',
      html: 'Доступно в папках Q Space',
      board: 'Доступно в папках Q Space',
      album: 'Доступно в папках Q Space',
    });
    expect(tgRu.upload).toBeUndefined();

    setLocale('en');
    const yandexEn = getDisabledCreateReasonsForProvider('yandex', t);
    expect(yandexEn).toEqual({
      canvas: 'Available in Q Space folders',
      html: 'Available in Q Space folders',
      board: 'Available in Q Space folders',
      album: 'Available in Q Space folders',
    });

    const tgEn = getDisabledCreateReasonsForProvider('telegram', t);
    expect(tgEn).toEqual({
      folder: 'Unavailable in append-only storage',
      doc: 'Unavailable in append-only storage',
      canvas: 'Available in Q Space folders',
      html: 'Available in Q Space folders',
      board: 'Available in Q Space folders',
      album: 'Available in Q Space folders',
    });
  });

  it('returns capability-filtered context create options for yandex vs qspace', () => {
    const { t } = useI18n();
    const yandexIds = getCreateOptionsForProvider('yandex', t).map((o) => o.id);
    expect(yandexIds).toEqual(['folder', 'markdown', 'upload']);

    const qspaceIds = getCreateOptionsForProvider('qspace', t).map((o) => o.id);
    expect(qspaceIds).toEqual(['folder', 'markdown', 'canvas', 'html', 'board', 'sheet', 'wishlist']);
  });

  it('dispatches createFolder, createMarkdown, uploadFiles, rename, move, and remove for qspace', async () => {
    const folderRes = await explorerActions.createFolder({ provider: 'qspace', folderId: 'parent-1' }, '  Projects  ');
    expect(resourceFolders.create).toHaveBeenCalledWith('Projects', 'parent-1');
    expect(folderRes).toEqual({ id: 'fld-new', name: 'New Folder' });

    const docRes = await explorerActions.createMarkdown({ provider: 'qspace', folderId: 'root' }, '  Plan  ');
    expect(textDocuments.create).toHaveBeenCalledWith({ title: 'Plan', folderId: undefined });
    expect(docRes).toEqual({ id: 'doc-new', slug: 'new-doc', name: 'Notes' });

    const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    const uploadRes = await explorerActions.uploadFiles({ provider: 'qspace', folderId: 'fld-1' }, [file]);
    expect(driveApi.uploadFile).toHaveBeenCalledWith('fld-1', file, { onProgress: undefined });
    expect(uploadRes).toEqual({ uploaded: 1, fileIds: ['df-up-1'] });

    await explorerActions.rename({ provider: 'qspace', folderId: 'fld-1' }, 'New Name');
    expect(resourceFolders.rename).toHaveBeenCalledWith('fld-1', 'New Name');

    await explorerActions.rename({ provider: 'qspace', externalId: 'df-1' }, 'file2.pdf');
    expect(driveApi.renameFile).toHaveBeenCalledWith('df-1', 'file2.pdf');

    await explorerActions.move(
      [
        { provider: 'qspace', folderId: 'fld-1' },
        { provider: 'qspace', externalId: 'df-1' },
      ],
      { provider: 'qspace', folderId: 'fld-dest' },
    );
    expect(resourceFolders.moveFolder).toHaveBeenCalledWith('fld-1', 'fld-dest');
    expect(driveApi.moveFile).toHaveBeenCalledWith('df-1', 'fld-dest');

    await explorerActions.remove([
      { provider: 'qspace', folderId: 'fld-1' },
      { provider: 'qspace', externalId: 'df-1' },
    ]);
    expect(resourceFolders.delete).toHaveBeenCalledWith('fld-1');
    expect(driveApi.trashFile).toHaveBeenCalledWith('df-1');
  });

  it('dispatches createFolder, createMarkdown, uploadFiles, rename, move, and remove for yandex', async () => {
    const folderRes = await explorerActions.createFolder({ provider: 'yandex', path: '/Фото' }, 'Лето');
    expect(yandexDisk.createFolder).toHaveBeenCalledWith('/Фото/Лето');
    expect(folderRes).toEqual({ path: '/Фото/Лето', name: 'Лето' });

    const docRes = await explorerActions.createMarkdown({ provider: 'yandex', path: '/Фото' }, 'Заметка');
    expect(uploadYandexFile).toHaveBeenCalledTimes(1);
    const [uploadPath, uploadedFile] = vi.mocked(uploadYandexFile).mock.calls[0]!;
    expect(uploadPath).toBe('/Фото/Заметка.md');
    expect(uploadedFile.name).toBe('Заметка.md');
    expect(docRes).toEqual({ path: '/Фото/Заметка.md', name: 'Заметка.md' });

    const file = new File(['img'], 'pic.jpg', { type: 'image/jpeg' });
    const uploadRes = await explorerActions.uploadFiles({ provider: 'yandex', path: '/Фото' }, [file]);
    expect(uploadRes).toEqual({ uploaded: 1, paths: ['/Фото/pic.jpg'] });

    await explorerActions.rename({ provider: 'yandex', path: '/Фото/old.jpg' }, 'new.jpg');
    expect(yandexDisk.rename).toHaveBeenCalledWith('/Фото/old.jpg', 'new.jpg');

    await explorerActions.move(
      [{ provider: 'yandex', path: '/Фото/a.jpg' }],
      { provider: 'yandex', path: '/Архив' },
    );
    expect(yandexDisk.move).toHaveBeenCalledWith('/Фото/a.jpg', '/Архив/a.jpg');

    await explorerActions.remove([{ provider: 'yandex', path: '/Фото/a.jpg' }]);
    expect(yandexDisk.remove).toHaveBeenCalledWith('/Фото/a.jpg');
  });

  it('throws capability errors for unsupported actions on custom registered read-only or append-only adapters', async () => {
    const appendOnlyTelegram: StorageAdapter = {
      id: 'telegram',
      capabilities: { ...STORAGE_CAPABILITY_PROFILES.telegram },
      createFolder: vi.fn(),
      createMarkdown: vi.fn(),
      uploadFiles: vi.fn(async () => ({ uploaded: 1 })),
      rename: vi.fn(),
      move: vi.fn(),
      remove: vi.fn(),
    };
    registerStorageAdapter(appendOnlyTelegram);
    expect(getStorageAdapter('telegram')).toBe(appendOnlyTelegram);

    await expect(explorerActions.createFolder({ provider: 'telegram' }, 'Folder')).rejects.toThrow(
      'Storage provider "telegram" does not support "canCreateFolder"',
    );
    await expect(explorerActions.createMarkdown({ provider: 'telegram' }, 'Note')).rejects.toThrow(
      'Storage provider "telegram" does not support "canCreateMarkdown"',
    );
    await expect(explorerActions.rename({ provider: 'telegram', externalId: 'msg-1' }, 'x')).rejects.toThrow(
      'Storage provider "telegram" does not support "canRename"',
    );
    await expect(
      explorerActions.move([{ provider: 'telegram', externalId: 'msg-1' }], { provider: 'telegram' }),
    ).rejects.toThrow('Storage provider "telegram" does not support "canMove"');
    await expect(explorerActions.remove([{ provider: 'telegram', externalId: 'msg-1' }])).rejects.toThrow(
      'Storage provider "telegram" does not support "canTrash"',
    );

    const uploadRes = await explorerActions.uploadFiles({ provider: 'telegram' }, [
      new File(['hi'], 'hi.txt'),
    ]);
    expect(uploadRes).toEqual({ uploaded: 1 });
  });
});
