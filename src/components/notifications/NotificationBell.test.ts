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
import NotificationRow from './NotificationRow.vue';

function notif(over: Partial<NotificationItem>): NotificationItem {
  return {
    id: 'n-1',
    kind: 'share_invite',
    actionState: 'pending',
    title: 'Space «Лето»',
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
    notif({ id: 'n-invite', kind: 'share_invite', title: 'Space «Лето»' }),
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

  it('opens popover with one list, acts on invite/access request, and marks all read', async () => {
    const wrapper = mount(NotificationBell, { attachTo: document.body });
    expect(ensureStartedMock).toHaveBeenCalledTimes(1);
    expect(wrapper.get('[data-notification-badge]').text()).toBe('2');

    await wrapper.get('[data-notification-bell]').trigger('click');
    await flushPromises();

    const popover = document.body.querySelector('[data-notification-popover]')!;
    expect(popover).toBeTruthy();
    expect(popover.querySelectorAll('[data-notification-row]')).toHaveLength(2);

    expect(popover.querySelector('[role="tab"]')).toBeNull();
    expect(popover.textContent).toContain('Просит у вас доступ на просмотр');

    // Accept invite inline
    popover.querySelector<HTMLButtonElement>('[data-notification-accept="n-invite"]')?.click();
    await flushPromises();
    expect(actMock).toHaveBeenCalledWith('n-invite', { action: 'accept' });
    expect(loadSpacesMock).toHaveBeenCalled();

    // Approve the access request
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

  it('answers by a swipe on a phone: right adds and offers the contact, a short pull does nothing', async () => {
    const row = mount(NotificationRow, { props: { item: notif({}), swipe: true, busy: false }, attachTo: document.body });
    const face = row.get('.nr-face');
    Object.defineProperty(face.element, 'offsetWidth', { value: 360 });
    const pull = async (to: number, ms: number) => {
      const at = (type: string, x: number, time: number) => {
        const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10 });
        Object.assign(event, { pointerId: 1, isPrimary: true });
        Object.defineProperty(event, 'timeStamp', { value: time });
        face.element.dispatchEvent(event);
      };
      at('pointerdown', 100, 0);
      at('pointermove', 100 + Math.sign(to) * 12, ms / 2);
      at('pointermove', 100 + to, ms);
      at('pointerup', 100 + to, ms + 200);
      await flushPromises();
    };
    await pull(60, 600);
    expect(row.emitted('act')).toBeUndefined();
    await pull(170, 600);
    expect(row.emitted('act')).toEqual([['accept']]);
    await pull(-170, 600);
    expect(row.emitted('act')?.[1]).toEqual(['decline']);
    // The answer is there for a keyboard and a screen reader too.
    expect(row.find('[data-notification-accept]').exists()).toBe(true);
    row.unmount();
  });

  it('says why the hub refused to approve a request for a folder it does not keep', async () => {
    const { ApiError } = await import('../../api/client');
    const { useToast } = await import('../../composables/useToast');
    actMock.mockRejectedValueOnce(new ApiError(409, 'Q Hub rule', { code: 'hub_rule_active' }));
    const wrapper = mount(NotificationBell, { attachTo: document.body });
    await wrapper.get('[data-notification-bell]').trigger('click');
    await flushPromises();
    document.body.querySelector<HTMLButtonElement>('[data-notification-approve="n-req"]')?.click();
    await flushPromises();
    expect(useToast().toasts.value.map((toast) => [toast.type, toast.message])).toContainEqual(['error', 'Q Hub rule']);
    wrapper.unmount();
  });
});
