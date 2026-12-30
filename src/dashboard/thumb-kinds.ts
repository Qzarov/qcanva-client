import { isJsonCanvasPreviewEnabled } from '../navigation/jsonCanvasFlag';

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

/** Untrusted SVG and layered PSD use a raster thumbnail, never the original image. */
function rasterOnly(file: FileLike) {
  const ext = extension(file.name);
  const mime = (file.mime ?? '').toLowerCase();
  return ext === 'svg' || mime === 'image/svg+xml' ||
    (import.meta.env.VITE_QSPACE_EXTENDED_THUMBS_ENABLED === '1' && (ext === 'psd' || mime === 'image/vnd.adobe.photoshop'));
}

export function isVideoFile(file: FileLike): boolean {
  return file.kind === 'video' || Boolean(file.mime?.startsWith('video/')) || VIDEO_EXT.has(extension(file.name));
}

export function isPictureFile(file: FileLike): boolean {
  if (rasterOnly(file) || isVideoFile(file)) return false;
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

export function canPreviewJsonCanvas(file: FileLike): boolean {
  return isJsonCanvasPreviewEnabled() && (!file.kind || file.kind === 'file') && extension(file.name) === 'canvas';
}

export function isMarkdownFile(file: FileLike): boolean {
  if ((file.kind && file.kind !== 'file') || canPreviewJsonCanvas(file)) return false;
  if (MARKDOWN_EXT.has(extension(file.name))) return true;
  const mime = (file.mime ?? '').toLowerCase();
  return mime === 'text/markdown' || mime === 'text/x-markdown';
}

const FILE_TRAILING_EXT_RE = /\.[a-zA-Z0-9]{1,8}$/;
const COMPOUND_EXT_RE = /\.tar\.(?:gz|bz2|xz)$/i;

const KNOWN_EXTENSIONS = new Set([
  'md', 'markdown', 'txt', 'rtf', 'pdf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp',
  'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'html', 'htm', 'css', 'js', 'ts', 'py', 'sh', 'sql', 'log', 'epub',
  'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'avif', 'bmp', 'tif', 'tiff',
  'mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v',
  'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac',
  'zip', 'rar', '7z', 'gz', 'tar', 'tgz', 'bz2', 'xz', 'tar.gz', 'tar.bz2', 'tar.xz',
]);

/** The trailing extension of a name (with its dot); `.tar.gz`-style compounds count as one. */
function trailingExtension(name: string): string | null {
  if (!name || name.startsWith('.')) return null;
  const compound = name.match(COMPOUND_EXT_RE);
  if (compound && compound.index !== undefined && compound.index > 0) return compound[0];
  const m = name.match(FILE_TRAILING_EXT_RE);
  return m && m.index !== undefined && m.index > 0 ? m[0] : null;
}

/** Strips a trailing 1–8 alphanumeric extension for display; keeps leading-dot names (e.g. ".env") and non-empty base. */
export function displayFileName(name: string): string {
  const ext = trailingExtension(name);
  return ext ? name.slice(0, name.length - ext.length) : name;
}

/** Initial value for the rename prompt: files hide their extension. */
export function editableFileName(name: string, isFile = true): string {
  return isFile ? displayFileName(name) : name;
}

/**
 * Re-appends the original extension on rename unless the user typed that same
 * extension or another well-known one (so "John.Smith" stays "John.Smith.pdf").
 */
export function resolveRenamedFileName(input: string, originalName: string, isFile = true): string {
  const trimmed = input.trim();
  if (!isFile) return trimmed;
  if (!trimmed || /^\.+$/.test(trimmed)) return originalName;
  const origExt = trailingExtension(originalName);
  if (!origExt) return trimmed;
  const lowerTrimmed = trimmed.toLowerCase();
  const lowerOrigExt = origExt.toLowerCase();
  if (lowerTrimmed === lowerOrigExt) return originalName;
  if (lowerTrimmed.endsWith(lowerOrigExt) && trimmed.length > origExt.length) return trimmed;
  const typed = trailingExtension(trimmed);
  if (typed) {
    if (COMPOUND_EXT_RE.test(origExt) && typed.toLowerCase() === '.tar') {
      return `${trimmed.slice(0, -typed.length)}${origExt}`;
    }
    if (KNOWN_EXTENSIONS.has(typed.slice(1).toLowerCase())) return trimmed;
  }
  return `${trimmed}${origExt}`;
}

export function isDocumentWithPicture(file: FileLike): boolean {
  if (DOC_PICTURE_EXT.has(extension(file.name))) return true;
  return file.mime === 'application/pdf' || file.mime === 'application/epub+zip';
}

const EXTENDED_PICTURE_EXT = new Set([
  'svg',
  'js mjs cjs jsx ts tsx vue svelte py css scss sass less html htm json jsonl xml yaml yml toml sql sh bash zsh php rb go java kt kts rs c h cpp cc cxx hpp cs swift scala lua pl r dart graphql',
  'mp3 wav flac ogg m4a aac opus oga',
  'psd',
].flatMap(group => group.split(' ')));

/** A card with a picture square: pictures, videos, and the documents above. */
export function hasCardPicture(file: FileLike, qDisk = true): boolean {
  if (qDisk && import.meta.env.VITE_QSPACE_EXTENDED_THUMBS_ENABLED === '1') {
    if (EXTENDED_PICTURE_EXT.has(extension(file.name)) || rasterOnly(file)) return true;
  }
  return isPictureFile(file) || isVideoFile(file) || isDocumentWithPicture(file);
}

/** A picture the browser can show as it is (the fallback when the hub has no card picture). */
export function isBrowserImage(file: FileLike): boolean {
  if (rasterOnly(file)) return false;
  const ext = extension(file.name);
  if (BROWSER_IMAGE_EXT.has(ext)) return true;
  return ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif'].includes(file.mime ?? '');
}
