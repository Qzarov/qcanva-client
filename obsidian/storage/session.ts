export type SaveStatus = 'clean' | 'dirty' | 'saving' | 'conflict' | 'error' | 'draft-error';

export interface LocalSessionOptions {
  base: string;
  process: (transform: (current: string) => string) => Promise<unknown>;
  read: () => Promise<string>;
  onDraft: (text: string | null) => void | Promise<void>;
  onStatus: (status: SaveStatus) => void;
}

/** One session per file. All snapshots are immutable strings, never live editor data. */
export class LocalSession {
  private readonly io: LocalSessionOptions;
  private base: string;
  private text: string;
  private pending = false;
  private blocked = false;
  private writing = false;
  private unverified = false;
  private expectedEcho?: string;
  private writeFailed = false;
  private draftFailed = false;
  private state: SaveStatus = 'clean';
  private quiet?: ReturnType<typeof setTimeout>;
  private limit?: ReturnType<typeof setTimeout>;
  private running?: Promise<boolean>;
  private drafts = Promise.resolve();
  private generation = 0;

  constructor(options: LocalSessionOptions) {
    this.io = options;
    this.base = this.text = options.base;
  }

  get dirty() { return this.pending; }
  get status() { return this.state; }

  edit(text: string) {
    if (text === this.text) return;
    this.text = text;
    // A write can reach disk even when its acknowledgment or read-back fails.
    // Undo to the old base still needs verification in that case.
    this.pending = this.blocked || this.writing || this.unverified || text !== this.base;
    this.writeFailed = false;
    this.draft(this.pending ? text : null);
    this.notify();
    if (this.blocked || this.running || !this.pending) {
      this.cancelTimers();
      return;
    }
    clearTimeout(this.quiet);
    const flush = () => { void this.drain(); };
    this.quiet = setTimeout(flush, 750);
    this.limit ??= setTimeout(flush, 4000);
  }

  external(text: string): 'ignore' | 'reload' | 'conflict' {
    if (!this.blocked && text === (this.expectedEcho ?? this.base)) return 'ignore';
    this.invalidate();
    return this.pending ? 'conflict' : 'reload';
  }

  /** Delete, rename or replacement: a new file must get a new validated session. */
  invalidate() {
    this.blocked = true;
    this.cancelTimers();
    this.notify();
  }

  drain(): Promise<boolean> {
    this.cancelTimers();
    return this.running ??= this.flush();
  }

  private cancelTimers() {
    clearTimeout(this.quiet);
    clearTimeout(this.limit);
    this.quiet = this.limit = undefined;
  }

  private notify() {
    const next = this.draftFailed ? 'draft-error'
      : this.blocked && this.pending ? 'conflict'
      : this.writeFailed ? 'error'
      : this.writing ? 'saving'
      : this.pending ? 'dirty' : 'clean';
    if (this.state === next) return;
    this.state = next;
    this.io.onStatus(next);
  }

  private draft(text: string | null) {
    const generation = ++this.generation;
    // Serialize async stores. An obsolete clear must never erase a newer draft.
    this.drafts = this.drafts.then(async () => {
      if (generation !== this.generation) return;
      try {
        await this.io.onDraft(text);
        this.draftFailed = false;
      } catch {
        this.draftFailed = true;
      }
      this.notify();
    });
  }

  private async flush() {
    this.writeFailed = false;
    try {
      for (;;) {
        const drafts = this.drafts;
        await drafts;
        if (drafts !== this.drafts) continue;
        if (this.blocked || this.writeFailed || !this.pending) return !this.pending;

        const snapshot = this.text;
        this.writing = true;
        this.notify();
        try {
          await this.io.process((current) => {
            if (this.blocked || current !== this.base) {
              this.invalidate();
              throw new Error('Файл изменён');
            }
            this.expectedEcho = snapshot;
            this.unverified = true;
            return snapshot;
          });
          if (this.blocked || this.expectedEcho === undefined || await this.io.read() !== snapshot) {
            this.invalidate();
          }
          if (!this.blocked) {
            this.unverified = false;
            this.base = snapshot;
            this.pending = this.text !== snapshot;
            if (!this.pending) this.draft(null);
          }
        } catch {
          this.writeFailed = true;
        } finally {
          this.expectedEcho = undefined;
          this.writing = false;
          this.notify();
        }
      }
    } finally {
      this.running = undefined;
    }
  }
}
