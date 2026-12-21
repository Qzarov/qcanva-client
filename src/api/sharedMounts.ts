import { request } from './client';
import type { HubBody, HubResponse, HubSchema } from './hub-types';

/**
 * «Добавить к себе» (`T-041`, sub-wave 2A): live references to someone else's objects
 * («Поделились со мной» + the user's own albums), never a copy. Only called when
 * `isSharedMountsEnabled()` (`src/sharing/sharedMountsFlag.ts`).
 */

export type IncomingShareItem = HubSchema<'IncomingShareItemDto'>;
export type IncomingSharesResponse = HubResponse<'/api/shares/incoming', 'get'>;
export type ShareViewerState = HubResponse<'/api/shares/save-state', 'get'>;
export type MountSaveResult = HubResponse<'/api/shares/mounts', 'post'>;
export type MountAlbumsResult = HubResponse<'/api/shares/mounts/{mountId}/albums', 'put'>;
export type CreateMountBody = Partial<HubBody<'/api/shares/mounts', 'post'>>;
export type MountTokenBody = Partial<HubBody<'/api/s/{token}/mount', 'post'>>;
export type UpdateMountAlbumsBody = Partial<HubBody<'/api/shares/mounts/{mountId}/albums', 'put'>>;
export type ShareTargetKind = ShareViewerStateQuery['targetType'];
type ShareViewerStateQuery = { targetType: IncomingShareItem['targetType']; targetId: string };

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const sharedMountsApi = {
  /** «Поделились со мной»: live grants plus saved links, with the user's albums per item. */
  incoming: () => request<IncomingSharesResponse>('/shares/incoming'),

  /** Saved state for a non-owner on a direct route (`/docs/:id`, `/templates/:id`, ...). */
  saveState: (query: ShareViewerStateQuery) => {
    const search = new URLSearchParams({ targetType: query.targetType, targetId: query.targetId });
    return request<ShareViewerState>(`/shares/save-state?${search.toString()}`);
  },

  /** Save by token (`/w/:token` with `channel: 'wishlist_public'`) or by an account grant. */
  create: (body: CreateMountBody) => request<MountSaveResult>('/shares/mounts', json('POST', body)),

  /** Save a `/s/:token` link; the share session cookie unlocks password links. */
  mountToken: (token: string, body: MountTokenBody = {} as MountTokenBody) =>
    request<MountSaveResult>(`/s/${encodeURIComponent(token)}/mount`, {
      ...json('POST', body),
      credentials: 'include',
    }),

  /** Toggle «Поделились со мной» and album membership on a saved mount. */
  updateAlbums: (mountId: string, body: UpdateMountAlbumsBody) =>
    request<MountAlbumsResult>(`/shares/mounts/${encodeURIComponent(mountId)}/albums`, json('PUT', body)),

  remove: (mountId: string) =>
    request<void>(`/shares/mounts/${encodeURIComponent(mountId)}`, json('DELETE')),
};
