/**
 * Layout of the «Соты» view: Q Hub in the middle, every other place around it, like cells of a
 * honeycomb (flat-top hexagons). Pure: no DOM.
 */

export const HIVE_MIN_PLACES = 2;
export const HIVE_MAX_PLACES = 7;
/** Below this width the view is the table only. */
export const HIVE_MIN_WIDTH = 640;

export interface HiveLayout {
  /** Cell centres, in the order of the places (the first is Q Hub). */
  points: { x: number; y: number }[];
  /** Height of the board: the occupied rows, the cell itself and the padding. */
  height: number;
  /** Width the board needs; wider than the container only when the container is very narrow. */
  width: number;
  /** Size of a cell (hexagon bounding box). */
  cell: { w: number; h: number };
  /** Space kept free around the grid, so no outline touches the border. */
  pad: number;
  /** Gap between the parallel edges of two neighbours. */
  gap: number;
}

const CELL_MAX_W = 300;
const CELL_MIN_W = 200;
const PAD = 18;
const GAP = 8;
const HEX_RATIO = Math.sqrt(3) / 2;
const COS30 = Math.sqrt(3) / 2;

/** Neighbour order around the hub: corners first, then the top and the bottom. */
const SLOTS: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [-1, -1], [1, -1], [-1, 1], [0, -2], [0, 2],
];

export type HiveMode = 'hive' | 'single' | 'table';

/** Which view a number of places and a width allow. */
export function hiveMode(count: number, width: number): HiveMode {
  if (count <= 1) return 'single';
  if (count > HIVE_MAX_PLACES || width < HIVE_MIN_WIDTH) return 'table';
  return 'hive';
}

/**
 * A real hex grid of flat-top hexagons: every neighbour is the same distance away
 * (the height of a cell plus a small gap) in all six directions, so neighbours share edges.
 */
export function hiveLayout(count: number, width: number): HiveLayout {
  const n = Math.max(0, Math.min(HIVE_MAX_PLACES, Math.floor(count)));
  const columns = n >= 3 ? 2.5 : 1.75;
  const sides = n >= 3 ? 2 : 1;
  let w = Math.floor(Math.min(CELL_MAX_W, Math.max(CELL_MIN_W, (width - 2 * PAD - sides * GAP * COS30) / columns)));
  // Rounding must not push the grid one pixel past the container: shrink until it fits (or the minimum is reached).
  const needFor = (cw: number) => 2 * PAD + (n >= 3 ? 2 : n === 2 ? 1 : 0) * Math.round(Math.round(cw * HEX_RATIO) + GAP) * COS30 + cw;
  while (w > CELL_MIN_W && Math.ceil(needFor(w)) + 1 > width) w -= 1;
  const h = Math.round(w * HEX_RATIO);
  const gap = GAP;
  const d = h + gap;
  const dx = d * COS30;
  const dy = d / 2;

  const raw: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i += 1) {
    if (i === 0) { raw.push({ x: 0, y: 0 }); continue; }
    const s = SLOTS[i - 1]!;
    raw.push({ x: s[0] * dx, y: s[1] * dy });
  }
  if (!raw.length) return { points: [], height: 0, width, cell: { w, h }, pad: PAD, gap };
  const minX = Math.min(...raw.map((p) => p.x));
  const maxX = Math.max(...raw.map((p) => p.x));
  const minY = Math.min(...raw.map((p) => p.y));
  const maxY = Math.max(...raw.map((p) => p.y));
  const need = Math.ceil(maxX - minX + w + 2 * PAD);
  const boardW = Math.max(width, need);
  const left = (boardW - (maxX - minX + w)) / 2 + w / 2 - minX;
  const top = PAD + h / 2 - minY;
  return {
    points: raw.map((p) => ({ x: Math.round(p.x + left), y: Math.round(p.y + top) })),
    height: Math.round(maxY - minY + h + 2 * PAD),
    width: boardW,
    cell: { w, h },
    pad: PAD,
    gap,
  };
}
