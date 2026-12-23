<template>
  <UiModal
    v-if="entry"
    :key="entry.id"
    ref="modalRef"
    class="app-dialog"
    backdrop-class="app-dialog-backdrop"
    :role="entry.kind === 'prompt' ? 'dialog' : 'alertdialog'"
    aria-labelledby="app-dialog-title"
    :aria-describedby="entry.message ? 'app-dialog-message' : undefined"
    :data-app-dialog="entry.kind"
    :body-scroll="false"
    @close="dismissAppDialog"
    @keydown.tab="trapTab"
  >
    <form class="app-dialog-form ui-modal-scroll" @submit.prevent="confirm">
      <h2 id="app-dialog-title">{{ entry.title }}</h2>
      <p v-if="entry.message" id="app-dialog-message">{{ entry.message }}</p>
      <input
        v-if="entry.kind === 'prompt'"
        ref="field"
        v-model="text"
        class="app-dialog-field"
        type="text"
        :placeholder="entry.placeholder"
        :maxlength="entry.maxLength"
        :aria-label="entry.title"
        autocomplete="off"
      />
      <div class="app-dialog-actions">
        <button v-if="entry.kind !== 'alert'" ref="cancelButton" type="button" class="btn-ghost" data-app-dialog-cancel @click="dismissAppDialog">
          {{ entry.cancelLabel || t('cancel') }}
        </button>
        <button
          ref="confirmButton"
          type="submit"
          class="btn-primary"
          :class="{ 'app-dialog-danger': entry.danger }"
          data-app-dialog-confirm
          :disabled="entry.kind === 'prompt' && !text.trim()"
        >{{ entry.confirmLabel || t('dialogOk') }}</button>
      </div>
    </form>
  </UiModal>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { currentAppDialog as entry, dismissAppDialog } from '../composables/appDialog';
import { useI18n } from '../composables/useI18n';
import UiModal from './ui/UiModal.vue';

/**
 * Draws the app's confirm / alert / prompt (see composables/appDialog.ts).
 * Looks and behaves like the character sheet's dialogs: a solid window in the
 * middle of the screen, closed by Esc, the backdrop and the system Back.
 */
const { t } = useI18n();
const text = ref('');
const modalRef = ref<InstanceType<typeof UiModal> | null>(null);
const field = ref<HTMLInputElement | null>(null);
const cancelButton = ref<HTMLButtonElement | null>(null);
const confirmButton = ref<HTMLButtonElement | null>(null);

const confirm = () => {
  const open = entry.value;
  if (!open) return;
  if (open.kind !== 'prompt') open.settle(true);
  else if (text.value.trim()) open.settle(text.value.trim());
};

let previousFocus: HTMLElement | null = null;
watch(entry, async (open, previous) => {
  if (open && !previous) {
    previousFocus = document.activeElement as HTMLElement | null;
  }
  if (!open) {
    if (previousFocus?.isConnected) previousFocus.focus();
    previousFocus = null;
    return;
  }
  text.value = open.value ?? '';
  await nextTick();
  if (open.kind === 'prompt') { field.value?.focus(); field.value?.select(); }
  // Enter must not delete anything by itself: a destructive question starts on "Cancel".
  else if (open.danger) cancelButton.value?.focus();
  else confirmButton.value?.focus();
}, { immediate: true, flush: 'post' });

const trapTab = (event: KeyboardEvent) => {
  const elements = Array.from(modalRef.value?.dialogEl?.querySelectorAll<HTMLElement>('input, button:not(:disabled)') ?? []);
  const first = elements[0], last = elements[elements.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
};
</script>

<style scoped>
.app-dialog-form {
  display: grid;
  gap: 0;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
.app-dialog-form h2 {
  margin: 0;
  padding: 14px 18px 12px;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
}
.app-dialog-form p {
  margin: 0;
  padding: 14px 18px 0;
  font-size: 14px;
  line-height: 1.45;
  color: var(--ui-text-secondary);
  overflow-wrap: anywhere;
  white-space: pre-line;
}
.app-dialog-field {
  width: calc(100% - 36px);
  margin: 14px 18px 0;
  box-sizing: border-box;
  min-height: 40px;
  padding: 8px 10px;
  font: inherit;
  font-size: 15px;
  color: var(--ui-text);
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  border-radius: 9px;
  background: var(--ui-surface-subtle);
  outline: none;
  transition: border-color .15s, box-shadow .15s;
}
.app-dialog-field:focus { border-color: var(--ui-glass-accent-border); box-shadow: 0 0 0 3px var(--ui-glass-accent-bg); }
.app-dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
  padding: 12px 16px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
}
/* width:auto - the app's phone rule stretches .btn-primary / .btn-ghost to 100%. */
.app-dialog-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  flex: 0 1 auto;
  width: auto;
  min-width: 84px;
  min-height: 36px;
  padding: 8px 14px;
  border-radius: 9px;
  font-size: 13.5px;
}
.app-dialog-actions .btn-ghost {
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
}
.app-dialog-actions .btn-ghost:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover);
}
.app-dialog-actions .btn-primary {
  border: 1px solid transparent;
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  color: var(--ui-modal-cta-on, #06180a);
  font-weight: 600;
}
.app-dialog-actions .btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
}
.app-dialog-actions button:disabled { opacity: .45; cursor: default; }
.app-dialog-actions button:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
.app-dialog-actions .app-dialog-danger { background: var(--ui-danger); color: var(--ui-danger-on); border-color: transparent; }
.app-dialog-actions .app-dialog-danger:hover { border-color: var(--ui-danger-foreground); }
.app-dialog-actions .app-dialog-danger:focus-visible { outline-color: var(--ui-danger-foreground); }

@media (max-width: 768px), (pointer: coarse) {
  .app-dialog-field {
    min-height: 46px;
    padding: 0 16px;
    border-radius: 999px;
    font-size: 16px;
  }
  .app-dialog-actions button {
    min-height: 46px;
    padding: 10px 20px;
    border-radius: 999px;
  }
}
</style>

<style>
/* Above every other window of the app: a question may be asked from inside a dialog. */
.ui-modal-backdrop.app-dialog-backdrop {
  z-index: 12000;
  padding: 16px;
}
.ui-modal.app-dialog {
  width: min(400px, 100%);
}
@media (max-width: 640px) {
  .ui-modal-backdrop.app-dialog-backdrop {
    padding: 0;
  }
  .ui-modal.app-dialog {
    width: 100%;
    --ui-modal-winter-padding-top-mobile: 28px;
  }
}
</style>
