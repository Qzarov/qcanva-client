<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { TriangleAlert } from '@lucide/vue';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { bridge } from '../../desktop/bridge';
import { DesktopError, type DesktopPauseInfo, type LocalNodeOwnership } from '../../desktop/types';
import { useLocalNode } from '../../desktop/useLocalNode';
import HoldToConfirm from './HoldToConfirm.vue';

const props = defineProps<{
  pause: DesktopPauseInfo;
  ownership: LocalNodeOwnership;
  /** Folder of this computer, for «Проверить папку». */
  root?: string | null;
}>();

const { t } = useI18n();
const node = useLocalNode();

const busy = ref(false);
const message = ref<string | null>(null);

/** Destructive and restoring actions exist only for a service confirmed as the person's own. */
const own = computed(() => props.ownership === 'own');
const id = computed(() => props.pause.id);
/** Every action passes the id of the stop it was shown for. Without an id there is nothing safe to confirm. */
const canAct = computed(() => own.value && typeof id.value === 'string' && id.value.length > 0);

type Kind = 'missing' | 'root_empty' | 'hub_deletes_many' | 'root_changed' | 'root_older' | 'other' | 'changed';
const kind = computed<Kind>(() => {
  switch (props.pause.code) {
    case 'local_files_missing':
    case 'folder_missing':
      return 'missing';
    case 'local_files_changed':
      return 'changed';
    case 'root_empty':
      return 'root_empty';
    case 'hub_deletes_many':
      return 'hub_deletes_many';
    case 'root_changed':
      return 'root_changed';
    case 'root_older':
      return 'root_older';
    default:
      return 'other';
  }
});

function counts(key: MessageKey): string {
  return t(key)
    .replace('{files}', String(props.pause.files ?? '?'))
    .replace('{of}', String(props.pause.of ?? '?'));
}

const title = computed(() => {
  switch (props.pause.code) {
    case 'local_files_missing': return counts('qcStopMissing');
    case 'folder_missing': return counts('qcStopFolderMissing');
    case 'local_files_changed': return counts('qcStopChanged');
    case 'root_empty': return props.pause.restorable ? t('qcStopRootEmpty') : t('qcStopRootEmptyNo');
    case 'hub_deletes_many': return counts('qcStopHubDeletes');
    case 'root_changed': return t('qcStopRootChanged');
    case 'root_older': return t('qcStopRootOlder');
    default: return t('qcStopOther');
  }
});

const body = computed(() => {
  switch (kind.value) {
    case 'missing': return t('qcStopMissingText');
    case 'root_empty': return props.pause.restorable ? t('qcStopMissingText') : '';
    case 'changed': return t('qcStopChangedText');
    case 'hub_deletes_many': return t('qcStopHubDeletesText');
    case 'root_changed': return t('qcStopRootChangedText');
    case 'root_older': return t('qcStopRootOlderText');
    default: return '';
  }
});

const showRestore = computed(() =>
  canAct.value && props.pause.restorable && (kind.value === 'missing' || kind.value === 'root_empty'));
const showReconcile = computed(() => canAct.value && props.pause.restorable && kind.value === 'root_older');
const showHoldDelete = computed(() =>
  canAct.value && (kind.value === 'missing' || kind.value === 'changed' || (kind.value === 'root_empty' && props.pause.restorable)));
const showHoldRemoveLocal = computed(() => canAct.value && kind.value === 'hub_deletes_many');
const showCheckSite = computed(() => kind.value === 'hub_deletes_many');
// With the disk gone there is no folder to open: the text asks for the disk and «Check again» is the action.
const showCheckFolder = computed(
  () => own.value && kind.value !== 'hub_deletes_many' && kind.value !== 'root_older' && !(kind.value === 'root_empty' && !props.pause.restorable),
);
const showRecheck = computed(() => kind.value === 'root_empty' || kind.value === 'root_changed' || kind.value === 'other'
  || (kind.value === 'root_older' && !props.pause.restorable));
const holdLabel = computed(() => (kind.value === 'changed' ? t('qcHoldApply') : t('qcHoldDelete')));

async function run(action: () => Promise<unknown>, after: 'refresh' | 'none' = 'refresh') {
  if (busy.value) return;
  busy.value = true;
  message.value = null;
  try {
    await action();
    if (after === 'refresh') await node.refresh();
  } catch (err) {
    const code = err instanceof DesktopError ? err.code : (err as { code?: string } | null)?.code;
    if (code === 'stale_pause') {
      message.value = t('qcStale');
      await node.refresh();
    } else if (code === 'not_restorable') {
      message.value = t('qcStopNotRestorable');
      await node.refresh();
    } else {
      message.value = t('qcPcFailed').replace('{msg}', err instanceof Error ? err.message : String(err));
    }
  } finally {
    busy.value = false;
  }
}

/** «Вернуть файлы» and «Сверить с сервером» are the same service command; the service picks the mode by the stop code. */
function restore() {
  const pid = id.value;
  if (!canAct.value || !pid) return;
  void run(() => bridge.restoreMissing(pid));
}
/** The id of the stop the person was looking at when the hold began. */
const heldId = ref<string | null>(null);
function holdStarted() {
  heldId.value = id.value;
}
async function confirmed() {
  const pid = id.value;
  const seen = heldId.value;
  heldId.value = null;
  if (!canAct.value || !pid) return;
  if (seen !== pid) {
    // The stop changed while the button was held: the confirmation was for another one.
    message.value = t('qcStale');
    await node.refresh();
    return;
  }
  void run(() => bridge.resumeConfirmed(pid));
}
function openFolder() {
  void run(() => bridge.openFolder(props.root ?? undefined), 'none');
}
/** A check that changes nothing says so, else the button looks dead. */
async function recheck() {
  const stop = () => `${props.pause.code}:${props.pause.id}`;
  const asked = stop();
  await run(async () => undefined);
  await nextTick();
  if (!message.value && stop() === asked) message.value = t('qcStopRechecked');
}
</script>

<template>
  <section
    class="stop"
    role="alert"
    :data-guard-stop="pause.code"
    :data-restorable="pause.restorable ? 'true' : 'false'"
  >
    <TriangleAlert class="stop-mark" :size="22" aria-hidden="true" />
    <div class="stop-body">
      <h3 class="stop-title" data-stop-title>{{ title }}</h3>
      <p v-if="body" class="stop-text" data-stop-text>{{ body }}</p>
      <p v-if="!own" class="stop-text" data-stop-not-own>{{ t('qcStopNotOwn') }}</p>

      <div class="stop-actions">
        <button v-if="showRestore" type="button" class="btn primary" data-act="restore" :disabled="busy" @click="restore">
          {{ t('qcActRestore') }}
        </button>
        <button v-if="showReconcile" type="button" class="btn primary" data-act="reconcile" :disabled="busy" @click="restore">
          {{ t('qcActReconcile') }}
        </button>
        <router-link v-if="showCheckSite" to="/drive" class="btn" data-act="check-site">
          {{ t('qcActCheckSite') }}
        </router-link>
        <button v-if="showCheckFolder" type="button" class="btn" data-act="open-folder" :disabled="busy" @click="openFolder">
          {{ t('qcActCheckFolder') }}
        </button>
        <button v-if="showRecheck" type="button" class="btn" data-act="recheck" :disabled="busy" @click="recheck">
          {{ t('qcActRecheck') }}
        </button>
        <HoldToConfirm
          v-if="showHoldDelete"
          :label="holdLabel"
          :disabled="busy"
          data-act="hold-delete"
          @start="holdStarted"
          @confirm="confirmed"
        />
        <HoldToConfirm
          v-if="showHoldRemoveLocal"
          :label="t('qcHoldRemoveLocal')"
          :disabled="busy"
          data-act="hold-remove-local"
          @start="holdStarted"
          @confirm="confirmed"
        />
      </div>
      <p v-if="showHoldDelete && kind !== 'changed'" class="stop-note" data-stop-trash-note>{{ t('qcStopTrashNote') }}</p>
      <p v-if="showHoldDelete || showHoldRemoveLocal" class="stop-note">{{ t('qcHoldHint') }}</p>
      <p v-if="message" class="stop-message" role="status" data-stop-message>{{ message }}</p>
    </div>
  </section>
</template>

<style scoped>
.stop {
  display: flex;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--radius-md, 12px);
  border: 1px solid var(--ui-warning);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
}
.stop-mark { flex: none; color: var(--ui-warning-foreground, var(--ui-warning)); margin-top: 2px; }
.stop-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.stop-title { margin: 0; font-size: 15px; font-weight: 600; }
.stop-text, .stop-note, .stop-message { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--ui-text-secondary, var(--ui-text-muted)); }
.stop-note { color: var(--ui-text-muted); font-size: 13px; }
.stop-message { color: var(--ui-text); }
.stop-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.btn {
  display: inline-flex; align-items: center; min-height: 40px; padding: 8px 16px;
  border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px;
  text-decoration: none; cursor: pointer;
}
.btn.primary { background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); border-color: var(--ui-glass-accent-border, var(--ui-border)); color: var(--ui-glass-accent-text, var(--ui-text)); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
