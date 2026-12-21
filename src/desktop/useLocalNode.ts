import { computed, getCurrentScope, onScopeDispose, shallowRef, type Ref } from 'vue';
import { API_BASE, isAuthenticated, onAuthChanged } from '../api/client';
import { driveApi } from '../api/drive';
import { hubUrlFromApiBase } from '../composables/usePhoneNode';
import { bridge, isDesktop } from './bridge';
import {
  createInitialLocalNodeModel,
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
  let running: Promise<void> | null = null;
  let pending: Args | null = null;

  const drain = async (first: Args): Promise<void> => {
    let current: Args | null = first;
    while (current !== null) {
      const batch = current;
      current = null;
      await execute(batch);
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
      const p = drain(args).finally(() => {
        if (running === p) {
          running = null;
        }
      });
      running = p;
      return p;
    },
    detach(): void {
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

let activeConsumers = 0;
let listenerGen = 0;
let unlistenAgent: (() => void) | null = null;
let stopAuthHook: (() => void) | null = null;
let storageListenerBound = false;
let diskPollTimer: ReturnType<typeof setInterval> | null = null;
let statusDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastDevicesAccountSeq = 0;

function clearStatusDebounce() {
  if (statusDebounceTimer !== null) {
    clearTimeout(statusDebounceTimer);
    statusDebounceTimer = null;
  }
}

const infoRunner = createSingleFlightRunner<{ session: number; gen: number }>(
  async ({ session, gen }) => {
    if (!isDesktop()) return;
    try {
      const info = await bridge.info();
      dispatch({ type: 'infoOk', session, gen, info });
    } catch (err) {
      dispatch({ type: 'infoErr', session, gen, code: extractErrorCode(err) });
    }
  },
);

const statusRunner = createSingleFlightRunner<{ session: number; gen: number }>(
  async ({ session, gen }) => {
    if (!isDesktop()) return;
    try {
      const payload = await bridge.request<AgentStatusPayload>('status');
      dispatch({ type: 'statusOk', session, gen, payload });
    } catch (err) {
      dispatch({ type: 'statusErr', session, gen, code: extractErrorCode(err) });
    }
  },
);

const devicesRunner = createSingleFlightRunner<{ session: number; gen: number; accountSeq: number }>(
  async ({ session, gen, accountSeq }) => {
    if (!isDesktop() || !isAuthenticated()) return;
    try {
      const devices = await driveApi.listDevices();
      const deviceIds = devices
        .map((d) => d?.id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);
      dispatch({ type: 'devicesOk', session, gen, accountSeq, deviceIds });
    } catch {
      dispatch({ type: 'devicesErr', session, gen, accountSeq });
    }
  },
);

const diskRunner = createSingleFlightRunner<{ session: number; gen: number }>(
  async ({ session, gen }) => {
    if (!isDesktop()) return;
    try {
      const disk = await bridge.disk();
      dispatch({ type: 'diskOk', session, gen, disk });
    } catch {
      dispatch({ type: 'diskErr', session, gen });
    }
  },
);

function runEffects(effects: readonly LocalNodeEffect[]): void {
  for (const effect of effects) {
    switch (effect.type) {
      case 'fetchInfo':
        void infoRunner.run({ session: effect.session, gen: effect.gen });
        break;
      case 'fetchStatus':
        void statusRunner.run({ session: effect.session, gen: effect.gen });
        break;
      case 'scheduleStatusRefresh':
        if (statusDebounceTimer === null) {
          const targetSession = effect.session;
          statusDebounceTimer = setTimeout(() => {
            statusDebounceTimer = null;
            if (modelRef.value.session === targetSession) {
              dispatch({ type: 'debouncedStatusDue' });
            }
          }, EVENT_BURST_DEBOUNCE_MS);
        }
        break;
      case 'cancelStatusDebounce':
        clearStatusDebounce();
        break;
      case 'fetchDevices':
        if (effect.accountSeq !== lastDevicesAccountSeq) {
          lastDevicesAccountSeq = effect.accountSeq;
          devicesRunner.detach();
        }
        void devicesRunner.run({
          session: effect.session,
          gen: effect.gen,
          accountSeq: effect.accountSeq,
        });
        break;
      case 'fetchDisk':
        void diskRunner.run({ session: effect.session, gen: effect.gen });
        break;
    }
  }
}

function dispatch(input: LocalNodeInput): void {
  const prevAccountSeq = modelRef.value.accountSeq;
  const result = reduce(modelRef.value, input);
  modelRef.value = result.model;
  if (result.model.accountSeq !== prevAccountSeq) {
    lastDevicesAccountSeq = result.model.accountSeq;
    devicesRunner.detach();
  }
  runEffects(result.effects);
}

function handleAuthTransition() {
  dispatch({ type: 'authChanged', signedIn: isAuthenticated() });
}

function handleStorageEvent(ev: StorageEvent) {
  if (ev.key !== null && ev.key !== 'token') return;
  handleAuthTransition();
}

function startRuntime() {
  const desktop = isDesktop();
  dispatch({
    type: 'setDesktopAvailable',
    available: desktop,
    currentHubUrl: currentPageHubUrl(),
  });
  if (!desktop) return;

  dispatch({
    type: 'start',
    signedIn: isAuthenticated(),
    currentHubUrl: currentPageHubUrl(),
  });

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
    dispatch({ type: 'pollDisk' });
  }, DISK_POLL_INTERVAL_MS);
}

function stopRuntime() {
  listenerGen += 1;
  clearStatusDebounce();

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
    type: 'setDesktopAvailable',
    available: desktop,
    currentHubUrl: currentPageHubUrl(),
  });
  if (!desktop) return;

  dispatch({
    type: 'refresh',
    signedIn: isAuthenticated(),
    currentHubUrl: currentPageHubUrl(),
  });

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
const diskComputed = computed<DesktopDiskInfo | null>(() => modelRef.value.disk);
const pauseComputed = computed<DesktopPauseInfo | null>(() => derivePause(modelRef.value));
const nodeIdComputed = computed<string | null>(() => deriveNodeId(modelRef.value));
const featuresComputed = computed<string[]>(() => deriveFeatures(modelRef.value));
const progressComputed = computed<LocalNodeProgress>(() => deriveProgress(modelRef.value));

export interface UseLocalNodeReturn {
  state: Ref<LocalNodeState>;
  ownership: Ref<LocalNodeOwnership>;
  info: Ref<DesktopInfo | null>;
  disk: Ref<DesktopDiskInfo | null>;
  pause: Ref<DesktopPauseInfo | null>;
  nodeId: Ref<string | null>;
  features: Ref<string[]>;
  progress: Ref<LocalNodeProgress>;
  refresh: () => Promise<void>;
}

export function useLocalNode(): UseLocalNodeReturn {
  const desktop = isDesktop();
  if (modelRef.value.desktopAvailable !== desktop) {
    dispatch({
      type: 'setDesktopAvailable',
      available: desktop,
      currentHubUrl: currentPageHubUrl(),
    });
  }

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
    disk: diskComputed,
    pause: pauseComputed,
    nodeId: nodeIdComputed,
    features: featuresComputed,
    progress: progressComputed,
    refresh,
  };
}

/** Test-only reset to isolate module-level singleton state between test cases. */
export function __resetLocalNodeForTests(): void {
  activeConsumers = 0;
  stopRuntime();
  lastDevicesAccountSeq = 0;
  modelRef.value = createInitialLocalNodeModel({
    desktopAvailable: isDesktop(),
    currentHubUrl: currentPageHubUrl(),
    signedIn: isAuthenticated(),
  });
}
