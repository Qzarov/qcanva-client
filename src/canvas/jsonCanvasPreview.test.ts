// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { canvasPreviewMarkdown, parseCanvasPreview } from './jsonCanvasPreview';

const coords = { x: -149, y: 42, width: 212, height: 88 };
const note = { ...coords, id: 'a', type: 'text', color: '1', text: '## Heading' };
const group = { ...coords, id: 'b', type: 'group', label: 'Plan', background: 'attachments/bg.png', color: '#321abc' };
const edge = { id: 'ab', fromNode: 'a', toNode: 'b', fromEnd: 'arrow', toEnd: 'none', fromSide: 'left', toSide: 'right', color: '6' };
const parse = (data: unknown) => parseCanvasPreview(JSON.stringify(data), 'Not available');

describe('JSON Canvas read-only projection', () => {
  it('maps z order, colors, edges and labels without passing extension fields to the editor', () => {
    const data = parse({ nodes: [group, { ...note, canvasId: 'private', zIndex: 999, styleAttributes: { url: 'ignored' } }], edges: [edge] });
    expect(data.nodes[0]).toMatchObject({ ...coords, id: 'b', type: 'group', label: 'Plan', borderColor: '#321abc' });
    expect(data.nodes[0]).not.toHaveProperty('background');
    expect(data.nodes[1]).toMatchObject(note);
    expect(data.nodes[1]?.zIndex).toBeGreaterThan(data.nodes[0]!.zIndex);
    expect(data.nodes[1]).not.toHaveProperty('styleAttributes');
    expect(data.nodes[1]).not.toHaveProperty('canvasId');
    expect(data.nodes[1]).not.toHaveProperty('hidden');
    expect(data.edges[0]).toMatchObject({ fromSide: 'left', toSide: 'right', arrowType: 'start' });
    expect(data.edges[0]?.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(parse({}).nodes).toEqual([]);
  });

  it('does not expose a hidden card, its edges or its rendering extensions', () => {
    const data = parse({ nodes: [group, { ...note, hidden: true }], edges: [edge] });
    expect(data.nodes.map(node => node.id)).toEqual(['b']);
    expect(data.edges).toEqual([]);
  });

  it('renders note and image references as labels unless their vault and access are proven', () => {
    const files = ['qspace/private.md', 'attachments/image.png', '../escape', 'https://example.org/pixel.png'];
    const data = parse({ nodes: files.map((file, i) => ({ ...coords, id: String(i), type: 'file', file, subpath: '#Heading' })) });
    for (const node of data.nodes) {
      expect(node).toMatchObject({ type: 'text', text: expect.stringContaining('Not available') });
      expect(node).not.toHaveProperty('file');
    }
    expect(data.nodes[0]).toMatchObject({ text: expect.stringContaining('#Heading') });
  });

  it('preserves typography but does not create any external links or media in Markdown', () => {
    const html = canvasPreviewMarkdown('**Hello** [site](https://example.org) ![photo](/image) <img src=x> <video poster="https://example.org"></video>');
    expect(html).toContain('<strong>Hello</strong>');
    const el = document.createElement('div');
    el.innerHTML = html;
    expect(el.querySelector('a, img, video, [src], [href], [poster], [style]')).toBeNull();
  });

  it.each([
    null, [], { nodes: {} }, { edges: null }, { something: 'else' },
    { nodes: [note, note] }, { nodes: [{ ...note, width: -1 }] },
    { nodes: [{ ...note, x: 1e200 }] }, { nodes: [{ ...note, type: 'canvas' }] },
    { nodes: [{ ...note, text: {} }] }, { nodes: [{ ...note, color: 'bad' }] },
    { nodes: [note], edges: [edge] }, { nodes: [note, group], edges: [{ ...edge, fromSide: 'topright' }] },
    { nodes: [note, group], edges: [{ ...edge, color: 'url(https://example.org)' }] },
    { nodes: [note, group], edges: [{ ...edge, toEnd: 'unexpected' }] },
    { nodes: [note, group], edges: [edge, edge] },
  ])('rejects malformed input without a partial replacement: %s', (data) => {
    expect(() => parse(data)).toThrow();
  });
});
