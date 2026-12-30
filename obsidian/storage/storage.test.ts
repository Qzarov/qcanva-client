import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkVaultPath, LocalSession, type SaveStatus } from './index';

describe('desktop vault paths', () => {
  let temp: string;
  let vault: string;

  beforeEach(() => {
    temp = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), '.test-vault-'));
    vault = join(temp, 'vault');
    mkdirSync(vault);
    for (const folder of ['qspace', 'qspace/Q Space', 'QSpace', 'qspace-old', 'Личное', '.obsidian', 'settings', '.trash', 'qspace/.qspace']) {
      mkdirSync(join(vault, folder), { recursive: true });
      writeFileSync(join(vault, folder, 'A.qcanvas'), '{}');
    }
  });

  afterEach(() => rmSync(temp, { recursive: true, force: true }));

  it('treats the whole service root as read-only, including root files, with a segment boundary', () => {
    for (const path of ['qspace/A.qcanvas', 'qspace/Q Space/A.qcanvas', 'QSpace/A.qcanvas']) {
      expect(checkVaultPath(vault, path).managed).toBe(true);
      expect(() => checkVaultPath(vault, path, { localOnly: true })).toThrow();
    }
    expect(checkVaultPath(vault, 'qspace-old/A.qcanvas', { localOnly: true }).managed).toBe(false);
    expect(checkVaultPath(vault, 'Личное/A.qcanvas', { syncDir: 'Личное' }).managed).toBe(true);
  });

  it('refuses to write inside a renamed service root with a .qspace marker', () => {
    mkdirSync(join(vault, 'Личное/.qspace'));
    expect(checkVaultPath(vault, 'Личное/A.qcanvas').managed).toBe(true);
    expect(() => checkVaultPath(vault, 'Личное/B.qcanvas', { forCreate: true })).toThrow();
  });

  it('only allows creation of absent local files under existing directories', () => {
    expect(checkVaultPath(vault, 'Личное/План на май.qcanvas', { forCreate: true })).toEqual({
      managed: false, absolute: join(vault, 'Личное/План на май.qcanvas'),
    });
    for (const path of ['qspace/B.qcanvas', 'Личное/A.qcanvas', 'missing/file.qcanvas', 'Личное/A.qcanvas/file.qcanvas']) {
      expect(() => checkVaultPath(vault, path, { forCreate: true })).toThrow();
    }
    expect(() => checkVaultPath(vault, 'Личное/B.qcanvas')).toThrow();
    expect(() => checkVaultPath(vault, 'Личное')).toThrow();
  });

  it('blocks traversal, absolute paths, metadata, custom configuration and ambiguous separators', () => {
    for (const path of ['', '../test', 'x/../test', './a', '/etc/file', 'a//b', 'C:/x', 'x\\b', 'x\0b', 'qspace./a', 'qspace /a']) {
      expect(() => checkVaultPath(vault, path, { forCreate: true })).toThrow();
    }
    for (const path of ['.obsidian/A.qcanvas', 'settings/A.qcanvas', '.trash/A.qcanvas', 'qspace/.qspace/A.qcanvas']) {
      expect(() => checkVaultPath(vault, path, { configDir: 'settings' })).toThrow();
    }
    expect(() => checkVaultPath('.', 'new.qcanvas', { forCreate: true })).toThrow();
  });

  it('rejects linked files and directories, even when the target is missing or inside the vault', () => {
    const target = join(vault, 'qspace/A.qcanvas');
    symlinkSync(join(vault, 'qspace'), join(vault, 'alias'), 'dir');
    symlinkSync(temp, join(vault, 'outside'), 'dir');
    symlinkSync(vault, join(temp, 'vault-alias'), 'dir');
    symlinkSync(target, join(vault, 'alias.qcanvas'), 'file');
    symlinkSync(join(vault, 'missing'), join(vault, 'broken.qcanvas'), 'file');
    linkSync(target, join(vault, 'hard.qcanvas'));
    for (const path of ['alias/A.qcanvas', 'alias.qcanvas', 'hard.qcanvas']) {
      expect(() => checkVaultPath(vault, path)).toThrow();
    }
    for (const path of ['alias/B.qcanvas', 'outside/B.qcanvas', 'broken.qcanvas']) {
      expect(() => checkVaultPath(vault, path, { forCreate: true })).toThrow();
    }
    expect(() => checkVaultPath(join(temp, 'vault-alias'), 'Личное/A.qcanvas')).toThrow();
  });
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

function open() {
  const disk = {
    text: 'base', writes: [] as string[], drafts: [] as (string | null)[], events: [] as SaveStatus[],
    beforeProcess: async () => {}, afterWrite: async () => {},
    read: async (): Promise<string> => disk.text,
    saveDraft: (text: string | null): Promise<void> | void => { disk.drafts.push(text); },
  };
  const session = new LocalSession({
    base: disk.text,
    process: async (transform) => {
      await disk.beforeProcess();
      disk.text = transform(disk.text);
      disk.writes.push(disk.text);
      await disk.afterWrite();
    },
    read: () => disk.read(),
    onDraft: (text) => disk.saveDraft(text),
    onStatus: (status) => { disk.events.push(status); },
  });
  return { disk, session };
}

describe('local document session', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('does not save on load, identical input, undo or clean external reload', async () => {
    const { disk, session } = open();
    session.edit('base');
    expect(await session.drain()).toBe(true);
    expect(disk.drafts).toEqual([]);
    session.edit('temporary');
    session.edit('base');
    expect(await session.drain()).toBe(true);
    expect(disk.drafts.at(-1)).toBeNull();
    expect(session.external('base')).toBe('ignore');
    expect(session.external('external')).toBe('reload');
    expect(await session.drain()).toBe(true);
    expect(disk.writes).toEqual([]);
  });

  it('saves after 750 ms of quiet, or 4 seconds of continuous changes', async () => {
    const { disk, session } = open();
    session.edit('one');
    await vi.advanceTimersByTimeAsync(749);
    expect(disk.writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(disk.writes).toEqual(['one']);
    for (let n = 0; n < 8; n++) {
      session.edit(String(n));
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(disk.writes).toEqual(['one', '7']);
    expect(session.status).toBe('clean');
  });

  it('serializes drain calls and saves newer changes before confirming clean', async () => {
    const { disk, session } = open();
    const gate = deferred();
    const writing = deferred();
    disk.afterWrite = async () => { writing.resolve(); await gate.promise; };
    session.edit('first');
    const first = session.drain();
    await writing.promise;
    expect(session.external('first')).toBe('ignore');
    session.edit('second');
    const second = session.drain();
    expect(disk.writes).toEqual(['first']);
    gate.resolve();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(disk.writes).toEqual(['first', 'second']);
    expect(disk.drafts.slice(-2)).toEqual(['second', null]);
    expect(disk.events.filter((event) => event === 'clean')).toHaveLength(1);
    expect(session.dirty).toBe(false);
  });

  it('preserves undo back to the original while the first write is still in progress', async () => {
    const { disk, session } = open();
    disk.afterWrite = async () => { if (disk.text === 'first') session.edit('base'); };
    session.edit('first');
    expect(await session.drain()).toBe(true);
    expect(disk.writes).toEqual(['first', 'base']);
  });

  it('uses exact CAS and keeps the latest local draft on a mismatch', async () => {
    const { disk, session } = open();
    session.edit('mine');
    disk.text = 'base\n';
    expect(await session.drain()).toBe(false);
    expect(session.status).toBe('conflict');
    session.edit('mine too');
    expect(await session.drain()).toBe(false);
    expect(disk.text).toBe('base\n');
    expect(disk.writes).toEqual([]);
    expect(disk.drafts.at(-1)).toBe('mine too');
  });

  it('stops queued work on external edits or invalidation before the process callback', async () => {
    const { disk, session } = open();
    session.edit('mine');
    disk.beforeProcess = async () => session.invalidate();
    expect(await session.drain()).toBe(false);
    expect(disk.writes).toEqual([]);
    expect(disk.drafts.at(-1)).toBe('mine');
    const second = open();
    second.session.edit('draft');
    expect(second.session.external('other')).toBe('conflict');
    await vi.advanceTimersByTimeAsync(5000);
    expect(second.disk.writes).toEqual([]);
    expect(second.disk.drafts.at(-1)).toBe('draft');
  });

  it('does not count an external write during verification as saved', async () => {
    const { disk, session } = open();
    session.edit('mine');
    disk.afterWrite = async () => { disk.text = 'newer'; };
    expect(await session.drain()).toBe(false);
    expect(session.status).toBe('conflict');
    expect(disk.drafts.at(-1)).toBe('mine');
    expect(session.dirty).toBe(true);
  });

  it('reports read or write failure and never drops the draft', async () => {
    for (const step of ['beforeProcess', 'read'] as const) {
      const { disk, session } = open();
      disk[step] = async () => { throw new Error('disk error'); };
      session.edit('mine');
      expect(await session.drain()).toBe(false);
      expect(session.status).toBe('error');
      expect(disk.drafts.at(-1)).toBe('mine');
      expect(session.dirty).toBe(true);
    }
  });

  it('reports a failed draft independently of write errors', async () => {
    const { disk, session } = open();
    disk.saveDraft = () => { throw new Error('quota'); };
    disk.beforeProcess = async () => { throw new Error('disk error'); };
    session.edit('mine');
    expect(await session.drain()).toBe(false);
    expect(session.status).toBe('draft-error');
    expect(session.dirty).toBe(true);
  });

  it('keeps undo to an old base when the previous write could not be verified', async () => {
    const { disk, session } = open();
    disk.read = async () => { throw new Error('read failed'); };
    session.edit('first');
    expect(await session.drain()).toBe(false);
    expect(disk.text).toBe('first');
    session.edit('base');
    expect(session.dirty).toBe(true);
    expect(await session.drain()).toBe(false);
    expect(disk.drafts.at(-1)).toBe('base');
    expect(disk.writes).toEqual(['first']);
  });

  it('blocks late edits in the retired session after requesting a clean reload', async () => {
    const { disk, session } = open();
    expect(session.external('new')).toBe('reload');
    session.edit('late');
    expect(await session.drain()).toBe(false);
    expect(disk.writes).toEqual([]);
    expect(disk.drafts.at(-1)).toBe('late');
  });

  it('does not treat an old generation as its own echo while verifying the next write', async () => {
    const { disk, session } = open();
    session.edit('one');
    expect(await session.drain()).toBe(true);
    disk.afterWrite = async () => { session.external('one'); };
    session.edit('two');
    expect(await session.drain()).toBe(false);
    expect(session.status).toBe('conflict');
    expect(disk.drafts.at(-1)).toBe('two');
  });

  it('waits for asynchronous drafts in order, without clearing a newer edit on conflict', async () => {
    const { disk, session } = open();
    const gate = deferred();
    const writing = deferred();
    disk.saveDraft = async (text) => {
      if (text === 'first') { writing.resolve(); await gate.promise; }
      disk.drafts.push(text);
    };
    session.edit('first');
    await writing.promise;
    session.edit('second');
    session.invalidate();
    const drain = session.drain();
    gate.resolve();
    expect(await drain).toBe(false);
    expect(disk.drafts).toEqual(['first', 'second']);
  });
});
