import { onScopeDispose, reactive } from 'vue';
import { driveApi } from '../api/drive';
import { useCardPreviews } from './useCardPreviews';

const COVERS = 4;
const PARALLEL = 4;
const KEPT_MS = 5 * 60_000;
/** Links are signed for many files at once, so the folders found together ask together. */
const COLLECT_MS = 40;
const PAUSE_MS = 5000;
const MAX_TRIES = 3;

/** Asked again only after a while: the same folders show on Home, in the storage and in a Space. */
const known = new Map<string, { at: number; fileIds: string[] }>();

export const resetFolderCovers = () => known.clear();

const statusOf = (error: unknown): number => Number((error as { status?: unknown } | null)?.status) || 0;

/**
 * The pictures inside Q Space folders, for the folders' tiles. The hub has no cover of its own for a
 * folder, so its first pictures are asked for, a few folders at a time, and only for the folders the
 * list shows. A folder without pictures, closed or gone keeps its icon and is not asked about again;
 * a hub that is busy or away gets a pause.
 */
export function useFolderCovers() {
  const files = reactive<Record<string, string[]>>({});
  const previews = useCardPreviews();
  const asked = new Set<string>();
  const queue: string[] = [];
  const tries = new Map<string, number>();
  let found: string[] = [];
  let active = 0;
  let disposed = false;
  let collectTimer: ReturnType<typeof setTimeout> | null = null;
  let pauseTimer: ReturnType<typeof setTimeout> | null = null;

  const sourceOf = (fileId: string) => ({ key: `cover:${fileId}`, fileId });

  async function ask(folderId: string): Promise<void> {
    try {
      const hit = known.get(folderId);
      let fileIds = hit && Date.now() - hit.at < KEPT_MS ? hit.fileIds : null;
      if (!fileIds) {
        const { items } = await driveApi.getFolderItems(folderId, { slice: 'media', limit: COVERS });
        fileIds = items.slice(0, COVERS).map((item) => item.id);
        known.set(folderId, { at: Date.now(), fileIds });
      }
      if (disposed || !fileIds.length) return;
      files[folderId] = fileIds;
      found.push(...fileIds);
      collectTimer ??= setTimeout(() => {
        collectTimer = null;
        void previews.load(found.map(sourceOf));
        found = [];
      }, COLLECT_MS);
    } catch (error) {
      const status = statusOf(error);
      const attempt = (tries.get(folderId) ?? 0) + 1;
      tries.set(folderId, attempt);
      // A refusal (closed, gone) is an answer. No connection, «too many» and a failing hub are not.
      if (disposed || attempt >= MAX_TRIES || (status >= 400 && status < 500 && status !== 429)) return;
      queue.push(folderId);
      pauseTimer ??= setTimeout(() => {
        pauseTimer = null;
        pump();
      }, PAUSE_MS);
    }
  }

  function pump(): void {
    while (active < PARALLEL && queue.length && !disposed && !pauseTimer) {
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
    if (collectTimer) clearTimeout(collectTimer);
    if (pauseTimer) clearTimeout(pauseTimer);
  });

  return {
    load,
    coversOf: (folderId: string | null | undefined): string[] =>
      (folderId ? (files[folderId] ?? []).flatMap((id) => previews.previewOf(sourceOf(id).key) ?? []) : []),
  };
}
