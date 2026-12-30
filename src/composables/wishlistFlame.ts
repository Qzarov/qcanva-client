import frames from '../assets/winter/wishes/bauble-flame.webp';

let strip: HTMLImageElement | undefined;
const painted = new WeakMap<HTMLCanvasElement, number>();
interface Wick {
  seed: number;
  targetHot: boolean;
  cornerPower: number;
  enclose: number;
  waveActive: boolean;
  popActive: boolean;
  flare: number;
  pendAngle: number;
  embers: unknown[];
  cornerSparks: unknown[];
}

// Only use the atlas for a settled flame. A wave, a burst or a fresh gust
// takes over the original canvas immediately, with no extra animation loop.
export function drawIdle(c: HTMLCanvasElement, wick: Wick, now: number, light: boolean) {
  if (!strip) {
    strip = new Image();
    strip.src = frames;
  }
  // The still frame gets only one render, sometimes before the atlas arrives.
  if (now === 0 && !strip.complete) {
    strip.addEventListener(
      'load',
      () => {
        if (c.isConnected && wick.targetHot && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
          drawIdle(c, wick, 0, document.documentElement.dataset.theme === 'light');
      },
      { once: true },
    );
  }
  const last = painted.get(c);
  if (
    !strip.naturalWidth ||
    wick.waveActive ||
    wick.popActive ||
    wick.cornerPower !== 1 ||
    wick.enclose !== 1 ||
    wick.embers.length ||
    wick.cornerSparks.length ||
    wick.flare > 0.35
  ) {
    if (last !== undefined) {
      painted.delete(c);
      delete c.dataset.wick;
    }
    return false;
  }
  const index = (Math.floor(now * 30 + Math.abs(wick.seed) * 53) % 144) + (light ? 144 : 0);
  // A relit static bauble has a cleared canvas even when its frame is unchanged.
  if (now !== 0 && last === index && !wick.pendAngle && !wick.flare) return true;
  if (last === undefined) {
    c.dataset.wick = 'true';
    c.width = 96;
    c.height = 96;
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, 48, 48);
  const cx = 21 + 25 * Math.sin(wick.pendAngle);
  const cy = 25 * Math.cos(wick.pendAngle);
  const grow = wick.flare * 8;
  ctx.drawImage(
    strip,
    (index % 12) * 40,
    Math.floor(index / 12) * 56,
    40,
    56,
    cx - 10,
    cy - 13 - grow,
    20,
    28 + grow,
  );
  painted.set(c, index);
  return true;
}
