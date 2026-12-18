// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearToken } from '../api/client';
import { driveApi } from '../api/drive';
import { yandexDisk } from '../api/yandexDisk';
import {
  clearMarkdownFileSourcesForTests,
  decodeFileSourceKey,
  encodeFileSourceKey,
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
    expect('save' in source!).toBe(false);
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
    expect('save' in source!).toBe(false);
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
    expect(await restoreMarkdownFileSource('q:file:')).toBeNull();
    expect(await restoreMarkdownFileSource('other:thing')).toBeNull();
  });

  it('restores a Q Space drive file from a q:file key', async () => {
    vi.mocked(driveApi.getFileMeta).mockResolvedValue({ id: 'f-1', name: 'Architecture.md', updatedAt: '2026-12-01T10:00:00Z' } as never);
    const source = await restoreMarkdownFileSource('q:file:f-1');
    expect(source?.name).toBe('Architecture.md');
    expect(source?.key).toBe('q:file:f-1');
  });

  it('encodes keys into a URL-safe segment and decodes them back', () => {
    for (const key of ['yandex:/a/b.md', 'drive-file:f-1', 'q:file:x', 'yandex:/Папка/файл ёж.md', 'a+b/c?d=e']) {
      const encoded = encodeFileSourceKey(key);
      expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(decodeFileSourceKey(encoded)).toBe(key);
    }
    expect(decodeFileSourceKey('')).toBe('');
    expect(decodeFileSourceKey('not base64!')).toBe('');
  });

  it('caps the registry at 50 entries and drops the oldest', () => {
    for (let i = 0; i < 55; i += 1) {
      registerMarkdownFileSource({ key: `k${i}`, name: `${i}.md`, loadText: async () => '', download: () => {} });
    }
    expect(getMarkdownFileSource('k0')).toBeNull();
    expect(getMarkdownFileSource('k4')).toBeNull();
    expect(getMarkdownFileSource('k5')).not.toBeNull();
    expect(getMarkdownFileSource('k54')).not.toBeNull();
  });

  it('clears the registry when auth is cleared', () => {
    registerMarkdownFileSource({ key: 'k', name: 'k.md', loadText: async () => '', download: () => {} });
    clearToken();
    expect(getMarkdownFileSource('k')).toBeNull();
  });
});
