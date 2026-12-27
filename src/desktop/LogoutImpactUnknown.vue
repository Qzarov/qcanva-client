<script setup lang="ts">
import { useI18n } from '../composables/useI18n';

/** Said when the hub could not be asked which files would lose copies: not knowing is not «safe». */
defineProps<{
  rechecking: boolean;
  /** Id of a warning on screen that already says the check failed: the button alone stays, described by it. */
  explainedBy?: string;
  /** Id of the sentence, for the dialog's description. */
  textId?: string;
}>();
const emit = defineEmits<{ recheck: [] }>();
const { t } = useI18n();
</script>

<template>
  <div class="unknown" data-impact-unknown>
    <p v-if="!explainedBy" :id="textId" class="text" role="alert">{{ t('qcLogoutLosesUnknown') }}</p>
    <button type="button" class="again" data-impact-recheck :disabled="rechecking" :aria-busy="rechecking" :aria-describedby="explainedBy" @click="emit('recheck')">{{ t('qcActRecheck') }}</button>
  </div>
</template>

<style scoped>
.unknown { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.text { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ui-warning-foreground, var(--ui-warning)); }
.again { min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.again:disabled { opacity: 0.5; cursor: progress; }
.again:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
