<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../../composables/useI18n';
import { moveBlockedText, moveStateText } from '../../storage-control/moveUi';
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
}>();
const emit = defineEmits<{ cancel: []; dismiss: [] }>();

const { t, locale } = useI18n();
const over = computed(() => ['done', 'failed', 'cancelled'].includes(props.move.state));
const cancellable = computed(() => props.move.state === 'copying' || props.move.state === 'verified');
const state = computed(() => moveStateText(props.move, t, props.from, props.to));
/** What the move leaves on the source: kept apart from anything that reads as freed space. */
const leftovers = computed(() => {
  const m = props.move;
  if ((m.state !== 'releasing' && m.state !== 'done') || !m.leftOnSourceFiles) return '';
  return t(m.from.kind === 'hub' ? 'qcMoveLeftHub' : 'qcMoveLeft')
    .replace('{from}', props.from)
    .replace('{files}', formatFiles(m.leftOnSourceFiles, locale.value, t))
    .replace('{size}', formatBytes(m.leftOnSourceBytes));
});
const counts = computed(() => {
  const p = props.move.progress;
  return t('qcMoveProgress')
    .replace('{done}', String(p.verifiedFiles)).replace('{total}', String(p.files))
    .replace('{doneSize}', formatBytes(p.verifiedBytes)).replace('{totalSize}', formatBytes(p.bytes));
});
</script>

<template>
  <article class="mv" :data-move-progress="move.id" :data-move-state="move.state">
    <h3 class="mv-h">{{ folder || t('qcMoveFolder') }} · {{ from }} → {{ to }}</h3>
    <div class="mv-live" role="status">
      <p class="mv-t">{{ state }}</p>
      <p v-if="!over && move.blockedBy" class="mv-w" data-move-blocked>{{ moveBlockedText(move, t) }}</p>
      <p v-if="!over && (move.stuckFiles ?? 0) > 0 && move.blockedBy !== 'source_not_freeing'" class="mv-w" data-move-stuck>{{ t('qcMoveStuck').replace('{n}', String(move.stuckFiles)) }}</p>
      <p v-if="leftovers" class="mv-w" data-move-leftovers>{{ leftovers }}</p>
    </div>
    <template v-if="!over">
      <progress class="mv-bar" :max="move.progress.bytes || 1" :value="move.progress.verifiedBytes" :aria-label="counts" />
      <p class="mv-s">{{ counts }}</p>
      <p v-if="move.state === 'releasing'" class="mv-s" data-move-nocancel>{{ t('qcMoveNoCancel') }}</p>
    </template>
    <button v-if="cancellable" type="button" class="btn" :disabled="busy" data-move-stop @click="emit('cancel')">{{ t('qcMoveCancel') }}</button>
    <button v-else-if="over" type="button" class="btn" data-move-dismiss @click="emit('dismiss')">{{ t('qcMoveDismiss') }}</button>
  </article>
</template>

<style scoped>
.mv { display: flex; flex-direction: column; gap: 6px; padding: 12px; border: 1px solid var(--ui-border); border-radius: var(--radius-md, 12px); background: var(--ui-surface-subtle); min-width: 0; }
.mv-live { display: flex; flex-direction: column; gap: 6px; }
.mv-h { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.mv-t, .mv-s, .mv-w { margin: 0; font-size: 13.5px; line-height: 1.4; }
.mv-s { color: var(--ui-text-muted); font-variant-numeric: tabular-nums; }
.mv-w { color: var(--ui-warning-foreground, var(--ui-warning)); }
.mv-bar { width: 100%; height: 6px; accent-color: var(--ui-success); }
.btn { align-self: flex-start; min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: transparent; color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
