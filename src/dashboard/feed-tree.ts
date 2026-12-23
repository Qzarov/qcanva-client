/**
 * One row of the expandable folder tree (`FeedTreeView`) shown in «Опубликованные», one Space and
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
