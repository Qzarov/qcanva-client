// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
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

  it('does not render when count < minCount or open is false', async () => {
    wrapper = mount(FloatingMultiselectBar, {
      props: { count: 1, open: true, teleportDisabled: true },
    });
    expect(wrapper.find('[data-floating-multiselect-bar]').exists()).toBe(false);

    await wrapper.setProps({ count: 3, open: false });
    expect(wrapper.find('[data-floating-multiselect-bar]').exists()).toBe(false);

    // Compact (mobile/touch) mode opens at count >= 1
    await wrapper.setProps({ count: 1, open: true, compact: true });
    expect(wrapper.find('[data-floating-multiselect-bar]').exists()).toBe(true);
  });

  it('renders unified workspace-contained bottom dock with actions, filled favorite state, album popover, and emits all actions', async () => {
    wrapper = mount(FloatingMultiselectBar, {
      props: {
        count: 4,
        open: true,
        isFavorite: true,
        canRemoveFromAlbum: true,
        teleportDisabled: true,
        albums: [
          { id: 'alb-1', name: 'Отпуск', color: '#44cf6e', active: true },
          { id: 'alb-2', name: 'Работа', color: '#53dfdd' },
        ],
      },
    });

    const bar = wrapper.get('[data-floating-multiselect-bar]');
    expect(bar.classes()).toContain('is-docked');
    expect(bar.classes()).toContain('is-contained');

    const countEl = wrapper.get('[data-multiselect-count]');
    expect(countEl.text()).toBe('4');
    expect(countEl.attributes('aria-label')).toBe('4 выбрано');

    // Every action button has an SVG icon + visible label text on desktop width
    for (const action of ['move', 'album', 'remove-from-album', 'share', 'favorite', 'download', 'delete']) {
      const btn = wrapper.get(`[data-multiselect-action="${action}"]`);
      expect(btn.find('svg').exists()).toBe(true);
      expect(btn.text().trim().length).toBeGreaterThan(0);
    }

    // Active favorite fills the heart icon
    expect(wrapper.get('[data-multiselect-action="favorite"] svg').attributes('fill')).toBe('currentColor');

    await wrapper.get('[data-multiselect-action="move"]').trigger('click');
    await wrapper.get('[data-multiselect-action="remove-from-album"]').trigger('click');
    await wrapper.get('[data-multiselect-action="share"]').trigger('click');
    await wrapper.get('[data-multiselect-action="favorite"]').trigger('click');
    await wrapper.get('[data-multiselect-action="download"]').trigger('click');
    await wrapper.get('[data-multiselect-action="delete"]').trigger('click');

    expect(wrapper.emitted('move')).toHaveLength(1);
    expect(wrapper.emitted('remove-from-album')).toHaveLength(1);
    expect(wrapper.emitted('share')).toHaveLength(1);
    expect(wrapper.emitted('toggle-favorite')).toHaveLength(1);
    expect(wrapper.emitted('download')).toHaveLength(1);
    expect(wrapper.emitted('delete')).toHaveLength(1);

    // Album dropdown popover emits open-album-menu, renders list, and picks album
    await wrapper.get('[data-multiselect-action="album"]').trigger('click');
    expect(wrapper.emitted('open-album-menu')).toHaveLength(1);
    const albumMenu = wrapper.get('[data-multiselect-album-menu]');
    expect(albumMenu.find('[data-multiselect-album="alb-1"] svg').exists()).toBe(true);
    await albumMenu.get('[data-multiselect-album="alb-2"]').trigger('click');
    expect(wrapper.emitted('add-to-album')).toEqual([['alb-2']]);

    // New album option
    await wrapper.get('[data-multiselect-action="album"]').trigger('click');
    await wrapper.get('[data-multiselect-new-album]').trigger('click');
    expect(wrapper.emitted('add-to-album')?.[1]).toEqual([undefined]);

    // Escape closes album popover without clearing selection
    await wrapper.get('[data-multiselect-action="album"]').trigger('click');
    expect(wrapper.find('[data-multiselect-album-menu]').exists()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(wrapper.find('[data-multiselect-album-menu]').exists()).toBe(false);
    expect(wrapper.emitted('clear')).toBeUndefined();

    // Clear button
    await wrapper.get('[data-multiselect-clear]').trigger('click');
    expect(wrapper.emitted('clear')).toHaveLength(1);
  });

  it('pulses and focuses the dock on pulseToken increment (ПКМ feedback) without teleporting', async () => {
    vi.useFakeTimers();
    try {
      wrapper = mount(FloatingMultiselectBar, {
        props: {
          count: 3,
          open: true,
          pulseToken: 0,
          teleportDisabled: true,
        },
        attachTo: document.body,
      });

      const bar = wrapper.get('[data-floating-multiselect-bar]');
      expect(bar.classes()).not.toContain('is-pulsing');

      await wrapper.setProps({ pulseToken: 1 });
      await nextTick();
      await nextTick();
      expect(bar.classes()).toContain('is-pulsing');
      expect(document.activeElement).toBe(bar.element);

      vi.advanceTimersByTime(400);
      await nextTick();
      expect(bar.classes()).not.toContain('is-pulsing');
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports keyboard arrow navigation inside toolbar and touch swipe-down to clear', async () => {
    wrapper = mount(FloatingMultiselectBar, {
      props: {
        count: 2,
        open: true,
        compact: true,
        teleportDisabled: true,
      },
      attachTo: document.body,
    });

    const bar = wrapper.get('[data-floating-multiselect-bar]');
    const moveBtn = wrapper.get('[data-multiselect-action="move"]');
    const albumBtn = wrapper.get('[data-multiselect-action="album"]');
    (moveBtn.element as HTMLButtonElement).focus();
    await bar.trigger('keydown', { key: 'ArrowRight' });
    expect(document.activeElement).toBe(albumBtn.element);

    // Touch swipe down past dismiss threshold clears selection
    const makePointerEvent = (type: string, clientX: number, clientY: number) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(ev, {
        pointerType: { value: 'touch' },
        pointerId: { value: 1 },
        clientX: { value: clientX },
        clientY: { value: clientY },
      });
      return ev;
    };
    bar.element.dispatchEvent(makePointerEvent('pointerdown', 180, 700));
    bar.element.dispatchEvent(makePointerEvent('pointermove', 182, 756));
    bar.element.dispatchEvent(makePointerEvent('pointerup', 182, 756));
    await nextTick();
    expect(wrapper.emitted('clear')).toHaveLength(1);
  });

  it('opens album popover immediately on mouse hover, survives hover bridge, pins on click, and closes on sibling hover or leave delay', async () => {
    vi.useFakeTimers();
    try {
      wrapper = mount(FloatingMultiselectBar, {
        props: {
          count: 3,
          open: true,
          teleportDisabled: true,
          albums: [{ id: 'alb-1', name: 'Отпуск' }],
        },
        attachTo: document.body,
      });

      const makeMousePointer = (type: string) => {
        const ev = new Event(type, { bubbles: false });
        Object.defineProperty(ev, 'pointerType', { value: 'mouse' });
        return ev;
      };

      const albumBtn = wrapper.get('[data-multiselect-action="album"]');
      const shareBtn = wrapper.get('[data-multiselect-action="share"]');

      // 1. Hovering "В альбом" opens popover immediately without clicking
      albumBtn.element.dispatchEvent(makeMousePointer('pointerenter'));
      await nextTick();
      expect(wrapper.find('[data-multiselect-album-menu]').exists()).toBe(true);
      expect(wrapper.emitted('open-album-menu')).toHaveLength(1);

      // 2. Moving into popover cancels close timer
      albumBtn.element.dispatchEvent(makeMousePointer('pointerleave'));
      wrapper.get('[data-multiselect-album-menu]').element.dispatchEvent(makeMousePointer('pointerenter'));
      vi.advanceTimersByTime(300);
      await nextTick();
      expect(wrapper.find('[data-multiselect-album-menu]').exists()).toBe(true);

      // 3. Moving to a sibling button ("Доступ") closes hover-opened popover immediately
      shareBtn.element.dispatchEvent(makeMousePointer('pointerenter'));
      await nextTick();
      expect(wrapper.find('[data-multiselect-album-menu]').exists()).toBe(false);

      // 4. Hover-then-click pins the popover open instead of immediately slamming it shut
      albumBtn.element.dispatchEvent(makeMousePointer('pointerenter'));
      await nextTick();
      await albumBtn.trigger('click');
      albumBtn.element.dispatchEvent(makeMousePointer('pointerleave'));
      vi.advanceTimersByTime(300);
      await nextTick();
      expect(wrapper.find('[data-multiselect-album-menu]').exists()).toBe(true);

      // Second click closes pinned popover
      await albumBtn.trigger('click');
      await nextTick();
      expect(wrapper.find('[data-multiselect-album-menu]').exists()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
