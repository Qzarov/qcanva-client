import { driveApi } from '../api/drive';
import type { MessageKey } from '../composables/useI18n';
import { formatFiles } from '../utils/deviceStatus';

/** Raw ids of folders connected to Yandex Disk; null when the hub did not say: nothing is assumed then. */
export type YandexFolders = ReadonlySet<string> | null;

const TIMEOUT_MS = 3_000;
const ANSWER_TIMEOUT_MS = 10_000;

export function readYandexFolders(): Promise<YandexFolders> {
  const asked = (async (): Promise<YandexFolders> => {
    try {
      const { mounts } = await driveApi.listExternalMounts();
      return new Set(mounts.filter((m) => m.provider === 'yandex').map((m) => m.folderId));
    } catch {
      return null;
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TIMEOUT_MS); });
  return Promise.race([asked, limit]).finally(() => clearTimeout(timer));
}

interface Counted {
  folderId: string | null;
  parentId?: string | null;
  files: number;
  onHubFiles: number;
  unsafeFiles: number;
  belowRequiredFiles?: number;
  noDeviceFiles?: number;
  externalProvider?: string | null;
  effectiveHubRule?: { mode?: string } | null;
  yandexUnconfirmedFiles?: number;
  devices?: readonly { nodeId: string; onlyHereFiles?: number; yandexUnconfirmedFiles?: number }[];
}

/** The hub sends the numbers: its own counts then already leave out what Yandex holds. */
export function hubTellsYandex(folders: ReadonlyArray<{ yandexUnconfirmedFiles?: number }>): boolean {
  return folders.some((f) => typeof f.yandexUnconfirmedFiles === 'number');
}

/** Connected folders as the rows themselves name them (a hub with the numbers). */
export function yandexRowIds(folders: ReadonlyArray<{ folderId: string | null; externalProvider?: string | null }>): Set<string> {
  return new Set(folders.flatMap((f) => (f.folderId !== null && f.externalProvider === 'yandex' ? [f.folderId] : [])));
}

/** The share of a map row that lies on Yandex Disk. */
export interface YandexPart {
  /** The folder is a connected one or lies under it; false: it only holds such folders. */
  inside: boolean;
  files: number;
  onHubFiles: number;
  unsafeFiles: number;
  belowRequiredFiles: number;
  noDeviceFiles: number;
  onlyHere: Map<string, number>;
}

const empty = (inside: boolean): YandexPart => ({
  inside, files: 0, onHubFiles: 0, unsafeFiles: 0, belowRequiredFiles: 0, noDeviceFiles: 0, onlyHere: new Map(),
});

function add(part: YandexPart, row: Counted): void {
  part.files += row.files;
  part.onHubFiles += row.onHubFiles;
  part.unsafeFiles += row.unsafeFiles;
  part.belowRequiredFiles += row.belowRequiredFiles ?? 0;
  part.noDeviceFiles += row.noDeviceFiles ?? 0;
  for (const d of row.devices ?? []) part.onlyHere.set(d.nodeId, (part.onlyHere.get(d.nodeId) ?? 0) + (d.onlyHereFiles ?? 0));
}

/**
 * Parts by folder id. Rows count their whole subtree, so a connected folder is added to each folder above it
 * once; folders below it are inside and add nothing. A connected folder the map does not list (no nested rows,
 * a cut map) is not found: its files stay counted as before.
 */
export function yandexParts(folders: readonly Counted[], ids: YandexFolders): Map<string, YandexPart> {
  const parts = new Map<string, YandexPart>();
  if (!ids || ids.size === 0) return parts;
  const byId = new Map<string, Counted>();
  for (const f of folders) if (f.folderId !== null) byId.set(f.folderId, f);
  /** The folders above, nearest first; a parent loop ends the walk. */
  const above = (id: string): Counted[] => {
    const out: Counted[] = [];
    const seen = new Set([id]);
    let cur = byId.get(id)?.parentId;
    while (cur && !seen.has(cur) && byId.has(cur)) {
      seen.add(cur);
      out.push(byId.get(cur)!);
      cur = byId.get(cur)!.parentId;
    }
    return out;
  };
  for (const [id, f] of byId) {
    const chain = above(id);
    const underOne = chain.some((a) => ids.has(a.folderId!));
    if (!underOne && !ids.has(id)) continue;
    const own = empty(true);
    add(own, f);
    parts.set(id, own);
    if (underOne) continue;
    for (const a of chain) {
      const part = parts.get(a.folderId!) ?? empty(false);
      add(part, f);
      parts.set(a.folderId!, part);
    }
  }
  return parts;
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
  /** The part of `overlap` that lies under «не на Q Hub». */
  overlapRuled: number;
}

const nothing = (): YandexOnDevice => ({ notes: [], overlap: 0, overlapRuled: 0 });

/**
 * What one device holds of the connected folders. With the hub's numbers: what has not reached Yandex, by
 * connected folder, and by the outer folder for files moved out of one. Without them: what the hub calls
 * «only here» in the connected folders, as not checked.
 */
export function yandexOnDevice(
  folders: ReadonlyArray<Counted & { name?: string | null }>,
  ids: YandexFolders,
  nodeId: string,
): YandexOnDevice {
  const out = nothing();
  const known = hubTellsYandex(folders);
  const parts = yandexParts(folders, known ? yandexRowIds(folders) : ids);
  const device = (f: Counted) => f.devices?.find((d) => d.nodeId === nodeId);
  const onlyHere = (f: Counted) => device(f)?.onlyHereFiles ?? 0;
  const unsent = (f: Counted) => device(f)?.yandexUnconfirmedFiles ?? 0;
  const count = (f: Counted, files: number, here: number) => {
    const take = Math.max(0, Math.min(here, files));
    out.overlap += take;
    if (f.effectiveHubRule?.mode === 'device_only') out.overlapRuled += take;
  };
  const byId = new Map(folders.flatMap((f) => (f.folderId !== null ? [[f.folderId, f] as const] : [])));
  const top = (f: Counted): Counted => {
    const seen = new Set<string>();
    let cur = f;
    while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.parentId)) {
      seen.add(cur.parentId);
      cur = byId.get(cur.parentId)!;
    }
    return cur;
  };
  /** What the connected folders under a top folder have already taken of its numbers. */
  const taken = new Map<Counted, { files: number; here: number }>();
  const roots = folders.filter((f) => f.folderId !== null && parts.get(f.folderId)?.inside
    && !(f.parentId && parts.get(f.parentId)?.inside));
  for (const f of roots) {
    const files = known ? unsent(f) : onlyHere(f);
    if (files > 0) out.notes.push(known ? { name: f.name ?? '', files, unsent: true } : { name: f.name ?? '', files });
    count(f, files, onlyHere(f));
    const above = top(f);
    const sum = taken.get(above) ?? { files: 0, here: 0 };
    taken.set(above, { files: sum.files + files, here: sum.here + onlyHere(f) });
  }
  if (!known) return out;
  for (const f of folders) {
    if (f.parentId || roots.includes(f)) continue;
    const sum = taken.get(f) ?? { files: 0, here: 0 };
    const files = unsent(f) - sum.files;
    if (files <= 0) continue;
    out.notes.push({ name: f.folderId === null ? null : f.name ?? '', files, unsent: true });
    count(f, files, onlyHere(f) - sum.here);
  }
  return out;
}

/** Without a map: the summary's number for the device, or «not checked» when there are connected folders. */
export function yandexFromSummary(
  safety: { yandexDevices?: ReadonlyArray<{ nodeId: string; yandexUnconfirmedFiles: number }> } | null,
  ids: YandexFolders,
  nodeId: string,
): YandexOnDevice {
  if (safety?.yandexDevices) {
    const files = safety.yandexDevices.find((d) => d.nodeId === nodeId)?.yandexUnconfirmedFiles ?? 0;
    return files > 0 ? { notes: [{ name: null, files, unsent: true }], overlap: files, overlapRuled: files } : nothing();
  }
  return ids?.size ? { ...nothing(), notes: [{ name: null, files: null }] } : nothing();
}

/** The same, asked from the hub; for a screen that has no map of its own. Ends within 10 s. */
export async function readYandexOnDevice(nodeId: string): Promise<YandexOnDevice> {
  const asked = readYandexFolders().then(async (ids) => {
    // No connected folders: nothing to name, and the screen does not wait for the map.
    if (ids && ids.size === 0) return nothing();
    try {
      return yandexOnDevice((await driveApi.getStorageMap()).folders ?? [], ids, nodeId);
    } catch {
      let safety = null;
      try { safety = await driveApi.getSafety(); } catch { /* not known */ }
      return yandexFromSummary(safety, ids, nodeId);
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<YandexOnDevice>((resolve) => {
    timer = setTimeout(() => resolve({ ...nothing(), notes: [{ name: null, files: null }] }), ANSWER_TIMEOUT_MS);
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
