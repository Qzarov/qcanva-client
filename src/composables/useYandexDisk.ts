import { computed, ref } from 'vue';
import * as clientApi from '../api/client';
import { isYandexReconnectError, yandexDisk, type YandexStatus } from '../api/yandexDisk';
import { clearYandexMediaCache } from './useYandexMediaCache';

export const YANDEX_CONNECTED_STORAGE_KEY = 'qspace:yandexConnected';

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function readLastKnownYandexConnected(): boolean | null {
  const raw = getStorage()?.getItem(YANDEX_CONNECTED_STORAGE_KEY);
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return null;
}

function writeLastKnownYandexConnected(connected: boolean): void {
  try {
    getStorage()?.setItem(YANDEX_CONNECTED_STORAGE_KEY, connected ? '1' : '0');
  } catch {
    // Ignore storage quota/privacy errors
  }
}

function clearLastKnownYandexConnected(): void {
  try {
    getStorage()?.removeItem(YANDEX_CONNECTED_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * One status of the Yandex Disk connection for the whole app: the sidebar's
 * Spaces block and the Yandex section read the same ref.
 */
const status = ref<YandexStatus | null>(null);
const settled = ref(false);
const statusSettled = computed(() => status.value !== null || settled.value);
let loading: Promise<YandexStatus | null> | null = null;

async function load(force = false): Promise<YandexStatus | null> {
  if (!clientApi.isAuthenticated()) {
    status.value = null;
    settled.value = true;
    return null;
  }
  if (loading && !force) return loading;
  if (status.value && !force) {
    settled.value = true;
    return status.value;
  }
  // Through a resolved promise: a call that throws right away is caught below too.
  loading = Promise.resolve()
    .then(() => yandexDisk.status())
    .then((value) => {
      status.value = value;
      settled.value = true;
      writeLastKnownYandexConnected(Boolean(value?.connected));
      return value;
    })
    // An older hub without the integration: the space is just not there.
    .catch(() => {
      const fallback: YandexStatus = { enabled: false, connected: false, reconnectRequired: false, login: null, displayName: null };
      status.value = fallback;
      settled.value = true;
      writeLastKnownYandexConnected(false);
      return fallback;
    })
    .finally(() => { loading = null; });
  return loading;
}

/** A call failed with "connect again": reflect it without asking the hub. */
function noteError(error: unknown) {
  if (!isYandexReconnectError(error) || !status.value) return;
  const wasConnected = status.value.connected;
  status.value = { ...status.value, connected: false, reconnectRequired: (error as any)?.body?.code === 'yandex_reconnect_required' };
  writeLastKnownYandexConnected(false);
  if (wasConnected) {
    void clearYandexMediaCache();
  }
}

export function useYandexDisk() {
  return { status, settled: statusSettled, load, noteError, readLastKnownConnected: readLastKnownYandexConnected };
}

/** Tests only. */
export function resetYandexDiskStatus() {
  status.value = null;
  settled.value = false;
  loading = null;
}

if ('onAuthCleared' in clientApi && typeof clientApi.onAuthCleared === 'function') {
  clientApi.onAuthCleared(() => {
    status.value = null;
    settled.value = false;
    loading = null;
    clearLastKnownYandexConnected();
  });
}
