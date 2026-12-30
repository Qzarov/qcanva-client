import { it, expect } from 'vitest';
import { canvasRevision, matchesNativeCanvas, nativeText, waitForNativeSave } from './native';
const sameCanvasData = (a: string, b: string) =>
  canvasRevision(new TextEncoder().encode(a)) === canvasRevision(new TextEncoder().encode(b));
const n = { type: 'text', id: 'n', x: 0, y: 1, width: 100, height: 60, text: '123' };
const original = JSON.stringify({
  nodes: [{ ...n, pluginData: true }],
  edges: [{ id: 'e', fromNode: 'n', toNode: 'n', fromEnd: 'none', toEnd: 'arrow' }],
  extra: 1,
});
const current = (text: string) =>
  JSON.stringify({ edges: [{ id: 'e', toNode: 'n', fromNode: 'n' }], nodes: [{ ...n, text }] }, null, 2);
it('accepts harmless native normalization and keeps the source bytes for conversion', () => {
  expect(matchesNativeCanvas(original, current('123'))).toBe(true);
});
it('distinguishes edits from harmless normalization', () => {
  expect(matchesNativeCanvas(original, current('456'))).toBe(false);
  expect(matchesNativeCanvas(original, current('123').replace('"toNode"', '"toEnd":"none", "toNode"'))).toBe(
    false,
  );
  expect(matchesNativeCanvas(original, JSON.stringify({}))).toBe(false);
});

it('accepts object order and default arrowheads for a clean tab without hiding extension or layout edits', () => {
  const a = current('123');
  const b = JSON.stringify({
    nodes: [n],
    edges: [{ id: 'e', fromNode: 'n', toNode: 'n', fromEnd: 'none', toEnd: 'arrow' }],
  });
  expect(sameCanvasData(a, b)).toBe(true);
  expect(sameCanvasData(original, a)).toBe(false);
  expect(sameCanvasData(a, current('124'))).toBe(false);
  expect(sameCanvasData(a, b.replace('arrow', 'none'))).toBe(false);
  expect(sameCanvasData(a, b.replace('100', '120'))).toBe(false);
  expect(sameCanvasData(a, b.replace('"id":"n"', '"id":"m","id":"n"'))).toBe(false);
});

it('generates the native on-disk form without losing nondefault endpoints', () => {
  const raw = JSON.stringify({
    nodes: [n],
    edges: [{ id: 'e', fromNode: 'n', toNode: 'n', fromEnd: 'arrow', toEnd: 'none' }],
  });
  const text = nativeText(raw);
  expect(JSON.parse(text)).toEqual(JSON.parse(raw));
  expect(text).toContain('\n\t"nodes":[\n\t\t{');
  expect(nativeText(original.replace(',"extra":1', ''))).not.toContain('"toEnd"');
});

it('retains the original BOM for the unload guard even if the native editor dropped it', async () => {
  const text = current('123');
  const view = { file: {}, leaf: {}, getViewData: () => text };
  Object.assign(view.leaf, { view });
  const files = { read: async () => new TextEncoder().encode('\uFEFF' + text) };
  expect(await waitForNativeSave(view as never, files as never)).toBe('\uFEFF' + text);
});
