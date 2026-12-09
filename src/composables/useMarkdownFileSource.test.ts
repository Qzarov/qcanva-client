// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from '../api/drive';
import { yandexDisk } from '../api/yandexDisk';
import {
  clearMarkdownFileSourcesForTests,
  getMarkdownFileSource,
  registerMarkdownFileSource,
  restoreMarkdownFileSource,
} from './useMarkdownFileSource';

vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    downloadDriveFile: vi.fn().mockResolvedValue('http://localhost:3001/api/drive/files/f-1?token=t'),
    driveApi: {
      ...actual.driveApi,
      getFileMeta: vi.fn(),
      getDownloadLink: vi.fn(),
    },
  };
});

vi.mock('../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/yandexDisk')>();
  return {
    ...actual,
    downloadYandexLink: vi.fn(),
    yandexDisk: {
      ...actual.yandexDisk,
      downloadLink: vi.fn(),
    },
  };
});

describe('useMarkdownFileSource', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearMarkdownFileSourcesForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers and retrieves file sources by key', () => {
    const key = registerMarkdownFileSource({
      key: 'drive-file:f-1',
      name: 'Guide.md',
      loadText: async () => '# Guide',
      download: () => {},
    });
    expect(key).toBe('drive-file:f-1');
    expect(getMarkdownFileSource(key)?.name).toBe('Guide.md');
    expect(getMarkdownFileSource('missing')).toBeNull();
  });

  it('restores a read-only drive-file source using getFileMeta and getDownloadLink', async () => {
    vi.mocked(driveApi.getFileMeta).mockResolvedValue({
      id: 'f-42',
      name: 'Architecture.md',
      updatedAt: '2026-12-01T10:00:00Z',
      createdAt: '2026-12-01T10:00:00Z',
      deletedAt: null,
      folderId: 'folder-1',
      hash: 'sha-1',
      hubCopy: true,
      mime: 'text/markdown',
      ownerId: 'u-1',
      replicas: [],
      sizeBytes: 120,
      availableFrom: ['hub'],
    });
    vi.mocked(driveApi.getDownloadLink).mockResolvedValue({
      url: '/api/drive/files/f-42?token=tok',
      expiresAt: '',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('# Architecture', { status: 200 }));

    const source = await restoreMarkdownFileSource('drive-file:f-42');
    expect(source).not.toBeNull();
    expect(source?.name).toBe('Architecture.md');
    expect(source?.date).toBe('2026-12-01T10:00:00Z');
    expect(source?.save).toBeUndefined();
    expect(source?.openAsDocument).toBeUndefined();

    const text = await source!.loadText();
    expect(text).toBe('# Architecture');
    expect(driveApi.getDownloadLink).toHaveBeenCalledWith('f-42');

    await source!.download();
    const { downloadDriveFile } = await import('../api/drive');
    expect(downloadDriveFile).toHaveBeenCalledWith('f-42', 'Architecture.md');
  });

  it('falls back to id-based name when drive getFileMeta fails', async () => {
    vi.mocked(driveApi.getFileMeta).mockRejectedValueOnce(new Error('Meta unavailable'));
    const source = await restoreMarkdownFileSource('drive-file:f-99');
    expect(source).not.toBeNull();
    expect(source?.name).toBe('f-99.md');
  });

  it('restores a read-only yandex source via yandexDisk.downloadLink', async () => {
    vi.mocked(yandexDisk.downloadLink).mockResolvedValue({
      href: 'https://downloader.disk.yandex.ru/disk/notes.md',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('# Yandex Note', { status: 200 }));

    const source = await restoreMarkdownFileSource('yandex:/Docs/notes.md');
    expect(source).not.toBeNull();
    expect(source?.name).toBe('notes.md');
    expect(source?.save).toBeUndefined();
    expect(source?.openAsDocument).toBeUndefined();

    const text = await source!.loadText();
    expect(text).toBe('# Yandex Note');
    expect(yandexDisk.downloadLink).toHaveBeenCalledWith('/Docs/notes.md');

    await source!.download();
    const { downloadYandexLink } = await import('../api/yandexDisk');
    expect(downloadYandexLink).toHaveBeenCalledWith('https://downloader.disk.yandex.ru/disk/notes.md', 'notes.md');
  });

  it('returns null for unknown or empty keys', async () => {
    expect(await restoreMarkdownFileSource('')).toBeNull();
    expect(await restoreMarkdownFileSource('drive-file:')).toBeNull();
    expect(await restoreMarkdownFileSource('yandex:')).toBeNull();
    expect(await restoreMarkdownFileSource('q:file:f-1')).toBeNull();
  });
});
