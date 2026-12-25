import { nextTick } from 'vue';

/** More moving pictures than this cost a phone its frames. */
const MAX_MOVING = 60;
const TIMING = { duration: 320, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' } as const;
/** The old picture is gone before the new one has settled. */
const FADE = { duration: 240, easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)', fill: 'forwards' } as const;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

type Tile = { el: HTMLElement; box: DOMRect; seen: boolean };

/** Tiles on the screen and a screen around it: one that comes from outside has a place to come from. */
function nearScreen(root: ParentNode, attribute: string): Map<string, Tile> {
  const found = new Map<string, Tile>();
  const height = window.innerHeight;
  for (const el of root.querySelectorAll<HTMLElement>(`[${attribute}]`)) {
    const box = el.getBoundingClientRect();
    if (!box.width || box.bottom <= -height || box.top >= 2 * height) continue;
    found.set(el.getAttribute(attribute)!, { el, box, seen: box.bottom > 0 && box.top < height });
  }
  return found;
}

/**
 * Changes how many tiles stand in a row so that every tile on the screen grows or shrinks into its
 * new place. Called again on the way, it goes on from where the tiles are: a pinch may take several
 * steps without a jump.
 */
export async function flipTiles(root: ParentNode | null | undefined, attribute: string, change: () => void): Promise<void> {
  if (!root || typeof Element.prototype.animate !== 'function' || reducedMotion()) {
    change();
    return;
  }
  const before = nearScreen(root, attribute);
  change();
  await nextTick();
  for (const { el } of before.values()) for (const animation of el.getAnimations()) if (animation.id === 'flip-tile') animation.cancel();
  let moving = 0;
  for (const [key, { el, box, seen }] of nearScreen(root, attribute)) {
    const old = before.get(key);
    // Also the ones leaving the screen: they slide out instead of vanishing.
    if (!seen && !old?.seen) continue;
    if (++moving > MAX_MOVING) break;
    const from = old?.box;
    const frames = from
      ? [{ transformOrigin: '0 0', transform: `translate(${from.left - box.left}px, ${from.top - box.top}px) scale(${from.width / box.width}, ${from.height / box.height})` }, { transformOrigin: '0 0', transform: 'none' }]
      : [{ opacity: 0 }, { opacity: 1 }];
    el.animate(frames, { ...TIMING, id: 'flip-tile' });
  }
}

/*
 * A wall of photos is too much to move tile by tile, and it draws only the rows near the screen.
 * There two layers move instead: a picture of the old wall grows (or shrinks) away about the point
 * under the fingers while the new wall arrives from the old size. Both only scale and fade.
 */

/** Two pictures at most: a third press drops the oldest one. */
const MAX_GHOSTS = 2;
/** A slider sends steps faster than a picture is worth taking. */
const GHOST_EVERY_MS = 90;

/** `screen = origin + shift + scale * point`, the origin being where the layer lies untransformed. */
type Pose = { s: number; x: number; y: number };
const REST: Pose = { s: 1, x: 0, y: 0 };
const transformOf = (p: Pose) => `translate(${p.x}px, ${p.y}px) scale(${p.s})`;

function poseOf(el: HTMLElement): Pose {
  const m = /^matrix\(([^)]+)\)$/.exec(getComputedStyle(el).transform)?.[1]?.split(',').map(Number);
  return m ? { s: m[0]!, x: m[4]!, y: m[5]! } : REST;
}

export interface ZoomLayersOptions {
  /** Where the pictures of the old wall are laid: a positioned ancestor of the viewport. */
  host: HTMLElement;
  /** The scrolling box; nothing is drawn outside it. */
  viewport: HTMLElement;
  /** The layer the rows lie in. */
  content: HTMLElement;
  rowSelector: string;
  /** The point that stays where it is, in screen pixels. */
  focal: { x: number; y: number };
  /**
   * Lays the wall out anew and scrolls so that the content point `point` is back under the focal one.
   * Returns how many times the tiles grew (1: nothing changed).
   */
  change: (point: { x: number; y: number }) => number;
}

export function createZoomLayers() {
  const ghosts: HTMLElement[] = [];
  let running: Animation | null = null;
  let lastGhost = -Infinity;

  function drop(ghost: HTMLElement): void {
    const at = ghosts.indexOf(ghost);
    if (at >= 0) ghosts.splice(at, 1);
    ghost.remove();
  }

  /** The finger moved the wall itself: the pictures of the old one would lag behind. */
  function clear(): void {
    for (const ghost of [...ghosts]) drop(ghost);
    running?.cancel();
    running = null;
  }

  /** A still copy of the rows on the screen, lying exactly over them. */
  function picture(o: ZoomLayersOptions, origin: { x: number; y: number }): { el: HTMLElement; layer: HTMLElement } | null {
    const view = o.viewport.getBoundingClientRect();
    const hostBox = o.host.getBoundingClientRect();
    const rows = [...o.content.querySelectorAll<HTMLElement>(o.rowSelector)].filter((row) => {
      const box = row.getBoundingClientRect();
      return box.bottom > view.top && box.top < view.bottom;
    });
    if (!rows.length) return null;
    // What lies above the wall (a Space's head) is not covered by its picture.
    const top = Math.max(view.top, Math.min(view.bottom, rows[0]!.getBoundingClientRect().top));
    const el = document.createElement('div');
    el.className = 'pf-zoom-ghost';
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('inert', '');
    el.style.cssText = `position:absolute;overflow:hidden;pointer-events:none;z-index:2;left:${view.left - hostBox.left}px;top:${top - hostBox.top}px;width:${view.width}px;height:${view.bottom - top}px`;
    const layer = o.content.cloneNode(false) as HTMLElement;
    layer.removeAttribute('style');
    layer.style.cssText = `position:absolute;margin:0;transform-origin:0 0;left:${origin.x - view.left}px;top:${origin.y - top}px;width:${o.content.offsetWidth}px;height:${o.content.offsetHeight}px`;
    for (const row of rows) {
      const copy = row.cloneNode(true) as HTMLElement;
      // Nothing may find a tile of the picture instead of the real one.
      for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('[data-file-id], [tabindex]')]) {
        node.removeAttribute('data-file-id');
        node.removeAttribute('tabindex');
      }
      layer.append(copy);
    }
    el.append(layer);
    return { el, layer };
  }

  function run(o: ZoomLayersOptions): void {
    if (typeof o.content.animate !== 'function') {
      o.change({ x: o.focal.x, y: o.focal.y });
      return;
    }
    const still = reducedMotion();
    const pose = poseOf(o.content);
    const box = o.content.getBoundingClientRect();
    // Where the layer would lie untransformed, and the content point now under the focal one.
    const origin = { x: box.left - pose.x, y: box.top - pose.y };
    const point = { x: (o.focal.x - origin.x - pose.x) / pose.s, y: (o.focal.y - origin.y - pose.y) / pose.s };
    const now = performance.now();
    const shot = now - lastGhost >= GHOST_EVERY_MS ? picture(o, origin) : null;
    running?.cancel();
    running = null;

    const k = o.change(point);
    if (!Number.isFinite(k) || Math.abs(k - 1) < 0.005) return;

    if (shot) {
      lastGhost = now;
      // The newer picture goes under the older ones, which finish fading over it.
      o.host.insertBefore(shot.el, ghosts[ghosts.length - 1] ?? null);
      ghosts.push(shot.el);
      while (ghosts.length > MAX_GHOSTS) drop(ghosts[0]!);
      const fade = shot.el.animate([{ opacity: 1 }, { opacity: 0 }], still ? { ...FADE, duration: 160 } : FADE);
      fade.onfinish = () => drop(shot.el);
      if (!still) {
        const fx = o.focal.x - origin.x;
        const fy = o.focal.y - origin.y;
        const end: Pose = { s: pose.s * k, x: fx + k * (pose.x - fx), y: fy + k * (pose.y - fy) };
        shot.layer.animate([{ transform: transformOf(pose) }, { transform: transformOf(end) }], { ...TIMING, fill: 'forwards' });
      }
    }
    if (still) return;

    const after = o.content.getBoundingClientRect();
    const s = pose.s / k;
    const start: Pose = { s, x: (o.focal.x - after.left) * (1 - s), y: (o.focal.y - after.top) * (1 - s) };
    running = o.content.animate(
      [{ transformOrigin: '0 0', transform: transformOf(start) }, { transformOrigin: '0 0', transform: transformOf(REST) }],
      { ...TIMING, id: 'zoom-layer' },
    );
  }

  return { run, clear };
}
