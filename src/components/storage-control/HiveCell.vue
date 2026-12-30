<script setup lang="ts">
import { computed } from 'vue';
import { Cloud, CloudOff, Folder, House, Laptop, Server, Smartphone } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { useI18n } from '../../composables/useI18n';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';
import { HUB_PLACE_ID, type StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';
import { HIVE_VISIBLE_ROWS } from '../../storage-control/hiveModel';
import { placeStateLabel } from './labels';

const props = defineProps<{
  place: StoragePlace;
  /** Rows kept here, already ordered. */
  held: StorageRow[];
  /** 0..1, the share of confirmed bytes. */
  share: number;
  x: number;
  y: number;
  w: number;
  h: number;
  isThis: boolean;
  /** Row highlighted across every cell. */
  highlight: string | null;
  hot: boolean;
  rejecting: boolean;
  /** Short line under the name. */
  sub: string;
  /** «Downloading · N files · from …», when this device is downloading now. */
  download?: string;
  /** The same, short enough for the hexagon. */
  downloadShort?: string;
  /** The hub reports `features.rules`: a folder's chip in the Q Hub cell is a button that opens the switch. */
  hubRules?: boolean;
}>();

const emit = defineEmits<{
  device: [];
  chipDown: [event: PointerEvent, rowId: string];
  chip: [rowId: string];
  chipEnter: [event: KeyboardEvent, rowId: string];
  more: [];
  hover: [rowId: string | null];
}>();

const { t } = useI18n();

const isHub = computed(() => props.place.id === HUB_PLACE_ID);
const shown = computed(() => props.held.slice(0, HIVE_VISIBLE_ROWS));
const rest = computed(() => Math.max(0, props.held.length - HIVE_VISIBLE_ROWS));
const hasHighlight = computed(() => props.highlight !== null && props.held.some((r) => r.id === props.highlight));
const pct = computed(() => Math.round(props.share * 100));
const online = computed(() => props.place.online);

/* Flat-top hexagon in a 300 x 260 box, inset for the stroke. */
const HX = '77,4 223,4 296,130 223,256 77,256 4,130';

function icon(p: StoragePlace) {
  if (p.kind === 'hub') return Server;
  if (p.kind === 'pc') return Laptop;
  if (p.kind === 'phone') return Smartphone;
  if (p.kind === 'home') return House;
  return Cloud;
}
function name(r: StorageRow): string {
  return r.kind === 'root_files' ? t('cupRootFiles') : r.name;
}
/** A short status for the chip: a coloured dot instead of a word, so the chip stays on one line. */
function dotOf(r: StorageRow): 'load' | 'wait' | 'part' | '' {
  const c = r.places[props.place.id];
  if (!c || isHub.value) return '';
  if (c.state === 'loading') return 'load';
  if (c.state === 'queued') return 'wait';
  if (c.state === 'partial') return 'part';
  return '';
}
function hubOff(r: StorageRow): boolean {
  return r.hubRule?.mode === 'device_only';
}
/** A folder chip in the Q Hub cell opens the rule switch (rules on); every other hub chip only shows state. */
function hubButton(r: StorageRow): boolean {
  return isHub.value && props.hubRules === true && r.kind === 'folder';
}
function title(r: StorageRow): string {
  const state = placeStateLabel(r.places[props.place.id], isHub.value, t);
  return `${name(r)}: ${state}${r.unsafe === true ? `, ${t('qcOnlyOne')}` : ''}${hubOff(r) ? `, ${t('qcHubOffTag')}` : ''}`;
}
function aria(r: StorageRow): string {
  return t('qcCellLabel').replace('{row}', name(r)).replace('{place}', props.place.name).replace('{state}', placeStateLabel(r.places[props.place.id], isHub.value, t));
}
function enter(e: PointerEvent, rowId: string) {
  if (e.currentTarget instanceof Element && !isPointerAllowedForElement(e.currentTarget, e)) return;
  emit('hover', rowId);
}
</script>

<template>
  <div
    class="cell"
    :class="{ off: !online, hot, no: rejecting, hub: isHub, dim: highlight !== null && !hasHighlight }"
    :style="{ width: `${w}px`, height: `${h}px`, transform: `translate(${x - w / 2}px, ${y - h / 2}px)` }"
    :data-hive-cell="place.id"
    :data-fill="pct"
    role="group"
    :aria-label="t('qcHiveFill').replace('{place}', place.name).replace('{n}', String(pct))"
  >
    <svg class="hexbg" viewBox="0 0 300 260" preserveAspectRatio="none" aria-hidden="true">
      <polygon class="b" :points="HX" />
      <polygon class="p" :points="HX" pathLength="1" stroke-dasharray="1" :stroke-dashoffset="1 - share" />
    </svg>
    <div class="hexin" :class="{ busy: download }">
      <button type="button" class="nh" :data-device-btn="place.id" aria-haspopup="dialog" @click="emit('device')">
        <component :is="icon(place)" :size="16" aria-hidden="true" />
        <span class="nhn">{{ place.name }}</span>
      </button>
      <small class="sub" :class="{ off: !online && !isThis }" data-cell-sub>{{ sub }}</small>
      <small v-if="download" class="sub dl" :title="download" data-cell-download><span aria-hidden="true">{{ downloadShort ?? download }}</span><span class="sr">{{ download }}</span></small>
      <small v-if="isThis" class="sub this" data-cell-this>{{ t('qcThisDevice') }}</small>
      <div class="held">
        <template v-for="r in shown" :key="r.id">
          <button
            type="button"
            class="chip"
            :class="{ on: highlight === r.id, one: r.unsafe === true }"
            :aria-label="aria(r)"
            :title="title(r)"
            :aria-haspopup="isHub && !hubButton(r) ? undefined : 'dialog'"
            :data-cell-btn="isHub && !hubButton(r) ? undefined : `${r.id}|${place.id}`"
            :data-hub-chip="isHub ? r.id : undefined"
            :data-drag-token="r.id"
            @pointerdown="emit('chipDown', $event, r.id)"
            @click="emit('chip', r.id)"
            @keydown.enter="emit('chipEnter', $event, r.id)"
            @pointerenter="enter($event, r.id)"
            @pointerleave="emit('hover', null)"
            @focus="emit('hover', r.id)"
            @blur="emit('hover', null)"
          >
            <component :is="r.kind === 'album' ? SpaceIcon : Folder" :size="13" aria-hidden="true" />
            <span class="nm">{{ name(r) }}</span>
            <i v-if="r.unsafe === true" class="dot one" aria-hidden="true" />
            <i v-else-if="dotOf(r)" class="dot" :class="dotOf(r)" aria-hidden="true" />
            <CloudOff v-if="hubOff(r)" class="off-i" :size="11" data-hub-off-icon aria-hidden="true" />
            <span v-if="hubOff(r)" class="sr" data-hub-off-tag>{{ t('qcHubOffTag') }}</span>
            <span v-if="r.unsafe === true" class="sr" data-only-one>{{ t('qcOnlyOne') }}</span>
          </button>
        </template>
        <button v-if="rest > 0" type="button" class="chip more" :data-more="place.id" aria-haspopup="dialog" @click="emit('more')">
          {{ t('qcHiveMore').replace('{n}', String(rest)) }}
        </button>
        <span v-if="!held.length" class="empty">{{ isHub ? t('qcHiveHubEmpty') : t('qcHiveEmptyCell') }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cell { position: absolute; left: 0; top: 0; transition: opacity 160ms ease; will-change: transform; }
.cell.dim { opacity: 0.5; }
.hexbg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.b { fill: var(--ui-surface-solid, var(--ui-surface-subtle)); stroke: color-mix(in srgb, var(--ui-text-muted) 62%, transparent); stroke-width: 2; stroke-linejoin: round; transition: stroke 160ms ease, fill 160ms ease; }
.p { fill: none; stroke: var(--ui-success); stroke-width: 4; stroke-linejoin: round; stroke-linecap: round; transition: stroke-dashoffset 260ms linear; }
.cell.off .b { stroke-dasharray: 7 7; }
.cell.off .p { stroke: var(--ui-text-muted); opacity: 0.55; }
.cell.hot .b { fill: color-mix(in srgb, var(--ui-success) 22%, var(--ui-surface-solid, var(--ui-surface-subtle))); stroke: var(--ui-success); }
.cell.no .b { stroke: var(--ui-danger); stroke-dasharray: 3 6; }
.hexin { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; text-align: center; min-width: 0; }
.nh { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; max-width: 64%; padding: 0 8px; border: 0; border-radius: 9px; background: none; color: var(--ui-text); font: inherit; font-weight: 650; font-size: 14px; cursor: pointer; }
.nhn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nh:hover { background: var(--ui-glass-btn-bg); }
.sub { max-width: 64%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; color: var(--ui-text-muted); margin-top: -4px; font-variant-numeric: tabular-nums; }
.sub.this { margin-top: -6px; }
.sub.dl { margin-top: -4px; max-width: 76%; line-height: 1.25; }
/* One more line in the hexagon: the rest sits closer, and no line is squeezed into another. */
.nh, .sub { flex: none; }
.hexin.busy, .hexin.busy .held { gap: 2px; }
.hexin.busy .chip { min-height: 22px; }
.sub.off { color: var(--ui-warning-foreground, var(--ui-warning)); }
/* The chips live in the area a hexagon can hold: about 64 % of its width. */
.held { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; width: 62%; }
.chip { position: relative; display: inline-flex; align-items: center; gap: 4px; min-height: 24px; max-width: 100%; padding: 0 7px 0 6px; border: 0; border-radius: 8px; background: var(--ui-glass-btn-bg); color: var(--ui-text); font: inherit; font-size: 11.5px; line-height: 1; white-space: nowrap; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
.chip svg { flex: none; color: var(--ui-text-secondary, var(--ui-text-muted)); }
.chip.on { background: var(--ui-glass-accent-bg); box-shadow: inset 0 0 0 1px var(--ui-glass-accent-border); }
.chip.more { cursor: pointer; }
.nm { min-width: 0; max-width: 72px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--ui-text-muted); }
.dot.load { background: var(--ui-info); }
.dot.wait { background: var(--ui-text-muted); opacity: 0.6; }
.dot.part { background: var(--ui-success); opacity: 0.6; }
.dot.one { background: var(--ui-warning); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.empty { font-size: 12px; color: var(--ui-text-muted); }
.nh:focus-visible, .chip:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .cell, .b, .p { transition: none; }
}
</style>
