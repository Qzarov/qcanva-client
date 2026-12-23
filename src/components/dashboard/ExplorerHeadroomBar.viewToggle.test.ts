// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import ExplorerHeadroomBar from './ExplorerHeadroomBar.vue';

describe('ExplorerHeadroomBar view-mode toggle', () => {
  it('keeps neutral glass styling without .active accent in both grid and table explorer modes', async () => {
    const wrapper = mount(ExplorerHeadroomBar, {
      props: { viewToggleMode: 'explorer', viewMode: 'grid' },
      global: { stubs: { NotificationBell: true, WinterGarland: true } },
    });

    const btn = wrapper.get('[data-explorer-view-toggle]');
    expect(btn.classes()).toContain('view-mode-toggle-btn');
    expect(btn.classes()).not.toContain('active');
    expect(btn.attributes('aria-pressed')).toBe('false');

    await wrapper.setProps({ viewMode: 'table' });
    expect(btn.classes()).not.toContain('active');
    expect(btn.attributes('aria-pressed')).toBe('true');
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
});
