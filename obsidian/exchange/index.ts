import { statSync } from 'node:fs';
import { FileView, MarkdownView, Menu, TextFileView, type Plugin, type TFile } from 'obsidian';
import { jsonLimit } from '../codec/json';
import { replacementLosses } from './losses';
import { type Files, notify } from '../files';
import type { Drafts } from '../drafts';
import { MarkdownEditors } from '../document';
import { CanvasPairs, digest, freeName, sameSnapshot, updateState, type Pair } from './pairs';
import { convertCanvas } from './codec';
import { replaceVersion } from './commit';
import { ConversionPreview } from './preview';
import { canvasRevision, nativeText, waitForNativeSave } from './native';

type Mode = 'switch' | 'update' | 'export';
type Acquire = (absolute: string) => Promise<(() => void) | undefined>;
const stale = () => Error('Файл изменён или закрыт. Откройте меню заново.');
const isBoard = (view: FileView) =>
  (view.getViewType() === 'canvas' && view.file?.extension === 'canvas') ||
  (view.getViewType() === 'qspace-canvas' && view.file?.extension === 'qcanvas');

export class EditorActions {
  private docs: MarkdownEditors;
  private pairs: CanvasPairs;
  private actions = new Map<FileView, HTMLElement>();
  private preview?: ConversionPreview;
  private disposed = false;
  private busy = false;
  private get app() {
    return this.files.app;
  }
  private get vault() {
    return this.app.vault;
  }

  constructor(
    plugin: Plugin,
    private files: Files,
    private drafts: Drafts,
    private flush: (view: FileView) => Promise<void>,
    private lock: Acquire,
  ) {
    const { workspace } = this.app;
    this.docs = new MarkdownEditors(plugin, files);
    this.pairs = new CanvasPairs({
      load: (key) => this.app.loadLocalStorage(key),
      save: (key, value) => this.app.saveLocalStorage(key, value),
      identity: (path) => this.identity(path),
    });
    const refresh = () => {
      if (this.disposed) return;
      const views = new Set<FileView>();
      workspace.iterateAllLeaves(({ view }) => {
        if (!(view instanceof FileView) || !view.file || !(view instanceof MarkdownView || isBoard(view)))
          return;
        views.add(view);
        if (this.actions.get(view)?.parentElement) return;
        const button = view.addAction('arrow-right-left', 'Сменить редактор', (e) => this.menu(view, e));
        this.actions.set(view, button);
      });
      for (const [view, button] of this.actions) {
        if (views.has(view)) continue;
        button.remove();
        this.actions.delete(view);
      }
    };
    plugin.registerEvent(
      this.vault.on('rename', (file, oldPath) => {
        if (/\.q?canvas$/i.test(oldPath)) this.pairs.renamed(oldPath, file.path);
      }),
    );
    plugin.registerEvent(workspace.on('layout-change', refresh));
    plugin.registerEvent(workspace.on('file-open', refresh));
    plugin.registerEvent(workspace.on('active-leaf-change', refresh));
    workspace.onLayoutReady(refresh);
    plugin.addCommand({
      id: 'switch-editor',
      name: 'Сменить редактор',
      checkCallback: (checking) => {
        const view = workspace.getActiveViewOfType(FileView);
        if (!view || !this.actions.has(view)) return false;
        if (!checking) this.menu(view);
        return true;
      },
    });
    plugin.register(() => {
      this.disposed = true;
      this.preview?.close();
      for (const button of this.actions.values()) button.remove();
      this.actions.clear();
    });
  }

  // A file name, including one shared with the active file, is not identity.
  private identity(path: string) {
    try {
      const file = this.vault.getFileByPath(path);
      if (!file) return;
      const st = statSync(this.files.current(file, path).absolute, { bigint: true });
      if (st.ino && st.birthtimeNs) return [st.dev, st.ino, st.birthtimeNs].join(':');
    } catch {
      /* Disappeared or no longer a regular vault file. */
    }
  }

  private menu(view: FileView, event?: MouseEvent) {
    const file = view.file;
    if (!file || this.disposed) return;
    const menu = new Menu();
    const valid = () => !this.disposed && view.file === file && view.leaf.view === view;
    if (view instanceof MarkdownView) {
      for (const q of [false, true]) {
        menu.addItem((item) =>
          item
            .setTitle(q ? 'Q Space' : 'Obsidian')
            .setIcon(q ? 'file-pen-line' : 'file-text')
            .setChecked(this.docs.active(view) === q)
            .onClick(() => {
              if (valid() && this.docs.active(view) !== q) void this.docs.toggle(view).catch(notify);
            }),
        );
      }
    } else if (isBoard(view)) {
      const pair = this.pairs.find(file.path);
      const other = file.extension === 'canvas' ? '.qcanvas' : '.canvas';
      const run = (mode: Mode) => {
        if (valid()) void this.convert(view, mode, pair).catch(notify);
      };
      for (const q of [false, true]) {
        const selected = q === (file.extension === 'qcanvas');
        const suffix = selected ? '' : pair ? ' · Открыть' : ' · Создать';
        menu.addItem((item) =>
          item
            .setTitle((q ? 'Q Space' : 'Obsidian Canvas') + suffix + ' .' + (q ? 'qcanvas' : 'canvas'))
            .setIcon(q ? 'waypoints' : 'layout-dashboard')
            .setChecked(selected)
            .onClick(() => {
              if (!selected) run('switch');
            }),
        );
      }
      if (pair) {
        menu.addSeparator();
        menu.addItem((item) =>
          item
            .setTitle('Обновить ' + other + ' из текущего')
            .setIcon('refresh-cw')
            .onClick(() => run('update')),
        );
      }
    } else return;
    if (event) menu.showAtMouseEvent(event);
    else {
      const anchor = this.actions.get(view)!.getBoundingClientRect();
      menu.showAtPosition({ x: anchor.left, y: anchor.bottom }, view.contentEl.ownerDocument);
    }
  }

  private async snapshot(file: TFile, path: string) {
    const { managed } = this.files.current(file, path);
    const id = this.identity(path);
    if (!id) throw Error('Не удалось подтвердить идентичность файла на диске.');
    const bytes = await this.files.read(file, file.extension === 'canvas' ? jsonLimit : undefined);
    if (this.identity(path) !== id) throw stale();
    return {
      bytes,
      managed,
      stamp: {
        path,
        id,
        hash: digest(bytes),
        revision: file.extension === 'canvas' ? canvasRevision(bytes) : undefined,
      },
    };
  }

  private async saveSource(view: FileView) {
    if (view.getViewType() === 'qspace-canvas') await this.flush(view);
    else if (view instanceof TextFileView) {
      // Canvas rewrites even a pristine third-party JSON file on save(). Wait
      // for the native autosave instead of forcing a lossy reserialization.
      await waitForNativeSave(view, this.files);
    } else throw Error('Эта версия Obsidian не поддерживает сохранение холста перед переключением.');
  }

  private async openVersion(view: FileView, target: TFile, pair: Pair) {
    const file = view.file;
    const open = (beside = false) => {
      if (!file || this.disposed || view.leaf.view !== view || view.file !== file) throw stale();
      this.files.current(file, pair.source.path);
      this.files.current(target, pair.target.path);
      const now = this.pairs.find(pair.source.path);
      if (!now || !sameSnapshot(now.source, pair.source) || !sameSnapshot(now.target, pair.target))
        throw stale();
      const leaf = beside ? this.app.workspace.getLeaf('tab') : view.leaf;
      return leaf.openFile(target, { active: true });
    };
    if (!(view instanceof TextFileView) || view.getViewType() !== 'canvas') return open();
    const text = await waitForNativeSave(view, this.files);
    if (this.disposed || view.leaf.view !== view || view.file !== file) throw stale();
    // Unloading a third-party serialization can rewrite even a clean file.
    // Leave that tab untouched. Never modify TextFileView's in-memory baseline.
    return open(view.data !== text || view.getViewData() !== text);
  }

  private available = async (name: string) =>
    !!this.vault.getAbstractFileByPath(name) || this.vault.adapter.exists(name);

  private checkClosed(file: TFile) {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (
        leaf.getViewState().state?.file === file.path ||
        (leaf.view instanceof FileView && leaf.view.file === file)
      )
        throw Error('Закройте другую вкладку с обновляемым холстом и повторите действие.');
    });
  }

  export(view: FileView) {
    return this.convert(view, 'export');
  }

  private async convert(view: FileView, mode: Mode, pair?: Pair) {
    if (this.busy || !view.file || !isBoard(view) || this.disposed) return;
    this.busy = true;
    const source = view.file,
      path = source.path;
    const check = () => {
      if (this.disposed || view.leaf.view !== view || view.file !== source || !this.actions.has(view))
        throw stale();
      this.files.current(source, path);
      const now = this.pairs.find(path);
      if (
        mode !== 'export' &&
        (pair
          ? !now || !sameSnapshot(now.target, pair.target) || !sameSnapshot(now.source, pair.source)
          : now)
      )
        throw stale();
    };
    try {
      await this.files.agent.refresh(this.files.base);
      check();
      await this.saveSource(view);
      check();
      const target = pair && this.vault.getFileByPath(pair.target.path);
      if (pair && !target) throw stale();
      if (target && mode === 'switch') {
        this.files.current(target, pair!.target.path);
        await this.openVersion(view, target, pair!);
        return;
      }
      const base = await this.snapshot(source, path);
      const destination =
        target?.path ??
        (await freeName(
          path,
          mode === 'export' ? 'export' : base.managed ? 'local' : 'pair',
          this.available,
        ));
      if (!target) this.files.path(destination, { forCreate: true });
      const previous = target ? await this.snapshot(target, destination) : undefined;
      if (previous) {
        if (previous.managed)
          throw Error('Оригинал Q Space защищён от перезаписи. Используйте локальную копию.');
      }
      const change = pair && previous ? updateState(pair, base.stamp, previous.stamp) : undefined;
      const fontSize = parseFloat(
        view.contentEl.ownerDocument
          .defaultView!.getComputedStyle(view.contentEl)
          .getPropertyValue('--font-text-size'),
      );
      const options = {
        sourcePath: path,
        targetPath: destination,
        files: this.vault.getFiles(),
        movedCopy: base.managed,
        fontSize: Number.isFinite(fontSize) ? fontSize : undefined,
      };
      const result = convertCanvas(base.bytes, { ...options, fitText: true });
      if (previous) result.losses.push(...replacementLosses(previous.bytes, result.text, destination));
      const refs = new Map(result.referencedPaths.map((p) => [p, this.identity(p)]));
      const verifyLinks = () => {
        for (const [p, id] of refs) {
          if (!id || this.identity(p) !== id || this.files.path(p).managed)
            throw Error('Вложение изменилось или недоступно. Проверьте ссылки на холсте.');
        }
      };
      verifyLinks();
      check();
      this.preview = new ConversionPreview(
        this.app,
        path,
        destination,
        result,
        change,
        base.managed && !target,
      );
      const action = await this.preview.requestChoice();
      this.preview = undefined;
      if (!action) return;
      check();
      if (action === 'compare' && target) {
        await this.app.workspace.getLeaf('split', 'vertical').openFile(target);
        return;
      }
      const output =
        action === 'original' ? convertCanvas(base.bytes, { ...options, fitText: false }) : result;
      if (destination.endsWith('.canvas')) {
        output.text = nativeText(output.text);
        if (new TextEncoder().encode(output.text).byteLength > jsonLimit)
          throw Error('Копия холста превышает 10 МиБ.');
      }
      const confirmSource = async () => {
        check();
        await this.saveSource(view);
        const next = await this.snapshot(source, path);
        if (next.managed !== base.managed || !sameSnapshot(base.stamp, next.stamp)) throw stale();
        check();
        verifyLinks();
        return next.stamp.hash;
      };
      await this.files.agent.refresh(this.files.base);
      await confirmSource();
      let saved: TFile;
      if (target && previous) {
        this.checkClosed(target);
        const guard = () => {
          this.checkClosed(target);
          return this.files.current(target, destination, true);
        };
        const release = await this.lock(guard().absolute);
        if (!release) throw Error('Холст занят в другом окне.');
        try {
          if (await this.drafts.get(destination))
            throw Error('Сначала восстановите черновик обновляемой версии.');
          const original = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(previous.bytes);
          await replaceVersion({
            source: base.stamp.hash,
            target: previous.stamp.hash,
            result: output.text,
            confirmSource,
            confirmTarget: async () => {
              guard();
              const current = await this.snapshot(target, destination);
              if (current.stamp.id !== previous.stamp.id && current.stamp.hash !== digest(output.text))
                throw stale();
              return current.stamp.hash;
            },
            backup: () => this.drafts.backup(destination, original),
            process: (fn) => {
              check();
              guard();
              return this.vault.process(target, (current) => {
                check();
                guard();
                verifyLinks();
                return fn(current);
              });
            },
          });
          saved = target;
        } finally {
          release();
        }
      } else {
        this.files.path(destination, { forCreate: true });
        saved = await this.vault.create(destination, output.text);
      }
      const created = await this.snapshot(saved, destination);
      if (created.stamp.hash !== digest(output.text)) throw Error('Не удалось подтвердить содержимое копии.');
      if (mode === 'export') {
        if (!this.disposed) await this.app.workspace.getLeaf('tab').openFile(saved);
      } else {
        if (this.disposed || view.leaf.view !== view || view.file !== source || source.path !== path) return;
        this.pairs.remember(base.stamp, created.stamp);
        await this.openVersion(view, saved, { source: base.stamp, target: created.stamp });
      }
    } finally {
      this.busy = false;
    }
  }
}
