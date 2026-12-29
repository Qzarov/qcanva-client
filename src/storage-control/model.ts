import {
  isDeviceOnline,
  type DriveDevice,
  type DriveDeviceFolder,
  type DriveDevicePolicy,
  type DriveHubRuleEffective,
  type DriveSafetyFolderItem,
  type DriveStorageMap,
  type DriveStorageMapDevice,
  type DriveStorageMode,
} from '../api/drive';
import { isLoggedOutDevice, rootFilesStatus, syncStateKey, topFolderStatus } from '../utils/deviceStatus';
import type { StorageTarget } from './policy';
import { hubTellsYandex, yandexParts, yandexRowIds, type YandexFolders, type YandexPart } from './yandexFolders';

export const HUB_PLACE_ID = 'hub';
const HUB_PLACE_NAME = 'Q Hub';

export type StorageRowKind = 'folder' | 'root_files' | 'album';
export type PlaceState = 'stored' | 'partial' | 'loading' | 'queued' | 'on_demand' | 'hidden';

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
  releasing?: boolean;
  hasExcludedNested?: boolean;
  /** Folder id of the ancestor whose rule gives this mode (a nested folder without its own rule). */
  inheritedFrom?: string;
  /** Q Hub column: what it lacks is on Yandex Disk (`mixed`: it holds some of the folder too). */
  yandex?: 'only' | 'mixed';
  /** Every file the hub calls «only here» on this device is of a Yandex Disk folder. */
  onlyHereYandex?: boolean;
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
  /** Raw folder id of the parent when the map lists a nested folder; top-level folders have none. */
  parentId?: string | null;
  /** The parent as the map sent it, even when the row is shown at the top (missing parent, loop): used for counting bytes. */
  mapParentId?: string | null;
  /** 0 for top-level rows, 1 for their subfolders, and so on. */
  depth?: number;
  hasUnlistedDevice?: boolean;
  /** The hub rule in force for the folder; set only when the hub reports `features.rules`. */
  hubRule?: DriveHubRuleEffective | null;
  /** Files waiting for their required number of verified copies (rules on). */
  belowRequiredFiles?: number;
  /** Files with no live holder and no hub bytes (rules on). */
  noDeviceFiles?: number;
  /** Connected to Yandex Disk (or under such a folder), or holding such a folder; unset also when not known. */
  yandex?: 'inside' | 'holds';
  /** Q Hub still has bytes of some of those Yandex Disk files: nothing may say it keeps no copy. */
  yandexOnHub?: boolean;
  /** The hub says some files of those folders have not reached Yandex. */
  yandexUnsent?: boolean;
}

export interface HubFeatures {
  rules: boolean;
  move: boolean;
  drop: boolean;
  bytesQuota: boolean;
  downloadSource: boolean;
}

/** What the hub can do. A map without the field (an older hub, or no map yet) means nothing: every feature is off. */
export function hubFeatures(map: Pick<DriveStorageMap, 'features'> | null | undefined): HubFeatures {
  const f = map?.features;
  return {
    rules: f?.rules === true,
    move: f?.move === true,
    drop: f?.drop === true,
    bytesQuota: f?.bytesQuota === true,
    downloadSource: f?.downloadSource === true,
  };
}

export type CanReleaseResult =
  | { ok: true }
  | { ok: false; why: 'last_copy' | 'unknown' }
  | { ok: 'warn'; offline: string[] };

export interface BuildMatrixInput {
  storageMap: DriveStorageMap | null;
  storageMapFresh?: boolean;
  safetyFolders?: readonly DriveSafetyFolderItem[] | null;
  devices: readonly DriveDevice[];
  policies?: Readonly<Record<string, DriveDevicePolicy | null | undefined>>;
  /** Device ids whose latest policy read failed (excluded from counting backup copies). */
  failedPolicyIds?: ReadonlySet<string>;
  releasingKeys?: ReadonlySet<string>;
  /** Online state taken from elsewhere than the hub's `lastSeen` (this computer: its own service). */
  onlineOverrides?: Readonly<Record<string, boolean>>;
  now?: number;
  prevRows?: readonly StorageRow[];
  /** Folders connected to Yandex Disk; null or unset: not known. */
  yandexFolderIds?: YandexFolders;
}

const NAME_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base' });
const MODE_RANK: Record<DriveStorageMode, number> = { none: 0, on_demand: 1, full: 2 };

export function rowTarget(row: Pick<StorageRow, 'id' | 'kind'>): StorageTarget {
  if (row.kind === 'root_files') return { kind: 'root_files' };
  const prefix = row.kind === 'folder' ? 'folder:' : 'album:';
  const raw = row.id.startsWith(prefix) ? row.id.slice(prefix.length) : row.id;
  return row.kind === 'folder' ? { kind: 'folder', folderId: raw } : { kind: 'album', targetId: raw };
}

function computePercent(
  haveFiles: number | null,
  haveBytes: number | null,
  totalFiles: number,
  totalBytes: number,
): number | null {
  if (haveFiles === null || haveBytes === null || totalBytes <= 0) return null;
  if (haveBytes <= 0) return 0;
  let pct = Math.min(100, Math.max(0, Math.floor((100 * haveBytes) / totalBytes)));
  if (haveFiles < totalFiles && pct >= 100) pct = 99;
  return pct;
}

function computeHubState(haveFiles: number | null, totalFiles: number): PlaceState {
  if (totalFiles === 0) return 'stored';
  if (haveFiles === null || haveFiles <= 0) return 'hidden';
  return haveFiles >= totalFiles ? 'stored' : 'partial';
}

function computeDeviceState(
  mode: DriveStorageMode | null,
  haveFiles: number | null,
  totalFiles: number,
  online: boolean,
  hasHigherNested: boolean,
  hasExcludedNested: boolean,
): PlaceState {
  if (totalFiles === 0) {
    if (mode === 'full') return 'stored';
    if (hasHigherNested) return 'partial';
    return mode === 'on_demand' ? 'on_demand' : 'hidden';
  }
  if (haveFiles !== null && haveFiles >= totalFiles) return 'stored';
  if (mode === 'full') return hasExcludedNested ? 'partial' : online ? 'loading' : 'queued';
  if ((haveFiles !== null && haveFiles > 0) || hasHigherNested) return 'partial';
  return mode === 'on_demand' ? 'on_demand' : 'hidden';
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
  higherNestedTopFolders: Set<string>;
  excludedNestedTopFolders: Set<string>;
  albumPolicyKnown: boolean;
  albumModeById: Map<string, DriveStorageMode>;
  policyFailed: boolean;
}

function indexDevice(
  device: DriveDevice,
  policy: DriveDevicePolicy | null | undefined,
  policyFailed: boolean,
  now: number,
): DeviceIndex {
  const online = syncStateKey(device) !== 'logged_out' && isDeviceOnline(device.lastSeenAt, now);
  const defaultMode: 'full' | 'on_demand' = policy?.defaultMode ?? device.defaultMode ?? 'on_demand';
  const hasPolicy = policy !== null && policy !== undefined;
  const ownRuleByFolderId = new Map<string, DriveStorageMode>();
  const higherNestedTopFolders = new Set<string>();
  const excludedNestedTopFolders = new Set<string>();
  let rootRuleMode: DriveStorageMode | null = null;

  const metaByFolder = new Map<string, DriveDeviceFolder>();
  for (const f of device.folders ?? []) {
    if (f.folderId !== null) metaByFolder.set(f.folderId, f);
  }

  const effectiveFolders: DriveDeviceFolder[] | undefined = hasPolicy
    ? policy.rules.map((r) => {
        const meta = r.folderId !== null ? metaByFolder.get(r.folderId) : undefined;
        return { folderId: r.folderId, name: meta?.name ?? null, mode: r.mode, topFolderId: meta?.topFolderId, path: meta?.path };
      })
    : Array.isArray(device.folders)
      ? device.folders
      : undefined;

  let rootFilesMode: DriveStorageMode | null = null;
  if (effectiveFolders) {
    const candidateTopIds = new Set<string>();
    for (const r of effectiveFolders) {
      if (r.folderId === null) {
        if (rootRuleMode === null) rootRuleMode = r.mode;
      } else {
        if (!ownRuleByFolderId.has(r.folderId)) ownRuleByFolderId.set(r.folderId, r.mode);
        if (r.topFolderId && r.topFolderId !== r.folderId) candidateTopIds.add(r.topFolderId);
      }
    }
    const adapted = { defaultMode, rootFiles: hasPolicy ? (policy.rootFiles ?? null) : device.rootFiles, folders: effectiveFolders };
    rootFilesMode = rootFilesStatus(adapted).mode;
    for (const topId of candidateTopIds) {
      const st = topFolderStatus(adapted, topId);
      if (!st) continue;
      if (st.status === 'partial') higherNestedTopFolders.add(topId);
      if (st.nested.some((n) => MODE_RANK[n.mode] < MODE_RANK[st.mode])) excludedNestedTopFolders.add(topId);
    }
  }

  const albumPolicyKnown = hasPolicy && Array.isArray(policy.subscriptions);
  const albumModeById = new Map<string, DriveStorageMode>();
  if (albumPolicyKnown && policy.subscriptions) {
    for (const s of policy.subscriptions) {
      if (s.kind === 'album') albumModeById.set(s.targetId, s.mode);
    }
  }

  return {
    id: device.id,
    name: device.name,
    online,
    defaultMode,
    folderPolicyKnown: hasPolicy || Array.isArray(device.folders),
    rootRuleMode,
    ownRuleByFolderId,
    rootFilesMode,
    higherNestedTopFolders,
    excludedNestedTopFolders,
    albumPolicyKnown,
    albumModeById,
    policyFailed,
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
    a.name === b.name &&
    a.releasing === b.releasing &&
    a.hasExcludedNested === b.hasExcludedNested &&
    a.inheritedFrom === b.inheritedFrom &&
    a.yandex === b.yandex &&
    a.onlyHereYandex === b.onlyHereYandex
  );
}

/**
 * The rule as the map sends it (the folder's own rule `{mode, allowSingleCopy}`), or the GET shape
 * `{folderId, own: rule|null, effective: rule|null, requiredCopies}`.
 * Anything else is an unknown rule (null), which never refuses a change.
 */
export function normalizeHubRule(raw: unknown): DriveHubRuleEffective | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const pick = [r.effective, r.own].find((x) => x && typeof x === 'object');
  const eff = (pick ?? r) as Record<string, unknown>;
  if (eff.mode !== 'keep' && eff.mode !== 'device_only') return null;
  const required = typeof eff.requiredCopies === 'number' ? eff.requiredCopies : typeof r.requiredCopies === 'number' ? r.requiredCopies : undefined;
  const out: DriveHubRuleEffective = {
    mode: eff.mode,
    allowSingleCopy: eff.allowSingleCopy === true,
  };
  if (typeof eff.fromFolderId === 'string') out.fromFolderId = eff.fromFolderId;
  if (required !== undefined) out.requiredCopies = required;
  return out;
}

/** The folder's hub rule comes from an ancestor (not set on the folder itself). */
export function hubRuleInherited(row: Pick<StorageRow, 'id' | 'kind' | 'hubRule'>): boolean {
  const from = row.hubRule?.fromFolderId;
  return row.kind === 'folder' && typeof from === 'string' && from !== '' && row.id !== `folder:${from}`;
}

function sameHubRule(a: DriveHubRuleEffective | null | undefined, b: DriveHubRuleEffective | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.mode === b.mode && a.allowSingleCopy === b.allowSingleCopy && a.fromFolderId === b.fromFolderId && a.requiredCopies === b.requiredCopies;
}

function reuseIfUnchanged(prev: StorageRow | undefined, next: StorageRow): StorageRow {
  if (
    !prev ||
    prev.id !== next.id ||
    prev.kind !== next.kind ||
    prev.name !== next.name ||
    prev.parentId !== next.parentId ||
    prev.mapParentId !== next.mapParentId ||
    prev.depth !== next.depth ||
    prev.ownerName !== next.ownerName ||
    prev.files !== next.files ||
    prev.bytes !== next.bytes ||
    prev.unsafe !== next.unsafe ||
    prev.hasUnlistedDevice !== next.hasUnlistedDevice ||
    prev.belowRequiredFiles !== next.belowRequiredFiles ||
    prev.noDeviceFiles !== next.noDeviceFiles ||
    prev.yandex !== next.yandex ||
    prev.yandexOnHub !== next.yandexOnHub ||
    prev.yandexUnsent !== next.yandexUnsent ||
    !sameHubRule(prev.hubRule, next.hubRule)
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
  storageMap: DriveStorageMap,
  devices: readonly DriveDevice[],
  policies: Readonly<Record<string, DriveDevicePolicy | null | undefined>> | undefined,
): boolean {
  if (!Array.isArray(storageMap.albums) || storageMap.albums.length === 0) return false;
  if (devices.length === 0) return true;
  let sawAnyLoaded = false;
  for (const d of devices) {
    const p = policies?.[d.id];
    if (p) {
      sawAnyLoaded = true;
      if (Array.isArray(p.subscriptions)) return true;
    }
  }
  return !sawAnyLoaded;
}

function computeHubOnlyHere(onHubFiles: number, singleCopyFiles: number, devices: readonly DriveStorageMapDevice[]): number {
  if (onHubFiles <= 0) return 0;
  let sumFiles = 0;
  let sumOnlyHere = 0;
  for (let i = 0; i < devices.length; i += 1) {
    sumFiles += devices[i]!.files;
    sumOnlyHere += devices[i]!.onlyHereFiles;
  }
  return Math.max(Math.min(onHubFiles, Math.max(0, singleCopyFiles - sumOnlyHere)), Math.max(0, onHubFiles - sumFiles));
}

function sortFolders<T extends { folderId: string | null; name: string | null }>(items: readonly T[]): T[] {
  let root: T | null = null;
  const rest: T[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const f = items[i]!;
    if (f.folderId === null) root = f;
    else rest.push(f);
  }
  rest.sort((a, b) => NAME_COLLATOR.compare(a.name ?? '', b.name ?? ''));
  return root ? [root, ...rest] : rest;
}

/**
 * Folders in tree order: the disk-root files first, then each top-level folder followed by its
 * subfolders (by name at every level). A folder whose parent is not in the list is shown as top-level;
 * a parent loop is cut where it closes.
 */
export function treeOrder<T extends { folderId: string | null; name: string | null; parentId?: string | null }>(
  items: readonly T[],
): Array<{ item: T; depth: number }> {
  const sorted = sortFolders(items);
  // A flat map (no folder names a parent) needs no tree: the sorted list is the order.
  if (!sorted.some((f) => f.parentId)) return sorted.map((item) => ({ item, depth: 0 }));
  const ids = new Set<string>();
  for (const f of sorted) if (f.folderId !== null) ids.add(f.folderId);
  const children = new Map<string, T[]>();
  const tops: T[] = [];
  for (const f of sorted) {
    if (f.folderId === null) continue;
    const pid = f.parentId ?? null;
    if (pid !== null && pid !== f.folderId && ids.has(pid)) {
      const list = children.get(pid);
      if (list) list.push(f);
      else children.set(pid, [f]);
    } else {
      tops.push(f);
    }
  }
  const out: Array<{ item: T; depth: number }> = [];
  const seen = new Set<string>();
  const walk = (f: T, depth: number) => {
    if (f.folderId === null || seen.has(f.folderId)) return;
    seen.add(f.folderId);
    out.push({ item: f, depth });
    for (const c of children.get(f.folderId) ?? []) walk(c, depth + 1);
  };
  for (const f of sorted) if (f.folderId === null) out.push({ item: f, depth: 0 });
  for (const f of tops) walk(f, 0);
  // Only a loop of folders that name each other as parent is left over: show them flat rather than lose them.
  for (const f of sorted) if (f.folderId !== null && !seen.has(f.folderId)) walk(f, 0);
  return out;
}

interface RowSpec {
  id: string;
  kind: StorageRowKind;
  rawId: string | null;
  parentId?: string | null;
  mapParentId?: string | null;
  depth?: number;
  name: string;
  ownerName: string | null;
  files: number;
  bytes: number;
  onHubFiles: number;
  onHubBytes: number;
  hubOnlyHere: number | null;
  singleCopy: number;
  unsafe: boolean | null;
  mapDevices: readonly DriveStorageMapDevice[] | null;
  mapFresh: boolean;
  yandex?: YandexPart;
  /** From a hub with the numbers: files not known to be on Yandex nor on Q Hub. Unset: it does not say. */
  unsent?: number;
  hub?: { rule: DriveHubRuleEffective | null; belowRequiredFiles: number; noDeviceFiles: number };
}

export function buildMatrix(input: BuildMatrixInput): StorageRow[] {
  const now = input.now ?? Date.now();
  const prevById = new Map<string, StorageRow>();
  for (const r of input.prevRows ?? []) prevById.set(r.id, r);

  // A signed-out device is not a place and never a copy: it appears only in the device list.
  const goneIds = new Set<string>();
  const liveDevices: DriveDevice[] = [];
  for (const d of input.devices) {
    if (isLoggedOutDevice(d)) goneIds.add(d.id);
    else liveDevices.push(d);
  }
  const isGone = (m: DriveStorageMapDevice): boolean => isLoggedOutDevice(m) || goneIds.has(m.nodeId);

  const deviceIndices: DeviceIndex[] = new Array(liveDevices.length);
  const knownDeviceIds = new Set<string>();
  for (let i = 0; i < liveDevices.length; i += 1) {
    const d = liveDevices[i]!;
    deviceIndices[i] = indexDevice(d, input.policies?.[d.id], Boolean(input.failedPolicyIds?.has(d.id)), now);
    const override = input.onlineOverrides?.[d.id];
    if (typeof override === 'boolean') deviceIndices[i]!.online = override;
    knownDeviceIds.add(d.id);
  }

  const rows: StorageRow[] = [];
  const parentOf = new Map<string, string>();
  for (const f of input.storageMap?.folders ?? []) {
    if (f.folderId !== null && f.parentId) parentOf.set(f.folderId, f.parentId);
  }
  /** The nearest ancestor of a folder that has its own rule on the device, with its mode. */
  const ancestorRule = (di: DeviceIndex, folderId: string): { id: string; mode: DriveStorageMode } | null => {
    // Runs for every folder on every device at each rebuild: it must not allocate. A parent loop ends the walk
    // after as many steps as there are parents.
    let cur = parentOf.get(folderId);
    for (let steps = 0; cur !== undefined && cur !== folderId && steps < parentOf.size; steps += 1) {
      const m = di.ownRuleByFolderId.get(cur);
      if (m !== undefined) return { id: cur, mode: m };
      cur = parentOf.get(cur);
    }
    return null;
  };

  /**
   * The hub rule in force for a folder. Precedence: (1) the hub's `effectiveHubRule` when the row has the field
   * (null = no rule), (2) otherwise the folder's own rule, (3) otherwise the nearest ancestor's own rule, marked with
   * `fromFolderId`. In (3) a parent that is missing from the map or a parent loop means "unknown": no rule, so no
   * inherited tag and no `below_required` refusal is made from a guess.
   */
  const ownHubRules = new Map<string, DriveHubRuleEffective>();
  const hubVerdict = new Map<string, DriveHubRuleEffective | null>();
  const listedIds = new Set<string>();
  if (input.storageMap && hubFeatures(input.storageMap).rules) {
    for (const f of input.storageMap.folders) {
      if (f.folderId === null) continue;
      listedIds.add(f.folderId);
      const r = normalizeHubRule(f.hubRule);
      if (r) ownHubRules.set(f.folderId, r);
      if (f.effectiveHubRule !== undefined) hubVerdict.set(f.folderId, normalizeHubRule(f.effectiveHubRule));
    }
  }
  const effectiveHubRule = (folderId: string): DriveHubRuleEffective | null => {
    if (hubVerdict.has(folderId)) return hubVerdict.get(folderId) ?? null;
    const own = ownHubRules.get(folderId);
    if (own) return own;
    const seen = new Set<string>([folderId]);
    let cur = parentOf.get(folderId);
    while (cur !== undefined) {
      if (!listedIds.has(cur) || seen.has(cur)) return null;
      const r = ownHubRules.get(cur);
      if (r) return { ...r, fromFolderId: cur };
      seen.add(cur);
      cur = parentOf.get(cur);
    }
    return null;
  };

  /**
   * Drops signed-out holders from the map entry. Their copies do not count, so if what is left cannot
   * hold every file (the hub lacks some and no live device has them all), the row is unsafe.
   */
  const withoutGone = (spec: RowSpec): RowSpec => {
    if (!spec.mapDevices || !spec.mapDevices.some(isGone)) return spec;
    const kept = spec.mapDevices.filter((m) => !isGone(m));
    const lostHolder = spec.mapDevices.some((m) => isGone(m) && m.files > 0);
    const someoneHasAll = kept.some((m) => m.files >= spec.files);
    const unsafe = spec.unsafe === null ? null
      : spec.unsafe || (lostHolder && spec.onHubFiles < spec.files && !someoneHasAll);
    const hubOnlyHere = spec.hubOnlyHere === null ? null : computeHubOnlyHere(spec.onHubFiles, spec.singleCopy, kept);
    return { ...spec, mapDevices: kept, unsafe, hubOnlyHere };
  };

  const pushRow = (rawSpec: RowSpec) => {
    const spec = withoutGone(rawSpec);
    const places: Record<string, Place> = {
      [HUB_PLACE_ID]: {
        mode: null,
        haveFiles: spec.onHubFiles,
        haveBytes: spec.onHubBytes,
        onlyHereFiles: spec.hubOnlyHere,
        state: computeHubState(spec.onHubFiles, spec.files),
        percent: computePercent(spec.onHubFiles, spec.onHubBytes, spec.files, spec.bytes),
        online: true,
        known: true,
        name: HUB_PLACE_NAME,
      },
    };
    const ya = spec.yandex;
    if (ya) {
      const missing = spec.files - spec.onHubFiles;
      const onYandex = ya.files - ya.onHubFiles;
      if (missing > 0 && !spec.unsent && (ya.inside || (onYandex > 0 && missing <= onYandex))) {
        places[HUB_PLACE_ID]!.yandex = spec.onHubFiles > 0 ? 'mixed' : 'only';
      }
    }

    let hasUnlistedDevice = false;
    if (spec.mapDevices) {
      for (let i = 0; i < spec.mapDevices.length; i += 1) {
        if (spec.mapDevices[i]!.files > 0 && !knownDeviceIds.has(spec.mapDevices[i]!.nodeId)) {
          hasUnlistedDevice = true;
          break;
        }
      }
    }

    for (let j = 0; j < deviceIndices.length; j += 1) {
      const di = deviceIndices[j]!;
      let stats: DriveStorageMapDevice | undefined;
      if (spec.mapDevices) {
        for (let k = 0; k < spec.mapDevices.length; k += 1) {
          if (spec.mapDevices[k]!.nodeId === di.id) {
            stats = spec.mapDevices[k];
            break;
          }
        }
      }
      const haveFiles = spec.mapDevices ? (stats ? stats.files : 0) : null;
      const haveBytes = spec.mapDevices ? (stats ? stats.bytes : 0) : null;
      const onlyHereFiles = spec.mapDevices && spec.mapFresh ? (stats ? stats.onlyHereFiles : 0) : null;

      let known = false;
      let mode: DriveStorageMode | null = null;
      let hasHigherNested = false;
      let hasExcludedNested = false;
      let inheritedFrom: string | undefined;
      if (spec.kind === 'album') {
        const hasAlbum = di.albumPolicyKnown;
        known = hasAlbum && !di.policyFailed;
        mode = hasAlbum ? (di.albumModeById.get(spec.rawId as string) ?? 'none') : null;
      } else {
        const hasFolder = di.folderPolicyKnown;
        known = hasFolder && !di.policyFailed;
        if (hasFolder) {
          if (spec.kind === 'root_files') {
            mode = di.rootFilesMode;
          } else {
            const fid = spec.rawId as string;
            const own = di.ownRuleByFolderId.get(fid);
            const anc = own === undefined ? ancestorRule(di, fid) : null;
            if (anc) inheritedFrom = anc.id;
            mode = own ?? anc?.mode ?? di.rootRuleMode ?? di.defaultMode;
            hasHigherNested = di.higherNestedTopFolders.has(fid);
            hasExcludedNested = di.excludedNestedTopFolders.has(fid);
          }
        }
      }

      const place: Place = {
        mode,
        haveFiles,
        haveBytes,
        onlyHereFiles,
        state: computeDeviceState(mode, haveFiles, spec.files, di.online, hasHigherNested, hasExcludedNested),
        percent: computePercent(haveFiles, haveBytes, spec.files, spec.bytes),
        online: di.online,
        known,
        name: di.name,
      };
      // The device's own count is left as sent: it still guards removing the copy from this device.
      // A hub with the numbers leaves what Yandex holds out of the count itself.
      if (ya && spec.unsent === undefined && (onlyHereFiles ?? 0) > 0 && onlyHereFiles! <= (ya.onlyHere.get(di.id) ?? 0)) place.onlyHereYandex = true;
      if (input.releasingKeys?.has(`${di.id}:${spec.id}`)) place.releasing = true;
      if (hasExcludedNested) place.hasExcludedNested = true;
      if (inheritedFrom !== undefined) place.inheritedFrom = inheritedFrom;
      places[di.id] = place;
    }

    const candidate: StorageRow = {
      id: spec.id,
      kind: spec.kind,
      name: spec.name,
      ownerName: spec.ownerName,
      files: spec.files,
      bytes: spec.bytes,
      unsafe: spec.unsafe,
      places,
    };
    if (ya) candidate.yandex = ya.inside ? 'inside' : 'holds';
    if (ya && ya.onHubFiles > 0) candidate.yandexOnHub = true;
    if (ya && spec.unsent) candidate.yandexUnsent = true;
    if (hasUnlistedDevice) candidate.hasUnlistedDevice = true;
    if (spec.mapParentId) candidate.mapParentId = spec.mapParentId;
    if (spec.parentId) {
      candidate.parentId = spec.parentId;
      candidate.depth = spec.depth ?? 1;
    }
    if (spec.hub) {
      candidate.hubRule = spec.hub.rule;
      candidate.belowRequiredFiles = spec.hub.belowRequiredFiles;
      candidate.noDeviceFiles = spec.hub.noDeviceFiles;
    }
    rows.push(reuseIfUnchanged(prevById.get(spec.id), candidate));
  };

  if (input.storageMap) {
    const map = input.storageMap;
    const mapFresh = input.storageMapFresh !== false;
    const rulesOn = hubFeatures(map).rules;
    const known = hubTellsYandex(map.folders);
    const yandex = yandexParts(map.folders, known ? yandexRowIds(map.folders) : input.yandexFolderIds ?? null);
    for (const { item: f, depth } of treeOrder(map.folders)) {
      const ya = f.folderId === null ? undefined : yandex.get(f.folderId);
      // Files of a Yandex Disk folder are stored there: no claim about their copies, and none below a rule.
      const inside = ya?.inside === true;
      // A hub without the numbers counts those files like any other; with them its counts are right as sent.
      const others = (count: number, onYandex: number | undefined) => (known ? count : Math.max(0, count - (onYandex ?? 0)));
      pushRow({
        id: f.folderId === null ? 'root_files' : `folder:${f.folderId}`,
        kind: f.folderId === null ? 'root_files' : 'folder',
        rawId: f.folderId,
        parentId: depth > 0 ? f.parentId : null,
        mapParentId: f.parentId ?? null,
        depth,
        name: f.name ?? '',
        ownerName: null,
        files: f.files,
        bytes: f.bytes,
        onHubFiles: f.onHubFiles,
        onHubBytes: f.onHubBytes,
        hubOnlyHere: mapFresh && (known || !inside) ? computeHubOnlyHere(f.onHubFiles, f.singleCopyFiles, f.devices) : null,
        singleCopy: f.singleCopyFiles,
        unsafe: !mapFresh || (inside && !known) ? null : others(f.unsafeFiles, ya?.unsafeFiles) > 0,
        unsent: known ? f.yandexUnconfirmedFiles : undefined,
        yandex: ya,
        mapDevices: f.devices,
        mapFresh,
        hub: rulesOn && f.folderId !== null
          ? {
            rule: effectiveHubRule(f.folderId),
            belowRequiredFiles: others(f.belowRequiredFiles ?? 0, ya?.belowRequiredFiles),
            noDeviceFiles: others(f.noDeviceFiles ?? 0, ya?.noDeviceFiles),
          }
          : undefined,
      });
    }
    if (shouldShowAlbums(map, input.devices, input.policies)) {
      const albums = (map.albums ?? []).slice().sort((a, b) => NAME_COLLATOR.compare(a.name, b.name));
      for (const a of albums) {
        pushRow({
          id: `album:${a.albumId}`,
          kind: 'album',
          rawId: a.albumId,
          name: a.name,
          ownerName: a.ownerName ?? null,
          files: a.files,
          bytes: a.bytes,
          onHubFiles: a.onHubFiles,
          onHubBytes: a.onHubBytes,
          hubOnlyHere: mapFresh ? computeHubOnlyHere(a.onHubFiles, a.singleCopyFiles, a.devices) : null,
          singleCopy: a.singleCopyFiles,
          unsafe: mapFresh ? a.unsafeFiles > 0 : null,
          mapDevices: a.devices,
          mapFresh,
        });
      }
    }
    return rows;
  }

  for (const f of sortFolders(input.safetyFolders ?? [])) {
    pushRow({
      id: f.folderId === null ? 'root_files' : `folder:${f.folderId}`,
      kind: f.folderId === null ? 'root_files' : 'folder',
      rawId: f.folderId,
      name: f.name ?? '',
      ownerName: null,
      files: f.files,
      bytes: f.bytes,
      onHubFiles: f.onHubFiles,
      onHubBytes: f.onHubBytes,
      hubOnlyHere: null,
      singleCopy: 0,
      unsafe: null,
      mapDevices: null,
      mapFresh: false,
    });
  }
  return rows;
}

/**
 * Another place counts as a reliable remaining copy only if it is the hub, or a device
 * whose mode for this row is known to be `full` (without excluded nested rules) and
 * which is not itself waiting for a release. Places in `on_demand`/`none` may drop
 * cached files at any time and therefore never count.
 */
export function isCountingPlace(id: string, place: Place): boolean {
  if (id === HUB_PLACE_ID) return true;
  return place.known && place.mode === 'full' && !place.releasing && !place.hasExcludedNested;
}

export function canRelease(row: StorageRow, placeId: string): CanReleaseResult {
  const target = row.places[placeId];
  if (!target || target.onlyHereFiles === null || target.haveFiles === null) {
    return { ok: false, why: 'unknown' };
  }
  if (target.onlyHereFiles > 0) return { ok: false, why: 'last_copy' };
  if (target.haveFiles <= 0) return { ok: true };

  let anyOtherHasFiles = Boolean(row.hasUnlistedDevice);
  let hasFullOnline = false;
  const fullOfflineNames: string[] = [];

  for (const [id, place] of Object.entries(row.places)) {
    if (id === placeId) continue;
    const files = place.haveFiles ?? 0;
    if (files <= 0) continue;
    anyOtherHasFiles = true;
    if (!isCountingPlace(id, place)) continue;
    if (files >= row.files) {
      if (place.online) hasFullOnline = true;
      else fullOfflineNames.push(place.name ?? id);
    }
  }

  if (hasFullOnline) return { ok: true };
  if (fullOfflineNames.length > 0) return { ok: 'warn', offline: fullOfflineNames };
  if (!anyOtherHasFiles) return { ok: false, why: 'last_copy' };
  return { ok: false, why: 'unknown' };
}

/** The map parent of a row (as sent), or null. */
function rowParentKey(r: StorageRow): string | null {
  const raw = r.mapParentId ?? r.parentId ?? null;
  return raw ? `folder:${raw}` : null;
}

/**
 * Rows for which `want` holds and that have no ancestor for which it holds: the maximal subtrees.
 * Row bytes are inclusive of the subtree, so a wanted row under a wanted ancestor is already inside it.
 * A row under a non-wanted parent counts; an orphan (parent not in the list) is a root; in a parent loop the member
 * with the lowest id is the root.
 */
export function maximalRows(rows: readonly StorageRow[], want: (r: StorageRow) => boolean): StorageRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const parent = new Map<string, string | null>();
  for (const r of rows) {
    const k = rowParentKey(r);
    parent.set(r.id, k !== null && k !== r.id && byId.has(k) ? k : null);
  }
  // Cut each parent loop at its lowest id.
  const state = new Map<string, number>();
  for (const r of rows) {
    if (state.has(r.id)) continue;
    const path: string[] = [];
    let cur: string | null = r.id;
    while (cur !== null && !state.has(cur)) {
      state.set(cur, 1);
      path.push(cur);
      cur = parent.get(cur) ?? null;
    }
    if (cur !== null && state.get(cur) === 1 && path.includes(cur)) {
      const loop = path.slice(path.indexOf(cur));
      const root = loop.reduce((a, b) => (b < a ? b : a));
      parent.set(root, null);
    }
    for (const id of path) state.set(id, 2);
  }
  const out: StorageRow[] = [];
  for (const r of rows) {
    if (!want(r)) continue;
    let cur = parent.get(r.id) ?? null;
    let covered = false;
    while (cur !== null) {
      if (want(byId.get(cur)!)) { covered = true; break; }
      cur = parent.get(cur) ?? null;
    }
    if (!covered) out.push(r);
  }
  return out;
}

/** Rows below `row` in the map tree (any depth). */
export function descendantsOf(rows: readonly StorageRow[], row: StorageRow): StorageRow[] {
  const kids = new Map<string, StorageRow[]>();
  for (const r of rows) {
    const k = rowParentKey(r);
    if (k === null) continue;
    const list = kids.get(k);
    if (list) list.push(r);
    else kids.set(k, [r]);
  }
  const out: StorageRow[] = [];
  const seen = new Set<string>([row.id]);
  const stack = [...(kids.get(row.id) ?? [])];
  while (stack.length) {
    const r = stack.pop()!;
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
    stack.push(...(kids.get(r.id) ?? []));
  }
  return out;
}

/** Some subfolder has a device mode or a hub rule different from this row's: changing the row would not reach it. */
export function nestedDiffers(rows: readonly StorageRow[], row: StorageRow): boolean {
  const hubMode = (r: StorageRow) => `${r.hubRule?.mode ?? 'keep'}:${r.hubRule?.allowSingleCopy === true}`;
  for (const d of descendantsOf(rows, row)) {
    if (hubMode(d) !== hubMode(row)) return true;
    for (const [id, p] of Object.entries(row.places)) {
      if (id === HUB_PLACE_ID) continue;
      const dp = d.places[id];
      if (dp && p.mode !== null && dp.mode !== null && dp.mode !== p.mode) return true;
    }
  }
  return false;
}

/** Bytes a device is set to keep in full: each maximal `full` subtree once. */
export function fullBytes(rows: readonly StorageRow[], placeId: string): number {
  return maximalRows(rows, (r) => r.places[placeId]?.mode === 'full').reduce((sum, r) => sum + r.bytes, 0);
}
