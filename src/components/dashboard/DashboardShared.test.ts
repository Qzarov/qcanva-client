// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

const { incomingMock, removeMock, flagMock, pushMock } = vi.hoisted(() => ({
  incomingMock: vi.fn(),
  removeMock: vi.fn(),
  flagMock: vi.fn(),
  pushMock: vi.fn(),
}));

vi.mock('../../api/sharedMounts', () => ({ sharedMountsApi: { incoming: incomingMock, remove: removeMock } }));
vi.mock('../../sharing/sharedMountsFlag', () => ({ isSharedMountsEnabled: flagMock }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: pushMock }) }));
vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({ spaces: ref([{ id: 'z', name: 'Зима' }, { id: 'b', name: 'Берег' }]), load: vi.fn() }),
}));
vi.mock('../../api/spaces', () => ({ spacesApi: { feedTypes: vi.fn().mockResolvedValue({ types: [] }) } }));

import DashboardShared from './DashboardShared.vue';
import { resetSharedViewState } from '../../composables/useSharedView';

function item(key: string, over: Record<string, unknown> = {}) {
  return {
    key, mountId: `m-${key}`, targetType: 'canvas', targetId: key, kind: 'canvas', title: `Title ${key}`,
    owner: { id: 'o1', name: 'Анна' }, role: 'viewer', via: 'link', status: 'active', openUrl: `/open/${key}`,
    albums: [], addedAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', previewUrl: null,
    canRemoveMount: true, canLeaveGrant: false, ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
  resetSharedViewState();
  incomingMock.mockReset();
  removeMock.mockReset().mockResolvedValue(undefined);
  pushMock.mockReset();
  flagMock.mockReset().mockReturnValue(true);
});

describe('DashboardShared', () => {
  it('does not call the hub when the flag is off', async () => {
    flagMock.mockReturnValue(false);
    mount(DashboardShared);
    await flushPromises();
    expect(incomingMock).not.toHaveBeenCalled();
  });

  it('fans an item out into every album and puts «Без альбома» last', async () => {
    incomingMock.mockResolvedValue({
      items: [
        item('a', { albums: [{ id: 'z', name: 'Зима' }, { id: 'b', name: 'Берег' }] }),
        item('n'),
      ],
      total: 2, truncated: false,
    });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    const groups = wrapper.findAll('[data-shared-group]');
    expect(groups.map((g) => g.attributes('data-shared-group'))).toEqual(['b', 'z', '__none__']);
    expect(wrapper.findAll('[data-shared-item="a"]')).toHaveLength(2);
    expect(groups[2]!.find('[data-shared-item="n"]').exists()).toBe(true);
  });

  it('opens an item by the server path', async () => {
    incomingMock.mockResolvedValue({ items: [item('a')], total: 1, truncated: false });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    await wrapper.find('[data-shared-item="a"]').trigger('click');
    expect(pushMock).toHaveBeenCalledWith('/open/a');
  });

  it('shows a closed item with its reason and removes it with «Убрать»', async () => {
    incomingMock.mockResolvedValue({ items: [item('x', { status: 'revoked' })], total: 1, truncated: false });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    expect(wrapper.find('[data-shared-reason]').text()).toBe('Доступ закрыт владельцем');
    await wrapper.find('[data-shared-item="x"]').trigger('click');
    expect(pushMock).not.toHaveBeenCalled();
    await wrapper.find('[data-shared-remove]').trigger('click');
    await flushPromises();
    expect(removeMock).toHaveBeenCalledWith('m-x');
    expect(wrapper.find('[data-shared-item="x"]').exists()).toBe(false);
  });

  it('explains an empty feed without an add tile', async () => {
    incomingMock.mockResolvedValue({ items: [], total: 0, truncated: false });
    const wrapper = mount(DashboardShared);
    await flushPromises();
    expect(wrapper.find('[data-shared-empty]').exists()).toBe(true);
    expect(wrapper.find('.dashboard-add-tile').exists()).toBe(false);
  });

  it('shows resolved A->Z sort direction pill and removable active filter chips', async () => {
    incomingMock.mockResolvedValue({
      items: [
        item('a', { albums: [{ id: 'z', name: 'Зима' }, { id: 'b', name: 'Берег' }] }),
        item('n'),
      ],
      total: 2, truncated: false,
    });
    const wrapper = mount(DashboardShared);
    await flushPromises();

    // Open sort popover and verify album direction defaults to asc (А → Я), matching A-Z group order
    await wrapper.get('[data-testid="sort-pill"]').trigger('click');
    const dirBtn = wrapper.get('[data-testid="sort-dir-album"]');
    expect(dirBtn.classes()).toContain('is-asc');

    // Quick-filtering by album chip shows removable active filter strip
    await wrapper.get('[data-shared-album-chip]').trigger('click');
    expect(wrapper.find('[data-shared-active-filters]').exists()).toBe(true);
    expect(wrapper.findAll('[data-shared-filter-chip]').length).toBe(1);
    await wrapper.get('[data-shared-filter-chip]').trigger('click');
    expect(wrapper.find('[data-shared-active-filters]').exists()).toBe(false);
  });
});
