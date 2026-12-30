import { describe, expect, it } from 'vitest';
import { parseJsonCanvas } from './jsonCanvas';

const base = { id: 'a', x: 20, y: -12, width: 100, height: 200, type: 'text', text: 'Палатки' };
const group = { ...base, id: 'b', type: 'group', label: 'План', backgroundStyle: 'ratio', background: 'bg.png' };
const edge = { id: 'e', fromNode: 'a', toNode: 'b', fromSide: 'left', toEnd: 'none', hidden: true };

describe('JSON Canvas 1.0 structure', () => {
  it('keeps order and extensions without trusting their semantics', () => {
    const data = { nodes: [group, base], edges: [edge] };
    expect(parseJsonCanvas(data)).toEqual(data);
    expect(parseJsonCanvas({ nodes: [base] })).toEqual({ nodes: [base], edges: [] });
    expect(parseJsonCanvas({})).toEqual({ nodes: [], edges: [] });
  });

  it.each([null, 'invalid', [], { unrelated: true }, { format: 'qcanvas/v1', nodes: [base] }, { nodes: null },
    { nodes: [base, { ...group, id: 'a' }] }, { nodes: [base], edges: [edge] },
    { nodes: [base, group], edges: [edge, edge] }, { nodes: [base, group], edges: [{ ...edge, color: 'blue' }] },
    { nodes: [base, group], edges: [{ ...edge, fromSide: 'middle' }] },
    { nodes: [base, group], edges: [{ ...edge, toEnd: 'circle' }] },
    { nodes: [base, group], edges: [{ ...edge, label: { text: 'unexpected' } }] }])(
    'rejects ambiguous objects %j', value => expect(() => parseJsonCanvas(value)).toThrow(),
  );
  it.each([{ id: '' }, { x: NaN }, { y: Number.MAX_SAFE_INTEGER + 1 }, { height: -1 }, { width: 1.2 },
    { type: 'unknown' }, { color: '7' }, { text: 123 }, { type: 'file' }, { type: 'link', url: null },
    { type: 'file', file: 'test.md', subpath: 'header' }, { hidden: 'true' },
    { type: 'group', backgroundStyle: 'opaque' }])(
    'rejects invalid node fields %j', patch => expect(() => parseJsonCanvas({ nodes: [{ ...base, ...patch }] })).toThrow(),
  );
});
