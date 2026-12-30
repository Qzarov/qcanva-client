import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { parseJsonCanvas } from './jsonCanvas';

// Remove destinations before HTML is constructed. A shared board must not issue a
// single request to a URL supplied by a card, including Markdown or raw HTML.
const parser = new Marked({
  gfm: true, breaks: true,
  renderer: {
    html: () => '',
    image: () => '',
    link({ tokens }) { return this.parser.parseInline(tokens); },
  },
});

export function canvasPreviewMarkdown(text: string): string {
  // Very long cards are not fully visible in the fixed box. Bound parser work per card.
  const html = parser.parse(text.length > 65536 ? text.slice(0, 65536) + '…' : text, { async: false });
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li',
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'table', 'thead', 'tbody', 'tr', 'td', 'th'],
    ALLOWED_ATTR: [], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  });
}

// The native card palette uses numbered classes. SVG paths need literal colors.
const edgePresets = ['#fb464c', '#e9973f', '#e0de71', '#44cf6e', '#53dfdd', '#a882ff'];

export function parseCanvasPreview(raw: string, unavailable: string) {
  const source = parseJsonCanvas(JSON.parse(raw));
  // Each card wires a number of DOM nodes and each edge builds an SVG path.
  if (source.nodes.length > 3000 || source.edges.length > 6000) throw new RangeError();
  const nodes = source.nodes.filter(node => !node.hidden).map((node, index) => {
    const { x, y, width, height, id, color } = node;
    const box = { id, x, y, width, height, zIndex: index + 1,
      ...(color?.startsWith('#') ? { borderColor: color } : { color }) };
    switch (node.type) {
      case 'text': return { ...box, type: 'text', text: node.text };
      case 'group': return { ...box, type: 'group', label: node.label };
      case 'link': return { ...box, type: 'text', text: node.url };
      case 'file': {
        // Paths are absolute within a vault, not the viewer's Drive. The file
        // metadata endpoint does not prove the vault mount or independent access.
        const label = (node.file + (node.subpath ?? '')).replace(/[\r\n]/g, ' ');
        return { ...box, type: 'text', text: label + '\n' + unavailable };
      }
    }
  });
  const visible = new Set(nodes.map(node => node.id));
  const edges = source.edges
    .filter(edge => !edge.hidden && visible.has(edge.fromNode) && visible.has(edge.toNode))
    .map(({ id, fromNode, toNode, fromSide, toSide, label, color, fromEnd, toEnd }) => ({
      id, fromNode, toNode, fromSide, toSide, label,
      color: color?.startsWith('#') ? color : edgePresets[Number(color) - 1],
      arrowType: fromEnd === 'arrow' ? (toEnd === 'none' ? 'start' : 'both') : (toEnd === 'none' ? 'none' : 'end'),
    }));
  return { nodes, edges };
}
