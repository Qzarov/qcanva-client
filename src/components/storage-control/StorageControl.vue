<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import UiModal from '../ui/UiModal.vue';
import type { DriveStorageMode } from '../../api/drive';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { useToast } from '../../composables/useToast';
import { isDesktop } from '../../desktop/bridge';
import { useLocalNode } from '../../desktop/useLocalNode';
import { HUB_PLACE_ID, type CanReleaseResult, type StorageRow } from '../../storage-control/model';
import { StorageControlError, useStorageControl } from '../../storage-control/useStorageControl';
import CleanupMode from './CleanupMode.vue';
import DevicePopover from './DevicePopover.vue';
import StoragePlacePopover from './StoragePlacePopover.vue';
import StorageHive from './StorageHive.vue';
import StorageTable from './StorageTable.vue';
import { dropRejectionText } from './labels';
import { hiveMode } from '../../storage-control/hiveLayout';
import type { DropVerdict } from '../../storage-control/dropRules';
import ThisComputerPanel from './ThisComputerPanel.vue';

const props = defineProps<{
  /** `<kind>:<id>` of the row to scroll to; falls back to `?focus=` of the route. */
  focus?: string | null;
}>();

const { t } = useI18n();
const toast = useToast();
const sc = useStorageControl();
const node = useLocalNode();
const route = (() => { try { return useRoute(); } catch { return null; } })();

const desktop = isDesktop();
const focusTarget = computed(() => {
  if (props.focus) return props.focus;
  const q = route?.query?.focus;
  return typeof q === 'string' && q ? q : null;
});

/**
 * «This computer» comes from the local node id, not from the hook's `isThisDevice`: the hook sets that only
 * for a service confirmed as own, but the ownership rules must hold exactly when it is not.
 */
const thisComputerId = computed(() => {
  if (!desktop) return null;
  const nodeId = node.nodeId.value ?? node.info.value?.node_id ?? null;
  if (nodeId && sc.places.value.some((p) => p.id === nodeId)) return nodeId;
  return sc.places.value.find((p) => p.isThisDevice)?.id ?? null;
});
/** Rows with nothing in them are not worth a line (the files in the disk root, when there are none). */
const visibleRows = computed(() => sc.rows.value.filter((r) => !(r.kind === 'root_files' && r.files === 0)));

const wantBytes = computed(() => {
  const id = thisComputerId.value;
  if (!id) return 0;
  return sc.rows.value.reduce((sum, r) => sum + (r.places[id]?.mode === 'full' ? r.bytes : 0), 0);
});
const previewBytes = ref(0);

/* ---------- popovers ---------- */
type Pop = { kind: 'cell'; rowId: string; placeId: string } | { kind: 'device'; placeId: string };
const pop = ref<Pop | null>(null);
const popStyle = ref<Record<string, string>>({});
const popEl = ref<HTMLElement | null>(null);
const table = ref<InstanceType<typeof StorageTable> | null>(null);
const hive = ref<InstanceType<typeof StorageHive> | null>(null);
/** Whichever view is on screen: both give the same buttons to anchor popovers and return focus to. */
const view = computed(() => (hive.value ?? table.value) as { cellButton: (r: string, p: string) => HTMLElement | null; deviceButton: (p: string) => HTMLElement | null } | null);

const popRow = computed<StorageRow | null>(() =>
  pop.value?.kind === 'cell' ? sc.rows.value.find((r) => r.id === (pop.value as { rowId: string }).rowId) ?? null : null);
const popPlace = computed(() => (pop.value ? sc.places.value.find((p) => p.id === pop.value!.placeId) ?? null : null));
const popLabel = computed(() => (popPlace.value?.name ?? ''));

function triggerFor(p: Pop): HTMLElement | null {
  return p.kind === 'cell' ? view.value?.cellButton(p.rowId, p.placeId) ?? null : view.value?.deviceButton(p.placeId) ?? null;
}
function place(trigger: HTMLElement | null) {
  const r = trigger?.getBoundingClientRect();
  if (!r) { popStyle.value = {}; return; }
  const w = 360;
  const left = Math.min(Math.max(12, r.left), Math.max(12, window.innerWidth - w - 12));
  const below = r.bottom + 6 + 320 < window.innerHeight;
  popStyle.value = below ? { left: `${left}px`, top: `${r.bottom + 6}px` } : { left: `${left}px`, bottom: `${window.innerHeight - r.top + 6}px` };
}
async function openPop(next: Pop) {
  if (pop.value && JSON.stringify(pop.value) === JSON.stringify(next)) { closePop(true); return; }
  previewBytes.value = 0;
  pop.value = next;
  await nextTick();
  place(triggerFor(next));
}
function closePop(restoreFocus: boolean) {
  const prev = pop.value;
  pop.value = null;
  previewBytes.value = 0;
  if (restoreFocus && prev) void nextTick(() => triggerFor(prev)?.focus());
}
function onPreview(bytes: number | null) {
  previewBytes.value = bytes ?? 0;
}
function onDocClick(e: MouseEvent) {
  if (!pop.value) return;
  const target = e.target as Element | null;
  if (target?.closest?.('[data-floating-popup], [data-cell-btn], [data-device-btn]')) return;
  closePop(false);
}
function onDocKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && pop.value && !confirm.value) {
    e.stopPropagation();
    closePop(true);
  }
}
function onViewportChange() {
  if (pop.value) closePop(false);
}
onMounted(() => {
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKey);
  window.addEventListener('resize', onViewportChange);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick);
  document.removeEventListener('keydown', onDocKey);
  window.removeEventListener('resize', onViewportChange);
});
// A row or place that disappeared on refresh closes its popover; a normal refresh leaves it (and focus) alone.
watch([popRow, popPlace], () => {
  if (pop.value?.kind === 'cell' && (!popRow.value || !popPlace.value)) closePop(false);
  if (pop.value?.kind === 'device' && !popPlace.value) closePop(false);
});

/* ---------- changing a mode ---------- */
const message = ref<string | null>(null);
interface Confirm {
  rowId: string;
  placeId: string;
  mode: DriveStorageMode;
  kind: 'warn' | 'unknown';
  offline: string[];
}
const confirm = ref<Confirm | null>(null);
const busy = ref(false);
const cancelBtn = ref<HTMLButtonElement | null>(null);

function rowTitle(row: StorageRow): string {
  return row.kind === 'root_files' ? t('cupRootFiles') : row.name;
}
function say(text: string) {
  message.value = text;
  toast.show(text, 'error', 6500, { key: 'storage-control' });
}

async function apply(rowId: string, placeId: string, mode: DriveStorageMode, confirmed: boolean) {
  if (busy.value) return;
  const p = sc.places.value.find((x) => x.id === placeId);
  // Nothing below «Хранится» is applied on this computer unless the service is confirmed as own.
  if (placeId === thisComputerId.value && mode !== 'full' && node.ownership.value !== 'own') {
    say(t('qcOptNotOwn'));
    return;
  }
  busy.value = true;
  message.value = null;
  try {
    const res = await sc.setMode(rowId, placeId, mode, confirmed ? { confirmed: true } : undefined);
    const row = sc.rows.value.find((r) => r.id === rowId);
    const state = mode === 'full' ? t('qcModeStored') : mode === 'on_demand' ? t('qcModeOnDemand') : t('qcModeHidden');
    toast.show(
      t('qcSaved').replace('{row}', row ? rowTitle(row) : '').replace('{place}', p?.name ?? '').replace('{state}', state),
      'success',
      6500,
      { key: 'storage-control', action: { label: t('qcUndo'), onClick: () => { void res.undo().catch((e: unknown) => handleError(e, rowId, placeId, mode)); } } },
    );
  } catch (err) {
    handleError(err, rowId, placeId, mode, confirmed);
  } finally {
    busy.value = false;
    // A drop that arrived while this change was in flight goes next.
    const next = queuedStore;
    queuedStore = null;
    if (next) void apply(next.rowId, next.placeId, 'full', false);
  }
}

function handleError(err: unknown, rowId: string, placeId: string, mode: DriveStorageMode, confirmed = true) {
  if (err instanceof StorageControlError) {
    const keys: Partial<Record<StorageControlError['code'], MessageKey>> = {
      last_copy: 'qcErrLast',
      changed_elsewhere: 'qcErrChanged',
      policy_unknown: 'qcErrPolicy',
      account_changed: 'qcErrAccount',
    };
    if (err.code === 'unknown_copies' && !confirmed) {
      confirm.value = { rowId, placeId, mode, kind: 'unknown', offline: [] };
      return;
    }
    if (err.code === 'changed_elsewhere') void sc.refresh();
    const key = keys[err.code];
    say(key ? t(key) : t('qcErrOther').replace('{msg}', err.message));
    return;
  }
  say(t('qcErrOther').replace('{msg}', err instanceof Error ? err.message : String(err)));
}

function onChoose(payload: { mode: DriveStorageMode; check: CanReleaseResult | null }) {
  const p = pop.value;
  if (!p || p.kind !== 'cell') return;
  const { rowId, placeId } = p;
  const { mode, check } = payload;
  const asks = Boolean(check && (check.ok === 'warn' || (check.ok === false && check.why === 'unknown')));
  // When a question follows, the focus must not go back to the cell under the dialog.
  closePop(!asks);
  if (check && check.ok === 'warn') {
    confirm.value = { rowId, placeId, mode, kind: 'warn', offline: check.offline };
    return;
  }
  if (check && check.ok === false && check.why === 'unknown') {
    confirm.value = { rowId, placeId, mode, kind: 'unknown', offline: [] };
    return;
  }
  void apply(rowId, placeId, mode, false);
}

function closeConfirm() {
  const c = confirm.value;
  confirm.value = null;
  if (c) void nextTick(() => view.value?.cellButton(c.rowId, c.placeId)?.focus());
}
function confirmGo() {
  const c = confirm.value;
  if (!c) return;
  confirm.value = null;
  // `warn` is asked here and sent plain; `unknown` is the confirmed path of the hook.
  void apply(c.rowId, c.placeId, c.mode, c.kind === 'unknown');
  void nextTick(() => view.value?.cellButton(c.rowId, c.placeId)?.focus());
}
watch(confirm, (c) => {
  if (c) void nextTick().then(() => nextTick()).then(() => cancelBtn.value?.focus());
});
const confirmText = computed(() => {
  const c = confirm.value;
  if (!c) return '';
  return c.kind === 'unknown' ? t('qcUnknownConfirm') : t('qcWarnOffline').replace('{names}', c.offline.join(', '));
});
const confirmRowPlace = computed(() => {
  const c = confirm.value;
  const row = c ? sc.rows.value.find((r) => r.id === c.rowId) : null;
  const p = c ? sc.places.value.find((x) => x.id === c.placeId) : null;
  return row && p ? t('qcPopTitle').replace('{row}', rowTitle(row)).replace('{place}', p.name) : '';
});

const narrowHint = ref(false);
const winWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1280);
function updateNarrow() {
  narrowHint.value = typeof window !== 'undefined' && window.innerWidth <= 640;
  winWidth.value = typeof window !== 'undefined' ? window.innerWidth : winWidth.value;
}

/* ---------- «Соты» / «Таблица» ---------- */
const VIEW_KEY = 'qspace.storageControl.view';
function readViewPref(): 'hive' | 'table' {
  try { return localStorage.getItem(VIEW_KEY) === 'hive' ? 'hive' : 'table'; } catch { return 'table'; }
}
const viewPref = ref<'hive' | 'table'>(readViewPref());
/** 2–7 places on a wide screen can show the hive; one place gets a card; the rest is the table only. */
const hiveKind = computed(() => hiveMode(sc.places.value.length, winWidth.value));
const activeView = computed<'hive' | 'table'>(() => (hiveKind.value === 'hive' && viewPref.value === 'hive' ? 'hive' : 'table'));
function setView(v: 'hive' | 'table') {
  viewPref.value = v;
  closePop(false);
  try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: the choice lives until reload */ }
}

/** A drop or a menu choice on the hive: «Хранится» there, by the same path as the table. */
function onStore(p: { rowId: string; placeId: string; from: string | null }) {
  closePop(false);
  if (busy.value) {
    // One change is already on its way: this one waits (one at most; a newer drop replaces an older one, and says so).
    if (queuedStore) say(droppedText(queuedStore));
    queuedStore = { rowId: p.rowId, placeId: p.placeId };
    return;
  }
  void apply(p.rowId, p.placeId, 'full', false);
}
let queuedStore: { rowId: string; placeId: string } | null = null;
function droppedText(q: { rowId: string; placeId: string }): string {
  const row = sc.rows.value.find((r) => r.id === q.rowId);
  const pl = sc.places.value.find((x) => x.id === q.placeId);
  return t('qcDropReplaced').replace('{row}', row ? rowTitle(row) : '').replace('{place}', pl?.name ?? '');
}
function onReject(p: { rowId: string; placeId: string; verdict: Extract<DropVerdict, { ok: false }> }) {
  const row = sc.rows.value.find((r) => r.id === p.rowId);
  say(dropRejectionText(p.verdict, row ? rowTitle(row) : '', t));
}
const freeBytes = computed(() => node.disk.value?.free ?? null);
onMounted(() => { updateNarrow(); window.addEventListener('resize', updateNarrow); });
onBeforeUnmount(() => window.removeEventListener('resize', updateNarrow));
</script>

<template>
  <div class="sc" data-storage-control>
    <CleanupMode v-if="desktop" part="bar" />

    <ThisComputerPanel v-if="desktop" :want-bytes="wantBytes" :preview-bytes="previewBytes" />

    <section class="map" aria-labelledby="sc-map-title">
      <h2 id="sc-map-title" class="map-h">{{ t('qcMapTitle') }}</h2>
      <div v-if="hiveKind === 'hive'" class="seg" role="group" :aria-label="t('qcViewLabel')" data-view-switch>
        <button type="button" data-view="hive" :aria-pressed="activeView === 'hive'" @click="setView('hive')">{{ t('qcViewHive') }}</button>
        <button type="button" data-view="table" :aria-pressed="activeView === 'table'" @click="setView('table')">{{ t('qcViewTable') }}</button>
      </div>
      <p class="hint" data-map-hint>{{ activeView === 'hive' ? t('qcHiveHint') : narrowHint ? t('qcMapHintNarrow') : t('qcMapHint') }}</p>

      <p v-if="message" class="msg" role="status" data-sc-message>{{ message }}</p>

      <div v-if="sc.loading.value && !sc.rows.value.length" class="state" data-sc-loading>{{ t('qcMapLoading') }}</div>
      <div v-else-if="sc.error.value && !sc.rows.value.length" class="state err" data-sc-error>
        {{ t('qcMapError') }}: {{ sc.error.value }}
        <button type="button" class="btn" @click="sc.refresh()">{{ t('tryAgainNote') }}</button>
      </div>
      <div v-else-if="!visibleRows.length" class="state" data-sc-empty>{{ t('qcMapEmpty') }}</div>
      <StorageHive
        v-else-if="activeView === 'hive'"
        ref="hive"
        :rows="visibleRows"
        :places="sc.places.value"
        :quota="sc.quota.value"
        :this-id="thisComputerId"
        :ownership="node.ownership.value"
        :free-bytes="freeBytes"
        @store="onStore"
        @reject="onReject"
        @cell="openPop({ kind: 'cell', rowId: $event.rowId, placeId: $event.placeId })"
        @device="openPop({ kind: 'device', placeId: $event.placeId })"
      />
      <template v-else>
      <StorageHive
        v-if="hiveKind === 'single'"
        :rows="visibleRows"
        :places="sc.places.value"
        :quota="sc.quota.value"
        :this-id="thisComputerId"
        :ownership="node.ownership.value"
        :free-bytes="freeBytes"
      />
      <StorageTable
        ref="table"
        :rows="visibleRows"
        :this-id="thisComputerId"
        :places="sc.places.value"
        :quota="sc.quota.value"
        :focus-target="focusTarget"
        @cell="openPop({ kind: 'cell', rowId: $event.rowId, placeId: $event.placeId })"
        @device="openPop({ kind: 'device', placeId: $event.placeId })"
      />
      </template>

      <p class="keep" data-map-keep>{{ t('qcMapKeep') }}</p>
    </section>

    <div
      v-if="pop && popPlace && (pop.kind === 'device' || popRow)"
      ref="popEl"
      class="fp"
      role="dialog"
      :aria-label="popLabel"
      data-floating-popup
      data-sc-popover
      :style="popStyle"
    >
      <DevicePopover v-if="pop.kind === 'device'" :place="popPlace" :quota="sc.quota.value" />
      <StoragePlacePopover
        v-else-if="popRow && popPlace.id !== HUB_PLACE_ID"
        :row="popRow"
        :place="popPlace"
        :free-bytes="thisComputerId === popPlace.id ? (node.disk.value?.free ?? null) : null"
        :ownership="node.ownership.value"
        :is-this-computer="thisComputerId === popPlace.id"
        @choose="onChoose"
        @preview="onPreview"
      />
    </div>

    <UiModal v-if="confirm" :label="t('qcWarnTitle')" @close="closeConfirm">
      <div class="dlg" data-sc-confirm :data-confirm-kind="confirm.kind">
        <h2 class="dlg-h">{{ t('qcWarnTitle') }}</h2>
        <p class="dlg-s">{{ confirmRowPlace }}</p>
        <p class="dlg-t" data-sc-confirm-text>{{ confirmText }}</p>
        <div class="dlg-a">
          <button ref="cancelBtn" type="button" class="btn" data-sc-confirm-cancel @click="closeConfirm">{{ t('qcConfirmCancel') }}</button>
          <button type="button" class="btn danger" data-sc-confirm-go @click="confirmGo">{{ t('qcConfirmGo') }}</button>
        </div>
      </div>
    </UiModal>
  </div>
</template>

<style scoped>
.sc { display: flex; flex-direction: column; gap: 20px; min-width: 0; max-width: 100%; }
.map { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.map-h { margin: 0; font-size: 16px; font-weight: 600; }
.hint, .keep { margin: 0; font-size: 13px; color: var(--ui-text-muted); line-height: 1.45; }
.seg { display: inline-flex; align-self: flex-start; padding: 3px; border-radius: 11px; background: var(--ui-glass-btn-bg); box-shadow: inset 0 0 0 1px var(--ui-border); }
.seg button { min-height: 36px; padding: 0 14px; border: 0; border-radius: 8px; background: none; font: inherit; font-size: 14px; font-weight: 600; color: var(--ui-text-secondary, var(--ui-text-muted)); cursor: pointer; }
.seg button[aria-pressed='true'] { background: var(--ui-glass-accent-bg); color: var(--ui-text); }
.seg button:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.msg { margin: 0; font-size: 13.5px; color: var(--ui-danger-foreground); }
.state { padding: 20px; text-align: center; color: var(--ui-text-muted); font-size: 14px; }
.state.err { color: var(--ui-danger-foreground); }
.btn { min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.danger { border-color: var(--ui-danger); color: var(--ui-danger-foreground); }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.fp { position: fixed; z-index: var(--z-popover, 600); border-radius: var(--radius-md, 12px); border: 1px solid var(--ui-border); background: var(--ui-surface-elevated, var(--ui-surface-subtle)); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.3); color: var(--ui-text); max-height: 80vh; overflow: auto; }
.dlg { display: flex; flex-direction: column; gap: 10px; padding: 20px; max-width: 440px; }
.dlg-h { margin: 0; font-size: 18px; }
.dlg-s { margin: 0; font-size: 13px; color: var(--ui-text-muted); }
.dlg-t { margin: 0; font-size: 14.5px; line-height: 1.5; }
.dlg-a { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
@media (max-width: 760px) {
  .fp { left: 0 !important; right: 0; top: auto !important; bottom: 0 !important; border-radius: 16px 16px 0 0; }
}
</style>
