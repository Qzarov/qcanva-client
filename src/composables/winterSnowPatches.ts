/** A tile shares the global drift's node budget, melt cycle and particle loop. */
export interface SnowSurface {
  base: Float32Array;
  h: Float32Array;
  regrowAt: Float64Array;
  hot: boolean;
}
type Rim = [x: number, y: number, nx: number, ny: number];
type Pile = [start: number, end: number, height: number, phase: number];
type Point = [number, number];
interface Sample {
  rim: Rim;
  height: number;
  node: number;
  fraction: number;
}
interface Shape {
  width: number;
  kind: 'full' | 'corners' | 'edge' | 'bank' | 'islands';
  lines: Sample[][];
  sideNodes: Rim[] | null;
}
export interface SnowTile {
  seed: number;
  rank: number;
  radius: number;
  shape: Shape | null;
}
export interface SnowPalette {
  top: string;
  mid: string;
  bot: string;
  shadow: string;
  crest: string;
  outline: string;
}
export const SNOW_MAX_PILE_PX = 16.5;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const hashes = new Map<number, number>();
let sequence = 0;
export function clearSnowSlots() {
  hashes.clear();
  sequence = 0;
}

function hash(key: string): number {
  let x = 2166136261;
  for (let i = 0; i < key.length; i++) x = Math.imul(x ^ key.charCodeAt(i), 16777619);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

/** Assign a low-discrepancy sequence on first sight, so full caps don't cluster.
 * Retain a bounded set of numeric keys for cards remounted after filtering. */
export function snowTileFor(el: HTMLElement): SnowTile | null {
  if (!el.matches('.q-tile,.wl-card,.ui-add-tile,.dashboard-add-tile')) return null;
  const key =
    el.dataset.itemId ||
    el.dataset.selectKey ||
    el.dataset.folderFile ||
    el.dataset.resourceId ||
    el.getAttribute('href') ||
    el.querySelector('.q-tile-name')?.textContent?.trim() ||
    el.getAttribute('aria-label') ||
    el.textContent?.trim().slice(0, 72) ||
    'tile';
  const seed = hash(key);
  const wishes = el.matches('.wl-card,.ui-add-tile');
  let rank = hashes.get(seed);
  if (rank === undefined) {
    if (hashes.size >= 4096) hashes.delete(hashes.keys().next().value!);
    rank = ((wishes ? 0.69 : 0.517) + sequence++ * 0.38196601125 + ((seed >>> 21) / 2048 - 0.5) * 0.063) % 1;
    hashes.set(seed, rank);
  }
  return { seed, rank, radius: wishes ? 17 : 14, shape: null };
}

// Signed arc length along the top edge, continuing down either rounded corner.
// Coordinates include the canvas's 6px horizontal and 20px vertical padding.
function rimAt(x: number, w: number, r: number): Rim {
  const sign = x < w / 2 ? -1 : 1;
  const d = sign < 0 ? x : w - x;
  if (d >= r) return [x + 6, 20.7, 0, -1];
  const a = Math.min(Math.PI / 2, (r - d) / r);
  const top = r * (1 - Math.sin(a));
  return [
    6 + (sign < 0 ? top : w - top),
    20.7 + r * (1 - Math.cos(a)) + Math.max(0, r - d - (r * Math.PI) / 2),
    sign * Math.sin(a),
    -Math.cos(a),
  ];
}

export function layoutSnow(
  tile: SnowTile,
  surface: SnowSurface,
  width: number,
  fullProfile: (seed: number) => Float32Array,
): Shape {
  if (tile.shape?.width === width) return tile.shape;
  const { seed, rank, radius } = tile;
  const n = surface.base.length;
  const size = clamp((width - 116) / 180);
  const roll = (seed & 65535) / 65536;
  const mirror = !!(seed & 65536);
  const jitter = ((seed >>> 18) % 91) / 90;
  const v = ((seed >>> 24) % 33) / 32;
  const k = 0.77 + 0.23 * size;
  const patches: Pile[] = [];
  const bank = (a: number, b: number, h: number) =>
    patches.push([a, b, h, ((seed >>> 6) % 157) * 0.13 + patches.length * 2.71]);
  let kind: Shape['kind'];
  if (rank < 0.085 + 0.123 * size) kind = 'full';
  else if (roll < 0.218) {
    kind = 'edge';
    bank(-21 - 21 * jitter, Math.max(27, width * (0.18 + 0.19 * v) * k), 7.5 + 3 * jitter);
    if (v > 0.23) bank(width * (0.64 + 0.15 * jitter), width - 4, 4.9 + 2 * v);
  } else if (roll < 0.51) {
    kind = 'corners';
    bank(-1, Math.max(22, width * (0.13 + 0.15 * v) * k), 5.3 + 2.3 * jitter);
    if (v > 0.31) bank(width - Math.max(19, width * (0.1 + 0.1 * jitter) * k), width - 2, 4.2 + v);
  } else if (roll < 0.771) {
    kind = 'islands';
    const line = 0.28 + 0.17 * jitter;
    bank(width * (0.035 + 0.1 * v), width * line, 6.8 + 2 * v);
    bank(width * (line + 0.072), width * (line + 0.14 + 0.075 * v), 3.3 + 1.2 * v);
    bank(width * (1 - (0.18 + 0.18 * v) * k), width - 1 - 8 * jitter, 6 + jitter * 2.2);
  } else {
    kind = 'bank';
    const offset = 0.04 + 0.18 * jitter;
    bank(width * offset, width * (offset + (0.39 + 0.23 * v) * k), 7.6 + 2.7 * v);
    if (jitter < 0.64) bank(width * (0.8 + 0.08 * v), width - 4, 4.4 + 1.1 * v);
  }
  if (mirror) for (const p of patches) [p[0], p[1]] = [width - p[1], width - p[0]];
  const depth = (p: Pile, x: number) => {
    const t = (x - p[0]) / (p[1] - p[0]);
    if (t <= 0 || t >= 1) return 0;
    const s = p[3],
      phase = t * Math.PI,
      envelope = Math.pow(Math.sin(phase), 0.67);
    return (
      (0.9 + 0.1 * size) *
      p[2] *
      envelope *
      (0.94 +
        0.135 * Math.sin(phase * 3 + s) +
        0.1 * Math.sin(phase * 5.4 - s * 0.54) +
        0.038 * Math.sin(phase * 9.8 + s))
    );
  };
  function setNode(i: number, height: number) {
    const fraction = surface.base[i]! > 0.0001 ? clamp(surface.h[i]! / surface.base[i]!) : surface.hot ? 0 : 1;
    surface.base[i] = height;
    surface.h[i] = height * fraction;
  }
  function geometry(p: Pile, x: number) {
    const rim = rimAt(x, width, radius);
    const d = depth(p, x);
    const height =
      rim[3] < -0.95 ? d : Math.min(d, 4.45 + 0.78 * Math.cos(x * 0.37 + p[3]) + 0.4 * Math.sin(x * 0.61));
    return { rim, height };
  }
  const sideNodes: Rim[] | null = kind === 'edge' ? [] : null;
  if (!sideNodes) {
    const full = kind === 'full' ? fullProfile((seed % 1201) + 1) : null;
    for (let i = 0; i < n; i++) {
      let height = full?.[i] ?? 0;
      for (const p of patches) height = Math.max(height, depth(p, (width * i) / (n - 1)) / SNOW_MAX_PILE_PX);
      setNode(i, height);
    }
  }
  // On a side bank, distribute the physical nodes over the actual painted
  // spans so the vertical run doesn't collapse onto the single end node.
  const length = patches.reduce((sum, p) => sum + p[1] - p[0], 0);
  const lines = patches.map((p, index) => {
    const start = sideNodes?.length ?? 0;
    const count =
      index === patches.length - 1 ? n - start : Math.min(n - 6, Math.round((n * (p[1] - p[0])) / length));
    if (sideNodes)
      for (let i = 0; i < count; i++) {
        const x = p[0] + ((p[1] - p[0]) * (i + 0.5)) / count;
        const { rim, height } = geometry(p, x);
        setNode(start + i, height / SNOW_MAX_PILE_PX);
        sideNodes.push(rim);
      }
    const steps = Math.max(13, Math.ceil((p[1] - p[0]) / 2.5));
    return Array.from({ length: steps + 1 }, (_, i) => {
      const x = p[0] + ((p[1] - p[0]) * i) / steps;
      const u = sideNodes
        ? start + Math.max(0, Math.min(count - 1, (count * i) / steps - 0.5))
        : clamp(x / width) * (n - 1);
      const node = Math.floor(u);
      return { ...geometry(p, x), node, fraction: u - node };
    });
  });
  return (tile.shape = { kind, width, lines, sideNodes });
}

function curve(ctx: CanvasRenderingContext2D, points: Point[]) {
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1]!,
      [a, b] = points[i]!;
    ctx.quadraticCurveTo(x, y, (x + a) / 2, (y + b) / 2);
  }
  ctx.lineTo(...points[points.length - 1]!);
}

export function paintPatches(
  g: CanvasRenderingContext2D,
  shape: Shape,
  surface: SnowSurface,
  light: boolean,
  colors: SnowPalette,
) {
  const w = shape.width + 12;
  const ratio = (i: number) => (surface.base[i]! > 0.0001 ? clamp(surface.h[i]! / surface.base[i]!) : 1);
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const line of shape.lines) {
    const top: Point[] = [],
      bot: Point[] = [],
      ridge: Point[] = [];
    let tallest = 0;
    for (const {
      rim: [x, y, nx, ny],
      height,
      node,
      fraction,
    } of line) {
      const d = height * (ratio(node) * (1 - fraction) + ratio(node + 1) * fraction);
      const lip = Math.min(2.9, d * (0.22 + 0.065 * Math.cos(x * 0.23) + 0.12 * Math.abs(nx)));
      tallest = Math.max(tallest, d);
      top.push([x + nx * d, y + ny * d]);
      bot.push([x - nx * lip, y - ny * lip]);
      ridge.push([x + nx * d * 0.83, y + ny * d * 0.83]);
    }
    if (tallest < 0.27) continue;
    const body = g.createLinearGradient(0, 20 - tallest, 0, 23.4);
    body.addColorStop(0, colors.top);
    body.addColorStop(0.52, colors.mid);
    body.addColorStop(1, colors.bot);
    g.save();
    g.beginPath();
    g.moveTo(...top[0]!);
    curve(g, top);
    curve(g, bot.reverse());
    g.closePath();
    g.shadowBlur = light ? 3 : 4;
    g.shadowOffsetY = 1.5;
    g.shadowColor = colors.shadow;
    g.fillStyle = body;
    g.fill();
    g.shadowBlur = 0;
    g.shadowOffsetY = 0;
    g.shadowColor = 'transparent';
    if (light && colors.outline !== 'none') {
      g.lineWidth = 0.67;
      g.strokeStyle = colors.outline;
      g.stroke();
    }
    g.clip();
    if (shape.sideNodes) {
      const side = top[0]![0] < w / 2 ? 0 : w;
      const grad = g.createLinearGradient(side, 0, side ? side - 11 : 11, 0);
      grad.addColorStop(0, colors.top);
      grad.addColorStop(0.5, colors.mid);
      grad.addColorStop(1, colors.bot);
      g.fillStyle = grad;
      g.fillRect(side ? side - 12 : 0, 21, 12, 57);
    }
    g.beginPath();
    g.moveTo(...ridge[0]!);
    curve(g, ridge);
    g.strokeStyle = colors.crest;
    g.lineWidth = Math.min(1.7, tallest * 0.31);
    g.stroke();
    g.restore();
  }
  g.restore();
}

/** Project the whole pointer segment onto each sample's normal and tangent,
 * including fast crossings where neither event is over the bank. */
export function brushSnowBank(
  surface: SnowSurface,
  shape: Shape,
  rect: DOMRect,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  regrowAt: number,
  touch: boolean,
  speed: number | null,
) {
  const nodes = shape.sideNodes;
  if (
    !nodes ||
    Math.max(x1, x2) < rect.left - 22 ||
    Math.min(x1, x2) > rect.right + 22 ||
    Math.max(y1, y2) < rect.top - 26 ||
    Math.min(y1, y2) > rect.top + 70
  )
    return;
  const scale = rect.width / shape.width;
  const radius = speed === null ? 24 : touch ? 21 : 15;
  const pad = touch ? 9 : 5;
  const dx = x2 - x1,
    dy = y2 - y1;
  const power =
    speed === null
      ? 0.43
      : (0.32 + 0.5 * Math.min(1, speed / 820)) * Math.min(1, Math.max(0.18, Math.hypot(dx, dy) / 6));
  let volume = 0,
    best = Infinity,
    hitX = 0,
    hitY = 0;
  for (let i = 0; i < nodes.length; i++) {
    const height = surface.h[i]!;
    if (height <= 0) continue;
    const [x, y, nx, ny] = nodes[i]!;
    const half = height * SNOW_MAX_PILE_PX * 0.44;
    const cx = rect.left + (x - 6 + nx * half) * scale;
    const cy = rect.top + (y - 20 + ny * half) * scale;
    const ax = x1 - cx,
      ay = y1 - cy;
    const across = pad + half * scale;
    const a = (ax * nx + ay * ny) / across,
      b = (ax * ny - ay * nx) / radius;
    const da = (dx * nx + dy * ny) / across,
      db = (dx * ny - dy * nx) / radius;
    const len2 = da * da + db * db;
    const t = len2 ? clamp(-(a * da + b * db) / len2) : 0;
    const dist2 = (a + t * da) ** 2 + (b + t * db) ** 2;
    if (dist2 >= 1) continue;
    const cut = Math.min(height, power * (1 - dist2));
    if (cut < 0.003) continue;
    surface.h[i] = height - cut;
    surface.regrowAt[i] = regrowAt;
    volume += cut;
    if (dist2 < best) {
      best = dist2;
      hitX = cx;
      hitY = cy;
    }
  }
  if (volume) return { volume, x: hitX, y: hitY };
}
