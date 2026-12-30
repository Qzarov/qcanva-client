import type { JsonCanvasNode } from '../../src/canvas/jsonCanvas';

// Estimate rendered lines without opening a Markdown renderer or resolving its embeds.
function textHeight(text: string, width: number, font: number) {
  let total = 2.1;
  for (const line of text.split('\n')) {
    const title = /^#{1,6} /.test(line);
    const label = line.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[|\]\]|\*\*/g, '');
    if (!label.trim()) {
      total++;
      continue;
    }
    const indent = /^[-*+] /.test(line) ? 3.5 : 2;
    const columns = Math.max(1, Math.floor((width / font - indent) / (title ? 0.78 : 0.59)));
    let used = 0, count = 1;
    for (const word of label.replace(/^(?:#{1,6}|[-*+]) /, '').split(/\s+/)) {
      if (used && used + 1 + word.length > columns) {
        used = 0;
        count++;
      }
      used += (used ? 1 : 0) + word.length;
      if (used > columns) {
        count += Math.floor((used - 1) / columns);
        used = (used - 1) % columns + 1;
      }
    }
    total += title ? 2 * count + 1 : 1.56 * count;
  }
  return Math.ceil(total * font);
}

/** Only the new JSON Canvas copy is laid out. Layers and original coordinates stay in source order. */
export function fitCards(nodes: JsonCanvasNode[], size = 18) {
  const font = Number.isFinite(size) ? Math.min(72, Math.max(8, size)) : 18;
  const ordered = [...nodes].sort((a, b) => a.x - b.x);
  let fitted = 0;
  for (let i = 0; i < ordered.length;) {
    // Partition the x-axis into independent columns, including spanning groups.
    // Map vertical boundaries monotonically so cards cannot cross or leave their group.
    const events: { y: number; start: boolean; node: JsonCanvasNode }[] = [];
    let right = ordered[i]!.x + ordered[i]!.width;
    do {
      const node = ordered[i++]!;
      right = Math.max(right, node.x + node.width);
      events.push({ y: node.y, start: true, node }, { y: node.y + node.height, start: false, node });
      if (node.type !== 'text') continue;
      const height = textHeight(node.text, node.width, font);
      if (height > node.height) {
        node.height = height;
        fitted++;
      }
    } while (i < ordered.length && ordered[i]!.x < right);

    events.sort((a, b) => a.y - b.y || Number(a.start) - Number(b.start)
      || Number(a.node.type === 'group') - Number(b.node.type === 'group'));
    let bottom = -Infinity;
    for (const { node, start, y } of events) {
      if (start) {
        if (bottom > y) node.y = bottom + Math.ceil(font * 1.2);
      } else {
        if (node.type === 'group') node.height = Math.max(node.height, bottom - node.y);
        bottom = Math.max(bottom, node.y + node.height);
      }
    }
  }
  return fitted;
}
