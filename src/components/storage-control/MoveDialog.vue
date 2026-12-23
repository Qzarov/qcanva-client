<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import UiModal from '../ui/UiModal.vue';
import { useI18n } from '../../composables/useI18n';
import { HUB_PLACE_ID } from '../../storage-control/model';
import { formatBytes } from '../../utils/deviceStatus';

/** «Перенести…»: the person picks the target; nothing is chosen for them. Cancel has the focus. */
const props = defineProps<{
  folder: string;
  files: number;
  bytes: number;
  from: { id: string; name: string };
  targets: { id: string; name: string; online: boolean; freeBytes: number | null }[];
  busy: boolean;
  /** How the source holds the folder; unknown or different in subfolders is «mixed». */
  sourceKeeps?: 'full' | 'on_demand' | 'mixed';
  /** The hub's refusal in words. */
  error: string | null;
}>();
const emit = defineEmits<{ cancel: []; go: [payload: { to: string; allowSingleCopy: boolean }] }>();

const { t } = useI18n();
const cancelBtn = ref<HTMLButtonElement | null>(null);
const picked = ref<string | null>(null);
const single = ref(false);
const fromHub = computed(() => props.from.id === HUB_PLACE_ID);
const target = computed(() => props.targets.find((x) => x.id === picked.value) ?? null);
const title = computed(() => t('qcMoveTitle').replace('{row}', props.folder));
const size = computed(() => t('qcMoveSize').replace('{size}', formatBytes(props.bytes)).replace('{n}', String(props.files)));
const summary = computed(() => (target.value
  ? t(({ full: 'qcMoveSummary', on_demand: 'qcMoveSummaryOnDemand', mixed: 'qcMoveSummaryMixed' } as const)[props.sourceKeeps ?? 'mixed'])
    .replace('{row}', props.folder).replace('{size}', size.value)
    .replace('{from}', props.from.name).replace('{from}', props.from.name)
    .replace('{to}', target.value.name).replace('{to}', target.value.name)
  : t('qcMovePick').replace('{row}', props.folder).replace('{size}', size.value).replace('{from}', props.from.name)));

/** While the request is in flight nothing closes the dialog: «Отмена» could not take the request back. */
function cancel() {
  if (!props.busy) emit('cancel');
}

function go() {
  if (!target.value || props.busy) return;
  emit('go', { to: target.value.id, allowSingleCopy: fromHub.value && single.value });
}

onMounted(() => { void nextTick().then(() => nextTick()).then(() => cancelBtn.value?.focus()); });
</script>

<template>
  <UiModal teleport :label="title" :dismissible="!busy" @close="cancel">
    <div class="dlg" data-move-dialog>
      <h2 class="dlg-h">{{ title }}</h2>
      <p class="dlg-t" data-move-summary>{{ summary }}</p>
      <fieldset class="opts" :disabled="busy">
        <legend>{{ t('qcMoveTo') }}</legend>
        <label v-for="x in targets" :key="x.id" class="opt">
          <input v-model="picked" type="radio" name="move-target" :value="x.id" :data-move-target="x.id">
          <span>
            <b>{{ x.name }}</b>
            <small v-if="!x.online">{{ t('qcOfflineShort') }}</small>
            <small v-if="x.freeBytes !== null">{{ t('qcMoveFree').replace('{size}', formatBytes(x.freeBytes)) }}</small>
          </span>
        </label>
      </fieldset>
      <template v-if="fromHub">
        <label class="opt">
          <input v-model="single" type="checkbox" data-move-single>
          <span><b>{{ t('qcHubSingleCopy') }}</b><small v-if="!single">{{ t('qcMoveTwoCopies') }}</small></span>
        </label>
        <p v-if="single" class="dlg-w" role="alert">{{ t('qcHubSingleCopyWarn') }}</p>
      </template>
      <p v-if="error" class="dlg-w" role="alert" data-move-error>{{ error }}</p>
      <p v-if="busy" class="dlg-t" role="status" data-move-sending>{{ t('qcMoveSending') }}</p>
      <div class="dlg-a">
        <button ref="cancelBtn" type="button" class="btn" :aria-disabled="busy" data-move-cancel @click="cancel">{{ t('qcConfirmCancel') }}</button>
        <button type="button" class="btn" :disabled="!target" :aria-disabled="busy" data-move-go @click="go">{{ t('qcMoveGo') }}</button>
      </div>
    </div>
  </UiModal>
</template>

<style scoped>
.dlg { display: flex; flex-direction: column; gap: 10px; padding: 20px; max-width: 440px; }
.dlg-h { margin: 0; font-size: 18px; overflow-wrap: anywhere; }
.dlg-t { margin: 0; font-size: 14.5px; line-height: 1.5; overflow-wrap: anywhere; }
.dlg-w { margin: 0; padding: 8px 10px; border-radius: var(--radius-sm, 8px); background: var(--ui-warning-soft); color: var(--ui-warning-foreground, var(--ui-warning)); font-size: 13.5px; line-height: 1.4; }
.opts { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; border: 0; min-width: 0; }
.opts legend { padding: 0 0 4px; font-size: 13px; color: var(--ui-text-muted); }
.opt { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 4px 8px; border-radius: var(--radius-sm, 8px); cursor: pointer; }
.opt:hover { background: var(--ui-surface-subtle); }
.opt span { display: flex; flex-direction: column; min-width: 0; }
.opt b { font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.opt small { font-size: 12.5px; color: var(--ui-text-muted); line-height: 1.35; }
.dlg-a { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.btn { min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn:disabled, .btn[aria-disabled='true'] { opacity: 0.55; cursor: not-allowed; }
.btn:focus-visible, .opt input:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
