<template>
  <WishlistModalShell :title="t('wlReserveTitle')" @close="emit('close')">
    <form novalidate @submit.prevent="submit">
      <p class="wl-spoil-item">{{ itemTitle }}</p>
      <div class="wl-field">
        <label :for="nameId">{{ t('wlReserveNameLabel') }}</label>
        <input
          :id="nameId"
          v-model="name"
          class="wl-input"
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
        <input
          :id="noteId"
          v-model="note"
          class="wl-input"
          data-testid="reserve-note"
          maxlength="300"
          :placeholder="t('wlReserveNotePlaceholder')"
        />
      </div>
      <button type="submit" class="wl-btn wl-btn-primary wl-btn-block" data-testid="reserve-confirm" :disabled="busy">
        <Check :size="18" aria-hidden="true" />
        <span>{{ t('wlReserveConfirm') }}</span>
      </button>
    </form>
  </WishlistModalShell>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Check } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import { useWishlistClaims } from '../../composables/useWishlistClaims';
import WishlistModalShell from './WishlistModalShell.vue';

/** Guest reservation form. Never emits `confirm` without a name; the board calls the API. */
defineProps<{ itemTitle: string; busy?: boolean }>();
const emit = defineEmits<{ confirm: [payload: { guestName: string; guestNote: string | null }]; close: [] }>();
const { t } = useI18n();
const { getLastGuestName, setLastGuestName } = useWishlistClaims(ref(''));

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
