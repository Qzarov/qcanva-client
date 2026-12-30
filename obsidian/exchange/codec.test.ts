import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { computed, shallowRef } from 'vue';
import { groupColorClass, nodeColorClass, nodePosition } from '../../src/canvas/nodePresentation';
import { useCanvasEdgeGeometry } from '../../src/canvas/useCanvasEdgeGeometry';
import { decode } from '../codec';
import { convertCanvas, type ConversionOptions } from './codec';

const utf = (s: string) => new TextEncoder().encode(s);
const json = (v: unknown) => utf(JSON.stringify(v));
const native = 'Походы/Алтай.canvas';
const board = 'Походы/Алтай.qcanvas';
const picture = 'Фото/Камни 2.png';
const note = 'Походы/План.md';
const files = [picture, note, 'План.md', 'qspace/secret.md', '.obsidian/a.png'].map(path => ({ path }));
const inbound = { sourcePath: native, targetPath: board, files };
const outbound = { sourcePath: board, targetPath: native, files };
const bounds = { x: -100, y: 25, width: 210, height: 120 };
const a = { id: 'a', type: 'text', ...bounds, text: '## Стоянка\nСписок **вещей**', color: '5' };
const b = { id: 'b', type: 'group', ...bounds, label: 'Группа', color: '#0fAB09' };
const c = { id: 'c', type: 'file', ...bounds, file: picture };
const d = { id: 'd', type: 'file', ...bounds, file: note, subpath: '#^block' };
const url = { id: 'url', type: 'link', ...bounds, url: 'https://example.org/info' };
const edge = { id: 'e', fromNode: 'b', toNode: 'a', fromSide: 'top', toSide: 'left', label: 'рядом', color: '2' };
const qdoc = (nodes: object[], extra = {}) => ({ format: 'qcanvas/v1', nodes, drawings: [], edges: [], ...extra });
const convert = (data: unknown, options: ConversionOptions = inbound) =>
  convertCanvas(data instanceof Uint8Array ? data : json(data), options);
const exportBoard = (nodes: object[], extra = {}) => convert(qdoc(nodes, extra), outbound);

describe('JSON Canvas and standalone Q Space conversion', () => {
  it('renders CSS border colors and literal SVG stroke colors before restoring the original JSON values', () => {
    const nodes = [b, a, { ...a, id: 'text', color: '#3C3C2d' }, { ...b, id: 'group', color: '3' }];
    const colors = ['1', '2', '3', '4', '5', '6', '#53dfdd', '#Eb0Cc9'];
    const edges = colors.map((color, i) => ({ ...edge, id: 'e' + i, color }));
    const result = convert({ nodes, edges });
    const data = JSON.parse(result.text);
    expect(nodeColorClass(data.nodes[1])).toBe('node-color-5');
    expect(groupColorClass(data.nodes[3])).toBe('group-color-3');
    expect(groupColorClass(data.nodes[0])).toBe('');
    expect(nodeColorClass(data.nodes[2])).toBe('');
    expect(nodePosition(data.nodes[0]).borderColor).toBe('#0fAB09');
    expect(nodePosition(data.nodes[2]).borderColor).toBe('#3C3C2d');
    const geometry = useCanvasEdgeGeometry(shallowRef(data.nodes), shallowRef(data.edges),
      computed(() => new Set(nodes.map(n => n.id))), () => true);
    expect(geometry.renderedEdges.value.map(e => e.color)).toEqual([
      '#fb464c', '#e9973f', '#e0de71', '#44cf6e', '#53dfdd', '#a882ff', '#53dfdd', '#Eb0Cc9',
    ]);
    expect(geometry.arrowMarkerId(geometry.renderedEdges.value[4]?.color, false)).toBe('arrowhead-53dfdd');
    const back = convert(data, outbound);
    expect(back.losses).toEqual([]);
    expect(JSON.parse(back.text)).toEqual({ nodes, edges: edges.map(e => ({ ...e, fromEnd: 'none', toEnd: 'arrow' })) });
  });
  it('honors a changed or cleared stroke and changed card styles instead of reverting them to stale presets', () => {
    const data = JSON.parse(convert({ nodes: [a, b], edges: [edge, { ...edge, id: 'e2' }] }).text);
    data.edges[0].color = '#53dfdd';
    delete data.edges[1].color;
    data.nodes[1].borderColor = '#bbbbbb';
    const back = JSON.parse(convert(data, outbound).text);
    expect(back.edges[0].color).toBe('#53dfdd');
    expect(back.edges[1]).not.toHaveProperty('color');
    expect(back.nodes[1].color).toBe('#bbbbbb');
    data.nodes[1].color = '1';
    const conflict = convert(data, outbound);
    expect(JSON.parse(conflict.text).nodes[1].color).toBe('1');
    expect(conflict.losses.length).toBeGreaterThan(0);
  });
  it('picks up native attachment renames by their exact vault paths and refuses stale names', () => {
    const current = 'Фото/новое имя.png';
    const renamed = { ...inbound, files: [{ path: current }, { path: 'Личное/Камни 2.png' }] };
    const result = convert({ nodes: [{ ...c, file: current }, { ...c, id: 'old' }] }, renamed);
    expect(result.referencedPaths).toEqual([current]);
    expect(result.files).toBe(1);
    expect(result.text).not.toContain('Камни 2.png');
    expect(JSON.parse(result.text).nodes[0].file).toBe('../Фото/новое имя.png');
  });
  it('exports optional empty and nullable fields as valid native data', () => {
    const result = exportBoard([a, { ...b, label: null }], {
      edges: [{ ...edge, label: null, color: null, fromSide: null, arrowType: null }],
    });
    expect(JSON.parse(result.text).nodes[1]).not.toHaveProperty('label');
    expect(JSON.parse(result.text).edges[0]).not.toHaveProperty('label');
  });
  it('does not replace a normal sentence with a warning because of a colon or < character', () => {
    const text = 'При x<y логируем data: Да.';
    expect(JSON.parse(exportBoard([{ ...a, text }]).text).nodes[0].text).toBe(text);
  });
  it('roundtrips raster paths, note block references, text, colors and layers without a cloud identity', () => {
    const source = { nodes: [b, a, c, d, url], edges: [edge] };
    const result = convert(source);
    expect(result).toMatchObject({ nodes: 5, edges: 1, files: 2, fitted: 0 });
    expect(result.referencedPaths).toEqual([picture, note]);
    const doc = decode(utf(result.text));
    expect(doc).toMatchObject({ editable: true, bound: false, kind: 'json' });
    expect(doc.payload.nodes[2]).toMatchObject({ type: 'image', file: '../Фото/Камни 2.png' });
    expect(doc.payload.nodes[3]).toMatchObject({ type: 'text', text: '[[./План.md#^block|План]]' });
    expect(doc.payload.edges[0]).toMatchObject({ ...edge, color: '#e9973f', arrowType: 'end' });
    const back = convert(utf(result.text), outbound);
    expect(JSON.parse(back.text)).toEqual({ ...source, edges: [{ ...edge, fromEnd: 'none', toEnd: 'arrow' }] });
    expect(back.files).toBe(2);
    expect(back.losses).toEqual([]);
  });
  it.each([
    ['none', 'none', 'none'], ['none', 'arrow', 'end'],
    ['arrow', 'none', 'start'], ['arrow', 'arrow', 'both'],
  ])('handles %s → %s arrow ends', (fromEnd, toEnd, arrowType) => {
    const link = { ...edge, fromEnd, toEnd };
    const result = convert({ nodes: [a, b], edges: [link] });
    expect(JSON.parse(result.text).edges[0]).toMatchObject({ ...edge, color: '#e9973f', arrowType });
    expect(JSON.parse(convert(utf(result.text), outbound).text).edges).toEqual([link]);
  });
  it('preserves changed file-link cards as text and leaves regular wikilinks alone', () => {
    const result = JSON.parse(convert({ nodes: [d] }).text);
    const text = 'См. ' + result.nodes[0].text;
    result.nodes[0].text = text;
    result.nodes.push({ ...a, text: '[[./План.md#^block|План]]' });
    const back = JSON.parse(convert(result, outbound).text);
    expect(back.nodes).toMatchObject([{ type: 'text', text }, { type: 'text', text: '[[./План.md#^block|План]]' }]);
  });
  it('reads the archive through the existing codec and omits binding, permissions and metadata', () => {
    const archive = zipSync({
      'manifest.json': json({ format: 'qspace-doc', formatVersion: 1, type: 'canvas', docId: 'secret',
        revision: 5, title: 'secret', ownerKey: 'secret', createdAt: null, updatedAt: null,
        generator: 'qcanva-hub', files: ['content.json'] }),
      'content.json': json(qdoc([a], { qspace_id: 'secret', role: 'secret', tags: ['secret'] })),
    });
    const converted = convert(archive, outbound);
    expect(JSON.parse(converted.text)).toEqual({ nodes: [a], edges: [] });
    expect(converted.losses.length).toBeGreaterThan(0);
    expect(JSON.stringify(converted)).not.toContain('secret');
  });
  it('reports metadata lost from unbound JSON and never leaks the values', () => {
    const result = exportBoard([a], { viewport: { x: 1, y: 2 }, extension: 'secret', title: 'secret' });
    expect(result.losses).not.toHaveLength(0);
    expect(JSON.stringify(result)).not.toContain('secret');
  });
  it('reports unsupported content and never copies private payloads, attached operations or hidden connections', () => {
    const result = exportBoard([
      { ...a, positionLocked: true, fontColor: 'red', zIndex: 35, extension: 'secret', x: -2.7 },
      { ...b, zIndex: 2 },
      { ...a, id: 't', type: 'template', text: 'secret', templateData: { executable: 'secret' } },
      { ...a, id: 'h', hidden: true, text: 'secret' },
    ], {
      qspace_id: 'secret', viewport: { x: 5 }, permissions: 'secret', cursor: 'secret',
      drawings: [{ id: 'circle', tool: 'rect', x: -5, y: 0, w: 20, h: 11, color: '1', width: 3 }],
      edges: [{ ...edge, thickness: 4, lineStyle: 'dashed' }, { id: 'edge2', fromEdge: 'e', toNode: 'a' },
        { ...edge, id: 'hidden', hidden: true, label: 'secret' },
        { ...edge, id: 'toHidden', toNode: 'h', label: 'secret' }],
    });
    expect(result).toMatchObject({ nodes: 3, edges: 1 });
    expect(JSON.stringify(result)).not.toContain('secret');
    const data = JSON.parse(result.text);
    expect(data.nodes.map((n: {id: string}) => n.id)).toEqual(['b', 't', 'a']);
    expect(data.nodes[2].x).toBe(-3);
    expect(data.nodes[1].type).toBe('text');
    for (const loss of [/скрыт/i, /рисунк/i, /оформлен/i, /связ/i, /встроенн/i, /округл/i])
      expect(result.losses.join(' ')).toMatch(loss);
  });
  it('reports nonstandard fields, group backgrounds and explicit hidden data on import', () => {
    const result = convert({ arbitrary: 'secret', nodes: [
      { ...a, styleAttributes: { ignored: 'secret' } }, { ...b, background: 'secret', backgroundStyle: 'repeat' },
      { ...a, id: 'h', text: 'secret', hidden: true },
    ], edges: [{ ...edge, toNode: 'h', label: 'secret' }] });
    expect(result).toMatchObject({ nodes: 2, edges: 0 });
    expect(result.losses.join(' ')).toMatch(/фон/i);
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});

describe('file and data boundaries', () => {
  it.each(['../Фото/x.png', '/absolute.png', 'qspace/secret.md', '.obsidian/a.png', 'a%2fb.png',
    'Фото/../Фото/Камни 2.png', 'c:\\x.png', 'https://example.com/p.png',
    'evil\n[[x]].md', 'x.html', 'untrusted.svg'])('does not activate %s', file => {
    const result = convert({ nodes: [{ ...c, file }] }, { ...inbound, files: [...files, { path: file }] });
    expect(result.files).toBe(0);
    expect(result.referencedPaths).toEqual([]);
    expect(result.text).not.toContain(file);
    expect(result.losses).not.toHaveLength(0);
  });
  it('uses exact paths only and rejects unknown or missing references', () => {
    expect(convert({ nodes: [d] }, { ...inbound, files: [{ path: 'План.md' }] }).files).toBe(0);
    expect(exportBoard([{ ...c, type: 'image', file: 'Фото/Камни 2.png' }]).files).toBe(0);
    expect(exportBoard([{ ...c, type: 'image', file: '/api/canvas/files/x.png' }]).files).toBe(0);
  });
  it.each(['javascript:alert(1)', 'file:///path', 'data:text/html,x', 'obsidian://open', 'http://u:p@example.com/'])(
    'refuses to make an active link card for %s', target => {
      for (const opts of [inbound, outbound]) {
        const nodes = [{ ...url, url: target }];
        const result = convert(opts === inbound ? { nodes } : qdoc(nodes), opts);
        expect(JSON.parse(result.text).nodes[0].type).toBe('text');
        expect(result.text).not.toContain(target);
      }
    },
  );
  it('never revives inherited references, even after a file was duplicated', () => {
    const text = 'Ссылка ![[План.md]]';
    const result = exportBoard([
      { ...a, text }, { ...c, type: 'image', file: '../Фото/Камни 2.png' },
      { ...b, type: 'text', text, obsidianInheritedRefs: ['![[План.md]]'] },
    ], { obsidianBlockedNodeIds: ['a', 'c'] });
    expect(result.referencedPaths).toEqual([]);
    expect(result.text).not.toContain('План.md');
    expect(result.text).not.toContain('Камни 2.png');
  });
  it.each([true, false])('does not activate links or embeds after changing directories, explicit flag %s', flag => {
    const source = qdoc([{ ...a, text: 'Смотри ![[План.md]] и [заметку](./План.md)' },
      { ...c, type: 'image', file: '../Фото/Камни 2.png' }, url]);
    const result = convert(source, { ...outbound, movedCopy: flag, targetPath: 'Личное/Алтай.canvas' });
    expect(result.text).not.toMatch(/План\.md|Камни|\[\[|\]\(|"url":/);
    expect(result.files).toBe(0);
    expect(result.losses).not.toHaveLength(0);
    const inverse = convert({ nodes: [d, c, { ...a, text: '![[План.md]]' }] },
      { ...inbound, movedCopy: flag, targetPath: 'Другая папка/Алтай.qcanvas' });
    expect(inverse.referencedPaths).toEqual([]);
    expect(inverse.text).not.toContain('План.md');
  });
  it('preserves normal text around blocked links and does not re-enable blocked URL cards', () => {
    const result = exportBoard([
      { ...a, text: 'До ![[План.md]] и [место](./План.md)\nПосле' }, url,
    ], { obsidianBlockedNodeIds: ['a', 'url'] });
    const [text, link] = JSON.parse(result.text).nodes;
    expect(text.text).toContain('До ');
    expect(text.text).toContain('После');
    expect(result.text).not.toMatch(/План|example\.org|\[\[/);
    expect(link.type).toBe('text');
  });
  it('ignores no longer inherited references that were explicitly replaced after a move', () => {
    const result = exportBoard([{ ...a, text: '[[./План.md]]' }], {
      obsidianBlockedNodeIds: ['a'], obsidianBlockedRefs: [['a', ['[[./Старый файл.md]]']]],
    });
    expect(JSON.parse(result.text).nodes[0].text).toBe('[[./План.md]]');
  });
  it('keeps available, explicitly addressed Markdown links without attaching a file card', () => {
    const text = '[[./План.md]]';
    const result = exportBoard([{ ...a, text }]);
    expect(JSON.parse(result.text).nodes[0].text).toBe(text);
    expect(result.referencedPaths).toEqual([note]);
    expect(result.files).toBe(0);
  });
  it('does not guess when a short wiki link matches a file in another tree', () => {
    const source = qdoc([{ ...a, text: 'См. [[План]]' }]);
    const result = convert(source, { ...outbound, files: [{ path: 'qspace/План.md' }] });
    expect(result.text).not.toContain('[[План]]');
    expect(result.losses).not.toHaveLength(0);
  });
  it('blocks auto-loaded remote embeds and unsafe HTML on export', () => {
    for (const text of ['![](https://example.org/tracker.png)', '<img src="https://example.org/tracker.png">',
      '![a][b]\n[b]: https://example.org/tracker.png', '![[qspace/secret.md]]']) {
      const result = exportBoard([{ ...a, text }]);
      expect(result.text).not.toMatch(/tracker|secret/);
      expect(result.losses).not.toHaveLength(0);
    }
  });
});

describe('validation and layout', () => {
  it.each([{}, { nodes: [] }, { edges: [] }])('accepts empty canvases %j', value => {
    expect(convert(value)).toMatchObject({ nodes: 0, edges: 0 });
  });
  it.each([{ nodes: null }, { nodes: [a, a] }, { nodes: [a], edges: [edge] },
    { nodes: [a, b], edges: [edge, edge] }, { nodes: [a, b], edges: [{ ...edge, fromEnd: 'cross' }] },
    { nodes: [a, b], edges: [{ ...edge, fromSide: 'center' }] }, { nodes: [{ ...a, text: null }] },
    { nodes: [{ ...a, width: 0 }] }, { nodes: [{ ...a, y: 1.5 }] }, { nodes: [{ ...a, color: '12' }] },
    { nodes: [{ ...b, backgroundStyle: 'unknown' }] }, { nodes: [{ ...d, subpath: 'block' }] },
    { nodes: [{ ...c, file: 7 }] }, { nodes: [{ ...c, type: 'unknown' }] }, qdoc([a])])(
    'rejects malformed or ambiguous input %j', value => expect(() => convert(value)).toThrow(),
  );
  it('fails closed for malformed bytes, duplicate JSON properties, oversized files and invalid extensions', () => {
    for (const bytes of [utf('{"edges":[],"edges":[]}'), new Uint8Array([0xff]), new Uint8Array(10485761)])
      expect(() => convert(bytes)).toThrow();
    expect(() => convert({ nodes: [a] }, { ...inbound, targetPath: native })).toThrow();
  });
  it('preserves groups even when child and group have the same bottom boundary', () => {
    const nodes = [
      { ...b, x: -110, width: 250, height: 120 },
      { ...a, text: 'Сверхдлинноеслово'.repeat(18) },
    ];
    const fit = convert(qdoc(nodes), { ...outbound, fitText: true });
    const [group, child] = JSON.parse(fit.text).nodes;
    expect(group.y + group.height).toBeGreaterThanOrEqual(child.y + child.height);
  });
  it('fits large fonts without moving unrelated columns, changing layer order or creating an overlap', () => {
    const nodes = [{ ...a, height: 35, text: 'ДлинноеСлово'.repeat(18) },
      { ...b, x: -110, y: 0, width: 250, height: 170 },
      { ...url, y: 72, height: 50 }, { ...a, id: 'far', x: 600, y: 50, height: 200 }];
    const original = qdoc(nodes);
    const fit = convert(original, { ...outbound, fitText: true, fontSize: 21 });
    expect(fit.fitted).toBe(1);
    const [top, group, next, far] = JSON.parse(fit.text).nodes;
    expect(next.y).toBeGreaterThanOrEqual(top.y + top.height);
    expect(group.y + group.height).toBeGreaterThanOrEqual(next.y + next.height);
    expect(far.y).toBe(50);
    expect(convert(original, outbound).fitted).toBe(0);
    expect(JSON.parse(convert(original, outbound).text).nodes).toEqual(nodes);
  });
});
