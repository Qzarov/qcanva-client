<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { FolderOpen } from '@lucide/vue';
import UiModal from '../components/ui/UiModal.vue';
import { API_BASE, getAccessToken } from '../api/client';
import { driveApi, type DriveSafetyFolderItem } from '../api/drive';
import { hubUrlFromApiBase } from '../composables/usePhoneNode';
import { useI18n } from '../composables/useI18n';
import { useToast } from '../composables/useToast';
import { applyBodyToPolicy, applyTargetMode } from '../storage-control/policy';
import { formatBytes } from '../utils/deviceStatus';
import { bridge } from './bridge';
import { DesktopError } from './types';
import { useLocalNode } from './useLocalNode';

type Choice = 'all' | 'pick' | 'none';

const emit = defineEmits<{ close: [] }>();

const { t } = useI18n();
const toast = useToast();
const node = useLocalNode();

const choice = ref<Choice>('none');
// The service's answer may come after the form is open: the name and the folder are filled in when it does,
// and only then is the space checked. What the person already typed is never overwritten.
const name = ref('');
const path = ref('');
const autostart = ref(true);
const busy = ref(false);
const error = ref<string | null>(null);

/* ---------- space at the chosen path ---------- */
const free = ref<number | null>(null);
const checking = ref(false);
const diskError = ref<string | null>(null);
let diskGen = 0;

async function checkDisk(): Promise<number | null> {
  const gen = ++diskGen;
  const target = path.value.trim();
  free.value = null;
  diskError.value = null;
  if (!target) return null;
  checking.value = true;
  try {
    const info = await bridge.disk(target);
    if (gen !== diskGen) return null;
    free.value = info.free;
    return info.free;
  } catch (err) {
    if (gen === diskGen) {
      diskError.value = t('dskOfferDiskFail').replace('{msg}', err instanceof Error ? err.message : String(err));
    }
    return null;
  } finally {
    if (gen === diskGen) checking.value = false;
  }
}
watch(path, () => { void checkDisk(); }, { immediate: true });
watch(() => node.info.value, (info) => {
  if (!info) return;
  if (!name.value) name.value = info.name ?? '';
  if (!path.value) path.value = info.default_root ?? info.root ?? '';
}, { immediate: true });

/* ---------- what the library holds ---------- */
const folders = ref<DriveSafetyFolderItem[]>([]);
const foldersError = ref<string | null>(null);
const picked = ref<Set<string>>(new Set());
const topFolders = computed(() => folders.value.filter((f) => f.folderId !== null));
const totalBytes = computed(() => folders.value.reduce((sum, f) => sum + (f.bytes ?? 0), 0));
const pickedBytes = computed(() => folders.value
  .filter((f) => f.folderId !== null && picked.value.has(f.folderId))
  .reduce((sum, f) => sum + (f.bytes ?? 0), 0));
const needBytes = computed(() => (choice.value === 'all' ? totalBytes.value : choice.value === 'pick' ? pickedBytes.value : 0));
const tooBig = computed(() => free.value !== null && needBytes.value > free.value);
const noSpaceText = computed(() => t('dskStoreNoSpace')
  .replace('{need}', formatBytes(needBytes.value))
  .replace('{free}', formatBytes(Math.max(0, free.value ?? 0))));

async function loadFolders() {
  try {
    const res = await driveApi.getSafetyFolders();
    folders.value = res.folders;
  } catch (err) {
    foldersError.value = t('dskOfferFoldersFail').replace('{msg}', err instanceof Error ? err.message : String(err));
  }
}

function togglePick(id: string) {
  const next = new Set(picked.value);
  if (next.has(id)) next.delete(id); else next.add(id);
  picked.value = next;
}

const canGo = computed(() => !busy.value && path.value.trim().length > 0 && !diskError.value && !tooBig.value
  && (choice.value !== 'pick' || picked.value.size > 0));

/* ---------- the folder ---------- */
async function changeFolder() {
  try {
    const next = await bridge.pickFolder(path.value || undefined);
    if (next) path.value = next;
  } catch (err) {
    error.value = t('dskOfferErrOther').replace('{msg}', err instanceof Error ? err.message : String(err));
  }
}

/* ---------- setup ---------- */
function setupErrorText(err: unknown): string {
  if (err instanceof DesktopError) {
    switch (err.code) {
      // The service says `root_not_empty` (qspace-agent docs/api.md, setup); `dir_not_empty` is the old name.
      case 'root_not_empty':
      case 'dir_not_empty':
        return typeof err.files === 'number'
          ? t('dskOfferErrNotEmpty').replace('{files}', String(err.files))
          : t('dskOfferErrNotEmptyNoCount');
      case 'busy': return t('dskOfferErrBusy');
      case 'bad_root': return t('dskOfferErrBadRoot');
      case 'hub_unavailable': return t('dskOfferErrHub');
      case 'old_service_running': return t('dskOfferErrOldService');
      case 'already_configured': return t('dskOfferErrConfigured');
      case 'agent_missing': return t('dskOfferErrMissing');
      case 'agent_too_old': return t('dskOfferErrOld');
      case 'start_failed': return t('dskOfferErrStart');
      case 'unauthorized': return t('dskOfferErrToken');
      default: return t('dskOfferErrOther').replace('{msg}', err.message);
    }
  }
  return t('dskOfferErrOther').replace('{msg}', err instanceof Error ? err.message : String(err));
}

/** «Choose folders»: the picked ones become «stored» on the new computer in one policy write, then a sync. */
async function storePickedFolders(nodeId: string): Promise<void> {
  let policy = await driveApi.getDevicePolicy(nodeId);
  let body = applyTargetMode(policy, { kind: 'folder', folderId: [...picked.value][0]! }, 'full');
  for (const id of [...picked.value].slice(1)) {
    policy = applyBodyToPolicy(policy, body);
    body = applyTargetMode(policy, { kind: 'folder', folderId: id }, 'full');
  }
  await driveApi.setDevicePolicy(nodeId, body);
  await bridge.request('sync_now');
}

async function connect() {
  if (busy.value || !canGo.value) return;
  busy.value = true;
  error.value = null;
  try {
    // The space is checked again right before: the disk may have filled while the form was open.
    const left = await checkDisk();
    if (left === null) return;
    if (needBytes.value > left) return;
    const userToken = getAccessToken();
    if (!userToken) { error.value = t('dskOfferErrToken'); return; }

    const result = await bridge.setup({
      hubUrl: hubUrlFromApiBase(API_BASE),
      userToken,
      root: path.value.trim(),
      ...(name.value.trim() ? { name: name.value.trim() } : {}),
      mode: choice.value === 'all' ? 'full' : 'on_demand',
      allowExisting: false,
      autostart: autostart.value,
    });

    if (choice.value === 'pick') {
      try {
        await storePickedFolders(result.node_id);
      } catch (err) {
        toast.show(t('dskOfferPolicyFail').replace('{msg}', err instanceof Error ? err.message : String(err)), 'error', 8000);
      }
    }
    toast.show(t('dskOfferDone'), 'success');
    void node.refresh();
    emit('close');
  } catch (err) {
    if (err instanceof DesktopError && err.code === 'start_failed') {
      // The computer is registered by now; a second `setup` would register it again. Say so and let the
      // service's own state (re-read below) decide what Q Control offers next.
      toast.show(t('dskOfferErrStart'), 'error', 9000);
      void node.refresh();
      emit('close');
    } else {
      error.value = setupErrorText(err);
    }
  } finally {
    busy.value = false;
  }
}

const nameInput = ref<HTMLInputElement | null>(null);
onMounted(() => {
  void loadFolders();
  void nextTick(() => nameInput.value?.focus());
});

const choices = computed(() => [
  { id: 'all' as const, label: t('dskOfferAll'), hint: totalBytes.value > 0
    ? (free.value !== null && totalBytes.value > free.value
      ? noSpaceTextFor(totalBytes.value)
      : t('dskOfferAllSize').replace('{size}', formatBytes(totalBytes.value)).replace('{left}', free.value === null ? '—' : formatBytes(free.value - totalBytes.value)))
    : t('dskOfferAllHint') },
  { id: 'pick' as const, label: t('dskOfferPick'), hint: choice.value === 'pick'
    ? t('dskOfferPickSize').replace('{size}', formatBytes(pickedBytes.value))
    : t('dskOfferPickHint') },
  { id: 'none' as const, label: t('dskOfferNothing'), hint: t('dskOfferNothingHint') },
]);
function noSpaceTextFor(need: number): string {
  return t('dskStoreNoSpace').replace('{need}', formatBytes(need)).replace('{free}', formatBytes(Math.max(0, free.value ?? 0)));
}
</script>

<template>
  <UiModal :label="t('dskOfferTitle')" :dismissible="!busy" @close="emit('close')">
    <form class="dlg" data-connect-computer novalidate @submit.prevent="connect">
      <h2 class="dlg-h">{{ t('dskOfferTitle') }}</h2>
      <p class="dlg-t">{{ t('dskOfferText') }}</p>

      <label class="fld">
        <span class="fld-l">{{ t('dskOfferName') }}</span>
        <input ref="nameInput" v-model="name" type="text" class="inp" :placeholder="t('dskOfferNamePh')" maxlength="64" autocomplete="off" data-connect-name :disabled="busy" />
      </label>

      <div class="fld">
        <span class="fld-l" id="cc-folder-l">{{ t('dskOfferFolder') }}</span>
        <div class="row">
          <FolderOpen :size="16" aria-hidden="true" />
          <input v-model="path" type="text" class="inp grow" autocomplete="off" aria-labelledby="cc-folder-l" data-connect-path :disabled="busy" />
          <button type="button" class="btn" data-connect-change :disabled="busy" @click="changeFolder">{{ t('dskOfferChange') }}</button>
        </div>
        <p v-if="diskError" class="note err" role="alert" data-connect-disk-error>{{ diskError }}</p>
        <p v-else class="note" role="status" data-connect-free>
          {{ checking ? t('dskOfferChecking') : free !== null ? t('dskOfferFree').replace('{free}', formatBytes(free)) : '' }}
        </p>
      </div>

      <div class="opts" role="radiogroup" :aria-label="t('dskOfferTitle')">
        <label v-for="c in choices" :key="c.id" class="opt" :class="{ on: choice === c.id }" :data-connect-choice="c.id">
          <input v-model="choice" type="radio" name="cc-choice" :value="c.id" :disabled="busy" />
          <span class="opt-t"><b>{{ c.label }}</b><small>{{ c.hint }}</small></span>
        </label>
      </div>

      <div v-if="choice === 'pick'" class="pick" data-connect-folders>
        <p v-if="foldersError" class="note err" role="alert">{{ foldersError }}</p>
        <p v-else-if="!topFolders.length" class="note">{{ t('dskOfferFoldersEmpty') }}</p>
        <template v-else>
          <p class="fld-l">{{ t('dskOfferFolders') }}</p>
          <label v-for="f in topFolders" :key="f.folderId!" class="pk">
            <input type="checkbox" :checked="picked.has(f.folderId!)" :disabled="busy" :data-connect-folder="f.folderId" @change="togglePick(f.folderId!)" />
            <span class="pk-n">{{ f.name }}</span>
            <span class="pk-s">{{ formatBytes(f.bytes) }}</span>
          </label>
        </template>
      </div>

      <p v-if="tooBig" class="note err" role="alert" data-connect-no-space>{{ noSpaceText }}</p>

      <label class="sw">
        <input v-model="autostart" type="checkbox" :disabled="busy" data-connect-autostart />
        <span>{{ t('dskOfferAutostart') }}</span>
      </label>

      <p v-if="error" class="note err" role="alert" data-connect-error>{{ error }}</p>

      <div class="dlg-a">
        <button type="button" class="btn" data-connect-later :disabled="busy" @click="emit('close')">{{ t('dskNotNow') }}</button>
        <button type="submit" class="btn primary" data-connect-go :disabled="!canGo" :aria-busy="busy">
          {{ busy ? t('dskOfferConnecting') : t('dskOfferGo') }}
        </button>
      </div>
    </form>
  </UiModal>
</template>

<style scoped>
.dlg { display: flex; flex-direction: column; gap: 12px; padding: 20px; width: min(480px, 100%); box-sizing: border-box; }
.dlg-h { margin: 0; font-size: 18px; }
.dlg-t { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ui-text-secondary, var(--ui-text-muted)); }
.fld { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.fld-l { font-size: 12.5px; color: var(--ui-text-muted); margin: 0; }
.row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.inp { min-height: 40px; padding: 8px 10px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; min-width: 0; }
.inp.grow { flex: 1; }
.inp:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 1px; }
.note { margin: 0; font-size: 12.5px; color: var(--ui-text-muted); min-height: 1em; }
.note.err { color: var(--ui-danger-foreground); }
.opts { display: flex; flex-direction: column; gap: 6px; }
.opt { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); cursor: pointer; }
.opt.on { border-color: var(--ui-glass-accent-border, var(--ui-focus)); background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); }
.opt:focus-within { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.opt-t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.opt-t small { font-size: 12.5px; color: var(--ui-text-muted); }
.pick { display: flex; flex-direction: column; gap: 4px; max-height: 200px; overflow: auto; padding: 4px 2px; }
.pk { display: flex; align-items: center; gap: 8px; min-height: 36px; font-size: 14px; }
.pk-n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pk-s { font-size: 12.5px; color: var(--ui-text-muted); font-variant-numeric: tabular-nums; }
.sw { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.dlg-a { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.primary { background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); border-color: var(--ui-glass-accent-border, var(--ui-border)); color: var(--ui-glass-accent-text, var(--ui-text)); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) {
  .opt { transition: border-color 0.15s ease, background-color 0.15s ease; }
}
</style>
