<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import UiModal from '../ui/UiModal.vue';
import { useI18n } from '../../composables/useI18n';
import { confirmText } from '../../storage-control/releaseDecision';

/** The question before a copy is removed: shared by Q Control and the folder menu, so both ask the same thing. */
const props = defineProps<{
  kind: 'warn' | 'unknown';
  offline: readonly string[];
  /** «Folder — computer»: what exactly is about to lose its copy. */
  subtitle: string;
}>();
const emit = defineEmits<{ cancel: []; go: [] }>();

const { t } = useI18n();
const cancelBtn = ref<HTMLButtonElement | null>(null);
const text = computed(() => confirmText(props.kind, props.offline, t));

// The safe choice gets the focus; the modal itself does not manage it.
onMounted(() => { void nextTick().then(() => nextTick()).then(() => cancelBtn.value?.focus()); });
</script>

<template>
  <UiModal :label="t('qcWarnTitle')" @close="emit('cancel')">
    <div class="dlg" data-sc-confirm :data-confirm-kind="kind">
      <h2 class="dlg-h">{{ t('qcWarnTitle') }}</h2>
      <p class="dlg-s">{{ subtitle }}</p>
      <p class="dlg-t" data-sc-confirm-text>{{ text }}</p>
      <div class="dlg-a">
        <button ref="cancelBtn" type="button" class="btn" data-sc-confirm-cancel @click="emit('cancel')">{{ t('qcConfirmCancel') }}</button>
        <button type="button" class="btn danger" data-sc-confirm-go @click="emit('go')">{{ t('qcConfirmGo') }}</button>
      </div>
    </div>
  </UiModal>
</template>

<style scoped>
.dlg { display: flex; flex-direction: column; gap: 10px; padding: 20px; max-width: 440px; }
.dlg-h { margin: 0; font-size: 18px; }
.dlg-s { margin: 0; font-size: 13px; color: var(--ui-text-muted); }
.dlg-t { margin: 0; font-size: 14.5px; line-height: 1.5; }
.dlg-a { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.btn { min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.danger { border-color: var(--ui-danger); color: var(--ui-danger-foreground); }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
