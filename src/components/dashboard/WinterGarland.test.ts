// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import WinterGarland from './WinterGarland.vue';

function createPointerEvent(
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  clientX: number,
  clientY: number,
  pointerType = 'touch',
  pointerId = 1,
): PointerEvent {
  const evt = Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }), {
    pointerType,
    pointerId,
  });
  return evt as unknown as PointerEvent;
}

function mockGarlandRect(el: Element, rect: Partial<DOMRect> = {}): DOMRect {
  const full: DOMRect = {
    left: 0,
    top: 60,
    right: 600,
    bottom: 84,
    width: 600,
    height: 24,
    x: 0,
    y: 60,
    toJSON() {
      return this;
    },
    ...rect,
  };
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(full);
  return full;
}

function mountHeaderGarland() {
  const Host = defineComponent({
    components: { WinterGarland },
    template: `
      <div class="shell-host">
        <header class="header-bar">
          <button type="button" class="header-btn">Action</button>
          <span class="header-spacer">Spacer</span>
          <WinterGarland header />
        </header>
        <div class="below-area">Content</div>
      </div>
    `,
  });
  const wrapper = mount(Host, { attachTo: document.body });
  const garlandEl = wrapper.find('.garland').element;
  mockGarlandRect(garlandEl);
  return {
    wrapper,
    hostEl: wrapper.find('.shell-host').element as HTMLElement,
    headerBtn: wrapper.find('.header-btn').element as HTMLElement,
    headerSpacer: wrapper.find('.header-spacer').element as HTMLElement,
    belowArea: wrapper.find('.below-area').element as HTMLElement,
  };
}

describe('WinterGarland', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('lights a bulb temporarily for ~2400ms on tap with neighbor twinkle, then fades out', async () => {
    const { wrapper, belowArea } = mountHeaderGarland();
    // 6 spans across 600px -> each span is 100px wide; sockets at 0.16, 0.5, 0.84.
    // Lamp index 4 is span 1, socket 1 -> x = 150, y = 60 + 12 = 72.
    belowArea.dispatchEvent(createPointerEvent('pointerdown', 152, 72, 'touch', 1));
    belowArea.dispatchEvent(createPointerEvent('pointerup', 154, 73, 'touch', 1));
    await nextTick();

    const lamps = wrapper.findAll('.lamp');
    expect(lamps[4]?.classes()).toContain('lit');
    expect(lamps[4]?.classes()).toContain('tap-lit');
    expect(lamps[3]?.classes()).toContain('twinkle');
    expect(lamps[5]?.classes()).toContain('twinkle');

    // Twinkle clears after ~750ms while the tapped lamp stays lit.
    vi.advanceTimersByTime(800);
    await nextTick();
    expect(lamps[4]?.classes()).toContain('lit');
    expect(lamps[3]?.classes()).not.toContain('twinkle');
    expect(lamps[5]?.classes()).not.toContain('twinkle');

    // Still lit at 2200ms, then fades out after 2400ms.
    vi.advanceTimersByTime(1400);
    await nextTick();
    expect(lamps[4]?.classes()).toContain('lit');

    vi.advanceTimersByTime(250);
    await nextTick();
    expect(lamps[4]?.classes()).not.toContain('lit');
    expect(lamps[4]?.classes()).not.toContain('tap-lit');

    wrapper.unmount();
  });

  it('supports lighting multiple bulbs simultaneously with independent expiry timers', async () => {
    const { wrapper, belowArea } = mountHeaderGarland();
    const lamps = wrapper.findAll('.lamp');

    // Tap lamp 1 (span 0, socket 0.5 -> x = 50).
    belowArea.dispatchEvent(createPointerEvent('pointerdown', 50, 70, 'mouse', 1));
    belowArea.dispatchEvent(createPointerEvent('pointerup', 50, 70, 'mouse', 1));
    await nextTick();
    expect(lamps[1]?.classes()).toContain('lit');

    // 1000ms later, tap lamp 10 (span 3, socket 0.5 -> x = 350).
    vi.advanceTimersByTime(1000);
    belowArea.dispatchEvent(createPointerEvent('pointerdown', 350, 70, 'mouse', 2));
    belowArea.dispatchEvent(createPointerEvent('pointerup', 350, 70, 'mouse', 2));
    await nextTick();

    expect(lamps[1]?.classes()).toContain('lit');
    expect(lamps[10]?.classes()).toContain('lit');

    // At t = 2500ms, lamp 1 expires while lamp 10 remains lit.
    vi.advanceTimersByTime(1500);
    await nextTick();
    expect(lamps[1]?.classes()).not.toContain('lit');
    expect(lamps[10]?.classes()).toContain('lit');

    // At t = 3500ms, lamp 10 also expires.
    vi.advanceTimersByTime(1000);
    await nextTick();
    expect(lamps[10]?.classes()).not.toContain('lit');

    wrapper.unmount();
  });

  it('ignores drags >= 10px, interactive header buttons above garland edge, and modal-occluded taps', async () => {
    const { wrapper, headerBtn, headerSpacer, belowArea } = mountHeaderGarland();
    const lamps = wrapper.findAll('.lamp');

    // 1. Drag >= 10px does not trigger tap-lit.
    belowArea.dispatchEvent(createPointerEvent('pointerdown', 150, 72, 'touch', 3));
    belowArea.dispatchEvent(createPointerEvent('pointermove', 165, 72, 'touch', 3));
    belowArea.dispatchEvent(createPointerEvent('pointerup', 165, 72, 'touch', 3));
    await nextTick();
    expect(lamps.some((lamp) => lamp.classes().includes('tap-lit'))).toBe(false);

    // 2. Tap on an interactive button inside header with y < 0 (y = -4 -> clientY = 56) is ignored.
    headerBtn.dispatchEvent(createPointerEvent('pointerdown', 150, 56, 'mouse', 4));
    headerBtn.dispatchEvent(createPointerEvent('pointerup', 150, 56, 'mouse', 4));
    await nextTick();
    expect(lamps[4]?.classes()).not.toContain('tap-lit');

    // 3. Tap on non-interactive header space with y in -8..0 still lights the bulb.
    headerSpacer.dispatchEvent(createPointerEvent('pointerdown', 150, 56, 'mouse', 5));
    headerSpacer.dispatchEvent(createPointerEvent('pointerup', 150, 56, 'mouse', 5));
    await nextTick();
    expect(lamps[4]?.classes()).toContain('tap-lit');

    // Clear lamp 4, then open a modal above the header and verify topLayerGuard blocks tap.
    vi.advanceTimersByTime(2500);
    await nextTick();
    expect(lamps[4]?.classes()).not.toContain('tap-lit');

    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);

    belowArea.dispatchEvent(createPointerEvent('pointerdown', 150, 72, 'touch', 6));
    belowArea.dispatchEvent(createPointerEvent('pointerup', 150, 72, 'touch', 6));
    await nextTick();
    expect(lamps[4]?.classes()).not.toContain('tap-lit');

    modal.remove();
    wrapper.unmount();
  });

  it('preserves hover pointermove tracking alongside tap-to-light', async () => {
    const { wrapper, belowArea } = mountHeaderGarland();
    const lamps = wrapper.findAll('.lamp');

    belowArea.dispatchEvent(createPointerEvent('pointermove', 250, 70, 'mouse', 1));
    await nextTick();
    // Span 2, socket 0.5 -> index 7.
    expect(lamps[7]?.classes()).toContain('lit');

    belowArea.dispatchEvent(createPointerEvent('pointermove', 250, 140, 'mouse', 1));
    await nextTick();
    expect(lamps[7]?.classes()).not.toContain('lit');

    wrapper.unmount();
  });

  it('ignores popup-dismissal taps, 2-finger touches, and nested header wrapper buttons above garland edge', async () => {
    const Host = defineComponent({
      components: { WinterGarland },
      template: `
        <div class="shell-host">
          <header class="wl-topbar">
            <button type="button" class="wl-tool-btn">Tool</button>
            <div class="wl-garland-host">
              <WinterGarland header />
            </div>
          </header>
          <div class="below-area">Content</div>
        </div>
      `,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    const garlandEl = wrapper.find('.garland').element;
    mockGarlandRect(garlandEl);
    const toolBtn = wrapper.find('.wl-tool-btn').element as HTMLElement;
    const lamps = wrapper.findAll('.lamp');

    // 1. Nested .wl-garland-host inside <header class="wl-topbar"> still ignores .wl-tool-btn at y < 0.
    toolBtn.dispatchEvent(createPointerEvent('pointerdown', 150, 56, 'mouse', 10));
    toolBtn.dispatchEvent(createPointerEvent('pointerup', 150, 56, 'mouse', 10));
    await nextTick();
    expect(lamps[4]?.classes()).not.toContain('tap-lit');
    wrapper.unmount();

    // 2. Popup-dismissal tap & 2-finger touch on standard header host (where a normal tap lights lamp 4).
    const standard = mountHeaderGarland();
    const stdLamps = standard.wrapper.findAll('.lamp');

    const popup = document.createElement('div');
    popup.setAttribute('role', 'menu');
    document.body.appendChild(popup);
    standard.belowArea.dispatchEvent(createPointerEvent('pointerdown', 150, 72, 'mouse', 11));
    popup.remove();
    standard.belowArea.dispatchEvent(createPointerEvent('pointerup', 150, 72, 'mouse', 11));
    await nextTick();
    expect(stdLamps[4]?.classes()).not.toContain('tap-lit');

    // 3. Second touch finger cancels tap.
    standard.belowArea.dispatchEvent(createPointerEvent('pointerdown', 150, 72, 'touch', 12));
    standard.belowArea.dispatchEvent(createPointerEvent('pointerdown', 250, 72, 'touch', 13));
    standard.belowArea.dispatchEvent(createPointerEvent('pointerup', 150, 72, 'touch', 12));
    await nextTick();
    expect(stdLamps[4]?.classes()).not.toContain('tap-lit');

    standard.wrapper.unmount();
  });
});
