// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import type { NotificationItem } from '../../api/notifications';

const {
  flagMock,
  pushMock,
  ensureStartedMock,
  refreshMock,
  markReadMock,
  markAllReadMock,
  actMock,
  loadSpacesMock,
} = vi.hoisted(() => ({
  flagMock: vi.fn(),
  pushMock: vi.fn(),
  ensureStartedMock: vi.fn(),
  refreshMock: vi.fn(),
  markReadMock: vi.fn(),
  markAllReadMock: vi.fn(),
  actMock: vi.fn(),
  loadSpacesMock: vi.fn(),
}));

const mockItems = ref<NotificationItem[]>([]);
const mockUnread = ref(0);
const mockLoading = ref(false);

vi.mock('../../notifications/notificationsFlag', () => ({
  isNotificationsAndHandlesEnabled: flagMock,
}));

vi.mock('../../notifications/useNotifications', () => ({
  isRegularAuthenticatedSession: () => true,
  resolveNotificationRoute: (item: NotificationItem) => (item.payload?.openUrl as string) || '/shared',
  useNotifications: () => ({
    items: mockItems,
    unreadCount: mockUnread,
    loading: mockLoading,
    connected: ref(true),
    ensureStarted: ensureStartedMock,
    refresh: refreshMock,
    markRead: markReadMock,
    markAllRead: markAllReadMock,
    act: actMock,
  }),
}));

vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({ spaces: ref([]), load: loadSpacesMock }),
}));

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock }),
}));

import NotificationBell from './NotificationBell.vue';

function notif(over: Partial<NotificationItem>): NotificationItem {
  return {
    id: 'n-1',
    kind: 'share_invite',
    actionState: 'pending',
    title: 'Альбом «Лето»',
    payload: { openUrl: '/shared' },
    readAt: null,
    targetId: 'sp-1',
    targetType: 'space',
    createdAt: '2026-12-21T10:00:00Z',
    updatedAt: '2026-12-21T10:00:00Z',
    actor: { id: 'u-2', name: 'Аля', handle: 'alya', telegramUsername: null, isContact: false },
    ...over,
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
  flagMock.mockReset().mockReturnValue(true);
  pushMock.mockReset();
  ensureStartedMock.mockReset();
  refreshMock.mockReset().mockResolvedValue(undefined);
  markReadMock.mockReset().mockResolvedValue(undefined);
  markAllReadMock.mockReset().mockResolvedValue(undefined);
  actMock.mockReset().mockResolvedValue(notif({ actionState: 'accepted' }));
  loadSpacesMock.mockReset();
  mockItems.value = [
    notif({ id: 'n-invite', kind: 'share_invite', title: 'Альбом «Лето»' }),
    notif({ id: 'n-req', kind: 'access_request_created', title: 'Бюджет 2026', targetType: 'text-document', targetId: 'd-1' }),
  ];
  mockUnread.value = 2;
  mockLoading.value = false;
});

describe('NotificationBell', () => {
  it('renders nothing when feature flag is OFF', () => {
    flagMock.mockReturnValue(false);
    const wrapper = mount(NotificationBell);
    expect(wrapper.find('[data-notification-bell]').exists()).toBe(false);
    expect(ensureStartedMock).not.toHaveBeenCalled();
  });

  it('opens popover, filters tabs, acts on invite/access request, and marks all read', async () => {
    const wrapper = mount(NotificationBell, { attachTo: document.body });
    expect(ensureStartedMock).toHaveBeenCalledTimes(1);
    expect(wrapper.get('[data-notification-badge]').text()).toBe('2');

    await wrapper.get('[data-notification-bell]').trigger('click');
    await flushPromises();

    const popover = document.body.querySelector('[data-notification-popover]')!;
    expect(popover).toBeTruthy();
    expect(popover.querySelectorAll('[data-notification-row]')).toHaveLength(2);

    // Filter to invites tab
    popover.querySelector<HTMLButtonElement>('[data-notification-tab="invites"]')?.click();
    await flushPromises();
    expect(popover.querySelectorAll('[data-notification-row]')).toHaveLength(1);

    // Accept invite inline
    popover.querySelector<HTMLButtonElement>('[data-notification-accept="n-invite"]')?.click();
    await flushPromises();
    expect(actMock).toHaveBeenCalledWith('n-invite', { action: 'accept' });
    expect(loadSpacesMock).toHaveBeenCalled();

    // Switch to access tab & approve access request
    popover.querySelector<HTMLButtonElement>('[data-notification-tab="access"]')?.click();
    await flushPromises();
    popover.querySelector<HTMLButtonElement>('[data-notification-approve="n-req"]')?.click();
    await flushPromises();
    expect(actMock).toHaveBeenCalledWith('n-req', { action: 'approve_request' });

    // Mark all read
    popover.querySelector<HTMLButtonElement>('[data-notification-read-all]')?.click();
    await flushPromises();
    expect(markAllReadMock).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });

  it('opens target route and marks notification read on row click', async () => {
    const wrapper = mount(NotificationBell, { attachTo: document.body });
    await wrapper.get('[data-notification-bell]').trigger('click');
    await flushPromises();

    const row = document.body.querySelector<HTMLElement>('[data-notification-row="n-invite"]');
    row?.click();
    await flushPromises();

    expect(markReadMock).toHaveBeenCalledWith('n-invite');
    expect(pushMock).toHaveBeenCalledWith('/shared');
    wrapper.unmount();
  });
});
