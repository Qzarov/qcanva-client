// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWinterTheme } from './useWinterTheme';
import { useFrostShake } from './useFrostShake';

const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
const burst = () => document.querySelector('.winter-frost-burst');
let dispose: (() => void) | undefined;

function render({ reduced = false, frost = true, animations = true } = {}) {
  vi.useFakeTimers();
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value: animations ? vi.fn() : undefined,
  });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('prefers-reduced-motion'),
  }));
  const style = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    if (pseudo !== '::before') return style(element);
    const result = document.createElement('div').style;
    if (frost && element.matches('.canvas-card, .dashboard-add-option')) {
      result.setProperty('--winter-frost', ' 1 ');
    }
    return result;
  });

  const wrapper = mount({
    setup() { useFrostShake(); },
    template: `
      <div class="dashboard-view winter-dashboard">
        <div class="dashboard-shell">
          <div class="dash-grid">
            <article class="canvas-card" tabindex="0">
              <span>Document</span>
              <button>Menu</button>
              <div class="card-menu"></div>
              <input />
              <a href="#details">Details</a>
            </article>
          </div>
        </div>
        <div class="dashboard-add-dialog winter-enabled">
          <button class="dashboard-add-option">Add</button>
        </div>
      </div>`,
  }, { attachTo: document.body });
  dispose = () => wrapper.unmount();
  return wrapper;
}

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.runOnlyPendingTimers();
  if (originalAnimate) Object.defineProperty(Element.prototype, 'animate', originalAnimate);
  else Reflect.deleteProperty(Element.prototype, 'animate');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useFrostShake', () => {
  it('shakes the decorated parent without preventing the card action and restores it after 800 ms', async () => {
    const card = render().get('.canvas-card');
    const action = vi.fn();
    card.element.addEventListener('click', action);
    await card.get('span').trigger('click');
    expect(action).toHaveBeenCalledOnce();
    expect(card.attributes('data-frost-shaken')).toBe('true');
    expect(burst()?.getAttribute('aria-hidden')).toBe('true');
    await card.trigger('click');
    expect(document.querySelectorAll('.winter-frost-burst')).toHaveLength(1);
    vi.advanceTimersByTime(799);
    expect(card.attributes('data-frost-shaken')).toBe('true');
    vi.advanceTimersByTime(1);
    expect(card.attributes('data-frost-shaken')).toBeUndefined();
    expect(burst()).toBeNull();
  });

  it('supports Enter on a focusable card and ignores key repeats', async () => {
    const card = render().get('.canvas-card');
    await card.trigger('keydown', { key: 'Enter', repeat: true });
    expect(burst()).toBeNull();
    await card.trigger('keydown', { key: 'Enter' });
    expect(card.attributes('data-frost-shaken')).toBe('true');
  });

  it('leaves nested controls and modified clicks alone', async () => {
    const card = render().get('.canvas-card');
    for (const selector of ['button', 'input', 'a', '.card-menu']) {
      await card.get(selector).trigger('click');
    }
    await card.trigger('click', { ctrlKey: true });
    expect(card.attributes('data-frost-shaken')).toBeUndefined();
    expect(burst()).toBeNull();
  });

  it('honours a change to the shared winter setting immediately', async () => {
    const { winterEnabled } = useWinterTheme();
    const card = render().get('.canvas-card');
    const initial = winterEnabled.value;
    try {
      winterEnabled.value = false;
      await card.trigger('click');
      expect(burst()).toBeNull();
    } finally {
      winterEnabled.value = initial;
    }
  });

  it.each([{ reduced: true }, { frost: false }, { animations: false }])('skips the effect for %o', async (options) => {
    const card = render(options).get('.canvas-card');
    await card.trigger('click');
    expect(card.attributes('data-frost-shaken')).toBeUndefined();
    expect(burst()).toBeNull();
  });

  it('finishes a burst after navigation and removes the delegated handlers', async () => {
    const tile = render().get('.dashboard-add-option');
    await tile.trigger('click');
    expect(burst()).not.toBeNull();
    dispose?.();
    dispose = undefined;
    expect(burst()).not.toBeNull();
    vi.advanceTimersByTime(800);
    expect(burst()).toBeNull();
    expect(tile.attributes('data-frost-shaken')).toBeUndefined();
    document.body.append(tile.element);
    try {
      await tile.trigger('click');
      expect(burst()).toBeNull();
    } finally {
      tile.element.remove();
    }
  });
});
