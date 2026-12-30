/**
 * Unified entity preview descriptor (T-045 + T-065 UnifiedEntityRef contract).
 *
 * Builds on `file-family.ts` so every surface (Explorer tiles & table, Home, Spaces,
 * Shared, Yandex Disk, Gallery fallbacks, and future T-065 2D AI-Canvas `UnifiedEntityNode`s)
 * resolves vector previews, icons, and semantic tones from one shared descriptor.
 */

import { familyOfExtension, toneOfFamily } from './file-family';

export type UnifiedEntitySource = 'qdisk' | 'yandex' | 'gdrive' | 'telegram' | 'person' | 'space';

export interface UnifiedEntityRef {
  source?: UnifiedEntitySource;
  id?: string;
  uri?: string;
  kind: string;
  title: string;
  mime?: string | null;
  snippet?: string | null;
  thumbUrl?: string | null;
  templateType?: string | null;
}

export type EntityVisualKind =
  | 'markdown'
  | 'document'
  | 'pdf'
  | 'sheet'
  | 'slides'
  | 'code'
  | 'archive'
  | 'audio'
  | 'video'
  | 'picture'
  | 'book'
  | 'font'
  | 'app'
  | 'canvas'
  | 'html'
  | 'board'
  | 'wishlist'
  | 'character'
  | 'generic';

export interface EntityPreviewDescriptor {
  /** Canonical family compatible with `file-family.ts`. */
  family: string;
  /** Structural vector artwork inside the preview tile. */
  visualKind: EntityVisualKind;
  /** Extracted uppercase extension (e.g. `TAR.GZ`, `XLSX`, `MD`), or empty string. */
  extension: string;
  /** Primary typographic badge label (`MD`, `ZIP`, `TAR.GZ`, `PDF`, ...). */
  badgeLabel: string;
  /** Compact 1..5 char label for legacy pill compatibility. */
  shortBadge: string;
  /** Base hex colour from `file-family.ts` (4.5:1+ contrast with white). */
  tone: string;
  /** Optional short text preview (e.g. `.md` / `text-document` / T-065 entity card). */
  snippet: string | null;
  /** Optional origin ecosystem badge for T-065 cross-source nodes. */
  source?: UnifiedEntitySource;
  /** True for both Q Space `text-document` and `.md` files (unified visual identity). */
  isDocumentUnified: boolean;
}

const COMPOUND_EXT_RE = /^.+?\.(tar\.(?:gz|bz2|xz|zst)|[\p{L}\p{N}_+-]+)$/iu;
const SHORT_EXT_RE = /[^.]\.([\p{L}\p{N}]{1,8})$/u;
const MARKDOWN_EXTS = new Set(['MD', 'MARKDOWN']);

export function extractExtension(name: string): string {
  return COMPOUND_EXT_RE.exec(name)?.[1]?.toUpperCase() ?? '';
}

export function extractShortExtension(name: string): string {
  return SHORT_EXT_RE.exec(name)?.[1]?.slice(0, 5).toUpperCase() ?? '';
}

function extensionFromMime(mime: string | null | undefined, kind: string): string {
  const m = (mime ?? '').toLowerCase();
  if (m === 'text/markdown' || m === 'text/x-markdown') return 'MD';
  if (m === 'application/pdf') return 'PDF';
  if (m === 'application/epub+zip') return 'EPUB';
  if (m === 'application/zip') return 'ZIP';
  if (m === 'application/json') return 'JSON';
  if (m === 'text/csv') return 'CSV';
  if (m === 'text/html') return 'HTML';
  if (m === 'text/plain') return 'TXT';
  if (m.startsWith('audio/')) return m.split('/')[1]?.toUpperCase().replace(/^MPEG$/, 'MP3').slice(0, 5) || 'AUDIO';
  if (m.startsWith('video/')) return m.split('/')[1]?.toUpperCase().replace(/^QUICKTIME$/, 'MOV').slice(0, 5) || 'VIDEO';
  if (m.startsWith('image/')) return m.split('/')[1]?.toUpperCase().replace(/^SVG\+XML$/, 'SVG').replace(/^JPEG$/, 'JPG').slice(0, 5) || 'IMG';
  if (kind === 'video') return 'VIDEO';
  if (kind === 'photo') return 'IMG';
  return '';
}

function visualKindFromFamily(family: string, ext: string): EntityVisualKind {
  if (MARKDOWN_EXTS.has(ext)) return 'markdown';
  switch (family) {
    case 'pdf': return 'pdf';
    case 'document': return 'document';
    case 'sheet': return 'sheet';
    case 'slides': return 'slides';
    case 'code': return 'code';
    case 'archive': return 'archive';
    case 'audio': return 'audio';
    case 'video': return 'video';
    case 'picture': return 'picture';
    case 'book': return 'book';
    case 'font': return 'font';
    case 'app': return 'app';
    default: return 'generic';
  }
}

export function resolveEntityPreview(
  input: Partial<UnifiedEntityRef> & { name?: string },
  fallbackFileLabel = 'FILE',
): EntityPreviewDescriptor {
  const title = input.title ?? input.name ?? '';
  const kind = input.kind ?? 'file';
  const snippet = input.snippet?.trim() ? input.snippet.trim() : null;

  // Q Space native resources without a raster preview share the exact same vector system.
  if (kind === 'text-document') {
    const family = 'document';
    return {
      family,
      visualKind: 'markdown',
      extension: 'MD',
      badgeLabel: 'MD',
      shortBadge: 'MD',
      tone: toneOfFamily(family),
      snippet,
      source: input.source,
      isDocumentUnified: true,
    };
  }
  if (kind === 'html-document') {
    const family = 'code';
    return {
      family,
      visualKind: 'html',
      extension: 'HTML',
      badgeLabel: 'HTML',
      shortBadge: 'HTML',
      tone: '#c25e10',
      snippet,
      source: input.source,
      isDocumentUnified: false,
    };
  }
  if (kind === 'canvas') {
    return {
      family: 'picture',
      visualKind: 'canvas',
      extension: 'QCANVAS',
      badgeLabel: 'CANVAS',
      shortBadge: 'CNV',
      tone: '#1d8a4a',
      snippet,
      source: input.source,
      isDocumentUnified: false,
    };
  }
  if (kind === 'board' || (kind === 'interactive-template' && input.templateType === 'trello-board')) {
    return {
      family: 'slides',
      visualKind: 'board',
      extension: 'BOARD',
      badgeLabel: 'BOARD',
      shortBadge: 'BRD',
      tone: '#0b7e9c',
      snippet,
      source: input.source,
      isDocumentUnified: false,
    };
  }
  if (kind === 'wishlist' || (kind === 'interactive-template' && input.templateType === 'wishlist')) {
    return {
      family: 'audio',
      visualKind: 'wishlist',
      extension: 'LIST',
      badgeLabel: 'LIST',
      shortBadge: 'LIST',
      tone: '#c93b56',
      snippet,
      source: input.source,
      isDocumentUnified: false,
    };
  }
  if (kind === 'sheet' || (kind === 'interactive-template' && input.templateType === 'dnd-character')) {
    return {
      family: 'font',
      visualKind: 'character',
      extension: 'SHEET',
      badgeLabel: 'SHEET',
      shortBadge: 'SHT',
      tone: '#7a3fd0',
      snippet,
      source: input.source,
      isDocumentUnified: false,
    };
  }

  const rawExt = extractExtension(title);
  const ext = rawExt || extensionFromMime(input.mime, kind);
  const family = ext.startsWith('TAR.') ? 'archive' : familyOfExtension(ext);
  const isMd = MARKDOWN_EXTS.has(ext) || (input.mime ?? '').toLowerCase() === 'text/markdown';
  const visualKind = isMd ? 'markdown' : visualKindFromFamily(family, ext);
  const badgeLabel = ext || fallbackFileLabel.toUpperCase();
  const shortBadge = extractShortExtension(title) || (rawExt ? rawExt.slice(0, 5) : '');

  return {
    family,
    visualKind,
    extension: ext,
    badgeLabel,
    shortBadge,
    tone: toneOfFamily(family),
    snippet,
    source: input.source,
    isDocumentUnified: isMd,
  };
}
