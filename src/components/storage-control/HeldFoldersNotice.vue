<script setup lang="ts">
import { TriangleAlert } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import type { HeldFolder } from '../../desktop/heldFolders';

defineProps<{ folders: HeldFolder[] }>();
const { t } = useI18n();

const reason = (f: HeldFolder) => t(f.owner === 'other' ? 'qcHeldOther' : f.owner === 'own' ? 'qcHeldOwn' : 'qcHeldPlain')
  // A function, so that `$` in a folder name is kept as it is.
  .replace('{name}', () => f.name);
</script>

<template>
  <section class="held" :aria-label="t('qcHeldLabel')" data-held>
    <TriangleAlert class="held-mark" :size="22" aria-hidden="true" />
    <ul class="held-list">
      <li v-for="(f, i) in folders" :key="`${f.path}|${f.name}|${i}`" data-held-folder>
        <p class="held-text">{{ reason(f) }}</p>
        <p class="held-text">{{ t(f.owner === 'other' ? 'qcHeldAction' : 'qcHeldActionAny') }}</p>
        <p v-if="f.path" class="held-path">{{ f.path }}</p>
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
