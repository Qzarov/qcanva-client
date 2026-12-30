<script lang="ts">
const DRAG_FLAT_ATTR = 'data-storage-dragging';
/** Hives that currently hold the page flat (two hives never un-flatten each other). */
let flatOwners = 0;
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Folder, Plus, Server } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { RouterLink } from 'vue-router';
import type { LocalNodeOwnership } from '../../desktop/types';
import { isDesktop } from '../../desktop/bridge';
import { useI18n } from '../../composables/useI18n';
import { useStorageDrag } from '../../composables/useStorageDrag';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';
import { dropVerdict, type DropVerdict } from '../../storage-control/dropRules';
import { confirmedShare, flatOrder, heldRows, TRAY_SEARCH_FROM } from '../../storage-control/hiveModel';
import { hiveLayout } from '../../storage-control/hiveLayout';
import { HUB_PLACE_ID, type StorageRow } from '../../storage-control/model';
import type { StoragePlace, StorageQuota } from '../../storage-control/useStorageControl';
import { quotaUsedText } from '../../storage-control/quotaText';
import { formatBytes } from '../../utils/deviceStatus';
import { downloadLines } from '../../storage-control/downloadSource';
import HiveCell from './HiveCell.vue';
import { dropRejectionText } from './labels';

const props = defineProps<{
  rows: StorageRow[];
  places: StoragePlace[];
  quota: StorageQuota | null;
  thisId: string | null;
  ownership: LocalNodeOwnership;
  /** Free bytes on this computer's disk; null when unknown. */
  freeBytes: number | null;
  /** The hub reports `features.rules`: a folder's chip in the Q Hub cell opens the «Не хранить на Q Hub» switch. */
  hubRules?: boolean;
}>();

const emit = defineEmits<{
  /** A folder or album was dropped (or chosen from the menu) on a place: «Хранится» there. */
  store: [payload: { rowId: string; placeId: string; from: string | null }];
  reject: [payload: { rowId: string; placeId: string; verdict: Extract<DropVerdict, { ok: false }> }];
  /** A token in a cell was clicked: choose its mode, as in the table. */
  cell: [payload: { rowId: string; placeId: string }];
  device: [payload: { placeId: string }];
}>();

const { t, locale } = useI18n();

const root = ref<HTMLElement | null>(null);
const width = ref(0);
let resizeObs: ResizeObserver | null = null;
function measure() {
  width.value = root.value?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0);
}
watch(width, () => { void layoutTray(); });
onMounted(() => {
  measure();
  void layoutTray();
  if (typeof ResizeObserver !== 'undefined' && root.value) {
    resizeObs = new ResizeObserver(measure);
    resizeObs.observe(root.value);
  }
  document.addEventListener('click', onDocClick);
});
onBeforeUnmount(() => {
  resizeObs?.disconnect();
  document.removeEventListener('click', onDocClick);
});

const single = computed(() => props.places.length < 2);
const layout = computed(() => hiveLayout(props.places.length, width.value || 900));

/** Every folder, subfolders too, and every album: the order of the chips. */
const trayAll = computed(() => flatOrder(props.rows));
const heldByPlace = computed(() => {
  const out: Record<string, StorageRow[]> = {};
  for (const p of props.places) out[p.id] = heldRows(trayAll.value, p.id);
  if (props.hubRules && out[HUB_PLACE_ID]) {
    // A folder that is off Q Hub holds nothing there, but its chip is the way back to the switch.
    const have = new Set(out[HUB_PLACE_ID].map((r) => r.id));
    out[HUB_PLACE_ID] = [...out[HUB_PLACE_ID], ...trayAll.value.filter((r) => r.kind === 'folder' && r.hubRule?.mode === 'device_only' && !have.has(r.id))];
  }
  return out;
});
const shareByPlace = computed(() => {
  const out: Record<string, number> = {};
  for (const p of props.places) out[p.id] = confirmedShare(props.rows, p.id);
  return out;
});

const downloads = computed(() => downloadLines(props.places, t, locale.value));
const downloadsShort = computed(() => downloadLines(props.places, t, locale.value, true));
function rowTitle(r: StorageRow): string {
  return r.kind === 'root_files' ? t('cupRootFiles') : r.name;
}
function subOf(p: StoragePlace): string {
  if (p.id === props.thisId || p.isThisDevice) {
    // In words: «На связи» / «На паузе» / «Не на связи»; «Это устройство» is the cell's second line.
    if (p.paused) return t('qcHivePaused');
    return p.online ? t('qcOnlineShort') : t('qcOfflineShort');
  }
  if (p.id === HUB_PLACE_ID) {
    return props.quota
      ? quotaUsedText(props.quota, t, formatBytes)
      : '';
  }
  return p.online ? t('qcOnlineShort') : t('qcOfflineShort');
}

/* ---------- the tray of folders ---------- */
const query = ref('');
const showSearch = computed(() => trayAll.value.length > TRAY_SEARCH_FROM);
const trayRows = computed(() => {
  const q = query.value.trim().toLowerCase();
  return q ? trayAll.value.filter((r) => rowTitle(r).toLowerCase().includes(q)) : trayAll.value;
});
/* At most two rows of tokens; the rest is behind «ещё N» (the full list has the search). */
const TRAY_ROWS = 2;
const trayEl = ref<HTMLElement | null>(null);
/** How many tokens are drawn; null while measuring or when everything fits in two rows. */
const trayLimit = ref<number | null>(null);
const shownTray = computed(() => (trayLimit.value === null ? trayAll.value : trayAll.value.slice(0, trayLimit.value)));
const trayHidden = computed(() => (trayLimit.value === null ? 0 : trayAll.value.length - trayLimit.value));
let trayGen = 0;
async function layoutTray() {
  const gen = ++trayGen;
  trayLimit.value = null;
  await nextTick();
  const el = trayEl.value;
  if (!el || gen !== trayGen) return;
  const items = Array.from(el.querySelectorAll<HTMLElement>('[data-tray-token]'));
  const tops: number[] = [];
  let fit = 0;
  for (const it of items) {
    const top = it.offsetTop;
    if (!tops.includes(top)) {
      if (tops.length === TRAY_ROWS) break;
      tops.push(top);
    }
    fit += 1;
  }
  if (fit >= items.length) return;
  const lastTop = tops[tops.length - 1]!;
  // «ещё N» is a token too: give up tokens until it also sits in the second row.
  let k = fit;
  while (k > 0) {
    trayLimit.value = k;
    await nextTick();
    if (gen !== trayGen) return;
    const more = trayEl.value?.querySelector<HTMLElement>('[data-tray-more]');
    if (!more || more.offsetTop <= lastTop) return;
    k -= 1;
  }
  trayLimit.value = 0;
}
watch(() => trayAll.value.map((r) => r.id).join('|'), () => { void layoutTray(); }, { flush: 'post' });

const hl = ref<string | null>(null);
function hover(rowId: string | null) {
  hl.value = rowId;
}
function hoverFrom(e: PointerEvent, rowId: string) {
  if (e.currentTarget instanceof Element && !isPointerAllowedForElement(e.currentTarget, e)) return;
  hover(rowId);
}

/* ---------- drag ---------- */
const placeById = (id: string) => props.places.find((p) => p.id === id) ?? null;
const rowById = (id: string) => props.rows.find((r) => r.id === id) ?? null;
function verdictFor(rowId: string, placeId: string): DropVerdict {
  const row = rowById(rowId);
  const place = placeById(placeId);
  if (!row || !place) return { ok: false, why: 'policy_unknown' };
  return dropVerdict(row, place, { thisId: props.thisId, ownership: props.ownership, freeBytes: props.freeBytes });
}
function cellEls(): HTMLElement[] {
  return Array.from(root.value?.querySelectorAll<HTMLElement>('[data-hive-cell]') ?? []);
}
function targetAt(x: number, y: number): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  for (const el of cellEls()) {
    const r = el.getBoundingClientRect();
    const near = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    const centre = Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2);
    if (near < 14 && centre < bestDist) {
      bestDist = centre;
      best = el.dataset.hiveCell ?? null;
    }
  }
  return best;
}
function centerOf(placeId: string): { x: number; y: number } | null {
  const el = cellEls().find((c) => c.dataset.hiveCell === placeId);
  const r = el?.getBoundingClientRect();
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}
const drag = useStorageDrag({
  targetAt,
  centerOf,
  verdict: verdictFor,
  label: (rowId) => { const r = rowById(rowId); return r ? rowTitle(r) : ''; },
  onDrop: (rowId, placeId, from) => emit('store', { rowId, placeId, from }),
  onReject: (rowId, placeId, verdict) => emit('reject', { rowId, placeId, verdict }),
});
/* While a token is held, flying or fading, the blurred glass bars (top bar, nav, toasts) go flat, only in the
   desktop shell. On software rendering (llvmpipe, isolated session) every backdrop-filter layer is re-blurred on
   each frame the ghost moves: drag p50 34 -> 16 ms. On the real GPU this gave no gain (docs/rules.md). */
let flatOn = false;
function setFlat(on: boolean) {
  if (typeof document === 'undefined' || on === flatOn) return;
  if (on && !isDesktop()) return;
  flatOn = on;
  flatOwners += on ? 1 : -1;
  document.documentElement.toggleAttribute(DRAG_FLAT_ATTR, flatOwners > 0);
}
watch(() => drag.ghost.value !== null, setFlat);
onBeforeUnmount(() => setFlat(false));
const ghostRow = computed(() => (drag.ghost.value ? rowById(drag.ghost.value.rowId) : null));

function afterDragClick(): boolean {
  return drag.consumeClick();
}

/* ---------- menus: «Хранить на …» and the full list of a cell ---------- */
type Layer =
  | { kind: 'store'; rowId: string; from: string | null; trigger: HTMLElement | null; style: Record<string, string> }
  | { kind: 'tray'; trigger: HTMLElement | null; style: Record<string, string> }
  | { kind: 'more'; placeId: string; trigger: HTMLElement | null; style: Record<string, string> };
const layer = ref<Layer | null>(null);
const layerEl = ref<HTMLElement | null>(null);

function styleFor(trigger: HTMLElement | null): Record<string, string> {
  const r = trigger?.getBoundingClientRect();
  if (!r) return {};
  const w = 300;
  const left = Math.min(Math.max(12, r.left), Math.max(12, window.innerWidth - w - 12));
  return r.bottom + 6 + 300 < window.innerHeight
    ? { left: `${left}px`, top: `${r.bottom + 6}px` }
    : { left: `${left}px`, bottom: `${window.innerHeight - r.top + 6}px` };
}
async function openLayer(next: Layer) {
  layer.value = next;
  await nextTick();
  layerEl.value?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled]), [data-more-item]')?.focus({ preventScroll: true });
}
function closeLayer(restoreFocus: boolean) {
  const prev = layer.value;
  layer.value = null;
  if (restoreFocus && prev?.trigger?.isConnected) void nextTick(() => prev.trigger?.focus());
}
function openStore(rowId: string, from: string | null, e: Event) {
  const trigger = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
  void openLayer({ kind: 'store', rowId, from, trigger, style: styleFor(trigger) });
}
function openTrayAll(e: Event) {
  const trigger = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
  query.value = '';
  void openLayer({ kind: 'tray', trigger, style: styleFor(trigger) });
}
function chooseTray(rowId: string) {
  const l = layer.value;
  if (!l || l.kind !== 'tray') return;
  const trigger = l.trigger;
  closeLayer(false);
  void openLayer({ kind: 'store', rowId, from: null, trigger, style: styleFor(trigger) });
}
function onTrayClick(e: MouseEvent, rowId: string) {
  if (afterDragClick()) return;
  openStore(rowId, null, e);
}
function onTokenEnter(e: KeyboardEvent, rowId: string, from: string | null) {
  e.preventDefault();
  openStore(rowId, from, e);
}
function onChipClick(rowId: string, placeId: string) {
  if (afterDragClick()) return;
  if (placeId === HUB_PLACE_ID && !hubSwitchable(rowId)) return;
  emit('cell', { rowId, placeId });
}
function hubSwitchable(rowId: string): boolean {
  return props.hubRules === true && props.rows.find((r) => r.id === rowId)?.kind === 'folder';
}
function openMore(placeId: string, e?: Event) {
  const trigger = (e?.currentTarget instanceof HTMLElement ? e.currentTarget : null)
    ?? root.value?.querySelector<HTMLElement>(`[data-more="${placeId}"]`) ?? null;
  void openLayer({ kind: 'more', placeId, trigger, style: styleFor(trigger) });
}
function chooseStore(placeId: string) {
  const l = layer.value;
  if (!l || l.kind !== 'store') return;
  const { rowId, from } = l;
  closeLayer(true);
  drag.dropOn(rowId, placeId, from);
}
function chooseMore(rowId: string) {
  const l = layer.value;
  if (!l || l.kind !== 'more') return;
  const placeId = l.placeId;
  // Q Hub only shows its state: its list is for reading, there is no mode to choose.
  if (placeId === HUB_PLACE_ID && !hubSwitchable(rowId)) {
    closeLayer(true);
    return;
  }
  closeLayer(false);
  emit('cell', { rowId, placeId });
}
function onLayerKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    closeLayer(true);
    return;
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = Array.from(layerEl.value?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled]), [data-more-item]') ?? []);
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(document.activeElement as HTMLElement);
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
}
function onDocClick(e: MouseEvent) {
  if (!layer.value) return;
  const target = e.target as Element | null;
  if (target?.closest?.('[data-hive-layer]')) return;
  if (layer.value.trigger && target && layer.value.trigger.contains(target)) return;
  closeLayer(false);
}

const storeItems = computed(() => {
  const l = layer.value;
  if (!l || l.kind !== 'store') return [];
  const row = rowById(l.rowId);
  return props.places
    .filter((p) => p.id !== HUB_PLACE_ID && p.id !== l.from)
    .map((p) => {
      const v = row ? verdictFor(row.id, p.id) : ({ ok: false, why: 'policy_unknown' } as DropVerdict);
      return { place: p, verdict: v };
    });
});
const storeTitle = computed(() => {
  const l = layer.value;
  const row = l && l.kind === 'store' ? rowById(l.rowId) : null;
  return row ? `${rowTitle(row)}: ${t('qcStoreMenu')}` : t('qcStoreMenu');
});
const menuRow = computed(() => {
  const l = layer.value;
  return l && l.kind === 'store' ? rowById(l.rowId) : null;
});
const morePlace = computed(() => {
  const l = layer.value;
  return l && l.kind === 'more' ? placeById(l.placeId) : null;
});
const moreRows = computed(() => (morePlace.value ? heldByPlace.value[morePlace.value.id] ?? [] : []));

function reasonText(v: DropVerdict, row: StorageRow | null): string {
  return v.ok ? '' : dropRejectionText(v, row ? rowTitle(row) : '', t);
}

defineExpose({
  cellButton: (rowId: string, placeId: string): HTMLElement | null => {
    const esc = (s: string) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));
    return root.value?.querySelector<HTMLElement>(`[data-cell-btn="${esc(rowId)}|${esc(placeId)}"]`)
      ?? root.value?.querySelector<HTMLElement>(`[data-more="${esc(placeId)}"]`) ?? null;
  },
  deviceButton: (placeId: string): HTMLElement | null =>
    root.value?.querySelector<HTMLElement>(`[data-device-btn="${placeId.replace(/["\\]/g, '\\$&')}"]`) ?? null,
});
</script>

<template>
  <div v-if="single" class="single" data-hive-single>
    <Server :size="22" aria-hidden="true" />
    <div class="single-t">
      <b>{{ t('qcHiveSingleTitle') }}</b>
      <span>{{ t('qcHiveSingleText') }}</span>
    </div>
    <RouterLink class="add" to="/downloads" data-hive-add>
      <Plus :size="16" aria-hidden="true" />{{ t('qcHiveAddDevice') }}
    </RouterLink>
  </div>

  <div v-else ref="root" class="hv" data-storage-hive role="region" :aria-label="t('qcHiveAria')">
    <div class="tray-wrap">
      <div ref="trayEl" class="tray" role="group" :aria-label="t('qcHiveTrayLabel')" data-hive-tray>
        <button
          v-for="r in shownTray"
          :key="r.id"
          type="button"
          class="ob"
          :class="{ on: hl === r.id }"
          :data-tray-token="r.id"
          :data-drag-token="r.id"
          aria-haspopup="menu"
          @pointerdown="drag.onPointerDown($event, r.id, null)"
          @click="onTrayClick($event, r.id)"
          @keydown.enter="onTokenEnter($event, r.id, null)"
          @pointerenter="hoverFrom($event, r.id)"
          @pointerleave="hover(null)"
          @focus="hover(r.id)"
          @blur="hover(null)"
        >
          <component :is="r.kind === 'album' ? SpaceIcon : Folder" :size="15" aria-hidden="true" />
          {{ rowTitle(r) }}
        </button>
        <button
          v-if="trayHidden > 0"
          type="button"
          class="ob more"
          aria-haspopup="dialog"
          data-tray-more
          @click="openTrayAll"
        >{{ t('qcHiveMore').replace('{n}', String(trayHidden)) }}</button>
      </div>
    </div>

    <div class="board" data-hive-board>
      <div class="canvas" :style="{ height: `${layout.height}px`, width: `${layout.width}px` }">
      <HiveCell
        v-for="(p, i) in places"
        :key="p.id"
        :place="p"
        :held="heldByPlace[p.id] ?? []"
        :share="shareByPlace[p.id] ?? 0"
        :x="layout.points[i]?.x ?? 0"
        :y="layout.points[i]?.y ?? 0"
        :w="layout.cell.w"
        :h="layout.cell.h"
        :is-this="p.id === thisId"
        :highlight="hl"
        :hot="drag.overOk.value === p.id"
        :rejecting="drag.overNo.value === p.id"
        :sub="subOf(p)"
        :download="downloads[p.id]"
        :download-short="downloadsShort[p.id]"
        :hub-rules="hubRules === true"
        @device="emit('device', { placeId: p.id })"
        @chip-down="(e, rowId) => drag.onPointerDown(e, rowId, p.id)"
        @chip="(rowId) => onChipClick(rowId, p.id)"
        @chip-enter="(e, rowId) => onTokenEnter(e, rowId, p.id)"
        @more="openMore(p.id)"
        @hover="hover"
      />
      </div>
    </div>

    <Teleport to="body">
      <div
        v-if="drag.ghost.value"
        :ref="(el) => drag.setGhostEl(el as HTMLElement | null)"
        class="ghost"
        :class="{ drag: drag.dragging.value, fading: drag.fading.value }"
        data-hive-ghost
        @pointerdown="drag.onGhostPointerDown"
      >
        <component :is="ghostRow?.kind === 'album' ? SpaceIcon : Folder" :size="15" aria-hidden="true" />
        <span>{{ drag.ghost.value.label }}</span>
      </div>

      <div
        v-if="layer && layer.kind === 'store'"
        ref="layerEl"
        class="layer"
        role="menu"
        :aria-label="storeTitle"
        data-floating-popup
        data-hive-layer
        data-hive-menu
        :style="layer.style"
        @keydown="onLayerKey"
      >
        <p class="layer-h">{{ storeTitle }}</p>
        <button
          v-for="it in storeItems"
          :key="it.place.id"
          type="button"
          role="menuitem"
          class="mi"
          :disabled="!it.verdict.ok"
          :data-store-on="it.place.id"
          @click="chooseStore(it.place.id)"
        >
          <b>{{ t('qcStoreMenuItem').replace('{place}', it.place.name) }}</b>
          <small v-if="!it.verdict.ok">{{ reasonText(it.verdict, menuRow) }}</small>
        </button>
        <p v-if="!storeItems.length" class="layer-n">{{ t('qcDropNoDevices') }}</p>
      </div>

      <div
        v-if="layer && layer.kind === 'tray'"
        ref="layerEl"
        class="layer"
        role="dialog"
        :aria-label="t('qcHiveTrayLabel')"
        data-floating-popup
        data-hive-layer
        data-tray-all
        :style="layer.style"
        @keydown="onLayerKey"
      >
        <input
          v-if="showSearch"
          v-model="query"
          type="search"
          class="search"
          :placeholder="t('qcTraySearch')"
          :aria-label="t('qcTraySearch')"
          data-tray-search
        />
        <button v-for="r in trayRows" :key="r.id" type="button" class="mi" data-more-item :data-more-row="r.id" @click="chooseTray(r.id)">
          <b>{{ rowTitle(r) }}</b>
          <small>{{ formatBytes(r.bytes) }}<template v-if="r.unsafe === true"> · {{ t('qcOnlyOne') }}</template></small>
        </button>
        <p v-if="!trayRows.length" class="layer-n">{{ t('qcTrayNone') }}</p>
      </div>

      <div
        v-if="layer && layer.kind === 'more' && morePlace"
        ref="layerEl"
        class="layer"
        role="dialog"
        :aria-label="t('qcHiveMoreTitle').replace('{place}', morePlace.name)"
        data-floating-popup
        data-hive-layer
        data-hive-more
        :style="layer.style"
        @keydown="onLayerKey"
      >
        <p class="layer-h">{{ t('qcHiveMoreTitle').replace('{place}', morePlace.name) }}</p>
        <button v-for="r in moreRows" :key="r.id" type="button" class="mi" data-more-item :data-more-row="r.id" @click="chooseMore(r.id)">
          <b>{{ rowTitle(r) }}</b>
          <small>{{ formatBytes(r.bytes) }}<template v-if="r.unsafe === true"> · {{ t('qcOnlyOne') }}</template></small>
        </button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.hv { display: flex; flex-direction: column; gap: 10px; /* zero intrinsic width, full available width: a wide board scrolls in its own box and never widens the Settings grid */ width: 0; min-width: 100%; }
.tray-wrap { display: flex; flex-direction: column; gap: 8px; }
.search { min-height: 40px; padding: 0 12px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; max-width: 320px; }
.search:focus-visible, .ob:focus-visible, .add:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.tray { display: flex; flex-wrap: wrap; gap: 6px; /* two rows of 36 px tokens and the gap; the rest is behind «ещё N» */ max-height: calc(2 * 36px + 6px); overflow: hidden; }
.ob { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 12px 0 10px; border-radius: 18px; background: var(--ui-glass-card-bg); border: 1px solid var(--ui-glass-border); color: var(--ui-text); font: inherit; font-size: 13px; font-weight: 500; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
.ob.more { cursor: pointer; touch-action: manipulation; }
.layer .search { margin: 0 0 4px; max-width: none; }
.ob svg { color: var(--ui-text-secondary, var(--ui-text-muted)); }
.ob.on { background: var(--ui-glass-accent-bg); border-color: var(--ui-glass-accent-border); }
.none { font-size: 13px; color: var(--ui-text-muted); }
.board { position: relative; border: 1px solid var(--ui-glass-border); border-radius: var(--radius-md, 12px); background: var(--ui-glass-card-bg); overflow-x: auto; overflow-y: hidden; }
.canvas { position: relative; min-width: 100%; }
.single { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border: 1px solid var(--ui-glass-border); border-radius: var(--radius-md, 12px); background: var(--ui-glass-card-bg); color: var(--ui-text); flex-wrap: wrap; }
.single-t { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 200px; font-size: 13.5px; }
.single-t span { color: var(--ui-text-muted); }
.add { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-glass-btn-bg); color: var(--ui-text); text-decoration: none; font-size: 14px; }
.ghost { position: fixed; left: 0; top: 0; z-index: var(--z-popover, 600); display: inline-flex; align-items: center; gap: 7px; min-height: 34px; padding: 0 12px 0 10px; border-radius: 17px; background: var(--ui-glass-accent-bg); border: 1px solid var(--ui-glass-accent-border); color: var(--ui-text); font-size: 13px; font-weight: 500; transform-origin: 0 0; will-change: transform; touch-action: none; cursor: grabbing; box-shadow: var(--ui-shadow); opacity: 1; transition: opacity 120ms ease; }
.ghost.drag { pointer-events: none; }
.ghost.fading { opacity: 0; pointer-events: none; }
.layer { position: fixed; z-index: var(--z-popover, 600); display: flex; flex-direction: column; gap: 2px; min-width: 240px; max-width: 320px; max-height: 70vh; overflow: auto; padding: 8px; border-radius: var(--radius-md, 12px); border: 1px solid var(--ui-border); background: var(--ui-surface-elevated, var(--ui-surface-subtle)); box-shadow: var(--ui-shadow); color: var(--ui-text); }
.layer-h { margin: 0; padding: 4px 8px 6px; font-size: 13px; font-weight: 600; color: var(--ui-text-muted); }
.layer-n { margin: 0; padding: 8px; font-size: 13px; color: var(--ui-text-muted); }
.mi { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-height: 40px; padding: 6px 10px; border: 0; border-radius: var(--radius-sm, 8px); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mi b { font-size: 14px; font-weight: 600; }
.mi small { font-size: 12.5px; color: var(--ui-text-muted); line-height: 1.35; }
.mi:hover:not(:disabled) { background: var(--ui-surface-subtle); }
.mi:disabled { opacity: 0.55; cursor: not-allowed; }
.mi:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 1px; }
@media (prefers-reduced-motion: reduce) {
  .ghost { transition: opacity 90ms linear; }
}
</style>

<style>
html[data-storage-dragging] *,
html[data-storage-dragging] *::before,
html[data-storage-dragging] *::after { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
</style>
