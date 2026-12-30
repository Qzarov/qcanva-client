<script setup lang="ts">
import { computed } from 'vue';
import { TriangleAlert } from '@lucide/vue';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import type { HeldFolder } from '../../desktop/heldFolders';

const props = defineProps<{ folders: HeldFolder[] }>();
const { t } = useI18n();

/** A function in `replace` keeps `$` in a name as it is. */
const put = (text: string, key: string, value: string) => text.split(key).join(value);

function reason(f: HeldFolder): string {
  const file = f.kind === 'file';
  if (f.owner === 'other') return put(t(file ? 'qcHeldOtherFile' : 'qcHeldOther'), '{name}', f.name);
  const key: MessageKey = f.owner === 'own' ? 'qcHeldOwn' : f.owner === 'moved' ? 'qcHeldMoved' : 'qcHeldPlain';
  const item = put(t(file ? 'qcHeldItemFile' : f.kind === 'folder' ? 'qcHeldItemFolder' : 'cupQuotedName'), '{name}', f.name);
  if (f.rulesUnavailable) return put(t('qcHeldRulesUnavailable'), '{item}', item);
  if (f.owner === 'moved' && f.source) return put(put(t('qcHeldWaits'), '{item}', item), '{source}', f.source);
  return put(put(t(key), '{item}', item), '{rest}', t(file ? 'qcHeldStaysFile' : 'qcHeldStays'));
}

/** What the person can do. */
function action(f: HeldFolder): string {
  if (f.rulesUnavailable) return t('qcHeldActionRetry');
  if (f.owner === 'moved') return f.source ? put(t('qcHeldActionMoved'), '{source}', f.source) : t('qcHeldActionMovedAny');
  if (f.owner === 'other') return t(f.kind === 'file' ? 'qcHeldActionFile' : 'qcHeldAction');
  return t('qcHeldActionAny');
}

const label = computed(() => t(props.folders.some((f) => f.kind === 'file') ? 'qcHeldLabelAny' : 'qcHeldLabel'));
</script>

<template>
  <section class="held" :aria-label="label" data-held>
    <TriangleAlert class="held-mark" :size="22" aria-hidden="true" />
    <ul class="held-list">
      <li v-for="(f, i) in folders" :key="`${f.path}|${f.name}|${i}`" data-held-folder>
        <p class="held-text">{{ reason(f) }}</p>
        <p class="held-text">{{ action(f) }}</p>
        <p v-if="f.path" class="held-path">{{ f.path }}</p>
        <p v-if="f.foundAt" class="held-path">{{ put(t('qcHeldFoundAt'), '{path}', f.foundAt) }}</p>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.held {
  display: flex;
  gap: 12px;
  min-width: 0;
  padding: 14px 16px;
  border-radius: var(--radius-md, 12px);
  border: 1px solid var(--ui-warning);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
}
.held-mark { flex: none; color: var(--ui-warning-foreground, var(--ui-warning)); margin-top: 2px; }
.held-list { flex: 1 1 0; min-width: 0; margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 12px; }
.held-text, .held-path { margin: 0; font-size: 13.5px; line-height: 1.45; overflow-wrap: anywhere; }
.held-path { font-size: 13px; color: var(--ui-text-muted); }
</style>
