import { beforeEach, describe, expect, it, vi } from 'vitest';

const isNativePlatform = vi.hoisted(() => vi.fn(() => false));
const listeners = vi.hoisted(() => new Map<string, Set<(payload: any) => void>>());
const removeSpies = vi.hoisted(() => [] as ReturnType<typeof vi.fn>[]);

const plugin = vi.hoisted(() => ({
  syncSession: vi.fn(async () => ({
    supported: true,
    permission: 'granted',
    fcmToken: 'fcm-token-123',
  })),
  clearSession: vi.fn(async () => ({ cleared: true })),
  consumeLaunchTarget: vi.fn(async () => ({
    notificationId: '11111111-2222-3333-4444-555555555555',
    route: '/shared',
  })),
  addListener: vi.fn(async (eventName: string, listener: (payload: any) => void) => {
    let bucket = listeners.get(eventName);
    if (!bucket) {
      bucket = new Set();
      listeners.set(eventName, bucket);
    }
    bucket.add(listener);
    const remove = vi.fn(async () => {
      bucket?.delete(listener);
    });
    removeSpies.push(remove);
    return { remove };
  }),
}));

const registerPluginMock = vi.hoisted(() => vi.fn(() => plugin));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform },
  registerPlugin: registerPluginMock,
}));

import {
  clearNativeNotificationSession,
  consumeNativeLaunchNotification,
  onNativeNotificationActed,
  onNativeNotificationOpen,
  syncNativeNotificationSession,
} from './qspaceNotificationsNative';

async function flushMicrotasks() {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  removeSpies.length = 0;
  isNativePlatform.mockReturnValue(false);
});

describe('qspaceNotificationsNative', () => {
  it('is a graceful no-op on web without calling native plugin', async () => {
    await expect(
      syncNativeNotificationSession({
        hubUrl: 'https://qcanva.qzarov.pro',
        token: 'jwt',
        enabled: true,
        requestPermission: true,
      }),
    ).resolves.toEqual({
      supported: false,
      permission: 'denied',
      fcmToken: null,
    });

    await expect(clearNativeNotificationSession()).resolves.toBeUndefined();
    await expect(consumeNativeLaunchNotification()).resolves.toEqual({
      notificationId: null,
      route: null,
    });

    const offOpen = onNativeNotificationOpen(vi.fn());
    const offActed = onNativeNotificationActed(vi.fn());
    offOpen();
    offActed();

    expect(registerPluginMock).not.toHaveBeenCalled();
    expect(plugin.syncSession).not.toHaveBeenCalled();
    expect(plugin.clearSession).not.toHaveBeenCalled();
    expect(plugin.consumeLaunchTarget).not.toHaveBeenCalled();
    expect(plugin.addListener).not.toHaveBeenCalled();
  });

  it('forwards session sync, clear, and launch target consumption on native platform', async () => {
    isNativePlatform.mockReturnValue(true);

    const synced = await syncNativeNotificationSession({
      hubUrl: 'https://qcanva.qzarov.pro',
      token: 'jwt-abc',
      enabled: true,
      requestPermission: true,
    });
    expect(synced).toEqual({
      supported: true,
      permission: 'granted',
      fcmToken: 'fcm-token-123',
    });
    expect(plugin.syncSession).toHaveBeenCalledWith({
      hubUrl: 'https://qcanva.qzarov.pro',
      token: 'jwt-abc',
      enabled: true,
      requestPermission: true,
    });

    const target = await consumeNativeLaunchNotification();
    expect(target).toEqual({
      notificationId: '11111111-2222-3333-4444-555555555555',
      route: '/shared',
    });

    await clearNativeNotificationSession();
    expect(plugin.clearSession).toHaveBeenCalledTimes(1);
  });

  it('never throws if native plugin calls reject', async () => {
    isNativePlatform.mockReturnValue(true);
    plugin.syncSession.mockRejectedValueOnce(new Error('bridge error'));
    plugin.clearSession.mockRejectedValueOnce(new Error('bridge error'));
    plugin.consumeLaunchTarget.mockRejectedValueOnce(new Error('bridge error'));

    await expect(
      syncNativeNotificationSession({ hubUrl: 'https://hub.test', token: 't', enabled: true }),
    ).resolves.toEqual({ supported: false, permission: 'denied', fcmToken: null });
    await expect(clearNativeNotificationSession()).resolves.toBeUndefined();
    await expect(consumeNativeLaunchNotification()).resolves.toEqual({
      notificationId: null,
      route: null,
    });
  });

  it('delivers notificationOpen and notificationActed events and unsubscribes cleanly', async () => {
    isNativePlatform.mockReturnValue(true);

    const onOpen = vi.fn();
    const onActed = vi.fn();
    const offOpen = onNativeNotificationOpen(onOpen);
    const offActed = onNativeNotificationActed(onActed);

    await flushMicrotasks();

    listeners.get('notificationOpen')?.forEach((fn) =>
      fn({ notificationId: '11111111-2222-3333-4444-555555555555', route: '/shared' }),
    );
    // Unsafe external or protocol-relative routes fall back to /home
    listeners.get('notificationOpen')?.forEach((fn) =>
      fn({ notificationId: '', route: 'https://evil.example' }),
    );
    listeners.get('notificationOpen')?.forEach((fn) =>
      fn({ notificationId: '', route: '//evil.example' }),
    );
    listeners.get('notificationOpen')?.forEach((fn) =>
      fn({ notificationId: '', route: '/\\evil.example' }),
    );

    expect(onOpen).toHaveBeenNthCalledWith(1, {
      notificationId: '11111111-2222-3333-4444-555555555555',
      route: '/shared',
    });
    expect(onOpen).toHaveBeenNthCalledWith(2, {
      notificationId: null,
      route: '/home',
    });
    expect(onOpen).toHaveBeenNthCalledWith(3, {
      notificationId: null,
      route: '/home',
    });
    expect(onOpen).toHaveBeenNthCalledWith(4, {
      notificationId: null,
      route: '/home',
    });

    listeners.get('notificationActed')?.forEach((fn) =>
      fn({ notificationId: '11111111-2222-3333-4444-555555555555', action: 'accept' }),
    );
    // Incomplete payload is ignored
    listeners.get('notificationActed')?.forEach((fn) => fn({ notificationId: '', action: 'accept' }));

    expect(onActed).toHaveBeenCalledTimes(1);
    expect(onActed).toHaveBeenCalledWith({
      notificationId: '11111111-2222-3333-4444-555555555555',
      action: 'accept',
    });

    offOpen();
    offActed();
    await flushMicrotasks();

    expect(removeSpies).toHaveLength(2);
    expect(removeSpies[0]).toHaveBeenCalledTimes(1);
    expect(removeSpies[1]).toHaveBeenCalledTimes(1);
  });

  it('removes listener immediately if disposed before addListener resolves', async () => {
    isNativePlatform.mockReturnValue(true);

    const onOpen = vi.fn();
    const offOpen = onNativeNotificationOpen(onOpen);
    // Dispose synchronously before addListener promise resolves
    offOpen();
    await flushMicrotasks();

    expect(removeSpies).toHaveLength(1);
    expect(removeSpies[0]).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });
});
