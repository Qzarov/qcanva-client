<template>
  <section
    v-if="availability && availability.availability !== 'not_android'"
    class="phone-storage"
    data-phone-storage
  >
    <header class="phone-storage-header">
      <div class="phone-storage-title-wrap">
        <Smartphone :size="20" aria-hidden="true" class="phone-storage-icon" />
        <h2 class="phone-storage-title">{{ t('phoneTitle') }}</h2>
      </div>
      <span v-if="active" class="phone-pill" :class="running ? 'ok' : 'off'" data-phone-running>
        {{ running ? t('phoneServiceRunning') : t('phoneServiceStopped') }}
      </span>
    </header>

    <p class="phone-muted" data-phone-hub>{{ t('phoneHub').replace('{hub}', hubUrl) }}</p>
    <p
      v-if="registeredHubUrl && registeredHubUrl !== hubUrl"
      class="phone-error-banner"
      role="alert"
      data-phone-hub-mismatch
    >
      {{ t('phoneHubMismatch').replace('{hub}', registeredHubUrl) }}
    </p>

    <!-- The app on this phone cannot run the node: say why, briefly. -->
    <p v-if="!available" class="phone-muted" data-phone-unavailable>
      {{ unavailableText }}
    </p>

    <!-- Set-up wizard -->
    <div v-else-if="!active" class="phone-wizard" data-phone-wizard>
      <p class="phone-muted">{{ t('phoneIntro') }}</p>

      <div class="phone-step">
        <h3 class="phone-step-title">{{ t('phoneStepPermissions') }}</h3>
        <ul class="phone-perm-list">
          <li
            v-for="perm in permissionRows"
            :key="perm.key"
            class="phone-perm"
            :data-perm="perm.key"
          >
            <div class="phone-perm-text">
              <span class="phone-perm-name">
                {{ perm.labelText }}
                <span class="phone-perm-tag">{{ perm.required ? t('phonePermRequired') : t('phonePermRecommended') }}</span>
              </span>
              <span class="phone-perm-why">{{ t(perm.why) }}</span>
            </div>
            <span v-if="perm.granted" class="phone-perm-granted" data-granted>
              <Check :size="16" aria-hidden="true" />
              {{ t('phonePermGranted') }}
            </span>
            <button
              v-else
              type="button"
              class="phone-btn"
              :disabled="busy"
              @click="grant(perm.key)"
            >
              {{ perm.key === 'allFiles' ? t('phonePermOpenSettings') : t('phonePermGrant') }}
            </button>
          </li>
        </ul>
      </div>

      <div v-if="!registered" class="phone-step">
        <h3 class="phone-step-title">{{ t('phoneStepFolder') }}</h3>
        <input
          v-model="root"
          class="phone-input"
          type="text"
          spellcheck="false"
          autocapitalize="off"
          data-phone-root
          :aria-label="t('phoneStepFolder')"
        >
        <p class="phone-hint">{{ t('phoneFolderHint') }}</p>
      </div>

      <div class="phone-step">
        <h3 class="phone-step-title">{{ t('phoneStepEnable') }}</h3>
        <p class="phone-hint">{{ t('phoneEnableHint') }}</p>
        <p v-if="!allFilesGranted" class="phone-hint" data-need-all-files>{{ t('phoneNeedAllFiles') }}</p>
        <div class="phone-actions">
          <button
            type="button"
            class="phone-btn phone-btn-primary"
            data-phone-enable
            :disabled="busy || !allFilesGranted"
            @click="enableNode(false)"
          >
            {{ busy ? t('phoneEnabling') : t('phoneEnable') }}
          </button>
          <button
            v-if="registered"
            type="button"
            class="phone-btn"
            data-phone-reconnect
            :title="t('phoneReconnectHint')"
            :disabled="busy || !allFilesGranted"
            @click="enableNode(true)"
          >
            {{ t('phoneReconnect') }}
          </button>
        </div>
      </div>

      <p v-if="actionError" class="phone-error-banner" role="alert" data-phone-error>{{ actionError }}</p>
    </div>

    <!-- Switched on: status, diagnostics and controls -->
    <div v-else class="phone-status" data-phone-status>
      <div class="phone-status-row">
        <span v-if="running" class="phone-pill" :class="connectionClass" data-phone-online>
          {{ connectionText }}
        </span>
        <span
          v-if="running && node?.transferReady !== undefined"
          class="phone-pill"
          :class="node.transferReady ? 'ok' : 'muted'"
          data-phone-transfer
        >
          <Radio :size="13" aria-hidden="true" />
          {{ transferReadyText }}
        </span>
        <span v-if="node?.paused" class="phone-pill warn" data-phone-paused>
          {{ pausedText }}
        </span>
      </div>

      <p v-if="lastSyncText" class="phone-hint">{{ lastSyncText }}</p>

      <!-- Missing permissions while active: quick 1-tap fix -->
      <div v-if="missingPermissionRows.length" class="phone-perm-reminder" data-phone-perm-reminder>
        <h3 class="phone-step-title">{{ copy.missingPermissions }}</h3>
        <ul class="phone-perm-list">
          <li
            v-for="perm in missingPermissionRows"
            :key="perm.key"
            class="phone-perm"
            :data-perm="perm.key"
          >
            <div class="phone-perm-text">
              <span class="phone-perm-name">
                {{ perm.labelText }}
                <span class="phone-perm-tag">{{ perm.required ? t('phonePermRequired') : t('phonePermRecommended') }}</span>
              </span>
              <span class="phone-perm-why">{{ t(perm.why) }}</span>
            </div>
            <button
              type="button"
              class="phone-btn"
              :disabled="busy"
              @click="grant(perm.key)"
            >
              {{ perm.key === 'allFiles' ? t('phonePermOpenSettings') : t('phonePermGrant') }}
            </button>
          </li>
        </ul>
      </div>

      <!-- Unwrapped sync / service / upload / failed-op errors -->
      <div v-if="allErrors.length || failedOpErrors.length" class="phone-errors-box" role="alert" data-phone-errors>
        <div v-for="(err, idx) in allErrors" :key="`err-${idx}`" class="phone-error-item">
          <AlertTriangle :size="15" aria-hidden="true" class="phone-error-icon" />
          <span class="phone-error-text">{{ err }}</span>
        </div>
        <div v-if="failedOpErrors.length" class="phone-failed-ops" data-phone-failed-ops>
          <p class="phone-failed-ops-title">{{ copy.failedOpsTitle(failedOpErrors.length) }}</p>
          <ul class="phone-failed-ops-list">
            <li v-for="(item, idx) in failedOpErrors" :key="`fop-${idx}`">{{ item }}</li>
          </ul>
        </div>
      </div>

      <!-- Waiting for offline peers / missing sources -->
      <div v-if="hasWaiting" class="phone-waiting-box" data-phone-waiting>
        <div class="phone-waiting-head">
          <Clock :size="15" aria-hidden="true" />
          <span>{{ copy.waitingTitle }}</span>
        </div>
        <p v-if="waitingOfflineFiles > 0" class="phone-waiting-line">
          {{ copy.waitingOffline(waitingOfflineFiles) }}
        </p>
        <p v-if="waitingNoSourceFiles > 0" class="phone-waiting-line">
          {{ copy.waitingNoSource(waitingNoSourceFiles) }}
        </p>
        <p v-if="node?.waitingSummary" class="phone-waiting-line phone-waiting-summary">
          {{ node.waitingSummary }}
        </p>
      </div>

      <dl v-if="node" class="phone-facts">
        <div class="phone-fact" data-phone-local>
          <dt>{{ t('phoneFilesOnPhone') }}</dt>
          <dd>{{ countText(node.materializedFiles, node.materializedBytes) }}</dd>
        </div>
        <div class="phone-fact" data-phone-remote>
          <dt>{{ t('phoneFilesHubOnly') }}</dt>
          <dd>{{ countText(node.remoteOnlyFiles, node.remoteOnlyBytes) }}</dd>
        </div>
        <div class="phone-fact" data-phone-mode>
          <dt>{{ t('phoneMode') }}</dt>
          <dd>
            <span>{{ modeLabel }}</span>
            <span v-if="policy?.defaultMode === 'on_demand'" class="phone-hint">{{ t('phoneModeOnDemandNote') }}</span>
          </dd>
        </div>
      </dl>

      <!-- Download queue -->
      <div class="phone-queue" data-phone-queue>
        <h3 class="phone-step-title">
          <Download :size="15" aria-hidden="true" />
          <span>{{ t('phoneQueue') }}</span>
        </h3>
        <template v-if="queueActive">
          <p class="phone-hint">
            {{ t('phoneQueueFiles').replace('{n}', String(downloadPendingCount)) }}
            <template v-if="queueTotal > 0">
              · {{ formatFileSize(queueDone) }} / {{ formatFileSize(queueTotal) }}
            </template>
          </p>
          <div
            class="phone-progress"
            role="progressbar"
            :aria-valuenow="queuePercent"
            aria-valuemin="0"
            aria-valuemax="100"
            data-phone-progress
          >
            <div class="phone-progress-bar" :style="{ width: `${queuePercent}%` }" />
          </div>
          <ul v-if="currentFiles.length" class="phone-current">
            <li v-for="name in currentFiles" :key="name">{{ name }}</li>
          </ul>
        </template>
        <p v-else class="phone-hint">{{ t('phoneQueueEmpty') }}</p>
      </div>

      <!-- Upload queue -->
      <div v-if="uploadQueueActive || uploadRejectedFiles > 0" class="phone-queue" data-phone-uploads>
        <h3 class="phone-step-title">
          <Upload :size="15" aria-hidden="true" />
          <span>{{ copy.uploadsTitle }}</span>
        </h3>
        <template v-if="uploadQueueActive">
          <p class="phone-hint">
            {{ copy.uploadsPending(uploadPendingCount, uploadPendingBytes) }}
            <template v-if="uploadTotal > 0">
              · {{ formatFileSize(uploadDone) }} / {{ formatFileSize(uploadTotal) }}
            </template>
          </p>
          <div
            v-if="uploadTotal > 0"
            class="phone-progress"
            role="progressbar"
            :aria-valuenow="uploadPercent"
            aria-valuemin="0"
            aria-valuemax="100"
            data-phone-upload-progress
          >
            <div class="phone-progress-bar" :style="{ width: `${uploadPercent}%` }" />
          </div>
          <ul v-if="uploadActiveNames.length" class="phone-current">
            <li v-for="name in uploadActiveNames" :key="name">{{ name }}</li>
          </ul>
        </template>
        <p v-if="uploadRejectedFiles > 0" class="phone-hint phone-warn-text">
          {{ copy.uploadsRejected(uploadRejectedFiles) }}
        </p>
      </div>

      <div class="phone-actions">
        <button type="button" class="phone-btn" data-phone-sync :disabled="busy || !running" @click="run(syncNow)">
          <RefreshCw :size="16" aria-hidden="true" />
          <span>{{ t('phoneSyncNow') }}</span>
        </button>
        <button
          type="button"
          class="phone-btn"
          :class="{ 'phone-btn-accent': hasRecoverableIssues }"
          data-phone-retry
          :disabled="busy || !running"
          @click="run(retrySync)"
        >
          <RotateCcw :size="16" aria-hidden="true" />
          <span>{{ copy.retryFailed }}</span>
        </button>
        <button type="button" class="phone-btn" data-phone-pause :disabled="busy || !running" @click="run(togglePause)">
          <Play v-if="node?.paused" :size="16" aria-hidden="true" />
          <Pause v-else :size="16" aria-hidden="true" />
          <span>{{ node?.paused ? t('phoneResume') : t('phonePause') }}</span>
        </button>
        <button
          type="button"
          class="phone-btn"
          data-phone-copy-diag
          :disabled="busy"
          @click="copyDiagnostics"
        >
          <Copy :size="16" aria-hidden="true" />
          <span>{{ copiedDiag ? copy.diagnosticsCopied : copy.copyDiagnostics }}</span>
        </button>
        <button type="button" class="phone-btn phone-btn-danger" data-phone-disable :disabled="busy" @click="disableNode">
          <Power :size="16" aria-hidden="true" />
          <span>{{ t('phoneDisable') }}</span>
        </button>
      </div>
      <p v-if="actionError" class="phone-error-banner" role="alert" data-phone-error>{{ actionError }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Download,
  Pause,
  Play,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Upload,
} from '@lucide/vue';
import { formatFileSize } from '../api/drive';
import { confirmDialog } from '../composables/appDialog';
import { useI18n, type MessageKey } from '../composables/useI18n';
import { phoneErrorText, usePhoneNode } from '../composables/usePhoneNode';
import { useToast } from '../composables/useToast';
import type { AgentPermissions } from '../native/qspaceAgent';

const DEFAULT_ROOT = '/storage/emulated/0/QSpace';
const POLL_MS = 5000;

const { t, locale } = useI18n();
const toast = useToast();
const phone = usePhoneNode();
const {
  availability,
  snapshot,
  permissions,
  policy,
  lastCycle,
  liveDownloads,
  liveUploads,
  available,
  registered,
  running,
  active,
  hubUrl,
  registeredHubUrl,
} = phone;

const busy = ref(false);
const actionError = ref<string | null>(null);
const root = ref(DEFAULT_ROOT);
const copiedDiag = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

const copy = computed(() => {
  const ru = locale.value === 'ru';
  return {
    permBatteryUnrestricted: ru ? 'Работа в фоне без ограничений' : 'Unrestricted background work',
    missingPermissions: ru ? 'Нужны разрешения Android' : 'Android permissions needed',
    retryFailed: ru ? 'Повторить сбойные' : 'Retry failed',
    copyDiagnostics: ru ? 'Скопировать диагностику' : 'Copy diagnostics',
    diagnosticsCopied: ru ? 'Скопировано' : 'Copied',
    diagnosticsCopyFailed: ru ? 'Не удалось скопировать диагностику' : 'Could not copy diagnostics',
    transferReady: ru ? 'Прямой обмен готов' : 'Direct transfer ready',
    transferWaiting: ru ? 'Прямой обмен подключается' : 'Direct transfer connecting',
    uploadsTitle: ru ? 'Отправка на хаб' : 'Uploads to hub',
    uploadsPending: (n: number, bytes: number) =>
      ru
        ? `ожидают отправки: ${n}${bytes > 0 ? ` (${formatFileSize(bytes)})` : ''}`
        : `pending upload: ${n}${bytes > 0 ? ` (${formatFileSize(bytes)})` : ''}`,
    uploadsRejected: (n: number) =>
      ru ? `Отклонено хабом (лимит размера/места): ${n}` : `Rejected by hub (size/quota limit): ${n}`,
    waitingTitle: ru ? 'Ожидание байтов' : 'Waiting for file bytes',
    waitingOffline: (n: number) =>
      ru ? `Ждут выключенные устройства: ${n}` : `Waiting for offline devices: ${n}`,
    waitingNoSource: (n: number) =>
      ru ? `Нет доступных копий на устройствах и хабе: ${n}` : `No available copies on devices or hub: ${n}`,
    failedOpsTitle: (n: number) =>
      ru ? `Ошибки операций (${n}):` : `Failed operations (${n}):`,
  };
});

watch(
  () => availability.value?.defaultRoot,
  (value) => {
    if (value) root.value = value;
  },
  { immediate: true },
);

const node = computed(() => snapshot.value?.node ?? null);

const unavailableText = computed(() => {
  switch (availability.value?.availability) {
    case 'android_too_old':
      return t('phoneUnavailableTooOld');
    case 'library_missing':
      return t('phoneUnavailableLibrary');
    default:
      return t('phoneUnavailableNotBundled');
  }
});

const allFilesGranted = computed(() => permissions.value?.allFiles === 'granted');

const permissionRows = computed(() => {
  const rows: Array<{ key: keyof AgentPermissions; labelText: string; why: MessageKey; required: boolean }> = [
    { key: 'allFiles', labelText: t('phonePermAllFiles'), why: 'phonePermAllFilesWhy', required: true },
    { key: 'notifications', labelText: t('phonePermNotifications'), why: 'phonePermNotificationsWhy', required: false },
    { key: 'batteryExemption', labelText: copy.value.permBatteryUnrestricted, why: 'phonePermBatteryWhy', required: false },
  ];
  return rows.map((row) => ({ ...row, granted: permissions.value?.[row.key] === 'granted' }));
});

const missingPermissionRows = computed(() =>
  permissions.value ? permissionRows.value.filter((row) => !row.granted) : [],
);

const localeTag = computed(() => (locale.value === 'ru' ? 'ru-RU' : 'en-US'));

const lastSyncText = computed(() => {
  const at = lastCycle.value?.at || node.value?.lastCycleAt || 0;
  if (!at) return running.value ? t('phoneWaitingFirstSync') : '';
  return t('phoneLastSync').replace('{name}', new Date(at * 1000).toLocaleString(localeTag.value));
});

const connectionClass = computed(() => {
  if (lastCycle.value) return lastCycle.value.offline ? 'off' : 'ok';
  if ((node.value?.lastCycleAt ?? 0) > 0) return 'ok';
  return 'muted';
});

const connectionText = computed(() => {
  if (lastCycle.value) return lastCycle.value.offline ? t('phoneOffline') : t('phoneOnline');
  if ((node.value?.lastCycleAt ?? 0) > 0) return t('phoneOnline');
  return t('phoneWaitingFirstSync');
});

const transferReadyText = computed(() =>
  node.value?.transferReady ? copy.value.transferReady : copy.value.transferWaiting,
);

const pausedText = computed(() => {
  const reason = node.value?.pauseReason;
  return reason ? t('phonePausedReason').replace('{name}', reason) : t('phonePausedNoReason');
});

const modeLabel = computed(() => {
  switch (policy.value?.defaultMode) {
    case 'full':
      return t('cupModeFull');
    case 'none':
      return t('cupModeNone');
    default:
      return t('cupModeOnDemand');
  }
});

const allErrors = computed(() => {
  const list: string[] = [];
  const push = (val: string | null | undefined) => {
    const trimmed = val?.trim();
    if (trimmed && !list.includes(trimmed)) list.push(trimmed);
  };
  push(snapshot.value?.lastError);
  push(snapshot.value?.nodeError);
  push(node.value?.lastError);
  push(node.value?.uploadLastError);
  return list;
});

const failedOpErrors = computed(() => node.value?.failedOpErrors ?? []);

const waitingOfflineFiles = computed(() => node.value?.waitingOfflineFiles ?? 0);
const waitingNoSourceFiles = computed(() => node.value?.waitingNoSourceFiles ?? 0);
const hasWaiting = computed(
  () => waitingOfflineFiles.value > 0 || waitingNoSourceFiles.value > 0 || Boolean(node.value?.waitingSummary),
);

const hasRecoverableIssues = computed(
  () =>
    allErrors.value.length > 0 ||
    failedOpErrors.value.length > 0 ||
    (node.value?.failedOps ?? 0) > 0 ||
    hasWaiting.value,
);

const liveList = computed(() => Array.from(liveDownloads.values()));
const liveUploadList = computed(() => Array.from(liveUploads.values()));

/**
 * Overall download progress: core totals for the queue, raised by live
 * per-file events that arrived since the last status read.
 */
const queueTotal = computed(() => {
  const live = liveList.value.reduce((sum, d) => sum + d.totalBytes, 0);
  return Math.max(node.value?.downloadBytesTotal ?? 0, node.value?.pendingDownloadBytes ?? 0, live);
});
const queueDone = computed(() => {
  const live = liveList.value.reduce((sum, d) => sum + d.doneBytes, 0);
  return Math.min(queueTotal.value, Math.max(node.value?.downloadBytesDone ?? 0, live));
});
const queuePercent = computed(() => (
  queueTotal.value > 0 ? Math.round((queueDone.value / queueTotal.value) * 100) : 0
));
const downloadPendingCount = computed(() =>
  Math.max(node.value?.downloadQueueLen ?? 0, node.value?.pendingDownloadFiles ?? 0, liveList.value.length),
);
const queueActive = computed(() => downloadPendingCount.value > 0);
const currentFiles = computed(() => node.value?.downloadCurrentFiles ?? []);

const uploadPendingCount = computed(() =>
  Math.max(node.value?.pendingUploadFiles ?? 0, liveUploadList.value.length, node.value?.uploadActiveFiles?.length ?? 0),
);
const uploadPendingBytes = computed(() => node.value?.pendingUploadBytes ?? 0);
const uploadTotal = computed(() => {
  const live = liveUploadList.value.reduce((sum, u) => sum + u.totalBytes, 0);
  return Math.max(node.value?.uploadBytesTotal ?? 0, uploadPendingBytes.value, live);
});
const uploadDone = computed(() => {
  const live = liveUploadList.value.reduce((sum, u) => sum + u.doneBytes, 0);
  return Math.min(uploadTotal.value, Math.max(node.value?.uploadBytesDone ?? 0, live));
});
const uploadPercent = computed(() => (
  uploadTotal.value > 0 ? Math.round((uploadDone.value / uploadTotal.value) * 100) : 0
));
const uploadQueueActive = computed(() => uploadPendingCount.value > 0);
const uploadActiveNames = computed(() => {
  const names = new Set<string>(node.value?.uploadActiveFiles ?? []);
  for (const u of liveUploadList.value) {
    if (u.name) names.add(u.name);
  }
  return Array.from(names);
});
const uploadRejectedFiles = computed(() => node.value?.uploadRejectedFiles ?? 0);

function countText(files: number, bytes: number): string {
  return t('phoneFilesCount').replace('{n}', String(files)).replace('{size}', formatFileSize(bytes));
}

async function run(action: () => Promise<unknown>) {
  busy.value = true;
  actionError.value = null;
  try {
    await action();
  } catch (err) {
    actionError.value = phoneErrorText(err, t);
  } finally {
    busy.value = false;
  }
}

function grant(kind: keyof AgentPermissions) {
  return run(() => phone.requestPermission(kind));
}

function enableNode(reconnect: boolean) {
  return run(() => phone.enable({ root: root.value, reconnect }));
}

async function disableNode() {
  const confirmed = await confirmDialog({
    title: t('phoneDisableTitle'),
    message: t('phoneDisableNote'),
    confirmLabel: t('phoneDisable'),
    danger: true,
  });
  if (!confirmed) return;
  await run(() => phone.disable());
}

async function copyDiagnostics() {
  const text = phone.buildDiagnostics();
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('clipboard unavailable');
    }
    copiedDiag.value = true;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copiedDiag.value = false;
    }, 2500);
    toast.show(copy.value.diagnosticsCopied, 'success');
  } catch {
    toast.show(copy.value.diagnosticsCopyFailed, 'error');
  }
}

const syncNow = () => phone.syncNow();
const retrySync = () => phone.retrySync();
const togglePause = () => phone.togglePause();

// Events only carry live progress; counters and the online state are read
// from the node every few seconds while the service runs and the app is open.
let pollTimer: ReturnType<typeof setInterval> | null = null;
let unsubscribe: (() => void) | null = null;

function onVisibility() {
  if (document.visibilityState !== 'visible') return;
  // Back from a settings screen (all files access, battery): read again.
  void phone.refreshPermissions();
  void phone.refreshAvailability().then(() => phone.refreshStatus());
}

onMounted(async () => {
  await phone.ensureLoaded();
  if (!available.value) return;
  unsubscribe = phone.subscribe();
  document.addEventListener('visibilitychange', onVisibility);
  pollTimer = setInterval(() => {
    if (active.value && document.visibilityState === 'visible') void phone.refreshStatus();
  }, POLL_MS);
});

onUnmounted(() => {
  unsubscribe?.();
  document.removeEventListener('visibilitychange', onVisibility);
  if (pollTimer) clearInterval(pollTimer);
  if (copiedTimer) clearTimeout(copiedTimer);
});
</script>

<style scoped>
.phone-storage {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  border: 1px solid var(--ui-glass-border, var(--ui-border, rgba(255, 255, 255, 0.12)));
  border-radius: 18px;
  background: var(--ui-glass-card-bg, var(--ui-surface-elevated, rgba(255, 255, 255, 0.04)));
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight, rgba(255, 255, 255, 0.06));
  color: var(--ui-text, #f8fff8);
  font-variant-numeric: tabular-nums;
}

.phone-storage-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.phone-storage-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.phone-storage-icon {
  flex-shrink: 0;
  color: var(--ui-glass-accent-text, var(--ui-brand, #44cf6e));
}

.phone-storage-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  color: var(--ui-text, #f8fff8);
}

.phone-wizard,
.phone-status {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.phone-step {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.phone-step-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--ui-text, #f8fff8);
}

.phone-muted,
.phone-hint {
  margin: 0;
  font-size: 0.85rem;
  line-height: 1.45;
  color: var(--ui-text-muted, #a8c6a8);
  overflow-wrap: anywhere;
}

.phone-warn-text {
  color: var(--ui-warning-foreground, var(--ui-warning, #e0de71));
}

.phone-perm-reminder {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.phone-perm-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.phone-perm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--ui-glass-border, var(--ui-border, rgba(255, 255, 255, 0.1)));
  border-radius: 12px;
  background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.04));
}

.phone-perm > :first-child {
  flex: 1 1 220px;
  min-width: 0;
}

.phone-perm > :last-child {
  flex: 0 0 auto;
}

.phone-perm-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.phone-perm-name {
  font-weight: 500;
  color: var(--ui-text, #f8fff8);
}

.phone-perm-tag {
  margin-left: 6px;
  font-size: 0.75rem;
  font-weight: 400;
  color: var(--ui-text-muted, #a8c6a8);
}

.phone-perm-why {
  font-size: 0.82rem;
  line-height: 1.4;
  color: var(--ui-text-secondary, #d6f2d6);
}

.phone-perm-granted {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--ui-success-foreground, var(--ui-success, #44cf6e));
}

.phone-input {
  width: 100%;
  min-height: 44px;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid var(--ui-glass-border, var(--ui-border, rgba(255, 255, 255, 0.14)));
  border-radius: 10px;
  background: var(--ui-page, #0b140e);
  color: var(--ui-text, #f8fff8);
  font-family: ui-monospace, monospace;
  font-size: 0.85rem;
}

.phone-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.phone-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-shrink: 0;
  min-height: 44px;
  padding: 10px 14px;
  border: 1px solid var(--ui-glass-border, var(--ui-border, rgba(255, 255, 255, 0.14)));
  border-radius: 12px;
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle, rgba(255, 255, 255, 0.06)));
  color: var(--ui-text, #f8fff8);
  font: inherit;
  font-size: 0.88rem;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease, opacity 0.12s ease, border-color 0.12s ease;
}

.phone-btn:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover, rgba(255, 255, 255, 0.12));
}

.phone-btn:active:not(:disabled) {
  opacity: 0.82;
}

.phone-btn:focus-visible,
.phone-input:focus-visible {
  outline: 2px solid var(--ui-focus, #8cff8c);
  outline-offset: 2px;
}

.phone-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.phone-btn-primary {
  border-color: var(--ui-glass-accent-border, var(--ui-brand, #44cf6e));
  background: var(--ui-glass-accent-bg, var(--ui-brand, #44cf6e));
  color: var(--ui-glass-accent-text, var(--color-brand-contrast, #041307));
}

.phone-btn-accent {
  border-color: var(--ui-warning-foreground, var(--ui-warning, #e0de71));
  color: var(--ui-warning-foreground, var(--ui-warning, #e0de71));
}

.phone-btn-danger {
  color: var(--ui-danger-foreground, var(--ui-danger, #fb464c));
}

.phone-error-banner {
  margin: 0;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(251, 70, 76, 0.35);
  background: rgba(251, 70, 76, 0.1);
  font-size: 0.85rem;
  line-height: 1.45;
  color: var(--ui-danger-foreground, var(--ui-danger, #fb464c));
  overflow-wrap: anywhere;
  white-space: normal;
}

.phone-errors-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid rgba(251, 70, 76, 0.35);
  background: rgba(251, 70, 76, 0.1);
  color: var(--ui-danger-foreground, var(--ui-danger, #fb464c));
}

.phone-error-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 0.85rem;
  line-height: 1.45;
}

.phone-error-icon {
  flex-shrink: 0;
  margin-top: 2px;
}

.phone-error-text {
  min-width: 0;
  overflow-wrap: anywhere;
  white-space: normal;
}

.phone-failed-ops {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 6px;
  border-top: 1px solid rgba(251, 70, 76, 0.22);
}

.phone-failed-ops-title {
  margin: 0;
  font-size: 0.82rem;
  font-weight: 600;
}

.phone-failed-ops-list {
  margin: 0;
  padding-left: 18px;
  font-size: 0.8rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.phone-waiting-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid rgba(224, 222, 113, 0.32);
  background: rgba(224, 222, 113, 0.08);
  color: var(--ui-text, #f8fff8);
}

.phone-waiting-head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--ui-warning-foreground, var(--ui-warning, #e0de71));
}

.phone-waiting-line {
  margin: 0;
  font-size: 0.84rem;
  line-height: 1.45;
  color: var(--ui-text-secondary, #d6f2d6);
  overflow-wrap: anywhere;
}

.phone-waiting-summary {
  color: var(--ui-text-muted, #a8c6a8);
}

.phone-status-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.phone-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border, var(--ui-border, rgba(255, 255, 255, 0.14)));
  font-size: 0.8rem;
  color: var(--ui-text-secondary, #d6f2d6);
}

.phone-pill.ok {
  border-color: var(--ui-success-foreground, var(--ui-success, #44cf6e));
  color: var(--ui-success-foreground, var(--ui-success, #44cf6e));
}

.phone-pill.off,
.phone-pill.muted {
  color: var(--ui-text-muted, #a8c6a8);
}

.phone-pill.warn {
  border-color: var(--ui-warning-foreground, var(--ui-warning, #e0de71));
  color: var(--ui-warning-foreground, var(--ui-warning, #e0de71));
}

.phone-facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
  margin: 0;
}

.phone-fact {
  padding: 10px 12px;
  border: 1px solid var(--ui-glass-border, var(--ui-border, rgba(255, 255, 255, 0.08)));
  border-radius: 12px;
  background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.04));
}

.phone-fact dt {
  font-size: 0.78rem;
  color: var(--ui-text-muted, #a8c6a8);
}

.phone-fact dd {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin: 4px 0 0;
  font-size: 0.92rem;
  color: var(--ui-text, #f8fff8);
}

.phone-queue {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.phone-progress {
  height: 6px;
  border-radius: 999px;
  background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.08));
  overflow: hidden;
}

.phone-progress-bar {
  height: 100%;
  background: var(--ui-brand, #44cf6e);
  transition: width 0.25s ease;
}

.phone-current {
  margin: 0;
  padding-left: 18px;
  font-size: 0.82rem;
  line-height: 1.45;
  color: var(--ui-text-secondary, #d6f2d6);
  overflow-wrap: anywhere;
}

@media (max-width: 640px), (pointer: coarse) {
  .phone-btn {
    min-height: 48px;
    padding: 10px 16px;
  }

  .phone-actions {
    gap: 8px;
  }
}
</style>
