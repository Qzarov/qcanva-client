import { onScopeDispose, reactive } from 'vue';
import { driveApi, resolveDownloadUrl } from '../api/drive';

const COVERS = 4;
const PARALLEL = 4;
const KEPT_MS = 5 * 60_000;

/** Asked again only after a while: the same folders show on Home, in the storage and in a Space. */
const known = new Map<string, { at: number; fileIds: string[] }>();

export const resetFolderCovers = () => known.clear();

/**
 * The pictures inside Q Space folders, for the folders' tiles. The hub has no cover of its own for a
 * folder, so its first pictures are asked for, a few folders at a time, and only for the folders the
 * list shows. A folder without pictures of its own keeps its icon.
 */
export function useFolderCovers() {
  const covers = reactive<Record<string, string[]>>({});
  const asked = new Set<string>();
  const queue: string[] = [];
  let active = 0;
  let disposed = false;

  async function filesOf(folderId: string): Promise<string[]> {
    const hit = known.get(folderId);
    if (hit && Date.now() - hit.at < KEPT_MS) return hit.fileIds;
    const { items } = await driveApi.getFolderItems(folderId, { slice: 'media', limit: COVERS });
    const fileIds = items.slice(0, COVERS).map((item) => item.id);
    known.set(folderId, { at: Date.now(), fileIds });
    return fileIds;
  }

  async function ask(folderId: string): Promise<void> {
    try {
      const fileIds = await filesOf(folderId);
      if (disposed || !fileIds.length) return;
      const { links } = await driveApi.getThumbLinks(fileIds);
      if (disposed) return;
      const urls = fileIds.flatMap((id) => {
        const link = links?.[id];
        return link?.status === 'ready' ? [resolveDownloadUrl(link.url)] : [];
      });
      if (urls.length) covers[folderId] = urls;
    } catch {
      // A cover is decoration: the folder keeps its icon and is asked about again later.
      asked.delete(folderId);
    }
  }

  function pump(): void {
    while (active < PARALLEL && queue.length && !disposed) {
      active += 1;
      void ask(queue.shift()!).finally(() => {
        active -= 1;
        pump();
      });
    }
  }

  function load(folderIds: readonly string[]): void {
    for (const id of folderIds) {
      if (!id || asked.has(id)) continue;
      asked.add(id);
      queue.push(id);
    }
    pump();
  }

  onScopeDispose(() => {
    disposed = true;
    queue.length = 0;
  });

  return { load, coversOf: (folderId: string | null | undefined): string[] => (folderId ? covers[folderId] ?? [] : []) };
}
