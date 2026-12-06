<template>
  <UiModal ref="modal" class="wl-modal" backdrop-class="wl-modal-backdrop" :label="t('wlHeaderModalTitle')" @close="emit('close')" @keydown.tab="trapTab">
    <header class="wl-modal-head">
      <h2>{{ t('wlHeaderModalTitle') }}</h2>
      <UiIconButton :label="t('wlClose')" variant="clear" class="wl-close-btn" data-testid="modal-close" @click="emit('close')">
        <X :size="20" aria-hidden="true" />
      </UiIconButton>
    </header>
    <form novalidate @submit.prevent="submit">
      <div class="wl-field">
        <label :for="`${uid}-title`">{{ t('wlHeaderTitleLabel') }}</label>
        <UiInput
          :id="`${uid}-title`"
          v-model="titleText"
          input-class="wl-field-control"
          :class="{ 'is-invalid': titleError }"
          data-testid="header-title"
          data-autofocus
          maxlength="160"
          :aria-invalid="titleError"
          @input="titleError = false"
        />
        <p v-if="titleError" class="wl-error" role="alert">{{ t('wlHeaderTitleError') }}</p>
      </div>
      <div class="wl-field">
        <label :for="`${uid}-date`">{{ t('wlHeaderDateLabel') }}</label>
        <UiInput :id="`${uid}-date`" v-model="date" input-class="wl-field-control" type="date" data-testid="header-date" />
      </div>
      <div class="wl-field">
        <label :for="`${uid}-note`">{{ t('wlHeaderNoteLabel') }}</label>
        <UiTextarea
          :id="`${uid}-note`"
          ref="noteField"
          v-model="note"
          textarea-class="wl-field-control wl-textarea-control is-autogrow"
          data-testid="header-note"
          :maxlength="NOTE_LIMIT"
          @input="grow"
        />
        <span v-if="note.length >= NOTE_LIMIT - 1000" class="wl-counter" :class="{ 'is-near-limit': note.length >= NOTE_LIMIT - 100 }" aria-live="polite">
          {{ note.length }} / {{ NOTE_LIMIT }}
        </span>
      </div>
      <UiButton type="submit" variant="primary" block data-testid="header-save" :disabled="busy">{{ t('wlSave') }}</UiButton>
    </form>
  </UiModal>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import { X } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import UiButton from '../ui/UiButton.vue';
import UiIconButton from '../ui/UiIconButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiModal from '../ui/UiModal.vue';
import UiTextarea from '../ui/UiTextarea.vue';
import { useWishlistDialog } from './useWishlistDialog';

const NOTE_LIMIT = 10000;
const props = defineProps<{ title: string; eventDate: string | null; description: string; busy?: boolean }>();
const emit = defineEmits<{ save: [payload: { title: string; eventDate: string | null; description: string }]; close: [] }>();
const { t } = useI18n();

const modal = ref<{ root: HTMLElement | null } | null>(null);
const { trapTab } = useWishlistDialog(modal, () => emit('close'));

const uid = `wl-header-${Math.random().toString(36).slice(2, 9)}`;
const titleText = ref(props.title);
const date = ref(props.eventDate ? props.eventDate.slice(0, 10) : '');
const note = ref(props.description);
const titleError = ref(false);
const noteField = ref<{ field: HTMLTextAreaElement | null } | null>(null);

function grow() {
  const el = noteField.value?.field;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  el.style.overflowY = el.scrollHeight > 320 ? 'auto' : 'hidden';
}
onMounted(() => nextTick(grow));

function submit() {
  const title = titleText.value.trim();
  if (!title || title.length > 160) { titleError.value = true; return; }
  emit('save', { title, eventDate: date.value || null, description: note.value.slice(0, NOTE_LIMIT) });
}
</script>
