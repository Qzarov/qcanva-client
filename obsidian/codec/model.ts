import { check, record, type Fields } from './json';

// The loader owns its rendering types. Retain all extension fields in the
// independent source snapshot, including the ones absent from its view.
export type Item = { id: string; [key: string]: any };
export type Payload = { nodes: Item[]; edges: Item[]; drawings: Item[] };
export type CanvasRoot = Fields & Payload;

const nodeTypes = new Set(['text', 'image', 'link', 'group', 'canvas', 'document', 'template']);
const validId = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && !v.includes('\0');
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const numbers = (values: unknown[]) => values.every(Number.isFinite);

function index(rows: unknown): Map<string, Item> {
  check(Array.isArray(rows));
  const byId = new Map<string, Item>();
  for (const row of rows) {
    check(record(row) && validId(row.id) && !byId.has(row.id));
    check(row.hidden === undefined || typeof row.hidden === 'boolean');
    byId.set(row.id, row as Item);
  }
  return byId;
}

function checkDrawing(d: Item) {
  check(typeof d.tool === 'string');
  switch (d.tool) {
    case 'pen':
    case 'highlighter':
      check(Array.isArray(d.points) && d.points.length >= 2 && !(d.points.length % 2) && numbers(d.points));
      break;
    case 'rect':
    case 'ellipse':
      check(numbers([d.x, d.y, d.w, d.h]));
      break;
    case 'line':
    case 'arrow':
      check(numbers([d.x1, d.y1, d.x2, d.y2]));
      break;
    default: return false;
  }
  check(typeof d.color === 'string' && positive(d.width));
  check(d.opacity === undefined || (Number.isFinite(d.opacity) && d.opacity >= 0 && d.opacity <= 1));
  return true;
}

/** Structural errors abort loading. Unknown semantics permit viewing only. */
export function inspect(root: Fields) {
  check(root.viewport == null || record(root.viewport));
  check(root.title === undefined || typeof root.title === 'string');
  check(root.description == null || typeof root.description === 'string');
  check(root.tags === undefined || Array.isArray(root.tags));
  if (root.ruler !== undefined) {
    const ruler = root.ruler;
    check(record(ruler) && (ruler.unit === 'm' || ruler.unit === 'ft') && positive(ruler.metersPerCanvasUnit));
  }
  const blocked = root.obsidianBlockedNodeIds;
  check(blocked === undefined || (Array.isArray(blocked) && blocked.every(validId)));
  const nodes = index(root.nodes);
  const edges = index(root.edges);
  const drawings = index(root.drawings);
  let supported = true;
  for (const n of nodes.values()) {
    check(typeof n.type === 'string' && numbers([n.x, n.y]) && positive(n.width) && positive(n.height));
    if (!nodeTypes.has(n.type)) supported = false;
    for (const key of ['text', 'file', 'label', 'url', 'color', 'canvasId', 'documentId', 'templateId', 'borderColor', 'fontColor']) {
      check(n[key] == null || typeof n[key] === 'string');
    }
    for (const key of ['positionLocked', 'transparent']) {
      check(n[key] === undefined || typeof n[key] === 'boolean');
    }
    check(n.zIndex === undefined || Number.isFinite(n.zIndex));
    check(n.borderWidth === undefined || (Number.isFinite(n.borderWidth) && n.borderWidth >= 0));
    check(n.styleAttributes == null || record(n.styleAttributes));
    check(n.templateData == null || record(n.templateData));
  }
  for (const e of edges.values()) {
    check(nodes.has(e.toNode));
    if (e.fromEdge !== undefined && e.fromEdge !== '') {
      const parent = edges.get(e.fromEdge);
      // The web renderer can anchor to a node-to-node edge's midpoint only.
      check(parent && parent !== e && !parent.fromEdge);
      check(!e.fromNode || nodes.has(e.fromNode));
    } else check(nodes.has(e.fromNode));
    check(e.thickness === undefined || positive(e.thickness));
    for (const key of ['color', 'label', 'fromSide', 'toSide', 'lineStyle', 'arrowType']) {
      check(e[key] == null || typeof e[key] === 'string');
    }
  }
  for (const d of drawings.values()) if (!checkDrawing(d)) supported = false;
  return { canvas: root as CanvasRoot, supported, blockedNodeIds: new Set<string>(blocked) };
}

const fields = {
  nodes: [
    'x', 'y', 'width', 'height', 'text', 'file', 'url', 'label', 'color', 'textAlign', 'firstLineTextAlign',
    'borderStyle', 'borderWidth', 'borderColor', 'fillStyle', 'zIndex', 'positionLocked', 'transparent',
    'shape', 'fontColor', 'styleAttributes', 'hidden', 'templateData',
  ],
  edges: [
    'fromNode', 'fromEdge', 'toNode', 'fromSide', 'toSide', 'label', 'color', 'lineStyle',
    'arrowType', 'thickness', 'styleAttributes', 'hidden',
  ],
  drawings: ['color', 'width', 'opacity', 'hidden', 'points', 'x', 'y', 'w', 'h', 'x1', 'x2', 'y1', 'y2'],
};

function patch(original: Fields, before: Fields, after: Fields, keys: Iterable<string>): Fields {
  let output = original;
  for (const key of keys) {
    const a = before[key];
    const b = after[key];
    if (a === b || JSON.stringify(a) === JSON.stringify(b)) continue;
    if (!Object.hasOwn(after, key)) {
      if (!Object.hasOwn(original, key)) continue;
      if (output === original) output = { ...original };
      delete output[key];
      continue;
    }
    const old = original[key];
    const value = record(a) && record(b) && record(old)
      ? patch(old, a, b, new Set([...Object.keys(a), ...Object.keys(b)]))
      : b;
    if (value === old) continue;
    if (output === original) output = { ...original };
    Object.defineProperty(output, key, { value, configurable: true, enumerable: true, writable: true });
  }
  return output;
}

/** The mounted view may omit hidden objects, normalize geometry, or reorder layers. */
export function merge(canvas: CanvasRoot, initial: Payload, next: Payload) {
  let root = canvas;
  for (const key of ['nodes', 'edges', 'drawings'] as const) {
    const source = index(canvas[key]);
    const mounted = index(initial[key]);
    const edited = index(next[key]);
    for (const id of mounted.keys()) check(source.has(id));
    const rows: Item[] = [];
    for (const [id, row] of source) {
      const before = mounted.get(id);
      const after = edited.get(id);
      if (!before) {
        check(!after); // A new item must not shadow an omitted original.
        rows.push(row);
      } else if (after) {
        check(before.type === after.type && before.tool === after.tool);
        rows.push(patch(row, before, after, fields[key]) as Item);
      }
    }
    for (const [id, row] of edited) if (!source.has(id)) rows.push(row);
    if (rows.length === source.size && rows.every((row, i) => row === canvas[key][i])) continue;
    if (root === canvas) root = { ...canvas };
    root[key] = rows;
  }
  return root;
}
