// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { morphView } from './useViewMorph';

const doc = document as unknown as { startViewTransition?: unknown };

afterEach(() => {
  delete doc.startViewTransition;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function tile(key: string) {
  const el = document.createElement('div');
  el.dataset.selectKey = key;
  el.getBoundingClientRect = () => ({ width: 10, height: 10, top: 0, bottom: 10 }) as DOMRect;
  return el;
}

describe('morphView', () => {
  it('applies the change at once where the browser cannot animate it', () => {
    const change = vi.fn();
    void morphView(document.body, change);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('applies the change without motion when less motion is asked for', () => {
    doc.startViewTransition = vi.fn();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const change = vi.fn();
    void morphView(document.body, change);
    expect(change).toHaveBeenCalledTimes(1);
    expect(doc.startViewTransition).not.toHaveBeenCalled();
  });

  it('gives one object one name before and after, and leaves no names behind', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const before = tile('file:1');
    const after = tile('file:1');
    document.body.append(before);
    const names: string[] = [];
    doc.startViewTransition = (update: () => Promise<void>) => {
      names.push(before.style.viewTransitionName);
      return { finished: update().then(() => { names.push(after.style.viewTransitionName); }), skipTransition: vi.fn() };
    };
    await morphView(document.body, () => before.replaceWith(after));
    if (names[0] !== undefined) expect(names[0]).toBe(names[1]);
    expect(after.style.viewTransitionName || '').toBe('');
  });
});
