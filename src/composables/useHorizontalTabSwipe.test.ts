// @vitest-environment jsdom
import { defineComponent, h, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { useHorizontalTabSwipe } from './useHorizontalTabSwipe';

function dispatchTouch(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend',
  clientX: number,
  clientY: number,
  timeStamp: number,
  touchCount = 1,
) {
  const touch = { clientX, clientY } as Touch;
  const touches = type === 'touchend' ? [] : Array.from({ length: touchCount }, () => touch);
  const changedTouches = [touch];
  const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
  Object.defineProperty(event, 'touches', { value: touches });
  Object.defineProperty(event, 'changedTouches', { value: changedTouches });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  target.dispatchEvent(event);
}

function mountSwipeHarness(initialTab = 'general') {
  const activeTab = ref(initialTab);
  const onSelect = vi.fn((next: string) => {
    activeTab.value = next;
  });
  const tabs = ['general', 'plan', 'tags', 'contacts'] as const;

  const Host = defineComponent({
    setup() {
      const box = ref<HTMLElement | null>(null);
      const state = useHorizontalTabSwipe({
        container: box,
        tabs: () => tabs,
        activeTab: () => activeTab.value,
        onSelect,
      });
      return () =>
        h('div', { ref: box, 'data-swipe-host': '' }, [
          h('div', { class: 'plain-child' }, 'Body'),
          h('input', { type: 'range', class: 'range-input' }),
          h('div', { 'data-no-tab-swipe': '', class: 'blocked-zone' }, 'Blocked'),
          h('div', { class: 'h-scroll-child' }, 'Wide'),
          h('input', { type: 'text', class: 'text-input', value: 'hello world' }),
          h('span', { class: 'swiping-flag' }, String(state.isSwiping.value)),
        ]);
    },
  });

  const wrapper = mount(Host);
  return { wrapper, activeTab, onSelect };
}

describe('useHorizontalTabSwipe', () => {
  it('switches to next tab on leftward drag >= 52px and previous tab on rightward drag', () => {
    const { wrapper, activeTab, onSelect } = mountSwipeHarness('general');
    const body = wrapper.find('.plain-child').element;

    dispatchTouch(body, 'touchstart', 240, 100, 1000);
    dispatchTouch(body, 'touchmove', 220, 102, 1040);
    dispatchTouch(body, 'touchmove', 175, 104, 1180);
    dispatchTouch(body, 'touchend', 175, 104, 1250);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('plan', 'next');
    expect(activeTab.value).toBe('plan');

    // Swipe right back to general
    dispatchTouch(body, 'touchstart', 100, 120, 2000);
    dispatchTouch(body, 'touchmove', 130, 122, 2050);
    dispatchTouch(body, 'touchmove', 170, 124, 2220);
    dispatchTouch(body, 'touchend', 170, 124, 2260);

    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).toHaveBeenLastCalledWith('general', 'prev');
    expect(activeTab.value).toBe('general');

    // Boundary clamp: swiping right on first tab does not wrap around
    dispatchTouch(body, 'touchstart', 100, 120, 3000);
    dispatchTouch(body, 'touchmove', 180, 120, 3100);
    dispatchTouch(body, 'touchend', 180, 120, 3120);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('triggers on fast flick (>= 0.45 px/ms with >= 28px)', () => {
    const { wrapper, onSelect } = mountSwipeHarness('plan');
    const body = wrapper.find('.plain-child').element;

    // 34px in 40ms = 0.85 px/ms
    dispatchTouch(body, 'touchstart', 200, 100, 1000);
    dispatchTouch(body, 'touchmove', 182, 101, 1020);
    dispatchTouch(body, 'touchend', 166, 102, 1040);

    expect(onSelect).toHaveBeenCalledWith('tags', 'next');
  });

  it('locks to vertical scroll immediately when |dy| >= |dx| after 10px and never switches tabs', () => {
    const { wrapper, onSelect } = mountSwipeHarness('plan');
    const body = wrapper.find('.plain-child').element;

    dispatchTouch(body, 'touchstart', 200, 100, 1000);
    // Vertical movement >= 10px locks vertical
    dispatchTouch(body, 'touchmove', 194, 114, 1030);
    // Subsequent large horizontal drift must still be ignored
    dispatchTouch(body, 'touchmove', 80, 140, 1090);
    dispatchTouch(body, 'touchend', 80, 140, 1120);

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('ignores touches starting in range inputs, [data-no-tab-swipe], horizontal scrollers, and active input selections', () => {
    const { wrapper, onSelect } = mountSwipeHarness('plan');

    // 1. <input type="range">
    const range = wrapper.find('.range-input').element;
    dispatchTouch(range, 'touchstart', 200, 100, 1000);
    dispatchTouch(range, 'touchmove', 100, 100, 1040);
    dispatchTouch(range, 'touchend', 100, 100, 1060);
    expect(onSelect).not.toHaveBeenCalled();

    // 2. [data-no-tab-swipe]
    const blocked = wrapper.find('.blocked-zone').element;
    dispatchTouch(blocked, 'touchstart', 200, 100, 2000);
    dispatchTouch(blocked, 'touchmove', 100, 100, 2040);
    dispatchTouch(blocked, 'touchend', 100, 100, 2060);
    expect(onSelect).not.toHaveBeenCalled();

    // 3. Horizontally scrollable container (scrollWidth > clientWidth + 4 with overflow-x: auto)
    const scroller = wrapper.find('.h-scroll-child').element as HTMLElement;
    scroller.style.overflowX = 'auto';
    Object.defineProperty(scroller, 'scrollWidth', { value: 600, configurable: true });
    Object.defineProperty(scroller, 'clientWidth', { value: 300, configurable: true });
    dispatchTouch(scroller, 'touchstart', 200, 100, 3000);
    dispatchTouch(scroller, 'touchmove', 100, 100, 3040);
    dispatchTouch(scroller, 'touchend', 100, 100, 3060);
    expect(onSelect).not.toHaveBeenCalled();

    // 4. Active text selection inside <input>
    const input = wrapper.find('.text-input').element as HTMLInputElement;
    input.setSelectionRange(0, 5);
    dispatchTouch(input, 'touchstart', 200, 100, 4000);
    dispatchTouch(input, 'touchmove', 100, 100, 4040);
    dispatchTouch(input, 'touchend', 100, 100, 4060);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('still allows horizontal tab swipe over truncated elements (overflow-x: hidden with scrollWidth > clientWidth)', () => {
    const { wrapper, onSelect } = mountSwipeHarness('plan');
    const truncated = wrapper.find('.h-scroll-child').element as HTMLElement;
    truncated.style.overflowX = 'hidden';
    Object.defineProperty(truncated, 'scrollWidth', { value: 600, configurable: true });
    Object.defineProperty(truncated, 'clientWidth', { value: 300, configurable: true });

    dispatchTouch(truncated, 'touchstart', 240, 100, 5000);
    dispatchTouch(truncated, 'touchmove', 170, 102, 5060);
    dispatchTouch(truncated, 'touchend', 170, 102, 5090);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('tags', 'next');
  });
});
