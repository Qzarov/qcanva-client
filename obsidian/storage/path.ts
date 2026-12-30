import { lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

interface PathOptions {
  forCreate?: boolean;
  configDir?: string;
  syncDir?: string;
  agentRoots?: ReadonlySet<string>;
  localOnly?: boolean;
}

function fold(value: string) {
  return value.normalize('NFC').toLowerCase();
}

function deny(): never {
  throw new Error('Недоступный путь в хранилище');
}

function segments(path: string) {
  const parts = path.split('/');
  // Use only Obsidian's vault-relative spelling, before any path normalization.
  if (parts.some((part) => !part || part === '.' || part === '..' ||
    /[\\:\x00-\x1f]|[. ]$/.test(part))) deny();
  return parts;
}

function within(parts: string[], dir: string) {
  return segments(dir).every((part, index) => fold(part) === parts[index]);
}

export function inside(root: string, absolute: string) {
  const path = relative(root, absolute);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

function markedAncestor(directory: string) {
  for (let current = directory; ; current = dirname(current)) {
    if (lstatSync(join(current, '.qspace'), { throwIfNoEntry: false })) return true;
    if (dirname(current) === current) return false;
  }
}

/**
 * Desktop only. Validate again for each Vault call, including inside process().
 * This protects an ordinary nested vault, not a mount or an OS-level file lock.
 */
export function checkVaultPath(root: string, path: string, options: PathOptions = {}) {
  if (!isAbsolute(root) || !lstatSync(resolve(root)).isDirectory()) deny();
  const parts = segments(path);
  const names = parts.map(fold);
  if (names.some((part) => part.startsWith('.')) ||
    within(names, options.configDir ?? '.obsidian')) deny();

  let absolute = realpathSync.native(root);
  const target = join(absolute, ...parts);
  let managed = names[0] === 'qspace' || within(names, options.syncDir ?? 'qspace') ||
    [...(options.agentRoots ?? [])].some((dir) => inside(dir, target)) || markedAncestor(absolute);
  for (const [index, part] of parts.entries()) {
    // A renamed service root stays protected even when the service is offline.
    if (index > 0 && !managed && lstatSync(join(absolute, '.qspace'), { throwIfNoEntry: false })) managed = true;
    if (managed && (options.localOnly || options.forCreate)) deny();
    absolute = join(absolute, part);
    const stat = lstatSync(absolute, { throwIfNoEntry: false });
    if (index < parts.length - 1) {
      if (!stat?.isDirectory()) deny();
    } else if (options.forCreate) {
      if (stat) deny();
      break;
    } else if (!stat?.isFile() || stat.nlink !== 1) {
      deny();
    }
    // lstat rejects links (including junctions) without following them. Also
    // reject aliases resolving to another name, e.g. Windows short paths.
    if (realpathSync.native(absolute).normalize('NFC') !== absolute.normalize('NFC')) deny();
  }
  return { absolute, managed };
}
