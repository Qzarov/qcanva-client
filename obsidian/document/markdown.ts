import { Fragment, type Node, type Schema } from '@tiptap/pm/model';
import MarkdownIt from 'markdown-it';
import {
  MarkdownParser, MarkdownSerializer, defaultMarkdownParser, defaultMarkdownSerializer,
} from '@tiptap/pm/markdown';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import Link from '@tiptap/extension-link';
import { QuietTaskItem } from '../../src/text-documents/task-item';
import { isRenderableHref } from '../../src/documents/link-policy';
import { resolveLinkHref } from '../../src/text-documents/bubble-menu';

// A file only supports the common subset of Q Space's rich-text schema.
// No uploads, automatic links, cloud mentions or hidden document attributes.
export function documentExtensions() {
  return [
    StarterKit,
    TaskList,
    QuietTaskItem.configure({ nested: true }),
    Link.configure({
      openOnClick: false, autolink: false, linkOnPaste: false,
      isAllowedUri: (href, ctx) => isRenderableHref(href, ctx.defaultValidate),
    }),
  ];
}

const { nodes, marks } = defaultMarkdownSerializer;
// CommonMark collapses empty blocks and drops hard breaks at the very
// end of a paragraph. Both spellings work in Obsidian and our Markdown
// viewer. Distinguish an empty paragraph from a lone Shift+Enter.
const emptyParagraph = '<br />';
const finalBreak = '<br>';
const tokenizer = new MarkdownIt('commonmark', { html: false }).enable('strikethrough');
tokenizer.inline.ruler.before('html_inline', 'document_break', (state, silent) => {
  if (state.src === emptyParagraph && state.pos === 0) {
    state.pos = state.src.length;
    return true;
  }
  if (!state.src.startsWith(finalBreak, state.pos)) return false;
  if (!silent) state.push('hardbreak', 'br', 0);
  state.pos += finalBreak.length;
  return true;
});

const serializer = new MarkdownSerializer({
  ...nodes,
  bulletList: (s, n) => s.renderList(n, '  ', () => '- '),
  orderedList(s, n) {
    const start = Number(n.attrs.start) || 1;
    s.renderList(n, ' '.repeat(String(start + n.childCount - 1).length + 2), i => (start + i) + '. ');
  },
  taskList: (s, n) => s.renderList(n, '  ', i => n.child(i).attrs.checked ? '- [x] ' : '- [ ] '),
  listItem: nodes.list_item, taskItem: nodes.list_item,
  paragraph(s, n, parent, index) {
    if (!n.childCount && (parent.type.name !== 'doc' || parent.childCount > 1)) s.write(emptyParagraph);
    nodes.paragraph(s, n, parent, index);
  },
  hardBreak(s, _n, parent, index) {
    s.write(index === parent.childCount - 1 ? finalBreak : '\\\n');
  },
  horizontalRule(s, n, parent, index) {
    // Obsidian treats a leading --- as the start of frontmatter.
    s.write(parent.type.name === 'doc' && index === 0 ? '***' : '---');
    s.closeBlock(n);
  },
  codeBlock(s, n) {
    let width = 3;
    for (const [run] of n.textContent.matchAll(/`+/g)) width = Math.max(width, run.length + 1);
    const fence = '`'.repeat(width);
    s.write(fence + (n.attrs.language || '') + '\n');
    s.text(n.textContent, false);
    s.write('\n' + fence);
    s.closeBlock(n);
  },
  text(s, n, parent, index) {
    if (!n.text?.includes('[[')) return nodes.text(s, n, parent, index);
    for (const part of n.text.split(/(!?\[\[[^\[\]\n]+\]\])/)) {
      if (part) s.text(part, !/^!?\[\[[^\[\]\n]+\]\]$/.test(part));
    }
  },
}, {
  ...marks, bold: marks.strong, italic: marks.em,
  strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
}, { hardBreakNodeName: 'hardBreak', escapeExtraCharacters: /<(?=br(?: \/)?>)/g, strict: true });

function tasks(node: Node): Node {
  if (node.isLeaf) return node;
  const children: Node[] = [];
  node.forEach(child => children.push(tasks(child)));
  if (node.type.name === 'bulletList' && children.every(
    item => /^\[[ x]\] /.test(item.firstChild?.firstChild?.text ?? ''),
  )) {
    const { taskItem, taskList } = node.type.schema.nodes;
    return taskList.createChecked(null, children.map(item => {
      const paragraph = item.firstChild!;
      const body = item.content.replaceChild(0, paragraph.cut(4));
      return taskItem.createChecked({ checked: paragraph.textContent[1] === 'x' }, body);
    }));
  }
  return node.copy(Fragment.from(children));
}

function parse(text: string, schema: Schema) {
  const parser = new MarkdownParser(schema, tokenizer, {
    ...defaultMarkdownParser.tokens,
    image: { ignore: true, noCloseToken: true },
    bullet_list: { block: 'bulletList' },
    ordered_list: { block: 'orderedList', getAttrs: t => ({ start: Number(t.attrGet('start')) || 1 }) },
    list_item: { block: 'listItem' },
    code_block: { block: 'codeBlock', noCloseToken: true },
    fence: { block: 'codeBlock', getAttrs: t => ({ language: t.info || null }), noCloseToken: true },
    hr: { node: 'horizontalRule' }, hardbreak: { node: 'hardBreak' },
    em: { mark: 'italic' }, strong: { mark: 'bold' }, s: { mark: 'strike' },
    link: { mark: 'link', getAttrs(t) {
      const href = resolveLinkHref(t.attrGet('href') ?? '');
      if (!href) throw Error('Неподдерживаемая ссылка');
      return { href };
    } },
  });
  return tasks(parser.parse(text));
}

export function openMarkdown(source: string, schema: Schema) {
  // Keep frontmatter out of ProseMirror. An unrepresentable file stays a
  // literal preview: the converter must reproduce the initial bytes exactly.
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const rest = source.slice(bom.length);
  const yaml = rest.match(/^---\n(?:[^\n]*\n)*?---(?:\n+|$)/)?.[0] ?? '';
  const prefix = bom + yaml;
  const raw = source.slice(prefix.length);
  const suffix = raw.match(/\n+$/)?.[0] ?? '';
  const text = raw.slice(0, raw.length - suffix.length);
  const print = (doc: Node) => {
    const body = serializer.serialize(doc, { tightLists: true });
    const separator = yaml && body && !yaml.endsWith('\n') ? '\n' : '';
    return prefix + separator + body + suffix;
  };
  try {
    if (/^---(?:\n|$)/.test(rest) && !yaml || /\r|\0|<!--|<(?!br(?: \/)?>)\/?[A-Za-z][^>]*>|^\s*\|.*\|\s*$/m.test(text))
      throw Error('Разметка Obsidian');
    const doc = parse(text, schema);
    if (print(doc) === source) {
      if (!/qspace_id\s*["']?\s*:/i.test(source)) return { doc, print, editable: true };
      return { doc, editable: false, print: readOnly };
    }
  } catch {
    // A parsing failure must not turn into an empty, writable document.
  }
  const paragraph = schema.nodes.paragraph.create(null, raw ? schema.text(raw) : undefined);
  return { doc: schema.topNodeType.createChecked(null, paragraph), editable: false, print: readOnly };
}

function readOnly(): never {
  throw Error('Выберите Obsidian для редактирования этой заметки.');
}
