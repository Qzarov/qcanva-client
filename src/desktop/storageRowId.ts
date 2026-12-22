/** Which storage row a menu entry stands for. Kept apart from the menu item so importing it loads nothing heavy. */
export interface StorageMenuEntry {
  key: string;
  id?: string | null;
  kind?: string;
}

/**
 * The storage row a menu entry stands for, or null when it is not a Q Space folder or album (a Yandex Disk
 * folder, a file, the home root, a section).
 */
export function storageRowIdOf(entry: StorageMenuEntry | undefined, albumId?: string | null): string | null {
  if (albumId) return `album:${albumId}`;
  if (!entry) return null;
  const { key, kind } = entry;
  if (key.startsWith('y:') || key.startsWith('yandex') || key === 'clouds:yandex' || (kind ?? '').startsWith('yandex')) return null;
  if (key === 'qspace:home' || kind === 'home' || kind === 'root' || kind === 'section') return null;
  const rawOf = (prefix: string) => entry.id || (key.startsWith(prefix) ? key.slice(prefix.length) : '');
  if (kind === 'folder' || key.startsWith('folder:')) {
    const id = rawOf('folder:');
    return id ? `folder:${id}` : null;
  }
  if (kind === 'album' || kind === 'space' || key.startsWith('album:') || key.startsWith('space:')) {
    const id = entry.id || key.replace(/^(album|space):/, '');
    return id ? `album:${id}` : null;
  }
  return null;
}
