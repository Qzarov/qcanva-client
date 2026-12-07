import { computed, reactive, ref } from 'vue';
import type { PluginListenerHandle } from '@capacitor/core';
import { API_BASE, getAccessToken } from '../api/client';
import { formatFileSize } from '../api/drive';
import { useActivityJournal } from './useActivityJournal';
import { useI18n, type MessageKey } from './useI18n';
import {
  qspaceAgent,
  type AgentAvailability,
  type AgentPermissions,
  type AgentSnapshot,
  type CycleSummary,
  type EvictOutcome,
  type FetchOutcome,
  type NodeEvent,
  type PolicyInfo,
} from '../native/qspaceAgent';

/**
 * "This phone as storage": one shared view of the Android storage node for
 * every screen that needs it (Q ЦУП, file properties, the file menu). State
 * lives at module level so the screens agree on whether the node is on and
 * which hub device is this phone.
 */

export interface LiveDownload {
  hash: string;
  doneBytes: number;
  totalBytes: number;
}

export interface LiveUpload {
  hash: string;
  name: string;
  doneBytes: number;
  totalBytes: number;
}

export interface EvictSummary {
  freedBytes: number;
  evicted: number;
  /** Refused files with the hub's reason, e.g. `last_copy`. */
  refused: Array<{ path: string; reason: string }>;
}

/** The plugin error code, when the call was rejected by the native side. */
export function phoneErrorCode(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}

const ERROR_KEYS = {
  SIGNED_OUT: 'phoneErrSignedOut',
  PERMISSION_ALL_FILES: 'phoneErrAllFiles',
  NOT_REGISTERED: 'phoneErrNotRegistered',
  Unauthorized: 'phoneErrUnauthorized',
  HubUnavailable: 'phoneErrHubUnavailable',
} as const satisfies Record<string, MessageKey>;

/** A readable message for a failed node call, in the interface language. */
export function phoneErrorText(err: unknown, t: (key: MessageKey) => string): string {
  const code = phoneErrorCode(err);
  if (code && code in ERROR_KEYS) return t(ERROR_KEYS[code as keyof typeof ERROR_KEYS]);
  const message = err instanceof Error ? err.message : String((err as { message?: unknown })?.message ?? err ?? '');
  return message || t('phoneActionFailed');
}

/**
 * The hub origin for the storage node: the core adds `/api/drive/...` to it,
 * so a trailing `/api` of the client's API base is dropped.
 */
export function hubUrlFromApiBase(apiBase: string, origin?: string): string {
  let base = apiBase.trim().replace(/\/+$/, '');
  if (base.startsWith('/')) {
    base = `${origin ?? (typeof window !== 'undefined' ? window.location.origin : '')}${base}`;
  }
  return base.replace(/\/api$/, '');
}

export function summarizeEvict(results: EvictOutcome[]): EvictSummary {
  const summary: EvictSummary = { freedBytes: 0, evicted: 0, refused: [] };
  for (const r of results) {
    if (r.success) {
      summary.evicted += 1;
      summary.freedBytes += r.bytes;
    } else {
      summary.refused.push({ path: r.path, reason: r.error || 'unknown' });
    }
  }
  return summary;
}

/** What "Download to phone" did, for a toast or an inline note. */
export function phoneFetchText(
  outcome: FetchOutcome,
  t: (key: MessageKey) => string,
  formatSize: (bytes: number) => string,
): string {
  if (!outcome.queuedFiles) return t('phoneFetchNothing');
  return t('phoneFetchQueued')
    .replace('{n}', String(outcome.queuedFiles))
    .replace('{size}', formatSize(outcome.queuedBytes));
}

/**
 * What "Free up space" did. A refusal because the phone holds the last copy
 * gets its own explanation; the user cannot act on the raw reason code.
 */
export function phoneEvictText(
  summary: EvictSummary,
  t: (key: MessageKey) => string,
  formatSize: (bytes: number) => string,
): { text: string; refused: boolean } {
  const lines: string[] = [];
  if (summary.evicted > 0) lines.push(t('phoneEvictDone').replace('{size}', formatSize(summary.freedBytes)));
  const reasons = new Set(summary.refused.map((r) => r.reason));
  if (reasons.has('last_copy')) lines.push(t('phoneEvictLastCopy'));
  const other = [...reasons].filter((r) => r !== 'last_copy');
  if (other.length) lines.push(t('phoneEvictRefused').replace('{name}', other.join(', ')));
  if (!lines.length) lines.push(t('phoneEvictNothing'));
  return { text: lines.join(' '), refused: summary.refused.length > 0 };
}

export const PHONE_HUB_STORAGE_KEY = 'qspace.phoneHubUrl';

function readStoredPhoneHubUrl(): string | null {
  try {
    return localStorage.getItem(PHONE_HUB_STORAGE_KEY);
  } catch {
    return null;
  }
}

const registeredHubUrl = ref<string | null>(readStoredPhoneHubUrl());
const availability = ref<AgentAvailability | null>(null);
const snapshot = ref<AgentSnapshot | null>(null);
const permissions = ref<AgentPermissions | null>(null);
const policy = ref<PolicyInfo | null>(null);
const lastCycle = ref<CycleSummary | null>(null);
const liveDownloads = reactive(new Map<string, LiveDownload>());
const liveUploads = reactive(new Map<string, LiveUpload>());

let loading: Promise<void> | null = null;
let listener: Promise<PluginListenerHandle> | null = null;
let subscribers = 0;
let statusTimer: ReturnType<typeof setTimeout> | null = null;

const available = computed(() => availability.value?.available === true);
const registered = computed(() => snapshot.value?.registered ?? availability.value?.registered ?? false);
const enabled = computed(() => snapshot.value?.enabled ?? availability.value?.enabled ?? false);
const running = computed(() => snapshot.value?.running ?? availability.value?.running ?? false);
/** The node is set up and switched on: file actions make sense. */
const active = computed(() => available.value && registered.value && enabled.value);
/** The hub device id of this phone, once the node could be read. */
const nodeId = computed(() => snapshot.value?.node?.nodeId || null);

async function refreshAvailability(): Promise<void> {
  try {
    availability.value = await qspaceAgent.isAvailable();
  } catch {
    availability.value = {
      available: false,
      availability: 'not_bundled',
      registered: false,
      enabled: false,
      running: false,
    };
  }
}

async function refreshStatus(): Promise<void> {
  if (!available.value) return;
  try {
    snapshot.value = await qspaceAgent.status();
  } catch {
    // Keep the last snapshot: the next event or poll tries again.
  }
}

async function refreshPermissions(): Promise<void> {
  if (!available.value) return;
  try {
    permissions.value = await qspaceAgent.permissionState();
  } catch {
    permissions.value = null;
  }
}

async function refreshPolicy(): Promise<void> {
  if (!available.value || !registered.value) return;
  try {
    policy.value = await qspaceAgent.policy();
  } catch {
    // Offline or not opened yet: the mode stays unknown.
  }
}

/** Status updates arrive in bursts (one per finished download); read once per burst. */
function scheduleStatus(delay = 400) {
  if (statusTimer) return;
  statusTimer = setTimeout(() => {
    statusTimer = null;
    void refreshStatus();
  }, delay);
}

const PHONE_SYNC_GROUP_KEY = 'phone-node:sync';
let phoneSyncTracked = false;

function syncPhoneTransfersToJournal() {
  const journal = useActivityJournal();
  const { t } = useI18n();
  const activeCount = liveDownloads.size + liveUploads.size;
  if (activeCount > 0) {
    let doneBytes = 0;
    let totalBytes = 0;
    for (const item of liveDownloads.values()) {
      doneBytes += item.doneBytes;
      totalBytes += item.totalBytes;
    }
    for (const item of liveUploads.values()) {
      doneBytes += item.doneBytes;
      totalBytes += item.totalBytes;
    }
    const progress = totalBytes > 0 ? Math.round((doneBytes / totalBytes) * 100) : null;
    phoneSyncTracked = true;
    journal.upsertGroupTask(PHONE_SYNC_GROUP_KEY, {
      kind: 'sync',
      title: t('activityJournalPhoneSyncTitle'),
      detail: totalBytes > 0 ? `${formatFileSize(doneBytes)} / ${formatFileSize(totalBytes)}` : undefined,
      progress,
      status: 'running',
      cancellable: false,
    });
  } else if (phoneSyncTracked) {
    phoneSyncTracked = false;
    journal.upsertGroupTask(PHONE_SYNC_GROUP_KEY, {
      kind: 'sync',
      title: t('activityJournalPhoneSyncTitle'),
      progress: 100,
      status: 'done',
      cancellable: false,
    });
  }
}

function onEvent(event: NodeEvent) {
  switch (event.type) {
    case 'state':
      if (snapshot.value) {
        snapshot.value = { ...snapshot.value, running: event.running, lastError: event.error };
      }
      scheduleStatus(0);
      break;
    case 'cycleFinished':
      lastCycle.value = event.summary;
      if (phoneSyncTracked && liveDownloads.size === 0 && liveUploads.size === 0) {
        syncPhoneTransfersToJournal();
      }
      scheduleStatus(0);
      break;
    case 'paused':
    case 'resumed':
      if (snapshot.value?.node) {
        snapshot.value = {
          ...snapshot.value,
          node: {
            ...snapshot.value.node,
            paused: event.type === 'paused',
            pauseReason: event.type === 'paused' ? event.reason : null,
          },
        };
      }
      scheduleStatus();
      break;
    case 'downloadProgress':
      liveDownloads.set(event.hash, {
        hash: event.hash,
        doneBytes: event.doneBytes,
        totalBytes: event.totalBytes,
      });
      syncPhoneTransfersToJournal();
      break;
    case 'downloadFinished':
      liveDownloads.delete(event.hash);
      syncPhoneTransfersToJournal();
      scheduleStatus();
      break;
    case 'uploadProgress':
      liveUploads.set(event.hash, {
        hash: event.hash,
        name: event.name,
        doneBytes: event.doneBytes,
        totalBytes: event.totalBytes,
      });
      syncPhoneTransfersToJournal();
      break;
    case 'uploadFinished':
      liveUploads.delete(event.hash);
      syncPhoneTransfersToJournal();
      scheduleStatus();
      break;
    case 'stopped':
      liveDownloads.clear();
      liveUploads.clear();
      if (snapshot.value) {
        snapshot.value = {
          ...snapshot.value,
          running: false,
          lastError: event.reason ?? snapshot.value.lastError,
        };
      }
      if (phoneSyncTracked) {
        phoneSyncTracked = false;
        if (event.reason) {
          useActivityJournal().upsertGroupTask(PHONE_SYNC_GROUP_KEY, {
            kind: 'sync',
            title: useI18n().t('activityJournalPhoneSyncTitle'),
            detail: event.reason,
            progress: null,
            status: 'error',
            cancellable: false,
          });
        } else {
          useActivityJournal().removeGroupTask(PHONE_SYNC_GROUP_KEY, { runningOnly: true });
        }
      }
      scheduleStatus(0);
      break;
    case 'error':
      if (snapshot.value) snapshot.value = { ...snapshot.value, lastError: event.message };
      if (phoneSyncTracked) {
        phoneSyncTracked = false;
        useActivityJournal().upsertGroupTask(PHONE_SYNC_GROUP_KEY, {
          kind: 'sync',
          title: useI18n().t('activityJournalPhoneSyncTitle'),
          detail: event.message,
          progress: null,
          status: 'error',
          cancellable: false,
        });
      }
      break;
  }
}

/** Reads availability once (and the status when the node exists). */
function ensureLoaded(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      await refreshAvailability();
      if (available.value) {
        await Promise.all([refreshStatus(), refreshPermissions()]);
        await refreshPolicy();
      }
    })();
  }
  return loading;
}

/** Live node events while a screen needs them; call the returned function to stop. */
function subscribe(): () => void {
  subscribers += 1;
  if (!listener) listener = qspaceAgent.onEvent(onEvent);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    subscribers -= 1;
    if (subscribers === 0 && listener) {
      const handle = listener;
      listener = null;
      void handle.then((h) => h.remove()).catch(() => {});
    }
  };
}

/** Registers this phone on the hub as a `phone` device and starts the service. */
async function enable(options: { root?: string; reconnect?: boolean } = {}): Promise<void> {
  const currentHub = hubUrlFromApiBase(API_BASE);
  const hubMismatch = Boolean(registered.value && registeredHubUrl.value && registeredHubUrl.value !== currentHub);
  if (!registered.value || options.reconnect || hubMismatch) {
    const userToken = getAccessToken();
    if (!userToken) {
      const err = new Error('Not signed in') as Error & { code: string };
      err.code = 'SIGNED_OUT';
      throw err;
    }
    const info = await qspaceAgent.register({
      hubUrl: currentHub,
      userToken,
      root: options.root?.trim() || undefined,
    });
    if (info && typeof info.hubUrl === 'string') {
      try {
        localStorage.setItem(PHONE_HUB_STORAGE_KEY, info.hubUrl);
      } catch {}
      registeredHubUrl.value = info.hubUrl;
    }
  }
  await qspaceAgent.start();
  await refreshAvailability();
  await refreshStatus();
  await refreshPolicy();
}

async function disable(): Promise<void> {
  await qspaceAgent.stop();
  liveDownloads.clear();
  liveUploads.clear();
  phoneSyncTracked = false;
  useActivityJournal().removeGroupTask(PHONE_SYNC_GROUP_KEY, { runningOnly: true });
  await refreshAvailability();
  await refreshStatus();
}

async function syncNow(): Promise<void> {
  phoneSyncTracked = true;
  useActivityJournal().upsertGroupTask(PHONE_SYNC_GROUP_KEY, {
    kind: 'sync',
    title: useI18n().t('activityJournalPhoneSyncTitle'),
    progress: null,
    status: 'running',
    cancellable: false,
  });
  try {
    await qspaceAgent.syncNow();
    if (liveDownloads.size === 0 && liveUploads.size === 0) {
      syncPhoneTransfersToJournal();
    }
    scheduleStatus();
  } catch (err) {
    phoneSyncTracked = false;
    useActivityJournal().upsertGroupTask(PHONE_SYNC_GROUP_KEY, {
      kind: 'sync',
      title: useI18n().t('activityJournalPhoneSyncTitle'),
      detail: phoneErrorText(err, useI18n().t),
      progress: null,
      status: 'error',
      cancellable: false,
    });
    throw err;
  }
}

async function retrySync(): Promise<void> {
  phoneSyncTracked = true;
  useActivityJournal().upsertGroupTask(PHONE_SYNC_GROUP_KEY, {
    kind: 'sync',
    title: useI18n().t('activityJournalPhoneSyncTitle'),
    progress: null,
    status: 'running',
    cancellable: false,
  });
  try {
    await qspaceAgent.retrySync();
    if (liveDownloads.size === 0 && liveUploads.size === 0) {
      syncPhoneTransfersToJournal();
    }
    scheduleStatus(0);
  } catch (err) {
    phoneSyncTracked = false;
    useActivityJournal().upsertGroupTask(PHONE_SYNC_GROUP_KEY, {
      kind: 'sync',
      title: useI18n().t('activityJournalPhoneSyncTitle'),
      detail: phoneErrorText(err, useI18n().t),
      progress: null,
      status: 'error',
      cancellable: false,
    });
    throw err;
  }
}

async function setAppForeground(foreground: boolean): Promise<void> {
  try {
    await qspaceAgent.setAppForeground({ foreground });
  } catch {
    // Non-Android or stub builds: safe no-op.
  }
}

function scrubDiagnosticText(value: string): string {
  return value
    .replace(/(Authorization\s*[:=]\s*)(?:Bearer\s+|Basic\s+|Token\s+)?[^\s,"';]+/gi, '$1[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]')
    .replace(/\b(qcv|gho|ghp|ghs)_[A-Za-z0-9_-]+/g, '$1_[REDACTED]')
    .replace(
      /((?:"|')?(?:device_token|deviceToken|access_token|accessToken|userToken|refresh_token|password|secret)(?:"|')?\s*[:=]\s*(?:"|')?)[^"',&\s}]+/gi,
      '$1[REDACTED]',
    )
    .replace(
      /([?&](?:token|access_token|device_token|grant|sig|signature|X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|AWSAccessKeyId)=)[^&\s"']+/gi,
      '$1[REDACTED]',
    )
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1[REDACTED]:[REDACTED]@');
}

/** Builds a safe plain-text diagnostics summary with zero tokens or secrets. */
export function buildPhoneDiagnostics(): string {
  const snap = snapshot.value;
  const node = snap?.node;
  const perms = permissions.value;
  const cycle = lastCycle.value;
  const lines: string[] = [
    `Q Space Android Storage Node Diagnostics (${new Date().toISOString()})`,
    `hub: ${scrubDiagnosticText(hubUrlFromApiBase(API_BASE))}`,
    `availability: ${availability.value?.availability ?? 'unknown'} (available=${available.value})`,
    `state: registered=${registered.value} enabled=${enabled.value} running=${running.value}`,
  ];
  if (perms) {
    lines.push(
      `permissions: allFiles=${perms.allFiles} notifications=${perms.notifications} batteryExemption=${perms.batteryExemption}`,
    );
  }
  if (snap?.lastError) {
    lines.push(`serviceLastError: ${scrubDiagnosticText(snap.lastError)}`);
  }
  if (snap?.nodeError) {
    lines.push(`nodeError: ${scrubDiagnosticText(snap.nodeError)}`);
  }
  if (node) {
    lines.push(`nodeId: ${node.nodeId}`);
    lines.push(`deviceName: ${node.deviceName}`);
    lines.push(`root: ${node.root}`);
    lines.push(
      `sync: files=${node.files} synced=${node.synced} pending=${node.pending} failedOps=${node.failedOps} paused=${node.paused}${node.pauseReason ? ` (${scrubDiagnosticText(node.pauseReason)})` : ''}`,
    );
    lines.push(
      `storage: local=${node.materializedFiles} (${node.materializedBytes} B) remoteOnly=${node.remoteOnlyFiles} (${node.remoteOnlyBytes} B) mode=${policy.value?.defaultMode ?? 'unknown'}`,
    );
    lines.push(`transferReady: ${node.transferReady ?? 'unknown'}`);
    lines.push(
      `downloads: queue=${node.downloadQueueLen} pending=${node.pendingDownloadFiles ?? 0} (${node.pendingDownloadBytes ?? 0} B) progress=${node.downloadBytesDone}/${node.downloadBytesTotal}`,
    );
    lines.push(
      `uploads: pending=${node.pendingUploadFiles ?? 0} (${node.pendingUploadBytes ?? 0} B) active=${node.uploadActiveFiles?.length ?? 0} rejected=${node.uploadRejectedFiles ?? 0} progress=${node.uploadBytesDone ?? 0}/${node.uploadBytesTotal ?? 0}`,
    );
    lines.push(
      `waiting: bytes=${node.waitingBytes} offline=${node.waitingOfflineFiles ?? 0} noSource=${node.waitingNoSourceFiles ?? 0}${node.waitingSummary ? ` (${scrubDiagnosticText(node.waitingSummary)})` : ''}`,
    );
    if (node.lastError) lines.push(`nodeLastError: ${scrubDiagnosticText(node.lastError)}`);
    if (node.uploadLastError) lines.push(`uploadLastError: ${scrubDiagnosticText(node.uploadLastError)}`);
    if (node.failedOpErrors?.length) {
      lines.push(`failedOpErrors (${node.failedOpErrors.length}):`);
      for (const err of node.failedOpErrors.slice(0, 10)) {
        lines.push(`  - ${scrubDiagnosticText(err)}`);
      }
    }
    if (node.detailedText) {
      lines.push('details:');
      lines.push(scrubDiagnosticText(node.detailedText));
    }
  }
  if (cycle) {
    lines.push(
      `lastCycle: at=${cycle.at} pulled=${cycle.pulled} planned=${cycle.planned} applied=${cycle.applied} failed=${cycle.failed} blocked=${cycle.blocked} offline=${cycle.offline}`,
    );
  }
  return lines.join('\n');
}

async function togglePause(): Promise<void> {
  if (snapshot.value?.node?.paused) {
    await qspaceAgent.resume();
  } else {
    await qspaceAgent.pause();
  }
  await refreshStatus();
}

async function fetchPath(path: string): Promise<FetchOutcome> {
  const outcome = await qspaceAgent.fetch({ path });
  scheduleStatus();
  return outcome;
}

async function evictPath(path: string): Promise<EvictSummary> {
  const { results } = await qspaceAgent.evict({ path });
  scheduleStatus();
  return summarizeEvict(results ?? []);
}

async function requestPermission(kind: keyof AgentPermissions): Promise<void> {
  const call = {
    allFiles: qspaceAgent.requestAllFilesAccess,
    notifications: qspaceAgent.requestNotificationPermission,
    batteryExemption: qspaceAgent.requestBatteryExemption,
  }[kind];
  try {
    permissions.value = await call();
  } finally {
    // The settings screens return without a result on some phones.
    await refreshPermissions();
  }
}

/** For tests: forget everything read from the plugin. */
export function resetPhoneNodeState() {
  availability.value = null;
  snapshot.value = null;
  permissions.value = null;
  policy.value = null;
  lastCycle.value = null;
  registeredHubUrl.value = readStoredPhoneHubUrl();
  liveDownloads.clear();
  liveUploads.clear();
  phoneSyncTracked = false;
  useActivityJournal().removeGroupTask(PHONE_SYNC_GROUP_KEY);
  loading = null;
  listener = null;
  subscribers = 0;
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = null;
}

export function usePhoneNode() {
  return {
    availability,
    snapshot,
    permissions,
    policy,
    lastCycle,
    liveDownloads,
    liveUploads,
    available,
    registered,
    enabled,
    running,
    active,
    nodeId,
    hubUrl: hubUrlFromApiBase(API_BASE),
    registeredHubUrl,
    ensureLoaded,
    subscribe,
    refreshAvailability,
    refreshStatus,
    refreshPermissions,
    refreshPolicy,
    enable,
    disable,
    syncNow,
    retrySync,
    setAppForeground,
    togglePause,
    fetchPath,
    evictPath,
    requestPermission,
    buildDiagnostics: buildPhoneDiagnostics,
  };
}
