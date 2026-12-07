// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import FloatingMultiselectBar from './FloatingMultiselectBar.vue';
import { useI18n } from '../../composables/useI18n';

let wrapper: VueWrapper | null = null;

describe('FloatingMultiselectBar', () => {
  beforeEach(() => {
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('does not render when count <= 1 or open is false', async () => {
    wrapper = mount(FloatingMultiselectBar, {
      props: { count: 1, open: true, teleportDisabled: true },
    });
    expect(wrapper.find('[data-floating-multiselect-bar]').exists()).toBe(false);

    await wrapper.setProps({ count: 3, open: false });
    expect(wrapper.find('[data-floating-multiselect-bar]').exists()).toBe(false);
  });

  it('renders docked pill bar with icon + text actions, album flyout, and emits all actions', async () => {
    wrapper = mount(FloatingMultiselectBar, {
      props: {
        count: 4,
        open: true,
        teleportDisabled: true,
        albums: [
          { id: 'alb-1', name: 'Отпуск', color: '#44cf6e', active: true },
          { id: 'alb-2', name: 'Работа', color: '#53dfdd' },
        ],
      },
    });

    const bar = wrapper.get('[data-floating-multiselect-bar]');
    expect(bar.classes()).toContain('is-docked');
    expect(wrapper.get('[data-multiselect-count]').text()).toBe('4 выбрано');

    // Every action button has an SVG icon + visible label text
    for (const action of ['move', 'album', 'share', 'favorite', 'download', 'delete']) {
      const btn = wrapper.get(`[data-multiselect-action="${action}"]`);
      expect(btn.find('svg').exists()).toBe(true);
      expect(btn.text().trim().length).toBeGreaterThan(0);
    }

    await wrapper.get('[data-multiselect-action="move"]').trigger('click');
    await wrapper.get('[data-multiselect-action="share"]').trigger('click');
    await wrapper.get('[data-multiselect-action="favorite"]').trigger('click');
    await wrapper.get('[data-multiselect-action="download"]').trigger('click');
    await wrapper.get('[data-multiselect-action="delete"]').trigger('click');

    expect(wrapper.emitted('move')).toHaveLength(1);
    expect(wrapper.emitted('share')).toHaveLength(1);
    expect(wrapper.emitted('toggle-favorite')).toHaveLength(1);
    expect(wrapper.emitted('download')).toHaveLength(1);
    expect(wrapper.emitted('delete')).toHaveLength(1);

    // Album dropdown flyout
    await wrapper.get('[data-multiselect-action="album"]').trigger('click');
    const albumMenu = wrapper.get('[data-multiselect-album-menu]');
    expect(albumMenu.find('[data-multiselect-album="alb-1"] svg').exists()).toBe(true);
    await albumMenu.get('[data-multiselect-album="alb-2"]').trigger('click');
    expect(wrapper.emitted('add-to-album')).toEqual([['alb-2']]);

    // New album option
    await wrapper.get('[data-multiselect-action="album"]').trigger('click');
    await wrapper.get('[data-multiselect-new-album]').trigger('click');
    expect(wrapper.emitted('add-to-album')?.[1]).toEqual([undefined]);

    // Clear button
    await wrapper.get('[data-multiselect-clear]').trigger('click');
    expect(wrapper.emitted('clear')).toHaveLength(1);
  });

  it('supports anchored (x, y) positioning clamped inside viewport and Escape/outside close', async () => {
    wrapper = mount(FloatingMultiselectBar, {
      props: {
        count: 2,
        open: true,
        x: 9999,
        y: 10,
        teleportDisabled: true,
      },
      attachTo: document.body,
    });

    const bar = wrapper.get('[data-floating-multiselect-bar]');
    expect(bar.classes()).toContain('is-anchored');
    const leftPx = Number.parseFloat((bar.element as HTMLElement).style.left);
    expect(leftPx).toBeLessThan(window.innerWidth);
    expect(leftPx).toBeGreaterThanOrEqual(12);

    // Escape closes anchored bar
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(wrapper.emitted('close')).toHaveLength(1);

    // Outside pointerdown closes anchored bar
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('close')).toHaveLength(2);
  });
});
