<template>
  <span class="acp-host">
    <button
      ref="triggerEl"
      type="button"
      class="acp-trigger"
      :class="{ 'is-open': open, 'acp-trigger--inline': inline }"
      :aria-expanded="open"
      aria-haspopup="dialog"
      data-author-contact-trigger
      @click.stop.prevent="toggle"
    >
      <slot><span class="acp-trigger-label" :title="displayName">{{ displayName }}</span></slot>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="popoverEl"
        class="acp-popover"
        :class="{ 'is-modal-layer': insideModal }"
        role="dialog"
        :aria-label="displayName"
        :style="popoverStyle"
        data-floating-popup
        data-author-contact-popover
        @click.stop
        @keydown.esc.prevent.stop="close(true)"
      >
        <div class="acp-head">
          <span class="acp-avatar" aria-hidden="true">{{ avatarChar }}</span>
          <div class="acp-who">
            <strong class="acp-name" :title="displayName">{{ displayName }}</strong>
            <span v-if="primaryHandle" class="acp-handle" :title="primaryHandle">{{ primaryHandle }}</span>
            <span v-if="secondaryHandle" class="acp-handle acp-handle--sub" :title="secondaryHandle">{{ secondaryHandle }}</span>
            <span v-else-if="!primaryHandle && cleanEmail && cleanEmail !== displayName" class="acp-handle" :title="cleanEmail">{{ cleanEmail }}</span>
          </div>
        </div>

        <div class="acp-actions">
          <button
            type="button"
            class="acp-btn"
            :class="added ? 'acp-btn--added' : 'acp-btn--accent'"
            :disabled="busy || added || !canAddContact"
            data-author-add-contact
            @click.stop="addToContacts"
          >
            <Transition name="acp-morph" mode="out-in">
              <span v-if="added" key="added" class="acp-btn-inner">
                <Check :size="14" aria-hidden="true" />
                <span>{{ t('authorInContacts') }}</span>
              </span>
              <span v-else key="add" class="acp-btn-inner">
                <UserPlus :size="14" aria-hidden="true" />
                <span>{{ t('authorAddToContacts') }}</span>
              </span>
            </Transition>
          </button>

          <button
            v-if="showFilter && person.id"
            type="button"
            class="acp-btn acp-btn--quiet"
            data-author-filter-btn
            @click.stop="onFilterOwner"
          >
            <Filter :size="13" aria-hidden="true" />
            <span>{{ filterLabel }}</span>
          </button>
        </div>

        <p v-if="errorText" class="acp-error" role="alert">{{ errorText }}</p>
      </div>
    </Teleport>
  </span>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Check, Filter, UserPlus } from '@lucide/vue';
import { ApiError, contacts as contactsApi } from '../../api/client';
import { useContacts } from '../../composables/useContacts';
import { useI18n } from '../../composables/useI18n';
import { useToast } from '../../composables/useToast';
import {
  formatDisplayName,
  normalizeHandleTag,
  visibleEmail,
} from '../../notifications/handleDisplay';
import { MODAL_ROOT_SELECTOR } from '../../ui/topLayerGuard';

export interface AuthorContactPerson {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  handle?: string | null;
  telegramUsername?: string | null;
  isContact?: boolean;
}

const props = withDefaults(defineProps<{
  person: AuthorContactPerson;
  /** Shows quick «Фильтр: объекты от <Имя>» action (used in `/shared`). */
  showFilter?: boolean;
  /** Set true when rendered inside a `UiModal` so popover layers above it. */
  inModal?: boolean;
  /** Inline text alignment inside metadata lines. */
  inline?: boolean;
}>(), {
  showFilter: false,
  inModal: false,
  inline: true,
});

const emit = defineEmits<{
  'filter-owner': [ownerId: string];
  added: [person: AuthorContactPerson];
}>();

const { t } = useI18n();
const toast = useToast();
const { contacts, ensureLoaded } = useContacts();

const triggerEl = ref<HTMLButtonElement | null>(null);
const popoverEl = ref<HTMLElement | null>(null);
const open = ref(false);
const busy = ref(false);
const localAdded = ref(false);
const errorText = ref('');
const insideModal = ref(props.inModal);
const pos = ref({ top: 0, left: 0, origin: 'top left' });

const displayName = computed(() => formatDisplayName(props.person, t('untitled')));
const avatarChar = computed(() => displayName.value.trim().charAt(0).toUpperCase() || '?');
const handleTag = computed(() => normalizeHandleTag(props.person.handle));
const tgTag = computed(() => normalizeHandleTag(props.person.telegramUsername));
const primaryHandle = computed(() => handleTag.value ?? tgTag.value);
const secondaryHandle = computed(() =>
  handleTag.value && tgTag.value && handleTag.value.toLowerCase() !== tgTag.value.toLowerCase()
    ? tgTag.value
    : null,
);
const cleanEmail = computed(() => visibleEmail(props.person.email));

const isAlreadyInBook = computed(() => {
  const pid = props.person.id ?? null;
  const ph = props.person.handle?.trim().toLowerCase() ?? null;
  const ptg = props.person.telegramUsername?.trim().toLowerCase() ?? null;
  const pmail = cleanEmail.value?.toLowerCase() ?? null;
  return contacts.value.some((c) => {
    const cid = c.userId ?? c.contactUserId ?? null;
    if (pid && cid && pid === cid) return true;
    if (ph && c.handle && c.handle.toLowerCase() === ph) return true;
    if (ptg && c.telegramUsername && c.telegramUsername.toLowerCase() === ptg) return true;
    if (pmail && c.email && c.email.toLowerCase() === pmail) return true;
    return false;
  });
});

const added = computed(() => Boolean(localAdded.value || props.person.isContact || isAlreadyInBook.value));

const canAddContact = computed(() =>
  Boolean(props.person.id || primaryHandle.value || cleanEmail.value),
);

const filterLabel = computed(() =>
  t('authorFilterByOwner').replace('{name}', displayName.value),
);

const popoverStyle = computed(() => ({
  top: `${pos.value.top}px`,
  left: `${pos.value.left}px`,
  '--acp-origin': pos.value.origin,
}));

function measure() {
  const trigger = triggerEl.value;
  if (!trigger) return;
  insideModal.value = props.inModal || Boolean(trigger.closest(MODAL_ROOT_SELECTOR));
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(264, Math.max(210, window.innerWidth - 24));
  const estHeight = props.showFilter ? 168 : 132;
  const spaceBelow = window.innerHeight - rect.bottom;
  const openUp = spaceBelow < estHeight + 12 && rect.top > estHeight + 12;
  const rawLeft = rect.left;
  const left = Math.round(Math.max(12, Math.min(window.innerWidth - width - 12, rawLeft)));
  const top = Math.round(openUp ? Math.max(12, rect.top - estHeight - 8) : Math.min(window.innerHeight - estHeight - 12, rect.bottom + 8));
  const originX = Math.max(12, Math.min(width - 12, Math.round(rect.left + rect.width / 2 - left)));
  const originY = openUp ? '100%' : '0%';
  pos.value = { top, left, origin: `${originX}px ${originY}` };
}

function toggle() {
  if (open.value) {
    close(false);
    return;
  }
  errorText.value = '';
  measure();
  open.value = true;
  void ensureLoaded();
}

function close(returnFocus = false) {
  open.value = false;
  errorText.value = '';
  if (returnFocus) triggerEl.value?.focus();
}

async function addToContacts() {
  if (busy.value || added.value || !canAddContact.value) return;
  busy.value = true;
  errorText.value = '';
  try {
    const payload = props.person.id
      ? { userId: props.person.id }
      : primaryHandle.value
        ? { identifier: primaryHandle.value }
        : { email: cleanEmail.value! };
    const res = await contactsApi.create(payload);
    if (res?.contacts) {
      contacts.value = res.contacts;
    }
    localAdded.value = true;
    emit('added', props.person);
    toast.show(t('contactAdded'), 'success', 2800, { key: 'author-contact-added' });
  } catch (err) {
    if (err instanceof ApiError && err.message === 'contact_exists') {
      localAdded.value = true;
    } else if (err instanceof ApiError && err.message === 'own_email') {
      errorText.value = t('contactOwnEmail');
    } else {
      errorText.value = t('contactAddFailed');
    }
  } finally {
    busy.value = false;
  }
}

function onFilterOwner() {
  if (!props.person.id) return;
  emit('filter-owner', props.person.id);
  close(false);
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!open.value) return;
  const target = event.target as Node | null;
  if (popoverEl.value?.contains(target) || triggerEl.value?.contains(target)) return;
  close(false);
}

function onViewportChange() {
  if (open.value) measure();
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
});
</script>

<style scoped>
.acp-host {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-width: 0;
}

.acp-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  min-width: 0;
  overflow: hidden;
  border: 0;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-weight: 550;
  padding: 1px 5px;
  margin: 0;
  border-radius: 6px;
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease, color 140ms ease;
}

.acp-trigger-label {
  display: block;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acp-trigger:active {
  transform: scale(0.97);
}

.acp-trigger:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 1px;
}

.acp-trigger.is-open {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
}

@media (hover: hover) and (pointer: fine) {
  .acp-trigger:hover {
    background: var(--ui-glass-accent-bg);
    color: var(--ui-glass-accent-text);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
}

@media (max-width: 768px), (pointer: coarse) {
  .acp-trigger.acp-trigger--inline {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
  }
}
</style>

<style>
.acp-popover {
  position: fixed;
  z-index: var(--z-popover, 600);
  width: min(264px, calc(100vw - 24px));
  padding: 12px;
  border-radius: 15px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint), var(--ui-surface-elevated);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  box-shadow: var(--ui-glass-shadow), inset 0 1px 0 var(--ui-glass-highlight);
  color: var(--ui-text);
  transform-origin: var(--acp-origin, top left);
  animation: acp-pop-in 160ms cubic-bezier(0.23, 1, 0.32, 1) both;
}

.acp-popover.is-modal-layer {
  z-index: var(--z-modal-popover, 10050);
}

:root[data-theme='light'] .acp-popover {
  background: rgba(255, 255, 255, 0.94);
}

.acp-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.acp-avatar {
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  background: var(--ui-glass-accent-bg);
  border: 1px solid var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-size: 14px;
  font-weight: 700;
}

.acp-who {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.acp-name {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acp-handle {
  font-size: 12px;
  color: var(--ui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acp-handle--sub {
  opacity: 0.82;
}

.acp-actions {
  display: grid;
  gap: 6px;
}

.acp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 34px;
  padding: 0 11px;
  border-radius: 10px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}

.acp-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.acp-btn:disabled {
  cursor: default;
}

.acp-btn--accent {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight);
}

.acp-btn--added {
  background: var(--ui-surface-subtle);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.acp-btn--quiet {
  justify-content: flex-start;
  background: transparent;
  border-color: transparent;
  color: var(--ui-text-secondary);
  font-weight: 500;
}

.acp-btn--quiet span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (hover: hover) and (pointer: fine) {
  .acp-btn--accent:hover:not(:disabled) {
    filter: brightness(1.07);
  }
  .acp-btn--quiet:hover {
    background: var(--ui-glass-btn-hover);
    color: var(--ui-text);
  }
}

.acp-btn-inner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.acp-error {
  margin: 6px 0 0;
  font-size: 11.5px;
  color: var(--ui-danger-foreground);
}

.acp-morph-enter-active,
.acp-morph-leave-active {
  transition: opacity 150ms ease, filter 150ms ease, transform 150ms cubic-bezier(0.23, 1, 0.32, 1);
}

.acp-morph-enter-from,
.acp-morph-leave-to {
  opacity: 0;
  filter: blur(2px);
  transform: scale(0.96);
}

@keyframes acp-pop-in {
  from {
    opacity: 0;
    transform: scale(0.95);
    filter: blur(3px);
  }
  to {
    opacity: 1;
    transform: scale(1);
    filter: blur(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .acp-popover {
    animation: none;
  }
  .acp-morph-enter-active,
  .acp-morph-leave-active {
    transition: opacity 120ms ease;
  }
}

@media (max-width: 768px), (pointer: coarse) {
  .acp-trigger.acp-trigger--inline {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
  }
}
</style>
