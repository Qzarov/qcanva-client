import { it, expect } from 'vitest';
import { replacementLosses } from './losses';
const encode = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj));
const empty = { nodes: [], edges: [] };
const base = { id: 'a', x: 0, y: 0, width: 20, height: 20 };
it('reports drawings and hidden data in the destination without disclosing them', () => {
  const old = {
    format: 'qcanvas/v1',
    nodes: [{ ...base, type: 'text', text: 'private', hidden: true }],
    edges: [],
    drawings: [{ id: 'b', tool: 'line', x1: 0, y1: 1, x2: 2, y2: 3, color: '#fff', width: 2 }],
  };
  const losses = replacementLosses(
    encode(old),
    JSON.stringify({ ...empty, format: 'qcanvas/v1', drawings: [] }),
    'План.qcanvas',
  ).join(' ');
  expect(losses).toMatch(/рисунк/i);
  expect(losses).toMatch(/скрыт/i);
  expect(losses).not.toContain('private');
});
it('reports lost native file cards, background and extension fields', () => {
  const old = {
    nodes: [
      { ...base, type: 'file', file: 'secret.png' },
      { ...base, id: 'b', type: 'group', background: 'other.png', pluginState: true },
    ],
    edges: [],
  };
  const losses = replacementLosses(encode(old), JSON.stringify(empty), 'Ночь.canvas').join(' ');
  expect(losses).toMatch(/файл/i);
  expect(losses).toMatch(/фон/i);
  expect(losses).toMatch(/дополнительн/i);
  expect(losses).not.toMatch(/secret|other/);
});
it('does not warn on identical data', () => {
  expect(replacementLosses(encode(empty), JSON.stringify(empty), 'План.canvas')).toEqual([]);
});
