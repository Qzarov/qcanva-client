import {
  computed,
  effectScope,
  getCurrentScope,
  onScopeDispose,
  ref,
  shallowRef,
  type ComputedRef,
  type EffectScope,
  type Ref,
} from 'vue';
import { ApiError, isAuthenticated, onAuthChanged } from '../api/client';
import {
  driveApi,
  isDeviceOnline,
  type DriveDevice,
  type DriveDeviceKind,
  type DriveDevicePolicy,
  type DriveSafetyFolderItem,
  type DriveStorageMap,
  type DriveStorageMode,
} from '../api/drive';
import { plansApi, type UserPlanInfo } from '../api/plans';
import { bridge, isDesktop } from '../desktop/bridge';
import type { LocalNodeProgress } from '../desktop/types';
import { localLink, type LocalLink } from '../desktop/localLink';
import { useLocalNode } from '../desktop/useLocalNode';
import { isLoggedOutDevice, syncStateKey } from '../utils/deviceStatus';
import { HUB_PLACE_ID, buildMatrix, canRelease, hubFeatures, isCountingPlace, rowTarget, type HubFeatures, type StorageRow } from './model';
import { readYandexMounts, type YandexMounts } from './yandexFolders';
import { applyBodyToPolicy, applyTargetMode, effectiveTargetMode } from './policy';

const DEVICES_POLL_MS = 10_000;
const STORAGE_MAP_POLL_MS = 30_000;
const STORAGE_MAP_STALE_MS = 60_000;
const QUEUE_REQUEST_TIMEOUT_MS = 15_000;
/** A place whose PUT outcome is unknown does not count as a copy for this long. */
const PLACE_UNSETTLED_MS = 60_000;
const POST_CHANGE_DELAYS_MS = [2_000, 10_000] as const;
const MODE_RANK: Record<DriveStorageMode, number> = { none: 0, on_demand: 1, full: 2 };

class QueueTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueueTimeoutError';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new QueueTimeoutError(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export type StorageControlErrorCode =
  | 'last_copy'
  | 'unknown_copies'
  | 'changed_elsewhere'
  | 'unknown_target'
  | 'read_only_place'
  | 'account_changed'
  | 'policy_unknown';

export class StorageControlError extends Error {
  readonly code: StorageControlErrorCode;
  constructor(code: StorageControlErrorCode, message: string) {
    super(message);
    this.name = 'StorageControlError';
    this.code = code;
  }
}

export interface StoragePlace {
  id: string;
  kind: 'hub' | DriveDeviceKind;
  name: string;
  online: boolean;
  isThisDevice: boolean;
  /** This computer's service is paused by the user (it counts as not online, but is shown as paused). */
  paused?: boolean;
  policyKnown: boolean;
  supportsSubscriptions: boolean;
  materializedBytes: number | null;
  progress: LocalNodeProgress | null;
  device: DriveDevice | null;
}

export interface StorageQuota {
  /** Bytes that count against the limit: on Q Hub with the bytes quota on, as before on an old hub. */
  hubBytes: number;
  limitBytes: number;
  /** P5b: from spec 6.6; hub side pending (Task 11). Bytes on all devices; null when the hub does not report it. */
  totalBytes: number | null;
  planName: string;
  /** The hub counts the quota by its own bytes (`features.bytesQuota`): the label says «на Q Hub». */
  onHub: boolean;
}

export interface SetModeOptions {
  confirmed?: boolean;
}

export interface SetModeResult {
  undo: () => Promise<void>;
}

export interface UseStorageControlReturn {
  rows: ComputedRef<StorageRow[]>;
  places: ComputedRef<StoragePlace[]>;
  quota: Readonly<Ref<StorageQuota | null>>;
  loading: Ref<boolean>;
  error: Ref<string | null>;
  setMode: (
    rowId: string,
    placeId: string,
    mode: DriveStorageMode,
    options?: SetModeOptions,
  ) => Promise<SetModeResult>;
  refresh: () => Promise<void>;
  /** Hub features from the storage map; every one is off on an older hub. Optional so older fakes of this hook stay valid. */
  features?: ComputedRef<HubFeatures>;
  /** The hub left the deeper folders out of the map. */
  foldersTruncated?: ComputedRef<boolean>;
  /** The name of a listed device that is not a place (signed out); undefined when it is in no list. */
  deviceName?: (id: string) => string | undefined;
}

interface PendingModeEntry {
  token: symbol;
  baseMode: DriveStorageMode;
  targetMode: DriveStorageMode;
  predecessor: PendingModeEntry | null;
  outcome: 'pending' | 'ok' | 'failed';
  resolvedExpected: DriveStorageMode;
}

const isPageVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
const errorMessage = (err: unknown) => (err instanceof Error && err.message ? err.message : String(err ?? 'Unknown error'));

export function extractQuota(info: UserPlanInfo | null): StorageQuota | null {
  const limit = info?.plan?.maxStorageBytes;
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) return null;
  // P5b: from spec 6.6; hub side pending (Task 11)
  const total = info?.usage?.totalBytes;
  return {
    hubBytes: info?.usage?.storageBytes ?? 0,
    limitBytes: limit,
    totalBytes: typeof total === 'number' && Number.isFinite(total) && total >= 0 ? total : null,
    planName: info!.plan!.name,
    onHub: false, // set from features.bytesQuota by the hook's `quota`
  };
}

function createStorageControlRuntime() {
  const localNode = useLocalNode();

  const devicesRef = shallowRef<DriveDevice[]>([]);
  const storageMapRef = shallowRef<DriveStorageMap | null>(null);
  const safetyFoldersRef = shallowRef<DriveSafetyFolderItem[] | null>(null);
  const policiesRef = shallowRef<Record<string, DriveDevicePolicy | null>>({});
  const quotaRef = ref<StorageQuota | null>(null);
  const loadingRef = ref(true);
  const errorRef = ref<string | null>(null);
  const nowRef = ref(Date.now());

  const storageMapErrorRef = ref<string | null>(null);
  const storageMapSuccessAtRef = ref<number | null>(null);
  const dirtyAfterReleaseRef = ref(false);
  const releasingKeysRef = shallowRef<ReadonlySet<string>>(new Set());
  const failedPolicyIdsRef = shallowRef<ReadonlySet<string>>(new Set());

  let active = false;
  let accountEpoch = 0;
  let storageMapMissing = false;
  let lastSlowRefreshAt = 0;
  let deferredFullRefresh = false;
  let deferredStorageMap = false;

  let devicesGen = 0;
  let storageMapGen = 0;
  let quotaGen = 0;
  const policyGen = new Map<string, number>();

  let devicesInFlight: Promise<void> | null = null;
  let storageMapInFlight: Promise<void> | null = null;
  let pendingStorageMap = false;
  let quotaInFlight: Promise<void> | null = null;
  const policyInFlight = new Map<string, Promise<void>>();

  let devicesError: string | null = null;
  const policyErrors = new Map<string, string>();
  const unsettledUntil = new Map<string, number>();

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const postChangeTimers = new Set<ReturnType<typeof setTimeout>>();
  let stopAuthHook: (() => void) | null = null;

  // Common release queue across all places + per-device queues.
  let globalReleaseQueue: Promise<unknown> | null = null;
  const deviceQueues = new Map<string, Promise<unknown>>();
  const pendingModeByKey = new Map<string, PendingModeEntry>();
  const releasingCounts = new Map<string, number>();

  const yandexRef = shallowRef<YandexMounts | null>(null);

  let prevRows: StorageRow[] = [];

  function syncErrorRef() {
    errorRef.value = devicesError ?? storageMapErrorRef.value ?? policyErrors.values().next().value ?? null;
    const prev = failedPolicyIdsRef.value;
    let changed = prev.size !== policyErrors.size;
    if (!changed) {
      for (const id of policyErrors.keys()) {
        if (!prev.has(id)) {
          changed = true;
          break;
        }
      }
    }
    if (changed) failedPolicyIdsRef.value = new Set(policyErrors.keys());
  }

  function setLocalPolicy(deviceId: string, policy: DriveDevicePolicy | null) {
    policyGen.set(deviceId, (policyGen.get(deviceId) ?? 0) + 1);
    policiesRef.value = { ...policiesRef.value, [deviceId]: policy };
  }

  function adjustReleasing(key: string, delta: 1 | -1) {
    const next = (releasingCounts.get(key) ?? 0) + delta;
    if (next <= 0) releasingCounts.delete(key);
    else releasingCounts.set(key, next);
    releasingKeysRef.value = new Set(releasingCounts.keys());
  }

  const ownDevices = computed<DriveDevice[]>(() => {
    const foreignId = localNode.ownership.value === 'other' ? localNode.nodeId.value : null;
    return foreignId ? devicesRef.value.filter((d) => d.id !== foreignId) : devicesRef.value;
  });

  /** Signed-out devices are not places and not copies; the device list shows them. */
  const activeDevices = computed<DriveDevice[]>(() => ownDevices.value.filter((d) => !isLoggedOutDevice(d)));

  const storageMapFresh = computed<boolean>(() => {
    if (storageMapMissing || !storageMapRef.value || storageMapErrorRef.value || dirtyAfterReleaseRef.value) return false;
    const at = storageMapSuccessAtRef.value;
    return at !== null && nowRef.value - at <= STORAGE_MAP_STALE_MS;
  });

  /** This computer is online when its own service talks to the hub, whatever the hub's `lastSeen` says. */
  const localLinkRef = computed<LocalLink | null>(() => {
    if (!isDesktop() || localNode.ownership.value !== 'own' || !localNode.nodeId.value) return null;
    return localLink(localNode.state.value, localNode.statusKnown?.value ?? true);
  });
  const localOnlineOverride = computed<Record<string, boolean>>(() => {
    const id = localNode.nodeId.value;
    return localLinkRef.value && id ? { [id]: localLinkRef.value === 'online' } : {};
  });

  const places = computed<StoragePlace[]>(() => {
    const now = nowRef.value;
    const isOwnLocal = isDesktop() && localNode.ownership.value === 'own';
    const localId = isOwnLocal ? localNode.nodeId.value : null;
    const localProgress = isOwnLocal ? localNode.progress.value : null;
    const localFeatures = isOwnLocal ? localNode.features.value : [];
    const policies = policiesRef.value;

    const list: StoragePlace[] = [
      {
        id: HUB_PLACE_ID,
        kind: 'hub',
        name: 'Q Hub',
        online: true,
        isThisDevice: false,
        policyKnown: true,
        supportsSubscriptions: false,
        materializedBytes: null,
        progress: null,
        device: null,
      },
    ];

    for (const d of activeDevices.value) {
      const isThis = localId !== null && d.id === localId;
      const policy = policies[d.id] ?? null;
      const hasSubs = Array.isArray(policy?.subscriptions);
      list.push({
        id: d.id,
        kind: d.kind,
        name: d.name,
        online: isThis ? (localOnlineOverride.value[d.id] ?? false) : syncStateKey(d) !== 'logged_out' && isDeviceOnline(d.lastSeenAt, now),
        isThisDevice: isThis,
        paused: isThis && localLinkRef.value === 'paused' ? true : undefined,
        policyKnown: policy !== null,
        supportsSubscriptions: isThis ? hasSubs && localFeatures.includes('subscriptions') : hasSubs,
        materializedBytes: isThis && localProgress && localProgress.materializedBytes > 0 ? localProgress.materializedBytes : null,
        progress: isThis ? localProgress : null,
        device: d,
      });
    }
    return list;
  });

  const rows = computed<StorageRow[]>(() => {
    const next = buildMatrix({
      storageMap: storageMapRef.value,
      storageMapFresh: storageMapFresh.value,
      safetyFolders: safetyFoldersRef.value,
      devices: activeDevices.value,
      policies: policiesRef.value,
      failedPolicyIds: failedPolicyIdsRef.value,
      releasingKeys: releasingKeysRef.value,
      onlineOverrides: localOnlineOverride.value,
      now: nowRef.value,
      prevRows,
      yandexFolderIds: yandexRef.value?.ids ?? null,
      yandexReadOnlyIds: yandexRef.value?.readOnly ?? null,
    });
    prevRows = next;
    return next;
  });

  function resetAccountData() {
    accountEpoch += 1;
    devicesGen += 1;
    storageMapGen += 1;
    quotaGen += 1;
    policyGen.clear();
    devicesInFlight = null;
    storageMapInFlight = null;
    pendingStorageMap = false;
    quotaInFlight = null;
    policyInFlight.clear();
    devicesError = null;
    policyErrors.clear();
    unsettledUntil.clear();
    globalReleaseQueue = null;
    deviceQueues.clear();
    pendingModeByKey.clear();
    releasingCounts.clear();
    releasingKeysRef.value = new Set();
    failedPolicyIdsRef.value = new Set();
    for (const t of postChangeTimers) clearTimeout(t);
    postChangeTimers.clear();

    storageMapMissing = false;
    lastSlowRefreshAt = 0;
    deferredFullRefresh = false;
    deferredStorageMap = false;
    prevRows = [];

    devicesRef.value = [];
    yandexRef.value = null;
    storageMapRef.value = null;
    safetyFoldersRef.value = null;
    policiesRef.value = {};
    quotaRef.value = null;
    storageMapErrorRef.value = null;
    storageMapSuccessAtRef.value = null;
    dirtyAfterReleaseRef.value = false;
    errorRef.value = null;
  }

  function fetchDevicePolicy(deviceId: string, myEpoch: number): Promise<void> {
    const existing = policyInFlight.get(deviceId);
    if (existing) return existing;
    const gen = (policyGen.get(deviceId) ?? 0) + 1;
    policyGen.set(deviceId, gen);

    const p = driveApi
      .getDevicePolicy(deviceId)
      .then((policy) => {
        if (myEpoch !== accountEpoch || policyGen.get(deviceId) !== gen) return;
        policiesRef.value = { ...policiesRef.value, [deviceId]: policy };
        policyErrors.delete(deviceId);
        syncErrorRef();
      })
      .catch((err) => {
        if (myEpoch !== accountEpoch || policyGen.get(deviceId) !== gen) return;
        if (!(deviceId in policiesRef.value)) policiesRef.value = { ...policiesRef.value, [deviceId]: null };
        policyErrors.set(deviceId, errorMessage(err));
        syncErrorRef();
      })
      .finally(() => {
        if (policyInFlight.get(deviceId) === p) policyInFlight.delete(deviceId);
      });

    policyInFlight.set(deviceId, p);
    return p;
  }

  function fetchDevices(myEpoch: number): Promise<void> {
    if (!isAuthenticated()) return Promise.resolve();
    if (devicesInFlight) return devicesInFlight;
    const gen = ++devicesGen;

    const p = driveApi
      .listDevices()
      .then((list) => {
        if (myEpoch !== accountEpoch || gen !== devicesGen) return;
        nowRef.value = Date.now();
        devicesRef.value = list;
        devicesError = null;
        // Prune stale policies and errors for removed/revoked devices.
        const activeIds = new Set(list.map((d) => d.id));
        const nextPolicies: Record<string, DriveDevicePolicy | null> = {};
        let pruned = false;
        for (const [id, val] of Object.entries(policiesRef.value)) {
          if (activeIds.has(id)) nextPolicies[id] = val;
          else pruned = true;
        }
        if (pruned) policiesRef.value = nextPolicies;
        for (const id of [...policyErrors.keys()]) if (!activeIds.has(id)) policyErrors.delete(id);
        for (const id of [...policyGen.keys()]) if (!activeIds.has(id)) policyGen.delete(id);
        syncErrorRef();
      })
      .catch((err) => {
        if (myEpoch !== accountEpoch || gen !== devicesGen) return;
        devicesError = errorMessage(err);
        syncErrorRef();
      })
      .finally(() => {
        if (devicesInFlight === p) devicesInFlight = null;
      });

    devicesInFlight = p;
    return p;
  }

  async function refreshDevicesAndPolicies(loadAllPolicies: boolean, myEpoch: number): Promise<void> {
    await fetchDevices(myEpoch);
    if (myEpoch !== accountEpoch) return;
    const targets = loadAllPolicies
      ? activeDevices.value
      : activeDevices.value.filter((d) => !(d.id in policiesRef.value));
    if (targets.length > 0) await Promise.all(targets.map((d) => fetchDevicePolicy(d.id, myEpoch)));
  }

  function fetchStorageMap(myEpoch: number): Promise<void> {
    if (!isAuthenticated()) return Promise.resolve();
    if (storageMapInFlight) {
      pendingStorageMap = true;
      return storageMapInFlight;
    }
    const gen = ++storageMapGen;

    const p = (async () => {
      try {
        if (!storageMapMissing) {
          try {
            const map = await driveApi.getStorageMap();
            if (myEpoch !== accountEpoch || gen !== storageMapGen) return;
            const now = Date.now();
            nowRef.value = now;
            storageMapRef.value = map;
            storageMapErrorRef.value = null;
            storageMapSuccessAtRef.value = now;
            dirtyAfterReleaseRef.value = false;
            syncErrorRef();
            return;
          } catch (err) {
            if (myEpoch !== accountEpoch || gen !== storageMapGen) return;
            if (err instanceof ApiError && err.status === 404) {
              storageMapMissing = true;
              storageMapRef.value = null;
            } else {
              storageMapErrorRef.value = errorMessage(err);
              syncErrorRef();
              return;
            }
          }
        }
        const fallback = await driveApi.getSafetyFolders();
        if (myEpoch !== accountEpoch || gen !== storageMapGen) return;
        safetyFoldersRef.value = fallback.folders;
        storageMapErrorRef.value = null;
        syncErrorRef();
      } catch (err) {
        if (myEpoch !== accountEpoch || gen !== storageMapGen) return;
        if (!(err instanceof ApiError && err.status === 404)) {
          storageMapErrorRef.value = errorMessage(err);
          syncErrorRef();
        }
      }
    })().finally(() => {
      if (storageMapInFlight === p) {
        storageMapInFlight = null;
        const rerun = pendingStorageMap && active && myEpoch === accountEpoch && isPageVisible();
        pendingStorageMap = false;
        if (rerun) void fetchStorageMap(myEpoch);
      }
    });

    storageMapInFlight = p;
    return p;
  }

  /**
   * Requests a map for this release and returns exactly what this request received, or null
   * when it failed, timed out, was answered 404 or the account changed. Never the previous map.
   */
  async function fetchFreshStorageMap(myEpoch: number): Promise<DriveStorageMap | null> {
    if (storageMapMissing) return null;
    const gen = ++storageMapGen;
    try {
      const map = await withTimeout(
        driveApi.getStorageMap(),
        QUEUE_REQUEST_TIMEOUT_MS,
        'Timed out fetching storage map',
      );
      if (myEpoch !== accountEpoch) return null;
      if (gen === storageMapGen) {
        const now = Date.now();
        nowRef.value = now;
        storageMapRef.value = map;
        storageMapErrorRef.value = null;
        storageMapSuccessAtRef.value = now;
        dirtyAfterReleaseRef.value = false;
        syncErrorRef();
      }
      return map;
    } catch (err) {
      if (myEpoch !== accountEpoch) return null;
      if (err instanceof ApiError && err.status === 404) {
        storageMapMissing = true;
        storageMapRef.value = null;
        void driveApi
          .getSafetyFolders()
          .then((fb) => {
            if (myEpoch === accountEpoch && gen === storageMapGen) safetyFoldersRef.value = fb.folders;
          })
          .catch(() => {});
      } else if (gen === storageMapGen) {
        storageMapErrorRef.value = errorMessage(err);
        syncErrorRef();
      }
      return null;
    }
  }

  function buildRowsWith(
    map: DriveStorageMap,
    policies: Readonly<Record<string, DriveDevicePolicy | null>>,
    failed: ReadonlySet<string>,
  ): StorageRow[] {
    return buildMatrix({
      storageMap: map,
      storageMapFresh: true,
      safetyFolders: safetyFoldersRef.value,
      devices: activeDevices.value,
      policies,
      failedPolicyIds: failed,
      releasingKeys: releasingKeysRef.value,
      now: Date.now(),
      yandexFolderIds: yandexRef.value?.ids ?? null,
      yandexReadOnlyIds: yandexRef.value?.readOnly ?? null,
    });
  }

  /**
   * The view of one release: its own map and its own policy reads. Only places whose policy
   * was read inside this release (and applied here) can count as copies; nothing else overrides it.
   */
  async function buildReleaseRow(
    rowId: string,
    placeId: string,
    map: DriveStorageMap,
    myEpoch: number,
  ): Promise<StorageRow | null> {
    const failed = new Set<string>(policyErrors.keys());
    const nowMs = Date.now();
    const unsettled = new Set<string>();
    for (const [id, until] of unsettledUntil) if (until > nowMs) unsettled.add(id);
    for (const id of unsettled) failed.add(id);
    const policies: Record<string, DriveDevicePolicy | null> = { ...policiesRef.value };

    const first = buildRowsWith(map, policies, failed).find((r) => r.id === rowId) ?? null;
    if (!first) return null;
    const target = first.places[placeId];
    const needReread =
      target !== undefined &&
      (target.haveFiles ?? 0) > 0 &&
      (target.onlyHereFiles ?? 0) === 0 &&
      (first.places[HUB_PLACE_ID]?.haveFiles ?? 0) < first.files;
    if (!needReread) return first;

    const backupIds = Object.entries(first.places)
      .filter(([id, place]) => id !== placeId && id !== HUB_PLACE_ID && (place.haveFiles ?? 0) > 0 && isCountingPlace(id, place))
      .map(([id]) => id);
    await Promise.all(
      backupIds.map(async (devId) => {
        try {
          const policy = await withTimeout(
            driveApi.getDevicePolicy(devId),
            QUEUE_REQUEST_TIMEOUT_MS,
            'Timed out reading backup device policy',
          );
          if (myEpoch !== accountEpoch) return;
          policies[devId] = policy;
          if (!unsettled.has(devId)) failed.delete(devId);
          // Shared state gets the answer too; this release keeps its own view regardless.
          setLocalPolicy(devId, policy);
          policyErrors.delete(devId);
        } catch (err) {
          failed.add(devId);
          if (myEpoch === accountEpoch) policyErrors.set(devId, errorMessage(err));
        }
      }),
    );
    if (myEpoch !== accountEpoch) return null;
    syncErrorRef();
    return buildRowsWith(map, policies, failed).find((r) => r.id === rowId) ?? null;
  }

  function fetchQuota(myEpoch: number): Promise<void> {
    if (!isAuthenticated()) return Promise.resolve();
    if (quotaInFlight) return quotaInFlight;
    const gen = ++quotaGen;
    const p = plansApi
      .mine()
      .then((info) => {
        if (myEpoch === accountEpoch && gen === quotaGen) quotaRef.value = extractQuota(info);
      })
      .catch(() => {})
      .finally(() => {
        if (quotaInFlight === p) quotaInFlight = null;
      });
    quotaInFlight = p;
    return p;
  }

  async function runFullRefresh(isInitial: boolean): Promise<void> {
    if (!isAuthenticated()) {
      loadingRef.value = false;
      return;
    }
    const myEpoch = accountEpoch;
    lastSlowRefreshAt = Date.now();
    if (isInitial) loadingRef.value = true;
    void readYandexMounts().then((mounts) => { if (myEpoch === accountEpoch) yandexRef.value = mounts; });
    try {
      await Promise.all([
        refreshDevicesAndPolicies(true, myEpoch),
        fetchStorageMap(myEpoch),
        fetchQuota(myEpoch),
      ]);
    } finally {
      if (myEpoch === accountEpoch) loadingRef.value = false;
    }
  }

  function schedulePostChangeStorageMap(myEpoch: number) {
    for (const delay of POST_CHANGE_DELAYS_MS) {
      const timer = setTimeout(() => {
        postChangeTimers.delete(timer);
        if (!active || myEpoch !== accountEpoch) return;
        if (!isPageVisible()) deferredStorageMap = true;
        else void fetchStorageMap(myEpoch);
      }, delay);
      postChangeTimers.add(timer);
    }
  }

  function runRefreshTick(forceSlow: boolean) {
    const now = Date.now();
    nowRef.value = now;
    const myEpoch = accountEpoch;
    if (forceSlow || now - lastSlowRefreshAt >= STORAGE_MAP_POLL_MS) {
      lastSlowRefreshAt = now;
      void refreshDevicesAndPolicies(true, myEpoch);
      void fetchStorageMap(myEpoch);
      void fetchQuota(myEpoch);
    } else {
      void refreshDevicesAndPolicies(false, myEpoch);
    }
  }

  const pollTick = () => {
    if (active && isAuthenticated() && isPageVisible()) runRefreshTick(false);
  };

  function onVisibilityChange() {
    if (!active || !isPageVisible() || !isAuthenticated()) return;
    if (deferredFullRefresh) {
      deferredFullRefresh = false;
      deferredStorageMap = false;
      void runFullRefresh(loadingRef.value);
      return;
    }
    const needSlow = deferredStorageMap;
    deferredStorageMap = false;
    runRefreshTick(needSlow);
  }

  function handleAuthTransition() {
    resetAccountData();
    if (!active || !isAuthenticated()) {
      loadingRef.value = false;
    } else if (!isPageVisible()) {
      deferredFullRefresh = true;
    } else {
      void runFullRefresh(true);
    }
  }

  const onStorageEvent = (ev: StorageEvent) => {
    if (ev.key === null || ev.key === 'token') handleAuthTransition();
  };

  function enqueueOperation<T>(deviceId: string, useReleaseQueue: boolean, task: () => Promise<T>): Promise<T> {
    const prevDev = deviceQueues.get(deviceId) ?? null;
    const prevRelease = useReleaseQueue ? globalReleaseQueue : null;
    let run: Promise<T>;
    if (!prevDev && !prevRelease) {
      try {
        run = task();
      } catch (err) {
        run = Promise.reject(err);
      }
    } else {
      const wait = prevDev && prevRelease ? Promise.allSettled([prevRelease, prevDev]) : (prevRelease ?? prevDev)!;
      run = wait.then(task, task);
    }
    const cleanup = run.finally(() => {
      if (deviceQueues.get(deviceId) === cleanup) deviceQueues.delete(deviceId);
      if (useReleaseQueue && globalReleaseQueue === cleanup) globalReleaseQueue = null;
    });
    cleanup.catch(() => {});
    deviceQueues.set(deviceId, cleanup);
    if (useReleaseQueue) globalReleaseQueue = cleanup;
    return run;
  }

  function executeModeChange(
    rowId: string,
    placeId: string,
    nextMode: DriveStorageMode,
    confirmed: boolean,
    myEpoch: number,
    pendingEntry: PendingModeEntry | null,
    fixedExpectedMode: DriveStorageMode | undefined,
    mightRelease: boolean,
  ): Promise<void> {
    const key = `${placeId}:${rowId}`;
    let markedReleasing = false;

    return enqueueOperation(placeId, mightRelease, async () => {
      if (myEpoch !== accountEpoch) throw new StorageControlError('account_changed', 'Account changed');

      const expectedMode: DriveStorageMode = pendingEntry
        ? pendingEntry.predecessor
          ? pendingEntry.predecessor.outcome === 'ok'
            ? pendingEntry.predecessor.targetMode
            : pendingEntry.predecessor.resolvedExpected
          : pendingEntry.baseMode
        : fixedExpectedMode!;
      if (pendingEntry) pendingEntry.resolvedExpected = expectedMode;

      const isRelease = MODE_RANK[nextMode] < MODE_RANK[expectedMode];

      let latestRow: StorageRow | null | undefined;
      if (isRelease) {
        // The release judges only on data it confirmed itself: its own map and its own policy reads.
        const map = await fetchFreshStorageMap(myEpoch);
        if (myEpoch !== accountEpoch) throw new StorageControlError('account_changed', 'Account changed');
        if (map) {
          latestRow = await buildReleaseRow(rowId, placeId, map, myEpoch);
          if (myEpoch !== accountEpoch) throw new StorageControlError('account_changed', 'Account changed');
        } else {
          if (!confirmed) {
            throw new StorageControlError('unknown_copies', 'Cannot verify remaining copies without a fresh storage map');
          }
          // Last-resort view for a confirmed person: the last received map is NOT a fresh confirmation.
          // It is read as if fresh only so that `last_copy` (onlyHereFiles > 0) is still refused;
          // `unknown` is bypassed by the confirmation.
          const lastMap = storageMapRef.value;
          latestRow = lastMap
            ? buildRowsWith(lastMap, policiesRef.value, failedPolicyIdsRef.value).find((r) => r.id === rowId)
            : rows.value.find((r) => r.id === rowId);
        }
      } else {
        latestRow = rows.value.find((r) => r.id === rowId);
      }
      if (!latestRow) throw new StorageControlError('unknown_target', 'Unknown storage row');
      const target = rowTarget(latestRow);

      if (isRelease) {
        // `warn` (copies only on offline devices) is a matter of the screen: it asks before the call.
        const check = canRelease(latestRow, placeId);
        if (check.ok === false && check.why === 'last_copy') {
          throw new StorageControlError('last_copy', 'Cannot release: no other reliable copy exists');
        }
        if (check.ok === false && check.why === 'unknown' && !confirmed) {
          throw new StorageControlError('unknown_copies', 'Cannot verify remaining copies without a fresh storage map');
        }
      }

      let freshPolicy: DriveDevicePolicy;
      try {
        freshPolicy = await withTimeout(
          driveApi.getDevicePolicy(placeId),
          QUEUE_REQUEST_TIMEOUT_MS,
          'Timed out reading device policy',
        );
      } catch (err) {
        // The PUT replaces rules as a whole, so it is built only on the policy read in this task:
        // an older (last known) policy would write other folders back to older, lower modes.
        if (err instanceof QueueTimeoutError) {
          throw new StorageControlError(isRelease ? 'unknown_copies' : 'policy_unknown', err.message);
        }
        if (!isRelease) throw new StorageControlError('policy_unknown', errorMessage(err));
        throw err;
      }
      if (myEpoch !== accountEpoch) throw new StorageControlError('account_changed', 'Account changed');

      if (effectiveTargetMode(freshPolicy, target) !== expectedMode) {
        setLocalPolicy(placeId, freshPolicy);
        throw new StorageControlError('changed_elsewhere', 'Changed on another device');
      }

      const putBody = applyTargetMode(freshPolicy, target, nextMode);
      if (isRelease) {
        adjustReleasing(key, 1);
        markedReleasing = true;
      }
      setLocalPolicy(placeId, applyBodyToPolicy(freshPolicy, putBody));

      let savedPolicy: DriveDevicePolicy;
      try {
        savedPolicy = await withTimeout(
          driveApi.setDevicePolicy(placeId, putBody),
          QUEUE_REQUEST_TIMEOUT_MS,
          'Timed out saving device policy',
        );
      } catch (err) {
        if (myEpoch === accountEpoch) {
          // 408 and 429 are as ambiguous as a timeout: the outcome is unknown.
          const rejected =
            err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
          if (rejected) {
            setLocalPolicy(placeId, freshPolicy);
          } else if (isRelease) {
            // Timeout, network error or 5xx: the PUT may still land. Keep the place non-counting
            // until a later successful policy read shows its real mode.
            unsettledUntil.set(placeId, Date.now() + PLACE_UNSETTLED_MS);
            policyErrors.set(placeId, errorMessage(err));
            syncErrorRef();
            dirtyAfterReleaseRef.value = true;
          } else {
            setLocalPolicy(placeId, freshPolicy);
          }
        }
        throw err;
      }
      if (myEpoch !== accountEpoch) throw new StorageControlError('account_changed', 'Account changed');

      setLocalPolicy(placeId, savedPolicy);
      policyErrors.delete(placeId);
      unsettledUntil.delete(placeId);
      syncErrorRef();
      if (isRelease) dirtyAfterReleaseRef.value = true;
      schedulePostChangeStorageMap(myEpoch);
    })
      .then(() => {
        if (pendingEntry) pendingEntry.outcome = 'ok';
        // Fire-and-forget outside the queue so a hung agent socket never wedges operations.
        if (
          myEpoch === accountEpoch &&
          isDesktop() &&
          localNode.ownership.value === 'own' &&
          localNode.nodeId.value === placeId
        ) {
          void bridge.request('sync_now').catch(() => {});
        }
      })
      .catch((err) => {
        if (pendingEntry) pendingEntry.outcome = 'failed';
        throw err;
      })
      .finally(() => {
        if (markedReleasing) adjustReleasing(key, -1);
        if (pendingEntry && pendingModeByKey.get(key)?.token === pendingEntry.token) {
          pendingModeByKey.delete(key);
        }
      });
  }

  async function setMode(
    rowId: string,
    placeId: string,
    mode: DriveStorageMode,
    options?: SetModeOptions,
  ): Promise<SetModeResult> {
    if (placeId === HUB_PLACE_ID) throw new StorageControlError('read_only_place', 'Hub storage mode cannot be changed');
    const row = rows.value.find((r) => r.id === rowId);
    if (!row) throw new StorageControlError('unknown_target', 'Unknown storage row');
    const place = row.places[placeId];
    if (!place) throw new StorageControlError('unknown_target', 'Unknown place');
    // Policy failed to load: a raise is still allowed (it never loses files); a release is not.
    const shownMode: DriveStorageMode = place.mode ?? 'none';
    if ((!place.known || place.mode === null) && MODE_RANK[mode] <= MODE_RANK[shownMode]) {
      throw new StorageControlError('policy_unknown', 'Device policy is unknown');
    }

    const myEpoch = accountEpoch;
    const key = `${placeId}:${rowId}`;
    const predecessor = pendingModeByKey.get(key) ?? null;
    const baseMode = predecessor ? predecessor.baseMode : shownMode;
    const optimisticExpected = predecessor ? predecessor.targetMode : shownMode;
    const mightRelease = MODE_RANK[mode] < MODE_RANK[optimisticExpected] || MODE_RANK[mode] < MODE_RANK[baseMode];

    const entry: PendingModeEntry = {
      token: Symbol('pendingMode'),
      baseMode,
      targetMode: mode,
      predecessor,
      outcome: 'pending',
      resolvedExpected: optimisticExpected,
    };
    pendingModeByKey.set(key, entry);

    await executeModeChange(rowId, placeId, mode, Boolean(options?.confirmed), myEpoch, entry, undefined, mightRelease);

    const revertedMode = entry.resolvedExpected;
    const undoIsRelease = MODE_RANK[revertedMode] < MODE_RANK[mode];
    return {
      // Undo passes confirmation of its own click only for `warn` (never bypasses `unknown_copies`).
      undo: () => executeModeChange(rowId, placeId, revertedMode, false, myEpoch, null, mode, undoIsRelease),
    };
  }

  function start() {
    if (active) return;
    active = true;
    stopAuthHook = onAuthChanged(handleAuthTransition);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
    if (typeof window !== 'undefined') window.addEventListener('storage', onStorageEvent);
    pollTimer = setInterval(pollTick, DEVICES_POLL_MS);
    if (isPageVisible()) void runFullRefresh(true);
    else deferredFullRefresh = true;
  }

  function stop() {
    if (active) {
      active = false;
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
      if (typeof window !== 'undefined') window.removeEventListener('storage', onStorageEvent);
    }
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (stopAuthHook) {
      stopAuthHook();
      stopAuthHook = null;
    }
    resetAccountData();
    loadingRef.value = true;
  }

  return {
    api: {
      rows,
      places,
      quota: computed(() => (quotaRef.value ? { ...quotaRef.value, onHub: hubFeatures(storageMapRef.value).bytesQuota } : null)),
      loading: loadingRef,
      error: errorRef,
      setMode,
      refresh: () => runFullRefresh(false),
      features: computed(() => hubFeatures(storageMapRef.value)),
      deviceName: (id: string) => devicesRef.value.find((d) => d.id === id)?.name,
      foldersTruncated: computed(() => storageMapRef.value?.foldersTruncated === true),
    } satisfies UseStorageControlReturn,
    start,
    stop,
  };
}

let sharedScope: EffectScope | null = null;
let sharedRuntime: ReturnType<typeof createStorageControlRuntime> | null = null;
let activeConsumers = 0;

export function useStorageControl(): UseStorageControlReturn {
  if (!sharedRuntime) {
    sharedScope = effectScope(true);
    sharedRuntime = sharedScope.run(() => createStorageControlRuntime())!;
  }
  if (getCurrentScope()) {
    activeConsumers += 1;
    if (activeConsumers === 1) sharedRuntime.start();
    onScopeDispose(() => {
      activeConsumers = Math.max(0, activeConsumers - 1);
      if (activeConsumers === 0) {
        sharedRuntime?.stop();
        sharedScope?.stop();
        sharedRuntime = null;
        sharedScope = null;
      }
    });
  }
  return sharedRuntime.api;
}

/** Test-only reset to isolate shared runtime state between test cases. */
export function __resetStorageControlForTests(): void {
  activeConsumers = 0;
  sharedRuntime?.stop();
  sharedScope?.stop();
  sharedRuntime = null;
  sharedScope = null;
}
