import { API_BASE, ApiError, onAuthCleared, request } from './client';
import { resolveDownloadUrl } from './drive';
import type { operations } from './hub-schema';
import type { HubSchema, Override } from './hub-types';
import { createPhotosMock, renditionUrlMock, type PhotosMockApi, type PhotosMockDrive } from './photos.mock';
import {
  uploadClientMediaMeta as uploadClientMediaMetaImpl,
  uploadClientPreviewForFile as uploadClientPreviewForFileImpl,
  uploadClientPreviewForItems as uploadClientPreviewForItemsImpl,
  uploadClientThumbnail,
} from './clientMediaUpload';

export type SortKey = 'date' | 'folder' | 'album' | 'size' | 'owner';
export type FolderAlbumSubKey = 'name' | 'size' | 'created' | 'added';
export type DateSubKey = 'taken' | 'uploaded' | 'modified';
export type SubKey = FolderAlbumSubKey | DateSubKey;
export type SortSpec = { key: SortKey; desc: boolean; sub?: SubKey };

export type FeedPeriod = 'day' | 'month' | 'year';
type HubFeedItemDto = HubSchema<'YandexFeedItemDto'>;
export type FeedSource = NonNullable<HubFeedItemDto['source']>;
export type FeedParams = {
  sort: SortSpec[];
  levels: SortKey[];
  period: FeedPeriod;
  filter: 'all' | 'photo' | 'video' | 'fav';
  shared: boolean;
  albumId?: string;
  sources?: FeedSource[];
  personIds?: string[];
};

export type FeedGroupFolder = {
  name: string;
  path: string[];
};

export type FeedGroupAlbum = {
  name: string;
};

export type FeedGroupSegment = {
  key: string;
  count: number;
  share?: FeedItemShare;
};

export type FeedGroup = {
  key: string;
  count: number;
  folder?: FeedGroupFolder;
  album?: FeedGroupAlbum;
  /** At the `owner` level; the group key is the owner's id. */
  owner?: { id: string; name: string; me: boolean };
  subs?: FeedGroup[];
  segments?: FeedGroupSegment[];
};

// FeedController_summary in hub-schema.d.ts currently types 200 JSON as Record<string, never>;
// keep the summary/yandex status shape explicit until OpenAPI declares a response DTO.
export type FeedYandexState = 'disconnected' | 'idle' | 'indexing' | 'ready' | 'error';

export type FeedYandexStatus = {
  state: FeedYandexState;
  indexed: number;
  lastFullAt: string | null;
};

export type FeedSummaryResponse = {
  groups: FeedGroup[];
  yandex?: FeedYandexStatus;
};

export type FeedItemShare = HubSchema<'YandexFeedItemShareDto'>;

export type FeedItem = Override<
  HubFeedItemDto,
  {
    // расходится со схемой хаба: поля необязательны/nullable для локальных/legacy объектов и моков
    videoRendition?: boolean;
    uploadedAt?: string | null;
    modifiedAt?: string | null;
    dateSource?: HubFeedItemDto['dateSource'];
    previewSrc?: string | null;
    thumbUrl?: string | null;
    /** Whose file it is (the `owner` key groups by it). */
    ownerId?: string;
    ownerName?: string | null;
  }
>;

export interface PhotoMeta {
  cameraMake: string | null;
  cameraModel: string | null;
  lens: string | null;
  gpsLat: number | null;
  gpsLon: number | null;
  gpsAltitude?: number | null;
  timeZone: string | null;
  orientation: number | null;
  livePhotoCid: string | null;
  motionPhoto: boolean;
  dateSource?: 'exif' | 'file' | null;
  exifModifiedAt?: string | null;
  processedAt?: string | null;
  fNumber?: number | null;
  exposureTime?: string | number | null;
  iso?: number | null;
  focalLength?: number | null;
  focalLength35mm?: number | null;
  exposureBias?: number | null;
  flash?: string | boolean | null;
  whiteBalance?: string | null;
  colorSpace?: string | null;
  bitDepth?: number | null;
  software?: string | null;
  artist?: string | null;
  videoCodec?: string | null;
  videoProfile?: string | null;
  pixelFormat?: string | null;
  fps?: number | null;
  bitrate?: number | null;
  audioCodec?: string | null;
  audioChannels?: number | null;
  audioSampleRate?: number | null;
  containerFormat?: string | null;
}

export interface PhotoEdit {
  description: string | null;
  rating: number | null;
  favorite: boolean;
}

export interface PhotoReplica {
  nodeId: string;
  name: string;
  kind: string;
  state: string;
  lastSeenAt: string | null;
}

export interface PhotoAiDetails {
  status: 'ready' | 'clip_only' | 'pending';
  caption: string | null;
  tags: string[];
  peopleTags?: string[];
  attributeTags?: string[];
  ocrText: string | null;
  model: string | null;
  source: 'provider' | 'mcp' | 'clip' | null;
}

export type PhotoFaceBox = HubSchema<'FaceBoxDto'>;
export type PhotoFaceDto = HubSchema<'PhotoFaceDto'>;
export type PersonSummary = HubSchema<'PersonSummaryDto'>;
export type PersonMergeSuggestion = HubSchema<'PersonMergeSuggestionDto'>;
export type PersonDetails = HubSchema<'PersonDetailsDto'>;
export type PeopleIndexingStatus = HubSchema<'PeopleIndexingStatusDto'>;
export type PeopleListResponse = Omit<HubSchema<'PeopleListResponseDto'>, 'hiddenCount' | 'unnamedCount'> & {
  hiddenCount?: number;
  unnamedCount?: number;
};
export type PersonFaceItem = HubSchema<'PersonFaceItemDto'>;
export type PersonFacesResponse = HubSchema<'PersonFacesResponseDto'>;
export type MergePeopleResponse = HubSchema<'MergePeopleResponseDto'>;
export type SplitPersonBody = HubSchema<'SplitPersonBodyDto'>;
export type SplitPersonResponse = HubSchema<'SplitPersonResponseDto'>;
export type UpdatePersonPatch = Partial<HubSchema<'UpdatePersonBodyDto'>>;
export type UpdateFacePatch = Partial<HubSchema<'UpdateFaceBodyDto'>>;
export type PeopleListSection = NonNullable<
  NonNullable<operations['PeopleController_list']['parameters']['query']>['section']
>;

export interface PeopleListQuery {
  scope?: 'all' | 'mine';
  includeHidden?: boolean;
  includeUnnamed?: boolean;
  search?: string;
  spaceId?: string | null;
  folderId?: string | null;
  section?: PeopleListSection | null;
  includeFileIds?: boolean;
  limit?: number;
}

export interface PhotoDetails {
  item: FeedItem;
  meta: PhotoMeta | null;
  folderPath: { id: string; name: string }[];
  albums: { id: string; name: string }[];
  edit: PhotoEdit;
  storage: {
    hubCopy: 'present' | 'evicting' | 'absent';
    replicas: PhotoReplica[];
  };
  ai?: PhotoAiDetails | null;
  faces?: PhotoFaceDto[];
  uploadedAt?: string | null;
  modifiedAt?: string | null;
  hasThumbnail?: boolean;
  hasPreview?: boolean;
  hasVideoRendition?: boolean;
}

export interface Album {
  id: string;
  name: string;
  count: number;
  bytes: number;
  createdAt: string;
  addedAt: string;
  coverFileIds: string[];
}

export interface PhotosSummaryOptions {
  retryYandex?: boolean;
}

export interface PhotosApi {
  summary(p: FeedParams, opts?: PhotosSummaryOptions): Promise<FeedSummaryResponse>;
  items(
    p: FeedParams,
    group: string,
    sub: string | null,
    cursor?: string | null,
    limit?: number,
  ): Promise<{ items: FeedItem[]; nextCursor: string | null }>;
  itemsAt(
    p: FeedParams,
    group: string,
    sub: string | null,
    offset: number,
    limit: number,
  ): Promise<{ items: FeedItem[] }>;
  details(fileId: string): Promise<PhotoDetails>;
  edit(
    fileId: string,
    patch: { description?: string | null; rating?: number | null; favorite?: boolean },
  ): Promise<void>;
  search(
    query: string,
    opts: { shared: boolean; cursor?: string | null; limit?: number; personIds?: string[]; albumId?: string | null },
  ): Promise<{ items: FeedItem[]; nextCursor: string | null }>;
  listPeople(q?: PeopleListQuery): Promise<PeopleListResponse>;
  getPerson(id: string, opts?: { scope?: 'all' | 'mine' }): Promise<PersonDetails>;
  updatePerson(id: string, patch: UpdatePersonPatch): Promise<PersonSummary>;
  mergePeople(targetId: string, sourceIds: string[]): Promise<MergePeopleResponse>;
  splitPerson(id: string, body: SplitPersonBody): Promise<SplitPersonResponse>;
  personFaces(id: string, opts?: { cursor?: string | null; limit?: number }): Promise<PersonFacesResponse>;
  updateFace(faceId: string, patch: UpdateFacePatch): Promise<PhotoFaceDto>;
  albums(): Promise<Album[]>;
  createAlbum(name: string): Promise<{ id: string }>;
  renameAlbum(id: string, name: string): Promise<void>;
  deleteAlbum(id: string): Promise<void>;
  addToAlbum(id: string, fileIds: string[]): Promise<number>;
  removeFromAlbum(id: string, fileIds: string[]): Promise<number>;
  getPreference<T>(key: string): Promise<T | null>;
  putPreference(key: string, value: unknown): Promise<void>;
}

export type FeedQueryParams = Partial<FeedParams> & {
  group?: string;
  sub?: string | null;
  cursor?: string | null;
  limit?: number;
};

/** The hub accepts at most 500 token hashes per batch (MAX_TOKEN_HASHES). */
export const RENDITION_TOKENS_BATCH = 500;
export const TOKEN_MARGIN_MS = 60_000;

/** Semantic search is off on the hub (no ML service): 503 with `code: 'search_unavailable'`. */
export function isSearchUnavailable(err: unknown): boolean {
  return err instanceof ApiError && err.status === 503 && err.body?.code === 'search_unavailable';
}

export function isPhotosEnabled(): boolean {
  return String(import.meta.env.VITE_PHOTOS_ENABLED ?? '') === '1';
}

export { isFacesEnabled } from '../photos/facesFlag';

function photosMockFromEnv(): boolean {
  return String(import.meta.env.VITE_PHOTOS_MOCK ?? '') === '1';
}

let mockMode: boolean = photosMockFromEnv();
let mockApi: PhotosMockApi | null = null;

function mock(): PhotosMockApi {
  if (!mockApi) mockApi = createPhotosMock();
  return mockApi;
}

export function isPhotosMock(): boolean {
  return mockMode;
}

/**
 * In mock mode: the mock's folder tree and file move (the Files tab has no backend then).
 * `null` in real mode, where callers use `driveApi`.
 */
export function photosMockDrive(): PhotosMockDrive | null {
  return mockMode ? mock().drive : null;
}

export function setPhotosMock(value: boolean | null): void {
  mockMode = value === null ? photosMockFromEnv() : value;
  if (value === null) mockApi = null;
}

export function serializeSort(sort: SortSpec[]): string {
  return sort
    .map((s) => {
      const dir = s.desc ? 'desc' : 'asc';
      if ((s.key === 'folder' || s.key === 'album' || s.key === 'date') && s.sub) {
        return `${s.key}:${dir}:${s.sub}`;
      }
      return `${s.key}:${dir}`;
    })
    .join(',');
}

export function serializeFeedParams(params: FeedQueryParams): string {
  const parts: string[] = [];

  if (params.sort && params.sort.length > 0) {
    parts.push(`sort=${serializeSort(params.sort)}`);
  }
  if (params.levels && params.levels.length > 0) {
    parts.push(`levels=${params.levels.join(',')}`);
  }
  if (params.period !== undefined && params.period !== null) {
    parts.push(`period=${encodeURIComponent(params.period)}`);
  }
  if (params.filter !== undefined && params.filter !== null) {
    parts.push(`filter=${encodeURIComponent(params.filter)}`);
  }
  if (params.shared !== undefined && params.shared !== null) {
    parts.push(`shared=${params.shared ? 'true' : 'false'}`);
  }
  if (params.albumId !== undefined && params.albumId !== null && params.albumId !== '') {
    parts.push(`albumId=${encodeURIComponent(params.albumId)}`);
  }
  if (params.sources && params.sources.length > 0) {
    parts.push(`sources=${params.sources.join(',')}`);
  }
  if (params.personIds && params.personIds.length > 0) {
    parts.push(`personIds=${params.personIds.map((id) => encodeURIComponent(id)).join(',')}`);
  }
  if (params.group !== undefined && params.group !== null && params.group !== '') {
    parts.push(`group=${encodeURIComponent(params.group)}`);
  }
  if (params.sub !== undefined && params.sub !== null && params.sub !== '') {
    parts.push(`sub=${encodeURIComponent(params.sub)}`);
  }
  if (params.cursor !== undefined && params.cursor !== null && params.cursor !== '') {
    parts.push(`cursor=${encodeURIComponent(params.cursor)}`);
  }
  if (params.limit !== undefined && params.limit !== null) {
    parts.push(`limit=${params.limit}`);
  }

  return parts.join('&');
}

export function buildFeedQuery(params: FeedQueryParams): string {
  const qs = serializeFeedParams(params);
  return qs ? `?${qs}` : '';
}

/** Encodes a chunk offset in the hub's `base64url(JSON.stringify({ o: offset }))` cursor format. */
export function encodeFeedOffsetCursor(offset: number): string {
  const json = JSON.stringify({ o: Math.max(0, Math.floor(offset)) });
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const hubPhotosApi: PhotosApi = {
  summary(p: FeedParams, opts?: PhotosSummaryOptions): Promise<FeedSummaryResponse> {
    const query = buildFeedQuery(p);
    const suffix = opts?.retryYandex ? (query ? `${query}&retryYandex=1` : '?retryYandex=1') : query;
    return request<FeedSummaryResponse>(`/photos/feed/summary${suffix}`);
  },

  items(
    p: FeedParams,
    group: string,
    sub: string | null,
    cursor?: string | null,
    limit?: number,
  ): Promise<{ items: FeedItem[]; nextCursor: string | null }> {
    return request<{ items: FeedItem[]; nextCursor: string | null }>(
      `/photos/feed/items${buildFeedQuery({ ...p, group, sub, cursor, limit })}`,
    );
  },

  async itemsAt(
    p: FeedParams,
    group: string,
    sub: string | null,
    offset: number,
    limit: number,
  ): Promise<{ items: FeedItem[] }> {
    const cursor = encodeFeedOffsetCursor(offset);
    const res = await hubPhotosApi.items(p, group, sub, cursor, limit);
    return { items: res.items };
  },

  details(fileId: string): Promise<PhotoDetails> {
    return request<PhotoDetails>(`/photos/files/${encodeURIComponent(fileId)}`);
  },

  async edit(
    fileId: string,
    patch: { description?: string | null; rating?: number | null; favorite?: boolean },
  ): Promise<void> {
    await request<PhotoEdit>(`/photos/files/${encodeURIComponent(fileId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  search(
    query: string,
    opts: { shared: boolean; cursor?: string | null; limit?: number; personIds?: string[]; albumId?: string | null },
  ): Promise<{ items: FeedItem[]; nextCursor: string | null }> {
    return request<{ items: FeedItem[]; nextCursor: string | null }>('/photos/search', {
      method: 'POST',
      body: JSON.stringify({
        query,
        shared: opts.shared,
        ...(opts.cursor !== undefined && opts.cursor !== null ? { cursor: opts.cursor } : {}),
        ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
        ...(opts.personIds && opts.personIds.length > 0 ? { personIds: opts.personIds } : {}),
        ...(opts.albumId ? { albumId: opts.albumId } : {}),
      }),
    });
  },

  listPeople(q: PeopleListQuery = {}): Promise<PeopleListResponse> {
    const params = new URLSearchParams();
    if (q.scope) params.set('scope', q.scope);
    if (q.includeHidden) params.set('includeHidden', 'true');
    if (q.includeUnnamed === false) params.set('includeUnnamed', 'false');
    if (q.search) params.set('search', q.search);
    if (q.spaceId) params.set('spaceId', q.spaceId);
    if (q.folderId && q.folderId !== 'root') params.set('folderId', q.folderId);
    if (q.section) params.set('section', q.section);
    if (q.includeFileIds) params.set('includeFileIds', '1');
    if (q.limit !== undefined) params.set('limit', String(q.limit));
    const qs = params.toString();
    return request<PeopleListResponse>(`/photos/people${qs ? `?${qs}` : ''}`);
  },

  getPerson(id: string, opts?: { scope?: 'all' | 'mine' }): Promise<PersonDetails> {
    const qs = opts?.scope ? `?scope=${encodeURIComponent(opts.scope)}` : '';
    return request<PersonDetails>(`/photos/people/${encodeURIComponent(id)}${qs}`);
  },

  updatePerson(id: string, patch: UpdatePersonPatch): Promise<PersonSummary> {
    return request<PersonSummary>(`/photos/people/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  mergePeople(targetId: string, sourceIds: string[]): Promise<MergePeopleResponse> {
    const body: HubSchema<'MergePeopleBodyDto'> = { sourceIds };
    return request<MergePeopleResponse>(
      `/photos/people/${encodeURIComponent(targetId)}/merge`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  },

  splitPerson(id: string, body: SplitPersonBody): Promise<SplitPersonResponse> {
    return request<SplitPersonResponse>(
      `/photos/people/${encodeURIComponent(id)}/split`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  },

  personFaces(id: string, opts?: { cursor?: string | null; limit?: number }): Promise<PersonFacesResponse> {
    const params = new URLSearchParams();
    if (opts?.cursor) params.set('cursor', opts.cursor);
    if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return request<PersonFacesResponse>(
      `/photos/people/${encodeURIComponent(id)}/faces${qs ? `?${qs}` : ''}`,
    );
  },

  updateFace(faceId: string, patch: UpdateFacePatch): Promise<PhotoFaceDto> {
    return request<PhotoFaceDto>(`/photos/faces/${encodeURIComponent(faceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async albums(): Promise<Album[]> {
    const res = await request<{ albums: Album[] }>('/photos/albums');
    return res.albums;
  },

  createAlbum(name: string): Promise<{ id: string }> {
    return request<{ id: string }>('/photos/albums', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },

  async renameAlbum(id: string, name: string): Promise<void> {
    await request<{ id: string; name: string }>(`/photos/albums/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  },

  deleteAlbum(id: string): Promise<void> {
    return request<void>(`/photos/albums/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async addToAlbum(id: string, fileIds: string[]): Promise<number> {
    let added = 0;
    for (let i = 0; i < fileIds.length; i += 1000) {
      const chunk = fileIds.slice(i, i + 1000);
      const res = await request<{ added: number }>(`/photos/albums/${encodeURIComponent(id)}/items`, {
        method: 'PUT',
        body: JSON.stringify({ fileIds: chunk }),
      });
      added += res.added;
    }
    return added;
  },

  async removeFromAlbum(id: string, fileIds: string[]): Promise<number> {
    let removed = 0;
    for (let i = 0; i < fileIds.length; i += 1000) {
      const chunk = fileIds.slice(i, i + 1000);
      const res = await request<{ removed: number }>(`/photos/albums/${encodeURIComponent(id)}/items`, {
        method: 'DELETE',
        body: JSON.stringify({ fileIds: chunk }),
      });
      removed += res.removed;
    }
    return removed;
  },

  async getPreference<T>(key: string): Promise<T | null> {
    const res = await request<{ value: T | null }>(`/me/preferences/${encodeURIComponent(key)}`);
    return res.value ?? null;
  },

  putPreference(key: string, value: unknown): Promise<void> {
    return request<void>(`/me/preferences/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value }),
      keepalive: true,
    });
  },
};

const tokenCache = new Map<string, { token: string; expiresAt: number }>();
const inFlight = new Map<string, Promise<string>>();
let pendingBatch = new Map<
  string,
  {
    promise: Promise<string>;
    resolve: (token: string) => void;
    reject: (err: unknown) => void;
  }
>();
let batchScheduled = false;
let tokenEpoch = 0;

export function clearRenditionTokenCache(): void {
  tokenEpoch += 1;
  tokenCache.clear();
  inFlight.clear();
  for (const entry of pendingBatch.values()) {
    entry.reject(new Error('Rendition token cache cleared'));
  }
  pendingBatch.clear();
  batchScheduled = false;
}

export function invalidateRenditionToken(hash: string): void {
  tokenCache.delete(hash);
  inFlight.delete(hash);
}

onAuthCleared(clearRenditionTokenCache);

function flushBatch(): void {
  const myEpoch = tokenEpoch;
  const currentBatch = new Map(pendingBatch);
  pendingBatch.clear();
  batchScheduled = false;

  const allHashes = Array.from(currentBatch.keys());
  for (let i = 0; i < allHashes.length; i += RENDITION_TOKENS_BATCH) {
    const chunk = allHashes.slice(i, i + RENDITION_TOKENS_BATCH);
    for (const h of chunk) {
      const entry = currentBatch.get(h);
      if (entry) {
        inFlight.set(h, entry.promise);
      }
    }

    void (async () => {
      try {
        const res = await request<{ tokens: Record<string, string>; expiresAt: string }>('/media/tokens', {
          method: 'POST',
          body: JSON.stringify({ hashes: chunk }),
        });
        const expiresAt = Date.parse(res.expiresAt) || Date.now() + 3_600_000;
        if (myEpoch !== tokenEpoch) {
          for (const h of chunk) {
            currentBatch.get(h)?.reject(new Error('Rendition token session reset'));
          }
          return;
        }
        for (const h of chunk) {
          inFlight.delete(h);
          const entry = currentBatch.get(h);
          const token = res.tokens?.[h];
          if (token) {
            tokenCache.set(h, { token, expiresAt });
            entry?.resolve(token);
          } else {
            entry?.reject(new Error(`Token missing for hash: ${h}`));
          }
        }
      } catch (err) {
        for (const h of chunk) {
          if (myEpoch === tokenEpoch) {
            inFlight.delete(h);
          }
          const entry = currentBatch.get(h);
          entry?.reject(err);
        }
      }
    })();
  }
}

function fetchRenditionToken(hash: string): Promise<string> {
  const now = Date.now();
  const cached = tokenCache.get(hash);
  if (cached && cached.expiresAt - TOKEN_MARGIN_MS > now) {
    return Promise.resolve(cached.token);
  }

  const running = inFlight.get(hash);
  if (running) {
    return running;
  }

  const pending = pendingBatch.get(hash);
  if (pending) {
    return pending.promise;
  }

  let resolveFn!: (token: string) => void;
  let rejectFn!: (err: unknown) => void;
  const promise = new Promise<string>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });

  pendingBatch.set(hash, { promise, resolve: resolveFn, reject: rejectFn });

  if (!batchScheduled) {
    batchScheduled = true;
    queueMicrotask(flushBatch);
  }

  return promise;
}

export async function renditionUrl(
  hash: string,
  size: 'thumbnail' | 'preview' | 'video',
): Promise<string> {
  if (isPhotosMock()) {
    return renditionUrlMock(hash, size);
  }
  const token = await fetchRenditionToken(hash);
  const path = `/api/media/${encodeURIComponent(hash)}/rendition?size=${encodeURIComponent(size)}&t=${encodeURIComponent(token)}`;
  return resolveDownloadUrl(path, API_BASE);
}

/**
 * Resolves the direct thumbnail URL carried on a feed item (`previewSrc` for Yandex
 * or `thumbUrl` with a daily token for Q Space) without issuing a `/media/tokens`
 * request. Returns `null` when the item has neither and the caller should fall back
 * to `renditionUrl`.
 */
export function thumbSrcFor(item: Pick<FeedItem, 'previewSrc' | 'thumbUrl'>): string | null {
  const raw = item.previewSrc || item.thumbUrl;
  if (!raw) return null;
  if (raw.startsWith('data:') || raw.startsWith('blob:')) return raw;
  return resolveDownloadUrl(raw, API_BASE);
}

export { uploadClientThumbnail };
export const uploadClientMediaMeta = uploadClientMediaMetaImpl;

export async function uploadClientPreviewForFile(file: File, hash: string): Promise<boolean> {
  if (isPhotosMock()) return false;
  return uploadClientPreviewForFileImpl(file, hash);
}

export async function uploadClientPreviewForItems(
  files: File | File[],
  items?: Array<{ name?: string; hash?: string | null }>,
): Promise<void> {
  if (isPhotosMock()) return;
  return uploadClientPreviewForItemsImpl(files, items);
}

export const photosApi: PhotosApi = {
  summary(p, opts) {
    return isPhotosMock() ? mock().summary(p) : hubPhotosApi.summary(p, opts);
  },
  items(p, group, sub, cursor, limit) {
    return isPhotosMock()
      ? mock().items(p, group, sub, cursor, limit)
      : hubPhotosApi.items(p, group, sub, cursor, limit);
  },
  async itemsAt(p, group, sub, offset, limit) {
    if (isPhotosMock()) {
      return mock().itemsAt(p, group, sub, offset, limit);
    }
    if (this && typeof this.items === 'function' && this.items !== photosApi.items) {
      const res = await this.items(p, group, sub, offset > 0 ? encodeFeedOffsetCursor(offset) : null, limit);
      return { items: res.items };
    }
    return hubPhotosApi.itemsAt(p, group, sub, offset, limit);
  },
  details(fileId) {
    return isPhotosMock() ? mock().details(fileId) : hubPhotosApi.details(fileId);
  },
  edit(fileId, patch) {
    return isPhotosMock() ? mock().edit(fileId, patch) : hubPhotosApi.edit(fileId, patch);
  },
  search(query, opts) {
    return isPhotosMock() ? mock().search(query, opts) : hubPhotosApi.search(query, opts);
  },
  listPeople(q) {
    return isPhotosMock() ? mock().listPeople(q) : hubPhotosApi.listPeople(q);
  },
  getPerson(id, opts) {
    return isPhotosMock() ? mock().getPerson(id, opts) : hubPhotosApi.getPerson(id, opts);
  },
  updatePerson(id, patch) {
    return isPhotosMock() ? mock().updatePerson(id, patch) : hubPhotosApi.updatePerson(id, patch);
  },
  mergePeople(targetId, sourceIds) {
    return isPhotosMock() ? mock().mergePeople(targetId, sourceIds) : hubPhotosApi.mergePeople(targetId, sourceIds);
  },
  splitPerson(id, body) {
    return isPhotosMock() ? mock().splitPerson(id, body) : hubPhotosApi.splitPerson(id, body);
  },
  personFaces(id, opts) {
    return isPhotosMock() ? mock().personFaces(id, opts) : hubPhotosApi.personFaces(id, opts);
  },
  updateFace(faceId, patch) {
    return isPhotosMock() ? mock().updateFace(faceId, patch) : hubPhotosApi.updateFace(faceId, patch);
  },
  albums() {
    return isPhotosMock() ? mock().albums() : hubPhotosApi.albums();
  },
  createAlbum(name) {
    return isPhotosMock() ? mock().createAlbum(name) : hubPhotosApi.createAlbum(name);
  },
  renameAlbum(id, name) {
    return isPhotosMock() ? mock().renameAlbum(id, name) : hubPhotosApi.renameAlbum(id, name);
  },
  deleteAlbum(id) {
    return isPhotosMock() ? mock().deleteAlbum(id) : hubPhotosApi.deleteAlbum(id);
  },
  addToAlbum(id, fileIds) {
    return isPhotosMock() ? mock().addToAlbum(id, fileIds) : hubPhotosApi.addToAlbum(id, fileIds);
  },
  removeFromAlbum(id, fileIds) {
    return isPhotosMock()
      ? mock().removeFromAlbum(id, fileIds)
      : hubPhotosApi.removeFromAlbum(id, fileIds);
  },
  getPreference<T>(key: string) {
    return isPhotosMock() ? mock().getPreference<T>(key) : hubPhotosApi.getPreference<T>(key);
  },
  putPreference(key, value) {
    return isPhotosMock() ? mock().putPreference(key, value) : hubPhotosApi.putPreference(key, value);
  },
};
