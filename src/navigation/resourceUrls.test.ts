// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPublicSectionEnabled, SHOW_PUBLIC_SECTION } from './publicSectionFlag';
import {
  buildAlbumPath,
  resolveSourceFromSegments,
  buildCloudPath,
  buildDirectShareResourceUrl,
  buildExplorerPath,
  buildFilesMarkdownPath,
  buildFilesPath,
  buildFolderPathSegments,
  buildResourcePath,
  buildResourceRoute,
  buildResourceUrl,
  clearHierarchicalDocCache,
  formatCompactShareUrl,
  lookupHierarchicalDoc,
  buildMediaPath,
  parseExplorerPath,
  rememberHierarchicalDoc,
  resolveAlbumIdFromKey,
  resolveFolderIdFromSegments,
  translateLegacyDashboardQuery,
} from './resourceUrls';

describe('resourceUrls permanent resource builders', () => {
  it('builds canonical paths for all resource kinds and handles encoding & empty IDs', () => {
    expect(buildResourcePath('canvas', 'c-1')).toBe('/canvas/c-1');
    expect(buildResourcePath('text-document', 'мой документ/1')).toBe('/docs/%D0%BC%D0%BE%D0%B9%20%D0%B4%D0%BE%D0%BA%D1%83%D0%BC%D0%B5%D0%BD%D1%82%2F1');
    expect(buildResourcePath('text', 'doc-slug')).toBe('/docs/doc-slug');
    expect(buildResourcePath('html-document', 'h-1')).toBe('/edit/html/h-1');
    expect(buildResourcePath('html', 'h-2')).toBe('/edit/html/h-2');
    expect(buildResourcePath('interactive-template', 'tpl-1')).toBe('/templates/tpl-1');
    expect(buildResourcePath('board', 'b-1')).toBe('/templates/b-1');
    expect(buildResourcePath('sheet', 's-1')).toBe('/templates/s-1');
    expect(buildResourcePath('wishlist', 'w-1')).toBe('/templates/w-1');
    expect(buildResourcePath('markdown-file', 'drive-file:123')).toBe('/docs/file/drive-file%3A123');
    expect(buildResourcePath('canvas', '   ')).toBe('');
    expect(buildResourcePath('unknown', 'id-1')).toBe('');
  });

  it('builds URLs and router objects with query params and origin trimming', () => {
    expect(buildResourceUrl('canvas', 'c-1', { origin: 'https://q.test///', query: { st: 'tok', empty: '' } }))
      .toBe('https://q.test/canvas/c-1?st=tok');
    expect(buildResourceUrl('text-document', 'doc 1', { query: { from: 'files' } }))
      .toBe('/docs/doc%201?from=files');
    expect(buildResourceUrl('canvas', '')).toBe('');

    expect(buildResourceRoute('html-document', 'h-1', { st: 'tok', skip: null }))
      .toEqual({ path: '/edit/html/h-1', query: { st: 'tok' } });
    expect(buildResourceRoute('wishlist', 'w-1')).toEqual({ path: '/templates/w-1' });
    expect(buildResourceRoute('canvas', '')).toBeNull();
  });

  it('builds direct share URLs and compact share URLs across ShareTargetTypes', () => {
    const origin = 'https://qcanva.test/';
    expect(buildDirectShareResourceUrl('canvas', 'c 1', origin)).toBe('https://qcanva.test/canvas/c%201');
    expect(buildDirectShareResourceUrl('text-document', 'd/1', origin)).toBe('https://qcanva.test/docs/d%2F1');
    expect(buildDirectShareResourceUrl('html-document', 'h1', origin)).toBe('https://qcanva.test/edit/html/h1');
    expect(buildDirectShareResourceUrl('interactive-template', 't1', origin)).toBe('https://qcanva.test/templates/t1');
    expect(buildDirectShareResourceUrl('folder', 'f 1', origin)).toBe('https://qcanva.test/dashboard?folder=f%201');
    expect(buildDirectShareResourceUrl('file', 'file 1', origin)).toBe('https://qcanva.test/dashboard?file=file%201');
    expect(buildDirectShareResourceUrl('space', 'alb 1', origin)).toBe('https://qcanva.test/dashboard?album=alb%201');
    expect(buildDirectShareResourceUrl('yandex_ref', null, origin)).toBe('https://qcanva.test/dashboard?section=shared');
    expect(buildDirectShareResourceUrl('canvas', '', origin)).toBe('');

    expect(formatCompactShareUrl('https://qcanva.test/docs/abc?st=1')).toBe('/docs/abc?st=1');
    expect(formatCompactShareUrl('/canvas/c1')).toBe('/canvas/c1');
    expect(formatCompactShareUrl('')).toBe('');
  });
});

describe('resourceUrls hierarchical explorer URLs (T-051)', () => {
  const folders = [
    { id: 'f1', name: 'folder1', parentId: null },
    { id: 'f2', name: 'folder2', parentId: 'f1' },
    { id: 'dup-a11111', name: 'Notes', parentId: null },
    { id: 'dup-b22222', name: 'Notes', parentId: null },
    { id: 'cyr-1', name: 'Фото поездки', parentId: null },
  ];
  const albums = [
    { id: 'alb-1', name: 'Trip' },
    { id: 'alb-2', name: 'Trip' },
    { id: 'alb-3', name: 'Family' },
  ];

  beforeEach(() => {
    sessionStorage.clear();
    clearHierarchicalDocCache();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    clearHierarchicalDocCache();
  });

  it('builds hierarchical explorer paths for all DashboardSection kinds', () => {
    expect(buildExplorerPath({ kind: 'recent' })).toBe('/home');
    expect(buildExplorerPath({ kind: 'home' })).toBe('/files');
    expect(buildExplorerPath({ kind: 'folder', folderId: 'f2' }, { folders })).toBe('/files/folder1/folder2');
    expect(buildExplorerPath({ kind: 'folder', folderId: 'cyr-1' }, { folders })).toBe('/files/%D0%A4%D0%BE%D1%82%D0%BE%20%D0%BF%D0%BE%D0%B5%D0%B7%D0%B4%D0%BA%D0%B8');
    expect(buildExplorerPath({ kind: 'yandex', path: '/Фото/2026' })).toBe('/clouds/yandex/%D0%A4%D0%BE%D1%82%D0%BE/2026');
    expect(buildExplorerPath({ kind: 'yandex', path: '/' })).toBe('/clouds/yandex');
    expect(buildExplorerPath({ kind: 'spaces' })).toBe('/spaces');
    expect(buildExplorerPath({ kind: 'space', spaceId: 'alb-3' }, { albums })).toBe('/spaces/Family');
    expect(buildExplorerPath({ kind: 'space', spaceId: 'alb-3', folderId: 'f2' }, { folders, albums })).toBe('/spaces/Family/folder1/folder2');
    expect(buildExplorerPath({ kind: 'shared' })).toBe('/shared');
    expect(buildExplorerPath({ kind: 'gallery' })).toBe('/media');
    expect(buildExplorerPath({ kind: 'trash' })).toBe('/trash');

    expect(buildFilesPath(['folder1', 'folder2'])).toBe('/files/folder1/folder2');
    expect(buildFilesMarkdownPath(['folder1', 'folder2'], 'file1')).toBe('/files/folder1/folder2/file1.md');
    expect(buildCloudPath('yandex', 'disk:/Заметки')).toBe('/clouds/yandex/%D0%97%D0%B0%D0%BC%D0%B5%D1%82%D0%BA%D0%B8');
    expect(buildAlbumPath('alb-1', albums, ['Day1'])).toBe('/spaces/Trip~alb1/Day1');
  });

  it('names a Yandex folder of a Space in its address and finds it back, renamed or not', () => {
    const sources = [{ id: '3f2a1b00-0000-4000-8000-000000000001', title: 'Лето / море' }, { id: '9c9c9c00-0000-4000-8000-000000000002', title: '' }];
    const ctx = { albums, sourcesOf: () => sources };
    const at = (yandexSourceId: string, yandexSubpath: string) => (
      buildExplorerPath({ kind: 'space', spaceId: 'alb-3', yandexSourceId, yandexSubpath }, ctx));
    expect(decodeURIComponent(at(sources[0]!.id, ''))).toBe('/spaces/Family/Лето   море~3f2a1b');
    expect(decodeURIComponent(at(sources[1]!.id, 'a/b'))).toBe('/spaces/Family/Yandex Disk~9c9c9c/a/b');
    for (const [id, subpath] of [[sources[0]!.id, ''], [sources[0]!.id, 'День 1 /Фото~2026/100%'], [sources[1]!.id, 'a']] as const) {
      const { segments } = parseExplorerPath(at(id, subpath))!;
      expect(resolveSourceFromSegments(segments, sources)).toEqual({ yandexSourceId: id, yandexSubpath: subpath });
    }
    expect(resolveSourceFromSegments(['Старое имя~3f2a1b', 'x'], sources)).toEqual({ yandexSourceId: sources[0]!.id, yandexSubpath: 'x' });
    expect(resolveSourceFromSegments(['folder1'], sources)).toBeNull();
    expect(resolveSourceFromSegments([], sources)).toBeNull();
  });

  it('parses all hierarchical explorer namespaces including nested folders and markdown files', () => {
    expect(parseExplorerPath('/home')).toEqual({ namespace: 'home', segments: [], isMarkdownFile: false });
    expect(parseExplorerPath('/files')).toEqual({ namespace: 'files', segments: [], isMarkdownFile: false });
    expect(parseExplorerPath('/files/folder1/folder2')).toEqual({
      namespace: 'files',
      segments: ['folder1', 'folder2'],
      isMarkdownFile: false,
    });
    expect(parseExplorerPath('/files/folder1/folder2/file1.md')).toEqual({
      namespace: 'files',
      segments: ['folder1', 'folder2', 'file1.md'],
      isMarkdownFile: true,
      fileName: 'file1.md',
      parentPath: '/files/folder1/folder2',
    });
    expect(parseExplorerPath('/clouds/yandex/%D0%A4%D0%BE%D1%82%D0%BE/2026')).toEqual({
      namespace: 'clouds',
      provider: 'yandex',
      segments: ['Фото', '2026'],
      cloudPath: '/Фото/2026',
      isMarkdownFile: false,
    });
    expect(parseExplorerPath('/clouds/yandex/%D0%97%D0%B0%D0%BC%D0%B5%D1%82%D0%BA%D0%B8/plan.md')).toEqual({
      namespace: 'clouds',
      provider: 'yandex',
      segments: ['Заметки', 'plan.md'],
      cloudPath: '/Заметки/plan.md',
      isMarkdownFile: true,
      fileName: 'plan.md',
      parentPath: '/clouds/yandex/%D0%97%D0%B0%D0%BC%D0%B5%D1%82%D0%BA%D0%B8',
    });
    expect(parseExplorerPath('/spaces')).toEqual({
      namespace: 'spaces',
      albumKey: undefined,
      segments: [],
      isMarkdownFile: false,
    });
    expect(parseExplorerPath('/albums')).toEqual({
      namespace: 'spaces',
      albumKey: undefined,
      segments: [],
      isMarkdownFile: false,
    });
    expect(parseExplorerPath('/albums/Trip/Day1')).toEqual({
      namespace: 'spaces',
      albumKey: 'Trip',
      segments: ['Day1'],
      isMarkdownFile: false,
    });
    expect(parseExplorerPath('/shared')).toEqual({ namespace: 'shared', segments: [], isMarkdownFile: false });
    expect(parseExplorerPath('/my-links')).toBeNull();
    expect(parseExplorerPath('/media')).toEqual({ namespace: 'media', segments: [], isMarkdownFile: false });
    expect(parseExplorerPath('/trash')).toEqual({ namespace: 'trash', segments: [], isMarkdownFile: false });
    expect(parseExplorerPath('/unknown/route')).toBeNull();
  });

  it('disambiguates duplicate sibling folders and albums with ~shortid', () => {
    const segs1 = buildFolderPathSegments('dup-a11111', folders);
    const segs2 = buildFolderPathSegments('dup-b22222', folders);
    expect(segs1).toEqual(['Notes~dupa11']);
    expect(segs2).toEqual(['Notes~dupb22']);

    expect(resolveFolderIdFromSegments(segs1, folders)).toBe('dup-a11111');
    expect(resolveFolderIdFromSegments(segs2, folders)).toBe('dup-b22222');
    expect(resolveFolderIdFromSegments(['folder1', 'folder2'], folders)).toBe('f2');

    expect(resolveAlbumIdFromKey('Trip~alb2', albums)).toBe('alb-2');
    expect(resolveAlbumIdFromKey('Family', albums)).toBe('alb-3');
  });

  it('translates legacy /dashboard query params into hierarchical paths or preserved deep-links', () => {
    expect(translateLegacyDashboardQuery({})).toEqual({ path: '/home' });
    expect(translateLegacyDashboardQuery({ section: 'trash' })).toEqual({ path: '/trash' });
    expect(translateLegacyDashboardQuery({ section: 'shared' })).toEqual({ path: '/shared' });
    expect(translateLegacyDashboardQuery({ section: 'my-links' })).toEqual({ path: '/spaces', query: { access: 'link' } });
    expect(translateLegacyDashboardQuery({ activity: 'gallery' })).toEqual({ path: '/media' });
    expect(translateLegacyDashboardQuery({ folder: 'root' })).toEqual({ path: '/files' });
    expect(translateLegacyDashboardQuery({ space: 'yandex', path: '/Фото/2026' })).toEqual({
      path: '/clouds/yandex/%D0%A4%D0%BE%D1%82%D0%BE/2026',
    });
    expect(translateLegacyDashboardQuery({ folder: 'f-1', file: 'df-1' })).toEqual({
      path: '/home',
      query: { folder: 'f-1', file: 'df-1' },
    });
  });

  it('persists and clears hierarchical doc lookup cache across memory and sessionStorage', () => {
    rememberHierarchicalDoc('/files/folder1/plan.md/', {
      docId: 'doc-1',
      slug: 'plan-slug',
      folderId: 'f1',
      name: 'plan.md',
    });
    expect(lookupHierarchicalDoc('/files/folder1/plan.md')).toEqual({
      docId: 'doc-1',
      slug: 'plan-slug',
      folderId: 'f1',
      name: 'plan.md',
    });
    clearHierarchicalDocCache();
    expect(lookupHierarchicalDoc('/files/folder1/plan.md')).toBeNull();
  });

  it('keeps SHOW_PUBLIC_SECTION false by default and enables isPublicSectionEnabled via env flag', () => {
    expect(SHOW_PUBLIC_SECTION).toBe(false);
    expect(isPublicSectionEnabled()).toBe(false);
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    expect(isPublicSectionEnabled()).toBe(true);
  });
});

describe('Media of a Space has an address of its own', () => {
  const spaces = [{ id: '00000000-0000-4000-8000-000000000001', name: 'Семья' }];

  it('builds /media/spaces/<name> and reads it back; the library stays /media', () => {
    const path = buildMediaPath(spaces[0]!.id, spaces);
    expect(decodeURIComponent(path)).toBe('/media/spaces/Семья');
    expect(decodeURIComponent(parseExplorerPath(path)!.albumKey ?? '')).toBe('Семья');
    expect(buildMediaPath(null, spaces)).toBe('/media');
    expect(parseExplorerPath('/media')!.albumKey).toBeUndefined();
  });
});
