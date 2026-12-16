// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { expect, it, vi } from 'vitest';
import { useWinterTheme } from '../../composables/useWinterTheme';
import ExplorerHeadroomBar from './ExplorerHeadroomBar.vue';

it('keeps the winter lights under the bar and responds to the mouse through the surrounding shell', async () => {
  const { winterEnabled } = useWinterTheme();
  const previous = winterEnabled.value;
  winterEnabled.value = true;
  const wrapper = mount(ExplorerHeadroomBar, {
    global: { stubs: { ExplorerInlineSearch: true, ActiveFiltersStrip: true } },
  });
  try {
    const lights = wrapper.get('.headroom-garland');
    expect(lights.attributes('aria-hidden')).toBe('true');
    expect(wrapper.get('.ws-header').find('.garland').exists()).toBe(false);
    vi.spyOn(lights.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 50, 600, 18));
    lights.element.parentElement!.parentElement!.dispatchEvent(
      Object.assign(new MouseEvent('pointermove', { clientX: 16, clientY: 60 }), { pointerType: 'mouse' }),
    );
    await nextTick();
    expect(lights.findAll('.lamp.lit')).toHaveLength(1);
    await wrapper.setProps({ headroomHidden: true });
    expect(wrapper.find('.garland').exists()).toBe(false);
    await wrapper.setProps({ headroomHidden: false, viewToggleMode: 'album' });
    expect(wrapper.find('.garland').exists()).toBe(true);
    winterEnabled.value = false;
    await nextTick();
    expect(wrapper.find('.garland').exists()).toBe(false);
  } finally {
    wrapper.unmount();
    winterEnabled.value = previous;
    vi.restoreAllMocks();
  }
});
