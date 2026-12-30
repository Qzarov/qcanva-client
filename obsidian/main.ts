import { FileView, Menu, Notice, Plugin, TFile, WorkspaceLeaf, setIcon } from 'obsidian';
import { create, decode, detach, encode, type Doc, type Payload } from './codec';
import { LocalSession, type SaveStatus } from './storage';
import { Files, Picker, copiedReferences, imageType, notify, preview, visible } from './files';
import { EditorFrame } from './frame';
import { findVaultLinks } from './links';
import { Drafts, type Draft } from './drafts';
import { EditorActions } from './exchange';

const VIEW = 'qspace-canvas';
const status: Record<SaveStatus, string> = {
  clean: 'Сохранено на диске',
  dirty: 'Есть изменения',
  saving: 'Сохранение…',
  conflict: 'Файл изменён. Ваша версия сохранена отдельно.',
  error: 'Не удалось сохранить файл. Доступна копия.',
  'draft-error': 'Не удалось записать черновик. Сохраните копию перед закрытием.',
};
const textOf = (bytes: Uint8Array) =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const asBytes = (text: string) => new TextEncoder().encode(text);
const miniKey = VIEW + ':minimap';

/** Do not let a second pane become an independent writer, even in a pop-out. */
function lock(name: string) {
  return new Promise<(() => void) | undefined>((resolve) => {
    if (!navigator.locks) return resolve(undefined);
    void navigator.locks
      .request(VIEW + ':' + name, { signal: AbortSignal.timeout(400) }, (lease) => {
        if (!lease) return resolve(undefined);
        return new Promise<void>((release) => resolve(release));
      })
      .catch(() => resolve(undefined));
  });
}
export default class CanvasPlugin extends Plugin {
  files = new Files(this.app);
  drafts = new Drafts(this.app, this.files);
  cameras = new Map<string, object>();
  drag?: TFile;
  actions!: EditorActions;
  onload() {
    this.registerView(VIEW, (leaf) => new CanvasFileView(leaf, this));
    this.registerExtensions(['qcanvas'], VIEW);
    this.actions = new EditorActions(this, this.files, this.drafts, async view => {
      if (!(view instanceof CanvasFileView) || !view.opened) throw Error('Дождитесь открытия холста.');
      await view.opened.prepareConversion();
    }, lock);
    this.registerMarkdownPostProcessor((el, ctx) => preview(this.files, el, ctx.sourcePath));
    this.registerDomEvent(
      document,
      'dragstart',
      (e) => {
        const path = (e.target as HTMLElement)?.closest<HTMLElement>('.nav-file-title[data-path]')?.dataset
          .path;
        this.drag = path ? (this.app.vault.getFileByPath(path) ?? undefined) : undefined;
        if (this.drag) document.body.addClass('qspace-file-drag');
      },
      true,
    );
    this.registerDomEvent(
      document,
      'dragend',
      () => {
        document.body.removeClass('qspace-file-drag');
        this.drag = undefined;
      },
      true,
    );
    this.register(() => document.body.removeClass('qspace-file-drag'));
    this.addCommand({
      id: 'recover',
      name: 'Восстановить черновик',
      callback: () => this.drafts.pick().catch(notify),
    });
    this.addCommand({
      id: 'new',
      name: 'Создать локальный холст',
      callback: () => this.files.create('Холст', create()).catch(notify),
    });
    this.addCommand({
      id: 'add',
      name: 'Добавить заметку или изображение',
      checkCallback: (checking) => {
        const open = this.app.workspace.getActiveViewOfType(CanvasFileView)?.opened;
        if (!open?.session) return false;
        if (!checking) open.pick('file');
        return true;
      },
    });
    this.addCommand({
      id: 'copy',
      name: 'Создать локальную копию',
      checkCallback: (checking) => {
        const open = this.app.workspace.getActiveViewOfType(CanvasFileView)?.opened;
        if (!open?.doc.canDetach) return false;
        if (!checking) void open.copy().catch(notify);
        return true;
      },
    });
  }
  onunload() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
      if (leaf.view instanceof CanvasFileView) void leaf.view.stop();
    }
  }
}

class CanvasFileView extends FileView {
  opened?: OpenCanvas;
  private gen = 0;
  private closing = Promise.resolve();
  readonly badge: HTMLElement;
  readonly jump: HTMLElement;
  constructor(
    leaf: WorkspaceLeaf,
    readonly plugin: CanvasPlugin,
  ) {
    super(leaf);
    this.addAction('settings', 'Параметры холста', (e) => {
      const menu = new Menu();
      this.opened?.menu(menu);
      menu.showAtMouseEvent(e);
    });
    this.badge = this.addAction('hard-drive', 'На диске', (e) => {
      void this.opened?.showStatus(e).catch(notify);
    });
    this.addAction('search', 'Поиск по канвасу', () => this.opened?.frame?.post('find'));
    this.jump = this.addAction('link', 'Открыть заметку', (e) => this.opened?.jump(e));
    this.jump.hide();
    this.registerDomEvent(
      this.contentEl,
      'dragover',
      (e) => {
        if (!plugin.drag || !this.opened?.session) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      },
      true,
    );
    this.registerDomEvent(
      this.contentEl,
      'drop',
      (e) => {
        if (!plugin.drag || !this.opened?.session) return;
        e.preventDefault();
        e.stopPropagation();
        try {
          this.opened.dropAt(plugin.drag, e);
        } catch (err) {
          notify(err);
        }
      },
      true,
    );
    this.registerEvent(this.app.workspace.on('css-change', () => this.opened?.theme()));
    this.registerEvent(
      this.app.vault.on('modify', (file) => {
        if (this.opened?.file === file) this.opened.modified();
      }),
    );
    this.registerEvent(
      this.app.vault.on('delete', (file) => {
        if (this.opened?.file === file) this.opened.session?.invalidate();
      }),
    );
    this.registerEvent(
      this.app.vault.on('rename', (file, old) => {
        if (this.opened?.file === file && file instanceof TFile && this.opened.path === old) {
          this.opened.session?.invalidate();
          if (!this.opened.session?.dirty) void this.onLoadFile(file);
        }
      }),
    );
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return this.file?.basename || 'Q Space Canvas';
  }
  getIcon() {
    return 'workflow';
  }
  onPaneMenu(menu: Menu, source: string) {
    super.onPaneMenu(menu, source);
    this.opened?.menu(menu);
  }
  async onLoadFile(file: TFile) {
    const generation = ++this.gen;
    await this.stop();
    if (generation !== this.gen) return;
    this.contentEl.empty();
    this.contentEl.addClass('qspace-file');
    this.jump.hide();
    const path = file.path;
    try {
      const files = this.plugin.files;
      await files.agent.refresh(files.base);
      if (generation !== this.gen || file.path !== path) return;
      const bytes = await files.read(file);
      // Obsidian may restore the same view twice when enabling plugins at launch.
      if (generation !== this.gen || file.path !== path) return;
      const doc = decode(bytes);
      const { managed, absolute } = files.current(file, path);
      let release = doc.editable && !managed ? await lock(absolute) : undefined;
      let draft: Draft | undefined;
      if (generation !== this.gen || file.path !== path) {
        release?.();
        return;
      }
      if (release) {
        try {
          draft = await this.plugin.drafts.get(path);
        } catch {
          // Opening files should still work if the profile cannot provide crash recovery.
          release();
          release = undefined;
          new Notice('Черновики недоступны. Холст открыт только для просмотра.');
        }
        if (draft) {
          release?.();
          release = undefined;
        }
      }
      if (generation !== this.gen || file.path !== path) {
        release?.();
        return;
      }
      const open = (this.opened = new OpenCanvas(this, file, doc, path));
      open.mount(bytes, release, draft);
    } catch (error) {
      if (generation !== this.gen) return;
      await this.stop();
      this.contentEl.empty();
      this.contentEl.createDiv({
        cls: 'qspace-info',
        text: 'Не удалось открыть холст. Исходный файл сохранён без изменений.',
      });
      notify(error);
    }
  }
  stop() {
    const open = this.opened;
    this.opened = undefined;
    if (open) this.closing = this.closing.then(() => open.close());
    return this.closing;
  }
  async onUnloadFile(_file: TFile) {
    ++this.gen;
    await this.stop();
  }
  async onClose() {
    ++this.gen;
    await this.stop();
    await super.onClose();
  }
}

class OpenCanvas {
  readonly files: Files;
  readonly initial: Payload;
  private model: Payload;
  private release?: () => void;
  private draft?: Draft;
  private emergency?: Payload;
  private lastValid = '';
  private backup = Promise.resolve();
  private info!: HTMLElement;
  private closed = false;
  private reloadTimer?: ReturnType<typeof setTimeout>;
  private selection?: { raw: string; id: string };
  private images = 0;
  private failed = false;
  frame?: EditorFrame;
  session?: LocalSession;
  constructor(
    readonly view: CanvasFileView,
    readonly file: TFile,
    readonly doc: Doc,
    readonly path: string,
  ) {
    this.files = view.plugin.files;
    this.initial = this.model = visible(doc);
    copiedReferences(doc, this.initial);
  }
  get app() {
    return this.view.app;
  }
  get active() {
    return this.view.opened === this && !this.closed;
  }
  get themeName() {
    return this.view.contentEl.ownerDocument.body.classList.contains('theme-dark') ? 'dark' : 'light';
  }
  theme() {
    this.frame?.post('theme', { theme: this.themeName });
  }
  mount(bytes: Uint8Array, release: (() => void) | undefined, draft: Draft | undefined) {
    this.release = release;
    const { file, path, app, view } = this;
    const guard = () => this.files.current(file, path, true);
    this.info = view.contentEl.createDiv({ cls: 'qspace-info' });
    if (release) {
      this.lastValid = textOf(bytes);
      this.session = new LocalSession({
        base: this.lastValid,
        process: (fn) => {
          guard();
          return app.vault.process(file, (current) => {
            guard();
            return fn(current);
          });
        },
        read: async () => {
          guard();
          return textOf(await this.files.read(file));
        },
        onDraft: (text) => this.backupDraft(text),
        onStatus: (state) => this.update(state),
      });
    }
    this.draft = draft;
    this.update('clean');
    this.frame = new EditorFrame(
      view.contentEl,
      {
        payload: this.initial,
        readonly: !this.session,
        theme: this.themeName,
        camera: view.plugin.cameras.get(path),
        minimap: !!app.loadLocalStorage(miniKey),
      },
      (message) => {
        void this.receive(message).catch(notify);
      },
    );
  }
  private backupDraft(text: string | null) {
    const emergency = this.emergency;
    this.backup = this.backup
      .catch(() => {})
      .then(() => this.view.plugin.drafts.set(this.path, emergency ? this.lastValid : text, emergency));
    return this.backup;
  }
  private button(label: string, fn: () => Promise<unknown>) {
    this.info.createEl('button', { text: label }).onclick = () => {
      void fn().catch(notify);
    };
  }
  private update(state: SaveStatus) {
    if (!this.active || this.failed || this.emergency) return;
    const label = this.session
      ? status[state]
      : this.draft
        ? 'Есть несохранённый черновик'
        : this.doc.kind === 'zip'
          ? 'Архив ZIP · только просмотр'
          : this.doc.bound
            ? 'Холст Q Space · только просмотр'
            : !this.doc.editable
              ? 'Неподдерживаемые данные · только просмотр'
              : this.files.path(this.path).managed
                ? 'Папка Q Space · только просмотр'
                : 'Только просмотр · запись недоступна в этой вкладке';
    const problem = ['conflict', 'error', 'draft-error'].includes(state);
    this.view.badge.setAttr('aria-label', label);
    setIcon(
      this.view.badge,
      problem ? 'alert-triangle' : !this.session ? 'lock' : state === 'clean' ? 'hard-drive' : 'save',
    );
    this.info.empty();
    this.info.toggleClass('is-hidden', !problem && !!this.session);
    if (problem || !this.session) {
      this.info.createSpan({ text: label });
      if (this.doc.canDetach)
        this.button(
          this.draft ? 'Восстановить в копию' : problem ? 'Сохранить мою копию' : 'Создать локальную копию',
          () => this.copy(),
        );
      if (state === 'error') this.button('Повторить', () => this.session!.drain());
      if (problem) this.button('Открыть версию с диска', () => this.view.onLoadFile(this.file));
    }
  }
  private async receive(m: any) {
    if (this.closed) return;
    if (m.type === 'edit' && this.session && !this.failed) {
      try {
        const text = encode(this.doc, this.initial, m.payload);
        const retry = !!this.emergency;
        this.emergency = undefined;
        this.model = m.payload;
        this.lastValid = text;
        this.session.edit(text);
        if (retry) {
          void this.backupDraft(this.session.dirty ? text : null).catch(notify);
          this.update(this.session.status);
        }
      } catch {
        this.emergency = m.payload;
        this.info.removeClass('is-hidden');
        this.info.setText('Проверка изменения не прошла. Отмените его или сохраните отдельную копию.');
        this.button('Сохранить мою копию', () => this.copy());
        this.view.badge.setAttr('aria-label', 'Запись приостановлена');
        setIcon(this.view.badge, 'alert-triangle');
        try {
          await this.backupDraft(this.lastValid);
        } catch {
          new Notice('Черновик недоступен. Сохраните копию до закрытия вкладки.', 0);
        }
      }
      return;
    }
    if (!this.active) return;
    switch (m.type) {
      case 'ready':
      case 'camera':
        this.view.plugin.cameras.set(this.path, m.camera);
        break;
      case 'selection':
        this.selection = m.link;
        this.view.jump.toggle(!!m.link);
        break;
      case 'save':
        await this.session?.drain();
        break;
      case 'drop': {
        const dragged = this.view.plugin.drag;
        if (dragged) this.insert(dragged, m.point);
        else if (typeof m.raw === 'string') {
          const link = findVaultLinks(m.raw)[0];
          const target = link && this.files.resolve(this.file, link.raw);
          if (target) this.insert(target.file, m.point);
          else new Notice('Выберите файл через «+ → Файл из vault».');
        }
        break;
      }
      case 'pick':
        this.pick(m.kind);
        break;
      case 'export':
        await this.exportCanvas();
        break;
      case 'image':
        await this.image(m);
        break;
      case 'open':
        await this.follow(m, m.tab ? 'tab' : false);
        break;
      case 'hover':
        await this.hover(m);
        break;
      case 'linkMenu':
        this.linkMenu(m);
        break;
      case 'chat':
        new Notice('Чат доступен в совместной сессии Q Space. Этот холст открыт локально.');
        break;
      case 'offline':
        new Notice('Этот ресурс доступен в Q Space. Содержимое файла сохранено.');
        break;
      case 'failure':
        this.session?.invalidate();
        this.failed = true;
        this.info.removeClass('is-hidden');
        this.info.setText('Не удалось отобразить часть холста. Запись остановлена.');
        break;
    }
  }
  private selected(m: any) {
    const node = this.model.nodes.find((n) => n.id === m.id);
    if (!node || node.obsidianInheritedRefs?.includes?.(m.raw)) return null;
    if (!findVaultLinks(node.text ?? '').some((l) => l.raw === m.raw)) return null;
    return this.files.resolve(this.file, m.raw);
  }
  async follow(m: any, mode: false | 'tab' | 'split') {
    const target = this.selected(m);
    if (!target || !this.active) {
      new Notice('Ссылка недоступна. Выберите файл в хранилище явно.');
      return;
    }
    await this.frame?.flush();
    await this.session?.drain();
    if (!this.active) return;
    this.files.current(target.file, target.file.path);
    const leaf =
      mode === 'split'
        ? this.app.workspace.getLeaf('split', 'vertical')
        : mode === 'tab'
          ? this.app.workspace.getLeaf('tab')
          : this.view.leaf;
    await leaf.openFile(target.file, {
      active: true,
      eState: target.subpath ? { subpath: target.subpath } : undefined,
    });
  }
  jump(e: MouseEvent) {
    if (this.selection)
      void this.follow(this.selection, e.ctrlKey || e.metaKey ? 'tab' : false).catch(notify);
  }
  private linkMenu(m: any) {
    const r = this.frame!.element.getBoundingClientRect();
    const menu = new Menu();
    for (const [mode, title] of [
      [false, 'Открыть'],
      ['tab', 'Открыть в новой вкладке'],
      ['split', 'Открыть справа'],
    ] as const)
      menu.addItem((i) =>
        i.setTitle(title).onClick(() => {
          void this.follow(m, mode).catch(notify);
        }),
      );
    menu.showAtPosition({ x: r.x + m.x, y: r.y + m.y });
  }
  private async hover(m: any) {
    const target = this.selected(m);
    if (!target || target.file.extension !== 'md' || target.file.stat.size > 1024 * 1024) return;
    const lines = textOf(await this.files.read(target.file, 1024 * 1024)).split(/\r?\n/);
    const heading = target.subpath.slice(1);
    const start = heading ? lines.findIndex((l) => l.replace(/^#+\s+/, '').trim() === heading) : 0;
    if (start < 0) return;
    const text = lines
      .slice(start, start + 10)
      .join('\n')
      .replace(/^#+\s+/gm, '')
      .replace(/!\[\[.*?\]\]/g, '')
      .trim()
      .slice(0, 350);
    if (this.active) this.frame?.post('peek', { ticket: m.ticket, title: target.file.basename, text });
  }
  async image(m: any) {
    if (!m.file || this.images >= 32 * 1024 * 1024) return;
    const node = this.model.nodes.find((n) => n.id === m.id && n.type === 'image' && n.file === m.file);
    if (!node || node.obsidianInheritedRefs?.includes?.(m.file)) return;
    const target = this.files.resolve(this.file, m.file);
    const mime = target && imageType(target.file);
    if (!target || !mime) return;
    const size = target.file.stat.size;
    if (size > 8 * 1024 * 1024 || this.images + size > 32 * 1024 * 1024) return;
    this.images += size;
    const bytes = await this.files.read(target.file, 8 * 1024 * 1024);
    if (this.active) this.frame?.post('image', { key: m.key, bytes, mime });
  }
  pick(kind: string) {
    if (!this.active || !this.session) return;
    new Picker(this.files, kind, (file) => {
      try {
        this.insert(file);
      } catch (e) {
        notify(e);
      }
    }).open();
  }
  dropAt(file: TFile, event: DragEvent) {
    if (!this.frame || !this.active) return;
    const r = this.frame.element.getBoundingClientRect();
    if (event.clientY < r.top) return;
    const item = this.files.drop(this.file, file);
    if (item) {
      this.app.workspace.setActiveLeaf(this.view.leaf, { focus: false });
      this.frame.post('dropAt', { item, x: event.clientX - r.left, y: event.clientY - r.top });
    } else new Notice('Выберите локальную заметку, холст или изображение.');
  }
  private insert(file: TFile, point?: object) {
    if (!this.active || !this.session) return;
    const item = this.files.drop(this.file, file);
    if (item) this.frame?.post('insert', { item, point });
    else new Notice('Выберите локальную заметку, холст или изображение.');
  }
  async copy() {
    await this.frame?.flush();
    if (!this.active) return;
    if (this.draft || this.emergency) {
      // A failed write to the profile must not prevent recovery directly from memory.
      const record = this.draft ?? {
        path: this.path,
        id: '',
        text: this.lastValid,
        emergency: this.emergency,
      };
      await this.view.plugin.drafts.recover(record);
      if (this.draft && this.active) await this.view.onLoadFile(this.file);
      return;
    }
    if (this.failed) throw Error('Редактор не подтвердил текущую версию.');
    const doc = this.session ? decode(asBytes(encode(this.doc, this.initial, this.model))) : this.doc;
    await this.files.create(this.file.basename + ' — копия', detach(doc));
  }
  async prepareConversion() {
    if (this.session) {
      await this.frame?.flush();
      if (!(await this.session.drain()) || this.session.dirty) throw Error(status[this.session.status]);
    }
    if (!this.active || this.failed || this.emergency || this.draft)
      throw Error('Проверьте исходный файл и восстановите несохранённую версию перед переходом.');
  }
  async exportCanvas() {
    await this.view.plugin.actions.export(this.view);
  }
  async showStatus(e: MouseEvent) {
    const { absolute } = this.files.current(this.file, this.path);
    const report = await this.files.agent.report(this.files.base, absolute, this.doc.canvasId);
    if (!this.active) return;
    const { managed } = this.files.current(this.file, this.path);
    if (managed && this.session) {
      await this.frame?.flush();
      if (!this.active) return;
      this.session.invalidate();
      if (!this.session.dirty) await this.view.onLoadFile(this.file);
      return;
    }
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(this.view.badge.getAttr('aria-label') || 'На диске').setDisabled(true));
    if (report) {
      menu.addItem((i) => i.setTitle(report.label).setIcon('activity').setDisabled(true));
      const url = report.url;
      if (url)
        menu.addItem((i) =>
          i
            .setTitle('Открыть ссылку из файла · ' + new URL(url).host)
            .setIcon('external-link')
            .onClick(async () => {
              if (!this.active) return;
              const latest = await this.files.agent.report(this.files.base, absolute, this.doc.canvasId);
              if (this.active && latest?.url === url) window.open(url, '_blank', 'noopener,noreferrer');
              else new Notice('Состояние папки изменилось. Откройте меню заново.');
            }),
        );
      menu.addSeparator();
    } else if (managed) {
      menu.addItem((i) => i.setTitle('Состояние службы недоступно').setIcon('activity').setDisabled(true));
      menu.addSeparator();
    }
    this.menu(menu);
    menu.showAtMouseEvent(e);
  }
  menu(menu: Menu) {
    const action = (title: string, icon: string, fn: () => void) =>
      menu.addItem((i) => i.setTitle(title).setIcon(icon).onClick(fn));
    if (this.session) action('Файл из vault', 'file-plus', () => this.pick('file'));
    if (this.doc.canDetach)
      action('Создать локальную копию', 'copy', () => {
        void this.copy().catch(notify);
      });
    menu.addItem((i) =>
      i
        .setTitle('Мини-карта')
        .setIcon('map')
        .setChecked(!!this.app.loadLocalStorage(miniKey))
        .onClick(() => {
          const value = !this.app.loadLocalStorage(miniKey);
          this.app.saveLocalStorage(miniKey, value);
          this.frame?.post('minimap', { value });
        }),
    );
    action('Экспорт .canvas', 'download', () => {
      void this.exportCanvas().catch(notify);
    });
  }
  modified() {
    clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      void this.checkDisk().catch(() => this.session?.invalidate());
    }, 150);
  }
  private async checkDisk() {
    if (!this.active || this.emergency) return;
    await this.frame?.flush();
    const bytes = await this.files.read(this.file);
    if (!this.active) return;
    let result = 'reload';
    if (this.session) {
      try {
        result = this.session.external(textOf(bytes));
      } catch {
        this.session.invalidate();
        if (this.session.dirty) return;
      }
    }
    if (result === 'reload') await this.view.onLoadFile(this.file);
  }
  async close() {
    clearTimeout(this.reloadTimer);
    try {
      try {
        if (this.session) await this.frame?.flush();
      } catch (error) {
        notify(error);
      }
      if (this.session && !(await this.session.drain())) new Notice(status[this.session.status]);
      try {
        await this.backup;
        if (this.emergency) new Notice('Проверьте последнюю правку через команду «Восстановить черновик».');
      } catch {
        new Notice('Не удалось записать последнюю версию черновика.', 0);
      }
    } finally {
      this.closed = true;
      this.frame?.close();
      this.release?.();
    }
  }
}
