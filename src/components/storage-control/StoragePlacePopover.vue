<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { DriveStorageMode } from '../../api/drive';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { canRelease, HUB_PLACE_ID, type CanReleaseResult, type StorageRow } from '../../storage-control/model';
import type { StoragePlace } from '../../storage-control/useStorageControl';
import { formatBytes } from '../../utils/deviceStatus';
import type { LocalNodeOwnership } from '../../desktop/types';

const props = defineProps<{
  row: StorageRow;
  place: StoragePlace;
  /** Free bytes on this computer's disk; null when unknown or when this is another device. */
  freeBytes: number | null;
  ownership: LocalNodeOwnership;
  /** Whether the app controls this place as «this computer» (ownership rules apply). */
  isThisComputer: boolean;
  /** A subfolder has its own mode or hub rule: changing this row does not reach it. */
  nestedDiffers?: boolean;
  /** «Перенести…» is offered: the hub can move and this place holds the folder, with no move running for it. */
  canMove?: boolean;
  /** «Освободить место…»: the hub has rules and this is a full copy of a folder on a device. */
  canFree?: boolean;
}>();

const emit = defineEmits<{
  choose: [payload: { mode: DriveStorageMode; check: CanReleaseResult | null }];
  /** Bytes the option would add (negative: free) on this computer, null when no longer previewing. */
  preview: [bytes: number | null];
  move: [];
  free: [];
}>();

const { t } = useI18n();
const root = ref<HTMLElement | null>(null);

const cell = computed(() => props.row.places[props.place.id]);
const haveBytes = computed(() => cell.value?.haveBytes ?? 0);
const haveFiles = computed(() => cell.value?.haveFiles ?? 0);
const current = computed<DriveStorageMode | null>(() => (cell.value?.known ? cell.value.mode : null));
/**
 * The hub (Q Hub) holds every file of the row: known cell, all files present, state «stored».
 * Anything else (part, none, unknown) is not «fully on hub».
 */
const fullyOnHub = computed(() => {
  const hub = props.row.places[HUB_PLACE_ID];
  return !!hub && hub.known && props.row.files > 0 && hub.haveFiles !== null && hub.haveFiles >= props.row.files && hub.state === 'stored';
});
const rowTitle = computed(() => (props.row.kind === 'root_files' ? t('cupRootFiles') : props.row.name));

interface Option {
  mode: DriveStorageMode;
  title: string;
  hint: string;
  /** Second line: when the space really comes back (this computer, folders). */
  note?: string;
  disabled: boolean;
  check: CanReleaseResult | null;
}

const options = computed<Option[]>(() => {
  const own = !props.isThisComputer || props.ownership === 'own';
  const modes: Array<[DriveStorageMode, MessageKey]> = [
    ['full', 'qcOptFull'],
    ['on_demand', 'qcOptOnDemand'],
    ['none', 'qcOptHidden'],
  ];
  return modes.map(([mode, titleKey]) => {
    if (mode === 'full') {
      const need = Math.max(0, props.row.bytes - haveBytes.value);
      const noSpace = props.freeBytes !== null && need > props.freeBytes;
      return {
        mode,
        title: t(titleKey),
        hint: noSpace
          ? t('qcOptFullNoSpace').replace('{need}', formatBytes(need)).replace('{free}', formatBytes(Math.max(0, props.freeBytes ?? 0)))
          : t('qcOptFullHint').replace('{size}', formatBytes(props.row.bytes)),
        disabled: noSpace,
        check: null,
      };
    }
    // Nothing below «Хранится» on this computer unless its service is confirmed as own.
    if (!own) {
      return { mode, title: t(titleKey), hint: t('qcOptNotOwn'), disabled: true, check: null };
    }
    // Anything below «Хранится» drops copied files from this place: that is a release.
    const releases = haveFiles.value > 0 || cell.value?.haveFiles === null;
    const check = releases ? canRelease(props.row, props.place.id) : null;
    let disabled = false;
    let hint: string;
    let note: string | undefined;
    const isAlbum = props.row.kind === 'album';
    if (check && check.ok === false && check.why === 'last_copy') {
      disabled = true;
      hint = t(cell.value?.onlyHereYandex ? 'qcOptLastYandex' : 'qcOptLast');
    } else if (isAlbum) {
      // The service does not remove album files at all: no word about freed space.
      hint = t(mode === 'on_demand' ? 'qcOptAlbumOnDemand' : 'qcOptHiddenHint');
    } else if (releases && haveBytes.value > 0) {
      // This computer's service deletes a dropped file at once when the hub holds its bytes; a file whose only
      // other copy is on another device goes to its trash for 30 days (unknown → trash). So: row fully on the hub →
      // no trash note; otherwise the partial note. Other devices' service version is not known: the old cautious
      // note stays for them (a phone agent is not known to differ either).
      const computer = props.isThisComputer || props.place.kind === 'pc' || props.place.kind === 'home';
      const key = mode === 'on_demand'
        ? (computer ? 'qcOptOnDemandRemoves' : 'qcOptOnDemandRemovesDev')
        : (computer ? 'qcOptHiddenRemoves' : 'qcOptHiddenRemovesDev');
      hint = t(key).replace('{size}', formatBytes(haveBytes.value));
      if (!props.isThisComputer) note = t('qcOptTrashNote');
      else if (!fullyOnHub.value) note = t('qcOptTrashNotePartial');
    } else {
      hint = t(mode === 'on_demand' ? 'qcOptOnDemandHint' : 'qcOptHiddenHint');
    }
    return { mode, title: t(titleKey), hint, note, disabled, check };
  });
});

function previewFor(o: Option): number | null {
  if (!props.isThisComputer) return null;
  if (o.mode === 'full') return Math.max(0, props.row.bytes - haveBytes.value);
  // Lower modes: this computer's service deletes at once what the hub already holds, so only a row fully on the
  // hub may promise free space (negative = bytes freed, same convention as `full` adding bytes). Part / none /
  // unknown on the hub → some files go to the 30-day trash: no promise (null). Albums keep their files.
  if (props.row.kind === 'album' || !fullyOnHub.value || haveBytes.value <= 0) return null;
  return -haveBytes.value;
}
function onPreview(o: Option | null) {
  emit('preview', o && !o.disabled ? previewFor(o) : null);
}
function pick(o: Option) {
  if (o.disabled || o.mode === current.value) return;
  emit('choose', { mode: o.mode, check: o.check });
}

function onKey(e: KeyboardEvent) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = Array.from(root.value?.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])') ?? []);
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(document.activeElement as HTMLElement);
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
}

onMounted(() => {
  const el = root.value?.querySelector<HTMLElement>('[aria-checked="true"]:not([disabled])')
    ?? root.value?.querySelector<HTMLElement>('[role="radio"]:not([disabled])');
  el?.focus({ preventScroll: true });
});
</script>

<template>
  <div ref="root" class="pp" data-place-popover @keydown="onKey" @pointerleave="onPreview(null)">
    <h3 class="pp-h" data-pp-title>{{ t('qcPopTitle').replace('{row}', rowTitle).replace('{place}', place.name) }}</h3>
    <div role="radiogroup" :aria-label="rowTitle" class="opts">
      <button
        v-for="o in options"
        :key="o.mode"
        type="button"
        class="opt"
        role="radio"
        :aria-checked="o.mode === current"
        :disabled="o.disabled"
        :data-opt="o.mode"
        @click="pick(o)"
        @pointerenter="onPreview(o)"
        @focus="onPreview(o)"
        @blur="onPreview(null)"
      >
        <b>{{ o.title }}</b>
        <small :data-opt-hint="o.mode">{{ o.hint }}</small>
        <small v-if="o.note" class="note" :data-opt-note="o.mode">{{ o.note }}</small>
      </button>
    </div>
    <button v-if="canFree" type="button" class="mv" aria-haspopup="dialog" data-free @click="emit('free')">{{ t('qcFreeItem') }}</button>
    <button v-if="canMove" type="button" class="mv" aria-haspopup="dialog" data-move @click="emit('move')">{{ t('qcMoveItem') }}</button>
    <p v-if="cell?.mode && row.places[place.id]?.state === 'partial'" class="foot" data-pp-partial>{{ t('qcPopPartial') }}</p>
    <p v-if="nestedDiffers" class="foot" data-pp-nested>{{ t('qcNestedDiffer') }}</p>
    <p v-if="!place.online" class="foot" data-pp-offline>{{ t('qcPopOffline') }}</p>
  </div>
</template>

<style scoped>
.pp { display: flex; flex-direction: column; gap: 8px; padding: 12px; min-width: 280px; max-width: 360px; }
.pp-h { margin: 0; font-size: 14px; font-weight: 600; }
.opts { display: flex; flex-direction: column; gap: 4px; }
.opt { display: flex; flex-direction: column; gap: 2px; align-items: flex-start; min-height: 52px; padding: 8px 12px; border-radius: var(--radius-sm, 8px); border: 1px solid transparent; background: none; color: var(--ui-text); font: inherit; text-align: left; cursor: pointer; }
.opt b { font-size: 14px; font-weight: 600; }
.opt small.note { font-style: italic; }
.opt small { font-size: 12.5px; color: var(--ui-text-muted); line-height: 1.35; }
.opt:hover:not(:disabled) { background: var(--ui-surface-subtle); }
.opt[aria-checked='true'] { border-color: var(--ui-glass-accent-border, var(--ui-text-muted)); background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); }
.opt:disabled { opacity: 0.55; cursor: not-allowed; }
.opt:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 1px; }
.mv { min-height: 44px; padding: 8px 12px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: none; color: var(--ui-text); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.mv:hover { background: var(--ui-surface-subtle); }
.mv:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 1px; }
.foot { margin: 0; padding: 0 4px; font-size: 12.5px; color: var(--ui-text-muted); }
</style>
