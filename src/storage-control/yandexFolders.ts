import { driveApi } from '../api/drive';
import type { MessageKey } from '../composables/useI18n';
import { formatFiles } from '../utils/deviceStatus';

/** Raw ids of folders connected to Yandex Disk; null when the hub did not say: nothing is assumed then. */
export type YandexFolders = ReadonlySet<string> | null;

const TIMEOUT_MS = 3_000;
const MAP_TIMEOUT_MS = 10_000 - TIMEOUT_MS;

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

/** A device's files of a Yandex Disk folder, as the hub confirmed them; null while it does not say. */
export interface YandexProof { confirmed: number; unconfirmed: number }

/** TODO(hub): placeholder field names for the two numbers, read here only. */
export function yandexProof(device: object | undefined): YandexProof | null {
  const d = device as { yandexConfirmedFiles?: unknown; yandexUnconfirmedFiles?: unknown } | undefined;
  const confirmed = d?.yandexConfirmedFiles;
  const unconfirmed = d?.yandexUnconfirmedFiles;
  return typeof confirmed === 'number' && typeof unconfirmed === 'number' ? { confirmed, unconfirmed } : null;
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
  /** By device: files the hub says have not reached Yandex. */
  unconfirmed: Map<string, number>;
}

const empty = (inside: boolean): YandexPart => ({
  inside, files: 0, onHubFiles: 0, unsafeFiles: 0, belowRequiredFiles: 0, noDeviceFiles: 0, onlyHere: new Map(), unconfirmed: new Map(),
});

function add(part: YandexPart, row: Counted): void {
  part.files += row.files;
  part.onHubFiles += row.onHubFiles;
  part.unsafeFiles += row.unsafeFiles;
  part.belowRequiredFiles += row.belowRequiredFiles ?? 0;
  part.noDeviceFiles += row.noDeviceFiles ?? 0;
  for (const d of row.devices ?? []) {
    part.onlyHere.set(d.nodeId, (part.onlyHere.get(d.nodeId) ?? 0) + (d.onlyHereFiles ?? 0));
    const proof = yandexProof(d);
    if (proof) part.unconfirmed.set(d.nodeId, (part.unconfirmed.get(d.nodeId) ?? 0) + proof.unconfirmed);
  }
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

/** A folder (null: the map could not be read) whose files are not known to have reached Yandex Disk. */
export interface YandexUnchecked { name: string | null; files: number | null }

export interface YandexOnDevice {
  unchecked: YandexUnchecked[];
  /** Files the hub says have not reached Yandex: they count as only on this device. */
  unconfirmed: number;
}

/** What one device holds of the connected folders; each connected folder once, with everything below it. */
export function yandexOnDevice(
  folders: ReadonlyArray<Counted & { name?: string | null }>,
  parts: ReadonlyMap<string, YandexPart>,
  nodeId: string,
): YandexOnDevice {
  const out: YandexOnDevice = { unchecked: [], unconfirmed: 0 };
  for (const f of folders) {
    if (!f.folderId || !parts.get(f.folderId)?.inside || (f.parentId && parts.get(f.parentId)?.inside)) continue;
    const device = f.devices?.find((d) => d.nodeId === nodeId);
    const proof = yandexProof(device);
    out.unconfirmed += proof?.unconfirmed ?? 0;
    const rest = (device?.onlyHereFiles ?? 0) - (proof ? proof.confirmed + proof.unconfirmed : 0);
    if (rest > 0) out.unchecked.push({ name: f.name ?? '', files: rest });
  }
  return out;
}

/** The same, asked from the hub; for a screen that has no map of its own. */
export async function readYandexOnDevice(nodeId: string): Promise<YandexOnDevice> {
  const ids = await readYandexFolders();
  if (!ids || ids.size === 0) return { unchecked: [], unconfirmed: 0 };
  const notChecked: YandexOnDevice = { unchecked: [{ name: null, files: null }], unconfirmed: 0 };
  const asked = driveApi.getStorageMap().then((map) => {
    const rows = map.folders ?? [];
    return yandexOnDevice(rows, yandexParts(rows, ids), nodeId);
  }).catch(() => notChecked);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<YandexOnDevice>((resolve) => { timer = setTimeout(() => resolve(notChecked), MAP_TIMEOUT_MS); });
  return Promise.race([asked, limit]).finally(() => clearTimeout(timer));
}

export function yandexUncheckedText(
  list: readonly YandexUnchecked[],
  t: (key: MessageKey) => string,
  locale: string,
): string {
  return list
    .map((f) => (f.name === null || f.files === null
      ? t('qcYandexUncheckedAny')
      : t('qcYandexUnchecked').replace('{name}', () => f.name!).replace('{files}', formatFiles(f.files, locale, t))))
    .join(' ');
}
