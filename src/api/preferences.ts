import { request } from './client';

export async function getPreference<T>(key: string): Promise<T | null> {
  const res = await request<{ value: T | null }>(`/me/preferences/${encodeURIComponent(key)}`, {
    skipAuthRedirect: true,
  });
  return res.value ?? null;
}

export function putPreference(key: string, value: unknown): Promise<void> {
  return request<void>(`/me/preferences/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ value }),
    keepalive: true,
    skipAuthRedirect: true,
  });
}
