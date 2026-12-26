// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import ExplorerHeadroomBar from './ExplorerHeadroomBar.vue';

describe('ExplorerHeadroomBar view-mode toggle', () => {
  it('shows tiles and table side by side and asks only for the other one', async () => {
    const wrapper = mount(ExplorerHeadroomBar, {
      props: { viewToggleMode: 'explorer', viewMode: 'grid' },
      global: { stubs: { NotificationBell: true, WinterGarland: true } },
    });
    const tiles = wrapper.get('[data-view-mode="grid"]');
    const table = wrapper.get('[data-view-mode="table"]');
    expect(tiles.attributes('aria-pressed')).toBe('true');
    expect(table.attributes('aria-pressed')).toBe('false');
    await tiles.trigger('click');
    expect(wrapper.emitted('update:viewMode')).toBeUndefined();
    await table.trigger('click');
    expect(wrapper.emitted('update:viewMode')).toEqual([['table']]);

    await wrapper.setProps({ viewMode: 'table' });
    expect(table.attributes('aria-pressed')).toBe('true');
    expect(wrapper.get('[data-explorer-view-toggle]').attributes('data-view-mode')).toBe('grid');
    wrapper.unmount();
  });

  it('keeps neutral glass styling without .active accent in both feed and table album modes', async () => {
    const wrapper = mount(ExplorerHeadroomBar, {
      props: { viewToggleMode: 'album', albumViewMode: 'feed' },
      global: { stubs: { NotificationBell: true, WinterGarland: true } },
    });

    const btn = wrapper.get('[data-album-view-toggle]');
    expect(btn.classes()).toContain('view-mode-toggle-btn');
    expect(btn.classes()).not.toContain('active');

    await wrapper.setProps({ albumViewMode: 'table' });
    expect(btn.classes()).not.toContain('active');
    wrapper.unmount();
  });

  it('has no bell of its own, and always offers the search', () => {
    const wrapper = mount(ExplorerHeadroomBar, { global: { stubs: { WinterGarland: true } } });
    expect(wrapper.find('[data-notification-bell]').exists()).toBe(false);
    expect(wrapper.find('.m-capsule .s2-wrap').exists()).toBe(true);
    wrapper.unmount();
  });
});
