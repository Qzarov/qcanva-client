import {
  isDeviceOnline,
  type DriveDevice,
  type DriveDeviceFolder,
  type DriveDevicePolicy,
  type DriveSafetyFolderItem,
  type DriveStorageMap,
  type DriveStorageMapDevice,
  type DriveStorageMode,
} from '../api/drive';
import { rootFilesStatus, syncStateKey, topFolderStatus } from '../utils/deviceStatus';
import type { StorageTarget } from './policy';

export const HUB_PLACE_ID = 'hub';
const HUB_PLACE_NAME = 'Q Hub';

export type StorageRowKind = 'folder' | 'root_files' | 'album';

export type PlaceState =
  | 'stored'
  | 'partial'
  | 'loading'
  | 'queued'
  | 'on_demand'
  | 'hidden';

export interface Place {
  mode: DriveStorageMode | null;
  haveFiles: number | null;
  haveBytes: number | null;
  onlyHereFiles: number | null;
  state: PlaceState;
  percent: number | null;
  online: boolean;
  known: boolean;
  name?: string;
}

export interface StorageRow {
  id: string;
  kind: StorageRowKind;
  name: string;
  ownerName: string | null;
  files: number;
  bytes: number;
  unsafe: boolean | null;
  places: Record<string, Place>;
}

export type CanReleaseResult =
  | { ok: true }
  | { ok: false; why: 'last_copy' | 'unknown' }
  | { ok: 'warn'; offline: string[] };

export interface BuildMatrixInput {
  /** Null when the hub does not implement GET /api/drive/storage-map (404 fallback). */
  storageMap: DriveStorageMap | null;
  /** Fallback folder counts from GET /api/drive/safety/folders when `storageMap` is null. */
  safetyFolders?: readonly DriveSafetyFolderItem[] | null;
  devices: readonly DriveDevice[];
  /**
   * Loaded policy per device id. `null` or missing entry means the policy is not loaded
   * (or failed to load): album rows mark that place `known: false`, not `'none'`.
   */
  policies?: Readonly<Record<string, DriveDevicePolicy | null | undefined>>;
  now?: number;
  /** Previous rows so unchanged rows preserve exact object identity. */
  prevRows?: readonly StorageRow[];
}

const NAME_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base' });

export function rowIdForTarget(target: StorageTarget): string {
  if (target.kind === 'root_files') return 'root_files';
  if (target.kind === 'folder') return `folder:${target.folderId}`;
  return `album:${target.targetId}`;
}

export function rowTarget(row: Pick<StorageRow, 'id' | 'kind'>): StorageTarget {
  if (row.kind === 'root_files') return { kind: 'root_files' };
  if (row.kind === 'folder') {
    return {
      kind: 'folder',
      folderId: row.id.startsWith('folder:') ? row.id.slice('folder:'.length) : row.id,
    };
  }
  return {
    kind: 'album',
    targetId: row.id.startsWith('album:') ? row.id.slice('album:'.length) : row.id,
  };
}

/**
 * Percentage of confirmed bytes: `floor(100 * haveBytes / bytes)`, never 100 while at least
 * one file is missing, and `null` when total bytes is 0 or confirmed counts are unknown.
 */
function computePercent(
  haveFiles: number | null,
  haveBytes: number | null,
  totalFiles: number,
  totalBytes: number,
): number | null {
  if (haveFiles === null || haveBytes === null) return null;
  if (totalBytes <= 0) return null;
  if (haveBytes <= 0) return 0;
  let pct = Math.floor((100 * haveBytes) / totalBytes);
  if (pct > 100) pct = 100;
  if (pct < 0) pct = 0;
  if (haveFiles < totalFiles && pct >= 100) pct = 99;
  return pct;
}

function computeHubState(haveFiles: number | null, totalFiles: number): PlaceState {
  if (totalFiles === 0) return 'stored';
  if (haveFiles === null || haveFiles <= 0) return 'hidden';
  if (haveFiles >= totalFiles) return 'stored';
  return 'partial';
}

function computeDeviceState(
  mode: DriveStorageMode | null,
  haveFiles: number | null,
  totalFiles: number,
  online: boolean,
  hasPartialNested: boolean,
): PlaceState {
  if (totalFiles === 0) {
    if (mode === 'full') return 'stored';
    if (hasPartialNested) return 'partial';
    if (mode === 'on_demand') return 'on_demand';
    return 'hidden';
  }

  if (haveFiles !== null && haveFiles >= totalFiles) {
    return 'stored';
  }

  if (mode === 'full') {
    return online ? 'loading' : 'queued';
  }

  if ((haveFiles !== null && haveFiles > 0) || hasPartialNested) {
    return 'partial';
  }

  if (mode === 'on_demand') return 'on_demand';
  return 'hidden';
}

interface DeviceIndex {
  id: string;
  name: string;
  online: boolean;
  defaultMode: 'full' | 'on_demand';
  folderPolicyKnown: boolean;
  rootRuleMode: DriveStorageMode | null;
  ownRuleByFolderId: Map<string, DriveStorageMode>;
  rootFilesMode: DriveStorageMode | null;
  partialTopFolders: Set<string>;
  albumPolicyKnown: boolean;
  albumModeById: Map<string, DriveStorageMode>;
}

function indexDevice(
  device: DriveDevice,
  policy: DriveDevicePolicy | null | undefined,
  now: number,
): DeviceIndex {
  const online = syncStateKey(device) !== 'logged_out' && isDeviceOnline(device.lastSeenAt, now);
  const defaultMode: 'full' | 'on_demand' = policy?.defaultMode ?? device.defaultMode ?? 'on_demand';
  const hasPolicy = policy !== null && policy !== undefined;
  const folderPolicyKnown = hasPolicy || Array.isArray(device.folders);

  const ownRuleByFolderId = new Map<string, DriveStorageMode>();
  let rootRuleMode: DriveStorageMode | null = null;
  const partialTopFolders = new Set<string>();

  // Collect nested topFolderId metadata from listDevices() so fresh policy rules
  // preserve "partial" visibility for nested rules via topFolderStatus.
  const deviceFolderMeta = new Map<string, DriveDeviceFolder>();
  if (Array.isArray(device.folders)) {
    for (const f of device.folders) {
      if (f.folderId !== null) deviceFolderMeta.set(f.folderId, f);
    }
  }

  let effectiveFolders: DriveDeviceFolder[] | undefined;
  if (hasPolicy) {
    effectiveFolders = policy.rules.map((r) => {
      const meta = r.folderId !== null ? deviceFolderMeta.get(r.folderId) : undefined;
      return {
        folderId: r.folderId,
        name: meta?.name ?? null,
        mode: r.mode,
        topFolderId: meta?.topFolderId,
        path: meta?.path,
      };
    });
  } else if (Array.isArray(device.folders)) {
    effectiveFolders = device.folders;
  }

  let rootFilesMode: DriveStorageMode | null = null;
  if (effectiveFolders) {
    const candidateTopIds = new Set<string>();
    for (const r of effectiveFolders) {
      if (r.folderId === null) {
        if (rootRuleMode === null) rootRuleMode = r.mode;
      } else {
        if (!ownRuleByFolderId.has(r.folderId)) ownRuleByFolderId.set(r.folderId, r.mode);
        if (r.topFolderId && r.topFolderId !== r.folderId) {
          candidateTopIds.add(r.topFolderId);
        }
      }
    }

    const adapted = {
      defaultMode,
      rootFiles: hasPolicy ? (policy.rootFiles ?? null) : device.rootFiles,
      folders: effectiveFolders,
    };
    rootFilesMode = rootFilesStatus(adapted).mode;

    // Only invoke topFolderStatus for top-level folders that actually have nested rules.
    for (const topId of candidateTopIds) {
      if (topFolderStatus(adapted, topId)?.status === 'partial') {
        partialTopFolders.add(topId);
      }
    }
  }

  const albumPolicyKnown = hasPolicy && Array.isArray(policy.subscriptions);
  const albumModeById = new Map<string, DriveStorageMode>();
  if (albumPolicyKnown && policy.subscriptions) {
    for (const s of policy.subscriptions) {
      if (s.kind === 'album') {
        albumModeById.set(s.targetId, s.mode);
      }
    }
  }

  return {
    id: device.id,
    name: device.name,
    online,
    defaultMode,
    folderPolicyKnown,
    rootRuleMode,
    ownRuleByFolderId,
    rootFilesMode,
    partialTopFolders,
    albumPolicyKnown,
    albumModeById,
  };
}

function placesEqual(a: Place, b: Place): boolean {
  return (
    a.mode === b.mode &&
    a.haveFiles === b.haveFiles &&
    a.haveBytes === b.haveBytes &&
    a.onlyHereFiles === b.onlyHereFiles &&
    a.state === b.state &&
    a.percent === b.percent &&
    a.online === b.online &&
    a.known === b.known &&
    a.name === b.name
  );
}

function reuseIfUnchanged(prev: StorageRow | undefined, next: StorageRow): StorageRow {
  if (!prev) return next;
  if (
    prev.id !== next.id ||
    prev.kind !== next.kind ||
    prev.name !== next.name ||
    prev.ownerName !== next.ownerName ||
    prev.files !== next.files ||
    prev.bytes !== next.bytes ||
    prev.unsafe !== next.unsafe
  ) {
    return next;
  }
  const prevKeys = Object.keys(prev.places);
  const nextKeys = Object.keys(next.places);
  if (prevKeys.length !== nextKeys.length) return next;
  for (let i = 0; i < nextKeys.length; i += 1) {
    const k = nextKeys[i]!;
    const pa = prev.places[k];
    const pb = next.places[k];
    if (!pa || !pb || !placesEqual(pa, pb)) return next;
  }
  return prev;
}

function shouldShowAlbums(
  storageMap: DriveStorageMap | null,
  devices: readonly DriveDevice[],
  policies: Readonly<Record<string, DriveDevicePolicy | null | undefined>> | undefined,
): boolean {
  if (!storageMap || !Array.isArray(storageMap.albums) || storageMap.albums.length === 0) {
    return false;
  }
  if (devices.length === 0) return true;
  let sawAnyLoadedPolicy = false;
  for (const d of devices) {
    const p = policies?.[d.id];
    if (p) {
      sawAnyLoadedPolicy = true;
      if (Array.isArray(p.subscriptions)) return true;
    }
  }
  // If at least one policy loaded and none had `subscriptions`, the hub does not support
  // subscriptions yet -> hide album rows. If no policy loaded at all (failed/pending),
  // still expose album rows so failed device places show `known: false` rather than disappearing.
  return !sawAnyLoadedPolicy;
}

function computeHubOnlyHereFiles(
  onHubFiles: number,
  singleCopyFiles: number,
  deviceEntries: readonly DriveStorageMapDevice[],
): number {
  if (onHubFiles <= 0) return 0;
  let sumDeviceFiles = 0;
  let sumDeviceOnlyHere = 0;
  for (let i = 0; i < deviceEntries.length; i += 1) {
    const d = deviceEntries[i]!;
    sumDeviceFiles += d.files;
    sumDeviceOnlyHere += d.onlyHereFiles;
  }
  const bySingleCopy = Math.min(onHubFiles, Math.max(0, singleCopyFiles - sumDeviceOnlyHere));
  const byPigeonhole = Math.max(0, onHubFiles - sumDeviceFiles);
  return Math.max(bySingleCopy, byPigeonhole);
}

/**
 * Pure projection of hub storage-map (or 404 safetyFolders fallback), devices and
 * per-device policies into the "folder × place" matrix.
 */
export function buildMatrix(input: BuildMatrixInput): StorageRow[] {
  const now = input.now ?? Date.now();
  const prevById = new Map<string, StorageRow>();
  if (input.prevRows) {
    for (let i = 0; i < input.prevRows.length; i += 1) {
      const r = input.prevRows[i]!;
      prevById.set(r.id, r);
    }
  }

  const deviceIndices: DeviceIndex[] = new Array(input.devices.length);
  for (let i = 0; i < input.devices.length; i += 1) {
    const d = input.devices[i]!;
    deviceIndices[i] = indexDevice(d, input.policies?.[d.id], now);
  }

  const rows: StorageRow[] = [];

  if (input.storageMap) {
    const map = input.storageMap;
    let rootEntry: DriveStorageMap['folders'][number] | null = null;
    const folderEntries: DriveStorageMap['folders'] = [];

    for (let i = 0; i < map.folders.length; i += 1) {
      const f = map.folders[i]!;
      if (f.folderId === null) rootEntry = f;
      else folderEntries.push(f);
    }
    folderEntries.sort((a, b) => NAME_COLLATOR.compare(a.name ?? '', b.name ?? ''));

    const orderedFolders = rootEntry ? [rootEntry, ...folderEntries] : folderEntries;
    for (let i = 0; i < orderedFolders.length; i += 1) {
      const entry = orderedFolders[i]!;
      const kind: StorageRowKind = entry.folderId === null ? 'root_files' : 'folder';
      const id =
        entry.folderId === null
          ? rowIdForTarget({ kind: 'root_files' })
          : rowIdForTarget({ kind: 'folder', folderId: entry.folderId });
      const places: Record<string, Place> = {};

      places[HUB_PLACE_ID] = {
        mode: null,
        haveFiles: entry.onHubFiles,
        haveBytes: entry.onHubBytes,
        onlyHereFiles: computeHubOnlyHereFiles(
          entry.onHubFiles,
          entry.singleCopyFiles,
          entry.devices,
        ),
        state: computeHubState(entry.onHubFiles, entry.files),
        percent: computePercent(entry.onHubFiles, entry.onHubBytes, entry.files, entry.bytes),
        online: true,
        known: true,
        name: HUB_PLACE_NAME,
      };

      const devCount = entry.devices.length;
      for (let j = 0; j < deviceIndices.length; j += 1) {
        const di = deviceIndices[j]!;
        let stats: DriveStorageMapDevice | undefined;
        for (let k = 0; k < devCount; k += 1) {
          if (entry.devices[k]!.nodeId === di.id) {
            stats = entry.devices[k];
            break;
          }
        }
        const haveFiles = stats ? stats.files : 0;
        const haveBytes = stats ? stats.bytes : 0;
        const onlyHereFiles = stats ? stats.onlyHereFiles : 0;

        let mode: DriveStorageMode | null = null;
        let hasPartialNested = false;
        if (di.folderPolicyKnown) {
          if (kind === 'root_files') {
            mode = di.rootFilesMode;
          } else {
            const fid = entry.folderId as string;
            mode = di.ownRuleByFolderId.get(fid) ?? di.rootRuleMode ?? di.defaultMode;
            hasPartialNested = di.partialTopFolders.has(fid);
          }
        }

        places[di.id] = {
          mode,
          haveFiles,
          haveBytes,
          onlyHereFiles,
          state: computeDeviceState(mode, haveFiles, entry.files, di.online, hasPartialNested),
          percent: computePercent(haveFiles, haveBytes, entry.files, entry.bytes),
          online: di.online,
          known: di.folderPolicyKnown,
          name: di.name,
        };
      }

      const candidate: StorageRow = {
        id,
        kind,
        name: entry.name ?? '',
        ownerName: null,
        files: entry.files,
        bytes: entry.bytes,
        unsafe: entry.unsafeFiles > 0,
        places,
      };
      rows.push(reuseIfUnchanged(prevById.get(id), candidate));
    }

    if (shouldShowAlbums(map, input.devices, input.policies)) {
      const albums = (map.albums ?? []).slice();
      albums.sort((a, b) => NAME_COLLATOR.compare(a.name, b.name));

      for (let i = 0; i < albums.length; i += 1) {
        const alb = albums[i]!;
        const id = rowIdForTarget({ kind: 'album', targetId: alb.albumId });
        const places: Record<string, Place> = {};

        places[HUB_PLACE_ID] = {
          mode: null,
          haveFiles: alb.onHubFiles,
          haveBytes: alb.onHubBytes,
          onlyHereFiles: computeHubOnlyHereFiles(
            alb.onHubFiles,
            alb.singleCopyFiles,
            alb.devices,
          ),
          state: computeHubState(alb.onHubFiles, alb.files),
          percent: computePercent(alb.onHubFiles, alb.onHubBytes, alb.files, alb.bytes),
          online: true,
          known: true,
          name: HUB_PLACE_NAME,
        };

        const devCount = alb.devices.length;
        for (let j = 0; j < deviceIndices.length; j += 1) {
          const di = deviceIndices[j]!;
          let stats: DriveStorageMapDevice | undefined;
          for (let k = 0; k < devCount; k += 1) {
            if (alb.devices[k]!.nodeId === di.id) {
              stats = alb.devices[k];
              break;
            }
          }
          const haveFiles = stats ? stats.files : 0;
          const haveBytes = stats ? stats.bytes : 0;
          const onlyHereFiles = stats ? stats.onlyHereFiles : 0;

          const mode: DriveStorageMode | null = di.albumPolicyKnown
            ? (di.albumModeById.get(alb.albumId) ?? 'none')
            : null;

          places[di.id] = {
            mode,
            haveFiles,
            haveBytes,
            onlyHereFiles,
            state: computeDeviceState(mode, haveFiles, alb.files, di.online, false),
            percent: computePercent(haveFiles, haveBytes, alb.files, alb.bytes),
            online: di.online,
            known: di.albumPolicyKnown,
            name: di.name,
          };
        }

        const candidate: StorageRow = {
          id,
          kind: 'album',
          name: alb.name,
          ownerName: alb.ownerName ?? null,
          files: alb.files,
          bytes: alb.bytes,
          unsafe: alb.unsafeFiles > 0,
          places,
        };
        rows.push(reuseIfUnchanged(prevById.get(id), candidate));
      }
    }

    return rows;
  }

  // Fallback when the hub has no GET /api/drive/storage-map (404):
  // modes and folder sizes stay visible via safetyFolders, while unsafe and
  // onlyHereFiles are null so canRelease replies 'unknown'.
  const fallback = input.safetyFolders ?? [];
  let rootFallback: DriveSafetyFolderItem | null = null;
  const otherFallback: DriveSafetyFolderItem[] = [];
  for (let i = 0; i < fallback.length; i += 1) {
    const f = fallback[i]!;
    if (f.folderId === null) rootFallback = f;
    else otherFallback.push(f);
  }
  otherFallback.sort((a, b) => NAME_COLLATOR.compare(a.name ?? '', b.name ?? ''));
  const orderedFallback = rootFallback ? [rootFallback, ...otherFallback] : otherFallback;

  for (let i = 0; i < orderedFallback.length; i += 1) {
    const entry = orderedFallback[i]!;
    const kind: StorageRowKind = entry.folderId === null ? 'root_files' : 'folder';
    const id =
      entry.folderId === null
        ? rowIdForTarget({ kind: 'root_files' })
        : rowIdForTarget({ kind: 'folder', folderId: entry.folderId });
    const places: Record<string, Place> = {};

    places[HUB_PLACE_ID] = {
      mode: null,
      haveFiles: entry.onHubFiles,
      haveBytes: entry.onHubBytes,
      onlyHereFiles: null,
      state: computeHubState(entry.onHubFiles, entry.files),
      percent: computePercent(entry.onHubFiles, entry.onHubBytes, entry.files, entry.bytes),
      online: true,
      known: true,
      name: HUB_PLACE_NAME,
    };

    for (let j = 0; j < deviceIndices.length; j += 1) {
      const di = deviceIndices[j]!;
      let mode: DriveStorageMode | null = null;
      let hasPartialNested = false;
      if (di.folderPolicyKnown) {
        if (kind === 'root_files') {
          mode = di.rootFilesMode;
        } else {
          const fid = entry.folderId as string;
          mode = di.ownRuleByFolderId.get(fid) ?? di.rootRuleMode ?? di.defaultMode;
          hasPartialNested = di.partialTopFolders.has(fid);
        }
      }

      places[di.id] = {
        mode,
        haveFiles: null,
        haveBytes: null,
        onlyHereFiles: null,
        state: computeDeviceState(mode, null, entry.files, di.online, hasPartialNested),
        percent: null,
        online: di.online,
        known: di.folderPolicyKnown,
        name: di.name,
      };
    }

    const candidate: StorageRow = {
      id,
      kind,
      name: entry.name ?? '',
      ownerName: null,
      files: entry.files,
      bytes: entry.bytes,
      unsafe: null,
      places,
    };
    rows.push(reuseIfUnchanged(prevById.get(id), candidate));
  }

  return rows;
}

/**
 * Decides whether `placeId` may be freed for `row` without losing a confirmed copy.
 *
 * Decision rules:
 * 1. Unknown place or `onlyHereFiles === null` (e.g. hub without storage-map) -> `unknown`.
 * 2. `onlyHereFiles > 0` -> `last_copy` (cannot release).
 * 3. `haveFiles === 0` -> `ok: true` (nothing confirmed on this place is being removed).
 * 4. Otherwise (`onlyHereFiles === 0` and `haveFiles > 0`), every file on `placeId` has at
 *    least one other confirmed copy. From per-place aggregate counters alone, we can PROVE
 *    that every file on `placeId` has an online other copy if and only if either:
 *      (a) no offline other place holds any confirmed file of this row (and at least one
 *          online other place does), OR
 *      (b) some single online other place (e.g. `'hub'`) holds all `row.files` files.
 *    Otherwise, files could be split across places such that some files on `placeId` have
 *    their only other confirmed copy on offline place(s) (for example, 5/10 on hub and 5/10
 *    on an offline NAS, or two online devices each holding the same 6/10 while 4/10 are
 *    only on an offline device). In that case we answer conservatively with `warn` and list
 *    all offline places holding confirmed files of the row.
 */
export function canRelease(
  row: StorageRow,
  placeId: string,
  placeNames?: Readonly<Record<string, string>>,
): CanReleaseResult {
  const target = row.places[placeId];
  if (!target) return { ok: false, why: 'unknown' };
  if (target.onlyHereFiles === null) return { ok: false, why: 'unknown' };
  if (target.onlyHereFiles > 0) return { ok: false, why: 'last_copy' };
  if (target.haveFiles === null) return { ok: false, why: 'unknown' };
  if (target.haveFiles <= 0) return { ok: true };

  let hasFullOnlineOther = false;
  let hasAnyOnlineOther = false;
  const offlineNames: string[] = [];

  for (const [id, place] of Object.entries(row.places)) {
    if (id === placeId) continue;
    const files = place.haveFiles ?? 0;
    if (files <= 0) continue;
    if (place.online) {
      hasAnyOnlineOther = true;
      if (files >= row.files) hasFullOnlineOther = true;
    } else {
      offlineNames.push(placeNames?.[id] ?? place.name ?? id);
    }
  }

  if (hasFullOnlineOther) return { ok: true };
  if (offlineNames.length > 0) return { ok: 'warn', offline: offlineNames };
  if (!hasAnyOnlineOther) return { ok: false, why: 'unknown' };
  return { ok: true };
}
