import { request } from './client';
import type { HubBody, HubResponse } from './hub-types';

export type TelegramConfig = HubResponse<'/api/auth/telegram/config', 'get'>;

export const telegram = {
  config: () => request<TelegramConfig>('/auth/telegram/config', { skipAuthRedirect: true }),
  status: () => request<HubResponse<'/api/auth/telegram/status', 'get'>>('/auth/telegram/status'),
  login: (body: HubBody<'/api/auth/telegram/login', 'post'>) =>
    request<HubResponse<'/api/auth/telegram/login', 'post'>>('/auth/telegram/login', {
      method: 'POST', body: JSON.stringify(body), skipAuthRedirect: true,
    }),
  link: (body: HubBody<'/api/auth/telegram/link', 'post'>) =>
    request<HubResponse<'/api/auth/telegram/link', 'post'>>('/auth/telegram/link', {
      method: 'POST', body: JSON.stringify(body), skipAuthRedirect: true,
    }),
};
