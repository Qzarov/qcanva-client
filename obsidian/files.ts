import { App, FileSystemAdapter, FuzzySuggestModal, Notice, TFile } from 'obsidian';
import { checkVaultPath } from './storage';
import { createVaultDrop, resolveVaultLink, findVaultLinks } from './links';
import { decode, type Doc, type Payload } from './codec';
import { realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Agent } from './storage/agent';
import { inside } from './storage/path';

const MiB = 1024 * 1024;
const mime: Record<string, string> = {
  avif: 'image/avif',
  bmp: 'image/bmp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};
export function imageType(file: TFile) {
  return Object.hasOwn(mime, file.extension.toLowerCase()) ? mime[file.extension.toLowerCase()] : undefined;
}

export class Files {
  readonly agent = new Agent();
  constructor(readonly app: App) {}
  get base() {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) throw Error('Нужен локальный vault на компьютере.');
    return adapter.getBasePath();
  }
  path(path: string, options: { localOnly?: boolean; forCreate?: boolean } = {}) {
    return checkVaultPath(this.base, path, {
      ...options,
      configDir: this.app.vault.configDir,
      agentRoots: this.agent.roots,
    });
  }
  current(file: TFile, path: string, localOnly = false) {
    if (file.path !== path || this.app.vault.getFileByPath(path) !== file)
      throw Error('Файл перемещён или заменён.');
    return this.path(path, { localOnly });
  }
  async read(file: TFile, limit = 64 * MiB) {
    const path = file.path;
    const { absolute } = this.current(file, path);
    if (statSync(absolute).size > limit) throw Error('Файл слишком большой для локального просмотра.');
    const bytes = new Uint8Array(await this.app.vault.readBinary(file));
    this.current(file, path);
    if (bytes.byteLength > limit) throw Error('Превышен размер файла.');
    return bytes;
  }
  async create(name: string, body: string, ext = 'qcanvas') {
    const vault = this.app.vault;
    await this.agent.refresh(this.base);
    const stem =
      name
        .replace(/[\\/:*?"<>|#\[\]]/g, ' ')
        .replace(/^\.+/, '')
        .trim()
        .slice(0, 125) || 'Холст';
    let path = stem + '.' + ext;
    for (let i = 2; vault.getAbstractFileByPath(path) || (await vault.adapter.exists(path)); i++) {
      if (i > 999) throw Error('Не удалось подобрать свободное имя.');
      path = stem + ' ' + i + '.' + ext;
    }
    this.path(path, { forCreate: true });
    const file = await vault.create(path, body);
    await this.app.workspace.getLeaf('tab').openFile(file);
  }
  resolve(source: TFile, raw: string, movedCopy = false) {
    const result = resolveVaultLink(raw, source.path, this.app.vault.getFiles(), { movedCopy });
    if (result.status !== 'resolved') return null;
    const file = this.app.vault.getFileByPath(result.path);
    if (!file) return null;
    const from = this.current(source, source.path);
    const to = this.current(file, result.path);
    if (from.managed !== to.managed) return null;
    for (const root of this.agent.roots) {
      if (inside(root, from.absolute) !== inside(root, to.absolute)) return null;
    }
    return { file, subpath: result.subpath };
  }
  drop(source: TFile, file: TFile) {
    this.current(source, source.path, true);
    this.current(file, file.path, true);
    return createVaultDrop(source.path, file.path);
  }
}

export class Picker extends FuzzySuggestModal<TFile> {
  constructor(
    private files: Files,
    private kind: string,
    private choose: (file: TFile) => void,
  ) {
    super(files.app);
    this.setPlaceholder('Выберите файл хранилища');
  }
  getItems() {
    const base = realpathSync.native(this.files.base);
    const roots = [...this.files.agent.roots];
    return this.app.vault.getFiles().filter((file) => {
      if (/^qspace\//i.test(file.path) || roots.some((root) => inside(root, join(base, file.path))))
        return false;
      const kind = imageType(file)
        ? 'image'
        : file.extension === 'md'
          ? 'document'
          : file.extension === 'qcanvas'
            ? 'canvas'
            : '';
      return !!kind && (this.kind === 'file' || kind === this.kind);
    });
  }
  getItemText(file: TFile) {
    return file.path;
  }
  onChooseItem(file: TFile) {
    this.choose(file);
  }
}

export function visible(doc: Doc): Payload {
  const nodes = doc.payload.nodes.filter((n) => !n.hidden);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = doc.payload.edges.filter((e) => !e.hidden && ids.has(e.toNode) && ids.has(e.fromNode));
  const allowed = new Set(edges.map((e) => e.id));
  // A connector may start from a visible edge rather than a node.
  for (let i = 0; i < doc.payload.edges.length; i++) {
    const n = allowed.size;
    for (const e of doc.payload.edges) {
      if (!e.hidden && !allowed.has(e.id) && ids.has(e.toNode) && allowed.has(e.fromEdge)) {
        allowed.add(e.id);
        edges.push(e);
      }
    }
    if (allowed.size === n) break;
  }
  return { nodes, edges, drawings: doc.payload.drawings.filter((d) => !d.hidden) };
}
// Inherit only original references. Duplicating a node keeps the restriction,
// explicitly inserting a fresh node with the same link does not.
export function copiedReferences(doc: Doc, initial: Payload) {
  initial.nodes = initial.nodes.map((node) => {
    if (!doc.blockedNodeIds.has(node.id)) return node;
    return {
      ...node,
      obsidianInheritedRefs: doc.blockedRefs.get(node.id) ?? [
        ...(node.file ? [node.file] : []),
        ...findVaultLinks(node.text ?? '').map((l) => l.raw),
      ],
    };
  });
}
export function notify(error: unknown) {
  new Notice(
    error instanceof Error && !('code' in error) ? error.message : 'Не удалось выполнить действие с файлом.',
  );
}

// Reading mode only. No editor, remote content or nested previews in Markdown.
export async function preview(files: Files, el: HTMLElement, sourcePath: string) {
  const source = files.app.vault.getFileByPath(sourcePath);
  if (!source) return;
  if (!el.querySelector('.internal-embed[src$=".qcanvas" i]')) return;
  await files.agent.refresh(files.base);
  for (const embed of el.querySelectorAll<HTMLElement>('.internal-embed[src]')) {
    const src = embed.getAttribute('src');
    if (!src || !/\.qcanvas$/i.test(src)) continue;
    try {
      const target = files.resolve(source, '[[' + src + ']]');
      if (!target || target.file.extension !== 'qcanvas') continue;
      const data = visible(decode(await files.read(target.file, 10 * MiB)));
      const link = embed.ownerDocument.createElement('button');
      link.className = 'qspace-preview';
      link.setText(target.file.basename);
      link.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        void files.app.workspace.getLeaf(e.ctrlKey || e.metaKey).openFile(target.file);
      };
      const canvas = link.createEl('canvas', { attr: { width: 620, height: 220 } });
      const ctx = canvas.getContext('2d');
      const items = data.nodes.slice(0, 500);
      if (ctx && items.length) {
        const left = Math.min(...items.map((n) => n.x)),
          top = Math.min(...items.map((n) => n.y));
        const width = Math.max(...items.map((n) => n.x + n.width)) - left,
          height = Math.max(...items.map((n) => n.y + n.height)) - top;
        const k = Math.min(594 / width, 198 / height);
        ctx.translate((620 - width * k) / 2, (220 - height * k) / 2);
        ctx.scale(k, k);
        ctx.translate(-left, -top);
        const byId = new Map(items.map((n) => [n.id, n]));
        ctx.strokeStyle = '#888';
        ctx.lineWidth = 2 / k;
        for (const e of data.edges) {
          const a = byId.get(e.fromNode),
            b = byId.get(e.toNode);
          if (!a || !b) continue;
          ctx.beginPath();
          ctx.moveTo(a.x + a.width / 2, a.y + a.height / 2);
          ctx.lineTo(b.x + b.width / 2, b.y + b.height / 2);
          ctx.stroke();
        }
        for (const n of items) {
          const palette: Record<string, string> = {
            '1': '#954f52',
            '2': '#875635',
            '3': '#756124',
            '4': '#3f6e55',
            '5': '#346677',
            '6': '#66558d',
          };
          ctx.fillStyle = n.type === 'group' ? '#7c8aff28' : (palette[n.color] ?? '#46505f');
          ctx.beginPath();
          ctx.roundRect(n.x, n.y, n.width, n.height, 8);
          ctx.fill();
          ctx.strokeStyle = '#b0b6c0';
          ctx.lineWidth = 1 / k;
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = '600 ' + Math.min(n.height * 0.48, 22 / k) + 'px system-ui';
          const title = String(n.text || n.label || n.file || '')
            .split('\n')[0]!
            .replace(/^#+\s+/, '');
          ctx.fillText(title.slice(0, 34), n.x + 8, n.y + n.height / 2 + 5, Math.max(1, n.width - 16));
        }
      } else canvas.remove();
      embed.replaceWith(link);
    } catch {
      /* Keep the original link. */
    }
  }
}
