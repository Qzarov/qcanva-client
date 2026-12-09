/**
 * Which files are pictures or videos, by type or by extension - the same
 * lists the hub uses to make card pictures (canvas-server-back
 * src/drive/thumbs/thumb-formats.ts). A RAW or a HEIC often arrives as
 * application/octet-stream, so the extension decides.
 */
const VIDEO_EXT = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', '3gp', 'ogv', 'mts', 'm2ts', 'wmv', 'mpg', 'mpeg']);
const HEIF_EXT = new Set(['heic', 'heif', 'avif', 'hif']);
const RAW_EXT = new Set(['cr2', 'cr3', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'dng', 'orf', 'rw2', 'raf', 'pef', 'srw', 'x3f', '3fr', 'iiq', 'rwl']);
const IMAGE_EXT = new Set(['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'tif', 'tiff', 'bmp']);
/** What a browser shows in an <img> on its own. */
const BROWSER_IMAGE_EXT = new Set(['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'bmp', 'avif']);

const extension = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

type FileLike = { name: string; mime?: string | null; kind?: string };

export function isVideoFile(file: FileLike): boolean {
  return file.kind === 'video' || Boolean(file.mime?.startsWith('video/')) || VIDEO_EXT.has(extension(file.name));
}

export function isPictureFile(file: FileLike): boolean {
  if (isVideoFile(file)) return false;
  const ext = extension(file.name);
  if (HEIF_EXT.has(ext) || RAW_EXT.has(ext) || IMAGE_EXT.has(ext)) return true;
  return file.kind === 'photo' || (Boolean(file.mime?.startsWith('image/')) && file.mime !== 'image/svg+xml');
}

/**
 * Documents the hub draws a card picture of too (thumb-formats.ts): a PDF's
 * first page, an EPUB's cover, the start of a text file.
 */
const DOC_PICTURE_EXT = new Set(['pdf', 'epub', 'txt', 'md', 'markdown', 'log']);
const MARKDOWN_EXT = new Set(['md', 'markdown']);

export function isMarkdownFile(file: FileLike): boolean {
  if (file.kind && file.kind !== 'file') return false;
  if (MARKDOWN_EXT.has(extension(file.name))) return true;
  const mime = (file.mime ?? '').toLowerCase();
  return mime === 'text/markdown' || mime === 'text/x-markdown';
}

const FILE_TRAILING_EXT_RE = /\.[a-zA-Z0-9]{1,8}$/;
const RENAME_EXPLICIT_EXT_RE = /\.[a-zA-Z][a-zA-Z0-9]{0,9}$/;

/** Strips a trailing 1–8 alphanumeric extension for display; keeps leading-dot names (e.g. ".env") and non-empty base. */
export function displayFileName(name: string): string {
  if (!name || name.startsWith('.')) return name;
  const stripped = name.replace(FILE_TRAILING_EXT_RE, '');
  return stripped.length > 0 ? stripped : name;
}

/** Initial value for the rename prompt: files hide their extension. */
export function editableFileName(name: string, isFile = true): string {
  return isFile ? displayFileName(name) : name;
}

/** Re-appends the original extension on rename when the user omitted an extension. */
export function resolveRenamedFileName(input: string, originalName: string, isFile = true): string {
  const trimmed = input.trim();
  if (!trimmed || !isFile) return trimmed;
  if (originalName.startsWith('.')) return trimmed;
  const origMatch = originalName.match(FILE_TRAILING_EXT_RE);
  if (!origMatch) return trimmed;
  if (trimmed.toLowerCase().endsWith(origMatch[0].toLowerCase())) return trimmed;
  return RENAME_EXPLICIT_EXT_RE.test(trimmed) ? trimmed : `${trimmed}${origMatch[0]}`;
}

export function isDocumentWithPicture(file: FileLike): boolean {
  if (DOC_PICTURE_EXT.has(extension(file.name))) return true;
  return file.mime === 'application/pdf' || file.mime === 'application/epub+zip';
}

/** A card with a picture square: pictures, videos, and the documents above. */
export function hasCardPicture(file: FileLike): boolean {
  return isPictureFile(file) || isVideoFile(file) || isDocumentWithPicture(file);
}

/** A picture the browser can show as it is (the fallback when the hub has no card picture). */
export function isBrowserImage(file: FileLike): boolean {
  const ext = extension(file.name);
  if (BROWSER_IMAGE_EXT.has(ext)) return true;
  return ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif'].includes(file.mime ?? '');
}
