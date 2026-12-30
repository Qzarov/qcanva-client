import type { Plugin, TFile } from 'obsidian';
import { MarkdownView, Modal, Notice, css, js } from './host';
import { EditorFrame } from '../frame';
import type { Files } from '../files';
import { markdownChange, maxLength } from './change';

const theme = (view: MarkdownView) =>
  view.contentEl.ownerDocument.body.classList.contains('theme-dark') ? 'dark' : 'light';

interface Projection {
  file: TFile;
  path: string;
  mode: ReturnType<MarkdownView['getMode']>;
  frame: EditorFrame;
  host: HTMLElement;
  expected: string;
  writable: boolean;
  allowEdit: boolean;
  closing?: Promise<void>;
  observer: MutationObserver;
  startup: ReturnType<typeof setTimeout>;
  unapplied?: string;
}

/**
 * A second presentation of the SAME MarkdownView. Never register .md, create
 * another FileView or call Vault.modify/process. Obsidian owns undo, autosave,
 * line endings and its native external-change handling throughout.
 */
export class MarkdownEditors {
  private readonly sessions = new Map<MarkdownView, Projection>();
  private readonly opening = new Set<MarkdownView>();
  private disposed = false;

  constructor(plugin: Plugin, private readonly files: Files) {
    const { workspace, vault } = files.app;
    const check = () => {
      for (const [view, session] of this.sessions) {
        if (!this.current(view, session) || session.writable && this.another(view)) {
          void this.leave(view, session);
        }
      }
    };
    plugin.registerEvent(workspace.on('layout-change', check));
    plugin.registerEvent(workspace.on('file-open', check));
    plugin.registerEvent(vault.on('rename', check));
    plugin.registerEvent(vault.on('delete', check));
    // Reading mode does not emit editor-change. A writable projection
    // already tracks the editor, including its own debounced autosaves.
    plugin.registerEvent(vault.on('modify', file => {
      for (const [view, s] of this.sessions) {
        if (file === s.file && !s.writable) void this.leave(view, s);
      }
    }));
    plugin.registerEvent(workspace.on('editor-change', (editor, info) => {
      if (!(info instanceof MarkdownView)) return;
      const session = this.sessions.get(info);
      if (session && editor.getValue() !== session.expected) void this.leave(info, session);
    }));
    plugin.registerEvent(workspace.on('css-change', () => {
      for (const [view, session] of this.sessions) session.frame.post('theme', { theme: theme(view) });
    }));
    plugin.register(() => {
      this.disposed = true;
      for (const [view, session] of this.sessions) this.dispose(view, session);
    });
  }

  active(view: MarkdownView) {
    return this.sessions.has(view);
  }

  private another(view: MarkdownView) {
    return this.files.app.workspace.getLeavesOfType('markdown').some(leaf =>
      leaf !== view.leaf && leaf.getViewState().state?.file === view.file?.path,
    );
  }

  private current(view: MarkdownView, s: Projection) {
    return !this.disposed && this.sessions.get(view) === s && view.leaf.view === view &&
      this.files.app.workspace.getLeavesOfType('markdown').includes(view.leaf) &&
      view.file === s.file && s.file.path === s.path && view.getMode() === s.mode &&
      this.files.app.vault.getFileByPath(s.path) === s.file && view.contentEl.contains(s.host);
  }

  async toggle(view: MarkdownView) {
    const open = this.sessions.get(view);
    if (open) return this.leave(view, open);
    if (this.disposed || this.opening.has(view)) return;
    const file = view.file;
    if (!file || file.extension.toLowerCase() !== 'md') return;
    this.opening.add(view);
    try {
      const path = file.path;
      const mode = view.getMode();
      await this.files.agent.refresh(this.files.base);
      if (this.disposed || view.leaf.view !== view || file !== view.file ||
        file.path !== path || mode !== view.getMode()) return;
      const { managed } = this.files.current(file, path);
      const text = mode === 'source' ? view.editor.getValue() : view.getViewData();
      if (text.length > maxLength) throw Error('Откройте большую заметку в Obsidian.');
      const reason = managed || /qspace_id\s*["']?\s*:|<!--\s*qspace/i.test(text)
        ? 'Только просмотр. Для правки синхронизируемой заметки вернитесь в Obsidian.'
        : mode !== 'source' ? 'Режим чтения Obsidian. Переключитесь в режим редактирования, чтобы внести изменения.'
        : this.another(view) ? 'Только просмотр. Заметка открыта ещё в одной вкладке.' : '';
      const host = view.contentEl.createDiv({ cls: 'qspace-file qspace-document-host' });
      const frame = new EditorFrame(host, { title: file.basename, text, reason, theme: theme(view) },
        message => this.receive(view, session, message), { css, js, title: 'Документ Q Space' });
      frame.element.addClass('qspace-document-frame');
      const observer = new MutationObserver(() => {
        if (!this.current(view, session)) void this.leave(view, session);
      });
      const startup = setTimeout(() => {
        if (!frame.ready) {
          this.dispose(view, session);
          new Notice('Не удалось запустить редактор Q Space. Заметка открыта в Obsidian.');
        }
      }, 10000);
      const session: Projection = {
        file, path, mode, frame, host, observer, startup, expected: text, writable: false, allowEdit: !reason,
      };
      this.sessions.set(view, session);
      view.contentEl.addClass('qspace-document-open');
      observer.observe(view.contentEl, { childList: true });
    } finally {
      this.opening.delete(view);
    }
  }

  private receive(view: MarkdownView, s: Projection, message: { type: string; editable?: boolean; text?: unknown }) {
    if (this.sessions.get(view) !== s) return;
    if (message.type === 'ready') {
      clearTimeout(s.startup);
      s.writable = s.allowEdit && message.editable === true && s.mode === 'source';
      if (!this.current(view, s) || s.writable && this.another(view) ||
        s.mode === 'source' && view.editor.getValue() !== s.expected)
        void this.leave(view, s);
    } else if (message.type === 'failure') {
      new Notice('Ошибка редактора Q Space. Проверьте текст в Obsidian.');
      this.dispose(view, s);
    } else if (message.type === 'invalid-link') {
      new Notice('Проверьте адрес ссылки.');
    } else if (message.type === 'edit' && s.writable && typeof message.text === 'string') {
      try {
        if (!this.current(view, s) || this.another(view) || s.unapplied !== undefined)
          throw Error('Вкладка изменилась.');
        this.files.current(s.file, s.path, true);
        const editor = view.editor;
        const change = markdownChange(editor.getValue(), s.expected, message.text);
        if (!change) return;
        const from = editor.offsetToPos(change.from);
        const to = editor.offsetToPos(change.to);
        s.expected = message.text;
        editor.transaction({ changes: [{ from, to, text: change.text }] }, 'qspace-document');
        if (editor.getValue() !== s.expected) throw Error('Правка не применена.');
      } catch {
        // Retain the last attempted state, including messages still in flight.
        // Never redirect a late edit into another note or write a sidecar file.
        s.unapplied = message.text;
        void this.leave(view, s);
      }
    }
  }

  private leave(view: MarkdownView, s: Projection) {
    return s.closing ??= s.frame.flush().catch(() => {
      new Notice('Редактор не подтвердил последнюю правку. Проверьте заметку в Obsidian.');
    }).finally(() => this.dispose(view, s));
  }

  private dispose(view: MarkdownView, s: Projection) {
    if (this.sessions.get(view) !== s) return;
    this.sessions.delete(view);
    clearTimeout(s.startup);
    s.observer.disconnect();
    s.frame.close();
    s.host.remove();
    view.contentEl.removeClass('qspace-document-open');
    if (s.unapplied !== undefined) {
      const modal = new Modal(this.files.app);
      modal.setTitle('Правка не применена');
      modal.contentEl.createEl('p', { text: 'Заметка изменилась. Скопируйте свою версию перед закрытием.' });
      const field = modal.contentEl.createEl('textarea', { attr: { rows: 12, readonly: '' } });
      field.value = s.unapplied;
      field.style.width = '100%';
      modal.open();
      field.select();
    }
  }
}
