import { createHash } from 'node:crypto';
import { record } from '../codec/json';

export type Snapshot = { path: string; id: string; hash: string; revision?: string };
export type Pair = { source: Snapshot; target: Snapshot };
type Profile = {
  load(key: string): unknown;
  save(key: string, value: Pair): void;
  identity(path: string): string | undefined;
};

export function digest(data: string | Uint8Array) {
  return createHash('sha256').update(data).digest('hex');
}

function opposite(a: string, b: string) {
  return (/\.canvas$/i.test(a) && /\.qcanvas$/i.test(b)) || (/\.qcanvas$/i.test(a) && /\.canvas$/i.test(b));
}
function stamp(value: unknown): value is Snapshot {
  return (
    record(value) &&
    typeof value.path === 'string' &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.hash === 'string' &&
    /^[a-f0-9]{64}$/.test(value.hash) &&
    (value.revision === undefined ||
      (typeof value.revision === 'string' && /^[a-f0-9]{64}$/.test(value.revision)))
  );
}
function sameFile(left: Snapshot, right: Snapshot) {
  return left.path === right.path && left.id === right.id;
}
export function sameSnapshot(left: Snapshot, right: Snapshot) {
  return sameFile(left, right) && left.hash === right.hash;
}
const key = (path: string) => 'qspace-canvas:pair:1:' + digest(path);

// App.loadLocalStorage is vault-specific. Both directions must agree, even after
// a profile storage error, file replacement or a second conversion.
export class CanvasPairs {
  constructor(private profile: Profile) {}
  private matches(a: Snapshot, b: Snapshot) {
    return (
      opposite(a.path, b.path) &&
      a.id !== b.id &&
      this.profile.identity(a.path) === a.id &&
      this.profile.identity(b.path) === b.id
    );
  }
  remember(source: Snapshot, target: Snapshot) {
    if (!this.matches(source, target)) throw Error('Файл заменён. Связь между холстами не создана.');
    this.profile.save(key(source.path), { source, target });
    this.profile.save(key(target.path), { source: target, target: source });
  }
  private stored(path: string): Pair | undefined {
    const pair = this.profile.load(key(path));
    if (!record(pair) || !stamp(pair.source) || !stamp(pair.target) || pair.source.path !== path) return;
    const { source, target } = pair;
    const other = this.profile.load(key(target.path));
    if (
      !record(other) ||
      !stamp(other.target) ||
      !stamp(other.source) ||
      !sameSnapshot(other.source, target) ||
      !sameSnapshot(other.target, source)
    )
      return;
    return { source, target };
  }
  renamed(oldPath: string, path: string) {
    const folder = (name: string) => name.slice(0, name.lastIndexOf('/') + 1);
    if (folder(oldPath) !== folder(path)) return;
    const pair = this.stored(oldPath);
    if (!pair) return;
    const source = { ...pair.source, path };
    if (this.matches(source, pair.target)) this.remember(source, pair.target);
  }
  find(path: string): Pair | undefined {
    const pair = this.stored(path);
    if (pair && this.matches(pair.source, pair.target)) return pair;
  }
}

export function updateState(pair: Pair, source: Snapshot, target: Snapshot) {
  if (!sameFile(pair.source, source) || !sameFile(pair.target, target))
    throw Error('Холст заменён или перемещён. Откройте меню заново.');
  const changed = (a: Snapshot, b: Snapshot) =>
    a.hash !== b.hash && (!a.revision || a.revision !== b.revision);
  const a = changed(pair.source, source),
    b = changed(pair.target, target);
  return a && b ? 'conflict' : a ? 'source' : b ? 'target' : 'unchanged';
}

export async function freeName(
  path: string,
  purpose: 'pair' | 'local' | 'backup' | 'export',
  taken: (candidate: string) => Promise<boolean>,
) {
  const match = /^(.*\/)?([^/]+)\.(q?canvas)$/i.exec(path);
  if (!match) throw Error('Выберите файл .canvas или .qcanvas.');
  const [, folder, name, ext] = match;
  const suffix = { pair: '', local: ' — копия', backup: ' — резервная копия', export: ' — экспорт' }[purpose];
  const base = (purpose === 'local' || purpose === 'export' ? '' : (folder ?? '')) + name + suffix;
  const target = purpose === 'backup' ? ext : ext!.toLowerCase() === 'canvas' ? 'qcanvas' : 'canvas';
  for (let i = 1; i <= 999; i++) {
    const candidate = base + (i === 1 ? '' : ' ' + i) + '.' + target;
    if (!(await taken(candidate))) return candidate;
  }
  throw Error('Не удалось подобрать свободное имя для копии.');
}
