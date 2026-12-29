// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { useReturnPlace } from './useReturnPlace';

function open(view: string) {
  let place!: ReturnType<typeof useReturnPlace>;
  const wrapper = mount(defineComponent({
    setup() {
      const root = ref<HTMLElement | null>(null);
      place = useReturnPlace(view, root);
      return () => h('div', { style: 'overflow-y: auto' }, [h('div', { ref: root })]);
    },
  }), { attachTo: document.body });
  return { wrapper, place, scrollTo: (top: number) => { wrapper.element.scrollTop = top; wrapper.element.dispatchEvent(new Event('scroll')); } };
}

describe('useReturnPlace', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/spaces');
  });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

  it('comes back to the open folders and the scroll of the same history entry', () => {
    const first = open('tiles:spaces');
    first.place.save(['a', 'b']);
    first.scrollTo(700);
    first.wrapper.unmount();
    const again = open('tiles:spaces');
    expect(again.place.saved).toEqual(['a', 'b']);
    vi.advanceTimersByTime(100);
    expect(again.wrapper.element.scrollTop).toBe(700);
    again.wrapper.unmount();
  });

  it('does not hand the place of the section just left to one opened before the address changes', () => {
    const left = open('tiles:spaces');
    left.place.save(['a']);
    left.scrollTo(700);
    left.wrapper.unmount();
    const next = open('tiles:shared');
    expect(next.place.saved).toBeNull();
    vi.advanceTimersByTime(100);
    expect(next.wrapper.element.scrollTop).toBe(0);
    next.wrapper.unmount();
  });

  it('keeps the scroll on a reload, which unmounts nothing', () => {
    const page = open('table:shared');
    page.place.save(['a']);
    page.scrollTo(420);
    window.dispatchEvent(new Event('pagehide'));
    expect(Object.values(JSON.parse(window.sessionStorage.getItem('qspace:returnPlaces:v1')!))).toEqual([{ open: ['a'], top: 420 }]);
    page.wrapper.unmount();
  });
});
