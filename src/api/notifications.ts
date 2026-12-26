import { request } from './client';
import { resolveApiBase } from './hubOverride';
import type { HubBody, HubQuery, HubResponse, HubSchema } from './hub-types';

export type NotificationActor = HubSchema<'NotificationActorDto'>;
export type NotificationItem = HubSchema<'NotificationItemDto'>;
export type NotificationsListResponse = HubResponse<'/api/notifications', 'get'>;
export type NotificationMutationResponse = HubResponse<'/api/notifications/{id}/read', 'post'>;
export type NotificationsReadAllResponse = HubResponse<'/api/notifications/read-all', 'post'>;
export type NotificationActAction = HubBody<'/api/notifications/{id}/act', 'post'>['action'];
export type NotificationActRoleInput = 'read' | 'edit' | 'viewer' | 'contributor' | 'editor';
export type NotificationActBody = {
  action: NotificationActAction;
  albumIds?: string[];
  role?: NotificationActRoleInput;
};
export type RegisterPushDeviceBody = HubBody<'/api/notifications/devices', 'post'>;
export type PushDeviceResponse = HubResponse<'/api/notifications/devices', 'post'>;
export type UnregisterPushDeviceResponse = HubResponse<'/api/notifications/devices', 'delete'>;
export type TelegramLinkTokenResponse = HubResponse<'/api/notifications/telegram/link-token', 'post'>;
export type TelegramSettingsResponse = HubResponse<'/api/notifications/telegram/settings', 'patch'>;
export type UserHandleResponse = HubResponse<'/api/users/me/handle', 'get'>;

export type NotificationsListParams = HubQuery<'/api/notifications', 'get'>;

function normalizeActRole(role?: NotificationActRoleInput): 'read' | 'edit' | undefined {
  if (!role) return undefined;
  if (role === 'read' || role === 'viewer') return 'read';
  return 'edit';
}

export function buildNotificationsStreamUrl(jwt: string): string {
  const base = resolveApiBase().replace(/\/+$/, '');
  return `${base}/notifications/stream?token=${encodeURIComponent(jwt)}`;
}

export const notificationsApi = {
  list: (params?: NotificationsListParams) => {
    const query = new URLSearchParams();
    if (params?.unreadOnly !== undefined) query.set('unreadOnly', String(params.unreadOnly));
    if (params?.limit !== undefined) query.set('limit', String(params.limit));
    const qs = query.toString();
    return request<NotificationsListResponse>(`/notifications${qs ? `?${qs}` : ''}`);
  },

  markRead: (id: string) =>
    request<NotificationMutationResponse>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    }),

  markAllRead: () =>
    request<NotificationsReadAllResponse>('/notifications/read-all', {
      method: 'POST',
    }),

  act: (id: string, body: NotificationActBody) => {
    const payload: HubBody<'/api/notifications/{id}/act', 'post'> = {
      action: body.action,
      ...(body.albumIds !== undefined ? { albumIds: body.albumIds } : {}),
      ...(body.role !== undefined ? { role: normalizeActRole(body.role) } : {}),
    };
    return request<NotificationMutationResponse>(`/notifications/${encodeURIComponent(id)}/act`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  registerDevice: (body: RegisterPushDeviceBody) =>
    request<PushDeviceResponse>('/notifications/devices', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  unregisterDevice: (token: string, platform: 'android' | 'ios' | 'web' = 'android') => {
    const payload: HubBody<'/api/notifications/devices', 'delete'> = { token, platform };
    return request<UnregisterPushDeviceResponse>('/notifications/devices', {
      method: 'DELETE',
      body: JSON.stringify(payload),
    });
  },

  createTelegramLinkToken: () =>
    request<TelegramLinkTokenResponse>('/notifications/telegram/link-token', {
      method: 'POST',
    }),

  updateTelegramSettings: (body: { enabled: boolean; unlink?: boolean }) => {
    const payload: HubBody<'/api/notifications/telegram/settings', 'patch'> = {
      enabled: body.enabled,
      unlink: body.unlink ?? false,
    };
    return request<TelegramSettingsResponse>('/notifications/telegram/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getMyHandle: () => request<UserHandleResponse>('/users/me/handle'),

  updateMyHandle: (handle: string | null) => {
    const payload: HubBody<'/api/users/me/handle', 'put'> = { handle };
    return request<UserHandleResponse>('/users/me/handle', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
};
