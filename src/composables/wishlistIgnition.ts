import { drawIdle } from './wishlistFlame';
import type { CardFireProfile } from './useWishlistFireShader';

// The controller still owns the glass, the wick and all pointer interactions.
// A cold card never asks the wave shader to draw. Vue mounts both ornaments
// after the priority changes, so release them together on the next frame.
const launches = new WeakMap<HTMLElement, number>();
const pendingWicks = new WeakMap<HTMLElement, () => void>();
export function releaseWick(el: HTMLElement) {
  if (!el.dataset.gathering) return;
  delete el.dataset.gathering;
  const ignite = pendingWicks.get(el);
  pendingWicks.delete(el);
  ignite?.();
}
export function cancelLaunch(el: HTMLElement) {
  const raf = launches.get(el);
  if (raf !== undefined) cancelAnimationFrame(raf);
  launches.delete(el);
  pendingWicks.delete(el);
  delete el.dataset.gathering;
  delete el.dataset.sprouting;
}

export function lightWithStars(
  el: HTMLElement,
  prof: CardFireProfile,
  canvas: HTMLCanvasElement | null,
  animate: boolean,
) {
  const flight = animate && !document.hidden && !!el.animate && !!document.timeline;
  prof.waveActive = false;
  prof.waveStartedAt = null;
  prof.wavePhase = 1;
  prof.embers.length = 0;
  prof.cornerSparks.length = 0;
  prof.flare = prof.flareEnergy = prof.pendAngle = prof.pendVel = 0;
  prof.enclose = 1;
  prof.cornerPower = prof.lastLitCss = flight ? 0 : 1;
  prof.frost = 0;
  if (!flight) return;
  el.dataset.gathering = 'out';
  pendingWicks.set(el, () => {
    if (!el.isConnected || !prof.targetHot) return;
    prof.cornerPower = prof.lastLitCss = 1;
    el.style.setProperty('--bauble-lit', '1.000');
    if (canvas)
      drawIdle(canvas, prof, performance.now() / 1000, document.documentElement.dataset.theme === 'light');
  });
  canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  el.dataset.sprouting = 'true';
  launches.set(
    el,
    requestAnimationFrame(() => {
      launches.delete(el);
      delete el.dataset.sprouting;
      if (!el.isConnected || !prof.targetHot || !el.querySelector('.rime-glint')) releaseWick(el);
      if (el.isConnected && prof.targetHot) el.dispatchEvent(new Event('wl-bloom'));
    }),
  );
}
