// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

const { incomingMock, respondMock, notifFlagMock, mountsFlagMock, pushMock } = vi.hoisted(() => ({
  incomingMock: vi.fn(),
  respondMock: vi.fn(),
  notifFlagMock: vi.fn(),
  mountsFlagMock: vi.fn(),
  pushMock: vi.fn(),
}));

vi.mock('../../api/sharedMounts', () => ({
  sharedMountsApi: {
    incoming: incomingMock,
    respondToIncoming: respondMock,
  },
}));
vi.mock('../../notifications/notificationsFlag', () => ({ isNotificationsAndHandlesEnabled: notifFlagMock }));
vi.mock('../../sharing/sharedMountsFlag', () => ({ isSharedMountsEnabled: mountsFlagMock }));
vi.mock('../../composables/useExplorerLayoutPrefs', () => ({
  useExplorerLayoutPrefs: () => ({ viewMode: ref<'grid' | 'table'>('grid') }),
}));
vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({ spaces: ref([]), load: vi.fn() }),
}));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: pushMock }) }));

import DashboardAccessRequests from './DashboardAccessRequests.vue';

const REQUESTS = [
  {
    id: 'req-1',
    resourceId: 'doc-1',
    resourceTitle: 'План запуска',
    requesterId: 'u-max',
    requesterName: 'Максим',
    requesterEmail: 'max@example.com',
    requestedRole: 'edit',
    resourceType: 'text-document',
  },
];

const PENDING = [
  {
    key: 'inv-home-1',
    mountId: null,
    targetType: 'canvas',
    targetId: 'c-1',
    kind: 'canvas',
    title: 'Доска идей',
    owner: { id: 'u-alya', name: 'Аля', handle: 'alya', isContact: false },
    role: 'viewer',
    via: 'grant',
    status: 'active',
    openUrl: '/canvas/c-1',
    albums: [],
    addedAt: '2026-12-21T10:00:00Z',
    updatedAt: '2026-12-21T10:00:00Z',
    previewUrl: null,
    canRemoveMount: false,
    canLeaveGrant: true,
  },
];

beforeEach(() => {
  notifFlagMock.mockReset().mockReturnValue(true);
  mountsFlagMock.mockReset().mockReturnValue(true);
  incomingMock.mockReset().mockResolvedValue({ items: [], pendingItems: PENDING, pendingCount: 1, total: 0, truncated: false });
  respondMock.mockReset().mockResolvedValue({ ok: true, acceptanceStatus: 'accepted', albumIds: [], inSharedWithMe: true });
  pushMock.mockReset();
});

describe('DashboardAccessRequests — Home inline expandable invites & requests', () => {
  it('preserves legacy markup when feature flag is OFF', async () => {
    notifFlagMock.mockReturnValue(false);
    const wrapper = mount(DashboardAccessRequests, {
      props: { requests: REQUESTS, isBusy: false },
    });
    await flushPromises();

    expect(wrapper.find('.access-requests-section').exists()).toBe(true);
    expect(wrapper.find('[data-home-incoming]').exists()).toBe(false);
    expect(incomingMock).not.toHaveBeenCalled();
  });

  it('renders collapsed 44px strip by default, expands in place, and resolves both invites and requests', async () => {
    const wrapper = mount(DashboardAccessRequests, {
      props: { requests: REQUESTS, isBusy: false },
    });
    await flushPromises();

    expect(wrapper.get('[data-home-incoming-count]').text()).toBe('2');
    expect(wrapper.find('[data-home-incoming-panel]').exists()).toBe(false);

    // Expand in place
    await wrapper.get('[data-home-incoming-toggle]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-home-incoming-panel]').exists()).toBe(true);
    expect(wrapper.find('[data-pending-item="inv-home-1"]').exists()).toBe(true);
    expect(wrapper.find('[data-access-request-row="req-1"]').exists()).toBe(true);

    // Accept pending invite right on Home
    await wrapper.get('[data-pending-accept="inv-home-1"]').trigger('click');
    await flushPromises();
    expect(respondMock).toHaveBeenCalledWith({
      targetType: 'canvas',
      targetId: 'c-1',
      action: 'accept',
    });

    // Enter on an action must not also open the resource behind it.
    await wrapper.get('[data-access-request-approve="req-1"]').trigger('keydown', { key: 'Enter' });
    expect(pushMock).not.toHaveBeenCalled();
    // Approve access request right on Home
    await wrapper.get('[data-access-request-approve="req-1"]').trigger('click');
    expect(wrapper.emitted('resolve')).toEqual([['req-1', 'approved']]);
  });
});
