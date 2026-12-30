import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, type Ref } from 'vue';
import { API_BASE, isAuthenticated, onAuthChanged } from '../api/client';
import { driveApi } from '../api/drive';
import { hubUrlFromApiBase } from '../composables/usePhoneNode';
import { bridge, isDesktop } from './bridge';
import {
  createInitialLocalNodeModel,
  deriveCleanupUntil,
  deriveFeatures,
  deriveNodeId,
  deriveOwnership,
  derivePause,
  deriveProgress,
  deriveState,
  normalizeHubUrl,
  reduce,
  type LocalNodeEffect,
  type LocalNodeInput,
  type LocalNodeModel,
} from './localNodeModel';
import {
  DesktopError,
  type AgentStatusPayload,
  type DesktopDiskInfo,
  type DesktopInfo,
  type DesktopPauseInfo,
  type LocalNodeOwnership,
  type LocalNodeProgress,
  type LocalNodeState,
} from './types';
import { readHeldFolders, type HeldFolder } from './heldFolders';

export { normalizeHubUrl };

const DISK_POLL_INTERVAL_MS = 30_000;
const EVENT_BURST_DEBOUNCE_MS = 250;

interface SingleFlightRunner<Args> {
  run(args: Args): Promise<void>;
  detach(): void;
  waitIdle(): Promise<void>;
}

function createSingleFlightRunner<Args>(
  execute: (args: Args) => Promise<void>,
): SingleFlightRunner<Args> {
  let epoch = 0;
  let running: Promise<void> | null = null;
  let pending: Args | null = null;

  const drain = async (first: Args, myEpoch: number): Promise<void> => {
    let current: Args | null = first;
    while (current !== null && myEpoch === epoch) {
      const batch = current;
      current = null;
      await execute(batch);
      if (myEpoch !== epoch) return;
      if (pending !== null) {
        current = pending;
        pending = null;
      }
    }
  };

  return {
    run(args: Args): Promise<void> {
      if (running !== null) {
        pending = args;
        return running;
      }
      const myEpoch = epoch;
      const p = drain(args, myEpoch).finally(() => {
        if (myEpoch === epoch && running === p) {
          running = null;
        }
      });
      running = p;
      return p;
    },
    detach(): void {
      epoch += 1;
      running = null;
      pending = null;
    },
    waitIdle(): Promise<void> {
      return running ?? Promise.resolve();
    },
  };
}

function extractErrorCode(err: unknown): string {
  if (err instanceof DesktopError) return err.code;
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code.trim().length > 0 ? code.trim() : 'unknown';
}

function currentPageHubUrl(): string {
  return hubUrlFromApiBase(API_BASE);
}

// Module-level shared state (singleton across all components on the page).
const modelRef = shallowRef<LocalNodeModel>(
  createInitialLocalNodeModel({
    desktopAvailable: isDesktop(),
    currentHubUrl: currentPageHubUrl(),
    signedIn: isAuthenticated(),
  }),
);
const diskRef = ref<DesktopDiskInfo | null>(null);

let activeConsumers = 0;
let listenerGen = 0;
let diskGen = 0;
let unlistenAgent: (() => void) | null = null;
let stopAuthHook: (() => void) | null = null;
let storageListenerBound = false;
let diskPollTimer: ReturnType<typeof setInterval> | null = null;
let statusDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function clearStatusDebounce() {
  if (statusDebounceTimer !== null) {
    clearTimeout(statusDebounceTimer);
    statusDebounceTimer = null;
  }
}

/** Only these answers are a fact about the machine; any other `info` error is transient and is retried. */
const DEFINITIVE_INFO_CODES = new Set(['agent_missing', 'agent_too_old']);
const INFO_RETRY_FIRST_MS = 1000;
const INFO_RETRY_MAX_MS = 30_000;
let infoRetryTimer: ReturnType<typeof setTimeout> | null = null;
let infoRetryDelay = INFO_RETRY_FIRST_MS;
function clearInfoRetry() {
  if (infoRetryTimer !== null) {
    clearTimeout(infoRetryTimer);
    infoRetryTimer = null;
  }
  infoRetryDelay = INFO_RETRY_FIRST_MS;
}
function scheduleInfoRetry() {
  if (infoRetryTimer !== null || !modelRef.value.active) return;
  const delay = infoRetryDelay;
  infoRetryDelay = Math.min(INFO_RETRY_MAX_MS, infoRetryDelay * 2);
  infoRetryTimer = setTimeout(() => {
    infoRetryTimer = null;
    const m = modelRef.value;
    if (!m.active || m.info !== null || m.infoErrorCode === null || DEFINITIVE_INFO_CODES.has(m.infoErrorCode)) return;
    void infoRunner.run({ gen: m.infoGen });
  }, delay);
}

const infoRunner = createSingleFlightRunner<{ gen: number }>(
  async ({ gen }) => {
    if (!isDesktop()) return;
    try {
      const info = await bridge.info();
      clearInfoRetry();
      dispatch({ type: 'infoOk', gen, info });
    } catch (err) {
      const code = extractErrorCode(err);
      dispatch({ type: 'infoErr', gen, code });
      if (!DEFINITIVE_INFO_CODES.has(code) && gen === modelRef.value.infoGen) scheduleInfoRetry();
    }
  },
);

const statusRunner = createSingleFlightRunner<{ gen: number }>(
  async ({ gen }) => {
    if (!isDesktop()) return;
    try {
      const payload = await bridge.request<AgentStatusPayload>('status');
      dispatch({ type: 'statusOk', gen, payload });
    } catch (err) {
      dispatch({ type: 'statusErr', gen, code: extractErrorCode(err) });
    }
  },
);

const devicesRunner = createSingleFlightRunner<{ gen: number }>(
  async ({ gen }) => {
    if (!isDesktop() || !isAuthenticated()) return;
    try {
      const devices = await driveApi.listDevices();
      const deviceIds = devices
        .map((d) => d?.id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);
      dispatch({ type: 'devicesOk', gen, deviceIds });
    } catch {
      dispatch({ type: 'devicesErr', gen });
    }
  },
);

const diskRunner = createSingleFlightRunner<{ session: number; gen: number }>(
  async ({ session, gen }) => {
    if (!isDesktop()) return;
    try {
      const disk = await bridge.disk();
      if (session === modelRef.value.session && gen === diskGen) {
        diskRef.value = disk;
      }
    } catch {
      // Keep previous disk reading on transient failure.
    }
  },
);

function requestDisk(session: number) {
  if (!isDesktop()) return;
  const code = modelRef.value.infoErrorCode;
  if (code === 'agent_missing' || code === 'agent_too_old') return;
  const gen = ++diskGen;
  void diskRunner.run({ session, gen });
}

function runEffects(effects: readonly LocalNodeEffect[]): void {
  for (const effect of effects) {
    if (effect.session !== modelRef.value.session) continue;

    switch (effect.type) {
      case 'fetchInfo':
        if (effect.gen !== modelRef.value.infoGen) continue;
        void infoRunner.run({ gen: effect.gen });
        break;
      case 'fetchStatus':
        if (effect.gen !== modelRef.value.statusGen) continue;
        void statusRunner.run({ gen: effect.gen });
        break;
      case 'scheduleStatusRefresh':
        if (modelRef.value.active && statusDebounceTimer === null) {
          const targetSession = effect.session;
          statusDebounceTimer = setTimeout(() => {
            statusDebounceTimer = null;
            if (modelRef.value.active && modelRef.value.session === targetSession) {
              dispatch({ type: 'debouncedStatusDue' });
            }
          }, EVENT_BURST_DEBOUNCE_MS);
        }
        break;
      case 'cancelStatusDebounce':
        clearStatusDebounce();
        break;
      case 'fetchDevices':
        if (effect.gen !== modelRef.value.devicesGen) continue;
        void devicesRunner.run({ gen: effect.gen });
        break;
      case 'fetchDisk':
        requestDisk(effect.session);
        break;
    }
  }
}

function dispatch(input: LocalNodeInput): void {
  const result = reduce(modelRef.value, input);
  modelRef.value = result.model;
  runEffects(result.effects);
}

function handleAuthTransition() {
  devicesRunner.detach();
  dispatch({ type: 'authChanged', signedIn: isAuthenticated() });
}

function handleStorageEvent(ev: StorageEvent) {
  if (ev.key !== null && ev.key !== 'token') return;
  handleAuthTransition();
}

function startRuntime() {
  const desktop = isDesktop();
  dispatch({
    type: 'start',
    desktopAvailable: desktop,
    signedIn: isAuthenticated(),
    currentHubUrl: currentPageHubUrl(),
  });
  if (!desktop) return;

  const currentSession = modelRef.value.session;
  const currentListenerGen = ++listenerGen;

  stopAuthHook = onAuthChanged(() => {
    handleAuthTransition();
  });

  if (typeof window !== 'undefined' && !storageListenerBound) {
    window.addEventListener('storage', handleStorageEvent);
    storageListenerBound = true;
  }

  void bridge.onAgentEvent((message) => {
    dispatch({ type: 'agentEvent', session: currentSession, message });
  }).then((unlisten) => {
    if (currentListenerGen !== listenerGen || activeConsumers === 0) {
      unlisten();
      return;
    }
    unlistenAgent = unlisten;
  }).catch(() => {});

  diskPollTimer = setInterval(() => {
    if (modelRef.value.active && modelRef.value.session === currentSession) {
      requestDisk(currentSession);
    }
  }, DISK_POLL_INTERVAL_MS);
}

function stopRuntime() {
  listenerGen += 1;
  diskGen += 1;
  clearStatusDebounce();
  clearInfoRetry();

  if (unlistenAgent) {
    const fn = unlistenAgent;
    unlistenAgent = null;
    try {
      fn();
    } catch {
      // ignore unlisten errors during teardown
    }
  }

  if (diskPollTimer !== null) {
    clearInterval(diskPollTimer);
    diskPollTimer = null;
  }

  if (stopAuthHook) {
    stopAuthHook();
    stopAuthHook = null;
  }

  if (typeof window !== 'undefined' && storageListenerBound) {
    window.removeEventListener('storage', handleStorageEvent);
    storageListenerBound = false;
  }

  infoRunner.detach();
  statusRunner.detach();
  devicesRunner.detach();
  diskRunner.detach();

  dispatch({ type: 'stop' });
}

async function refresh(): Promise<void> {
  const desktop = isDesktop();
  dispatch({
    type: 'refresh',
    desktopAvailable: desktop,
    signedIn: isAuthenticated(),
    currentHubUrl: currentPageHubUrl(),
  });
  if (!desktop) return;

  await infoRunner.waitIdle();
  await Promise.all([
    diskRunner.waitIdle(),
    devicesRunner.waitIdle(),
    statusRunner.waitIdle(),
  ]);
}

const stateComputed = computed<LocalNodeState>(() => deriveState(modelRef.value));
const ownershipComputed = computed<LocalNodeOwnership>(() => deriveOwnership(modelRef.value));
const infoComputed = computed<DesktopInfo | null>(() => modelRef.value.info);
const pauseComputed = computed<DesktopPauseInfo | null>(() => derivePause(modelRef.value));
const nodeIdComputed = computed<string | null>(() => deriveNodeId(modelRef.value));
const featuresComputed = computed<string[]>(() => deriveFeatures(modelRef.value));
const cleanupUntilComputed = computed<number | null>(() => deriveCleanupUntil(modelRef.value));
const heldComputed = computed<HeldFolder[]>(() => readHeldFolders(modelRef.value.status));
const progressComputed = computed<LocalNodeProgress>(() => deriveProgress(modelRef.value));
/** True once `desktop_info` has answered (or said the service is missing/old): a transient error is not an answer, it is retried. */
const infoLoadedComputed = computed<boolean>(() => modelRef.value.info !== null
  || modelRef.value.infoErrorCode === 'agent_missing' || modelRef.value.infoErrorCode === 'agent_too_old');
const statusKnownComputed = computed<boolean>(() => modelRef.value.status !== null && modelRef.value.status !== undefined);

export interface UseLocalNodeReturn {
  state: Ref<LocalNodeState>;
  ownership: Ref<LocalNodeOwnership>;
  info: Ref<DesktopInfo | null>;
  disk: Ref<DesktopDiskInfo | null>;
  pause: Ref<DesktopPauseInfo | null>;
  nodeId: Ref<string | null>;
  features: Ref<string[]>;
  progress: Ref<LocalNodeProgress>;
  /** Epoch ms until which the service's cleanup mode is on (null: off). */
  cleanupUntil: Ref<number | null>;
  /** Folders the service holds back and does not send. */
  held: Ref<HeldFolder[]>;
  /** True once the service has sent a real status snapshot (before it, `syncing` is only a guess). */
  statusKnown: Ref<boolean>;
  /** False until the service's `info` has arrived: nothing may treat `not_connected` as a fact before that. */
  infoLoaded: Ref<boolean>;
  refresh: () => Promise<void>;
}

export function useLocalNode(): UseLocalNodeReturn {
  if (getCurrentScope()) {
    activeConsumers += 1;
    if (activeConsumers === 1) {
      startRuntime();
    }
    onScopeDispose(() => {
      activeConsumers = Math.max(0, activeConsumers - 1);
      if (activeConsumers === 0) {
        stopRuntime();
      }
    });
  }

  return {
    state: stateComputed,
    ownership: ownershipComputed,
    info: infoComputed,
    disk: diskRef,
    pause: pauseComputed,
    nodeId: nodeIdComputed,
    features: featuresComputed,
    progress: progressComputed,
    cleanupUntil: cleanupUntilComputed,
    held: heldComputed,
    statusKnown: statusKnownComputed,
    infoLoaded: infoLoadedComputed,
    refresh,
  };
}

/** Test-only reset to isolate module-level singleton state between test cases. */
export function __resetLocalNodeForTests(): void {
  activeConsumers = 0;
  stopRuntime();
  diskRef.value = null;
  diskGen = 0;
  modelRef.value = createInitialLocalNodeModel({
    desktopAvailable: isDesktop(),
    currentHubUrl: currentPageHubUrl(),
    signedIn: isAuthenticated(),
  });
}
