import { execFile } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { readHeldFolders } from '../../src/desktop/heldFolders';
import type { AgentStatusPayload } from '../../src/desktop/types';
import { buildResourcePath } from '../../src/navigation/resourceUrls';
import { record } from '../codec/json';
import { inside } from './path';

// Only the desktop host can do discovery. No PATH search, vault settings, shell or service startup.
export function trustedBinary(candidate: string, vault: string) {
  if (!isAbsolute(candidate) || basename(candidate) !== 'qspace-agent') return;
  try {
    const resolved = realpathSync.native(candidate);
    const entry = lstatSync(resolved);
    if (
      inside(vault, resolved) ||
      inside(vault, candidate) ||
      !entry.isFile() ||
      !(entry.mode & 0o111) ||
      entry.mode & 0o022 ||
      (entry.uid !== 0 && entry.uid !== userInfo().uid)
    )
      return;
    return resolved;
  } catch {
    return;
  }
}

async function discover(vault: string): Promise<unknown> {
  if (process.platform !== 'linux') return;
  const override = process.env.QSPACE_AGENT_BIN;
  const paths = override
    ? [override]
    : [join(homedir(), '.local/bin/qspace-agent'), '/usr/local/bin/qspace-agent', '/usr/bin/qspace-agent'];
  const binary = paths.map((path) => trustedBinary(path, vault)).find(Boolean);
  if (!binary) return;
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin' };
  for (const key of [
    'HOME',
    'XDG_RUNTIME_DIR',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
    'XDG_STATE_HOME',
    'QSPACE_CONFIG_DIR',
    'QSPACE_AGENT_CONFIG',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return new Promise((resolve) => {
    execFile(
      binary,
      ['info', '--json'],
      { cwd: '/', env, timeout: 2000, maxBuffer: 65536 },
      (err, stdout) => {
        if (err) return resolve(undefined);
        try {
          resolve(JSON.parse(stdout));
        } catch {
          resolve(undefined);
        }
      },
    );
  });
}

function directory(path: unknown) {
  if (typeof path !== 'string' || !isAbsolute(path)) return;
  try {
    const resolved = realpathSync.native(path);
    if (lstatSync(resolved).isDirectory()) return resolved;
  } catch {
    return;
  }
}

// Read a single protocol-v1 reply. The control channel is never passed to the editor.
async function readStatus(path: string, node: string): Promise<unknown> {
  if (!isAbsolute(path) || basename(path) !== 'control-' + node + '.sock' || Buffer.byteLength(path) > 107)
    return;
  const dir = lstatSync(dirname(path));
  const stat = lstatSync(path);
  const uid = userInfo().uid;
  if (
    !dir.isDirectory() ||
    !stat.isSocket() ||
    dir.uid !== uid ||
    stat.uid !== uid ||
    dir.mode & 0o077 ||
    stat.mode & 0o077
  )
    return;
  return new Promise((resolve) => {
    const socket = createConnection({ path });
    const chunks: Buffer[] = [];
    let size = 0;
    const deadline = setTimeout(() => finish(), 1500);
    function finish(value?: unknown) {
      clearTimeout(deadline);
      socket.destroy();
      resolve(value);
    }
    socket.once('connect', () => socket.write('{"cmd":"status"}\n'));
    socket.once('error', () => finish());
    socket.once('end', () => finish());
    socket.on('data', (data: Buffer) => {
      const end = data.indexOf(10);
      const part = end < 0 ? data : data.subarray(0, end);
      size += part.length;
      if (size > 1024 * 1024) return finish();
      chunks.push(part);
      if (end >= 0) {
        try {
          finish(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          finish();
        }
      }
    });
  });
}

function subscriptionIssue(status: AgentStatusPayload, path: string) {
  if (!Array.isArray(status.subscriptions)) return;
  const matches = status.subscriptions.filter(
    (item: unknown) =>
      record(item) && typeof item.path === 'string' && item.path && path.startsWith(item.path + '/'),
  );
  if (matches.some((item) => item.state !== 'active')) return 'Подключённая папка недоступна';
  if (matches.some((item) => item.paused || item.pause)) return 'Синхронизация папки на паузе';
}

export function agentStatus(status: AgentStatusPayload, path: string) {
  const issue = subscriptionIssue(status, path);
  if (issue) return issue;
  const covers = (prefix: string) => prefix && (prefix === path || path.startsWith(prefix + '/'));
  if (readHeldFolders(status).some((item) => covers(item.path))) return 'Передача остановлена правилом папки';
  if (
    Array.isArray(status.refused) &&
    status.refused.some((item: unknown) => record(item) && typeof item.path === 'string' && covers(item.path))
  )
    return 'Служба отклонила изменение';
  if (status.paused) return 'Синхронизация на паузе';
  if (status.offline || status.last_cycle?.offline) return 'Нет связи с хабом';
  if (Array.isArray(status.unstable_paths) && status.unstable_paths.includes(path))
    return 'Служба ждёт завершения записи';
  if (Array.isArray(status.pending_download_paths) && status.pending_download_paths.includes(path))
    return 'Файл в очереди на загрузку';
  if (status.last_error || status.last_cycle?.failed) return 'В службе есть ошибки';
  return 'Служба Q Space работает';
}

function webLink(hub: unknown, id?: string) {
  if (typeof hub !== 'string' || !id || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) return;
  let url: URL;
  try {
    url = new URL(hub);
  } catch {
    return;
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return;
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    return;
  return url.origin + buildResourcePath('canvas', id);
}

interface Report {
  label: string;
  url?: string;
}

// Keep a previously recognized directory protected across sign-out and CLI failures.
// No account fields, status responses or paths are written to the vault or to plugin storage.
export class Agent {
  readonly roots = new Set<string>();
  private loading?: Promise<unknown>;
  constructor(
    private query = discover,
    private status = readStatus,
  ) {}

  async refresh(vault: string) {
    const base = directory(vault);
    if (!base) return;
    this.loading ??= this.query(base)
      .catch(() => undefined)
      .finally(() => {
        this.loading = undefined;
      });
    const info = await this.loading;
    if (!record(info) || info.ok !== true || info.configured !== true) return;
    const root = directory(info.root);
    if (!root || !(inside(base, root) || inside(root, base))) return;
    this.roots.add(root);
    return {
      root,
      signedIn: info.signed_in === true,
      running: info.running === true,
      socket: info.socket,
      node: info.node_id,
      hub: info.hub_url,
    };
  }

  async report(vault: string, file: string, id?: string): Promise<Report | undefined> {
    const info = await this.refresh(vault);
    if (!info || !inside(info.root, file)) return;
    if (!info.signedIn) return { label: 'Требуется вход в Q Space' };
    if (!info.running) return { label: 'Нет подключения к службе Q Space' };
    const unavailable = { label: 'Состояние службы недоступно' };
    const { socket, node, root } = info;
    if (typeof node !== 'string' || !node || typeof socket !== 'string') return unavailable;
    const reply = await this.status(socket, node).catch(() => undefined);
    if (
      !record(reply) ||
      reply.ok !== true ||
      reply.protocol !== 1 ||
      reply.service_running !== true ||
      reply.node_id !== node ||
      directory(reply.root) !== root
    )
      return unavailable;
    const path = relative(root, file);
    const label = agentStatus(reply, path);
    return { label, url: subscriptionIssue(reply, path) ? undefined : webLink(info.hub, id) };
  }
}
