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

  it('fans an item out into every album and puts «Без Space» last', async () => {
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

  describe('single filter button: search-bar facets', () => {
    async function mountWithFacets() {
      incomingMock.mockResolvedValue({
        items: [
          item('a', { albums: [{ id: 'z', name: 'Зима' }], role: 'editor', owner: { id: 'o1', name: 'Анна' } }),
          item('b', { role: 'viewer', owner: { id: 'o2', name: 'Борис' }, targetType: 'text-document', kind: 'text-document' }),
          item('c', { role: 'viewer', owner: { id: 'o2', name: 'Борис' } }),
        ],
        total: 3, truncated: false,
      });
      const onFacets = vi.fn();
      const wrapper = mount(DashboardShared, { props: { query: '', onFacets } });
      await flushPromises();
      const binding = () => onFacets.mock.calls[onFacets.mock.calls.length - 1]![0] as { groups: Array<{ key: string; options: Array<{ key: string; label: string; count?: number; active: boolean }> }>; toggle: (g: string, o: string) => void; reset: () => void };
      return { wrapper, binding };
    }

    it('renders exactly one sort button and no own filter button', async () => {
      const { wrapper } = await mountWithFacets();
      expect(wrapper.findAll('[data-testid="sort-pill"]')).toHaveLength(1);
      expect(wrapper.find('[data-space-filter-trigger]').exists()).toBe(false);
    });

    it('publishes Spaces / Owner / Rights / Type facets with counts', async () => {
      const { binding } = await mountWithFacets();
      const groups = binding().groups;
      expect(groups.map((g) => g.key)).toEqual(['spaces', 'owners', 'roles', 'types']);
      const spaces = groups[0]!.options;
      expect(spaces.find((o) => o.key === '__none__')).toMatchObject({ label: 'Без Space', count: 2 });
      expect(spaces.find((o) => o.key === 'z')).toMatchObject({ label: 'Зима', count: 1 });
      expect(groups[1]!.options.map((o) => [o.label, o.count])).toEqual([['Анна', 1], ['Борис', 2]]);
      expect(groups[2]!.options.map((o) => [o.key, o.count])).toEqual([['editor', 1], ['viewer', 2]]);
      expect(groups[3]!.options.map((o) => [o.key, o.count])).toEqual([['canva', 2], ['document', 1]]);
    });

    it('toggling a facet narrows the feed and reset restores it', async () => {
      const { wrapper, binding } = await mountWithFacets();
      binding().toggle('roles', 'editor');
      await flushPromises();
      expect(wrapper.findAll('[data-shared-item]').map((el) => el.attributes('data-shared-item'))).toEqual(['a']);
      expect(binding().groups[2]!.options.find((o) => o.key === 'editor')!.active).toBe(true);
      binding().reset();
      await flushPromises();
      expect(wrapper.findAll('[data-shared-item]')).toHaveLength(3);
    });

    it('filters live by the search-bar query', async () => {
      const { wrapper } = await mountWithFacets();
      await wrapper.setProps({ query: 'title b' });
      expect(wrapper.findAll('[data-shared-item]').map((el) => el.attributes('data-shared-item'))).toEqual(['b']);
    });

    it('withdraws its facets on unmount', async () => {
      const onFacets = vi.fn();
      incomingMock.mockResolvedValue({ items: [], total: 0, truncated: false });
      const wrapper = mount(DashboardShared, { props: { onFacets } });
      await flushPromises();
      wrapper.unmount();
      expect(onFacets).toHaveBeenLastCalledWith(null);
    });
  });
});
