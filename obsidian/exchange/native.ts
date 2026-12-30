import { digest } from './pairs';
import type { TextFileView } from 'obsidian';
import type { Files } from '../files';
import { jsonLimit, readObject } from '../codec/json';
import { parseJsonCanvas } from '../../src/canvas/jsonCanvas';

// Native Canvas omits default endpoints and third party fields. Compare the
// visible projection; always pass the original file to the strict converter.
function visible(text: string) {
  const { nodes, edges } = parseJsonCanvas(JSON.parse(text.replace(/^\uFEFF/, '')));
  return JSON.stringify([
    nodes.map((n) => [
      n.id,
      n.type,
      n.x,
      n.y,
      n.width,
      n.height,
      n.color || null,
      n.type === 'text'
        ? n.text
        : n.type === 'link'
          ? n.url
          : n.type === 'file'
            ? [n.file, n.subpath || '']
            : [n.label || '', n.background || '', n.backgroundStyle || 'cover'],
    ]),
    edges.map((e) => [
      e.id,
      e.fromNode,
      e.toNode,
      e.fromSide || 'bottom',
      e.toSide || 'top',
      e.fromEnd || 'none',
      e.toEnd || 'arrow',
      e.label || '',
      e.color || null,
    ]),
  ]);
}
export function matchesNativeCanvas(file: string, editor: string) {
  return file === editor || visible(file) === visible(editor);
}
export async function waitForNativeSave(view: TextFileView, files: Files) {
  const file = view.file;
  if (!file) throw Error('Откройте холст в Obsidian.');
  for (const delay of [0, 400, 800, 1100]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (file !== view.file || view.leaf.view !== view) break;
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      await files.read(file, jsonLimit),
    );
    if (matchesNativeCanvas(text, view.getViewData())) return text;
  }
  throw Error('Содержимое вкладки отличается от файла. Дождитесь сохранения в Obsidian.');
}

// Obsidian rewrites plain JSON on unload. Ignore cosmetic changes only in
// change-direction labels. Every write guard still compares the original bytes.
export function canvasRevision(bytes: Uint8Array) {
  try {
    const { root, lossless } = readObject(bytes);
    if (!lossless) return digest(bytes);
    for (const edge of parseJsonCanvas(root).edges) {
      if (edge.fromEnd === 'none') delete edge.fromEnd;
      if (edge.toEnd === 'arrow') delete edge.toEnd;
    }
    return digest(
      JSON.stringify(root, (_key, value) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((k) => [k, value[k]]),
            )
          : value,
      ),
    );
  } catch {
    return digest(bytes);
  }
}

// Emit new copies in Canvas's ordinary one-card-per-line form. Existing
// third-party files are never passed through this formatter.
export function nativeText(converted: string) {
  const { nodes, edges } = parseJsonCanvas(JSON.parse(converted));
  const rows = (items: object[]) =>
    items.length ? '[\n\t\t' + items.map((item) => JSON.stringify(item)).join(',\n\t\t') + '\n\t]' : '[]';
  const cards = nodes.map(({ id, type, x, y, width, height, color, ...body }) => ({
    id,
    type,
    ...body,
    x,
    y,
    width,
    height,
    color,
  }));
  const links = edges.map(({ id, fromNode, fromSide, fromEnd, toNode, toSide, toEnd, color, label }) => ({
    id,
    fromNode,
    fromSide,
    fromEnd: fromEnd === 'none' ? undefined : fromEnd,
    toNode,
    toSide,
    toEnd: toEnd === 'arrow' ? undefined : toEnd,
    color,
    label,
  }));
  return '{\n\t"nodes":' + rows(cards) + ',\n\t"edges":' + rows(links) + '\n}';
}
