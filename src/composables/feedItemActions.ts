import { addInSteps, type SpaceAddResult, type SpaceAddStep } from './spaceAdd';
import type { AuthorContactPerson } from '../components/sharing/AuthorContactPopover.vue';
import { downloadDriveFile } from '../api/drive';
import { spacesApi, type SpaceFeedItem, type SpaceResourceRef } from '../api/spaces';
import type { FeedTreeNode } from '../dashboard/feed-tree';
import { buildResourcePath } from '../navigation/resourceUrls';
import { sanitizeInternalRoute } from '../notifications/handleDisplay';
import { promptDialog } from './appDialog';
import { formatFileDateTime } from '../dashboard/file-info';
import { shortDate } from '../dashboard/tile-meta';
import type { FeedTreeRaw } from './useFeedTree';
import type { MessageKey } from './useI18n';

/** How one object goes into a Space. */
export interface FeedAddable {
  fileId?: string;
  resource?: SpaceResourceRef;
  yandexPath?: string;
  folderId?: string;
}

const isMarkdownName = (name: string) => /\.(md|markdown)$/i.test(name);

const withQuery = (query: Record<string, string>) => `/dashboard?${new URLSearchParams(query).toString()}`;

/**
 * An object saved from somebody else's share opens where the hub says: with access by link only,
 * its own page or folder answers «not found». `null` = the access is over; `undefined` = the usual way.
 */
export function savedItemPath(item: Pick<SpaceFeedItem, 'mountId' | 'via' | 'kind' | 'origin' | 'openUrl'>): string | null | undefined {
  if (!item.mountId) return undefined;
  if (item.via !== 'link' && item.origin === 'qspace' && item.kind === 'file' && item.openUrl) return undefined;
  return sanitizeInternalRoute(item.openUrl);
}

/** Where a node loaded inside a tree branch opens. `null` = nowhere to go. */
export function treeNodePath(node: FeedTreeNode<FeedTreeRaw>): string | null {
  const { item, folderId } = node.raw ?? {};
  if (!item) return folderId ? withQuery({ folder: folderId }) : null;
  const saved = savedItemPath(item);
  if (saved !== undefined) return saved;
  const media = /^(image|video)\//.test(item.mime ?? '');
  if (item.origin === 'yandex') {
    if (!item.path) return null;
    const parent = item.path.slice(0, item.path.lastIndexOf('/')) || '/';
    return withQuery(media ? { yandexPhoto: item.path, yandexPath: parent } : { space: 'yandex', path: parent, yandexFile: item.path });
  }
  if (!item.id) return null;
  if (item.kind !== 'file') return sanitizeInternalRoute(buildResourcePath(item.kind, item.id));
  if (isMarkdownName(item.name)) return buildResourcePath('markdown-file', item.id);
  return withQuery(media ? { photo: item.id } : { folder: item.folderId || 'root', file: item.id });
}

export function treeNodeAddable(node: FeedTreeNode<FeedTreeRaw>): FeedAddable | null {
  const { item, folderId } = node.raw ?? {};
  if (!item) return folderId ? { folderId } : null;
  // What is only open by link cannot be put anywhere else as one's own.
  if (item.via === 'link') return null;
  if (item.origin === 'yandex') return item.path ? { yandexPath: item.path } : null;
  if (!item.id) return null;
  return item.kind === 'file' ? { fileId: item.id } : { resource: { kind: item.kind, id: item.id } };
}

export function openInNewTab(path: string | null): void {
  if (path) window.open(path, '_blank', 'noopener');
}

/** The chosen Space, or a new one the user names; `null` = cancelled. */
export async function resolveTargetSpace(spaceId: string | undefined, t: (key: MessageKey) => string): Promise<string | null> {
  if (spaceId) return spaceId;
  const name = (await promptDialog({
    title: t('spaceNew'),
    placeholder: t('spaceNamePlaceholder'),
    confirmLabel: t('create'),
    cancelLabel: t('cancel'),
  }))?.trim();
  return name ? (await spacesApi.create(name)).id : null;
}

/** Adds what can be added; `before` are the caller's own steps (mounting a shared object). */
export async function addToSpace(spaceId: string, parts: readonly FeedAddable[], before: readonly SpaceAddStep[] = []): Promise<SpaceAddResult> {
  const fileIds = parts.flatMap((part) => (part.fileId ? [part.fileId] : []));
  const yandexPaths = parts.flatMap((part) => (part.yandexPath ? [part.yandexPath] : []));
  const resources = parts.flatMap((part) => (part.resource ? [part.resource] : []));
  const steps: SpaceAddStep[] = [...before];
  const items = fileIds.length + yandexPaths.length + resources.length;
  if (items) {
    steps.push({ count: items, run: () => spacesApi.addItems(spaceId, {
      ...(fileIds.length ? { fileIds } : {}),
      ...(yandexPaths.length ? { yandexPaths } : {}),
      ...(resources.length ? { resources } : {}),
    }) });
  }
  for (const { folderId } of parts) if (folderId) steps.push({ count: 1, run: () => spacesApi.addQspaceFolder(spaceId, folderId) });
  return addInSteps(steps);
}

export async function downloadFiles(files: ReadonlyArray<{ fileId: string; name: string }>): Promise<void> {
  for (const file of files) await downloadDriveFile(file.fileId, file.name);
}

/** One piece of a tile's quiet line (`FeedCard`); plain text unless a field says otherwise. */
export interface TileMetaPart {
  key: string;
  text?: string;
  title?: string;
  /** A person to press: opens their contact card. */
  person?: AuthorContactPerson;
  /** Before the person's name. */
  prefix?: string;
  /** Makes the part a button (a Space). */
  press?: () => void;
  /** Shown as the link mark; `text` is its name for screen readers. */
  link?: boolean;
  /** Added by «Отображать»: gives way first when the line is short. */
  extra?: boolean;
  tone?: 'danger';
  attrs?: Record<string, string>;
}

/** The tile's date, with the exact time in the tooltip. */
export function datePart(value: string | null | undefined, locale: string, key = 'date'): TileMetaPart[] {
  const text = shortDate(value, locale);
  return text ? [{ key, text, title: formatFileDateTime(value, locale), attrs: { 'data-feed-date': '' } }] : [];
}

export type NodeCompare = (a: FeedTreeNode, b: FeedTreeNode) => number;

/** One level of a folder view: folders and Spaces first, the objects after them in the chosen order. */
export function arrangeNodes<N extends FeedTreeNode>(nodes: readonly N[], compare?: NodeCompare): N[] {
  const branches = nodes.filter((node) => node.isBranch);
  const leaves = nodes.filter((node) => !node.isBranch);
  if (compare) leaves.sort(compare);
  return [...branches, ...leaves];
}
