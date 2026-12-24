<!--
  What can be done with one person of a Space, under their name in the Space row. Every row says what
  happens; what the viewer may not do is not there. The access changes in place, so the menu stays open.
-->
<template>
  <Teleport to="body">
    <div class="spm-catch" @pointerdown.prevent="emit('close')" @contextmenu.prevent="emit('close')"></div>
    <div
      ref="panel"
      class="spm"
      role="menu"
      :aria-label="person.name || person.email"
      :style="style"
      tabindex="-1"
      data-floating-popup
      data-space-person-menu
      @keydown="onKeydown"
    >
      <div class="spm-who">
        <strong class="spm-name">{{ person.name || person.email }}</strong>
        <span v-if="!canSetRole" class="spm-role">{{ roleText }}</span>
      </div>

      <template v-if="canSetRole">
        <button
          v-for="option in ROLES"
          :key="option.role"
          type="button"
          class="spm-item spm-item--two"
          role="menuitemradio"
          :aria-checked="person.role === option.role"
          :disabled="busy"
          :data-person-role="option.role"
          @click="person.role !== option.role && emit('set-role', option.role)"
        >
          <span class="spm-mark" aria-hidden="true"><Check v-if="person.role === option.role" :size="16" /></span>
          <span class="spm-text"><span>{{ t(option.label) }}</span><small>{{ t(option.hint) }}</small></span>
        </button>
        <div class="spm-sep" role="separator"></div>
      </template>

      <button v-if="!noFiles" type="button" class="spm-item" role="menuitem" data-person-files @click="emit('show-files')">
        <span class="spm-mark" aria-hidden="true"><ListFilter :size="16" /></span>
        <span class="spm-text">{{ t(isMe ? 'spacePersonMyFiles' : 'spacePersonFiles') }}</span>
      </button>
      <button v-if="person.email && !isMe" type="button" class="spm-item" role="menuitem" data-person-copy-email @click="emit('copy-email')">
        <span class="spm-mark" aria-hidden="true"><Copy :size="16" /></span>
        <span class="spm-text"><span>{{ t('spacePersonCopyEmail') }}</span><small>{{ person.email }}</small></span>
      </button>

      <template v-if="canRemove">
        <div class="spm-sep" role="separator"></div>
        <button type="button" class="spm-item is-danger" role="menuitem" :disabled="busy" data-person-remove @click="emit('remove')">
          <span class="spm-mark" aria-hidden="true"><LogOut v-if="isMe" :size="16" /><UserMinus v-else :size="16" /></span>
          <span class="spm-text">{{ t(isMe ? 'spaceLeave' : 'spacePersonRemove') }}</span>
        </button>
      </template>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { Check, Copy, ListFilter, LogOut, UserMinus } from '@lucide/vue';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';

const props = defineProps<{
  person: { id: string; name: string | null; email: string; role?: 'editor' | 'viewer' };
  anchor: HTMLElement;
  isMe: boolean;
  /** The viewer owns the Space. */
  owner: boolean;
  busy?: boolean;
  /** The list on screen cannot be narrowed to one person (the gallery). */
  noFiles?: boolean;
}>();
const emit = defineEmits<{
  close: [];
  'set-role': [role: 'editor' | 'viewer'];
  'show-files': [];
  'copy-email': [];
  remove: [];
}>();

const { t } = useI18n();
const ROLES = [
  { role: 'editor', label: 'spaceRoleEditor', hint: 'spaceRoleEditorHint' },
  { role: 'viewer', label: 'spaceRoleViewer', hint: 'spaceRoleViewerHint' },
] as const;

/** The owner has no `role`: nobody changes or removes them. */
const canSetRole = computed(() => props.owner && !props.isMe && Boolean(props.person.role));
const canRemove = computed(() => Boolean(props.person.role) && (props.owner || props.isMe));
const roleText = computed(() => t(props.person.role === 'editor' ? 'spaceRoleEditor' : props.person.role === 'viewer' ? 'spaceRoleViewer' : 'spaceRoleOwner'));

const panel = ref<HTMLElement | null>(null);
const style = ref<Record<string, string>>({ visibility: 'hidden' });
const EDGE = 8;

function place(): void {
  const el = panel.value;
  if (!el) return;
  const at = props.anchor.getBoundingClientRect();
  const left = Math.max(EDGE, Math.min(at.left, window.innerWidth - el.offsetWidth - EDGE));
  const below = at.bottom + 6;
  const up = below + el.offsetHeight > window.innerHeight - EDGE && at.top - el.offsetHeight - 6 > EDGE;
  style.value = {
    top: `${Math.round(up ? at.top - el.offsetHeight - 6 : below)}px`,
    left: `${Math.round(left)}px`,
    transformOrigin: `${Math.round(at.left + Math.min(at.width / 2, 40) - left)}px ${up ? '100%' : '0'}`,
  };
}

const items = () => [...(panel.value?.querySelectorAll<HTMLButtonElement>('.spm-item:not(:disabled)') ?? [])];

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
    return;
  }
  const list = items();
  const at = list.indexOf(document.activeElement as HTMLButtonElement);
  const next = event.key === 'ArrowDown' ? at + 1
    : event.key === 'ArrowUp' ? (at < 0 ? list.length - 1 : at - 1 + list.length)
      : event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : null;
  if (next === null || !list.length) return;
  event.preventDefault();
  list[next % list.length]!.focus();
}

const close = () => emit('close');
let unregister: (() => void) | null = null;
onMounted(() => {
  void nextTick(async () => {
    place();
    await nextTick(); // Hidden until it is placed, and a hidden panel takes no focus.
    panel.value?.focus({ preventScroll: true });
  });
  unregister = registerBackHandler(() => { emit('close'); return true; });
  window.addEventListener('resize', close);
});
onBeforeUnmount(() => {
  unregister?.();
  window.removeEventListener('resize', close);
});
</script>

<style scoped>
.spm-catch { position: fixed; inset: 0; z-index: var(--z-popover, 600); }
.spm {
  position: fixed;
  z-index: var(--z-popover, 600);
  box-sizing: border-box;
  width: min(256px, calc(100vw - 16px));
  padding: 6px;
  border: 1px solid var(--ui-modal-border, var(--ui-glass-border));
  border-radius: 14px;
  background: var(--ui-modal-surface, var(--ui-surface-solid));
  box-shadow: var(--ui-glass-shadow, 0 12px 30px rgba(0, 0, 0, 0.34));
  color: var(--ui-text);
  font-size: 13px;
  outline: none;
  transition: opacity 140ms cubic-bezier(0.23, 1, 0.32, 1), transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
}
@starting-style {
  .spm { opacity: 0; transform: scale(0.96); }
}
.spm-who {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 8px 8px;
}
.spm-name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.spm-role { flex: none; color: var(--ui-text-muted); font-size: 12px; }
.spm-item {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  min-height: 34px;
  padding: 5px 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.spm-mark { display: grid; flex: none; place-items: center; width: 18px; color: var(--ui-text-secondary); }
[aria-checked='true'] > .spm-mark { color: var(--ui-glass-accent-text); }
.spm-text { display: grid; min-width: 0; }
.spm-text small {
  overflow: hidden;
  color: var(--ui-text-muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.spm-item.is-danger,
.spm-item.is-danger > .spm-mark { color: var(--ui-danger-foreground, var(--ui-danger)); }
.spm-item:disabled { opacity: 0.6; cursor: default; }
.spm-item:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: -2px; }
.spm-sep { height: 1px; margin: 5px 8px; background: var(--ui-glass-border); }
@media (hover: hover) and (pointer: fine) {
  .spm-item:not(:disabled):hover { background: var(--ui-glass-btn-hover); }
}
@media (pointer: coarse) {
  .spm-item { min-height: 46px; }
}
@media (prefers-reduced-motion: reduce) {
  .spm { transition: none; }
}
</style>
