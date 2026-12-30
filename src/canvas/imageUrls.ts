import { resolveApiBase } from '../api/hubOverride';
export const API_BASE = resolveApiBase();

/**
 * Matches old stored URLs of canvas/resource images:
 * <S3_PUBLIC_BASE>/api/canvas/files/images/<uuid>.<png|jpg|jpeg|webp|gif> (absolute or relative, any host).
 * Captures the filename <name> = <uuid>.<ext> in match[1].
 */
export const OLD_CANVAS_IMAGE_URL_REGEX = /(?:^|\/)api\/canvas\/files\/images\/([a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp|gif))(?:\?.*)?$/i;

/**
 * Matches access-controlled tokenized resource image URLs:
 * <API_BASE>/<resource-base>/<id>/images/<name>?t=<token>
 * Captures resource-base in match[1], resource id in match[2], and filename <name> in match[3].
 */
export const TOKENIZED_RESOURCE_IMAGE_URL_REGEX = /(?:^|\/)(?:api\/)?(canvas|text-documents|html-documents|interactive-templates)\/([^/]+)\/images\/([a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp|gif))(?:\?.*)?$/i;

/**
 * Matches access-controlled tokenized text-document attachment URLs:
 * <API_BASE>/text-documents/<id>/attachment?path=...&t=<token>[&snapshotId=<uuid>]
 */
export const TOKENIZED_DOCUMENT_ATTACHMENT_URL_REGEX = /(?:^|\/)(?:api\/)?text-documents\/([^/]+)\/attachment(?:\?.*)?$/i;

/**
 * Strict raster allowlist for relative Markdown attachment paths.
 * `.svg` and `.html` are explicitly excluded to prevent stored XSS.
 */
export const SAFE_RELATIVE_IMAGE_EXT_REGEX = /^.+\.(?:png|jpe?g|webp|gif|avif|bmp)$/i;

/**
 * Matches an Obsidian image embed verbatim (`![[target]]` or `![[target|meta]]`).
 */
export const RAW_EMBED_REGEX = /^!\[\[[^\]\r\n]{1,508}\]\]$/;

const MAX_RELATIVE_IMAGE_PATH_BYTES = 1024;
const MAX_RELATIVE_IMAGE_SEGMENTS = 8;
const MAX_OBSIDIAN_IMAGE_DIM = 4096;

export type ParsedObsidianImageEmbed = {
  raw: string;
  normalizedPath: string;
  src: string;
  alt: string;
  width: number | null;
  height: number | null;
};

/**
 * The names the server's tokenized image routes serve: a UUID with an image
 * extension (VALID_IMAGE_NAME_REGEX in each backend service). Other stored
 * names - e.g. the 64-hex content hashes of older uploads - get a 404 there,
 * so they keep their stored address, which still serves them.
 */
export const TOKENIZED_IMAGE_NAME_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|jpeg|webp|gif)$/i;

/**
 * Normalizes a resource type or path segment into its canonical route base segment:
 * - 'canvas' -> 'canvas'
 * - 'text-document' | 'text-documents' -> 'text-documents'
 * - 'html-document' | 'html-documents' -> 'html-documents'
 * - 'interactive-template' | 'interactive-templates' -> 'interactive-templates'
 */
export function normalizeResourceRouteBase(resource: string): string {
  const trimmed = (resource || '').trim().replace(/^\/+|\/+$/g, '');
  if (trimmed === 'text-document' || trimmed === 'text-documents') return 'text-documents';
  if (trimmed === 'html-document' || trimmed === 'html-documents') return 'html-documents';
  if (trimmed === 'interactive-template' || trimmed === 'interactive-templates') return 'interactive-templates';
  if (trimmed === 'canvas') return 'canvas';
  return trimmed;
}

/**
 * Check whether a URL matches the old stored canvas image URL pattern.
 */
export function isCanvasImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return OLD_CANVAS_IMAGE_URL_REGEX.test(url);
}

/**
 * Check whether a URL is an internal resource image URL, either in old stored format
 * (/api/canvas/files/images/<name>) or tokenized access format (/<base>/<id>/images/<name>).
 */
export function isResourceImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return OLD_CANVAS_IMAGE_URL_REGEX.test(url) || TOKENIZED_RESOURCE_IMAGE_URL_REGEX.test(url);
}

/**
 * Check whether a URL points to the tokenized text-document relative attachment route.
 */
export function isDocumentAttachmentUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return TOKENIZED_DOCUMENT_ATTACHMENT_URL_REGEX.test(url);
}

function utf8ByteLength(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length;
}

/**
 * Canonicalizes and validates a relative Markdown image path (`attachments/photo.jpg`, `./img/a.png`).
 * Enforces single-pass URL decoding, NFC normalization, <= 8 segments, no traversal (`..`),
 * no backslashes, no URI schemes, and a strict raster image extension allowlist (no `.svg`).
 */
export function normalizeSafeRelativeImagePath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (utf8ByteLength(trimmed) > MAX_RELATIVE_IMAGE_PATH_BYTES) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return null;
  if (trimmed.startsWith('/')) return null;
  if (trimmed.includes('?') || trimmed.includes('#')) return null;
  // Reject encoded NUL bytes, dots, slashes, or backslashes before decoding (aligned with hub attachment-path.ts).
  if (/%00|%2e|%2f|%5c/i.test(trimmed)) return null;

  const rawFirstSlash = trimmed.indexOf('/');
  const rawHead = rawFirstSlash === -1 ? trimmed : trimmed.slice(0, rawFirstSlash);
  if (rawHead.includes(':')) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return null;
  }

  if (!decoded || utf8ByteLength(decoded) > MAX_RELATIVE_IMAGE_PATH_BYTES) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(decoded)) return null;
  // Reject double-encoded traversal / slash / backslash sequences.
  if (/%00|%2e|%2f|%5c/i.test(decoded)) return null;
  if (decoded.startsWith('/')) return null;
  const decodedFirstSlash = decoded.indexOf('/');
  const decodedHead = decodedFirstSlash === -1 ? decoded : decoded.slice(0, decodedFirstSlash);
  if (decodedHead.includes(':')) return null;

  const segments = decoded.split('/');
  if (segments.length > 1 && segments[0] === '.') {
    segments.shift();
  }
  if (segments.length === 0 || segments.length > MAX_RELATIVE_IMAGE_SEGMENTS) return null;

  const normalizedSegments: string[] = [];
  for (const segment of segments) {
    const nfc = segment.normalize('NFC');
    if (!nfc || nfc === '.' || nfc === '..') return null;
    normalizedSegments.push(nfc);
  }

  const lastSegment = normalizedSegments[normalizedSegments.length - 1]!;
  if (!SAFE_RELATIVE_IMAGE_EXT_REGEX.test(lastSegment)) return null;

  return normalizedSegments.join('/');
}

/**
 * Returns true when `raw` is a safe relative raster image path (not an absolute URL or hub image route).
 */
export function isSafeRelativeImagePath(raw: string | null | undefined): boolean {
  if (!raw || isResourceImageUrl(raw) || isDocumentAttachmentUrl(raw)) return false;
  return normalizeSafeRelativeImagePath(raw) !== null;
}

/**
 * Encodes only spaces and Markdown-sensitive delimiters (`(`, `)`, `<`, `>`) in a relative path,
 * keeping Cyrillic and other Unicode characters human-readable. Idempotent on already-encoded paths.
 */
export function encodeMarkdownImagePath(relativePath: string): string {
  return relativePath.replace(/[ ()<>]/g, (ch) => {
    switch (ch) {
      case ' ': return '%20';
      case '(': return '%28';
      case ')': return '%29';
      case '<': return '%3C';
      case '>': return '%3E';
      default: return encodeURIComponent(ch);
    }
  });
}

function parseObsidianDimension(token: string): { width: number; height: number | null } | null {
  const match = /^(\d{1,5})(?:x(\d{1,5}))?$/i.exec(token.trim());
  if (!match) return null;
  const width = Number(match[1]);
  const height = match[2] ? Number(match[2]) : null;
  if (!Number.isInteger(width) || width < 1 || width > MAX_OBSIDIAN_IMAGE_DIM) return null;
  if (height !== null && (!Number.isInteger(height) || height < 1 || height > MAX_OBSIDIAN_IMAGE_DIM)) return null;
  return { width, height };
}

/**
 * Parses an Obsidian image embed (`![[photo.jpg]]`, `![[photo.jpg|640]]`, `![[photo.jpg|Caption]]`).
 * Returns null for non-image embeds (`![[Note]]`, `![[file.pdf]]`) and unsafe targets (`..`, `.svg`, schemes).
 */
export function parseObsidianImageEmbed(raw: string | null | undefined): ParsedObsidianImageEmbed | null {
  if (typeof raw !== 'string' || !RAW_EMBED_REGEX.test(raw)) return null;
  const inner = raw.slice(3, -2);
  const pipeIndex = inner.indexOf('|');
  const rawTarget = (pipeIndex === -1 ? inner : inner.slice(0, pipeIndex)).trim();
  const rawMeta = pipeIndex === -1 ? '' : inner.slice(pipeIndex + 1).trim();

  if (!rawTarget || rawTarget.includes('#')) return null;
  const normalizedPath = normalizeSafeRelativeImagePath(rawTarget);
  if (!normalizedPath) return null;

  let alt = '';
  let width: number | null = null;
  let height: number | null = null;

  if (rawMeta) {
    if (/^\d+(?:x\d+)?$/i.test(rawMeta)) {
      const dimOnly = parseObsidianDimension(rawMeta);
      if (dimOnly) {
        width = dimOnly.width;
        height = dimOnly.height;
      }
    } else {
      const lastPipe = rawMeta.lastIndexOf('|');
      const tail = lastPipe >= 0 ? rawMeta.slice(lastPipe + 1).trim() : '';
      if (lastPipe >= 0 && /^\d+(?:x\d+)?$/i.test(tail)) {
        alt = rawMeta.slice(0, lastPipe).trim();
        const trailingDim = parseObsidianDimension(tail);
        if (trailingDim) {
          width = trailingDim.width;
          height = trailingDim.height;
        }
      } else {
        alt = rawMeta;
      }
    }
  }

  return {
    raw,
    normalizedPath,
    src: encodeMarkdownImagePath(normalizedPath),
    alt,
    width,
    height,
  };
}

/**
 * Validates that a value is a safe, well-formed Obsidian image embed string suitable for `rawEmbed`.
 */
export function isValidRawEmbed(value: unknown): value is string {
  return typeof value === 'string' && parseObsidianImageEmbed(value) !== null;
}

const IMAGE_EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/**
 * Generates a readable timestamped name (`image-YYYYMMDD-HHmmss.<ext>`) for generic clipboard
 * screenshot uploads (`image.png`, `blob`, or empty filename), leaving meaningful filenames intact.
 */
export function formatClipboardImageFileName(
  file: Pick<File, 'name' | 'type'>,
  now: Date = new Date(),
): string {
  const trimmed = (file.name || '').trim();
  const isGeneric =
    !trimmed ||
    /^blob(?:\.[a-z0-9]+)?$/i.test(trimmed) ||
    /^image(?:\.(?:png|jpe?g|webp|gif))?$/i.test(trimmed);

  if (!isGeneric) return trimmed;

  const mimeExt = IMAGE_EXT_BY_MIME[(file.type || '').toLowerCase()];
  const nameExtMatch = /\.(png|jpe?g|webp|gif)$/i.exec(trimmed);
  const rawExt = mimeExt || nameExtMatch?.[1]?.toLowerCase() || 'png';
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;

  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `image-${stamp}.${ext}`;
}

export type ResolveDocumentImageUrlOptions = {
  apiBase?: string;
  snapshotId?: string | null;
};

/**
 * Resolves any supported text-document image `src`:
 * - legacy/tokenized hub S3 URLs -> `/text-documents/:id/images/<uuid>.<ext>?t=<token>`
 * - safe relative paths (`attachments/...`, `photo.jpg`) -> `/text-documents/:id/attachment?path=...&t=<token>[&snapshotId=...]`
 * - already-tokenized attachment URLs -> re-tokenized with the latest token
 * - external `http(s)://` and other URLs -> returned unchanged
 * Returns `''` for a relative attachment path when `documentId` or `token` is missing so
 * the browser does not fire bogus requests against the SPA route.
 */
export function resolveDocumentImageUrl(
  url: string | null | undefined,
  documentId: string | null | undefined,
  token: string | null | undefined,
  options?: ResolveDocumentImageUrlOptions,
): string {
  if (!url) return '';
  const apiBase = options?.apiBase ?? API_BASE;
  const snapshotId = options?.snapshotId?.trim() || '';

  if (isResourceImageUrl(url)) {
    return resolveResourceImageUrl(url, 'text-documents', documentId, token, apiBase);
  }

  let relativePath: string | null = null;
  if (isDocumentAttachmentUrl(url)) {
    try {
      const parsed = new URL(url, 'http://localhost');
      relativePath = normalizeSafeRelativeImagePath(parsed.searchParams.get('path'));
    } catch {
      relativePath = null;
    }
    if (!relativePath) return '';
  } else {
    relativePath = normalizeSafeRelativeImagePath(url);
  }

  if (relativePath) {
    if (!documentId || !token) return '';
    const cleanBase = (apiBase || '').replace(/\/+$/, '');
    const cleanId = encodeURIComponent(documentId);
    const params = new URLSearchParams();
    params.set('path', relativePath);
    params.set('t', token);
    if (snapshotId) params.set('snapshotId', snapshotId);
    return `${cleanBase}/text-documents/${cleanId}/attachment?${params.toString()}`;
  }

  return url;
}

/**
 * Given a stored or tokenized URL, resource type/base, resource ID, and token:
 * Maps old stored URLs (<base>/api/canvas/files/images/<uuid>.<ext>) to:
 * <API_BASE>/<resource base>/<id>/images/<name>?t=<token>
 *
 * If the URL is already tokenized, re-tokenizes with the new token.
 * External URLs, unsupported extensions and names the tokenized route does not
 * serve (see TOKENIZED_IMAGE_NAME_REGEX) are returned unchanged.
 * If no token or resourceId is provided, returns the URL unchanged.
 */
export function resolveResourceImageUrl(
  url: string | null | undefined,
  resourceTypeOrBase: string,
  resourceId: string | null | undefined,
  token: string | null | undefined,
  apiBase: string = API_BASE,
): string {
  if (!url) return '';
  if (!token || !resourceId) return url;

  let name: string | null = null;
  const oldMatch = url.match(OLD_CANVAS_IMAGE_URL_REGEX);
  if (oldMatch && oldMatch[1]) {
    name = oldMatch[1];
  } else {
    const tokenizedMatch = url.match(TOKENIZED_RESOURCE_IMAGE_URL_REGEX);
    if (tokenizedMatch && tokenizedMatch[3]) {
      name = tokenizedMatch[3];
    }
  }

  // Only names the tokenized route serves; anything else stays on its stored address.
  if (!name || !TOKENIZED_IMAGE_NAME_REGEX.test(name)) {
    return url;
  }

  const cleanBase = (apiBase || '').replace(/\/+$/, '');
  const cleanRouteBase = normalizeResourceRouteBase(resourceTypeOrBase);
  const cleanId = encodeURIComponent(resourceId);
  const cleanName = encodeURIComponent(name);
  const cleanToken = encodeURIComponent(token);

  return `${cleanBase}/${cleanRouteBase}/${cleanId}/images/${cleanName}?t=${cleanToken}`;
}

/**
 * Canvas-specific URL resolver (retains backward compatibility).
 */
export function resolveCanvasImageUrl(
  url: string | null | undefined,
  canvasId: string | null | undefined,
  token: string | null | undefined,
  apiBase: string = API_BASE,
): string {
  return resolveResourceImageUrl(url, 'canvas', canvasId, token, apiBase);
}

/**
 * Maps all old image URLs inside an HTML string (e.g. for iframe srcdoc) to tokenized access URLs.
 * Stored attributes in non-rendered documents should not pass through this.
 */
export function mapHtmlImageUrls(
  html: string,
  resourceTypeOrBase: string,
  resourceId: string | null | undefined,
  token: string | null | undefined,
  apiBase: string = API_BASE,
): string {
  if (!html || !token || !resourceId) return html;

  return html.replace(
    /(<img\b[^>]*?\bsrc\s*=\s*)(["']?)([^"'\s>]+)\2/gi,
    (fullMatch, prefix, quote, srcUrl) => {
      if (isResourceImageUrl(srcUrl)) {
        const resolved = resolveResourceImageUrl(srcUrl, resourceTypeOrBase, resourceId, token, apiBase);
        const q = quote || '"';
        return `${prefix}${q}${resolved}${q}`;
      }
      return fullMatch;
    },
  );
}

/**
 * Reverts a tokenized resource image URL back to the original stored URL format:
 * <API_BASE>/api/canvas/files/images/<uuid>.<ext> or /api/canvas/files/images/<uuid>.<ext>.
 * Preserves the original origin/prefix if present.
 */
export function unmapResourceImageUrl(url: string | null | undefined): string {
  if (!url) return '';
  const match = url.match(/^(https?:\/\/[^/]+)?(?:\/api)?\/(?:canvas|text-documents|html-documents|interactive-templates)\/[^/]+\/images\/([a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp|gif))(?:\?.*)?$/i);
  if (match) {
    const origin = match[1] || '';
    const name = match[2];
    return `${origin}/api/canvas/files/images/${name}`;
  }
  return url;
}

/**
 * Reverts all tokenized image URLs inside an HTML string back to the stored canvas URL format.
 * Used when serializing DOM preview back to persistent content.
 */
export function unmapHtmlImageUrls(html: string): string {
  if (!html) return html;
  return html.replace(
    /(<img\b[^>]*?\bsrc\s*=\s*)(["']?)([^"'\s>]+)\2/gi,
    (fullMatch, prefix, quote, srcUrl) => {
      const unmapped = unmapResourceImageUrl(srcUrl);
      if (unmapped !== srcUrl) {
        const q = quote || '"';
        return `${prefix}${q}${unmapped}${q}`;
      }
      return fullMatch;
    },
  );
}

export { resolveCanvasImageUrl as getCanvasImageUrl };
export default resolveCanvasImageUrl;

