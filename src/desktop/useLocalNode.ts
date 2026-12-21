import { computed, getCurrentScope, onScopeDispose, reactive, ref, type Ref } from 'vue';
import { API_BASE, getAccessToken, onAuthCleared } from '../api/client';
import { driveApi } from '../api/drive';
import { hubUrlFromApiBase } from '../composables/usePhoneNode';
import { bridge, isDesktop } from './bridge';
import {
  DesktopError,
  type AgentEventMessage,
  type AgentStatusPayload,
  type DesktopDiskInfo,
  type DesktopInfo,
  type DesktopPauseCode,
  type DesktopPauseInfo,
  type LocalNodeProgress,
  type LocalNodeState,
} from './types';

const DISK_POLL_INTERVAL_MS = 30_000;
const EVENT_BURST_DEBOUNCE_MS = 250;

const VALID_PAUSE_CODES = new Set<DesktopPauseCode>([
  'user',
  'root_empty',
  'local_files_missing',
  'hub_deletes_many',
  'root_changed',
  'other',
]);

export function normalizeHubUrl(url: string): string {
  const stripped = hubUrlFromApiBase(url).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(stripped);
    const pathname = parsed.pathname.replace(/\/+$/, '').replace(/\/api$/, '');
    return `${parsed.origin.toLowerCase()}${pathname}`;
  } catch {
    return stripped.toLowerCase();
  }
}

function normalizePause(status: AgentStatusPayload | null): DesktopPauseInfo | null {
  if (!status) return null;

  if (status.pause && typeof status.pause === 'object') {
    const raw = status.pause;
    const code: DesktopPauseCode = VALID_PAUSE_CODES.has(raw.code) ? raw.code : 'other';
    const out: DesktopPauseInfo = {
      id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : null,
      code,
      restorable: Boolean(raw.restorable),
    };
    if (typeof raw.files === 'number' && Number.isFinite(raw.files)) out.files = raw.files;
    if (typeof raw.of === 'number' && Number.isFinite(raw.of)) out.of = raw.of;
    return out;
  }

  if (!status.paused) return null;

  const reason = typeof status.reason === 'string' ? status.reason.trim() : '';
  if (reason === 'paused by user') {
    return { id: null, code: 'user', restorable: false };
  }
  return { id: null, code: 'other', restorable: false };
}

function unwrapStatus(payload: unknown): AgentStatusPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as Record<string, unknown>;
  if (rec.status && typeof rec.status === 'object') {
    return rec.status as AgentStatusPayload;
  }
  return rec as AgentStatusPayload;
}

interface ActiveTransfer {
  path: string;
  doneBytes: number;
  totalBytes: number;
}

// Module-level shared state (singleton across all components on the page).
const desktopAvailableRef = ref<boolean>(isDesktop());
const infoRef = ref<DesktopInfo | null>(null);
const infoErrorCodeRef = ref<string | null>(null);
const statusRef = ref<AgentStatusPayload | null>(null);
const diskRef = ref<DesktopDiskInfo | null>(null);
const devicesLoadedRef = ref(false);
const accountDeviceIdsRef = ref<Set<string>>(new Set());
const activeTransfers = reactive(new Map<string, ActiveTransfer>());

let activeConsumers = 0;
let runtimeGeneration = 0;
let unlistenAgent: (() => void) | null = null;
let stopAuthClearHook: (() => void) | null = null;
let storageListenerBound = false;
let diskPollTimer: ReturnType<typeof setInterval> | null = null;
let statusDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let statusFetchInFlight = false;
let statusFetchDirty = false;
let lastAccountToken: string | null = null;
let accountGeneration = 0;

function resetAccountState(nextToken: string | null) {
  lastAccountToken = nextToken;
  accountGeneration += 1;
  devicesLoadedRef.value = false;
  accountDeviceIdsRef.value = new Set();
}

function syncAccountTokenIfChanged(): boolean {
  const current = getAccessToken();
  if (current !== lastAccountToken) {
    resetAccountState(current);
    return true;
  }
  return false;
}

const pauseComputed = computed<DesktopPauseInfo | null>(() => normalizePause(statusRef.value));

const isConfiguredAndSignedIn = computed<boolean>(() =>
  Boolean(infoRef.value?.configured && infoRef.value?.signed_in),
);

const nodeIdComputed = computed<string | null>(() => {
  if (!isConfiguredAndSignedIn.value) return null;
  const fromInfo = infoRef.value?.node_id;
  if (typeof fromInfo === 'string' && fromInfo.length > 0) return fromInfo;
  const fromStatus = statusRef.value?.node_id;
  return typeof fromStatus === 'string' && fromStatus.length > 0 ? fromStatus : null;
});

const featuresComputed = computed<string[]>(() => {
  const list = statusRef.value?.features;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
});

const accountMatchComputed = computed<'same' | 'wrong' | 'unknown'>(() => {
  if (!isConfiguredAndSignedIn.value) return 'unknown';
  if (!devicesLoadedRef.value) return 'unknown';

  const agentHub = infoRef.value?.hub_url;
  const agentNodeId = infoRef.value?.node_id;
  if (!agentHub || !agentNodeId) return 'wrong';

  const currentHub = normalizeHubUrl(hubUrlFromApiBase(API_BASE));
  const hubMatches = normalizeHubUrl(agentHub) === currentHub;
  const nodeMatches = accountDeviceIdsRef.value.has(agentNodeId);
  return hubMatches && nodeMatches ? 'same' : 'wrong';
});

const progressComputed = computed<LocalNodeProgress>(() => {
  let doneBytes = 0;
  let totalBytes = 0;
  const pathSet = new Set<string>();

  for (const item of activeTransfers.values()) {
    doneBytes += item.doneBytes;
    totalBytes += item.totalBytes;
    if (item.path) pathSet.add(item.path);
  }

  const st = statusRef.value;
  if (totalBytes === 0 && st) {
    const pendingDown = typeof st.pending_download_bytes === 'number' ? st.pending_download_bytes : 0;
    const pendingUp = typeof st.pending_upload_bytes === 'number' ? st.pending_upload_bytes : 0;
    totalBytes = pendingDown + pendingUp;
  }

  if (Array.isArray(st?.download_current_files)) {
    for (const p of st.download_current_files) {
      if (typeof p === 'string' && p.length > 0) pathSet.add(p);
    }
  }

  const materializedBytes = typeof st?.materialized_bytes === 'number' && Number.isFinite(st.materialized_bytes)
    ? st.materialized_bytes
    : 0;

  return {
    doneBytes,
    totalBytes,
    materializedBytes,
    activePaths: Array.from(pathSet),
  };
});

const stateComputed = computed<LocalNodeState>(() => {
  if (!desktopAvailableRef.value || !isDesktop()) return 'unavailable';
  if (infoErrorCodeRef.value === 'agent_missing') return 'agent_missing';
  if (infoErrorCodeRef.value === 'agent_too_old') return 'agent_too_old';
  if (!infoRef.value || !infoRef.value.configured || !infoRef.value.signed_in) return 'not_connected';
  if (accountMatchComputed.value === 'wrong') return 'wrong_account';
  if (!infoRef.value.running || !statusRef.value) return 'service_stopped';

  const currentPause = pauseComputed.value;
  if (currentPause) {
    return currentPause.code === 'user' ? 'paused' : 'guard_stop';
  }

  const st = statusRef.value;
  if (st.last_cycle?.offline === true || st.offline === true) return 'offline';

  const hasPending =
    st.running_cycle === true
    || (typeof st.pending_download_files === 'number' && st.pending_download_files > 0)
    || (typeof st.pending_upload_files === 'number' && st.pending_upload_files > 0)
    || activeTransfers.size > 0;
  if (hasPending) return 'syncing';

  return 'synced';
});

function applyStatusSnapshot(next: AgentStatusPayload | null) {
  statusRef.value = next;
  if (!next) {
    activeTransfers.clear();
    return;
  }
  const idle =
    !next.running_cycle
    && !(typeof next.pending_download_files === 'number' && next.pending_download_files > 0)
    && !(typeof next.pending_upload_files === 'number' && next.pending_upload_files > 0);
  if (idle) {
    activeTransfers.clear();
  }
}

async function fetchAccountDevices(): Promise<void> {
  syncAccountTokenIfChanged();
  const token = getAccessToken();
  if (!token) {
    devicesLoadedRef.value = false;
    accountDeviceIdsRef.value = new Set();
    return;
  }

  const reqGen = accountGeneration;
  const reqToken = token;
  try {
    const devices = await driveApi.listDevices();
    if (reqGen !== accountGeneration || getAccessToken() !== reqToken) {
      return;
    }
    const ids = new Set<string>();
    for (const dev of devices) {
      if (dev && typeof dev.id === 'string' && dev.id.length > 0) {
        ids.add(dev.id);
      }
    }
    accountDeviceIdsRef.value = ids;
    devicesLoadedRef.value = true;
  } catch {
    if (reqGen !== accountGeneration || getAccessToken() !== reqToken) {
      return;
    }
    devicesLoadedRef.value = false;
    accountDeviceIdsRef.value = new Set();
  }
}

async function fetchDisk(): Promise<void> {
  if (!isDesktop()) return;
  if (infoErrorCodeRef.value === 'agent_missing' || infoErrorCodeRef.value === 'agent_too_old') return;
  try {
    diskRef.value = await bridge.disk();
  } catch {
    // Keep previous disk reading or null on transient failure.
  }
}

async function fetchStatus(): Promise<void> {
  if (!isDesktop()) return;
  if (statusFetchInFlight) {
    statusFetchDirty = true;
    return;
  }
  statusFetchInFlight = true;
  statusFetchDirty = false;
  try {
    const raw = await bridge.request<AgentStatusPayload>('status');
    applyStatusSnapshot(unwrapStatus(raw));
  } catch (err) {
    const code = err instanceof DesktopError ? err.code : (err as { code?: unknown } | null)?.code;
    applyStatusSnapshot(null);
    if (code === 'not_configured') {
      void fetchInfo();
    } else if (infoRef.value && (code === 'not_running' || code === 'connect_failed' || code === 'socket_error')) {
      infoRef.value = { ...infoRef.value, running: false };
    }
  } finally {
    statusFetchInFlight = false;
    if (statusFetchDirty && activeConsumers > 0) {
      statusFetchDirty = false;
      scheduleStatusRefresh();
    }
  }
}

function clearStatusDebounce() {
  if (statusDebounceTimer !== null) {
    clearTimeout(statusDebounceTimer);
    statusDebounceTimer = null;
  }
}

function scheduleStatusRefresh() {
  if (statusDebounceTimer !== null) return;
  statusDebounceTimer = setTimeout(() => {
    statusDebounceTimer = null;
    void fetchStatus();
  }, EVENT_BURST_DEBOUNCE_MS);
}

async function fetchInfo(): Promise<DesktopInfo | null> {
  if (!isDesktop()) return null;
  try {
    const info = await bridge.info();
    infoErrorCodeRef.value = null;
    infoRef.value = info;
    if (!info.configured || !info.signed_in || !info.running) {
      applyStatusSnapshot(null);
    }
    return info;
  } catch (err) {
    const code = err instanceof DesktopError
      ? err.code
      : typeof (err as { code?: unknown } | null)?.code === 'string'
        ? ((err as { code: string }).code)
        : 'unknown';
    infoErrorCodeRef.value = code;
    if (code === 'agent_missing' || code === 'agent_too_old') {
      infoRef.value = null;
      applyStatusSnapshot(null);
    }
    return null;
  }
}

async function refresh(): Promise<void> {
  desktopAvailableRef.value = isDesktop();
  if (!desktopAvailableRef.value) return;
  syncAccountTokenIfChanged();

  const info = await fetchInfo();
  if (!info) return;

  const tasks: Promise<unknown>[] = [fetchDisk()];
  if (info.configured && info.signed_in) {
    tasks.push(fetchAccountDevices());
    if (info.running) {
      tasks.push(fetchStatus());
    } else {
      applyStatusSnapshot(null);
    }
  } else {
    applyStatusSnapshot(null);
  }
  await Promise.all(tasks);
}

function handleAgentEvent(msg: AgentEventMessage) {
  if (!isDesktop()) return;

  if (msg.type === 'connected') {
    clearStatusDebounce();
    const snapshot = unwrapStatus(msg.status);
    applyStatusSnapshot(snapshot);
    if (infoRef.value && !infoRef.value.running) {
      infoRef.value = { ...infoRef.value, running: true };
    }
    return;
  }

  if (msg.type === 'disconnected') {
    clearStatusDebounce();
    // Never show stale status as live: clear and re-read from status.
    applyStatusSnapshot(null);
    void fetchStatus();
    return;
  }

  if (msg.type !== 'event' || !msg.event || typeof msg.event !== 'object') return;
  const ev = msg.event;
  const kind = ev.event;

  if (kind === 'status') {
    clearStatusDebounce();
    applyStatusSnapshot(unwrapStatus(ev));
    return;
  }

  const base: AgentStatusPayload = statusRef.value ? { ...statusRef.value } : {};

  switch (kind) {
    case 'paused': {
      base.paused = true;
      base.running_cycle = false;
      base.reason = typeof ev.reason === 'string' ? ev.reason : null;
      base.pause = ev.pause && typeof ev.pause === 'object' ? (ev.pause as DesktopPauseInfo) : null;
      statusRef.value = base;
      break;
    }
    case 'resumed': {
      base.paused = false;
      base.reason = null;
      base.pause = null;
      statusRef.value = base;
      break;
    }
    case 'cycle_started': {
      base.running_cycle = true;
      statusRef.value = base;
      break;
    }
    case 'cycle_finished': {
      base.running_cycle = false;
      base.pending_download_files = 0;
      base.pending_upload_files = 0;
      if (ev.last_cycle && typeof ev.last_cycle === 'object') {
        base.last_cycle = ev.last_cycle as AgentStatusPayload['last_cycle'];
      } else if ('offline' in ev || 'failed' in ev) {
        base.last_cycle = {
          offline: Boolean(ev.offline),
          failed: Boolean(ev.failed),
        };
      }
      if (typeof ev.error === 'string' && ev.error.trim()) {
        base.last_error = ev.error.trim();
      } else if (!base.last_cycle?.failed) {
        base.last_error = null;
      }
      statusRef.value = base;
      activeTransfers.clear();
      break;
    }
    case 'error': {
      base.running_cycle = false;
      base.pending_download_files = 0;
      base.pending_upload_files = 0;
      const errMsg = typeof ev.message === 'string'
        ? ev.message
        : typeof ev.error === 'string'
          ? ev.error
          : null;
      if (errMsg && errMsg.trim()) base.last_error = errMsg.trim();
      statusRef.value = base;
      break;
    }
    case 'download_progress':
    case 'upload_progress': {
      const path = typeof ev.path === 'string'
        ? ev.path
        : typeof ev.name === 'string'
          ? ev.name
          : '';
      const key = path || (typeof ev.hash === 'string' ? ev.hash : kind);
      const done = typeof ev.done_bytes === 'number'
        ? ev.done_bytes
        : typeof ev.doneBytes === 'number'
          ? ev.doneBytes
          : 0;
      const total = typeof ev.total_bytes === 'number'
        ? ev.total_bytes
        : typeof ev.totalBytes === 'number'
          ? ev.totalBytes
          : 0;
      activeTransfers.set(key, { path, doneBytes: done, totalBytes: total });
      break;
    }
    case 'download_finished':
    case 'upload_finished': {
      const path = typeof ev.path === 'string'
        ? ev.path
        : typeof ev.name === 'string'
          ? ev.name
          : '';
      const key = path || (typeof ev.hash === 'string' ? ev.hash : '');
      if (key) activeTransfers.delete(key);
      break;
    }
    default:
      break;
  }

  scheduleStatusRefresh();
}

function handleStorageEvent(ev: StorageEvent) {
  if (ev.key !== null && ev.key !== 'token') return;
  if (syncAccountTokenIfChanged() && isDesktop() && isConfiguredAndSignedIn.value) {
    void fetchAccountDevices();
  }
}

function startRuntime() {
  if (!isDesktop()) return;
  const gen = ++runtimeGeneration;

  syncAccountTokenIfChanged();

  stopAuthClearHook = onAuthCleared(() => {
    resetAccountState(null);
  });

  if (typeof window !== 'undefined' && !storageListenerBound) {
    window.addEventListener('storage', handleStorageEvent);
    storageListenerBound = true;
  }

  void bridge.onAgentEvent(handleAgentEvent).then((unlisten) => {
    if (gen !== runtimeGeneration || activeConsumers === 0) {
      unlisten();
      return;
    }
    unlistenAgent = unlisten;
  }).catch(() => {});

  diskPollTimer = setInterval(() => {
    void fetchDisk();
  }, DISK_POLL_INTERVAL_MS);

  void refresh();
}

function stopRuntime() {
  runtimeGeneration += 1;
  clearStatusDebounce();
  statusFetchDirty = false;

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

  if (stopAuthClearHook) {
    stopAuthClearHook();
    stopAuthClearHook = null;
  }

  if (typeof window !== 'undefined' && storageListenerBound) {
    window.removeEventListener('storage', handleStorageEvent);
    storageListenerBound = false;
  }
}

export interface UseLocalNodeReturn {
  state: Ref<LocalNodeState>;
  info: Ref<DesktopInfo | null>;
  disk: Ref<DesktopDiskInfo | null>;
  pause: Ref<DesktopPauseInfo | null>;
  nodeId: Ref<string | null>;
  features: Ref<string[]>;
  progress: Ref<LocalNodeProgress>;
  refresh: () => Promise<void>;
}

export function useLocalNode(): UseLocalNodeReturn {
  desktopAvailableRef.value = isDesktop();
  if (getCurrentScope()) {
    activeConsumers += 1;
    if (activeConsumers === 1) {
      startRuntime();
    } else if (isDesktop() && syncAccountTokenIfChanged() && isConfiguredAndSignedIn.value) {
      void fetchAccountDevices();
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
    info: infoRef,
    disk: diskRef,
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
  desktopAvailableRef.value = isDesktop();
  infoRef.value = null;
  infoErrorCodeRef.value = null;
  statusRef.value = null;
  diskRef.value = null;
  devicesLoadedRef.value = false;
  accountDeviceIdsRef.value = new Set();
  activeTransfers.clear();
  statusFetchInFlight = false;
  statusFetchDirty = false;
  lastAccountToken = null;
  accountGeneration = 0;
}
