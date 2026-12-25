import { request } from './client';
import type { HubResponse, HubSchema } from './hub-types';

/**
 * Shared spaces (`/api/spaces`): a user makes one, invites people as editors
 * (add their own folders, see everything) or viewers, and the space shows
 * what is in every added folder - QCanva or Yandex Disk - as one feed.
 */

export type SpaceRole = 'owner' | 'editor' | 'viewer';
export type SpaceKind = 'album' | 'share_bundle';

export type SpaceSummary = {
  id: string;
  name: string;
  kind?: SpaceKind;
  role: SpaceRole;
  ownerId: string;
  owner?: { id: string; name: string | null } | null;
  memberCount: number;
  sourceCount: number;
  itemCount?: number;
  /** With everything the folders hold; an older hub leaves it out. */
  totalCount?: number;
  mediaCount?: number;
  coverFileIds?: string[];
  unlisted?: boolean;
  updatedAt: string;
};

export type SpaceSource = {
  id: string;
  kind: 'qspace' | 'yandex';
  title: string;
  folderId: string | null;
  yandexPath: string | null;
  addedBy: { id: string; name: string | null };
  syncedAt: string | null;
  syncError: string | null;
  itemCount: number | null;
};

export type SpaceMember = { id: string; name: string | null; email: string; role: 'editor' | 'viewer' };

export type SpaceDetails = {
  /** Whose things are in the space (QCanva resources' owners, whose Yandex Disks); an older hub leaves it out. */
  owners?: Array<{ id: string; name: string | null }>;
  id: string;
  name: string;
  kind?: SpaceKind;
  role: SpaceRole;
  owner: { id: string; name: string | null; email: string };
  members: SpaceMember[];
  sources: SpaceSource[];
  itemFolderIds?: string[];
  itemCount?: number;
  /** With everything the folders hold; an older hub leaves it out. */
  totalCount?: number;
  mediaCount?: number;
  coverFileIds?: string[];
  unlisted?: boolean;
  createdAt: string;
  updatedAt: string;
};

/** The kinds of file a space's feed is narrowed by (the hub's FEED_TYPES). */
export type SpaceFeedType = 'canva' | 'document' | 'book' | 'image' | 'video' | 'audio' | 'other';

export type SpaceFeedItem = {
  /** Whose it is; an older hub leaves it out. */
  owner?: { id: string; name: string | null };
  key: string;
  sourceId: string | null;
  origin: 'qspace' | 'yandex';
  /** canvas, text-document, html-document, board, sheet, file. */
  kind: string;
  id: string | null;
  path: string | null;
  name: string;
  mime: string | null;
  mediaType: string | null;
  size: number | null;
  takenAt?: string | null;
  updatedAt: string | null;
  addedBy: { id: string; name: string | null };
  previewUrl: string | null;
  hash?: string | null;
  mediaProcessed?: boolean;
  videoRendition?: boolean;
  folderId?: string | null;
  /** Somebody else's object saved here («Добавить к себе»): how it was shared and where it opens. */
  mountId?: string | null;
  via?: 'link' | 'grant' | null;
  status?: 'active' | 'revoked' | 'expired' | 'locked' | 'deleted' | null;
  openUrl?: string | null;
};

export type SpaceFeed = {
  items: SpaceFeedItem[];
  offset: number;
  limit: number;
  nextOffset: number | null;
  /** The first page: how many of each kind the other filters leave (the kind tiles). */
  typeCounts?: Partial<Record<SpaceFeedType, number>>;
};

export type SpaceResourceRef = {
  kind: string;
  id: string;
};

export type SpaceMembershipEntry = {
  id: string;
  name: string;
  sourceFolderIds: string[];
  coveredFolderIds: string[];
  itemFileIds: string[];
  itemResourceKeys: string[];
  yandexSourcePaths: string[];
  yandexItemPaths: string[];
};

export type SpaceMembershipsResponse = {
  albums: SpaceMembershipEntry[];
};

export type SpaceItemsInput =
  | readonly string[]
  | {
      fileIds?: readonly string[];
      yandexPaths?: readonly string[];
      resources?: readonly SpaceResourceRef[];
    };

function normalizeSpaceItemsBody(input: SpaceItemsInput): {
  fileIds?: string[];
  yandexPaths?: string[];
  resources?: SpaceResourceRef[];
} {
  if (Array.isArray(input)) {
    return { fileIds: [...input] };
  }
  const obj = input as Exclude<SpaceItemsInput, readonly string[]>;
  const body: {
    fileIds?: string[];
    yandexPaths?: string[];
    resources?: SpaceResourceRef[];
  } = {};
  if (obj.fileIds !== undefined) body.fileIds = [...obj.fileIds];
  if (obj.yandexPaths !== undefined) body.yandexPaths = [...obj.yandexPaths];
  if (obj.resources !== undefined) body.resources = [...obj.resources];
  return body;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

/** 204 has no JSON body: request() fails to parse it, which is success here. */
const noContent = (call: Promise<unknown>) => call.then(() => undefined).catch((error) => {
  if (error instanceof SyntaxError) return;
  throw error;
});

/** `GET /api/spaces/overview`: the user's own Spaces plus every item they share outward («Вне Space» = outside any Space). */
export type SpacesOverview = HubResponse<'/api/spaces/overview', 'get'>;
export type SpaceOverviewSpace = HubSchema<'SpaceOverviewSpaceDto'>;
export type SpaceOverviewItem = HubSchema<'SpaceOverviewItemDto'>;
export type SpaceOverviewRecipient = HubSchema<'SpaceOverviewRecipientDto'>;

export const spacesApi = {
  overview: () => request<SpacesOverview>('/spaces/overview'),
  list: () => request<{ spaces: SpaceSummary[] }>('/spaces').then((res) => ({
    ...res,
    spaces: (res?.spaces ?? []).filter((s) => !s.unlisted && s.kind !== 'share_bundle'),
  })),
  memberships: () => request<SpaceMembershipsResponse>('/spaces/memberships'),
  create: (name: string, options?: { unlisted?: boolean; kind?: SpaceKind }) => {
    const isBundle = options?.kind === 'share_bundle' || options?.unlisted === true;
    const payload: Record<string, unknown> = { name };
    if (options?.kind) payload.kind = options.kind;
    if (isBundle) payload.unlisted = true;
    return request<SpaceDetails>('/spaces', json('POST', payload));
  },
  get: (id: string) => request<SpaceDetails>(`/spaces/${encodeURIComponent(id)}`),
  update: (id: string, patch: { name?: string; kind?: SpaceKind }) =>
    request<SpaceDetails>(`/spaces/${encodeURIComponent(id)}`, json('PATCH', patch)),
  rename: (id: string, name: string) => request<SpaceDetails>(`/spaces/${encodeURIComponent(id)}`, json('PATCH', { name })),
  remove: (id: string) => noContent(request(`/spaces/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  addMember: (id: string, email: string, role: 'editor' | 'viewer') =>
    request<SpaceDetails>(`/spaces/${encodeURIComponent(id)}/members`, json('POST', { email, role })),
  setRole: (id: string, userId: string, role: 'editor' | 'viewer') =>
    request<SpaceDetails>(`/spaces/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, json('PATCH', { role })),
  removeMember: (id: string, userId: string) =>
    noContent(request(`/spaces/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' })),
  addQspaceFolder: (id: string, folderId: string) =>
    request<SpaceDetails>(`/spaces/${encodeURIComponent(id)}/sources`, json('POST', { kind: 'qspace', folderId })),
  addYandexFolder: (id: string, path: string) =>
    request<SpaceDetails>(`/spaces/${encodeURIComponent(id)}/sources`, json('POST', { kind: 'yandex', path })),
  removeSource: (id: string, sourceId: string) =>
    noContent(request(`/spaces/${encodeURIComponent(id)}/sources/${encodeURIComponent(sourceId)}`, { method: 'DELETE' })),
  addItems: (id: string, input: SpaceItemsInput) =>
    request<{ added: number }>(`/spaces/${encodeURIComponent(id)}/items`, json('PUT', normalizeSpaceItemsBody(input))),
  removeItems: (id: string, input: SpaceItemsInput) =>
    request<{ removed: number }>(`/spaces/${encodeURIComponent(id)}/items`, json('DELETE', normalizeSpaceItemsBody(input))),
  /** Each kind of file the feed's filters offer, with the extensions it takes. */
  feedTypes: () => request<{ types: Array<{ type: SpaceFeedType; extensions: string[] }> }>('/spaces/feed-types'),
  /**
   * Any of these narrows the feed, several of each at once; kinds and
   * extensions widen each other (photos or PDFs).
   */
  feed: (id: string, opts: { offset?: number; limit?: number; sourceIds?: readonly string[]; types?: readonly SpaceFeedType[]; exts?: readonly string[]; owners?: readonly string[]; addedBy?: readonly string[]; direct?: boolean } = {}) => {
    const params = new URLSearchParams();
    // Only what was added one by one, not what a source folder brought in.
    if (opts.direct) params.set('direct', '1');
    if (opts.offset) params.set('offset', String(opts.offset));
    if (opts.limit) params.set('limit', String(opts.limit));
    if (opts.sourceIds?.length) params.set('sourceIds', opts.sourceIds.join(','));
    if (opts.types?.length) params.set('types', opts.types.join(','));
    if (opts.addedBy?.length) params.set('addedBy', opts.addedBy.join(','));
    if (opts.exts?.length) params.set('exts', opts.exts.join(','));
    if (opts.owners?.length) params.set('owners', opts.owners.join(','));
    const query = params.toString();
    return request<SpaceFeed>(`/spaces/${encodeURIComponent(id)}/feed${query ? `?${query}` : ''}`);
  },
  yandexDownload: (id: string, sourceId: string, path: string) =>
    request<{ href: string }>(`/spaces/${encodeURIComponent(id)}/sources/${encodeURIComponent(sourceId)}/download?path=${encodeURIComponent(path)}`),
  yandexStreamLink: (id: string, sourceId: string, path: string) =>
    request<{ url: string }>(`/spaces/${encodeURIComponent(id)}/yandex-stream-link?sourceId=${encodeURIComponent(sourceId)}&path=${encodeURIComponent(path)}`),
};
