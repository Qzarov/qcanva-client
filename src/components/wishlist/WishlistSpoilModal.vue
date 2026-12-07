<template>
  <UiModal ref="modal" class="wl-modal" backdrop-class="wl-modal-backdrop" :label="t('wlSpoilQuestion')" @close="emit('cancel')" @keydown.tab="trapTab">
    <header class="wl-modal-head">
      <h2>{{ t('wlSpoilQuestion') }}</h2>
      <UiIconButton :label="t('wlClose')" variant="clear" class="wl-close-btn" data-testid="modal-close" @click="emit('cancel')">
        <X :size="20" aria-hidden="true" />
      </UiIconButton>
    </header>
    <p class="wl-spoil-item">{{ itemTitle }}</p>
    <div class="wl-spoil-actions">
      <UiButton variant="primary" data-spoil="cancel" data-autofocus @click="emit('cancel')">{{ t('wlSpoilNo') }}</UiButton>
      <UiButton variant="subtle" data-spoil="status" @click="emit('status')">{{ t('wlSpoilStatus') }}</UiButton>
      <UiButton variant="danger" data-spoil="who" @click="emit('who')">{{ t('wlSpoilWho') }}</UiButton>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { X } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import UiButton from '../ui/UiButton.vue';
import UiIconButton from '../ui/UiIconButton.vue';
import UiModal from '../ui/UiModal.vue';
import { useWishlistDialog } from './useWishlistDialog';

/** Asks before a gift's status or givers are revealed; only emits - the board calls the API. */
defineProps<{ itemTitle: string }>();
const emit = defineEmits<{ cancel: []; status: []; who: [] }>();
const { t } = useI18n();

const modal = ref<{ root: HTMLElement | null } | null>(null);
const { trapTab } = useWishlistDialog(modal, () => emit('cancel'));
</script>
