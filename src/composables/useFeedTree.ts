import type { SpaceFeedItem } from '../api/spaces';
import type { FeedTreeNode } from '../dashboard/feed-tree';

export interface FeedTreeRaw { item?: SpaceFeedItem; folderId?: string; yandexSourceId?: string; yandexSubpath?: string; spaceId?: string }

export function useFeedTree() {
  const none = async (): Promise<FeedTreeNode<FeedTreeRaw>[]> => [];
  return {
    spaceChildren: (_spaceId: string) => none(),
    qspaceFolderChildren: (_folderId: string) => none(),
    yandexSourceChildren: (_spaceId: string, _sourceId: string, _subpath = '') => none(),
  };
}
