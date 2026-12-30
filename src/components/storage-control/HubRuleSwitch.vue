<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { DriveHubRuleEffective, DriveHubRuleMode, DriveHubRulePreview } from '../../api/drive';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import type { StorageRow } from '../../storage-control/model';
import { formatBytes } from '../../utils/deviceStatus';
import HubRuleConfirm from './HubRuleConfirm.vue';

/**
 * «Не хранить на Q Hub» for one folder. Two steps on purpose: the switch and the box only set a draft and ask
 * the hub for a preview (`preview`); «Применить…» then opens a confirmation, and only its «yes» emits `apply`.
 * The host must not render this on a hub without `features.rules`.
 */
const props = withDefaults(defineProps<{
  /** `features.drop`: without it the hub removes nothing it already has, so nothing is promised. */
  drop?: boolean;
  row: StorageRow;
  /** The rule now in force for the folder; null = none (keeps on Q Hub). */
  rule: DriveHubRuleEffective | null;
  /** The hub's answer for the current draft; null until it comes. The host clears it when a new `preview` is asked. */
  preview: DriveHubRulePreview | null;
  /** The hub is working (preview or apply). */
  busy?: boolean;
  /** Text key of the last failure; the draft is reset to the current rule when it appears. */
  errorKey?: MessageKey | null;
  /** Names of devices whose service cannot prove a copy. */
  oldDevices?: readonly string[];
}>(), { drop: true });
const emit = defineEmits<{
  preview: [payload: { mode: DriveHubRuleMode; allowSingleCopy: boolean }];
  apply: [payload: { mode: DriveHubRuleMode; allowSingleCopy: boolean }];
}>();

const { t } = useI18n();

const currentOff = computed(() => props.rule?.mode === 'device_only');
const draftOff = ref(currentOff.value);
const single = ref(currentOff.value && props.rule?.allowSingleCopy === true);
const confirming = ref(false);

function resetDraft() {
  draftOff.value = currentOff.value;
  single.value = currentOff.value && props.rule?.allowSingleCopy === true;
  confirming.value = false;
}
watch(() => [props.rule?.mode, props.rule?.allowSingleCopy], resetDraft);
watch(() => props.errorKey, (k) => { if (k) resetDraft(); });

const changed = computed(() => draftOff.value !== currentOff.value || (draftOff.value && single.value !== (props.rule?.allowSingleCopy === true)));
const mode = computed<DriveHubRuleMode>(() => (draftOff.value ? 'device_only' : 'keep'));
const folderName = computed(() => props.row.name);
/** Turning off needs the hub's preview first; the way back needs nothing to count. */
const canApply = computed(() => changed.value && !props.busy && (!draftOff.value || props.preview !== null));

function ask() {
  if (draftOff.value && changed.value) emit('preview', { mode: 'device_only', allowSingleCopy: single.value });
}
function toggle() {
  if (props.busy) return;
  draftOff.value = !draftOff.value;
  // The box is hidden on a Yandex Disk folder, so the draft never changes the saved value there.
  if (!draftOff.value) single.value = yandex.value && props.rule?.allowSingleCopy === true;
  ask();
}
function onSingle() {
  // v-model has already flipped the box; the preview depends on it, so ask again.
  ask();
}
function go() {
  confirming.value = false;
  emit('apply', { mode: mode.value, allowSingleCopy: draftOff.value && single.value });
}

/** A Yandex Disk folder: Q Hub keeps no copy of it, so nothing is freed, waited for or uploaded back. */
const yandex = computed(() => props.row.yandex === 'inside');
/** Whether changes go to Yandex, or the folder is only read from it; nothing when not known. */
function withSync(key: MessageKey, inside = false): string {
  const readOnly = props.row.yandexReadOnly;
  const said = readOnly === undefined ? ''
    : t(readOnly ? (inside ? 'qcYandexReadOnlyInside' : 'qcYandexReadOnly') : 'qcYandexSync');
  return t(key).replace(' {sync}', () => (said ? ` ${said}` : ''));
}
/** The preview counts confirmed cloud copies only. A zero there cannot
 * cancel copies identified in the map, including nested exceptions. */
const onHub = computed(() => {
  if (props.row.yandexOnHub) return true;
  const preview = draftOff.value && props.preview;
  return !!preview && ((preview.cloudOnHubFiles ?? 0) > 0 || (yandex.value && preview.onHubFiles > 0));
});
const hintKey = computed<MessageKey>(() => (yandex.value ? (onHub.value ? 'qcHubYandexOnHub' : 'qcHubYandex') : props.drop ? 'qcHubOffHint' : 'qcHubOffHintNoDrop'));
const previewText = computed(() => {
  const p = props.preview;
  if (yandex.value || !draftOff.value || !p || !props.drop) return '';
  // «0 B will be freed» reads as «nothing will happen».
  const key: MessageKey = p.readyBytes > 0 ? 'qcHubOffPreview' : p.waitingFiles > 0 ? 'qcHubOffPreviewWaiting' : 'qcHubOffPreviewNone';
  return t(key).replace('{size}', formatBytes(p.readyBytes)).replace('{n}', String(p.waitingFiles));
});
const exemptText = computed(() => (draftOff.value && props.preview && props.preview.exemptFiles > 0
  ? t('qcHubExempt').replace('{n}', String(props.preview.exemptFiles)) : ''));
const belowText = computed(() => (currentOff.value && (props.row.belowRequiredFiles ?? 0) > 0
  ? t('qcHubBelowRequired').replace('{n}', String(props.row.belowRequiredFiles)) : ''));
const noDeviceText = computed(() => (currentOff.value && (props.row.noDeviceFiles ?? 0) > 0
  ? t('qcHubNoDevice').replace('{n}', String(props.row.noDeviceFiles)) : ''));
const oldTexts = computed(() => (props.oldDevices ?? []).map((name) => t('qcHubOldDevice').replace('{name}', name)));
</script>

<template>
  <div class="hrs" data-hub-rule>
    <h3 class="fld" data-hub-folder>{{ folderName }}</h3>
    <button
      type="button"
      class="sw"
      role="switch"
      :aria-checked="draftOff"
      :aria-describedby="'hrs-hint'"
      :disabled="busy"
      data-hub-switch
      @click="toggle"
    >
      <span class="track" aria-hidden="true"><i /></span>
      <span class="lbl">{{ t('qcHubOff') }}</span>
    </button>
    <p id="hrs-hint" class="hint">{{ withSync(hintKey) }}</p>

    <label v-if="draftOff && !yandex" class="chk" data-hub-single>
      <input v-model="single" type="checkbox" :disabled="busy" data-hub-single-box @change="onSingle" />
      <span>{{ t('qcHubSingleCopy') }}</span>
    </label>
    <p v-if="draftOff && single && !yandex" class="warn" role="alert" data-hub-single-warn>{{ t('qcHubSingleCopyWarn') }}</p>

    <p v-if="draftOff && !preview && busy" class="note" role="status" data-hub-loading>{{ t('qcHubPreviewLoading') }}</p>
    <p v-if="previewText" class="note" data-hub-preview>{{ previewText }}</p>
    <p v-if="exemptText" class="note" data-hub-exempt>{{ exemptText }}</p>
    <p v-if="draftOff && !yandex" class="note" data-hub-noweb>{{ t('qcHubNoWeb') }}</p>
    <p v-if="draftOff && row.yandex === 'holds'" class="note" data-hub-yandex>{{ withSync(onHub ? 'qcHubYandexInsideOnHub' : 'qcHubYandexInside', true) }}</p>
    <p v-if="!draftOff && currentOff" class="note" data-hub-keep-note>{{ t(yandex ? (onHub ? 'qcHubYandexKeepNoteOnHub' : 'qcHubYandexKeepNote') : 'qcHubKeepNote') }}</p>

    <p v-if="belowText" class="warn" data-hub-below>{{ belowText }}</p>
    <p v-if="noDeviceText" class="warn" data-hub-nodevice>{{ noDeviceText }}</p>
    <p v-for="(txt, i) in oldTexts" :key="i" class="warn" data-hub-old-device>{{ txt }}</p>

    <p v-if="errorKey" class="err" role="alert" data-hub-error>{{ t(errorKey) }}</p>

    <div v-if="changed" class="act">
      <button type="button" class="btn" :disabled="!canApply" data-hub-apply @click="confirming = true">{{ t('qcHubApply') }}</button>
    </div>

    <!-- UiModal teleport (set in HubRuleConfirm) puts it in body, so the dialog is not stacked inside the popover. -->
    <HubRuleConfirm
      v-if="confirming"
      :folder="folderName"
      :mode="mode"
      :allow-single-copy="draftOff && single"
      :preview="preview"
      :drop="drop"
      :bytes="row.bytes"
      :yandex="row.yandex"
      :yandex-on-hub="onHub"
      :yandex-read-only="row.yandexReadOnly"
      @cancel="confirming = false"
      @go="go"
    />
  </div>
</template>

<style scoped>
.hrs { display: flex; flex-direction: column; gap: 8px; padding: 12px; min-width: 280px; max-width: 360px; }
.fld { margin: 0; padding: 0 6px; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.sw { display: inline-flex; align-items: center; gap: 10px; min-height: 44px; padding: 4px 6px; border: 0; border-radius: var(--radius-sm, 8px); background: none; color: var(--ui-text); font: inherit; font-size: 14px; font-weight: 600; text-align: left; cursor: pointer; }
.sw:disabled { opacity: 0.6; cursor: wait; }
.track { position: relative; flex: none; width: 38px; height: 22px; border-radius: 11px; border: 1px solid var(--ui-border); background: var(--ui-glass-btn-bg, var(--ui-surface-subtle)); transition: background 160ms ease; }
.track i { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--ui-text-muted); transition: transform 160ms ease, background 160ms ease; }
.sw[aria-checked='true'] .track { background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); border-color: var(--ui-glass-accent-border, var(--ui-text-muted)); }
.sw[aria-checked='true'] .track i { transform: translateX(16px); background: var(--ui-text); }
.sw:focus-visible, .btn:focus-visible, .chk input:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.hint, .note { margin: 0; font-size: 12.5px; line-height: 1.4; color: var(--ui-text-muted); }
.note[data-hub-preview] { color: var(--ui-text); font-size: 13.5px; }
.chk { display: flex; align-items: flex-start; gap: 8px; min-height: 40px; padding: 4px 6px; font-size: 13.5px; cursor: pointer; }
.chk input { margin-top: 3px; width: 18px; height: 18px; flex: none; }
.warn { margin: 0; padding: 6px 10px; border-radius: var(--radius-sm, 8px); background: var(--ui-warning-soft); color: var(--ui-warning-foreground, var(--ui-warning)); font-size: 13px; line-height: 1.4; }
.err { margin: 0; font-size: 13.5px; color: var(--ui-danger-foreground); }
.act { display: flex; justify-content: flex-end; }
.btn { min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
@media (prefers-reduced-motion: reduce) {
  .track, .track i { transition: none; }
}
</style>
