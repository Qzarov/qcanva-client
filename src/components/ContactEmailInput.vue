<template>
  <!-- An email / @handle field that offers the user's contacts (and resolved Q Space handles when enabled):
       the list opens when the field gets the cursor and narrows as one types. -->
  <div class="contact-email-field">
    <input
      ref="inputEl"
      v-bind="$attrs"
      :value="modelValue"
      :type="handlesEnabled ? 'text' : 'email'"
      autocomplete="off"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="showList"
      :aria-controls="listId"
      :aria-activedescendant="showList && active >= 0 ? `${listId}-${active}` : undefined"
      data-contact-email-input
      @focus="openList"
      @click="openList"
      @input="onInput"
      @keydown="onKeydown"
      @blur="open = false"
    />
    <Teleport to="body">
      <ul
        v-if="showList"
        :id="listId"
        class="contact-email-list"
        role="listbox"
        :style="listStyle"
        data-floating-popup
        data-contact-email-list
      >
        <li
          v-for="(contact, index) in matches"
          :id="`${listId}-${index}`"
          :key="contact.id"
          role="option"
          class="contact-email-option"
          :class="{ active: index === active, 'contact-email-option--inline': handlesEnabled }"
          :aria-selected="index === active"
          :data-contact-email-option="optionValue(contact)"
          @mousedown.prevent="choose(contact)"
          @mouseenter="active = index"
        >
          <span class="contact-email-avatar" aria-hidden="true">{{ initial(contact) }}</span>
          <span class="contact-email-who" :class="{ 'contact-email-who--inline': handlesEnabled }">
            <span class="contact-email-label">{{ label(contact) }}</span>
            <span v-if="subtitle(contact)" class="contact-email-address">{{ subtitle(contact) }}</span>
          </span>
        </li>
      </ul>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { contacts as contactsApi, type ContactView } from '../api/client';
import { contactOffers, filterContacts, useContacts } from '../composables/useContacts';
import {
  formatDisplayName,
  formatIdentitySubtitle,
  preferredShareIdentifier,
  visibleEmail,
} from '../notifications/handleDisplay';
import { isNotificationsAndHandlesEnabled } from '../notifications/notificationsFlag';

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{ modelValue: string; exclude?: string[] }>(), { exclude: () => [] });
const emit = defineEmits<{ 'update:modelValue': [value: string]; pick: [value: string] }>();

const { contacts, suggestions, ensureLoaded } = useContacts();
const handlesEnabled = computed(() => isNotificationsAndHandlesEnabled());
const inputEl = ref<HTMLInputElement | null>(null);
const open = ref(false);
const active = ref(-1);
const rect = ref<DOMRect | null>(null);
const resolvedMatch = ref<ContactView | null>(null);
const listId = `contact-email-list-${Math.random().toString(36).slice(2, 9)}`;

let resolveTimer: ReturnType<typeof setTimeout> | null = null;
let resolveSeq = 0;

const localMatches = computed(() =>
  filterContacts(contactOffers(contacts.value, suggestions.value), props.modelValue ?? '', props.exclude),
);

const matches = computed(() => {
  const base = localMatches.value;
  if (!handlesEnabled.value || !resolvedMatch.value) return base;
  const candidate = resolvedMatch.value;
  const dup = base.some((c) => {
    const cid = c.userId ?? c.contactUserId;
    if (cid && candidate.userId && cid === candidate.userId) return true;
    if (c.handle && candidate.handle && c.handle.toLowerCase() === candidate.handle.toLowerCase()) return true;
    if (c.telegramUsername && candidate.telegramUsername && c.telegramUsername.toLowerCase() === candidate.telegramUsername.toLowerCase()) return true;
    return false;
  });
  if (dup) return base;
  return filterContacts([candidate, ...base], props.modelValue ?? '', props.exclude);
});

function optionValue(contact: ContactView): string {
  if (!handlesEnabled.value) return visibleEmail(contact.email) ?? '';
  return preferredShareIdentifier(contact) || visibleEmail(contact.email) || '';
}

// Nothing to offer, or the field already holds exactly the one match: no list.
const showList = computed(() => {
  const current = (props.modelValue ?? '').trim().toLowerCase();
  if (!open.value || matches.value.length === 0) return false;
  if (matches.value.length === 1 && optionValue(matches.value[0]!).toLowerCase() === current) {
    return false;
  }
  return true;
});

/** The list lives in <body>, so dialogs that clip their content do not cut it; it follows the field. */
const listStyle = computed(() => {
  const box = rect.value;
  if (!box) return {};
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  const viewTop = vv ? vv.offsetTop : 0;
  const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const below = Math.max(0, viewBottom - box.bottom);
  const above = Math.max(0, box.top - viewTop);
  const upward = below < 180 && above > below;
  const availSpace = upward ? above - 10 : below - 10;
  const maxH = Math.max(88, Math.min(264, Math.floor(availSpace)));
  const maxWidth = typeof window !== 'undefined' ? Math.max(220, window.innerWidth - 16) : 328;
  const width = Math.min(maxWidth, Math.max(box.width, 220));
  const left = typeof window !== 'undefined'
    ? Math.max(8, Math.min(box.left, window.innerWidth - width - 8))
    : box.left;
  return {
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${maxH}px`,
    ...(upward ? { bottom: `${window.innerHeight - box.top + 4}px` } : { top: `${box.bottom + 4}px` }),
  };
});

const label = (contact: ContactView) => {
  if (!handlesEnabled.value) return contact.name || contact.userName || visibleEmail(contact.email) || '';
  return formatDisplayName(contact, optionValue(contact));
};

const subtitle = (contact: ContactView): string | null => {
  if (!handlesEnabled.value) {
    const mail = visibleEmail(contact.email);
    return mail && label(contact) !== mail ? mail : null;
  }
  return formatIdentitySubtitle(contact, label(contact));
};

const initial = (contact: ContactView) => label(contact).trim().charAt(0).toUpperCase() || '?';

function scheduleResolve(rawQuery: string) {
  if (resolveTimer !== null) {
    clearTimeout(resolveTimer);
    resolveTimer = null;
  }
  if (!handlesEnabled.value) {
    resolvedMatch.value = null;
    return;
  }
  const q = rawQuery.trim();
  const bare = q.replace(/^@+/, '');
  const looksResolvable = q.startsWith('@') ? bare.length >= 2 : (bare.length >= 3 && !q.includes(' '));
  if (!looksResolvable) {
    resolvedMatch.value = null;
    return;
  }
  const seq = ++resolveSeq;
  resolveTimer = setTimeout(async () => {
    resolveTimer = null;
    try {
      const found = await contactsApi.resolve(q);
      if (seq !== resolveSeq) return;
      if (found?.userId) {
        resolvedMatch.value = {
          id: `resolved:${found.userId}`,
          email: null,
          name: null,
          userName: found.name,
          userId: found.userId,
          handle: found.handle ?? null,
          telegramUsername: found.telegramUsername ?? null,
          createdAt: '',
        };
      } else {
        resolvedMatch.value = null;
      }
    } catch {
      if (seq === resolveSeq) resolvedMatch.value = null;
    }
  }, 220);
}

function measure() {
  const input = inputEl.value;
  if (!input) return;
  const compose = input.closest('.usp-grant-compose') as HTMLElement | null;
  rect.value = (compose ?? input).getBoundingClientRect();
}

function openList() {
  measure();
  open.value = true;
  void ensureLoaded();
}

function onInput(event: Event) {
  const val = (event.target as HTMLInputElement).value;
  emit('update:modelValue', val);
  active.value = -1;
  openList();
  scheduleResolve(val);
}

function choose(contact: ContactView) {
  const picked = handlesEnabled.value
    ? (preferredShareIdentifier(contact) || visibleEmail(contact.email) || '')
    : (visibleEmail(contact.email) ?? '');
  emit('update:modelValue', picked);
  emit('pick', picked);
  open.value = false;
  active.value = -1;
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!showList.value) {
      openList();
      return;
    }
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const count = matches.value.length;
    active.value = (active.value + step + count) % count;
  } else if (event.key === 'Enter' && showList.value && active.value >= 0) {
    // Picks the highlighted contact instead of submitting the form.
    event.preventDefault();
    event.stopPropagation();
    choose(matches.value[active.value]!);
  } else if (event.key === 'Escape' && showList.value) {
    // Closes the list only; a second Esc reaches the dialog as before.
    event.preventDefault();
    event.stopPropagation();
    open.value = false;
  }
}

watch(matches, () => {
  if (active.value >= matches.value.length) active.value = -1;
});

watch(open, (value) => {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (value) {
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    vv?.addEventListener('resize', measure);
    vv?.addEventListener('scroll', measure);
  } else {
    window.removeEventListener('scroll', measure, true);
    window.removeEventListener('resize', measure);
    vv?.removeEventListener('resize', measure);
    vv?.removeEventListener('scroll', measure);
  }
});

onBeforeUnmount(() => {
  if (resolveTimer !== null) clearTimeout(resolveTimer);
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  window.removeEventListener('scroll', measure, true);
  window.removeEventListener('resize', measure);
  vv?.removeEventListener('resize', measure);
  vv?.removeEventListener('scroll', measure);
});

defineExpose({ focus: () => inputEl.value?.focus() });
</script>

<style>
/* Takes the input's place in its row: flex and grid layouts size the wrapper, the input fills it. */
.contact-email-field {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
}
.contact-email-field > input {
  flex: 1;
  width: 100%;
  min-width: 0;
}
.contact-email-list {
  position: fixed;
  z-index: var(--z-modal-popover, 10050);
  max-height: 264px;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  list-style: none;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  border-radius: 12px;
  background: var(--ui-surface-elevated, var(--ui-surface-solid));
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  box-shadow: var(--ui-glass-shadow, 0 10px 30px rgba(0, 0, 0, 0.18));
}
.contact-email-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 7px 10px;
  border-radius: 10px;
  cursor: pointer;
}
.contact-email-option.active { background: var(--ui-glass-btn-hover, var(--ui-surface-subtle, var(--ui-border))); }
.contact-email-avatar {
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--ui-surface-muted, var(--ui-border));
  color: var(--ui-text);
  font-size: 13px;
  font-weight: 600;
}
.contact-email-who { display: grid; min-width: 0; flex: 1; }
.contact-email-who--inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.contact-email-label,
.contact-email-address { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.contact-email-label { color: var(--ui-text); font-size: 13px; }
.contact-email-address { color: var(--ui-text-muted, var(--ui-text-secondary)); font-size: 11.5px; }
</style>
