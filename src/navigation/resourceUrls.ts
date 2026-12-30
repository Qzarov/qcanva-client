import { isJsonCanvasPreviewEnabled } from './jsonCanvasFlag';
import { getPublicOrigin } from '../api/public-origin';
import type { ShareTargetType } from '../api/shares';
import type { DashboardSection } from '../dashboard/navigation';
import type { StorageProviderId } from '../storage/types';

export type ResourceUrlKind =
  | 'canvas'
  | 'text-document'
  | 'html-document'
  | 'interactive-template'
  | 'board'
  | 'sheet'
  | 'wishlist'
  | 'canvas-file'
  | 'markdown-file';

export type ExplorerNamespace =
  | 'home'
  | 'files'
  | 'clouds'
  | 'spaces'
  | 'shared'
  | 'media'
  | 'trash';

export interface HierarchicalFolderNode {
  id: string;
  name: string;
  parentId?: string | null;
  role?: string | null;
}

export interface HierarchicalAlbumNode {
  id: string;
  name: string;
}

export interface ExplorerUrlContext {
  folders?: readonly HierarchicalFolderNode[];
  albums?: readonly HierarchicalAlbumNode[];
  /** Yandex folders of a Space, for the address of one of them. */
  sourcesOf?: (spaceId: string) => ReadonlyArray<{ id: string; title: string }> | undefined;
}

export interface ParsedExplorerLocation {
  namespace: ExplorerNamespace;
  segments: string[];
  provider?: StorageProviderId;
  cloudPath?: string;
  albumKey?: string;
  mediaSection?: 'people';
  personId?: string;
  isMarkdownFile: boolean;
  fileName?: string;
  parentPath?: string;
}

export interface HierarchicalDocCacheEntry {
  docId?: string | null;
  slug?: string | null;
  fileId?: string | null;
  folderId?: string | null;
  yandexPath?: string | null;
  name: string;
}

const KNOWN_CLOUD_PROVIDERS = new Set<StorageProviderId>([
  'qspace',
  'yandex',
  'gdrive',
  'telegram',
  'icloud',
]);

const MARKDOWN_EXT_RE = /\.(md|markdown)$/i;
const DISAMBIGUATION_RE = /^(.*)~([a-zA-Z0-9_-]{4,12})$/;
const DOC_CACHE_STORAGE_KEY = 'qspace:hierarchical-doc-cache:v1';
const DOC_CACHE_MAX = 64;

function normalizeOrigin(rawOrigin?: string): string {
  const origin = rawOrigin !== undefined ? rawOrigin : getPublicOrigin();
  return origin.replace(/\/+$/, '');
}

function cleanQuery(
  query?: Record<string, string | null | undefined>,
): Record<string, string> | undefined {
  if (!query) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      out[key] = value;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Single canonical path builder for permanent resource URLs (`T-049`).
 * All router pushes / hrefs to `/canvas/:id`, `/docs/:id`, `/edit/html/:id`,
 * `/templates/:id`, and `/docs/file/:key` MUST go through this module.
 */
export function buildResourcePath(kind: ResourceUrlKind | string, idOrSlug: string): string {
  const id = (idOrSlug ?? '').trim();
  if (!id) return '';
  const encoded = encodeURIComponent(id);
  switch (kind) {
    case 'canvas':
      return `/canvas/${encoded}`;
    case 'text-document':
    case 'text':
      return `/docs/${encoded}`;
    case 'html-document':
    case 'html':
      return `/edit/html/${encoded}`;
    case 'interactive-template':
    case 'board':
    case 'sheet':
    case 'wishlist':
      return `/templates/${encoded}`;
    case 'canvas-file':
      return isJsonCanvasPreviewEnabled() ? `/preview/canvas/${encoded}` : '';
    case 'markdown-file':
      return `/docs/file/${encoded}`;
    default:
      return '';
  }
}

export function buildResourceUrl(
  kind: ResourceUrlKind | string,
  idOrSlug: string,
  opts?: { origin?: string; query?: Record<string, string | null | undefined> },
): string {
  const path = buildResourcePath(kind, idOrSlug);
  if (!path) return '';
  const query = cleanQuery(opts?.query);
  const qs = query ? `?${new URLSearchParams(query).toString()}` : '';
  if (opts?.origin !== undefined) {
    return `${normalizeOrigin(opts.origin)}${path}${qs}`;
  }
  return `${path}${qs}`;
}

export function buildResourceRoute(
  kind: ResourceUrlKind | string,
  idOrSlug: string,
  query?: Record<string, string | null | undefined>,
): { path: string; query?: Record<string, string> } | null {
  const path = buildResourcePath(kind, idOrSlug);
  if (!path) return null;
  const cleaned = cleanQuery(query);
  return cleaned ? { path, query: cleaned } : { path };
}

/**
 * Builds the canonical private direct URL for a Q Space resource or container.
 * Shared by `src/sharing/directUrl.ts` so all share links stay consistent.
 */
export function buildDirectShareResourceUrl(
  targetType: ShareTargetType,
  targetId?: string | null,
  origin?: string,
): string {
  const base = normalizeOrigin(origin);
  const id = (targetId ?? '').trim();

  if (targetType === 'yandex_ref') {
    return `${base}/dashboard?section=shared`;
  }

  if (!id) return '';

  const resourcePath = buildResourcePath(targetType, id);
  if (resourcePath) {
    return `${base}${resourcePath}`;
  }

  const encodedId = encodeURIComponent(id);
  switch (targetType) {
    case 'folder':
      return `${base}/dashboard?folder=${encodedId}`;
    case 'file':
      return `${base}/dashboard?file=${encodedId}`;
    case 'space':
      return `${base}/dashboard?album=${encodedId}`;
    default:
      return '';
  }
}

/**
 * Compact display path for UI captions/hints (strips scheme + host when possible).
 */
export function formatCompactShareUrl(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || url;
  } catch {
    return url;
  }
}

// ----- Hierarchical Explorer URLs (T-051) -----

export function normalizePathname(rawPath: string): string {
  const stripped = (rawPath || '').split('?')[0]?.split('#')[0] ?? '';
  if (!stripped || stripped === '/') return '/';
  const collapsed = stripped.replace(/\/{2,}/g, '/');
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : '/';
}

export function isMarkdownPathSegment(segment: string): boolean {
  return MARKDOWN_EXT_RE.test(segment.trim());
}

export function shortDisambiguationId(id: string): string {
  const clean = id.replace(/[^a-zA-Z0-9]/g, '');
  return (clean.slice(0, 6) || id.slice(0, 6)).toLowerCase();
}

export function parseDisambiguatedSegment(rawSegment: string): {
  name: string;
  shortId: string | null;
} {
  const match = DISAMBIGUATION_RE.exec(rawSegment);
  if (match && match[1]) {
    return { name: match[1], shortId: match[2]!.toLowerCase() };
  }
  return { name: rawSegment, shortId: null };
}

export function formatFolderPathSegment(
  folder: HierarchicalFolderNode,
  siblings: readonly HierarchicalFolderNode[],
): string {
  const baseName = (folder.name || folder.id).trim() || folder.id;
  const normalizedBase = baseName.toLocaleLowerCase();
  const hasDuplicateSibling = siblings.some(
    (other) =>
      other.id !== folder.id
      && (other.parentId ?? null) === (folder.parentId ?? null)
      && (other.name || '').trim().toLocaleLowerCase() === normalizedBase,
  );
  if (!hasDuplicateSibling) return baseName;
  return `${baseName}~${shortDisambiguationId(folder.id)}`;
}

export function buildFolderPathSegments(
  folderId: string,
  allFolders: readonly HierarchicalFolderNode[],
): string[] {
  const byId = new Map<string, HierarchicalFolderNode>();
  for (const folder of allFolders) {
    byId.set(folder.id, folder);
  }
  const chain: HierarchicalFolderNode[] = [];
  const visited = new Set<string>();
  let cursor = byId.get(folderId);
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.push(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  if (!chain.length) {
    return [folderId];
  }
  chain.reverse();
  return chain.map((node) => formatFolderPathSegment(node, allFolders));
}

export function buildFilesPath(segments: readonly string[] = []): string {
  const clean = segments.map((seg) => seg.trim()).filter(Boolean);
  if (!clean.length) return '/files';
  return `/files/${clean.map((seg) => encodeURIComponent(seg)).join('/')}`;
}

export function buildFilesMarkdownPath(
  folderSegments: readonly string[],
  fileNameOrTitle: string,
): string {
  const raw = (fileNameOrTitle || '').trim();
  const fileName = MARKDOWN_EXT_RE.test(raw) ? raw : `${raw || 'document'}.md`;
  return buildFilesPath([...folderSegments, fileName]);
}

export function buildCloudPath(
  provider: StorageProviderId,
  cloudPath?: string | null,
): string {
  const normalized = (cloudPath ?? '/').replace(/^disk:/, '').trim();
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length) return `/clouds/${encodeURIComponent(provider)}`;
  return `/clouds/${encodeURIComponent(provider)}/${parts.map((seg) => encodeURIComponent(seg)).join('/')}`;
}

export function buildAlbumPath(
  albumId: string,
  albums: readonly HierarchicalAlbumNode[] = [],
  subSegments: readonly string[] = [],
): string {
  const album = albums.find((item) => item.id === albumId);
  let albumSegment = albumId;
  if (album && album.name.trim()) {
    const lower = album.name.trim().toLocaleLowerCase();
    const dup = albums.some(
      (other) => other.id !== album.id && other.name.trim().toLocaleLowerCase() === lower,
    );
    albumSegment = dup
      ? `${album.name.trim()}~${shortDisambiguationId(album.id)}`
      : album.name.trim();
  }
  // Names are kept as they are: a folder of the Disk may end with a space.
  const tail = [albumSegment, ...subSegments.filter((s) => s.trim())];
  return `/spaces/${tail.map((seg) => encodeURIComponent(seg)).join('/')}`;
}

/**
 * A Yandex folder of a Space in its address: the name for people, the short id to find it by
 * (`Лето~3f2a1b`). A folder of Q Space comes without the id unless its name is taken.
 */
export function formatSourceSegment(source: { id: string; title?: string }): string {
  const name = (source.title ?? '').replace(/[/~]+/g, ' ').trim() || 'Yandex Disk';
  return `${name}~${shortDisambiguationId(source.id)}`;
}

export function resolveSourceFromSegments(
  segments: readonly string[],
  sources: ReadonlyArray<{ id: string }>,
): { yandexSourceId: string; yandexSubpath: string } | null {
  const shortId = segments.length ? parseDisambiguatedSegment(segments[0]!).shortId : null;
  const source = shortId ? sources.find((item) => shortDisambiguationId(item.id) === shortId) : undefined;
  return source ? { yandexSourceId: source.id, yandexSubpath: segments.slice(1).join('/') } : null;
}

/** An open Space of «Медиа» is a page of its own: `/media/spaces/<name>`. */
export function buildMediaPath(spaceId?: string | null, albums: readonly HierarchicalAlbumNode[] = []): string {
  return spaceId ? `/media${buildAlbumPath(spaceId, albums)}` : '/media';
}

export function buildExplorerPath(
  section: DashboardSection,
  ctx: ExplorerUrlContext = {},
): string {
  const folders = ctx.folders ?? [];
  const albums = ctx.albums ?? [];

  switch (section.kind) {
    case 'recent':
    case 'public':
    case 'interactive':
      return '/home';
    case 'home':
      return '/files';
    case 'folder': {
      const segments = buildFolderPathSegments(section.folderId, folders);
      return buildFilesPath(segments);
    }
    case 'yandex':
      return buildCloudPath('yandex', section.path);
    case 'spaces':
      return '/spaces';
    case 'space': {
      const subSegments: string[] = [];
      if (section.folderId) {
        subSegments.push(...buildFolderPathSegments(section.folderId, folders));
      } else if (section.yandexSourceId) {
        const id = section.yandexSourceId;
        subSegments.push(
          formatSourceSegment(ctx.sourcesOf?.(section.spaceId)?.find((source) => source.id === id) ?? { id }),
          ...(section.yandexSubpath ?? '').split('/').filter(Boolean),
        );
      }
      return buildAlbumPath(section.spaceId, albums, subSegments);
    }
    case 'shared':
      return '/shared';
    case 'gallery':
      return '/media';
    case 'trash':
      return '/trash';
    case 'drive':
      return '/drive';
    default:
      return '/home';
  }
}

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function parseExplorerPath(rawPathname: string): ParsedExplorerLocation | null {
  const pathname = normalizePathname(rawPathname);
  const rawSegments = pathname.split('/').filter(Boolean);
  const head = rawSegments[0]?.toLowerCase() ?? '';

  if (head === 'home') {
    return { namespace: 'home', segments: [], isMarkdownFile: false };
  }
  if (head === 'media') {
    if (rawSegments[1] === 'people') {
      const personId = rawSegments[2] ? safeDecodeSegment(rawSegments[2]) : undefined;
      return {
        namespace: 'media',
        mediaSection: 'people',
        ...(personId ? { personId } : {}),
        segments: [],
        isMarkdownFile: false,
      };
    }
    const albumKey = rawSegments[1] === 'spaces' && rawSegments[2] ? safeDecodeSegment(rawSegments[2]) : undefined;
    return { namespace: 'media', ...(albumKey ? { albumKey } : {}), segments: [], isMarkdownFile: false };
  }
  if (head === 'trash') {
    return { namespace: 'trash', segments: [], isMarkdownFile: false };
  }
  if (head === 'shared') {
    const rest = rawSegments.slice(1).map(safeDecodeSegment).filter(Boolean);
    return { namespace: 'shared', segments: rest, isMarkdownFile: false };
  }
  if (head === 'files') {
    const rest = rawSegments.slice(1).map(safeDecodeSegment).filter(Boolean);
    const leaf = rest.length > 0 ? rest[rest.length - 1]! : '';
    const isMd = Boolean(leaf && isMarkdownPathSegment(leaf));
    const folderSegs = isMd ? rest.slice(0, -1) : rest;
    return {
      namespace: 'files',
      segments: rest,
      isMarkdownFile: isMd,
      ...(isMd
        ? {
            fileName: leaf,
            parentPath: buildFilesPath(folderSegs),
          }
        : {}),
    };
  }
  if (head === 'clouds') {
    const rawProvider = (rawSegments[1] ? safeDecodeSegment(rawSegments[1]) : 'yandex').toLowerCase() as StorageProviderId;
    const provider: StorageProviderId = KNOWN_CLOUD_PROVIDERS.has(rawProvider) ? rawProvider : 'yandex';
    const rest = rawSegments.slice(2).map(safeDecodeSegment).filter(Boolean);
    const cloudPath = rest.length ? `/${rest.join('/')}` : '/';
    const leaf = rest.length > 0 ? rest[rest.length - 1]! : '';
    const isMd = Boolean(leaf && isMarkdownPathSegment(leaf));
    const parentRest = isMd ? rest.slice(0, -1) : rest;
    return {
      namespace: 'clouds',
      provider,
      segments: rest,
      cloudPath,
      isMarkdownFile: isMd,
      ...(isMd
        ? {
            fileName: leaf,
            parentPath: buildCloudPath(provider, parentRest.length ? `/${parentRest.join('/')}` : '/'),
          }
        : {}),
    };
  }
  // `/albums` is the legacy spelling of `/spaces` and keeps resolving.
  if (head === 'spaces' || head === 'albums') {
    const rest = rawSegments.slice(1).map(safeDecodeSegment).filter(Boolean);
    return {
      namespace: 'spaces',
      albumKey: rest[0],
      segments: rest.slice(1),
      isMarkdownFile: false,
    };
  }
  return null;
}

export function resolveFolderIdFromSegments(
  segments: readonly string[],
  allFolders: readonly HierarchicalFolderNode[],
): string | null {
  if (!segments.length || !allFolders.length) return null;

  // Direct ID fallback when a single segment matches an existing folder ID
  if (segments.length === 1) {
    const direct = allFolders.find((f) => f.id === segments[0]);
    if (direct) return direct.id;
  }

  let parentId: string | null = null;
  let current: HierarchicalFolderNode | null = null;

  for (let i = 0; i < segments.length; i += 1) {
    const rawSeg = segments[i]!;
    const parsed = parseDisambiguatedSegment(rawSeg);
    const candidates = allFolders.filter((f) => {
      if (i === 0) {
        return !f.parentId || !allFolders.some((p) => p.id === f.parentId);
      }
      return (f.parentId ?? null) === parentId;
    });

    let match: HierarchicalFolderNode | undefined;
    if (parsed.shortId) {
      match = candidates.find(
        (f) =>
          f.name.trim().toLocaleLowerCase() === parsed.name.trim().toLocaleLowerCase()
          && shortDisambiguationId(f.id) === parsed.shortId,
      );
    }
    if (!match) {
      match = candidates.find((f) => f.name.trim() === rawSeg.trim());
    }
    if (!match) {
      const targetLower = rawSeg.trim().toLocaleLowerCase();
      match = candidates.find((f) => f.name.trim().toLocaleLowerCase() === targetLower);
    }
    if (!match) {
      match = candidates.find((f) => f.id === rawSeg);
    }
    if (!match) return null;
    current = match;
    parentId = match.id;
  }

  return current?.id ?? null;
}

export function resolveAlbumIdFromKey(
  albumKey: string,
  albums: readonly HierarchicalAlbumNode[],
): string | null {
  if (!albumKey || !albums.length) return null;
  const direct = albums.find((a) => a.id === albumKey);
  if (direct) return direct.id;

  const parsed = parseDisambiguatedSegment(albumKey);
  if (parsed.shortId) {
    const disambiguated = albums.find(
      (a) =>
        a.name.trim().toLocaleLowerCase() === parsed.name.trim().toLocaleLowerCase()
        && shortDisambiguationId(a.id) === parsed.shortId,
    );
    if (disambiguated) return disambiguated.id;
  }

  const exact = albums.find((a) => a.name.trim() === albumKey.trim());
  if (exact) return exact.id;
  const lower = albumKey.trim().toLocaleLowerCase();
  const ci = albums.find((a) => a.name.trim().toLocaleLowerCase() === lower);
  return ci?.id ?? null;
}

/**
 * Translates simple legacy `/dashboard?...` queries into their canonical
 * hierarchical route so redirects keep bookmarks and legacy deep links working.
 * Queries that require DashboardView deep-link resolution (`?folder=<id>`,
 * `?file=<id>`, `?photo=...`, `?yandexPhoto=...`, `?yandexFile=...`, `?album=...`,
 * `?spaceId=...`, `?yandex=...`) return `/home` preserving the query so
 * `takeAddressSection()` resolves them and then canonicalizes the URL.
 */
export function translateLegacyDashboardQuery(
  rawQuery: Record<string, unknown>,
): { path: string; query?: Record<string, string> } {
  const str = (key: string): string => {
    const val = rawQuery[key];
    if (typeof val === 'string') return val;
    if (Array.isArray(val) && typeof val[0] === 'string') return val[0];
    return '';
  };

  const restQuery = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawQuery)) {
      if (typeof v === 'string' && v !== '') out[k] = v;
      else if (Array.isArray(v) && typeof v[0] === 'string' && v[0] !== '') out[k] = v[0];
    }
    return out;
  };

  // Preserve deep-link / OAuth queries for DashboardView's takeAddressSection/takeYandexReturn
  if (
    str('file')
    || str('photo')
    || str('yandexPhoto')
    || str('yandexFile')
    || str('yandex')
    || str('spaceId')
    || (str('folder') && str('folder') !== 'root')
    || str('album')
  ) {
    return { path: '/home', query: restQuery() };
  }

  const section = str('section');
  const activity = str('activity');
  const space = str('space');
  const path = str('path');
  const folder = str('folder');

  if (space === 'yandex') {
    return { path: buildCloudPath('yandex', path || '/') };
  }
  if (section === 'trash') return { path: '/trash' };
  if (section === 'shared') return { path: '/shared' };
  if (section === 'my-links') return { path: '/spaces', query: { access: 'link' } };
  if (section === 'gallery' || activity === 'gallery') return { path: '/media' };
  if (folder === 'root') return { path: '/files' };

  const remaining = restQuery();
  delete remaining.section;
  delete remaining.activity;
  return Object.keys(remaining).length ? { path: '/home', query: remaining } : { path: '/home' };
}

// ----- Hierarchical Document Path Cache (same-tab F5 resilience) -----

const docCacheMemory = new Map<string, HierarchicalDocCacheEntry>();

function readDocCacheStorage(): Record<string, HierarchicalDocCacheEntry> {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return {};
    const raw = window.sessionStorage.getItem(DOC_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeDocCacheStorage(entries: Record<string, HierarchicalDocCacheEntry>): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(DOC_CACHE_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

export function rememberHierarchicalDoc(
  pathname: string,
  entry: HierarchicalDocCacheEntry,
): void {
  const key = normalizePathname(pathname);
  if (!key) return;
  docCacheMemory.delete(key);
  docCacheMemory.set(key, entry);
  while (docCacheMemory.size > DOC_CACHE_MAX) {
    const oldest = docCacheMemory.keys().next().value;
    if (oldest === undefined) break;
    docCacheMemory.delete(oldest);
  }
  const stored = readDocCacheStorage();
  stored[key] = entry;
  const keys = Object.keys(stored);
  if (keys.length > DOC_CACHE_MAX) {
    for (const oldKey of keys.slice(0, keys.length - DOC_CACHE_MAX)) {
      delete stored[oldKey];
    }
  }
  writeDocCacheStorage(stored);
}

export function lookupHierarchicalDoc(pathname: string): HierarchicalDocCacheEntry | null {
  const key = normalizePathname(pathname);
  if (!key) return null;
  const inMem = docCacheMemory.get(key);
  if (inMem) return inMem;
  const stored = readDocCacheStorage();
  const found = stored[key] ?? null;
  if (found) {
    docCacheMemory.set(key, found);
  }
  return found;
}

export function clearHierarchicalDocCache(): void {
  docCacheMemory.clear();
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(DOC_CACHE_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}
