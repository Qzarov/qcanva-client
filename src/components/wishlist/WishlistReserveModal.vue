<template>
  <UiModal ref="modal" class="wl-modal" backdrop-class="wl-modal-backdrop" :label="t('wlReserveTitle')" @close="emit('close')" @keydown.tab="trapTab">
    <header class="wl-modal-head">
      <h2>{{ t('wlReserveTitle') }}</h2>
      <UiIconButton :label="t('wlClose')" variant="clear" class="wl-close-btn" data-testid="modal-close" @click="emit('close')">
        <X :size="20" aria-hidden="true" />
      </UiIconButton>
    </header>
    <form novalidate @submit.prevent="submit">
      <p class="wl-spoil-item">{{ itemTitle }}</p>
      <div class="wl-field">
        <label :for="nameId">{{ t('wlReserveNameLabel') }}</label>
        <UiInput
          :id="nameId"
          v-model="name"
          input-class="wl-field-control"
          :class="{ 'is-invalid': nameError }"
          data-testid="reserve-name"
          data-autofocus
          maxlength="80"
          autocomplete="given-name"
          required
          :placeholder="t('wlReserveNamePlaceholder')"
          :aria-invalid="nameError"
          :aria-describedby="nameError ? errorId : undefined"
          @input="nameError = false"
        />
        <p v-if="nameError" :id="errorId" class="wl-error" role="alert">{{ t('wlReserveNameError') }}</p>
        <span class="wl-hint">{{ t('wlReserveNameHint') }}</span>
      </div>
      <div class="wl-field">
        <label :for="noteId">{{ t('wlReserveNoteLabel') }}</label>
        <UiInput
          :id="noteId"
          v-model="note"
          input-class="wl-field-control"
          data-testid="reserve-note"
          maxlength="300"
          :placeholder="t('wlReserveNotePlaceholder')"
        />
      </div>
      <UiButton type="submit" variant="primary" block data-testid="reserve-confirm" :disabled="busy">
        <Check :size="18" aria-hidden="true" />
        <span>{{ t('wlReserveConfirm') }}</span>
      </UiButton>
    </form>
  </UiModal>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Check, X } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import { useWishlistClaims } from '../../composables/useWishlistClaims';
import UiButton from '../ui/UiButton.vue';
import UiIconButton from '../ui/UiIconButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiModal from '../ui/UiModal.vue';
import { useWishlistDialog } from './useWishlistDialog';

/** Guest reservation form. Never emits `confirm` without a name; the board calls the API. */
defineProps<{ itemTitle: string; busy?: boolean }>();
const emit = defineEmits<{ confirm: [payload: { guestName: string; guestNote: string | null }]; close: [] }>();
const { t } = useI18n();
const { getLastGuestName, setLastGuestName } = useWishlistClaims(ref(''));

const modal = ref<{ root: HTMLElement | null } | null>(null);
const { trapTab } = useWishlistDialog(modal, () => emit('close'));

const uid = Math.random().toString(36).slice(2, 9);
const nameId = `wl-reserve-name-${uid}`;
const noteId = `wl-reserve-note-${uid}`;
const errorId = `wl-reserve-error-${uid}`;
const name = ref(getLastGuestName());
const note = ref('');
const nameError = ref(false);

function submit() {
  const guestName = name.value.trim().slice(0, 80);
  if (!guestName) { nameError.value = true; return; }
  setLastGuestName(guestName);
  emit('confirm', { guestName, guestNote: note.value.trim().slice(0, 300) || null });
}
</script>
