import { driveApi } from '../api/drive';
import type { MessageKey } from '../composables/useI18n';
import { formatFiles } from '../utils/deviceStatus';

/** Raw ids of folders connected to Yandex Disk; null when the hub did not say: nothing is assumed then. */
export type YandexFolders = ReadonlySet<string> | null;

const TIMEOUT_MS = 3_000;
const ANSWER_TIMEOUT_MS = 10_000;

export interface YandexMounts {
  /** Folders connected to Yandex Disk. */
  ids: ReadonlySet<string>;
  /** Those connected for reading only: nothing changed in them goes to Yandex. */
  readOnly: ReadonlySet<string>;
}

/** The connected folders; null when the hub did not say within 3 s. */
export function readYandexMounts(): Promise<YandexMounts | null> {
  const asked = (async (): Promise<YandexMounts | null> => {
    try {
      const mounts = (await driveApi.listExternalMounts()).mounts.filter((m) => m.provider === 'yandex');
      return {
        ids: new Set(mounts.map((m) => m.folderId)),
        readOnly: new Set(mounts.filter((m) => m.syncMode === 'read_only').map((m) => m.folderId)),
      };
    } catch {
      return null;
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TIMEOUT_MS); });
  return Promise.race([asked, limit]).finally(() => clearTimeout(timer));
}

export function readYandexFolders(): Promise<YandexFolders> {
  return readYandexMounts().then((m) => m?.ids ?? null);
}

interface Counted {
  folderId: string | null;
  parentId?: string | null;
  files: number;
  onHubFiles: number;
  externalProvider?: string | null;
  effectiveHubRule?: { mode?: string } | null;
  yandexUnconfirmedFiles?: number;
  yandexUnconfirmedBytes?: number;
  devices?: readonly { nodeId: string; onlyHereFiles?: number; yandexUnconfirmedFiles?: number; yandexUnconfirmedBytes?: number }[];
}

/** The hub sends the numbers: its own counts then already leave out what Yandex holds. */
export function hubTellsYandex(folders: ReadonlyArray<{ yandexUnconfirmedFiles?: number }>): boolean {
  return folders.some((f) => typeof f.yandexUnconfirmedFiles === 'number');
}

/** Connected folders as the rows themselves name them (a hub with the numbers). */
export function yandexRowIds(folders: ReadonlyArray<{ folderId: string | null; externalProvider?: string | null }>): Set<string> {
  return new Set(folders.flatMap((f) => (f.folderId !== null && f.externalProvider === 'yandex' ? [f.folderId] : [])));
}

/** «Не на Q Hub» is in force: the only folders where Yandex Disk changes what is said. */
const ruled = (f: Counted): boolean => f.effectiveHubRule?.mode === 'device_only';

/** The folders above, nearest first; a parent loop ends the walk. */
function ancestors<T extends Counted>(byId: ReadonlyMap<string | null, T>, f: T): T[] {
  const out: T[] = [];
  const seen = new Set([f.folderId]);
  let cur = f.parentId;
  while (cur && !seen.has(cur) && byId.has(cur)) {
    seen.add(cur);
    out.push(byId.get(cur)!);
    cur = byId.get(cur)!.parentId;
  }
  return out;
}

const indexed = <T extends Counted>(folders: readonly T[]) =>
  new Map<string | null, T>(folders.flatMap((f) => (f.folderId !== null ? [[f.folderId, f] as const] : [])));

/** A folder's own share of a count that covers its whole subtree. */
function ownCount<T extends Counted>(folders: readonly T[], of: (f: T) => number): (f: T) => number {
  const below = new Map<string, number>();
  for (const f of folders) if (f.parentId) below.set(f.parentId, (below.get(f.parentId) ?? 0) + of(f));
  return (f) => Math.max(0, of(f) - (f.folderId === null ? 0 : below.get(f.folderId) ?? 0));
}

/** The share of a map row that lies on Yandex Disk. */
export interface YandexPart {
  /** The folder is a connected one or lies under it; false: it only holds such folders. */
  inside: boolean;
  files: number;
  onHubFiles: number;
  /** One of those connected folders is for reading only; unset when not known. */
  readOnly?: boolean;
}

/**
 * Parts by folder id. Rows count their whole subtree, so a connected folder is added to each folder above it
 * once; folders below it are inside and add nothing. A connected folder the map does not list (no nested rows,
 * a cut map) is not found.
 */
export function yandexParts(
  folders: readonly Counted[],
  ids: YandexFolders,
  readOnly: ReadonlySet<string> | null = null,
): Map<string, YandexPart> {
  const parts = new Map<string, YandexPart>();
  if (!ids || ids.size === 0) return parts;
  const byId = indexed(folders);
  for (const f of byId.values()) {
    const id = f.folderId!;
    const chain = ancestors(byId, f);
    const underOne = chain.some((a) => ids.has(a.folderId!));
    if (!underOne && !ids.has(id)) continue;
    const forReading = readOnly ? [f, ...chain].some((a) => readOnly.has(a.folderId!)) : undefined;
    parts.set(id, {
      inside: true, files: f.files, onHubFiles: f.onHubFiles,
      ...(forReading !== undefined && { readOnly: forReading }),
    });
    if (underOne) continue;
    for (const a of chain) {
      const part = parts.get(a.folderId!) ?? { inside: false, files: 0, onHubFiles: 0 };
      part.files += f.files;
      part.onHubFiles += f.onHubFiles;
      if (forReading !== undefined) part.readOnly = part.readOnly === true || forReading;
      parts.set(a.folderId!, part);
    }
  }
  return parts;
}

/** What has not reached Yandex under «не на Q Hub», from a hub with the numbers. */
export interface RuledYandex {
  /** Folders the rule is in force for. */
  folderIds: ReadonlySet<string>;
  files: number;
  bytes: number;
  devices: { nodeId: string; files: number; bytes: number }[];
}

export function ruledYandex(folders: readonly Counted[]): RuledYandex {
  const under = folders.filter((f) => f.folderId !== null && ruled(f));
  const total = (of: (f: Counted) => number) => {
    const own = ownCount(folders, of);
    return under.reduce((n, f) => n + own(f), 0);
  };
  const nodes = new Set(under.flatMap((f) => (f.devices ?? []).map((d) => d.nodeId)));
  const on = (f: Counted, nodeId: string) => f.devices?.find((d) => d.nodeId === nodeId);
  return {
    folderIds: new Set(under.map((f) => f.folderId!)),
    files: total((f) => f.yandexUnconfirmedFiles ?? 0),
    bytes: total((f) => f.yandexUnconfirmedBytes ?? 0),
    devices: [...nodes].map((nodeId) => ({
      nodeId,
      files: total((f) => on(f, nodeId)?.yandexUnconfirmedFiles ?? 0),
      bytes: total((f) => on(f, nodeId)?.yandexUnconfirmedBytes ?? 0),
    })).filter((d) => d.files > 0),
  };
}

/** Files of a connected folder named apart from the ordinary counts. */
export interface YandexNote {
  /** Null: the folder is not known. */
  name: string | null;
  files: number | null;
  /** The hub says they have not reached Yandex and Q Hub has no copy; unset: it does not say either way. */
  unsent?: true;
}

export interface YandexOnDevice {
  notes: YandexNote[];
  /** Files of the ordinary «only here» counts that the notes name already. */
  overlap: number;
}

const nothing = (): YandexOnDevice => ({ notes: [], overlap: 0 });
const unchecked = (): YandexOnDevice => ({ notes: [{ name: null, files: null }], overlap: 0 });

/**
 * What one device holds of the connected folders that are under «не на Q Hub»; without the rule nothing is
 * said apart. With the hub's numbers: what has not reached Yandex, by connected folder, and by the outer
 * folder for files moved out of one. Without them: what the hub calls «only here» there, as not checked,
 * and the ordinary counts stay whole.
 */
export function yandexOnDevice(
  folders: ReadonlyArray<Counted & { name?: string | null }>,
  ids: YandexFolders,
  nodeId: string,
): YandexOnDevice {
  const out = nothing();
  const known = hubTellsYandex(folders);
  const connected: ReadonlySet<string> = known ? yandexRowIds(folders) : ids ?? new Set<string>();
  const byId = indexed(folders);
  const device = (f: Counted) => f.devices?.find((d) => d.nodeId === nodeId);
  const here = ownCount(folders, (f) => device(f)?.onlyHereFiles ?? 0);
  const unsent = ownCount(folders, (f) => device(f)?.yandexUnconfirmedFiles ?? 0);
  const notes = new Map<Counted, YandexNote>();
  for (const f of folders) {
    if (!ruled(f)) continue;
    const chain = [f, ...ancestors(byId, f)];
    const root = [...chain].reverse().find((a) => a.folderId !== null && connected.has(a.folderId));
    if (!known && !root) continue;
    const files = known ? unsent(f) : here(f);
    if (files <= 0) continue;
    const named = (root ?? chain[chain.length - 1]!) as Counted & { name?: string | null };
    const note: YandexNote = notes.get(named)
      ?? { name: named.folderId === null ? null : named.name ?? '', files: 0, ...(known && { unsent: true as const }) };
    note.files = (note.files ?? 0) + files;
    notes.set(named, note);
    // Outside a connected folder (files moved out of one) which of the folder's files they are is not known:
    // nothing is taken off the ordinary count, so the dialog names too much rather than too little.
    if (known && root) out.overlap += Math.min(files, here(f));
  }
  out.notes = [...notes.values()];
  return out;
}

/** The list of connected folders, asked only when the map alone cannot tell: a rule and no numbers. */
export function yandexIdsFor(folders: ReadonlyArray<Counted>): Promise<YandexFolders> {
  return !hubTellsYandex(folders) && folders.some(ruled) ? readYandexFolders() : Promise.resolve(null);
}

/**
 * Without a map: the summary's number for the device, or «not checked» when there are connected folders.
 * Which of those files the map would have counted is not known, so none is taken off the ordinary counts.
 */
export function yandexFromSummary(
  safety: { deviceOnlyFiles?: number; yandexDevices?: ReadonlyArray<{ nodeId: string; yandexUnconfirmedFiles: number }> } | null,
  ids: YandexFolders,
  nodeId: string,
): YandexOnDevice {
  // Nothing kept off Q Hub: no rule to speak of.
  if (safety && !safety.deviceOnlyFiles) return nothing();
  if (safety?.yandexDevices) {
    const files = safety.yandexDevices.find((d) => d.nodeId === nodeId)?.yandexUnconfirmedFiles ?? 0;
    return files > 0 ? { notes: [{ name: null, files, unsent: true }], overlap: 0 } : nothing();
  }
  return ids?.size ? unchecked() : nothing();
}

/** The same, asked from the hub; for a screen that has no map of its own. Ends within 10 s. */
export async function readYandexOnDevice(nodeId: string): Promise<YandexOnDevice> {
  const asked = (async (): Promise<YandexOnDevice> => {
    try {
      const folders = (await driveApi.getStorageMap()).folders ?? [];
      return yandexOnDevice(folders, await yandexIdsFor(folders), nodeId);
    } catch {
      let safety = null;
      try { safety = await driveApi.getSafety(); } catch { /* not known */ }
      if (safety && !safety.deviceOnlyFiles) return nothing();
      return yandexFromSummary(safety, safety?.yandexDevices ? null : await readYandexFolders(), nodeId);
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<YandexOnDevice>((resolve) => {
    timer = setTimeout(() => resolve(unchecked()), ANSWER_TIMEOUT_MS);
  });
  return Promise.race([asked, limit]).finally(() => clearTimeout(timer));
}

export function yandexNotesText(
  list: readonly YandexNote[],
  t: (key: MessageKey) => string,
  locale: string,
): string {
  return list
    .map((n) => {
      if (n.files === null) return t('qcYandexUncheckedAny');
      const key: MessageKey = n.unsent
        ? (n.name === null ? 'qcYandexUnsentAny' : 'qcYandexUnsent')
        : (n.name === null ? 'qcYandexUncheckedAny' : 'qcYandexUnchecked');
      return t(key).replace('{name}', () => n.name ?? '').replace('{files}', formatFiles(n.files, locale, t));
    })
    .join(' ');
}
