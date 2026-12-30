// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Router } from 'vue-router';

const {
  flagMock,
  listMock,
  markReadMock,
  markAllReadMock,
  actMock,
  registerDeviceMock,
  unregisterDeviceMock,
  syncNativeMock,
  clearNativeMock,
  consumeLaunchMock,
  onOpenMock,
  onActedMock,
} = vi.hoisted(() => ({
  flagMock: vi.fn(),
  listMock: vi.fn(),
  markReadMock: vi.fn(),
  markAllReadMock: vi.fn(),
  actMock: vi.fn(),
  registerDeviceMock: vi.fn(),
  unregisterDeviceMock: vi.fn(),
  syncNativeMock: vi.fn(),
  clearNativeMock: vi.fn(),
  consumeLaunchMock: vi.fn(),
  onOpenMock: vi.fn(),
  onActedMock: vi.fn(),
}));

vi.mock('./notificationsFlag', () => ({
  isNotificationsAndHandlesEnabled: flagMock,
}));

vi.mock('../api/notifications', () => ({
  buildNotificationsStreamUrl: (jwt: string) => `http://hub.local/api/notifications/stream?token=${encodeURIComponent(jwt)}`,
  notificationsApi: {
    list: listMock,
    markRead: markReadMock,
    markAllRead: markAllReadMock,
    act: actMock,
    registerDevice: registerDeviceMock,
    unregisterDevice: unregisterDeviceMock,
  },
}));

vi.mock('./qspaceNotificationsNative', () => ({
  syncNativeNotificationSession: syncNativeMock,
  clearNativeNotificationSession: clearNativeMock,
  consumeNativeLaunchNotification: consumeLaunchMock,
  onNativeNotificationOpen: onOpenMock,
  onNativeNotificationActed: onActedMock,
}));

import { clearToken, setToken } from '../api/client';
import {
  onAccessChanged,
  onIncomingMutated,
  resetNotificationsState,
  resolveNotificationRoute,
  useNotifications,
} from './useNotifications';
import type { NotificationItem } from '../api/notifications';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  url: string;
  closed = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  listeners = new Map<string, Array<(ev: Event) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, fn: (ev: Event) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  emit(type: string, data: unknown) {
    const ev = { data: JSON.stringify(data) } as unknown as Event;
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }

  close() {
    this.closed = true;
  }
}

function makeItem(over: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: 'n-1',
    kind: 'share_invite',
    actionState: 'pending',
    title: 'Space «Поездка»',
    payload: { openUrl: '/shared' },
    readAt: null,
    targetId: 'sp-1',
    targetType: 'space',
    createdAt: '2026-12-21T10:00:00Z',
    updatedAt: '2026-12-21T10:00:00Z',
    actor: { id: 'u-2', name: 'Аля', handle: 'alya', isContact: false, telegramUsername: null },
    ...over,
  };
}

const origEventSource = globalThis.EventSource;

beforeEach(() => {
  localStorage.clear();
  resetNotificationsState();
  FakeEventSource.instances = [];
  (globalThis as unknown as { EventSource: unknown }).EventSource = FakeEventSource;

  flagMock.mockReset().mockReturnValue(true);
  listMock.mockReset().mockResolvedValue({ items: [makeItem()], unreadCount: 1 });
  markReadMock.mockReset().mockResolvedValue({ notification: makeItem({ readAt: '2026-12-21T10:05:00Z' }), unreadCount: 0 });
  markAllReadMock.mockReset().mockResolvedValue({ unreadCount: 0, updated: 1 });
  actMock.mockReset().mockResolvedValue({
    notification: makeItem({ actionState: 'accepted', readAt: '2026-12-21T10:05:00Z' }),
    unreadCount: 0,
  });
  registerDeviceMock.mockReset().mockResolvedValue({ id: 'd-1', platform: 'android' });
  unregisterDeviceMock.mockReset().mockResolvedValue({ ok: true });
  syncNativeMock.mockReset().mockResolvedValue({ supported: false, permission: 'denied', fcmToken: null });
  clearNativeMock.mockReset().mockResolvedValue(undefined);
  consumeLaunchMock.mockReset().mockResolvedValue({ notificationId: null, route: null });
  onOpenMock.mockReset().mockReturnValue(() => {});
  onActedMock.mockReset().mockReturnValue(() => {});
});

afterEach(() => {
  resetNotificationsState();
  (globalThis as unknown as { EventSource: unknown }).EventSource = origEventSource;
});

describe('useNotifications', () => {
  it('stays inert when feature flag is OFF', async () => {
    flagMock.mockReturnValue(false);
    setToken('jwt-1');
    const store = useNotifications();
    store.ensureStarted();
    await Promise.resolve();

    expect(listMock).not.toHaveBeenCalled();
    expect(FakeEventSource.instances).toHaveLength(0);
    expect(syncNativeMock).not.toHaveBeenCalled();
  });

  it('loads notifications, subscribes to SSE events, and notifies incoming subscribers', async () => {
    setToken('jwt-2');
    const mutated = vi.fn();
    onIncomingMutated(mutated);

    const store = useNotifications();
    store.ensureStarted();
    await vi.waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));

    expect(store.items.value).toHaveLength(1);
    expect(store.unreadCount.value).toBe(1);
    expect(FakeEventSource.instances).toHaveLength(1);

    const es = FakeEventSource.instances[0]!;
    es.emit('notification', {
      notification: makeItem({ id: 'n-2', title: 'Документ' }),
      unreadCount: 2,
    });
    expect(store.items.value.map((i) => i.id)).toEqual(['n-2', 'n-1']);
    expect(store.unreadCount.value).toBe(2);
    expect(mutated).toHaveBeenCalledTimes(1);

    es.emit('notification.updated', {
      notification: makeItem({ id: 'n-2', actionState: 'accepted', readAt: '2026-12-21T10:10:00Z' }),
      unreadCount: 1,
    });
    expect(store.items.value.find((i) => i.id === 'n-2')?.actionState).toBe('accepted');
    expect(store.unreadCount.value).toBe(1);
    expect(mutated).toHaveBeenCalledTimes(2);
  });

  it('passes on that access changed, for open pages and for lists', async () => {
    setToken('jwt-1');
    const changed = vi.fn();
    const incoming = vi.fn();
    const stops = [onAccessChanged(changed), onIncomingMutated(incoming)];
    useNotifications().ensureStarted();
    await vi.waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    FakeEventSource.instances[0]!.emit('access.changed', { type: 'access.changed' });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(incoming).toHaveBeenCalledTimes(1);
    stops.forEach((stop) => stop());
    FakeEventSource.instances[0]!.emit('access.changed', { type: 'access.changed' });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('refreshes lists without closing the owner editor only on an explicit refresh-only event', async () => {
    setToken('jwt-1');
    const changed = vi.fn();
    const incoming = vi.fn();
    const stops = [onAccessChanged(changed), onIncomingMutated(incoming)];
    useNotifications().ensureStarted();
    await vi.waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    const stream = FakeEventSource.instances[0]!;
    stream.emit('access.changed', { type: 'access.changed', refreshOnly: true });
    expect(changed).not.toHaveBeenCalled();
    expect(incoming).toHaveBeenCalledOnce();
    stream.emit('access.changed', { type: 'access.changed', refreshOnly: 'true' });
    expect(changed).toHaveBeenCalledOnce();
    expect(incoming).toHaveBeenCalledTimes(2);
    stops.forEach(stop => stop());
  });

  it('acts on notification and emits incoming mutation', async () => {
    setToken('jwt-3');
    const mutated = vi.fn();
    onIncomingMutated(mutated);

    const store = useNotifications();
    await store.act('n-1', { action: 'accept' });

    expect(actMock).toHaveBeenCalledWith('n-1', { action: 'accept' });
    expect(store.unreadCount.value).toBe(0);
    expect(mutated).toHaveBeenCalledTimes(1);
  });

  it('registers Android FCM token, handles launch route, and cleans up on logout', async () => {
    setToken('jwt-4');
    const pushMock = vi.fn();
    const router = { push: pushMock } as unknown as Router;
    syncNativeMock.mockResolvedValue({ supported: true, permission: 'granted', fcmToken: 'fcm-tok-9' });
    consumeLaunchMock.mockResolvedValue({ notificationId: 'n-1', route: '/shared' });

    const store = useNotifications(router);
    store.ensureStarted(router);

    await vi.waitFor(() => expect(registerDeviceMock).toHaveBeenCalledWith({ token: 'fcm-tok-9', platform: 'android' }));
    expect(pushMock).toHaveBeenCalledWith('/shared');

    clearToken();
    expect(FakeEventSource.instances[0]!.closed).toBe(true);
    expect(unregisterDeviceMock).toHaveBeenCalledWith('fcm-tok-9', 'android');
    expect(clearNativeMock).toHaveBeenCalledTimes(1);
    expect(store.items.value).toEqual([]);
  });

  it('resolves notification target routes via resourceUrls and rejects unsafe URLs', () => {
    expect(resolveNotificationRoute(makeItem({ payload: { openUrl: '/docs/doc-42' } }))).toBe('/docs/doc-42');
    expect(resolveNotificationRoute(makeItem({ payload: {}, targetType: 'canvas', targetId: 'c-9' }))).toBe('/canvas/c-9');
    expect(resolveNotificationRoute(makeItem({ payload: {}, targetType: null, targetId: null, kind: 'access_request_created' }))).toBe('/home');

    // Open-redirect and javascript: URLs must be rejected and fall back to safe internal routes
    expect(resolveNotificationRoute(makeItem({ payload: { openUrl: '//evil.com/phish' }, targetType: null, targetId: null }))).toBe('/shared');
    expect(resolveNotificationRoute(makeItem({ payload: { openUrl: 'https://evil.com/phish' }, targetType: null, targetId: null }))).toBe('/shared');
    expect(resolveNotificationRoute(makeItem({ payload: { openUrl: 'javascript:alert(1)' }, targetType: null, targetId: null }))).toBe('/shared');
  });
});
