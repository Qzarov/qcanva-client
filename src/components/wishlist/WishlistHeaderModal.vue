<template>
  <WishlistModalShell :title="t('wlHeaderModalTitle')" @close="emit('close')">
    <form novalidate @submit.prevent="submit">
      <div class="wl-field">
        <label :for="`${uid}-title`">{{ t('wlHeaderTitleLabel') }}</label>
        <input
          :id="`${uid}-title`"
          v-model="titleText"
          class="wl-input"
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
        <input :id="`${uid}-date`" v-model="date" class="wl-input" type="date" data-testid="header-date" />
      </div>
      <div class="wl-field">
        <label :for="`${uid}-note`">{{ t('wlHeaderNoteLabel') }}</label>
        <textarea
          :id="`${uid}-note`"
          ref="noteEl"
          v-model="note"
          class="wl-textarea is-autogrow"
          data-testid="header-note"
          :maxlength="NOTE_LIMIT"
          @input="grow"
        />
        <span v-if="note.length >= NOTE_LIMIT - 1000" class="wl-counter" :class="{ 'is-near-limit': note.length >= NOTE_LIMIT - 100 }" aria-live="polite">
          {{ note.length }} / {{ NOTE_LIMIT }}
        </span>
      </div>
      <button type="submit" class="wl-btn wl-btn-primary wl-btn-block" data-testid="header-save" :disabled="busy">{{ t('wlSave') }}</button>
    </form>
  </WishlistModalShell>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import { useI18n } from '../../composables/useI18n';
import WishlistModalShell from './WishlistModalShell.vue';

const NOTE_LIMIT = 10000;
const props = defineProps<{ title: string; eventDate: string | null; description: string; busy?: boolean }>();
const emit = defineEmits<{ save: [payload: { title: string; eventDate: string | null; description: string }]; close: [] }>();
const { t } = useI18n();

const uid = `wl-header-${Math.random().toString(36).slice(2, 9)}`;
const titleText = ref(props.title);
const date = ref(props.eventDate ? props.eventDate.slice(0, 10) : '');
const note = ref(props.description);
const titleError = ref(false);
const noteEl = ref<HTMLTextAreaElement | null>(null);

function grow() {
  const el = noteEl.value;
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
