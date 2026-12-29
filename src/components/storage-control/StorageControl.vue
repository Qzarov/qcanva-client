<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, reactive } from 'vue';
import { useRoute } from 'vue-router';
import ReleaseConfirm from './ReleaseConfirm.vue';
import { driveApi, type DriveHubRulePreview, type DriveHubRuleMode, type DriveStorageMode } from '../../api/drive';
import type { MessageKey } from '../../composables/useI18n';
import { useI18n } from '../../composables/useI18n';
import { useToast } from '../../composables/useToast';
import { isDesktop } from '../../desktop/bridge';
import { useLocalNode } from '../../desktop/useLocalNode';
import { HUB_PLACE_ID, fullBytes, nestedDiffers, type CanReleaseResult, type StorageRow } from '../../storage-control/model';
import { useStorageControl } from '../../storage-control/useStorageControl';
import { modeErrorText } from '../../storage-control/releaseDecision';
import { changeMode, checkChange, refusalText, type ChangeResult } from '../../storage-control/changeMode';
import CleanupMode from './CleanupMode.vue';
import DevicePopover from './DevicePopover.vue';
import StoragePlacePopover from './StoragePlacePopover.vue';
import HubRuleSwitch from './HubRuleSwitch.vue';
import MoveDialog from './MoveDialog.vue';
import FreeUpDialog from './FreeUpDialog.vue';
import { canOfferFreeUp, previewStale, previewStamp } from '../../storage-control/freeUpModel';
import MoveProgress from './MoveProgress.vue';
import { useMoves } from '../../storage-control/useMoves';
import { ApiError } from '../../api/client';
import { moveCancelError, moveFlagOff, moveOutcomeUnknown, movePlace, movePlaceId, moveStartError, movingInTree } from '../../storage-control/moveUi';
import { devicesWithoutProof, hubRuleErrorKey } from '../../storage-control/hubRuleUi';
import StorageHive from './StorageHive.vue';
import StorageTable from './StorageTable.vue';
import { dropRejectionText } from './labels';
import type { Move } from '../../storage-control/useMoves';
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
  return fullBytes(sc.rows.value, id);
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
/** A popover grows (a switch turned on, a preview arrived): it is moved so that its last button stays in the window. */
function fit() {
  const el = popEl.value;
  const h = el?.offsetHeight ?? 0;
  const { left, top, bottom } = popStyle.value;
  if (!el || !h || !left) return;
  const at = top !== undefined ? parseFloat(top) : window.innerHeight - parseFloat(bottom ?? '0') - h;
  if (at >= 12 && at + h <= window.innerHeight - 12) return;
  popStyle.value = { left, top: `${Math.max(12, window.innerHeight - 12 - h)}px`, maxHeight: `${window.innerHeight - 24}px` };
}
let popSize: ResizeObserver | null = null;
function watchPopSize() {
  popSize?.disconnect();
  popSize = null;
  if (typeof ResizeObserver === 'undefined' || !popEl.value) return;
  popSize = new ResizeObserver(() => fit());
  popSize.observe(popEl.value);
}
async function openPop(next: Pop) {
  if (pop.value && JSON.stringify(pop.value) === JSON.stringify(next)) { closePop(true); return; }
  previewBytes.value = 0;
  resetHub();
  pop.value = next;
  await nextTick();
  place(triggerFor(next));
  await nextTick();
  fit();
  watchPopSize();
}
function closePop(restoreFocus: boolean) {
  const prev = pop.value;
  pop.value = null;
  popSize?.disconnect();
  previewBytes.value = 0;
  resetHub();
  if (restoreFocus && prev) void nextTick(() => triggerFor(prev)?.focus());
}
function onPreview(bytes: number | null) {
  previewBytes.value = bytes ?? 0;
}
function onDocClick(e: MouseEvent) {
  if (!pop.value) return;
  // The dialog of a move is above the popover: its clicks (cancel, the backdrop) must not take the menu item away.
  // By target, not by `moveDraft`: the dialog's own handler has already cleared it when the click gets here.
  const target = e.target as Element | null;
  if (target?.closest?.('[data-floating-popup], [data-cell-btn], [data-device-btn], [data-hub-confirm], .ui-modal-backdrop')) return;
  closePop(false);
}
function onDocKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && pop.value && !confirm.value && !moveDraft.value && !freeDraft.value) {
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

/* ---------- «Не хранить на Q Hub» ---------- */
/** Without `features.rules` (an older hub, or the flag off) there is no switch and nothing else changes. */
const hubRulesOn = computed(() => sc.features?.value.rules === true);
const hubPreview = ref<DriveHubRulePreview | null>(null);
const hubBusy = ref(false);
const hubError = ref<MessageKey | null>(null);
let hubSeq = 0;
function resetHub() {
  hubSeq += 1;
  hubPreview.value = null;
  hubBusy.value = false;
  hubError.value = null;
}
const hubSwitchRow = computed(() => (hubRulesOn.value && popRow.value?.kind === 'folder' && popPlace.value?.id === HUB_PLACE_ID ? popRow.value : null));
const oldDevices = computed(() => devicesWithoutProof(sc.places.value));
const folderIdOf = (row: StorageRow): string => row.id.replace(/^folder:/, '');

async function onHubPreview(p: { mode: DriveHubRuleMode; allowSingleCopy: boolean }) {
  const row = hubSwitchRow.value;
  if (!row) return;
  const seq = ++hubSeq;
  hubPreview.value = null;
  hubError.value = null;
  hubBusy.value = true;
  try {
    const res = await driveApi.previewHubRule(folderIdOf(row), p);
    if (seq === hubSeq) hubPreview.value = res;
  } catch (err) {
    if (seq === hubSeq) {
      const key = hubRuleErrorKey(err);
      hubError.value = key === 'qcHubErrGeneric' ? 'qcHubPreviewFailed' : key;
    }
  } finally {
    if (seq === hubSeq) hubBusy.value = false;
  }
}
async function onHubApply(p: { mode: DriveHubRuleMode; allowSingleCopy: boolean }) {
  const row = hubSwitchRow.value;
  if (!row) return;
  const seq = ++hubSeq;
  hubError.value = null;
  hubBusy.value = true;
  try {
    await driveApi.putHubRule(folderIdOf(row), p.mode === 'keep' ? { mode: 'keep' } : p);
    await sc.refresh();
    if (seq !== hubSeq) return;
    toast.show(t(p.mode === 'keep' ? 'qcHubConfirmKeepTitle' : 'qcHubOff') + ': ' + rowTitle(row), 'success', 6500, { key: 'storage-control' });
    closePop(true);
  } catch (err) {
    if (seq === hubSeq) hubError.value = hubRuleErrorKey(err);
  } finally {
    if (seq === hubSeq) hubBusy.value = false;
  }
}

/* ---------- «Перенести…» ---------- */
const moveOn = computed(() => sc.features?.value.move === true);
const moves = useMoves({ enabled: moveOn, onFinished: () => { void sc.refresh(); } });
/** The hub answered `prerequisite_flag_off`: no menu item (all of it, or only Q Hub as a source). */
const moveOff = ref<'drop' | 'all' | null>(null);
const movingRows = computed<ReadonlySet<string>>(() => new Set(moves.active.value.flatMap((m) => (m.folderId ? [`folder:${m.folderId}`] : []))));

function canMoveFrom(row: StorageRow | null, placeId: string): boolean {
  if (!row || row.kind !== 'folder' || !moveOn.value || moveOff.value === 'all') return false;
  if (placeId === HUB_PLACE_ID && (!hubRulesOn.value || sc.features?.value.drop !== true || moveOff.value === 'drop')) return false;
  const cell = row.places[placeId];
  const holds = !!cell && (cell.haveFiles === null ? cell.mode === 'full' : cell.haveFiles > 0);
  return holds && !movingInTree(sc.rows.value, row, movingRows.value);
}

/** One open dialog. An answer of the hub changes only the draft it was sent from. */
interface MoveDraft { rowId: string; fromId: string; busy: boolean; error: string | null }
const moveDraft = ref<MoveDraft | null>(null);
const moveRow = computed(() => sc.rows.value.find((r) => r.id === moveDraft.value?.rowId) ?? null);
/** A signed-out device is not a place but is still listed; one that is in no list was removed. */
const placeName = (id: string): string => sc.places.value.find((p) => p.id === id)?.name
  ?? sc.deviceName?.(id)
  ?? t(sc.loading.value ? 'qcMoveUnknownDevice' : 'qcMoveRemovedDevice');
const moveTargets = computed(() => sc.places.value
  .filter((p) => p.id !== moveDraft.value?.fromId && (p.id !== HUB_PLACE_ID || hubRulesOn.value))
  .map((p) => ({
    id: p.id,
    name: p.name,
    online: p.id === HUB_PLACE_ID || p.online,
    freeBytes: p.id === thisComputerId.value ? node.disk.value?.free ?? null : null,
  })));

/** What the source holds now decides whether the dialog may promise that it is freed. */
const sourceKeeps = computed<'full' | 'on_demand' | 'mixed'>(() => {
  const d = moveDraft.value;
  const row = moveRow.value;
  if (!d || !row) return 'mixed';
  // Q Hub holds the whole folder and downloads nothing on demand.
  if (d.fromId === HUB_PLACE_ID) return 'full';
  if (nestedDiffers(sc.rows.value, row)) return 'mixed';
  const cell = row.places[d.fromId];
  if (!cell?.known || cell.hasExcludedNested || (cell.mode !== 'full' && cell.mode !== 'on_demand')) return 'mixed';
  return cell.mode;
});

function openMove() {
  const p = pop.value;
  if (!p || p.kind !== 'cell') return;
  openMoveFrom(p);
}
function openMoveFrom(p: { rowId: string; placeId: string }) {
  moveDraft.value = { rowId: p.rowId, fromId: p.placeId, busy: false, error: null };
}
/** Back to the menu item; when the popover is gone, to the cell that opened it. */
function closeMove() {
  const d = moveDraft.value;
  moveDraft.value = null;
  if (!d) return;
  void nextTick(() => (popEl.value?.querySelector<HTMLElement>('[data-move]') ?? view.value?.cellButton(d.rowId, d.fromId))?.focus());
}
watch(moveRow, (row) => { if (moveDraft.value && !row) moveDraft.value = null; });
/** The dialog and its popover are done: the menu item is gone or stale, the focus goes to the cell. */
function leaveMove(d: MoveDraft) {
  moveDraft.value = null;
  closePop(false);
  void nextTick(() => view.value?.cellButton(d.rowId, d.fromId)?.focus());
}
async function onMoveGo(p: { to: string; allowSingleCopy: boolean }) {
  const d = moveDraft.value;
  const row = moveRow.value;
  if (!d || !row || d.busy) return;
  const folder = rowTitle(row);
  d.busy = true;
  d.error = null;
  try {
    const started = await moves.start({ folderId: folderIdOf(row), from: movePlace(d.fromId), to: movePlace(p.to), ...(p.allowSingleCopy ? { allowSingleCopy: true } : {}) });
    acted.add(started.id);
    if (moveDraft.value === d) leaveMove(d);
    void sc.refresh();
  } catch (err) {
    const mine = moveDraft.value === d;
    const off = moveFlagOff(err);
    if (off) {
      moveOff.value = off;
      say(t(off === 'drop' ? 'qcMoveOffHub' : 'qcMoveOff'));
      if (mine) closeMove();
      return;
    }
    if (moveOutcomeUnknown(err)) {
      say(t('qcMoveUnknown').replace('{row}', folder));
      if (mine) leaveMove(d);
    } else if (mine) {
      d.error = moveStartError(err, t);
    } else {
      say(`«${folder}»: ${moveStartError(err, t)}`);
    }
    void moves.reread();
  } finally {
    d.busy = false;
  }
}

const moveCards = computed(() => [...moves.active.value, ...moves.finished.value].map((move) => ({
  move,
  folder: sc.rows.value.find((r) => r.id === `folder:${move.folderId}`)?.name ?? '',
  from: placeName(movePlaceId(move.from)),
  to: placeName(movePlaceId(move.to)),
})));
/* The cards must not push the map away: ended moves and quiet ones beyond three are behind a button. */
const QUIET_CARDS = 3;
const showAllMoves = ref(false);
/** Moves the person has started or cancelled on this screen: their outcome stays in sight. */
const acted = reactive(new Set<string>());
/** Waits for the person or has failed: never folded away. */
const needsPerson = (m: Move) => m.state === 'failed' || !!m.blockedBy || (m.stuckFiles ?? 0) > 0 || (m.lostFiles ?? 0) > 0
  // Done, yet the space was not freed: the person has to know.
  || (m.state === 'done' && (m.leftOnSourceFiles ?? 0) > 0);
const cardGroups = computed(() => {
  const front: typeof moveCards.value = [];
  const folded: typeof moveCards.value = [];
  let quiet = 0;
  for (const c of moveCards.value) {
    const m = c.move;
    const over = m.state === 'done' || m.state === 'cancelled';
    const keep = acted.has(m.id) || needsPerson(m) || (!over && (quiet += 1) <= QUIET_CARDS);
    (keep ? front : folded).push(c);
  }
  return { front, folded };
});
const cardsShown = computed(() => (showAllMoves.value ? [...cardGroups.value.front, ...cardGroups.value.folded] : cardGroups.value.front));
/** Moves whose cancel is on its way: one does not hold back another. */
const cancelling = reactive(new Set<string>());
/** The move and the text of a cancel that got no answer. */
let unsure: { id: string; text: string } | null = null;
const stopped = (id: string) => moves.finished.value.some((m) => m.id === id && m.state === 'cancelled');
watch(moves.finished, () => {
  // The move has ended, one way or another: «not known whether it stopped» is no longer true.
  const ended = unsure && moves.finished.value.some((m) => m.id === unsure!.id);
  if (ended && message.value === unsure!.text) message.value = null;
});
async function onMoveCancel(id: string) {
  if (cancelling.has(id)) return;
  cancelling.add(id);
  acted.add(id);
  try {
    await moves.cancel(id);
    focusAfterCard(id);
  } catch (err) {
    // The hub's list already shows it cancelled: nothing failed.
    if (stopped(id)) { focusAfterCard(id); return; }
    const text = moveCancelError(err, t);
    unsure = { id, text };
    say(text);
  } finally {
    cancelling.delete(id);
  }
}

/** The pressed button of a card is gone: focus the card's next button, another card's, or the map title. */
function focusAfterCard(id: string) {
  void nextTick(() => {
    const root = document.querySelector('[data-storage-control]');
    (root?.querySelector<HTMLElement>(`[data-move-progress="${id}"] button`)
      ?? root?.querySelector<HTMLElement>('[data-move-progress] button')
      ?? root?.querySelector<HTMLElement>('#sc-map-title'))?.focus();
  });
}
function onMoveDismiss(id: string) {
  moves.dismiss(id);
  focusAfterCard(id);
}

/* ---------- changing a mode ---------- */
const message = ref<string | null>(null);
interface Confirm {
  rowId: string;
  placeId: string;
  mode: DriveStorageMode | null;
  kind: 'warn' | 'unknown';
  offline: string[];
  /** Set for the undo of a change and for freeing space: «yes» runs it instead of applying `mode`. */
  onYes?: () => void;
  /** Runs when the question is answered «no». */
  onNo?: () => void;
}
const confirm = ref<Confirm | null>(null);
const busy = ref(false);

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
    const res = await changeMode(sc, rowId, placeId, mode, { confirmed });
    if (!res.ok) {
      showAnswer(res, rowId, placeId, mode);
      return;
    }
    const row = sc.rows.value.find((r) => r.id === rowId);
    const state = mode === 'full' ? t('qcModeStored') : mode === 'on_demand' ? t('qcModeOnDemand') : t('qcModeHidden');
    toast.show(
      t('qcSaved').replace('{row}', row ? rowTitle(row) : '').replace('{place}', p?.name ?? '').replace('{state}', state),
      'success',
      6500,
      { key: 'storage-control', action: { label: t('qcUndo'), onClick: () => { void undoChange(res, rowId, placeId); } } },
    );
  } catch (err) {
    say(modeErrorText(err, t));
  } finally {
    endChange();
  }
}
/** A drop that arrived while a change was in flight goes next. */
function endChange() {
  busy.value = false;
  const next = queuedStore;
  queuedStore = null;
  if (next) void apply(next.rowId, next.placeId, 'full', false);
}

/* ---------- «Освободить место» ---------- */
const CHANGE_TIMEOUT_MS = 15_000;
/** One open dialog. A late answer changes only the draft it was sent from. */
interface FreeDraft { rowId: string; placeId: string; busy: boolean; error: string | null; stale: boolean }
const freeDraft = ref<FreeDraft | null>(null);
const freeRow = computed(() => sc.rows.value.find((r) => r.id === freeDraft.value?.rowId) ?? null);
const freeStamp = computed(() => (freeRow.value ? previewStamp(freeRow.value) : ''));
const freeOnHub = computed(() => {
  const row = freeRow.value;
  const hub = row?.places[HUB_PLACE_ID];
  return !!row && !!hub && hub.known && row.files > 0 && hub.haveFiles !== null && hub.haveFiles >= row.files && hub.state === 'stored';
});

function canFreeFrom(row: StorageRow | null, placeId: string): boolean {
  if (!row || !hubRulesOn.value || !canOfferFreeUp(row, placeId)) return false;
  // Nothing below «Хранится» on this computer unless its service is confirmed as own.
  return placeId !== thisComputerId.value || node.ownership.value === 'own';
}
function openFree() {
  const p = pop.value;
  if (!p || p.kind !== 'cell') return;
  freeDraft.value = { rowId: p.rowId, placeId: p.placeId, busy: false, error: null, stale: false };
}
function closeFree() {
  const d = freeDraft.value;
  freeDraft.value = null;
  if (!d) return;
  void nextTick(() => (popEl.value?.querySelector<HTMLElement>('[data-free]') ?? view.value?.cellButton(d.rowId, d.placeId))?.focus());
}
function leaveFree(d: FreeDraft) {
  freeDraft.value = null;
  closePop(false);
  void nextTick(() => view.value?.cellButton(d.rowId, d.placeId)?.focus());
}
function moveFromFree() {
  const d = freeDraft.value;
  if (!d) return;
  freeDraft.value = null;
  openMoveFrom(d);
}
watch([freeRow, () => sc.places.value], () => {
  const d = freeDraft.value;
  if (d && (!freeRow.value || !sc.places.value.some((p) => p.id === d.placeId))) freeDraft.value = null;
});

const isOnline = (placeId: string): boolean => sc.places.value.some((p) => p.id === placeId && p.online);

/** Freeing is the usual change to «По запросу», with the same questions; the dialog stays until it is answered. */
async function onFree(taken: { at: number; stamp: string }, confirmed = false): Promise<void> {
  const d = freeDraft.value;
  const row = freeRow.value;
  if (!d || !row || d.busy) return;
  if (busy.value || !canFreeFrom(row, d.placeId)) {
    d.error = t('qcFreeErr');
    return;
  }
  const folder = rowTitle(row);
  const place = placeName(d.placeId);
  d.busy = true;
  d.error = null;
  busy.value = true;
  message.value = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const sent = changeMode(sc, d.rowId, d.placeId, 'on_demand', { confirmed });
  try {
    const res = await Promise.race([
      sent,
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), CHANGE_TIMEOUT_MS); }),
    ]);
    const mine = freeDraft.value === d;
    if (res === null) {
      timedOut = true;
      say(t('qcFreeTimeout').replace('{row}', folder));
      if (mine) leaveFree(d);
      void sc.refresh();
    } else if (res.ok) {
      toast.show(
        t(isOnline(d.placeId) ? 'qcFreeStarted' : 'qcFreeStartedOffline').replace('{row}', folder).replace('{place}', place),
        'success',
        6500,
        { key: 'storage-control', action: { label: t('qcUndo'), onClick: () => { void undoChange(res, d.rowId, d.placeId); } } },
      );
      if (mine) leaveFree(d);
    } else if ('ask' in res) {
      if (!mine) return;
      confirm.value = {
        rowId: d.rowId,
        placeId: d.placeId,
        mode: null,
        kind: res.ask,
        offline: res.offline,
        onNo: () => { if (freeDraft.value === d) freeDraft.value = null; },
        onYes: () => {
          const now = freeRow.value;
          if (freeDraft.value !== d || !now) return;
          // The question took its time: an outdated estimate is shown anew instead of being acted on.
          if (previewStale(taken, previewStamp(now), Date.now())) d.stale = true;
          else void onFree(taken, true);
        },
      };
    } else {
      if ('error' in res && res.error.code === 'changed_elsewhere') void sc.refresh();
      const text = 'refuse' in res ? refusalText(res.refuse, t, onlyYandexLeft(d.rowId, d.placeId)) : modeErrorText(res.error, t);
      if (mine) d.error = text;
      else say(`«${folder}»: ${text}`);
    }
  } catch (err) {
    // Not a storage-control error: its message may be a raw code. When the change may still land (no answer,
    // 5xx, 408, 429), never say it failed: the same words as after the timeout, and the map is read again.
    if (moveOutcomeUnknown(err) || (err instanceof ApiError && (err.status === 408 || err.status === 429))) {
      say(t('qcFreeTimeout').replace('{row}', folder));
      if (freeDraft.value === d) leaveFree(d);
      void sc.refresh();
    } else if (freeDraft.value === d) d.error = t('qcFreeErr');
    else say(t('qcFreeErr'));
  } finally {
    clearTimeout(timer);
    d.busy = false;
    // A late outcome after the timeout is read from the map.
    if (timedOut) void sent.catch(() => {}).finally(() => { void sc.refresh(); });
    endChange();
  }
}

/** Undo goes through the same questions as any release; the confirmation then undoes with the person's «yes». */
async function undoChange(res: Extract<ChangeResult, { ok: true }>, rowId: string, placeId: string, confirmed = false): Promise<void> {
  if (!res.undo) return;
  try {
    const back = await res.undo({ confirmed });
    if (back.ok) return;
    showAnswer(back, rowId, placeId, null, () => { void undoChange(res, rowId, placeId, true); });
  } catch (err) {
    say(modeErrorText(err, t));
  }
}

/** The copy is «the only one» just by Yandex Disk files: the refusal must not say so. */
function onlyYandexLeft(rowId: string, placeId: string): boolean {
  return sc.rows.value.find((r) => r.id === rowId)?.places[placeId]?.onlyHereYandex === true;
}

/** The answer of `changeMode` that is not a success: a question, a refusal or an error. */
function showAnswer(
  res: Exclude<ChangeResult, { ok: true }>,
  rowId: string,
  placeId: string,
  mode: DriveStorageMode | null,
  onYes?: () => void,
) {
  if ('ask' in res) {
    confirm.value = { rowId, placeId, mode, kind: res.ask, offline: res.offline, onYes };
    return;
  }
  if ('refuse' in res) {
    say(refusalText(res.refuse, t, onlyYandexLeft(rowId, placeId)));
    return;
  }
  if (res.error.code === 'changed_elsewhere') void sc.refresh();
  say(modeErrorText(res.error, t));
}

function onChoose(payload: { mode: DriveStorageMode; check: CanReleaseResult | null }) {
  const p = pop.value;
  if (!p || p.kind !== 'cell') return;
  const { rowId, placeId } = p;
  const { mode } = payload;
  const row = sc.rows.value.find((r) => r.id === rowId);
  const verdict = row ? checkChange(row, placeId, mode) : null;
  const asks = Boolean(verdict && !verdict.go && 'ask' in verdict);
  // When a question follows, the focus must not go back to the cell under the dialog.
  closePop(!asks);
  void apply(rowId, placeId, mode, false);
}

function closeConfirm() {
  const c = confirm.value;
  confirm.value = null;
  c?.onNo?.();
  if (c) void nextTick(() => view.value?.cellButton(c.rowId, c.placeId)?.focus());
}
function confirmGo() {
  const c = confirm.value;
  if (!c) return;
  confirm.value = null;
  if (c.onYes) c.onYes();
  else if (c.mode) void apply(c.rowId, c.placeId, c.mode, true);
  void nextTick(() => view.value?.cellButton(c.rowId, c.placeId)?.focus());
}
const confirmRowPlace = computed(() => {
  const c = confirm.value;
  const row = c ? sc.rows.value.find((r) => r.id === c.rowId) : null;
  const p = c ? sc.places.value.find((x) => x.id === c.placeId) : null;
  if (!row || !p) return '';
  const title = t('qcPopTitle').replace('{row}', rowTitle(row)).replace('{place}', p.name);
  return nestedDiffers(sc.rows.value, row) ? `${title}. ${t('qcNestedDiffer')}` : title;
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
  // With the switch, «cannot be changed from here» would be untrue: only dragging does not change it.
  if (p.verdict.why === 'read_only' && hubRulesOn.value) say(t('qcDropReadOnlyRules'));
  else say(dropRejectionText(p.verdict, row ? rowTitle(row) : '', t));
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
      <h2 id="sc-map-title" class="map-h" tabindex="-1">{{ t('qcMapTitle') }}</h2>
      <div v-if="hiveKind === 'hive'" class="seg" role="group" :aria-label="t('qcViewLabel')" data-view-switch>
        <button type="button" data-view="hive" :aria-pressed="activeView === 'hive'" @click="setView('hive')">{{ t('qcViewHive') }}</button>
        <button type="button" data-view="table" :aria-pressed="activeView === 'table'" @click="setView('table')">{{ t('qcViewTable') }}</button>
      </div>
      <p class="hint" data-map-hint>{{ activeView === 'hive' ? t('qcHiveHint') : narrowHint ? t('qcMapHintNarrow') : t('qcMapHint') }}</p>

      <p v-if="message" class="msg" role="status" data-sc-message>{{ message }}</p>

      <MoveProgress
        v-for="c in cardsShown"
        :key="c.move.id"
        :move="c.move"
        :folder="c.folder"
        :from="c.from"
        :to="c.to"
        :busy="cancelling.has(c.move.id)"
        :drop="sc.features?.value.drop === true"
        @cancel="onMoveCancel(c.move.id)"
        @dismiss="onMoveDismiss(c.move.id)"
      />
      <button
        v-if="cardGroups.folded.length"
        type="button"
        class="btn moves-more"
        :aria-expanded="showAllMoves"
        data-moves-more
        @click="showAllMoves = !showAllMoves"
      >{{ showAllMoves ? t('qcMovesLess') : t('qcMovesMore').replace('{n}', String(cardGroups.folded.length)) }}</button>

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
        :hub-rules="hubRulesOn"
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
        :hub-rules="hubRulesOn"
        :moving="movingRows"
        @cell="openPop({ kind: 'cell', rowId: $event.rowId, placeId: $event.placeId })"
        @device="openPop({ kind: 'device', placeId: $event.placeId })"
      />
      </template>

      <p v-if="sc.foldersTruncated?.value" class="hint" data-map-truncated>{{ t('qcMapTruncated') }}</p>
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
      <DevicePopover v-if="pop.kind === 'device'" :hub-rules="hubRulesOn" :place="popPlace" :places="sc.places.value" :quota="sc.quota.value" />
      <template v-else-if="hubSwitchRow">
      <HubRuleSwitch
        :drop="sc.features?.value.drop === true"
        :row="hubSwitchRow"
        :rule="hubSwitchRow.hubRule ?? null"
        :preview="hubPreview"
        :busy="hubBusy"
        :error-key="hubError"
        :old-devices="oldDevices"
        @preview="onHubPreview"
        @apply="onHubApply"
      />
      <div v-if="canMoveFrom(hubSwitchRow, HUB_PLACE_ID)" class="mv-row">
        <button type="button" class="btn" aria-haspopup="dialog" data-move @click="openMove">{{ t('qcMoveItem') }}</button>
      </div>
      </template>
      <StoragePlacePopover
        v-else-if="popRow && popPlace.id !== HUB_PLACE_ID"
        :row="popRow"
        :place="popPlace"
        :free-bytes="thisComputerId === popPlace.id ? (node.disk.value?.free ?? null) : null"
        :ownership="node.ownership.value"
        :is-this-computer="thisComputerId === popPlace.id"
        :nested-differs="nestedDiffers(sc.rows.value, popRow)"
        :can-move="canMoveFrom(popRow, popPlace.id)"
        :can-free="canFreeFrom(popRow, popPlace.id)"
        @free="openFree"
        @choose="onChoose"
        @preview="onPreview"
        @move="openMove"
      />
    </div>

    <MoveDialog
      v-if="moveDraft && moveRow"
      :folder="rowTitle(moveRow)"
      :files="moveRow.files"
      :bytes="moveRow.bytes"
      :from="{ id: moveDraft.fromId, name: placeName(moveDraft.fromId) }"
      :targets="moveTargets"
      :busy="moveDraft.busy"
      :error="moveDraft.error"
      :source-keeps="sourceKeeps"
      @cancel="closeMove"
      @go="onMoveGo"
    />

    <!-- Gives way to a question about copies and comes back with the draft it had. -->
    <FreeUpDialog
      v-if="freeDraft && freeRow && !confirm"
      :node-id="freeDraft.placeId"
      :folder-id="folderIdOf(freeRow)"
      :folder="rowTitle(freeRow)"
      :place-name="placeName(freeDraft.placeId)"
      :is-this-computer="thisComputerId === freeDraft.placeId"
      :online="isOnline(freeDraft.placeId)"
      :fully-on-hub="freeOnHub"
      :nested-differs="nestedDiffers(sc.rows.value, freeRow)"
      :stamp="freeStamp"
      :can-move="canMoveFrom(freeRow, freeDraft.placeId)"
      :busy="freeDraft.busy"
      :error="freeDraft.error"
      :stale="freeDraft.stale"
      @cancel="closeFree"
      @free="onFree"
      @move="moveFromFree"
    />

    <ReleaseConfirm
      v-if="confirm"
      :kind="confirm.kind"
      :offline="confirm.offline"
      :subtitle="confirmRowPlace"
      @cancel="closeConfirm"
      @go="confirmGo"
    />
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
.mv-row { display: flex; padding: 0 12px 12px; }
.moves-more { align-self: flex-start; }
.state { padding: 20px; text-align: center; color: var(--ui-text-muted); font-size: 14px; }
.state.err { color: var(--ui-danger-foreground); }
.btn { min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.danger { border-color: var(--ui-danger); color: var(--ui-danger-foreground); }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.fp { position: fixed; z-index: var(--z-popover, 600); border-radius: var(--radius-md, 12px); border: 1px solid var(--ui-border); background: var(--ui-surface-elevated, var(--ui-surface-subtle)); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.3); color: var(--ui-text); max-height: 80vh; overflow: auto; }
@media (max-width: 760px) {
  .fp { left: 0 !important; right: 0; top: auto !important; bottom: 0 !important; border-radius: 16px 16px 0 0; }
}
</style>
