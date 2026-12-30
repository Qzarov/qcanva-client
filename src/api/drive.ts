import { API_BASE, ApiError, getAccessToken, request } from './client';
import { createUploadXhr } from './upload-xhr';
import { uploadNativelyOr } from './native-upload';
import { type MessageKey, useI18n } from '../composables/useI18n';
import { planErrorText } from './plan-errors';
import type { HubBody, HubResponse, ItemOf, Override, Refine } from './hub-types';

export type DriveSlice = 'all' | 'media' | 'files' | 'docs';
export type DriveSort = 'name' | 'date' | 'size';
export type DriveOrder = 'asc' | 'desc';
export type DriveFolderRole = 'owner' | 'editor' | 'viewer';

export type DriveItemKind =
  | 'folder'
  | 'canvas'
  | 'text-document'
  | 'html-document'
  | 'board'
  | 'sheet'
  | 'wishlist'
  | 'file'
  | 'photo'
  | 'video';

type GeneratedDriveFolderResponse = HubResponse<'/api/drive/folders/{id}', 'get'>;
type GeneratedDriveFolderNode = GeneratedDriveFolderResponse['folder'];

export type DriveFolderNode = Refine<
  GeneratedDriveFolderNode,
  {
    role: DriveFolderRole;
    createdAt?: string;
    updatedAt?: string;
  }
>;

export type DriveBreadcrumb = ItemOf<GeneratedDriveFolderResponse['path']>;

export type DriveFolderCounts = GeneratedDriveFolderResponse['counts'];

/** Everything in the folder's whole subtree. Older hubs omit it. */
export type DriveFolderTotals = GeneratedDriveFolderResponse['totals'];

export type DriveFolderResponse = Override<
  Refine<GeneratedDriveFolderResponse, { totals?: DriveFolderTotals }>,
  {
    folder: DriveFolderNode; // расходится со схемой хаба: GeneratedDriveFolderResponse['folder']
  }
>;

type GeneratedDriveItemsResponse = HubResponse<'/api/drive/folders/{id}/items', 'get'>;
type GeneratedDriveItem = ItemOf<GeneratedDriveItemsResponse['items']>;

export type DriveThumbLink = { status: 'ready'; url: string } | { status: 'pending' } | { status: 'none' };

export type DriveItem = Override<
  Refine<
    GeneratedDriveItem,
    {
      kind: DriveItemKind;
      placed?: boolean;
      parentId?: string | null;
    }
  >,
  {
    // Хаб теперь всегда шлёт эти поля, но старые хабы и фикстуры их опускают.
    hash?: string | null; // расходится со схемой хаба: string | null (обязательное)
    mediaProcessed?: boolean; // расходится со схемой хаба: boolean (обязательное)
    videoRendition?: boolean; // расходится со схемой хаба: boolean (обязательное)
  }
> & {
  deletedAt?: string | null; // нет в схеме хаба
  snippet?: string | null; // нет в схеме хаба
};

export type DriveItemsResponse = Override<
  GeneratedDriveItemsResponse,
  {
    items: DriveItem[]; // расходится со схемой хаба: GeneratedDriveItem[]
  }
>;

export type DriveSearchResponse = Override<
  HubResponse<'/api/drive/search', 'get'>,
  {
    items: DriveItem[]; // расходится со схемой хаба: HubResponse<'/api/drive/search', 'get'>['items']
  }
>;

export interface DriveItemsQuery {
  slice?: DriveSlice;
  sort?: DriveSort;
  order?: DriveOrder;
  cursor?: string | null;
  limit?: number;
}

export interface DriveSearchQuery {
  q: string;
  slice?: DriveSlice;
  folderId?: string | null;
  cursor?: string | null;
  limit?: number;
}

export type DriveDeviceKind = 'cloud' | 'home' | 'pc' | 'phone';
export type DriveStorageMode = 'full' | 'on_demand' | 'none';

type GeneratedDeviceFolder = ItemOf<ItemOf<HubResponse<'/api/drive/devices', 'get'>['nodes']>['folders']>;

/** One storage rule of a device with the folder name resolved by the hub. */
export type DriveDeviceFolder = Refine<
  GeneratedDeviceFolder,
  {
    /**
     * The top-level drive folder the rule folder sits in (itself when top-level);
     * null for the root rule or an inaccessible folder. Missing on older hubs.
     */
    topFolderId?: string | null;
    /** Folder names from the top-level folder down to the rule folder; null when unknown. */
    path?: string[] | null;
    mode: DriveStorageMode;
  }
>;

export type DriveSyncState = 'synced' | 'syncing' | 'waiting' | 'paused' | 'error' | 'logged_out';
export type DriveRejectedReason = 'too_large' | 'quota' | 'refused';

// схема хаба не описывает ответ
export interface DriveRejectedItem {
  name: string;
  path: string;
  sizeBytes: number;
  reason: DriveRejectedReason | string;
  limitBytes?: number | null;
}

/** What the device agent last reported about its sync. Missing on older hubs. */
// схема хаба не описывает ответ
export interface DriveDeviceSyncStatus {
  state: DriveSyncState | string;
  pendingFiles?: number | null;
  pendingBytes?: number | null;
  lastSyncAt?: string | null;
  lastError?: string | null;
  version?: string | null;
  /** ISO timestamp when the device signed out. */
  loggedOutAt?: string | null;
  /** Average transfer speed over about 60 s, bytes per second. Older agents omit it. */
  speedBps?: number | null;
  /** When the pending count last went down (ISO); null: no progress yet. Older agents omit it. */
  lastProgressAt?: string | null;
  /** Pending files whose bytes are only on offline devices. Older agents omit it (unknown). */
  blockedFiles?: number | null;
  /** Their total size in bytes. Older agents omit it. */
  blockedBytes?: number | null;
  /** Local files the hub refused to take. Older agents omit it. */
  rejectedFiles?: number | null;
  rejectedBytes?: number | null;
  /** Items refused by the hub (up to 20). */
  rejected?: DriveRejectedItem[] | null;
  /** Where the files being fetched come from. Older agents and hubs omit it; display only. */
  download?: DriveDownloadSource | null;
}

// P5b: matches the hub's `DeviceDownload` (devices.service.ts, flag `downloadSource`); the openapi shows `syncStatus` as a bare object
export interface DriveDownloadSource {
  activeFiles: number;
  fromHub: number;
  fromPeers: number;
  /** Only for a live device of the same owner. */
  sourceNodeId?: string | null;
}

export interface DriveNodeCapabilities {
  storage?: boolean;
  mediaPrep?: boolean;
  transcode?: boolean;
  mlCompute?: boolean;
  /** P5b: the service can prove a copy to the hub (spec 6.1). The hub passes the key through once its capability keys list it. Missing on a device = an old service, but only once some device reports it (see `devicesWithoutProof`). */
  hubProof?: boolean;
  /** P5b: the service knows the «not on Q Hub» rules, so the hub may refuse its uploads with `hub_rule_device_only`. */
  hubRules?: boolean;
}

type GeneratedDevice = ItemOf<HubResponse<'/api/drive/devices', 'get'>['nodes']>;

/** A storage device of the owner, as the hub lists it (revoked devices are never listed). */
export type DriveDevice = Override<
  Refine<
    GeneratedDevice,
    {
      kind: DriveDeviceKind;
      syncStatusAt?: string | null;
      defaultMode?: 'full' | 'on_demand';
      rootFiles?: DriveStorageMode | null;
    }
  >,
  {
    /** Sync status fields need the hub with the device status (Qzarov/canvas-server-back#41). */
    syncStatus?: DriveDeviceSyncStatus | null; // расходится со схемой хаба: Record<string, never> | null
    folders?: DriveDeviceFolder[]; // расходится со схемой хаба: GeneratedDevice['folders']
    /** Optional on older hubs; individual capability flags may be omitted until reported. */
    capabilities?: DriveNodeCapabilities; // расходится со схемой хаба: свойства без required стали обязательными при --properties-required-by-default
  }
> & {
  /** Read loosely (a possible top-level mark); today the hub marks a signed-out device in `syncStatus.state`. */
  state?: string;
};

/** A files-and-bytes pair of the safety summary. */
/** The numbers for connected (Yandex Disk) folders: absent on a hub without them or with folder rules off. */
type YandexKey = 'yandexConfirmedFiles' | 'yandexConfirmedBytes' | 'yandexUnconfirmedFiles' | 'yandexUnconfirmedBytes';

export type DriveSafetyCount = HubResponse<'/api/drive/safety', 'get'>['onHub'];

/** A device holding files that the hub has no copy of. */
type GeneratedSafetyDevice = ItemOf<HubResponse<'/api/drive/safety', 'get'>['notOnHub']['devices']>;
type OffHubKey = 'offHubOnlyHereFiles' | 'offHubOnlyHereBytes';
export type DriveSafetyDevice = Refine<Omit<GeneratedSafetyDevice, OffHubKey>, { kind: DriveDeviceKind | string }>
  & Partial<Pick<GeneratedSafetyDevice, OffHubKey>>; // расходится со схемой хаба: опционально для старых хабов

/**
 * "Are my files safe?" (GET /drive/safety, needs the hub with the safety summary).
 * `notOnHub` includes `nowhere`: files with no live copy anywhere.
 */
type DriveSafetyRequired = Override<
  Refine<
    HubResponse<'/api/drive/safety', 'get'>,
    {
      onHub: DriveSafetyCount;
      uploading: DriveSafetyCount;
    }
  >,
  {
    notOnHub: Override<
      HubResponse<'/api/drive/safety', 'get'>['notOnHub'],
      {
        devices: DriveSafetyDevice[];
        nowhere: DriveSafetyCount;
        onSignedOutDevices?: HubResponse<'/api/drive/safety', 'get'>['notOnHub']['onSignedOutDevices'];
      }
    >; // расходится со схемой хаба: onSignedOutDevices опционально для совместимости со старыми хабами
    /** Kept on devices by a «не на Q Hub» rule and never uploaded; an older hub does not count them apart. */
    deviceOnlyFiles?: HubResponse<'/api/drive/safety', 'get'>['deviceOnlyFiles']; // расходится со схемой хаба: опционально для старых хабов
    deviceOnlyBytes?: HubResponse<'/api/drive/safety', 'get'>['deviceOnlyBytes']; // расходится со схемой хаба: опционально для старых хабов
  }
>;

type GeneratedSafety = HubResponse<'/api/drive/safety', 'get'>;
type SafetyYandexKey = YandexKey | 'yandexOffHubFiles' | 'yandexOffHubBytes' | 'yandexDevices'
  | 'yandexUnconfirmedRuledFiles' | 'yandexUnconfirmedRuledBytes';
export type DriveSafety = Omit<DriveSafetyRequired, SafetyYandexKey> & Partial<Pick<GeneratedSafety, SafetyYandexKey>>;

type GeneratedSafetyFolders = HubResponse<'/api/drive/safety/folders', 'get'>;
type GeneratedSafetyFolder = ItemOf<GeneratedSafetyFolders['folders']>;

/** The two hub-rule counts are optional: an older hub does not send them. */
type SafetyFolderOptional = 'belowRequiredFiles' | 'noDeviceFiles' | 'externalProvider' | YandexKey;
export type DriveSafetyFolderItem = Omit<GeneratedSafetyFolder, SafetyFolderOptional>
  & Partial<Pick<GeneratedSafetyFolder, SafetyFolderOptional>>;

export type DriveSafetyFoldersResponse = Omit<GeneratedSafetyFolders, 'folders'> & { folders: DriveSafetyFolderItem[] };

type GeneratedStorageMap = HubResponse<'/api/drive/storage-map', 'get'>;
type GeneratedStorageMapFolder = ItemOf<GeneratedStorageMap['folders']>;
type HubFolderKey = 'parentId' | 'effectiveHubRule' | 'hubRule' | 'belowRequiredFiles' | 'noDeviceFiles' | 'externalProvider' | YandexKey;
/** Without the hub-rule fields: an older hub does not send them, so `DriveStorageMapFolderHubFields` has them optional. */
export type DriveStorageMapFolder = Omit<GeneratedStorageMapFolder, HubFolderKey | 'devices'> & {
  devices: Array<Omit<ItemOf<GeneratedStorageMapFolder['devices']>, YandexKey>
    & Partial<Pick<ItemOf<GeneratedStorageMapFolder['devices']>, YandexKey>>>;
};
/**
 * Extra per-folder fields (optional: older hubs, or the feature is off). Picked from the generated schema, so a
 * rename in the hub breaks the build. Every row carries the counts of its whole subtree; `parentId` is null at top level.
 */
export type DriveStorageMapFolderHubFields = Partial<Pick<GeneratedStorageMapFolder, HubFolderKey>>;
export type DriveStorageMapAlbum = ItemOf<GeneratedStorageMap['albums']>;
/** The hub leaves signed-out devices out of the map; a `state: 'logged_out'` here, if ever sent, is read loosely and never counts as a copy. */
type GeneratedStorageMapDevice = ItemOf<GeneratedStorageMapFolder['devices']>;
export type DriveStorageMapDevice = Omit<GeneratedStorageMapDevice, YandexKey> & Partial<Pick<GeneratedStorageMapDevice, YandexKey>>
  & { state?: string };

// Matches the hub (docs/api/hub-rules.md, folder-hub-rule.*.ts).
export type DriveHubRuleMode = 'keep' | 'device_only';

/** A rule row as the hub stores it; `storage-map` shows a root folder's own rule in this shape (or null). */
export interface DriveHubRuleOwn {
  mode: DriveHubRuleMode;
  allowSingleCopy: boolean;
}

/**
 * The rule as the client reads it from a row: the own rule from `storage-map`, or the effective one from the
 * GET route. `fromFolderId` and `requiredCopies` come only with the GET route, so both are optional here.
 */
export interface DriveHubRuleEffective extends DriveHubRuleOwn {
  /** The folder that carries the rule (GET `effective` only). */
  fromFolderId?: string | null;
  /** 2, 1 with `allowSingleCopy`, 0 for `keep` (top level of the GET answer; copied in by `normalizeHubRule`). */
  requiredCopies?: number;
}

/** Which hub features are on. Missing on older hubs: then every one is off. */
export type DriveHubFeatures = Partial<GeneratedStorageMap['features']>;

type StorageMapBase = Override<
  GeneratedStorageMap,
  {
    /** Older hubs before album subscriptions may omit `albums`. */
    albums?: DriveStorageMapAlbum[]; // расходится со схемой хаба: свойства без required стали обязательными при --properties-required-by-default
  }
>;

/** An older hub sends neither the hub-rule fields of `folders`, nor `features`, nor `foldersTruncated`. */
export type DriveStorageMap = Omit<StorageMapBase, 'folders' | 'features' | 'foldersTruncated'> & {
  folders: Array<DriveStorageMapFolder & DriveStorageMapFolderHubFields>;
  features?: DriveHubFeatures;
} & Partial<Pick<GeneratedStorageMap, 'foldersTruncated'>>;

export interface DriveHubRule {
  folderId: string;
  /** The folder's own rule row, or null when it inherits. */
  own: DriveHubRuleOwn | null;
  effective: (DriveHubRuleOwn & { fromFolderId: string | null }) | null;
  /** 2 for `device_only`, 1 with `allowSingleCopy`, 0 for `keep` and no rule. */
  requiredCopies: number;
}

export interface PutHubRuleBody {
  mode: DriveHubRuleMode;
  allowSingleCopy?: boolean;
}

export interface DriveHubRulePreview {
  /** Older hubs omit the number of confirmed cloud files still stored on Q Hub. */
  cloudOnHubFiles?: HubResponse<'/api/drive/folders/{folderId}/hub-rule/preview', 'get'>['cloudOnHubFiles'];
  totalFiles: number;
  onHubFiles: number;
  onHubBytes: number;
  readyFiles: number;
  readyBytes: number;
  waitingFiles: number;
  waitingBytes: number;
  exemptFiles: number;
  requiredCopies: number;
  devicesCounted: number;
}

export interface DriveHubRulePreviewParams {
  mode: DriveHubRuleMode;
  allowSingleCopy?: boolean;
}

// P5b: matches the hub openapi (logout-impact); regenerate once the hub's P5b schema is merged
export interface DriveLogoutImpactSample {
  fileId: string;
  name: string;
  path: string;
  copiesAfter: number;
  required: number;
  /** Shown per file when present (older hubs omit it). */
  sizeBytes?: number;
  /** The file is in the trash. Absent on a hub that does not say. */
  trashed?: boolean;
}

// P5b: matches the hub openapi (logout-impact); regenerate once the hub's P5b schema is merged
export interface DriveLogoutImpactGroup {
  files: number;
  bytes: number;
  sample: DriveLogoutImpactSample[];
}

// P5b: matches the hub openapi (logout-impact); regenerate once the hub's P5b schema is merged
export interface DriveLogoutImpact {
  nodeId: string;
  belowRequired: DriveLogoutImpactGroup;
  toZero: DriveLogoutImpactGroup;
  truncated: boolean;
}

/** A place in a move: the hub or a device. */
// P5b: matches the hub openapi (moves); regenerate once the hub's P5b schema is merged
export type DriveMovePlace = { kind: 'hub' } | { kind: 'device'; nodeId: string };

// P5b: matches the hub openapi (moves); regenerate once the hub's P5b schema is merged
export interface CreateMoveBody {
  folderId: string;
  from: DriveMovePlace;
  to: DriveMovePlace;
  allowSingleCopy?: boolean;
}

// P5b: matches the hub openapi (moves); regenerate once the hub's P5b schema is merged
export type DriveMoveState = 'copying' | 'verified' | 'releasing' | 'done' | 'failed' | 'cancelled';

// P5b: matches the hub openapi (moves); regenerate once the hub's P5b schema is merged
export type DriveMoveBlockedBy = 'target_offline' | 'source_offline' | 'waiting_copies' | 'quota' | 'source_last_copy' | 'source_not_freeing';

type GeneratedHubRuleOnStop = NonNullable<HubResponse<'/api/drive/moves/{id}', 'get'>['hubRuleOnStop']>;
/** What a stop of a move to Q Hub does to the folder. `scope` (with `device_only`: what goes back) is missing on an older hub and reads as the folder. */
export type DriveHubRuleOnStop = Omit<GeneratedHubRuleOnStop, 'scope'> & Partial<Pick<GeneratedHubRuleOnStop, 'scope'>>;

// P5b: matches the hub openapi (moves); regenerate once the hub's P5b schema is merged
export interface DriveMove {
  id: string;
  state: DriveMoveState;
  from: DriveMovePlace;
  to: DriveMovePlace;
  progress: { files: number; bytes: number; verifiedFiles: number; verifiedBytes: number };
  blockedBy?: DriveMoveBlockedBy | null;
  stuckFiles?: number | null;
  /** The folder being moved: names the card and keeps a second move off the same tree. */
  folderId?: string;
  /** True once any source file may have been freed; never reset. Absent: nothing is known about the source. */
  releaseStarted?: boolean;
  /** A move to Q Hub: what a stop does (active) or did (cancelled) to the folder's hub rule. */
  hubRuleOnStop?: DriveHubRuleOnStop | null;
  /** Why the move failed (docs/api/storage-move.md). */
  error?: { code: string } | null;
  finishedAt?: string | null;
  /** Service files (`resourceKind` set): not part of the move. */
  exemptFiles?: number;
  /** In `releasing` and `done`: downloaded copies the move does not free. Never to be shown as freed. */
  leftOnSourceFiles?: number;
  leftOnSourceBytes?: number;
  /** Files of the move with no copy left anywhere (no live device, not on Q Hub). Not counted in `stuckFiles`. */
  lostFiles?: number;
}

// P5b: matches the hub openapi (free-up preview); regenerate once the hub's P5b schema is merged
export interface DriveFreeUpReceiver {
  nodeId: string;
  name: string;
  kind: DriveDeviceKind;
  online: boolean;
  /** The hub does not know a device's free space: always null today. */
  freeBytes: number | null;
}

// P5b: matches the hub openapi (free-up preview); regenerate once the hub's P5b schema is merged
export interface DriveFreeUpPreview {
  files: number;
  bytes: number;
  freeableFiles: number;
  freeableBytes: number;
  lastCopyFiles: number;
  lastCopyBytes: number;
  belowRequiredAfterFiles: number;
  requiredCopies: number;
  receivers: DriveFreeUpReceiver[];
  /** Subfolders with their own setting: not part of the estimate, not freed. Absent on a hub that does not count them. */
  excludedSubfolders?: number;
  /** Stay for lack of device copies though a connected Yandex Disk folder holds them; only with folder rules. */
  cloudFiles?: number;
  cloudBytes?: number;
}

type GeneratedStorageRule = ItemOf<HubResponse<'/api/drive/devices/{id}/policy', 'get'>['rules']>;

export type DriveStorageRule = Refine<GeneratedStorageRule, { mode: DriveStorageMode }>;

type GeneratedDevicePolicy = HubResponse<'/api/drive/devices/{id}/policy', 'get'>;

export type DriveDeviceSubscription = ItemOf<GeneratedDevicePolicy['subscriptions']>;

export type DriveDevicePolicy = Override<
  Refine<
    GeneratedDevicePolicy,
    {
      rootFiles?: DriveStorageMode | null;
      /** Derived by the hub from the device kind; a root rule overrides it. */
      defaultMode: 'full' | 'on_demand';
      rules: DriveStorageRule[];
    }
  >,
  {
    /** Missing on hubs without album/folder subscriptions. */
    subscriptions?: DriveDeviceSubscription[]; // расходится со схемой хаба: свойства без required стали обязательными при --properties-required-by-default
  }
>;

type GeneratedPutDevicePolicyBody = HubBody<'/api/drive/devices/{id}/policy', 'put'>;

export type DrivePolicySubscriptionInput = ItemOf<GeneratedPutDevicePolicyBody['subscriptions']>;

export type PutDevicePolicyBody = Override<
  Refine<
    GeneratedPutDevicePolicyBody,
    {
      rules: DriveStorageRule[];
    }
  >,
  {
    /** Null follows the root rule; omitted by legacy callers that send only `rules`. */
    rootFiles?: DriveStorageMode | null; // расходится со схемой хаба: свойства без required стали обязательными при --properties-required-by-default
    /** Applied pointwise on the hub; included only when modifying subscriptions. */
    subscriptions?: DrivePolicySubscriptionInput[]; // расходится со схемой хаба: свойства без required стали обязательными при --properties-required-by-default
  }
>;

type GeneratedLostResponse = HubResponse<'/api/drive/safety/lost', 'get'>;

export type DriveLostItem = ItemOf<GeneratedLostResponse['items']>;

export type DriveLostResponse = Refine<
  GeneratedLostResponse,
  {
    total?: number;
    items: DriveLostItem[];
  }
>;

type GeneratedUnderReplicatedResponse = HubResponse<'/api/drive/replication/under', 'get'>;

export type DriveUnderReplicatedItem = ItemOf<GeneratedUnderReplicatedResponse['items']>;

export type DriveUnderReplicatedResponse = Refine<
  GeneratedUnderReplicatedResponse,
  {
    /** All files without a keeper copy, independent of the cursor. Missing on older hubs. */
    total?: number;
    items: DriveUnderReplicatedItem[];
  }
>;

export type DriveReplicaState = 'present' | 'verified' | 'evicting' | 'evicted';

type GeneratedFileReplica = ItemOf<HubResponse<'/api/drive/files/{id}/meta', 'get'>['replicas']>;

export type DriveFileReplica = Refine<
  GeneratedFileReplica,
  {
    kind: DriveDeviceKind | string;
    state: DriveReplicaState | string;
  }
>;

type GeneratedFileMeta = HubResponse<'/api/drive/files/{id}/meta', 'get'>;

export type DriveFileMeta = Override<
  Refine<
    GeneratedFileMeta,
    {
      /** Where the bytes can come from now: device kinds with a live copy, then "hub". */
      availableFrom?: string[];
      replicas: DriveFileReplica[];
    }
  >,
  {
    mime: string | null; // расходится со схемой хаба: string
    /**
     * Whether the hub's own storage holds the bytes. The hub sends a boolean;
     * the raw `blob.hubCopy` states are accepted too, `evicting` meaning "no".
     */
    hubCopy?: boolean | 'present' | 'evicting' | 'absent' | null; // расходится со схемой хаба: boolean
  }
>;

/** Kinds a user can pair: home server, PC, phone. */
export type DrivePairableKind = Exclude<DriveDeviceKind, 'cloud'>;

export type DrivePairingCode = HubResponse<'/api/drive/devices/pairing-codes', 'post'>;

type GeneratedPairingCodeBody = HubBody<'/api/drive/devices/pairing-codes', 'post'>;

export type DriveCreatePairingCodeBody = Override<
  Refine<
    GeneratedPairingCodeBody,
    {
      name?: string;
      kind?: DrivePairableKind;
    }
  >,
  {
    folderId?: string | null; // расходится со схемой хаба: string
  }
>;

type GeneratedTrashLostBody = HubBody<'/api/drive/safety/lost/trash', 'post'>;

export type DriveTrashLostBody = Refine<
  GeneratedTrashLostBody,
  {
    all?: boolean;
    fileIds?: string[];
  }
>;

export type DriveFileTextBody = HubBody<'/api/drive/files/{id}/text', 'put'>;

export type DriveFileTextResponse = Override<
  Refine<
    HubResponse<'/api/drive/files/{id}/text', 'put'>,
    { kind: DriveItemKind }
  >,
  {
    folderId: string | null; // расходится со схемой хаба: string | null | undefined
    mime: string | null; // расходится со схемой хаба: string | null | undefined
  }
>;

export type DriveBindTextDocumentResponse = HubResponse<'/api/drive/files/{id}/bind-text-document', 'post'>;

export type UploadConflictMode = 'keep-both' | 'replace';
export type DriveCheckUploadConflictsResponse = HubResponse<'/api/drive/folders/{id}/files/check-conflicts', 'post'>;
export type UploadConflictInfo = ItemOf<DriveCheckUploadConflictsResponse['conflicts']>;

/**
 * A device counts as online when the hub heard from it within this window.
 * A running agent talks to the hub at least once a minute, so three missed
 * minutes mean its service is stopped or the PC is gone.
 */
export const DEVICE_ONLINE_WINDOW_MS = 3 * 60 * 1000;

export function isDeviceOnline(lastSeenAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!lastSeenAt) return false;
  const seen = Date.parse(lastSeenAt);
  return Number.isFinite(seen) && now - seen <= DEVICE_ONLINE_WINDOW_MS;
}

/**
 * Replicas that actually hold the bytes. `evicting` is already promised away
 * and `evicted` is gone, so neither may be shown as a copy.
 */
export function liveReplicas(replicas: DriveFileReplica[] | null | undefined): DriveFileReplica[] {
  return (replicas ?? []).filter((r) => r.state === 'present' || r.state === 'verified');
}

/** True when the hub itself holds the bytes; `evicting`, `absent` and `false` mean it does not. */
export function hubHoldsCopy(meta: Pick<DriveFileMeta, 'hubCopy' | 'availableFrom'> | null | undefined): boolean {
  if (!meta) return false;
  const flag = meta.hubCopy;
  if (flag === true || flag === 'present') return true;
  if (flag === false || flag === 'evicting' || flag === 'absent') return false;
  return Array.isArray(meta.availableFrom) && meta.availableFrom.includes('hub');
}

export interface UploadHandle {
  promise: Promise<{ items: DriveItem[] }>;
  abort: () => void;
}

export interface UploadOptions {
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  onConflict?: UploadConflictMode;
}

function buildUploadUrl(folderId: string, onConflict?: UploadConflictMode): string {
  const base = (API_BASE || '').replace(/\/+$/, '');
  const qs = onConflict ? `?onConflict=${encodeURIComponent(onConflict)}` : '';
  return `${base}/drive/folders/${encodeURIComponent(folderId)}/files${qs}`;
}

function buildQueryString(params: Record<string, string | number | undefined | null>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  }
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

/**
 * Resolves server's relative download URL (/api/drive/files/...) to an absolute URL
 * sharing the same host/base as API_BASE, avoiding duplicate /api/api prefixes.
 */
export function resolveDownloadUrl(url: string, apiBase: string = API_BASE): string {
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  let base = (apiBase || '').replace(/\/+$/, '');
  if (base.endsWith('/api') && url.startsWith('/api/')) {
    base = base.slice(0, -4);
  }
  if (base.startsWith('http://') || base.startsWith('https://')) {
    return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
  }
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : '';
  const combined = `${base}${url.startsWith('/') ? '' : '/'}${url}`;
  return `${origin}${combined.startsWith('/') ? '' : '/'}${combined}`;
}

/**
 * Appends `inline=1` to Hub `/api/drive/files/...` URLs when not already present,
 * so inline `<video>` and `<img>` playback gets `Content-Disposition: inline`,
 * resolved `video/*` `Content-Type`, `X-Accel-Buffering: no`, and caching headers.
 */
export function withInlineParam(url: string): string {
  if (!url || !url.includes('/api/drive/files/')) return url;
  const hashIdx = url.indexOf('#');
  const withoutHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const hashPart = hashIdx >= 0 ? url.slice(hashIdx) : '';
  const qIdx = withoutHash.indexOf('?');
  const base = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const query = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : '';
  const params = new URLSearchParams(query);
  if (!params.has('inline')) {
    params.set('inline', '1');
  }
  const qs = params.toString();
  return `${base}${qs ? `?${qs}` : ''}${hashPart}`;
}

export function downloadFileFromUrl(absoluteUrl: string, filename?: string): void {
  const link = document.createElement('a');
  link.href = absoluteUrl;
  link.style.display = 'none';
  if (filename) {
    link.download = filename;
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function formatFileSize(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || isNaN(bytes)) return '';
  const { t, locale } = useI18n();
  if (bytes < 1024) return `${bytes} ${t('driveUnitB')}`;
  const units = [
    t('driveUnitKB'),
    t('driveUnitMB'),
    t('driveUnitGB'),
    t('driveUnitTB'),
  ];
  let u = -1;
  let size = bytes;
  while (size >= 1024 && u < units.length - 1) {
    size /= 1024;
    u++;
  }
  const formatted = size.toLocaleString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
  return `${formatted} ${units[u]}`;
}

export function getFileExtension(name: string): string {
  if (!name || !name.includes('.')) return 'FILE';
  const parts = name.split('.');
  const ext = parts[parts.length - 1]?.trim().toUpperCase();
  if (!ext || ext.length > 8) return 'FILE';
  return ext;
}

/**
 * A file into a folder's Drive. In the Android app a single picked file goes
 * through the app's background queue (native-upload.ts): it keeps going with
 * the app left or the screen off. Otherwise the page's own request.
 */
export function uploadFile(
  folderId: string,
  files: File | File[],
  optionsOrProgress?: ((percent: number) => void) | UploadOptions
): UploadHandle {
  const single = Array.isArray(files) ? (files.length === 1 ? files[0]! : null) : files;
  const onProgress = typeof optionsOrProgress === 'function' ? optionsOrProgress : optionsOrProgress?.onProgress;
  const signal = typeof optionsOrProgress === 'object' ? optionsOrProgress?.signal : undefined;
  const onConflict = typeof optionsOrProgress === 'object' ? optionsOrProgress?.onConflict : undefined;
  if (!single || signal) return xhrUploadFile(folderId, files, optionsOrProgress);
  const token = getAccessToken();
  return uploadNativelyOr(
    single,
    {
      url: buildUploadUrl(folderId, onConflict),
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      mode: 'multipart',
      field: 'file',
      contentType: single.type || 'application/octet-stream',
    },
    (status, text) => parseUploadAnswer(status, text),
    () => xhrUploadFile(folderId, files, optionsOrProgress),
    onProgress,
    () => new ApiError(0, useI18n().t('driveUploadCancelled')),
  );
}

const GENERIC_413_MESSAGES = new Set([
  'payload too large',
  'request entity too large',
  'entity too large',
  'http 413',
  '413',
]);

export function isGeneric413Message(message: string): boolean {
  return GENERIC_413_MESSAGES.has(message.trim().toLowerCase());
}

export function isHtml413Response(bodyText: string, contentType?: string | null): boolean {
  if (contentType && contentType.toLowerCase().includes('text/html')) return true;
  const lower = bodyText.trim().toLowerCase();
  if (!lower) return false;
  return (
    lower.startsWith('<!doctype') ||
    lower.startsWith('<html') ||
    lower.includes('<html') ||
    lower.includes('413 request entity too large') ||
    lower.includes('nginx')
  );
}

/**
 * Formats an HTTP 413 upload error from JSON (`limitBytes` / `message`), HTML proxy pages,
 * or a generic fallback without falsely claiming a hardcoded 2 GB limit when details exist.
 */
export function formatUpload413Error(
  bodyText: string,
  contentType?: string | null,
  t: (key: MessageKey) => string = useI18n().t,
): string {
  const raw = (bodyText ?? '').trim();
  const isHtmlContentType = Boolean(contentType && contentType.toLowerCase().includes('text/html'));

  if (!isHtmlContentType && raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.limitBytes === 'number' && Number.isFinite(parsed.limitBytes) && parsed.limitBytes > 0) {
          return t('driveUploadExceedsLimit').replace('{size}', formatFileSize(parsed.limitBytes));
        }
        if (typeof parsed.message === 'string') {
          const msg = parsed.message.trim();
          if (msg && !isGeneric413Message(msg)) {
            return msg;
          }
        }
      }
    } catch {
      // Not JSON — fall through to HTML / plain-text checks
    }
  }

  if (isHtml413Response(raw, contentType)) {
    return t('driveUploadProxyTooLarge');
  }

  if (raw && !raw.startsWith('{') && !raw.startsWith('[') && !isGeneric413Message(raw)) {
    return raw;
  }

  return t('driveUploadTooLarge');
}

/** The hub's answer to an upload, as the page's own request reads it. */
export function parseUploadAnswer(status: number, text: string, contentType?: string | null): { items: DriveItem[] } {
  let body: any = {};
  try { body = JSON.parse(text || '{}'); } catch { /* empty */ }
  if (status >= 200 && status < 300) return body && typeof body === 'object' ? body : { items: [] };
  if (status === 0) throw new ApiError(0, useI18n().t('driveUploadNetworkError'));
  const message = status === 413
    ? (planErrorText(body) || formatUpload413Error(text, contentType, useI18n().t))
    : (planErrorText(body) || body?.message || `HTTP ${status}`);
  throw new ApiError(status, message, body);
}

function xhrUploadFile(
  folderId: string,
  files: File | File[],
  optionsOrProgress?: ((percent: number) => void) | UploadOptions
): UploadHandle {
  // Not CapacitorHttp's: it would read the whole file into memory (upload-xhr.ts).
  const xhr = createUploadXhr();
  const onProgress = typeof optionsOrProgress === 'function' ? optionsOrProgress : optionsOrProgress?.onProgress;
  const signal = typeof optionsOrProgress === 'object' ? optionsOrProgress?.signal : undefined;
  const onConflict = typeof optionsOrProgress === 'object' ? optionsOrProgress?.onConflict : undefined;

  const promise = new Promise<{ items: DriveItem[] }>((resolve, reject) => {
    const url = buildUploadUrl(folderId, onConflict);

    xhr.open('POST', url, true);

    const token = getAccessToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (e: ProgressEvent) => {
        if (e.lengthComputable && e.total > 0) {
          const percent = Math.round((e.loaded / e.total) * 100);
          onProgress(percent);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          resolve(data);
        } catch {
          resolve({ items: [] });
        }
      } else {
        let body: any = {};
        try {
          body = JSON.parse(xhr.responseText || '{}');
        } catch {}
        const contentType = xhr.getResponseHeader?.('content-type') ?? null;
        const message = xhr.status === 413
          ? (planErrorText(body) || formatUpload413Error(xhr.responseText || '', contentType, useI18n().t))
          : (planErrorText(body) || body?.message || `HTTP ${xhr.status}`);
        reject(new ApiError(xhr.status, message, body));
      }
    };

    xhr.onerror = () => {
      reject(new ApiError(xhr.status || 0, useI18n().t('driveUploadNetworkError')));
    };

    xhr.onabort = () => {
      reject(new ApiError(0, useI18n().t('driveUploadCancelled')));
    };

    if (signal) {
      signal.addEventListener('abort', () => {
        xhr.abort();
      });
    }

    const form = new FormData();
    const fileList = Array.isArray(files) ? files : [files];
    for (const f of fileList) {
      form.append('file', f);
    }
    xhr.send(form);
  });

  return {
    promise,
    abort: () => xhr.abort(),
  };
}

export async function downloadDriveFile(id: string, filename?: string): Promise<string> {
  const res = await driveApi.getDownloadLink(id);
  const absoluteUrl = resolveDownloadUrl(res.url);
  downloadFileFromUrl(absoluteUrl, filename);
  return absoluteUrl;
}

/** Save UTF-8 text content directly for an unbound or writable bound text/markdown file. */
export function updateDriveFileText(
  id: string,
  payload: DriveFileTextBody,
): Promise<DriveFileTextResponse> {
  return request<DriveFileTextResponse>(`/drive/files/${encodeURIComponent(id)}/text`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

/** Lazily bind an unbound .md/.markdown file in place to a collaborative text document. */
export function bindDriveFileToTextDocument(
  id: string,
): Promise<DriveBindTextDocumentResponse> {
  return request<DriveBindTextDocumentResponse>(`/drive/files/${encodeURIComponent(id)}/bind-text-document`, {
    method: 'POST',
  });
}

/** Check whether candidate upload filenames collide with active files in a folder. */
export function checkUploadConflicts(
  folderId: string,
  names: string[],
): Promise<DriveCheckUploadConflictsResponse> {
  return request<DriveCheckUploadConflictsResponse>(
    `/drive/folders/${encodeURIComponent(folderId)}/files/check-conflicts`,
    {
      method: 'POST',
      body: JSON.stringify({ names }),
    },
  );
}

export const driveApi = {
  getFolder(id: string): Promise<DriveFolderResponse> {
    return request<DriveFolderResponse>(`/drive/folders/${encodeURIComponent(id)}`);
  },

  getFolderItems(id: string, params: DriveItemsQuery = {}): Promise<DriveItemsResponse> {
    const qs = buildQueryString({
      slice: params.slice,
      sort: params.sort,
      order: params.order,
      cursor: params.cursor,
      limit: params.limit,
    });
    return request<DriveItemsResponse>(`/drive/folders/${encodeURIComponent(id)}/items${qs}`);
  },

  search(params: DriveSearchQuery): Promise<DriveSearchResponse> {
    const qs = buildQueryString({
      q: params.q,
      slice: params.slice,
      folderId: params.folderId,
      cursor: params.cursor,
      limit: params.limit,
    });
    return request<DriveSearchResponse>(`/drive/search${qs}`);
  },

  getFileMeta(id: string): Promise<DriveFileMeta> {
    return request<DriveFileMeta>(`/drive/files/${encodeURIComponent(id)}/meta`);
  },

  renameFile(id: string, name: string): Promise<DriveItem> {
    return request<DriveItem>(`/drive/files/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  },

  moveFile(id: string, folderId: string | null): Promise<DriveItem> {
    return request<DriveItem>(`/drive/files/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ folderId }),
    });
  },

  updateFile(id: string, updates: Partial<HubBody<'/api/drive/files/{id}', 'patch'>>): Promise<DriveItem> {
    return request<DriveItem>(`/drive/files/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
  },

  trashFile(id: string): Promise<HubResponse<'/api/drive/files/{id}', 'delete'> & { id?: string }> { // нет в схеме хаба
    return request<HubResponse<'/api/drive/files/{id}', 'delete'> & { id?: string }>(`/drive/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  deleteFilePermanently(id: string): Promise<HubResponse<'/api/drive/files/{id}', 'delete'> & { id?: string }> { // нет в схеме хаба
    return request<HubResponse<'/api/drive/files/{id}', 'delete'> & { id?: string }>(`/drive/files/${encodeURIComponent(id)}?permanent=true`, {
      method: 'DELETE',
    });
  },

  restoreFile(id: string): Promise<DriveItem> {
    return request<DriveItem>(`/drive/files/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    });
  },

  getTrash(params: { cursor?: string | null; limit?: number } = {}): Promise<DriveItemsResponse> {
    const qs = buildQueryString({
      cursor: params.cursor,
      limit: params.limit,
    });
    return request<DriveItemsResponse>(`/drive/trash${qs}`);
  },

  getDownloadLink(id: string): Promise<HubResponse<'/api/drive/files/{id}/download-link', 'post'>> {
    return request<HubResponse<'/api/drive/files/{id}/download-link', 'post'>>(`/drive/files/${encodeURIComponent(id)}/download-link`, {
      method: 'POST',
    });
  },

  /**
   * Card pictures the hub made (videos, HEIC, RAW, photos): a signed link
   * where one is ready, "pending" while it is being made, "none" when there
   * will be none. Files the viewer cannot read are left out.
   */
  getThumbLinks(fileIds: string[]): Promise<{ links: Record<string, DriveThumbLink> }> {
    return request<{ links: Record<string, DriveThumbLink> }>('/drive/thumbs/links', {
      method: 'POST',
      body: JSON.stringify({ fileIds }),
    });
  },

  async listDevices(): Promise<DriveDevice[]> {
    const res = await request<
      | Override<
          HubResponse<'/api/drive/devices', 'get'>,
          {
            nodes: DriveDevice[]; // расходится со схемой хаба: GeneratedDevice[]
          }
        >
      | DriveDevice[]
    >('/drive/devices');
    return Array.isArray(res) ? res : res?.nodes ?? [];
  },

  /** Rejects with ApiError 404 on a hub that has no safety summary yet. */
  getSafety(): Promise<DriveSafety> {
    return request<DriveSafety>('/drive/safety');
  },

  /** Whole subtree counts of live files per top-level folder + root files. */
  getSafetyFolders(): Promise<DriveSafetyFoldersResponse> {
    return request<DriveSafetyFoldersResponse>('/drive/safety/folders');
  },

  /** Per-folder and per-album verified replica distribution across hub and devices. Rejects 404 on older hubs. */
  /** Folders connected to an outside storage (Yandex Disk): their files live there, not on Q Hub. */
  listExternalMounts(): Promise<HubResponse<'/api/external-storage/mounts', 'get'>> {
    return request<HubResponse<'/api/external-storage/mounts', 'get'>>('/external-storage/mounts');
  },

  getStorageMap(): Promise<DriveStorageMap> {
    return request<DriveStorageMap>('/drive/storage-map');
  },

  getHubRule(folderId: string): Promise<DriveHubRule> {
    return request<DriveHubRule>(`/drive/folders/${encodeURIComponent(folderId)}/hub-rule`);
  },

  /** Rejects 409 `folder_shared` / `root_not_allowed` / `prerequisite_flag_off`, 404 `feature_disabled`. */
  putHubRule(folderId: string, body: PutHubRuleBody): Promise<DriveHubRule> {
    return request<DriveHubRule>(`/drive/folders/${encodeURIComponent(folderId)}/hub-rule`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  deleteHubRule(folderId: string): Promise<DriveHubRule | void> {
    return request<DriveHubRule | void>(`/drive/folders/${encodeURIComponent(folderId)}/hub-rule`, { method: 'DELETE' });
  },

  /** What the rule would do to this folder's files right now; changes nothing. */
  previewHubRule(folderId: string, params: DriveHubRulePreviewParams): Promise<DriveHubRulePreview> {
    const qs = buildQueryString({ mode: params.mode, allowSingleCopy: params.allowSingleCopy === undefined ? undefined : String(params.allowSingleCopy) });
    return request<DriveHubRulePreview>(`/drive/folders/${encodeURIComponent(folderId)}/hub-rule/preview${qs}`);
  },

  /** Files that would end up with too few copies if this device signed out. */
  getLogoutImpact(nodeId: string): Promise<DriveLogoutImpact> {
    return request<DriveLogoutImpact>(`/drive/devices/${encodeURIComponent(nodeId)}/logout-impact`);
  },

  createMove(body: CreateMoveBody): Promise<DriveMove> {
    return request<DriveMove>('/drive/moves', { method: 'POST', body: JSON.stringify(body) });
  },

  getMove(id: string): Promise<DriveMove> {
    return request<DriveMove>(`/drive/moves/${encodeURIComponent(id)}`);
  },

  listActiveMoves(): Promise<DriveMove[]> {
    return request<DriveMove[] | { moves: DriveMove[] }>('/drive/moves?active=1').then((r) => (Array.isArray(r) ? r : r.moves ?? []));
  },

  /** Active moves and those finished, failed or cancelled within the last 24 h. */
  listRecentMoves(): Promise<DriveMove[]> {
    return request<DriveMove[] | { moves: DriveMove[] }>('/drive/moves?recent=1').then((r) => (Array.isArray(r) ? r : r.moves ?? []));
  },

  /** Also in `releasing`: the source gets its rules back. Rejects 409 `already_finished`. */
  cancelMove(id: string): Promise<DriveMove> {
    return request<DriveMove>(`/drive/moves/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  },

  getFreeUpPreview(nodeId: string, folderId: string): Promise<DriveFreeUpPreview> {
    const qs = buildQueryString({ folderId });
    return request<DriveFreeUpPreview>(`/drive/devices/${encodeURIComponent(nodeId)}/free-up/preview${qs}`);
  },

  updateDevice(id: string, updates: HubBody<'/api/drive/devices/{id}', 'patch'>): Promise<DriveDevice> {
    return request<DriveDevice>(`/drive/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
  },

  /**
   * One-time code (XXXX-XXXX, ten minutes) that a device redeems without a
   * login at `POST /drive/devices/pair`; the device lands on this account.
   */
  createPairingCode(body: DriveCreatePairingCodeBody): Promise<DrivePairingCode> {
    return request<DrivePairingCode>('/drive/devices/pairing-codes', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  cancelPairingCode(id: string): Promise<Refine<HubResponse<'/api/drive/devices/pairing-codes/{id}', 'delete'>, { cancelled: true }>> {
    return request<Refine<HubResponse<'/api/drive/devices/pairing-codes/{id}', 'delete'>, { cancelled: true }>>(`/drive/devices/pairing-codes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  /** Revoke a device; the hub also keeps the older DELETE /drive/nodes/:id. */
  revokeDevice(id: string): Promise<Refine<HubResponse<'/api/drive/devices/{id}', 'delete'>, { revoked: true }>> {
    return request<Refine<HubResponse<'/api/drive/devices/{id}', 'delete'>, { revoked: true }>>(`/drive/devices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getDevicePolicy(id: string): Promise<DriveDevicePolicy> {
    return request<DriveDevicePolicy>(`/drive/devices/${encodeURIComponent(id)}/policy`);
  },

  setDevicePolicy(id: string, body: DriveStorageRule[] | PutDevicePolicyBody): Promise<DriveDevicePolicy> {
    const payload: PutDevicePolicyBody = Array.isArray(body) ? { rules: body } : body;
    return request<DriveDevicePolicy>(`/drive/devices/${encodeURIComponent(id)}/policy`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getUnderReplicated(params: { cursor?: string | null; limit?: number } = {}): Promise<DriveUnderReplicatedResponse> {
    const qs = buildQueryString({ cursor: params.cursor, limit: params.limit });
    return request<DriveUnderReplicatedResponse>(`/drive/replication/under${qs}`);
  },

  getLostFiles(params: { cursor?: string | null; limit?: number } = {}): Promise<DriveLostResponse> {
    const qs = buildQueryString({ cursor: params.cursor, limit: params.limit });
    return request<DriveLostResponse>(`/drive/safety/lost${qs}`);
  },

  trashLostFiles(body: DriveTrashLostBody = { all: true }): Promise<HubResponse<'/api/drive/safety/lost/trash', 'post'>> {
    return request<HubResponse<'/api/drive/safety/lost/trash', 'post'>>('/drive/safety/lost/trash', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  uploadFile,
  checkUploadConflicts,
  downloadDriveFile,
  updateDriveFileText,
  bindDriveFileToTextDocument,
};
