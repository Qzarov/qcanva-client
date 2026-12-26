<template>
  <UiModal
    class="access-request-dialog"
    backdrop-class="access-request-backdrop"
    :backdrop-attrs="backdropAttrs"
    :label="title"
    tabindex="-1"
    @close="close"
  >
    <button type="button" class="access-request-dialog-close" :aria-label="t('close')" @click="close">
      <X :size="18" aria-hidden="true" />
    </button>

    <div class="access-request-dialog-content">
      <div class="access-request-dialog-icon" aria-hidden="true">
        <Lock :size="28" :stroke-width="1.5" />
      </div>

      <!--
        R4: title and role choice only - deliberately no owner field. The
        endpoints this dialog is fed by (mention resolution, backlinks) never
        return an owner identity, and the request still reaches the right
        person because the server resolves the owner when it creates the
        request. Do not add an owner/email/name field here without revisiting
        that ruling first (docs/superpowers/plans/2026-09-06-mentions-and-backlinks.md).
      -->
      <h2 class="access-request-dialog-title">{{ title }}</h2>
      <p class="access-request-dialog-sub">{{ t(fixedRole === 'edit' ? 'linkFeedAskSub' : 'accessRequestDialogSub') }}</p>

      <div class="access-request-dialog-row" :class="{ 'is-single': fixedRole }">
        <select v-if="!fixedRole" v-model="requestedRole" class="access-gate-select" data-access-request-role :disabled="status === 'submitting'">
          <option value="read">{{ t('canView') }}</option>
          <option value="edit">{{ t('canEdit') }}</option>
        </select>
        <button
          type="button"
          class="access-gate-btn access-gate-btn-primary"
          data-access-request-submit
          :disabled="busy"
          @click="submit"
        >
          {{ buttonLabel }}
        </button>
      </div>

      <p v-if="status === 'error'" class="access-request-dialog-error" role="alert">{{ errorMessage }}</p>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Lock, X } from '@lucide/vue';
import { accessRequests, type ResourceType } from '../api/client';
import { useI18n } from '../composables/useI18n';
import UiModal from './ui/UiModal.vue';

/**
 * The access-request dialog (ruling R3): extracted so mentions and backlinks
 * share one implementation instead of each surface growing its own modal.
 * Unlike the three full-page `.access-gate` states (own-load 403, left
 * alone by this plan), this opens for a DIFFERENT resource while the reader
 * stays on the page they were reading - so it takes the target as props
 * rather than reading anything off the current route.
 */
const props = defineProps<{
  resourceType: ResourceType | 'folder';
  resourceId: string;
  /** The target document's title. Never an owner - see the template comment (R4). */
  title: string;
  /** The reader can already see it: only this role is worth asking for. */
  fixedRole?: 'read' | 'edit';
}>();

const emit = defineEmits<{ close: []; sent: [] }>();

const { t } = useI18n();

type Status = 'idle' | 'submitting' | 'sent' | 'error';

const requestedRole = ref<'read' | 'edit'>(props.fixedRole ?? 'read');
const status = ref<Status>('idle');
const errorMessage = ref('');

/**
 * True only while a request is actually in flight - the guard against a
 * double-fire click for the SAME click. `sent` deliberately does NOT count
 * as busy: `AccessRequestsService.create` on the backend does not reject a
 * repeat request from the same user for the same resource - it finds the
 * existing PENDING row and updates its `requestedRole`, returning success.
 * So submitting again (e.g. after changing the role selector from "view" to
 * "edit") is a legitimate second action, not a duplicate to be blocked -
 * disabling the button forever after the first success would make that
 * legitimate role change unreachable from this dialog.
 */
const busy = computed(() => status.value === 'submitting');

const buttonLabel = computed(() => {
  switch (status.value) {
    case 'submitting':
      return t('accessRequestDialogSending');
    case 'sent':
      return t('accessRequestDialogSent');
    default:
      return t('accessRequestDialogSend');
  }
});

function close() {
  emit('close');
}

const backdropAttrs = {
  role: 'presentation',
  onMousedown: (event: MouseEvent) => {
    if (event.target === event.currentTarget) close();
  },
};

async function submit() {
  // Re-entrancy guard: `busy` already disables the button, but a click
  // queued before Vue re-renders (e.g. a fast double mousedown) must not
  // reach `accessRequests.create` twice - checked again here, not just left
  // to the DOM's `disabled` attribute.
  if (busy.value) return;
  status.value = 'submitting';
  errorMessage.value = '';
  try {
    // No conflict branch here on purpose: the backend never returns one for
    // this call (verified against AccessRequestsService.create) - a repeat
    // request for a resource the caller still has no access to just updates
    // the pending row and comes back as an ordinary success, same as a first
    // request. The one case that DOES throw - the resource's owner asking
    // for access to their own resource (403 "Owner already has access") -
    // cannot reach this dialog: it only opens from a mention/backlink
    // resolution already marked `accessible: false`, which an owner's own
    // resource is not. An unexpected failure of either kind still lands in
    // the generic catch below rather than crashing.
    await accessRequests.create({
      resourceType: props.resourceType,
      resourceId: props.resourceId,
      requestedRole: requestedRole.value,
    });
    status.value = 'sent';
    emit('sent');
  } catch (e: unknown) {
    status.value = 'error';
    errorMessage.value = (e instanceof Error && e.message) || t('accessRequestDialogFailed');
  }
}
</script>

<style scoped>
.access-request-dialog-row.is-single { justify-content: center; }

.access-request-dialog-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 18px 14px 12px;
}

.access-request-dialog-close {
  z-index: 2;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  color: var(--ui-text-muted);
}

.access-request-dialog-close:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.access-gate-select {
  color-scheme: dark;
  background-color: var(--ui-surface-solid, #1e2024);
  color: var(--ui-text, #f1f5f9);
  border: 1px solid var(--ui-modal-border, var(--ui-border));
}

.access-gate-select option,
.access-gate-select optgroup {
  background-color: var(--ui-surface-solid, #1e2024);
  color: var(--ui-text, #f1f5f9);
}

.access-gate-btn-primary {
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  color: var(--ui-modal-cta-on, #06180a);
  border-color: transparent;
  font-weight: 600;
}
</style>

<style>
.ui-modal-backdrop.access-request-backdrop {
  z-index: 200;
  padding: 24px;
}
.ui-modal.access-request-dialog {
  width: min(380px, 100%);
  max-width: 380px;
  align-items: stretch;
  padding: 0;
}
@media (max-width: 640px) {
  .ui-modal-backdrop.access-request-backdrop {
    padding: 0;
  }
  .ui-modal.access-request-dialog {
    width: 100%;
    max-width: 100vw;
  }
}
:root[data-theme='light'] .access-request-dialog .access-gate-select {
  color-scheme: light;
  background-color: var(--ui-surface-solid, #ffffff);
  color: var(--ui-text, #172019);
}
:root[data-theme='light'] .access-request-dialog .access-gate-select option,
:root[data-theme='light'] .access-request-dialog .access-gate-select optgroup {
  background-color: var(--ui-surface-solid, #ffffff);
  color: var(--ui-text, #172019);
}
</style>
