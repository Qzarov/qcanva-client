import { getCurrentInstance, onBeforeUnmount, onMounted, watch } from 'vue';
import {
  hasActiveTopOverlay,
  isPointerAllowedForElement,
  type PointerLikeEvent,
} from '../ui/topLayerGuard';
import { useWinterTheme } from './useWinterTheme';
import {
  brushSnowBank, clearSnowSlots, layoutSnow, paintPatches, snowTileFor, SNOW_MAX_PILE_PX,
  type SnowPalette, type SnowTile,
} from './winterSnowPatches';

export interface SnowdriftThermalState {
  hot: boolean;
  waveActive?: boolean;
  wavePhase?: number;
}

const SNOW_NODES = 42;
const SNOW_CANVAS_HEIGHT = 36;
const SNOW_BASELINE_Y = 22;
const COOLDOWN_SECONDS = 4.5;
const COOLDOWN_MS = COOLDOWN_SECONDS * 1000;
const REGROW_RATE = 0.15;
const MELT_RATE = 0.62;
const DRIP_THRESHOLD = 0.44;
/** Above this pointer speed (px/s) a stroke stops being a brush and becomes a flick. */
const FLICK_SPEED = 900;
const MAX_POINTER_SPEED = 9000;
/** Snow moving faster than this (px/s) is slowed by extra air drag. */
const FREE_FLIGHT_SPEED = 420;
const TAP_MAX_DURATION_MS = 280;
const TAP_MAX_MOVE_PX = 10;

interface SnowdriftController {
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  ownedCanvas: boolean;
  tile: SnowTile | null;
  edge: 'top' | 'bottom' | 'round';
  seed: number;
  base: Float32Array;
  h: Float32Array;
  regrowAt: Float64Array;
  hot: boolean;
  waveActive: boolean;
  wavePhase: number;
  dripAccum: number;
  dirtySnow: boolean;
}

type WorldParticle =
  | {
      kind: 'snow';
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      isCrystal: boolean;
      rot: number;
      vrot: number;
      phase: number;
      wobbleAmp: number;
      alpha: number;
    }
  | {
      kind: 'drop';
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      cardBottom: number;
      boilY: number;
      onSurface: boolean;
      alpha: number;
    }
  | {
      kind: 'steam';
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      age: number;
      maxAge: number;
    }
  | {
      kind: 'pop_ring';
      x: number;
      y: number;
      r0: number;
      r1: number;
      age: number;
      maxAge: number;
    }
  | {
      kind: 'pop_spark';
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      hue: number;
      age: number;
      maxAge: number;
    };

const controllersByEl = new WeakMap<HTMLElement, SnowdriftController>();
const pendingThermalByEl = new WeakMap<HTMLElement, SnowdriftThermalState>();
/** Drifts on or near the screen: the only ones drawn, brushed and animated. */
const activeControllers = new Set<SnowdriftController>();
/** Drifts of cards scrolled away: they keep their shape, not their pixels. */
const parkedControllers = new Set<SnowdriftController>();
const worldParticles: WorldParticle[] = [];

/** How far from the screen a card gets its snow, so that scrolling never shows a bare one. */
const NEAR_SCREEN_MARGIN = '800px';

let mountCount = 0;
let nextSeed = 0;
let rafId: number | null = null;
let cooldownTimerId: number | null = null;
let lastTick = 0;
let worldCanvas: HTMLCanvasElement | null = null;
let worldHadParticles = false;
let domObserver: MutationObserver | null = null;
let themeObserver: MutationObserver | null = null;
let resizeObserver: ResizeObserver | null = null;
let visibilityObserver: IntersectionObserver | null = null;
let stopWinterWatch: (() => void) | null = null;
let listenersAttached = false;

interface PointerBrushState {
  prev: { x: number; y: number; t: number } | null;
  smoothVx: number;
  smoothVy: number;
  activeId: number | null;
}

interface TouchRectSnapshot {
  left: number;
  top: number;
  svx: number;
  svy: number;
}

interface TapCandidate {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  downTime: number;
  maxDist: number;
  cancelled: boolean;
}

const mouseBrush: PointerBrushState = { prev: null, smoothVx: 0, smoothVy: 0, activeId: null };
const touchBrush: PointerBrushState = { prev: null, smoothVx: 0, smoothVy: 0, activeId: null };
let touchRectSnapshots = new WeakMap<SnowdriftController, TouchRectSnapshot>();
let lastPointerTouchDownTs = -Infinity;
let lastPointerTouchMoveTs = -Infinity;
let pointerTouchSuppressed = false;
let activeTap: TapCandidate | null = null;

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function clearCooldownTimer(): void {
  if (cooldownTimerId !== null && isBrowser()) {
    window.clearTimeout(cooldownTimerId);
    cooldownTimerId = null;
  }
}

function armCooldownTimer(delayMs: number): void {
  clearCooldownTimer();
  if (!isBrowser()) return;
  cooldownTimerId = window.setTimeout(() => {
    cooldownTimerId = null;
    wakeLoop();
  }, Math.max(0, Math.ceil(delayMs)));
}

function isReducedMotion(): boolean {
  if (!isBrowser() || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isLightTheme(): boolean {
  if (!isBrowser()) return false;
  return document.documentElement.dataset.theme === 'light';
}

function readSnowPaletteTokens(isLight: boolean): SnowPalette {
  const defaults: SnowPalette = isLight
    ? {
        top: '#ffffff',
        mid: '#eaf3fc',
        bot: '#8cb2d4',
        shadow: 'rgba(24, 52, 86, 0.32)',
        crest: 'rgba(255, 255, 255, 0.98)',
        outline: 'rgba(54, 88, 126, 0.26)',
      }
    : {
        top: '#ffffff',
        mid: '#e6f6ff',
        bot: '#8fbde0',
        shadow: 'rgba(6, 20, 36, 0.48)',
        crest: 'rgba(255, 255, 255, 0.92)',
        outline: 'transparent',
      };

  if (!isBrowser() || typeof window.getComputedStyle !== 'function') return defaults;
  try {
    const styles = window.getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string): string => {
      const value = styles.getPropertyValue(name).trim();
      return value || fallback;
    };
    return {
      top: read('--winter-snow-top', defaults.top),
      mid: read('--winter-snow-mid', defaults.mid),
      bot: read('--winter-snow-bot', defaults.bot),
      shadow: read('--winter-snow-shadow', defaults.shadow),
      crest: read('--winter-snow-crest', defaults.crest),
      outline: read('--winter-snow-outline', defaults.outline),
    };
  } catch {
    return defaults;
  }
}

function isWinterActive(): boolean {
  return useWinterTheme().winterVisible.value;
}

function createBaseSnowProfile(seed: number): Float32Array {
  const base = new Float32Array(SNOW_NODES);
  for (let i = 0; i < SNOW_NODES; i++) {
    const u = i / (SNOW_NODES - 1);
    const edgeEnv = Math.sin(Math.pow(u, 0.85) * Math.PI);
    const shoulder = Math.min(1, Math.min(u * 13, (1 - u) * 13));
    const hills =
      0.62 +
      0.22 * Math.sin(u * Math.PI * 3.0 + seed * 1.7) +
      0.13 * Math.cos(u * Math.PI * 5.4 - seed * 2.3) +
      0.07 * Math.sin(u * Math.PI * 9.0 + seed * 0.9);
    base[i] = Math.max(0.08, Math.min(1.0, hills * (0.32 + 0.68 * shoulder) * (0.65 + 0.35 * edgeEnv)));
  }
  return base;
}

function setWorldCanvasVisible(visible: boolean): void {
  if (!worldCanvas) return;
  const next = visible ? '' : 'none';
  if (worldCanvas.style.display !== next) {
    worldCanvas.style.display = next;
  }
}

function ensureWorldCanvas(): HTMLCanvasElement | null {
  if (!isBrowser() || !document.body) return null;
  if (worldCanvas && worldCanvas.isConnected) return worldCanvas;

  const existing = document.body.querySelector<HTMLCanvasElement>(':scope > canvas.winter-world-canvas');
  if (existing) {
    worldCanvas = existing;
  } else {
    const canvas = document.createElement('canvas');
    canvas.className = 'winter-world-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.display = 'none';
    document.body.appendChild(canvas);
    worldCanvas = canvas;
  }
  if (worldParticles.length === 0) {
    setWorldCanvasVisible(false);
  }
  resizeWorldCanvas();
  return worldCanvas;
}

function resizeWorldCanvas(): void {
  if (!worldCanvas || !isBrowser()) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.floor(window.innerWidth * dpr));
  const h = Math.max(1, Math.floor(window.innerHeight * dpr));
  if (worldCanvas.width !== w || worldCanvas.height !== h) {
    worldCanvas.width = w;
    worldCanvas.height = h;
  }
  const ctx = worldCanvas.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}

function clearWorldCanvas(): void {
  if (!worldCanvas || !isBrowser()) return;
  const ctx = worldCanvas.getContext('2d');
  if (ctx) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }
  setWorldCanvasVisible(false);
}

function spawnSnowBurstAt(wx: number, wy: number, mvx: number, mvy: number, amount: number): void {
  if (isReducedMotion()) return;
  const speed = Math.hypot(mvx, mvy);
  const linE = Math.max(0, Math.min(1, (speed - 130) / 770));
  const e2 = linE * linE;

  const minCount = linE < 0.12 ? 1 : 4;
  const maxCount = linE < 0.12 ? 4 : 18;
  const count = Math.min(maxCount, Math.max(minCount, Math.round(amount * (5 + 17 * linE))));

  const lateralSpread = 7 + 108 * e2;
  const carryScale = 0.05 + 0.38 * linE;
  const upwardKick = 72 * e2;

  // Momentum of a hard flick: 0 up to FLICK_SPEED, then 0.35 at 2000 px/s,
  // 0.7 at 4000, 0.93 at 8000. It keeps growing but never throws snow off the page.
  const flick = 1 - Math.exp(-Math.max(0, speed - FLICK_SPEED) / 2600);
  const sweep = speed > 1100 ? (1100 + (speed - 1100) * 0.3) / speed : 1;
  const downShare = Math.max(0, mvy) / Math.max(1, speed);
  const lift = 520 * flick * (1 - 0.6 * downShare);
  const verticalCarry = Math.max(-36 - 200 * flick, Math.min(90 + 200 * flick, mvy * 0.18 * linE));

  for (let k = 0; k < count; k++) {
    const isCrystal = linE > 0.15 ? k % 5 === 0 : k === 1;
    const jitterScale = 0.75 + Math.random() * 0.5;
    worldParticles.push({
      kind: 'snow',
      x: wx + (Math.random() - 0.5) * (4 + 12 * linE),
      y: wy + (Math.random() - 0.5) * 3,
      vx: mvx * sweep * carryScale * jitterScale + (Math.random() - 0.5) * (lateralSpread + 160 * flick),
      vy: 14 + Math.random() * 18 + verticalCarry - Math.random() * upwardKick - lift * (0.35 + 0.65 * Math.random()),
      r: isCrystal ? 3.8 + Math.random() * 2.0 : 1.6 + Math.random() * 2.1,
      isCrystal,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * (1.1 + 4.8 * linE),
      phase: Math.random() * Math.PI * 2,
      wobbleAmp: 3.5 + 20 * linE + Math.random() * (4 + 6 * linE),
      alpha: 0.86 + Math.random() * 0.14,
    });
  }
}

function spawnSnowTapPoofAt(wx: number, wy: number): void {
  if (isReducedMotion()) return;
  const count = 8 + Math.floor(Math.random() * 7);
  for (let k = 0; k < count; k++) {
    const isCrystal = k % 4 === 0;
    const spreadNorm = count > 1 ? (k / (count - 1)) * 2 - 1 : 0;
    const jitter = (Math.random() - 0.5) * 0.45;
    const lateral = (spreadNorm + jitter) * (48 + Math.random() * 44);
    const upward = 90 + Math.random() * 70;
    worldParticles.push({
      kind: 'snow',
      x: wx + (Math.random() - 0.5) * 14,
      y: wy + (Math.random() - 0.5) * 4,
      vx: lateral,
      vy: -upward,
      r: isCrystal ? 3.4 + Math.random() * 1.8 : 1.5 + Math.random() * 1.9,
      isCrystal,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 3.2,
      phase: Math.random() * Math.PI * 2,
      wobbleAmp: 7 + Math.random() * 9,
      alpha: 0.88 + Math.random() * 0.12,
    });
  }
}

function spawnMeltingDrop(cardRect: DOMRect, ctrl: SnowdriftController, i: number): void {
  const shape = ctrl.tile?.shape;
  const rim = shape?.sideNodes?.[i];
  const scale = shape ? cardRect.width / shape.width : 1;
  const u = i / (SNOW_NODES - 1);
  const inset = shape && shape.kind !== 'full' ? 0 : 8;
  const x = cardRect.left + (rim
    ? (rim[0] - 6 - rim[2] * 2) * scale
    : inset + u * Math.max(0, cardRect.width - 2 * inset));
  const y = cardRect.top + (rim ? (rim[1] - 20 - rim[3] * 2) * scale : 2);
  const willBoilOnCard = Math.random() < 0.48;
  worldParticles.push({
    kind: 'drop',
    x,
    y,
    vx: (Math.random() - 0.5) * 12,
    vy: 18 + Math.random() * 28,
    r: 2.1 + Math.random() * 1.6,
    cardBottom: cardRect.bottom,
    boilY: willBoilOnCard
      ? cardRect.top + cardRect.height * (0.32 + Math.random() * 0.58)
      : Infinity,
    onSurface: true,
    alpha: 0.92,
  });
}

function spawnSteamPuffs(x: number, y: number): void {
  if (isReducedMotion()) return;
  const puffs = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < puffs; i++) {
    worldParticles.push({
      kind: 'steam',
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 4,
      vx: (Math.random() - 0.5) * 26,
      vy: -(32 + Math.random() * 42),
      r: 3.5 + Math.random() * 3,
      age: 0,
      maxAge: 0.75 + Math.random() * 0.55,
    });
  }
}

// Follow the circular rim on small round controls, including during brushing.
function rimOffset(u: number, width: number): number {
  const x = (2 * u - 1) * 0.86;
  return width * 0.5 * (1 - Math.sqrt(1 - x * x));
}

interface SnowdriftSize {
  width: number;
  cardWidth: number;
}

function measureSnowdrift({ canvas, el, edge }: SnowdriftController): SnowdriftSize | null {
  if (!el.isConnected || !canvas.isConnected) return null;
  const cardWidth = el.getBoundingClientRect().width;
  const cssW = canvas.offsetWidth;
  return { cardWidth, width: Math.round(cssW > 12 ? cssW : cardWidth + (edge === 'bottom' ? 0 : 12)) };
}

/**
 * Draws several drifts at once. All sizes are read before anything is written: a read after a
 * write makes the browser lay the whole page out again, once per card.
 */
function drawSnowdrifts(controllers: readonly SnowdriftController[]): void {
  const sizes = controllers.map(measureSnowdrift);
  controllers.forEach((ctrl, i) => {
    const size = sizes[i];
    if (size) drawSnowdriftCanvas(ctrl, size);
    ctrl.dirtySnow = false;
  });
}

function drawSnowdriftCanvas(ctrl: SnowdriftController, { width: w, cardWidth }: SnowdriftSize): void {
  const { canvas, h: heights } = ctrl;
  if (w <= 12) return;
  const shape = ctrl.tile ? layoutSnow(ctrl.tile, ctrl, w - 12, createBaseSnowProfile) : null;
  if (shape && canvas.dataset.cover !== shape.kind) canvas.dataset.cover = shape.kind;
  const h = shape?.sideNodes ? 78 : SNOW_CANVAS_HEIGHT;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.floor(w * dpr);
  const targetH = Math.floor(h * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (!isWinterActive()) return;

  let maxNode = 0;
  for (let i = 0; i < SNOW_NODES; i++) {
    const hi = heights[i] ?? 0;
    if (hi > maxNode) maxNode = hi;
  }
  if (maxNode < 0.015) return;
  if (shape && shape.kind !== 'full') {
    const light = isLightTheme();
    paintPatches(ctx, shape, ctrl, light, readSnowPaletteTokens(light));
    return;
  }

  const leftPad = 8;
  const spanW = Math.max(1, w - 16);
  const round = ctrl.edge === 'round';
  const pts: Array<{ x: number; y: number; h: number; baseline: number }> = [];
  for (let i = 0; i < SNOW_NODES; i++) {
    const u = i / (SNOW_NODES - 1);
    const hi = heights[i] ?? 0;
    const baseline = SNOW_BASELINE_Y + (round ? rimOffset(u, cardWidth) : 0);
    pts.push({
      baseline,
      x: leftPad + u * spanW,
      y: baseline - hi * SNOW_MAX_PILE_PX,
      h: hi,
    });
  }

  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last) return;

  const isLight = isLightTheme();
  const snowColors = readSnowPaletteTokens(isLight);
  ctx.save();
  ctx.shadowColor = snowColors.shadow;
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2;

  ctx.beginPath();
  const firstBotY = first.baseline + Math.min(1.8, first.h * 7.0);
  const lastBotY = last.baseline + Math.min(1.8, last.h * 7.0);
  ctx.moveTo(first.x, firstBotY);
  ctx.lineTo(first.x, first.y);
  for (let i = 0; i < pts.length - 1; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    if (!curr || !next) continue;
    const mx = (curr.x + next.x) * 0.5;
    const my = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
  }
  ctx.lineTo(last.x, last.y);
  ctx.lineTo(last.x, lastBotY);

  // Bottom lip hugs the element border and collapses cleanly to 0px where snow melted.
  for (let i = pts.length - 1; i >= 0; i--) {
    const pt = pts[i];
    if (!pt) continue;
    const u = i / (SNOW_NODES - 1);
    const lip = Math.min(1.5, pt.h * 6.5);
    const cornerHang =
      (Math.exp(-Math.pow((u - 0.06) / 0.045, 2)) + Math.exp(-Math.pow((u - 0.94) / 0.045, 2))) *
      4.5 *
      pt.h;
    ctx.lineTo(pt.x, pt.baseline + lip + cornerHang);
  }
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, SNOW_BASELINE_Y - SNOW_MAX_PILE_PX, 0, SNOW_BASELINE_Y + 6);
  grad.addColorStop(0, snowColors.top);
  grad.addColorStop(isLight ? 0.55 : 0.58, snowColors.mid);
  grad.addColorStop(1, snowColors.bot);
  ctx.fillStyle = grad;
  ctx.fill();

  if (snowColors.outline && snowColors.outline !== 'transparent' && snowColors.outline !== 'none') {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = snowColors.outline;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();

  // Specular snow ridge highlight along top crest.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(first.x, first.y + 1);
  for (let i = 0; i < pts.length - 1; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    if (!curr || !next) continue;
    const mx = (curr.x + next.x) * 0.5;
    const my = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
  }
  ctx.strokeStyle = snowColors.crest;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function updateAndDrawWorldParticles(dt: number, nowSec: number): void {
  if (!worldCanvas) return;
  const ctx = worldCanvas.getContext('2d');
  const reduced = isReducedMotion();
  const W = window.innerWidth;
  const H = window.innerHeight;
  const light = isLightTheme();

  if (ctx) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
  }

  if (reduced) {
    worldParticles.length = 0;
    worldHadParticles = false;
    setWorldCanvasVisible(false);
    return;
  }

  if (worldParticles.length === 0) {
    worldHadParticles = false;
    setWorldCanvasVisible(false);
    return;
  }

  setWorldCanvasVisible(true);
  worldHadParticles = true;

  for (let i = worldParticles.length - 1; i >= 0; i--) {
    const p = worldParticles[i];
    if (!p) continue;

    if (p.kind === 'snow') {
      p.vy += 430 * dt;
      p.vx *= Math.pow(0.55, dt);
      // Per axis, so a long sideways throw does not cut the rise short.
      const fastX = Math.abs(p.vx) - FREE_FLIGHT_SPEED;
      if (fastX > 0) p.vx *= Math.exp(-fastX * 0.004 * dt);
      const fastUp = -p.vy - FREE_FLIGHT_SPEED;
      if (fastUp > 0) p.vy *= Math.exp(-fastUp * 0.004 * dt);
      const wind = Math.sin(nowSec * 3.2 + p.phase) * p.wobbleAmp;
      p.x += (p.vx + wind) * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;

      if (p.y > H + 20 || p.x < -30 || p.x > W + 30) {
        worldParticles.splice(i, 1);
        continue;
      }

      if (ctx) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (p.isCrystal) {
          ctx.fillStyle = light ? 'rgba(92, 160, 214, 0.92)' : 'rgba(240, 250, 255, 0.95)';
          ctx.font = `${Math.round(p.r * 2.2)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('❄', 0, 0);
        } else {
          const g = ctx.createRadialGradient(-p.r * 0.25, -p.r * 0.25, 0.2, 0, 0, p.r);
          if (light) {
            g.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
            g.addColorStop(0.65, 'rgba(196, 228, 248, 0.94)');
            g.addColorStop(1, 'rgba(128, 178, 216, 0.85)');
          } else {
            g.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
            g.addColorStop(0.7, 'rgba(218, 242, 255, 0.92)');
            g.addColorStop(1, 'rgba(155, 205, 240, 0.72)');
          }
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    } else if (p.kind === 'drop') {
      if (p.onSurface && p.y < p.cardBottom) {
        p.vy = Math.min(185, p.vy + 240 * dt);
        p.vx *= Math.pow(0.2, dt);
      } else {
        p.onSurface = false;
        p.vy += 740 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.y >= p.boilY) {
        spawnSteamPuffs(p.x, p.y);
        worldParticles.splice(i, 1);
        continue;
      }
      if (p.y > H + 20) {
        worldParticles.splice(i, 1);
        continue;
      }

      if (ctx) {
        const stretch = Math.min(2.6, 1.15 + p.vy / 220);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = light ? 'rgba(72, 158, 224, 0.82)' : 'rgba(150, 218, 255, 0.86)';
        ctx.beginPath();
        ctx.moveTo(0, -p.r * stretch * 1.35);
        ctx.quadraticCurveTo(p.r, 0, 0, p.r * 1.05);
        ctx.quadraticCurveTo(-p.r, 0, 0, -p.r * stretch * 1.35);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.beginPath();
        ctx.arc(-p.r * 0.28, p.r * 0.15, p.r * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (p.kind === 'steam') {
      p.age += dt;
      if (p.age >= p.maxAge) {
        worldParticles.splice(i, 1);
        continue;
      }
      const prog = p.age / p.maxAge;
      p.x += (p.vx + Math.sin(nowSec * 6 + i) * 14) * dt;
      p.y += p.vy * dt;

      if (ctx) {
        const rad = p.r * (1 + prog * 2.1);
        const alpha = (1 - prog) * (light ? 0.34 : 0.42);
        const g = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, rad);
        g.addColorStop(0, `rgba(235, 246, 255, ${alpha})`);
        g.addColorStop(1, 'rgba(235, 246, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (p.kind === 'pop_ring') {
      p.age += dt;
      if (p.age >= p.maxAge) {
        worldParticles.splice(i, 1);
        continue;
      }
      if (ctx) {
        const prog = p.age / p.maxAge;
        const ease = 1 - Math.pow(1 - prog, 2.4);
        const rad = p.r0 + (p.r1 - p.r0) * ease;
        const alpha = (1 - prog) * 0.85;
        ctx.save();
        ctx.strokeStyle = light ? `rgba(245, 128, 22, ${alpha})` : `rgba(255, 214, 92, ${alpha})`;
        ctx.lineWidth = Math.max(0.4, 2.6 * (1 - prog));
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    } else if (p.kind === 'pop_spark') {
      p.age += dt;
      if (p.age >= p.maxAge) {
        worldParticles.splice(i, 1);
        continue;
      }
      const prog = p.age / p.maxAge;
      const drag = Math.pow(0.035, dt);
      p.vx *= drag;
      p.vy = p.vy * drag + 165 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (ctx) {
        const scale = Math.sin((1 - prog) * Math.PI * 0.5);
        ctx.save();
        ctx.fillStyle =
          prog < 0.35
            ? `rgba(255, 248, 196, ${scale})`
            : `hsla(${Math.round(p.hue * (1 - prog * 0.45))}, 98%, 56%, ${scale * 0.94})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.4, p.r * scale), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
}

function tick(now: number): void {
  rafId = null;
  if (!isBrowser()) return;

  const previousTick = lastTick;
  const dt = Math.min(0.05, Math.max(0.001, (now - previousTick) / 1000));
  const nowSec = now / 1000;
  lastTick = now;

  const winterOn = isWinterActive();
  const reduced = isReducedMotion();
  let needsAnotherFrame = false;
  let earliestRegrowAt = Infinity;
  const dirty: SnowdriftController[] = [];

  for (const ctrl of activeControllers) {
    const { el } = ctrl;
    if (!el.isConnected) {
      detachElement(el);
      continue;
    }

    if (winterOn && ctrl.hot) {
      if (!ctrl.waveActive || ctrl.wavePhase > 0.16) {
        let remaining = false;
        const rect = el.getBoundingClientRect();
        const canDrip = !reduced && rect.bottom > 0 && rect.top < window.innerHeight;
        for (let i = 0; i < SNOW_NODES; i++) {
          const hi = ctrl.h[i] ?? 0;
          if (hi > 0.005) {
            if (reduced) {
              ctrl.h[i] = 0;
              ctrl.dirtySnow = true;
            } else {
              const u = i / (SNOW_NODES - 1);
              const cornerProx = 1 + 0.85 * (1 - Math.sin(u * Math.PI));
              const melt = Math.min(hi, dt * MELT_RATE * cornerProx);
              const nextH = hi - melt;
              if (nextH <= 0.005) {
                ctrl.h[i] = 0;
              } else {
                ctrl.h[i] = nextH;
                remaining = true;
              }
              // Let the node that completes a drop supply its origin, even on the side rim.
              if (canDrip) {
                ctrl.dripAccum += melt;
                if (ctrl.dripAccum >= DRIP_THRESHOLD) {
                  ctrl.dripAccum -= DRIP_THRESHOLD;
                  spawnMeltingDrop(rect, ctrl, i);
                }
              }
              ctrl.dirtySnow = true;
            }
          } else if (hi > 0) {
            ctrl.h[i] = 0;
            ctrl.dirtySnow = true;
          }
        }
        if (remaining) needsAnotherFrame = true;
      }
    } else if (winterOn && !ctrl.hot && !ctrl.waveActive) {
      let regrowing = false;
      for (let i = 0; i < SNOW_NODES; i++) {
        const regrowAt = ctrl.regrowAt[i] ?? 0;
        const hi = ctrl.h[i] ?? 0;
        const bi = ctrl.base[i] ?? 0;
        if (regrowAt > now) {
          if (hi < bi - 0.004 && regrowAt < earliestRegrowAt) {
            earliestRegrowAt = regrowAt;
          }
        } else {
          if (regrowAt !== 0) {
            ctrl.regrowAt[i] = 0;
          }
          if (hi < bi - 0.004) {
            if (reduced) {
              ctrl.h[i] = bi;
            } else {
              // Particles need a bounded step. Snow recovers with wall time after its cooldown.
              const elapsed = Math.max(0, now - Math.max(previousTick, regrowAt)) / 1000;
              const nextH = Math.min(bi, hi + elapsed * REGROW_RATE);
              ctrl.h[i] = nextH;
              if (nextH < bi - 0.004) regrowing = true;
            }
            ctrl.dirtySnow = true;
          }
        }
      }
      if (regrowing) needsAnotherFrame = true;
    }

    if (ctrl.dirtySnow) dirty.push(ctrl);
  }
  if (dirty.length) drawSnowdrifts(dirty);

  if (worldParticles.length > 0 || worldHadParticles) {
    ensureWorldCanvas();
    updateAndDrawWorldParticles(dt, nowSec);
    if (worldParticles.length > 0) {
      needsAnotherFrame = true;
    } else if (worldHadParticles) {
      // One more frame cleared it; ensure clean state.
      clearWorldCanvas();
      worldHadParticles = false;
    }
  }

  if (needsAnotherFrame) {
    clearCooldownTimer();
    rafId = window.requestAnimationFrame(tick);
  } else if (earliestRegrowAt < Infinity) {
    armCooldownTimer(earliestRegrowAt - now);
  } else {
    clearCooldownTimer();
  }
}

function wakeLoop(): void {
  if (!isBrowser()) return;
  clearCooldownTimer();
  if (rafId !== null) return;
  lastTick = nowMs();
  rafId = window.requestAnimationFrame(tick);
}

function attachElement(el: HTMLElement): SnowdriftController | null {
  if (el.closest('.wl-drag-proxy')) return null;
  const existing = controllersByEl.get(el);
  const shape = el.dataset.winterSnowdrift;
  const edge = shape === 'bottom' || shape === 'round' ? shape : 'top';
  if (existing) {
    if (existing.edge !== edge) {
      existing.edge = edge;
      existing.tile = edge === 'top' ? snowTileFor(el) : null;
      delete existing.canvas.dataset.cover;
      if (edge === 'bottom') existing.canvas.dataset.snowdriftEdge = 'bottom';
      else delete existing.canvas.dataset.snowdriftEdge;
    }
    existing.dirtySnow = true;
    if (!parkedControllers.has(existing)) wakeLoop();
    return existing;
  }

  let canvas = el.querySelector<HTMLCanvasElement>(':scope > canvas.wl-snow-canvas');
  let ownedCanvas = false;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'wl-snow-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.managedSnowdrift = '1';
    el.appendChild(canvas);
    ownedCanvas = true;
  }
  if (edge === 'bottom') {
    canvas.dataset.snowdriftEdge = 'bottom';
  } else {
    delete canvas.dataset.snowdriftEdge;
  }

  const seed = ++nextSeed;
  const base = createBaseSnowProfile(seed);
  if (edge === 'round') {
    for (let i = 0; i < base.length; i++) base[i] = (base[i] ?? 0) * 0.68;
  }
  const h = new Float32Array(SNOW_NODES);
  const pending = pendingThermalByEl.get(el);
  const initiallySettledHot = Boolean(
    pending && pending.hot && !pending.waveActive && (pending.wavePhase === undefined || pending.wavePhase >= 1),
  );
  for (let i = 0; i < SNOW_NODES; i++) {
    h[i] = initiallySettledHot ? 0 : (base[i] ?? 0);
  }

  const ctrl: SnowdriftController = {
    el,
    canvas,
    ownedCanvas,
    tile: edge === 'top' ? snowTileFor(el) : null,
    edge,
    seed,
    base,
    h,
    regrowAt: new Float64Array(SNOW_NODES),
    hot: Boolean(pending?.hot),
    waveActive: Boolean(pending?.waveActive),
    wavePhase: pending?.wavePhase ?? (pending?.hot ? 1 : 0),
    dripAccum: 0,
    dirtySnow: true,
  };

  controllersByEl.set(el, ctrl);
  activeControllers.add(ctrl);
  resizeObserver?.observe(el);

  if (ctrl.hot && !initiallySettledHot) {
    wakeLoop();
  }
  return ctrl;
}

/** Snow for a card: at once without IntersectionObserver, otherwise when the card nears the screen. */
function trackElement(el: HTMLElement): void {
  if (visibilityObserver && !controllersByEl.has(el)) {
    if (!el.closest('.wl-drag-proxy')) visibilityObserver.observe(el);
    return;
  }
  const isNew = !controllersByEl.has(el);
  const ctrl = attachElement(el);
  if (ctrl && isNew) drawSnowdrifts([ctrl]);
}

function parkController(ctrl: SnowdriftController): void {
  activeControllers.delete(ctrl);
  parkedControllers.add(ctrl);
  if (ctrl.tile) ctrl.tile.shape = null;
  ctrl.canvas.width = 0;
  ctrl.canvas.height = 0;
}

function onVisibilityChange(entries: readonly IntersectionObserverEntry[]): void {
  const appeared = new Set<SnowdriftController>();
  let wake = false;
  for (const { target, isIntersecting } of entries) {
    const el = target as HTMLElement;
    const known = controllersByEl.get(el);
    if (!isIntersecting) {
      if (known) {
        parkController(known);
        appeared.delete(known);
      }
      continue;
    }
    if (!el.isConnected || !el.hasAttribute('data-winter-snowdrift')) continue;
    const ctrl = known ?? attachElement(el);
    if (!ctrl) continue;
    if (parkedControllers.delete(ctrl)) {
      activeControllers.add(ctrl);
      // Snow swept off or melted before the card left goes on from where it was.
      wake = true;
    }
    appeared.add(ctrl);
  }
  if (appeared.size) drawSnowdrifts([...appeared]);
  if (wake) wakeLoop();
}

function detachElement(el: HTMLElement): void {
  visibilityObserver?.unobserve(el);
  const ctrl = controllersByEl.get(el);
  if (!ctrl) return;
  activeControllers.delete(ctrl);
  parkedControllers.delete(ctrl);
  controllersByEl.delete(el);
  resizeObserver?.unobserve(el);
  if (ctrl.ownedCanvas && ctrl.canvas.isConnected) {
    ctrl.canvas.remove();
  }
  if (activeControllers.size === 0 && worldParticles.length === 0) {
    clearCooldownTimer();
  }
}

function scanTreeForAttach(root: ParentNode): void {
  if (root instanceof HTMLElement) {
    if (root.closest('.wl-drag-proxy')) return;
    if (root.hasAttribute('data-winter-snowdrift')) {
      trackElement(root);
    }
  }
  root.querySelectorAll?.<HTMLElement>('[data-winter-snowdrift]').forEach((el) => {
    trackElement(el);
  });
}

function scanTreeForDetach(root: Node): void {
  if (!(root instanceof HTMLElement)) return;
  // Moved within the page, not removed: its snow stays.
  if (root.isConnected) return;
  if (controllersByEl.has(root) || root.hasAttribute('data-winter-snowdrift')) {
    detachElement(root);
  }
  root.querySelectorAll?.<HTMLElement>('[data-winter-snowdrift]').forEach((el) => {
    detachElement(el);
  });
}

function resetBrushState(state: PointerBrushState): void {
  state.prev = null;
  state.smoothVx = 0;
  state.smoothVy = 0;
  state.activeId = null;
}

function snapshotTouchControllerRects(): void {
  touchRectSnapshots = new WeakMap<SnowdriftController, TouchRectSnapshot>();
  for (const ctrl of activeControllers) {
    if (!ctrl.el.isConnected || !ctrl.canvas.isConnected) continue;
    const rect = ctrl.el.getBoundingClientRect();
    touchRectSnapshots.set(ctrl, { left: rect.left, top: rect.top, svx: 0, svy: 0 });
  }
}

function seedTouchBrush(x: number, y: number, t: number, activeId: number | null): void {
  touchBrush.prev = { x, y, t };
  touchBrush.smoothVx = 0;
  touchBrush.smoothVy = 0;
  touchBrush.activeId = activeId;
  snapshotTouchControllerRects();
}

function processBrushMove(
  x2: number,
  y2: number,
  eventTime: number,
  isTouch: boolean,
  guardEvent: PointerLikeEvent,
): void {
  const ch = isTouch ? touchBrush : mouseBrush;

  // Do not brush snow while actively dragging a floating card proxy.
  if (document.querySelector('.wl-drag-proxy')) {
    ch.prev = { x: x2, y: y2, t: eventTime };
    ch.smoothVx = 0;
    ch.smoothVy = 0;
    if (isTouch) snapshotTouchControllerRects();
    return;
  }

  // First touch event without an explicit start seeds position without teleporting.
  if (isTouch && !ch.prev) {
    seedTouchBrush(x2, y2, eventTime, ch.activeId);
    return;
  }

  const now = performance.now();
  const dt = ch.prev ? Math.max(5, eventTime - ch.prev.t) / 1000 : 0.016;
  if (ch.prev) {
    const rawVx = Math.max(-MAX_POINTER_SPEED, Math.min(MAX_POINTER_SPEED, (x2 - ch.prev.x) / dt));
    const rawVy = Math.max(-MAX_POINTER_SPEED, Math.min(MAX_POINTER_SPEED, (y2 - ch.prev.y) / dt));
    ch.smoothVx = ch.smoothVx * 0.52 + rawVx * 0.48;
    ch.smoothVy = ch.smoothVy * 0.52 + rawVy * 0.48;
  }

  const mvx = ch.smoothVx;
  const mvy = ch.smoothVy;
  const x1 = ch.prev ? ch.prev.x : x2;
  const y1 = ch.prev ? ch.prev.y : y2;
  const viewportStepDist = Math.hypot(x2 - x1, y2 - y1);
  ch.prev = { x: x2, y: y2, t: eventTime };

  if (viewportStepDist < 0.35 || !isWinterActive() || isReducedMotion()) {
    if (hasActiveTopOverlay()) {
      ch.smoothVx = 0;
      ch.smoothVy = 0;
    }
    if (isTouch) snapshotTouchControllerRects();
    return;
  }

  const xMargin = isTouch ? 14 : 10;
  const yAbove = isTouch ? 26 : 20;
  const brushPx = isTouch ? 28 : 20;
  const nodeTopPad = isTouch ? 10 : 4;
  const nodeBotPad = isTouch ? 16 : 11;

  let anyHit = false;
  let allowedControllers = 0;

  for (const ctrl of activeControllers) {
    const { el, canvas } = ctrl;
    if (!el.isConnected || !canvas.isConnected) continue;
    if (!isPointerAllowedForElement(el, guardEvent)) continue;
    allowedControllers++;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 12 || rect.height <= 0) continue;
    if (rect.bottom < 0 || rect.top > window.innerHeight + 30) continue;
    if (typeof window.getComputedStyle === 'function' && window.getComputedStyle(canvas).display === 'none') {
      continue;
    }

    let sx1 = x1;
    let sy1 = y1;
    let effVx = mvx;
    let effVy = mvy;

    if (isTouch) {
      // Subtract this element's own scroll displacement so vertical page scrolling
      // with a finger resting on a card never explodes its snowdrift, while sideways
      // swipes and flicks over sticky/stationary drifts keep full speed.
      const prevSnap = touchRectSnapshots.get(ctrl);
      const scrollDx = prevSnap ? rect.left - prevSnap.left : 0;
      const scrollDy = prevSnap ? rect.top - prevSnap.top : 0;
      const rawScrollVx = prevSnap ? Math.max(-MAX_POINTER_SPEED, Math.min(MAX_POINTER_SPEED, scrollDx / dt)) : 0;
      const rawScrollVy = prevSnap ? Math.max(-MAX_POINTER_SPEED, Math.min(MAX_POINTER_SPEED, scrollDy / dt)) : 0;
      const svx = (prevSnap?.svx ?? 0) * 0.52 + rawScrollVx * 0.48;
      const svy = (prevSnap?.svy ?? 0) * 0.52 + rawScrollVy * 0.48;
      touchRectSnapshots.set(ctrl, { left: rect.left, top: rect.top, svx, svy });

      sx1 = x1 + scrollDx;
      sy1 = y1 + scrollDy;
      effVx = Math.max(-MAX_POINTER_SPEED, Math.min(MAX_POINTER_SPEED, mvx - svx));
      effVy = Math.max(-MAX_POINTER_SPEED, Math.min(MAX_POINTER_SPEED, mvy - svy));
    }

    const stepDist = Math.hypot(x2 - sx1, y2 - sy1);
    if (stepDist < 0.35) continue;

    const shape = ctrl.tile?.shape;
    if (shape?.sideNodes) {
      const hit = brushSnowBank(ctrl, shape, rect, sx1, sy1, x2, y2, now + COOLDOWN_MS, isTouch, Math.hypot(effVx, effVy));
      if (hit) {
        ctrl.dirtySnow = true;
        anyHit = true;
        if (hit.volume > 0.045) spawnSnowBurstAt(hit.x, hit.y, effVx, effVy, Math.min(1.2, hit.volume * 0.32));
      }
      continue;
    }

    // The drift band is about 30 px tall: sample often enough not to jump over it.
    const samples = Math.max(3, Math.min(24, Math.ceil(stepDist / 14)));
    const stepNorm = Math.min(1, Math.max(0.14, stepDist / 14));
    const speed = Math.hypot(effVx, effVy);

    const anchorY = ctrl.edge === 'bottom' ? rect.bottom : rect.top;
    const round = ctrl.edge === 'round';
    const yBelow = round ? (isTouch ? 28 : 24) : (isTouch ? 18 : 12);
    let knockedVolume = 0;
    let hitX = x2;
    let hitY = anchorY;

    for (let s = 1; s <= samples; s++) {
      const f = s / samples;
      const px = sx1 + (x2 - sx1) * f;
      const py = sy1 + (y2 - sy1) * f;

      if (px < rect.left - xMargin || px > rect.right + xMargin) continue;
      if (py < anchorY - yAbove || py > anchorY + yBelow) continue;

      const uCenter = (px - rect.left) / Math.max(1, rect.width);
      const brushHalfWidth = brushPx / Math.max(120, rect.width);

      for (let i = 0; i < SNOW_NODES; i++) {
        const u = i / (SNOW_NODES - 1);
        const du = Math.abs(u - uCenter);
        const hi = ctrl.h[i] ?? 0;
        if (du > brushHalfWidth || hi <= 0.03) continue;

        const rimY = round ? anchorY + rimOffset(u, rect.width) : anchorY;
        const snowTopY = rimY - hi * SNOW_MAX_PILE_PX;
        if (py >= snowTopY - nodeTopPad && py <= rimY + nodeBotPad) {
          const falloff = Math.cos((du / brushHalfWidth) * (Math.PI * 0.5));
          const speedFactor = Math.min(1, 0.22 + speed / 820);
          const cut = Math.min(hi, (0.24 + 0.62 * speedFactor) * stepNorm * falloff);
          if (cut > 0.006) {
            ctrl.h[i] = Math.max(0.02, hi - cut);
            ctrl.regrowAt[i] = now + COOLDOWN_MS;
            ctrl.dirtySnow = true;
            knockedVolume += cut;
            hitX = px;
            hitY = Math.min(rimY, Math.max(snowTopY, py));
            anyHit = true;
          }
        }
      }
    }

    if (knockedVolume > 0.045) {
      spawnSnowBurstAt(hitX, hitY, effVx, effVy, Math.min(1.2, knockedVolume * 0.32));
    }
  }

  if (allowedControllers === 0) {
    ch.smoothVx = 0;
    ch.smoothVy = 0;
  }

  if (anyHit) {
    wakeLoop();
  }
}

function processSnowdriftTap(x: number, y: number, guardEvent: PointerLikeEvent): void {
  if (!isWinterActive() || isReducedMotion()) return;
  if (document.querySelector('.wl-drag-proxy')) return;

  const now = performance.now();
  let anyHit = false;

  for (const ctrl of activeControllers) {
    const { el, canvas } = ctrl;
    if (!el.isConnected || !canvas.isConnected) continue;
    if (!isPointerAllowedForElement(el, guardEvent)) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 12 || rect.height <= 0) continue;
    if (rect.bottom < 0 || rect.top > window.innerHeight + 30) continue;
    if (typeof window.getComputedStyle === 'function' && window.getComputedStyle(canvas).display === 'none') {
      continue;
    }

    const shape = ctrl.tile?.shape;
    if (shape?.sideNodes) {
      const hit = brushSnowBank(ctrl, shape, rect, x, y, x, y, now + COOLDOWN_MS, true, null);
      if (hit) {
        ctrl.dirtySnow = true;
        anyHit = true;
        if (hit.volume > 0.02) spawnSnowTapPoofAt(hit.x, hit.y);
      }
      continue;
    }

    if (x < rect.left - 14 || x > rect.right + 14) continue;
    const anchorY = ctrl.edge === 'bottom' ? rect.bottom : rect.top;
    const round = ctrl.edge === 'round';
    const yBelow = round ? 28 : 18;
    if (y < anchorY - 26 || y > anchorY + yBelow) continue;

    const uCenter = (x - rect.left) / Math.max(1, rect.width);
    const tapHalfWidth = 26 / Math.max(120, rect.width);
    let knockedVolume = 0;
    let bestDu = Infinity;
    let hitY = anchorY;

    for (let i = 0; i < SNOW_NODES; i++) {
      const u = i / (SNOW_NODES - 1);
      const du = Math.abs(u - uCenter);
      const hi = ctrl.h[i] ?? 0;
      if (du > tapHalfWidth || hi <= 0.03) continue;

      const falloff = Math.cos((du / tapHalfWidth) * (Math.PI * 0.5));
      const cut = Math.min(hi, (0.28 + 0.14 * falloff) * falloff);
      if (cut > 0.006) {
        ctrl.h[i] = Math.max(0.02, hi - cut);
        ctrl.regrowAt[i] = now + COOLDOWN_MS;
        ctrl.dirtySnow = true;
        knockedVolume += cut;
        if (du < bestDu) {
          bestDu = du;
          const rimY = round ? anchorY + rimOffset(u, rect.width) : anchorY;
          const snowTopY = rimY - hi * SNOW_MAX_PILE_PX;
          hitY = Math.min(rimY, Math.max(snowTopY, y));
        }
      }
    }

    if (knockedVolume > 0.02) {
      spawnSnowTapPoofAt(x, hitY);
      anyHit = true;
    }
  }

  if (anyHit) {
    wakeLoop();
  }
}

function isTapAllowedAtPointerDown(e: PointerEvent): boolean {
  if (!hasActiveTopOverlay()) return true;
  for (const ctrl of activeControllers) {
    if (ctrl.el.isConnected && isPointerAllowedForElement(ctrl.el, e)) {
      return true;
    }
  }
  return false;
}

function onPointerDown(e: PointerEvent): void {
  if (e.pointerType === 'touch') {
    lastPointerTouchDownTs = e.timeStamp;
    pointerTouchSuppressed = false;
    seedTouchBrush(e.clientX, e.clientY, e.timeStamp, e.pointerId);
    if (activeTap && activeTap.pointerType === 'touch' && activeTap.pointerId !== e.pointerId) {
      activeTap = null;
      return;
    }
    if (!isTapAllowedAtPointerDown(e)) {
      activeTap = null;
      return;
    }
    activeTap = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX: e.clientX,
      startY: e.clientY,
      downTime: e.timeStamp,
      maxDist: 0,
      cancelled: false,
    };
    return;
  }

  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!isTapAllowedAtPointerDown(e)) {
    activeTap = null;
    return;
  }
  activeTap = {
    pointerId: e.pointerId,
    pointerType: e.pointerType,
    startX: e.clientX,
    startY: e.clientY,
    downTime: e.timeStamp,
    maxDist: 0,
    cancelled: false,
  };
}

function onPointerMove(e: PointerEvent): void {
  if (activeTap && activeTap.pointerId === e.pointerId) {
    const dist = Math.hypot(e.clientX - activeTap.startX, e.clientY - activeTap.startY);
    if (dist > activeTap.maxDist) activeTap.maxDist = dist;
    if (activeTap.maxDist >= TAP_MAX_MOVE_PX) activeTap.cancelled = true;
  }

  // Event time, not handler time: a late handler would fake a huge speed.
  const eventTime = e.timeStamp;
  if (e.pointerType === 'touch') {
    if (touchBrush.activeId !== null && e.pointerId !== touchBrush.activeId) return;
    lastPointerTouchMoveTs = eventTime;
    pointerTouchSuppressed = false;
    processBrushMove(e.clientX, e.clientY, eventTime, true, e);
    return;
  }
  processBrushMove(e.clientX, e.clientY, eventTime, false, e);
}

function onPointerUp(e: PointerEvent): void {
  const tap = activeTap && activeTap.pointerId === e.pointerId ? activeTap : null;
  if (tap) {
    activeTap = null;
    const elapsed = e.timeStamp - tap.downTime;
    const dist = Math.max(tap.maxDist, Math.hypot(e.clientX - tap.startX, e.clientY - tap.startY));
    if (!tap.cancelled && elapsed >= 0 && elapsed < TAP_MAX_DURATION_MS && dist < TAP_MAX_MOVE_PX) {
      processSnowdriftTap(e.clientX, e.clientY, e);
    }
  }

  if (e.pointerType !== 'touch') return;
  if (touchBrush.activeId === null || touchBrush.activeId === e.pointerId) {
    resetBrushState(touchBrush);
    pointerTouchSuppressed = false;
  }
}

function onPointerCancel(e: PointerEvent): void {
  if (activeTap && activeTap.pointerId === e.pointerId) {
    activeTap = null;
  }
  if (e.pointerType !== 'touch') return;
  // Mobile browsers fire pointercancel when native scrolling takes over, while
  // passive touchmove keeps streaming. Let touchmove continue seamlessly.
  pointerTouchSuppressed = true;
}

function onTouchStart(e: TouchEvent): void {
  if (e.touches.length !== 1) {
    activeTap = null;
    resetBrushState(touchBrush);
    return;
  }
  const touch = e.touches[0];
  if (!touch) return;
  if (!touchBrush.prev || Math.abs(e.timeStamp - lastPointerTouchDownTs) > 32) {
    seedTouchBrush(touch.clientX, touch.clientY, e.timeStamp, touch.identifier);
  }
}

function onTouchMove(e: TouchEvent): void {
  if (e.touches.length !== 1) {
    activeTap = null;
    resetBrushState(touchBrush);
    return;
  }
  if (!pointerTouchSuppressed && Math.abs(e.timeStamp - lastPointerTouchMoveTs) < 12) {
    return;
  }
  const touch =
    (touchBrush.activeId !== null
      ? Array.from(e.touches).find((item) => item.identifier === touchBrush.activeId)
      : null) ?? e.touches[0];
  if (!touch) return;
  processBrushMove(touch.clientX, touch.clientY, e.timeStamp, true, {
    clientX: touch.clientX,
    clientY: touch.clientY,
    target: e.target,
  });
}

function onTouchEnd(e: TouchEvent): void {
  if (e.touches.length === 0) {
    resetBrushState(touchBrush);
    pointerTouchSuppressed = false;
  }
}

function markAllDirtyAndWake(): void {
  for (const ctrl of activeControllers) {
    ctrl.dirtySnow = true;
  }
  if (activeControllers.size > 0) {
    wakeLoop();
  }
}

function startGlobalSnowdrifts(): void {
  if (!isBrowser()) return;
  mountCount++;
  if (mountCount > 1) return;

  ensureWorldCanvas();

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      let dirty = false;
      for (const entry of entries) {
        const ctrl = controllersByEl.get(entry.target as HTMLElement);
        if (ctrl) {
          ctrl.dirtySnow = true;
          dirty = true;
        }
      }
      if (dirty) wakeLoop();
    });
  }

  if (typeof IntersectionObserver !== 'undefined') {
    // `scrollMargin` widens scrolling containers the way `rootMargin` widens the window.
    const options: IntersectionObserverInit & { scrollMargin?: string } = {
      rootMargin: NEAR_SCREEN_MARGIN,
      scrollMargin: NEAR_SCREEN_MARGIN,
    };
    visibilityObserver = new IntersectionObserver(onVisibilityChange, options);
  }

  scanTreeForAttach(document);

  if (typeof MutationObserver !== 'undefined' && document.body) {
    domObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes') {
          const target = m.target;
          if (target instanceof HTMLElement) {
            if (target.hasAttribute('data-winter-snowdrift')) {
              trackElement(target);
            } else {
              detachElement(target);
            }
          }
          continue;
        }

        for (const node of m.addedNodes) {
          if (node instanceof HTMLCanvasElement && (node.dataset.managedSnowdrift === '1' || node.classList.contains('winter-world-canvas'))) {
            continue;
          }
          if (node instanceof HTMLElement) {
            scanTreeForAttach(node);
          }
        }
        for (const node of m.removedNodes) {
          if (node instanceof HTMLCanvasElement && (node.dataset.managedSnowdrift === '1' || node.classList.contains('winter-world-canvas'))) {
            continue;
          }
          if (node instanceof HTMLElement) {
            scanTreeForDetach(node);
          }
        }
      }
    });

    domObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-winter-snowdrift'],
    });
  }

  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    themeObserver = new MutationObserver(() => {
      markAllDirtyAndWake();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-palette', 'data-accent'],
    });
  }

  const { winterVisible } = useWinterTheme();
  stopWinterWatch = watch(winterVisible, () => {
    markAllDirtyAndWake();
  });

  if (!listenersAttached) {
    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerCancel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('resize', resizeWorldCanvas, { passive: true });
    listenersAttached = true;
  }
}

function stopGlobalSnowdrifts(): void {
  if (mountCount <= 0) return;
  mountCount--;
  if (mountCount > 0) return;

  if (rafId !== null && isBrowser()) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  clearCooldownTimer();

  domObserver?.disconnect();
  domObserver = null;
  themeObserver?.disconnect();
  themeObserver = null;
  resizeObserver?.disconnect();
  resizeObserver = null;
  visibilityObserver?.disconnect();
  visibilityObserver = null;
  stopWinterWatch?.();
  stopWinterWatch = null;

  if (listenersAttached && isBrowser()) {
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('touchstart', onTouchStart);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchEnd);
    window.removeEventListener('resize', resizeWorldCanvas);
    listenersAttached = false;
  }

  for (const ctrl of [...activeControllers, ...parkedControllers]) {
    detachElement(ctrl.el);
  }
  activeControllers.clear();
  parkedControllers.clear();
  clearSnowSlots();
  worldParticles.length = 0;
  worldHadParticles = false;
  resetBrushState(mouseBrush);
  resetBrushState(touchBrush);
  touchRectSnapshots = new WeakMap<SnowdriftController, TouchRectSnapshot>();
  lastPointerTouchDownTs = -Infinity;
  lastPointerTouchMoveTs = -Infinity;
  pointerTouchSuppressed = false;
  activeTap = null;

  if (worldCanvas?.isConnected) {
    worldCanvas.remove();
  }
  worldCanvas = null;
}

/**
 * Mounts the global deformable snowdrift & world particle engine.
 * Auto-binds to Vue component lifecycle when called inside `setup()`,
 * or runs immediately and returns a manual cleanup callback when called standalone.
 */
export function useGlobalWinterSnowdrifts(): () => void {
  if (!isBrowser()) return () => {};
  let started = false;
  let stopped = false;
  const start = () => {
    if (started || stopped) return;
    started = true;
    startGlobalSnowdrifts();
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (started) {
      started = false;
      stopGlobalSnowdrifts();
    }
  };

  if (getCurrentInstance()) {
    onMounted(start);
    onBeforeUnmount(stop);
  } else {
    start();
  }

  return stop;
}

/**
 * Synchronizes an element's thermal state with its snowdrift:
 * melts into water droplets & rising steam when `hot` is true (once `wavePhase > 0.16`
 * if `waveActive`), and allows smooth snow regrowth when `hot` turns false.
 */
export function setSnowdriftThermalState(el: HTMLElement | null, state: SnowdriftThermalState): void {
  if (!el) return;
  pendingThermalByEl.set(el, {
    hot: state.hot,
    waveActive: state.waveActive,
    wavePhase: state.wavePhase,
  });

  const ctrl = controllersByEl.get(el);
  if (!ctrl) return;

  ctrl.hot = state.hot;
  ctrl.waveActive = Boolean(state.waveActive);
  ctrl.wavePhase = state.wavePhase ?? (state.hot ? 1 : 0);

  if (ctrl.hot) {
    if (!ctrl.waveActive || ctrl.wavePhase > 0.16) {
      wakeLoop();
    }
  } else if (!ctrl.waveActive) {
    wakeLoop();
  }
}

/**
 * Spawns the golden shockwave ring, 17 radial 360-degree flame sparks, and rising
 * extinguished smoke/steam puffs at viewport coordinates `(clientX, clientY)`.
 * Works even when winter snow is disabled.
 */
export function triggerWinterFlamePopBurst(clientX: number, clientY: number): void {
  if (!isBrowser() || isReducedMotion()) return;
  ensureWorldCanvas();

  worldParticles.push({
    kind: 'pop_ring',
    x: clientX,
    y: clientY,
    r0: 5,
    r1: 29,
    age: 0,
    maxAge: 0.30,
  });

  const count = 17;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
    const spd = 82 + Math.random() * 105;
    worldParticles.push({
      kind: 'pop_spark',
      x: clientX + Math.cos(ang) * 4,
      y: clientY + Math.sin(ang) * 4,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 14,
      r: 1.8 + Math.random() * 1.9,
      hue: 16 + Math.random() * 34,
      age: 0,
      maxAge: 0.28 + Math.random() * 0.20,
    });
  }

  spawnSteamPuffs(clientX, clientY - 3);
  wakeLoop();
}
