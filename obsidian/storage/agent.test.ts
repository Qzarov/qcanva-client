// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkVaultPath } from './path';
import { Agent, agentStatus, trustedBinary } from './agent';

let base: string;
let vault: string;
let root: string;
const node = 'desktop-1';
const id = '11111111-2222-3333-4444-555555555555';
const info = () => ({
  ok: true,
  configured: true,
  signed_in: true,
  running: true,
  root,
  node_id: node,
  hub_url: 'http://127.0.0.1:3429',
  socket: join(base, 'control-' + node + '.sock'),
});
const status = () => ({ ok: true, service_running: true, node_id: node, root, protocol: 1, paused: false });
const file = () => join(root, 'Дни', 'A.qcanvas');
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'obs-q-'));
  vault = join(base, 'vault');
  root = join(vault, 'Маршруты');
  mkdirSync(join(root, 'Дни'), { recursive: true });
  writeFileSync(file(), '{}');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('agent boundary', () => {
  it('protects configured directories without a marker while signed out or stopped', async () => {
    const agent = new Agent(async () => ({ ...info(), running: false, signed_in: false }));
    await agent.refresh(vault);
    const options = { agentRoots: agent.roots };
    expect(checkVaultPath(vault, 'Маршруты/Дни/A.qcanvas', options).managed).toBe(true);
    expect(() => checkVaultPath(vault, 'Маршруты/Дни/A.qcanvas', { ...options, localOnly: true })).toThrow();
    expect(() => checkVaultPath(root, 'B.qcanvas', { ...options, forCreate: true })).toThrow();
    expect(() => checkVaultPath(join(root, 'Дни'), 'B.qcanvas', { ...options, forCreate: true })).toThrow();
    expect(checkVaultPath(vault, 'Маршруты-дубль.qcanvas', { ...options, forCreate: true }).managed).toBe(
      false,
    );
    expect((await agent.report(vault, file(), id))?.label).toContain('вход');
  });
  it('protects a vault nested below a marker with the service absent', () => {
    mkdirSync(join(root, '.qspace'));
    expect(() => checkVaultPath(join(root, 'Дни'), 'B.qcanvas', { forCreate: true })).toThrow();
  });
  it('keeps a stopped profile separate from the connected state', async () => {
    let calls = 0;
    const agent = new Agent(
      async () => ({ ...info(), running: false }),
      async () => {
        calls++;
        return status();
      },
    );
    expect(await agent.report(vault, file(), id)).toEqual({ label: 'Нет подключения к службе Q Space' });
    expect(calls).toBe(0);
    expect(agent.roots.has(root)).toBe(true);
  });
  it('retains protection after loss of the CLI, but clears live status and links', async () => {
    let valid = true;
    const agent = new Agent(
      async () => (valid ? info() : undefined),
      async () => status(),
    );
    const first = await agent.report(vault, file(), id);
    expect(first?.label).toContain('работает');
    expect(first?.url).toBe('http://127.0.0.1:3429/canvas/' + id);
    valid = false;
    expect((await agent.report(vault, file(), id))?.url).toBeUndefined();
    expect(agent.roots.has(root)).toBe(true);
  });
  it('never takes a host or a command from vault files and does not use unrelated profiles', async () => {
    let details = info();
    const agent = new Agent(
      async () => details,
      async () => status(),
    );
    expect(await agent.report(vault, join(vault, 'Маршруты-old', 'A.qcanvas'), id)).toBeUndefined();
    expect((await agent.report(vault, file(), '../other'))?.url).toBeUndefined();
    for (const hub_url of ['file:///x', 'https://u:p@host', 'https://host/api?k=1', 'http://otherhost']) {
      details = { ...info(), hub_url };
      expect((await agent.report(vault, file(), id))?.url).toBeUndefined();
    }
  });
  it('does not execute a program in the vault, via PATH or through a symlink', () => {
    const bad = join(vault, 'qspace-agent');
    writeFileSync(bad, '', { mode: 0o700 });
    const alias = join(base, 'qspace-agent');
    symlinkSync(bad, alias);
    for (const path of [bad, alias, 'qspace-agent', './qspace-agent'])
      expect(trustedBinary(path, vault)).toBeUndefined();
  });
  it('ignores unsigned status from another node, root or protocol', async () => {
    for (const value of [
      { ...status(), node_id: 'x' },
      { ...status(), root: vault },
      { ...status(), protocol: 2 },
      { ok: false },
      null,
    ]) {
      const agent = new Agent(
        async () => info(),
        async () => value,
      );
      const report = await agent.report(vault, file(), id);
      expect(report?.label).toContain('недоступ');
      expect(report?.url).toBeUndefined();
    }
  });
  it('distinguishes pauses, pending transfers and held parents without implying delivery', () => {
    const label = (extra: object) => agentStatus({ ...status(), ...extra }, 'Дни/A.qcanvas');
    expect(label({ paused: true })).toMatch(/пауз/);
    expect(label({ pending_download_paths: ['Дни/A.qcanvas'] })).toMatch(/загруз/);
    expect(label({ held: [{ path: 'Дни', kind: 'folder' }] })).toMatch(/останов/);
    expect(label({ held: [{ path: 'Д' }] })).toContain('работает');
    expect(label({ last_cycle: { offline: true } })).toContain('связи');
    expect(label({ queue: 0 })).not.toMatch(/синхронизирован|доставлен/i);
  });
  it('does not mistake a paused or removed subscription for a healthy folder', async () => {
    const report = (sub: object) =>
      new Agent(
        async () => info(),
        async () => ({
          ...status(),
          subscriptions: [{ path: 'Дни', state: 'active', ...sub }],
        }),
      ).report(vault, file(), id);
    expect((await report({ paused: 'user' }))?.label).toContain('паузе');
    expect((await report({ state: 'gone' }))?.url).toBeUndefined();
    expect((await report({ state: 'unknown' }))?.url).toBeUndefined();
    expect((await report({ path: '', state: 'gone' }))?.label).toContain('работает');
    expect((await report({ path: 'Д', state: 'gone' }))?.label).toContain('работает');
  });
  it('sends one read-only status request and handles a split response on a private socket', async () => {
    if (process.platform !== 'linux') return;
    const socket = info().socket;
    const seen: string[] = [];
    const server = createServer((peer) =>
      peer.once('data', (data) => {
        seen.push(String(data));
        const body = JSON.stringify(status());
        peer.write(body.slice(0, 8));
        setImmediate(() => peer.end(body.slice(8) + '\n'));
      }),
    );
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(socket, resolve));
    try {
      chmodSync(socket, 0o600);
      const agent = new Agent(async () => info());
      expect((await agent.report(vault, file(), id))?.label).toContain('работает');
      chmodSync(socket, 0o666);
      expect((await agent.report(vault, file(), id))?.label).toContain('недоступ');
      expect(seen).toEqual(['{"cmd":"status"}\n']);
    } finally {
      server.close();
    }
  });
});
