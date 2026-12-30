import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { create, decode, detach, encode, type Payload } from './index';

const bytes = (text: string) => new TextEncoder().encode(text);
const json = (data: unknown) => bytes(JSON.stringify(data));
const id = '11111111-2222-3333-4444-555555555555';
const text = { id: 'a', type: 'text', x: 2, y: 0, width: 120, height: 55, text: 'Привет' };
const image = { ...text, id: 'b', type: 'image', file: 'attachments/1.jpg' };
const base = { format: 'qcanvas/v1', nodes: [text, image], edges: [], drawings: [] };
const manifest = {
  format: 'qspace-doc', formatVersion: 1, type: 'canvas', docId: id, revision: 7,
  title: 'Из хаба', ownerKey: null, createdAt: null, updatedAt: null,
  generator: 'qcanva-hub', files: ['content.json'],
};
const archive = (changes = {}, extra = {}) => zipSync({
  'manifest.json': json({ ...manifest, ...changes }),
  'content.json': json({ nodes: [text, image], edges: [], drawings: [] }),
  ...extra,
});

describe('local canvas files', () => {
  it('creates a standalone, editable empty canvas', () => {
    const doc = decode(bytes(create()));
    expect(doc).toMatchObject({ kind: 'json', editable: true, bound: false,
      payload: { nodes: [], edges: [], drawings: [] } });
    expect(doc.blockedNodeIds.size).toBe(0);
  });

  it('returns the exact file string for a no-op, undo or a render-only change', () => {
    const source = JSON.stringify(base, null, 2) + '\r\n';
    const doc = decode(bytes(source));
    const next = structuredClone(doc.payload);
    next.nodes[0]!.x = 41;
    expect(encode(doc, doc.payload, next)).not.toEqual(source);
    next.nodes[0]!.x = text.x;
    expect(encode(doc, doc.payload, next)).toEqual(source);
    next.nodes[0]!.localRenderState = 'selected';
    expect(encode(doc, doc.payload, next)).toEqual(source);
  });

  it('preserves the UTF-8 byte order mark when a render produces no changes', () => {
    const source = '\uFEFF' + JSON.stringify(base);
    const doc = decode(bytes(source));
    expect(encode(doc, doc.payload, doc.payload)).toBe(source);
  });

  it('protects a source id omitted during mounting from reuse by a new node', () => {
    const doc = decode(json(base));
    const initial = { nodes: [text], edges: [], drawings: [] };
    expect(() => encode(doc, initial, base)).toThrow();
  });

  it('keeps original field values, extensions, hidden objects, and order across a normalized render', () => {
    const original = {
      ...base, description: 'obj', tags: [{ name: 'travel' }], viewport: { x: 7 },
      ruler: { unit: 'ft', metersPerCanvasUnit: 0.4 }, extra: { verbatim: 'x' },
      nodes: [
        { ...text, custom: { qspace_id: id }, styleAttributes: { color: '#fff', unknown: 'yes' } },
        { ...text, id: 'c', hidden: true }, { ...image, extra: 1 },
      ],
    };
    const doc = decode(json(original));
    expect(doc.hasNestedId).toBe(true);
    expect(doc.bound).toBe(false);
    doc.payload.nodes[0]!.custom.qspace_id = 'changed after load';
    const initial = {
      nodes: [{ ...image, x: 50 }, { ...text, width: 130, styleAttributes: { color: 'white' } }],
      edges: [], drawings: [],
    };
    const next = structuredClone(initial);
    Object.assign(next.nodes[1]!, { text: 'Записано', styleAttributes: { color: 'red' } });
    const result = JSON.parse(encode(doc, initial, next));
    expect(result).toEqual({ ...original, nodes: [
      { ...original.nodes[0], text: 'Записано', styleAttributes: { color: 'red', unknown: 'yes' } },
      ...original.nodes.slice(1),
    ] });
  });

  it('keeps additions, explicit field removals and deletions distinct from objects omitted on mount', () => {
    const doc = decode(json({ ...base, nodes: [{ ...text, color: '2' }, image, { ...text, id: 'c', hidden: true }] }));
    const initial: Payload = { ...doc.payload, nodes: doc.payload.nodes.slice(0, 2) };
    const next = { ...initial, nodes: [text, { ...image, id: 'd' }] };
    expect(JSON.parse(encode(doc, initial, next)).nodes)
      .toEqual([text, { ...text, id: 'c', hidden: true }, { ...image, id: 'd' }]);
  });

  it('preserves every web node type, drawing tool, and edge-to-edge connection', () => {
    const common = { color: '#888', width: 2, createdAt: 'now', createdBy: 'me' };
    const all = {
      ...base,
      nodes: [text, image, ...['group', 'link', 'canvas', 'document', 'template']
        .map(type => ({ ...text, id: type, type, positionLocked: true }))],
      edges: [
        { id: 'edge', fromNode: 'a', toNode: 'b' },
        { id: 'branch', fromNode: '', fromEdge: 'edge', toNode: 'group' },
      ],
      drawings: [
        ...['pen', 'highlighter'].map(tool => ({ ...common, tool, id: tool, points: [1, 2, 3, 4] })),
        ...['rect', 'ellipse'].map(tool => ({ ...common, tool, id: tool, x: 1, y: 2, w: -5, h: 9 })),
        ...['arrow', 'line'].map(tool => ({ ...common, tool, id: tool, x1: 2, y1: 3, x2: 5, y2: 6 })),
      ],
    };
    const doc = decode(json(all));
    const next = structuredClone(doc.payload);
    next.nodes[0]!.x++;
    expect(JSON.parse(encode(doc, doc.payload, next))).toEqual({ ...all, nodes: [
      { ...text, x: 3 }, ...all.nodes.slice(1),
    ] });
  });

  it('blocks original references without reclassifying new edits after reload', () => {
    const node = { ...text, text: '[[Старая]]' };
    const copy = decode(bytes(detach(decode(json({ ...base, nodes: [node] })))));
    const next = structuredClone(copy.payload);
    next.nodes[0]!.text = '[[Новая]]';
    const reopened = decode(bytes(encode(copy, copy.payload, next)));
    expect(reopened.blockedRefs.get(node.id)).toEqual(['[[Старая]]']);
    expect(reopened.payload.nodes[0]!.text).toBe('[[Новая]]');
  });

  it('detaches the root binding without discarding nested ids or resolving old links', () => {
    const original = { ...base, qspace_id: id, nodes: [{ ...image, extra: [{ qspace_id: id }] }] };
    const doc = decode(json(original));
    expect(doc).toMatchObject({ bound: true, editable: false, canDetach: true });
    expect(() => encode(doc, doc.payload, doc.payload)).toThrow();
    const copy = detach(doc);
    expect(JSON.parse(copy)).not.toHaveProperty('qspace_id');
    const local = decode(bytes(copy));
    expect(local.payload.nodes).toEqual(original.nodes);
    expect(local).toMatchObject({ bound: false, editable: true, hasNestedId: true });
    const next = { ...local.payload, nodes: [...local.payload.nodes, text] };
    const reopened = decode(bytes(encode(local, local.payload, next)));
    expect([...reopened.blockedNodeIds]).toEqual(['b']);
  });

  it.each([
    { format: 'qcanvas/v2' }, { format: undefined }, { edges: undefined }, { drawings: {} },
    { nodes: [text, text] }, { nodes: [{ ...text, id: ' ' }] },
    { nodes: [{ ...text, x: '123' }] }, { nodes: [{ ...text, width: 0 }] },
    { edges: [{ id: 'e', fromNode: 'a', toNode: 'missing' }] },
    { edges: [{ id: 'e', fromEdge: 'e', toNode: 'b' }] },
    { edges: [{ id: 'e', fromEdge: 'missing', toNode: 'b' }] },
    { drawings: [{ id: 'd', tool: 'pen', width: 1, color: 'red', points: [1] }] },
    { ruler: { unit: 'm', metersPerCanvasUnit: -1 } }, { viewport: [] }, { tags: 'x' },
    { obsidianBlockedNodeIds: 'a' },
  ])('rejects malformed file %j', change => {
    expect(() => decode(json({ ...base, ...change }))).toThrow();
  });

  it('rejects duplicate keys including escape aliases, malformed UTF-8, NUL, and oversized JSON', () => {
    const source = JSON.stringify(base);
    for (const input of [
      bytes(source.replace('"text":', '"te\\u0078t":0,"text":')),
      Uint8Array.of(0xff, 0xf0), bytes(source + '\0'),
      bytes(source.padEnd(10 * 1024 * 1024 + 1)),
    ]) expect(() => decode(input)).toThrow();
  });

  it.each(['9007199254740993', '0.10000000000000001', '1e-999', '-0'])(
    'forbids lossy rewriting of %s even in unknown fields', value => {
      const doc = decode(bytes(JSON.stringify(base).replace('{', '{"number":' + value + ',')));
      expect(doc.editable).toBe(false);
      expect(() => detach(doc)).toThrow();
      expect(() => encode(doc, doc.payload, doc.payload)).toThrow();
    });

  it('permits exact ordinary scientific notation and refuses unknown node and drawing semantics', () => {
    expect(decode(bytes(JSON.stringify(base).replace('{', '{"exact":1.25e-8,'))).editable).toBe(true);
    for (const change of [
      { nodes: [{ ...text, type: 'future' }] },
      { drawings: [{ id: 'd', tool: 'future' }] },
    ]) {
      const doc = decode(json({ ...base, ...change }));
      expect(doc).toMatchObject({ editable: false, canDetach: false });
      expect(() => encode(doc, doc.payload, doc.payload)).toThrow();
    }
  });

  it('checks output geometry, references, ID collisions and byte length after editing', () => {
    const doc = decode(json(base));
    for (const change of [
      { nodes: [{ ...text, x: Infinity }] }, { nodes: [text, text] },
      { nodes: [{ ...text, type: 'future' }] },
      { edges: [{ id: 'e', fromNode: 'a', toNode: 'missing' }] },
      { nodes: [{ ...text, text: 'ю'.repeat(5 * 1024 * 1024) }] },
    ]) expect(() => encode(doc, doc.payload, { ...doc.payload, ...change })).toThrow();
  });
});

describe('qspace-doc ZIP v1', () => {
  it('reads hub metadata and content, never writes the ZIP, and produces a separate local JSON', () => {
    const input = archive();
    const before = input.slice();
    const doc = decode(input);
    expect(doc).toMatchObject({ kind: 'zip', bound: true, editable: false, canDetach: true });
    expect(() => encode(doc, doc.payload, doc.payload)).toThrow();
    const copy = detach(doc);
    expect(JSON.parse(copy)).toMatchObject({ ...base, title: 'Из хаба' });
    expect(copy).not.toContain(id);
    expect([...decode(bytes(copy)).blockedNodeIds]).toEqual(['a', 'b']);
    expect(input).toEqual(before);
  });

  it('accepts stored and multi-chunk compressed content read from a subarray', () => {
    const body = Array.from({ length: 8000 }, (_, i) => String(i ** 2)).join(',');
    for (const level of [0, 9] as const) {
      const zip = zipSync({
        'manifest.json': json(manifest),
        'content.json': json({ ...base, nodes: [{ ...text, text: body }] }),
      }, { level });
      const padded = new Uint8Array(9 + zip.length);
      padded.set(zip, 9);
      expect(decode(padded.subarray(9)).payload.nodes[0]!.text).toBe(body);
    }
  });

  it.each([{ formatVersion: 2 }, { type: 'board' }, { files: [] }, { revision: -1 }, { docId: '' }])(
    'rejects an invalid manifest %j', change => expect(() => decode(archive(change))).toThrow());

  it('rejects unexpected entries, truncated data, corrupt CRC and a forged inflated size', () => {
    const zip = archive();
    const corrupt = zip.slice();
    const short = zip.slice();
    const big = zip.slice();
    for (const arr of [corrupt, short, big]) {
      const view = new DataView(arr.buffer, arr.byteOffset);
      const central = view.getUint32(arr.length - 6, true);
      if (arr === corrupt) { arr[14]! ^= 1; arr[central + 16]! ^= 1; }
      else {
        const size = arr === short ? 1 : 64 * 1024 + 1;
        view.setUint32(22, size, true);
        view.setUint32(central + 24, size, true);
      }
    }
    for (const arr of [zip.slice(0, -1), archive({}, { '../content.json': json(base) }), corrupt, short, big]) {
      expect(() => decode(arr)).toThrow();
    }
  });
});

it('keeps a web destination only on a bound original, never on its detached copy', () => {
  for (const input of [archive(), json({ ...base, qspace_id: id })]) {
    const doc = decode(input);
    expect(doc.canvasId).toBe(id);
    expect(decode(bytes(detach(doc))).canvasId).toBeUndefined();
  }
});
