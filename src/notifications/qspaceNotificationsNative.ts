import * as CapacitorCore from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

export interface NativeNotificationSessionOptions {
  hubUrl: string;
  token: string;
  enabled: boolean;
  requestPermission?: boolean;
}

export interface NativeNotificationSessionResult {
  supported: boolean;
  permission: string;
  fcmToken: string | null;
}

export interface NativeLaunchNotification {
  notificationId: string | null;
  route: string | null;
}

export interface NativeNotificationOpenPayload {
  notificationId: string | null;
  route: string;
}

export interface NativeNotificationActedPayload {
  notificationId: string;
  action: string;
}

interface QSpaceNotificationsPluginInterface {
  syncSession(options: NativeNotificationSessionOptions): Promise<{
    supported?: boolean;
    permission?: string;
    fcmToken?: string | null;
  }>;
  clearSession(): Promise<{ cleared?: boolean }>;
  consumeLaunchTarget(): Promise<{
    notificationId?: string | null;
    route?: string | null;
  }>;
  addListener(
    eventName: 'notificationOpen',
    listener: (payload: { notificationId?: string | null; route?: string | null }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'notificationActed',
    listener: (payload: { notificationId?: string; action?: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'fcmTokenUpdated',
    listener: (payload: { fcmToken?: string | null }) => void,
  ): Promise<PluginListenerHandle>;
}

let cachedPlugin: QSpaceNotificationsPluginInterface | null = null;

function isNativeSupported(): boolean {
  try {
    return typeof CapacitorCore.Capacitor?.isNativePlatform === 'function'
      ? CapacitorCore.Capacitor.isNativePlatform()
      : false;
  } catch {
    return false;
  }
}

function getNativePlugin(): QSpaceNotificationsPluginInterface | null {
  if (!isNativeSupported()) return null;
  if (cachedPlugin) return cachedPlugin;
  try {
    if (typeof CapacitorCore.registerPlugin !== 'function') return null;
    cachedPlugin = CapacitorCore.registerPlugin<QSpaceNotificationsPluginInterface>('QSpaceNotifications');
    return cachedPlugin;
  } catch {
    return null;
  }
}

function sanitizeInternalRoute(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\/(?![/\\])/.test(trimmed)) return null;
  if (trimmed.includes('\r') || trimmed.includes('\n')) return null;
  return trimmed;
}

const UNSUPPORTED_SESSION: NativeNotificationSessionResult = {
  supported: false,
  permission: 'denied',
  fcmToken: null,
};

export async function syncNativeNotificationSession(
  opts: NativeNotificationSessionOptions,
): Promise<NativeNotificationSessionResult> {
  const plugin = getNativePlugin();
  if (!plugin) {
    return { ...UNSUPPORTED_SESSION };
  }
  try {
    const res = await plugin.syncSession({
      hubUrl: opts.hubUrl,
      token: opts.token,
      enabled: opts.enabled,
      requestPermission: opts.requestPermission,
    });
    return {
      supported: Boolean(res?.supported),
      permission: typeof res?.permission === 'string' && res.permission.length > 0 ? res.permission : 'denied',
      fcmToken: typeof res?.fcmToken === 'string' && res.fcmToken.length > 0 ? res.fcmToken : null,
    };
  } catch {
    return { ...UNSUPPORTED_SESSION };
  }
}

export async function clearNativeNotificationSession(): Promise<void> {
  const plugin = getNativePlugin();
  if (!plugin) return;
  try {
    await plugin.clearSession();
  } catch {
    // Graceful no-op on plugin errors.
  }
}

export async function consumeNativeLaunchNotification(): Promise<NativeLaunchNotification> {
  const plugin = getNativePlugin();
  if (!plugin) {
    return { notificationId: null, route: null };
  }
  try {
    const res = await plugin.consumeLaunchTarget();
    const notificationId =
      typeof res?.notificationId === 'string' && res.notificationId.length > 0 ? res.notificationId : null;
    const route = sanitizeInternalRoute(res?.route);
    return { notificationId, route };
  } catch {
    return { notificationId: null, route: null };
  }
}

export function onNativeNotificationOpen(
  cb: (payload: NativeNotificationOpenPayload) => void,
): () => void {
  const plugin = getNativePlugin();
  if (!plugin) {
    return () => {};
  }
  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  void plugin
    .addListener('notificationOpen', (raw) => {
      if (disposed) return;
      const notificationId =
        typeof raw?.notificationId === 'string' && raw.notificationId.length > 0 ? raw.notificationId : null;
      const route = sanitizeInternalRoute(raw?.route) ?? '/home';
      cb({ notificationId, route });
    })
    .then((resolved) => {
      if (disposed) {
        void resolved.remove().catch(() => {});
      } else {
        handle = resolved;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    const current = handle;
    handle = null;
    if (current) {
      void current.remove().catch(() => {});
    }
  };
}

export function onNativeNotificationActed(
  cb: (payload: NativeNotificationActedPayload) => void,
): () => void {
  const plugin = getNativePlugin();
  if (!plugin) {
    return () => {};
  }
  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  void plugin
    .addListener('notificationActed', (raw) => {
      if (disposed) return;
      const notificationId = typeof raw?.notificationId === 'string' ? raw.notificationId.trim() : '';
      const action = typeof raw?.action === 'string' ? raw.action.trim() : '';
      if (!notificationId || !action) return;
      cb({ notificationId, action });
    })
    .then((resolved) => {
      if (disposed) {
        void resolved.remove().catch(() => {});
      } else {
        handle = resolved;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    const current = handle;
    handle = null;
    if (current) {
      void current.remove().catch(() => {});
    }
  };
}
