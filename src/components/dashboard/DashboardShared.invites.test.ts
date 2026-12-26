// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

const {
  incomingMock,
  respondMock,
  removeMock,
  mountsFlagMock,
  notifFlagMock,
  pushMock,
  loadSpacesMock,
} = vi.hoisted(() => ({
  incomingMock: vi.fn(),
  respondMock: vi.fn(),
  removeMock: vi.fn(),
  mountsFlagMock: vi.fn(),
  notifFlagMock: vi.fn(),
  pushMock: vi.fn(),
  loadSpacesMock: vi.fn(),
}));

const viewModeRef = ref<'grid' | 'table'>('grid');

vi.mock('../../api/sharedMounts', () => ({
  sharedMountsApi: {
    incoming: incomingMock,
    respondToIncoming: respondMock,
    remove: removeMock,
  },
}));
vi.mock('../../sharing/sharedMountsFlag', () => ({ isSharedMountsEnabled: mountsFlagMock }));
vi.mock('../../notifications/notificationsFlag', () => ({ isNotificationsAndHandlesEnabled: notifFlagMock }));
vi.mock('../../composables/useExplorerLayoutPrefs', () => ({
  useExplorerLayoutPrefs: () => ({
    viewMode: viewModeRef,
    spacesLayout: ref('feed'),
    setSpacesLayout: vi.fn(),
    headroomHidden: ref(false),
    setHeadroomHidden: vi.fn(),
  }),
}));
vi.mock('../../desktop/DesktopStorageMenuItem.vue', () => ({ default: { render: () => null } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: pushMock }) }));
vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({ spaces: ref([{ id: 'alb-1', name: 'Зима' }]), load: loadSpacesMock }),
}));
vi.mock('../../api/spaces', () => ({ spacesApi: { feedTypes: vi.fn().mockResolvedValue({ types: [] }), create: vi.fn() } }));

import { resetSharedViewState, useSharedView } from '../../composables/useSharedView';
import DashboardShared from './DashboardShared.vue';

function shareItem(key: string, over: Record<string, unknown> = {}) {
  return {
    key,
    mountId: null,
    targetType: 'canvas',
    targetId: key,
    kind: 'canvas',
    title: `Объект ${key}`,
    owner: { id: 'o-alya', name: 'Аля', handle: 'alya', isContact: false },
    role: 'editor',
    via: 'grant',
    status: 'active',
    openUrl: `/canvas/${key}`,
    albums: [],
    addedAt: '2026-12-21T10:00:00Z',
    updatedAt: '2026-12-21T10:00:00Z',
    previewUrl: null,
    sizeBytes: 2048,
    canRemoveMount: false,
    canLeaveGrant: true,
    ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
  resetSharedViewState();
  viewModeRef.value = 'grid';
  incomingMock.mockReset();
  respondMock.mockReset().mockResolvedValue({ ok: true, acceptanceStatus: 'accepted', albumIds: [], inSharedWithMe: true });
  removeMock.mockReset().mockResolvedValue(undefined);
  mountsFlagMock.mockReset().mockReturnValue(true);
  notifFlagMock.mockReset().mockReturnValue(true);
  pushMock.mockReset();
  loadSpacesMock.mockReset();
});

describe('DashboardShared — invites quarantine & unified Display columns', () => {
  it('renders pending invites in grid mode, opens by LMB, and accepts via respondToIncoming', async () => {
    incomingMock.mockResolvedValue({
      items: [],
      pendingItems: [shareItem('inv-1')],
      pendingCount: 1,
      total: 0,
      truncated: false,
    });

    const wrapper = mount(DashboardShared);
    await flushPromises();

    // Pending quarantine is shown, and empty state is NOT shown
    expect(wrapper.find('[data-shared-pending-section]').exists()).toBe(true);
    expect(wrapper.find('[data-shared-pending-grid]').exists()).toBe(true);
    expect(wrapper.find('[data-shared-empty]').exists()).toBe(false);

    // LMB on pending invite tile opens directly
    await wrapper.get('[data-pending-item="inv-1"]').trigger('click');
    expect(pushMock).toHaveBeenCalledWith('/canvas/inv-1');

    // Accept invite calls respondToIncoming
    await wrapper.get('[data-pending-accept="inv-1"]').trigger('click');
    await flushPromises();
    expect(respondMock).toHaveBeenCalledWith({
      targetType: 'canvas',
      targetId: 'inv-1',
      action: 'accept',
    });
  });

  it('switches both pending quarantine and accepted list to Table mode and drives columns from «Отображать:»', async () => {
    viewModeRef.value = 'table';
    const { toggleBadge } = useSharedView();
    toggleBadge('role');
    toggleBadge('size');

    incomingMock.mockResolvedValue({
      items: [shareItem('acc-1', { mountId: 'm-1', title: 'Принятый холст' })],
      pendingItems: [shareItem('inv-2', { title: 'Входящий холст' })],
      pendingCount: 1,
      total: 1,
      truncated: false,
    });

    const wrapper = mount(DashboardShared);
    await flushPromises();

    // Pending quarantine renders as ExplorerTableView
    const pendingTable = wrapper.get('[data-shared-pending-table]');
    expect(pendingTable.find('[data-sort-col="role"]').exists()).toBe(true);
    expect(pendingTable.find('[data-sort-col="size"]').exists()).toBe(true);
    expect(pendingTable.find('[data-sort-col="type"]').exists()).toBe(false);

    // LMB single click on table row opens directly
    await pendingTable.get('[data-row-key="inv-2"]').trigger('click');
    expect(pushMock).toHaveBeenCalledWith('/canvas/inv-2');

    // Decline from table row action
    await pendingTable.get('[data-pending-decline="inv-2"]').trigger('click');
    await flushPromises();
    expect(respondMock).toHaveBeenCalledWith({
      targetType: 'canvas',
      targetId: 'inv-2',
      action: 'decline',
    });
  });
});
