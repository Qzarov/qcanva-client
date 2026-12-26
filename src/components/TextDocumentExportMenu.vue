<template>
  <div ref="root" class="text-doc-export" @keydown.esc.stop="dismiss" @focusout="onBlur">
    <button
      ref="trigger" type="button" class="btn-ghost text-doc-download-btn"
      :title="t('download')" :aria-label="t('download')" :aria-expanded="open"
      :disabled="busy" data-text-doc-file-download @click="open = !open"
    ><Download :size="17" aria-hidden="true" /></button>
    <div v-if="open" role="group" :aria-label="t('download')" class="text-doc-export-list">
      <button type="button" class="card-menu-item" @click="dismiss(); emit('markdown')">{{ t('exportMarkdown') }}</button>
      <button type="button" class="card-menu-item" @click="dismiss(); emit('export', 'pdf')">{{ t('exportPdf') }}</button>
      <button type="button" class="card-menu-item" @click="dismiss(); emit('export', 'html')">{{ t('exportHtml') }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { Download } from '@lucide/vue';
import { useI18n } from '../composables/useI18n';

defineProps<{ busy: boolean }>();
const emit = defineEmits<{ markdown: []; export: [format: 'pdf' | 'html'] }>();
const { t } = useI18n();
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const open = ref(false);

function dismiss() {
  open.value = false;
  trigger.value?.focus();
}
function onBlur(event: FocusEvent) {
  if (event.relatedTarget && !root.value?.contains(event.relatedTarget as Node)) open.value = false;
}
function outside(event: Event) {
  if (!root.value?.contains(event.target as Node)) open.value = false;
}
onMounted(() => document.addEventListener('pointerdown', outside, true));
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside, true));
</script>

<style scoped>
.text-doc-export { position: relative; }
.text-doc-export-list {
  position: absolute;
  z-index: var(--z-popover, 600);
  right: 0;
  top: calc(100% + 6px);
  width: max-content;
  padding: 6px;
  background: var(--ui-surface-elevated);
  border: 1px solid var(--ui-border);
  border-radius: var(--radius-md);
  box-shadow: var(--ui-shadow);
}
@media (max-width: 760px) {
  .text-doc-export { display: none; }
}
</style>
