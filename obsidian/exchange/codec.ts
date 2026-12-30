import {
  isCanvasColor, isCanvasSide, jsonCanvasEdgeColor, jsonCanvasNodeColor, parseJsonCanvas,
  type JsonCanvasNode, type JsonCanvasEdge,
} from '../../src/canvas/jsonCanvas';
import { decode, hasCanvasMetadata, type Doc, type Item } from '../codec';
import { jsonLimit, readObject } from '../codec/json';
import { createVaultDrop, parseVaultLink, resolveVaultLink } from '../links';
import { fitCards } from './fit';

export interface ConversionOptions {
  sourcePath: string;
  targetPath: string;
  files: readonly { path: string }[];
  syncRoot?: string;
  movedCopy?: boolean;
  fitText?: boolean;
  fontSize?: number;
}

export interface Conversion {
  text: string;
  nodes: number;
  edges: number;
  files: number;
  fitted: number;
  losses: string[];
  /** The host must also check the actual path and identity of each file before committing. */
  referencedPaths: string[];
}

const unsupported = 'Дополнительные поля останутся в исходном файле.';
const attachment = 'Недоступные и неподдерживаемые вложения заменены подписью.';
const hidden = 'Скрытые карточки, связи и ссылки на них пропущены.';
const inactive = 'Небезопасные ссылки и унаследованные вставки заменены подписью.';
const directory = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const extra = (value: object, known: string) => {
  const keys = known.split(' ');
  return Object.keys(value).some(key => !keys.includes(key));
};

function webLink(value: unknown) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\u0000-\u0020\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

function canvasLinks(options: ConversionOptions, losses: Set<string>) {
  const { sourcePath, targetPath } = options;
  const moved = options.movedCopy || directory(sourcePath) !== directory(targetPath);
  const names = new Map<string, { path: string }[]>();
  for (const file of options.files) {
    const key = basename(file.path);
    const list = names.get(key) ?? [];
    list.push(file);
    names.set(key, list);
  }
  const paths = new Set<string>();
  let count = 0;
  function reference(path: string) {
    paths.add(path);
    count++;
  }
  function imported(node: Extract<JsonCanvasNode, { type: 'file' }>) {
    const { file, subpath = '' } = node;
    const drop = !moved && createVaultDrop(targetPath, file, options);
    const candidates = names.get(basename(file)) ?? [];
    if (drop && candidates.some(f => f.path === file) && !/[|\[\]\u0000-\u001f%<>]/.test(subpath)) {
      if (drop.type === 'image' && !subpath) {
        reference(file);
        return { type: 'image', file: drop.src };
      }
      if (drop.type === 'text') {
        const text = drop.text.replace('|', () => subpath + '|');
        const match = resolveVaultLink(text, targetPath, candidates, options);
        if (match.status === 'resolved' && match.path === file && match.subpath === subpath) {
          reference(file);
          losses.add('Карточки заметок станут ссылками на файлы и разделы.');
          // Recreate a native file card only while the whole generated link is intact.
          return { type: 'text', text, obsidianFileLink: true };
        }
      }
    }
    losses.add(attachment);
    return { type: 'text', text: 'Вложение недоступно' };
  }
  function exported(raw: string, image: boolean, blocked: boolean) {
    if (blocked || moved) return;
    const link = parseVaultLink(raw);
    if (!link || !link.target || link.embed || link.syntax !== (image ? 'path' : 'wiki')) return;
    const match = resolveVaultLink(link, sourcePath, names.get(basename(link.target)) ?? [], options);
    if (match.status !== 'resolved') return;
    const drop = createVaultDrop(sourcePath, match.path, options);
    if (image ? drop?.type !== 'image' || match.subpath :
      drop?.type !== 'text' || drop.text.replace('|', () => match.subpath + '|') !== raw) return;
    reference(match.path);
    return { type: 'file' as const, file: match.path, ...(match.subpath && { subpath: match.subpath }) };
  }
  function safeText(text: string, blocked: (raw: string) => boolean = () => false) {
    function omit() {
      losses.add(inactive);
      return 'Ссылка осталась в исходном холсте';
    }
    // Do not pass through active HTML or automatic embeds. Process ordinary links one by
    // one so a moved reference cannot hide the rest of an otherwise useful text card.
    const clean = text.replace(/!?\[\[[^\[\]\r\n]+\]\]|!?\[[^\[\]\r\n]*\]\((?:<[^<>\r\n]+>|(?:[^()<>\r\n]|\([^()\r\n]*\))+)\)/g, raw => {
      if (moved || blocked(raw) || raw.startsWith('!')) return omit();
      const link = parseVaultLink(raw);
      if (!link) return webLink(raw.slice(raw.indexOf('](') + 2, -1)) ? raw : omit();
      const file = basename(link.target);
      const candidates = names.get(file.includes('.') ? file : file + '.md') ?? [];
      const match = resolveVaultLink(link, sourcePath, candidates, options);
      if (match.status !== 'resolved') return omit();
      paths.add(match.path);
      return raw;
    });
    if (/(?:!\[|<\/?[a-z][^<>]*>|\b(?:javascript|file|obsidian|data):\S)/i.test(clean)
        || (moved && /\[\[|\]\s*\(|:\/\//.test(clean))) return omit();
    return clean;
  }
  function external(url: string, blocked = false) {
    if (!moved && !blocked && webLink(url)) return { type: 'link' as const, url };
    losses.add(inactive);
    return { type: 'text' as const, text: 'Ссылка доступна в исходном холсте' };
  }
  return {
    imported, exported, safeText, external,
    stats: () => ({ files: count, referencedPaths: [...paths] }),
  };
}
type CanvasLinks = ReturnType<typeof canvasLinks>;

function importCanvas(bytes: Uint8Array, links: CanvasLinks, losses: Set<string>) {
  if (bytes.byteLength > jsonLimit) throw Error('Файл Canvas превышает 10 МиБ.');
  const { root, lossless } = readObject(bytes);
  if (!lossless) throw Error('Числа в файле Canvas нельзя прочитать без потери точности.');
  const data = parseJsonCanvas(root);
  if (extra(root, 'nodes edges')) losses.add(unsupported);
  const nodes: Item[] = [], edges: Item[] = [];
  for (const n of data.nodes) {
    if (n.hidden) { losses.add(hidden); continue; }
    const { id, x, y, width, height, color, type } = n;
    const base = { id, x, y, width, height, ...jsonCanvasNodeColor(color), zIndex: nodes.length + 1 };
    const keys = { text: 'text', link: 'url', group: 'label background backgroundStyle', file: 'file subpath' };
    if (extra(n, 'id type x y width height color hidden ' + keys[type])) losses.add(unsupported);
    switch (n.type) {
      case 'file': nodes.push({ ...base, ...links.imported(n) }); break;
      case 'text': nodes.push({ ...base, type, text: links.safeText(n.text) }); break;
      case 'link': nodes.push({ ...base, ...links.external(n.url) }); break;
      case 'group':
        if (n.background || n.backgroundStyle) losses.add('Фон группы останется в Obsidian.');
        nodes.push({ ...base, type, label: n.label && links.safeText(n.label) });
    }
  }
  const available = new Set(nodes.map(n => n.id));
  for (const e of data.edges) {
    const { id, fromNode, toNode, fromSide, toSide, label, color } = e;
    if (e.hidden || !available.has(fromNode) || !available.has(toNode)) { losses.add(hidden); continue; }
    if (extra(e, 'id fromNode toNode fromSide toSide label color fromEnd toEnd hidden')) losses.add(unsupported);
    const start = e.fromEnd === 'arrow', end = e.toEnd !== 'none';
    const arrowType = start ? (end ? 'both' : 'start') : (end ? 'end' : 'none');
    // Distinguish a numbered preset from an explicit HEX value equal to that preset.
    edges.push({ id, fromNode, toNode, fromSide, toSide, label: label && links.safeText(label), arrowType,
      color: jsonCanvasEdgeColor(color), obsidianColorPreset: color?.length === 1 ? color : undefined });
  }
  return { format: 'qcanvas/v1', nodes, edges, drawings: [] };
}

function exportCanvas(doc: Doc, links: CanvasLinks, losses: Set<string>) {
  if (!doc.canDetach) throw Error('Структура или точность исходного холста не поддерживается.');
  if (doc.bound || doc.hasNestedId) losses.add('Привязка и история Q Space останутся в исходном холсте.');
  else if (hasCanvasMetadata(doc)) losses.add('Параметры и метаданные холста останутся в Q Space.');
  if (doc.payload.drawings.length) losses.add('Рисунки от руки останутся в Q Space.');
  function color(value: unknown) {
    if (isCanvasColor(value)) return value;
    if (value) losses.add('Нестандартный цвет будет пропущен.');
  }
  const nodes: JsonCanvasNode[] = [], edges: JsonCanvasEdge[] = [];
  for (const n of [...doc.payload.nodes].sort((a, b) => (a.zIndex ?? 10) - (b.zIndex ?? 10))) {
    if (n.hidden) { losses.add(hidden); continue; }
    if (extra(n, 'id type x y width height color borderColor zIndex hidden text file label url obsidianFileLink')
      || (n.color && n.borderColor))
      losses.add('Дополнительное оформление, блокировки и другие поля останутся в Q Space.');
    const { id, x, y, width, height } = n;
    const base = { id, x: Math.round(x), y: Math.round(y), width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)), color: color(n.color || n.borderColor) };
    if (![x, y, width, height].every(Number.isInteger)) losses.add('Координаты и размеры будут округлены.');
    const inherited = doc.blockedRefs.get(id);
    const blockAll = !inherited && doc.blockedNodeIds.has(id);
    const blocked = (raw: string) => blockAll || !!inherited?.includes(raw)
      || (Array.isArray(n.obsidianInheritedRefs) && n.obsidianInheritedRefs.includes(raw));
    switch (n.type) {
      case 'text': {
        const file = n.obsidianFileLink === true && links.exported(n.text ?? '', false, blocked(n.text));
        nodes.push(file ? { ...base, ...file } : { ...base, type: 'text', text: links.safeText(n.text ?? '', blocked) });
        break;
      }
      case 'link': nodes.push({ ...base, ...links.external(n.url, blocked(n.url)) }); break;
      case 'group': nodes.push({ ...base, type: 'group', label: n.label == null ? undefined : links.safeText(n.label, blocked) }); break;
      case 'image': {
        const file = links.exported(n.file ?? '', true, blocked(n.file));
        if (!file) losses.add(attachment);
        nodes.push(file ? { ...base, ...file } : { ...base, type: 'text', text: 'Вложение недоступно' });
        break;
      }
      default:
        losses.add('Встроенные объекты заменены подписями.');
        nodes.push({ ...base, type: 'text', text: 'Объект Q Space' });
    }
  }
  const available = new Set(nodes.map(n => n.id));
  for (const e of doc.payload.edges) {
    if (e.fromEdge) { losses.add('Связи, начинающиеся на других связях, пропущены.'); continue; }
    if (e.hidden || !available.has(e.fromNode) || !available.has(e.toNode)) { losses.add(hidden); continue; }
    if (extra(e, 'id fromNode toNode fromSide toSide label color arrowType hidden thickness lineStyle obsidianColorPreset')
      || (e.thickness && e.thickness !== 2) || (e.lineStyle && e.lineStyle !== 'solid'))
      losses.add('У связей будет стандартное оформление.');
    const { id, fromNode, toNode, fromSide, toSide, label, arrowType = 'end' } = e;
    if ((fromSide && !isCanvasSide(fromSide)) || (toSide && !isCanvasSide(toSide))
      || !['start', 'end', 'both', 'none'].includes(arrowType))
      losses.add('Нестандартные концы связей будут заменены.');
    const preset: unknown = e.obsidianColorPreset;
    const unchanged = isCanvasColor(preset) && preset.length === 1 && jsonCanvasEdgeColor(preset) === e.color;
    edges.push({
      id, fromNode, toNode, color: unchanged ? preset : color(e.color), label: label == null ? undefined : links.safeText(label),
      fromSide: isCanvasSide(fromSide) ? fromSide : undefined,
      toSide: isCanvasSide(toSide) ? toSide : undefined,
      fromEnd: arrowType === 'start' || arrowType === 'both' ? 'arrow' : 'none',
      toEnd: arrowType === 'start' || arrowType === 'none' ? 'none' : 'arrow',
    });
  }
  return { nodes, edges };
}

export function convertCanvas(bytes: Uint8Array, options: ConversionOptions): Conversion {
  const losses = new Set<string>();
  const { sourcePath, targetPath, fitText, fontSize } = options;
  const links = canvasLinks(options, losses);
  let text: string, nodes: number, edges: number, fitted = 0;
  try {
    if (/\.canvas$/i.test(sourcePath) && /\.qcanvas$/i.test(targetPath)) {
      const board = importCanvas(bytes, links, losses);
      text = JSON.stringify(board);
      decode(new TextEncoder().encode(text));
      nodes = board.nodes.length;
      edges = board.edges.length;
    } else if (/\.qcanvas$/i.test(sourcePath) && /\.canvas$/i.test(targetPath)) {
      const board = exportCanvas(decode(bytes), links, losses);
      if (fitText) fitted = fitCards(board.nodes, fontSize);
      parseJsonCanvas(board);
      text = JSON.stringify(board);
      nodes = board.nodes.length;
      edges = board.edges.length;
    } else throw Error('Нужна пара файлов .canvas и .qcanvas.');
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError)
      throw Error('Невозможно прочитать JSON холста в кодировке UTF-8.');
    throw error;
  }
  if (new TextEncoder().encode(text).byteLength > jsonLimit) throw Error('Копия холста превышает 10 МиБ.');
  return { text, nodes, edges, ...links.stats(), fitted, losses: [...losses] };
}
