import { request } from '../api/client';
import type { PublicShareItemDto, ShareTargetType } from '../api/shares';

type ResourceKind = 'canvas' | 'text-document' | 'html-document' | 'interactive-template';
type Selector = { fileId: string } | { resourceType: ResourceKind; resourceId: string }
  | { sourceId: string; itemId: string } | { subPath: string };
export type SharedCopy = { name: string; select?: Selector };
export type CopyResult = { items: { id: string; kind: 'file' | 'folder' | ResourceKind; name: string }[]; truncated: boolean };

/** Select one item through the same public link, without passing a provider URL or an owner path. */
export function copySelection(type: ShareTargetType, item: PublicShareItemDto): SharedCopy | undefined {
  // A mounted share is governed by its own link, outside this collection's token.
  if (item.mountId) return;
  const { id, name } = item;
  if (type === 'yandex_ref') {
    const subPath = item.subPath || item.path;
    return subPath ? { name, select: { subPath } } : undefined;
  }
  if (!id || item.kind === 'folder' || item.kind === 'yandex-folder') return;
  if (item.origin === 'yandex') {
    const [sourceId, itemId] = id.split(':');
    if (type === 'space' && sourceId && itemId) return { name, select: { sourceId, itemId } };
    return;
  }
  const kind = item.resourceType ?? item.kind;
  switch (kind) {
    case 'canvas': case 'text-document': case 'html-document': case 'interactive-template':
      return { name, select: { resourceType: kind, resourceId: id } };
    case 'board': case 'sheet': case 'wishlist':
      return { name, select: { resourceType: 'interactive-template', resourceId: id } };
    case 'file': case 'photo': case 'video':
      return { name, select: { fileId: id } };
    default: return undefined;
  }
}

export function copyShared(token: string, selected: SharedCopy, targetFolderId: string | null) {
  return request<CopyResult>('/s/' + encodeURIComponent(token) + '/copy', {
    method: 'POST',
    credentials: 'include',
    skipAuthRedirect: true,
    body: JSON.stringify({ ...selected.select, targetFolderId }),
  });
}
