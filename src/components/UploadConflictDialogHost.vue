<template>
  <div
    v-if="entry"
    :key="entry.id"
    class="upload-conflict-backdrop"
    data-upload-conflict-backdrop
    @click.self="dismiss(entry)"
    @dragover.prevent
    @drop.prevent
  >
    <section
      ref="dialog"
      class="upload-conflict-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="upload-conflict-title"
      aria-describedby="upload-conflict-body"
      tabindex="-1"
      data-upload-conflict-dialog
    >
      <h2 id="upload-conflict-title" class="upload-conflict-title">{{ dialogTitle }}</h2>

      <div id="upload-conflict-body" class="upload-conflict-body">
        <p v-if="isSingle" class="upload-conflict-text">
          {{ singleBodyText }}
        </p>

        <template v-else>
          <p class="upload-conflict-text">{{ t('uploadConflictMultiBody') }}</p>
          <ul class="upload-conflict-list" data-upload-conflict-list>
            <li
              v-for="item in visibleConflicts"
              :key="item.existingId || item.name"
              class="upload-conflict-item"
              :data-conflict-kind="item.kind"
            >
              <Lock v-if="item.kind === 'read-only-doc'" :size="15" class="upload-conflict-item-icon" aria-hidden="true" />
              <FileText v-else-if="item.kind === 'text-document'" :size="15" class="upload-conflict-item-icon" aria-hidden="true" />
              <FileIcon v-else :size="15" class="upload-conflict-item-icon" aria-hidden="true" />
              <span class="upload-conflict-item-name">{{ item.existingName || item.name }}</span>
            </li>
            <li v-if="overflowCount > 0" class="upload-conflict-item upload-conflict-item-more" data-upload-conflict-more>
              {{ t('uploadConflictMore').replace('{n}', String(overflowCount)) }}
            </li>
          </ul>
        </template>

        <div
          v-if="hasTextDoc && !allReadOnlyDoc"
          class="upload-conflict-note"
          data-upload-conflict-history-note
        >
          <History :size="15" class="upload-conflict-note-icon" aria-hidden="true" />
          <span>{{ t('uploadConflictTextDocHistoryNote') }}</span>
        </div>

        <div
          v-if="allReadOnlyDoc && !isSingle"
          class="upload-conflict-note"
          data-upload-conflict-readonly-note
        >
          <Info :size="15" class="upload-conflict-note-icon" aria-hidden="true" />
          <span>{{ t('uploadConflictAllReadOnlyNote') }}</span>
        </div>

        <div
          v-if="hasMixedReadOnlyDoc"
          class="upload-conflict-note"
          data-upload-conflict-mixed-readonly-note
        >
          <Info :size="15" class="upload-conflict-note-icon" aria-hidden="true" />
          <span>{{ t('uploadConflictMixedReadOnlyNote') }}</span>
        </div>
      </div>

      <div class="upload-conflict-actions">
        <button
          ref="cancelButton"
          type="button"
          class="btn-ghost"
          data-upload-conflict-cancel
          @click="choose(entry, 'cancel')"
        >
          {{ t('cancel') }}
        </button>
        <button
          ref="keepBothButton"
          type="button"
          :class="allReadOnlyDoc ? 'btn-primary' : 'btn-ghost'"
          data-upload-conflict-keep-both
          @click="choose(entry, 'keep-both')"
        >
          {{ t('uploadConflictKeepBoth') }}
        </button>
        <button
          ref="replaceButton"
          type="button"
          class="btn-primary"
          :disabled="allReadOnlyDoc"
          data-upload-conflict-replace
          @click="choose(entry, 'replace')"
        >
          {{ t('uploadConflictReplace') }}
        </button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { File as FileIcon, FileText, History, Info, Lock } from '@lucide/vue';
import {
  currentUploadConflictDialog as entry,
  dismissUploadConflictDialog,
  type UploadConflictChoice,
  type UploadConflictDialogEntry,
} from '../composables/uploadConflictDialog';
import { registerBackHandler } from '../composables/useBackHandler';
import { useI18n } from '../composables/useI18n';

const MAX_VISIBLE_CONFLICTS = 5;

const { t } = useI18n();
const dialog = ref<HTMLElement | null>(null);
const cancelButton = ref<HTMLButtonElement | null>(null);
const keepBothButton = ref<HTMLButtonElement | null>(null);
const replaceButton = ref<HTMLButtonElement | null>(null);

const conflicts = computed(() => entry.value?.conflicts ?? []);
const isSingle = computed(() => conflicts.value.length === 1);
const visibleConflicts = computed(() => conflicts.value.slice(0, MAX_VISIBLE_CONFLICTS));
const overflowCount = computed(() => Math.max(0, conflicts.value.length - MAX_VISIBLE_CONFLICTS));
const hasTextDoc = computed(() => conflicts.value.some((item) => item.kind === 'text-document'));
const allReadOnlyDoc = computed(
  () => conflicts.value.length > 0 && conflicts.value.every((item) => item.kind === 'read-only-doc'),
);
const hasMixedReadOnlyDoc = computed(
  () => !allReadOnlyDoc.value && conflicts.value.some((item) => item.kind === 'read-only-doc'),
);

const dialogTitle = computed(() => {
  if (isSingle.value) return t('uploadConflictSingleTitle');
  return t('uploadConflictMultiTitle').replace('{n}', String(conflicts.value.length));
});

const singleBodyText = computed(() => {
  const first = conflicts.value[0];
  const name = first?.existingName || first?.name || '';
  if (allReadOnlyDoc.value) {
    return t('uploadConflictSingleReadOnlyBody').replace('{name}', name);
  }
  return t('uploadConflictSingleBody').replace('{name}', name);
});

const choose = (activeEntry: UploadConflictDialogEntry, choice: UploadConflictChoice) => {
  if (!activeEntry || activeEntry !== entry.value) return;
  if (choice === 'replace' && allReadOnlyDoc.value) return;
  activeEntry.settle(choice);
};

const dismiss = (activeEntry: UploadConflictDialogEntry) => {
  if (!activeEntry || activeEntry !== entry.value) return;
  activeEntry.settle('cancel');
};

const onWindowKeydown = (event: KeyboardEvent) => {
  const open = entry.value;
  if (!open) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopImmediatePropagation();
    open.settle('cancel');
    return;
  }
  if (event.key !== 'Tab') return;
  const root = dialog.value;
  if (!root) return;
  const focusables = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled)'));
  if (focusables.length === 0) {
    event.preventDefault();
    root.focus();
    return;
  }
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement as HTMLElement | null;
  const inside = Boolean(active && root.contains(active));
  if (!inside || active === root) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
};

let previousFocus: HTMLElement | null = null;
let releaseBack: (() => void) | null = null;
let keydownBound = false;

const attachKeydown = () => {
  if (keydownBound || typeof window === 'undefined') return;
  window.addEventListener('keydown', onWindowKeydown, true);
  keydownBound = true;
};

const detachKeydown = () => {
  if (!keydownBound || typeof window === 'undefined') return;
  window.removeEventListener('keydown', onWindowKeydown, true);
  keydownBound = false;
};

watch(
  entry,
  async (open, previous) => {
    if (open && !previous) {
      previousFocus = document.activeElement as HTMLElement | null;
      releaseBack = registerBackHandler(dismissUploadConflictDialog);
      attachKeydown();
    }
    if (!open) {
      detachKeydown();
      releaseBack?.();
      releaseBack = null;
      if (previousFocus?.isConnected) previousFocus.focus();
      previousFocus = null;
      return;
    }
    await nextTick();
    // Focus the non-destructive action by default so pressing Enter never overwrites unexpectedly.
    keepBothButton.value?.focus();
  },
  { immediate: true, flush: 'post' },
);

onBeforeUnmount(() => {
  detachKeydown();
  releaseBack?.();
});
</script>

<style scoped>
.upload-conflict-backdrop {
  position: fixed;
  inset: 0;
  z-index: 12000;
  display: grid;
  place-items: center;
  padding: 16px;
  background: var(--ui-modal-scrim, rgba(6, 10, 8, 0.62));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.upload-conflict-dialog {
  width: min(440px, 100%);
  max-height: 85dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-sizing: border-box;
  border-radius: 16px;
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  background: var(--ui-glass-tint), var(--ui-modal-surface, var(--ui-surface-solid));
  color: var(--ui-text);
  box-shadow: var(--ui-shadow);
}

.upload-conflict-title {
  margin: 0;
  padding: 14px 18px 12px;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
}

.upload-conflict-body {
  display: grid;
  gap: 12px;
  padding: 14px 18px 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
}

.upload-conflict-body::-webkit-scrollbar { width: 6px; }
.upload-conflict-body::-webkit-scrollbar-track { background: transparent; }
.upload-conflict-body::-webkit-scrollbar-thumb {
  background: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36));
  border-radius: 999px;
}

.upload-conflict-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.45;
  color: var(--ui-text-secondary);
  overflow-wrap: anywhere;
}

.upload-conflict-list {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 8px 10px;
  max-height: 180px;
  overflow-y: auto;
  list-style: none;
  border-radius: 10px;
  border: 1px solid var(--ui-modal-divider, var(--ui-border));
  background: var(--ui-surface-subtle);
}

.upload-conflict-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 13.5px;
  line-height: 1.35;
  color: var(--ui-text);
}

.upload-conflict-item-icon {
  flex: 0 0 auto;
  color: var(--ui-text-secondary);
}

.upload-conflict-item-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.upload-conflict-item-more {
  padding-top: 2px;
  font-size: 12.5px;
  color: var(--ui-text-secondary);
}

.upload-conflict-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--ui-modal-divider, var(--ui-border));
  background: var(--ui-surface-subtle);
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--ui-text-secondary);
  overflow-wrap: anywhere;
}

.upload-conflict-note-icon {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--ui-text-secondary);
}

.upload-conflict-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
  padding: 12px 16px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
}

.upload-conflict-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  flex: 0 1 auto;
  width: auto;
  min-width: 0;
  min-height: 36px;
  padding: 8px 14px;
  border-radius: 9px;
  font-size: 13.5px;
}

.upload-conflict-actions .btn-ghost {
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
}

.upload-conflict-actions .btn-ghost:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover);
}

.upload-conflict-actions .btn-primary {
  border: 1px solid transparent;
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  color: var(--ui-modal-cta-on, #06180a);
  font-weight: 600;
}

.upload-conflict-actions .btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
}

.upload-conflict-actions button:disabled {
  opacity: 0.45;
  cursor: default;
}

.upload-conflict-actions button:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
</style>
