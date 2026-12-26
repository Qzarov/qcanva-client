import type { StorageQuota } from './useStorageControl';

type Translate = (key: 'qcHubUsed' | 'qcQuotaUsed' | 'qcTotalAllDevices') => string;

/** The quota line. With the bytes quota on it names the place («на Q Hub»); on an old hub it is the old line, word for word. */
export function quotaUsedText(quota: StorageQuota, t: Translate, format: (bytes: number) => string): string {
  return t(quota.onHub ? 'qcHubUsed' : 'qcQuotaUsed')
    .replace('{used}', format(quota.hubBytes))
    .replace('{limit}', format(quota.limitBytes));
}

/** The second line; only when the hub reported a number (an old hub does not). */
export function quotaTotalText(quota: StorageQuota, t: Translate, format: (bytes: number) => string): string | null {
  return typeof quota.totalBytes === 'number' ? t('qcTotalAllDevices').replace('{size}', format(quota.totalBytes)) : null;
}
