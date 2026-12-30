// https://jsoncanvas.org/spec/1.0/ — shared by the read-only viewer and file conversion.
// The wire format permits extensions. Never spread source objects into a renderer or export.
type Base = { id: string; color?: string; hidden?: boolean };
type Side = 'top' | 'right' | 'bottom' | 'left';
type End = 'arrow' | 'none';
export type JsonCanvasNode = Base & {
  x: number; y: number; width: number; height: number;
} & (
  | { type: 'text'; text: string }
  | { type: 'file'; file: string; subpath?: string }
  | { type: 'link'; url: string }
  | { type: 'group'; label?: string; background?: string; backgroundStyle?: 'cover' | 'ratio' | 'repeat' }
);
export type JsonCanvasEdge = Base & {
  fromNode: string; toNode: string; fromSide?: Side; toSide?: Side;
  fromEnd?: End; toEnd?: End; label?: string;
};

export function isCanvasColor(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[1-6]|#[0-9a-f]{6})$/i.test(value);
}

// Cards use numbered theme classes, arbitrary HEX values use a custom border.
// The SVG layer needs a literal CSS color for both the line and the arrowhead.
const edgePresets = ['#fb464c', '#e9973f', '#e0de71', '#44cf6e', '#53dfdd', '#a882ff'];

export function jsonCanvasNodeColor(color?: string) {
  return color?.startsWith('#') ? { borderColor: color } : { color };
}

export function jsonCanvasEdgeColor(color?: string) {
  return color?.startsWith('#') ? color : edgePresets[Number(color) - 1];
}

export function isCanvasSide(value: unknown): value is Side {
  return value === 'top' || value === 'bottom' || value === 'left' || value === 'right';
}

type Fields = Record<string, unknown>;
const object = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const optionalString = (value: unknown) => value === undefined || typeof value === 'string';
const end = (v: unknown) => v === undefined || v === 'none' || v === 'arrow';

function check(test: unknown): asserts test {
  if (!test) throw new Error('Некорректная структура JSON Canvas.');
}

function item(row: unknown, ids: Set<string>): asserts row is Fields & Base {
  check(object(row) && typeof row.id === 'string' && row.id.trim() && !row.id.includes('\0') && !ids.has(row.id));
  check(row.hidden === undefined || typeof row.hidden === 'boolean');
  check(row.color === undefined || isCanvasColor(row.color));
  ids.add(row.id);
}

function node(row: unknown, ids: Set<string>): asserts row is JsonCanvasNode {
  item(row, ids);
  check([row.x, row.y, row.width, row.height].every(Number.isSafeInteger));
  check(Number(row.width) > 0 && Number(row.height) > 0);
  switch (row.type) {
    case 'text': check(typeof row.text === 'string'); break;
    case 'file':
      check(typeof row.file === 'string' && row.file.length > 0);
      check(row.subpath === undefined || (typeof row.subpath === 'string' && row.subpath.startsWith('#')));
      break;
    case 'link': check(typeof row.url === 'string'); break;
    case 'group':
      check(optionalString(row.label) && optionalString(row.background));
      check(row.backgroundStyle === undefined || row.backgroundStyle === 'cover'
        || row.backgroundStyle === 'ratio' || row.backgroundStyle === 'repeat');
      break;
    default: check(false);
  }
}

function edge(row: unknown, ids: Set<string>, nodes: Set<string>): asserts row is JsonCanvasEdge {
  item(row, ids);
  check(typeof row.fromNode === 'string' && nodes.has(row.fromNode));
  check(typeof row.toNode === 'string' && nodes.has(row.toNode));
  check(row.fromSide === undefined || isCanvasSide(row.fromSide));
  check(row.toSide === undefined || isCanvasSide(row.toSide));
  check(end(row.fromEnd) && end(row.toEnd) && optionalString(row.label));
}

/** Structural validation only. Paths, URLs, markup and visibility need the host's access checks. */
export function parseJsonCanvas(root: unknown): { nodes: JsonCanvasNode[]; edges: JsonCanvasEdge[] } {
  check(object(root) && root.format !== 'qcanvas/v1');
  check('nodes' in root || 'edges' in root || !Object.keys(root).length);
  const { nodes = [], edges = [] } = root;
  check(Array.isArray(nodes) && Array.isArray(edges));
  const nodeIds = new Set<string>(), edgeIds = new Set<string>();
  for (const n of nodes) node(n, nodeIds);
  for (const e of edges) edge(e, edgeIds, nodeIds);
  return { nodes, edges };
}
