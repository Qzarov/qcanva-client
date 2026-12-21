import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, type ComputedRef, type Ref } from 'vue';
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
import { useLocalNode } from '../desktop/useLocalNode';
import { syncStateKey } from '../utils/deviceStatus';
import {
  HUB_PLACE_ID,
  buildMatrix,
  canRelease,
  rowTarget,
  type StorageRow,
} from './model';
import { applyBodyToPolicy, applyTargetMode, effectiveTargetMode } from './policy';

const DEVICES_POLL_INTERVAL_MS = 10_000;
const STORAGE_MAP_INTERVAL_MS = 30_000;
const POST_CHANGE_DELAYS_MS = [2_000, 10_000] as const;

export type StorageControlErrorCode =
  | 'last_copy'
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
  policyKnown: boolean;
  supportsSubscriptions: boolean;
  /** Present only for this computer when reported (> 0); null hides "Q Space занимает". */
  materializedBytes: number | null;
  /** Overall live transfer progress of this computer (never guessed per folder). */
  progress: LocalNodeProgress | null;
  device: DriveDevice | null;
}

export interface StorageQuota {
  usedBytes: number;
  limitBytes: number;
  planName: string;
}

export interface SetModeResult {
  undo: () => Promise<void>;
}

export interface UseStorageControlReturn {
  rows: ComputedRef<StorageRow[]>;
  places: ComputedRef<StoragePlace[]>;
  quota: Ref<StorageQuota | null>;
  loading: Ref<boolean>;
  error: Ref<string | null>;
  setMode: (rowId: string, placeId: string, mode: DriveStorageMode) => Promise<SetModeResult>;
  refresh: () => Promise<void>;
}

function isPageVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err ?? 'Unknown error');
}

function extractQuota(info: UserPlanInfo | null): StorageQuota | null {
  const limit = info?.plan?.maxStorageBytes;
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
    return null;
  }
  return {
    usedBytes: info?.usage?.storageBytes ?? 0,
    limitBytes: limit,
    planName: info!.plan!.name,
  };
}

interface StorageControlRuntime {
  api: UseStorageControlReturn;
  start: () => void;
  stop: () => void;
  reset: () => void;
}

function createStorageControlRuntime(): StorageControlRuntime {
  const localNode = useLocalNode();

  const devicesRef = shallowRef<DriveDevice[]>([]);
  const storageMapRef = shallowRef<DriveStorageMap | null>(null);
  const safetyFoldersRef = shallowRef<DriveSafetyFolderItem[] | null>(null);
  const policiesRef = shallowRef<Record<string, DriveDevicePolicy | null>>({});
  const quotaRef = ref<StorageQuota | null>(null);
  const loadingRef = ref<boolean>(true);
  const errorRef = ref<string | null>(null);
  const nowRef = ref<number>(Date.now());

  let active = false;
  let accountEpoch = 0;
  let storageMapMissing = false;
  let lastSlowRefreshAt = 0;
  let deferredStorageMap = false;

  let devicesGen = 0;
  let storageMapGen = 0;
  let quotaGen = 0;
  const policyGenByDevice = new Map<string, number>();

  let devicesInFlight: Promise<void> | null = null;
  let storageMapInFlight: Promise<void> | null = null;
  let pendingStorageMap = false;
  let quotaInFlight: Promise<void> | null = null;
  const policyInFlight = new Map<string, Promise<void>>();

  let devicesError: string | null = null;
  let storageMapError: string | null = null;
  const policyErrors = new Map<string, string>();

  function syncErrorRef() {
    if (devicesError) {
      errorRef.value = devicesError;
      return;
    }
    if (storageMapError) {
      errorRef.value = storageMapError;
      return;
    }
    const firstPolicyErr = policyErrors.values().next().value;
    errorRef.value = firstPolicyErr ?? null;
  }

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const postChangeTimers = new Set<ReturnType<typeof setTimeout>>();
  let stopAuthHook: (() => void) | null = null;
  let visibilityBound = false;
  let storageBound = false;

  // Per-device serial queue and synchronous pending target-mode tracker.
  const deviceQueues = new Map<string, Promise<unknown>>();
  const pendingModeByKey = new Map<string, { token: symbol; mode: DriveStorageMode }>();

  let prevRows: StorageRow[] = [];

  const ownDevices = computed<DriveDevice[]>(() => {
    // Foreign account (sameAccount === false => ownership === 'other'): never include that computer.
    const foreignNodeId =
      localNode.ownership.value === 'other' ? localNode.nodeId.value : null;
    if (!foreignNodeId) return devicesRef.value;
    return devicesRef.value.filter((d) => d.id !== foreignNodeId);
  });

  const places = computed<StoragePlace[]>(() => {
    const now = nowRef.value;
    const desktop = isDesktop();
    const isOwnLocal = desktop && localNode.ownership.value === 'own';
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

    for (const d of ownDevices.value) {
      const online = syncStateKey(d) !== 'logged_out' && isDeviceOnline(d.lastSeenAt, now);
      const isThis = localId !== null && d.id === localId;
      const policy = policies[d.id] ?? null;
      const hasPolicySubs = Array.isArray(policy?.subscriptions);
      const supportsSubscriptions = isThis
        ? hasPolicySubs && localFeatures.includes('subscriptions')
        : hasPolicySubs;
      const matBytes =
        isThis && localProgress && localProgress.materializedBytes > 0
          ? localProgress.materializedBytes
          : null;

      list.push({
        id: d.id,
        kind: d.kind,
        name: d.name,
        online,
        isThisDevice: isThis,
        policyKnown: policy !== null,
        supportsSubscriptions,
        materializedBytes: matBytes,
        progress: isThis ? localProgress : null,
        device: d,
      });
    }

    return list;
  });

  const rows = computed<StorageRow[]>(() => {
    const next = buildMatrix({
      storageMap: storageMapRef.value,
      safetyFolders: safetyFoldersRef.value,
      devices: ownDevices.value,
      policies: policiesRef.value,
      now: nowRef.value,
      prevRows,
    });
    prevRows = next;
    return next;
  });

  function clearPostChangeTimers() {
    for (const t of postChangeTimers) clearTimeout(t);
    postChangeTimers.clear();
  }

  function resetAccountData() {
    accountEpoch += 1;
    devicesGen += 1;
    storageMapGen += 1;
    quotaGen += 1;
    policyGenByDevice.clear();
    devicesInFlight = null;
    storageMapInFlight = null;
    pendingStorageMap = false;
    quotaInFlight = null;
    policyInFlight.clear();
    devicesError = null;
    storageMapError = null;
    policyErrors.clear();
    deviceQueues.clear();
    pendingModeByKey.clear();
    clearPostChangeTimers();

    storageMapMissing = false;
    lastSlowRefreshAt = 0;
    deferredStorageMap = false;
    prevRows = [];

    devicesRef.value = [];
    storageMapRef.value = null;
    safetyFoldersRef.value = null;
    policiesRef.value = {};
    quotaRef.value = null;
    errorRef.value = null;
  }

  function fetchDevicePolicy(deviceId: string, myEpoch: number): Promise<void> {
    const existing = policyInFlight.get(deviceId);
    if (existing) return existing;

    const gen = (policyGenByDevice.get(deviceId) ?? 0) + 1;
    policyGenByDevice.set(deviceId, gen);

    const p = (async () => {
      try {
        const policy = await driveApi.getDevicePolicy(deviceId);
        if (myEpoch !== accountEpoch || policyGenByDevice.get(deviceId) !== gen) return;
        policiesRef.value = { ...policiesRef.value, [deviceId]: policy };
        policyErrors.delete(deviceId);
        syncErrorRef();
      } catch (err) {
        if (myEpoch !== accountEpoch || policyGenByDevice.get(deviceId) !== gen) return;
        // Keep last loaded policy if we had one; otherwise record explicit null (known: false).
        if (!(deviceId in policiesRef.value)) {
          policiesRef.value = { ...policiesRef.value, [deviceId]: null };
        }
        policyErrors.set(deviceId, errorMessage(err));
        syncErrorRef();
      }
    })().finally(() => {
      if (policyInFlight.get(deviceId) === p) {
        policyInFlight.delete(deviceId);
      }
    });

    policyInFlight.set(deviceId, p);
    return p;
  }

  function fetchDevices(loadMissingPolicies: boolean, myEpoch: number): Promise<void> {
    if (!isAuthenticated()) return Promise.resolve();
    if (devicesInFlight) return devicesInFlight;

    const gen = ++devicesGen;
    const p = (async () => {
      try {
        const list = await driveApi.listDevices();
        if (myEpoch !== accountEpoch || gen !== devicesGen) return;
        nowRef.value = Date.now();
        devicesRef.value = list;
        devicesError = null;
        syncErrorRef();

        if (loadMissingPolicies) {
          const toLoad: Promise<void>[] = [];
          for (const d of list) {
            if (!(d.id in policiesRef.value)) {
              toLoad.push(fetchDevicePolicy(d.id, myEpoch));
            }
          }
          if (toLoad.length > 0) await Promise.all(toLoad);
        }
      } catch (err) {
        if (myEpoch !== accountEpoch || gen !== devicesGen) return;
        devicesError = errorMessage(err);
        syncErrorRef();
      }
    })().finally(() => {
      if (devicesInFlight === p) devicesInFlight = null;
    });

    devicesInFlight = p;
    return p;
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
            storageMapRef.value = map;
            storageMapError = null;
            syncErrorRef();
            lastSlowRefreshAt = Date.now();
            return;
          } catch (err) {
            if (myEpoch !== accountEpoch || gen !== storageMapGen) return;
            if (err instanceof ApiError && err.status === 404) {
              storageMapMissing = true;
              storageMapRef.value = null;
            } else {
              storageMapError = errorMessage(err);
              syncErrorRef();
              return;
            }
          }
        }

        // Hub without GET /api/drive/storage-map (404): fall back to safety/folders.
        const fallback = await driveApi.getSafetyFolders();
        if (myEpoch !== accountEpoch || gen !== storageMapGen) return;
        safetyFoldersRef.value = fallback.folders;
        storageMapError = null;
        syncErrorRef();
        lastSlowRefreshAt = Date.now();
      } catch (err) {
        if (myEpoch !== accountEpoch || gen !== storageMapGen) return;
        if (!(err instanceof ApiError && err.status === 404)) {
          storageMapError = errorMessage(err);
          syncErrorRef();
        }
      }
    })().finally(() => {
      if (storageMapInFlight === p) {
        storageMapInFlight = null;
        if (pendingStorageMap && active && myEpoch === accountEpoch && isPageVisible()) {
          pendingStorageMap = false;
          void fetchStorageMap(myEpoch);
        } else {
          pendingStorageMap = false;
        }
      }
    });

    storageMapInFlight = p;
    return p;
  }

  function fetchQuota(myEpoch: number): Promise<void> {
    if (!isAuthenticated()) return Promise.resolve();
    if (quotaInFlight) return quotaInFlight;

    const gen = ++quotaGen;
    const p = (async () => {
      try {
        const info = await plansApi.mine();
        if (myEpoch !== accountEpoch || gen !== quotaGen) return;
        quotaRef.value = extractQuota(info);
      } catch {
        // Quota is auxiliary; keep previous value on error.
      }
    })().finally(() => {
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
    if (isInitial) loadingRef.value = true;
    try {
      await Promise.all([
        fetchDevices(false, myEpoch).then(() => {
          if (myEpoch !== accountEpoch) return;
          return Promise.all(ownDevices.value.map((d) => fetchDevicePolicy(d.id, myEpoch)));
        }),
        fetchStorageMap(myEpoch),
        fetchQuota(myEpoch),
      ]);
      if (myEpoch !== accountEpoch) return;
      lastSlowRefreshAt = Date.now();
    } finally {
      if (myEpoch === accountEpoch) {
        loadingRef.value = false;
      }
    }
  }

  function schedulePostChangeStorageMap(myEpoch: number) {
    for (const delay of POST_CHANGE_DELAYS_MS) {
      const timer = setTimeout(() => {
        postChangeTimers.delete(timer);
        if (!active || myEpoch !== accountEpoch) return;
        if (!isPageVisible()) {
          deferredStorageMap = true;
          return;
        }
        void fetchStorageMap(myEpoch);
      }, delay);
      postChangeTimers.add(timer);
    }
  }

  function pollTick() {
    if (!active || !isAuthenticated() || !isPageVisible()) return;
    const now = Date.now();
    nowRef.value = now;
    const myEpoch = accountEpoch;
    const slowDue = now - lastSlowRefreshAt >= STORAGE_MAP_INTERVAL_MS;

    if (slowDue) {
      lastSlowRefreshAt = now;
      void fetchDevices(false, myEpoch).then(() => {
        if (myEpoch !== accountEpoch) return;
        return Promise.all(ownDevices.value.map((d) => fetchDevicePolicy(d.id, myEpoch)));
      });
      void fetchStorageMap(myEpoch);
      void fetchQuota(myEpoch);
    } else {
      // Fast 10s poll: devices only (plus policy once for any newly discovered device).
      void fetchDevices(true, myEpoch);
    }
  }

  function onVisibilityChange() {
    if (!active || !isPageVisible() || !isAuthenticated()) return;
    const now = Date.now();
    nowRef.value = now;
    const myEpoch = accountEpoch;
    const slowDue = deferredStorageMap || now - lastSlowRefreshAt >= STORAGE_MAP_INTERVAL_MS;
    deferredStorageMap = false;

    if (slowDue) {
      lastSlowRefreshAt = now;
      void fetchDevices(false, myEpoch).then(() => {
        if (myEpoch !== accountEpoch) return;
        return Promise.all(ownDevices.value.map((d) => fetchDevicePolicy(d.id, myEpoch)));
      });
      void fetchStorageMap(myEpoch);
    } else {
      void fetchDevices(true, myEpoch);
    }
  }

  function handleAuthTransition() {
    resetAccountData();
    if (active && isAuthenticated()) {
      void runFullRefresh(true);
    } else {
      loadingRef.value = false;
    }
  }

  function onStorageEvent(ev: StorageEvent) {
    if (ev.key !== null && ev.key !== 'token') return;
    handleAuthTransition();
  }

  function enqueueForDevice<T>(deviceId: string, task: () => Promise<T>): Promise<T> {
    const prev = deviceQueues.get(deviceId);
    let run: Promise<T>;
    if (!prev) {
      try {
        run = task();
      } catch (err) {
        run = Promise.reject(err);
      }
    } else {
      run = prev.then(task, task);
    }
    const cleanup = run.finally(() => {
      if (deviceQueues.get(deviceId) === cleanup) {
        deviceQueues.delete(deviceId);
      }
    });
    // Avoid unhandled rejection warnings on the internal queue tail while returning `run` to caller.
    cleanup.catch(() => {});
    deviceQueues.set(deviceId, cleanup);
    return run;
  }

  function runModeChange(
    rowId: string,
    placeId: string,
    expectedMode: DriveStorageMode,
    nextMode: DriveStorageMode,
    myEpoch: number,
  ): Promise<void> {
    const key = `${placeId}:${rowId}`;
    const token = Symbol('pendingMode');
    pendingModeByKey.set(key, { token, mode: nextMode });

    return enqueueForDevice(placeId, async () => {
      if (myEpoch !== accountEpoch) {
        throw new StorageControlError('account_changed', 'Account changed');
      }

      const latestRow = rows.value.find((r) => r.id === rowId);
      if (!latestRow) {
        throw new StorageControlError('unknown_target', 'Unknown storage row');
      }
      const target = rowTarget(latestRow);

      // Refuse last_copy by itself even if the caller did not check canRelease.
      if (nextMode !== 'full') {
        const releaseCheck = canRelease(latestRow, placeId);
        if (releaseCheck.ok === false && releaseCheck.why === 'last_copy') {
          throw new StorageControlError(
            'last_copy',
            'Cannot release: this device holds the only verified copy',
          );
        }
      }

      const prevPolicy = policiesRef.value[placeId] ?? null;
      const rollback = () => {
        if (myEpoch !== accountEpoch) return;
        if (prevPolicy !== null) {
          policiesRef.value = { ...policiesRef.value, [placeId]: prevPolicy };
        }
      };

      // Optimistic update so UI responds immediately.
      if (prevPolicy !== null) {
        const optimisticBody = applyTargetMode(prevPolicy, target, nextMode);
        policiesRef.value = {
          ...policiesRef.value,
          [placeId]: applyBodyToPolicy(prevPolicy, optimisticBody),
        };
      }

      // Re-read current policy from hub before writing.
      let freshPolicy: DriveDevicePolicy;
      try {
        freshPolicy = await driveApi.getDevicePolicy(placeId);
      } catch (err) {
        rollback();
        throw err;
      }

      if (myEpoch !== accountEpoch) {
        throw new StorageControlError('account_changed', 'Account changed');
      }

      const remoteMode = effectiveTargetMode(freshPolicy, target);
      if (remoteMode !== expectedMode) {
        // Conflict: do NOT write, refresh table with hub's current policy.
        policiesRef.value = { ...policiesRef.value, [placeId]: freshPolicy };
        throw new StorageControlError(
          'changed_elsewhere',
          'Уже изменено на другом устройстве',
        );
      }

      const putBody = applyTargetMode(freshPolicy, target, nextMode);
      let savedPolicy: DriveDevicePolicy;
      try {
        savedPolicy = await driveApi.setDevicePolicy(placeId, putBody);
      } catch (err) {
        rollback();
        throw err;
      }

      if (myEpoch !== accountEpoch) {
        throw new StorageControlError('account_changed', 'Account changed');
      }

      policiesRef.value = { ...policiesRef.value, [placeId]: savedPolicy };

      // For this computer (own account), trigger sync_now; its failure is not an error of setMode.
      if (
        isDesktop() &&
        localNode.ownership.value === 'own' &&
        localNode.nodeId.value === placeId
      ) {
        try {
          await bridge.request('sync_now');
        } catch {
          // Intentionally ignored per spec.
        }
      }

      schedulePostChangeStorageMap(myEpoch);
    }).finally(() => {
      if (pendingModeByKey.get(key)?.token === token) {
        pendingModeByKey.delete(key);
      }
    });
  }

  async function setMode(
    rowId: string,
    placeId: string,
    mode: DriveStorageMode,
  ): Promise<SetModeResult> {
    if (placeId === HUB_PLACE_ID) {
      throw new StorageControlError('read_only_place', 'Hub storage mode cannot be changed');
    }

    const row = rows.value.find((r) => r.id === rowId);
    if (!row) {
      throw new StorageControlError('unknown_target', 'Unknown storage row');
    }
    const place = row.places[placeId];
    if (!place) {
      throw new StorageControlError('unknown_target', 'Unknown place');
    }
    if (!place.known || place.mode === null) {
      throw new StorageControlError('policy_unknown', 'Device policy is unknown');
    }

    const myEpoch = accountEpoch;
    const key = `${placeId}:${rowId}`;
    const shownMode = pendingModeByKey.get(key)?.mode ?? place.mode;

    await runModeChange(rowId, placeId, shownMode, mode, myEpoch);

    return {
      undo: () => runModeChange(rowId, placeId, mode, shownMode, myEpoch),
    };
  }

  function start() {
    if (active) return;
    active = true;
    stopAuthHook = onAuthChanged(handleAuthTransition);

    if (typeof document !== 'undefined' && !visibilityBound) {
      document.addEventListener('visibilitychange', onVisibilityChange);
      visibilityBound = true;
    }
    if (typeof window !== 'undefined' && !storageBound) {
      window.addEventListener('storage', onStorageEvent);
      storageBound = true;
    }

    pollTimer = setInterval(pollTick, DEVICES_POLL_INTERVAL_MS);
    void runFullRefresh(true);
  }

  function stop() {
    active = false;
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (stopAuthHook) {
      stopAuthHook();
      stopAuthHook = null;
    }
    if (typeof document !== 'undefined' && visibilityBound) {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      visibilityBound = false;
    }
    if (typeof window !== 'undefined' && storageBound) {
      window.removeEventListener('storage', onStorageEvent);
      storageBound = false;
    }
    resetAccountData();
    loadingRef.value = true;
  }

  function reset() {
    stop();
  }

  return {
    api: {
      rows,
      places,
      quota: quotaRef,
      loading: loadingRef,
      error: errorRef,
      setMode,
      refresh: () => runFullRefresh(false),
    },
    start,
    stop,
    reset,
  };
}

let sharedRuntime: StorageControlRuntime | null = null;
let activeConsumers = 0;

export function useStorageControl(): UseStorageControlReturn {
  if (getCurrentScope()) {
    if (!sharedRuntime) {
      sharedRuntime = createStorageControlRuntime();
    }
    activeConsumers += 1;
    if (activeConsumers === 1) {
      sharedRuntime.start();
    }
    onScopeDispose(() => {
      activeConsumers = Math.max(0, activeConsumers - 1);
      if (activeConsumers === 0 && sharedRuntime) {
        sharedRuntime.stop();
        sharedRuntime = null;
      }
    });
    return sharedRuntime.api;
  }

  // Standalone call outside a Vue effect scope gets an isolated instance.
  return createStorageControlRuntime().api;
}

/** Test-only reset to isolate module-level shared state between test cases. */
export function __resetStorageControlForTests(): void {
  activeConsumers = 0;
  if (sharedRuntime) {
    sharedRuntime.reset();
    sharedRuntime = null;
  }
}
