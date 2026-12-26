<template>
  <div v-if="users.length" ref="root" class="canvas-people" :class="{ expanded }"
    @pointerenter="onEnter" @pointerleave="onLeave" @focusout="onBlur" @keydown.esc.stop="close">
    <button type="button" class="people-trigger" :aria-label="t('canvasParticipants') + ' (' + users.length + ')'"
      :aria-expanded="expanded" @focus="onFocus" @click="onClick">
      <span class="people-stack" :style="{ '--gaps': Math.min(users.length - 1, 3) }" aria-hidden="true">
        <span v-for="user in users.slice(0, 3)" :key="user.socketId"
          class="face" :style="{ '--tint': user.color }" :title="user.name">{{ initial(user.name) }}</span>
        <span v-if="users.length > 3" class="face surplus">+{{ users.length - 3 }}</span>
      </span>
      <span class="compact" aria-hidden="true"><Users :size="15" />{{ users.length }}</span>
    </button>
    <Transition name="people">
      <div v-if="expanded" class="people-popover" :style="{ left: offset + 'px' }">
        <ul :aria-label="t('canvasParticipants')" tabindex="0">
          <li v-for="user in users" :key="user.socketId">
            <span class="face" :style="{ '--tint': user.color }" aria-hidden="true">{{ initial(user.name) }}</span>
            {{ user.name }}
          </li>
        </ul>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { Users } from '@lucide/vue';
import type { OnlineUser } from '../../composables/useCanvasSocket';
import { useI18n } from '../../composables/useI18n';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';

const props = defineProps<{ users: OnlineUser[]; suppressHover?: boolean }>();
const { t } = useI18n();
const root = ref<HTMLElement>();
const expanded = ref(false);
let pinned = false;
const offset = ref(0);
const initial = (name: string) => Array.from(name.trim())[0]?.toUpperCase() || '?';

function position() {
  if (!root.value) return;
  const box = root.value.getBoundingClientRect();
  const width = Math.min(224, window.innerWidth - 16);
  offset.value = Math.max(8 - box.left, Math.min(box.width - width, window.innerWidth - box.left - width - 8));
}
function open() {
  position();
  expanded.value = true;
}
function close() {
  pinned = false;
  expanded.value = false;
  if (root.value?.querySelector('ul') === document.activeElement) root.value?.querySelector('button')?.focus();
}
function onEnter(event: PointerEvent) {
  if (!props.suppressHover && event.pointerType === 'mouse' && isPointerAllowedForElement(root.value, event)) open();
}
function onLeave(event: PointerEvent) {
  if (!pinned && event.pointerType === 'mouse' && !root.value?.querySelector(':focus-visible')) close();
}
function onFocus(event: FocusEvent) {
  if ((event.target as HTMLElement).matches(':focus-visible') && !root.value?.contains(event.relatedTarget as Node | null)) open();
}
function onClick() {
  if (pinned) return close();
  pinned = true;
  open();
}
function onBlur(event: FocusEvent) {
  if (!root.value?.contains(event.relatedTarget as Node | null)) close();
}
function outside(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) close();
}
watch(() => props.suppressHover, suppressed => {
  if (suppressed && !pinned && !root.value?.querySelector(':focus-visible')) close();
});
watch(() => props.users.length, count => count ? position() : close());
watch(expanded, (active, _, cleanup) => {
  if (!active) return;
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('resize', position);
  cleanup(() => {
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('resize', position);
  });
});
</script>

<style scoped>
.canvas-people { position: relative; flex: none; }
.canvas-people.expanded { z-index: var(--z-popover, 600); }
.people-trigger, .people-stack, .face, li { display: flex; align-items: center; }
.people-trigger { background: transparent; color: var(--ui-text); border: 0; padding: 0; height: 34px; cursor: pointer; border-radius: 18px; }
.face {
  flex: none; justify-content: center; min-width: 28px; height: 28px; padding: 0 4px;
  border-radius: 20px; border: 2px solid var(--ui-surface-solid);
  background: color-mix(in srgb, var(--tint) 32%, var(--ui-surface-solid));
  box-shadow: inset 0 0 0 1px var(--tint);
  color: var(--ui-text); font-size: 11px; font-weight: 600;
}
.surplus { --tint: var(--ui-border); }
/* Each gap expands by 10px. Reserve half on either side so the fan
   stays centred without moving the neighbouring header controls. */
.people-stack { padding-inline: calc(var(--gaps) * 5px); }
.people-stack .face + .face { margin-left: -9px; }
.people-stack .face {
  --spread: calc((var(--index, 0) * 10px) - (var(--gaps) * 5px));
  transition: transform .22s ease-out;
}
.people-stack .face:nth-child(2) { --index: 1; }
.people-stack .face:nth-child(3) { --index: 2; }
.people-stack .face:nth-child(4) { --index: 3; }
.expanded .people-stack .face { transform: translate(var(--spread), -2px); }
.expanded .people-stack .face:first-child:not(:only-child) { transform: translateX(var(--spread)) rotate(-5deg); }
.expanded .people-stack .face:last-child:not(:only-child) { transform: translateX(var(--spread)) rotate(5deg); }
.compact { display: none; }
.people-popover { position: absolute; z-index: var(--z-popover, 600); top: 100%; padding-top: 7px; width: min(224px, 100vw - 16px); }
ul { margin: 0; padding: 6px; max-height: min(320px, 100dvh - 80px); overflow-y: auto; overscroll-behavior: contain;
  border: 1px solid var(--ui-border); background: var(--ui-surface-solid); color: var(--ui-text);
  border-radius: 14px; box-shadow: 0 8px 24px #0003; }
li { gap: 8px; padding: 4px; font-size: 13px; overflow-wrap: anywhere; white-space: normal; }
.people-enter-active, .people-leave-active { transition: opacity .16s, transform .16s; }
.people-enter-from, .people-leave-to { opacity: 0; transform: translateY(-4px); }
@media (max-width: 640px), (max-height: 500px) and (orientation: landscape) {
  .people-stack { display: none; }
  .compact { display: flex; align-items: center; gap: 3px; font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) {
  .people-stack .face, .people-enter-active, .people-leave-active { transition: none; }
}
</style>
