// @vitest-environment jsdom

import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PhotosScrubber, { type ScrubGroup } from './PhotosScrubber.vue';

const groups: ScrubGroup[] = [
  { key: '2026-10', count: 100, label: 'Октябрь 2026', short: '2026' },
  { key: '2026-09', count: 300, label: 'Сентябрь 2026', short: '2026' },
  { key: '2025-12', count: 600, label: 'Декабрь 2025', short: '2025' },
];

/** jsdom has no PointerEvent; a MouseEvent with a pointer type name carries clientY the same way. */
async function fire(w: VueWrapper, type: string, clientY = 0): Promise<void> {
  w.element.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));
  await nextTick();
}

function mountScrubber(extra: Record<string, unknown> = {}) {
  const w = mount(PhotosScrubber, {
    props: { groups, kind: 'date', current: null, ...extra },
    attachTo: document.body,
  });
  const el = w.element as HTMLElement;
  el.getBoundingClientRect = () =>
    ({ top: 100, left: 0, right: 56, bottom: 700, width: 56, height: 600, x: 0, y: 100, toJSON() {} }) as DOMRect;
  return w;
}

describe('PhotosScrubber', () => {
  it('scrubber click scrolls to group', async () => {
    const w = mountScrubber();
    // y = 100 + 300 = 400 -> rail fraction .5 -> second group starts at .1, size .3 => third group (starts .4)
    await fire(w, 'pointerdown', 400);
    expect(w.emitted('jump')).toHaveLength(1);
    const [key, frac] = w.emitted('jump')![0] as [string, number];
    expect(key).toBe('2025-12');
    expect(frac).toBeCloseTo((0.5 - 0.4) / 0.6, 3);
    w.unmount();
  });

  it('drag emits jumps, plain move only shows the hover label', async () => {
    const w = mountScrubber();
    await fire(w, 'pointermove', 170);
    expect(w.emitted('jump')).toBeUndefined();
    expect(w.get('[data-testid="scrub-hover"]').text()).toBe('Сентябрь 2026');
    await fire(w, 'pointerdown', 110);
    await fire(w, 'pointermove', 300);
    expect(w.emitted('jump')!.length).toBe(2);
    await fire(w, 'pointerup');
    await fire(w, 'pointermove', 500);
    expect(w.emitted('jump')!.length).toBe(2);
    w.unmount();
  });

  it('marks the current place and uses the hover label callback', async () => {
    const w = mountScrubber({
      current: { key: '2026-09', frac: 0.5 },
      hoverLabel: (key: string, frac: number) => `${key}@${frac.toFixed(1)}`,
    });
    const top = (w.get('[data-testid="scrub-now"]').element as HTMLElement).style.top;
    expect(parseFloat(top)).toBeCloseTo((0.1 + 0.5 * 0.3) * 100, 3);
    await fire(w, 'pointermove', 100);
    expect(w.get('[data-testid="scrub-hover"]').text()).toBe('2026-10@0.0');
    w.unmount();
  });

  it('shows each year once on the rail', () => {
    const w = mountScrubber();
    const labels = w.findAll('.scrub-year').map((n) => n.text());
    expect(labels).toEqual(['2026', '2025']);
    w.unmount();
  });
  it('is a keyboard-operable slider', async () => {
    const w = mountScrubber({ current: { key: '2026-09', frac: 0.2 } });
    expect(w.attributes('role')).toBe('slider');
    expect(w.attributes('tabindex')).toBe('0');
    expect(w.attributes('aria-valuetext')).toBe('Сентябрь 2026');
    await w.trigger('keydown', { key: 'ArrowUp' });
    await w.trigger('keydown', { key: 'ArrowDown' });
    await w.trigger('keydown', { key: 'Home' });
    await w.trigger('keydown', { key: 'End' });
    await w.trigger('keydown', { key: 'PageDown' });
    await w.trigger('keydown', { key: 'PageUp' });
    expect(w.emitted('jump')).toEqual([
      ['2026-10', 0],
      ['2025-12', 0],
      ['2026-10', 0],
      ['2025-12', 0],
      ['2025-12', 0],
      ['2026-10', 0],
    ]);
    w.unmount();
  });

  it('emits tick haptic when crossing date headers during drag', async () => {
    const haptics: string[] = [];
    const onHaptic = (e: Event) => haptics.push((e as CustomEvent).detail?.kind);
    window.addEventListener('qspace:haptic', onHaptic);

    const w = mountScrubber();
    await fire(w, 'pointerdown', 110); // 2026-10
    await fire(w, 'pointermove', 220); // 2026-09 -> tick
    await fire(w, 'pointermove', 450); // 2025-12 -> tick
    await fire(w, 'pointerup', 450);
    expect(haptics).toEqual(['tick', 'tick']);

    window.removeEventListener('qspace:haptic', onHaptic);
    w.unmount();
  });
  describe('overlay mode (phones): floats over the feed like Google Photos', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    async function fireOn(el: Element, type: string, clientY = 0): Promise<void> {
      el.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));
      await nextTick();
    }

    it('rests out of the way: no thumb, no years, a tap on the rail does not jump', async () => {
      const w = mountScrubber({ overlay: true, current: { key: '2026-09', frac: 0.5 }, activity: 0 });
      expect(w.classes()).toContain('is-overlay');
      expect(w.find('[data-testid="scrub-thumb"]').classes()).not.toContain('is-awake');
      expect(w.findAll('.scrub-year')).toHaveLength(0);
      expect(w.find('[data-testid="scrub-now"]').exists()).toBe(false);
      await fire(w, 'pointerdown', 400);
      expect(w.emitted('jump')).toBeUndefined();
      w.unmount();
    });

    it('scrolling wakes the thumb, it fades after a quiet pause', async () => {
      vi.useFakeTimers();
      const w = mountScrubber({ overlay: true, current: { key: '2026-09', frac: 0.5 }, activity: 0 });
      await w.setProps({ activity: 1 });
      expect(w.get('[data-testid="scrub-thumb"]').classes()).toContain('is-awake');
      vi.advanceTimersByTime(1000);
      await w.setProps({ activity: 2 });
      vi.advanceTimersByTime(1000);
      await nextTick();
      expect(w.get('[data-testid="scrub-thumb"]').classes()).toContain('is-awake');
      vi.advanceTimersByTime(800);
      await nextTick();
      expect(w.get('[data-testid="scrub-thumb"]').classes()).not.toContain('is-awake');
      w.unmount();
    });

    it('dragging the thumb shows the year rail and scrubs without jumping on grab', async () => {
      vi.useFakeTimers();
      // thumb centre: rail top 100 + 22 + (0.1 + 0.5 * 0.3) * (600 - 44) = 261
      const w = mountScrubber({ overlay: true, current: { key: '2026-09', frac: 0.5 }, activity: 0 });
      await w.setProps({ activity: 1 });
      const thumb = w.get('[data-testid="scrub-thumb"]').element;
      await fireOn(thumb, 'pointerdown', 271);
      expect(w.emitted('jump')).toBeUndefined();
      expect(w.classes()).toContain('drag');
      expect(w.findAll('.scrub-year').map((n) => n.text())).toEqual(['2026', '2025']);
      // finger 10px below the thumb centre; moving to 410 puts the centre at 300 = 22 + .5 * 556 -> 2025-12
      await fireOn(thumb, 'pointermove', 410);
      const [key, frac] = w.emitted('jump')![0] as [string, number];
      expect(key).toBe('2025-12');
      expect(frac).toBeCloseTo((0.5 - 0.4) / 0.6, 3);
      expect(w.get('[data-testid="scrub-hover"]').text()).toBe('Декабрь 2025');
      await fireOn(thumb, 'pointerup', 410);
      expect(w.classes()).not.toContain('drag');
      expect(w.get('[data-testid="scrub-thumb"]').classes()).toContain('is-awake');
      vi.advanceTimersByTime(2000);
      await nextTick();
      expect(w.get('[data-testid="scrub-thumb"]').classes()).not.toContain('is-awake');
      w.unmount();
    });

    it('a sleeping thumb cannot be grabbed', async () => {
      const w = mountScrubber({ overlay: true, current: { key: '2026-09', frac: 0.5 }, activity: 0 });
      const thumb = w.get('[data-testid="scrub-thumb"]').element;
      await fireOn(thumb, 'pointerdown', 250);
      await fireOn(thumb, 'pointermove', 400);
      expect(w.emitted('jump')).toBeUndefined();
      w.unmount();
    });
      it('reaches both ends of the feed and does not jump on a grab at the end', async () => {
      vi.useFakeTimers();
      // at the very bottom the thumb centre is 100 + 600 - 22 = 678
      const w = mountScrubber({ overlay: true, current: { key: '2025-12', frac: 1 }, activity: 0 });
      await w.setProps({ activity: 1 });
      const thumb = w.get('[data-testid="scrub-thumb"]').element;
      await fireOn(thumb, 'pointerdown', 678);
      await fireOn(thumb, 'pointermove', 679);
      let [key, frac] = w.emitted('jump')!.slice(-1)[0] as [string, number];
      expect(key).toBe('2025-12');
      expect(frac).toBeGreaterThan(0.99);
      await fireOn(thumb, 'pointermove', 40);
      [key, frac] = w.emitted('jump')!.slice(-1)[0] as [string, number];
      expect(key).toBe('2026-10');
      expect(frac).toBe(0);
      await fireOn(thumb, 'pointerup', 40);
      w.unmount();
    });

    it('a second finger on the rail neither ends nor restarts the drag', async () => {
      vi.useFakeTimers();
      const w = mountScrubber({ overlay: true, current: { key: '2026-09', frac: 0.5 }, activity: 0 });
      await w.setProps({ activity: 1 });
      const thumb = w.get('[data-testid="scrub-thumb"]').element;
      const firePid = async (el: Element, type: string, clientY: number, pointerId: number) => {
        const ev = new MouseEvent(type, { clientY, bubbles: true });
        Object.defineProperty(ev, 'pointerId', { value: pointerId });
        Object.defineProperty(ev, 'pointerType', { value: 'touch' });
        el.dispatchEvent(ev);
        await nextTick();
      };
      await firePid(thumb, 'pointerdown', 261, 1);
      await firePid(w.element, 'pointerdown', 600, 2);
      await firePid(w.element, 'pointerup', 600, 2);
      expect(w.classes()).toContain('drag');
      await firePid(thumb, 'pointermove', 400, 1);
      expect(w.emitted('jump')).toHaveLength(1);
      await firePid(thumb, 'pointerup', 400, 1);
      expect(w.classes()).not.toContain('drag');
      w.unmount();
    });
  });
});
