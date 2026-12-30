import { clearTabs } from '../tabs/registry';
import { resolveApiBase } from './hubOverride';
import { planErrorText } from './plan-errors';
import { formatClipboardImageFileName } from '../canvas/imageUrls';
import type { HubBody, HubResponse, ItemOf } from './hub-types';
export const API_BASE = resolveApiBase();

export const MAX_IMAGE_UPLOAD_BYTES = 50 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function validateImageUpload(file: File): void {
  if (!SUPPORTED_IMAGE_TYPES.has(file.type)) {
    throw new ApiError(415, 'Неподдерживаемый формат файла. Можно загрузить PNG, JPG, WEBP или GIF.');
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new ApiError(413, 'Файл слишком большой. Максимальный размер — 50 МБ.');
  }
}

export class ApiError extends Error {
  status: number;
  body: any;

  constructor(status: number, message: string, body: any = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export type CurrentUser = {
  id?: string;
  email?: string;
  name?: string;
  role: string;
  accessMode: string;
};

function getToken(): string | null {
  return localStorage.getItem('token');
}

export function getAccessToken(): string | null {
  return getToken();
}

export function setToken(token: string, role = 'user', accessMode = 'user', user?: { id?: string; email?: string; name?: string }) {
  localStorage.setItem('token', token);
  localStorage.setItem('userRole', role);
  localStorage.setItem('accessMode', accessMode);
  if (user) {
    localStorage.setItem('currentUser', JSON.stringify({
      id: user.id,
      email: user.email,
      name: user.name,
      role,
      accessMode,
    }));
  }
  notifyAuthChanged();
}

const authClearHooks = new Set<() => void>();
const authChangeHooks = new Set<() => void>();
let authNotifySeq = 0;

function notifyAuthChanged() {
  authNotifySeq += 1;
  for (const hook of [...authChangeHooks]) {
    try {
      hook();
    } catch {
      // ignore listener errors during auth transitions
    }
  }
}

export function onAuthCleared(fn: () => void): () => void {
  authClearHooks.add(fn);
  return () => authClearHooks.delete(fn);
}

export function onAuthChanged(fn: () => void): () => void {
  authChangeHooks.add(fn);
  return () => authChangeHooks.delete(fn);
}

export function clearToken() {
  // Signing out forgets this device's open tabs and drops their live pages.
  clearTabs();
  localStorage.removeItem('token');
  localStorage.removeItem('userRole');
  localStorage.removeItem('accessMode');
  localStorage.removeItem('currentUser');
  localStorage.removeItem('qcanva:photos:view:v1');
  const seqBefore = authNotifySeq;
  for (const hook of [...authClearHooks]) {
    try {
      hook();
    } catch {
      // ignore cleanup errors during logout
    }
  }
  if (authNotifySeq === seqBefore) {
    notifyAuthChanged();
  }
}

export function getCurrentUser(): CurrentUser | null {
  const stored = localStorage.getItem('currentUser');
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      return {
        id: parsed.id,
        email: parsed.email,
        name: parsed.name,
        role: parsed.role || getUserRole(),
        accessMode: parsed.accessMode || getAccessMode(),
      };
    } catch {
      localStorage.removeItem('currentUser');
    }
  }

  const token = getToken();
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split('.')[1] || ''));
    return {
      id: payload.sub || payload.id,
      email: payload.email,
      name: payload.name,
      role: payload.role || getUserRole(),
      accessMode: payload.accessMode || getAccessMode(),
    };
  } catch {
    return {
      role: getUserRole(),
      accessMode: getAccessMode(),
    };
  }
}

export function getUserRole(): string {
  return localStorage.getItem('userRole') || 'user';
}

/**
 * Asks the hub who the signed-in user is now and keeps the stored role in
 * step with it. The role is stored at sign-in only, and a session lives long
 * (the app keeps it for weeks): someone made an admin since would not see
 * Admin until signing in again, and someone no longer one would keep seeing
 * it. A password-access session (no account) and a failed request change
 * nothing. Resolves to whether the role changed.
 */
export async function refreshCurrentUserRole(): Promise<boolean> {
  if (!getToken() || getAccessMode() === 'resource-password') return false;
  let me: { id?: string; email?: string; name?: string; role?: string } | null = null;
  try {
    me = await request<{ id?: string; email?: string; name?: string; role?: string }>('/auth/me', { skipAuthRedirect: true });
  } catch {
    return false;
  }
  const role = me?.role;
  if (!role || role === getUserRole()) return false;
  localStorage.setItem('userRole', role);
  const stored = getCurrentUser();
  if (stored) localStorage.setItem('currentUser', JSON.stringify({ ...stored, role }));
  return true;
}

export function isAdmin(): boolean {
  const r = getUserRole();
  return r === 'admin' || r === 'superadmin';
}

export function isSuperAdmin(): boolean {
  return getUserRole() === 'superadmin';
}

export function isAuthenticated(): boolean {
  return !!getToken();
}

export function getAccessMode(): string {
  const stored = localStorage.getItem('accessMode');
  if (stored) return stored;

  const token = getToken();
  if (!token) return 'user';
  try {
    const payload = JSON.parse(atob(token.split('.')[1] || ''));
    return payload.accessMode || 'user';
  } catch {
    return 'user';
  }
}

export function isPasswordAccess(): boolean {
  return getAccessMode() === 'resource-password';
}

export type ApiRequestInit = RequestInit & { skipAuthRedirect?: boolean };

function activeShareTokenFromLocation(): string | null {
  if (typeof window === 'undefined' || !window.location?.search) return null;
  try {
    const st = new URLSearchParams(window.location.search).get('st');
    return st && st.trim() ? st.trim() : null;
  } catch {
    return null;
  }
}

async function requestResponse(path: string, options: ApiRequestInit): Promise<Response> {
  const token = getToken();
  const shareToken = activeShareTokenFromLocation();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (shareToken && !headers['X-Share-Token']) headers['X-Share-Token'] = shareToken;

  const fetchInit: RequestInit = {
    ...options,
    headers,
    ...(shareToken && !options.credentials ? { credentials: 'include' } : {}),
  };
  const res = await fetch(`${API_BASE}${path}`, fetchInit);

  if (res.status === 401 && !options.skipAuthRedirect) {
    clearToken();
    window.location.href = '/login';
    throw new ApiError(401, 'Unauthorized');
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, planErrorText(body) || body?.message || `HTTP ${res.status}`, body ?? {});
  }

  return res;
}

export async function request<T>(path: string, options: ApiRequestInit = {}): Promise<T> {
  const res = await requestResponse(path, options);
  // 204/205 and empty bodies (e.g. DELETE /photos/albums/:id) carry no JSON.
  // Drain the empty body stream so Chromium does not report net::ERR_ABORTED on GC.
  if (res.status === 204 || res.status === 205) {
    await Promise.resolve(res.text?.()).catch(() => {});
    return undefined as T;
  }
  // A WebView can report zero length for a response that still contains JSON.
  if (res.headers?.get('content-length') === '0') {
    const body = await res.text();
    return body.length ? JSON.parse(body) : (undefined as T);
  }
  return res.json();
}

async function requestOwnedList<T extends { own: unknown[]; shared: unknown[] }>(path: string): Promise<T> {
  const message = 'Не удалось получить список файлов и папок. Повторите загрузку.';
  const data = await request<T>(path).catch((error: unknown) => {
    // An empty 200 without a length header fails in Response.json().
    if (error instanceof SyntaxError) throw new Error(message);
    throw error;
  });
  if (!Array.isArray(data?.own) || !Array.isArray(data.shared)) {
    throw new Error(message);
  }
  return data;
}

function isMissingRouteError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.message.includes('Cannot POST') || error.message.includes('HTTP 404');
}

async function resyncCanvas(id: string, knownRevision?: number): Promise<{ canvas: { id: string; data: string; revision: number }; imageToken?: string; imageTokenExpiresAt?: string }> {
  try {
    return await request<{ canvas: { id: string; data: string; revision: number }; imageToken?: string; imageTokenExpiresAt?: string }>(`/canvas/${id}/resync`, {
      method: 'POST',
      body: JSON.stringify({ knownRevision: knownRevision?.toString() }),
    });
  } catch (error) {
    if (!isMissingRouteError(error)) {
      throw error;
    }

    const snapshot = await request<{ canvas: { id: string; data: string; revision?: number }; imageToken?: string; imageTokenExpiresAt?: string }>(`/canvas/${id}`);
    return {
      canvas: {
        id: snapshot.canvas.id,
        data: snapshot.canvas.data,
        revision: snapshot.canvas.revision ?? 0,
      },
      imageToken: snapshot.imageToken,
      imageTokenExpiresAt: snapshot.imageTokenExpiresAt,
    };
  }
}

// Auth
export const auth = {
  register: (email: string, name: string, password: string) =>
    request<{ token: string; user: any }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, name, password }),
    }),
  login: (email: string, password: string) =>
    request<{ token: string; user: any }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  resourcePasswordLogin: (payload: { resourceType: 'canvas' | 'html-document' | 'text-document'; resourceId: string; password: string }) =>
    request<{ token: string; user: any }>('/auth/resource-password-login', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    }),
  refreshToken: () =>
    request<{ token: string; user: any }>('/auth/refresh-token', {
      method: 'POST',
    }),
  me: () => request<any>('/auth/me'),
};

export type ResourceTag = {
  name: string;
  color: string;
};

export type ResourceTagSummary = ResourceTag & {
  canvasCount: number;
  htmlDocumentCount: number;
  textDocumentCount?: number;
  totalCount: number;
};

/** Keep in step with MAX_DESCRIPTION_LENGTH on the server. */
export const MAX_DESCRIPTION_LENGTH = 2000;

export type ResourceType = 'canvas' | 'html-document' | 'text-document' | 'interactive-template';
export type ResourceFolderRole = 'owner' | 'read' | 'edit';

export type ResourceFolderSummary = {
  id: string;
  name: string;
  ownerId?: string;
  parentId?: string | null;
  role: ResourceFolderRole;
  canvasCount: number;
  htmlDocumentCount: number;
  textDocumentCount?: number;
  interactiveTemplateCount?: number;
  sortOrder?: number;
  updatedAt?: string;
  createdAt?: string;
  canvases?: any[];
  htmlDocuments?: any[];
  textDocuments?: any[];
  interactiveTemplates?: any[];
  items?: {
    canvases: any[];
    htmlDocuments: any[];
    textDocuments?: any[];
    interactiveTemplates?: any[];
  };
};

export const resourceFolders = {
  list: () => requestOwnedList<{ own: ResourceFolderSummary[]; shared: ResourceFolderSummary[] }>('/resource-folders'),
  create: (name: string, parentId?: string | null) =>
    request<ResourceFolderSummary>('/resource-folders', { method: 'POST', body: JSON.stringify({ name, parentId: parentId ?? null }) }),
  /** Re-parent a folder; a null parentId moves it back to the root. */
  moveFolder: (id: string, parentId: string | null) =>
    request<{ id: string; parentId: string | null }>(`/resource-folders/${id}/parent`, { method: 'PUT', body: JSON.stringify({ parentId }) }),
  rename: (id: string, name: string) =>
    request<ResourceFolderSummary>(`/resource-folders/${id}`, { method: 'PUT', body: JSON.stringify({ name }) }),
  delete: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/resource-folders/${id}`, { method: 'DELETE' }),
  move: (id: string, resourceType: ResourceType, resourceId: string) =>
    request<any>(`/resource-folders/${id}/resources`, { method: 'PUT', body: JSON.stringify({ resourceType, resourceId }) }),
  reorder: (folderIds: string[]) =>
    request<{ folderIds: string[] }>('/resource-folders/order', { method: 'PUT', body: JSON.stringify({ folderIds }) }),
  share: (id: string, email: string, role: Exclude<ResourceFolderRole, 'owner'>) =>
    request<any>(`/resource-folders/${id}/share`, { method: 'POST', body: JSON.stringify({ email, role }) }),
  revoke: (id: string, userId: string) =>
    request<any>(`/resource-folders/${id}/share`, { method: 'DELETE', body: JSON.stringify({ userId }) }),
  permissions: (id: string) => request<any[]>(`/resource-folders/${id}/permissions`),
};

// Canvas
export const canvas = {
  setRulerSettings:(id:string,settings:Omit<import('../canvas/ruler').RulerSettings,'enabled'>)=>request<import('../canvas/ruler').RulerSettings>(`/canvas/${id}/ruler-settings`,{method:'PUT',body:JSON.stringify(settings)}),
  list: () => requestOwnedList<{ own: any[]; shared: any[]; public: any[]; welcome?: any }>('/canvas'),
  create: (title: string, data?: string, folderId?: string | null, tags?: ResourceTag[]) =>
    request<any>('/canvas', { method: 'POST', body: JSON.stringify({ title, data, folderId, tags }) }),
  get: (id: string) => request<{ canvas: any; role: string; imageToken?: string; imageTokenExpiresAt?: string }>(`/canvas/${id}`, { skipAuthRedirect: true }),
  refreshImageToken: (id: string) =>
    request<{ imageToken: string; imageTokenExpiresAt: string }>(`/canvas/${id}/image-token`, { method: 'POST' }),
  update: (
    id: string,
    updates: {
      title?: string;
      description?: string | null;
      slug?: string | null;
      data?: string;
      isPublic?: boolean;
      visibility?: string;
      allowPublicEdit?: boolean;
      listedInPublic?: boolean;
      passwordAccessEnabled?: boolean;
      passwordAccessPassword?: string;
      passwordAccessRole?: string;
      folder?: string;
      folderId?: string | null;
      pinned?: boolean;
      tags?: ResourceTag[];
    },
  ) =>
    request<any>(`/canvas/${id}`, { method: 'PUT', body: JSON.stringify(updates) }),
  resync: resyncCanvas,
  duplicate: (id: string) =>
    request<any>(`/canvas/${id}/duplicate`, { method: 'POST' }),
  delete: (id: string) =>
    request<any>(`/canvas/${id}`, { method: 'DELETE' }),
  share: (id: string, email: string, role: string) =>
    request<any>(`/canvas/${id}/share`, { method: 'POST', body: JSON.stringify({ email, role }) }),
  revoke: (id: string, userId: string) =>
    request<any>(`/canvas/${id}/share`, { method: 'DELETE', body: JSON.stringify({ userId }) }),
  permissions: (id: string) => request<any[]>(`/canvas/${id}/permissions`),
  transferOwnership: (id: string, email: string) =>
    request<any>(`/canvas/${id}/transfer-ownership`, { method: 'POST', body: JSON.stringify({ email }) }),
  history: (id: string, limit = 50, offset = 0) =>
    request<{ historyAccess: string; items: any[] }>(`/canvas/${id}/history?limit=${limit}&offset=${offset}`),
  historySnapshot: (id: string, revision: number) =>
    request<{ revision: number; canvas: any }>(`/canvas/${id}/history/${revision}/snapshot`),
  restoreHistorySnapshot: (id: string, revision: number) =>
    request<{ revision: number; canvas: any }>(`/canvas/${id}/history/${revision}/restore`, { method: 'POST' }),
  updateHistoryAccess: (id: string, historyAccess: string) =>
    request<{ historyAccess: string }>(`/canvas/${id}/history-access`, { method: 'PUT', body: JSON.stringify({ historyAccess }) }),
  getMessages: (id: string, limit = 100) =>
    request<any[]>(`/canvas/${id}/messages?limit=${limit}`),
};

export const htmlDocuments = {
  exportPdf: async (id: string) => {
    const response = await fetch(`${API_BASE}/html-documents/${encodeURIComponent(id)}/export/pdf`, {
      headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {},
    });
    if (!response.ok) throw new ApiError(response.status, 'Failed to export PDF');
    return response.blob();
  },
  list: () => request<{ groups: any[]; documents: any[] }>('/html-documents'),
  publicList: () => request<{ documents: any[] }>('/html-documents/public', { skipAuthRedirect: true }),
  createGroup: (name: string) =>
    resourceFolders.create(name),
  renameGroup: (id: string, name: string) =>
    resourceFolders.rename(id, name),
  create: (payload: { title: string; html: string; groupId?: string; folderId?: string | null; tags?: ResourceTag[]; shared?: boolean; visibility?: string; allowPublicEdit?: boolean; listedInPublic?: boolean }) =>
    request<any>('/html-documents', { method: 'POST', body: JSON.stringify(payload) }),
  get: (id: string) => request<{ document: any; role: string; imageToken?: string; imageTokenExpiresAt?: string }>(`/html-documents/${id}`, { skipAuthRedirect: true }),
  refreshImageToken: (id: string) =>
    request<{ imageToken: string; imageTokenExpiresAt: string }>(`/html-documents/${id}/image-token`, { method: 'POST' }),
  update: (id: string, payload: { title?: string; description?: string | null; slug?: string | null; html?: string; groupId?: string; folderId?: string | null; tags?: ResourceTag[]; pinned?: boolean; shared?: boolean; visibility?: string; allowPublicEdit?: boolean; listedInPublic?: boolean; passwordAccessEnabled?: boolean; passwordAccessPassword?: string; passwordAccessRole?: string }) =>
    request<any>(`/html-documents/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  duplicate: (id: string) =>
    request<any>(`/html-documents/${id}/duplicate`, { method: 'POST' }),
  transferOwnership: (id: string, email: string) =>
    request<any>(`/html-documents/${id}/transfer-ownership`, { method: 'POST', body: JSON.stringify({ email }) }),
  move: (id: string, folderId: string) =>
    resourceFolders.move(folderId, 'html-document', id),
  delete: (id: string) =>
    request<any>(`/html-documents/${id}`, { method: 'DELETE' }),
  checklist: (id: string, checkId: string, checked: boolean) =>
    request<any>(`/html-documents/${id}/checklist`, { method: 'PUT', body: JSON.stringify({ checkId, checked }) }),
  history: (id: string, params: { limit?: number; offset?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.offset !== undefined) search.set('offset', String(params.offset));
    const query = search.toString();
    return request<{ items: any[] }>(`/html-documents/${id}/history${query ? `?${query}` : ''}`);
  },
  historyEntry: (id: string, entryId: string) =>
    request<any>(`/html-documents/${id}/history/${entryId}`),
  restoreHistoryEntry: (id: string, entryId: string) =>
    request<any>(`/html-documents/${id}/history/${entryId}/restore`, { method: 'POST' }),
  settings: () => request<{ model: string; hasOpenRouterKey: boolean }>('/html-documents/settings/current'),
  updateSettings: (payload: { model?: string; openRouterKey?: string }) =>
    request<any>('/html-documents/settings/current', { method: 'PUT', body: JSON.stringify(payload) }),
  generate: (payload: { documentIds: string[]; prompt: string; title?: string; groupId?: string; folderId?: string | null }) =>
    request<any>('/html-documents/generate', { method: 'POST', body: JSON.stringify(payload) }),
  share: (id: string, email: string, role: string) =>
    request<any>(`/html-documents/${id}/share`, { method: 'POST', body: JSON.stringify({ email, role }) }),
  revoke: (id: string, userId: string) =>
    request<any>(`/html-documents/${id}/share`, { method: 'DELETE', body: JSON.stringify({ userId }) }),
  permissions: (id: string) => request<any[]>(`/html-documents/${id}/permissions`),
};

export const plugins = {
  list: (resourceType: 'canvas' | 'html-document' | 'text-document', resourceId: string) =>
    request<Array<{ id: string; name: string; description: string; surface: string; enabled: boolean }>>(
      `/plugins/${resourceType}/${resourceId}`,
      { skipAuthRedirect: true },
    ),
  setEnabled: (resourceType: 'canvas' | 'html-document' | 'text-document', resourceId: string, id: string, enabled: boolean) =>
    request<any>(`/plugins/${resourceType}/${resourceId}/${id}`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
};

export type InteractiveTemplate = {
  id: string;
  title: string;
  templateType: 'dnd-character' | 'trello-board' | 'wishlist';
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  revision?: number;
  role?: 'owner' | 'read' | 'edit';
  ownerId?: string;
  folderId?: string | null;
  imageToken?: string;
  imageTokenExpiresAt?: string;
};

export const interactiveTemplates = {
  list: () => request<{ own?: InteractiveTemplate[]; shared?: InteractiveTemplate[]; templates: InteractiveTemplate[] }>('/interactive-templates'),
  create: (payload: { templateType: InteractiveTemplate['templateType']; title?: string; data?: Record<string, unknown> }) =>
    request<InteractiveTemplate>('/interactive-templates', { method: 'POST', body: JSON.stringify(payload) }),
  get: (id: string) => request<InteractiveTemplate & { imageToken?: string; imageTokenExpiresAt?: string }>(`/interactive-templates/${id}`, { skipAuthRedirect: true }),
  refreshImageToken: (id: string) =>
    request<{ imageToken: string; imageTokenExpiresAt: string }>(`/interactive-templates/${id}/image-token`, { method: 'POST' }),
  snapshot: (id: string) => request<{ template: InteractiveTemplate; role: 'owner' | 'read' | 'edit'; revision: number; participants: Array<{ userId: string; name: string }> }>(`/interactive-templates/${id}/snapshot`, { skipAuthRedirect: true }),
  update: (id: string, payload: { title?: string; data?: Record<string, unknown> }) =>
    request<InteractiveTemplate>(`/interactive-templates/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  delete: (id: string) => request<{ deleted: boolean }>(`/interactive-templates/${id}`, { method: 'DELETE' }),
  share: (id: string, email: string, role: 'read' | 'edit') =>
    request<any>(`/interactive-templates/${id}/share`, { method: 'POST', body: JSON.stringify({ email, role }) }),
  revoke: (id: string, userId: string) =>
    request<any>(`/interactive-templates/${id}/share`, { method: 'DELETE', body: JSON.stringify({ userId }) }),
  permissions: (id: string) => request<any[]>(`/interactive-templates/${id}/share`),
  /** A character sheet's history, newest first (docs/character-sheet-edit-modes.md, part 3). */
  history: (id: string) => request<{ entries: SheetHistoryEntry[] }>(`/interactive-templates/${id}/history`),
  restoreSetup: (id: string, entryId: string) =>
    request<{ revision: number; rolledBack: number }>(`/interactive-templates/${id}/history/restore`, { method: 'POST', body: JSON.stringify({ entryId }) }),
};

// ---------------------------------------------------------------- wishlist
// Типы ответов — из сгенерированной схемы хаба. Тела запросов в схеме пока пустые
// (`Record<string, never>`: DTO хаба без swagger-метаданных), поэтому их формы описаны
// здесь по классам из canvas-server-back/src/interactive-templates/wishlist.http.ts.
export type WishlistSnapshot = HubResponse<'/api/interactive-templates/{id}/wishlist', 'get'>;
export type WishlistItem = ItemOf<WishlistSnapshot['items']>;
/** Публичная страница: владельцу, открывшему свою ссылку, хаб отдаёт owner-вид, остальным — guest-вид. */
export type WishlistPublicSnapshot = HubResponse<'/api/wishlists/public/{token}', 'get'>;
export type WishlistPublicGuestSnapshot = Extract<WishlistPublicSnapshot, { viewerMode: 'guest' }>;
export type WishlistPublicOwnerSnapshot = Extract<WishlistPublicSnapshot, { viewerMode: 'owner' }>;
export type WishlistGuestItem = ItemOf<WishlistPublicGuestSnapshot['items']>;
export type WishlistReservation = ItemOf<WishlistGuestItem['reservations']>;
export type WishlistSettingsResult = HubResponse<'/api/interactive-templates/{id}/wishlist/settings', 'patch'>;
export type WishlistPublicLinkResult = HubResponse<'/api/interactive-templates/{id}/wishlist/public-link', 'post'>;
export type WishlistRevealResult = HubResponse<'/api/interactive-templates/{id}/wishlist/items/{itemId}/reveal', 'post'>;
export type WishlistReserveResult = HubResponse<'/api/wishlists/public/{token}/items/{itemId}/reserve', 'post'>;
export type WishlistCancelResult = HubResponse<'/api/wishlists/public/{token}/reservations/{reservationId}', 'delete'>;
export type WishlistImageToken = HubResponse<'/api/wishlists/public/{token}/image-token', 'post'>;

export type WishlistSettingsPayload = { title?: string; eventDate?: string | null; description?: string };
export type WishlistPublicLinkPayload = { enabled: boolean; regenerate?: boolean };
export type WishlistItemPayload = {
  title: string;
  description?: string;
  url?: string | null;
  imageUrl?: string | null;
  priority?: 'normal' | 'high';
  allowMultiple?: boolean;
};
export type WishlistItemUpdatePayload = Partial<WishlistItemPayload> & { fulfilled?: boolean };
export type WishlistReservePayload = { guestName: string; guestNote?: string | null };
export type WishlistRevealScope = 'status' | 'who';

/** Заголовки X-Wishlist-Claims (список токенов через запятую; пусто — без заголовка) и X-Wishlist-Claim-Token. */
export function wishlistHeaders(claims?: readonly string[], claimToken?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const list = (claims ?? []).map((c) => c.trim()).filter(Boolean);
  if (list.length > 0) headers['X-Wishlist-Claims'] = list.join(',');
  const token = claimToken?.trim();
  if (token) headers['X-Wishlist-Claim-Token'] = token;
  return headers;
}

const wl = (id: string) => `/interactive-templates/${encodeURIComponent(id)}/wishlist`;
const wlPublic = (token: string) => `/wishlists/public/${encodeURIComponent(token)}`;
const seg = encodeURIComponent;
const json = (body: unknown) => JSON.stringify(body);

export const wishlists = {
  get: (id: string, claims?: readonly string[]) =>
    request<WishlistSnapshot>(wl(id), { headers: wishlistHeaders(claims) }),
  updateSettings: (id: string, payload: WishlistSettingsPayload) =>
    request<WishlistSettingsResult>(`${wl(id)}/settings`, { method: 'PATCH', body: json(payload) }),
  setPublicLink: (id: string, payload: WishlistPublicLinkPayload) =>
    request<WishlistPublicLinkResult>(`${wl(id)}/public-link`, { method: 'POST', body: json(payload) }),
  addItem: (id: string, payload: WishlistItemPayload) =>
    request<WishlistItem>(`${wl(id)}/items`, { method: 'POST', body: json(payload) }),
  updateItem: (id: string, itemId: string, payload: WishlistItemUpdatePayload) =>
    request<WishlistItem>(`${wl(id)}/items/${seg(itemId)}`, { method: 'PATCH', body: json(payload) }),
  deleteItem: (id: string, itemId: string) =>
    request<void>(`${wl(id)}/items/${seg(itemId)}`, { method: 'DELETE' }),
  reorder: (id: string, itemIds: string[]) =>
    request<void>(`${wl(id)}/order`, { method: 'PUT', body: json({ itemIds }) }),
  reveal: (id: string, itemId: string, scope: WishlistRevealScope) =>
    request<WishlistRevealResult>(`${wl(id)}/items/${seg(itemId)}/reveal`, { method: 'POST', body: json({ scope }) }),
  reserveInternal: (id: string, itemId: string, payload: WishlistReservePayload) =>
    request<WishlistReserveResult>(`${wl(id)}/items/${seg(itemId)}/reserve`, { method: 'POST', body: json(payload) }),
  cancelInternal: (id: string, reservationId: string, claimToken?: string) =>
    request<WishlistCancelResult>(`${wl(id)}/reservations/${seg(reservationId)}`, {
      method: 'DELETE',
      headers: wishlistHeaders(undefined, claimToken),
    }),
  // Публичные маршруты: аноним-гость не должен улетать на /login (на хабе опциональный JWT-гард).
  getPublic: (token: string, claims?: readonly string[]) =>
    request<WishlistPublicSnapshot>(wlPublic(token), { headers: wishlistHeaders(claims), skipAuthRedirect: true }),
  reservePublic: (token: string, itemId: string, payload: WishlistReservePayload) =>
    request<WishlistReserveResult>(`${wlPublic(token)}/items/${seg(itemId)}/reserve`, {
      method: 'POST',
      body: json(payload),
      skipAuthRedirect: true,
    }),
  cancelPublic: (token: string, reservationId: string, claimToken?: string) =>
    request<WishlistCancelResult>(`${wlPublic(token)}/reservations/${seg(reservationId)}`, {
      method: 'DELETE',
      headers: wishlistHeaders(undefined, claimToken),
      skipAuthRedirect: true,
    }),
  refreshPublicImageToken: (token: string) =>
    request<WishlistImageToken>(`${wlPublic(token)}/image-token`, { method: 'POST', skipAuthRedirect: true }),
};

export type SheetHistoryEntry = {
  id: string;
  kind: 'setup' | 'play';
  /** 'undo' | 'redo' | 'restore' | 'replace', or null for a plain edit. */
  note: string | null;
  userId: string;
  userName: string;
  at: string;
  revision: number;
  ops: Array<{ op: unknown; before: unknown; after: unknown }>;
  restorable: boolean;
  newerSetupEntries: number;
};

/** One document the `@`-mention picker can offer. Already access-filtered server-side. */
export type MentionSearchResult = { id: string; title: string };

/**
 * One resolved mention target, from `GET /text-documents/:id/mentions`. `title`
 * is present regardless of `accessible` (the whole point of the endpoint, per
 * §7.3 of the design spec); the body of an inaccessible target is never sent.
 *
 * `title` is `null` only when `deleted` is `true` (there is no current title
 * to show - mirrors the server's own `TextDocumentMentionResolution` comment
 * in canvas-server-back). Modeled as a discriminated union on `deleted`
 * rather than a flat `title: string | null` so a consumer that has already
 * checked `deleted` gets `title` narrowed to `string`, not just documentation
 * of the invariant.
 */
export type MentionResolution =
  | { id: string; title: string; accessible: boolean; deleted: false }
  | { id: string; title: null; accessible: boolean; deleted: true };

/**
 * One source document linking to the one whose backlinks were fetched, from
 * `GET /text-documents/:id/backlinks`. No `deleted` field: a document that
 * links to this one cannot itself be soft-deleted (see the endpoint's own
 * doc comment), and no body/preview - resolution is title-only, exactly like
 * `MentionResolution` above and for the same disclosure reasoning (§7.3).
 */
export type BacklinkItem = { id: string; title: string; accessible: boolean };

export type TextDocumentMarkdown = HubResponse<'/api/text-documents/{id}/markdown', 'get'>;
export type TextDocumentPutMarkdownBody = HubBody<'/api/text-documents/{id}/markdown', 'put'>;
export type TextDocumentPutMarkdownResult = HubResponse<'/api/text-documents/{id}/markdown', 'put'>;
export type TextDocumentAttachmentUploadResult = HubResponse<'/api/text-documents/{id}/attachments', 'post'>;
export type TextDocumentAttachmentStorage = TextDocumentAttachmentUploadResult['storage'];

/** The Yandex Disk file a document is bound to; the hub sends it to the owner only. */
export type TextDocumentExternalSource = NonNullable<
  HubResponse<'/api/text-documents/{id}', 'get'>['document']['externalSource']
>;

export const textDocuments = {
  list: () => request<{ documents: any[] }>('/text-documents'),
  publicList: () => request<{ documents: any[] }>('/text-documents/public', { skipAuthRedirect: true }),
  create: (payload: { title: string; folderId?: string | null; tags?: ResourceTag[]; visibility?: string }) =>
    request<any>('/text-documents', { method: 'POST', body: JSON.stringify(payload) }),
  get: (id: string) => request<{ document: any; role: string; imageToken?: string; imageTokenExpiresAt?: string }>(`/text-documents/${id}`, { skipAuthRedirect: true }),
  refreshImageToken: (id: string) =>
    request<{ imageToken: string; imageTokenExpiresAt: string }>(`/text-documents/${id}/image-token`, { method: 'POST', skipAuthRedirect: true }),
  uploadAttachment: async (id: string, file: File): Promise<TextDocumentAttachmentUploadResult> => {
    validateImageUpload(file);
    const uploadName = formatClipboardImageFileName(file);
    const form = new FormData();
    form.append('file', file, uploadName);
    const token = getToken();
    const shareToken = activeShareTokenFromLocation();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (shareToken) headers['X-Share-Token'] = shareToken;
    const res = await fetch(`${API_BASE}/text-documents/${encodeURIComponent(id)}/attachments`, {
      method: 'POST',
      headers,
      body: form,
      ...(shareToken ? { credentials: 'include' as const } : {}),
    });
    if (!res.ok) {
      let body: any = {};
      try { body = await res.json(); } catch { /* ignore */ }
      if (res.status === 413) {
        throw new ApiError(413, planErrorText(body) || 'Файл слишком большой. Максимальный размер — 50 МБ.', body ?? {});
      }
      if (res.status === 415) {
        throw new ApiError(415, 'Неподдерживаемый формат файла. Можно загрузить PNG, JPG, WEBP или GIF.', body ?? {});
      }
      throw new ApiError(res.status, planErrorText(body) || body?.message || `Upload failed (${res.status})`, body ?? {});
    }
    return res.json();
  },
  snapshot: (id: string) => request<any>(`/text-documents/${id}/snapshot`, { skipAuthRedirect: true }),
  update: (id: string, payload: Record<string, unknown>) =>
    request<any>(`/text-documents/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  replaceContent: (id: string, payload: { html?: string; text?: string }) =>
    request<any>(`/text-documents/${id}/content`, { method: 'PUT', body: JSON.stringify(payload) }),
  applyUpdate: (id: string, clientUpdateId: string, update: string) =>
    request<any>(`/text-documents/${id}/updates`, { method: 'POST', body: JSON.stringify({ clientUpdateId, update }) }),
  delete: (id: string) => request<any>(`/text-documents/${id}`, { method: 'DELETE' }),
  duplicate: (id: string) => request<any>(`/text-documents/${id}/duplicate`, { method: 'POST' }),
  transferOwnership: (id: string, email: string) =>
    request<any>(`/text-documents/${id}/transfer-ownership`, { method: 'POST', body: JSON.stringify({ email }) }),
  moveToFolder: (id: string, folderId: string) => resourceFolders.move(folderId, 'text-document', id),
  history: (id: string, limit = 50, offset = 0) =>
    request<{ items: any[] }>(`/text-documents/${id}/history?limit=${limit}&offset=${offset}`),
  historySnapshot: (id: string, revision: number) =>
    request<any>(`/text-documents/${id}/history/${revision}`),
  restoreHistorySnapshot: (id: string, revision: number) =>
    request<any>(`/text-documents/${id}/history/${revision}/restore`, { method: 'POST' }),
  share: (id: string, email: string, role: string) =>
    request<any>(`/text-documents/${id}/share`, { method: 'POST', body: JSON.stringify({ email, role }) }),
  revoke: (id: string, userId: string) =>
    request<any>(`/text-documents/${id}/share`, { method: 'DELETE', body: JSON.stringify({ userId }) }),
  permissions: (id: string) => request<any[]>(`/text-documents/${id}/permissions`),
  /** Powers the `@`-mention picker. Server-side filtered to what the caller can read (R2). */
  search: (query: string, limit = 20, options: { titleOnly?: boolean } = {}) =>
    request<{ items: MentionSearchResult[] }>(
      `/text-documents/search?query=${encodeURIComponent(query)}&limit=${limit}${options.titleOnly ? '&scope=title' : ''}`,
    ),
  /** Current title/accessible/deleted for every mention target in one document. */
  mentions: (id: string) =>
    request<{ items: MentionResolution[] }>(`/text-documents/${id}/mentions`, { skipAuthRedirect: true }),
  /**
   * Documents that mention this one. Ordered by source recency then id,
   * capped at 100 server-side. Only ever called once `get()` has confirmed
   * the caller can read the TARGET document (ruling: backlinks are not a
   * side channel around the read check) - `skipAuthRedirect` matches
   * `mentions` above for the same reason, not because this is reachable
   * without access.
   */
  backlinks: (id: string) =>
    request<{ items: BacklinkItem[] }>(`/text-documents/${id}/backlinks`, { skipAuthRedirect: true }),
  exportDocument: async (id: string, format: 'pdf' | 'html', signal?: AbortSignal) => {
    const response = await requestResponse(
      `/text-documents/${encodeURIComponent(id)}/export/${format}`,
      { skipAuthRedirect: true, cache: 'no-store', signal },
    );
    const header = response.headers.get('X-Document-Revision');
    const mime = format === 'pdf' ? 'application/pdf' : 'text/html';
    if (!header || !/^\d+$/.test(header) || response.headers.get('Content-Type')?.split(';')[0] !== mime) {
      throw new Error('Invalid document export');
    }
    const blob = await response.blob();
    if (!blob.size) throw new Error('Empty document export');
    return { blob, revision: Number(header) };
  },
  getMarkdown: (id: string) =>
    request<TextDocumentMarkdown>(`/text-documents/${encodeURIComponent(id)}/markdown`, { skipAuthRedirect: true }),
  putMarkdown: (id: string, payload: TextDocumentPutMarkdownBody) =>
    request<TextDocumentPutMarkdownResult>(`/text-documents/${encodeURIComponent(id)}/markdown`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};

export const accessRequests = {
  create: (payload: { resourceType: ResourceType | 'folder'; resourceId: string; requestedRole: 'read' | 'edit' }) =>
    request<any>('/access-requests', { method: 'POST', body: JSON.stringify(payload) }),
  incoming: () => request<any[]>('/access-requests/incoming'),
  resolve: (id: string, status: 'approved' | 'declined') =>
    request<any>(`/access-requests/${id}`, { method: 'PUT', body: JSON.stringify({ status }) }),
};

export const tags = {
  list: () => request<{ tags: ResourceTagSummary[] }>('/tags'),
  update: (name: string, payload: ResourceTag) =>
    request<{ tags: ResourceTagSummary[] }>(`/tags/${encodeURIComponent(name)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  delete: (name: string) =>
    request<{ tags: ResourceTagSummary[] }>(`/tags/${encodeURIComponent(name)}`, { method: 'DELETE' }),
};

export type ContactView = {
  id: string;
  email: string | null;
  /** The user's own label for the contact. */
  name: string | null;
  /** Name of the registered user with this address; null when nobody has signed up with it. */
  userName: string | null;
  /** Registered Q Space user id when resolved. */
  userId?: string | null;
  contactUserId?: string | null;
  handle?: string | null;
  telegramUsername?: string | null;
  createdAt: string;
};
export type ContactSuggestionReason = 'shared-by-me' | 'shared-with-me';
export type ContactSuggestion = {
  email: string | null;
  userName: string;
  userId?: string | null;
  handle?: string | null;
  telegramUsername?: string | null;
  reasons: ContactSuggestionReason[];
};
export type ContactResolveResult = HubResponse<'/api/contacts/resolve', 'get'>;
export type ContactCreatePayload = {
  email?: string;
  identifier?: string;
  userId?: string;
  name?: string | null;
};
export type ContactSuggestionTarget = string | { email?: string | null; userId?: string | null };

function normalizeSuggestionTarget(target: ContactSuggestionTarget): Record<string, string> {
  if (typeof target === 'string') return { email: target };
  const payload: Record<string, string> = {};
  if (target.userId) payload.userId = target.userId;
  if (target.email) payload.email = target.email;
  return payload;
}

export const contacts = {
  list: () => request<{ contacts: ContactView[] }>('/contacts'),
  create: (payload: ContactCreatePayload) =>
    request<{ contacts: ContactView[] }>('/contacts', { method: 'POST', body: JSON.stringify(payload) }),
  update: (id: string, payload: { email?: string; identifier?: string; name?: string | null }) =>
    request<{ contacts: ContactView[] }>(`/contacts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  delete: (id: string) =>
    request<{ contacts: ContactView[] }>(`/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  resolve: (q: string) =>
    request<ContactResolveResult>(`/contacts/resolve?q=${encodeURIComponent(q)}`),
  suggestions: () => request<{ suggestions: ContactSuggestion[] }>('/contacts/suggestions'),
  accept: (target: ContactSuggestionTarget) =>
    request<{ contacts: ContactView[] }>('/contacts/suggestions/accept', {
      method: 'POST',
      body: JSON.stringify(normalizeSuggestionTarget(target)),
    }),
  acceptSuggestion: (target: ContactSuggestionTarget) =>
    request<{ contacts: ContactView[] }>('/contacts/suggestions/accept', {
      method: 'POST',
      body: JSON.stringify(normalizeSuggestionTarget(target)),
    }),
  dismiss: (target: ContactSuggestionTarget) =>
    request<{ suggestions: ContactSuggestion[] }>('/contacts/suggestions/dismiss', {
      method: 'POST',
      body: JSON.stringify(normalizeSuggestionTarget(target)),
    }),
  dismissSuggestion: (target: ContactSuggestionTarget) =>
    request<{ suggestions: ContactSuggestion[] }>('/contacts/suggestions/dismiss', {
      method: 'POST',
      body: JSON.stringify(normalizeSuggestionTarget(target)),
    }),
};

export const oauthConsent = {
  account: () => request<HubResponse<'/api/auth/me', 'get'>>('/auth/me', { skipAuthRedirect: true }),
  get: (requestId: string) =>
    request<HubResponse<'/api/oauth/consent', 'get'>>(`/oauth/consent?requestId=${encodeURIComponent(requestId)}`, {
      skipAuthRedirect: true,
    }),
  decide: (input: HubBody<'/api/oauth/consent', 'post'>) =>
    request<HubResponse<'/api/oauth/consent', 'post'>>('/oauth/consent', {
      method: 'POST', body: JSON.stringify(input), skipAuthRedirect: true,
    }),
};

export type McpTokenAction = 'read' | 'edit' | 'create' | 'delete' | 'share';
export type McpTokenResourceType = 'canvas' | 'html-document' | 'text-document' | 'interactive-template';
export type McpTokenScopeInput =
  | { kind: 'all' }
  | { kind: 'limited'; folders: string[]; resources: { type: McpTokenResourceType; id: string }[] };
export type McpTokenPatch = {
  name?: string;
  actions?: McpTokenAction[];
  scope?: McpTokenScopeInput;
  extendByDays?: number;
  expectedExpiresAt?: string;
};
export type McpTokenRecord = {
  canEdit?: boolean;
  canExtend?: boolean;
  id: string;
  name: string;
  tokenPrefix: string;
  actions: McpTokenAction[];
  scope:
    | { kind: 'all' }
    | {
        kind: 'limited';
        folders: { id: string; name: string | null }[];
        resources: { type: McpTokenResourceType; id: string; title: string | null }[];
      };
  expiresAt: string;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
  status: 'active' | 'expired' | 'revoked';
};

/** Personal MCP tokens (qcv_…): actions, scope and a lifetime; see the /mcp page. */
export const mcpTokens = {
  list: () => request<{ tokens: McpTokenRecord[] }>('/mcp-tokens'),
  issue: (input: { name: string; actions: McpTokenAction[]; scope: McpTokenScopeInput; expiresInDays: number }) =>
    request<{ token: string; record: McpTokenRecord }>('/mcp-tokens', { method: 'POST', body: JSON.stringify(input) }),
  rename: (id: string, name: string) =>
    request<McpTokenRecord>(`/mcp-tokens/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  update: (id: string, patch: McpTokenPatch) =>
    request<McpTokenRecord>(`/mcp-tokens/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  revoke: (id: string) => request<McpTokenRecord>(`/mcp-tokens/${id}`, { method: 'DELETE' }),
};

export const recentResources = {
  list: (limit = 12) =>
    request<Array<{ id: string; resourceType: 'canvas' | 'html-document' | 'text-document' | 'interactive-template'; resourceId: string; updatedAt: string }>>(`/recent-resources?limit=${limit}`),
  markOpened: (resourceType: 'canvas' | 'html-document' | 'text-document' | 'interactive-template', resourceId: string) =>
    request<any>('/recent-resources', {
      method: 'POST',
      body: JSON.stringify({ resourceType, resourceId }),
      keepalive: true,
    }),
};

export async function uploadImage(file: File): Promise<{ key: string; url: string }> {
  validateImageUpload(file);
  const form = new FormData();
  form.append("file", file);
  const token = getAccessToken();
  const res = await fetch(`${API_BASE}/canvas/files`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  if (!res.ok) {
    let body: any = {};
    try { body = await res.json(); } catch { /* ignore */ }
    if (res.status === 413) {
      throw new ApiError(413, 'Файл слишком большой. Максимальный размер — 50 МБ.', body);
    }
    if (res.status === 415) {
      throw new ApiError(415, 'Неподдерживаемый формат файла. Можно загрузить PNG, JPG, WEBP или GIF.', body);
    }
    throw new ApiError(res.status, body?.message || `Upload failed (${res.status})`, body);
  }
  return res.json();
}

export type DriveResolvePathTargetKind =
  | 'root'
  | 'folder'
  | 'text_document'
  | 'canvas'
  | 'html'
  | 'template'
  | 'file'
  | null;

export interface DriveResolvePathBreadcrumb {
  id: string;
  name: string;
}

export interface DriveResolvePathCandidate {
  id: string;
  kind: string;
  name: string;
}

export interface DriveResolvePathResponse {
  found: boolean;
  namespace: string;
  targetKind: DriveResolvePathTargetKind;
  folderId: string | null;
  fileId: string | null;
  resourceId: string | null;
  slug: string | null;
  canonicalPath: string | null;
  breadcrumbs: DriveResolvePathBreadcrumb[];
  ambiguousCandidates?: DriveResolvePathCandidate[];
}

/**
 * Resolves a hierarchical Q Space URL path (`/home`, `/files/folder1/folder2`,
 * `/files/folder1/file.md`) via the Hub's path resolver endpoint.
 * Returns `null` cleanly when the Hub feature flag is disabled (HTTP 404).
 */
export async function resolveDrivePath(path: string): Promise<DriveResolvePathResponse | null> {
  const normalized = path.trim();
  if (!normalized) return null;
  try {
    return await request<DriveResolvePathResponse>(
      `/drive/resolve-path?path=${encodeURIComponent(normalized)}`,
      { skipAuthRedirect: true },
    );
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
      return null;
    }
    throw error;
  }
}
