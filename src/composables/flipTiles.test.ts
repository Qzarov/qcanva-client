// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createZoomLayers } from './flipTiles';

type Frames = Array<Record<string, unknown>>;

function wall() {
  const host = document.body.appendChild(document.createElement('div'));
  const viewport = host.appendChild(document.createElement('div'));
  const content = viewport.appendChild(document.createElement('div'));
  content.innerHTML = '<div class="row"><div data-file-id="a" tabindex="0"></div></div>';
  const box = { left: 0, top: 0, right: 400, bottom: 600, width: 400, height: 600 } as DOMRect;
  for (const el of [host, viewport, content, content.firstElementChild!]) el.getBoundingClientRect = () => box;
  return { host, viewport, content };
}

describe('createZoomLayers', () => {
  const moves: Array<{ el: Element; frames: Frames }> = [];
  const animate = function (this: Element, frames: Frames) {
    moves.push({ el: this, frames });
    return { cancel: vi.fn(), onfinish: null } as unknown as Animation;
  };

  afterEach(() => {
    moves.length = 0;
    delete (Element.prototype as { animate?: unknown }).animate;
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  const run = (k: number, layers = createZoomLayers()) => {
    const parts = wall();
    layers.run({ ...parts, rowSelector: '.row', focal: { x: 200, y: 300 }, change: () => k });
    return { ...parts, layers };
  };

  it('moves two layers whatever the number of tiles, about the focal point', () => {
    (Element.prototype as { animate?: unknown }).animate = animate;
    const { host, content, layers } = run(2);
    const ghost = host.querySelector('.pf-zoom-ghost')!;
    expect(ghost.hasAttribute('inert')).toBe(true);
    expect(ghost.querySelector('[data-file-id], [tabindex]')).toBeNull();
    const fresh = moves.find((m) => m.el === content)!.frames;
    // The new wall comes from the old size with the focal point where it was.
    expect(fresh[0]!.transform).toBe('translate(100px, 150px) scale(0.5)');
    expect(fresh[1]!.transform).toBe('translate(0px, 0px) scale(1)');
    expect(moves).toHaveLength(3);
    layers.clear();
    expect(host.querySelector('.pf-zoom-ghost')).toBeNull();
  });

  it('keeps no picture when the tiles keep their size', () => {
    (Element.prototype as { animate?: unknown }).animate = animate;
    const { host } = run(1);
    expect(host.querySelector('.pf-zoom-ghost')).toBeNull();
    expect(moves).toHaveLength(0);
  });

  it('only fades under reduced motion', () => {
    (Element.prototype as { animate?: unknown }).animate = animate;
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    run(2);
    expect(moves).toHaveLength(1);
    expect(moves[0]!.frames[0]).toEqual({ opacity: 1 });
  });
});
