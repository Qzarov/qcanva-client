import { API_BASE, request } from './client';

export type ShareTargetType =
  | 'file'
  | 'folder'
  | 'canvas'
  | 'text-document'
  | 'html-document'
  | 'interactive-template'
  | 'space'
  | 'yandex_ref';

export type ShareLinkRole = 'viewer' | 'editor';
export type ShareGrantRole = 'viewer' | 'contributor' | 'editor';

export type ShareLinkDto = {
  id: string;
  token: string;
  url: string;
  slug: string | null;
  slugPrefix: string | null;
  targetType: ShareTargetType;
  targetId: string;
  authRequired: boolean;
  role: ShareLinkRole;
  passwordEnabled: boolean;
  expiresAt: string | null;
  listedInPublic: boolean;
  publicHidden: boolean;
  label: string | null;
  createdAt: string;
};

export type ShareGrantItemDto = {
  id: string;
  userId: string;
  email: string;
  name: string | null;
  role: ShareGrantRole;
  createdAt?: string;
};

export type ShareCapabilitiesDto = {
  canEditLink: boolean;
  canListInPublic: boolean;
  canCustomSlug: boolean;
  canNativeYandex: boolean;
  canSaveAsAlbum: boolean;
  grantRoles: ShareGrantRole[];
};

export type ShareStateDto = {
  targetType: ShareTargetType;
  targetId: string;
  title: string;
  spaceKind?: 'album' | 'share_bundle' | null;
  isDir?: boolean;
  yandexPath?: string | null;
  nativePubUrl?: string | null;
  autoSyncBadge?: boolean;
  link: ShareLinkDto | null;
  grants: ShareGrantItemDto[];
  capabilities: ShareCapabilitiesDto;
};

export type UpsertShareLinkBody = {
  targetType: ShareTargetType;
  targetId?: string;
  path?: string;
  authRequired?: boolean;
  role?: ShareLinkRole;
  password?: string;
  clearPassword?: boolean;
  expiresAt?: string | null;
  listedInPublic?: boolean;
  slug?: string | null;
  label?: string | null;
};

export type AddShareGrantBody = {
  targetType: ShareTargetType;
  targetId?: string;
  path?: string;
  email: string;
  role: ShareGrantRole;
};

export type UpdateShareGrantBody = {
  targetType: ShareTargetType;
  targetId: string;
  userId: string;
  role: ShareGrantRole;
};

export type RemoveShareGrantBody = {
  targetType: ShareTargetType;
  targetId: string;
  userId: string;
};

export type OutgoingShareItemDto = {
  id: string;
  kind?: 'link' | 'bundle' | 'share_bundle' | 'yandex_native';
  targetType: ShareTargetType;
  targetId: string;
  title: string;
  linkId?: string | null;
  token?: string | null;
  url: string | null;
  nativePubUrl?: string | null;
  yandexPath?: string | null;
  isDir?: boolean | null;
  spaceKind?: 'album' | 'share_bundle' | null;
  role?: ShareLinkRole | null;
  authRequired?: boolean;
  passwordEnabled?: boolean;
  listedInPublic?: boolean;
  expiresAt?: string | null;
  itemCount?: number | null;
  grantCount?: number;
  createdAt?: string;
  updatedAt?: string;
};

export type OutgoingShareContainedItemDto = {
  id: string;
  name: string;
  kind: string;
  origin: 'qspace' | 'yandex' | 'resource';
  mime?: string | null;
  sizeBytes?: number | null;
  path?: string | null;
};

export type OutgoingShareItemsResponseDto = {
  targetType: ShareTargetType;
  targetId: string;
  title: string;
  totalCount: number;
  items: OutgoingShareContainedItemDto[];
};

export type PublicShareItemDto = {
  id?: string | null;
  key?: string;
  kind?: string;
  origin?: 'qspace' | 'yandex';
  name: string;
  mime?: string | null;
  mediaType?: string | null;
  mediaKind?: 'image' | 'video' | null;
  isMedia?: boolean;
  size?: number | null;
  updatedAt?: string | null;
  takenAt?: string | null;
  previewUrl?: string | null;
  streamUrl?: string | null;
  downloadUrl?: string | null;
  openPath?: string | null;
  path?: string | null;
  subPath?: string | null;
  folderId?: string | null;
  resourceType?: string | null;
};

export type PublicShareBreadcrumb = {
  id?: string | null;
  path?: string | null;
  name: string;
};

export type PublicShareLockedResponse = {
  locked: 'auth' | 'password';
  targetType: ShareTargetType;
};

export type PublicShareUnlockedResponse = {
  locked: null;
  token: string;
  targetType: ShareTargetType;
  targetId: string;
  title: string;
  role: ShareLinkRole;
  viewHint: 'media' | 'files' | 'resource';
  expiresAt: string | null;
  authRequired: boolean;
  downloadUrl: string;
  file?: PublicShareItemDto | null;
  resource?: {
    id: string;
    type: 'canvas' | 'text-document' | 'html-document' | 'interactive-template';
    title: string;
    templateType?: string | null;
    slug?: string | null;
    html?: string | null;
    previewText?: string | null;
  } | null;
  breadcrumbs?: PublicShareBreadcrumb[];
  folders?: PublicShareItemDto[];
  items?: PublicShareItemDto[];
};

export type PublicShareResponseDto = PublicShareLockedResponse | PublicShareUnlockedResponse;

export function buildFullShareUrl(urlOrPath: string): string {
  if (!urlOrPath) return '';
  if (/^https?:\/\//i.test(urlOrPath)) return urlOrPath;
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const path = urlOrPath.startsWith('/') ? urlOrPath : `/s/${urlOrPath}`;
  return `${origin}${path}`;
}

export function resolveShareAssetUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  const base = API_BASE.replace(/\/$/, '');
  if (url.startsWith('/api/')) {
    if (base.endsWith('/api')) {
      return `${base.slice(0, -4)}${url}`;
    }
    return `${base}${url}`;
  }
  if (url.startsWith('/')) return `${base}${url}`;
  return `${base}/${url}`;
}

export const sharesApi = {
  ensureYandexRef: (path: string, isDir?: boolean) =>
    request<{ id: string; yandexPath: string; isDir: boolean; nativePubUrl: string | null }>('/shares/yandex-ref', {
      method: 'POST',
      body: JSON.stringify({ path, ...(isDir !== undefined ? { isDir } : {}) }),
    }),

  getState: (params: { targetType: ShareTargetType; targetId?: string; path?: string }) => {
    const search = new URLSearchParams();
    search.set('targetType', params.targetType);
    if (params.targetId) search.set('targetId', params.targetId);
    if (params.path) search.set('path', params.path);
    return request<ShareStateDto>(`/shares/state?${search.toString()}`);
  },

  upsertLink: (body: UpsertShareLinkBody) =>
    request<ShareLinkDto>('/shares/link', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  reissueLink: (linkId: string) =>
    request<ShareLinkDto>(`/shares/link/${encodeURIComponent(linkId)}/reissue`, {
      method: 'POST',
    }),

  revokeLink: (linkId: string) =>
    request<{ ok: boolean }>(`/shares/link/${encodeURIComponent(linkId)}`, {
      method: 'DELETE',
    }),

  publishYandexNative: (path: string, isDir?: boolean) =>
    request<{ refId: string; yandexPath: string; nativePubUrl: string }>('/shares/yandex-native/publish', {
      method: 'POST',
      body: JSON.stringify({ path, ...(isDir !== undefined ? { isDir } : {}) }),
    }),

  unpublishYandexNative: (path: string) =>
    request<{ refId: string; yandexPath: string; nativePubUrl: null }>('/shares/yandex-native/unpublish', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),

  addGrant: (body: AddShareGrantBody) =>
    request<ShareGrantItemDto>('/shares/grants', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateGrant: (body: UpdateShareGrantBody) =>
    request<ShareGrantItemDto>('/shares/grants', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  removeGrant: (body: RemoveShareGrantBody) =>
    request<{ ok: boolean }>('/shares/grants', {
      method: 'DELETE',
      body: JSON.stringify(body),
    }),

  outgoing: () =>
    request<{ items: OutgoingShareItemDto[] }>('/shares/outgoing'),

  outgoingItems: (targetType: ShareTargetType, targetId: string) => {
    const search = new URLSearchParams();
    search.set('targetType', targetType);
    search.set('targetId', targetId);
    return request<OutgoingShareItemsResponseDto>(`/shares/outgoing/items?${search.toString()}`);
  },

  getPublic: (token: string, opts?: { subFolderId?: string; subPath?: string }) => {
    const search = new URLSearchParams();
    if (opts?.subFolderId) search.set('subFolderId', opts.subFolderId);
    if (opts?.subPath) search.set('subPath', opts.subPath);
    const query = search.toString();
    return request<PublicShareResponseDto>(`/s/${encodeURIComponent(token)}${query ? `?${query}` : ''}`, {
      skipAuthRedirect: true,
      credentials: 'include',
    });
  },

  unlock: (token: string, password: string) =>
    request<{ ok: boolean }>(`/s/${encodeURIComponent(token)}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password }),
      skipAuthRedirect: true,
      credentials: 'include',
    }),

  downloadUrl: (token: string, opts?: { fileId?: string; subPath?: string }) => {
    const search = new URLSearchParams();
    if (opts?.fileId) search.set('fileId', opts.fileId);
    if (opts?.subPath) search.set('subPath', opts.subPath);
    const query = search.toString();
    const base = API_BASE.replace(/\/$/, '');
    return `${base}/s/${encodeURIComponent(token)}/download${query ? `?${query}` : ''}`;
  },

  fetchPublicFileText: async (url: string, signal?: AbortSignal): Promise<string> => {
    const response = await fetch(url, { credentials: 'include', signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    return text.replace(/^\uFEFF/, '');
  },
};
