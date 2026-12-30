import { check, jsonLimit, readObject, type Fields } from './json';
import { inspect, merge, type CanvasRoot, type Payload } from './model';
import { readArchive } from './zip';
import { findVaultLinks } from '../links';

export type { Payload, Item } from './model';

export type Doc = Readonly<{
  kind: 'zip' | 'json';
  payload: Payload;
  bound: boolean;
  /** Navigation hint from the file. Never use this to authorize a write. */
  canvasId?: string;
  hasNestedId: boolean;
  editable: boolean;
  canDetach: boolean;
  blockedNodeIds: ReadonlySet<string>;
  blockedRefs: ReadonlyMap<string, readonly string[]>;
}>;

const format = 'qcanvas/v1';
const sources = new WeakMap<Doc, { canvas: CanvasRoot; original?: string }>();

function readZip(bytes: Uint8Array) {
  const files = readArchive(bytes);
  const { root: manifest, lossless } = readObject(files.get('manifest.json')!);
  check(
    lossless && manifest.format === 'qspace-doc' && manifest.formatVersion === 1 && manifest.type === 'canvas',
  );
  check(typeof manifest.docId === 'string' && manifest.docId.trim() && manifest.docId.length <= 128);
  check(
    typeof manifest.revision === 'number' && Number.isSafeInteger(manifest.revision) && manifest.revision >= 0,
  );
  check(typeof manifest.title === 'string' && typeof manifest.generator === 'string');
  check(manifest.ownerKey === null || typeof manifest.ownerKey === 'string');
  for (const date of [manifest.createdAt, manifest.updatedAt]) {
    check(date === null || (typeof date === 'string' && Number.isFinite(Date.parse(date))));
  }
  const present = ['content.json', 'changes.bin', 'preview.webp'].filter((name) => files.has(name));
  check(JSON.stringify(manifest.files) === JSON.stringify(present));
  const content = readObject(files.get('content.json')!);
  check(content.root.format === undefined || content.root.format === format);
  content.root.title ??= manifest.title;
  return { ...content, docId: manifest.docId };
}

export function decode(bytes: Uint8Array): Doc {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!zip && bytes.length > jsonLimit) throw new Error('Файл QCanvas превышает 10 МиБ.');
  const parsed = zip ? readZip(bytes) : readObject(bytes);
  const { root, lossless, hasNestedId, source } = parsed;
  const canvasId = 'docId' in parsed ? parsed.docId : root.qspace_id;
  if (!zip && root.format !== format) throw new Error('Неизвестная версия файла QCanvas.');
  const { canvas, supported, blockedNodeIds } = inspect(root);
  const bound = zip || Object.hasOwn(root, 'qspace_id');
  const knownBinding = Object.keys(root).every((k) => k.toLowerCase() !== 'qspace_id' || k === 'qspace_id');
  const canDetach = lossless && supported && knownBinding;
  const { nodes, edges, drawings } = canvas;
  const blockedRefs = new Map<string, readonly string[]>();
  if (root.obsidianBlockedRefs !== undefined) {
    check(Array.isArray(root.obsidianBlockedRefs));
    for (const pair of root.obsidianBlockedRefs) {
      check(
        Array.isArray(pair) &&
          typeof pair[0] === 'string' &&
          Array.isArray(pair[1]) &&
          pair[1].every((v) => typeof v === 'string'),
      );
      blockedRefs.set(pair[0], pair[1]);
    }
  }
  const doc: Doc = Object.freeze({
    kind: zip ? 'zip' : 'json',
    payload: structuredClone({ nodes, edges, drawings }),
    bound,
    canvasId: typeof canvasId === 'string' ? canvasId : undefined,
    hasNestedId,
    editable: canDetach && !bound,
    canDetach,
    blockedNodeIds,
    blockedRefs,
  });
  sources.set(doc, { canvas, original: zip ? undefined : source });
  return doc;
}

/** Conversion exports only visible nodes and edges. Never expose private source values. */
export function hasCanvasMetadata(doc: Doc): boolean {
  const source = sources.get(doc);
  check(source);
  return Object.keys(source.canvas).some(k => !['format', 'nodes', 'edges', 'drawings'].includes(k));
}

function serialize(root: Fields): string {
  check(root.format === format && !Object.hasOwn(root, 'qspace_id') && inspect(root).supported);
  const text = JSON.stringify(root, (_, value) => {
    if (typeof value === 'number')
      check(Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)));
    return value;
  });
  if (new TextEncoder().encode(text).length > jsonLimit) throw new Error('Файл QCanvas превышает 10 МиБ.');
  return text;
}

export function create(): string {
  return serialize({ format, nodes: [], edges: [], drawings: [] });
}

/** An explicit copy has a different path. Preserve the links but never guess their new targets. */
export function detach(doc: Doc): string {
  const source = sources.get(doc);
  check(source && doc.canDetach);
  const { canvas } = source;
  const copy: CanvasRoot = { ...canvas, format, obsidianBlockedNodeIds: canvas.nodes.map((node) => node.id) };
  // Remember the references at the time of copying. User-authored replacements stay usable.
  copy.obsidianBlockedRefs = canvas.nodes.map((node) => [
    node.id,
    [...(node.file ? [node.file] : []), ...findVaultLinks(node.text ?? '').map((l) => l.raw)],
  ]);
  delete copy.qspace_id;
  return serialize(copy);
}

export function encode(doc: Doc, initial: Payload, next: Payload): string {
  const source = sources.get(doc);
  check(source && doc.editable && source.original !== undefined);
  const result = merge(source.canvas, initial, next);
  return result === source.canvas ? source.original : serialize(result);
}
