<template>
  <!-- Adding a folder to a space, on a computer: the Add window's look - a
       heading and square tiles, one per place the folder comes from. -->
  <UiModal
    ref="modalRef"
    class="dashboard-modal dashboard-add-dialog space-add-dialog"
    backdrop-class="dashboard-modal-backdrop dashboard-add-backdrop"
    :label="t('spaceAddFolder')"
    data-space-add-dialog
    tabindex="-1"
    @close="emit('close')"
  >
    <header class="dashboard-modal-head dashboard-add-head">
      <h3>{{ t('spaceAddFolder') }}</h3>
      <button type="button" class="dashboard-modal-close" :aria-label="t('close')" @click="emit('close')"><X :size="18" aria-hidden="true" /></button>
    </header>
    <div class="dashboard-add-grid">
      <button type="button" class="dashboard-add-option" data-space-add-qspace @click="emit('pick', 'qspace')">
        <span class="dashboard-add-option-icon" aria-hidden="true"><HardDrive :size="22" /></span>
        <strong>{{ t('qSpace') }}</strong>
      </button>
      <button type="button" class="dashboard-add-option" data-space-add-yandex @click="emit('pick', 'yandex')">
        <span class="dashboard-add-option-icon" aria-hidden="true"><Cloud :size="22" /></span>
        <strong>{{ t('yandexDisk') }}</strong>
      </button>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Cloud, HardDrive, X } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import UiModal from '../ui/UiModal.vue';

const emit = defineEmits<{ pick: [source: 'qspace' | 'yandex']; close: [] }>();
const { t } = useI18n();
const modalRef = ref<InstanceType<typeof UiModal> | null>(null);
onMounted(() => {
  // Esc closes it: the dialog takes the focus.
  modalRef.value?.dialogEl?.focus();
});
</script>

<style>
/* Two tiles, not the Add window's row: as wide as they are. */
.ui-modal.space-add-dialog[data-space-add-dialog] {
  width: auto;
  min-width: min(320px, calc(100vw - 32px));
  padding: 0;
}
@media (max-width: 640px) {
  .ui-modal.space-add-dialog[data-space-add-dialog] {
    width: 100%;
  }
}
</style>
