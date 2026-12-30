<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import UiModal from '../ui/UiModal.vue';
import { ApiError } from '../../api/client';
import { driveApi, type DriveFreeUpPreview } from '../../api/drive';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { freeUpPlan, previewStale } from '../../storage-control/freeUpModel';
import { formatBytes, formatFiles } from '../../utils/deviceStatus';

/**
 * «Освободить место»: asks the hub what would happen, shows it, and only then lets the person act. The answer
 * is an estimate (the hub decides file by file later), so nothing here says the space is already free.
 */
const props = defineProps<{
  nodeId: string;
  folderId: string;
  folder: string;
  placeName: string;
  isThisComputer: boolean;
  /** The device is in touch now: otherwise nothing is freed until it is back. */
  online: boolean;
  /** Q Hub holds every file of the folder: none of them goes to the trash on this computer. */
  fullyOnHub: boolean;
  nestedDiffers: boolean;
  /** The map's facts about the folder now; an estimate taken on other facts is asked again. */
  stamp: string;
  /** «Перенести…» can be offered. */
  canMove: boolean;
  /** The change is in flight. */
  busy: boolean;
  error: string | null;
  /** The estimate the person saw before answering a question had gone out of date. */
  stale?: boolean;
}>();
const emit = defineEmits<{ cancel: []; free: [taken: { at: number; stamp: string }]; move: [] }>();

/** Longer than the hub's own 15 s limit, so its answer is what gets shown. */
const PREVIEW_TIMEOUT_MS = 20_000;
/** The hub's «try later» answers. Asked again only by the button. */
const FAILURES: Record<string, MessageKey> = {
  free_up_preview_busy: 'qcFreeBusy',
  free_up_preview_timeout: 'qcFreeSlow',
};

const { t, locale } = useI18n();
const cancelBtn = ref<HTMLButtonElement | null>(null);
const preview = shallowRef<DriveFreeUpPreview | null>(null);
const failed = ref<MessageKey | null>(null);
const outdated = ref(Boolean(props.stale));
let taken = { at: 0, stamp: '' };
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** A new estimate asked from the dialog removes the pressed button: the focus moves first, or Esc and Tab are lost. */
function reload() {
  cancelBtn.value?.focus();
  void load();
}

async function load() {
  const mine = ++seq;
  preview.value = null;
  failed.value = null;
  const asked = { at: Date.now(), stamp: props.stamp };
  clearTimeout(timer);
  try {
    const res = await Promise.race([
      driveApi.getFreeUpPreview(props.nodeId, props.folderId),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), PREVIEW_TIMEOUT_MS); }),
    ]);
    if (mine !== seq) return;
    taken = asked;
    preview.value = res;
  } catch (err) {
    const code = err instanceof ApiError ? String(err.body?.code ?? '') : '';
    if (mine === seq) failed.value = FAILURES[code] ?? 'qcFreeFailed';
  } finally {
    if (mine === seq) clearTimeout(timer);
  }
}

const plan = computed(() => (preview.value ? freeUpPlan(preview.value) : null));
const fill = (key: MessageKey, values: Record<string, string | number>): string =>
  Object.entries(values).reduce<string>((s, [k, v]) => s.split(`{${k}}`).join(String(v)), t(key));
const excluded = computed(() => preview.value?.excludedSubfolders ?? 0);
const title = computed(() => fill('qcFreeTitle', { row: props.folder, place: props.placeName }));
/** The same split as the place menu: only this computer's service is known to delete at once. */
const fileNotes = computed<string[]>(() => {
  if (!props.isThisComputer) return [t('qcOptTrashNote')];
  return props.fullyOnHub ? [t('qcFreeHubGone')] : [t('qcFreeHubGone'), t('qcOptTrashNotePartial')];
});

function cancel() {
  if (!props.busy) emit('cancel');
}
function free() {
  if (props.busy || !plan.value?.canFreeNow) return;
  if (previewStale(taken, props.stamp, Date.now())) {
    outdated.value = true;
    reload();
    return;
  }
  emit('free', { ...taken });
}
function move() {
  if (!props.busy) emit('move');
}

onMounted(() => {
  void load();
  void nextTick().then(() => nextTick()).then(() => cancelBtn.value?.focus());
});
onBeforeUnmount(() => { seq += 1; clearTimeout(timer); });
</script>

<template>
  <UiModal teleport :label="title" :dismissible="!busy" @close="cancel">
    <div class="dlg" data-free-dialog>
      <h2 class="dlg-h">{{ title }}</h2>
      <p v-if="!online" class="dlg-w" data-free-offline>{{ t('qcFreeOffline') }}</p>
      <p v-if="outdated" class="dlg-w" role="status" data-free-stale>{{ t('qcFreeStale') }}</p>
      <div role="status">
        <p v-if="!preview && !failed" class="dlg-t">{{ t('qcHubPreviewLoading') }}</p>
        <p v-else-if="failed" class="dlg-w" data-free-failed>{{ t(failed) }}</p>
        <p v-else-if="preview" class="dlg-t" data-free-estimate>{{ preview.freeableFiles > 0
          ? fill(excluded > 0 ? 'qcFreeEstimateOwn' : 'qcFreeEstimate', { size: formatBytes(preview.freeableBytes), n: preview.freeableFiles, total: preview.files })
          : t('qcFreeNothing') }}</p>
      </div>
      <p v-if="excluded > 0" class="dlg-t" data-free-excluded>{{ fill('qcFreeExcluded', { n: excluded }) }}</p>
      <p v-if="preview && (preview.cloudFiles ?? 0) > 0" class="dlg-t" data-free-cloud>{{ fill('qcFreeCloud', { files: formatFiles(preview.cloudFiles!, locale, t), size: formatBytes(preview.cloudBytes ?? 0) }) }}</p>
      <template v-if="preview && plan">
        <p v-if="preview.lastCopyFiles > 0" class="dlg-w" data-free-last>{{ fill('qcFreeLastCopy', { n: preview.lastCopyFiles, size: formatBytes(preview.lastCopyBytes) }) }}</p>
        <p v-if="plan.blockedByRequired" class="dlg-w" data-free-below>{{ fill('qcFreeBelow', { n: preview.belowRequiredAfterFiles, need: preview.requiredCopies }) }}</p>
        <p v-if="plan.blockedByRequired && preview.requiredCopies > 1" class="dlg-t" data-free-single-hint>{{ t('qcFreeSingleHint') }}</p>
        <template v-if="plan.canFreeNow">
          <p class="dlg-t">{{ t('qcFreeBecomes') }}</p>
          <ul class="notes" data-free-files>
            <li v-for="n in fileNotes" :key="n">{{ n }}</li>
          </ul>
          <p class="dlg-t">{{ t('qcFreeRefused') }}</p>
          <p v-if="nestedDiffers" class="dlg-t">{{ t('qcNestedDiffer') }}</p>
        </template>
        <template v-if="plan.needsReceiver">
          <p v-if="!canMove" class="dlg-t" data-free-no-move>{{ t('qcFreeNoMove') }}</p>
          <template v-else-if="preview.receivers.length">
            <p class="list-h">{{ t('qcFreeReceivers') }}</p>
            <ul class="notes">
              <li v-for="r in preview.receivers" :key="r.nodeId" :data-free-receiver="r.nodeId">
                <b>{{ r.name }}</b>
                <span v-if="!r.online"> · {{ t('qcOfflineShort') }}</span>
                <span v-if="r.freeBytes !== null"> · {{ fill('qcMoveFree', { size: formatBytes(r.freeBytes) }) }}</span>
              </li>
            </ul>
          </template>
          <p v-else class="dlg-t">{{ t('qcFreeNoReceivers') }}</p>
        </template>
      </template>
      <p v-if="error" class="dlg-w" role="alert" data-free-error>{{ error }}</p>
      <p v-if="busy" class="dlg-t" role="status">{{ t('qcFreeSending') }}</p>
      <div class="dlg-a">
        <button ref="cancelBtn" type="button" class="btn" :aria-disabled="busy" data-free-cancel @click="cancel">{{ t('qcConfirmCancel') }}</button>
        <button v-if="failed" type="button" class="btn" data-free-retry @click="reload">{{ t('qcFreeRetry') }}</button>
        <button v-if="plan?.needsReceiver && canMove" type="button" class="btn" aria-haspopup="dialog" :aria-disabled="busy" data-free-move @click="move">{{ t('qcMoveItem') }}</button>
        <button v-if="plan" type="button" class="btn" :disabled="!plan.canFreeNow" :aria-disabled="busy" data-free-go @click="free">{{ t('qcFreeGo') }}</button>
      </div>
    </div>
  </UiModal>
</template>

<style scoped>
.dlg { display: flex; flex-direction: column; gap: 10px; padding: 20px; max-width: 440px; }
.dlg-h { margin: 0; font-size: 18px; overflow-wrap: anywhere; }
.dlg-t { margin: 0; font-size: 14.5px; line-height: 1.5; overflow-wrap: anywhere; }
.dlg-w { margin: 0; padding: 8px 10px; border-radius: var(--radius-sm, 8px); background: var(--ui-warning-soft); color: var(--ui-warning-foreground, var(--ui-warning)); font-size: 13.5px; line-height: 1.4; overflow-wrap: anywhere; }
.list-h { margin: 0; font-size: 13px; color: var(--ui-text-muted); }
.notes { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 13.5px; line-height: 1.4; overflow-wrap: anywhere; }
.dlg-a { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.btn { min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn:disabled, .btn[aria-disabled='true'] { opacity: 0.55; cursor: not-allowed; }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
