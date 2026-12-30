import { ref, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { getAccessToken, isPasswordAccess, onAuthCleared } from '../api/client';
import { resolveApiBase } from '../api/hubOverride';
import {
  buildNotificationsStreamUrl,
  notificationsApi,
  type NotificationActBody,
  type NotificationItem,
} from '../api/notifications';
import { buildResourcePath } from '../navigation/resourceUrls';
import { sanitizeInternalRoute } from './handleDisplay';
import { isNotificationsAndHandlesEnabled } from './notificationsFlag';
import {
  clearNativeNotificationSession,
  consumeNativeLaunchNotification,
  onNativeNotificationActed,
  onNativeNotificationOpen,
  syncNativeNotificationSession,
} from './qspaceNotificationsNative';

const items: Ref<NotificationItem[]> = ref([]);
const unreadCount = ref(0);
const loading = ref(false);
const connected = ref(false);

const incomingListeners = new Set<() => void>();
const accessListeners = new Set<() => void>();

let eventSource: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let activeToken: string | null = null;
let started = false;
let registeredPushToken: string | null = null;
let nativeOpenUnsub: (() => void) | null = null;
let nativeActedUnsub: (() => void) | null = null;
let activeRouter: Router | null = null;
let authClearHookInstalled = false;

const MAX_ITEMS = 60;
const RECONNECT_BASE_MS = 1500;
const RECONNECT_MAX_MS = 30_000;

export function onIncomingMutated(cb: () => void): () => void {
  incomingListeners.add(cb);
  return () => {
    incomingListeners.delete(cb);
  };
}

function callAll(listeners: Set<() => void>): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Keep other subscribers running.
    }
  }
}

export function notifyIncomingMutated(): void {
  callAll(incomingListeners);
}

/** The hub says this person can open less than before: whatever is open re-checks itself. */
export function onAccessChanged(cb: () => void): () => void {
  accessListeners.add(cb);
  return () => {
    accessListeners.delete(cb);
  };
}

export function isRegularAuthenticatedSession(): boolean {
  const token = getAccessToken();
  return Boolean(token && !isPasswordAccess());
}

export function resolveNotificationRoute(item: NotificationItem): string {
  const payload = item.payload ?? {};
  const openUrl = typeof payload.openUrl === 'string' ? sanitizeInternalRoute(payload.openUrl) : null;
  if (openUrl) return openUrl;
  const targetType = item.targetType ?? (typeof payload.targetType === 'string' ? payload.targetType : null);
  const targetId = item.targetId ?? (typeof payload.targetId === 'string' ? payload.targetId : null);
  if (targetType && targetId) {
    const resourcePath = sanitizeInternalRoute(buildResourcePath(targetType, targetId));
    if (resourcePath) return resourcePath;
    if (targetType === 'folder') return `/dashboard?folder=${encodeURIComponent(targetId)}`;
    if (targetType === 'file') return `/dashboard?file=${encodeURIComponent(targetId)}`;
    if (targetType === 'space') return `/dashboard?album=${encodeURIComponent(targetId)}`;
  }
  if (item.kind === 'access_request_created') return '/home';
  return '/shared';
}

function upsertNotification(next: NotificationItem): void {
  const idx = items.value.findIndex((entry) => entry.id === next.id);
  if (idx >= 0) {
    const copy = [...items.value];
    copy[idx] = next;
    items.value = copy;
  } else {
    items.value = [next, ...items.value].slice(0, MAX_ITEMS);
  }
}

function isIncomingKind(kind?: string | null): boolean {
  return kind === 'share_invite' || kind === 'access_request_created' || kind === 'access_request_resolved';
}

function parseEventData<T>(event: Event): T | null {
  const raw = (event as MessageEvent<string>).data;
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function closeStream(): void {
  clearReconnectTimer();
  if (eventSource) {
    try {
      eventSource.close();
    } catch {
      // ignore close errors
    }
    eventSource = null;
  }
  connected.value = false;
}

function scheduleReconnect(): void {
  clearReconnectTimer();
  if (!started || !isNotificationsAndHandlesEnabled() || !isRegularAuthenticatedSession()) return;
  const token = getAccessToken();
  if (!token) return;
  const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * Math.pow(2, reconnectAttempt));
  reconnectAttempt = Math.min(reconnectAttempt + 1, 6);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!started || !isRegularAuthenticatedSession()) return;
    openStream(getAccessToken() ?? token);
  }, delay);
}

function openStream(token: string): void {
  closeStream();
  if (typeof EventSource === 'undefined') return;
  const url = buildNotificationsStreamUrl(token);
  const es = new EventSource(url);
  eventSource = es;

  es.onopen = () => {
    if (eventSource !== es) return;
    connected.value = true;
    reconnectAttempt = 0;
  };

  es.addEventListener('snapshot', (event) => {
    if (eventSource !== es) return;
    const data = parseEventData<{ items?: NotificationItem[]; unreadCount?: number }>(event);
    if (!data) return;
    if (Array.isArray(data.items)) items.value = data.items.slice(0, MAX_ITEMS);
    if (typeof data.unreadCount === 'number') unreadCount.value = data.unreadCount;
    connected.value = true;
    reconnectAttempt = 0;
  });

  es.addEventListener('notification', (event) => {
    if (eventSource !== es) return;
    const data = parseEventData<{ notification?: NotificationItem; unreadCount?: number } & Partial<NotificationItem>>(event);
    if (!data) return;
    const notif = data.notification ?? (data.id ? (data as NotificationItem) : null);
    if (notif) {
      upsertNotification(notif);
      if (isIncomingKind(notif.kind)) notifyIncomingMutated();
    }
    if (typeof data.unreadCount === 'number') {
      unreadCount.value = data.unreadCount;
    } else if (notif && !notif.readAt) {
      unreadCount.value += 1;
    }
  });

  es.addEventListener('notification.updated', (event) => {
    if (eventSource !== es) return;
    const data = parseEventData<{ notification?: NotificationItem; unreadCount?: number } & Partial<NotificationItem>>(event);
    if (!data) return;
    const notif = data.notification ?? (data.id ? (data as NotificationItem) : null);
    if (notif) {
      upsertNotification(notif);
      if (isIncomingKind(notif.kind)) notifyIncomingMutated();
    }
    if (typeof data.unreadCount === 'number') {
      unreadCount.value = data.unreadCount;
    }
  });

  es.addEventListener('access.changed', (event) => {
    if (eventSource !== es) return;
    const data = parseEventData<{ refreshOnly?: boolean }>(event);
    // An owner needs updated lists, but has not lost the page they are editing.
    if (data?.refreshOnly !== true) callAll(accessListeners);
    notifyIncomingMutated();
  });

  es.onerror = () => {
    if (eventSource !== es) return;
    closeStream();
    scheduleReconnect();
  };
}

async function syncNativeBridge(token: string): Promise<void> {
  try {
    const hubUrl = resolveApiBase();
    const status = await syncNativeNotificationSession({ hubUrl, token, enabled: true });
    if (status?.supported && status.fcmToken && status.fcmToken !== registeredPushToken) {
      registeredPushToken = status.fcmToken;
      await notificationsApi.registerDevice({ token: status.fcmToken, platform: 'android' }).catch(() => {
        registeredPushToken = null;
      });
    }
  } catch {
    // Web / unsupported platform: ignore silently.
  }

  try {
    const launch = await consumeNativeLaunchNotification();
    const safeLaunchRoute = sanitizeInternalRoute(launch?.route);
    if (safeLaunchRoute && activeRouter) {
      void activeRouter.push(safeLaunchRoute);
    }
  } catch {
    // Ignore when native launch bridge is unavailable.
  }

  if (!nativeOpenUnsub) {
    try {
      nativeOpenUnsub = onNativeNotificationOpen((payload) => {
        const safeOpenRoute = sanitizeInternalRoute(payload?.route);
        if (safeOpenRoute && activeRouter) {
          void activeRouter.push(safeOpenRoute);
        }
        if (payload?.notificationId) {
          void markRead(payload.notificationId).catch(() => undefined);
        }
      });
    } catch {
      nativeOpenUnsub = null;
    }
  }

  if (!nativeActedUnsub) {
    try {
      nativeActedUnsub = onNativeNotificationActed(() => {
        void refresh();
        notifyIncomingMutated();
      });
    } catch {
      nativeActedUnsub = null;
    }
  }
}

async function refresh(): Promise<void> {
  if (!isNotificationsAndHandlesEnabled() || !isRegularAuthenticatedSession()) return;
  loading.value = true;
  try {
    const res = await notificationsApi.list({ limit: 40 });
    items.value = res.items.slice(0, MAX_ITEMS);
    unreadCount.value = res.unreadCount;
  } catch {
    // Preserve previous state on transient network errors.
  } finally {
    loading.value = false;
  }
}

async function markRead(id: string): Promise<void> {
  const res = await notificationsApi.markRead(id);
  upsertNotification(res.notification);
  unreadCount.value = res.unreadCount;
}

async function markAllRead(): Promise<void> {
  const res = await notificationsApi.markAllRead();
  const now = new Date().toISOString();
  items.value = items.value.map((entry) => (entry.readAt ? entry : { ...entry, readAt: now }));
  unreadCount.value = res.unreadCount;
}

async function act(id: string, body: NotificationActBody): Promise<NotificationItem> {
  const res = await notificationsApi.act(id, body);
  upsertNotification(res.notification);
  unreadCount.value = res.unreadCount;
  notifyIncomingMutated();
  return res.notification;
}

function stop(clearNative = false): void {
  started = false;
  activeToken = null;
  reconnectAttempt = 0;
  closeStream();
  if (nativeOpenUnsub) {
    nativeOpenUnsub();
    nativeOpenUnsub = null;
  }
  if (nativeActedUnsub) {
    nativeActedUnsub();
    nativeActedUnsub = null;
  }
  if (clearNative) {
    const tokenToRemove = registeredPushToken;
    registeredPushToken = null;
    if (tokenToRemove) {
      void notificationsApi.unregisterDevice(tokenToRemove, 'android').catch(() => undefined);
    }
    void clearNativeNotificationSession().catch(() => undefined);
  }
  items.value = [];
  unreadCount.value = 0;
  loading.value = false;
}

function ensureStarted(router?: Router): void {
  if (router) activeRouter = router;
  if (!authClearHookInstalled) {
    authClearHookInstalled = true;
    onAuthCleared(() => {
      stop(true);
    });
  }
  if (!isNotificationsAndHandlesEnabled() || !isRegularAuthenticatedSession()) {
    if (started) stop(false);
    return;
  }
  const token = getAccessToken();
  if (!token) return;
  if (started && activeToken === token) return;
  started = true;
  activeToken = token;
  reconnectAttempt = 0;
  void refresh();
  openStream(token);
  void syncNativeBridge(token);
}

/** Tests only: reset module singleton state cleanly. */
export function resetNotificationsState(): void {
  stop(false);
  registeredPushToken = null;
  activeRouter = null;
  incomingListeners.clear();
  accessListeners.clear();
}

export function useNotifications(router?: Router) {
  if (router) activeRouter = router;
  return {
    items,
    unreadCount,
    loading,
    connected,
    ensureStarted,
    refresh,
    markRead,
    markAllRead,
    act,
    stop,
    onIncomingMutated,
    notifyIncomingMutated,
  };
}
