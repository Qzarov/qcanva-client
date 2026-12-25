import type { FireRenderParams } from './useWishlistFireShader';

/**
 * The wishlist fire without WebGL: `WISHLIST_FIRE_FRAGMENT_SHADER` computed on the CPU.
 *
 * Browsers switch WebGL off for good after a few GPU crashes. The flames only live in a thin band around
 * the card, so their heat is sampled there on a coarse grid, stretched to device pixels and coloured
 * afterwards: the edges between the colours stay as sharp as in the shader.
 *
 * Every formula mirrors the shader. Change one, change the other: `tests/wishlist-fire.spec.ts` compares them.
 */

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smoothstep = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const smax = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return mix(a, b, h) + k * h * (1 - h);
};
const mod289 = (v: number) => v - Math.floor(v / 289) * 289;
const permute = (v: number) => mod289((v * 34 + 1) * v);

function corner(hash: number, x: number, y: number): number {
  const m = 0.5 - x * x - y * y;
  if (m <= 0) return 0;
  // The shader takes C.xxx here, not the C.www of the textbook noise.
  const turn = hash * 0.211324865405187;
  const gx = 2 * (turn - Math.floor(turn)) - 1;
  const h = Math.abs(gx) - 0.5;
  const a = gx - Math.floor(gx + 0.5);
  return m * m * m * m * (1.79284291400159 - 0.85373472095314 * (a * a + h * h)) * (a * x + h * y);
}

function snoise(x: number, y: number): number {
  const s = (x + y) * 0.366025403784439;
  const ix = Math.floor(x + s);
  const iy = Math.floor(y + s);
  const t = (ix + iy) * 0.211324865405187;
  const x0 = x - ix + t;
  const y0 = y - iy + t;
  const ox = x0 > y0 ? 1 : 0;
  const oy = 1 - ox;
  const hx = mod289(ix);
  const hy = mod289(iy);
  return 130 * (
    corner(permute(permute(hy) + hx), x0, y0)
    + corner(permute(permute(hy + oy) + hx + ox), x0 + 0.211324865405187 - ox, y0 + 0.211324865405187 - oy)
    + corner(permute(permute(hy + 1) + hx + 1), x0 - 0.577350269189626, y0 - 0.577350269189626)
  );
}

function laminarFbm(x: number, y: number): number {
  return 0.64 * snoise(x, y)
    + 0.36 * snoise((0.8 * x - 0.6 * y) * 1.82 + 2.3, (0.6 * x + 0.8 * y) * 1.82 + 4.1);
}

/** What one point of the fire holds: flame heat, smoke and the glow around it. */
type Sample = [heat: number, smoke: number, glow: number];

function waveFuel(f: FireRenderParams, qx: number, qy: number): number {
  const v = clamp(qy / Math.max(1, f.h) + 0.5, 0, 1);
  const u = clamp(qx / Math.max(1, f.w) + 0.5, 0, 1);
  const side = Math.min(u, 1 - u) * 2;
  const bottom = (1 - smoothstep(0, 0.12, v)) * smoothstep(0.04, 0.22, side);
  let enterAt = mix(v * 0.96, side * 0.22, bottom);
  enterAt = mix(enterAt, 0.96 + side * 0.18, smoothstep(0.88, 1, v));
  const leaveAt = 0.1 * (1 - u) + (0.72 + 0.9 * (1 - u)) * v;
  const enter = clamp((f.headPos * 1.36 - enterAt) / 0.22, 0, 1);
  const leave = clamp((leaveAt - f.tailPos * 1.86 + 0.14) / 0.26, 0, 1);
  return Math.sin(enter * 1.5707963) * Math.sin(leave * 1.5707963);
}

function addWave(f: FireRenderParams, px: number, py: number, dRaw: number, t: number, out: Sample): void {
  const hx = f.w / 2;
  const hy = f.h / 2;
  const gapFence = (1 - smoothstep(10.8, 13.1, Math.max(0, Math.abs(px) - hx)))
    * (1 - smoothstep(15.5, 18.3, Math.max(0, py - hy)))
    * (1 - smoothstep(5.5, 8.5, Math.max(0, -hy - py)));
  if (gapFence <= 0) return;
  // The flames lean at most this far, so without fuel around there is nothing to burn here.
  if (waveFuel(f, px, py) <= 0 && waveFuel(f, px, py - 21) <= 0 && waveFuel(f, px - 24, py) <= 0 && waveFuel(f, px + 24, py) <= 0) return;

  const ux = px / 18 + f.seed * 11.3;
  const uy = py / 38 + f.seed * 6.7;
  const qx = laminarFbm(ux, uy - t * 1.35);
  const qy = laminarFbm(ux + 3.7, uy - t * 1.55 + 2.1);
  const curl = laminarFbm(ux * 1.25 + 0.54 * qx + 1.4, uy * 1.25 + 0.54 * qy - t * 1.8);

  const sideMask = smoothstep(hx - 16, hx + 1, Math.abs(px)) * (1 - smoothstep(hy - 4, hy + 10, py));
  const topMask = smoothstep(hy - 12, hy + 3, py);

  const wallEnv = 0.5 + 0.5 * Math.sin(py / 11.5 - t * 3.2 + curl * 1.35 + f.seed * 2.7)
    * (0.72 + 0.28 * snoise(py / 28 - t, Math.sign(px)));
  const wallTongue = clamp(wallEnv * 1.16 - 0.1, 0, 1) ** 1.55;
  const lean = f.converge * Math.max(0, py - (hy - 4)) * 0.36;
  const topEnv = 0.5 + 0.5 * Math.sin((px + lean) / 8.2 + curl * 1.55 - py / 19 + f.seed * 4.1 + t * 1.05)
    * (0.74 + 0.26 * snoise(px / 22, -t * 1.05));
  const topTongue = clamp(topEnv * 1.18 - 0.12, 0, 1) ** 1.65;
  const crest = mix(topTongue, wallTongue, sideMask);

  const inward = -Math.sign(px) * sideMask * (1.2 + 11.4 * wallTongue);
  const sway = curl * 6 * (1 - 0.45 * sideMask);
  const rise = 5.5 + 15.5 * mix(qy * 0.5 + 0.5, topTongue, topMask);
  const fuel = Math.max(waveFuel(f, px, py) * 0.82, waveFuel(f, px + inward - sway * 0.55 + topMask * lean, py - rise));
  if (fuel <= 0.01) return;

  const reach = (0.9 + (11.8 * sideMask + 17.2 * topMask + 6.2 * (1 - Math.max(sideMask, topMask))) * crest) * fuel;
  const outside = Math.max(dRaw, 0);
  const far = outside / Math.max(0.65, reach);
  const base = (1 - smoothstep(0, 1.1 * fuel, outside)) * 0.34;
  const ridge = clamp(1 - Math.abs(curl * 0.95), 0, 1) ** 1.15;
  const body = (0.66 + 0.38 * ridge) * clamp(1.04 - far, 0, 1) ** 0.62 * smoothstep(0.01, 0.16, crest);
  const trim = smoothstep(-2.8, 0.4, dRaw) * gapFence;
  out[0] = smax(out[0], (body * 0.98 + base) * fuel ** 0.55 * trim, 0.14);
  out[1] = Math.max(out[1], smoothstep(0.76, 0.95, 1 - Math.abs(curl)) * smoothstep(0.35, 0.85, far) * (1 - smoothstep(0.95, 1.32, far)) * fuel * trim);
  out[2] = Math.max(out[2], (1 - smoothstep(0, 7.5, outside)) * 0.38 * fuel * trim);
}

function addInflow(f: FireRenderParams, px: number, py: number, t: number, out: Sample): void {
  const hx = f.w / 2;
  const hy = f.h / 2;
  if (f.inflow >= 0.998 || px < -hx - 14 || px > -hx + 56 || py > hy + 18.5 || py < hy - 52) return;
  const fence = (1 - smoothstep(10.5, 13, Math.max(0, -hx - px))) * (1 - smoothstep(15, 18, Math.max(0, py - hy)));
  if (fence <= 0.004) return;
  const bx = -hx + f.baubleX;
  const by = hy - f.baubleY;
  const vx = px - bx;
  const vy = py - (by - 9.2);
  const r = Math.hypot(vx, vy);
  if (r > 54) return;
  const ang = Math.atan2(vy, vx);
  const sector = smoothstep(0.98, 1.26, ang) * (1 - smoothstep(2.8, 3.08, ang));
  if (sector <= 0.004) return;

  const glass = 1 - smoothstep(-1.2, 0.7, Math.hypot(px - bx, py - by) - 14.5);
  const rim = clamp(mix(1, glass, smoothstep(2.52, 2.9, ang) + (1 - smoothstep(1.02, 1.32, ang))), 0, 1);
  const swirl = ang + (r / 30) * 0.34 * Math.sin(ang - 2.12);
  const ux = swirl * 2.3 + f.seed * 3.1;
  const uy = r / 13 + t * 1.4;
  const curl = laminarFbm(ux, uy);
  const detail = snoise(ux * 1.85 + curl * 0.65, uy * 1.85 + t * 1.25);
  const fan = 0.5 + 0.5 * Math.sin(swirl * 6.4 + curl * 1.65 + r * 0.08 + t * 1.3 + f.seed * 2.1);
  const crest = clamp(fan * 1.2 - 0.14, 0, 1) ** 1.65;
  const dive = 1 - smoothstep(0, 0.4, f.inflow);
  const inner = Math.max(0, 27 * dive - 7.5 * crest * (1 - 0.5 * dive));
  const retract = smoothstep(0.2, 0.95, f.inflow);
  const outer = mix(26.5, 5.5, retract) + mix(21.5, 8, retract) * crest;
  const body = smoothstep(inner - 1.8, inner + 4.2, r) * (1 - smoothstep(outer - 8.5, outer + 1.2, r));
  if (body <= 0.004) return;

  const ridge = clamp(1 - Math.abs(curl * 0.92), 0, 1) ** 1.15;
  const along = clamp((r - inner) / Math.max(5, outer - inner), 0, 1);
  const env = Math.sin(clamp(f.inflow * 1.03, 0, 1) * 3.14159265);
  const clip = sector * rim * mix(1, glass, smoothstep(0.72, 0.95, f.inflow)) * fence;
  const heat = body * (0.34 + 0.76 * crest) * (0.68 + 0.34 * ridge + 0.12 * detail) * mix(1.1, 0.64, along ** 0.75) * clip * Math.max(0, env) ** 0.34;
  const smoke = body * (1 - crest * 0.6) * smoothstep(0.4, 0.95, along) * clip * env * 0.45;
  if (heat <= 0.004 && smoke <= 0.004) return;
  out[0] = smax(out[0], heat, 0.16);
  out[1] = Math.max(out[1], smoke);
  out[2] = Math.max(out[2], clamp(heat, 0, 1) ** 1.7 * 0.42);
}

function addPop(f: FireRenderParams, px: number, py: number, out: Sample): void {
  const dx = px + f.w / 2 - f.baubleX;
  const dy = py - (f.h / 2 - f.baubleY - 1 + f.pop * 3);
  const dist = Math.hypot(dx, dy);
  if (dist > 24) return;
  const ang = Math.atan2(dy, dx);
  const wobble = snoise(Math.cos(ang) * 1.8 + f.seed, Math.sin(ang) * 1.8 - f.pop * 4.5) * (1.8 + 3.2 * f.pop);
  if (f.pop < 0.24) {
    const k = f.pop / 0.24;
    const radius = mix(6.5, 11.2, Math.sin(k * 1.5707963)) + wobble * 0.35;
    out[0] = (1 - smoothstep(radius * 0.25, radius, dist)) * (1 + 0.35 * k);
    return;
  }
  const k = clamp((f.pop - 0.24) / 0.76, 0, 1);
  const outer = mix(11.2, 16.5, k ** 0.55) + wobble * 0.75;
  const inner = mix(0.5, 16.2, k ** 0.42) - wobble * 0.45;
  const ring = smoothstep(inner - 1.2, inner + 1.4, dist) * (1 - smoothstep(outer - 1.6, outer + 0.8, dist));
  const droplets = smoothstep(0.25 + k * 0.55, 0.85, 0.5 + 0.5 * Math.sin(ang * 7 + wobble * 1.4));
  const fade = 1 - smoothstep(0.45, 0.96, k);
  const glass = 1 - smoothstep(-1, 1.2, dist - 14.4);
  out[0] = ring * mix(1, droplets, k) * fade * 1.15 * glass;
  out[1] = fade * 0.45 * glass * (1 - smoothstep(8, 14, dist));
}

function addLantern(f: FireRenderParams, px: number, py: number, t: number, out: Sample): void {
  if (f.pop > 0.001) {
    addPop(f, px, py, out);
  } else if (f.cornerPower > 0.004) {
    const hx = f.w / 2;
    const hy = f.h / 2;
    const bx = -hx + f.baubleX;
    const by = hy - f.baubleY;
    const lx = px - mix(-hx + 6, bx, f.enclose);
    const ly = py - mix(hy - 14, by - 11.2, f.enclose);
    const tf = t * (1 + 0.85 * f.flare);
    const power = 0.45 + 0.55 * f.cornerPower;
    const height = mix(25, mix(17.2, 25.2, f.flare), f.enclose) * (0.9 + (0.1 + 0.06 * f.flare) * Math.sin(tf * 3.1 + f.seed * 1.9)) * power;
    const v = ly / Math.max(3.5, height);
    if (v < -0.15 || v > 1.22) return;
    const bend = (Math.sin(v * 4.5 - tf * 3.6 + f.seed * 2.3) * (1.9 + 1.4 * f.flare)
      + snoise(v * 1.7 - tf * 2, f.seed * 4.7) * (1.7 + 1.3 * f.flare)) * clamp(v, 0, 1.2) ** 0.85;
    const half = mix(6.4, mix(4.6, 6.8, f.flare), f.enclose) * smoothstep(-0.13, 0.13, v)
      * clamp(1.08 - v, 0, 1.08) ** mix(0.8, 0.66, f.flare) * power;
    const rx = Math.abs(lx - bend) / Math.max(0.35, half);
    const lick = snoise((lx - bend) * 0.22, v * 2.5 - tf * 2.5 + f.seed * 3.1) * (0.24 + 0.14 * f.flare) * clamp(v, 0, 1.1);
    const contain = mix(1, 1 - smoothstep(-1.4, 0.7, Math.hypot(px - bx, py - by) - 14.5), f.enclose) * f.cornerPower;
    const heat = clamp(1.06 + 0.24 * f.flare - rx + lick, 0, 1.25) * smoothstep(-0.13, 0.04, v) * (1 - smoothstep(0.14, 1.16, v));
    const wisp = (1 - Math.abs(rx - 0.85)) * smoothstep(0.26, 0.65, v) * (1 - smoothstep(0.92, 1.2, v)) * (0.55 + 0.35 * f.flare);
    out[0] = heat * contain;
    out[1] = Math.max(0, wisp) * contain;
  }
  out[2] = clamp(out[0] * 1.15, 0, 1) ** 1.8 * 0.55;
}

function sampleFire(f: FireRenderParams, px: number, py: number, t: number, out: Sample): void {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  const hx = f.w / 2;
  const hy = f.h / 2;
  const qx = Math.abs(px) - hx + 17;
  const qy = Math.abs(py) - hy + 17;
  const dRaw = Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - 17;
  if (dRaw > 21) return;
  const zone = f.inflow > 0.003 ? px < -hx + 92 && py > hy - 84 : px < -hx + 50 && py > hy - 50;
  if (zone) {
    addLantern(f, px, py, t, out);
    if (f.inflow > 0.003) addInflow(f, px, py, t, out);
  }
  if (f.waveActive && dRaw >= -3.8 && dRaw <= 19.5) addWave(f, px, py, dRaw, t, out);
}

type Rgb = [number, number, number];
const HEAT_STEPS = 640;
const HEAT_MAX = 1.6;
const palettes = new Map<boolean, Float32Array>();

/** `firePalette` of the shader by heat: r, g, b (0..255) and how much of the pixel is flame. */
function palette(isLight: boolean): Float32Array {
  const ready = palettes.get(isLight);
  if (ready) return ready;
  const orange: Rgb = [0.97, 0.49, 0.09];
  const stops: Array<[number, number, Rgb]> = [
    [0.3, 0.35, isLight ? [0.84, 0.19, 0.06] : [0.87, 0.22, 0.08]],
    [0.41, 0.46, orange],
    [0.47, 0.525, [1, 0.82, 0.08]],
    [0.68, 0.74, [1, 0.93, 0.52]],
    [0.79, 0.86, [1, 0.99, 0.93]],
  ];
  const table = new Float32Array((HEAT_STEPS + 1) * 4);
  for (let i = 0; i <= HEAT_STEPS; i += 1) {
    const heat = (i / HEAT_STEPS) * HEAT_MAX;
    for (let c = 0; c < 3; c += 1) {
      table[i * 4 + c] = 255 * stops.reduce((value, [from, to, color]) => mix(value, color[c]!, smoothstep(from, to, heat)), orange[c]!);
    }
    table[i * 4 + 3] = smoothstep(0.24, 0.295, heat);
  }
  palettes.set(isLight, table);
  return table;
}

let grid = new Float32Array(0);
let pixels = new Uint8ClampedArray(0);

/** Paints the part of the canvas between two corners (CSS px), sampling the fire every `step` px. */
function paintRegion(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  ch: number,
  f: FireRenderParams,
  region: { left: number; top: number; right: number; bottom: number },
  step: number,
): void {
  const x0 = Math.max(0, Math.round(region.left * dpr));
  const y0 = Math.max(0, Math.round(region.top * dpr));
  const width = Math.min(ctx.canvas.width, Math.round(region.right * dpr)) - x0;
  const height = Math.min(ctx.canvas.height, Math.round(region.bottom * dpr)) - y0;
  if (width <= 0 || height <= 0) return;

  const cols = Math.ceil(width / dpr / step) + 2;
  const rows = Math.ceil(height / dpr / step) + 2;
  if (grid.length < cols * rows * 3) grid = new Float32Array(cols * rows * 3);
  const cells = grid;
  const t = f.nowSec * 0.44;
  const sample: Sample = [0, 0, 0];
  for (let row = 0, at = 0; row < rows; row += 1) {
    const py = ch - f.padBot - f.h / 2 - (y0 / dpr + row * step);
    for (let col = 0; col < cols; col += 1, at += 3) {
      sampleFire(f, x0 / dpr + col * step - f.padX - f.w / 2, py, t, sample);
      cells[at] = sample[0];
      cells[at + 1] = sample[1];
      cells[at + 2] = sample[2];
    }
  }

  const size = width * height * 4;
  if (pixels.length < size) pixels = new Uint8ClampedArray(size);
  const data = pixels.subarray(0, size);
  data.fill(0);
  const colors = palette(f.isLight);
  const smokeColor: Rgb = f.isLight ? [234.6, 147.9, 81.6] : [224.4, 229.5, 242.3];
  const smokeShare = f.isLight ? 0.13 : 0.14;
  const glowShare = f.isLight ? 0.16 : 0.22;
  const scale = 1 / (dpr * step);
  for (let y = 0; y < height; y += 1) {
    const gy = (y + 0.5) * scale;
    const row = Math.floor(gy);
    const ky = gy - row;
    let col = -1;
    let empty = true;
    let a = 0;
    let b = 0;
    for (let x = 0; x < width; x += 1) {
      const gx = (x + 0.5) * scale;
      const next = Math.floor(gx);
      if (next !== col) {
        col = next;
        a = (row * cols + col) * 3;
        b = a + cols * 3;
        empty = cells[a]! + cells[a + 1]! + cells[a + 2]! + cells[a + 3]! + cells[a + 4]! + cells[a + 5]!
          + cells[b]! + cells[b + 1]! + cells[b + 2]! + cells[b + 3]! + cells[b + 4]! + cells[b + 5]! <= 0;
      }
      if (empty) continue;
      const kx = gx - col;
      const heat = mix(mix(cells[a]!, cells[a + 3]!, kx), mix(cells[b]!, cells[b + 3]!, kx), ky);
      const smoke = mix(mix(cells[a + 1]!, cells[a + 4]!, kx), mix(cells[b + 1]!, cells[b + 4]!, kx), ky);
      const glow = mix(mix(cells[a + 2]!, cells[a + 5]!, kx), mix(cells[b + 2]!, cells[b + 5]!, kx), ky);
      const tone = Math.min(HEAT_STEPS, Math.max(0, Math.round((heat / HEAT_MAX) * HEAT_STEPS))) * 4;
      const flame = colors[tone + 3]!;
      const wFlame = flame * 0.97;
      const wSmoke = smoke * (1 - flame * 0.65) * smokeShare;
      const wGlow = glow * glowShare * (1 - flame);
      const alpha = wFlame + wSmoke + wGlow;
      if (alpha <= 0.004) continue;
      const pixel = (y * width + x) * 4;
      data[pixel] = (colors[tone]! * wFlame + smokeColor[0] * wSmoke + 255 * wGlow) / alpha;
      data[pixel + 1] = (colors[tone + 1]! * wFlame + smokeColor[1] * wSmoke + 158 * wGlow) / alpha;
      data[pixel + 2] = (colors[tone + 2]! * wFlame + smokeColor[2] * wSmoke + 41 * wGlow) / alpha;
      data[pixel + 3] = Math.min(1, alpha) * 255;
    }
  }
  ctx.putImageData(new ImageData(data, width, height), x0, y0);
}

/** Draws one frame of a card's fire into its (cleared) canvas. Same arguments as the WebGL engine. */
export function renderFireInSoftware(ctx: CanvasRenderingContext2D, cw: number, ch: number, dpr: number, f: FireRenderParams): void {
  const cardTop = ch - f.padBot - f.h;
  // The bauble is small and has thin glass edges: it gets every pixel, the wave every second one.
  const bauble = { left: 0, top: cardTop - 22, right: f.padX + (f.inflow > 0.003 ? 92 : 50), bottom: cardTop + (f.inflow > 0.003 ? 84 : 50) };
  if (f.waveActive) {
    // Only the edges burn; 10px inwards also takes in the rounded corners.
    const top = cardTop + 10;
    const bottom = Math.max(top, cardTop + f.h - 10);
    const strips = [
      { left: 0, top: cardTop - 22, right: cw, bottom: top },
      { left: 0, top: bottom, right: cw, bottom: ch },
      { left: 0, top, right: f.padX + 10, bottom },
      { left: f.padX + f.w - 10, top, right: cw, bottom },
    ];
    for (const strip of strips) paintRegion(ctx, dpr, ch, f, strip, 2);
  }
  if (!f.waveActive || f.inflow > 0.003 || f.cornerPower > 0.004 || f.pop > 0.001) paintRegion(ctx, dpr, ch, f, bauble, 1);
}
