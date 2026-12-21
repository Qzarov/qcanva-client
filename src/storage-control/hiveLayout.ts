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
  /** Height of the occupied rows plus the cell itself. */
  height: number;
  /** Size of a cell (hexagon bounding box). */
  cell: { w: number; h: number };
}

const CELL_MAX_W = 300;
const CELL_MIN_W = 200;
const GAP_X = 1.16;
const GAP_Y = 1.08;
const HEX_RATIO = Math.sqrt(3) / 2;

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

export function hiveLayout(count: number, width: number): HiveLayout {
  const n = Math.max(0, Math.min(HIVE_MAX_PLACES, Math.floor(count)));
  // Widths of the occupied columns, in cell widths: one neighbour column, or one on each side.
  const span = n >= 3 ? 1 + 1.5 * GAP_X : 1 + 0.75 * GAP_X;
  const w = Math.round(Math.min(CELL_MAX_W, Math.max(CELL_MIN_W, width / (span + 0.1))));
  const hh = Math.round(w * HEX_RATIO);
  const dx = 0.75 * w * GAP_X;
  const dy = (hh / 2) * GAP_Y;

  const raw: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i += 1) {
    if (i === 0) { raw.push({ x: 0, y: 0 }); continue; }
    const s = SLOTS[i - 1]!;
    raw.push({ x: s[0] * dx, y: s[1] * dy });
  }
  if (!raw.length) return { points: [], height: 0, cell: { w, h: hh } };
  const minX = Math.min(...raw.map((p) => p.x));
  const maxX = Math.max(...raw.map((p) => p.x));
  const minY = Math.min(...raw.map((p) => p.y));
  const maxY = Math.max(...raw.map((p) => p.y));
  const left = Math.round((width - (maxX - minX + w)) / 2 + w / 2 - minX);
  const top = Math.round(hh / 2 - minY);
  return {
    points: raw.map((p) => ({ x: Math.round(p.x + left), y: Math.round(p.y + top) })),
    height: Math.round(maxY - minY + hh),
    cell: { w, h: hh },
  };
}
