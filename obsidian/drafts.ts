import { App, FileSystemAdapter, FuzzySuggestModal, Notice } from 'obsidian';
import { decode, detach, type Payload } from './codec';
import { Files, notify } from './files';
import { freeName } from './exchange/pairs';

export interface Draft {
  path: string;
  text: string;
  emergency?: Payload;
  id: string;
  backupOf?: string;
}

/** Profile-local, transactional recovery. Nothing is written to the vault or its config folder. */
export class Drafts {
  private db?: Promise<IDBDatabase>;
  constructor(
    private app: App,
    private files: Files,
  ) {}
  private open() {
    if (!this.db)
      this.db = new Promise((resolve, reject) => {
        const root = (this.app.vault.adapter as FileSystemAdapter).getBasePath();
        const req = indexedDB.open('qspace-canvas/v1/' + root, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('drafts', { keyPath: 'path' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    return this.db;
  }
  private async transaction<T>(run: (store: IDBObjectStore) => IDBRequest<T>) {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('drafts', 'readwrite');
      const req = run(tx.objectStore('drafts'));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  get(path: string): Promise<Draft | undefined> {
    return this.transaction((s) => s.get(path));
  }
  async set(path: string, text: string | null, emergency?: Payload) {
    await this.transaction((s) =>
      text === null
        ? s.delete(path)
        : (s.put({ path, text, emergency, id: crypto.randomUUID() }) as IDBRequest<any>),
    );
  }
  async backup(path: string, text: string) {
    const id = crypto.randomUUID();
    // Separate keys: ordinary autosave cleanup must never delete a conversion backup.
    await this.transaction((store) =>
      store.add({
        path: path + ' · до обновления · ' + new Date().toLocaleString('ru-RU') + ' · ' + id,
        backupOf: path,
        text,
        id,
      }),
    );
  }
  async remove(draft: Draft) {
    await this.transaction((s) => {
      const req = s.get(draft.path);
      req.onsuccess = () => {
        if (req.result?.id === draft.id) s.delete(draft.path);
      };
      return req;
    });
  }
  async recover(draft: Draft) {
    if (draft.backupOf) {
      const vault = this.app.vault;
      await this.files.agent.refresh(this.files.base);
      const path = await freeName(
        draft.backupOf,
        'backup',
        async (name) => !!vault.getAbstractFileByPath(name) || vault.adapter.exists(name),
      );
      this.files.path(path, { forCreate: true });
      const file = await vault.create(path, draft.text);
      if ((await vault.read(file)) !== draft.text)
        throw Error('Не удалось проверить копию. Черновик сохранён.');
      await this.app.workspace.getLeaf('tab').openFile(file);
      await this.remove(draft);
      return;
    }
    const stem = draft.path
      .split('/')
      .pop()!
      .replace(/\.qcanvas$/i, '');
    const files = this.files;
    const source = draft.emergency
      ? JSON.stringify({
          format: 'qcanvas/v1',
          ...draft.emergency,
          obsidianRecoverySource: JSON.parse(draft.text.replace(/^\uFEFF/, '')),
        })
      : draft.text;
    let body: string;
    try {
      body = detach(decode(new TextEncoder().encode(source)));
    } catch {
      // Preserve both the last validated version and the raw, unverified edit for manual recovery.
      await files.create(stem + ' — восстановление', JSON.stringify(draft), 'json');
      new Notice('Снимок требует проверки. Сохранены исходные данные и правка в JSON.');
      return;
    }
    await files.create(stem + ' — восстановлено', body);
    if (draft.id) await this.remove(draft);
  }
  async pick() {
    const names = await this.transaction((s) => s.getAllKeys());
    if (!names.length) {
      new Notice('Нет несохранённых холстов.');
      return;
    }
    const drafts = this;
    new (class extends FuzzySuggestModal<IDBValidKey> {
      getItems() {
        return names;
      }
      getItemText(key: IDBValidKey) {
        return String(key);
      }
      onChooseItem(key: IDBValidKey) {
        void drafts
          .get(String(key))
          .then((d) => d && drafts.recover(d))
          .catch(notify);
      }
    })(this.app).open();
  }
}
