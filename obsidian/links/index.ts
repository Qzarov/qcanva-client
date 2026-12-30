/** Paths passed by the host are vault-relative POSIX file names, never OS paths or URLs. */
export interface VaultLink {
  raw: string;
  syntax: 'wiki' | 'markdown' | 'path';
  embed: boolean;
  label: string;
  /** Original destination without alias/Markdown delimiters. Not a browser URL. */
  href: string;
  target: string;
  /** Decoded Obsidian heading or block reference, including the leading #. */
  subpath: string;
}

export type VaultResolution =
  | { status: 'resolved'; path: string; subpath: string }
  | { status: 'blocked' | 'missing' | 'ambiguous'; candidates: string[] };

export type VaultDrop = { type: 'text'; text: string } | { type: 'image'; src: string };

interface VaultOptions {
  /** Additional managed folder, relative to the vault root. qspace/ is always protected. */
  syncRoot?: string;
}

// Keep the web client's raster allowlist without importing its hub initialisation.
const raster = /\.(?:png|jpe?g|webp|gif|avif|bmp)$/i;
const documentFile = /\.(?:md|qcanvas)$/i;
const invalidChars = /[\u0000-\u001f\u007f\\:?#|<>\[\]]/;
const wiki = /^(!?)\[\[([^\[\]\r\n]+)\]\]$/;
const markdown = /^(!?)\[([^\[\]\r\n]*)\]\((?:<([^<>\r\n]+)>|((?:[^()<>\r\n]|\([^()\r\n]*\))+))\)$/;

function isSafeSegment(segment: string): boolean {
  return !!segment && segment === segment.trim() && !segment.startsWith('.') && !segment.endsWith('.') && segment !== '~'
    && !invalidChars.test(segment) && !/%[\da-f]{2}/i.test(segment);
}

function isVaultPath(path: string): boolean {
  return path.split('/').every(isSafeSegment);
}

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Parses one whole link or an image node's bare src. Leave malformed text untouched. */
export function parseVaultLink(raw: string): VaultLink | null {
  const w = wiki.exec(raw);
  const md = w ? null : markdown.exec(raw);
  const syntax = w ? 'wiki' : md ? 'markdown' : 'path';
  const [address, alias] = w ? w[2]!.split('|') : [];
  const href = (address ?? md?.[3] ?? md?.[4] ?? raw).trim();
  const hash = href.indexOf('#');
  const path = hash < 0 ? href : href.slice(0, hash);
  // Decode once, but never turn encoded separators or dots into a different path.
  if (/%(?:00|2e|2f|5c)/i.test(path)) return null;
  const target = decode(path);
  const subpath = hash < 0 ? '' : decode(href.slice(hash));
  if (target === null || subpath === null || /[\u0000-\u001f\u007f]/.test(subpath)) return null;
  if (!target && (!subpath || syntax === 'path')) return null;
  if (target && !target.split('/').every(s => s === '.' || s === '..' || isSafeSegment(s))) return null;
  // A server image route must never be reinterpreted as a local namesake.
  if (/(?:^|\/)(?:api\/canvas\/files|(?:canvas|text-documents|html-documents|interactive-templates)\/[^/]+)\/images\//i.test(target)) return null;

  const embed = (w ?? md)?.[1] === '!';
  const caption = alias?.trim();
  const label = md?.[2] || (embed && /^\d+(?:x\d+)?$/i.test(caption ?? '') ? '' : caption)
    || target.split('/').pop()?.replace(/\.md$/i, '') || subpath;
  return { raw, syntax, embed, label, href, target, subpath };
}

/** Return only explicit links, never treat arbitrary node text as a path. */
export function findVaultLinks(text: string): VaultLink[] {
  const links: VaultLink[] = [];
  const pattern = /!?\[\[[^\[\]\r\n]+\]\]|!?\[[^\[\]\r\n]*\]\((?:<[^<>\r\n]+>|(?:[^()<>\r\n]|\([^()\r\n]*\))+)\)/g;
  for (const match of text.matchAll(pattern)) {
    const link = parseVaultLink(match[0]);
    if (link) links.push(link);
  }
  return links;
}

function syncFolder(options: VaultOptions): string | null {
  const root = (options.syncRoot ?? 'qspace').replace(/\/$/, '');
  return isVaultPath(root) ? root.normalize('NFC').toLowerCase() : null;
}

function inSync(path: string, root: string): boolean {
  const lower = path.normalize('NFC').toLowerCase();
  return lower === root || lower.startsWith(root + '/') || lower === 'qspace' || lower.startsWith('qspace/');
}

function relativeTarget(source: string, target: string, root: string): string | null {
  const parts = source.split('/').slice(0, -1);
  const synced = inSync(source, root);
  for (const part of target.split('/')) {
    if (part === '.') continue;
    if (part === '..') {
      if (!parts.pop()) return null;
    } else {
      parts.push(part);
    }
    // Reject even a temporary escape followed by a return through the root.
    if (inSync(parts.join('/'), root) !== synced) return null;
  }
  return parts.join('/');
}

/**
 * No filesystem or MetadataCache fallback. A result identifies a candidate in the supplied
 * snapshot only. The host must recheck the real path and current file before reading it.
 */
export function resolveVaultLink(
  input: string | VaultLink,
  sourcePath: string,
  files: readonly { path: string }[],
  options: VaultOptions & { movedCopy?: boolean } = {},
): VaultResolution {
  const blocked: VaultResolution = { status: 'blocked', candidates: [] };
  const root = syncFolder(options);
  if (!root || options.movedCopy || !isVaultPath(sourcePath)) return blocked;
  const link = parseVaultLink(typeof input === 'string' ? input : input.raw);
  if (!link) return blocked;
  const { target, subpath } = link;
  const synced = inSync(sourcePath, root);
  const shortWiki = link.syntax === 'wiki' && !!target && !target.includes('/');
  const names = new Set<string>();
  if (!target) {
    names.add(sourcePath);
  } else {
    const file = target.split('/').pop()!;
    if (!isSafeSegment(file)) return blocked;
    // Only a link may omit .md. An opaque image ID or unsupported embed isn't a note.
    const path = link.syntax !== 'path' && !file.includes('.') ? target + '.md' : target;
    if (!documentFile.test(path) && !raster.test(path)) return blocked;
    if (shortWiki) {
      names.add(path);
    } else if (link.syntax === 'wiki' && inSync(path, root)) {
      // A vault-qualified managed path must never fall back to a personal subfolder.
      if (!synced) return blocked;
      names.add(path);
    } else {
      const relative = relativeTarget(sourcePath, path, root);
      if (!relative) return blocked;
      names.add(relative);
      // Qualified wikilinks may be vault paths. Never guess between two existing files.
      if (link.syntax === 'wiki' && isVaultPath(path)) names.add(path);
    }
  }

  const matches = new Set<string>();
  for (const { path } of files) {
    const key = shortWiki ? path.slice(path.lastIndexOf('/') + 1) : path;
    if (!names.has(key) || !isVaultPath(path)) continue;
    if (inSync(path, root) !== synced) return blocked;
    matches.add(path);
  }
  const candidates = [...matches];
  if (candidates.length === 1) return { status: 'resolved', path: candidates[0]!, subpath };
  return { status: candidates.length ? 'ambiguous' : 'missing', candidates };
}

/** Explicit relative paths preserve the chosen target even when its basename is duplicated. */
export function createVaultDrop(sourcePath: string, targetPath: string, options: VaultOptions = {}): VaultDrop | null {
  const root = syncFolder(options);
  if (!root || !isVaultPath(sourcePath) || !isVaultPath(targetPath)
    || inSync(sourcePath, root) !== inSync(targetPath, root)) return null;
  const from = sourcePath.split('/').slice(0, -1);
  const to = targetPath.split('/');
  let common = 0;
  while (common < from.length && from[common] === to[common]) common++;
  const relative = '../'.repeat(from.length - common) + to.slice(common).join('/');
  if (raster.test(targetPath)) return { type: 'image', src: relative.replace(/%/g, '%25') };
  if (!documentFile.test(targetPath)) return null;
  const label = to[to.length - 1]!.replace(documentFile, '');
  const path = relative.startsWith('../') ? relative : './' + relative;
  return { type: 'text', text: `[[${path.replace(/%/g, '%25')}|${label}]]` };
}
