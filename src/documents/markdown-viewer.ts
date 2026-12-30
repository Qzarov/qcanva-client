import { snapshotRevisionLine } from './markdown-snapshot';
import { markdownMetaEnabled } from './markdown-meta-enabled';
import DOMPurify from 'dompurify';
import { Marked, type TokensList } from 'marked';
import { DOCUMENT_NODES } from './document-nodes';
import { downloadFileFromUrl } from '../api/drive';
import {
  encodeMarkdownImagePath,
  isSafeRelativeImagePath,
  isValidRawEmbed,
  normalizeSafeRelativeImagePath,
  parseObsidianImageEmbed,
} from '../canvas/imageUrls';

export type MarkdownHeading = {
  id: string;
  level: number;
  text: string;
};

export type RenderedMarkdownDocument = {
  html: string;
  headings: MarkdownHeading[];
};

export type RenderMarkdownOptions = {
  forEditor?: boolean;
  /**
   * Optional resolver for safe relative Markdown image paths (e.g. `attachments/photo.jpg`,
   * Obsidian `![[photo.jpg]]`). Returning `null` or `""` strips `src` so unresolvable
   * relative assets (such as single-file public shares) do not fire broken SPA requests.
   */
  resolveImageSrc?: (relativePath: string) => string | null;
};

const MARKDOWN_ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'a', 'img',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'strike', 'ins', 'mark', 'sub', 'sup', 'small',
  'kbd', 'samp', 'var', 'abbr', 'cite', 'q', 'span', 'div',
  'details', 'summary', 'figure', 'figcaption',
  'input',
];

const MARKDOWN_ALLOWED_ATTR = [
  'href', 'src', 'alt', 'title', 'id', 'class',
  'target', 'rel',
  'type', 'checked', 'disabled',
  'start', 'colspan', 'rowspan', 'align', 'open',
  'width', 'height', 'loading', 'decoding', 'referrerpolicy',
  'data-md-callout',
  'data-raw-embed',
];

const MARKDOWN_FORBIDDEN_TAGS = [
  'script', 'style', 'iframe', 'object', 'embed', 'form',
  'noscript', 'svg', 'math', 'template',
  'link', 'meta', 'base', 'applet', 'frame', 'frameset',
];

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i;

function normalizeUrlForCheck(value: string): string {
  return value.replace(/[\u0000-\u0020\u007f]+/g, '');
}

function isSafeMarkdownHref(raw: string): boolean {
  const normalized = normalizeUrlForCheck(raw);
  if (!normalized) return false;
  if (normalized.startsWith('//') || normalized.startsWith('/\\') || normalized.startsWith('\\')) return false;
  if (normalized.startsWith('#') || normalized.startsWith('/')) return true;
  const lower = normalized.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('mailto:')) {
    return true;
  }
  // Reject any other explicit URI scheme (javascript:, vbscript:, data:, etc.).
  if (/^[a-z][a-z0-9+.-]*:/i.test(lower)) return false;
  return true;
}

export function isSafeMarkdownImageSrc(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const normalized = normalizeUrlForCheck(raw);
  if (!normalized) return false;
  if (normalized.startsWith('//') || normalized.startsWith('/\\') || normalized.startsWith('\\')) return false;
  if (normalized.startsWith('/')) return true;
  const lower = normalized.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://')) return true;
  if (SAFE_DATA_IMAGE_RE.test(normalized)) return true;
  return isSafeRelativeImagePath(trimmed);
}

type ObsidianImageToken = {
  type: 'obsidianImage';
  raw: string;
  src: string;
  alt: string;
  width: number | null;
  height: number | null;
};

const OBSIDIAN_EMBED_TOKEN_RE = /^!\[\[[^\]\r\n]{1,508}\]\]/;

const markdownParser = new Marked({ gfm: true, breaks: true, async: false });
markdownParser.use({
  extensions: [
    {
      name: 'obsidianImage',
      level: 'inline',
      start(src: string) {
        const index = src.indexOf('![[');
        return index === -1 ? undefined : index;
      },
      tokenizer(src: string): ObsidianImageToken | undefined {
        const match = OBSIDIAN_EMBED_TOKEN_RE.exec(src);
        if (!match) return undefined;
        const parsed = parseObsidianImageEmbed(match[0]);
        if (!parsed) return undefined;
        return {
          type: 'obsidianImage',
          raw: parsed.raw,
          src: parsed.src,
          alt: parsed.alt,
          width: parsed.width,
          height: parsed.height,
        };
      },
      renderer(token) {
        const { raw, src, alt, width, height } = token as unknown as ObsidianImageToken;
        const attrs = [
          `src="${escapeHtmlFallback(src)}"`,
          `alt="${escapeHtmlFallback(alt)}"`,
          `data-raw-embed="${escapeHtmlFallback(raw)}"`,
        ];
        if (width !== null) attrs.push(`width="${width}"`);
        if (height !== null) attrs.push(`height="${height}"`);
        return `<img ${attrs.join(' ')}>`;
      },
    },
  ],
});

function escapeHtmlFallback(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const CALLOUT_LABELS: Record<string, { icon: string; tone: string }> = {
  note: { icon: 'ℹ️', tone: 'info' },
  info: { icon: 'ℹ️', tone: 'info' },
  tip: { icon: '💡', tone: 'tip' },
  important: { icon: '🔥', tone: 'warning' },
  warning: { icon: '⚠️', tone: 'warning' },
  caution: { icon: '🔴', tone: 'danger' },
  danger: { icon: '🔴', tone: 'danger' },
  error: { icon: '🔴', tone: 'danger' },
};

function transformCallouts(rawHtml: string): string {
  return rawHtml.replace(
    /<blockquote>\s*<p>\s*\[!\s*([\w-]+)\]\s*(?:<br\s*\/?>\s*)?(.*?)<\/p>([\s\S]*?)<\/blockquote>/gi,
    (_match, rawType: string, firstLine: string, rest: string) => {
      const key = rawType.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'note';
      const meta = CALLOUT_LABELS[key] ?? CALLOUT_LABELS.note!;
      const label = key.charAt(0).toUpperCase() + key.slice(1);
      const bodyParts = [firstLine.trim() ? `<p>${firstLine}</p>` : '', rest.trim()].filter(Boolean).join('');
      return `<blockquote class="md-callout md-callout-${meta.tone}" data-md-callout="${key}"><p class="md-callout-title"><strong>${meta.icon} ${label}</strong></p>${bodyParts}</blockquote>`;
    },
  );
}

const CALLOUT_EDITOR_VARIANT: Record<string, 'info' | 'warning' | 'success' | 'danger'> = {
  note: 'info',
  info: 'info',
  tip: 'success',
  important: 'warning',
  warning: 'warning',
  caution: 'danger',
  danger: 'danger',
  error: 'danger',
};

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'dialog', 'dd', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hgroup', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul',
]);

function firstSignificantNode(parent: globalThis.Node): globalThis.Node | null {
  let node = parent.firstChild;
  while (node && node.nodeType === 3 && !(node.textContent ?? '').trim()) {
    node = node.nextSibling;
  }
  return node;
}

function findLeadingTaskCheckbox(li: Element): HTMLInputElement | null {
  const first = firstSignificantNode(li);
  if (!first || first.nodeType !== 1) return null;
  const el = first as Element;
  if (el.tagName === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'checkbox') {
    return el as HTMLInputElement;
  }
  if (el.tagName === 'P') {
    const inner = firstSignificantNode(el);
    if (inner && inner.nodeType === 1) {
      const innerEl = inner as Element;
      if (innerEl.tagName === 'INPUT' && (innerEl.getAttribute('type') || '').toLowerCase() === 'checkbox') {
        return innerEl as HTMLInputElement;
      }
    }
  }
  return null;
}

function normalizeTaskListItem(li: Element, checkbox: HTMLInputElement): void {
  const checked = checkbox.hasAttribute('checked') || checkbox.checked;
  const next = checkbox.nextSibling;
  checkbox.remove();
  if (next && next.nodeType === 3 && next.textContent) {
    next.textContent = next.textContent.replace(/^[ \t]+/, '');
    if (!next.textContent) next.parentNode?.removeChild(next);
  }
  li.setAttribute('data-type', 'taskItem');
  li.setAttribute('data-checked', checked ? 'true' : 'false');

  // Remove empty leading whitespace text nodes
  while (li.firstChild && li.firstChild.nodeType === 3 && !(li.firstChild.textContent ?? '').trim()) {
    li.removeChild(li.firstChild);
  }

  // Ensure leading inline nodes are wrapped in <p> for TipTap TaskItem ("paragraph block*")
  const firstEl = li.firstElementChild;
  const hasLeadingBlock = li.firstChild && li.firstChild === firstEl && BLOCK_TAGS.has(firstEl.tagName.toLowerCase());
  if (!hasLeadingBlock) {
    const p = li.ownerDocument.createElement('p');
    const inlineNodes: globalThis.Node[] = [];
    for (let cur = li.firstChild; cur; cur = cur.nextSibling) {
      if (cur.nodeType === 1 && BLOCK_TAGS.has((cur as Element).tagName.toLowerCase())) break;
      inlineNodes.push(cur);
    }
    if (inlineNodes.length) {
      li.insertBefore(p, inlineNodes[0]!);
      for (const n of inlineNodes) p.appendChild(n);
    } else {
      li.insertBefore(p, li.firstChild);
    }
  }
}

function normalizeEditorTaskLists(root: Element): void {
  const lists = Array.from(root.querySelectorAll('ul')).reverse();
  for (const ul of lists) {
    const items = Array.from(ul.children).filter((child) => child.tagName === 'LI');
    if (!items.length) continue;
    const flags = items.map((li) => findLeadingTaskCheckbox(li));
    if (!flags.some(Boolean)) continue;

    if (flags.every(Boolean)) {
      ul.setAttribute('data-type', 'taskList');
      items.forEach((li, idx) => normalizeTaskListItem(li, flags[idx]!));
      continue;
    }

    // Mixed list: split consecutive runs of task items and regular list items.
    const parent = ul.parentNode;
    if (!parent) continue;
    let currentList: HTMLUListElement | null = null;
    let currentIsTask: boolean | null = null;
    items.forEach((li, idx) => {
      const cb = flags[idx];
      const isTask = Boolean(cb);
      if (!currentList || currentIsTask !== isTask) {
        currentList = ul.ownerDocument.createElement('ul');
        if (isTask) currentList.setAttribute('data-type', 'taskList');
        currentIsTask = isTask;
        parent.insertBefore(currentList, ul);
      }
      if (cb) normalizeTaskListItem(li, cb);
      currentList.appendChild(li);
    });
    ul.remove();
  }
}

function convertCalloutsForEditor(root: Element): void {
  for (const blockquote of Array.from(root.querySelectorAll('blockquote[data-md-callout]'))) {
    const rawKey = (blockquote.getAttribute('data-md-callout') || 'note').toLowerCase();
    const variant = CALLOUT_EDITOR_VARIANT[rawKey] ?? 'info';
    const aside = blockquote.ownerDocument.createElement('aside');
    aside.setAttribute('data-variant', variant);
    const titleEl = blockquote.querySelector(':scope > p.md-callout-title');
    if (titleEl) titleEl.remove();
    while (blockquote.firstChild) {
      aside.appendChild(blockquote.firstChild);
    }
    if (!aside.firstElementChild) {
      const p = blockquote.ownerDocument.createElement('p');
      if (aside.textContent) {
        p.textContent = aside.textContent;
        aside.textContent = '';
      }
      aside.appendChild(p);
    }
    blockquote.replaceWith(aside);
  }
}

const blockTypes = new Set<string>(DOCUMENT_NODES.filter(node => node.attrs?.includes('blockId')).map(node => node.name));
const safeId = /^[A-Za-z0-9_-]{1,64}$/;

// Recognise the v1 wire format only. No metadata enters the editor directly:
// the hub checks fingerprints, duplicate IDs and the actual document structure.
function isBlockEntry(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object' || !('type' in entry) || !('key' in entry)) return false;
  if (typeof entry.type !== 'string' || !blockTypes.has(entry.type) ||
      typeof entry.key !== 'string' || !/^[a-f0-9]{64}$/.test(entry.key)) return false;
  return Object.entries(entry).every(([name, value]) => {
    if (name === 'key' || name === 'type') return true;
    if (name === 'blockId' || (entry.type === 'heading' && name === 'headingId')) {
      return typeof value === 'string' && safeId.test(value);
    }
    return entry.type === 'heading' && name === 'collapsed' && typeof value === 'boolean';
  });
}

export function markdownFooterOffset(source: string, tokens?: TokensList): number {
  if (!markdownMetaEnabled()) return -1;
  const start = source.lastIndexOf('<!-- QSPACE-META');
  if (start < 0 || source.length - start > 256 * 1024 || source.length > 2 * 1024 * 1024) return -1;
  if (start && !/\r?\n\r?\n$/.test(source.slice(0, start))) return -1;
  const footer = source.slice(start);
  const payload = /^<!-- QSPACE-META\r?\n([^\r\n]+)\r?\n-->[ \t\r\n]*$/.exec(footer)?.[1];
  if (!payload || /--|[<>]/.test(payload)) return -1;
  const encoder = new TextEncoder();
  if (encoder.encode(footer).length > 256 * 1024 || encoder.encode(source).length > 2 * 1024 * 1024) return -1;
  try {
    const meta = JSON.parse(payload);
    if (meta?.version !== 1 || Object.keys(meta).length !== 2 || !Array.isArray(meta.blocks) ||
        meta.blocks.length > 3200 || !meta.blocks.every(isBlockEntry)) return -1;
    // A footer-shaped suffix inside an unterminated code fence is still code.
    const blocks = tokens ?? markdownParser.lexer(source);
    const last = blocks[blocks.length - 1];
    return last?.type === 'html' && last.raw.trimEnd() === footer.replace(/\r\n/g, '\n').trimEnd() ? start : -1;
  } catch {
    return -1;
  }
}

/**
 * Renders Markdown text into sanitized document HTML and extracts an outline
 * of headings (h1..h6) with deterministic anchor IDs.
 */
export function renderMarkdownDocument(
  markdown: string,
  options?: RenderMarkdownOptions,
): RenderedMarkdownDocument {
  const original = (markdown ?? '').replace(/^\uFEFF/, '');
  const revisionLine = snapshotRevisionLine(original);
  const raw = revisionLine ? original.replace(revisionLine, '') : original;
  const tokens = markdownParser.lexer(raw);
  const footer = markdownFooterOffset(raw, tokens);
  if (footer >= 0) tokens.pop();
  const source = footer < 0 ? raw : raw.slice(0, footer);
  if (!source.trim()) {
    return { html: '', headings: [] };
  }

  const parsed = markdownParser.parser(tokens);
  const withCallouts = transformCallouts(parsed);

  if (!DOMPurify.isSupported || typeof document === 'undefined') {
    return { html: escapeHtmlFallback(source), headings: [] };
  }

  const uponAttrHook = (node: Element, data: { attrName: string; attrValue: string; keepAttr: boolean }) => {
    const tag = node.tagName?.toLowerCase();
    const attrName = data.attrName.toLowerCase();
    if (tag === 'a' && attrName === 'href') {
      if (!isSafeMarkdownHref(data.attrValue)) {
        data.attrValue = '#';
      }
    } else if (tag === 'img' && attrName === 'src') {
      if (!isSafeMarkdownImageSrc(data.attrValue)) {
        data.keepAttr = false;
      }
    } else if (attrName === 'data-raw-embed') {
      if (tag !== 'img' || !options?.forEditor || !isValidRawEmbed(data.attrValue)) {
        data.keepAttr = false;
      }
    }
  };

  DOMPurify.addHook('uponSanitizeAttribute', uponAttrHook);
  let fragment: DocumentFragment;
  try {
    fragment = DOMPurify.sanitize(withCallouts, {
      ALLOWED_TAGS: MARKDOWN_ALLOWED_TAGS,
      ALLOWED_ATTR: MARKDOWN_ALLOWED_ATTR,
      FORBID_TAGS: MARKDOWN_FORBIDDEN_TAGS,
      FORBID_ATTR: ['style', 'srcdoc', 'formaction'],
      ALLOW_DATA_ATTR: false,
      RETURN_DOM_FRAGMENT: true,
    });
  } finally {
    DOMPurify.removeHook('uponSanitizeAttribute');
  }

  const root = document.createElement('div');
  root.appendChild(fragment);

  for (const el of Array.from(root.querySelectorAll('a, img, input'))) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') {
      const href = el.getAttribute('href');
      if (href !== null) {
        if (!isSafeMarkdownHref(href)) {
          el.setAttribute('href', '#');
          el.removeAttribute('target');
          el.removeAttribute('rel');
        } else if (/^https?:\/\//i.test(normalizeUrlForCheck(href))) {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        } else {
          el.removeAttribute('target');
          el.removeAttribute('rel');
        }
      }
    } else if (tag === 'img') {
      const src = el.getAttribute('src');
      if (src !== null) {
        if (!isSafeMarkdownImageSrc(src)) {
          el.removeAttribute('src');
        } else if (isSafeRelativeImagePath(src)) {
          const normalizedRel = normalizeSafeRelativeImagePath(src);
          if (!normalizedRel) {
            el.removeAttribute('src');
          } else if (options?.resolveImageSrc) {
            const resolved = options.resolveImageSrc(normalizedRel);
            if (!resolved || !isSafeMarkdownImageSrc(resolved)) {
              el.removeAttribute('src');
            } else {
              el.setAttribute('src', resolved);
              if (/^https?:\/\//i.test(normalizeUrlForCheck(resolved))) {
                el.setAttribute('referrerpolicy', 'no-referrer');
              }
            }
          } else if (options?.forEditor) {
            el.setAttribute('src', encodeMarkdownImagePath(normalizedRel));
          }
        } else if (/^https?:\/\//i.test(normalizeUrlForCheck(src))) {
          el.setAttribute('referrerpolicy', 'no-referrer');
        }
      }
    } else if (tag === 'input') {
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (type !== 'checkbox') {
        el.remove();
      } else if (!options?.forEditor) {
        el.setAttribute('disabled', '');
      }
    }
  }

  if (options?.forEditor) {
    normalizeEditorTaskLists(root);
    convertCalloutsForEditor(root);
  }

  // Assign deterministic IDs to headings and collect outline from the sanitized DOM
  const headings: MarkdownHeading[] = [];
  const headingEls = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  headingEls.forEach((el, index) => {
    const level = Number(el.tagName.slice(1)) || 1;
    const text = (el.textContent || '').trim();
    const id = `md-heading-${index}`;
    if (!options?.forEditor) {
      el.setAttribute('id', id);
    }
    if (text) {
      headings.push({ id, level, text });
    }
  });

  return {
    html: root.innerHTML,
    headings,
  };
}

export function renderMarkdownForEditor(markdown: string): string {
  return renderMarkdownDocument(markdown, { forEditor: true }).html;
}

/**
 * Fetches UTF-8 Markdown content from a URL (signed hub download link or direct link).
 */
export async function fetchMarkdownTextFromUrl(url: string, init?: RequestInit): Promise<string> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const text = await response.text();
  return text.replace(/^\uFEFF/, '');
}

/**
 * Extracts HTTP status and hub error code from an ApiError or error-like payload.
 */
export function extractMarkdownErrorInfo(err: unknown): { status?: number; code?: string } {
  if (!err || typeof err !== 'object') return {};
  const status = typeof (err as { status?: unknown }).status === 'number'
    ? (err as { status: number }).status
    : undefined;
  const rawBody = (err as { body?: unknown; data?: unknown }).body ?? (err as { data?: unknown }).data;
  const payload = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
  return {
    status,
    code: typeof payload.code === 'string' ? payload.code : undefined,
  };
}

export function isFileBytesUnavailableError(err: unknown): boolean {
  const info = extractMarkdownErrorInfo(err);
  return info.status === 409 && info.code === 'file_bytes_unavailable';
}

/**
 * Downloads a Markdown string as a local `.md` file in the browser.
 */
export function downloadMarkdownBlob(content: string, filename: string): void {
  const safeName = filename && /\.(md|markdown)$/i.test(filename) ? filename : `${filename || 'document'}.md`;
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    downloadFileFromUrl(objectUrl, safeName);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
}
