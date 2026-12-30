<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { ChevronDown, ChevronRight, Cloud, Folder, House, Laptop, Server, Smartphone } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { useI18n } from '../../composables/useI18n';
import { HUB_PLACE_ID, hubRuleInherited, nestedDiffers, type StorageRow } from '../../storage-control/model';
import type { StoragePlace, StorageQuota } from '../../storage-control/useStorageControl';
import { quotaTotalText, quotaUsedText } from '../../storage-control/quotaText';
import { formatBytes } from '../../utils/deviceStatus';
import { downloadLines } from '../../storage-control/downloadSource';
import { placeStateLabel } from './labels';

const props = defineProps<{
  rows: StorageRow[];
  places: StoragePlace[];
  quota: StorageQuota | null;
  /** `?focus=<kind>:<id>`: scrolls to this row and focuses it. */
  focusTarget?: string | null;
  /** Place of this computer (by the local node id), even when it is not confirmed as own. */
  thisId?: string | null;
  /** The hub reports `features.rules`: the Q Hub cell of a folder opens the «Не хранить на Q Hub» switch. */
  hubRules?: boolean;
  /** Rows with an active move (the hub's answer). */
  moving?: ReadonlySet<string>;
}>();

const emit = defineEmits<{
  cell: [payload: { rowId: string; placeId: string }];
  device: [payload: { placeId: string }];
}>();

const { t, locale } = useI18n();

const esc = (s: string): string => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));

const selectedPlaceId = ref<string | null>(null);
const effectiveSelected = computed(() => {
  // Q Hub is a choice too: on a narrow screen it is the only way to see its state.
  const ids = props.places.map((p) => p.id);
  if (selectedPlaceId.value && ids.includes(selectedPlaceId.value)) return selectedPlaceId.value;
  return props.places.find((p) => p.isThisDevice || p.id === props.thisId)?.id
    ?? props.places.find((p) => p.id !== HUB_PLACE_ID)?.id ?? ids[0] ?? null;
});

/* ---- the folder tree: subfolders are indented rows under their parent; collapsed folders persist ---- */
const COLLAPSED_KEY = 'qspace.storageControl.collapsed';
function loadCollapsed(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
const collapsed = ref<Set<string>>(loadCollapsed());
function toggleFolder(id: string) {
  const next = new Set(collapsed.value);
  if (!next.delete(id)) next.add(id);
  collapsed.value = next;
  try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next])); } catch { /* private mode: lives until reload */ }
}
function pruneCollapsed() {
  if (!props.rows.length || !collapsed.value.size) return;
  const ids = new Set(props.rows.map((r) => r.id));
  const kept = [...collapsed.value].filter((id) => ids.has(id));
  if (kept.length === collapsed.value.size) return;
  collapsed.value = new Set(kept);
  try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(kept)); } catch { /* private mode */ }
}
watch(() => props.rows, pruneCollapsed, { immediate: true });
const rowById = computed(() => new Map(props.rows.map((r) => [r.id, r])));
const hasChildren = computed(() => {
  const out = new Set<string>();
  for (const r of props.rows) if (r.parentId && rowById.value.has(`folder:${r.parentId}`)) out.add(`folder:${r.parentId}`);
  return out;
});
function isHidden(row: StorageRow): boolean {
  const seen = new Set<string>();
  let cur = row.parentId ? rowById.value.get(`folder:${row.parentId}`) : undefined;
  while (cur && !seen.has(cur.id)) {
    if (collapsed.value.has(cur.id)) return true;
    seen.add(cur.id);
    cur = cur.parentId ? rowById.value.get(`folder:${cur.parentId}`) : undefined;
  }
  return false;
}
const shownRows = computed(() => props.rows.filter((r) => !isHidden(r)));
function indent(row: StorageRow): Record<string, string> | undefined {
  return row.depth ? { paddingLeft: `${10 + row.depth * 18}px` } : undefined;
}
/** A collapsed folder hides subfolders with another mode: say so, or a change to the parent looks complete. */
function hiddenDiffers(row: StorageRow): boolean {
  return collapsed.value.has(row.id) && hasChildren.value.has(row.id) && nestedDiffers(props.rows, row);
}
const treeShown = computed(() => hasChildren.value.size > 0);
function parentName(row: StorageRow): string {
  return (row.hubRule?.fromFolderId ? props.rows.find((r) => r.id === `folder:${row.hubRule!.fromFolderId}`)?.name : undefined) ?? '';
}
function inheritedName(row: StorageRow, placeId: string): string | null {
  const from = row.places[placeId]?.inheritedFrom;
  if (!from) return null;
  return props.rows.find((r) => r.id === `folder:${from}`)?.name ?? '';
}
function folderLabel(key: 'qcExpandFolder' | 'qcCollapseFolder', row: StorageRow): string {
  return t(key).replace('{folder}', rowName(row));
}

const downloads = computed(() => downloadLines(props.places, t, locale.value));
const gridStyle = computed(() => ({ '--cols': String(props.places.length) }));

function rowName(row: StorageRow): string {
  return row.kind === 'root_files' ? t('cupRootFiles') : row.name;
}
function placeIcon(p: StoragePlace) {
  if (p.kind === 'hub') return Server;
  if (p.kind === 'pc') return Laptop;
  if (p.kind === 'phone') return Smartphone;
  if (p.kind === 'home') return House;
  return Cloud;
}
/** This computer says in words whether it is online; «Это устройство» is the second line. */
function thisStatus(p: StoragePlace): string {
  if (p.paused) return t('qcHivePaused');
  return p.online ? t('qcOnlineShort') : t('qcOfflineShort');
}
function thisStatusClass(p: StoragePlace): string {
  return p.online || p.paused ? 'on' : 'off';
}
function cellLabel(row: StorageRow, p: StoragePlace): string {
  return placeStateLabel(row.places[p.id], p.id === HUB_PLACE_ID, t);
}
function cellAria(row: StorageRow, p: StoragePlace): string {
  const inh = inheritedName(row, p.id);
  return t('qcCellLabel')
    .replace('{row}', rowName(row))
    .replace('{place}', p.name)
    .replace('{state}', cellLabel(row, p))
    + (inh !== null ? `, ${t('qcInherited').replace('{folder}', inh)}` : '');
}
function cellClass(row: StorageRow, p: StoragePlace): string {
  const place = row.places[p.id];
  return place && (p.id === HUB_PLACE_ID || place.known) ? `s-${place.state}` : 's-unknown';
}
/** Only a real folder takes a rule: not an album, not the files in the disk root. */
function hubSwitchable(row: StorageRow): boolean {
  return props.hubRules === true && row.kind === 'folder';
}
function hubOff(row: StorageRow): boolean {
  return row.hubRule?.mode === 'device_only';
}
function hubWarn(row: StorageRow): boolean {
  return hubOff(row) && ((row.belowRequiredFiles ?? 0) > 0 || (row.noDeviceFiles ?? 0) > 0);
}
function selectPlace(id: string) {
  selectedPlaceId.value = id;
}

/* ---- keyboard: arrows move between cells ---- */
const gridEl = ref<HTMLElement | null>(null);
function nameEl(rowId: string): HTMLElement | null {
  return gridEl.value?.querySelector<HTMLElement>(`[data-row="${esc(rowId)}"] .name .twist, [data-row="${esc(rowId)}"] [data-row-name]`) ?? null;
}
/** WAI-ARIA treegrid on the name cell: Right opens or steps into the first child, Left closes or steps to the parent. */
function onTreeKey(e: KeyboardEvent, name: HTMLElement): boolean {
  const rowEl = name.closest<HTMLElement>('[data-row]');
  const id = rowEl?.dataset.row;
  const row = id ? rowById.value.get(id) : undefined;
  if (!row) return false;
  const parent = row.parentId ? rowById.value.get(`folder:${row.parentId}`) : undefined;
  if (e.key === 'ArrowRight' && hasChildren.value.has(row.id)) {
    e.preventDefault();
    if (collapsed.value.has(row.id)) toggleFolder(row.id);
    else {
      const first = shownRows.value.find((r) => r.parentId === row.id.slice('folder:'.length));
      if (first) nameEl(first.id)?.focus();
    }
    return true;
  }
  if (e.key === 'ArrowLeft') {
    if (hasChildren.value.has(row.id) && !collapsed.value.has(row.id)) {
      e.preventDefault();
      toggleFolder(row.id);
      return true;
    }
    if (parent) {
      e.preventDefault();
      nameEl(parent.id)?.focus();
      return true;
    }
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const list = shownRows.value;
    const next = list[list.findIndex((r) => r.id === row.id) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) {
      e.preventDefault();
      nameEl(next.id)?.focus();
    }
    return true;
  }
  return false;
}
function onGridKey(e: KeyboardEvent) {
  if (!e.key.startsWith('Arrow')) return;
  const nameTarget = (e.target as HTMLElement | null)?.closest<HTMLElement>('.name .twist, [data-row-name]');
  if (nameTarget && onTreeKey(e, nameTarget)) return;
  const cur = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-cell-btn]');
  if (!cur || !gridEl.value) return;
  const rows = Array.from(gridEl.value.querySelectorAll<HTMLElement>('[data-row]'))
    .map((r) => Array.from(r.querySelectorAll<HTMLElement>('[data-cell-btn]'))
      .filter((b) => { const c = b.closest('.c'); return !c || getComputedStyle(c).display !== 'none'; }));
  const y = rows.findIndex((r) => r.includes(cur));
  if (y < 0) return;
  const x = rows[y]!.indexOf(cur);
  const next = e.key === 'ArrowRight' ? rows[y]![x + 1]
    : e.key === 'ArrowLeft' ? rows[y]![x - 1]
      : e.key === 'ArrowDown' ? rows[y + 1]?.[x]
        : rows[y - 1]?.[x];
  if (next) {
    e.preventDefault();
    next.focus();
  }
}

/* ---- ?focus= ---- */
let focusedFor: string | null = null;
async function applyFocus() {
  const target = props.focusTarget;
  if (!target || focusedFor === target || !props.rows.length) return;
  const row = props.rows.find((r) => r.id === target);
  if (!row) return;
  focusedFor = target;
  // A row inside a collapsed folder: open the way to it.
  if (isHidden(row)) {
    const next = new Set(collapsed.value);
    const seen = new Set<string>();
    let cur = row.parentId ? rowById.value.get(`folder:${row.parentId}`) : undefined;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      next.delete(cur.id);
      cur = cur.parentId ? rowById.value.get(`folder:${cur.parentId}`) : undefined;
    }
    collapsed.value = next;
  }
  await nextTick();
  const el = gridEl.value?.querySelector<HTMLElement>(`[data-row-name="${esc(row.id)}"]`);
  if (!el) return;
  if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' });
  el.focus({ preventScroll: true });
}
onMounted(applyFocus);
watch(() => [props.focusTarget, props.rows.length], applyFocus);
watch(() => props.focusTarget, () => { focusedFor = null; });

defineExpose({ cellButton: (rowId: string, placeId: string) =>
  gridEl.value?.querySelector<HTMLElement>(`[data-cell-btn="${esc(rowId)}|${esc(placeId)}"]`) ?? null,
deviceButton: (placeId: string) =>
  gridEl.value?.querySelector<HTMLElement>(`[data-device-btn="${esc(placeId)}"]`) ?? null });
</script>

<template>
  <div class="tbl-wrap">
    <div class="chips" role="group" :aria-label="t('qcDevicePicker')" data-device-chips>
      <button
        v-for="p in places"
        :key="p.id"
        type="button"
        class="chip"
        :aria-pressed="p.id === effectiveSelected"
        :data-chip="p.id"
        @click="selectPlace(p.id)"
      >
        <component :is="placeIcon(p)" :size="16" aria-hidden="true" />{{ p.name }}
      </button>
    </div>

    <div ref="gridEl" class="grid" role="treegrid" :aria-label="t('qcMapTitle')" :style="gridStyle" data-storage-table @keydown="onGridKey">
      <div class="r hd" role="row">
        <div class="c name" role="columnheader">{{ t('qcColName') }}</div>
        <div
          v-for="p in places"
          :key="p.id"
          class="c"
          :class="{ sel: p.id === effectiveSelected, hub: p.id === HUB_PLACE_ID }"
          role="columnheader"
          :data-col="p.id"
        >
          <button type="button" class="dev" :data-device-btn="p.id" aria-haspopup="dialog" @click="emit('device', { placeId: p.id })">
            <component :is="placeIcon(p)" :size="18" aria-hidden="true" />
            <b>{{ p.name }}</b>
            <template v-if="p.isThisDevice || p.id === thisId">
              <small :class="thisStatusClass(p)" data-this-device-status>{{ thisStatus(p) }}</small>
              <small data-this-device-tag>{{ t('qcThisDevice') }}</small>
            </template>
            <template v-else-if="p.id === HUB_PLACE_ID && quota">
              <small data-quota>{{ quotaUsedText(quota, t, formatBytes) }}</small>
              <small v-if="quotaTotalText(quota, t, formatBytes)" data-quota-total>{{ quotaTotalText(quota, t, formatBytes) }}</small>
            </template>
            <small v-else :class="p.online ? 'on' : 'off'">{{ p.online ? t('qcOnlineShort') : t('qcOfflineShort') }}</small>
            <small v-if="downloads[p.id]" data-device-download>{{ downloads[p.id] }}</small>
          </button>
        </div>
      </div>

      <div v-for="row in shownRows" :key="row.id" class="r" :class="{ empty: row.files === 0 }" role="row" :aria-level="treeShown ? (row.depth ?? 0) + 1 : undefined" :aria-expanded="hasChildren.has(row.id) ? !collapsed.has(row.id) : undefined" :data-row="row.id" :data-depth="row.depth ?? 0" :data-empty="row.files === 0 ? 'true' : undefined">
        <div class="c name" role="rowheader" :style="indent(row)">
          <button
            v-if="hasChildren.has(row.id)"
            type="button"
            class="twist"
            :aria-label="folderLabel(collapsed.has(row.id) ? 'qcExpandFolder' : 'qcCollapseFolder', row)"
            :data-twist="row.id"
            @click="toggleFolder(row.id)"
          >
            <component :is="collapsed.has(row.id) ? ChevronRight : ChevronDown" :size="16" aria-hidden="true" />
          </button>
          <span v-else-if="hasChildren.size > 0 && row.kind === 'folder'" class="twist-gap" aria-hidden="true" />
          <component :is="row.kind === 'album' ? SpaceIcon : Folder" :size="18" aria-hidden="true" class="ico" />
          <span class="nm" tabindex="-1" :data-row-name="row.id">
            <b>{{ rowName(row) }}</b>
            <small>
              {{ formatBytes(row.bytes) }}
              <template v-if="row.kind === 'album'"> · {{ t('qcAlbumTag') }}</template>
              <span v-if="moving?.has(row.id)" data-moving> · {{ t('qcMoveTag') }}</span>
              <span v-if="hiddenDiffers(row)" class="part" data-nested-differs> · <i class="dot" aria-hidden="true" />{{ t('qcNestedDiffer') }}</span>
              <span v-if="row.unsafe === true" class="one" data-only-one> · {{ t('qcOnlyOne') }}</span>
              <span v-if="hubOff(row)" :class="{ one: hubWarn(row) }" data-hub-off-tag :data-inherited="hubRuleInherited(row) ? 'true' : undefined"> · {{ hubRuleInherited(row) ? t('qcHubOffInherited').replace('{folder}', parentName(row)) : t('qcHubOffTag') }}</span>
              <span v-if="row.yandex === 'inside' && row.yandexArrived" data-yandex-tag> · {{ t('qcYandexFilesTag') }}</span>
            </small>
          </span>
        </div>
        <div
          v-for="p in places"
          :key="p.id"
          class="c"
          :class="{ sel: p.id === effectiveSelected, hub: p.id === HUB_PLACE_ID }"
          role="cell"
        >
          <button
            v-if="p.id === HUB_PLACE_ID && hubSwitchable(row)"
            type="button"
            class="tok"
            :class="cellClass(row, p)"
            :aria-label="cellAria(row, p)"
            aria-haspopup="dialog"
            :data-cell-btn="`${row.id}|${p.id}`"
            data-hub-cell
            @click="emit('cell', { rowId: row.id, placeId: p.id })"
          >
            <span class="l">{{ cellLabel(row, p) }}</span>
          </button>
          <span v-else-if="p.id === HUB_PLACE_ID" class="tok ro" :class="cellClass(row, p)" data-hub-cell>
            <span class="l">{{ cellLabel(row, p) }}</span>
          </span>
          <button
            v-else
            type="button"
            class="tok"
            :class="cellClass(row, p)"
            :aria-label="cellAria(row, p)"
            aria-haspopup="dialog"
            :data-cell-btn="`${row.id}|${p.id}`"
            @click="emit('cell', { rowId: row.id, placeId: p.id })"
          >
            <span class="v" aria-hidden="true"><i :style="{ transform: `scaleY(${row.places[p.id]?.state === 'stored' ? 1 : row.places[p.id]?.state === 'partial' ? 0.5 : (row.places[p.id]?.percent ?? 0) / 100})` }" /></span>
            <span class="l">{{ cellLabel(row, p) }}</span>
            <small v-if="inheritedName(row, p.id) !== null" class="inh" data-inherited :title="t('qcInherited').replace('{folder}', inheritedName(row, p.id) ?? '')">↑</small>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tbl-wrap { display: flex; flex-direction: column; gap: 10px; /* zero intrinsic width, full available width: a wide table scrolls in its own box and never widens the page grid */ width: 0; min-width: 100%; }
.chips { display: none; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
.chip { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 6px 12px; border-radius: 20px; border: 1px solid var(--ui-border); background: transparent; color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; white-space: nowrap; }
.chip[aria-pressed='true'] { background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); border-color: var(--ui-glass-accent-border, var(--ui-text)); }
.chip:focus-visible, .dev:focus-visible, .tok:focus-visible, .nm:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.grid { overflow: auto; max-height: min(70vh, 640px); overscroll-behavior: contain; border: 1px solid var(--ui-border); border-radius: var(--radius-md, 12px); background: var(--ui-surface-subtle); }
.r { display: grid; grid-template-columns: minmax(190px, 1.5fr) repeat(var(--cols), minmax(128px, 1fr)); min-width: min-content; border-bottom: 1px solid var(--ui-border); }
.r:last-child { border-bottom: 0; }
.c { padding: 8px 10px; display: flex; align-items: center; min-width: 0; }
.c.name { position: sticky; left: 0; z-index: var(--z-surface-decor, 7); gap: 10px; background: linear-gradient(var(--ui-surface-subtle), var(--ui-surface-subtle)) var(--ui-surface-solid); border-right: 1px solid var(--ui-border); }
.r.hd { position: sticky; top: 0; z-index: calc(var(--z-surface-decor, 7) + 1); background: linear-gradient(var(--ui-surface-subtle), var(--ui-surface-subtle)) var(--ui-surface-solid); }
.hd .c.name { z-index: calc(var(--z-surface-decor, 7) + 2); }
.hd .c { padding-top: 10px; padding-bottom: 10px; }
.twist { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; margin: -4px 0 -4px -6px; border: 0; border-radius: 6px; background: none; color: var(--ui-text-muted); cursor: pointer; }
.twist-gap { flex: none; width: 22px; margin-left: -6px; }
.twist:hover { background: var(--ui-surface-elevated, transparent); color: var(--ui-text); }
.twist:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.part { color: var(--ui-warning-foreground, var(--ui-warning)); }
.dot { display: inline-block; width: 6px; height: 6px; margin-right: 4px; border-radius: 50%; background: currentColor; vertical-align: middle; }
.inh { color: var(--ui-text-muted); font-size: 12px; }
.ico { flex: none; color: var(--ui-text-muted); }
.nm { display: flex; flex-direction: column; min-width: 0; border-radius: 4px; }
.nm b { font-weight: 500; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nm small { font-size: 12px; color: var(--ui-text-muted); font-variant-numeric: tabular-nums; }
.r.empty .nm b, .r.empty .nm small, .r.empty .tok { color: var(--ui-text-muted); opacity: 0.7; }
.one { color: var(--ui-warning-foreground, var(--ui-warning)); }
.dev { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; min-height: 40px; padding: 4px 6px; border: 0; border-radius: var(--radius-sm, 8px); background: none; color: var(--ui-text); font: inherit; text-align: left; cursor: pointer; max-width: 100%; }
.dev b { font-size: 13.5px; font-weight: 600; max-width: 100%; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; line-height: 1.25; }
.dev small { font-size: 12px; color: var(--ui-text-muted); }
.dev small.off { color: var(--ui-warning-foreground, var(--ui-warning)); }
.tok { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 8px; border: 1px solid transparent; border-radius: var(--radius-sm, 8px); background: none; color: var(--ui-text); font: inherit; font-size: 13.5px; cursor: pointer; font-variant-numeric: tabular-nums; }
.tok.ro { cursor: default; color: var(--ui-text-secondary, var(--ui-text-muted)); }
.tok:hover:not(.ro) { border-color: var(--ui-border); background: var(--ui-surface-elevated, transparent); }
.v { width: 6px; height: 20px; border-radius: 3px; border: 1px solid var(--ui-text-muted); display: inline-flex; align-items: flex-end; overflow: hidden; flex: none; }
.v i { display: block; width: 100%; height: 100%; background: var(--ui-success); transform-origin: bottom; }
.s-loading .v i, .s-queued .v i { background: var(--ui-info); }
.s-unknown { color: var(--ui-text-muted); }
.s-on_demand, .s-hidden { color: var(--ui-text-muted); }
@media (max-width: 640px) {
  .chips { display: flex; }
  .r { grid-template-columns: minmax(150px, 1fr) minmax(120px, 0.8fr); }
  .c:not(.name):not(.sel) { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .v i { transition: none; }
}
</style>
