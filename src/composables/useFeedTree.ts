import { driveApi, resolveDownloadUrl, type DriveItem } from '../api/drive';
import { spacesApi, type SpaceDetails, type SpaceFeedItem, type SpaceSource } from '../api/spaces';
import { SPACE_PAGE, type FeedTreeNode } from '../dashboard/feed-tree';
import { useI18n } from './useI18n';

export interface FeedTreeRaw { item?: SpaceFeedItem; folderId?: string; sourceId?: string; yandexSourceId?: string; yandexSubpath?: string; spaceId?: string; coverUrls?: string[] }

type Node = FeedTreeNode<FeedTreeRaw>;

const PAGE = 200;
/** Stops a cursor that never ends; 100 pages of 200 is far above any real folder. */
const PAGES_MAX = 100;

/** A Drive file as an item of a Space feed; the same shape `DashboardSpace` shows inside a folder. */
export function mapDriveItemToSpaceFeedItem(it: DriveItem, sourceId: string | null): SpaceFeedItem {
  const mappedKind = it.kind === 'photo' || it.kind === 'video' ? 'file' : it.kind;
  const mediaType = it.kind === 'video' ? 'video' : it.kind === 'photo' ? 'image' : null;
  return {
    key: `q:${mappedKind}:${it.id}`,
    sourceId,
    origin: 'qspace',
    kind: mappedKind,
    id: it.id,
    path: null,
    name: it.name,
    mime: it.mime ?? null,
    mediaType,
    size: it.sizeBytes ?? null,
    updatedAt: it.updatedAt ?? it.sortDate ?? null,
    owner: { id: it.ownerId, name: null },
    addedBy: { id: it.ownerId, name: null },
    previewUrl: null,
    hash: it.hash ?? null,
    mediaProcessed: it.mediaProcessed,
    videoRendition: it.videoRendition,
    folderId: it.parentId ?? null,
  };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const sortNodes = (nodes: Node[]) => nodes.sort((a, b) => (
  Number(b.isBranch) - Number(a.isBranch) || collator.compare(a.name, b.name)
));
const stripDisk = (path: string) => path.replace(/^disk:/, '');

/** Every item of a Drive folder, page by page; `onPage` gets what is known so far. */
export async function allFolderItems(folderId: string, onPage?: (items: DriveItem[]) => boolean): Promise<DriveItem[]> {
  const found: DriveItem[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const res: Awaited<ReturnType<typeof driveApi.getFolderItems>> = await driveApi.getFolderItems(folderId, {
      slice: 'all', limit: PAGE, ...(cursor ? { cursor } : {}),
    });
    found.push(...(res?.items ?? []));
    cursor = res?.nextCursor ?? null;
    if (onPage && !onPage(found)) break;
    if (!cursor) break;
  }
  return found;
}

/** The feed of a Space (of some of its sources, or only what was added one by one), page by page, up to `max` items. */
export async function allSpaceItems(
  spaceId: string, sourceIds: string[] | undefined, max: number, onPage?: (items: SpaceFeedItem[]) => boolean, direct = false,
): Promise<SpaceFeedItem[]> {
  const items: SpaceFeedItem[] = [];
  let offset = 0;
  for (let page = 0; page < PAGES_MAX && items.length < max; page += 1) {
    const res = await spacesApi.feed(spaceId, { sourceIds, limit: SPACE_PAGE, ...(direct ? { direct } : {}), ...(offset ? { offset } : {}) });
    items.push(...res.items);
    if (onPage && !onPage(items)) break;
    if (res.nextOffset === null || res.nextOffset === undefined || res.nextOffset <= offset) break;
    offset = res.nextOffset;
  }
  return items.slice(0, max);
}

export function useFeedTree() {
  const { t } = useI18n();
  const details = new Map<string, Promise<SpaceDetails>>();
  /** `<spaceId> <sourceId>` -> every item of that Yandex source. */
  const yandexItems = new Map<string, Promise<SpaceFeedItem[]>>();

  /** Keep a request for reuse, but let a failed one be asked again. */
  function remember<T>(map: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
    let pending = map.get(key);
    if (!pending) {
      pending = make();
      map.set(key, pending);
      pending.catch(() => { if (map.get(key) === pending) map.delete(key); });
    }
    return pending;
  }

  const spaceDetails = (spaceId: string) => remember(details, spaceId, () => spacesApi.get(spaceId));

  function itemNode(parent: string, item: SpaceFeedItem, spaceId?: string): Node {
    const over = Boolean(item.mountId && !item.openUrl);
    // A folder shared with the account reads as any other; one open by link has its own page.
    const folderId = !over && item.kind === 'folder' && item.via === 'grant' ? item.id : null;
    return {
      key: `${parent}/${item.key}`,
      selectKey: item.key,
      kind: item.kind,
      name: item.name,
      mime: item.mime,
      isBranch: Boolean(folderId),
      ...(folderId ? { loadChildren: () => folderNodes(folderId, null) } : {}),
      ...(over ? { disabled: true } : {}),
      updatedAt: item.updatedAt,
      sizeBytes: item.size,
      previewUrl: item.previewUrl ? resolveDownloadUrl(item.previewUrl) : null,
      raw: { item, spaceId },
    };
  }

  async function folderNodes(folderId: string, sourceId: string | null, spaceId?: string): Promise<Node[]> {
    const parent = `folder:${folderId}`;
    const found = await allFolderItems(folderId);
    return sortNodes(found.filter((it) => !it.deletedAt).map((it): Node => {
      if (it.kind !== 'folder') {
        return itemNode(parent, mapDriveItemToSpaceFeedItem(it, sourceId), spaceId);
      }
      return {
        key: `${parent}/folder:${it.id}`,
        selectKey: `folder:${it.id}`,
        kind: 'folder',
        name: it.name,
        isBranch: true,
        updatedAt: it.updatedAt ?? it.sortDate ?? null,
        loadChildren: () => folderNodes(it.id, sourceId, spaceId),
        raw: { folderId: it.id, spaceId, sourceId: sourceId ?? undefined },
      };
    }));
  }

  async function yandexSourceChildren(spaceId: string, sourceId: string, subpath = ''): Promise<Node[]> {
    const space = await spaceDetails(spaceId);
    const source = space.sources.find((s) => s.id === sourceId);
    const items = await remember(yandexItems, `${spaceId} ${sourceId}`, () => allSpaceItems(spaceId, [sourceId], Infinity));

    const base = stripDisk(source?.yandexPath || '/').replace(/\/+$/, '');
    const sub = subpath.replace(/^\/+|\/+$/g, '');
    const prefix = sub ? `${base}/${sub}/` : `${base}/`;
    const parent = `y:${sourceId}:${sub}`;

    const dirs = new Map<string, number>();
    const direct: Node[] = [];
    /** Pictures of the loaded items under each folder: its cover, with no extra request. */
    const covers = new Map<string, string[]>();
    for (const item of items) {
      const path = stripDisk(item.path || '');
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (!rest) continue;
      const slash = rest.indexOf('/');
      if (slash < 0) direct.push(itemNode(parent, item, spaceId));
      else {
        const dir = rest.slice(0, slash);
        dirs.set(dir, (dirs.get(dir) ?? 0) + 1);
        const found = covers.get(dir) ?? [];
        if (item.previewUrl && item.mime?.startsWith('image/') && found.length < 4) covers.set(dir, [...found, resolveDownloadUrl(item.previewUrl)]);
      }
    }

    const folders = [...dirs].map(([name, count]): Node => {
      const next = sub ? `${sub}/${name}` : name;
      return {
        key: `${parent}/y-dir:${sourceId}:${next}`,
        selectKey: `y-dir:${sourceId}:${next}`,
        kind: 'folder',
        name,
        isBranch: true,
        count,
        updatedAt: source?.syncedAt ?? null,
        loadChildren: () => yandexSourceChildren(spaceId, sourceId, next),
        raw: { yandexSourceId: sourceId, yandexSubpath: next, spaceId, coverUrls: covers.get(name) },
      };
    });
    return sortNodes([...folders, ...direct]);
  }

  function sourceNode(spaceId: string, source: SpaceSource): Node {
    const yandex = source.kind === 'yandex';
    const folderId = source.folderId;
    return {
      key: `space:${spaceId}/source:${source.id}`,
      selectKey: `source:${source.id}`,
      kind: 'folder',
      name: source.title,
      isBranch: true,
      count: source.itemCount,
      updatedAt: source.syncedAt,
      meta: yandex ? t('yandexDisk') : t('qSpace'),
      loadChildren: yandex
        ? () => yandexSourceChildren(spaceId, source.id)
        : async () => (folderId ? folderNodes(folderId, source.id, spaceId) : []),
      raw: yandex ? { yandexSourceId: source.id, yandexSubpath: '', spaceId } : { folderId: folderId ?? undefined, spaceId, sourceId: source.id },
    };
  }

  /** The top level of one Space: its attached folders, then the objects added one by one. */
  async function spaceChildren(spaceId: string): Promise<Node[]> {
    // Asking for the top again means the Space is being reloaded.
    details.delete(spaceId);
    for (const key of [...yandexItems.keys()]) if (key.startsWith(`${spaceId} `)) yandexItems.delete(key);

    const [space, items] = await Promise.all([spaceDetails(spaceId), allSpaceItems(spaceId, undefined, Infinity, undefined, true)]);
    const attached = new Set(space.sources.map((s) => s.id));
    return [
      ...sortNodes(space.sources.map((s) => sourceNode(spaceId, s))),
      ...sortNodes(items
        .filter((item) => !item.sourceId || !attached.has(item.sourceId))
        .map((item) => itemNode(`space:${spaceId}`, item, spaceId))),
    ];
  }

  return {
    spaceChildren,
    qspaceFolderChildren: (folderId: string) => folderNodes(folderId, null),
    yandexSourceChildren,
  };
}
