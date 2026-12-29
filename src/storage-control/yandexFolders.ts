import { driveApi } from '../api/drive';

/** Raw ids of folders connected to Yandex Disk; null when the hub did not say: nothing is assumed then. */
export type YandexFolders = ReadonlySet<string> | null;

const TIMEOUT_MS = 3_000;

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
  devices?: readonly { nodeId: string; onlyHereFiles?: number }[];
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
