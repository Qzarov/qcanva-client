<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import UiModal from '../ui/UiModal.vue';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import type { DriveHubRulePreview } from '../../api/drive';
import { formatBytes, formatFiles } from '../../utils/deviceStatus';

/** The second step of the switch: names the folder and the sizes, then asks. Cancel has the focus. */
const props = withDefaults(defineProps<{
  /** `features.drop`: see `HubRuleSwitch`. */
  drop?: boolean;
  /** The folder's name. */
  folder: string;
  /** What the person is switching to: off Q Hub (`device_only`) or back to keeping there. */
  mode: 'keep' | 'device_only';
  allowSingleCopy: boolean;
  preview: DriveHubRulePreview | null;
  /** Size of the folder, for the way back. */
  bytes: number;
  /** See `StorageRow.yandex`. */
  yandex?: 'inside' | 'holds';
  yandexOnHub?: boolean;
  /** See `StorageRow.yandexReadOnly`; unset: not known. */
  yandexReadOnly?: boolean;
}>(), { drop: true });
const emit = defineEmits<{ cancel: []; go: [] }>();

const { t, locale } = useI18n();
const cancelBtn = ref<HTMLButtonElement | null>(null);
const off = computed(() => props.mode === 'device_only');
const title = computed(() => t(off.value ? 'qcHubConfirmOffTitle' : 'qcHubConfirmKeepTitle'));
const offKey = computed(() => {
  const p = props.preview;
  if (!props.drop) return 'qcHubConfirmOffNoDrop';
  if (!p || p.readyBytes > 0) return 'qcHubConfirmOff';
  return p.waitingFiles > 0 ? 'qcHubConfirmOffLater' : 'qcHubConfirmOffNothing';
});
const onYandex = computed(() => props.yandex === 'inside');
const yandexKey = computed(() => {
  if (off.value) return props.yandexOnHub ? 'qcHubConfirmOffYandexOnHub' : 'qcHubConfirmOffYandex';
  return props.yandexOnHub ? 'qcHubConfirmKeepYandexOnHub' : 'qcHubConfirmKeepYandex';
});
/** Whether changes go to Yandex, or the folder is only read from it; nothing when not known. */
function withSync(key: MessageKey, inside = false): string {
  const said = props.yandexReadOnly === undefined ? ''
    : t(props.yandexReadOnly ? (inside ? 'qcYandexReadOnlyInside' : 'qcYandexReadOnly') : 'qcYandexSync');
  return t(key).replace(' {sync}', () => (said ? ` ${said}` : ''));
}
const text = computed(() => (onYandex.value
  ? withSync(yandexKey.value).replace('{row}', () => props.folder)
  : off.value
  ? t(offKey.value).replace('{row}', props.folder).replace('{size}', formatBytes(props.preview?.readyBytes ?? 0))
  : t('qcHubConfirmKeep').replace('{row}', props.folder).replace('{size}', formatBytes(props.bytes))));
const waiting = computed(() => (!onYandex.value && off.value && props.drop && props.preview && props.preview.waitingFiles > 0
  ? t('qcHubConfirmWaiting').replace('{n}', formatFiles(props.preview.waitingFiles, locale.value, t))
  : ''));

onMounted(() => { void nextTick().then(() => nextTick()).then(() => cancelBtn.value?.focus()); });
</script>

<template>
  <UiModal teleport :label="title" @close="emit('cancel')">
    <div class="dlg" data-hub-confirm :data-hub-confirm-mode="mode">
      <h2 class="dlg-h">{{ title }}</h2>
      <p class="dlg-t" data-hub-confirm-text>{{ text }}</p>
      <p v-if="waiting" class="dlg-t" data-hub-confirm-waiting>{{ waiting }}</p>
      <p v-if="off && yandex === 'holds'" class="dlg-t" data-hub-confirm-yandex>{{ withSync(yandexOnHub ? 'qcHubYandexInsideOnHub' : 'qcHubYandexInside', true) }}</p>
      <p v-if="off && allowSingleCopy && !onYandex" class="dlg-w" role="alert" data-hub-confirm-warn>{{ t('qcHubSingleCopyWarn') }}</p>
      <div class="dlg-a">
        <button ref="cancelBtn" type="button" class="btn" data-hub-confirm-cancel @click="emit('cancel')">{{ t('qcConfirmCancel') }}</button>
        <button type="button" class="btn go" :class="{ danger: off }" data-hub-confirm-go @click="emit('go')">{{ t('qcHubConfirmGo') }}</button>
      </div>
    </div>
  </UiModal>
</template>

<style scoped>
.dlg { display: flex; flex-direction: column; gap: 10px; padding: 20px; max-width: 440px; }
.dlg-h { margin: 0; font-size: 18px; }
.dlg-t { margin: 0; font-size: 14.5px; line-height: 1.5; }
.dlg-w { margin: 0; padding: 8px 10px; border-radius: var(--radius-sm, 8px); background: var(--ui-warning-soft); color: var(--ui-warning-foreground, var(--ui-warning)); font-size: 13.5px; line-height: 1.4; }
.dlg-a { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.btn { min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.danger { border-color: var(--ui-danger); color: var(--ui-danger-foreground); }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
