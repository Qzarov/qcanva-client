import { computed, onScopeDispose, ref, shallowReactive, type Ref } from 'vue';
import {
  resolveShareAssetUrl,
  sharesApi,
  type PublicShareItemDto,
  type PublicShareUnlockedResponse,
} from '../api/shares';
import type { FeedTreeNode } from '../dashboard/feed-tree';

export interface LinkRaw { link: PublicShareItemDto; coverUrls?: string[] }
export type LinkNode = FeedTreeNode<LinkRaw>;

/** What one folder of a share holds. */
interface Level { folders: PublicShareItemDto[]; items: PublicShareItemDto[] }

const DOCUMENT_KINDS = ['canvas', 'text-document', 'html-document', 'interactive-template', 'board', 'sheet', 'wishlist'];
/** «Лента» walks the folders of a share one request each: this many at most, a few at a time. */
export const LINK_FOLDERS_MAX = 60;
const AT_ONCE = 4;

const isFolder = (item: PublicShareItemDto) => item.kind === 'folder' || item.kind === 'yandex-folder';
export const isLinkDocument = (item: PublicShareItemDto) => DOCUMENT_KINDS.includes(item.kind ?? '');
const keyOf = (item: PublicShareItemDto) => item.key || item.id || item.subPath || item.path || item.name;
const levelOf = (share: Pick<PublicShareUnlockedResponse, 'folders' | 'items'>): Level => {
  const folders = new Map<string, PublicShareItemDto>();
  for (const item of [...(share.folders ?? []), ...(share.items ?? []).filter(isFolder)]) folders.set(keyOf(item), item);
  return { folders: [...folders.values()], items: (share.items ?? []).filter((item) => !isFolder(item)) };
};

/** The folders and files behind a public link, as the nodes of the explorer's own feeds. */
export function useLinkTree(share: Ref<PublicShareUnlockedResponse>) {
  const levels = shallowReactive(new Map<string, Level>());
  const pending = new Map<string, Promise<Level>>();
  const walking = ref(false);
  const truncated = ref(false);
  /** Some folder did not answer: `walk` again asks only for what is missing. */
  const failed = ref(false);
  let disposed = false;
  onScopeDispose(() => { disposed = true; });

  const root = computed(() => levelOf(share.value));

  function open(folder: PublicShareItemDto): Promise<Level> {
    const key = keyOf(folder);
    let request = pending.get(key);
    if (!request) {
      const subPath = folder.subPath ?? folder.path ?? undefined;
      request = sharesApi.getPublic(share.value.token, subPath ? { subPath } : { subFolderId: folder.id ?? undefined })
        .then((res) => {
          if (res.locked !== null) throw new Error('locked');
          const level = levelOf(res);
          levels.set(key, level);
          return level;
        });
      pending.set(key, request);
      request.catch(() => pending.delete(key));
    }
    return request;
  }

  /** Reads the nested folders, breadth first, so that «Лента» and the search see everything. */
  async function walk(): Promise<void> {
    if (walking.value) return;
    walking.value = true;
    const seen = new Set<string>();
    let queue = [...root.value.folders];
    truncated.value = false;
    failed.value = false;
    try {
      while (queue.length) {
        const batch: PublicShareItemDto[] = [];
        for (const folder of queue) if (!seen.has(keyOf(folder))) { seen.add(keyOf(folder)); batch.push(folder); }
        if (seen.size > LINK_FOLDERS_MAX) {
          batch.splice(Math.max(0, batch.length - (seen.size - LINK_FOLDERS_MAX)));
          truncated.value = true;
        }
        const next: PublicShareItemDto[] = [];
        for (let at = 0; at < batch.length; at += AT_ONCE) {
          const found = await Promise.allSettled(batch.slice(at, at + AT_ONCE).map(open));
          if (disposed) return;
          for (const one of found) {
            if (one.status === 'fulfilled') next.push(...one.value.folders);
            else failed.value = true;
          }
        }
        if (truncated.value) break;
        queue = next;
      }
    } finally {
      walking.value = false;
    }
  }

  function fileNode(item: PublicShareItemDto): LinkNode {
    const key = `link:${keyOf(item)}`;
    return {
      key,
      selectKey: key,
      kind: isLinkDocument(item) ? item.kind! : 'file',
      name: item.name,
      mime: item.mime,
      isBranch: false,
      updatedAt: item.updatedAt,
      sizeBytes: item.size,
      previewUrl: item.previewUrl ? resolveShareAssetUrl(item.previewUrl) : null,
      raw: { link: item },
    };
  }

  function folderNode(item: PublicShareItemDto): LinkNode {
    const key = `link-folder:${keyOf(item)}`;
    const level = levels.get(keyOf(item));
    return {
      key,
      selectKey: key,
      kind: 'folder',
      name: item.name,
      isBranch: true,
      updatedAt: item.updatedAt,
      count: level ? level.folders.length + level.items.length : null,
      loadChildren: async () => nodesOf(await open(item)),
      raw: {
        link: item,
        coverUrls: level?.items.flatMap((one) => (one.previewUrl ? [resolveShareAssetUrl(one.previewUrl)] : [])).slice(0, 4),
      },
    };
  }

  const nodesOf = (level: Level): LinkNode[] => [...level.folders.map(folderNode), ...level.items.map(fileNode)];

  /** Folder by folder. */
  const tree = computed(() => nodesOf(root.value));
  /** Every file read so far, wherever it lies. */
  const feed = computed(() => {
    const found = new Map<string, LinkNode>();
    for (const level of [root.value, ...levels.values()]) for (const item of level.items) found.set(keyOf(item), fileNode(item));
    return [...found.values()];
  });

  /** What lies in the same folder as `node`. */
  function siblingsOf(node: LinkNode): LinkNode[] {
    const key = keyOf(node.raw.link);
    const level = [root.value, ...levels.values()].find((one) => one.items.some((item) => keyOf(item) === key));
    return level ? nodesOf(level) : [node];
  }

  return { tree, feed, siblingsOf, walk, walking, truncated, failed };
}
