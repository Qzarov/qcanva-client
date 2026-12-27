/** The hub gives a Space up to this many items at once; an older hub gives 200 and the pages go on. */
export const SPACE_PAGE = 1000;

/**
 * One row of the expandable folder tree (`FeedTreeView`) shown in «Spaces», one Space and
 * «Доступные мне». A branch either carries its `children` or loads them the first time it opens.
 */
export interface FeedTreeNode<T = unknown> {
  /** Unique within the whole tree (the same object may sit under several branches). */
  key: string;
  /** Selection identity; equal for every occurrence of one object. Omit = not selectable. */
  selectKey?: string;
  /** `space`, `folder`, `file` or a resource kind (`canvas`, `text-document`, ...). */
  kind: string;
  name: string;
  templateType?: string | null;
  mime?: string | null;
  isBranch: boolean;
  /** A group in itself (a Space, an owner, «Вне Space»): a level of these needs no headings. */
  heap?: boolean;
  count?: number | null;
  updatedAt?: string | null;
  sizeBytes?: number | null;
  /** Quiet secondary text after the name: access, owner, role. */
  meta?: string;
  previewUrl?: string | null;
  /** Cannot be opened (a closed share). */
  disabled?: boolean;
  children?: FeedTreeNode<T>[];
  loadChildren?: () => Promise<FeedTreeNode<T>[]>;
  raw: T;
}

/** Where one object of a folder level belongs. */
export interface NodeBucket { key: string; title: string; pinLast?: boolean }
/** One group of a folder level; an empty title means "no heading". */
export interface NodeGroup { key: string; title: string; nodes: FeedTreeNode[] }
/** Groups the folders and objects of one level as the section's feed would; `null` = nothing to group by. */
export type NodeGrouper = (nodes: readonly FeedTreeNode[]) => NodeGroup[] | null;
/** What a folder view tells its section about the groups on screen, for the curtain and the scrubber. */
export interface NodeGroupSummary { key: string; title: string; count: number }

/**
 * One level with its headings: folders and objects alike go into the groups of the sort key.
 * A level whose entries are groups themselves (the Spaces, the owners) gets no headings.
 */
export function groupLevel(nodes: readonly FeedTreeNode[], grouper: NodeGrouper | undefined): NodeGroup[] {
  const groups = nodes.some((node) => !node.heap) ? grouper?.(nodes) : null;
  return groups?.some((group) => group.title) ? groups : [{ key: '', title: '', nodes: [...nodes] }];
}

/** Buckets in the order the nodes come in: the list is already sorted by the same thing. */
export function bucketNodes(nodes: readonly FeedTreeNode[], bucketOf: (node: FeedTreeNode) => NodeBucket): NodeGroup[] {
  const map = new Map<string, NodeGroup & { pinLast: boolean }>();
  for (const node of nodes) {
    const bucket = bucketOf(node);
    let group = map.get(bucket.key);
    if (!group) map.set(bucket.key, (group = { key: bucket.key, title: bucket.title, pinLast: Boolean(bucket.pinLast), nodes: [] }));
    group.nodes.push(node);
  }
  return [...map.values()].sort((a, b) => Number(a.pinLast) - Number(b.pinLast));
}

/** The grouping of a feed applied to a level: `items` stand for the nodes, matched back by `key`. */
export function groupNodesAs<T extends { key: string }>(
  nodes: readonly FeedTreeNode[],
  items: readonly T[],
  group: (items: readonly T[]) => ReadonlyArray<{ key: string; title: string; items: readonly T[] }>,
): NodeGroup[] {
  const byKey = new Map(items.map((item, index) => [item.key, nodes[index]!]));
  return group(items).map((entry) => ({ key: entry.key, title: entry.title, nodes: entry.items.map((item) => byKey.get(item.key)!) }));
}
