// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HoldToConfirm from './HoldToConfirm.vue';

function mountHold() {
  return mount(HoldToConfirm, { props: { label: 'Hold me' }, attachTo: document.body });
}

describe('HoldToConfirm', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('confirms only after 1.6 s of pointer hold', async () => {
    const w = mountHold();
    await w.trigger('pointerdown');
    expect(w.attributes('data-holding')).toBe('true');
    vi.advanceTimersByTime(1599);
    expect(w.emitted('confirm')).toBeUndefined();
    vi.advanceTimersByTime(2);
    expect(w.emitted('confirm')).toHaveLength(1);
    await w.vm.$nextTick();
    expect(w.attributes('data-holding')).toBe('false');
    w.unmount();
  });

  it('a plain click never confirms', async () => {
    const w = mountHold();
    await w.trigger('click');
    vi.advanceTimersByTime(5000);
    expect(w.emitted('confirm')).toBeUndefined();
    w.unmount();
  });

  for (const [name, fire] of [
    ['pointer release', (w: ReturnType<typeof mountHold>) => w.trigger('pointerup')],
    ['pointer leave', (w: ReturnType<typeof mountHold>) => w.trigger('pointerleave')],
    ['pointer cancel', (w: ReturnType<typeof mountHold>) => w.trigger('pointercancel')],
    ['blur', (w: ReturnType<typeof mountHold>) => w.trigger('blur')],
  ] as const) {
    it(`cancels on ${name}`, async () => {
      const w = mountHold();
      await w.trigger('pointerdown');
      vi.advanceTimersByTime(800);
      await fire(w);
      await w.vm.$nextTick();
      expect(w.attributes('data-holding')).toBe('false');
      vi.advanceTimersByTime(3000);
      expect(w.emitted('confirm')).toBeUndefined();
      w.unmount();
    });
  }

  it('cancels when the window is hidden', async () => {
    const w = mountHold();
    await w.trigger('pointerdown');
    vi.advanceTimersByTime(500);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    vi.advanceTimersByTime(3000);
    expect(w.emitted('confirm')).toBeUndefined();
    w.unmount();
  });

  it('cancels when the window loses focus', async () => {
    const w = mountHold();
    await w.trigger('pointerdown');
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(3000);
    expect(w.emitted('confirm')).toBeUndefined();
    w.unmount();
  });

  for (const key of [' ', 'Enter']) {
    it(`works from the keyboard (hold ${JSON.stringify(key)}), ignores key repeat`, async () => {
      const w = mountHold();
      await w.trigger('keydown', { key });
      vi.advanceTimersByTime(1000);
      await w.trigger('keydown', { key, repeat: true });
      vi.advanceTimersByTime(700);
      expect(w.emitted('confirm')).toHaveLength(1);
      w.unmount();
    });

    it(`cancels on keyup of ${JSON.stringify(key)}`, async () => {
      const w = mountHold();
      await w.trigger('keydown', { key });
      vi.advanceTimersByTime(900);
      await w.trigger('keyup', { key });
      vi.advanceTimersByTime(3000);
      expect(w.emitted('confirm')).toBeUndefined();
      w.unmount();
    });
  }

  it('cancels a Space hold on keyup of Enter too (any confirm key)', async () => {
    const w = mountHold();
    await w.trigger('keydown', { key: ' ' });
    await w.trigger('keyup', { key: 'Enter' });
    vi.advanceTimersByTime(3000);
    expect(w.emitted('confirm')).toBeUndefined();
    w.unmount();
  });

  it('does nothing while disabled and stops the timer on unmount', async () => {
    const d = mount(HoldToConfirm, { props: { label: 'x', disabled: true } });
    await d.trigger('pointerdown');
    vi.advanceTimersByTime(3000);
    expect(d.emitted('confirm')).toBeUndefined();
    const w = mountHold();
    await w.trigger('pointerdown');
    w.unmount();
    vi.advanceTimersByTime(3000);
    expect(w.emitted('confirm')).toBeUndefined();
  });

  it('does not confirm when the button became disabled during the hold', async () => {
    const w = mountHold();
    await w.trigger('pointerdown');
    vi.advanceTimersByTime(800);
    await w.setProps({ disabled: true });
    vi.advanceTimersByTime(1000);
    expect(w.emitted('confirm')).toBeUndefined();
    w.unmount();
  });

  it('emits start when a hold begins', async () => {
    const w = mountHold();
    await w.trigger('pointerdown');
    expect(w.emitted('start')).toHaveLength(1);
    w.unmount();
  });

  it('takes the pointer and cancels when a touch moves off the button', async () => {
    const w = mountHold();
    const el = w.element as HTMLElement;
    const capture = vi.fn();
    (el as unknown as { setPointerCapture: unknown }).setPointerCapture = capture;
    el.getBoundingClientRect = () => ({ left: 10, right: 110, top: 10, bottom: 50, width: 100, height: 40, x: 10, y: 10, toJSON() {} }) as DOMRect;
    await w.trigger('pointerdown', { pointerId: 7 });
    expect(capture).toHaveBeenCalled();
    el.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 30 }));
    await w.vm.$nextTick();
    expect(w.attributes('data-holding')).toBe('true');
    el.dispatchEvent(new MouseEvent('pointermove', { clientX: 300, clientY: 30 }));
    await w.vm.$nextTick();
    expect(w.attributes('data-holding')).toBe('false');
    vi.advanceTimersByTime(3000);
    expect(w.emitted('confirm')).toBeUndefined();
    w.unmount();
  });
});
