<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useI18n } from '../../composables/useI18n';
import { moveBlockedText, moveStateText, moveStopHint, moveStopLines } from '../../storage-control/moveUi';
import type { Move } from '../../storage-control/useMoves';
import { formatBytes, formatFiles } from '../../utils/deviceStatus';

/** One move as the hub reports it. Offers only «cancel» (before releasing) and hiding an ended one. */
const props = defineProps<{
  move: Move;
  /** Folder name; empty when the hub did not say which folder. */
  folder: string;
  from: string;
  to: string;
  busy?: boolean;
  /** `features.drop`: without it the hub removes nothing that was uploaded. */
  drop?: boolean;
}>();
const emit = defineEmits<{ cancel: []; dismiss: [] }>();

const { t, locale } = useI18n();
const over = computed(() => ['done', 'failed', 'cancelled'].includes(props.move.state));
const releasing = computed(() => props.move.state === 'releasing');
const cancellable = computed(() => !over.value && ['copying', 'verified', 'releasing'].includes(props.move.state));

/* Stopping a releasing move changes the source back: asked first. */
const asking = ref(false);
const card = ref<HTMLElement | null>(null);
const stopBtn = ref<HTMLButtonElement | null>(null);
const keepBtn = ref<HTMLButtonElement | null>(null);
const question = computed(() => moveStopLines(props.move, t, props.from, props.to, props.drop));
/** Before releasing «cancel» asks nothing: what it does to the folder is said beside it. */
const hint = computed(() => (cancellable.value && !releasing.value ? moveStopHint(props.move, t, props.from, props.to, props.drop) : null));
const hintId = computed(() => `mv-stop-hint-${props.move.id}`);
function stop() {
  if (!releasing.value) { emit('cancel'); return; }
  asking.value = true;
  void nextTick(() => keepBtn.value?.focus());
}
function keep() {
  asking.value = false;
  void nextTick(() => stopBtn.value?.focus());
}
function confirmStop() {
  // The buttons go away and «stop» is disabled while the hub is asked: the card holds the focus.
  card.value?.focus();
  asking.value = false;
  emit('cancel');
}
const state = computed(() => moveStateText(props.move, t, props.from, props.to, props.drop));
/** What the move leaves on the source: kept apart from anything that reads as freed space. */
const leftovers = computed(() => {
  const m = props.move;
  if ((m.state !== 'releasing' && m.state !== 'done') || !m.leftOnSourceFiles) return '';
  return t(m.from.kind === 'hub' ? 'qcMoveLeftHub' : 'qcMoveLeft')
    .replace('{from}', props.from)
    .replace('{files}', formatFiles(m.leftOnSourceFiles, locale.value, t))
    .replace('{size}', formatBytes(m.leftOnSourceBytes));
});
const lost = computed(() => (props.move.lostFiles
  ? t('qcMoveLost').replace('{files}', formatFiles(props.move.lostFiles, locale.value, t))
  : ''));
const counts = computed(() => {
  const p = props.move.progress;
  return t('qcMoveProgress')
    .replace('{done}', String(p.verifiedFiles)).replace('{total}', String(p.files))
    .replace('{doneSize}', formatBytes(p.verifiedBytes)).replace('{totalSize}', formatBytes(p.bytes));
});
</script>

<template>
  <article ref="card" class="mv" tabindex="-1" :data-move-progress="move.id" :data-move-state="move.state">
    <h3 class="mv-h">{{ folder || t('qcMoveFolder') }} · {{ from }} → {{ to }}</h3>
    <div class="mv-live" role="status">
      <p class="mv-t">{{ state }}</p>
      <p v-if="!over && move.blockedBy" class="mv-w" data-move-blocked>{{ moveBlockedText(move, t) }}</p>
      <p v-if="!over && (move.stuckFiles ?? 0) > 0 && move.blockedBy !== 'source_not_freeing'" class="mv-w" data-move-stuck>{{ t('qcMoveStuck').replace('{n}', String(move.stuckFiles)) }}</p>
      <p v-if="leftovers" class="mv-w" data-move-leftovers>{{ leftovers }}</p>
    </div>
    <p v-if="lost" class="mv-lost" role="alert" data-move-lost>{{ lost }}</p>
    <template v-if="!over">
      <progress class="mv-bar" :max="move.progress.bytes || 1" :value="move.progress.verifiedBytes" :aria-label="counts" />
      <p class="mv-s">{{ counts }}</p>
    </template>
    <div v-if="cancellable && releasing && asking" class="mv-ask" @keydown.esc.stop.prevent="keep">
      <p class="mv-w" data-move-stop-text><span v-for="(line, i) in question" :key="i" class="mv-line">{{ line + ' ' }}</span></p>
      <div class="mv-a">
        <button ref="keepBtn" type="button" class="btn" data-move-stop-no @click="keep">{{ t('qcMoveStopNo') }}</button>
        <button type="button" class="btn" :disabled="busy" data-move-stop-yes @click="confirmStop">{{ t('qcMoveStopYes') }}</button>
      </div>
    </div>
    <p v-if="hint" :id="hintId" class="mv-s" data-move-stop-hint>{{ hint }}</p>
    <button v-if="cancellable && !(releasing && asking)" ref="stopBtn" type="button" class="btn" :aria-describedby="hint ? hintId : undefined" :disabled="busy" data-move-stop @click="stop">{{ t(releasing ? 'qcMoveStopYes' : 'qcMoveCancel') }}</button>
    <button v-if="over" type="button" class="btn" data-move-dismiss @click="emit('dismiss')">{{ t('qcMoveDismiss') }}</button>
  </article>
</template>

<style scoped>
.mv { display: flex; flex-direction: column; gap: 6px; padding: 12px; border: 1px solid var(--ui-border); border-radius: var(--radius-md, 12px); background: var(--ui-surface-subtle); min-width: 0; }
.mv-live { display: flex; flex-direction: column; gap: 6px; }
.mv-h { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.mv-t, .mv-s, .mv-w { margin: 0; font-size: 13.5px; line-height: 1.4; }
.mv-s { color: var(--ui-text-muted); font-variant-numeric: tabular-nums; }
.mv-w { color: var(--ui-warning-foreground, var(--ui-warning)); }
.mv-lost { margin: 0; padding: 8px 10px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-danger); color: var(--ui-danger-foreground); font-size: 13.5px; font-weight: 600; line-height: 1.4; }
.mv-ask { display: flex; flex-direction: column; gap: 8px; }
.mv-line { display: block; }
.mv-line + .mv-line { margin-top: 4px; }
.mv-a { display: flex; flex-wrap: wrap; gap: 8px; }
.mv:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.mv-bar { width: 100%; height: 6px; accent-color: var(--ui-success); }
.btn { align-self: flex-start; min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: transparent; color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
