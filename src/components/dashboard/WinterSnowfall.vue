<template>
  <div
    ref="rootRef"
    class="winter-snowfall"
    :class="{ 'is-home': home, 'is-editor': editor, 'document-winter-background': documentEdges }"
    aria-hidden="true"
  >
    <canvas ref="canvasRef" class="winter-snowfall-canvas" />
  </div>
</template>

<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { isUiTransitionActive } from '../../composables/useUiTransitionLock';
import {
  buildFlakes,
  flakeStateAtTime,
  SNOWFLAKE_PATHS,
  type SnowFlake,
} from './winterSnowfallMotion';

const props = defineProps<{ home?: boolean; editor?: boolean; documentEdges?: boolean }>();

// 30 draws per second. The timer lets the page idle between draws, then rAF
// aligns the draw to vsync; MIN_FRAME_MS tolerates sub-millisecond jitter.
const SLEEP_MS = 20;
const MIN_FRAME_MS = 32;
const COLOR_REFRESH_MS = 1000;
const FALLBACK_COLOR = '#effbff';
const GLOW_COLOR = '#79bae2';

const rootRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);

let crystalPaths: Path2D[] | null | undefined;
let flakes: SnowFlake[] = [];
let cssWidth = 0;
let cssHeight = 0;
let backingRatio = 0;
let lastViewportWidth = 0;
let flakeColor = FALLBACK_COLOR;
let lastColorReadAt = -Infinity;

let timerId: number | null = null;
let rafId: number | null = null;
let resizeObserver: ResizeObserver | null = null;
let themeObserver: MutationObserver | null = null;
let reducedMotionQuery: MediaQueryList | null = null;
let reducedMotion = false;
let active = false;
let lastDrawAt = -Infinity;

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && Boolean(document.hidden);
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function cancelScheduledFrame(): void {
  if (typeof window === 'undefined') return;
  if (timerId !== null) {
    window.clearTimeout(timerId);
    timerId = null;
  }
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function getCrystalPaths(): Path2D[] | null {
  if (crystalPaths !== undefined) return crystalPaths;
  if (typeof Path2D === 'undefined') {
    crystalPaths = null;
    return null;
  }
  crystalPaths = SNOWFLAKE_PATHS.map((d) => new Path2D(d));
  return crystalPaths;
}

function getCtx(): CanvasRenderingContext2D | null {
  const canvas = canvasRef.value;
  if (!canvas) return null;
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

function refreshColor(now: number): void {
  if (now - lastColorReadAt < COLOR_REFRESH_MS) return;
  lastColorReadAt = now;
  const el = rootRef.value;
  if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return;
  const computed = window.getComputedStyle(el).color;
  if (computed) flakeColor = computed;
}

function pixelRatio(): number {
  return Math.min(2, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1);
}

function syncSize(): boolean {
  const el = rootRef.value;
  const canvas = canvasRef.value;
  if (!el || !canvas) return false;

  const rect = el.getBoundingClientRect();
  // Layout size first: the rect is scaled while a dialog is opening.
  const w = el.clientWidth || Math.round(rect.width);
  const h = el.clientHeight || Math.round(rect.height);
  cssWidth = w;
  cssHeight = h;

  const viewportW = (typeof window !== 'undefined' ? window.innerWidth : 0) || w;
  if (flakes.length === 0 || (viewportW <= 640) !== (lastViewportWidth <= 640)) {
    lastViewportWidth = viewportW;
    flakes = buildFlakes(props, viewportW);
  }

  if (w <= 0 || h <= 0) return false;

  const dpr = pixelRatio();
  backingRatio = dpr;
  const targetW = Math.floor(w * dpr);
  const targetH = Math.floor(h * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  return true;
}

function drawFrame(nowMs: number): void {
  if (isDocumentHidden()) return;
  // ResizeObserver keeps the size fresh, but it does not report a move to a
  // screen with another pixel ratio. Without it, measure on every draw.
  if (!resizeObserver || cssWidth <= 0 || cssHeight <= 0 || backingRatio !== pixelRatio()) syncSize();
  if (cssWidth <= 0 || cssHeight <= 0) return;
  const ctx = getCtx();
  if (!ctx) return;

  refreshColor(nowMs);

  const dpr = pixelRatio();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const timeSec = nowMs / 1000;
  const paths = getCrystalPaths();

  for (let i = 0; i < flakes.length; i++) {
    const flake = flakes[i];
    if (!flake) continue;
    const { x, y, rotation } = flakeStateAtTime(flake, timeSec, cssWidth, cssHeight);

    if (flake.isCrystal) {
      if (!paths) continue;
      const half = flake.size * 0.5;
      const scale = flake.size / 24;
      ctx.save();
      ctx.globalAlpha = flake.opacity;
      ctx.translate(x + half, y + half);
      ctx.rotate(rotation);
      ctx.scale(scale, scale);
      ctx.translate(-12, -12);
      ctx.strokeStyle = FALLBACK_COLOR;
      ctx.strokeStyle = flakeColor;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let p = 0; p < paths.length; p++) {
        const path = paths[p];
        if (path) ctx.stroke(path);
      }
      ctx.restore();
    } else {
      const r = flake.size * 0.5;
      const cx = x + r;
      const cy = y + r;

      // Soft glow as a second translucent circle (avoids per-flake shadowBlur cost).
      ctx.globalAlpha = flake.opacity * 0.2;
      ctx.fillStyle = GLOW_COLOR;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 1.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = flake.opacity;
      ctx.fillStyle = FALLBACK_COLOR;
      ctx.fillStyle = flakeColor;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function onFrame(now: number): void {
  rafId = null;
  if (!active || typeof window === 'undefined' || isDocumentHidden()) return;
  if (isUiTransitionActive()) {
    scheduleNextFrame();
    return;
  }
  if (now - lastDrawAt < MIN_FRAME_MS) {
    rafId = window.requestAnimationFrame(onFrame);
    return;
  }
  lastDrawAt = now;
  drawFrame(now);
  scheduleNextFrame();
}

function scheduleNextFrame(): void {
  if (!active || typeof window === 'undefined' || reducedMotion || isDocumentHidden() || timerId !== null || rafId !== null) {
    return;
  }
  // Nothing to draw in a hidden container; ResizeObserver restarts the loop.
  if (resizeObserver && (cssWidth <= 0 || cssHeight <= 0)) return;
  timerId = window.setTimeout(() => {
    timerId = null;
    if (!active || typeof window === 'undefined' || isDocumentHidden()) return;
    rafId = window.requestAnimationFrame(onFrame);
  }, SLEEP_MS);
}

function onThemeChange(): void {
  lastColorReadAt = -Infinity;
  if (active && reducedMotion) drawFrame(nowMs());
}

function onReducedMotionChange(ev: MediaQueryListEvent): void {
  reducedMotion = ev.matches;
  if (!active || isDocumentHidden()) return;
  if (reducedMotion) {
    cancelScheduledFrame();
    drawFrame(nowMs());
  } else {
    drawFrame(nowMs());
    scheduleNextFrame();
  }
}

function onVisibilityChange(): void {
  if (!active) return;
  if (isDocumentHidden()) {
    cancelScheduledFrame();
    return;
  }
  drawFrame(nowMs());
  if (!reducedMotion) {
    scheduleNextFrame();
  }
}

function start(): void {
  if (active) return;
  active = true;
  lastColorReadAt = -Infinity;

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = Boolean(reducedMotionQuery?.matches);
    reducedMotionQuery?.addEventListener?.('change', onReducedMotionChange);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    themeObserver = new MutationObserver(onThemeChange);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-palette', 'data-accent'],
    });
  }
  if (typeof ResizeObserver !== 'undefined' && rootRef.value) {
    resizeObserver = new ResizeObserver(() => {
      // Resizing a canvas clears it, so repaint in the same frame.
      if (!syncSize()) return;
      drawFrame(nowMs());
      scheduleNextFrame();
    });
    resizeObserver.observe(rootRef.value);
  }
  if (!isDocumentHidden()) {
    drawFrame(nowMs());
    if (!reducedMotion) {
      scheduleNextFrame();
    }
  }
}

function stop(): void {
  if (!active) return;
  active = false;
  cancelScheduledFrame();
  themeObserver?.disconnect();
  themeObserver = null;
  resizeObserver?.disconnect();
  resizeObserver = null;
  reducedMotionQuery?.removeEventListener?.('change', onReducedMotionChange);
  reducedMotionQuery = null;
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }
}

watch(
  () => [props.home, props.editor, props.documentEdges],
  () => {
    const viewportW = (typeof window !== 'undefined' ? window.innerWidth : 0) || cssWidth;
    lastViewportWidth = viewportW;
    lastColorReadAt = -Infinity;
    flakes = buildFlakes(props, viewportW);
    if (active && reducedMotion) {
      drawFrame(nowMs());
    }
  },
);

onMounted(start);
onActivated(start);
onDeactivated(stop);
onBeforeUnmount(stop);
</script>

<style scoped>
.winter-snowfall {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  color: #effbff;
}
.winter-snowfall-canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.winter-snowfall.is-home {
  position: fixed;
  z-index: 0;
  color: color-mix(in srgb, #d6efff 70%, var(--ui-text));
}
.winter-snowfall.is-editor {
  color: color-mix(in srgb, #d6efff 70%, var(--ui-text));
  opacity: .8;
}
.winter-snowfall.document-winter-background {
  position: fixed;
  opacity: 1;
  color: color-mix(in srgb, #8dcfff 52%, var(--ui-text));
  mask-image: linear-gradient(to right, #000 5%, rgb(0 0 0 / .1) 11%,
    rgb(0 0 0 / .1) 89%, #000 95%);
}
@media print {
  .winter-snowfall { display: none; }
}
</style>

<style>
:root[data-theme='light'] .winter-snowfall.is-home {
  color: color-mix(in srgb, #6fbce8 62%, var(--ui-text));
}
</style>
