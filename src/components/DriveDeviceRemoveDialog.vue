<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ApiError } from '../api/client';
import { driveApi, type DriveDevice } from '../api/drive';
import { useI18n } from '../composables/useI18n';
import LogoutImpactList from '../desktop/LogoutImpactList.vue';
import LogoutImpactUnknown from '../desktop/LogoutImpactUnknown.vue';
import { useLogoutImpact } from '../desktop/logoutIntercept';
import { readYandexOnDevice, yandexNotesText, type YandexOnDevice } from '../storage-control/yandexFolders';
import { formatFiles, formatFilesAndSize } from '../utils/deviceStatus';
import UiModal from './ui/UiModal.vue';

/** Confirmation for removing (revoking) one device from Q Control. */
const props = defineProps<{
  device: DriveDevice;
  /** Files that exist only on this device (from the safety summary); null when none or unknown. */
  onlyHere: { files: number; bytes: number } | null;
  /** Held folders of this computer, when it is the one being removed; '' otherwise. */
  heldText?: string;
  online: boolean;
  /** Files kept off Q Hub by a rule, from the safety summary; 0: no Yandex Disk check is needed. Unset: not known. */
  keptOff?: number | null;
}>();

const emit = defineEmits<{
  close: [];
  removed: [];
  /** The hub says the device is gone or not ours: the page should reload its list. */
  stale: [];
}>();

const { t, locale } = useI18n();

const modalRef = ref<InstanceType<typeof UiModal> | null>(null);
const cancelBtn = ref<HTMLButtonElement | null>(null);
const busy = ref(false);
const error = ref('');
/** After "already removed" there is nothing left to confirm. */
const gone = ref(false);
/** Set once the hub has revoked the device: it is never asked twice. */
let revoked = false;
// Revoking takes this device's copies out of the count, the same as signing it out.
const { impact, unknown, checking: impactChecking, rechecking, recheck } = useLogoutImpact(() => props.device.id);
watch(unknown, () => { void nextTick().then(() => cancelBtn.value?.focus()); });
// The pressed button is disabled while it asks: the focus leaves it first.
function again() {
  cancelBtn.value?.focus();
  void recheck();
}

const title = computed(() => t('cupRemoveTitle').replace('{name}', props.device.name));
// Yandex Disk folders of this device; removing waits for the answer, as for the other checks.
const yandex = ref<YandexOnDevice | null>(props.keptOff === 0 ? { notes: [], overlap: 0 } : null);
if (!yandex.value) void readYandexOnDevice(props.device.id).then((found) => { yandex.value = found; });
const yandexText = computed(() => yandexNotesText(yandex.value?.notes ?? [], t, locale.value));
const onlyHereText = computed(() => {
  if (!props.onlyHere) return '';
  // Files the Yandex sentence names are not counted here again; their bytes are not known then.
  const named = yandex.value?.overlap ?? 0;
  const files = props.onlyHere.files - named;
  if (files <= 0) return '';
  return t('cupRemoveOnlyHere').replace('{files}', named > 0
    ? formatFiles(files, locale.value, t)
    : formatFilesAndSize(files, props.onlyHere.bytes, locale.value, t));
});

function close() {
  if (busy.value) return;
  emit('close');
}

async function confirm() {
  if (busy.value || revoked || impactChecking.value || !yandex.value) return;
  busy.value = true;
  error.value = '';
  try {
    await driveApi.revokeDevice(props.device.id);
    revoked = true;
    emit('removed');
  } catch (err) {
    if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
      error.value = t('cupRemoveGone');
      gone.value = true;
      emit('stale');
    } else if (err instanceof ApiError) {
      error.value = t('cupRemoveFailed');
    } else {
      error.value = t('cupRemoveNetwork');
    }
  } finally {
    busy.value = false;
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    close();
    return;
  }
  const dialog = modalRef.value?.dialogEl;
  if (e.key !== 'Tab' || !dialog) return;
  const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]'));
  if (!focusable.length) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown);
  void nextTick(() => cancelBtn.value?.focus());
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <UiModal
    ref="modalRef"
    class="rd-dialog dlg-fit"
    backdrop-class="rd-backdrop"
    :backdrop-attrs="{ 'data-remove-dialog': '' }"
    role="alertdialog"
    aria-labelledby="rd-title"
    aria-describedby="rd-consequences rd-impact-intro rd-only-here rd-yandex rd-held rd-unknown"
    :dismissible="!busy"
    :close-on-escape="!busy"
    tabindex="-1"
    @close="close"
  >
    <div class="rd-content dlg-fit-root">
      <h2 id="rd-title" class="rd-title" data-remove-title>{{ title }}</h2>
      <div class="rd-body dlg-fit-scroll">
        <p id="rd-consequences" class="rd-text" data-remove-consequences>{{ t('cupRemoveConsequences') }}</p>
        <p class="rd-note rd-live" role="status" data-remove-checking>{{ yandex ? '' : t('qcDialogChecking') }}</p>
        <!-- The warnings come after the dialog was read out: they are announced. -->
        <div class="rd-live" aria-live="polite" data-remove-warnings>
          <LogoutImpactList v-if="impact" :impact="impact" removing intro-id="rd-impact-intro" />
          <p v-else-if="onlyHereText" id="rd-only-here" class="rd-warning" data-remove-only-here>{{ onlyHereText }}</p>
          <p v-if="yandexText" id="rd-yandex" class="rd-warning" data-remove-yandex>{{ yandexText }}</p>
          <p v-if="heldText" id="rd-held" class="rd-warning" data-remove-held>{{ heldText }}</p>
        </div>
        <LogoutImpactUnknown v-if="unknown" text-id="rd-unknown" :rechecking="rechecking" @recheck="again" />
        <p v-if="online" class="rd-note" data-remove-online>{{ t('cupRemoveOnline') }}</p>
        <p v-if="error" class="rd-error" role="alert" data-remove-error>{{ error }}</p>
      </div>
      <div class="rd-actions">
        <button
          ref="cancelBtn"
          type="button"
          class="rd-btn"
          data-remove-cancel
          :disabled="busy"
          @click="close"
        >
          {{ gone ? t('close') : t('cancel') }}
        </button>
        <button
          v-if="!gone"
          type="button"
          class="rd-btn rd-danger"
          data-remove-confirm
          :disabled="busy || impactChecking || !yandex"
          @click="confirm"
        >
          {{ busy ? t('cupRemoving') : impact || unknown || onlyHereText || yandexText || heldText ? t('cupRemoveConfirmAnyway') : t('cupRemoveConfirm') }}
        </button>
      </div>
    </div>
  </UiModal>
</template>

<style scoped>
.rd-content {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.rd-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.rd-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rd-body p {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
}

.rd-live {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* An empty live region stays in the page and takes no room. */
.rd-live:empty {
  margin-top: -10px;
}

.rd-note {
  color: var(--ui-text-muted, #7ea582);
}

.rd-warning,
.rd-error {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--ui-danger, #fb464c);
  background: rgba(251, 70, 76, 0.1);
  color: var(--ui-danger-foreground, var(--ui-danger, #fb464c));
}

.rd-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
}

.rd-btn {
  min-height: 40px;
  padding: 8px 16px;
  border-radius: 8px;
  border: 1px solid var(--ui-border, rgba(255, 255, 255, 0.1));
  background: var(--ui-surface-subtle, rgba(255, 255, 255, 0.08));
  color: var(--ui-text, #f8fff8);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
}

.rd-btn:hover:not(:disabled) {
  background: var(--ui-surface-sidebar, rgba(255, 255, 255, 0.12));
}

.rd-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.rd-btn:focus-visible {
  outline: 2px solid var(--ui-focus, #8cff8c);
  outline-offset: 2px;
}

.rd-danger {
  border-color: var(--ui-danger, #fb464c);
  background: var(--ui-danger, #fb464c);
  color: #fff;
}

.rd-danger:hover:not(:disabled) {
  background: var(--ui-danger, #fb464c);
  filter: brightness(1.1);
}

@media (max-width: 480px) {
  .rd-actions {
    flex-direction: column-reverse;
  }

  .rd-btn {
    width: 100%;
  }
}
</style>

<style>
.ui-modal-backdrop.rd-backdrop {
  z-index: 1000;
  padding: 16px;
}
.ui-modal.rd-dialog {
  width: 100%;
  max-width: 460px;
  max-height: 90vh;
}
@media (max-width: 640px) {
  .ui-modal-backdrop.rd-backdrop {
    padding: 0;
  }
  .ui-modal.rd-dialog {
    width: 100%;
    max-width: 100vw;
    max-height: 88dvh;
  }
}
</style>
